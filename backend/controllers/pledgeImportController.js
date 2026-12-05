/**
 * controllers/pledgeImportController.js
 * ─────────────────────────────────────
 * Bulk import of a year's pledges from the parish spreadsheet.
 * Ref: BSS-KKKT-2026-008
 *
 * THE SHEET
 * ─────────
 * One row per member, one column per campaign running that year:
 *
 *     NAMBA YA AHADI │ JENGO   │ UWAKILI │ MFUKO WA ELIMU │ MAENDELEO
 *     421            │ 120000  │  60000  │                │  24000
 *     422            │  80000  │         │         50000  │
 *
 * A blank cell means the member did not pledge to that campaign, and no row is
 * created for it. Zero is treated the same as blank — the spreadsheet uses both
 * for "nothing here", and a zero-shilling pledge is not a thing the parish has.
 *
 * The campaign columns are not hard-coded. GET /imports/template returns the
 * active campaigns for a year and the client builds the header from that, so
 * adding a campaign next year needs no change here.
 *
 * TWO GATES, AND WHY THEY DIFFER
 * ──────────────────────────────
 *   staging      sadaka:write    — Fedha, Treasurer, Accountant, Mchungaji
 *   authorising  uwakili:delete  — admin:fedha and super_admin ALONE
 *
 * ⚠ Authorising deliberately uses the CLEARANCE gate, not the sadaka one.
 *   The parish's instruction for elder clearances was "only admin:fedha should
 *   approve", and an import of a whole year's pledges is a larger act than one
 *   clearance. Treasurer and Accountant can prepare an import and can see it;
 *   they cannot make it count. To widen that, change canAuthorise below to
 *   MODULES.SADAKA — one line, and a decision for Fedha na Mipango.
 *
 * NOTHING IMPORTED IS EVER LIVE
 * ─────────────────────────────
 * Every row is written status='pending'. 'pending' is a literal in the INSERT,
 * not a parameter: no body field and no caller can make this endpoint write
 * 'active'. Until authorised, a staged pledge counts toward no total and is
 * invisible to the elders' clearance lookup, which requires mp.status='active'.
 *
 * THE SMS IS A THIRD, SEPARATE STEP
 * ─────────────────────────────────
 * Telling 982 members what they owe is not something to bundle into an approve
 * button. It costs money per message and cannot be undone, so notifying is its
 * own endpoint, it reports before it sends, and it refuses to send without
 * confirm:true. See notifyBatch.
 */

const crypto = require('crypto');
const db = require('../config/db');
const { MODULES, can } = require('../config/permissions');
const ahadi = require('../config/ahadiNumber');
const { sendSMS } = require('../services/smsService');

const MAX_ROWS = 2000;

/** Prepare an import. Writes only pending rows. */
const canStage = (user) => can(user, MODULES.SADAKA, 'write');

/** Make an import count. Fedha na Mipango alone — see the header. */
const canAuthorise = (user) => can(user, MODULES.UWAKILI, 'delete');

const denied = (res, message = 'Access denied.') =>
  res.status(403).json({ success: false, message });

const newBatchId = () =>
  `imp_${new Date().toISOString().slice(0, 10).replace(/-/g, '')}_${crypto.randomBytes(4).toString('hex')}`;

const money = (n) =>
  new Intl.NumberFormat('en-TZ', { maximumFractionDigits: 0 }).format(Number(n || 0));

// ═══════════════════════════════════════════════════════════════════════════
// GET /api/pledges/imports/template?year=2026
// The columns the spreadsheet should carry this year.
// ═══════════════════════════════════════════════════════════════════════════
exports.getTemplate = async (req, res, next) => {
  try {
    if (!canStage(req.user)) return denied(res);

    const year = parseInt(req.query.year, 10) || new Date().getFullYear();

    const [campaigns] = await db.execute(
      `SELECT pc.id, pc.name, pc.pledge_year, pc.scope, pt.name_sw AS pledge_type
         FROM pledge_campaigns pc
         LEFT JOIN pledge_types pt ON pt.id = pc.pledge_type_id
        WHERE pc.is_active = 1 AND pc.pledge_year = ?
        ORDER BY pc.name ASC`,
      [year]
    );

    res.json({
      success: true,
      year,
      // The client builds the header row from this: ahadi number first, then
      // one column per campaign, in this order.
      columns: [
        { key: 'ahadi_number', label: 'NAMBA YA AHADI', required: true },
        ...campaigns.map(c => ({
          key: `campaign_${c.id}`,
          campaign_id: c.id,
          label: c.name.toUpperCase(),
          scope: c.scope,
        })),
      ],
      campaigns,
      ...(campaigns.length === 0
        ? { warning: `No active campaigns for ${year}. Create them before importing — every pledge belongs to one.` }
        : {}),
    });
  } catch (err) { next(err); }
};

// ═══════════════════════════════════════════════════════════════════════════
// POST /api/pledges/imports
// Body: { pledge_year, rows: [{ ahadi_number, amounts: { "<campaign_id>": n } }] }
// ═══════════════════════════════════════════════════════════════════════════
exports.stageImport = async (req, res, next) => {
  try {
    if (!canStage(req.user)) return denied(res);

    const year = parseInt(req.body.pledge_year, 10);
    const rows = req.body.rows;

    if (!year) {
      return res.status(400).json({ success: false, message: 'pledge_year is required.' });
    }
    if (!Array.isArray(rows) || rows.length === 0) {
      return res.status(400).json({ success: false, message: 'rows must be a non-empty array.' });
    }
    if (rows.length > MAX_ROWS) {
      return res.status(400).json({
        success: false,
        message: `This sheet carries ${rows.length} rows; the limit is ${MAX_ROWS}. Split it.`,
      });
    }

    // ── The campaigns this sheet may write to ──────────────────────────────
    const [campaignRows] = await db.execute(
      `SELECT id, name, pledge_type_id, pledge_year
         FROM pledge_campaigns WHERE is_active = 1 AND pledge_year = ?`,
      [year]
    );
    if (!campaignRows.length) {
      return res.status(400).json({
        success: false,
        message: `No active campaigns for ${year}. Create them before importing.`,
      });
    }
    const campaigns = new Map(campaignRows.map(c => [String(c.id), c]));

    // ── Resolve every pledge number in one go ──────────────────────────────
    const wanted = new Set();
    rows.forEach(r => { const c = ahadi.canonical(r.ahadi_number); if (c) wanted.add(c); });

    const members = new Map();
    const numbers = [...wanted];
    const CHUNK = 500;
    for (let i = 0; i < numbers.length; i += CHUNK) {
      const slice = numbers.slice(i, i + CHUNK);
      const [found] = await db.execute(
        `SELECT id, ahadi_number, full_name, phone, is_active, member_status
           FROM users WHERE ahadi_number IN (${slice.map(() => '?').join(',')})`,
        slice
      );
      found.forEach(u => members.set(String(u.ahadi_number), u));
    }

    // ── What they already hold this year, per campaign ─────────────────────
    const memberIds = [...members.values()].map(m => m.id);
    const held = new Set();                        // `${member_id}:${campaign_id}`
    for (let i = 0; i < memberIds.length; i += CHUNK) {
      const slice = memberIds.slice(i, i + CHUNK);
      if (!slice.length) break;
      const [dups] = await db.execute(
        `SELECT member_id, campaign_id FROM member_pledges
          WHERE member_id IN (${slice.map(() => '?').join(',')})
            AND campaign_id IN (${campaignRows.map(() => '?').join(',')})`,
        [...slice, ...campaignRows.map(c => c.id)]
      );
      dups.forEach(d => held.add(`${d.member_id}:${d.campaign_id}`));
    }

    // ── Walk the sheet, cell by cell ───────────────────────────────────────
    const batch = newBatchId();
    const results = [];
    const toInsert = [];
    const seen = new Map();

    for (let i = 0; i < rows.length; i++) {
      const rowNo = i + 1;
      const r = rows[i];
      const raw = String(r.ahadi_number ?? '').trim();
      const canon = ahadi.canonical(raw);
      const amounts = r.amounts && typeof r.amounts === 'object' ? r.amounts : {};

      const reject = (reason, extra = {}) =>
        results.push({ row: rowNo, status: 'skipped', ahadi_number: raw || null, reason, ...extra });

      if (!canon) { reject(raw === '' ? 'No pledge number in this row.' : `"${raw}" is not a plain number.`); continue; }
      if (seen.has(canon)) { reject(`Pledge number ${canon} already appears on row ${seen.get(canon)}.`); continue; }
      seen.set(canon, rowNo);

      const member = members.get(canon);
      if (!member) { reject(`No member holds pledge number ${canon}.`); continue; }
      if (!member.is_active || member.member_status !== 'hai') {
        reject(`${member.full_name} is not an active member.`, { member: member.full_name });
        continue;
      }

      // Each campaign column on this row.
      const cells = [];
      let rowSkips = [];

      for (const [key, value] of Object.entries(amounts)) {
        // Blank, null and zero all mean "did not pledge to this one". Not an
        // error, not a row — the sheet leaves them empty on purpose.
        if (value === '' || value === null || value === undefined) continue;
        const amount = Number(value);
        if (!Number.isFinite(amount) || amount === 0) continue;

        const campaign = campaigns.get(String(key));
        if (!campaign) {
          rowSkips.push(`column ${key} is not an active ${year} campaign`);
          continue;
        }
        if (amount < 0) {
          rowSkips.push(`${campaign.name}: amount cannot be negative`);
          continue;
        }
        if (held.has(`${member.id}:${campaign.id}`)) {
          rowSkips.push(`${campaign.name}: already has a pledge`);
          continue;
        }
        cells.push({ campaign, amount });
      }

      if (!cells.length) {
        reject(rowSkips.length ? rowSkips.join('; ') : 'Every campaign column on this row is blank.',
               { member: member.full_name });
        continue;
      }

      cells.forEach(c => toInsert.push({ rowNo, member, campaign: c.campaign, amount: c.amount }));
      results.push({
        row: rowNo, status: 'staged', ahadi_number: canon, member: member.full_name,
        pledges: cells.map(c => ({ campaign: c.campaign.name, amount: c.amount })),
        total: cells.reduce((s, c) => s + c.amount, 0),
        ...(rowSkips.length ? { partial: rowSkips.join('; ') } : {}),
      });
    }

    // ── Write them, as pending ─────────────────────────────────────────────
    let written = 0;
    const WCHUNK = 200;
    for (let i = 0; i < toInsert.length; i += WCHUNK) {
      const slice = toInsert.slice(i, i + WCHUNK);
      const values = [];
      const params = [];
      for (const t of slice) {
        values.push('(?, ?, ?, ?, ?, 0, ?, ?, ?)');
        params.push(
          t.campaign.id, t.member.id, t.campaign.pledge_type_id, t.campaign.pledge_year,
          t.amount,
          // ⚠ A literal. Not a variable, not a parameter, not reachable from
          // the request body. An import cannot write itself live.
          'pending',
          batch, req.user.id,
        );
      }
      try {
        await db.execute(
          `INSERT INTO member_pledges
             (campaign_id, member_id, pledge_type_id, pledge_year, annual_amount,
              is_fulfilled, status, import_batch, created_by)
           VALUES ${values.join(', ')}`,
          params
        );
        written += slice.length;
      } catch (chunkErr) {
        console.error(`[pledge-import] chunk at row ${slice[0].rowNo} failed:`, chunkErr.message);
        const bad = new Set(slice.map(t => t.rowNo));
        results.forEach(r => {
          if (bad.has(r.row) && r.status === 'staged') {
            r.status = 'error';
            r.reason = 'Could not save this row.';
          }
        });
      }
    }

    const staged = results.filter(r => r.status === 'staged');
    const total  = staged.reduce((s, r) => s + Number(r.total || 0), 0);

    res.status(staged.length ? 201 : 400).json({
      success: staged.length > 0,
      batch,
      pledge_year: year,
      message: staged.length
        ? `${written} pledges across ${staged.length} members staged for authorisation. None of them counts yet.`
        : 'Nothing could be staged from this sheet.',
      summary: {
        rows: rows.length,
        members_staged: staged.length,
        pledges_written: written,
        skipped: results.filter(r => r.status === 'skipped').length,
        errored: results.filter(r => r.status === 'error').length,
        total_amount: total,
      },
      results,
    });
  } catch (err) { next(err); }
};

// ═══════════════════════════════════════════════════════════════════════════
// GET /api/pledges/imports            the batches
// GET /api/pledges/imports/:batch     one batch, grouped by member
// ═══════════════════════════════════════════════════════════════════════════
exports.listBatches = async (req, res, next) => {
  try {
    if (!canStage(req.user)) return denied(res);
    const [rows] = await db.execute(`
      SELECT mp.import_batch AS batch, MIN(mp.created_at) AS imported_at,
             mp.pledge_year, u.full_name AS imported_by, mp.created_by,
             COUNT(*) AS pledges, COUNT(DISTINCT mp.member_id) AS members,
             SUM(mp.status = 'pending')  AS pending,
             SUM(mp.status = 'active')   AS active,
             SUM(mp.status = 'rejected') AS rejected,
             SUM(CASE WHEN mp.status = 'pending' THEN mp.annual_amount ELSE 0 END) AS pending_amount
        FROM member_pledges mp
        LEFT JOIN users u ON u.id = mp.created_by
       WHERE mp.import_batch IS NOT NULL
       GROUP BY mp.import_batch, mp.pledge_year, u.full_name, mp.created_by
       ORDER BY MIN(mp.created_at) DESC
       LIMIT 100
    `);
    res.json({ success: true, data: rows });
  } catch (err) { next(err); }
};

exports.getBatch = async (req, res, next) => {
  try {
    if (!canStage(req.user)) return denied(res);

    const status = req.query.status;
    const VALID = ['pending', 'active', 'rejected'];
    if (status && !VALID.includes(status)) {
      return res.status(400).json({ success: false, message: `status must be one of: ${VALID.join(', ')}` });
    }

    const conditions = ['mp.import_batch = ?'];
    const params = [req.params.batch];
    if (status) { conditions.push('mp.status = ?'); params.push(status); }

    const [rows] = await db.execute(`
      SELECT mp.id, mp.status, mp.annual_amount, mp.pledge_year, mp.rejection_reason,
             u.id AS member_id, u.full_name AS member_name, u.ahadi_number,
             u.jumuiya, u.phone,
             pc.id AS campaign_id, pc.name AS campaign_name,
             app.full_name AS approved_by_name, mp.approved_at
        FROM member_pledges mp
        JOIN users u ON u.id = mp.member_id
        LEFT JOIN pledge_campaigns pc ON pc.id = mp.campaign_id
        LEFT JOIN users app ON app.id = mp.approved_by
       WHERE ${conditions.join(' AND ')}
       ORDER BY u.full_name ASC, pc.name ASC
       LIMIT 5000
    `, params);

    if (!rows.length) {
      return res.status(404).json({ success: false, message: 'No such import batch.' });
    }

    // One entry per member, their campaigns nested — the shape the review
    // screen reads, and the shape the SMS will take.
    const byMember = new Map();
    for (const r of rows) {
      if (!byMember.has(r.member_id)) {
        byMember.set(r.member_id, {
          member_id: r.member_id, member_name: r.member_name,
          ahadi_number: r.ahadi_number, jumuiya: r.jumuiya,
          has_phone: !!r.phone, pledges: [], total: 0,
        });
      }
      const m = byMember.get(r.member_id);
      m.pledges.push({
        pledge_id: r.id, campaign_id: r.campaign_id, campaign: r.campaign_name,
        amount: Number(r.annual_amount), status: r.status,
        rejection_reason: r.rejection_reason,
      });
      m.total += Number(r.annual_amount);
    }

    const pending = rows.filter(r => r.status === 'pending');
    res.json({
      success: true,
      summary: {
        pledges: rows.length,
        members: byMember.size,
        pending: pending.length,
        pending_amount: pending.reduce((s, r) => s + Number(r.annual_amount || 0), 0),
        without_phone: [...byMember.values()].filter(m => !m.has_phone).length,
      },
      data: [...byMember.values()],
    });
  } catch (err) { next(err); }
};

// ═══════════════════════════════════════════════════════════════════════════
// PATCH /api/pledges/imports/:batch/approve  |  /reject
// ═══════════════════════════════════════════════════════════════════════════
async function decide(req, res, next, decision) {
  try {
    if (!canAuthorise(req.user)) {
      return denied(res, 'Authorising an import is restricted to Fedha na Mipango.');
    }

    const ids = Array.isArray(req.body.pledge_ids)
      ? [...new Set(req.body.pledge_ids.map(n => parseInt(n, 10)).filter(Boolean))]
      : null;
    if (ids && ids.length === 0) {
      return res.status(400).json({ success: false, message: 'pledge_ids was empty. Omit it to decide the whole batch.' });
    }

    const conditions = ['import_batch = ?', "status = 'pending'"];
    const params = [req.params.batch];
    if (ids) { conditions.push(`id IN (${ids.map(() => '?').join(',')})`); params.push(...ids); }

    const [eligible] = await db.execute(
      `SELECT id, member_id, annual_amount, created_by
         FROM member_pledges WHERE ${conditions.join(' AND ')}`,
      params
    );
    if (!eligible.length) {
      return res.status(409).json({
        success: false, code: 'NOTHING_PENDING',
        message: 'Nothing in this batch is still awaiting a decision.',
      });
    }

    const eligibleIds = eligible.map(r => r.id);
    const now = new Date().toISOString().slice(0, 19).replace('T', ' ');
    const ph = eligibleIds.map(() => '?').join(',');

    if (decision === 'active') {
      await db.execute(
        `UPDATE member_pledges SET status = 'active', approved_by = ?, approved_at = ?,
                rejection_reason = NULL WHERE id IN (${ph})`,
        [req.user.id, now, ...eligibleIds]
      );
    } else {
      await db.execute(
        `UPDATE member_pledges SET status = 'rejected', approved_by = ?, approved_at = ?,
                rejection_reason = ? WHERE id IN (${ph})`,
        [req.user.id, now, req.body.reason ? String(req.body.reason).slice(0, 255) : null, ...eligibleIds]
      );
    }

    const selfApproved = eligible.some(r => r.created_by === req.user.id);
    res.json({
      success: true,
      message: decision === 'active'
        ? `${eligibleIds.length} pledges authorised across ${new Set(eligible.map(r => r.member_id)).size} members.`
        : `${eligibleIds.length} pledges rejected.`,
      summary: {
        decided: eligibleIds.length,
        members: new Set(eligible.map(r => r.member_id)).size,
        total_amount: eligible.reduce((s, r) => s + Number(r.annual_amount || 0), 0),
      },
      self_approved: selfApproved,
      // Notifying is a separate, deliberate call — see notifyBatch.
      ...(decision === 'active'
        ? { next_step: 'No SMS has been sent. POST /imports/' + req.params.batch + '/notify to preview, then again with confirm:true to send.' }
        : {}),
    });
  } catch (err) { next(err); }
}

exports.approveBatch = (req, res, next) => decide(req, res, next, 'active');
exports.rejectBatch  = (req, res, next) => decide(req, res, next, 'rejected');

// ═══════════════════════════════════════════════════════════════════════════
// POST /api/pledges/imports/:batch/notify
// Body: { confirm?: true }
//
// ⚠ DRY RUN UNLESS confirm IS TRUE.
//
// This sends one SMS per member, in Swahili, listing the pledges that were
// authorised and their total. For this parish that is up to 982 messages: it
// costs money per message, it cannot be recalled, and a mistake reaches every
// member at once. So the default is a report of who WOULD be messaged and
// what it would cost, and nothing is sent until the same call is repeated
// with confirm:true.
//
// Only authorised (active) pledges in the batch are included. A member whose
// rows were rejected is not messaged, and a member with no phone number is
// listed as unreachable rather than silently dropped.
// ═══════════════════════════════════════════════════════════════════════════
exports.notifyBatch = async (req, res, next) => {
  try {
    if (!canAuthorise(req.user)) {
      return denied(res, 'Sending pledge notifications is restricted to Fedha na Mipango.');
    }

    const batch = req.params.batch;
    const confirm = req.body.confirm === true;

    // ── Who the batch authorised, and which year it covers ────────────────
    const [touched] = await db.execute(
      `SELECT DISTINCT member_id, pledge_year
         FROM member_pledges
        WHERE import_batch = ? AND status = 'active'`,
      [batch]
    );

    if (!touched.length) {
      return res.status(409).json({
        success: false, code: 'NOTHING_AUTHORISED',
        message: 'Nothing in this batch has been authorised, so there is nothing to tell anyone.',
      });
    }

    const year = touched[0].pledge_year;
    const ids  = [...new Set(touched.map(t => t.member_id))];

    // ── Their WHOLE year, not just this batch ─────────────────────────────
    //
    // The message tells a member what they pledged, what they have paid and
    // what is left. For a pledge imported five minutes ago, paid is zero and
    // the balance is the whole amount — true, but useless on its own. What a
    // member wants to read is their standing for the year: every active
    // pledge they hold, including ones entered by hand or imported earlier,
    // and the payments already recorded against them.
    //
    // Payments count only when CONFIRMED, exactly as v_pledge_summary and
    // the clearance workflow count them. A clearance an elder has submitted
    // but Fedha has not yet authorised must not appear here as money paid.
    const rows = [];
    const CH = 400;
    for (let i = 0; i < ids.length; i += CH) {
      const slice = ids.slice(i, i + CH);
      const [part] = await db.execute(`
        SELECT mp.id, mp.annual_amount, mp.pledge_year,
               u.id AS member_id, u.full_name, u.phone, u.ahadi_number,
               pc.name AS campaign_name,
               COALESCE((SELECT SUM(pp.amount) FROM pledge_payments pp
                          WHERE pp.pledge_id = mp.id AND pp.status = 'confirmed'), 0)
                 AS paid
          FROM member_pledges mp
          JOIN users u ON u.id = mp.member_id
          LEFT JOIN pledge_campaigns pc ON pc.id = mp.campaign_id
         WHERE mp.member_id IN (${slice.map(() => '?').join(',')})
           AND mp.pledge_year = ?
           AND mp.status = 'active'
         ORDER BY u.full_name ASC, pc.name ASC
      `, [...slice, year]);
      rows.push(...part);
    }

    // Group into one message per member.
    const byMember = new Map();
    for (const r of rows) {
      if (!byMember.has(r.member_id)) {
        byMember.set(r.member_id, {
          member_id: r.member_id, name: r.full_name, phone: r.phone,
          ahadi_number: r.ahadi_number, year: r.pledge_year,
          lines: [], total: 0, paid: 0, balance: 0,
        });
      }
      const m = byMember.get(r.member_id);
      const pledged = Number(r.annual_amount);
      const paid    = Number(r.paid);
      m.lines.push({
        campaign: r.campaign_name || 'Ahadi',
        pledged, paid,
        balance: Math.max(pledged - paid, 0),
      });
      m.total += pledged;
      m.paid  += paid;
    }
    byMember.forEach(m => { m.balance = Math.max(m.total - m.paid, 0); });

    const all = [...byMember.values()];
    const reachable = all.filter(m => m.phone);
    const unreachable = all.filter(m => !m.phone);

    // Per campaign: pledged, paid, what is left. A pledge that is fully paid
    // reads "Imekamilika" rather than "Baki 0" — it is the one line in the
    // message anyone wants to see, and a zero does not say it.
    //
    // Kept compact on purpose. NextSMS bills per 160 characters, and this goes
    // to every member of the parish at once: a word saved is a segment saved
    // across a thousand messages. The dry run reports the real count.
    const compose = (m) =>
      `Habari ${String(m.name).split(' ')[0]},\n` +
      `Ahadi zako ${m.year} (namba ${m.ahadi_number}):\n` +
      m.lines.map(l =>
        l.balance === 0
          ? `${l.campaign}: ${money(l.pledged)}/= IMEKAMILIKA`
          : `${l.campaign}: ahadi ${money(l.pledged)}/=, umelipa ${money(l.paid)}/=, baki ${money(l.balance)}/=`
      ).join('\n') +
      (m.lines.length > 1
        ? `\nJUMLA: ahadi ${money(m.total)}/=, umelipa ${money(m.paid)}/=, baki ${money(m.balance)}/=`
        : '') +
      `\nKKKT DMP Yombo. Asante kwa moyo wako.`;

    // ── Dry run ─────────────────────────────────────────────────────────────
    if (!confirm) {
      const sample = reachable.slice(0, 3).map(m => ({
        to: m.phone, name: m.name, characters: compose(m).length, text: compose(m),
      }));
      return res.json({
        success: true,
        dry_run: true,
        message: `Nothing sent. ${reachable.length} members would receive an SMS. Repeat with confirm:true to send.`,
        summary: {
          members: all.length,
          would_send: reachable.length,
          no_phone: unreachable.length,
          // NextSMS bills per 160-character segment; a three-campaign message
          // runs to two. Worth seeing before committing to a thousand.
          estimated_segments: reachable.reduce((s, m) => s + Math.ceil(compose(m).length / 160), 0),
          // The longest message decides whether anyone gets a truncated or
          // three-segment SMS. A member on four campaigns is the worst case,
          // and the average hides them.
          longest_message: reachable.reduce((n, m) => Math.max(n, compose(m).length), 0),
          fully_paid: all.filter(m => m.balance === 0).length,
          still_owing: all.filter(m => m.balance > 0).length,
        },
        unreachable: unreachable.map(m => ({ name: m.name, ahadi_number: m.ahadi_number })),
        sample,
      });
    }

    // ── Send ────────────────────────────────────────────────────────────────
    const sent = [];
    const failed = [];
    for (const m of reachable) {
      try {
        await sendSMS(m.phone, compose(m));
        sent.push({ member_id: m.member_id, name: m.name, to: m.phone });
      } catch (smsErr) {
        // One bad number must not stop the other 981.
        console.error(`[pledge-import] SMS to ${m.phone} failed:`, smsErr.message);
        failed.push({ member_id: m.member_id, name: m.name, to: m.phone, reason: smsErr.message });
      }
    }

    res.json({
      success: true,
      message: `${sent.length} messages sent${failed.length ? `, ${failed.length} failed` : ''}.`,
      summary: { sent: sent.length, failed: failed.length, no_phone: unreachable.length },
      failed,
      unreachable: unreachable.map(m => ({ name: m.name, ahadi_number: m.ahadi_number })),
    });
  } catch (err) { next(err); }
};