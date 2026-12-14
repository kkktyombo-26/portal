'use client';
/**
 * /app/dashboard/my-pledges/page.jsx
 * ────────────────────────────────────
 * Member self-service Pledges page.
 *
 * ── Visual language: same as the landing page and sidebar ───────────────────
 * The previous version was built on a different palette entirely (Stone
 * #44403C / Amber #F59E0B) and leaned on Tailwind colour classes (amber-*,
 * red-*, green-*, stone-*) that do not exist in tailwind.config.js — the config
 * REPLACES the default colours, so those classes compiled to nothing and the
 * pills, notices and borders silently lost their colour.
 *
 *   1. CHROME IS DARK, WORKING SURFACES ARE LIGHT. The header band is
 *      --navy-dark with the gold rail down its leading edge (the same rail as
 *      the hero and the sidebar's active item). Pledge cards are white
 *      (--surface-card) on the parchment page, because they are structured
 *      data a member reads figures off.
 *
 *   2. NO HEX LITERALS. Every colour is a CSS variable or a color-mix() of one.
 *      Status tints are mixed from --success / --gold / --danger, so they
 *      follow the palette instead of being a second copy of it.
 *
 *   3. HOVER BELONGS TO CSS. The onMouseEnter/onMouseLeave style writes are
 *      gone; see MP_CSS below.
 *
 *   4. LESS BOXING. The three stat cards are one strip divided by hairlines,
 *      and tabs are an underline with a gold rail rather than a grey pill.
 *
 * ⚠ ASSUMES --success AND --danger EXIST AS CSS VARIABLES (tailwind.config.js
 *   defines both as colours, and the sidebar already uses --danger). If
 *   --success is not defined in globals.css, add it next to --danger.
 *
 * ⚠ ONE STATUS, NOT TWO. The card read `pledge.status` for the pill and the
 *   rejected notice but `pledge.pledge_status` for the border, the top bar,
 *   the pending notice and the withdraw button, so a pledge could show two
 *   different states at once. `approvalOf()` below picks one value. If the API
 *   really means two different things by those fields, split them again — but
 *   name them differently.
 */

import { useState, useEffect, useCallback } from 'react';
import { pledgeApi } from '../../../lib/pledgeApi';
import { useAuth } from '../../../hooks/useAuth';
import { useTranslation } from '../../../lib/i18n';
import Modal from '../../../components/ui/Modal';

// ─── Helpers ──────────────────────────────────────────────────────────────────

const fmtMoney = (n) =>
  Number(n ?? 0).toLocaleString('sw-TZ', {
    style: 'currency',
    currency: 'TZS',
    maximumFractionDigits: 0,
  });

const fmtDate = (d, lang = 'sw') =>
  d
    ? new Date(d).toLocaleDateString(lang === 'sw' ? 'sw-TZ' : 'en-GB', {
        year: 'numeric',
        month: 'short',
        day: 'numeric',
      })
    : '—';

/** The one approval state of a pledge: 'active' | 'pending' | 'rejected'. */
const approvalOf = (p) => p.pledge_status ?? p.status ?? 'active';

/**
 * Translate with a bilingual fallback.
 *
 * Replaces ~60 copies of `t(k) !== k ? t(k) : 'English'`. The i18n function
 * returns the key itself when a translation is missing, so that is the signal.
 * Fallbacks exist in both languages, so a missing key never flips a Swahili
 * user into English.
 */
const makeTr = (t, lang) => (key, en, sw) => {
  const v = t(key);
  return v !== key ? v : lang === 'sw' ? sw ?? en : en;
};

// ─── Scoped styles ────────────────────────────────────────────────────────────
// Everything here is a CSS variable or a mix of one. Class names are prefixed
// mp- so nothing collides with globals.css.
const MP_CSS = `
  .mp-page { background: var(--surface-page); min-height: 100%; }

  /* Header band — dark chrome, gold rail */
  .mp-head { position: relative; overflow: hidden; background: var(--navy-dark); }
  .mp-head::before {
    content: ''; position: absolute; left: 0; top: 0; bottom: 0; width: 4px;
    background: linear-gradient(to bottom, var(--gold), var(--gold-dark));
  }

  /* Cards */
  .mp-card {
    position: relative; overflow: hidden;
    background: var(--surface-card);
    border: 1px solid var(--border-default);
    border-radius: 12px;
  }
  .mp-card::before {              /* the gold rail, turned to the top edge */
    content: ''; position: absolute; left: 0; right: 0; top: 0; height: 3px;
    background: var(--gold);
  }
  .mp-card[data-state='pending']::before  { background: var(--warning); }
  .mp-card[data-state='rejected']::before { background: var(--danger); }
  .mp-card[data-state='rejected'] { border-color: color-mix(in srgb, var(--danger) 35%, transparent); }
  .mp-card[data-state='pending']  { border-color: color-mix(in srgb, var(--warning) 40%, transparent); }

  /* Pills & notices */
  .mp-pill {
    display: inline-flex; align-items: center; padding: 3px 9px; border-radius: 99px;
    font-size: 0.625rem; font-weight: 700; letter-spacing: 0.06em; text-transform: uppercase;
    border: 1px solid transparent; white-space: nowrap;
  }
  .mp-pill[data-state='active']   { color: var(--success); background: color-mix(in srgb, var(--success) 12%, transparent); border-color: color-mix(in srgb, var(--success) 30%, transparent); }
  .mp-pill[data-state='pending']  { color: var(--warning); background: color-mix(in srgb, var(--warning) 12%, transparent); border-color: color-mix(in srgb, var(--warning) 35%, transparent); }
  .mp-pill[data-state='rejected'] { color: var(--danger);  background: var(--danger-bg);                                    border-color: color-mix(in srgb, var(--danger) 30%, transparent); }

  .mp-notice { font-size: 0.75rem; line-height: 1.6; padding: 9px 12px; border-radius: 8px; border: 1px solid transparent; }
  .mp-notice[data-tone='pending'] { color: var(--text-primary); background: color-mix(in srgb, var(--warning) 10%, transparent); border-color: color-mix(in srgb, var(--warning) 30%, transparent); }
  .mp-notice[data-tone='danger']  { color: var(--danger);       background: var(--danger-bg);                                    border-color: color-mix(in srgb, var(--danger) 25%, transparent); }

  /* Stat strip — one band, hairline dividers, no boxes */
  .mp-stats { display: grid; grid-template-columns: repeat(3, 1fr); border-top: 1px solid var(--border-default); border-bottom: 1px solid var(--border-default); }
  .mp-stats > div + div { border-left: 1px solid var(--border-default); }

  /* Tabs — underline with a gold rail */
  .mp-tabs { display: flex; gap: 4px; border-bottom: 1px solid var(--border-default); }
  .mp-tab {
    flex: 1; padding: 10px 4px; font-size: 0.875rem; font-weight: 600; background: none; border: none; cursor: pointer;
    color: var(--text-tertiary); border-bottom: 2px solid transparent; margin-bottom: -1px;
    transition: color var(--dur-fast) var(--ease-default), border-color var(--dur-fast) var(--ease-default);
  }
  .mp-tab:hover { color: var(--text-primary); }
  .mp-tab[aria-selected='true'] { color: var(--navy); border-bottom-color: var(--gold); }

  /* Links, buttons */
  .mp-link { background: none; border: none; cursor: pointer; padding: 0; font-size: 0.75rem; font-weight: 700; color: var(--gold-dark); transition: color var(--dur-fast); }
  .mp-link:hover { color: var(--navy); }
  .mp-danger-link { background: none; border: none; cursor: pointer; padding: 0; margin-left: auto; font-size: 0.75rem; font-weight: 600; color: var(--text-tertiary); transition: color var(--dur-fast); }
  .mp-danger-link:hover { color: var(--danger); }
  .mp-close { width: 32px; height: 32px; display: flex; align-items: center; justify-content: center; border-radius: 8px; border: none; background: none; cursor: pointer; color: var(--text-tertiary); transition: background var(--dur-fast), color var(--dur-fast); }
  .mp-close:hover { background: var(--border-subtle); color: var(--text-primary); }

  .mp-page :is(button, select, input, textarea, a):focus-visible { outline: 2px solid var(--gold); outline-offset: 2px; }

  /* Form fields */
  .mp-label { display: block; font-size: 0.6875rem; font-weight: 700; letter-spacing: 0.08em; text-transform: uppercase; color: var(--text-tertiary); margin-bottom: 6px; }
  .mp-input {
    width: 100%; padding: 9px 12px; font-size: 0.875rem; color: var(--text-primary);
    background: var(--surface-card); border: 1px solid var(--border-strong); border-radius: 8px;
    transition: border-color var(--dur-fast), box-shadow var(--dur-fast);
  }
  .mp-input:focus { outline: none; border-color: var(--gold); box-shadow: 0 0 0 3px color-mix(in srgb, var(--gold) 30%, transparent); }

  /* Payment dots */
  .mp-dot { width: 8px; height: 8px; border-radius: 50%; flex-shrink: 0; }
  .mp-dot[data-s='confirmed'] { background: var(--success); }
  .mp-dot[data-s='rejected']  { background: var(--danger); }
  .mp-dot[data-s='pending']   { background: var(--warning); }
  .mp-pay-status[data-s='confirmed'] { color: var(--success); }
  .mp-pay-status[data-s='rejected']  { color: var(--danger); }
  .mp-pay-status[data-s='pending']   { color: var(--warning); }

  @media (prefers-reduced-motion: reduce) {
    .mp-page *, .mp-page *::before, .mp-page *::after { transition-duration: .01ms !important; }
  }
`;

// ─── Status pill ──────────────────────────────────────────────────────────────

function StatusPill({ status, tr }) {
  const label =
    status === 'pending'  ? tr('pledges_status_pending',  'Awaiting approval', 'Inasubiri idhini')
    : status === 'rejected' ? tr('pledges_status_rejected', 'Rejected', 'Imekataliwa')
    : tr('active', 'Active', 'Inatumika');

  return <span className="mp-pill" data-state={status}>{label}</span>;
}

// ─── Progress ring ────────────────────────────────────────────────────────────
// Colours go through style, not the stroke/fill attributes, so var() resolves
// everywhere. Gold while in progress, success once it is paid in full.

function RingProgress({ pct }) {
  const r = 22;
  const circ = 2 * Math.PI * r;
  const dash = circ * Math.min(1, pct / 100);

  return (
    <svg width="56" height="56" viewBox="0 0 56 56" style={{ flexShrink: 0 }} aria-hidden="true">
      <circle cx="28" cy="28" r={r} fill="none" strokeWidth="4" style={{ stroke: 'var(--border-subtle)' }} />
      <circle
        cx="28" cy="28" r={r} fill="none" strokeWidth="4" strokeLinecap="round"
        strokeDasharray={`${dash} ${circ}`}
        transform="rotate(-90 28 28)"
        style={{ stroke: pct >= 100 ? 'var(--success)' : 'var(--gold)', transition: 'stroke-dasharray 0.6s ease' }}
      />
      <text
        x="28" y="32" textAnchor="middle" fontSize="10" fontWeight="700"
        style={{ fill: 'var(--text-primary)', fontFamily: '"JetBrains Mono", monospace' }}
      >
        {Math.round(pct)}%
      </text>
    </svg>
  );
}

// ─── Payment history drawer ───────────────────────────────────────────────────

function PaymentDrawer({ pledge, onClose, t, tr, lang }) {
  const [payments, setPayments] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    pledgeApi
      .getPayments(pledge.pledge_id)
      .then((r) => setPayments(r.data?.data ?? r.data ?? []))
      .catch(() => {})
      .finally(() => setLoading(false));
  }, [pledge.pledge_id]);

  const payState = (s) => (s === 'confirmed' || s === 'rejected' ? s : 'pending');

  const statusLabel = (s) =>
    s === 'confirmed' ? tr('payment_confirmed', 'Confirmed', 'Imethibitishwa')
    : s === 'rejected' ? tr('payment_rejected', 'Rejected', 'Imekataliwa')
    : tr('payment_pending', 'Pending', 'Inasubiri');

  const totalConfirmed = payments
    .filter((p) => p.status === 'confirmed')
    .reduce((s, p) => s + Number(p.amount ?? 0), 0);

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-4"
      style={{ background: 'var(--surface-overlay)', backdropFilter: 'blur(4px)' }}
      onClick={onClose}
    >
      <div
        className="mp-card w-full max-w-lg flex flex-col"
        style={{ maxHeight: '82vh' }}
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
      >
        {/* Dark header, same chrome as the page */}
        <div
          className="flex items-center justify-between px-6 py-4"
          style={{ background: 'var(--navy-dark)', borderBottom: '1px solid rgba(255,255,255,.08)' }}
        >
          <div className="min-w-0">
            <h3 className="font-display font-bold" style={{ fontSize: '1rem', color: 'var(--text-inverse)', letterSpacing: '-0.02em' }}>
              {tr('pledges_history', 'Payment history', 'Historia ya malipo')}
            </h3>
            <p className="truncate" style={{ fontSize: '0.75rem', color: 'var(--gold)', marginTop: 2 }}>
              {pledge.campaign_name}
            </p>
          </div>
          <button
            onClick={onClose}
            className="mp-close"
            style={{ color: 'rgba(255,255,255,.6)' }}
            aria-label={t('close') !== 'close' ? t('close') : 'Close'}
          >
            <svg width="14" height="14" viewBox="0 0 16 16" fill="none">
              <path d="M4 4l8 8M12 4L4 12" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
            </svg>
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-6 py-2">
          {loading && (
            <p className="text-center py-10" style={{ fontSize: '0.875rem', color: 'var(--text-tertiary)' }}>
              {t('loading')}
            </p>
          )}

          {!loading && payments.length === 0 && (
            <p className="text-center py-10" style={{ fontSize: '0.875rem', color: 'var(--text-secondary)' }}>
              {tr('pledges_no_payments', 'No payments recorded yet.', 'Hakuna malipo yaliyorekodiwa bado.')}
            </p>
          )}

          {!loading &&
            payments.map((p) => (
              <div
                key={p.id}
                className="flex items-center gap-4 py-3"
                style={{ borderBottom: '1px solid var(--border-subtle)' }}
              >
                <span className="mp-dot" data-s={payState(p.status)} />
                <div className="flex-1 min-w-0">
                  <p className="font-mono" style={{ fontSize: '0.875rem', fontWeight: 700, color: 'var(--text-primary)' }}>
                    {fmtMoney(p.amount)}
                  </p>
                  <p style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', marginTop: 2 }}>
                    {fmtDate(p.payment_date, lang)}
                    {p.payment_method ? ` · ${String(p.payment_method).replace('_', ' ')}` : ''}
                    {p.receipt_number ? ` · ${p.receipt_number}` : ''}
                  </p>
                  {p.rejection_reason && (
                    <p style={{ fontSize: '0.75rem', color: 'var(--danger)', marginTop: 2 }}>{p.rejection_reason}</p>
                  )}
                </div>
                <span className="mp-pay-status" data-s={payState(p.status)} style={{ fontSize: '0.75rem', fontWeight: 700, flexShrink: 0 }}>
                  {statusLabel(p.status)}
                </span>
              </div>
            ))}
        </div>

        {!loading && payments.length > 0 && (
          <div
            className="flex justify-between items-center px-6 py-4"
            style={{ borderTop: '1px solid var(--border-default)', background: 'var(--surface-page)' }}
          >
            <span style={{ fontSize: '0.6875rem', fontWeight: 700, letterSpacing: '0.08em', textTransform: 'uppercase', color: 'var(--text-tertiary)' }}>
              {tr('pledges_total_confirmed', 'Total confirmed', 'Jumla iliyothibitishwa')}
            </span>
            <span className="font-mono" style={{ fontSize: '0.9375rem', fontWeight: 800, color: 'var(--success)' }}>
              {fmtMoney(totalConfirmed)}
            </span>
          </div>
        )}
      </div>
    </div>
  );
}

// ─── Subscribe modal ──────────────────────────────────────────────────────────

function SubscribeModal({ campaigns, existingCampaignIds, initialCampaignId, onClose, onSave, t, tr }) {
  const available = campaigns.filter((c) => c.is_active && !existingCampaignIds.includes(c.id));

  // Opening from a campaign card used to throw the choice away and show an
  // empty select. The campaign the member tapped is now preselected.
  const [campaignId, setCampaignId] = useState(initialCampaignId ? String(initialCampaignId) : '');
  const [amount, setAmount] = useState('');
  const [pledgeType, setPledgeType] = useState('annual');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const payTypes = [
    { value: 'annual',   label: tr('pledges_pay_full',    'Full amount at once',  'Kiasi chote kwa mara moja') },
    { value: 'monthly',  label: tr('pledges_pay_monthly', 'Monthly instalments',  'Kila mwezi') },
    { value: 'weekly',   label: tr('pledges_pay_weekly',  'Weekly instalments',   'Kila wiki') },
    { value: 'one_time', label: tr('pledges_pay_once',    'One-time gift',        'Zawadi ya mara moja') },
  ];

  const handleSave = async () => {
    if (!campaignId) return setError(tr('pledges_select_campaign', 'Select a campaign.', 'Chagua kampeni.'));
    if (!amount || Number(amount) <= 0) return setError(tr('pledges_valid_amount', 'Enter a valid amount.', 'Weka kiasi sahihi.'));
    setSaving(true);
    setError('');
    try {
      await onSave(Number(campaignId), {
        annual_amount: Number(amount),
        pledge_type: pledgeType,
        notes: notes.trim() || undefined,
      });
      onClose();
    } catch (e) {
      setError(
        e?.response?.data?.message ??
          tr('pledges_submit_error', 'Could not submit your pledge. Check your connection and try again.', 'Imeshindwa kutuma ahadi. Angalia mtandao kisha ujaribu tena.')
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal isOpen onClose={onClose} title={tr('pledges_make_pledge', 'Make a pledge', 'Toa ahadi')}>
      {available.length === 0 ? (
        <p className="text-center py-6" style={{ fontSize: '0.875rem', color: 'var(--text-secondary)' }}>
          {tr('pledges_already_subscribed', 'You are already subscribed to all active campaigns.', 'Umejisajili kwa kampeni zote zinazoendelea.')}
        </p>
      ) : (
        <div className="mp-page space-y-5" style={{ background: 'transparent', minHeight: 0 }}>
          {error && <div className="mp-notice" data-tone="danger" role="alert">{error}</div>}

          <div>
            <label className="mp-label" htmlFor="mp-campaign">{tr('pledges_campaign', 'Campaign', 'Kampeni')}</label>
            <select id="mp-campaign" value={campaignId} onChange={(e) => setCampaignId(e.target.value)} className="mp-input">
              <option value="">{tr('pledges_select', '— Select —', '— Chagua —')}</option>
              {available.map((c) => (
                <option key={c.id} value={c.id}>{c.name} ({c.year})</option>
              ))}
            </select>
          </div>

          <div>
            <label className="mp-label" htmlFor="mp-amount">{tr('pledges_amount_label', 'My pledge amount (TZS)', 'Kiasi cha ahadi yangu (TZS)')}</label>
            <input id="mp-amount" type="number" min="0" step="1000" inputMode="numeric" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="0" className="mp-input font-mono" />
          </div>

          <div>
            <label className="mp-label" htmlFor="mp-type">{tr('pledges_how_pay', 'How will I pay?', 'Nitalipaje?')}</label>
            <select id="mp-type" value={pledgeType} onChange={(e) => setPledgeType(e.target.value)} className="mp-input">
              {payTypes.map((pt) => <option key={pt.value} value={pt.value}>{pt.label}</option>)}
            </select>
          </div>

          <div>
            <label className="mp-label" htmlFor="mp-notes">{tr('pledges_note_label', 'Note (optional)', 'Maelezo (si lazima)')}</label>
            <textarea
              id="mp-notes" rows={2} value={notes} onChange={(e) => setNotes(e.target.value)}
              placeholder={tr('pledges_note_placeholder', 'Any note to church leaders…', 'Ujumbe kwa viongozi wa kanisa…')}
              className="mp-input" style={{ resize: 'none', height: 'auto' }}
            />
          </div>

          <p style={{ fontSize: '0.75rem', color: 'var(--text-tertiary)', lineHeight: 1.6 }}>
            {tr('pledges_approval_notice', 'Your pledge goes to church leaders for approval before it shows as active.', 'Ahadi yako itapelekwa kwa viongozi wa kanisa kwa idhini kabla ya kuanza kutumika.')}
          </p>

          <div className="flex justify-end items-center gap-3 pt-4" style={{ borderTop: '1px solid var(--border-subtle)' }}>
            <button onClick={onClose} className="mp-link" style={{ fontSize: '0.875rem', color: 'var(--text-secondary)' }}>
              {t('cancel')}
            </button>
            <button onClick={handleSave} disabled={saving} className="btn btn-primary" style={{ borderRadius: 99 }}>
              {saving
                ? tr('pledges_submitting', 'Sending…', 'Inatuma…')
                : tr('pledges_submit', 'Send pledge', 'Tuma ahadi')}
            </button>
          </div>
        </div>
      )}
    </Modal>
  );
}

// ─── Pledge card ──────────────────────────────────────────────────────────────

function Figure({ label, value, tone }) {
  return (
    <div>
      <p style={{ fontSize: '0.625rem', fontWeight: 700, letterSpacing: '0.08em', textTransform: 'uppercase', color: 'var(--text-tertiary)' }}>
        {label}
      </p>
      <p className="font-mono" style={{ fontSize: '0.875rem', fontWeight: 800, marginTop: 3, color: tone === 'success' ? 'var(--success)' : 'var(--text-primary)' }}>
        {value}
      </p>
    </div>
  );
}

function PledgeCard({ pledge, onViewPayments, onDelete, tr, lang }) {
  const paid = Number(pledge.total_paid ?? 0);
  const total = Number(pledge.annual_amount ?? 0);
  const balance = Number(pledge.balance_due ?? 0);
  const pct = total > 0 ? (paid / total) * 100 : 0;
  const state = approvalOf(pledge);

  const typeLabel = {
    annual:   tr('pledge_annual',   'Annual',   'Ya mwaka'),
    monthly:  tr('pledge_monthly',  'Monthly',  'Ya kila mwezi'),
    weekly:   tr('pledge_weekly',   'Weekly',   'Ya kila wiki'),
    one_time: tr('pledge_one_time', 'One-time', 'Ya mara moja'),
  }[pledge.pledge_type ?? 'annual'];

  return (
    <article className="mp-card" data-state={state}>
      <div className="p-5 space-y-4" style={{ paddingTop: 22 }}>
        <div className="flex items-start gap-4">
          <RingProgress pct={pct} />
          <div className="flex-1 min-w-0">
            <div className="flex items-start justify-between gap-2 flex-wrap">
              <div>
                <h3 className="font-display font-bold" style={{ fontSize: '1rem', color: 'var(--navy)', lineHeight: 1.2, letterSpacing: '-0.02em' }}>
                  {pledge.campaign_name}
                </h3>
                <p className="font-mono" style={{ fontSize: '0.6875rem', color: 'var(--text-tertiary)', marginTop: 3, letterSpacing: '0.06em' }}>
                  {pledge.campaign_year} · {typeLabel}
                </p>
              </div>
              <StatusPill status={state} tr={tr} />
            </div>
          </div>
        </div>

        {/* Figures — one hairline-ruled row, not three tinted boxes */}
        <div className="grid grid-cols-3 gap-4 py-3" style={{ borderTop: '1px solid var(--border-subtle)', borderBottom: '1px solid var(--border-subtle)' }}>
          <Figure label={tr('pledges_pledged', 'Pledged', 'Ahadi')} value={fmtMoney(total)} />
          <Figure label={tr('pledges_paid', 'Paid', 'Iliyolipwa')} value={fmtMoney(paid)} tone="success" />
          <Figure label={tr('pledges_balance', 'Balance', 'Salio')} value={fmtMoney(balance)} />
        </div>

        {state === 'rejected' && (
          <div className="mp-notice" data-tone="danger">
            {tr('pledges_rejected_notice', 'This pledge was not approved. Contact church leadership to find out why.', 'Ahadi hii haikuidhinishwa. Wasiliana na uongozi wa kanisa kujua sababu.')}
          </div>
        )}
        {state === 'pending' && (
          <div className="mp-notice" data-tone="pending">
            {tr('pledges_pending_notice', 'Waiting for approval from church leadership.', 'Inasubiri idhini ya uongozi wa kanisa.')}
          </div>
        )}

        {pledge.last_payment_date && (
          <p style={{ fontSize: '0.75rem', color: 'var(--text-tertiary)' }}>
            {tr('pledges_last_payment', 'Last payment:', 'Malipo ya mwisho:')} {fmtDate(pledge.last_payment_date, lang)}
          </p>
        )}

        <div className="flex items-center gap-3">
          <button onClick={() => onViewPayments(pledge)} className="mp-link">
            {tr('pledges_view_payments', 'View payments', 'Tazama malipo')} →
          </button>
          {state === 'pending' && (
            <button onClick={() => onDelete(pledge.pledge_id)} className="mp-danger-link">
              {tr('pledges_withdraw', 'Withdraw', 'Ondoa ahadi')}
            </button>
          )}
        </div>
      </div>
    </article>
  );
}

// ─── Available campaign card ──────────────────────────────────────────────────

function CampaignCard({ campaign, onPledge, tr }) {
  return (
    <article className="mp-card">
      <div className="p-5 space-y-3" style={{ paddingTop: 22 }}>
        <div>
          <h3 className="font-display font-bold" style={{ fontSize: '1rem', color: 'var(--navy)', letterSpacing: '-0.02em' }}>
            {campaign.name}
          </h3>
          <p className="font-mono" style={{ fontSize: '0.6875rem', color: 'var(--text-tertiary)', marginTop: 3, letterSpacing: '0.06em' }}>
            {campaign.year}{campaign.scope ? ` · ${campaign.scope}` : ''}
          </p>
        </div>

        {campaign.description && (
          <p style={{ fontSize: '0.8125rem', color: 'var(--text-secondary)', lineHeight: 1.7 }}>{campaign.description}</p>
        )}

        {campaign.target_amount && (
          <p style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>
            {tr('pledges_target', 'Campaign target', 'Lengo la kampeni')}:{' '}
            <strong className="font-mono" style={{ color: 'var(--text-primary)', fontWeight: 800 }}>{fmtMoney(campaign.target_amount)}</strong>
          </p>
        )}

        <button onClick={() => onPledge(campaign)} className="btn btn-primary" style={{ width: '100%', borderRadius: 99 }}>
          {tr('pledges_make_pledge', 'Make a pledge', 'Toa ahadi')}
        </button>
      </div>
    </article>
  );
}

// ─── Main page ────────────────────────────────────────────────────────────────

export default function MyPledgesPage() {
  const { user, lang } = useAuth();
  const { t } = useTranslation(lang);
  const tr = makeTr(t, lang);

  const [myPledges, setMyPledges] = useState([]);
  const [campaigns, setCampaigns] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [activeTab, setActiveTab] = useState('my');
  const [drawerPledge, setDrawerPledge] = useState(null);
  const [subscribeTo, setSubscribeTo] = useState(null); // a campaign, or null

  // ── Load ────────────────────────────────────────────────────────────────────
  // ⚠ user.id was read here with an empty dependency list, so the first render
  //   (user not yet resolved) could fetch for `undefined`. It now re-runs when
  //   the id arrives. The error text is set inline rather than closing over t.
  const userId = user?.id;

  const loadAll = useCallback(async () => {
    if (!userId) return;
    setLoading(true);
    setError('');
    try {
      const [pledgesRes, campaignsRes] = await Promise.all([
        pledgeApi.getMemberPledges(userId),
        pledgeApi.getCampaigns(),
      ]);
      setMyPledges(pledgesRes.data?.data ?? pledgesRes.data ?? []);
      setCampaigns(campaignsRes.data?.data ?? campaignsRes.data ?? []);
    } catch (e) {
      setError(
        e?.response?.data?.message ??
          (lang === 'sw' ? 'Imeshindwa kupakia ahadi zako.' : 'Could not load your pledges.')
      );
    } finally {
      setLoading(false);
    }
  }, [userId, lang]);

  useEffect(() => { loadAll(); }, [loadAll]);

  // ── Actions ─────────────────────────────────────────────────────────────────

  const handleSubscribe = async (campaignId, data) => {
    await pledgeApi.addMemberPledge(campaignId, { ...data, member_id: userId });
    await loadAll();
  };

  const handleDelete = async (pledgeId) => {
    if (!confirm(tr('pledges_withdraw_confirm', 'Withdraw this pledge?', 'Ondoa ahadi hii?'))) return;
    try {
      await pledgeApi.deleteMemberPledge(pledgeId);
      await loadAll();
    } catch (e) {
      alert(e?.response?.data?.message ?? tr('pledges_withdraw_error', 'Could not withdraw the pledge.', 'Imeshindwa kuondoa ahadi.'));
    }
  };

  // ── Derived ─────────────────────────────────────────────────────────────────

  const existingCampaignIds = myPledges.map((p) => Number(p.campaign_id));
  const availableCampaigns = campaigns.filter((c) => !existingCampaignIds.includes(c.id));

  const totalPledged = myPledges.reduce((s, p) => s + Number(p.annual_amount ?? 0), 0);
  const totalPaid = myPledges.reduce((s, p) => s + Number(p.total_paid ?? 0), 0);
  const activeCount = myPledges.filter((p) => approvalOf(p) === 'active').length;

  const tabs = [
    { key: 'my',        label: tr('pledges_my', 'My pledges', 'Ahadi zangu') + (myPledges.length ? ` (${myPledges.length})` : '') },
    { key: 'available', label: tr('pledges_available', 'Available', 'Zinazopatikana') + (availableCampaigns.length ? ` (${availableCampaigns.length})` : '') },
  ];

  return (
    <div className="mp-page">
      <style>{MP_CSS}</style>

      {/* ── Header: dark chrome, gold rail ───────────────────────────────── */}
      <header className="mp-head" style={{ paddingTop: 28, paddingBottom: 30, paddingLeft: 'clamp(22px, 4vw, 40px)', paddingRight: 'clamp(22px, 4vw, 40px)' }}>
        <div className="flex items-center gap-3" style={{ marginBottom: 12 }}>
          <div style={{ width: 24, height: 1, background: 'rgba(255,255,255,.3)' }} />
          <span style={{ fontSize: 10, fontWeight: 800, letterSpacing: '0.18em', textTransform: 'uppercase', color: 'rgba(255,255,255,.55)' }}>
            {tr('pledges_eyebrow', 'My giving', 'Mchango wangu')}
          </span>
        </div>
        <h1 className="font-display" style={{ fontSize: 'clamp(1.6rem, 4vw, 2.2rem)', fontWeight: 800, lineHeight: 1.05, letterSpacing: '-0.03em', color: 'var(--text-inverse)' }}>
          {tr('pledges_title', 'My Pledges', 'Ahadi Zangu')}
        </h1>
        <div style={{ width: 48, height: 3, background: 'var(--gold)', borderRadius: 2, margin: '14px 0' }} />
        <p style={{ fontSize: '0.875rem', color: 'rgba(255,255,255,.65)', lineHeight: 1.7, maxWidth: '44ch' }}>
          {tr('pledges_subtitle', 'Track your pledges and how much you have paid.', 'Fuatilia ahadi zako na kiasi ulicholipa.')}
        </p>
      </header>

      <div className="max-w-2xl mx-auto px-4 py-6 space-y-6" style={{ paddingBottom: 56 }}>
        {error && <div className="mp-notice" data-tone="danger" role="alert">{error}</div>}

        {/* Summary: one band, hairline dividers */}
        {!loading && myPledges.length > 0 && (
          <div className="mp-stats">
            {[
              { label: tr('pledges_active', 'Active', 'Zinazotumika'), value: activeCount },
              { label: tr('pledges_total_pledged', 'Total pledged', 'Jumla ya ahadi'), value: fmtMoney(totalPledged) },
              { label: tr('pledges_total_paid', 'Total paid', 'Jumla iliyolipwa'), value: fmtMoney(totalPaid), tone: 'success' },
            ].map((s) => (
              <div key={s.label} className="py-4 px-3 text-center">
                <p style={{ fontSize: '0.625rem', fontWeight: 700, letterSpacing: '0.08em', textTransform: 'uppercase', color: 'var(--text-tertiary)' }}>{s.label}</p>
                <p className="font-mono" style={{ fontSize: '0.9375rem', fontWeight: 800, marginTop: 4, color: s.tone === 'success' ? 'var(--success)' : 'var(--navy)' }}>
                  {s.value}
                </p>
              </div>
            ))}
          </div>
        )}

        {/* Tabs */}
        <div className="mp-tabs" role="tablist">
          {tabs.map((tab) => (
            <button key={tab.key} role="tab" aria-selected={activeTab === tab.key} onClick={() => setActiveTab(tab.key)} className="mp-tab">
              {tab.label}
            </button>
          ))}
        </div>

        {loading && (
          <div className="space-y-4" aria-busy="true">
            {[1, 2].map((i) => <div key={i} className="skeleton" style={{ height: 208, borderRadius: 12 }} />)}
          </div>
        )}

        {/* My pledges */}
        {!loading && activeTab === 'my' && (
          myPledges.length === 0 ? (
            <div className="text-center" style={{ padding: '56px 0' }}>
              <div style={{ width: 3, height: 28, background: 'var(--gold)', borderRadius: 2, margin: '0 auto 18px' }} />
              <p className="font-display font-bold" style={{ fontSize: '1.125rem', color: 'var(--navy)', letterSpacing: '-0.02em' }}>
                {tr('pledges_no_pledges', 'You have no pledges yet', 'Bado hujatoa ahadi')}
              </p>
              <p style={{ fontSize: '0.8125rem', color: 'var(--text-secondary)', margin: '6px auto 22px', maxWidth: '36ch', lineHeight: 1.7 }}>
                {tr('pledges_no_pledges_sub', 'Choose an active campaign and make your first pledge.', 'Chagua kampeni inayoendelea kisha utoe ahadi yako ya kwanza.')}
              </p>
              <button onClick={() => setActiveTab('available')} className="btn btn-primary" style={{ borderRadius: 99 }}>
                {tr('pledges_browse', 'See campaigns', 'Tazama kampeni')}
              </button>
            </div>
          ) : (
            <div className="space-y-4">
              {myPledges.map((pledge) => (
                <PledgeCard key={pledge.pledge_id} pledge={pledge} onViewPayments={setDrawerPledge} onDelete={handleDelete} tr={tr} lang={lang} />
              ))}
            </div>
          )
        )}

        {/* Available campaigns */}
        {!loading && activeTab === 'available' && (
          availableCampaigns.length === 0 ? (
            <p className="text-center" style={{ padding: '56px 0', fontSize: '0.875rem', color: 'var(--text-secondary)' }}>
              {campaigns.length === 0
                ? tr('pledges_no_campaigns', 'There are no active campaigns right now.', 'Hakuna kampeni zinazoendelea sasa hivi.')
                : tr('pledges_all_subscribed', 'You have pledged to every active campaign.', 'Umetoa ahadi kwa kampeni zote zinazoendelea.')}
            </p>
          ) : (
            <div className="space-y-4">
              <p style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', lineHeight: 1.7 }}>
                {tr('pledges_available_notice', 'Your pledge is sent to church leadership for approval.', 'Ahadi yako itapelekwa kwa uongozi wa kanisa kwa idhini.')}
              </p>
              {availableCampaigns.map((campaign) => (
                <CampaignCard key={campaign.id} campaign={campaign} onPledge={setSubscribeTo} tr={tr} />
              ))}
            </div>
          )
        )}
      </div>

      {drawerPledge && (
        <PaymentDrawer pledge={drawerPledge} onClose={() => setDrawerPledge(null)} t={t} tr={tr} lang={lang} />
      )}

      {subscribeTo && (
        <SubscribeModal
          campaigns={campaigns}
          existingCampaignIds={existingCampaignIds}
          initialCampaignId={subscribeTo.id}
          onClose={() => setSubscribeTo(null)}
          onSave={handleSubscribe}
          t={t}
          tr={tr}
        />
      )}
    </div>
  );
}