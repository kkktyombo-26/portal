'use client';
/**
 * components/dashboard/DashboardShell.jsx
 * ─────────────────────────────────────────
 * Wraps every dashboard page with:
 *   • Left sidebar (fixed on desktop, overlay on mobile)
 *   • Mobile top bar with hamburger
 *   • Auth guard — redirects to /pata-akaunti if not logged in
 *
 * The right info panel is currently disabled. Nothing in this file
 * reserves space for it: the centre column runs to the right edge on
 * every breakpoint, and page content is centred by .page-body's
 * max-width instead of being balanced by a second fixed column.
 * To bring the panel back: restore the RightPanel import + render,
 * the rightPanelOpen state, the topbar toggle button, and re-add
 * `xl:mr-[260px]` to the centre column (plus the .fab-profile-save
 * xl offset in globals.css).
 *
 * Auth guard behaviour:
 *   loading=true  → show full-screen spinner (avoids flash of redirect)
 *   loading=false, no user → router.replace('/pata-akaunti');
 *   loading=false, user present → render layout normally
 */

import { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import Sidebar from './Sidebar';
// import RightPanel from './RightPanel';   // disabled — see note above
import { useAuth } from '../../hooks/useAuth';

// ── Full-screen loading spinner shown while auth state resolves ─────────────
function FullScreenSpinner() {
  return (
    <div
      style={{
        minHeight: '100vh',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        background: 'var(--surface-page)',
      }}
      aria-label="Inapakia…"
    >
      <svg
        className="animate-spin"
        style={{ width: 32, height: 32, color: 'var(--text-tertiary)' }}
        fill="none"
        viewBox="0 0 24 24"
        aria-hidden="true"
      >
        <circle cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="3" strokeOpacity="0.25" />
        <path fill="currentColor" d="M4 12a8 8 0 018-8v4a4 4 0 00-4 4H4z" />
      </svg>
    </div>
  );
}

export default function DashboardShell({ children }) {
  const [sidebarOpen, setSidebarOpen] = useState(false);

  const { user, loading } = useAuth();
  const router = useRouter();

  // Redirect unauthenticated visitors back to the login page.
  // router.replace() removes the protected route from browser history
  // so the back button does not loop back to a page they can't see.
  useEffect(() => {
    if (!loading && !user) {
      router.replace('/pata-akaunti');
    }
  }, [loading, user, router]);

  // While auth state is being resolved from localStorage, show a spinner
  // rather than a blank flash or a premature redirect.
  if (loading || !user) return <FullScreenSpinner />;

  return (
    <div className="min-h-screen bg-neutral-50 flex">

      {/* ── Left sidebar — fixed on desktop, overlay on mobile ── */}
      <Sidebar
        mobileOpen={sidebarOpen}
        onMobileClose={() => setSidebarOpen(false)}
      />

      {/* ── Centre column ──
          On desktop (md+) the sidebar is fixed at 280px, so we push
          the centre column right with margin-left. Nothing is fixed
          on the right any more, so the column runs to the viewport
          edge at every width — no reserved gutter.
          On mobile the sidebar is a full-screen overlay and the
          column fills the full width with no margin.
      */}
      <div
        className={[
          'flex flex-col min-h-screen w-full',
          'md:ml-[280px]',    // desktop: clear the fixed sidebar 
          'overflow-y-auto',
        ].join(' ')}
      >
        {/* Mobile top bar — hidden on desktop */}
        <header
          className="md:hidden bg-white border-b border-neutral-100 flex items-center px-4 gap-3 sticky top-0 z-20 flex-shrink-0"
          style={{ height: 'var(--topbar-h, 64px)' }}
        >
          {/* Hamburger */}
          <button
            onClick={() => setSidebarOpen(true)}
            className="w-9 h-9 flex items-center justify-center rounded hover:bg-neutral-100 transition-colors -ml-2"
            aria-label="Fungua menyu"
          >
            <svg width="18" height="13" viewBox="0 0 18 13" fill="none">
              <rect width="18" height="1.5" rx="0.75" fill="currentColor" />
              <rect y="5.75" width="12" height="1.5" rx="0.75" fill="currentColor" />
              <rect y="11.5" width="18" height="1.5" rx="0.75" fill="currentColor" />
            </svg>
          </button>

          {/* Brand */}
          <span className="font-display font-bold text-navy-900 flex-1 text-base truncate">
            KKKT DMP Yombo
          </span>
        </header>

        {/* Page content */}
        <main className="flex-1">
          {children}
        </main>
      </div>
    </div>
  );
}