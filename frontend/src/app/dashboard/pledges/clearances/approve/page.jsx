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
 * ONLY WHAT IS ON SCREEN IS DECIDED
 * A row ticked and then hidden by the elder filter is NOT approved or refused.
 * It stays ticked and is counted again when the filter shows it.
 *
 * VISUAL LANGUAGE
 * Chrome is dark, content is not: the page header is a dark band with a gold
 * rule; the queue stays light because people read figures off it. A gold rail
 * marks a selected row.
 *
 * Styling policy: globals.css classes and CSS variables. Inline styles are
 * LAYOUT ONLY. A hex literal in this file is a bug.
 */

import { useState, useEffect, useMemo, useCallback } from 'react';
import { useAuth } from '../../../../../hooks/useAuth';
import { clearanceApi, CLEARANCE_DECIDE_MAX } from '../../../../../lib/api';

const money = (n) =>
  new Intl.NumberFormat('en-TZ', { maximumFractionDigits: 0 }).format(Number(n || 0));

const dateFmt = (d) => {
  if (!d) return '—';
  const dt = new Date(d);
  return Number.isNaN(dt.getTime()) ? String(d).slice(0, 10) : dt.toISOString().slice(0, 10);
};

const sumAmount = (list) => list.reduce((s, r) => s + Number(r.amount || 0), 0);

const METHOD_LABEL = {
  cash:          { sw: 'Taslimu', en: 'Cash' },
  mobile_money:  { sw: 'Simu',    en: 'Mobile' },
  bank_transfer: { sw: 'Benki',   en: 'Bank' },
  cheque:        { sw: 'Hundi',   en: 'Cheque' },
};

// Scoped under .ca- so nothing leaks into other screens.
const PAGE_CSS = `
  .ca-head {
    background: var(--navy-dark);
    border-left: 4px solid var(--gold);
    color: var(--text-inverse);
  }
  .ca-eyebrow {
    font-size: 0.625rem;
    font-weight: 700;
    letter-spacing: 0.18em;
    text-transform: uppercase;
    color: var(--gold);
  }
  .ca-head .ca-title {
    color: var(--text-inverse);
    font-size: clamp(1.5rem, 3vw, 2.25rem);
    font-weight: 700;
    line-height: 1.1;
    letter-spacing: -0.03em;
  }
  .ca-rule { width: 48px; height: 3px; border-radius: 2px; background: var(--gold); }
  .ca-head .ca-sub  { color: rgba(255,255,255,.62); font-size: 0.875rem; line-height: 1.7; }
  .ca-head .ca-label {
    color: rgba(255,255,255,.45);
    font-size: 0.625rem;
    font-weight: 700;
    letter-spacing: 0.14em;
    text-transform: uppercase;
  }
  .ca-figure {
    font-size: 1.5rem;
    font-weight: 700;
    line-height: 1.2;
    white-space: nowrap;
    font-variant-numeric: tabular-nums;
  }
  .ca-num    { font-variant-numeric: tabular-nums; white-space: nowrap; }
  .ca-strong { font-weight: 700; }

  .ca-table tbody tr { transition: background 150ms ease; }
  .ca-table tbody tr.row-selected td:first-child { box-shadow: inset 2px 0 0 var(--gold); }
  .ca-table input[type="checkbox"] { accent-color: var(--gold); }
`;

export default function ClearanceApprovalPage() {
  const { lang, access } = useAuth();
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
  // is selected.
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

  // ⚠ Built from `visible`, not `rows`: a hidden row must never be decided.
  const selectedRows = useMemo(
    () => visible.filter((r) => selected.has(r.id)),
    [visible, selected]
  );
  const hiddenCount   = selected.size - selectedRows.length;
  const selectedTotal = sumAmount(selectedRows);
  const queueTotal    = sumAmount(visible);

  async function decide(kind) {
    const ids = selectedRows.map((r) => r.id);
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
      <style>{PAGE_CSS}</style>

      {/* ── header ──────────────────────────────────────────────────────── */}
      <header
        className="ca-head"
        style={{
          display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end',
          flexWrap: 'wrap', gap: '1.5rem', padding: '1.75rem 1.5rem',
        }}
      >
        <div style={{ flex: '1 1 20rem' }}>
          <p className="ca-eyebrow font-mono">{sw ? 'Fedha na Mipango' : 'Finance and Planning'}</p>
          <h1 className="ca-title font-display" style={{ marginTop: '0.5rem' }}>
            {sw ? 'Idhini ya Malipo ya Ahadi' : 'Authorise Pledge Clearances'}
          </h1>
          <div className="ca-rule" style={{ margin: '0.875rem 0' }} />
          <p className="ca-sub" style={{ maxWidth: '52ch' }}>
            {sw
              ? 'Malipo yaliyoingizwa na wazee. Hayahesabiki kwenye salio hadi uthibitishe hapa.'
              : 'Clearances recorded by elders. Nothing counts toward a pledge until you confirm it here.'}
          </p>
        </div>

        <div style={{ display: 'flex', gap: '2rem', flexWrap: 'wrap' }}>
          <div>
            <p className="ca-label font-mono">{sw ? 'Yanasubiri' : 'Awaiting'}</p>
            <p className="ca-figure font-mono">{loading || error ? '—' : visible.length}</p>
          </div>
          <div>
            <p className="ca-label font-mono">{sw ? 'Jumla (TZS)' : 'Total (TZS)'}</p>
            <p className="ca-figure font-mono">{loading || error ? '—' : money(queueTotal)}</p>
          </div>
        </div>
      </header>

      {notice && (
        <div className={`banner ${notice.ok ? 'banner-success' : 'banner-danger'}`} role="status">
          {notice.text}
        </div>
      )}
      {error && <div className="banner banner-danger">{error}</div>}

      {/* ── toolbar — spacing separates it, not a box ───────────────────── */}
      <div style={{ display: 'flex', gap: '0.75rem', alignItems: 'flex-end', flexWrap: 'wrap', justifyContent: 'space-between' }}>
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

      {/* ── queue ───────────────────────────────────────────────────────── */}
      {loading ? (
        <div className="card"><div className="card-body">{sw ? 'Inapakia…' : 'Loading…'}</div></div>
      ) : visible.length === 0 ? (
        // A failed load is not an empty queue; the error banner speaks alone.
        !error && (
          <div className="empty-state">
            <div className="empty-state-title">{sw ? 'Hakuna linalosubiri idhini' : 'Nothing awaiting approval'}</div>
            <div className="empty-state-body">
              {sw
                ? 'Malipo yote yaliyoingizwa na wazee yameshughulikiwa.'
                : 'Every elder-recorded clearance has been decided.'}
            </div>
          </div>
        )
      ) : (
        <div className="card">
          <div className="table-wrap" style={{ overflowX: 'auto' }}>
            <table className="data-table ca-table">
              <thead>
                <tr>
                  <th style={{ width: '2.5rem' }}>
                    <input
                      type="checkbox"
                      checked={allVisibleSelected}
                      onChange={toggleAllVisible}
                      disabled={busy}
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
                          disabled={busy}
                          aria-label={`${sw ? 'Chagua' : 'Select'} ${r.ahadi_number || r.member_name || r.id}`}
                        />
                      </td>
                      <td className="ca-num ca-strong font-mono">{r.ahadi_number || '—'}</td>
                      <td>
                        {r.member_name || '—'}
                        {r.jumuiya && <div className="text-muted">{r.jumuiya}</div>}
                      </td>
                      <td>
                        {r.campaign_name || '—'}
                        <span className="text-muted"> · {r.pledge_year}</span>
                      </td>
                      <td className="ca-num ca-strong font-mono" style={{ textAlign: 'right' }}>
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
                      <td className="ca-num font-mono" style={{ textAlign: 'right' }}>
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
                      <td className="ca-num font-mono">{dateFmt(r.payment_date)}</td>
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
              <div className="ca-figure font-mono">
                {money(selectedTotal)} <span className="text-muted">TZS</span>
              </div>
              {hiddenCount > 0 && (
                <div className="text-muted">
                  {sw
                    ? `Yaliyofichwa na kichujio: ${hiddenCount} (hayatashughulikiwa)`
                    : `${hiddenCount} hidden by the filter will not be decided`}
                </div>
              )}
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
                <button type="button" className="btn btn-danger" onClick={() => decide('reject')} disabled={busy || !selectedRows.length}>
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