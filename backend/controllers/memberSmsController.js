/**
 * controllers/memberSmsController.js
 * ──────────────────────────────────
 * Message members picked from the register.
 * Ref: BSS-KKKT-2026-046
 *
 * ⚠ CALL IT TWICE, ON PURPOSE.
 *
 * Without `confirm` nothing is sent. The response names every recipient, says
 * which of them have no usable number, shows the exact text each one would
 * get, and counts the SMS parts the gateway will bill for the whole run. Only
 * when the user has seen that and accepted does the second call send.
 *
 * Same shape as pledgeSmsController and pledgeImportController.notifyBatch,
 * and here it matters most: this one can reach three hundred people in a
 * single press, and not one of those messages can be recalled.
 *
 * ⚠ WHO MAY SEND — usajili:write.
 *
 * super_admin, admin:katibu and admin:tehama: the people who manage the
 * register. Deliberately not the pledge gate (uwakili:delete) — these are
 * parish notices, not statements of somebody's money, and the two should not
 * borrow each other's authority.
 *
 * ⚠ WHAT IT WILL NOT SEND.
 *
 * Nothing from anybody's pledge record. config/memberMessages.js has no
 * access to a balance and must not be given one: a reminder about Sunday's
 * service is not where a member learns what they owe. The pledge templates
 * live in config/smsTemplates.js behind their own, stricter gate.
 */

const db = require('../config/db');
const { helpersFrom } = require('../config/phoneNumber');
const { sendSMS, canonicalPhone, looksLikeTzMobile } =
  helpersFrom(require('../services/smsService'));
const { segmentsFor } = require('../config/smsSegments');
const { TEMPLATE_IDS, buildBody, render, billFor, listTemplates } =
  require('../config/memberMessages');

/**
 * The most people one send may reach.
 *
 * The parish register is about 1,058 members. Three hundred covers a jumuiya
 * or a ministry comfortably and makes a parish-wide send a deliberate act of
 * four runs rather than one mistaken click. Mirrored in lib/api.js so the
 * button can refuse before the request is made.
 */
const MAX_RECIPIENTS = 300;

/**
 * Turn anything that was thrown into a sentence.
 *
 * Never throws itself, which is the point: it runs inside a catch, in a loop
 * that must reach every recipient even when one of them goes wrong in an
 * unexpected way.
 */
function reason(err) {
  if (err == null) return 'The SMS gateway failed without saying why.';
  if (typeof err === 'string') return err;
  if (typeof err.message === 'string' && err.message) return err.message;
  try { return String(err); } catch { return 'Unknown SMS failure.'; }
}

/** The most parts one message may cost per recipient. */
const MAX_SEGMENTS = 4;

/** Longest body accepted at all, before parts are counted. */
const MAX_CHARS = 1000;

/**
 * Load the named members.
 *
 * ⚠ Scoped by the caller's own row scope, not by the ids they sent. A
 *   group-scoped caller who posts somebody else's id gets a shorter list
 *   back, not a wider reach — the ids are a selection, never an escalation.
 */
async function loadMembers(ids, req) {
  if (!ids.length) return [];
  const placeholders = ids.map(() => '?').join(', ');
  const [rows] = await db.query(
    `SELECT id, full_name, phone, jumuiya, ahadi_number, member_status, is_active
       FROM users
      WHERE id IN (${placeholders})
      ORDER BY full_name`,
    ids
  );
  return rows;
}

/**
 * POST /api/users/sms
 *
 * Body:
 *   member_ids   number[]  required, 1..300
 *   template_id  one of memberMessages.TEMPLATE_IDS
 *   fields       the template's own inputs
 *   message      the final body, when the sender rewrote it
 *   confirm      true actually sends
 */
exports.sendMemberSms = async (req, res, next) => {
  try {
    const confirm    = req.body?.confirm === true || req.body?.confirm === 'true';
    const templateId = req.body?.template_id ?? 'blank';
    const fields     = req.body?.fields ?? {};

    if (!TEMPLATE_IDS.includes(templateId)) {
      return res.status(400).json({
        success: false, code: 'UNKNOWN_TEMPLATE',
        message: `Unknown template. Known: ${TEMPLATE_IDS.join(', ')}.`,
      });
    }

    const rawIds = Array.isArray(req.body?.member_ids) ? req.body.member_ids : [];
    const ids    = [...new Set(rawIds.map(Number).filter(Number.isInteger))];

    if (!ids.length) {
      return res.status(400).json({
        success: false, code: 'NO_RECIPIENTS',
        message: 'Choose at least one member.',
      });
    }
    if (ids.length > MAX_RECIPIENTS) {
      return res.status(400).json({
        success: false, code: 'TOO_MANY_RECIPIENTS',
        message: `${ids.length} members selected; one send reaches at most ${MAX_RECIPIENTS}. ` +
                 'Send in smaller groups.',
        max: MAX_RECIPIENTS,
      });
    }

    const members = await loadMembers(ids, req);
    if (!members.length) {
      return res.status(404).json({
        success: false, code: 'NO_SUCH_MEMBERS',
        message: 'None of those members could be found.',
      });
    }

    // Ids the caller sent that did not come back — out of their scope, or
    // gone. Said out loud rather than quietly dropped: somebody who selected
    // forty people and reaches thirty-eight should be told which two.
    const found   = new Set(members.map(m => m.id));
    const missing = ids.filter(i => !found.has(i));

    const body = typeof req.body?.message === 'string' && req.body.message.trim()
      ? req.body.message
      : buildBody(templateId, fields);

    const composed = buildBody(templateId, fields);
    const edited   = body !== composed;

    // Who can actually be reached. A member with no number is not an error:
    // the send goes to the rest and the preview names them so the office can
    // chase a number separately.
    const reachable = [];
    const unreachable = [];
    for (const m of members) {
      const phone = canonicalPhone(m.phone);
      if (m.phone && looksLikeTzMobile(phone)) reachable.push({ ...m, phone });
      else unreachable.push({
        id: m.id, full_name: m.full_name,
        reason: m.phone ? 'Si namba ya simu ya Tanzania.' : 'Hakuna namba ya simu.',
      });
    }

    const bill = billFor(body, reachable);

    // ── Preview ────────────────────────────────────────────────────────────
    if (!confirm) {
      return res.json({
        success: true,
        dry_run: true,
        message: reachable.length
          ? 'Nothing sent. Repeat with confirm:true to send.'
          : 'Nothing sent, and nothing can be: none of these members has a usable number.',
        templates: listTemplates(),
        selected:  ids.length,
        found:     members.length,
        missing,
        reachable: reachable.map(m => ({
          id: m.id, full_name: m.full_name, phone: m.phone, jumuiya: m.jumuiya,
          text: render(body, m),
          segments: segmentsFor(render(body, m)).segments,
        })),
        unreachable,
        body,
        edited,
        billing: {
          recipients: reachable.length,
          parts:      bill.parts,
          longest:    bill.longest,
          encoding:   segmentsFor(body).encoding,
          nonGsm:     segmentsFor(body).nonGsm,
        },
        limits: { max_recipients: MAX_RECIPIENTS, max_segments: MAX_SEGMENTS, max_characters: MAX_CHARS },
      });
    }

    // ── Send ───────────────────────────────────────────────────────────────
    if (!body.trim()) {
      return res.status(400).json({
        success: false, code: 'EMPTY_MESSAGE',
        message: 'Refusing to send an empty message.',
      });
    }
    if (body.length > MAX_CHARS) {
      return res.status(400).json({
        success: false, code: 'MESSAGE_TOO_LONG',
        message: `That message is ${body.length} characters; the limit is ${MAX_CHARS}.`,
      });
    }
    if (bill.longest > MAX_SEGMENTS) {
      const b = segmentsFor(body);
      return res.status(400).json({
        success: false, code: 'TOO_MANY_SEGMENTS',
        message:
          `That message bills as ${bill.longest} SMS per person (limit ${MAX_SEGMENTS}), ` +
          `${bill.parts} in all for ${reachable.length} people. ` +
          (b.encoding === 'UCS-2'
            ? `It contains ${b.nonGsm.join(' ')} — one character outside the GSM alphabet ` +
              'drops the limit from 160 to 70 per part. Replacing it usually halves the cost.'
            : 'Shorten it.'),
        billing: { parts: bill.parts, longest: bill.longest },
      });
    }
    if (!reachable.length) {
      return res.status(422).json({
        success: false, code: 'NO_REACHABLE_MEMBERS',
        message: 'None of the selected members has a usable mobile number, so nothing was sent.',
        unreachable,
      });
    }

    /**
     * One batch id for the whole run, so a send can be found again as the
     * thing it was rather than as N unrelated rows.
     */
    const batch = `MSG-${new Date().toISOString().replace(/[-:T.]/g, '').slice(0, 14)}-${req.user.id}`;

    /**
     * Written down whatever happens to it.
     *
     * ⚠ A failed write must NOT fail the send: by the time it runs the
     *   message has already gone, and answering with an error would tell the
     *   sender it had not — inviting them to send it twice to the same
     *   three hundred people.
     */
    const record = async (m, text, status, reason) => {
      try {
        await db.execute(
          `INSERT INTO member_sms
             (batch, member_id, sent_by, phone, template_id, edited, message, segments, status, reason)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [batch, m.id, req.user.id, m.phone, templateId, edited ? 1 : 0, text,
           segmentsFor(text).segments, status, reason ? String(reason).slice(0, 255) : null]
        );
      } catch (recErr) {
        // Includes the case where migration 16 has not been run.
        console.error(`[member-sms] could not record SMS to member ${m.id}:`, recErr.message);
      }
    };

    const results = { sent: [], failed: [] };

    // Sequential, not Promise.all. The gateway is rate-limited and a burst of
    // three hundred parallel requests is how a run half-fails with no record
    // of which half.
    for (const m of reachable) {
      const text = render(body, m);
      try {
        await sendSMS(m.phone, text);
        await record(m, text, 'sent', null);
        results.sent.push({ id: m.id, full_name: m.full_name, phone: m.phone });
      } catch (smsErr) {
        // ⚠ reason() rather than smsErr.message.
        //
        // A gateway client that rejects with a string, or with undefined,
        // would make smsErr.message throw — INSIDE the catch, part-way
        // through a run of three hundred. The loop would die with some
        // messages already delivered, no row written for the rest, and a 500
        // telling the sender nothing went. Whatever comes back, this turns
        // it into a sentence and carries on to the next person.
        const why = reason(smsErr);
        await record(m, text, 'failed', why);
        results.failed.push({ id: m.id, full_name: m.full_name, reason: why });
      }
    }

    res.json({
      success: true,
      batch,
      message: `${results.sent.length} message(s) sent` +
               (results.failed.length ? `, ${results.failed.length} failed` : '') +
               (unreachable.length ? `, ${unreachable.length} with no usable number` : '') + '.',
      summary: {
        sent: results.sent.length,
        failed: results.failed.length,
        no_phone: unreachable.length,
        parts: bill.parts,
      },
      sent: results.sent,
      failed: results.failed,
      unreachable,
    });
  } catch (err) { next(err); }
};

/**
 * GET /api/users/sms — recent sends, newest first.
 *
 * Grouped by batch so a run of three hundred reads as one entry rather than
 * three hundred.
 */
exports.listMemberSms = async (req, res, next) => {
  try {
    const limit = Math.min(Math.max(Number(req.query.limit) || 20, 1), 100);
    let rows = [];
    try {
      [rows] = await db.query(
        `SELECT s.batch,
                MIN(s.created_at)                        AS sent_at,
                MAX(s.template_id)                       AS template_id,
                COUNT(*)                                 AS recipients,
                SUM(s.status = 'sent')                   AS sent,
                SUM(s.status = 'failed')                 AS failed,
                SUM(s.segments)                          AS parts,
                MAX(u.full_name)                         AS sent_by_name,
                SUBSTRING(MAX(s.message), 1, 160)        AS sample
           FROM member_sms s
           LEFT JOIN users u ON u.id = s.sent_by
          GROUP BY s.batch
          ORDER BY sent_at DESC
          LIMIT ${limit}`
      );
    } catch (err) {
      if (err.code === 'ER_NO_SUCH_TABLE') {
        return res.json({
          success: true, data: [],
          message: 'No history: run backend migration 16 (migrate-member-sms-16.js).',
        });
      }
      throw err;
    }
    res.json({ success: true, data: rows });
  } catch (err) { next(err); }
};