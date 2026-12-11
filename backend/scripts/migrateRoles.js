/**
 * migrate-user-roles-14.js
 * ────────────────────────
 * Migration: a member may hold more than one role
 * Ref: BSS-KKKT-2026-027
 *
 * WHY
 * ───
 * At KKKT DMP Yombo one person is routinely two things. The Mweka Hazina is
 * also a Mzee wa Kanisa. The Katibu Msaidizi also runs a jumuiya. Until now
 * users.role held exactly one value, so whoever assigned it had to choose
 * which half of somebody's job the system would know about — and the other
 * half simply did not work for them.
 *
 * ⚠ WHAT THIS TABLE IS NOT
 * ────────────────────────
 * It does NOT hold the primary role. users.role and users.department stay
 * exactly as they are: still single, still what the identity strip shows,
 * still what every existing query reads. This table holds the ADDITIONAL
 * roles and nothing else.
 *
 * That split is deliberate, and the alternative is worse. Had the primary
 * been copied in here as well, changing somebody's role on the members
 * screen would update users.role and leave a stale row behind — and the
 * resolver, which unions the two, would hand the person back the role they
 * were just moved off. A demotion that silently does nothing is the kind of
 * bug nobody finds until it matters.
 *
 * So: the table starts EMPTY. Deploying this changes no one's access. Access
 * changes only when somebody is deliberately given a second role.
 *
 * ⚠ NEVER USE DOUBLE QUOTES FOR A SQL STRING HERE.
 * The first cut wrote COMMENT "Only for role 'admin'..." with double quotes,
 * because the text contained apostrophes. That is a valid string literal in
 * default MySQL and a SYNTAX ERROR on this parish's server, which runs with
 * ANSI_QUOTES in sql_mode — there a double quote is an IDENTIFIER quote, so
 * the comment parsed as a column name and the whole CREATE TABLE failed with
 * errno 1064. Single quotes mean the same thing under both modes. Write
 * comments without apostrophes rather than switching quote style.
 *
 * ⚠ department is NOT NULL DEFAULT '' on purpose.
 * MySQL treats NULLs as distinct in a UNIQUE index, so with a nullable
 * column (12, 'elder', NULL) could be inserted twice over and the key would
 * not complain. The empty string makes the uniqueness real.
 *
 * Safe to run twice.
 *
 * Usage (from project root):
 *   node backend/migrate-user-roles-14.js
 *   node backend/migrate-user-roles-14.js --dry-run
 */

const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });

const pool = require('../config/db');
const { ROLE_LIST, DEPARTMENT_LIST } = require('../config/permissions');

const DRY_RUN = process.argv.includes('--dry-run');

async function run(label, sql) {
  if (DRY_RUN) { console.log(`  · ${label} (dry run, not applied)`); return null; }
  try {
    const [res] = await pool.query(sql);
    console.log(`  ✓ ${label}`);
    return res;
  } catch (err) {
    if ([1050, 1060, 1061, 1826].includes(err.errno)) {
      console.log(`  ~ ${label} (already there, skipped)`);
      return null;
    }
    console.error(`  ✗ ${label}`);
    console.error(`    MySQL error ${err.errno}: ${err.message}`);
    throw err;
  }
}

async function main() {
  console.log('\n╔══════════════════════════════════════════════╗');
  console.log('║  KKKT — Additional roles 14                 ║');
  console.log('║  Ref: BSS-KKKT-2026-027                     ║');
  console.log('╚══════════════════════════════════════════════╝\n');
  if (DRY_RUN) console.log('   DRY RUN — nothing will be written.\n');

  try {
    console.log('── 1. Table');

    await run('user_roles', `
      CREATE TABLE IF NOT EXISTS user_roles (
        id          INT AUTO_INCREMENT PRIMARY KEY,
        user_id     INT         NOT NULL,
        role        VARCHAR(32) NOT NULL
                    COMMENT 'One of config/permissions ROLE_LIST',
        department  VARCHAR(16) NOT NULL DEFAULT ''
                    COMMENT 'Only for role admin. Empty string not NULL so UNIQUE works',
        granted_by  INT         NULL,
        created_at  TIMESTAMP   NOT NULL DEFAULT CURRENT_TIMESTAMP,
        UNIQUE KEY uq_user_role (user_id, role, department),
        KEY idx_user_roles_user (user_id),
        CONSTRAINT fk_user_roles_user
          FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE,
        CONSTRAINT fk_user_roles_grantor
          FOREIGN KEY (granted_by) REFERENCES users (id) ON DELETE SET NULL
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
        COMMENT='ADDITIONAL roles only. The primary stays on users.role.'
    `);

    if (!DRY_RUN) {
      console.log('\n── 2. Verify');

      const [cols] = await pool.query(`
        SELECT COLUMN_NAME, COLUMN_TYPE, IS_NULLABLE, COLUMN_DEFAULT
          FROM information_schema.COLUMNS
         WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'user_roles'
         ORDER BY ORDINAL_POSITION
      `);
      if (!cols.length) {
        console.error('\n❌  user_roles was not created.');
        process.exit(1);
      }
      cols.forEach(c => console.log(`  ✓ ${c.COLUMN_NAME.padEnd(12)} ${c.COLUMN_TYPE}` +
        `${c.IS_NULLABLE === 'NO' ? ' NOT NULL' : ''}`));

      const [[dept]] = await pool.query(`
        SELECT IS_NULLABLE FROM information_schema.COLUMNS
         WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'user_roles'
           AND COLUMN_NAME = 'department'
      `);
      if (dept.IS_NULLABLE === 'YES') {
        console.log('\n⚠   department is NULLABLE. MySQL does not enforce UNIQUE across');
        console.log('    NULLs, so the same role could be added to one member twice.');
        console.log("    Fix: ALTER TABLE user_roles MODIFY department VARCHAR(16) NOT NULL DEFAULT '';");
      }

      const [[{ n: existing }]] = await pool.query('SELECT COUNT(*) AS n FROM user_roles');
      console.log(`\n📋  ${existing} additional role assignment(s) on file`);
      console.log('    The table is meant to be empty until somebody is deliberately');
      console.log('    given a second role. Nobody\'s access changed by running this.');

      // The primary roles, for orientation — these live on users and are NOT
      // copied in here.
      const [dist] = await pool.query(`
        SELECT role, department, COUNT(*) AS n
          FROM users GROUP BY role, department ORDER BY n DESC
      `);
      console.log('\n📋  Primary roles (users.role — unchanged by this migration):');
      dist.forEach(r => {
        const label = r.department ? `${r.role}:${r.department}` : r.role;
        console.log(`   • ${label.padEnd(22)} ${r.n}`);
      });

      // An auditor cannot be combined with anything, so flag any that exist
      // before somebody tries.
      const [[{ n: auditors }]] = await pool.query(
        "SELECT COUNT(*) AS n FROM users WHERE role = 'auditor'");
      if (auditors > 0) {
        console.log(`\n⚠   ${auditors} account(s) hold the Auditor role. A second role`);
        console.log('    cannot be added to them — the independence is the point of');
        console.log('    the role. See canCombine() in config/permissions.js.');
      }

      console.log(`\n    Roles that may be assigned:  ${ROLE_LIST.join(', ')}`);
      console.log(`    Departments (role 'admin'):  ${DEPARTMENT_LIST.join(', ')}`);
    }

    console.log('\n✅  Migration 14 complete.\n');
    console.log('    Next: deploy config/permissions.js, services/userRoles.js,');
    console.log('    middleware/auth.js and the controllers, then sign out and in');
    console.log('    again — a token minted before this carries no extra roles.\n');
    process.exit(0);
  } catch (err) {
    console.error('\n❌  Migration failed:', err.message);
    process.exit(1);
  }
}

main();