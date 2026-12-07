/**
 * migrate-campaign-type-10.js
 * ───────────────────────────
 * Migration: give AHADI 2026 its own pledge type, then finish enrolment
 * Ref: BSS-KKKT-2026-012
 * Depends on: 08 (is_placeholder, uq_member_pledges_member_campaign)
 *
 * WHAT WENT WRONG
 * ───────────────
 * Migration 08 enrolled 984 members into 3 church-wide campaigns and came up
 * 984 rows short. The cause, confirmed by backend/diagnose-enrolment.js:
 *
 *     uq_member_pledge_year  (member_id, pledge_type_id, pledge_year)
 *
 * a unique key from migration 002, written when member_pledges had no
 * campaign_id and a pledge was identified by its type and its year. Two of
 * the three church campaigns share a type:
 *
 *     campaign 1  UWAKILI 2026   pledge_type 2 (Uwakili)   2026
 *     campaign 2  AHADI 2026     pledge_type 2 (Uwakili)   2026
 *
 * so that key allows ONE of them per member. The enrolment INSERT ends in a
 * no-op ON DUPLICATE KEY UPDATE, which absorbed 984 refusals without an
 * error, and mysql2's CLIENT_FOUND_ROWS counted them as written.
 *
 * WHY THIS, RATHER THAN DROPPING THE KEY
 * ──────────────────────────────────────
 * AHADI 2026 was not a second Uwakili drive. It is a campaign that was
 * created with whatever type happened to be in the dropdown. The parish
 * confirmed that. So the mis-typed campaign is corrected and the key — a real
 * rule, that two pledges of one type in one year are one pledge — survives.
 *
 * BOTH PLACES CARRY THE TYPE
 * ──────────────────────────
 * This is the part that is easy to get wrong. pledge_type_id lives on
 * pledge_campaigns AND on every member_pledges row, copied at enrolment.
 * Repointing only the campaign would leave 983 pledge rows still saying type
 * 2, and uq_member_pledge_year would go on blocking campaign 1 exactly as
 * before. The fix is only a fix if both move.
 *
 * ORDER
 * ─────
 *   1. find or create the type
 *   2. check that moving the rows will not collide with the key itself
 *   3. pledge_campaigns.pledge_type_id   → the new type
 *   4. member_pledges.pledge_type_id     → the new type, for that campaign
 *      ... which is what frees the (member, type 2, 2026) slot
 *   5. re-run enrolment, which now completes
 *
 * DRY RUN BY DEFAULT
 * ──────────────────
 * This changes a campaign's type on a production register, so it prints what
 * it would do and stops. Pass --apply to write. The undo is printed either
 * way.
 *
 * Usage (from project root):
 *   node backend/migrate-campaign-type-10.js                 # show the plan
 *   node backend/migrate-campaign-type-10.js --apply         # do it
 *   node backend/migrate-campaign-type-10.js --apply --campaign=2 --type=7
 *   node backend/migrate-campaign-type-10.js --apply --type-name="Ahadi"
 */

const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });

const pool = require('../config/db');

const APPLY = process.argv.includes('--apply');
const argOf = (name) => {
  const hit = process.argv.find(a => a.startsWith(`--${name}=`));
  return hit ? hit.slice(name.length + 3).replace(/^["']|["']$/g, '') : null;
};
const WANT_CAMPAIGN = argOf('campaign') ? parseInt(argOf('campaign'), 10) : null;
const WANT_TYPE     = argOf('type')     ? parseInt(argOf('type'), 10)     : null;
const WANT_TYPE_NAME = argOf('type-name');

const LIVE = "u.is_active = 1 AND u.member_status = 'hai'";
const pad = (s, n) => String(s ?? '').padEnd(n);
const num = (n) => Number(n || 0).toLocaleString();
const slug = (s) => String(s ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');

async function run(label, sql, params = []) {
  if (!APPLY) { console.log(`  · ${label}`); return null; }
  try {
    const [res] = await pool.query(sql, params);
    const extra = res && res.affectedRows != null ? ` (${res.affectedRows} rows)` : '';
    console.log(`  ✓ ${label}${extra}`);
    return res;
  } catch (err) {
    console.error(`  ✗ ${label}`);
    console.error(`    MySQL error ${err.errno}: ${err.message}`);
    throw err;
  }
}

async function main() {
  console.log('\n╔══════════════════════════════════════════════╗');
  console.log('║  KKKT — Campaign type correction 10         ║');
  console.log('║  Ref: BSS-KKKT-2026-012                     ║');
  console.log('╚══════════════════════════════════════════════╝\n');
  console.log(APPLY
    ? '   APPLYING. The undo is printed at the end.\n'
    : '   DRY RUN — nothing will be written. Add --apply to do it.\n');

  try {
    // ── 1. Find the clash ──────────────────────────────────────
    console.log('── 1. The clash');

    const [camps] = await pool.query(`
      SELECT pc.id, pc.name, pc.pledge_type_id, pc.pledge_year, pt.name_sw AS type_name
        FROM pledge_campaigns pc
        LEFT JOIN pledge_types pt ON pt.id = pc.pledge_type_id
       WHERE pc.is_active = 1 AND pc.scope = 'church'
       ORDER BY pc.pledge_type_id, pc.id
    `);

    const groups = new Map();
    camps.forEach(c => {
      const k = `${c.pledge_type_id}:${c.pledge_year}`;
      if (!groups.has(k)) groups.set(k, []);
      groups.get(k).push(c);
    });
    const clashes = [...groups.values()].filter(g => g.length > 1);

    if (!clashes.length && !WANT_CAMPAIGN) {
      console.log('\n  ✓ No two active church campaigns share a type and year.');
      console.log('    Nothing to correct. If enrolment is still short, run');
      console.log('    backend/diagnose-enrolment.js — the cause is something else.\n');
      process.exit(0);
    }

    // Which campaign is the mis-typed one? The keeper is the campaign whose
    // NAME matches its type's name (UWAKILI 2026 under type Uwakili). The
    // other is the one that borrowed the type.
    let target;
    if (WANT_CAMPAIGN) {
      target = camps.find(c => c.id === WANT_CAMPAIGN);
      if (!target) {
        console.error(`\n❌  Campaign ${WANT_CAMPAIGN} is not an active church-wide campaign.\n`);
        process.exit(1);
      }
      console.log(`\n  Campaign ${target.id} named on the command line.`);
    } else {
      const group = clashes[0];
      const keeper = group.find(c => slug(c.name).includes(slug(c.type_name)));
      const others = group.filter(c => c !== keeper);

      if (!keeper || others.length !== 1) {
        console.error('\n❌  Cannot tell which campaign borrowed the type:\n');
        group.forEach(c =>
          console.error(`    • ${c.id} — ${pad(c.name, 26)} type ${c.pledge_type_id} (${c.type_name})`));
        console.error('\n    Name it yourself:  --campaign=<id>\n');
        process.exit(1);
      }
      target = others[0];
      console.log(`\n  type ${keeper.pledge_type_id} (${keeper.type_name}), year ${keeper.pledge_year}:`);
      console.log(`    • ${keeper.id} — ${pad(keeper.name, 26)}  keeps the type (its name matches)`);
      console.log(`    • ${target.id} — ${pad(target.name, 26)}  borrowed it, gets its own`);
    }

    // ── 2. The type it should have ─────────────────────────────
    console.log('\n── 2. The type it should have');

    const [typeCols] = await pool.query(`
      SELECT COLUMN_NAME, IS_NULLABLE, COLUMN_DEFAULT, EXTRA
        FROM information_schema.COLUMNS
       WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'pledge_types'
       ORDER BY ORDINAL_POSITION
    `);
    const colNames = typeCols.map(c => c.COLUMN_NAME);

    const [types] = await pool.query(
      `SELECT ${colNames.includes('name_en') ? 'id, name_sw, name_en' : 'id, name_sw'}
         FROM pledge_types ORDER BY id`
    );

    console.log('\n  The catalogue:');
    types.forEach(t =>
      console.log(`    ${pad(t.id, 4)} ${pad(t.name_sw, 22)} ${t.name_en ?? ''}`));

    // The campaign's leading word is its subject: "AHADI 2026" → "ahadi".
    const wanted = WANT_TYPE_NAME
      || String(target.name).replace(/\b(19|20)\d{2}\b/g, '').trim();

    let typeId = WANT_TYPE;
    let created = false;

    if (typeId) {
      if (!types.some(t => t.id === typeId)) {
        console.error(`\n❌  pledge_type ${typeId} does not exist.\n`);
        process.exit(1);
      }
      console.log(`\n  Using type ${typeId}, named on the command line.`);
    } else {
      const match = types.find(t =>
        t.id !== target.pledge_type_id &&
        (slug(t.name_sw) === slug(wanted) || slug(t.name_en) === slug(wanted)));

      if (match) {
        typeId = match.id;
        console.log(`\n  ✓ "${wanted}" already exists as type ${typeId} (${match.name_sw}).`);
        console.log('    Reusing it rather than creating a duplicate.');
      } else {
        // Build the INSERT from the columns that actually exist, and refuse
        // if the table needs a column this script cannot guess at.
        const settable = ['name_sw', 'name_en', 'description', 'is_active']
          .filter(c => colNames.includes(c));
        const unmet = typeCols.filter(c =>
          c.IS_NULLABLE === 'NO' &&
          c.COLUMN_DEFAULT === null &&
          !/auto_increment/i.test(c.EXTRA || '') &&
          !settable.includes(c.COLUMN_NAME) &&
          c.COLUMN_NAME !== 'id');

        if (unmet.length) {
          console.error(`\n❌  pledge_types needs columns this script will not invent: ` +
                        unmet.map(c => c.COLUMN_NAME).join(', '));
          console.error('\n    Create the type in the app, then re-run with --type=<id>.\n');
          process.exit(1);
        }

        const cols = [], vals = [], params = [];
        if (colNames.includes('name_sw'))     { cols.push('name_sw');     vals.push('?'); params.push(wanted); }
        if (colNames.includes('name_en'))     { cols.push('name_en');     vals.push('?'); params.push(wanted); }
        if (colNames.includes('description')) { cols.push('description'); vals.push('?'); params.push(`Created by BSS-KKKT-2026-012 for campaign ${target.id}`); }
        if (colNames.includes('is_active'))   { cols.push('is_active');   vals.push('1'); }

        console.log(`\n  "${wanted}" is not in the catalogue. It will be created:`);
        console.log(`    INSERT INTO pledge_types (${cols.join(', ')}) VALUES (${vals.join(', ')})`);

        const res = await run(`pledge_type "${wanted}"`,
          `INSERT INTO pledge_types (${cols.join(', ')}) VALUES (${vals.join(', ')})`, params);
        typeId = res ? res.insertId : null;
        created = true;
        if (APPLY) console.log(`    → type ${typeId}`);
      }
    }

    // ── 3. Would moving the rows collide with the key itself? ──
    console.log('\n── 3. Can the pledge rows move?');

    const [[counts]] = await pool.query(`
      SELECT COUNT(*) AS rows_on_campaign,
             SUM(is_placeholder = 0) AS stated,
             COALESCE(SUM(CASE WHEN is_placeholder = 0 THEN annual_amount ELSE 0 END), 0) AS pledged
        FROM member_pledges WHERE campaign_id = ?
    `, [target.id]);

    console.log(`\n  Campaign ${target.id} holds ${num(counts.rows_on_campaign)} pledge rows`);
    console.log(`  (${num(counts.stated)} with a stated amount, ${num(counts.pledged)}/= in all).`);
    console.log('  Every one of them carries pledge_type_id ' + target.pledge_type_id + ' and must become ' + (typeId ?? '?') + '.');

    if (typeId) {
      // uq_member_pledge_year is (member_id, pledge_type_id, pledge_year). If
      // a member already holds a row at the NEW type for the same year, the
      // move would hit the very key this is working around.
      const [collide] = await pool.query(`
        SELECT mp.member_id, u.full_name, u.ahadi_number,
               other.id AS blocking_row, other.campaign_id AS blocking_campaign
          FROM member_pledges mp
          JOIN users u ON u.id = mp.member_id
          JOIN member_pledges other
            ON other.member_id = mp.member_id
           AND other.pledge_type_id = ?
           AND other.pledge_year = mp.pledge_year
           AND other.id <> mp.id
         WHERE mp.campaign_id = ?
         LIMIT 20
      `, [typeId, target.id]);

      if (collide.length) {
        console.error(`\n❌  ${collide.length} member(s) already hold a type-${typeId} pledge for that year:\n`);
        collide.forEach(c =>
          console.error(`    • ${pad(c.full_name, 28)} (ahadi ${pad(c.ahadi_number, 6)}) ` +
                        `row ${c.blocking_row} on campaign ${c.blocking_campaign}`));
        console.error('\n    Moving these rows would hit uq_member_pledge_year, the same key');
        console.error('    this migration exists to work around. Pick a different type with');
        console.error('    --type=<id>, or create a fresh one with --type-name="..."\n');
        process.exit(1);
      }
      console.log('  ✓ no member already holds a pledge of that type for that year');
    }

    // ── 4. Move both ───────────────────────────────────────────
    console.log('\n── 4. Repoint the campaign and its pledge rows');

    await run(`campaign ${target.id} → type ${typeId}`,
      'UPDATE pledge_campaigns SET pledge_type_id = ? WHERE id = ?', [typeId, target.id]);

    // The step that actually frees the slot. Without it the campaign says one
    // thing, 983 pledge rows say another, and the key goes on blocking.
    await run(`its ${num(counts.rows_on_campaign)} pledge rows → type ${typeId}`,
      'UPDATE member_pledges SET pledge_type_id = ? WHERE campaign_id = ?', [typeId, target.id]);

    // ── 5. Finish enrolment ────────────────────────────────────
    console.log('\n── 5. Finish enrolment');

    await run('the rows that were refused before', `
      INSERT INTO member_pledges
        (campaign_id, member_id, pledge_type_id, pledge_year,
         annual_amount, is_fulfilled, status, is_placeholder, created_by)
      SELECT pc.id, u.id, pc.pledge_type_id, pc.pledge_year,
             0, 0, 'active', 1, NULL
        FROM users u
        CROSS JOIN pledge_campaigns pc
       WHERE pc.is_active = 1
         AND pc.scope = 'church'
         AND u.ahadi_number IS NOT NULL
         AND ${LIVE}
      ON DUPLICATE KEY UPDATE member_pledges.member_id = member_pledges.member_id
    `);

    // ── 6. Verify ──────────────────────────────────────────────
    if (APPLY) {
      console.log('\n── 6. Verify');

      const [[{ members }]] = await pool.query(
        `SELECT COUNT(*) AS members FROM users u WHERE u.ahadi_number IS NOT NULL AND ${LIVE}`
      );

      const [after] = await pool.query(`
        SELECT pc.id, pc.name, pc.pledge_type_id,
               (SELECT COUNT(*) FROM member_pledges mp
                 JOIN users u ON u.id = mp.member_id
                WHERE mp.campaign_id = pc.id AND u.ahadi_number IS NOT NULL AND ${LIVE})
                 AS enrolled
          FROM pledge_campaigns pc
         WHERE pc.is_active = 1 AND pc.scope = 'church'
         ORDER BY pc.id
      `);

      console.log('');
      let short = 0;
      after.forEach(c => {
        const gap = members - c.enrolled;
        if (gap > 0) short++;
        console.log(`  ${gap === 0 ? '✓' : '✗'} ${pad(c.id, 4)} ${pad(c.name, 26)} ` +
                    `type ${pad(c.pledge_type_id, 4)} ${num(c.enrolled)} / ${num(members)}` +
                    (gap ? `   ${num(gap)} MISSING` : ''));
      });

      if (short) {
        console.error('\n❌  Still short. Run backend/diagnose-enrolment.js again — the');
        console.error('    remaining cause is not this one.\n');
        process.exit(1);
      }

      const [[ph]] = await pool.query(`
        SELECT COUNT(*) AS n FROM member_pledges
         WHERE is_placeholder = 1 AND (annual_amount <> 0 OR is_fulfilled = 1)
      `);
      if (ph.n > 0) {
        console.error(`\n❌  ${ph.n} placeholder(s) carry an amount or a fulfilment flag.\n`);
        process.exit(1);
      }
      console.log('  ✓ no placeholder carries an amount or reads as fulfilled');

      const [keys] = await pool.query('SHOW INDEX FROM member_pledges');
      const stillThere = keys.some(k => k.Key_name === 'uq_member_pledge_year');
      console.log(`  ${stillThere ? '✓' : '✗'} uq_member_pledge_year is ${stillThere ? 'still in place' : 'GONE — it should not be'}`);
    }

    // ── 7. The undo ────────────────────────────────────────────
    console.log('\n── 7. To undo this');
    console.log('\n    UPDATE member_pledges   SET pledge_type_id = ' + target.pledge_type_id +
                ' WHERE campaign_id = ' + target.id + ';');
    console.log('    UPDATE pledge_campaigns SET pledge_type_id = ' + target.pledge_type_id +
                ' WHERE id = ' + target.id + ';');
    if (created && typeId) {
      console.log('    DELETE FROM pledge_types WHERE id = ' + typeId + ';   -- only if unused');
    }
    console.log('\n    The placeholders enrolled in step 5 can stay; they carry no money.');

    if (!APPLY) {
      console.log('\n──────────────────────────────────────────────');
      console.log('   DRY RUN. Nothing was written.');
      console.log('   Re-run with --apply to do the above.\n');
    } else {
      console.log('\n✅  Migration 10 complete.\n');
      console.log('    All three church campaigns are fully enrolled and');
      console.log('    uq_member_pledge_year survives as a real rule.');
      console.log('    Next: node backend/migrate-view-09.js\n');
    }
    process.exit(0);
  } catch (err) {
    console.error('\n❌  Failed:', err.message);
    console.error('    Nothing after the failing statement was applied. Section 7 of a');
    console.error('    dry run prints the undo for whatever did land.');
    process.exit(1);
  }
}

main();