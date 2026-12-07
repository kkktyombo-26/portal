/**
 * services/smsService.js
 * ──────────────────────
 * One way out to the SMS gateway (NextSMS), used by every part of the system
 * that texts a member.
 * Ref: BSS-KKKT-2026-014
 *
 * ⚠ REBUILT FROM ITS CALLERS, NOT RECOVERED.
 *
 * The original was deleted and no copy survived. This is written to the
 * contract the two callers already depend on, which is the part that is
 * certain:
 *
 *     const { sendSMS } = require('../services/smsService');
 *     await sendSMS(canonicalPhone, message);
 *
 *   controllers/phoneLoginController.js  line 57 and 291  (login OTPs)
 *   controllers/pledgeImportController.js line 81 and 1226 (pledge totals)
 *
 * So: a NAMED export called sendSMS, taking (to, text), returning a promise,
 * throwing on failure. Both callers catch and report, so the thrown message
 * is shown to a person — it is written to be read, not logged.
 *
 * WHAT IS CONFIRMED AND WHAT YOU SHOULD CHECK
 * ───────────────────────────────────────────
 * Confirmed from NextSMS's own documentation and client libraries:
 *   · base URL   https://messaging-service.co.tz
 *   · single     POST /api/sms/v1/text/single
 *   · bulk       POST /api/sms/v1/text/multi
 *   · test       POST /api/sms/v1/test/text/single   (validates, does not deliver)
 *   · auth       Authorization: Basic base64(username:password)
 *
 * NOT confirmed, because NextSMS's request documentation is behind a viewer
 * that cannot be read programmatically: the exact field names of the JSON
 * body. `{ from, to, text }` is what every published client sends and is used
 * here, but if your account rejects it, the names are overridable below
 * without touching this logic.
 *
 * Send one message to your own handset with
 *     node backend/check-sms.js --send=07XXXXXXXX
 * before trusting it with 982.
 *
 * ZERO DEPENDENCIES
 * ─────────────────
 * Built on node:https rather than axios or fetch, so it works whatever is in
 * package.json and whatever Node version the server runs. This file should
 * never be the reason a deploy fails.
 *
 * CONFIGURATION (.env)
 * ────────────────────
 *   NEXTSMS_USERNAME    required
 *   NEXTSMS_PASSWORD    required
 *   NEXTSMS_SENDER_ID   required — must be REGISTERED with NextSMS, or
 *                       messages are accepted and silently never delivered
 *   NEXTSMS_BASE_URL    optional, defaults to the confirmed base URL
 *   SMS_DRY_RUN=true    log the message and return success without sending
 *   SMS_TEST_ENDPOINT=true  use NextSMS's /test/ path: the gateway validates
 *                       the request and charges nothing
 *   SMS_TIMEOUT_MS      optional, default 15000
 */

const https = require('https');
const { URL } = require('url');

const BASE_URL   = process.env.NEXTSMS_BASE_URL || 'https://messaging-service.co.tz';
const USERNAME   = process.env.NEXTSMS_USERNAME || '';
const PASSWORD   = process.env.NEXTSMS_PASSWORD || '';
const SENDER_ID  = process.env.NEXTSMS_SENDER_ID || process.env.SMS_SENDER_ID || '';
const TIMEOUT_MS = Number(process.env.SMS_TIMEOUT_MS) || 15000;

const DRY_RUN       = /^(1|true|yes)$/i.test(process.env.SMS_DRY_RUN || '');
const TEST_ENDPOINT = /^(1|true|yes)$/i.test(process.env.SMS_TEST_ENDPOINT || '');

const PATH_SINGLE = TEST_ENDPOINT
  ? '/api/sms/v1/test/text/single'
  : '/api/sms/v1/text/single';

/**
 * The names NextSMS expects in the JSON body. Every published client sends
 * these three. Kept in one place so a rejection can be fixed here rather
 * than hunted through the request builder.
 */
const FIELD = { from: 'from', to: 'to', text: 'text' };

// ─── Phone numbers ──────────────────────────────────────────────────────────

/**
 * Any Tanzanian format → 255XXXXXXXXX.
 *
 * Deliberately the same rules as canonicalPhone() in phoneLoginController,
 * and deliberately applied again here even though that caller has already
 * done it: this is the last place before the wire, the other caller is the
 * importer reading users.phone straight from the database, and the rules are
 * idempotent — a canonical number passes through unchanged.
 */
function canonicalPhone(input) {
  const digits = String(input ?? '').replace(/[^\d+]/g, '');
  const p = digits.startsWith('+') ? digits.slice(1) : digits;

  if (p.startsWith('255')) return p;
  if (p.startsWith('0'))   return '255' + p.slice(1);
  if (p.length === 9)      return '255' + p;
  return '255' + p;
}

/** A Tanzanian mobile is 255 then 9 digits, the first of which is 6 or 7. */
function looksLikeTzMobile(canonical) {
  return /^255[67]\d{8}$/.test(canonical);
}

// ─── Configuration ──────────────────────────────────────────────────────────

function isConfigured() {
  return Boolean(USERNAME && PASSWORD && SENDER_ID);
}

function missingConfig() {
  return [
    !USERNAME  && 'NEXTSMS_USERNAME',
    !PASSWORD  && 'NEXTSMS_PASSWORD',
    !SENDER_ID && 'NEXTSMS_SENDER_ID',
  ].filter(Boolean);
}

// ─── The request ────────────────────────────────────────────────────────────

function post(pathname, payload) {
  return new Promise((resolve, reject) => {
    let url;
    try {
      url = new URL(pathname, BASE_URL);
    } catch (_) {
      return reject(new Error(`NEXTSMS_BASE_URL is not a valid URL: ${BASE_URL}`));
    }

    const body = Buffer.from(JSON.stringify(payload), 'utf8');
    const auth = Buffer.from(`${USERNAME}:${PASSWORD}`, 'utf8').toString('base64');

    const req = https.request({
      hostname: url.hostname,
      port:     url.port || 443,
      path:     url.pathname + url.search,
      method:   'POST',
      timeout:  TIMEOUT_MS,
      headers: {
        'Authorization':  `Basic ${auth}`,
        'Content-Type':   'application/json',
        // NextSMS answers in whatever Accept asks for, and returns a bare
        // "General error" when Content-Type is absent.
        'Accept':         'application/json',
        'Content-Length': body.length,
      },
    }, (res) => {
      const chunks = [];
      res.on('data', c => chunks.push(c));
      res.on('end', () => {
        const raw = Buffer.concat(chunks).toString('utf8');
        let parsed = null;
        try { parsed = raw ? JSON.parse(raw) : null; } catch (_) { /* not JSON */ }

        if (res.statusCode >= 200 && res.statusCode < 300) {
          return resolve(parsed ?? raw);
        }

        // Dig a sentence out of whatever came back. A gateway error that
        // reaches a person as "[object Object]" is worse than useless.
        const detail =
          parsed?.error?.message ||
          parsed?.message ||
          parsed?.messages?.[0]?.status?.description ||
          (typeof parsed === 'string' ? parsed : null) ||
          raw.slice(0, 200) ||
          'no detail';

        const err = new Error(
          res.statusCode === 401 || res.statusCode === 403
            ? `NextSMS rejected the credentials (HTTP ${res.statusCode}). Check NEXTSMS_USERNAME and NEXTSMS_PASSWORD.`
            : `NextSMS returned HTTP ${res.statusCode}: ${detail}`
        );
        err.statusCode = res.statusCode;
        err.response = parsed ?? raw;
        reject(err);
      });
    });

    req.on('timeout', () => {
      req.destroy();
      reject(new Error(`NextSMS did not answer within ${TIMEOUT_MS}ms.`));
    });
    req.on('error', (e) => {
      reject(new Error(`Could not reach NextSMS: ${e.message}`));
    });

    req.write(body);
    req.end();
  });
}

// ─── The one function everything calls ──────────────────────────────────────

/**
 * Send one message.
 *
 * @param {string} to    any Tanzanian format; normalised here
 * @param {string} text  the message
 * @returns {Promise<object>} whatever the gateway returned
 * @throws  {Error}  with a sentence fit to show a person
 */
async function sendSMS(to, text) {
  const phone = canonicalPhone(to);

  if (!text || !String(text).trim()) {
    throw new Error('Refusing to send an empty message.');
  }
  if (!looksLikeTzMobile(phone)) {
    // Caught before the wire: a malformed number is billed as a failure by
    // some gateways, and the member's record is what needs fixing anyway.
    throw new Error(`"${to}" is not a Tanzanian mobile number (read as ${phone}).`);
  }

  if (DRY_RUN) {
    console.log(`[sms] DRY RUN — not sent. to=${phone} chars=${String(text).length}`);
    return { dryRun: true, to: phone };
  }

  if (!isConfigured()) {
    throw new Error(
      `SMS is not configured. Missing in .env: ${missingConfig().join(', ')}.`
    );
  }

  // ⚠ The message body is never logged. OTPs go through this same function,
  // and an access code in a log file is a credential sitting in plain text.
  const result = await post(PATH_SINGLE, {
    [FIELD.from]: SENDER_ID,
    [FIELD.to]:   phone,
    [FIELD.text]: String(text),
  });

  // NextSMS answers 200 even for a message it then rejects, with the reason
  // under status.groupName. Treat a rejection as a failure here rather than
  // letting the caller record a send that never happened.
  const status = result?.messages?.[0]?.status;
  if (status && /REJECTED|UNDELIVERABLE/i.test(status.groupName || status.name || '')) {
    throw new Error(
      `NextSMS rejected the message: ${status.description || status.name || status.groupName}`
    );
  }

  console.log(`[sms] sent to ${phone}` +
              (TEST_ENDPOINT ? ' (TEST endpoint — not delivered, not charged)' : ''));
  return result;
}

/**
 * Send the same text to many numbers, one request each.
 *
 * NextSMS has a /multi endpoint, and this does NOT use it, on purpose: the
 * callers need to know WHICH numbers failed so a retry can skip the ones that
 * did not. A batch response that half-succeeds gives nobody that. 982
 * requests is slower and is the right trade.
 *
 * Never throws. Returns what happened to each, for the caller to record.
 */
async function sendBulkSMS(messages) {
  const sent = [];
  const failed = [];
  for (const m of messages || []) {
    try {
      await sendSMS(m.to, m.text);
      sent.push({ to: m.to, ref: m.ref });
    } catch (err) {
      failed.push({ to: m.to, ref: m.ref, reason: err.message });
    }
  }
  return { sent, failed };
}

module.exports = {
  sendSMS,
  sendBulkSMS,
  canonicalPhone,
  looksLikeTzMobile,
  isConfigured,
  missingConfig,
};