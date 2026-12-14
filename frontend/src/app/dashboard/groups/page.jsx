'use client';
import { useState, useEffect, useCallback } from 'react';
import Link from 'next/link';
import { useAuth } from '../../../hooks/useAuth';
import { useTranslation } from '../../../lib/i18n';
import { groupApi } from '../../../lib/api';
import PageHeader from '../../../components/ui/PageHeader';
import Modal from '../../../components/ui/Modal';
import Toast from '../../../components/ui/Toast';

/**
 * ── Visual language: same as the landing page, sidebar and pledges screens ───
 *
 * This page was on a fourth palette: a hand-picked hue per group type (blue,
 * green, amber, violet, red, grey), six avatar colour pairs, and #1B3A6B /
 * #8A8A8E / #EBEBEC literals throughout.
 *
 *   1. TWO COLOURS, SO TYPE IS NOT A HUE. A group's type is carried by its
 *      glyph and its word — "◉ Jumuiya", "♪ Kwaya" — which were already there
 *      and were doing the work. The six tints were a second, redundant channel,
 *      and they pulled the screen off the plum/gold palette.
 *
 *   2. AVATARS ARE ONE FAMILY. Navy ground, gold initials, for everybody. The
 *      old code hashed the name into one of six colour pairs so that people
 *      looked different; they are already different — they have faces and
 *      names.
 *
 *   3. THE GOLD RAIL is the one motif: the top edge of every card, going full
 *      strength on hover. An archived group's edge is the quiet border colour,
 *      so "archived" reads from the edge as well as from the word.
 *
 *   4. NO HEX LITERALS, NO IMPERATIVE STYLE WRITES. Eleven onMouseEnter /
 *      onMouseLeave pairs and two onFocus/onBlur handlers wrote to
 *      e.currentTarget.style. All of it is in MG_CSS now (mg- prefix),
 *      variables only.
 *
 * ⚠ PageHeader is left as it was — shared furniture, assumed to be on the dark
 *   chrome already.
 *
 * ⚠ THIS FILE USED TAILWIND CLASSES THAT DO NOT EXIST. `text-ink-muted` and
 *   `border-border` are not in tailwind.config.js (the config replaces the
 *   default colours and defines no `ink` or `border`); they compiled to
 *   nothing. Replaced with variables.
 */

// ─── Types ────────────────────────────────────────────────────────────────────
const GROUP_TYPES = ['jumuiya', 'huduma', 'kwaya', 'idara', 'kamati', 'vingine'];

const GROUP_TYPE_LABELS = {
  en: { jumuiya: 'Jumuiya', huduma: 'Huduma', kwaya: 'Kwaya', idara: 'Idara', kamati: 'Kamati', vingine: 'Vingine' },
  sw: { jumuiya: 'Jumuiya', huduma: 'Huduma', kwaya: 'Kwaya', idara: 'Idara', kamati: 'Kamati', vingine: 'Vingine' },
};

const GROUP_TYPE_ICONS = {
  jumuiya: '◉', huduma: '✦', kwaya: '♪', idara: '◈', kamati: '◆', vingine: '◇',
};

const CURRENT_YEAR = new Date().getFullYear();

// ─── Helpers ──────────────────────────────────────────────────────────────────
function getInitials(name) {
  if (!name) return '?';
  return name.trim().split(/\s+/).map(w => w[0]).slice(0, 2).join('').toUpperCase();
}

// Variables only. Hover, focus and active live here, not in onMouse* handlers.
const MG_CSS = `
  .mg-page { background: var(--surface-page); min-height: 100%; }

  /* ── Summary strip: one band, hairline dividers ────────────────── */
  .mg-stats {
    display: grid; grid-template-columns: repeat(auto-fit, minmax(130px, 1fr));
    gap: 1px; background: var(--border-default);
    border: 1px solid var(--border-default); border-radius: 12px; overflow: hidden; margin-bottom: 24px;
  }
  .mg-stats > div { background: var(--surface-card); padding: 16px 14px; text-align: center; }
  .mg-stat-label { font-size: 0.625rem; font-weight: 700; letter-spacing: 0.1em; text-transform: uppercase; color: var(--text-tertiary); }
  .mg-stat-value { margin-top: 5px; font-size: 1.5rem; font-weight: 800; letter-spacing: -0.02em; line-height: 1.1; color: var(--navy); }
  .mg-stat-value[data-text='true'] { font-size: 0.9375rem; letter-spacing: 0; }

  /* ── Toolbar ───────────────────────────────────────────────────── */
  .mg-search { position: relative; flex: 0 0 240px; }
  .mg-search svg { position: absolute; left: 11px; top: 50%; transform: translateY(-50%); pointer-events: none; color: var(--text-tertiary); }
  .mg-search input {
    width: 100%; height: 36px; padding: 0 10px 0 32px; font-size: 0.8125rem; color: var(--text-primary);
    background: var(--surface-card); border: 1px solid var(--border-strong); border-radius: 8px;
    transition: border-color var(--dur-fast), box-shadow var(--dur-fast);
  }
  .mg-search input:focus { outline: none; border-color: var(--gold); box-shadow: 0 0 0 3px color-mix(in srgb, var(--gold) 30%, transparent); }

  .mg-pill {
    display: inline-flex; align-items: center; gap: 5px; padding: 5px 13px; border-radius: 99px; cursor: pointer;
    font-size: 0.6875rem; font-weight: 700; letter-spacing: 0.02em;
    color: var(--text-secondary); background: var(--surface-card); border: 1px solid var(--border-strong);
    transition: background var(--dur-fast), color var(--dur-fast), border-color var(--dur-fast);
  }
  .mg-pill:hover { border-color: var(--gold); color: var(--navy); }
  .mg-pill[aria-pressed='true'] { background: var(--navy); color: var(--text-inverse); border-color: var(--navy); }
  .mg-pill[aria-pressed='true'] .mg-pill-glyph { color: var(--gold); }
  .mg-pill small { font-family: var(--font-mono, "JetBrains Mono", monospace); font-size: 0.625rem; opacity: .65; }

  /* ── Card ──────────────────────────────────────────────────────── */
  .mg-link { text-decoration: none; display: block; color: inherit; border-radius: 12px; }
  .mg-card {
    position: relative; overflow: hidden; cursor: pointer;
    background: var(--surface-card); border: 1px solid var(--border-default); border-radius: 12px;
    padding: 20px 20px 18px;
    transition: border-color var(--dur-fast) var(--ease-default), box-shadow var(--dur-fast) var(--ease-default);
  }
  .mg-card::before {
    content: ''; position: absolute; left: 0; right: 0; top: 0; height: 3px; background: var(--gold);
    transition: height var(--dur-fast) var(--ease-default);
  }
  .mg-card[data-archived='true']::before { background: var(--border-strong); }
  .mg-link:hover .mg-card { border-color: var(--gold); box-shadow: var(--shadow-md, 0 6px 12px -2px color-mix(in srgb, var(--navy) 12%, transparent)); }
  .mg-link:hover .mg-card::before { height: 5px; }

  .mg-glyph {
    width: 36px; height: 36px; border-radius: 9px; flex-shrink: 0; font-size: 15px;
    display: flex; align-items: center; justify-content: center;
    color: var(--gold-dark); background: color-mix(in srgb, var(--gold) 14%, transparent);
    border: 1px solid color-mix(in srgb, var(--gold) 35%, transparent);
  }
  .mg-type {
    font-size: 0.625rem; font-weight: 800; letter-spacing: 0.12em; text-transform: uppercase;
    color: var(--text-secondary); border: 1px solid var(--border-strong); border-radius: 99px; padding: 2px 9px;
  }
  .mg-archived {
    position: absolute; top: 3px; right: 0; padding: 3px 11px; border-bottom-left-radius: 8px;
    font-size: 0.5625rem; font-weight: 800; letter-spacing: 0.12em; text-transform: uppercase;
    color: var(--text-tertiary); background: var(--surface-page);
    border-left: 1px solid var(--border-default); border-bottom: 1px solid var(--border-default);
  }
  .mg-act {
    background: none; border: none; cursor: pointer; padding: 4px 8px; border-radius: 6px;
    font-size: 0.6875rem; font-weight: 700; color: var(--text-secondary);
    transition: background var(--dur-fast), color var(--dur-fast);
  }
  .mg-act:hover { background: var(--border-subtle); color: var(--navy); }
  .mg-act[data-kind='delete'] { color: var(--danger); }
  .mg-act[data-kind='delete']:hover { background: var(--danger-bg); color: var(--danger); }

  /* ── Avatars: one family ───────────────────────────────────────── */
  .mg-av {
    width: 26px; height: 26px; border-radius: 50%; flex-shrink: 0; overflow: hidden;
    display: flex; align-items: center; justify-content: center;
    font-size: 9px; font-weight: 800; letter-spacing: 0.02em;
    background: var(--navy); color: var(--gold); border: 2px solid var(--surface-card);
  }
  .mg-av[data-more='true'] { background: var(--border-subtle); color: var(--text-secondary); font-size: 8px; }

  .mg-empty {
    padding: 48px 20px; text-align: center; background: var(--surface-card);
    border: 1px solid var(--border-default); border-radius: 12px;
  }

  .mg-page :is(button, a, input, select, label):focus-visible { outline: 2px solid var(--gold); outline-offset: 2px; }

  @media (prefers-reduced-motion: reduce) {
    .mg-page *, .mg-page *::before, .mg-page *::after { transition-duration: .01ms !important; }
  }
`;

// ─── Mini avatar stack ────────────────────────────────────────────────────────
// Shows up to 4 member initials circles stacked, then "+N more"
function AvatarStack({ members = [], max = 4 }) {
  const shown = members.slice(0, max);
  const extra = members.length - shown.length;

  if (!shown.length) return null;

  return (
    <div style={{ display: 'flex', alignItems: 'center' }}>
      {shown.map((m, i) => {
        const url = m.profile_photo_url || m.avatar;
        return (
          <div
            key={m.id || i}
            className="mg-av"
            style={{ marginLeft: i === 0 ? 0 : -8, zIndex: shown.length - i }}
          >
            {url
              ? <img src={url} alt={m.full_name} style={{ width: '100%', height: '100%', objectFit: 'cover' }} onError={e => { e.target.style.display = 'none'; }} />
              : getInitials(m.full_name)
            }
          </div>
        );
      })}
      {extra > 0 && (
        <div className="mg-av" data-more="true" style={{ marginLeft: -8 }}>
          +{extra}
        </div>
      )}
    </div>
  );
}

// ─── Group Card ───────────────────────────────────────────────────────────────
function GroupCard({ g, lang, isManager, onArchive, onDelete }) {
  const typeLabel = GROUP_TYPE_LABELS[lang]?.[g.type] || g.type;
  const typeIcon  = GROUP_TYPE_ICONS[g.type] || '◇';

  const activeCount = g.active_member_count ?? g.member_count ?? 0;
  const totalCount  = g.total_member_count  ?? activeCount;

  return (
    <Link href={`/dashboard/groups/${g.id}`} className="mg-link">
      <div className="mg-card" data-archived={!!g.is_archived}>
        {g.is_archived && (
          <div className="mg-archived">{lang === 'sw' ? 'Imehifadhiwa' : 'Archived'}</div>
        )}

        {/* Top row: glyph + type + actions */}
        <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', marginBottom: 14 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <div className="mg-glyph" aria-hidden="true">{typeIcon}</div>
            <span className="mg-type">{typeLabel}</span>
          </div>

          {/* Manager actions — preventDefault so clicks don't navigate */}
          {isManager && (
            <div style={{ display: 'flex', gap: 2 }} onClick={e => e.preventDefault()}>
              {!g.is_archived && (
                <button type="button" className="mg-act" onClick={e => { e.preventDefault(); onArchive(g.id); }}>
                  {lang === 'sw' ? 'Hifadhi' : 'Archive'}
                </button>
              )}
              <button type="button" className="mg-act" data-kind="delete" onClick={e => { e.preventDefault(); onDelete(g.id); }}>
                {lang === 'sw' ? 'Futa' : 'Delete'}
              </button>
            </div>
          )}
        </div>

        {/* Name */}
        <h3 className="font-display" style={{ fontSize: '1.0625rem', fontWeight: 800, color: 'var(--navy)', marginBottom: 4, lineHeight: 1.2, letterSpacing: '-0.02em' }}>
          {lang === 'sw' ? (g.name_sw || g.name) : g.name}
        </h3>

        {/* Leader + year meta */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 16, flexWrap: 'wrap', minHeight: 16 }}>
          {g.leader_name && (
            <span style={{ fontSize: 12, color: 'var(--text-secondary)', fontWeight: 600 }}>{g.leader_name}</span>
          )}
          {g.leader_name && g.year && <span style={{ color: 'var(--border-strong)', fontSize: 10 }}>·</span>}
          {g.year && (
            <span className="font-mono" style={{ fontSize: 11, color: 'var(--text-tertiary)', fontVariantNumeric: 'tabular-nums' }}>{g.year}</span>
          )}
          {g.description && (
            <>
              {(g.leader_name || g.year) && <span style={{ color: 'var(--border-strong)', fontSize: 10 }}>·</span>}
              <span style={{ fontSize: 11.5, color: 'var(--text-tertiary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: 160 }}>
                {g.description}
              </span>
            </>
          )}
        </div>

        {/* Bottom row: avatar stack + member count */}
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', paddingTop: 14, borderTop: '1px solid var(--border-subtle)' }}>
          <AvatarStack members={g.recent_members || []} max={4} />

          <div style={{ display: 'flex', alignItems: 'baseline', gap: 5, marginLeft: 'auto' }}>
            <span className="font-mono" style={{ fontSize: '1.375rem', fontWeight: 800, color: 'var(--navy)', lineHeight: 1 }}>
              {activeCount}
            </span>
            <span style={{ fontSize: 11, color: 'var(--text-tertiary)', fontWeight: 600 }}>
              {lang === 'sw' ? 'washarika' : 'members'}
              {totalCount > activeCount && (
                <span className="font-mono" style={{ marginLeft: 4 }}>/ {totalCount} {lang === 'sw' ? 'jumla' : 'total'}</span>
              )}
            </span>
          </div>
        </div>
      </div>
    </Link>
  );
}

// ─── Summary stats ─────────────────────────────────────────────────────────────
function SummaryBar({ groups, lang }) {
  const total   = groups.length;
  const active  = groups.filter(g => !g.is_archived).length;
  const members = groups.reduce((s, g) => s + (g.active_member_count ?? g.member_count ?? 0), 0);

  // Most populated type
  const typeTotals = {};
  groups.forEach(g => {
    typeTotals[g.type] = (typeTotals[g.type] || 0) + (g.active_member_count ?? g.member_count ?? 0);
  });
  const topType = Object.entries(typeTotals).sort((a, b) => b[1] - a[1])[0]?.[0];

  const stats = [
    { value: total,   label: lang === 'sw' ? 'Vikundi vyote' : 'Total groups' },
    { value: active,  label: lang === 'sw' ? 'Vya sasa'      : 'Active' },
    { value: members, label: lang === 'sw' ? 'Washarika'     : 'Total members' },
    {
      value: topType ? GROUP_TYPE_ICONS[topType] + ' ' + (GROUP_TYPE_LABELS[lang]?.[topType] || topType) : '—',
      label: lang === 'sw' ? 'Kubwa zaidi' : 'Largest type',
      text: true,
    },
  ];

  return (
    <div className="mg-stats">
      {stats.map((s) => (
        <div key={s.label}>
          <div className="mg-stat-label">{s.label}</div>
          <div className={`mg-stat-value ${s.text ? 'font-display' : 'font-mono'}`} data-text={!!s.text}>
            {s.value}
          </div>
        </div>
      ))}
    </div>
  );
}

// ─── Main page ────────────────────────────────────────────────────────────────
export default function GroupsPage() {
  const { user, lang, access } = useAuth();
  const { t } = useTranslation(lang);

  const [groups,  setGroups]  = useState([]);
  const [loading, setLoading] = useState(true);
  const [toast,   setToast]   = useState(null);
  const [search,  setSearch]  = useState('');

  const [filterType,     setFilterType]     = useState('');
  const [filterArchived, setFilterArchived] = useState(false);

  const [createOpen, setCreateOpen] = useState(false);
  const [saving,     setSaving]     = useState(false);
  const [form, setForm] = useState({
    name: '', name_sw: '', type: 'jumuiya',
    description: '', year: CURRENT_YEAR,
    start_date: '', end_date: '',
  });

  const [archiveId, setArchiveId] = useState(null);
  const [deleteId,  setDeleteId]  = useState(null);

  // ⚠ Was `['pastor', 'elder'].includes(user?.role)`. 'pastor' stopped being a
  //   role value at migration 003 (see the sidebar header), so this was false
  //   for the Mchungaji, and 'elder' is not a role name there either — nobody
  //   saw New Group, Archive or Delete. The sidebar already gates the Groups
  //   item on access.canManageOthers, so the page asks the same grant.
  //   If Archive / Delete should be narrower than "can manage groups", give
  //   them their own grant rather than going back to role names.
  const isManager = Boolean(access?.canManageOthers);

  const showToast = (msg, type = 'success') => {
    setToast({ msg, type });
    setTimeout(() => setToast(null), 3500);
  };

  const fetchGroups = useCallback(async () => {
    try {
      setLoading(true);
      const params = {};
      if (filterType)     params.type        = filterType;
      if (filterArchived) params.is_archived = 1;
      const res = await groupApi.getAll(params);
      setGroups(res.data.data);
    } catch (_) {
      showToast(lang === 'sw' ? 'Imeshindwa kupakia vikundi' : 'Failed to load groups', 'error');
    } finally {
      setLoading(false);
    }
  }, [filterType, filterArchived, lang]);

  useEffect(() => { fetchGroups(); }, [fetchGroups]);

  const handleCreate = async (e) => {
    e.preventDefault();
    try {
      setSaving(true);
      await groupApi.create({
        ...form,
        year:       form.year       || null,
        start_date: form.start_date || null,
        end_date:   form.end_date   || null,
      });
      showToast(lang === 'sw' ? 'Kikundi kimeundwa' : 'Group created');
      setCreateOpen(false);
      setForm({ name: '', name_sw: '', type: 'jumuiya', description: '', year: CURRENT_YEAR, start_date: '', end_date: '' });
      fetchGroups();
    } catch (err) {
      showToast(err.response?.data?.message || err.message, 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleArchive = async (id) => {
    try {
      await groupApi.archive(id);
      showToast(lang === 'sw' ? 'Kikundi kimehifadhiwa' : 'Group archived');
      setArchiveId(null);
      fetchGroups();
    } catch (err) {
      showToast(err.response?.data?.message || err.message, 'error');
    }
  };

  const handleDelete = async (id) => {
    try {
      await groupApi.delete(id);
      showToast(lang === 'sw' ? 'Kikundi kimefutwa' : 'Group deleted');
      setDeleteId(null);
      fetchGroups();
    } catch (err) {
      showToast(err.response?.data?.message || err.message, 'error');
    }
  };

  const set = (f) => (e) => setForm(v => ({ ...v, [f]: e.target.value }));

  // Type counts for filter pills
  const typeCount = {};
  groups.forEach(g => { typeCount[g.type] = (typeCount[g.type] || 0) + 1; });

  // Client-side search
  const filtered = groups.filter(g =>
    !search ||
    (g.name || '').toLowerCase().includes(search.toLowerCase()) ||
    (g.name_sw || '').toLowerCase().includes(search.toLowerCase()) ||
    (g.leader_name || '').toLowerCase().includes(search.toLowerCase())
  );

  return (
    <div className="mg-page">
      <style>{MG_CSS}</style>

      <PageHeader
        breadcrumb={lang === 'sw' ? 'Watu' : 'People'}
        title={lang === 'sw' ? 'Vikundi' : 'Groups'}
        subtitle={`${groups.length} ${lang === 'sw' ? 'vikundi' : 'groups'}`}
        action={isManager && (
          <button onClick={() => setCreateOpen(true)} className="btn-primary">
            + {lang === 'sw' ? 'Kikundi Kipya' : 'New Group'}
          </button>
        )}
      />

      <div className="px-8 py-8 max-w-content">

        {/* Summary bar */}
        {!loading && groups.length > 0 && (
          <SummaryBar groups={groups} lang={lang} />
        )}

        {/* Search + filter row */}
        <div style={{ display: 'flex', gap: 10, marginBottom: 18, flexWrap: 'wrap', alignItems: 'center' }}>
          <div className="mg-search">
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" aria-hidden="true">
              <circle cx="11" cy="11" r="8"/><path d="M21 21l-4.35-4.35"/>
            </svg>
            <input
              type="text"
              value={search}
              onChange={e => setSearch(e.target.value)}
              placeholder={lang === 'sw' ? 'Tafuta kikundi…' : 'Search groups…'}
              aria-label={lang === 'sw' ? 'Tafuta kikundi' : 'Search groups'}
            />
          </div>

          {/* Type filters */}
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', flex: 1 }}>
            <button type="button" className="mg-pill" aria-pressed={!filterType} onClick={() => setFilterType('')}>
              {lang === 'sw' ? 'Yote' : 'All'}
            </button>
            {GROUP_TYPES.map(type => (
              <button
                key={type}
                type="button"
                className="mg-pill"
                aria-pressed={filterType === type}
                // ⚠ the updater's parameter was `t`, shadowing the translator.
                onClick={() => setFilterType(cur => cur === type ? '' : type)}
              >
                <span className="mg-pill-glyph" aria-hidden="true">{GROUP_TYPE_ICONS[type]}</span>
                {GROUP_TYPE_LABELS[lang]?.[type]}
                {typeCount[type] ? <small>({typeCount[type]})</small> : null}
              </button>
            ))}
          </div>

          {/* Archived toggle */}
          <label style={{ display: 'flex', alignItems: 'center', gap: 7, cursor: 'pointer', userSelect: 'none', marginLeft: 'auto' }}>
            <span style={{ fontSize: 12, color: 'var(--text-secondary)', fontWeight: 600 }}>
              {lang === 'sw' ? 'Zilizohifadhiwa' : 'Show archived'}
            </span>
            <input
              type="checkbox"
              checked={filterArchived}
              onChange={e => setFilterArchived(e.target.checked)}
              style={{ accentColor: 'var(--gold-dark)', width: 14, height: 14 }}
            />
          </label>
        </div>

        {/* Grid */}
        {loading ? (
          <div style={{ padding: '64px 0', display: 'flex', justifyContent: 'center' }} aria-busy="true">
            <span
              className="animate-spin"
              style={{ width: 20, height: 20, border: '2px solid var(--border-strong)', borderTopColor: 'var(--gold)', borderRadius: '50%', display: 'inline-block' }}
            />
          </div>
        ) : filtered.length === 0 ? (
          <div className="mg-empty">
            <div style={{ width: 3, height: 28, background: 'var(--gold)', borderRadius: 2, margin: '0 auto 14px' }} />
            <p style={{ fontSize: 13.5, color: 'var(--text-secondary)' }}>
              {search
                ? (lang === 'sw' ? 'Hakuna matokeo' : 'No results found')
                : (lang === 'sw' ? 'Hakuna vikundi' : 'No groups found')}
            </p>
          </div>
        ) : (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))', gap: 14 }}>
            {filtered.map(g => (
              <GroupCard
                key={g.id}
                g={g}
                lang={lang}
                isManager={isManager}
                onArchive={setArchiveId}
                onDelete={setDeleteId}
              />
            ))}
          </div>
        )}

        {filtered.length > 0 && (
          <p className="font-mono" style={{ fontSize: 11, color: 'var(--text-tertiary)', marginTop: 14, textAlign: 'right' }}>
            {filtered.length} {lang === 'sw' ? 'vikundi vinavyoonyeshwa' : 'groups shown'}
          </p>
        )}
      </div>

      {/* ── Create Modal ──────────────────────────────────────────────────── */}
      <Modal isOpen={createOpen} onClose={() => setCreateOpen(false)} title={lang === 'sw' ? 'Kikundi Kipya' : 'New Group'}>
        <form onSubmit={handleCreate} className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="field-label">{lang === 'sw' ? 'Jina (Kiingereza)' : 'Name (English)'}</label>
              <input value={form.name} onChange={set('name')} className="field-input" required />
            </div>
            <div>
              <label className="field-label">{lang === 'sw' ? 'Jina (Kiswahili)' : 'Name (Swahili)'}</label>
              <input value={form.name_sw} onChange={set('name_sw')} className="field-input" required />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="field-label">{lang === 'sw' ? 'Aina' : 'Type'}</label>
              <select value={form.type} onChange={set('type')} className="field-input">
                {GROUP_TYPES.map(type => (
                  <option key={type} value={type}>{GROUP_TYPE_ICONS[type]} {GROUP_TYPE_LABELS.en[type]}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="field-label">{lang === 'sw' ? 'Mwaka' : 'Year'}</label>
              <input type="number" value={form.year} onChange={set('year')} min="1900" max={CURRENT_YEAR + 5} className="field-input" />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="field-label">{lang === 'sw' ? 'Tarehe ya Kuanza' : 'Start Date'}</label>
              <input type="date" value={form.start_date} onChange={set('start_date')} className="field-input" />
            </div>
            <div>
              <label className="field-label">{lang === 'sw' ? 'Tarehe ya Kumaliza' : 'End Date'}</label>
              <input type="date" value={form.end_date} onChange={set('end_date')} className="field-input" />
            </div>
          </div>
          <div>
            <label className="field-label">{lang === 'sw' ? 'Maelezo' : 'Description'}</label>
            <textarea value={form.description} onChange={set('description')} rows={2} className="field-input resize-none" />
          </div>
          <div className="hairline" />
          <div className="flex gap-3 justify-end">
            <button type="button" onClick={() => setCreateOpen(false)} className="btn-secondary">{t('cancel')}</button>
            <button type="submit" disabled={saving} className="btn-primary">{saving ? t('loading') : t('save')}</button>
          </div>
        </form>
      </Modal>

      {/* ── Archive Confirm ───────────────────────────────────────────────── */}
      <Modal isOpen={!!archiveId} onClose={() => setArchiveId(null)} title={lang === 'sw' ? 'Hifadhi Kikundi?' : 'Archive Group?'}>
        <p style={{ fontSize: '0.875rem', color: 'var(--text-secondary)' }}>
          {lang === 'sw'
            ? 'Kikundi kitahifadhiwa. Washarika na historia vitabaki salama.'
            : 'The group will be archived. Members and history will be preserved.'}
        </p>
        <div className="hairline mt-5 mb-4" />
        <div className="flex gap-3 justify-end">
          <button onClick={() => setArchiveId(null)} className="btn-secondary">{t('cancel')}</button>
          <button onClick={() => handleArchive(archiveId)} className="btn-primary">{lang === 'sw' ? 'Hifadhi' : 'Archive'}</button>
        </div>
      </Modal>

      {/* ── Delete Confirm ────────────────────────────────────────────────── */}
      <Modal isOpen={!!deleteId} onClose={() => setDeleteId(null)} title={lang === 'sw' ? 'Futa Kikundi?' : 'Delete Group?'}>
        <p style={{ fontSize: '0.875rem', color: 'var(--text-secondary)' }}>{t('confirm_delete')}</p>
        <div className="hairline mt-5 mb-4" />
        <div className="flex gap-3 justify-end">
          <button onClick={() => setDeleteId(null)} className="btn-secondary">{t('cancel')}</button>
          <button onClick={() => handleDelete(deleteId)} className="btn-danger">{t('delete')}</button>
        </div>
      </Modal>

      <Toast toast={toast} />
    </div>
  );
}