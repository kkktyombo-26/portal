/**
 * migrate-clearances-04.js
 * ────────────────────────
 * Migration: elder pledge clearances
 * Ref: BSS-KKKT-2026-004
 * Follows: BSS-KKKT-2026-003 (migrate-roles-03.js)
 *
 * Why this exists
 * ───────────────
 * Elders need to record pledge payments collected from members of their
 * jumuiya, and those entries must WAIT for approval by Fedha na Mipango
 * before they count. The person who records money is not the person who
 * authorises it.
 *
 * pledge_payments already carries the whole shape of that: `status` moves
 * pending_confirmation → confirmed → rejected, `recorded_by` says who
 * entered it and `confirmed_by` who approved. The member self-payment flow
 * uses it already. So this migration adds no table — only the one column
 * needed to tell the two workflows apart.
 *
 * Why `source` matters
 * ────────────────────
 * Without it, an elder's pending entry is indistinguishable from a member's
 * own pending payment, and PUT /api/pledges/payments/:id — which any
 * sadaka:write role may call — would confirm both. The parish asked for
 * elder clearances to be approved by admin:fedha ALONE, so the approval path
 * has to be able to recognise them. source = 'elder' is that marker.
 *
 * Existing rows become 'manager' or 'member' by inference: anything already
 * pending_confirmation was submitted by the member themselves (that is the
 * only way a row reached that state before today), everything else was
 * entered by a manager.
 *
 * Usage (run from project root):
 *   node backend/migrate-clearances-04.js
 */

const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });

const pool = require('../config/db');

async function run(label, sql, params = []) {
  try {
    const [res] = await pool.query(sql, params);
    const extra = res && res.affectedRows != null ? ` (${res.affectedRows} rows)` : '';
    console.log(`  ✓ ${label}${extra}`);
    return res;
  } catch (err) {
    if ([1060, 1061].includes(err.errno)) {
      console.log(`  ~ ${label} (already exists, skipped)`);
      return null;
    }
    console.error(`  ✗ ${label}`);
    console.error(`    MySQL error ${err.errno}: ${err.message}`);
    throw err;
  }
}

async function main() {
  console.log('\n╔══════════════════════════════════════════════╗');
  console.log('║  KKKT — Pledge Clearances Migration 04      ║');
  console.log('║  Ref: BSS-KKKT-2026-004                     ║');
  console.log('╚══════════════════════════════════════════════╝\n');

  try {
    // ── 0. Confirm the table we are extending ────────────────
    const [[{ present }]] = await pool.query(`
      SELECT COUNT(*) AS present
      FROM information_schema.TABLES
      WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'pledge_payments'
    `);
    if (!present) {
      console.error('❌  pledge_payments does not exist. Run the pledge module');
      console.error('    migration first — this one only extends it.');
      process.exit(1);
    }

    const [before] = await pool.query(`
      SELECT status, COUNT(*) AS n FROM pledge_payments GROUP BY status
    `);
    console.log('── 0. Existing payments by status');
    before.forEach(r => console.log(`     ${String(r.status).padEnd(22)} ${r.n}`));
    if (!before.length) console.log('     (none yet)');

    // ── 1. The source column ─────────────────────────────────
    console.log('\n── 1. source column');

    await run('source column', `
      ALTER TABLE pledge_payments
        ADD COLUMN source ENUM('member','manager','elder') NOT NULL DEFAULT 'manager'
    `);

    // ── 2. Classify the rows that already exist ──────────────
    // A pending_confirmation row could only have been created by the member
    // themselves before today, so that is a safe inference. Anything else was
    // entered by a manager and confirmed on the spot.
    console.log('\n── 2. Classify existing rows');

    await run("pending rows → source 'member'", `
      UPDATE pledge_payments
         SET source = 'member'
       WHERE status = 'pending_confirmation'
         AND source = 'manager'
    `);

    // ── 3. Index for the approval queue ──────────────────────
    // GET /api/pledges/clearances/pending filters on exactly this pair and
    // orders by created_at, which is the hot path for the Fedha screen.
    console.log('\n── 3. Index for the approval queue');

    await run('index on (source, status, created_at)', `
      ALTER TABLE pledge_payments
        ADD INDEX idx_pledge_payments_queue (source, status, created_at)
    `);

    // ── 4. Audit columns, if the pledge module predates them ─
    // Both are written by the clearance workflow. Skipped as duplicates when
    // the original pledge migration already created them.
    console.log('\n── 4. Audit columns');

    await run('confirmed_by column', `
      ALTER TABLE pledge_payments ADD COLUMN confirmed_by INT NULL
    `);

    await run('confirmed_at column', `
      ALTER TABLE pledge_payments ADD COLUMN confirmed_at DATETIME NULL
    `);

    await run('rejection_reason column', `
      ALTER TABLE pledge_payments ADD COLUMN rejection_reason VARCHAR(255) NULL
    `);

    // ── Verify ───────────────────────────────────────────────
    console.log('\n── Verifying...');

    const WANTED = ['source', 'status', 'recorded_by', 'confirmed_by', 'confirmed_at', 'rejection_reason'];
    const [cols] = await pool.query(`
      SELECT COLUMN_NAME, COLUMN_TYPE, IS_NULLABLE, COLUMN_DEFAULT
      FROM information_schema.COLUMNS
      WHERE TABLE_SCHEMA = DATABASE()
        AND TABLE_NAME = 'pledge_payments'
        AND COLUMN_NAME IN (${WANTED.map(() => '?').join(',')})
      ORDER BY FIELD(COLUMN_NAME, ${WANTED.map(() => '?').join(',')})
    `, [...WANTED, ...WANTED]);

    console.log(`\n📋  Clearance columns (${cols.length}/${WANTED.length}):`);
    cols.forEach(c => console.log(`   • ${c.COLUMN_NAME.padEnd(18)} ${c.COLUMN_TYPE}`));

    const found = new Set(cols.map(c => c.COLUMN_NAME));
    const missing = WANTED.filter(c => !found.has(c));
    if (missing.length) console.log(`\n⚠️   Still missing: ${missing.join(', ')}`);

    const [dist] = await pool.query(`
      SELECT source, status, COUNT(*) AS n
      FROM pledge_payments GROUP BY source, status ORDER BY source, status
    `);
    console.log(`\n📋  Payments by source and status:`);
    dist.forEach(r => console.log(`   • ${String(r.source).padEnd(9)} ${String(r.status).padEnd(22)} ${r.n}`));
    if (!dist.length) console.log('   • (none yet)');

    // An ahadi_number is how an elder finds a member, so members without one
    // cannot be reached by this workflow at all.
    const [[{ noAhadi }]] = await pool.query(`
      SELECT COUNT(*) AS noAhadi FROM users
       WHERE is_active = 1 AND member_status = 'hai'
         AND (ahadi_number IS NULL OR ahadi_number = '')
    `);
    if (noAhadi > 0) {
      console.log(`\n⚠️   ${noAhadi} active member(s) have no ahadi_number.`);
      console.log(`     An elder finds members by that number, so these cannot`);
      console.log(`     be cleared until Fedha issues them one.`);
    }

    console.log(`\n✅  Migration 004 complete.`);
    console.log(`\n   Who does what now:`);
    console.log(`     • elder        → submit clearances (own jumuiya)   [uwakili:write]`);
    console.log(`     • admin:fedha  → approve or reject them            [uwakili:full]`);
    console.log(`     • super_admin  → both, by ALL ACCESS\n`);

  } catch (err) {
    console.error('\n❌  Migration failed:', err.message);
    process.exit(1);
  } finally {
    await pool.end();
    process.exit(0);
  }
}

main();