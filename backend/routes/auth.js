// routes/auth.js
// Ref: BSS-KKKT-2026-003 (rev 2 — role model expansion)
//
// ⚠ SECURITY FIX IN REV 2 — PUBLIC REGISTRATION
// ─────────────────────────────────────────────
// Rev 1 accepted a `role` field on POST /register, an unauthenticated
// endpoint, validated against ['pastor','elder','group_leader','member'].
// Anyone who could reach the API could register themselves as pastor. Even
// if authController currently ignores the field, the validator advertised
// it, and one refactor that starts trusting req.body.role turns it into a
// full takeover of the parish database.
//
// Self-registration now takes no role at all. The field is rejected rather
// than ignored, so a client sending one gets told instead of silently
// receiving a member account. Roles are assigned afterwards, by the Katibu,
// through PUT /api/users/:id — which is super_admin-gated.
//
// ⚠ authController STILL NEEDS A PASS:
//   • register()   must hard-code role = 'member' and ignore req.body.role.
//   • adminCreateUser() / adminBulkCreateUsers() must refuse to set any
//     role above 'member' unless the caller is super_admin, and must
//     require a department when role === 'admin'. The validators below
//     accept the full list; only the controller knows who is calling.
//     The same check already exists in userController.updateUser — reuse it.
//   • generateToken() must include `department` in the JWT payload.
//   • Any role string compared against 'pastor' must be updated.

const router   = require('express').Router();
const { body, query } = require('express-validator');

const { authenticate }            = require('../middleware/auth');
const { requireMemberAccess, requireRegistryAdmin, blockReadOnly } =
  require('../middleware/permissions');
const { ROLE_LIST, DEPARTMENT_LIST } = require('../config/permissions');
const ahadi = require('../config/ahadiNumber');
const validate                    = require('../middleware/validate');

const {
  register,
  login,
  me,
  approveUser,
  rejectUser,
  getPendingUsers,
  adminCreateUser,
  adminBulkCreateUsers,
  getMembers,
} = require('../controllers/authController');

const { requestOTP, verifyOTP, resetPassword }       = require('../controllers/forgotPasswordController');
const { sendVerificationOTP, verifyEmailOTP }         = require('../controllers/emailVerificationController');

// Marital statuses, mirroring the ENUM after migration 002. 'Anaishi na mtu'
// was missing from the rev 1 filter, so filtering members by cohabiting
// status returned a 400 for a value the database happily stores.
const MARITAL_STATUSES = [
  'Ameoa', 'Hajaoa', 'Ameolewa', 'Hajaolewa',
  'Mjane', 'Mgane', 'Talikiwa', 'Tengana',
  'Anaishi na mtu',
];

// ── Email verification (pre-registration) ────────────────
router.post('/send-verification-otp', [
  body('email').isEmail().withMessage('Valid email is required.'),
], validate, sendVerificationOTP);

router.post('/verify-email-otp', [
  body('email').isEmail().withMessage('Valid email is required.'),
  body('otp').isLength({ min: 6, max: 6 }).withMessage('OTP must be 6 digits.'),
], validate, verifyEmailOTP);

// ── Public ────────────────────────────────────────────────
// No `role` field. See the note at the top of this file.
router.post('/register', [
  body('full_name').trim().notEmpty().withMessage('Full name is required'),
  body('email').isEmail().withMessage('Valid email is required'),
  body('password').isLength({ min: 6 }).withMessage('Password must be at least 6 characters'),

  body('role').not().exists()
    .withMessage('Roles are assigned by the parish office, not at registration.'),
  body('department').not().exists()
    .withMessage('Departments are assigned by the parish office, not at registration.'),
  body('is_active').not().exists()
    .withMessage('Account activation is handled by the parish office.'),
  body('ahadi_number').not().exists()
    .withMessage('Pledge numbers are issued by the Fedha committee.'),
], validate, register);

router.post('/login', [
  body('identifier').notEmpty().withMessage('Identifier and password are required.'),
  body('password').notEmpty().withMessage('Identifier and password are required.'),
], validate, login);

// ── Password reset ────────────────────────────────────────
router.post('/forgot-password', [
  body('identifier').notEmpty().withMessage('Identifier is required.'),
], validate, requestOTP);

router.post('/verify-otp', [
  body('identifier').notEmpty().withMessage('Identifier is required.'),
  body('otp').isLength({ min: 6, max: 6 }).withMessage('OTP must be 6 digits.'),
], validate, verifyOTP);

router.post('/reset-password', [
  body('resetToken').notEmpty().withMessage('Reset token is required.'),
  body('newPassword').isLength({ min: 6 }).withMessage('Password must be at least 6 characters.'),
], validate, resetPassword);


// ── Admin direct-add — registry admins only ───────────────
// Was authorize('pastor', 'elder'). Elder is a jumuiya-level role; admitting
// someone to the parish register is a parish-level act.
router.post(
  '/admin-create',
  authenticate,
  blockReadOnly,
  requireRegistryAdmin,
  [
    body('full_name')
      .trim().notEmpty()
      .withMessage('Full name is required.'),

    body('email')
      .optional({ checkFalsy: true })
      .isEmail()
      .withMessage('Invalid email address.'),

    body('phone')
      .optional({ checkFalsy: true })
      .trim(),

    // A plain number. Rejected here so a bad value never reaches the UNIQUE
    // index, where it would land as a second un-findable spelling of a
    // pledge that already exists. See config/ahadiNumber.js.
    body('ahadi_number')
      .optional({ checkFalsy: true })
      .trim()
      .custom(ahadi.validatorOptional)
      .withMessage(ahadi.INVALID_MESSAGE),

    // Full role list. The CONTROLLER must still refuse anything above
    // 'member' unless the caller is super_admin — the validator cannot
    // see who is calling.
    body('role')
      .optional()
      .isIn(ROLE_LIST)
      .withMessage(`Invalid role. Allowed: ${ROLE_LIST.join(', ')}`),

    body('department')
      .optional({ nullable: true })
      .isIn(DEPARTMENT_LIST)
      .withMessage(`Invalid department. Allowed: ${DEPARTMENT_LIST.join(', ')}`),

    // Additional roles beyond `role` above (BSS-KKKT-2026-027). Shape only;
    // the CONTROLLER decides who may assign them and which combinations the
    // parish allows — a validator cannot see who is calling.
    body('extra_roles')
      .optional()
      .isArray({ max: 10 })
      .withMessage('extra_roles must be an array of at most 10 entries.'),
    body('extra_roles.*.role')
      .optional()
      .isIn(ROLE_LIST)
      .withMessage(`Invalid role. Allowed: ${ROLE_LIST.join(', ')}`),
    body('extra_roles.*.department')
      .optional({ nullable: true, checkFalsy: true })
      .isIn(DEPARTMENT_LIST)
      .withMessage(`Invalid department. Allowed: ${DEPARTMENT_LIST.join(', ')}`),

    body('password')
      .optional()
      .isLength({ min: 6 })
      .withMessage('Password must be at least 6 characters.'),
  ],
  validate,
  adminCreateUser
);

// ── Admin bulk-create — registry admins only ──────────────
router.post(
  '/admin-bulk-create',
  authenticate,
  blockReadOnly,
  requireRegistryAdmin,
  [
    body('users')
      .isArray({ min: 1, max: 1200 })
      .withMessage('users must be an array of 1–1200 items.'),

    body('users.*.full_name')
      .trim().notEmpty()
      .withMessage('Each row must have a full_name.'),

    body('users.*.email')
      .optional({ checkFalsy: true })
      .isEmail()
      .withMessage('Invalid email in row.'),

    body('users.*.ahadi_number')
      .optional({ checkFalsy: true })
      .trim()
      .custom(ahadi.validatorOptional)
      .withMessage(ahadi.INVALID_MESSAGE),

    body('users.*.role')
      .optional()
      .isIn(ROLE_LIST)
      .withMessage('Invalid role in row.'),

    body('users.*.department')
      .optional({ nullable: true })
      .isIn(DEPARTMENT_LIST)
      .withMessage('Invalid department in row.'),

    body('users.*.password')
      .optional()
      .isLength({ min: 6 })
      .withMessage('Password must be at least 6 characters.'),
  ],
  validate,
  adminBulkCreateUsers,
);

// ── Get members ───────────────────────────────────────────
// Was authorize('pastor', 'elder'). Now any role holding member read, which
// adds the pastoral staff (muinjilisti, mtheolojia, parish_worker) and the
// admins — each at their own field tier.
//
// ⚠ getMembers must apply the caller's field tier and row scope. It is a
// separate query from userController.getUsers and does NOT currently use
// memberColumns() or memberView(), so a group_leader calling this endpoint
// may receive the whole parish at full width. Port it to:
//     const view    = memberView(req.user);
//     const columns = memberColumns(req.user);
// and apply the same group-scope WHERE as getUsers. Until then this
// endpoint is the widest remaining read path.
router.get(
  '/members',
  authenticate,
  requireMemberAccess('read'),
  [
    query('sortBy')
      .optional()
      .isIn([
        'full_name', 'jumuiya', 'gender', 'marital_status',
        'occupation', 'created_at', 'member_since', 'date_of_birth',
      ])
      .withMessage('Invalid sortBy field.'),

    query('order')
      .optional()
      .isIn(['asc', 'desc'])
      .withMessage('order must be asc or desc.'),

    query('ministry')
      .optional({ checkFalsy: true })
      .isInt({ min: 1 })
      .withMessage('ministry must be a valid ID.'),

    query('group_id')
      .optional({ checkFalsy: true })
      .isInt({ min: 1 })
      .withMessage('group_id must be a valid ID.'),

    query('gender')
      .optional({ checkFalsy: true })
      .isIn(['Male', 'Female'])
      .withMessage('gender must be Male or Female.'),

    query('member_status')
      .optional({ checkFalsy: true })
      .isIn(['hai', 'amehamia', 'amefariki'])
      .withMessage('Invalid member_status.'),

    query('marital_status')
      .optional({ checkFalsy: true })
      .isIn(MARITAL_STATUSES)
      .withMessage('Invalid marital_status.'),

    query('role')
      .optional({ checkFalsy: true })
      .isIn(ROLE_LIST)
      .withMessage('Invalid role filter.'),

    query('page')
      .optional({ checkFalsy: true })
      .isInt({ min: 1 })
      .withMessage('page must be a positive integer.'),

    query('limit')
      .optional({ checkFalsy: true })
      .isInt({ min: 1, max: 200 })
      .withMessage('limit must be between 1 and 200.'),

    query('search')
      .optional()
      .trim()
      .isLength({ max: 100 })
      .withMessage('search must be under 100 characters.'),

    query('jumuiya')
      .optional()
      .trim()
      .isLength({ max: 100 })
      .withMessage('jumuiya must be under 100 characters.'),
  ],
  validate,
  getMembers
);


// ── Authenticated ─────────────────────────────────────────
// ⚠ me() should return role AND department, or the frontend cannot tell an
// admin:fedha from an admin:milki and will render the wrong navigation.
router.get('/me', authenticate, me);

// ── Member approval — registry admins only ────────────────
router.get('/pending', authenticate, requireRegistryAdmin, getPendingUsers);

router.patch('/approve/:id',
  authenticate, blockReadOnly, requireRegistryAdmin,
  approveUser
);

router.patch('/reject/:id',
  authenticate, blockReadOnly, requireRegistryAdmin,
  [body('reason').optional().trim()],
  validate,
  rejectUser
);

module.exports = router;