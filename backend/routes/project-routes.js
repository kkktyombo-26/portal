/**
 * projectRoutes.js
 * ─────────────────
 * Routes: Miradi ya Usharika (Church Projects Module)
 * Ref: BSS-KKKT-2026-008  (rev 2 — role model expansion, BSS-KKKT-2026-003)
 *
 * Mount point (app.js):
 *   app.use('/api/projects', projectRoutes);
 *
 * Rev 1 role convention (retired)
 * ───────────────────────────────
 *   'pastor' / 'elder'  — full access including DELETE and confidential docs
 *   'group_leader'      — read + create + update; no DELETE
 *   'member'            — read-only on everything
 *
 * Rev 2 maps each section of the module to its own permission, so the
 * committee that owns the work is the committee that can change it.
 *
 *   §9  land-assets  → MODULES.ARDHI
 *   §13 projects     → MODULES.MIRADI
 *   §10 contracts    → MODULES.MIKATABA   (incl. variations and payments)
 *       documents    → MODULES.NYARAKA
 *       photos       → MODULES.MIRADI     (progress record, not a contract)
 *
 * Who that lands on:
 *   super_admin    everything, full
 *   admin:milki    ardhi/miradi/mikataba full, nyaraka write   ← owns this module
 *   admin:fedha    miradi/mikataba write, nyaraka write
 *   mhasibu        miradi write
 *   mweka_hazina   miradi/mikataba read                        ← pays, cannot alter
 *   auditor        ardhi/miradi/mikataba/nyaraka READ ONLY
 *   member         miradi read only
 *
 * ⚠ TWO BEHAVIOUR CHANGES
 * ───────────────────────
 * 1. ELDER AND GROUP_LEADER LOSE THIS MODULE ENTIRELY. Rev 1 gave both
 *    create/update on projects, contracts, payments, documents and photos.
 *    Neither holds any grant here under the parish role spec, which places
 *    property and projects with Milki and Fedha. If group leaders genuinely
 *    run project work, add [MODULES.MIRADI]: 'write' to the group_leader
 *    grant in config/permissions.js — one line, not an edit to this file.
 *
 * 2. MEMBERS KEEP PROJECTS, LOSE THE FINANCIALS. Rev 1 let any member read
 *    contract values, payment records, land title documents and the
 *    document register. That is harder to justify than the elder sadaka
 *    exclusion: if an elder may not see offerings, a member probably should
 *    not see what a contractor was paid. Members keep the project list,
 *    summary and progress photos — the transparency part. To restore the
 *    rest, add mikataba/ardhi/nyaraka 'read' to the member grant.
 *
 * Confidential document filtering stays in projectsController, which reads
 * req.user.role — ⚠ it still tests for 'pastor'. Replace with
 *     can(req.user, MODULES.NYARAKA, 'write')
 * or the module will treat the Mchungaji as unprivileged after migration 003.
 */

'use strict';

const express    = require('express');
const router     = express.Router();
const controller = require('../controllers/projectsController');
const { authenticate } = require('../middleware/auth');
const { requirePermission, blockReadOnly } = require('../middleware/permissions');
const { MODULES } = require('../config/permissions');

// ── Guard aliases — one per section, named for what they protect ─────────────
const readLand      = requirePermission(MODULES.ARDHI,    'read');
const writeLand     = requirePermission(MODULES.ARDHI,    'write');
const deleteLand    = requirePermission(MODULES.ARDHI,    'delete');

const readProject   = requirePermission(MODULES.MIRADI,   'read');
const writeProject  = requirePermission(MODULES.MIRADI,   'write');
const deleteProject = requirePermission(MODULES.MIRADI,   'delete');

const readContract  = requirePermission(MODULES.MIKATABA, 'read');
const writeContract = requirePermission(MODULES.MIKATABA, 'write');
const adminContract = requirePermission(MODULES.MIKATABA, 'delete');

const readDoc       = requirePermission(MODULES.NYARAKA,  'read');
const writeDoc      = requirePermission(MODULES.NYARAKA,  'write');
const deleteDoc     = requirePermission(MODULES.NYARAKA,  'delete');

// All routes require a valid JWT
router.use(authenticate);

// ─────────────────────────────────────────────────────────────────────────────
// DASHBOARD SUMMARY
// Must be declared before /:id to avoid "summary" being matched as an id param.
// ─────────────────────────────────────────────────────────────────────────────

// GET  /api/projects/summary
router.get('/summary', readProject, controller.getSummary);


// ═══════════════════════════════════════════════════════════════════════════════
// §9 — LAND ASSETS  /api/projects/land-assets
// Also declared before /:id to prevent route collision.
// Milki owns these; auditor reads them; members no longer see title documents.
// ═══════════════════════════════════════════════════════════════════════════════

// GET  /api/projects/land-assets
router.get('/land-assets', readLand, controller.listLandAssets);

// POST /api/projects/land-assets
router.post('/land-assets', blockReadOnly, writeLand, controller.createLandAsset);

// GET  /api/projects/land-assets/:id
router.get('/land-assets/:id', readLand, controller.getLandAsset);

// PATCH /api/projects/land-assets/:id
router.patch('/land-assets/:id', blockReadOnly, writeLand, controller.updateLandAsset);

// POST  /api/projects/land-assets/:id/documents
// Ownership documents (hati, nyaraka za umiliki) — gated on the document
// register, not on the land record, so the Katibu's filing rights apply.
router.post(
  '/land-assets/:id/documents',
  blockReadOnly,
  writeDoc,
  controller.addLandAssetDocument
);

// DELETE /api/projects/land-assets/:id/documents/:docId
router.delete(
  '/land-assets/:id/documents/:docId',
  blockReadOnly,
  deleteDoc,
  controller.deleteLandAssetDocument
);


// ═══════════════════════════════════════════════════════════════════════════════
// §13 — PROJECTS  /api/projects
// ═══════════════════════════════════════════════════════════════════════════════

// GET  /api/projects
router.get('/', readProject, controller.listProjects);

// POST /api/projects
router.post('/', blockReadOnly, writeProject, controller.createProject);

// GET  /api/projects/:id
router.get('/:id', readProject, controller.getProject);

// PATCH /api/projects/:id
router.patch('/:id', blockReadOnly, writeProject, controller.updateProject);

// DELETE /api/projects/:id
router.delete('/:id', blockReadOnly, deleteProject, controller.deleteProject);


// ═══════════════════════════════════════════════════════════════════════════════
// §10 — CONTRACTS  /api/projects/:projectId/contracts
// ═══════════════════════════════════════════════════════════════════════════════

// GET  /api/projects/:projectId/contracts
router.get('/:projectId/contracts', readContract, controller.listContracts);

// POST /api/projects/:projectId/contracts
router.post(
  '/:projectId/contracts',
  blockReadOnly,
  writeContract,
  controller.createContract
);

// GET  /api/projects/:projectId/contracts/:contractId
router.get(
  '/:projectId/contracts/:contractId',
  readContract,
  controller.getContract
);

// PATCH /api/projects/:projectId/contracts/:contractId
router.patch(
  '/:projectId/contracts/:contractId',
  blockReadOnly,
  writeContract,
  controller.updateContract
);

// DELETE /api/projects/:projectId/contracts/:contractId
router.delete(
  '/:projectId/contracts/:contractId',
  blockReadOnly,
  adminContract,
  controller.deleteContract
);


// ─── CONTRACT VARIATIONS ─────────────────────────────────────────────────────
// A variation changes the contract value, so PATCH stays at the stricter
// tier — rev 1 reserved it for pastor/elder while allowing group_leader to
// create one, and that asymmetry was deliberate.

// GET  /api/projects/:projectId/contracts/:contractId/variations
router.get(
  '/:projectId/contracts/:contractId/variations',
  readContract,
  controller.listVariations
);

// POST /api/projects/:projectId/contracts/:contractId/variations
router.post(
  '/:projectId/contracts/:contractId/variations',
  blockReadOnly,
  writeContract,
  controller.createVariation
);

// PATCH /api/projects/:projectId/contracts/:contractId/variations/:variationId
router.patch(
  '/:projectId/contracts/:contractId/variations/:variationId',
  blockReadOnly,
  adminContract,
  controller.updateVariation
);


// ═══════════════════════════════════════════════════════════════════════════════
// PAYMENTS  /api/projects/:projectId/payments
// Contract payments, so gated on MIKATABA: Milki may record them against
// their own contracts, Fedha may record them, the treasurer may read them,
// the auditor may read them. Correcting or deleting one is the strict tier.
// ═══════════════════════════════════════════════════════════════════════════════

// GET  /api/projects/:projectId/payments
router.get('/:projectId/payments', readContract, controller.listPayments);

// POST /api/projects/:projectId/payments
router.post(
  '/:projectId/payments',
  blockReadOnly,
  writeContract,
  controller.createPayment
);

// PATCH /api/projects/:projectId/payments/:paymentId
router.patch(
  '/:projectId/payments/:paymentId',
  blockReadOnly,
  adminContract,
  controller.updatePayment
);

// DELETE /api/projects/:projectId/payments/:paymentId
router.delete(
  '/:projectId/payments/:paymentId',
  blockReadOnly,
  adminContract,
  controller.deletePayment
);


// ═══════════════════════════════════════════════════════════════════════════════
// DOCUMENTS  /api/projects/:projectId/documents
// Controller handles confidential filtering internally — see the warning at
// the top of this file, it still tests req.user.role === 'pastor'.
// ═══════════════════════════════════════════════════════════════════════════════

// GET  /api/projects/:projectId/documents
router.get('/:projectId/documents', readDoc, controller.listDocuments);

// POST /api/projects/:projectId/documents
router.post(
  '/:projectId/documents',
  blockReadOnly,
  writeDoc,
  controller.addDocument
);

// DELETE /api/projects/:projectId/documents/:documentId
router.delete(
  '/:projectId/documents/:documentId',
  blockReadOnly,
  deleteDoc,
  controller.deleteDocument
);


// ═══════════════════════════════════════════════════════════════════════════════
// PHOTOS  /api/projects/:projectId/photos
// Progress record rather than contract paperwork, so these follow MIRADI —
// which is also what keeps them visible to members.
// ═══════════════════════════════════════════════════════════════════════════════

// GET  /api/projects/:projectId/photos
router.get('/:projectId/photos', readProject, controller.listPhotos);

// POST /api/projects/:projectId/photos
router.post(
  '/:projectId/photos',
  blockReadOnly,
  writeProject,
  controller.addPhoto
);

// PATCH /api/projects/:projectId/photos/:photoId
router.patch(
  '/:projectId/photos/:photoId',
  blockReadOnly,
  writeProject,
  controller.updatePhoto
);

// DELETE /api/projects/:projectId/photos/:photoId
router.delete(
  '/:projectId/photos/:photoId',
  blockReadOnly,
  deleteProject,
  controller.deletePhoto
);


module.exports = router;