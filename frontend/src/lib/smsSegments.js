/**
 * lib/smsSegments.js
 * ─────────────────────
 * How many SMS one message costs. Ref: BSS-KKKT-2026-041
 *
 * ⚠ NOT `Math.ceil(text.length / 160)`.
 *
 * That is what controllers/pledgeImportController.js does for its batch
 * estimate, and it is wrong in both directions:
 *
 *   • One character outside the GSM-7 alphabet — a curly quote pasted from
 *     Word, an em dash, an emoji — switches the whole message to UCS-2 and
 *     the limit drops from 160 to 70. A 150-character message that looked
 *     like one SMS becomes three.
 *
 *   • Once a message needs more than one part, each part carries a 7-byte
 *     header, so the limit per part falls to 153 (GSM-7) or 67 (UCS-2). A
 *     320-character message is three parts, not two.
 *
 * NextSMS bills per part. A parish sending to 1,058 members is paying for
 * every one of them, so the number shown before sending has to be the number
 * on the bill.
 *
 * ⚠ THIS FILE IS A COPY OF config/smsSegments.js, which is the original.
 *   The browser counts as the user types; the server counts again before it
 *   sends, and the two numbers have to agree or the box says one SMS and the
 *   bill says two. Everything above the exports is byte-identical in both
 *   files and smoke/smstemplates.js fails if it drifts. Edit config/, then
 *   copy it here and change only the export line.
 */

/** The GSM 03.38 basic alphabet. One septet each. */
const GSM7_BASIC =
  '@£$¥èéùìòÇ\nØø\rÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ !"#¤%&\'()*+,-./0123456789:;<=>?' +
  '¡ABCDEFGHIJKLMNOPQRSTUVWXYZÄÖÑÜ§¿abcdefghijklmnopqrstuvwxyzäöñüà';

/** The extension table. Each of these costs TWO septets, not one. */
const GSM7_EXTENDED = '^{}\\[~]|€';

const BASIC_SET    = new Set([...GSM7_BASIC]);
const EXTENDED_SET = new Set([...GSM7_EXTENDED]);

/**
 * Can this text be sent as GSM-7 at all?
 * One stray character is enough to force UCS-2 for the whole message.
 */
function isGsm7(text) {
  for (const ch of String(text ?? '')) {
    if (!BASIC_SET.has(ch) && !EXTENDED_SET.has(ch)) return false;
  }
  return true;
}

/** Every character that forced UCS-2, de-duplicated, in the order found. */
function nonGsmCharacters(text) {
  const out = [];
  const seen = new Set();
  for (const ch of String(text ?? '')) {
    if (BASIC_SET.has(ch) || EXTENDED_SET.has(ch)) continue;
    if (seen.has(ch)) continue;
    seen.add(ch);
    out.push(ch);
  }
  return out;
}

/**
 * Billable length in encoding units.
 *
 * GSM-7: one per character, two for an extension character.
 * UCS-2: one per UTF-16 code unit — so an emoji outside the BMP costs two,
 *        which is why this counts units rather than code points.
 */
function billableLength(text) {
  const s = String(text ?? '');
  if (!isGsm7(s)) return s.length;          // .length IS the UTF-16 unit count
  let n = 0;
  for (const ch of s) n += EXTENDED_SET.has(ch) ? 2 : 1;
  return n;
}

/**
 * What one message will cost.
 *
 * @param   {string} text
 * @returns {{ encoding: 'GSM-7'|'UCS-2', characters: number, units: number,
 *             segments: number, perSegment: number, remaining: number,
 *             nonGsm: string[] }}
 *
 * `remaining` is how many more characters fit before the count goes up —
 * the number worth putting next to the box, because it is the one that
 * tells someone to cut a sentence.
 */
function segmentsFor(text) {
  const s      = String(text ?? '');
  const gsm    = isGsm7(s);
  const units  = billableLength(s);
  const single = gsm ? 160 : 70;
  const multi  = gsm ? 153 : 67;

  // An empty message is zero segments, not one. Nothing is sent and nothing
  // is billed — and showing "1" would suggest otherwise.
  if (units === 0) {
    return { encoding: gsm ? 'GSM-7' : 'UCS-2', characters: 0, units: 0,
             segments: 0, perSegment: single, remaining: single, nonGsm: [] };
  }

  const segments   = units <= single ? 1 : Math.ceil(units / multi);
  const perSegment = segments === 1 ? single : multi;
  const remaining  = segments * perSegment - units;

  return {
    encoding:   gsm ? 'GSM-7' : 'UCS-2',
    characters: [...s].length,
    units,
    segments,
    perSegment,
    remaining,
    nonGsm:     gsm ? [] : nonGsmCharacters(s),
  };
}

export {
  GSM7_BASIC, GSM7_EXTENDED,
  isGsm7, nonGsmCharacters, billableLength, segmentsFor,
};