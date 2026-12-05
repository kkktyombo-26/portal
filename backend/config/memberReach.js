/**
 * config/memberReach.js
 * ─────────────────────
 * "May this caller reach this member's row?" — asked in one place.
 * Ref: BSS-KKKT-2026-007
 *
 * ⚠ WHY THIS FILE EXISTS
 *
 * There were THREE copies of reachMember(): userController, memberController
 * and memberProfileController. They were written to be identical and were,
 * including both of these bugs:
 *
 *   1. NO SELF SHORT-CIRCUIT. Scope answers "which OTHER people may I reach";
 *      it was never meant to stand between someone and their own row. Without
 *      the short-circuit, a group-scoped caller with no group reached nobody —
 *      not even themselves.
 *
 *      Live symptom (2026-12-04): GET /api/users/10 returned 403 to Bari
 *      Kaneno, an elder opening his own profile.
 *
 *   2. group_id AS THE ONLY KEY. KKKT DMP Yombo organises by JUMUIYA, a name
 *      on users.jumuiya. The `groups` table is not populated — a live check
 *      found members with a jumuiya and group_id NULL — so comparing group_id
 *      alone matched nothing and every group-scoped caller reached nobody.
 *
 * Fixing that in three files means fixing it in three files again next time.
 * It lives here now; the controllers import it. If a fourth module needs row
 * scope, import this rather than writing a fourth copy.
 *
 * Keep in step with memberScopeClause() in controllers/clearanceController.js,
 * which answers the same question as a SQL fragment for list queries.
 */

const db = require('./db');
const { memberView } = require('./permissions');

/**
 * @param {object} user      req.user
 * @param {number} targetId  the member being reached
 * @param {'read'|'write'|'delete'} action
 * @returns {Promise<{ ok: boolean, view: object, notFound?: boolean }>}
 */
async function reachMember(user, targetId, action = 'read') {
  const view = memberView(user);

  const isSelf = Number(user.id) === Number(targetId);

  // ── READING YOUR OWN RECORD IS NOT REGISTER ACCESS ──────────────────────
  //
  // Everyone can see their own account: their name, their phone, their
  // jumuiya. That is not the member register, and it is not governed by the
  // washarika grant.
  //
  // This sits ABOVE the grant check on purpose. The Mdhibiti (auditor) is the
  // only role with no member read at all — they audit assets and accounts,
  // not people — and with the check first they could not open their OWN
  // profile page. /api/users/:id answered 403 on their own id.
  //
  // Writing is a different matter and stays behind the grant below, so the
  // auditor remains read-only even on themselves.
  if (isSelf && action === 'read') return { ok: true, view };

  const need = { read: 'canRead', write: 'canWrite', delete: 'canDelete' }[action];
  if (!need || !view[need]) return { ok: false, view };

  // Writing or deleting your own record: allowed if the grant allows that
  // action at all. Scope answers "which OTHER people may I reach", so it has
  // no say here — a plain member still cannot delete themselves, because
  // canDelete is false and the check above already refused.
  if (isSelf) return { ok: true, view };

  if (view.scope === 'own') return { ok: false, view };

  if (view.scope === 'group') {
    const [rows] = await db.execute(
      'SELECT group_id, jumuiya FROM users WHERE id = ?', [targetId]
    );
    if (rows.length === 0) return { ok: false, notFound: true, view };

    // Read the caller's own row rather than trusting the token: the JWT
    // carries groupId but not jumuiya, and an elder's jumuiya can be
    // corrected without forcing them to sign in again.
    const [[me]] = await db.execute(
      'SELECT group_id, jumuiya FROM users WHERE id = ?', [user.id]
    );

    const myGroup   = me?.group_id ?? user.group_id ?? user.groupId ?? null;
    const myJumuiya = String(me?.jumuiya ?? '').trim().toLowerCase();
    const theirJum  = String(rows[0].jumuiya ?? '').trim().toLowerCase();

    const byGroup   = myGroup != null && rows[0].group_id != null &&
                      Number(rows[0].group_id) === Number(myGroup);
    const byJumuiya = myJumuiya !== '' && myJumuiya === theirJum;

    // Neither key set: reaches nobody but themselves, which the short-circuit
    // above already allowed. Fails closed, deliberately.
    return { ok: byGroup || byJumuiya, view };
  }

  return { ok: true, view };   // scope 'all'
}

module.exports = { reachMember };