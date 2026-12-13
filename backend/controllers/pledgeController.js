/**
 * pledgeController.js
 * ────────────────────
 * Pledge Campaign module for KKKT Yombo Portal
 * Ref: BSS-KKKT-2026-003
 *
 * Three layers:
 *  1. Pledge Campaigns   — admin creates a campaign (Jengo 2026, Uwakili 2026 …)
 *                          scoped to church | group | member
 *  2. Member Pledges     — a member's personal commitment to a campaign:
 *                          amount pledged, pledge card number, signed date
 *  3. Pledge Payments    — installment payments against a member pledge
 *                          (amount, date, method, receipt number)
 *
 * Access (rev 2 — BSS-KKKT-2026-003)
 * ──────────────────────────────────
 * This module is sadaka/uwakili, and the parish role spec excludes two
 * roles from it by name:
 *     Group Leader – Not SADAKA, namba ya ahadi
 *     Elder        – Not Sadaka
 *
 * Rev 1 gave both of them campaign creation, pledge editing and payment
 * confirmation, and gave elder deletion rights. Neither holds any sadaka
 * grant now. Who does:
 *
 *   super_admin   Mchungaji, Katibu       full   (manage + delete)
 *   admin:fedha   Fedha na Mipango        full
 *   mweka_hazina  Treasurer               full
 *   mhasibu       Accountant              full
 *   member                                read   own records, self-pledge
 *
 * Nothing below names a role. Every check asks config/permissions.js, and
 * ROW SCOPE comes from the caller's grant rather than from `role ===
 * 'group_leader'`. That matters: if you later restore group leaders by
 * adding [MODULES.SADAKA]: 'write' to their grant — the documented
 * one-line revert — the group scoping in this file starts working for them
 * again automatically, because it keys off memberView().scope, not a name.
 *
 * Routes wired in pledgeRoutes.js.
 */

const db = require('../config/db');
const { enrolCampaign } = require('../services/pledgeEnrolment');
const { can, memberView, MODULES } = require('../config/permissions');

// ── Permission helpers ────────────────────────────────────────────────────────
// Members hold SADAKA at 'read'; managers hold it at 'full'. So 'write' is
// what separates "may see my own pledge" from "may administer the campaign",
// and 'delete' marks the destructive tier that was pastor/elder in rev 1.

/**
 * BSS-KKKT-2026-011. Which rows of v_pledge_summary count as pledges.
 *
 * Migration 08 subscribed every numbered member to every church-wide
 * campaign, so the view carries roughly 2,952 PLACEHOLDER rows: a real
 * subscription with no amount stated. A LIST of pledges must leave those out
 * — "who pledged to Jengo" should not name 984 people who have not — while a
 * lookup of ONE pledge must still find it. That is why this is a clause here
 * and not a filter inside the view: six handlers in this file do
 * `SELECT * FROM v_pledge_summary WHERE pledge_id = ?`, and a view that hid
 * rows would return nothing for a placeholder.
 *
 * `OR payment_count > 0` is the part that matters. An elder can now record a
 * payment for a member with no stated pledge — that is the point of
 * subscribing everyone — so filtering on is_placeholder alone would hide real
 * shillings from every report that reads this view.
 */
const REAL_PLEDGE = '(is_placeholder = 0 OR payment_count > 0)';

/** May see pledge data at all (managers and members). */
const canViewSadaka = (user) => can(user, MODULES.SADAKA, 'read');

/** May administer campaigns, pledges and payment confirmation. */
const canManageSadaka = (user) => can(user, MODULES.SADAKA, 'write');

/** May delete campaigns, pledges and payments, and change pledge status. */
const canDeleteSadaka = (user) => can(user, MODULES.SADAKA, 'delete');

/**
 * Row scope for pledge data: 'all' | 'group' | 'own'.
 *
 * Taken from the caller's member grant, because a pledge is reached through
 * the member it belongs to. A parish-level manager gets 'all'; a member gets
 * 'own'; a group-scoped role — none today, but see the note above — gets
 * 'group'.
 */
const sadakaScope = (user) => memberView(user).scope;

// ── Scope guard ───────────────────────────────────────────────────────────────
// Ensures a group-scoped caller can only touch members in their own group.
async function memberInGroup(memberId, groupId) {
  if (groupId == null) return false;
  const [rows] = await db.execute(
    'SELECT id FROM users WHERE id = ? AND group_id = ?',
    [memberId, groupId]
  );
  return rows.length > 0;
}


// ═══════════════════════════════════════════════════════════════════════════════
// SECTION 1 — PLEDGE CAMPAIGNS
// ═══════════════════════════════════════════════════════════════════════════════

// ── GET /api/pledges/campaigns ────────────────────────────────────────────────
// Returns all campaigns visible to the caller.
// A group-scoped caller sees church-wide plus their own group's campaigns.
exports.getCampaigns = async (req, res, next) => {
  try {
    const { id: userId, groupId } = req.user;

    /**
     * ⚠ THE 403 BECAME A NARROWER ANSWER (BSS-KKKT-2026-053)
     *
     * This opened with a blanket canViewSadaka check, so eight of the thirteen
     * keys could not read the campaign list at all — and /dashboard/my-pledges
     * needs it to put a name against the caller's own rows. Katibu, Katibu
     * Msaidizi, Milki, Tehama, the auditor, the Mzee wa Kanisa, the Kiongozi
     * wa Jumuiya and the parish worker all got 403 looking at their own ahadi.
     *
     * Opening the whole response to them was not an option: the columns below
     * include subscriber_count, total_pledged and total_paid — how much the
     * parish has pledged and collected — plus the name of whoever opened the
     * campaign and, for a member-scoped one, whose it is. That is the
     * offerings module, and "Elder = Not Sadaka" is in the parish spec twice.
     *
     * So the grant now decides WHAT COMES BACK rather than WHETHER anything
     * does. Without sadaka the caller gets the campaigns they are in, named
     * and dated, and none of the money.
     */
    const seesMoney = canViewSadaka(req.user);

    // The financial columns, and the joins that compute them, exist only for a
    // caller entitled to them — cheaper than selecting and deleting, and there
    // is no path where an aggregate is computed and then dropped.
    const moneyCols = seesMoney ? `,
        u.full_name                         AS created_by_name,
        mu.full_name                        AS target_member_name,
        COUNT(DISTINCT mp.id)               AS subscriber_count,
        COALESCE(SUM(mp.annual_amount), 0)  AS total_pledged,
        COALESCE(SUM(pp.amount), 0)         AS total_paid` : '';

    const moneyJoins = seesMoney ? `
      JOIN      users            u  ON u.id  = pc.created_by
      LEFT JOIN users            mu ON mu.id = pc.member_id
      LEFT JOIN member_pledges   mp ON mp.campaign_id = pc.id
      LEFT JOIN pledge_payments  pp ON pp.pledge_id   = mp.id` : '';

    let sql = `
      SELECT
        pc.*,
        pt.name_sw                          AS pledge_type_name,
        pt.name_en                          AS pledge_type_name_en,
        g.name                              AS group_name${moneyCols}
      FROM pledge_campaigns pc
      JOIN      pledge_types pt ON pt.id = pc.pledge_type_id
      LEFT JOIN \`groups\`     g  ON g.id  = pc.group_id${moneyJoins}
    `;

    const params = [];

    if (!seesMoney) {
      // Church-wide campaigns, plus any campaign this caller actually holds a
      // pledge in — which is what a page listing their own pledges needs.
      //
      // ⚠ The subquery is keyed on the CALLER, never on a parameter, so this
      //   branch cannot be pointed at anyone else's subscriptions.
      //
      // is_active is required of a church-wide campaign (a closed one is not
      // something to pledge to) but NOT of one they are already in: a pledge
      // in a campaign that has since been closed still needs its name, or the
      // row renders with a blank label.
      sql += ` WHERE (pc.scope = 'church' AND pc.is_active = 1)
                  OR pc.id IN (SELECT campaign_id FROM member_pledges WHERE member_id = ?)`;
      params.push(userId);
    } else if (sadakaScope(req.user) === 'group') {
      // Church-wide plus their own group's campaigns.
      //
      // ⚠ NO ROLE REACHES THIS TODAY. The only group-scoped keys are elder and
      //   group_leader and neither holds any sadaka, so they land in the
      //   branch above. It is kept because it is the correct behaviour if the
      //   matrix ever grants a group-scoped key sadaka:read — unlike the
      //   duplicate `else if (!canManageSadaka)` that used to sit at the foot
      //   of this chain, which repeated the condition of the branch before it
      //   and could never run under any matrix at all.
      sql += ` WHERE pc.is_active = 1
                 AND (pc.scope = 'church'
                      OR (pc.scope = 'group' AND pc.group_id = ?))`;
      params.push(groupId);
    } else if (!canManageSadaka(req.user)) {
      // A member: church-wide active campaigns, so they can self-pledge.
      sql += ` WHERE pc.is_active = 1 AND pc.scope = 'church'`;
    }

    // Only the aggregate shape needs grouping.
    if (seesMoney) {
      sql += `
      GROUP BY
        pc.id, pt.name_sw, pt.name_en,
        u.full_name, g.name, mu.full_name`;
    }

    sql += `
      ORDER BY pc.pledge_year DESC, pc.created_at DESC
    `;

    const [rows] = await db.execute(sql, params);
    res.json({ success: true, data: rows, meta: { financials: seesMoney } });
  } catch (err) { next(err); }
};

// ── GET /api/pledges/campaigns/:id ────────────────────────────────────────────
exports.getCampaign = async (req, res, next) => {
  try {
    const { groupId } = req.user;

    // Read gate first. Row scope is derived from the caller's member grant,
    // and a role with no sadaka grant can still have a member scope of
    // 'group' (elder does) — so scope branching must never run before this.
    if (!canViewSadaka(req.user)) {
      return res.status(403).json({ success: false, message: 'Access denied.' });
    }

    const [rows] = await db.execute(`
      SELECT
        pc.*,
        pt.name_sw                          AS pledge_type_name,
        pt.name_en                          AS pledge_type_name_en,
        u.full_name                         AS created_by_name,
        g.name                              AS group_name,
        mu.full_name                        AS target_member_name,
        COUNT(DISTINCT mp.id)               AS subscriber_count,
        COALESCE(SUM(mp.annual_amount), 0)  AS total_pledged,
        COALESCE(SUM(pp.amount), 0)         AS total_paid
      FROM pledge_campaigns pc
      JOIN  pledge_types pt   ON pt.id  = pc.pledge_type_id
      JOIN  users        u    ON u.id   = pc.created_by
      LEFT JOIN \`groups\`  g    ON g.id   = pc.group_id
      LEFT JOIN users      mu   ON mu.id  = pc.member_id
      LEFT JOIN member_pledges mp ON mp.campaign_id = pc.id
      LEFT JOIN pledge_payments pp ON pp.pledge_id = mp.id
      WHERE pc.id = ?
      GROUP BY
        pc.id, pt.name_sw, pt.name_en,
        u.full_name, g.name, mu.full_name
    `, [req.params.id]);

    if (!rows.length) {
      return res.status(404).json({ success: false, message: 'Campaign not found.' });
    }

    const campaign = rows[0];

    // group_leader access check
    if (sadakaScope(req.user) === 'group') {
      if (campaign.scope === 'group' && campaign.group_id !== groupId) {
        return res.status(403).json({ success: false, message: 'Access denied.' });
      }
      if (campaign.scope === 'member') {
        return res.status(403).json({ success: false, message: 'Access denied.' });
      }
    } else if (!canManageSadaka(req.user)) {
      // Members can only view church-wide active campaigns
      if (!campaign.is_active || campaign.scope !== 'church') {
        return res.status(403).json({ success: false, message: 'Access denied.' });
      }
    } else if (!canManageSadaka(req.user)) {
      return res.status(403).json({ success: false, message: 'Access denied.' });
    }

    res.json({ success: true, data: campaign });
  } catch (err) { next(err); }
};

// ── POST /api/pledges/campaigns ───────────────────────────────────────────────
// Admin creates a new pledge campaign.
exports.createCampaign = async (req, res, next) => {
  try {
    const { id: userId, groupId } = req.user;
    if (!canManageSadaka(req.user)) {
      return res.status(403).json({ success: false, message: 'Access denied.' });
    }

    const {
      name,
      pledge_type_id,
      description,
      scope        = 'church',
      group_id,
      member_id,
      pledge_year,
      start_date,
      end_date,
      target_amount = 0,
    } = req.body;

    // ── Validation ──────────────────────────────────────────
    if (!name || !String(name).trim()) {
      return res.status(400).json({ success: false, message: 'Campaign name is required.' });
    }
    if (!pledge_type_id) {
      return res.status(400).json({ success: false, message: 'pledge_type_id is required.' });
    }
    if (!pledge_year) {
      return res.status(400).json({ success: false, message: 'pledge_year is required.' });
    }
    if (!['church', 'group', 'member'].includes(scope)) {
      return res.status(400).json({ success: false, message: 'scope must be church | group | member.' });
    }
    if (scope === 'group' && !group_id) {
      return res.status(400).json({ success: false, message: 'group_id is required when scope is group.' });
    }
    if (scope === 'member' && !member_id) {
      return res.status(400).json({ success: false, message: 'member_id is required when scope is member.' });
    }

    // group_leader can only create group-scoped campaigns for their own group
    if (sadakaScope(req.user) === 'group') {
      if (scope === 'church') {
        return res.status(403).json({ success: false, message: 'Group leaders cannot create church-wide campaigns.' });
      }
      if (scope === 'group' && Number(group_id) !== groupId) {
        return res.status(403).json({ success: false, message: 'You can only create campaigns for your own group.' });
      }
    }

    // Verify pledge_type exists
    const [typeRows] = await db.execute(
      'SELECT id FROM pledge_types WHERE id = ? AND is_active = 1',
      [pledge_type_id]
    );
    if (!typeRows.length) {
      return res.status(400).json({ success: false, message: 'Invalid or inactive pledge_type_id.' });
    }

    const [result] = await db.execute(`
      INSERT INTO pledge_campaigns
        (name, pledge_type_id, description, scope, group_id, member_id,
         pledge_year, start_date, end_date, target_amount, created_by)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `, [
      String(name).trim(),
      pledge_type_id,
      description   || null,
      scope,
      scope === 'group'   ? (group_id  || null) : null,
      scope === 'member'  ? (member_id || null) : null,
      pledge_year,
      start_date    || null,
      end_date      || null,
      Number(target_amount) || 0,
      userId,
    ]);

    const [newRows] = await db.execute(`
      SELECT pc.*, pt.name_sw AS pledge_type_name, u.full_name AS created_by_name
      FROM pledge_campaigns pc
      JOIN pledge_types pt ON pt.id = pc.pledge_type_id
      JOIN users        u  ON u.id  = pc.created_by
      WHERE pc.id = ?
    `, [result.insertId]);

    // ── Enrol the parish (BSS-KKKT-2026-010) ──────────────────────────
    // A church-wide campaign subscribes every numbered member at no stated
    // amount, so the parish does not have to be re-enrolled by hand each
    // year and the elders can record a payment against it from the day it
    // opens. Group- and member-scoped campaigns are left alone: enrolling
    // 982 members into one jumuiya's campaign is exactly the mistake the
    // scope column exists to prevent.
    //
    // enrolCampaign never throws — the campaign is created either way, and a
    // gap is repaired by re-running migration 08. Failing the request here
    // would tell the user the campaign was not created when it was.
    let enrolled = 0;
    if (scope === 'church') {
      enrolled = await enrolCampaign(result.insertId, userId);
    }

    res.status(201).json({
      success: true,
      message: scope === 'church' && enrolled
        ? `Campaign "${name}" created. ${enrolled} members enrolled at no stated amount.`
        : `Campaign "${name}" created.`,
      data:    newRows[0],
      ...(scope === 'church' ? { enrolled } : {}),
    });
  } catch (err) { next(err); }
};

// ── PUT /api/pledges/campaigns/:id ────────────────────────────────────────────
exports.updateCampaign = async (req, res, next) => {
  try {
    const { id: userId, groupId } = req.user;
    if (!canManageSadaka(req.user)) {
      return res.status(403).json({ success: false, message: 'Access denied.' });
    }

    const [existing] = await db.execute(
      'SELECT * FROM pledge_campaigns WHERE id = ?',
      [req.params.id]
    );
    if (!existing.length) {
      return res.status(404).json({ success: false, message: 'Campaign not found.' });
    }

    const c = existing[0];

    // group_leader scope guard
    if (sadakaScope(req.user) === 'group') {
      if (c.scope === 'church' || c.scope === 'member') {
        return res.status(403).json({ success: false, message: 'Access denied.' });
      }
      if (c.group_id !== groupId) {
        return res.status(403).json({ success: false, message: 'Access denied.' });
      }
    }

    const {
      name, description, start_date, end_date,
      target_amount, is_active,
    } = req.body;

    // Only allow safe fields to be updated — scope / type / year are immutable
    const fields = [], params = [];
    if (name          !== undefined) { fields.push('name = ?');          params.push(String(name).trim()); }
    if (description   !== undefined) { fields.push('description = ?');   params.push(description || null); }
    if (start_date    !== undefined) { fields.push('start_date = ?');    params.push(start_date  || null); }
    if (end_date      !== undefined) { fields.push('end_date = ?');      params.push(end_date    || null); }
    if (target_amount !== undefined) { fields.push('target_amount = ?'); params.push(Number(target_amount) || 0); }
    if (is_active     !== undefined) { fields.push('is_active = ?');     params.push(is_active ? 1 : 0); }

    if (!fields.length) {
      return res.status(400).json({ success: false, message: 'No updatable fields provided.' });
    }

    params.push(req.params.id);
    await db.execute(`UPDATE pledge_campaigns SET ${fields.join(', ')} WHERE id = ?`, params);

    const [updated] = await db.execute(`
      SELECT pc.*, pt.name_sw AS pledge_type_name, u.full_name AS created_by_name
      FROM pledge_campaigns pc
      JOIN pledge_types pt ON pt.id = pc.pledge_type_id
      JOIN users        u  ON u.id  = pc.created_by
      WHERE pc.id = ?
    `, [req.params.id]);

    res.json({ success: true, message: 'Campaign updated.', data: updated[0] });
  } catch (err) { next(err); }
};

// ── DELETE /api/pledges/campaigns/:id ─────────────────────────────────────────
// Soft-delete (set is_active = 0). Requires sadaka:delete.
exports.deleteCampaign = async (req, res, next) => {
  try {
    if (!canDeleteSadaka(req.user)) {
      return res.status(403).json({ success: false, message: 'You do not have permission to delete campaigns.' });
    }

    const [existing] = await db.execute(
      'SELECT id, name FROM pledge_campaigns WHERE id = ?', [req.params.id]
    );
    if (!existing.length) {
      return res.status(404).json({ success: false, message: 'Campaign not found.' });
    }

    // Check for existing member pledges — warn but allow
    const [[{ count }]] = await db.execute(
      'SELECT COUNT(*) AS count FROM member_pledges WHERE campaign_id = ?',
      [req.params.id]
    );

    await db.execute(
      'UPDATE pledge_campaigns SET is_active = 0 WHERE id = ?',
      [req.params.id]
    );

    res.json({
      success: true,
      message: `Campaign "${existing[0].name}" deactivated.`,
      affected_pledges: count,
    });
  } catch (err) { next(err); }
};


// ═══════════════════════════════════════════════════════════════════════════════
// SECTION 2 — MEMBER PLEDGES
// ═══════════════════════════════════════════════════════════════════════════════

// ── GET /api/pledges/campaigns/:id/members ────────────────────────────────────
// All member pledges for a specific campaign (with payment summary).
exports.getCampaignPledges = async (req, res, next) => {
  try {
    const { id: userId, groupId } = req.user;
    if (!canManageSadaka(req.user)) {
      return res.status(403).json({ success: false, message: 'Access denied.' });
    }

    const campaignId = req.params.id;
    const scope      = sadakaScope(req.user);

    const conditions = ['campaign_id = ?'];
    const params     = [campaignId];

    if (scope === 'group') {
      const [c] = await db.execute(
        'SELECT scope, group_id FROM pledge_campaigns WHERE id = ?', [campaignId]
      );
      if (!c.length) return res.status(404).json({ success: false, message: 'Campaign not found.' });
      if (c[0].scope === 'group' && c[0].group_id !== groupId) {
        return res.status(403).json({ success: false, message: 'Access denied.' });
      }

      // ⚠ Rev 1 stopped at the check above and then returned every pledge in
      // the campaign. For a CHURCH-WIDE campaign that check passes for any
      // group-scoped caller, so they received every member's pledged amount
      // and payment history across the whole parish — the campaign was in
      // scope, but its subscribers were not. Filter the rows too.
      if (groupId == null) {
        return res.json({ success: true, data: [] });
      }
      conditions.push('member_id IN (SELECT id FROM users WHERE group_id = ?)');
      params.push(groupId);
    }

    // Placeholders excluded: this answers "who pledged", not "who is
    // subscribed". One with money against it stays — see REAL_PLEDGE.
    const [rows] = await db.execute(`
      SELECT * FROM v_pledge_summary
      WHERE ${conditions.join(' AND ')} AND ${REAL_PLEDGE}
      ORDER BY member_name
    `, params);

    res.json({ success: true, data: rows });
  } catch (err) { next(err); }
};

// ── GET /api/pledges/members/:userId ─────────────────────────────────────────
// All pledges for one specific member (across all campaigns).
exports.getMemberPledges = async (req, res, next) => {
  try {
    const { id: callerId, groupId } = req.user;
    const targetId = parseInt(req.params.userId);
    const isSelf   = callerId === targetId;

    // Read gate first. Row scope is derived from the caller's member grant,
    // and a role with no sadaka grant can still have a member scope of
    // 'group' (elder does) — so scope branching must never run before this.
    //
    // ⚠ EXCEPT FOR YOUR OWN ROWS (BSS-KKKT-2026-053). sadaka is the offerings
    //   module and eight of the thirteen keys hold none of it, so this check
    //   was refusing those eight their own ahadi on /dashboard/my-pledges.
    //   Reading your own pledge needs no grant beyond being you.
    //
    //   This is safe because of the check immediately below, which already
    //   confined every non-manager to their own id: the only callers the
    //   exemption lets through are asking about themselves, and the query is
    //   WHERE member_id = targetId. Do not reorder these two.
    if (!isSelf && !canViewSadaka(req.user)) {
      return res.status(403).json({ success: false, message: 'Access denied.' });
    }

    // Members can view their own; managers can view anyone in scope
    if (!canManageSadaka(req.user) && !isSelf) {
      return res.status(403).json({ success: false, message: 'Access denied.' });
    }
    if (sadakaScope(req.user) === 'group') {
      const inGroup = await memberInGroup(targetId, groupId);
      if (!inGroup && !isSelf) {
        return res.status(403).json({ success: false, message: 'Access denied.' });
      }
    }

    // Placeholders are KEPT here, deliberately, unlike the campaign list and
    // the report. This is one member's own handful of rows, and "you are
    // subscribed to Jengo, no amount set yet" is something they should see —
    // it is how a member learns they can state a figure. The screen reads
    // is_placeholder to label it rather than printing a 0.
    const [rows] = await db.execute(`
      SELECT * FROM v_pledge_summary
      WHERE member_id = ?
      ORDER BY campaign_year DESC, pledge_type_name
    `, [targetId]);

    res.json({ success: true, data: rows });
  } catch (err) { next(err); }
};

// ── POST /api/pledges/campaigns/:id/members ───────────────────────────────────
// Subscribe a member to a campaign with their personal pledge details.
//
// WHO CAN CALL THIS:
//   - sadaka:write  → can pledge on behalf of any member in scope
//   - member        → can only pledge for themselves (self-pledge) on
//                     church-wide active campaigns
//
// MEMBER SELF-PLEDGE:
//   - member_id in the body is ignored; the caller's own id is always used.
//   - pledge_number and signed_date are optional (admin can fill them later).
//   - The pledge is created with status = 'pending' so admin can review/approve.
//
exports.addMemberPledge = async (req, res, next) => {
  try {
    const { id: callerId, groupId } = req.user;

    const isMember  = !canManageSadaka(req.user);
    const isManager = canManageSadaka(req.user);

    // isMember is now the complement of isManager, so the old
    //   if (!isManager && !isMember)
    // guard could never fire. The real question is whether the caller holds
    // any sadaka grant at all.
    if (!canViewSadaka(req.user)) {
      return res.status(403).json({ success: false, message: 'Access denied.' });
    }

    const campaignId = parseInt(req.params.id);

    const {
      annual_amount,
      pledge_number,
      signed_date,
      notes,
    } = req.body;

    // For managers, member_id comes from body; for self-pledge it's always the caller.
    let member_id = isMember ? callerId : req.body.member_id;

    if (!isMember && !member_id) {
      return res.status(400).json({ success: false, message: 'member_id is required.' });
    }
    if (!annual_amount || Number(annual_amount) <= 0) {
      return res.status(400).json({ success: false, message: 'annual_amount must be greater than 0.' });
    }

    // Fetch campaign details
    const [campaigns] = await db.execute(
      'SELECT * FROM pledge_campaigns WHERE id = ? AND is_active = 1',
      [campaignId]
    );
    if (!campaigns.length) {
      return res.status(404).json({ success: false, message: 'Campaign not found or inactive.' });
    }
    const campaign = campaigns[0];

    // ── Member self-pledge scope guard ───────────────────────────────────────
    // Members may only pledge to church-wide campaigns.
    if (isMember && campaign.scope !== 'church') {
      return res.status(403).json({
        success: false,
        message: 'Self-pledge is only allowed on church-wide campaigns.',
      });
    }

    // ── group_leader scope guard ─────────────────────────────────────────────
    if (sadakaScope(req.user) === 'group') {
      if (campaign.scope === 'group' && campaign.group_id !== groupId) {
        return res.status(403).json({ success: false, message: 'Access denied.' });
      }
      const inGroup = await memberInGroup(member_id, groupId);
      if (!inGroup) {
        return res.status(403).json({ success: false, message: 'That member is not in your group.' });
      }
    }

    // Prevent duplicate pledge for same member + campaign
    const [dup] = await db.execute(
      'SELECT id FROM member_pledges WHERE campaign_id = ? AND member_id = ?',
      [campaignId, member_id]
    );
    if (dup.length) {
      return res.status(409).json({
        success: false,
        message: 'You already have a pledge in this campaign.',
        existing_pledge_id: dup[0].id,
      });
    }

    // Members' self-pledges start as 'pending'; admin-entered pledges are 'active'.
    const status = isMember ? 'pending' : 'active';

    const [result] = await db.execute(`
      INSERT INTO member_pledges
        (campaign_id, member_id, pledge_type_id, pledge_year,
         pledge_number, annual_amount, signed_date, notes, is_fulfilled, status)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?)
    `, [
      campaignId,
      member_id,
      campaign.pledge_type_id,
      campaign.pledge_year,
      pledge_number || null,
      Number(annual_amount),
      signed_date   || null,
      notes         || null,
      status,
    ]);

    const [rows] = await db.execute(
      'SELECT * FROM v_pledge_summary WHERE pledge_id = ?',
      [result.insertId]
    );

    const message = isMember
      ? 'Pledge submitted and is pending admin review.'
      : 'Member pledge added.';

    res.status(201).json({
      success: true,
      message,
      status,
      data: rows[0] || { id: result.insertId },
    });
  } catch (err) { next(err); }
};

// ── PUT /api/pledges/member-pledges/:pledgeId ─────────────────────────────────
// Update a member's pledge details.
//
// WHO CAN DO WHAT:
//   - member            → can edit annual_amount / notes on their OWN pledge,
//                          but ONLY while status = 'pending' (before approval).
//   - sadaka:write      → amount, pledge card, signed date, notes, is_fulfilled.
//   - sadaka:delete     → the above plus status (approve / reject).
//
// Rev 1 had a middle tier for group_leader. There is none now: every role
// holding sadaka:write also holds sadaka:delete, so the two upper tiers
// coincide today. They are kept distinct because restoring group leaders at
// 'write' (see the header) must not hand them pledge approval.
//
// STATUS TRANSITIONS (admin-only field):
//   pending  → active   (admin approves the member's self-pledge)
//   pending  → rejected (admin rejects it)
//   active   → pending  (admin reopens for editing — rare)
//
exports.updateMemberPledge = async (req, res, next) => {
  try {
    const { id: callerId, groupId } = req.user;

    const isMember  = !canManageSadaka(req.user);
    const isSenior  = canDeleteSadaka(req.user);
    const isManager = canManageSadaka(req.user);

    // isMember is now the complement of isManager, so the old
    //   if (!isManager && !isMember)
    // guard could never fire. The real question is whether the caller holds
    // any sadaka grant at all.
    if (!canViewSadaka(req.user)) {
      return res.status(403).json({ success: false, message: 'Access denied.' });
    }

    const pledgeId = parseInt(req.params.pledgeId);

    const [pledges] = await db.execute(
      `SELECT mp.*, pc.group_id AS campaign_group_id, pc.scope AS campaign_scope
       FROM member_pledges mp
       LEFT JOIN pledge_campaigns pc ON pc.id = mp.campaign_id
       WHERE mp.id = ?`,
      [pledgeId]
    );
    if (!pledges.length) {
      return res.status(404).json({ success: false, message: 'Member pledge not found.' });
    }
    const pledge = pledges[0];

    // ── Member self-edit guard ───────────────────────────────────────────────
    if (isMember) {
      if (pledge.member_id !== callerId) {
        return res.status(403).json({ success: false, message: 'You can only edit your own pledge.' });
      }
      if (pledge.status !== 'pending') {
        return res.status(403).json({
          success: false,
          message: 'Your pledge has already been reviewed and can no longer be edited. Contact an admin.',
        });
      }
    }

    // ── group_leader guard ───────────────────────────────────────────────────
    if (sadakaScope(req.user) === 'group') {
      const inGroup = await memberInGroup(pledge.member_id, groupId);
      if (!inGroup) return res.status(403).json({ success: false, message: 'Access denied.' });
    }

    const { annual_amount, pledge_number, signed_date, is_fulfilled, notes, status } = req.body;

    /**
     * ── BSS-KKKT-2026-025: an edit must not race an import ──────────────────
     *
     * staged_amount holds a figure waiting for Fedha na Mipango to authorise
     * it. Writing annual_amount over a pledge in that state leaves BOTH
     * values on the row, and whoever approves the batch later copies the
     * staged figure over the edit — silently undoing it, possibly weeks on.
     *
     * The Treasurer and the Accountant hold sadaka:write and can reach this
     * endpoint, but only admin:fedha can authorise an import, so without this
     * check one of them could quietly empty the other's queue.
     *
     * Refusing is the honest answer: decide the staged figure first, then
     * edit. The alternative — clearing staged_amount here — discards a
     * financial figure somebody entered, with nothing to show it ever
     * existed.
     */
    // `!= null`, loosely, on purpose: it catches null AND undefined. Strict
    // !== null fires on undefined too, so a row read by a query that does not
    // select staged_amount — or one read before migration 07 adds the column —
    // would refuse EVERY edit with a message about an import that does not
    // exist. Only an actual staged figure should block.
    if (annual_amount !== undefined && pledge.staged_amount != null) {
      return res.status(409).json({
        success: false,
        code: 'STAGED_AWAITING_AUTHORISATION',
        message:
          'Ahadi hii ina kiasi kinachosubiri idhini' +
          (pledge.import_batch ? ` (${pledge.import_batch})` : '') +
          '. Amua kuhusu kiasi hicho kwanza, kisha ubadilishe. ' +
          '/ This pledge has an amount awaiting authorisation' +
          (pledge.import_batch ? ` (${pledge.import_batch})` : '') +
          '. Decide on it first, then edit.',
        staged_amount: Number(pledge.staged_amount),
        import_batch:  pledge.import_batch ?? null,
      });
    }

    // Validate status transition (senior admins only)
    const VALID_STATUSES = ['pending', 'active', 'rejected'];
    if (status !== undefined) {
      if (!isSenior) {
        return res.status(403).json({ success: false, message: 'You do not have permission to approve or reject pledges.' });
      }
      if (!VALID_STATUSES.includes(status)) {
        return res.status(400).json({
          success: false,
          message: `status must be one of: ${VALID_STATUSES.join(', ')}.`,
        });
      }
    }

    const fields = [], params = [];

    // Members can only change amount and notes
    if (annual_amount !== undefined) {
      const amount = Number(annual_amount);

      // ⚠ A manager may set 0; a member may not.
      //
      // Under the enrolment model 0 is a real answer — "stated, and the
      // amount is nothing" — as distinct from a placeholder, which means
      // nobody has spoken. Fedha correcting a mis-keyed pledge down to zero
      // is a legitimate correction, and refusing it would leave them
      // rejecting the whole row instead. A member reaching this path is
      // editing their own unreviewed pledge, where 0 is a mistake.
      const floor = isMember ? 1 : 0;
      if (!Number.isFinite(amount) || amount < floor) {
        return res.status(400).json({
          success: false,
          message: isMember
            ? 'annual_amount must be greater than 0.'
            : 'annual_amount must be a number of 0 or more.',
        });
      }
      fields.push('annual_amount = ?'); params.push(amount);

      /**
       * ── BSS-KKKT-2026-025: state the amount, do not just write it ────────
       *
       * is_placeholder = 1 means NOBODY HAS STATED AN AMOUNT. Writing
       * annual_amount while leaving that flag set produced a row that
       * contradicted itself, and the contradiction had teeth:
       *
       *   1. Fedha corrects a member's pledge to 500,000.
       *   2. is_placeholder stays 1, so the member's profile still shows the
       *      campaign as open with an empty box.
       *   3. The member types 50,000 and saves. putMyCommitments accepts it,
       *      because its guard is `is_placeholder = 1 AND staged_amount IS
       *      NULL` — which is still true.
       *   4. Fedha's figure is gone, and nothing recorded that it was there.
       *
       * An amount entered by the office IS a stated amount, so say so. That
       * closes step 3: the member's field locks and reads "Committed.
       * Contact Fedha na Mipango to change it."
       *
       * rejection_reason is cleared with it — a reason attached to a figure
       * that has since been replaced is just a stale accusation on the row.
       */
      if (!isMember) {
        fields.push('is_placeholder = 0');
        fields.push('rejection_reason = NULL');
      }
    }
    if (notes !== undefined) { fields.push('notes = ?'); params.push(notes || null); }

    // Manager-only fields
    if (!isMember) {
      if (pledge_number !== undefined) { fields.push('pledge_number = ?'); params.push(pledge_number || null); }
      if (signed_date   !== undefined) { fields.push('signed_date = ?');   params.push(signed_date   || null); }
      if (is_fulfilled  !== undefined) { fields.push('is_fulfilled = ?');  params.push(is_fulfilled ? 1 : 0); }
    }

    // Senior-admin-only fields
    if (isSenior && status !== undefined) {
      fields.push('status = ?'); params.push(status);
    }

    if (!fields.length) {
      return res.status(400).json({ success: false, message: 'No updatable fields provided.' });
    }

    params.push(pledgeId);
    await db.execute(`UPDATE member_pledges SET ${fields.join(', ')} WHERE id = ?`, params);

    const [updated] = await db.execute(
      'SELECT * FROM v_pledge_summary WHERE pledge_id = ?', [pledgeId]
    );

    const message = status === 'active'
      ? 'Pledge approved.'
      : status === 'rejected'
        ? 'Pledge rejected.'
        : 'Pledge updated.';

    res.json({ success: true, message, data: updated[0] });
  } catch (err) { next(err); }
};


exports.getPendingPayments = async (req, res, next) => {
  try {
    if (!canManageSadaka(req.user)) {
      return res.status(403).json({ success: false, message: 'Access denied.' });
    }

    const limit      = Math.min(parseInt(req.query.limit, 10) || 50, 200); // safe integer
    const campaignId = req.query.campaign_id;

    let sql = `
      SELECT
        pp.id,
        pp.amount,
        pp.payment_date,
        pp.payment_method,
        pp.receipt_number  AS reference_number,
        pp.notes,
        pp.created_at,
        u.full_name        AS member_name,
        pc.name            AS campaign_name
      FROM pledge_payments pp
      JOIN member_pledges  mp ON mp.id  = pp.pledge_id
      JOIN users           u  ON u.id   = mp.member_id
      LEFT JOIN pledge_campaigns pc ON pc.id = mp.campaign_id
      WHERE pp.status = 'pending_confirmation'
    `;
    const params = [];

    if (campaignId) {
      sql += ' AND mp.campaign_id = ?';
      params.push(parseInt(campaignId, 10));
    }

    // Inline the limit — avoids mysql2 LIMIT binding issues entirely
    sql += ` ORDER BY pp.created_at ASC LIMIT ${limit}`;

    const [rows] = await db.execute(sql, params);
    res.json({ success: true, data: rows });
  } catch (err) { next(err); }
};

// ── DELETE /api/pledges/member-pledges/:pledgeId ──────────────────────────────
// Hard delete — removes the pledge AND all its payments. Requires sadaka:delete.
exports.deleteMemberPledge = async (req, res, next) => {
  try {
    if (!canDeleteSadaka(req.user)) {
      return res.status(403).json({ success: false, message: 'You do not have permission to delete pledges.' });
    }

    const [existing] = await db.execute(
      'SELECT id, member_id FROM member_pledges WHERE id = ?', [req.params.pledgeId]
    );
    if (!existing.length) {
      return res.status(404).json({ success: false, message: 'Member pledge not found.' });
    }

    // Payments cascade-delete via FK, but let's count for the response
    const [[{ count }]] = await db.execute(
      'SELECT COUNT(*) AS count FROM pledge_payments WHERE pledge_id = ?',
      [req.params.pledgeId]
    );

    await db.execute('DELETE FROM member_pledges WHERE id = ?', [req.params.pledgeId]);

    res.json({
      success: true,
      message: 'Member pledge and all related payments deleted.',
      deleted_payments: count,
    });
  } catch (err) { next(err); }
};


// ═══════════════════════════════════════════════════════════════════════════════
// SECTION 3 — PLEDGE PAYMENTS (INSTALLMENTS)
// ═══════════════════════════════════════════════════════════════════════════════

// ── GET /api/pledges/member-pledges/:pledgeId/payments ────────────────────────
exports.getPayments = async (req, res, next) => {
  try {
    const { id: callerId, groupId } = req.user;
    const pledgeId = parseInt(req.params.pledgeId);

    // Read gate first. Row scope is derived from the caller's member grant,
    // and a role with no sadaka grant can still have a member scope of
    // 'group' (elder does) — so scope branching must never run before this.
    if (!canViewSadaka(req.user)) {
      return res.status(403).json({ success: false, message: 'Access denied.' });
    }

    const [pledgeRows] = await db.execute(
      'SELECT * FROM member_pledges WHERE id = ?', [pledgeId]
    );
    if (!pledgeRows.length) {
      return res.status(404).json({ success: false, message: 'Pledge not found.' });
    }
    const pledge = pledgeRows[0];

    // Access: member sees own, managers see all in scope
    if (!canManageSadaka(req.user) && callerId !== pledge.member_id) {
      return res.status(403).json({ success: false, message: 'Access denied.' });
    }
    if (sadakaScope(req.user) === 'group') {
      const inGroup = await memberInGroup(pledge.member_id, groupId);
      if (!inGroup) return res.status(403).json({ success: false, message: 'Access denied.' });
    }

    const [rows] = await db.execute(`
      SELECT
        pp.*,
        u.full_name AS recorded_by_name
      FROM pledge_payments pp
      JOIN users u ON u.id = pp.recorded_by
      WHERE pp.pledge_id = ?
      ORDER BY pp.payment_date DESC, pp.created_at DESC
    `, [pledgeId]);

    res.json({ success: true, data: rows });
  } catch (err) { next(err); }
};

// ── POST /api/pledges/member-pledges/:pledgeId/payments ──────────────────────
// Record a new installment payment.
//
// WHO CAN CALL THIS:
//   - member       → can submit a payment against their OWN pledge (pledge must
//                     be 'active'). Created as status = 'pending_confirmation' so
//                     a manager must confirm it. receipt_number optional.
//   - sadaka:write → record confirmed payments on behalf of anyone in scope.
//                    Created as status = 'confirmed' immediately.
//
// Auto-marks pledge as fulfilled when confirmed total_paid >= annual_amount.
//
exports.addPayment = async (req, res, next) => {
  try {
    const { id: callerId, groupId } = req.user;

    const isMember  = !canManageSadaka(req.user);
    const isManager = canManageSadaka(req.user);

    // isMember is now the complement of isManager, so the old
    //   if (!isManager && !isMember)
    // guard could never fire. The real question is whether the caller holds
    // any sadaka grant at all.
    if (!canViewSadaka(req.user)) {
      return res.status(403).json({ success: false, message: 'Access denied.' });
    }

    const pledgeId = parseInt(req.params.pledgeId);

    const {
      amount,
      payment_date,
      payment_method = 'cash',
      receipt_number,
      notes,
    } = req.body;

    if (!amount || Number(amount) <= 0) {
      return res.status(400).json({ success: false, message: 'amount must be greater than 0.' });
    }
    if (!payment_date) {
      return res.status(400).json({ success: false, message: 'payment_date is required.' });
    }

    const VALID_METHODS = ['cash', 'bank_transfer', 'mobile_money', 'cheque'];
    if (!VALID_METHODS.includes(payment_method)) {
      return res.status(400).json({
        success: false,
        message: `payment_method must be one of: ${VALID_METHODS.join(', ')}.`,
      });
    }

    // Fetch pledge to verify it exists
    const [pledgeRows] = await db.execute(
      'SELECT * FROM member_pledges WHERE id = ?', [pledgeId]
    );
    if (!pledgeRows.length) {
      return res.status(404).json({ success: false, message: 'Member pledge not found.' });
    }
    const pledge = pledgeRows[0];

    // ── Member self-payment guard ────────────────────────────────────────────
    if (isMember) {
      if (pledge.member_id !== callerId) {
        return res.status(403).json({ success: false, message: 'You can only submit payments for your own pledge.' });
      }
      if (pledge.status !== 'active') {
        return res.status(403).json({
          success: false,
          message: 'You can only submit payments on an active (approved) pledge.',
        });
      }
    }

    // ── group_leader scope guard ─────────────────────────────────────────────
    if (sadakaScope(req.user) === 'group') {
      const inGroup = await memberInGroup(pledge.member_id, groupId);
      if (!inGroup) return res.status(403).json({ success: false, message: 'Access denied.' });
    }

    // Members' payments need admin confirmation; managers' payments are confirmed immediately.
    const paymentStatus = isMember ? 'pending_confirmation' : 'confirmed';

    // Insert payment
    const [result] = await db.execute(`
      INSERT INTO pledge_payments
        (pledge_id, amount, payment_date, payment_method, receipt_number, notes, recorded_by, status)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `, [
      pledgeId,
      Number(amount),
      payment_date,
      payment_method,
      receipt_number || null,
      notes          || null,
      callerId,
      paymentStatus,
    ]);

    // Auto-check fulfillment: only count CONFIRMED payments
    const [[{ total_paid }]] = await db.execute(
      `SELECT COALESCE(SUM(amount), 0) AS total_paid
       FROM pledge_payments
       WHERE pledge_id = ? AND status = 'confirmed'`,
      [pledgeId]
    );

    let autoFulfilled = false;
    if (!isMember) {
      autoFulfilled = pledge.annual_amount > 0 && total_paid >= pledge.annual_amount;
      if (autoFulfilled && !pledge.is_fulfilled) {
        await db.execute(
          'UPDATE member_pledges SET is_fulfilled = 1 WHERE id = ?',
          [pledgeId]
        );
      }
    }

    // Return updated pledge summary + the new payment row
    const [summary] = await db.execute(
      'SELECT * FROM v_pledge_summary WHERE pledge_id = ?', [pledgeId]
    );
    const [payment] = await db.execute(
      `SELECT pp.*, u.full_name AS recorded_by_name
       FROM pledge_payments pp JOIN users u ON u.id = pp.recorded_by
       WHERE pp.id = ?`,
      [result.insertId]
    );

    const message = isMember
      ? 'Payment submitted and is pending admin confirmation.'
      : 'Payment recorded.';

    res.status(201).json({
      success:        true,
      message,
      status:         paymentStatus,
      auto_fulfilled: autoFulfilled,
      payment:        payment[0],
      pledge_summary: summary[0],
    });
  } catch (err) { next(err); }
};

// ── PUT /api/pledges/payments/:paymentId ──────────────────────────────────────
// Admin confirms or updates a pending installment submitted by a member.
//
// WHO CAN CALL THIS:
//   - sadaka:write    → can confirm, reject, or correct any payment field,
//                        within the caller's row scope.
//
// STATUS TRANSITIONS:
//   pending_confirmation → confirmed  (admin verifies the payment)
//   pending_confirmation → rejected   (admin rejects — wrong amount, bad method …)
//   confirmed            → confirmed  (admin corrects a confirmed payment's details)
//
exports.updatePayment = async (req, res, next) => {
  try {
    const { id: callerId, groupId } = req.user;
    if (!canManageSadaka(req.user)) {
      return res.status(403).json({ success: false, message: 'Access denied.' });
    }

    const paymentId = parseInt(req.params.paymentId);

    const [existingRows] = await db.execute(
      // pp.* includes `source`, added by migration 004 — the guard below
      // depends on it being selected.
      `SELECT pp.*, mp.member_id, mp.annual_amount, mp.is_fulfilled, mp.status AS pledge_status
       FROM pledge_payments pp
       JOIN member_pledges mp ON mp.id = pp.pledge_id
       WHERE pp.id = ?`,
      [paymentId]
    );
    if (!existingRows.length) {
      return res.status(404).json({ success: false, message: 'Payment not found.' });
    }
    const existing = existingRows[0];

    // ⚠ CLOSES A BYPASS (BSS-KKKT-2026-004).
    //
    // This endpoint requires sadaka:write, which mweka_hazina and mhasibu
    // hold. Elder clearances are approved by admin:fedha ALONE — so without
    // this check the Treasurer or the Accountant could confirm an elder's
    // pending entry here and walk straight around that rule. Clearances are
    // decided only through /api/pledges/clearances/{approve,reject}.
    if (existing.source === 'elder' && !can(req.user, MODULES.UWAKILI, 'delete')) {
      return res.status(403).json({
        success: false,
        code:    'CLEARANCE_NOT_YOURS_TO_DECIDE',
        message: 'Maombi ya wazee yanaidhinishwa na Fedha na Mipango tu. ' +
                 '/ Elder clearances are authorised by Fedha na Mipango only.',
      });
    }

    // group_leader scope guard
    if (sadakaScope(req.user) === 'group') {
      const inGroup = await memberInGroup(existing.member_id, groupId);
      if (!inGroup) return res.status(403).json({ success: false, message: 'Access denied.' });
    }

    const {
      status,
      amount,
      payment_date,
      payment_method,
      receipt_number,
      notes,
    } = req.body;

    const VALID_PAYMENT_STATUSES = ['confirmed', 'rejected'];
    if (status !== undefined && !VALID_PAYMENT_STATUSES.includes(status)) {
      return res.status(400).json({
        success: false,
        message: `status must be one of: ${VALID_PAYMENT_STATUSES.join(', ')}.`,
      });
    }

    const VALID_METHODS = ['cash', 'bank_transfer', 'mobile_money', 'cheque'];
    if (payment_method !== undefined && !VALID_METHODS.includes(payment_method)) {
      return res.status(400).json({
        success: false,
        message: `payment_method must be one of: ${VALID_METHODS.join(', ')}.`,
      });
    }
    if (amount !== undefined && Number(amount) <= 0) {
      return res.status(400).json({ success: false, message: 'amount must be greater than 0.' });
    }

    const fields = [], params = [];
    if (status         !== undefined) { fields.push('status = ?');         params.push(status); }
    if (amount         !== undefined) { fields.push('amount = ?');         params.push(Number(amount)); }
    if (payment_date   !== undefined) { fields.push('payment_date = ?');   params.push(payment_date); }
    if (payment_method !== undefined) { fields.push('payment_method = ?'); params.push(payment_method); }
    if (receipt_number !== undefined) { fields.push('receipt_number = ?'); params.push(receipt_number || null); }
    if (notes          !== undefined) { fields.push('notes = ?');          params.push(notes || null); }
    // Track who confirmed/updated the payment
    fields.push('confirmed_by = ?'); params.push(callerId);

    if (fields.length === 1) { // only confirmed_by was added, nothing real changed
      return res.status(400).json({ success: false, message: 'No updatable fields provided.' });
    }

    params.push(paymentId);
    await db.execute(`UPDATE pledge_payments SET ${fields.join(', ')} WHERE id = ?`, params);

    // Re-check fulfillment after a status change
    let autoFulfilled = false;
    if (status === 'confirmed') {
      const [[{ total_paid }]] = await db.execute(
        `SELECT COALESCE(SUM(amount), 0) AS total_paid
         FROM pledge_payments
         WHERE pledge_id = ? AND status = 'confirmed'`,
        [existing.pledge_id]
      );
      autoFulfilled = existing.annual_amount > 0 && total_paid >= existing.annual_amount;
      if (autoFulfilled && !existing.is_fulfilled) {
        await db.execute(
          'UPDATE member_pledges SET is_fulfilled = 1 WHERE id = ?',
          [existing.pledge_id]
        );
      }
    }

    // If a confirmed payment is now rejected, un-fulfill the pledge if needed
    if (status === 'rejected' && existing.is_fulfilled) {
      const [[{ total_paid }]] = await db.execute(
        `SELECT COALESCE(SUM(amount), 0) AS total_paid
         FROM pledge_payments
         WHERE pledge_id = ? AND status = 'confirmed'`,
        [existing.pledge_id]
      );
      if (total_paid < existing.annual_amount) {
        await db.execute(
          'UPDATE member_pledges SET is_fulfilled = 0 WHERE id = ?',
          [existing.pledge_id]
        );
      }
    }

    const [updatedPayment] = await db.execute(
      `SELECT pp.*, u.full_name AS recorded_by_name,
              cu.full_name AS confirmed_by_name
       FROM pledge_payments pp
       JOIN users u ON u.id = pp.recorded_by
       LEFT JOIN users cu ON cu.id = pp.confirmed_by
       WHERE pp.id = ?`,
      [paymentId]
    );
    const [summary] = await db.execute(
      'SELECT * FROM v_pledge_summary WHERE pledge_id = ?', [existing.pledge_id]
    );

    const message = status === 'confirmed'
      ? 'Payment confirmed.'
      : status === 'rejected'
        ? 'Payment rejected.'
        : 'Payment updated.';

    res.json({
      success:        true,
      message,
      auto_fulfilled: autoFulfilled,
      payment:        updatedPayment[0],
      pledge_summary: summary[0],
    });
  } catch (err) { next(err); }
};

// ── DELETE /api/pledges/payments/:paymentId ───────────────────────────────────
// Remove a payment (e.g. data-entry error). Requires sadaka:delete.
// Automatically un-fulfills the pledge if it was auto-marked.
exports.deletePayment = async (req, res, next) => {
  try {
    if (!canDeleteSadaka(req.user)) {
      return res.status(403).json({ success: false, message: 'You do not have permission to delete payments.' });
    }

    const [existing] = await db.execute(
      'SELECT * FROM pledge_payments WHERE id = ?', [req.params.paymentId]
    );
    if (!existing.length) {
      return res.status(404).json({ success: false, message: 'Payment not found.' });
    }

    // Same reasoning as updatePayment: a role that could not authorise an
    // elder's clearance should not be able to delete the record of it either.
    if (existing[0].source === 'elder' && !can(req.user, MODULES.UWAKILI, 'delete')) {
      return res.status(403).json({
        success: false,
        code:    'CLEARANCE_NOT_YOURS_TO_DECIDE',
        message: 'Maombi ya wazee yanashughulikiwa na Fedha na Mipango tu. ' +
                 '/ Elder clearances are handled by Fedha na Mipango only.',
      });
    }

    const pledgeId = existing[0].pledge_id;

    await db.execute('DELETE FROM pledge_payments WHERE id = ?', [req.params.paymentId]);

    // Re-check fulfillment after deletion.
    //
    // ⚠ Rev 1 summed EVERY payment row here, while addPayment and
    // updatePayment both count only status = 'confirmed'. So a pledge with
    // pending or rejected installments stayed marked fulfilled after a
    // confirmed payment was deleted: the leftover unconfirmed rows made up
    // the difference. The three places that compute this must agree.
    const [[{ total_paid }]] = await db.execute(
      `SELECT COALESCE(SUM(amount), 0) AS total_paid
         FROM pledge_payments
        WHERE pledge_id = ? AND status = 'confirmed'`,
      [pledgeId]
    );
    const [pledgeRows] = await db.execute(
      'SELECT annual_amount, is_fulfilled FROM member_pledges WHERE id = ?', [pledgeId]
    );
    if (pledgeRows.length) {
      const { annual_amount, is_fulfilled } = pledgeRows[0];
      if (is_fulfilled && total_paid < annual_amount) {
        await db.execute(
          'UPDATE member_pledges SET is_fulfilled = 0 WHERE id = ?', [pledgeId]
        );
      }
    }

    res.json({ success: true, message: 'Payment deleted.' });
  } catch (err) { next(err); }
};


// ═══════════════════════════════════════════════════════════════════════════════
// SECTION 4 — REPORTING
// ═══════════════════════════════════════════════════════════════════════════════

// ── GET /api/pledges/report ───────────────────────────────────────────────────
// Summary report: filter by year, campaign, group, or fulfillment status.
// Returns totals + per-member breakdown.
exports.getReport = async (req, res, next) => {
  try {
    const { id: userId, groupId } = req.user;
    if (!canManageSadaka(req.user)) {
      return res.status(403).json({ success: false, message: 'Access denied.' });
    }

    const {
      year,
      campaign_id,
      group_id,
      is_fulfilled,
      scope,
    } = req.query;

    const conditions = [];
    const params     = [];

    if (year)        { conditions.push('campaign_year = ?');       params.push(year); }
    if (campaign_id) { conditions.push('campaign_id = ?');         params.push(campaign_id); }
    if (is_fulfilled !== undefined && is_fulfilled !== '') {
                       conditions.push('is_fulfilled = ?');         params.push(Number(is_fulfilled)); }
    if (scope)       { conditions.push('campaign_scope = ?');      params.push(scope); }

    // group_leader is restricted to their own group's members
    if (sadakaScope(req.user) === 'group') {
      conditions.push(`member_id IN (
        SELECT id FROM users WHERE group_id = ?
      )`);
      params.push(groupId);
    } else if (group_id) {
      conditions.push(`member_id IN (
        SELECT id FROM users WHERE group_id = ?
      )`);
      params.push(group_id);
    }

    const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';

    // Per-member detail
    const [rows] = await db.execute(
      `SELECT * FROM v_pledge_summary
         ${where ? where + ' AND ' : 'WHERE '}${REAL_PLEDGE}
        ORDER BY campaign_year DESC, member_name`,
      params
    );

    // Aggregated totals
    const totals = rows.reduce((acc, r) => {
      acc.count++;
      acc.total_pledged += Number(r.annual_amount || 0);
      acc.total_paid    += Number(r.total_paid    || 0);
      if (Number(r.auto_fulfilled) || Number(r.is_fulfilled)) acc.fulfilled++;
      return acc;
    }, { count: 0, total_pledged: 0, total_paid: 0, fulfilled: 0 });

    totals.balance_due       = totals.total_pledged - totals.total_paid;
    totals.fulfillment_rate  = totals.count
      ? Math.round((totals.fulfilled / totals.count) * 100)
      : 0;

    res.json({
      success: true,
      totals,
      data: rows,
    });
  } catch (err) { next(err); }
};

// ── GET /api/pledges/types ────────────────────────────────────────────────────
// Returns the pledge_types catalogue (Jengo, Uwakili, Mabenchi …)
exports.getPledgeTypes = async (req, res, next) => {
  try {
    const [rows] = await db.execute(
      'SELECT * FROM pledge_types WHERE is_active = 1 ORDER BY sort_order, name_sw'
    );
    res.json({ success: true, data: rows });
  } catch (err) { next(err); }
};