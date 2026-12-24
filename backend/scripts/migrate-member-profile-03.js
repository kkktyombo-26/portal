/**
 * migrate-member-profile-03.js
 * ────────────────────────────
 * Adds any users column that authController writes (from `street` onwards)
 * but the table does not have. Fixes: Unknown column 'street' in 'field list'.
 *
 * Safe to re-run. Existing columns are left exactly as they are.
 *
 * Usage (from the project root):
 *   node backend/scripts/migrate-member-profile-03.js --dry-run
 *   node backend/scripts/migrate-member-profile-03.js
 */

const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });

const pool = require('../config/db');

const COLUMNS = {
  street:                 'VARCHAR(150)',
  district:               'VARCHAR(100)',
  region:                 'VARCHAR(100)',
  postal_code:            'VARCHAR(20)',
  area_name:              'VARCHAR(150)',
  block_no:               'VARCHAR(50)',
  jumuiya:                'VARCHAR(150)',
  slp:                    'VARCHAR(50)',
  previous_church:        'VARCHAR(150)',
  neighbour_member_name:  'VARCHAR(150)',
  neighbour_member_phone: 'VARCHAR(30)',
  elder_name:             'VARCHAR(150)',
  elder_phone:            'VARCHAR(30)',
  baptism_date:           'DATE',
  confirmation_date:      'DATE',
  takes_communion:        'TINYINT(1)',
};

async function main() {
  const dryRun = process.argv.includes('--dry-run');

  const [rows] = await pool.query(`
    SELECT COLUMN_NAME AS name
      FROM information_schema.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'users'
  `);
  if (!rows.length) throw new Error('No users table found. Check DB settings.');

  const existing = new Set(rows.map(r => r.name.toLowerCase()));
  const missing  = Object.keys(COLUMNS).filter(c => !existing.has(c));

  if (!missing.length) {
    console.log('✓ Nothing to add. All columns exist.');
    return;
  }

  console.log(`Missing (${missing.length}): ${missing.join(', ')}`);

  // One ALTER, so the columns are added together or not at all.
  const sql = 'ALTER TABLE users\n  ' +
    missing.map(c => `ADD COLUMN ${c} ${COLUMNS[c]} NULL`).join(',\n  ');

  if (dryRun) {
    console.log(`\nDry run, nothing changed. Would run:\n\n${sql};`);
    return;
  }

  await pool.query(sql);
  console.log('✓ Columns added.');
}

main()
  .catch(err => {
    console.error('❌ Migration failed:', err.message);
    process.exitCode = 1;
  })
  .finally(() => pool.end());