/**
 * services/userRoles.js
 * ─────────────────────
 * The additional roles a member holds, beyond the one on users.role.
 * Ref: BSS-KKKT-2026-027
 *
 * One copy of this rule, shared by the token minters and the screens that
 * assign roles. The primary role is NOT in here and never goes in here —
 * see the warning at the head of backend/migrate-user-roles-14.js.
 *
 * ⚠ EVERYTHING IN THIS FILE IS FAIL-CLOSED ON READ.
 * If the table is missing (migration 14 not run) or the query fails, the
 * reader returns an EMPTY list rather than throwing. The caller then
 * resolves to the primary role alone — which is exactly what they had
 * before multi-role existed. A broken read must cost somebody their second
 * role, never their first, and must never take down login.
 */

const db = require('../config/db');
const {
  ROLE_LIST,
  DEPARTMENT_LIST,
  ROLES,
  keyFor,
  canCombine,
} = require('../config/permissions');

/** MySQL 1146: the table is not there yet. */
const NO_TABLE = 1146;

/**
 * Additional roles for one member, shaped for the token and the matrix.
 * @returns {Promise<Array<{role: string, department: string|null}>>}
 */
async function listExtraRoles(userId) {
  const id = Number.parseInt(userId, 10);
  if (!Number.isFinite(id)) return [];
  try {
    const [rows] = await db.execute(
      `SELECT role, department FROM user_roles WHERE user_id = ? ORDER BY id ASC`,
      [id]
    );
    // '' back to null: the column is NOT NULL so UNIQUE works, but the
    // matrix wants a real absence for a non-admin role.
    return rows.map(r => ({ role: r.role, department: r.department || null }));
  } catch (err) {
    if (err.errno === NO_TABLE) {
      console.warn('[roles] user_roles missing — run backend/migrate-user-roles-14.js. ' +
                   'Resolving with the primary role only.');
      return [];
    }
    console.warn(`[roles] could not read extra roles for ${id}: ${err.message}`);
    return [];
  }
}

/** The same for many members at once, as a Map of id → roles. */
async function listExtraRolesFor(userIds) {
  const ids = [...new Set((userIds || []).map(Number).filter(Number.isFinite))];
  const out = new Map(ids.map(id => [id, []]));
  if (!ids.length) return out;
  try {
    const [rows] = await db.query(
      `SELECT user_id, role, department FROM user_roles
        WHERE user_id IN (${ids.map(() => '?').join(',')}) ORDER BY id ASC`,
      ids
    );
    for (const r of rows) {
      out.get(Number(r.user_id))?.push({ role: r.role, department: r.department || null });
    }
  } catch (err) {
    if (err.errno !== NO_TABLE) {
      console.warn(`[roles] bulk read failed: ${err.message}`);
    }
  }
  return out;
}

/**
 * Every role a member holds — the primary first, then the extras.
 * For display and for the role-assignment screen.
 */
async function listAllRoles(userId) {
  const id = Number.parseInt(userId, 10);
  if (!Number.isFinite(id)) return [];
  const [rows] = await db.execute(
    'SELECT role, department FROM users WHERE id = ?', [id]
  );
  if (!rows.length) return [];
  const primary = { role: rows[0].role, department: rows[0].department || null, primary: true };
  const extra = (await listExtraRoles(id)).map(r => ({ ...r, primary: false }));
  return [primary, ...extra];
}

/**
 * Give a member an additional role.
 *
 * Refuses, with a reason the caller can show:
 *   • an unknown role, or 'admin' without a valid department
 *   • a role they already hold, primary or extra
 *   • any combination canCombine() rejects — today, anything with Auditor
 *
 * @returns {Promise<{ ok: true, role, department } | { ok: false, code, reason }>}
 */
async function addRole(userId, role, department, grantedBy = null) {
  const id = Number.parseInt(userId, 10);
  if (!Number.isFinite(id)) return { ok: false, code: 'BAD_USER', reason: 'Invalid member id.' };

  if (!ROLE_LIST.includes(role)) {
    return { ok: false, code: 'BAD_ROLE', reason: `Unknown role. Allowed: ${ROLE_LIST.join(', ')}` };
  }
  const dept = role === ROLES.ADMIN ? (department || '') : '';
  if (role === ROLES.ADMIN && !DEPARTMENT_LIST.includes(dept)) {
    return {
      ok: false, code: 'DEPARTMENT_REQUIRED',
      reason: `Role 'admin' requires a department. Allowed: ${DEPARTMENT_LIST.join(', ')}`,
    };
  }

  const [urows] = await db.execute(
    'SELECT role, department FROM users WHERE id = ?', [id]
  );
  if (!urows.length) return { ok: false, code: 'NOT_FOUND', reason: 'Member not found.' };

  const held = await listAllRoles(id);
  const wantedKey = keyFor(role, dept || null);
  if (!wantedKey) {
    return { ok: false, code: 'BAD_ROLE', reason: 'That role and department do not resolve to a grant.' };
  }
  if (held.some(h => keyFor(h.role, h.department) === wantedKey)) {
    return { ok: false, code: 'ALREADY_HELD', reason: 'This member already holds that role.' };
  }

  // Checked against the WHOLE resulting set, not just the new role, so the
  // order roles were added in cannot change the answer.
  const resulting = [...held.map(h => h.role), role];
  const combo = canCombine(resulting);
  if (!combo.ok) return { ok: false, code: 'COMBINATION_REFUSED', reason: combo.reason };

  try {
    await db.execute(
      `INSERT INTO user_roles (user_id, role, department, granted_by) VALUES (?, ?, ?, ?)`,
      [id, role, dept, grantedBy ?? null]
    );
  } catch (err) {
    // 1062: another request added the same pair between the check and here.
    if (err.errno === 1062) {
      return { ok: false, code: 'ALREADY_HELD', reason: 'This member already holds that role.' };
    }
    if (err.errno === NO_TABLE) {
      return {
        ok: false, code: 'MIGRATION_PENDING',
        reason: 'Additional roles are not set up on this server yet ' +
                '(run backend/migrate-user-roles-14.js).',
      };
    }
    throw err;
  }
  return { ok: true, role, department: dept || null };
}

/**
 * Take an additional role away.
 *
 * ⚠ The PRIMARY role cannot be removed here — it lives on users.role and is
 * changed from the members screen. Silently reporting success for a primary
 * would leave the caller believing an access they still hold had been
 * withdrawn.
 */
async function removeRole(userId, role, department) {
  const id = Number.parseInt(userId, 10);
  if (!Number.isFinite(id)) return { ok: false, code: 'BAD_USER', reason: 'Invalid member id.' };

  const dept = role === ROLES.ADMIN ? (department || '') : '';

  const [urows] = await db.execute(
    'SELECT role, department FROM users WHERE id = ?', [id]
  );
  if (urows.length && keyFor(urows[0].role, urows[0].department) === keyFor(role, dept || null)) {
    return {
      ok: false, code: 'IS_PRIMARY',
      reason: 'That is the member\'s main role. Change it on the member record instead.',
    };
  }

  try {
    const [res] = await db.execute(
      'DELETE FROM user_roles WHERE user_id = ? AND role = ? AND department = ?',
      [id, role, dept]
    );
    if (!res.affectedRows) {
      return { ok: false, code: 'NOT_HELD', reason: 'This member does not hold that role.' };
    }
  } catch (err) {
    if (err.errno === NO_TABLE) {
      return { ok: false, code: 'MIGRATION_PENDING', reason: 'Additional roles are not set up on this server yet.' };
    }
    throw err;
  }
  return { ok: true };
}

module.exports = {
  listExtraRoles,
  listExtraRolesFor,
  listAllRoles,
  addRole,
  removeRole,
};