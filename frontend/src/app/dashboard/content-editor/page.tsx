'use client';
// app/(dashboard)/editor/page.tsx   ← keep this file wherever your original lived
//
// ─── WHAT CHANGED ────────────────────────────────────────────────────────────
// Three bugs made this page completely non-functional:
//
//   1. Section keys. The editor edited hero/mission/events_preview/join_cta;
//      the controller's ALLOWED_KEYS had none of them, so every read was a 404
//      and every save a 400 — and then it turned out app/page.jsx does not
//      render those four either. It now edits the seven blocks the page
//      actually reads. See the note by the block config below.
//   2. siteContentApi.updateSection() did not exist — handleSave threw a
//      TypeError that the bare catch reported as "Save failed". Added to
//      lib/api.js (see NOTES.md).
//   3. The read used res.data.content; the controller returns res.data.data,
//      so fields were always {}. Fixed below.
//
// The Stories tab had no backend at all, and three call sites dereferenced an
// undefined `res` while their API calls sat commented out. Worst of them was
// delete, which removed the row from local state, toasted "Deleted", and let
// the story reappear on reload. All of it now goes through storiesApi.
//
// ─── THE PAGE REFUSED THE PEOPLE IT IS FOR (BSS-KKKT-2026-033) ───────────────
// The guard at the bottom read:
//
//     if (!user || !['pastor', 'elder'].includes(user.role)) { …no access… }
//
// Three things were wrong with it at once, and together they shut out
// everyone the parish meant to let in:
//
//   1. The sidebar shows this item on access.can('tehama', 'write') — it is
//      filed under Dawati la IT. So Tehama is offered the page by the nav and
//      then told "Huna ruhusa ya ukurasa huu" by the page. That is what
//      Msimamizi — Tehama hit.
//   2. 'pastor' stopped being a role value at migration 003. The Mchungaji is
//      super_admin now, so he was refused by his own editor too.
//   3. user.role is the PRIMARY role only. Someone whose SECOND role is elder
//      (BSS-KKKT-2026-027) was refused work the parish had given them.
//
// It now asks the grant — the same question the sidebar asks, so the nav item
// and the page cannot disagree again.
//
// ⚠ ONE PERSON LOSES SOMETHING: the elder. The old list admitted them, but
//   the sidebar has never drawn this item for an elder — they hold tehama
//   'none' — so the only way one reached this page was by typing the URL.
//   Matching the nav is what makes the two agree, and this screen is filed
//   under Dawati la IT. If the parish wants elders editing the public site,
//   that is a matrix decision (give elder tehama:write), not a second list
//   of role names here.
//
// ⚠ THE SERVER HAS NOT BEEN FIXED. The routes still gate on
//   authorize('pastor', 'elder'), which resolves to super_admin + elder. So
//   admin:tehama now reaches the page and gets 403 from every call to
//   /api/site-content and /api/stories. The failures are shown rather than
//   swallowed (see BlockEditor), but the real repair is on the routes:
//
//     routes/siteContentRoutes.js  authorize('pastor','elder')
//     routes/storiesRoutes.js      authorize('pastor','elder')
//                                → requireModule('tehama', 'write')
//                                  or authorize('super_admin','admin:tehama')
//
//   Until that lands, only the Mchungaji and a Mzee wa Kanisa can actually
//   save anything here.
//
// ─── WHAT IS NEW ─────────────────────────────────────────────────────────────
//   • The story editor is a split pane: form on the left, preview on the right,
//     with a "Draft" tab (rendered through the same renderer the public site
//     uses) and a "Deployed" tab (an iframe of the real public URL).
//   • Images upload through the system service (R2UploadService) from both the
//     cover-image field and the content toolbar. No pasted bucket URLs.
//   • Links: a markdown link button in the content toolbar, and validated
//     LinkFields for every CTA href. Unsafe schemes are refused here and again
//     server-side.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useAuth } from '../../../hooks/useAuth';
import { siteContentApi } from '../../../lib/api';
import { storiesApi } from '../../../lib/storiesApi';
import PageHeader from '../../../components/ui/PageHeader';
import PreviewPane from '../../../components/editor/PreviewPane';
import BlockPreview from '../../../components/editor/BlockPreview';
import MarkdownToolbar from '../../../components/editor/MarkdownToolbar';
import ImageField from '../../../components/editor/ImageField';
import { INPUT, tx } from '../../../components/editor/editorShared';
import { renderRichText, escapeText } from '../../../lib/richText';
import { BLOCKS, BLOCK_KEYS, label as blockLabel } from '../../../lib/siteBlocks';
import { UPLOAD_FOLDERS } from '../../../lib/uploadImage';

// ─── Types (mirroring backend) ────────────────────────────────────────────────
//
// ⚠ THE EDITOR WAS EDITING FOUR BLOCKS THE HOMEPAGE DOES NOT READ
// Ref: BSS-KKKT-2026-035
//
// It edited hero / mission / events_preview / join_cta. app/page.jsx reads
// hero_slides, gallery_slides, schedule, pastor_hours, staff and the two
// translation overlays — and nothing else. So a save here changed nothing a
// visitor could see, and three of the four "deployed" anchors (#mission,
// #matukio, #jiunge) pointed at ids the page does not have. The Deployed tab
// was showing the homepage correctly; the homepage simply never contained
// what was being edited.
//
// The blocks now come from lib/siteBlocks.js, which is generated from the
// server's config/siteBlocks.js. One description, three users: the server
// validates against it, this form draws from it, and the landing page reads
// the fields it names.

type BlockKey = string;

interface BlockRow { [key: string]: unknown }

interface Story {
  id: string;
  slug: string;
  title: string;
  excerpt: string;
  content: string;
  coverImage?: string;
  /** R2 object key for coverImage — kept so the object can be cleaned up. */
  coverImageKey?: string;
  published: boolean;
  publishedAt?: string | null;
  authorId: string;
  tags: string[];
  createdAt: string;
  updatedAt: string;
}

interface FieldSpec {
  key: string;
  kind: string;
  max?: number;
  lineMax?: number;
  image?: boolean;
  required?: boolean;
  labelEn?: string;
  labelSw?: string;
}

/** An empty row for a block, so a new row is never half a shape. */
function emptyRow(blockKey: BlockKey): BlockRow {
  const row: BlockRow = {};
  for (const spec of (BLOCKS[blockKey]?.item ?? []) as FieldSpec[]) {
    if (spec.kind === 'bool')       row[spec.key] = false;
    else if (spec.kind === 'lines') row[spec.key] = [];
    else if (spec.kind === 'cta')   row[spec.key] = { label: '', labelSw: '', href: '', external: false };
    else                            row[spec.key] = '';
  }
  return row;
}

// ─── Toast ────────────────────────────────────────────────────────────────────
// Uses the design-system .toast pattern: navy bg, gold/success/danger left border.
function Toast({ message, type }: { message: string; type: 'success' | 'error' }) {
  return (
    <div
      className={[
        'fixed bottom-6 right-6 z-[60] flex items-center gap-3',
        'bg-[var(--navy)] text-white text-sm font-medium',
        'rounded-md px-4 py-3 shadow-xl min-w-[260px] max-w-[420px]',
        'border-l-[3px]',
        type === 'success' ? 'border-[var(--success)]' : 'border-[var(--danger)]',
      ].join(' ')}
    >
      {type === 'success' ? (
        <svg width="15" height="15" viewBox="0 0 15 15" fill="none" className="flex-shrink-0">
          <path d="M2 7.5l3.5 3.5 7.5-7" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      ) : (
        <svg width="15" height="15" viewBox="0 0 15 15" fill="none" className="flex-shrink-0">
          <circle cx="7.5" cy="7.5" r="6" stroke="currentColor" strokeWidth="1.5" />
          <path d="M7.5 4v4M7.5 10.5v.5" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" />
        </svg>
      )}
      <span className="min-w-0">{message}</span>
    </div>
  );
}

/** Toast state + a timer that is actually cleared on unmount. The original
 *  leaked its setTimeout, and BlockEditor is keyed by block so it
 *  remounts on every sidebar click. */
function useToast() {
  const [toast, setToast] = useState<{ message: string; type: 'success' | 'error' } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);

  const showToast = useCallback((message: string, type: 'success' | 'error') => {
    setToast({ message, type });
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setToast(null), 3500);
  }, []);

  return { toast, showToast };
}

/** Pull a usable message off the error our axios interceptor rethrows. */
function errMessage(err: unknown, fallback: string): string {
  if (err && typeof err === 'object' && 'message' in err) {
    const m = (err as { message?: unknown }).message;
    if (typeof m === 'string' && m) return m;
  }
  return fallback;
}

// ─── The editing surface ──────────────────────────────────────────────────────
/**
 * The block, drawn the way the public page draws it, with every field editable
 * where it appears. Ref: BSS-KKKT-2026-051
 *
 * ⚠ THE FORM COLUMN IS GONE. It held RowField, RowCard and MapBlockEditor —
 *   around three hundred lines whose whole job was to name fields that the
 *   preview beside them was already drawing. Clicking the words is fewer
 *   steps and cannot name the wrong field.
 *
 *   What that column could do and this cannot: show every field of every row
 *   at once. Three fields have no text on the page to click, so they moved to
 *   the ⚙ on the row they belong to (button links, slide id, image alt).
 *
 * Nothing about loading or saving changed — same getSection, same
 * updateSection, same ignoredFields check.
 */
function BlockEditor({
  blockKey, lang, onDirty,
}: {
  blockKey: BlockKey;
  lang: string;
  onDirty?: (dirty: boolean) => void;
}) {
  const block  = BLOCKS[blockKey];
  const isMap  = block.kind === 'map';

  const [rows, setRows]       = useState<BlockRow[]>([]);
  const [map, setMap]         = useState<Record<string, unknown>>({});
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [saving, setSaving]   = useState(false);
  const [dirty, setDirty]     = useState(false);
  const [view, setView]       = useState<'edit' | 'live'>('edit');
  const [copyLang, setCopy]   = useState<string>(lang);
  const { toast, showToast }  = useToast();

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setDirty(false);
    setLoadError('');
    siteContentApi.getSection(blockKey)
      .then(res => {
        if (cancelled) return;
        const data = res.data?.data;
        if (isMap) setMap((data && typeof data === 'object' && !Array.isArray(data)) ? data : {});
        else       setRows(Array.isArray(data) ? data : []);
      })
      // A failure here is NOT an empty block. Swallowing it showed a blank
      // form, which reads as "this block has no content" — and somebody
      // types it all in again and then cannot save.
      .catch(err => {
        if (cancelled) return;
        setRows([]); setMap({});
        setLoadError(errMessage(err, tx(lang, 'Could not load this block.', 'Imeshindwa kupakia sehemu hii.')));
      })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [blockKey]); // eslint-disable-line react-hooks/exhaustive-deps

  // The parent needs this to stop a sidebar click from throwing the work away.
  useEffect(() => { onDirty?.(dirty); }, [dirty, onDirty]);

  /**
   * Everything the preview needs to write back. The setters all take the
   * previous value as an argument, so this object does not depend on `rows`
   * and a keystroke cannot be dropped by a stale closure.
   */
  const edit = useMemo(() => ({
    on: true,
    folder: UPLOAD_FOLDERS.landing,
    max: block.max,
    full: !isMap && rows.length >= block.max,
    set: (i: number, key: string, val: unknown) => {
      setRows(r => r.map((row, idx) => (idx === i ? { ...row, [key]: val } : row)));
      setDirty(true);
    },
    setMap: (next: Record<string, unknown>) => { setMap(next); setDirty(true); },
    add: () => {
      setRows(r => (r.length >= block.max ? r : [...r, emptyRow(blockKey)]));
      setDirty(true);
    },
    remove: (i: number) => {
      setRows(r => r.filter((_, idx) => idx !== i));
      setDirty(true);
    },
    move: (i: number, dir: -1 | 1) => {
      setRows(r => {
        const j = i + dir;
        if (j < 0 || j >= r.length) return r;
        const next = [...r];
        [next[i], next[j]] = [next[j], next[i]];
        return next;
      });
      setDirty(true);
    },
  }), [blockKey, block.max, isMap, rows.length]);

  const handleSave = async () => {
    setSaving(true);
    try {
      const res = await siteContentApi.updateSection(blockKey, isMap ? map : rows);
      setDirty(false);
      const ignored: string[] = res.data?.ignoredFields ?? [];
      if (ignored.length) {
        showToast(tx(lang,
          `Saved, but the server ignored: ${ignored.join(', ')}`,
          `Imehifadhiwa, lakini seva imepuuza: ${ignored.join(', ')}`), 'error');
      } else {
        showToast(tx(lang, 'Saved — the public page now shows this.', 'Imehifadhiwa — ukurasa wa umma unaonyesha hivi sasa.'), 'success');
      }
    } catch (err) {
      showToast(errMessage(err, tx(lang, 'Save failed', 'Hitilafu ya kuhifadhi')), 'error');
    } finally {
      setSaving(false);
    }
  };

  // Ctrl/⌘-S, because the hands are already on the keyboard.
  const saveRef = useRef(handleSave);
  saveRef.current = handleSave;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.key === 's' && (e.metaKey || e.ctrlKey))) return;
      e.preventDefault();
      if (dirty && !saving) saveRef.current();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [dirty, saving]);

  /**
   * The URL the Live tab frames.
   *
   * ⚠ ?lang=, NOT localStorage (BSS-KKKT-2026-055).
   *
   * The frame is same-origin, so it shares localStorage with the dashboard —
   * and 'church_lang' is the SAME key hooks/useAuth.jsx reads and writes. So
   * writing it here to steer the frame would silently change the dashboard's
   * own language on its next load. app/page.jsx takes ?lang= as a read-only
   * override instead, so steering the frame leaves everything else alone.
   *
   * The query has to come before the fragment, so the anchor is split rather
   * than concatenated — '/#home' becomes '/?lang=sw#home', not '/#home?lang=sw'
   * which is a fragment containing a question mark and does nothing.
   */
  const liveSrc = (() => {
    const [path, hash] = String(block.anchor || '/').split('#');
    const q = `${path || '/'}${(path || '/').includes('?') ? '&' : '?'}lang=${copyLang}`;
    return hash ? `${q}#${hash}` : q;
  })();

  /**
   * Put the frame on the section this block belongs to.
   *
   * ⚠ A hash in the src is not enough. The landing page renders its sections
   *   only after /api/site-content answers, so at the moment the frame fires
   *   `load` the element the hash names usually does not exist yet — and the
   *   hero is minHeight:100svh, which fills the frame, so what you get is the
   *   banner whichever block you are editing.
   *
   *   Same-origin, so this can wait for the element and scroll to it. Bounded
   *   at ~3s: if the section never appears the frame simply stays at the top,
   *   which is what it did before.
   */
  const scrollFrameToSection = (e: React.SyntheticEvent<HTMLIFrameElement>) => {
    const id = String(block.anchor || '').split('#')[1];
    if (!id) return;
    const frame = e.currentTarget;
    let tries = 0;
    const find = () => {
      tries += 1;
      try {
        const doc = frame.contentDocument;
        const el  = doc?.getElementById(id);
        if (el) {
          // scrollIntoView rather than setting location.hash: it does not add
          // a history entry inside the frame and does not fight the page's
          // own scroll-margin-top.
          el.scrollIntoView({ block: 'start' });
          return;
        }
      } catch {
        return;   // cross-origin for some reason — leave it at the top
      }
      if (tries < 20) setTimeout(find, 150);
    };
    setTimeout(find, 150);
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center py-16">
        <div className="w-5 h-5 rounded-full border-2 border-[var(--gold)] border-t-transparent animate-spin" />
      </div>
    );
  }

  const count = isMap ? Object.keys(map).length : rows.length;

  return (
    <div className="flex flex-col min-h-0 h-full">
      {/* Block bar — what you are editing, and the two ways to look at it */}
      <div className="flex items-center justify-between gap-3 px-6 py-3 border-b border-[var(--border-subtle)]">
        <div className="min-w-0">
          <h2 className="text-sm font-semibold text-[var(--text-primary)] truncate">
            {blockLabel(block, lang)}
          </h2>
          <p className="text-xs text-[var(--text-tertiary)]">
            {isMap
              ? tx(lang, `${count} label overrides`, `Maneno ${count} yamebadilishwa`)
              : tx(lang, `${count} of ${block.max}`, `${count} kati ya ${block.max}`)}
          </p>
        </div>
        <div className="tabs-pill flex-shrink-0" style={{ padding: 2 }}>
          {(['edit', 'live'] as const).map(v => (
            <button
              key={v}
              type="button"
              onClick={() => setView(v)}
              className={`tab-pill${view === v ? ' active' : ''}`}
              style={{ padding: '3px 12px', fontSize: 11 }}
            >
              {v === 'edit'
                ? tx(lang, 'Edit', 'Hariri')
                : tx(lang, 'Live site', 'Tovuti halisi')}
            </button>
          ))}
        </div>
      </div>

      <div className="flex-1 min-h-0 overflow-auto p-6">
        {loadError && <div className="banner banner-danger text-sm mb-4">{loadError}</div>}

        {view === 'edit' ? (
          <BlockPreview
            blockKey={blockKey}
            rows={rows}
            map={map}
            lang={lang}
            edit={edit}
            onCopyLang={setCopy}
          />
        ) : (
          /* The real public page, which reads these same blocks from the
             database — so with nothing unsaved, this is what a visitor sees. */
          <div className="flex flex-col gap-3">
            {dirty && (
              <div className="banner banner-warning text-sm">
                {tx(lang,
                  'Unsaved changes are not here yet — this is the page as it stands.',
                  'Mabadiliko yasiyohifadhiwa hayapo hapa — huu ni ukurasa kama ulivyo sasa.')}
              </div>
            )}
            <iframe
              // ⚠ Keyed on the language so switching EN/SW reloads the frame
              //   rather than leaving the previous one up.
              key={`${liveSrc}`}
              src={liveSrc}
              title={tx(lang, 'The public page', 'Ukurasa wa umma')}
              onLoad={scrollFrameToSection}
              style={{
                width: '100%', height: '68vh', minHeight: 420, background: '#fff',
                border: '1px solid var(--border-default)', borderRadius: 12,
              }}
            />
            <div className="flex items-center justify-between gap-3">
              <a
                href={liveSrc}
                target="_blank"
                rel="noreferrer"
                className="btn btn-ghost btn-sm self-start"
              >
                {tx(lang, 'Open in a new tab', 'Fungua kwenye kichupo kipya')}
              </a>
              {/* ⚠ The frame measures its OWN width, so below 768px the public
                  page renders its phone layout. On a narrow laptop that is
                  what you are looking at, and it is not what a desktop
                  visitor sees — so it says so rather than misleading. */}
              <span className="text-[11px] text-[var(--text-tertiary)]">
                {tx(lang,
                  'Shown at this panel\u2019s width, signed in as you.',
                  'Inaonyeshwa kwa upana wa paneli hii, umeingia kama wewe.')}
              </span>
            </div>
          </div>
        )}
      </div>

      {/* Save bar */}
      <div className="sticky bottom-0 border-t border-[var(--border-subtle)] px-6 py-4 flex items-center justify-between bg-[var(--surface-page)]">
        <span className={`text-xs ${dirty ? 'text-[var(--warning)]' : 'text-[var(--text-tertiary)]'}`}>
          {dirty
            ? tx(lang, 'Unsaved changes', 'Mabadiliko hayajahifadhiwa')
            : tx(lang, 'No changes', 'Hakuna mabadiliko')}
        </span>
        <button
          onClick={handleSave}
          disabled={!dirty || saving}
          className="btn btn-primary btn-sm disabled:opacity-40 flex items-center gap-2"
        >
          {saving && <div className="w-3.5 h-3.5 rounded-full border-2 border-[var(--navy-dark)] border-t-transparent animate-spin" />}
          {saving ? tx(lang, 'Saving…', 'Inahifadhi…') : tx(lang, 'Save changes', 'Hifadhi')}
        </button>
      </div>

      {toast && <Toast {...toast} />}
    </div>
  );
}

// ─── Story row ────────────────────────────────────────────────────────────────
function StoryRow({
  story, lang, busy, onEdit, onDelete, onTogglePublish,
}: {
  story: Story;
  lang: string;
  busy: boolean;
  onEdit: (s: Story) => void;
  onDelete: (id: string) => void;
  onTogglePublish: (s: Story) => void;
}) {
  return (
    <div className="flex items-start gap-4 px-6 py-4 border-b border-[var(--border-subtle)] last:border-0 hover:bg-[var(--surface-page)] transition-colors">
      {story.coverImage && (
        <img
          src={story.coverImage}
          alt=""
          className="w-12 h-12 rounded object-cover flex-shrink-0 bg-[var(--surface-page)]"
        />
      )}
      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-2 mb-1">
          {/* Published / Draft badge — design-system badge tokens */}
          <span className={`badge ${story.published ? 'badge-success' : 'badge-warning'}`}>
            <span className={`status-dot ${story.published ? 'active' : 'pending'}`} />
            {story.published
              ? tx(lang, 'Published', 'Imechapishwa')
              : tx(lang, 'Draft', 'Rasimu')}
          </span>
          {story.tags.slice(0, 2).map(t => (
            <span key={t} className="badge badge-navy">{t}</span>
          ))}
        </div>
        <p className="text-sm font-semibold text-[var(--text-primary)] truncate">{story.title}</p>
        <p className="text-xs text-[var(--text-tertiary)] truncate mt-0.5">{story.excerpt}</p>
      </div>
      <div className="flex items-center gap-1 flex-shrink-0">
        <button
          onClick={() => onTogglePublish(story)}
          disabled={busy}
          className="btn btn-ghost btn-sm disabled:opacity-40"
        >
          {story.published
            ? tx(lang, 'Unpublish', 'Ondoa')
            : tx(lang, 'Publish', 'Chapisha')}
        </button>
        <button
          onClick={() => onEdit(story)}
          className="btn btn-ghost btn-icon btn-sm"
          title={tx(lang, 'Edit', 'Hariri')}
        >
          <svg width="13" height="13" viewBox="0 0 13 13" fill="none">
            <path d="M9 1.5l2.5 2.5L3.5 11.5H1v-2.5L9 1.5z" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" />
          </svg>
        </button>
        <button
          onClick={() => onDelete(story.id)}
          disabled={busy}
          className="btn btn-ghost btn-icon btn-sm text-[var(--danger)] hover:bg-[var(--danger-bg)] disabled:opacity-40"
          title={tx(lang, 'Delete', 'Futa')}
        >
          <svg width="13" height="13" viewBox="0 0 13 13" fill="none">
            <path d="M1.5 3h10M4.5 3V1.5h4V3M5 5.5v4M8 5.5v4M2.5 3l.75 8h7.5L11.5 3H2.5z"
              stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </button>
      </div>
    </div>
  );
}

// ─── Story edit page (split pane) ─────────────────────────────────────────────
// Was a modal. A modal cannot hold a preview without becoming a window inside
// a window, and the preview is the reason this screen exists — so editing now
// takes over the tab, with the form on the left and the preview on the right.
function StoryEditor({
  story, lang, onClose, onSaved,
}: {
  story: Partial<Story>;
  lang: string;
  onClose: () => void;
  onSaved: (s: Story, created: boolean) => void;
}) {
  const isNew = !story.id;
  const [form, setForm] = useState<Partial<Story>>({
    title: '', excerpt: '', content: '', coverImage: '', coverImageKey: '', tags: [], published: false,
    ...story,
  });
  const [tagInput, setTagInput] = useState('');
  const [saving, setSaving]     = useState(false);
  const [error, setError]       = useState('');
  const [fieldError, setField]  = useState<string | null>(null);

  const set = <K extends keyof Story>(k: K, v: Story[K] | undefined) =>
    setForm(p => ({ ...p, [k]: v }));

  const addTag = () => {
    const t = tagInput.trim();
    if (t && !(form.tags ?? []).includes(t)) set('tags', [...(form.tags ?? []), t]);
    setTagInput('');
  };
  const removeTag = (t: string) => set('tags', (form.tags ?? []).filter(x => x !== t));

  const handleSave = async () => {
    if (!form.title?.trim()) {
      setField('title');
      setError(tx(lang, 'Title is required', 'Kichwa kinahitajika'));
      return;
    }
    setSaving(true);
    setError('');
    setField(null);
    try {
      // FIXED: both branches used to be commented out while `res.data.story`
      // was still read off an undefined `res`, so saving always "failed".
      const payload = {
        title:         form.title,
        excerpt:       form.excerpt ?? '',
        content:       form.content ?? '',
        coverImage:    form.coverImage ?? '',
        coverImageKey: form.coverImageKey ?? '',
        tags:          form.tags ?? [],
        published:     Boolean(form.published),
      };
      const res = isNew
        ? await storiesApi.create(payload)
        : await storiesApi.update(story.id as string, payload);
      onSaved(res.data.story as Story, isNew);
    } catch (err) {
      setError(errMessage(err, tx(lang, 'Failed to save', 'Imeshindwa kuhifadhi')));
    } finally {
      setSaving(false);
    }
  };

  const contentRef = useRef<HTMLTextAreaElement | null>(null);
  const draftHtml  = useMemo(() => renderRichText(form.content ?? ''), [form.content]);

  const draftHeader = useMemo(() => (
    <div className="mb-5">
      {form.coverImage && (
        <img src={form.coverImage} alt="" className="w-full rounded mb-4 object-cover max-h-60" />
      )}
      <h1 className="text-xl font-semibold text-[var(--text-primary)] leading-snug">
        {form.title || tx(lang, 'Untitled story', 'Hadithi bila kichwa')}
      </h1>
      {form.excerpt && (
        <p
          className="text-sm text-[var(--text-secondary)] mt-2"
          dangerouslySetInnerHTML={{ __html: escapeText(form.excerpt) }}
        />
      )}
      {(form.tags ?? []).length > 0 && (
        <div className="flex flex-wrap gap-1.5 mt-3">
          {(form.tags ?? []).map(t => <span key={t} className="badge badge-navy">{t}</span>)}
        </div>
      )}
      <hr className="mt-4 border-[var(--border-subtle)]" />
    </div>
  ), [form.coverImage, form.title, form.excerpt, form.tags, lang]);

  // Only a published story with a slug has a live URL worth framing.
  const deployedPath = form.published && form.slug ? `/stories/${form.slug}` : null;

  return (
    <div className="flex min-h-0 h-full">
      {/* Form column */}
      <div className="flex-1 min-w-0 flex flex-col">
        <div className="flex items-center justify-between gap-3 px-6 py-3 border-b border-[var(--border-subtle)]">
          <div className="flex items-center gap-2 min-w-0">
            <button onClick={onClose} className="btn btn-ghost btn-icon btn-sm" title={tx(lang, 'Back to list', 'Rudi kwenye orodha')}>
              <svg width="13" height="13" viewBox="0 0 13 13" fill="none">
                <path d="M8 2L3.5 6.5 8 11" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </button>
            <h2 className="text-sm font-semibold text-[var(--text-primary)] truncate">
              {isNew
                ? tx(lang, 'New story', 'Hadithi Mpya')
                : tx(lang, 'Edit story', 'Hariri Hadithi')}
            </h2>
            {!isNew && (
              <span className={`badge ${form.published ? 'badge-success' : 'badge-warning'}`}>
                {form.published ? tx(lang, 'Published', 'Imechapishwa') : tx(lang, 'Draft', 'Rasimu')}
              </span>
            )}
          </div>
          <div className="flex items-center gap-2 flex-shrink-0">
            <button onClick={onClose} className="btn btn-secondary btn-sm">
              {tx(lang, 'Cancel', 'Ghairi')}
            </button>
            <button
              onClick={handleSave}
              disabled={saving}
              className="btn btn-primary btn-sm disabled:opacity-40 flex items-center gap-2"
            >
              {saving && <div className="w-3.5 h-3.5 rounded-full border-2 border-[var(--navy-dark)] border-t-transparent animate-spin" />}
              {saving ? tx(lang, 'Saving…', 'Inahifadhi…') : tx(lang, 'Save', 'Hifadhi')}
            </button>
          </div>
        </div>

        <div className="flex flex-col gap-4 p-6 flex-1 overflow-auto">
          {/* Title */}
          <div className="flex flex-col gap-1.5">
            <label className="form-label">{tx(lang, 'Title', 'Kichwa')} *</label>
            <input
              type="text"
              className={`${INPUT} ${fieldError === 'title' ? 'border-[var(--danger)]' : ''}`}
              value={form.title ?? ''}
              onChange={e => { set('title', e.target.value); if (fieldError === 'title') setField(null); }}
              placeholder={tx(lang, 'Story title…', 'Jina la hadithi…')}
            />
            {!isNew && form.slug && (
              <p className="text-[11px] text-[var(--text-tertiary)]">
                {tx(lang, 'URL', 'Kiungo')}: /stories/{form.slug}
                {form.published && ` · ${tx(lang,
                  'renaming the title does not change this link',
                  'kubadilisha kichwa hakubadilishi kiungo hiki')}`}
              </p>
            )}
          </div>

          {/* Excerpt */}
          <div className="flex flex-col gap-1.5">
            <label className="form-label">{tx(lang, 'Excerpt', 'Muhtasari')}</label>
            <textarea
              className={`${INPUT} min-h-[70px] resize-y`}
              value={form.excerpt ?? ''}
              onChange={e => set('excerpt', e.target.value)}
              placeholder={tx(lang, 'Short description shown in previews…', 'Maelezo mafupi…')}
            />
          </div>

          {/* Cover image — uploaded through the system service */}
          <ImageField
            label={tx(lang, 'Cover image', 'Picha ya Jalada')}
            value={form.coverImage ?? ''}
            onChange={(url, key) => setForm(p => ({ ...p, coverImage: url, coverImageKey: key ?? '' }))}
            lang={lang}
            folder={UPLOAD_FOLDERS.stories}
          />

          {/* Content — markdown, with link + image buttons */}
          <div className="flex flex-col gap-1.5">
            <label className="form-label">{tx(lang, 'Content', 'Maudhui')}</label>
            <div>
              <MarkdownToolbar
                textareaRef={contentRef}
                value={form.content ?? ''}
                onChange={val => set('content', val)}
                lang={lang}
                folder={UPLOAD_FOLDERS.stories}
              />
              <textarea
                ref={contentRef}
                className={`${INPUT} min-h-[260px] resize-y rounded-t-none leading-relaxed`}
                value={form.content ?? ''}
                onChange={e => set('content', e.target.value)}
                placeholder={tx(lang,
                  'Write the story… Markdown: **bold**, ## heading, [link](/page)',
                  'Andika hadithi… Markdown: **mazito**, ## kichwa, [kiungo](/ukurasa)')}
              />
            </div>
            <p className="text-[11px] text-[var(--text-tertiary)]">
              {tx(lang,
                'Markdown is sanitised before it reaches the public page — scripts and inline event handlers are stripped.',
                'Markdown husafishwa kabla ya kufika kwenye ukurasa wa umma — hati na vitendo vya ndani huondolewa.')}
            </p>
          </div>

          {/* Tags */}
          <div className="flex flex-col gap-1.5">
            <label className="form-label">{tx(lang, 'Tags', 'Lebo')}</label>
            <div className="flex gap-2">
              <input
                type="text"
                className={`${INPUT} flex-1`}
                value={tagInput}
                onChange={e => setTagInput(e.target.value)}
                onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); addTag(); } }}
                placeholder={tx(lang, 'Type a tag and press Enter…', 'Andika lebo…')}
              />
              <button onClick={addTag} className="btn btn-secondary btn-sm">
                {tx(lang, 'Add', 'Ongeza')}
              </button>
            </div>
            {(form.tags ?? []).length > 0 && (
              <div className="flex flex-wrap gap-2 mt-1">
                {(form.tags ?? []).map(t => (
                  <span key={t} className="badge badge-navy inline-flex items-center gap-1.5">
                    {t}
                    <button
                      onClick={() => removeTag(t)}
                      className="hover:text-[var(--danger)] transition-colors"
                      aria-label={`Remove tag ${t}`}
                    >
                      <svg width="9" height="9" viewBox="0 0 9 9" fill="none">
                        <path d="M1 1l7 7M8 1L1 8" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
                      </svg>
                    </button>
                  </span>
                ))}
              </div>
            )}
          </div>

          {/* Publish toggle — using design-system .switch */}
          <label className="field-row cursor-pointer select-none">
            <span className="switch">
              <input
                type="checkbox"
                checked={form.published ?? false}
                onChange={e => set('published', e.target.checked)}
              />
              <span className="switch-track" />
              <span className="switch-thumb" />
            </span>
            <span className="text-sm text-[var(--text-primary)]">
              {isNew
                ? tx(lang, 'Publish immediately', 'Chapisha mara moja')
                : tx(lang, 'Published on the public site', 'Imechapishwa kwenye tovuti ya umma')}
            </span>
          </label>

          {error && <p className="banner banner-danger text-sm">{error}</p>}
        </div>
      </div>

      {/* Preview column */}
      <div className="hidden lg:flex w-[48%] max-w-[820px] min-h-0">
        <PreviewPane
          draftHtml={draftHtml}
          draftHeader={draftHeader}
          deployedPath={deployedPath}
          lang={lang}
          deployedDisabledReason={
            form.published
              ? undefined
              : tx(lang, 'Publish this story to see it live.', 'Chapisha hadithi hii ili kuiona mtandaoni.')
          }
        />
      </div>
    </div>
  );
}

// ─── Stories tab ──────────────────────────────────────────────────────────────
function StoriesTab({ lang }: { lang: string }) {
  const [stories, setStories] = useState<Story[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId]   = useState<string | null>(null);
  const [editTarget, setEdit] = useState<Partial<Story> | undefined>(undefined);
  const [confirming, setConfirming] = useState<string | null>(null);
  const { toast, showToast }  = useToast();

  const load = useCallback(async () => {
    setLoading(true);
    try {
      // FIXED: this call was commented out, so the tab was permanently empty.
      const res = await storiesApi.list({ status: 'all', limit: 200 });
      setStories((res.data.stories ?? []) as Story[]);
    } catch (err) {
      setStories([]);
      showToast(errMessage(err, tx(lang, 'Could not load stories', 'Imeshindwa kupakia hadithi')), 'error');
    } finally {
      setLoading(false);
    }
  }, [lang, showToast]);

  useEffect(() => { load(); }, [load]);

  const handleDelete = async (id: string) => {
    // Replaces window.confirm(): an inline confirmation row, so the delete is
    // deliberate without blocking the page.
    if (confirming !== id) { setConfirming(id); return; }
    setConfirming(null);
    setBusyId(id);
    try {
      // FIXED: the API call was commented out. The row was removed from local
      // state and a success toast shown, so a delete that never happened
      // looked like it had — until the next reload.
      await storiesApi.delete(id);
      setStories(p => p.filter(s => s.id !== id));
      showToast(tx(lang, 'Deleted', 'Imefutwa'), 'success');
    } catch (err) {
      showToast(errMessage(err, tx(lang, 'Delete failed', 'Imeshindwa kufuta')), 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleTogglePublish = async (story: Story) => {
    setBusyId(story.id);
    try {
      // FIXED: `let res;` with both branches commented out, then res.data.story.
      const res = story.published
        ? await storiesApi.update(story.id, { published: false })
        : await storiesApi.publish(story.id);
      const updated = res.data.story as Story;
      setStories(p => p.map(s => (s.id === story.id ? updated : s)));
      showToast(
        story.published
          ? tx(lang, 'Unpublished', 'Imeondolewa kuchapishwa')
          : tx(lang, 'Published', 'Imechapishwa'),
        'success',
      );
    } catch (err) {
      showToast(errMessage(err, tx(lang, 'Action failed', 'Imeshindwa')), 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleSaved = (saved: Story) => {
    setStories(p => {
      const exists = p.some(s => s.id === saved.id);
      return exists ? p.map(s => (s.id === saved.id ? saved : s)) : [saved, ...p];
    });
    setEdit(undefined);
    showToast(tx(lang, 'Saved', 'Imehifadhiwa'), 'success');
  };

  if (editTarget !== undefined) {
    return (
      <>
        <div className="h-[calc(100vh-200px)] min-h-[520px]">
          <StoryEditor
            story={editTarget}
            lang={lang}
            onClose={() => setEdit(undefined)}
            onSaved={handleSaved}
          />
        </div>
        {toast && <Toast {...toast} />}
      </>
    );
  }

  return (
    <div>
      {/* Toolbar — a simple flex row directly on the page bg, separated by a border */}
      <div className="flex items-center justify-between px-6 py-4 border-b border-[var(--border-subtle)]">
        <p className="text-xs text-[var(--text-tertiary)]">
          {stories.length} {tx(lang, 'stories', 'hadithi')}
          {' · '}
          {stories.filter(s => s.published).length} {tx(lang, 'published', 'zilizochapishwa')}
        </p>
        <button
          onClick={() => setEdit({ title: '', excerpt: '', content: '', tags: [], published: false })}
          className="btn btn-primary btn-sm flex items-center gap-2"
        >
          <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
            <path d="M6 1v10M1 6h10" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" />
          </svg>
          {tx(lang, 'New story', 'Hadithi Mpya')}
        </button>
      </div>

      {/* List */}
      {loading ? (
        <div className="flex items-center justify-center py-16">
          <div className="w-5 h-5 rounded-full border-2 border-[var(--gold)] border-t-transparent animate-spin" />
        </div>
      ) : stories.length === 0 ? (
        <div className="empty-state">
          <svg width="40" height="40" viewBox="0 0 40 40" fill="none" className="empty-state-icon">
            <rect x="6" y="4" width="24" height="32" rx="3" stroke="currentColor" strokeWidth="1.5" />
            <path d="M12 14h14M12 20h14M12 26h8" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
          </svg>
          <p className="empty-state-title">
            {tx(lang, 'No stories yet', 'Hakuna hadithi bado')}
          </p>
          <p className="empty-state-body">
            {tx(lang,
              'Create your first story using the button above.',
              'Unda hadithi yako ya kwanza kwa kubonyeza kitufe hapo juu')}
          </p>
        </div>
      ) : (
        <div>
          {stories.map(s => (
            <div key={s.id}>
              <StoryRow
                story={s}
                lang={lang}
                busy={busyId === s.id}
                onEdit={st => setEdit(st)}
                onDelete={handleDelete}
                onTogglePublish={handleTogglePublish}
              />
              {confirming === s.id && (
                <div className="flex items-center justify-between gap-3 px-6 py-3 bg-[var(--danger-bg)] border-b border-[var(--border-subtle)]">
                  <p className="text-xs text-[var(--danger)]">
                    {tx(lang,
                      `Delete "${s.title}"? This cannot be undone.`,
                      `Futa "${s.title}"? Hatua hii haiwezi kurudishwa.`)}
                  </p>
                  <div className="flex items-center gap-2 flex-shrink-0">
                    <button onClick={() => setConfirming(null)} className="btn btn-secondary btn-sm">
                      {tx(lang, 'Keep', 'Acha')}
                    </button>
                    <button
                      onClick={() => handleDelete(s.id)}
                      disabled={busyId === s.id}
                      className="btn btn-sm bg-[var(--danger)] text-white disabled:opacity-40"
                    >
                      {tx(lang, 'Delete', 'Futa')}
                    </button>
                  </div>
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {toast && <Toast {...toast} />}
    </div>
  );
}

// ─── Main page ────────────────────────────────────────────────────────────────
export default function EditorPage() {
  const { user, lang, access, loading: authLoading } = useAuth();

  const [tab, setTab]         = useState<'landing' | 'stories'>('landing');
  const [section, setSection] = useState<BlockKey>(BLOCK_KEYS[0]);

  /**
   * ⚠ SWITCHING BLOCKS USED TO THROW THE WORK AWAY, SILENTLY.
   *
   * BlockEditor is keyed by section, so picking another one in the sidebar
   * unmounts it — and an unmounted editor takes its unsaved rows with it. The
   * old form made that rare: you were typing in one field at a time and the
   * save button was right under your hand. Editing on the page itself invites
   * a dozen small changes across a section, so the same click now costs much
   * more, and it happens at the moment attention moves elsewhere.
   *
   * So a dirty editor intercepts the click and says so. The same flag arms
   * the browser's own warning for closing the tab.
   */
  const [dirty, setDirty]   = useState(false);
  const [pending, setPending] = useState<BlockKey | null>(null);

  useEffect(() => {
    if (!dirty) return undefined;
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ''; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  const goToSection = (s: BlockKey) => {
    if (s === section) return;
    if (dirty) { setPending(s); return; }
    setSection(s);
  };

  const leaveAnyway = () => {
    if (!pending) return;
    setDirty(false);
    setSection(pending);
    setPending(null);
  };

  /**
   * ⚠ Wait for the grant before deciding (BSS-KKKT-2026-033).
   *
   * createAccess(null) is DENY_ALL, so while /auth/me is in flight every
   * check says no. Failing closed is right for drawing a button and wrong
   * for telling somebody they have no access: without this, the Mchungaji
   * saw "Huna ruhusa ya ukurasa huu" flash up before his own editor loaded.
   */
  if (authLoading) {
    return (
      <div className="flex items-center justify-center h-[60vh]">
        <div className="w-5 h-5 rounded-full border-2 border-[var(--gold)] border-t-transparent animate-spin" />
      </div>
    );
  }

  /**
   * The same question the sidebar asks before it draws this item:
   *
   *     access.can('tehama', 'write') && { href: '/dashboard/content-editor', … }
   *
   * Asking it the same way is the point. A page gated on role names while the
   * nav is gated on the grant will always drift, and it drifted here: Tehama
   * was offered the link and refused the page. See the note at the top.
   */
  const canEdit = Boolean(user) && access.can('tehama', 'write');

  if (!canEdit) {
    return (
      <div className="flex items-center justify-center h-[60vh]">
        <p className="text-sm text-[var(--text-tertiary)]">
          {tx(lang, "You don't have access to this page.", 'Huna ruhusa ya ukurasa huu.')}
        </p>
      </div>
    );
  }

  return (
    <div className="pb-8">
      <PageHeader
        breadcrumb={null}
        title={tx(lang, 'Content editor', 'Mhariri wa Maudhui')}
        subtitle={tx(lang,
          'Manage the public landing page and stories',
          'Simamia kurasa ya umma na hadithi')}
        action={null}
      />

      {pending && (
        <div className="banner banner-warning flex items-center justify-between gap-3 mx-6 mb-2 text-sm">
          <span>
            {tx(lang,
              'This section has changes you have not saved yet.',
              'Sehemu hii ina mabadiliko ambayo hayajahifadhiwa.')}
          </span>
          <span className="flex items-center gap-2 flex-shrink-0">
            <button type="button" onClick={() => setPending(null)} className="btn btn-secondary btn-sm">
              {tx(lang, 'Stay and save', 'Baki uhifadhi')}
            </button>
            <button type="button" onClick={leaveAnyway} className="btn btn-ghost btn-sm text-[var(--danger)]">
              {tx(lang, 'Discard them', 'Yatupe')}
            </button>
          </span>
        </div>
      )}

      {/* Main tabs — design-system .tabs, gold active underline */}
      <div className="tabs sticky top-0 z-10 bg-[var(--surface-page)] px-6">
        {(['landing', 'stories'] as const).map(t_ => (
          <button
            key={t_}
            onClick={() => {
              if (t_ === tab) return;
              // Leaving the landing tab unmounts the editor just as a sidebar
              // click does, so it asks in the same way.
              if (t_ === 'stories' && dirty) { setPending(section); return; }
              setTab(t_);
            }}
            className={`tab ${tab === t_ ? 'active' : ''}`}
          >
            {t_ === 'landing'
              ? tx(lang, 'Landing page', 'Kurasa Kuu')
              : tx(lang, 'Stories', 'Hadithi')}
          </button>
        ))}
      </div>

      {tab === 'landing' ? (
        <div className="flex h-[calc(100vh-200px)] min-h-[520px]">
          {/*
           * Section sidebar — nav chrome, not a content surface.
           * Uses a right border to separate, no background fill of its own;
           * inherits the page background.
           */}
          <nav className="w-52 flex-shrink-0 border-r border-[var(--border-subtle)] py-3 flex flex-col">
            {BLOCK_KEYS.map((s: BlockKey) => (
              <button
                key={s}
                onClick={() => goToSection(s)}
                className={[
                  'w-full text-left px-5 py-2.5 text-sm transition-colors relative',
                  section === s
                    ? 'text-[var(--navy)] font-medium'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]',
                ].join(' ')}
              >
                {/* Active gold bar — mirrors .nav-item::before from the sidebar */}
                {section === s && (
                  <span className="absolute left-0 top-1 bottom-1 w-[3px] bg-[var(--gold)] rounded-r-sm" />
                )}
                {blockLabel(BLOCKS[s], lang)}
              </button>
            ))}
          </nav>

          {/* The editing surface — inherits page background, no surface wrap */}
          <div className="flex-1 min-w-0 min-h-0">
            <BlockEditor key={section} blockKey={section} lang={lang} onDirty={setDirty} />
          </div>
        </div>
      ) : (
        <StoriesTab lang={lang} />
      )}
    </div>
  );
}