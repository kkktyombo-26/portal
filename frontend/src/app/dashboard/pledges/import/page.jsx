'use client';
/**
 * app/dashboard/pledges/import/page.jsx
 * ─────────────────────────────────────
 * Stage a year's pledges from a spreadsheet.
 * Ref: BSS-KKKT-2026-008, extended by 009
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
 * THREE COLUMNS PER CAMPAIGN (009)
 * ────────────────────────────────
 * The register does not carry one figure per campaign. It carries what the
 * member pledged, what they have paid so far, and what is left. Only the
 * first two are stored: pledged becomes the pledge, paid becomes an opening
 * payment beside it, and the balance is recomputed from those two for the
 * rest of the year.
 *
 * The sheet's own balance column IS read — and checked. Where it disagrees
 * with pledged minus paid, the row is flagged and carries that flag into the
 * database, because one of the three figures in the register is then wrong
 * and this screen is the last place anyone will notice.
 *
 * THE COLUMN MAP IS WHY THIS WORKS ON ANY SHEET
 * ─────────────────────────────────────────────
 * Rather than hard-coding JENGO / UWAKILI / MFUKO WA ELIMU / MAENDELEO, the
 * campaigns come from the database and the operator maps each spreadsheet
 * column onto a campaign AND a role. Both header shapes are read: one row of
 * combined names ("JENGO - UMELIPA"), or two rows with the campaign merged
 * across its three columns and AHADI / UMELIPA / BAKI underneath. Anything
 * not matched automatically is left for a human.
 *
 * VISUAL LANGUAGE
 * Chrome is dark, content is not: a dark page header with a gold rule, light
 * cards for the form and tables, numbered steps because this IS a sequence.
 *
 * Styling: globals.css classes and CSS variables. Inline styles are LAYOUT
 * ONLY. A hex literal in this file is a bug.
 */

import { useState, useCallback, useMemo, useRef, useEffect, Fragment } from 'react';
import Link from 'next/link';
import * as XLSX from 'xlsx';
import { useAuth } from '../../../../hooks/useAuth';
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

const ROLES = ['pledged', 'paid', 'balance'];

const ROLE_LABELS = {
  pledged: { sw: 'Ahadi',   en: 'Pledged' },
  paid:    { sw: 'Umelipa', en: 'Paid' },
  balance: { sw: 'Baki',    en: 'Balance' },
};

/**
 * Fallback only. The live vocabulary comes from the template response, so
 * that the server and this screen match headers with ONE list — see
 * ROLE_WORDS in controllers/pledgeImportController.js. This copy exists for
 * the moment before the template has loaded and for an older server that
 * does not send it.
 */
const DEFAULT_ROLE_WORDS = {
  pledged: ['ahadi', 'pledged', 'pledge', 'kiasi', 'amount'],
  paid:    ['umelipa', 'amelipa', 'paid', 'malipo', 'alipa', 'lipwa'],
  balance: ['baki', 'bakaa', 'balance', 'deni', 'salio', 'remainder'],
};

/* A pledge-number column says "namba" or stands alone. Checked BEFORE the
 * campaign match and deliberately narrow: "JENGO - AHADI" also contains the
 * word ahadi, and mapping that to the member's pledge number would read every
 * member's JENGO figure as their identity. */
// Deliberately narrow, and checked BEFORE any campaign match. A bare 'no'
// used to be in here and matched almost anything — "NOTES", "NOMBA", a
// campaign called "NOEL" — so it is gone.
const NUMBER_HINTS  = ['nambayaahadi', 'namba', 'ahadinumber', 'ahadino',
                       'pledgenumber', 'memberno', 'membernumber'];
const BARE_AHADI    = ['ahadi', 'ahadino'];

/**
 * A money cell as the parish types it: "50,000", "50000/=", "Tsh 50,000", a
 * blank, a dash, or a number XLSX already parsed.
 *
 * null  = nothing in this cell
 * NaN   = something is in it and it is not a number
 *
 * The two are different. A blank Umelipa means nothing has been paid; "n/a"
 * typed there means the sheet needs a person. Mirrors parseMoney() on the
 * server, which has the last word.
 */
function parseMoney(value) {
  if (value === null || value === undefined) return null;
  if (typeof value === 'number') return Number.isFinite(value) ? value : NaN;
  const raw = String(value).trim();
  if (raw === '' || raw === '-' || raw === '–' || raw === '—') return null;
  const cleaned = raw.replace(/[\s,'` ]|\/=|tsh\.?|tzs/gi, '');
  if (cleaned === '') return null;
  if (!/^-?\d+(\.\d+)?$/.test(cleaned)) return NaN;
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : NaN;
}

const PAGE_CSS = `
  .ca-head { background: var(--navy-dark); border-left: 4px solid var(--gold); color: var(--text-inverse); }
  .ca-eyebrow { font-size: 0.625rem; font-weight: 700; letter-spacing: 0.18em; text-transform: uppercase; color: var(--gold); }
  .ca-head .ca-title { color: var(--text-inverse); font-size: clamp(1.5rem, 3vw, 2.25rem); font-weight: 700; line-height: 1.1; letter-spacing: -0.03em; }
  .ca-rule { width: 48px; height: 3px; border-radius: 2px; background: var(--gold); }
  .ca-head .ca-sub { color: rgba(255,255,255,.62); font-size: 0.875rem; line-height: 1.7; }
  .ca-head .ca-label { color: rgba(255,255,255,.45); font-size: 0.625rem; font-weight: 700; letter-spacing: 0.14em; text-transform: uppercase; }
  .ca-figure { font-size: 1.5rem; font-weight: 700; line-height: 1.2; white-space: nowrap; font-variant-numeric: tabular-nums; }
  .ca-step { color: var(--gold); font-size: 0.75rem; font-weight: 700; margin-inline-end: 0.625rem; }
  .ca-num { font-variant-numeric: tabular-nums; white-space: nowrap; }
  .ca-strong { font-weight: 700; }
`;

export default function PledgeImportPage() {
  const { lang, access } = useAuth();
  const sw = lang !== 'en';
  const roleLabel = useCallback((r) => ROLE_LABELS[r][sw ? 'sw' : 'en'], [sw]);

  const thisYear = new Date().getFullYear();
  const [year, setYear] = useState(thisYear);

  const [campaigns, setCampaigns] = useState(null);
  const [roleWords, setRoleWords] = useState(DEFAULT_ROLE_WORDS);
  const [loadingTpl, setLoadingTpl] = useState(false);

  const [fileName, setFileName]     = useState(null);
  const [headers, setHeaders]       = useState([]);
  const [headerRows, setHeaderRows] = useState(1);
  const [sheetRows, setSheetRows]   = useState([]);   // [{ cells, sheetRow }]
  const [parseError, setParseError] = useState('');

  // column index → 'ahadi' | '<campaignId>:<role>' | '' (ignored)
  const [map, setMap] = useState({});

  const [staging, setStaging] = useState(false);
  const [report, setReport]   = useState(null);
  const fileRef = useRef(null);

  // ── the role a header word names ────────────────────────────────────────
  const roleOf = useCallback((text) => {
    const s = slug(text);
    if (!s) return null;
    // Longest word first, so "jumlayaahadi" is not beaten by "ahadi" sitting
    // inside another role's phrase.
    const hits = [];
    for (const role of ROLES) {
      for (const w of (roleWords[role] ?? [])) {
        const ws = slug(w);
        if (ws && s.includes(ws)) hits.push({ role, len: ws.length });
      }
    }
    if (!hits.length) return null;
    hits.sort((a, b) => b.len - a.len);
    return hits[0].role;
  }, [roleWords]);

  // Column mappings hold campaign ids, which belong to one year. Anything read
  // under the previous campaign list has to go with it.
  const resetSheet = useCallback(() => {
    setFileName(null); setHeaders([]); setSheetRows([]); setMap({});
    setReport(null); setParseError('');
  }, []);

  // ── load the year's campaigns ───────────────────────────────────────────
  const loadTemplate = useCallback(async (y) => {
    setLoadingTpl(true);
    setCampaigns(null);
    resetSheet();
    try {
      const res = await pledgeImportApi.template(y);
      setCampaigns(res.data?.campaigns ?? []);
      if (res.data?.role_words) setRoleWords(res.data.role_words);
    } catch (err) {
      setParseError(err.message || 'Could not load campaigns.');
    } finally {
      setLoadingTpl(false);
    }
  }, [resetSheet]);

  // ── download a blank sheet in the shape we read ─────────────────────────
  function downloadTemplate() {
    if (!campaigns?.length) return;

    // Two rows, the campaign merged over its three columns — the layout the
    // parish already uses, so a filled template and an existing register map
    // the same way.
    const top  = ['NAMBA YA AHADI', ...campaigns.flatMap(c => [c.name.toUpperCase(), '', ''])];
    const sub  = ['', ...campaigns.flatMap(() => ['AHADI', 'UMELIPA', 'BAKI'])];
    const hint = [
      sw ? 'Tarakimu tu, mf. 421' : 'Digits only, e.g. 421',
      ...campaigns.flatMap(() => [
        sw ? 'Aliyoahidi' : 'Pledged',
        sw ? 'Aliyolipa'  : 'Paid so far',
        sw ? 'Hiari — tunahakiki' : 'Optional — we check it',
      ]),
    ];
    const example = ['421', ...campaigns.flatMap((_, i) => (i === 0 ? ['120000', '45000', '75000'] : ['', '', '']))];

    const ws = XLSX.utils.aoa_to_sheet([top, sub, hint, example]);
    ws['!merges'] = campaigns.map((_, i) => ({
      s: { r: 0, c: 1 + i * 3 },
      e: { r: 0, c: 3 + i * 3 },
    }));
    ws['!cols'] = top.map((_, i) => ({ wch: i === 0 ? 18 : 14 }));

    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, `Ahadi ${year}`);
    XLSX.writeFile(wb, `ahadi_${year}_template.xlsx`);
  }

  // ── read an uploaded workbook ───────────────────────────────────────────
  const readFile = useCallback(async (file) => {
    setParseError(''); setReport(null); setFileName(null); setHeaders([]); setSheetRows([]); setMap({});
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

      // Find the header row: the first of the first six that names a pledge
      // number or a campaign.
      let hIdx = 0;
      for (let i = 0; i < Math.min(6, aoa.length); i++) {
        const cells = (aoa[i] || []).map(c => String(c ?? '').trim());
        const joined = cells.map(slug).join(' ');
        const namesNumber   = NUMBER_HINTS.some(h => joined.includes(h)) || joined.includes('ahadi');
        const namesCampaign = (campaigns ?? []).some(c => joined.includes(slug(c.name)));
        if (namesNumber || namesCampaign) { hIdx = i; break; }
      }

      const top  = (aoa[hIdx] || []).map(c => String(c ?? '').trim());
      const next = (aoa[hIdx + 1] || []).map(c => String(c ?? '').trim());

      // ── One header row, or two? ──────────────────────────────────────
      // Two when the row below the campaign names is made of role words and
      // carries no figures. A merged campaign cell leaves its neighbours
      // blank, so the campaign name is forward-filled across them.
      //
      // Guessing wrong in either direction is visible rather than silent: a
      // misread header leaves columns unmapped, which step 3 refuses to
      // proceed past.
      const roleHits = next.filter(c => c && roleOf(c)).length;
      const numeric  = next.filter(c => c !== '' && parseMoney(c) !== null && !Number.isNaN(parseMoney(c))).length;
      const twoRow   = roleHits >= 2 && numeric === 0;

      let labels, campaignRow, roleRow, dataFrom;
      if (twoRow) {
        const width = Math.max(top.length, next.length);
        campaignRow = [];
        let carry = '';
        for (let i = 0; i < width; i++) {
          const cell = top[i] ?? '';
          if (cell !== '') carry = cell;
          campaignRow[i] = carry;
        }
        roleRow = next;
        labels = campaignRow.map((c, i) =>
          [c, next[i] ?? ''].filter(x => x !== '').join(' · '));
        dataFrom = hIdx + 2;
      } else {
        campaignRow = top;
        roleRow = top.map(() => '');
        labels = top;
        dataFrom = hIdx + 1;
      }

      // Each row keeps the line number it has IN THE SPREADSHEET, because
      // that is the only number an operator can act on. Counting the data
      // rows from 1 would tell them "row 2" when the cell they must fix is
      // on row 4 — and on a 982-row register that is the difference between
      // finding a bad figure and hunting for it. Blank rows are dropped
      // here too, so an index into this array drifts further still.
      const body = aoa.slice(dataFrom)
        .map((cells, i) => ({ cells: cells || [], sheetRow: dataFrom + i + 1 }))
        .filter(r => r.cells.some(c => String(c ?? '').trim() !== ''));

      if (!labels.some(l => l !== '')) throw new Error('No header row found in that sheet.');

      // ── Auto-map ─────────────────────────────────────────────────────
      const auto = {};
      const seen = new Set();            // `${campaignId}:${role}` already taken

      labels.forEach((label, i) => {
        const campaignPart = String(campaignRow[i] ?? '');
        const rolePart     = twoRow ? String(roleRow[i] ?? '') : label;
        const s = slug(label);
        if (!s) return;

        // ── The pledge-number column is claimed FIRST ─────────────────
        // Not after the campaign match, which is where it used to sit and
        // where it was a trap: a campaign named "AHADI" slugs to `ahadi`,
        // and "NAMBA YA AHADI" contains it. The number column would have
        // matched that campaign and every member's pledge figure would have
        // been read as their identity, silently, for the whole register.
        //
        // "namba" is the deciding word. A campaign is never called that, and
        // every parish sheet uses it for the member's number.
        if (NUMBER_HINTS.some(h => s.includes(h))) {
          if (!Object.values(auto).includes('ahadi')) auto[i] = 'ahadi';
          return;
        }

        const hit = (campaigns ?? []).find(c => {
          const cs = slug(c.name);
          return cs && (slug(campaignPart).includes(cs) || s.includes(cs));
        });

        if (!hit) {
          // No campaign and no "namba". A column that is just "AHADI" with
          // nothing else is the member's number — that is how the older
          // sheets wrote it.
          if (BARE_AHADI.includes(s)) {
            if (!Object.values(auto).includes('ahadi')) auto[i] = 'ahadi';
          }
          return;
        }

        // A campaign column. Its role comes from the sub-header on a two-row
        // sheet, otherwise from the rest of the combined name. With no role
        // word at all it is the pledge figure, which is how a one-column-per-
        // campaign sheet reads — the shape this screen started with.
        const role = roleOf(rolePart) ?? roleOf(label) ?? 'pledged';
        const key = `${hit.id}:${role}`;
        if (seen.has(key)) return;        // a repeated role: leave to a human
        seen.add(key);
        auto[i] = key;
      });

      setHeaders(labels);
      setHeaderRows(twoRow ? 2 : 1);
      setSheetRows(body);
      setMap(auto);
      setFileName(file.name);
    } catch (err) {
      setParseError(err.message || 'Could not read that file.');
    }
  }, [campaigns, sw, roleOf]);

  // ── what we would send ──────────────────────────────────────────────────
  const ahadiCol = useMemo(
    () => Object.entries(map).find(([, v]) => v === 'ahadi')?.[0],
    [map]
  );

  /** [[colIndex, campaignId, role]] for every mapped money column. */
  const moneyCols = useMemo(
    () => Object.entries(map)
      .filter(([, v]) => v && v !== 'ahadi')
      .map(([idx, v]) => {
        const [cid, role] = String(v).split(':');
        return [idx, cid, role || 'pledged'];
      }),
    [map]
  );

  /** Campaigns that have at least a pledged column mapped, in sheet order. */
  const mappedCampaigns = useMemo(() => {
    const order = [];
    for (const [, cid] of moneyCols) if (!order.includes(cid)) order.push(cid);
    return order.map(cid => ({
      id: cid,
      name: campaigns?.find(c => String(c.id) === cid)?.name ?? cid,
      roles: ROLES.filter(r => moneyCols.some(([, c, rr]) => c === cid && rr === r)),
    }));
  }, [moneyCols, campaigns]);

  const hasPledgedColumn = mappedCampaigns.some(c => c.roles.includes('pledged'));

  // Two columns mapped to the same thing: one would silently overwrite the
  // other, so staging waits until the operator picks one.
  const hasDuplicateMap = useMemo(() => {
    const used = Object.values(map).filter(Boolean);
    return new Set(used).size !== used.length;
  }, [map]);

  const prepared = useMemo(() => {
    if (ahadiCol === undefined || !moneyCols.length) return [];

    return sheetRows.map((row) => {
      const r = row.cells;
      const num = String(r[ahadiCol] ?? '').trim();

      const cells = {};         // campaignId → { pledged, paid, balance }
      const unreadable = [];

      for (const [idx, cid, role] of moneyCols) {
        const n = parseMoney(r[idx]);
        if (n === null) continue;
        if (Number.isNaN(n)) {
          const name = mappedCampaigns.find(c => c.id === cid)?.name ?? cid;
          unreadable.push(`${name} ${roleLabel(role)}`);
          continue;
        }
        cells[cid] = cells[cid] || {};
        cells[cid][role] = n;
      }

      const amounts = {};
      const flags = [];
      let total = 0, totalPaid = 0;

      for (const [cid, v] of Object.entries(cells)) {
        const pledged = v.pledged ?? 0;
        const paid    = v.paid ?? 0;
        const name    = mappedCampaigns.find(c => c.id === cid)?.name ?? cid;

        // Neither pledged nor paid: not on this campaign. Blank and zero say
        // the same thing and neither is an error.
        if (!pledged && !paid) continue;

        if (!pledged && paid) {
          unreadable.push(sw
            ? `${name}: ${money(paid)}/= imelipwa bila ahadi`
            : `${name}: ${money(paid)}/= paid with no pledge`);
          continue;
        }

        if (v.balance !== undefined && v.balance !== pledged - paid) {
          flags.push(sw
            ? `${name}: baki ${money(v.balance)}/=, lakini ${money(pledged)} − ${money(paid)} = ${money(pledged - paid)}`
            : `${name}: sheet says ${money(v.balance)}/= left, but ${money(pledged)} − ${money(paid)} = ${money(pledged - paid)}`);
        }
        if (paid > pledged) {
          flags.push(sw
            ? `${name}: amelipa ${money(paid)}/= kuliko ahadi ya ${money(pledged)}/=`
            : `${name}: paid ${money(paid)}/= against a pledge of ${money(pledged)}/=`);
        }

        amounts[cid] = {
          pledged,
          paid,
          ...(v.balance !== undefined ? { balance: v.balance } : {}),
        };
        total += pledged;
        totalPaid += paid;
      }

      return {
        // The spreadsheet's own line number, not a count of data rows.
        line: row.sheetRow,
        ahadi_number: num,
        amounts,
        cells,
        total,
        totalPaid,
        balance: total - totalPaid,
        flags,
        problem:
          !validAhadi(num) ? (sw ? 'Namba si sahihi' : 'Not a plain number')
          : unreadable.length ? unreadable.join('; ')
          : Object.keys(amounts).length === 0 ? (sw ? 'Hakuna kiasi' : 'No amounts')
          : null,
      };
    });
  }, [sheetRows, ahadiCol, moneyCols, mappedCampaigns, sw, roleLabel]);

  const sendable    = prepared.filter(p => !p.problem);
  const flaggedRows = sendable.filter(p => p.flags.length);
  const grandTotal  = sendable.reduce((s, p) => s + p.total, 0);
  const grandPaid   = sendable.reduce((s, p) => s + p.totalPaid, 0);

  // A mapping change invalidates a staging report from the previous mapping.
  useEffect(() => { setReport(null); }, [map]);

  async function stage() {
    if (!sendable.length || hasDuplicateMap || report?.ok) return;
    setStaging(true);
    setReport(null);
    try {
      const res = await pledgeImportApi.stage(
        year,
        sendable.map(p => ({ ahadi_number: p.ahadi_number, amounts: p.amounts }))
      );
      // The server numbers its results by position in the array it was sent,
      // which is `sendable` — already missing every row this screen refused.
      // Translated back to spreadsheet lines before anyone reads them.
      setReport({ ok: true, sheetLines: sendable.map(p => p.line), ...res.data });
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
            {sw ? 'Kuingiza Ahadi za Mwaka' : 'Import a Year of Pledges'}
          </h1>
          <div className="ca-rule" style={{ margin: '0.875rem 0' }} />
          <p className="ca-sub" style={{ maxWidth: '52ch' }}>
            {sw
              ? 'Safu moja kwa kila msharika. Kwa kila ahadi: aliyoahidi, aliyolipa, na kilichobaki.'
              : 'One row per member. For each campaign: what they pledged, what they have paid, and what is left.'}
          </p>
        </div>

        {/* Shown only once a sheet has been read — no zeros before that. */}
        {prepared.length > 0 && (
          <div style={{ display: 'flex', gap: '2rem', flexWrap: 'wrap' }}>
            <div>
              <p className="ca-label font-mono">{sw ? 'Tayari' : 'Ready'}</p>
              <p className="ca-figure font-mono">{sendable.length} / {prepared.length}</p>
            </div>
            <div>
              <p className="ca-label font-mono">{sw ? 'Ahadi (TZS)' : 'Pledged (TZS)'}</p>
              <p className="ca-figure font-mono">{money(grandTotal)}</p>
            </div>
          </div>
        )}
      </header>

      {/* ⚠ The most important sentence on the page. */}
      <div className="banner banner-info">
        {sw
          ? 'Hakuna kitakachoanza kutumika hapa. Kila ahadi na kila malipo yatasubiri idhini ya Fedha na Mipango kabla ya kuhesabiwa.'
          : 'Nothing here goes live. Every pledge, and the money paid beside it, waits for Fedha na Mipango to authorise it before it counts.'}
      </div>

      {/* ── 1. the year ─────────────────────────────────────────────────── */}
      <div className="card">
        <div className="card-header"><div className="card-title"><span className="ca-step font-mono">01</span>{sw ? 'Mwaka' : 'Year'}</div></div>
        <div className="card-body" style={{ display: 'flex', gap: '0.75rem', alignItems: 'flex-end', flexWrap: 'wrap' }}>
          <div>
            <label className="form-label" htmlFor="yr">{sw ? 'Mwaka wa ahadi' : 'Pledge year'}</label>
            <input
              id="yr" className="form-input" type="number" min="2000" max="2100"
              style={{ width: '8rem' }}
              value={year}
              disabled={loadingTpl || staging}
              onChange={(e) => { setYear(Number(e.target.value)); setCampaigns(null); resetSheet(); }}
            />
          </div>
          <button type="button" className="btn btn-primary"
            onClick={() => loadTemplate(year)} disabled={loadingTpl || staging}>
            {loadingTpl ? (sw ? 'Inapakia…' : 'Loading…') : (sw ? 'Pata kampeni' : 'Load campaigns')}
          </button>
          {campaigns?.length > 0 && (
            <button type="button" className="btn btn-secondary" onClick={downloadTemplate}>
              {sw ? 'Pakua fomu (.xlsx)' : 'Download template (.xlsx)'}
            </button>
          )}
        </div>

        {parseError && !campaigns?.length && (
          <div className="card-footer"><span className="form-error">{parseError}</span></div>
        )}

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
          <div className="card-header"><div className="card-title"><span className="ca-step font-mono">02</span>{sw ? 'Faili' : 'The sheet'}</div></div>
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
                ? 'Faili lako la usharika linafaa — kichwa cha safu moja au mbili. Safu wima zitaunganishwa hatua ifuatayo.'
                : 'Your existing parish sheet works — one header row or two. You map its columns in the next step.'}
            </p>
          </div>
        </div>
      )}

      {/* ── 3. the column map ───────────────────────────────────────────── */}
      {headers.length > 0 && (
        <div className="card">
          <div className="card-header">
            <div className="card-title"><span className="ca-step font-mono">03</span>{sw ? 'Unganisha safu wima' : 'Map the columns'}</div>
            <span className="text-muted">
              {sheetRows.length} {sw ? 'safu' : 'rows'} ·{' '}
              {headerRows === 2
                ? (sw ? 'kichwa cha safu mbili' : 'two-row header')
                : (sw ? 'kichwa cha safu moja' : 'single header row')}
            </span>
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
                    <td style={{ fontWeight: 600 }}>
                      {h || <span className="text-muted">({sw ? 'bila jina' : 'unnamed'})</span>}
                    </td>
                    <td className="text-muted">{String(sheetRows[0]?.cells[i] ?? '')}</td>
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
                          <optgroup key={c.id} label={c.name}>
                            {ROLES.map(r => (
                              <option key={r} value={`${c.id}:${r}`}>
                                {c.name} · {roleLabel(r)}
                              </option>
                            ))}
                          </optgroup>
                        ))}
                      </select>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="card-footer" style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem', alignItems: 'flex-start' }}>
            {hasDuplicateMap && (
              <span className="text-danger">
                {sw
                  ? 'Safu wima mbili zimeunganishwa na kitu kimoja. Puuza mojawapo.'
                  : 'Two columns are mapped to the same thing. Set one of them to Ignore.'}
              </span>
            )}
            {ahadiCol === undefined && (
              <span className="text-danger">
                {sw ? 'Chagua safu wima ya namba ya ahadi.' : 'One column must be the ahadi number.'}
              </span>
            )}
            {ahadiCol !== undefined && !hasPledgedColumn && (
              <span className="text-danger">
                {sw
                  ? 'Unganisha angalau safu wima moja ya Ahadi (aliyoahidi).'
                  : 'Map at least one Pledged column — paid figures alone cannot be imported.'}
              </span>
            )}
            {ahadiCol !== undefined && hasPledgedColumn && (
              <>
                <span className="text-muted">
                  {mappedCampaigns.length} {sw ? 'kampeni' : 'campaigns'} ·{' '}
                  {moneyCols.length} {sw ? 'safu wima za fedha' : 'money columns'}
                </span>
                {mappedCampaigns.filter(c => !c.roles.includes('paid')).length > 0 && (
                  <span className="text-muted">
                    {sw
                      ? `Bila safu ya Umelipa: ${mappedCampaigns.filter(c => !c.roles.includes('paid')).map(c => c.name).join(', ')} — zitachukuliwa kama hazina malipo.`
                      : `No Paid column mapped for ${mappedCampaigns.filter(c => !c.roles.includes('paid')).map(c => c.name).join(', ')} — they will import as nothing paid yet.`}
                  </span>
                )}
              </>
            )}
          </div>
        </div>
      )}

      {/* ── 4. preview ──────────────────────────────────────────────────── */}
      {prepared.length > 0 && (
        <div className="card">
          <div className="card-header">
            <div className="card-title"><span className="ca-step font-mono">04</span>{sw ? 'Hakiki' : 'Check it'}</div>
            <span className="text-muted">
              {sendable.length} / {prepared.length} {sw ? 'tayari' : 'ready'}
            </span>
          </div>

          {flaggedRows.length > 0 && (
            <div className="card-body" style={{ paddingBottom: 0 }}>
              <div className="banner banner-warning">
                <div style={{ width: '100%' }}>
                  <strong>
                    {flaggedRows.length}{' '}
                    {sw
                      ? 'safu zina hesabu zisizolingana.'
                      : flaggedRows.length === 1 ? 'row has figures that do not add up.' : 'rows have figures that do not add up.'}
                  </strong>
                  <div className="text-muted mt-1">
                    {sw
                      ? 'Zitatumwa na alama. Fedha na Mipango haitaweza kuidhinisha fungu lote hadi izikague.'
                      : 'They stage with a flag. Fedha na Mipango cannot authorise the batch as a whole until these are looked at.'}
                  </div>
                  <ul style={{ margin: '0.5rem 0 0', paddingInlineStart: '1.25rem', maxHeight: '9rem', overflowY: 'auto' }}>
                    {flaggedRows.slice(0, 25).map(p => (
                      <li key={p.line}>
                        {sw ? 'Safu' : 'Row'} {p.line} ({p.ahadi_number}): {p.flags.join('; ')}
                      </li>
                    ))}
                  </ul>
                </div>
              </div>
            </div>
          )}

          <div className="table-wrap" style={{ overflowX: 'auto', maxHeight: '22rem' }}>
            <table className="data-table">
              <thead>
                {/* Campaign over its three figures — the sheet's own shape. */}
                <tr>
                  <th rowSpan={2}>#</th>
                  <th rowSpan={2}>{sw ? 'Namba' : 'Ahadi no.'}</th>
                  {mappedCampaigns.map(c => (
                    <th key={c.id} colSpan={3} style={{ textAlign: 'center' }}>{c.name}</th>
                  ))}
                  <th colSpan={3} style={{ textAlign: 'center' }}>{sw ? 'Jumla' : 'Total'}</th>
                  <th rowSpan={2}>{sw ? 'Hali' : 'Status'}</th>
                </tr>
                <tr>
                  {mappedCampaigns.flatMap(c => ROLES.map(r => (
                    <th key={`${c.id}:${r}`} style={{ textAlign: 'right', fontWeight: 400 }}>
                      {roleLabel(r)}
                    </th>
                  )))}
                  {ROLES.map(r => (
                    <th key={`t:${r}`} style={{ textAlign: 'right', fontWeight: 400 }}>
                      {roleLabel(r)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {prepared.slice(0, 200).map(p => (
                  <tr key={p.line}>
                    <td className="text-muted">{p.line}</td>
                    <td className="ca-num ca-strong font-mono">
                      {p.ahadi_number || '—'}
                    </td>
                    {mappedCampaigns.map(c => {
                      const cell = p.cells[c.id] || {};
                      const pledged = cell.pledged;
                      const paid    = cell.paid;
                      // The balance SHOWN is always the arithmetic, not the
                      // sheet's number — the sheet's is what we are checking.
                      const bal = pledged === undefined ? undefined : (pledged ?? 0) - (paid ?? 0);
                      const off = cell.balance !== undefined && cell.balance !== bal;
                      return (
                        <Fragment key={c.id}>
                          <td className="ca-num font-mono" style={{ textAlign: 'right' }}>
                            {pledged ? money(pledged) : <span className="text-muted">—</span>}
                          </td>
                          <td className="ca-num font-mono" style={{ textAlign: 'right' }}>
                            {paid ? money(paid) : <span className="text-muted">—</span>}
                          </td>
                          <td className="ca-num font-mono" style={{ textAlign: 'right' }}>
                            {bal === undefined
                              ? <span className="text-muted">—</span>
                              : off
                                ? <span className="text-warning" title={sw ? `Faili linasema ${money(cell.balance)}` : `Sheet says ${money(cell.balance)}`}>
                                    {money(bal)} ⚠
                                  </span>
                                : money(bal)}
                          </td>
                        </Fragment>
                      );
                    })}
                    <td className="ca-num ca-strong font-mono" style={{ textAlign: 'right' }}>{money(p.total)}</td>
                    <td className="ca-num ca-strong font-mono" style={{ textAlign: 'right' }}>{money(p.totalPaid)}</td>
                    <td className="ca-num ca-strong font-mono" style={{ textAlign: 'right' }}>{money(p.balance)}</td>
                    <td>
                      {p.problem
                        ? <span className="badge badge-danger" title={p.problem}>{sw ? 'Imerukwa' : 'Skipped'}</span>
                        : p.flags.length
                          ? <span className="badge badge-warning" title={p.flags.join('; ')}>{sw ? 'Hakiki' : 'Check'}</span>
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
              <div className="ca-figure font-mono">
                {sendable.length}
              </div>
              <div className="text-muted" style={{ fontVariantNumeric: 'tabular-nums' }}>
                {sw ? 'Ahadi' : 'Pledged'} {money(grandTotal)} ·{' '}
                {sw ? 'Umelipa' : 'Paid'} {money(grandPaid)} ·{' '}
                {sw ? 'Baki' : 'Left'} {money(grandTotal - grandPaid)} TZS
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
                disabled={staging || !sendable.length || sendable.length > IMPORT_ROWS_MAX || hasDuplicateMap || report?.ok}>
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
              <div className="text-muted mt-1" style={{ fontVariantNumeric: 'tabular-nums' }}>
                {sw ? 'Hazihesabiwi bado.' : 'They do not count yet.'}{' '}
                {report.summary?.payments_written > 0 && (
                  <>
                    {report.summary.payments_written}{' '}
                    {sw ? 'malipo ya awali yamesubiri pia' : 'opening payments are waiting too'}
                    {' · '}
                  </>
                )}
                {report.summary?.skipped > 0 && (
                  <>{report.summary.skipped} {sw ? 'zimerukwa' : 'skipped'}. </>
                )}
                {report.summary?.flagged > 0 && (
                  <>{report.summary.flagged} {sw ? 'zimewekwa alama' : 'flagged'}. </>
                )}
              </div>
              {report.summary?.skipped > 0 && (
                <ul style={{ margin: '0.5rem 0 0', paddingInlineStart: '1.25rem', maxHeight: '12rem', overflowY: 'auto' }}>
                  {report.results.filter(r => r.status !== 'staged').slice(0, 50).map(r => (
                    <li key={r.row}>
                      {sw ? 'Safu' : 'Row'} {report.sheetLines?.[r.row - 1] ?? r.row}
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