/**
 * find-free-ahadi-numbers.js
 * ──────────────────────────
 * Lists the pledge numbers nobody holds, between the lowest and highest
 * number in use. Read only: nothing is written.
 *
 * Usage (from project root):
 *   node backend/scripts/find-free-ahadi-numbers.js
 *   node backend/scripts/find-free-ahadi-numbers.js --list   (one per line)
 */

const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });

const pool = require('../config/db');

const LIST = process.argv.includes('--list');

async function main() {
  try {
    const [rows] = await pool.query(
      `SELECT ahadi_number FROM users
        WHERE ahadi_number IS NOT NULL AND ahadi_number <> ''`
    );

    const used = new Set();
    const odd  = [];
    for (const { ahadi_number } of rows) {
      const text = String(ahadi_number).trim();
      if (/^\d+$/.test(text) && Number(text) > 0) used.add(Number(text));
      else odd.push(text);
    }

    const sorted = [...used].sort((a, b) => a - b);
    if (!sorted.length) {
      console.log('\nNo pledge numbers in use.\n');
      process.exit(0);
    }

    const low  = sorted[0];
    const high = sorted[sorted.length - 1];

    // Each gap is the run between two neighbouring numbers in use.
    const gaps = [];
    for (let i = 1; i < sorted.length; i++) {
      if (sorted[i] - sorted[i - 1] > 1) gaps.push([sorted[i - 1] + 1, sorted[i] - 1]);
    }
    const free = gaps.reduce((sum, [a, b]) => sum + (b - a + 1), 0);

    console.log('\nKKKT — Free pledge numbers\n');
    console.log(`   Lowest in use   ${low}`);
    console.log(`   Highest in use  ${high}`);
    console.log(`   In use          ${sorted.length}`);
    console.log(`   Free in between ${free}`);
    if (low > 1) console.log(`   Also free below the lowest: 1 to ${low - 1}`);

    console.log('\n── Gaps');
    if (!gaps.length) console.log('   None');
    for (const [a, b] of gaps) {
      if (LIST) {
        for (let n = a; n <= b; n++) console.log(n);
      } else {
        console.log(a === b ? `   • ${a}` : `   • ${a} – ${b}  (${b - a + 1})`);
      }
    }

    console.log(`\n   Next number after the highest: ${high + 1}`);
    if (odd.length) console.log(`\n⚠   Ignored, not plain numbers: ${odd.join(', ')}`);
    console.log('');
    process.exit(0);
  } catch (err) {
    console.error('\n❌  Failed:', err.message);
    process.exit(1);
  }
}

main();