'use client';
import { useState, useEffect, useCallback, useRef } from 'react';
import { useParams } from 'next/navigation';
import Link from 'next/link';
import { useAuth } from '../../../../hooks/useAuth';
import { useTranslation } from '../../../../lib/i18n';
import { groupApi, userApi } from '../../../../lib/api';
import PageHeader from '../../../../components/ui/PageHeader';
import Modal from '../../../../components/ui/Modal';
import Toast from '../../../../components/ui/Toast';

// ─── Constants ────────────────────────────────────────────────────────────────
const GROUP_TYPES = ['jumuiya', 'ministry', 'administrative', 'other'];
const GROUP_TYPE_LABELS = {
  en: { jumuiya: 'Jumuiya', ministry: 'Ministry', administrative: 'Administrative', other: 'Other' },
  sw: { jumuiya: 'Jumuiya', ministry: 'Huduma',   administrative: 'Utawala',        other: 'Nyingine' },
};
const GROUP_TYPE_ICONS = {
  jumuiya: '◉', ministry: '✦', administrative: '◈', other: '◇',
};

const MEMBER_ROLE_LABELS = {
  en: { pastor: 'Pastor', elder: 'Elder', group_leader: 'Leader', member: 'Member' },
  sw: { pastor: 'Mchungaji', elder: 'Mzee', group_leader: 'Kiongozi', member: 'Msharika' },
};

const ROLE_IN_GROUP_OPTIONS = [
  { value: 'member',    en: 'Member',    sw: 'Msharika' },
  { value: 'leader',    en: 'Leader',    sw: 'Kiongozi'   },
  { value: 'secretary', en: 'Secretary', sw: 'Katibu'     },
  { value: 'treasurer', en: 'Treasurer', sw: 'Mweka Hazina' },
  { value: 'other',     en: 'Other',     sw: 'Nyingine'   },
];

// Role → visual weight for sorting/display
const ROLE_RANK = { leader: 0, secretary: 1, treasurer: 2, member: 3, other: 4 };

const CURRENT_YEAR = new Date().getFullYear();

// ─── Helpers ──────────────────────────────────────────────────────────────────
function fmt(dateStr) {
  if (!dateStr) return '—';
  return new Date(dateStr).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
}

function fmtShort(dateStr) {
  if (!dateStr) return null;
  return new Date(dateStr).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}

function getInitials(name) {
  if (!name) return '?';
  return name.trim().split(/\s+/).map(w => w[0]).slice(0, 2).join('').toUpperCase();
}

// ─── Visual language ──────────────────────────────────────────────────────────
// Content is light, gold is the signal, shapes are nearly square, figures are
// mono. Colours come from the theme only.
const PAGE_CSS = `
  .gr-avatar { border-radius: 50%; flex-shrink: 0; display: flex; align-items: center; justify-content: center; background: var(--navy-dark); color: var(--gold); font-weight: 700; object-fit: cover; object-position: center top; }
  .gr-list { background: var(--surface-card); border: 1px solid var(--border-subtle); border-radius: 4px; overflow: hidden; }
  .gr-list > * + * { border-top: 1px solid var(--border-subtle); }
  .gr-row { display: grid; grid-template-columns: 48px 1fr auto; gap: 0 14px; align-items: start; padding: 14px 20px; border-left: 2px solid transparent; transition: background 150ms ease, border-color 150ms ease; }
  .gr-row:hover { background: var(--surface-page); border-left-color: var(--gold); }
  .gr-name { font-size: 14px; font-weight: 600; color: var(--text-primary); line-height: 1.2; }
  .gr-meta { font-size: 11px; color: var(--text-secondary); }
  .gr-chip { display: inline-flex; align-items: center; gap: 4px; font-size: 11px; padding: 3px 8px; border-radius: 4px; border: 1px solid var(--border-subtle); color: var(--text-secondary); text-decoration: none; }
  a.gr-chip { color: var(--navy); font-weight: 600; }
  a.gr-chip:hover { border-color: var(--gold); }
  .gr-pill { display: inline-flex; font-size: 10px; font-weight: 700; letter-spacing: 0.06em; text-transform: uppercase; padding: 2px 7px; border-radius: 4px; border: 1px solid var(--gold); color: var(--gold-dark); }
  .gr-remove { font-size: 11px; font-weight: 600; color: var(--danger); background: none; border: none; cursor: pointer; padding: 2px 0; }
  .gr-remove:hover { text-decoration: underline; }
  .gr-stats { display: grid; grid-template-columns: repeat(auto-fit, minmax(96px, 1fr)); gap: 3px; margin-bottom: 20px; }
  .gr-stat { background: var(--surface-card); border-top: 3px solid var(--gold); border-radius: 4px; padding: 12px 8px; text-align: center; }
  .gr-stat-value { font-size: 1.5rem; font-weight: 700; line-height: 1; color: var(--text-primary); font-variant-numeric: tabular-nums; }
  .gr-label { font-size: 0.625rem; font-weight: 700; letter-spacing: 0.14em; text-transform: uppercase; color: var(--text-secondary); margin-top: 6px; }
  .gr-eyebrow { font-size: 0.625rem; font-weight: 700; letter-spacing: 0.18em; text-transform: uppercase; color: var(--gold-dark); }
  .gr-input { height: 34px; border-radius: 4px; border: 1px solid var(--border-default); background: var(--surface-card); color: var(--text-primary); font-size: 13px; padding: 0 10px; }
  .gr-input:focus { outline: 2px solid var(--gold); outline-offset: -1px; }
  .gr-empty { padding: 48px 20px; text-align: center; font-size: 13px; color: var(--text-secondary); }
  .gr-tab { padding: 10px 16px; font-size: 14px; font-weight: 600; background: none; border: none; border-bottom: 2px solid transparent; margin-bottom: -1px; cursor: pointer; }
  .gr-tab.active { border-bottom-color: var(--gold); color: var(--navy); }
  .gr-count { margin-left: 6px; font-size: 10px; font-weight: 700; border-radius: 4px; padding: 1px 6px; background: var(--surface-sunken); color: var(--text-secondary); }
  .gr-tab.active .gr-count { background: var(--navy-dark); color: var(--gold); }
`;

// ─── Member Avatar ─────────────────────────────────────────────────────────────
function MemberAvatar({ member, size = 56 }) {
  const [imgErr, setImgErr] = useState(false);
  const url = member.profile_photo_url || member.avatar;
  const box = { width: size, height: size };

  if (url && !imgErr) {
    return <img src={url} alt={member.full_name} onError={() => setImgErr(true)} className="gr-avatar" style={box} />;
  }
  return (
    <div className="gr-avatar" style={{ ...box, fontSize: size * 0.33 }}>
      {getInitials(member.full_name)}
    </div>
  );
}

// ─── Role pill ────────────────────────────────────────────────────────────────
function RolePill({ role, lang }) {
  const opt = ROLE_IN_GROUP_OPTIONS.find(r => r.value === role);
  if (!opt || role === 'member') return null;
  return <span className="gr-pill">{lang === 'sw' ? opt.sw : opt.en}</span>;
}

// ─── Status indicator ─────────────────────────────────────────────────────────
const STATUS = {
  active:   { color: 'var(--success)',        en: 'Active',   sw: 'Hai' },
  inactive: { color: 'var(--warning)',        en: 'Inactive', sw: 'Hafanyi kazi' },
  former:   { color: 'var(--text-secondary)', en: 'Former',   sw: 'Wa zamani' },
};

function StatusDot({ status, lang }) {
  const s = STATUS[status] || STATUS.active;
  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 10, fontWeight: 600, color: s.color }}>
      <span style={{ width: 6, height: 6, borderRadius: '50%', background: s.color, flexShrink: 0 }} />
      {lang === 'sw' ? s.sw : s.en}
    </span>
  );
}

// ─── Member Card ─────────────────────────────────────────────────────────────
function MemberCard({ m, lang, isManager, onRemove }) {
  const roleLabel     = MEMBER_ROLE_LABELS[lang]?.[m.system_role] || m.system_role;
  const genderLabel   = m.gender === 'Male'
    ? (lang === 'sw' ? 'Mwanaume' : 'Male')
    : m.gender === 'Female'
    ? (lang === 'sw' ? 'Mwanamke' : 'Female')
    : null;

  return (
    <div className="gr-row">
      <MemberAvatar member={m} size={48} />

      <div style={{ minWidth: 0 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap', marginBottom: 3 }}>
          <span className="gr-name">{m.full_name}</span>
          <RolePill role={m.role_in_group} lang={lang} />
        </div>

        <p className="gr-meta" style={{ marginBottom: 6 }}>
          {[roleLabel, genderLabel, m.year].filter(Boolean).join(' · ')}
        </p>

        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
          {m.phone && <a href={`tel:${m.phone}`} className="gr-chip font-mono">{m.phone}</a>}
          {m.joined_date && (
            <span className="gr-chip">
              {lang === 'sw' ? 'Alijiunga' : 'Joined'} {fmtShort(m.joined_date)}
            </span>
          )}
          {m.member_status && m.member_status !== 'hai' && (
            <span className="gr-chip" style={{ background: 'var(--warning-bg)', color: 'var(--warning)' }}>
              {m.member_status}
            </span>
          )}
        </div>
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 8 }}>
        <StatusDot status={m.status} lang={lang} />
        {isManager && m.status === 'active' && (
          <button
            type="button"
            className="gr-remove"
            onClick={() => onRemove({ membershipId: m.membership_id || m.id, name: m.full_name })}
          >
            {lang === 'sw' ? 'Ondoa' : 'Remove'}
          </button>
        )}
      </div>
    </div>
  );
}

// ─── Members stats bar ─────────────────────────────────────────────────────────
function MembersStats({ members, lang }) {
  const active  = members.filter(m => m.status === 'active');
  const male    = active.filter(m => m.gender === 'Male').length;
  const female  = active.filter(m => m.gender === 'Female').length;
  const leaders = active.filter(m => m.role_in_group && m.role_in_group !== 'member').length;
  const total   = active.length;
  const withPhone = active.filter(m => m.phone).length;

  const stats = [
    { value: total,     label: lang === 'sw' ? 'Washarika'  : 'Members' },
    { value: male,      label: lang === 'sw' ? 'Wanaume'    : 'Male'    },
    { value: female,    label: lang === 'sw' ? 'Wanawake'   : 'Female'  },
    { value: leaders,   label: lang === 'sw' ? 'Viongozi'   : 'Leaders' },
    { value: withPhone, label: lang === 'sw' ? 'Na Simu'    : 'With phone' },
  ];

  return (
    <div className="gr-stats">
      {stats.map(s => (
        <div key={s.label} className="gr-stat">
          <p className="gr-stat-value font-mono">{s.value}</p>
          <p className="gr-label">{s.label}</p>
        </div>
      ))}
    </div>
  );
}

// ─── Search bar ───────────────────────────────────────────────────────────────
function SearchBar({ value, onChange, lang }) {
  const label = lang === 'sw' ? 'Tafuta Msharika…' : 'Search members…';
  return (
    <input
      type="search"
      className="gr-input"
      style={{ flex: 1, minWidth: 160 }}
      value={value}
      onChange={e => onChange(e.target.value)}
      placeholder={label}
      aria-label={label}
    />
  );
}

// ─── Main page ─────────────────────────────────────────────────────────────────
export default function GroupDetailPage() {
  const { id } = useParams();
  const { user, lang } = useAuth();
  const { t } = useTranslation(lang);

  const [group,      setGroup]      = useState(null);
  const [members,    setMembers]    = useState([]);
  const [allUsers,   setAllUsers]   = useState([]);
  // Active members regardless of the list filters. null = not known yet.
  const [activeIds,  setActiveIds]  = useState(null);
  const [membersError, setMembersError] = useState(false);
  const membersRequest = useRef(0);
  const [loading,    setLoading]    = useState(true);
  const [toast,      setToast]      = useState(null);
  const [activeTab,  setActiveTab]  = useState('members');
  const [search,     setSearch]     = useState('');

  // Member year filter
  const [memberYear,   setMemberYear]   = useState('');
  const [memberStatus, setMemberStatus] = useState('active');

  // Edit group modal
  const [editOpen, setEditOpen] = useState(false);
  const [editForm, setEditForm] = useState({});
  const [saving,   setSaving]   = useState(false);

  // Add member modal
  const [addOpen,      setAddOpen]      = useState(false);
  const [addForm,      setAddForm]      = useState({ user_id: '', year: CURRENT_YEAR, role_in_group: 'member', joined_date: '' });
  const [addingMember, setAddingMember] = useState(false);

  // Remove member confirm
  const [removeTarget, setRemoveTarget] = useState(null);

  const isManager = ['pastor', 'elder'].includes(user?.role);

  const showToast = (msg, type = 'success') => {
    setToast({ msg, type });
    setTimeout(() => setToast(null), 3500);
  };

  const fetchGroup = useCallback(async () => {
    try {
      setLoading(true);
      const res = await groupApi.getById(id);
      const g = res.data.data;
      setGroup(g);
      setEditForm({
        name:        g.name,
        name_sw:     g.name_sw,
        type:        g.type,
        year:        g.year        || CURRENT_YEAR,
        start_date:  g.start_date  || '',
        end_date:    g.end_date    || '',
        description: g.description || '',
      });
    } catch (_) {
      showToast(lang === 'sw' ? 'Kikundi hakipatikani' : 'Group not found', 'error');
    } finally {
      setLoading(false);
    }
  }, [id, lang]);

  const fetchMembers = useCallback(async () => {
    // Typing a year fires one request per keystroke; only the latest counts.
    const request = ++membersRequest.current;
    setMembersError(false);
    try {
      const params = {};
      if (memberYear)   params.year   = memberYear;
      if (memberStatus) params.status = memberStatus;
      const res = await groupApi.getMembers(id, params);
      if (request === membersRequest.current) setMembers(res.data.data || []);
    } catch (_) {
      if (request === membersRequest.current) { setMembers([]); setMembersError(true); }
    }
  }, [id, memberYear, memberStatus]);

  const fetchAllUsers = useCallback(async () => {
    setActiveIds(null);
    try {
      const [users, active] = await Promise.all([
        userApi.getAll(),
        groupApi.getMembers(id, { status: 'active' }),
      ]);
      setAllUsers(users.data.data || []);
      setActiveIds(new Set((active.data.data || []).map(m => m.user_id || m.id)));
    } catch (err) {
      setToast({ msg: err.message, type: 'error' });
    }
  }, [id]);

  useEffect(() => { fetchGroup(); }, [fetchGroup]);
  useEffect(() => { fetchMembers(); }, [fetchMembers]);
  useEffect(() => { if (addOpen) fetchAllUsers(); }, [addOpen, fetchAllUsers]);

  const handleEdit = async (e) => {
    e.preventDefault();
    try {
      setSaving(true);
      await groupApi.update(id, {
        ...editForm,
        year:       editForm.year       || null,
        start_date: editForm.start_date || null,
        end_date:   editForm.end_date   || null,
      });
      showToast(lang === 'sw' ? 'Kikundi kimesasishwa' : 'Group updated');
      setEditOpen(false);
      fetchGroup();
    } catch (err) {
      showToast(err.response?.data?.message || err.message, 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleAddMember = async () => {
    if (!addForm.user_id) return;
    try {
      setAddingMember(true);
      await groupApi.addMember(id, {
        user_id:       addForm.user_id,
        year:          addForm.year         || CURRENT_YEAR,
        role_in_group: addForm.role_in_group || 'member',
        joined_date:   addForm.joined_date  || null,
      });
      showToast(lang === 'sw' ? 'Msharika ameongezwa' : 'Member added');
      setAddOpen(false);
      setAddForm({ user_id: '', year: CURRENT_YEAR, role_in_group: 'member', joined_date: '' });
      fetchMembers();
      fetchGroup();
    } catch (err) {
      showToast(err.response?.data?.message || err.message, 'error');
    } finally {
      setAddingMember(false);
    }
  };

  const handleRemoveMember = async () => {
    if (!removeTarget) return;
    try {
      await groupApi.removeMember(id, removeTarget.membershipId);
      showToast(lang === 'sw' ? 'Msharika ameondolewa' : 'Member removed');
      setRemoveTarget(null);
      fetchMembers();
      fetchGroup();
    } catch (err) {
      showToast(err.response?.data?.message || err.message, 'error');
    }
  };

  const handleArchive = async () => {
    try {
      await groupApi.archive(id);
      showToast(lang === 'sw' ? 'Kikundi kimehifadhiwa' : 'Group archived');
      fetchGroup();
    } catch (err) {
      showToast(err.response?.data?.message || err.message, 'error');
    }
  };

  const setF  = (f) => (e) => setEditForm(v => ({ ...v, [f]: e.target.value }));
  const setAF = (f) => (e) => setAddForm(v => ({ ...v, [f]: e.target.value }));

  const availableUsers = activeIds ? allUsers.filter(u => !activeIds.has(u.id)) : [];

  // Filtered + sorted members for the active tab
  const filteredMembers = members
    .filter(m => !search || m.full_name?.toLowerCase().includes(search.toLowerCase()))
    .sort((a, b) => {
      const ra = ROLE_RANK[a.role_in_group] ?? 3;
      const rb = ROLE_RANK[b.role_in_group] ?? 3;
      if (ra !== rb) return ra - rb;
      return (a.full_name || '').localeCompare(b.full_name || '');
    });

  if (loading) {
    return (
      <div className="py-24 flex justify-center">
        <span className="w-5 h-5 border-2 border-border border-t-ink-muted rounded-full animate-spin" />
      </div>
    );
  }

  if (!group) {
    return (
      <div className="px-8 py-16 text-center">
        <p className="text-sm text-ink-muted mb-4">
          {lang === 'sw' ? 'Kikundi hakipatikani' : 'Group not found'}
        </p>
        <Link href="/dashboard/groups" className="btn-secondary text-sm">
          ← {lang === 'sw' ? 'Rudi' : 'Go back'}
        </Link>
      </div>
    );
  }

  // The group's own total: the list below changes with its filters.
  const activeMemberCount = group.active_member_count ?? members.filter(m => m.status === 'active').length;

  return (
    <div>
      <style>{PAGE_CSS}</style>
      <PageHeader
        breadcrumb={
          <Link href="/dashboard/groups" className="hover:text-ink transition-colors">
            {lang === 'sw' ? 'Vikundi' : 'Groups'}
          </Link>
        }
        title={lang === 'sw' ? (group.name_sw || group.name) : group.name}
        subtitle={
          <span className="flex items-center gap-2 flex-wrap">
            <span className="text-xs font-semibold text-ink-muted uppercase tracking-wider">
              {GROUP_TYPE_LABELS[lang]?.[group.type] || group.type}
            </span>
            {group.year && (
              <>
                <span className="text-ink-faint">·</span>
                <span className="font-mono text-xs text-ink-faint">{group.year}</span>
              </>
            )}
            <span className="text-ink-faint">·</span>
            <span className="font-mono text-xs text-ink-faint">
              {activeMemberCount} {lang === 'sw' ? 'washarika' : 'active members'}
            </span>
            {group.is_archived && (
              <>
                <span className="text-ink-faint">·</span>
                <span className="text-2xs font-semibold uppercase tracking-wider text-ink-faint border border-hairline rounded px-1.5 py-0.5">
                  {lang === 'sw' ? 'Imehifadhiwa' : 'Archived'}
                </span>
              </>
            )}
          </span>
        }
        action={isManager && (
          <div className="flex items-center gap-2">
            {!group.is_archived && (
              <button onClick={() => setAddOpen(true)} className="btn-secondary text-sm">
                + {lang === 'sw' ? 'Ongeza Msharika' : 'Add Member'}
              </button>
            )}
            <button onClick={() => setEditOpen(true)} className="btn-primary text-sm">
              {lang === 'sw' ? 'Hariri' : 'Edit'}
            </button>
          </div>
        )}
      />

      <div className="px-8 py-6 max-w-content">

        {/* ── Tabs ────────────────────────────────────────────────────────── */}
        <div className="flex border-b border-hairline mb-6">
          {[
            { id: 'members', en: 'Members',   sw: 'Washarika' },
            { id: 'history', en: 'History',   sw: 'Historia'  },
            { id: 'info',    en: 'Info',       sw: 'Maelezo'   },
          ].map(tab => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              aria-pressed={activeTab === tab.id}
              className={`gr-tab ${activeTab === tab.id ? 'active' : 'text-ink-muted hover:text-ink'}`}
            >
              {lang === 'sw' ? tab.sw : tab.en}
              {tab.id === 'members' && <span className="gr-count font-mono">{activeMemberCount}</span>}
            </button>
          ))}
        </div>

        {/* ════════════════════════════════════════════════════════════════════
            TAB: MEMBERS
        ════════════════════════════════════════════════════════════════════ */}
        {activeTab === 'members' && (
          <div>
            {/* Stats bar */}
            {members.some(m => m.status === 'active') && (
              <MembersStats members={members} lang={lang} />
            )}

            {/* Filter + search row */}
            <div style={{ display: 'flex', gap: 10, marginBottom: 16, flexWrap: 'wrap', alignItems: 'center' }}>
              <SearchBar value={search} onChange={setSearch} lang={lang} />

              <input
                type="number"
                className="gr-input"
                style={{ width: 90 }}
                placeholder={lang === 'sw' ? 'Mwaka' : 'Year'}
                aria-label={lang === 'sw' ? 'Mwaka' : 'Year'}
                value={memberYear}
                onChange={e => setMemberYear(e.target.value)}
                min="1900" max={CURRENT_YEAR + 5}
              />

              <select
                className="gr-input"
                aria-label={lang === 'sw' ? 'Hali' : 'Status'}
                value={memberStatus}
                onChange={e => setMemberStatus(e.target.value)}
              >
                <option value="active">{lang === 'sw' ? 'Wanaofanya kazi' : 'Active'}</option>
                <option value="former">{lang === 'sw' ? 'Wa zamani'       : 'Former'}</option>
                <option value="">     {lang === 'sw' ? 'Wote'             : 'All'   }</option>
              </select>
            </div>

            {/* Member list */}
            {membersError ? (
              <div className="gr-list gr-empty" role="alert">
                <p style={{ color: 'var(--danger)' }}>
                  {lang === 'sw' ? 'Imeshindikana kupakia washarika.' : 'Could not load members.'}
                </p>
                <button type="button" onClick={fetchMembers} className="btn-secondary" style={{ marginTop: 12 }}>
                  {lang === 'sw' ? 'Jaribu tena' : 'Retry'}
                </button>
              </div>
            ) : filteredMembers.length === 0 ? (
              <div className="gr-list gr-empty">
                {search
                  ? (lang === 'sw' ? 'Hakuna matokeo' : 'No results found')
                  : (lang === 'sw' ? 'Hakuna washarika' : 'No members found')}
              </div>
            ) : (
              <div className="gr-list">
                {filteredMembers.map(m => (
                  <MemberCard
                    key={m.membership_id || m.id}
                    m={m}
                    lang={lang}
                    isManager={isManager}
                    onRemove={setRemoveTarget}
                  />
                ))}
              </div>
            )}

            {filteredMembers.length > 0 && (
              <p className="gr-meta font-mono" style={{ marginTop: 10, textAlign: 'right' }}>
                {filteredMembers.length} {lang === 'sw' ? 'washarika wanaonyeshwa' : 'members shown'}
              </p>
            )}
          </div>
        )}

        {/* ════════════════════════════════════════════════════════════════════
            TAB: HISTORY
        ════════════════════════════════════════════════════════════════════ */}
        {activeTab === 'history' && (
          <HistoryTab id={id} lang={lang} isManager={isManager} groupApi={groupApi} />
        )}

        {/* ════════════════════════════════════════════════════════════════════
            TAB: INFO
        ════════════════════════════════════════════════════════════════════ */}
        {activeTab === 'info' && (
          <div className="space-y-4">
            <div className="card">
              <div className="flex items-start gap-4">
                <span
                  className="w-10 h-10 rounded-lg border border-hairline flex items-center justify-center text-lg flex-shrink-0"
                  style={{ background: 'var(--navy-muted)', color: 'var(--navy)' }}
                >
                  {GROUP_TYPE_ICONS[group.type] || '◇'}
                </span>
                <div className="flex-1 min-w-0 space-y-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <h2 className="font-display text-base font-bold text-ink">
                      {lang === 'sw' ? (group.name_sw || group.name) : group.name}
                    </h2>
                    <span className="badge-navy">
                      {GROUP_TYPE_LABELS[lang]?.[group.type] || group.type}
                    </span>
                    {group.is_archived && (
                      <span className="text-2xs font-semibold uppercase tracking-wider text-ink-faint border border-hairline rounded px-1.5 py-0.5">
                        {lang === 'sw' ? 'Imehifadhiwa' : 'Archived'}
                      </span>
                    )}
                  </div>
                  {group.description && (
                    <p className="text-sm text-ink-muted leading-relaxed">{group.description}</p>
                  )}
                  <div className="grid grid-cols-2 gap-x-6 gap-y-1.5 mt-3 text-xs">
                    {[
                      { label: lang === 'sw' ? 'Kiongozi'         : 'Leader',          value: group.leader_name },
                      { label: lang === 'sw' ? 'Mwaka'            : 'Year',             value: group.year },
                      { label: lang === 'sw' ? 'Tarehe ya Kuanza' : 'Start date',       value: fmt(group.start_date) },
                      { label: lang === 'sw' ? 'Tarehe ya Mwisho' : 'End date',         value: fmt(group.end_date) },
                      { label: lang === 'sw' ? 'Wanachama'        : 'Active members',   value: group.active_member_count ?? '—' },
                      { label: lang === 'sw' ? 'Jumla'            : 'Total ever',       value: group.total_member_count ?? '—' },
                    ].map(({ label, value }) => value ? (
                      <div key={label}>
                        <span className="text-ink-faint uppercase tracking-wider font-semibold">{label}</span>
                        <p className="text-ink mt-0.5 font-mono">{value}</p>
                      </div>
                    ) : null)}
                  </div>
                </div>
              </div>
            </div>
            {isManager && !group.is_archived && (
              <div className="flex justify-end">
                <button onClick={handleArchive} className="btn-ghost text-xs text-ink-faint">
                  {lang === 'sw' ? 'Hifadhi kikundi hiki' : 'Archive this group'}
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      {/* ── Edit Group Modal ──────────────────────────────────────────────── */}
      <Modal isOpen={editOpen} onClose={() => setEditOpen(false)} title={lang === 'sw' ? 'Hariri Kikundi' : 'Edit Group'}>
        <form onSubmit={handleEdit} className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="field-label">{lang === 'sw' ? 'Jina (Kiingereza)' : 'Name (English)'}</label>
              <input value={editForm.name || ''} onChange={setF('name')} className="field-input" required />
            </div>
            <div>
              <label className="field-label">{lang === 'sw' ? 'Jina (Kiswahili)' : 'Name (Swahili)'}</label>
              <input value={editForm.name_sw || ''} onChange={setF('name_sw')} className="field-input" required />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="field-label">{lang === 'sw' ? 'Aina' : 'Type'}</label>
              <select value={editForm.type || 'jumuiya'} onChange={setF('type')} className="field-input">
                {GROUP_TYPES.map(type => (
                  <option key={type} value={type}>{GROUP_TYPE_ICONS[type]} {GROUP_TYPE_LABELS[lang === 'sw' ? 'sw' : 'en'][type]}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="field-label">{lang === 'sw' ? 'Mwaka' : 'Year'}</label>
              <input type="number" value={editForm.year || ''} onChange={setF('year')} min="1900" max={CURRENT_YEAR + 5} className="field-input" />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="field-label">{lang === 'sw' ? 'Tarehe ya Kuanza' : 'Start Date'}</label>
              <input type="date" value={editForm.start_date || ''} onChange={setF('start_date')} className="field-input" />
            </div>
            <div>
              <label className="field-label">{lang === 'sw' ? 'Tarehe ya Mwisho' : 'End Date'}</label>
              <input type="date" value={editForm.end_date || ''} onChange={setF('end_date')} className="field-input" />
            </div>
          </div>
          <div>
            <label className="field-label">{lang === 'sw' ? 'Maelezo' : 'Description'}</label>
            <textarea value={editForm.description || ''} onChange={setF('description')} rows={2} className="field-input resize-none" />
          </div>
          <div className="hairline" />
          <div className="flex gap-3 justify-end">
            <button type="button" onClick={() => setEditOpen(false)} className="btn-secondary">{t('cancel')}</button>
            <button type="submit" disabled={saving} className="btn-primary">{saving ? t('loading') : t('save')}</button>
          </div>
        </form>
      </Modal>

      {/* ── Add Member Modal ──────────────────────────────────────────────── */}
      <Modal isOpen={addOpen} onClose={() => setAddOpen(false)} title={lang === 'sw' ? 'Ongeza Msharika' : 'Add Member'}>
        <div className="space-y-4">
          <div>
            <label className="field-label">{lang === 'sw' ? 'Chagua Mtu' : 'Select Person'}</label>
            <select value={addForm.user_id} onChange={setAF('user_id')} className="field-input">
              <option value="">{lang === 'sw' ? '— Chagua —' : '— Select —'}</option>
              {availableUsers.map(u => (
                <option key={u.id} value={u.id}>{u.full_name} ({MEMBER_ROLE_LABELS.en?.[u.role] || u.role})</option>
              ))}
            </select>
            {activeIds && availableUsers.length === 0 && (
              <p className="text-xs text-ink-faint mt-1.5">
                {lang === 'sw' ? 'Watu wote wako kwenye kikundi hiki' : 'All members are already in this group'}
              </p>
            )}
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="field-label">{lang === 'sw' ? 'Nafasi Kikundini' : 'Role in Group'}</label>
              <select value={addForm.role_in_group} onChange={setAF('role_in_group')} className="field-input">
                {ROLE_IN_GROUP_OPTIONS.map(r => (
                  <option key={r.value} value={r.value}>{lang === 'sw' ? r.sw : r.en}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="field-label">{lang === 'sw' ? 'Mwaka' : 'Year'}</label>
              <input type="number" value={addForm.year} onChange={setAF('year')} min="1900" max={CURRENT_YEAR + 5} className="field-input" />
            </div>
          </div>
          <div>
            <label className="field-label">{lang === 'sw' ? 'Tarehe ya Kujiunga' : 'Date Joined'}</label>
            <input type="date" value={addForm.joined_date} onChange={setAF('joined_date')} className="field-input" />
          </div>
          <div className="hairline" />
          <div className="flex gap-3 justify-end">
            <button onClick={() => { setAddOpen(false); setAddForm({ user_id: '', year: CURRENT_YEAR, role_in_group: 'member', joined_date: '' }); }} className="btn-secondary">{t('cancel')}</button>
            <button onClick={handleAddMember} disabled={!addForm.user_id || addingMember} className="btn-primary">
              {addingMember ? t('loading') : (lang === 'sw' ? 'Ongeza' : 'Add')}
            </button>
          </div>
        </div>
      </Modal>

      {/* ── Remove Member Confirm ─────────────────────────────────────────── */}
      <Modal isOpen={!!removeTarget} onClose={() => setRemoveTarget(null)} title={lang === 'sw' ? 'Ondoa Msharika?' : 'Remove Member?'}>
        <p className="text-sm text-ink-muted">
          {lang === 'sw'
            ? `${removeTarget?.name} ataondolewa kwenye kikundi hiki. Historia yake itabaki.`
            : `${removeTarget?.name} will be removed from this group. Their history will be preserved.`}
        </p>
        <div className="hairline mt-5 mb-4" />
        <div className="flex gap-3 justify-end">
          <button onClick={() => setRemoveTarget(null)} className="btn-secondary">{t('cancel')}</button>
          <button onClick={handleRemoveMember} className="btn-danger">{lang === 'sw' ? 'Ondoa' : 'Remove'}</button>
        </div>
      </Modal>

      <Toast toast={toast} />
    </div>
  );
}

// ─── History tab ──────────────────────────────────────────────────────────────
function HistoryTab({ id, lang, isManager, groupApi }) {
  const [history, setHistory] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    groupApi.getMembers(id, { status: '' })
      .then(res => setHistory(res.data.data || []))
      .catch(() => {})
      .finally(() => setLoading(false));
  }, [id, groupApi]);

  if (loading) {
    return (
      <div className="py-12 flex justify-center">
        <span className="w-5 h-5 border-2 border-border border-t-ink-muted rounded-full animate-spin" />
      </div>
    );
  }

  if (!history.length) {
    return (
      <div className="py-12 text-center text-sm text-ink-muted">
        {lang === 'sw' ? 'Hakuna historia' : 'No history yet'}
      </div>
    );
  }

  const byYear = {};
  history.forEach(m => {
    const y = m.year || '—';
    if (!byYear[y]) byYear[y] = [];
    byYear[y].push(m);
  });
  // Newest first; rows with no year go last.
  const years = Object.keys(byYear).sort((a, b) => (a === '—' ? 1 : b === '—' ? -1 : Number(b) - Number(a)));

  return (
    <div className="space-y-6">
      {years.map(year => (
        <div key={year}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 12 }}>
            <span className="gr-eyebrow font-mono">{year}</span>
            <div className="hairline" style={{ flex: 1 }} />
            <span className="gr-meta font-mono">{byYear[year].length} {lang === 'sw' ? 'rekodi' : 'records'}</span>
          </div>
          <div className="gr-list">
            {byYear[year].map(m => (
              <div key={m.membership_id || m.id} className="gr-row" style={{ alignItems: 'center' }}>
                <MemberAvatar member={m} size={36} />
                <div style={{ minWidth: 0 }}>
                  <p className="gr-name" style={{ marginBottom: 2 }}>{m.full_name}</p>
                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                    <span className="gr-meta">
                      {[
                        m.joined_date && `${lang === 'sw' ? 'Alijiunga' : 'Joined'} ${fmtShort(m.joined_date)}`,
                        m.left_date && `${lang === 'sw' ? 'Aliondoka' : 'Left'} ${fmtShort(m.left_date)}`,
                      ].filter(Boolean).join(' · ')}
                    </span>
                    <RolePill role={m.role_in_group} lang={lang} />
                  </div>
                </div>
                <StatusDot status={m.status} lang={lang} />
              </div>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}