/**
 * clear-pledge-sums.js
 * ────────────────────
 * Clears the money out of one pledge year, leaving the subscriptions in place
 * so the real figures can be loaded over the top.
 * Ref: BSS-KKKT-2026-038
 *
 * Usage — run it from anywhere; it finds the backend itself:
 *   node backend/scripts/clear-pledge-sums.js                 ← DRY RUN. Writes nothing.
 *   node backend/scripts/clear-pledge-sums.js --apply         ← does it, 2026
 *   node backend/scripts/clear-pledge-sums.js --year 2027 --apply
 *   node backend/scripts/clear-pledge-sums.js --apply --reset-status
 *
 * What it clears, for every campaign whose pledge_year matches:
 *   • pledge_payments                 DELETED for those pledges
 *   • member_pledges.annual_amount    → 0, is_placeholder → 1
 *   • member_pledges.staged_amount    → NULL  (and its import batch, if any)
 *   • member_pledges.signed_date      → NULL
 *   • member_pledges.rejection_reason → NULL
 *   • member_pledges.is_fulfilled     → 0
 *   • pledge_campaigns.target_amount  → 0
 *
 * What it does NOT touch:
 *   • the member_pledges ROWS. Every member stays subscribed, with no amount
 *     stated — exactly the state migration 08 created. An import then fills
 *     figures in rather than creating rows, so a member the spreadsheet
 *     misses still has their subscription.
 *   • status. A row that is 'rejected' or 'inactive' stays that way, because
 *     reviving it is a decision and not an arithmetic one. The counts are
 *     printed; pass --reset-status to set them all back to 'active'.
 *   • notes and pledge_number, which are records rather than sums.
 *   • any other year.
 *
 * ⚠ THERE IS NO UNDO IN THE APPLICATION. So before a single row changes this
 *   copies every affected row into timestamped backup tables AND writes them
 *   to a JSON file next to the script, then prints the exact SQL that puts
 *   them back. Deleting payments is the part that cannot be reconstructed
 *   from anything else: a pledge records what was promised, never what was
 *   handed over.
 *
 * ⚠ Campaign totals are NOT stored. getCampaigns sums them at query time, so
 *   there is nothing to clear for them — they follow from the rows above and
 *   will read zero once this has run.
 */

const path = require('path');
const fs   = require('fs');

// ─── Finding the backend, from wherever this script has been put ─────────────
//
// ⚠ DO NOT go back to counting directories. This script has now been run from
//   backend/ and from backend/scripts/, and a hard-coded './config/db' or
//   '../..' is wrong in one of them. Worse, the two halves fail differently:
//
//     the wrong path to config/db  → "Cannot find module". Loud.
//     the wrong path to .env       → dotenv finds no file and SAYS NOTHING.
//                                    The pool then connects with no
//                                    credentials and MySQL answers
//                                    "Access denied for user 'root'@'localhost'
//                                    (using password: NO)", which reads like a
//                                    database fault and is a missing .env.
//
//   So the backend root is found by looking for config/db.js, walking up from
//   this file, and .env is taken from beside it. Both are printed before
//   anything connects, and a missing one stops the script instead of letting
//   it fail later as something else.

function findUp(rel, from, levels = 5) {
  const tried = [];
  let dir = from;
  for (let i = 0; i <= levels; i++) {
    const candidate = path.join(dir, rel);
    tried.push(candidate);
    if (fs.existsSync(candidate)) return { found: candidate, dir, tried };
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return { found: null, dir: null, tried };
}

const dbHit = findUp(path.join('config', 'db.js'), __dirname);
if (!dbHit.found) {
  console.error('\n\u274c  Could not find config/db.js. Looked for:\n   ' + dbHit.tried.join('\n   '));
  console.error('\n    Put this script inside the backend, or beside the folder that holds config/.\n');
  process.exit(1);
}

/** The directory that holds config/ — the backend root, whatever it is called. */
const BACKEND = dbHit.dir;

const envPath = fs.existsSync(path.join(BACKEND, '.env'))
  ? path.join(BACKEND, '.env')
  : (fs.existsSync(path.join(path.dirname(BACKEND), '.env'))
      ? path.join(path.dirname(BACKEND), '.env')
      : null);

if (!envPath) {
  console.error('\n\u274c  No .env found next to config/, nor one level above it.');
  console.error('    Looked in:\n      ' + path.join(BACKEND, '.env') +
                '\n      ' + path.join(path.dirname(BACKEND), '.env'));
  console.error('\n    Without it the pool connects with no credentials and MySQL says');
  console.error("    \"Access denied for user 'root'@'localhost' (using password: NO)\".\n");
  process.exit(1);
}

const envResult = require('dotenv').config({ path: envPath });
if (envResult.error) {
  console.error(`\n\u274c  Could not read ${envPath}: ${envResult.error.message}\n`);
  process.exit(1);
}

const pool = require(dbHit.found);

/** Printed before connecting, so a credentials error is traceable at a glance. */
function reportPaths() {
  console.log(`   .env     ${envPath}`);
  console.log(`   config   ${dbHit.found}`);
  const hasCreds = ['DB_PASSWORD', 'MYSQL_PASSWORD', 'DATABASE_URL', 'DB_PASS']
    .some(k => process.env[k] !== undefined && process.env[k] !== '');
  if (!hasCreds) {
    console.log('   \u26a0  that .env sets no database password. If the next line is');
    console.log('      "Access denied ... (using password: NO)", this is why.');
  }
  console.log('');
}

/** Says what an access-denied actually means, rather than leaving it as MySQL put it. */
function explainDbError(err) {
  if (err && (err.code === 'ER_TABLE_WITHOUT_PK' || err.errno === 3750)) {
    console.error('\n    This server has sql_require_primary_key switched on, so a table');
    console.error('    created from a SELECT is refused. The backups are made with');
    console.error('    CREATE TABLE ... LIKE, which carries the key over — if you are');
    console.error('    seeing this, some table in the chain has no primary key of its own.');
  }
  if (err && err.code === 'ER_ACCESS_DENIED_ERROR') {
    console.error(`\n    The credentials came from ${envPath}`);
    console.error('    "(using password: NO)" means none reached MySQL — check that file');
    console.error('    has DB_USER and DB_PASSWORD, and that it is the one named above.');
  }
}

// ── Arguments ─────────────────────────────────────────────────────────────────
const argv        = process.argv.slice(2);
const APPLY       = argv.includes('--apply');
const RESET_STATUS = argv.includes('--reset-status');
const yearArg     = argv[argv.indexOf('--year') + 1];
const YEAR        = argv.includes('--year') ? Number(yearArg) : 2026;

const money = (n) => Number(n || 0).toLocaleString('en-US');
const stamp = new Date().toISOString().slice(0, 19).replace(/[-:T]/g, '');

/**
 * Which of the columns we want to clear this database actually has.
 *
 * The pledge tables have been through eight migrations and staged_amount,
 * rejection_reason and the import batch arrived at different points. Asking
 * is cheaper than an UPDATE that fails on column 6 of 9 — and this runs
 * inside a transaction, so a failure rolls back, but a clear error beats a
 * rollback nobody can read.
 */
async function columnsOf(table) {
  const [rows] = await pool.query(
    `SELECT COLUMN_NAME FROM information_schema.COLUMNS
      WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ?`,
    [table],
  );
  return new Set(rows.map(r => r.COLUMN_NAME));
}

/**
 * Copy rows into a backup table, keeping the base table's primary key.
 *
 * ⚠ NOT `CREATE TABLE ... AS SELECT`. This server runs with
 *   sql_require_primary_key = ON, and a table built from a SELECT carries no
 *   key at all, so MySQL refuses to create it:
 *
 *     "Unable to create or change a table without a primary key, when the
 *      system variable 'sql_require_primary_key' is set."
 *
 *   The obvious workaround — SET SESSION sql_require_primary_key = 0 — needs
 *   SESSION_VARIABLES_ADMIN, which a parish database user generally does not
 *   have, and it turns off a protection on a live server to write a backup.
 *   `CREATE TABLE ... LIKE` copies the primary key and the indexes instead, so
 *   the backup is allowed and is a truer copy besides.
 *
 *   Generated columns cannot be written to, so they are left out of the INSERT
 *   and the server recomputes them.
 *
 * @param {string} base   table to copy from
 * @param {string} into   name of the backup table to create
 * @param {string} from   the FROM / JOIN / WHERE clause, selecting base rows
 * @param {Array}  params placeholders for that clause
 */
async function backupTable({ base, into, from, params = [] }) {
  const [cols] = await pool.query(
    `SELECT COLUMN_NAME AS name
       FROM information_schema.COLUMNS
      WHERE TABLE_SCHEMA = DATABASE()
        AND TABLE_NAME = ?
        AND (GENERATION_EXPRESSION IS NULL OR GENERATION_EXPRESSION = '')
      ORDER BY ORDINAL_POSITION`, [base]);

  if (!cols.length) {
    throw new Error(`Table ${base} reports no columns — is this the right database?`);
  }

  const into_  = cols.map(c => `\`${c.name}\``).join(', ');
  const picked = cols.map(c => `\`${base}\`.\`${c.name}\``).join(', ');

  await pool.query(`CREATE TABLE \`${into}\` LIKE \`${base}\``);
  await pool.query(`INSERT INTO \`${into}\` (${into_}) SELECT ${picked} ${from}`, params);
}

async function main() {
  console.log('\n╔════════════════════════════════════════════╗');
  console.log('║  KKKT — Clear pledge sums                  ║');
  console.log('║  Ref: BSS-KKKT-2026-038                    ║');
  console.log('╚════════════════════════════════════════════╝\n');

  if (!Number.isInteger(YEAR) || YEAR < 2000 || YEAR > 2100) {
    console.error(`❌  --year must be a four-digit year. Got: ${yearArg}`);
    process.exitCode = 1;
    return;
  }

  console.log(APPLY
    ? `MODE: APPLY — rows will be changed for ${YEAR}.`
    : `MODE: DRY RUN — nothing will be written. Add --apply to do it.`);
  reportPaths();

  let conn;
  try {
    // ── 1. What is in scope ────────────────────────────────────────────
    const [campaigns] = await pool.query(
      `SELECT id, name, pledge_year, is_active, target_amount
         FROM pledge_campaigns
        WHERE pledge_year = ?
        ORDER BY id`,
      [YEAR],
    );

    if (campaigns.length === 0) {
      console.log(`No campaigns with pledge_year = ${YEAR}. Nothing to do.`);
      const [years] = await pool.query(
        'SELECT pledge_year, COUNT(*) AS n FROM pledge_campaigns GROUP BY pledge_year ORDER BY pledge_year DESC');
      if (years.length) {
        console.log('\nYears that do have campaigns:');
        years.forEach(y => console.log(`   • ${y.pledge_year}   ${y.n} campaign(s)`));
      }
      return;
    }

    console.log(`── Campaigns in ${YEAR}`);
    campaigns.forEach(c => console.log(
      `   #${String(c.id).padEnd(4)} ${String(c.name).padEnd(28)} ` +
      `target ${money(c.target_amount).padStart(12)}${c.is_active ? '' : '   (inactive)'}`));
    const ids = campaigns.map(c => c.id);
    const ph  = ids.map(() => '?').join(', ');

    // ── 2. What it would change ────────────────────────────────────────
    const mpCols = await columnsOf('member_pledges');
    const ppCols = await columnsOf('pledge_payments');

    const [[before]] = await pool.query(
      `SELECT COUNT(*)                                  AS pledges,
              COALESCE(SUM(annual_amount), 0)           AS pledged,
              SUM(CASE WHEN annual_amount > 0 THEN 1 ELSE 0 END) AS with_amount
              ${mpCols.has('staged_amount')
                ? `, COALESCE(SUM(staged_amount), 0) AS staged,
                     SUM(CASE WHEN staged_amount IS NOT NULL THEN 1 ELSE 0 END) AS staged_rows`
                : ', 0 AS staged, 0 AS staged_rows'}
         FROM member_pledges
        WHERE campaign_id IN (${ph})`,
      ids,
    );

    const [[pay]] = await pool.query(
      `SELECT COUNT(*) AS n, COALESCE(SUM(pp.amount), 0) AS total
         FROM pledge_payments pp
         JOIN member_pledges mp ON mp.id = pp.pledge_id
        WHERE mp.campaign_id IN (${ph})`,
      ids,
    );

    const [byStatus] = await pool.query(
      `SELECT status, COUNT(*) AS n FROM member_pledges
        WHERE campaign_id IN (${ph}) GROUP BY status ORDER BY n DESC`,
      ids,
    );

    const [payBreak] = ppCols.has('source')
      ? await pool.query(
          `SELECT pp.source, pp.status, COUNT(*) AS n, COALESCE(SUM(pp.amount), 0) AS total
             FROM pledge_payments pp
             JOIN member_pledges mp ON mp.id = pp.pledge_id
            WHERE mp.campaign_id IN (${ph})
            GROUP BY pp.source, pp.status ORDER BY n DESC`, ids)
      : [[]];

    console.log(`\n── What will go, for ${YEAR}`);
    console.log(`   pledge rows ..................... ${String(before.pledges).padStart(8)}  (kept, amounts cleared)`);
    console.log(`   of those carrying an amount ..... ${String(before.with_amount).padStart(8)}`);
    console.log(`   pledged total ................... ${money(before.pledged).padStart(8)} TZS  → 0`);
    console.log(`   staged (imported, unauthorised) . ${money(before.staged).padStart(8)} TZS  over ${before.staged_rows} row(s) → cleared`);
    console.log(`   payment rows .................... ${String(pay.n).padStart(8)}  → DELETED`);
    console.log(`   payments total .................. ${money(pay.total).padStart(8)} TZS`);
    console.log(`   campaign targets ................ ${money(campaigns.reduce((a, c) => a + Number(c.target_amount || 0), 0)).padStart(8)} TZS  → 0`);

    if (payBreak.length) {
      console.log('\n   Payments by source and status — this is money already recorded:');
      payBreak.forEach(r => console.log(
        `     ${String(r.source ?? '—').padEnd(10)} ${String(r.status ?? '—').padEnd(22)} ` +
        `${String(r.n).padStart(5)} row(s)  ${money(r.total).padStart(12)} TZS`));
    }

    console.log('\n   Pledge rows by status:');
    byStatus.forEach(r => console.log(`     ${String(r.status ?? '—').padEnd(12)} ${String(r.n).padStart(6)}`));
    console.log(RESET_STATUS
      ? '     → --reset-status given: all of these become active.'
      : '     → left as they are. Pass --reset-status to set them all active.');

    if (!APPLY) {
      console.log('\nDRY RUN — nothing was written.');
      console.log(`Run it for real with:  node backend/clear-pledge-sums.js --year ${YEAR} --apply` +
                  `${RESET_STATUS ? ' --reset-status' : ''}\n`);
      return;
    }

    if (before.pledges === 0 && pay.n === 0) {
      console.log('\nNothing to clear. Stopping before the backup.\n');
      return;
    }

    // ── 3. Back up BEFORE anything changes ─────────────────────────────
    const mpBackup = `zz_backup_member_pledges_${YEAR}_${stamp}`;
    const ppBackup = `zz_backup_pledge_payments_${YEAR}_${stamp}`;
    const pcBackup = `zz_backup_pledge_campaigns_${YEAR}_${stamp}`;

    console.log('\n── Backing up');
    await backupTable({
      base:  'member_pledges',
      into:  mpBackup,
      from:  `FROM member_pledges WHERE campaign_id IN (${ph})`,
      params: ids,
    });
    await backupTable({
      base:  'pledge_payments',
      into:  ppBackup,
      from:  `FROM pledge_payments
                JOIN member_pledges mp ON mp.id = pledge_payments.pledge_id
               WHERE mp.campaign_id IN (${ph})`,
      params: ids,
    });
    await backupTable({
      base:  'pledge_campaigns',
      into:  pcBackup,
      from:  'FROM pledge_campaigns WHERE pledge_year = ?',
      params: [YEAR],
    });

    const [[{ n: mpSaved }]] = await pool.query(`SELECT COUNT(*) AS n FROM \`${mpBackup}\``);
    const [[{ n: ppSaved }]] = await pool.query(`SELECT COUNT(*) AS n FROM \`${ppBackup}\``);
    console.log(`  ✓ ${mpBackup}  ${mpSaved} row(s)`);
    console.log(`  ✓ ${ppBackup}  ${ppSaved} row(s)`);
    console.log(`  ✓ ${pcBackup}  ${campaigns.length} row(s)`);

    // A copy off the database as well, in case the backup tables are dropped
    // with the next migration tidy-up.
    const [mpRows] = await pool.query(`SELECT * FROM \`${mpBackup}\``);
    const [ppRows] = await pool.query(`SELECT * FROM \`${ppBackup}\``);
    const dumpPath = path.join(BACKEND, `pledge-sums-backup-${YEAR}-${stamp}.json`);
    fs.writeFileSync(dumpPath, JSON.stringify(
      { year: YEAR, taken_at: new Date().toISOString(), campaigns, member_pledges: mpRows, pledge_payments: ppRows },
      null, 2));
    console.log(`  ✓ ${path.basename(dumpPath)}`);

    // Refuse to go on if the backup did not capture what we are about to
    // change. Better to stop with everything intact than to clear rows whose
    // only copy is missing.
    if (mpSaved !== Number(before.pledges) || ppSaved !== Number(pay.n)) {
      console.error(`\n❌  Backup does not match: expected ${before.pledges} pledges / ${pay.n} payments, ` +
                    `saved ${mpSaved} / ${ppSaved}. Nothing has been cleared.`);
      process.exitCode = 1;
      return;
    }

    // ── 4. Clear, in one transaction ───────────────────────────────────
    conn = await pool.getConnection();
    await conn.beginTransaction();

    const [delRes] = await conn.query(
      `DELETE pp FROM pledge_payments pp
         JOIN member_pledges mp ON mp.id = pp.pledge_id
        WHERE mp.campaign_id IN (${ph})`, ids);

    const sets = ['annual_amount = 0'];
    if (mpCols.has('is_placeholder'))   sets.push('is_placeholder = 1');
    if (mpCols.has('staged_amount'))    sets.push('staged_amount = NULL');
    if (mpCols.has('import_batch'))     sets.push('import_batch = NULL');
    if (mpCols.has('staged_by'))        sets.push('staged_by = NULL');
    if (mpCols.has('signed_date'))      sets.push('signed_date = NULL');
    if (mpCols.has('rejection_reason')) sets.push('rejection_reason = NULL');
    if (mpCols.has('is_fulfilled'))     sets.push('is_fulfilled = 0');
    if (RESET_STATUS && mpCols.has('status')) sets.push("status = 'active'");

    const [mpRes] = await conn.query(
      `UPDATE member_pledges SET ${sets.join(', ')} WHERE campaign_id IN (${ph})`, ids);

    const [pcRes] = await conn.query(
      'UPDATE pledge_campaigns SET target_amount = 0 WHERE pledge_year = ?', [YEAR]);

    await conn.commit();
    conn.release();
    conn = null;

    console.log('\n── Cleared');
    console.log(`  ✓ ${delRes.affectedRows} payment row(s) deleted`);
    console.log(`  ✓ ${mpRes.affectedRows} pledge row(s) reset  (${sets.join(', ')})`);
    console.log(`  ✓ ${pcRes.affectedRows} campaign target(s) zeroed`);

    // ── 5. Verify ──────────────────────────────────────────────────────
    const [[after]] = await pool.query(
      `SELECT COUNT(*) AS pledges, COALESCE(SUM(annual_amount), 0) AS pledged
         FROM member_pledges WHERE campaign_id IN (${ph})`, ids);
    const [[afterPay]] = await pool.query(
      `SELECT COUNT(*) AS n FROM pledge_payments pp
         JOIN member_pledges mp ON mp.id = pp.pledge_id
        WHERE mp.campaign_id IN (${ph})`, ids);

    console.log('\n── After');
    console.log(`   pledge rows ..... ${after.pledges}  (was ${before.pledges} — unchanged, as intended)`);
    console.log(`   pledged total ... ${money(after.pledged)} TZS`);
    console.log(`   payment rows .... ${afterPay.n}`);

    const clean = Number(after.pledges) === Number(before.pledges)
      && Number(after.pledged) === 0 && Number(afterPay.n) === 0;
    if (!clean) {
      console.error('\n⚠   Not what was expected. The backups are listed above — check before importing.');
      process.exitCode = 1;
      return;
    }

    // ── 6. How to put it back ──────────────────────────────────────────
    const restoreCols = [...mpCols].filter(c =>
      ['annual_amount', 'staged_amount', 'import_batch', 'staged_by', 'signed_date',
       'rejection_reason', 'is_fulfilled', 'is_placeholder', 'status'].includes(c));

    const restore = [
      '-- Puts back exactly what was cleared. Run as one block.',
      'START TRANSACTION;',
      `INSERT INTO pledge_payments SELECT * FROM \`${ppBackup}\`;`,
      'UPDATE member_pledges mp',
      `  JOIN \`${mpBackup}\` b ON b.id = mp.id`,
      `  SET ${restoreCols.map(c => `mp.${c} = b.${c}`).join(',\n      ')};`,
      'UPDATE pledge_campaigns pc',
      `  JOIN \`${pcBackup}\` b ON b.id = pc.id`,
      '  SET pc.target_amount = b.target_amount;',
      'COMMIT;',
    ].join('\n');

    const restorePath = path.join(BACKEND, `restore-pledge-sums-${YEAR}-${stamp}.sql`);
    fs.writeFileSync(restorePath, restore + '\n');

    console.log('\n✅  Done.\n');
    console.log('📋  To undo all of it:');
    console.log(`      mysql < ${restorePath}`);
    console.log('\n    Or paste this:\n');
    console.log(restore.split('\n').map(l => '      ' + l).join('\n'));
    console.log('\n    Keep the three zz_backup_* tables until the real figures are in and');
    console.log('    checked. Drop them afterwards; they are copies of member data.\n');

  } catch (err) {
    if (conn) {
      try { await conn.rollback(); console.error('\n↩  Rolled back — nothing was changed.'); } catch { /* nothing to do */ }
      conn.release();
    }
    console.error('\n❌  Error:', err.message);
    explainDbError(err);
    process.exitCode = 1;
  } finally {
    // Guarded: when the connection never came up, end() throws too, and from
    // a finally that replaces the message explaining what happened.
    await pool.end().catch(() => {});
  }
}

main();