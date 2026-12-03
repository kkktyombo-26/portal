'use client';
/**
 * hooks/useAuth.jsx
 * ─────────────────
 * Ref: BSS-KKKT-2026-003
 *
 * What changed in 003
 * ───────────────────
 * • logout() redirected to /auth/login, which does not exist — lib/api.js
 *   carries a comment saying exactly that, and DashboardShell sends
 *   unauthenticated visitors to /get-account. Signing out landed the user on
 *   a 404 and left them with no way back in.
 *
 * • The server now returns a resolved GRANT from /auth/me (role, department,
 *   per-module levels, member field tier and row scope). It was being
 *   dropped, so the frontend could not tell an admin:fedha from an
 *   admin:milki — both are role 'admin' — and had nothing to render menus
 *   from but a role string.
 *
 * • The grant is cached under its own localStorage key so a page reload does
 *   not render one frame with everything hidden while /auth/me is in flight.
 *
 * • login() and loginWithToken() fetch the grant, because neither the login
 *   response nor the OTP verify response carries one.
 *
 * • A cached user from before the migration holds role 'pastor', which no
 *   longer exists. normaliseCachedUser maps it during the optimistic
 *   restore, so components never see a retired role.
 */

import { useState, useEffect, useMemo, createContext, useContext } from 'react';
import { getAuth, setAuth, clearAuth } from '../lib/auth';
import { authApi } from '../lib/api';
import { createAccess, normaliseCachedUser } from '../lib/permissions';

const AuthContext = createContext(null);

// The grant lives outside setAuth() so lib/auth keeps its current contract.
const ACCESS_KEY = 'church_access';

function readCachedAccess() {
  if (typeof window === 'undefined') return null;
  try {
    const raw = localStorage.getItem(ACCESS_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    // Corrupt or truncated JSON — fail closed and let /auth/me refill it.
    return null;
  }
}

function writeCachedAccess(grant) {
  if (typeof window === 'undefined') return;
  try {
    if (grant) localStorage.setItem(ACCESS_KEY, JSON.stringify(grant));
    else       localStorage.removeItem(ACCESS_KEY);
  } catch {
    // Private mode / quota — the grant is re-fetched on the next load.
  }
}

export function AuthProvider({ children }) {
  const [user,    setUser]    = useState(null);
  const [token,   setToken]   = useState(null);
  const [grant,   setGrant]   = useState(null);
  const [loading, setLoading] = useState(true);
  const [lang,    setLang]    = useState('en');

  useEffect(() => {
    const { token: storedToken, user: storedUser } = getAuth();
    const savedLang = localStorage.getItem('church_lang') || 'en';
    setLang(savedLang);

    if (storedToken && storedUser) {
      // Optimistically restore session so components see the user immediately.
      // The cached user may predate migration 003 and carry a retired role,
      // so normalise before anything reads user.role.
      setToken(storedToken);
      setUser(normaliseCachedUser(storedUser));
      setGrant(readCachedAccess());

      // Silently re-validate the token against the server.
      // ⚠️  setLoading(false) is INSIDE .finally() so the guarded pages
      //     (DashboardShell, etc.) never render until we know whether the
      //     token is still valid — prevents the race where ProfilePage fires
      //     userApi.getOne() just as clearAuth() wipes the token.
      authApi.me()
        .then(res => {
          setUser(res.data.user);
          setAuth(storedToken, res.data.user);
          // Authoritative grant — replaces whatever was cached.
          const fresh = res.data.access ?? null;
          setGrant(fresh);
          writeCachedAccess(fresh);
        })
        .catch(() => {
          // Token is invalid / expired — clear everything and let the
          // auth guard redirect the user to /get-account.
          //
          // A stale-session 403 (DEPARTMENT_MISSING) is handled by the axios
          // interceptor, which clears and redirects on its own.
          clearAuth();
          writeCachedAccess(null);
          setToken(null);
          setUser(null);
          setGrant(null);
        })
        .finally(() => setLoading(false));  // ← only resolves AFTER me() settles
    } else {
      // No stored session at all — unlock immediately.
      writeCachedAccess(null);
      setLoading(false);
    }
  }, []);

  /**
   * Fetch the resolved grant after a fresh sign-in.
   *
   * Neither POST /auth/login nor the OTP verify response includes one — they
   * return the user row, which has `role` and `department` but not the
   * resolved per-module levels. Without this call the first screen after
   * login renders with everything hidden until something else happens to
   * call /auth/me.
   *
   * Failure is not fatal: the session is valid, so we keep it and let the
   * next /auth/me fill the grant in. Screens fail closed meanwhile.
   */
  const loadGrant = async () => {
    try {
      const res   = await authApi.me();
      const fresh = res.data.access ?? null;
      setUser(res.data.user);
      setGrant(fresh);
      writeCachedAccess(fresh);
      return fresh;
    } catch {
      return null;
    }
  };

  /**
   * login — identifier + password (standard form).
   */
  const login = async (identifier, password) => {
    const res = await authApi.login({ identifier, password });
    setAuth(res.data.token, res.data.user);
    setToken(res.data.token);
    setUser(res.data.user);
    await loadGrant();
    return res.data.user;
  };

  /**
   * loginWithToken — OTP / token-based login.
   * Called after the phone OTP flow receives token + user from the server.
   * Syncs both localStorage and in-memory context state so any component
   * reading useAuth() sees the user without a page reload.
   */
  const loginWithToken = async (newToken, newUser) => {
    setAuth(newToken, newUser);   // persist to localStorage
    setToken(newToken);           // sync in-memory context
    setUser(newUser);
    await loadGrant();
    return newUser;
  };

  const logout = () => {
    clearAuth();
    writeCachedAccess(null);
    setUser(null);
    setToken(null);
    setGrant(null);
    // /auth/login does not exist — see the note at the top of this file and
    // the matching comment in lib/api.js.
    window.location.href = '/get-account';
  };

  const switchLang = (l) => {
    setLang(l);
    localStorage.setItem('church_lang', l);
  };

  // Rebuilt only when the grant changes, so components can depend on it
  // without re-running effects on every render.
  const access = useMemo(() => createAccess(grant), [grant]);

  return (
    <AuthContext.Provider value={{
      user,
      token,
      loading,
      lang,
      access,       // ← createAccess(): .can(module, action), .has(module), …
      grant,        // ← raw serialized grant, or null before /auth/me resolves
      switchLang,
      login,
      loginWithToken,
      logout,
      refreshAccess: loadGrant,
    }}>
      {children}
    </AuthContext.Provider>
  );
}

export const useAuth = () => {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
};