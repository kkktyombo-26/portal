/**
 * routes/verifications.js
 * ───────────────────────
 * The phone-verification register.
 * Ref: BSS-KKKT-2026-017
 *
 * Mount in your server entry file alongside the others:
 *
 *     app.use('/api/verifications', require('./routes/verifications'));
 *
 * Read-only by design — there is no POST, PUT or DELETE here and none should
 * be added. See the warning at the head of controllers/verificationController.js:
 * the one obvious write action, re-sending a code, resets the member's
 * password before anything is verified.
 *
 * blockReadOnly is deliberately absent: it refuses write actions by read-only
 * roles, and every route in this file is a read.
 */

const router = require('express').Router();
const { authenticate } = require('../middleware/auth');
const { requirePermission } = require('../middleware/permissions');
const { MODULES } = require('../config/permissions');

const {
  listVerifications,
  listIncompleteRegistrations,
} = require('../controllers/verificationController');

router.use(authenticate);

// The register: every active member, verified or not.
// uthibitisho:read — admin:fedha, admin:katibu, super_admin. Nobody else.
router.get('/',
  requirePermission(MODULES.UTHIBITISHO, 'read'),
  listVerifications);

// Phones that verified but never completed registration.
router.get('/incomplete',
  requirePermission(MODULES.UTHIBITISHO, 'read'),
  listIncompleteRegistrations);

module.exports = router;