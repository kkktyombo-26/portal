'use client';
/**
 * BlockPreview.jsx — the page, and the form, and the same thing
 * ─────────────────────────────────────────────────────────────
 * Refs: BSS-KKKT-2026-037 (preview), BSS-KKKT-2026-051 (inline editing)
 *
 * Each block renders here as the section itself: the hero as the hero, the
 * schedule as the timetable, the staff as the cards. With `edit` supplied,
 * every piece of that text is also the input that changes it — click the
 * headline and type the headline.
 *
 * ─── WHY THE FORM WENT AWAY ──────────────────────────────────────────────────
 * The screen was a form on the left and this picture on the right. A hero
 * slide has eleven fields; six of them are the same six words in the other
 * language. To change the word somebody can see, you had to guess which of
 * "Eyebrow (English)" and "Title lines (Swahili)" held it, scroll to it, and
 * look across to check. The picture always knew which field it was drawing.
 * Now it says so.
 *
 * ─── WHAT CLICKING WHAT EDITS ────────────────────────────────────────────────
 *   text on the page   → that text, in the language the preview is showing
 *   a photo            → upload, through the same R2 service as before
 *   a day name         → a seven-day picker, because the page looks the day up
 *                        by key and an eighth value prints "undefined"
 *   the tools on hover → order, delete, and the per-row switches that show
 *                        (Main service, Featured card)
 *   the ⚙ on hover     → only the fields with nothing on the page to click:
 *                        button links, the slide id, image alt text
 *
 * Two blocks have no ⚙ at all, because every field they have is visible.
 *
 * ─── THE LANGUAGE SWITCH IS NOW PART OF EDITING ──────────────────────────────
 * EN/SW no longer previews a language, it chooses which copy you are writing.
 * So a field shows its OWN language's text, never the fallback — otherwise
 * Swahili would show the English words and typing over them would look like a
 * correction while actually filling an empty field.
 *
 * What the visitor currently sees instead, when this language is empty, is the
 * dimmed placeholder: that is the page's real fallback rule (pick()), shown
 * where it applies rather than explained in a hint nobody reads.
 *
 * ⚠ STILL MIRRORS app/page.jsx. The markup and inline styles are the landing
 * page's own, down to the gradients and the gold rules. If a section changes
 * there, change it here. Field names come from the shared schema, so a renamed
 * field is caught by the tests; a restyled section is not.
 *
 * ⚠ It is the editor, not the page. It does not auto-advance the carousels,
 *   does not tick the countdown, and shows the built-in day names.
 */

import { useEffect, useRef, useState } from 'react';
import Editable from './Editable';
import { DAY_KEYS, DAY_LABELS } from '../../lib/siteBlocks';
import ImageField from './ImageField';
import LinkField from './LinkField';
import { INPUT } from './editorShared';

// ── Helpers ───────────────────────────────────────────────────────────────────

/** Same rule as app/page.jsx: show the other language rather than nothing. */
const pick = (lang, en, sw) => (lang === 'sw' ? (sw || en) : (en || sw)) || '';

const pickLines = (lang, en, sw) => {
  const want = lang === 'sw' ? sw : en;
  if (Array.isArray(want) && want.length) return want;
  const other = lang === 'sw' ? en : sw;
  return Array.isArray(other) ? other : [];
};

const dayName = (key, lang) => DAY_LABELS[key]?.[lang === 'sw' ? 'sw' : 'en'] ?? '';

const tx = (lang, en, sw) => (lang === 'sw' ? sw : en);

/**
 * ⚠ TWO LANGUAGES, TWO JOBS.
 *   `lang` is the dashboard's — every button, tooltip and hint below.
 *   `copy` is which of a field's two columns you are writing.
 * They were one argument for an afternoon, and the Swahili-labels block drew
 * its own "Add label" button in Swahili because its CONTENT is Swahili.
 */
/** Which of a field's two language columns the preview is currently writing. */
const col = (lang, enKey, swKey) => (lang === 'sw' ? swKey : enKey);

/** The other language's text — what a visitor sees while this one is empty. */
const fallbackOf = (lang, row, enKey, swKey) =>
  String(row?.[lang === 'sw' ? enKey : swKey] ?? '').trim();

/** A row with nothing in it yet should read as empty, not as a broken page. */
const isBlank = (row) =>
  !row || Object.values(row).every(v =>
    v === '' || v == null || v === false ||
    (Array.isArray(v) && v.length === 0) ||
    (typeof v === 'object' && !Array.isArray(v) && Object.values(v).every(x => !x)));

/**
 * The affordances. These live in one stylesheet rather than in per-field state
 * because a hover that re-renders the hero is a hover that drops a keystroke:
 * the whole point of Editable is that typing does not reach React.
 */
const CSS = `
.ed-field{outline:none;cursor:text;border-radius:3px;min-width:1ch;
  transition:box-shadow .12s ease,background-color .12s ease}
.ed-field:hover{box-shadow:inset 0 -1.5px 0 0 var(--gold)}
.ed-field:focus{box-shadow:0 0 0 2px var(--gold);background-color:rgba(201,162,39,.1)}
.ed-field[data-empty="1"]::after{content:attr(data-ph);opacity:.45;font-style:italic;font-weight:inherit}
.ed-field[data-empty="1"]:focus::after{opacity:.28}
.ed-row{position:relative}
.ed-tools{opacity:0;transition:opacity .12s ease}
/* A descendant selector, not a child one: the hero and the gallery put their
   tools inside the slide, so `>` left them permanently invisible — and still
   clickable, which is worse than missing. */
.ed-row:hover .ed-tools,.ed-tools:focus-within{opacity:1}
.ed-day{appearance:none;-webkit-appearance:none;background:transparent;border:0;
  padding:0;margin:0;font:inherit;color:inherit;letter-spacing:inherit;
  text-transform:inherit;cursor:pointer;border-radius:3px}
.ed-day:hover{box-shadow:inset 0 -1.5px 0 0 var(--gold)}
.ed-day:focus{outline:none;box-shadow:0 0 0 2px var(--gold)}
.ed-add{display:flex;align-items:center;justify-content:center;gap:6px;
  border:1.5px dashed var(--border-strong);border-radius:12px;background:transparent;
  color:var(--text-secondary);font-size:12px;font-weight:600;cursor:pointer;
  padding:12px;width:100%;transition:border-color .12s ease,color .12s ease}
.ed-add:hover{border-color:var(--gold);color:var(--navy)}
`;

function EmptyNote({ children }) {
  return (
    <div className="empty-state py-10">
      <p className="empty-state-body" style={{ maxWidth: '40ch' }}>{children}</p>
    </div>
  );
}

/** A placeholder where a photo has not been chosen yet. */
function NoPhoto({ label }) {
  return (
    <div style={{
      position: 'absolute', inset: 0, display: 'flex', alignItems: 'center',
      justifyContent: 'center', flexDirection: 'column', gap: 6,
      background: 'linear-gradient(160deg, var(--navy) 0%, var(--navy-dark) 100%)',
      color: 'rgba(255,255,255,0.4)', fontSize: 11, fontWeight: 600,
      letterSpacing: '0.08em', textTransform: 'uppercase',
    }}>
      <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.4">
        <rect x="3" y="5" width="18" height="14" rx="2" />
        <circle cx="8.5" cy="10" r="1.5" />
        <path d="M21 16l-5-5-5 5-2-2-5 5" />
      </svg>
      {label}
    </div>
  );
}

// ── Editing primitives ────────────────────────────────────────────────────────

/**
 * One piece of text: the page's own markup when read-only, the same markup
 * with a caret in it when editing.
 */
function Txt({
  edit, row, i, enKey, swKey, copy, lang, as, style, className, max,
  label, fallbackEmpty, ...rest
}) {
  const key = swKey ? col(copy, enKey, swKey) : enKey;
  const Tag = as || 'span';

  if (!edit?.on) {
    const shown = swKey ? pick(copy, row[enKey], row[swKey]) : String(row[enKey] ?? '');
    return (
      <Tag style={style} className={className}>
        {shown || (fallbackEmpty ? <span style={{ opacity: 0.4 }}>{fallbackEmpty}</span> : null)}
      </Tag>
    );
  }

  // ⚠ The field's OWN value, not pick(). See the language note at the top.
  const mine = String(row[key] ?? '');
  const theirs = swKey ? fallbackOf(copy, row, enKey, swKey) : '';

  return (
    <Editable
      as={Tag}
      style={style}
      className={className}
      value={mine}
      maxLength={max}
      placeholder={theirs || label || ''}
      title={theirs ? tx(lang,
        `Empty — the page shows the other language: "${theirs}"`,
        `Tupu — ukurasa unaonyesha lugha nyingine: "${theirs}"`) : label}
      aria-label={label}
      onCommit={(v) => edit.set(i, key, v)}
      {...rest}
    />
  );
}

/** A small panel hung off a button in the row tools. */
function Pop({ label, icon, children, title, dark }) {
  const [open, setOpen] = useState(false);
  /**
   * ⚠ The panel is FIXED, not absolute.
   *
   * The hero and the gallery are rounded, so they carry overflow:hidden, and
   * an absolutely positioned panel inside one is cut off at the edge of the
   * slide — which is exactly where the photo button lives. Taking it out of
   * the flow means positioning it by hand from the button's own rectangle.
   */
  const btn = useRef(null);
  const [at, setAt] = useState({ top: 0, left: 0 });

  const show = () => {
    const r = btn.current?.getBoundingClientRect();
    if (r) {
      const width = 280;
      setAt({
        top: r.bottom + 6,
        left: Math.max(8, Math.min(r.right - width, (window.innerWidth || 1024) - width - 8)),
      });
    }
    setOpen(true);
  };

  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open]);

  return (
    <span style={{ position: 'relative', display: 'inline-flex' }}>
      <button
        ref={btn}
        type="button"
        onClick={() => (open ? setOpen(false) : show())}
        title={title || label}
        aria-label={title || label}
        aria-expanded={open}
        style={{
          display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
          width: 24, height: 24, borderRadius: 6, cursor: 'pointer',
          border: dark ? '1px solid rgba(255,255,255,.25)' : '1px solid var(--border-default)',
          background: dark ? 'rgba(6,13,26,.72)' : 'var(--surface-card)',
          color: dark ? '#fff' : 'var(--text-secondary)', padding: 0,
        }}
      >
        {icon}
      </button>
      {open && (
        <>
          {/* Clicking anywhere else closes it. A fixed backdrop is the only
              way to catch that without a document listener that fires on
              every click in the editor. */}
          <span
            onClick={() => setOpen(false)}
            style={{ position: 'fixed', inset: 0, zIndex: 40, cursor: 'default' }}
          />
          <div
            style={{
              position: 'fixed', top: at.top, left: at.left, zIndex: 41,
              width: 280, maxWidth: '80vw', padding: 14, borderRadius: 10,
              background: 'var(--surface-card)', color: 'var(--text-primary)',
              border: '1px solid var(--border-default)',
              boxShadow: '0 16px 44px rgba(15,31,61,.22)',
              display: 'flex', flexDirection: 'column', gap: 10, textAlign: 'left',
            }}
          >
            {children}
          </div>
        </>
      )}
    </span>
  );
}

const ICON = {
  up:    <svg width="12" height="12" viewBox="0 0 12 12" fill="none"><path d="M6 10V2M2.5 5.5L6 2l3.5 3.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" /></svg>,
  down:  <svg width="12" height="12" viewBox="0 0 12 12" fill="none"><path d="M6 2v8M2.5 6.5L6 10l3.5-3.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" /></svg>,
  gear:  <svg width="12" height="12" viewBox="0 0 12 12" fill="none"><circle cx="6" cy="6" r="1.9" stroke="currentColor" strokeWidth="1.3" /><path d="M6 1v1.4M6 9.6V11M11 6H9.6M2.4 6H1M9.5 2.5l-1 1M3.5 8.5l-1 1M9.5 9.5l-1-1M3.5 3.5l-1-1" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" /></svg>,
  trash: <svg width="12" height="12" viewBox="0 0 13 13" fill="none"><path d="M1.5 3h10M4.5 3V1.5h4V3M5 5.5v4M8 5.5v4M2.5 3l.75 8h7.5L11.5 3H2.5z" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" /></svg>,
  photo: <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><rect x="3" y="5" width="18" height="14" rx="2" /><circle cx="8.5" cy="10" r="1.5" /><path d="M21 16l-5-5-5 5-2-2-5 5" /></svg>,
  plus:  <svg width="12" height="12" viewBox="0 0 12 12" fill="none"><path d="M6 1v10M1 6h10" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" /></svg>,
};

/** Order, delete, the row's own switches, and the ⚙ for what has no home. */
function RowTools({ edit, i, total, lang, dark, toggles = [], extras = null, style }) {
  if (!edit?.on) return null;

  const btn = {
    display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
    width: 24, height: 24, borderRadius: 6, cursor: 'pointer', padding: 0,
    border: dark ? '1px solid rgba(255,255,255,.25)' : '1px solid var(--border-default)',
    background: dark ? 'rgba(6,13,26,.72)' : 'var(--surface-card)',
    color: dark ? '#fff' : 'var(--text-secondary)',
  };

  return (
    <span
      className="ed-tools"
      style={{
        position: 'absolute', top: 8, right: 8, zIndex: 20,
        display: 'inline-flex', alignItems: 'center', gap: 4, ...style,
      }}
    >
      {toggles.map(t => (
        <button
          key={t.key}
          type="button"
          onClick={() => edit.set(i, t.key, !t.on)}
          title={t.title}
          aria-pressed={t.on}
          style={{
            ...btn, width: 'auto', padding: '0 8px', height: 24, fontSize: 10,
            fontWeight: 700, letterSpacing: '.04em', whiteSpace: 'nowrap',
            borderColor: t.on ? 'var(--gold)' : btn.border,
            background: t.on ? 'var(--gold)' : btn.background,
            color: t.on ? 'var(--navy-dark)' : btn.color,
          }}
        >
          {t.label}
        </button>
      ))}

      <button type="button" onClick={() => edit.move(i, -1)} disabled={i === 0}
        title={tx(lang, 'Move up', 'Panda juu')} aria-label={tx(lang, 'Move up', 'Panda juu')}
        style={{ ...btn, opacity: i === 0 ? 0.35 : 1 }}>{ICON.up}</button>
      <button type="button" onClick={() => edit.move(i, 1)} disabled={i === total - 1}
        title={tx(lang, 'Move down', 'Shuka chini')} aria-label={tx(lang, 'Move down', 'Shuka chini')}
        style={{ ...btn, opacity: i === total - 1 ? 0.35 : 1 }}>{ICON.down}</button>

      {extras && (
        <Pop dark={dark} icon={ICON.gear} title={tx(lang, 'Other settings', 'Mipangilio mingine')}>
          {extras}
        </Pop>
      )}

      {/* No confirmation: nothing has been saved yet, and the save bar still
          says "Unsaved changes" until it is. */}
      <button type="button" onClick={() => edit.remove(i)}
        title={tx(lang, 'Remove', 'Ondoa')} aria-label={tx(lang, 'Remove', 'Ondoa')}
        style={{ ...btn, color: dark ? '#fff' : 'var(--danger)' }}>{ICON.trash}</button>
    </span>
  );
}

/** A photo, with the upload hung off it. */
function PhotoSlot({ edit, i, field, value, lang, label, children }) {
  if (!edit?.on) return children;
  return (
    <>
      {children}
      <span className="ed-tools" style={{ position: 'absolute', left: 8, top: 8, zIndex: 20 }}>
        <Pop dark icon={ICON.photo} title={label}>
          <ImageField
            label={label}
            value={String(value ?? '')}
            onChange={(url) => edit.set(i, field, url)}
            lang={lang}
            folder={edit.folder}
          />
        </Pop>
      </span>
    </>
  );
}

/** The day picker. Seven values, because the page looks each one up by key. */
function DayPick({ edit, i, value, lang, copy }) {
  if (!edit?.on) {
    return dayName(value, copy) || <span style={{ opacity: 0.5 }}>{tx(lang, 'no day', 'hakuna siku')}</span>;
  }
  return (
    <select
      className="ed-day"
      value={String(value ?? '')}
      onChange={(e) => edit.set(i, 'dayKey', e.target.value)}
      aria-label={tx(lang, 'Day', 'Siku')}
    >
      <option value="">{tx(lang, '— day —', '— siku —')}</option>
      {DAY_KEYS.map(d => <option key={d} value={d}>{dayName(d, copy)}</option>)}
    </select>
  );
}

/** One labelled control inside a ⚙ panel. */
function Extra({ label, children }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
      <span style={{ fontSize: 11, fontWeight: 600, color: 'var(--text-secondary)' }}>{label}</span>
      {children}
    </div>
  );
}

function Switch({ label, on, onChange }) {
  return (
    <label className="field-row" style={{ cursor: 'pointer', userSelect: 'none', gap: 8 }}>
      <input type="checkbox" className="checkbox" checked={Boolean(on)} onChange={e => onChange(e.target.checked)} />
      <span style={{ fontSize: 12, color: 'var(--text-primary)' }}>{label}</span>
    </label>
  );
}

function AddRow({ edit, lang, label, style }) {
  if (!edit?.on) return null;
  if (edit.full) {
    return (
      <p className="form-hint" style={{ margin: 0, ...style }}>
        {tx(lang, `That is the limit of ${edit.max}.`, `Hicho ndicho kikomo cha ${edit.max}.`)}
      </p>
    );
  }
  return (
    <button type="button" className="ed-add" onClick={edit.add} style={style}>
      {ICON.plus}{label}
    </button>
  );
}

// ── Hero ──────────────────────────────────────────────────────────────────────
function HeroPreview({ rows, lang, copy, edit }) {
  const [active, setActive] = useState(0);
  const [focusLine, setFocusLine] = useState(null);
  const i = Math.min(active, Math.max(0, rows.length - 1));
  const s = rows[i] ?? {};
  const on = Boolean(edit?.on);

  // A row that was just added is the row you want to be looking at.
  useEffect(() => { if (rows.length) setActive(a => Math.min(a, rows.length - 1)); }, [rows.length]);

  const lineKey = col(copy, 'titleLines', 'titleLinesSw');
  const saved   = Array.isArray(s[lineKey]) ? s[lineKey] : [];
  const title   = on ? (saved.length ? saved : ['']) : pickLines(copy, s.titleLines, s.titleLinesSw);
  const setLines = (next) => edit.set(i, lineKey, next);

  const cta    = s.cta    && (s.cta.label || s.cta.labelSw)       ? s.cta    : null;
  const ctaAlt = s.ctaAlt && (s.ctaAlt.label || s.ctaAlt.labelSw) ? s.ctaAlt : null;
  const setCta = (which, k, v) => edit.set(i, which, { ...(s[which] ?? {}), [k]: v });
  const ctaLabelKey = copy === 'sw' ? 'labelSw' : 'label';

  const extras = on ? (
    <>
      <Extra label={tx(lang, 'Primary button link', 'Kiungo cha kitufe cha kwanza')}>
        <LinkField label="" value={String(s.cta?.href ?? '')} onChange={(v) => setCta('cta', 'href', v)} lang={lang} />
      </Extra>
      <Switch label={tx(lang, 'Primary opens a new tab', 'Kitufe cha kwanza hufungua kichupo kipya')}
        on={s.cta?.external} onChange={(v) => setCta('cta', 'external', v)} />
      <Extra label={tx(lang, 'Second button link', 'Kiungo cha kitufe cha pili')}>
        <LinkField label="" value={String(s.ctaAlt?.href ?? '')} onChange={(v) => setCta('ctaAlt', 'href', v)} lang={lang} />
      </Extra>
      <Switch label={tx(lang, 'Second opens a new tab', 'Kitufe cha pili hufungua kichupo kipya')}
        on={s.ctaAlt?.external} onChange={(v) => setCta('ctaAlt', 'external', v)} />
      <hr style={{ border: 0, borderTop: '1px solid var(--border-subtle)' }} />
      <Switch label={tx(lang, 'Show the countdown', 'Onyesha hesabu')}
        on={s.isEaster} onChange={(v) => edit.set(i, 'isEaster', v)} />
      <Switch label={tx(lang, 'Show the social handles', 'Onyesha mitandao')}
        on={s.isDigital} onChange={(v) => edit.set(i, 'isDigital', v)} />
      <Extra label={tx(lang, 'Slide id (internal)', 'Kitambulisho (ndani)')}>
        <input className={INPUT} value={String(s.id ?? '')} maxLength={40}
          onChange={(e) => edit.set(i, 'id', e.target.value)} />
      </Extra>
    </>
  ) : null;

  return (
    <div>
      <div className="ed-row" style={{
        position: 'relative', borderRadius: 12, overflow: 'hidden',
        minHeight: 300, display: 'flex', alignItems: 'center',
        background: 'var(--navy-dark)', padding: '32px 28px',
      }}>
        {/* Background image at the same 0.38 the page uses */}
        {s.bg && (
          <div style={{
            position: 'absolute', inset: 0,
            backgroundImage: `url('${s.bg}')`,
            backgroundSize: 'cover', backgroundPosition: 'center',
            opacity: 0.38,
          }} />
        )}
        <div style={{
          position: 'absolute', inset: 0,
          background: 'linear-gradient(to right, rgba(6,13,26,0.82) 0%, rgba(6,13,26,0.55) 55%, rgba(6,13,26,0.25) 100%)',
        }} />
        {/* Gold left accent */}
        <div style={{
          position: 'absolute', left: 0, top: 0, bottom: 0, width: 4,
          background: 'linear-gradient(to bottom, var(--gold), var(--gold-dark))',
        }} />

        <PhotoSlot edit={edit} i={i} field="bg" value={s.bg} lang={lang}
          label={tx(lang, 'Background image', 'Picha ya nyuma')}>
          <span />
        </PhotoSlot>

        <RowTools edit={edit} i={i} total={rows.length} lang={lang} dark extras={extras} />

        <div style={{ position: 'relative', zIndex: 1, width: '100%' }}>
          {/* Eyebrow */}
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 12 }}>
            <div style={{ width: 18, height: 18, borderRadius: '50%', overflow: 'hidden', border: '1.5px solid var(--gold)', flexShrink: 0 }}>
              <img src="/luther.webp" alt="" width={18} height={18} style={{ objectFit: 'contain', display: 'block' }} />
            </div>
            <Txt
              edit={edit} row={s} i={i} lang={lang} copy={copy} enKey="tagEn" swKey="tagSw" max={80}
              label={tx(lang, 'Eyebrow', 'Kichwa kidogo')}
              fallbackEmpty={tx(lang, '(no eyebrow)', '(hakuna kichwa kidogo)')}
              style={{ color: 'var(--gold)', fontSize: 10, fontWeight: 800, letterSpacing: '0.14em', textTransform: 'uppercase' }}
            />
          </div>

          {/* Title. Enter adds a line, Backspace on an empty one removes it —
              the three lines stack as the big headline on the page. */}
          <h1 className="font-display" style={{
            color: '#fff', fontSize: 'clamp(1.8rem,5vw,3rem)', fontWeight: 800,
            lineHeight: 1.03, letterSpacing: '-0.02em', marginBottom: 12,
          }}>
            {on
              ? title.map((line, n) => (
                  <Editable
                    key={n}
                    as="span"
                    style={{ display: 'block' }}
                    value={line}
                    maxLength={40}
                    placeholder={n === 0 ? tx(lang, 'Headline', 'Kichwa') : ''}
                    aria-label={tx(lang, `Headline line ${n + 1}`, `Mstari ${n + 1} wa kichwa`)}
                    autoFocus={focusLine === n}
                    enter="split"
                    onEnter={(current) => {
                      // ⚠ Build from `current`, not from the closure: the text
                      //   in the box has not been committed yet, and writing
                      //   the array without it is what blanked the line.
                      const base = title.map((l, x) => (x === n ? current : l));
                      if (base.length >= 3) { setLines(base); return; }
                      base.splice(n + 1, 0, '');
                      setLines(base);
                      setFocusLine(n + 1);
                    }}
                    onBackspaceEmpty={() => {
                      if (title.length <= 1) return;
                      setLines(title.filter((_, x) => x !== n));
                      setFocusLine(Math.max(0, n - 1));
                    }}
                    onCommit={(v) => setLines(title.map((l, x) => (x === n ? v : l)))}
                  />
                ))
              : (title.length
                  ? title.map((line, n) => <span key={n} style={{ display: 'block' }}>{line}</span>)
                  : <span style={{ opacity: 0.4 }}>{tx(lang, '(no title lines)', '(hakuna mistari)')}</span>)}
          </h1>

          <Txt
            edit={edit} row={s} i={i} lang={lang} copy={copy} enKey="subEn" swKey="subSw" max={400}
            as="p" label={tx(lang, 'Subtitle', 'Maelezo')}
            style={{ color: 'rgba(255,255,255,0.72)', fontSize: 13, lineHeight: 1.65, maxWidth: '44ch', marginBottom: 18 }}
          />

          {/* The countdown strip, static — the real one ticks. */}
          {s.isEaster && (
            <div style={{ display: 'flex', gap: 8, marginBottom: 16, flexWrap: 'wrap' }}>
              {[tx(lang, 'Days', 'Siku'), tx(lang, 'Hours', 'Saa'), tx(lang, 'Mins', 'Dak'), tx(lang, 'Secs', 'Sek')].map(l => (
                <div key={l} style={{
                  background: 'rgba(255,255,255,0.08)', border: '1px solid var(--border-nav)',
                  borderRadius: 10, padding: '6px 12px', textAlign: 'center', minWidth: 52,
                }}>
                  <p className="font-mono" style={{ fontSize: '1.1rem', fontWeight: 800, color: 'var(--gold)', lineHeight: 1 }}>00</p>
                  <p style={{ fontSize: 8, fontWeight: 700, letterSpacing: '0.1em', textTransform: 'uppercase', color: 'rgba(255,255,255,0.45)', marginTop: 2 }}>{l}</p>
                </div>
              ))}
            </div>
          )}

          {s.isDigital && (
            <div style={{ display: 'flex', gap: 6, marginBottom: 16, flexWrap: 'wrap' }}>
              {['@KKKTDMPYOMBO', '@kkktyombo'].map(h => (
                <span key={h} className="badge" style={{
                  background: 'rgba(255,255,255,0.12)', border: '1px solid rgba(255,255,255,0.25)',
                  borderRadius: 99, padding: '4px 10px', color: '#fff', fontSize: 10, fontWeight: 700,
                }}>{h}</span>
              ))}
            </div>
          )}

          {/* CTAs. A button with no words is not drawn on the page, so in the
              editor an empty one still shows — otherwise there is nothing to
              click to give it words. */}
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            {(on || cta) && (
              <span className="btn btn-primary btn-sm" style={{ borderRadius: 99, pointerEvents: on ? undefined : 'none' }}>
                {on
                  ? <Editable
                      value={String(s.cta?.[ctaLabelKey] ?? '')}
                      placeholder={tx(lang, 'Button', 'Kitufe')}
                      aria-label={tx(lang, 'Primary button', 'Kitufe cha kwanza')}
                      onCommit={(v) => setCta('cta', ctaLabelKey, v)}
                    />
                  : pick(copy, cta.label, cta.labelSw)}
              </span>
            )}
            {(on || ctaAlt) && (
              <span className="btn btn-ghost-inverse btn-sm" style={{ borderRadius: 99, pointerEvents: on ? undefined : 'none' }}>
                {on
                  ? <Editable
                      value={String(s.ctaAlt?.[ctaLabelKey] ?? '')}
                      placeholder={tx(lang, 'Second button', 'Kitufe cha pili')}
                      aria-label={tx(lang, 'Second button', 'Kitufe cha pili')}
                      onCommit={(v) => setCta('ctaAlt', ctaLabelKey, v)}
                    />
                  : pick(copy, ctaAlt.label, ctaAlt.labelSw)}
              </span>
            )}
          </div>
        </div>

        {/* Dots — these STEP, where the real ones also auto-advance */}
        {(rows.length > 1 || on) && (
          <div style={{ position: 'absolute', bottom: 14, left: 28, display: 'flex', gap: 6, zIndex: 2, alignItems: 'center' }}>
            {rows.map((_, n) => (
              <button
                key={n}
                type="button"
                onClick={() => setActive(n)}
                aria-label={`Slide ${n + 1}`}
                aria-current={n === i}
                style={{
                  width: n === i ? 22 : 6, height: 6, borderRadius: 99,
                  padding: 0, border: 'none', cursor: 'pointer',
                  background: n === i ? 'var(--gold)' : 'rgba(255,255,255,0.3)',
                }}
              />
            ))}
            {on && !edit.full && (
              <button
                type="button"
                onClick={edit.add}
                title={tx(lang, 'Add a slide', 'Ongeza bango')}
                aria-label={tx(lang, 'Add a slide', 'Ongeza bango')}
                style={{
                  marginLeft: 4, width: 18, height: 18, borderRadius: 99, padding: 0,
                  display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
                  border: '1px solid rgba(255,255,255,.35)', background: 'rgba(6,13,26,.6)',
                  color: '#fff', cursor: 'pointer',
                }}
              >{ICON.plus}</button>
            )}
          </div>
        )}
      </div>

      <p className="form-hint" style={{ marginTop: 8 }}>
        {tx(lang,
          `Slide ${i + 1} of ${rows.length}. On the site these advance every 7 seconds.`,
          `Bango ${i + 1} kati ya ${rows.length}. Kwenye tovuti hubadilika kila sekunde 7.`)}
      </p>
    </div>
  );
}

// ── Gallery ───────────────────────────────────────────────────────────────────
function GalleryPreview({ rows, lang, copy, edit }) {
  const [active, setActive] = useState(0);
  const i = Math.min(active, Math.max(0, rows.length - 1));
  const s = rows[i] ?? {};
  const on = Boolean(edit?.on);

  useEffect(() => { if (rows.length) setActive(a => Math.min(a, rows.length - 1)); }, [rows.length]);

  return (
    <div>
      <div className="ed-row" style={{ position: 'relative', borderRadius: 14, overflow: 'hidden', boxShadow: '0 16px 48px rgba(15,31,61,0.2)' }}>
        <div style={{ position: 'relative', aspectRatio: '16/7', minHeight: 200, background: 'var(--navy-dark)' }}>
          <PhotoSlot edit={edit} i={i} field="url" value={s.url} lang={lang}
            label={tx(lang, 'Photo', 'Picha')}>
            {s.url
              ? <img src={s.url} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }} />
              : <NoPhoto label={tx(lang, 'No photo', 'Hakuna picha')} />}
          </PhotoSlot>
          <div style={{ position: 'absolute', inset: 0, background: 'linear-gradient(to top, var(--navy-dark) 0%, rgba(15,35,71,0.2) 60%, transparent 100%)', pointerEvents: 'none' }} />

          <RowTools edit={edit} i={i} total={rows.length} lang={lang} dark />

          <div style={{ position: 'absolute', bottom: 36, left: 20, right: 20, zIndex: 2 }}>
            <p style={{ color: 'var(--gold)', fontSize: 9, fontWeight: 800, letterSpacing: '0.14em', textTransform: 'uppercase', marginBottom: 3 }}>
              {i + 1} / {rows.length}
            </p>
            <Txt
              edit={edit} row={s} i={i} lang={lang} copy={copy} enKey="captionEn" swKey="captionSw" max={120}
              as="p" className="font-display" label={tx(lang, 'Caption', 'Maelezo')}
              style={{ color: '#fff', fontSize: '1.1rem', fontWeight: 800, lineHeight: 1.25, textShadow: '0 2px 8px rgba(0,0,0,0.4)' }}
            />
          </div>

          <div style={{ position: 'absolute', bottom: 12, left: 20, display: 'flex', gap: 5, zIndex: 3, alignItems: 'center' }}>
            {rows.map((_, n) => (
              <button
                key={n}
                type="button"
                onClick={() => setActive(n)}
                aria-label={`Photo ${n + 1}`}
                aria-current={n === i}
                style={{
                  width: n === i ? 16 : 5, height: 5, borderRadius: 99,
                  padding: 0, border: 'none', cursor: 'pointer',
                  background: n === i ? 'var(--gold)' : 'rgba(255,255,255,0.35)',
                }}
              />
            ))}
            {on && !edit.full && (
              <button
                type="button"
                onClick={edit.add}
                title={tx(lang, 'Add a photo', 'Ongeza picha')}
                aria-label={tx(lang, 'Add a photo', 'Ongeza picha')}
                style={{
                  marginLeft: 4, width: 16, height: 16, borderRadius: 99, padding: 0,
                  display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
                  border: '1px solid rgba(255,255,255,.35)', background: 'rgba(6,13,26,.6)',
                  color: '#fff', cursor: 'pointer',
                }}
              >{ICON.plus}</button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

// ── Schedule ──────────────────────────────────────────────────────────────────
function SchedulePreview({ rows, lang, copy, edit }) {
  return (
    <div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        {rows.map((s, i) => (
          <div
            key={i}
            className={`ed-row ${s.highlight ? 'card card-navy' : 'card'}`}
            style={{
              display: 'flex', alignItems: 'stretch',
              borderLeft: `4px solid ${s.highlight ? 'var(--gold)' : 'var(--border-strong)'}`,
              borderRadius: 12, overflow: 'visible', padding: 0,
              boxShadow: s.highlight ? '0 4px 18px rgba(15,31,61,0.15)' : undefined,
            }}
          >
            <RowTools
              edit={edit} i={i} total={rows.length} lang={lang} dark={Boolean(s.highlight)}
              toggles={[{
                key: 'highlight', on: s.highlight,
                label: tx(lang, 'MAIN', 'KUU'),
                title: tx(lang, 'Main service of the day', 'Ibada kuu ya siku'),
              }]}
            />

            <div style={{
              flexShrink: 0, width: 96, padding: '14px 12px',
              borderRight: `1px solid ${s.highlight ? 'rgba(255,255,255,0.1)' : 'var(--border-subtle)'}`,
            }}>
              <p style={{ fontSize: 10, fontWeight: 800, letterSpacing: '0.1em', textTransform: 'uppercase', color: s.highlight ? 'var(--gold)' : 'var(--navy)', marginBottom: 2 }}>
                <DayPick edit={edit} i={i} value={s.dayKey} lang={lang} copy={copy} />
              </p>
              <Txt
                edit={edit} row={s} i={i} lang={lang} copy={copy} enKey="time" max={40}
                as="p" className="font-mono" label={tx(lang, 'Time', 'Saa')}
                style={{ fontSize: 11, fontWeight: 600, color: s.highlight ? 'rgba(255,255,255,0.55)' : 'var(--text-secondary)' }}
              />
            </div>

            <div style={{ flex: 1, padding: '14px 16px', display: 'flex', alignItems: 'center' }}>
              <Txt
                edit={edit} row={s} i={i} lang={lang} copy={copy} enKey="serviceEn" swKey="serviceSw" max={140}
                as="p" label={tx(lang, 'Service', 'Ibada')}
                style={{ fontSize: 13, fontWeight: s.highlight ? 700 : 600, color: s.highlight ? '#fff' : 'var(--text-primary)', lineHeight: 1.35, width: '100%' }}
              />
            </div>

            {s.highlight && !edit?.on && (
              <div style={{ padding: '0 14px', display: 'flex', alignItems: 'center', flexShrink: 0 }}>
                <span className="badge badge-gold">{tx(lang, 'Main', 'Muhimu')}</span>
              </div>
            )}
          </div>
        ))}

        <AddRow edit={edit} lang={lang} label={tx(lang, 'Add a service', 'Ongeza ibada')} />
      </div>

      <p className="form-hint" style={{ marginTop: 10 }}>
        {tx(lang,
          'Day names are the ones built into the page; a label override replaces them.',
          'Majina ya siku ni yale yaliyomo kwenye ukurasa; mabadiliko ya maneno hubadilisha haya.')}
      </p>
    </div>
  );
}

// ── Pastoral hours ────────────────────────────────────────────────────────────
function HoursPreview({ rows, lang, copy, edit }) {
  return (
    <div className="card" style={{ overflow: 'visible', boxShadow: 'none', border: '1px solid var(--border-default)' }}>
      <div className="card-header" style={{ background: 'var(--navy)', padding: '14px 20px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2" strokeLinecap="round">
            <circle cx="12" cy="12" r="10" /><path d="M12 6v6l4 2" />
          </svg>
          <h4 className="card-title" style={{ color: '#fff', fontSize: 12, textTransform: 'uppercase', letterSpacing: '0.06em' }}>
            {tx(lang, 'Pastoral Office Hours', 'Masaa ya Ofisi ya Uchungaji')}
          </h4>
        </div>
      </div>
      <div style={{ padding: '8px 4px' }}>
        {rows.map((h, i) => (
          <div
            key={i}
            className="ed-row"
            style={{
              display: 'flex', alignItems: 'center', justifyContent: 'space-between',
              padding: '11px 16px', borderRadius: 10, margin: '2px 4px',
              background: i % 2 === 0 ? 'var(--surface-page)' : 'transparent',
            }}
          >
            <RowTools edit={edit} i={i} total={rows.length} lang={lang} style={{ top: 4, right: 4 }} />

            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <span className="status-dot active" />
              <span style={{ fontSize: 13, fontWeight: 700, color: 'var(--text-primary)' }}>
                <DayPick edit={edit} i={i} value={h.dayKey} lang={lang} copy={copy} />
              </span>
            </div>
            <Txt
              edit={edit} row={h} i={i} lang={lang} copy={copy} enKey="timeEn" swKey="timeSw" max={60}
              className="font-mono" label={tx(lang, 'Hours', 'Masaa')}
              style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-secondary)', marginRight: edit?.on ? 76 : 0 }}
            />
          </div>
        ))}

        <div style={{ padding: '6px 4px 2px' }}>
          <AddRow edit={edit} lang={lang} label={tx(lang, 'Add a day', 'Ongeza siku')} />
        </div>
      </div>
    </div>
  );
}

// ── Leadership ────────────────────────────────────────────────────────────────
function StaffPreview({ rows, lang, copy, edit }) {
  const on = Boolean(edit?.on);
  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill,minmax(180px,1fr))', gap: 16 }}>
      {rows.map((member, i) => (
        <div
          key={i}
          className={`ed-row ${member.featured ? 'card card-navy' : 'card'}`}
          style={{
            overflow: 'visible', display: 'flex', flexDirection: 'column',
            border: member.featured ? '1px solid var(--gold-dark)' : undefined,
            boxShadow: member.featured ? '0 20px 60px rgba(15,31,61,0.2)' : undefined,
          }}
        >
          <RowTools
            edit={edit} i={i} total={rows.length} lang={lang} dark={Boolean(member.featured)}
            toggles={[{
              key: 'featured', on: member.featured,
              label: tx(lang, 'LEAD', 'KUU'),
              title: tx(lang, 'Featured card', 'Kadi kuu'),
            }]}
            extras={on ? (
              <Extra label={tx(lang, 'Image description (for screen readers)', 'Maelezo ya picha (kwa visomaji)')}>
                <input
                  className={INPUT}
                  value={String(member[col(copy, 'altEn', 'altSw')] ?? '')}
                  maxLength={120}
                  onChange={(e) => edit.set(i, col(copy, 'altEn', 'altSw'), e.target.value)}
                />
              </Extra>
            ) : null}
          />

          <div style={{ position: 'relative', aspectRatio: '3/4', overflow: 'hidden', borderRadius: '8px 8px 0 0' }}>
            <PhotoSlot edit={edit} i={i} field="photo" value={member.photo} lang={lang}
              label={tx(lang, 'Photo', 'Picha')}>
              {member.photo
                ? <img
                    src={member.photo}
                    alt={pick(copy, member.altEn, member.altSw)}
                    style={{ width: '100%', height: '100%', objectFit: 'cover', objectPosition: 'center top', display: 'block' }}
                  />
                : <NoPhoto label={tx(lang, 'No photo', 'Hakuna picha')} />}
            </PhotoSlot>
            <div style={{
              position: 'absolute', bottom: 0, left: 0, right: 0, height: 60, pointerEvents: 'none',
              background: member.featured
                ? 'linear-gradient(to top, var(--navy-dark), transparent)'
                : 'linear-gradient(to top, rgba(15,31,61,0.85), transparent)',
            }} />
          </div>

          <div className="card-body" style={{ display: 'flex', flexDirection: 'column', gap: 3, flex: 1, padding: '12px 14px' }}>
            {(on || member.badgeEn || member.badgeSw) && (
              <span className={`badge ${member.featured ? 'badge-gold' : 'badge-navy'}`} style={{ alignSelf: 'flex-start', marginBottom: 2 }}>
                <Txt
                  edit={edit} row={member} i={i} lang={lang} copy={copy} enKey="badgeEn" swKey="badgeSw" max={40}
                  label={tx(lang, 'Badge', 'Lebo')}
                />
              </span>
            )}
            <Txt
              edit={edit} row={member} i={i} lang={lang} copy={copy} enKey="nameEn" swKey="nameSw" max={120}
              as="h3" className="card-title" label={tx(lang, 'Name', 'Jina')}
              style={{ color: member.featured ? '#fff' : undefined, fontSize: '1rem', letterSpacing: '-0.01em' }}
            />
            <Txt
              edit={edit} row={member} i={i} lang={lang} copy={copy} enKey="roleEn" swKey="roleSw" max={120}
              as="p" className="card-subtitle" label={tx(lang, 'Role', 'Wadhifa')}
              style={{ color: member.featured ? 'rgba(255,255,255,0.45)' : undefined }}
            />
            {(on || member.bio) && (
              <Txt
                edit={edit} row={member} i={i} lang={lang} copy={copy} enKey="bio" max={600}
                as="p" label={tx(lang, 'Short bio', 'Wasifu mfupi')}
                style={{ fontSize: 11, color: member.featured ? 'rgba(255,255,255,0.55)' : 'var(--text-secondary)', lineHeight: 1.6, marginTop: 4 }}
              />
            )}
          </div>
        </div>
      ))}

      {on && (
        <AddRow edit={edit} lang={lang} label={tx(lang, 'Add a person', 'Ongeza mtu')}
          style={{ minHeight: 180, flexDirection: 'column' }} />
      )}
    </div>
  );
}

// ── Label overlays ────────────────────────────────────────────────────────────
/**
 * A label is not a section — it appears in a dozen places. So this shows what
 * each override DOES: the key, and the text that will replace whatever the
 * page has built in. The two structural keys are drawn as they are used.
 */
function LabelsPreview({ map, lang, copy, edit }) {
  const [newKey, setNewKey] = useState('');
  const entries = Object.entries(map);
  const on = Boolean(edit?.on);

  const setKey = (k, v) => edit.setMap({ ...map, [k]: v });
  const drop = (k) => { const next = { ...map }; delete next[k]; edit.setMap(next); };
  const add = () => {
    const k = newKey.trim();
    if (!k || k in map) { setNewKey(''); return; }
    edit.setMap({ ...map, [k]: k === 'days' ? {} : k === 'portal_features' ? [] : '' });
    setNewKey('');
  };

  return (
    <div className="flex flex-col gap-2">
      {entries.map(([k, v]) => (
        <div key={k} className="ed-row card card-body" style={{ padding: '10px 14px', overflow: 'visible' }}>
          {on && (
            <span className="ed-tools" style={{ position: 'absolute', top: 6, right: 6, zIndex: 20 }}>
              <button
                type="button"
                onClick={() => drop(k)}
                title={tx(lang, 'Remove', 'Ondoa')}
                aria-label={tx(lang, 'Remove', 'Ondoa')}
                style={{
                  display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
                  width: 24, height: 24, borderRadius: 6, cursor: 'pointer', padding: 0,
                  border: '1px solid var(--border-default)', background: 'var(--surface-card)',
                  color: 'var(--danger)',
                }}
              >{ICON.trash}</button>
            </span>
          )}

          <code style={{ fontSize: 11, color: 'var(--text-tertiary)' }}>{k}</code>

          {k === 'days' ? (
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 6 }}>
              {DAY_KEYS.map(d => (
                <span key={d} className="badge badge-neutral">
                  {/* The key, dim, because once a box holds a word you can no
                      longer tell which day it replaces. */}
                  <code style={{ opacity: 0.5, marginRight: 4, fontSize: 9 }}>{d}</code>
                  {on
                    ? <Editable
                        value={String(v?.[d] ?? '')}
                        placeholder={DAY_LABELS[d]?.[copy === 'sw' ? 'sw' : 'en'] ?? d}
                        onCommit={(val) => setKey('days', { ...(v ?? {}), [d]: val })}
                      />
                    : String(v?.[d] ?? '')}
                </span>
              ))}
            </div>
          ) : k === 'portal_features' ? (
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 6, alignItems: 'center' }}>
              {(Array.isArray(v) ? v : []).map((f, n) => (
                <span key={n} className="badge badge-navy">
                  <span className="status-dot active" style={{ width: 6, height: 6 }} />
                  {on
                    ? <Editable
                        value={String(f)}
                        placeholder={tx(lang, 'Feature', 'Kipengele')}
                        onCommit={(val) => {
                          const list = [...(Array.isArray(v) ? v : [])];
                          if (val.trim()) list[n] = val; else list.splice(n, 1);
                          setKey(k, list);
                        }}
                      />
                    : String(f)}
                </span>
              ))}
              {on && (
                <button
                  type="button"
                  onClick={() => setKey(k, [...(Array.isArray(v) ? v : []), ''])}
                  className="btn btn-ghost btn-sm"
                  style={{ fontSize: 11 }}
                >{ICON.plus}</button>
              )}
            </div>
          ) : (
            on
              ? <Editable
                  as="p"
                  value={String(v ?? '')}
                  placeholder={tx(lang, 'Replacement text', 'Maneno mapya')}
                  onCommit={(val) => setKey(k, val)}
                  style={{ fontSize: 13, color: 'var(--text-primary)', marginTop: 4, lineHeight: 1.5 }}
                />
              : <p style={{ fontSize: 13, color: 'var(--text-primary)', marginTop: 4, lineHeight: 1.5 }}>
                  {String(v ?? '')}
                </p>
          )}
        </div>
      ))}

      {on && (
        <div style={{ display: 'flex', gap: 8, marginTop: 4 }}>
          <input
            className={`${INPUT} flex-1 font-mono text-sm`}
            value={newKey}
            onChange={e => setNewKey(e.target.value)}
            onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); add(); } }}
            placeholder={tx(lang, 'Label name, e.g. hero_cta', 'Jina la neno, mfano hero_cta')}
          />
          <button type="button" onClick={add} className="btn btn-secondary btn-sm">
            {tx(lang, 'Add label', 'Ongeza neno')}
          </button>
        </div>
      )}
    </div>
  );
}

// ── The switchboard ───────────────────────────────────────────────────────────
const RENDERERS = {
  hero_slides:    HeroPreview,
  gallery_slides: GalleryPreview,
  schedule:       SchedulePreview,
  pastor_hours:   HoursPreview,
  staff:          StaffPreview,
};

/**
 * ⚠ THIS JSDOC IS THE COMPONENT'S TYPE SIGNATURE (BSS-KKKT-2026-056).
 *
 * app/dashboard/content-editor/page.tsx is TypeScript and imports this .jsx
 * file. With allowJs, tsc types a JS component from its JSDoc parameter tags
 * in preference to the destructured parameter — so a prop that is destructured
 * below but missing from the list is a prop that does not exist as far as the
 * build is concerned, and `next build` stops with
 *
 *     Property 'onCopyLang' does not exist on type 'IntrinsicAttributes & …'
 *
 * which is how onCopyLang was caught. Add a tag whenever you add a prop.
 *
 * ⚠ AND DO NOT WRITE A BARE AT-SIGN TAG NAME IN THIS PROSE. The first draft of
 *   this very comment named that tag with its at-sign, which the JSDoc parser
 *   read as a tag named `tags`. That corrupted the list, tsc fell back to
 *   inferring from the destructuring, and the comment silently switched off
 *   the mechanism it is describing — the build went quiet while being no
 *   safer. smoke/typecheck.js now proves the list is live by removing a tag
 *   and checking that the compiler objects.
 *
 * @param {object}    p
 * @param {string}    p.blockKey
 * @param {object[]} [p.rows]       list blocks
 * @param {object}   [p.map]        translation blocks
 * @param {string}   [p.lang]       the dashboard's language — buttons and hints
 * @param {(lang: string) => void} [p.onCopyLang]
 *   Called with 'en' or 'sw' whenever the EN/SW switch moves — which copy is
 *   being written, not which language the dashboard is in. The editor's Live
 *   tab uses it to frame the public page in the language being edited.
 * @param {object}   [p.edit]       supply to make it editable:
 *   { set(i,key,val), setMap(obj), add(), remove(i), move(i,dir),
 *     folder, max, full }
 *   Without it this is the read-only preview it has always been.
*/
export default function BlockPreview({
  blockKey, rows = [], map = {}, lang = 'en', edit = null, onCopyLang = null,
}) {
  // The preview has its own language switch. Read-only it chooses which
  // language you are checking; editing, it chooses which one you are writing.
  const [previewLang, setPreviewLang] = useState(lang);

  /**
   * The editor's Live tab needs to know which copy is being written, so it can
   * open the public page in that language rather than whichever one the
   * dashboard happens to be in. Reported rather than lifted: this component
   * still works on its own with no callback at all.
   */
  useEffect(() => { onCopyLang?.(previewLang); }, [previewLang, onCopyLang]);
  const isMap = blockKey === 'translations_en' || blockKey === 'translations_sw';
  const on = Boolean(edit?.on);

  // A translation block is about ONE language, so there is nothing to switch.
  const effective = isMap
    ? (blockKey === 'translations_sw' ? 'sw' : 'en')
    : previewLang;

  // ⚠ Editing shows every row, including blank ones. Filtering them out is
  //   right for a preview and fatal for an editor: a row you just added is
  //   blank by definition, and the indexes handed to edit.set() have to be
  //   the indexes of the real array.
  const visible = isMap ? [] : (on ? rows : rows.filter(r => !isBlank(r)));
  const Renderer = RENDERERS[blockKey];

  const body = isMap
    ? ((Object.keys(map).length || on)
        ? <LabelsPreview map={map} lang={lang} copy={effective} edit={edit} />
        : <EmptyNote>
            {tx(lang,
              'No overrides yet. Every label on the page falls back to the text built into it.',
              'Hakuna mabadiliko. Kila neno linatumia lililopo kwenye ukurasa.')}
          </EmptyNote>)
    : ((visible.length && Renderer)
        ? <Renderer rows={visible} lang={lang} copy={effective} edit={edit} />
        : (on && Renderer
            ? <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                <EmptyNote>
                  {tx(lang,
                    'This block is empty, so the page is using the content built into it. Add the first row to take over.',
                    'Sehemu hii ipo tupu, ukurasa unatumia maudhui yaliyomo ndani yake. Ongeza safu ya kwanza ili kubadilisha.')}
                </EmptyNote>
                <AddRow edit={edit} lang={lang} label={tx(lang, 'Add the first row', 'Ongeza safu ya kwanza')} />
              </div>
            : <EmptyNote>
                {tx(lang,
                  'Nothing to show yet. While this block is empty the page uses the content built into it — add a row to take over.',
                  'Hakuna cha kuonyesha. Wakati sehemu hii ipo tupu ukurasa unatumia maudhui yaliyomo ndani yake — ongeza safu ili kubadilisha.')}
              </EmptyNote>));

  return (
    <div>
      {on && <style dangerouslySetInnerHTML={{ __html: CSS }} />}

      {!isMap && (
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, marginBottom: 12 }}>
          <p className="form-hint" style={{ margin: 0 }}>
            {on
              ? `${tx(lang, 'Click any text to change it', 'Bonyeza maandishi yoyote kuyabadilisha')} · ${
                  effective === 'sw'
                    ? tx(lang, 'writing the Swahili wording', 'unaandika maneno ya Kiswahili')
                    : tx(lang, 'writing the English wording', 'unaandika maneno ya Kiingereza')}`
              : tx(lang, 'As it will appear on the page', 'Jinsi itakavyoonekana kwenye ukurasa')}
          </p>
          <div className="tabs-pill" style={{ padding: 2 }}>
            {['en', 'sw'].map(l => (
              <button
                key={l}
                type="button"
                onClick={() => setPreviewLang(l)}
                className={`tab-pill${effective === l ? ' active' : ''}`}
                title={on
                  ? tx(lang, `Edit the ${l === 'sw' ? 'Swahili' : 'English'} wording`,
                            `Hariri maneno ya ${l === 'sw' ? 'Kiswahili' : 'Kiingereza'}`)
                  : undefined}
                style={{ padding: '2px 10px', fontSize: 10, textTransform: 'uppercase', letterSpacing: '0.06em' }}
              >
                {l}
              </button>
            ))}
          </div>
        </div>
      )}
      {body}
    </div>
  );
}