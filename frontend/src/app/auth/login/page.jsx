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
 * ── Visual language: same as the landing page ──────────────────────────────
 * The note that used to be here said this page "keeps its own inline palette,
 * deliberately — it loads before the app chrome and must not depend on it".
 * That was not true of the file: it already used the globals.css classes
 * field-input and btn-primary, so it depended on globals.css like everything
 * else, and the landing page — which is also outside the dashboard shell —
 * runs on the same variables. A login screen on a different palette from the
 * site that links to it reads as a different product.
 *
 *   • DARK GROUND, LIGHT FORM. The page is --navy-dark, like the landing page.
 *     The form itself is a working surface — somebody is typing a password into
 *     it — so it is a light card, with the gold rail along its top edge.
 *   • NO DECORATION. The cross watermark is gone; the Luther rose in a gold
 *     ring (the nav's mark) carries the identity.
 *   • NO HEX LITERALS, NO IMPERATIVE STYLE WRITES. Colour is a variable or a
 *     mix of one, and hover / focus / active live in LG_CSS (lg- prefix).
 *
 * ⚠ THE DEMO ACCOUNTS PANEL STILL SHIPS WITH THIS PAGE, PASSWORDS INCLUDED.
 *   It is restyled and otherwise untouched, because removing or gating it is
 *   not a styling decision — but a sign-in screen that prints working
 *   credentials for the Mchungaji and an elder should not reach production.
 *   The usual fix is to render it only when
 *   process.env.NODE_ENV !== 'production'.
 *
 * ⚠ THE LOGO WAS HOTLINKED FROM CLOUDINARY. The rest of the site serves
 *   /luther.webp from its own origin, and so does this file now: one fewer
 *   third party on the one page that handles passwords.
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

// Variables only. Hover, focus and active live here, not in onMouse* handlers.
const LG_CSS = `
  .lg-page {
    min-height: 100vh; background: var(--navy-dark);
    display: flex; align-items: center; justify-content: center; padding: 24px 16px;
  }
  .lg-card {
    position: relative; overflow: hidden; width: 100%; max-width: 420px;
    background: var(--surface-card); color: var(--text-primary);
    border-radius: 12px; padding: 40px 32px 32px;
    box-shadow: 0 24px 60px -12px rgba(0,0,0,.55);
  }
  .lg-card::before {                       /* the gold rail, along the top edge */
    content: ''; position: absolute; left: 0; right: 0; top: 0; height: 4px;
    background: linear-gradient(to right, var(--gold-dark), var(--gold), var(--gold-dark));
  }

  .lg-label { display: block; font-size: 0.6875rem; font-weight: 700; letter-spacing: 0.08em; text-transform: uppercase; color: var(--text-tertiary); }

  /* Mode selector */
  .lg-seg {
    display: grid; grid-template-columns: repeat(3, 1fr); gap: 3px; padding: 3px; margin-bottom: 14px;
    background: var(--surface-page); border: 1px solid var(--border-default); border-radius: 10px;
  }
  .lg-seg button {
    appearance: none; border: none; cursor: pointer; padding: 8px 4px; border-radius: 7px;
    font-size: 0.75rem; font-weight: 700; letter-spacing: 0.02em;
    background: transparent; color: var(--text-secondary);
    transition: background var(--dur-fast) var(--ease-default), color var(--dur-fast) var(--ease-default);
  }
  .lg-seg button:hover { color: var(--navy); }
  .lg-seg button[aria-checked='true'] { background: var(--navy); color: var(--text-inverse); }

  /* Identifier field */
  .lg-field {
    display: flex; align-items: center; height: 46px; overflow: hidden;
    background: var(--surface-card); border: 1px solid var(--border-strong); border-radius: 8px;
    transition: border-color var(--dur-fast), box-shadow var(--dur-fast);
  }
  .lg-field:focus-within { border-color: var(--gold); box-shadow: 0 0 0 3px color-mix(in srgb, var(--gold) 30%, transparent); }
  .lg-field input {
    flex: 1; height: 100%; border: none; background: transparent; outline: none;
    padding: 0 14px 0 10px; font-size: 0.9375rem; font-weight: 600; letter-spacing: 0.03em; color: var(--text-primary);
  }
  .lg-badge { display: flex; align-items: center; gap: 6px; padding: 0 10px 0 12px; flex-shrink: 0; color: var(--text-tertiary); }
  .lg-code  { font-size: 0.8125rem; font-weight: 800; letter-spacing: 0.02em; color: var(--navy); }
  .lg-divider { width: 1px; height: 22px; background: var(--border-default); flex-shrink: 0; }
  .lg-dot { width: 7px; height: 7px; border-radius: 50%; margin-right: 14px; flex-shrink: 0; background: var(--border-strong); transition: background var(--dur-base); }
  .lg-dot[data-complete='true'] { background: var(--success); }

  .lg-text-btn {
    background: none; border: none; padding: 0; cursor: pointer;
    font-size: 0.75rem; font-weight: 700; color: var(--gold-dark);
    transition: color var(--dur-fast);
  }
  .lg-text-btn:hover { color: var(--navy); }
  .lg-eye {
    position: absolute; right: 10px; top: 50%; transform: translateY(-50%);
    background: none; border: none; cursor: pointer; padding: 4px; line-height: 1;
    display: flex; align-items: center; color: var(--text-tertiary);
    transition: color var(--dur-fast);
  }
  .lg-eye:hover { color: var(--navy); }

  .lg-error {
    padding: 10px 14px; border-radius: 8px; font-size: 0.8125rem; line-height: 1.5;
    color: var(--danger); background: var(--danger-bg);
    border: 1px solid color-mix(in srgb, var(--danger) 30%, transparent);
  }

  .lg-register { font-weight: 800; color: var(--navy); text-decoration: none; border-bottom: 2px solid var(--gold); padding-bottom: 1px; transition: color var(--dur-fast); }
  .lg-register:hover { color: var(--gold-dark); }

  /* Demo accounts */
  .lg-demo-row {
    display: grid; grid-template-columns: 1fr auto auto; gap: 8px; align-items: center; width: 100%;
    background: none; border: none; cursor: pointer; padding: 6px 6px; border-radius: 6px; text-align: left;
    font-size: 0.6875rem; color: var(--text-secondary); transition: background var(--dur-fast);
  }
  .lg-demo-row:hover { background: var(--border-subtle); }
  .lg-demo-role {
    font-size: 0.5625rem; font-weight: 800; letter-spacing: 0.1em; text-transform: uppercase;
    color: var(--navy-dark); background: var(--gold); border-radius: 2px; padding: 2px 7px;
  }

  .lg-page :is(button, a, input, summary):focus-visible { outline: 2px solid var(--gold); outline-offset: 2px; }
  .lg-field input:focus-visible { outline: none; }          /* the wrapper shows the ring */
  .lg-page summary::-webkit-details-marker { display: none; }

  @media (prefers-reduced-motion: reduce) {
    .lg-page *, .lg-page *::before, .lg-page *::after { transition-duration: .01ms !important; animation-duration: .01ms !important; }
  }
`;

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

  // Success dot: complete / neutral dot: in-progress / none: empty
  const showDot = inputVal.length > 0;

  return (
    <div className="lg-page">
      <style>{LG_CSS}</style>

      <div className="lg-card animate-slide-up">
        <LogoBlock sw={sw} />

        <form onSubmit={handleLogin} style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
          {error && <div className="lg-error" role="alert">{error}</div>}

          {/* ── Identifier — phone / pledge number / email ── */}
          <div>
            {/* Static selector. Three buttons, one chosen; nothing is inferred
                from what gets typed. role=radiogroup rather than three pressed
                buttons, because the choice is mutually exclusive. */}
            <div
              role="radiogroup"
              aria-label={sw ? 'Ingia kwa kutumia' : 'Sign in using'}
              className="lg-seg"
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
                  >
                    {sw ? m.tabSw : m.tabEn}
                  </button>
                );
              })}
            </div>

            <label className="lg-label" style={{ marginBottom: 7 }} htmlFor="login-identifier">
              {idLabel}
            </label>

            <div className="lg-field">
              {/* ── Left badge — follows the chosen mode ── */}
              <div className="lg-badge">
                {idMode === 'phone' ? (
                  <>
                    <span style={{ fontSize: 15, lineHeight: 1 }} aria-hidden="true">🇹🇿</span>
                    <span className="lg-code font-mono">+255</span>
                  </>
                ) : idMode === 'email' ? (
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none"
                    stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <rect x="2" y="4" width="20" height="16" rx="2" />
                    <path d="M2 7l10 7L22 7" />
                  </svg>
                ) : (
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none"
                    stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <line x1="4" y1="9"  x2="20" y2="9"  />
                    <line x1="4" y1="15" x2="20" y2="15" />
                    <line x1="10" y1="3" x2="8"  y2="21" />
                    <line x1="16" y1="3" x2="14" y2="21" />
                  </svg>
                )}
              </div>

              <div className="lg-divider" />

              <input
                id="login-identifier"
                // Remounts on a mode change, so the browser does not offer
                // phone autofill into the pledge-number box.
                key={idMode}
                className={idMode === 'email' ? undefined : 'font-mono'}
                type={idInputType}
                inputMode={idInputMode}
                value={inputVal}
                onChange={e => handleIdChange(e.target.value)}
                placeholder={idPlaceholder}
                autoFocus
                autoComplete={idAutoComplete}
                required
              />

              {/* Completion dot */}
              {showDot && <div className="lg-dot" data-complete={isIdComplete} aria-hidden="true" />}
            </div>

            {/* Phone-mode digit countdown. Phone only: a pledge number has no
                expected length, so counting down to one would be a lie. */}
            {idMode === 'phone' && localDigits.length > 0 && localDigits.length < 9 && (
              <p className="font-mono" style={{ margin: '6px 0 0', fontSize: 11, color: 'var(--text-tertiary)' }}>
                {sw
                  ? `Tarakimu ${9 - localDigits.length} zaidi zinahitajika`
                  : `${9 - localDigits.length} more digit${9 - localDigits.length !== 1 ? 's' : ''} needed`}
              </p>
            )}
          </div>

          {/* ── Password ── */}
          <div>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 7 }}>
              <label className="lg-label" htmlFor="login-password">
                {sw ? 'Nenosiri' : 'Password'}
              </label>
              <button
                type="button"
                onClick={() => router.push('/pata-akaunti')}
                className="lg-text-btn"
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
              <EyeToggle show={showPass} onToggle={() => setShowPass(p => !p)} sw={sw} />
            </div>
          </div>

          <button
            type="submit"
            disabled={loading || !isIdComplete || !password}
            className="btn-primary w-full justify-center"
            style={{ marginTop: 2, borderRadius: 99 }}
          >
            {loading
              ? <Spinner label={sw ? 'Inaingia...' : 'Signing in…'} />
              : (sw ? 'Ingia' : 'Sign In')}
          </button>
        </form>

        <div style={{ height: 1, background: 'var(--border-default)', margin: '22px 0' }} />

        <p style={{ textAlign: 'center', fontSize: 13, color: 'var(--text-secondary)', margin: 0 }}>
          {sw ? 'Huna akaunti?' : "Don't have an account?"}{' '}
          <Link href="/auth/register" className="lg-register">
            {sw ? 'Jisajili' : 'Register'}
          </Link>
        </p>

        <details style={{ marginTop: 22 }}>
          <summary
            className="font-mono"
            style={{
              fontSize: 10, fontWeight: 700, color: 'var(--text-tertiary)',
              textTransform: 'uppercase', letterSpacing: '0.14em',
              cursor: 'pointer', userSelect: 'none', listStyle: 'none', textAlign: 'center',
            }}
          >
            {sw ? '▾ Akaunti za Majaribio' : '▾ Demo Accounts'}
          </summary>
          <div style={{
            marginTop: 12, padding: '12px 10px',
            background: 'var(--surface-page)', borderRadius: 8, border: '1px solid var(--border-default)',
          }}>
            <div className="font-mono" style={{ display: 'grid', gap: 2 }}>
              {[
                ['711000001', 'pastor123', 'Mchungaji'],
                ['722000002', 'elder123',  'Mzee'],
                ['711000003', 'choir123',  'Kwaya'],
                ['733000004', 'member123', 'Mwanakamati'],
              ].map(([digits, pass, role]) => (
                <button
                  key={digits}
                  type="button"
                  className="lg-demo-row"
                  onClick={() => {
                    // These are phone numbers, so switch the selector too —
                    // filling the box while Pledge is ticked would submit a
                    // 9-digit phone number as a pledge number and fail.
                    setIdMode('phone');
                    setInputVal(formatLocal(digits));
                    setPassword(pass);
                    setError(null);
                  }}
                >
                  <span style={{ color: 'var(--navy)', fontWeight: 700, display: 'flex', alignItems: 'center', gap: 4 }}>
                    <span aria-hidden="true">🇹🇿</span>
                    <span>+255 {formatLocal(digits)}</span>
                  </span>
                  <span>{pass}</span>
                  <span className="lg-demo-role">{role}</span>
                </button>
              ))}
            </div>
            <p style={{ margin: '8px 0 0', fontSize: 10, color: 'var(--text-tertiary)', textAlign: 'center' }}>
              {sw ? 'Bonyeza mstari ili ujaze fomu otomatiki' : 'Click a row to auto-fill'}
            </p>
          </div>
        </details>
      </div>
    </div>
  );
}

// ─── sub-components ───────────────────────────────────────────────────────────

function LogoBlock({ sw }) {
  return (
    <div style={{ textAlign: 'center', marginBottom: 28 }}>
      <div style={{
        width: 64, height: 64, borderRadius: '50%', overflow: 'hidden', margin: '0 auto 16px',
        border: '1.5px solid var(--gold)', background: 'var(--navy-dark)',
        display: 'flex', alignItems: 'center', justifyContent: 'center',
      }}>
        <img
          src="/luther.webp"
          alt="Luther Rose"
          width={64}
          height={64}
          style={{ objectFit: 'contain', display: 'block' }}
        />
      </div>
      <h1
        className="font-display"
        style={{ margin: '0 0 10px', fontSize: '1.5rem', fontWeight: 800, color: 'var(--navy)', letterSpacing: '-0.03em', lineHeight: 1.1 }}
      >
        KKKT DMP Yombo
      </h1>
      <div style={{ width: 40, height: 3, background: 'var(--gold)', borderRadius: 2, margin: '0 auto 10px' }} />
      <p style={{ margin: 0, fontSize: 10, fontWeight: 800, color: 'var(--text-tertiary)', letterSpacing: '0.18em', textTransform: 'uppercase' }}>
        {sw ? 'Ingia kwenye Portal' : 'Sign in to the Portal'}
      </p>
    </div>
  );
}

function Spinner({ label }) {
  return (
    <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
      {/* ⚠ was `animation: 'spin 0.7s linear infinite'` with the keyframes
          declared in an inline <style>. The config already restores
          animate-spin for exactly this. */}
      <span
        className="animate-spin"
        style={{
          width: 14, height: 14,
          border: '2px solid rgba(255,255,255,0.35)',
          borderTopColor: 'var(--text-inverse)', borderRadius: '50%',
          display: 'inline-block',
        }}
      />
      {label}
    </span>
  );
}

function EyeToggle({ show, onToggle, sw }) {
  return (
    <button
      type="button"
      onClick={onToggle}
      className="lg-eye"
      aria-label={show ? (sw ? 'Ficha nenosiri' : 'Hide password') : (sw ? 'Onyesha nenosiri' : 'Show password')}
      aria-pressed={show}
    >
      {show ? (
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none"
          stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94" />
          <path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19" />
          <path d="M14.12 14.12A3 3 0 1 1 9.88 9.88" />
          <line x1="1" y1="1" x2="23" y2="23" />
        </svg>
      ) : (
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none"
          stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" />
          <circle cx="12" cy="12" r="3" />
        </svg>
      )}
    </button>
  );
}