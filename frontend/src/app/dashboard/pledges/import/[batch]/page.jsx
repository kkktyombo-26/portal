'use client';
/**
 * app/dashboard/pledges/import/[batch]/page.jsx
 * ─────────────────────────────────────────────
 * Authorise a staged import, then tell the members.
 * Ref: BSS-KKKT-2026-008
 *
 * THREE ACTS, AND THE ORDER MATTERS
 * ─────────────────────────────────
 *   1. Review   — read what was staged, member by member
 *   2. Authorise — the moment the money starts counting. Fedha na Mipango
 *                  alone (uwakili:delete), the same gate as elder clearances.
 *   3. Notify   — up to a thousand SMS. Previewed first, sent only on a
 *                 second, separate confirmation.
 *
 * Why notifying is not a checkbox on the authorise button: an SMS cannot be
 * recalled and each one costs money. Bundling the two would mean a mis-click
 * reaches every member of the parish before anyone notices. The preview
 * reports who would receive one, who has no phone, the longest message and
 * the segment count NextSMS will bill, and nothing goes out until that is
 * accepted.
 *
 * Styling: globals.css classes and CSS variables. Inline styles are LAYOUT
 * ONLY. A hex literal in this file is a bug.
 *
 * ── Visual language: same as the rest of the pledges screens ────────────────
 * Dark header band with the gold rail; white working cards with a gold top
 * edge on the parchment page; the ahadi number and every figure in mono; the
 * summary and preview figures as one hairline-divided strip rather than a row
 * of loose stat blocks. Additions live in IB_CSS (ib- prefix), variables only.
 *
 * ⚠ THE SMS CARD CHANGES COLOUR WHEN IT BECOMES IRREVERSIBLE. While nothing
 *   has been previewed its top edge is gold like every other card. Once the
 *   preview is open — the step that is one click from reaching the whole
 *   parish — the edge turns danger, matching the btn-danger that sends. The
 *   warning banner and the button label already say so in words; the edge is
 *   the peripheral-vision version.
 *
 * ⚠ A FLAGGED ROW IS NOT HIDDEN BY THE STRIP. Rows whose figures disagree keep
 *   their own warning badge and the reason beneath, in the warning colour, and
 *   the "Flagged" figure in the summary is tinted the same way.
 */

import { useState, useEffect, useCallback, useMemo } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useAuth } from '../../../../../hooks/useAuth';
import { useTranslation } from '../../../../../lib/i18n';
import { pledgeImportApi } from '../../../../../lib/api';

const money = (n) =>
  new Intl.NumberFormat('en-TZ', { maximumFractionDigits: 0 }).format(Number(n || 0));

const STATUS = {
  pending:  { badge: 'badge-warning', sw: 'Inasubiri',    en: 'Awaiting' },
  active:   { badge: 'badge-success', sw: 'Imeidhinishwa', en: 'Authorised' },
  rejected: { badge: 'badge-danger',  sw: 'Imekataliwa',   en: 'Rejected' },
};

// Variables only. Hover and focus live here, not in onMouse* handlers.
const IB_CSS = `
  .ib-page { background: var(--surface-page); min-height: 100%; }

  /* Header band — dark chrome, gold rail */
  .ib-head { position: relative; overflow: hidden; background: var(--navy-dark); }
  .ib-head::before {
    content: ''; position: absolute; left: 0; top: 0; bottom: 0; width: 4px;
    background: linear-gradient(to bottom, var(--gold), var(--gold-dark));
  }

  /* Working cards carry the gold top edge; the SMS send step turns it danger */
  .ib-card { position: relative; overflow: hidden; }
  .ib-card::before {
    content: ''; position: absolute; left: 0; right: 0; top: 0; height: 3px; background: var(--gold);
  }
  .ib-card[data-tone='danger']::before { background: var(--danger); }

  /* Figure strip — one band, hairline dividers, no loose boxes */
  .ib-strip {
    display: grid; grid-template-columns: repeat(auto-fit, minmax(130px, 1fr));
    gap: 1px; background: var(--border-default);
    border-top: 1px solid var(--border-default); border-bottom: 1px solid var(--border-default);
  }
  .ib-strip > div { background: var(--surface-card); padding: 14px 16px; }
  .ib-strip .stat-value { font-family: var(--font-mono, "JetBrains Mono", monospace); font-weight: 800; color: var(--navy); }
  .ib-strip .stat-value.text-warning { color: var(--warning); }

  /* Ahadi number */
  .ib-ahadi { font-size: 1.0625rem; font-weight: 800; letter-spacing: 0.04em; color: var(--navy); white-space: nowrap; }

  /* A ticked member row: gold rail on the leading edge */
  .ib-page tr.row-selected > td:first-child { box-shadow: inset 3px 0 0 var(--gold); }

  .ib-total { font-size: 1.75rem; font-weight: 800; letter-spacing: -0.02em; color: var(--navy); line-height: 1.1; }

  .ib-sample {
    white-space: pre-wrap; margin: 0; padding: 12px 14px; font-size: 0.8125rem; line-height: 1.6;
    color: var(--text-primary); background: var(--surface-page);
    border: 1px solid var(--border-default); border-left: 3px solid var(--gold); border-radius: 8px;
  }

  .ib-page :is(button, a, input, select):focus-visible { outline: 2px solid var(--gold); outline-offset: 2px; }

  @media (prefers-reduced-motion: reduce) {
    .ib-page *, .ib-page *::before, .ib-page *::after { transition-duration: .01ms !important; }
  }
`;

export default function ImportBatchPage() {
  const { lang, access } = useAuth();
  const { t } = useTranslation(lang);
  const sw = lang !== 'en';
  const params = useParams();
  const batch = params?.batch;

  const [data, setData]       = useState(null);
  const [summary, setSummary] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError]     = useState('');
  const [notice, setNotice]   = useState(null);
  const [busy, setBusy]       = useState(false);

  // The server's refusal to approve a whole batch that still holds flagged
  // rows (BSS-KKKT-2026-009). Held separately from `notice` because it is a
  // decision point with its own two ways out, not a message to dismiss.
  const [flagStop, setFlagStop] = useState(null);

  const [selected, setSelected] = useState(() => new Set());
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState('');

  // SMS lives in its own two-step state, never merged with approval.
  const [preview, setPreview] = useState(null);
  const [sending, setSending] = useState(false);
  const [sendResult, setSendResult] = useState(null);

  const canAuthorise = access.loaded && access.can('uwakili', 'delete');

  const load = useCallback(async () => {
    setLoading(true); setError('');
    try {
      const res = await pledgeImportApi.getBatch(batch);
      setData(res.data?.data ?? []);
      setSummary(res.data?.summary ?? null);
      setSelected(new Set());
    } catch (err) {
      setError(err.message || (sw ? 'Imeshindikana kupakia.' : 'Could not load this import.'));
    } finally {
      setLoading(false);
    }
  }, [batch, sw]);

  useEffect(() => { if (access.loaded && batch) load(); }, [access.loaded, batch, load]);

  // Selection is by pledge id, so filtering can never shift what is ticked.
  const pendingIds = useMemo(
    () => (data ?? []).flatMap(m => m.pledges.filter(p => p.status === 'pending').map(p => p.pledge_id)),
    [data]
  );
  const allSelected = pendingIds.length > 0 && pendingIds.every(id => selected.has(id));

  function toggleMember(m) {
    const ids = m.pledges.filter(p => p.status === 'pending').map(p => p.pledge_id);
    setSelected(prev => {
      const next = new Set(prev);
      const on = ids.every(id => next.has(id));
      ids.forEach(id => (on ? next.delete(id) : next.add(id)));
      return next;
    });
  }
  function toggleAll() {
    setSelected(prev => {
      const next = new Set(prev);
      if (allSelected) pendingIds.forEach(id => next.delete(id));
      else pendingIds.forEach(id => next.add(id));
      return next;
    });
  }

  const selectedTotal = useMemo(() => {
    let n = 0;
    (data ?? []).forEach(m => m.pledges.forEach(p => { if (selected.has(p.pledge_id)) n += p.amount; }));
    return n;
  }, [data, selected]);

  const selectedPaid = useMemo(() => {
    let n = 0;
    (data ?? []).forEach(m => m.pledges.forEach(p => { if (selected.has(p.pledge_id)) n += Number(p.paid || 0); }));
    return n;
  }, [data, selected]);

  async function decide(kind, { acknowledgeFlagged = false } = {}) {
    setBusy(true); setNotice(null); setFlagStop(null);
    try {
      const ids = selected.size ? [...selected] : undefined;
      const res = kind === 'approve'
        ? await pledgeImportApi.approve(batch, ids, { acknowledge_flagged: acknowledgeFlagged })
        : await pledgeImportApi.reject(batch, ids, reason);
      setNotice({ ok: true, text: res.data.message });
      setRejecting(false); setReason('');
      // Authorising changes who should be messaged, so any stale preview goes.
      setPreview(null); setSendResult(null);
      await load();
    } catch (err) {
      // BSS-KKKT-2026-009. The server refuses a WHOLE-batch approval while
      // rows whose figures disagree are still pending. It is not an error and
      // the operator is not stuck: they can select the rows they mean, or say
      // out loud that they are approving the flagged ones too. Showing the
      // refusal as a plain failure would leave them clicking the same button.
      if (err.code === 'FLAGGED_ROWS' || err.response?.data?.code === 'FLAGGED_ROWS') {
        const body = err.response?.data ?? {};
        setFlagStop({
          count: body.flagged_count ?? 0,
          rows: body.flagged ?? [],
        });
      } else if (err.status === 409) {
        setNotice({ ok: false, text: sw ? 'Hakuna kilichobaki kusubiri idhini.' : 'Nothing is still awaiting a decision.' });
        await load();
      } else {
        setNotice({ ok: false, text: err.message || (sw ? 'Hitilafu imetokea.' : 'Something went wrong.') });
      }
    } finally { setBusy(false); }
  }

  /** Tick every pending pledge the import flagged, so they can be decided alone. */
  function selectFlagged() {
    const ids = [];
    (data ?? []).forEach(m => m.pledges.forEach(pl => {
      if (pl.flag && pl.status === 'pending') ids.push(pl.pledge_id);
    }));
    setSelected(new Set(ids));
    setFlagStop(null);
  }

  // ── SMS, step one: look before you send ─────────────────────────────────
  async function runPreview() {
    setBusy(true); setSendResult(null);
    try {
      const res = await pledgeImportApi.notify(batch, false);
      setPreview(res.data);
    } catch (err) {
      setNotice({
        ok: false,
        text: err.code === 'NOTHING_AUTHORISED'
          ? (sw ? 'Hakuna ahadi iliyoidhinishwa, hivyo hakuna wa kuambiwa.' : 'Nothing is authorised yet, so there is nobody to tell.')
          : (err.message || 'Could not build the preview.'),
      });
    } finally { setBusy(false); }
  }

  // ── SMS, step two: the irreversible one ─────────────────────────────────
  async function reallySend() {
    setSending(true);
    try {
      const res = await pledgeImportApi.notify(batch, true);
      setSendResult(res.data);
      setPreview(null);
    } catch (err) {
      setNotice({ ok: false, text: err.message || 'Sending failed.' });
    } finally { setSending(false); }
  }

  // ── gates ───────────────────────────────────────────────────────────────
  // Outside the header band on purpose: someone without the grant should not
  // be shown a screen that looks like the working one.
  if (!access.loaded) {
    return <div className="card"><div className="card-body">{sw ? 'Inapakia…' : 'Loading…'}</div></div>;
  }
  if (!access.can('sadaka', 'write')) {
    return (
      <div className="banner banner-danger">
        {sw ? 'Hauna ruhusa ya kuona maingizo ya ahadi.' : 'You do not have access to pledge imports.'}
      </div>
    );
  }

  return (
    <div className="ib-page">
      <style>{IB_CSS}</style>

      {/* ── heading: dark chrome, gold rail ─────────────────────────────── */}
      <header
        className="ib-head"
        style={{
          paddingTop: 28, paddingBottom: 30,
          paddingLeft: 'clamp(22px, 4vw, 40px)', paddingRight: 'clamp(22px, 4vw, 40px)',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 12 }}>
          <div style={{ width: 24, height: 1, background: 'rgba(255,255,255,.3)' }} />
          <span style={{ fontSize: 10, fontWeight: 800, letterSpacing: '0.18em', textTransform: 'uppercase', color: 'rgba(255,255,255,.55)' }}>
            {sw ? 'Fedha' : 'Finance'}
          </span>
        </div>
        <h1
          className="font-display"
          style={{ fontSize: 'clamp(1.6rem, 4vw, 2.2rem)', fontWeight: 800, lineHeight: 1.05, letterSpacing: '-0.03em', color: 'var(--text-inverse)' }}
        >
          {sw ? 'Idhini ya Ahadi Zilizoingizwa' : 'Authorise Imported Pledges'}
        </h1>
        <div style={{ width: 48, height: 3, background: 'var(--gold)', borderRadius: 2, margin: '14px 0' }} />
        <p
          className="font-mono"
          style={{ fontSize: '0.8125rem', color: 'rgba(255,255,255,.65)', letterSpacing: '0.06em', fontVariantNumeric: 'tabular-nums', wordBreak: 'break-all' }}
        >
          {batch}
        </p>
      </header>

      <div
        style={{
          display: 'flex', flexDirection: 'column', gap: '1.25rem',
          maxWidth: '80rem', margin: '0 auto',
          padding: '1.5rem 1rem 3.5rem',
        }}
      >

        {/* ── Flagged rows block a whole-batch approval ────────────────── */}
        {flagStop && (
          <div className="banner banner-warning" role="alert">
            <div style={{ width: '100%' }}>
              <strong>
                {sw
                  ? `${flagStop.count} ahadi zina hesabu zisizolingana.`
                  : `${flagStop.count} ${flagStop.count === 1 ? 'pledge has' : 'pledges have'} figures that do not add up.`}
              </strong>
              <div className="text-muted mt-1">
                {sw
                  ? 'Faili lililoingizwa lilisema baki tofauti na ahadi kuondoa malipo. Mojawapo ya tarakimu tatu kwenye daftari si sahihi. Ukiidhinisha hivi, msharika atapata SMS yenye kiasi ambacho usharika haukukiandika.'
                  : 'The sheet gave a balance that does not follow from its own pledged and paid figures, so one of the three numbers in the register is wrong. Approve as-is and the member gets an SMS quoting a figure the parish never wrote.'}
              </div>
              {flagStop.rows.length > 0 && (
                <ul style={{ margin: '0.5rem 0 0', paddingInlineStart: '1.25rem', maxHeight: '10rem', overflowY: 'auto' }}>
                  {flagStop.rows.slice(0, 25).map(r => (
                    <li key={r.pledge_id}>{r.reason}</li>
                  ))}
                </ul>
              )}
              <div style={{ display: 'flex', gap: '0.5rem', marginTop: '0.75rem', flexWrap: 'wrap' }}>
                <button type="button" className="btn btn-secondary btn-sm" onClick={selectFlagged}>
                  {sw ? 'Nionyeshe hizo tu' : 'Select just those'}
                </button>
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => setFlagStop(null)}>
                  {sw ? 'Rudi' : 'Back'}
                </button>
                {/* Last, ghost, and spelled out. Approving past the check is
                    allowed — Fedha answers for the batch — but it should take a
                    sentence to read, not a reflex. */}
                <button type="button" className="btn btn-ghost btn-sm text-danger"
                  disabled={busy}
                  onClick={() => decide('approve', { acknowledgeFlagged: true })}>
                  {sw
                    ? 'Nimeziona — idhinisha zote hivyo'
                    : 'I have seen them — authorise the batch anyway'}
                </button>
              </div>
            </div>
          </div>
        )}

        {notice && (
          <div className={`banner ${notice.ok ? 'banner-success' : 'banner-danger'}`} role="status">
            {notice.text}
          </div>
        )}
        {error && <div className="banner banner-danger" role="alert">{error}</div>}

        {/* Read-only roles get told why the buttons are absent, rather than
            being left to wonder whether the page is broken. */}
        {!canAuthorise && (
          <div className="banner banner-info">
            {sw
              ? 'Unaweza kuona maingizo haya lakini huwezi kuyaidhinisha. Idhini ni ya Fedha na Mipango.'
              : 'You can read this import but not authorise it. That is Fedha na Mipango only.'}
          </div>
        )}

        {summary && (
          <div className="card ib-card">
            <div className="ib-strip" style={{ borderTop: 'none' }}>
              <div><div className="stat-label">{sw ? 'Washarika' : 'Members'}</div><div className="stat-value">{summary.members}</div></div>
              <div><div className="stat-label">{sw ? 'Ahadi' : 'Pledges'}</div><div className="stat-value">{summary.pledges}</div></div>
              <div><div className="stat-label">{sw ? 'Zinasubiri' : 'Awaiting'}</div><div className="stat-value">{summary.pending}</div></div>
              <div>
                <div className="stat-label">{sw ? 'Imelipwa (fungu)' : 'Paid in this batch'}</div>
                <div className="stat-value" style={{ fontVariantNumeric: 'tabular-nums' }}>{money(summary.total_paid)}</div>
              </div>
              {summary.flagged > 0 && (
                <div>
                  <div className="stat-label">{sw ? 'Zenye alama' : 'Flagged'}</div>
                  <div className="stat-value text-warning">{summary.flagged}</div>
                </div>
              )}
              <div>
                <div className="stat-label">{sw ? 'Kiasi kinachosubiri' : 'Amount awaiting'}</div>
                <div className="stat-value" style={{ fontVariantNumeric: 'tabular-nums' }}>{money(summary.pending_amount)}</div>
              </div>
              {summary.without_phone > 0 && (
                <div>
                  <div className="stat-label">{sw ? 'Bila simu' : 'No phone'}</div>
                  <div className="stat-value">{summary.without_phone}</div>
                </div>
              )}
            </div>
          </div>
        )}

        {/* ── the rows ──────────────────────────────────────────────────── */}
        {loading ? (
          <div className="card" aria-busy="true"><div className="card-body">{sw ? 'Inapakia…' : 'Loading…'}</div></div>
        ) : !data?.length ? (
          <div className="empty-state">
            <div style={{ width: 3, height: 28, background: 'var(--gold)', borderRadius: 2, margin: '0 auto 16px' }} />
            <div className="empty-state-title">{sw ? 'Hakuna kitu' : 'Nothing here'}</div>
            <div className="empty-state-body">{sw ? 'Maingizo haya hayapo.' : 'No such import batch.'}</div>
          </div>
        ) : (
          <div className="card ib-card">
            <div className="table-wrap" style={{ overflowX: 'auto' }}>
              <table className="data-table">
                <thead>
                  <tr>
                    {canAuthorise && (
                      <th style={{ width: '2.5rem' }}>
                        <input type="checkbox" checked={allSelected} onChange={toggleAll}
                          aria-label={sw ? 'Chagua zote' : 'Select all'} />
                      </th>
                    )}
                    <th>{sw ? 'Namba' : 'Ahadi no.'}</th>
                    <th>{sw ? 'Msharika' : 'Member'}</th>
                    <th>{sw ? 'Ahadi' : 'Pledges'}</th>
                    <th style={{ textAlign: 'right' }}>{sw ? 'Jumla' : 'Total'}</th>
                    <th>{sw ? 'Simu' : 'Phone'}</th>
                  </tr>
                </thead>
                <tbody>
                  {data.map(m => {
                    const ids = m.pledges.filter(p => p.status === 'pending').map(p => p.pledge_id);
                    const on = ids.length > 0 && ids.every(id => selected.has(id));
                    return (
                      <tr key={m.member_id} className={on ? 'row-selected' : undefined}>
                        {canAuthorise && (
                          <td>
                            <input type="checkbox" checked={on} disabled={!ids.length}
                              onChange={() => toggleMember(m)}
                              aria-label={`${sw ? 'Chagua' : 'Select'} ${m.member_name}`} />
                          </td>
                        )}
                        <td className="font-mono ib-ahadi" style={{ fontVariantNumeric: 'tabular-nums' }}>{m.ahadi_number}</td>
                        <td>
                          {m.member_name}
                          {m.jumuiya && <div className="text-muted">{m.jumuiya}</div>}
                        </td>
                        <td>
                          {m.pledges.map(p => {
                            const st = STATUS[p.status] || { badge: 'badge-neutral', sw: p.status, en: p.status };
                            return (
                              <div key={p.pledge_id} style={{ marginBottom: '0.2rem' }}>
                                <span>{p.campaign}</span>{' '}
                                {/* The three figures as the register carries them.
                                    Balance is arithmetic, never a stored number. */}
                                {/* A rejected row keeps its place in the batch
                                    but no longer carries a figure: since
                                    BSS-KKKT-2026-010 rejecting withdraws the
                                    amount and leaves the member subscribed.
                                    Printing 0 would read as a pledge of
                                    nothing. */}
                                {p.is_placeholder && !p.staged
                                  ? <span className="text-muted">
                                      {sw ? 'kiasi kimeondolewa — msharika bado ameandikishwa'
                                          : 'figure withdrawn — member still subscribed'}
                                    </span>
                                  : <span className="text-muted font-mono" style={{ fontVariantNumeric: 'tabular-nums' }}>
                                      {sw ? 'ahadi' : 'pledged'} {money(p.amount)}
                                      {' · '}{sw ? 'umelipa' : 'paid'} {money(p.paid)}
                                      {' · '}{sw ? 'baki' : 'left'} {money(p.balance)}
                                    </span>}{' '}
                                <span className={`badge ${st.badge}`}>{sw ? st.sw : st.en}</span>
                                {p.flag && (
                                  <span className="badge badge-warning" style={{ marginInlineStart: '0.25rem' }}
                                        title={p.flag}>
                                    {sw ? 'Hakiki' : 'Check'}
                                  </span>
                                )}
                                {p.flag && (
                                  <div className="text-warning" style={{ fontSize: '0.8em' }}>{p.flag}</div>
                                )}
                                {p.rejection_reason && <span className="text-muted"> — {p.rejection_reason}</span>}
                              </div>
                            );
                          })}
                        </td>
                        <td className="font-mono" style={{ textAlign: 'right', fontWeight: 700, fontVariantNumeric: 'tabular-nums' }}>
                          {money(m.total)}
                          <div className="text-muted" style={{ fontWeight: 400 }}>
                            {sw ? 'umelipa' : 'paid'} {money(m.total_paid)}
                          </div>
                          <div className="text-muted" style={{ fontWeight: 400 }}>
                            {sw ? 'baki' : 'left'} {money(m.total_balance)}
                          </div>
                        </td>
                        <td>
                          {m.has_phone
                            ? <span className="badge badge-success">{sw ? 'Ipo' : 'Yes'}</span>
                            : <span className="badge badge-warning">{sw ? 'Hakuna' : 'None'}</span>}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {canAuthorise && summary?.pending > 0 && (
              <div className="card-footer" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.75rem' }}>
                <div>
                  <div className="text-muted">
                    {selected.size
                      ? <>{sw ? 'Zimechaguliwa' : 'Selected'}: <span className="font-mono">{selected.size}</span></>
                      : (sw ? 'Hakuna iliyochaguliwa — zitaidhinishwa zote' : 'Nothing selected — the whole batch')}
                  </div>
                  <div className="font-mono ib-total" style={{ fontVariantNumeric: 'tabular-nums' }}>
                    {money(selected.size ? selectedTotal : summary.pending_amount)}{' '}
                    <span className="text-muted" style={{ fontSize: '0.875rem', fontWeight: 600 }}>TZS</span>
                  </div>
                </div>

                {rejecting ? (
                  <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'flex-end', flexWrap: 'wrap' }}>
                    <div style={{ flex: '1 1 14rem' }}>
                      <label className="form-label" htmlFor="why">{sw ? 'Sababu' : 'Reason'}</label>
                      <input id="why" className="form-input" value={reason} maxLength={255}
                        onChange={(e) => setReason(e.target.value)}
                        placeholder={sw ? 'mf. safu wima imekosewa' : 'e.g. wrong column mapped'} />
                    </div>
                    <button type="button" className="btn btn-ghost" style={{ borderRadius: 99 }} disabled={busy}
                      onClick={() => { setRejecting(false); setReason(''); }}>
                      {sw ? 'Acha' : 'Cancel'}
                    </button>
                    <button type="button" className="btn btn-danger" style={{ borderRadius: 99 }} disabled={busy}
                      onClick={() => decide('reject')}>
                      {busy ? (sw ? 'Inatuma…' : 'Working…') : (sw ? 'Kataa' : 'Reject')}
                    </button>
                  </div>
                ) : (
                  <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
                    <button type="button" className="btn btn-ghost" style={{ borderRadius: 99 }} disabled={busy}
                      onClick={() => setRejecting(true)}>
                      {sw ? 'Kataa…' : 'Reject…'}
                    </button>
                    <button type="button" className="btn btn-primary" style={{ borderRadius: 99 }} disabled={busy}
                      onClick={() => decide('approve')}>
                      {busy
                        ? (sw ? 'Inatuma…' : 'Working…')
                        : selected.size
                          ? (sw ? `Idhinisha ${selected.size}` : `Authorise ${selected.size}`)
                          : (sw ? 'Idhinisha zote' : 'Authorise all')}
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {/* ── SMS — only once something is authorised ───────────────────── */}
        {canAuthorise && summary && summary.pledges > summary.pending && (
          <div className="card ib-card" data-tone={preview ? 'danger' : undefined}>
            <div className="card-header">
              <div className="card-title">{sw ? 'Kuwajulisha washarika' : 'Tell the members'}</div>
            </div>

            {!preview && !sendResult && (
              <div className="card-body">
                <p className="form-hint">
                  {sw
                    ? 'Kila msharika atapata SMS yenye ahadi zake za mwaka: alichoahidi, alicholipa na kilichobaki. Bonyeza kuona kwanza — hakuna kitakachotumwa.'
                    : 'Each member gets an SMS with their year: what they pledged, what they have paid and what is left. Preview it first — nothing is sent.'}
                </p>
                <button type="button" className="btn btn-secondary" style={{ borderRadius: 99 }} onClick={runPreview} disabled={busy}>
                  {busy ? (sw ? 'Inaandaa…' : 'Building…') : (sw ? 'Ona kabla ya kutuma' : 'Preview, send nothing')}
                </button>
              </div>
            )}

            {preview && (
              <>
                <div className="card-body">
                  <div className="banner banner-warning" style={{ marginBottom: '1rem' }}>
                    {sw
                      ? `SMS ${preview.summary.would_send} zitatumwa. Haziwezi kurudishwa.`
                      : `${preview.summary.would_send} messages will be sent. They cannot be recalled.`}
                  </div>
                  <div className="ib-strip" style={{ marginBottom: '1rem' }}>
                    <div><div className="stat-label">{sw ? 'Zitatumwa' : 'Will send'}</div><div className="stat-value">{preview.summary.would_send}</div></div>
                    <div><div className="stat-label">{sw ? 'Bila simu' : 'No phone'}</div><div className="stat-value">{preview.summary.no_phone}</div></div>
                    <div><div className="stat-label">{sw ? 'Vipande (gharama)' : 'Segments billed'}</div><div className="stat-value">{preview.summary.estimated_segments}</div></div>
                    <div><div className="stat-label">{sw ? 'Herufi ndefu zaidi' : 'Longest'}</div><div className="stat-value">{preview.summary.longest_message}</div></div>
                    <div><div className="stat-label">{sw ? 'Wamemaliza' : 'Fully paid'}</div><div className="stat-value">{preview.summary.fully_paid}</div></div>
                    <div><div className="stat-label">{sw ? 'Wanadaiwa' : 'Still owing'}</div><div className="stat-value">{preview.summary.still_owing}</div></div>
                  </div>

                  {preview.sample?.length > 0 && (
                    <>
                      <div className="divider-label">{sw ? 'Mfano' : 'Sample message'}</div>
                      <pre className="ib-sample">{preview.sample[0].text}</pre>
                      <p className="form-hint mt-2 font-mono">
                        {sw ? 'Kwenda' : 'To'} {preview.sample[0].to} · {preview.sample[0].characters} {sw ? 'herufi' : 'characters'}
                      </p>
                    </>
                  )}

                  {preview.unreachable?.length > 0 && (
                    <>
                      <div className="divider-label" style={{ marginTop: '1rem' }}>
                        {sw ? 'Hawana simu' : 'No phone number'} ({preview.unreachable.length})
                      </div>
                      <p className="form-hint">
                        {preview.unreachable.slice(0, 20).map(u => `${u.name} (${u.ahadi_number})`).join(' · ')}
                        {preview.unreachable.length > 20 && ` … +${preview.unreachable.length - 20}`}
                      </p>
                    </>
                  )}
                </div>
                <div className="card-footer" style={{ display: 'flex', gap: '0.5rem', justifyContent: 'flex-end', flexWrap: 'wrap' }}>
                  <button type="button" className="btn btn-ghost" style={{ borderRadius: 99 }} onClick={() => setPreview(null)} disabled={sending}>
                    {sw ? 'Acha' : 'Cancel'}
                  </button>
                  {/* Deliberately a different button from the one that produced
                      the preview, so sending is never one click from idle. */}
                  <button type="button" className="btn btn-danger" style={{ borderRadius: 99 }} onClick={reallySend} disabled={sending}>
                    {sending
                      ? (sw ? 'Inatuma…' : 'Sending…')
                      : (sw ? `Tuma SMS ${preview.summary.would_send}` : `Send ${preview.summary.would_send} messages`)}
                  </button>
                </div>
              </>
            )}

            {sendResult && (
              <div className="card-body">
                <div className="banner banner-success">{sendResult.message}</div>
                {sendResult.failed?.length > 0 && (
                  <>
                    <div className="divider-label" style={{ marginTop: '1rem' }}>
                      {sw ? 'Hazikufika' : 'Failed'} ({sendResult.failed.length})
                    </div>
                    <ul style={{ margin: 0, paddingInlineStart: '1.25rem' }}>
                      {sendResult.failed.slice(0, 30).map(f => (
                        <li key={f.member_id}>{f.name} ({f.to}) — {f.reason}</li>
                      ))}
                    </ul>
                  </>
                )}
              </div>
            )}
          </div>
        )}

        <div>
          <Link href="/dashboard/pledges/import" className="btn btn-ghost btn-sm">
            {sw ? '← Ingiza faili lingine' : '← Import another sheet'}
          </Link>
        </div>
      </div>
    </div>
  );
}