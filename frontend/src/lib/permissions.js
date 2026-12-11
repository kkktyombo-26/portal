/**
 * lib/permissions.js
 * ──────────────────
 * Client-side reader for the grant the server sends from GET /api/auth/me.
 * Ref: BSS-KKKT-2026-003
 *
 * This file holds NO RULES. It reads the resolved answers the server already
 * computed (config/permissions.js, serializeGrant) and exposes them to
 * components. A second copy of the matrix in the browser drifts out of step
 * with the server's the first time one is edited and the other is not, and
 * the drift shows up as a menu item that 403s when clicked — so the only
 * things duplicated here are module NAMES, which are just object keys.
 *
 * ⚠ This decides what to DRAW, never what is allowed. The server re-checks
 * every request. Hiding a button is a courtesy to the user, not a security
 * boundary — treat a bypass of anything here as a cosmetic bug.
 *
 * Usage:
 *     const { access } = useAuth();
 *     if (access.can('sadaka', 'write')) { ...show the confirm button... }
 *     if (access.has('mali'))            { ...show the assets nav item...  }
 */

// Module keys, mirroring MODULES in config/permissions.js. Names only.
export const MODULES = {
  WASHARIKA:     'washarika',
  AHADI_NUMBER:  'ahadi_number',
  SADAKA:        'sadaka',
  HUDUMA:        'huduma',
  FEDHA:         'fedha',
  MALI:          'mali',
  ARDHI:         'ardhi',
  MIRADI:        'miradi',
  MIKATABA:      'mikataba',
  VITEGA_UCHUMI: 'vitega_uchumi',
  VIKAO:         'vikao',
  NYARAKA:       'nyaraka',
  VIONGOZI:      'viongozi',
  USAJILI:       'usajili',
  // UWAKILI was missing from this list while the sidebar gated on the bare
  // string 'uwakili'. It worked, because access.can() takes a string and
  // never consults this object — which is exactly why the omission went
  // unnoticed. Names only; the rules are all server-side.
  UWAKILI:       'uwakili',
  TEHAMA:        'tehama',
  UTHIBITISHO:   'uthibitisho',
};

/**
 * Bilingual role labels — all eleven roles.
 *
 * Lives here rather than in a component because more than one screen needs
 * them (the sidebar identity strip, the dashboard header) and two copies
 * drift: the first version of this map had four roles, so every role added
 * by migration 003 rendered as a raw slug like "mweka_hazina".
 */
export const ROLE_LABELS = {
  super_admin:   { en: 'Super Admin',   sw: 'Msimamizi Mkuu'       },
  admin:         { en: 'Admin',         sw: 'Msimamizi'            },
  mweka_hazina:  { en: 'Treasurer',     sw: 'Mweka Hazina'         },
  mhasibu:       { en: 'Accountant',    sw: 'Mhasibu'              },
  auditor:       { en: 'Auditor',       sw: 'Mkaguzi'              },
  elder:         { en: 'Elder',         sw: 'Mzee wa Kanisa'       },
  group_leader:  { en: 'Group Leader',  sw: 'Kiongozi wa Jumuiya'  },
  muinjilisti:   { en: 'Evangelist',    sw: 'Muinjilisti'          },
  mtheolojia:    { en: 'Theologian',    sw: 'Mtheolojia'           },
  parish_worker: { en: 'Parish Worker', sw: 'Mtumishi wa Usharika' },
  member:        { en: 'Member',        sw: 'Msharika'             },
};

/**
 * Role 'admin' says nothing on its own — a Milki admin and a Fedha admin are
 * the same role and must not read the same in the UI.
 */
export const DEPARTMENT_LABELS = {
  milki:  { en: 'Property',            sw: 'Milki'            },
  tehama: { en: 'ICT',                 sw: 'Tehama'           },
  fedha:  { en: 'Finance & Planning',  sw: 'Fedha na Mipango' },
  katibu: { en: 'Assistant Secretary', sw: 'Katibu Msaidizi'  },
};

/** "Admin — Fedha na Mipango", "Mweka Hazina", "Msharika". */
export function roleLabel(user, lang = 'en', fallback = null) {
  const role = ROLE_LABELS[user?.role]?.[lang];
  if (!role) return fallback ?? user?.role ?? '';

  const dept = user?.department ? DEPARTMENT_LABELS[user.department]?.[lang] : null;
  return dept ? `${role} — ${dept}` : role;
}

/**
 * Every role a person holds, as one line: "Mweka Hazina · Mzee wa Kanisa".
 * Ref: BSS-KKKT-2026-027
 *
 * Use this wherever an identity is shown. roleLabel() above names the
 * PRIMARY role only, and for someone the parish has deliberately given two,
 * showing one of them is showing half the truth — the Mweka Hazina who is
 * also a Mzee wa Kanisa should not have to wonder why he can see the
 * clearance screen.
 *
 * `extra` is the additional-roles array from GET /api/auth/me.
 */
export function allRoleLabels(user, extra = [], lang = 'en') {
  const seen = new Set();
  const out  = [];
  const push = (role, department) => {
    const key = `${role}:${department || ''}`;
    if (!role || seen.has(key)) return;
    seen.add(key);
    out.push(roleLabel({ role, department }, lang));
  };
  push(user?.role, user?.department);
  for (const r of Array.isArray(extra) ? extra : []) {
    if (typeof r === 'string') push(r, null);
    else push(r?.role, r?.department);
  }
  return out.filter(Boolean);
}

const LEVELS = ['none', 'read', 'write', 'full'];
const RANK = LEVELS.reduce((a, l, i) => { a[l] = i; return a; }, {});

const ACTION_LEVEL = {
  read: 'read', list: 'read',
  create: 'write', update: 'write', write: 'write',
  delete: 'full', manage: 'full',
};

/**
 * Retired role names, for the window after migration 003 in which a browser
 * still holds `church_user` from before it. The optimistic session restore in
 * useAuth reads that cached user, so without this a returning pastor renders
 * one frame as a role that no longer exists — any `role === 'pastor'` check
 * in a component passes, any `role === 'super_admin'` check fails, and the
 * menu flickers.
 *
 * Delete this once no cached session can predate the migration (after the
 * JWT TTL, JWT_EXPIRES_IN, has elapsed for everyone — 7d by default).
 */
const LEGACY_ROLES = { pastor: 'super_admin' };

/** Normalise a cached user object. Returns a new object; never mutates. */
export function normaliseCachedUser(user) {
  if (!user || !user.role) return user;
  const mapped = LEGACY_ROLES[user.role];
  if (!mapped) return user;
  return { ...user, role: mapped, _roleWasLegacy: true };
}

/**
 * Deny-everything grant. Used before /auth/me resolves and whenever the
 * server sends nothing usable, so the UI fails closed rather than briefly
 * rendering screens the user cannot open.
 */
const DENY_ALL = {
  key: null,
  label: null,
  readOnly: true,
  scopes: {},
  members: {
    access: 'none', fields: 'basic', scope: 'own',
    canRead: false, canWrite: false, canDelete: false,
  },
  modules: {},
};

/**
 * Wrap a serialized grant in the helpers components use.
 * Pass the `access` object from GET /api/auth/me, or null/undefined.
 */
export function createAccess(grant) {
  const g = grant && typeof grant === 'object'
    ? { ...DENY_ALL, ...grant, members: { ...DENY_ALL.members, ...(grant.members || {}) } }
    : DENY_ALL;

  const modules = g.modules || {};

  /** Level held on a module: none | read | write | full. */
  const level = (module) => modules[module] || 'none';

  /** The question components should ask. */
  const can = (module, action = 'read') => {
    const needed = ACTION_LEVEL[action];
    if (!needed) return false;
    if (g.readOnly && RANK[needed] > RANK.read) return false;
    return RANK[level(module)] >= RANK[needed];
  };

  /** Any access at all — for showing or hiding a nav item. */
  const has = (module) => level(module) !== 'none';

  /**
   * Row scope for a module: 'all' | 'group' | 'own'.
   *
   * Usually the caller's member scope, but a grant may override it per module
   * — an elder manages his own jumuiya's MEMBERS yet runs meetings
   * parish-wide. Use this, not memberScope, when deciding whether a specific
   * row is editable.
   */
  const scopeFor = (module) =>
    (g.scopes && g.scopes[module]) || g.members.scope;

  return {
    // Raw, for debugging and for passing on
    raw:        g,
    key:        g.key,
    label:      g.label,
    role:       g.role ?? null,
    department: g.department ?? null,
    readOnly:   Boolean(g.readOnly),

    // Member records are gated on three axes, not one
    members: g.members,
    memberFields: g.members.fields,   // full | leader | basic | own
    memberScope:  g.members.scope,    // all  | group  | own
    canReadMembers:   g.members.canRead,
    canWriteMembers:  g.members.canWrite,
    canDeleteMembers: g.members.canDelete,

    /**
     * Writes to OTHER people's records — a jumuiya's or the whole parish's.
     *
     * canWriteMembers alone is true for a plain member, because everyone may
     * edit their own profile. Use this for anything that administers people
     * rather than yourself (the Groups screen, bulk actions), or a member
     * gets a nav item to a screen that shows them one row: themselves.
     */
    canManageOthers: g.members.canWrite && g.members.scope !== 'own',

    /**
     * ALL ACCESS — the Mchungaji and the Katibu (BSS-KKKT-2026-002).
     *
     * ⚠ This one IS an identity check, not a module check, and deliberately
     * so. A handful of server rules are keyed on being super_admin rather
     * than on holding a module, because the thing they guard is the power to
     * grant power:
     *
     *   • editing a user's role or department (userController.updateUser)
     *   • DELETE /api/users/:id            (routes/users.js requireSuperAdmin)
     *
     * admin:tehama is excluded from both on purpose — a role you can edit is
     * a role you can escalate, and ICT holding that key would defeat the
     * separation of Fedha from Milki. There is no module to test for these,
     * so the client mirrors the server's own test. Use this flag rather than
     * writing `access.role === 'super_admin'` at a call site, so there is one
     * spelling of it to find and change.
     *
     * For anything that is about reaching people rather than granting power,
     * use canManageOthers or can(module, action) instead.
     */
    // ⚠ Taken from the SERVER'S answer, not re-derived here
    // (BSS-KKKT-2026-027). `g.role === 'super_admin'` reads the primary role
    // only, so a Katibu who holds super_admin as a second role rendered
    // without the controls the server would in fact have allowed them —
    // the UI and the API disagreeing, which is the whole thing this file
    // exists to prevent. The fallback keeps a pre-027 server working.
    isSuperAdmin: typeof g.isSuperAdmin === 'boolean'
      ? g.isSuperAdmin
      : (g.keys ? g.keys.includes('super_admin') : g.role === 'super_admin'),

    /** Every permission key held, primary first. */
    keys:   Array.isArray(g.keys)   ? g.keys   : (g.key ? [g.key] : []),
    /** Their labels, for an identity strip that must not pick one of two truths. */
    labels: Array.isArray(g.labels) ? g.labels : (g.label ? [g.label] : []),
    /** True when the parish has given this person more than one role. */
    hasManyRoles: Array.isArray(g.keys) && g.keys.length > 1,

    level,
    can,
    has,
    scopeFor,

    /** True once a real grant has arrived — use to defer rendering. */
    loaded: Boolean(grant && typeof grant === 'object'),
  };
}

export const DENY_ALL_ACCESS = createAccess(null);