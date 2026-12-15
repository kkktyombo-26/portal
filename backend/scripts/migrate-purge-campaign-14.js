/**
 * migrate-purge-campaign-14.js
 * ────────────────────────────
 * Delete a campaign (default: 2, AHADI 2026) together with its EMPTY
 * placeholder rows, so it disappears from the member page.
 *
 * Safety
 * ──────
 *   • REFUSES if the campaign holds any stated amount, staged figure,
 *     payment, import batch, non-zero amount or fulfilled flag.
 *   • REFUSES if any other table has rows pointing at the campaign or its
 *     pledge rows (found from information_schema foreign keys).
 *   • Before deleting, copies both tables' rows into backup tables
 *     (member_pledges_bak_c<ID>, pledge_campaigns_bak_c<ID>).
 *   • Both deletes run in ONE transaction; any mismatch rolls back.
 *
 * DRY RUN BY DEFAULT. Pass --apply to write.
 *
 * Usage (from project root):
 *   node backend/scripts/migrate-purge-campaign-14.js                # plan
 *   node backend/scripts/migrate-purge-campaign-14.js --apply
 *   node backend/scripts/migrate-purge-campaign-14.js --apply --campaign=2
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
const hit = process.argv.find(a => a.startsWith('--campaign='));
const ID = hit ? parseInt(hit.slice('--campaign='.length), 10) : 2;

const pad = (s, n) => String(s ?? '').padEnd(n);
const num = (n) => Number(n || 0).toLocaleString();

function fail(msg) {
  console.error(`\n❌  ${msg}\n`);
  console.error('    Nothing was changed.\n');
  process.exit(1);
}

async function main() {
  console.log('\n╔══════════════════════════════════════════════╗');
  console.log('║  KKKT — Purge campaign 14                   ║');
  console.log('╚══════════════════════════════════════════════╝\n');
  console.log(APPLY
    ? '   APPLYING. Backup tables are made first.\n'
    : '   DRY RUN — nothing will be written. Add --apply to do it.\n');

  if (!Number.isInteger(ID)) fail('--campaign must be a number.');

  let conn;
  try {
    // ── 1. The campaign ────────────────────────────────────────
    console.log('── 1. The campaign');
    const [[camp]] = await pool.query(`
      SELECT pc.id, pc.name, pc.pledge_type_id, pc.pledge_year, pc.is_active, pc.scope
        FROM pledge_campaigns pc WHERE pc.id = ?`, [ID]);
    if (!camp) fail(`Campaign ${ID} does not exist (already deleted?).`);
    console.log(`   ${camp.id}  ${camp.name}  type ${camp.pledge_type_id}  ${camp.pledge_year}  ` +
                `${camp.scope}  ${camp.is_active ? 'active' : 'inactive'}`);

    // ── 2. Does it hold anything? ──────────────────────────────
    console.log('\n── 2. What it holds');
    const [[held]] = await pool.query(`
      SELECT COUNT(*)                                       AS total,
             SUM(mp.is_placeholder = 0)                     AS stated,
             SUM(mp.staged_amount IS NOT NULL)              AS staged,
             SUM(mp.import_batch IS NOT NULL)               AS imported,
             SUM(mp.annual_amount <> 0)                     AS nonzero,
             SUM(mp.is_fulfilled = 1)                       AS fulfilled,
             (SELECT COUNT(*) FROM pledge_payments pp
               JOIN member_pledges m2 ON m2.id = pp.pledge_id
              WHERE m2.campaign_id = ?)                     AS payments
        FROM member_pledges mp WHERE mp.campaign_id = ?`, [ID, ID]);

    console.log(`   rows: ${num(held.total)}, stated: ${num(held.stated)}, staged: ${num(held.staged)}, ` +
                `imported: ${num(held.imported)}, non-zero: ${num(held.nonzero)}, ` +
                `fulfilled: ${num(held.fulfilled)}, payments: ${num(held.payments)}`);

    if (['stated', 'staged', 'imported', 'nonzero', 'fulfilled', 'payments']
          .some(k => Number(held[k]) > 0)) {
      fail(`Campaign ${ID} holds money or a figure. Decide those rows in the app first.`);
    }
    console.log('   ✓ only empty placeholders');

    // ── 3. Anything else pointing at it? ───────────────────────
    console.log('\n── 3. Other tables that point at it');
    const [fks] = await pool.query(`
      SELECT TABLE_NAME AS t, COLUMN_NAME AS c, REFERENCED_TABLE_NAME AS rt
        FROM information_schema.KEY_COLUMN_USAGE
       WHERE TABLE_SCHEMA = DATABASE()
         AND REFERENCED_TABLE_NAME IN ('pledge_campaigns', 'member_pledges')
         AND NOT (TABLE_NAME = 'member_pledges' AND REFERENCED_TABLE_NAME = 'pledge_campaigns')`);

    let blocked = 0;
    for (const f of fks) {
      let n;
      if (f.rt === 'pledge_campaigns') {
        [[{ n }]] = await pool.query(
          `SELECT COUNT(*) AS n FROM \`${f.t}\` WHERE \`${f.c}\` = ?`, [ID]);
      } else {
        [[{ n }]] = await pool.query(
          `SELECT COUNT(*) AS n FROM \`${f.t}\` x
             JOIN member_pledges mp ON mp.id = x.\`${f.c}\`
            WHERE mp.campaign_id = ?`, [ID]);
      }
      console.log(`   ${n ? '✗' : '✓'} ${pad(f.t + '.' + f.c, 40)} ${num(n)} row(s)`);
      if (n > 0) blocked++;
    }
    if (!fks.length) console.log('   (no foreign keys found)');
    if (blocked) fail('Other tables still reference this campaign. Clear those first.');

    // ── 4. Plan ────────────────────────────────────────────────
    console.log('\n── 4. Plan');
    console.log(`   · back up ${num(held.total)} pledge row(s) to member_pledges_bak_c${ID}`);
    console.log(`   · back up the campaign row to pledge_campaigns_bak_c${ID}`);
    console.log(`   · DELETE ${num(held.total)} row(s) from member_pledges where campaign_id = ${ID}`);
    console.log(`   · DELETE campaign ${ID} from pledge_campaigns`);

    if (APPLY) {
      console.log('\n── Applying');

      // Backups first (CREATE TABLE commits implicitly, so not in the transaction).
      // CREATE TABLE ... LIKE keeps the primary key, which servers with
      // sql_require_primary_key demand; CREATE TABLE ... AS SELECT does not.
      await pool.query(`CREATE TABLE member_pledges_bak_c${ID} LIKE member_pledges`);
      await pool.query(`INSERT INTO member_pledges_bak_c${ID}
                        SELECT * FROM member_pledges WHERE campaign_id = ?`, [ID]);
      await pool.query(`CREATE TABLE pledge_campaigns_bak_c${ID} LIKE pledge_campaigns`);
      await pool.query(`INSERT INTO pledge_campaigns_bak_c${ID}
                        SELECT * FROM pledge_campaigns WHERE id = ?`, [ID]);
      const [[bk]] = await pool.query(`SELECT COUNT(*) AS n FROM member_pledges_bak_c${ID}`);
      if (Number(bk.n) !== Number(held.total)) {
        fail(`Backup holds ${bk.n} rows, expected ${held.total}. Aborting before any delete.`);
      }
      console.log(`  ✓ backups made (${num(bk.n)} pledge rows)`);

      conn = await pool.getConnection();
      await conn.beginTransaction();

      // Guards repeated inside the DELETE so a payment recorded since the read
      // cannot be orphaned.
      const [d1] = await conn.query(`
        DELETE mp FROM member_pledges mp
         WHERE mp.campaign_id = ?
           AND mp.is_placeholder = 1
           AND mp.annual_amount = 0
           AND mp.is_fulfilled = 0
           AND mp.staged_amount IS NULL
           AND mp.import_batch IS NULL
           AND NOT EXISTS (SELECT 1 FROM pledge_payments pp WHERE pp.pledge_id = mp.id)`, [ID]);
      console.log(`  ✓ ${num(d1.affectedRows)} placeholder row(s) deleted`);
      if (d1.affectedRows !== Number(held.total)) {
        throw new Error(`Deleted ${d1.affectedRows} rows, expected ${held.total}.`);
      }

      const [d2] = await conn.query('DELETE FROM pledge_campaigns WHERE id = ?', [ID]);
      console.log(`  ✓ campaign ${ID} deleted (${d2.affectedRows} row)`);
      if (d2.affectedRows !== 1) throw new Error('Campaign delete affected an unexpected row count.');

      await conn.commit();
      console.log('  ✓ committed');
    }

    // ── 5. Verify ──────────────────────────────────────────────
    console.log('\n── 5. Verify' + (APPLY ? '' : ' (current state)'));
    const [[left]] = await pool.query(
      'SELECT (SELECT COUNT(*) FROM pledge_campaigns WHERE id = ?) AS camps, ' +
      '       (SELECT COUNT(*) FROM member_pledges WHERE campaign_id = ?) AS pledges', [ID, ID]);
    console.log(`   campaign ${ID}: ${left.camps} campaign row(s), ${num(left.pledges)} pledge row(s)`);

    const [rest] = await pool.query(`
      SELECT pc.id, pc.name, pc.pledge_year, pc.is_active,
             (SELECT COUNT(*) FROM member_pledges mp WHERE mp.campaign_id = pc.id) AS rows_n
        FROM pledge_campaigns pc ORDER BY pc.pledge_year, pc.id`);
    rest.forEach(c => console.log(
      `   ${pad(c.id, 4)} ${pad(c.name, 28)} ${c.pledge_year}  ${c.is_active ? 'active  ' : 'inactive'} ${num(c.rows_n)} rows`));

    // ── 6. Undo ────────────────────────────────────────────────
    console.log('\n── 6. To undo (after --apply)');
    console.log(`\n    INSERT INTO pledge_campaigns SELECT * FROM pledge_campaigns_bak_c${ID};`);
    console.log(`    INSERT INTO member_pledges   SELECT * FROM member_pledges_bak_c${ID};`);
    console.log('    -- when happy, drop the backups:');
    console.log(`    -- DROP TABLE member_pledges_bak_c${ID}, pledge_campaigns_bak_c${ID};`);

    if (!APPLY) {
      console.log('\n──────────────────────────────────────────────');
      console.log('   DRY RUN. Nothing was written.');
      console.log('   Re-run with --apply to do the above.\n');
    } else {
      console.log('\n✅  Campaign purged.\n');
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
    console.error('    The delete did not land. Any backup tables already created can be dropped.');
    process.exit(1);
  }
}

main();