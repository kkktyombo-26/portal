/**
 * migrate-pledge-import-06.js
 * ───────────────────────────
 * Migration: batch tracking for bulk-imported pledges
 * Ref: BSS-KKKT-2026-008
 * Depends on: BSS-KKKT-2026-003 (pledge tables), BSS-KKKT-2026-005 (ahadi_number)
 *
 * Why this exists
 * ───────────────
 * The parish register carries 982 pledge numbers and the database carries four
 * pledges, because the member importer reads the name columns and discards the
 * JENGO / UWAKILI / MFUKO WA ELIMU / MAENDELEO amounts beside them. Importing
 * those amounts is a single operation touching hundreds of rows.
 *
 * An import that large must not go live on the strength of one click, so every
 * imported pledge is created with status='pending' and counts for nothing until
 * someone authorises it. member_pledges.status already supports that — this
 * migration adds only what is needed to review an import AS A BATCH rather than
 * hunting through hundreds of unrelated pending rows:
 *
 *   import_batch  the id shared by every row of one import
 *   created_by    who ran the import
 *   approved_by   who authorised it, and so who answers for it
 *
 * Nothing here changes an existing row. Pledges created by hand keep
 * import_batch NULL and are untouched by the review screens.
 *
 * Safe to run twice.
 *
 * Usage (from project root):
 *   node backend/migrate-pledge-import-06.js
 *   node backend/migrate-pledge-import-06.js --dry-run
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
  console.log('║  KKKT — Pledge Import Batches 06            ║');
  console.log('║  Ref: BSS-KKKT-2026-008                     ║');
  console.log('╚══════════════════════════════════════════════╝\n');
  if (DRY_RUN) console.log('   DRY RUN — nothing will be written.\n');

  try {
    // ── 0. The tables this builds on must exist ────────────────
    const [[t]] = await pool.query(`
      SELECT COUNT(*) AS n FROM information_schema.TABLES
       WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'member_pledges'
    `);
    if (t.n === 0) {
      console.error('❌  member_pledges does not exist. Run backend/migrate-pledges.js first.');
      process.exit(1);
    }

    const [[a]] = await pool.query(`
      SELECT COUNT(*) AS n FROM information_schema.COLUMNS
       WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'users'
         AND COLUMN_NAME = 'ahadi_number'
    `);
    if (a.n === 0) {
      console.error('❌  users.ahadi_number does not exist — the import matches members by it.');
      console.error('    Run backend/migrate-roles-03.js, then migrate-ahadi-05.js.');
      process.exit(1);
    }

    // ── 1. Batch columns ───────────────────────────────────────
    console.log('── 1. Batch tracking columns');

    await run('import_batch column', `
      ALTER TABLE member_pledges
        ADD COLUMN import_batch VARCHAR(40) NULL
          COMMENT 'Shared id of one bulk import; NULL for pledges entered by hand'
    `);

    await run('created_by column', `
      ALTER TABLE member_pledges
        ADD COLUMN created_by INT NULL
          COMMENT 'FK → users: who created or imported this pledge'
    `);

    await run('approved_by column', `
      ALTER TABLE member_pledges
        ADD COLUMN approved_by INT NULL
          COMMENT 'FK → users: who moved it from pending to active'
    `);

    await run('approved_at column', `
      ALTER TABLE member_pledges
        ADD COLUMN approved_at DATETIME NULL
    `);

    await run('rejection_reason column', `
      ALTER TABLE member_pledges
        ADD COLUMN rejection_reason VARCHAR(255) NULL
    `);

    // ── 2. Foreign keys ────────────────────────────────────────
    // SET NULL, not CASCADE: deleting the admin who ran an import must never
    // delete the parish's pledges.
    console.log('\n── 2. Foreign keys');

    await run('fk_mp_creator', `
      ALTER TABLE member_pledges
        ADD CONSTRAINT fk_mp_creator FOREIGN KEY (created_by) REFERENCES users (id)
          ON DELETE SET NULL ON UPDATE CASCADE
    `);

    await run('fk_mp_approver', `
      ALTER TABLE member_pledges
        ADD CONSTRAINT fk_mp_approver FOREIGN KEY (approved_by) REFERENCES users (id)
          ON DELETE SET NULL ON UPDATE CASCADE
    `);

    // ── 3. Indexes ─────────────────────────────────────────────
    // The review screen reads one batch at a time, filtered by status.
    console.log('\n── 3. Indexes');

    await run('idx_mp_batch_status (import_batch, status)', `
      ALTER TABLE member_pledges
        ADD INDEX idx_mp_batch_status (import_batch, status)
    `);

    // The importer checks member + campaign for every row it reads; without
    // this it is a table scan per row, which on 982 rows is 982 scans.
    await run('idx_mp_member_campaign (member_id, campaign_id)', `
      ALTER TABLE member_pledges
        ADD INDEX idx_mp_member_campaign (member_id, campaign_id)
    `);

    // ── 4. Verify ──────────────────────────────────────────────
    console.log('\n── 4. Verifying');

    const WANTED = ['status', 'import_batch', 'created_by', 'approved_by',
                    'approved_at', 'rejection_reason'];
    const [cols] = await pool.query(`
      SELECT COLUMN_NAME, COLUMN_TYPE, IS_NULLABLE
        FROM information_schema.COLUMNS
       WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'member_pledges'
         AND COLUMN_NAME IN (${WANTED.map(() => '?').join(',')})
       ORDER BY ORDINAL_POSITION
    `, WANTED);

    console.log(`\n📋  member_pledges (${cols.length}/${WANTED.length}):`);
    cols.forEach(c => console.log(`   • ${c.COLUMN_NAME.padEnd(18)} ${c.COLUMN_TYPE}`));
    const missing = WANTED.filter(w => !cols.some(c => c.COLUMN_NAME === w));
    if (missing.length) console.log(`\n⚠️   Still missing: ${missing.join(', ')}`);

    // ── 5. What the import will be working against ─────────────
    console.log('\n── 5. Current state of the register');

    const [[counts]] = await pool.query(`
      SELECT
        (SELECT COUNT(*) FROM users
          WHERE ahadi_number IS NOT NULL AND ahadi_number <> ''
            AND is_active = 1 AND member_status = 'hai')          AS numbered_members,
        (SELECT COUNT(*) FROM member_pledges)                      AS pledges_total,
        (SELECT COUNT(*) FROM member_pledges WHERE status = 'active')  AS pledges_active,
        (SELECT COUNT(*) FROM member_pledges WHERE status = 'pending') AS pledges_pending,
        (SELECT COUNT(*) FROM pledge_campaigns WHERE is_active = 1)    AS campaigns_active
    `);

    console.log(`   • ${counts.numbered_members} active members hold a pledge number`);
    console.log(`   • ${counts.pledges_total} pledges exist (${counts.pledges_active} active, ${counts.pledges_pending} pending)`);
    console.log(`   • ${counts.campaigns_active} active campaign(s) to import into`);

    if (counts.campaigns_active === 0) {
      console.log('\n⚠️   THERE IS NOTHING TO IMPORT INTO.');
      console.log('     Every imported pledge belongs to a campaign. Create one per');
      console.log('     column of the spreadsheet — Jengo, Uwakili, Mfuko wa Elimu,');
      console.log('     Maendeleo — before running the import.');
    }

    console.log(`\n✅  Migration 008 ${DRY_RUN ? '(dry run) ' : ''}complete.`);
    console.log('\n   Imported pledges are created with status = \'pending\'.');
    console.log('   They count for nothing — not toward fulfilment, not in the');
    console.log('   elders\' clearance lookup — until someone authorises the batch.\n');

  } catch (err) {
    console.error('\n❌  Migration failed:', err.message);
    await pool.end();
    process.exit(1);
  }

  await pool.end();
  process.exit(0);
}

main();