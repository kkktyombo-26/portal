/**
 * middleware/permissions.js
 * ─────────────────────────
 * Route guards built on config/permissions.js.
 * Ref: BSS-KKKT-2026-003
 *
 * ⚠ REQUIRED CHANGE IN middleware/auth.js
 * ───────────────────────────────────────
 * `req.user` must now carry `department`, or every admin is denied
 * everything (permissionKey() returns null without it — deliberately,
 * so a half-configured admin account fails closed rather than open).
 *
 * In the login handler, add department to the JWT payload:
 *
 *     jwt.sign({ id: user.id, role: user.role, department: user.department,
 *                groupId: user.group_id }, SECRET, { expiresIn: '...' })
 *
 * and in authenticate(), carry it onto req.user:
 *
 *     req.user = { id: payload.id, role: payload.role,
 *                  department: payload.department || null,
 *                  groupId: payload.groupId };
 *
 * Tokens issued before this deploy have no `department`, so existing
 * admin sessions are denied until they sign in again. That is the
 * intended behaviour — roles were renamed in migration 003 and the old
 * tokens carry retired role names anyway.
 */

const {
  can,
  memberView,
  isReadOnly,
  permissionKey,
  permissionKeys,
  ROLES,
  MODULES,
} = require('../config/permissions');

function deny(res, message = 'Access denied.') {
  return res.status(403).json({ success: false, message });
}

/**
 * authorize(...roles) — kept for backward compatibility with the existing
 * route file, but now validated against the real role list so a typo
 * fails loudly at boot instead of silently denying every request.
 *
 * Accepts role names and admin department keys:
 *     authorize('super_admin', 'admin:fedha', 'elder')
 *
 * Prefer requirePermission() for new routes: it states what the route
 * touches rather than enumerating who happens to be allowed today.
 */
function authorize(...allowed) {
  const { allKeys, ROLE_LIST } = require('../config/permissions');
  const valid = new Set([...allKeys(), ...ROLE_LIST]);

  for (const key of allowed) {
    if (!valid.has(key)) {
      throw new Error(
        `authorize(): unknown role or key '${key}'. ` +
        `Valid values: ${[...valid].sort().join(', ')}`
      );
    }
  }

  const allowedSet = new Set(allowed);

  return (req, res, next) => {
    if (!req.user || !req.user.role) return deny(res, 'Not authenticated.');

    // ⚠ EVERY role held, not just the primary (BSS-KKKT-2026-027). A member
    // may hold several; authorize('admin:fedha') has to admit the one who
    // holds Fedha second, or the role the parish granted does nothing.
    if (allowedSet.has(req.user.role)) return next();
    if ((req.user.roles || []).some(r => allowedSet.has(typeof r === 'string' ? r : r && r.role))) {
      return next();
    }
    if (permissionKeys(req.user).some(k => allowedSet.has(k))) return next();

    return deny(res);
  };
}

/**
 * requirePermission(module, action) — the guard to reach for.
 *     router.get('/mali', requirePermission(MODULES.MALI, 'read'), listAssets)
 *     router.post('/mali', requirePermission(MODULES.MALI, 'create'), addAsset)
 */
function requirePermission(module, action = 'read') {
  if (!Object.values(MODULES).includes(module)) {
    throw new Error(`requirePermission(): unknown module '${module}'`);
  }

  return (req, res, next) => {
    if (!req.user || !req.user.role) return deny(res, 'Not authenticated.');
    if (!can(req.user, module, action)) return deny(res);
    return next();
  };
}

/**
 * requireMemberAccess(action) — member records have their own three-axis
 * grant, so they do not go through requirePermission.
 * Row and field scoping still happen in the controller, which is the only
 * place that knows the target id.
 */
function requireMemberAccess(action = 'read') {
  const need = { read: 'canRead', write: 'canWrite', delete: 'canDelete' }[action];
  if (!need) throw new Error(`requireMemberAccess(): unknown action '${action}'`);

  return (req, res, next) => {
    if (!req.user || !req.user.role) return deny(res, 'Not authenticated.');
    const view = memberView(req.user);
    if (!view[need]) return deny(res);
    req.memberView = view;
    return next();
  };
}


function requireMemberAccessOrSelf(action = 'read') {
  const inner = requireMemberAccess(action);
  return (req, res, next) => {
    if (req.user && String(req.params.id) === String(req.user.id)) {
      req.memberView = memberView(req.user);
      req.isSelf = true;
      return next();
    }
    return inner(req, res, next);
  };
}

/**
 * blockReadOnly — belt-and-braces for auditor. The matrix already caps
 * auditor at read, but mounting this on every mutating router means a
 * future module that forgets its own guard still cannot be written to by
 * a read-only role.
 */
function blockReadOnly(req, res, next) {
  if (req.user && isReadOnly(req.user)) {
    return deny(res, 'This account has read-only access.');
  }
  return next();
}

/** Super Admin only — for the few genuinely unrestricted operations. */
const requireSuperAdmin = authorize(ROLES.SUPER_ADMIN);

/**
 * Membership registry — creating, approving and rejecting member accounts.
 *
 * This is not a module in the matrix because it is not parish data: it is
 * the act of admitting someone to the register. It belongs to the Katibu
 * (super_admin), the Katibu Msaidizi who deputises for him, and ICT who
 * administers accounts.
 *
 * Deliberately NOT derived from member write access: elder and group_leader
 * hold that for their own jumuiya, and approving a registration is a
 * parish-level act, not a jumuiya-level one.
 *
 * It was a hand-written role list until the sidebar needed to show the same
 * item: a list of names here is a rule the frontend cannot mirror, so the
 * nav item and the route disagreed about admin:katibu. MODULES.USAJILI makes
 * it a grant like any other, visible to serializeGrant() and therefore to
 * the client.
 */
const requireRegistryAdmin = requirePermission(MODULES.USAJILI, 'write');

module.exports = {
  authorize,
  requirePermission,
  requireMemberAccess,
  requireMemberAccessOrSelf,
  blockReadOnly,
  requireSuperAdmin,
  requireRegistryAdmin,
};