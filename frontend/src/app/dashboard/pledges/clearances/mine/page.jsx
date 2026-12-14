'use client';
/**
 * app/dashboard/pledges/clearances/mine/page.jsx
 * ──────────────────────────────────────────────
 * What this elder has submitted, and what became of it.
 * Ref: BSS-KKKT-2026-004
 *
 * Still no member details — the elder sees the ahadi number they typed, the
 * pledge, the amount and the outcome. The server scopes this to
 * recorded_by = the caller, so one elder cannot read another's submissions.
 *
 * This screen exists so a rejection is visible to the person who recorded it.
 * Without it an elder has no way to learn that Fedha refused an entry, and
 * the money quietly goes missing from the books.
 *
 * ── Visual language: same as the entry screen next door ─────────────────────
 * Dark header band with the gold rail, a white working card on the parchment
 * page, the ahadi number large and in mono, money and dates in mono, tabs as an
 * underline with a gold rail. All additions are in ML_CSS (ml- prefix) and use
 * CSS variables only; inline styles stay layout-only. A hex literal here is a
 * bug.
 *
 * ⚠ A REFUSAL IS THE ONE ROW THAT MUST NOT BE MISSED. It carries a danger rail
 *   down its leading edge and the reason sits in the danger colour, so an elder
 *   scanning the Refused tab sees the reason before anything else. Colour is
 *   not the only signal — the status badge and the word "Refused" are still
 *   there.
 */

import { useState, useEffect, useCallback } from 'react';
import Link from 'next/link';
import { useAuth } from '../../../../../hooks/useAuth';
import { useTranslation } from '../../../../../lib/i18n';
import { clearanceApi } from '../../../../../lib/api';

const money = (n) =>
  new Intl.NumberFormat('en-TZ', { maximumFractionDigits: 0 }).format(Number(n || 0));

const dateFmt = (d) => {
  if (!d) return '—';
  const dt = new Date(d);
  return Number.isNaN(dt.getTime()) ? String(d).slice(0, 10) : dt.toISOString().slice(0, 10);
};

const STATUS = {
  pending_confirmation: { badge: 'badge-warning', sw: 'Inasubiri idhini', en: 'Awaiting approval' },
  confirmed:            { badge: 'badge-success', sw: 'Imeidhinishwa',    en: 'Approved' },
  rejected:             { badge: 'badge-danger',  sw: 'Imekataliwa',      en: 'Refused' },
};

const TABS = ['pending_confirmation', 'confirmed', 'rejected'];

// Variables only. Hover and focus live here, not in onMouse* handlers.
const ML_CSS = `
  .ml-page { background: var(--surface-page); min-height: 100%; }

  /* Header band — dark chrome, gold rail */
  .ml-head { position: relative; overflow: hidden; background: var(--navy-dark); }
  .ml-head::before {
    content: ''; position: absolute; left: 0; top: 0; bottom: 0; width: 4px;
    background: linear-gradient(to bottom, var(--gold), var(--gold-dark));
  }

  /* The working card carries the gold top edge */
  .ml-card { position: relative; overflow: hidden; }
  .ml-card::before {
    content: ''; position: absolute; left: 0; right: 0; top: 0; height: 3px; background: var(--gold);
  }

  /* Tabs — underline with a gold rail, overriding the global .tab look */
  .ml-tabs { display: flex; gap: 4px; border-bottom: 1px solid var(--border-default); }
  .ml-tabs .tab {
    flex: 1; padding: 10px 6px; font-size: 0.875rem; font-weight: 600; background: none; border: none;
    border-radius: 0; border-bottom: 2px solid transparent; margin-bottom: -1px; cursor: pointer;
    color: var(--text-tertiary);
    transition: color var(--dur-fast) var(--ease-default), border-color var(--dur-fast) var(--ease-default);
  }
  .ml-tabs .tab:hover { color: var(--text-primary); }
  .ml-tabs .tab[aria-selected='true'] { color: var(--navy); border-bottom-color: var(--gold); box-shadow: none; background: none; }

  /* Ahadi number */
  .ml-ahadi { font-size: 1.0625rem; font-weight: 800; letter-spacing: 0.04em; color: var(--navy); white-space: nowrap; }

  /* A refused row: danger rail on its leading edge + reason in danger colour */
  .ml-row[data-status='rejected'] > td:first-child { box-shadow: inset 3px 0 0 var(--danger); }
  .ml-reason { color: var(--danger); font-weight: 600; }

  .ml-total { font-size: 1.125rem; font-weight: 800; letter-spacing: -0.01em; color: var(--navy); }

  .ml-page :is(button, a):focus-visible { outline: 2px solid var(--gold); outline-offset: 2px; }

  @media (prefers-reduced-motion: reduce) {
    .ml-page *, .ml-page *::before, .ml-page *::after { transition-duration: .01ms !important; }
  }
`;

export default function MyClearancesPage() {
  const { lang, access } = useAuth();
  const { t } = useTranslation(lang);
  const sw = lang !== 'en';

  const [tab, setTab]        = useState('pending_confirmation');
  const [rows, setRows]      = useState([]);
  const [loading, setLoading]= useState(true);
  const [error, setError]    = useState('');

  const canRead = access.loaded && access.can('uwakili', 'read');

  const load = useCallback(async (status) => {
    setLoading(true);
    setError('');
    try {
      const res = await clearanceApi.mine({ status, limit: 200 });
      setRows(res.data?.data ?? []);
    } catch (err) {
      setError(err.message || (sw ? 'Imeshindikana kupakia.' : 'Could not load.'));
    } finally {
      setLoading(false);
    }
  }, [sw]);

  useEffect(() => { if (canRead) load(tab); }, [canRead, tab, load]);

  if (!access.loaded) {
    return <div className="card"><div className="card-body">{sw ? 'Inapakia…' : 'Loading…'}</div></div>;
  }
  if (!canRead) {
    return (
      <div className="banner banner-danger">
        {sw ? 'Hauna ruhusa ya kuona ukurasa huu.' : 'You do not have access to this page.'}
      </div>
    );
  }

  const total = rows.reduce((s, r) => s + Number(r.amount || 0), 0);

  return (
    <div className="ml-page">
      <style>{ML_CSS}</style>

      {/* ── heading: dark chrome, gold rail ─────────────────────────────── */}
      <header
        className="ml-head"
        style={{
          paddingTop: 28, paddingBottom: 30,
          paddingLeft: 'clamp(22px, 4vw, 40px)', paddingRight: 'clamp(22px, 4vw, 40px)',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 12 }}>
          <div style={{ width: 24, height: 1, background: 'rgba(255,255,255,.3)' }} />
          <span style={{ fontSize: 10, fontWeight: 800, letterSpacing: '0.18em', textTransform: 'uppercase', color: 'rgba(255,255,255,.55)' }}>
            {sw ? 'Uwakili' : 'Stewardship'}
          </span>
        </div>
        <h1
          className="font-display"
          style={{ fontSize: 'clamp(1.6rem, 4vw, 2.2rem)', fontWeight: 800, lineHeight: 1.05, letterSpacing: '-0.03em', color: 'var(--text-inverse)' }}
        >
          {sw ? 'Maombi Yangu ya Malipo' : 'My Submitted Clearances'}
        </h1>
        <div style={{ width: 48, height: 3, background: 'var(--gold)', borderRadius: 2, margin: '14px 0' }} />
        <p style={{ fontSize: '0.875rem', color: 'rgba(255,255,255,.65)', lineHeight: 1.7, maxWidth: '58ch' }}>
          {sw
            ? 'Malipo uliyoingiza na hali yake.'
            : 'The clearances you recorded, and where each one stands.'}
        </p>
      </header>

      <div
        style={{
          display: 'flex', flexDirection: 'column', gap: '1.25rem',
          maxWidth: '72rem', margin: '0 auto',
          padding: '1.5rem 1rem 3.5rem',
        }}
      >
        <div className="ml-tabs" role="tablist">
          {TABS.map((s) => (
            <button
              key={s}
              type="button"
              role="tab"
              aria-selected={tab === s}
              className={`tab ${tab === s ? 'tab-active' : ''}`}
              onClick={() => setTab(s)}
            >
              {sw ? STATUS[s].sw : STATUS[s].en}
            </button>
          ))}
        </div>

        {error && <div className="banner banner-danger" role="alert">{error}</div>}

        {loading ? (
          <div className="card" aria-busy="true"><div className="card-body">{sw ? 'Inapakia…' : 'Loading…'}</div></div>
        ) : rows.length === 0 ? (
          <div className="empty-state">
            <div style={{ width: 3, height: 28, background: 'var(--gold)', borderRadius: 2, margin: '0 auto 16px' }} />
            <div className="empty-state-title">
              {sw ? 'Hakuna kitu hapa' : 'Nothing here'}
            </div>
            <div className="empty-state-body">
              {tab === 'pending_confirmation'
                ? (sw ? 'Hakuna maombi yanayosubiri idhini.' : 'No submissions are awaiting approval.')
                : (sw ? 'Hakuna rekodi katika hali hii.' : 'No records with this status.')}
            </div>
            <div className="empty-state-actions">
              <Link href="/dashboard/pledges/clearances" className="btn btn-primary btn-sm" style={{ borderRadius: 99 }}>
                {sw ? 'Ingiza malipo' : 'Record a clearance'}
              </Link>
            </div>
          </div>
        ) : (
          <div className="card ml-card">
            <div className="table-wrap" style={{ overflowX: 'auto' }}>
              <table className="data-table">
                <thead>
                  <tr>
                    <th>{sw ? 'Namba ya ahadi' : 'Ahadi no.'}</th>
                    <th>{sw ? 'Ahadi' : 'Pledge'}</th>
                    <th style={{ textAlign: 'right' }}>{sw ? 'Kiasi' : 'Amount'}</th>
                    <th>{sw ? 'Tarehe' : 'Date'}</th>
                    <th>{sw ? 'Hali' : 'Status'}</th>
                    <th>{sw ? 'Maelezo' : 'Note'}</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => {
                    const st = STATUS[r.status] || { badge: 'badge-neutral', sw: r.status, en: r.status };
                    return (
                      <tr key={r.id} className="ml-row" data-status={r.status}>
                        <td className="font-mono ml-ahadi" style={{ fontVariantNumeric: 'tabular-nums' }}>
                          {r.ahadi_number || '—'}
                        </td>
                        <td>
                          {r.campaign_name || '—'}
                          <span className="text-muted font-mono"> · {r.pledge_year}</span>
                        </td>
                        <td className="font-mono" style={{ textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>
                          {money(r.amount)}
                        </td>
                        <td className="font-mono" style={{ whiteSpace: 'nowrap' }}>{dateFmt(r.payment_date)}</td>
                        <td><span className={`badge ${st.badge}`}>{sw ? st.sw : st.en}</span></td>
                        <td>
                          {r.status === 'rejected'
                            ? (r.rejection_reason
                                ? <span className="ml-reason">{r.rejection_reason}</span>
                                : <span className="text-muted">{sw ? 'Hakuna sababu' : 'No reason given'}</span>)
                            : <span className="text-muted">—</span>}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <div className="card-footer" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem' }}>
              <span className="text-muted">
                <span className="font-mono">{rows.length}</span> {sw ? 'rekodi' : 'records'}
              </span>
              <span className="font-mono ml-total" style={{ fontVariantNumeric: 'tabular-nums' }}>
                {money(total)} <span className="text-muted" style={{ fontSize: '0.8125rem', fontWeight: 600 }}>TZS</span>
              </span>
            </div>
          </div>
        )}

        <div>
          <Link href="/dashboard/pledges/clearances" className="btn btn-ghost btn-sm">
            {sw ? '← Ingiza malipo mapya' : '← Record new clearances'}
          </Link>
        </div>
      </div>
    </div>
  );
}