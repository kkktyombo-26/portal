'use client';
// components/editor/MarkdownToolbar.tsx
//
// Formatting buttons for a plain <textarea> holding Markdown. No contenteditable
// and no editor framework: the stored value stays Markdown, which is what the
// public renderer (lib/richText.ts) parses, so what the editor types is exactly
// what the site gets.
//
// Two of these buttons are the point of the exercise:
//   Link  — wraps the selection as [text](url) through an inline popover, with
//           the URL checked by safeUrl before it goes in.
//   Image — uploads the chosen file through the system service and inserts
//           ![alt](public-url). No copy-pasting URLs out of a bucket console.
//
// window.prompt() is deliberately not used; it blocks the page and cannot
// validate.

import { useRef, useState } from 'react';
import { INPUT, tx } from './editorShared';
import { safeUrl } from '../../lib/richText';
import { uploadImage, ImageUploadError, describeImageLimits } from '../../lib/uploadImage';

export interface MarkdownToolbarProps {
  textareaRef: React.RefObject<HTMLTextAreaElement | null>;
  value: string;
  onChange: (next: string) => void;
  lang: string;
  folder: string;
}

export default function MarkdownToolbar({
  textareaRef, value, onChange, lang, folder,
}: MarkdownToolbarProps) {
  const fileRef = useRef<HTMLInputElement | null>(null);
  const [linkOpen, setLinkOpen] = useState(false);
  const [linkText, setLinkText] = useState('');
  const [linkUrl, setLinkUrl]   = useState('');
  const [linkErr, setLinkErr]   = useState('');
  const [pct, setPct]           = useState<number | null>(null);
  const [error, setError]       = useState('');

  const selection = () => {
    const el = textareaRef.current;
    if (!el) return { start: value.length, end: value.length, text: '' };
    return { start: el.selectionStart, end: el.selectionEnd, text: value.slice(el.selectionStart, el.selectionEnd) };
  };

  /** Replace the current selection and restore the caret after React re-renders. */
  const replace = (replacement: string, caretOffset?: number) => {
    const { start, end } = selection();
    const next = value.slice(0, start) + replacement + value.slice(end);
    onChange(next);
    const caret = start + (caretOffset ?? replacement.length);
    requestAnimationFrame(() => {
      const el = textareaRef.current;
      if (!el) return;
      el.focus();
      el.setSelectionRange(caret, caret);
    });
  };

  const wrap = (token: string, placeholder: string) => {
    const { text } = selection();
    const body = text || placeholder;
    replace(`${token}${body}${token}`, text ? undefined : token.length + body.length);
  };

  const prefixLines = (prefix: string, placeholder: string) => {
    const { start, end, text } = selection();
    const el = textareaRef.current;
    // Expand to whole lines so a half-selected line still gets its marker.
    const lineStart = value.lastIndexOf('\n', start - 1) + 1;
    const lineEnd   = value.indexOf('\n', end) === -1 ? value.length : value.indexOf('\n', end);
    const block     = value.slice(lineStart, lineEnd) || placeholder;
    const marked    = block.split('\n').map(l => (l.startsWith(prefix) ? l : prefix + l)).join('\n');
    const next      = value.slice(0, lineStart) + marked + value.slice(lineEnd);
    onChange(next);
    const caret = lineStart + marked.length;
    requestAnimationFrame(() => {
      if (!el) return;
      el.focus();
      el.setSelectionRange(caret, caret);
    });
    void text;
  };

  const openLink = () => {
    const { text } = selection();
    setLinkText(text);
    setLinkUrl('');
    setLinkErr('');
    setLinkOpen(true);
  };

  const insertLink = () => {
    const checked = safeUrl(linkUrl);
    if (checked === null || checked === '') {
      setLinkErr(tx(lang,
        'Use an http(s) link, a path starting with "/", or mailto:/tel:.',
        'Tumia kiungo cha http(s), njia inayoanza na "/", au mailto:/tel:.'));
      return;
    }
    const label = (linkText || checked).replace(/[[\]]/g, '');
    replace(`[${label}](${checked})`);
    setLinkOpen(false);
  };

  const handleImage = async (file: File | undefined | null) => {
    if (!file) return;
    setError('');
    setPct(0);
    try {
      const { url } = await uploadImage(file, { folder, lang, onProgress: setPct });
      const alt = file.name.replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' ');
      replace(`\n\n![${alt}](${url})\n\n`);
    } catch (err) {
      setError(err instanceof ImageUploadError || err instanceof Error
        ? err.message
        : tx(lang, 'Upload failed.', 'Kupakia kumeshindikana.'));
    } finally {
      setPct(null);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const Btn = ({ onClick, title, children }: { onClick: () => void; title: string; children: React.ReactNode }) => (
    <button
      type="button"
      onClick={onClick}
      title={title}
      className="btn btn-ghost btn-icon btn-sm text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
    >
      {children}
    </button>
  );

  return (
    <div className="relative">
      <div className="flex items-center gap-0.5 flex-wrap border border-[var(--border-default)] border-b-0 rounded-t px-1.5 py-1 bg-[var(--surface-page)]">
        <Btn onClick={() => wrap('**', tx(lang, 'bold text', 'maandishi mazito'))} title={tx(lang, 'Bold', 'Mazito')}>
          <span className="text-[13px] font-bold leading-none px-0.5">B</span>
        </Btn>
        <Btn onClick={() => wrap('*', tx(lang, 'italic text', 'maandishi ya mlazo'))} title={tx(lang, 'Italic', 'Mlazo')}>
          <span className="text-[13px] italic leading-none px-0.5 font-serif">I</span>
        </Btn>

        <span className="w-px h-4 bg-[var(--border-default)] mx-1" />

        <Btn onClick={() => prefixLines('## ', tx(lang, 'Heading', 'Kichwa'))} title={tx(lang, 'Heading', 'Kichwa')}>
          <span className="text-[12px] font-semibold leading-none px-0.5">H2</span>
        </Btn>
        <Btn onClick={() => prefixLines('- ', tx(lang, 'List item', 'Kipengele'))} title={tx(lang, 'Bullet list', 'Orodha')}>
          <svg width="13" height="13" viewBox="0 0 13 13" fill="none">
            <path d="M4.5 3h7M4.5 6.5h7M4.5 10h7" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
            <circle cx="1.75" cy="3" r="1" fill="currentColor" />
            <circle cx="1.75" cy="6.5" r="1" fill="currentColor" />
            <circle cx="1.75" cy="10" r="1" fill="currentColor" />
          </svg>
        </Btn>
        <Btn onClick={() => prefixLines('> ', tx(lang, 'Quote', 'Nukuu'))} title={tx(lang, 'Quote', 'Nukuu')}>
          <svg width="13" height="13" viewBox="0 0 13 13" fill="none">
            <path d="M2 2.5v8" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
            <path d="M5 4h6M5 7h6M5 10h4" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
          </svg>
        </Btn>

        <span className="w-px h-4 bg-[var(--border-default)] mx-1" />

        <Btn onClick={openLink} title={tx(lang, 'Insert link', 'Weka kiungo')}>
          <svg width="13" height="13" viewBox="0 0 13 13" fill="none">
            <path d="M5.25 7.75l2.5-2.5M4.5 8.5L3 10a2.12 2.12 0 01-3-3l1.5-1.5M8.5 4.5L10 3a2.12 2.12 0 013 3l-1.5 1.5"
              stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
          </svg>
        </Btn>
        <Btn onClick={() => fileRef.current?.click()} title={tx(lang, 'Upload an image', 'Pakia picha')}>
          {pct === null ? (
            <svg width="13" height="13" viewBox="0 0 13 13" fill="none">
              <rect x="1" y="2.5" width="11" height="8" rx="1.5" stroke="currentColor" strokeWidth="1.4" />
              <circle cx="4.25" cy="5.5" r="1" stroke="currentColor" strokeWidth="1.3" />
              <path d="M1.75 9.5l3-2.75 2.5 2 2-1.5 2.25 2" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          ) : (
            <span className="text-[10px] font-semibold tabular-nums">{pct}%</span>
          )}
        </Btn>

        <span className="ml-auto text-[10px] text-[var(--text-tertiary)] pr-1.5">
          {tx(lang, 'Markdown', 'Markdown')}
        </span>

        <input
          ref={fileRef}
          type="file"
          accept="image/jpeg,image/png,image/webp,image/gif,image/avif"
          className="hidden"
          onChange={e => handleImage(e.target.files?.[0])}
        />
      </div>

      {linkOpen && (
        <div className="absolute z-20 top-full left-0 mt-1 w-[320px] rounded-md border border-[var(--border-default)] bg-white shadow-xl p-3 flex flex-col gap-2">
          <p className="text-xs font-semibold text-[var(--text-primary)]">
            {tx(lang, 'Insert link', 'Weka kiungo')}
          </p>
          <input
            className={INPUT}
            value={linkText}
            onChange={e => setLinkText(e.target.value)}
            placeholder={tx(lang, 'Link text', 'Maandishi ya kiungo')}
          />
          <input
            className={`${INPUT} ${linkErr ? 'border-[var(--danger)]' : ''}`}
            value={linkUrl}
            onChange={e => { setLinkUrl(e.target.value); if (linkErr) setLinkErr(''); }}
            onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); insertLink(); } }}
            placeholder={tx(lang, 'https://… or /matukio', 'https://… au /matukio')}
            autoFocus
          />
          {linkErr && <p className="text-xs text-[var(--danger)]">{linkErr}</p>}
          <div className="flex justify-end gap-2 pt-0.5">
            <button type="button" onClick={() => setLinkOpen(false)} className="btn btn-secondary btn-sm">
              {tx(lang, 'Cancel', 'Ghairi')}
            </button>
            <button type="button" onClick={insertLink} className="btn btn-primary btn-sm">
              {tx(lang, 'Insert', 'Weka')}
            </button>
          </div>
        </div>
      )}

      {error && (
        <p className="text-xs text-[var(--danger)] mt-1">{error}</p>
      )}
      {pct !== null && (
        <p className="text-[11px] text-[var(--text-tertiary)] mt-1">
          {tx(lang, 'Uploading image', 'Inapakia picha')} {pct}% · {describeImageLimits(lang)}
        </p>
      )}
    </div>
  );
}
