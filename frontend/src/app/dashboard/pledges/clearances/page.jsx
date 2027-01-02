'use client';
/**
 * app/dashboard/pledges/clearances/page.jsx
 * ─────────────────────────────────────────
 * Elder screen — record pledge clearances for authorisation.
 * Ref: BSS-KKKT-2026-004
 *
 * Exception: when students share a number, first names are shown.
 *
 * ⚠ THIS SCREEN SHOWS NO MEMBER DETAILS. THAT IS THE REQUIREMENT, NOT AN
 *   OVERSIGHT.
 *
 * The parish was explicit: an elder recording a pledge payment may not see
 * the member's name, phone, address or jumuiya — only the ahadi number they
 * typed in, and the pledges attached to it. The server does not send those
 * fields (see controllers/clearanceController.js), so there is nothing here to
 * display even by accident.
 *
 * If a future request asks to "show the name so the elder can check they have
 * the right person", that is a change to the parish rule and belongs to the
 * parish, not to this file. Raise it with Fedha na Mipango first.
 *
 * Nothing this screen submits takes effect. Every entry becomes a pending row
 * that admin:fedha must authorise. The copy says so in both languages,
 * because an elder who thinks the balance has already changed will record it
 * twice.
 *
 * Styling policy — same as the dashboard: colour and component styling come
 * from globals.css classes and CSS variables. Inline styles here are LAYOUT
 * ONLY. A hex literal in this file is a bug.
 *
 * ── Visual language: same as the landing page, sidebar and My Pledges ───────
 *   • CHROME IS DARK, WORKING SURFACE IS LIGHT. The header band is
 *     --navy-dark with the gold rail down its leading edge. The lookup and the
 *     basket stay on white cards on the parchment page, because an elder is
 *     reading and typing figures there.
 *   • THE AHADI NUMBER IS THE SUBJECT. It is the one identifier this screen is
 *     allowed to show, so it is set large and in mono: in the lookup field and
 *     in the first column of the basket.
 *   • NO HEX, NO IMPERATIVE STYLE WRITES. The additions below are in CL_CSS,
 *     scoped with a cl- prefix, and use variables only. The layout-only inline
 *     rule above still holds for everything that existed before.
 *   • NOT NUMBERED. Lookup → basket → result is a sequence the screen makes
 *     obvious by itself; digits beside the headings would be decoration.
 *
 * ⚠ The access gate and the loading state sit OUTSIDE the header band on
 *   purpose: someone without the grant should not be shown a screen that looks
 *   like the working one.
 */

import { useState, useCallback } from 'react';
import Link from 'next/link';
import { useAuth } from '../../../../hooks/useAuth';
import { useTranslation } from '../../../../lib/i18n';
import { clearanceApi, CLEARANCE_SUBMIT_MAX } from '../../../../lib/api';

const money = (n) =>
  new Intl.NumberFormat('en-TZ', { maximumFractionDigits: 0 }).format(Number(n || 0));

const METHODS = [
  { value: 'cash',          sw: 'Fedha taslimu', en: 'Cash' },
  { value: 'mobile_money',  sw: 'Simu (M-Pesa)', en: 'Mobile money' },
  { value: 'bank_transfer', sw: 'Benki',         en: 'Bank transfer' },
  { value: 'cheque',        sw: 'Hundi',         en: 'Cheque' },
];

const today = () => new Date().toISOString().slice(0, 10);

// Variables only. Hover and focus live here, not in onMouse* handlers.
const CL_CSS = `
  .cl-page { background: var(--surface-page); min-height: 100%; }

  /* Header band — dark chrome, gold rail */
  .cl-head { position: relative; overflow: hidden; background: var(--navy-dark); }
  .cl-head::before {
    content: ''; position: absolute; left: 0; top: 0; bottom: 0; width: 4px;
    background: linear-gradient(to bottom, var(--gold), var(--gold-dark));
  }

  /* Cards that hold working data carry the gold edge */
  .cl-card { position: relative; overflow: hidden; }
  .cl-card::before {
    content: ''; position: absolute; left: 0; right: 0; top: 0; height: 3px; background: var(--gold);
  }

  /* The ahadi number: large, mono, the one thing on the screen */
  .cl-ahadi-input { font-size: 1.5rem; font-weight: 800; letter-spacing: 0.04em; padding-top: 12px; padding-bottom: 12px; }
  .cl-ahadi-cell  { font-size: 1.0625rem; font-weight: 800; letter-spacing: 0.04em; color: var(--navy); white-space: nowrap; }

  /* The total */
  .cl-total { font-size: 1.75rem; font-weight: 800; letter-spacing: -0.02em; color: var(--navy); line-height: 1.1; }

  .cl-page :is(button, select, input, a):focus-visible { outline: 2px solid var(--gold); outline-offset: 2px; }

  @media (prefers-reduced-motion: reduce) {
    .cl-page *, .cl-page *::before, .cl-page *::after { transition-duration: .01ms !important; }
  }
`;

export default function ClearanceEntryPage() {
  const { lang, access } = useAuth();
  const { t } = useTranslation(lang);
  const sw = lang !== 'en';

  // ── lookup state ──────────────────────────────────────────────────────────
  const [ahadi, setAhadi]       = useState('');
  const [looking, setLooking]   = useState(false);
  const [lookupMsg, setLookupMsg] = useState('');

  // ── the basket: one entry per pledge the elder has typed an amount against
  // Keyed by pledge_id so a second lookup of the same number cannot duplicate
  // a row, and so the elder can collect several members before submitting.
  const [basket, setBasket] = useState([]);

  const [submitting, setSubmitting] = useState(false);
  const [receipt, setReceipt]       = useState(null);

  const inBasket = useCallback(
    (pledgeId) => basket.some((b) => b.pledge_id === pledgeId),
    [basket]
  );

  async function doLookup(e) {
    e?.preventDefault();
    const num = ahadi.trim();
    if (!num) return;
    setLooking(true);
    setLookupMsg('');
    try {
      const res = await clearanceApi.lookup(num);
      const data = res.data?.data;
      const pledges = data?.pledges ?? [];

      if (!pledges.length) {
        setLookupMsg(sw ? 'Namba hii haina ahadi hai.' : 'No active pledges on that number.');
        return;
      }

      // Add every pledge for this number as a row with a blank amount. The
      // elder fills in only the ones they collected for.
      setBasket((prev) => {
        const fresh = pledges
          .filter((p) => !prev.some((b) => b.pledge_id === p.pledge_id))
          .map((p) => ({
            pledge_id:      p.pledge_id,
            payer:          p.payer,
            ahadi_number:   data.ahadi_number,
            campaign_name:  p.campaign_name,
            pledge_year:    p.pledge_year,
            balance_due:    p.balance_due,
            pending_amount: p.pending_amount,
            // BSS-KKKT-2026-010. Every numbered member is subscribed to every
            // church-wide campaign, so most rows arrive as placeholders with
            // no stated amount. Carried through so the balance column can say
            // so instead of printing a 0 that reads as "nothing owed".
            is_placeholder:  p.is_placeholder,
            pledged_amount:  p.pledged_amount,
            awaiting_import: p.awaiting_import,
            amount:         '',
            payment_method: 'cash',
            payment_date:   today(),
            receipt_number: '',
          }));
        if (!fresh.length) {
          setLookupMsg(sw ? 'Ahadi za namba hii zimo kwenye orodha.' : 'That number is already in the list.');
          return prev;
        }
        return [...prev, ...fresh];
      });
      setAhadi('');
    } catch (err) {
      // 404 covers "no such number", "not in your jumuiya" and "inactive".
      // The server deliberately does not distinguish them, so neither do we —
      // a different message here would leak what the 404 is hiding.
      if (err.status === 404) {
        // Two different 404s, and the difference matters to the elder: a
        // number that is wrong, versus a number that is right but has nothing
        // outstanding. The old single message sent people looking for typos
        // in correct numbers — the member was simply never given a pledge.
        if (err.code === 'NO_ACTIVE_PLEDGE') {
          setLookupMsg(sw
            ? 'Namba ni sahihi, lakini haina ahadi hai ya kulipia. Wasiliana na Fedha na Mipango.'
            : 'The number is correct, but it has no active pledge to record against. Speak to Fedha na Mipango.');
        } else {
          setLookupMsg(sw ? 'Namba hii haipatikani.' : 'That number was not found.');
        }
      } else if (err.status === 400) {
        setLookupMsg(sw
          ? 'Namba ya ahadi ni tarakimu tu (mf. 421).'
          : 'An ahadi number is digits only (e.g. 421).');
      } else if (err.status === 403) {
        setLookupMsg(sw ? 'Hauna ruhusa ya kutumia huduma hii.' : 'You do not have access to this.');
      } else {
        setLookupMsg(err.message || (sw ? 'Hitilafu imetokea.' : 'Something went wrong.'));
      }
    } finally {
      setLooking(false);
    }
  }

  function setField(pledgeId, field, value) {
    setBasket((prev) =>
      prev.map((b) => (b.pledge_id === pledgeId ? { ...b, [field]: value } : b))
    );
  }

  function removeRow(pledgeId) {
    setBasket((prev) => prev.filter((b) => b.pledge_id !== pledgeId));
  }

  const filled = basket.filter((b) => Number(b.amount) > 0);
  const total  = filled.reduce((sum, b) => sum + Number(b.amount || 0), 0);

  async function submit() {
    if (!filled.length) return;
    setSubmitting(true);
    setReceipt(null);
    try {
      const res = await clearanceApi.submit(
        filled.map((b) => ({
          pledge_id:      b.pledge_id,
          amount:         Number(b.amount),
          payment_date:   b.payment_date || today(),
          payment_method: b.payment_method,
          ...(b.receipt_number ? { receipt_number: b.receipt_number } : {}),
        }))
      );
      const body = res.data;
      setReceipt({ ok: true, summary: body.summary, results: body.results ?? [] });

      // Clear only what was accepted; anything skipped stays on screen with
      // its reason so the elder can fix it rather than lose the collection.
      const accepted = new Set(
        (body.results ?? []).filter((r) => r.status === 'submitted').map((r) => r.pledge_id)
      );
      setBasket((prev) => prev.filter((b) => !accepted.has(b.pledge_id)));
    } catch (err) {
      setReceipt({ ok: false, message: err.message || (sw ? 'Hitilafu imetokea.' : 'Submission failed.') });
    } finally {
      setSubmitting(false);
    }
  }

  // ── access gate ───────────────────────────────────────────────────────────
  // Gate on the grant, never on the role name: uwakili write is what this
  // screen needs, and super_admin holds it too by ALL ACCESS.
  if (!access.loaded) {
    return <div className="card"><div className="card-body">{sw ? 'Inapakia…' : 'Loading…'}</div></div>;
  }
  if (!access.can('uwakili', 'write')) {
    return (
      <div className="banner banner-danger">
        {sw
          ? 'Hauna ruhusa ya kuingiza malipo ya ahadi.'
          : 'You do not have permission to record pledge clearances.'}
      </div>
    );
  }

  return (
    <div className="cl-page">
      <style>{CL_CSS}</style>

      {/* ── heading: dark chrome, gold rail ─────────────────────────────── */}
      <header
        className="cl-head"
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
          {sw ? 'Kuingiza Malipo ya Ahadi' : 'Record Pledge Clearances'}
        </h1>
        <div style={{ width: 48, height: 3, background: 'var(--gold)', borderRadius: 2, margin: '14px 0' }} />
        <p style={{ fontSize: '0.875rem', color: 'rgba(255,255,255,.65)', lineHeight: 1.7, maxWidth: '58ch' }}>
          {sw
            ? 'Weka namba ya ahadi, kisha kiasi kilicholipwa. Malipo yataanza kutumika baada ya idhini ya Fedha na Mipango.'
            : 'Enter an ahadi number, then the amount collected. Entries count only after Fedha na Mipango authorises them.'}
        </p>
      </header>

      <div
        style={{
          display: 'flex', flexDirection: 'column', gap: '1.25rem',
          maxWidth: '72rem', margin: '0 auto',
          padding: '1.5rem 1rem 3.5rem',
        }}
      >
        {/* ── why there are no names on this screen ─────────────────────── */}
        <div className="banner banner-info">
          {sw
            ? 'Skrini hii inaonyesha namba ya ahadi. Jina la kwanza linaonekana tu pale wanafunzi wanapotumia namba hiyo.'
            : 'This screen shows the ahadi number. A first name appears only when students share that number.'}
        </div>

        {/* ── lookup ────────────────────────────────────────────────────── */}
        <div className="card cl-card">
          <div className="card-body">
            <form onSubmit={doLookup} style={{ display: 'flex', gap: '0.75rem', flexWrap: 'wrap', alignItems: 'flex-end' }}>
              <div style={{ flex: '1 1 16rem', minWidth: '12rem' }}>
                <label className="form-label" htmlFor="ahadi">
                  {sw ? 'Namba ya ahadi' : 'Ahadi number'}
                </label>
                {/* The pledge number is a plain number, so this is a numeric
                    field: inputMode brings up the digit keypad, which is what
                    most of the parish is typing on. Non-digits are dropped as
                    they are typed rather than rejected on submit.

                    Leading zeros are kept here on purpose — someone reading
                    0421 off a card should be able to type what they see. The
                    server canonicalises, so 0421 and 421 find the same member.
                    See config/ahadiNumber.js. */}
                <input
                  id="ahadi"
                  className="form-input font-mono cl-ahadi-input"
                  value={ahadi}
                  onChange={(e) => setAhadi(e.target.value.replace(/[^0-9]/g, '').slice(0, 32))}
                  placeholder={sw ? 'mf. 421' : 'e.g. 421'}
                  autoComplete="off"
                  inputMode="numeric"
                  pattern="[0-9]*"
                />
              </div>
              <button type="submit" className="btn btn-primary btn-lg" style={{ borderRadius: 99 }} disabled={looking || !ahadi.trim()}>
                {looking ? (sw ? 'Inatafuta…' : 'Searching…') : (sw ? 'Tafuta' : 'Find')}
              </button>
            </form>
            {lookupMsg && (
              <p className="form-hint mt-2" role="status">{lookupMsg}</p>
            )}
          </div>
        </div>

        {/* ── the basket ────────────────────────────────────────────────── */}
        {basket.length === 0 ? (
          <div className="empty-state">
            <div style={{ width: 3, height: 28, background: 'var(--gold)', borderRadius: 2, margin: '0 auto 16px' }} />
            <div className="empty-state-title">{sw ? 'Hakuna ahadi iliyochaguliwa' : 'Nothing added yet'}</div>
            <div className="empty-state-body">
              {sw
                ? 'Tafuta namba ya ahadi hapo juu ili kuanza.'
                : 'Search for an ahadi number above to begin.'}
            </div>
          </div>
        ) : (
          <div className="card cl-card">
            <div className="card-header">
              <div className="card-title">
                {sw ? 'Ahadi zilizochaguliwa' : 'Selected pledges'}{' '}
                <span className="font-mono text-muted">({basket.length})</span>
              </div>
            </div>
            <div className="table-wrap" style={{ overflowX: 'auto' }}>
              <table className="data-table">
                <thead>
                  <tr>
                    {/* First column is the ahadi number, as the parish asked. */}
                    <th>{sw ? 'Namba ya ahadi' : 'Ahadi no.'}</th>
                    <th>{sw ? 'Ahadi' : 'Pledge'}</th>
                    <th style={{ textAlign: 'right' }}>{sw ? 'Deni' : 'Balance'}</th>
                    <th style={{ textAlign: 'right' }}>{sw ? 'Kiasi' : 'Amount'}</th>
                    <th>{sw ? 'Njia' : 'Method'}</th>
                    <th>{sw ? 'Tarehe' : 'Date'}</th>
                    <th>{sw ? 'Risiti' : 'Receipt'}</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {basket.map((b) => (
                    <tr key={b.pledge_id}>
                      <td className="font-mono cl-ahadi-cell" style={{ fontVariantNumeric: 'tabular-nums' }}>
                        {b.ahadi_number}
                        {b.payer && (
                          <div className="text-muted font-sans" style={{ fontSize: '0.75rem', fontWeight: 600 }}>
                            {b.payer.first_name} · {b.payer.is_student
                              ? (sw ? 'Mwanafunzi' : 'Student')
                              : (sw ? 'Mzazi' : 'Parent')}
                          </div>
                        )}
                      </td>
                      <td>
                        {b.campaign_name}
                        <span className="text-muted font-mono"> · {b.pledge_year}</span>
                        {b.pending_amount > 0 && (
                          <div>
                            <span className="badge badge-warning">
                              {sw ? 'Inasubiri idhini' : 'Awaiting approval'}: {money(b.pending_amount)}
                            </span>
                          </div>
                        )}
                      </td>
                      <td className="font-mono" style={{ textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>
                        {/* A placeholder's balance is 0 because no amount has
                            been stated, NOT because the member has paid up.
                            Printing the zero would say the opposite of the
                            truth, so it is never printed. The elder can still
                            record what they collected — that is the whole point
                            of subscribing every member. */}
                        {b.is_placeholder
                          ? <span className="text-muted font-sans">
                              {sw ? 'Hakuna ahadi bado' : 'No pledge set'}
                            </span>
                          : money(b.balance_due)}
                        {b.awaiting_import && (
                          <div>
                            <span className="badge badge-neutral">
                              {sw ? 'Ahadi inasubiri idhini ya Fedha' : 'Pledge awaiting Fedha'}
                            </span>
                          </div>
                        )}
                      </td>
                      <td style={{ textAlign: 'right' }}>
                        <input
                          className="form-input font-mono"
                          style={{ width: '8rem', textAlign: 'right' }}
                          type="number"
                          min="0"
                          step="any"
                          inputMode="decimal"
                          value={b.amount}
                          onChange={(e) => setField(b.pledge_id, 'amount', e.target.value)}
                          aria-label={`${sw ? 'Kiasi' : 'Amount'} ${b.ahadi_number} ${b.payer?.first_name ?? ''} ${b.campaign_name}`}
                        />
                      </td>
                      <td>
                        <select
                          className="form-select"
                          value={b.payment_method}
                          onChange={(e) => setField(b.pledge_id, 'payment_method', e.target.value)}
                          aria-label={sw ? 'Njia ya malipo' : 'Payment method'}
                        >
                          {METHODS.map((m) => (
                            <option key={m.value} value={m.value}>{sw ? m.sw : m.en}</option>
                          ))}
                        </select>
                      </td>
                      <td>
                        <input
                          className="form-input"
                          type="date"
                          max={today()}
                          value={b.payment_date}
                          onChange={(e) => setField(b.pledge_id, 'payment_date', e.target.value)}
                          aria-label={sw ? 'Tarehe ya malipo' : 'Payment date'}
                        />
                      </td>
                      <td>
                        <input
                          className="form-input"
                          style={{ width: '7rem' }}
                          value={b.receipt_number}
                          onChange={(e) => setField(b.pledge_id, 'receipt_number', e.target.value)}
                          placeholder={sw ? 'hiari' : 'optional'}
                          aria-label={sw ? 'Namba ya risiti' : 'Receipt number'}
                        />
                      </td>
                      <td>
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          onClick={() => removeRow(b.pledge_id)}
                        >
                          {sw ? 'Toa' : 'Remove'}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="card-footer" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.75rem' }}>
              <div>
                <div className="text-muted">
                  {sw ? 'Zitatumwa' : 'To submit'}:{' '}
                  <span className="font-mono">{filled.length} / {basket.length}</span>
                </div>
                <div className="font-mono cl-total" style={{ fontVariantNumeric: 'tabular-nums' }}>
                  {money(total)} <span className="text-muted" style={{ fontSize: '0.875rem', fontWeight: 600 }}>TZS</span>
                </div>
              </div>
              <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center', flexWrap: 'wrap' }}>
                {filled.length > CLEARANCE_SUBMIT_MAX && (
                  <span className="badge badge-danger">
                    {sw ? `Kiwango cha juu ni ${CLEARANCE_SUBMIT_MAX}` : `Maximum ${CLEARANCE_SUBMIT_MAX} per submission`}
                  </span>
                )}
                <button type="button" className="btn btn-secondary" style={{ borderRadius: 99 }} onClick={() => setBasket([])} disabled={submitting}>
                  {sw ? 'Anza upya' : 'Clear all'}
                </button>
                <button
                  type="button"
                  className="btn btn-primary"
                  style={{ borderRadius: 99 }}
                  onClick={submit}
                  disabled={submitting || !filled.length || filled.length > CLEARANCE_SUBMIT_MAX}
                >
                  {submitting
                    ? (sw ? 'Inatuma…' : 'Submitting…')
                    : (sw ? 'Tuma kwa idhini' : 'Submit for approval')}
                </button>
              </div>
            </div>
          </div>
        )}

        {/* ── result ────────────────────────────────────────────────────── */}
        {receipt && (
          <div className={`banner ${receipt.ok ? 'banner-success' : 'banner-danger'}`} role="status">
            {receipt.ok ? (
              <>
                <strong>
                  {sw
                    ? `Maombi ${receipt.summary?.submitted ?? 0} yametumwa kwa idhini.`
                    : `${receipt.summary?.submitted ?? 0} entries submitted for approval.`}
                </strong>
                {' '}
                {sw
                  ? 'Hayataonekana kwenye salio hadi Fedha na Mipango wathibitishe.'
                  : 'They will not change any balance until Fedha na Mipango confirms them.'}
                {(receipt.summary?.skipped > 0 || receipt.summary?.errored > 0) && (
                  <ul style={{ margin: '0.5rem 0 0', paddingInlineStart: '1.25rem' }}>
                    {receipt.results
                      .filter((r) => r.status !== 'submitted')
                      .map((r) => (
                        <li key={`${r.row}-${r.pledge_id ?? 'x'}`}>
                          {sw ? 'Safu' : 'Row'} {r.row}: {r.reason}
                        </li>
                      ))}
                  </ul>
                )}
              </>
            ) : (
              receipt.message
            )}
          </div>
        )}

        <div>
          <Link href="/dashboard/pledges/clearances/mine" className="btn btn-ghost btn-sm">
            {sw ? 'Ona maombi yangu →' : 'View my submissions →'}
          </Link>
        </div>
      </div>
    </div>
  );
}