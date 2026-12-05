'use client';
/**
 * app/dashboard/pledges/import/page.jsx
 * ─────────────────────────────────────
 * Stage a year's pledges from a spreadsheet.
 * Ref: BSS-KKKT-2026-008
 *
 * ⚠ THIS SCREEN STAGES. IT DOES NOT IMPORT.
 *
 * Everything it sends lands as a PENDING pledge that counts for nothing —
 * not toward fulfilment, not in the elders' clearance lookup, not in any
 * total. A second person authorises it on the review screen. The copy says
 * "staged" and "awaiting authorisation" throughout and never "imported",
 * because someone reading "982 pledges imported" will reasonably believe the
 * parish accounts have changed, and they have not.
 *
 * THE COLUMN MAP IS WHY THIS WORKS ON ANY SHEET
 * ─────────────────────────────────────────────
 * Rather than hard-coding JENGO / UWAKILI / MFUKO WA ELIMU / MAENDELEO, the
 * campaigns come from the database and the operator maps each spreadsheet
 * column onto one. Headers are auto-matched by name where they obviously
 * agree, and anything unmatched is left for a human. That means the parish's
 * existing register imports as-is, and next year's campaigns need no code.
 *
 * Styling: globals.css classes and CSS variables. Inline styles are LAYOUT
 * ONLY. A hex literal in this file is a bug.
 */

import { useState, useCallback, useMemo, useRef } from 'react';
import Link from 'next/link';
import * as XLSX from 'xlsx';
import { useAuth } from '../../../../hooks/useAuth';
import { useTranslation } from '../../../../lib/i18n';
import { pledgeImportApi, IMPORT_ROWS_MAX } from '../../../../lib/api';

const money = (n) =>
  new Intl.NumberFormat('en-TZ', { maximumFractionDigits: 0 }).format(Number(n || 0));

/** Digits only, not zero — mirrors config/ahadiNumber.js on the server. */
const validAhadi = (v) => {
  const t = String(v ?? '').trim();
  return /^[0-9]{1,32}$/.test(t) && !/^0+$/.test(t);
};

/** Loose header match: case, spaces and punctuation ignored. */
const slug = (s) => String(s ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');

/** A cell that means "did not pledge to this one". */
const isBlank = (v) =>
  v === '' || v === null || v === undefined || Number(v) === 0;

const AHADI_HINTS = ['ahadinumber', 'nambayaahadi', 'ahadi', 'namba', 'pledgenumber'];

export default function PledgeImportPage() {
  const { lang, access } = useAuth();
  const { t } = useTranslation(lang);
  const sw = lang !== 'en';

  const thisYear = new Date().getFullYear();
  const [year, setYear] = useState(thisYear);

  const [campaigns, setCampaigns] = useState(null);
  const [loadingTpl, setLoadingTpl] = useState(false);

  const [fileName, setFileName] = useState(null);
  const [headers, setHeaders]   = useState([]);
  const [sheetRows, setSheetRows] = useState([]);   // array of arrays
  const [parseError, setParseError] = useState('');

  // column index → 'ahadi' | campaign id | '' (ignored)
  const [map, setMap] = useState({});

  const [staging, setStaging] = useState(false);
  const [report, setReport]   = useState(null);
  const fileRef = useRef(null);

  // ── load the year's campaigns ───────────────────────────────────────────
  const loadTemplate = useCallback(async (y) => {
    setLoadingTpl(true);
    setCampaigns(null);
    try {
      const res = await pledgeImportApi.template(y);
      setCampaigns(res.data?.campaigns ?? []);
    } catch (err) {
      setParseError(err.message || 'Could not load campaigns.');
    } finally {
      setLoadingTpl(false);
    }
  }, []);

  // ── download a blank sheet with this year's columns ─────────────────────
  function downloadTemplate() {
    if (!campaigns?.length) return;
    const header = ['NAMBA YA AHADI', ...campaigns.map(c => c.name.toUpperCase())];
    const hint = [
      'Tarakimu tu, mf. 421',
      ...campaigns.map(() => 'Acha wazi kama hakuna ahadi'),
    ];
    const example = ['421', ...campaigns.map((_, i) => (i === 0 ? '120000' : ''))];

    const ws = XLSX.utils.aoa_to_sheet([header, hint, example]);
    ws['!cols'] = header.map(h => ({ wch: Math.max(h.length + 4, 18) }));
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, `Ahadi ${year}`);
    XLSX.writeFile(wb, `ahadi_${year}_template.xlsx`);
  }

  // ── read an uploaded workbook ───────────────────────────────────────────
  const readFile = useCallback(async (file) => {
    setParseError(''); setReport(null); setHeaders([]); setSheetRows([]); setMap({});
    if (!file) return;
    const ext = file.name.split('.').pop().toLowerCase();
    if (!['xlsx', 'xls', 'csv'].includes(ext)) {
      setParseError(sw ? 'Pakia faili la Excel (.xlsx) au CSV.' : 'Upload an Excel (.xlsx) or CSV file.');
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setParseError(sw ? 'Faili ni kubwa mno. Kiwango ni MB 5.' : 'File is too large. Max 5 MB.');
      return;
    }
    try {
      const wb = XLSX.read(await file.arrayBuffer(), { type: 'array', cellDates: false });
      const ws = wb.Sheets[wb.SheetNames[0]];
      const aoa = XLSX.utils.sheet_to_json(ws, { header: 1, defval: '' });

      // Find the header row: the first of the first five that contains
      // anything looking like a pledge-number column.
      let hIdx = 0;
      for (let i = 0; i < Math.min(5, aoa.length); i++) {
        const joined = aoa[i].map(slug).join(' ');
        if (AHADI_HINTS.some(h => joined.includes(h))) { hIdx = i; break; }
      }

      const head = (aoa[hIdx] || []).map(h => String(h ?? '').trim());
      const body = aoa.slice(hIdx + 1).filter(r => r.some(c => String(c ?? '').trim() !== ''));

      if (!head.length) throw new Error('No header row found in that sheet.');

      // Auto-map what is obvious; leave the rest to the operator.
      const auto = {};
      head.forEach((h, i) => {
        const s = slug(h);
        if (!s) return;
        if (AHADI_HINTS.some(x => s.includes(x))) { auto[i] = 'ahadi'; return; }
        const hit = (campaigns ?? []).find(c => slug(c.name).includes(s) || s.includes(slug(c.name)));
        if (hit) auto[i] = String(hit.id);
      });

      setHeaders(head);
      setSheetRows(body);
      setMap(auto);
      setFileName(file.name);
    } catch (err) {
      setParseError(err.message || 'Could not read that file.');
    }
  }, [campaigns, sw]);

  // ── what we would send ──────────────────────────────────────────────────
  const ahadiCol = useMemo(
    () => Object.entries(map).find(([, v]) => v === 'ahadi')?.[0],
    [map]
  );
  const campaignCols = useMemo(
    () => Object.entries(map).filter(([, v]) => v && v !== 'ahadi'),
    [map]
  );

  const prepared = useMemo(() => {
    if (ahadiCol === undefined || !campaignCols.length) return [];
    return sheetRows.map((r, i) => {
      const num = String(r[ahadiCol] ?? '').trim();
      const amounts = {};
      let total = 0;
      for (const [idx, cid] of campaignCols) {
        const cell = r[idx];
        if (isBlank(cell)) continue;
        const n = Number(String(cell).replace(/[,\s]/g, ''));
        if (!Number.isFinite(n) || n <= 0) continue;
        amounts[cid] = n;
        total += n;
      }
      return {
        line: i + 1,
        ahadi_number: num,
        amounts,
        total,
        problem:
          !validAhadi(num) ? (sw ? 'Namba si sahihi' : 'Not a plain number')
          : Object.keys(amounts).length === 0 ? (sw ? 'Hakuna kiasi' : 'No amounts')
          : null,
      };
    });
  }, [sheetRows, ahadiCol, campaignCols, sw]);

  const sendable = prepared.filter(p => !p.problem);
  const grandTotal = sendable.reduce((s, p) => s + p.total, 0);

  async function stage() {
    if (!sendable.length) return;
    setStaging(true);
    setReport(null);
    try {
      const res = await pledgeImportApi.stage(
        year,
        sendable.map(p => ({ ahadi_number: p.ahadi_number, amounts: p.amounts }))
      );
      setReport({ ok: true, ...res.data });
    } catch (err) {
      setReport({ ok: false, message: err.message || 'Staging failed.' });
    } finally {
      setStaging(false);
    }
  }

  // ── gate ────────────────────────────────────────────────────────────────
  if (!access.loaded) {
    return <div className="card"><div className="card-body">{sw ? 'Inapakia…' : 'Loading…'}</div></div>;
  }
  if (!access.can('sadaka', 'write')) {
    return (
      <div className="banner banner-danger">
        {sw ? 'Hauna ruhusa ya kuingiza ahadi.' : 'You do not have permission to import pledges.'}
      </div>
    );
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>

      <div>
        <h1 className="page-title">{sw ? 'Kuingiza Ahadi za Mwaka' : 'Import a Year of Pledges'}</h1>
        <p className="page-subtitle">
          {sw
            ? 'Safu moja kwa kila msharika, safu wima moja kwa kila ahadi. Acha wazi pale asipoahidi.'
            : 'One row per member, one column per campaign. Leave a cell blank where they did not pledge.'}
        </p>
      </div>

      {/* ⚠ The most important sentence on the page. */}
      <div className="banner banner-info">
        {sw
          ? 'Hakuna kitakachoanza kutumika hapa. Kila ahadi itasubiri idhini ya Fedha na Mipango kabla ya kuhesabiwa.'
          : 'Nothing here goes live. Every pledge waits for Fedha na Mipango to authorise it before it counts.'}
      </div>

      {/* ── 1. the year ─────────────────────────────────────────────────── */}
      <div className="card">
        <div className="card-header"><div className="card-title">1 · {sw ? 'Mwaka' : 'Year'}</div></div>
        <div className="card-body" style={{ display: 'flex', gap: '0.75rem', alignItems: 'flex-end', flexWrap: 'wrap' }}>
          <div>
            <label className="form-label" htmlFor="yr">{sw ? 'Mwaka wa ahadi' : 'Pledge year'}</label>
            <input
              id="yr" className="form-input" type="number" min="2000" max="2100"
              style={{ width: '8rem' }}
              value={year}
              onChange={(e) => { setYear(Number(e.target.value)); setCampaigns(null); }}
            />
          </div>
          <button type="button" className="btn btn-primary"
            onClick={() => loadTemplate(year)} disabled={loadingTpl}>
            {loadingTpl ? (sw ? 'Inapakia…' : 'Loading…') : (sw ? 'Pata kampeni' : 'Load campaigns')}
          </button>
          {campaigns?.length > 0 && (
            <button type="button" className="btn btn-secondary" onClick={downloadTemplate}>
              {sw ? 'Pakua fomu (.xlsx)' : 'Download template (.xlsx)'}
            </button>
          )}
        </div>

        {campaigns && (
          <div className="card-footer">
            {campaigns.length === 0 ? (
              <span className="text-danger">
                {sw
                  ? `Hakuna kampeni za ${year}. Tengeneza kwanza — kila ahadi ni ya kampeni.`
                  : `No active campaigns for ${year}. Create them first — every pledge belongs to one.`}
              </span>
            ) : (
              <span className="text-muted">
                {campaigns.length} {sw ? 'kampeni' : 'campaigns'}: {campaigns.map(c => c.name).join(' · ')}
              </span>
            )}
          </div>
        )}
      </div>

      {/* ── 2. the file ─────────────────────────────────────────────────── */}
      {campaigns?.length > 0 && (
        <div className="card">
          <div className="card-header"><div className="card-title">2 · {sw ? 'Faili' : 'The sheet'}</div></div>
          <div className="card-body">
            <input ref={fileRef} type="file" accept=".xlsx,.xls,.csv"
              style={{ display: 'none' }}
              onChange={(e) => { readFile(e.target.files?.[0]); e.target.value = ''; }} />
            <button type="button" className="btn btn-secondary" onClick={() => fileRef.current?.click()}>
              {fileName ? (sw ? 'Badilisha faili' : 'Replace file') : (sw ? 'Chagua faili' : 'Choose a file')}
            </button>
            {fileName && <span className="text-muted" style={{ marginInlineStart: '0.75rem' }}>{fileName}</span>}
            {parseError && <p className="form-error mt-2">{parseError}</p>}
            <p className="form-hint mt-2">
              {sw
                ? 'Faili lako la usharika linafaa. Safu wima zitaunganishwa hatua ifuatayo.'
                : 'Your existing parish sheet works. You map its columns in the next step.'}
            </p>
          </div>
        </div>
      )}

      {/* ── 3. the column map ───────────────────────────────────────────── */}
      {headers.length > 0 && (
        <div className="card">
          <div className="card-header">
            <div className="card-title">3 · {sw ? 'Unganisha safu wima' : 'Map the columns'}</div>
            <span className="text-muted">{sheetRows.length} {sw ? 'safu' : 'rows'}</span>
          </div>
          <div className="table-wrap" style={{ overflowX: 'auto' }}>
            <table className="data-table">
              <thead>
                <tr>
                  <th>{sw ? 'Safu wima kwenye faili' : 'Column in your sheet'}</th>
                  <th>{sw ? 'Mfano' : 'First value'}</th>
                  <th>{sw ? 'Ni nini' : 'Is'}</th>
                </tr>
              </thead>
              <tbody>
                {headers.map((h, i) => (
                  <tr key={i}>
                    <td style={{ fontWeight: 600 }}>{h || <span className="text-muted">({sw ? 'bila jina' : 'unnamed'})</span>}</td>
                    <td className="text-muted">{String(sheetRows[0]?.[i] ?? '')}</td>
                    <td>
                      <select
                        className="form-select"
                        value={map[i] ?? ''}
                        onChange={(e) => setMap(m => ({ ...m, [i]: e.target.value }))}
                        aria-label={`${sw ? 'Unganisha' : 'Map'} ${h}`}
                      >
                        <option value="">{sw ? '— Puuza —' : '— Ignore —'}</option>
                        <option value="ahadi">{sw ? 'Namba ya ahadi' : 'Ahadi number'}</option>
                        {campaigns.map(c => (
                          <option key={c.id} value={String(c.id)}>{c.name}</option>
                        ))}
                      </select>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="card-footer">
            {ahadiCol === undefined && (
              <span className="text-danger">
                {sw ? 'Chagua safu wima ya namba ya ahadi.' : 'One column must be the ahadi number.'}
              </span>
            )}
            {ahadiCol !== undefined && !campaignCols.length && (
              <span className="text-danger">
                {sw ? 'Unganisha angalau kampeni moja.' : 'Map at least one campaign column.'}
              </span>
            )}
            {ahadiCol !== undefined && campaignCols.length > 0 && (
              <span className="text-muted">
                {campaignCols.length} {sw ? 'kampeni zimeunganishwa' : 'campaign columns mapped'}
              </span>
            )}
          </div>
        </div>
      )}

      {/* ── 4. preview ──────────────────────────────────────────────────── */}
      {prepared.length > 0 && (
        <div className="card">
          <div className="card-header">
            <div className="card-title">4 · {sw ? 'Hakiki' : 'Check it'}</div>
            <span className="text-muted">
              {sendable.length} / {prepared.length} {sw ? 'tayari' : 'ready'} · {money(grandTotal)} TZS
            </span>
          </div>
          <div className="table-wrap" style={{ overflowX: 'auto', maxHeight: '22rem' }}>
            <table className="data-table">
              <thead>
                <tr>
                  <th>#</th>
                  <th>{sw ? 'Namba' : 'Ahadi no.'}</th>
                  {campaignCols.map(([, cid]) => (
                    <th key={cid} style={{ textAlign: 'right' }}>
                      {campaigns.find(c => String(c.id) === cid)?.name}
                    </th>
                  ))}
                  <th style={{ textAlign: 'right' }}>{sw ? 'Jumla' : 'Total'}</th>
                  <th>{sw ? 'Hali' : 'Status'}</th>
                </tr>
              </thead>
              <tbody>
                {prepared.slice(0, 200).map(p => (
                  <tr key={p.line}>
                    <td className="text-muted">{p.line}</td>
                    <td style={{ fontVariantNumeric: 'tabular-nums', fontWeight: 600 }}>
                      {p.ahadi_number || '—'}
                    </td>
                    {campaignCols.map(([, cid]) => (
                      <td key={cid} style={{ textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>
                        {p.amounts[cid] ? money(p.amounts[cid]) : <span className="text-muted">—</span>}
                      </td>
                    ))}
                    <td style={{ textAlign: 'right', fontWeight: 600, fontVariantNumeric: 'tabular-nums' }}>
                      {money(p.total)}
                    </td>
                    <td>
                      {p.problem
                        ? <span className="badge badge-danger">{p.problem}</span>
                        : <span className="badge badge-success">{sw ? 'Tayari' : 'Ready'}</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {prepared.length > 200 && (
            <div className="card-body">
              <p className="form-hint">
                {sw ? `Zinaonyeshwa 200 za kwanza kati ya ${prepared.length}.` : `Showing the first 200 of ${prepared.length}.`}
              </p>
            </div>
          )}
          <div className="card-footer" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.75rem' }}>
            <div>
              <div className="text-muted">{sw ? 'Zitatumwa kusubiri idhini' : 'To stage for authorisation'}</div>
              <div className="stat-value" style={{ fontVariantNumeric: 'tabular-nums' }}>
                {sendable.length} <span className="text-muted">· {money(grandTotal)} TZS</span>
              </div>
            </div>
            <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
              {sendable.length > IMPORT_ROWS_MAX && (
                <span className="badge badge-danger">
                  {sw ? `Kiwango ni ${IMPORT_ROWS_MAX}` : `Maximum ${IMPORT_ROWS_MAX} rows`}
                </span>
              )}
              <button type="button" className="btn btn-primary"
                onClick={stage}
                disabled={staging || !sendable.length || sendable.length > IMPORT_ROWS_MAX}>
                {staging
                  ? (sw ? 'Inatuma…' : 'Staging…')
                  : (sw ? `Tuma ${sendable.length} kusubiri idhini` : `Stage ${sendable.length} for authorisation`)}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── 5. what happened ────────────────────────────────────────────── */}
      {report && (
        <div className={`banner ${report.ok ? 'banner-success' : 'banner-danger'}`} role="status">
          {report.ok ? (
            <div style={{ width: '100%' }}>
              <strong>{report.message}</strong>
              <div className="text-muted mt-1">
                {sw ? 'Hazihesabiwi bado.' : 'They do not count yet.'}{' '}
                {report.summary?.skipped > 0 && (
                  <>{report.summary.skipped} {sw ? 'zimerukwa' : 'skipped'}. </>
                )}
              </div>
              {report.summary?.skipped > 0 && (
                <ul style={{ margin: '0.5rem 0 0', paddingInlineStart: '1.25rem', maxHeight: '12rem', overflowY: 'auto' }}>
                  {report.results.filter(r => r.status !== 'staged').slice(0, 50).map(r => (
                    <li key={r.row}>
                      {sw ? 'Safu' : 'Row'} {r.row}
                      {r.ahadi_number ? ` (${r.ahadi_number})` : ''}: {r.reason}
                    </li>
                  ))}
                </ul>
              )}
              <div style={{ marginTop: '0.75rem' }}>
                <Link href={`/dashboard/pledges/import/${report.batch}`} className="btn btn-primary btn-sm">
                  {sw ? 'Nenda kwenye idhini →' : 'Go to authorisation →'}
                </Link>
              </div>
            </div>
          ) : report.message}
        </div>
      )}

      <div>
        <Link href="/dashboard/pledges/import/batches" className="btn btn-ghost btn-sm">
          {sw ? 'Ona maingizo yote →' : 'View all imports →'}
        </Link>
      </div>
    </div>
  );
}