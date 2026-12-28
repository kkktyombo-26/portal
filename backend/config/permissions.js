/**
 * config/permissions.js
 * ─────────────────────
 * Single source of truth for role access.
 * Ref: BSS-KKKT-2026-003
 *
 * Why this file exists
 * ────────────────────
 * Role names used to be bare string literals scattered across ~20
 * authorize() calls and controller checks. A typo in one of them silently
 * denied everyone, and nothing described what a role was actually allowed
 * to touch. Every access decision now resolves through this matrix.
 *
 * Two dimensions, because the parish structure needs both:
 *
 *   role        — what kind of user this is (users.role)
 *   department  — which committee an `admin` belongs to (users.department)
 *
 * `admin` alone says nothing useful: a Milki admin sees assets, a Fedha
 * admin sees money, and neither should see the other's module. The
 * permission key for an admin is therefore `admin:<department>`.
 *
 * Member data is gated on three separate axes, not one:
 *
 *   access  — none | read | write | full       (what you may do)
 *   fields  — basic | leader | full | own      (which columns you see)
 *   scope   — own | group | all                (which rows you see)
 *
 * A group leader has write access, the leader field tier, and group scope.
 * A Fedha admin has read access, the basic field tier, and parish-wide
 * scope. Collapsing these into a single level is what produced the
 * original leak where /users/:id returned the full pastor column set to
 * anyone the route let through.
 */

// ── Roles — the exact set stored in users.role ──────────────────────────────
const ROLES = {
  SUPER_ADMIN:   'super_admin',    // Mchungaji, Katibu
  ADMIN:         'admin',          // scoped by department (below)
  MWEKA_HAZINA:  'mweka_hazina',   // Treasurer — finance only
  MHASIBU:       'mhasibu',        // Accountant
  AUDITOR:       'auditor',        // Read-only, always
  ELDER:         'elder',          // Mzee wa Kanisa
  GROUP_LEADER:  'group_leader',   // Kiongozi wa Jumuiya
  MUINJILISTI:   'muinjilisti',    // Evangelist
  MTHEOLOJIA:    'mtheolojia',     // Theologian
  PARISH_WORKER: 'parish_worker',  // Parish worker
  MEMBER:        'member',         // Msharika
};

const ROLE_LIST = Object.values(ROLES);

/**
 * Retired role names → their replacement.
 *
 * Migration 003 renamed pastor to super_admin. Every route file outside
 * routes/users.js still calls authorize('pastor', ...), and after the
 * migration no row holds that value — so the Mchungaji would be denied the
 * meetings, forms, announcements and projects modules the moment the
 * migration ran.
 *
 * authorize() translates through this map and warns once per name, so the
 * rest of the app keeps working while route files are migrated one at a
 * time. Delete an entry once no call site uses it; delete the map once the
 * warnings stop appearing at boot.
 */
const LEGACY_ROLES = {
  pastor: ROLES.SUPER_ADMIN,
};

/** Translate a possibly-retired role name. Unknown names pass through. */
function resolveLegacyRole(name) {
  return LEGACY_ROLES[name] || name;
}

// ── Departments — only meaningful when role === 'admin' ─────────────────────
const DEPARTMENTS = {
  MILKI:  'milki',    // Property & stewardship cttee (= Kamati ya Uwakili)
  TEHAMA: 'tehama',   // ICT
  FEDHA:  'fedha',    // Finance & Planning
  KATIBU: 'katibu',   // Katibu Msaidizi
};

const DEPARTMENT_LIST = Object.values(DEPARTMENTS);

// ── Modules — every gated area of the system ────────────────────────────────
const MODULES = {
  WASHARIKA:     'washarika',      // Member records
  AHADI_NUMBER:  'ahadi_number',   // Pledge number (field-level gate)
  SADAKA:        'sadaka',         // Offerings / uwakili contributions
  HUDUMA:        'huduma',         // Ministry participation
  FEDHA:         'fedha',          // Accounts, budgets, payments
  MALI:          'mali',           // Assets
  ARDHI:         'ardhi',          // Land & buildings
  MIRADI:        'miradi',         // Projects
  MIKATABA:      'mikataba',       // Contracts
  VITEGA_UCHUMI: 'vitega_uchumi',  // Investments
  VIKAO:         'vikao',          // Meetings & resolutions
  NYARAKA:       'nyaraka',        // Document register
  VIONGOZI:      'viongozi',       // Leaders & committees
  USAJILI:       'usajili',        // The member register: admitting, approving
  UWAKILI:       'uwakili',        // Pledge clearances: submit, then approve
  TEHAMA:        'tehama',         // Users, roles, backup, audit trail
  // Phone-verification register: who has proved their phone by OTP and can
  // therefore actually sign in. Its own module because the three keys the
  // parish named for it — Fedha na Mipango, Katibu Msaidizi, Super Admin —
  // match no existing one. usajili would have handed it to Tehama, and
  // tehama would have hidden it from Fedha.
  UTHIBITISHO:   'uthibitisho',
};

const MODULE_LIST = Object.values(MODULES);

// ── Access levels, ordered weakest to strongest ─────────────────────────────
const LEVELS = ['none', 'read', 'write', 'full'];
const RANK = LEVELS.reduce((acc, l, i) => { acc[l] = i; return acc; }, {});

// Which level an action needs
const ACTION_LEVEL = {
  read:   'read',
  list:   'read',
  create: 'write',
  update: 'write',
  write:  'write',
  delete: 'full',
  manage: 'full',
};

// ── Member field tiers ──────────────────────────────────────────────────────
// Column arrays, not SQL strings: memberColumns() filters ahadi_number out
// per role, which a baked string cannot do.
//
// No SQL comments inside these — they break MySQL when interpolated.
const FIELD_TIERS = {
  // Everything. Super Admin, and any member viewing their own record.
  full: [
    'u.id', 'u.ahadi_number', 'u.namba_ya_usharika',
    'u.full_name', 'u.email', 'u.role', 'u.phone',
    'u.avatar', 'u.profile_photo_url',
    'u.is_active', 'u.created_at', 'u.member_since',
    'u.gender', 'u.date_of_birth', 'u.place_of_birth', 'u.member_status',
    'u.marital_status', 'u.marriage_type', 'u.marriage_date', 'u.marriage_place',
    'u.spouse_name', 'u.spouse_phone', 'u.cohabiting_partner_name',
    'u.occupation', 'u.workplace', 'u.education', 'u.profession',
    'u.willing_to_volunteer',
    'u.jumuiya', 'u.block_no', 'u.area_name',
    'u.neighbour_member_name', 'u.neighbour_member_phone',
    'u.elder_name', 'u.elder_phone', 'u.previous_church',
    'u.is_baptized', 'u.baptism_date',
    'u.is_confirmed', 'u.confirmation_date',
    'u.takes_communion',
    'u.cv_url',
    // FIELD_TIERS.full: add
'u.is_student', 'u.school_name', 'u.student_until',
'u.pledge_holder_id', 'u.claimed_ahadi',


  ],

  // Pastoral tier. Carried over from LEADER_COLUMNS (BSS-KKKT-2026-001):
  // no email, no marriage detail, no spouse phone, no education, no CV.
  // Elder keeps ahadi_number; group_leader has it filtered out.
  leader: [
    'u.id', 'u.ahadi_number', 'u.namba_ya_usharika',
    'u.full_name', 'u.role', 'u.phone',
    'u.avatar', 'u.profile_photo_url',
    'u.is_active', 'u.created_at',
    'u.gender', 'u.member_status',
    'u.occupation', 'u.workplace',
    'u.jumuiya', 'u.block_no', 'u.area_name',

    // FIELD_TIERS.leader and FIELD_TIERS.basic: add
'u.is_student', 'u.pledge_holder_id',


  ],

  // Administrative tier — the four fields named in the role spec, plus id
  // and area_name so a record can be identified and located.
  basic: [
    'u.id', 'u.ahadi_number', 'u.namba_ya_usharika',
    'u.full_name', 'u.phone',
    'u.jumuiya', 'u.area_name',
    'u.is_student', 'u.pledge_holder_id',
  ],
};

// `own` is the full tier restricted to one row, not a tier of its own.
FIELD_TIERS.own = FIELD_TIERS.full;

// ── Shorthand builders for the matrix ───────────────────────────────────────
const noMembers = { access: 'none', fields: 'basic', scope: 'own' };

function members(access, fields, scope) {
  return { access, fields, scope };
}

function allModulesFull() {
  return MODULE_LIST.reduce((acc, m) => { acc[m] = 'full'; return acc; }, {});
}

// ── THE MATRIX ──────────────────────────────────────────────────────────────
// Keys are permission keys: a role name, or `admin:<department>`.
// Modules absent from a role's map default to 'none'.
const MATRIX = {

  // Mchungaji, Katibu — everything.
  [ROLES.SUPER_ADMIN]: {
    label: 'Super Admin',
    holders: 'Mchungaji, Katibu',
    readOnly: false,
    members: members('full', 'full', 'all'),
    modules: allModulesFull(),
  },

  // Milki / Kamati ya Uwakili — Mwenyekiti + Katibu.
  // Property, land, projects and the contracts attached to them.
  'admin:milki': {
    label: 'Admin — Milki (Kamati ya Uwakili)',
    holders: 'Mwenyekiti, Katibu',
    readOnly: false,
    members: members('read', 'basic', 'all'),
    modules: {
      // ── Why an admin writes the pledge number but not the name ──────────
      // The parish role spec lists namba ya ahadi under Admin's Personal
      // Details, and BSS-KKKT-2026-007 made that a write: every admin
      // department may ISSUE or CORRECT a pledge number, including the three
      // whose member access is otherwise read-only.
      //
      // That asymmetry is deliberate, not an oversight. members() above stays
      // at 'read', so Milki, Tehama and Katibu Msaidizi still cannot touch a
      // name, phone or address. ahadi_number is the one field they may write
      // on a record they may only read, and userController.updateUser gates it
      // on this key alone — see the note above canWriteAhadi there.
      //
      // Row scope still applies: an admin reaches a member through
      // reachMember() first, so 'all' here is what makes it parish-wide, not
      // this line.
      [MODULES.AHADI_NUMBER]:  'write',
      [MODULES.MALI]:          'full',
      [MODULES.ARDHI]:         'full',
      [MODULES.MIRADI]:        'full',
      [MODULES.MIKATABA]:      'full',
      [MODULES.VITEGA_UCHUMI]: 'read',
      [MODULES.NYARAKA]:       'write',
      [MODULES.VIKAO]:         'read',
    },
  },

  // Tehama — Mwenyekiti + Katibu. System administration, not parish data.
  'admin:tehama': {
    label: 'Admin — Tehama (ICT)',
    holders: 'Mwenyekiti, Katibu',
    readOnly: false,
    members: members('read', 'basic', 'all'),
    modules: {
      // 'write' per BSS-KKKT-2026-007 — see the note on admin:milki above.
      [MODULES.AHADI_NUMBER]: 'write',
      [MODULES.TEHAMA]:       'full',
      [MODULES.NYARAKA]:      'read',
      [MODULES.VIKAO]:        'read',
      // ICT administers accounts, which includes activating them.
      [MODULES.USAJILI]:      'write',
    },
  },

  // Fedha na Mipango — Mwenyekiti + Mtunza Hazina.
  'admin:fedha': {
    label: 'Admin — Fedha na Mipango',
    holders: 'Mwenyekiti, Mtunza Hazina',
    readOnly: false,
    members: members('read', 'leader', 'all'),
    modules: {
      [MODULES.AHADI_NUMBER]:  'write',
      [MODULES.SADAKA]:        'full',
      [MODULES.FEDHA]:         'full',
      [MODULES.MIRADI]:        'write',
      [MODULES.MIKATABA]:      'write',
      [MODULES.VITEGA_UCHUMI]: 'full',
      [MODULES.NYARAKA]:       'write',
      [MODULES.VIKAO]:         'read',
      // Authorises the clearances elders submit. The parish asked for this to
      // sit with Fedha na Mipango ALONE — not with the Treasurer or the
      // Accountant, who may confirm an ordinary payment but not one of these.
      //
      // That is why clearances are a module of their own rather than part of
      // sadaka: whoever records the money must not be able to authorise it,
      // and the authorising step has exactly one owner.
      [MODULES.UWAKILI]:       'full',
      // Read-only, and read-only is the whole grant — see the note on
      // admin:katibu below for why this register has no write action at all.
      [MODULES.UTHIBITISHO]:   'read',
    },
  },

  // Katibu Msaidizi — minutes and the document register. No finance,
  // no assets: "stick to only allowed access".
  'admin:katibu': {
    label: 'Admin — Katibu Msaidizi',
    holders: 'Katibu Msaidizi',
    readOnly: false,
    members: members('read', 'basic', 'all'),
    modules: {
      // 'write' per BSS-KKKT-2026-007 — see the note on admin:milki above.
      [MODULES.AHADI_NUMBER]: 'write',
      [MODULES.VIKAO]:        'full',
      [MODULES.NYARAKA]:      'write',
      [MODULES.VIONGOZI]:     'read',
      [MODULES.HUDUMA]:       'read',
      // Admitting a member to the register is the Katibu's function, and the
      // Katibu Msaidizi deputises for him.
      [MODULES.USAJILI]:      'write',
      // Who can actually sign in. The Katibu keeps the register, so he is the
      // one who chases the members whose phone has never been verified.
      //
      // ⚠ 'read' — NEVER 'write' or 'full', for this key or any other.
      // There is no write action to grant: see the warning at the head of
      // controllers/verificationController.js. Triggering an OTP resets the
      // member's PASSWORD before anything is verified, so a "resend" button
      // on this screen would let its holder lock any member out of their own
      // account and post them a new password by SMS. The register is a
      // report. Keep it one.
      [MODULES.UTHIBITISHO]:  'read',
    },
  },

  // Mweka Hazina — finance only, per the PDF. Basic member read is
  // included because an offering cannot be recorded against nobody.
  [ROLES.MWEKA_HAZINA]: {
    label: 'Mweka Hazina',
    holders: 'Treasurer',
    readOnly: false,
    members: members('read', 'basic', 'all'),
    modules: {
      [MODULES.AHADI_NUMBER]: 'write',
      [MODULES.SADAKA]:       'full',
      [MODULES.FEDHA]:        'full',
      // Read-only on projects and contracts: the treasurer pays against
      // them and must be able to see what is owed, without being able to
      // alter the contract that creates the obligation.
      [MODULES.MIRADI]:       'read',
      [MODULES.MIKATABA]:     'read',
    },
  },

  // Mhasibu — projects, offerings, basic member data.
  [ROLES.MHASIBU]: {
    label: 'Mhasibu',
    holders: 'Accountant',
    readOnly: false,
    members: members('read', 'basic', 'all'),
    modules: {
      [MODULES.AHADI_NUMBER]: 'write',
      [MODULES.SADAKA]:       'full',
      [MODULES.MIRADI]:       'write',
      [MODULES.FEDHA]:        'read',
    },
  },

  // Auditor — read-only everywhere, enforced by the readOnly flag below
  // as well as by these levels. Mali + miradi + mikataba per the PDF,
  // plus the document register that evidences them.
  [ROLES.AUDITOR]: {
    label: 'Auditor',
    holders: 'Auditor',
    readOnly: true,
    members: members('none', 'basic', 'own'),
    modules: {
      [MODULES.MALI]:          'read',
      [MODULES.ARDHI]:         'read',
      [MODULES.MIRADI]:        'read',
      [MODULES.MIKATABA]:      'read',
      [MODULES.VITEGA_UCHUMI]: 'read',
      [MODULES.NYARAKA]:       'read',
    },
  },

  // Mzee wa Kanisa — his own jumuiya, no offerings. Keeps ahadi_number.
  [ROLES.ELDER]: {
    label: 'Mzee wa Kanisa',
    holders: 'Church Elder',
    readOnly: false,
    members: members('write', 'leader', 'group'),
    // Parish-wide for meetings AND for pledge clearances. His MEMBER scope
    // stays 'group', so without these overrides he would silently lose both.
    //
    //   VIKAO   — BSS-KKKT-2026-006 grouped the elder with the pastor as a
    //             full meeting manager, above the group leader.
    //
    //   UWAKILI — the parish decided this on 2026-12-03, against live data.
    //             KKKT DMP Yombo has 1057 members across many jumuiya and
    //             TWO active elders: Bari Kaneno (Minazi Mirefu Migombani)
    //             and Petro Mwamba (Jumuiya ya Neema). Scoped to their own
    //             jumuiya they could reach almost nobody — a member in
    //             Kiwalani was unreachable by either, so every lookup
    //             answered "not found" and the feature was unusable.
    //
    // ⚠ This widens WHOSE pledges an elder may record against. It does NOT
    // widen what he sees of them: the lookup still returns the ahadi number
    // and the pledge only — no name, phone, address or jumuiya — and he still
    // holds no sadaka grant. Fedha still authorises every entry.
    //
    // TO REVERT to jumuiya-only, delete MODULES.UWAKILI from this line. That
    // is the whole change; the clearance controller reads moduleScope() and
    // needs no edit. Do it once there is an elder account per jumuiya, each
    // with their jumuiya set — otherwise collection stops dead for every
    // community that has no elder of its own.
    scopes: {
      [MODULES.VIKAO]:   'all',
      [MODULES.UWAKILI]: 'all',
    },
    modules: {
      [MODULES.AHADI_NUMBER]: 'read',
      [MODULES.HUDUMA]:       'read',
      // ⚠ JUDGEMENT CALL. The parish role spec says nothing about vikao, and
      // BSS-KKKT-2026-006 gave elders full meeting CRUD and group leaders CRUD
      // over their own jumuiya's meetings. Running meetings is what these roles
      // do, so the grant is preserved rather than silently withdrawn — but at
      // 'write', not 'full': deleting a meeting or a resolution destroys the
      // minutes record, which belongs with the Katibu. Row scope (church-level
      // vs own jumuiya) comes from members.scope below, so a group leader still
      // only reaches their own.
      [MODULES.VIKAO]:        'write',
      // Submit pledge clearances for members of his own jumuiya — 'write',
      // never 'full': he records, Fedha authorises.
      //
      // Note what he STILL does not hold: no sadaka grant at all. So no
      // campaign totals, no reports, no other member's payment history, and
      // no member record beyond what the PII-free ahadi lookup returns. The
      // parish rule "Elder = Not Sadaka" survives — this is a narrow
      // submit-for-approval capability, not access to the offerings module.
      //
      // Row scope is PARISH-WIDE, set on the scopes line above — see the note
      // there for why, and for how to narrow it back to one jumuiya.
      [MODULES.UWAKILI]:      'write',
    },
  },

  // Kiongozi wa Jumuiya — his own jumuiya, no offerings, no ahadi number.
  [ROLES.GROUP_LEADER]: {
    label: 'Kiongozi wa Jumuiya',
    holders: 'Group Leader',
    readOnly: false,
    members: members('write', 'leader', 'group'),
    modules: {
      [MODULES.HUDUMA]: 'read',
      [MODULES.VIKAO]:  'write',   // see the note on ELDER above
    },
  },

  // Pastoral staff — parish-wide member read, nothing financial.
  // Three distinct roles, one permission bundle: kept separate so the
  // audit trail records who acted, not just what they were allowed to do.
  [ROLES.MUINJILISTI]: {
    label: 'Muinjilisti',
    holders: 'Evangelist',
    readOnly: false,
    members: members('read', 'leader', 'all'),
    modules: { [MODULES.HUDUMA]: 'read' },
  },

  [ROLES.MTHEOLOJIA]: {
    label: 'Mtheolojia',
    holders: 'Theologian',
    readOnly: false,
    members: members('read', 'leader', 'all'),
    modules: { [MODULES.HUDUMA]: 'read' },
  },

  [ROLES.PARISH_WORKER]: {
    label: 'Parish Worker',
    holders: 'Parish Worker',
    readOnly: false,
    members: members('read', 'leader', 'all'),
    modules: { [MODULES.HUDUMA]: 'read' },
  },

  // Msharika — own record, own pledge, own dependants.
  //
  // SADAKA read is own-records-only: the row scope for offerings lives in
  // pledgeController, which filters to req.user.id for members. The matrix
  // cannot express it, because sadaka rows are not member rows.
  //
  // MIRADI read keeps the project list and progress photos visible, which
  // is what the old projectRoutes allowed. Contracts, payments and
  // documents are NOT included — see the note in projectRoutes.js.
  [ROLES.MEMBER]: {
    label: 'Msharika',
    holders: 'Member',
    readOnly: false,
    members: members('write', 'own', 'own'),
    modules: {
      // 'read', NOT 'write', and that is correct even though a member may now
      // type their own pledge number in on the profile screen.
      //
      // This module is a FIELD gate: can() takes no target, so 'write' here
      // would read as "a member may write pledge numbers" with nothing to say
      // whose. Writing your OWN is a row question, and rows are resolved by
      // reachMember(). So the self case lives in userController.updateUser,
      // one line, and it covers every role at once — a muinjilisti and a
      // kiongozi wa jumuiya can also fill in their own card number, which
      // bumping this key would not have given them.
      [MODULES.AHADI_NUMBER]: 'read',
      [MODULES.SADAKA]:       'read',
      [MODULES.MIRADI]:       'read',
      // Read-only on meetings, scoped to church-level plus the jumuiya and
      // ministries they actually belong to — BSS-KKKT-2026-006's member tier.
      [MODULES.VIKAO]:        'read',
    },
  },
};

// ── Resolution ──────────────────────────────────────────────────────────────
//
// ⚠ A USER MAY HOLD MORE THAN ONE ROLE (BSS-KKKT-2026-027)
// ───────────────────────────────────────────────────────
// At KKKT DMP Yombo one person is often two things: the Mweka Hazina is also
// a Mzee wa Kanisa, the Katibu Msaidizi also runs a jumuiya. So a caller
// resolves to a SET of permission keys, and every answer below is the union
// across them.
//
// Where the roles live:
//
//   users.role + users.department   the PRIMARY role. Still single, still
//                                   what the UI shows, still in every token.
//   user_roles                      additional (role, department) pairs,
//                                   added by migration 14.
//
// The primary is ALWAYS part of the set, read straight off the token and
// never from the join table. A missing user_roles row can therefore lose
// somebody an extra role; it can never lose them the one they already had.
//
// Union rules, and why each is what it is:
//
//   module level   the HIGHEST any held grant allows, after that grant's own
//                  read-only cap has been applied to it.
//   member access  the highest, same way.
//   member scope   the widest (own < group < all).
//   member fields  the widest — EXCEPT 'own'. See the warning on
//                  pickFields(); this one is a leak if you get it wrong.
//   read-only      only when EVERY held grant is read-only. The Auditor is
//                  the only such grant, and canCombine() below refuses to
//                  pair it with anything, so in practice an auditor holds
//                  exactly one role and behaves exactly as before.
//
// For a single-role caller every function here returns precisely what it
// returned before multi-role existed. smoke/multirole.js proves that against
// the pre-change file, key by key and module by module, rather than asserting
// it in a comment.

/** One permission key from a (role, department) pair, or null if it is not one. */
function keyFor(role, department) {
  if (!role) return null;
  if (role !== ROLES.ADMIN) return MATRIX[role] ? role : null;
  // An admin with no department resolves to null and is denied everything —
  // the safe direction for a half-configured account.
  if (!department) return null;
  const key = `admin:${department}`;
  return MATRIX[key] ? key : null;
}

/**
 * The PRIMARY permission key — users.role + users.department.
 *
 * Kept for display, logging and anything that means "what is this person,
 * principally". For an access decision use permissionKeys() or can(): this
 * one does not see a secondary role, and a check written on it would miss a
 * super_admin who holds it as their second role.
 */
function permissionKey(user) {
  return keyFor(user && user.role, user && user.department);
}

/**
 * EVERY permission key this user holds, primary first, de-duplicated.
 *
 * `user.roles` is the extra set carried on the token as
 * [{ role, department }, ...]. A bare string is accepted too, so a caller
 * that stored ['elder'] still resolves.
 */
function permissionKeys(user) {
  if (!user) return [];
  const keys = [];
  const seen = new Set();

  const add = (role, department) => {
    const k = keyFor(role, department);
    if (k && !seen.has(k)) { seen.add(k); keys.push(k); }
  };

  // Primary first, and unconditionally.
  add(user.role, user.department);

  const extra = Array.isArray(user.roles) ? user.roles : [];
  for (const entry of extra) {
    if (!entry) continue;
    if (typeof entry === 'string') add(entry, null);
    else add(entry.role, entry.department ?? entry.dept ?? null);
  }
  return keys;
}

/** True when this user holds `key` as any of their roles, primary or not. */
function hasKey(user, key) {
  return permissionKeys(user).includes(key);
}

/**
 * ALL ACCESS, however it is held.
 *
 * A handful of rules are keyed on being the Mchungaji rather than on holding
 * a module, because what they guard is the power to grant power: editing
 * somebody's role, deleting an account. Those call sites used to read
 * `req.user.role === ROLES.SUPER_ADMIN`, which sees only the primary role and
 * would refuse a Katibu who holds super_admin as a second role.
 */
function isSuperAdmin(user) {
  return hasKey(user, ROLES.SUPER_ADMIN);
}

function grantFor(user) {
  const key = permissionKey(user);
  return key ? MATRIX[key] : null;
}

/** Every grant this user holds. */
function grantsFor(user) {
  return permissionKeys(user).map(k => MATRIX[k]).filter(Boolean);
}

/**
 * What ONE grant allows on a module, after its own read-only cap.
 *
 * The cap is applied per grant, not to the union, so an Auditor's read-only
 * can never hold down a level that a different role granted. (It cannot
 * arise today — canCombine refuses the pairing — but the arithmetic has to
 * be right before the policy is relaxed, not after.)
 */
function grantLevel(grant, module) {
  const level = grant.modules[module] || 'none';
  if (grant.readOnly && RANK[level] > RANK.read) return 'read';
  return level;
}

/** Access level a user holds on a module — the best of all their roles. */
function levelFor(user, module) {
  let best = 'none';
  for (const grant of grantsFor(user)) {
    const level = grantLevel(grant, module);
    if (RANK[level] > RANK[best]) best = level;
  }
  return best;
}

/**
 * can(user, module, action) — the only question callers should ask.
 * action: read | list | create | update | write | delete | manage
 */
function can(user, module, action = 'read') {
  const needed = ACTION_LEVEL[action];
  if (!needed) throw new Error(`Unknown action: ${action}`);
  const grants = grantsFor(user);
  if (!grants.length) return false;
  // A read-only ACCOUNT — every role read-only — can never write.
  if (isReadOnly(user) && RANK[needed] > RANK.read) return false;
  return RANK[levelFor(user, module)] >= RANK[needed];
}

// Field tiers and row scopes, weakest first, so a union can compare them.
const FIELD_RANK = { basic: 0, leader: 1, full: 2, own: 2 };
const SCOPE_RANK = { own: 0, group: 1, all: 2 };

/**
 * ⚠ THE FIELD TIER UNION IS NOT A PLAIN MAXIMUM.
 *
 * FIELD_TIERS.own IS FIELD_TIERS.full — every column — and it is safe only
 * because the roles that carry it also carry scope 'own', so it is one row:
 * your own. getUser(), getProfile() and updateUser() reach it through an
 * explicit override that forces role MEMBER for the self case.
 *
 * Take a plain maximum and a member who is ALSO a Mzee wa Kanisa resolves to
 * fields 'own' (rank 2, beating 'leader') and scope 'group' (beating 'own') —
 * so the elder would read the FULL column set, marriage detail, spouse phone
 * and all, for every member of his jumuiya. The parish spec gives him the
 * leader tier precisely so he does not.
 *
 * So 'own' never wins a union. It is the answer only when it is the ONLY
 * answer, which is the plain-member case it was written for.
 */
function pickFields(tiers) {
  const real = tiers.filter(t => t !== 'own');
  const pool = real.length ? real : tiers;
  return pool.reduce(
    (best, t) => (FIELD_RANK[t] > FIELD_RANK[best] ? t : best),
    pool[0]
  );
}

/** Member-record access: { access, fields, scope } plus derived booleans. */
function memberView(user) {
  const grants = grantsFor(user);
  if (!grants.length) return { ...noMembers, canRead: false, canWrite: false, canDelete: false };

  let access = 'none';
  const tiers  = [];
  let scope = 'own';

  for (const grant of grants) {
    let a = grant.members.access;
    if (grant.readOnly && RANK[a] > RANK.read) a = 'read';
    if (RANK[a] > RANK[access]) access = a;

    // A grant that cannot READ members contributes neither columns nor rows.
    // The Auditor is members('none', 'basic', 'own'); a future grant with no
    // access but a wide tier would otherwise widen everyone it is paired with.
    if (RANK[a] >= RANK.read) {
      tiers.push(grant.members.fields);
      if (SCOPE_RANK[grant.members.scope] > SCOPE_RANK[scope]) scope = grant.members.scope;
    }
  }

  const fields = tiers.length ? pickFields(tiers) : 'basic';

  return {
    access, fields, scope,
    canRead:   RANK[access] >= RANK.read,
    canWrite:  RANK[access] >= RANK.write,
    canDelete: RANK[access] >= RANK.full,
  };
}

/**
 * Row scope for a MODULE, which is not always the caller's member scope.
 *
 * Member scope answers "whose records may you see". For most modules that is
 * the right answer too, because a module row is reached through the member it
 * belongs to. But the two can legitimately differ: a Mzee wa Kanisa manages
 * the members of his own jumuiya, yet BSS-KKKT-2026-006 had him managing
 * meetings parish-wide. Deriving one from the other silently narrowed him.
 *
 * So a grant may carry `scopes` to override a single module:
 *
 *     [ROLES.ELDER]: {
 *       members: members('write', 'leader', 'group'),
 *       scopes:  { [MODULES.VIKAO]: 'all' },     // parish-wide meetings
 *       modules: { [MODULES.VIKAO]: 'write' },
 *     }
 *
 * Across several roles it is the widest scope among the grants that actually
 * HOLD the module. A role that does not hold it has no opinion about whose
 * rows you may see through it — counting its member scope would widen the
 * module on the strength of a grant that cannot open it at all.
 */
function moduleScope(user, module) {
  const grants = grantsFor(user);
  if (!grants.length) return 'own';

  let best = null;
  for (const grant of grants) {
    if (grantLevel(grant, module) === 'none') continue;
    const scope = (grant.scopes && grant.scopes[module]) || grant.members.scope;
    if (best === null || SCOPE_RANK[scope] > SCOPE_RANK[best]) best = scope;
  }

  // No held grant: fall back to the member scope, as before.
  return best === null ? memberView(user).scope : best;
}

/**
 * SQL column list for the member records this user may see, with
 * ahadi_number stripped for roles that are not allowed it.
 * Returns a string ready to interpolate after SELECT.
 */
function memberColumns(user) {
  const view = memberView(user);
  if (!view.canRead) return null;

  let cols = FIELD_TIERS[view.fields] || FIELD_TIERS.basic;
 // memberColumns(): extend the existing ahadi filter, so a role that
// can't see pledge numbers can't see a claimed one either
if (!can(user, MODULES.AHADI_NUMBER, 'read')) {
  cols = cols.filter(c => c !== 'u.ahadi_number' && c !== 'u.claimed_ahadi');
}
  
  return cols.join(', ');
}

/** True when EVERY role this user holds is read-only. */
function isReadOnly(user) {
  const grants = grantsFor(user);
  if (!grants.length) return false;
  return grants.every(g => Boolean(g.readOnly));
}

/**
 * Which role combinations the parish allows.
 *
 * ⚠ The Auditor may not be combined with anything (BSS-KKKT-2026-027).
 * Its independence is the point of the role: an auditor who also holds a
 * writing grant is no longer auditing at arm's length, and the union would
 * hand them that grant in full. Rather than resolve it one way or the other
 * and leave the parish to discover which, the combination is refused where
 * it would be created.
 *
 * To allow it, delete this function's auditor branch — the union arithmetic
 * above already handles it correctly and caps the auditor's OWN grants at
 * read while letting the other role write.
 *
 * @returns {{ ok: true } | { ok: false, reason: string }}
 */
function canCombine(keys) {
  const list = [...new Set(keys)].filter(Boolean);
  if (list.length <= 1) return { ok: true };

  if (list.includes(ROLES.AUDITOR)) {
    return {
      ok: false,
      reason: 'The Auditor role cannot be combined with another role. ' +
              'An auditor reviews the work of others and must not also be ' +
              'able to change it. Assign a different role instead.',
    };
  }
  return { ok: true };
}

/**
 * The caller's resolved grant, as plain JSON for the browser.
 *
 * Sent by GET /api/auth/me so the frontend can decide what to render without
 * reimplementing this matrix. That matters: a client-side copy of the rules
 * drifts from the server's the first time one is edited and the other is not,
 * and the drift shows up as a menu item that 403s when clicked. The client
 * gets the resolved answer, not the rules.
 *
 * Levels only — no column lists. Which FIELDS a caller sees stays server-side;
 * the client is told the tier name so it can pick a table layout, and nothing
 * more. Never treat this as a security boundary: it decides what to DRAW. The
 * server re-checks every request regardless of what the client believes.
 */
function serializeGrant(user) {
  const grants = grantsFor(user);

  if (!grants.length) {
    return {
      key: null, keys: [], labels: [], label: null, readOnly: true,
      members: { access: 'none', fields: 'basic', scope: 'own',
                 canRead: false, canWrite: false, canDelete: false },
      modules: {},
      scopes: {},
      isSuperAdmin: false,
    };
  }

  const keys = permissionKeys(user);
  const view = memberView(user);

  // Every module the caller holds at better than 'none', with its level.
  // Absent keys mean no access — the client treats a missing key as denied.
  const modules = {};
  for (const m of MODULE_LIST) {
    const level = levelFor(user, m);
    if (level !== 'none') modules[m] = level;
  }

  // Only the modules whose row scope differs from members.scope, resolved
  // across every held role rather than copied off one grant.
  const scopes = {};
  for (const m of MODULE_LIST) {
    if (!modules[m]) continue;
    const scope = moduleScope(user, m);
    if (scope !== view.scope) scopes[m] = scope;
  }

  return {
    // The PRIMARY key and label, for the identity strip.
    key:    permissionKey(user),
    label:  (MATRIX[keys[0]] || {}).label || null,
    // Every key held, so the client can show "Mweka Hazina · Mzee wa Kanisa"
    // rather than silently presenting one of two true answers.
    keys,
    labels: keys.map(k => (MATRIX[k] || {}).label).filter(Boolean),
    readOnly: isReadOnly(user),
    isSuperAdmin: isSuperAdmin(user),
    members: {
      access:    view.access,
      fields:    view.fields,
      scope:     view.scope,
      canRead:   view.canRead,
      canWrite:  view.canWrite,
      canDelete: view.canDelete,
    },
    modules,
    scopes,
  };
}

/** Every permission key, for admin UIs and for seeding. */
function allKeys() {
  return Object.keys(MATRIX);
}

/** Human-readable grant summary, for an admin screen or a startup log. */
function describe(key) {
  const grant = MATRIX[key];
  if (!grant) return null;
  return {
    key,
    label: grant.label,
    holders: grant.holders,
    readOnly: grant.readOnly,
    members: grant.members,
    modules: Object.entries(grant.modules).map(([m, l]) => `${m}:${l}`),
  };
}

module.exports = {
  ROLES, ROLE_LIST,
  DEPARTMENTS, DEPARTMENT_LIST,
  MODULES, MODULE_LIST,
  LEVELS, FIELD_TIERS, MATRIX,
  LEGACY_ROLES, resolveLegacyRole,
  permissionKey, permissionKeys, keyFor, hasKey, isSuperAdmin, canCombine,
  levelFor, can,
  memberView, memberColumns, moduleScope, isReadOnly,
  serializeGrant,
  allKeys, describe,
};