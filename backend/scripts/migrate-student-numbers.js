/**
 * migrate-student-numbers.js
 * ──────────────────────────
 * Students now hold their own pledge number. Numbers are no longer shared.
 *
 *   1. Reports which of the 92 new student numbers are already taken.
 *   2. Lists students who have no number of their own.
 *   3. Removes the old parent links from student records.
 *
 * Steps 1 and 2 only read. Step 3 changes data, so back up first and deploy
 * the new code before running it without --dry-run.
 *
 * Safe to run twice.
 *
 * Usage (from project root):
 *   node backend/scripts/migrate-student-numbers.js --dry-run
 *   node backend/scripts/migrate-student-numbers.js
 */

const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });

const pool = require('../config/db');

const DRY_RUN = process.argv.includes('--dry-run');

const NUMBERS = [
  1, 4, 6, 7, 10, 12, 17, 18, 19, 20, 21, 22, 23, 25, 27, 35, 36, 38, 39, 40,
  44, 45, 49, 51, 52, 54, 55, 57, 60, 61, 62, 66, 67, 69, 70, 73, 74, 76, 78,
  79, 80, 83, 84, 85, 86, 87, 88, 90, 91, 93, 94, 97, 98, 101, 102, 104, 105,
  106, 108, 112, 113, 114, 115, 116, 118, 119, 120, 121, 124, 126, 127, 128,
  129, 130, 131, 134, 136, 137, 138, 139, 140, 142, 143, 146, 147, 148, 149,
  150, 153, 154, 158, 166,
].map(String);

async function main() {
  console.log('\nKKKT — Student pledge numbers\n');
  if (DRY_RUN) console.log('   DRY RUN — nothing will be written.\n');

  try {
    console.log(`── 1. Numbers already taken (of ${NUMBERS.length})`);
    const [taken] = await pool.query(
      `SELECT ahadi_number, full_name, is_student
         FROM users
        WHERE ahadi_number IN (?)
        ORDER BY CAST(ahadi_number AS UNSIGNED)`,
      [NUMBERS]
    );
    taken.forEach(r => console.log(
      `   • ${String(r.ahadi_number).padEnd(6)} ${r.full_name}${r.is_student ? ' (student)' : ''}`
    ));
    console.log(`   ${taken.length} taken, ${NUMBERS.length - taken.length} free`);

    console.log('\n── 2. Students with no number of their own');
    const [unnumbered] = await pool.query(
      `SELECT id, full_name, pledge_holder_id, claimed_ahadi
         FROM users
        WHERE is_student = 1 AND ahadi_number IS NULL`
    );
    unnumbered.forEach(r => console.log(
      `   • id ${r.id}  ${r.full_name}  (holder: ${r.pledge_holder_id ?? '-'}, claimed: ${r.claimed_ahadi ?? '-'})`
    ));
    console.log(`   ${unnumbered.length} student(s)`);

    console.log('\n── 3. Old parent links');
    const WHERE = `is_student = 1
        AND (pledge_holder_id IS NOT NULL OR claimed_ahadi IS NOT NULL)`;

    if (DRY_RUN) {
      const [[{ n }]] = await pool.query(`SELECT COUNT(*) AS n FROM users WHERE ${WHERE}`);
      console.log(`   · ${n} record(s) would be cleared (dry run, not applied)`);
    } else {
      const [res] = await pool.query(
        `UPDATE users SET pledge_holder_id = NULL, claimed_ahadi = NULL WHERE ${WHERE}`
      );
      console.log(`   ✓ ${res.affectedRows} record(s) cleared`);
    }

    console.log('\n✅  Done.\n');
    process.exit(0);
  } catch (err) {
    console.error('\n❌  Migration failed:', err.message);
    process.exit(1);
  }
}

main();