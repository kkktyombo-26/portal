'use client';
import { useState, useEffect, useCallback, useRef } from 'react';
import { useAuth } from '../../../hooks/useAuth';
import { useTranslation } from '../../../lib/i18n';
import { announcementApi } from '../../../lib/api';
import R2UploadService from '../../../lib/r2UploadService';
import PageHeader from '../../../components/ui/PageHeader';
import Modal from '../../../components/ui/Modal';
import Toast from '../../../components/ui/Toast';

/**
 * ── Visual language: same as the landing page, sidebar and pledges screens ───
 *
 * This page was on a third palette (a cool blue #1B3A6B, a green #1a7a4a, gold
 * #C8A84B and a set of tailwind greys) and carried its identity in decoration:
 * cross, arc and dot-grid motifs, a mouse-tracking parallax, and a different
 * hue per scope. All of that is gone.
 *
 *   1. THE PHOTOGRAPH LEADS. A slide with an image shows it at full strength
 *      under a scrim that is opaque where the words are and clear across the
 *      picture — the landing page's hero, not a 60%-tinted wash. A slide with
 *      no image is plain --navy, with nothing drawn on it.
 *
 *   2. TWO COLOURS, SO SCOPE IS NOT A HUE. Church-wide is the gold badge;
 *      group is the quiet outlined one. Each carries its own icon and its
 *      label in words, so the distinction survives without a third colour.
 *
 *   3. THE GOLD RAIL is the one motif: down the slide's leading edge, down each
 *      list row, down the active thumbnail.
 *
 *   4. NO HEX LITERALS, NO IMPERATIVE STYLE WRITES. Everything is a CSS
 *      variable or a color-mix() of one, and hover / focus / active live in
 *      AN_CSS. The mouse-move parallax listener went with the motifs it moved.
 *
 * ⚠ PageHeader is left as it was — it is shared furniture and is assumed to be
 *   on the dark chrome already. If it is not, it needs the same band as the
 *   pledges screens.
 *
 * ⚠ THIS FILE USED TAILWIND COLOUR CLASSES THAT DO NOT EXIST. `text-ink-muted`
 *   and `border-border` are not in tailwind.config.js (the config replaces the
 *   default colours and defines no `ink` or `border`), so they compiled to
 *   nothing. They are replaced with variables.
 */

// ── Scopes ────────────────────────────────────────────────────────

const SCOPES = {
  church: {
    label: { en: 'Church Wide', sw: 'Kanisa Lote' },
    icon: (
      <svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
        <path d="M12 2L2 7v2h2v11h4v-6h4v6h4V9h2V7L12 2z"/>
      </svg>
    ),
  },
  group: {
    label: { en: 'Group', sw: 'Kikundi' },
    icon: (
      <svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
        <path d="M16 11c1.66 0 2.99-1.34 2.99-3S17.66 5 16 5c-1.66 0-3 1.34-3 3s1.34 3 3 3zm-8 0c1.66 0 2.99-1.34 2.99-3S9.66 5 8 5C6.34 5 5 6.34 5 8s1.34 3 3 3zm0 2c-2.33 0-7 1.17-7 3.5V19h14v-2.5c0-2.33-4.67-3.5-7-3.5zm8 0c-.29 0-.62.02-.97.05 1.16.84 1.97 1.97 1.97 3.45V19h6v-2.5c0-2.33-4.67-3.5-7-3.5z"/>
      </svg>
    ),
  },
};
const scopeOf = (it) => SCOPES[it.scope] || SCOPES.church;
const scopeKey = (it) => (SCOPES[it.scope] ? it.scope : 'church');

const fmtDate = (d) => new Date(d).toLocaleDateString();

// Variables only. Hover, focus and the active state live here.
const AN_CSS = `
  /* ── Slide ─────────────────────────────────────────────────────── */
  .an-slide {
    position: relative; overflow: hidden; border-radius: 12px;
    background: var(--navy);
    min-height: clamp(320px, 46vw, 460px);
    display: flex; flex-direction: column; justify-content: flex-end;
    touch-action: pan-y;
  }
  .an-slide[data-multi='true'] { cursor: grab; }
  .an-slide-bg {
    position: absolute; inset: 0; background-size: cover; background-position: center;
    transform: scale(1.02);
  }
  .an-scrim {
    position: absolute; inset: 0; pointer-events: none;
    background: linear-gradient(to top,
      color-mix(in srgb, var(--navy-dark) 94%, transparent) 0%,
      color-mix(in srgb, var(--navy-dark) 78%, transparent) 28%,
      color-mix(in srgb, var(--navy-dark) 28%, transparent) 60%,
      color-mix(in srgb, var(--navy-dark) 45%, transparent) 100%);
  }
  .an-slide[data-bare='true'] .an-scrim {      /* no photograph: a plain navy ground */
    background: linear-gradient(160deg, var(--navy) 0%, var(--navy-dark) 100%);
  }
  .an-rail {
    position: absolute; left: 0; top: 0; bottom: 0; width: 4px;
    background: linear-gradient(to bottom, var(--gold), var(--gold-dark));
  }

  /* Scope badge on a dark ground */
  .an-badge {
    display: inline-flex; align-items: center; gap: 6px; padding: 4px 10px; border-radius: 99px;
    font-size: 10px; font-weight: 800; letter-spacing: 0.14em; text-transform: uppercase;
  }
  .an-badge[data-scope='church'] { background: var(--gold); color: var(--navy-dark); }
  .an-badge[data-scope='group']  { background: rgba(255,255,255,.12); color: var(--text-inverse); border: 1px solid rgba(255,255,255,.35); }

  /* Scope tag on a light ground */
  .an-tag {
    display: inline-flex; align-items: center; gap: 5px; padding: 2px 9px; border-radius: 99px;
    font-size: 10px; font-weight: 800; letter-spacing: 0.1em; text-transform: uppercase;
  }
  .an-tag[data-scope='church'] { background: color-mix(in srgb, var(--gold) 18%, transparent); color: var(--gold-dark); }
  .an-tag[data-scope='group']  { background: transparent; color: var(--navy); border: 1px solid var(--border-strong); }

  /* Arrows */
  .an-arrow {
    position: absolute; top: 50%; transform: translateY(-50%); z-index: 3;
    width: 38px; height: 38px; border-radius: 50%; cursor: pointer;
    display: flex; align-items: center; justify-content: center;
    font-size: 18px; line-height: 1; font-weight: 700; color: var(--text-inverse);
    background: rgba(255,255,255,.12); border: 1px solid rgba(255,255,255,.28);
    backdrop-filter: blur(6px);
    transition: background var(--dur-fast) var(--ease-default), color var(--dur-fast) var(--ease-default);
  }
  .an-arrow[data-dir='prev'] { left: 14px; }
  .an-arrow[data-dir='next'] { right: 14px; }
  .an-arrow:hover { background: var(--gold); color: var(--navy-dark); border-color: var(--gold); }

  /* Edit / Delete over a photograph */
  .an-act {
    display: inline-flex; align-items: center; gap: 6px; padding: 6px 13px; border-radius: 99px; cursor: pointer;
    font-size: 11px; font-weight: 700; color: var(--text-inverse);
    background: rgba(255,255,255,.12); border: 1px solid rgba(255,255,255,.28); backdrop-filter: blur(4px);
    transition: background var(--dur-fast) var(--ease-default), color var(--dur-fast) var(--ease-default);
  }
  .an-act:hover { background: rgba(255,255,255,.22); }
  .an-act[data-kind='delete']:hover { background: var(--danger); border-color: var(--danger); }

  /* Slide bars, flush to the bottom edge — same as the landing hero */
  .an-bars { position: relative; z-index: 2; display: flex; gap: 2px; width: 100%; }
  .an-bars button {
    flex: 1; height: 3px; padding: 0; border: none; cursor: pointer;
    background: rgba(255,255,255,.22); transition: background var(--dur-slow) var(--ease-default);
  }
  .an-bars button[aria-current='true'] { background: var(--gold); }

  /* ── Thumbnails ────────────────────────────────────────────────── */
  .an-strip {
    display: flex; gap: 10px; overflow-x: auto; padding-bottom: 4px; margin-top: 10px;
    scrollbar-width: none; cursor: grab; user-select: none;
  }
  .an-strip::-webkit-scrollbar { display: none; }
  .an-thumb {
    flex-shrink: 0; width: 170px; text-align: left; padding: 0; overflow: hidden; cursor: pointer;
    background: var(--surface-card); color: var(--text-primary);
    border: 1px solid var(--border-default); border-left: 3px solid var(--border-strong); border-radius: 10px;
    transition: transform var(--dur-fast) var(--ease-default), border-color var(--dur-fast) var(--ease-default);
  }
  .an-thumb:hover { transform: translateY(-2px); }
  .an-thumb[data-scope='church'] { border-left-color: var(--gold); }
  .an-thumb[data-active='true'] { background: var(--navy-dark); color: var(--text-inverse); border-color: var(--gold); }
  .an-thumb-img { position: relative; width: 100%; height: 80px; overflow: hidden; background: var(--navy); }
  .an-thumb-img img { width: 100%; height: 100%; object-fit: cover; display: block; }
  .an-thumb-img::after {
    content: ''; position: absolute; inset: 0;
    background: linear-gradient(to bottom, transparent 30%, color-mix(in srgb, var(--navy-dark) 80%, transparent) 100%);
  }
  .an-thumb-bare { height: 36px; background: var(--navy); display: flex; align-items: center; padding-left: 10px; }

  /* ── List rows ─────────────────────────────────────────────────── */
  .an-row { position: relative; padding: 18px 20px 18px 28px; }
  .an-row::before {
    content: ''; position: absolute; left: 14px; top: 14px; bottom: 14px; width: 3px; border-radius: 2px;
    background: var(--border-strong);
  }
  .an-row[data-scope='church']::before { background: var(--gold); }
  .an-link {
    background: none; border: none; cursor: pointer; padding: 4px 6px; border-radius: 6px;
    display: inline-flex; align-items: center; gap: 5px;
    font-size: 0.75rem; font-weight: 700; color: var(--text-secondary);
    transition: color var(--dur-fast), background var(--dur-fast);
  }
  .an-link:hover { color: var(--navy); background: var(--border-subtle); }
  .an-link[data-kind='delete']:hover { color: var(--danger); background: var(--danger-bg); }

  /* ── Upload field ──────────────────────────────────────────────── */
  .an-drop {
    display: flex; align-items: center; justify-content: center; gap: 8px; margin-top: 4px; padding: 18px 0;
    border: 1.5px dashed var(--border-strong); border-radius: 10px; cursor: pointer;
    font-size: 0.8125rem; color: var(--text-secondary);
    transition: border-color var(--dur-fast), background var(--dur-fast);
  }
  .an-drop:hover { border-color: var(--gold); background: color-mix(in srgb, var(--gold) 8%, transparent); }
  .an-drop[aria-busy='true'] { cursor: default; background: var(--surface-page); }
  .an-drop[aria-busy='true']:hover { border-color: var(--border-strong); }
  .an-remove {
    position: absolute; top: 8px; right: 8px; border: none; cursor: pointer; border-radius: 99px;
    padding: 4px 11px; font-size: 11px; font-weight: 700; color: var(--text-inverse);
    background: color-mix(in srgb, var(--navy-dark) 70%, transparent);
    transition: background var(--dur-fast);
  }
  .an-remove:hover { background: var(--danger); }

  .an-page :is(button, a, input, select, textarea, label):focus-visible { outline: 2px solid var(--gold); outline-offset: 2px; }

  @media (prefers-reduced-motion: reduce) {
    .an-page *, .an-page *::before, .an-page *::after { transition-duration: .01ms !important; }
  }
`;

// ── Swipeable thumbnail strip ─────────────────────────────────────

function ThumbStrip({ items, active, onSelect, lang }) {
  const stripRef = useRef(null);
  const dragRef  = useRef(null);

  const onPointerDown = e => {
    dragRef.current = { x: e.clientX, scroll: stripRef.current.scrollLeft };
    stripRef.current.setPointerCapture(e.pointerId);
  };
  const onPointerMove = e => {
    if (!dragRef.current) return;
    stripRef.current.scrollLeft = dragRef.current.scroll - (e.clientX - dragRef.current.x);
  };
  const onPointerUp = () => { dragRef.current = null; };

  // ⚠ The scrollbar-hiding <style> used to be the strip's FIRST CHILD, so
  //   strip.children[active] pointed one thumbnail too far and the strip
  //   scrolled to the wrong card. The rule is in AN_CSS now and the strip's
  //   children are the thumbnails and nothing else.
  useEffect(() => {
    const strip = stripRef.current;
    if (!strip) return;
    const thumb = strip.children[active];
    if (!thumb) return;
    const { left, width } = thumb.getBoundingClientRect();
    const { left: sl, width: sw } = strip.getBoundingClientRect();
    if (left < sl) strip.scrollLeft -= sl - left + 10;
    else if (left + width > sl + sw) strip.scrollLeft += (left + width) - (sl + sw) + 10;
  }, [active]);

  return (
    <div
      ref={stripRef}
      className="an-strip"
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
    >
      {items.map((it, i) => {
        const sc = scopeOf(it);
        const isActive = i === active;
        return (
          <button
            key={it.id}
            type="button"
            className="an-thumb"
            data-scope={scopeKey(it)}
            data-active={isActive}
            onClick={() => onSelect(i)}
            aria-current={isActive}
          >
            {it.image_url ? (
              <div className="an-thumb-img">
                <img src={it.image_url} alt="" />
              </div>
            ) : (
              <div className="an-thumb-bare" />
            )}

            <div style={{ padding: '8px 11px 10px' }}>
              <span className="font-mono" style={{ display: 'block', fontSize: 9, fontWeight: 700, letterSpacing: '0.12em', textTransform: 'uppercase', color: isActive ? 'var(--gold)' : 'var(--text-tertiary)', marginBottom: 4 }}>
                {sc.label[lang] || sc.label.en}
              </span>
              <p
                className="font-display"
                style={{ fontSize: 12.5, fontWeight: 700, lineHeight: 1.35, letterSpacing: '-0.01em', display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden', marginBottom: 4 }}
              >
                {lang === 'sw' ? it.title_sw : it.title_en}
              </p>
              <p className="font-mono" style={{ fontSize: 10, color: isActive ? 'rgba(255,255,255,.5)' : 'var(--text-tertiary)' }}>
                {fmtDate(it.created_at)}
              </p>
            </div>
          </button>
        );
      })}
    </div>
  );
}

// ── Carousel ──────────────────────────────────────────────────────

function AnnouncementCarousel({ items, lang, user, canManageAny, onDelete, onEdit }) {
  const [active, setActive]  = useState(0);
  const [dragStart, setDrag] = useState(null);
  const autoRef = useRef(null);

  const startAuto = useCallback(() => {
    clearInterval(autoRef.current);
    if (items.length < 2) return;
    // Autoplay is motion nobody asked for; leave it off for people who have
    // asked their device for less of it.
    if (typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
    autoRef.current = setInterval(() => setActive(a => (a + 1) % items.length), 5500);
  }, [items.length]);

  const goTo = i => { setActive((i + items.length) % items.length); startAuto(); };
  const prev = () => goTo(active - 1);
  const next = () => goTo(active + 1);

  useEffect(() => {
    startAuto();
    return () => clearInterval(autoRef.current);
  }, [startAuto]);

  const handlePointerDown = e => setDrag(e.clientX);
  const handlePointerUp   = e => {
    if (dragStart === null) return;
    const delta = e.clientX - dragStart;
    if (Math.abs(delta) > 40) { delta < 0 ? next() : prev(); }
    setDrag(null);
  };

  if (!items.length) return null;

  // ⚠ Deleting the last slide while it was showing left `active` one past the
  //   end, so items[active] was undefined and the page threw. Clamp it.
  const idx    = Math.min(active, items.length - 1);
  const item   = items[idx];
  const sc     = scopeOf(item);
  const canAct = canManageAny || item.author_id === user?.id;
  const multi  = items.length > 1;

  return (
    <div className="mb-8 select-none">
      <div
        className="an-slide"
        data-multi={multi}
        data-bare={!item.image_url}
        onPointerDown={handlePointerDown}
        onPointerUp={handlePointerUp}
      >
        {item.image_url && (
          <div className="an-slide-bg" style={{ backgroundImage: `url(${item.image_url})` }} />
        )}
        <div className="an-scrim" />
        <div className="an-rail" />

        {multi && (
          <>
            <button type="button" className="an-arrow" data-dir="prev" aria-label={lang === 'sw' ? 'Iliyotangulia' : 'Previous'}
              onClick={e => { e.stopPropagation(); prev(); }}>‹</button>
            <button type="button" className="an-arrow" data-dir="next" aria-label={lang === 'sw' ? 'Inayofuata' : 'Next'}
              onClick={e => { e.stopPropagation(); next(); }}>›</button>
          </>
        )}

        {/* Words, bottom-anchored over the scrim */}
        <div style={{ position: 'relative', zIndex: 2, padding: '90px clamp(54px, 7vw, 76px) 26px clamp(26px, 4vw, 40px)' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 16, flexWrap: 'wrap' }}>
            <span className="an-badge" data-scope={scopeKey(item)}>
              {sc.icon}
              {sc.label[lang] || sc.label.en}
            </span>
            <span className="font-mono" style={{ color: 'rgba(255,255,255,.6)', fontSize: 11, letterSpacing: '0.06em' }}>
              {fmtDate(item.created_at)}
            </span>
          </div>

          <h2
            className="font-display"
            style={{ color: 'var(--text-inverse)', fontWeight: 800, fontSize: 'clamp(1.5rem, 3.4vw, 2.4rem)', lineHeight: 1.08, letterSpacing: '-0.03em', marginBottom: 14, maxWidth: '24ch', textShadow: '0 2px 24px rgba(0,0,0,.35)' }}
          >
            {lang === 'sw' ? item.title_sw : item.title_en}
          </h2>

          <p style={{ color: 'rgba(255,255,255,.78)', fontSize: 14.5, lineHeight: 1.75, marginBottom: 22, display: '-webkit-box', WebkitLineClamp: 4, WebkitBoxOrient: 'vertical', overflow: 'hidden', maxWidth: '58ch' }}>
            {lang === 'sw' ? item.body_sw : item.body_en}
          </p>

          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10 }}>
            <span style={{ color: 'rgba(255,255,255,.6)', fontSize: 12, fontWeight: 600 }}>
              {item.author_name}
            </span>

            {/* Edit + Delete — only for the author or someone with tehama:write */}
            {canAct && (
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <button type="button" className="an-act" onClick={e => { e.stopPropagation(); onEdit(item); }}>
                  <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/>
                    <path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/>
                  </svg>
                  {lang === 'sw' ? 'Hariri' : 'Edit'}
                </button>
                <button type="button" className="an-act" data-kind="delete" onClick={e => { e.stopPropagation(); onDelete(item.id); }}>
                  {lang === 'sw' ? 'Futa' : 'Delete'}
                </button>
              </div>
            )}
          </div>
        </div>

        {multi && (
          <div className="an-bars">
            {items.map((_, i) => (
              <button
                key={i}
                type="button"
                onClick={() => goTo(i)}
                aria-label={`${lang === 'sw' ? 'Tangazo' : 'Announcement'} ${i + 1}`}
                aria-current={i === idx}
              />
            ))}
          </div>
        )}
      </div>

      {multi && <ThumbStrip items={items} active={idx} onSelect={goTo} lang={lang} />}
    </div>
  );
}

// ── List row ──────────────────────────────────────────────────────

function AnnouncementRow({ item, lang, user, canManageAny, onDelete, onEdit }) {
  const sc     = scopeOf(item);
  const canAct = canManageAny || item.author_id === user?.id;

  return (
    <div className="an-row" data-scope={scopeKey(item)}>
      <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 16 }}>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 8, flexWrap: 'wrap' }}>
            <span className="an-tag" data-scope={scopeKey(item)}>
              {sc.icon}
              {sc.label[lang] || sc.label.en}
            </span>
            <span className="font-mono" style={{ color: 'var(--text-tertiary)', fontSize: 11, letterSpacing: '0.04em' }}>
              {fmtDate(item.created_at)}
            </span>
          </div>
          <h3 className="font-display" style={{ fontWeight: 700, fontSize: '1.0625rem', color: 'var(--navy)', lineHeight: 1.3, letterSpacing: '-0.02em', marginBottom: 6 }}>
            {lang === 'sw' ? item.title_sw : item.title_en}
          </h3>
          <p style={{ fontSize: 13.5, color: 'var(--text-secondary)', lineHeight: 1.7, marginBottom: 10 }}>
            {lang === 'sw' ? item.body_sw : item.body_en}
          </p>
          <p style={{ fontSize: 11.5, color: 'var(--text-tertiary)', fontWeight: 600 }}>{item.author_name}</p>
        </div>

        {canAct && (
          <div style={{ display: 'flex', alignItems: 'center', gap: 4, flexShrink: 0 }}>
            <button type="button" className="an-link" onClick={() => onEdit(item)}>
              <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/>
                <path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/>
              </svg>
              {lang === 'sw' ? 'Hariri' : 'Edit'}
            </button>
            <button type="button" className="an-link" data-kind="delete" onClick={() => onDelete(item.id)}>
              {lang === 'sw' ? 'Futa' : 'Delete'}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

// ── Image upload field ────────────────────────────────────────────

function ImageUploadField({ value, onChange, lang, onError }) {
  const [uploading, setUploading] = useState(false);
  const [progress, setProgress]  = useState(0);
  const inputRef = useRef(null);

  const handleFile = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      setUploading(true);
      setProgress(0);
      const { secureUrl } = await R2UploadService.uploadFromFile({
        file,
        folder: 'church_portal/announcements',
        onProgress: pct => setProgress(pct),
      });
      onChange(secureUrl);
    } catch (err) {
      onError(err.message || 'Upload failed');
    } finally {
      setUploading(false);
      setProgress(0);
      if (inputRef.current) inputRef.current.value = '';
    }
  };

  if (value) {
    return (
      <div style={{ position: 'relative', borderRadius: 10, overflow: 'hidden', marginTop: 4 }}>
        <img src={value} alt="preview" style={{ width: '100%', height: 140, objectFit: 'cover', display: 'block' }} />
        <button type="button" className="an-remove" onClick={() => onChange('')}>
          {lang === 'sw' ? 'Ondoa' : 'Remove'}
        </button>
      </div>
    );
  }

  return (
    <label className="an-drop" aria-busy={uploading}>
      <input ref={inputRef} type="file" accept="image/*" style={{ display: 'none' }} disabled={uploading} onChange={handleFile} />
      {uploading ? (
        <>
          {/* ⚠ was `animation: 'spin 0.7s linear infinite'` — the config
              renames the keyframes to spin-slow, so there is no `spin`
              keyframe and this sat still. animate-spin is the utility the
              config restores for exactly this. */}
          <span
            className="animate-spin"
            style={{ width: 14, height: 14, border: '2px solid var(--border-strong)', borderTopColor: 'var(--gold)', borderRadius: '50%', display: 'inline-block' }}
          />
          <span className="font-mono">{progress > 0 ? `${progress}%` : (lang === 'sw' ? 'Inapakia...' : 'Uploading...')}</span>
        </>
      ) : (
        <>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/>
            <polyline points="17 8 12 3 7 8"/>
            <line x1="12" y1="3" x2="12" y2="15"/>
          </svg>
          {lang === 'sw' ? 'Pakia picha' : 'Upload image'}
        </>
      )}
    </label>
  );
}

// ── Shared announcement form fields ──────────────────────────────
// Extracted so Create and Edit modals use the exact same markup.

function AnnouncementFormFields({ form, setForm, user, canManageAny, lang, t, showToast }) {
  const set = f => e => setForm(v => ({ ...v, [f]: e.target.value }));

  return (
    <>
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className="field-label">{t('title_english')}</label>
          <input value={form.title_en} onChange={set('title_en')} className="field-input" required />
        </div>
        <div>
          <label className="field-label">{t('title_swahili')}</label>
          <input value={form.title_sw} onChange={set('title_sw')} className="field-input" required />
        </div>
      </div>

      <div>
        <label className="field-label">{t('body_english')}</label>
        <textarea value={form.body_en} onChange={set('body_en')} rows={3} className="field-input resize-none" required />
      </div>

      <div>
        <label className="field-label">{t('body_swahili')}</label>
        <textarea value={form.body_sw} onChange={set('body_sw')} rows={3} className="field-input resize-none" required />
      </div>

      <div>
        <label className="field-label">
          {lang === 'sw' ? 'Picha (si lazima)' : 'Image (optional)'}
        </label>
        <ImageUploadField
          value={form.image_url}
          onChange={url => setForm(v => ({ ...v, image_url: url }))}
          lang={lang}
          onError={msg => showToast(msg, 'error')}
        />
      </div>

      {/* ⚠ Also was `user?.role === 'pastor'`, so the scope selector appeared
          for nobody and every announcement was created with the form's
          default scope of 'church' — including ones a group leader meant
          for their own group. */}
      {canManageAny && (
        <div>
          <label className="field-label">{t('broadcast_to')}</label>
          <select value={form.scope} onChange={set('scope')} className="field-input">
            <option value="church">{t('entire_church')}</option>
            <option value="group">{t('my_group')}</option>
          </select>
        </div>
      )}
    </>
  );
}

// ── Page ──────────────────────────────────────────────────────────

const EMPTY_FORM = { title_en: '', title_sw: '', body_en: '', body_sw: '', scope: 'church', image_url: '' };

function itemToForm(item) {
  return {
    title_en:  item.title_en  || '',
    title_sw:  item.title_sw  || '',
    body_en:   item.body_en   || '',
    body_sw:   item.body_sw   || '',
    scope:     item.scope     || 'church',
    image_url: item.image_url || '',
  };
}


// ── Large screens: whole posters, 2–3 across ──────────────────────
// Paste into the announcements page.js, just above "// ── List row".
// It uses useState/useEffect/useRef, scopeOf, scopeKey and fmtDate,
// which that file already has. No new imports.

function AnnouncementPosters({ items, lang, user, canManageAny, onDelete, onEdit, vw }) {
  const [pos, setPos]     = useState(0);
  const [hover, setHover] = useState(false);
  const dragRef = useRef(null);
  const sw = lang === 'sw';

    const perView = Math.min(vw >= 1280 ? 3 : vw > 768 ? 2 : 1, items.length);
  const maxPos  = items.length - perView;
  const current = Math.min(pos, maxPos);   // stays valid after a delete
  const gap = 20;

  const move = step =>
    setPos(current + step > maxPos ? 0 : current + step < 0 ? maxPos : current + step);

  // Auto-advance. Restarts after manual moves; pauses under the mouse.
  useEffect(() => {
    if (maxPos <= 0 || hover) return undefined;
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return undefined;
    const t = setTimeout(() => setPos(current >= maxPos ? 0 : current + 1), 7000);
    return () => clearTimeout(t);
  }, [current, maxPos, hover]);

  const onPointerDown = e => { dragRef.current = e.clientX; };
  const onPointerUp = e => {
    if (dragRef.current === null) return;
    const delta = e.clientX - dragRef.current;
    dragRef.current = null;
    if (maxPos > 0 && Math.abs(delta) > 40) move(delta < 0 ? 1 : -1);
  };

  const arrow = { position: 'static', transform: 'none' };

  return (
    <div
      className="mb-8"
      style={{ background: 'var(--navy-dark)', padding: vw > 768 ? 20 : 12 }}
      // Mouse only, so a tap on a tablet cannot leave it stuck on pause.
      onPointerEnter={e => { if (e.pointerType === 'mouse') setHover(true); }}
      onPointerLeave={() => { setHover(false); dragRef.current = null; }}
    >
      <div style={{ overflow: 'hidden', touchAction: 'pan-y' }} onPointerDown={onPointerDown} onPointerUp={onPointerUp}>
        <div style={{
          display: 'flex', gap, alignItems: 'stretch', transition: 'transform 0.6s ease',
          transform: `translateX(calc(${-current} * (100% + ${gap}px) / ${perView}))`,
        }}>
          {items.map((it, i) => {
            const sc      = scopeOf(it);
            const title   = sw ? it.title_sw : it.title_en;
            const canAct  = canManageAny || it.author_id === user?.id;
            const visible = i >= current && i < current + perView;

            return (
              <article key={it.id} style={{
                flex: `0 0 calc((100% - ${(perView - 1) * gap}px) / ${perView})`,
                minWidth: 0, display: 'flex', flexDirection: 'column', gap: 10,
                // Off-screen cards are kept out of keyboard focus.
                visibility: visible ? 'visible' : 'hidden', transition: 'visibility 0.6s',
              }}>
                              <div style={{
                  ...(vw > 768 ? { height: 'min(60vh, 520px)' } : { aspectRatio: '4 / 5' }),
                  background: 'var(--navy)', borderRadius: 8,
                  display: 'flex', alignItems: 'center', justifyContent: 'center', overflow: 'hidden',
                }}>
                  {it.image_url ? (
                    <img src={it.image_url} alt={title} draggable={false}
                      style={{ width: '100%', height: '100%', objectFit: 'contain' }} />
                  ) : (
                    <p className="font-display" style={{ padding: 28, textAlign: 'center', fontSize: 26, fontWeight: 800, color: 'var(--text-inverse)' }}>
                      {title}
                    </p>
                  )}
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                  <span className="an-badge" data-scope={scopeKey(it)}>{sc.icon}{sc.label[lang] || sc.label.en}</span>
                  <span style={{ fontSize: 11, color: 'rgba(255,255,255,.6)' }}>{fmtDate(it.created_at)}</span>
                </div>

                {it.image_url && (
                  <h2 className="font-display" style={{ fontSize: 18, fontWeight: 700, lineHeight: 1.3, color: 'var(--text-inverse)' }}>
                    {title}
                  </h2>
                )}

                <p style={{ fontSize: 13.5, lineHeight: 1.7, color: 'rgba(255,255,255,.75)', display: '-webkit-box', WebkitLineClamp: 4, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>
                  {sw ? it.body_sw : it.body_en}
                </p>

                <div style={{ marginTop: 'auto', display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
                  <span style={{ fontSize: 12, fontWeight: 600, color: 'rgba(255,255,255,.55)' }}>{it.author_name}</span>
                  {canAct && (
                    <span style={{ display: 'flex', gap: 8 }}>
                      <button type="button" className="an-act" onClick={() => onEdit(it)}>{sw ? 'Hariri' : 'Edit'}</button>
                      <button type="button" className="an-act" data-kind="delete" onClick={() => onDelete(it.id)}>{sw ? 'Futa' : 'Delete'}</button>
                    </span>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      </div>

      {maxPos > 0 && (
        <div style={{ display: 'flex', justifyContent: 'center', gap: 12, marginTop: 20 }}>
          <button type="button" className="an-arrow" style={arrow} aria-label={sw ? 'Iliyotangulia' : 'Previous'} onClick={() => move(-1)}>‹</button>
          <button type="button" className="an-arrow" style={arrow} aria-label={sw ? 'Inayofuata' : 'Next'} onClick={() => move(1)}>›</button>
        </div>
      )}
    </div>
  );
}

// Picks the layout: posters above 768px, the existing carousel below.
function AnnouncementShowcase(props) {
  const [vw, setVw] = useState(null);

  useEffect(() => {
    const on = () => setVw(window.innerWidth);
    on();
    window.addEventListener('resize', on);
    return () => window.removeEventListener('resize', on);
  }, []);

  if (vw === null) return null;
   return <AnnouncementPosters {...props} vw={vw} />;
}



export default function AnnouncementsPage() {
  const { user, lang, access } = useAuth();
  const { t }          = useTranslation(lang);

  const [items,      setItems]      = useState([]);
  const [loading,    setLoading]    = useState(true);
  const [toast,      setToast]      = useState(null);

  // Create modal
  const [createOpen, setCreateOpen] = useState(false);
  const [createForm, setCreateForm] = useState(EMPTY_FORM);
  const [creating,   setCreating]   = useState(false);

  // Edit modal
  const [editItem,   setEditItem]   = useState(null);   // the item being edited
  const [editForm,   setEditForm]   = useState(EMPTY_FORM);
  const [saving,     setSaving]     = useState(false);

  // Delete confirm
  const [deleteId,   setDeleteId]   = useState(null);

  const showToast = (msg, type = 'success') => {
    setToast({ msg, type });
    setTimeout(() => setToast(null), 3000);
  };

  const fetchItems = useCallback(async () => {
    try {
      setLoading(true);
      const res = await announcementApi.getAll();
      setItems(res.data.data);
    } catch (_) {}
    finally { setLoading(false); }
  }, []);

  useEffect(() => { fetchItems(); }, [fetchItems]);

  // ── Create ──
  const handleCreate = async (e) => {
    e.preventDefault();
    try {
      setCreating(true);
      await announcementApi.create(createForm);
      showToast(lang === 'sw' ? 'Tangazo limechapishwa' : 'Announcement published');
      setCreateOpen(false);
      setCreateForm(EMPTY_FORM);
      fetchItems();
    } catch (err) { showToast(err.message, 'error'); }
    finally { setCreating(false); }
  };

  // ── Open edit modal ──
  const openEdit = (item) => {
    setEditItem(item);
    setEditForm(itemToForm(item));
  };

  const closeEdit = () => {
    setEditItem(null);
    setEditForm(EMPTY_FORM);
  };

  // ── Save edit ──
  const handleUpdate = async (e) => {
    e.preventDefault();
    try {
      setSaving(true);
      await announcementApi.update(editItem.id, editForm);
      showToast(lang === 'sw' ? 'Tangazo limesasishwa' : 'Announcement updated');
      closeEdit();
      fetchItems();
    } catch (err) { showToast(err.message, 'error'); }
    finally { setSaving(false); }
  };

  // ── Delete ──
  const handleDelete = async (id) => {
    try {
      await announcementApi.delete(id);
      showToast(lang === 'sw' ? 'Tangazo limefutwa' : 'Announcement deleted');
      setDeleteId(null);
      fetchItems();
    } catch (err) { showToast(err.message, 'error'); }
  };

  /**
   * ⚠ WHAT WAS HERE, AND WHY THE PAGE WOULD NOT RENDER AT ALL
   * Ref: BSS-KKKT-2026-049
   *
   *     import { canBroadcast } from '../../../lib/auth';
   *     const canPost = canBroadcast(user?.role);
   *
   * lib/auth.js does not export canBroadcast. It was removed at migration
   * 003 along with the other role-name helpers, and its own header lists the
   * replacement — `access.can('tehama', 'read')` — precisely so a removed
   * export would be a visible error rather than a silent false. This page
   * never followed, so the import resolved to undefined and the first render
   * threw "(0 , o.canBroadcast) is not a function". The whole screen was
   * blank, not merely missing a button.
   *
   * smoke/apicalls.js now checks every named import from lib/ against what
   * those files really export, which is what found it.
   */
  const canPost       = Boolean(access?.can?.('tehama', 'read'));

  /**
   * Managing somebody else's announcement — editing or deleting it.
   *
   * ⚠ Was `user?.role === 'pastor'`, in three separate places. 'pastor'
   *   stopped being a role value at migration 003, so that half never
   *   matched anybody: only the author could ever edit or delete, and the
   *   Mchungaji could not touch a post somebody else had made.
   *
   * lib/auth.js maps the old canManageContent to tehama:write, which is the
   * grant this page's own create button sits next to.
   */
  const canManageAny  = Boolean(access?.can?.('tehama', 'write'));
  const carouselItems = items.slice(0, 8);
  const listItems     = items.slice(8);

  return (
    <div className="an-page">
      <style>{AN_CSS}</style>

      

      <PageHeader
        breadcrumb={lang === 'sw' ? 'Mawasiliano' : 'Communication'}
        title={t('announcements')}
        subtitle={lang === 'sw' ? 'Matangazo yanayokuhusu' : 'Announcements relevant to you'}
        action={canPost && (
          <button onClick={() => setCreateOpen(true)} className="btn-primary">
            + {t('new_announcement')}
          </button>
        )}
      />

         {!loading && items.length > 0 && (
        <AnnouncementShowcase
          items={carouselItems}
          lang={lang}
          user={user}
          canManageAny={canManageAny}
          onDelete={setDeleteId}
          onEdit={openEdit}
        />
      )}

      <div className="px-6 py-6 max-w-content">
        {loading ? (
          <div className="py-16 flex justify-center" aria-busy="true">
            <span
              className="animate-spin"
              style={{ width: 20, height: 20, border: '2px solid var(--border-strong)', borderTopColor: 'var(--gold)', borderRadius: '50%', display: 'inline-block' }}
            />
          </div>
        ) : items.length === 0 ? (
          <div style={{ textAlign: 'center', padding: '60px 0' }}>
            <div style={{ width: 3, height: 28, background: 'var(--gold)', borderRadius: 2, margin: '0 auto 16px' }} />
            <p style={{ fontSize: '0.875rem', color: 'var(--text-secondary)' }}>{t('no_data')}</p>
          </div>
        ) : (
          <>
       

            {listItems.length > 0 && (
              <>
                {/* Eyebrow-style divider: hairline, tracked label, hairline */}
                <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 20 }}>
                  <div style={{ flex: 1, height: 1, background: 'var(--border-default)' }} />
                  <span style={{ fontSize: 10, fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.18em', color: 'var(--text-tertiary)' }}>
                    {lang === 'sw' ? 'Zaidi' : 'More'}
                  </span>
                  <div style={{ flex: 1, height: 1, background: 'var(--border-default)' }} />
                </div>

                <div className="card p-0 overflow-hidden">
                  {listItems.map((a, i) => (
                    <div key={a.id}>
                      <AnnouncementRow
                        item={a}
                        lang={lang}
                        user={user}
                        canManageAny={canManageAny}
                        onDelete={setDeleteId}
                        onEdit={openEdit}
                      />
                      {i < listItems.length - 1 && <div className="hairline mx-5" />}
                    </div>
                  ))}
                </div>
              </>
            )}
          </>
        )}
      </div>

      {/* ── Create modal ── */}
      <Modal
        isOpen={createOpen}
        onClose={() => { setCreateOpen(false); setCreateForm(EMPTY_FORM); }}
        title={t('new_announcement')}
      >
        <form onSubmit={handleCreate} className="space-y-4">
          <AnnouncementFormFields
            form={createForm}
            setForm={setCreateForm}
            user={user}
            canManageAny={canManageAny}
            lang={lang}
            t={t}
            showToast={showToast}
          />
          <div className="hairline" />
          <div className="flex gap-3 justify-end">
            <button type="button" onClick={() => { setCreateOpen(false); setCreateForm(EMPTY_FORM); }} className="btn-secondary">
              {t('cancel')}
            </button>
            <button type="submit" disabled={creating} className="btn-primary">
              {creating
                ? <span className="flex items-center gap-2">
                    <span className="w-3.5 h-3.5 border-2 border-white/40 border-t-white rounded-full animate-spin" />
                    {lang === 'sw' ? 'Inachapisha...' : 'Publishing...'}
                  </span>
                : t('publish')}
            </button>
          </div>
        </form>
      </Modal>

      {/* ── Edit modal ── */}
      <Modal
        isOpen={!!editItem}
        onClose={closeEdit}
        title={lang === 'sw' ? 'Hariri Tangazo' : 'Edit Announcement'}
      >
        <form onSubmit={handleUpdate} className="space-y-4">
          <AnnouncementFormFields
            form={editForm}
            setForm={setEditForm}
            user={user}
            canManageAny={canManageAny}
            lang={lang}
            t={t}
            showToast={showToast}
          />
          <div className="hairline" />
          <div className="flex gap-3 justify-end">
            <button type="button" onClick={closeEdit} className="btn-secondary">
              {t('cancel')}
            </button>
            <button type="submit" disabled={saving} className="btn-primary">
              {saving
                ? <span className="flex items-center gap-2">
                    <span className="w-3.5 h-3.5 border-2 border-white/40 border-t-white rounded-full animate-spin" />
                    {lang === 'sw' ? 'Inasasisha...' : 'Saving...'}
                  </span>
                : (lang === 'sw' ? 'Hifadhi' : 'Save changes')}
            </button>
          </div>
        </form>
      </Modal>

      {/* ── Delete confirm ── */}
      <Modal
        isOpen={!!deleteId}
        onClose={() => setDeleteId(null)}
        title={lang === 'sw' ? 'Futa Tangazo?' : 'Delete Announcement?'}
      >
        <p style={{ fontSize: '0.875rem', color: 'var(--text-secondary)' }}>{t('confirm_delete')}</p>
        <div className="hairline mt-5 mb-4" />
        <div className="flex gap-3 justify-end">
          <button onClick={() => setDeleteId(null)} className="btn-secondary">{t('cancel')}</button>
          <button onClick={() => handleDelete(deleteId)} className="btn-danger">{t('delete')}</button>
        </div>
      </Modal>

      <Toast toast={toast} />
    </div>
  );
}