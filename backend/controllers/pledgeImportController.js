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
 * BSS-KKKT-2026-010 CHANGED HOW THIS HOLDS A STAGED AMOUNT.
 *
 * Every numbered member is now auto-enrolled in every church-wide campaign
 * as a PLACEHOLDER: a live row, status 'active', annual_amount 0,
 * is_placeholder 1, meaning "belongs to this campaign, no amount stated".
 *
 * So the importer almost never inserts. It fills the row that is already
 * there, and it does so by writing into staged_amount and leaving
 * annual_amount at 0:
 *
 *     staging     staged_amount = 120000, annual_amount = 0, placeholder
 *     authorised  annual_amount = 120000, staged_amount = NULL, stated
 *     rejected    staged_amount = NULL, still a placeholder, still subscribed
 *
 * A separate column rather than a status flip, for two reasons. The row stays
 * 'active' throughout, so the elders keep seeing the member's subscription
 * while Fedha decides — a flip to 'pending' would have made every member in
 * the batch vanish from the clearance lookup for days. And rejecting now
 * returns the row to a plain placeholder instead of leaving it at status
 * 'rejected', which the duplicate check used to trip over: a rejected sheet
 * could never be re-imported. 07 patched that by excluding rejected rows;
 * this removes the cause.
 *
 * Nothing counts until authorisation either way: annual_amount is 0 while a
 * figure is staged, and every total in the system reads annual_amount.
 *
 * The legacy insert path below is kept for a campaign nobody is enrolled in —
 * a group- or member-scoped one. It still writes status='pending' as a literal,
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

/**
 * BSS-KKKT-2026-009. The sheet carries THREE figures per campaign, not one:
 * what was pledged, what has been paid this year, and what is left.
 *
 * Only the first two are stored. `pledged` becomes the member_pledges row and
 * `paid` becomes one opening pledge_payments row beside it, so that paid stays
 * derived from the payments ledger — the same ledger the elder clearance flow
 * writes into and v_pledge_summary reads. `balance` is never stored: it is
 * checked against pledged minus paid and then thrown away, because a balance
 * column that disagrees with its own two figures is an arithmetic error in the
 * register, and the import is the last moment anyone will look at it.
 */
const ROLES = ['pledged', 'paid', 'balance'];

/**
 * How an imported opening balance records its payment method.
 *
 * MUST be a member of pledge_payments.payment_method, which is
 * ENUM('cash','bank_transfer','mobile_money','cheque','other') once
 * BSS-KKKT-2026-013 has run. It was written as 'other' before that value
 * existed, and MySQL answered "Data truncated for column 'payment_method'"
 * on the first real import.
 *
 * 'other' and not 'cash' on purpose. An opening balance is the total a
 * member handed over during the year by whatever means — some cash, some
 * M-Pesa, some at the bank. Calling all of it cash would make every future
 * report of how the parish is paid read as notes-only, and the only place
 * that knew better would be a free-text note nobody aggregates.
 */
const IMPORT_PAYMENT_METHOD = 'other';

// Words that name each column in the parish's own sheets, Swahili first. The
// upload screen maps headers with this same list, which is why it is exported:
// two copies of it would drift and the operator would be left mapping by hand.
const ROLE_WORDS = {
  pledged: ['ahadi', 'pledged', 'pledge', 'kiasi', 'amount', 'aliyoahidi', 'jumla ya ahadi'],
  paid:    ['umelipa', 'amelipa', 'paid', 'malipo', 'kalipa', 'alipa', 'iliyolipwa', 'lipwa'],
  balance: ['baki', 'bakaa', 'balance', 'deni', 'remainder', 'remaining', 'salio', 'iliyobaki'],
};

const SHILLING_NOISE = /[\s,'`\u00a0]|\/=|tsh\.?|tzs/gi;

/**
 * A money cell as the parish types it: "50,000", "50000/=", "Tsh 50,000",
 * a blank, a dash, or a number XLSX already parsed.
 *
 * Returns null for "no figure here" and NaN for "there is something in this
 * cell and it is not a number". The two are different: a blank paid column
 * means nothing has been paid, while 'n/a' typed into it means the sheet
 * needs a human.
 */
function parseMoney(value) {
  if (value === null || value === undefined) return null;
  if (typeof value === 'number') return Number.isFinite(value) ? value : NaN;

  const raw = String(value).trim();
  if (raw === '' || raw === '-' || raw === '\u2013' || raw === '\u2014') return null;

  const cleaned = raw.replace(SHILLING_NOISE, '');
  if (cleaned === '') return null;
  if (!/^-?\d+(\.\d+)?$/.test(cleaned)) return NaN;

  const n = Number(cleaned);
  return Number.isFinite(n) ? n : NaN;
}

/**
 * Accepts either shape for a campaign's cell:
 *   42000                              one figure  — pledged, nothing paid
 *   { pledged, paid, balance }          the sheet as it really arrives
 *
 * The bare number is kept because the first version of this importer sent it,
 * and a saved sheet or a half-finished staging run should not become
 * unreadable on deploy.
 */
function readCell(value) {
  if (value === null || value === undefined) return null;
  if (typeof value === 'object') {
    return {
      pledged: parseMoney(value.pledged),
      paid:    parseMoney(value.paid),
      balance: parseMoney(value.balance),
    };
  }
  return { pledged: parseMoney(value), paid: null, balance: null };
}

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

    // Three columns per campaign (BSS-KKKT-2026-009), in the order the
    // parish writes them. The flat list builds a one-row header; `header`
    // below builds the two-row header their own sheets use, with the campaign
    // name spanning its three columns.
    const ROLE_LABELS = { pledged: 'AHADI', paid: 'UMELIPA', balance: 'BAKI' };

    const columns = [
      { key: 'ahadi_number', label: 'NAMBA YA AHADI', required: true, role: 'ahadi' },
      ...campaigns.flatMap(c => ROLES.map(role => ({
        key: `c${c.id}_${role}`,
        campaign_id: c.id,
        campaign: c.name,
        role,
        label: `${c.name.toUpperCase()} \u2014 ${ROLE_LABELS[role]}`,
        scope: c.scope,
        // The balance column is read and checked, never stored. Saying so
        // here keeps the template honest about what the import will do with
        // it, rather than implying a figure that goes into the database.
        ...(role === 'balance' ? { stored: false, note: 'Checked against ahadi minus umelipa, then discarded.' } : {}),
      }))),
    ];

    res.json({
      success: true,
      year,
      columns,
      // Two-row header: campaign names on top, each over its three columns.
      header: {
        rows: [
          ['NAMBA YA AHADI', ...campaigns.flatMap(c => [c.name.toUpperCase(), '', ''])],
          ['', ...campaigns.flatMap(() => [ROLE_LABELS.pledged, ROLE_LABELS.paid, ROLE_LABELS.balance])],
        ],
        // Cells to merge on the top row: [row, startCol, endCol], zero-based.
        merges: campaigns.map((c, i) => [0, 1 + i * 3, 3 + i * 3]),
      },
      roles: ROLES,
      // Shared with the upload screen so header matching uses one vocabulary.
      role_words: ROLE_WORDS,
      campaigns,
      ...(campaigns.length === 0
        ? { warning: `No active campaigns for ${year}. Create them before importing — every pledge belongs to one.` }
        : {}),
    });
  } catch (err) { next(err); }
};

// ═══════════════════════════════════════════════════════════════════════════
// POST /api/pledges/imports
// Body: { pledge_year, rows: [{ ahadi_number, amounts: {
//           "<campaign_id>": { pledged, paid, balance } } }] }
//
// A bare number in place of the object still reads as pledged-only.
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
    // `${member_id}:${campaign_id}` → why that pair cannot be staged. A Map
    // rather than a Set so the row can say WHICH of the two reasons it is;
    // "already has a pledge" and "already waiting for Fedha" send the
    // operator to different places.
    const held = new Map();
    for (let i = 0; i < memberIds.length; i += CHUNK) {
      const slice = memberIds.slice(i, i + CHUNK);
      if (!slice.length) break;
      // BSS-KKKT-2026-010. What blocks a row is no longer "a row exists" —
      // after auto-enrolment a row ALWAYS exists, and reading that as an
      // existing pledge would have refused every line of the parish sheet.
      //
      // Two things block, and they are different:
      //   is_placeholder = 0        a human has stated an amount. Overwriting
      //                             it from a spreadsheet would destroy what
      //                             somebody entered by hand.
      //   staged_amount IS NOT NULL another batch is already awaiting a
      //                             decision on this pair. Two sheets racing
      //                             would leave the second silently winning.
      //
      // status <> 'rejected' stays for rows written by the pre-010 importer,
      // which really did park a dead row at 'rejected'.
      const [dups] = await db.execute(
        `SELECT member_id, campaign_id, annual_amount, is_placeholder,
                staged_amount, import_batch
           FROM member_pledges
          WHERE member_id IN (${slice.map(() => '?').join(',')})
            AND campaign_id IN (${campaignRows.map(() => '?').join(',')})
            AND status <> 'rejected'
            AND (is_placeholder = 0 OR staged_amount IS NOT NULL)`,
        [...slice, ...campaignRows.map(c => c.id)]
      );
      dups.forEach(d => held.set(`${d.member_id}:${d.campaign_id}`,
        d.is_placeholder === 0 || d.is_placeholder === false
          ? `already has a pledge of ${money(d.annual_amount)}/= entered by hand`
          : `already staged in batch ${d.import_batch} and awaiting authorisation`));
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

      // Each campaign on this row, now three figures wide.
      const cells = [];
      const rowSkips = [];
      const rowFlags = [];

      for (const [key, value] of Object.entries(amounts)) {
        const cell = readCell(value);
        if (!cell) continue;

        const { pledged, paid, balance } = cell;

        // A cell with something unreadable in it stops that campaign rather
        // than being rounded to zero. "n/a", "?" or a stray letter in a money
        // column means the register needs a person, not a default.
        const unreadable = ROLES.filter(rName => Number.isNaN(cell[rName]));
        if (unreadable.length) {
          const campaignName = campaigns.get(String(key))?.name ?? `column ${key}`;
          rowSkips.push(`${campaignName}: ${unreadable.join(' and ')} is not a number`);
          continue;
        }

        // Nothing pledged, nothing paid: the member is not on this campaign.
        // Blank is how the sheet says so, and zero is how a clerk says the
        // same thing, so neither is an error and neither becomes a row.
        if (!pledged && !paid) continue;

        const campaign = campaigns.get(String(key));
        if (!campaign) {
          rowSkips.push(`column ${key} is not an active ${year} campaign`);
          continue;
        }
        if ((pledged ?? 0) < 0 || (paid ?? 0) < 0) {
          rowSkips.push(`${campaign.name}: a negative figure`);
          continue;
        }
        if (held.has(`${member.id}:${campaign.id}`)) {
          rowSkips.push(`${campaign.name}: ${held.get(`${member.id}:${campaign.id}`)}`);
          continue;
        }

        // Paid with nothing pledged. The money is real and the pledge figure
        // is missing, which the register has to answer for before the member
        // is told a balance. Not imported.
        if (!pledged && paid) {
          rowSkips.push(`${campaign.name}: ${money(paid)}/= paid against no pledge figure`);
          continue;
        }

        const paidAmount = paid ?? 0;
        const computed   = pledged - paidAmount;
        const flags      = [];

        // The sheet's own balance column, checked and then dropped. A
        // mismatch is left to a person: it means one of the three figures in
        // the register is wrong, and guessing which would put a number the
        // parish never wrote into an SMS.
        if (balance !== null && balance !== computed) {
          flags.push({
            kind: 'balance_mismatch',
            campaign: campaign.name,
            detail: `sheet says baki ${money(balance)}/=, ` +
                    `but ${money(pledged)}/= \u2212 ${money(paidAmount)}/= = ${money(computed)}/=`,
          });
        }
        if (paidAmount > pledged) {
          flags.push({
            kind: 'overpaid',
            campaign: campaign.name,
            detail: `paid ${money(paidAmount)}/= against a pledge of ${money(pledged)}/=`,
          });
        }

        flags.forEach(f => rowFlags.push(f));
        cells.push({ campaign, pledged, paid: paidAmount, balance: computed, flags });
      }

      if (!cells.length) {
        reject(rowSkips.length ? rowSkips.join('; ') : 'Every campaign column on this row is blank.',
               { member: member.full_name });
        continue;
      }

      cells.forEach(c => toInsert.push({
        rowNo, member, campaign: c.campaign, amount: c.pledged, paid: c.paid,
        // Stored on the row, not just returned: whoever authorises this batch
        // opens a fresh screen, possibly tomorrow, and must see the same
        // warning the operator saw.
        flag: c.flags.length ? c.flags.map(f => f.detail).join('; ').slice(0, 255) : null,
      }));

      results.push({
        row: rowNo, status: 'staged', ahadi_number: canon, member: member.full_name,
        pledges: cells.map(c => ({
          campaign: c.campaign.name,
          campaign_id: c.campaign.id,
          pledged: c.pledged,
          paid: c.paid,
          balance: c.balance,
        })),
        total:         cells.reduce((sum, c) => sum + c.pledged, 0),
        total_paid:    cells.reduce((sum, c) => sum + c.paid, 0),
        total_balance: cells.reduce((sum, c) => sum + c.balance, 0),
        ...(rowFlags.length ? { flags: rowFlags } : {}),
        ...(rowSkips.length ? { partial: rowSkips.join('; ') } : {}),
      });
    }

    // ── Write them, as pending ─────────────────────────────────────────────
    //
    // An UPSERT since BSS-KKKT-2026-010, because the row is almost always
    // already there: every numbered member was enrolled in every church-wide
    // campaign as a placeholder, so there is nothing to insert and everything
    // to fill.
    //
    // The sheet's figure goes into staged_amount. annual_amount stays 0 and
    // status stays 'active' — that is what keeps the member visible to the
    // elders' clearance lookup while Fedha decides, and what keeps the figure
    // out of every total in the system, since they all read annual_amount.
    //
    // The INSERT half only fires for a campaign nobody is enrolled in: a
    // group- or member-scoped one. It writes a placeholder carrying a staged
    // figure, the same shape as the row it would otherwise have found.
    let written = 0;
    let paidWritten = 0;
    const WCHUNK = 200;
    for (let i = 0; i < toInsert.length; i += WCHUNK) {
      const slice = toInsert.slice(i, i + WCHUNK);
      const values = [];
      const params = [];
      for (const t of slice) {
        values.push('(?, ?, ?, ?, 0, 0, ?, 1, ?, ?, ?, ?)');
        params.push(
          t.campaign.id, t.member.id, t.campaign.pledge_type_id, t.campaign.pledge_year,
          // ⚠ annual_amount is the literal 0 in the row above — not t.amount,
          // and nothing from the request body. The sheet's figure goes to
          // staged_amount. An import cannot write money live.
          'active',
          t.amount,
          batch, req.user.id, t.flag,
        );
      }
      try {
        await db.execute(
          `INSERT INTO member_pledges
             (campaign_id, member_id, pledge_type_id, pledge_year, annual_amount,
              is_fulfilled, status, is_placeholder, staged_amount,
              import_batch, created_by, import_flag)
           VALUES ${values.join(', ')}
           ON DUPLICATE KEY UPDATE
             staged_amount    = VALUES(staged_amount),
             import_batch     = VALUES(import_batch),
             created_by       = VALUES(created_by),
             import_flag      = VALUES(import_flag),
             approved_by      = NULL,
             approved_at      = NULL,
             rejection_reason = NULL`,
          params
        );
        written += slice.length;

        // ── The opening payments (BSS-KKKT-2026-009) ──────────────────
        // The pledge ids are read back rather than counted forward from
        // result.insertId. A multi-row INSERT only returns the first id, and
        // MySQL 8 defaults innodb_autoinc_lock_mode=2, under which a
        // concurrent insert may interleave and the ids are NOT consecutive.
        // Attaching a member's money to whatever row happened to land next
        // would be unrecoverable, so one SELECT per chunk buys certainty.
        const paying = slice.filter(t => t.paid > 0);
        if (paying.length) {
          const [back] = await db.execute(
            `SELECT id, member_id, campaign_id FROM member_pledges
              WHERE import_batch = ?
                AND member_id IN (${[...new Set(slice.map(t => t.member.id))].map(() => '?').join(',')})`,
            [batch, ...new Set(slice.map(t => t.member.id))]
          );
          const pledgeId = new Map(back.map(b => [`${b.member_id}:${b.campaign_id}`, b.id]));

          const pValues = [];
          const pParams = [];
          const orphaned = [];

          for (const t of paying) {
            const id = pledgeId.get(`${t.member.id}:${t.campaign.id}`);
            if (!id) { orphaned.push(t); continue; }
            pValues.push("(?, ?, CURDATE(), ?, ?, ?, 'pending_confirmation', 'import', ?)");
            pParams.push(
              id, t.paid, IMPORT_PAYMENT_METHOD,
              `Opening balance ${year} \u2014 imported from the parish register`,
              req.user.id, batch,
            );
          }

          if (pValues.length) {
            try {
              await db.execute(
                `INSERT INTO pledge_payments
                   (pledge_id, amount, payment_date, payment_method,
                    notes, recorded_by, status, source, import_batch)
                 VALUES ${pValues.join(', ')}`,
                pParams
              );
              paidWritten += pValues.length;
            } catch (payErr) {
              // The staged figures of this chunk are already written. Leaving
              // them would be the worst outcome available: Fedha could
              // authorise them tomorrow with no paid figures attached, and
              // every one of those members would get an SMS saying they owe
              // the whole year.
              //
              // So the staged figure is withdrawn. Note what this does NOT
              // do: it does not delete the row and it does not touch status,
              // because since BSS-KKKT-2026-010 that row is the member's
              // SUBSCRIPTION to a church-wide campaign. Deleting it to undo
              // a failed import would quietly unenrol them. The figure is
              // what this import put there, so the figure is all it takes
              // back, and the row is a plain placeholder again — ready to be
              // re-imported once the sheet is fixed.
              console.error('[pledge-import] opening payments failed, withdrawing the staged figures:', payErr.message);

              // The WHOLE batch, not just the rows that had a payment.
              //
              // The first version scoped this to `paying`, and left behind
              // every staged figure on a campaign the member had pledged to
              // but not yet paid. Those rows then reported as errors while
              // still carrying a figure — and a figure still staged blocks
              // the re-import, so the operator fixes the sheet, tries again,
              // and is told the member already has a pledge waiting.
              //
              // The batch is lost either way; it is returned as an error
              // below. So nothing of it should survive.
              try {
                await db.execute(
                  `UPDATE member_pledges
                      SET staged_amount = NULL, import_batch = NULL,
                          import_flag = NULL
                    WHERE import_batch = ? AND staged_amount IS NOT NULL`,
                  [batch]
                );
              } catch (undoErr) {
                console.error('[pledge-import] withdrawal itself failed:', undoErr.message);
              }
              written = 0;
              results.forEach(rr => {
                if (rr.status === 'staged') {
                  rr.status = 'error';
                  rr.reason = 'The amount already paid could not be saved, so the whole batch ' +
                              'was withdrawn rather than left half-written. Every member is ' +
                              'still subscribed. Fix the sheet and import again.';
                }
              });
            }
          }

          // A pledge that went in without the money beside it would quietly
          // tell the member they owe the whole amount. Say so on the row.
          if (orphaned.length) {
            const bad = new Set(orphaned.map(t => t.rowNo));
            results.forEach(r => {
              if (bad.has(r.row) && r.status === 'staged') {
                r.status = 'error';
                r.reason = 'The pledge saved but the amount already paid did not. ' +
                           'Reject this batch and import it again.';
              }
            });
          }
        }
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

    const staged   = results.filter(r => r.status === 'staged');
    const total    = staged.reduce((sum, r) => sum + Number(r.total || 0), 0);
    const paidSum  = staged.reduce((sum, r) => sum + Number(r.total_paid || 0), 0);
    const flagged  = staged.filter(r => Array.isArray(r.flags) && r.flags.length);

    res.status(staged.length ? 201 : 400).json({
      success: staged.length > 0,
      batch,
      pledge_year: year,
      message: staged.length
        ? `${written} pledges across ${staged.length} members staged for authorisation. ` +
          `None of them counts yet.`
        : 'Nothing could be staged from this sheet.',
      summary: {
        rows: rows.length,
        members_staged: staged.length,
        pledges_written: written,
        payments_written: paidWritten,
        skipped: results.filter(r => r.status === 'skipped').length,
        errored: results.filter(r => r.status === 'error').length,
        flagged: flagged.length,
        total_amount: total,
        total_paid: paidSum,
        total_balance: total - paidSum,
      },
      // Every row whose three figures disagree, gathered in one place so the
      // register can be corrected in one sitting rather than found one at a
      // time during authorisation.
      ...(flagged.length ? {
        flagged: flagged.map(r => ({
          row: r.row, ahadi_number: r.ahadi_number, member: r.member, flags: r.flags,
        })),
      } : {}),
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
             -- Awaiting a decision = carrying a staged figure (010). The
             -- status = 'pending' half catches batches staged by the earlier
             -- importer that nobody has decided yet.
             SUM(mp.staged_amount IS NOT NULL OR mp.status = 'pending') AS pending,
             -- Authorised = a figure that was stated and approved. The
             -- placeholders in this batch are 'active' too, and counting them
             -- would report a batch as fully authorised before Fedha saw it.
             SUM(mp.status = 'active' AND mp.staged_amount IS NULL
                 AND mp.is_placeholder = 0) AS active,
             SUM(mp.staged_amount IS NULL
                 AND (mp.status = 'rejected'
                      OR (mp.is_placeholder = 1 AND mp.rejection_reason IS NOT NULL))) AS rejected,
             SUM(CASE WHEN mp.staged_amount IS NOT NULL THEN mp.staged_amount
                      WHEN mp.status = 'pending'          THEN mp.annual_amount
                      ELSE 0 END) AS pending_amount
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
    // 'pending' is no longer a status on these rows — it is the presence of a
    // staged figure. Kept as a filter NAME because that is what the review
    // screen asks for and what the word means to the person using it.
    const VALID = ['pending', 'active', 'rejected'];
    if (status && !VALID.includes(status)) {
      return res.status(400).json({ success: false, message: `status must be one of: ${VALID.join(', ')}` });
    }

    const conditions = ['mp.import_batch = ?'];
    const params = [req.params.batch];
    // Translated, because the caller's word no longer maps to the column.
    // 'pending' means a staged figure; 'active' means a figure that was
    // authorised, which excludes the placeholders that are also 'active';
    // 'rejected' means a withdrawn figure, which on a placeholder shows as
    // 'active' with a reason rather than as status 'rejected'.
    if (status === 'pending') {
      conditions.push("(mp.staged_amount IS NOT NULL OR mp.status = 'pending')");
    } else if (status === 'active') {
      conditions.push("mp.status = 'active' AND mp.staged_amount IS NULL AND mp.is_placeholder = 0");
    } else if (status === 'rejected') {
      conditions.push("mp.staged_amount IS NULL AND (mp.status = 'rejected' OR (mp.is_placeholder = 1 AND mp.rejection_reason IS NOT NULL))");
    }

    // The opening payment is summed in a subquery rather than joined, because
    // a pledge may carry more than one payment once elders start clearing
    // against it, and a join would multiply the pledge row by each of them.
    //
    // Two sums, deliberately: `opening` is this batch's imported figure and is
    // what the review screen is deciding on, while `paid_confirmed` is what
    // the member has actually been credited with from any source. Before
    // authorisation the first is non-zero and the second is zero, and showing
    // only one of them would make the screen look either wrong or finished.
    const [rows] = await db.execute(`
      SELECT mp.id, mp.pledge_year, mp.rejection_reason, mp.import_flag,
             mp.is_placeholder, mp.staged_amount,
             -- What this row is FOR the purposes of this screen. A staged
             -- figure is awaiting a decision whatever the row's status says,
             -- because the row stays 'active' as the member's subscription.
             CASE WHEN mp.staged_amount IS NOT NULL THEN 'pending'
                  WHEN mp.is_placeholder = 1 AND mp.rejection_reason IS NOT NULL THEN 'rejected'
                  ELSE mp.status END AS status,
             -- The figure under discussion: staged while it waits, real once
             -- authorised.
             COALESCE(mp.staged_amount, mp.annual_amount) AS annual_amount,
             u.id AS member_id, u.full_name AS member_name, u.ahadi_number,
             u.jumuiya, u.phone,
             pc.id AS campaign_id, pc.name AS campaign_name,
             app.full_name AS approved_by_name, mp.approved_at,
             (SELECT COALESCE(SUM(pp.amount), 0) FROM pledge_payments pp
               WHERE pp.pledge_id = mp.id AND pp.source = 'import'
                 AND pp.import_batch = mp.import_batch
                 AND pp.status <> 'rejected') AS opening_paid,
             (SELECT COALESCE(SUM(pp.amount), 0) FROM pledge_payments pp
               WHERE pp.pledge_id = mp.id AND pp.status = 'confirmed') AS paid_confirmed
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
          has_phone: !!r.phone, pledges: [], total: 0, total_paid: 0,
        });
      }
      const m = byMember.get(r.member_id);
      const pledged = Number(r.annual_amount);
      const opening = Number(r.opening_paid || 0);

      m.pledges.push({
        pledge_id: r.id, campaign_id: r.campaign_id, campaign: r.campaign_name,
        amount: pledged, status: r.status,
        // What came in on the sheet beside the pledge, and what it leaves
        // owing. Balance is computed here and nowhere stored.
        paid: opening,
        balance: pledged - opening,
        paid_confirmed: Number(r.paid_confirmed || 0),
        flag: r.import_flag || null,
        // The member is subscribed but no figure has been authorised yet.
        // The review screen must not print this as "pledged 0" — see 010.
        is_placeholder: !!r.is_placeholder,
        staged: r.staged_amount !== null && r.staged_amount !== undefined,
        rejection_reason: r.rejection_reason,
      });
      m.total      += pledged;
      m.total_paid += opening;
    }

    for (const m of byMember.values()) {
      m.total_balance = m.total - m.total_paid;
      m.flagged = m.pledges.filter(pl => pl.flag).length;
    }

    const pending = rows.filter(r => r.status === 'pending');
    const flagged = rows.filter(r => r.import_flag);
    res.json({
      success: true,
      summary: {
        pledges: rows.length,
        members: byMember.size,
        pending: pending.length,
        pending_amount: pending.reduce((sum, r) => sum + Number(r.annual_amount || 0), 0),
        pending_paid: pending.reduce((sum, r) => sum + Number(r.opening_paid || 0), 0),
        total_amount: rows.reduce((sum, r) => sum + Number(r.annual_amount || 0), 0),
        total_paid: rows.reduce((sum, r) => sum + Number(r.opening_paid || 0), 0),
        without_phone: [...byMember.values()].filter(m => !m.has_phone).length,
        // Rows whose three sheet figures disagreed. A whole-batch approval is
        // refused while any of these is still pending — see decide().
        flagged: flagged.length,
        flagged_pending: pending.filter(r => r.import_flag).length,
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

    // BSS-KKKT-2026-010. What awaits a decision is a row carrying a STAGED
    // figure, not a row at status 'pending'. The row is 'active' throughout —
    // it is the member's subscription to a church-wide campaign, and that was
    // never in question. staged_amount IS NOT NULL is the queue.
    //
    // The old "status = 'pending'" clause is kept as an OR for any batch
    // staged by the pre-010 importer and not yet decided, so an upgrade mid-
    // batch does not leave rows that nobody can approve or reject.
    const conditions = [
      'import_batch = ?',
      "(staged_amount IS NOT NULL OR status = 'pending')",
    ];
    const params = [req.params.batch];
    if (ids) { conditions.push(`id IN (${ids.map(() => '?').join(',')})`); params.push(...ids); }

    const [eligible] = await db.execute(
      `SELECT id, member_id, annual_amount, staged_amount, status,
              created_by, import_flag
         FROM member_pledges WHERE ${conditions.join(' AND ')}`,
      params
    );
    if (!eligible.length) {
      return res.status(409).json({
        success: false, code: 'NOTHING_PENDING',
        message: 'Nothing in this batch is still awaiting a decision.',
      });
    }

    // ── Flagged rows do not ride along on a bulk approval ────────────────
    // BSS-KKKT-2026-009. A flag means the sheet's own three figures disagree,
    // so one of them is wrong and nobody yet knows which. Approving the batch
    // whole would send that member an SMS quoting a number the parish never
    // wrote. Fedha may still approve them — by selecting them, which is a
    // decision about those rows, or with acknowledge_flagged, which says so
    // out loud. Rejection is never blocked: throwing a bad row away needs no
    // ceremony.
    const flaggedRows = eligible.filter(r => r.import_flag);
    if (decision === 'active' && flaggedRows.length && !ids && !req.body.acknowledge_flagged) {
      return res.status(409).json({
        success: false,
        code: 'FLAGGED_ROWS',
        message: `${flaggedRows.length} of these ${eligible.length} pledges have figures that ` +
                 `do not add up. Review them, then either select the rows you are approving or ` +
                 `resend with acknowledge_flagged.`,
        flagged: flaggedRows.slice(0, 50).map(r => ({ pledge_id: r.id, reason: r.import_flag })),
        flagged_count: flaggedRows.length,
      });
    }

    const eligibleIds = eligible.map(r => r.id);
    const now = new Date().toISOString().slice(0, 19).replace('T', ' ');
    const ph = eligibleIds.map(() => '?').join(',');

    if (decision === 'active') {
      // Authorising is a COPY: the staged figure becomes the real one and the
      // row stops being a placeholder. COALESCE covers a pre-010 row that
      // carries its figure in annual_amount already and has nothing staged.
      await db.execute(
        `UPDATE member_pledges
            SET annual_amount  = COALESCE(staged_amount, annual_amount),
                is_placeholder = 0,
                staged_amount  = NULL,
                status         = 'active',
                approved_by    = ?, approved_at = ?,
                rejection_reason = NULL
          WHERE id IN (${ph})`,
        [req.user.id, now, ...eligibleIds]
      );
    } else {
      // Rejecting withdraws the FIGURE and nothing else. status stays
      // 'active' and is_placeholder stays 1, because the row is the member's
      // subscription to a church-wide campaign — they were enrolled before
      // this sheet existed and a bad sheet must not unenrol them.
      //
      // import_batch is kept so the rejection stays on the record and the
      // batch can still be opened and read. rejection_reason says why.
      //
      // This also means a rejected sheet can simply be fixed and imported
      // again: the row is a plain placeholder, which the duplicate check
      // treats as fillable. The pre-010 importer parked these rows at status
      // 'rejected' and then tripped over them, which is why 07 had to add a
      // "status <> 'rejected'" clause.
      await db.execute(
        `UPDATE member_pledges
            SET staged_amount = NULL,
                status = CASE WHEN is_placeholder = 1 THEN 'active' ELSE 'rejected' END,
                approved_by = ?, approved_at = ?,
                rejection_reason = ?
          WHERE id IN (${ph})`,
        [req.user.id, now, req.body.reason ? String(req.body.reason).slice(0, 255) : null, ...eligibleIds]
      );
    }

    // ── The opening payments move with their pledges ─────────────────────
    // BSS-KKKT-2026-009. The paid figure from the sheet is a pledge_payments
    // row, and it is the ledger that every balance in the system is computed
    // from. Authorising the pledge while leaving its payment pending would
    // tell the member they owe the full amount; rejecting the pledge while
    // leaving the payment behind would leave money attached to a dead row.
    //
    // Scoped by source='import' AND this batch, so a payment an elder cleared
    // against the same pledge in the meantime is not swept up in a decision
    // that was never about it.
    const paymentState = decision === 'active' ? 'confirmed' : 'rejected';
    let paymentsDecided = 0;
    try {
      const [pres] = await db.execute(
        decision === 'active'
          ? `UPDATE pledge_payments
                SET status = 'confirmed', confirmed_by = ?, confirmed_at = ?,
                    rejection_reason = NULL
              WHERE import_batch = ? AND source = 'import'
                AND status = 'pending_confirmation'
                AND pledge_id IN (${ph})`
          : `UPDATE pledge_payments
                SET status = 'rejected', confirmed_by = ?, confirmed_at = ?,
                    rejection_reason = ?
              WHERE import_batch = ? AND source = 'import'
                AND status = 'pending_confirmation'
                AND pledge_id IN (${ph})`,
        decision === 'active'
          ? [req.user.id, now, req.params.batch, ...eligibleIds]
          : [req.user.id, now,
             req.body.reason ? String(req.body.reason).slice(0, 255) : 'Import batch rejected',
             req.params.batch, ...eligibleIds]
      );
      paymentsDecided = pres.affectedRows || 0;
    } catch (payErr) {
      // The pledges are already decided. Saying this plainly beats a 500 that
      // leaves the operator unsure which half of the decision landed.
      console.error('[pledge-import] opening payments not updated:', payErr.message);
      return res.status(500).json({
        success: false,
        code: 'PAYMENTS_NOT_DECIDED',
        message: `${eligibleIds.length} pledges were ${decision === 'active' ? 'authorised' : 'rejected'}, ` +
                 `but the amounts already paid beside them were not. Do not send any SMS for this batch — ` +
                 `the balances would be wrong. Tell whoever maintains the system.`,
        pledges_decided: eligibleIds.length,
        payments_decided: 0,
      });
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
        // The staged figure is what was decided on, not annual_amount, which
        // is still 0 on anything this importer staged.
        total_amount: eligible.reduce(
          (sum, r) => sum + Number(r.staged_amount ?? r.annual_amount ?? 0), 0),
        opening_payments: paymentsDecided,
        opening_payments_state: paymentState,
        flagged_included: flaggedRows.length,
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
        WHERE import_batch = ? AND status = 'active'
          AND is_placeholder = 0 AND staged_amount IS NULL`,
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
           -- BSS-KKKT-2026-010. Without this the message gains a line for
           -- every church-wide campaign the member is merely subscribed to:
           -- "Jengo: ahadi 0/=, umelipa 0/=, baki 0/=". A member reads that
           -- as the parish recording that they promised nothing. A campaign
           -- with no stated figure and no money against it is not news, so
           -- it is left out of the message entirely.
           AND mp.is_placeholder = 0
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