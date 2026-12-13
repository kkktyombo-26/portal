/**
 * config/smsTemplates.js
 * ──────────────────────
 * The messages the parish sends a member about their own pledges.
 * Ref: BSS-KKKT-2026-041
 *
 * Fixed in code on purpose. Wording that quotes somebody's money and goes out
 * over a channel with no recall is not something to leave editable behind a
 * form — a typo in a stored template reaches a thousand people before anyone
 * notices. Changing one here is a deploy, which is the right amount of
 * friction. The SENDER can still edit the text before it goes; that edit is
 * recorded against the send, so the exact words are recoverable afterwards.
 *
 * The voice follows controllers/pledgeImportController.js, which already
 * messages this parish — same greeting, same `/=` money, same sign-off. A
 * member should not be able to tell which screen a message came from.
 *
 * ⚠ These render from v_pledge_summary rows and nothing else. Do not reach
 *   for another table to "enrich" a message: the view is the one place the
 *   placeholder and staged-amount rules are already correct, and a second
 *   source would quote a figure the Pledges tab does not show.
 */

const { segmentsFor } = require('./smsSegments');

/** 1234000 → "1,234,000". Matches the import notifier's `money`. */
function money(n) {
  return Number(n ?? 0).toLocaleString('en-US');
}

/** "ABRAHAM PATRICK SIMAE" → "Abraham". Shouting at someone is not a greeting. */
function firstName(full) {
  const first = String(full ?? '').trim().split(/\s+/)[0] ?? '';
  if (!first) return '';
  return first.charAt(0).toUpperCase() + first.slice(1).toLowerCase();
}

/**
 * Turn this member's v_pledge_summary rows into the one shape every template
 * reads.
 *
 * @param {Array<Object>} rows        rows for ONE member
 * @param {Object}        [opts]
 * @param {number}        [opts.year]        keep only this campaign year
 * @param {number}        [opts.campaignId]  narrow to one campaign
 */
function buildContext(rows = [], { year, campaignId } = {}) {
  let list = Array.isArray(rows) ? rows.slice() : [];

  if (year != null) {
    list = list.filter(r => Number(r.campaign_year ?? r.pledge_year) === Number(year));
  }
  if (campaignId != null && campaignId !== '') {
    list = list.filter(r => String(r.campaign_id) === String(campaignId));
  }

  // A rejected pledge is not a commitment and must never be quoted at
  // somebody as one.
  list = list.filter(r => r.pledge_status !== 'rejected');

  const lines = list.map(r => {
    const placeholder = Number(r.is_placeholder) === 1;
    const pledged     = placeholder ? 0 : Number(r.annual_amount ?? 0);
    const paid        = Number(r.total_paid ?? 0);
    return {
      campaign:    r.campaign_name ?? '—',
      year:        Number(r.campaign_year ?? r.pledge_year) || null,
      pledged,
      paid,
      // balance_due comes from the view, which already excludes staged and
      // unconfirmed money. Recomputing it here would quietly disagree.
      balance:     Number(r.balance_due ?? Math.max(0, pledged - paid)),
      placeholder,
      // A figure from an import that Fedha has not authorised. It is NOT the
      // member's pledge yet, so no template may quote it.
      staged:      r.staged_amount == null ? null : Number(r.staged_amount),
      fulfilled:   Number(r.is_fulfilled) === 1 || Number(r.balance_due ?? 1) === 0,
    };
  });

  const stated = lines.filter(l => !l.placeholder);

  const first = rows[0] ?? {};
  return {
    name:          first.member_name ?? '',
    firstName:     firstName(first.member_name),
    ahadiNumber:   first.ahadi_number ?? '',
    phone:         first.member_phone ?? '',
    year:          year ?? (lines[0]?.year ?? null),
    lines,
    stated,
    placeholders:  lines.filter(l => l.placeholder),
    total:         stated.reduce((s, l) => s + l.pledged, 0),
    paid:          lines.reduce((s, l) => s + l.paid, 0),
    balance:       stated.reduce((s, l) => s + l.balance, 0),
    hasPayments:   lines.some(l => l.paid > 0),
    allFulfilled:  stated.length > 0 && stated.every(l => l.fulfilled),
    anyOwing:      stated.some(l => l.balance > 0),
  };
}

const SIGN_OFF      = 'KKKT DMP Yombo. Asante kwa moyo wako.';
const SIGN_OFF_PLAIN = 'KKKT DMP Yombo.';

/** "Habari Abraham," — or just "Habari," when the register has no usable name. */
const greeting = (ctx) => (ctx.firstName ? `Habari ${ctx.firstName},` : 'Habari,');

/** "(namba 1335)" — left out entirely when the member has no pledge number. */
const numbered = (ctx) => (ctx.ahadiNumber ? ` (namba ${ctx.ahadiNumber})` : '');

const oneLine = (l) =>
  l.balance === 0
    ? `${l.campaign}: ${money(l.pledged)}/= IMEKAMILIKA`
    : `${l.campaign}: ahadi ${money(l.pledged)}/=, umelipa ${money(l.paid)}/=, baki ${money(l.balance)}/=`;

/**
 * The JUMLA line, totalled over the lines ACTUALLY PRINTED — not over every
 * pledge the member holds.
 *
 * ⚠ It used to total ctx.stated regardless. The balance reminder prints only
 *   the campaigns still owing, so a member with one outstanding pledge of
 *   80,000 and one completed pledge of 200,000 read:
 *
 *     AHADI 2026: ahadi 120,000/=, umelipa 40,000/=, baki 80,000/=
 *     JUMLA: ahadi 320,000/=, umelipa 240,000/=, baki 80,000/=
 *
 *   The figures were each true and the sum did not follow from the line above
 *   it. Somebody asked to pay a balance should be able to add up the message
 *   they were sent.
 */
const totalLine = (shown) =>
  shown.length > 1
    ? `\nJUMLA: ahadi ${money(shown.reduce((s, l) => s + l.pledged, 0))}/=` +
      `, umelipa ${money(shown.reduce((s, l) => s + l.paid, 0))}/=` +
      `, baki ${money(shown.reduce((s, l) => s + l.balance, 0))}/=`
    : '';

/**
 * The templates.
 *
 * `applies` decides whether the option is offered at all. A "thank you for
 * your payment" against a member who has paid nothing is worse than no
 * template — so the picker shows only what the member's own rows support.
 */
const TEMPLATES = {

  balance: {
    id:       'balance',
    label_sw: 'Salio la ahadi',
    label_en: 'Outstanding balance',
    applies:  (ctx) => ctx.stated.some(l => l.balance > 0),
    render:   (ctx) => {
      const owing = ctx.stated.filter(l => l.balance > 0);
      return [
        greeting(ctx),
        `Ahadi zako ${ctx.year ?? ''}`.trim() + `${numbered(ctx)}:`,
        ...owing.map(oneLine),
      ].join('\n') + totalLine(owing) + `\n${SIGN_OFF}`;
    },
  },

  statement: {
    id:       'statement',
    label_sw: 'Taarifa kamili',
    label_en: 'Full statement',
    applies:  (ctx) => ctx.stated.length > 0,
    render:   (ctx) => [
      greeting(ctx),
      `Ahadi zako ${ctx.year ?? ''}`.trim() + `${numbered(ctx)}:`,
      ...ctx.stated.map(oneLine),
    ].join('\n') + totalLine(ctx.stated) + `\n${SIGN_OFF}`,
  },

  thanks: {
    id:       'thanks',
    label_sw: 'Shukrani kwa malipo',
    label_en: 'Thank you for payment',
    applies:  (ctx) => ctx.hasPayments,
    render:   (ctx) => {
      const paidLines = ctx.lines.filter(l => l.paid > 0);
      const body = ctx.allFulfilled
        ? `Ahadi yako imekamilika. Mungu akubariki.`
        : `Baki ni ${money(ctx.balance)}/=.`;
      return [
        greeting(ctx),
        `Tumepokea malipo yako ya ahadi ${ctx.year ?? ''}`.trim() + `${numbered(ctx)}:`,
        ...paidLines.map(l => `${l.campaign}: umelipa ${money(l.paid)}/=`),
        body,
        SIGN_OFF,
      ].join('\n');
    },
  },

  no_amount: {
    id:       'no_amount',
    label_sw: 'Hujaweka kiasi',
    label_en: 'No amount stated',
    applies:  (ctx) => ctx.placeholders.length > 0,
    render:   (ctx) => [
      greeting(ctx),
      `Umeandikishwa katika ahadi zifuatazo za ${ctx.year ?? ''}`.trim() + `${numbered(ctx)}, lakini bado hujaweka kiasi:`,
      ...ctx.placeholders.map(l => `- ${l.campaign}`),
      'Tafadhali wasiliana na Fedha na Mipango ili kuweka ahadi yako.',
      SIGN_OFF_PLAIN,
    ].join('\n'),
  },

  /**
   * Nothing but the greeting and the sign-off.
   *
   * Here so a free-typed message still arrives looking like it came from the
   * parish. Without it, somebody wanting to say something the other four do
   * not cover would clear the box and send a bare sentence from an unknown
   * sender ID.
   */
  blank: {
    id:       'blank',
    label_sw: 'Ujumbe wangu',
    label_en: 'Write my own',
    applies:  () => true,
    render:   (ctx) => `${greeting(ctx)}\n\n${SIGN_OFF_PLAIN}`,
  },
};

const TEMPLATE_IDS = Object.keys(TEMPLATES);

/** Which templates this member's rows actually support, in display order. */
function listTemplates(ctx) {
  return TEMPLATE_IDS
    .filter(id => TEMPLATES[id].applies(ctx))
    .map(id => ({
      id,
      label_sw: TEMPLATES[id].label_sw,
      label_en: TEMPLATES[id].label_en,
      text:     TEMPLATES[id].render(ctx),
    }))
    .map(t => ({ ...t, ...pick(segmentsFor(t.text)) }));
}

/** Just the billing-relevant fields; the rest is noise over the wire. */
function pick(s) {
  return { characters: s.characters, segments: s.segments, encoding: s.encoding };
}

/**
 * @throws when the id is unknown — a silent fallback to another template
 * would send the wrong message rather than failing.
 */
function renderTemplate(id, ctx) {
  const tpl = TEMPLATES[id];
  if (!tpl) throw new Error(`Unknown SMS template "${id}". Known: ${TEMPLATE_IDS.join(', ')}.`);
  return tpl.render(ctx);
}

module.exports = {
  TEMPLATES, TEMPLATE_IDS,
  money, firstName, buildContext, listTemplates, renderTemplate,
  SIGN_OFF, SIGN_OFF_PLAIN,
};