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
 * less. The screen opens on the verified half; the never-verified half has its
 * own full download in the toolbar.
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
 *
 * ── Visual language: same as the pledges screens ────────────────────────────
 * Dark header band with the gold rail; white working cards with a gold top
 * edge on the parchment page; the four figures as one hairline-divided strip;
 * every identifier and figure in mono. Additions are in VR_CSS (vr- prefix),
 * variables only.
 *
 * ⚠ STILL NO ACTIONS. The restyle adds nothing clickable to a row — the
 *   toolbar's refresh, its two CSV downloads and the incomplete-registrations
 *   toggle are the only controls. Nothing here should ever look like a row
 *   menu.
 *
 * ⚠ THE COVERAGE FIGURE IS DRAWN, NOT JUST PRINTED. A thin gold bar under the
 *   strip is filled to the verified percentage. It is the one number on this
 *   screen that answers "how far are we", and it is the only thing that gets a
 *   graphic. It has role="progressbar" and a text label, so it is not the only
 *   carrier of the figure.
 */

import { useState, useEffect, useMemo, useCallback } from 'react';
import { useAuth } from '../../../hooks/useAuth';
import { useTranslation } from '../../../lib/i18n';
import { verificationApi, pledgeApi, VERIFICATIONS_PAGE_DEFAULT } from '../../../lib/api';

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

/**
 * Write a Tanzanian number as 0712 345 678. The spaces stop Excel treating it
 * as a number and dropping the leading zero. Anything else is left as stored.
 */
const csvPhone = (v) => {
  const m = String(v ?? '').replace(/[\s-]/g, '').match(/^(?:\+?255|0)?([67]\d{8})$/);
  return m ? `0${m[1].slice(0, 3)} ${m[1].slice(3, 6)} ${m[1].slice(6)}` : v;
};

/** Turn rows into a CSV and hand it to the browser. cols = [[key, label]]. */
const downloadCsv = (filename, cols, rows) => {
  const esc = (v) => {
    const s = v === undefined || v === null ? '' : String(v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const head = cols.map(([, label]) => esc(label)).join(',');
  const body = rows.map((r) => cols.map(([k]) => esc(k === 'phone' ? csvPhone(r[k]) : r[k])).join(','));
  const csv = [head, ...body].join('\n');

  // A byte-order mark (written as an escape so it cannot be lost in an
  // editor) so Excel opens the Swahili headers as UTF-8 rather than mojibake.
  const blob = new Blob([`\uFEFF${csv}`], { type: 'text/csv;charset=utf-8;' });
  const url  = URL.createObjectURL(blob);
  const a    = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
};

const today = () => new Date().toISOString().slice(0, 10);

/** Same rule as the pledges screen: from October, next year's pledges. */
const defaultPledgeYear = (now = new Date()) =>
  now.getMonth() >= 9 ? now.getFullYear() + 1 : now.getFullYear();

/**
 * Pledge columns for one year's campaigns, matched to members by Namba ya Ahadi.
 *
 * One request per campaign, not one per member. Returns { cols, fill }.
 * A blank cell means no pledge or no amount stated, which is not the same as 0.
 * Totals leave out rejected and inactive pledges.
 */
const loadPledgeColumns = async (campaigns, sw) => {
  const lists = await Promise.all(campaigns.map(async (c) => {
    const res = await pledgeApi.getCampaignPledges(c.id);
    const list = res.data?.data ?? res.data;
    // Stop rather than write a file with silently empty pledge columns.
    if (!Array.isArray(list) || (list.length &&
        !['ahadi_number', 'annual_amount', 'total_paid'].every((k) => k in list[0]))) {
      const got = Array.isArray(list) ? Object.keys(list[0]).join(', ') : typeof list;
      throw new Error(`Unexpected pledge data for "${c.name}". Received: ${got}`);
    }
    return new Map(
      list.filter((p) => p.ahadi_number)
        .map((p) => [String(p.ahadi_number).trim(), p]),
    );
  }));

  const cols = campaigns.flatMap((c) => [
    [`p${c.id}_pledged`, `${c.name} - ${sw ? 'Ahadi'     : 'Pledged'}`],
    [`p${c.id}_paid`,    `${c.name} - ${sw ? 'Imelipwa'  : 'Paid'}`],
    [`p${c.id}_status`,  `${c.name} - ${sw ? 'Hali'      : 'Status'}`],
  ]);
  if (campaigns.length) {
    cols.push(
      ['total_pledged', sw ? 'Jumla ya Ahadi'    : 'Total Pledged'],
      ['total_paid',    sw ? 'Jumla Iliyolipwa'  : 'Total Paid'],
      ['total_balance', sw ? 'Jumla ya Salio'    : 'Total Balance'],
    );
  }

  const fill = (row) => {
    const out = { ...row };
    const key = String(row.ahadi_number ?? '').trim();
    let pledged = 0, paid = 0, balance = 0, found = false;
    campaigns.forEach((c, i) => {
      const p = key ? lists[i].get(key) : undefined;
      if (!p) return;
      const status = p.pledge_status ?? p.status ?? '';
      const stated = Number(p.is_placeholder) !== 1;
      const amount = stated ? Number(p.annual_amount || 0) : 0;
      const given  = Number(p.total_paid || 0);
      out[`p${c.id}_pledged`] = stated ? amount : '';
      out[`p${c.id}_paid`]    = given;
      out[`p${c.id}_status`]  = status;
      if (status === 'rejected' || status === 'inactive') return;
      found = true;
      pledged += amount;
      paid    += given;
      balance += Math.max(0, amount - given);   // overpaying one does not clear another
    });
    if (found) Object.assign(out, { total_pledged: pledged, total_paid: paid, total_balance: balance });
    return out;
  };

  return { cols, fill };
};

const TABS = [
  { key: 'all',      en: 'Everyone',       sw: 'Wote'              },
  { key: 'verified', en: 'Verified',       sw: 'Waliothibitisha'   },
  { key: 'never',    en: 'Never verified', sw: 'Hawajathibitisha'  },
];

// Variables only. Hover and focus live here, not in onMouse* handlers.
const VR_CSS = `
  .vr-page { background: var(--surface-page); min-height: 100%; }

  /* Header band — dark chrome, gold rail */
  .vr-head { position: relative; overflow: hidden; background: var(--navy-dark); }
  .vr-head::before {
    content: ''; position: absolute; left: 0; top: 0; bottom: 0; width: 4px;
    background: linear-gradient(to bottom, var(--gold), var(--gold-dark));
  }

  /* Working cards carry the gold top edge */
  .vr-card { position: relative; overflow: hidden; }
  .vr-card::before {
    content: ''; position: absolute; left: 0; right: 0; top: 0; height: 3px; background: var(--gold);
  }

  /* Figure strip — one band, hairline dividers, no loose boxes */
  .vr-strip {
    display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr));
    gap: 1px; background: var(--border-default);
  }
  .vr-strip > div { background: var(--surface-card); padding: 16px 18px; }
  .vr-label { font-size: 0.625rem; font-weight: 700; letter-spacing: 0.1em; text-transform: uppercase; color: var(--text-tertiary); }
  .vr-fig   { margin-top: 5px; font-size: 1.5rem; font-weight: 800; letter-spacing: -0.02em; line-height: 1.1; color: var(--navy); }
  .vr-fig small { font-size: 0.8125rem; font-weight: 600; letter-spacing: 0; color: var(--text-tertiary); }
  .vr-fig[data-tone='warning'] { color: var(--warning); }

  /* Coverage bar under the strip */
  .vr-bar { height: 4px; background: var(--border-subtle); }
  .vr-bar > i { display: block; height: 100%; background: linear-gradient(90deg, var(--gold-dark), var(--gold)); transition: width .6s var(--ease-default); }

  /* Identifiers */
  .vr-id { font-weight: 800; letter-spacing: 0.04em; color: var(--navy); white-space: nowrap; }

  .vr-page :is(button, a, input, select):focus-visible { outline: 2px solid var(--gold); outline-offset: 2px; }

  @media (prefers-reduced-motion: reduce) {
    .vr-page *, .vr-page *::before, .vr-page *::after { transition-duration: .01ms !important; }
  }
`;

export default function VerificationRegisterPage() {
  const { lang, access } = useAuth();
  const { t } = useTranslation(lang);
  const sw = lang !== 'en';

  const [status, setStatus]   = useState('verified');
  const [query, setQuery]     = useState('');
  const [search, setSearch]   = useState('');
  const [offset, setOffset]   = useState(0);

  const [data, setData]       = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError]     = useState('');
  const [exporting, setExporting] = useState(false);

  const [incomplete, setIncomplete]       = useState(null);
  const [showIncomplete, setShowIncomplete] = useState(false);

  const canRead = access.loaded && access.can('uthibitisho', 'read');
  // The campaign subscriber lists need sadaka:write on the server.
  const canPledges = access.loaded && Boolean(access.can('sadaka', 'write'));

  const [campaigns, setCampaigns]   = useState(null);   // null = not loaded
  const [yearChoice, setYearChoice] = useState(null);

  useEffect(() => {
    if (!canRead || !canPledges) return;
    pledgeApi.getCampaigns()
      .then((res) => setCampaigns(res.data?.data ?? []))
      .catch((err) => setError(err?.message || 'Could not load the campaigns.'));
  }, [canRead, canPledges]);

  const years = useMemo(
    () => [...new Set((campaigns ?? []).map((c) => Number(c.pledge_year)))].sort((a, b) => b - a),
    [campaigns],
  );
  const pledgeYear = yearChoice
    ?? (years.includes(defaultPledgeYear()) ? defaultPledgeYear() : years[0]);

  const pledgeColumns = () =>
    canPledges
      ? loadPledgeColumns(
          (campaigns ?? []).filter((c) => Number(c.pledge_year) === pledgeYear), sw)
      : Promise.resolve({ cols: [], fill: (r) => r });

  // Downloading before the campaigns arrive would drop the pledge columns.
  const pledgesPending = canPledges && campaigns === null;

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

  /** Every row for one filter, page by page. Throws rather than return a short list. */
  const fetchAll = async (forStatus, q) => {
    const all = [];
    let expected = 0;
    for (;;) {
      const res = await verificationApi.list({
        status: forStatus, q, limit: VERIFICATIONS_PAGE_DEFAULT, offset: all.length,
      });
      const page = res.data?.data;
      const got = page?.rows ?? [];
      expected = page?.total ?? 0;
      all.push(...got);
      if (!got.length || all.length >= expected) break;
    }
    if (all.length < expected) {
      throw new Error(sw ? 'Orodha haikukamilika. Jaribu tena.' : 'The list was incomplete. Please try again.');
    }
    return all;
  };

  /** The register columns plus the pledge columns, written to a file. */
  const writeRegisterCsv = async (filename, list) => {
    const pledges = await pledgeColumns();
    downloadCsv(
      filename,
      [
        ['ahadi_number',     sw ? 'Namba ya Ahadi' : 'Pledge No'],
        ['full_name',        sw ? 'Jina'           : 'Name'],
        ['phone',            sw ? 'Simu'           : 'Phone'],
        ['jumuiya',          sw ? 'Jumuiya'        : 'Community'],
        ['last_verified_at', sw ? 'Mara ya Mwisho' : 'Last Verified'],
        ['verified_count',   sw ? 'Mara Ngapi'     : 'Times'],
        ...pledges.cols,
      ],
      list.map((r) => pledges.fill({
        ...r,
        last_verified_at: stamp(r.last_verified_at),
        verified_count:   r.verified_count ?? 0,
      })),
    );
  };

  const runExport = async (job) => {
    setExporting(true);
    setError('');
    try {
      await job();
    } catch (err) {
      setError(err?.message || (sw ? 'Imeshindwa kupakua orodha.' : 'Could not download the list.'));
    } finally {
      setExporting(false);
    }
  };

  /** Only the rows on screen. */
  const exportCsv = () => runExport(() =>
    writeRegisterCsv(`uthibitisho-${status}-${today()}.csv`, rows));

  /** Every member under the current filter and search, across all pages. */
  const exportAllCsv = () => runExport(async () => {
    const all = await fetchAll(status, query.trim());
    if (!all.length) {
      setError(sw ? 'Hakuna matokeo ya kupakua.' : 'There is nothing to download.');
      return;
    }
    await writeRegisterCsv(`uthibitisho-${status}-wote-${today()}.csv`, all);
  });

  /**
   * Download EVERY member who has never verified, whatever is on screen.
   *
   * Pages through the same list endpoint with status 'never', so it carries
   * the caller's own field tier and cannot widen it. The file is written only
   * after every page has arrived: a failed request gives an error, not a
   * short list.
   */
  const exportNeverCsv = async () => {
    setExporting(true);
    setError('');
    try {
      const all = await fetchAll('never', '');
      if (!all.length) {
        setError(sw ? 'Hakuna anayesubiri kuthibitisha.' : 'No member is left to verify.');
        return;
      }
      const pledges = await pledgeColumns();
      downloadCsv(
        `hawajathibitisha-${today()}.csv`,
        [
          ['ahadi_number', sw ? 'Namba ya Ahadi' : 'Pledge No'],
          ['full_name',    sw ? 'Jina'           : 'Name'],
          ['phone',        sw ? 'Simu'           : 'Phone'],
          ['jumuiya',      sw ? 'Jumuiya'        : 'Community'],
          ...pledges.cols,
        ],
        all.map(pledges.fill),
      );
    } catch (err) {
      setError(
        err?.message ||
        (sw ? 'Imeshindwa kupakua orodha.' : 'Could not download the list.')
      );
    } finally {
      setExporting(false);
    }
  };

  // Outside the header band on purpose: someone without the grant should not
  // be shown a screen that looks like the working one.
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
    <div className="vr-page">
      <style>{VR_CSS}</style>

      {/* ── heading: dark chrome, gold rail ─────────────────────────────── */}
      <header
        className="vr-head"
        style={{
          paddingTop: 28, paddingBottom: 30,
          paddingLeft: 'clamp(22px, 4vw, 40px)', paddingRight: 'clamp(22px, 4vw, 40px)',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 12 }}>
          <div style={{ width: 24, height: 1, background: 'rgba(255,255,255,.3)' }} />
          <span style={{ fontSize: 10, fontWeight: 800, letterSpacing: '0.18em', textTransform: 'uppercase', color: 'rgba(255,255,255,.55)' }}>
            {sw ? 'Washarika' : 'Members'}
          </span>
        </div>
        <h1
          className="font-display"
          style={{ fontSize: 'clamp(1.6rem, 4vw, 2.2rem)', fontWeight: 800, lineHeight: 1.05, letterSpacing: '-0.03em', color: 'var(--text-inverse)' }}
        >
          {sw ? 'Uthibitisho wa Simu' : 'Phone Verification'}
        </h1>
        <div style={{ width: 48, height: 3, background: 'var(--gold)', borderRadius: 2, margin: '14px 0' }} />
        <p style={{ fontSize: '0.875rem', color: 'rgba(255,255,255,.65)', lineHeight: 1.7, maxWidth: '62ch' }}>
          {sw
            ? 'Washarika waliothibitisha namba zao za simu kwa OTP, na wale ambao hawajawahi — hao hawawezi kuingia kwenye mfumo.'
            : 'Members who have proved their phone number by OTP, and those who never have — the second group cannot sign in at all.'}
        </p>
      </header>

      <div
        style={{
          display: 'flex', flexDirection: 'column', gap: '1.25rem',
          maxWidth: '80rem', margin: '0 auto',
          padding: '1.5rem 1rem 3.5rem',
        }}
      >

        {error && <div className="banner banner-danger" role="alert">{error}</div>}

        {/* ── figures ───────────────────────────────────────────────────── */}
        {summary && (
          <div className="card vr-card">
            <div className="vr-strip">
              <div>
                <div className="vr-label">{sw ? 'Washarika' : 'Members'}</div>
                <div className="vr-fig font-mono" style={{ fontVariantNumeric: 'tabular-nums' }}>
                  {num(summary.members)}
                </div>
              </div>

              <div>
                <div className="vr-label">{sw ? 'Wamethibitisha' : 'Verified'}</div>
                <div className="vr-fig font-mono" style={{ fontVariantNumeric: 'tabular-nums' }}>
                  {num(summary.verified)} <small>· {coverage}%</small>
                </div>
              </div>

              <div>
                <div className="vr-label">{sw ? 'Hawajathibitisha' : 'Never verified'}</div>
                <div className="vr-fig font-mono" data-tone={summary.never_verified > 0 ? 'warning' : undefined} style={{ fontVariantNumeric: 'tabular-nums' }}>
                  {num(summary.never_verified)}
                </div>
              </div>

              <div>
                <div className="vr-label">{sw ? 'Siku 7 zilizopita' : 'Last 7 days'}</div>
                <div className="vr-fig font-mono" style={{ fontVariantNumeric: 'tabular-nums' }}>
                  {num(summary.verified_week)}
                  {summary.verified_today > 0 && (
                    <small> · {num(summary.verified_today)} {sw ? 'leo' : 'today'}</small>
                  )}
                </div>
              </div>
            </div>
            <div
              className="vr-bar"
              role="progressbar"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={coverage}
              aria-label={sw ? `Uthibitisho: ${coverage}%` : `Verification coverage: ${coverage}%`}
            >
              <i style={{ width: `${coverage}%` }} />
            </div>
          </div>
        )}

        {/* ── toolbar ───────────────────────────────────────────────────── */}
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

              {canPledges && years.length > 0 && (
                <div>
                  <label className="form-label" htmlFor="vr-year">
                    {sw ? 'Mwaka wa ahadi (CSV)' : 'Pledge year (CSV)'}
                  </label>
                  <select
                    id="vr-year"
                    className="form-select"
                    value={pledgeYear}
                    onChange={(e) => setYearChoice(Number(e.target.value))}
                  >
                    {years.map((y) => <option key={y} value={y}>{y}</option>)}
                  </select>
                </div>
              )}
            </div>

            <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center', flexWrap: 'wrap' }}>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={exportCsv}
                disabled={!rows.length || loading || exporting || pledgesPending}
                title={sw ? 'Hupakua safu zilizoonyeshwa hapa pekee' : 'Downloads only the rows shown on this page'}
              >
                {sw ? 'Pakua ukurasa huu (CSV)' : 'Download this page (CSV)'}
              </button>
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={exportAllCsv}
                disabled={exporting || pledgesPending}
                title={sw ? 'Hupakua kurasa zote za chujio na utafutaji huu' : 'Downloads every page for the current filter and search'}
              >
                {exporting
                  ? (sw ? 'Inapakua…' : 'Downloading…')
                  : (sw ? 'Pakua zote (CSV)' : 'Download all (CSV)')}
              </button>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={exportNeverCsv}
                disabled={exporting || pledgesPending}
                title={sw ? 'Hupakua wote ambao hawajathibitisha' : 'Downloads every member who has never verified'}
              >
                {exporting
                  ? (sw ? 'Inapakua…' : 'Downloading…')
                  : (sw ? 'Pakua wasiothibitisha (CSV)' : 'Download never verified (CSV)')}
              </button>
              <button type="button" className="btn btn-secondary btn-sm" style={{ borderRadius: 99 }} onClick={load} disabled={loading}>
                {loading ? (sw ? 'Inapakia…' : 'Loading…') : (sw ? 'Onyesha upya' : 'Refresh')}
              </button>
            </div>
          </div>
        </div>

        {/* ── register ──────────────────────────────────────────────────── */}
        {loading && !data ? (
          <div className="card" aria-busy="true"><div className="card-body">{sw ? 'Inapakia…' : 'Loading…'}</div></div>
        ) : rows.length === 0 ? (
          <div className="empty-state">
            <div style={{ width: 3, height: 28, background: 'var(--gold)', borderRadius: 2, margin: '0 auto 16px' }} />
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
          <div className="card vr-card">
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
                        <td className="font-mono vr-id" style={{ fontVariantNumeric: 'tabular-nums' }}>{show(r, 'ahadi_number')}</td>
                        <td>{show(r, 'full_name')}</td>
                        <td className="font-mono" style={{ fontVariantNumeric: 'tabular-nums' }}>{show(r, 'phone')}</td>
                        <td>{show(r, 'jumuiya')}</td>
                        <td className="font-mono" style={{ fontVariantNumeric: 'tabular-nums' }}>
                          {last || (
                            <span className="badge badge-warning font-sans">
                              {sw ? 'Hajathibitisha' : 'Never'}
                            </span>
                          )}
                        </td>
                        <td className="font-mono" style={{ textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>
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
              <div className="text-muted font-mono" style={{ fontSize: '0.8125rem' }}>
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

        {/* ── incomplete registrations ──────────────────────────────────── */}
        <div className="card">
          <div
            className="card-body"
            style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.75rem', flexWrap: 'wrap' }}
          >
            <div>
              <div className="font-display" style={{ fontWeight: 700, color: 'var(--navy)', letterSpacing: '-0.01em' }}>
                {sw ? 'Usajili usiokamilika' : 'Unfinished registrations'}
              </div>
              <div className="text-muted">
                {sw
                  ? 'Namba za simu zilizothibitishwa lakini hazina akaunti — walianza kujisajili na wakaacha.'
                  : 'Phone numbers that passed OTP with no account behind them — someone began registering and stopped.'}
              </div>
            </div>
            <button type="button" className="btn btn-ghost btn-sm" onClick={toggleIncomplete} aria-expanded={showIncomplete}>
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
                        <td className="font-mono" style={{ fontVariantNumeric: 'tabular-nums' }}>{r.phone}</td>
                        <td className="font-mono" style={{ fontVariantNumeric: 'tabular-nums' }}>{stamp(r.last_verified_at) ?? '—'}</td>
                        <td className="font-mono" style={{ textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>{num(r.attempts)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )
          )}
        </div>

      </div>
    </div>
  );
}