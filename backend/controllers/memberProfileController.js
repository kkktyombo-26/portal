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
// Row scope lives in config/memberReach.js — one copy, shared with
// userController and memberController. It was duplicated in all three and
// carried the same two bugs in each: no self short-circuit (an elder with no
// group_id could not read his own profile) and group_id as the only scope
// key (this parish uses jumuiya; group_id is NULL). See that file.
const { reachMember } = require('../config/memberReach');
// A MySQL DATE column refuses an ISO timestamp and fails the whole
// statement — BSS-KKKT-2026-016, same fix as userController.
const { normaliseDates, invalidDateResponse } = require('../config/dateOnly');


const {
  ROLES,
  MODULES,
  can,
  memberView,
  memberColumns,
  isSuperAdmin,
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
      // BSS-KKKT-2026-027: isSuperAdmin() asks EVERY role the caller holds.
      // `req.user.role === ROLES.SUPER_ADMIN` reads the PRIMARY role only, so it
      // refused a Katibu who holds super_admin as a second role — and those are
      // exactly the checks that guard granting power, where a wrong no is as bad
      // as a wrong yes.
      isSuperAdmin(req.user) || can(req.user, MODULES.TEHAMA, 'manage');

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

    // BSS-KKKT-2026-016. The screen posts back the ISO timestamp it was
    // served for a date it never touched, and MySQL refuses the UPDATE over
    // it — losing every other field in the same save.
    const { body: reqBody, invalid: badDates } = normaliseDates(req.body);
    if (badDates.length) return res.status(400).json(invalidDateResponse(badDates));

    if (view.canWrite) {
      for (const key of SELF_FIELDS) {
        if (key in reqBody) add(key, reqBody[key]);
      }
    } else if (SELF_FIELDS.some(k => k in reqBody)) {
      return denied(res, 'You cannot change personal details');
    }

    for (const key of ADMIN_FIELDS) {
      if (!(key in reqBody)) continue;
      if (!isAdministrative) {
        return denied(res, 'Only the parish office can change membership status');
      }
      add(key, reqBody[key]);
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

    const { body: depBody, invalid: badDepDates } = normaliseDates(req.body);
    if (badDepDates.length) return res.status(400).json(invalidDateResponse(badDepDates));

    const { full_name, date_of_birth, relationship } = depBody;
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