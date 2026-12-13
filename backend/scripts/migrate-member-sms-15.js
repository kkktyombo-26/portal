/**
 * migrate-member-sms-15.js
 * ────────────────────────
 * Migration: a record of every pledge SMS sent to one member
 * Ref: BSS-KKKT-2026-041
 *
 * WHY
 * ───
 * The Pledges tab can now send a member an SMS about their own pledges —
 * a balance reminder, a receipt, a note that no amount has been stated. The
 * message quotes their money, costs the parish per segment, and cannot be
 * recalled once it has left.
 *
 * So each one is written down: who sent it, to which number, which template
 * it started from, whether the sender edited it, the exact text that went,
 * and whether the gateway took it. Without that the only record of what a
 * member was told is the member's own handset.
 *
 * ⚠ WHAT THIS TABLE IS NOT
 * ────────────────────────
 * It is NOT pledge_import_notifications. That one is keyed by import batch
 * and exists to stop a retry messaging the same 400 people twice. This one
 * is an audit trail for single, deliberate sends by a named person, and it
 * has no de-duplication at all — sending the same reminder twice next month
 * is a normal thing to do.
 *
 * ⚠ NEVER USE DOUBLE QUOTES FOR A SQL STRING HERE.
 * This parish runs MySQL with ANSI_QUOTES in sql_mode, where a double quote
 * is an IDENTIFIER quote. COMMENT "..." parses as a column name and the
 * CREATE TABLE fails with errno 1064. Single quotes mean the same thing
 * under both modes; comments below are written without apostrophes so they
 * never need escaping.
 *
 * ⚠ sql_require_primary_key IS ON on this server.
 * Every table needs a key. This one has an AUTO_INCREMENT primary key, so it
 * is fine — but do not add a helper table here without one.
 *
 * Safe to run twice: every statement is IF NOT EXISTS, and the table starts
 * empty. Deploying this sends nothing and changes nobody's access.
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

// ─── Helpers ──────────────────────────────────────────────────────────────
async function run(label, sql, params = []) {
  try {
    await pool.query(sql, params);
    console.log(`  ✓ ${label}`);
  } catch (err) {
    console.error(`  ✗ ${label}: ${err.message}`);
    throw err;
  }
}

async function tableExists(name) {
  const [[row]] = await pool.query(
    `SELECT COUNT(*) AS n
       FROM information_schema.TABLES
      WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ?`, [name]);
  return Number(row.n) > 0;
}

async function main() {
  console.log('');
  console.log('╔══════════════════════════════════════════╗');
  console.log('║  KKKT — member SMS log 15                   ║');
  console.log('║  Ref: BSS-KKKT-2026-041                     ║');
  console.log('╚══════════════════════════════════════════╝');
  console.log('');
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

  const existed = await tableExists('pledge_member_sms');
  if (existed) {
    console.log('  pledge_member_sms is already here — nothing to create.\n');
  }

  console.log('── Creating');

  // member_id and sent_by are NOT foreign keys to users.
  //
  // A member who leaves the parish, or a clerk whose account is removed,
  // must not take the record of what was sent with them. ON DELETE SET NULL
  // would keep the row but lose the only thing that identifies it; a plain
  // column keeps the id readable against a historic export.
  await run('pledge_member_sms', `
    CREATE TABLE IF NOT EXISTS pledge_member_sms (
      id           INT AUTO_INCREMENT PRIMARY KEY,
      member_id    INT          NOT NULL COMMENT 'users.id of the recipient',
      sent_by      INT          NOT NULL COMMENT 'users.id of whoever pressed send',
      phone        VARCHAR(20)  NOT NULL COMMENT 'the number as it was dialled, canonical form',
      template_id  VARCHAR(32)  NOT NULL COMMENT 'which template it started from',
      edited       TINYINT(1)   NOT NULL DEFAULT 0 COMMENT '1 when the sender changed the text',
      message      TEXT         NOT NULL COMMENT 'the exact text that went out',
      segments     SMALLINT     NOT NULL DEFAULT 1 COMMENT 'parts billed by the gateway',
      campaign_id  INT          NULL COMMENT 'set when the message was about one campaign',
      pledge_year  SMALLINT     NULL,
      status       ENUM('sent','failed') NOT NULL,
      reason       VARCHAR(255) NULL COMMENT 'gateway reason when status is failed',
      created_at   TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
      KEY idx_member (member_id, created_at),
      KEY idx_sender (sent_by, created_at),
      KEY idx_status (status, created_at)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
      COMMENT='One row per pledge SMS sent to one member. Audit only.'
  `);

  console.log('\n── Verifying');
  const [cols] = await pool.query(`
    SELECT COLUMN_NAME, COLUMN_TYPE, IS_NULLABLE
      FROM information_schema.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'pledge_member_sms'
     ORDER BY ORDINAL_POSITION`);
  if (!cols.length) throw new Error('pledge_member_sms was not created.');
  for (const c of cols) {
    console.log(`  ${c.COLUMN_NAME.padEnd(12)} ${c.COLUMN_TYPE}${c.IS_NULLABLE === 'YES' ? ' NULL' : ''}`);
  }

  const [[{ n }]] = await pool.query('SELECT COUNT(*) AS n FROM pledge_member_sms');
  console.log(`\n  ${n} row(s). ${existed ? 'Table was already present.' : 'Starts empty, as it should.'}`);
  console.log('\n✅ Done. Nothing was sent and nobody’s access changed.\n');
}

main()
  .catch((err) => {
    console.error('\n❌  Error:', err.message);
    explainDbError(err);
    process.exitCode = 1;
  })
  .finally(async () => {
    // Guarded: a pool that failed to open throws from end() and would replace
    // the real error above with a second stack about a closed pool.
    await pool.end().catch(() => {});
  });