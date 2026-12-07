/**
 * migrate-enrolment-08.js
 * ───────────────────────
 * Migration: every numbered member subscribed to every church-wide campaign
 * Ref: BSS-KKKT-2026-010
 * Depends on: 06 (import_batch), 07 (opening payments)
 *
 * What this does
 * ──────────────
 * Creates one member_pledges row per (numbered live member × active
 * church-scoped campaign), carrying annual_amount 0 and is_placeholder 1 —
 * "this member belongs to this campaign and nobody has stated an amount".
 *
 * On a register of 982 numbered members and 4 church campaigns that is
 * roughly 3,900 rows. The count is printed before anything is written.
 *
 * WHY A FLAG AND NOT JUST A ZERO
 * ──────────────────────────────
 * Because "we defaulted this to nothing" and "this member pledged nothing"
 * are different facts that would otherwise be the same row. Three things
 * depend on telling them apart:
 *
 *   · The importer fills placeholders. Without the flag its duplicate check
 *     would see a row, call it an existing pledge, and refuse every line of
 *     the parish sheet — the register would have become un-importable the
 *     moment this migration ran.
 *   · Anything a member reads says "hakuna ahadi bado", not "ahadi 0/=".
 *   · A real zero stays possible: is_placeholder 0 with annual_amount 0 is a
 *     stated figure that happens to be nothing.
 *
 * Fulfilment needed no guarding, as it turns out: recalcFulfilment() in
 * clearanceController and all three payment paths in pledgeController
 * already require annual_amount > 0. Had they not, this migration would have
 * reported the entire parish as having paid its pledges in full.
 *
 * staged_amount
 * ─────────────
 * Also added here, for the importer. A staged import now writes its proposed
 * figure into staged_amount and leaves annual_amount at 0, so the row stays
 * 'active' and the elders keep seeing the member's subscription while Fedha
 * decides. Authorising copies staged_amount into annual_amount; rejecting
 * nulls it and the row is a plain placeholder again.
 *
 * That is better than the status flip it replaces. Before, a rejected import
 * left a row at status 'rejected' which the duplicate check then tripped
 * over, so a rejected sheet could never be re-imported — patched in 07 by
 * excluding rejected rows, and now unnecessary.
 *
 * THE UNIQUE KEY
 * ──────────────
 * UNIQUE (member_id, campaign_id) is what makes enrolment idempotent: every
 * write in services/pledgeEnrolment.js is an INSERT ... ON DUPLICATE KEY
 * UPDATE member_id = member_id, a no-op touch. Without it a member collects
 * another placeholder every time anyone edits their pledge number.
 *
 * If the table already holds two rows for one (member, campaign) the key
 * cannot be added. This migration then STOPS and lists them rather than
 * choosing one to delete — a duplicate pledge is money, and which of the two
 * is right is not a decision a script should make. Same stance as 05 took on
 * colliding pledge numbers.
 *
 * Safe to run twice. Re-run it to repair enrolment after any failure.
 *
 * Usage (from project root):
 *   node backend/migrate-enrolment-08.js
 *   node backend/migrate-enrolment-08.js --dry-run
 */

const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });

const pool = require('../config/db');

const DRY_RUN = process.argv.includes('--dry-run');

async function run(label, sql, params = []) {
  if (DRY_RUN) { console.log(`  · ${label} (dry run, not applied)`); return null; }
  try {
    const [res] = await pool.query(sql, params);
    const extra = res && res.affectedRows != null ? ` (${res.affectedRows} rows)` : '';
    console.log(`  ✓ ${label}${extra}`);
    return res;
  } catch (err) {
    if ([1060, 1061, 1826].includes(err.errno)) {
      console.log(`  ~ ${label} (already exists, skipped)`);
      return null;
    }
    console.error(`  ✗ ${label}`);
    console.error(`    MySQL error ${err.errno}: ${err.message}`);
    throw err;
  }
}

const LIVE = "u.is_active = 1 AND u.member_status = 'hai'";

async function main() {
  console.log('\n╔══════════════════════════════════════════════╗');
  console.log('║  KKKT — Church-wide Enrolment 08            ║');
  console.log('║  Ref: BSS-KKKT-2026-010                     ║');
  console.log('╚══════════════════════════════════════════════╝\n');
  if (DRY_RUN) console.log('   DRY RUN — nothing will be written.\n');

  try {
    // ── 0. What this builds on ─────────────────────────────────
    const [[dep]] = await pool.query(`
      SELECT COUNT(*) AS n FROM information_schema.COLUMNS
       WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'member_pledges'
         AND COLUMN_NAME = 'import_batch'
    `);
    if (dep.n === 0) {
      console.error('❌  member_pledges.import_batch does not exist.');
      console.error('    Run backend/migrate-pledge-import-06.js and 07 first.');
      process.exit(1);
    }

    const [[sc]] = await pool.query(`
      SELECT COUNT(*) AS n FROM information_schema.COLUMNS
       WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'pledge_campaigns'
         AND COLUMN_NAME = 'scope'
    `);
    if (sc.n === 0) {
      console.error('❌  pledge_campaigns.scope does not exist — cannot tell a church-wide');
      console.error('    campaign from a jumuiya one. Stopping rather than enrolling the');
      console.error('    whole parish into every campaign there is.');
      process.exit(1);
    }

    // ── 1. The columns ─────────────────────────────────────────
    console.log('── 1. Columns');

    await run('is_placeholder', `
      ALTER TABLE member_pledges
        ADD COLUMN is_placeholder TINYINT(1) NOT NULL DEFAULT 0
          COMMENT 'BSS-KKKT-2026-010: 1 = auto-enrolled, no amount stated yet. Not a pledge of zero.'
    `);

    await run('staged_amount', `
      ALTER TABLE member_pledges
        ADD COLUMN staged_amount DECIMAL(12,2) NULL
          COMMENT 'BSS-KKKT-2026-010: an imported figure awaiting authorisation. Copied to annual_amount on approval.'
    `);

    // The elder lookup and every report filter on these two together.
    await run('index on (is_placeholder, status)', `
      ALTER TABLE member_pledges
        ADD INDEX idx_member_pledges_placeholder (is_placeholder, status)
    `);

    // ── 2. Duplicates, before the unique key ───────────────────
    console.log('\n── 2. One pledge per member per campaign');

    const [dupes] = await pool.query(`
      SELECT mp.member_id, mp.campaign_id, COUNT(*) AS n,
             u.ahadi_number, u.full_name, pc.name AS campaign
        FROM member_pledges mp
        LEFT JOIN users u ON u.id = mp.member_id
        LEFT JOIN pledge_campaigns pc ON pc.id = mp.campaign_id
       GROUP BY mp.member_id, mp.campaign_id
      HAVING COUNT(*) > 1
       ORDER BY n DESC
       LIMIT 50
    `);

    if (dupes.length) {
      console.error(`\n❌  ${dupes.length} (member, campaign) pair(s) already have more than one pledge:\n`);
      dupes.forEach(d =>
        console.error(`    • ${d.full_name || 'member ' + d.member_id} ` +
                      `(ahadi ${d.ahadi_number || '—'}) — ${d.campaign || 'campaign ' + d.campaign_id}: ${d.n} rows`)
      );
      console.error('\n    The UNIQUE key cannot be added while these exist, and without it');
      console.error('    enrolment would duplicate a placeholder on every pledge-number edit.');
      console.error('\n    These are money. Decide which row is right — in the app, not here —');
      console.error('    then run this migration again. Nothing has been changed.\n');
      process.exit(1);
    }
    console.log('  ✓ no duplicate (member, campaign) pairs');

    await run('UNIQUE (member_id, campaign_id)', `
      ALTER TABLE member_pledges
        ADD UNIQUE KEY uq_member_pledges_member_campaign (member_id, campaign_id)
    `);

    // ── 3. What enrolment will cost ────────────────────────────
    console.log('\n── 3. Scope of the backfill');

    const [[counts]] = await pool.query(`
      SELECT
        (SELECT COUNT(*) FROM users u
          WHERE u.ahadi_number IS NOT NULL AND ${LIVE})           AS numbered_members,
        (SELECT COUNT(*) FROM pledge_campaigns
          WHERE is_active = 1 AND scope = 'church')               AS church_campaigns,
        (SELECT COUNT(*) FROM users u
          WHERE u.ahadi_number IS NULL AND ${LIVE})               AS unnumbered_members
    `);

    console.log(`     numbered live members : ${counts.numbered_members}`);
    console.log(`     church-wide campaigns : ${counts.church_campaigns}`);
    console.log(`     pairs to fill         : ${counts.numbered_members * counts.church_campaigns}`);
    if (counts.unnumbered_members > 0) {
      console.log(`\n     ${counts.unnumbered_members} live member(s) have no pledge number and are NOT`);
      console.log(`     enrolled. They join automatically the moment a number is issued.`);
    }
    if (counts.church_campaigns === 0) {
      console.log('\n⚠   No active church-wide campaigns. The columns and the key are in');
      console.log('    place and nothing needs filling. Create the campaigns and every');
      console.log('    numbered member is enrolled as each one opens.');
    }

    const [[existing]] = await pool.query(`
      SELECT COUNT(*) AS n FROM member_pledges mp
        JOIN pledge_campaigns pc ON pc.id = mp.campaign_id
       WHERE pc.scope = 'church' AND pc.is_active = 1
    `);
    console.log(`     rows already there    : ${existing.n}`);

    // ── 4. Enrol ───────────────────────────────────────────────
    console.log('\n── 4. Enrol');

    // status 'active' because the SUBSCRIPTION is real at once — that is what
    // lets an elder record a payment. The AMOUNT is what is undecided, and
    // is_placeholder carries that. Overloading status to mean both is the
    // mistake this schema keeps being rescued from.
    const res = await run('placeholders', `
      INSERT INTO member_pledges
        (campaign_id, member_id, pledge_type_id, pledge_year,
         annual_amount, is_fulfilled, status, is_placeholder, created_by)
      SELECT pc.id, u.id, pc.pledge_type_id, pc.pledge_year,
             0, 0, 'active', 1, NULL
        FROM users u
        CROSS JOIN pledge_campaigns pc
       WHERE pc.is_active = 1
         AND pc.scope = 'church'
         AND u.ahadi_number IS NOT NULL
         AND ${LIVE}
      -- Qualified deliberately. This statement cross-joins pledge_campaigns,
      -- which carries a member_id of its own (it is how a scope='member'
      -- campaign names its member), so an unqualified member_id here is
      -- ambiguous and MySQL refuses the whole statement with error 1052.
      ON DUPLICATE KEY UPDATE member_pledges.member_id = member_pledges.member_id
    `);

    if (res && res.affectedRows === 0) {
      console.log('  ~ every pair was already there');
    }

    // A placeholder must never read as fulfilled. The code paths all guard on
    // annual_amount > 0 already, but a row written by an older version, or by
    // hand, might carry the flag. Cheap to make certain.
    await run("is_fulfilled cleared on placeholders", `
      UPDATE member_pledges
         SET is_fulfilled = 0
       WHERE is_placeholder = 1 AND is_fulfilled = 1
    `);

    // ── 5. Verify ──────────────────────────────────────────────
    if (!DRY_RUN) {
      console.log('\n── 5. Verify');

      const [[missing]] = await pool.query(`
        SELECT COUNT(*) AS n
          FROM users u
          CROSS JOIN pledge_campaigns pc
          LEFT JOIN member_pledges mp
                 ON mp.member_id = u.id AND mp.campaign_id = pc.id
         WHERE pc.is_active = 1 AND pc.scope = 'church'
           AND u.ahadi_number IS NOT NULL AND ${LIVE}
           AND mp.id IS NULL
      `);
      if (missing.n > 0) {
        console.error(`\n❌  ${missing.n} pair(s) still have no row. Enrolment did not complete.`);
        process.exit(1);
      }
      console.log('  ✓ every numbered live member is enrolled in every church-wide campaign');

      const [[bad]] = await pool.query(`
        SELECT COUNT(*) AS n FROM member_pledges
         WHERE is_placeholder = 1 AND (annual_amount <> 0 OR is_fulfilled = 1)
      `);
      if (bad.n > 0) {
        console.error(`\n❌  ${bad.n} placeholder(s) carry an amount or a fulfilment flag.`);
        process.exit(1);
      }
      console.log('  ✓ no placeholder carries an amount or reads as fulfilled');

      const [split] = await pool.query(`
        SELECT is_placeholder, status, COUNT(*) AS n,
               COALESCE(SUM(annual_amount), 0) AS total
          FROM member_pledges
         GROUP BY is_placeholder, status
         ORDER BY is_placeholder, status
      `);
      console.log('\n📋  member_pledges after enrolment:');
      split.forEach(r =>
        console.log(`   • ${r.is_placeholder ? 'placeholder' : 'stated     '} ` +
                    `${String(r.status).padEnd(10)} ${String(r.n).padStart(6)} rows   ` +
                    `${Number(r.total).toLocaleString()}/=`)
      );

      // ── v_pledge_summary ────────────────────────────────────
      // The report screen reads this view, and it was written before
      // placeholders existed, so it will now show ~3,900 rows of zeros as
      // though every member had pledged nothing. The view's SQL is printed
      // rather than rewritten: guessing at a view this migration cannot see
      // in full would be worse than saying plainly that it needs one line.
      try {
        const [[v]] = await pool.query(`
          SELECT VIEW_DEFINITION AS def FROM information_schema.VIEWS
           WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'v_pledge_summary'
        `);
        if (v && v.def) {
          console.log('\n⚠   v_pledge_summary still counts placeholders.');
          console.log('    The report screen will show a zero row for every member in every');
          console.log('    campaign until it filters them out. It needs, in its WHERE clause:');
          console.log('\n        AND mp.is_placeholder = 0');
          console.log('\n    Its current definition follows — hand it over and it can be');
          console.log('    rebuilt properly, including the pending_payment_count fix that');
          console.log("    counts elder clearances it shouldn't:\n");
          console.log('    ' + String(v.def).replace(/\s+/g, ' ').slice(0, 1200));
          console.log('');
        }
      } catch (_) {
        console.log('\n⚠   Could not read v_pledge_summary. If the report screen exists,');
        console.log('    check that it excludes is_placeholder = 1.');
      }
    }

    console.log('\n✅  Migration 08 complete.\n');
    console.log('    Every numbered member is subscribed to every church-wide campaign');
    console.log('    at no stated amount. Issuing a pledge number, or opening a new');
    console.log('    church-wide campaign, now enrols automatically.\n');
    process.exit(0);
  } catch (err) {
    console.error('\n❌  Migration failed:', err.message);
    console.error('    Nothing after the failing statement was applied.');
    if (err.errno === 1062) {
      console.error('\n    1062 is a duplicate key. If it names');
      console.error('    uq_member_pledges_member_campaign, two pledges exist for one');
      console.error('    (member, campaign) pair — step 2 lists them.');
    }
    process.exit(1);
  }
}

main();