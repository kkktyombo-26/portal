'use client';
/**
 * components/members/MemberPledges.jsx
 * ────────────────────────────────────
 * One member's pledges, one tab per year.
 * Used as a tab in the member profile modal on the members page.
 *
 * ── Who may see it ──────────────────────────────────────────────────────────
 * GET /api/pledges/members/:userId answers anyone for their OWN row, and
 * otherwise needs sadaka:read. So the tab is only offered to the member
 * themselves and to callers who hold sadaka — super_admin, admin:fedha,
 * mweka_hazina, mhasibu. Elders, the Katibu Msaidizi and the rest hold none,
 * by the parish rule "Elder = Not Sadaka", and would only get a 403 here, so
 * the members page does not show them the tab at all. If a 403 arrives anyway
 * it is shown as a sentence, not a blank.
 *
 * ── What a row can be ──────────────────────────────────────────────────────
 *   active    a stated pledge
 *   awaiting  a staged figure waiting for Fedha na Mipango (not counted yet)
 *   pending   a member self-pledge waiting for approval
 *   rejected  declined
 *   open      a placeholder: subscribed to the campaign, nothing committed
 * Placeholders are listed last in their year and never counted in the totals.
 *
 * Reads is_placeholder and staged_amount, which come from v_pledge_summary. If
 * getMemberPledges does not return them, those rows simply read as active
 * pledges of zero.
 */

import { useState, useEffect, useMemo } from 'react';
import { pledgeApi } from '../../lib/api';

const fmtMoney = (n) =>
  Number(n ?? 0).toLocaleString('sw-TZ', {
    style: 'currency', currency: 'TZS', maximumFractionDigits: 0,
  });

/** The API spells the year differently by endpoint; read all three. */
const yearOf = (p) => Number(p.campaign_year ?? p.pledge_year ?? p.year);

const kindOf = (p) => {
  const approval = p.pledge_status ?? p.status ?? 'active';
  if (approval === 'rejected' || approval === 'pending') return approval;
  if (p.staged_amount !== null && p.staged_amount !== undefined) return 'awaiting';
  if (Number(p.is_placeholder) === 1) return 'open';
  return 'active';
};

const amountOf = (p) =>
  kindOf(p) === 'awaiting' ? Number(p.staged_amount ?? 0) : Number(p.annual_amount ?? 0);

const LABELS = {
  active:   { en: 'Active',                sw: 'Inatumika' },
  awaiting: { en: 'Awaiting authorisation', sw: 'Inasubiri idhini' },
  pending:  { en: 'Awaiting approval',     sw: 'Inasubiri idhini' },
  rejected: { en: 'Rejected',              sw: 'Imekataliwa' },
  open:     { en: 'Not committed yet',     sw: 'Bado hajaweka' },
};

const TONE = {
  active:   'var(--success)',
  awaiting: 'var(--warning)',
  pending:  'var(--warning)',
  rejected: 'var(--danger)',
  open:     'var(--text-tertiary)',
};

function Figure({ label, value, tone }) {
  return (
    <div style={{ minWidth: 0 }}>
      <p className="text-2xs" style={{
        margin: 0, fontWeight: 700, letterSpacing: '0.08em',
        textTransform: 'uppercase', color: 'var(--text-tertiary)',
      }}>{label}</p>
      <p className="font-mono text-sm" style={{
        margin: '2px 0 0', fontWeight: 700,
        color: tone ?? 'var(--text-primary)',
      }}>{value}</p>
    </div>
  );
}

export default function MemberPledges({ memberId, lang = 'en' }) {
  const sw = lang === 'sw';
  const [rows, setRows]       = useState(null);   // null = loading
  const [error, setError]     = useState('');
  const [yearChoice, setYearChoice] = useState(null);   // null = use the default

  useEffect(() => {
    let cancelled = false;
    setRows(null);
    setError('');
    setYearChoice(null);
    pledgeApi.getMemberPledges(memberId)
      .then((res) => {
        if (cancelled) return;
        const data = res.data?.data ?? res.data ?? [];
        setRows(Array.isArray(data) ? data : []);
      })
      .catch((err) => {
        if (cancelled) return;
        setRows([]);
        setError(
          err?.status === 403
            ? (sw ? 'Huna ruhusa ya kuona ahadi za msharika huyu.'
                  : 'You are not allowed to see this member’s pledges.')
            : (err?.message ?? (sw ? 'Imeshindwa kupakia ahadi.' : 'Could not load the pledges.'))
        );
      });
    return () => { cancelled = true; };
  }, [memberId, sw]);

  /** [{ year, items, pledged, paid, balance, committed }], newest year first. */
  const byYear = useMemo(() => {
    const groups = new Map();
    (rows ?? []).forEach((p) => {
      const y = yearOf(p);
      if (!Number.isFinite(y)) return;
      if (!groups.has(y)) groups.set(y, []);
      groups.get(y).push(p);
    });

    return [...groups.entries()]
      .sort((a, b) => b[0] - a[0])
      .map(([year, list]) => {
        // Committed pledges first; placeholders last; then by campaign name.
        const items = [...list].sort((a, b) =>
          (kindOf(a) === 'open') - (kindOf(b) === 'open') ||
          String(a.campaign_name).localeCompare(String(b.campaign_name)));

        const counted = items.filter((p) => kindOf(p) === 'active');
        const pledged = counted.reduce((s, p) => s + Number(p.annual_amount ?? 0), 0);
        const paid    = items.reduce((s, p) => s + Number(p.total_paid ?? 0), 0);
        return {
          year, items, pledged, paid,
          balance:   Math.max(0, pledged - paid),
          committed: items.filter((p) => kindOf(p) !== 'open').length,
        };
      });
  }, [rows]);

  /**
   * The year in force: the user's pick if the member has it, else the year the
   * parish is committing for (next year from October, as on the profile screen),
   * else the calendar year, else the newest year with a row. Derived, not set in
   * an effect, so there is no first frame on the wrong year.
   */
  const selectedYear = useMemo(() => {
    const ys = byYear.map((g) => g.year);
    if (yearChoice !== null && ys.includes(yearChoice)) return yearChoice;
    const now = new Date();
    const dflt = now.getMonth() >= 9 ? now.getFullYear() + 1 : now.getFullYear();
    if (ys.includes(dflt)) return dflt;
    if (ys.includes(now.getFullYear())) return now.getFullYear();
    return ys[0] ?? null;
  }, [yearChoice, byYear]);

  if (rows === null) {
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        {[1, 2].map((i) => (
          <div key={i} className="skeleton" style={{ height: 92, borderRadius: 10 }} />
        ))}
      </div>
    );
  }

  if (error) {
    return <div className="banner banner-danger"><span className="text-sm">{error}</span></div>;
  }

  if (byYear.length === 0) {
    return (
      <div className="empty-state" style={{ border: '1.5px dashed var(--border-default)', borderRadius: 10 }}>
        <p className="empty-state-body">
          {sw ? 'Hakuna ahadi zilizorekodiwa bado.' : 'No pledges recorded yet.'}
        </p>
      </div>
    );
  }

  // Tabs read oldest to newest, left to right; byYear is newest first.
  const tabYears = [...byYear].reverse();
  const g = byYear.find((x) => x.year === selectedYear) ?? byYear[0];

  return (
    <div>

      {/* One tab per year the member has a campaign row in */}
      <div className="tabs" role="tablist" style={{ marginBottom: 14, overflowX: 'auto' }}>
        {tabYears.map((t) => (
          <button
            key={t.year}
            type="button"
            role="tab"
            aria-selected={t.year === g.year}
            onClick={() => setYearChoice(t.year)}
            className={`tab ${t.year === g.year ? 'active' : ''}`}
          >
            {t.year}
            {t.committed > 0 && (
              <span className="text-2xs" style={{ marginLeft: 6, color: 'var(--text-tertiary)', fontWeight: 700 }}>
                {t.committed}
              </span>
            )}
          </button>
        ))}
      </div>

      {/* The selected year's totals: one band, hairline dividers */}
      {g.committed > 0 && (
        <div style={{
          display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)',
          borderTop: '1px solid var(--border-default)',
          borderBottom: '1px solid var(--border-default)',
          marginBottom: 6,
        }}>
          {[
            { label: sw ? 'Ahadi' : 'Pledged',     value: fmtMoney(g.pledged) },
            { label: sw ? 'Iliyolipwa' : 'Paid',   value: fmtMoney(g.paid), tone: 'var(--success)' },
            { label: sw ? 'Salio' : 'Balance',     value: fmtMoney(g.balance) },
          ].map((f, i) => (
            <div key={f.label} style={{
              padding: '12px 14px',
              borderLeft: i > 0 ? '1px solid var(--border-default)' : 'none',
            }}>
              <Figure label={f.label} value={f.value} tone={f.tone} />
            </div>
          ))}
        </div>
      )}

      {/* One row per campaign */}
      {g.items.map((p) => {
        const kind = kindOf(p);
        const open = kind === 'open';
        return (
          <div
            key={p.pledge_id ?? `${g.year}-${p.campaign_id}`}
            style={{
              display: 'grid',
              gridTemplateColumns: 'minmax(0, 1.6fr) minmax(0, 1fr) minmax(0, 1fr)',
              alignItems: 'center', gap: 12,
              padding: '10px 0',
              borderBottom: '1px solid var(--border-subtle)',
              opacity: open ? 0.7 : 1,
            }}
          >
            <div style={{ minWidth: 0 }}>
              <p className="text-sm font-semibold" style={{
                margin: 0, color: 'var(--text-primary)',
                overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
              }}>
                {p.campaign_name}
              </p>
              <p className="text-2xs" style={{ margin: '2px 0 0', color: TONE[kind], fontWeight: 600 }}>
                {LABELS[kind][sw ? 'sw' : 'en']}
              </p>
            </div>

            {open ? (
              <p className="text-xs" style={{ gridColumn: '2 / -1', margin: 0, color: 'var(--text-tertiary)' }}>
                {sw ? 'Hakuna kiasi kilichowekwa.' : 'No amount committed.'}
              </p>
            ) : (
              <>
                <Figure label={sw ? 'Ahadi' : 'Pledged'} value={fmtMoney(amountOf(p))} />
                <Figure label={sw ? 'Iliyolipwa' : 'Paid'} value={fmtMoney(p.total_paid)} tone="var(--success)" />
              </>
            )}
          </div>
        );
      })}
    </div>
  );
}