"use client";

/* ─── Visual language (BSS-KKKT-2026-063) ─────────────────────────────────────
 * ⚠ THERE WERE TWO PAGE HEADERS, AND THEY DID NOT LOOK ALIKE.
 *
 *   Six pages — the dashboard, pledges, meetings, resolutions, project detail,
 *   meeting detail — write `className="page-header"` and get the dark plum
 *   ground, the grid texture (::before) and the gold rule (::after) that
 *   globals.css defines for it.
 *
 *   Three pages — members, announcements, the content editor — import THIS
 *   component, which set no background at all and `color: var(--text-primary)`.
 *   So they got a light header with dark text, on the same app, one click away.
 *
 *   ⚠ This is also why what I said about the member register was wrong. Its
 *     new dark stat band was described as "continuing the dark the header
 *     already is". It was not: members imports this file, and this file was
 *     light, so the band was continuing nothing — it was the first dark thing
 *     on the page and it sat under a white header.
 *
 *   Fixed by DELETING the second implementation rather than re-skinning it.
 *   This component now renders the same .page-header markup the other six
 *   pages write by hand, so there is one header, one ground, one gold rule,
 *   and a change to it reaches all nine pages.
 * ──────────────────────────────────────────────────────────────────────────── */

/**
 * The dark band at the top of a page.
 *
 * @param {object}  p
 * @param {string} [p.breadcrumb]  small caps above the title (the eyebrow)
 * @param {string}  p.title
 * @param {string} [p.subtitle]
 * @param {import('react').ReactNode} [p.action]  buttons, right-aligned
 *
 * `breadcrumb` is kept as the prop name because three pages already pass it —
 * renaming it to `eyebrow` would be a rename across three files for no gain.
 * It is the .page-header-eyebrow slot.
 */
export default function PageHeader({ breadcrumb, title, subtitle, action }) {
  return (
    <div className="page-header">
      <div style={{
        position: 'relative',
        display: 'flex',
        alignItems: 'flex-end',
        justifyContent: 'space-between',
        gap: 16,
      }}>
        <div style={{ minWidth: 0 }}>
          {breadcrumb && <div className="page-header-eyebrow">{breadcrumb}</div>}
          <h1 className="page-header-title">{title}</h1>
          {subtitle && <p className="page-header-subtitle">{subtitle}</p>}
        </div>
        {action && (
          <div className="page-header-actions" style={{ marginTop: 0, flexShrink: 0 }}>
            {action}
          </div>
        )}
      </div>
    </div>
  );
}