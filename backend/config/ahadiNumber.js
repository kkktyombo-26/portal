/**
 * config/ahadiNumber.js
 * ─────────────────────
 * The one place that decides what an ahadi number is.
 * Ref: BSS-KKKT-2026-005
 *
 * The parish's pledge number is A PLAIN NUMBER. It is stored in
 * users.ahadi_number as VARCHAR(32) with a UNIQUE index, which means the
 * database compares it as TEXT, not as a number — and that is the whole
 * problem this file exists to solve:
 *
 *     '0421'  ≠  '421'  ≠  ' 421'
 *
 * Three different strings, one pledge. Without canonicalisation an elder who
 * types 421 gets "not found" for a member stored as 0421, and the UNIQUE
 * index happily accepts both as two separate members. On a register keyed by
 * a number people read off a printed card, that is a question of when, not if.
 *
 * So every path that writes or looks up an ahadi number goes through
 * canonical() first: the register holds one spelling, and any spelling of the
 * same number finds it.
 *
 * ── The one decision worth revisiting ───────────────────────────────────────
 * canonical() STRIPS LEADING ZEROS: '0421' is stored as '421'. That makes
 * 421 and 0421 the same pledge, which is what "a plain number" means.
 *
 * If the parish's cards are printed fixed-width — if 0421 is the number and
 * 421 is a different one — this is wrong and you want the opposite: pad to a
 * fixed width instead of stripping. Change WIDTH below from null to 4 and
 * canonical() pads rather than strips. Both directions are a one-line change
 * here and nowhere else; what you must not do is leave it unnormalised, which
 * is where we started.
 *
 * For display, format() pads to DISPLAY_WIDTH without changing what is
 * stored, so a register that likes to SHOW 0421 can do so while matching on
 * 421.
 */

/** Set to a number to pad instead of strip. null = strip leading zeros. */
const WIDTH = null;

/** Zero-pad for display only. null = show exactly what is stored. */
const DISPLAY_WIDTH = null;

/** Longest value users.ahadi_number can hold. */
const MAX_DIGITS = 32;

/**
 * Is this a well-formed ahadi number as typed?
 * Digits only, at least one, not longer than the column, and not zero.
 *
 * Rejecting 0 is deliberate: a register does not issue pledge number zero,
 * and '0' is what an empty or mis-parsed spreadsheet cell becomes.
 */
function isValid(input) {
  const s = String(input ?? '').trim();
  if (!/^[0-9]{1,32}$/.test(s)) return false;
  if (/^0+$/.test(s)) return false;
  return true;
}

/**
 * The single stored spelling of a number.
 * Returns null for anything that is not a valid ahadi number, so a caller
 * that forgets to validate stores NULL rather than junk.
 *
 * @param {string|number} input
 * @returns {string|null}
 */
function canonical(input) {
  const s = String(input ?? '').trim();
  if (!isValid(s)) return null;

  const stripped = s.replace(/^0+/, '');
  if (WIDTH == null) return stripped;
  return stripped.padStart(WIDTH, '0').slice(-MAX_DIGITS);
}

/**
 * How the number is shown. Never use this to compare or store.
 * @param {string|number} stored
 */
function format(stored) {
  const s = String(stored ?? '').trim();
  if (!s) return '';
  if (DISPLAY_WIDTH == null) return s;
  return s.padStart(DISPLAY_WIDTH, '0');
}

/**
 * The message shown when a number is rejected. One wording, both languages,
 * used by every validator so the parish never sees two different complaints
 * about the same mistake.
 */
const INVALID_MESSAGE =
  'Namba ya ahadi ni tarakimu tu (mf. 421). / An ahadi number is digits only (e.g. 421).';

/** express-validator custom() predicate for an optional field. */
const validatorOptional = (value) =>
  value === undefined || value === null || value === '' || isValid(value);

module.exports = {
  isValid,
  canonical,
  format,
  validatorOptional,
  INVALID_MESSAGE,
  MAX_DIGITS,
  WIDTH,
  DISPLAY_WIDTH,
};