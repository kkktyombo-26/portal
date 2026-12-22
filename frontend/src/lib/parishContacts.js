/**
 * lib/parishContacts.js
 * ─────────────────────
 * Who to ring when the portal will not let somebody in.
 * Ref: BSS-KKKT-2026-067
 *
 * ⚠ ONE PLACE, ON PURPOSE. These numbers are shown on the sign-in and
 *   registration screens, and they will change — a committee member changes
 *   their line, somebody leaves Tehama. Scattered through markup that is three
 *   edits and one of them gets missed; here it is one.
 *
 * ⚠ THESE ARE TEHAMA'S NUMBERS, NOT THE PARISH OFFICE LINE. Tehama is the
 *   committee that runs this system, so they are the people who can actually
 *   fix a sign-in problem. Somebody who needs their RECORDED NUMBER changed,
 *   or who needs adding to the register, is doing parish-office business and
 *   should be sent there; these numbers are for "the system will not let me
 *   in", which is a different problem.
 *
 * ⚠ HOW THESE WERE CAPTURED, WHICH BEARS ON TRUSTING THEM. They were read out
 *   one at a time over a voice call and transcribed. The second was spoken as
 *   "0766 double three ten ten" and the third was prefaced "the start number
 *   is". Each was read back and not corrected, but they were never confirmed
 *   as a set. So: CHECK THEM AGAINST THE COMMITTEE LIST BEFORE THIS GOES IN
 *   FRONT OF THE PARISH. A wrong digit here is a member ringing a stranger.
 *
 * No connector or config in this repo holds parish contact numbers — grep for
 * 0745, CONTACT or parish_phone and this file is the only hit — so this is a
 * new home rather than a duplicate of one.
 */

/**
 * Stored exactly as they are to be dialled and displayed.
 *
 * `tel` is what the link uses: +255 form, no spaces, because a dialler is not
 * required to cope with either. `display` is what a person reads, grouped the
 * way Tanzanian numbers are written.
 *
 * @type {ReadonlyArray<{ display: string, tel: string }>}
 */
export const TEHAMA_SUPPORT = Object.freeze([
  { display: '0745 787 370', tel: '+255745787370' },
  { display: '0766 331 010', tel: '+255766331010' },
  { display: '0617 833 806', tel: '+255617833806' },
]);

/**
 * A `tel:` href for one of the entries above.
 *
 * ⚠ Takes the entry, not a raw string, so a screen cannot hand this a number
 *   it typed out itself — which is how the list stops being the one place.
 */
export const telHref = (contact) => `tel:${contact.tel}`;