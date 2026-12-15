'use client';
import { useState, useEffect, useMemo } from 'react';
import Link from 'next/link';
import { useAuth }        from '../../hooks/useAuth';
import { useTranslation } from '../../lib/i18n';
import { userApi, announcementApi, groupApi, eventApi } from '../../lib/api';
import api                from '../../lib/api';
import { pledgeApi }      from '../../lib/api';
import { roleLabel }      from '../../lib/permissions';
import { defaultPledgeYear, pledgeYearsOf, resolvePledgeYear } from '../../lib/pledgeUtils';

/* ─── Styling policy ──────────────────────────────────────────────────────────
 * No local design tokens live in this file. Colour, type and component styling
 * come from globals.css — classes (.card, .badge, .tabs, .stat-value, …) and
 * CSS variables (var(--text-primary), var(--border-subtle), …). Inline styles
 * here are LAYOUT ONLY: grid, flex, spacing, aspect-ratio, positioning.
 *
 * If a colour is needed in JS (an SVG stroke, a conditional fill), reference
 * the variable — never a hex literal. A hex literal in this file is a bug: it
 * means the palette now has two sources of truth and they will drift.
 *
 * rgba(255,255,255,…) is the one exception, and it is not a palette colour: it
 * is ink or a veil laid over a dark ground, where the figure has to be a ratio
 * against whatever is behind it rather than a named token. Scrim gradients over
 * photographs are the same case. Any OTHER literal is the bug this note means.
 * ──────────────────────────────────────────────────────────────────────────── */

/* ─── Visual language (BSS-KKKT-2026-060) ─────────────────────────────────────
 * This dashboard now speaks the landing page's language. Four rules carried
 * across, each of them a correction to something that was here:
 *
 *   1. PHOTOGRAPHS RUN AT FULL STRENGTH. An image dropped to opacity .22
 *      behind text is neither a picture nor a texture — it reads as a printing
 *      fault. Images now run at full strength under a scrim that earns the
 *      contrast, which is what the landing hero does.
 *
 *   2. BANDS GO EDGE TO EDGE. Content sat in a 2.5rem gutter inside cards that
 *      had their own border, so every panel was framed twice and the screen
 *      was mostly margin. Bands now reach both edges and are separated by a
 *      hairline instead of by air.
 *
 *   3. ONE BAND IS ONE COLOUR. The KPI strip painted a single cell navy and
 *      left its neighbours white, which reads as a cell that failed to load
 *      rather than as emphasis. The strip is one dark band; emphasis is weight
 *      and gold, not a lone dark tile.
 *
 *   4. SECTIONS ARE NUMBERED, AND THE NUMBERS COME FROM WHAT IS DRAWN. Panels
 *      are gated on the grant, so a fixed number would skip — 01, 03, 04 for
 *      an auditor. The numbers are computed from the panels this person is
 *      actually shown. Same approach as the landing page's section numbers.
 *
 * ⚠ What did NOT carry across: the landing page is dark throughout. This page
 *   is one of sixteen under /dashboard that share globals.css, so a dark body
 *   here would mean a jarring step every time someone opens Members or
 *   Pledges. The dark is spent on the chrome — header, KPI band, the
 *   announcement rail — and the working surfaces people read figures off stay
 *   on the light ground. Going dark everywhere is a whole-app change, not a
 *   change to this file.
 * ──────────────────────────────────────────────────────────────────────────── */

/* ─── Which dashboard, and which panels ───────────────────────────────────────
 *
 * ⚠ WHAT WAS HERE BEFORE, AND WHY IT MATTERED
 *
 *   const isAdmin   = r => ['pastor', 'katibu'].includes(r);
 *   const isFinance = r => ['pastor', 'katibu', 'mweka_hazina'].includes(r);
 *   const isLeader  = r => ['pastor', 'katibu', 'elder', 'group_leader'].includes(r);
 *   const isMember  = r => !isAdmin(r) && !isFinance(r) && !isLeader(r);
 *
 * 'katibu' was never a role value in any version of the schema — the Katibu
 * is a super_admin, and admin:katibu is a role plus a department, not a role
 * called 'katibu'. So that branch never matched anything.
 *
 * After migration 003 the rest stopped matching too, and because isMember was
 * defined as "none of the above", every unmatched role fell through to the
 * MEMBER dashboard. That included super_admin — the Mchungaji and the Katibu
 * were shown the personal dashboard, with no KPI strip, no projects, no
 * resolutions and no pledge administration. isAdmin was false for everybody,
 * so the member-count strip rendered for nobody at all.
 *
 * Gating now asks the grant, so adding a role never means editing this file.
 * ──────────────────────────────────────────────────────────────────────────── */

/**
 * Who gets the management dashboard.
 *
 * Not "which role" but "can this person see anything beyond their own
 * records": parish or jumuiya-wide member access, or custody of church
 * assets. An auditor has member scope 'own' yet belongs here, because the
 * whole point of the role is reading mali and mikataba.
 */
function wantsElevatedDashboard(access) {
  return access.memberScope !== 'own'
      || access.has('mali')
      || access.has('mikataba')
      || access.can('vikao', 'write');
}

// ─── Year scoping ─────────────────────────────────────────────────────────────
/**
 * Everything with a money figure on this dashboard belongs to ONE pledge year,
 * and that year is chosen the same way the Pledges page chooses it.
 * Ref: BSS-KKKT-2026-040, reworked to follow BSS-KKKT-2026-023.
 *
 * ⚠ THE YEAR IS NO LONGER THE CALENDAR YEAR. It used to be
 *   new Date().getFullYear(), which from October pointed at the year that was
 *   ending while the Pledges page (and the member's profile) had already moved
 *   on to next year — where the parish's new commitments are. So in December
 *   the dashboard showed 2026 and the Pledges page showed 2027, and the two
 *   screens quoted different totals for "the" campaign.
 *
 *   Both pages now ask the same three helpers in lib/pledgeUtils:
 *     defaultPledgeYear()   next year from October, else this year
 *     pledgeYearsOf(rows)   the years the register actually holds
 *     resolvePledgeYear()   choice → default → calendar → newest → fallback
 *
 *   The year may also be 'all'. campaignsInYear / rowsInYear pass everything
 *   through for it.
 *
 * ⚠ The subtitle has always said "Year-to-date overview" / "Muhtasari wa mwaka
 *   hadi sasa". The year is named in it rather than implied, so the scope is
 *   visible instead of being something the reader has to assume.
 */
function campaignsInYear(campaigns = [], year) {
  if (year === 'all') return campaigns;
  return campaigns.filter(c => Number(c.pledge_year) === year);
}

/**
 * Keep rows belonging to `year`, and rows that cannot be placed in any year.
 *
 * Pledge rows carry pledge_year; payment rows may not. Where a row says
 * nothing about its year it is KEPT rather than dropped — a figure shown
 * under the wrong heading is a reporting error, but a row that silently
 * disappears from a screen someone works from is never dealt with at all.
 * That is the safer direction for anything awaiting a decision.
 */
function rowsInYear(rows = [], year) {
  if (year === 'all') return rows;
  return rows.filter(r => {
    const y = Number(r?.pledge_year ?? r?.year);
    return !Number.isFinite(y) || y === year;
  });
}

// ─── Pledge data aggregator ───────────────────────────────────────────────────
/**
 * Accepts the array returned by pledgeApi.getCampaigns() (v_pledge_summary rows)
 * and returns the four headline figures for the KPI strip.
 *
 * ⚠ Hand it the SELECTED YEAR's campaigns, not every campaign — see
 *   campaignsInYear above. pendingPayments is deliberately not year-scoped;
 *   the reason is at the call site.
 */
function aggregatePledges(campaigns = [], pendingPayments = []) {
  const totals = campaigns.reduce(
    (acc, c) => {
      const pledged   = Number(c.total_pledged    ?? 0);
      const paid      = Number(c.total_paid       ?? 0);
      acc.totalPledged  += pledged;
      acc.confirmedPaid += paid;
      acc.balanceDue    += Math.max(0, pledged - paid);
      return acc;
    },
    { totalPledged: 0, confirmedPaid: 0, balanceDue: 0 },
  );

  // ⚠ These two were hard-coded to 0 with a note saying the figures "would
  // require a separate getPendingPayments call" — a call this page already
  // makes, and whose rows it already renders in the Pledges tab. So the
  // "payments awaiting confirmation" banner could never appear, the KPI cell
  // always read 0, and the tab badge was always null. The rows were right
  // there; only the count was missing.
  totals.pendingCount  = pendingPayments.length;
  totals.pendingAmount = pendingPayments.reduce((sum, p) => sum + Number(p.amount ?? 0), 0);

  return totals;
}

// ─── Format helpers ───────────────────────────────────────────────────────────
function fmtMoney(n) {
  if (!n && n !== 0) return '—';
  const v = Number(n);
  if (v >= 1e9) return 'TShs ' + (v / 1e9).toFixed(1) + 'B';
  if (v >= 1e6) return 'TShs ' + (v / 1e6).toFixed(1) + 'M';
  if (v >= 1e3) return 'TShs ' + (v / 1e3).toFixed(0) + 'K';
  return 'TShs ' + v.toLocaleString();
}

function fmtDate(d) {
  if (!d) return '—';
  try {
    const s = typeof d === 'string' && !d.includes('T') ? d + 'T00:00:00' : d;
    return new Date(s).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
  } catch { return String(d); }
}

function fmtTime(t) {
  if (!t) return '';
  const [h, m] = t.split(':');
  const hour = parseInt(h);
  return `${hour % 12 || 12}:${m} ${hour < 12 ? 'AM' : 'PM'}`;
}

function parseDuration(iso) {
  if (!iso) return '';
  const m = iso.match(/PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?/);
  if (!m) return '';
  const h = +(m[1] || 0), mn = +(m[2] || 0), s = +(m[3] || 0);
  return h ? `${h}:${String(mn).padStart(2,'0')}:${String(s).padStart(2,'0')}` : `${mn}:${String(s).padStart(2,'0')}`;
}

function fmtViews(n) {
  if (n == null) return null;
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000)     return `${(n / 1_000).toFixed(1)}K`;
  return n.toLocaleString();
}

/**
 * The veil that makes text legible over a photograph.
 *
 * Opaque at the bottom where the words sit, clear at the top where the picture
 * is worth seeing. `floor` raises the whole thing for busy images.
 *
 * ⚠ This REPLACES dimming the photograph itself. A picture at opacity .22 is
 *   not subtle, it is broken-looking, and it buys contrast by throwing away
 *   the only thing the image was there for.
 */
const scrim = (floor = 0) => ({
  position: 'absolute', inset: 0, pointerEvents: 'none',
  background:
    `linear-gradient(to top,
       rgba(36,19,48,${Math.min(1, 0.95 + floor).toFixed(2)}) 0%,
       rgba(36,19,48,${Math.min(1, 0.72 + floor).toFixed(2)}) 34%,
       rgba(36,19,48,${Math.min(1, 0.34 + floor).toFixed(2)}) 68%,
       rgba(36,19,48,${Math.min(1, 0.12 + floor).toFixed(2)}) 100%)`,
});

const MONTHS_ABBR = {
  en: ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'],
  sw: ['Jan','Feb','Mac','Apr','Mei','Jun','Jul','Ago','Sep','Okt','Nov','Des'],
};

const GROUP_ICONS = {
  choir: '♫', youth: '◎', elders: '◈', women: '♀', men: '♂',
  children: '◉', other: '◇', kwaya: '♫', idara: '◉', huduma: '◈', kamati: '◇',
};

const SOCIAL = [
  { key: 'fb', href: 'https://web.facebook.com/profile.php?id=61579436296006', label: 'Facebook',
    icon: <svg viewBox="0 0 24 24" fill="currentColor" width="13" height="13"><path d="M24 12.073c0-6.627-5.373-12-12-12s-12 5.373-12 12c0 5.99 4.388 10.954 10.125 11.854v-8.385H7.078v-3.47h3.047V9.43c0-3.007 1.792-4.669 4.533-4.669 1.312 0 2.686.235 2.686.235v2.953H15.83c-1.491 0-1.956.925-1.956 1.874v2.25h3.328l-.532 3.47h-2.796v8.385C19.612 23.027 24 18.062 24 12.073z"/></svg> },
  { key: 'ig', href: 'https://www.instagram.com/kkktyombo', label: 'Instagram',
    icon: <svg viewBox="0 0 24 24" fill="currentColor" width="13" height="13"><path d="M12 2.163c3.204 0 3.584.012 4.85.07 3.252.148 4.771 1.691 4.919 4.919.058 1.265.069 1.645.069 4.849 0 3.205-.012 3.584-.069 4.849-.149 3.225-1.664 4.771-4.919 4.919-1.266.058-1.644.07-4.85.07-3.204 0-3.584-.012-4.849-.07-3.26-.149-4.771-1.699-4.919-4.92-.058-1.265-.07-1.644-.07-4.849 0-3.204.013-3.583.07-4.849.149-3.227 1.664-4.771 4.919-4.919 1.266-.057 1.645-.069 4.849-.069zM12 0C8.741 0 8.333.014 7.053.072 2.695.272.273 2.69.073 7.052.014 8.333 0 8.741 0 12c0 3.259.014 3.668.072 4.948.2 4.358 2.618 6.78 6.98 6.98C8.333 23.986 8.741 24 12 24c3.259 0 3.668-.014 4.948-.072 4.354-.2 6.782-2.618 6.979-6.98.059-1.28.073-1.689.073-4.948 0-3.259-.014-3.667-.072-4.947-.196-4.354-2.617-6.78-6.979-6.98C15.668.014 15.259 0 12 0zm0 5.838a6.162 6.162 0 1 0 0 12.324 6.162 6.162 0 0 0 0-12.324zM12 16a4 4 0 1 1 0-8 4 4 0 0 1 0 8zm6.406-11.845a1.44 1.44 0 1 0 0 2.881 1.44 1.44 0 0 0 0-2.881z"/></svg> },
  { key: 'yt', href: 'https://www.youtube.com/@KKKTDMPYOMBO', label: 'YouTube',
    icon: <svg viewBox="0 0 24 24" fill="currentColor" width="13" height="13"><path d="M23.5 6.2a3 3 0 0 0-2.1-2.1C19.5 3.6 12 3.6 12 3.6s-7.5 0-9.4.5A3 3 0 0 0 .5 6.2C0 8.1 0 12 0 12s0 3.9.5 5.8a3 3 0 0 0 2.1 2.1c1.9.5 9.4.5 9.4.5s7.5 0 9.4-.5a3 3 0 0 0 2.1-2.1c.5-1.9.5-5.8.5-5.8s0-3.9-.5-5.8zM9.6 15.6V8.4l6.3 3.6-6.3 3.6z"/></svg> },
];

const CHEVRON = (
  <svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor"
    strokeWidth="1.5" strokeLinecap="round" style={{ color: 'var(--border-strong)', flexShrink: 0 }}>
    <path d="M4.5 2.5L8 6l-3.5 3.5"/>
  </svg>
);

// ─── Shared primitives ────────────────────────────────────────────────────────
// Thin wrappers over the design-system classes. They exist to keep markup
// terse, NOT to restyle anything — every visual decision stays in globals.css.

function Panel({ children, className = '', style }) {
  return <div className={`card prose-full ${className}`.trim()} style={style}>{children}</div>;
}

/**
 * A full-bleed band: the same content a Panel would hold, but reaching both
 * edges of the screen and separated from its neighbours by a hairline rather
 * than by a gap and a second border.
 *
 * Panel is kept for anything sitting inside a column, where a frame is still
 * the right answer — a band only makes sense at full width.
 */
function Band({ children, className = '', style, last = false }) {
  return (
    <div className={`prose-full ${className}`.trim()} style={{
      background: 'var(--surface-card)',
      borderBottom: last ? 'none' : '1px solid var(--border-default)',
      ...style,
    }}>
      {children}
    </div>
  );
}

/**
 * Numbers the sections a given person actually sees.
 *
 * ⚠ Hand it the list AFTER gating, never before. Panels here are gated on the
 *   grant, so numbering a fixed list leaves gaps in the sequence — an auditor
 *   would read 01, 03, 04 and reasonably wonder what 02 was and why they are
 *   not allowed to see it. Same reasoning as the landing page, where the
 *   section numbers are computed from the blocks that have content.
 */
function numberer(keys) {
  const order = keys.filter(Boolean);
  return (key) => {
    const i = order.indexOf(key);
    return i < 0 ? null : String(i + 1).padStart(2, '0');
  };
}

/**
 * @param {object}  p
 * @param {string}  p.title
 * @param {string} [p.subtitle]
 * @param {string} [p.action]
 * @param {() => void} [p.onAction]
 * @param {string} [p.actionHref]
 * @param {string} [p.num]   two-digit section number, from numberer() below
 */
function PanelHead({ title, subtitle, action, onAction, actionHref, num }) {
  return (
    <div className="card-header">
      <div style={{ minWidth: 0, display: 'flex', alignItems: 'baseline', gap: 12 }}>
        {num && (
          <span className="font-mono" style={{
            fontSize: 10, fontWeight: 700, letterSpacing: '0.1em',
            color: 'var(--gold)', fontVariantNumeric: 'tabular-nums', flexShrink: 0,
          }}>
            {num}
          </span>
        )}
        <div style={{ minWidth: 0 }}>
          <div className="card-title">{title}</div>
          {subtitle && <div className="card-subtitle">{subtitle}</div>}
        </div>
      </div>
      {action && (
        actionHref
          ? <Link href={actionHref} className="btn btn-ghost btn-sm" style={{ flexShrink: 0 }}>{action}</Link>
          : <button onClick={onAction} className="btn btn-ghost btn-sm" style={{ flexShrink: 0 }}>{action}</button>
      )}
    </div>
  );
}

// Maps a semantic variant onto the .badge-* class it belongs to.
const BADGE_CLASS = {
  success: 'badge-success',
  warning: 'badge-warning',
  danger:  'badge-danger',
  gold:    'badge-gold',
  neutral: 'badge-neutral',
  navy:    'badge-navy',
  blue:    'badge-navy',   // no cool-blue in a two-colour system
};

function Badge({ children, variant = 'neutral' }) {
  return <span className={`badge ${BADGE_CLASS[variant] ?? 'badge-neutral'}`}>{children}</span>;
}

// .progress-fill is the accent fill; .navy and .success are its modifiers.
function ProgressBar({ pct, variant }) {
  const mod = variant ?? (pct >= 75 ? 'success' : pct >= 40 ? '' : 'navy');
  return (
    <div className="progress-bar">
      <div className={`progress-fill ${mod}`.trim()} style={{ width: `${Math.min(100, pct)}%` }} />
    </div>
  );
}

function Spinner({ size = 18 }) {
  return (
    <span
      className="animate-spin"
      style={{
        display: 'inline-block', width: size, height: size, borderRadius: '50%',
        border: '2px solid var(--border-subtle)', borderTopColor: 'var(--text-tertiary)',
      }}
    />
  );
}

function Loading({ pad = 32 }) {
  return (
    <div style={{ display: 'flex', justifyContent: 'center', padding: `${pad}px 0` }}>
      <Spinner />
    </div>
  );
}

function EmptyState({ text }) {
  return (
    <div className="empty-state">
      <p className="empty-state-body">{text}</p>
    </div>
  );
}

// ─── KPI strip ────────────────────────────────────────────────────────────────
/**
 * One dark band, edge to edge.
 *
 * ⚠ WHAT THIS REPLACES. Cells were white except one, which was painted
 *   --navy-dark when `primary` was set. A single dark tile in a row of white
 *   ones does not read as emphasis; it reads as a cell that failed to load, or
 *   as a theme applied halfway. And which cell got it depended on the grant —
 *   `primary: !seesMembers` — so the dark tile moved around the strip
 *   depending on who was looking.
 *
 *   The band is now one ground. Emphasis is carried by the figure itself: the
 *   `primary` cell is set in gold at a larger size, which is emphasis that
 *   survives being moved from one end of the strip to the other.
 */
function KpiStrip({ cells }) {
  return (
    <div className="kpi-band" style={{
      display: 'grid',
      gridTemplateColumns: `repeat(${cells.length}, 1fr)`,
      background: 'var(--navy-dark)',
      borderBottom: '1px solid var(--border-nav, var(--navy-mid))',
    }}>
      {cells.map((c, i) => (
        <div key={i} style={{
          padding: '1.5rem 1.5rem 1.375rem',
          borderRight: i < cells.length - 1 ? '1px solid rgba(255,255,255,.08)' : 'none',
          position: 'relative',
          minWidth: 0,
        }}>
          <div className="stat-label" style={{ color: 'rgba(255,255,255,.42)' }}>
            {c.label}
          </div>
          <div className="font-display" style={{
            fontSize: c.primary ? 36 : 30,
            fontWeight: 700,
            letterSpacing: '-0.02em',
            lineHeight: 1,
            marginTop: 10,
            fontVariantNumeric: 'tabular-nums',
            color: c.primary ? 'var(--gold)' : 'var(--text-inverse)',
            overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
          }}>
            {c.value}
          </div>
          {c.sub && (
            <div style={{
              fontSize: 11, marginTop: 6, lineHeight: 1.4,
              // subColor is a semantic token from the call site (success /
              // danger / warning). Over navy those stay legible, so they are
              // honoured as given rather than flattened to white.
              color: c.subColor ?? 'rgba(255,255,255,.4)',
            }}>
              {c.sub}
            </div>
          )}
          {c.pct != null && (
            <div style={{ position: 'absolute', bottom: 0, left: 0, right: 0, height: 2, background: 'rgba(255,255,255,.1)' }}>
              <div style={{ height: '100%', width: `${c.pct}%`, background: 'var(--gold)' }} />
            </div>
          )}
        </div>
      ))}
    </div>
  );
}

// ─── Page header ──────────────────────────────────────────────────────────────
// .page-header supplies the plum ground, the grid texture (::before) and the
// gold rule (::after) — so none of that is rebuilt here.
function PageHeader({ eyebrow, title, subtitle, children }) {
  return (
    <div className="page-header">
      <div style={{ position: 'relative', display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between', gap: 16, flexWrap: 'wrap' }}>
        <div style={{ minWidth: 0 }}>
          {eyebrow  && <div className="page-header-eyebrow">{eyebrow}</div>}
          <h1 className="page-header-title">{title}</h1>
          {subtitle && <p className="page-header-subtitle">{subtitle}</p>}
        </div>
        {children && <div className="page-header-actions" style={{ marginTop: 0, flexShrink: 0 }}>{children}</div>}
      </div>
    </div>
  );
}

// ─── Year select ──────────────────────────────────────────────────────────────
/**
 * The same control the Pledges page carries, drawn over the dark header.
 *
 * Lists only the years the register HOLDS, plus "all years", so there is no
 * empty year to land on. Colours are variables and rgba veils per the styling
 * policy at the head of this file; the option text is dark because the browser
 * draws the open list on a white ground, where the header's light text would
 * disappear.
 */
function YearSelect({ year, years, onChange, lang }) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
      <label
        htmlFor="dash-year"
        className="stat-label"
        style={{ color: 'rgba(255,255,255,.45)' }}
      >
        {lang === 'sw' ? 'Mwaka' : 'Year'}
      </label>
      <select
        id="dash-year"
        value={year}
        onChange={e => onChange(e.target.value)}
        style={{
          background: 'rgba(255,255,255,0.08)',
          border: '1px solid rgba(255,255,255,0.18)',
          borderRadius: 8, padding: '0.3rem 0.6rem',
          color: 'var(--gold)', fontSize: 14, fontWeight: 700,
          fontFamily: 'inherit', cursor: 'pointer',
        }}
      >
        {years.map(y => (
          <option key={y} value={y} style={{ color: 'var(--text-primary)' }}>{y}</option>
        ))}
        <option value="all" style={{ color: 'var(--text-primary)' }}>
          {lang === 'sw' ? 'Miaka yote' : 'All years'}
        </option>
      </select>
    </div>
  );
}

// ─── Announcement banner ──────────────────────────────────────────────────────
/**
 * The hero of this page: a photograph with the parish's news over it.
 *
 * `greeting` is rendered at the TOP of the band, over the same image. On the
 * member dashboard the welcome used to sit in a white strip of its own above
 * this one — two bands stacked, the first of them text on white with nothing
 * else in it, which is exactly the emptiness that got called out on the
 * landing page. One band, one image, the greeting and the news sharing it.
 *
 * @param {object}    p
 * @param {object[]}  p.announcements
 * @param {string}    p.lang
 * @param {import('react').ReactNode} [p.greeting]
 * @param {number}   [p.minHeight]
 */
function AnnouncementsBanner({ announcements, lang, greeting, minHeight = 240 }) {

  const [active, setActive] = useState(0);
  useEffect(() => {
    if (announcements.length < 2) return;
    const id = setInterval(() => setActive(a => (a + 1) % announcements.length), 5500);
    return () => clearInterval(id);
  }, [announcements.length]);

  // ⚠ A rotating index outliving a shorter list would read past its end. The
  //   list is refetched on grant change, so this is reachable.
  const ev = announcements.length ? announcements[active % announcements.length] : null;

  if (!ev) {
    return (
      <div style={{
        minHeight, display: 'flex', flexDirection: 'column',
        alignItems: 'flex-start', justifyContent: greeting ? 'space-between' : 'center',
        background: 'linear-gradient(135deg, var(--navy-dark) 0%, var(--navy-mid) 100%)',
        padding: greeting ? '26px 2.5rem 24px' : 0,
      }}>
        {greeting}
        <span style={{ fontSize: 12, color: 'rgba(255,255,255,.3)', alignSelf: greeting ? 'flex-start' : 'center' }}>
          {lang === 'sw' ? 'Hakuna matangazo' : 'No announcements'}
        </span>
      </div>
    );
  }

  const title = lang === 'sw' ? ev.title_sw : ev.title_en;
  const body  = lang === 'sw' ? ev.body_sw  : ev.body_en;

  return (
    <div className="prose-full" style={{ position: 'relative', background: 'var(--navy-dark)', overflow: 'hidden', minHeight, userSelect: 'none' }}>
      {ev.image_url && (
        <div style={{
          position: 'absolute', inset: 0,
          backgroundImage: `url(${ev.image_url})`,
          backgroundSize: 'cover', backgroundPosition: 'center',
        }} />
      )}
      <div style={ev.image_url
        ? scrim()
        : { position: 'absolute', inset: 0, pointerEvents: 'none', background: 'linear-gradient(135deg, var(--navy-dark) 0%, var(--navy-mid) 100%)' }
      } />
      <div className="gold-bar-h" style={{ position: 'absolute', top: 0, left: 0, right: 0, borderRadius: 0 }} />

      <div style={{
        position: 'relative', display: 'flex', flexDirection: 'column',
        justifyContent: 'space-between', minHeight,
        padding: '26px 2.5rem 24px',
      }}>
        {greeting ?? <span />}

        <div style={{ maxWidth: '52ch' }}>
          <div>
            <span className="hero-tag">
              <span className="status-dot pending" style={{ width: 4, height: 4 }} />
              {lang === 'sw' ? 'Tangazo' : 'Announcement'}
            </span>
          </div>
          <p className="font-display" style={{ fontSize: 'clamp(22px, 2.6vw, 30px)', fontWeight: 700, color: 'var(--text-inverse)', lineHeight: 1.2, letterSpacing: '-0.02em', marginBottom: 8, display: '-webkit-box', WebkitLineClamp: 3, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>{title}</p>
          <p style={{ fontSize: 13, color: 'rgba(255,255,255,.6)', lineHeight: 1.65, marginBottom: 16, display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>{body}</p>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 16 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <span style={{ fontSize: 10, color: 'rgba(255,255,255,.4)', fontVariantNumeric: 'tabular-nums' }}>
                {new Date(ev.created_at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}
              </span>
              {ev.author_name && <><span style={{ color: 'rgba(255,255,255,.2)' }}>·</span><span style={{ fontSize: 10, color: 'rgba(255,255,255,.4)' }}>{ev.author_name}</span></>}
            </div>
            {announcements.length > 1 && (
              <div style={{ display: 'flex', gap: 5, flexShrink: 0 }}>
                {announcements.map((_, i) => (
                  <button key={i} onClick={() => setActive(i)} aria-label={`${i + 1}`} style={{
                    width: i === active ? 20 : 4, height: 4, borderRadius: 99, border: 'none', cursor: 'pointer',
                    paddingTop: 0, paddingBottom: 0, paddingLeft: 0, paddingRight: 0,
                    background: i === active ? 'var(--gold)' : 'rgba(255,255,255,.3)',
                    transition: 'width .3s ease, background .3s ease',
                  }} />
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

// ─── Announcement card ────────────────────────────────────────────────────────
/**
 * ⚠ THE WASHED PHOTOGRAPH (BSS-KKKT-2026-060).
 *
 *   {a.image_url && <div style={{ …, opacity: 0.22 }} />}
 *
 * The card carried its image at 22% over a dark ground, which is the one thing
 * that went wrong on the landing page too: not a picture, not a texture, just
 * a grey smear that made the card look like it had failed to paint. A parish
 * posting a photograph of a baptism to the noticeboard gets a grey rectangle.
 *
 * The image now runs at full strength with a scrim over it, and the card grows
 * a minimum height so there is room for the picture to be a picture. Cards
 * WITHOUT an image are unchanged — they stay compact, so a text notice does
 * not pretend to be a photograph by reserving space for one.
 */
function AnnouncementCard({ a, lang, t }) {
  const title    = lang === 'sw' ? a.title_sw : a.title_en;
  const body     = lang === 'sw' ? a.body_sw  : a.body_en;
  const isChurch = a.scope === 'church';
  const rail     = isChurch ? 'var(--gold)' : 'var(--navy-light)';
  const hasImage = !!a.image_url;

  return (
    <div className="card card-navy prose-full" style={{
      position: 'relative',
      overflow: 'hidden',
      minHeight: hasImage ? 164 : undefined,
      display: 'flex',
      flexDirection: 'column',
      justifyContent: 'flex-end',
    }}>
      {hasImage && (
        <div style={{
          position: 'absolute', inset: 0,
          backgroundImage: `url(${a.image_url})`,
          backgroundSize: 'cover', backgroundPosition: 'center',
        }} />
      )}
      {hasImage && <div style={scrim()} />}
      <div style={{ position: 'absolute', top: 0, left: 0, bottom: 0, width: 2, background: rail, zIndex: 1 }} />
      <div style={{ padding: '14px 16px 14px 20px', position: 'relative' }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 6, gap: 8 }}>
          <span style={{ fontSize: 9, fontWeight: 700, letterSpacing: '0.12em', textTransform: 'uppercase', color: rail }}>
            {isChurch ? (lang === 'sw' ? 'Kanisa Lote' : 'Church-wide') : (a.group_name || (lang === 'sw' ? 'Kikundi' : 'Group'))}
          </span>
          <span style={{ fontSize: 9, color: 'rgba(255,255,255,.4)', fontVariantNumeric: 'tabular-nums', flexShrink: 0 }}>
            {new Date(a.created_at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: '2-digit' })}
          </span>
        </div>
        <p className="font-display" style={{ fontSize: hasImage ? 16 : 13, fontWeight: 600, color: 'var(--text-inverse)', lineHeight: 1.3, letterSpacing: hasImage ? '-0.01em' : undefined, marginBottom: 4 }}>{title}</p>
        <p style={{ fontSize: 11, color: 'rgba(255,255,255,.55)', lineHeight: 1.6, marginBottom: a.author_name ? 8 : 0, display: '-webkit-box', WebkitLineClamp: hasImage ? 2 : 3, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>{body}</p>
        {a.author_name && <span style={{ fontSize: 10, color: 'rgba(255,255,255,.35)' }}>{t('posted_by')} {a.author_name}</span>}
      </div>
    </div>
  );
}

// ─── Campaign progress row ────────────────────────────────────────────────────
function CampaignRow({ c, lang, showPending = false }) {
  const pledged   = Number(c.total_pledged    ?? c.target_amount    ?? 0);
  const confirmed = Number(c.total_paid ?? c.confirmed_amount ?? c.collected_amount ?? 0);
  const pending   = Number(c.pending_amount   ?? 0);
  const balance   = Number(c.balance_due      ?? Math.max(0, pledged - confirmed));
  const pct       = pledged ? Math.round((confirmed / pledged) * 100) : 0;
  const isActive  = c.is_active || c.status === 'active';
  const shortCode = (c.name || 'AHD').slice(0, 3).toUpperCase();

  return (
    <div style={{ padding: '1rem 1.25rem', borderBottom: '1px solid var(--border-subtle)' }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, marginBottom: 6 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
          <span style={{
            width: 34, height: 34, borderRadius: 8, flexShrink: 0,
            background: 'var(--navy-dark)', color: 'var(--gold)',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            fontSize: 11, fontWeight: 800,
          }}>
            {shortCode}
          </span>
          <div style={{ minWidth: 0 }}>
            <p style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-primary)', lineHeight: 1.3, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{c.name}</p>
            <p style={{ fontSize: 11, color: 'var(--text-tertiary)', marginTop: 1 }}>
              {c.subscriber_count ?? c.member_count ?? '—'} {lang === 'sw' ? 'washrika' : 'members'}
              {c.end_date ? ` · ${lang === 'sw' ? 'Mwisho' : 'ends'} ${fmtDate(c.end_date)}` : ''}
            </p>
          </div>
        </div>
        <div style={{ textAlign: 'right', flexShrink: 0 }}>
          <div className="font-display" style={{ fontSize: 20, fontWeight: 700, color: 'var(--text-primary)', fontVariantNumeric: 'tabular-nums', lineHeight: 1 }}>{pct}%</div>
          <div style={{ fontSize: 10, color: 'var(--text-tertiary)', marginTop: 2 }}>{fmtMoney(balance)} {lang === 'sw' ? 'iliyobaki' : 'remaining'}</div>
        </div>
      </div>
      <ProgressBar pct={pct} />
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginTop: 6, flexWrap: 'wrap' }}>
        <span style={{ fontSize: 11, color: 'var(--text-tertiary)' }}>
          {lang === 'sw' ? 'Imethibitishwa' : 'Confirmed'}: <strong style={{ color: 'var(--text-primary)' }}>{fmtMoney(confirmed)}</strong>
        </span>
        {showPending && pending > 0 && (
          <span style={{ fontSize: 11, color: 'var(--warning)', fontWeight: 600 }}>
            + {fmtMoney(pending)} {lang === 'sw' ? 'inasubiri' : 'pending'}
          </span>
        )}
        <Badge variant={isActive ? 'success' : 'neutral'}>
          {isActive ? (lang === 'sw' ? 'Hai' : 'Active') : (lang === 'sw' ? 'Imefungwa' : 'Closed')}
        </Badge>
      </div>
    </div>
  );
}

// ─── Pending payment row (elevated → Pledges tab) ─────────────────────────────
function PendingPaymentRow({ p, lang, isLast }) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '0.875rem 1.25rem', borderBottom: isLast ? 'none' : '1px solid var(--border-subtle)' }}>
      <div style={{
        width: 48, height: 48, borderRadius: 10, flexShrink: 0,
        background: 'var(--warning-bg)', border: '1px solid var(--border-default)',
        display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center',
      }}>
        <span style={{ fontSize: 9, fontWeight: 700, letterSpacing: '0.06em', textTransform: 'uppercase', color: 'var(--warning)', lineHeight: 1 }}>TShs</span>
        <span style={{ fontSize: 11, fontWeight: 800, color: 'var(--warning)', fontVariantNumeric: 'tabular-nums', lineHeight: 1.3 }}>
          {Number(p.amount) >= 1000 ? (Number(p.amount) / 1000).toFixed(0) + 'K' : Number(p.amount).toLocaleString()}
        </span>
      </div>
      <div style={{ flex: 1, minWidth: 0 }}>
        <p style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-primary)', lineHeight: 1.3, marginBottom: 2 }}>{p.member_name ?? '—'}</p>
        <p style={{ fontSize: 11, color: 'var(--text-tertiary)' }}>
          {p.campaign_name ?? '—'}
          {p.payment_method ? ` · ${p.payment_method}` : ''}
          {p.reference_number ? ` · ${p.reference_number}` : ''}
        </p>
      </div>
      <div style={{ textAlign: 'right', flexShrink: 0 }}>
        <span style={{ fontSize: 11, color: 'var(--text-tertiary)' }}>{fmtDate(p.payment_date)}</span>
        {p.receipt_url && (
          <a href={p.receipt_url} target="_blank" rel="noopener noreferrer" style={{ display: 'block', fontSize: 10, fontWeight: 600, marginTop: 2 }}>
            {lang === 'sw' ? 'Risiti →' : 'Receipt →'}
          </a>
        )}
      </div>
    </div>
  );
}

// ─── Member's own pledge row ──────────────────────────────────────────────────
function MemberPledgeRow({ p, lang, isLast }) {
  const pledged   = Number(p.pledge_amount    ?? 0);
  const confirmed = Number(p.confirmed_amount ?? 0);
  const pending   = Number(p.pending_amount   ?? 0);
  const balance   = Number(p.balance_due      ?? Math.max(0, pledged - confirmed));
  const pct       = pledged ? Math.round((confirmed / pledged) * 100) : 0;

  const statusVariant = { active: 'success', pending: 'warning', rejected: 'danger' }[p.pledge_status] ?? 'neutral';
  const statusLabel   = {
    active:   lang === 'sw' ? 'Hai'         : 'Active',
    pending:  lang === 'sw' ? 'Inasubiri'   : 'Pending',
    rejected: lang === 'sw' ? 'Ilikataliwa' : 'Rejected',
  }[p.pledge_status] ?? p.pledge_status ?? '—';

  return (
    <div style={{ padding: '1rem 1.25rem', borderBottom: isLast ? 'none' : '1px solid var(--border-subtle)' }}>
      <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12, marginBottom: 6 }}>
        <div style={{ minWidth: 0 }}>
          <p style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-primary)', lineHeight: 1.3, marginBottom: 3 }}>{p.campaign_name ?? '—'}</p>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
            <Badge variant={statusVariant}>{statusLabel}</Badge>
            {pending > 0 && <Badge variant="warning">{fmtMoney(pending)} {lang === 'sw' ? 'inasubiri' : 'awaiting'}</Badge>}
          </div>
        </div>
        <div style={{ textAlign: 'right', flexShrink: 0 }}>
          <p style={{ fontSize: 11, color: 'var(--text-tertiary)' }}>{lang === 'sw' ? 'Ahadi' : 'Pledged'}</p>
          <p className="font-display" style={{ fontSize: 16, fontWeight: 700, color: 'var(--text-primary)', fontVariantNumeric: 'tabular-nums' }}>{fmtMoney(pledged)}</p>
        </div>
      </div>
      <ProgressBar pct={pct} />
      <div style={{ display: 'flex', gap: 16, marginTop: 6, flexWrap: 'wrap' }}>
        <span style={{ fontSize: 11, color: 'var(--text-tertiary)' }}>
          {lang === 'sw' ? 'Lililolipwa' : 'Paid'}: <strong style={{ color: 'var(--success)' }}>{fmtMoney(confirmed)}</strong>
        </span>
        <span style={{ fontSize: 11, color: 'var(--text-tertiary)' }}>
          {lang === 'sw' ? 'Iliyobaki' : 'Balance'}: <strong style={{ color: balance > 0 ? 'var(--danger)' : 'var(--success)' }}>{fmtMoney(balance)}</strong>
        </span>
        {p.next_installment_date && (
          <span style={{ fontSize: 11, color: 'var(--text-tertiary)' }}>
            {lang === 'sw' ? 'Awamu ifuatayo' : 'Next'}: <strong style={{ color: 'var(--text-primary)' }}>{fmtDate(p.next_installment_date)}</strong>
          </span>
        )}
      </div>
    </div>
  );
}

// ─── YouTube video thumbnail ──────────────────────────────────────────────────
function VideoThumb({ v, lang, style }) {
  return (
    <a href={v.url} target="_blank" rel="noopener noreferrer" className="video-thumb" style={{ display: 'block', textDecoration: 'none', ...style }}>
      <div style={{ position: 'relative', aspectRatio: '16/9', background: 'var(--navy-dark)', overflow: 'hidden' }}>
        {v.thumbnail
          ? <img src={v.thumbnail} alt={v.title} draggable={false} style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }} />
          : <div style={{ width: '100%', height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              <svg width="24" height="24" viewBox="0 0 24 24" fill="rgba(255,255,255,0.2)"><path d="M23.5 6.2a3 3 0 0 0-2.1-2.1C19.5 3.6 12 3.6 12 3.6s-7.5 0-9.4.5A3 3 0 0 0 .5 6.2C0 8.1 0 12 0 12s0 3.9.5 5.8a3 3 0 0 0 2.1 2.1c1.9.5 9.4.5 9.4.5s7.5 0 9.4-.5a3 3 0 0 0 2.1-2.1c.5-1.9.5-5.8.5-5.8s0-3.9-.5-5.8zM9.6 15.6V8.4l6.3 3.6-6.3 3.6z"/></svg>
            </div>
        }
        <div style={{ position: 'absolute', bottom: 0, left: 0, right: 0, height: '65%', background: 'linear-gradient(to top, rgba(36,19,48,.95) 0%, transparent 100%)', pointerEvents: 'none' }} />
        {/* ⚠ was rgba(28,25,23,.78) — a warm grey, and the only one on a page
            whose every other dark surface is the navy. A third colour nobody
            named, which is what the styling policy at the head of this file is
            about. Now the scrim's navy. */}
        {v.duration && <span className="font-mono" style={{ position: 'absolute', bottom: 28, right: 6, background: 'rgba(36,19,48,.82)', color: 'var(--text-inverse)', fontSize: 8, fontWeight: 700, borderRadius: 3, padding: '1px 4px', fontVariantNumeric: 'tabular-nums' }}>{parseDuration(v.duration)}</span>}
        <div style={{ position: 'absolute', bottom: 0, left: 0, right: 0, padding: '0 8px 7px' }}>
          <p style={{ fontSize: 10, fontWeight: 600, color: 'var(--text-inverse)', lineHeight: 1.3, margin: '0 0 2px', display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>{v.title}</p>
          {v.viewCount != null && <span style={{ fontSize: 8, color: 'rgba(255,255,255,.5)', fontVariantNumeric: 'tabular-nums' }}>{fmtViews(v.viewCount)} {lang === 'sw' ? 'maoni' : 'views'}</span>}
        </div>
      </div>
    </a>
  );
}

// ─── Events list ──────────────────────────────────────────────────────────────
function EventsList({ events, lang, loading }) {
  if (loading) return <Loading />;
  if (!events?.length) return <EmptyState text={lang === 'sw' ? 'Hakuna matukio yanayokuja' : 'No upcoming events'} />;
  return (
    <div>
      {events.slice(0, 5).map((ev, i) => {
        const dateStr = ev.event_date?.split('T')[0] || ev.event_date;
        const d       = new Date(dateStr + 'T00:00:00');
        const title   = lang === 'sw' ? ev.title_sw : ev.title_en;
        return (
          <div key={ev.id}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '12px 20px' }}>
              <div style={{ flexShrink: 0, width: 42, textAlign: 'center', background: 'var(--surface-page)', borderRadius: 8, padding: '6px 4px' }}>
                <div className="font-display" style={{ fontSize: 20, fontWeight: 700, color: 'var(--text-primary)', lineHeight: 1, fontVariantNumeric: 'tabular-nums' }}>
                  {String(d.getDate()).padStart(2, '0')}
                </div>
                <div className="stat-label" style={{ fontSize: 9, marginTop: 2 }}>
                  {MONTHS_ABBR[lang][d.getMonth()]}
                </div>
              </div>
              <div style={{ flex: 1, minWidth: 0 }}>
                <p style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-primary)', lineHeight: 1.3, marginBottom: 2, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{title}</p>
                {(ev.start_time || ev.location) && (
                  <p style={{ fontSize: 11, color: 'var(--text-tertiary)' }}>
                    {ev.start_time && fmtTime(ev.start_time)}
                    {ev.start_time && ev.location && ' · '}
                    {ev.location}
                  </p>
                )}
              </div>
            </div>
            {i < Math.min(events.length, 5) - 1 && <hr className="divider" style={{ marginLeft: 74 }} />}
          </div>
        );
      })}
    </div>
  );
}

// ─── Groups list ──────────────────────────────────────────────────────────────
// .menu-item carries its own hover — no JS mouse handlers needed.
function GroupsList({ groups, lang }) {
  if (!groups.length) return <EmptyState text={lang === 'sw' ? 'Hakuna vikundi' : 'No groups'} />;
  return (
    <div style={{ padding: '0.375rem' }}>
      {groups.slice(0, 5).map(g => (
        <Link key={g.id} href={`/dashboard/groups/${g.id}`} className="menu-item" style={{ gap: 12, padding: '10px 16px' }}>
          <span style={{
            width: 30, height: 30, borderRadius: 7, flexShrink: 0,
            background: 'var(--surface-page)', border: '1px solid var(--border-default)',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            fontSize: 12, color: 'var(--text-tertiary)',
          }}>
            {GROUP_ICONS[g.type] || '◇'}
          </span>
          <div style={{ flex: 1, minWidth: 0 }}>
            <p style={{ fontSize: 13, fontWeight: 500, color: 'var(--text-primary)', lineHeight: 1, marginBottom: 2, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {lang === 'sw' ? (g.name_sw || g.name) : g.name}
            </p>
            <p style={{ fontSize: 11, color: 'var(--text-tertiary)' }}>
              {g.member_count} {lang === 'sw' ? 'washarika' : 'members'}
            </p>
          </div>
          {CHEVRON}
        </Link>
      ))}
      {groups.length > 5 && (
        <Link href="/dashboard/groups" className="menu-item" style={{ gap: 12, padding: '10px 16px' }}>
          <span style={{
            width: 30, height: 30, borderRadius: 7, flexShrink: 0,
            background: 'var(--surface-page)', border: '1px dashed var(--border-default)',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            fontSize: 11, color: 'var(--text-tertiary)',
          }}>···</span>
          <span style={{ fontSize: 13, fontWeight: 500, color: 'var(--text-secondary)' }}>
            {lang === 'sw' ? `Vikundi vyote (${groups.length})` : `All groups (${groups.length})`}
          </span>
        </Link>
      )}
    </div>
  );
}

// ─── Social links ─────────────────────────────────────────────────────────────
// .btn-secondary already defines the resting and hover states.
function SocialLinks({ lang }) {
  return (
    <div style={{ padding: '14px 20px 20px' }}>
      <p className="stat-label" style={{ marginBottom: 10 }}>
        {lang === 'sw' ? 'Mitandao' : 'Follow us'}
      </p>
      <div style={{ display: 'flex', gap: 6 }}>
        {SOCIAL.map(({ key, href, label, icon }) => (
          <a key={key} href={href} target="_blank" rel="noopener noreferrer" title={label}
            className="btn btn-secondary btn-icon btn-sm">
            {icon}
          </a>
        ))}
      </div>
    </div>
  );
}

// ─── Mobile tab bar ───────────────────────────────────────────────────────────
function MobileTabs({ tab, setTab, tabs }) {
  return (
    <div className="tabs" style={{ overflowX: 'auto', scrollbarWidth: 'none' }}>
      {tabs.map(({ key, label }) => (
        <button key={key} onClick={() => setTab(key)}
          className={`tab ${tab === key ? 'active' : ''}`.trim()}
          style={{ flex: '1 0 auto', justifyContent: 'center' }}>
          {label}
        </button>
      ))}
    </div>
  );
}

// ═══════════════════════════════════════════════════════════════════════════════
//  MEMBER DASHBOARD
// ═══════════════════════════════════════════════════════════════════════════════
function MemberDashboard({ user, lang, t, access, year, announcements, videos, groups, upcomingEvents, memberPledges, loading }) {
  const firstName     = user.full_name?.split(' ')[0] ?? '';
  const [tab, setTab] = useState('announcements');

  // Not every role that lands here holds a sadaka grant, so "My Pledges"
  // cannot be unconditional — the page would show an empty panel for data
  // the API refused.
  const seesPledges = access.has('sadaka');

  const mobileTabs = [
    { key: 'announcements', label: lang === 'sw' ? 'Matangazo' : 'Announcements' },
    seesPledges && { key: 'pledges', label: lang === 'sw' ? 'Ahadi' : 'Pledges' },
    { key: 'videos',        label: 'YouTube' },
    { key: 'groups',        label: lang === 'sw' ? 'Vikundi' : 'Groups' },
    { key: 'events',        label: lang === 'sw' ? 'Ratiba' : 'Schedule' },
  ].filter(Boolean);

  /**
   * The pledge year's pledges, rejected ones excluded.
   *
   * `year` is chosen by DashboardPage the way the Pledges page chooses it:
   * next year from October (where the member's new commitments are), falling
   * back to a year the member actually has pledges for. A member has no select
   * here, so it is never 'all'; the full history is behind "All →".
   *
   * getMemberPledges takes no year, so a member who has pledged for several
   * years received all of them at once — last year's fulfilled pledge sitting
   * above this year's outstanding one, with nothing to tell them apart. Rows
   * that carry no pledge_year are kept; see rowsInYear.
   */
  const activePledges = rowsInYear(memberPledges, year)
    .filter(p => p.pledge_status !== 'rejected');
  const videoCount    = Math.min(videos.length, 6);

  /**
   * The welcome, rendered over the banner photograph rather than in a white
   * strip of its own above it. The jumuiya moves up here too — it was a grey
   * 11px note floating at the right-hand end of that strip, which is a strange
   * place for the one fact that tells a member which announcements are theirs.
   *
   * ⚠ Also passed to the LOADING placeholder, so the name is on screen from
   *   the first paint. Greeting someone by name a second after the page
   *   appears makes the page look like it is still deciding who they are.
   */
  const greeting = (
    <div style={{ minWidth: 0 }}>
      <p className="stat-label" style={{ color: 'rgba(255,255,255,.42)', marginBottom: 5 }}>
        {lang === 'sw' ? 'Dashibodi' : 'Dashboard'}
        {user.group_name ? ` · ${user.group_name}` : ''}
      </p>
      <h2 className="font-display" style={{
        fontSize: 'clamp(22px, 2.4vw, 28px)', fontWeight: 700,
        letterSpacing: '-0.02em', lineHeight: 1.15, color: 'var(--text-inverse)',
      }}>
        {lang === 'sw' ? `Karibu, ${firstName}` : `Welcome, ${firstName}`}
      </h2>
    </div>
  );

  return (
    <div style={{ background: 'var(--surface-page)', minHeight: '100%' }}>
      {/* Layout-only rules. No colours, no type — those live in globals.css. */}
      <style>{`
        .member-mobile  { display: block; }
        .member-desktop { display: none; }
        .vid-grid       { display: grid; grid-template-columns: 1fr; }
        .desktop-banner { display: none; }
        .video-thumb:hover { opacity: .85; }

        /* Edge to edge: a column of bands, separated by a hairline instead of
           by a gap and a second border. The cards keep their internals and
           lose only the frame — see rule 2 at the head of this file. */
        .flush-col              { display: flex; flex-direction: column; min-width: 0; }
        .flush-col > .card      { border-radius: 0; border-left: none; border-right: none; border-top: none; }
        .flush-col > .card:last-child { border-bottom: none; }

        @media (min-width: 900px) {
          .member-mobile  { display: none !important; }
          .member-desktop { display: grid !important; grid-template-columns: minmax(0,1.65fr) minmax(0,1fr); gap: 0; padding: 0; }
          .member-desktop > .flush-col + .flush-col { border-left: 1px solid var(--border-default); }
          .vid-grid       { grid-template-columns: 1fr 1fr; }
          .desktop-banner { display: block; }
        }
      `}</style>

      {/* ── MOBILE layout ── */}
      <div className="member-mobile">
        {loading
          ? <div style={{ minHeight: 240, background: 'var(--navy-dark)', display: 'flex', flexDirection: 'column', justifyContent: 'space-between', padding: '26px 2.5rem 24px' }}>
              {greeting}
              <Spinner />
            </div>
          : <AnnouncementsBanner announcements={announcements} lang={lang} greeting={greeting} />
        }
        <MobileTabs tab={tab} setTab={setTab} tabs={mobileTabs} />
        <div className="flush-col">

          {tab === 'announcements' && (
            loading
              ? <Loading pad={40} />
              : !announcements.length
                ? <EmptyState text={lang === 'sw' ? 'Hakuna matangazo' : 'No announcements'} />
                : <div style={{ display: 'flex', flexDirection: 'column', gap: 10, padding: 16 }}>
                    {announcements.map(a => <AnnouncementCard key={a.id} a={a} lang={lang} t={t} />)}
                  </div>
          )}

          {tab === 'pledges' && seesPledges && (
            <Panel>
              <PanelHead title={lang === 'sw' ? 'Ahadi Zangu' : 'My Pledges'} subtitle={String(year)} actionHref="/dashboard/pledges" action={lang === 'sw' ? 'Zote →' : 'All →'} />
              {loading
                ? <Loading />
                : !activePledges.length
                  ? <EmptyState text={lang === 'sw' ? `Huna ahadi za mwaka ${year}` : `You have no pledges for ${year}`} />
                  : activePledges.map((p, i) => <MemberPledgeRow key={p.id ?? i} p={p} lang={lang} isLast={i === activePledges.length - 1} />)
              }
            </Panel>
          )}

          {tab === 'videos' && (
            <Panel>
              <PanelHead title={lang === 'sw' ? 'Hivi Karibuni' : 'Latest Videos'} />
              {videos.slice(0, 6).map((v, i) => (
                <VideoThumb key={v.id} v={v} lang={lang}
                  style={{ borderBottom: i === videoCount - 1 ? 'none' : '1px solid var(--border-subtle)' }} />
              ))}
              {!videos.length && <EmptyState text={lang === 'sw' ? 'Hakuna video' : 'No videos yet'} />}
            </Panel>
          )}

          {tab === 'groups' && (
            <div className="flush-col">
              <Panel><PanelHead title={lang === 'sw' ? 'Vikundi' : 'Groups'} /><GroupsList groups={groups} lang={lang} /></Panel>
              <Panel><SocialLinks lang={lang} /></Panel>
            </div>
          )}

          {tab === 'events' && (
            <Panel>
              <PanelHead title={lang === 'sw' ? 'Ratiba' : 'Schedule'} action={lang === 'sw' ? 'Zote →' : 'See all →'} actionHref="/dashboard/events" />
              <EventsList events={upcomingEvents} lang={lang} loading={loading} />
            </Panel>
          )}
        </div>
      </div>

      {/* ── DESKTOP banner (above grid) ── */}
      <div className="desktop-banner">
        {loading
          ? <div style={{ minHeight: 300, background: 'var(--navy-dark)', display: 'flex', flexDirection: 'column', justifyContent: 'space-between', padding: '26px 2.5rem 24px' }}>
              {greeting}
              <Spinner />
            </div>
          : <AnnouncementsBanner announcements={announcements} lang={lang} greeting={greeting} minHeight={300} />
        }
      </div>

      {/* ── DESKTOP two-column grid ── */}
      <div className="member-desktop" style={{ display: 'none' }}>

        {/* Left: videos + events */}
        <div className="flush-col">
          <Panel>
            <PanelHead title={lang === 'sw' ? 'Hivi Karibuni' : 'Latest Videos'} action={lang === 'sw' ? 'Zote →' : 'See all →'} />
            <div className="vid-grid">
              {videos.slice(0, 6).map((v, i) => (
                <VideoThumb key={v.id} v={v} lang={lang} style={{
                  borderRight:  i % 2 === 1            ? 'none' : '1px solid var(--border-subtle)',
                  borderBottom: i >= videoCount - 2    ? 'none' : '1px solid var(--border-subtle)',
                }} />
              ))}
              {!videos.length && (
                <div style={{ gridColumn: '1/-1' }}>
                  <EmptyState text={lang === 'sw' ? 'Hakuna video' : 'No videos yet'} />
                </div>
              )}
            </div>
          </Panel>

          <Panel>
            <PanelHead title={lang === 'sw' ? 'Ratiba' : 'Upcoming Events'} action={lang === 'sw' ? 'Zote →' : 'See all →'} actionHref="/dashboard/events" />
            <EventsList events={upcomingEvents} lang={lang} loading={loading} />
          </Panel>
        </div>

        {/* Right: pledges + announcements + groups + social */}
        <div className="flush-col">

          {seesPledges && (
            <Panel>
              <PanelHead title={lang === 'sw' ? 'Ahadi Zangu' : 'My Pledges'} subtitle={String(year)} action={lang === 'sw' ? 'Zote →' : 'All →'} actionHref="/dashboard/pledges" />
              {loading
                ? <Loading />
                : !activePledges.length
                  ? <EmptyState text={lang === 'sw' ? `Huna ahadi za mwaka ${year}` : `No pledges for ${year}`} />
                  : activePledges.map((p, i) => <MemberPledgeRow key={p.id ?? i} p={p} lang={lang} isLast={i === activePledges.length - 1} />)
              }
            </Panel>
          )}

          <Panel>
            <PanelHead title={lang === 'sw' ? 'Matangazo' : 'Announcements'} />
            {loading
              ? <Loading />
              : !announcements.length
                ? <EmptyState text={lang === 'sw' ? 'Hakuna matangazo' : 'No announcements'} />
                : <div style={{ display: 'flex', flexDirection: 'column', gap: 10, padding: '14px 16px' }}>
                    {announcements.map(a => <AnnouncementCard key={a.id} a={a} lang={lang} t={t} />)}
                  </div>
            }
          </Panel>

          <Panel>
            <PanelHead title={lang === 'sw' ? 'Vikundi' : 'Groups'} action={lang === 'sw' ? 'Zote →' : 'All →'} actionHref="/dashboard/groups" />
            <GroupsList groups={groups} lang={lang} />
          </Panel>

          <Panel><SocialLinks lang={lang} /></Panel>
        </div>
      </div>
    </div>
  );
}

// ═══════════════════════════════════════════════════════════════════════════════
//  ELEVATED DASHBOARD
// ═══════════════════════════════════════════════════════════════════════════════
// The old ROLE_GREETINGS map held six roles, two of which ('pastor',
// 'katibu') were not role values, so most people were greeted "Welcome".
// The title is now a plain greeting — always correct, and warmer — with the
// role shown in the eyebrow, where roleLabel() covers all eleven.
function ElevatedDashboard({ user, lang, t, access, year, availableYears, onYearChange, stats, announcements, projects, resolutions, campaigns, pendingPayments, loading }) {
  const firstName = user.full_name?.split(' ')[0] ?? '';
  const now = new Date();

  /** The year as a word for headings: "2027", or "all years" / "miaka yote". */
  const yl = year === 'all'
    ? (lang === 'sw' ? 'miaka yote' : 'all years')
    : String(year);

  /** The only campaign list this component should read. */
  const yearCampaigns = campaignsInYear(campaigns, year);

  // What this person can actually see, asked once.
  const seesMembers    = access.canReadMembers && access.memberScope !== 'own';
  const seesPledges    = access.has('sadaka');
  const managesPledges = access.can('sadaka', 'write');
  const seesProjects   = access.has('miradi');
  const seesVikao      = access.has('vikao');
  const seesContracts  = access.has('mikataba');

  /**
   * Money figures come from the selected year's campaigns. The pending queue
   * does NOT: a payment awaiting confirmation is work outstanding, not a
   * year-to-date figure, and last year's unapproved payment still has to be
   * approved by somebody. Scoping it to the year would hide it from the only
   * screen that lists it, and nobody would ever decide on it.
   */
  const pledgeTotals = aggregatePledges(yearCampaigns, pendingPayments);

  /** True when the queue holds something that is not from this year. */
  const pendingOutsideYear =
    pendingPayments.length !== rowsInYear(pendingPayments, year).length;

  // Open on the first tab this person actually has, not always 'projects' —
  // an auditor landing on a tab they cannot populate sees an empty panel and
  // no hint that the other tabs exist.
  const firstTab = seesProjects ? 'projects'
                 : seesVikao    ? 'resolutions'
                 : seesPledges  ? 'pledges'
                 : 'announcements';
  const [activeTab, setActiveTab] = useState(firstTab);

  // KPI cells — admin sees member counts, finance sees pledge figures
  const kpiCells = [
    ...(seesMembers && stats ? [
      { label: lang === 'sw' ? 'Jumla ya Washrika' : 'Total Members', value: stats.totalMembers ?? '—', sub: `${stats.youth ?? 0} ${lang === 'sw' ? 'vijana' : 'youth'}`, primary: true, pct: Math.min(100, (stats.totalMembers ?? 0) / 10) },
      { label: lang === 'sw' ? 'Makundi' : 'Groups', value: stats.totalGroups ?? '—' },
    ] : []),
    ...(seesPledges ? [
      { label: lang === 'sw' ? 'Jumla Iliyoahidiwa' : 'Total Pledged',     value: fmtMoney(pledgeTotals.totalPledged),  primary: !seesMembers },
      { label: lang === 'sw' ? 'Imethibitishwa' : 'Confirmed Paid',        value: fmtMoney(pledgeTotals.confirmedPaid), sub: pledgeTotals.totalPledged ? `${Math.round((pledgeTotals.confirmedPaid / pledgeTotals.totalPledged) * 100)}% ${lang === 'sw' ? 'ya lengo' : 'of target'}` : undefined, subColor: 'var(--success)' },
      { label: lang === 'sw' ? 'Iliyobaki' : 'Balance Due',                value: fmtMoney(pledgeTotals.balanceDue),    subColor: 'var(--danger)' },
      // Labelled "all years" when it holds anything from outside this one, so
      // the cell is never read as part of the year-to-date set beside it.
      { label: lang === 'sw' ? 'Zinazosubiri Idhini' : 'Pending Approval',
        value: pledgeTotals.pendingCount,
        sub: pledgeTotals.pendingAmount
          ? `${fmtMoney(pledgeTotals.pendingAmount)}${pendingOutsideYear ? ` · ${lang === 'sw' ? 'miaka yote' : 'all years'}` : ''}`
          : undefined,
        subColor: 'var(--warning)' },
    ] : []),
    // Split from the member block: a Milki admin sees projects but no member
    // counts, and getStats only returns activeProjects to callers who may
    // read miradi — so keying this off member access showed a blank cell.
    ...(seesProjects && stats ? [
      { label: lang === 'sw' ? 'Miradi' : 'Projects', value: stats.activeProjects ?? '—' },
    ] : []),
    ...(seesVikao ? [
      { label: lang === 'sw' ? 'Maamuzi Wazi' : 'Open Resolutions', value: resolutions.length },
      // ⚠ resolutions and projects are NOT year-scoped here. They are not
      //   pledge figures and the endpoints carry no year, so scoping them
      //   would be a guess. Said plainly rather than left to be assumed.
    ] : []),
  ].filter(Boolean);

  /**
   * The section numbers, computed from the panels this person is shown.
   * Built AFTER the gates above — see numberer().
   */
  const sectionNo = numberer([
    'work',
    seesPledges && 'status',
    'glance',
    'links',
  ]);

  const tabs = [
    seesProjects && { key: 'projects',    label: lang === 'sw' ? 'Miradi' : 'Projects' },
    seesVikao    && { key: 'resolutions', label: lang === 'sw' ? 'Maamuzi' : 'Resolutions' },
    seesPledges  && { key: 'pledges',     label: lang === 'sw' ? 'Ahadi' : 'Pledges',
                      badge: managesPledges ? (pledgeTotals.pendingCount || null) : null },
    { key: 'announcements', label: lang === 'sw' ? 'Matangazo' : 'Announcements' },
  ].filter(Boolean);

  return (
    <div style={{ background: 'var(--surface-page)', minHeight: '100%' }}>
      {/* Layout-only rules. */}
      <style>{`
        .elevated-grid { display: flex; flex-direction: column; }
        @media (min-width: 1024px) {
          .elevated-grid { display: grid; grid-template-columns: minmax(0,1.6fr) 340px; gap: 0; align-items: start; }
          .elevated-grid > .flush-col + .flush-col { border-left: 1px solid var(--border-default); }
        }
        /* Edge to edge: see rule 2 at the head of this file. */
        .flush-col              { display: flex; flex-direction: column; min-width: 0; }
        .flush-col > .card      { border-radius: 0; border-left: none; border-right: none; border-top: none; }
        .flush-col > .card:last-child { border-bottom: none; }
        @media (max-width: 900px) {
          .kpi-responsive { grid-template-columns: repeat(2,1fr) !important; }
          .kpi-band       { grid-template-columns: repeat(2,1fr) !important; }
        }
        @media (max-width: 560px) {
          .kpi-band       { grid-template-columns: 1fr !important; }
        }
      `}</style>

      <PageHeader
        eyebrow={`${lang === 'sw' ? 'Dashibodi' : 'Dashboard'} · ${roleLabel(user, lang, access.label)}`}
        title={lang === 'sw' ? `Karibu, ${firstName}` : `Welcome, ${firstName}`}
        subtitle={now.toLocaleDateString('en-GB', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' }) + ' · ' + (lang === 'sw' ? `Muhtasari wa ${year === 'all' ? yl : `mwaka ${yl}`}` : `${yl} overview`)}
      >
        {/* Pledge figures are the only year-scoped content, so the control is
            only offered to people who see them — and only once the register
            has told us which years exist. */}
        {seesPledges && availableYears.length > 0 && (
          <YearSelect year={year} years={availableYears} onChange={onYearChange} lang={lang} />
        )}
      </PageHeader>

      {kpiCells.length > 0 && <KpiStrip cells={kpiCells} />}

      {/* Member breakdown sub-strip (admin only) */}
      {seesMembers && stats && (
        <div className="kpi-responsive" style={{ background: 'var(--navy-mid)', borderBottom: '1px solid var(--border-default)', display: 'grid', gridTemplateColumns: 'repeat(6,1fr)' }}>
          {[
            { label: lang === 'sw' ? 'Wanaume'  : 'Men',       value: stats.men      ?? '—' },
            { label: lang === 'sw' ? 'Wanawake' : 'Women',     value: stats.women    ?? '—' },
            { label: lang === 'sw' ? 'Vijana'   : 'Youth',     value: stats.youth    ?? '—' },
            { label: lang === 'sw' ? 'Watoto'   : 'Children',  value: stats.children ?? '—' },
            { label: lang === 'sw' ? 'Wazee'    : 'Elders',    value: stats.elders   ?? '—' },
            // getStats omits activeContracts entirely for callers without a
            // mikataba grant, so this cell would read "—" rather than hide.
            ...(seesContracts
              ? [{ label: lang === 'sw' ? 'Mikataba' : 'Contracts', value: stats.activeContracts ?? '—' }]
              : []),
          ].filter(Boolean).map((c, i, arr) => (
            // ⚠ was `i < 5`, a hardcoded count. Without a mikataba grant the
            //   row holds five cells, so the last one drew a right border too
            //   — a hairline hanging off the end of the strip.
            <div key={i} style={{ padding: '1rem 1.25rem', borderRight: i < arr.length - 1 ? '1px solid rgba(255,255,255,.08)' : 'none' }}>
              <div className="stat-label" style={{ marginBottom: 5, color: 'rgba(255,255,255,.4)' }}>{c.label}</div>
              <div className="font-display" style={{ fontSize: 22, fontWeight: 700, lineHeight: 1, color: 'var(--text-inverse)', fontVariantNumeric: 'tabular-nums' }}>{c.value}</div>
            </div>
          ))}
        </div>
      )}

      <div>

        {/* Pending payments alert — .banner is the system's inline alert.
            Full-bleed now, with no margin under it: it sits directly on the
            band below, which is what makes it read as part of this screen
            rather than as a floating notification. */}
        {managesPledges && pledgeTotals.pendingCount > 0 && (
          <div className="banner banner-warning" style={{ borderRadius: 0, borderLeft: 'none', borderRight: 'none', borderTop: 'none', alignItems: 'center', padding: '0.875rem 2.5rem' }}>
            <svg width="15" height="15" viewBox="0 0 15 15" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" style={{ flexShrink: 0 }}>
              <circle cx="7.5" cy="7.5" r="6"/><path d="M7.5 4.5v3.5"/><circle cx="7.5" cy="10.5" r="0.5" fill="currentColor" stroke="none"/>
            </svg>
            <span style={{ flex: 1 }}>
              <strong>{pledgeTotals.pendingCount} {lang === 'sw' ? 'malipo ya ahadi' : 'pledge payments'}</strong>{' '}
              {lang === 'sw' ? 'yanasubiri uthibitisho —' : 'awaiting confirmation —'} {fmtMoney(pledgeTotals.pendingAmount)} {lang === 'sw' ? 'jumla' : 'total'}
            </span>
            <button onClick={() => setActiveTab('pledges')} className="btn btn-secondary btn-sm" style={{ flexShrink: 0 }}>
              {lang === 'sw' ? 'Kagua →' : 'Review →'}
            </button>
          </div>
        )}

        <div className="elevated-grid">

          {/* ── Left: tabbed panel ── */}
          <div className="flush-col">
          <Panel>
            {/* Numbered eyebrow — the tab bar is this section's heading, so the
                number goes above it rather than into a PanelHead that is not
                there. */}
            <div style={{ padding: '1rem 1.5rem 0', display: 'flex', alignItems: 'baseline', gap: 12 }}>
              <span className="font-mono" style={{ fontSize: 10, fontWeight: 700, letterSpacing: '0.1em', color: 'var(--gold)', fontVariantNumeric: 'tabular-nums' }}>
                {sectionNo('work')}
              </span>
              <span className="stat-label">{lang === 'sw' ? 'Kazi' : 'Workspace'}</span>
            </div>

            {/* Tab bar — .tabs / .tab / .tab.active */}
            <div className="tabs" style={{ padding: '0.625rem 1.5rem 0', overflowX: 'auto' }}>
              {tabs.map(({ key, label, badge }) => (
                <button key={key} onClick={() => setActiveTab(key)}
                  className={`tab ${activeTab === key ? 'active' : ''}`.trim()}
                  style={{ position: 'relative' }}>
                  {label}
                  {badge > 0 && (
                    <span style={{
                      position: 'absolute', top: 4, right: 2, minWidth: 16, height: 16,
                      background: 'var(--warning)', color: 'var(--text-inverse)', borderRadius: 99,
                      fontSize: 9, fontWeight: 700, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '0 3px',
                    }}>
                      {badge}
                    </span>
                  )}
                </button>
              ))}
            </div>

            {/* Tab: Projects */}
            {activeTab === 'projects' && (
              loading
                ? <Loading pad={48} />
                : !projects.length
                  ? <EmptyState text={lang === 'sw' ? 'Hakuna miradi inayoendelea' : 'No active projects'} />
                  : projects.map((p, i) => {
                      const pct = p.progress ?? 0;
                      return (
                        <div key={p.id} style={{ padding: '1rem 1.25rem', borderBottom: i < projects.length - 1 ? '1px solid var(--border-subtle)' : 'none' }}>
                          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 16, marginBottom: 6 }}>
                            <span style={{ fontSize: 14, fontWeight: 600, color: 'var(--text-primary)' }}>{p.name}</span>
                            <span style={{ fontSize: 13, fontWeight: 700, color: 'var(--text-secondary)', fontVariantNumeric: 'tabular-nums', flexShrink: 0 }}>{pct}%</span>
                          </div>
                          <ProgressBar pct={pct} />
                          {p.contractor && <p style={{ fontSize: 11, color: 'var(--text-tertiary)', marginTop: 5 }}>{p.contractor}</p>}
                        </div>
                      );
                    })
            )}

            {/* Tab: Resolutions */}
            {activeTab === 'resolutions' && (
              loading
                ? <Loading pad={48} />
                : !resolutions.length
                  ? <EmptyState text={lang === 'sw' ? 'Hakuna maamuzi yanayosubiri' : 'No pending resolutions'} />
                  : resolutions.map((r, i) => {
                      const dl        = r.deadline ? new Date(r.deadline) : null;
                      const daysLeft  = dl ? Math.round((dl - now) / 86400000) : null;
                      const isOverdue = r.status === 'overdue';
                      return (
                        <div key={r.id} style={{ display: 'flex', alignItems: 'flex-start', gap: 12, padding: '0.875rem 1.25rem', borderBottom: i < resolutions.length - 1 ? '1px solid var(--border-subtle)' : 'none' }}>
                          <span className={`status-dot ${isOverdue ? 'danger' : 'pending'}`} style={{ marginTop: 5 }} />
                          <div style={{ flex: 1, minWidth: 0 }}>
                            <p style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-primary)', lineHeight: 1.4 }}>{r.title}</p>
                            <p style={{ fontSize: 11, color: 'var(--text-tertiary)', marginTop: 2 }}>
                              {new Date(r.meeting_date ?? r.created_at).toLocaleDateString()}
                              {r.responsible && <> · {r.responsible}</>}
                            </p>
                          </div>
                          {r.deadline && (
                            <Badge variant={isOverdue ? 'danger' : (daysLeft < 30 ? 'warning' : 'success')}>
                              {new Date(r.deadline).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}
                            </Badge>
                          )}
                        </div>
                      );
                    })
            )}

            {/* Tab: Pledges */}
            {activeTab === 'pledges' && (
              <div>
                {/* Active campaign progress */}
                {yearCampaigns.length > 0 && (
                  <div style={{ borderBottom: '1px solid var(--border-default)' }}>
                    <div style={{ padding: '10px 1.25rem 6px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                      <span className="stat-label">{lang === 'sw' ? `Kampeni za Ahadi · ${yl}` : `Pledge Campaigns · ${yl}`}</span>
                      <Link href="/dashboard/pledges" className="btn btn-ghost btn-sm">
                        {lang === 'sw' ? 'Zote →' : 'All →'}
                      </Link>
                    </div>
                    {yearCampaigns.filter(c => c.is_active || c.status === 'active').slice(0, 3).map((c, i) => (
                      <CampaignRow key={c.id ?? i} c={c} lang={lang} showPending />
                    ))}
                  </div>
                )}

                {/* Pending payments queue */}
                <div style={{ padding: '10px 1.25rem 6px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                  <span className="stat-label">{lang === 'sw' ? 'Malipo Yanayosubiri Idhini' : 'Payments Awaiting Confirmation'}</span>
                  {pledgeTotals.pendingCount > 0 && <Badge variant="warning">{pledgeTotals.pendingCount}</Badge>}
                </div>
                {loading
                  ? <Loading />
                  : !pendingPayments.length
                    ? <EmptyState text={lang === 'sw' ? 'Hakuna malipo yanayosubiri idhini' : 'No payments awaiting confirmation'} />
                    : pendingPayments.map((p, i) => <PendingPaymentRow key={p.id ?? i} p={p} lang={lang} isLast={i === pendingPayments.length - 1} />)
                }
              </div>
            )}

            {/* Tab: Announcements */}
            {activeTab === 'announcements' && (
              <div style={{ padding: '14px 16px', display: 'flex', flexDirection: 'column', gap: 10 }}>
                {loading
                  ? <Loading />
                  : !announcements.length
                    ? <EmptyState text={lang === 'sw' ? 'Hakuna matangazo' : 'No announcements'} />
                    : announcements.map(a => <AnnouncementCard key={a.id} a={a} lang={lang} t={t} />)
                }
              </div>
            )}
          </Panel>
          </div>

          {/* ── Right: pledge campaigns + glance + quick links ── */}
          <div className="flush-col">

            {/* Active campaigns sidebar (finance roles) */}
            {seesPledges && (
              <Panel>
                <PanelHead num={sectionNo('status')} title={lang === 'sw' ? 'Hali ya Ahadi' : 'Pledge Status'} subtitle={yl} action={lang === 'sw' ? 'Zote →' : 'All →'} actionHref="/dashboard/pledges" />
                {loading
                  ? <Loading />
                  : !yearCampaigns.length
                    ? <EmptyState text={lang === 'sw' ? `Hakuna kampeni za ${yl}` : `No campaigns for ${yl}`} />
                    : yearCampaigns.filter(c => c.is_active || c.status === 'active').map((c, i) => (
                        <CampaignRow key={c.id ?? i} c={c} lang={lang} showPending />
                      ))
                }
              </Panel>
            )}

            {/* At a glance */}
            <Panel>
              <PanelHead num={sectionNo('glance')} title={lang === 'sw' ? 'Hali ya Jumla' : 'At a Glance'} />
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr' }}>
                {[
                  { label: lang === 'sw' ? 'Matangazo' : 'Announcements', value: announcements.length },
                  { label: lang === 'sw' ? 'Miradi'    : 'Projects',      value: projects.length },
                  { label: lang === 'sw' ? 'Maamuzi'   : 'Resolutions',   value: resolutions.length },
                  { label: lang === 'sw' ? 'Kampeni'   : 'Campaigns',     value: yearCampaigns.length },
                ].map((c, i) => (
                  <div key={i} style={{
                    padding: '1rem 1.25rem',
                    borderRight:  i % 2 === 0 ? '1px solid var(--border-subtle)' : 'none',
                    borderBottom: i < 2       ? '1px solid var(--border-subtle)' : 'none',
                  }}>
                    <div className="stat-label" style={{ marginBottom: 4 }}>{c.label}</div>
                    <div className="stat-value font-display" style={{ fontSize: 24, marginTop: 0, fontVariantNumeric: 'tabular-nums' }}>{c.value}</div>
                  </div>
                ))}
              </div>
            </Panel>

            {/* Quick links — .menu-item brings its own hover */}
            <Panel>
              <PanelHead num={sectionNo('links')} title={lang === 'sw' ? 'Viungo vya Haraka' : 'Quick Links'} />
              <div style={{ padding: '0.375rem' }}>
                {[
                  // Gated for the same reason the sidebar is: an auditor
                  // following "Members" from here lands on a 403.
                  access.canReadMembers && { href: '/dashboard/members',  label: lang === 'sw' ? 'Washarika' : 'Members' },
                  seesPledges           && { href: '/dashboard/pledges',  label: lang === 'sw' ? 'Ahadi'     : 'Pledges' },
                  access.canManageOthers && { href: '/dashboard/groups',  label: lang === 'sw' ? 'Makundi'   : 'Groups' },
                  { href: '/dashboard/events',        label: lang === 'sw' ? 'Matukio'   : 'Events' },
                  { href: '/dashboard/announcements', label: lang === 'sw' ? 'Matangazo' : 'Announcements' },
                ].filter(Boolean).map(({ href, label }) => (
                  <Link key={href} href={href} className="menu-item" style={{ justifyContent: 'space-between', padding: '11px 16px', fontWeight: 500 }}>
                    {label}
                    {CHEVRON}
                  </Link>
                ))}
              </div>
            </Panel>
          </div>
        </div>
      </div>
    </div>
  );
}

// ═══════════════════════════════════════════════════════════════════════════════
//  MAIN PAGE
// ═══════════════════════════════════════════════════════════════════════════════
export default function DashboardPage() {
  const { user, lang, access } = useAuth();
  const { t }                  = useTranslation(lang);

  const [stats,           setStats]           = useState(null);
  const [announcements,   setAnnouncements]   = useState([]);
  const [videos,          setVideos]          = useState([]);
  const [groups,          setGroups]          = useState([]);
  const [upcomingEvents,  setUpcomingEvents]  = useState([]);
  const [projects,        setProjects]        = useState([]);
  const [resolutions,     setResolutions]     = useState([]);
  // Pledge state
  const [campaigns,       setCampaigns]       = useState([]);
  const [pendingPayments, setPendingPayments] = useState([]);
  const [memberPledges,   setMemberPledges]   = useState([]);
  const [loading,         setLoading]         = useState(true);

  // Which dashboard. Derived from the grant, so it is right for roles that
  // did not exist when this file was written.
  const elevated   = wantsElevatedDashboard(access);
  const memberView = !elevated;

  /**
   * ── Pledge year (BSS-KKKT-2026-040, reworked) ─────────────────────────────
   * Chosen exactly as the Pledges page chooses it, through the same helpers in
   * lib/pledgeUtils, so the two screens open on the same year and quote the
   * same totals.
   *
   *   defaultYear  captured once, so a dashboard left open across New Year or
   *                across 1 October does not silently re-label its figures
   *   yearChoice   null = not chosen; 'all'; or a year number
   *
   * ⚠ `year` is DERIVED, never set in an effect. Before any data has arrived
   *   there are no available years, and resolvePledgeYear is told to fall back
   *   to defaultYear rather than 'all' — otherwise the first paint would
   *   describe (and, for a frame, total) every year the parish has recorded.
   *
   * The years offered come from whichever rows THIS person receives: campaigns
   * for the management dashboard, their own pledges for the member dashboard.
   *
   * These hooks sit above the memberView early return on purpose.
   */
  const [defaultYear] = useState(() => defaultPledgeYear());
  const [yearChoice, setYearChoice] = useState(null);

  const availableYears = useMemo(
    () => pledgeYearsOf(memberView ? memberPledges : campaigns),
    [memberView, memberPledges, campaigns],
  );

  const year = resolvePledgeYear(yearChoice, availableYears, defaultYear, defaultYear);

  const changeYear = value =>
    setYearChoice(value === 'all' ? 'all' : Number(value));

  useEffect(() => {
    const none = Promise.resolve(null);

    // Every call is gated on the grant that the matching endpoint checks, so
    // the page stops firing requests it knows will 403. Previously:
    //   • stats was fetched under isFinance but consumed under isAdmin, so the
    //     member-count KPIs read from data that was never loaded for them;
    //   • projects and resolutions were fetched for elder and group_leader,
    //     neither of whom holds miradi or vikao — three guaranteed 403s per
    //     page load, swallowed by allSettled and rendered as "no data";
    //   • pledge calls were fetched for elder and group_leader, who hold no
    //     sadaka grant at all.
    //
    // The year is NOT a dependency of this effect: changing it filters rows
    // already in memory and costs no request.
    const load = async () => {
      const calls = [
        /* 0 */ announcementApi.getAll(),
        /* 1 */ (access.canReadMembers && access.memberScope !== 'own')
                  ? userApi.getStats()                           : none,
        /* 2 */ access.has('miradi')
                  ? api.get('/projects?limit=4')                 : none,
        /* 3 */ access.has('vikao')
                  ? api.get('/meetings/dashboard/open-resolutions') : none,
        /* 4 */ memberView ? api.get('/youtube/dashboard')       : none,
        /* 5 */ memberView ? groupApi.getAll()                   : none,
        /* 6 */ memberView ? eventApi.getAll()                   : none,
        /* 7 */ access.can('sadaka', 'write')
                  ? pledgeApi.getCampaigns()                     : none,
        /* 8 */ access.can('sadaka', 'write')
                  ? pledgeApi.getPendingPayments({ limit: 50 })  : none,
        /* 9 */ (memberView && access.has('sadaka'))
                  ? pledgeApi.getMemberPledges(user.id)          : none,
      ];

      const all = await Promise.allSettled(calls);
      const get = i => all[i]?.status === 'fulfilled' && all[i].value != null ? all[i].value : null;

      const ann  = get(0); if (ann)  setAnnouncements((ann.data?.data   || []).slice(0, memberView ? 5 : 6));
      const st   = get(1); if (st)   setStats(st.data?.data);
      const proj = get(2); if (proj) setProjects(proj.data?.projects  || []);
      const res  = get(3); if (res)  setResolutions(res.data?.data || []);
      const yt   = get(4); if (yt)   setVideos((yt.data?.data?.latestVideos ?? []).slice(0, 6));
      const grp  = get(5); if (grp)  setGroups(grp.data?.data || []);
      const evts = get(6); if (evts) setUpcomingEvents(evts.data?.data || []);

      const camp = get(7);
      if (camp) {
        const rows = camp.data?.data ?? camp.data ?? [];
        setCampaigns(Array.isArray(rows) ? rows : []);
      }

      const ppay = get(8);
      if (ppay) {
        const rows = ppay.data?.data ?? ppay.data ?? [];
        setPendingPayments(Array.isArray(rows) ? rows : []);
      }

      const mpl = get(9);
      if (mpl) {
        const rows = mpl.data?.data ?? mpl.data ?? [];
        setMemberPledges(Array.isArray(rows) ? rows : []);
      }

      setLoading(false);
    };

    load();
    // access.key changes whenever the resolved grant does — including when
    // /auth/me replaces the cached grant on a reload, which is the moment the
    // gates above become correct.
  }, [user.id, access.key, memberView]);

  if (memberView) {
    return (
      <MemberDashboard
        user={user} lang={lang} t={t} access={access} year={year}
        announcements={announcements}
        videos={videos}
        groups={groups}
        upcomingEvents={upcomingEvents}
        memberPledges={memberPledges}
        loading={loading}
      />
    );
  }

  return (
    <ElevatedDashboard
      user={user} lang={lang} t={t} access={access}
      year={year} availableYears={availableYears} onYearChange={changeYear}
      stats={stats}
      announcements={announcements}
      projects={projects}
      resolutions={resolutions}
      campaigns={campaigns}
      pendingPayments={pendingPayments}
      loading={loading}
    />
  );
}

/**
 * ─────────────────────────────────────────────────────────────────────────────
 * ⚠ WHAT IS YEAR-SCOPED HERE, AND WHAT IS NOT (BSS-KKKT-2026-040)
 *
 * The year is the PLEDGE year, chosen the way the Pledges page chooses it:
 * next year from October, else this year, falling back to a year the register
 * actually holds. The management dashboard has a select; the member dashboard
 * does not.
 *
 * SCOPED to the selected year, because the subtitle promises it:
 *   Total Pledged · Confirmed Paid · Balance Due · the campaign rows in the
 *   Pledges tab · the Pledge Status sidebar · the At-a-Glance campaign count ·
 *   a member's own pledges in My Pledges.
 *
 * NOT SCOPED, deliberately:
 *   • Payments awaiting confirmation. This is a queue of work, not a
 *     year-to-date figure. Last year's unapproved payment still has to be
 *     decided on, and this is the only screen that lists it — scoping it
 *     would hide it until someone went looking in the database. The KPI cell
 *     says "all years" whenever the queue holds anything from outside the
 *     selected year, so it is never read as part of the set beside it.
 *   • Projects and open resolutions. Not pledge figures, and neither endpoint
 *     carries a year, so scoping them would be a guess.
 *
 * ⚠ THE NARROWING IS CLIENT-SIDE. getCampaigns returns every year and this
 *   file drops what is not selected, which means the whole register still
 *   crosses the network on every dashboard load and grows with each year the
 *   parish records. getCampaigns accepts a year parameter — but passing it
 *   would also remove the years the select offers, so it only makes sense
 *   once the server can return the list of years separately.
 *
 * ⚠ A ROW WITH NO YEAR IS KEPT, NOT DROPPED — see rowsInYear. Pledge rows
 *   carry pledge_year; payment rows may not. A figure under the wrong heading
 *   is a reporting error that someone notices; a row that silently vanishes
 *   from a screen people work from is never dealt with at all.
 *
 * ⚠ A MEMBER SEES ONE YEAR, NOT ALL OF THEM. My Pledges follows the default
 *   year, so from October it shows next year's commitments and the year just
 *   ending is behind "All →". If members should be able to flip between
 *   years here, give MemberDashboard the same YearSelect.
 *
 * ⚠ total_pledged IS STILL OVERSTATED at source. getCampaigns joins payments
 *   to pledges and then sums mp.annual_amount, so a pledge counts once per
 *   payment made against it. Narrowing the year does not touch that: the
 *   figures here are the selected year's, and they are inflated by instalment
 *   count. The repair is in pledgeController.getCampaigns — see the note at
 *   the foot of app/dashboard/pledges/page.jsx, which carries the subquery
 *   that fixes it.
 * ─────────────────────────────────────────────────────────────────────────────
 */