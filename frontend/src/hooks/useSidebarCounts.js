'use client';

import { useState, useEffect, useRef, useCallback } from 'react';
import { usePathname } from 'next/navigation';
import { dashboardApi } from '../lib/api';

/**
 * useSidebarCounts
 * ────────────────
 * Fetches the badge numbers for the sidebar from GET /api/dashboard/counts.
 *
 * Refetches when:
 *   • the hook mounts
 *   • the route changes — so a badge drops as soon as you clear the queue
 *   • `grantKey` changes — the response shape depends on the caller's grant
 *   • the poll interval elapses
 *   • the tab becomes visible again after being hidden
 *
 * Polling pauses while the tab is hidden. A sidebar left open in a background
 * tab shouldn't keep spending a user's mobile data, and most of this app's
 * users are on phones.
 *
 * Errors are swallowed on purpose: a failed poll means the badges keep their
 * last known values rather than the whole sidebar erroring out. A genuine 401
 * is still handled by the axios interceptor in lib/api.js, which clears the
 * session and redirects.
 *
 * ── On the shape of `counts` (BSS-KKKT-2026-003) ──────────────────────────
 * The server returns only the keys the caller's grant entitles them to, so a
 * member never receives pendingMembers at all. A MISSING KEY MEANS "NO BADGE"
 * — never default it to 0. `counts` starts as {} for the same reason: every
 * key reads undefined, and <Badge count={undefined}/> renders nothing, which
 * is the correct first paint.
 *
 * @param {Object}  options
 * @param {boolean} options.enabled   — skip fetching entirely (e.g. no user yet)
 * @param {number}  options.pollMs    — poll interval; 0 disables polling
 * @param {string}  options.grantKey  — the caller's permission key (access.key).
 *                                      Pass it so the counts are refetched when
 *                                      the resolved grant changes: useAuth
 *                                      restores a CACHED grant first and
 *                                      replaces it once /auth/me answers, and
 *                                      the second one may entitle different
 *                                      keys than the first.
 */
export function useSidebarCounts({ enabled = true, pollMs = 60000, grantKey = null } = {}) {
  const [counts,  setCounts]  = useState({});
  const [loading, setLoading] = useState(enabled);

  const pathname = usePathname();
  const alive    = useRef(true);
  const inFlight = useRef(false);

  // ⚠ This effect is FIRST on purpose.
  //
  // It used to sit last. Effects run in declaration order, and React 18
  // StrictMode mounts, unmounts and remounts in development — so on the
  // remount the fetch effect ran while `alive` was still false from the
  // unmount cleanup, and only afterwards did this effect set it back to true.
  // Nothing broke, because `inFlight` happened to suppress the second fetch
  // and the flag was restored before the first promise settled. That is three
  // coincidences holding up a correctness argument. Declared first, the flag
  // is true before anything can read it.
  useEffect(() => {
    alive.current = true;
    return () => { alive.current = false; };
  }, []);

  const fetchCounts = useCallback(async () => {
    if (!enabled || inFlight.current) return;

    inFlight.current = true;
    try {
      const res  = await dashboardApi.getCounts();
      const next = res?.data?.counts;

      if (alive.current && next && typeof next === 'object') {
        // Replace rather than merge: a key the server has stopped sending
        // means the caller is no longer entitled to it, and merging would
        // keep showing the stale badge forever.
        setCounts(next);
      }
    } catch {
      // Intentionally silent — see note above.
    } finally {
      inFlight.current = false;
      if (alive.current) setLoading(false);
    }
  }, [enabled]);

  // Mount, every navigation, and whenever the resolved grant changes.
  useEffect(() => {
    if (!enabled) return;
    fetchCounts();
  }, [enabled, pathname, grantKey, fetchCounts]);

  // `enabled` can go false → true (no user yet, then a user). Without this the
  // spinner state would stay false from the initial useState(enabled) and the
  // badges would pop in with no loading state.
  useEffect(() => {
    if (enabled) setLoading(prev => (Object.keys(counts).length ? prev : true));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled]);

  // Polling, paused while the tab is in the background.
  useEffect(() => {
    if (!enabled || !pollMs) return;

    let timer = null;

    const start = () => {
      if (timer) return;
      timer = setInterval(fetchCounts, pollMs);
    };

    const stop = () => {
      if (!timer) return;
      clearInterval(timer);
      timer = null;
    };

    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        fetchCounts();   // catch up on what changed while hidden
        start();
      } else {
        stop();
      }
    };

    if (document.visibilityState === 'visible') start();
    document.addEventListener('visibilitychange', onVisibilityChange);

    return () => {
      stop();
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [enabled, pollMs, fetchCounts]);

  return { counts, loading, refresh: fetchCounts };
}

export default useSidebarCounts;