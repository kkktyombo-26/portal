/**
 * migrate-opening-payments-07.js
 * ──────────────────────────────
 * Migration: opening payments on an imported pledge batch
 * Ref: BSS-KKKT-2026-009
 * Depends on: BSS-KKKT-2026-004 (pledge_payments.source), 008 (import_batch)
 *
 * Why this exists
 * ───────────────
 * The parish sheet does not carry one figure per campaign. It carries three:
 * what the member pledged, what they have paid so far this year, and what is
 * left. The first is a pledge. The second is money that has already changed
 * hands, and the system has one place where that lives — pledge_payments. It
 * is where the elder clearance flow writes, where v_pledge_summary reads, and
 * where the SMS gets "umelipa" and "baki" from.
 *
 * So the paid column is imported as a payment, not as a number on the pledge:
 *
 *     member_pledges    annual_amount = 50,000          (what was pledged)
 *     pledge_payments   amount = 30,000  source='import'  (the opening position)
 *     balance           = 50,000 - SUM(confirmed payments)   — computed, always
 *
 * The alternative was a paid column on member_pledges. It would have been a
 * smaller migration and a worse database: paid would then exist in two places,
 * and they would disagree the first time an elder cleared a shilling. Nothing
 * downstream would know which to believe, and the SMS would quote one of them
 * to the member.
 *
 * The sheet's third column — the balance — is deliberately NOT stored. It is
 * read at import time and checked against pledged minus paid. Where the two
 * disagree the row is flagged for a person to look at, because a balance that
 * does not follow from its own two figures is a transcription error in the
 * register, and the import is the last moment anyone will notice it.
 *
 * What this adds
 * ──────────────
 *   pledge_payments.source        gains 'import'
 *   pledge_payments.import_batch  the batch an opening payment belongs to
 *   member_pledges.import_flag    why this row needs a person to look at it
 *
 * Both are needed for the batch to be authorised as one act: Fedha approves a
 * member's pledge and the paid figure that came in beside it together, or
 * neither. Without import_batch on the payments there is no way to find them
 * again, and a rejected batch would leave its money behind.
 *
 * import_flag is stored rather than returned once at staging. A flag that
 * lives only in the staging response is gone the moment the operator closes
 * the tab, and the person who authorises the batch — a different person, a day
 * later, by design — would open the review screen and see nothing wrong with a
 * row whose own figures contradict each other.
 *
 * Nothing here changes an existing row. Payments made by hand or by an elder
 * keep import_batch NULL and their own source, and the review screens ignore
 * them.
 *
 * Safe to run twice.
 *
 * Usage (from project root):
 *   node backend/migrate-opening-payments-07.js
 *   node backend/migrate-opening-payments-07.js --dry-run
 */

const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });

const pool = require('../config/db');

const DRY_RUN = process.argv.includes('--dry-run');

async function run(label, sql) {
  if (DRY_RUN) { console.log(`  · ${label} (dry run, not applied)`); return null; }
  try {
    const [res] = await pool.query(sql);
    const extra = res && res.affectedRows != null ? ` (${res.affectedRows} rows)` : '';
    console.log(`  ✓ ${label}${extra}`);
    return res;
  } catch (err) {
    if ([1060, 1061, 1826].includes(err.errno)) {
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
  console.log('║  KKKT — Opening Payments 07                 ║');
  console.log('║  Ref: BSS-KKKT-2026-009                     ║');
  console.log('╚══════════════════════════════════════════════╝\n');
  if (DRY_RUN) console.log('   DRY RUN — nothing will be written.\n');

  try {
    // ── 0. What this builds on ─────────────────────────────────
    const [[p]] = await pool.query(`
      SELECT COUNT(*) AS n FROM information_schema.TABLES
       WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'pledge_payments'
    `);
    if (p.n === 0) {
      console.error('❌  pledge_payments does not exist. Run backend/migrate-pledges.js first.');
      process.exit(1);
    }

    const [[src]] = await pool.query(`
      SELECT COUNT(*) AS n FROM information_schema.COLUMNS
       WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'pledge_payments'
         AND COLUMN_NAME = 'source'
    `);
    if (src.n === 0) {
      console.error('❌  pledge_payments.source does not exist.');
      console.error('    Run backend/migrate-clearances-04.js first — it adds the column this widens.');
      process.exit(1);
    }

    const [[batch]] = await pool.query(`
      SELECT COUNT(*) AS n FROM information_schema.COLUMNS
       WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'member_pledges'
         AND COLUMN_NAME = 'import_batch'
    `);
    if (batch.n === 0) {
      console.error('❌  member_pledges.import_batch does not exist.');
      console.error('    Run backend/migrate-pledge-import-06.js first.');
      process.exit(1);
    }

    // ── 1. source gains 'import' ───────────────────────────────
    // MODIFY, not ADD: the column exists and carries data, so the ENUM is
    // widened in place. Widening an ENUM by appending a value does not
    // rewrite or revalidate existing rows — every 'member', 'manager' and
    // 'elder' payment keeps its value and its meaning.
    //
    // 'import' is appended LAST on purpose. MySQL stores an ENUM as the
    // ordinal of its value, so inserting a new name in the middle would
    // silently reassign every existing row to its neighbour.
    console.log('── 1. source = \'import\'');

    const [[enumNow]] = await pool.query(`
      SELECT COLUMN_TYPE AS t FROM information_schema.COLUMNS
       WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'pledge_payments'
         AND COLUMN_NAME = 'source'
    `);
    console.log(`     currently: ${enumNow.t}`);

    if (/'import'/.test(enumNow.t)) {
      console.log("  ~ source already accepts 'import', skipped");
    } else {
      await run("source accepts 'import'", `
        ALTER TABLE pledge_payments
          MODIFY COLUMN source ENUM('member','manager','elder','import')
            NOT NULL DEFAULT 'manager'
      `);
    }

    // ── 2. The batch an opening payment belongs to ─────────────
    console.log('\n── 2. import_batch on pledge_payments');

    await run('import_batch column', `
      ALTER TABLE pledge_payments
        ADD COLUMN import_batch VARCHAR(40) NULL
          COMMENT 'BSS-KKKT-2026-009: batch id of the import that staged this opening payment'
    `);

    // Approving or rejecting a batch looks up its payments by batch and
    // status, in that order. Without this index that is a full scan of the
    // payments table on every decision.
    await run('index on (import_batch, status)', `
      ALTER TABLE pledge_payments
        ADD INDEX idx_pledge_payments_import (import_batch, status)
    `);

    // ── 3. Why a row needs looking at ──────────────────────────
    console.log('\n\u2500\u2500 3. import_flag on member_pledges');

    await run('import_flag column', `
      ALTER TABLE member_pledges
        ADD COLUMN import_flag VARCHAR(255) NULL
          COMMENT 'BSS-KKKT-2026-009: set at import when the three sheet figures disagree'
    `);

    // The review screen asks "what in this batch is flagged" on every load.
    await run('index on (import_batch, import_flag)', `
      ALTER TABLE member_pledges
        ADD INDEX idx_member_pledges_import_flag (import_batch, import_flag)
    `);

    // ── 4. Verify ──────────────────────────────────────────────
    if (!DRY_RUN) {
      console.log('\n── 4. Verify');

      const [cols] = await pool.query(`
        SELECT TABLE_NAME, COLUMN_NAME, COLUMN_TYPE, IS_NULLABLE
          FROM information_schema.COLUMNS
         WHERE TABLE_SCHEMA = DATABASE()
           AND (
             (TABLE_NAME = 'pledge_payments' AND COLUMN_NAME IN ('source','import_batch','status'))
             OR (TABLE_NAME = 'member_pledges' AND COLUMN_NAME = 'import_flag')
           )
         ORDER BY TABLE_NAME, COLUMN_NAME
      `);
      cols.forEach(c =>
        console.log(`  ✓ ${(c.TABLE_NAME + '.' + c.COLUMN_NAME).padEnd(30)} ${c.COLUMN_TYPE} ${c.IS_NULLABLE === 'YES' ? 'NULL' : 'NOT NULL'}`)
      );

      const WANTED = [
        ['pledge_payments', 'source'],
        ['pledge_payments', 'import_batch'],
        ['pledge_payments', 'status'],
        ['member_pledges',  'import_flag'],
      ];
      const missing = WANTED
        .filter(([t, c]) => !cols.some(r => r.TABLE_NAME === t && r.COLUMN_NAME === c))
        .map(([t, c]) => `${t}.${c}`);
      if (missing.length) {
        console.error(`\n❌  Still missing: ${missing.join(', ')}`);
        process.exit(1);
      }

      const [[chk]] = await pool.query(`
        SELECT COLUMN_TYPE AS t FROM information_schema.COLUMNS
         WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'pledge_payments'
           AND COLUMN_NAME = 'source'
      `);
      if (!/'import'/.test(chk.t)) {
        console.error(`\n❌  source still does not accept 'import': ${chk.t}`);
        process.exit(1);
      }

      // Nothing should have been reclassified by widening the ENUM. If this
      // distribution does not match what migration 04 reported, stop.
      const [dist] = await pool.query(`
        SELECT source, status, COUNT(*) AS n
          FROM pledge_payments GROUP BY source, status ORDER BY source, status
      `);
      console.log('\n📋  Payments by source and status (should be unchanged):');
      if (!dist.length) console.log('   • none yet');
      dist.forEach(r =>
        console.log(`   • ${String(r.source).padEnd(9)} ${String(r.status).padEnd(22)} ${r.n}`)
      );

      const [[orphan]] = await pool.query(`
        SELECT COUNT(*) AS n FROM pledge_payments
         WHERE source = 'import' AND import_batch IS NULL
      `);
      if (orphan.n > 0) {
        console.log(`\n⚠️   ${orphan.n} payment(s) marked 'import' carry no batch id.`);
        console.log("    They cannot be reviewed or rejected as a batch. Investigate before importing again.");
      }
    }

    console.log('\n✅  Migration 07 complete.\n');
    console.log('    Imported pledges now carry their opening payment, and both');
    console.log('    wait together for Fedha na Mipango to authorise them.\n');
    process.exit(0);
  } catch (err) {
    console.error('\n❌  Migration failed:', err.message);
    console.error('    Nothing after the failing statement was applied.');
    process.exit(1);
  }
}

main();