/**
 * routes/meetings.js
 * ───────────────────
 * Vikao na Maazimio — Meetings & Resolutions routes
 * Ref: BSS-KKKT-2026-006, rev 2 (BSS-KKKT-2026-003)
 *
 * Mount in server.js:
 *   const meetingRoutes = require('./routes/meetings');
 *   app.use('/api/meetings', meetingRoutes);
 *
 * What changed in rev 2
 * ─────────────────────
 * • Every route was `authenticate` only, with all authorisation left to the
 *   controller — and four handlers had none. There is now a coarse module
 *   gate here as well, so a handler that forgets its own check is still not
 *   reachable by someone with no vikao grant at all. Row scope (church-level
 *   vs own jumuiya) stays in the controller, which is the only layer that
 *   knows the meeting id.
 *
 * • blockReadOnly on every mutation: a read-only role holds no vikao grant
 *   today, so this is belt-and-braces for whatever is granted later.
 *
 * • The duplicate controller import is gone. Rev 1 had:
 *       const c  = require('../controllers/meetingsController');
 *       const ca = require('../controllers/meetingsController');
 *   — two names for the same module, plus a comment block saying `ca` should
 *   point at a `meetingController.attendance` file that does not exist. The
 *   attendance handlers live in the same controller, so there is one import.
 */

const express = require('express');
const multer  = require('multer');
const router  = express.Router();

const { authenticate } = require('../middleware/auth');
const { requirePermission, blockReadOnly } = require('../middleware/permissions');
const { MODULES } = require('../config/permissions');
const c = require('../controllers/meetingsController');

// Multer — disk storage for R2 stream uploads (same pattern as r2-routes.js)
const upload = multer({ dest: 'uploads/' });

const readVikao   = requirePermission(MODULES.VIKAO, 'read');
const writeVikao  = requirePermission(MODULES.VIKAO, 'write');
const deleteVikao = requirePermission(MODULES.VIKAO, 'delete');

// Everything below requires a session and at least read access to the module.
router.use(authenticate);

// ── Meeting Types (catalogue) ─────────────────────────────────────────────────
// Just the list of kinds of meeting; needed to render a filter.
router.get('/types', readVikao, c.getMeetingTypes);

// ── Dashboard (put before /:id to avoid param collision) ─────────────────────
router.get('/dashboard/open-resolutions', readVikao, c.getOpenResolutions);
router.get('/dashboard/upcoming',         readVikao, c.getUpcomingMeetings);

// ── Meetings CRUD ─────────────────────────────────────────────────────────────
router.get('/',       readVikao, c.getMeetings);
router.post('/',      blockReadOnly, writeVikao, c.createMeeting);
router.get('/:id',    readVikao, c.getMeeting);
router.put('/:id',    blockReadOnly, writeVikao, c.updateMeeting);
router.delete('/:id', blockReadOnly, deleteVikao, c.deleteMeeting);

// ── Attendees ─────────────────────────────────────────────────────────────────
router.get('/:id/attendees',                  readVikao, c.getAttendees);
router.post('/:id/attendees',                 blockReadOnly, writeVikao, c.addAttendee);
router.post('/:id/attendees/bulk',            blockReadOnly, writeVikao, c.bulkSyncAttendees);
router.put('/:id/attendees/:attendanceId',    blockReadOnly, writeVikao, c.updateAttendee);
router.delete('/:id/attendees/:attendanceId', blockReadOnly, writeVikao, c.removeAttendee);

// ── Resolutions (Maamuzi) ─────────────────────────────────────────────────────
router.get('/:id/resolutions',                  readVikao, c.getResolutions);
router.post('/:id/resolutions',                 blockReadOnly, writeVikao, c.addResolution);
router.put('/:id/resolutions/:resolutionId',    blockReadOnly, writeVikao, c.updateResolution);
router.delete('/:id/resolutions/:resolutionId', blockReadOnly, deleteVikao, c.deleteResolution);

// ── Documents (PDF / file uploads via R2) ─────────────────────────────────────
// Minutes and attachments. The controller checks the caller can see the
// meeting before listing them — rev 1 did not.
router.get('/:id/documents', readVikao, c.getDocuments);
router.post('/:id/documents',
  blockReadOnly,
  writeVikao,
  upload.single('file'),       // field name: 'file'
  c.uploadDocument
);
router.delete('/:id/documents/:documentId', blockReadOnly, writeVikao, c.deleteDocument);

// ── RSVP summary ──────────────────────────────────────────────────────────────
router.get('/:id/rsvp-summary', readVikao, c.getRsvpSummary);

// ── Send invites ──────────────────────────────────────────────────────────────
router.post('/:id/send-invites', blockReadOnly, writeVikao, c.sendInvites);

// ── Member self-RSVP ──────────────────────────────────────────────────────────
// Read-level: a member answers for themselves. The controller confirms the
// meeting is within their scope before recording anything.
router.get('/:id/my-rsvp', readVikao, c.getMyRsvp);
router.post('/:id/rsvp',   blockReadOnly, readVikao, c.submitRsvp);

// ── Manager confirmation ──────────────────────────────────────────────────────
// confirm-all is declared before :attendanceId/confirm so the literal wins.
router.patch('/:id/attendees/confirm-all',           blockReadOnly, writeVikao, c.confirmAll);
router.patch('/:id/attendees/:attendanceId/confirm', blockReadOnly, writeVikao, c.confirmAttendee);

module.exports = router;