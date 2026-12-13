'use client';
// components/editor/ImageField.tsx
//
// An image field that uploads through the system upload service (R2) rather
// than asking an editor to paste a URL from somewhere else. Pick or drop a
// file, watch the progress bar, get the permanent public URL back.
//
// It still accepts a pasted URL — some images legitimately live elsewhere — but
// that path is secondary and goes through the same safeImageUrl guard, so a
// javascript: or data: value cannot be stored.
//
// onChange reports BOTH the URL and the R2 key. Store the key next to the URL
// (stories.cover_image_key) so the object can be deleted when the image is
// replaced or the story removed; without it the bucket only ever grows.

import { useCallback, useId, useRef, useState } from 'react';
import { INPUT, tx } from './editorShared';
import { safeImageUrl } from '../../lib/richText';
import { uploadImage, describeImageLimits, ImageUploadError } from '../../lib/uploadImage';

export interface ImageFieldProps {
  label: string;
  value: string;
  onChange: (url: string, key?: string) => void;
  lang: string;
  /** R2 key prefix, e.g. 'church_portal/stories'. */
  folder: string;
  hint?: string;
}

export default function ImageField({ label, value, onChange, lang, folder, hint }: ImageFieldProps) {
  const inputId = useId();
  const fileRef = useRef<HTMLInputElement | null>(null);
  const [pct, setPct]         = useState<number | null>(null);
  const [error, setError]     = useState('');
  const [dragging, setDrag]   = useState(false);
  const [manual, setManual]   = useState(false);

  const uploading = pct !== null;

  const handleFile = useCallback(async (file: File | undefined | null) => {
    if (!file) return;
    setError('');
    setPct(0);
    try {
      const { url, key } = await uploadImage(file, { folder, lang, onProgress: setPct });
      onChange(url, key);
    } catch (err) {
      setError(err instanceof ImageUploadError || err instanceof Error
        ? err.message
        : tx(lang, 'Upload failed.', 'Kupakia kumeshindikana.'));
    } finally {
      setPct(null);
      if (fileRef.current) fileRef.current.value = '';
    }
  }, [folder, lang, onChange]);

  const onDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setDrag(false);
    if (uploading) return;
    handleFile(e.dataTransfer.files?.[0]);
  };

  const commitManual = (raw: string) => {
    const checked = safeImageUrl(raw);
    if (checked === null) {
      setError(tx(lang,
        'Enter an http(s) link or a path starting with "/".',
        'Weka kiungo cha http(s) au njia inayoanza na "/".'));
      return;
    }
    setError('');
    onChange(checked, '');
  };

  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-center justify-between">
        <label className="text-xs font-medium text-[var(--text-secondary)]">{label}</label>
        <button
          type="button"
          onClick={() => { setManual(m => !m); setError(''); }}
          className="text-[11px] text-[var(--text-tertiary)] hover:text-[var(--navy)] transition-colors"
        >
          {manual
            ? tx(lang, 'Upload a file instead', 'Pakia faili badala yake')
            : tx(lang, 'Paste a URL instead', 'Weka kiungo badala yake')}
        </button>
      </div>

      {manual ? (
        <input
          type="url"
          className={INPUT}
          defaultValue={value}
          onBlur={e => commitManual(e.target.value)}
          onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); commitManual((e.target as HTMLInputElement).value); } }}
          placeholder="https://…"
        />
      ) : (
        <div
          onDragOver={e => { e.preventDefault(); setDrag(true); }}
          onDragLeave={() => setDrag(false)}
          onDrop={onDrop}
          className={[
            'flex items-center gap-4 rounded border border-dashed p-3 transition-colors',
            dragging ? 'border-[var(--gold)] bg-[rgba(196,154,42,0.06)]' : 'border-[var(--border-default)]',
          ].join(' ')}
        >
          {value ? (
            <img
              src={value}
              alt=""
              className="w-20 h-20 rounded object-cover flex-shrink-0 bg-[var(--surface-page)]"
            />
          ) : (
            <div className="w-20 h-20 rounded flex-shrink-0 bg-[var(--surface-page)] flex items-center justify-center text-[var(--text-disabled)]">
              <svg width="22" height="22" viewBox="0 0 22 22" fill="none">
                <rect x="2" y="4" width="18" height="14" rx="2" stroke="currentColor" strokeWidth="1.5" />
                <circle cx="8" cy="9.5" r="1.75" stroke="currentColor" strokeWidth="1.5" />
                <path d="M3 16l5-4.5 4 3.5 3-2.5 4 3.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </div>
          )}

          <div className="flex-1 min-w-0">
            {uploading ? (
              <>
                <div className="h-1.5 w-full rounded-full bg-[var(--surface-page)] overflow-hidden">
                  <div
                    className="h-full bg-[var(--gold)] transition-[width] duration-200"
                    style={{ width: `${pct}%` }}
                  />
                </div>
                <p className="text-xs text-[var(--text-tertiary)] mt-1.5">
                  {tx(lang, 'Uploading', 'Inapakia')} {pct}%
                </p>
              </>
            ) : (
              <>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => fileRef.current?.click()}
                    className="btn btn-secondary btn-sm"
                  >
                    {value
                      ? tx(lang, 'Replace', 'Badilisha')
                      : tx(lang, 'Choose image', 'Chagua picha')}
                  </button>
                  {value && (
                    <button
                      type="button"
                      onClick={() => { onChange('', ''); setError(''); }}
                      className="btn btn-ghost btn-sm text-[var(--danger)] hover:bg-[var(--danger-bg)]"
                    >
                      {tx(lang, 'Remove', 'Ondoa')}
                    </button>
                  )}
                </div>
                <p className="text-[11px] text-[var(--text-tertiary)] mt-1.5 truncate">
                  {hint || tx(lang, 'Drop a file here, or', 'Dondosha faili hapa, au')}{' '}
                  {describeImageLimits(lang)}
                </p>
              </>
            )}
          </div>

          <input
            ref={fileRef}
            id={inputId}
            type="file"
            accept="image/jpeg,image/png,image/webp,image/gif,image/avif"
            className="hidden"
            onChange={e => handleFile(e.target.files?.[0])}
          />
        </div>
      )}

      {value && !manual && (
        <p className="text-[11px] text-[var(--text-tertiary)] truncate" title={value}>{value}</p>
      )}
      {error && <p className="text-xs text-[var(--danger)]">{error}</p>}
    </div>
  );
}
