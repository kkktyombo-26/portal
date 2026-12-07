'use client';
/**
 * app/dashboard/pledges/clearances/approve/page.jsx
 * ─────────────────────────────────────────────────
 * Fedha na Mipango screen — authorise or refuse elder-recorded clearances.
 * Ref: BSS-KKKT-2026-004
 *
 * WHO REACHES THIS SCREEN
 * The parish asked for Fedha na Mipango ALONE. Not the Treasurer, not the
 * Accountant — both hold sadaka:full and neither holds uwakili, so neither
 * gets here, and the server refuses them at /clearances/approve as well as
 * through the older /pledges/payments/:id route. The gate below is
 * access.can('uwakili','delete'); super_admin passes it by ALL ACCESS.
 *
 * WHY THIS SCREEN *DOES* SHOW NAMES
 * The elder's entry screen withholds them by parish rule. An approver is in a
 * different position: authorising money against the wrong member is the error
 * this step exists to catch, so the queue shows the member and the jumuiya.
 * admin:fedha already holds member read at the basic tier, so this adds no
 * access — it just puts it where the decision is made.
 *
 * Approval is what makes the money count. Until a row is confirmed here,
 * member_pledges.is_fulfilled and every total ignore it.
 *
 * Styling policy: globals.css classes and CSS variables. Inline styles are
 * LAYOUT ONLY. A hex literal in this file is a bug.
 */

import { useState, useEffect, useMemo, useCallback } from 'react';
import { useAuth } from '../../../../../hooks/useAuth';
import { useTranslation } from '../../../../../lib/i18n';
import { clearanceApi, CLEARANCE_DECIDE_MAX } from '../../../../../lib/api';

const money = (n) =>
  new Intl.NumberFormat('en-TZ', { maximumFractionDigits: 0 }).format(Number(n || 0));

const dateFmt = (d) => {
  if (!d) return '—';
  const dt = new Date(d);
  return Number.isNaN(dt.getTime()) ? String(d).slice(0, 10) : dt.toISOString().slice(0, 10);
};

const METHOD_LABEL = {
  cash:          { sw: 'Taslimu', en: 'Cash' },
  mobile_money:  { sw: 'Simu',    en: 'Mobile' },
  bank_transfer: { sw: 'Benki',   en: 'Bank' },
  cheque:        { sw: 'Hundi',   en: 'Cheque' },
};

export default function ClearanceApprovalPage() {
  const { lang, access } = useAuth();
  const { t } = useTranslation(lang);
  const sw = lang !== 'en';

  const [rows, setRows]       = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError]     = useState('');
  const [selected, setSelected] = useState(() => new Set());
  const [busy, setBusy]       = useState(false);
  const [notice, setNotice]   = useState(null);

  // Refusing without a reason leaves the elder guessing, so the UI asks for
  // one. The server treats it as optional; this is a local courtesy, not a
  // rule to enforce server-side.
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason]       = useState('');

  const [filterElder, setFilterElder] = useState('');

  const canDecide = access.loaded && access.can('uwakili', 'delete');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await clearanceApi.pending({ limit: CLEARANCE_DECIDE_MAX });
      setRows(res.data?.data ?? []);
      setSelected(new Set());
    } catch (err) {
      setError(err.message || (sw ? 'Imeshindikana kupakia.' : 'Could not load the queue.'));
    } finally {
      setLoading(false);
    }
  }, [sw]);

  useEffect(() => { if (canDecide) load(); }, [canDecide, load]);

  // ── filtering by elder, so a parish with many wazee can work one at a time
  const elders = useMemo(() => {
    const seen = new Map();
    rows.forEach((r) => {
      if (r.recorded_by && !seen.has(r.recorded_by)) {
        seen.set(r.recorded_by, r.recorded_by_name || `#${r.recorded_by}`);
      }
    });
    return [...seen.entries()];
  }, [rows]);

  const visible = useMemo(
    () => (filterElder ? rows.filter((r) => String(r.recorded_by) === filterElder) : rows),
    [rows, filterElder]
  );

  // Selection is tracked by id, not by index, so filtering cannot shift what
  // is selected — the bug where a hidden row gets approved because a visible
  // one at the same index was ticked.
  const visibleIds = useMemo(() => visible.map((r) => r.id), [visible]);
  const allVisibleSelected = visibleIds.length > 0 && visibleIds.every((id) => selected.has(id));

  function toggle(id) {
    setSelected((prev) => {
      const next = new Set(prev);
      next.has(id) ? next.delete(id) : next.add(id);
      return next;
    });
  }

  function toggleAllVisible() {
    setSelected((prev) => {
      const next = new Set(prev);
      if (allVisibleSelected) visibleIds.forEach((id) => next.delete(id));
      else visibleIds.forEach((id) => next.add(id));
      return next;
    });
  }

  const selectedRows = useMemo(
    () => rows.filter((r) => selected.has(r.id)),
    [rows, selected]
  );
  const selectedTotal = selectedRows.reduce((s, r) => s + Number(r.amount || 0), 0);
  const queueTotal    = visible.reduce((s, r) => s + Number(r.amount || 0), 0);

  async function decide(kind) {
    const ids = [...selected];
    if (!ids.length) return;
    setBusy(true);
    setNotice(null);
    try {
      const res = kind === 'approve'
        ? await clearanceApi.approve(ids)
        : await clearanceApi.reject(ids, reason);
      const body = res.data;
      setNotice({
        ok: true,
        text: sw
          ? `${body.summary?.decided ?? 0} yameshughulikiwa${body.summary?.skipped ? `, ${body.summary.skipped} yameachwa` : ''}.`
          : `${body.summary?.decided ?? 0} decided${body.summary?.skipped ? `, ${body.summary.skipped} skipped` : ''}.`,
      });
      setRejecting(false);
      setReason('');
      await load();
    } catch (err) {
      // 409 NOTHING_PENDING means another approver got there first. That is
      // the separation-of-duties guard working, not a failure — reload so the
      // screen reflects what actually happened.
      if (err.status === 409) {
        setNotice({
          ok: false,
          text: sw
            ? 'Maombi haya yameshashughulikiwa na mtu mwingine.'
            : 'Those entries have already been decided by someone else.',
        });
        await load();
      } else {
        setNotice({ ok: false, text: err.message || (sw ? 'Hitilafu imetokea.' : 'Something went wrong.') });
      }
    } finally {
      setBusy(false);
    }
  }

  // ── access gate ───────────────────────────────────────────────────────────
  if (!access.loaded) {
    return <div className="card"><div className="card-body">{sw ? 'Inapakia…' : 'Loading…'}</div></div>;
  }
  if (!canDecide) {
    return (
      <div className="banner banner-danger">
        {sw
          ? 'Idhini ya malipo ya ahadi ni ya Fedha na Mipango pekee.'
          : 'Authorising pledge clearances is restricted to Fedha na Mipango.'}
      </div>
    );
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>

      <div>
        <h1 className="page-title">{sw ? 'Idhini ya Malipo ya Ahadi' : 'Authorise Pledge Clearances'}</h1>
        <p className="page-subtitle">
          {sw
            ? 'Malipo yaliyoingizwa na wazee. Hayahesabiki kwenye salio hadi uthibitishe hapa.'
            : 'Clearances recorded by elders. Nothing counts toward a pledge until you confirm it here.'}
        </p>
      </div>

      {notice && (
        <div className={`banner ${notice.ok ? 'banner-success' : 'banner-danger'}`} role="status">
          {notice.text}
        </div>
      )}
      {error && <div className="banner banner-danger">{error}</div>}

      {/* ── toolbar ─────────────────────────────────────────────────────── */}
      <div className="card">
        <div
          className="card-body"
          style={{ display: 'flex', gap: '0.75rem', alignItems: 'flex-end', flexWrap: 'wrap', justifyContent: 'space-between' }}
        >
          <div style={{ display: 'flex', gap: '0.75rem', alignItems: 'flex-end', flexWrap: 'wrap' }}>
            <div>
              <label className="form-label" htmlFor="elder-filter">{sw ? 'Mzee' : 'Elder'}</label>
              <select
                id="elder-filter"
                className="form-select"
                value={filterElder}
                onChange={(e) => setFilterElder(e.target.value)}
              >
                <option value="">{sw ? 'Wote' : 'All'}</option>
                {elders.map(([id, name]) => (
                  <option key={id} value={String(id)}>{name}</option>
                ))}
              </select>
            </div>
            <button type="button" className="btn btn-ghost btn-sm" onClick={load} disabled={loading || busy}>
              {sw ? 'Pakia upya' : 'Refresh'}
            </button>
          </div>

          <div style={{ textAlign: 'right' }}>
            <div className="text-muted">{sw ? 'Yanasubiri' : 'Awaiting decision'}</div>
            <div className="stat-value" style={{ fontVariantNumeric: 'tabular-nums' }}>
              {visible.length} <span className="text-muted">· {money(queueTotal)} TZS</span>
            </div>
          </div>
        </div>
      </div>

      {/* ── queue ───────────────────────────────────────────────────────── */}
      {loading ? (
        <div className="card"><div className="card-body">{sw ? 'Inapakia…' : 'Loading…'}</div></div>
      ) : visible.length === 0 ? (
        <div className="empty-state">
          <div className="empty-state-title">{sw ? 'Hakuna linalosubiri idhini' : 'Nothing awaiting approval'}</div>
          <div className="empty-state-body">
            {sw
              ? 'Malipo yote yaliyoingizwa na wazee yameshughulikiwa.'
              : 'Every elder-recorded clearance has been decided.'}
          </div>
        </div>
      ) : (
        <div className="card">
          <div className="table-wrap" style={{ overflowX: 'auto' }}>
            <table className="data-table">
              <thead>
                <tr>
                  <th style={{ width: '2.5rem' }}>
                    <input
                      type="checkbox"
                      checked={allVisibleSelected}
                      onChange={toggleAllVisible}
                      aria-label={sw ? 'Chagua yote' : 'Select all'}
                    />
                  </th>
                  <th>{sw ? 'Namba ya ahadi' : 'Ahadi no.'}</th>
                  <th>{sw ? 'Msharika' : 'Member'}</th>
                  <th>{sw ? 'Ahadi' : 'Pledge'}</th>
                  <th style={{ textAlign: 'right' }}>{sw ? 'Kiasi' : 'Amount'}</th>
                  <th style={{ textAlign: 'right' }}>{sw ? 'Imelipwa' : 'Paid to date'}</th>
                  <th>{sw ? 'Njia' : 'Method'}</th>
                  <th>{sw ? 'Tarehe' : 'Date'}</th>
                  <th>{sw ? 'Risiti' : 'Receipt'}</th>
                  <th>{sw ? 'Aliyeingiza' : 'Recorded by'}</th>
                </tr>
              </thead>
              <tbody>
                {visible.map((r) => {
                  const isSel = selected.has(r.id);
                  const overshoot =
                    Number(r.annual_amount || 0) > 0 &&
                    Number(r.confirmed_to_date || 0) + Number(r.amount || 0) > Number(r.annual_amount);
                  return (
                    <tr key={r.id} className={isSel ? 'row-selected' : undefined}>
                      <td>
                        <input
                          type="checkbox"
                          checked={isSel}
                          onChange={() => toggle(r.id)}
                          aria-label={`${sw ? 'Chagua' : 'Select'} ${r.ahadi_number}`}
                        />
                      </td>
                      <td style={{ fontVariantNumeric: 'tabular-nums', fontWeight: 600 }}>{r.ahadi_number || '—'}</td>
                      <td>
                        {r.member_name || '—'}
                        {r.jumuiya && <div className="text-muted">{r.jumuiya}</div>}
                      </td>
                      <td>
                        {r.campaign_name || '—'}
                        <span className="text-muted"> · {r.pledge_year}</span>
                      </td>
                      <td style={{ textAlign: 'right', fontVariantNumeric: 'tabular-nums', fontWeight: 600 }}>
                        {money(r.amount)}
                        {/* Worth a look before confirming, not a blocker: a
                            member may legitimately give more than pledged. */}
                        {overshoot && (
                          <div>
                            <span className="badge badge-warning">
                              {sw ? 'Zaidi ya ahadi' : 'Over pledge'}
                            </span>
                          </div>
                        )}
                      </td>
                      <td style={{ textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>
                        {money(r.confirmed_to_date)}
                        {/* "45,000 / 0" reads as a broken record. Since
                            BSS-KKKT-2026-010 a member can be subscribed to a
                            campaign with no stated pledge, so there is simply
                            no denominator to show. */}
                        {Number(r.annual_amount || 0) > 0
                          ? <span className="text-muted"> / {money(r.annual_amount)}</span>
                          : <span className="text-muted"> · {sw ? 'hakuna ahadi' : 'no pledge set'}</span>}
                      </td>
                      <td>{(METHOD_LABEL[r.payment_method] || {})[sw ? 'sw' : 'en'] || r.payment_method || '—'}</td>
                      <td style={{ whiteSpace: 'nowrap' }}>{dateFmt(r.payment_date)}</td>
                      <td>{r.receipt_number || <span className="text-muted">—</span>}</td>
                      <td>{r.recorded_by_name || '—'}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* ── bulk / selective action bar ───────────────────────────── */}
          <div
            className="card-footer"
            style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.75rem' }}
          >
            <div>
              <div className="text-muted">
                {sw ? 'Yaliyochaguliwa' : 'Selected'}: {selectedRows.length}
              </div>
              <div className="stat-value" style={{ fontVariantNumeric: 'tabular-nums' }}>
                {money(selectedTotal)} <span className="text-muted">TZS</span>
              </div>
            </div>

            {rejecting ? (
              <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'flex-end', flexWrap: 'wrap' }}>
                <div style={{ flex: '1 1 14rem' }}>
                  <label className="form-label" htmlFor="reason">
                    {sw ? 'Sababu ya kukataa' : 'Reason for refusal'}
                  </label>
                  <input
                    id="reason"
                    className="form-input"
                    value={reason}
                    maxLength={255}
                    onChange={(e) => setReason(e.target.value)}
                    placeholder={sw ? 'mf. risiti haipo' : 'e.g. no receipt'}
                  />
                </div>
                <button type="button" className="btn btn-ghost" onClick={() => { setRejecting(false); setReason(''); }} disabled={busy}>
                  {sw ? 'Acha' : 'Cancel'}
                </button>
                <button type="button" className="btn btn-danger" onClick={() => decide('reject')} disabled={busy}>
                  {busy ? (sw ? 'Inatuma…' : 'Working…') : (sw ? `Kataa ${selectedRows.length}` : `Refuse ${selectedRows.length}`)}
                </button>
              </div>
            ) : (
              <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={toggleAllVisible}
                  disabled={busy || !visible.length}
                >
                  {allVisibleSelected
                    ? (sw ? 'Ondoa zote' : 'Deselect all')
                    : (sw ? `Chagua zote (${visible.length})` : `Select all (${visible.length})`)}
                </button>
                <button
                  type="button"
                  className="btn btn-ghost"
                  onClick={() => setRejecting(true)}
                  disabled={busy || !selectedRows.length}
                >
                  {sw ? 'Kataa…' : 'Refuse…'}
                </button>
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => decide('approve')}
                  disabled={busy || !selectedRows.length}
                >
                  {busy
                    ? (sw ? 'Inatuma…' : 'Working…')
                    : (sw ? `Idhinisha ${selectedRows.length}` : `Approve ${selectedRows.length}`)}
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}