/**
 * assign-student-numbers.js
 * ─────────────────────────
 * Gives every student without a pledge number one of their own, and removes
 * the old parent link. Students are numbered in the order of the number they
 * were listed under, filling free numbers from the lowest up. No number goes above
 * the parish limit of 1300. Numbers already in use are skipped.
 *
 * Writes student-numbers.csv with the old links and new numbers. Keep it.
 * Back up the database before running without --dry-run.
 *
 * Usage (from project root):
 *   node backend/scripts/assign-student-numbers.js --dry-run
 *   node backend/scripts/assign-student-numbers.js --dry-run --keep
 *   node backend/scripts/assign-student-numbers.js --dry-run --skip=1094,1281
 *   node backend/scripts/assign-student-numbers.js
 */

const fs = require('fs');
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });

const pool = require('../config/db');
const { enrolMembers } = require('../services/pledgeEnrolment');

const DRY_RUN = process.argv.includes('--dry-run');
const arg = (name) =>
  (process.argv.find(a => a.startsWith(`--${name}=`)) || '').split('=')[1];

const START = Number(arg('start') || 1);
const MAX   = Number(arg('max') || 1300);
const SKIP  = new Set((arg('skip') || '').split(',').filter(Boolean).map(Number));

async function main() {
  if (!Number.isInteger(START) || START < 1) throw new Error('--start must be a number.');

  const [students] = await pool.query(
    `SELECT u.id, u.full_name, u.claimed_ahadi, h.ahadi_number AS holder_number,
            u.pledge_holder_id
       FROM users u
       LEFT JOIN users h ON h.id = u.pledge_holder_id
      WHERE u.is_student = 1 AND u.ahadi_number IS NULL`
  );
  const [rows] = await pool.query(
    'SELECT ahadi_number FROM users WHERE ahadi_number IS NOT NULL'
  );
  const used = new Set(rows.map(r => Number(r.ahadi_number)));

  const oldNumber = (s) => Number(s.holder_number || s.claimed_ahadi) || Infinity;
  const list = students
    .filter(s => !SKIP.has(s.id))
    .sort((a, b) => (oldNumber(a) - oldNumber(b)) || (a.id - b.id));

  // --keep: a student whose listed number is free keeps it. These are reserved
  // first, so nobody else is given one of them.
  const kept = new Map();
  if (process.argv.includes('--keep')) {
    for (const s of list) {
      const n = oldNumber(s);
      if (n <= MAX && !used.has(n)) { kept.set(s.id, n); used.add(n); }
    }
    console.log(`\n   ${kept.size} student(s) keep their listed number`);
  }

  let next = START;
  const plan = list.map(s => {
    if (kept.has(s.id)) return { ...s, number: String(kept.get(s.id)) };
    while (used.has(next)) next++;
    if (next > MAX) throw new Error(`Not enough free numbers up to ${MAX}.`);
    return { ...s, number: String(next++) };
  });

  console.log(`\nKKKT — Assign student numbers${DRY_RUN ? '  (DRY RUN)' : ''}\n`);
  plan.forEach(s => console.log(
    `   ${s.number}  ${s.full_name}  (id ${s.id}, was ${Number.isFinite(oldNumber(s)) ? oldNumber(s) : '-'})`
  ));
  console.log(`\n   ${plan.length} student(s), ${students.length - plan.length} skipped`);
  if (!plan.length) return;

  const cell = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const csv = [
    ['id', 'full_name', 'pledge_holder_id', 'claimed_ahadi', 'old_number', 'new_number'],
    ...plan.map(s => [s.id, s.full_name, s.pledge_holder_id, s.claimed_ahadi,
      Number.isFinite(oldNumber(s)) ? oldNumber(s) : '', s.number]),
  ].map(r => r.map(cell).join(',')).join('\n');
  const file = DRY_RUN ? 'student-numbers-preview.csv' : 'student-numbers.csv';
  fs.writeFileSync(file, csv, { flag: DRY_RUN ? 'w' : 'wx' });   // never overwrite the real record
  console.log(`   Saved ${file}`);

  if (DRY_RUN) { console.log('   Nothing was changed in the database.\n'); return; }

  // All or nothing.
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    for (const s of plan) {
      await conn.query(
        `UPDATE users SET ahadi_number = ?, pledge_holder_id = NULL, claimed_ahadi = NULL
          WHERE id = ? AND ahadi_number IS NULL`,
        [s.number, s.id]
      );
    }
    await conn.commit();
  } catch (err) {
    await conn.rollback();
    fs.unlinkSync(file);
    throw err;
  } finally {
    conn.release();
  }

  const added = await enrolMembers(plan.map(s => s.id));
  console.log(`\n✅  ${plan.length} numbers assigned, ${added} missing pledge row(s) created.\n`);
}

main()
  .then(() => process.exit(0))
  .catch(err => {
    console.error('\n❌  Failed:', err.message);
    process.exit(1);
  });