'use client';
/**
 * PledgesTab.jsx
 * ──────────────
 * Tab 2 — Per-campaign member pledge subscriptions.
 *
 * Styling: uses the KKKT DMP Yombo design system (globals.css component
 * layer + tailwind.config.js tokens). No raw blue/emerald/red utilities —
 * those colours don't exist in the custom Tailwind palette.
 *
 * Layout philosophy: single root background. White surfaces (.card / .modal)
 * are used only for the structured pledge items and the modal — never nested.
 *
 * Bilingual: every visible string goes through t() (en / sw). Add the keys
 * from translations-pledges.js to src/lib/i18n.js.
 *
 * ⚠ THIS TAB'S CONTROLS WERE DEAD FOR EVERY USER (BSS-KKKT-2026-026)
 * ──────────────────────────────────────────────────────────────────
 * It gated on role names:
 *
 *     const canManage  = ['pastor', 'elder', 'group_leader'].includes(role);
 *     const canApprove = ['pastor', 'elder'].includes(role);
 *
 * Three things were wrong with that at once:
 *
 *   1. page.jsx passes `perms`, NOT `role`. So `role` was undefined, both
 *      lists missed, and Subscribe, Change member, Approve, Reject and
 *      Remove were hidden from EVERYONE — Fedha na Mipango included. The tab
 *      rendered as read-only for the whole parish and nothing said why.
 *
 *   2. 'pastor' stopped being a role value at migration 003.
 *
 *   3. elder and group_leader now hold NO sadaka grant at all — the parish
 *      spec says "Elder – Not Sadaka" and "Group Leader – Not SADAKA" — so
 *      had `role` been passed, the lists would have admitted exactly the two
 *      roles that must be kept out and excluded the four that belong.
 *
 * ⚠ AND THE TAB WAS A DEAD END EVEN ONCE THEY WERE BACK (BSS-KKKT-2026-028)
 * ──────────────────────────────────────────────────────────────────────────
 * Fixing the gating above was not enough, because the controls lived in a
 * bar that only renders AFTER a member is selected — and the only way to
 * select one was a picker that said "choose a campaign above" with no
 * campaign selector anywhere above it. Arriving on this tab from the sidebar,
 * a Fedha admin got:
 *
 *     no member  →  member picker  →  "pick a campaign first"  →  nothing
 *
 * The campaign filter, Change member and Subscribe were all inside the
 * member bar behind that same `if (!selectedMember) return …`. The only way
 * in was to drill from the Campaigns tab, which seeds initialCampaign.
 *
 * Two changes close it:
 *
 *   • The bar is built once as `toolbar` and rendered in BOTH branches, so
 *     the campaign selector is there before a member is chosen — the hint
 *     now points at a control that exists.
 *
 *   • MemberPicker searches the PARISH REGISTER (authApi.getMembers) rather
 *     than the selected campaign's existing subscribers. It listed pledge
 *     rows from getCampaignPledges, so a campaign nobody has subscribed to
 *     yet — 2027, opened this month — offered an empty list and there was
 *     no way to add its first pledge. The register is scoped and column-
 *     filtered by the caller's own grant server-side, so this widens nobody.
 *
 * It now asks `perms`, which page.jsx derives from the grant the server
 * sent. Same source as the controller's own can() checks, so the buttons and
 * the endpoints cannot disagree. No role name appears in this file.
 *
 * Props (from page.jsx):
 *   selectedMember    { id, name } | null   — controlled from page; can be set here too
 *   onSelectMember    fn({ id, name })       — lifts member selection up to page
 *   initialCampaign   { id } | null          — pre-selects a campaign filter
 *   campaigns         Campaign[]
 *   perms             resolved grant from page.jsx — see its `perms` useMemo
 *   fmtMoney / fmtDate / pctBar             formatters
 *   onDrillPayments   fn(pledge)
 *   addToast          fn(msg, type)
 *   lang              'en' | 'sw'
 */

import { useState, useEffect, useCallback } from 'react';
import { pledgeApi, authApi } from '../../lib/api';
import { segmentsFor } from '../../lib/smsSegments';
import { useTranslation } from '../../lib/i18n';

// ─── Icons ────────────────────────────────────────────────────────────────────
const PlusIcon = () => (
  <svg width="13" height="13" viewBox="0 0 13 13" fill="none">
    <path d="M6.5 1v11M1 6.5h11" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
  </svg>
);
const CloseIcon = () => (
  <svg width="16" height="16" viewBox="0 0 18 18" fill="none">
    <path d="M4 4l10 10M14 4L4 14" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
  </svg>
);
const SmsIcon = () => (
  <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round">
    <path d="M2 4.5A1.5 1.5 0 0 1 3.5 3h9A1.5 1.5 0 0 1 14 4.5v6A1.5 1.5 0 0 1 12.5 12H6l-3 2.5V12h-.5A1.5 1.5 0 0 1 1 10.5v-6" />
  </svg>
);
const SearchIcon = () => (
  <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round">
    <circle cx="6.5" cy="6.5" r="4.5"/>
    <path d="M10.5 10.5l3.5 3.5"/>
  </svg>
);

// ─── Status badge ─────────────────────────────────────────────────────────────
const STATUS_BADGE = {
  active:   'badge-success',
  pending:  'badge-warning',
  rejected: 'badge-danger',
  inactive: 'badge-neutral',
};

function StatusPill({ status, t }) {
  const known = ['active', 'pending', 'rejected', 'inactive'].includes(status);
  return (
    <span className={`badge ${STATUS_BADGE[status] ?? 'badge-neutral'}`}>
      {known ? t(`pl_status_${status}`) : status}
    </span>
  );
}

// ─── Progress bar ─────────────────────────────────────────────────────────────
function ProgressBar({ pct }) {
  const clamped = Math.min(100, Math.max(0, pct));
  return (
    <div className="progress-bar">
      <div
        className={`progress-fill ${clamped >= 100 ? 'success' : ''}`}
        style={{ width: `${clamped}%` }}
      />
    </div>
  );
}

// ─── Member picker ────────────────────────────────────────────────────────────
/**
 * Shown whenever no member is selected.
 *
 * Searches the parish register, NOT the campaign's subscribers. The previous
 * version read getCampaignPledges and built the list from pledge rows, which
 * meant you could only ever pick someone who already had a pledge in the
 * campaign — so a new campaign could never receive its first one, and the
 * picker needed a campaign before it would show anybody at all.
 *
 * GET /api/auth/members applies the caller's field tier and row scope on the
 * server, so the columns below are rendered only when the response actually
 * carries them. An elder holds no sadaka grant and never reaches this tab;
 * anyone who does reach it sees exactly the columns their tier allows.
 *
 * For the 'member' role we skip the picker entirely — the page wires
 * selectedMember to the logged-in user before rendering this tab.
 */

/** One page of the register. 200 is the server's hard maximum; 25 keeps the
 *  list short enough to scan, and the search narrows it from there. */
const PICKER_PAGE = 25;

function MemberPicker({ onSelect, t }) {
  const [query,   setQuery]   = useState('');
  const [members, setMembers] = useState([]);
  const [total,   setTotal]   = useState(0);
  const [loading, setLoading] = useState(false);
  const [error,   setError]   = useState('');

  // Debounced, so typing a name does not fire a request per keystroke. The
  // empty query runs immediately on mount: landing on a list of real members
  // reads as a working screen, where an empty box reads as a broken one.
  useEffect(() => {
    let cancelled = false;

    const run = async () => {
      setLoading(true);
      setError('');
      try {
        const res = await authApi.getMembers({
          search: query.trim() || undefined,
          limit:  PICKER_PAGE,
          page:   1,
          sortBy: 'full_name',
          order:  'asc',
        });
        const list = res.data?.members ?? [];
        if (!cancelled) {
          setMembers(list);
          setTotal(Number(res.data?.meta?.total ?? list.length));
        }
      } catch (e) {
        if (!cancelled) setError(e?.response?.data?.message ?? t('pl_err_load_members'));
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    const handle = setTimeout(run, query ? 300 : 0);
    return () => { cancelled = true; clearTimeout(handle); };
  }, [query]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div style={{ maxWidth: 520 }}>
      <p className="card-title" style={{ marginBottom: '0.25rem' }}>{t('pl_pick_member')}</p>
      <p className="form-hint" style={{ marginBottom: '0.75rem' }}>{t('pl_pick_member_hint')}</p>

      <div style={{ position: 'relative', marginBottom: '0.75rem' }}>
        <span style={{
          position: 'absolute', left: '0.75rem', top: '50%',
          transform: 'translateY(-50%)', color: 'var(--text-tertiary)',
          pointerEvents: 'none',
        }}>
          <SearchIcon />
        </span>
        <input
          className="input"
          style={{ paddingLeft: '2.25rem' }}
          placeholder={t('pl_search_member')}
          value={query}
          onChange={e => setQuery(e.target.value)}
          autoComplete="off"
        />
      </div>

      {error && <div className="banner banner-danger" style={{ marginBottom: '0.5rem' }}>{error}</div>}

      {loading ? (
        <div className="flex flex-col gap-2">
          {[1, 2, 3].map(i => (
            <div key={i} className="skeleton" style={{ height: 44, borderRadius: 8 }} />
          ))}
        </div>
      ) : members.length === 0 ? (
        <p className="form-hint">{t('pl_no_members_found')}</p>
      ) : (
        <>
          <div style={{
            display: 'flex', flexDirection: 'column', gap: '0.25rem',
            maxHeight: 360, overflowY: 'auto',
          }}>
            {members.map(m => {
              // Whichever identifying number this caller's tier carries.
              const idNumber = m.ahadi_number ?? m.namba_ya_usharika ?? '';
              return (
                <button
                  key={m.id}
                  className="btn btn-ghost"
                  style={{
                    justifyContent: 'flex-start', textAlign: 'left',
                    padding: '0.5rem 0.75rem', borderRadius: 8, gap: '0.5rem',
                  }}
                  onClick={() => onSelect({ id: m.id, name: m.full_name })}
                >
                  {idNumber !== '' && (
                    <span className="badge badge-neutral" style={{ flexShrink: 0 }}>{idNumber}</span>
                  )}
                  <span style={{ fontWeight: 500, color: 'var(--text-primary)' }}>{m.full_name}</span>
                  {m.phone && (
                    <span style={{ marginLeft: 'auto', fontSize: '0.75rem', color: 'var(--text-tertiary)' }}>
                      {m.phone}
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          {/* Say when the register is longer than the page, so a member who is
              simply on page 2 is not read as a member who does not exist. */}
          {total > members.length && (
            <p className="form-hint" style={{ marginTop: '0.5rem' }}>
              {members.length}/{total} · {t('pl_refine_search')}
            </p>
          )}
        </>
      )}
    </div>
  );
}


// ─── Subscribe modal ──────────────────────────────────────────────────────────
function SubscribeModal({ campaigns, subscribedIds, defaultCampaignId, onClose, onSave, t }) {
  const [campaignId, setCampaignId] = useState(defaultCampaignId ?? '');
  const [amount,     setAmount]     = useState('');
  const [pledgeType, setPledgeType] = useState('annual');
  const [notes,      setNotes]      = useState('');
  const [saving,     setSaving]     = useState(false);
  const [error,      setError]      = useState('');

  // Active campaigns the member isn't already subscribed to
  const available = campaigns.filter(
    c => c.is_active && !subscribedIds.includes(c.id)
  );

  const handleSave = async () => {
    if (!campaignId) return setError(t('pl_err_select_campaign'));
    if (!amount || isNaN(Number(amount)) || Number(amount) <= 0)
      return setError(t('pl_err_invalid_amount'));

    setSaving(true);
    setError('');
    try {
      await onSave(Number(campaignId), {
        amount:      Number(amount),
        pledge_type: pledgeType,
        notes:       notes.trim() || undefined,
      });
      onClose();
    } catch (e) {
      setError(e?.response?.data?.message ?? t('pl_err_subscribe'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal" onClick={e => e.stopPropagation()}>
        <div className="modal-header">
          <h2 className="modal-title">{t('pl_subscribe_title')}</h2>
          <button onClick={onClose} className="btn btn-ghost btn-icon btn-sm" aria-label={t('cancel')}>
            <CloseIcon />
          </button>
        </div>

        <div className="modal-body flex flex-col gap-4">
          {error && <div className="banner banner-danger">{error}</div>}

          <div className="form-group">
            <label className="form-label">{t('pl_campaign')}</label>
            <select
              className="select"
              value={campaignId}
              onChange={e => setCampaignId(e.target.value)}
            >
              <option value="">{t('pl_select_campaign')}</option>
              {available.map(c => (
                <option key={c.id} value={c.id}>{c.name} ({c.pledge_year})</option>
              ))}
            </select>
            {available.length === 0 && (
              <p className="form-hint">{t('pl_no_campaigns_available')}</p>
            )}
          </div>

          <div className="form-group">
            <label className="form-label">{t('pl_amount')} (TZS)</label>
            <input
              type="number" min="0" step="1000"
              className="input"
              value={amount}
              onChange={e => setAmount(e.target.value)}
              placeholder={t('pl_amount_placeholder')}
            />
          </div>

          <div className="form-group">
            <label className="form-label">{t('pl_type')}</label>
            <select
              className="select"
              value={pledgeType}
              onChange={e => setPledgeType(e.target.value)}
            >
              <option value="annual">{t('pl_type_annual')}</option>
              <option value="monthly">{t('pl_type_monthly')}</option>
              <option value="weekly">{t('pl_type_weekly')}</option>
              <option value="one_time">{t('pl_type_one_time')}</option>
            </select>
          </div>

          <div className="form-group">
            <label className="form-label">{t('pl_notes')}</label>
            <textarea
              rows={2}
              className="textarea"
              style={{ minHeight: 64 }}
              value={notes}
              onChange={e => setNotes(e.target.value)}
              placeholder={t('pl_notes_placeholder')}
            />
          </div>
        </div>

        <div className="modal-footer">
          <button onClick={onClose} className="btn btn-ghost">{t('cancel')}</button>
          <button onClick={handleSave} disabled={saving} className="btn btn-primary">
            {saving ? t('pl_subscribing') : t('pl_subscribe')}
          </button>
        </div>
      </div>
    </div>
  );
}

// ─── SMS modal (BSS-KKKT-2026-041) ────────────────────────────────────────────
/**
 * Message one member about their own pledges.
 *
 * ⚠ TWO CALLS, AND THEY ARE NOT THE SAME BUTTON.
 *
 * Opening the modal calls previewMemberSms, which sends nothing: it returns
 * the templates this member's own rows support, the text each would produce,
 * the number it would reach and what the gateway will bill. Only the Send
 * button calls sendMemberSms. An SMS cannot be recalled, so the user sees the
 * exact characters before any of them leave.
 *
 * The segment count is computed in the browser as the user types, from
 * lib/smsSegments.js — a byte-identical copy of the server's counter. It is
 * not `length / 160`: one curly quote pasted from Word drops the limit from
 * 160 to 70 and turns a one-part message into three, and the person writing
 * it should see that happen rather than find out on the bill.
 */
function SmsModal({
  member, campaignId, year, onClose, addToast, t, lang,
}) {
  const [loading,  setLoading]  = useState(true);
  const [error,    setError]    = useState('');
  const [sending,  setSending]  = useState(false);
  const [preview,  setPreview]  = useState(null);   // server's reply
  const [templateId, setTemplateId] = useState('');
  const [text,     setText]     = useState('');
  const [history,  setHistory]  = useState([]);

  // ── Load the templates this member's rows support ───────────────────────
  useEffect(() => {
    let cancelled = false;
    (async () => {
      setLoading(true);
      setError('');
      try {
        const r = await pledgeApi.previewMemberSms(member.id, { campaignId, year });
        if (cancelled) return;
        const data = r.data ?? {};
        setPreview(data);
        const first = data.templates?.[0];
        if (first) { setTemplateId(first.id); setText(first.text); }
      } catch (e) {
        if (!cancelled) setError(e?.message ?? t('sms_err_load'));
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [member.id, campaignId, year]); // eslint-disable-line react-hooks/exhaustive-deps

  // Shown so nobody sends the same reminder twice in a week. A failure here
  // must not block sending — it is context, not a gate.
  useEffect(() => {
    let cancelled = false;
    pledgeApi.listMemberSms(member.id, { limit: 3 })
      .then(r => { if (!cancelled) setHistory(r.data?.data ?? []); })
      .catch(() => { /* history is a courtesy */ });
    return () => { cancelled = true; };
  }, [member.id]);

  const pickTemplate = (id) => {
    const tpl = preview?.templates?.find(x => x.id === id);
    setTemplateId(id);
    if (tpl) setText(tpl.text);
  };

  const billing  = segmentsFor(text);
  const maxSeg   = preview?.limits?.max_segments ?? 6;
  const reach    = preview?.member;
  const tooLong  = billing.segments > maxSeg;
  const empty    = !text.trim();
  const canSend  = Boolean(reach?.reachable) && !empty && !tooLong && !sending && !loading;

  const chosen   = preview?.templates?.find(x => x.id === templateId);
  const edited   = Boolean(chosen && text !== chosen.text);

  const handleSend = async () => {
    setSending(true);
    setError('');
    try {
      const r = await pledgeApi.sendMemberSms(member.id, {
        templateId, message: text, campaignId, year,
      });
      if (addToast) addToast(r.data?.message ?? t('sms_sent'), 'success');
      onClose();
    } catch (e) {
      setError(e?.message ?? t('sms_err_send'));
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal" onClick={e => e.stopPropagation()} style={{ maxWidth: 560 }}>
        <div className="modal-header">
          <h2 className="modal-title">{t('sms_title')}</h2>
          <button onClick={onClose} className="btn btn-ghost btn-icon btn-sm" aria-label={t('cancel')}>
            <CloseIcon />
          </button>
        </div>

        <div className="modal-body flex flex-col gap-4">
          {error && <div className="banner banner-danger">{error}</div>}

          {loading ? (
            <div className="flex flex-col gap-2">
              {[1, 2, 3].map(i => <div key={i} className="skeleton" style={{ height: 40, borderRadius: 8 }} />)}
            </div>
          ) : !preview ? null : (
            <>
              {/* ── Who it reaches ────────────────────────────────────── */}
              <div style={{
                padding: '0.625rem 0.75rem', borderRadius: 8,
                background: 'var(--surface-page)',
                border: '1px solid var(--border-subtle)',
              }}>
                <p style={{ fontSize: '0.8125rem', fontWeight: 600, color: 'var(--text-primary)' }}>
                  {reach?.name}
                  {reach?.ahadi_number ? (
                    <span className="badge badge-neutral" style={{ marginLeft: '0.5rem' }}>
                      {reach.ahadi_number}
                    </span>
                  ) : null}
                </p>
                {reach?.reachable ? (
                  <p className="form-hint" style={{ marginTop: '0.125rem' }}>
                    {t('sms_will_go_to')}: <strong>{reach.phone}</strong>
                  </p>
                ) : (
                  <p style={{ marginTop: '0.25rem', fontSize: '0.75rem', color: 'var(--danger)' }}>
                    {reach?.phone_problem ?? t('sms_unreachable')}
                  </p>
                )}
              </div>

              {/* ── Already sent ──────────────────────────────────────── */}
              {history.length > 0 && (
                <p className="form-hint">
                  {t('sms_last_sent')}:{' '}
                  {history.map((h, i) => (
                    <span key={h.id}>
                      {i > 0 && ' · '}
                      {fmtDateShort(h.created_at)}
                      {h.status === 'failed' ? ` (${t('sms_failed_short')})` : ''}
                    </span>
                  ))}
                </p>
              )}

              {/* ── Template ──────────────────────────────────────────── */}
              <div className="form-group">
                <label className="form-label">{t('sms_template')}</label>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.375rem' }}>
                  {preview.templates.map(tpl => (
                    <button
                      key={tpl.id}
                      type="button"
                      onClick={() => pickTemplate(tpl.id)}
                      className={`btn btn-sm ${templateId === tpl.id ? 'btn-primary' : 'btn-secondary'}`}
                    >
                      {lang === 'sw' ? tpl.label_sw : tpl.label_en}
                    </button>
                  ))}
                </div>
              </div>

              {/* ── The message ───────────────────────────────────────── */}
              <div className="form-group">
                <label className="form-label" htmlFor="sms-text">{t('sms_message')}</label>
                <textarea
                  id="sms-text"
                  className="textarea"
                  rows={8}
                  style={{ minHeight: 170, fontFamily: 'inherit', lineHeight: 1.5 }}
                  value={text}
                  onChange={e => setText(e.target.value)}
                />

                {/* The count that matters is parts, not characters — that is
                    what NextSMS bills. Characters are shown beside it because
                    that is what the person is editing. */}
                <p
                  className="form-hint"
                  style={{ marginTop: '0.375rem', color: tooLong ? 'var(--danger)' : undefined }}
                >
                  {billing.characters} {t('sms_characters')} ·{' '}
                  <strong>{billing.segments} {billing.segments === 1 ? t('sms_part_one') : t('sms_part_many')}</strong>
                  {' · '}{billing.remaining} {t('sms_left_in_part')}
                  {edited ? <> · {t('sms_edited')}</> : null}
                </p>

                {/* A single non-GSM character costs more than most people
                    would guess, so name the character rather than the rule. */}
                {billing.encoding === 'UCS-2' && (
                  <p className="form-hint" style={{ color: 'var(--warning)', marginTop: '0.25rem' }}>
                    {t('sms_non_gsm')}: <strong>{billing.nonGsm.join(' ')}</strong> — {t('sms_non_gsm_hint')}
                  </p>
                )}

                {tooLong && (
                  <p style={{ fontSize: '0.75rem', color: 'var(--danger)', marginTop: '0.25rem' }}>
                    {t('sms_too_long')} ({maxSeg})
                  </p>
                )}
              </div>
            </>
          )}
        </div>

        <div className="modal-footer">
          <button onClick={onClose} className="btn btn-ghost">{t('cancel')}</button>
          <button onClick={handleSend} disabled={!canSend} className="btn btn-primary">
            {sending ? t('sms_sending') : t('sms_send')}
          </button>
        </div>
      </div>
    </div>
  );
}

/** dd Mon — enough to tell last week from last month without a formatter prop. */
function fmtDateShort(d) {
  if (!d) return '—';
  try {
    return new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
  } catch { return String(d); }
}

// ─── Main tab ─────────────────────────────────────────────────────────────────
export default function PledgesTab({
  selectedMember,
  onSelectMember,
  initialCampaign,
  campaigns = [],
  perms = {},
  fmtMoney,
  fmtDate,
  pctBar,
  onDrillPayments,
  addToast,
  lang,
  lockMember = false
}) {
  const { t } = useTranslation(lang);

  const [pledges,       setPledges]       = useState([]);
  const [loading,       setLoading]       = useState(false);
  const [error,         setError]         = useState('');
  const [showSubscribe, setShowSubscribe] = useState(false);
  const [showSms,       setShowSms]       = useState(false);
  const [actionLoading, setActionLoading] = useState({}); // pledgeId → bool
  const [editingId,     setEditingId]     = useState(null);
  const [editDraft,     setEditDraft]     = useState('');

  // Campaign filter — pre-seeded from drillToPledges, user can change it
  const [filterCampaign, setFilterCampaign] = useState(initialCampaign?.id ?? '');

  // Sync filter when page changes the initialCampaign (e.g. second drill)
  useEffect(() => {
    setFilterCampaign(initialCampaign?.id ?? '');
  }, [initialCampaign?.id]);

  /**
   * Asked of the grant, never of a role name. page.jsx resolves these from
   * the same MATRIX the controller consults, so a button can never appear
   * for someone the endpoint will refuse — or stay hidden from someone it
   * would allow.
   */
  const canManage  = Boolean(perms.canEditPledge);     // sadaka:write
  const canApprove = Boolean(perms.canApprovePledge);  // sadaka:delete
  const canRemove  = Boolean(perms.canDeletePledge);   // sadaka:delete
  const isSelfOnly = Boolean(perms.isSelfOnly);        // a member reading their own

  /**
   * May message this member (BSS-KKKT-2026-041). uwakili:delete — admin:fedha
   * and super_admin only. NOT the same as canManage: the Treasurer and the
   * Accountant hold sadaka:write and may edit every figure a message would
   * quote, and still may not send one.
   */
  const canSendSms = Boolean(perms.canSendSms);

  const money = (n) => (fmtMoney ? fmtMoney(n) : Number(n).toLocaleString());
  const date  = (d) => (fmtDate  ? fmtDate(d)  : d);

  // ── Load pledges for the selected member ────────────────────────────────────
  const load = useCallback(async () => {
    if (!selectedMember?.id) return;
    setLoading(true);
    setError('');
    try {
      const r = await pledgeApi.getMemberPledges(selectedMember.id);
      setPledges(r.data?.data ?? r.data ?? []);
    } catch (e) {
      setError(e?.response?.data?.message ?? t('pl_err_load'));
    } finally {
      setLoading(false);
    }
  }, [selectedMember?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { load(); }, [load]);

  // ── Subscribe ───────────────────────────────────────────────────────────────
  //
  // addMemberPledge refuses a second row for the same member and campaign with
  // 409 and the id of the one that exists. That is not a rare race here:
  // migration 08 gave every numbered member a PLACEHOLDER row in the standing
  // campaigns, so for those, Subscribe can only ever refuse — the real action
  // is to set an amount on the row they already have.
  //
  // The modal filters those campaigns out of its list, so reaching this is
  // either a stale list or a campaign subscribed from another screen. Either
  // way, refusing with a red banner and leaving the user to find the card
  // themselves is no answer: narrow to that campaign, open its pledge for
  // editing, and say why.
  const handleSubscribe = async (campaignId, data) => {
    try {
      await pledgeApi.addMemberPledge(campaignId, {
        member_id:     selectedMember.id,
        annual_amount: data.amount,
        pledge_type:   data.pledge_type,
        notes:         data.notes,
      });
    } catch (e) {
      const existing = e?.response?.data?.existing_pledge_id;
      if (e?.response?.status === 409 && existing) {
        await load();
        setFilterCampaign(String(campaignId));
        setEditingId(existing);
        setEditDraft('');
        if (addToast) addToast(t('pl_already_subscribed_msg'), 'danger');
        return;   // resolve, so the modal closes onto the card it means
      }
      throw e;    // anything else is the modal's to report
    }
    await load();
  };

  // ── Approve / Reject ────────────────────────────────────────────────────────
  const handleStatusChange = async (pledgeId, status) => {
    setActionLoading(prev => ({ ...prev, [pledgeId]: true }));
    setError('');
    try {
      await pledgeApi.updateMemberPledge(pledgeId, { status });
      await load();
    } catch (e) {
      setError(e?.response?.data?.message ?? t('pl_err_action'));
    } finally {
      setActionLoading(prev => ({ ...prev, [pledgeId]: false }));
    }
  };

  // ── Edit the pledged amount (BSS-KKKT-2026-025) ─────────────────────────────
  //
  // This is the escape hatch the commitment design promises a member: they
  // state an amount once on their profile, the field locks, and the hint
  // says "contact Fedha na Mipango to change it". This is where that lands.
  //
  // The saved row is read back FROM THE SERVER rather than from what was
  // typed: updateMemberPledge also clears is_placeholder and may canonicalise
  // the figure, and a card showing the typed value would disagree with the
  // database until the next reload.
  const handleSaveAmount = async (pledgeId) => {
    const digits = String(editDraft ?? '').replace(/[^0-9]/g, '');
    if (digits === '') { setError(t('pl_err_invalid_amount')); return; }

    setActionLoading(prev => ({ ...prev, [pledgeId]: true }));
    setError('');
    try {
      await pledgeApi.updateMemberPledge(pledgeId, { annual_amount: Number(digits) });
      setEditingId(null);
      setEditDraft('');
      await load();
      if (addToast) addToast(t('pl_amount_saved'), 'success');
    } catch (e) {
      // 409 STAGED_AWAITING_AUTHORISATION: an import has a figure waiting on
      // Fedha. The server's message already names the batch, so show it
      // rather than a generic failure — the user needs to know WHICH batch
      // to decide before this edit can go through.
      setError(e?.message ?? e?.response?.data?.message ?? t('pl_err_action'));
    } finally {
      setActionLoading(prev => ({ ...prev, [pledgeId]: false }));
    }
  };

  const startEdit = (pledge) => {
    setError('');
    setEditingId(pledge.pledge_id);
    // A placeholder opens EMPTY, not at 0 — 0 is a stated pledge of nothing
    // and pre-filling it would invite someone to save it by accident.
setEditDraft(
  Number(pledge.is_placeholder) === 1
    ? ''
    : String(Math.round(Number(pledge.annual_amount ?? 0)))
);
  };

  // ── Delete ──────────────────────────────────────────────────────────────────
  const handleDelete = async (pledgeId) => {
    if (!confirm(t('pl_confirm_remove'))) return;
    setActionLoading(prev => ({ ...prev, [pledgeId]: true }));
    setError('');
    try {
      await pledgeApi.deleteMemberPledge(pledgeId);
      await load();
    } catch (e) {
      setError(e?.response?.data?.message ?? t('pl_err_delete'));
    } finally {
      setActionLoading(prev => ({ ...prev, [pledgeId]: false }));
    }
  };

  // ── Filter pledges by selected campaign ─────────────────────────────────────
  const visiblePledges = filterCampaign
    ? pledges.filter(p => String(p.campaign_id) === String(filterCampaign))
    : pledges;

  const subscribedIds = pledges.map(p => p.campaign_id).filter(Boolean);

  /**
   * ── The toolbar (BSS-KKKT-2026-028) ──────────────────────────────────────
   * Built here, above the early return, and rendered in BOTH branches. It
   * used to be written inline inside the member-selected return only, which
   * is what made this tab a dead end: the campaign selector it carries was
   * unreachable until a member had been picked, and a member could not be
   * picked until a campaign had been. See the note at the top of this file.
   */
  const toolbar = (
    <div style={{
      display: 'flex', alignItems: 'center', justifyContent: 'space-between',
      gap: '1rem', flexWrap: 'wrap', marginTop: '1.5rem',
      padding: '0.75rem 1rem',
      background: 'var(--surface-card)',
      borderRadius: 10,
      border: '1px solid var(--border-subtle)',
    }}>
      <div>
        <p style={{ fontSize: '0.6875rem', fontWeight: 600, letterSpacing: '0.07em', textTransform: 'uppercase', color: 'var(--text-tertiary)', marginBottom: '0.125rem' }}>
          {selectedMember ? t('pl_viewing_member') : t('pl_no_member_selected')}
        </p>

        {selectedMember ? (
          <>
            <p className="card-title" style={{ fontSize: '1rem' }}>{selectedMember.name}</p>
            <p className="form-hint" style={{ marginTop: '0.125rem' }}>
              {visiblePledges.length}{' '}
              {visiblePledges.length === 1 ? t('pl_subscription_one') : t('pl_subscription_many')}
              {filterCampaign && campaigns.find(c => String(c.id) === String(filterCampaign)) && (
                <> · {campaigns.find(c => String(c.id) === String(filterCampaign)).name}</>
              )}
            </p>
          </>
        ) : (
          <p className="form-hint" style={{ marginTop: '0.125rem' }}>
            {isSelfOnly ? t('pl_select_member') : t('pl_pick_member_hint')}
          </p>
        )}
      </div>

      <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center', flexWrap: 'wrap' }}>
        {/* Campaign filter — narrows the cards below, and seeds the campaign
            the Subscribe modal opens on. Present with or without a member. */}
        {campaigns.length > 0 && (
          <select
            className="select"
            style={{ width: 200 }}
            value={filterCampaign}
            onChange={e => setFilterCampaign(e.target.value)}
            aria-label={t('pl_campaign')}
          >
            <option value="">{t('pl_all_campaigns')}</option>
            {campaigns.map(c => (
              <option key={c.id} value={c.id}>{c.name} ({c.pledge_year})</option>
            ))}
          </select>
        )}

        {/* Change member — only once there is one to change. */}
      {selectedMember && canManage && !lockMember && (
          <button
            className="btn btn-ghost btn-sm"
            onClick={() => onSelectMember(null)}
          >
            {t('pl_change_member')}
          </button>
        )}

        {/* SMS — needs a member, and a stricter grant than everything else
            on this bar. Opening it sends nothing; see SmsModal. */}
        {selectedMember && canSendSms && (
          <button onClick={() => setShowSms(true)} className="btn btn-secondary btn-sm">
            <SmsIcon />
            {t('sms_button')}
          </button>
        )}

        {/* Subscribe — needs a member, since the pledge is theirs. */}
        {selectedMember && canManage && (
          <button onClick={() => setShowSubscribe(true)} className="btn btn-primary btn-sm">
            <PlusIcon />
            {t('pl_subscribe_title')}
          </button>
        )}
      </div>
    </div>
  );

  // ── If no member selected: show picker (or empty state for 'member' role) ───
  if (!selectedMember) {
    // A self-only caller: page.jsx wires selectedMember to the logged-in
    // user. If that has not landed yet, show a soft message rather than a
    // member picker they have no business seeing.
    if (isSelfOnly) {
      return (
        <div className="flex flex-col gap-6">
          {toolbar}
          <div className="empty-state">
            <svg className="empty-state-icon" viewBox="0 0 40 40" fill="none">
              <circle cx="20" cy="20" r="18" stroke="currentColor" strokeWidth="1.5" />
              <path d="M20 13v7M20 24v2" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
            </svg>
            <p className="empty-state-body">{t('pl_select_member')}</p>
          </div>
        </div>
      );
    }

    // For leaders / admins: the toolbar, then the register search.
    return (
      <div className="flex flex-col gap-6">
        {toolbar}
        <MemberPicker onSelect={onSelectMember} t={t} />
      </div>
    );
  }

  // ── Render pledges for selected member ───────────────────────────────────────
  return (
    <div className="flex flex-col gap-6">

      {toolbar}

      {/* ── Error banner ─────────────────────────────────────────────────── */}
      {error && <div className="banner banner-danger">{error}</div>}

      {/* ── Loading skeletons ─────────────────────────────────────────────── */}
      {loading && (
        <div className="flex flex-col gap-3">
          {[1, 2, 3].map(i => (
            <div key={i} className="skeleton" style={{ height: 120, borderRadius: 12 }} />
          ))}
        </div>
      )}

      {/* ── Empty state ───────────────────────────────────────────────────── */}
      {!loading && visiblePledges.length === 0 && (
        <div className="empty-state">
          <svg className="empty-state-icon" viewBox="0 0 36 36" fill="none">
            <rect x="4" y="8" width="28" height="20" rx="3" stroke="currentColor" strokeWidth="1.5" />
            <path d="M12 18h12M12 23h7" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
          </svg>
          <p className="empty-state-title">{t('pl_empty_title')}</p>
          {canManage && (
            <div className="empty-state-actions">
              <button onClick={() => setShowSubscribe(true)} className="btn btn-secondary">
                {t('pl_empty_cta')}
              </button>
            </div>
          )}
        </div>
      )}

      {/* ── Pledge cards ──────────────────────────────────────────────────── */}
      {!loading && visiblePledges.map(pledge => {
       const paid  = Number(pledge.total_paid     ?? 0);
const total = Number(pledge.annual_amount ?? 0);
        const pct   = pctBar
          ? pctBar(paid, total)
          : (total > 0 ? Math.min(100, Math.round((paid / total) * 100)) : 0);
        const busy       = !!actionLoading[pledge.pledge_id];
        const isPending  = pledge.pledge_status === 'pending';
        const isRejected = pledge.pledge_status === 'rejected';
        const isEditing  = editingId === pledge.pledge_id;
        const isPlaceholder = Number(pledge.is_placeholder) === 1;
        // A figure waiting on Fedha. The server refuses an edit while this is
        // set (409 STAGED_AWAITING_AUTHORISATION), so the button is hidden
        // rather than offered and then rejected.
        const staged = pledge.staged_amount === null || pledge.staged_amount === undefined
          ? null
          : Number(pledge.staged_amount);

        const borderColor = isPending
          ? 'var(--warning)'
          : isRejected
          ? 'var(--danger)'
          : undefined;

        return (
          <div
            key={pledge.pledge_id}
            className="card card-body flex flex-col gap-4"
            style={{
              borderColor,
              opacity: busy ? 0.6 : 1,
              pointerEvents: busy ? 'none' : undefined,
              transition: 'opacity var(--dur-base) var(--ease-out)',
            }}
          >
            {/* Campaign + status */}
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="card-title">{pledge.campaign_name}</p>
                <p className="card-subtitle">{pledge.campaign_year ?? pledge.pledge_year}</p>
              </div>
              <StatusPill status={pledge.pledge_status ?? 'active'} t={t} />
            </div>

            {/* Amounts + progress */}
            <div className="flex flex-col gap-1.5">
              <div className="flex items-center justify-between text-sm" style={{ color: 'var(--text-secondary)' }}>
                <span>
                  {t('pl_paid')}: <strong style={{ color: 'var(--text-primary)' }}>{money(paid)}</strong>
                </span>
                {isEditing ? (
                  <span style={{ display: 'flex', alignItems: 'center', gap: '0.375rem' }}>
                    <label className="form-label" style={{ margin: 0 }} htmlFor={`amt-${pledge.pledge_id}`}>
                      {t('pl_pledged')}
                    </label>
                    <input
                      id={`amt-${pledge.pledge_id}`}
                      className="input"
                      style={{ width: 130, textAlign: 'right' }}
                      value={editDraft === '' ? '' : Number(editDraft).toLocaleString('en-US')}
                      onChange={e => setEditDraft(e.target.value.replace(/[^0-9]/g, '').slice(0, 12))}
                      onKeyDown={e => {
                        if (e.key === 'Enter')  handleSaveAmount(pledge.pledge_id);
                        if (e.key === 'Escape') { setEditingId(null); setEditDraft(''); }
                      }}
                      inputMode="numeric"
                      autoFocus
                      autoComplete="off"
                    />
                  </span>
                ) : (
                  <span>
                    {t('pl_pledged')}:{' '}
                    <strong style={{ color: 'var(--text-primary)' }}>
                      {/* ⚠ A placeholder is NOT a pledge of zero. getMemberPledges
                          keeps these rows on purpose so a member can see they are
                          subscribed with no amount set; printing money(0) here told
                          them they had pledged nothing. */}
                      {isPlaceholder ? t('pl_no_amount_set') : money(total)}
                    </strong>
                  </span>
                )}
              </div>
              <ProgressBar pct={pct} />
              <p className="form-hint" style={{ marginTop: 0 }}>
                {isPlaceholder ? t('pl_no_amount_hint') : `${Math.round(pct)}% ${t('pl_fulfilled')}`}
              </p>
              {staged !== null && (
                <p className="form-hint" style={{ marginTop: 0, color: 'var(--warning)' }}>
                  {t('pl_staged_notice')}: <strong>{money(staged)}</strong>
                </p>
              )}
            </div>

            {/* Meta */}
            <div className="flex flex-wrap gap-x-5 gap-y-1 text-xs" style={{ color: 'var(--text-tertiary)' }}>
              <span>
                {t('pl_type')}:{' '}
                <strong style={{ color: 'var(--text-secondary)' }}>
                  {pledge.pledge_type ? t(`pl_type_short_${pledge.pledge_type}`) : '—'}
                </strong>
              </span>
              {pledge.subscribed_at && (
                <span>
                  {t('pl_subscribed')}:{' '}
                  <strong style={{ color: 'var(--text-secondary)' }}>{date(pledge.subscribed_at)}</strong>
                </span>
              )}
              {pledge.last_payment_date && (
                <span>
                  {t('pl_last_payment')}:{' '}
                  <strong style={{ color: 'var(--text-secondary)' }}>{date(pledge.last_payment_date)}</strong>
                </span>
              )}
            </div>

            {/* Actions */}
            <div
              className="flex flex-wrap items-center gap-2 pt-3"
              style={{ borderTop: '1px solid var(--border-subtle)' }}
            >
              {onDrillPayments && (
                <button onClick={() => onDrillPayments(pledge)} className="btn btn-ghost btn-sm">
                  {t('pl_view_payments')}
                </button>
              )}

              {canManage && !isPending && (
                isEditing ? (
                  <span style={{ display: 'flex', gap: '0.5rem', marginLeft: 'auto' }}>
                    <button
                      onClick={() => { setEditingId(null); setEditDraft(''); }}
                      className="btn btn-ghost btn-sm"
                    >
                      {t('cancel')}
                    </button>
                    <button
                      onClick={() => handleSaveAmount(pledge.pledge_id)}
                      className="btn btn-primary btn-sm"
                    >
                      {t('save')}
                    </button>
                  </span>
                ) : staged !== null ? (
                  <span className="form-hint" style={{ marginLeft: 'auto' }}>
                    {t('pl_edit_blocked')}
                  </span>
                ) : (
                  <button
                    onClick={() => startEdit(pledge)}
                    className="btn btn-secondary btn-sm"
                    style={{ marginLeft: 'auto' }}
                  >
                    {isPlaceholder ? t('pl_set_amount') : t('pl_edit_amount')}
                  </button>
                )
              )}

              {canApprove && isPending && (
                <div className="flex items-center gap-2 ml-auto">
                  <button
                    onClick={() => handleStatusChange(pledge.pledge_id, 'active')}
                    className="btn btn-primary btn-sm"
                  >
                    {t('pl_approve')}
                  </button>
                  <button
                    onClick={() => handleStatusChange(pledge.pledge_id, 'rejected')}
                    className="btn btn-secondary btn-sm"
                    style={{ color: 'var(--danger)' }}
                  >
                    {t('pl_reject')}
                  </button>
                </div>
              )}

              {canRemove && !isPending && (
                <button
                  onClick={() => handleDelete(pledge.pledge_id)}
                  className="btn btn-ghost btn-sm"
                  style={{ color: 'var(--danger)' }}
                >
                  {t('pl_remove')}
                </button>
              )}
            </div>
          </div>
        );
      })}

      {/* ── SMS modal ─────────────────────────────────────────────────────── */}
      {showSms && selectedMember && (
        <SmsModal
          member={selectedMember}
          campaignId={filterCampaign || null}
          year={undefined}
          onClose={() => setShowSms(false)}
          addToast={addToast}
          t={t}
          lang={lang}
        />
      )}

      {/* ── Subscribe modal ───────────────────────────────────────────────── */}
      {showSubscribe && (
        <SubscribeModal
          campaigns={campaigns}
          subscribedIds={subscribedIds}
          defaultCampaignId={filterCampaign || initialCampaign?.id || ''}
          onClose={() => setShowSubscribe(false)}
          onSave={handleSubscribe}
          t={t}
        />
      )}
    </div>
  );
}