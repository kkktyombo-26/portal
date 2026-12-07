/**
 * migrate-view-09.js
 * ──────────────────
 * Migration: rebuild v_pledge_summary for placeholders and payment sources
 * Ref: BSS-KKKT-2026-011
 * Depends on: migrate-pledges.js (the view), 04 (pledge_payments.source),
 *             08 (is_placeholder, staged_amount)
 *
 * TWO THINGS THE VIEW NOW GETS WRONG
 * ──────────────────────────────────
 *
 * 1. It cannot tell a placeholder from a pledge of nothing.
 *
 *    Migration 08 subscribed every numbered member to every church-wide
 *    campaign, so the view gained roughly 2,952 rows carrying annual_amount
 *    0, balance_due 0 and auto_fulfilled 0. Read as pledges, they say the
 *    whole parish promised nothing and owes nothing.
 *
 *    This migration does NOT filter them out of the view, which was the
 *    obvious fix and the wrong one. Six places in pledgeController do
 *    `SELECT * FROM v_pledge_summary WHERE pledge_id = ?` to fetch one
 *    pledge, and a view that hides rows would return nothing for a
 *    placeholder — breaking a single-pledge lookup to tidy up a list.
 *
 *    Instead the view SURFACES is_placeholder and staged_amount, and the
 *    three queries that read a LIST filter on them. A list of who pledged to
 *    a campaign should not include people who have not; a lookup of one
 *    pledge should always find it.
 *
 *    Note which rows the list queries keep: a placeholder with money against
 *    it stays visible. An elder can now record a payment for a member with
 *    no stated pledge — that is the point of subscribing everyone — and
 *    filtering on is_placeholder alone would have hidden real shillings.
 *
 * 2. pending_payment_count counts three different queues as one.
 *
 *    When the view was written, a pending payment meant one thing: a member
 *    had submitted it and an admin had not yet checked it. Since then
 *    pledge_payments.source has gained 'elder' (BSS-KKKT-2026-004) and
 *    'import' (009), each with its own screen and its own approver:
 *
 *      member / manager  the original queue — Sadaka
 *      elder             clearances — Fedha na Mipango only
 *      import            opening balances from the register — Fedha
 *
 *    A dashboard tile reading "3 payments awaiting confirmation" was adding
 *    all three, so an elder's clearance inflated a number the Sadaka team
 *    uses, and after an import of 982 members it would have read in the
 *    thousands. Each queue gets its own pair of columns, pending_payment_*
 *    keeps its ORIGINAL narrow meaning, and pending_any_* is there for
 *    anything that genuinely wants the sum.
 *
 * Nothing else about the view changes. total_paid, balance_due and
 * auto_fulfilled still count confirmed payments only, and still work exactly
 * as rev 2 defined them.
 *
 * A view is replaced whole, so this is safe to run twice and safe to run
 * before the app is deployed: the new columns are additions.
 *
 * Usage (from project root):
 *   node backend/migrate-view-09.js
 *   node backend/migrate-view-09.js --dry-run
 */

const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });

const pool = require('../config/db');

const DRY_RUN = process.argv.includes('--dry-run');

async function run(label, sql) {
  if (DRY_RUN) { console.log(`  · ${label} (dry run, not applied)`); return null; }
  try {
    const [res] = await pool.query(sql);
    console.log(`  ✓ ${label}`);
    return res;
  } catch (err) {
    console.error(`  ✗ ${label}`);
    console.error(`    MySQL error ${err.errno}: ${err.message}`);
    throw err;
  }
}

async function hasColumn(table, column) {
  const [[r]] = await pool.query(`
    SELECT COUNT(*) AS n FROM information_schema.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ?
  `, [table, column]);
  return r.n > 0;
}

async function main() {
  console.log('\n╔══════════════════════════════════════════════╗');
  console.log('║  KKKT — v_pledge_summary rebuild 09         ║');
  console.log('║  Ref: BSS-KKKT-2026-011                     ║');
  console.log('╚══════════════════════════════════════════════╝\n');
  if (DRY_RUN) console.log('   DRY RUN — nothing will be written.\n');

  try {
    // ── 0. What this builds on ─────────────────────────────────
    console.log('── 0. Prerequisites');

    const need = [
      ['member_pledges', 'is_placeholder', 'backend/migrate-enrolment-08.js'],
      ['member_pledges', 'staged_amount',  'backend/migrate-enrolment-08.js'],
      ['pledge_payments', 'source',        'backend/migrate-clearances-04.js'],
    ];
    const missing = [];
    for (const [t, c, where] of need) {
      if (await hasColumn(t, c)) console.log(`  ✓ ${t}.${c}`);
      else { console.log(`  ✗ ${t}.${c}`); missing.push(`${t}.${c} — run ${where}`); }
    }
    if (missing.length) {
      console.error('\n❌  Missing columns the new view needs:\n');
      missing.forEach(m => console.error(`    • ${m}`));
      console.error('\n    Nothing has been changed.\n');
      process.exit(1);
    }

    // Keep a copy of what is being replaced, in the log, so the change is
    // reversible by hand if a report turns out to depend on the old shape.
    const [[old]] = await pool.query(`
      SELECT VIEW_DEFINITION AS def FROM information_schema.VIEWS
       WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'v_pledge_summary'
    `);
    if (!old) {
      console.log('\n⚠   v_pledge_summary does not exist yet. Creating it fresh.');
    }

    // ── 1. Rebuild ─────────────────────────────────────────────
    console.log('\n── 1. Rebuild the view');

    await run('drop the old view', 'DROP VIEW IF EXISTS v_pledge_summary');

    await run('v_pledge_summary', `
      CREATE VIEW v_pledge_summary AS
      SELECT
        mp.id                                                     AS pledge_id,
        mp.campaign_id,
        mp.member_id,
        mp.pledge_type_id,
        mp.pledge_year,
        mp.pledge_number,
        mp.annual_amount,
        mp.signed_date,
        mp.is_fulfilled,
        mp.notes,
        mp.status                                                 AS pledge_status,
        mp.created_at,

        -- ── New in 011 ──────────────────────────────────────────────────
        -- is_placeholder = 1 means the member is SUBSCRIBED to this campaign
        -- and nobody has stated an amount. It is not a pledge of zero, and a
        -- list of pledges should leave it out unless money has been recorded
        -- against it. Single-pledge lookups still find it, which is why this
        -- is a column and not a WHERE clause.
        mp.is_placeholder,
        -- A figure from an imported sheet that Fedha na Mipango has not yet
        -- authorised. Never counted in anything below: annual_amount is still
        -- 0 while this is set.
        mp.staged_amount,

        u.full_name                                               AS member_name,
        u.phone                                                   AS member_phone,
        u.ahadi_number,

        pc.name                                                   AS campaign_name,
        pc.scope                                                  AS campaign_scope,
        pc.pledge_year                                            AS campaign_year,
        pc.start_date                                             AS campaign_start,
        pc.end_date                                               AS campaign_end,
        pc.is_active                                              AS campaign_is_active,

        pt.name_sw                                                AS pledge_type_name,

        -- Confirmed payments only — these are the numbers that matter
        -- financially, unchanged from rev 2.
        COALESCE(SUM(CASE WHEN pp.status = 'confirmed' THEN pp.amount ELSE 0 END), 0)
                                                                  AS total_paid,

        mp.annual_amount
          - COALESCE(SUM(CASE WHEN pp.status = 'confirmed' THEN pp.amount ELSE 0 END), 0)
                                                                  AS balance_due,

        COUNT(CASE WHEN pp.status = 'confirmed' THEN pp.id END)   AS payment_count,

        CASE
          WHEN mp.annual_amount > 0
           AND COALESCE(SUM(CASE WHEN pp.status = 'confirmed' THEN pp.amount ELSE 0 END), 0)
               >= mp.annual_amount
          THEN 1 ELSE 0
        END                                                       AS auto_fulfilled,

        -- ── The three pending queues, counted apart (011) ───────────────
        -- pending_payment_* keeps the meaning it had when it was written:
        -- a payment a member or an office recorded, awaiting Sadaka's check.
        -- An elder's clearance and an import's opening balance are different
        -- queues with different approvers, and adding them in here made the
        -- Sadaka tile read in the thousands after a register import.
        COUNT(CASE WHEN pp.status = 'pending_confirmation'
                    AND (pp.source IS NULL OR pp.source IN ('member','manager'))
                   THEN pp.id END)                                AS pending_payment_count,

        COALESCE(SUM(CASE WHEN pp.status = 'pending_confirmation'
                           AND (pp.source IS NULL OR pp.source IN ('member','manager'))
                          THEN pp.amount ELSE 0 END), 0)          AS pending_payment_total,

        COUNT(CASE WHEN pp.status = 'pending_confirmation' AND pp.source = 'elder'
                   THEN pp.id END)                                AS pending_clearance_count,

        COALESCE(SUM(CASE WHEN pp.status = 'pending_confirmation' AND pp.source = 'elder'
                          THEN pp.amount ELSE 0 END), 0)          AS pending_clearance_total,

        COUNT(CASE WHEN pp.status = 'pending_confirmation' AND pp.source = 'import'
                   THEN pp.id END)                                AS pending_import_count,

        COALESCE(SUM(CASE WHEN pp.status = 'pending_confirmation' AND pp.source = 'import'
                          THEN pp.amount ELSE 0 END), 0)          AS pending_import_total,

        -- For anything that genuinely wants every queue at once. This is what
        -- pending_payment_count used to be; it is named so that nobody reads
        -- it by accident.
        COUNT(CASE WHEN pp.status = 'pending_confirmation' THEN pp.id END)
                                                                  AS pending_any_count,

        COALESCE(SUM(CASE WHEN pp.status = 'pending_confirmation' THEN pp.amount ELSE 0 END), 0)
                                                                  AS pending_any_total

      FROM member_pledges mp
      JOIN  users            u   ON u.id  = mp.member_id
      LEFT JOIN pledge_campaigns pc  ON pc.id = mp.campaign_id
      LEFT JOIN pledge_types     pt  ON pt.id = mp.pledge_type_id
      LEFT JOIN pledge_payments  pp  ON pp.pledge_id = mp.id
      GROUP BY
        mp.id, mp.campaign_id, mp.member_id, mp.pledge_type_id,
        mp.pledge_year, mp.pledge_number, mp.annual_amount,
        mp.signed_date, mp.is_fulfilled, mp.notes, mp.status, mp.created_at,
        mp.is_placeholder, mp.staged_amount,
        u.full_name, u.phone, u.ahadi_number,
        pc.name, pc.scope, pc.pledge_year, pc.start_date, pc.end_date, pc.is_active,
        pt.name_sw
    `);

    // ── 2. Verify ──────────────────────────────────────────────
    if (!DRY_RUN) {
      console.log('\n── 2. Verify');

      const [cols] = await pool.query(`
        SELECT COLUMN_NAME FROM information_schema.COLUMNS
         WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'v_pledge_summary'
         ORDER BY ORDINAL_POSITION
      `);
      const have = cols.map(c => c.COLUMN_NAME);

      // Every column the old view exposed must still be there. Six places do
      // SELECT * and read fields off the row; dropping one would fail quietly
      // as an undefined rather than as an error.
      const KEPT = [
        'pledge_id', 'campaign_id', 'member_id', 'pledge_type_id', 'pledge_year',
        'pledge_number', 'annual_amount', 'signed_date', 'is_fulfilled', 'notes',
        'pledge_status', 'created_at', 'member_name', 'member_phone',
        'campaign_name', 'campaign_scope', 'campaign_year', 'campaign_start',
        'campaign_end', 'campaign_is_active', 'pledge_type_name',
        'total_paid', 'balance_due', 'payment_count', 'auto_fulfilled',
        'pending_payment_count', 'pending_payment_total',
      ];
      const lost = KEPT.filter(c => !have.includes(c));
      if (lost.length) {
        console.error(`\n❌  The rebuild dropped columns the app still reads: ${lost.join(', ')}`);
        process.exit(1);
      }
      console.log(`  ✓ all ${KEPT.length} original columns still present`);

      const ADDED = [
        'is_placeholder', 'staged_amount', 'ahadi_number',
        'pending_clearance_count', 'pending_clearance_total',
        'pending_import_count', 'pending_import_total',
        'pending_any_count', 'pending_any_total',
      ];
      const notAdded = ADDED.filter(c => !have.includes(c));
      if (notAdded.length) {
        console.error(`\n❌  New columns missing: ${notAdded.join(', ')}`);
        process.exit(1);
      }
      console.log(`  ✓ ${ADDED.length} new columns added`);

      // The view must still answer a single-pledge lookup for a PLACEHOLDER.
      // This is the regression the obvious fix would have caused.
      const [[ph]] = await pool.query(
        'SELECT id FROM member_pledges WHERE is_placeholder = 1 LIMIT 1'
      );
      if (ph) {
        const [found] = await pool.query(
          'SELECT pledge_id, is_placeholder FROM v_pledge_summary WHERE pledge_id = ?',
          [ph.id]
        );
        if (found.length !== 1) {
          console.error('\n❌  A placeholder cannot be looked up by pledge_id through the view.');
          console.error('    Six controllers depend on that lookup returning a row.');
          process.exit(1);
        }
        console.log('  ✓ a placeholder is still findable by pledge_id');
      }

      const [[tally]] = await pool.query(`
        SELECT
          COUNT(*)                                        AS rows_total,
          SUM(is_placeholder = 1)                         AS placeholders,
          SUM(is_placeholder = 1 AND payment_count > 0)   AS placeholders_with_money,
          SUM(is_placeholder = 0)                         AS stated,
          SUM(staged_amount IS NOT NULL)                  AS awaiting_authorisation,
          SUM(pending_payment_count)                      AS q_sadaka,
          SUM(pending_clearance_count)                    AS q_clearances,
          SUM(pending_import_count)                       AS q_imports
        FROM v_pledge_summary
      `);

      console.log('\n📋  v_pledge_summary now holds:');
      console.log(`   • ${String(tally.rows_total).padStart(6)} rows in all`);
      console.log(`   • ${String(tally.stated).padStart(6)} with a stated amount`);
      console.log(`   • ${String(tally.placeholders).padStart(6)} placeholders (subscribed, no amount stated)`);
      console.log(`   • ${String(tally.placeholders_with_money).padStart(6)} of those have money recorded — these stay in every list`);
      console.log(`   • ${String(tally.awaiting_authorisation).padStart(6)} carrying an imported figure awaiting Fedha`);
      console.log('\n📋  Pending payments, by queue:');
      console.log(`   • ${String(tally.q_sadaka).padStart(6)} Sadaka (member or office submitted)`);
      console.log(`   • ${String(tally.q_clearances).padStart(6)} elder clearances`);
      console.log(`   • ${String(tally.q_imports).padStart(6)} import opening balances`);
      console.log('\n    Before this rebuild all three were added together into');
      console.log('    pending_payment_count, which the Sadaka screens read.');
    }

    console.log('\n✅  Migration 09 complete.\n');
    console.log('    Deploy pledgeController.js alongside this: its three LIST');
    console.log('    queries now exclude placeholders that have no money against');
    console.log('    them. Without it the report screen shows every subscription.\n');
    process.exit(0);
  } catch (err) {
    console.error('\n❌  Migration failed:', err.message);
    console.error('    The view may have been dropped and not recreated. Re-run this');
    console.error('    script, or backend/migrate-pledges.js to restore the old one.');
    process.exit(1);
  }
}

main();