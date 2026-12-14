/**
 * migrate-cleanup-2027-13.js
 * ──────────────────────────
 * Cleanup: retire AHADI 2027, put UWAKILI 2027 on the Uwakili type,
 * optionally reset test amounts.
 *
 * Why
 * ───
 * AHADI and UWAKILI are the same thing for this parish. Campaign 8
 * (AHADI 2027) was created on type 4 (AHADI) beside campaign 5 (UWAKILI 2027)
 * which also sat on type 4, so uq_member_pledge_year
 * (member_id, pledge_type_id, pledge_year) allowed only one of them per
 * member and campaign 8 never enrolled. Retiring campaign 8 removes the
 * clash; moving campaign 5 to type 2 makes it match UWAKILI 2026.
 *
 * Steps
 * ─────
 *   1. Retire campaign 8        is_active = 0 (a soft delete, reversible).
 *                               REFUSES if it holds any stated amount, staged
 *                               figure or payment.
 *   2. Move campaign 5 to type 2   campaign row AND its member_pledges rows,
 *                               after checking the move cannot collide with
 *                               uq_member_pledge_year.
 *   3. --reset-test-amounts     OPTIONAL. Turns stated rows on campaign 5
 *                               back into placeholders, but only rows with no
 *                               payments, no staged figure and no import batch.
 *
 * DRY RUN BY DEFAULT. Pass --apply to write. All writes run in ONE
 * transaction: if any step fails, none of them land.
 *
 * Take a backup of pledge_campaigns and member_pledges first.
 *
 * Usage (from project root):
 *   node backend/scripts/migrate-cleanup-2027-13.js                       # plan
 *   node backend/scripts/migrate-cleanup-2027-13.js --apply
 *   node backend/scripts/migrate-cleanup-2027-13.js --apply --reset-test-amounts
 *
 * Overrides (defaults shown):
 *   --retire=8  --move=5  --type=2
 */

const path = require('path');

function tryRequire(...candidates) {
  let last;
  for (const c of candidates) {
    try { return require(c); } catch (e) { last = e; if (e.code !== 'MODULE_NOT_FOUND') throw e; }
  }
  throw last;
}

try {
  tryRequire('dotenv').config({ path: path.join(__dirname, '..', '.env') });
  tryRequire('dotenv').config({ path: path.join(__dirname, '..', '..', '.env') });
} catch (_) { /* env may already be set */ }

const pool = tryRequire('../config/db', '../../config/db');

const APPLY = process.argv.includes('--apply');
const RESET = process.argv.includes('--reset-test-amounts');
const argOf = (name, dflt) => {
  const hit = process.argv.find(a => a.startsWith(`--${name}=`));
  return hit ? parseInt(hit.slice(name.length + 3), 10) : dflt;
};
const RETIRE_ID = argOf('retire', 8);
const MOVE_ID   = argOf('move', 5);
const TYPE_ID   = argOf('type', 2);

const LIVE = "u.is_active = 1 AND u.member_status = 'hai'";
const pad = (s, n) => String(s ?? '').padEnd(n);
const num = (n) => Number(n || 0).toLocaleString();

function fail(msg) {
  console.error(`\n❌  ${msg}\n`);
  console.error('    Nothing was changed.\n');
  process.exit(1);
}

async function main() {
  console.log('\n╔══════════════════════════════════════════════╗');
  console.log('║  KKKT — 2027 campaign cleanup 13            ║');
  console.log('╚══════════════════════════════════════════════╝\n');
  console.log(APPLY
    ? '   APPLYING in one transaction. The undo is printed at the end.\n'
    : '   DRY RUN — nothing will be written. Add --apply to do it.\n');

  if (RETIRE_ID === MOVE_ID) fail('--retire and --move name the same campaign.');

  const undo = [];
  let conn;

  try {
    // ── 0. Read both campaigns ─────────────────────────────────
    console.log('── 0. The campaigns');

    const [camps] = await pool.query(`
      SELECT pc.id, pc.name, pc.pledge_type_id, pc.pledge_year, pc.is_active, pc.scope,
             pt.name_sw AS type_name
        FROM pledge_campaigns pc
        LEFT JOIN pledge_types pt ON pt.id = pc.pledge_type_id
       WHERE pc.id IN (?, ?)
    `, [RETIRE_ID, MOVE_ID]);

    const retire = camps.find(c => c.id === RETIRE_ID);
    const move   = camps.find(c => c.id === MOVE_ID);
    if (!retire) fail(`Campaign ${RETIRE_ID} does not exist.`);
    if (!move)   fail(`Campaign ${MOVE_ID} does not exist.`);

    const show = (role, c) => console.log(
      `   ${pad(role, 8)} ${pad(c.id, 4)} ${pad(c.name, 28)} type ${c.pledge_type_id} (${c.type_name}) ` +
      `year ${c.pledge_year}  ${c.scope}  ${c.is_active ? 'active' : 'inactive'}`);
    show('retire', retire);
    show('move',   move);

    if (retire.pledge_year !== move.pledge_year) {
      fail('The two campaigns are in different years. Check the ids.');
    }

    const [[type]] = await pool.query(
      'SELECT id, name_sw FROM pledge_types WHERE id = ?', [TYPE_ID]);
    if (!type) fail(`pledge_type ${TYPE_ID} does not exist.`);
    console.log(`   target type: ${type.id} (${type.name_sw})`);

    // ── 1. Retire ──────────────────────────────────────────────
    console.log(`\n── 1. Retire campaign ${RETIRE_ID} (${retire.name})`);

    const [[held]] = await pool.query(`
      SELECT COUNT(*)                                             AS total,
             SUM(mp.is_placeholder = 0)                           AS stated,
             SUM(mp.staged_amount IS NOT NULL)                    AS staged,
             (SELECT COUNT(*) FROM pledge_payments pp
               JOIN member_pledges m2 ON m2.id = pp.pledge_id
              WHERE m2.campaign_id = ?)                           AS payments
        FROM member_pledges mp WHERE mp.campaign_id = ?
    `, [RETIRE_ID, RETIRE_ID]);

    console.log(`   rows: ${num(held.total)}, stated: ${num(held.stated)}, ` +
                `staged: ${num(held.staged)}, payments: ${num(held.payments)}`);

    if (Number(held.stated) > 0 || Number(held.staged) > 0 || Number(held.payments) > 0) {
      fail(`Campaign ${RETIRE_ID} holds money or a figure awaiting approval. ` +
           'Decide those rows in the app before retiring it.');
    }

    if (!retire.is_active) {
      console.log('   ~ already inactive, nothing to do');
    } else {
      console.log(`   · will set is_active = 0 (${num(held.total)} empty placeholder row(s) stay, harmless)`);
      undo.push(`UPDATE pledge_campaigns SET is_active = 1 WHERE id = ${RETIRE_ID};`);
    }

    // ── 2. Move ────────────────────────────────────────────────
    console.log(`\n── 2. Move campaign ${MOVE_ID} (${move.name}) to type ${TYPE_ID}`);

    const [[mrows]] = await pool.query(`
      SELECT COUNT(*) AS total, SUM(is_placeholder = 0) AS stated
        FROM member_pledges WHERE campaign_id = ?`, [MOVE_ID]);
    console.log(`   rows: ${num(mrows.total)} (${num(mrows.stated)} with a stated amount)`);

    if (move.pledge_type_id === TYPE_ID) {
      console.log('   ~ already on that type, nothing to do');
    } else {
      // Another ACTIVE church campaign of the same year already on the target
      // type would clash by the same rule.
      const [sameType] = await pool.query(`
        SELECT id, name FROM pledge_campaigns
         WHERE is_active = 1 AND scope = 'church'
           AND pledge_type_id = ? AND pledge_year = ? AND id <> ?`,
        [TYPE_ID, move.pledge_year, MOVE_ID]);
      if (sameType.length) {
        fail(`Active campaign(s) already use type ${TYPE_ID} in ${move.pledge_year}: ` +
             sameType.map(c => `${c.id} ${c.name}`).join(', '));
      }

      const [collide] = await pool.query(`
        SELECT mp.member_id, other.id AS blocking_row, other.campaign_id AS blocking_campaign
          FROM member_pledges mp
          JOIN member_pledges other
            ON other.member_id = mp.member_id
           AND other.pledge_type_id = ?
           AND other.pledge_year = mp.pledge_year
           AND other.id <> mp.id
         WHERE mp.campaign_id = ?
         LIMIT 20`, [TYPE_ID, MOVE_ID]);
      if (collide.length) {
        fail(`${collide.length}+ member(s) already hold a type-${TYPE_ID} pledge for ` +
             `${move.pledge_year}, e.g. row ${collide[0].blocking_row} on campaign ` +
             `${collide[0].blocking_campaign}. Moving would hit uq_member_pledge_year.`);
      }
      console.log('   ✓ no member already holds a pledge of that type for that year');
      console.log(`   · will set pledge_type_id = ${TYPE_ID} on the campaign and its ${num(mrows.total)} rows`);

      undo.push(`UPDATE member_pledges   SET pledge_type_id = ${move.pledge_type_id} WHERE campaign_id = ${MOVE_ID};`);
      undo.push(`UPDATE pledge_campaigns SET pledge_type_id = ${move.pledge_type_id} WHERE id = ${MOVE_ID};`);
    }

    // ── 3. Reset test amounts (optional) ───────────────────────
    console.log(`\n── 3. Test amounts on campaign ${MOVE_ID} ${RESET ? '(--reset-test-amounts)' : '(not requested)'}`);

    const [stated] = await pool.query(`
      SELECT mp.id, mp.member_id, u.full_name, u.ahadi_number, mp.annual_amount,
             mp.staged_amount, mp.import_batch,
             (SELECT COUNT(*) FROM pledge_payments pp WHERE pp.pledge_id = mp.id) AS payments
        FROM member_pledges mp
        JOIN users u ON u.id = mp.member_id
       WHERE mp.campaign_id = ? AND mp.is_placeholder = 0`, [MOVE_ID]);

    if (!stated.length) {
      console.log('   ✓ no stated amounts on this campaign');
    } else {
      stated.forEach(r => console.log(
        `   • row ${pad(r.id, 6)} ${pad(r.full_name, 26)} ahadi ${pad(r.ahadi_number, 6)} ` +
        `${pad(num(r.annual_amount), 10)}/=  payments ${r.payments}` +
        `${r.staged_amount !== null ? '  STAGED' : ''}${r.import_batch ? '  IMPORTED' : ''}`));
    }

    const resettable = stated.filter(r =>
      Number(r.payments) === 0 && r.staged_amount === null && !r.import_batch);
    const keep = stated.filter(r => !resettable.includes(r));

    if (RESET) {
      if (keep.length) {
        console.log(`   ! ${keep.length} row(s) have payments, a staged figure or an import batch and will be LEFT ALONE.`);
      }
      console.log(`   · will reset ${resettable.length} row(s) to placeholders`);
      resettable.forEach(r => undo.push(
        `UPDATE member_pledges SET annual_amount = ${Number(r.annual_amount)}, is_placeholder = 0, ` +
        `signed_date = CURDATE() WHERE id = ${r.id};   -- date approximate`));
    } else if (stated.length) {
      console.log('   (add --reset-test-amounts to clear the rows above)');
    }

    // ── Apply ──────────────────────────────────────────────────
    if (APPLY) {
      console.log('\n── Applying');
      conn = await pool.getConnection();
      await conn.beginTransaction();

      if (retire.is_active) {
        const [r] = await conn.query(
          'UPDATE pledge_campaigns SET is_active = 0 WHERE id = ?', [RETIRE_ID]);
        console.log(`  ✓ campaign ${RETIRE_ID} retired (${r.affectedRows} row)`);
      }

      if (move.pledge_type_id !== TYPE_ID) {
        const [c] = await conn.query(
          'UPDATE pledge_campaigns SET pledge_type_id = ? WHERE id = ?', [TYPE_ID, MOVE_ID]);
        console.log(`  ✓ campaign ${MOVE_ID} → type ${TYPE_ID} (${c.affectedRows} row)`);
        const [m] = await conn.query(
          'UPDATE member_pledges SET pledge_type_id = ? WHERE campaign_id = ?', [TYPE_ID, MOVE_ID]);
        console.log(`  ✓ its pledge rows → type ${TYPE_ID} (${m.affectedRows} rows)`);
      }

      if (RESET && resettable.length) {
        const ids = resettable.map(r => r.id);
        // Re-check the guards inside the UPDATE so a payment recorded since
        // the read cannot be orphaned.
        const [x] = await conn.query(`
          UPDATE member_pledges mp
             SET mp.annual_amount = 0, mp.is_placeholder = 1, mp.signed_date = NULL,
                 mp.rejection_reason = NULL
           WHERE mp.id IN (?)
             AND mp.is_placeholder = 0
             AND mp.staged_amount IS NULL
             AND mp.import_batch IS NULL
             AND NOT EXISTS (SELECT 1 FROM pledge_payments pp WHERE pp.pledge_id = mp.id)`,
          [ids]);
        console.log(`  ✓ ${x.affectedRows} stated row(s) reset to placeholders`);
      }

      await conn.commit();
      console.log('  ✓ committed');
    }

    // ── Verify ─────────────────────────────────────────────────
    console.log('\n── Verify' + (APPLY ? '' : ' (current state, before any change)'));

    const [[{ members }]] = await pool.query(
      `SELECT COUNT(*) AS members FROM users u WHERE u.ahadi_number IS NOT NULL AND ${LIVE}`);

    const [after] = await pool.query(`
      SELECT pc.id, pc.name, pc.pledge_type_id, pc.pledge_year,
             (SELECT COUNT(*) FROM member_pledges mp
               JOIN users u ON u.id = mp.member_id
              WHERE mp.campaign_id = pc.id AND u.ahadi_number IS NOT NULL AND ${LIVE}) AS enrolled
        FROM pledge_campaigns pc
       WHERE pc.is_active = 1 AND pc.scope = 'church'
       ORDER BY pc.pledge_year, pc.id`);

    let short = 0;
    console.log('');
    after.forEach(c => {
      const gap = members - c.enrolled;
      if (gap > 0) short++;
      console.log(`  ${gap === 0 ? '✓' : '✗'} ${pad(c.id, 4)} ${pad(c.name, 28)} ` +
                  `type ${pad(c.pledge_type_id, 3)} ${c.pledge_year}  ${num(c.enrolled)} / ${num(members)}` +
                  (gap ? `   ${num(gap)} MISSING` : ''));
    });

    const byKey = new Map();
    after.forEach(c => {
      const k = `${c.pledge_type_id}:${c.pledge_year}`;
      byKey.set(k, (byKey.get(k) || 0) + 1);
    });
    const clashes = [...byKey.entries()].filter(([, n]) => n > 1);
    console.log(clashes.length
      ? `\n  ✗ active campaigns still share a type and year: ${clashes.map(([k]) => k).join(', ')}`
      : '\n  ✓ no two active church campaigns share a type and year');

    const [keys] = await pool.query('SHOW INDEX FROM member_pledges');
    console.log(keys.some(k => k.Key_name === 'uq_member_pledge_year')
      ? '  ✓ uq_member_pledge_year is still in place'
      : '  ✗ uq_member_pledge_year is GONE — it should not be');

    // ── Undo ───────────────────────────────────────────────────
    if (undo.length) {
      console.log('\n── To undo');
      console.log('');
      undo.forEach(u => console.log('    ' + u));
    }

    if (!APPLY) {
      console.log('\n──────────────────────────────────────────────');
      console.log('   DRY RUN. Nothing was written.');
      console.log('   Re-run with --apply to do the above.\n');
    } else {
      console.log(short || clashes.length
        ? '\n⚠   Applied, but the verify above still shows a problem.\n'
        : '\n✅  Cleanup complete.\n');
    }

    if (conn) conn.release();
    await pool.end();
    process.exit(0);
  } catch (err) {
    if (conn) {
      try { await conn.rollback(); console.error('\n   Transaction rolled back.'); } catch (_) {}
      conn.release();
    }
    console.error('\n❌  Failed:', err.message);
    console.error('    Nothing was changed.');
    process.exit(1);
  }
}

main();