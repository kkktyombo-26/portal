/**
 * clear-projects.js
 * ─────────────────
 * Empty the projects module so the parish can enter the real records.
 * Ref: BSS-KKKT-2026-043
 *
 * Usage — run it from anywhere; it finds the backend itself:
 *   node backend/scripts/clear-projects.js                ← DRY RUN. Writes nothing.
 *   node backend/scripts/clear-projects.js --apply        ← does it
 *   node backend/scripts/clear-projects.js --apply --keep-land
 *
 * WHAT IT CLEARS
 * ──────────────
 * Every row in all eight tables of BSS-KKKT-2026-008:
 *
 *   contract_variations   project_payments      project_documents
 *   project_photos        project_contracts     projects
 *   land_asset_documents  land_assets
 *
 * Land is included because the parish asked for it. --keep-land leaves the
 * §9 register and its title deeds alone and clears only the project side.
 *
 * ⚠ IT DOES NOT TOUCH R2.
 *
 * project_photos, project_documents and land_asset_documents hold URLs, not
 * files. Deleting the rows orphans every uploaded object — progress photos,
 * contracts, permits, TITLE DEEDS — and leaves them paid for and unreachable
 * because the only record of where they were is the row being deleted.
 *
 * So every URL is written to r2-orphans-<stamp>.txt BEFORE anything is
 * removed. Keep that file. It is the only way to find those objects again,
 * whether to delete them or to put the rows back.
 *
 * ⚠ BACKUPS FIRST, ALWAYS.
 *
 * Eight zz_backup_* tables are made with CREATE TABLE ... LIKE (this server
 * runs with sql_require_primary_key ON, so a table built from a SELECT is
 * refused), the rows are counted against the originals, a JSON dump is
 * written, and only then does a single transaction delete anything. If any
 * count disagrees, nothing is deleted.
 *
 * ⚠ IT CHANGES NOBODY'S ACCESS.
 *
 * Who may see or edit projects is config/permissions.js, not this script.
 * As things stand: super_admin and admin:milki hold miradi, mikataba and
 * ardhi in full; admin:fedha and mhasibu can also create and edit projects;
 * member, auditor and mweka_hazina can read them. Deleting the rows leaves
 * all of that exactly as it is.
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

const APPLY     = process.argv.includes('--apply');
const KEEP_LAND = process.argv.includes('--keep-land');

/**
 * Children first. The migration declares ON DELETE CASCADE, but deleting in
 * dependency order works whether or not the deployed schema actually carries
 * those constraints — and a missing CASCADE would otherwise leave orphan rows
 * that no screen lists and nobody finds.
 *
 * projects is removed BEFORE land_assets: projects.land_asset_id is
 * ON DELETE SET NULL, so the other order would briefly rewrite rows that are
 * about to be deleted anyway.
 */
const PROJECT_TABLES = [
  'contract_variations',
  'project_payments',
  'project_documents',
  'project_photos',
  'project_contracts',
  'projects',
];
const LAND_TABLES = ['land_asset_documents', 'land_assets'];

/** Where the uploaded files are named. */
const FILE_COLUMNS = {
  project_photos:       ['file_url', 'thumbnail_url'],
  project_documents:    ['file_url'],
  land_asset_documents: ['file_url'],
};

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

const money = (n) => Number(n ?? 0).toLocaleString('en-US');

/** Does this table exist in the current database? */
async function exists(table) {
  const [[row]] = await pool.query(
    `SELECT COUNT(*) AS n FROM information_schema.TABLES
      WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ?`, [table]);
  return Number(row.n) > 0;
}

async function countOf(table) {
  const [[row]] = await pool.query(`SELECT COUNT(*) AS n FROM \`${table}\``);
  return Number(row.n);
}

async function main() {
  console.log('');
  console.log('╔══════════════════════════════════════════╗');
  console.log('║  KKKT — Clear the projects module          ║');
  console.log('║  Ref: BSS-KKKT-2026-043                     ║');
  console.log('╚══════════════════════════════════════════╝');
  console.log('');
  console.log(APPLY
    ? 'MODE: APPLY — rows will be deleted.'
    : 'MODE: DRY RUN — nothing will be written. Add --apply to do it.');
  console.log(KEEP_LAND
    ? '      --keep-land: the land register and its title deeds are left alone.'
    : '      Land assets and their documents WILL be cleared. Pass --keep-land to spare them.');
  reportPaths();

  try {
    await pool.query('SELECT 1');
    console.log('✅ Database connected\n');
  } catch (err) {
    console.error('❌ Database connection failed:', err.message);
    explainDbError(err);
    process.exitCode = 1;
    return;
  }

  const tables = KEEP_LAND ? PROJECT_TABLES : [...PROJECT_TABLES, ...LAND_TABLES];

  // A table the migration never created is skipped rather than fatal: a
  // parish that has not run every migration should still be able to clear
  // what it does have.
  const present = [];
  for (const t of tables) {
    if (await exists(t)) present.push(t);
    else console.log(`   ⚠ ${t} is not in this database — skipped.`);
  }
  if (!present.length) {
    console.log('\nNothing to do: none of the project tables exist here.\n');
    return;
  }

  // ── What is there ───────────────────────────────────────────────────────
  console.log('── What is there now');
  const before = {};
  let totalRows = 0;
  for (const t of present) {
    before[t] = await countOf(t);
    totalRows += before[t];
    console.log(`   ${t.padEnd(22)} ${String(before[t]).padStart(6)} row(s)`);
  }

  if (totalRows === 0) {
    console.log('\n   Every table is already empty. Nothing to delete.\n');
    return;
  }

  // The projects themselves, by name, so this is recognisable as the
  // parish's own data rather than a row count.
  if (before.projects > 0) {
    const [projects] = await pool.query(`
      SELECT id, name, status, budget, total_paid FROM projects ORDER BY id`);
    console.log('\n── Projects that will go');
    for (const p of projects) {
      console.log(`   #${String(p.id).padEnd(4)} ${String(p.name).slice(0, 34).padEnd(36)}` +
                  `${String(p.status).padEnd(11)} bajeti ${money(p.budget).padStart(14)}` +
                  `  imelipwa ${money(p.total_paid).padStart(14)}`);
    }
    const [[sums]] = await pool.query(
      `SELECT COALESCE(SUM(budget),0) AS b, COALESCE(SUM(total_paid),0) AS p FROM projects`);
    console.log(`   ${''.padEnd(41)}${'TOTAL'.padEnd(11)} bajeti ${money(sums.b).padStart(14)}` +
                `  imelipwa ${money(sums.p).padStart(14)}`);
  }

  if (before.project_payments > 0) {
    const [[pay]] = await pool.query(
      `SELECT COUNT(*) AS n, COALESCE(SUM(amount),0) AS total FROM project_payments`);
    console.log(`\n   ⚠ ${pay.n} payment record(s) worth ${money(pay.total)} TZS — money already recorded as paid.`);
  }
  if (!KEEP_LAND && before.land_assets > 0) {
    const [[land]] = await pool.query(
      `SELECT COUNT(*) AS n, COALESCE(SUM(valuation),0) AS v FROM land_assets`);
    console.log(`   ⚠ ${land.n} land asset(s) valued at ${money(land.v)} TZS, with their title deeds.`);
  }

  // ── The files nobody else will remember ─────────────────────────────────
  const orphans = [];
  for (const [table, cols] of Object.entries(FILE_COLUMNS)) {
    if (!present.includes(table)) continue;
    const select = cols.join(', ');
    const [rows] = await pool.query(`SELECT id, ${select} FROM \`${table}\``);
    for (const r of rows) {
      for (const c of cols) {
        if (r[c]) orphans.push(`${table}\t${r.id}\t${c}\t${r[c]}`);
      }
    }
  }
  console.log(`\n   ${orphans.length} uploaded file(s) in R2 will be orphaned — the rows that`);
  console.log('   point at them are what is being deleted. They are NOT removed from');
  console.log('   R2 by this script, and nothing else records where they were.');

  if (!APPLY) {
    console.log('\n── Dry run — nothing was written.');
    console.log(`   ${totalRows} row(s) across ${present.length} table(s) would be deleted.`);
    console.log('   Run again with --apply to do it.\n');
    return;
  }

  // ── Backup ──────────────────────────────────────────────────────────────
  const stamp = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14);

  console.log('\n── Backing up');
  const backups = {};
  for (const t of present) {
    const into = `zz_backup_${t}_${stamp}`;
    await backupTable({ base: t, into, from: `FROM \`${t}\`` });
    const saved = await countOf(into);
    backups[t] = { into, saved };
    const ok = saved === before[t];
    console.log(`  ${ok ? '✓' : '✗'} ${into.padEnd(44)} ${String(saved).padStart(6)} row(s)`);
    if (!ok) {
      console.error(`\n❌  ${into} holds ${saved} rows but ${t} has ${before[t]}.`);
      console.error('    Nothing has been deleted. Investigate before running again.\n');
      process.exitCode = 1;
      return;
    }
  }

  // The R2 list, written before any delete.
  const orphanPath = path.join(BACKEND, `r2-orphans-${stamp}.txt`);
  fs.writeFileSync(orphanPath,
    '# Files left in R2 after clear-projects.js\n' +
    `# Written ${new Date().toISOString()} before any row was deleted.\n` +
    '# table\trow_id\tcolumn\turl\n' +
    orphans.join('\n') + (orphans.length ? '\n' : ''), 'utf8');
  console.log(`  ✓ ${path.basename(orphanPath)}  ${orphans.length} file URL(s)`);

  // A copy off the database as well, in case the backup tables are dropped
  // with the next migration tidy-up.
  const dump = {};
  for (const t of present) {
    const [rows] = await pool.query(`SELECT * FROM \`${backups[t].into}\``);
    dump[t] = rows;
  }
  const dumpPath = path.join(BACKEND, `projects-backup-${stamp}.json`);
  fs.writeFileSync(dumpPath, JSON.stringify({
    taken_at: new Date().toISOString(),
    keep_land: KEEP_LAND,
    counts: before,
    tables: dump,
  }, null, 2), 'utf8');
  console.log(`  ✓ ${path.basename(dumpPath)}`);

  // ── Delete ──────────────────────────────────────────────────────────────
  console.log('\n── Deleting');
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    for (const t of present) {
      const [res] = await conn.query(`DELETE FROM \`${t}\``);
      console.log(`   ${t.padEnd(22)} ${String(res.affectedRows).padStart(6)} deleted`);
    }
    await conn.commit();
  } catch (err) {
    await conn.rollback().catch(() => {});
    console.error('\n❌  Rolled back — nothing was changed.');
    console.error('   ', err.message);
    explainDbError(err);
    process.exitCode = 1;
    return;
  } finally {
    conn.release();
  }

  // ── Verify ──────────────────────────────────────────────────────────────
  console.log('\n── Verifying');
  let bad = 0;
  for (const t of present) {
    const n = await countOf(t);
    if (n !== 0) { bad += 1; console.log(`   ✗ ${t} still holds ${n} row(s)`); }
  }
  if (bad === 0) console.log(`   ✓ all ${present.length} table(s) empty`);

  // ── How to undo it ──────────────────────────────────────────────────────
  //
  // Restores from the backup TABLES, not from generated INSERTs: SELECT *
  // carries the original ids, so every foreign key lines up again. Parents
  // before children, which is the reverse of the delete order.
  const restorePath = path.join(BACKEND, `restore-projects-${stamp}.sql`);
  const restoreOrder = [...present].reverse();
  fs.writeFileSync(restorePath,
    `-- Undo clear-projects.js, run ${new Date().toISOString()}\n` +
    `-- Parents before children: the reverse of the delete order.\n` +
    `-- The ids are the originals, so foreign keys line up again.\n\n` +
    'START TRANSACTION;\n' +
    restoreOrder.map(t => `INSERT INTO \`${t}\` SELECT * FROM \`${backups[t].into}\`;`).join('\n') +
    '\nCOMMIT;\n\n' +
    '-- The uploaded files are NOT restored by this: they were never deleted,\n' +
    `-- only orphaned. See ${path.basename(orphanPath)} for where they are.\n`,
    'utf8');

  console.log('\n── If this was a mistake');
  console.log(`      mysql < ${restorePath}`);
  console.log(`   or read ${path.basename(dumpPath)}`);
  console.log(`\n   The ${orphans.length} R2 file(s) were not deleted. They are listed in`);
  console.log(`   ${path.basename(orphanPath)} — keep it whether you mean to restore or tidy up.\n`);

  console.log(bad === 0
    ? '✅ Done. Enter the real projects.\n'
    : '⚠  Finished with problems — see above.\n');
}

main()
  .catch((err) => {
    console.error('\n❌  Error:', err.message);
    explainDbError(err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await pool.end().catch(() => {});
  });