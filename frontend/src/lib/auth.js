/**
 * lib/auth.js
 * ───────────
 * Client-side session storage. Ref: BSS-KKKT-2026-003
 *
 * This file used to hold role helpers as well. They are gone, and the
 * replacements are listed below — a REMOVED export is a build error you can
 * see, whereas a kept-but-wrong one silently denies people, which is how
 * `canManageGroups` came to return false for the entire parish.
 *
 * ── REMOVED, and what to use instead ──────────────────────────────────────
 *
 *   canManageMembers(role)     → access.canReadMembers
 *   canBroadcast(role)         → access.can('tehama', 'read')
 *   canManageContent(role)     → access.can('tehama', 'write')
 *   canManageSocialMedia(role) → access.can('tehama', 'write')
 *   canManageGroups(role)      → access.canManageOthers
 *   hasRole(...roles)          → access.can(module, action) / access.has(module)
 *
 * `access` comes from useAuth(); see lib/permissions.js. Each of those five
 * helpers tested role NAMES, and after migration 003 none of their lists
 * matched super_admin. canManageGroups was `role === 'pastor'`, so it had
 * already been false for everybody.
 *
 *   ROLE_HIERARCHY             → deleted, with no replacement
 *
 * That one is not a bug to fix, it is a model that no longer describes the
 * parish. It ranked pastor 4 > elder 3 > group_leader 2 > member 1. But
 * admin:fedha and admin:milki are PEERS with disjoint access — neither
 * outranks the other — and an auditor outranks nobody while being able to
 * read assets a group leader cannot. A single ladder cannot express that.
 * Any `ROLE_HIERARCHY[user.role] >= ROLE_HIERARCHY.elder` was also returning
 * `undefined >= 3`, i.e. false, for every role added by 003. Ask what someone
 * may DO, not where they sit.
 */

import { normaliseCachedUser, ROLE_LABELS } from './permissions';

// Every key the session owns. Listed once so clearing cannot miss one —
// `church_access` was added for the cached grant and an earlier version of
// clearAuth did not know about it, leaving a stale grant behind after logout.
const SESSION_KEYS = ['church_token', 'church_user', 'church_access'];

const hasStorage = () => typeof window !== 'undefined' && !!window.localStorage;

/**
 * Persist the session.
 *
 * Wrapped because localStorage.setItem THROWS in Safari private browsing and
 * when the quota is exceeded. login() calls this straight after a successful
 * request, so an unguarded throw made a sign-in look like it had failed when
 * the server had already accepted the credentials and handed over a token.
 * Returns false when the write did not stick, so a caller can warn.
 */
export const setAuth = (token, user) => {
  if (!hasStorage()) return false;
  try {
    localStorage.setItem('church_token', token);
    localStorage.setItem('church_user', JSON.stringify(user));
    return true;
  } catch (err) {
    console.warn('[auth] could not persist session:', err?.message);
    return false;
  }
};

/**
 * Read the session back.
 *
 * ⚠ The JSON.parse here was unguarded. A truncated or tampered
 * `church_user` made this throw — and AuthProvider calls it during its mount
 * effect, outside any try/catch, so the whole app crashed to an error
 * boundary. The user could not even reach the login page to clear it: a hard
 * lock fixable only by wiping site data by hand. A corrupt value is now
 * treated as no session, which is recoverable by signing in again.
 *
 * The cached user may also predate migration 003 and carry a retired role,
 * so it is normalised on the way out — every consumer gets a current role.
 */
export const getAuth = () => {
  if (!hasStorage()) return { token: null, user: null };

  const token = localStorage.getItem('church_token');

  let user = null;
  try {
    const raw = localStorage.getItem('church_user');
    user = raw ? JSON.parse(raw) : null;
  } catch {
    user = null;
    try { localStorage.removeItem('church_user'); } catch { /* nothing to do */ }
  }

  return { token, user: user ? normaliseCachedUser(user) : null };
};

/** Drop every session key, including the cached grant. */
export const clearAuth = () => {
  if (!hasStorage()) return;
  for (const key of SESSION_KEYS) {
    try { localStorage.removeItem(key); } catch { /* nothing to do */ }
  }
};

export const isAuthenticated = () => !!getAuth().token;

export const getUser = () => getAuth().user;

/**
 * Role values, sourced from the one list in lib/permissions so the two cannot
 * drift — the old map here held four of the eleven.
 *
 * Useful for a <select> of roles on an admin screen. NOT for access
 * decisions: ask the grant.
 */
export const ROLES = Object.freeze(
  Object.keys(ROLE_LABELS).reduce((acc, role) => {
    acc[role.toUpperCase()] = role;
    return acc;
  }, {})
);

export { SESSION_KEYS };