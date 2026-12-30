/**
 * controllers/userController.js
 * ─────────────────────────────
 * Ref: BSS-KKKT-2026-003
 *
 * What changed in 003
 * ───────────────────
 * • Column sets are no longer two hard-coded strings. config/permissions.js
 *   returns the column list for the caller's field tier, with ahadi_number
 *   stripped for roles that may not see it (group_leader).
 * • Row scoping is applied for every group-scoped role, not just
 *   group_leader. Elders were previously unscoped on GET /users/:id and
 *   received the full pastor column set for any member in the parish.
 * • Dependant reads and writes now verify ownership. getDependants and
 *   addDependant took the member id straight from the URL, so any
 *   logged-in member could read or write another member's dependants.
 * • marital_status accepts 'Anaishi na mtu' (added by migration 002).
 *   push() was silently dropping it, so the cohabiting branch saved
 *   nothing and reported success.
 * • The sacrament and membership fields from migration 002 are now in the
 *   update whitelist: is_baptized, is_confirmed, member_since,
 *   baptism_date, confirmation_date, takes_communion, ahadi_number.
 * • role and department are validated against the real role list, and
 *   only a super_admin may change them. Previously any pastor could write
 *   an arbitrary string into role, locking that user out of every check.
 *
 * What changed in 007
 * ───────────────────
 * • ahadi_number is writable by its holder as well as by the grant. Every
 *   admin department now holds ahadi_number:write (the parish role spec
 *   lists namba ya ahadi under Admin's Personal Details), and a member may
 *   write their own. Before this, the profile screen's Namba ya Ahadi box
 *   accepted input from a member, posted it, and the server dropped it:
 *   HTTP 200, no change, no message, and the essentials counter stuck at
 *   5/6 for every one of the 982 numbered members.
 * • A self-caller cannot CLEAR the number — a blank from them is ignored
 *   rather than written as NULL. Un-issuing stays with the grant holders.
 *
 * What changed in 016
 * ───────────────────
 * • Dates are normalised to YYYY-MM-DD before the UPDATE is built. The
 *   profile screen posts back the ISO timestamp it was served
 *   ('1991-12-10T00:00:00.000Z'), MySQL refuses a DATE column outright, and
 *   the WHOLE statement failed — so a member editing their phone number lost
 *   that edit too, with a 500 naming a field they never touched. Anyone with
 *   a date on file could not save their profile at all.
 */

const db = require('../config/db');
// Row scope lives in config/memberReach.js — one copy, shared with
// userController and memberController. It was duplicated in all three and
// carried the same two bugs in each: no self short-circuit (an elder with no
// group_id could not read his own profile) and group_id as the only scope
// key (this parish uses jumuiya; group_id is NULL). See that file.
const { reachMember } = require('../config/memberReach');
// A pledge number is what subscribes a member to the church-wide campaigns.
// One copy of that rule, shared with authController and pledgeController.
const { enrolMember } = require('../services/pledgeEnrolment');

const { listExtraRolesFor, removeRole } = require('../services/userRoles');
const { placeStudent, linkWaitingStudents } = require('../services/studentPledge');

const bcrypt = require('bcryptjs');

const {
  ROLES,
  ROLE_LIST,
  DEPARTMENT_LIST,
  MODULES,
  can,
  memberView,
  memberColumns,
  isSuperAdmin,
  isReadOnly,
  keyFor,
  canCombine,
  serializeGrant,
  allKeys,
} = require('../config/permissions');
const ahadi = require('../config/ahadiNumber');
// A MySQL DATE column refuses an ISO timestamp outright and takes the whole
// statement down with it. The profile screen posts back whatever it was
// given, and what it was given was an ISO timestamp. See config/dateOnly.js.
const { normaliseDates, invalidDateResponse } = require('../config/dateOnly');

// ─── Helpers ────────────────────────────────────────────────────────────────

const GROUP_JOIN = 'FROM users u LEFT JOIN `groups` g ON u.group_id = g.id';

/**
 * Allowed values for ENUM fields — validated server-side to prevent bad data.
 * marital_status mirrors the ENUM as it stands after migration 002.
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
  role:           new Set(ROLE_LIST),
  department:     new Set(DEPARTMENT_LIST),
};

// TINYINT(1) columns the profile screen sends as Ndio / Hapana.
const BOOLEAN_FIELDS = new Set([
  'is_baptized', 'is_confirmed', 'takes_communion', 'willing_to_volunteer',
]);

/**
 * Append a field/value pair to a dynamic UPDATE builder only when the value
 * is present and (for ENUMs) is a valid option.
 *
 * Booleans are normalised rather than dropped: the screen may send true,
 * 'true', 1 or '1', and a raw 'true' string lands in TINYINT(1) as 0.
 */
function push(fields, params, column, value, allowedSet = null) {
  if (value === undefined) return;

  if (allowedSet && !allowedSet.has(value)) return;

  let out = value;
  if (BOOLEAN_FIELDS.has(column) && value !== null) {
    if (value === true  || value === 1 || value === '1' || value === 'true')  out = 1;
    else if (value === false || value === 0 || value === '0' || value === 'false') out = 0;
    else return;
  }

  fields.push(`${column} = ?`);
  params.push(out);
}


const denied = (res) =>
  res.status(403).json({ success: false, message: 'Access denied.' });

// ─── Users ──────────────────────────────────────────────────────────────────

exports.getUsers = async (req, res, next) => {
  try {
    const view = memberView(req.user);
    if (!view.canRead) return denied(res);

    const columns = memberColumns(req.user);
    let sql, params = [];

    if (view.scope === 'own') {
      sql = `SELECT ${columns}, g.name AS group_name ${GROUP_JOIN} WHERE u.id = ?`;
      params = [req.user.id];

    } else if (view.scope === 'group') {
  // The token carries groupId but not jumuiya, and this parish keeps
  // users.group_id NULL and organises by jumuiya. Same rule as reachMember().
  const [[me]] = await db.execute(
    'SELECT group_id, jumuiya FROM users WHERE id = ?', [req.user.id]
  );
  const myGroup   = me?.group_id ?? req.user.groupId ?? null;
  const myJumuiya = String(me?.jumuiya ?? '').trim().toLowerCase();

  // Always include the caller's own row, as reachMember() does.
  const clauses = ['u.id = ?'];
  params = [req.user.id];
  if (myGroup != null) { clauses.push('u.group_id = ?');            params.push(myGroup); }
  if (myJumuiya)       { clauses.push('LOWER(TRIM(u.jumuiya)) = ?'); params.push(myJumuiya); }

  sql = `SELECT ${columns}, g.name AS group_name ${GROUP_JOIN}
         WHERE ${clauses.join(' OR ')}
         ORDER BY u.created_at DESC`;
} else {
      sql = `SELECT ${columns}, g.name AS group_name ${GROUP_JOIN}
             ORDER BY u.created_at DESC`;
    }

    const [rows] = await db.execute(sql, params);
    res.json({ success: true, data: rows });
  } catch (err) { next(err); }
};


exports.getUser = async (req, res, next) => {
  try {
    const targetId = parseInt(req.params.id, 10);
    if (Number.isNaN(targetId))
      return res.status(400).json({ success: false, message: 'Invalid user id.' });

    const { ok, notFound } = await reachMember(req.user, targetId, 'read');
    if (notFound)
      return res.status(404).json({ success: false, message: 'User not found.' });
    if (!ok) return denied(res);

    // A member viewing their own record sees everything; everyone else is
    // capped at their field tier. This is the leak that let elders read the
    // full profile of any member in the parish.
    const own = req.user.id === targetId;
    const columns = own
      ? memberColumns({ ...req.user, role: ROLES.MEMBER, department: null })
      : memberColumns(req.user);

    const [rows] = await db.execute(
      `SELECT ${columns}, g.name AS group_name, g.type AS group_type
       ${GROUP_JOIN} WHERE u.id = ?`,
      [targetId]
    );

    if (rows.length === 0)
      return res.status(404).json({ success: false, message: 'User not found.' });

    res.json({ success: true, data: rows[0] });
  } catch (err) { next(err); }
};



// Keys that belong to the "profile" group. Used only to decide whether to
// answer 403 instead of silently ignoring a write the caller may not make.
const PROFILE_KEYS = [
  'full_name', 'phone', 'email', 'gender', 'date_of_birth', 'place_of_birth',
  'marital_status', 'marriage_type', 'marriage_date', 'marriage_place',
  'spouse_name', 'spouse_phone', 'cohabiting_partner_name',
  'occupation', 'workplace', 'education', 'profession', 'willing_to_volunteer',
  'jumuiya', 'block_no', 'area_name',
  'neighbour_member_name', 'neighbour_member_phone',
  'elder_name', 'elder_phone', 'previous_church',
  'profile_photo_url', 'cv_url',
  'is_baptized', 'baptism_date', 'is_confirmed', 'confirmation_date',
  'takes_communion', 'member_since',
];



// When an adult gives up a number, their students go back to waiting for it.
async function parkStudentsOf(holderId, number) {
  await db.execute(
    `UPDATE users SET claimed_ahadi = ?, pledge_holder_id = NULL
      WHERE pledge_holder_id = ?`,
    [number, holderId]
  );
}

exports.updateUser = async (req, res, next) => {
  try {
    const targetId = parseInt(req.params.id, 10);
    if (Number.isNaN(targetId)) {
      console.log(`[updateUser] ${req.user.id} tried to update invalid user id: ${req.params.id}`);
      return res.status(400).json({ success: false, message: 'Invalid user id.' });
    }
    const view   = memberView(req.user);
    const isSelf = Number(req.user.id) === targetId;

    // Anyone may edit their own record, except a read-only account.
    const canWriteProfile = view.canWrite || (isSelf && !isReadOnly(req.user));

    // holdsAhadi may issue, correct or un-issue. A self-caller may fill in or
    // correct their own number, never clear it.
    const holdsAhadi    = can(req.user, MODULES.AHADI_NUMBER, 'write');
    const canWriteAhadi = holdsAhadi || isSelf;

    if (!canWriteProfile && !canWriteAhadi) {
      console.log(`[updateUser] ${req.user.id} tried to update ${targetId} but is not allowed`);
      return denied(res);
    }

    const { ok, notFound } = await reachMember(req.user, targetId, 'read');
    if (notFound) {
      console.log(`[updateUser] ${req.user.id} tried to update ${targetId} but it was not found`);
      return res.status(404).json({ success: false, message: 'User not found.' });
    }
    if (!ok) {
      console.log(`[updateUser] ${req.user.id} may not reach ${targetId}`);
      return denied(res);
    }

    const { body, invalid: badDates } = normaliseDates(req.body);
    if (badDates.length) {
      console.log(`[updateUser] ${req.user.id} tried to write invalid dates on ${targetId}:`, badDates);
      return res.status(400).json(invalidDateResponse(badDates));
    }

    if (!canWriteProfile && PROFILE_KEYS.some(k => body[k] !== undefined)) {
      console.log(`[updateUser] ${req.user.id} tried to write profile fields on ${targetId} without permission`);
      return res.status(403).json({
        success: false,
        message: 'You cannot change personal details on this record.',
      });
    }

    // ── Where the target stands now ────────────────────────────────────────
    const [[current]] = await db.execute(
      'SELECT is_student, ahadi_number FROM users WHERE id = ?', [targetId]
    );
    const wasStudent = Number(current?.is_student) === 1;
    const owned      = current?.ahadi_number || null;

    let flag = null;   // 1, 0, or null when the request does not say
    if (canWriteProfile && body.is_student !== undefined) {
      if ([true, 1, '1', 'true'].includes(body.is_student))        flag = 1;
      else if ([false, 0, '0', 'false'].includes(body.is_student)) flag = 0;
    }
    const isStudent     = flag === null ? wasStudent : flag === 1;
    const becameStudent = isStudent && !wasStudent;

    const fields = [], params = [];
    let issuedAhadi    = null;   // an adult received or corrected a number
    let releasedNumber = null;   // an adult row gave its number up

    if (canWriteProfile) {
      push(fields, params, 'full_name', body.full_name);
      push(fields, params, 'phone',     body.phone);
      push(fields, params, 'email',     body.email);

      push(fields, params, 'gender',         body.gender,         ALLOWED.gender);
      push(fields, params, 'date_of_birth',  body.date_of_birth);
      push(fields, params, 'place_of_birth', body.place_of_birth);

      push(fields, params, 'marital_status',          body.marital_status, ALLOWED.marital_status);
      push(fields, params, 'marriage_type',           body.marriage_type,  ALLOWED.marriage_type);
      push(fields, params, 'marriage_date',           body.marriage_date);
      push(fields, params, 'marriage_place',          body.marriage_place);
      push(fields, params, 'spouse_name',             body.spouse_name);
      push(fields, params, 'spouse_phone',            body.spouse_phone);
      push(fields, params, 'cohabiting_partner_name', body.cohabiting_partner_name);

      push(fields, params, 'occupation',           body.occupation);
      push(fields, params, 'workplace',            body.workplace);
      push(fields, params, 'education',            body.education);
      push(fields, params, 'profession',           body.profession);
      push(fields, params, 'willing_to_volunteer', body.willing_to_volunteer);

      push(fields, params, 'jumuiya',                body.jumuiya);
      push(fields, params, 'block_no',               body.block_no);
      push(fields, params, 'area_name',              body.area_name);
      push(fields, params, 'neighbour_member_name',  body.neighbour_member_name);
      push(fields, params, 'neighbour_member_phone', body.neighbour_member_phone);
      push(fields, params, 'elder_name',             body.elder_name);
      push(fields, params, 'elder_phone',            body.elder_phone);
      push(fields, params, 'previous_church',        body.previous_church);
      push(fields, params, 'profile_photo_url',      body.profile_photo_url);
      push(fields, params, 'cv_url',                 body.cv_url);

      // ── Student ──
      if (flag !== null) push(fields, params, 'is_student', flag);
      push(fields, params, 'school_name',   body.school_name);
      push(fields, params, 'student_until',
        body.student_until === '' ? null : body.student_until);

      // ── Sacraments ──
      push(fields, params, 'is_baptized',       body.is_baptized);
      push(fields, params, 'baptism_date',      body.baptism_date);
      push(fields, params, 'is_confirmed',      body.is_confirmed);
      push(fields, params, 'confirmation_date', body.confirmation_date);
      push(fields, params, 'takes_communion',   body.takes_communion);
      push(fields, params, 'member_since',      body.member_since);
    }

    // ── Pledge number ──────────────────────────────────────────────────────
    const posted = body.ahadi_number !== undefined;
    const raw    = String(body.ahadi_number ?? '').trim();
    let canon = null;

    if (canWriteAhadi && raw !== '') {
      canon = ahadi.canonical(raw);
      if (!canon) {
        console.log(`[updateUser] ${req.user.id} tried to set invalid pledge number: ${raw}`);
        return res.status(400).json({
          success: false, code: 'AHADI_INVALID', message: ahadi.INVALID_MESSAGE,
        });
      }
    }

    if (isStudent) {
      // A student never owns a number. Taking one OFF a record needs the
      // grant, so ticking "student" on your own profile cannot remove it.
      const number = canon || (holdsAhadi ? owned : null);

      if (canWriteAhadi && number && (!owned || holdsAhadi)) {
        // If it is this row's own number, nobody else can hold it yet.
        const { holderId, claimed } = number === owned
          ? { holderId: null, claimed: number }
          : await placeStudent(number);
        push(fields, params, 'ahadi_number',     null);
        push(fields, params, 'pledge_holder_id', holderId);
        push(fields, params, 'claimed_ahadi',    claimed);
        releasedNumber = owned;
      }
      // A blank from a student's form means nothing: they have no number.
    } else {
      if (wasStudent) {
        push(fields, params, 'pledge_holder_id', null);
        push(fields, params, 'claimed_ahadi',    null);
      }
      if (canon) {
        push(fields, params, 'ahadi_number', canon);
        issuedAhadi = canon;
      } else if (canWriteAhadi && posted && raw === '' && holdsAhadi) {
        push(fields, params, 'ahadi_number', null);
        releasedNumber = owned;
      }
    }

    // ── Membership status — administrative, never self-service ─────────────
    if (can(req.user, MODULES.TEHAMA, 'manage') || isSuperAdmin(req.user)) {
      push(fields, params, 'is_active',     body.is_active);
      push(fields, params, 'member_status', body.member_status, ALLOWED.member_status);
      push(fields, params, 'group_id',      body.group_id);
    }

    // ── Role and department — super_admin only ─────────────────────────────
    if (isSuperAdmin(req.user)) {
      if (body.role !== undefined && !ALLOWED.role.has(body.role)) {
        console.log(`[updateUser] super_admin ${req.user.id} tried to set invalid role: ${body.role}`);
        return res.status(400).json({
          success: false,
          message: `Invalid role. Allowed: ${ROLE_LIST.join(', ')}`,
        });
      }
      if (body.department !== undefined &&
          body.department !== null &&
          !ALLOWED.department.has(body.department)) {
        console.error(`[updateUser] ${req.user.id} tried to set invalid department: ${body.department}`);
        return res.status(400).json({
          success: false,
          message: `Invalid department. Allowed: ${DEPARTMENT_LIST.join(', ')}`,
        });
      }
      const nextRole = body.role !== undefined ? body.role : null;
      if (nextRole === ROLES.ADMIN && !body.department) {
        console.log(`[updateUser] super_admin ${req.user.id} tried to set admin role without department`);
        return res.status(400).json({
          success: false,
          message: "Role 'admin' requires a department.",
        });
      }

      if (body.role !== undefined) {
        const extraByUser = await listExtraRolesFor([targetId]);
        const extra = extraByUser.get(Number(targetId)) || [];
        const combo = canCombine([
          keyFor(body.role, body.department),
          ...extra.map(r => keyFor(r.role, r.department)),
        ]);
        if (!combo.ok)
          return res.status(400).json({ success: false, message: combo.reason });
      }

      push(fields, params, 'role', body.role, ALLOWED.role);
      if (body.department !== undefined) {
        fields.push('department = ?');
        params.push(body.department || null);
      }
    }

    if (fields.length === 0) {
      console.log(`[updateUser] ${req.user.id} tried to update ${targetId} with no writable fields`);
      return res.status(400).json({ success: false, message: 'No fields to update.' });
    }
    params.push(targetId);
    await db.execute(`UPDATE users SET ${fields.join(', ')} WHERE id = ?`, params);

    // ── After the save. None of this may fail the request. ─────────────────
    try {
      if (releasedNumber) await parkStudentsOf(targetId, releasedNumber);
      if (issuedAhadi)    await linkWaitingStudents(targetId, issuedAhadi);
    } catch (linkErr) {
      console.error(`[students] linking for ${targetId} failed:`, linkErr.message);
    }

    if (issuedAhadi || becameStudent) {
      const added = await enrolMember(targetId, req.user.id);
      if (added) {
        console.log(`[enrolment] member ${targetId} joined ${added} church-wide campaign(s)`);
      }
    }

    // Echo back at the caller's own field tier.
    const columns = isSelf
      ? memberColumns({ ...req.user, role: ROLES.MEMBER, department: null })
      : memberColumns(req.user);

    const [rows] = await db.execute(
      `SELECT ${columns}, g.name AS group_name ${GROUP_JOIN} WHERE u.id = ?`,
      [targetId]
    );

    res.json({ success: true, data: rows[0], message: 'User updated.' });
  } catch (err) {
    console.error(`[updateUser] ${req.user.id} -> ${req.params.id} failed:`, err);
    if (err.errno === 1062) {
      return res.status(409).json({
        success: false,
        message: 'That phone, email or pledge number is already in use.',
      });
    }
    next(err);
  }
};




exports.deleteUser = async (req, res, next) => {
  try {
    if (!isSuperAdmin(req.user)) return denied(res);

    const targetId = parseInt(req.params.id, 10);
    if (Number.isNaN(targetId))
      return res.status(400).json({ success: false, message: 'Invalid user id.' });

    // Deleting yourself leaves the parish with one fewer Super Admin and
    // possibly none at all.
    if (targetId === req.user.id)
      return res.status(400).json({
        success: false,
        message: 'You cannot delete your own account.',
      });

    const [result] = await db.execute('DELETE FROM users WHERE id = ?', [targetId]);
    if (result.affectedRows === 0)
      return res.status(404).json({ success: false, message: 'User not found.' });

    res.json({ success: true, message: 'Member removed.' });
  } catch (err) { next(err); }
};

// ─── GET /api/users/stats ────────────────────────────────────────────────────
// Counts only, no personal data, so this is open to any role that may read
// member records at all. Finance and project tiles are added only for roles
// that may read those modules — the dashboard shapes itself to the caller
// rather than the client hiding tiles it was still sent.

exports.getStats = async (req, res, next) => {
  try {
    const view = memberView(req.user);
    const seesProjects = can(req.user, MODULES.MIRADI, 'read');
    const seesContracts = can(req.user, MODULES.MIKATABA, 'read');

    if (!view.canRead && !seesProjects && !seesContracts) return denied(res);

    // Members see their own record, not parish-wide counts.
    if (view.scope === 'own') return denied(res);

    const groupScoped = view.scope === 'group' && req.user.groupId != null;
    const scopeParams = groupScoped ? [req.user.groupId] : [];

    const countUsers = (extra = '', params = []) => {
      const clauses = [groupScoped ? 'u.group_id = ?' : null, extra || null]
        .filter(Boolean);
      const sql = `SELECT COUNT(*) AS count FROM users u${
        clauses.length ? ' WHERE ' + clauses.join(' AND ') : ''
      }`;
      return db.execute(sql, [...scopeParams, ...params]);
    };

    const queries = [
      countUsers(),
      countUsers('u.is_active = 1'),
      db.execute('SELECT COUNT(*) AS count FROM `groups`'),
      db.execute(
        'SELECT COUNT(*) AS count FROM announcements WHERE created_at >= DATE_SUB(NOW(), INTERVAL 30 DAY)'
      ),
      countUsers("u.member_status = 'amehamia'"),
      countUsers("u.member_status = 'amefariki'"),

      // ── gender (active members only) ──
      countUsers("u.is_active = 1 AND u.gender = 'Male'"),
      countUsers("u.is_active = 1 AND u.gender = 'Female'"),

      // ── age groups (active, date_of_birth present) ──
      countUsers(
        "u.is_active = 1 AND u.date_of_birth IS NOT NULL AND TIMESTAMPDIFF(YEAR, u.date_of_birth, CURDATE()) BETWEEN 15 AND 35"
      ),
      countUsers(
        "u.is_active = 1 AND u.date_of_birth IS NOT NULL AND TIMESTAMPDIFF(YEAR, u.date_of_birth, CURDATE()) < 15"
      ),
      countUsers(
        "u.is_active = 1 AND u.date_of_birth IS NOT NULL AND TIMESTAMPDIFF(YEAR, u.date_of_birth, CURDATE()) > 60"
      ),

      // ── sacraments answered (migration 002) ──
      countUsers('u.is_baptized IS NOT NULL'),
      countUsers('u.is_confirmed IS NOT NULL'),
    ];

    // Tables may not exist yet — a missing module must not 500 the dashboard.
    const zero = [[{ count: 0 }]];
    queries.push(
      seesContracts
        ? db.execute("SELECT COUNT(*) AS count FROM project_contracts WHERE status = 'active'").catch(() => zero)
        : Promise.resolve(zero)
    );
    queries.push(
      seesProjects
        ? db.execute("SELECT COUNT(*) AS count FROM projects WHERE status = 'active'").catch(() => zero)
        : Promise.resolve(zero)
    );

    const [
      [totalRow], [activeRow], [groupsRow], [annRow],
      [transferredRow], [deceasedRow],
      [menRow], [womenRow],
      [youthRow], [childrenRow], [eldersRow],
      [baptizedRow], [confirmedRow],
      [contractsRow], [projectsRow],
    ] = await Promise.all(queries);

    const data = {
      scope: groupScoped ? 'group' : 'parish',

      totalMembers:        totalRow[0].count,
      activeMembers:       activeRow[0].count,
      totalGroups:         groupsRow[0].count,
      recentAnnouncements: annRow[0].count,
      transferredMembers:  transferredRow[0].count,
      deceasedMembers:     deceasedRow[0].count,

      men:   menRow[0].count,
      women: womenRow[0].count,

      youth:    youthRow[0].count,
      children: childrenRow[0].count,
      elders:   eldersRow[0].count,

      baptismAnswered:      baptizedRow[0].count,
      confirmationAnswered: confirmedRow[0].count,
    };

    if (seesContracts) data.activeContracts = contractsRow[0].count;
    if (seesProjects)  data.activeProjects  = projectsRow[0].count;

    res.json({ success: true, data });
  } catch (err) { next(err); }
};

// ─── Dependants (Feature 5) ──────────────────────────────────────────────────
// Every handler here resolves the parent member through reachMember first.
// getDependants and addDependant previously used req.params.id unchecked,
// so any logged-in member could read or write another member's dependants.

exports.getDependants = async (req, res, next) => {
  try {
    const memberId = parseInt(req.params.id, 10);
    if (Number.isNaN(memberId))
      return res.status(400).json({ success: false, message: 'Invalid member id.' });

    const { ok, notFound } = await reachMember(req.user, memberId, 'read');
    if (notFound)
      return res.status(404).json({ success: false, message: 'Member not found.' });
    if (!ok) return denied(res);

    const [rows] = await db.execute(
      `SELECT id, member_id, full_name, relationship, date_of_birth, created_at
         FROM member_dependants
        WHERE member_id = ?
        ORDER BY date_of_birth IS NULL, date_of_birth ASC, id ASC`,
      [memberId]
    );
    res.json({ success: true, data: rows });
  } catch (err) { next(err); }
};

exports.addDependant = async (req, res, next) => {
  try {
    const memberId = parseInt(req.params.id, 10);
    if (Number.isNaN(memberId))
      return res.status(400).json({ success: false, message: 'Invalid member id.' });

    const { ok, notFound } = await reachMember(req.user, memberId, 'write');
    if (notFound)
      return res.status(404).json({ success: false, message: 'Member not found.' });
    if (!ok) return denied(res);

    const { body: depBody, invalid: badDepDates } = normaliseDates(req.body);
    if (badDepDates.length) return res.status(400).json(invalidDateResponse(badDepDates));

    const { full_name, relationship, date_of_birth } = depBody;
    if (!full_name || !String(full_name).trim())
      return res.status(400).json({ success: false, message: 'Full name is required.' });

    const [result] = await db.execute(
      `INSERT INTO member_dependants (member_id, full_name, relationship, date_of_birth)
       VALUES (?, ?, ?, ?)`,
      [memberId, String(full_name).trim(), relationship || null, date_of_birth || null]
    );

    const [rows] = await db.execute(
      `SELECT id, member_id, full_name, relationship, date_of_birth, created_at
         FROM member_dependants WHERE id = ?`,
      [result.insertId]
    );
    res.status(201).json({ success: true, data: rows[0] });
  } catch (err) { next(err); }
};

exports.updateDependant = async (req, res, next) => {
  try {
    const memberId = parseInt(req.params.id, 10);
    const depId    = parseInt(req.params.depId, 10);
    if (Number.isNaN(memberId) || Number.isNaN(depId))
      return res.status(400).json({ success: false, message: 'Invalid id.' });

    const { ok, notFound } = await reachMember(req.user, memberId, 'write');
    if (notFound)
      return res.status(404).json({ success: false, message: 'Member not found.' });
    if (!ok) return denied(res);

    const [dep] = await db.execute(
      'SELECT id FROM member_dependants WHERE id = ? AND member_id = ?',
      [depId, memberId]
    );
    if (dep.length === 0)
      return res.status(404).json({ success: false, message: 'Dependant not found.' });

    const { body: depBody, invalid: badDepDates } = normaliseDates(req.body);
    if (badDepDates.length) return res.status(400).json(invalidDateResponse(badDepDates));

    const { full_name, date_of_birth, relationship } = depBody;
    const fields = [], params = [];
    push(fields, params, 'full_name',     full_name);
    push(fields, params, 'date_of_birth', date_of_birth);
    push(fields, params, 'relationship',  relationship);

    if (fields.length === 0)
      return res.status(400).json({ success: false, message: 'No fields to update.' });

    params.push(depId);
    await db.execute(
      `UPDATE member_dependants SET ${fields.join(', ')} WHERE id = ?`,
      params
    );

    const [rows] = await db.execute(
      `SELECT id, member_id, full_name, relationship, date_of_birth, created_at
         FROM member_dependants WHERE id = ?`,
      [depId]
    );
    res.json({ success: true, data: rows[0], message: 'Dependant updated.' });
  } catch (err) { next(err); }
};

exports.deleteDependant = async (req, res, next) => {
  try {
    const memberId = parseInt(req.params.id, 10);
    const depId    = parseInt(req.params.depId, 10);
    if (Number.isNaN(memberId) || Number.isNaN(depId))
      return res.status(400).json({ success: false, message: 'Invalid id.' });

    // Members may delete their own dependants; super_admin anyone's. This is
    // what the route comment always said; the route itself said pastor only.
    const { ok, notFound } = await reachMember(req.user, memberId, 'write');
    if (notFound)
      return res.status(404).json({ success: false, message: 'Member not found.' });
    if (!ok) return denied(res);

    const [result] = await db.execute(
      'DELETE FROM member_dependants WHERE id = ? AND member_id = ?',
      [depId, memberId]
    );
    if (result.affectedRows === 0)
      return res.status(404).json({ success: false, message: 'Dependant not found.' });

    res.json({ success: true, message: 'Dependant removed.' });
  } catch (err) { next(err); }
};

// Retained for backward compatibility with any client still calling the
// older endpoint name. Delegates to deleteDependant.
exports.removeDependant = exports.deleteDependant;

// ─── Password ────────────────────────────────────────────────────────────────

exports.changePassword = async (req, res, next) => {
  try {
    const callerId = req.user.id;
    const targetId = parseInt(req.params.id, 10);
    if (Number.isNaN(targetId))
      return res.status(400).json({ success: false, message: 'Invalid user id.' });

    const isSelf  = callerId === targetId;
    const isSuper = isSuperAdmin(req.user);

    // Everyone may change their own password. Only a super_admin may reset
    // someone else's. The old route allowed 'pastor' and 'member' only,
    // which locked elders, group leaders and all staff roles out of
    // changing even their own.
    if (!isSelf && !isSuper) return denied(res);

    const { current_password, new_password } = req.body;

    if (!new_password || String(new_password).length < 8)
      return res.status(400).json({
        success: false,
        message: 'New password must be at least 8 characters.',
      });

    const [rows] = await db.execute(
      'SELECT password FROM users WHERE id = ?',
      [targetId]
    );
    if (rows.length === 0)
      return res.status(404).json({ success: false, message: 'User not found.' });

    // Changing your own password always requires the current one — including
    // for a super_admin. Only resetting someone else's skips the check.
    if (isSelf) {
      if (!current_password)
        return res.status(400).json({
          success: false,
          message: 'Current password is required.',
        });

      const match = await bcrypt.compare(current_password, rows[0].password);
      if (!match)
        return res.status(400).json({
          success: false,
          message: 'Current password is incorrect.',
        });
    }

    const hash = await bcrypt.hash(new_password, 12);
    await db.execute('UPDATE users SET password = ? WHERE id = ?', [hash, targetId]);

    res.json({ success: true, message: 'Password updated successfully.' });
  } catch (err) { next(err); }
};


exports.getRoleAccess = async (req, res, next) => {
  try {
    const [users] = await db.execute(
      `SELECT id, role, department FROM users
        WHERE role <> 'member' OR id IN (SELECT user_id FROM user_roles)`
    );
    const extraByUser = await listExtraRolesFor(users.map(u => u.id));
    const byUser = {};
    for (const u of users) {
      const roles = extraByUser.get(Number(u.id)) || [];
      byUser[u.id] = {
        roles,
        access: serializeGrant({ role: u.role, department: u.department, roles }),
      };
    }
    const catalog = Object.fromEntries(allKeys().map(key => {
      const [role, department = null] = key.split(':');
      return [key, serializeGrant({ role, department })];
    }));
    res.json({ success: true, data: { byUser, catalog } });
  } catch (err) { next(err); }
};

exports.removeExtraRole = async (req, res, next) => {
  try {
    if (Number(req.params.id) === Number(req.user.id))
      return res.status(400).json({ success: false, message: 'You cannot change your own role.' });

    const { role, department } = req.body || {};
    const result = await removeRole(req.params.id, role, department);
    if (!result.ok)
      return res.status(400).json({ success: false, code: result.code, message: result.reason });

    res.json({ success: true, message: 'Role removed.' });
  } catch (err) { next(err); }
};