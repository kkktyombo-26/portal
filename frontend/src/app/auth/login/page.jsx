'use client';
/**
 * app/auth/login/page.jsx
 * ───────────────────────
 * Sign in with a phone number, a pledge number or an email address.
 * Ref: BSS-KKKT-2026-018
 *
 * ── WHY THE AUTO-DETECTION HAD TO GO ───────────────────────────────────────
 * The field used to guess which kind of identifier you were typing:
 *
 *     if (v.includes('@'))          → email
 *     if (v && !/^[+0-9]/.test(v))  → ahadi      ← only if it starts with a LETTER
 *     otherwise                     → phone
 *
 * Pledge numbers at KKKT DMP Yombo are plain numbers — 1500, 1501, 0999. Every
 * one of them starts with a digit, so every one of them fell through to the
 * phone branch. Typing 1501 reformatted it to "150 1" and left Sign In
 * disabled forever, because phone mode waits for nine digits and a pledge
 * number has four. The ahadi branch could only ever fire for something like
 * "AH-001", which is not what the register holds.
 *
 * So pledge-number sign-in did not work at all. It was not a near miss or an
 * awkward interaction: there was no sequence of keystrokes that reached it.
 * The mode is now chosen explicitly, which is both clearer and the only way
 * a numeric pledge number can be told apart from a phone number at all.
 *
 * ── THE MODE IS A UI CONCERN ONLY ──────────────────────────────────────────
 * POST /api/auth/login takes one `identifier` and tries email,
 * namba_ya_usharika, ahadi_number and the phone variants against it. It does
 * not know or care which box was ticked here, and nothing on the server
 * changed for this screen. What the selector fixes is this page's ability to
 * SEND the value intact instead of mangling it into a half-formatted phone
 * number.
 *
 * ⚠ One consequence of that server-side OR worth knowing, not fixed here:
 * the query matches four columns at once and takes rows[0] with no ORDER BY.
 * A pledge number that happens to equal somebody else's namba_ya_usharika
 * returns two rows, and the password is then checked against whichever row
 * MySQL returned first — so the real owner can be told "invalid credentials"
 * with the right password. Both columns hold plain numbers in the same range
 * here, so a collision is plausible. Now that the mode is explicit the page
 * could pass it and let the server narrow to one column; that is a change to
 * the login path, so it is flagged rather than made.
 *
 * Styling note: this page is a standalone auth card outside the dashboard
 * shell and keeps its own inline palette, deliberately — it loads before the
 * app chrome and must not depend on it.
 */

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { useAuth } from '../../../hooks/useAuth';
import { useTranslation } from '../../../lib/i18n';

// ─── format local digits as "712 345 678" while typing ───────────────────────
function formatLocal(digits) {
  const d = digits.slice(0, 9);
  if (d.length <= 3) return d;
  if (d.length <= 6) return d.slice(0, 3) + ' ' + d.slice(3);
  return d.slice(0, 3) + ' ' + d.slice(3, 6) + ' ' + d.slice(6);
}

/**
 * Extract the 9-digit local subscriber number from any phone-shaped input.
 * "+255712345678", "0712345678", "712345678" → "712345678"
 *
 * Only ever applied in phone mode now. Running it on a pledge number is what
 * turned 1501 into "150 1".
 */
function extractDigits(val) {
  let d = val.replace(/\D/g, '');
  if (d.startsWith('255') && d.length > 9) d = d.slice(3);
  if (d.startsWith('0')   && d.length > 9) d = d.slice(1);
  return d.slice(0, 9);
}

// ─── the three ways in ───────────────────────────────────────────────────────
const MODES = [
  { key: 'phone', tabSw: 'Simu',   tabEn: 'Phone'  },
  { key: 'ahadi', tabSw: 'Ahadi',  tabEn: 'Pledge' },
  { key: 'email', tabSw: 'Email',  tabEn: 'Email'  },
];

export default function LoginPage() {
  const { login, lang } = useAuth();
  const { t }           = useTranslation(lang);
  const router          = useRouter();
  const sw              = lang === 'sw';

  const [idMode,   setIdMode]   = useState('phone');   // chosen, never guessed
  const [inputVal, setInputVal] = useState('');
  const [password, setPassword] = useState('');
  const [showPass, setShowPass] = useState(false);
  const [loading,  setLoading]  = useState(false);
  const [error,    setError]    = useState(null);

  // ── Derived identifier state ───────────────────────────────────────────────
  const localDigits = idMode === 'phone' ? extractDigits(inputVal) : '';

  // Value sent to the backend. Phone is normalised to the 255XXXXXXXXX form
  // the register stores; the other two go as typed, trimmed.
  const identifier = idMode === 'phone'
    ? (localDigits.length === 9 ? '255' + localDigits : '')
    : inputVal.trim();

  // Is the identifier fully formed for the mode in use?
  //
  // Pledge numbers are NOT length-checked beyond "not empty". The register
  // holds legacy numbers of several shapes, and a rule that refused one of
  // them would lock its owner out with no way to tell them why.
  const isIdComplete =
    idMode === 'phone' ? localDigits.length === 9
    : idMode === 'email' ? inputVal.trim().length >= 3 && inputVal.includes('@')
    : inputVal.trim().length >= 1;

  // ── Mode switch ────────────────────────────────────────────────────────────
  // Clearing the field is the point, not tidiness: a half-typed "712 345"
  // carried into pledge mode would be submitted as a pledge number, and
  // "juma@x.com" carried into phone mode would silently become empty.
  const handleModeChange = (mode) => {
    if (mode === idMode) return;
    setIdMode(mode);
    setInputVal('');
    setError(null);
  };

  // ── Input handler ──────────────────────────────────────────────────────────
  const handleIdChange = (raw) => {
    setError(null);
    setInputVal(idMode === 'phone' ? formatLocal(extractDigits(raw)) : raw);
  };

  // ── Login handler ──────────────────────────────────────────────────────────
  const handleLogin = async (e) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      await login(identifier, password);
      router.replace('/dashboard');
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  // ── Mode metadata ──────────────────────────────────────────────────────────
  const idLabel = idMode === 'phone'
    ? (sw ? 'Nambari ya Simu'  : 'Phone Number')
    : idMode === 'email'
    ? (sw ? 'Barua Pepe'       : 'Email Address')
    : (sw ? 'Namba ya Ahadi'   : 'Pledge Number');

  const idPlaceholder = idMode === 'phone'
    ? '712 345 678'
    : idMode === 'email'
    ? (sw ? 'mfano@barua.com'  : 'you@example.com')
    : '1501';

  const idInputType    = idMode === 'email' ? 'email' : idMode === 'ahadi' ? 'text' : 'tel';
  const idInputMode    = idMode === 'phone' ? 'numeric' : idMode === 'email' ? 'email' : 'text';
  const idAutoComplete = idMode === 'phone' ? 'tel-national' : idMode === 'email' ? 'email' : 'off';

  // Green dot: complete / grey dot: in-progress
  const dotColor = isIdComplete
    ? '#16A34A'
    : (inputVal.length > 0 ? '#E5E7EB' : null);

  // ── Cross watermark ────────────────────────────────────────────────────────
  const CrossWatermark = () => (
    <div aria-hidden style={{
      position: 'absolute', top: 0, right: 0,
      width: 220, height: 220, overflow: 'hidden',
      pointerEvents: 'none', opacity: 0.04,
    }}>
      <div style={{ position: 'absolute', top: 16, right: 80, width: 12, height: 120, background: '#1B3A6B', borderRadius: 3 }} />
      <div style={{ position: 'absolute', top: 58, right: 30, width: 100, height: 12, background: '#1B3A6B', borderRadius: 3 }} />
    </div>
  );

  return (
    <PageShell>
      <CrossWatermark />
      <LogoBlock sw={sw} />

      <form onSubmit={handleLogin} style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
        {error && <ErrorBanner msg={error} />}

        {/* ── Identifier — phone / pledge number / email ── */}
        <div>
          {/* Static selector. Three buttons, one chosen; nothing is inferred
              from what gets typed. role=radiogroup rather than three pressed
              buttons, because the choice is mutually exclusive. */}
          <div
            role="radiogroup"
            aria-label={sw ? 'Ingia kwa kutumia' : 'Sign in using'}
            style={styles.segmented}
          >
            {MODES.map((m) => {
              const active = idMode === m.key;
              return (
                <button
                  key={m.key}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  tabIndex={active ? 0 : -1}
                  onClick={() => handleModeChange(m.key)}
                  style={{
                    ...styles.segment,
                    ...(active ? styles.segmentActive : null),
                  }}
                >
                  {sw ? m.tabSw : m.tabEn}
                </button>
              );
            })}
          </div>

          <label style={{ ...styles.label, margin: '0 0 6px' }} htmlFor="login-identifier">
            {idLabel}
          </label>

          <div style={styles.phoneWrap}>
            {/* ── Left badge — follows the chosen mode ── */}
            <div style={styles.countryBadge}>
              {idMode === 'phone' ? (
                <>
                  <span style={{ fontSize: 15, lineHeight: 1 }}>🇹🇿</span>
                  <span style={styles.countryCode}>+255</span>
                </>
              ) : idMode === 'email' ? (
                // Envelope icon
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none"
                  stroke="#6B7280" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <rect x="2" y="4" width="20" height="16" rx="2" />
                  <path d="M2 7l10 7L22 7" />
                </svg>
              ) : (
                // Hash / ID icon
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none"
                  stroke="#6B7280" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <line x1="4" y1="9"  x2="20" y2="9"  />
                  <line x1="4" y1="15" x2="20" y2="15" />
                  <line x1="10" y1="3" x2="8"  y2="21" />
                  <line x1="16" y1="3" x2="14" y2="21" />
                </svg>
              )}
            </div>

            <div style={styles.phoneDivider} />

            <input
              id="login-identifier"
              // Remounts on a mode change, so the browser does not offer
              // phone autofill into the pledge-number box.
              key={idMode}
              type={idInputType}
              inputMode={idInputMode}
              value={inputVal}
              onChange={e => handleIdChange(e.target.value)}
              placeholder={idPlaceholder}
              autoFocus
              autoComplete={idAutoComplete}
              required
              style={{
                border: 'none', background: 'transparent', flex: 1,
                padding: '0 14px 0 10px', fontSize: 15, fontWeight: 500,
                color: '#111827', outline: 'none', letterSpacing: '0.03em', height: '100%',
              }}
            />

            {/* Completion dot */}
            {dotColor && (
              <div style={{
                width: 7, height: 7, borderRadius: '50%', marginRight: 14, flexShrink: 0,
                background: dotColor,
                transition: 'background 200ms ease',
              }} />
            )}
          </div>

          {/* Phone-mode digit countdown. Phone only: a pledge number has no
              expected length, so counting down to one would be a lie. */}
          {idMode === 'phone' && localDigits.length > 0 && localDigits.length < 9 && (
            <p style={{ margin: '4px 0 0', fontSize: 11, color: '#9CA3AF' }}>
              {sw
                ? `Tarakimu ${9 - localDigits.length} zaidi zinahitajika`
                : `${9 - localDigits.length} more digit${9 - localDigits.length !== 1 ? 's' : ''} needed`}
            </p>
          )}
        </div>

        {/* ── Password ── */}
        <div>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
            <label style={{ ...styles.label, margin: 0 }} htmlFor="login-password">
              {sw ? 'Nenosiri' : 'Password'}
            </label>
            <button
              type="button"
              onClick={() => router.push('/pata-akaunti')}
              style={styles.textBtn}
            >
              {sw ? 'Umesahau?' : 'Forgot?'}
            </button>
          </div>
          <div style={{ position: 'relative' }}>
            <input
              id="login-password"
              className="field-input"
              type={showPass ? 'text' : 'password'}
              value={password}
              onChange={e => setPassword(e.target.value)}
              placeholder="••••••••"
              required
              autoComplete="current-password"
              style={{ paddingRight: 44 }}
            />
            <EyeToggle show={showPass} onToggle={() => setShowPass(p => !p)} />
          </div>
        </div>

        <button
          type="submit"
          disabled={loading || !isIdComplete || !password}
          className="btn-primary w-full justify-center"
          style={{ marginTop: 2 }}
        >
          {loading
            ? <Spinner label={sw ? 'Inaingia...' : 'Signing in…'} />
            : (sw ? 'Ingia' : 'Sign In')}
        </button>
      </form>

      <div style={{ height: 1, background: '#E5E7EB', margin: '20px 0' }} />

      <p style={{ textAlign: 'center', fontSize: 13, color: '#6B7280', margin: 0 }}>
        {sw ? 'Huna akaunti?' : "Don't have an account?"}{' '}
        <Link
          href="/auth/register"
          style={{ fontWeight: 700, color: '#1B3A6B', textDecoration: 'underline', textUnderlineOffset: 2 }}
        >
          {sw ? 'Jisajili' : 'Register'}
        </Link>
      </p>

      <details style={{ marginTop: 20 }}>
        <summary style={{
          fontSize: 11, fontWeight: 700, color: '#9CA3AF',
          textTransform: 'uppercase', letterSpacing: '0.06em',
          cursor: 'pointer', userSelect: 'none', listStyle: 'none', textAlign: 'center',
        }}>
          {sw ? '▾ Akaunti za Majaribio' : '▾ Demo Accounts'}
        </summary>
        <div style={{
          marginTop: 12, padding: '14px 16px',
          background: '#F5F0E8', borderRadius: 8, border: '1px solid #E8DFC8',
        }}>
          <div style={{ display: 'grid', gap: 4, fontFamily: 'monospace', fontSize: 11, color: '#6B7280' }}>
            {[
              ['711000001', 'pastor123', 'Mchungaji'],
              ['722000002', 'elder123',  'Mzee'],
              ['711000003', 'choir123',  'Kwaya'],
              ['733000004', 'member123', 'Mwanakamati'],
            ].map(([digits, pass, role]) => (
              <button
                key={digits}
                type="button"
                onClick={() => {
                  // These are phone numbers, so switch the selector too —
                  // filling the box while Pledge is ticked would submit a
                  // 9-digit phone number as a pledge number and fail.
                  setIdMode('phone');
                  setInputVal(formatLocal(digits));
                  setPassword(pass);
                  setError(null);
                }}
                style={{
                  display: 'grid', gridTemplateColumns: '1fr auto auto',
                  gap: 8, alignItems: 'center',
                  background: 'none', border: 'none', cursor: 'pointer',
                  padding: '6px 4px', borderRadius: 4, textAlign: 'left',
                  color: '#6B7280', fontFamily: 'monospace', fontSize: 11,
                  transition: 'background 0.1s',
                }}
                onMouseEnter={e => e.currentTarget.style.background = '#EDE8D8'}
                onMouseLeave={e => e.currentTarget.style.background = 'none'}
              >
                <span style={{ color: '#374151', fontWeight: 600, display: 'flex', alignItems: 'center', gap: 4 }}>
                  <span>🇹🇿</span>
                  <span>+255 {formatLocal(digits)}</span>
                </span>
                <span>{pass}</span>
                <span style={{
                  fontSize: 10, fontWeight: 700, color: '#1B3A6B',
                  background: '#D1DCF0', borderRadius: 4, padding: '1px 6px',
                  textTransform: 'uppercase', letterSpacing: '0.04em',
                }}>
                  {role}
                </span>
              </button>
            ))}
          </div>
          <p style={{ margin: '8px 0 0', fontSize: 10, color: '#9CA3AF', textAlign: 'center' }}>
            {sw ? 'Bonyeza mstari ili ujaze fomu otomatiki' : 'Click a row to auto-fill'}
          </p>
        </div>
      </details>
    </PageShell>
  );
}

// ─── shared styles ────────────────────────────────────────────────────────────
const styles = {
  label: {
    display: 'block', fontSize: 12, fontWeight: 600,
    color: '#374151', marginBottom: 6, letterSpacing: '0.02em',
  },
  textBtn: {
    background: 'none', border: 'none', padding: 0, cursor: 'pointer',
    fontSize: 12, color: '#1B3A6B', fontWeight: 600,
    textDecoration: 'underline', textUnderlineOffset: 2,
  },
  segmented: {
    display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)',
    gap: 3, padding: 3, marginBottom: 12,
    background: '#F3EFE6', border: '1px solid #DDD8CE', borderRadius: 9,
  },
  segment: {
    appearance: 'none', border: 'none', cursor: 'pointer',
    padding: '8px 4px', borderRadius: 6,
    fontSize: 12, fontWeight: 600, letterSpacing: '0.01em',
    background: 'transparent', color: '#6B7280',
    transition: 'background 140ms ease, color 140ms ease',
  },
  segmentActive: {
    background: '#1B3A6B', color: '#FDFCF9',
    boxShadow: '0 1px 2px rgba(27,58,107,0.25)',
  },
  phoneWrap: {
    display: 'flex', alignItems: 'center', height: 44,
    border: '1.5px solid #DDD8CE', borderRadius: 8,
    background: '#FDFCF9', overflow: 'hidden',
    transition: 'border-color 150ms ease',
  },
  countryBadge: {
    display: 'flex', alignItems: 'center', gap: 5,
    padding: '0 10px 0 12px', flexShrink: 0,
  },
  countryCode: {
    fontSize: 13, fontWeight: 700, color: '#1B3A6B', letterSpacing: '0.01em',
  },
  phoneDivider: {
    width: 1, height: 22, background: '#DDD8CE', flexShrink: 0,
  },
};

// ─── sub-components ───────────────────────────────────────────────────────────

function PageShell({ children }) {
  return (
    <div style={{
      minHeight: '100vh', background: '#EEE9DF',
      display: 'flex', alignItems: 'center', justifyContent: 'center',
      padding: '24px 16px',
    }}>
      <div style={{
        width: '100%', maxWidth: 400,
        background: '#FDFCF9', borderRadius: 16,
        border: '1px solid #DDD8CE',
        boxShadow: '0 2px 16px rgba(27,58,107,0.07), 0 1px 3px rgba(27,58,107,0.04)',
        padding: '36px 32px', position: 'relative', overflow: 'hidden',
        animation: 'slideUp 0.35s cubic-bezier(0.16,1,0.3,1) both',
      }}>
        <style>{`
          @keyframes slideUp {
            from { opacity: 0; transform: translateY(18px); }
            to   { opacity: 1; transform: translateY(0); }
          }
        `}</style>
        {children}
      </div>
    </div>
  );
}

function LogoBlock({ sw }) {
  return (
    <div style={{ textAlign: 'center', marginBottom: 28 }}>
      <img
        src="https://res.cloudinary.com/dcka18xuw/image/upload/v1775397623/luther_rb1fbu.webp"
        alt="KKKT Yombo DMP"
        style={{ width: 72, height: 72, objectFit: 'contain', marginBottom: 14 }}
      />
      <h1 style={{ margin: '0 0 4px', fontSize: 17, fontWeight: 800, color: '#1B3A6B', letterSpacing: '0.01em' }}>
        KKKT Yombo DMP
      </h1>
      <p style={{ margin: 0, fontSize: 11, color: '#9CA3AF', letterSpacing: '0.06em', textTransform: 'uppercase' }}>
        {sw ? 'KKKT DMP YOMBO' : 'KKKT YOMBO DMP'}
      </p>
    </div>
  );
}

function ErrorBanner({ msg }) {
  return (
    <div style={{
      padding: '10px 14px', borderRadius: 8,
      border: '1px solid #FECACA', background: '#FEF2F2',
      color: '#991B1B', fontSize: 13, lineHeight: 1.5,
    }}>
      {msg}
    </div>
  );
}

function Spinner({ label }) {
  return (
    <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
      <span style={{
        width: 14, height: 14,
        border: '2px solid rgba(255,255,255,0.35)',
        borderTopColor: '#fff', borderRadius: '50%',
        display: 'inline-block',
        animation: 'spin 0.7s linear infinite',
      }} />
      <style>{`@keyframes spin { to { transform: rotate(360deg); } }`}</style>
      {label}
    </span>
  );
}

function EyeToggle({ show, onToggle }) {
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-label={show ? 'Hide password' : 'Show password'}
      style={{
        position: 'absolute', right: 10, top: '50%', transform: 'translateY(-50%)',
        background: 'none', border: 'none', cursor: 'pointer', padding: 4,
        color: '#9CA3AF', lineHeight: 1, display: 'flex', alignItems: 'center',
      }}
    >
      {show ? (
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none"
          stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94" />
          <path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19" />
          <path d="M14.12 14.12A3 3 0 1 1 9.88 9.88" />
          <line x1="1" y1="1" x2="23" y2="23" />
        </svg>
      ) : (
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none"
          stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" />
          <circle cx="12" cy="12" r="3" />
        </svg>
      )}
    </button>
  );
}