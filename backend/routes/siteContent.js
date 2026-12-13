// routes/siteContent.js
// Mount in server.js / app.js:
//   const siteContentRoutes = require('./routes/siteContent');
//   app.use('/api/site-content', siteContentRoutes);
//
// ⚠ THE WRITE GATE NAMED A RETIRED ROLE (BSS-KKKT-2026-034)
// ─────────────────────────────────────────────────────────
// It was authorize('pastor', 'elder'). Two problems:
//
//   1. 'pastor' was renamed to super_admin at migration 003. authorize()
//      still maps it and warns, so this worked — but it hid the question of
//      who this screen is actually for.
//   2. The sidebar draws the content editor on access.can('tehama','write'),
//      and the page now asks the same (BSS-KKKT-2026-033). The routes did
//      not, so Msimamizi — Tehama was offered the link, and would have been
//      refused by every save.
//
// tehama:write is held by super_admin and admin:tehama, and by nobody else,
// so the nav, the page and the API now admit exactly the same two.
//
// The elder loses the write they had here. That is deliberate and it is the
// same call the page makes: an elder holds tehama 'none', so the sidebar has
// never offered them this screen. If the parish wants elders editing the
// public site, widen `elder` in config/permissions.js — not here.

const router = require('express').Router();
const { body } = require('express-validator');
const validate = require('../middleware/validate');
const { authenticate } = require('../middleware/auth');
const { requirePermission, blockReadOnly, requireSuperAdmin } = require('../middleware/permissions');
const { MODULES } = require('../config/permissions');
const {
  getAllContent,
  getContent,
  upsertContent,
  deleteContent,
} = require('../controllers/siteContentController');

// ── Public reads ──────────────────────────────────────────────────────────────
// Deliberately unauthenticated: this is the content of the public website.
router.get('/', getAllContent);
router.get('/:key', getContent);

// ── Protected writes — tehama:write ───────────────────────────────────────────
router.put(
  '/:key',
  authenticate,
  blockReadOnly,                                  // the Auditor reads, never writes
  requirePermission(MODULES.TEHAMA, 'write'),
  // Body must be a non-null object or array (any valid JSON).
  body().custom(val => {
    if (val === null || typeof val !== 'object') {
      throw new Error('Body must be a JSON object or array.');
    }
    return true;
  }),
  validate,
  upsertContent
);

// ── Super Admin only: reset a block to its hardcoded default ──────────────────
// Was authorize('pastor'), which resolves to super_admin. Kept exactly there:
// this throws away whatever the parish has written and drops the public page
// back to code, which is not an everyday edit.
router.delete(
  '/:key',
  authenticate,
  blockReadOnly,
  requireSuperAdmin,
  deleteContent
);

module.exports = router;