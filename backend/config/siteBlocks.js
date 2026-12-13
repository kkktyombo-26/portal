// config/siteBlocks.js
// ─────────────────────────────────────────────────────────────────────────────
// The shape of every editable block on the public landing page.
// Ref: BSS-KKKT-2026-035
//
// ⚠ WHY THIS FILE EXISTS
// The content editor used to edit four blocks — hero, mission, events_preview,
// join_cta — that app/page.jsx never reads. Measured against the landing page,
// it reads seven, and none of them are those four:
//
//     gallery_slides, hero_slides, pastor_hours, schedule, staff,
//     translations_en, translations_sw
//
// So a save in the editor changed nothing a visitor could see, and three of
// the editor's four "deployed" anchors (#mission, #matukio, #jiunge) pointed
// at ids the page does not have. The editor now edits these seven, and this
// file is the one description of them: the server validates against it and
// the editor draws its fields from it, so the two cannot drift.
//
// Field kinds
//   text   a single line
//   rich   longer prose, still plain text
//   url    http(s), a /path, a #anchor, mailto:, tel: — checked, because
//          these end up in href and src on a public page
//   bool   true / false
//   day    one of the seven dayKey values the page looks up in t.days — a
//          value outside them renders as `undefined` on the live site
//   lines  a short list of strings (the hero's title lines)
//   cta    { label, labelSw, href, external } — a button
// ─────────────────────────────────────────────────────────────────────────────

const DAY_KEYS = [
  'sunday', 'monday', 'tuesday', 'wednesday',
  'thursday', 'friday', 'saturday',
];

/**
 * The day names the landing page shows, so the editor's preview can draw a
 * schedule row the way a visitor sees it.
 *
 * ⚠ The page takes these from t.days, which the translation overlay may
 * replace. These are the built-in defaults — the preview says so rather than
 * pretending to know what an overlay will do.
 */
const DAY_LABELS = {
  sunday:    { en: 'Sunday',    sw: 'Jumapili' },
  monday:    { en: 'Monday',    sw: 'Jumatatu' },
  tuesday:   { en: 'Tuesday',   sw: 'Jumanne'  },
  wednesday: { en: 'Wednesday', sw: 'Jumatano' },
  thursday:  { en: 'Thursday',  sw: 'Alhamisi' },
  friday:    { en: 'Friday',    sw: 'Ijumaa'   },
  saturday:  { en: 'Saturday',  sw: 'Jumamosi' },
};

/**
 * Keys of T in app/page.jsx that are NOT plain strings. An overlay that
 * replaces one of these with a string takes the page down: it renders
 * t.days[dayKey] and t.portal_features.map(...).
 */
const TRANSLATION_SHAPES = {
  days:            'days',      // object of the seven dayKey → label
  portal_features: 'list',      // array of short strings
};

const BLOCKS = {
  // ── The rotating banner ────────────────────────────────────────────────
  hero_slides: {
    kind: 'list',
    max: 10,
    anchor: '/#home',
    labelEn: 'Hero slides',
    labelSw: 'Bango Kuu',
    item: [
      { key: 'id',        kind: 'slug', max: 40,  labelEn: 'Slide id',            labelSw: 'Kitambulisho' },
      { key: 'bg',        kind: 'url',  max: 2000, labelEn: 'Background image',   labelSw: 'Picha ya nyuma', image: true },
      { key: 'tagEn',     kind: 'text', max: 80,  labelEn: 'Eyebrow (English)',   labelSw: 'Kichwa kidogo (Kiingereza)' },
      { key: 'tagSw',     kind: 'text', max: 80,  labelEn: 'Eyebrow (Swahili)',   labelSw: 'Kichwa kidogo (Kiswahili)' },
      { key: 'titleLines',  kind: 'lines', max: 3, lineMax: 40,
                                                   labelEn: 'Title lines (English)', labelSw: 'Mistari ya kichwa (Kiingereza)' },
      // Two of the four slides built into the page have different titles per
      // language — WATCH US / ONLINE against TAZAMA / MTANDAONI. Without
      // this the Swahili site would show the English title.
      { key: 'titleLinesSw', kind: 'lines', max: 3, lineMax: 40,
                                                   labelEn: 'Title lines (Swahili)', labelSw: 'Mistari ya kichwa (Kiswahili)' },
      { key: 'subEn',     kind: 'rich', max: 400, labelEn: 'Subtitle (English)',  labelSw: 'Maelezo (Kiingereza)' },
      { key: 'subSw',     kind: 'rich', max: 400, labelEn: 'Subtitle (Swahili)',  labelSw: 'Maelezo (Kiswahili)' },
      { key: 'cta',       kind: 'cta',             labelEn: 'Primary button',     labelSw: 'Kitufe cha kwanza' },
      { key: 'ctaAlt',    kind: 'cta',             labelEn: 'Second button',      labelSw: 'Kitufe cha pili' },
      { key: 'isEaster',  kind: 'bool',            labelEn: 'Show countdown',     labelSw: 'Onyesha hesabu' },
      { key: 'isDigital', kind: 'bool',            labelEn: 'Show social handles',labelSw: 'Onyesha mitandao' },
    ],
  },

  // ── Photo carousel ─────────────────────────────────────────────────────
  gallery_slides: {
    kind: 'list',
    max: 24,
    anchor: '/#carousel',
    labelEn: 'Gallery',
    labelSw: 'Picha',
    item: [
      { key: 'url',       kind: 'url',  max: 2000, labelEn: 'Photo', labelSw: 'Picha', image: true, required: true },
      { key: 'captionEn', kind: 'text', max: 120,  labelEn: 'Caption (English)', labelSw: 'Maelezo (Kiingereza)' },
      { key: 'captionSw', kind: 'text', max: 120,  labelEn: 'Caption (Swahili)', labelSw: 'Maelezo (Kiswahili)' },
    ],
  },

  // ── Weekly service timetable ───────────────────────────────────────────
  schedule: {
    kind: 'list',
    max: 40,
    anchor: '/#schedule',
    labelEn: 'Service schedule',
    labelSw: 'Ratiba ya Ibada',
    item: [
      { key: 'dayKey',    kind: 'day',                labelEn: 'Day',  labelSw: 'Siku', required: true },
      { key: 'time',      kind: 'text', max: 40,      labelEn: 'Time', labelSw: 'Saa',  required: true },
      { key: 'serviceEn', kind: 'text', max: 140,     labelEn: 'Service (English)', labelSw: 'Ibada (Kiingereza)' },
      { key: 'serviceSw', kind: 'text', max: 140,     labelEn: 'Service (Swahili)', labelSw: 'Ibada (Kiswahili)' },
      { key: 'highlight', kind: 'bool',               labelEn: 'Main service',      labelSw: 'Ibada kuu' },
    ],
  },

  // ── Pastoral office hours ──────────────────────────────────────────────
  pastor_hours: {
    kind: 'list',
    max: 14,
    anchor: '/#pastor',
    labelEn: 'Pastoral hours',
    labelSw: 'Masaa ya Mchungaji',
    item: [
      { key: 'dayKey', kind: 'day',             labelEn: 'Day', labelSw: 'Siku', required: true },
      { key: 'timeEn', kind: 'text', max: 60,   labelEn: 'Hours (English)', labelSw: 'Masaa (Kiingereza)' },
      { key: 'timeSw', kind: 'text', max: 60,   labelEn: 'Hours (Swahili)', labelSw: 'Masaa (Kiswahili)' },
    ],
  },

  // ── Leadership cards ───────────────────────────────────────────────────
  staff: {
    kind: 'list',
    max: 24,
    anchor: '/#pastor',
    labelEn: 'Leadership',
    labelSw: 'Viongozi',
    item: [
      { key: 'photo',    kind: 'url',  max: 2000, labelEn: 'Photo', labelSw: 'Picha', image: true, required: true },
      { key: 'nameEn',   kind: 'text', max: 120,  labelEn: 'Name (English)', labelSw: 'Jina (Kiingereza)' },
      { key: 'nameSw',   kind: 'text', max: 120,  labelEn: 'Name (Swahili)', labelSw: 'Jina (Kiswahili)' },
      { key: 'roleEn',   kind: 'text', max: 120,  labelEn: 'Role (English)', labelSw: 'Wadhifa (Kiingereza)' },
      { key: 'roleSw',   kind: 'text', max: 120,  labelEn: 'Role (Swahili)', labelSw: 'Wadhifa (Kiswahili)' },
      { key: 'badgeEn',  kind: 'text', max: 40,   labelEn: 'Badge (English)', labelSw: 'Lebo (Kiingereza)' },
      { key: 'badgeSw',  kind: 'text', max: 40,   labelEn: 'Badge (Swahili)', labelSw: 'Lebo (Kiswahili)' },
      { key: 'altEn',    kind: 'text', max: 120,  labelEn: 'Image alt (English)', labelSw: 'Maelezo ya picha (Kiingereza)' },
      { key: 'altSw',    kind: 'text', max: 120,  labelEn: 'Image alt (Swahili)', labelSw: 'Maelezo ya picha (Kiswahili)' },
      { key: 'bio',      kind: 'rich', max: 600,  labelEn: 'Short bio', labelSw: 'Wasifu mfupi' },
      { key: 'featured', kind: 'bool',            labelEn: 'Featured card', labelSw: 'Kadi kuu' },
    ],
  },

  // ── Label overlays ─────────────────────────────────────────────────────
  translations_en: {
    kind: 'map', max: 200, lang: 'en',
    anchor: '/',
    labelEn: 'English labels', labelSw: 'Maneno ya Kiingereza',
  },
  translations_sw: {
    kind: 'map', max: 200, lang: 'sw',
    anchor: '/',
    labelEn: 'Swahili labels', labelSw: 'Maneno ya Kiswahili',
  },
};

const BLOCK_KEYS = Object.keys(BLOCKS);

const BLOCK_SET = new Set(BLOCK_KEYS);
const DAY_SET   = new Set(DAY_KEYS);

// ─── Validation ──────────────────────────────────────────────────────────────
// Used by controllers/siteContentController.js on every PUT, and by
// backend/seed-site-content.js before it writes. Same rules either way.

/**
 * Is this safe to put in an href or a src on the public page?
 *
 * Empty passes — a cleared field is not a bad link. A value carrying any
 * scheme must carry one of four known-safe ones; javascript:, data: and
 * vbscript: are the ones that matter. A value with no scheme must be a
 * site-relative path or a fragment, and `//evil.com` is rejected because a
 * protocol-relative URL leaves the site while looking like a path.
 */
function isSafeHref(value) {
  const t = String(value).trim();
  if (t === '') return true;
  if (/^[a-z][a-z0-9+.-]*:/i.test(t)) {
    return /^(?:https?|mailto|tel):/i.test(t);
  }
  if (t.startsWith('//')) return false;
  return t.startsWith('/') || t.startsWith('#');
}

const UNSAFE_LINK =
  'must be an http(s) address, a path beginning with /, or a #anchor';

// ─── One field ────────────────────────────────────────────────────────────────
/**
 * Clean one field of one row against its spec.
 *
 * Returns { value } to keep it, { skip: true } to leave it out (an empty
 * optional), or { error } to refuse the save. Refusing beats dropping for
 * anything the user typed on purpose: silently discarding a link and
 * reporting "Saved" is how a parish ends up with a button that goes nowhere
 * and no idea why.
 */
function cleanField(spec, raw, where) {
  const at = `${where}${spec.key}`;

  switch (spec.kind) {
    case 'bool':
      if (raw === undefined || raw === null || raw === '') return { skip: true };
      if (typeof raw !== 'boolean') return { error: `${at} must be true or false.` };
      return { value: raw };

    case 'day': {
      const v = String(raw ?? '').trim();
      if (v === '') {
        return spec.required ? { error: `${at} is required.` } : { skip: true };
      }
      if (!DAY_SET.has(v)) {
        return { error: `${at} must be one of ${DAY_KEYS.join(', ')}.` };
      }
      return { value: v };
    }

    case 'slug': {
      const v = String(raw ?? '').trim();
      if (v === '') return { skip: true };
      if (!/^[a-z0-9][a-z0-9_-]*$/i.test(v)) {
        return { error: `${at} may use letters, numbers, - and _ only.` };
      }
      if (v.length > (spec.max ?? 40)) return { error: `${at} is too long.` };
      return { value: v };
    }

    case 'url': {
      const v = String(raw ?? '').trim();
      if (v === '') {
        return spec.required ? { error: `${at} is required.` } : { skip: true };
      }
      if (v.length > (spec.max ?? 2000)) return { error: `${at} is too long.` };
      if (!isSafeHref(v)) return { error: `${at} ${UNSAFE_LINK}.` };
      return { value: v };
    }

    case 'lines': {
      const list = Array.isArray(raw) ? raw : (raw == null || raw === '' ? [] : null);
      if (list === null) return { error: `${at} must be a list of lines.` };
      if (list.length > (spec.max ?? 3)) {
        return { error: `${at} takes at most ${spec.max ?? 3} lines.` };
      }
      const out = [];
      for (const line of list) {
        if (typeof line !== 'string') return { error: `${at} must contain text only.` };
        const v = line.trim();
        if (v === '') continue;
        if (v.length > (spec.lineMax ?? 40)) return { error: `${at} has a line that is too long.` };
        out.push(v);
      }
      return out.length ? { value: out } : { skip: true };
    }

    case 'cta': {
      if (raw === undefined || raw === null || raw === '') return { skip: true };
      if (typeof raw !== 'object' || Array.isArray(raw)) {
        return { error: `${at} must be a button with a label and a link.` };
      }
      const label   = String(raw.label   ?? '').trim();
      const labelSw = String(raw.labelSw ?? '').trim();
      const href    = String(raw.href    ?? '').trim();
      if (label === '' && labelSw === '' && href === '') return { skip: true };
      if (label.length > 80 || labelSw.length > 80) {
        return { error: `${at} label is too long.` };
      }
      if (href.length > 2000) return { error: `${at} link is too long.` };
      if (!isSafeHref(href)) return { error: `${at} link ${UNSAFE_LINK}.` };
      const out = { label, href };
      if (labelSw) out.labelSw = labelSw;
      if (raw.external === true) out.external = true;
      return { value: out };
    }

    case 'text':
    case 'rich':
    default: {
      if (raw === undefined || raw === null) {
        return spec.required ? { error: `${at} is required.` } : { skip: true };
      }
      if (typeof raw !== 'string') return { error: `${at} must be text.` };
      const v = raw.trim();
      if (v === '') {
        return spec.required ? { error: `${at} is required.` } : { skip: true };
      }
      if (v.length > (spec.max ?? 400)) {
        return { error: `${at} is longer than ${spec.max ?? 400} characters.` };
      }
      return { value: v };
    }
  }
}

// ─── A list block ─────────────────────────────────────────────────────────────
function cleanList(key, payload) {
  const block = BLOCKS[key];
  if (!Array.isArray(payload)) {
    return { fatal: `"${key}" expects a list of rows.` };
  }
  if (payload.length > block.max) {
    return { fatal: `"${key}" takes at most ${block.max} rows.` };
  }

  const rows = [];
  const ignored = new Set();
  const errors  = [];

  payload.forEach((row, i) => {
    if (row === null || typeof row !== 'object' || Array.isArray(row)) {
      errors.push(`Row ${i + 1} is not a set of fields.`);
      return;
    }
    const known = new Set(block.item.map(f => f.key));
    for (const field of Object.keys(row)) {
      if (!known.has(field)) ignored.add(field);
    }

    const out = {};
    for (const spec of block.item) {
      const r = cleanField(spec, row[spec.key], `Row ${i + 1}: `);
      if (r.error) { errors.push(r.error); continue; }
      if (r.skip) continue;
      out[spec.key] = r.value;
    }
    rows.push(out);
  });

  return { data: rows, ignored: [...ignored], errors };
}

// ─── A translation overlay ────────────────────────────────────────────────────
/**
 * The overlay is spread over T in app/page.jsx, so a key with the wrong
 * SHAPE is worse than a key with the wrong words. Two keys are not strings
 * and both are dereferenced on render; everything else must be a string.
 */
function cleanMap(key, payload) {
  const block = BLOCKS[key];
  if (payload === null || typeof payload !== 'object' || Array.isArray(payload)) {
    return { fatal: `"${key}" expects a set of label → text pairs.` };
  }

  const entries = Object.entries(payload);
  if (entries.length > block.max) {
    return { fatal: `"${key}" takes at most ${block.max} labels.` };
  }

  const data = {};
  const ignored = [];
  const errors  = [];

  for (const [name, value] of entries) {
    if (!/^[a-z][a-z0-9_]*$/.test(name)) { ignored.push(name); continue; }

    const shape = TRANSLATION_SHAPES[name];

    if (shape === 'days') {
      if (value === null || typeof value !== 'object' || Array.isArray(value)) {
        errors.push('days must name all seven days — the schedule reads t.days[dayKey].');
        continue;
      }
      const given = Object.keys(value);
      const missing = DAY_KEYS.filter(d => !given.includes(d));
      if (missing.length) {
        errors.push(`days is missing ${missing.join(', ')} — the schedule would print "undefined".`);
        continue;
      }
      const bad = DAY_KEYS.find(d => typeof value[d] !== 'string' || !value[d].trim());
      if (bad) { errors.push(`days.${bad} must be text.`); continue; }
      data.days = Object.fromEntries(DAY_KEYS.map(d => [d, value[d].trim()]));
      continue;
    }

    if (shape === 'list') {
      if (!Array.isArray(value)) {
        errors.push(`${name} must be a list — the page maps over it.`);
        continue;
      }
      if (value.length > 8) { errors.push(`${name} takes at most 8 entries.`); continue; }
      if (value.some(v => typeof v !== 'string')) {
        errors.push(`${name} must contain text only.`);
        continue;
      }
      data[name] = value.map(v => v.trim()).filter(Boolean);
      continue;
    }

    if (typeof value !== 'string') { ignored.push(name); continue; }
    const v = value.trim();
    if (v.length > 600) { errors.push(`${name} is longer than 600 characters.`); continue; }
    if (v !== '') data[name] = v;
  }

  return { data, ignored, errors };
}

function cleanBlock(key, payload) {
  return BLOCKS[key].kind === 'map' ? cleanMap(key, payload) : cleanList(key, payload);
}

module.exports = {
  BLOCKS, BLOCK_KEYS, BLOCK_SET, DAY_KEYS, DAY_SET, DAY_LABELS, TRANSLATION_SHAPES,
  isSafeHref, cleanField, cleanList, cleanMap, cleanBlock,
};