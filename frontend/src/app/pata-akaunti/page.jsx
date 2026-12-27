'use client';
/**
 * app/pata-akaunti/page.jsx
 * ────────────────────────
 * Passwordless phone OTP login — NextSMS backend.
 *
 * Public-route guard: if the user is already logged in this page immediately
 * redirects to /dashboard/profile so they never see the login form again.
 *
 * On successful verification:
 *   1. Persists token + user to localStorage via setAuth()
 *   2. Syncs AuthContext in memory via loginWithToken()
 *   3. Navigates to /dashboard/profile via router.push()
 *
 * Layout helpers (Wrap, Wordmark, Divider) are defined at module scope —
 * not inside the default export — so React never sees a new component type
 * on re-render, which would unmount the card and re-trigger autoFocus.
 *
 * ── Visual language: same as /auth/login and the landing page ───────────────
 * Dark --navy-dark ground, light working card with the gold rail along its top
 * edge, the Luther rose in a gold ring, display title with a gold rule, pill
 * button. The digit cells are mono; filled is navy, focused is gold.
 *
 *   • NO HEX LITERALS, NO IMPERATIVE STYLE WRITES. The `var(--x, #d1d5db)`
 *     fallbacks are gone (a variable that is not defined is a bug to fix, not
 *     a colour to hide), and the four onFocus / onBlur / onMouseEnter /
 *     onMouseLeave handlers that wrote to e.target.style are CSS now, in PO_CSS
 *     (po- prefix). The OTP cell's border used to be set from two places — the
 *     style prop and the focus handlers — and they could disagree after a
 *     re-render; it is one rule per state now.
 *   • SELF-CONTAINED FIELD STYLES. The phone input and label no longer lean on
 *     the global `.input` / `.form-label` classes, so this page does not change
 *     if those are restyled for the dashboard.
 *
 * ⚠ COPY IS SWAHILI-ONLY, AS BEFORE. /auth/login switches on the member's
 *   language; this page never did. Left alone because it is a content decision,
 *   but a visitor who chose English elsewhere lands here in Swahili.
 */

import { useState, useRef, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { authApi }   from '../../lib/api';
import { setAuth }   from '../../lib/auth';
import { useAuth }   from '../../hooks/useAuth';
import { TEHAMA_SUPPORT, telHref } from '../../lib/parishContacts';

/* ─── Refusals, and why they are here (BSS-KKKT-2026-067) ─────────────────────
 * This page used to post a phone number and nothing else, and the server used
 * to send a code to ANY number — its own comment said a missing user "is NOT an
 * error here — we still send the OTP". So a person not in the register got a
 * code, typed it in, and the verify step had nowhere to send them. The parish
 * has watched people do this.
 *
 * The server now refuses, and the refusal says which of two things went wrong:
 *
 *   NOT_IN_REGISTER        the pledge number is on file nowhere → not a member
 *                          yet, register at the parish office.
 *   PHONE_MISMATCH         the pledge number is on file, the phone is not the
 *                          one recorded against it.
 *   PHONE_NOT_IN_REGISTER  no pledge number was given, so the two cannot be
 *                          told apart — ask for it and try again.
 *
 * ⚠ THE MISMATCH WORDING IS DELIBERATE AND MUST NOT BE "TIDIED".
 *   It does NOT say "the parish has a different number for you". The parish
 *   has seen members quote a pledge number belonging to SOMEBODY ELSE — off a
 *   card they were handed, or misread. For those people that sentence is false
 *   about their own record and true about a stranger's. The wording below
 *   holds whichever has happened, and says nothing at all about the record
 *   that matched: no name, no masked number, nothing that narrows down whose
 *   it is.
 *
 * ⚠ The pledge number is OPTIONAL. Most members' phones are on file and they
 *   never need it. It is asked for because it is the only thing that tells the
 *   two failures apart — so it earns its place only when something goes wrong,
 *   and it must not become a second hurdle in front of everyone else.
 *
 * ⚠ Copy is Swahili, as the rest of this page is. lib/i18n.js carries the same
 *   strings as bilingual otp_* keys for the day this page learns to switch
 *   language; see the note at the head of the file about that.
 * ──────────────────────────────────────────────────────────────────────────── */

/**
 * What the member is told, per refusal.
 *
 * `needsAhadi` focuses the pledge-number box, because that refusal is the one
 * the member can clear themselves by filling it in.
 */
const REFUSALS = {
  /* ── Already verified (BSS-KKKT-2026-068) ───────────────────────────────
   * Verification happens ONCE. After that this screen is the wrong door:
   * the member signs in with their phone number and the password they were
   * sent. Sending another code would cost the parish an SMS and — worse —
   * overwrite the password they are holding, because the request handler
   * generates a new one every time it sends.
   *
   * So this is not an error. It is a redirection, and it says what to do
   * next and offers the one thing that genuinely does need a new code. */
  ALREADY_VERIFIED: {
    tone:  'info',
    title: 'Akaunti yako tayari imethibitishwa',
    body:  'Hauhitaji nambari ya uthibitisho tena. Ingia kwa nambari yako ya '
         + 'simu na nenosiri ulilotumiwa kwa SMS kutoka KANISASMS.',
    signIn: true,
    forgot: true,
  },
  NOT_IN_REGISTER: {
    title: 'Hujasajiliwa kwenye daftari la usharika',
    body:  'Namba ya ahadi uliyoweka haipo kwenye daftari letu. Tafadhali fika '
         + 'ofisi ya usharika ili uandikishwe kwanza.',
    callTehama: true,
  },
  PHONE_MISMATCH: {
    title: 'Namba hizi mbili hazilingani',
    body:  'Namba ya ahadi na nambari ya simu ulizoweka haziendani kwenye '
         + 'kumbukumbu zetu. Labda nambari ya simu tuliyo nayo imepitwa na '
         + 'wakati, au namba ya ahadi si yako. Piga simu Tehama hapa chini na '
         + 'watakagua.',
    callTehama: true,
  },
  PHONE_NOT_IN_REGISTER: {
    title: 'Nambari hii ya simu haipo kwenye daftari',
    body:  'Huenda hujasajiliwa bado, au nambari tuliyo nayo si hii. Weka namba '
         + 'yako ya ahadi hapo juu kisha ujaribu tena, nasi tutakuambia ni lipi '
         + 'kati ya hayo mawili.',
    needsAhadi: true,
    callTehama: true,
  },
};

const OTP_TTL_MINUTES = 5;
const RESEND_COOLDOWN  = 60;

// Variables only. Hover, focus and filled states live here.
const PO_CSS = `
  .po-page {
    min-height: 100vh; background: var(--navy-dark);
    display: flex; align-items: center; justify-content: center;
    padding: clamp(1.5rem, 5vw, 3rem) 1rem;
  }
  .po-card {
    position: relative; overflow: hidden; width: 100%; max-width: 26rem;
    padding: clamp(2.25rem, 6vw, 3rem) clamp(1.5rem, 5vw, 2.5rem) clamp(1.75rem, 5vw, 2.25rem);
    background: var(--surface-card); color: var(--text-primary);
    border-radius: 12px; box-shadow: 0 24px 60px -12px rgba(0,0,0,.55);
  }
  .po-card::before {                       /* the gold rail, along the top edge */
    content: ''; position: absolute; left: 0; right: 0; top: 0; height: 4px;
    background: linear-gradient(to right, var(--gold-dark), var(--gold), var(--gold-dark));
  }

  .po-label { display: block; margin-bottom: 7px; font-size: 0.6875rem; font-weight: 700; letter-spacing: 0.08em; text-transform: uppercase; color: var(--text-tertiary); }

  .po-input {
    width: 100%; height: 46px; padding: 0 14px; font-size: 0.9375rem; font-weight: 600; letter-spacing: 0.03em;
    color: var(--text-primary); background: var(--surface-card);
    border: 1px solid var(--border-strong); border-radius: 8px;
    transition: border-color var(--dur-fast), box-shadow var(--dur-fast);
  }
  .po-input:focus { outline: none; border-color: var(--gold); box-shadow: 0 0 0 3px color-mix(in srgb, var(--gold) 30%, transparent); }

  /* OTP cells — underline only. Empty: quiet. Filled: navy. Focused: gold. */
  .po-otp {
    width: 2.75rem; height: 3.5rem; text-align: center; padding: 0;
    font-size: 1.5rem; font-weight: 800; color: var(--navy);
    background: transparent; border: none; border-radius: 0; outline: none;
    border-bottom: 2px solid var(--border-strong);
    transition: border-color var(--dur-fast) var(--ease-default);
  }
  .po-otp[data-filled='true'] { border-bottom-color: var(--navy); }
  .po-otp:focus { border-bottom-color: var(--gold); }
  .po-otp:disabled { cursor: not-allowed; opacity: .5; }

  .po-error {
    padding: 10px 14px; border-radius: 8px; font-size: 0.8125rem; line-height: 1.5; margin-bottom: 1.25rem;
    color: var(--danger); background: var(--danger-bg);
    border: 1px solid color-mix(in srgb, var(--danger) 30%, transparent);
  }

  .po-link {
    background: none; border: none; padding: 0; cursor: pointer; font-size: inherit; font-weight: 700;
    color: var(--gold-dark); text-decoration: underline; text-underline-offset: 2px;
    transition: color var(--dur-fast);
  }
  .po-link:hover:not(:disabled) { color: var(--navy); }
  .po-link:disabled { cursor: not-allowed; opacity: .6; }
  .po-back {
    background: none; border: none; padding: 0; cursor: pointer; font-size: 0.8125rem; font-weight: 600;
    color: var(--text-tertiary); transition: color var(--dur-fast);
  }
  .po-back:hover { color: var(--navy); }

  /* A refusal is not a validation error — see RefusalBlock. */
  .po-refusal {
    margin-bottom: 1.25rem; padding: 14px 16px; border-radius: 8px;
    background: var(--danger-bg);
    border: 1px solid color-mix(in srgb, var(--danger) 35%, transparent);
    border-left: 3px solid var(--danger);
  }
  /* An "already verified" is a redirection, not a failure — it must not be
     dressed in the danger colour. */
  .po-refusal-info {
    background: var(--gold-subtle, var(--surface-page));
    border-color: color-mix(in srgb, var(--gold) 45%, transparent);
    border-left-color: var(--gold);
  }
  .po-refusal-info .po-refusal-title { color: var(--navy); }
  .po-signin {
    font-size: 0.875rem; font-weight: 800; color: var(--navy);
    text-decoration: underline; text-underline-offset: 2px;
  }
  .po-signin:hover { color: var(--gold-dark); }

  .po-refusal-title { margin: 0 0 6px; font-size: 0.875rem; font-weight: 700; color: var(--danger); line-height: 1.35; }
  .po-refusal-body  { margin: 0; font-size: 0.8125rem; line-height: 1.6; color: var(--text-secondary); }
  .po-refusal-calls { margin-top: 12px; padding-top: 10px; border-top: 1px solid color-mix(in srgb, var(--danger) 20%, transparent); }
  .po-refusal-calls-label { margin: 0 0 6px; font-size: 0.625rem; font-weight: 700; letter-spacing: 0.1em; text-transform: uppercase; color: var(--text-tertiary); }
  .po-call {
    display: inline-block; margin-right: 10px; font-size: 0.875rem; font-weight: 700;
    color: var(--navy); text-decoration: underline; text-underline-offset: 2px;
  }
  .po-call:hover { color: var(--gold-dark); }

  /* The standing note, before anything has gone wrong. */
  .po-note { margin: 0 0 1.25rem; font-size: 0.75rem; line-height: 1.6; color: var(--text-tertiary); }

  .po-page :is(button, a, input):focus-visible { outline: 2px solid var(--gold); outline-offset: 2px; }
  .po-page .po-input:focus-visible, .po-page .po-otp:focus-visible { outline: none; }

  @media (prefers-reduced-motion: reduce) {
    .po-page *, .po-page *::before, .po-page *::after { transition-duration: .01ms !important; animation-duration: .01ms !important; }
  }
`;

// ═══════════════════════════════════════════════════════════════════════════
// 6-digit OTP input — underline-only style
// ═══════════════════════════════════════════════════════════════════════════
function OTPBoxes({ value, onChange, disabled }) {
  const refs   = useRef([]);
  const digits = value.padEnd(6, ' ').slice(0, 6).split('');

  function handleInput(i, e) {
    const ch = e.target.value.replace(/\D/g, '').slice(-1);
    const next = digits
      .map((d, j) => (j === i ? (ch || ' ') : d))
      .join('')
      .trimEnd();
    onChange(next);
    if (ch && i < 5) refs.current[i + 1]?.focus();
  }

  function handleKeyDown(i, e) {
    if (e.key === 'Backspace') {
      if (digits[i].trim()) {
        const next = digits
          .map((d, j) => (j === i ? ' ' : d))
          .join('')
          .trimEnd();
        onChange(next);
      } else if (i > 0) {
        const next = digits
          .map((d, j) => (j === i - 1 ? ' ' : d))
          .join('')
          .trimEnd();
        onChange(next);
        refs.current[i - 1]?.focus();
      }
    }
  }

  function handlePaste(e) {
    const pasted = e.clipboardData.getData('text').replace(/\D/g, '').slice(0, 6);
    onChange(pasted);
    setTimeout(() => refs.current[Math.min(pasted.length, 5)]?.focus(), 0);
    e.preventDefault();
  }

  return (
    <div className="flex gap-3 justify-center mb-8" role="group" aria-label="Nambari ya uthibitisho">
      {digits.map((d, i) => (
        <input
          key={i}
          ref={el => (refs.current[i] = el)}
          className="po-otp font-mono"
          data-filled={!!d.trim()}
          type="text"
          inputMode="numeric"
          // First cell asks the browser for the SMS code it just received, so
          // phones that offer "paste from message" can fill all six.
          autoComplete={i === 0 ? 'one-time-code' : 'off'}
          aria-label={`Tarakimu ${i + 1} kati ya 6`}
          maxLength={1}
          value={d.trim()}
          onChange={e => handleInput(i, e)}
          onKeyDown={e => handleKeyDown(i, e)}
          onPaste={handlePaste}
          disabled={disabled}
          autoFocus={i === 0 && !disabled}
        />
      ))}
    </div>
  );
}

// ═══════════════════════════════════════════════════════════════════════════
// Layout helpers — module scope (see note at top of file)
// ═══════════════════════════════════════════════════════════════════════════
function Wrap({ children }) {
  return (
    <div className="po-page">
      <style>{PO_CSS}</style>
      <div className="po-card animate-slide-up">{children}</div>
    </div>
  );
}

function Wordmark() {
  return (
    <div style={{ textAlign: 'center', marginBottom: '1.75rem' }}>
      <div
        style={{
          width: 56, height: 56, borderRadius: '50%', overflow: 'hidden', margin: '0 auto 14px',
          border: '1.5px solid var(--gold)', background: 'var(--navy-dark)',
          display: 'flex', alignItems: 'center', justifyContent: 'center',
        }}
      >
        <img src="/luther.webp" alt="Luther Rose" width={56} height={56} style={{ objectFit: 'contain', display: 'block' }} />
      </div>
      <p
        className="font-display"
        style={{ margin: 0, fontSize: '0.9375rem', fontWeight: 800, color: 'var(--navy)', letterSpacing: '-0.02em' }}
      >
        KKKT DMP
      </p>
      <span
        className="font-mono"
        style={{ display: 'block', marginTop: 2, fontSize: 9, fontWeight: 700, letterSpacing: '0.18em', textTransform: 'uppercase', color: 'var(--gold-dark)' }}
      >
        Yombo
      </span>
    </div>
  );
}

function Divider() {
  return (
    <div
      style={{
        height: '1px',
        background: 'var(--border-default)',
        margin: '0 0 1.75rem 0',
      }}
    />
  );
}

/** Title block: display heading, gold rule, one quiet line beneath. */
function Heading({ title, children }) {
  return (
    <div style={{ marginBottom: '1.75rem' }}>
      <h1
        className="font-display"
        style={{
          fontSize: 'clamp(1.35rem, 4vw, 1.65rem)',
          fontWeight: 800,
          color: 'var(--navy)',
          letterSpacing: '-0.03em',
          lineHeight: 1.1,
          margin: '0 0 0.75rem 0',
        }}
      >
        {title}
      </h1>
      <div style={{ width: 40, height: 3, background: 'var(--gold)', borderRadius: 2, marginBottom: '0.75rem' }} />
      <p style={{ fontSize: '0.875rem', color: 'var(--text-secondary)', lineHeight: 1.65, margin: 0 }}>
        {children}
      </p>
    </div>
  );
}

/**
 * A refusal, with Tehama's numbers under it.
 *
 * Louder than .po-error on purpose: this is not "you mistyped something", it
 * is "nothing you do on this screen will work until somebody is spoken to".
 * The numbers are tel: links — a person stuck at a login screen is holding a
 * phone, and asking them to walk to the office is a worse answer than letting
 * them tap a number.
 */
function RefusalBlock({ refusal, onForgot, forgotBusy }) {
  return (
    <div className={`po-refusal${refusal.tone === 'info' ? ' po-refusal-info' : ''}`} role="alert">
      <p className="po-refusal-title">{refusal.title}</p>
      <p className="po-refusal-body">{refusal.body}</p>

      {/* The ordinary way in, for someone who is simply at the wrong door. */}
      {refusal.signIn && (
        <div className="po-refusal-calls">
          <a href="/auth/login" className="po-signin">Nenda kuingia →</a>
        </div>
      )}

      {/* ⚠ The ONLY route past the server's gate, and deliberately a separate,
          deliberate press. It asks for a new password by SMS, which replaces
          the one the member already has — so it must never be something they
          can trigger by retrying. */}
      {refusal.forgot && (
        <div className="po-refusal-calls">
          <p className="po-refusal-calls-label">Umesahau nenosiri?</p>
          <button type="button" className="po-link" onClick={onForgot} disabled={forgotBusy}>
            {forgotBusy ? 'Inatuma…' : 'Nitumie nenosiri jipya kwa SMS'}
          </button>
          <p className="po-refusal-body" style={{ marginTop: 6 }}>
            Nenosiri lako la sasa litabadilishwa.
          </p>
        </div>
      )}

      {refusal.callTehama && (
        <div className="po-refusal-calls">
          <p className="po-refusal-calls-label">Piga simu Tehama</p>
          {TEHAMA_SUPPORT.map((c) => (
            <a key={c.tel} href={telHref(c)} className="po-call font-mono">
              {c.display}
            </a>
          ))}
        </div>
      )}
    </div>
  );
}

// ── Minimal inline spinner ─────────────────────────────────────────────────
function Spinner() {
  return (
    <svg
      className="animate-spin"
      style={{ width: 15, height: 15, flexShrink: 0, marginRight: '0.5rem' }}
      fill="none"
      viewBox="0 0 24 24"
      aria-hidden="true"
    >
      <circle cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="3" strokeOpacity="0.25" />
      <path fill="currentColor" d="M4 12a8 8 0 018-8v4a4 4 0 00-4 4H4z" />
    </svg>
  );
}

// ── Full-screen blank while AuthProvider resolves the stored token ─────────
// Same ground as the page, so the redirect never flashes a different colour.
function AuthLoadingScreen() {
  return (
    <div
      className="min-h-screen"
      style={{ background: 'var(--navy-dark)' }}
      aria-hidden="true"
    />
  );
}

// ═══════════════════════════════════════════════════════════════════════════
// Main component
// ═══════════════════════════════════════════════════════════════════════════
export default function PhoneLogin() {
  const router             = useRouter();
  const { user, loading: authLoading, loginWithToken } = useAuth();

  const [step,      setStep]      = useState('phone');
  const [phone,     setPhone]     = useState('');
  const [ahadi,     setAhadi]     = useState('');
  const [otp,       setOtp]       = useState('');
  const [loading,   setLoading]   = useState(false);
  const [error,     setError]     = useState('');
  // A refusal is held apart from `error`: `error` is "fix what you typed",
  // this is "nothing here will work until somebody is spoken to".
  const [refusal,   setRefusal]   = useState(null);
  const [forgotBusy, setForgotBusy] = useState(false);
  const [countdown, setCountdown] = useState(0);

  const ahadiRef = useRef(null);

  // ── Public-route guard ───────────────────────────────────────────────────
  // Wait for AuthProvider to finish validating the stored token before
  // deciding what to render. Once it settles:
  //   • user is set  → already logged in, skip the form and go to dashboard
  //   • user is null → show the login form as normal
  useEffect(() => {
    if (!authLoading && user) {
      router.replace('/dashboard/profile');
    }
  }, [authLoading, user, router]);

  // Countdown timer for resend cooldown
  useEffect(() => {
    if (countdown <= 0) return;
    const id = setTimeout(() => setCountdown(c => c - 1), 1000);
    return () => clearTimeout(id);
  }, [countdown]);

  // Auto-submit when all 6 digits are entered
  useEffect(() => {
    if (step === 'otp' && otp.length === 6 && !loading) handleVerify();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [otp]);

  /**
   * ⚠ ahadi_number is sent ONLY when it has been filled in.
   *   Posting an empty string would reach the server as a pledge number that
   *   matches nobody, which is NOT_IN_REGISTER — "you are not a member" — for
   *   somebody who simply left an optional box alone. Absent and blank mean
   *   different things here, so blank is not sent.
   */
  async function requestOTP(phoneNumber, { reset = false } = {}) {
    const trimmed = ahadi.trim();
    return authApi.requestPhoneOTP({
      phone: phoneNumber,
      ...(trimmed ? { ahadi_number: trimmed } : {}),
      // ⚠ Only ever set from the explicit "send me a new password" press.
      //   The server skips its already-verified gate on this, so sending it
      //   by default would put the parish straight back to an SMS and a fresh
      //   password on every sign-in.
      ...(reset ? { purpose: 'reset' } : {}),
    });
  }

  /**
   * "I have forgotten my password."
   *
   * The one request allowed past the server's gate, and the only place `reset`
   * is set. It replaces the member's password with a new one sent by SMS, so
   * it is a button of its own rather than anything a retry can reach.
   */
  async function handleForgot() {
    if (forgotBusy || loading) return;
    setForgotBusy(true);
    setError('');
    try {
      await requestOTP(phone.trim(), { reset: true });
      setRefusal(null);
      setStep('otp');
      setCountdown(RESEND_COOLDOWN);
    } catch (err) {
      handleFailure(err);
    } finally {
      setForgotBusy(false);
    }
  }

  async function verifyOTP(phoneNumber, otpCode) {
    return authApi.verifyPhoneOTP({ phone: phoneNumber, otp: otpCode });
  }

  /**
   * Turn a failure into either a refusal block or an ordinary error line.
   *
   * ⚠ Branches on err.code, never on err.message. lib/api.js's interceptor
   *   carries status, code and details onto the Error for exactly this reason
   *   — its own note says screens were left string-matching the message,
   *   "which breaks as soon as wording changes or the message is in Swahili".
   *   The server's message is bilingual in one string ("sw / en"), so showing
   *   it raw would print both languages at a Swahili-speaking member.
   */
  function handleFailure(err) {
    const known = REFUSALS[err.code];
    if (known) {
      setRefusal(known);
      setError('');
      if (known.needsAhadi) {
        // The one refusal the member can clear themselves.
        setTimeout(() => ahadiRef.current?.focus(), 0);
      }
      return;
    }
    setRefusal(null);
    setError(err.message);
  }

  async function handleRequest(e) {
    e?.preventDefault();
    if (!phone.trim()) { setError('Tafadhali weka nambari ya simu.'); return; }
    setError('');
    setRefusal(null);
    setLoading(true);
    try {
      await requestOTP(phone.trim());
      setStep('otp');
      setCountdown(RESEND_COOLDOWN);
    } catch (err) {
      handleFailure(err);
    } finally {
      setLoading(false);
    }
  }

  async function handleVerify(e) {
    e?.preventDefault();
    if (otp.length !== 6) { setError('Tafadhali weka nambari zote 6.'); return; }
    setError('');
    setLoading(true);
    try {
      const res  = await verifyOTP(phone.trim(), otp);
      const data = res.data;

      // 1. Persist token immediately so authApi.me() can read it
      setAuth(data.token, data.user);

      // 2. Re-validate against server — get fresh user data from DB
      //    (mirrors the cold-start me() call in useAuth.js)
      try {
        const meRes   = await authApi.me();
        const freshUser = meRes.data.user;

        // 3. Overwrite the JWT-decoded snapshot with fresh DB data
        setAuth(data.token, freshUser);
        loginWithToken(data.token, freshUser); // sync AuthContext
      } catch {
        // me() failed — token was just issued so this is unlikely,
        // but fall back gracefully to the data we already have
        loginWithToken(data.token, data.user);
      }

      // 4. Navigate only after everything is settled
      router.push('/dashboard/profile');
    } catch (err) {
      setError(err.message);
      setOtp('');
    } finally {
      setLoading(false);
    }
  }

  async function handleResend() {
    if (countdown > 0 || loading) return;
    setOtp('');
    setError('');
    setRefusal(null);
    setLoading(true);
    try {
      // ⚠ No reset flag. "Tuma tena" resends the code for a verification that
      //   is already in flight; it is not a password reset, and passing the
      //   flag here would make every impatient second press rewrite the
      //   member's password.
      await requestOTP(phone.trim());
      setCountdown(RESEND_COOLDOWN);
    } catch (err) {
      // ⚠ A resend can now be refused too — a member's record can change
      //   between the first send and the second. Same handling, so the
      //   Tehama numbers appear here as well instead of a bare error line.
      handleFailure(err);
    } finally {
      setLoading(false);
    }
  }

  // ── While AuthProvider is still checking the stored token, render nothing.
  // This prevents a flash of the login form before the redirect fires.
  if (authLoading || (!authLoading && user)) return <AuthLoadingScreen />;

  // ── STEP: phone entry ──────────────────────────────────────────────────────
  if (step === 'phone') {
    return (
      <Wrap>
        <Wordmark />

        <Heading title="Ingia kwa nambari ya simu">
          Utapokea nambari ya uthibitisho kwa SMS.
        </Heading>

        <Divider />

        <form onSubmit={handleRequest} noValidate>
          <div style={{ marginBottom: '1.25rem' }}>
            <label className="po-label" htmlFor="phone-input">
              Nambari ya simu
            </label>
            <input
              id="phone-input"
              className="po-input font-mono"
              type="tel"
              inputMode="tel"
              placeholder="0712 345 678"
              value={phone}
              onChange={e => { setPhone(e.target.value); setError(''); setRefusal(null); }}
              autoFocus
              autoComplete="tel"
              required
            />
          </div>

          {/* ── Namba ya ahadi — optional ─────────────────────────────────
              Optional, and it stays optional. A member whose phone is on
              file never needs it, and making it required would put a card
              nobody carries in front of everyone who signs in. It is here
              because it is the only thing that can tell "not in the register
              at all" from "that is not the number we have" — so it pays for
              itself exactly when something has gone wrong, and costs nothing
              the rest of the time.

              Digits only: config/ahadiNumber.js canonicalises on the server
              and a letter would simply fail to match anything. */}
      {/*    <div style={{ marginBottom: '1rem' }}>
            <label className="po-label" htmlFor="ahadi-input">
              Namba ya ahadi <span style={{ fontWeight: 600, textTransform: 'none', letterSpacing: 0 }}>(si lazima)</span>
            </label>
            <input
              id="ahadi-input"
              ref={ahadiRef}
              className="po-input font-mono"
              type="text"
              inputMode="numeric"
              pattern="[0-9]*"
              placeholder="mf. 421"
              value={ahadi}
              onChange={e => {
                setAhadi(e.target.value.replace(/[^0-9]/g, '').slice(0, 32));
                setError('');
                setRefusal(null);
              }}
              autoComplete="off"
            />
          </div>
          */}

          <p className="po-note">
            Unaweza kuingia tu kwa nambari ya simu ambayo usharika umeiandika
            kwa jina lako. Ukiweka namba yako ya ahadi, tutakuambia haswa tatizo
            ni lipi kama kuingia kutashindikana.
          </p>

          {refusal && <RefusalBlock refusal={refusal} onForgot={handleForgot} forgotBusy={forgotBusy} />}
          {error && <div className="po-error" role="alert">{error}</div>}

          <button
            className="btn btn-primary w-full"
            type="submit"
            disabled={loading}
            style={{ borderRadius: 99, fontWeight: 700, fontSize: '0.9375rem', height: '2.75rem' }}
          >
            {loading ? <><Spinner /> Inatuma…</> : 'Tuma nambari ya uthibitisho'}
          </button>
        </form>
      </Wrap>
    );
  }

  // ── STEP: OTP entry ────────────────────────────────────────────────────────
  return (
    <Wrap>
      <Wordmark />

      <Heading title="Weka nambari ya uthibitisho">
        Imetumwa kwa{' '}
        <span className="font-mono" style={{ fontWeight: 700, color: 'var(--navy)' }}>{phone}</span>
        {' '}— inaisha baada ya dakika {OTP_TTL_MINUTES}.
      </Heading>

      <Divider />

      <form onSubmit={handleVerify} noValidate>
        <OTPBoxes
          value={otp}
          onChange={v => { setOtp(v); setError(''); }}
          disabled={loading}
        />

        {refusal && <RefusalBlock refusal={refusal} onForgot={handleForgot} forgotBusy={forgotBusy} />}
        {error && <div className="po-error" role="alert">{error}</div>}

        <button
          className="btn btn-primary w-full"
          type="submit"
          disabled={loading || otp.length !== 6}
          style={{ borderRadius: 99, fontWeight: 700, fontSize: '0.9375rem', height: '2.75rem' }}
        >
          {loading ? <><Spinner /> Inathibitisha…</> : 'Thibitisha na uingie'}
        </button>
      </form>

      <div
        style={{
          textAlign: 'center',
          marginTop: '1.5rem',
          fontSize: '0.8125rem',
          color: 'var(--text-secondary)',
        }}
      >
        {countdown > 0 ? (
          <span>Tuma tena baada ya <span className="font-mono" style={{ fontWeight: 700 }}>{countdown}s</span></span>
        ) : (
          <>
            Hukupokea nambari?{' '}
            <button type="button" className="po-link" onClick={handleResend} disabled={loading}>
              Tuma tena
            </button>
          </>
        )}
      </div>

      <div style={{ textAlign: 'center', marginTop: '0.75rem' }}>
        <button
          type="button"
          className="po-back"
          onClick={() => { setStep('phone'); setOtp(''); setError(''); setRefusal(null); }}
        >
          ← Badilisha nambari
        </button>
      </div>
    </Wrap>
  );
}