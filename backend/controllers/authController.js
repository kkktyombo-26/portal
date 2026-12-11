const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const db = require('../config/db');

const { broadcast, notifyUser } = require('../socket/index');
const { sendNotification, sendWelcomeEmail } = require('../services/emailService');
const { requestPhoneOTP, verifyPhoneOTP } =
  require('../controllers/phoneLoginController');

const {
  ROLES,
  ROLE_LIST,
  DEPARTMENT_LIST,
  MODULES,
  can,
  memberView,
  memberColumns,
  serializeGrant,
  isSuperAdmin,
} = require('../config/permissions');
const ahadi = require('../config/ahadiNumber');
// Issuing a pledge number subscribes the member to every church-wide
// campaign. One copy of that rule, shared with userController and
// pledgeController — see services/pledgeEnrolment.js.
const { enrolMember, enrolMembers } = require('../services/pledgeEnrolment');
// A MySQL DATE column refuses an ISO timestamp and fails the whole
// statement. See config/dateOnly.js — the same fix as userController.
const { normaliseDates, invalidDateResponse } = require('../config/dateOnly');
// Additional roles beyond users.role — BSS-KKKT-2026-027. Fail-closed: a
// read that fails returns [], so the caller keeps their primary role and
// login is never taken down by it.
const { listExtraRoles, addRole } = require('../services/userRoles');

/**
 * ── BSS-KKKT-2026-003 ──────────────────────────────────────────────────────
 * `department` is now part of every access decision: role 'admin' is scoped
 * to one of milki / tehama / fedha / katibu, and permissionKey() returns
 * null without it — denying everything. It MUST be in the token.
 *
 * phoneLoginController.js has its own generateToken. Patch it identically,
 * or members who sign in by phone get a departmentless token.
 */
const generateToken = (user) => jwt.sign(
  {
    id:         user.id,
    role:       user.role,
    name:       user.full_name,
    department: user.department ?? null,
    // BSS-KKKT-2026-027. Additional roles, [{ role, department }, ...].
    // The PRIMARY role above is unaffected and still stands alone; this is
    // what makes the Mweka Hazina who is also a Mzee wa Kanisa work.
    // Empty for anyone with one role, which is nearly everybody, so the
    // token does not grow for them.
    roles:      Array.isArray(user.roles) ? user.roles : [],
    groupId:    user.group_id,
  },
  process.env.JWT_SECRET,
  { expiresIn: process.env.JWT_EXPIRES_IN || '7d' }
);

/**
 * Resolve the role and department a caller is permitted to assign.
 *
 * Only a super_admin may create an account with any role above 'member'.
 * Registry admins (admin:katibu, admin:tehama) add members to the register;
 * handing out elevated roles is the Katibu's own act. Without this, any
 * registry admin could create a super_admin and take over the parish.
 *
 * Returns { role, department } or { error } for the caller to 400 on.
 */
function resolveAssignedRole(caller, wantedRole, wantedDepartment) {
  if (wantedRole === undefined || wantedRole === null || wantedRole === '') {
    return { role: ROLES.MEMBER, department: null };
  }

  if (!ROLE_LIST.includes(wantedRole)) {
    return { error: `Invalid role. Allowed: ${ROLE_LIST.join(', ')}` };
  }

  // BSS-KKKT-2026-027: isSuperAdmin() asks EVERY role the caller holds.
  // `req.user.role === ROLES.SUPER_ADMIN` reads the PRIMARY role only, so it
  // refused a Katibu who holds super_admin as a second role — and those are
  // exactly the checks that guard granting power, where a wrong no is as bad
  // as a wrong yes.
  if (wantedRole !== ROLES.MEMBER && !isSuperAdmin(caller)) {
    return {
      error: 'Only a Super Admin may assign a role other than member. ' +
             'Create the account as a member, then change the role from the members screen.',
    };
  }

  if (wantedRole === ROLES.ADMIN) {
    if (!wantedDepartment || !DEPARTMENT_LIST.includes(wantedDepartment)) {
      return {
        error: `Role 'admin' requires a department. Allowed: ${DEPARTMENT_LIST.join(', ')}`,
      };
    }
    return { role: wantedRole, department: wantedDepartment };
  }

  return { role: wantedRole, department: null };
}

function generateTempPassword(length = 10) {
  const chars = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKMNPQRSTUVWXYZ23456789!@#';
  return Array.from({ length }, () =>
    chars[Math.floor(Math.random() * chars.length)]
  ).join('');
}

// ── Helper: normalise boolean/string → TINYINT (1 / 0 / null) ───────────────
function toBit(val) {
  if (val === undefined || val === null || val === '') return null;
  return (val === true || val === 'true' || val === 1 || val === '1') ? 1 : 0;
}

// ── Helper: sync ministry memberships for a user ─────────────────────────────
async function syncMinistries(userId, ministryIds) {
  if (!Array.isArray(ministryIds) || ministryIds.length === 0) return;

  const ids = ministryIds.map(Number).filter(Boolean);
  if (ids.length === 0) return;

  await db.execute(
    'DELETE FROM member_ministries WHERE member_id = ?',
    [userId]
  );

  const placeholders = ids.map(() => '(?, ?)').join(', ');
  const flat         = ids.flatMap(id => [userId, id]);

  await db.execute(
    `INSERT INTO member_ministries (member_id, ministry_id) VALUES ${placeholders}`,
    flat
  );
}

// ── Helper: return all phone format variants for a canonical 255XXXXXXXXX ────
function phoneVariants(canonical) {
  if (!canonical) return [];
  const digits = String(canonical).replace(/\D/g, '');
  // Derive the 9-digit local part regardless of input format
  let local;
  if (digits.startsWith('255') && digits.length === 12) local = digits.slice(3);
  else if (digits.startsWith('0') && digits.length === 10) local = digits.slice(1);
  else if (digits.length === 9) local = digits;
  else return [canonical]; // unknown format — just try as-is

  return [
    `0${local}`,
    `255${local}`,
    `+255${local}`,
  ];
}


// ═══════════════════════════════════════════════════════════
// POST /api/auth/register
// Self-registration — phone OTP verified, account pending approval.
//
// Accepts a verifiedToken from either:
//   • POST /api/auth/phone-login/verify  (phone OTP — primary flow)
//   • POST /api/auth/verify-email-otp   (email OTP — legacy / fallback)
// ═══════════════════════════════════════════════════════════
exports.register = async (req, res, next) => {
  try {
    // ⚠ role and department are deliberately NOT read from req.body.
    //
    // This is an unauthenticated endpoint. Rev 1 destructured
    // `role = 'member'` out of the body and inserted it, so a registration
    // POST carrying role:'pastor' created a pastor account — a full takeover
    // of the parish database from a public endpoint. The route validator now
    // rejects the field as well; this is the second lock on the same door,
    // because the route file and this controller can be deployed separately.
    //
    // New accounts are always members, inactive and unverified, pending
    // approval. Roles are assigned afterwards by the Katibu.
    const SELF_REGISTER_ROLE = ROLES.MEMBER;

    const {
      full_name,
      email,
      password,
      group_id,
      phone,
      namba_ya_usharika,
      verifiedToken,
      profile_photo_url = null,

      // Basic profile fields a member may fill during sign-up
      gender,
      date_of_birth,
      place_of_birth,

      // Address
      street,
      district,
      region,
      postal_code,
      area_name,
      block_no,
      jumuiya,
      slp,
    } = req.body;

    // ── Verification gate ─────────────────────────────────────────────────────
    // Require at least one verified identity — phone or email.
    if (!verifiedToken) {
      return res.status(400).json({
        success: false,
        code:    'NOT_VERIFIED',
        message: 'Phone or email verification is required before registering.',
      });
    }

    // Try phone_login_otps first (primary flow), then email_verification_otps (legacy)
    const [phoneTokenRows] = await db.execute(
      `SELECT id FROM phone_login_otps
        WHERE verified_token   = ?
          AND expires_at > NOW()
          AND used             = 1
        ORDER BY created_at DESC LIMIT 1`,
      [verifiedToken]
    );

    const [emailTokenRows] = await db.execute(
      `SELECT id FROM email_verification_otps
        WHERE email            = ?
          AND verified_token   = ?
          AND expires_at > NOW()
        ORDER BY created_at DESC LIMIT 1`,
      [email || '', verifiedToken]
    );

    if (phoneTokenRows.length === 0 && emailTokenRows.length === 0) {
      return res.status(400).json({
        success: false,
        code:    'INVALID_VERIFICATION_TOKEN',
        message: 'Verification token is invalid or has expired. Please verify your phone again.',
      });
    }

    // Invalidate whichever token was matched so it cannot be reused
    if (phoneTokenRows.length > 0) {
      await db.execute(
        'UPDATE phone_login_otps SET verified_token = NULL WHERE id = ?',
        [phoneTokenRows[0].id]
      );
    }
    if (emailTokenRows.length > 0) {
      await db.execute(
        'UPDATE email_verification_otps SET verified_token = NULL WHERE id = ?',
        [emailTokenRows[0].id]
      );
    }

    // ── Duplicate guards ──────────────────────────────────────────────────────
    if (email) {
      const [existing] = await db.execute(
        'SELECT id FROM users WHERE email = ?', [email]
      );
      if (existing.length > 0) {
        return res.status(409).json({
          success: false,
          message: 'Email already registered.',
        });
      }
    }

    if (phone) {
      const variants = phoneVariants(phone);
      const phonePlaceholders = variants.map(() => '?').join(', ');
      const [existingPhone] = await db.execute(
        `SELECT id FROM users WHERE phone IN (${phonePlaceholders})`,
        variants
      );
      if (existingPhone.length > 0) {
        return res.status(409).json({
          success: false,
          message: 'Phone number already registered.',
        });
      }
    }

    // At least one identifier is required
    if (!email && !phone) {
      return res.status(400).json({
        success: false,
        message: 'A phone number or email address is required.',
      });
    }

    const hashed = await bcrypt.hash(password, 12);

    const [result] = await db.execute(
      `INSERT INTO users (
        full_name, email, password, role, group_id,
        phone, namba_ya_usharika, profile_photo_url,
        gender, date_of_birth, place_of_birth,
        street, district, region, postal_code,
        area_name, block_no, jumuiya, slp,
        is_active, is_verified
      ) VALUES (
        ?, ?, ?, ?, ?,
        ?, ?, ?,
        ?, ?, ?,
        ?, ?, ?, ?,
        ?, ?, ?, ?,
        0, 0
      )`,
      [
        full_name,
        email             || null,
        hashed,
        SELF_REGISTER_ROLE,
        group_id          || null,
        phone             || null,
        namba_ya_usharika || null,
        profile_photo_url || null,
        gender            || null,
        date_of_birth     || null,
        place_of_birth    || null,
        street            || null,
        district          || null,
        region            || null,
        postal_code       || null,
        area_name         || null,
        block_no          || null,
        jumuiya           || null,
        slp               || null,
      ]
    );

    const [rows] = await db.execute(
      `SELECT id, full_name, email, role, group_id, phone, namba_ya_usharika,
              is_active, is_verified, created_at
       FROM users WHERE id = ?`,
      [result.insertId]
    );

    const newUser = rows[0];
    const token   = generateToken(newUser);

    broadcast('new_member_application', {
      user: {
        id:                newUser.id,
        full_name:         newUser.full_name,
        email:             newUser.email,
        phone:             newUser.phone,
        namba_ya_usharika: newUser.namba_ya_usharika,
        created_at:        newUser.created_at,
      },
    });

    const adminEmail = process.env.SUPPORT_EMAIL || process.env.GMAIL_USER;
    sendNotification(adminEmail, {
      title:        'Maombi Mapya ya Kujiunga',
      titleSwahili: 'New Member Application',
      message:      `${full_name} (${email || phone}) ameomba kujiunga na kanisa. Tafadhali kagua na ukubali au ukatae ombi hili kwenye dashibodi.`,
      type:         'info',
      ctaLabel:     'Kagua Maombi',
      ctaUrl:       `${process.env.FRONTEND_URL}/dashboard/members/pending`,
    }).catch(err => console.error('⚠️  Admin notification email failed:', err.message));

    res.status(201).json({ success: true, token, user: newUser });
  } catch (err) { next(err); }
};


// ═══════════════════════════════════════════════════════════
// POST /api/auth/admin-create  — pastor / elder only
// Creates a fully active member, bypassing the OTP flow.
// Handles all profile fields + dependants + ministries.
// ═══════════════════════════════════════════════════════════
exports.adminCreateUser = async (req, res, next) => {
  try {
    // BSS-KKKT-2026-016. The Add Member screen can post a date picked by a
    // browser as a full ISO timestamp; a DATE column refuses it and takes
    // the INSERT with it. Normalised before anything is read off the body.
    const { body: reqBody, invalid: badDates } = normaliseDates(req.body);
    if (badDates.length) return res.status(400).json(invalidDateResponse(badDates));

    const {
      // ── Account ──────────────────────────────────────────
      full_name,
      email,
      phone,
      role: wantedRole,
      department: wantedDepartment,
      group_id,
      namba_ya_usharika,
      ahadi_number,
      password: suppliedPassword,

      // ── Personal ─────────────────────────────────────────
      gender,
      date_of_birth,
      place_of_birth,
      member_since,
      member_status,
      willing_to_volunteer,
      profile_photo_url,
      cv_url,

      // ── Marital ──────────────────────────────────────────
      marital_status,
      marriage_type,
      marriage_date,
      marriage_place,
      spouse_name,
      spouse_phone,
      cohabiting_partner_name,

      // ── Professional ─────────────────────────────────────
      occupation,
      workplace,
      education,
      profession,

      // ── Residence ────────────────────────────────────────
      street,
      district,
      region,
      postal_code,
      area_name,
      block_no,
      jumuiya,
      slp,
      previous_church,
      neighbour_member_name,
      neighbour_member_phone,
      elder_name,
      elder_phone,

      // ── Spiritual ────────────────────────────────────────
      baptism_date,
      confirmation_date,
      takes_communion,

      // ── Relations ────────────────────────────────────────
      dependants  = [],
      ministries  = [],

      // ── Additional roles (BSS-KKKT-2026-027) ─────────────
      // [{ role, department }]. The PRIMARY role is `role` above; these are
      // the others, written to user_roles once the member exists.
      extra_roles = [],
    } = reqBody;   // normalised above — dates are YYYY-MM-DD, not timestamps

    // ── Role assignment gate ──────────────────────────────────
    // The route lets registry admins (admin:katibu, admin:tehama) through,
    // but only a super_admin may hand out a role above 'member'. Without
    // this, a registry admin could create themselves a super_admin account.
    const assigned = resolveAssignedRole(req.user, wantedRole, wantedDepartment);
    if (assigned.error) {
      return res.status(403).json({ success: false, message: assigned.error });
    }
    const { role, department } = assigned;

    // ── Require at least email or phone ──────────────────────
    if (!email && !phone) {
      return res.status(400).json({
        success: false,
        message: 'At least an email address or phone number is required.',
      });
    }

    // ── Duplicate guards ──────────────────────────────────────
    if (email) {
      const [dup] = await db.execute(
        'SELECT id FROM users WHERE email = ?', [email]
      );
      if (dup.length > 0) {
        return res.status(409).json({
          success: false,
          message: 'A user with this email already exists.',
        });
      }
    }

    if (phone) {
      const [dupPhone] = await db.execute(
        'SELECT id FROM users WHERE phone = ?', [phone]
      );
      if (dupPhone.length > 0) {
        return res.status(409).json({
          success: false,
          message: 'A user with this phone number already exists.',
        });
      }
    }

    // ── Pledge number (BSS-KKKT-2026-007) ─────────────────────
    // This field was collected by the Add Member screen, posted, and then
    // dropped on the floor: it was in neither the destructure above nor the
    // INSERT below, so every member added one at a time arrived with no
    // pledge number while the screen reported success. The bulk uploader has
    // always saved it, which is why the register has 982 numbered members and
    // the single-add path produced none.
    //
    // Gated on the same grant userController.updateUser uses. In practice
    // every USAJILI:write holder also holds this one, but writing the gate
    // down keeps the two from drifting apart if usajili is ever granted to a
    // role that has no business issuing pledge numbers.
    const ahadiRaw = String(ahadi_number ?? '').trim();
    let ahadiCanon = null;

    if (ahadiRaw !== '') {
      if (!can(req.user, MODULES.AHADI_NUMBER, 'write')) {
        return res.status(403).json({
          success: false,
          message: 'You may add the member, but not issue a pledge number. ' +
                   'Leave Ahadi Number blank and ask Fedha na Mipango to issue it.',
        });
      }

      ahadiCanon = ahadi.canonical(ahadiRaw);
      if (!ahadiCanon) {
        return res.status(400).json({
          success: false, code: 'AHADI_INVALID', message: ahadi.INVALID_MESSAGE,
        });
      }

      const [dupAhadi] = await db.execute(
        'SELECT id, full_name FROM users WHERE ahadi_number = ?', [ahadiCanon]
      );
      if (dupAhadi.length > 0) {
        return res.status(409).json({
          success: false,
          message: `Pledge number ${ahadiCanon} is already issued to ` +
                   `${dupAhadi[0].full_name}.`,
        });
      }
    }

    // ── Password ──────────────────────────────────────────────
    const isGenerated = !suppliedPassword;
    const rawPassword = suppliedPassword || generateTempPassword();
    const hashed      = await bcrypt.hash(rawPassword, 12);

    // ── INSERT user ───────────────────────────────────────────
    const [result] = await db.execute(
      `INSERT INTO users (
        full_name, email, password, role, department, group_id,
        phone, namba_ya_usharika, ahadi_number, profile_photo_url, cv_url,

        gender, date_of_birth, place_of_birth,
        member_since, member_status, willing_to_volunteer,

        marital_status, marriage_type, marriage_date, marriage_place,
        spouse_name, spouse_phone, cohabiting_partner_name,

        occupation, workplace, education, profession,

        street, district, region, postal_code,
        area_name, block_no, jumuiya, slp,
        previous_church, neighbour_member_name, neighbour_member_phone,
        elder_name, elder_phone,

        baptism_date, confirmation_date, takes_communion,

        is_active, is_verified
      ) VALUES (
        ?, ?, ?, ?, ?, ?,
        ?, ?, ?, ?, ?,

        ?, ?, ?,
        ?, ?, ?,

        ?, ?, ?, ?,
        ?, ?, ?,

        ?, ?, ?, ?,

        ?, ?, ?, ?,
        ?, ?, ?, ?,
        ?, ?, ?,
        ?, ?,

        ?, ?, ?,

        1, 1
      )`,
      [
        full_name,
        email                    || null,
        hashed,
        role,
        department,
        group_id                 || null,

        phone                    || null,
        namba_ya_usharika        || null,
        ahadiCanon,
        profile_photo_url        || null,
        cv_url                   || null,

        gender                   || null,
        date_of_birth            || null,
        place_of_birth           || null,
        member_since             || null,
        member_status            || null,
        toBit(willing_to_volunteer),

        marital_status           || null,
        marriage_type            || null,
        marriage_date            || null,
        marriage_place           || null,
        spouse_name              || null,
        spouse_phone             || null,
        cohabiting_partner_name  || null,

        occupation               || null,
        workplace                || null,
        education                || null,
        profession               || null,

        street                   || null,
        district                 || null,
        region                   || null,
        postal_code              || null,
        area_name                || null,
        block_no                 || null,
        jumuiya                  || null,
        slp                      || null,
        previous_church          || null,
        neighbour_member_name    || null,
        neighbour_member_phone   || null,
        elder_name               || null,
        elder_phone              || null,

        baptism_date             || null,
        confirmation_date        || null,
        toBit(takes_communion),
      ]
    );

    const newUserId = result.insertId;

    // ── Dependants ────────────────────────────────────────────
    const validDeps = (dependants ?? []).filter(d => d.full_name && String(d.full_name).trim());
    if (validDeps.length > 0) {
      const depValues = validDeps.map(d => [
        newUserId,
        String(d.full_name).trim(),
        d.date_of_birth || null,
        d.relationship  || null,
      ]);
      const placeholders = depValues.map(() => '(?, ?, ?, ?)').join(', ');
      await db.execute(
        `INSERT INTO member_dependants (member_id, full_name, date_of_birth, relationship)
         VALUES ${placeholders}`,
        depValues.flat()
      );
    }

    // ── Ministries ────────────────────────────────────────────
    await syncMinistries(newUserId, ministries);

    // ── Additional roles (BSS-KKKT-2026-027) ──────────────────
    // AFTER the insert, because they are rows in user_roles pointing at a
    // member who has to exist first.
    //
    // ⚠ Same gate as the primary role: only a super_admin may hand out
    // anything. resolveAssignedRole() already refused a registry admin who
    // tried to set `role`, and without this they could simply have passed the
    // same value in extra_roles instead — the second lock on the same door.
    //
    // A refused entry does NOT undo the member. They are created with their
    // primary role and the refusals are reported, because the alternative is
    // losing a complete member record over a role that can be added in one
    // click afterwards.
    const roleResults = [];
    const wantedExtra = Array.isArray(extra_roles) ? extra_roles.slice(0, 10) : [];
    if (wantedExtra.length && !isSuperAdmin(req.user)) {
      roleResults.push({
        outcome: 'refused',
        reason: 'Only a Super Admin may assign additional roles.',
      });
    } else {
      for (const entry of wantedExtra) {
        if (!entry || !entry.role) continue;
        const outcome = await addRole(
          newUserId, entry.role, entry.department ?? null, req.user.id
        );
        roleResults.push(outcome.ok
          ? { outcome: 'added', role: entry.role, department: entry.department ?? null }
          : { outcome: 'refused', role: entry.role, reason: outcome.reason });
      }
    }

    // ── Church-wide campaigns (BSS-KKKT-2026-010) ──────────────
    // A member created WITH a pledge number is subscribed at once. Created
    // without one, they join the moment Fedha issues it — see updateUser.
    let enrolled = 0;
    if (ahadiCanon) enrolled = await enrolMember(newUserId, req.user.id);

    // ── Welcome email ─────────────────────────────────────────
    if (email) {
      sendWelcomeEmail(email, {
        memberName:        full_name,
        role,
        temporaryPassword: isGenerated ? rawPassword : null,
        addedBy:           req.user.name,
      }).catch(err => console.error('⚠️  Welcome email failed:', err.message));
    }

    // ── Broadcast ─────────────────────────────────────────────
    broadcast('member_added_by_admin', {
      id: newUserId, full_name, email: email || null, role, addedBy: req.user.name,
    });

    console.log(
      `Admin ${req.user.name} created member ${full_name} (${email || phone}) — id=${newUserId}`
    );

    res.status(201).json({
      success:           true,
      message:           `${full_name} has been added successfully.`,
      userId:            newUserId,
      ahadi_number:      ahadiCanon,
      ...(ahadiCanon ? { enrolled_campaigns: enrolled } : {}),
      // Per-entry, so a refused role is visible rather than quietly dropped.
      ...(roleResults.length ? { extra_roles: roleResults } : {}),
      temporaryPassword: isGenerated ? rawPassword : undefined,
    });
  } catch (err) {
    // 1062 = duplicate key. The guards above catch the common cases, but two
    // clerks adding the same member at the same moment get past them.
    if (err.errno === 1062) {
      return res.status(409).json({
        success: false,
        message: 'That email, phone number or pledge number is already in use.',
      });
    }
    next(err);
  }
};


// ═══════════════════════════════════════════════════════════
// POST /api/auth/admin-bulk-create  — pastor / elder only
// ═══════════════════════════════════════════════════════════
exports.adminBulkCreateUsers = async (req, res, next) => {
  try {
    const { users } = req.body;

    if (!Array.isArray(users) || users.length === 0) {
      return res.status(400).json({
        success: false,
        message: 'A non-empty "users" array is required.',
      });
    }
    if (users.length > 1200) {
      return res.status(400).json({
        success: false,
        message: 'Maximum 1200 members per bulk upload.',
      });
    }

    const results = [];

    const seenPhones  = new Set();
    const seenAhadis  = new Set();
    const seenNames   = new Set();

    for (let i = 0; i < users.length; i++) {
      const row = i + 1;
      const {
        full_name,
        phone,
        ahadi_number,
        gender,
        marital_status,
        occupation,
        jumuiya,
        role: wantedRole,
        department: wantedDepartment,
        group_id,
        password: suppliedPassword,
      } = users[i];

      if (!full_name || !String(full_name).trim()) {
        results.push({ row, status: 'skipped', reason: 'Missing full_name.' });
        continue;
      }

      // Same gate as adminCreateUser, per row. A spreadsheet of 1200 rows
      // is the easiest place to slip a role:'super_admin' past a reviewer,
      // so the row is skipped with a reason rather than silently downgraded.
      const assigned = resolveAssignedRole(req.user, wantedRole, wantedDepartment);
      if (assigned.error) {
        results.push({
          row,
          status: 'skipped',
          name:   String(full_name).trim(),
          reason: assigned.error,
        });
        continue;
      }
      const { role, department } = assigned;

      // ── Canonicalise the pledge number ONCE, before it is used for the
      // required-field check, the in-batch dedupe, the existence check and
      // the INSERT.
      //
      // ⚠ The dedupe below compared raw strings. A plain number stored as
      // text means '0421' and '421' are two strings for one pledge, so a
      // spreadsheet carrying both passed the batch check, passed the
      // existence check, and created TWO member rows for one person — each
      // with a pledge number the other spelling cannot find. One canonical
      // form closes all four at once. See config/ahadiNumber.js.
      const ahadiRaw   = ahadi_number == null ? '' : String(ahadi_number).trim();
      const ahadiCanon = ahadiRaw === '' ? null : ahadi.canonical(ahadiRaw);

      if (ahadiRaw !== '' && !ahadiCanon) {
        results.push({
          row,
          status: 'skipped',
          name:   String(full_name).trim(),
          reason: `Invalid ahadi_number "${ahadiRaw}" — ${ahadi.INVALID_MESSAGE}`,
        });
        continue;
      }

      if (!phone && !ahadiCanon) {
        results.push({
          row,
          status: 'skipped',
          name:   full_name,
          reason: 'Phone or ahadi_number is required.',
        });
        continue;
      }

      const cleanName = String(full_name).trim();

      if (phone && seenPhones.has(phone)) {
        results.push({ row, status: 'skipped', name: cleanName, reason: `Duplicate phone in batch: "${phone}".` });
        continue;
      }
      if (ahadiCanon && seenAhadis.has(ahadiCanon)) {
        // Reports both spellings when they differ, so whoever fixes the
        // spreadsheet can see why two rows that look different collided.
        results.push({
          row, status: 'skipped', name: cleanName,
          reason: ahadiCanon === ahadiRaw
            ? `Duplicate ahadi_number in batch: "${ahadiCanon}".`
            : `Duplicate ahadi_number in batch: "${ahadiRaw}" is the same pledge as "${ahadiCanon}".`,
        });
        continue;
      }
      if (seenNames.has(cleanName.toLowerCase())) {
        results.push({ row, status: 'skipped', name: cleanName, reason: `Duplicate full_name in batch: "${cleanName}".` });
        continue;
      }

      if (phone)      seenPhones.add(phone);
      if (ahadiCanon) seenAhadis.add(ahadiCanon);
      seenNames.add(cleanName.toLowerCase());

      try {
        if (phone) {
          const [dupPhone] = await db.execute(
            'SELECT id FROM users WHERE phone = ?', [phone]
          );
          if (dupPhone.length > 0) {
            results.push({ row, status: 'skipped', name: cleanName, reason: `Phone "${phone}" already exists in database.` });
            continue;
          }
        }

        if (ahadiCanon) {
          const [dupAhadi] = await db.execute(
            'SELECT id FROM users WHERE ahadi_number = ?', [ahadiCanon]
          );
          if (dupAhadi.length > 0) {
            results.push({ row, status: 'skipped', name: cleanName, reason: `Ahadi number "${ahadiCanon}" already exists in database.` });
            continue;
          }
        }

        const [dupName] = await db.execute(
          'SELECT id FROM users WHERE LOWER(full_name) = LOWER(?) AND role = ?',
          [cleanName, role]
        );
        if (dupName.length > 0) {
          results.push({ row, status: 'skipped', name: cleanName, reason: `A member named "${cleanName}" already exists in database.` });
          continue;
        }

        const isGenerated = !suppliedPassword;
        const rawPassword = suppliedPassword || generateTempPassword();
        const hashed      = await bcrypt.hash(rawPassword, 12);

        const [result] = await db.execute(
          `INSERT INTO users (
            full_name, phone, ahadi_number,
            gender, marital_status, occupation, jumuiya,
            role, department, group_id, password,
            is_active, is_verified
          ) VALUES (
            ?, ?, ?,
            ?, ?, ?, ?,
            ?, ?, ?, ?,
            1, 1
          )`,
          [
            cleanName,
            phone          || null,
            ahadiCanon,
            gender         || null,
            marital_status || null,
            occupation     || null,
            jumuiya        || null,
            role,
            department,
            group_id       || null,
            hashed,
          ]
        );

        results.push({
          row,
          status:            'created',
          name:              cleanName,
          phone:             phone        || null,
          ahadi_number:      ahadiCanon,
          userId:            result.insertId,
          temporaryPassword: isGenerated ? rawPassword : undefined,
        });

      } catch (rowErr) {
        console.error(`Bulk create row ${row} error:`, rowErr.message);
        results.push({ row, status: 'error', name: cleanName, reason: rowErr.message });
      }
    }

    const created = results.filter(r => r.status === 'created');
    const skipped = results.filter(r => r.status === 'skipped');
    const errored = results.filter(r => r.status === 'error');

    // ── Church-wide campaigns (BSS-KKKT-2026-010) ──────────────
    // One statement per 500 members rather than one per member: a bulk upload
    // of the whole register is 982 rows in a single request, and a query each
    // would be a thousand round trips inside one HTTP call.
    //
    // Only those created WITH a number. The rest join when one is issued.
    const numberedIds = created.filter(r => r.ahadi_number).map(r => r.userId);
    const enrolledCount = numberedIds.length
      ? await enrolMembers(numberedIds, req.user.id)
      : 0;

    if (created.length > 0) {
      broadcast('members_bulk_added_by_admin', {
        count:   created.length,
        addedBy: req.user.name,
        members: created.map(r => ({
          id:           r.userId,
          full_name:    r.name,
          phone:        r.phone,
          ahadi_number: r.ahadi_number,
        })),
      });
    }

    console.log(
      `Admin ${req.user.name} bulk-created ${created.length}/${users.length} members ` +
      `(${skipped.length} skipped, ${errored.length} errored)`
    );

    return res.status(201).json({
      success: true,
      summary: {
        total:   users.length,
        created: created.length,
        skipped: skipped.length,
        errored: errored.length,
        enrolled_placeholders: enrolledCount,
      },
      results,
    });
  } catch (err) { next(err); }
};


// ═══════════════════════════════════════════════════════════
// POST /api/auth/login
// ═══════════════════════════════════════════════════════════
exports.login = async (req, res, next) => {
  try {
    const { identifier, password } = req.body;

    if (!identifier || !password) {
      return res.status(400).json({
        success: false,
        message: 'Identifier and password are required.',
      });
    }

    const variants   = phoneVariants(identifier);
    const phoneParts = variants.map(() => 'phone = ?').join(' OR ');
    const phoneVals  = variants;

    const [rows] = await db.execute(
      `SELECT * FROM users
       WHERE email = ?
          OR namba_ya_usharika = ?
          OR ahadi_number = ?
          OR (${phoneParts})`,
      [identifier, identifier, identifier, ...phoneVals]
    );

    if (rows.length === 0) {
      console.log(`Login failed: no user found for identifier "${identifier}"`);
      return res.status(401).json({ success: false, message: 'Invalid credentials.' });
    }

    const user = rows[0];

    if (!user.is_active) {
      console.log(`Login failed: user "${user.full_name}" (${identifier}) is inactive`);
      return res.status(403).json({
        success: false,
        code:    'ACCOUNT_PENDING',
        message: 'Akaunti yako bado haikuidhinishwa. Tafadhali subiri idhini ya kiongozi.',
      });
    }

    const valid = await bcrypt.compare(password, user.password);
    if (!valid) {
      console.log(`Login failed: invalid password for user "${user.full_name}" (${identifier})`);
      return res.status(401).json({ success: false, message: 'Invalid credentials.' });
    }

    await db.execute('UPDATE users SET last_login = NOW() WHERE id = ?', [user.id]);

    // Loaded here, not in generateToken, because minting a token is sync and
    // this is a query. Anyone signed in before this deploy carries a token
    // with no `roles` — they resolve to their primary role until they sign
    // in again, which is the old behaviour rather than a lockout.
    user.roles = await listExtraRoles(user.id);

    const token = generateToken(user);

    const { password: _, ...safeUser } = user;
    console.log('Login successful:', user.full_name);
    res.json({ success: true, token, user: safeUser });
  } catch (err) { next(err); }
};


// ═══════════════════════════════════════════════════════════
// PATCH /api/auth/approve/:id   — pastor / elder only
// ═══════════════════════════════════════════════════════════
exports.approveUser = async (req, res, next) => {
  try {
    const { id } = req.params;

    const [rows] = await db.execute(
      'SELECT id, full_name, email FROM users WHERE id = ?', [id]
    );
    if (rows.length === 0) {
      return res.status(404).json({ success: false, message: 'User not found.' });
    }

    const user = rows[0];

    await db.execute(
      'UPDATE users SET is_active = 1, is_verified = 1 WHERE id = ?', [id]
    );

    notifyUser(id, 'account_approved', {
      message:    'Akaunti yako imeidhinishwa! Sasa unaweza kuingia.',
      message_en: 'Your account has been approved! You can now sign in.',
    });

    sendWelcomeEmail(user.email, {
      memberName: user.full_name,
      role:       'Mwanakamati',
    }).catch(err => console.error('⚠️  Welcome email failed:', err.message));

    res.json({ success: true, message: `${user.full_name} approved successfully.` });
  } catch (err) { next(err); }
};


// ═══════════════════════════════════════════════════════════
// PATCH /api/auth/reject/:id    — pastor / elder only
// ═══════════════════════════════════════════════════════════
exports.rejectUser = async (req, res, next) => {
  try {
    const { id } = req.params;
    const { reason = '' } = req.body;

    const [rows] = await db.execute(
      'SELECT id, full_name, email FROM users WHERE id = ?', [id]
    );
    if (rows.length === 0) {
      return res.status(404).json({ success: false, message: 'User not found.' });
    }

    const user = rows[0];

    await db.execute(
      'UPDATE users SET is_active = 0, is_verified = 0 WHERE id = ?', [id]
    );

    notifyUser(id, 'account_rejected', {
      message:    'Ombi lako halikukubaliwa. Wasiliana na kanisa kwa maelezo zaidi.',
      message_en: 'Your application was not approved. Please contact the church for more information.',
      reason,
    });

    sendNotification(user.email, {
      title:        'Kuhusu Ombi Lako',
      titleSwahili: 'Regarding Your Application',
      message:      `Ndugu ${user.full_name}, ombi lako la kujiunga halikukubaliwa kwa sasa.${reason ? ` Sababu: ${reason}.` : ''} Wasiliana na ofisi ya kanisa kwa maelezo zaidi.`,
      type:         'warning',
    }).catch(err => console.error('⚠️  Rejection email failed:', err.message));

    res.json({ success: true, message: `${user.full_name} rejected.` });
  } catch (err) { next(err); }
};


// ═══════════════════════════════════════════════════════════
// GET /api/auth/pending          — pastor / elder only
// ═══════════════════════════════════════════════════════════
exports.getPendingUsers = async (req, res, next) => {
  try {
    const [rows] = await db.execute(
      `SELECT id, full_name, email, phone, namba_ya_usharika,
              avatar, profile_photo_url, created_at
       FROM users
       WHERE is_active = 0 AND is_verified = 0
       ORDER BY created_at DESC`
    );
    res.json({ success: true, users: rows });
  } catch (err) { next(err); }
};


// ═══════════════════════════════════════════════════════════
// GET /api/auth/me
// ═══════════════════════════════════════════════════════════
exports.me = async (req, res, next) => {
  try {
    const [rows] = await db.execute(
      `SELECT u.id, u.full_name, u.email, u.role, u.department, u.phone,
              u.namba_ya_usharika, u.ahadi_number,
              u.profile_photo_url, u.is_active, u.is_verified, u.created_at,
              u.group_id,
              g.name as group_name
       FROM users u
       LEFT JOIN \`groups\` g ON u.group_id = g.id
       WHERE u.id = ?`,
      [req.user.id]
    );
    if (rows.length === 0) {
      return res.status(404).json({ success: false, message: 'User not found.' });
    }

    // The frontend decides which navigation and screens to render from this
    // payload, so it needs the RESOLVED grant, not just the role name — an
    // admin:fedha and an admin:milki are both role 'admin' and must not see
    // the same menu.
    //
    // serializeGrant() hands over the answers rather than the rules, so the
    // client never carries a second copy of the matrix that can drift out of
    // step with this one. It decides what to draw; the server still re-checks
    // every request.
    // BSS-KKKT-2026-027. The extra roles come from the TABLE, not from the
    // token: a role granted since the caller signed in should appear on the
    // identity strip straight away. It does not widen their ACCESS — that
    // still comes from the token's own `roles` through serializeGrant, and
    // widens only when they sign in again.
    const extraRoles = await listExtraRoles(req.user.id);

    res.json({
      success: true,
      user: { ...rows[0], extra_roles: extraRoles },
      access: {
        role:       rows[0].role,
        department: rows[0].department || null,
        extraRoles,
        ...serializeGrant(req.user),
      },
    });
  } catch (err) { next(err); }
};


// ═══════════════════════════════════════════════════════════
// GET /api/auth/members
// Ref: BSS-KKKT-2026-003
//
// ⚠ This was the widest read path in the system. Rev 1 was gated at the
// route with authorize('pastor','elder') and then selected a fixed, full
// column list over the whole users table with no row scoping — so it
// bypassed the field tiers and group scoping that userController.getUsers
// enforces. Any role the route admitted received every member in the parish
// at full width, including email, ahadi_number and marital detail.
//
// It now resolves the same way as getUsers:
//   • columns from memberColumns(req.user) — the caller's field tier
//   • rows from memberView(req.user).scope — own | group | all
//
// The two endpoints answer different questions (this one paginates, sorts,
// filters and aggregates ministries) but they must agree on who may see
// what, or the stricter one is decoration.
// ═══════════════════════════════════════════════════════════
exports.getMembers = async (req, res, next) => {
  try {
    const view = memberView(req.user);
    if (!view.canRead) {
      return res.status(403).json({ success: false, message: 'Access denied.' });
    }

    const memberCols = memberColumns(req.user);

    const SORTABLE = new Set([
      'full_name', 'jumuiya', 'gender', 'marital_status',
      'occupation', 'created_at', 'member_since', 'date_of_birth',
    ]);

    // Only sort by a column the caller can actually see. Sorting by
    // marital_status on the basic tier would order the page by a field the
    // response does not contain — and leaks its ordering.
    const requestedSort = SORTABLE.has(req.query.sortBy) ? req.query.sortBy : 'full_name';
    const sortBy = memberCols.includes(`u.${requestedSort}`) ? requestedSort : 'full_name';

    const order  = req.query.order === 'desc' ? 'DESC' : 'ASC';
    const page   = Math.max(1, parseInt(req.query.page)  || 1);
    // Capped at 200 to match the route validator. Rev 1 allowed 500 here,
    // so the two disagreed about the maximum page size.
    const limit  = Math.min(200, Math.max(1, parseInt(req.query.limit) || 100));
    const offset = (page - 1) * limit;

    const filterJumuiya      = req.query.jumuiya             || null;
    const filterMinistry     = parseInt(req.query.ministry)  || null;
    const filterGender       = req.query.gender              || null;
    const filterMarital      = req.query.marital_status      || null;
    const filterMemberStatus = req.query.member_status       || null;
    const filterGroupId      = parseInt(req.query.group_id)  || null;
    const search             = req.query.search              || null;

    const conditions  = [];
    const whereParams = [];

    // ── Row scope — applied before any user-supplied filter ──
    // A group-scoped caller is pinned to their own jumuiya and cannot widen
    // it with ?group_id=. An own-scoped caller (member) sees one row.
    if (view.scope === 'own') {
      conditions.push('u.id = ?');
      whereParams.push(req.user.id);
    } else if (view.scope === 'group') {
      if (req.user.groupId == null) {
        return res.json({
          success: true,
          meta: { total: 0, page, limit, pages: 0, sortBy, order, filters: {} },
          jumuiya_options: [],
          members: [],
        });
      }
      conditions.push('u.group_id = ?');
      whereParams.push(req.user.groupId);
    }

    if (filterJumuiya) {
      conditions.push('u.jumuiya = ?');
      whereParams.push(filterJumuiya);
    }
    if (filterGender) {
      conditions.push('u.gender = ?');
      whereParams.push(filterGender);
    }
    if (filterMarital) {
      conditions.push('u.marital_status = ?');
      whereParams.push(filterMarital);
    }
    if (filterMemberStatus) {
      conditions.push('u.member_status = ?');
      whereParams.push(filterMemberStatus);
    }
    if (filterGroupId) {
      conditions.push('u.group_id = ?');
      whereParams.push(filterGroupId);
    }
    if (search) {
      // Search only across columns the caller can see. Searching a hidden
      // column is a read of it: ?search=someone@example.com on the basic
      // tier would confirm an email address that the response omits.
      const SEARCHABLE = [
        'u.full_name', 'u.phone', 'u.ahadi_number',
        'u.namba_ya_usharika', 'u.email', 'u.occupation', 'u.jumuiya',
      ];
      const visible = SEARCHABLE.filter(c =>
        c === 'u.full_name' || memberCols.includes(c)
      );

      conditions.push(`(${visible.map(c => `${c} LIKE ?`).join(' OR ')})`);
      const like = `%${search}%`;
      whereParams.push(...visible.map(() => like));
    }

    const whereClause = conditions.length
      ? `WHERE ${conditions.join(' AND ')}`
      : '';

    // ── Filter by group/ministry membership (uses group_members, not member_ministries) ──
    const ministryJoin = filterMinistry
      ? `INNER JOIN group_members gm_filter
           ON  gm_filter.member_id = u.id
           AND gm_filter.group_id  = ?
           AND gm_filter.status    = 'active'`
      : '';

    const allParams = [
      ...(filterMinistry ? [filterMinistry] : []),
      ...whereParams,
    ];

    // ── COUNT ─────────────────────────────────────────────────────────────────
    const [[{ total }]] = await db.execute(
      `SELECT COUNT(DISTINCT u.id) AS total
       FROM users u
       ${ministryJoin}
       ${whereClause}`,
      allParams
    );

    // ── LIST ──────────────────────────────────────────────────────────────────
    const safeLimit  = limit  | 0;
    const safeOffset = offset | 0;

    // Columns come from the caller's field tier. Rev 1 hard-coded the full
    // list here — including u.slp, which userController deliberately dropped
    // per the BSS-KKKT-2026-001 review and which this endpoint kept serving.
    const listSql = `
      SELECT
        ${memberCols},
        g.name AS group_name,
        (
          SELECT COUNT(*)
          FROM member_dependants md
          WHERE md.member_id = u.id
        ) AS dependants_count,
        (
          SELECT JSON_ARRAYAGG(
            JSON_OBJECT(
              'id',      grp.id,
              'name',    grp.name,
              'name_sw', grp.name_sw,
              'type',    grp.type
            )
          )
          FROM   group_members gm2
          JOIN   \`groups\` grp ON grp.id = gm2.group_id
          WHERE  gm2.member_id = u.id
            AND  gm2.status    = 'active'
        ) AS ministries
      FROM users u
      LEFT JOIN \`groups\` g ON g.id = u.group_id
      ${ministryJoin}
      ${whereClause}
      GROUP BY u.id
      ORDER BY u.${sortBy} ${order}
      LIMIT ${safeLimit} OFFSET ${safeOffset}`;

    const [members] = allParams.length > 0
      ? await db.execute(listSql, allParams)
      : await db.query(listSql);

    // ── Parse ministries JSON ─────────────────────────────────────────────────
    const parsed = members.map(m => ({
      ...m,
      ministries: m.ministries
        ? (typeof m.ministries === 'string'
            ? JSON.parse(m.ministries)
            : m.ministries)
        : [],
    }));

    // ── Jumuiya options ───────────────────────────────────────────────────────
    // Scoped too. Rev 1 listed every jumuiya in the parish regardless of the
    // caller's scope, which handed a group leader the full map of jumuiya
    // names — a small leak, but it also populated a filter dropdown with
    // options that return nothing for them.
    const [jumuiyaRows] = view.scope === 'all'
      ? await db.execute(
          `SELECT DISTINCT jumuiya FROM users
            WHERE jumuiya IS NOT NULL
            ORDER BY jumuiya ASC`
        )
      : await db.execute(
          `SELECT DISTINCT jumuiya FROM users
            WHERE jumuiya IS NOT NULL
              AND ${view.scope === 'own' ? 'id = ?' : 'group_id = ?'}
            ORDER BY jumuiya ASC`,
          [view.scope === 'own' ? req.user.id : req.user.groupId]
        );

    return res.json({
      success: true,
      meta: {
        total,
        page,
        limit,
        pages:  Math.ceil(total / limit),
        sortBy,
        order,
        // So the client can render the right columns and stop offering
        // filters that the caller's tier cannot see.
        access: { fields: view.fields, scope: view.scope },
        filters: {
          jumuiya:        filterJumuiya,
          ministry:       filterMinistry,
          gender:         filterGender,
          marital_status: filterMarital,
          member_status:  filterMemberStatus,
          group_id:       filterGroupId,
          search,
        },
      },
      jumuiya_options: jumuiyaRows.map(r => r.jumuiya),
      members: parsed,
    });
  } catch (err) { next(err); }
};