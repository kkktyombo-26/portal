'use client';
/**
 * BlockPreview.jsx
 * ────────────────
 * The Draft tab of the content editor, drawn the way the public page draws it.
 * Ref: BSS-KKKT-2026-037
 *
 * The draft preview used to be a list of one-line row summaries — useful for
 * checking you had six rows, useless for checking a slide looked right before
 * saving it. Uploading a photo and then having to save, leave the editor and
 * reload the public site to see whether it was the correct one is the kind of
 * round trip that makes people stop using an editor.
 *
 * So each block renders here as the section itself: the hero as the hero, the
 * schedule as the timetable, the staff as the cards.
 *
 * ⚠ THIS MIRRORS app/page.jsx AND HAS TO KEEP MIRRORING IT.
 * The markup and the inline styles below are copied from the landing page's
 * own sections, down to the gradients and the gold rules, because a preview
 * that merely resembles the page is worse than no preview — it is believed.
 * If a section changes there, change it here. The fields come from the shared
 * schema, so a renamed FIELD is caught by the tests; a restyled SECTION is not.
 *
 * ⚠ It is a preview, not the page. Three things it deliberately does not do:
 *   • the parallax and the 7-second auto-advance (distracting while editing;
 *     the dots step through instead)
 *   • the live countdown on the MAVUNO slide (shown as a static strip)
 *   • an overlay's day names — these are the built-in ones, and the schedule
 *     preview says so.
 */

import { useState } from 'react';
import { DAY_LABELS } from '../../lib/siteBlocks';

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

/** A row with nothing in it yet should read as empty, not as a broken page. */
const isBlank = (row) =>
  !row || Object.values(row).every(v =>
    v === '' || v == null || v === false ||
    (Array.isArray(v) && v.length === 0) ||
    (typeof v === 'object' && !Array.isArray(v) && Object.values(v).every(x => !x)));

function EmptyNote({ lang, children }) {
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

// ── Hero ──────────────────────────────────────────────────────────────────────
function HeroPreview({ rows, lang }) {
  const [active, setActive] = useState(0);
  const i = Math.min(active, Math.max(0, rows.length - 1));
  const s = rows[i] ?? {};

  const title = pickLines(lang, s.titleLines, s.titleLinesSw);
  const cta    = s.cta    && (s.cta.label || s.cta.labelSw)       ? s.cta    : null;
  const ctaAlt = s.ctaAlt && (s.ctaAlt.label || s.ctaAlt.labelSw) ? s.ctaAlt : null;

  return (
    <div>
      <div style={{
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

        <div style={{ position: 'relative', zIndex: 1, width: '100%' }}>
          {/* Eyebrow */}
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 12 }}>
            <div style={{ width: 18, height: 18, borderRadius: '50%', overflow: 'hidden', border: '1.5px solid var(--gold)', flexShrink: 0 }}>
              <img src="/luther.webp" alt="" width={18} height={18} style={{ objectFit: 'contain', display: 'block' }} />
            </div>
            <span style={{ color: 'var(--gold)', fontSize: 10, fontWeight: 800, letterSpacing: '0.14em', textTransform: 'uppercase' }}>
              {pick(lang, s.tagEn ?? s.tag, s.tagSw) || tx(lang, '(no eyebrow)', '(hakuna kichwa kidogo)')}
            </span>
          </div>

          {/* Title */}
          <h1 className="font-display" style={{
            color: '#fff', fontSize: 'clamp(1.8rem,5vw,3rem)', fontWeight: 800,
            lineHeight: 1.03, letterSpacing: '-0.02em', marginBottom: 12,
          }}>
            {title.length
              ? title.map((line, n) => <span key={n} style={{ display: 'block' }}>{line}</span>)
              : <span style={{ opacity: 0.4 }}>{tx(lang, '(no title lines)', '(hakuna mistari)')}</span>}
          </h1>

          <p style={{ color: 'rgba(255,255,255,0.72)', fontSize: 13, lineHeight: 1.65, maxWidth: '44ch', marginBottom: 18 }}>
            {pick(lang, s.subEn ?? s.sub, s.subSw)}
          </p>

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

          {/* CTAs */}
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            {cta && (
              <span className="btn btn-primary btn-sm" style={{ borderRadius: 99, pointerEvents: 'none' }}>
                {pick(lang, cta.label, cta.labelSw)}
              </span>
            )}
            {ctaAlt && (
              <span className="btn btn-ghost-inverse btn-sm" style={{ borderRadius: 99, pointerEvents: 'none' }}>
                {pick(lang, ctaAlt.label, ctaAlt.labelSw)}
              </span>
            )}
          </div>
        </div>

        {/* Dots — these STEP, where the real ones also auto-advance */}
        {rows.length > 1 && (
          <div style={{ position: 'absolute', bottom: 14, left: 28, display: 'flex', gap: 6, zIndex: 2 }}>
            {rows.map((_, n) => (
              <button
                key={n}
                type="button"
                onClick={() => setActive(n)}
                aria-label={`Slide ${n + 1}`}
                style={{
                  width: n === i ? 22 : 6, height: 6, borderRadius: 99,
                  padding: 0, border: 'none', cursor: 'pointer',
                  background: n === i ? 'var(--gold)' : 'rgba(255,255,255,0.3)',
                }}
              />
            ))}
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
function GalleryPreview({ rows, lang }) {
  const [active, setActive] = useState(0);
  const i = Math.min(active, Math.max(0, rows.length - 1));
  const s = rows[i] ?? {};

  return (
    <div>
      <div style={{ position: 'relative', borderRadius: 14, overflow: 'hidden', boxShadow: '0 16px 48px rgba(15,31,61,0.2)' }}>
        <div style={{ position: 'relative', aspectRatio: '16/7', minHeight: 200, background: 'var(--navy-dark)' }}>
          {s.url
            ? <img src={s.url} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }} />
            : <NoPhoto label={tx(lang, 'No photo', 'Hakuna picha')} />}
          <div style={{ position: 'absolute', inset: 0, background: 'linear-gradient(to top, var(--navy-dark) 0%, rgba(15,35,71,0.2) 60%, transparent 100%)' }} />

          <div style={{ position: 'absolute', bottom: 36, left: 20, right: 20, zIndex: 2 }}>
            <p style={{ color: 'var(--gold)', fontSize: 9, fontWeight: 800, letterSpacing: '0.14em', textTransform: 'uppercase', marginBottom: 3 }}>
              {i + 1} / {rows.length}
            </p>
            <p className="font-display" style={{ color: '#fff', fontSize: '1.1rem', fontWeight: 800, lineHeight: 1.25, textShadow: '0 2px 8px rgba(0,0,0,0.4)' }}>
              {pick(lang, s.captionEn, s.captionSw)}
            </p>
          </div>

          <div style={{ position: 'absolute', bottom: 12, left: 20, display: 'flex', gap: 5, zIndex: 3 }}>
            {rows.map((_, n) => (
              <button
                key={n}
                type="button"
                onClick={() => setActive(n)}
                aria-label={`Photo ${n + 1}`}
                style={{
                  width: n === i ? 16 : 5, height: 5, borderRadius: 99,
                  padding: 0, border: 'none', cursor: 'pointer',
                  background: n === i ? 'var(--gold)' : 'rgba(255,255,255,0.35)',
                }}
              />
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

// ── Schedule ──────────────────────────────────────────────────────────────────
function SchedulePreview({ rows, lang }) {
  return (
    <div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        {rows.map((s, i) => (
          <div
            key={i}
            className={s.highlight ? 'card card-navy' : 'card'}
            style={{
              display: 'flex', alignItems: 'stretch',
              borderLeft: `4px solid ${s.highlight ? 'var(--gold)' : 'var(--border-strong)'}`,
              borderRadius: 12, overflow: 'hidden', padding: 0,
              boxShadow: s.highlight ? '0 4px 18px rgba(15,31,61,0.15)' : undefined,
            }}
          >
            <div style={{
              flexShrink: 0, width: 96, padding: '14px 12px',
              borderRight: `1px solid ${s.highlight ? 'rgba(255,255,255,0.1)' : 'var(--border-subtle)'}`,
            }}>
              <p style={{ fontSize: 10, fontWeight: 800, letterSpacing: '0.1em', textTransform: 'uppercase', color: s.highlight ? 'var(--gold)' : 'var(--navy)', marginBottom: 2 }}>
                {dayName(s.dayKey, lang) || <span style={{ opacity: 0.5 }}>{tx(lang, 'no day', 'hakuna siku')}</span>}
              </p>
              <p className="font-mono" style={{ fontSize: 11, fontWeight: 600, color: s.highlight ? 'rgba(255,255,255,0.55)' : 'var(--text-secondary)' }}>
                {s.time}
              </p>
            </div>

            <div style={{ flex: 1, padding: '14px 16px', display: 'flex', alignItems: 'center' }}>
              <p style={{ fontSize: 13, fontWeight: s.highlight ? 700 : 600, color: s.highlight ? '#fff' : 'var(--text-primary)', lineHeight: 1.35 }}>
                {pick(lang, s.serviceEn, s.serviceSw)}
              </p>
            </div>

            {s.highlight && (
              <div style={{ padding: '0 14px', display: 'flex', alignItems: 'center', flexShrink: 0 }}>
                <span className="badge badge-gold">{tx(lang, 'Main', 'Muhimu')}</span>
              </div>
            )}
          </div>
        ))}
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
function HoursPreview({ rows, lang }) {
  return (
    <div className="card" style={{ overflow: 'hidden', boxShadow: 'none', border: '1px solid var(--border-default)' }}>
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
            style={{
              display: 'flex', alignItems: 'center', justifyContent: 'space-between',
              padding: '11px 16px', borderRadius: 10, margin: '2px 4px',
              background: i % 2 === 0 ? 'var(--surface-page)' : 'transparent',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <span className="status-dot active" />
              <span style={{ fontSize: 13, fontWeight: 700, color: 'var(--text-primary)' }}>
                {dayName(h.dayKey, lang) || <span style={{ opacity: 0.5 }}>{tx(lang, 'no day', 'hakuna siku')}</span>}
              </span>
            </div>
            <span className="font-mono" style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-secondary)' }}>
              {pick(lang, h.timeEn, h.timeSw)}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

// ── Leadership ────────────────────────────────────────────────────────────────
function StaffPreview({ rows, lang }) {
  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill,minmax(180px,1fr))', gap: 16 }}>
      {rows.map((member, idx) => (
        <div
          key={idx}
          className={member.featured ? 'card card-navy' : 'card'}
          style={{
            overflow: 'hidden', display: 'flex', flexDirection: 'column',
            border: member.featured ? '1px solid var(--gold-dark)' : undefined,
            boxShadow: member.featured ? '0 20px 60px rgba(15,31,61,0.2)' : undefined,
          }}
        >
          <div style={{ position: 'relative', aspectRatio: '3/4', overflow: 'hidden' }}>
            {member.photo
              ? <img
                  src={member.photo}
                  alt={pick(lang, member.altEn, member.altSw)}
                  style={{ width: '100%', height: '100%', objectFit: 'cover', objectPosition: 'center top', display: 'block' }}
                />
              : <NoPhoto label={tx(lang, 'No photo', 'Hakuna picha')} />}
            <div style={{
              position: 'absolute', bottom: 0, left: 0, right: 0, height: 60,
              background: member.featured
                ? 'linear-gradient(to top, var(--navy-dark), transparent)'
                : 'linear-gradient(to top, rgba(15,31,61,0.85), transparent)',
            }} />
          </div>

          <div className="card-body" style={{ display: 'flex', flexDirection: 'column', gap: 3, flex: 1, padding: '12px 14px' }}>
            {(member.badgeEn || member.badgeSw) && (
              <span className={`badge ${member.featured ? 'badge-gold' : 'badge-navy'}`} style={{ alignSelf: 'flex-start', marginBottom: 2 }}>
                {pick(lang, member.badgeEn, member.badgeSw)}
              </span>
            )}
            <h3 className="card-title" style={{ color: member.featured ? '#fff' : undefined, fontSize: '1rem', letterSpacing: '-0.01em' }}>
              {pick(lang, member.nameEn, member.nameSw)}
            </h3>
            <p className="card-subtitle" style={{ color: member.featured ? 'rgba(255,255,255,0.45)' : undefined }}>
              {pick(lang, member.roleEn, member.roleSw)}
            </p>
            {member.bio && (
              <p style={{ fontSize: 11, color: member.featured ? 'rgba(255,255,255,0.55)' : 'var(--text-secondary)', lineHeight: 1.6, marginTop: 4 }}>
                {member.bio}
              </p>
            )}
          </div>
        </div>
      ))}
    </div>
  );
}

// ── Label overlays ────────────────────────────────────────────────────────────
/**
 * A label is not a section — it appears in a dozen places. So this shows what
 * each override DOES: the key, and the text that will replace whatever the
 * page has built in. The two structural keys are drawn as they are used.
 */
function LabelsPreview({ map, lang }) {
  const entries = Object.entries(map);
  return (
    <div className="flex flex-col gap-2">
      {entries.map(([k, v]) => (
        <div key={k} className="card card-body" style={{ padding: '10px 14px' }}>
          <code style={{ fontSize: 11, color: 'var(--text-tertiary)' }}>{k}</code>
          {k === 'days' ? (
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 6 }}>
              {Object.entries(v ?? {}).map(([d, label]) => (
                <span key={d} className="badge badge-neutral">{String(label)}</span>
              ))}
            </div>
          ) : k === 'portal_features' ? (
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 6 }}>
              {(Array.isArray(v) ? v : []).map((f, i) => (
                <span key={i} className="badge badge-navy">
                  <span className="status-dot active" style={{ width: 6, height: 6 }} />
                  {String(f)}
                </span>
              ))}
            </div>
          ) : (
            <p style={{ fontSize: 13, color: 'var(--text-primary)', marginTop: 4, lineHeight: 1.5 }}>
              {String(v ?? '')}
            </p>
          )}
        </div>
      ))}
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

export default function BlockPreview({ blockKey, rows = [], map = {}, lang = 'en' }) {
  // The preview has its own language switch: the editor may be in English
  // while the thing being checked is the Swahili wording, and switching the
  // whole dashboard to see one caption is a poor trade.
  const [previewLang, setPreviewLang] = useState(lang);
  const isMap = blockKey === 'translations_en' || blockKey === 'translations_sw';

  // A translation block is about ONE language, so there is nothing to switch.
  const effective = isMap
    ? (blockKey === 'translations_sw' ? 'sw' : 'en')
    : previewLang;

  const visible = isMap ? [] : rows.filter(r => !isBlank(r));
  const Renderer = RENDERERS[blockKey];

  const body = isMap
    ? (Object.keys(map).length
        ? <LabelsPreview map={map} lang={effective} />
        : <EmptyNote lang={lang}>
            {tx(lang,
              'No overrides yet. Every label on the page falls back to the text built into it.',
              'Hakuna mabadiliko. Kila neno linatumia lililopo kwenye ukurasa.')}
          </EmptyNote>)
    : (visible.length && Renderer
        ? <Renderer rows={visible} lang={effective} />
        : <EmptyNote lang={lang}>
            {tx(lang,
              'Nothing to show yet. While this block is empty the page uses the content built into it — add a row to take over.',
              'Hakuna cha kuonyesha. Wakati sehemu hii ipo tupu ukurasa unatumia maudhui yaliyomo ndani yake — ongeza safu ili kubadilisha.')}
          </EmptyNote>);

  return (
    <div>
      {!isMap && (
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, marginBottom: 12 }}>
          <p className="form-hint" style={{ margin: 0 }}>
            {tx(lang, 'As it will appear on the page', 'Jinsi itakavyoonekana kwenye ukurasa')}
          </p>
          <div className="tabs-pill" style={{ padding: 2 }}>
            {['en', 'sw'].map(l => (
              <button
                key={l}
                type="button"
                onClick={() => setPreviewLang(l)}
                className={`tab-pill${effective === l ? ' active' : ''}`}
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