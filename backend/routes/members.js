/**
 * routes/members.js
 * ─────────────────
 * Ref: BSS-KKKT-2026-003 (rev 2)
 *
 * ⚠ CONSIDER RETIRING THIS ROUTER. /api/users already lists, reads and
 * updates members with field tiers and row scoping, and lib/api.js never
 * calls /api/members. See the note at the top of memberController.js.
 *
 * What rev 1 left open
 * ────────────────────
 *   router.get('/:id', getMember)                  — no guard
 *   router.get('/:id/profile',  getProfile)        — no guard
 *   router.put('/:id/profile',  updateProfile)     — no guard
 *   router.get('/:id/dependants', getDependants)   — no guard
 *
 * The first is now covered in the controller (which previously checked only
 * 'member' and 'group_leader', letting every other role read any member's
 * email, phone and last_login). The other three are in
 * memberProfileController, which I have not seen — so they are gated here at
 * the route, and the controller still needs checking by hand. See the
 * warning block further down.
 *
 * Role lists replaced:
 *   authorize('pastor','elder','group_leader')  → requireMemberAccess(...)
 *   authorize('pastor')                         → requireSuperAdmin / registry
 */

const router = require('express').Router();
const { body } = require('express-validator');
const validate = require('../middleware/validate');
const { authenticate } = require('../middleware/auth');
const {
  requireMemberAccess,
  requirePermission,
  requireSuperAdmin,
  blockReadOnly,
} = require('../middleware/permissions');
const { MODULES, ROLE_LIST, DEPARTMENT_LIST } = require('../config/permissions');

const {
  getMembers, getMember, createMember, updateMember, deleteMember,
} = require('../controllers/memberController');

const {
  getProfile, updateProfile,
  getDependants, addDependant, removeDependant,
} = require('../controllers/memberProfileController');

router.use(authenticate);

// ── Members ──────────────────────────────────────────────────────────────────
router.get('/',    requireMemberAccess('read'),  getMembers);
router.get('/:id', requireMemberAccess('read'),  getMember);

router.post('/',
  blockReadOnly,
  requirePermission(MODULES.USAJILI, 'write'),
  [
    body('full_name').trim().notEmpty().withMessage('full_name is required'),
    body('email').optional({ checkFalsy: true }).isEmail(),
    body('phone').optional({ checkFalsy: true }).trim(),
    // The controller still refuses anything above 'member' unless the caller
    // is a super_admin; the validator only rejects values that are not roles.
    body('role').optional().isIn(ROLE_LIST).withMessage('Invalid role'),
    body('department').optional({ nullable: true }).isIn(DEPARTMENT_LIST),
  ],
  validate,
  createMember
);

router.put('/:id',
  blockReadOnly,
  requireMemberAccess('write'),
  [
    body('role').optional().isIn(ROLE_LIST).withMessage('Invalid role'),
    body('department').optional({ nullable: true }).isIn(DEPARTMENT_LIST),
    body('member_status').optional().isIn(['hai', 'amehamia', 'amefariki']),
  ],
  validate,
  updateMember
);

router.delete('/:id', blockReadOnly, requireSuperAdmin, deleteMember);

// ── Member profile ───────────────────────────────────────────────────────────
// ⚠ memberProfileController HAS NOT BEEN REVIEWED. These two routes carried
// no guard whatsoever in rev 1, so if that controller does not check
// ownership itself, any authenticated member could read — and WRITE — any
// other member's full profile by id. The gates here are the coarse ones:
//   read  → the caller holds member read
//   write → the caller holds member write
// Neither knows about :id, so the CONTROLLER must still compare req.params.id
// against req.user.id and apply the caller's row scope, the way
// userController.updateUser does via reachMember(). Send me that file.
router.get('/:id/profile', requireMemberAccess('read'),  getProfile);
router.put('/:id/profile',
  blockReadOnly,
  requireMemberAccess('write'),
  updateProfile
);

// ── Dependants ───────────────────────────────────────────────────────────────
// These duplicate /api/users/:id/dependants, which is already scoped so a
// member manages their own and a group-scoped role only their jumuiya's.
// authorize('pastor','elder') here meant: nobody could add one post-migration
// except an elder, who could add to anyone in the parish.
router.get('/:id/dependants', requireMemberAccess('read'), getDependants);

router.post('/:id/dependants',
  blockReadOnly,
  requireMemberAccess('write'),
  [
    body('full_name').trim().notEmpty().withMessage('full_name is required'),
    body('date_of_birth').optional({ nullable: true }).isDate(),
    body('relationship').optional({ nullable: true }).trim(),
  ],
  validate,
  addDependant
);

router.delete('/:id/dependants/:depId',
  blockReadOnly,
  requireMemberAccess('write'),
  removeDependant
);

module.exports = router;