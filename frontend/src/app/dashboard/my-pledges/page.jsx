'use client';
/**
 * /app/dashboard/my-pledges/page.jsx
 * ────────────────────────────────────
 * Member self-service Pledges page.
 *
 * ── Layout: one tab per year ────────────────────────────────────────────────
 * The page used to have two tabs, "My pledges" and "Available", mixing every
 * year together. It is now organised by YEAR: one tab for each year the
 * member's pledges or the open campaigns belong to. Inside a year tab the
 * member sees, in order:
 *
 *   1. that year's summary strip (active, pledged, paid)
 *   2. their pledges for that year
 *   3. the campaigns of that year they have not pledged to
 *
 * The page opens on next year from October (the parish opens next year's
 * pledges then, and members commit for it on their profile — the same rule as
 * commitmentYear() there), otherwise on the current year, and falls back to
 * the newest year that has anything in it. Years come from the data, so there
 * is never an empty tab.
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
 *   different states at once. `kindOf()` below picks one value. If the API
 *   really means two different things by those fields, split them again — but
 *   name them differently.
 *
 * ⚠ THE API IMPORT CHANGED. This file imported pledgeApi from lib/pledgeApi,
 *   which BSS-KKKT-2026-030 retired: pledgeApi now lives in lib/api.js, on the
 *   same axios instance as everything else, so a 401 clears the session by
 *   one set of rules. If lib/pledgeApi.js still exists it is a second copy
 *   that can drift; delete it once nothing imports it.
 *
 * ⚠ PLACEHOLDERS AND STAGED FIGURES (BSS-KKKT-2026-010 / -009).
 *   Every numbered member holds a placeholder row in every church-wide
 *   campaign: annual_amount 0, is_placeholder 1. They are subscriptions, not
 *   pledges, so they are drawn as "not committed yet" with a pointer to the
 *   profile screen, where the amount is stated. A row carrying a
 *   staged_amount is a figure waiting for Fedha na Mipango, and shows that
 *   figure with the awaiting label. This assumes getMemberPledges returns
 *   is_placeholder and staged_amount (they come from v_pledge_summary); if it
 *   does not, those rows simply render as ordinary pledges of zero.
 */

import { useState, useEffect, useCallback, useMemo } from 'react';
import { pledgeApi } from '../../../lib/api';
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

/**
 * The year a pledge or a campaign belongs to. The API spells it differently
 * depending on the endpoint (campaign_year on the pledge view, pledge_year on
 * a campaign, year on older responses), so one place reads all three.
 */
const pledgeYearOf   = (p) => Number(p.campaign_year ?? p.pledge_year ?? p.year);
const campaignYearOf = (c) => Number(c.pledge_year ?? c.year);

/**
 * The year the page opens on when it has anything for it. From October the
 * parish opens next year's pledges, so that is where a member's commitments
 * are; before October it is the current year.
 */
function defaultPledgeYear(now = new Date()) {
  return now.getMonth() >= 9 ? now.getFullYear() + 1 : now.getFullYear();
}

/**
 * The ONE state of a pledge row:
 *   'rejected' | 'pending'   the approval workflow (member self-pledge)
 *   'awaiting'               a staged figure waiting for Fedha na Mipango
 *   'open'                   a placeholder: subscribed, nothing committed
 *   'active'                 a real, stated pledge
 */
const kindOf = (p) => {
  const approval = p.pledge_status ?? p.status ?? 'active';
  if (approval === 'rejected' || approval === 'pending') return approval;
  if (p.staged_amount !== null && p.staged_amount !== undefined) return 'awaiting';
  if (Number(p.is_placeholder) === 1) return 'open';
  return 'active';
};

/** The amount a card should show: the staged figure while it awaits a decision. */
const amountOf = (p) =>
  kindOf(p) === 'awaiting' ? Number(p.staged_amount ?? 0) : Number(p.annual_amount ?? 0);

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
  .mp-card[data-state='open']::before     { background: var(--border-strong); }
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
  .mp-pill[data-state='open']     { color: var(--text-secondary); background: var(--border-subtle); border-color: var(--border-default); }

  .mp-notice { font-size: 0.75rem; line-height: 1.6; padding: 9px 12px; border-radius: 8px; border: 1px solid transparent; }
  .mp-notice[data-tone='pending'] { color: var(--text-primary); background: color-mix(in srgb, var(--warning) 10%, transparent); border-color: color-mix(in srgb, var(--warning) 30%, transparent); }
  .mp-notice[data-tone='danger']  { color: var(--danger);       background: var(--danger-bg);                                    border-color: color-mix(in srgb, var(--danger) 25%, transparent); }
  .mp-notice[data-tone='plain']   { color: var(--text-secondary); background: var(--border-subtle); border-color: var(--border-default); }

  /* Stat strip — one band, hairline dividers, no boxes */
  .mp-stats { display: grid; grid-template-columns: repeat(3, 1fr); border-top: 1px solid var(--border-default); border-bottom: 1px solid var(--border-default); }
  .mp-stats > div + div { border-left: 1px solid var(--border-default); }

  /* Year tabs — underline with a gold rail. Scrolls sideways when there are
     more years than fit, rather than squeezing them. */
  .mp-tabs { display: flex; gap: 4px; border-bottom: 1px solid var(--border-default); overflow-x: auto; scrollbar-width: none; }
  .mp-tabs::-webkit-scrollbar { display: none; }
  .mp-tab {
    flex: 1 0 auto; min-width: 84px; padding: 10px 14px; font-size: 0.9375rem; font-weight: 700; background: none; border: none; cursor: pointer;
    color: var(--text-tertiary); border-bottom: 2px solid transparent; margin-bottom: -1px; white-space: nowrap;
    transition: color var(--dur-fast) var(--ease-default), border-color var(--dur-fast) var(--ease-default);
  }
  .mp-tab:hover { color: var(--text-primary); }
  .mp-tab[aria-selected='true'] { color: var(--navy); border-bottom-color: var(--gold); }
  .mp-tab-count { margin-left: 6px; font-size: 0.6875rem; font-weight: 700; color: var(--text-tertiary); }
  .mp-tab[aria-selected='true'] .mp-tab-count { color: var(--gold-dark); }

  /* Section heading inside a year tab */
  .mp-section { font-size: 0.6875rem; font-weight: 700; letter-spacing: 0.08em; text-transform: uppercase; color: var(--text-tertiary); }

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

function StatusPill({ kind, tr }) {
  const label =
    kind === 'pending'  ? tr('pledges_status_pending',  'Awaiting approval', 'Inasubiri idhini')
    : kind === 'awaiting' ? tr('pledges_status_awaiting', 'Awaiting authorisation', 'Inasubiri idhini ya Fedha')
    : kind === 'rejected' ? tr('pledges_status_rejected', 'Rejected', 'Imekataliwa')
    : kind === 'open'     ? tr('pledges_status_open', 'Not committed yet', 'Bado hujaweka')
    : tr('active', 'Active', 'Inatumika');

  // 'awaiting' shares the amber of 'pending'; both mean "someone has to decide".
  const state = kind === 'awaiting' ? 'pending' : kind;
  return <span className="mp-pill" data-state={state}>{label}</span>;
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
          e?.message ??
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
                <option key={c.id} value={c.id}>{c.name} ({campaignYearOf(c)})</option>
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
  const kind = kindOf(pledge);
  const paid = Number(pledge.total_paid ?? 0);
  const total = amountOf(pledge);
  const balance = Number(pledge.balance_due ?? 0);
  // A staged figure has not been authorised, so nothing counts against it yet.
  const pct = kind === 'active' && total > 0 ? (paid / total) * 100 : 0;

  const typeLabel = {
    annual:   tr('pledge_annual',   'Annual',   'Ya mwaka'),
    monthly:  tr('pledge_monthly',  'Monthly',  'Ya kila mwezi'),
    weekly:   tr('pledge_weekly',   'Weekly',   'Ya kila wiki'),
    one_time: tr('pledge_one_time', 'One-time', 'Ya mara moja'),
  }[pledge.pledge_type ?? 'annual'];

  // The card's own rail: a staged figure reads as pending.
  const cardState = kind === 'awaiting' ? 'pending' : kind;

  return (
    <article className="mp-card" data-state={cardState}>
      <div className="p-5 space-y-4" style={{ paddingTop: 22 }}>
        <div className="flex items-start gap-4">
          {kind !== 'open' && <RingProgress pct={pct} />}
          <div className="flex-1 min-w-0">
            <div className="flex items-start justify-between gap-2 flex-wrap">
              <div>
                <h3 className="font-display font-bold" style={{ fontSize: '1rem', color: 'var(--navy)', lineHeight: 1.2, letterSpacing: '-0.02em' }}>
                  {pledge.campaign_name}
                </h3>
                <p className="font-mono" style={{ fontSize: '0.6875rem', color: 'var(--text-tertiary)', marginTop: 3, letterSpacing: '0.06em' }}>
                  {pledgeYearOf(pledge)} · {typeLabel}
                </p>
              </div>
              <StatusPill kind={kind} tr={tr} />
            </div>
          </div>
        </div>

        {/* Figures — one hairline-ruled row, not three tinted boxes. Hidden for
            a placeholder: three zeros would read as "pledged nothing". */}
        {kind !== 'open' && (
          <div className="grid grid-cols-3 gap-4 py-3" style={{ borderTop: '1px solid var(--border-subtle)', borderBottom: '1px solid var(--border-subtle)' }}>
            <Figure label={tr('pledges_pledged', 'Pledged', 'Ahadi')} value={fmtMoney(total)} />
            <Figure label={tr('pledges_paid', 'Paid', 'Iliyotolewa')} value={fmtMoney(paid)} tone="success" />
            <Figure label={tr('pledges_balance', 'Balance', 'Salio')} value={fmtMoney(kind === 'awaiting' ? total : balance)} />
          </div>
        )}

        {kind === 'open' && (
          <div className="mp-notice" data-tone="plain">
            {tr('pledges_open_notice', 'You have not committed an amount yet. Set it in Essential information on your profile.', 'Bado hujaweka kiasi. Kiweke kwenye Taarifa Muhimu katika wasifu wako.')}{' '}
            <a href="/dashboard/profile" className="mp-link" style={{ fontSize: '0.75rem' }}>
              {tr('pledges_open_profile', 'Open profile', 'Fungua wasifu')} →
            </a>
          </div>
        )}
        {kind === 'rejected' && (
          <div className="mp-notice" data-tone="danger">
            {tr('pledges_rejected_notice', 'This pledge was not approved. Contact church leadership to find out why.', 'Ahadi hii haikuidhinishwa. Wasiliana na uongozi wa kanisa kujua sababu.')}
          </div>
        )}
        {(kind === 'pending' || kind === 'awaiting') && (
          <div className="mp-notice" data-tone="pending">
            {tr('pledges_pending_notice', 'Waiting for approval from church leadership.', 'Inasubiri idhini ya uongozi wa kanisa.')}
          </div>
        )}

        {pledge.last_payment_date && (
          <p style={{ fontSize: '0.75rem', color: 'var(--text-tertiary)' }}>
            {tr('pledges_last_payment', 'Last payment:', 'Malipo ya mwisho:')} {fmtDate(pledge.last_payment_date, lang)}
          </p>
        )}

        {kind !== 'open' && (
          <div className="flex items-center gap-3">
            <button onClick={() => onViewPayments(pledge)} className="mp-link">
              {tr('pledges_view_payments', 'View payments', 'Tazama malipo')} →
            </button>
            {kind === 'pending' && (
              <button onClick={() => onDelete(pledge.pledge_id)} className="mp-danger-link">
                {tr('pledges_withdraw', 'Withdraw', 'Ondoa ahadi')}
              </button>
            )}
          </div>
        )}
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
            {campaignYearOf(campaign)}{campaign.scope ? ` · ${campaign.scope}` : ''}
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

  // null = not chosen yet; the default is derived below, not set in an effect,
  // so there is no first frame on the wrong year.
  const [yearChoice, setYearChoice] = useState(null);
  const [defaultYear] = useState(() => defaultPledgeYear());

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

  const existingCampaignIds = useMemo(
    () => myPledges.map((p) => Number(p.campaign_id)),
    [myPledges],
  );

  /** Campaigns the member has no row in yet. */
  const availableCampaigns = useMemo(
    () => campaigns.filter((c) => !existingCampaignIds.includes(Number(c.id))),
    [campaigns, existingCampaignIds],
  );

  /**
   * Every year with anything in it — a pledge or an open campaign — oldest
   * first, so the tabs read left to right in time order.
   */
  const years = useMemo(() => {
    const set = new Set();
    myPledges.forEach((p) => { const y = pledgeYearOf(p); if (Number.isFinite(y)) set.add(y); });
    availableCampaigns.forEach((c) => { const y = campaignYearOf(c); if (Number.isFinite(y)) set.add(y); });
    return [...set].sort((a, b) => a - b);
  }, [myPledges, availableCampaigns]);

  /**
   * The year in force: the member's choice if it still exists, else the
   * default (next year from October), else the calendar year, else the newest
   * year that has anything. null only when there is nothing at all.
   */
  const selectedYear = useMemo(() => {
    if (yearChoice !== null && years.includes(yearChoice)) return yearChoice;
    if (years.includes(defaultYear)) return defaultYear;
    const calendarYear = new Date().getFullYear();
    if (years.includes(calendarYear)) return calendarYear;
    return years.length ? years[years.length - 1] : null;
  }, [yearChoice, years, defaultYear]);

  // What the selected year holds.
  const yearPledges = useMemo(
    () => myPledges
      .filter((p) => pledgeYearOf(p) === selectedYear)
      // Committed pledges first, uncommitted placeholders last.
      .sort((a, b) => (kindOf(a) === 'open') - (kindOf(b) === 'open')),
    [myPledges, selectedYear],
  );
  const yearCampaigns = useMemo(
    () => availableCampaigns.filter((c) => campaignYearOf(c) === selectedYear),
    [availableCampaigns, selectedYear],
  );

  /** How many real pledges each year holds, for the tab badge. */
  const countFor = (y) =>
    myPledges.filter((p) => pledgeYearOf(p) === y && kindOf(p) !== 'open').length;

  const activeCount = yearPledges.filter((p) => kindOf(p) === 'active').length;
  const totalPledged = yearPledges
    .filter((p) => kindOf(p) === 'active')
    .reduce((s, p) => s + Number(p.annual_amount ?? 0), 0);
  const totalPaid = yearPledges.reduce((s, p) => s + Number(p.total_paid ?? 0), 0);
  const showStats = yearPledges.some((p) => kindOf(p) !== 'open');

  const nothingAtAll = !loading && years.length === 0;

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

        {/* Year tabs — one per year that has anything in it */}
        {!loading && years.length > 0 && (
          <div className="mp-tabs" role="tablist" aria-label={tr('pledges_year', 'Year', 'Mwaka')}>
            {years.map((y) => {
              const n = countFor(y);
              return (
                <button
                  key={y}
                  role="tab"
                  aria-selected={selectedYear === y}
                  onClick={() => setYearChoice(y)}
                  className="mp-tab"
                >
                  {y}
                  {n > 0 && <span className="mp-tab-count">{n}</span>}
                </button>
              );
            })}
          </div>
        )}

        {loading && (
          <div className="space-y-4" aria-busy="true">
            {[1, 2].map((i) => <div key={i} className="skeleton" style={{ height: 208, borderRadius: 12 }} />)}
          </div>
        )}

        {/* Nothing at all: no pledges and no open campaigns in any year */}
        {nothingAtAll && (
          <div className="text-center" style={{ padding: '56px 0' }}>
            <div style={{ width: 3, height: 28, background: 'var(--gold)', borderRadius: 2, margin: '0 auto 18px' }} />
            <p className="font-display font-bold" style={{ fontSize: '1.125rem', color: 'var(--navy)', letterSpacing: '-0.02em' }}>
              {tr('pledges_no_pledges', 'You have no pledges yet', 'Bado hujatoa ahadi')}
            </p>
            <p style={{ fontSize: '0.8125rem', color: 'var(--text-secondary)', margin: '6px auto 0', maxWidth: '36ch', lineHeight: 1.7 }}>
              {tr('pledges_no_campaigns', 'There are no active campaigns right now.', 'Hakuna kampeni zinazoendelea sasa hivi.')}
            </p>
          </div>
        )}

        {/* The selected year */}
        {!loading && selectedYear !== null && (
          <>
            {/* Summary: one band, hairline dividers */}
            {showStats && (
              <div className="mp-stats">
                {[
                  { label: tr('pledges_active', 'Active', 'Zinazotumika'), value: activeCount },
                  { label: tr('pledges_total_pledged', 'Total pledged', 'Jumla ya ahadi'), value: fmtMoney(totalPledged) },
                  { label: tr('pledges_total_paid', 'Total paid', 'Jumla iliyotolewa'), value: fmtMoney(totalPaid), tone: 'success' },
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

            {/* My pledges for the year */}
            {yearPledges.length > 0 && (
              <section className="space-y-4" aria-label={tr('pledges_my', 'My pledges', 'Ahadi zangu')}>
                <h2 className="mp-section">{tr('pledges_my', 'My pledges', 'Ahadi zangu')}</h2>
                {yearPledges.map((pledge) => (
                  <PledgeCard
                    key={pledge.pledge_id}
                    pledge={pledge}
                    onViewPayments={setDrawerPledge}
                    onDelete={handleDelete}
                    tr={tr}
                    lang={lang}
                  />
                ))}
              </section>
            )}

            {/* Campaigns of the year the member has not pledged to */}
            {yearCampaigns.length > 0 && (
              <section className="space-y-4" aria-label={tr('pledges_available', 'Available', 'Zinazopatikana')}>
                <h2 className="mp-section">{tr('pledges_available', 'Available', 'Zinazopatikana')}</h2>
                <p style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', lineHeight: 1.7 }}>
                  {tr('pledges_available_notice', 'Your pledge is sent to church leadership for approval.', 'Ahadi yako itapelekwa kwa uongozi wa kanisa kwa idhini.')}
                </p>
                {yearCampaigns.map((campaign) => (
                  <CampaignCard key={campaign.id} campaign={campaign} onPledge={setSubscribeTo} tr={tr} />
                ))}
              </section>
            )}
          </>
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