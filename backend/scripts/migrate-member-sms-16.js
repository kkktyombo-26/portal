/**
 * migrate-member-sms-16.js
 * ────────────────────────
 * Migration: a record of every message sent to members from the register
 * Ref: BSS-KKKT-2026-046
 *
 * WHY
 * ───
 * The members page can now select people by hand and message them — up to
 * three hundred in one press, none of which can be recalled. Each message
 * costs the parish per segment and arrives in somebody's hand with the
 * parish's name on it.
 *
 * So each one is written down: which run it belonged to, who sent it, who it
 * reached, which template it started from, whether the sender rewrote it, the
 * exact text, and whether the gateway took it.
 *
 * ⚠ WHAT THIS TABLE IS NOT
 * ────────────────────────
 * It is NOT pledge_member_sms (migration 15). That one records messages about
 * a member's own pledges, gated on uwakili:delete, one recipient at a time.
 * This one records parish notices gated on usajili:write, sent to many at
 * once, and carries a `batch` so a run of three hundred reads as one entry
 * rather than three hundred.
 *
 * ⚠ NEVER USE DOUBLE QUOTES FOR A SQL STRING HERE.
 * This parish runs MySQL with ANSI_QUOTES in sql_mode, where a double quote
 * is an IDENTIFIER quote. COMMENT "..." parses as a column name and the
 * CREATE TABLE fails with errno 1064.
 *
 * ⚠ sql_require_primary_key IS ON on this server, so every table needs a key.
 *
 * Safe to run twice. Deploying this sends nothing and changes nobody's
 * access.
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
  console.log('\u2554\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2557');
  console.log('\u2551  KKKT \u2014 member message log 16            \u2551');
  console.log('\u2551  Ref: BSS-KKKT-2026-046                     \u2551');
  console.log('\u255a\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u255d');
  console.log('');
  reportPaths();

  try {
    await pool.query('SELECT 1');
    console.log('\u2705 Database connected\n');
  } catch (err) {
    console.error('\u274c Database connection failed:', err.message);
    explainDbError(err);
    process.exitCode = 1;
    return;
  }

  const existed = await tableExists('member_sms');
  if (existed) console.log('  member_sms is already here \u2014 nothing to create.\n');

  console.log('\u2500\u2500 Creating');

  // member_id and sent_by are NOT foreign keys to users: a member who leaves
  // the parish must not take the record of what they were told with them.
  await run('member_sms', `
    CREATE TABLE IF NOT EXISTS member_sms (
      id           INT AUTO_INCREMENT PRIMARY KEY,
      batch        VARCHAR(40)  NOT NULL COMMENT 'one id for a whole send, so 300 rows read as one run',
      member_id    INT          NOT NULL COMMENT 'users.id of the recipient',
      sent_by      INT          NOT NULL COMMENT 'users.id of whoever pressed send',
      phone        VARCHAR(20)  NOT NULL COMMENT 'the number as dialled, canonical form',
      template_id  VARCHAR(32)  NOT NULL COMMENT 'which template it started from',
      edited       TINYINT(1)   NOT NULL DEFAULT 0 COMMENT '1 when the sender changed the text',
      message      TEXT         NOT NULL COMMENT 'the exact text that went to THIS member',
      segments     SMALLINT     NOT NULL DEFAULT 1 COMMENT 'parts billed by the gateway',
      status       ENUM('sent','failed') NOT NULL,
      reason       VARCHAR(255) NULL COMMENT 'gateway reason when status is failed',
      created_at   TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
      KEY idx_batch  (batch),
      KEY idx_member (member_id, created_at),
      KEY idx_sender (sent_by, created_at),
      KEY idx_status (status, created_at)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
      COMMENT='One row per message sent to one member from the register. Audit only.'
  `);

  console.log('\n\u2500\u2500 Verifying');
  const [cols] = await pool.query(`
    SELECT COLUMN_NAME, COLUMN_TYPE, IS_NULLABLE
      FROM information_schema.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'member_sms'
     ORDER BY ORDINAL_POSITION`);
  if (!cols.length) throw new Error('member_sms was not created.');
  for (const c of cols) {
    console.log(`  ${c.COLUMN_NAME.padEnd(12)} ${c.COLUMN_TYPE}${c.IS_NULLABLE === 'YES' ? ' NULL' : ''}`);
  }

  const [[{ n }]] = await pool.query('SELECT COUNT(*) AS n FROM member_sms');
  console.log(`\n  ${n} row(s). ${existed ? 'Table was already present.' : 'Starts empty, as it should.'}`);
  console.log('\n\u2705 Done. Nothing was sent and nobody\u2019s access changed.\n');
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