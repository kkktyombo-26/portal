const jwt = require('jsonwebtoken');
const {
  ROLE_LIST,
  DEPARTMENT_LIST,
  LEGACY_ROLES,
  resolveLegacyRole,
  permissionKey,
  permissionKeys,
  allKeys,
} = require('../config/permissions');

/**
 * The token signs the member's group as `groupId` — see generateToken() in
 * authController.js and phoneLoginController.js. Several controllers read
 * `req.user.group_id` instead, which was always undefined, silently breaking
 * group_leader access in the meetings and forms modules.
 *
 * Rather than patch nine call sites, expose both spellings here so neither can
 * be undefined. New code should prefer `groupId`; this keeps the older
 * `group_id` readers working until they're migrated.
 *
 * ── BSS-KKKT-2026-003 ──────────────────────────────────────────────────────
 * `department` is now part of the grant: an `admin` is scoped to one of
 * milki / tehama / fedha / katibu, and permissionKey() returns null without
 * it, denying everything. That is deliberate — a half-configured admin
 * account fails closed rather than open.
 *
 * This function spreads the decoded token, so `department` flows through as
 * soon as generateToken() includes it. It MUST be added there:
 *
 *     jwt.sign(
 *       { id: user.id,
 *         role: user.role,
 *         department: user.department,   // ← add this
 *         groupId: user.group_id },
 *       process.env.JWT_SECRET,
 *       { expiresIn: '...' }
 *     )
 *
 * in BOTH authController.js and phoneLoginController.js. Until then every
 * admin is denied, and the boot-time warning below says so.
 */
function normaliseUser(decoded) {
  const user = { ...decoded };

  const groupId = user.groupId ?? user.group_id ?? null;
  user.groupId  = groupId;
  user.group_id = groupId;

  // Absent in tokens issued before 003. Normalised to null so callers can
  // test it without worrying about undefined.
  user.department = user.department ?? null;

  // BSS-KKKT-2026-027. Additional roles. Absent in every token minted before
  // that change, so it is normalised to an empty array — such a caller
  // resolves to their primary role alone, which is what they had before.
  // Never undefined, so permissionKeys() can read it without a guard.
  user.roles = Array.isArray(user.roles) ? user.roles : [];

  // Tokens minted before 003 carry retired role names. Translating here
  // means a signed-in pastor is not locked out mid-session.
  if (user.role && LEGACY_ROLES[user.role]) {
    user.role = LEGACY_ROLES[user.role];
    user.legacyToken = true;
  }

  return user;
}

// Verify JWT token
const authenticate = (req, res, next) => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ success: false, message: 'Access denied. No token provided.' });
  }
  const token = authHeader.split(' ')[1];
  try {
    const decoded = jwt.verify(token, process.env.JWT_SECRET);
    req.user = normaliseUser(decoded);
    next();
  } catch (err) {
    return res.status(401).json({ success: false, message: 'Invalid or expired token.' });
  }
};

// ── Role-based access control ───────────────────────────────────────────────
//
// Kept at this path and with this signature so the other route files keep
// working untouched. Two things changed:
//
//   1. Retired role names are translated (pastor → super_admin). Without
//      this, every authorize('pastor', ...) outside routes/users.js would
//      deny the Mchungaji the moment migration 003 ran, because no row
//      holds 'pastor' any more.
//   2. Unknown names are reported once at startup instead of silently
//      denying everyone. A typo used to be invisible.
//
// Department keys work too: authorize('super_admin', 'admin:fedha').
//
// New routes should prefer requirePermission() from middleware/permissions.js
// — it states what the route touches rather than who is allowed today.

const warned = new Set();

function warnOnce(key, message) {
  if (warned.has(key)) return;
  warned.add(key);
  console.warn(message);
}

const authorize = (...roles) => {
  const valid = new Set([...ROLE_LIST, ...allKeys()]);

  // Resolve the list once, at route-registration time, not per request.
  const allowed = new Set();

  for (const name of roles) {
    if (LEGACY_ROLES[name]) {
      const now = resolveLegacyRole(name);
      warnOnce(`legacy:${name}`,
        `[auth] authorize('${name}') is a retired role name — mapped to ` +
        `'${now}'. Update the route file; see BSS-KKKT-2026-003.`);
      allowed.add(now);
      continue;
    }

    if (!valid.has(name)) {
      warnOnce(`unknown:${name}`,
        `[auth] authorize('${name}') is not a known role or department key. ` +
        `This route will deny everyone. Valid values: ` +
        `${[...valid].sort().join(', ')}`);
      continue;
    }

    allowed.add(name);
  }

  return (req, res, next) => {
    // Guard against a route that forgot `authenticate` first. Without this,
    // req.user is undefined and the role check throws a TypeError, which the
    // error handler turns into a 500 instead of a clean 401.
    if (!req.user) {
      return res.status(401).json({ success: false, message: 'Access denied. No token provided.' });
    }

    // ⚠ Checked against EVERY role held, not just the primary
    // (BSS-KKKT-2026-027). authorize('admin:fedha') has to admit someone who
    // holds Fedha as their second role, or a multi-role account would be
    // refused the very routes the parish gave them the role for.
    const keys = permissionKeys(req.user);

    // A bare role name matches any department of that role...
    if (allowed.has(req.user.role)) return next();
    if ((req.user.roles || []).some(r => allowed.has(typeof r === 'string' ? r : r && r.role))) {
      return next();
    }

    // ...while a department key matches only that department.
    if (keys.some(k => allowed.has(k))) return next();

    // An admin whose token predates 003 has no department, so it resolves to
    // null and is denied. Say why, rather than leaving it as a bare 403.
    //
    // The `code` is what the frontend acts on: a stale token is fixed by
    // signing in again, so lib/api.js clears the session on this code instead
    // of leaving the user staring at "Access denied" on every screen. A plain
    // 403 is not cleared, because for every other 403 re-authenticating would
    // change nothing.
    if (req.user.role === 'admin' && !req.user.department) {
      return res.status(403).json({
        success: false,
        code:    'DEPARTMENT_MISSING',
        message: 'Your account has no department assigned. Please sign in again, ' +
                 'or ask the Katibu to set your department.',
      });
    }

    return res.status(403).json({ success: false, message: 'Access denied. Insufficient permissions.' });
  };
};

/**
 * Startup sanity check. Call once from server.js after the routes are
 * mounted; it reads nothing from the DB and only logs.
 *
 *     require('./middleware/auth').reportRoleConfig();
 */
function reportRoleConfig() {
  console.log(`[auth] ${ROLE_LIST.length} roles, ${DEPARTMENT_LIST.length} departments, ` +
              `${allKeys().length} permission keys loaded.`);
  const legacy = Object.keys(LEGACY_ROLES);
  if (legacy.length) {
    console.log(`[auth] legacy role names still accepted: ${legacy.join(', ')} ` +
                `— remove from config/permissions.js once no route uses them.`);
  }
}

module.exports = { authenticate, authorize, normaliseUser, reportRoleConfig };