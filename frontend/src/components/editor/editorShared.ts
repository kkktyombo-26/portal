// components/editor/editorShared.ts
// Bits shared by the editor page and its field components.

/** Matches the .input component from the design system — white fill, gold focus ring. */
export const INPUT =
  'w-full bg-white border border-[var(--border-default)] rounded text-sm ' +
  'text-[var(--text-primary)] placeholder:text-[var(--text-disabled)] ' +
  'px-3 py-2.5 outline-none transition-all ' +
  'hover:border-[var(--border-strong)] ' +
  'focus:border-[var(--gold)] focus:shadow-[0_0_0_3px_rgba(196,154,42,0.20)]';

/** Two-language string picker. Replaces the `lang === 'sw' ? … : …` ladders. */
export function tx(lang: string, en: string, sw: string): string {
  return lang === 'sw' ? sw : en;
}

/** Base URL of the deployed public site, used by the preview iframe. */
export const SITE_URL = (
  process.env.NEXT_PUBLIC_SITE_URL || ''
).replace(/\/+$/, '');
