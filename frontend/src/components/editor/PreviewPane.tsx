'use client';
// components/editor/PreviewPane.tsx
//
// Two previews, because they answer different questions:
//
//   "Draft"    — renders the unsaved form state through lib/richText.ts, the
//                same renderer the public page uses. Answers "what will this
//                look like once I save?"
//
//   "Deployed" — an iframe of the real public URL. Answers "what are visitors
//                seeing right now?", which is the only way to catch a save that
//                went to a block nobody renders, or a CDN still serving the old
//                copy.
//
// ⚠ The iframe only works if the public site does not send
//   X-Frame-Options: DENY / SAMEORIGIN or a frame-ancestors CSP that excludes
//   the admin origin. If the frame comes up blank, that is why — the pane
//   detects nothing (cross-origin frames are silent about it), so there is an
//   always-visible "open in a new tab" escape hatch next to it.

import { useEffect, useMemo, useState } from 'react';
import { tx, SITE_URL } from './editorShared';

const WIDTHS = [
  { id: 'phone',   label: 'Phone',   px: 390 },
  { id: 'tablet',  label: 'Tablet',  px: 834 },
  { id: 'desktop', label: 'Desktop', px: 0 },   // 0 = fill the pane
] as const;

type WidthId = typeof WIDTHS[number]['id'];

export interface PreviewPaneProps {
  /** Sanitised HTML for the draft tab. Produced with renderRichText. */
  draftHtml: string;
  /** Public path of the thing being edited, e.g. '/stories/harvest' or '/#mission'. */
  deployedPath: string | null;
  lang: string;
  /** Shown above the draft render — headline, cover image, etc. */
  draftHeader?: React.ReactNode;
  /** Disable the Deployed tab with this reason instead of loading a frame. */
  deployedDisabledReason?: string;
}

export default function PreviewPane({
  draftHtml, deployedPath, lang, draftHeader, deployedDisabledReason,
}: PreviewPaneProps) {
  const [tab, setTab]     = useState<'draft' | 'deployed'>('draft');
  const [width, setWidth] = useState<WidthId>('desktop');
  const [nonce, setNonce] = useState(0);

  const deployedUrl = useMemo(() => {
    if (!SITE_URL || !deployedPath) return null;
    return `${SITE_URL}${deployedPath.startsWith('/') ? '' : '/'}${deployedPath}`;
  }, [deployedPath]);

  const blockedReason =
    deployedDisabledReason ??
    (!SITE_URL
      ? tx(lang,
          'Set NEXT_PUBLIC_SITE_URL to preview the deployed page.',
          'Weka NEXT_PUBLIC_SITE_URL ili kuona ukurasa ulioko mtandaoni.')
      : !deployedPath
        ? tx(lang, 'Publish this first to see it live.', 'Chapisha kwanza ili kuiona mtandaoni.')
        : null);

  // Don't leave the user staring at a dead tab if the story gets unpublished.
  useEffect(() => { if (blockedReason && tab === 'deployed') setTab('draft'); }, [blockedReason, tab]);

  const frameWidth = WIDTHS.find(w => w.id === width)?.px ?? 0;

  return (
    <div className="flex flex-col h-full min-h-0 border-l border-[var(--border-subtle)]">
      {/* Pane header */}
      <div className="flex items-center justify-between gap-2 px-4 py-2.5 border-b border-[var(--border-subtle)]">
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setTab('draft')}
            className={`btn btn-sm ${tab === 'draft' ? 'btn-secondary' : 'btn-ghost'}`}
          >
            {tx(lang, 'Draft', 'Rasimu')}
          </button>
          <button
            type="button"
            onClick={() => !blockedReason && setTab('deployed')}
            disabled={Boolean(blockedReason)}
            title={blockedReason ?? ''}
            className={`btn btn-sm ${tab === 'deployed' ? 'btn-secondary' : 'btn-ghost'} disabled:opacity-40`}
          >
            {tx(lang, 'Deployed', 'Mtandaoni')}
          </button>
        </div>

        <div className="flex items-center gap-1">
          {tab === 'deployed' && (
            <>
              {WIDTHS.map(w => (
                <button
                  key={w.id}
                  type="button"
                  onClick={() => setWidth(w.id)}
                  className={`btn btn-ghost btn-sm text-[11px] ${width === w.id ? 'text-[var(--navy)] font-medium' : 'text-[var(--text-tertiary)]'}`}
                >
                  {w.label}
                </button>
              ))}
              <button
                type="button"
                onClick={() => setNonce(n => n + 1)}
                className="btn btn-ghost btn-icon btn-sm"
                title={tx(lang, 'Reload', 'Pakia upya')}
              >
                <svg width="13" height="13" viewBox="0 0 13 13" fill="none">
                  <path d="M11.5 6.5a5 5 0 11-1.6-3.67M11.5 1.5V4H9"
                    stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              </button>
            </>
          )}
          {deployedUrl && (
            <a
              href={deployedUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="btn btn-ghost btn-icon btn-sm"
              title={tx(lang, 'Open the live page', 'Fungua ukurasa halisi')}
            >
              <svg width="13" height="13" viewBox="0 0 13 13" fill="none">
                <path d="M5 2H2.5v8.5H11V8M7.5 1.5H11V5M11 1.5L6 6.5"
                  stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </a>
          )}
        </div>
      </div>

      {/* Pane body */}
      <div className="flex-1 min-h-0 overflow-auto bg-[var(--surface-page)]">
        {tab === 'draft' ? (
          <div className="mx-auto max-w-[680px] px-6 py-6">
            {draftHeader}
            {draftHtml
              ? (
                <div
                  className="story-prose text-sm leading-relaxed text-[var(--text-primary)]"
                  // Sanitised by renderRichText (DOMPurify) before it gets here.
                  dangerouslySetInnerHTML={{ __html: draftHtml }}
                />
              )
              : (
                <p className="text-xs text-[var(--text-tertiary)] italic">
                  {tx(lang,
                    'Nothing to preview yet — start writing on the left.',
                    'Hakuna kitu cha kuonyesha — anza kuandika kushoto.')}
                </p>
              )}
          </div>
        ) : (
          <div className="h-full flex justify-center bg-[var(--surface-page)] p-3">
            <iframe
              key={`${deployedUrl}-${nonce}`}
              src={deployedUrl ?? undefined}
              title={tx(lang, 'Deployed page', 'Ukurasa ulioko mtandaoni')}
              referrerPolicy="no-referrer"
              className="bg-white border border-[var(--border-default)] rounded shadow-sm"
              style={{
                width:  frameWidth ? `${frameWidth}px` : '100%',
                height: '100%',
                maxWidth: '100%',
              }}
            />
          </div>
        )}
      </div>

      {tab === 'deployed' && (
        <p className="px-4 py-2 border-t border-[var(--border-subtle)] text-[11px] text-[var(--text-tertiary)] truncate">
          {tx(lang,
            'Shows what is live now, not your unsaved draft.',
            'Inaonyesha kilichopo mtandaoni sasa, si rasimu yako.')}
          {' · '}{deployedUrl}
        </p>
      )}
    </div>
  );
}
