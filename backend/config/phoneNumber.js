/**
 * config/phoneNumber.js
 * ─────────────────────
 * One Tanzanian phone number, written one way.
 * Ref: BSS-KKKT-2026-041
 *
 * ⚠ WHY THIS EXISTS RATHER THAN BEING IMPORTED FROM services/smsService.
 *
 * It is imported from there, when it is there. Older copies of smsService.js
 * export only `sendSMS`, and a controller that destructures
 * `{ canonicalPhone }` from one of those gets `undefined` and dies on the
 * first call with "canonicalPhone is not a function" — which is what the
 * parish's server did. The helpers moved here so the SMS feature does not
 * depend on which revision of that file a deployment happens to have.
 *
 * The rules below are IDENTICAL to the ones in the current smsService.js and
 * in phoneLoginController. They have to be: sendSMS canonicalises again
 * internally before it dials, so if these disagreed, the number written to
 * pledge_member_sms would not be the number the message went to.
 *
 * Canonicalising is idempotent — an already-canonical number passes through
 * unchanged — which is what makes normalising here and again inside sendSMS
 * harmless rather than a bug waiting to happen.
 */

/**
 * Any Tanzanian format in, 255XXXXXXXXX out.
 *
 *   0742 464 588   → 255742464588
 *   +255742464588  → 255742464588
 *   742464588      → 255742464588
 *
 * It does NOT validate; a number this cannot make sense of still comes back
 * with 255 in front of it. Checking is looksLikeTzMobile's job, so a caller
 * can show the user what was read before deciding it is unusable.
 */
function canonicalPhone(input) {
  const digits = String(input ?? '').replace(/[^\d+]/g, '');
  const p = digits.startsWith('+') ? digits.slice(1) : digits;

  if (p.startsWith('255')) return p;
  if (p.startsWith('0'))   return '255' + p.slice(1);
  if (p.length === 9)      return '255' + p;
  return '255' + p;
}

/** A Tanzanian mobile is 255 then 9 digits, the first being 6 or 7. */
function looksLikeTzMobile(canonical) {
  return /^255[67]\d{8}$/.test(canonical);
}

/**
 * Prefer the SMS service's own helpers when that copy has them, so the number
 * recorded is exactly the one dialled. Falls back to the identical pair above
 * on an older smsService.js.
 *
 * @param {Object} service  the result of require('../services/smsService')
 */
function helpersFrom(service) {
  const s = service ?? {};
  return {
    canonicalPhone:    typeof s.canonicalPhone    === 'function' ? s.canonicalPhone    : canonicalPhone,
    looksLikeTzMobile: typeof s.looksLikeTzMobile === 'function' ? s.looksLikeTzMobile : looksLikeTzMobile,
    // sendSMS is the one export every revision has had. If it is missing, the
    // deployment is broken in a way worth saying out loud rather than
    // discovering as "undefined is not a function" halfway through a send.
    sendSMS: typeof s.sendSMS === 'function'
      ? s.sendSMS
      : () => { throw new Error('services/smsService.js does not export sendSMS.'); },
  };
}

module.exports = { canonicalPhone, looksLikeTzMobile, helpersFrom };