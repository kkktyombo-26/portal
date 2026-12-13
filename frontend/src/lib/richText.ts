// lib/richText.ts
//
// One renderer for story/section body text, used by BOTH the editor preview
// and the public site. Having a single implementation is the point: a preview
// rendered by different code from the live page is a preview of nothing.
//
// Content is stored as Markdown and sanitised here on the way out. Raw HTML in
// the source is allowed through the Markdown parser but then filtered against
// the tag/attribute allowlist below, so a pasted <script> or an onerror=
// attribute is dropped rather than stored-XSS'd onto the public page.
//
// Requires:  npm i marked isomorphic-dompurify

import { marked } from 'marked';
import DOMPurify from 'isomorphic-dompurify';

marked.use({ gfm: true, breaks: true });

const ALLOWED_TAGS = [
  'p', 'br', 'hr',
  'h1', 'h2', 'h3', 'h4', 'h5', 'h6',
  'strong', 'b', 'em', 'i', 'u', 's', 'del', 'mark', 'small', 'sup', 'sub',
  'blockquote', 'ul', 'ol', 'li',
  'a', 'img', 'figure', 'figcaption',
  'code', 'pre',
  'table', 'thead', 'tbody', 'tr', 'th', 'td',
  'span', 'div',
];

const ALLOWED_ATTR = ['href', 'title', 'src', 'alt', 'width', 'height', 'target', 'rel', 'class'];

/** http(s), mailto, tel, site-relative, fragment. Everything else is dropped. */
const ALLOWED_URI_REGEXP = /^(?:https?:|mailto:|tel:|\/|#|\.\/)/i;

// Attributes DOMPurify treats as URIs, re-checked against our own guard below.
const URI_ATTRS: Record<string, 'link' | 'image'> = {
  A: 'link', AREA: 'link',
  IMG: 'image', SOURCE: 'image', VIDEO: 'image', AUDIO: 'image', TRACK: 'image',
};

let hookInstalled = false;
function installHook() {
  if (hookInstalled) return;
  hookInstalled = true;

  DOMPurify.addHook('afterSanitizeAttributes', (node) => {
    const el = node as Element;
    const kind = URI_ATTRS[el.tagName];

    // ⚠ ALLOWED_URI_REGEXP is NOT sufficient on its own: DOMPurify permits
    // data: URIs on img/source/video/audio/track regardless of it, so a
    // `![x](data:text/html;base64,…)` would otherwise be stored and served.
    // Re-check every URI attribute against the same safeUrl the forms use,
    // and reject data:/blob: outright.
    if (kind) {
      const attr = kind === 'link' ? 'href' : 'src';
      const raw  = el.getAttribute(attr);
      if (raw !== null) {
        const checked = kind === 'link' ? safeUrl(raw) : safeImageUrl(raw);
        if (checked === null || checked === '' || /^(?:data|blob):/i.test(raw.trim())) {
          el.removeAttribute(attr);
        }
      }
    }

    // External links open in a new tab and cannot reach back through
    // window.opener.
    if (el.tagName === 'A' && el.getAttribute('href')?.startsWith('http')) {
      el.setAttribute('target', '_blank');
      el.setAttribute('rel', 'noopener noreferrer');
    }

    // An <img> whose src was just stripped is a broken-image icon on the
    // public page; drop the element instead.
    if (el.tagName === 'IMG') {
      if (!el.getAttribute('src')) { el.remove(); return; }
      el.setAttribute('loading', 'lazy');
      el.setAttribute('decoding', 'async');
    }
  });
}

// safeUrl / safeImageUrl are defined further down; the hook only runs inside
// sanitize(), long after this module has finished evaluating.

/** Markdown (with inline HTML) → sanitised HTML string. */
export function renderRichText(source: string | null | undefined): string {
  if (!source) return '';
  installHook();
  const html = marked.parse(String(source), { async: false }) as string;
  return DOMPurify.sanitize(html, { ALLOWED_TAGS, ALLOWED_ATTR, ALLOWED_URI_REGEXP });
}

/** Single-line fields (headlines, excerpts) — escape, never parse. */
export function escapeText(source: string | null | undefined): string {
  return String(source ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

// ─── URL guard ────────────────────────────────────────────────────────────────
// Mirrors backend/utils/safeUrl.js. Change both together.

const SAFE_ABSOLUTE = /^https?:\/\//i;
const SAFE_SCHEME   = /^(?:mailto:|tel:)/i;

function clean(value: unknown): string {
  return String(value ?? '').replace(/[\u0000- \u007F]/g, '').replace(/\s/g, '');
}

/**
 * @returns '' for empty, the cleaned URL when safe, or null when unsafe.
 *          null means "do not save and do not render this".
 */
export function safeUrl(
  value: unknown,
  { allowRelative = true, allowMailto = true }: { allowRelative?: boolean; allowMailto?: boolean } = {},
): string | null {
  if (value === undefined || value === null) return '';
  const url = clean(value);
  if (url === '') return '';
  if (SAFE_ABSOLUTE.test(url)) return url;
  if (allowMailto && SAFE_SCHEME.test(url)) return url;
  if (allowRelative && (url.startsWith('/') || url.startsWith('#'))) return url;
  return null;
}

export function safeImageUrl(value: unknown): string | null {
  return safeUrl(value, { allowRelative: true, allowMailto: false });
}

export function isSafeUrl(value: unknown, opts?: { allowRelative?: boolean; allowMailto?: boolean }): boolean {
  return safeUrl(value, opts) !== null;
}
