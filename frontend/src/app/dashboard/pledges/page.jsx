'use client';

/**
 * /app/dashboard/pledges/page.jsx
 * ────────────────────────────────
 * Pledge Campaign module — main page
 * Ref: BSS-KKKT-2026-003
 *
 * Tabs
 *  1. Campaigns  — list, create, toggle active
 *  2. Pledges    — per-campaign member subscriptions
 *  3. Payments   — installment ledger for a selected pledge
 *  4. Report     — filterable summary with totals
 *
 * ── Access: asked, not assumed ────────────────────────────────────────────────
 * This page names no role. It asks access.can('sadaka', …), which resolves from
 * the grant the server sent via /auth/me — the same MATRIX that
 * pledgeController.js consults through can(). So the tabs and the endpoints can
 * never disagree about who may do what.
 *
 * It used to name roles, and they had gone stale: the tab lists still carried
 * rev 1's pastor / elder / group_leader, while rev 2 of the parish spec removed
 * elder and group_leader from sadaka entirely and migration 003 renamed pastor
 * to super_admin. The result was tabs that rendered and then 403'd on every
 * call. Resolving through the grant is what stops that recurring: when the
 * matrix changes, this page follows with no edit.
 *
 * Who holds sadaka today, per the matrix — for orientation only, do not encode
 * it here: super_admin and admin:fedha and mweka_hazina and mhasibu at 'full';
 * member at 'read' for their own records. Elder and group_leader hold none.
 *
 * Two further rules:
 *
 *  • The opening tab is the first one this caller may see, not a hardcoded
 *    'campaigns'. Previously a member landed with activeTab='campaigns' and the
 *    campaigns panel rendered even though its button was hidden, because the
 *    content switch never consulted the visible list. Every panel is now
 *    guarded by canSee() as well as activeTab.
 *
 *  • While useAuth() is still loading, the grant is null and every check fails
 *    closed. That is correct for rendering but wrong for messaging, so the
 *    skeleton shows until auth settles and the no-access panel only appears
 *    once we actually know.
 *
 * None of this is a security boundary. It decides what to draw; the server
 * re-checks every request.
 */

import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { useAuth } from '../../../hooks/useAuth';
import { pledgeApi } from '../../../lib/pledgeApi';
import { fmtMoney, fmtDate, pctBar } from '../../../lib/pledgeUtils';
import CampaignsTab from '../../../components/pledges/CampaignsTab';
import PledgesTab   from '../../../components/pledges/PledgesTab';
import PaymentsTab  from '../../../components/pledges/PaymentsTab';
import ReportTab    from '../../../components/pledges/ReportTab';
import { useTranslation } from '../../../lib/i18n';

// ── Module keys (config/permissions.js MODULES) ───────────────────────────────
const MODULE_SADAKA  = 'sadaka';
const MODULE_UWAKILI = 'uwakili';

/**
 * What each tab needs on sadaka, mirroring the controller's own gates:
 *
 *   campaigns → write   createCampaign / getCampaignPledges need canManageSadaka
 *   pledges   → read    getMemberPledges needs canViewSadaka; a member sees own
 *   payments  → read    getPayments needs canViewSadaka; a member sees own
 *   report    → write   getReport needs canManageSadaka
 */
const TAB_REQUIREMENTS = {
  campaigns: 'write',
  pledges:   'read',
  payments:  'read',
  report:    'write',
};

/** Tab order in the bar. */
const TAB_ORDER = ['campaigns', 'pledges', 'payments', 'report'];

// ── Icon helpers ──────────────────────────────────────────────────────────────
const HandIcon = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
    <path d="M18 11V6a2 2 0 0 0-4 0v5M14 10V4a2 2 0 0 0-4 0v6M10 10.5V6a2 2 0 0 0-4 0v8l-1.5-1.5a1.5 1.5 0 0 0-2 2.2l3.5 3.8A6 6 0 0 0 8 21h8a6 6 0 0 0 6-6v-4a2 2 0 0 0-4 0"/>
  </svg>
);
const UsersIcon = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
    <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/>
    <path d="M23 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75"/>
  </svg>
);
const WalletIcon = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
    <path d="M21 12V7H5a2 2 0 0 1 0-4h14v4"/><path d="M3 5v14a2 2 0 0 0 2 2h16v-5"/><path d="M18 12a2 2 0 0 0 0 4h4v-4Z"/>
  </svg>
);
const ChartIcon = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
    <line x1="18" y1="20" x2="18" y2="10"/><line x1="12" y1="20" x2="12" y2="4"/><line x1="6" y1="20" x2="6" y2="14"/><line x1="2" y1="20" x2="22" y2="20"/>
  </svg>
);

const TAB_ICONS = {
  campaigns: HandIcon,
  pledges:   UsersIcon,
  payments:  WalletIcon,
  report:    ChartIcon,
};

// ── Toast ─────────────────────────────────────────────────────────────────────
function Toast({ toasts }) {
  return (
    <div className="toast-area">
      {toasts.map(toast => (
        <div key={toast.id} className={`toast ${toast.type}`}>
          <span className="flex-1 text-sm">{toast.message}</span>
        </div>
      ))}
    </div>
  );
}

// ── Skeleton ──────────────────────────────────────────────────────────────────
function Skeleton() {
  return (
    <div className="flex flex-col gap-4 mt-6">
      {[1, 2, 3].map(i => (
        <div key={i} className="skeleton" style={{ height: 72, borderRadius: 12 }} />
      ))}
    </div>
  );
}

// ── No-access panel ───────────────────────────────────────────────────────────
function NoAccess({ grantLabel, t }) {
  return (
    <div
      style={{
        background: 'var(--surface-card)',
        border: '1px solid var(--border-subtle)',
        borderRadius: 12,
        padding: '2.5rem',
        marginTop: '1.5rem',
        textAlign: 'center',
      }}
    >
      <p style={{ fontSize: '1rem', fontWeight: 600, marginBottom: '0.5rem' }}>
        {t('pg_no_access_title')}
      </p>
      <p style={{ fontSize: '0.875rem', color: 'var(--text-muted)' }}>
        {t('pg_no_access_body')}
        {grantLabel ? ` (${grantLabel})` : ''}
      </p>
    </div>
  );
}

// ═══════════════════════════════════════════════════════════════════════════════
// PAGE
// ═══════════════════════════════════════════════════════════════════════════════
export default function PledgesPage() {
  const { user, lang, access, grant, loading: authLoading } = useAuth();

  const { t } = useTranslation(lang);

  /**
   * ⚠ WHY t GOES THROUGH A REF — THIS PAGE USED TO FLICKER FOREVER
   * Ref: BSS-KKKT-2026-021
   *
   * useTranslation(lang) hands back a NEW t on every render. loadAll listed
   * it as a dependency, so loadAll was a new function on every render too,
   * and the effect that calls loadAll lists loadAll — so it re-fired on every
   * render. loadAll opens with setLoading(true), which renders again:
   *
   *   render → new t → new loadAll → effect re-fires → loadAll()
   *          → setLoading(true) → render → new t → …
   *
   * It never settled. showSkeleton is `authLoading || loading`, so the page
   * swapped between the skeleton and the content without stopping — the
   * "winking" — while firing getCampaigns() and getTypes() on every single
   * cycle. Two requests per frame against the parish's server, and any error
   * toast reappearing as fast as it expired.
   *
   * The ref keeps the LATEST t reachable without putting its identity in a
   * dependency array. Dropping t from the deps alone would also stop the
   * loop, but would pin the closure to the t from first render, so an error
   * raised after switching language would come back in the old one.
   *
   * ⚠ The real fix belongs in lib/i18n.js — see the note at the bottom of
   * this file. Until that lands, no effect or useCallback in this file may
   * list t in its dependencies.
   */
  const tRef = useRef(t);
  useEffect(() => { tRef.current = t; }, [t]);

  /**
   * One question, asked the server's way. Fails closed when the grant has not
   * arrived yet or createAccess returned something unexpected, so a missing
   * grant hides the module rather than exposing it.
   */
  const canSadaka = useCallback(
    (action) => {
      if (!access || typeof access.can !== 'function') return false;
      return Boolean(access.can(MODULE_SADAKA, action));
    },
    [access],
  );

  const canView   = canSadaka('read');
  const canManage = canSadaka('write');
  const canDelete = canSadaka('delete');

  /**
   * Row scope for sadaka: 'all' | 'group' | 'own'.
   * Mirrors moduleScope() — a module override wins over the member scope.
   */
  const scope = grant?.scopes?.[MODULE_SADAKA] ?? grant?.members?.scope ?? 'own';

  /**
   * Elder clearances are authorised by Fedha na Mipango alone, so the confirm
   * control on a payment with source 'elder' must be hidden from the Treasurer
   * and the Accountant even though they hold sadaka:write. Same rule
   * updatePayment enforces with CLEARANCE_NOT_YOURS_TO_DECIDE.
   */
  const canDecideClearance =
    access && typeof access.can === 'function'
      ? Boolean(access.can(MODULE_UWAKILI, 'delete'))
      : false;

  const allowedTabIds = useMemo(
    () => TAB_ORDER.filter(id => canSadaka(TAB_REQUIREMENTS[id])),
    [canSadaka],
  );

  const canSee = useCallback(
    id => allowedTabIds.includes(id),
    [allowedTabIds],
  );

  /**
   * What this caller may do, derived once from the grant and passed down so
   * the tabs stop re-deriving it from role strings of their own.
   */
  const perms = useMemo(() => ({
    key:      grant?.key ?? null,
    label:    grant?.label ?? null,
    readOnly: Boolean(grant?.readOnly),
    scope,

    canView,
    canManage,
    canDelete,

    // A caller with read but not write is a member looking at their own
    // records: self-pledge and self-submitted payments only.
    isSelfOnly: canView && !canManage,

    canCreateCampaign: canManage,
    // A group-scoped manager may only create group-scoped campaigns —
    // createCampaign refuses scope 'church' for them.
    canCreateChurchWideCampaign: canManage && scope === 'all',
    canEditCampaign:   canManage,
    canDeleteCampaign: canDelete,

    // Approving or rejecting a member's pledge is the delete tier
    // (updateMemberPledge gates `status` on canDeleteSadaka).
    canApprovePledge: canDelete,
    canEditPledge:    canManage,
    canDeletePledge:  canDelete,

    canRecordPayment:  canManage,
    canConfirmPayment: canManage,
    canDeletePayment:  canDelete,
    canDecideClearance,
  }), [grant, scope, canView, canManage, canDelete, canDecideClearance]);

  /**
   * Year filter (BSS-KKKT-2026-023).
   *
   * Opens on the CURRENT year. Held in state and computed once rather than
   * read on every render, so a page left open across New Year does not change
   * the filter under whoever is reading it.
   */
  const [thisYear] = useState(() => new Date().getFullYear());
  const [year, setYear] = useState(null);   // null = not resolved yet

  // Opens on the first tab this caller may see. null means no access.
  const [activeTab, setActiveTab] = useState(null);

  const [campaigns,   setCampaigns]   = useState([]);
  const [pledgeTypes, setPledgeTypes] = useState([]);
  const [loading,     setLoading]     = useState(true);
  const [toasts,      setToasts]      = useState([]);

  // Cross-tab drill-down context
  const [selectedCampaign, setSelectedCampaign] = useState(null);
  const [selectedMember,   setSelectedMember]   = useState(null);
  const [selectedPledge,   setSelectedPledge]   = useState(null);

  const addToast = useCallback((message, type = 'success') => {
    const id = Date.now();
    setToasts(prev => [...prev, { id, message, type }]);
    setTimeout(() => setToasts(prev => prev.filter(toast => toast.id !== id)), 4000);
  }, []);

  // The grant arrives after mount, so keep activeTab inside the allowed set
  // rather than trusting any initial value.
  useEffect(() => {
    if (allowedTabIds.length === 0) {
      if (activeTab !== null) setActiveTab(null);
      return;
    }
    if (!allowedTabIds.includes(activeTab)) {
      setActiveTab(allowedTabIds[0]);
    }
  }, [allowedTabIds, activeTab]);

  // A self-only caller only ever looks at their own records, so pin the member
  // selection to themselves and never let a drill-down clear it.
  useEffect(() => {
    if (!perms.isSelfOnly) return;
    if (!user?.id) return;
    if (selectedMember?.id === user.id) return;
    setSelectedMember({ id: user.id, name: user.full_name ?? user.name });
  }, [perms.isSelfOnly, user?.id, user?.full_name, user?.name, selectedMember?.id]);

  const loadAll = useCallback(async () => {
    // Nothing to fetch, and fetching anyway produces a 403 toast on a screen
    // that is already telling the user they have no access.
    if (!canView) {
      setLoading(false);
      return;
    }
    try {
      setLoading(true);
      const [cRes, tRes] = await Promise.all([
        pledgeApi.getCampaigns(),
        pledgeApi.getTypes(),
      ]);
      const c     = cRes.data.data || [];
      const types = tRes.data.data || [];
      setCampaigns(c);
      setPledgeTypes(types);
      // The summary is DERIVED from the visible campaigns now, not stored
      // here — see the useMemo below. Keeping it in state meant changing the
      // year could not update the figures without another round trip, and it
      // was one more setState inside the effect that used to loop.
    } catch (err) {
      addToast(err.message || tRef.current('pg_err_load'), 'danger');
    } finally {
      setLoading(false);
    }
    // addToast is useCallback([]) and canView is a boolean, so both are
    // stable — which makes loadAll stable, which is what stops the effect
    // below from re-firing on every render. t is read through tRef for the
    // reason given where tRef is declared; do not add it here.
  }, [addToast, canView]);

  // Waits for the grant: firing before it lands would 403 for everyone.
  useEffect(() => {
    if (authLoading) return;
    loadAll();
  }, [authLoading, loadAll]);

  /** Every year the caller can actually see a campaign for, newest first. */
  const years = useMemo(() => {
    const set = new Set(
      campaigns.map(c => Number(c.pledge_year)).filter(Number.isFinite)
    );
    return [...set].sort((a, b) => b - a);
  }, [campaigns]);

  /**
   * Settle the filter once the campaigns arrive.
   *
   * The current year wins when it has campaigns. When it does not — the
   * parish has opened 2027 but nothing for this year, say — it falls back to
   * the newest year that does, because opening on a correct but empty screen
   * reads as "the pledges are gone" rather than "wrong year selected". The
   * chosen year is always printed next to the selector, so the fallback is
   * never silent.
   *
   * Guarded on `year !== null`, so this runs once and never fights the user.
   */
  useEffect(() => {
    if (year !== null) return;
    if (years.length === 0) return;
    setYear(years.includes(thisYear) ? thisYear : years[0]);
  }, [years, year, thisYear]);

  const visibleCampaigns = useMemo(() => {
    if (year === null || year === 'all') return campaigns;
    return campaigns.filter(c => Number(c.pledge_year) === year);
  }, [campaigns, year]);

  /**
   * Header figures, for the selected year only.
   *
   * ⚠ total_pledged comes from getCampaigns and is currently overstated —
   * see the note at the foot of this file. The year filter does not cause
   * that and does not fix it; it only narrows which campaigns are summed.
   */
  const summary = useMemo(() => ({
    totalPledged: visibleCampaigns.reduce((a, x) => a + Number(x.total_pledged    || 0), 0),
    totalPaid:    visibleCampaigns.reduce((a, x) => a + Number(x.total_paid       || 0), 0),
    members:      visibleCampaigns.reduce((a, x) => a + Number(x.subscriber_count || 0), 0),
    campaigns:    visibleCampaigns.filter(x => x.is_active).length,
  }), [visibleCampaigns]);

  const visibleTabs = allowedTabIds.map(id => ({
    id,
    label: t(`pg_tab_${id}`),
    Icon: TAB_ICONS[id],
  }));

  // Navigate to Pledges tab with a campaign pre-selected (from Campaigns row button)
  const drillToPledges = (campaign) => {
    if (!canSee('pledges')) return;
    setSelectedCampaign(campaign);
    if (!perms.isSelfOnly) setSelectedMember(null);
    setActiveTab('pledges');
  };

  // Navigate to Payments tab with a pledge pre-selected (from Pledges row button)
  const drillToPayments = (pledge) => {
    if (!canSee('payments')) return;
    setSelectedPledge(pledge);
    setActiveTab('payments');
  };

  const pct = summary.totalPledged > 0
    ? Math.round((summary.totalPaid / summary.totalPledged) * 100)
    : 0;

  /**
   * Parish-wide totals are management information. A self-only caller sees
   * their own pledges in the tabs below and has no business reading the
   * parish's collection rate off the header.
   *
   * Note this only hides the figures. getCampaigns still aggregates
   * subscriber_count and total_pledged across every subscriber for any caller
   * holding sadaka:read, members included — so the numbers are in the response
   * whether or not they are drawn. Worth deciding deliberately server-side.
   */
  const showChurchWideStats = canManage;

  const showSkeleton = authLoading || loading;

  return (
    <div className="min-h-screen" style={{ background: 'var(--surface-page)' }}>

      {/* ── Page header ──────────────────────────────────────────────────── */}
      <div className="page-header">

        <h1 className="page-header-title">{t('pg_title')}</h1>

        {/* ── Year filter ───────────────────────────────────────────────
            Sits in the header rather than on a tab because it governs every
            tab: the campaign list, the member pledges behind it, and the
            figures above. Ref: BSS-KKKT-2026-023. */}
        {!showSkeleton && years.length > 0 && (
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.625rem', marginTop: '1rem' }}>
            <label
              htmlFor="pledge-year"
              style={{
                fontSize: '0.6875rem', fontWeight: 600, letterSpacing: '0.08em',
                textTransform: 'uppercase', color: 'rgba(255,255,255,.45)',
              }}
            >
              {t('pg_year')}
            </label>
            <select
              id="pledge-year"
              value={year === null ? 'all' : String(year)}
              onChange={e => setYear(e.target.value === 'all' ? 'all' : Number(e.target.value))}
              style={{
                background: 'rgba(255,255,255,0.08)',
                border: '1px solid rgba(255,255,255,0.18)',
                borderRadius: 8, padding: '0.3rem 0.6rem',
                color: '#FBBF24', fontSize: '0.875rem', fontWeight: 700,
                fontFamily: 'inherit', cursor: 'pointer',
              }}
            >
              {years.map(y => (
                <option key={y} value={String(y)} style={{ color: '#111827' }}>{y}</option>
              ))}
              <option value="all" style={{ color: '#111827' }}>{t('pg_all_years')}</option>
            </select>
            {/* Say how much of the register is in view, so a year with no
                campaigns cannot be mistaken for an empty register. */}
            <span style={{ fontSize: '0.75rem', color: 'rgba(255,255,255,.45)' }}>
              {visibleCampaigns.length}/{campaigns.length}
            </span>
          </div>
        )}

        {/* Stat strip — right inside the dark header */}
        {!showSkeleton && showChurchWideStats && (
          <div className="flex flex-wrap gap-6 mt-5" style={{ position: 'relative' }}>
            {[
              { label: t('pg_stat_campaigns'), val: summary.campaigns },
              { label: t('pg_stat_members'),   val: summary.members.toLocaleString() },
              { label: t('pg_stat_pledged'),   val: `TShs ${fmtMoney(summary.totalPledged)}` },
              { label: t('pg_stat_collected'), val: `TShs ${fmtMoney(summary.totalPaid)}` },
              { label: t('pg_stat_rate'),      val: `${pct}%` },
            ].map(s => (
              <div key={s.label}>
                <p style={{ fontSize: '0.6875rem', fontWeight: 600, letterSpacing: '0.08em', textTransform: 'uppercase', color: 'rgba(255,255,255,.45)', marginBottom: '0.2rem' }}>
                  {s.label}
                </p>
                <p style={{ fontSize: '1.25rem', fontWeight: 700, color: '#FBBF24', fontFamily: 'Lora, serif', letterSpacing: '-0.02em' }}>
                  {s.val}
                </p>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* ── Tab bar ──────────────────────────────────────────────────────── */}
      {visibleTabs.length > 1 && (
        <div style={{ background: 'var(--surface-card)', borderBottom: '1px solid var(--border-subtle)', position: 'sticky', top: 0, zIndex: 20 }}>
          <div className="page-body" style={{ padding: '0 2.5rem' }}>
            <div className="tabs">
              {visibleTabs.map(tab => (
                <button
                  key={tab.id}
                  className={`tab ${activeTab === tab.id ? 'active' : ''}`}
                  onClick={() => setActiveTab(tab.id)}
                >
                  <tab.Icon />
                  {tab.label}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* ── Tab content ──────────────────────────────────────────────────── */}
      <div className="page-body">
        {showSkeleton ? (
          <Skeleton />
        ) : allowedTabIds.length === 0 ? (
          <NoAccess grantLabel={grant?.label} t={t} />
        ) : (
          <>
            {activeTab === 'campaigns' && canSee('campaigns') && (
              <CampaignsTab
                campaigns={visibleCampaigns}
                pledgeTypes={pledgeTypes}
                perms={perms}
                onRefresh={loadAll}
                onDrill={drillToPledges}
                addToast={addToast}
                fmtMoney={fmtMoney}
                fmtDate={fmtDate}
                pctBar={pctBar}
                lang={lang}
              />
            )}

            {activeTab === 'pledges' && canSee('pledges') && (
              <PledgesTab
                campaigns={visibleCampaigns}
                pledgeTypes={pledgeTypes}
                perms={perms}
                initialCampaign={selectedCampaign}
                selectedMember={selectedMember}
                onSelectMember={setSelectedMember}
                onDrillPayments={drillToPayments}
                addToast={addToast}
                fmtMoney={fmtMoney}
                fmtDate={fmtDate}
                pctBar={pctBar}
                lang={lang}
              />
            )}

            {activeTab === 'payments' && canSee('payments') && (
              <PaymentsTab
                perms={perms}
                initialPledge={selectedPledge}
                addToast={addToast}
                fmtMoney={fmtMoney}
                fmtDate={fmtDate}
                lang={lang}
              />
            )}

            {activeTab === 'report' && canSee('report') && (
              <ReportTab
                campaigns={visibleCampaigns}
                pledgeTypes={pledgeTypes}
                perms={perms}
                addToast={addToast}
                fmtMoney={fmtMoney}
                fmtDate={fmtDate}
                pctBar={pctBar}
                lang={lang}
              />
            )}
          </>
        )}
      </div>

      <Toast toasts={toasts} />
    </div>
  );
}

/**
 * ─────────────────────────────────────────────────────────────────────────────
 * ⚠ total_pledged IS OVERSTATED, AND NOT BY THIS FILE (BSS-KKKT-2026-024)
 *
 * pledgeController.getCampaigns builds its figures like this:
 *
 *     FROM pledge_campaigns pc
 *     LEFT JOIN member_pledges   mp ON mp.campaign_id = pc.id
 *     LEFT JOIN pledge_payments  pp ON pp.pledge_id   = mp.id
 *     GROUP BY pc.id, …
 *       COUNT(DISTINCT mp.id)              AS subscriber_count
 *       COALESCE(SUM(mp.annual_amount), 0) AS total_pledged
 *       COALESCE(SUM(pp.amount), 0)        AS total_paid
 *
 * The second join multiplies every pledge row by its number of payments, so
 * SUM(mp.annual_amount) counts each pledge once PER PAYMENT. A pledge of
 * 100,000 that has been paid in three instalments is summed as 300,000.
 * subscriber_count escapes it because of the DISTINCT; total_paid is right
 * because there genuinely is one row per payment. total_pledged is not.
 *
 * So the header's "Pledged" is too high, and the collection rate derived from
 * it is too low — the more faithfully a member pays, the worse the parish
 * appears to be doing. The same figures feed the Campaigns tab.
 *
 * The year filter neither causes this nor fixes it; it only narrows which
 * campaigns are summed. The repair is to aggregate payments in a subquery so
 * the pledge rows are not duplicated:
 *
 *     LEFT JOIN (SELECT pledge_id, SUM(amount) AS paid
 *                  FROM pledge_payments
 *                 WHERE status = 'confirmed'
 *                 GROUP BY pledge_id) pay ON pay.pledge_id = mp.id
 *     … SUM(mp.annual_amount) AS total_pledged,
 *       COALESCE(SUM(pay.paid), 0) AS total_paid
 *
 * Note that also confines total_paid to CONFIRMED payments, which it is not
 * today — an unconfirmed or rejected payment currently counts as collected.
 * Both are left alone deliberately: they change figures the committee may
 * already have quoted, so they want to be a decision rather than a surprise.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * THE ROOT CAUSE IS IN lib/i18n.js (BSS-KKKT-2026-021)
 *
 * useTranslation returns a new object with a new `t` on every call, so any
 * component that puts t in a dependency array gets a new identity every
 * render. Here that produced an endless fetch loop; elsewhere it silently
 * re-runs effects far more often than intended.
 *
 * Memoise it on lang and the whole class of bug disappears:
 *
 *     import { useMemo } from 'react';
 *
 *     export function useTranslation(lang) {
 *       return useMemo(
 *         () => ({ t: (key, vars) => translate(lang, key, vars) }),
 *         [lang]
 *       );
 *     }
 *
 * The object AND the function must both be memoised — returning
 * `{ t: useCallback(...) }` still hands back a fresh object each render, which
 * breaks any caller that destructures nothing and depends on the whole thing.
 *
 * Once that is in, grep the app for dependency arrays containing t and decide
 * each on its merits; they become correct rather than merely harmless.
 * ─────────────────────────────────────────────────────────────────────────────
 */