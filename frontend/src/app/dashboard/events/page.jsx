'use client';
import { useState, useEffect, useCallback } from 'react';
import { useAuth } from '../../../hooks/useAuth';
import { eventApi } from '../../../lib/api';
import PageHeader from '../../../components/ui/PageHeader';
import Modal from '../../../components/ui/Modal';
import Toast from '../../../components/ui/Toast';

const DAYS = { en: ['Sun','Mon','Tue','Wed','Thu','Fri','Sat'], sw: ['Jpl','Jtt','Jnn','Jtn','Alh','Ijm','Jmo'] };
const MONTHS = {
  en: ['January','February','March','April','May','June','July','August','September','October','November','December'],
  sw: ['Januari','Februari','Machi','Aprili','Mei','Juni','Julai','Agosti','Septemba','Oktoba','Novemba','Desemba'],
};

function formatTime(t) {
  if (!t) return '';
  const [h, m] = t.split(':');
  const hour = parseInt(h);
  return `${hour % 12 || 12}:${m} ${hour < 12 ? 'AM' : 'PM'}`;
}

const dayOf = (e) => e.event_date?.split('T')[0] || e.event_date;
const sortKey = (e) => `${dayOf(e)} ${e.start_time || ''}`;

function isUpcoming(dateStr) {
  const today = new Date(); today.setHours(0,0,0,0);
  return new Date(dateStr + 'T00:00:00') >= today;
}

// ── Visual language ───────────────────────────────────────────────
// Chrome is dark, content is not: the next event is the one dark band, with a
// gold rail. Date blocks are nearly square, figures are mono, titles are serif.
const PAGE_CSS = `
  .ev-hero { background: var(--navy-dark); color: var(--text-inverse); border-left: 4px solid var(--gold); border-radius: 4px; padding: 1.75rem 1.5rem; margin-bottom: 2rem; }
  .ev-eyebrow { font-size: 0.625rem; font-weight: 700; letter-spacing: 0.18em; text-transform: uppercase; color: var(--gold); }
  .ev-rule { width: 48px; height: 3px; border-radius: 2px; background: var(--gold); margin: 0.875rem 0; }
  .ev-hero .ev-title { color: var(--text-inverse); font-size: clamp(1.375rem, 2.8vw, 2rem); font-weight: 700; line-height: 1.15; letter-spacing: -0.02em; }
  .ev-hero-btn { padding: 0.3125rem 0.875rem; border-radius: 9999px; font-size: 0.6875rem; font-weight: 600; cursor: pointer; background: rgba(255,255,255,.07); border: 1px solid rgba(255,255,255,.18); color: rgba(255,255,255,.8); transition: background 150ms ease; }
  .ev-hero-btn:hover { background: rgba(255,255,255,.14); }
  .ev-hero-btn:focus-visible, .ev-tab:focus-visible { outline: 2px solid var(--gold); outline-offset: 2px; }
  .ev-date { flex-shrink: 0; width: 52px; padding: 0.5rem 0; border-radius: 4px; text-align: center; background: var(--surface-card); border-top: 3px solid var(--gold); }
  .ev-date.is-past { border-top-color: var(--border-default); }
  .ev-tab { padding: 10px 20px; font-size: 13px; font-weight: 600; background: none; border: none; border-bottom: 2px solid transparent; margin-bottom: -0.5px; cursor: pointer; transition: color 150ms ease, border-color 150ms ease; }
  .ev-tab.active { border-bottom-color: var(--gold); color: var(--navy); }
`;

// ── Hero card — shown for the first upcoming event only ───────────
function HeroEventCard({ event, lang, canManage, onEdit, onDelete }) {
  const dateStr = dayOf(event);
  const d       = new Date(dateStr + 'T00:00:00');
  const title   = lang === 'sw' ? event.title_sw : event.title_en;
  const desc    = lang === 'sw' ? event.description_sw : event.description_en;

  return (
    <section className="ev-hero">
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap', marginBottom: 18 }}>
        <p className="ev-eyebrow font-mono">{lang === 'sw' ? 'Kinachokuja' : 'Next up'}</p>
        {canManage && (
          <div style={{ display: 'flex', gap: 6 }}>
            <button type="button" className="ev-hero-btn" onClick={() => onEdit(event)}>
              {lang === 'sw' ? 'Hariri' : 'Edit'}
            </button>
            <button type="button" className="ev-hero-btn" onClick={() => onDelete(event.id)}>
              {lang === 'sw' ? 'Futa' : 'Delete'}
            </button>
          </div>
        )}
      </div>

      {/* Giant day number + month/year */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 14 }}>
        <span className="font-mono" style={{ fontSize: 56, fontWeight: 700, lineHeight: 1 }}>
          {String(d.getDate()).padStart(2, '0')}
        </span>
        <div className="font-mono" style={{ display: 'flex', flexDirection: 'column', gap: 2, textTransform: 'uppercase', letterSpacing: '0.1em' }}>
          <span style={{ fontSize: 13, fontWeight: 700, color: 'var(--gold)' }}>{MONTHS[lang][d.getMonth()]}</span>
          <span style={{ fontSize: 11, color: 'rgba(255,255,255,0.45)' }}>{DAYS[lang][d.getDay()]} · {d.getFullYear()}</span>
        </div>
      </div>

      <h2 className="ev-title font-display">{title}</h2>
      <div className="ev-rule" />

      {desc && (
        <p style={{
          color: 'rgba(255,255,255,0.62)', fontSize: 13.5,
          lineHeight: 1.7, marginBottom: 16,
          display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical',
          overflow: 'hidden', maxWidth: 520,
        }}>
          {desc}
        </p>
      )}

      {/* Meta row */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 16, flexWrap: 'wrap', fontSize: 12, color: 'rgba(255,255,255,0.72)' }}>
        {event.start_time && (
          <span className="font-mono">
            {formatTime(event.start_time)}{event.end_time ? ` – ${formatTime(event.end_time)}` : ''}
          </span>
        )}
        {event.location && <span>{event.location}</span>}
        {event.created_by_name && (
          <span style={{ color: 'rgba(255,255,255,0.4)' }}>
            {lang === 'sw' ? 'Iliundwa na' : 'Created by'} {event.created_by_name}
          </span>
        )}
      </div>
    </section>
  );
}

// ── Month section label ───────────────────────────────────────────
function MonthLabel({ label }) {
  return <p className="ev-eyebrow font-mono" style={{ marginBottom: 8 }}>{label}</p>;
}

// ── Regular event row ─────────────────────────────────────────────
function EventRow({ event, lang, canManage, onEdit, onDelete, isPast, animIndex }) {
  const dateStr = event.event_date?.split('T')[0] || event.event_date;
  const d       = new Date(dateStr + 'T00:00:00');
  const title   = lang === 'sw' ? event.title_sw : event.title_en;
  const desc    = lang === 'sw' ? event.description_sw : event.description_en;

  return (
    <div className={`animate-slide-up stagger-${Math.min(animIndex + 1, 6)}`}>
      <div className="py-4 flex items-start gap-0">

        {/* Date block */}
        <div className={`ev-date${isPast ? ' is-past' : ''}`} style={{ marginRight: 16 }}>
          <div className={`font-mono ${isPast ? 'text-ink-faint' : 'text-ink'}`} style={{ fontSize: 20, fontWeight: 700, lineHeight: 1 }}>
            {String(d.getDate()).padStart(2, '0')}
          </div>
          <div className="text-ink-faint font-mono" style={{ fontSize: 9, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.1em', marginTop: 3 }}>
            {MONTHS[lang][d.getMonth()]?.slice(0, 3)}
          </div>
        </div>

        {/* Content */}
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <p
              className={`font-display ${isPast ? 'text-ink-muted' : 'text-ink'}`}
              style={{ fontSize: 15, fontWeight: isPast ? 400 : 700, lineHeight: 1.35, marginBottom: 4 }}
            >
              {title}
            </p>
            {isPast && (
              <span
                className="bg-surface text-ink-faint"
                style={{
                  fontSize: 9, fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.08em',
                  borderRadius: 4, padding: '2px 8px', flexShrink: 0,
                }}
              >
                {lang === 'sw' ? 'Imepita' : 'Past'}
              </span>
            )}
          </div>

          <div className="flex items-center gap-2 flex-wrap" style={{ marginBottom: desc ? 5 : 0 }}>
            {event.start_time && (
              <span className="text-ink-muted font-mono" style={{ fontSize: 11 }}>
                {formatTime(event.start_time)}{event.end_time ? ` – ${formatTime(event.end_time)}` : ''}
              </span>
            )}
            {event.location && (
              <>
                <span className="text-ink-faint" style={{ fontSize: 10 }}>·</span>
                <span className="text-ink-muted" style={{ fontSize: 11 }}>{event.location}</span>
              </>
            )}
          </div>

          {desc && (
            <p className="text-ink-faint" style={{ fontSize: 12, lineHeight: 1.55, marginBottom: 4, display: '-webkit-box', WebkitLineClamp: 1, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>
              {desc}
            </p>
          )}

          {event.created_by_name && (
            <p className="text-ink-faint" style={{ fontSize: 10, marginTop: 3 }}>
              {lang === 'sw' ? 'Iliundwa na' : 'Created by'} {event.created_by_name}
            </p>
          )}
        </div>

        {/* Actions */}
        {canManage && (
          <div style={{ flexShrink: 0, display: 'flex', gap: 4, paddingLeft: 8, alignItems: 'center' }}>
            {!isPast && (
              <button onClick={() => onEdit(event)} className="btn-ghost text-xs">
                {lang === 'sw' ? 'Hariri' : 'Edit'}
              </button>
            )}
            <button onClick={() => onDelete(event.id)} className="btn-ghost text-xs text-danger">
              {lang === 'sw' ? 'Futa' : 'Delete'}
            </button>
          </div>
        )}
      </div>
      <div className="hairline" />
    </div>
  );
}

// ── Group events by month ─────────────────────────────────────────
function groupByMonth(events, lang) {
  const groups = [];
  events.forEach(e => {
    const dateStr = e.event_date?.split('T')[0] || e.event_date;
    const d       = new Date(dateStr + 'T00:00:00');
    const key     = `${d.getFullYear()}-${d.getMonth()}`;
    const label   = `${MONTHS[lang][d.getMonth()]} ${d.getFullYear()}`;
    const last    = groups[groups.length - 1];
    if (last && last.key === key) {
      last.events.push(e);
    } else {
      groups.push({ key, label, events: [e] });
    }
  });
  return groups;
}

const EMPTY_FORM = { title_en:'', title_sw:'', description_en:'', description_sw:'', event_date:'', start_time:'', end_time:'', location:'' };

const TABS = [
  { id: 'upcoming', en: 'Upcoming', sw: 'Yanayokuja' },
  { id: 'past',     en: 'Past',     sw: 'Yaliyopita' },
];

export default function EventsPage() {
  const { user, lang } = useAuth();
  const [events, setEvents]       = useState([]);
  const [loadError, setLoadError] = useState('');
  const [loading, setLoading]     = useState(true);
  const [modalOpen, setModalOpen] = useState(false);
  const [editEvent, setEditEvent] = useState(null);
  const [saving, setSaving]       = useState(false);
  const [toast, setToast]         = useState(null);
  const [deleteId, setDeleteId]   = useState(null);
  const [form, setForm]           = useState(EMPTY_FORM);
  const [tab, setTab]             = useState('upcoming');

  const showToast = (msg, type = 'success') => { setToast({ msg, type }); setTimeout(() => setToast(null), 3000); };

  const fetchEvents = useCallback(async () => {
    try { setLoading(true); setLoadError(''); const res = await eventApi.getAll(); setEvents(res.data.data); }
    catch (err) { setLoadError(err.message || 'Error'); }
    finally { setLoading(false); }
  }, []);

  useEffect(() => { fetchEvents(); }, [fetchEvents]);

  const canManage = ['pastor', 'elder'].includes(user?.role);

  const openCreate = () => { setForm(EMPTY_FORM); setEditEvent(null); setModalOpen(true); };
  const openEdit   = (e) => {
    setForm({
      title_en: e.title_en, title_sw: e.title_sw,
      description_en: e.description_en || '', description_sw: e.description_sw || '',
      event_date: e.event_date?.split('T')[0] || '',
      start_time: e.start_time?.slice(0, 5) || '',
      end_time:   e.end_time?.slice(0, 5) || '',
      location:   e.location || '',
    });
    setEditEvent(e);
    setModalOpen(true);
  };

  const handleSubmit = async (ev) => {
    ev.preventDefault();
    try {
      setSaving(true);
      if (editEvent) {
        await eventApi.update(editEvent.id, form);
        showToast(lang === 'sw' ? 'Tukio limesasishwa' : 'Event updated');
      } else {
        await eventApi.create(form);
        showToast(lang === 'sw' ? 'Tukio limeongezwa' : 'Event created');
      }
      setModalOpen(false);
      fetchEvents();
    } catch (err) { showToast(err.message, 'error'); }
    finally { setSaving(false); }
  };

  const handleDelete = async (id) => {
    try {
      await eventApi.delete(id);
      showToast(lang === 'sw' ? 'Tukio limefutwa' : 'Event deleted');
      setDeleteId(null);
      fetchEvents();
    } catch (err) { showToast(err.message, 'error'); }
  };

  const set = (f) => (e) => setForm(v => ({ ...v, [f]: e.target.value }));

  // Soonest first for upcoming, most recent first for past, whatever order
  // the API sends.
  const upcoming = events.filter(e => isUpcoming(dayOf(e))).sort((a, b) => sortKey(a).localeCompare(sortKey(b)));
  const past     = events.filter(e => !isUpcoming(dayOf(e))).sort((a, b) => sortKey(b).localeCompare(sortKey(a)));

  // Hero = first upcoming event; rest go into timeline rows
  const heroEvent      = tab === 'upcoming' ? upcoming[0] : null;
  const timelineEvents = tab === 'upcoming' ? upcoming.slice(1) : past;
  const monthGroups    = groupByMonth(timelineEvents, lang);

  // Running index for stagger animations across all rows
  let animCounter = 0;

  return (
    <div>
      <style>{PAGE_CSS}</style>
      <PageHeader
        breadcrumb={lang === 'sw' ? 'Kanisa' : 'Church'}
        title={lang === 'sw' ? 'Ratiba ya Matukio' : 'Event Schedule'}
        subtitle={loading || (loadError && events.length === 0) ? '' : lang === 'sw'
          ? `Matukio ${upcoming.length} yanayokuja`
          : `${upcoming.length} upcoming event${upcoming.length !== 1 ? 's' : ''}`}
        action={canManage && (
          <button onClick={openCreate} className="btn-primary">
            + {lang === 'sw' ? 'Tukio Jipya' : 'New Event'}
          </button>
        )}
      />

      <div className="px-8 py-8 max-w-content">

        {/* ── Underline tab bar ── */}
        <div
          className="flex border-hairline"
          style={{ borderBottomWidth: '0.5px', borderBottomStyle: 'solid', marginBottom: 24 }}
        >
          {TABS.map(t => {
            const active = tab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id)}
                aria-pressed={active}
                className={`ev-tab ${active ? 'active' : 'text-ink-muted hover:text-ink'}`}
              >
                {lang === 'sw' ? t.sw : t.en}
              </button>
            );
          })}
        </div>

        {/* ── Content ── */}
        {loading ? (
          <div className="py-16 flex justify-center">
            <span className="w-5 h-5 border-2 border-border border-t-ink-muted rounded-full animate-spin" />
          </div>
        ) : loadError && events.length === 0 ? (
          <div className="py-16 text-center text-sm" role="alert">
            <p className="text-danger">{lang === 'sw' ? 'Imeshindikana kupakia ratiba.' : 'Could not load the schedule.'}</p>
            <button type="button" onClick={fetchEvents} className="btn-secondary" style={{ marginTop: 12 }}>
              {lang === 'sw' ? 'Jaribu tena' : 'Retry'}
            </button>
          </div>
        ) : (tab === 'upcoming' ? upcoming : past).length === 0 ? (
          <div className="py-16 text-center text-ink-muted text-sm">
            {lang === 'sw' ? 'Hakuna matukio hapa' : 'No events here'}
          </div>
        ) : (
          <>
            {/* Hero card — first upcoming event only */}
            {heroEvent && (
              <HeroEventCard
                event={heroEvent}
                lang={lang}
                canManage={canManage}
                onEdit={openEdit}
                onDelete={setDeleteId}
              />
            )}

            {/* Month-grouped timeline rows */}
            {monthGroups.map(group => (
              <div key={group.key} style={{ marginBottom: 24 }}>
                <MonthLabel label={group.label} />
                {group.events.map(e => {
                  const idx = animCounter++;
                  return (
                    <EventRow
                      key={e.id}
                      event={e}
                      lang={lang}
                      canManage={canManage}
                      onEdit={openEdit}
                      onDelete={setDeleteId}
                      isPast={tab === 'past'}
                      animIndex={idx}
                    />
                  );
                })}
              </div>
            ))}
          </>
        )}
      </div>

      {/* ── Create / Edit Modal ── */}
      <Modal
        isOpen={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editEvent
          ? (lang === 'sw' ? 'Hariri Tukio' : 'Edit Event')
          : (lang === 'sw' ? 'Tukio Jipya' : 'New Event')}
      >
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="field-label">{lang === 'sw' ? 'Kichwa (Kiingereza)' : 'Title (English)'}</label>
              <input value={form.title_en} onChange={set('title_en')} className="field-input" required />
            </div>
            <div>
              <label className="field-label">{lang === 'sw' ? 'Kichwa (Kiswahili)' : 'Title (Swahili)'}</label>
              <input value={form.title_sw} onChange={set('title_sw')} className="field-input" required />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="field-label">{lang === 'sw' ? 'Tarehe' : 'Date'}</label>
              <input type="date" value={form.event_date} onChange={set('event_date')} className="field-input" required />
            </div>
            <div>
              <label className="field-label">{lang === 'sw' ? 'Mahali' : 'Location'}</label>
              <input value={form.location} onChange={set('location')} placeholder={lang === 'sw' ? 'e.g. Kanisa Kuu' : 'e.g. Main Sanctuary'} className="field-input" />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="field-label">{lang === 'sw' ? 'Saa ya Kuanza' : 'Start Time'}</label>
              <input type="time" value={form.start_time} onChange={set('start_time')} className="field-input" required />
            </div>
            <div>
              <label className="field-label">{lang === 'sw' ? 'Saa ya Kumaliza' : 'End Time'}</label>
              <input type="time" value={form.end_time} onChange={set('end_time')} className="field-input" />
            </div>
          </div>

          <div>
            <label className="field-label">{lang === 'sw' ? 'Maelezo (Kiingereza)' : 'Description (English)'}</label>
            <textarea value={form.description_en} onChange={set('description_en')} rows={2} className="field-input resize-none" />
          </div>
          <div>
            <label className="field-label">{lang === 'sw' ? 'Maelezo (Kiswahili)' : 'Description (Swahili)'}</label>
            <textarea value={form.description_sw} onChange={set('description_sw')} rows={2} className="field-input resize-none" />
          </div>

          <div className="hairline" />
          <div className="flex gap-3 justify-end">
            <button type="button" onClick={() => setModalOpen(false)} className="btn-secondary">
              {lang === 'sw' ? 'Ghairi' : 'Cancel'}
            </button>
            <button type="submit" disabled={saving} className="btn-primary">
              {saving
                ? <span className="flex items-center gap-2">
                    <span className="w-3.5 h-3.5 border-2 border-white/40 border-t-white rounded-full animate-spin" />
                    {lang === 'sw' ? 'Inahifadhi...' : 'Saving...'}
                  </span>
                : (lang === 'sw' ? 'Hifadhi' : 'Save')}
            </button>
          </div>
        </form>
      </Modal>

      {/* ── Delete confirm ── */}
      <Modal isOpen={!!deleteId} onClose={() => setDeleteId(null)} title={lang === 'sw' ? 'Futa Tukio?' : 'Delete Event?'}>
        <p className="text-sm text-ink-muted">
          {lang === 'sw' ? 'Una uhakika unataka kufuta tukio hili?' : 'Are you sure you want to delete this event?'}
        </p>
        <div className="hairline mt-5 mb-4" />
        <div className="flex gap-3 justify-end">
          <button onClick={() => setDeleteId(null)} className="btn-secondary">{lang === 'sw' ? 'Ghairi' : 'Cancel'}</button>
          <button onClick={() => handleDelete(deleteId)} className="btn-danger">{lang === 'sw' ? 'Futa' : 'Delete'}</button>
        </div>
      </Modal>

      <Toast toast={toast} />
    </div>
  );
}