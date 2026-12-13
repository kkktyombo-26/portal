/**
 * config/memberMessages.js
 * ────────────────────────
 * The messages the parish sends its members from the register.
 * Ref: BSS-KKKT-2026-046
 *
 * Fixed in code, for the same reason config/smsTemplates.js is: wording that
 * goes out over a channel with no recall, to as many as three hundred people
 * at once, is not something to leave editable behind a form. The SENDER can
 * still rewrite the text before it goes, and that edit is recorded with the
 * send.
 *
 * ⚠ THESE ARE NOT THE PLEDGE TEMPLATES.
 *
 * config/smsTemplates.js quotes a member's own money and is gated on
 * uwakili:delete. These are parish notices gated on usajili:write, and they
 * must never carry a figure from anybody's pledge record — a reminder about
 * Sunday's service is not the place a member learns their balance.
 *
 * The voice follows the pledge templates and the import notifier: same
 * greeting, same sign-off. A member should not be able to tell which screen a
 * message came from.
 */

const { segmentsFor } = require('./smsSegments');

/** "ABRAHAM PATRICK SIMAE" → "Abraham". Shouting at someone is not a greeting. */
function firstName(full) {
  const first = String(full ?? '').trim().split(/\s+/)[0] ?? '';
  if (!first) return '';
  return first.charAt(0).toUpperCase() + first.slice(1).toLowerCase();
}

const SIGN_OFF = 'KKKT DMP Yombo.';

/**
 * ⚠ THE GREETING IS PER-RECIPIENT, SO THE TEXT IS TOO.
 *
 * A bulk send is not one message repeated: each one is composed for its
 * reader, which means the segment count can differ between them — "Habari
 * Yohana," and "Habari Mwanaidi," are not the same length, and a message
 * sitting on 160 characters will bill as one part for some people and two for
 * others. The preview counts EVERY recipient's own text rather than
 * multiplying one estimate, because the estimate is what gets quoted to the
 * treasurer.
 */
const GREETING_TOKEN = '{jina}';

/**
 * Substitute what we know about one member into a body written once.
 *
 * Unknown tokens are left visible rather than blanked: a sender who typed
 * {tarehe} and sees {tarehe} in the preview has been told something, where an
 * empty gap reads as finished copy.
 */
function render(body, member) {
  return String(body ?? '').replace(/\{(\w+)\}/g, (match, key) => {
    switch (key) {
      case 'jina':    return firstName(member?.full_name) || 'ndugu';
      case 'jina_kamili': return member?.full_name ?? match;
      case 'jumuiya': return member?.jumuiya ?? match;
      case 'ahadi':   return member?.ahadi_number ?? match;
      default:        return match;
    }
  });
}

/**
 * The templates.
 *
 * `build` takes the fields the sender filled in and returns the body, with
 * {jina} still in it — the per-recipient substitution happens later, once per
 * reader. Empty fields are dropped rather than printed as blanks.
 */
const TEMPLATES = {

  meeting: {
    id:       'meeting',
    label_sw: 'Taarifa ya kikao au ibada',
    label_en: 'Meeting or service reminder',
    /**
     * @param {Object} f
     * @param {string} f.what   what is happening
     * @param {string} f.when   date, in the sender's own words
     * @param {string} f.time   start time
     * @param {string} f.where  the place
     * @param {string} f.note   anything else
     */
    fields: [
      { key: 'what',  label_sw: 'Tukio',          label_en: 'What',     placeholder: 'Ibada ya Jumapili / Kikao cha Halmashauri', required: true },
      { key: 'when',  label_sw: 'Tarehe',         label_en: 'When',     placeholder: 'Jumapili, 21 Desemba 2026', required: true },
      { key: 'time',  label_sw: 'Saa',            label_en: 'Time',     placeholder: '9:00 asubuhi' },
      { key: 'where', label_sw: 'Mahali',         label_en: 'Where',    placeholder: 'Kanisa Kuu' },
      { key: 'note',  label_sw: 'Maelezo ya ziada', label_en: 'Note',   placeholder: 'Tafadhali fika mapema' },
    ],
    build: (f = {}) => {
      const lines = [`Habari ${GREETING_TOKEN},`];
      const what  = String(f.what  ?? '').trim();
      const when  = String(f.when  ?? '').trim();
      const time  = String(f.time  ?? '').trim();
      const where = String(f.where ?? '').trim();
      const note  = String(f.note  ?? '').trim();

      // One sentence, not a list of labels — "Tukio: X / Tarehe: Y" reads
      // like a form and a member reads a sentence.
      //
      // ⚠ Joined with commas and "katika", not with bare spaces. The first
      //   version ran the fields together and produced
      //   "Unakaribishwa ibada ya Jumapili Jumapili, 21 Desemba" — the parts
      //   collided because the sender's own words already carried the day.
      //   Commas keep each piece its own clause whatever they type in it.
      const parts = [what && `katika ${what}`, when, time && `saa ${time}`, where]
        .filter(Boolean);
      lines.push(parts.length ? `Unakaribishwa ${parts.join(', ')}.` : 'Unakaribishwa.');

      if (note) lines.push(note);
      lines.push(SIGN_OFF);
      return lines.join('\n');
    },
  },

  /**
   * Nothing but the greeting and the sign-off.
   *
   * Here so a message the other template does not cover still arrives looking
   * like it came from the parish, rather than as a bare sentence from an
   * unknown sender ID.
   */
  blank: {
    id:       'blank',
    label_sw: 'Ujumbe wangu',
    label_en: 'Write my own',
    fields:   [],
    build:    () => `Habari ${GREETING_TOKEN},\n\n${SIGN_OFF}`,
  },
};

const TEMPLATE_IDS = Object.keys(TEMPLATES);

/** The list the picker draws, with each template's fields. */
function listTemplates() {
  return TEMPLATE_IDS.map(id => ({
    id,
    label_sw: TEMPLATES[id].label_sw,
    label_en: TEMPLATES[id].label_en,
    fields:   TEMPLATES[id].fields,
    body:     TEMPLATES[id].build({}),
  }));
}

/** @throws when the id is unknown — a silent fallback would send the wrong thing. */
function buildBody(id, fields) {
  const tpl = TEMPLATES[id];
  if (!tpl) throw new Error(`Unknown template "${id}". Known: ${TEMPLATE_IDS.join(', ')}.`);
  return tpl.build(fields || {});
}

/**
 * What a whole send will cost, counted per recipient.
 *
 * @returns {{ parts: number, longest: number, perRecipient: Array }}
 */
function billFor(body, members) {
  let parts = 0, longest = 0;
  const perRecipient = members.map(m => {
    const text = render(body, m);
    const b    = segmentsFor(text);
    parts  += b.segments;
    longest = Math.max(longest, b.segments);
    return { id: m.id, text, segments: b.segments, encoding: b.encoding, characters: b.characters };
  });
  return { parts, longest, perRecipient };
}

module.exports = {
  TEMPLATES, TEMPLATE_IDS, GREETING_TOKEN, SIGN_OFF,
  firstName, render, listTemplates, buildBody, billFor,
};