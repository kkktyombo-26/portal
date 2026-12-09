'use client';
/**
 * app/dashboard/uthibitisho/page.jsx
 * ──────────────────────────────────
 * The phone-verification register.
 * Ref: BSS-KKKT-2026-017
 *
 * WHO REACHES THIS SCREEN
 * Fedha na Mipango, the Katibu Msaidizi, and the Mchungaji by ALL ACCESS.
 * The gate is access.can('uthibitisho','read') — three keys hold it and no
 * other role sees the nav item or gets past the server.
 *
 * WHY THE "NEVER VERIFIED" HALF IS HERE
 * The ask was for members who HAVE verified. The complement turned out to be
 * the operational list: a member who has never verified cannot sign in at
 * all, and nothing else in the system can tell you who they are. Both halves
 * come from one query, so showing only one would have cost the same and told
 * less.
 *
 * ⚠ THIS SCREEN HAS NO ACTIONS, DELIBERATELY
 * No "resend code", no "verify for them", no row menu. Triggering an OTP
 * rewrites the member's password and texts them a new one before anything is
 * verified, so a button here would be a parish-wide password reset tool
 * wearing a report's clothing. See controllers/verificationController.js.
 *
 * WHICH COLUMNS APPEAR is the server's decision, not this file's. Fedha and
 * Katibu Msaidizi receive the four fields their role spec allows; the
 * Mchungaji receives the full record. A key the server left out is a denial —
 * rows render '—' for it and never fetch it from somewhere else.
 *
 * Styling policy: globals.css classes and CSS variables. Inline styles are
 * LAYOUT ONLY. A hex literal in this file is a bug.
 */

import { useState, useEffect, useMemo, useCallback } from 'react';
import { useAuth } from '../../../hooks/useAuth';
import { useTranslation } from '../../../lib/i18n';
import { verificationApi, VERIFICATIONS_PAGE_DEFAULT } from '../../../lib/api';

const num = (n) => new Intl.NumberFormat('en-TZ').format(Number(n || 0));

/**
 * Show the timestamp exactly as the database holds it.
 *
 * NOT new Date(v).toLocaleString(). mysql2 hands DATETIME back as a JS Date,
 * Express serialises it to an ISO string with a Z on the end, and the browser
 * then shifts it by the viewer's offset — so a code verified at 09:00 in Dar
 * es Salaam reads 06:00 to one user and 09:00 to another, with nothing on
 * screen to say which is which. The same class of mix-up as the
 * '1991-12-10T00:00:00.000Z' date-of-birth bug (BSS-KKKT-2026-016).
 *
 * Slicing the string reports one unambiguous value to everybody. If the
 * server is ever moved off UTC, this keeps telling the truth and a
 * timezone-converting version would not.
 */
const stamp = (v) => {
  if (!v) return null;
  const s = String(v);
  const m = s.match(/^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2})/);
  return m ? `${m[1]} ${m[2]}` : s.slice(0, 16);
};

/** A field the caller's tier does not include renders as a dash, never blank. */
const show = (row, key) => {
  const v = row?.[key];
  return v === undefined || v === null || v === '' ? '—' : String(v);
};

const TABS = [
  { key: 'all',      en: 'Everyone',       sw: 'Wote'              },
  { key: 'verified', en: 'Verified',       sw: 'Waliothibitisha'   },
  { key: 'never',    en: 'Never verified', sw: 'Hawajathibitisha'  },
];

export default function VerificationRegisterPage() {
  const { lang, access } = useAuth();
  const { t } = useTranslation(lang);
  const sw = lang !== 'en';

  const [status, setStatus]   = useState('all');
  const [query, setQuery]     = useState('');
  const [search, setSearch]   = useState('');
  const [offset, setOffset]   = useState(0);

  const [data, setData]       = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError]     = useState('');

  const [incomplete, setIncomplete]       = useState(null);
  const [showIncomplete, setShowIncomplete] = useState(false);

  const canRead = access.loaded && access.can('uthibitisho', 'read');

  // Typing should not fire a request per keystroke on a 1057-row register.
  useEffect(() => {
    const id = setTimeout(() => { setSearch(query.trim()); setOffset(0); }, 350);
    return () => clearTimeout(id);
  }, [query]);

  const load = useCallback(async () => {
    if (!canRead) return;
    setLoading(true);
    setError('');
    try {
      const res = await verificationApi.list({
        status, q: search, limit: VERIFICATIONS_PAGE_DEFAULT, offset,
      });
      setData(res.data?.data ?? null);
    } catch (err) {
      const body = err?.response?.data;
      setError(
        body?.message ||
        (sw ? 'Imeshindwa kupakia daftari.' : 'Could not load the register.')
      );
    } finally {
      setLoading(false);
    }
  }, [canRead, status, search, offset, sw]);

  useEffect(() => { load(); }, [load]);

  const loadIncomplete = useCallback(async () => {
    try {
      const res = await verificationApi.incomplete({ limit: 50 });
      setIncomplete(res.data?.data?.rows ?? []);
    } catch {
      setIncomplete([]);   // a failure here must not disturb the register
    }
  }, []);

  const toggleIncomplete = () => {
    setShowIncomplete((v) => !v);
    if (incomplete === null) loadIncomplete();
  };

  const rows    = data?.rows ?? [];
  const summary = data?.summary ?? null;
  const total   = data?.total ?? 0;

  const coverage = summary && summary.members
    ? Math.round((summary.verified / summary.members) * 100)
    : 0;

  /**
   * Download what is on screen.
   *
   * Client-side, from rows already fetched — so it carries the caller's own
   * field tier and cannot widen it. It exports THIS PAGE, not the whole
   * register, and the button says so: a file that silently holds 100 of 1057
   * rows is worse than no file.
   */
  const exportCsv = () => {
    if (!rows.length) return;
    const cols = [
      ['ahadi_number',     sw ? 'Namba ya Ahadi' : 'Pledge No'],
      ['full_name',        sw ? 'Jina'           : 'Name'],
      ['phone',            sw ? 'Simu'           : 'Phone'],
      ['jumuiya',          sw ? 'Jumuiya'        : 'Community'],
      ['last_verified_at', sw ? 'Mara ya Mwisho' : 'Last Verified'],
      ['verified_count',   sw ? 'Mara Ngapi'     : 'Times'],
    ];
    const esc = (v) => {
      const s = v === undefined || v === null ? '' : String(v);
      return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const body = rows.map((r) => cols.map(([k]) => {
      if (k === 'last_verified_at') return stamp(r[k]) ?? '';
      if (k === 'verified_count')   return r[k] ?? 0;
      return r[k] ?? '';
    }).map(esc).join(','));
    const csv = [cols.map(([, label]) => esc(label)).join(','), ...body].join('\n');

    // ﻿ so Excel opens the Swahili headers as UTF-8 rather than mojibake.
    const blob = new Blob([`﻿${csv}`], { type: 'text/csv;charset=utf-8;' });
    const url  = URL.createObjectURL(blob);
    const a    = document.createElement('a');
    a.href = url;
    a.download = `uthibitisho-${status}-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  if (!access.loaded) {
    return <div className="card"><div className="card-body">{sw ? 'Inapakia…' : 'Loading…'}</div></div>;
  }

  if (!canRead) {
    return (
      <div className="banner banner-danger">
        {sw
          ? 'Daftari la uthibitisho ni la Fedha na Mipango, Katibu Msaidizi na Mchungaji pekee.'
          : 'The verification register is restricted to Fedha na Mipango, the Katibu Msaidizi and the Mchungaji.'}
      </div>
    );
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>

      <div>
        <h1 className="page-title">
          {sw ? 'Uthibitisho wa Simu' : 'Phone Verification'}
        </h1>
        <p className="page-subtitle">
          {sw
            ? 'Washarika waliothibitisha namba zao za simu kwa OTP, na wale ambao hawajawahi — hao hawawezi kuingia kwenye mfumo.'
            : 'Members who have proved their phone number by OTP, and those who never have — the second group cannot sign in at all.'}
        </p>
      </div>

      {error && <div className="banner banner-danger">{error}</div>}

      {/* ── tiles ──────────────────────────────────────────────────────────── */}
      {summary && (
        <div
          style={{
            display: 'grid',
            gap: '0.75rem',
            gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))',
          }}
        >
          <div className="card"><div className="card-body">
            <div className="text-muted">{sw ? 'Washarika' : 'Members'}</div>
            <div className="stat-value" style={{ fontVariantNumeric: 'tabular-nums' }}>
              {num(summary.members)}
            </div>
          </div></div>

          <div className="card"><div className="card-body">
            <div className="text-muted">{sw ? 'Wamethibitisha' : 'Verified'}</div>
            <div className="stat-value" style={{ fontVariantNumeric: 'tabular-nums' }}>
              {num(summary.verified)} <span className="text-muted">· {coverage}%</span>
            </div>
          </div></div>

          <div className="card"><div className="card-body">
            <div className="text-muted">{sw ? 'Hawajathibitisha' : 'Never verified'}</div>
            <div className="stat-value" style={{ fontVariantNumeric: 'tabular-nums' }}>
              {num(summary.never_verified)}
            </div>
          </div></div>

          <div className="card"><div className="card-body">
            <div className="text-muted">{sw ? 'Siku 7 zilizopita' : 'Last 7 days'}</div>
            <div className="stat-value" style={{ fontVariantNumeric: 'tabular-nums' }}>
              {num(summary.verified_week)}
              {summary.verified_today > 0 && (
                <span className="text-muted">
                  {' '}· {num(summary.verified_today)} {sw ? 'leo' : 'today'}
                </span>
              )}
            </div>
          </div></div>
        </div>
      )}

      {/* ── toolbar ────────────────────────────────────────────────────────── */}
      <div className="card">
        <div
          className="card-body"
          style={{ display: 'flex', gap: '0.75rem', alignItems: 'flex-end', flexWrap: 'wrap', justifyContent: 'space-between' }}
        >
          <div style={{ display: 'flex', gap: '0.75rem', alignItems: 'flex-end', flexWrap: 'wrap' }}>
            <div>
              <label className="form-label" htmlFor="vr-status">
                {sw ? 'Onyesha' : 'Show'}
              </label>
              <select
                id="vr-status"
                className="form-select"
                value={status}
                onChange={(e) => { setStatus(e.target.value); setOffset(0); }}
              >
                {TABS.map((tab) => (
                  <option key={tab.key} value={tab.key}>{sw ? tab.sw : tab.en}</option>
                ))}
              </select>
            </div>

            <div>
              <label className="form-label" htmlFor="vr-q">
                {sw ? 'Tafuta' : 'Search'}
              </label>
              <input
                id="vr-q"
                className="form-input"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={sw ? 'Jina, simu au namba ya ahadi' : 'Name, phone or pledge number'}
              />
            </div>
          </div>

          <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={exportCsv}
              disabled={!rows.length}
              title={sw ? 'Hupakua safu zilizoonyeshwa hapa pekee' : 'Downloads only the rows shown on this page'}
            >
              {sw ? 'Pakua ukurasa huu (CSV)' : 'Download this page (CSV)'}
            </button>
            <button type="button" className="btn btn-secondary btn-sm" onClick={load} disabled={loading}>
              {loading ? (sw ? 'Inapakia…' : 'Loading…') : (sw ? 'Onyesha upya' : 'Refresh')}
            </button>
          </div>
        </div>
      </div>

      {/* ── register ───────────────────────────────────────────────────────── */}
      {loading && !data ? (
        <div className="card"><div className="card-body">{sw ? 'Inapakia…' : 'Loading…'}</div></div>
      ) : rows.length === 0 ? (
        <div className="empty-state">
          <div className="empty-state-title">
            {status === 'never'
              ? (sw ? 'Kila msharika amethibitisha' : 'Every member has verified')
              : (sw ? 'Hakuna matokeo' : 'Nothing to show')}
          </div>
          <div className="empty-state-body">
            {search
              ? (sw ? 'Hakuna anayelingana na utafutaji huu.' : 'Nobody matches that search.')
              : status === 'never'
                ? (sw ? 'Hakuna anayesubiri kuthibitisha namba yake.' : 'No member is left to chase.')
                : (sw ? 'Hakuna aliyethibitisha namba yake bado.' : 'No verification has been recorded yet.')}
          </div>
        </div>
      ) : (
        <div className="card">
          <div className="table-wrap" style={{ overflowX: 'auto' }}>
            <table className="data-table">
              <thead>
                <tr>
                  <th>{sw ? 'Namba ya Ahadi' : 'Pledge No'}</th>
                  <th>{sw ? 'Jina'            : 'Name'}</th>
                  <th>{sw ? 'Simu'            : 'Phone'}</th>
                  <th>{sw ? 'Jumuiya'         : 'Community'}</th>
                  <th>{sw ? 'Mara ya Mwisho'  : 'Last Verified'}</th>
                  <th style={{ textAlign: 'right' }}>{sw ? 'Mara' : 'Times'}</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => {
                  const last = stamp(r.last_verified_at);
                  return (
                    <tr key={r.id ?? `${r.ahadi_number}-${r.phone}`}>
                      <td style={{ fontVariantNumeric: 'tabular-nums' }}>{show(r, 'ahadi_number')}</td>
                      <td>{show(r, 'full_name')}</td>
                      <td style={{ fontVariantNumeric: 'tabular-nums' }}>{show(r, 'phone')}</td>
                      <td>{show(r, 'jumuiya')}</td>
                      <td style={{ fontVariantNumeric: 'tabular-nums' }}>
                        {last || (
                          <span className="badge badge-warning">
                            {sw ? 'Hajathibitisha' : 'Never'}
                          </span>
                        )}
                      </td>
                      <td style={{ textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>
                        {r.verified_count ? num(r.verified_count) : '—'}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <div
            className="card-footer"
            style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.75rem', flexWrap: 'wrap' }}
          >
            <div className="text-muted">
              {sw
                ? `Inaonyesha ${num(offset + 1)}–${num(offset + rows.length)} kati ya ${num(total)}`
                : `Showing ${num(offset + 1)}–${num(offset + rows.length)} of ${num(total)}`}
            </div>
            <div style={{ display: 'flex', gap: '0.5rem' }}>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                disabled={offset === 0 || loading}
                onClick={() => setOffset(Math.max(0, offset - VERIFICATIONS_PAGE_DEFAULT))}
              >
                {sw ? 'Nyuma' : 'Previous'}
              </button>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                disabled={offset + rows.length >= total || loading}
                onClick={() => setOffset(offset + VERIFICATIONS_PAGE_DEFAULT)}
              >
                {sw ? 'Mbele' : 'Next'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── incomplete registrations ───────────────────────────────────────── */}
      <div className="card">
        <div
          className="card-body"
          style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.75rem', flexWrap: 'wrap' }}
        >
          <div>
            <div style={{ fontWeight: 600 }}>
              {sw ? 'Usajili usiokamilika' : 'Unfinished registrations'}
            </div>
            <div className="text-muted">
              {sw
                ? 'Namba za simu zilizothibitishwa lakini hazina akaunti — walianza kujisajili na wakaacha.'
                : 'Phone numbers that passed OTP with no account behind them — someone began registering and stopped.'}
            </div>
          </div>
          <button type="button" className="btn btn-ghost btn-sm" onClick={toggleIncomplete}>
            {showIncomplete ? (sw ? 'Ficha' : 'Hide') : (sw ? 'Onyesha' : 'Show')}
          </button>
        </div>

        {showIncomplete && (
          incomplete === null ? (
            <div className="card-body">{sw ? 'Inapakia…' : 'Loading…'}</div>
          ) : incomplete.length === 0 ? (
            <div className="card-body text-muted">
              {sw ? 'Hakuna usajili usiokamilika.' : 'No unfinished registrations.'}
            </div>
          ) : (
            <div className="table-wrap" style={{ overflowX: 'auto' }}>
              <table className="data-table">
                <thead>
                  <tr>
                    <th>{sw ? 'Simu' : 'Phone'}</th>
                    <th>{sw ? 'Ilithibitishwa' : 'Verified'}</th>
                    <th style={{ textAlign: 'right' }}>{sw ? 'Majaribio' : 'Attempts'}</th>
                  </tr>
                </thead>
                <tbody>
                  {incomplete.map((r) => (
                    <tr key={r.phone}>
                      <td style={{ fontVariantNumeric: 'tabular-nums' }}>{r.phone}</td>
                      <td style={{ fontVariantNumeric: 'tabular-nums' }}>{stamp(r.last_verified_at) ?? '—'}</td>
                      <td style={{ textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>{num(r.attempts)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )
        )}
      </div>

    </div>
  );
}