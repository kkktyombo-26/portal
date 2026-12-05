/**
 * migrate-ahadi-05.js
 * ───────────────────
 * Migration: normalise users.ahadi_number to one spelling per pledge
 * Ref: BSS-KKKT-2026-005
 * Follows: BSS-KKKT-2026-003 (migrate-roles-03.js), which created the column
 *
 * Why this exists
 * ───────────────
 * The pledge number is a plain number, but it is stored as VARCHAR(32) with a
 * UNIQUE index — so MySQL compares it as text. '0421', '421' and ' 421' are
 * three distinct strings for one pledge. The UNIQUE index accepts all three,
 * and a lookup for any one of them misses the other two.
 *
 * config/ahadiNumber.js now canonicalises on every read and write. This script
 * brings the rows already in the table into line with that.
 *
 * ⚠ IT REPORTS BEFORE IT CHANGES ANYTHING, AND IT REFUSES TO GUESS.
 *
 * If two rows would collide once normalised — a member stored as 0421 and
 * another as 421 — that is two members laying claim to one pledge number, and
 * no script should pick a winner. The run aborts with both rows listed so the
 * parish can decide which is right. Likewise any value that is not a number:
 * it is reported, never silently blanked, because a blanked pledge number
 * cannot be recovered from the UI.
 *
 * Safe to run twice. The second run finds nothing to do.
 *
 * Usage (from project root):
 *   node backend/migrate-ahadi-05.js           # report, then normalise
 *   node backend/migrate-ahadi-05.js --dry-run # report only
 */

const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });

const pool  = require('../config/db');
const ahadi = require('../config/ahadiNumber');

const DRY_RUN = process.argv.includes('--dry-run');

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
  console.log('║  KKKT — Ahadi Number Normalisation 05       ║');
  console.log('║  Ref: BSS-KKKT-2026-005                     ║');
  console.log('╚══════════════════════════════════════════════╝\n');
  if (DRY_RUN) console.log('   DRY RUN — nothing will be written.\n');

  try {
    // ── 0. The column must exist ───────────────────────────────
    const [[col]] = await pool.query(`
      SELECT COUNT(*) AS n
      FROM information_schema.COLUMNS
      WHERE TABLE_SCHEMA = DATABASE()
        AND TABLE_NAME = 'users'
        AND COLUMN_NAME = 'ahadi_number'
    `);
    if (col.n === 0) {
      console.error('❌  users.ahadi_number does not exist.');
      console.error('    Run backend/migrate-roles-03.js first — it creates the column.');
      process.exit(1);
    }

    // ── 1. Read every issued number ────────────────────────────
    console.log('── 1. Reading issued pledge numbers');

    const [rows] = await pool.query(`
      SELECT id, full_name, ahadi_number, is_active, member_status
        FROM users
       WHERE ahadi_number IS NOT NULL
         AND ahadi_number <> ''
       ORDER BY id
    `);
    console.log(`  • ${rows.length} row(s) carry a pledge number`);

    // ── 2. Classify ────────────────────────────────────────────
    console.log('\n── 2. Checking each one');

    const invalid  = [];   // not a number at all
    const changing = [];   // valid, but stored in a non-canonical spelling
    const byCanon  = new Map();

    for (const r of rows) {
      const raw   = String(r.ahadi_number);
      const canon = ahadi.canonical(raw);

      if (!canon) { invalid.push(r); continue; }
      if (canon !== raw) changing.push({ ...r, canon });

      if (!byCanon.has(canon)) byCanon.set(canon, []);
      byCanon.get(canon).push({ ...r, canon });
    }

    const collisions = [...byCanon.entries()].filter(([, list]) => list.length > 1);

    console.log(`  • ${rows.length - invalid.length} valid, ${invalid.length} not a number`);
    console.log(`  • ${changing.length} stored in a different spelling`);
    console.log(`  • ${collisions.length} pledge number(s) claimed by more than one member`);

    // ── 3. Report anything a script must not decide ─────────────
    if (invalid.length) {
      console.log('\n⚠️   NOT A NUMBER — left exactly as they are:');
      invalid.forEach(r =>
        console.log(`     • id ${String(r.id).padEnd(6)} ${String(r.ahadi_number).padEnd(20)} ${r.full_name}`)
      );
      console.log('     Fix these by hand. A script that blanked them would destroy');
      console.log('     the only link between a member and their pledges.');
    }

    if (collisions.length) {
      console.log('\n❌  TWO MEMBERS, ONE PLEDGE NUMBER:');
      for (const [canon, list] of collisions) {
        console.log(`\n     pledge ${canon}:`);
        list.forEach(r =>
          console.log(`       • id ${String(r.id).padEnd(6)} stored "${String(r.ahadi_number).padEnd(10)}" ` +
                      `${r.is_active ? 'active ' : 'inactive'} ${r.member_status ?? ''} — ${r.full_name}`)
        );
      }
      console.log('\n     Normalising would make these indistinguishable, and the UNIQUE');
      console.log('     index would reject the second write. Decide which member holds');
      console.log('     the number, correct the other, then run this again.');
      console.log('\n❌  Aborted. Nothing was changed.\n');
      await pool.end();
      process.exit(1);
    }

    // ── 4. Normalise ───────────────────────────────────────────
    if (!changing.length) {
      console.log('\n  ✓ Every pledge number is already in canonical form.');
    } else {
      console.log(`\n── 3. Normalising ${changing.length} row(s)`);
      changing.slice(0, 20).forEach(r =>
        console.log(`  • id ${String(r.id).padEnd(6)} "${r.ahadi_number}" → "${r.canon}"   ${r.full_name}`)
      );
      if (changing.length > 20) console.log(`  … and ${changing.length - 20} more`);

      if (DRY_RUN) {
        console.log('\n   DRY RUN — no rows written.');
      } else {
        // One statement per row. A CASE expression over hundreds of rows is
        // one lock and one failure point; these are independent corrections
        // and a single bad row should not take the batch with it.
        let done = 0, failed = 0;
        for (const r of changing) {
          try {
            await pool.execute(
              'UPDATE users SET ahadi_number = ? WHERE id = ? AND ahadi_number = ?',
              [r.canon, r.id, r.ahadi_number]
            );
            done++;
          } catch (err) {
            failed++;
            console.error(`  ✗ id ${r.id} "${r.ahadi_number}" → "${r.canon}": ${err.message}`);
          }
        }
        console.log(`  ✓ ${done} normalised${failed ? `, ${failed} failed` : ''}`);
      }
    }

    // ── 5. Make sure the unique index is actually there ─────────
    console.log('\n── 4. Unique index');
    const [idx] = await pool.query(`
      SELECT INDEX_NAME, NON_UNIQUE
        FROM information_schema.STATISTICS
       WHERE TABLE_SCHEMA = DATABASE()
         AND TABLE_NAME = 'users'
         AND COLUMN_NAME = 'ahadi_number'
    `);
    if (!idx.length) {
      await run('unique index on ahadi_number',
        'ALTER TABLE users ADD UNIQUE INDEX idx_users_ahadi (ahadi_number)');
    } else {
      const unique = idx.some(i => Number(i.NON_UNIQUE) === 0);
      console.log(`  • ${idx.map(i => i.INDEX_NAME).join(', ')} — ${unique ? 'unique' : '⚠️  NOT unique'}`);
      if (!unique) {
        console.log('     Two members could hold one pledge number. Add a unique index');
        console.log('     once the duplicates above are resolved.');
      }
    }

    // ── 6. Who still has no number ─────────────────────────────
    console.log('\n── 5. Members with no pledge number');
    const [[none]] = await pool.query(`
      SELECT COUNT(*) AS n FROM users
       WHERE (ahadi_number IS NULL OR ahadi_number = '')
         AND is_active = 1
         AND member_status = 'hai'
    `);
    if (none.n > 0) {
      console.log(`  ⚠️   ${none.n} active member(s) have none.`);
      console.log("       They cannot be found by the elders' clearance lookup until");
      console.log('       Fedha issues one. NULL is permitted by the unique index, so');
      console.log('       this is not an error — just invisible work.');
    } else {
      console.log('  ✓ Every active member has one.');
    }

    console.log(`\n✅  Migration 005 ${DRY_RUN ? '(dry run) ' : ''}complete.`);
    console.log('\n   Canonical form: digits only, no leading zeros, never 0.');
    console.log('   Changing that rule means editing config/ahadiNumber.js and');
    console.log('   re-running this script — nowhere else.\n');

  } catch (err) {
    console.error('\n❌  Migration failed:', err.message);
    await pool.end();
    process.exit(1);
  }

  await pool.end();
  process.exit(0);
}

main();