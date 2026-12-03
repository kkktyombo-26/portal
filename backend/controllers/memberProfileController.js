/**
 * controllers/memberProfileController.js
 * ──────────────────────────────────────
 * /api/members/:id/profile and /api/members/:id/dependants
 * Ref: BSS-KKKT-2026-003 (rev 2)
 *
 * ⚠ WHAT REV 1 DID: NOTHING. NOT ONE CHECK.
 * ─────────────────────────────────────────
 * None of the five handlers read `req.user`. Every one took req.params.id
 * straight from the URL. The routes carried no authorize() either, so for any
 * authenticated user:
 *
 *   GET  /members/:id/profile            → read ANY member's full record:
 *                                          marital status, spouse name AND
 *                                          phone, cohabiting partner, SLP,
 *                                          education, neighbour contacts.
 *   PUT  /members/:id/profile            → WRITE any member's record. And
 *                                          `member_status` was in the allowed
 *                                          list, so one member could mark
 *                                          another 'amefariki' — deceased.
 *   GET  /members/:id/dependants         → read anyone's dependants.
 *   POST /members/:id/dependants         → add dependants to anyone.
 *   DEL  /members/:id/dependants/:depId  → delete anyone's dependants.
 *
 * A coarse route gate does not fix this on its own: a plain member holds
 * member WRITE (for their own record), so they pass requireMemberAccess
 * and then the controller has to be the thing that checks whose record it
 * is. That is what reachMember does below.
 *
 * ⚠ The dependant handlers duplicate /api/users/:id/dependants, which is
 * already scoped. See the note at the top of memberController.js about the
 * three parallel member modules; these are a second copy of a fourth thing.
 */

const pool = require('../config/db');

const {
  ROLES,
  MODULES,
  can,
  memberView,
  memberColumns,
} = require('../config/permissions');

// Profile fields a member may set on their OWN record. member_status is
// deliberately NOT here — see ADMIN_FIELDS.
const SELF_FIELDS = [
  'gender', 'date_of_birth', 'place_of_birth',
  'marital_status', 'marriage_type', 'marriage_date', 'marriage_place',
  'spouse_name', 'spouse_phone', 'cohabiting_partner_name',
  'occupation', 'workplace', 'education', 'profession', 'willing_to_volunteer',
  'jumuiya', 'block_no', 'area_name', 'slp',
  'neighbour_member_name', 'neighbour_member_phone',
  'elder_name', 'elder_phone', 'previous_church',
];

// Administrative: whether someone is alive, transferred or deceased is a
// registry decision, not a self-service field.
const ADMIN_FIELDS = ['member_status'];

/**
 * ENUM whitelists, mirroring the columns after migration 002.
 *
 * ⚠ Rev 1 validated nothing. In MySQL's non-strict mode an unrecognised ENUM
 * value is coerced to the empty string — which is precisely the damage
 * migration 002 was written to clean up ("rows whose marital_status was
 * blanked by a rejected write"). Unvalidated writes here were a live source
 * of the same corruption.
 */
const ALLOWED = {
  gender:         new Set(['Male', 'Female']),
  member_status:  new Set(['hai', 'amehamia', 'amefariki']),
  marital_status: new Set([
    'Ameoa', 'Hajaoa', 'Ameolewa', 'Hajaolewa',
    'Mjane', 'Mgane', 'Talikiwa', 'Tengana',
    'Anaishi na mtu',
  ]),
  marriage_type:  new Set(['Kikristo', 'Siya Kikristo']),
};

// TINYINT(1) columns the form sends as Ndio / Hapana. Rev 1 passed the raw
// value through, so a JSON string 'false' landed in the column as 1.
const BOOLEAN_FIELDS = new Set(['willing_to_volunteer']);

const denied = (res, message = 'Access denied') =>
  res.status(403).json({ success: false, message });

/** Resolve whether the caller may touch this member row, honouring scope. */
async function reachMember(user, targetId, action = 'read') {
  const view = memberView(user);
  const need = { read: 'canRead', write: 'canWrite', delete: 'canDelete' }[action];
  if (!need || !view[need]) return { ok: false, view };

  if (view.scope === 'own') return { ok: user.id === targetId, view };

  if (view.scope === 'group') {
    const [rows] = await pool.query('SELECT group_id FROM users WHERE id = ?', [targetId]);
    if (rows.length === 0) return { ok: false, notFound: true, view };
    if (user.group_id == null) return { ok: false, view };
    return { ok: Number(rows[0].group_id) === Number(user.group_id), view };
  }

  return { ok: true, view };
}

function parseId(value) {
  const n = parseInt(value, 10);
  return Number.isNaN(n) ? null : n;
}

// ── GET /members/:id/profile ──────────────────────────────────
exports.getProfile = async (req, res, next) => {
  try {
    const targetId = parseId(req.params.id);
    if (targetId === null)
      return res.status(400).json({ success: false, message: 'Invalid member id' });

    const { ok, notFound } = await reachMember(req.user, targetId, 'read');
    if (notFound) return res.status(404).json({ success: false, message: 'Member not found' });
    if (!ok) return denied(res);

    // Columns follow the caller's field tier. Rev 1 returned the same wide
    // list to everyone, so this endpoint bypassed the tiers that
    // userController and authController enforce — including `slp`, which the
    // BSS-KKKT-2026-001 review removed from the member read path.
    const own = req.user.id === targetId;
    const columns = own
      ? memberColumns({ ...req.user, role: ROLES.MEMBER, department: null })
      : memberColumns(req.user);

    const [rows] = await pool.query(
      `SELECT ${columns}, u.created_at, u.updated_at
       FROM users u WHERE u.id = ?`,
      [targetId]
    );
    if (!rows.length)
      return res.status(404).json({ success: false, message: 'Member not found' });

    res.json({ success: true, data: rows[0] });
  } catch (err) { next(err); }
};

// ── PUT /members/:id/profile ──────────────────────────────────
exports.updateProfile = async (req, res, next) => {
  try {
    const targetId = parseId(req.params.id);
    if (targetId === null)
      return res.status(400).json({ success: false, message: 'Invalid member id' });

    const view = memberView(req.user);
    const isAdministrative =
      req.user.role === ROLES.SUPER_ADMIN || can(req.user, MODULES.TEHAMA, 'manage');

    if (!view.canWrite && !isAdministrative) return denied(res);

    const { ok, notFound } = await reachMember(req.user, targetId, 'read');
    if (notFound) return res.status(404).json({ success: false, message: 'Member not found' });
    if (!ok) return denied(res);

    const fields = [];
    const params = [];
    const rejected = [];

    const add = (key, value) => {
      if (ALLOWED[key] && !ALLOWED[key].has(value)) {
        // Say so rather than writing a value MySQL will blank.
        rejected.push(key);
        return;
      }

      let out = value;
      if (BOOLEAN_FIELDS.has(key) && value !== null) {
        if (value === true  || value === 1 || value === '1' || value === 'true')  out = 1;
        else if (value === false || value === 0 || value === '0' || value === 'false') out = 0;
        else { rejected.push(key); return; }
      }

      fields.push(`\`${key}\` = ?`);
      params.push(out === '' ? null : out);
    };

    if (view.canWrite) {
      for (const key of SELF_FIELDS) {
        if (key in req.body) add(key, req.body[key]);
      }
    } else if (SELF_FIELDS.some(k => k in req.body)) {
      return denied(res, 'You cannot change personal details');
    }

    for (const key of ADMIN_FIELDS) {
      if (!(key in req.body)) continue;
      if (!isAdministrative) {
        return denied(res, 'Only the parish office can change membership status');
      }
      add(key, req.body[key]);
    }

    if (rejected.length) {
      return res.status(400).json({
        success: false,
        message: `Invalid value for: ${rejected.join(', ')}`,
        fields: rejected,
      });
    }

    if (!fields.length)
      return res.status(400).json({ success: false, message: 'No valid fields provided' });

    params.push(targetId);
    const [result] = await pool.query(
      `UPDATE users SET ${fields.join(', ')} WHERE id = ?`,
      params
    );
    if (!result.affectedRows)
      return res.status(404).json({ success: false, message: 'Member not found' });

    res.json({ success: true, message: 'Profile updated successfully', updated: fields.length });
  } catch (err) { next(err); }
};

// ── GET /members/:id/dependants ───────────────────────────────
exports.getDependants = async (req, res, next) => {
  try {
    const targetId = parseId(req.params.id);
    if (targetId === null)
      return res.status(400).json({ success: false, message: 'Invalid member id' });

    const { ok, notFound } = await reachMember(req.user, targetId, 'read');
    if (notFound) return res.status(404).json({ success: false, message: 'Member not found' });
    if (!ok) return denied(res);

    const [rows] = await pool.query(
      `SELECT id, member_id, full_name, relationship, date_of_birth, created_at
         FROM member_dependants
        WHERE member_id = ?
        ORDER BY date_of_birth IS NULL, date_of_birth ASC, id ASC`,
      [targetId]
    );
    res.json({ success: true, data: rows });
  } catch (err) { next(err); }
};

// ── POST /members/:id/dependants ──────────────────────────────
exports.addDependant = async (req, res, next) => {
  try {
    const targetId = parseId(req.params.id);
    if (targetId === null)
      return res.status(400).json({ success: false, message: 'Invalid member id' });

    const { ok, notFound } = await reachMember(req.user, targetId, 'write');
    if (notFound) return res.status(404).json({ success: false, message: 'Member not found' });
    if (!ok) return denied(res);

    const { full_name, date_of_birth, relationship } = req.body;
    if (!full_name || !String(full_name).trim())
      return res.status(400).json({ success: false, message: 'full_name is required' });

    // Confirm the parent row exists, so a bad id is a 404 rather than a
    // foreign-key error surfacing as a 500.
    const [member] = await pool.query('SELECT id FROM users WHERE id = ?', [targetId]);
    if (!member.length)
      return res.status(404).json({ success: false, message: 'Member not found' });

    const [result] = await pool.query(
      `INSERT INTO member_dependants (member_id, full_name, date_of_birth, relationship)
       VALUES (?, ?, ?, ?)`,
      [targetId, String(full_name).trim(), date_of_birth || null, relationship || null]
    );

    const [rows] = await pool.query(
      `SELECT id, member_id, full_name, relationship, date_of_birth, created_at
         FROM member_dependants WHERE id = ?`,
      [result.insertId]
    );

    res.status(201).json({ success: true, data: rows[0], message: 'Dependant added' });
  } catch (err) { next(err); }
};

// ── DELETE /members/:id/dependants/:depId ─────────────────────
exports.removeDependant = async (req, res, next) => {
  try {
    const targetId = parseId(req.params.id);
    const depId    = parseId(req.params.depId);
    if (targetId === null || depId === null)
      return res.status(400).json({ success: false, message: 'Invalid id' });

    const { ok, notFound } = await reachMember(req.user, targetId, 'write');
    if (notFound) return res.status(404).json({ success: false, message: 'Member not found' });
    if (!ok) return denied(res);

    const [result] = await pool.query(
      'DELETE FROM member_dependants WHERE id = ? AND member_id = ?',
      [depId, targetId]
    );
    if (!result.affectedRows)
      return res.status(404).json({ success: false, message: 'Dependant not found' });

    res.json({ success: true, message: 'Dependant removed' });
  } catch (err) { next(err); }
};