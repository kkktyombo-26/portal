/**
 * controllers/pledgeCommitmentController.js
 * ─────────────────────────────────────────
 * A member commits their own annual amount against the church-wide campaigns
 * that Fedha na Mipango has opened for a year.
 * Ref: BSS-KKKT-2026-019
 *
 * WHO MAKES WHAT
 * ──────────────
 *   Fedha na Mipango / super_admin  create the CAMPAIGNS (pledge_campaigns)
 *   the member                      commits their own AMOUNT against each
 *
 * So this file never creates a campaign and never names a member: the member
 * is always req.user.id. There is no member_id in the request body, which is
 * the simplest possible guarantee that nobody commits on anyone else's behalf.
 *
 * ⚠ AND THAT IS WHY NEITHER HANDLER CHECKS A PERMISSION (BSS-KKKT-2026-052)
 * ─────────────────────────────────────────────────────────────────────────
 * Both used to open with:
 *
 *     if (!can(req.user, MODULES.SADAKA, 'read')) return denied(res);
 *
 * sadaka is the offerings module, and eight of the thirteen keys hold none of
 * it — Katibu, Katibu Msaidizi, Milki, Tehama, auditor, Mzee wa Kanisa,
 * Kiongozi wa Jumuiya, parish worker. All of them are parishioners too, and
 * all of them were refused their own ahadi. Widening sadaka instead would
 * have opened everyone else's offerings to an elder, which the parish spec
 * forbids outright.
 *
 * A caller reading and writing their own row needs no grant beyond being the
 * caller, which authenticate already established. The route keeps
 * blockReadOnly on the PUT.
 *
 * ⚠ So do NOT add a member_id parameter to either handler. The moment one
 *   exists, this file is reading somebody else's pledge with no permission
 *   check in front of it.
 *
 * ⚠ WHY THIS IS NOT addMemberPledge
 * ─────────────────────────────────
 * pledgeController.addMemberPledge already has a self-pledge branch, and it
 * cannot fire for any member this form is for. Its duplicate check is:
 *
 *     SELECT id FROM member_pledges WHERE campaign_id = ? AND member_id = ?
 *     → 409 'You already have a pledge in this campaign.'
 *
 * Every numbered member already holds a PLACEHOLDER row for every church-wide
 * campaign — that is what enrolment does, and migration 08 wrote 2952 of them.
 * So that check finds a row, returns 409, and tells the member they already
 * pledged when they have stated nothing at all. The placeholder has to be
 * FILLED, not inserted beside, exactly as the importer fills it.
 *
 * It also sets status = 'pending' for a member's own row. Under the current
 * model status carries the SUBSCRIPTION and must stay 'active' — it is what
 * lets an elder record a payment — while whether an amount has been stated is
 * carried by is_placeholder. Setting status = 'pending' would drop the member
 * out of the elder's clearance screen. See services/pledgeEnrolment.js.
 *
 * COMMIT ONCE, THEN IT STANDS
 * ───────────────────────────
 * A member may state an amount while none is stated. Once stated, the field
 * locks and a change goes through Fedha na Mipango.
 *
 * That is not ceremony. Clearance asks whether a member has paid what they
 * promised, so an editable promise is a self-clearance tool:
 *
 *     pledge 500,000 → pay 100,000 → not cleared
 *     → edit the pledge down to 100,000 → cleared
 *
 * Locking after the first statement closes that without putting an approval
 * queue in front of the ordinary case, which is a member committing for the
 * coming year and nothing more. A genuine correction is rare and Fedha can
 * already make it from the pledges screen.
 *
 * A staged figure also locks the field. If an import or an elder has put a
 * number up for authorisation, the member must not be able to quietly write
 * over it while it waits.
 *
 * ZERO IS AN ANSWER
 * ─────────────────
 * annual_amount 0 with is_placeholder 0 means "I commit nothing this year" —
 * a stated figure that happens to be zero. It is not the same as a
 * placeholder, which means nobody has spoken yet. Both exist on purpose.
 */

const db = require('../config/db');


// A commitment is filed under the campaign's own year, never a year from the
// request body. The window only bounds which year the screen may ASK for.
const MIN_YEAR = 2000;
const MAX_YEAR = 2100;

// One member cannot have more church-wide campaigns than this in a year; a
// larger body is a mistake or an attack, not a parish.
const MAX_COMMITMENTS = 50;

/** Only a live member of this parish holds a subscription — same rule as enrolment. */
const LIVE = "is_active = 1 AND member_status = 'hai'";

function intIn(value, min, max) {
  const n = Number.parseInt(value, 10);
  if (!Number.isFinite(n) || n < min || n > max) return null;
  return n;
}

/**
 * Money as a non-negative integer of shillings.
 *
 * Returns null for anything unreadable. Accepts "150000", "150,000" and
 * 150000; refuses "", "abc", negatives and fractions of a shilling. The
 * thousands separators are stripped because the field is formatted as the
 * member types.
 */
function parseAmount(value) {
  if (value === null || value === undefined) return null;
  const s = String(value).trim().replace(/[,\s]/g, '');
  if (s === '' || !/^\d+$/.test(s)) return null;
  const n = Number(s);
  if (!Number.isSafeInteger(n) || n < 0) return null;
  return n;
}

/**
 * How a refused state is REPORTED.
 *
 * ⚠ These must never collide with 'committed', which means "written just
 * now". The first cut pushed the state straight into `outcome`, so a row
 * refused because an amount was already stated came back as
 * outcome: 'committed' — indistinguishable from a successful write. The
 * caller's own success filter is `outcome !== 'committed'`, so a refusal
 * counted as a save: the member was shown a tick, the blocked list was empty,
 * and the figure they typed was silently discarded. Keep these distinct.
 */
const REFUSAL_OUTCOME = {
  committed: 'already_committed',
  awaiting:  'awaiting_authorisation',
};

/**
 * What the member may do with this row, from the row itself.
 *
 * 'open'      nothing stated — the member may commit
 * 'committed' an amount is stated — locked, Fedha changes it
 * 'awaiting'  a staged figure is with Fedha — locked until decided
 */
function stateOf(row) {
  if (!row || row.pledge_id === null) return 'open';
  if (row.staged_amount !== null && row.staged_amount !== undefined) return 'awaiting';
  return Number(row.is_placeholder) === 1 ? 'open' : 'committed';
}

// ═══════════════════════════════════════════════════════════════════════════
// GET /api/pledges/my-commitments?year=2027
//
// The church-wide campaigns open for that year, with this member's own state
// against each. Driven from pledge_campaigns with a LEFT JOIN onto the
// member's rows, NOT from member_pledges — so a campaign still appears when
// the member was never enrolled in it. Enrolment swallows its own errors by
// design, and member 440 is the proof that the gap happens; a form built on
// member_pledges would silently offer such a member nothing to fill in.
// ═══════════════════════════════════════════════════════════════════════════
exports.getMyCommitments = async (req, res, next) => {
  try {
    const year = intIn(req.query.year, MIN_YEAR, MAX_YEAR);
    if (year === null) {
      return res.status(400).json({
        success: false,
        message: `year must be a number between ${MIN_YEAR} and ${MAX_YEAR}.`,
      });
    }

    const [[me]] = await db.execute(
      `SELECT ahadi_number, is_active, member_status FROM users WHERE id = ?`,
      [req.user.id]
    );
    if (!me) return res.status(404).json({ success: false, message: 'Member not found.' });

    const [rows] = await db.execute(
      `SELECT pc.id            AS campaign_id,
              pc.name          AS campaign_name,
              pc.description,
              pc.pledge_year,
              pc.target_amount,
              pc.start_date,
              pc.end_date,
              mp.id            AS pledge_id,
              mp.is_placeholder,
              mp.annual_amount,
              mp.staged_amount,
              mp.status,
              mp.signed_date,
              mp.rejection_reason
         FROM pledge_campaigns pc
         LEFT JOIN member_pledges mp
                ON mp.campaign_id = pc.id
               AND mp.member_id   = ?
        WHERE pc.is_active   = 1
          AND pc.scope       = 'church'
          AND pc.pledge_year = ?
        ORDER BY pc.name ASC`,
      [req.user.id, year]
    );

    // A pledge number is what enrolment keys on, so it is also the condition
    // for committing. Without it the member would get rows that enrolment
    // itself would never create, and listMissing() would disagree with the
    // table forever. The form says to fill in Namba ya Ahadi first — which is
    // on the same screen, two fields up.
    const hasNumber = Boolean(me.ahadi_number);
    const isLive    = Number(me.is_active) === 1 && me.member_status === 'hai';

    const data = rows.map((r) => {
      const state = stateOf(r);
      return {
        campaign_id:   r.campaign_id,
        campaign_name: r.campaign_name,
        description:   r.description,
        pledge_year:   r.pledge_year,
        target_amount: r.target_amount === null ? null : Number(r.target_amount),
        start_date:    r.start_date,
        end_date:      r.end_date,
        state,
        // The figure to show: what was committed, or what is waiting.
        amount: state === 'committed' ? Number(r.annual_amount)
              : state === 'awaiting'  ? Number(r.staged_amount)
              : null,
        signed_date:      r.signed_date,
        rejection_reason: r.rejection_reason,
        // Why the field is not editable, or null when it is. One place
        // decides this, so the screen cannot invent a fourth reason.
        locked: state !== 'open' ? state
              : !hasNumber       ? 'no_number'
              : !isLive          ? 'not_live'
              : null,
      };
    });

    return res.json({
      success: true,
      data: {
        year,
        can_commit: hasNumber && isLive,
        has_ahadi_number: hasNumber,
        campaigns: data,
      },
    });
  } catch (err) { return next(err); }
};

// ═══════════════════════════════════════════════════════════════════════════
// PUT /api/pledges/my-commitments
//
//   { "year": 2027, "commitments": [ { "campaign_id": 7, "annual_amount": 150000 } ] }
//
// Commits the caller's own amounts. Reports per campaign and NEVER fails the
// whole save because one entry was locked: the member may be filling in three
// campaigns, and losing two good figures to one locked one is the mistake the
// essentials block already made once, where a single stray character threw
// away marital status, jumuiya and both sacrament answers with no clue which
// field was at fault.
// ═══════════════════════════════════════════════════════════════════════════
exports.putMyCommitments = async (req, res, next) => {
  try {
    const year = intIn(req.body?.year, MIN_YEAR, MAX_YEAR);
    if (year === null) {
      return res.status(400).json({
        success: false,
        message: `year must be a number between ${MIN_YEAR} and ${MAX_YEAR}.`,
      });
    }

    const list = Array.isArray(req.body?.commitments) ? req.body.commitments : null;
    if (!list || list.length === 0) {
      return res.status(400).json({ success: false, message: 'commitments must be a non-empty array.' });
    }
    if (list.length > MAX_COMMITMENTS) {
      return res.status(400).json({
        success: false,
        message: `No more than ${MAX_COMMITMENTS} commitments in one request.`,
      });
    }

    const [[me]] = await db.execute(
      `SELECT ahadi_number, is_active, member_status FROM users WHERE id = ?`,
      [req.user.id]
    );
    if (!me) return res.status(404).json({ success: false, message: 'Member not found.' });

    if (!me.ahadi_number) {
      return res.status(409).json({
        success: false,
        code: 'NO_AHADI_NUMBER',
        message:
          'Weka Namba yako ya Ahadi kwanza, kisha uhifadhi, ndipo uweze kuweka ahadi ya mwaka. ' +
          '/ Record your pledge number and save it first, then you can commit an annual amount.',
      });
    }
    if (!(Number(me.is_active) === 1 && me.member_status === 'hai')) {
      return res.status(409).json({
        success: false,
        code: 'NOT_LIVE_MEMBER',
        message: 'Only an active member of this parish can commit a pledge.',
      });
    }

    // ── The campaigns the member is actually allowed to commit to ────────────
    // Read from the database rather than trusted from the body: scope,
    // is_active and the YEAR are all verified here, and pledge_year is taken
    // from the campaign so a row can never be filed under a year the client
    // chose.
    const [campaigns] = await db.execute(
      `SELECT id, name, pledge_type_id, pledge_year
         FROM pledge_campaigns
        WHERE is_active   = 1
          AND scope       = 'church'
          AND pledge_year = ?`,
      [year]
    );
    const allowed = new Map(campaigns.map((c) => [Number(c.id), c]));

    // Current state, one query rather than one per entry.
    const [existing] = await db.execute(
      `SELECT mp.id AS pledge_id, mp.campaign_id, mp.is_placeholder, mp.staged_amount
         FROM member_pledges mp
         JOIN pledge_campaigns pc ON pc.id = mp.campaign_id
        WHERE mp.member_id   = ?
          AND pc.pledge_year = ?
          AND pc.scope       = 'church'`,
      [req.user.id, year]
    );
    const rowFor = new Map(existing.map((r) => [Number(r.campaign_id), r]));

    const results  = [];
    const seen     = new Set();
    let committed  = 0;

    for (const entry of list) {
      const campaignId = Number.parseInt(entry?.campaign_id, 10);
      const campaign   = Number.isFinite(campaignId) ? allowed.get(campaignId) : undefined;

      if (!campaign) {
        results.push({ campaign_id: entry?.campaign_id ?? null, outcome: 'unknown_campaign' });
        continue;
      }
      // A repeated campaign in one body is a client bug; taking the first and
      // saying so beats letting the last one win silently.
      if (seen.has(campaignId)) {
        results.push({ campaign_id: campaignId, campaign_name: campaign.name, outcome: 'duplicate_in_request' });
        continue;
      }
      seen.add(campaignId);

      const amount = parseAmount(entry?.annual_amount);
      if (amount === null) {
        results.push({
          campaign_id: campaignId, campaign_name: campaign.name, outcome: 'invalid_amount',
        });
        continue;
      }

      const row   = rowFor.get(campaignId);
      const state = stateOf(row ? { ...row, pledge_id: row.pledge_id } : null);

      if (state !== 'open') {
        results.push({
          campaign_id: campaignId,
          campaign_name: campaign.name,
          outcome: REFUSAL_OUTCOME[state] ?? state,
        });
        continue;
      }

      try {
        if (row) {
          // Guarded in the WHERE, not only by the check above: between the
          // read and this write Fedha may have stated a figure or an import
          // may have staged one. affectedRows = 0 then means someone got
          // there first, and the member is told rather than overwriting it.
          const [upd] = await db.execute(
            `UPDATE member_pledges
                SET annual_amount    = ?,
                    is_placeholder   = 0,
                    status           = 'active',
                    signed_date      = CURDATE(),
                    rejection_reason = NULL
              WHERE id             = ?
                AND member_id      = ?
                AND is_placeholder = 1
                AND staged_amount IS NULL`,
            [amount, row.pledge_id, req.user.id]
          );
          if (!upd.affectedRows) {
            results.push({ campaign_id: campaignId, campaign_name: campaign.name, outcome: 'changed_meanwhile' });
            continue;
          }
          results.push({
            campaign_id: campaignId, campaign_name: campaign.name,
            outcome: 'committed', annual_amount: amount, pledge_id: row.pledge_id,
          });
          committed += 1;
        } else {
          // No row at all: the member was never enrolled in this campaign.
          // Enrolment never throws into a request, so this is a normal state
          // rather than an error — the commitment creates the row.
          //
          // status 'active' and is_placeholder 0: the subscription is live and
          // the amount is stated. pledge_year comes from the campaign.
          const [ins] = await db.execute(
            `INSERT INTO member_pledges
               (campaign_id, member_id, pledge_type_id, pledge_year,
                annual_amount, signed_date, is_fulfilled, status,
                is_placeholder, created_by)
             VALUES (?, ?, ?, ?, ?, CURDATE(), 0, 'active', 0, ?)`,
            [campaignId, req.user.id, campaign.pledge_type_id,
             campaign.pledge_year, amount, req.user.id]
          );
          results.push({
            campaign_id: campaignId, campaign_name: campaign.name,
            outcome: 'committed', annual_amount: amount, pledge_id: ins.insertId,
          });
          committed += 1;
        }
      } catch (err) {
        // 1062 on uq_member_pledges_member_campaign: a row appeared between
        // the read and the insert. Not an error worth a 500 — the member is
        // told the figure is now with the office.
        if (err.errno === 1062) {
          results.push({ campaign_id: campaignId, campaign_name: campaign.name, outcome: 'changed_meanwhile' });
          continue;
        }
        throw err;
      }
    }

    const blocked = results.filter((r) => r.outcome !== 'committed');

    return res.json({
      success: true,
      data: { year, committed, results },
      message: blocked.length === 0
        ? 'Ahadi zako zimehifadhiwa. / Your commitments were saved.'
        : `${committed} saved, ${blocked.length} not saved.`,
    });
  } catch (err) { return next(err); }
};