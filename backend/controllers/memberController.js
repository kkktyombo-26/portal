/**
 * controllers/memberController.js
 * ───────────────────────────────
 * GET/POST/PUT/DELETE /api/members
 * Ref: BSS-KKKT-2026-003 (rev 2)
 *
 * ⚠ THIS IS THE THIRD PARALLEL MEMBER MODULE — CONSIDER RETIRING IT
 * ────────────────────────────────────────────────────────────────────
 * Three endpoints now list members, each with its own column list and its
 * own idea of who may see what:
 *
 *     /api/users          userController.getUsers
 *     /api/auth/members   authController.getMembers
 *     /api/members        this file
 *
 * lib/api.js does not call /api/members at all. Nothing in the API layer
 * reaches it, and /api/users already does the same job with proper field
 * tiers and row scoping. Every rule below therefore exists in two other
 * places as well, which is exactly how the three drifted apart: this module
 * still had `role === 'pastor'` branches long after the other two were
 * converted. It has been made safe rather than left broken, but the real fix
 * is to delete it once you have confirmed no client calls it:
 *
 *     grep -rn "api/members" app/ components/ hooks/ lib/
 *
 * ⚠ WHAT updateMember DID BEFORE — LIVE DATA LOSS
 * ────────────────────────────────────────────────
 * It ran an unconditional UPDATE of six columns:
 *
 *     UPDATE users SET full_name=?, email=?, phone=?,
 *            group_id=?, is_active=?, role=? WHERE id=?
 *     [..., is_active !== undefined ? is_active : 1, newRole || 'member', id]
 *
 * The guard above it only fired when `role` or `is_active` were PRESENT in
 * the body. Omit them — as any "edit name and phone" form does — and the
 * statement still wrote `role = 'member'` and `is_active = 1`. So:
 *
 *   • an elder editing a member's name DEMOTED them to 'member';
 *   • editing the Mchungaji's record stripped him of super_admin;
 *   • editing a deceased or transferred member REACTIVATED the account.
 *
 * The route let elder and group_leader call it, and the controller applied no
 * row scope at all, so any of them could do this to any member in the parish.
 * Fields are now built dynamically: a column absent from the body is not
 * written.
 */

const db = require('../config/db');
const bcrypt = require('bcryptjs');

const {
  ROLES,
  ROLE_LIST,
  DEPARTMENT_LIST,
  MODULES,
  can,
  memberView,
  memberColumns,
} = require('../config/permissions');

const GROUP_JOIN = 'FROM users u LEFT JOIN `groups` g ON u.group_id = g.id';

const ALLOWED = {
  member_status: new Set(['hai', 'amehamia', 'amefariki']),
  role:          new Set(ROLE_LIST),
  department:    new Set(DEPARTMENT_LIST),
};

const denied = (res, message = 'Access denied') =>
  res.status(403).json({ success: false, message });

/** Append to a dynamic UPDATE only when the value was actually supplied. */
function push(fields, params, column, value, allowedSet = null) {
  if (value === undefined) return;
  if (allowedSet && !allowedSet.has(value)) return;
  fields.push(`${column} = ?`);
  params.push(value);
}

/**
 * May the caller touch this member row, honouring their row scope?
 * Mirrors reachMember in userController — see the note at the top about why
 * this logic exists in three files.
 */
async function reachMember(user, targetId, action = 'read') {
  const view = memberView(user);
  const need = { read: 'canRead', write: 'canWrite', delete: 'canDelete' }[action];
  if (!need || !view[need]) return { ok: false, view };

  if (view.scope === 'own') return { ok: user.id === targetId, view };

  if (view.scope === 'group') {
    const [rows] = await db.execute('SELECT group_id FROM users WHERE id = ?', [targetId]);
    if (rows.length === 0) return { ok: false, notFound: true, view };
    if (user.group_id == null) return { ok: false, view };
    return { ok: Number(rows[0].group_id) === Number(user.group_id), view };
  }

  return { ok: true, view };
}

// ── GET /api/members ─────────────────────────────────────────────────────────
// Was three hard-coded branches: pastor (everything), elder (everything except
// `WHERE u.role != 'pastor'`), group_leader (own group), else 403. After
// migration 003 super_admin matched none of them and got the 403, while the
// elder's exclusion filtered out a role value no row holds — so elders saw
// every record including the Mchungaji's, which is the one thing that clause
// existed to prevent.
const getMembers = async (req, res, next) => {
  try {
    const view = memberView(req.user);
    if (!view.canRead) return denied(res);

    const columns = memberColumns(req.user);
    let sql, params = [];

    if (view.scope === 'own') {
      sql = `SELECT ${columns}, g.name AS group_name ${GROUP_JOIN} WHERE u.id = ?`;
      params = [req.user.id];

    } else if (view.scope === 'group') {
      if (req.user.group_id == null) {
        return res.json({ success: true, data: [] });
      }
      sql = `SELECT ${columns}, g.name AS group_name ${GROUP_JOIN}
             WHERE u.group_id = ?
             ORDER BY u.full_name`;
      params = [req.user.group_id];

    } else {
      sql = `SELECT ${columns}, g.name AS group_name ${GROUP_JOIN}
             ORDER BY u.role, u.full_name`;
    }

    const [rows] = await db.execute(sql, params);
    res.json({ success: true, data: rows });
  } catch (err) { next(err); }
};

// ── GET /api/members/:id ─────────────────────────────────────────────────────
// ⚠ The route had no authorize() and the controller only checked two roles:
// 'member' (own record) and 'group_leader' (own group). EVERY other role fell
// through with no check — so an auditor, a treasurer or an evangelist could
// read any member's email, phone and last_login by id.
const getMember = async (req, res, next) => {
  try {
    const targetId = parseInt(req.params.id, 10);
    if (Number.isNaN(targetId))
      return res.status(400).json({ success: false, message: 'Invalid member id' });

    const { ok, notFound } = await reachMember(req.user, targetId, 'read');
    if (notFound) return res.status(404).json({ success: false, message: 'Member not found' });
    if (!ok) return denied(res);

    // Own record is always full; everyone else is capped at their field tier.
    const own = req.user.id === targetId;
    const columns = own
      ? memberColumns({ ...req.user, role: ROLES.MEMBER, department: null })
      : memberColumns(req.user);

    const [rows] = await db.execute(
      `SELECT ${columns}, g.name AS group_name, g.id AS group_id
       ${GROUP_JOIN} WHERE u.id = ?`,
      [targetId]
    );

    if (rows.length === 0)
      return res.status(404).json({ success: false, message: 'Member not found' });

    res.json({ success: true, data: rows[0] });
  } catch (err) { next(err); }
};

// ── POST /api/members ────────────────────────────────────────────────────────
// Was authorize('pastor') — i.e. nobody, post-migration. Now the registry
// grant, matching POST /api/auth/admin-create.
const createMember = async (req, res, next) => {
  try {
    if (!can(req.user, MODULES.USAJILI, 'write')) return denied(res);

    const { full_name, email, password, role, department, group_id, phone } = req.body;

    if (!full_name || !String(full_name).trim())
      return res.status(400).json({ success: false, message: 'full_name is required' });
    if (!email && !phone)
      return res.status(400).json({ success: false, message: 'An email address or phone number is required' });

    // Only a super_admin may create an account above 'member'. Without this a
    // registry admin could mint themselves a super_admin, which is the same
    // hole that was closed in authController.adminCreateUser.
    let assignedRole = ROLES.MEMBER;
    let assignedDept = null;

    if (role !== undefined && role !== null && role !== '') {
      if (!ALLOWED.role.has(role))
        return res.status(400).json({ success: false, message: `Invalid role. Allowed: ${ROLE_LIST.join(', ')}` });
      if (role !== ROLES.MEMBER && req.user.role !== ROLES.SUPER_ADMIN)
        return denied(res, 'Only a Super Admin may assign a role other than member');
      if (role === ROLES.ADMIN) {
        if (!department || !ALLOWED.department.has(department))
          return res.status(400).json({
            success: false,
            message: `Role 'admin' requires a department. Allowed: ${DEPARTMENT_LIST.join(', ')}`,
          });
        assignedDept = department;
      }
      assignedRole = role;
    }

    if (email) {
      const [existing] = await db.execute('SELECT id FROM users WHERE email = ?', [email]);
      if (existing.length > 0)
        return res.status(409).json({ success: false, message: 'Email already exists' });
    }
    if (phone) {
      const [existing] = await db.execute('SELECT id FROM users WHERE phone = ?', [phone]);
      if (existing.length > 0)
        return res.status(409).json({ success: false, message: 'Phone number already exists' });
    }

    // ⚠ The default password was the literal 'Church@2024' — one known
    // credential for every account created without an explicit password, in a
    // file committed to the repo. A random one is generated instead and
    // returned ONCE in this response so the creator can pass it on.
    const generated = !password;
    const rawPassword = password || generateTempPassword();
    const hashed = await bcrypt.hash(rawPassword, 12);

    const [result] = await db.execute(
      `INSERT INTO users (full_name, email, password, role, department, group_id, phone)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [String(full_name).trim(), email || null, hashed,
       assignedRole, assignedDept, group_id || null, phone || null]
    );

    const [rows] = await db.execute(
      `SELECT id, full_name, email, role, department, group_id, phone,
              avatar, profile_photo_url, created_at
       FROM users WHERE id = ?`,
      [result.insertId]
    );

    res.status(201).json({
      success: true,
      data: rows[0],
      temporaryPassword: generated ? rawPassword : undefined,
      message: 'Member created successfully',
    });
  } catch (err) {
    if (err.errno === 1062)
      return res.status(409).json({ success: false, message: 'That value is already in use' });
    next(err);
  }
};

function generateTempPassword(length = 10) {
  const chars = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKMNPQRSTUVWXYZ23456789!@#';
  const crypto = require('crypto');
  return Array.from({ length }, () => chars[crypto.randomInt(0, chars.length)]).join('');
}

// ── PUT /api/members/:id ─────────────────────────────────────────────────────
// See the warning at the top of this file. Fields are built dynamically now:
// a column the body does not mention is not written, so renaming a member no
// longer resets their role or reactivates their account.
const updateMember = async (req, res, next) => {
  try {
    const targetId = parseInt(req.params.id, 10);
    if (Number.isNaN(targetId))
      return res.status(400).json({ success: false, message: 'Invalid member id' });

    // Row visibility and field writability are separate questions, as in
    // userController.updateUser. An ICT admin administers ACCOUNTS — they may
    // deactivate one — while holding read-only access to the member's
    // personal details. Resolving the row at write level would have denied
    // them before they reached the only fields they are allowed to touch.
    const view            = memberView(req.user);
    const canWriteProfile = view.canWrite;
    const isAdministrative =
      req.user.role === ROLES.SUPER_ADMIN || can(req.user, MODULES.TEHAMA, 'manage');

    if (!canWriteProfile && !isAdministrative) return denied(res);

    // Row scope — absent entirely before, so any elder or group leader could
    // edit any member in the parish.
    const { ok, notFound } = await reachMember(req.user, targetId, 'read');
    if (notFound) return res.status(404).json({ success: false, message: 'Member not found' });
    if (!ok) return denied(res);

    const body = req.body;
    const fields = [], params = [];

    if (canWriteProfile) {
      push(fields, params, 'full_name', body.full_name);
      push(fields, params, 'email',     body.email);
      push(fields, params, 'phone',     body.phone);
    } else if (body.full_name !== undefined || body.email !== undefined || body.phone !== undefined) {
      return denied(res, 'You cannot change personal details');
    }

    // Administrative fields: account status and group placement.
    if (isAdministrative) {
      push(fields, params, 'is_active',     body.is_active);
      push(fields, params, 'group_id',      body.group_id);
      push(fields, params, 'member_status', body.member_status, ALLOWED.member_status);
    } else if (body.is_active !== undefined || body.group_id !== undefined) {
      return denied(res, 'You cannot change account status or group placement');
    }

    // Role and department: super_admin only, and validated.
    if (body.role !== undefined || body.department !== undefined) {
      if (req.user.role !== ROLES.SUPER_ADMIN)
        return denied(res, 'Only a Super Admin can change roles');

      if (body.role !== undefined && !ALLOWED.role.has(body.role))
        return res.status(400).json({ success: false, message: `Invalid role. Allowed: ${ROLE_LIST.join(', ')}` });

      if (body.department !== undefined && body.department !== null &&
          !ALLOWED.department.has(body.department))
        return res.status(400).json({ success: false, message: `Invalid department. Allowed: ${DEPARTMENT_LIST.join(', ')}` });

      if (body.role === ROLES.ADMIN && !body.department)
        return res.status(400).json({ success: false, message: "Role 'admin' requires a department" });

      push(fields, params, 'role', body.role, ALLOWED.role);
      if (body.department !== undefined) {
        fields.push('department = ?');
        params.push(body.department || null);
      }
    }

    if (fields.length === 0)
      return res.status(400).json({ success: false, message: 'No fields to update' });

    params.push(targetId);
    await db.execute(`UPDATE users SET ${fields.join(', ')} WHERE id = ?`, params);

    const own = req.user.id === targetId;
    const columns = own
      ? memberColumns({ ...req.user, role: ROLES.MEMBER, department: null })
      : memberColumns(req.user);

    const [rows] = await db.execute(
      `SELECT ${columns}, g.name AS group_name ${GROUP_JOIN} WHERE u.id = ?`,
      [targetId]
    );

    res.json({ success: true, data: rows[0], message: 'Member updated successfully' });
  } catch (err) {
    if (err.errno === 1062)
      return res.status(409).json({ success: false, message: 'That value is already in use' });
    next(err);
  }
};

// ── DELETE /api/members/:id ──────────────────────────────────────────────────
// Soft delete (is_active = 0), unlike userController.deleteUser which hard
// DELETEs. Another consequence of three modules owning the same table — pick
// one before this surprises somebody.
const deleteMember = async (req, res, next) => {
  try {
    if (req.user.role !== ROLES.SUPER_ADMIN) return denied(res);

    const targetId = parseInt(req.params.id, 10);
    if (Number.isNaN(targetId))
      return res.status(400).json({ success: false, message: 'Invalid member id' });

    if (targetId === req.user.id)
      return res.status(400).json({ success: false, message: 'Cannot delete your own account' });

    const [result] = await db.execute('UPDATE users SET is_active = 0 WHERE id = ?', [targetId]);
    if (result.affectedRows === 0)
      return res.status(404).json({ success: false, message: 'Member not found' });

    res.json({ success: true, message: 'Member deactivated successfully' });
  } catch (err) { next(err); }
};

module.exports = { getMembers, getMember, createMember, updateMember, deleteMember };