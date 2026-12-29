/**
 * controllers/pledgeSmsController.js
 * ──────────────────────────────────
 * Send one member an SMS about their own pledges.
 * Ref: BSS-KKKT-2026-041
 *
 * ⚠ CALL IT TWICE, ON PURPOSE.
 *
 * Without `confirm` nothing is sent. The response carries the templates this
 * member's rows actually support, the exact text that would go, the number it
 * would go to, and what the gateway will bill for it. Only when the user has
 * seen that and accepted does the second call, with confirm:true, send.
 *
 * The same shape as pledgeImportController.notifyBatch, and for the same
 * reason: an SMS cannot be recalled. One member rather than a thousand makes
 * the stakes smaller, not different.
 *
 * ⚠ WHO MAY SEND — uwakili:delete, NOT sadaka:write.
 *
 * That is admin:fedha and super_admin (Mchungaji and Katibu) and nobody else.
 * The Treasurer and the Accountant hold sadaka:write: they can edit a pledge
 * and read every figure in it, and they still may not message a member about
 * it. Same gate as authorising an elder clearance and authorising an import,
 * which is the parish's existing answer to "who may act on somebody else's
 * money in a way they will see".
 *
 * ⚠ WHAT IT WILL NOT QUOTE.
 *
 * Everything comes from v_pledge_summary and nothing else. That view is the
 * one place the placeholder and staged-amount rules are already right:
 *   • a placeholder is not a pledge of zero, so no template states an amount
 *     for one;
 *   • staged_amount is a figure from an import that Fedha has not authorised,
 *     so it is never sent to the member it concerns;
 *   • a rejected pledge is dropped before any template sees it.
 * Reaching for another table to enrich a message would quote figures the
 * Pledges tab does not show.
 */

const db = require('../config/db');
/**
 * ⚠ NOT destructured straight off smsService.
 *
 * Older copies of services/smsService.js export only `sendSMS`. Destructuring
 * `{ canonicalPhone }` from one of those yields undefined, and the first send
 * dies with "canonicalPhone is not a function" — which is exactly what the
 * parish's server did. helpersFrom takes whichever helpers that copy has and
 * fills in the identical pair for the ones it does not, so this works on
 * either revision.
 */
const { helpersFrom } = require('../config/phoneNumber');
const { sendSMS, canonicalPhone, looksLikeTzMobile } =
  helpersFrom(require('../services/smsService'));
const { segmentsFor } = require('../config/smsSegments');
const {
  TEMPLATE_IDS, buildContext, listTemplates, renderTemplate,
} = require('../config/smsTemplates');

/**
 * The most parts one message may cost.
 *
 * A full statement for a member on five campaigns runs to about three. Six is
 * room to add a sentence and a hard stop well before a pasted essay turns
 * into a bill nobody authorised. Mirrored in lib/smsSegments.js so the box
 * can refuse before the request is made.
 */
const MAX_SEGMENTS = 6;

/** Longest text accepted at all, before segments are even counted. */
const MAX_CHARS = 1600;

/**
 * One member's pledge rows.
 *
 * ⚠ SELECT * — the view's columns are read by name in buildContext and the
 *   set has changed twice already (is_placeholder in 011, staged_amount in
 *   09). Naming them here would mean a new column arrives and this file
 *   quietly keeps sending the old message.
 */
async function loadRows(memberId) {
  const [rows] = await db.execute(
    `SELECT * FROM v_pledge_summary
      WHERE member_id = ?
      ORDER BY campaign_year DESC, pledge_type_name`,
    [memberId]
  );
  return rows;
}

/**
 * POST /api/pledges/members/:userId/sms
 *
 * Body (all optional unless noted):
 *   template_id  one of smsTemplates.TEMPLATE_IDS
 *   message      the final text; when absent the template is rendered fresh
 *   campaign_id  narrow the message to one campaign
 *   year         campaign year; defaults to the current one
 *   confirm      true actually sends
 */
exports.sendMemberSms = async (req, res, next) => {
  try {
    const memberId   = parseInt(req.params.userId, 10);
    const confirm    = req.body?.confirm === true || req.body?.confirm === 'true';
    const templateId = req.body?.template_id ?? null;
    const campaignId = req.body?.campaign_id ?? null;
    const year       = req.body?.year != null ? Number(req.body.year) : new Date().getFullYear();

    if (templateId !== null && !TEMPLATE_IDS.includes(templateId)) {
      return res.status(400).json({
        success: false,
        code: 'UNKNOWN_TEMPLATE',
        message: `Unknown template. Known: ${TEMPLATE_IDS.join(', ')}.`,
      });
    }

    const rows = await loadRows(memberId);
    if (!rows.length) {
      return res.status(404).json({
        success: false,
        code: 'NO_PLEDGES',
        message: 'This member has no pledge records, so there is nothing to tell them about.',
      });
    }

    const ctx       = buildContext(rows, { year, campaignId });
    const available = listTemplates(ctx);

    // Narrowed to a year or a campaign that leaves this member with nothing.
    // Said plainly, because the alternative is a greeting and a sign-off
    // wrapped around no information at all.
    if (!ctx.lines.length) {
      return res.status(409).json({
        success: false,
        code: 'NOTHING_TO_SAY',
        message: campaignId
          ? 'This member has no pledge in that campaign.'
          : `This member has no pledges for ${year}.`,
        member: { id: memberId, name: ctx.name },
      });
    }

    const phone = canonicalPhone(ctx.phone);
    const reachable = Boolean(ctx.phone) && looksLikeTzMobile(phone);

    // Composed fresh from the template unless the sender has edited it.
    const rendered = templateId ? renderTemplate(templateId, ctx) : null;
    const text     = typeof req.body?.message === 'string' && req.body.message.trim()
      ? req.body.message
      : rendered;

    const billing = text ? segmentsFor(text) : null;
    const edited  = Boolean(rendered && text && text !== rendered);

    // ── Preview ────────────────────────────────────────────────────────────
    if (!confirm) {
      return res.json({
        success: true,
        dry_run: true,
        message: reachable
          ? 'Nothing sent. Repeat with confirm:true to send.'
          : 'Nothing sent, and nothing can be: this member has no usable mobile number.',
        member: {
          id: memberId,
          name: ctx.name,
          ahadi_number: ctx.ahadiNumber,
          // The number is shown so the sender can see WHO it is about to
          // reach. Whoever holds uwakili:delete already reads phone numbers
          // on the members screen, so this discloses nothing new.
          phone: ctx.phone || null,
          reachable,
          phone_problem: reachable
            ? null
            : (ctx.phone ? 'Not a Tanzanian mobile number.' : 'No phone number on the record.'),
        },
        year,
        campaign_id: campaignId,
        templates: available,
        selected: templateId,
        text,
        edited,
        billing,
        limits: { max_segments: MAX_SEGMENTS, max_characters: MAX_CHARS },
      });
    }

    // ── Send ───────────────────────────────────────────────────────────────
    if (!templateId) {
      return res.status(400).json({
        success: false, code: 'NO_TEMPLATE',
        message: 'Choose a template before sending, even if you then rewrite the text.',
      });
    }
    if (!text || !text.trim()) {
      return res.status(400).json({
        success: false, code: 'EMPTY_MESSAGE',
        message: 'Refusing to send an empty message.',
      });
    }
    if (text.length > MAX_CHARS) {
      return res.status(400).json({
        success: false, code: 'MESSAGE_TOO_LONG',
        message: `That message is ${text.length} characters; the limit is ${MAX_CHARS}.`,
      });
    }
    if (billing.segments > MAX_SEGMENTS) {
      return res.status(400).json({
        success: false, code: 'TOO_MANY_SEGMENTS',
        message:
          `That message would be billed as ${billing.segments} SMS (limit ${MAX_SEGMENTS}). ` +
          (billing.encoding === 'UCS-2'
            ? `It contains ${billing.nonGsm.join(' ')} — one character outside the GSM alphabet ` +
              'drops the limit from 160 to 70 per part. Replacing it will usually halve the cost.'
            : 'Shorten it.'),
        billing,
      });
    }
    if (!reachable) {
      return res.status(422).json({
        success: false, code: 'NO_PHONE',
        message: ctx.phone
          ? `"${ctx.phone}" is not a Tanzanian mobile number, so nothing was sent.`
          : 'This member has no phone number on their record, so nothing was sent.',
      });
    }

    /**
     * Write the attempt down whatever happens to it.
     *
     * A failed write must NOT fail the send: by the time it runs the message
     * has already gone, and answering with an error would tell the sender it
     * had not. It is logged instead, and the audit trail has a hole rather
     * than the member having a surprise.
     */
    const record = async (status, reason) => {
      try {
        await db.execute(
          `INSERT INTO pledge_member_sms
             (member_id, sent_by, phone, template_id, edited, message,
              segments, campaign_id, pledge_year, status, reason)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [memberId, req.user.id, phone, templateId, edited ? 1 : 0, text,
           billing.segments, campaignId || null, year || null, status,
           reason ? String(reason).slice(0, 255) : null]
        );
      } catch (recErr) {
        // Includes the case where migration 15 has not been run. The send is
        // the thing that matters; the table is how it is remembered.
        console.error(`[pledge-sms] could not record SMS to member ${memberId}:`, recErr.message);
      }
    };

    try {
      await sendSMS(phone, text);
    } catch (smsErr) {
      await record('failed', smsErr.message);
      return res.status(502).json({
        success: false,
        code: 'SMS_FAILED',
        message: smsErr.message,
        to: phone,
      });
    }

    await record('sent', null);

    res.json({
      success: true,
      message: `Message sent to ${ctx.firstName || ctx.name} on ${phone}.`,
      to: phone,
      member: { id: memberId, name: ctx.name },
      template_id: templateId,
      edited,
      billing,
    });
  } catch (err) { next(err); }
};

/**
 * GET /api/pledges/members/:userId/sms — what has been sent to this member.
 *
 * Same gate as sending. The point is that somebody about to send a reminder
 * can see one went out last week before sending a second.
 */
exports.listMemberSms = async (req, res, next) => {
  try {
    const memberId = parseInt(req.params.userId, 10);
    const limit    = Math.min(Math.max(Number(req.query.limit) || 20, 1), 100);

    let rows = [];
    try {
      [rows] = await db.execute(
        `SELECT s.id, s.phone, s.template_id, s.edited, s.message, s.segments,
                s.campaign_id, s.pledge_year, s.status, s.reason, s.created_at,
                u.full_name AS sent_by_name
           FROM pledge_member_sms s
           LEFT JOIN users u ON u.id = s.sent_by
          WHERE s.member_id = ?
          ORDER BY s.created_at DESC
          LIMIT ${limit}`,
        [memberId]
      );
    } catch (err) {
      // The table is created by migration 15. A deployment that has the code
      // and not the migration should show an empty history and say why, not
      // a 500 on a screen whose main job is sending.
      if (err.code === 'ER_NO_SUCH_TABLE') {
        return res.json({
          success: true, data: [],
          message: 'No history: run backend migration 15 (migrate-member-sms-15.js).',
        });
      }
      throw err;
    }

    res.json({ success: true, data: rows });
  } catch (err) { next(err); }
};

/**
 * POST /api/pledges/sms: message ticked members about one campaign.
 * Same two calls as the members page: without confirm nothing is sent.
 */
const { render } = require('../config/memberMessages');
// Sends run one at a time, so a large batch would outlast the proxy timeout.
const BULK_MAX = 100;

exports.sendBulkSms = async (req, res, next) => {
  try {
    const confirm    = req.body?.confirm === true;
    const templateId = req.body?.template_id ?? 'balance';
    const campaignId = Number(req.body?.campaign_id);
    const raw        = Array.isArray(req.body?.member_ids) ? req.body.member_ids : [];
    const ids        = [...new Set(raw.map(Number).filter(Number.isInteger))];
    const fail = (status, message) => res.status(status).json({ success: false, message });

    if (templateId !== 'remind' && !TEMPLATE_IDS.includes(templateId)) return fail(400, 'Unknown template.');
    if (!ids.length) return fail(400, 'Choose at least one member.');
    if (ids.length > BULK_MAX) return fail(400, `One send reaches at most ${BULK_MAX}.`);

    const [[campaign]] = await db.query('SELECT pledge_year FROM pledge_campaigns WHERE id = ?', [campaignId || 0]);
    if (!campaign) return fail(404, 'Campaign not found.');
    const [members] = await db.query(
      'SELECT id, full_name, phone, jumuiya, ahadi_number, member_status FROM users WHERE id IN (?) ORDER BY full_name',
      [ids]
    );

    const own = templateId === 'blank' || templateId === 'remind';
    const custom = typeof req.body?.message === 'string' && req.body.message.trim()
      ? req.body.message
      : templateId === 'remind'
        ? `Habari {jina},\nBado hujaweka ahadi yako ya mwaka ${campaign.pledge_year}. Tafadhali weka ahadi kupitia mfumo au wasiliana na Fedha na Mipango.\nKKKT DMP Yombo.`
        : 'Habari {jina},\n\nKKKT DMP Yombo.';

    const reachable = [];
    const unreachable = [];
    for (const m of members) {
      const skip = (reason) => unreachable.push({ id: m.id, full_name: m.full_name, reason });
      if (m.member_status === 'amefariki') { skip('Amefariki'); continue; }
      const phone = canonicalPhone(m.phone);
      if (!m.phone || !looksLikeTzMobile(phone)) { skip('Hakuna namba sahihi ya simu'); continue; }
      // Never tell someone who has pledged that they have not.
      if (templateId === 'remind') {
        const ctx = buildContext(await loadRows(m.id), { year: campaign.pledge_year });
        if (ctx.lines.some((l) => l.pledged > 0 || l.staged > 0)) { skip('Tayari ana ahadi'); continue; }
      }
      let text = own ? render(custom, m) : null;
      if (!own) {
        const ctx = buildContext(await loadRows(m.id), { year: campaign.pledge_year, campaignId });
        text = ctx.lines.length ? listTemplates(ctx).find((t) => t.id === templateId)?.text : null;
      }
      if (!text) { skip('Ujumbe huu haumhusu kwenye kampeni hii'); continue; }
      reachable.push({ id: m.id, full_name: m.full_name, phone, text, segments: segmentsFor(text).segments });
    }

    const parts   = reachable.reduce((n, r) => n + r.segments, 0);
    const longest = reachable.reduce((n, r) => Math.max(n, r.segments), 0);

    if (!confirm) {
      const body = own ? custom : (reachable[0]?.text ?? '');
      const info = segmentsFor(body);
      return res.json({
        success: true,
        dry_run: true,
        personal: !own,
        templates: ['remind', ...TEMPLATE_IDS].map((id) => ({
          id, fields: [],
          label_sw: { remind: 'Kumbusho la ahadi', balance: 'Salio la ahadi', statement: 'Taarifa kamili', thanks: 'Shukrani kwa malipo', no_amount: 'Hujaweka kiasi', blank: 'Ujumbe wangu' }[id],
          label_en: { remind: 'Pledge reminder', balance: 'Outstanding balance', statement: 'Full statement', thanks: 'Thank you for payment', no_amount: 'No amount stated', blank: 'Write my own' }[id],
        })),
        body,
        reachable,
        unreachable,
        billing: { recipients: reachable.length, parts, longest, encoding: info.encoding, nonGsm: info.nonGsm },
        limits: { max_segments: MAX_SEGMENTS },
      });
    }

    if (longest > MAX_SEGMENTS || custom.length > MAX_CHARS) return fail(400, 'The message is too long.');

    const failed = [];
    for (const r of reachable) {
      let status = 'sent';
      let why = null;
      try { await sendSMS(r.phone, r.text); }
      catch (err) {
        status = 'failed';
        why = String(err?.message ?? err).slice(0, 255);
        failed.push({ id: r.id, full_name: r.full_name, reason: why });
      }
      try {
        await db.execute(
          `INSERT INTO pledge_member_sms
             (member_id, sent_by, phone, template_id, edited, message, segments, campaign_id, pledge_year, status, reason)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [r.id, req.user.id, r.phone, templateId, own ? 1 : 0, r.text, r.segments, campaignId, campaign.pledge_year, status, why]
        );
      } catch (recErr) {
        console.error(`[pledge-sms] could not record SMS to member ${r.id}:`, recErr.message);
      }
    }

    res.json({
      success: true,
      message: `${reachable.length - failed.length} message(s) sent` +
               (failed.length ? `, ${failed.length} failed` : '') + '.',
      sent: reachable.length - failed.length,
      failed,
      unreachable,
    });
  } catch (err) { next(err); }
};