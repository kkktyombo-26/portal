'use client';
/**
 * app/dashboard/meetings/resolutions/page.jsx
 * ─────────────────────────────────────────────
 * Cross-meeting open resolutions accountability view.
 *
 * Visibility and editability come from the vikao grant (BSS-KKKT-2026-003):
 *   vikao:read  → see the resolutions inside your row scope
 *   vikao:write → change implementation_status inline, within that scope
 *
 * The row scope for meetings is NOT always the member scope: an elder manages
 * his own jumuiya's members but, per BSS-KKKT-2026-006, meetings parish-wide.
 * access.scopeFor('vikao') answers that; access.memberScope does not.
 *
 * Features:
 *   • Stat strip — total / overdue / due soon / on track / no deadline
 *   • Filter bar — urgency, group, implementation_status, search
 *   • Grouped view (by group/meeting) or flat list toggle
 *   • Inline status update (StatusPicker)
 *   • Click row → navigate to meeting detail page
 *   • Responsive table with mobile card fallback
 */

import { useState, useEffect, useCallback, useMemo, Fragment } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '../../../../hooks/useAuth';
import { meetingApi, groupApi } from '../../../../lib/api';

// ── Icons ─────────────────────────────────────────────────────────────────────
/**
 * ⚠ THE SIZE GOES ON THE <svg>, NOT IN A CLASS NAME.
 * Ref: BSS-KKKT-2026-044
 *
 * Every icon here used to be written:
 *
 *     const IconUsers = ({ className = '' }) =>
 *       <svg className={className} viewBox="0 0 20 20" …>
 *
 * and used as <IconUsers className="w-3.5 h-3.5" />. An <svg> with a viewBox
 * and no width or height has NO intrinsic size — it fills whatever box it is
 * in. The Tailwind sizing utilities were not reaching this page, so instead
 * of 14 pixels each icon grew to several hundred, and the group header pushed
 * the entire table off the screen behind a giant navy figure.
 *
 * Two further things were wrong with that signature:
 *
 *   • It destructured `className` ALONE, so every style={{ color: … }} the
 *     page passed was silently thrown away — which is why the oversized icon
 *     was also the wrong colour.
 *
 *   • It made each icon's size a thing some other file had to get right.
 *
 * So: a `size` prop with a real default, written straight onto the element,
 * and `style` passed through. The rest of this codebase has always done it
 * this way (see components/pledges/PledgesTab.jsx) — this file was the one
 * that did not.
 */
const svgProps = (size, style) => ({
  width: size, height: size, viewBox: '0 0 20 20',
  fill: 'none', stroke: 'currentColor', strokeWidth: 1.5,
  style: { flexShrink: 0, display: 'block', ...style },
  'aria-hidden': true,
});

const IconCheckSquare  = ({ size = 16, style }) => <svg {...svgProps(size, style)}><rect x="3" y="3" width="14" height="14" rx="2"/><path d="M7 10l2.5 2.5L14 7" strokeLinecap="round" strokeLinejoin="round"/></svg>;
const IconAlertCircle  = ({ size = 16, style }) => <svg {...svgProps(size, style)}><circle cx="10" cy="10" r="8"/><path d="M10 6v4M10 14h.01" strokeLinecap="round"/></svg>;
const IconUsers        = ({ size = 16, style }) => <svg {...svgProps(size, style)}><circle cx="7" cy="6" r="3"/><path d="M1 17c0-3.314 2.686-6 6-6" strokeLinecap="round"/><circle cx="14" cy="6" r="3"/><path d="M19 17c0-3.314-2.686-6-6-6" strokeLinecap="round"/></svg>;
const IconSearch       = ({ size = 16, style }) => <svg {...svgProps(size, style)}><circle cx="8.5" cy="8.5" r="5.5"/><path d="M14.5 14.5l3 3" strokeLinecap="round"/></svg>;
const IconX            = ({ size = 16, style }) => <svg {...svgProps(size, style)} strokeWidth={1.75}><path d="M5 5l10 10M15 5L5 15" strokeLinecap="round"/></svg>;
const IconChevronRight = ({ size = 16, style }) => <svg {...svgProps(size, style)}><path d="M7.5 4.5l5 5.5-5 5.5" strokeLinecap="round" strokeLinejoin="round"/></svg>;
const IconChurch       = ({ size = 16, style }) => <svg {...svgProps(size, style)}><path d="M10 2v4M8 4h4" strokeLinecap="round"/><path d="M4 18V9l6-4 6 4v9"/><rect x="8" y="13" width="4" height="5"/></svg>;
const IconList         = ({ size = 16, style }) => <svg {...svgProps(size, style)}><path d="M4 6h12M4 10h12M4 14h12" strokeLinecap="round"/></svg>;
const IconLayout       = ({ size = 16, style }) => <svg {...svgProps(size, style)}><rect x="2" y="2" width="7" height="7" rx="1"/><rect x="11" y="2" width="7" height="7" rx="1"/><rect x="2" y="11" width="16" height="7" rx="1"/></svg>;
const IconRefresh      = ({ size = 16, style }) => <svg {...svgProps(size, style)}><path d="M4 4v5h5" strokeLinecap="round" strokeLinejoin="round"/><path d="M4.07 9A7 7 0 1 0 5.5 5.3" strokeLinecap="round"/></svg>;

// ── Helpers ───────────────────────────────────────────────────────────────────
function formatDate(d) {
  if (!d) return '—';
  return new Date(d).toLocaleDateString('sw-TZ', { day: 'numeric', month: 'short', year: 'numeric' });
}

function daysUntil(deadline) {
  if (!deadline) return null;
  const d     = new Date(deadline);
  const today = new Date(); today.setHours(0, 0, 0, 0);
  return Math.round((d - today) / 86400000);
}

function urgencyFromDeadline(deadline, status) {
  if (status === 'completed' || status === 'cancelled') return 'done';
  if (!deadline) return 'no_deadline';
  const diff = daysUntil(deadline);
  if (diff < 0)  return 'overdue';
  if (diff <= 7) return 'due_soon';
  return 'on_track';
}

const URGENCY_CONFIG = {
  overdue:     { label: 'Imepita Tarehe',  cls: 'badge-danger',   dot: 'danger',   order: 1 },
  due_soon:    { label: 'Inakaribia',       cls: 'badge-warning',  dot: 'pending',  order: 2 },
  on_track:    { label: 'Iko Sawa',         cls: 'badge-success',  dot: 'active',   order: 3 },
  no_deadline: { label: 'Bila Tarehe',      cls: 'badge-neutral',  dot: 'inactive', order: 4 },
  done:        { label: 'Imekamilika',      cls: 'badge-success',  dot: 'active',   order: 5 },
};

const STATUS_CONFIG = {
  pending:     { label: 'Inasubiri',    cls: 'badge-warning' },
  in_progress: { label: 'Inaendelea',   cls: 'badge-gold'    },
  completed:   { label: 'Imekamilika',  cls: 'badge-success' },
  cancelled:   { label: 'Imefutwa',     cls: 'badge-danger'  },
  deferred:    { label: 'Imeahirishwa', cls: 'badge-neutral' },
};

const STATUS_OPTIONS = ['pending', 'in_progress', 'completed', 'cancelled', 'deferred'];

/** uamuzi is one decision; maamuzi is more than one. The page said "3 uamuzi". */
const maamuzi = (n) => `${n} ${n === 1 ? 'uamuzi' : 'maamuzi'}`;

/**
 * The deadline, said the way a person would say it.
 *
 * It used to read "7 siku iliyopita", which is neither the right word order
 * nor the right agreement, and "Siku 30" on its own did not say whether that
 * was time left or time gone.
 */
function deadlineText(urgency, diff) {
  if (diff === null) return null;
  if (urgency === 'overdue')  return `Imechelewa siku ${Math.abs(diff)}`;
  if (urgency === 'due_soon') return diff === 0 ? 'Leo ndiyo mwisho' : `Zimebaki siku ${diff}`;
  if (urgency === 'on_track') return `Zimebaki siku ${diff}`;
  return null;
}

// ── Inline status picker ──────────────────────────────────────────────────────
function StatusPicker({ resolutionId, meetingId, currentStatus, onUpdate }) {
  const [open,    setOpen]    = useState(false);
  const [loading, setLoading] = useState(false);
  const cfg = STATUS_CONFIG[currentStatus] || STATUS_CONFIG.pending;

  async function pick(newStatus) {
    if (newStatus === currentStatus) { setOpen(false); return; }
    setLoading(true); setOpen(false);
    try {
      await meetingApi.updateResolution(meetingId, resolutionId, {
        implementation_status: newStatus,
      });
      onUpdate(resolutionId, newStatus);
    } catch (err) {
      alert(err.message || 'Imeshindwa kubadilisha hali.');
    } finally { setLoading(false); }
  }

  return (
    <div style={{ position: 'relative', display: 'inline-block' }}>
      <button
        className={`badge ${cfg.cls}`}
        style={{ cursor: loading ? 'wait' : 'pointer', opacity: loading ? 0.6 : 1 }}
        onClick={e => { e.stopPropagation(); setOpen(o => !o); }}
        disabled={loading}
      >
        {cfg.label} {loading ? '…' : '▾'}
      </button>
      {open && (
        <>
          {/* backdrop */}
          <div
            style={{ position: 'fixed', inset: 0, zIndex: 40 }}
            onClick={() => setOpen(false)}
          />
          <div
            className="card"
            style={{
              position: 'absolute', top: 'calc(100% + 4px)', left: 0, zIndex: 50,
              minWidth: 170, padding: '0.3rem 0',
              boxShadow: 'var(--shadow-lg)',
            }}
          >
            {STATUS_OPTIONS.map(s => {
              const c = STATUS_CONFIG[s];
              return (
                <button
                  key={s}
                  onClick={e => { e.stopPropagation(); pick(s); }}
                  style={{
                    display: 'block', width: '100%', textAlign: 'left',
                    padding: '0.4rem 0.75rem', background: 'none',
                    border: 'none', cursor: 'pointer',
                  }}
                  className="hover-row"
                >
                  <span className={`badge ${c.cls}`}>{c.label}</span>
                </button>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
}

// ── Resolution row ────────────────────────────────────────────────────────────
function ResolutionRow({ r, canEdit, onUpdate, onNavigate, showGroup }) {
  const urgency = urgencyFromDeadline(r.deadline, r.implementation_status);
  const uCfg    = URGENCY_CONFIG[urgency] || URGENCY_CONFIG.no_deadline;
  const diff    = daysUntil(r.deadline);
  const when    = deadlineText(urgency, diff);

  /**
   * One colour, carried by the rail and the date.
   *
   * ⚠ Each row used to print an urgency badge AND a coloured date AND a
   *   status badge — three chips competing on every line, which is what made
   *   a list of four resolutions hard to read. Urgency is now a 3px rail down
   *   the left of the row and the colour of the date. The only badge left is
   *   the status, which is a BUTTON: it should be the thing that looks
   *   clickable, and before this it looked like the other two.
   */
  const accent = urgency === 'overdue'  ? 'var(--danger)'
               : urgency === 'due_soon' ? 'var(--warning, #d97706)'
               : urgency === 'on_track' ? 'var(--success)'
               : 'var(--border-default)';

  return (
    <tr
      style={{ cursor: 'pointer' }}
      onClick={() => onNavigate(r.meeting_id)}
      className="hover-row"
    >
      {/* Rail + number. The rail is what makes an overdue row findable
          while scrolling, without reading anything. */}
      <td style={{ padding: 0, width: 46 }}>
        <div style={{ display: 'flex', alignItems: 'stretch', minHeight: 58 }}>
          <div style={{ width: 3, background: accent, flexShrink: 0 }} />
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', flex: 1 }}>
            <span style={{
              width: 24, height: 24, borderRadius: '50%',
              background: 'var(--surface-sunken)',
              border: '1px solid var(--border-default)',
              display: 'flex', alignItems: 'center', justifyContent: 'center',
              fontSize: '0.6875rem', fontWeight: 700, color: 'var(--text-secondary)',
            }}>
              {r.resolution_number}
            </span>
          </div>
        </div>
      </td>

      {/* The decision itself — the reason anyone opens this page, so it gets
          the room. Three lines rather than two: these are whole sentences. */}
      <td style={{ padding: '0.75rem 1rem', maxWidth: 460 }}>
        <p style={{
          fontSize: '0.875rem', fontWeight: 500, color: 'var(--text-primary)',
          lineHeight: 1.5, display: '-webkit-box', WebkitLineClamp: 3,
          WebkitBoxOrient: 'vertical', overflow: 'hidden',
        }}>
          {r.description}
        </p>
        <div style={{
          display: 'flex', gap: '0.375rem', flexWrap: 'wrap',
          marginTop: '0.3rem', alignItems: 'center',
          fontSize: '0.75rem', color: 'var(--text-tertiary)',
        }}>
          <span>{r.meeting_title}</span>
          {showGroup && (
            <>
              <span>·</span>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                {r.group_id ? r.group_name : (<><IconChurch size={11} /> Kanisa Lote</>)}
              </span>
            </>
          )}
        </div>
      </td>

      {/* Responsible */}
      <td className="hidden md:table-cell" style={{ padding: '0.75rem 1rem', width: 150 }}>
        {r.responsible_name ? (
          <span style={{ fontSize: '0.8125rem', color: 'var(--text-secondary)' }}>{r.responsible_name}</span>
        ) : r.responsible_note ? (
          <span style={{ fontSize: '0.75rem', color: 'var(--text-tertiary)', fontStyle: 'italic' }}>{r.responsible_note}</span>
        ) : (
          /* Said in words. A bare em dash left the reader wondering whether
             nobody was named or the column had failed to load. */
          <span style={{ fontSize: '0.75rem', color: 'var(--text-tertiary)' }}>Hajateuliwa</span>
        )}
      </td>

      {/* Deadline — the date in the urgency colour, and underneath it what
          that means in days. No badge. */}
      <td className="hidden sm:table-cell" style={{ padding: '0.75rem 1rem', width: 160 }}>
        {r.deadline ? (
          <>
            <div style={{
              fontSize: '0.8125rem', fontWeight: 600,
              color: urgency === 'overdue' || urgency === 'due_soon' ? accent : 'var(--text-secondary)',
            }}>
              {formatDate(r.deadline)}
            </div>
            {when && (
              <div style={{
                fontSize: '0.6875rem', marginTop: 2,
                color: urgency === 'overdue' ? 'var(--danger)' : 'var(--text-tertiary)',
                fontWeight: urgency === 'overdue' ? 600 : 400,
              }}>
                {when}
              </div>
            )}
          </>
        ) : (
          <span style={{ fontSize: '0.75rem', color: 'var(--text-tertiary)' }}>Bila tarehe</span>
        )}
      </td>

      {/* Status — the one interactive control on the row. */}
      <td style={{ padding: '0.75rem 1rem', width: 150 }} onClick={e => e.stopPropagation()}>
        {canEdit ? (
          <StatusPicker
            resolutionId={r.id}
            meetingId={r.meeting_id}
            currentStatus={r.implementation_status}
            onUpdate={onUpdate}
          />
        ) : (
          <span className={`badge ${STATUS_CONFIG[r.implementation_status]?.cls || 'badge-neutral'}`}>
            {STATUS_CONFIG[r.implementation_status]?.label || r.implementation_status}
          </span>
        )}
      </td>

      <td style={{ padding: '0.75rem 0.75rem', width: 32 }}>
        <IconChevronRight size={15} style={{ color: 'var(--text-tertiary)' }} />
      </td>
    </tr>
  );
}

// ── Group section header ──────────────────────────────────────────────────────
function GroupHeader({ label, count, openCount, isChurch }) {
  return (
    <tr>
      <td colSpan={6} style={{ padding: 0 }}>
        {/* A band with a gold rule, so a section reads as a heading rather
            than as one more row of the table it sits in. */}
        <div style={{
          display: 'flex', alignItems: 'center', gap: '0.5rem',
          padding: '0.5rem 1rem 0.5rem 0.75rem',
          background: 'var(--surface-sunken)',
          borderTop: '1px solid var(--border-default)',
          borderBottom: '1px solid var(--border-default)',
          borderLeft: '3px solid var(--gold)',
        }}>
          {isChurch
            ? <IconChurch size={14} style={{ color: 'var(--text-tertiary)' }} />
            : <IconUsers  size={14} style={{ color: 'var(--text-tertiary)' }} />}
          <span style={{
            fontSize: '0.75rem', fontWeight: 700, letterSpacing: '0.04em',
            textTransform: 'uppercase', color: 'var(--text-secondary)',
          }}>
            {label}
          </span>
          <span style={{ fontSize: '0.75rem', color: 'var(--text-tertiary)' }}>
            {maamuzi(count)}
          </span>
          {openCount > 0 && (
            <span className="badge badge-warning" style={{ marginLeft: 'auto' }}>
              {openCount} wazi
            </span>
          )}
        </div>
      </td>
    </tr>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// MAIN PAGE
// ─────────────────────────────────────────────────────────────────────────────
export default function ResolutionsPage() {
  const router            = useRouter();
  const { user, access }  = useAuth();

  // ⚠ Was `['pastor','elder','group_leader'].includes(user.role)`. After
  // migration 003 that excluded super_admin, so the Mchungaji and the Katibu
  // saw read-only badges and could not move a single resolution forward.
  const canEditAny = access.can('vikao', 'write');
  const vikaoScope = access.scopeFor('vikao');
  const myGroupId  = user?.group_id ?? user?.groupId ?? null;

  /**
   * Per-row editability. A group-scoped manager may change their own
   * jumuiya's resolutions but not church-level ones — the backend enforces
   * exactly this, so showing them a picker that 403s on click is worse than
   * showing a badge.
   */
  const canEditRow = (r) => {
    if (!canEditAny) return false;
    if (vikaoScope === 'all') return true;
    if (vikaoScope === 'group') {
      return r.group_id != null && String(r.group_id) === String(myGroupId);
    }
    return false;
  };

  // ── Data ─────────────────────────────────────────────────────────────────
  const [resolutions, setResolutions] = useState([]);
  const [groups,      setGroups]      = useState([]);
  const [loading,     setLoading]     = useState(true);
  const [error,       setError]       = useState('');
  const [summary,     setSummary]     = useState(null);

  // ── Filters ───────────────────────────────────────────────────────────────
  const [search,      setSearch]      = useState('');
  const [urgFilter,   setUrgFilter]   = useState('');   // overdue|due_soon|on_track|no_deadline
  const [statusFilter,setStatusFilter]= useState('');   // pending|in_progress|...
  const [groupFilter, setGroupFilter] = useState('');   // group_id or '' for all
  const [viewMode,    setViewMode]    = useState('grouped'); // grouped | flat

  // ── Fetch ─────────────────────────────────────────────────────────────────
  const fetchData = useCallback(async () => {
    setLoading(true); setError('');
    try {
      // ⚠ The "Kanisa Lote tu" option has value "church", and this used to
      // send it as ?group_id=church. The backend builds `m.group_id = ?`, so
      // MySQL coerced 'church' to 0 and the query matched nothing — the
      // option returned an empty list instead of the church-level
      // resolutions. Church-level is a client-side filter on group_id IS
      // NULL, not a group id.
      const params = {};
      if (groupFilter && groupFilter !== 'church') params.group_id = groupFilter;

      const [rRes, gRes] = await Promise.all([
        meetingApi.getOpenResolutions(params),
        groupApi.getAll({ is_archived: 0 }),
      ]);

      const rows = rRes.data.data || [];
      setResolutions(rows);
      setSummary(rRes.data.summary);
      setGroups(gRes.data.data || []);
    } catch (err) {
      setError(err.message || 'Imeshindwa kupakia maamuzi.');
    } finally {
      setLoading(false);
    }
  }, [groupFilter]);

  useEffect(() => { fetchData(); }, [fetchData]);

  // ── Inline status update ──────────────────────────────────────────────────
  function handleStatusUpdate(resId, newStatus) {
    setResolutions(prev =>
      prev.map(r => r.id === resId ? { ...r, implementation_status: newStatus } : r)
    );
    // The stat strip reads filteredSummary, which is a useMemo over the list
    // we just updated, so it recounts on its own. `summary` holds only the
    // server's unfiltered total for the "X zote" sub-label, and that has not
    // changed — the resolution is still open, just at a different status.
    // (This used to be a setSummary that returned prev unchanged.)
  }

  // ── Derived / filtered list ───────────────────────────────────────────────
  const filtered = useMemo(() => {
    let list = [...resolutions];

    if (search) {
      const q = search.toLowerCase();
      list = list.filter(r =>
        r.description?.toLowerCase().includes(q) ||
        r.meeting_title?.toLowerCase().includes(q) ||
        r.group_name?.toLowerCase().includes(q) ||
        r.responsible_name?.toLowerCase().includes(q)
      );
    }

    if (statusFilter) {
      list = list.filter(r => r.implementation_status === statusFilter);
    }

    if (urgFilter) {
      list = list.filter(r => {
        const u = urgencyFromDeadline(r.deadline, r.implementation_status);
        return u === urgFilter;
      });
    }

    // Church-level only — see the note in fetchData.
    if (groupFilter === 'church') {
      list = list.filter(r => r.group_id == null);
    }

    return list;
  }, [resolutions, search, statusFilter, urgFilter, groupFilter]);

  // ── Grouped view data ─────────────────────────────────────────────────────
  const grouped = useMemo(() => {
    const map = new Map(); // key → { label, isChurch, rows }

    for (const r of filtered) {
      const key   = r.group_id ? String(r.group_id) : '__church__';
      const label = r.group_id ? (r.group_name || `Kikundi #${r.group_id}`) : 'Kanisa Lote';
      if (!map.has(key)) {
        map.set(key, { key, label, isChurch: !r.group_id, rows: [] });
      }
      map.get(key).rows.push(r);
    }

    // Sort: church first, then alphabetical
    return [...map.values()].sort((a, b) => {
      if (a.isChurch) return -1;
      if (b.isChurch) return 1;
      return a.label.localeCompare(b.label);
    });
  }, [filtered]);

  // ── Recalculated summary from filtered list ───────────────────────────────
  const filteredSummary = useMemo(() => ({
    total:       filtered.length,
    overdue:     filtered.filter(r => urgencyFromDeadline(r.deadline, r.implementation_status) === 'overdue').length,
    due_soon:    filtered.filter(r => urgencyFromDeadline(r.deadline, r.implementation_status) === 'due_soon').length,
    on_track:    filtered.filter(r => urgencyFromDeadline(r.deadline, r.implementation_status) === 'on_track').length,
    no_deadline: filtered.filter(r => !r.deadline).length,
  }), [filtered]);

  const hasFilters = search || urgFilter || statusFilter || groupFilter;
  const showGroup  = !groupFilter; // hide group column when filtered to one group

  // ─────────────────────────────────────────────────────────────────────────
  // RENDER
  // ─────────────────────────────────────────────────────────────────────────
  return (
    <div>
      {/* ── Page header ───────────────────────────────────────────────────── */}
      <div className="page-header">
        <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', flexWrap: 'wrap', gap: '1rem' }}>
          <div>
            <h1 className="page-header-title">Maamuzi Wazi</h1>
            <p className="page-header-subtitle">
              Maamuzi yote yanayosubiri utekelezaji — vikao vyote unavyoweza kufikia
            </p>
          </div>
          <div className="page-header-actions">
            <button
              className="btn btn-secondary btn-sm"
              onClick={fetchData}
              disabled={loading}
            >
              <IconRefresh size={14} style={loading ? { animation: 'spin 1s linear infinite' } : undefined} />
              Onyesha upya
            </button>
          </div>
        </div>
      </div>

      <div className="px-8 py-6 max-w-content">

        {/* ── Error ─────────────────────────────────────────────────────── */}
        {error && (
          <div className="banner banner-danger" style={{ marginBottom: '1.25rem' }}>
            <IconAlertCircle size={16} />
            <span className="text-sm">{error}</span>
          </div>
        )}

        {/* ── Stat strip ─────────────────────────────────────────────────
            ⚠ Five identical cards, three of them reading 0, gave the eye
              nothing to land on — the screen said "3, 3, 0, 0, 0" in one
              weight and left the reader to work out which mattered.

              The total is a plain figure. The other four are FILTERS, and
              they now look like filters: a zero one is quiet and not
              clickable, a non-zero one carries its colour, and the active
              one is outlined. Overdue is the only thing on this page that
              is urgent, so it is the only thing drawn in red. */}
        <div style={{
          display: 'flex', alignItems: 'stretch', gap: '0.75rem',
          flexWrap: 'wrap', marginBottom: '1.25rem',
        }}>
          {/* Total */}
          <div className="stat-card" style={{ minWidth: 150, flex: '0 0 auto' }}>
            <p className="stat-label">Maamuzi Wazi</p>
            <p className="stat-value">{loading ? '…' : filteredSummary.total}</p>
            {!loading && summary?.total != null && summary.total !== filteredSummary.total && (
              <p className="stat-delta neutral">{summary.total} zote</p>
            )}
          </div>

          {/* The four urgency filters */}
          <div style={{
            display: 'flex', gap: '0.5rem', flexWrap: 'wrap',
            alignItems: 'center', flex: '1 1 auto',
          }}>
            {[
              { key: 'overdue',     label: 'Imepita tarehe',   color: 'var(--danger)' },
              { key: 'due_soon',    label: 'Inakaribia',       color: 'var(--warning, #d97706)' },
              { key: 'on_track',    label: 'Iko sawa',         color: 'var(--success)' },
              { key: 'no_deadline', label: 'Bila tarehe',      color: 'var(--text-tertiary)' },
            ].map(f => {
              const n       = filteredSummary[f.key] ?? 0;
              const active  = urgFilter === f.key;
              const enabled = n > 0 || active;
              return (
                <button
                  key={f.key}
                  type="button"
                  disabled={!enabled}
                  onClick={() => setUrgFilter(u => (u === f.key ? '' : f.key))}
                  title={enabled ? `Chuja: ${f.label}` : undefined}
                  style={{
                    display: 'flex', alignItems: 'center', gap: '0.5rem',
                    padding: '0.5rem 0.75rem', borderRadius: 8,
                    background: active ? 'var(--surface-sunken)' : 'var(--surface-card)',
                    border: `1px solid ${active ? f.color : 'var(--border-default)'}`,
                    boxShadow: active ? `inset 0 0 0 1px ${f.color}` : 'none',
                    cursor: enabled ? 'pointer' : 'default',
                    opacity: enabled ? 1 : 0.45,
                    font: 'inherit', transition: 'border-color .12s, box-shadow .12s',
                  }}
                >
                  <span style={{
                    fontSize: '1.125rem', fontWeight: 700, lineHeight: 1,
                    fontVariantNumeric: 'tabular-nums',
                    color: n > 0 ? f.color : 'var(--text-tertiary)',
                  }}>
                    {loading ? '…' : n}
                  </span>
                  <span style={{
                    fontSize: '0.75rem', color: 'var(--text-secondary)', whiteSpace: 'nowrap',
                  }}>
                    {f.label}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* ── Filter bar ────────────────────────────────────────────────── */}
        <div
          style={{
            display: 'flex', gap: '0.625rem', flexWrap: 'wrap',
            alignItems: 'center', marginBottom: '1rem',
          }}
        >
          {/* Search */}
          <div className="search-bar" style={{ flex: '1 1 220px', minWidth: 200 }}>
            <IconSearch size={15} style={{ color: 'var(--text-tertiary)' }} />
            <input
              placeholder="Tafuta uamuzi, kikao, kikundi…"
              value={search}
              onChange={e => setSearch(e.target.value)}
            />
            {search && (
              <button onClick={() => setSearch('')}>
                <IconX size={14} style={{ color: 'var(--text-tertiary)' }} />
              </button>
            )}
          </div>

          {/* Status filter */}
          <select
            className="select"
            style={{ maxWidth: 180 }}
            value={statusFilter}
            onChange={e => setStatusFilter(e.target.value)}
          >
            <option value="">Hali zote</option>
            <option value="pending">Inasubiri</option>
            <option value="in_progress">Inaendelea</option>
            <option value="completed">Imekamilika</option>
            <option value="deferred">Imeahirishwa</option>
            <option value="cancelled">Imefutwa</option>
          </select>

          {/* Group filter */}
          <select
            className="select"
            style={{ maxWidth: 200 }}
            value={groupFilter}
            onChange={e => setGroupFilter(e.target.value)}
          >
            <option value="">Vikundi vyote</option>
            <option value="church">Kanisa Lote tu</option>
            {groups.map(g => (
              <option key={g.id} value={g.id}>{g.name}</option>
            ))}
          </select>

          {/* Clear filters */}
          {hasFilters && (
            <button
              className="btn btn-ghost btn-sm"
              onClick={() => { setSearch(''); setUrgFilter(''); setStatusFilter(''); setGroupFilter(''); }}
            >
              <IconX size={14} /> Ondoa Vichujio
            </button>
          )}

          {/* View mode toggle */}
          <div
            style={{
              display: 'flex', borderRadius: 8, overflow: 'hidden',
              border: '1px solid var(--border-default)',
              marginLeft: 'auto', flexShrink: 0,
            }}
          >
            {[
              { mode: 'grouped', Icon: IconLayout, title: 'Grouped' },
              { mode: 'flat',    Icon: IconList,   title: 'Flat'    },
            ].map(({ mode, Icon, title }) => (
              <button
                key={mode}
                title={title}
                onClick={() => setViewMode(mode)}
                style={{
                  padding: '0.375rem 0.625rem',
                  background: viewMode === mode ? 'var(--gold)' : 'transparent',
                  border: 'none', cursor: 'pointer',
                  display: 'flex', alignItems: 'center',
                  transition: 'background 0.12s',
                }}
              >
                <Icon
                  size={14}
                  style={{ color: viewMode === mode ? 'var(--navy-dark)' : 'var(--text-secondary)' }}
                />
              </button>
            ))}
          </div>
        </div>

        {/* ── Active filter chips ───────────────────────────────────────── */}
        {urgFilter && (
          <div style={{ display: 'flex', gap: '0.5rem', marginBottom: '0.75rem', flexWrap: 'wrap' }}>
            <div
              style={{
                display: 'inline-flex', alignItems: 'center', gap: '0.375rem',
                padding: '0.25rem 0.625rem', borderRadius: 20,
                background: 'rgba(196,154,42,0.12)', border: '1px solid rgba(196,154,42,0.3)',
                fontSize: '0.75rem', color: 'var(--navy)',
              }}
            >
              <IconList size={12} />
              {URGENCY_CONFIG[urgFilter]?.label}
              <button
                onClick={() => setUrgFilter('')}
                style={{ background: 'none', border: 'none', cursor: 'pointer', display: 'flex' }}
              >
                <IconX size={12} />
              </button>
            </div>
          </div>
        )}

        {/* ── Loading skeleton ──────────────────────────────────────────── */}
        {loading && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
            {[1, 2, 3, 4, 5].map(i => (
              <div key={i} className="skeleton" style={{ height: 64, borderRadius: 10 }}/>
            ))}
          </div>
        )}

        {/* ── Empty state ───────────────────────────────────────────────── */}
        {!loading && filtered.length === 0 && (
          <div className="card">
            <div className="empty-state">
              <IconCheckSquare size={40} style={{ color: 'var(--success)' }} />
              <p className="empty-state-title">
                {hasFilters ? 'Hakuna Matokeo' : 'Maamuzi Yote Yamekamilika! '}
              </p>
              <p className="empty-state-body">
                {hasFilters
                  ? 'Hakuna maamuzi yanayolingana na vichujio ulivyochagua.'
                  : 'Hakuna maamuzi yanayosubiri utekelezaji kwa vikao unavyoweza kuona.'}
              </p>
              {hasFilters && (
                <div className="empty-state-actions">
                  <button
                    className="btn btn-secondary btn-sm"
                    onClick={() => { setSearch(''); setUrgFilter(''); setStatusFilter(''); setGroupFilter(''); }}
                  >
                    Ondoa Vichujio
                  </button>
                </div>
              )}
            </div>
          </div>
        )}

        {/* ── Table ─────────────────────────────────────────────────────── */}
        {!loading && filtered.length > 0 && (
          <div className="card" style={{ overflow: 'hidden' }}>
            <table className="data-table">
              <thead>
                <tr>
                  <th style={{ width: 44 }}>#</th>
                  <th>Uamuzi</th>
                  <th className="hidden md:table-cell">Anayehusika</th>
                  <th className="hidden sm:table-cell">Tarehe ya Mwisho</th>
                  <th>Hali</th>
                  <th style={{ width: 36 }}></th>
                </tr>
              </thead>
              <tbody>
                {viewMode === 'grouped'
                  ? grouped.map(section => {
                      const openCount = section.rows.filter(r =>
                        ['pending', 'in_progress'].includes(r.implementation_status)
                      ).length;
                      // ⚠ This was a bare <> fragment with the key on
                      // GroupHeader instead. A keyless fragment inside a map
                      // warns in the console and makes React re-create the
                      // whole section on every reorder, losing any open
                      // StatusPicker. Fragment.key is the fix.
                      return (
                        <Fragment key={section.key}>
                          <GroupHeader
                            label={section.label}
                            count={section.rows.length}
                            openCount={openCount}
                            isChurch={section.isChurch}
                          />
                          {section.rows.map(r => (
                            <ResolutionRow
                              key={r.id}
                              r={r}
                              canEdit={canEditRow(r)}
                              onUpdate={handleStatusUpdate}
                              onNavigate={id => router.push(`/dashboard/meetings/${id}`)}
                              showGroup={false}
                            />
                          ))}
                        </Fragment>
                      );
                    })
                  : filtered.map(r => (
                      <ResolutionRow
                        key={r.id}
                        r={r}
                        canEdit={canEditRow(r)}
                        onUpdate={handleStatusUpdate}
                        onNavigate={id => router.push(`/dashboard/meetings/${id}`)}
                        showGroup={showGroup}
                      />
                    ))
                }
              </tbody>
            </table>

            {/* Footer */}
            {/* ⚠ This read "3 uamuzi⚠ 3 imepita tarehe ya mwisho" — no gap
                between the two spans, and uamuzi is the singular. */}
            <div className="card-footer" style={{
              display: 'flex', alignItems: 'center', justifyContent: 'space-between',
              gap: '1rem', flexWrap: 'wrap',
            }}>
              <span style={{ fontSize: '0.75rem', color: 'var(--text-tertiary)' }}>
                {maamuzi(filtered.length)}
                {filtered.length !== resolutions.length && ` kati ya ${resolutions.length} yaliyo wazi`}
              </span>
              {filteredSummary.overdue > 0 && (
                <span style={{ fontSize: '0.75rem', color: 'var(--danger)', fontWeight: 600, display: 'inline-flex', alignItems: 'center', gap: '0.375rem' }}>
                  <IconAlertCircle size={13} />
                  {filteredSummary.overdue} yamepita tarehe ya mwisho
                </span>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}