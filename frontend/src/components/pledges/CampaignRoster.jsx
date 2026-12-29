'use client';
/**
 * components/pledges/CampaignRoster.jsx
 * ─────────────────────────────────────
 * Every member against ONE campaign: who has pledged, who has not.
 *
 * ── Why this exists ─────────────────────────────────────────────────────────
 * The Pledges tab starts from a MEMBER ("Chagua Msharika"), so to find out who
 * has pledged to Jengo 2027 you had to open members one at a time. This starts
 * from the CAMPAIGN and lists the whole register against it.
 *
 * ── What counts as pledged ─────────────────────────────────────────────────
 * A member has pledged only if their stated amount is GREATER THAN ZERO.
 *
 *   pledged     annual_amount > 0
 *   awaiting    a figure exists but is not decided yet: a staged figure from an
 *               import, or a member self-pledge still 'pending'
 *   not pledged everyone else — no row, a placeholder, or a stated 0
 *
 * A stated 0 ("I commit nothing this year") is deliberately NOT pledged: the
 * parish asked for "pledged 0" to read as "not yet pledged". Awaiting is its
 * own bucket so a figure sitting with Fedha is never counted as nothing.
 *
 * ── Where the data comes from ──────────────────────────────────────────────
 *   userApi.getAll()                 the register (rows and columns at the
 *                                    caller's own tier — Fedha gets name,
 *                                    ahadi number, phone, jumuiya)
 *   pledgeApi.getCampaignPledges(id) this campaign's pledges, sadaka:WRITE
 *
 * The two are joined here on member id. getCampaignPledges only returns
 * members who hold a row, and its list query may leave out empty placeholders,
 * which is exactly why the register is the base: "not pledged" is everybody
 * the campaign does NOT list, and only the register can supply them.
 *
 * Fields read from a pledge row, each tolerated as missing: member_id (or
 * user_id), annual_amount, staged_amount, total_paid, balance_due,
 * pledge_status / status, pledge_id.
 */

import { useState, useEffect, useMemo } from 'react';
import { pledgeApi, userApi, verificationApi } from '../../lib/api';
import SendMessageModal from './SendMessageModal';

const PAGE = 100;
const SEND_CHUNK = 100; // the server's limit per request

/** Lets the send window talk to the pledge endpoint, 100 members at a time. */
const pledgeSmsApi = (campaignId) => {
  const run = async (ids, { templateId, message }, confirm) => {
    const all = { reachable: [], unreachable: [], failed: [] };
    let first = null, parts = 0, longest = 0, sent = 0;
    for (let i = 0; i < ids.length; i += SEND_CHUNK) {
      let d;
      try {
        ({ data: d } = await pledgeApi.bulkSms(ids.slice(i, i + SEND_CHUNK),
          { template_id: templateId, message, campaign_id: campaignId, confirm }));
      } catch (err) {
        // Nothing has gone if it is a preview, or the first batch was refused outright.
        if (!confirm || (i === 0 && err.status >= 400 && err.status < 500)) throw err;
        // Otherwise some may have gone, so report it instead of offering a resend.
        all.failed.push({ id: 'rest', full_name: `${ids.length - i} members`,
          reason: 'The request failed. Check what was sent before sending again.' });
        break;
      }
      first = first ?? d;
      all.reachable.push(...(d.reachable ?? []));
      all.unreachable.push(...(d.unreachable ?? []));
      all.failed.push(...(d.failed ?? []));
      parts += d.billing?.parts ?? 0;
      longest = Math.max(longest, d.billing?.longest ?? 0);
      sent += d.sent ?? 0;
    }
    if (confirm) {
      return { data: { message: `${sent} message(s) sent.`, failed: all.failed, unreachable: all.unreachable } };
    }
    return { data: {
      ...first,
      body: first.personal ? (all.reachable[0]?.text ?? '') : first.body,
      reachable: all.reachable,
      unreachable: all.unreachable,
      billing: { ...first.billing, recipients: all.reachable.length, parts, longest },
    } };
  };
  return {
    previewMemberSms: (ids, o) => run(ids, o, false),
    sendMemberSms: (ids, o) => run(ids, o, true),
  };
};

const T = {
  campaign:   { en: 'Campaign',          sw: 'Kampeni' },
  search:     { en: 'Search by name, phone or pledge number…', sw: 'Tafuta kwa jina, simu au namba ya ahadi…' },
  sort:       { en: 'Sort',              sw: 'Panga' },
  all:        { en: 'All',               sw: 'Wote' },
  pledged:    { en: 'Pledged',           sw: 'Waliotoa ahadi' },
  notPledged: { en: 'Not pledged',       sw: 'Hawajatoa ahadi' },
  awaiting:   { en: 'Awaiting',          sw: 'Inasubiri' },
  byAmount:   { en: 'Amount, highest first', sw: 'Kiasi, kikubwa kwanza' },
  byName:     { en: 'Name A–Z',          sw: 'Jina A–Z' },
  byAhadi:    { en: 'Pledge number',     sw: 'Namba ya ahadi' },
  byPaid:     { en: 'Paid, highest first', sw: 'Iliyolipwa, kikubwa kwanza' },
  byBalance:  { en: 'Balance, highest first', sw: 'Salio, kikubwa kwanza' },
  members:    { en: 'Members',           sw: 'Washarika' },
  rate:       { en: 'Participation',     sw: 'Ushiriki' },
  totalPl:    { en: 'Total pledged',     sw: 'Jumla ya ahadi' },
  totalPd:    { en: 'Total paid',        sw: 'Jumla iliyolipwa' },
  amount:     { en: 'Pledged',           sw: 'Ahadi' },
  paid:       { en: 'Paid',              sw: 'Iliyolipwa' },
  balance:    { en: 'Balance',           sw: 'Salio' },
  noNumber:   { en: 'No pledge number',  sw: 'Hana namba ya ahadi' },
  none:       { en: 'Not pledged',       sw: 'Hajatoa ahadi' },
  awaitingTag:{ en: 'Awaiting decision', sw: 'Inasubiri uamuzi' },
  noMatch:    { en: 'No members match.', sw: 'Hakuna washarika wanaolingana.' },
  showMore:   { en: 'Show more',         sw: 'Onyesha zaidi' },
  noCampaign: { en: 'No campaigns for this year.', sw: 'Hakuna kampeni za mwaka huu.' },
  loadFail:   { en: 'Could not load the roster.', sw: 'Imeshindwa kupakia orodha.' },
  open:       { en: 'Open member',       sw: 'Fungua msharika' },
};

const memberIdOf = (p) => Number(p.member_id ?? p.user_id);

/** pledged | awaiting | none — and the amount to show for it. */
function classify(p) {
  if (!p) return { kind: 'none', amount: 0 };
  const annual   = Number(p.annual_amount ?? 0);
  const staged   = p.staged_amount !== null && p.staged_amount !== undefined
    ? Number(p.staged_amount) : null;
  const approval = p.pledge_status ?? p.status ?? 'active';

  if (approval === 'pending' && annual > 0) return { kind: 'awaiting', amount: annual };
  if (annual > 0)                            return { kind: 'pledged',  amount: annual };
  if (staged !== null && staged > 0)         return { kind: 'awaiting', amount: staged };
  return { kind: 'none', amount: 0 };           // no row, placeholder, or a stated 0
}

function Figure({ label, value, tone }) {
  return (
    <div style={{ minWidth: 0 }}>
      <p className="text-2xs" style={{
        margin: 0, fontWeight: 700, letterSpacing: '0.08em',
        textTransform: 'uppercase', color: 'var(--text-tertiary)',
      }}>{label}</p>
      <p className="font-mono text-sm" style={{
        margin: '2px 0 0', fontWeight: 700, color: tone ?? 'var(--text-primary)',
      }}>{value}</p>
    </div>
  );
}

export default function CampaignRoster({
  campaigns = [], initialCampaignId = null, onOpenMember, fmtMoney, lang = 'en', canSend = false,
}) {
  const L = (k) => T[k][lang === 'sw' ? 'sw' : 'en'];

  const [campaignId, setCampaignId] = useState(null);
  const [register, setRegister]     = useState(null);   // null = loading
  const [pledges, setPledges]       = useState(null);   // null = loading
  const [error, setError]           = useState('');

  const [filter, setFilter] = useState('pledged');      // all | pledged | none | awaiting
  const [sort,   setSort]   = useState('amount');
  const [search, setSearch] = useState('');
  const [shown,  setShown]  = useState(PAGE);

  // The campaign in force: the one asked for, else whatever is still in the
  // list, else the first. Derived, so a year change that removes the selected
  // campaign cannot leave a stale id behind.
  const activeId = useMemo(() => {
    const ids = campaigns.map((c) => Number(c.id));
    if (campaignId !== null && ids.includes(campaignId)) return campaignId;
    if (initialCampaignId && ids.includes(Number(initialCampaignId))) return Number(initialCampaignId);
    return ids[0] ?? null;
  }, [campaigns, campaignId, initialCampaignId]);

  // The register, once. It does not depend on the campaign.
  useEffect(() => {
    let cancelled = false;
    userApi.getAll()
      .then((res) => { if (!cancelled) setRegister(res.data?.data ?? []); })
      .catch((err) => {
        if (cancelled) return;
        setRegister([]);
        setError(err?.message ?? L('loadFail'));
      });
    return () => { cancelled = true; };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const [selected, setSelected] = useState(() => new Set());
  const [showSend, setShowSend] = useState(false);
  // A tick belongs to one campaign's figures.
  useEffect(() => { setSelected(new Set()); }, [activeId]);
  const tick = (ids, on) => setSelected((prev) => {
    const next = new Set(prev);
    ids.forEach((id) => (on ? next.add(id) : next.delete(id)));
    return next;
  });

  // Who has verified their phone, and who has pledged to anything this year.
  const [verified, setVerified] = useState(null);       // null = not available
  const [yearPledgers, setYearPledgers] = useState(null);
  const year = campaigns.find((c) => Number(c.id) === activeId)?.pledge_year;
  const yearIds = campaigns.filter((c) => c.pledge_year === year).map((c) => c.id).join(',');

  useEffect(() => {
    if (!canSend) return;
    let cancelled = false;
    (async () => {
      const ids = new Set();
      for (let offset = 0; ;) {
        const res = await verificationApi.list({ status: 'verified', limit: 1000, offset });
        const got = res.data?.data?.rows ?? [];
        got.forEach((r) => ids.add(Number(r.id)));
        offset += got.length;
        if (!got.length || offset >= res.data.data.total) break;
      }
      if (!cancelled) setVerified(ids);
    })().catch((err) => { if (!cancelled) setError(err.message); });
    return () => { cancelled = true; };
  }, [canSend]);

  useEffect(() => {
    if (!canSend || !yearIds) return;
    let cancelled = false;
    setYearPledgers(null);
    Promise.all(yearIds.split(',').map((id) => pledgeApi.getCampaignPledges(id)))
      .then((all) => {
        const ids = new Set();
        all.forEach((res) => (res.data?.data ?? []).forEach((p) => {
          if (classify(p).kind !== 'none') ids.add(memberIdOf(p));
        }));
        if (!cancelled) setYearPledgers(ids);
      })
      .catch((err) => { if (!cancelled) setError(err.message); });
    return () => { cancelled = true; };
  }, [canSend, yearIds]);

  // This campaign's pledges, whenever the campaign changes.
  useEffect(() => {
    if (activeId === null) { setPledges([]); return; }
    let cancelled = false;
    setPledges(null);
    pledgeApi.getCampaignPledges(activeId)
      .then((res) => { if (!cancelled) setPledges(res.data?.data ?? res.data ?? []); })
      .catch((err) => {
        if (cancelled) return;
        setPledges([]);
        setError(err?.message ?? L('loadFail'));
      });
    return () => { cancelled = true; };
  }, [activeId]); // eslint-disable-line react-hooks/exhaustive-deps

  // Start the list from the top whenever what is being looked at changes.
  useEffect(() => { setShown(PAGE); }, [activeId, filter, sort, search]);

  /** One row per member: the register, joined to this campaign's pledges. */
  const rows = useMemo(() => {
    if (register === null || pledges === null) return null;

    const byMember = new Map();
    (Array.isArray(pledges) ? pledges : []).forEach((p) => {
      const id = memberIdOf(p);
      if (Number.isFinite(id)) byMember.set(id, p);
    });

    const out = [];
    const seen = new Set();

    register.forEach((m) => {
      const p = byMember.get(Number(m.id));
      const { kind, amount } = classify(p);
      // A member who has left, or died, is not someone who "has not pledged".
      // Only dropped when they hold nothing; a pledge on file always shows.
      // (The basic field tier carries no member_status, so this is a no-op for
      // a caller who cannot see it.)
      if (kind === 'none' && m.member_status && m.member_status !== 'hai') return;
      seen.add(Number(m.id));
      out.push({
        id: Number(m.id),
        name: m.full_name ?? p?.member_name ?? '',
        phone: m.phone ?? p?.member_phone ?? '',
        ahadi: m.ahadi_number ?? p?.ahadi_number ?? '',
        kind, amount,
        paid: Number(p?.total_paid ?? 0),
        balance: kind === 'pledged'
          ? Number(p?.balance_due ?? Math.max(0, amount - Number(p?.total_paid ?? 0)))
          : 0,
        pledgeId: p?.pledge_id ?? null,
      });
    });

    // Pledges whose member is not in the register this caller received.
    byMember.forEach((p, id) => {
      if (seen.has(id)) return;
      const { kind, amount } = classify(p);
      if (kind === 'none') return;
      out.push({
        id,
        name: p.member_name ?? p.full_name ?? `#${id}`,
        phone: p.member_phone ?? '',
        ahadi: p.ahadi_number ?? '',
        kind, amount,
        paid: Number(p.total_paid ?? 0),
        balance: kind === 'pledged' ? Number(p.balance_due ?? 0) : 0,
        pledgeId: p.pledge_id ?? null,
      });
    });
    return out;
  }, [register, pledges]);

  const stats = useMemo(() => {
    const r = rows ?? [];
    const pledged  = r.filter((x) => x.kind === 'pledged');
    return {
      total:    r.length,
      pledged:  pledged.length,
      awaiting: r.filter((x) => x.kind === 'awaiting').length,
      none:     r.filter((x) => x.kind === 'none').length,
      totalPledged: pledged.reduce((s, x) => s + x.amount, 0),
      totalPaid:    r.reduce((s, x) => s + x.paid, 0),
      rate: r.length ? Math.round((pledged.length / r.length) * 100) : 0,
    };
  }, [rows]);

  /** Phone verified, and no pledge in any campaign of this year. */
  const toRemind = useMemo(() => (verified && yearPledgers
    ? new Set((rows ?? [])
        .filter((x) => x.kind === 'none' && verified.has(x.id) && !yearPledgers.has(x.id))
        .map((x) => x.id))
    : null), [rows, verified, yearPledgers]);

  const visible = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = (rows ?? []).filter((x) => {
      if (filter === 'remind' ? !toRemind?.has(x.id) : (filter !== 'all' && x.kind !== filter)) return false;
      if (!q) return true;
      return x.name.toLowerCase().includes(q)
          || String(x.phone).toLowerCase().includes(q)
          || String(x.ahadi).toLowerCase().includes(q);
    });

    const byName = (a, b) => a.name.localeCompare(b.name);
    const num    = (v) => Number(String(v).replace(/\D/g, '')) || 0;
    const sorters = {
      name:    byName,
      ahadi:   (a, b) => (num(a.ahadi) - num(b.ahadi)) || byName(a, b),
      amount:  (a, b) => (b.amount  - a.amount)  || byName(a, b),
      paid:    (a, b) => (b.paid    - a.paid)    || byName(a, b),
      balance: (a, b) => (b.balance - a.balance) || byName(a, b),
    };
    return list.sort(sorters[sort] ?? byName);
  }, [rows, filter, sort, search, toRemind]);

  if (campaigns.length === 0) {
    return <p className="form-hint" style={{ padding: '2rem 0' }}>{L('noCampaign')}</p>;
  }

  const loading = rows === null;
  const FILTERS = [
    { id: 'pledged',  label: L('pledged'),    count: stats.pledged },
    { id: 'none',     label: L('notPledged'), count: stats.none },
    ...(toRemind ? [{ id: 'remind', label: lang === 'sw' ? 'Wamethibitisha, hawana ahadi' : 'Verified, no pledge', count: toRemind.size }] : []),
    ...(stats.awaiting > 0 ? [{ id: 'awaiting', label: L('awaiting'), count: stats.awaiting }] : []),
    { id: 'all',      label: L('all'),        count: stats.total },
  ];

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>

      {/* ── Campaign + totals ─────────────────────────────────────────── */}
      <div className="card card-body" style={{
        display: 'flex', flexWrap: 'wrap', alignItems: 'center',
        justifyContent: 'space-between', gap: 16,
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          <label htmlFor="roster-campaign" className="text-2xs" style={{
            fontWeight: 700, letterSpacing: '0.08em', textTransform: 'uppercase',
            color: 'var(--text-tertiary)',
          }}>{L('campaign')}</label>
          <select
            id="roster-campaign"
            className="select"
            value={activeId ?? ''}
            onChange={(e) => setCampaignId(Number(e.target.value))}
            style={{ minWidth: 220 }}
          >
            {campaigns.map((c) => (
              <option key={c.id} value={c.id}>{c.name} ({c.pledge_year})</option>
            ))}
          </select>
        </div>

        {!loading && (
          <div style={{ display: 'flex', gap: 24, flexWrap: 'wrap' }}>
            <Figure label={L('rate')} value={`${stats.rate}%  ·  ${stats.pledged}/${stats.total}`} />
            <Figure label={L('totalPl')} value={fmtMoney(stats.totalPledged)} />
            <Figure label={L('totalPd')} value={fmtMoney(stats.totalPaid)} tone="var(--success)" />
          </div>
        )}
      </div>

      {error && <div className="banner banner-danger"><span className="text-sm">{error}</span></div>}

      {/* ── Filter chips, search, sort ───────────────────────────────── */}
      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 10 }}>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          {FILTERS.map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => setFilter(f.id)}
              className={`tab-pill ${filter === f.id ? 'active' : ''}`}
            >
              {f.label}
              <span className="badge badge-neutral" style={{ fontSize: 10, padding: '1px 6px', marginLeft: 4 }}>
                {loading ? '…' : f.count}
              </span>
            </button>
          ))}
        </div>

        <div style={{ display: 'flex', gap: 8, marginLeft: 'auto', flexWrap: 'wrap' }}>
          <input
            className="input"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={L('search')}
            style={{ minWidth: 260 }}
            aria-label={L('search')}
          />
          <select
            className="select"
            value={sort}
            onChange={(e) => setSort(e.target.value)}
            aria-label={L('sort')}
          >
            <option value="amount">{L('byAmount')}</option>
            <option value="name">{L('byName')}</option>
            <option value="ahadi">{L('byAhadi')}</option>
            <option value="paid">{L('byPaid')}</option>
            <option value="balance">{L('byBalance')}</option>
          </select>
        </div>
      </div>

      {filter === 'remind' && (
        <p className="form-hint" style={{ margin: 0 }}>
          {lang === 'sw'
            ? `Wamethibitisha simu lakini hawana ahadi kwenye kampeni yoyote ya ${year}.`
            : `Phone verified, but no pledge in any ${year} campaign.`}
        </p>
      )}

      {canSend && !loading && (
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
          <label className="text-xs" style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer' }}>
            <input
              type="checkbox" className="checkbox"
              checked={visible.length > 0 && visible.every((x) => selected.has(x.id))}
              onChange={(e) => tick(visible.map((x) => x.id), e.target.checked)}
            />
            {lang === 'sw' ? `Chagua wote (${visible.length})` : `Select all (${visible.length})`}
          </label>
          {selected.size > 0 && (
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginLeft: 'auto', flexWrap: 'wrap' }}>
              <span className="text-sm font-semibold">
                {selected.size} {lang === 'sw' ? 'wamechaguliwa' : 'selected'}
              </span>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setSelected(new Set())}>
                {lang === 'sw' ? 'Ondoa chaguo' : 'Clear'}
              </button>
              <button type="button" className="btn btn-primary btn-sm" onClick={() => setShowSend(true)}>
                {lang === 'sw' ? 'Tuma ujumbe' : 'Send message'}
              </button>
            </div>
          )}
        </div>
      )}

      {showSend && (
        <SendMessageModal
          memberIds={[...selected]}
          lang={lang}
          api={pledgeSmsApi(activeId)}
          defaultTemplate={toRemind && [...selected].every((id) => toRemind.has(id)) ? 'remind' : 'balance'}
          onClose={() => setShowSend(false)}
          onSent={() => { setShowSend(false); setSelected(new Set()); }}
        />
      )}

      {/* ── The list ─────────────────────────────────────────────────── */}
      {loading ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="skeleton" style={{ height: 52, borderRadius: 10 }} />
          ))}
        </div>
      ) : visible.length === 0 ? (
        <p className="form-hint" style={{ padding: '2rem 0', textAlign: 'center' }}>{L('noMatch')}</p>
      ) : (
        <div className="card" style={{ overflow: 'hidden' }}>
          {visible.slice(0, shown).map((x) => (
            <div
              key={x.id}
              style={{
                display: 'grid',
                gridTemplateColumns: 'minmax(0, 2.2fr) minmax(0, 1fr) minmax(0, 1fr) minmax(0, 1fr)',
                alignItems: 'center', gap: 12,
                padding: '10px 16px',
                borderBottom: '1px solid var(--border-subtle)',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
                {canSend && (
                  <input
                    type="checkbox" className="checkbox" style={{ flexShrink: 0 }}
                    checked={selected.has(x.id)}
                    onChange={(e) => tick([x.id], e.target.checked)}
                    aria-label={x.name}
                  />
                )}
                <span className="font-mono text-2xs" style={{
                  flexShrink: 0, minWidth: 38, textAlign: 'center',
                  padding: '2px 6px', borderRadius: 6,
                  background: 'var(--border-subtle)', color: 'var(--text-secondary)',
                  fontWeight: 700,
                }}>
                  {x.ahadi || '—'}
                </span>
                <div style={{ minWidth: 0 }}>
                  {onOpenMember ? (
                    <button
                      type="button"
                      onClick={() => onOpenMember({ id: x.id, name: x.name })}
                      title={L('open')}
                      className="text-sm font-semibold"
                      style={{
                        background: 'none', border: 'none', padding: 0, cursor: 'pointer',
                        textAlign: 'left', color: 'var(--text-primary)',
                        overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
                        maxWidth: '100%',
                      }}
                    >
                      {x.name}
                    </button>
                  ) : (
                    <p className="text-sm font-semibold" style={{ margin: 0 }}>{x.name}</p>
                  )}
                  <p className="text-2xs" style={{ margin: '1px 0 0', color: 'var(--text-tertiary)' }}>
                    {x.phone || '—'}
                    {!x.ahadi && ` · ${L('noNumber')}`}
                  </p>
                </div>
              </div>

              {x.kind === 'none' ? (
                <p className="text-xs" style={{ gridColumn: '2 / -1', margin: 0, color: 'var(--text-tertiary)' }}>
                  {L('none')}
                </p>
              ) : (
                <>
                  <div>
                    <Figure label={L('amount')} value={fmtMoney(x.amount)} />
                    {x.kind === 'awaiting' && (
                      <p className="text-2xs" style={{ margin: '2px 0 0', color: 'var(--warning)', fontWeight: 600 }}>
                        {L('awaitingTag')}
                      </p>
                    )}
                  </div>
                  <Figure label={L('paid')} value={x.kind === 'awaiting' ? '—' : fmtMoney(x.paid)} tone="var(--success)" />
                  <Figure label={L('balance')} value={x.kind === 'awaiting' ? '—' : fmtMoney(x.balance)} />
                </>
              )}
            </div>
          ))}

          {visible.length > shown && (
            <div style={{ padding: 12, textAlign: 'center' }}>
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => setShown((n) => n + PAGE)}>
                {L('showMore')} ({visible.length - shown})
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}