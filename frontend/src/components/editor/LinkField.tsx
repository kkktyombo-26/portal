'use client';
// components/editor/LinkField.tsx
//
// A URL field that validates as you leave it and refuses to hand a unsafe
// value up to the form. CTA links land on the public landing page, so a
// javascript: href here would be stored XSS for every visitor — the same guard
// runs again server-side, this is just the half that can explain itself.
//
// The "open" button is there because the single most common CTA bug is a link
// that 404s, and nobody notices until a visitor does.

import { useEffect, useState } from 'react';
import { INPUT, tx } from './editorShared';
import { safeUrl } from '../../lib/richText';

export interface LinkFieldProps {
  label: string;
  value: string;
  onChange: (url: string) => void;
  lang: string;
  placeholder?: string;
}

export default function LinkField({ label, value, onChange, lang, placeholder }: LinkFieldProps) {
  const [draft, setDraft] = useState(value ?? '');
  const [error, setError] = useState('');

  // Keep in step when the parent swaps sections underneath us.
  useEffect(() => { setDraft(value ?? ''); setError(''); }, [value]);

  const commit = (raw: string) => {
    const checked = safeUrl(raw);
    if (checked === null) {
      setError(tx(lang,
        'Use an http(s) link, a site path starting with "/", or mailto:/tel:.',
        'Tumia kiungo cha http(s), njia inayoanza na "/", au mailto:/tel:.'));
      return;
    }
    setError('');
    setDraft(checked);
    onChange(checked);
  };

  const openable = /^https?:\/\//i.test(draft) || draft.startsWith('/');

  return (
    <div className="flex flex-col gap-1.5">
      <label className="text-xs font-medium text-[var(--text-secondary)]">{label}</label>
      <div className="flex gap-2">
        <input
          type="text"
          inputMode="url"
          className={`${INPUT} flex-1 ${error ? 'border-[var(--danger)]' : ''}`}
          value={draft}
          onChange={e => { setDraft(e.target.value); if (error) setError(''); }}
          onBlur={e => commit(e.target.value)}
          onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); commit(draft); } }}
          placeholder={placeholder ?? tx(lang, 'https://… or /matukio', 'https://… au /matukio')}
        />
        <a
          href={openable ? draft : undefined}
          target="_blank"
          rel="noopener noreferrer"
          aria-disabled={!openable}
          className={`btn btn-ghost btn-icon btn-sm ${openable ? '' : 'opacity-30 pointer-events-none'}`}
          title={tx(lang, 'Open in a new tab', 'Fungua kwenye kichupo kipya')}
        >
          <svg width="13" height="13" viewBox="0 0 13 13" fill="none">
            <path d="M5 2H2.5v8.5H11V8M7.5 1.5H11V5M11 1.5L6 6.5"
              stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </a>
      </div>
      {error
        ? <p className="text-xs text-[var(--danger)]">{error}</p>
        : <p className="text-[11px] text-[var(--text-tertiary)]">
            {tx(lang,
              'Internal pages start with a slash, e.g. /matukio',
              'Kurasa za ndani zinaanza na mkwaju, mfano /matukio')}
          </p>}
    </div>
  );
}
