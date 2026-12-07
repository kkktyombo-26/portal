/**
 * diagnose-enrolment.js
 * ─────────────────────
 * Why migration 08 inserted 2,952 rows and then found 984 pairs missing.
 * Ref: BSS-KKKT-2026-010
 *
 * Reads only. Writes nothing, changes nothing, locks nothing.
 *
 * THE SHAPE OF THE PROBLEM
 * ────────────────────────
 * 984 members × 3 church campaigns = 2,952 pairs. The INSERT reported 2,952
 * rows affected, and the verify then found 984 pairs with no row — exactly
 * one campaign's worth.
 *
 * Those two facts fit together only one way. The statement ends in
 *
 *     ON DUPLICATE KEY UPDATE member_pledges.member_id = member_pledges.member_id
 *
 * which silently absorbs any row that collides with ANY unique key on the
 * table — not only the (member_id, campaign_id) key migration 08 added. And
 * mysql2 connects with CLIENT_FOUND_ROWS, under which a matched-but-unchanged
 * row still counts toward affectedRows. So 1,968 real inserts plus 984
 * absorbed collisions reports as 2,952, and the no-op clause means not one of
 * them raised an error.
 *
 * The likely culprit is a unique key created in migration 002, when
 * member_pledges had no campaign_id and a pledge was identified by its type
 * and year — something like UNIQUE (member_id, pledge_type_id, pledge_year).
 * If two of the three church campaigns share a pledge_type_id and a
 * pledge_year, that key permits only one of them per member, and the third
 * campaign's 984 rows have nowhere to go.
 *
 * This script does not assume that. It reads the actual keys, the actual
 * campaigns, and reports which campaign is short and what is blocking it.
 *
 * WHAT IT WILL NOT DO
 * ───────────────────
 * Drop anything. If a unique key is in the way, that key is a rule somebody
 * wrote about this parish's money — that two pledges of the same type in the
 * same year are one pledge — and whether campaigns have replaced that rule is
 * a decision for the parish, not for a script. It prints the options and what
 * each one costs.
 *
 * Usage (from project root):
 *   node backend/diagnose-enrolment.js
 */

const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });

const pool = require('../config/db');

const LIVE = "u.is_active = 1 AND u.member_status = 'hai'";
const pad = (s, n) => String(s ?? '').padEnd(n);
const num = (n) => Number(n || 0).toLocaleString();

async function main() {
  console.log('\n╔══════════════════════════════════════════════╗');
  console.log('║  KKKT — Enrolment diagnosis                 ║');
  console.log('║  Ref: BSS-KKKT-2026-010                     ║');
  console.log('╚══════════════════════════════════════════════╝\n');
  console.log('   Read-only. Nothing will be changed.\n');

  try {
    // ── 1. Every unique key on member_pledges ──────────────────
    console.log('── 1. Unique keys on member_pledges');
    console.log('   Any one of these can absorb a row into the ON DUPLICATE clause.\n');

    const [idx] = await pool.query('SHOW INDEX FROM member_pledges');
    const keys = new Map();
    idx.forEach(r => {
      if (r.Non_unique === 1 || r.Non_unique === '1') return;   // unique only
      if (!keys.has(r.Key_name)) keys.set(r.Key_name, []);
      keys.get(r.Key_name)[r.Seq_in_index - 1] = r.Column_name;
    });

    if (keys.size === 0) {
      console.log('   (none — which cannot be, since migration 08 added one)');
    }
    for (const [name, cols] of keys) {
      const mine = name === 'uq_member_pledges_member_campaign';
      console.log(`   • ${pad(name, 40)} (${cols.join(', ')})${mine ? '   ← added by migration 08' : ''}`);
    }

    const others = [...keys.entries()].filter(([n]) =>
      n !== 'PRIMARY' && n !== 'uq_member_pledges_member_campaign');

    if (others.length === 0) {
      console.log('\n   No key other than the primary and migration 08\'s own.');
      console.log('   That rules out the explanation above — skip to section 4.');
    } else {
      console.log(`\n   ${others.length} other unique key(s). Any of these can block enrolment.`);
    }

    // ── 2. The church-wide campaigns ───────────────────────────
    console.log('\n── 2. Active church-wide campaigns');

    const [camps] = await pool.query(`
      SELECT pc.id, pc.name, pc.pledge_type_id, pc.pledge_year,
             pt.name_sw AS type_name
        FROM pledge_campaigns pc
        LEFT JOIN pledge_types pt ON pt.id = pc.pledge_type_id
       WHERE pc.is_active = 1 AND pc.scope = 'church'
       ORDER BY pc.pledge_year, pc.pledge_type_id, pc.id
    `);

    console.log(`\n   ${pad('id', 5)} ${pad('name', 30)} ${pad('type', 6)} ${pad('type name', 18)} year`);
    camps.forEach(c =>
      console.log(`   ${pad(c.id, 5)} ${pad(c.name, 30)} ${pad(c.pledge_type_id, 6)} ${pad(c.type_name, 18)} ${c.pledge_year}`)
    );

    // Campaigns that share a (type, year) — the pair an old unique key on
    // (member_id, pledge_type_id, pledge_year) would collapse into one.
    const byTypeYear = new Map();
    camps.forEach(c => {
      const k = `${c.pledge_type_id}:${c.pledge_year}`;
      if (!byTypeYear.has(k)) byTypeYear.set(k, []);
      byTypeYear.get(k).push(c);
    });
    const clashes = [...byTypeYear.values()].filter(g => g.length > 1);

    if (clashes.length) {
      console.log('\n   ⚠  These campaigns share a pledge_type_id AND a pledge_year:\n');
      clashes.forEach(g => {
        console.log(`      type ${g[0].pledge_type_id} (${g[0].type_name}), year ${g[0].pledge_year}:`);
        g.forEach(c => console.log(`        • ${c.id} — ${c.name}`));
      });
      console.log('\n      A unique key on (member_id, pledge_type_id, pledge_year) allows');
      console.log('      ONE of each group per member. That is the blockage.');
    } else {
      console.log('\n   ✓ no two church campaigns share a pledge_type and year.');
      console.log('     So an old (member_id, pledge_type_id, pledge_year) key is NOT');
      console.log('     the explanation. Section 3 says which campaign is short.');
    }

    // ── 3. Which campaign is short, and by how much ────────────
    console.log('\n── 3. Enrolment, campaign by campaign');

    const [[{ members }]] = await pool.query(
      `SELECT COUNT(*) AS members FROM users u WHERE u.ahadi_number IS NOT NULL AND ${LIVE}`
    );
    console.log(`\n   ${num(members)} numbered live members. Each should have one row per campaign.\n`);

    for (const c of camps) {
      const [[row]] = await pool.query(`
        SELECT COUNT(*) AS enrolled
          FROM member_pledges mp
          JOIN users u ON u.id = mp.member_id
         WHERE mp.campaign_id = ? AND u.ahadi_number IS NOT NULL AND ${LIVE}
      `, [c.id]);
      const short = members - row.enrolled;
      const mark = short === 0 ? '✓' : '✗';
      console.log(`   ${mark} ${pad(c.id, 5)} ${pad(c.name, 30)} ${num(row.enrolled)} / ${num(members)}` +
                  (short > 0 ? `   ${num(short)} MISSING` : ''));
    }

    // ── 4. One concrete member, so the collision is visible ────
    console.log('\n── 4. A worked example');

    const [missingRows] = await pool.query(`
      SELECT u.id AS member_id, u.ahadi_number, u.full_name, pc.id AS campaign_id, pc.name AS campaign
        FROM users u
        CROSS JOIN pledge_campaigns pc
        LEFT JOIN member_pledges mp ON mp.member_id = u.id AND mp.campaign_id = pc.id
       WHERE pc.is_active = 1 AND pc.scope = 'church'
         AND u.ahadi_number IS NOT NULL AND ${LIVE}
         AND mp.id IS NULL
       LIMIT 1
    `);

    if (!missingRows.length) {
      console.log('\n   ✓ Nothing is missing. Enrolment is complete — re-run migration 08');
      console.log('     and its verify should pass.');
    } else {
      const m = missingRows[0];
      console.log(`\n   ${m.full_name} (ahadi ${m.ahadi_number}, member ${m.member_id})`);
      console.log(`   has no row for campaign ${m.campaign_id} — ${m.campaign}.`);
      console.log('\n   What that member DOES have:\n');

      const [has] = await pool.query(`
        SELECT mp.id, mp.campaign_id, pc.name AS campaign, mp.pledge_type_id,
               mp.pledge_year, mp.annual_amount, mp.status, mp.is_placeholder
          FROM member_pledges mp
          LEFT JOIN pledge_campaigns pc ON pc.id = mp.campaign_id
         WHERE mp.member_id = ?
         ORDER BY mp.pledge_year, mp.pledge_type_id
      `, [m.member_id]);

      console.log(`   ${pad('row', 7)} ${pad('campaign', 28)} ${pad('type', 6)} ${pad('year', 6)} ${pad('amount', 12)} ${pad('status', 10)} placeholder`);
      has.forEach(h =>
        console.log(`   ${pad(h.id, 7)} ${pad(h.campaign ?? '(none)', 28)} ${pad(h.pledge_type_id, 6)} ` +
                    `${pad(h.pledge_year, 6)} ${pad(num(h.annual_amount), 12)} ${pad(h.status, 10)} ${h.is_placeholder ? 'yes' : 'no'}`)
      );

      // Name the key that would have refused the missing row.
      const blocked = camps.find(c => c.id === m.campaign_id);
      if (blocked) {
        for (const [name, cols] of keys) {
          if (name === 'PRIMARY' || name === 'uq_member_pledges_member_campaign') continue;
          const relevant = cols.every(col =>
            ['member_id', 'pledge_type_id', 'pledge_year', 'campaign_id', 'pledge_number'].includes(col));
          if (!relevant) continue;

          const where = [];
          const vals = [];
          for (const col of cols) {
            if (col === 'member_id')      { where.push('member_id = ?');      vals.push(m.member_id); }
            if (col === 'pledge_type_id') { where.push('pledge_type_id = ?'); vals.push(blocked.pledge_type_id); }
            if (col === 'pledge_year')    { where.push('pledge_year = ?');    vals.push(blocked.pledge_year); }
          }
          if (where.length !== cols.length) continue;

          const [[hit]] = await pool.query(
            `SELECT id, campaign_id FROM member_pledges WHERE ${where.join(' AND ')} LIMIT 1`, vals
          );
          if (hit) {
            console.log(`\n   ⚠  Key "${name}" (${cols.join(', ')}) already has row ${hit.id}`);
            console.log(`      for campaign ${hit.campaign_id}. The missing row would have`);
            console.log(`      duplicated it, so ON DUPLICATE KEY UPDATE absorbed it silently.`);
          }
        }
      }
    }

    // ── 5. What to do, and what each choice costs ──────────────
    console.log('\n── 5. The decision');
    console.log('\n   This script will not make it. Dropping a unique key on a table of');
    console.log('   pledges is not something to do from a diagnostic.\n');

    if (others.length) {
      console.log('   A. Drop the old key, keep (member_id, campaign_id).');
      console.log('      Says: a pledge belongs to a CAMPAIGN, and a member may hold two');
      console.log('      pledges of the same type in one year if the parish ran two');
      console.log('      campaigns for it. Enrolment then completes.');
      console.log('      Cost: whatever that old key was protecting against is no longer');
      console.log('      protected. Nothing in the code relies on it — the importer, the');
      console.log('      clearance flow and enrolment all treat (member, campaign) as the');
      console.log('      unit — but it may have been catching double entry by hand.\n');
      console.log('   B. Merge or retire one of the clashing campaigns.');
      console.log('      Says: those two really are one campaign. Keeps the old rule.');
      console.log('      Cost: the pledges already recorded against the retired one need');
      console.log('      moving, and that is money — do it in the app, deliberately.\n');
      console.log('   C. Leave it. Accept that one campaign is not auto-enrolled.');
      console.log('      Cost: elders cannot record a payment for that campaign against a');
      console.log('      member who has not pledged to it, and the importer will insert');
      console.log('      rows for it one at a time instead of filling placeholders.\n');
      console.log('   Send this output back and I will write whichever you choose, with');
      console.log('   the migration that does it safely and reversibly.');
    } else {
      console.log('   No old unique key is in the way, so the cause is something else and');
      console.log('   sections 3 and 4 above have the evidence. Send this output back.');
    }

    console.log('');
    process.exit(0);
  } catch (err) {
    console.error('\n❌  Diagnosis failed:', err.message);
    console.error('    Nothing was changed.');
    process.exit(1);
  }
}

main();