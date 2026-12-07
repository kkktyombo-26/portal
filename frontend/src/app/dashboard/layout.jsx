'use client';
/**
 * app/dashboard/layout.jsx
 * ────────────────────────
 * Ref: BSS-KKKT-2026-003
 *
 * Two problems fixed here, both about the same route:
 *
 * 1. router.replace('/auth/login') — that route does not exist. It is the
 *    third copy of this mistake: lib/api.js redirects to /get-account and
 *    carries a comment warning about exactly this, DashboardShell redirects
 *    to /pata-akaunti, and useAuth.logout() pointed at /auth/login until 003.
 *    An unauthenticated visit to /dashboard landed on a 404 with no way back.
 *
 * 2. There were TWO auth guards with DIFFERENT targets. This layout checked
 *    `!user` and redirected to /auth/login; DashboardShell checks the same
 *    condition and redirects to /pata-akaunti. Whichever effect ran first won,
 *    so the destination depended on render order.
 *
 * The redirect now lives in ONE place — DashboardShell, which already owns
 * the loading spinner and the auth guard. This layout only waits for the auth
 * state to resolve, so no protected child mounts while `loading` is true.
 * That is what keeps ProfilePage from firing userApi.getOne() into a token
 * clearAuth() is about to wipe.
 */

import { useAuth } from '../../hooks/useAuth';
import DashboardShell from '../../components/layout/DashboardShell';

export default function DashboardLayout({ children }) {
  const { user, loading } = useAuth();

  // Hold the gate until useAuth has settled. DashboardShell performs the
  // redirect itself once it sees loading=false with no user, so there is no
  // second router.replace() racing it from here.
  if (loading || !user) {
    return (
      <div className="min-h-screen bg-surface flex items-center justify-center">
        <span
          className="w-6 h-6 border-2 border-border border-t-ink-muted rounded-full animate-spin"
          role="status"
          aria-label="Inapakia…"
        />
      </div>
    );
  }

  return <DashboardShell>{children}</DashboardShell>;
}