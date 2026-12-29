/**
 * pledgeRoutes.js
 * ───────────────
 * Pledge Campaign module routes
 * Ref: BSS-KKKT-2026-003  (rev 3 — role model expansion)
 *
 * ⚠ BEHAVIOUR CHANGE IN REV 3 — READ THIS FIRST
 * ─────────────────────────────────────────────
 * Elder and Group Leader have been REMOVED from every route in this file.
 *
 * This module is sadaka/uwakili. The parish role spec says, verbatim:
 *     Group Leader – Not SADAKA, namba ya ahadi
 *     Elder        – Not Sadaka
 *
 * Rev 2 gave both roles campaign creation, pledge editing, payment
 * confirmation and (for elder) deletion of pledges, campaigns and
 * payments. That is the opposite of the spec, so the conversion to the
 * new role model could not be mechanical.
 *
 * Who manages offerings now:
 *     super_admin     Mchungaji, Katibu          full
 *     admin:fedha     Fedha na Mipango cttee     full
 *     mweka_hazina    Treasurer                  full
 *     mhasibu         Accountant                 full
 *     member                                     own records, self-pledge
 *
 * THE WORKFLOW THIS BREAKS: group leaders can no longer confirm payments
 * for their jumuiya members. If that collection route matters in practice,
 * the fix is one line in config/permissions.js — add
 *     [MODULES.SADAKA]: 'write'
 * to the group_leader grant — NOT an edit to this file. Confirm before
 * deploying; this is the one decision in rev 3 that contradicts working
 * practice rather than just tightening it.
 *
 * Why 'write' is the manager test
 * ───────────────────────────────
 * Members hold SADAKA at 'read'. Managers hold it at 'full'. So
 * requirePermission(SADAKA, 'write') is what separates "may see my own
 * pledge" from "may administer the campaign", and a GET can legitimately
 * require 'write' when what it returns is an administrative aggregate.
 *
 * Row scoping for members stays in pledgeController — it is the only layer
 * that knows which pledge belongs to whom.
 *
 * ✅ RESOLVED. updateMemberPledge no longer names retired roles; it asks
 * canViewSadaka / canManageSadaka / canDeleteSadaka and scopes rows with
 * sadakaScope(). The tiers it now applies are:
 *     sadaka:write   → amount, pledge_number, signed_date, is_fulfilled
 *     sadaka:delete  → status as well (approve / reject)
 *     member         → amount and notes, own pledge, while status='pending'
 *
 * ⚠ In practice no member reaches that last branch any more. Enrolment
 * leaves a member's row at status='active' — the SUBSCRIPTION is live, and
 * whether an amount has been stated is carried by is_placeholder — so the
 * `status !== 'pending'` guard refuses them. That is intended: a member
 * states their amount once through PUT /api/pledges/my-commitments, and
 * after that only the office may change it. See the warning in
 * controllers/pledgeCommitmentController.js for why the figure locks.
 *
 * ⚠ An edit is REFUSED with 409 STAGED_AWAITING_AUTHORISATION while the
 * pledge carries a staged_amount, so a direct edit cannot be silently undone
 * later by whoever approves the import batch. BSS-KKKT-2026-025.
 *
 * Mount in app.js / server.js:
 *   const pledgeRoutes = require('./routes/pledgeRoutes');
 *   app.use('/api/pledges', pledgeRoutes);
 *
 * Route overview
 * ──────────────────────────────────────────────────────────────────
 * Pledge Types (catalogue)
 *   GET    /api/pledges/types                  any authenticated user
 *
 * Campaigns
 *   GET    /api/pledges/campaigns              any authenticated user
 *                                                (managers: all in scope, with totals;
 *                                                 members:  church-wide active, with totals;
 *                                                 no sadaka: church-wide active plus the
 *                                                 campaigns they are in, NO totals)
 *   POST   /api/pledges/campaigns              sadaka:write
 *   GET    /api/pledges/campaigns/:id          sadaka:read
 *   PUT    /api/pledges/campaigns/:id          sadaka:write
 *   DELETE /api/pledges/campaigns/:id          sadaka:delete
 *
 * Member pledges (subscriptions to a campaign)
 *   GET    /api/pledges/campaigns/:id/members    sadaka:write
 *   POST   /api/pledges/campaigns/:id/members    sadaka:read
 *                                                 managers → any member_id
 *                                                 members  → self only (pending)
 *   GET    /api/pledges/members/:userId          own row: any authenticated user
 *                                                 anyone else: sadaka:read + scope
 *   PUT    /api/pledges/member-pledges/:pledgeId sadaka:read  (controller gates fields)
 *   DELETE /api/pledges/member-pledges/:pledgeId sadaka:delete
 *
 * Own commitments (the caller's own pledge, no member_id anywhere)
 *   GET    /api/pledges/my-commitments           any authenticated user
 *   PUT    /api/pledges/my-commitments           any authenticated user, not read-only
 *
 * Payments (installments)
 *   GET    /api/pledges/payments/pending                  sadaka:write
 *   GET    /api/pledges/member-pledges/:pledgeId/payments sadaka:read
 *   POST   /api/pledges/member-pledges/:pledgeId/payments sadaka:read
 *                                                 managers → confirmed immediately
 *                                                 members  → pending_confirmation
 *   PUT    /api/pledges/payments/:paymentId      sadaka:write
 *   DELETE /api/pledges/payments/:paymentId      sadaka:delete
 *
 * Reporting
 *   GET    /api/pledges/report   ?year=&campaign_id=&group_id=&is_fulfilled=&scope=
 *                                                sadaka:write
 * ──────────────────────────────────────────────────────────────────
 */

const router  = require('express').Router();
const { body, param, query } = require('express-validator');
const validate   = require('../middleware/validate');
const { authenticate } = require('../middleware/auth');
const { requirePermission, blockReadOnly } = require('../middleware/permissions');
const { MODULES } = require('../config/permissions');
const ctrl = require('../controllers/pledgeController');
const clr  = require('../controllers/clearanceController');
const ahadi = require('../config/ahadiNumber');
const imp  = require('../controllers/pledgeImportController');
const commit = require('../controllers/pledgeCommitmentController');
const sms  = require('../controllers/pledgeSmsController');

// Local aliases — the whole file is one module, so name the three tiers once.
const SADAKA = MODULES.SADAKA;
const canReadSadaka   = requirePermission(SADAKA, 'read');
const canManageSadaka = requirePermission(SADAKA, 'write');
const canDeleteSadaka = requirePermission(SADAKA, 'delete');

// ── All pledge routes require authentication ──────────────────────────────────
router.use(authenticate);

// ═════════════════════════════════════════════════════════════════════════════
// PLEDGE IMPORTS (BSS-KKKT-2026-008) — staged pending, authorised separately
// ═════════════════════════════════════════════════════════════════════════════
//
// Declared before the parameterised routes so /imports is not read as an :id.
//
// Two gates, deliberately different:
//   stage / read   sadaka:write   — writes only status='pending'; nothing counts
//   approve/reject sadaka:delete  — the step that makes an import real
//
// Every role holding sadaka:write also holds sadaka:delete today, so the two
// admit the same people. They are written separately because that may change:
// if a group leader is ever given sadaka:write back, they must be able to
// prepare an import without being able to authorise one.
const canStageImport     = requirePermission(MODULES.SADAKA, 'write');
// ⚠ UWAKILI, not SADAKA. Authorising an import uses the same gate as an elder
// clearance — admin:fedha and super_admin alone. The Treasurer and the
// Accountant can prepare an import and read it; they cannot make it count.
const canAuthoriseImport = requirePermission(MODULES.UWAKILI, 'delete');

// The columns this year's sheet should carry. Declared before /imports/:batch
// so the literal path is not read as a batch id.
router.get(
  '/imports/template',
  canStageImport,
  [query('year').optional().isInt({ min: 2000, max: 2100 })],
  validate,
  imp.getTemplate
);

// Stage a parsed sheet: one row per member, one amount per campaign column.
// A blank or zero cell means the member did not pledge to that campaign, so
// `amounts` is validated as an object rather than a fixed set of fields.
router.post(
  '/imports',
  blockReadOnly,
  canStageImport,
  [
    body('pledge_year').isInt({ min: 2000, max: 2100 })
      .withMessage('pledge_year is required'),
    body('rows').isArray({ min: 1, max: 2000 })
      .withMessage('rows must be an array of 1–2000 items'),
    body('rows.*.ahadi_number').exists().withMessage('Each row needs an ahadi_number'),
    body('rows.*.amounts').isObject()
      .withMessage('Each row needs an amounts object keyed by campaign id'),
  ],
  validate,
  imp.stageImport
);

router.get('/imports', canStageImport, imp.listBatches);

router.get(
  '/imports/:batch',
  canStageImport,
  [query('status').optional().isIn(['pending', 'active', 'rejected'])],
  validate,
  imp.getBatch
);

// The authorisation step. Omit pledge_ids to decide the whole batch.
router.patch(
  '/imports/:batch/approve',
  blockReadOnly,
  canAuthoriseImport,
  [
    body('pledge_ids').optional().isArray({ min: 1, max: 2000 }),
    body('pledge_ids.*').optional().isInt({ min: 1 }),
  ],
  validate,
  imp.approveBatch
);

router.patch(
  '/imports/:batch/reject',
  blockReadOnly,
  canAuthoriseImport,
  [
    body('pledge_ids').optional().isArray({ min: 1, max: 2000 }),
    body('pledge_ids.*').optional().isInt({ min: 1 }),
    body('reason').optional({ nullable: true }).isString().isLength({ max: 255 }),
  ],
  validate,
  imp.rejectBatch
);

// Tell the members. DRY RUN unless confirm:true — this sends up to a thousand
// SMS, costs money per message and cannot be recalled, so the first call only
// reports who would receive one and what it would cost.
router.post(
  '/imports/:batch/notify',
  blockReadOnly,
  canAuthoriseImport,
  [body('confirm').optional().isBoolean()],
  validate,
  imp.notifyBatch
);

// ═════════════════════════════════════════════════════════════════════════════
// PLEDGE CLEARANCES (BSS-KKKT-2026-004) — elders record, Fedha authorises
// ═════════════════════════════════════════════════════════════════════════════
//
// Declared BEFORE /campaigns/:id and the other parameterised routes so the
// literal /clearances/... paths cannot be captured as an :id.
//
// These gate on MODULES.UWAKILI, not SADAKA — that is the whole point.
// Elders hold uwakili:write and no sadaka grant at all, so they reach the
// lookup and the submit endpoint and nothing else in this file. admin:fedha
// holds uwakili:full and is the only committee that can authorise (plus
// super_admin, by ALL ACCESS).
const canSubmitClearance  = requirePermission(MODULES.UWAKILI, 'write');
const canReadClearance    = requirePermission(MODULES.UWAKILI, 'read');
const canDecideClearance  = requirePermission(MODULES.UWAKILI, 'delete');

// ⚠ UWAKILI, not SADAKA — and written separately from canDecideClearance even
// though the two admit exactly the same people today (admin:fedha and
// super_admin, which is the Mchungaji and the Katibu).
//
// Messaging a member about their own money is not the same act as approving
// an elder's clearance, and if the parish ever separates them this is the
// line that changes. The Treasurer and the Accountant hold sadaka:write and
// can edit every figure a message would quote; they still may not send one.
const canSendMemberSms    = requirePermission(MODULES.UWAKILI, 'delete');

// Look up a member by ahadi number. Returns the number and their pledges —
// no name, phone, address or jumuiya. See the controller for why.
router.get(
  '/clearances/lookup',
  canReadClearance,
  [
    query('ahadi_number')
      .trim().notEmpty().withMessage('ahadi_number is required')
      .isLength({ max: ahadi.MAX_DIGITS }).withMessage('ahadi_number is too long')
      // Digits only. The controller canonicalises ('0421' and '421' are one
      // pledge); this just refuses what is not a number at all, so a typo
      // returns a clear message instead of a bare 404.
      .custom(v => ahadi.isValid(v)).withMessage(ahadi.INVALID_MESSAGE),
  ],
  validate,
  clr.lookupByAhadi
);

// An elder's own submissions and what became of them.
router.get(
  '/clearances/mine',
  canReadClearance,
  [
    query('limit').optional().isInt({ min: 1, max: 200 }),
    query('status').optional().isIn(['pending_confirmation', 'confirmed', 'rejected']),
  ],
  validate,
  clr.myClearances
);

// The authorisation queue.
router.get(
  '/clearances/pending',
  canDecideClearance,
  [
    query('limit').optional().isInt({ min: 1, max: 500 }),
    query('campaign_id').optional().isInt({ min: 1 }),
    query('recorded_by').optional().isInt({ min: 1 }),
  ],
  validate,
  clr.pendingClearances
);

// Submit one or more clearances. Creates pending rows; nothing counts yet.
router.post(
  '/clearances',
  blockReadOnly,
  canSubmitClearance,
  [
    body('entries').isArray({ min: 1, max: 100 })
      .withMessage('entries must be an array of 1–100 items'),
    body('entries.*.pledge_id').isInt({ min: 1 })
      .withMessage('Each entry needs a pledge_id'),
    body('entries.*.amount').isFloat({ min: 0.01 })
      .withMessage('amount must be greater than 0'),
    body('entries.*.payment_date').optional().isISO8601()
      .withMessage('payment_date must be YYYY-MM-DD'),
    body('entries.*.payment_method').optional()
      .isIn(['cash', 'bank_transfer', 'mobile_money', 'cheque']),
    body('entries.*.receipt_number').optional({ nullable: true }).isString(),
    body('entries.*.notes').optional({ nullable: true }).isString(),
  ],
  validate,
  clr.submitClearances
);

// Authorise or refuse — in bulk or one at a time; the UI passes an array
// either way.
router.patch(
  '/clearances/approve',
  blockReadOnly,
  canDecideClearance,
  [
    body('payment_ids').isArray({ min: 1, max: 500 })
      .withMessage('payment_ids must be an array of 1–500 ids'),
    body('payment_ids.*').isInt({ min: 1 }),
  ],
  validate,
  clr.approveClearances
);

router.patch(
  '/clearances/reject',
  blockReadOnly,
  canDecideClearance,
  [
    body('payment_ids').isArray({ min: 1, max: 500 })
      .withMessage('payment_ids must be an array of 1–500 ids'),
    body('payment_ids.*').isInt({ min: 1 }),
    body('reason').optional({ nullable: true }).isString()
      .isLength({ max: 255 }).withMessage('reason must be under 255 characters'),
  ],
  validate,
  clr.rejectClearances
);

// ── Pledge types (catalogue) ──────────────────────────────────────────────────
// No permission check: the catalogue is just the list of things one may pledge
// to, and a member needs it to fill in the form. Carries no amounts.
router.get('/types', ctrl.getPledgeTypes);

// ── Reporting ─────────────────────────────────────────────────────────────────
// Aggregate across members, so manager-level even though it is a GET.
router.get(
  '/report',
  canManageSadaka,
  [
    query('year').optional().isInt({ min: 2000, max: 2100 }).withMessage('year must be a valid year'),
    query('campaign_id').optional().isInt({ min: 1 }).withMessage('campaign_id must be a positive integer'),
    query('group_id').optional().isInt({ min: 1 }).withMessage('group_id must be a positive integer'),
    query('is_fulfilled').optional().isIn(['0', '1']).withMessage('is_fulfilled must be 0 or 1'),
    query('scope').optional().isIn(['church', 'group', 'member']).withMessage('scope must be church | group | member'),
  ],
  validate,
  ctrl.getReport
);

// ── Campaigns ─────────────────────────────────────────────────────────────────

// Members can list campaigns so they know what to pledge to.
// The controller restricts them to church-wide active campaigns only.
// ⚠ NO canReadSadaka (BSS-KKKT-2026-053). The controller answers every
// authenticated caller, but the grant decides what the response CONTAINS:
// without sadaka it returns the campaigns the caller is in, named and dated,
// and none of subscriber_count, total_pledged, total_paid or who opened them.
// A gate here would mean nobody outside the five sadaka keys could put a name
// against their own pledge on /dashboard/my-pledges.
router.get('/campaigns', ctrl.getCampaigns);

// Only managers create campaigns.
router.post(
  '/campaigns',
  blockReadOnly,
  canManageSadaka,
  [
    body('name').trim().notEmpty().withMessage('Campaign name is required'),
    body('pledge_type_id').isInt({ min: 1 }).withMessage('pledge_type_id must be a positive integer'),
    body('pledge_year')
      .isInt({ min: 2000, max: 2100 })
      .withMessage('pledge_year must be a valid year (2000–2100)'),
    body('scope')
      .isIn(['church', 'group', 'member'])
      .withMessage('scope must be church | group | member'),
    body('group_id')
      .optional({ nullable: true })
      .isInt({ min: 1 })
      .withMessage('group_id must be a positive integer'),
    body('member_id')
      .optional({ nullable: true })
      .isInt({ min: 1 })
      .withMessage('member_id must be a positive integer'),
    body('target_amount')
      .optional()
      .isFloat({ min: 0 })
      .withMessage('target_amount must be a non-negative number'),
    body('start_date')
      .optional({ nullable: true })
      .isISO8601()
      .withMessage('start_date must be a valid date (YYYY-MM-DD)'),
    body('end_date')
      .optional({ nullable: true })
      .isISO8601()
      .withMessage('end_date must be a valid date (YYYY-MM-DD)'),
  ],
  validate,
  ctrl.createCampaign
);

// Members can fetch a single campaign (controller restricts to church-wide active).
router.get(
  '/campaigns/:id',
  canReadSadaka,
  [param('id').isInt({ min: 1 }).withMessage('Campaign id must be a positive integer')],
  validate,
  ctrl.getCampaign
);

router.put(
  '/campaigns/:id',
  blockReadOnly,
  canManageSadaka,
  [
    param('id').isInt({ min: 1 }).withMessage('Campaign id must be a positive integer'),
    body('target_amount').optional().isFloat({ min: 0 }).withMessage('target_amount must be a non-negative number'),
    body('start_date').optional({ nullable: true }).isISO8601().withMessage('start_date must be YYYY-MM-DD'),
    body('end_date').optional({ nullable: true }).isISO8601().withMessage('end_date must be YYYY-MM-DD'),
    body('is_active').optional().isBoolean().withMessage('is_active must be boolean'),
  ],
  validate,
  ctrl.updateCampaign
);

router.delete(
  '/campaigns/:id',
  blockReadOnly,
  canDeleteSadaka,
  [param('id').isInt({ min: 1 }).withMessage('Campaign id must be a positive integer')],
  validate,
  ctrl.deleteCampaign
);

// ── Member pledges per campaign ───────────────────────────────────────────────

// Every pledge in the campaign, across members — manager-level.
router.get(
  '/campaigns/:id/members',
  canManageSadaka,
  [param('id').isInt({ min: 1 })],
  validate,
  ctrl.getCampaignPledges
);

// Self-pledge: members may subscribe themselves to a church-wide campaign.
// The controller ignores body.member_id for members and uses their own id.
// member_id validation is therefore optional here.
router.post(
  '/campaigns/:id/members',
  blockReadOnly,
  canReadSadaka,
  [
    param('id').isInt({ min: 1 }).withMessage('Campaign id must be a positive integer'),
    body('member_id')
      .optional({ nullable: true })
      .isInt({ min: 1 })
      .withMessage('member_id must be a positive integer'),
    body('annual_amount')
      .isFloat({ min: 1 })
      .withMessage('annual_amount must be greater than 0'),
    body('pledge_number')
      .optional({ nullable: true })
      .isString()
      .withMessage('pledge_number must be a string'),
    body('signed_date')
      .optional({ nullable: true })
      .isISO8601()
      .withMessage('signed_date must be YYYY-MM-DD'),
  ],
  validate,
  ctrl.addMemberPledge
);

// ═════════════════════════════════════════════════════════════════════════════
// MY COMMITMENTS (BSS-KKKT-2026-019)
//
// A member commits their own annual amount against the church-wide campaigns
// Fedha na Mipango has opened for a year. Fedha creates the campaigns; the
// member states the amount.
//
// ⚠ NO MODULE GRANT. Authentication is the whole gate. (BSS-KKKT-2026-052)
//
// These two were canReadSadaka, which reads as the careful choice and was
// wrong: sadaka is the OFFERINGS module — other people's money — and only
// five of the thirteen keys hold it at any level. The other eight are
// Katibu, Katibu Msaidizi, Milki, Tehama, the auditor, the Mzee wa Kanisa,
// the Kiongozi wa Jumuiya and the parish worker. Every one of them is also a
// parishioner with their own ahadi, and every one of them got 403 trying to
// state it.
//
// The fix is NOT to hand those eight sadaka:read. That would open the whole
// offerings module to an elder and a group leader, and the parish spec is
// explicit twice over — "Elder = Not Sadaka", "Group Leader – Not SADAKA".
// canReadSadaka still guards the other ten routes in this file.
//
// What makes authentication sufficient here is the paragraph below: there is
// no member_id to point anywhere. The caller can only ever read and write
// their own row, which needs no permission beyond being the caller.
//
// blockReadOnly stays on the PUT: a read-only key does not write, and that
// includes writing its own pledge. The auditor can still OPEN the page.
//
// Both paths are literal and declared BEFORE '/members/:userId' and
// '/member-pledges/:pledgeId', so neither is read as an id.
//
// ⚠ There is no member_id parameter anywhere here, on purpose. The member is
// always req.user.id, which is what makes committing on someone else's behalf
// impossible rather than merely guarded.
// ═════════════════════════════════════════════════════════════════════════════
router.get(
  '/my-commitments',
  [query('year').toInt().isInt({ min: 2000, max: 2100 }).withMessage('year must be between 2000 and 2100')],
  validate,
  commit.getMyCommitments
);

router.put(
  '/my-commitments',
  blockReadOnly,
  [
    body('year').toInt().isInt({ min: 2000, max: 2100 }).withMessage('year must be between 2000 and 2100'),
    body('commitments').isArray({ min: 1, max: 50 }).withMessage('commitments must be an array of 1 to 50 entries'),
  ],
  validate,
  commit.putMyCommitments
);

// ── All pledges for one member ────────────────────────────────────────────────
// Rev 2 had no guard at all here, relying entirely on the controller. The
// coarse gate was then made explicit — and that gate turned out to lock the
// eight keys with no sadaka out of their OWN pledges (BSS-KKKT-2026-053).
//
// ⚠ So the coarse gate is gone again, and this time deliberately: the
//   controller refuses :userId unless the caller holds sadaka:read, and
//   refuses anyone but a manager a :userId other than their own. Reading your
//   own row needs no grant. Both checks are at the top of getMemberPledges
//   with a note not to reorder them.
router.get(
  '/members/:userId',
  [param('userId').toInt().isInt({ min: 1 }).withMessage('userId must be a positive integer')],
  validate,
  ctrl.getMemberPledges
);

// ── Message one member about their own pledges (BSS-KKKT-2026-041) ───────────
//
// ⚠ POST, and it is NOT idempotent — that is the whole point. Without
//   confirm:true nothing is sent and the response is a preview: the templates
//   this member's rows support, the exact text, the number, and what the
//   gateway will bill. With confirm:true the message goes and cannot be
//   recalled. Never wire both calls to the same button.
//
// blockReadOnly as well as the permission: an auditor key must not be able to
// spend the parish's SMS credit even if it somehow held uwakili:delete.
router.post('/sms', blockReadOnly, canSendMemberSms, sms.sendBulkSms);

router.post(
  '/members/:userId/sms',
  blockReadOnly,
  canSendMemberSms,
  [
    param('userId').toInt().isInt({ min: 1 }).withMessage('userId must be a positive integer'),
    body('template_id').optional().isString().isLength({ max: 32 }),
    // Length is checked here AND in the controller. This one stops an
    // oversized body being parsed and rendered at all; the controller's
    // counts segments, which is what actually decides the bill.
    body('message').optional().isString().isLength({ max: 1600 })
      .withMessage('message must be 1600 characters or fewer'),
    body('campaign_id').optional({ nullable: true }).toInt().isInt({ min: 1 }),
    body('year').optional().toInt().isInt({ min: 2000, max: 2100 }),
    body('confirm').optional().isBoolean(),
  ],
  validate,
  sms.sendMemberSms
);

// What has already been sent to this member. Same gate as sending, so whoever
// is about to send a reminder can see that one went out last week.
router.get(
  '/members/:userId/sms',
  canSendMemberSms,
  [
    param('userId').toInt().isInt({ min: 1 }),
    query('limit').optional().toInt().isInt({ min: 1, max: 100 }),
  ],
  validate,
  sms.listMemberSms
);

// ── Edit a specific member pledge ─────────────────────────────────────────────
// Read-level gate: members reach their own pending pledge through here.
// The controller enforces the per-role field restrictions — see the warning
// at the top of this file, it still references retired role names.
router.put(
  '/member-pledges/:pledgeId',
  blockReadOnly,
  canReadSadaka,
  [
    param('pledgeId').isInt({ min: 1 }),
    // min 0, not 1: a manager may correct a mis-keyed pledge down to zero,
    // which under the enrolment model is a STATED amount of nothing rather
    // than an absent one. The controller applies the real floor per role —
    // members still cannot go below 1. BSS-KKKT-2026-025.
    body('annual_amount')
      .optional()
      .isFloat({ min: 0 })
      .withMessage('annual_amount must be 0 or more'),
    body('pledge_number')
      .optional({ nullable: true })
      .isString(),
    body('signed_date')
      .optional({ nullable: true })
      .isISO8601()
      .withMessage('signed_date must be YYYY-MM-DD'),
    body('is_fulfilled')
      .optional()
      .isBoolean(),
    body('notes')
      .optional({ nullable: true })
      .isString(),
    // Status is accepted at the route level; the controller rejects it
    // unless the caller holds sadaka:write.
    body('status')
      .optional()
      .isIn(['pending', 'active', 'rejected'])
      .withMessage('status must be pending | active | rejected'),
  ],
  validate,
  ctrl.updateMemberPledge
);

// Pending confirmations across all members — manager-level.
router.get(
  '/payments/pending',
  canManageSadaka,
  [
    query('limit').optional().isInt({ min: 1, max: 200 }).withMessage('limit must be 1–200'),
    query('campaign_id').optional().isInt({ min: 1 }),
  ],
  validate,
  ctrl.getPendingPayments
);

router.delete(
  '/member-pledges/:pledgeId',
  blockReadOnly,
  canDeleteSadaka,
  [param('pledgeId').isInt({ min: 1 })],
  validate,
  ctrl.deleteMemberPledge
);

// ── Payments (installments) ───────────────────────────────────────────────────

// Read-level: members view their own payments; the controller scopes.
router.get(
  '/member-pledges/:pledgeId/payments',
  canReadSadaka,
  [param('pledgeId').isInt({ min: 1 })],
  validate,
  ctrl.getPayments
);

// Members may submit payments against their own active pledge.
// The controller creates them as status = 'pending_confirmation'.
// Managers record them as status = 'confirmed' immediately.
router.post(
  '/member-pledges/:pledgeId/payments',
  blockReadOnly,
  canReadSadaka,
  [
    param('pledgeId').isInt({ min: 1 }).withMessage('pledgeId must be a positive integer'),
    body('amount').isFloat({ min: 0.01 }).withMessage('amount must be greater than 0'),
    body('payment_date').isISO8601().withMessage('payment_date is required (YYYY-MM-DD)'),
    body('payment_method')
      .optional()
      .isIn(['cash', 'bank_transfer', 'mobile_money', 'cheque'])
      .withMessage('payment_method must be cash | bank_transfer | mobile_money | cheque'),
    body('receipt_number').optional({ nullable: true }).isString(),
    body('notes').optional({ nullable: true }).isString(),
  ],
  validate,
  ctrl.addPayment
);

// Confirm, reject, or correct a payment — manager-level.
// Rev 2 let group_leader confirm for their group; see the warning at the top.
router.put(
  '/payments/:paymentId',
  blockReadOnly,
  canManageSadaka,
  [
    param('paymentId').isInt({ min: 1 }).withMessage('paymentId must be a positive integer'),
    body('status')
      .optional()
      .isIn(['confirmed', 'rejected'])
      .withMessage('status must be confirmed | rejected'),
    body('amount')
      .optional()
      .isFloat({ min: 0.01 })
      .withMessage('amount must be greater than 0'),
    body('payment_date')
      .optional()
      .isISO8601()
      .withMessage('payment_date must be YYYY-MM-DD'),
    body('payment_method')
      .optional()
      .isIn(['cash', 'bank_transfer', 'mobile_money', 'cheque'])
      .withMessage('payment_method must be cash | bank_transfer | mobile_money | cheque'),
    body('receipt_number').optional({ nullable: true }).isString(),
    body('notes').optional({ nullable: true }).isString(),
  ],
  validate,
  ctrl.updatePayment
);

router.delete(
  '/payments/:paymentId',
  blockReadOnly,
  canDeleteSadaka,
  [param('paymentId').isInt({ min: 1 })],
  validate,
  ctrl.deletePayment
);

module.exports = router;