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
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
      <div>
        <h1 className="page-title">{sw ? 'Maombi Yangu ya Malipo' : 'My Submitted Clearances'}</h1>
        <p className="page-subtitle">
          {sw
            ? 'Malipo uliyoingiza na hali yake.'
            : 'The clearances you recorded, and where each one stands.'}
        </p>
      </div>

      <div className="tabs" role="tablist">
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

      {error && <div className="banner banner-danger">{error}</div>}

      {loading ? (
        <div className="card"><div className="card-body">{sw ? 'Inapakia…' : 'Loading…'}</div></div>
      ) : rows.length === 0 ? (
        <div className="empty-state">
          <div className="empty-state-title">
            {sw ? 'Hakuna kitu hapa' : 'Nothing here'}
          </div>
          <div className="empty-state-body">
            {tab === 'pending_confirmation'
              ? (sw ? 'Hakuna maombi yanayosubiri idhini.' : 'No submissions are awaiting approval.')
              : (sw ? 'Hakuna rekodi katika hali hii.' : 'No records with this status.')}
          </div>
          <div className="empty-state-actions">
            <Link href="/dashboard/pledges/clearances" className="btn btn-primary btn-sm">
              {sw ? 'Ingiza malipo' : 'Record a clearance'}
            </Link>
          </div>
        </div>
      ) : (
        <div className="card">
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
                    <tr key={r.id}>
                      <td style={{ fontVariantNumeric: 'tabular-nums', fontWeight: 600 }}>
                        {r.ahadi_number || '—'}
                      </td>
                      <td>
                        {r.campaign_name || '—'}
                        <span className="text-muted"> · {r.pledge_year}</span>
                      </td>
                      <td style={{ textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>
                        {money(r.amount)}
                      </td>
                      <td style={{ whiteSpace: 'nowrap' }}>{dateFmt(r.payment_date)}</td>
                      <td><span className={`badge ${st.badge}`}>{sw ? st.sw : st.en}</span></td>
                      <td>
                        {r.status === 'rejected'
                          ? (r.rejection_reason || <span className="text-muted">{sw ? 'Hakuna sababu' : 'No reason given'}</span>)
                          : <span className="text-muted">—</span>}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div className="card-footer" style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.5rem' }}>
            <span className="text-muted">{rows.length} {sw ? 'rekodi' : 'records'}</span>
            <span style={{ fontVariantNumeric: 'tabular-nums', fontWeight: 600 }}>
              {money(total)} <span className="text-muted">TZS</span>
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
  );
}