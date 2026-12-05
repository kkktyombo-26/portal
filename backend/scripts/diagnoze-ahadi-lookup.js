/**
 * diagnose-ahadi-lookup.js
 * ────────────────────────
 * Why did GET /api/pledges/clearances/lookup?ahadi_number=N return 404?
 * Ref: BSS-KKKT-2026-005
 *
 * The lookup applies six conditions at once, so a 404 says only "no row
 * survived" — not which condition removed it. This peels them off one at a
 * time and reports where the row disappeared.
 *
 * Usage (from project root):
 *   node backend/diagnose-ahadi-lookup.js 102
 *   node backend/diagnose-ahadi-lookup.js 102 --as-user 104
 *
 * --as-user applies that user's jumuiya scope, which is what an elder
 * actually gets. Without it the check is unscoped, like a super_admin.
 */

const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });

const pool  = require('../config/db');
const ahadi = require('../config/ahadiNumber');

const argv   = process.argv.slice(2);
const input  = argv.find(a => !a.startsWith('--'));
const asIdx  = argv.indexOf('--as-user');
const asUser = asIdx >= 0 ? parseInt(argv[asIdx + 1], 10) : null;

async function main() {
  console.log('\n╔══════════════════════════════════════════════╗');
  console.log('║  Ahadi lookup diagnosis                     ║');
  console.log('╚══════════════════════════════════════════════╝\n');

  if (!input) {
    console.error('Usage: node backend/diagnose-ahadi-lookup.js <number> [--as-user <id>]');
    process.exit(1);
  }

  const canon = ahadi.canonical(input);
  console.log(`  typed      "${input}"`);
  console.log(`  canonical  ${canon === null ? '✗ NOT A VALID NUMBER' : `"${canon}"`}`);
  if (!canon) {
    console.log('\n  → The API returns 400, not 404. Digits only, and not zero.\n');
    await pool.end(); process.exit(0);
  }

  // ── 0. Does ANYONE have a pledge number at all? ────────────────────────
  // This is the first thing to rule out. users.ahadi_number is created by
  // migrate-roles-03.js as a NEW column, so it is NULL for every row until
  // someone issues numbers. A register that has never been populated returns
  // 404 for every lookup, which looks exactly like a broken endpoint.
  console.log('\n── 0. Is the pledge register populated?');
  const [[pop]] = await pool.query(`
    SELECT COUNT(*) AS total,
           SUM(ahadi_number IS NOT NULL AND ahadi_number <> '') AS issued
      FROM users
  `);
  console.log(`  • ${pop.issued ?? 0} of ${pop.total} users have an ahadi_number`);
  if (!pop.issued) {
    console.log('\n  ❌ NOBODY HAS ONE. users.ahadi_number is empty for every row.');
    console.log('     migrate-roles-03.js created the column; nothing has filled it.');
    console.log('     Every lookup will 404 until Fedha issues numbers.');
    console.log('\n     If the parish already keeps pledge numbers somewhere, check');
    console.log('     member_pledges.pledge_number — see section 5 below.\n');
  }

  // ── 1. The user row ────────────────────────────────────────────────────
  console.log('── 1. Matching user');
  const [users] = await pool.query(
    `SELECT id, full_name, ahadi_number, is_active, member_status, group_id, jumuiya
       FROM users WHERE ahadi_number = ?`, [canon]
  );
  if (!users.length) {
    console.log(`  ✗ No user has ahadi_number = "${canon}".`);
    const [near] = await pool.query(
      `SELECT id, full_name, ahadi_number FROM users
        WHERE ahadi_number IS NOT NULL AND ahadi_number <> ''
          AND (ahadi_number LIKE ? OR ahadi_number LIKE ?)
        LIMIT 10`, [`%${canon}%`, `${canon}%`]
    );
    if (near.length) {
      console.log('\n  Similar numbers that DO exist:');
      near.forEach(r => console.log(`     • id ${String(r.id).padEnd(6)} "${r.ahadi_number}"  ${r.full_name}`));
      console.log('\n  If one of these is the member you meant, the stored value is not');
      console.log('  canonical. Run: node backend/migrate-ahadi-05.js --dry-run');
    }
    console.log('');
    await pool.end(); process.exit(0);
  }

  for (const u of users) {
    console.log(`  ✓ id ${u.id} — ${u.full_name}`);
    console.log(`      is_active     ${u.is_active}      ${u.is_active ? '' : '← ✗ EXCLUDED (lookup requires 1)'}`);
    console.log(`      member_status ${u.member_status}  ${u.member_status === 'hai' ? '' : "← ✗ EXCLUDED (lookup requires 'hai')"}`);
    console.log(`      group_id      ${u.group_id ?? 'NULL'}`);
    console.log(`      jumuiya       ${u.jumuiya ?? 'NULL'}`);
  }

  const u = users[0];

  // ── 2. Jumuiya scope ───────────────────────────────────────────────────
  console.log('\n── 2. Scope');
  if (asUser == null) {
    console.log('  • unscoped (no --as-user). An elder is scoped to their own jumuiya.');
    console.log('');
    console.log(`  Which elders can reach ahadi ${canon}? The member is in ` +
                `jumuiya "${u.jumuiya ?? 'NULL'}", group_id ${u.group_id ?? 'NULL'}.`);

    const [elders] = await pool.query(`
      SELECT id, full_name, group_id, jumuiya
        FROM users
       WHERE role = 'elder' AND is_active = 1
       ORDER BY full_name
    `);

    if (!elders.length) {
      console.log('    ✗ There are no active elders in the register.');
    } else {
      const sameJumuiya = (e) =>
        (e.group_id != null && u.group_id != null && e.group_id === u.group_id) ||
        (e.jumuiya && u.jumuiya &&
         String(e.jumuiya).trim().toLowerCase() === String(u.jumuiya).trim().toLowerCase());

      const reach = elders.filter(sameJumuiya);
      const stranded = elders.filter(e => e.group_id == null && !String(e.jumuiya ?? '').trim());

      elders.forEach(e => {
        const mark = sameJumuiya(e) ? '✓' : ' ';
        const where = String(e.jumuiya ?? '').trim() || (e.group_id != null ? `group ${e.group_id}` : 'NOTHING SET');
        console.log(`    ${mark} id ${String(e.id).padEnd(6)} ${String(where).padEnd(22)} ${e.full_name}`);
      });

      console.log('');
      if (!reach.length) {
        console.log(`    ❌ NO ELDER CAN REACH THIS MEMBER. ahadi ${canon} is in ` +
                    `"${u.jumuiya ?? 'NULL'}" and no active elder is recorded there.`);
        console.log('       Every one of them gets "That number was not found" — which is');
        console.log('       correct behaviour for a scope mismatch, and indistinguishable');
        console.log('       from a wrong number on purpose.');
      } else {
        console.log(`    ✓ ${reach.length} elder(s) marked above can look this number up.`);
        console.log(`       Re-run with --as-user ${reach[0].id} to confirm.`);
      }

      if (stranded.length) {
        console.log('');
        console.log(`    ⚠️  ${stranded.length} elder(s) have NEITHER group_id NOR jumuiya set.`);
        console.log('       For them the scope clause is 1=0: every lookup returns not');
        console.log('       found, whatever number is typed. Set their jumuiya.');
        stranded.forEach(e => console.log(`       • id ${String(e.id).padEnd(6)} ${e.full_name}`));
      }
    }
  } else {
    const [[caller]] = await pool.query(
      'SELECT id, full_name, role, department, group_id, jumuiya FROM users WHERE id = ?', [asUser]
    );
    if (!caller) {
      console.log(`  ✗ No user with id ${asUser}.`);
    } else {
      console.log(`  • caller: ${caller.full_name} (${caller.role}${caller.department ? ':' + caller.department : ''})`);
      console.log(`      group_id ${caller.group_id ?? 'NULL'}   jumuiya ${caller.jumuiya ?? 'NULL'}`);
      console.log(`  • member: group_id ${u.group_id ?? 'NULL'}   jumuiya ${u.jumuiya ?? 'NULL'}`);
      if (caller.role === 'elder') {
        const byGroup = caller.group_id != null && u.group_id != null && caller.group_id === u.group_id;
        const byJum   = caller.jumuiya && u.jumuiya &&
          String(caller.jumuiya).trim().toLowerCase() === String(u.jumuiya).trim().toLowerCase();

        if (caller.group_id == null && !String(caller.jumuiya ?? '').trim()) {
          console.log('    ❌ THE ELDER HAS NEITHER group_id NOR jumuiya.');
          console.log('       The scope clause is 1=0 and EVERY lookup returns not found,');
          console.log('       whatever number is typed. Set their jumuiya.');
        } else if (byGroup || byJum) {
          console.log(`    ✓ in scope (matched on ${byGroup ? 'group_id' : 'jumuiya'})`);
        } else {
          console.log('    ❌ OUT OF SCOPE — different jumuiya.');
          console.log('       Reported as "not found" on purpose: a 403 would confirm the');
          console.log('       number belongs to someone, which the parish asked to withhold.');
        }
      } else {
        console.log('    • not an elder — scope comes from the matrix, usually parish-wide.');
      }
    }
  }

  // ── 3. Pledges on that member ──────────────────────────────────────────
  console.log('\n── 3. Pledges');
  const [pledges] = await pool.query(
    `SELECT mp.id, mp.campaign_id, mp.status, mp.pledge_year, mp.annual_amount,
            mp.pledge_number, pc.name AS campaign_name
       FROM member_pledges mp
       LEFT JOIN pledge_campaigns pc ON pc.id = mp.campaign_id
      WHERE mp.member_id = ?
      ORDER BY mp.pledge_year DESC`, [u.id]
  );
  if (!pledges.length) {
    console.log('  ✗ This member has NO member_pledges rows at all.');
    console.log('');
    console.log('    ⚠ THIS IS THE CASE THAT LOOKS LIKE A BROKEN ENDPOINT.');
    console.log('      The admin dashboard reads `users` alone, so the pledge number is');
    console.log('      plainly visible there. The clearance lookup needs a pledge to');
    console.log('      record against, and there is none.');
    console.log('');
    console.log('      The API now answers code NO_ACTIVE_PLEDGE for exactly this, and');
    console.log('      the elder is told the number is correct but has nothing');
    console.log('      outstanding — not that the number does not exist.');
    console.log('');
    console.log('      To fix the DATA: create a member_pledges row for this member');
    console.log('      against the relevant campaign, with status = \'active\'.');
  } else {
    pledges.forEach(p => {
      const bad = [];
      if (p.status !== 'active') bad.push(`status='${p.status}' (needs 'active')`);
      if (p.campaign_id == null) bad.push('campaign_id NULL');
      console.log(`  • pledge ${String(p.id).padEnd(5)} ${String(p.pledge_year)} ` +
                  `${String(p.campaign_name ?? '(no campaign)').padEnd(22)} ` +
                  `${String(p.annual_amount).padEnd(12)} ${bad.length ? '← ' + bad.join(', ') : '✓'}`);
      if (p.pledge_number != null) {
        console.log(`      member_pledges.pledge_number = "${p.pledge_number}"`);
      }
    });
    const usable = pledges.filter(p => p.status === 'active');
    console.log(`\n  ${usable.length} of ${pledges.length} would appear in the lookup.`);
    if (!usable.length) {
      console.log('  ❌ None are active, so the lookup answers NO_ACTIVE_PLEDGE —');
      console.log("     the number is right, there is just nothing to record against.");
      console.log("     A pledge sits in 'pending' until it is approved; approve it,");
      console.log('     or create an active one.');
    }
  }

  // ── 4. The real query ──────────────────────────────────────────────────
  console.log('\n── 4. The lookup query as the API runs it');
  // Mirrors memberScopeClause() in clearanceController: either key, whichever
  // the parish actually fills in.
  let scopeClause = '1=1';
  let scopeParams = [];
  if (asUser != null) {
    const [[me]] = await pool.query('SELECT group_id, jumuiya FROM users WHERE id = ?', [asUser]);
    const parts = [];
    if (me?.group_id != null) { parts.push('u.group_id = ?'); scopeParams.push(me.group_id); }
    if (String(me?.jumuiya ?? '').trim()) { parts.push('u.jumuiya = ?'); scopeParams.push(me.jumuiya.trim()); }
    scopeClause = parts.length ? `(${parts.join(' OR ')})` : '1=0';
    if (!parts.length) scopeParams = [];
  }
  const [final] = await pool.query(
    `SELECT mp.id AS pledge_id, pc.name AS campaign_name
       FROM users u
       JOIN member_pledges mp ON mp.member_id = u.id
       LEFT JOIN pledge_campaigns pc ON pc.id = mp.campaign_id
      WHERE u.ahadi_number = ?
        AND u.is_active = 1
        AND u.member_status = 'hai'
        AND mp.status = 'active'
        AND (${scopeClause})`,
    [canon, ...scopeParams]
  );
  console.log(`  → ${final.length} row(s).`);
  if (final.length) {
    console.log('     ✓ The API returns 200.');
  } else if (pledges.length) {
    console.log('     → 404 NO_ACTIVE_PLEDGE — the number is correct, nothing outstanding.');
  } else {
    console.log('     → 404 AHADI_NOT_FOUND — or NO_ACTIVE_PLEDGE if the member is');
    console.log('       reachable but has no pledge. Sections 1-3 above say which.');
  }
  final.forEach(r => console.log(`     • pledge ${r.pledge_id} — ${r.campaign_name ?? '(no campaign)'}`));

  // ── 5. The other pledge number ─────────────────────────────────────────
  console.log('\n── 5. Is "namba ya ahadi" the column we think it is?');
  console.log('  There are THREE numbers in this schema:');
  console.log('    • users.ahadi_number           — one per member   (the lookup uses this)');
  console.log('    • users.namba_ya_usharika      — membership number');
  console.log('    • member_pledges.pledge_number — one per pledge record');
  const [[pn]] = await pool.query(`
    SELECT COUNT(*) AS total,
           SUM(pledge_number IS NOT NULL AND pledge_number <> '') AS filled
      FROM member_pledges
  `);
  console.log(`\n  member_pledges.pledge_number is filled on ${pn.filled ?? 0} of ${pn.total} pledges.`);
  const [hit] = await pool.query(
    `SELECT mp.id, mp.member_id, mp.pledge_number, u.full_name, u.ahadi_number
       FROM member_pledges mp JOIN users u ON u.id = mp.member_id
      WHERE mp.pledge_number = ? LIMIT 5`, [canon]
  );
  if (hit.length) {
    console.log(`\n  ⚠️  "${canon}" MATCHES member_pledges.pledge_number:`);
    hit.forEach(r => console.log(`     • pledge ${r.id} — ${r.full_name} (users.ahadi_number = ${r.ahadi_number ?? 'NULL'})`));
    console.log('\n     If THIS is the number the parish reads off its cards, the lookup');
    console.log('     is pointed at the wrong column. Say so and it is a small change');
    console.log('     in clearanceController.lookupByAhadi — but decide first: a');
    console.log('     per-pledge number cannot identify a member who holds two pledges.');
  } else if (pn.filled) {
    console.log(`  • "${canon}" does not match any pledge_number either.`);
  }

  console.log('');
  await pool.end();
  process.exit(0);
}

main().catch(async (err) => {
  console.error('\n❌ ', err.message);
  await pool.end();
  process.exit(1);
});