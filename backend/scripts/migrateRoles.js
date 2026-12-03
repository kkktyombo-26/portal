/**
 * migrate-member-profile-03.js
 * ────────────────────────────
 * Migration: role model expansion + department scoping
 * Ref: BSS-KKKT-2026-003
 * Follows: BSS-KKKT-2026-002 (migrate-member-profile-02.js)
 *
 * Why this exists
 * ───────────────
 * The system had four roles (pastor, elder, group_leader, member). The
 * parish role spec needs eleven, plus a department for the four admin
 * committees, because `role = 'admin'` alone cannot distinguish a Milki
 * admin from a Fedha admin.
 *
 * Role mapping applied below:
 *   pastor        → super_admin     (Mchungaji, Katibu)
 *   elder         → elder           (unchanged)
 *   group_leader  → group_leader    (unchanged)
 *   member        → member          (unchanged)
 *
 * New roles, assigned by hand afterwards (see the closing note):
 *   admin (+ department), mweka_hazina, mhasibu, auditor,
 *   muinjilisti, mtheolojia, parish_worker
 *
 * The enum change is done in three steps, not one. ALTER TABLE ... MODIFY
 * to the final ENUM while rows still read 'pastor' would coerce every
 * unmatched value to '' — silently stripping the pastor's own access.
 * So: widen to VARCHAR, remap, then narrow.
 *
 * No AFTER clauses: a missing anchor column raises errno 1054, which is
 * not in the skip list, and would abort the run.
 *
 * Usage (run from project root):
 *   node backend/migrate-roles-03.js
 */

const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });

const pool = require('../config/db');

const ROLE_VALUES = [
  'super_admin', 'admin', 'mweka_hazina', 'mhasibu', 'auditor',
  'elder', 'group_leader', 'muinjilisti', 'mtheolojia',
  'parish_worker', 'member',
];

const DEPARTMENT_VALUES = ['milki', 'tehama', 'fedha', 'katibu'];

const ROLE_ENUM = ROLE_VALUES.map(r => `'${r}'`).join(',');
const DEPT_ENUM = DEPARTMENT_VALUES.map(d => `'${d}'`).join(',');

// ── Helper: run a query and log result ──────────────────────────────────────
async function run(label, sql, params = []) {
  try {
    const [res] = await pool.query(sql, params);
    const extra = res && res.affectedRows != null ? ` (${res.affectedRows} rows)` : '';
    console.log(`  ✓ ${label}${extra}`);
    return res;
  } catch (err) {
    // 1060 = Duplicate column, 1061 = Duplicate index — safe to skip
    if ([1060, 1061].includes(err.errno)) {
      console.log(`  ~ ${label} (already exists, skipped)`);
      return null;
    }
    console.error(`  ✗ ${label}`);
    console.error(`    MySQL error ${err.errno}: ${err.message}`);
    throw err;
  }
}

// ─────────────────────────────────────────────────────────────────────────────

async function main() {
  console.log('\n╔══════════════════════════════════════════════╗');
  console.log('║  KKKT — Role Model Migration 03             ║');
  console.log('║  Ref: BSS-KKKT-2026-003                     ║');
  console.log('╚══════════════════════════════════════════════╝\n');

  try {

    // ── 0. Snapshot before touching anything ─────────────────
    console.log('── 0. Current role distribution');

    const [before] = await pool.query(`
      SELECT role, COUNT(*) AS n FROM users GROUP BY role ORDER BY n DESC
    `);
    before.forEach(r =>
      console.log(`     ${String(r.role ?? 'NULL').padEnd(16)} ${r.n}`)
    );
    if (before.length === 0) console.log('     (no rows)');

    // Anything not in the known-old set would be coerced to '' by the
    // narrowing step. Stop now rather than lose it.
    const KNOWN_OLD = new Set([
      'pastor', 'elder', 'group_leader', 'member', ...ROLE_VALUES,
    ]);
    const unknown = before
      .map(r => r.role)
      .filter(r => r != null && !KNOWN_OLD.has(r));

    if (unknown.length) {
      console.error(`\n❌  Unmapped role value(s): ${unknown.join(', ')}`);
      console.error('    Add a mapping below before re-running, or these rows');
      console.error('    would be blanked by the ENUM narrowing step.');
      process.exit(1);
    }

    // ── 1. Widen role so the remap cannot be coerced ─────────
    console.log('\n── 1. Widen role column');

    await run('role → VARCHAR(32)', `
      ALTER TABLE users MODIFY COLUMN role VARCHAR(32) NOT NULL DEFAULT 'member'
    `);

    // ── 2. Remap retired role names ──────────────────────────
    console.log('\n── 2. Remap role values');

    await run("pastor → super_admin", `
      UPDATE users SET role = 'super_admin' WHERE role = 'pastor'
    `);

    // Defensive: a NULL or empty role would fail the NOT NULL narrowing.
    await run("blank/NULL role → member", `
      UPDATE users SET role = 'member'
       WHERE role IS NULL OR role = ''
    `);

    // ── 3. Department column for admin scoping ───────────────
    console.log('\n── 3. Department column');

    await run('department column', `
      ALTER TABLE users
        ADD COLUMN department ENUM(${DEPT_ENUM}) NULL
    `);

    await run('index on (role, department)', `
      ALTER TABLE users ADD INDEX idx_users_role_dept (role, department)
    `);

    // ── 4. ahadi_number — referenced by 002's verify, never created ───
    console.log('\n── 4. ahadi_number column');

    await run('ahadi_number column', `
      ALTER TABLE users ADD COLUMN ahadi_number VARCHAR(32) NULL
    `);

    await run('unique index on ahadi_number', `
      ALTER TABLE users ADD UNIQUE INDEX idx_users_ahadi (ahadi_number)
    `);

    // ── 5. Narrow role to the final ENUM ─────────────────────
    console.log('\n── 5. Narrow role to final ENUM');

    await run('role → ENUM(11 values)', `
      ALTER TABLE users
        MODIFY COLUMN role ENUM(${ROLE_ENUM}) NOT NULL DEFAULT 'member'
    `);

    // ── Verify ───────────────────────────────────────────────
    console.log('\n── Verifying...');

    const [cols] = await pool.query(`
      SELECT COLUMN_NAME, COLUMN_TYPE, IS_NULLABLE, COLUMN_DEFAULT
      FROM information_schema.COLUMNS
      WHERE TABLE_SCHEMA = DATABASE()
        AND TABLE_NAME = 'users'
        AND COLUMN_NAME IN ('role', 'department', 'ahadi_number', 'group_id')
      ORDER BY FIELD(COLUMN_NAME, 'role', 'department', 'ahadi_number', 'group_id')
    `);

    console.log(`\n📋  Role columns:`);
    cols.forEach(c =>
      console.log(`   • ${c.COLUMN_NAME.padEnd(14)} ${c.COLUMN_TYPE}`)
    );

    const [after] = await pool.query(`
      SELECT role, department, COUNT(*) AS n
      FROM users GROUP BY role, department ORDER BY n DESC
    `);
    console.log(`\n📋  Role distribution after migration:`);
    after.forEach(r => {
      const label = r.department ? `${r.role}:${r.department}` : r.role;
      console.log(`   • ${label.padEnd(22)} ${r.n}`);
    });

    // Rows the narrowing would have blanked, if any slipped through.
    const [[blankRole]] = await pool.query(`
      SELECT COUNT(*) AS n FROM users WHERE role = '' OR role IS NULL
    `);
    if (blankRole.n > 0) {
      console.log(`\n⚠️   ${blankRole.n} row(s) have a blank role — these need`);
      console.log(`     re-assigning before anyone can sign in.`);
    }

    // An admin without a department is denied everything by design.
    const [[orphanAdmin]] = await pool.query(`
      SELECT COUNT(*) AS n FROM users
       WHERE role = 'admin' AND (department IS NULL OR department = '')
    `);
    if (orphanAdmin.n > 0) {
      console.log(`\n⚠️   ${orphanAdmin.n} admin(s) have no department set.`);
      console.log(`     They are denied all access until one is assigned —`);
      console.log(`     permissionKey() fails closed on purpose.`);
    }

    // Super Admin must exist, or nobody can assign the other roles.
    const [[supers]] = await pool.query(`
      SELECT COUNT(*) AS n FROM users WHERE role = 'super_admin' AND is_active = 1
    `);
    console.log(`\n📋  Active Super Admins: ${supers.n}`);
    if (supers.n === 0) {
      console.log(`\n⚠️   No active super_admin. Nobody can assign roles.`);
      console.log(`     Promote the Mchungaji manually:`);
      console.log(`       UPDATE users SET role='super_admin' WHERE email='...';`);
    }

    console.log(`\n✅  Migration 003 complete.`);
    console.log(`\n   Next, by hand — the migration cannot guess who is who:`);
    console.log(`     • Katibu          → role='super_admin'`);
    console.log(`     • Katibu Msaidizi → role='admin', department='katibu'`);
    console.log(`     • Milki cttee     → role='admin', department='milki'`);
    console.log(`     • Tehama cttee    → role='admin', department='tehama'`);
    console.log(`     • Fedha cttee     → role='admin', department='fedha'`);
    console.log(`     • Treasurer       → role='mweka_hazina'`);
    console.log(`     • Accountant      → role='mhasibu'`);
    console.log(`     • Auditor         → role='auditor'`);
    console.log(`     • Evangelist etc. → role='muinjilisti' | 'mtheolojia' | 'parish_worker'`);
    console.log(`\n   Then: add 'department' to the JWT payload in the login`);
    console.log(`   handler and to req.user in authenticate(), or every admin`);
    console.log(`   is denied everything. See middleware/permissions.js.\n`);

  } catch (err) {
    console.error('\n❌  Migration failed:', err.message);
    process.exit(1);
  } finally {
    await pool.end();
    process.exit(0);
  }
}

main();