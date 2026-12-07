/**
 * migrate-payment-method-11.js
 * ────────────────────────────
 * Migration: payment_method gains 'other', for imported opening balances
 * Ref: BSS-KKKT-2026-013
 * Depends on: migrate-pledges.js, 07 (opening payments)
 *
 * WHAT BROKE
 * ──────────
 *   Data truncated for column 'payment_method' at row 1
 *
 * The importer writes each member's opening balance as a pledge_payments
 * row, and wrote it with payment_method = 'other'. The column is
 *
 *   ENUM('cash','bank_transfer','mobile_money','cheque') NOT NULL DEFAULT 'cash'
 *
 * and has no such value. MySQL refuses the insert, the importer withdrew the
 * staged figures it had just written, and the request came back 400 with
 * nothing staged — which is the recovery working, but only after a failure
 * that should not have happened.
 *
 * WHY 'other' RATHER THAN 'cash'
 * ──────────────────────────────
 * 'cash' was the one-word fix and it would have been a lie told 2,952 times.
 *
 * An opening balance is not a payment. It is the total a member has handed
 * over during the year, by whatever means, as recorded in the parish
 * register — some cash, some M-Pesa, some at the bank. Recording all of it
 * as cash would mean any future report of how people pay reads as a parish
 * that deals almost entirely in notes, and the one place that knows better
 * would be a free-text note nobody aggregates.
 *
 * 'other' says what is true: money received, method not recorded. The note
 * on each row says where it came from.
 *
 * SAFETY
 * ──────
 * 'other' is APPENDED. MySQL stores an ENUM as the ordinal of its value, so
 * inserting a name in the middle silently reassigns every existing row to
 * its neighbour — every cheque would become a bank transfer. Appending
 * touches nothing. The distribution before and after is printed so that is
 * visible rather than promised.
 *
 * Safe to run twice.
 *
 * Usage (from project root):
 *   node backend/migrate-payment-method-11.js
 *   node backend/migrate-payment-method-11.js --dry-run
 */

const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });

const pool = require('../config/db');

const DRY_RUN = process.argv.includes('--dry-run');

async function main() {
  console.log('\n╔══════════════════════════════════════════════╗');
  console.log('║  KKKT — payment_method gains \'other\' 11     ║');
  console.log('║  Ref: BSS-KKKT-2026-013                     ║');
  console.log('╚══════════════════════════════════════════════╝\n');
  if (DRY_RUN) console.log('   DRY RUN — nothing will be written.\n');

  try {
    const [[col]] = await pool.query(`
      SELECT COLUMN_TYPE AS t, IS_NULLABLE AS nullable, COLUMN_DEFAULT AS dflt
        FROM information_schema.COLUMNS
       WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'pledge_payments'
         AND COLUMN_NAME = 'payment_method'
    `);
    if (!col) {
      console.error('❌  pledge_payments.payment_method does not exist.');
      console.error('    Run backend/migrate-pledges.js first.');
      process.exit(1);
    }

    console.log('── 1. As it stands');
    console.log(`     ${col.t}`);
    console.log(`     ${col.nullable === 'YES' ? 'NULL' : 'NOT NULL'} default ${col.dflt}`);

    const [before] = await pool.query(`
      SELECT payment_method, COUNT(*) AS n FROM pledge_payments
       GROUP BY payment_method ORDER BY payment_method
    `);
    console.log('\n     rows by method:');
    if (!before.length) console.log('       • none yet');
    before.forEach(r => console.log(`       • ${String(r.payment_method).padEnd(16)} ${r.n}`));

    if (/'other'/.test(col.t)) {
      console.log("\n  ~ payment_method already accepts 'other'. Nothing to do.\n");
      process.exit(0);
    }

    // Rebuild the list from what is actually there, append 'other', and keep
    // every existing value in its existing position.
    const existing = (col.t.match(/'([^']+)'/g) || []).map(v => v.slice(1, -1));
    const next = [...existing, 'other'];
    const dflt = col.dflt && existing.includes(col.dflt) ? col.dflt : existing[0];

    console.log('\n── 2. Append');
    console.log(`     ${existing.join(', ')}`);
    console.log(`  →  ${next.join(', ')}`);
    console.log(`\n     'other' goes LAST, so every existing row keeps its value.`);

    if (DRY_RUN) {
      console.log('\n   DRY RUN — not applied. Re-run without --dry-run.\n');
      process.exit(0);
    }

    await pool.query(`
      ALTER TABLE pledge_payments
        MODIFY COLUMN payment_method
          ENUM(${next.map(v => `'${v}'`).join(',')})
          NOT NULL DEFAULT '${dflt}'
          COMMENT 'other = method not recorded, e.g. an opening balance imported from the register (BSS-KKKT-2026-013)'
    `);
    console.log('  ✓ applied');

    // ── 3. Verify nothing was reassigned ──────────────────────
    console.log('\n── 3. Verify');

    const [[after]] = await pool.query(`
      SELECT COLUMN_TYPE AS t FROM information_schema.COLUMNS
       WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'pledge_payments'
         AND COLUMN_NAME = 'payment_method'
    `);
    if (!/'other'/.test(after.t)) {
      console.error(`\n❌  'other' is still not accepted: ${after.t}`);
      process.exit(1);
    }
    console.log(`  ✓ ${after.t}`);

    const [post] = await pool.query(`
      SELECT payment_method, COUNT(*) AS n FROM pledge_payments
       GROUP BY payment_method ORDER BY payment_method
    `);

    const same =
      before.length === post.length &&
      before.every(b => post.some(p => p.payment_method === b.payment_method && Number(p.n) === Number(b.n)));

    console.log('\n     rows by method, after:');
    if (!post.length) console.log('       • none yet');
    post.forEach(r => console.log(`       • ${String(r.payment_method).padEnd(16)} ${r.n}`));

    if (!same) {
      console.error('\n❌  The distribution changed. An existing payment has been');
      console.error('    reassigned to a different method. Investigate before using');
      console.error('    any payment report.');
      process.exit(1);
    }
    console.log('\n  ✓ every existing payment kept its method');

    console.log('\n✅  Migration 11 complete.\n');
    console.log('    Imported opening balances record as \'other\' — money received,');
    console.log('    method not recorded — rather than claiming to be cash.\n');
    process.exit(0);
  } catch (err) {
    console.error('\n❌  Migration failed:', err.message);
    process.exit(1);
  }
}

main();