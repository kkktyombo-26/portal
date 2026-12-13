"use client";

/* ─── BSS-KKKT-2026-063 ───────────────────────────────────────────────────────
 * ⚠ TWO CONVENTIONS FOR ONE COMPONENT, AND THIS WAS THE ODD ONE.
 *
 *   The pledges page and the member register both render their own toasts as
 *       <div className={`toast ${toast.type}`}>
 *   i.e. .toast plus a .success / .error modifier out of globals.css.
 *
 *   This component instead wrote
 *       `toast ${toast.type === 'error' ? 'bg-danger text-white' : 'bg-ink text-white'}`
 *   — Tailwind utilities for a palette (`ink`, `danger`) that the rest of the
 *   app reaches through CSS variables. If `bg-danger` and `bg-ink` are not in
 *   the Tailwind theme, those classes emit nothing at all and the toast is
 *   white text on whatever is behind it: invisible exactly when it matters,
 *   because `text-white` is the one class that would resolve.
 *
 *   Now the same convention as the two pages that hand-roll it, so there is
 *   one definition of what a toast looks like and it lives in globals.css.
 * ──────────────────────────────────────────────────────────────────────────── */

/**
 * @param {object}  p
 * @param {{ msg: string, type?: 'success' | 'error' } | null} [p.toast]
 */
export default function Toast({ toast }) {
  if (!toast) return null;

  // Anything that is not an explicit error reads as success — the callers pass
  // 'success', or nothing at all, for the good case.
  const type = toast.type === 'error' ? 'error' : 'success';

  return (
    <div className={`toast ${type}`} role="status" aria-live="polite">
      <span className="status-dot" style={{ flexShrink: 0 }} />
      <span>{toast.msg}</span>
    </div>
  );
}