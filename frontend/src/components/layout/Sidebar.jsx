'use client';
import { useAuth } from '../../hooks/useAuth';
import { useTranslation } from '../../lib/i18n';
import { useSidebarCounts } from '../../hooks/useSidebarCounts';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useState, useEffect, useMemo } from 'react';
import { roleLabel } from '../../lib/permissions';

/**
 * ── BSS-KKKT-2026-003 ──────────────────────────────────────────────────────
 * The role-list helpers from lib/auth (canManageMembers, canManageGroups,
 * canBroadcast, canManageContent, canManageSocialMedia) are no longer
 * imported. They test role NAMES, and after migration 003 no row holds
 * 'pastor' — so every one of them returned false for the Mchungaji and the
 * nav items they gated vanished.
 *
 * Gating now asks the grant the server resolved: access.can(module, action)
 * and access.has(module), from useAuth(). See lib/permissions.js.
 *
 * ⚠ Those five helpers are now unused HERE but may still be imported
 * elsewhere, where they are silently returning false. Grep for them and
 * delete them from lib/auth once the last call site is converted.
 */

// Role and department labels live in lib/permissions.js, next to the access
// helper, because the dashboard header needs the same strings. Two copies of
// this map is how the first version ended up with four of the eleven roles.

/* ─── Visual language (BSS-KKKT-2026-061) ─────────────────────────────────────
 * The sidebar now matches the dashboard's chrome, which went dark in 060.
 * That is the whole reason it is dark: this component and the dashboard header
 * are the same furniture, and one of them being white while the other is navy
 * reads as two apps bolted together. Working surfaces — Members, Pledges, the
 * tables people read figures off — stay light. Chrome is dark, content is not.
 *
 * Four rules carried across from the landing page:
 *
 *   1. PHOTOGRAPHS RUN AT FULL STRENGTH. The one photograph a sidebar has is
 *      the member's own, and it was a 32px circle. With a photo present the
 *      identity strip now carries it full-bleed under a scrim. With no photo it
 *      stays as initials and text — a text-only strip does not reserve space
 *      for a picture that is not coming.
 *
 *   2. EDGE TO EDGE. The active item was an inset tinted pill with a 4px
 *      radius, floating inside a 20px gutter. It is now a full-width band with
 *      a gold rail down its leading edge — the same rail the announcement
 *      cards use, so "this is the selected thing" looks the same everywhere.
 *
 *   3. ONE GROUND. rgba(91,60,112,…) appeared three times, hand-mixed from the
 *      navy's RGB. That is the palette having a second source of truth, which
 *      is what the dashboard's styling policy is about. On a dark ground these
 *      are white veils instead, which do not need to know the ground's colour.
 *
 *   4. HOVER BELONGS TO CSS. Four onMouseEnter/onMouseLeave handlers were
 *      assigning to e.currentTarget.style. Imperative style writes are how the
 *      padding warning on the landing page happened; they also lose to any
 *      rule with real specificity and leave inline junk behind on unmount.
 *      There is a scoped <style> block now.
 *
 * ⚠ NOT numbered. The landing page and the dashboard number their sections
 *   because a reader needs to know where they are in a sequence. A nav is not
 *   a sequence — the labels ARE the structure, and numbering them would add a
 *   column of digits nobody reads to the one component that must stay scannable.
 * ──────────────────────────────────────────────────────────────────────────── */

// ─── Icons ────────────────────────────────────────────────────────────────────
const ICONS = {
    home: (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <path d="M3 10.5L12 3l9 7.5"/>
      <path d="M5 9v12h5v-6h4v6h5V9"/>
    </svg>
  ),
  dashboard: (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/>
      <rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>
    </svg>
  ),
  members: (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
      <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/>
      <path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/>
    </svg>
  ),
  groups: (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
      <circle cx="12" cy="5" r="3"/><circle cx="5" cy="19" r="3"/><circle cx="19" cy="19" r="3"/>
      <path d="M12 8v4M9.5 17.5l-2-3M14.5 17.5l2-3"/>
    </svg>
  ),
  announcements: (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
      <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.73 21a2 2 0 0 1-3.46 0"/>
    </svg>
  ),
  schedule: (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
      <rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/>
      <path d="M8 14h.01M12 14h.01M16 14h.01M8 18h.01M12 18h.01"/>
    </svg>
  ),
  it: (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
      <rect x="2" y="3" width="20" height="14" rx="2"/><path d="M8 21h8M12 17v4"/>
      <path d="M9 8l2 2-2 2M13 12h3"/>
    </svg>
  ),
  upload: (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
      <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/>
      <polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/>
    </svg>
  ),
  forms: (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
      <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/>
      <polyline points="14 2 14 8 20 8"/><line x1="8" y1="13" x2="16" y2="13"/><line x1="8" y1="17" x2="12" y2="17"/>
    </svg>
  ),
  youtube: (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor">
      <path d="M23.5 6.2a3 3 0 0 0-2.1-2.1C19.5 3.6 12 3.6 12 3.6s-7.5 0-9.4.5A3 3 0 0 0 .5 6.2C0 8.1 0 12 0 12s0 3.9.5 5.8a3 3 0 0 0 2.1 2.1c1.9.5 9.4.5 9.4.5s7.5 0 9.4-.5a3 3 0 0 0 2.1-2.1c.5-1.9.5-5.8.5-5.8s0-3.9-.5-5.8zM9.6 15.6V8.4l6.3 3.6-6.3 3.6z"/>
    </svg>
  ),
  pending: (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
      <circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 3"/>
    </svg>
  ),
  verified: (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <rect x="6" y="2" width="12" height="20" rx="2.5"/><path d="M11 18h2"/>
      <path d="M9.5 9.5l1.8 1.8L15 7.5"/>
    </svg>
  ),
  pledges: (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <path d="M18 11V6a2 2 0 0 0-4 0v5M14 10V4a2 2 0 0 0-4 0v6M10 10.5V6a2 2 0 0 0-4 0v8l-1.5-1.5a1.5 1.5 0 0 0-2 2.2l3.5 3.8A6 6 0 0 0 8 21h8a6 6 0 0 0 6-6v-4a2 2 0 0 0-4 0"/>
    </svg>
  ),
  meetings: (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/>
      <circle cx="9" cy="7" r="4"/>
      <path d="M23 11v6M20 14h6"/>
    </svg>
  ),
  resolutions: (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <path d="M9 11l3 3L22 4"/>
      <path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"/>
    </svg>
  ),
  projects: (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <path d="M2 7h20M2 12h20M2 17h20"/>
      <rect x="2" y="3" width="20" height="18" rx="2"/>
      <path d="M6 7v14M12 7v14"/>
    </svg>
  ),
  logout: (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
      <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/>
      <polyline points="16 17 21 12 16 7"/><line x1="21" y1="12" x2="9" y2="12"/>
    </svg>
  ),
  chevron: (
    <svg width="10" height="10" viewBox="0 0 10 10" fill="none">
      <path d="M2.5 3.5L5 6L7.5 3.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>
    </svg>
  ),
};

// ─── Count badge ──────────────────────────────────────────────────────────────
// Renders nothing at zero — a badge reading "0" is worse than no badge.
// `urgent` is for counts that mean someone is waiting (approvals to action,
// payments to confirm, resolutions past their deadline).
function Badge({ count, urgent = false, title }) {
  if (!count || count < 1) return null;

  const label = count > 99 ? '99+' : String(count);

  return (
    <span
      title={title}
      aria-label={title ? `${label} ${title}` : undefined}
      style={{
        marginLeft: 'auto',
        flexShrink: 0,
        minWidth: '18px',
        height: '18px',
        padding: '0 5px',
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        borderRadius: '9px',
        fontSize: '0.625rem',
        fontWeight: 700,
        lineHeight: 1,
        fontVariantNumeric: 'tabular-nums',
        letterSpacing: '0.01em',
        // ⚠ was '#fff' (a hex literal, which the styling policy forbids) over
        //   rgba(91,60,112,.12) — the navy's RGB typed out by hand. On a dark
        //   ground the quiet badge is a white veil, which needs to know
        //   nothing about what is behind it.
        background: urgent ? 'var(--danger)' : 'rgba(255,255,255,.10)',
        color:      urgent ? 'var(--text-inverse)' : 'rgba(255,255,255,.72)',
      }}
    >
      {label}
    </span>
  );
}

// ─── Nav item ─────────────────────────────────────────────────────────────────
function NavItem({ active, icon, label, badge, urgent, badgeTitle }) {
  return (
    <span
      className={`nav-item sb-item ${active ? 'active' : ''}`}
      style={{
        // The rail replaces the tinted pill. A 2px gold edge reads as "you are
        // here" at a glance and does not need a background to do it, so the
        // item can run the full width of the rail instead of sitting inside a
        // gutter. Inactive items reserve the same 2px so nothing shifts.
        borderLeft: `2px solid ${active ? 'var(--gold)' : 'transparent'}`,
        color: active ? 'var(--text-inverse)' : 'rgba(255,255,255,.62)',
        background: active ? 'rgba(255,255,255,.07)' : undefined,
        borderRadius: 0,
      }}
    >
      <span className="nav-item-icon" style={{ opacity: active ? 1 : 0.5, color: active ? 'var(--gold)' : undefined }}>
        {icon}
      </span>
      <span className="font-sans text-sm">{label}</span>
      <Badge count={badge} urgent={urgent} title={badgeTitle} />
    </span>
  );
}

/**
 * Hover, focus and the dark overrides for the globals.css classes this file
 * reuses.
 *
 * ⚠ These were four onMouseEnter/onMouseLeave pairs writing to
 *   e.currentTarget.style. Three problems with that, and the parish hit the
 *   first one on the landing page already:
 *     • an imperative style write during a render is the padding warning;
 *     • it loses to any stylesheet rule with real specificity, silently;
 *     • onMouseLeave setting background to '' or 'none' leaves the element
 *       carrying an inline style forever, so the CSS can never take it back.
 *
 *   .nav-item and .avatar are styled in globals.css for a LIGHT ground, so the
 *   dark overrides here are deliberately specific enough to win.
 */
const SIDEBAR_CSS = `
  /* ⚠ aside.sb-shell, not .sb-shell. globals.css styles .sidebar-dashboard on
     the same element, and two single-class selectors have equal specificity —
     which of them wins would then depend on stylesheet order, i.e. on the
     inline <style> below happening to come after the global sheet. Adding the
     element name makes this win outright rather than by luck. */
  aside.sb-shell { background: var(--navy-dark); }
  .sb-shell .sb-item {
    border-radius: 0;
    transition: background 150ms ease, color 150ms ease;
  }
  .sb-shell .sb-item:hover    { background: rgba(255,255,255,.07); color: var(--text-inverse); }
  .sb-shell a:focus-visible .sb-item,
  .sb-shell .sb-section-btn:focus-visible { outline: 2px solid var(--gold); outline-offset: -2px; }

  .sb-shell .sb-section-btn { transition: background 150ms ease; }
  .sb-shell .sb-section-btn:hover { background: rgba(255,255,255,.05); }

  .sb-shell .sb-strip:hover .sb-strip-name { color: var(--gold-light, var(--gold)); }

  .sb-shell .sb-out:hover { background: var(--danger-bg); color: var(--danger) !important; }
  .sb-shell .sb-out:hover .nav-item-icon { opacity: 1; }
`;

// ─── Accordion section ────────────────────────────────────────────────────────
function AccordionSection({ label, items, isOpen, onToggle, lang, pathname, onMobileClose }) {
  const hasActive = items.some(item => pathname === item.href);

  // A badge inside a collapsed section is invisible, so roll the section's
  // counts up onto its header and show them while it's closed.
  const rollup       = items.reduce((sum, i) => sum + (i.badge || 0), 0);
  const rollupUrgent = items.some(i => i.urgent && (i.badge || 0) > 0);

  return (
    <div style={{ marginBottom: '1px' }}>
      {/* Section header / toggle */}
      <button
        onClick={onToggle}
        className="sb-section-btn"
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '8px',
          width: '100%',
          // Edge to edge: the 20px gutter became 2px of rail + 18px, so the
          // header's text sits on the same vertical as the items beneath it.
          paddingTop: '7px',
          paddingBottom: '7px',
          paddingLeft: '20px',
          paddingRight: '16px',
          background: 'none',
          border: 'none',
          cursor: 'pointer',
          borderRadius: 0,
        }}
        aria-expanded={isOpen}
      >
        <span
          className="font-sans"
          style={{
            fontSize: '0.6375rem',
            fontWeight: 700,
            letterSpacing: '0.1em',
            textTransform: 'uppercase',
            // Gold when the section holds the current page — the same signal
            // the item's rail gives, one level up.
            color: hasActive ? 'var(--gold)' : 'rgba(255,255,255,.38)',
            transition: 'color 150ms',
          }}
        >
          {label}
        </span>

        <span style={{ display: 'flex', alignItems: 'center', gap: '6px', marginLeft: 'auto' }}>
          {!isOpen && <Badge count={rollup} urgent={rollupUrgent} />}
          <span
            style={{
              color: 'rgba(255,255,255,.45)',
              display: 'flex',
              alignItems: 'center',
              transform: isOpen ? 'rotate(0deg)' : 'rotate(-90deg)',
              transition: 'transform 200ms ease',
            }}
          >
            {ICONS.chevron}
          </span>
        </span>
      </button>

      {/* Collapsible items */}
      <div
        style={{
          display: 'grid',
          gridTemplateRows: isOpen ? '1fr' : '0fr',
          transition: 'grid-template-rows 200ms ease',
        }}
      >
        <div style={{ overflow: 'hidden' }}>
          <div style={{ paddingBottom: isOpen ? '4px' : '0' }}>
            {items.map(item => {
              const active = pathname === item.href;
              // ⚠ was `const label`, shadowing this component's own `label`
              //   prop — the section heading and an item inside it sharing one
              //   name in one scope. Renamed, not merely moved.
              const itemLabel = lang === 'sw' ? item.labelSw : item.labelEn;
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  onClick={onMobileClose}
                  className="block no-underline"
                >
                  <NavItem
                    active={active}
                    icon={item.icon}
                    label={itemLabel}
                    badge={item.badge}
                    urgent={item.urgent}
                    badgeTitle={lang === 'sw' ? item.badgeTitleSw : item.badgeTitleEn}
                  />
                </Link>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}

// ─── Sidebar ──────────────────────────────────────────────────────────────────
export default function Sidebar({ mobileOpen, onMobileClose }) {
  const { user, logout, lang, switchLang, access } = useAuth();
  const { t } = useTranslation(lang);
  const pathname = usePathname();

  // ⚠ EVERY hook must sit above the `!user` return.
  //
  // useSidebarCounts was correctly placed, but useState and useEffect were
  // added BELOW it further down the file. React counts hooks per render, so a
  // render that returns early registers fewer than one that does not, and the
  // next render throws "Rendered more hooks than during the previous render."
  // It has not fired yet only because DashboardLayout refuses to mount this
  // component until `user` is set — i.e. the guard that makes the bug latent
  // is in a different file, and one refactor there turns it into a crash.
  // grantKey refetches the badges when the resolved grant changes — useAuth
  // restores a cached grant first and replaces it once /auth/me answers, and
  // the counts endpoint returns different keys for different grants.
  const { counts } = useSidebarCounts({
    enabled:  !!user,
    pollMs:   60000,
    grantKey: access.key,
  });

  // ── Nav gating ────────────────────────────────────────────────────────────
  // Rebuilt when the grant or the counts change. Was: role-name lists, three
  // of them inline. canManageProjects was `role === 'pastor'`, so after
  // migration 003 the Projects item disappeared for everyone including the
  // Mchungaji, and canManagePledges listed exactly the two roles the parish
  // spec excludes from sadaka.
  const navSections = useMemo(() => [
    {
      key: 'overview',
      labelEn: 'Overview', labelSw: 'Jumla',
      items: [
        { href: '/dashboard',         labelEn: 'Dashboard', labelSw: 'Dashibodi', icon: ICONS.dashboard },
        { href: '/dashboard/youtube', labelEn: 'YouTube',   labelSw: 'YouTube',   icon: ICONS.youtube  },
      ],
    },
    {
      key: 'people',
      labelEn: 'Parish Members', labelSw: 'Washarika',
      items: [
        access.canReadMembers && { href: '/dashboard/members',         labelEn: 'Members',          labelSw: 'Washarika',   icon: ICONS.members },
        access.can('usajili', 'write') && {
          href:    '/dashboard/pending-members',
          labelEn: 'Pending Approval',
          labelSw: 'Wanaosubiri',
          icon:    ICONS.pending,
          badge:   counts.pendingMembers,
          urgent:  true,
          badgeTitleEn: 'awaiting approval',
          badgeTitleSw: 'wanaosubiri kuidhinishwa',
        },
        access.isSuperAdmin && {
  href:    '/dashboard/leaders',
  labelEn: 'Leaders',
  labelSw: 'Viongozi',
  icon:    ICONS.verified,
},
        access.canManageOthers && { href: '/dashboard/groups',          labelEn: 'Groups',           labelSw: 'Vikundi',     icon: ICONS.groups  },

        // ── Phone-verification register (BSS-KKKT-2026-017) ────────────────
        //
        // Gated on UTHIBITISHO, which exactly three keys hold: admin:fedha,
        // admin:katibu and super_admin. Not canReadMembers — most roles have
        // that, and this is not for most roles.
        //
        // 'read' is the only level anyone holds, and the screen has no
        // action on it. Do not add one: re-sending a code resets the
        // member's password. See verificationController.js.
        access.can('uthibitisho', 'read') && {
          href:    '/dashboard/uthibitisho',
          labelEn: 'Phone Verification',
          labelSw: 'Uthibitisho wa Simu',
          icon:    ICONS.verified,
        },
      ].filter(Boolean),
    },
    {
      key: 'communication',
      labelEn: 'Communication', labelSw: 'Mawasiliano',
      items: [
        {
          href:    '/dashboard/announcements',
          labelEn: 'Announcements',
          labelSw: 'Matangazo',
          icon:    ICONS.announcements,
          badge:   counts.newAnnouncements,
          badgeTitleEn: 'posted in the last 7 days',
          badgeTitleSw: 'yaliyowekwa siku 7 zilizopita',
        },
        {
          href:    '/dashboard/events',
          labelEn: 'Schedule',
          labelSw: 'Ratiba',
          icon:    ICONS.schedule,
          badge:   counts.upcomingEvents,
          badgeTitleEn: 'upcoming',
          badgeTitleSw: 'zinazokuja',
        },
      ],
    },
    {
      key: 'church',
      labelEn: 'Parish', labelSw: 'Usharika',
      items: [
        // Ungated until now, so roles with no vikao grant (mweka_hazina,
        // mhasibu, auditor, the pastoral staff) saw this item and landed on
        // a page where all four of its fetches 403.
        access.has('vikao') && {
          href:    '/dashboard/meetings',
          labelEn: 'Meetings',
          labelSw: 'Vikao',
          icon:    ICONS.meetings,
          badge:   counts.upcomingMeetings,
          badgeTitleEn: 'scheduled',
          badgeTitleSw: 'vilivyopangwa',
        },
        access.can('vikao', 'write') && {
          href:    '/dashboard/meetings/resolutions',
          labelEn: 'Open Resolutions',
          labelSw: 'Maazimio',
          icon:    ICONS.resolutions,
          badge:   counts.openResolutions,
          // Red only when something has actually blown its deadline.
          urgent:  (counts.overdueResolutions || 0) > 0,
          badgeTitleEn: 'still open',
          badgeTitleSw: 'ambayo hayajakamilika',
        },
        access.has('miradi') && {
          href:    '/dashboard/projects',
          labelEn: 'Projects and Assets',
          labelSw: 'Miradi na Mali',
          icon:    ICONS.projects,
        },
      ].filter(Boolean),
    },
    {
      key: 'finance',
      labelEn: 'Finance', labelSw: 'Fedha',
      items: [
        access.can('sadaka', 'write') && {
          href:    '/dashboard/pledges',
          labelEn: 'Pledges',
          labelSw: 'Ahadi Washarika',
          icon:    ICONS.pledges,
          badge:   counts.pendingPledgePayments,
          urgent:  true,
          badgeTitleEn: 'payments to confirm',
          badgeTitleSw: 'malipo yanayosubiri kuthibitishwa',
        },
        // ── Own pledges — no grant at all (BSS-KKKT-2026-052) ──────────────
        //
        // ⚠ This is the ONE item in this section that is not about the parish's
        //   money. It is the person's own ahadi, so everybody gets it.
        //
        //   It was access.has('sadaka'), which hid it from eight of the
        //   thirteen keys: Katibu, Katibu Msaidizi, Milki, Tehama, the
        //   auditor, the Mzee wa Kanisa, the Kiongozi wa Jumuiya and the
        //   parish worker. Each of them is also a parishioner with an ahadi to
        //   state, and the nav simply did not offer them the page.
        //
        //   Widening sadaka was not the answer — that is the offerings module,
        //   and it would have handed an elder everyone else's giving. The two
        //   /my-commitments routes now take any authenticated caller instead,
        //   which they can afford to because neither accepts a member_id.
        //
        //   Consequence worth knowing: every role now sees a Finance section,
        //   and for most of them it holds this item alone.
        {
          href:    '/dashboard/my-pledges',
          labelEn: 'My Pledges',
          labelSw: 'Ahadi Zangu',
          icon:    ICONS.pledges,
        },

        // ── Pledge clearances (BSS-KKKT-2026-004) ──────────────────────────
        //
        // Gated on UWAKILI, not SADAKA. That distinction is the whole feature:
        // an elder holds uwakili:write and NO sadaka grant at all, so this is
        // the only item in the Finance section they ever see — "Elder = Not
        // Sadaka" stays true while they can still record a collection.
        //
        // Do not "tidy" these onto access.has('sadaka'); that would hand
        // elders the whole offerings module and hide the queue from Fedha.
        access.can('uwakili', 'write') && {
          href:    '/dashboard/pledges/clearances',
          labelEn: 'Record Clearances',
          labelSw: 'Ingiza Malipo ya Ahadi',
          icon:    ICONS.pledges,
        },

        // Authorisation queue — admin:fedha alone (and super_admin by ALL
        // ACCESS). The Treasurer and the Accountant hold sadaka:full and will
        // not see this, which is what the parish asked for.
        // Importing a year of pledges from the parish spreadsheet. Gated on
        // sadaka:write — Fedha, Treasurer, Accountant and the Mchungaji can
        // prepare one. Authorising it is uwakili:delete, enforced on the
        // page and the route, not here.
        access.can('sadaka', 'write') && {
          href:    '/dashboard/pledges/import',
          labelEn: 'Import Pledges',
          labelSw: 'Ingiza Ahadi',
          icon:    ICONS.pledges,
        },

        access.can('uwakili', 'delete') && {
          href:    '/dashboard/pledges/clearances/approve',
          labelEn: 'Authorise Clearances',
          labelSw: 'Idhini ya Malipo',
          icon:    ICONS.pledges,
          badge:   counts.pendingClearances,
          urgent:  true,
          badgeTitleEn: 'clearances awaiting authorisation',
          badgeTitleSw: 'malipo yanayosubiri idhini',
        },
      ].filter(Boolean),
    },
    {
      key: 'it',
      labelEn: 'IT Desk', labelSw: 'Dawati la IT',
      items: [
        access.can('tehama', 'read')  && { href: '/dashboard/it',             labelEn: 'IT Dashboard',   labelSw: 'Dashibodi ya IT',    icon: ICONS.it     },
        access.can('tehama', 'write') && { href: '/dashboard/content-editor', labelEn: 'Content Editor', labelSw: 'Hariri Maudhui',     icon: ICONS.it     },
        access.can('tehama', 'write') && { href: '/dashboard/youtube/trim',   labelEn: 'Trim Video',     labelSw: 'Kata Video YouTube', icon: ICONS.upload },
      ].filter(Boolean),
    },
    {
      key: 'resources',
      labelEn: 'Resources', labelSw: 'Rasilimali',
      items: [
        { href: '/dashboard/forms', labelEn: 'Forms', labelSw: 'Fomu', icon: ICONS.forms },
      ],
    },
  ].filter(s => s.items.length > 0),
  [access, counts]);

  // Determine which section contains the active route (auto-open it)
  const activeSection = navSections.find(s => s.items.some(i => i.href === pathname));

  // Holds only EXPLICIT toggles. "Open because it contains the active route"
  // is derived at render time by sectionOpen() below, so this state no longer
  // has to be seeded from navSections — which is what forced the useState
  // initializer to sit below the early return in the first place.
  const [openSections, setOpenSections] = useState({});

  // Navigating should reveal the section owning the new route even if the user
  // had collapsed it, so drop that section's override and let the derived
  // default take over.
  useEffect(() => {
    setOpenSections(prev => {
      const next = { ...prev };
      let changed = false;
      for (const s of navSections) {
        if (s.items.some(i => i.href === pathname) && next[s.key] !== undefined) {
          delete next[s.key];
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pathname]);

  const sectionOpen = (section) => {
    if (openSections[section.key] !== undefined) return openSections[section.key];
    if (section.items.some(i => i.href === pathname)) return true;
    // Nothing matched (e.g. /dashboard exactly) — fall back to 'overview'.
    return !activeSection && section.key === 'overview';
  };

  const toggleSection = (key) => {
    setOpenSections(prev => ({
      ...prev,
      [key]: !sectionOpen(navSections.find(s => s.key === key) ?? { key, items: [] }),
    }));
  };

  // Every hook is above this line.
  if (!user) return null;

  // A photograph changes the shape of the identity strip, so it is asked once.
  const hasPhoto = !!user.profile_photo_url;

  const initials = user.full_name
    ?.split(' ')
    .map(n => n[0])
    .slice(0, 2)
    .join('')
    .toUpperCase() ?? '?';

  return (
    <>
      {mobileOpen && (
        <div
          className="fixed inset-0 md:hidden animate-fade-in"
          style={{ zIndex: 38, background: 'rgba(36,19,48,0.55)', backdropFilter: 'blur(4px)' }}
          onClick={onMobileClose}
        />
      )}

      <aside
        className={[
          'sidebar-dashboard',
          'sb-shell',
          'transition-transform duration-200 ease-out',
          mobileOpen ? 'translate-x-0' : '-translate-x-full',
          'md:translate-x-0',
        ].join(' ')}
      >
        <style>{SIDEBAR_CSS}</style>

        {/* ── Wordmark ──────────────────────────────────────────── */}
        <div style={{ borderBottom: '1px solid rgba(255,255,255,.08)', flexShrink: 0 }}>
          <div
            className="flex items-center justify-between px-5"
            style={{ height: 'calc(var(--topbar-h) - 3px)' }}
          >
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-7 h-7 rounded-full overflow-hidden flex-shrink-0">
                <img src="/luther.webp" alt="" width={28} height={28} className="object-contain block" />
              </div>
              <div>
                <p
                  className="font-display font-bold leading-tight"
                  style={{ fontSize: '0.8125rem', color: 'var(--text-inverse)', letterSpacing: '-0.02em' }}
                >
                  KKKT DMP
                </p>
                <span
                  className="block font-sans font-semibold leading-none"
                  style={{ fontSize: '0.5625rem', letterSpacing: '0.14em', textTransform: 'uppercase', color: 'var(--gold)' }}
                >
                  Yombo
                </span>
              </div>
            </div>

            <button
              onClick={onMobileClose}
              className="md:hidden btn btn-ghost btn-icon btn-sm"
              aria-label="Close menu"
            >
              <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
                <path d="M1 1l10 10M11 1L1 11" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" />
              </svg>
            </button>
          </div>
        </div>

        {/* ── Identity strip ─────────────────────────────────────────
            With a photograph: full-bleed, full strength, name over a scrim —
            rule 1. Without one: initials and text, compact, reserving no space
            for a picture that is not coming. Same split as the announcement
            cards on the dashboard. */}
        <Link
          href="/dashboard/profile"
          onClick={onMobileClose}
          className="flex-shrink-0 block no-underline group sb-strip"
          style={{
            borderBottom: '1px solid rgba(255,255,255,.08)',
            position: 'relative',
            overflow: 'hidden',
            minHeight: hasPhoto ? 118 : undefined,
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'flex-end',
          }}
        >
          {hasPhoto && (
            <div style={{
              position: 'absolute', inset: 0,
              backgroundImage: `url(${user.profile_photo_url})`,
              backgroundSize: 'cover', backgroundPosition: 'center 28%',
            }} />
          )}
          {hasPhoto && (
            <div style={{
              position: 'absolute', inset: 0, pointerEvents: 'none',
              background: `linear-gradient(to top,
                rgba(36,19,48,.96) 0%,
                rgba(36,19,48,.74) 42%,
                rgba(36,19,48,.30) 100%)`,
            }} />
          )}

          <div className={`flex items-center gap-3 px-5 ${hasPhoto ? 'pb-3 pt-6' : 'py-3.5'}`} style={{ position: 'relative' }}>
            {!hasPhoto && (
              <div className="avatar avatar-md avatar-gold flex-shrink-0" aria-hidden="true">
                <span className="text-xs font-bold">{initials}</span>
              </div>
            )}

            <div className="min-w-0 flex-1">
              <p
                className="font-sans font-semibold truncate leading-snug sb-strip-name"
                style={{ fontSize: '0.875rem', color: 'var(--text-inverse)', transition: 'color 150ms ease' }}
              >
                {user.full_name}
              </p>
              <p
                className="font-sans font-medium truncate"
                style={{ fontSize: '0.6875rem', color: 'var(--gold)', marginTop: '1px' }}
              >
                {roleLabel(user, lang, access.label)}
              </p>
            </div>

            <svg width="12" height="12" viewBox="0 0 12 12" fill="none"
              className="flex-shrink-0 opacity-40 group-hover:opacity-80 transition-opacity duration-150">
              <path d="M4.5 2.5l4 3.5-4 3.5" stroke="var(--gold)" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </div>
        </Link>

        {/* ── Navigation (accordion) ────────────────────────────── */}
        <nav className="flex-1 overflow-y-auto py-3 scrollbar-thin scrollbar-thumb-rounded scrollbar-thumb-border scrollbar-track-transparent">
            {/* Public landing page: outside the accordion, so it never collapses */}
          <Link
            href="/"
            onClick={onMobileClose}
            className="block no-underline"
            style={{
              borderBottom: '1px solid rgba(255,255,255,.08)',
              paddingBottom: '8px',
              marginBottom: '8px',
            }}
          >
            <NavItem
              active={false}
              icon={ICONS.home}
              label={lang === 'sw' ? 'Home' : 'Home'}
            />
          </Link>
          
          
          {navSections.map((section) => {
            const sectionLabel = lang === 'sw' ? section.labelSw : section.labelEn;
            return (
              <AccordionSection
                key={section.key}
                label={sectionLabel}
                items={section.items}
                isOpen={sectionOpen(section)}
                onToggle={() => toggleSection(section.key)}
                lang={lang}
                pathname={pathname}
                onMobileClose={onMobileClose}
              />
            );
          })}
        </nav>

        {/* ── Bottom bar ────────────────────────────────────────── */}
        <div
          className="flex-shrink-0 px-4 py-4 flex flex-col gap-2"
          style={{ borderTop: '1px solid rgba(255,255,255,.08)' }}
        >
          {/* Language toggle */}
          <div
            className="flex gap-0.5 rounded p-0.5"
            style={{ background: 'rgba(255,255,255,.06)', border: '1px solid rgba(255,255,255,.1)' }}
          >
            {['en', 'sw'].map(l => (
              <button
                key={l}
                onClick={() => switchLang(l)}
                className="flex-1 py-1.5 text-center rounded transition-all duration-150 border-none cursor-pointer"
                style={lang === l
                  ? { background: 'var(--gold)', color: 'var(--navy-dark)', fontSize: '0.6875rem', fontWeight: 700, letterSpacing: '0.06em' }
                  : { background: 'transparent', color: 'rgba(255,255,255,.55)', fontSize: '0.6875rem', fontWeight: 600, letterSpacing: '0.06em' }
                }
              >
                {l === 'en' ? 'EN' : 'SW'}
              </button>
            ))}
          </div>

          {/* Sign out */}
          {/* ⚠ The two handlers here set colour AND background on the element
              itself, and onMouseLeave put background back to '' — so after one
              hover the button carried an inline background forever and no
              stylesheet could reach it again. Now .sb-out in SIDEBAR_CSS. */}
          <button
            onClick={logout}
            className="nav-item sb-out"
            style={{ color: 'rgba(255,255,255,.5)', borderRadius: 0 }}
          >
            <span className="nav-item-icon" style={{ opacity: 0.5 }}>{ICONS.logout}</span>
            <span className="font-sans text-sm">{t('logout')}</span>
          </button>
        </div>
      </aside>
    </>
  );
}