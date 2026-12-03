// routes/dashboard.js
const express = require('express');
const router  = express.Router();

const { authenticate }      = require('../middleware/auth');
const { getSidebarCounts }  = require('../controllers/dashboardController');

// GET /api/dashboard/counts
// Badge numbers for the sidebar. Every authenticated role may call it; the
// controller decides which counts that role is entitled to receive.
//
// ⚠ DO NOT ADD authorize() OR requirePermission() HERE.
//
// This is deliberate, not an omission. The response is a different SHAPE per
// grant — buildCountSpec() in dashboardController.js emits only the keys the
// caller is entitled to, and a missing key renders as no badge. A role list or
// a module gate in front of it could only do one of two wrong things: refuse
// callers who are entitled to some subset of the counts (which is everyone, so
// the sidebar loses all its badges), or duplicate the per-key gating here
// where it will drift out of step with the controller.
//
// Re-creating a role list at this layer is exactly the bug that left the
// Mchungaji with no badges at all — see the header of dashboardController.js.
router.get('/counts', authenticate, getSidebarCounts);

module.exports = router;