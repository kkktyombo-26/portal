/**
 * routes/users.js
 * ───────────────
 * Ref: BSS-KKKT-2026-003
 *
 * Guards are stated as what the route touches (requirePermission /
 * requireMemberAccess) rather than as a list of who happens to be allowed
 * today. Adding a role now means one line in config/permissions.js, not an
 * edit to every route file.
 *
 * Row and field scoping still happen in the controller — it is the only
 * layer that knows the target id. The middleware is the coarse gate.
 */

const router = require('express').Router();
const { authenticate } = require('../middleware/auth');
const {
  requireMemberAccess,
  requireMemberAccessOrSelf,
  requirePermission,
  requireSuperAdmin,
  blockReadOnly,
} = require('../middleware/permissions');

// ⚠ MODULES comes from config, NOT from the middleware — middleware/
// permissions.js does not re-export it, and destructuring it from there
// yields undefined, which turns requirePermission(undefined, 'write') into a
// gate that refuses everybody.
const { MODULES } = require('../config/permissions');

const {
  // Users
  getUsers,
  getUser,
  updateUser,
  deleteUser,
  getStats,
  changePassword,
  getRoleAccess,
  removeExtraRole,
  
  // Dependants (Feature 5)
  getDependants,
  addDependant,
  updateDependant,
  deleteDependant,
} = require('../controllers/userController');

const memberSms = require('../controllers/memberSmsController');

router.use(authenticate);

// ── Stats ────────────────────────────────────────────────────────────────────
// Counts only, no personal data. The controller decides which tiles the
// caller gets and whether they are parish-wide or scoped to one jumuiya.
// ── Messaging members (BSS-KKKT-2026-046) ───────────────────────────────────
//
// ⚠ POST, and NOT idempotent — that is the point. Without confirm:true
//   nothing is sent and the reply is a preview: every recipient by name, who
//   among them has no usable number, the exact text each would receive, and
//   the SMS parts the gateway will bill for the whole run. With confirm:true
//   it goes, to as many as 300 people, and not one can be recalled. Never
//   wire the two calls to the same button.
//
// ⚠ usajili:write — super_admin, admin:katibu, admin:tehama. The people who
//   manage the register. Deliberately NOT the pledge gate (uwakili:delete):
//   these are parish notices, not statements of a member's money, and the two
//   must not borrow each other's authority.
//
// blockReadOnly as well, so an auditor key cannot spend the parish's SMS
// credit even if it somehow held usajili:write.
//
// ⚠ Declared BEFORE '/:id' — Express matches in order, and '/sms' would
//   otherwise be swallowed by the id route and answered as "member 'sms'".
router.post('/sms',
  blockReadOnly,
  requirePermission(MODULES.USAJILI, 'write'),
  memberSms.sendMemberSms
);

router.get('/sms',
  requirePermission(MODULES.USAJILI, 'write'),
  memberSms.listMemberSms
);

router.get('/stats', requireMemberAccess('read'), getStats);

// ── Users ────────────────────────────────────────────────────────────────────
router.get('/',    requireMemberAccess('read'),  getUsers);

router.get('/role-access', requireSuperAdmin, getRoleAccess);
router.delete('/:id/roles', blockReadOnly, requireSuperAdmin, removeExtraRole);
router.get('/:id', requireMemberAccess('read'),  getUser);

router.put('/:id', blockReadOnly, requireMemberAccessOrSelf('write'), updateUser);

// Super Admin only — enforced in the controller, which also refuses
// self-deletion so the parish cannot be left without a Super Admin.
router.delete('/:id',
  blockReadOnly,
  requireSuperAdmin,
  deleteUser);

// ── Password ─────────────────────────────────────────────────────────────────
// Every authenticated role may change their OWN password; the controller
// enforces self-or-super_admin. No role list here: the previous
// authorize('pastor','member') locked elders, group leaders and every staff
// role out of changing even their own password.
router.put('/:id/password', blockReadOnly, changePassword);

// ── Dependants ───────────────────────────────────────────────────────────────
// All four handlers resolve the parent member through reachMember(), so a
// member reaches only their own dependants, a group-scoped role only their
// jumuiya's, and a Super Admin everyone's.
router.get('/:id/dependants',
  requireMemberAccess('read'),
  getDependants);

router.post('/:id/dependants',
  blockReadOnly,
  requireMemberAccess('write'),
  addDependant);

router.patch('/:id/dependants/:depId',
  blockReadOnly,
  requireMemberAccess('write'),
  updateDependant);

router.delete('/:id/dependants/:depId',
  blockReadOnly,
  requireMemberAccess('write'),
  deleteDependant);

module.exports = router;