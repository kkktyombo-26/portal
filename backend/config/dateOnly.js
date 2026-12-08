/**
 * config/dateOnly.js
 * ──────────────────
 * One rule for turning whatever the browser sent into what a MySQL DATE
 * column accepts.
 * Ref: BSS-KKKT-2026-016
 *
 * WHAT WENT WRONG
 * ───────────────
 *   Incorrect date value: '1991-12-10T00:00:00.000Z' for column 'date_of_birth'
 *
 * A DATE column takes 'YYYY-MM-DD'. It does not take an ISO timestamp, and
 * it does not round one down — it refuses the whole statement.
 *
 * The value is a round trip. mysql2 hands a DATE back as a JS Date, Express
 * serialises that to an ISO string in the JSON, the profile screen puts it
 * straight into its form state, and posts it back untouched on the next
 * save. Nobody typed it and nobody edited it.
 *
 * That is why it was so damaging. The date did not have to be CHANGED for
 * the save to fail: merely having been loaded was enough. A member
 * correcting their phone number posted their unmodified date of birth
 * beside it, MySQL refused the statement, and the entire update was lost —
 * phone and all — as a 500 with no explanation. Anyone with a date on file
 * could not edit their profile at all.
 *
 * WHERE THIS BELONGS
 * ──────────────────
 * Here, and also in the pool. Normalising on write stops the 500; setting
 * `dateStrings: true` on the mysql2 pool in config/db.js would stop the ISO
 * string ever being created, which is the actual cause. That change is not
 * made here because it alters every read in the system at once and other
 * code may be relying on getting a Date object — it wants its own pass.
 *
 * ONE DAY OUT
 * ───────────
 * The leading date of the string is taken as written. For a timestamp at
 * midnight UTC — which is what a DATE round trip produces on a UTC server,
 * and Render runs UTC — that is exactly right.
 *
 * It would be wrong by a day if the server ran in EAT and the driver built
 * the Date in local time: 1991-12-10 would come back as
 * '1991-12-09T21:00:00.000Z' and this would store the 9th. The pool fix
 * closes that off for good. Until then, a server moved off UTC would start
 * shifting birthdays by one day, silently, and nothing here would catch it.
 */

/** Columns that are MySQL DATE and must never receive a timestamp. */
const DATE_FIELDS = new Set([
  'date_of_birth',
  'marriage_date',
  'baptism_date',
  'confirmation_date',
  'member_since',
  'signed_date',
  'payment_date',
]);

/**
 * @returns {string}    'YYYY-MM-DD'
 * @returns {null}      the field was sent empty — a deliberate clearing
 * @returns {undefined} the field was not sent — leave it alone
 * @returns {false}     there is something there and it is not a date
 *
 * false rather than null on purpose. Writing NULL for an unreadable value
 * would erase a date on file because the browser sent something odd, and
 * the save would report success. The caller turns false into a 400.
 */
function toDateOnly(value) {
  if (value === undefined) return undefined;
  if (value === null) return null;

  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? false : value.toISOString().slice(0, 10);
  }

  const s = String(value).trim();
  if (s === '') return null;

  // 'YYYY-MM-DD', or anything beginning with it: an ISO timestamp, a
  // 'YYYY-MM-DD HH:MM:SS', a date with a trailing zone.
  const m = s.match(/^(\d{4})-(\d{2})-(\d{2})(?:[T ].*)?$/);
  if (!m) return false;

  const [, y, mo, d] = m;
  const month = Number(mo);
  const day = Number(d);
  if (month < 1 || month > 12 || day < 1 || day > 31) return false;

  return `${y}-${mo}-${d}`;
}

/**
 * Normalise every date field in a request body.
 *
 * Returns a COPY — req.body is not mutated, so an error handler or a later
 * middleware still sees what the client actually sent.
 *
 * @returns {{ body: object, invalid: string[] }}
 */
function normaliseDates(input) {
  const body = { ...(input || {}) };
  const invalid = [];

  for (const field of DATE_FIELDS) {
    if (!(field in body)) continue;
    const v = toDateOnly(body[field]);
    if (v === false) { invalid.push(field); continue; }
    if (v === undefined) continue;
    body[field] = v;
  }

  return { body, invalid };
}

/** The 400 a caller should send when normaliseDates reports invalid fields. */
function invalidDateResponse(invalid) {
  return {
    success: false,
    code: 'DATE_INVALID',
    message: invalid.length === 1
      ? `${invalid[0]} is not a valid date. Use YYYY-MM-DD.`
      : `These are not valid dates: ${invalid.join(', ')}. Use YYYY-MM-DD.`,
    fields: invalid,
  };
}

module.exports = { DATE_FIELDS, toDateOnly, normaliseDates, invalidDateResponse };