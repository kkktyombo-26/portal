/**
 * migrate-notifications-12.js
 * ───────────────────────────
 * Migration: remember who has already been told
 * Ref: BSS-KKKT-2026-015
 * Depends on: 06 (import_batch)
 *
 * WHY
 * ───
 * notifyBatch sent its messages and recorded nothing. It worked, because the
 * first real send reached nobody — the SMS service had been deleted and every
 * message failed. Then the obvious next question: "even after failing, it
 * should provide a chance to retry."
 *
 * A retry button over a memoryless send is a loaded gun. On 982 members, if
 * the gateway dies after 400 messages, pressing it again sends to all 982:
 * 400 parishioners texted twice about their pledges, and 400 segments billed
 * for the privilege. The second send looks identical to the first from the
 * outside, so nobody would know it had happened.
 *
 * So a retry needs a record, and this is the record: one row per (batch,
 * member), carrying whether the message reached them and what went wrong if
 * it did not.
 *
 * WHAT IT MAKES POSSIBLE
 * ──────────────────────
 * notifyBatch now skips any member already marked 'sent' for that batch. A
 * retry is therefore just the same call again — it finds only the ones that
 * failed, and the preview reports how many are already done. There is no
 * separate retry path to get wrong, and pressing send twice by accident
 * costs nothing.
 *
 * UNIQUE (import_batch, member_id) is what makes that true. Each attempt is
 * an INSERT ... ON DUPLICATE KEY UPDATE, so the row records the LATEST
 * outcome and counts the attempts. A member who failed twice and then
 * succeeded reads 'sent' with attempts = 3.
 *
 * WHAT IT DOES NOT DO
 * ───────────────────
 * It records that the gateway ACCEPTED the message, not that it arrived. A
 * sender ID that is not registered with NextSMS is accepted and silently
 * never delivered. Delivery reports are a separate endpoint and a separate
 * job; this table should not be read as proof that anyone saw anything.
 *
 * Safe to run twice.
 *
 * Usage (from project root):
 *   node backend/migrate-notifications-12.js
 *   node backend/migrate-notifications-12.js --dry-run
 */

const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });

const pool = require('../config/db');

const DRY_RUN = process.argv.includes('--dry-run');

async function run(label, sql) {
  if (DRY_RUN) { console.log(`  · ${label} (dry run, not applied)`); return null; }
  try {
    const [res] = await pool.query(sql);
    console.log(`  ✓ ${label}`);
    return res;
  } catch (err) {
    if ([1050, 1060, 1061, 1826].includes(err.errno)) {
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
  console.log('║  KKKT — Notification record 12              ║');
  console.log('║  Ref: BSS-KKKT-2026-015                     ║');
  console.log('╚══════════════════════════════════════════════╝\n');
  if (DRY_RUN) console.log('   DRY RUN — nothing will be written.\n');

  try {
    console.log('── 1. The table');

    await run('pledge_import_notifications', `
      CREATE TABLE IF NOT EXISTS pledge_import_notifications (
        id            INT          NOT NULL AUTO_INCREMENT,
        import_batch  VARCHAR(40)  NOT NULL  COMMENT 'FK-ish → member_pledges.import_batch',
        member_id     INT          NOT NULL  COMMENT 'FK → users',

        phone         VARCHAR(20)  NULL      COMMENT 'the number as it was dialled, canonical 255…',
        status        ENUM('sent','failed') NOT NULL
                        COMMENT 'sent = the gateway ACCEPTED it, not that it arrived',
        reason        VARCHAR(255) NULL      COMMENT 'why it failed; NULL when sent',
        attempts      INT          NOT NULL DEFAULT 1,

        created_at    TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at    TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP
                        ON UPDATE CURRENT_TIMESTAMP,

        PRIMARY KEY (id),

        -- The whole point. One row per member per batch, so a second send
        -- updates rather than duplicates, and "has this member been told?"
        -- is one lookup.
        UNIQUE KEY uq_pin_batch_member (import_batch, member_id),

        CONSTRAINT fk_pin_member
          FOREIGN KEY (member_id) REFERENCES users (id)
          ON DELETE CASCADE ON UPDATE CASCADE,

        INDEX idx_pin_batch_status (import_batch, status)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
        COMMENT='BSS-KKKT-2026-015: who has been sent their pledge SMS, so a retry skips them'
    `);

    // ── 2. Verify ──────────────────────────────────────────────
    if (!DRY_RUN) {
      console.log('\n── 2. Verify');

      const [cols] = await pool.query(`
        SELECT COLUMN_NAME, COLUMN_TYPE, IS_NULLABLE
          FROM information_schema.COLUMNS
         WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'pledge_import_notifications'
         ORDER BY ORDINAL_POSITION
      `);
      if (!cols.length) {
        console.error('\n❌  The table does not exist after running.');
        process.exit(1);
      }
      cols.forEach(c =>
        console.log(`  ✓ ${c.COLUMN_NAME.padEnd(14)} ${c.COLUMN_TYPE} ${c.IS_NULLABLE === 'YES' ? 'NULL' : 'NOT NULL'}`));

      const [keys] = await pool.query('SHOW INDEX FROM pledge_import_notifications');
      const uq = keys.some(k => k.Key_name === 'uq_pin_batch_member');
      if (!uq) {
        console.error('\n❌  UNIQUE (import_batch, member_id) is missing. Without it a');
        console.error('    retry would add a second row instead of updating, and the');
        console.error('    skip would never match.');
        process.exit(1);
      }
      console.log('  ✓ UNIQUE (import_batch, member_id)');

      const [[n]] = await pool.query('SELECT COUNT(*) AS n FROM pledge_import_notifications');
      console.log(`\n📋  ${n.n} notification(s) recorded so far.`);
      if (n.n === 0) {
        console.log('    Expected: nothing sent before this existed is remembered.');
        console.log('    If a batch WAS messaged earlier, its members are not in here and');
        console.log('    a retry on that batch would reach them again. Only one batch has');
        console.log('    ever been notified and every message in it failed, so there is');
        console.log('    nothing to backfill — but check before retrying an older one.');
      }
    }

    console.log('\n✅  Migration 12 complete.\n');
    console.log('    A retry now sends only to the members who have not had their');
    console.log('    message. Pressing send twice costs nothing.\n');
    process.exit(0);
  } catch (err) {
    console.error('\n❌  Migration failed:', err.message);
    process.exit(1);
  }
}

main();