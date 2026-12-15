'use client';
import { useState, useEffect, useCallback } from 'react';
import { useAuth } from '../../../hooks/useAuth';
import { useTranslation } from '../../../lib/i18n';
import { userApi, dependantApi, ministryApi } from '../../../lib/api';
import PageHeader from '../../../components/ui/PageHeader';
import Modal from '../../../components/ui/Modal';
import Toast from '../../../components/ui/Toast';
import { JUMUIYA_LIST } from '../../../lib/constants';
import RoleBadge from '../../../components/ui/RoleBadge';
import AdminAddMemberModal from '../../../components/members/AdminMemberModal';
import MemberPledges from '../../../components/members/MemberPledges';
import { ROLE_LABELS, DEPARTMENT_LABELS } from '../../../lib/permissions';

// ─── Constants ────────────────────────────────────────────────────────────────
const PROFILE_TABS = [
  { id: 'overview',     label: 'Overview',     icon: '◉' },
  { id: 'personal',     label: 'Personal',     icon: '👤' },
  { id: 'marital',      label: 'Marital',      icon: '💍' },
  { id: 'professional', label: 'Professional', icon: '💼' },
  { id: 'pledges', label: 'Pledges', icon: '🤝' },
  { id: 'residence',    label: 'Residence',    icon: '🏠' },
  { id: 'dependants',   label: 'Dependants',   icon: '👨‍👩‍👧' },
];

const GENDER_OPTIONS        = ['Male', 'Female'];
const MEMBER_STATUS_OPTIONS = [
  { value: 'hai',       label: 'Hai (Active)' },
  { value: 'amehamia',  label: 'Amehamia (Transferred)' },
  { value: 'amefariki', label: 'Amefariki (Deceased)' },
];
const MARITAL_OPTIONS = [
  { value: 'Ameoa',       label: 'Ameoa (Married ♂)' },
  { value: 'Hajaoa',      label: 'Hajaoa (Single ♂)' },
  { value: 'Ameolewa',    label: 'Ameolewa (Married ♀)' },
  { value: 'Hajaolewa',   label: 'Hajaolewa (Single ♀)' },
  { value: 'Mjane',       label: 'Mjane (Widower ♂)' },
  { value: 'Mgane',       label: 'Mgane (Widow ♀)' },
  { value: 'Talikiwa',    label: 'Talikiwa (Divorced)' },
  { value: 'Tengana',     label: 'Tengana (Separated)' },
];
const MARRIAGE_TYPE_OPTIONS = [
  { value: 'Kikristo',      label: 'Kikristo (Christian)' },
  { value: 'Siya Kikristo', label: 'Siya Kikristo (Non-Christian)' },
];
/* ─── Roles and departments ───────────────────────────────────────────────────
 *
 * ⚠ WHAT WAS HERE, AND WHY IT BROKE
 *
 *     const ROLE_OPTIONS = ['member', 'group_leader', 'elder', 'pastor'];
 *
 * Three faults. 'pastor' no longer exists — it was renamed to 'super_admin' —
 * and ALLOWED.role in userController rejects it, so choosing it returned 400
 * and the whole save failed. Of the eleven real roles, seven were missing
 * entirely, so there was no way to appoint a Mweka Hazina, an Mhasibu, an
 * Auditor, a Muinjilisti, an Mtheolojia, a Parish Worker or any Admin. And
 * `admin` is meaningless without a department: the server refuses
 * role='admin' with no department, which this list could not express.
 *
 * Derived from ROLE_LABELS now, so adding a role to the matrix adds it here.
 * ──────────────────────────────────────────────────────────────────────────── */
const ROLE_OPTIONS = Object.keys(ROLE_LABELS);
const DEPARTMENT_OPTIONS = Object.keys(DEPARTMENT_LABELS);

const roleOptionList = (lang) =>
  ROLE_OPTIONS.map(r => ({
    value: r,
    label: ROLE_LABELS[r]?.[lang === 'sw' ? 'sw' : 'en'] ?? ROLE_LABELS[r]?.en ?? r,
  }));

const departmentOptionList = (lang) =>
  DEPARTMENT_OPTIONS.map(d => ({
    value: d,
    label: DEPARTMENT_LABELS[d]?.[lang === 'sw' ? 'sw' : 'en'] ?? DEPARTMENT_LABELS[d]?.en ?? d,
  }));

/* ─── Which fields this caller may SEE ────────────────────────────────────────
 *
 * The server sends only the columns the caller's field tier permits — see
 * memberColumns() in config/permissions.js. basic gets ahadi number, name,
 * phone, jumuiya and area; leader adds gender, occupation, workplace and
 * block; full gets everything.
 *
 * So A KEY THAT IS ABSENT WAS NOT PERMITTED, and the presence of the key is
 * itself the permission. Deriving visibility this way means the client holds
 * no second copy of the tier lists to drift out of step with the server.
 *
 * This matters more than it looks. Before, every tab rendered every input
 * regardless of tier, so a Katibu — who may see four fields — opened a member
 * and saw blank boxes for occupation, marriage date and spouse name. Blank
 * reads as "nothing recorded", which is wrong; and clicking into one turned
 * undefined into '', which the save then wrote over real data the Katibu was
 * never allowed to read in the first place.
 * ──────────────────────────────────────────────────────────────────────────── */
const seenFields = (member) => new Set(Object.keys(member || {}));

/* Fields updateUser() in userController.js actually accepts. Anything outside
 * this list is read-only here however visible it is, because sending it would
 * be silently dropped and the toast would still say "Profile saved". */
const WRITABLE = new Set([
  'full_name', 'phone', 'email',
  'gender', 'date_of_birth', 'place_of_birth',
  'marital_status', 'marriage_type', 'marriage_date', 'marriage_place',
  'spouse_name', 'spouse_phone', 'cohabiting_partner_name',
  'occupation', 'workplace', 'education', 'profession', 'willing_to_volunteer',
  'jumuiya', 'block_no', 'area_name',
  'neighbour_member_name', 'neighbour_member_phone',
  'elder_name', 'elder_phone', 'previous_church',
  'profile_photo_url', 'cv_url',
  'is_baptized', 'baptism_date', 'is_confirmed', 'confirmation_date',
  'takes_communion', 'member_since',
]);

/* Administrative fields, each with its own server-side gate. */
const ADMIN_WRITABLE  = new Set(['is_active', 'member_status', 'group_id']);
const ELEVATED_WRITABLE = new Set(['role', 'department']);

/* Which fields each tab needs, so a tab with nothing to show is hidden
 * rather than rendering as an empty form. */
const TAB_FIELDS = {
  overview:     ['full_name', 'phone', 'email', 'member_status', 'gender'],
  personal:     ['date_of_birth', 'place_of_birth'],
  marital:      ['marital_status', 'marriage_type', 'marriage_date', 'marriage_place',
                 'spouse_name', 'spouse_phone', 'cohabiting_partner_name'],
  professional: ['occupation', 'workplace', 'education', 'profession',
                 'willing_to_volunteer', 'cv_url'],
  residence:    ['jumuiya', 'block_no', 'area_name', 'slp',
                 'neighbour_member_name', 'neighbour_member_phone',
                 'elder_name', 'elder_phone', 'previous_church'],
};

function statusColor(status) {
  if (status === 'amefariki') return 'danger';
  if (status === 'amehamia')  return 'warning';
  return 'success';
}

function statusLabel(status) {
  const found = MEMBER_STATUS_OPTIONS.find(o => o.value === status);
  return found ? found.label : (status || 'Hai');
}

/* ─── Visual language (BSS-KKKT-2026-062) ─────────────────────────────────────
 * Carried across from the landing page, the dashboard (060) and the sidebar
 * (061). The register is a WORKING SURFACE — people read names and figures off
 * it — so it stays light. The dark is spent on the chrome, which here means the
 * page header and the stat band directly under it, continuing the dark the
 * header already is. Same division as the dashboard: dark chrome, light table.
 *
 *   1. PHOTOGRAPHS RUN AT FULL STRENGTH, AND SURVIVE FAILING. A member's photo
 *      was a 36px circle that VANISHED when the URL broke — see MemberAvatar.
 *   2. BANDS GO EDGE TO EDGE. The whole register sat in a 960px column inside
 *      a 32px gutter, so a parish of several hundred read down a narrow strip
 *      with the rest of the screen empty.
 *   3. ONE GROUND PER BAND. The stat cards were four separate framed tiles
 *      with gaps; they are one band now.
 *   4. NOTHING IS HIDDEN BY WRITING TO .style. Three onError handlers set
 *      display:none on an <img>. Failure state belongs in React state.
 * ──────────────────────────────────────────────────────────────────────────── */

// ─── Member avatar ────────────────────────────────────────────────────────────
/**
 * A member's photograph, with their initials behind it.
 *
 * ⚠ WHAT THIS REPLACES, in three places:
 *
 *     onError={(e) => { e.currentTarget.style.display = 'none'; }}
 *
 *   A photo URL that 404s left NOTHING — not initials, not a placeholder, a
 *   hole where the avatar was and a row that reflowed around it. The initials
 *   branch sitting beside each of those images only ran when profile_photo_url
 *   was ABSENT, never when it was present and broken, which is the commoner
 *   case: a member who uploaded a photo that has since been moved or deleted.
 *
 *   It is also a DOM write from an event handler, which is the same fault the
 *   sidebar's hover handlers had — it leaves an inline style no stylesheet can
 *   take back, and on a re-render React does not know to undo it.
 */
function MemberAvatar({ src, name, size = 44, onClick, title, style }) {
  const [failed, setFailed] = useState(false);

  // A row re-used for a different member must not inherit the previous one's
  // failure — the list re-renders in place when a filter changes.
  useEffect(() => { setFailed(false); }, [src]);

  const initials = (name || '?')
    .split(' ').map(n => n[0]).filter(Boolean).slice(0, 2).join('').toUpperCase() || '?';

  const common = {
    width: size, height: size, borderRadius: '50%', flexShrink: 0,
    cursor: onClick ? 'zoom-in' : undefined,
    ...style,
  };

  if (src && !failed) {
    return (
      <img
        src={src}
        alt={name}
        title={title}
        onClick={onClick}
        onError={() => setFailed(true)}
        style={{ ...common, objectFit: 'cover', display: 'block' }}
      />
    );
  }

  return (
    <div
      className="avatar avatar-gold"
      aria-label={name}
      style={{
        ...common,
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        fontSize: Math.round(size * 0.34), fontWeight: 700,
      }}
    >
      {initials}
    </div>
  );
}

// ─── Photo Lightbox ───────────────────────────────────────────────────────────
function PhotoLightbox({ member, onClose, lang }) {
  const [broken, setBroken] = useState(false);
  useEffect(() => {
    const h = (e) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', h);
    return () => document.removeEventListener('keydown', h);
  }, [onClose]);

  return (
    <div onClick={onClose} className="modal-overlay" style={{ flexDirection: 'column' }}>
      <button onClick={onClose} className="btn btn-ghost-inverse btn-icon" style={{ position: 'absolute', top: 20, right: 24 }}>
        ✕
      </button>
      {/* ⚠ onError used to set display:none, leaving the lightbox empty apart
          from the name — a modal that opens onto nothing reads as a broken
          app, not as a missing photo. It now says what happened. */}
      {broken ? (
        <div
          onClick={(e) => e.stopPropagation()}
          className="empty-state"
          style={{ background: 'rgba(255,255,255,0.06)', borderRadius: 16, padding: '48px 40px' }}
        >
          <p className="empty-state-body" style={{ color: 'rgba(255,255,255,0.65)' }}>
            {lang === 'sw'
              ? 'Picha hii haipatikani tena.'
              : 'This photo is no longer available.'}
          </p>
        </div>
      ) : (
        <img
          src={member.profile_photo_url}
          alt={member.full_name}
          onClick={(e) => e.stopPropagation()}
          style={{
            maxWidth: 'min(520px, 90vw)', maxHeight: '72vh',
            borderRadius: 16, objectFit: 'contain',
            border: '2px solid rgba(255,255,255,0.12)',
          }}
          onError={() => setBroken(true)}
        />
      )}
      <div className="text-center" style={{ marginTop: 18 }}>
        <p className="text-sm font-semibold text-white" style={{ margin: 0 }}>{member.full_name}</p>
        <p className="text-xs" style={{ margin: '4px 0 0', color: 'rgba(255,255,255,0.5)' }}>{member.email}</p>
      </div>
    </div>
  );
}

// ─── Field helpers ────────────────────────────────────────────────────────────
function FieldInput({ label, value, onChange, type = 'text', placeholder, required, listId, hint, inputMode }) {
  return (
    <div className="form-group">
      <label className="form-label">
        {label}{required && <span style={{ color: 'var(--danger)' }}> *</span>}
      </label>
      <input
        type={type}
        value={value || ''}
        onChange={onChange}
        placeholder={placeholder}
        required={required}
        list={listId}
        inputMode={inputMode}
        className="input"
      />
      {hint && <p className="form-hint">{hint}</p>}
    </div>
  );
}

function FieldSelect({ label, value, onChange, options, placeholder }) {
  return (
    <div className="form-group">
      <label className="form-label">{label}</label>
      <select value={value || ''} onChange={onChange} className="select">
        {placeholder && <option value="">{placeholder}</option>}
        {options.map((o) =>
          typeof o === 'string'
            ? <option key={o} value={o}>{o}</option>
            : <option key={o.value} value={o.value}>{o.label}</option>
        )}
      </select>
    </div>
  );
}

function FieldCheckbox({ label, checked, onChange }) {
  return (
    <label className="field-row" style={{ cursor: 'pointer' }}>
      <input type="checkbox" checked={!!checked} onChange={onChange} className="checkbox" />
      <span className="text-sm" style={{ color: 'var(--text-primary)' }}>{label}</span>
    </label>
  );
}

function Grid2({ children }) {
  return (
    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '14px 16px' }}>
      {children}
    </div>
  );
}

function SectionDivider({ title }) {
  return <div className="divider-label" style={{ margin: '20px 0 14px' }}>{title}</div>;
}

/**
 * One field, rendered according to what the caller may do with it:
 *   editable → an input
 *   visible but not writable → a read-only row
 *   not sent by the server → nothing at all
 *
 * This is what keeps the tabs honest. A blank input says "nothing recorded";
 * an absent field says "not yours to see". They are different facts and the
 * form must not confuse them.
 */
function TierField({ name, label, shows, editable, children, value, readAs }) {
  if (!shows(name)) return null;
  if (editable(name)) return children;
  return <InfoRow label={label} value={readAs ? readAs(value) : value} />;
}

function InfoRow({ label, value }) {
  if (!value) return null;
  return (
    <div className="flex gap-2 py-2" style={{ borderBottom: '1px solid var(--border-subtle)' }}>
      <span className="text-xs" style={{ color: 'var(--text-tertiary)', minWidth: 140, flexShrink: 0 }}>{label}</span>
      <span className="text-sm font-medium" style={{ color: 'var(--text-primary)' }}>{value}</span>
    </div>
  );
}

// ─── Dependants Mini-Manager ──────────────────────────────────────────────────
function DependantsTab({ memberId }) {
  const [deps, setDeps]       = useState([]);
  const [loading, setLoading] = useState(true);
  const [adding, setAdding]   = useState(false);
  const [newDep, setNewDep]   = useState({ full_name: '', date_of_birth: '', relationship: '' });
  const [saving, setSaving]   = useState(false);

  const load = useCallback(async () => {
    try {
      setLoading(true);
      const res = await dependantApi.getAll(memberId);
      setDeps(res.data.data || []);
    } catch (_) {}
    finally { setLoading(false); }
  }, [memberId]);

  useEffect(() => { load(); }, [load]);

  const handleAdd = async () => {
    if (!newDep.full_name.trim()) return;
    try {
      setSaving(true);
      await dependantApi.add(memberId, newDep);
      setAdding(false);
      setNewDep({ full_name: '', date_of_birth: '', relationship: '' });
      load();
    } catch (_) {}
    finally { setSaving(false); }
  };

  const handleRemove = async (depId) => {
    try {
      await dependantApi.remove(memberId, depId);
      load();
    } catch (_) {}
  };

  if (loading) return (
    <div className="empty-state">
      <div className="skeleton" style={{ width: 120, height: 16, borderRadius: 8 }} />
    </div>
  );

  return (
    <div>
      <div className="flex items-center justify-between" style={{ marginBottom: 16 }}>
        <span className="text-sm" style={{ color: 'var(--text-tertiary)' }}>
          {deps.length} dependant{deps.length !== 1 ? 's' : ''} recorded
        </span>
        <button onClick={() => setAdding(true)} className="btn btn-primary btn-sm">+ Add</button>
      </div>

      {deps.length === 0 && !adding && (
        <div className="empty-state" style={{ border: '1.5px dashed var(--border-default)', borderRadius: 10 }}>
          <span className="empty-state-icon">👨‍👩‍👧</span>
          <p className="empty-state-body">No dependants recorded yet</p>
        </div>
      )}

      {deps.map((d) => (
        <div
          key={d.id}
          className="flex items-center justify-between"
          style={{
            padding: '10px 14px', background: 'var(--surface-page)',
            borderRadius: 8, marginBottom: 8, border: '1px solid var(--border-subtle)',
          }}
        >
          <div>
            <p className="text-sm font-semibold" style={{ margin: 0, color: 'var(--text-primary)' }}>{d.full_name}</p>
            <p className="text-xs" style={{ margin: '2px 0 0', color: 'var(--text-tertiary)' }}>
              {d.relationship && `${d.relationship}`}
              {d.relationship && d.date_of_birth && ' · '}
              {d.date_of_birth && `Born ${d.date_of_birth}`}
            </p>
          </div>
          <button
            onClick={() => handleRemove(d.id)}
            className="btn btn-ghost btn-sm btn-icon"
            style={{ color: 'var(--text-disabled)', fontSize: 16 }}
          >×</button>
        </div>
      ))}

      {adding && (
        <div
          style={{
            marginTop: 8, padding: 16,
            // ⚠ was mixed against the literal `white`. In a system with a
            //   --surface-card token that is a second source of truth for the
            //   page's own ground, and it would stay white if the surface ever
            //   stopped being white.
            background: 'color-mix(in srgb, var(--navy) 6%, var(--surface-card))',
            borderRadius: 10,
            border: '1.5px solid color-mix(in srgb, var(--navy) 15%, transparent)',
          }}
        >
          <p className="form-label" style={{ marginBottom: 12 }}>New Dependant</p>
          <Grid2>
            <FieldInput label="Full Name" value={newDep.full_name} onChange={(e) => setNewDep(p => ({ ...p, full_name: e.target.value }))} required />
            <FieldInput label="Relationship" value={newDep.relationship} placeholder="e.g. Mtoto, Ndugu" onChange={(e) => setNewDep(p => ({ ...p, relationship: e.target.value }))} />
          </Grid2>
          <div style={{ marginTop: 10 }}>
            <FieldInput label="Date of Birth" type="date" value={newDep.date_of_birth} onChange={(e) => setNewDep(p => ({ ...p, date_of_birth: e.target.value }))} />
          </div>
          <div className="flex gap-2 justify-end" style={{ marginTop: 14 }}>
            <button onClick={() => setAdding(false)} className="btn btn-secondary btn-sm">Cancel</button>
            <button
              onClick={handleAdd}
              disabled={saving || !newDep.full_name.trim()}
              className="btn btn-primary btn-sm"
            >{saving ? 'Saving…' : 'Save'}</button>
          </div>
        </div>
      )}
    </div>
  );
}

// ─── Profile Edit Modal (Multi-tab) ──────────────────────────────────────────
function ProfileModal({ member, user, access, lang, onClose, onSaved }) {
  const [form, setForm]     = useState({ ...member });
  const [saving, setSaving] = useState(false);
  const [toast, setToast]   = useState(null);

  // Only fields the user actually touched are sent. Before, every save posted
  // all twenty-eight fields from `form` — including ones the field tier had
  // stripped, which arrive as undefined, and ones an input had turned into ''.
  // Sending only what changed makes an accidental blanking impossible rather
  // than relying on the server to ignore undefined.
  const [dirty, setDirty] = useState(() => new Set());

  const seen = seenFields(member);
  const shows    = (f) => seen.has(f);

  // Three questions, all of which must say yes:
  //   seen     — did the server send the field at this caller's tier?
  //   WRITABLE — does updateUser() accept it at all?
  //   canWrite — may this caller write member records?
  //
  // The third was missing, and BSS-KKKT-2026-007 turned that into a silent
  // data loss. Milki, Tehama, Katibu Msaidizi, Fedha, Mweka Hazina and
  // Mhasibu all read member records without writing them, so every box on
  // these tabs was an editable input the server would discard. It used to
  // fail loudly — updateUser answered 403 before any field was considered —
  // but now that those roles hold ahadi_number:write the 403 is gone: a save
  // that changes a name AND the pledge number stores the number, drops the
  // name, and reports "Profile saved".
  //
  // ahadi_number does NOT go through here. It is not member write, which is
  // the whole point of it being a module of its own — see canWriteAhadi.
  const editable = (f) => seen.has(f) && WRITABLE.has(f) && access.canWriteMembers;

  const touch = (field) => setDirty(d => { const n = new Set(d); n.add(field); return n; });
  const set      = (field) => (e) => { touch(field); setForm(f => ({ ...f, [field]: e.target.value })); };
  const setCheck = (field) => (e) => { touch(field); setForm(f => ({ ...f, [field]: e.target.checked ? 1 : 0 })); };
   

  const canSeePledges =
  Number(user?.id) === Number(member?.id) || access.can('sadaka', 'read');
  // A tab with no visible field is not rendered at all — an empty form reads
  // as "nothing recorded" when the truth is "not yours to see".
  const visibleTabs = PROFILE_TABS.filter(tp => {
    if (tp.id === 'dependants') return access.canManageOthers;
    if (tp.id === 'pledges') return canSeePledges;
    const fields = TAB_FIELDS[tp.id] || [];
    const anyField = fields.some(shows);
    if (tp.id === 'overview') return anyField || access.isSuperAdmin;
    return anyField;
  });

  const [tab, setTab] = useState(() => visibleTabs[0]?.id ?? 'overview');

  // is_active / member_status / group_id — updateUser gates these on
  // tehama:manage or super_admin, not on plain member write.
  const canAdminister = access.can('tehama', 'manage') || access.isSuperAdmin;

  // ahadi_number — its own grant, deliberately not member write. Milki,
  // Tehama and Katibu Msaidizi hold it while every other field on this form
  // stays read-only for them, and anyone may write it on their own record.
  // Both halves mirror userController.updateUser; if they ever disagree the
  // server wins and the save comes back 403.
  const isSelfRecord  = Number(user?.id) === Number(member?.id);
  const canWriteAhadi = access.can('ahadi_number', 'write') || isSelfRecord;

  // Digits only. The server answers 400 AHADI_INVALID for anything else, and
  // because one save carries the whole tab, a single stray character would
  // reject the name and phone alongside it.
  const setAhadi = (e) => {
    touch('ahadi_number');
    const digits = e.target.value.replace(/[^0-9]/g, '').slice(0, 32);
    setForm(f => ({ ...f, ahadi_number: digits }));
  };

  const showToast = (msg, type = 'success') => {
    setToast({ msg, type });
    setTimeout(() => setToast(null), 3000);
  };

  const handleSave = async (e) => {
    e.preventDefault();

    // Build the payload from what changed, filtered by what this caller may
    // write. Three tiers, each matching a server-side gate in updateUser():
    //   WRITABLE          → requireMemberAccess('write') + reachMember
    //   ahadi_number      → ahadi_number:write, or the caller's own row
    //   ADMIN_WRITABLE    → tehama:manage or super_admin
    //   ELEVATED_WRITABLE → super_admin alone
    //
    // ahadi_number is its own tier rather than a WRITABLE entry because
    // WRITABLE means "member write covers it", and this field is reachable by
    // three admin departments that have no member write at all.
    const payload = {};
    for (const field of dirty) {
      if (field === 'ahadi_number') {
        if (canWriteAhadi) payload[field] = form[field];
      }
      else if (WRITABLE.has(field) && seen.has(field)) payload[field] = form[field];
      else if (ADMIN_WRITABLE.has(field) && canAdminister)   payload[field] = form[field];
      else if (ELEVATED_WRITABLE.has(field) && access.isSuperAdmin) payload[field] = form[field];
    }

    if (Object.keys(payload).length === 0) {
      showToast(lang === 'sw' ? 'Hakuna mabadiliko' : 'Nothing changed', 'error');
      return;
    }

    // The server refuses role='admin' with no department, because an admin
    // without one is denied everything — a dead account. Catch it here so the
    // user gets a sentence instead of a 400.
    const nextRole = payload.role ?? form.role;
    const nextDept = payload.department ?? form.department;
    if (nextRole === 'admin' && !nextDept) {
      showToast(
        lang === 'sw'
          ? "Chagua idara kwa cheo 'admin'."
          : "Role 'admin' requires a department.",
        'error'
      );
      return;
    }
    // Equally, a department on a non-admin role is meaningless; clear it so a
    // leftover value cannot confuse permissionKey() later.
    if (payload.role !== undefined && payload.role !== 'admin') {
      payload.department = null;
    }

    try {
      setSaving(true);
      await userApi.update(form.id, payload);
      setDirty(new Set());
      showToast(lang === 'sw' ? 'Imehifadhiwa' : 'Profile saved');
      onSaved();
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      setSaving(false);
    }
  };

  const sc = statusColor(form.member_status);

  return (
    <div onClick={(e) => { if (e.target === e.currentTarget) onClose(); }} className="modal-overlay">
      <div onClick={(e) => e.stopPropagation()} className="modal" style={{ maxWidth: 760, maxHeight: '92vh' }}>

        {/* Modal Header */}
        <div style={{
          display: 'flex', alignItems: 'center', justifyContent: 'space-between',
          padding: '18px 24px',
          background: 'linear-gradient(135deg, var(--navy-dark) 0%, var(--navy) 100%)',
          borderBottom: '1px solid var(--border-subtle)', flexShrink: 0,
        }}>
          <div className="flex items-center gap-3">
            {/* ⚠ was an img with onError → display:none beside an initials
                branch that only ran when the URL was ABSENT. A present-but-
                broken URL therefore showed neither. The fallback's colour was
                also '#fff', a hex literal. Both handled by MemberAvatar. */}
            <MemberAvatar
              src={form.profile_photo_url}
              name={form.full_name}
              size={46}
              style={{ border: '2px solid rgba(255,255,255,0.25)' }}
            />
            <div>
              <p className="text-sm font-bold text-white" style={{ margin: 0 }}>{form.full_name}</p>
              <div className="flex items-center gap-2" style={{ marginTop: 3 }}>
                <span className="text-xs" style={{ color: 'rgba(255,255,255,0.6)' }}>{form.email}</span>
                <span className={`badge badge-${sc}`}>
                  <span className={`status-dot ${sc}`} />
                  {statusLabel(form.member_status || 'hai')}
                </span>
              </div>
            </div>
          </div>
          <button onClick={onClose} className="btn btn-ghost-inverse btn-icon btn-sm">×</button>
        </div>

        {/* Tab Bar */}
        <div className="tabs-pill" style={{ padding: '0 24px', background: 'var(--surface-page)', borderBottom: '1px solid var(--border-subtle)', flexShrink: 0 }}>
          {visibleTabs.map((t) => (
            <button key={t.id} onClick={() => setTab(t.id)} className={`tab-pill ${tab === t.id ? 'active' : ''}`}>
              <span style={{ fontSize: 13 }}>{t.icon}</span>
              {t.label}
            </button>
          ))}
        </div>

        {/* Tab Body */}
        <form onSubmit={handleSave} style={{ flex: 1, overflowY: 'auto', padding: '20px 24px' }}>

          {/* ── OVERVIEW ── */}
          {tab === 'overview' && (
            <div>
              <Grid2>
                {editable('full_name')
                  ? <FieldInput label="Full Name" value={form.full_name} onChange={set('full_name')} required />
                  : shows('full_name') && <InfoRow label="Full Name" value={form.full_name} />}
                {editable('phone')
                  ? <FieldInput label="Phone" value={form.phone} onChange={set('phone')} />
                  : shows('phone') && <InfoRow label="Phone" value={form.phone} />}
              </Grid2>
              {/* Email is absent from the basic and leader tiers, so this
                  whole block disappears for a Katibu or an elder rather than
                  showing an empty box that looks like a missing address. */}
              {shows('email') && (
                <div style={{ marginTop: 14 }}>
                  {editable('email')
                    ? <FieldInput label="Email" value={form.email} onChange={set('email')} type="email" />
                    : <InfoRow label="Email" value={form.email} />}
                </div>
              )}
              {shows('ahadi_number') && (
                <div style={{ marginTop: 14 }}>
                  {/* BSS-KKKT-2026-007 made this editable. It was an InfoRow
                      because only Fedha could write it; every admin department
                      may issue and correct it now, and the member may fill in
                      their own.

                      Still an InfoRow for anyone without the grant — an elder
                      sees the number because the lookup needs it, and must not
                      be able to repoint it. */}
                  {canWriteAhadi
                    ? <FieldInput
                        label="Namba ya Ahadi"
                        value={form.ahadi_number ?? ''}
                        onChange={setAhadi}
                        inputMode="numeric"
                        placeholder="e.g. 421"
                        hint={isSelfRecord
                          ? (lang === 'sw'
                              ? 'Namba kwenye kadi yako ya ahadi. Ukiiacha wazi haitabadilika.'
                              : 'The number on your own pledge card. Leaving it blank changes nothing.')
                          : (lang === 'sw'
                              ? 'Namba tupu kutoka daftari. Kuifuta kunamtoa msharika kwenye orodha ya wazee.'
                              : 'Plain number from the register. Clearing it removes the member from the elder lookup.')}
                      />
                    : <InfoRow label="Namba ya Ahadi" value={form.ahadi_number} />}
                </div>
              )}

              {/* ── System role — super_admin alone ───────────────────────
                  Not admin:tehama: a role you can edit is a role you can
                  escalate. userController.updateUser enforces the same rule,
                  and DELETE /users/:id likewise. */}
              {access.isSuperAdmin && (
                <>
                  <SectionDivider title="System Role" />
                  <Grid2>
                    <FieldSelect
                      label="Role"
                      value={form.role}
                      onChange={set('role')}
                      options={roleOptionList(lang)}
                      placeholder="Select role"
                    />
                    {form.role === 'admin' && (
                      <FieldSelect
                        label="Department *"
                        value={form.department}
                        onChange={set('department')}
                        options={departmentOptionList(lang)}
                        placeholder="Select department"
                      />
                    )}
                  </Grid2>
                  {form.role === 'admin' && !form.department && (
                    <p className="text-xs" style={{ color: 'var(--danger)', margin: '6px 0 0' }}>
                      An admin with no department is denied everything — pick one.
                    </p>
                  )}
                </>
              )}

              <SectionDivider title="Member Status" />
              <Grid2>
                {canAdminister && shows('member_status')
                  ? <FieldSelect label="Status" value={form.member_status} onChange={set('member_status')} options={MEMBER_STATUS_OPTIONS} />
                  : shows('member_status') && <InfoRow label="Status" value={statusLabel(form.member_status)} />}
                {editable('gender')
                  ? <FieldSelect label="Gender" value={form.gender} onChange={set('gender')} options={GENDER_OPTIONS} placeholder="Select gender" />
                  : shows('gender') && <InfoRow label="Gender" value={form.gender} />}
              </Grid2>
              {form.group_name && (
                <>
                  <SectionDivider title="Group" />
                  <InfoRow label="Current Group" value={form.group_name} />
                </>
              )}
            </div>
          )}
          {tab === 'pledges' && <MemberPledges memberId={form.id} lang={lang} />}

          {/* ── PERSONAL ── */}
          {tab === 'personal' && (
            <div>
              <SectionDivider title="Birth Information" />
              <Grid2>
                <TierField name="date_of_birth" label="Date of Birth" shows={shows} editable={editable} value={form.date_of_birth}>
                  <FieldInput label="Date of Birth" type="date" value={form.date_of_birth} onChange={set('date_of_birth')} />
                </TierField>
                <TierField name="place_of_birth" label="Place of Birth" shows={shows} editable={editable} value={form.place_of_birth}>
                  <FieldInput label="Place of Birth" value={form.place_of_birth} onChange={set('place_of_birth')} placeholder="City / Town" />
                </TierField>
              </Grid2>
            </div>
          )}

          {/* ── MARITAL ── */}
          {tab === 'marital' && (
            <div>
              <SectionDivider title="Marital Status" />
              <Grid2>
                <TierField name="marital_status" label="Marital Status" shows={shows} editable={editable} value={form.marital_status}>
                  <FieldSelect label="Marital Status" value={form.marital_status} onChange={set('marital_status')} options={MARITAL_OPTIONS} placeholder="Select status" />
                </TierField>
                <TierField name="marriage_type" label="Marriage Type" shows={shows} editable={editable} value={form.marriage_type}>
                  <FieldSelect label="Marriage Type" value={form.marriage_type} onChange={set('marriage_type')} options={MARRIAGE_TYPE_OPTIONS} placeholder="Select type" />
                </TierField>
              </Grid2>
              <SectionDivider title="Marriage Details" />
              <Grid2>
                <TierField name="marriage_date" label="Marriage Date" shows={shows} editable={editable} value={form.marriage_date}>
                  <FieldInput label="Marriage Date" type="date" value={form.marriage_date} onChange={set('marriage_date')} />
                </TierField>
                <TierField name="marriage_place" label="Marriage Place" shows={shows} editable={editable} value={form.marriage_place}>
                  <FieldInput label="Marriage Place" value={form.marriage_place} onChange={set('marriage_place')} placeholder="Church / City" />
                </TierField>
              </Grid2>
              <SectionDivider title="Spouse / Partner" />
              <Grid2>
                <TierField name="spouse_name" label="Spouse Name" shows={shows} editable={editable} value={form.spouse_name}>
                  <FieldInput label="Spouse Name" value={form.spouse_name} onChange={set('spouse_name')} />
                </TierField>
                <TierField name="spouse_phone" label="Spouse Phone" shows={shows} editable={editable} value={form.spouse_phone}>
                  <FieldInput label="Spouse Phone" value={form.spouse_phone} onChange={set('spouse_phone')} />
                </TierField>
              </Grid2>
              <div style={{ marginTop: 14 }}>
                <TierField name="cohabiting_partner_name" label="Cohabiting Partner" shows={shows} editable={editable} value={form.cohabiting_partner_name}>
                  <FieldInput label="Cohabiting Partner Name" value={form.cohabiting_partner_name} onChange={set('cohabiting_partner_name')} placeholder="If applicable" />
                </TierField>
              </div>
            </div>
          )}

          {/* ── PROFESSIONAL ── */}
          {tab === 'professional' && (
            <div>
              <SectionDivider title="Employment" />
              <Grid2>
                <TierField name="occupation" label="Occupation" shows={shows} editable={editable} value={form.occupation}>
                  <FieldInput label="Occupation" value={form.occupation} onChange={set('occupation')} placeholder="e.g. Teacher, Nurse" />
                </TierField>
                <TierField name="workplace" label="Workplace" shows={shows} editable={editable} value={form.workplace}>
                  <FieldInput label="Workplace" value={form.workplace} onChange={set('workplace')} placeholder="Employer / Company" />
                </TierField>
              </Grid2>

              {/* education and profession are full-tier only — an elder sees the job
                  but not the schooling. The divider goes with them. */}
              {(shows('education') || shows('profession')) && (
                <>
                  <SectionDivider title="Education & Skills" />
                  <Grid2>
                    <TierField name="education" label="Education Level" shows={shows} editable={editable} value={form.education}>
                      <FieldInput label="Education Level" value={form.education} onChange={set('education')} placeholder="e.g. Bachelor's, Form 4" />
                    </TierField>
                    <TierField name="profession" label="Profession / Skill" shows={shows} editable={editable} value={form.profession}>
                      <FieldInput label="Profession / Skill" value={form.profession} onChange={set('profession')} placeholder="e.g. Engineer, Accountant" />
                    </TierField>
                  </Grid2>
                </>
              )}

              {shows('willing_to_volunteer') && (
                <>
                  <SectionDivider title="Church Volunteering" />
                  {editable('willing_to_volunteer')
                    ? <FieldCheckbox label="Willing to volunteer in church ministry" checked={form.willing_to_volunteer} onChange={setCheck('willing_to_volunteer')} />
                    : <InfoRow label="Willing to volunteer" value={form.willing_to_volunteer ? 'Ndio' : 'Hapana'} />}
                </>
              )}

              {shows('cv_url') && (
              <>
              <SectionDivider title="Curriculum Vitae (CV)" />
              <div className="card card-body" style={{ padding: '12px 14px' }}>
                {form.cv_url ? (
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <span style={{ fontSize: 14, color: 'var(--success)' }}>📄</span>
                      <span className="text-sm" style={{ color: 'var(--text-secondary)' }}>CV imepakiwa</span>
                    </div>
                    <a
                      href={`/dashboard/profile/cv?url=${encodeURIComponent(form.cv_url)}`}
                      className="btn btn-ghost btn-sm"
                      style={{ color: 'var(--gold)' }}
                    >
                      Soma CV →
                    </a>
                  </div>
                ) : (
                  <p className="text-sm" style={{ color: 'var(--text-tertiary)', margin: 0 }}>
                    Hakuna CV iliyopakiwa.
                  </p>
                )}
              </div>
              </>
              )}
            </div>
          )}

          {/* ── RESIDENCE ── */}
          {tab === 'residence' && (
            <div>
              <SectionDivider title="Address" />
              <Grid2>
                <>
                  <TierField name="jumuiya" label="Jumuiya" shows={shows} editable={editable} value={form.jumuiya}>
                    <FieldInput label="Jumuiya" value={form.jumuiya} onChange={set('jumuiya')} placeholder="Select or type jumuiya…" listId="jumuiya-options" />
                  </TierField>
                  <datalist id="jumuiya-options">
                    {JUMUIYA_LIST.map(j => <option key={j} value={j} />)}
                  </datalist>
                </>
                <TierField name="block_no" label="Block No." shows={shows} editable={editable} value={form.block_no}>
                  <FieldInput label="Block No." value={form.block_no} onChange={set('block_no')} placeholder="e.g. B-12" />
                </TierField>
              </Grid2>
              <Grid2>
                <TierField name="area_name" label="Area Name" shows={shows} editable={editable} value={form.area_name}>
                  <FieldInput label="Area Name" value={form.area_name} onChange={set('area_name')} placeholder="Neighbourhood" />
                </TierField>
                {/* ⚠ `slp` is not in memberColumns() and not in updateUser()'s
                    accepted fields, so the server neither sends it nor stores
                    it. It therefore renders as nothing here. Previously it was
                    an always-editable box: you could type a P.O. Box, press
                    Save, be told "Profile saved", and lose it.

                    The COLUMN does exist — migration 001 created it and the
                    self-register INSERT in authController writes it. What is
                    missing is read and write access: add `slp` to FIELD_TIERS
                    in config/permissions.js and to updateUser's push list,
                    and this field appears here on its own. */}
                <TierField name="slp" label="SLP / P.O. Box" shows={shows} editable={editable} value={form.slp}>
                  <FieldInput label="SLP / P.O. Box" value={form.slp} onChange={set('slp')} placeholder="Postal address" />
                </TierField>
              </Grid2>
              {(shows('neighbour_member_name') || shows('neighbour_member_phone')) && (
                <>
                  <SectionDivider title="Nearby Member Contact" />
                  <Grid2>
                    <TierField name="neighbour_member_name" label="Neighbour Name" shows={shows} editable={editable} value={form.neighbour_member_name}>
                      <FieldInput label="Neighbour Member Name" value={form.neighbour_member_name} onChange={set('neighbour_member_name')} />
                    </TierField>
                    <TierField name="neighbour_member_phone" label="Neighbour Phone" shows={shows} editable={editable} value={form.neighbour_member_phone}>
                      <FieldInput label="Neighbour Member Phone" value={form.neighbour_member_phone} onChange={set('neighbour_member_phone')} />
                    </TierField>
                  </Grid2>
                </>
              )}
              {(shows('elder_name') || shows('elder_phone')) && (
                <>
                  <SectionDivider title="Elder Contact" />
                  <Grid2>
                    <TierField name="elder_name" label="Elder Name" shows={shows} editable={editable} value={form.elder_name}>
                      <FieldInput label="Elder Name" value={form.elder_name} onChange={set('elder_name')} />
                    </TierField>
                    <TierField name="elder_phone" label="Elder Phone" shows={shows} editable={editable} value={form.elder_phone}>
                      <FieldInput label="Elder Phone" value={form.elder_phone} onChange={set('elder_phone')} />
                    </TierField>
                  </Grid2>
                </>
              )}
              {shows('previous_church') && (
                <>
                  <SectionDivider title="Church History" />
                  <TierField name="previous_church" label="Previous Church" shows={shows} editable={editable} value={form.previous_church}>
                    <FieldInput label="Previous Church" value={form.previous_church} onChange={set('previous_church')} placeholder="If transferred" />
                  </TierField>
                </>
              )}
            </div>
          )}

          {/* ── DEPENDANTS ── */}
          {tab === 'dependants' && <DependantsTab memberId={form.id} />}

          {/* Save bar */}
          {tab !== 'dependants' && tab !== 'pledges' && (
            <div className="flex justify-end gap-2" style={{ marginTop: 24, paddingTop: 18, borderTop: '1px solid var(--border-subtle)' }}>
              <button type="button" onClick={onClose} className="btn btn-secondary">Cancel</button>
              <button type="submit" disabled={saving} className="btn btn-primary">
                {saving ? 'Saving…' : 'Save Changes'}
              </button>
            </div>
          )}
        </form>

        {/* Inline toast */}
        {toast && (
          <div
            className={`toast ${toast.type}`}
            style={{ position: 'absolute', bottom: 20, left: '50%', transform: 'translateX(-50%)', zIndex: 100, whiteSpace: 'nowrap' }}
          >
            {toast.msg}
          </div>
        )}
      </div>
    </div>
  );
}

// ─── Send-message modal (BSS-KKKT-2026-046) ───────────────────────────────────
/**
 * Message the members who have been ticked.
 *
 * ⚠ TWO CALLS, AND THEY ARE NOT THE SAME BUTTON.
 *
 * Opening this calls previewMemberSms, which sends nothing: it returns every
 * recipient by name, which of them have no usable number, the exact text each
 * would receive, and the SMS parts the gateway will bill for the whole run.
 * Only the Send button calls sendMemberSms. This can reach three hundred
 * people in one press and not one of those messages can be recalled, so the
 * user sees the real list and the real cost first.
 *
 * ⚠ THE TEXT IS DIFFERENT FOR EVERY RECIPIENT.
 *
 * {jina} becomes each person's own first name, so a body sitting near 160
 * characters bills as one part for some readers and two for others. The total
 * shown is the server's sum over every recipient's own message, never
 * characters ÷ 160 × people.
 */
function SendMessageModal({ memberIds, onClose, onSent, lang }) {
  const [loading, setLoading] = useState(true);
  const [error,   setError]   = useState('');
  const [sending, setSending] = useState(false);
  const [preview, setPreview] = useState(null);
  const [result,  setResult]  = useState(null);

  const [templateId, setTemplateId] = useState('meeting');
  const [fields,     setFields]     = useState({});
  const [body,       setBody]       = useState('');
  const [touched,    setTouched]    = useState(false);   // did the sender rewrite it?

  const sw = lang === 'sw';

  // Ask the server what it would send. Debounced, because every keystroke in
  // the template fields changes the body and we are not firing a request per
  // character at a route that can also send three hundred messages.
  useEffect(() => {
    let cancelled = false;
    const run = async () => {
      try {
        const r = await userApi.previewMemberSms(memberIds, {
          templateId,
          fields,
          ...(touched ? { message: body } : {}),
        });
        if (cancelled) return;
        setPreview(r.data ?? null);
        if (!touched) setBody(r.data?.body ?? '');
        setError('');
      } catch (e) {
        if (!cancelled) setError(e?.message ?? (sw ? 'Imeshindwa kuandaa ujumbe.' : 'Could not prepare the message.'));
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    const h = setTimeout(run, loading ? 0 : 350);
    return () => { cancelled = true; clearTimeout(h); };
  }, [memberIds, templateId, fields, touched, body]); // eslint-disable-line react-hooks/exhaustive-deps

  const tpl = preview?.templates?.find(t => t.id === templateId);

  const setField = (k) => (e) => {
    setTouched(false);                 // the template owns the text again
    setFields(f => ({ ...f, [k]: e.target.value }));
  };

  const billing  = preview?.billing;
  const reach    = preview?.reachable ?? [];
  const noPhone  = preview?.unreachable ?? [];
  const maxSeg   = preview?.limits?.max_segments ?? 4;
  const tooLong  = (billing?.longest ?? 0) > maxSeg;
  const canSend  = reach.length > 0 && body.trim() && !tooLong && !sending && !loading;

  const handleSend = async () => {
    setSending(true);
    setError('');
    try {
      const r = await userApi.sendMemberSms(memberIds, { templateId, fields, message: body });
      setResult(r.data ?? null);
    } catch (e) {
      setError(e?.message ?? (sw ? 'Ujumbe haukutumwa.' : 'The message was not sent.'));
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="modal-overlay" onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="modal" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 640, maxHeight: '92vh' }}>

        <div className="modal-header">
          <div>
            <h2 className="modal-title">{sw ? 'Tuma ujumbe' : 'Send a message'}</h2>
            <p className="card-subtitle" style={{ marginTop: 2 }}>
              {sw ? `Washarika ${memberIds.length} wamechaguliwa` : `${memberIds.length} members selected`}
            </p>
          </div>
          <button onClick={onClose} className="btn btn-ghost btn-icon btn-sm">×</button>
        </div>

        <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 14, overflowY: 'auto' }}>

          {error && <div className="banner banner-danger"><span className="text-sm">{error}</span></div>}

          {/* ── After sending: what actually happened, per person ───────── */}
          {result ? (
            <>
              <div className="banner banner-success">
                <span className="text-sm">{result.message}</span>
              </div>
              {result.failed?.length > 0 && (
                <div>
                  <p className="form-label">{sw ? 'Hawakufikiwa' : 'Did not go through'}</p>
                  {result.failed.map(f => (
                    <p key={f.id} className="text-xs" style={{ color: 'var(--danger)', margin: '2px 0' }}>
                      {f.full_name} — {f.reason}
                    </p>
                  ))}
                </div>
              )}
              {result.unreachable?.length > 0 && (
                <div>
                  <p className="form-label">{sw ? 'Hawana namba' : 'No usable number'}</p>
                  <p className="text-xs" style={{ color: 'var(--text-tertiary)' }}>
                    {result.unreachable.map(u => u.full_name).join(', ')}
                  </p>
                </div>
              )}
            </>
          ) : loading ? (
            <div className="skeleton" style={{ height: 180, borderRadius: 10 }} />
          ) : (
            <>
              {/* ── Who it reaches ──────────────────────────────────────── */}
              <div style={{ padding: '10px 12px', borderRadius: 8, background: 'var(--surface-page)', border: '1px solid var(--border-subtle)' }}>
                <p className="text-sm" style={{ margin: 0, color: 'var(--text-primary)' }}>
                  <strong>{reach.length}</strong> {sw ? 'watapokea ujumbe' : 'will receive it'}
                  {noPhone.length > 0 && (
                    <span style={{ color: 'var(--danger)' }}>
                      {' · '}{noPhone.length} {sw ? 'hawana namba' : 'have no usable number'}
                    </span>
                  )}
                </p>
                {/* Named, not counted. Somebody who ticked forty people and
                    reaches thirty-eight should be told which two. */}
                {noPhone.length > 0 && (
                  <p className="text-xs" style={{ margin: '4px 0 0', color: 'var(--text-tertiary)' }}>
                    {noPhone.map(u => u.full_name).join(', ')}
                  </p>
                )}
                {preview?.missing?.length > 0 && (
                  <p className="text-xs" style={{ margin: '4px 0 0', color: 'var(--text-tertiary)' }}>
                    {sw ? 'Hawakupatikana: ' : 'Not found: '}{preview.missing.join(', ')}
                  </p>
                )}
              </div>

              {/* ── Template ────────────────────────────────────────────── */}
              <div className="form-group">
                <label className="form-label">{sw ? 'Aina ya ujumbe' : 'Message'}</label>
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                  {(preview?.templates ?? []).map(t => (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => { setTemplateId(t.id); setTouched(false); }}
                      className={`btn btn-sm ${templateId === t.id ? 'btn-primary' : 'btn-secondary'}`}
                    >
                      {sw ? t.label_sw : t.label_en}
                    </button>
                  ))}
                </div>
              </div>

              {/* ── The template's own fields ───────────────────────────── */}
              {(tpl?.fields ?? []).length > 0 && (
                <Grid2>
                  {tpl.fields.map(f => (
                    <FieldInput
                      key={f.key}
                      label={(sw ? f.label_sw : f.label_en) + (f.required ? '' : '')}
                      value={fields[f.key] ?? ''}
                      onChange={setField(f.key)}
                      placeholder={f.placeholder}
                      required={f.required}
                    />
                  ))}
                </Grid2>
              )}

              {/* ── The message ─────────────────────────────────────────── */}
              <div className="form-group">
                <label className="form-label">{sw ? 'Kitakachotumwa' : 'What will be sent'}</label>
                <textarea
                  className="textarea"
                  rows={6}
                  style={{ minHeight: 130, fontFamily: 'inherit', lineHeight: 1.5 }}
                  value={body}
                  onChange={(e) => { setTouched(true); setBody(e.target.value); }}
                />
                <p className="form-hint" style={{ marginTop: 4 }}>
                  {sw
                    ? '{jina} inakuwa jina la kwanza la kila mtu.'
                    : '{jina} becomes each person’s own first name.'}
                </p>
              </div>

              {/* ── What it costs ───────────────────────────────────────── */}
              {billing && (
                <div style={{
                  padding: '10px 12px', borderRadius: 8,
                  background: tooLong ? 'var(--danger-bg, var(--surface-page))' : 'var(--surface-page)',
                  border: `1px solid ${tooLong ? 'var(--danger)' : 'var(--border-subtle)'}`,
                }}>
                  <p className="text-sm" style={{ margin: 0, color: tooLong ? 'var(--danger)' : 'var(--text-primary)' }}>
                    <strong>{billing.parts}</strong> {sw ? 'SMS kwa jumla' : 'SMS in total'}
                    {' · '}{billing.longest} {sw ? 'kwa kila mtu' : 'each'}
                    {' · '}{billing.recipients} {sw ? 'watu' : 'people'}
                  </p>
                  {billing.encoding === 'UCS-2' && (
                    <p className="text-xs" style={{ margin: '4px 0 0', color: 'var(--warning)' }}>
                      {sw ? 'Gharama imeongezeka kwa sababu ya ' : 'Costs more because of '}
                      <strong>{(billing.nonGsm ?? []).join(' ')}</strong>
                      {sw
                        ? ' — herufi moja nje ya alfabeti ya GSM hupunguza kikomo kutoka 160 hadi 70.'
                        : ' — one character outside the GSM alphabet drops the limit from 160 to 70.'}
                    </p>
                  )}
                  {tooLong && (
                    <p className="text-xs" style={{ margin: '4px 0 0', color: 'var(--danger)' }}>
                      {sw ? `Kikomo ni SMS ${maxSeg} kwa kila mtu.` : `The limit is ${maxSeg} SMS per person.`}
                    </p>
                  )}
                </div>
              )}

              {/* ── Exactly what one person gets ────────────────────────── */}
              {reach[0] && (
                <details>
                  <summary className="text-xs" style={{ cursor: 'pointer', color: 'var(--text-tertiary)' }}>
                    {sw ? `Jinsi ${reach[0].full_name} atakavyoupokea` : `How ${reach[0].full_name} receives it`}
                  </summary>
                  <pre style={{
                    margin: '6px 0 0', padding: '8px 10px', borderRadius: 8,
                    background: 'var(--surface-sunken)', whiteSpace: 'pre-wrap',
                    fontFamily: 'inherit', fontSize: '0.8125rem', color: 'var(--text-secondary)',
                  }}>{reach[0].text}</pre>
                </details>
              )}
            </>
          )}
        </div>

        <div className="modal-footer">
          {result ? (
            <button className="btn btn-primary" onClick={onSent}>{sw ? 'Imekamilika' : 'Done'}</button>
          ) : (
            <>
              <button className="btn btn-secondary" onClick={onClose} disabled={sending}>
                {sw ? 'Ghairi' : 'Cancel'}
              </button>
              <button className="btn btn-primary" onClick={handleSend} disabled={!canSend}>
                {sending
                  ? (sw ? 'Inatuma…' : 'Sending…')
                  : (sw ? `Tuma kwa ${reach.length}` : `Send to ${reach.length}`)}
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

// ─── Member Row Card ──────────────────────────────────────────────────────────
function MemberCard({ m, user, access, lang, onEdit, onToggle, onDelete, selectable, selected, onSelect }) {
  const [lightbox, setLightbox] = useState(false);
  const sc = statusColor(m.member_status);
  const canAdminister = access.can('tehama', 'manage') || access.isSuperAdmin;

  return (
    <>
      {lightbox && m.profile_photo_url && (
        <PhotoLightbox member={m} lang={lang} onClose={() => setLightbox(false)} />
      )}
      <div
        className="flex items-center justify-between member-row members-pad"
        style={{ paddingTop: 11, paddingBottom: 11, gap: 12, borderBottom: '1px solid var(--border-subtle)' }}
      >
        {/* Left: tick + avatar + info */}
        <div className="flex items-center gap-3" style={{ minWidth: 0 }}>
          {/* Only drawn for someone who may actually send. A tick box that
              leads nowhere invites people to select forty members and then
              find there is no button. */}
          {selectable && (
            <input
              type="checkbox"
              className="checkbox"
              checked={selected}
              onChange={(e) => onSelect(m.id, e.target.checked)}
              aria-label={`${selected ? 'Deselect' : 'Select'} ${m.full_name}`}
              style={{ flexShrink: 0 }}
            />
          )}
          {/* 44px, not 36. The register's one photograph was small enough to
              be decoration; at this size it is how you recognise somebody —
              rule 1. Clicking still opens the lightbox. */}
          <MemberAvatar
            src={m.profile_photo_url}
            name={m.full_name}
            size={44}
            onClick={m.profile_photo_url ? () => setLightbox(true) : undefined}
            title={m.profile_photo_url ? m.full_name : undefined}
          />

          <div style={{ minWidth: 0 }}>
            <p
              className="text-sm font-semibold"
              style={{ margin: 0, color: 'var(--text-primary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
            >
              {m.full_name}
            </p>
            <div className="flex items-center gap-1" style={{ marginTop: 2, flexWrap: 'wrap' }}>
              <RoleBadge role={m.role} lang={lang} />
              {m.group_name && (
                <>
                  <span className="text-2xs" style={{ color: 'var(--text-disabled)' }}>·</span>
                  <span className="text-2xs" style={{ color: 'var(--text-tertiary)' }}>{m.group_name}</span>
                </>
              )}
              {m.jumuiya && (
                <>
                  <span className="text-2xs" style={{ color: 'var(--text-disabled)' }}>·</span>
                  <span className="badge badge-navy text-2xs">{m.jumuiya}</span>
                </>
              )}
              {m.member_status && m.member_status !== 'hai' && (
                <span className={`badge badge-${sc}`}>
                  <span className={`status-dot ${sc}`} />
                  {m.member_status}
                </span>
              )}
              {m.gender && (
                <span className="text-2xs" style={{ color: 'var(--text-tertiary)' }}>
                  {m.gender === 'Male' ? '♂' : '♀'}
                </span>
              )}
              {m.occupation && (
                <span className="text-2xs" style={{ color: 'var(--text-tertiary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: 120 }}>
                  {m.occupation}
                </span>
              )}
              {!m.is_active && <span className="badge badge-warning">Inactive</span>}
            </div>
          </div>
        </div>

        {/* ── Right: actions ───────────────────────────────────────────────
            Was `user?.role === 'pastor'`. 'pastor' no longer exists, so after
            the rename NOBODY could edit, deactivate or delete a member from
            this page — including the Mchungaji, who has ALL ACCESS. The page
            was silently read-only for the whole parish.

            Each button now carries the gate its own endpoint carries:
              Edit       → requireMemberAccess('write') on other people
              Deactivate → tehama:manage or super_admin (updateUser)
              Delete     → requireSuperAdmin (routes/users.js) */}
        <div className="flex items-center gap-1" style={{ flexShrink: 0 }}>
          {/* canManageOthers alone would have hidden this from Milki, Tehama
              and Katibu Msaidizi, who hold ahadi_number:write and no member
              write — so BSS-KKKT-2026-007 would have granted them a field
              they could not reach. The modal they open is almost entirely
              read-only; editable() above is what keeps it honest. */}
          {(access.canManageOthers || access.can('ahadi_number', 'write')) && (
            <button onClick={onEdit} className="btn btn-secondary btn-sm">Edit</button>
          )}
          {canAdminister && (
            <button onClick={onToggle} className="btn btn-ghost btn-sm">
              {m.is_active ? 'Deactivate' : 'Activate'}
            </button>
          )}
          {access.isSuperAdmin && (
            <button onClick={onDelete} className="btn btn-sm" style={{ color: 'var(--danger)', background: 'none', border: 'none' }}>
              Delete
            </button>
          )}
        </div>
      </div>
    </>
  );
}

// ─── Filter Chip ─────────────────────────────────────────────────────────────
// Uses .filter-chip / .filter-chip--active classes (defined in the <style> block below).
// No inline styles — all appearance is driven by CSS utility classes.
function FilterChip({ label, active, onClear, children }) {
  return (
    <div className={`filter-chip${active ? ' filter-chip--active' : ''}`}>
      <span className="filter-chip__label">{label}</span>
      {children}
      {active && (
        <button
          onClick={onClear}
          className="btn btn-ghost btn-icon filter-chip__clear"
          aria-label={`Clear ${label} filter`}
        >
          ×
        </button>
      )}
    </div>
  );
}

// ─── Main Page ────────────────────────────────────────────────────────────────
export default function MembersPage() {
  const { user, lang, access } = useAuth();
  const { t }                  = useTranslation(lang);

  const [members, setMembers]     = useState([]);
  const [ministries, setMinistries] = useState([]);
  const [loading, setLoading]     = useState(true);
  const [search, setSearch]       = useState('');

  // Status filter (pill row)
  const [statusFilter, setStatusFilter] = useState('all');

  // Prominent field filters
  const [jumuiyaFilter,    setJumuiyaFilter]    = useState('');
  const [ministryFilter,   setMinistryFilter]   = useState('');
  const [genderFilter,     setGenderFilter]     = useState('');
  const [occupationFilter, setOccupationFilter] = useState('');

  /**
   * Members ticked for a message. Ref: BSS-KKKT-2026-046.
   *
   * ⚠ Held by id, NOT by position, and deliberately NOT cleared when the
   *   filters change. "Marked" has to mean marked: someone who ticks four
   *   people in Jumuiya A, switches to Jumuiya B and ticks two more expects
   *   six recipients. The selection bar always shows the count and the modal
   *   names every single one, so an accumulated selection can never be sent
   *   blind.
   */
  const [selected, setSelected]         = useState(() => new Set());
  const [showSend, setShowSend]         = useState(false);

  const [toast, setToast]               = useState(null);
  const [deleteId, setDeleteId]         = useState(null);
  const [showAddMember, setShowAddMember] = useState(false);
  const [editUser, setEditUser]         = useState(null);

  const showToast = (msg, type = 'success') => {
    setToast({ msg, type });
    setTimeout(() => setToast(null), 3000);
  };

  const fetchMembers = useCallback(async () => {
    if (!access.canReadMembers) { setLoading(false); return; }
    try {
      setLoading(true);
      const res = await userApi.getAll();
      // The server returns rows at this caller's row scope and columns at
      // their field tier, so an elder gets their jumuiya with fewer columns
      // and a member gets one row: themselves.
      setMembers(res.data?.data ?? []);
    } catch (_) {}
    finally { setLoading(false); }
  }, [access.canReadMembers]);

  useEffect(() => { if (access.loaded) fetchMembers(); }, [access.loaded, fetchMembers]);

  // FIX: res.data is { success, data: [...] } — unwrap .data before storing
  useEffect(() => {
    if (!access.canReadMembers) return;
    ministryApi.getAll()
      .then(res => setMinistries(res.data.data || res.data || []))
      .catch(() => {});
  }, [access.canReadMembers]);

  const handleToggle = async (m) => {
    try {
      await userApi.update(m.id, { is_active: m.is_active ? 0 : 1 });
      showToast('Status updated');
      fetchMembers();
    } catch (err) { showToast(err.message, 'error'); }
  };

  const handleDelete = async (id) => {
    try {
      await userApi.delete(id);
      showToast(lang === 'sw' ? 'Msharika ameondolewa' : 'Member removed');
      setDeleteId(null);
      fetchMembers();
    } catch (err) { showToast(err.message, 'error'); }
  };

  // Derived unique values for dropdowns (from live member data)
  const jumuiyaOptions    = [...new Set(members.map(m => m.jumuiya).filter(Boolean))].sort();
  const occupationOptions = [...new Set(members.map(m => m.occupation).filter(Boolean))].sort();

  const hasActiveFieldFilters = jumuiyaFilter || ministryFilter || genderFilter || occupationFilter;

  const clearAllFieldFilters = () => {
    setJumuiyaFilter('');
    setMinistryFilter('');
    setGenderFilter('');
    setOccupationFilter('');
  };

  // ── Stats ─────────────────────────────────────────────────────────────────
  // These count over the rows this caller received, so an elder's figures are
  // their jumuiya's and a member's are their own. That is the intended
  // reading of "total members" on a scoped page.
  //
  // Fields absent at this caller's tier cannot be counted at all: a Katibu
  // never receives willing_to_volunteer, so a Volunteers card would read 0 and
  // be mistaken for "nobody volunteers". Cards whose field is missing are
  // dropped instead of showing a false zero.
  const activeCount    = members.filter(m => m.is_active && m.member_status !== 'amefariki').length;
  const transferCount  = members.filter(m => m.member_status === 'amehamia').length;
  const deceasedCount  = members.filter(m => m.member_status === 'amefariki').length;
  const volunteerCount = members.filter(m => m.willing_to_volunteer).length;

  // A field is available if any received row carries the key.
  const fieldAvailable = (f) => members.some(m => Object.prototype.hasOwnProperty.call(m, f));
  const hasStatusField = fieldAvailable('member_status');
  const hasVolunteer   = fieldAvailable('willing_to_volunteer');
  const hasGender      = fieldAvailable('gender');
  const hasOccupation  = fieldAvailable('occupation');

  const STATUS_PILLS = [
    { id: 'all',       label: 'All',         count: members.length, show: true },
    { id: 'active',    label: 'Active',       count: activeCount,    show: hasStatusField },
    { id: 'amehamia',  label: 'Transferred',  count: transferCount,  show: hasStatusField },
    { id: 'amefariki', label: 'Deceased',     count: deceasedCount,  show: hasStatusField },
    { id: 'inactive',  label: 'Inactive',
      count: members.filter(m => !m.is_active).length,
      show: fieldAvailable('is_active') },
  ].filter(p => p.show);

  const displayed = members.filter(m => {
    const q = search.toLowerCase();
    // Optional chaining already handles absent keys, so a tier that withholds
    // email simply never matches on it. The placeholder is adjusted below so
    // the box does not advertise a field it cannot search.
    const matchSearch = !search || (
      m.full_name?.toLowerCase().includes(q) ||
      m.email?.toLowerCase().includes(q) ||
      m.occupation?.toLowerCase().includes(q) ||
      m.jumuiya?.toLowerCase().includes(q) ||
      m.ahadi_number?.toLowerCase?.().includes(q) ||
      m.profession?.toLowerCase().includes(q)
    );
    const matchStatus =
      statusFilter === 'all'      ? true :
      statusFilter === 'active'   ? (m.is_active && m.member_status !== 'amefariki') :
      statusFilter === 'inactive' ? !m.is_active :
      m.member_status === statusFilter;

    const matchJumuiya    = !jumuiyaFilter    || m.jumuiya === jumuiyaFilter;
    const matchGender     = !genderFilter     || m.gender  === genderFilter;
    const matchOccupation = !occupationFilter || m.occupation === occupationFilter;
    const matchMinistry   = !ministryFilter   ||
      (m.ministries || []).some(mn => String(mn.ministry_id) === String(ministryFilter));

    return matchSearch && matchStatus && matchJumuiya && matchGender && matchOccupation && matchMinistry;
  });

  // ── Selection ─────────────────────────────────────────────────────────────
  // usajili:write — super_admin, admin:katibu, admin:tehama. The same grant
  // the server puts on POST /api/users/sms, so a tick box can never lead to
  // a button the endpoint refuses.
  const canSend = access.can('usajili', 'write');

  /**
   * ⚠ Is lib/api.js new enough to have the helpers this page calls?
   *
   * A page deployed ahead of lib/api.js throws
   * "userApi.previewMemberSms is not a function" from webpack, which names a
   * minified module and tells whoever is looking at it nothing. This turns
   * that into a sentence naming the file to replace.
   */
  const apiReady = typeof userApi.previewMemberSms === 'function'
                && typeof userApi.sendMemberSms    === 'function';

  const toggleOne = (id, on) => setSelected(prev => {
    const next = new Set(prev);
    if (on) next.add(id); else next.delete(id);
    return next;
  });

  const shownIds       = displayed.map(m => m.id);
  const shownSelected  = shownIds.filter(id => selected.has(id)).length;
  const allShownPicked = shownIds.length > 0 && shownSelected === shownIds.length;

  // Acts on what is ON SCREEN, not on the register. Someone filtered to one
  // jumuiya who presses this means that jumuiya.
  const toggleAllShown = () => setSelected(prev => {
    const next = new Set(prev);
    if (allShownPicked) shownIds.forEach(id => next.delete(id));
    else                shownIds.forEach(id => next.add(id));
    return next;
  });

  // How many of the ticked members are not in the current view, so an
  // accumulated selection is visible rather than a surprise in the modal.
  const hiddenSelected = selected.size - shownSelected;

  // ── screen gate ───────────────────────────────────────────────────────────
  // Deferred until the grant arrives so the page cannot flash content the
  // caller may not see; createAccess fails closed until then.
  if (!access.loaded) {
    return (
      <div className="empty-state">
        <div className="skeleton" style={{ width: 160, height: 16, borderRadius: 8 }} />
      </div>
    );
  }
  if (!access.canReadMembers) {
    return (
      <div className="empty-state">
        <p className="empty-state-title">
          {lang === 'sw' ? 'Hauna ruhusa' : 'No access'}
        </p>
        <p className="empty-state-body">
          {lang === 'sw'
            ? 'Hauna ruhusa ya kuona orodha ya washarika.'
            : 'You do not have permission to view the member register.'}
        </p>
      </div>
    );
  }

  return (
    <div>
      <PageHeader
        breadcrumb={lang === 'sw' ? 'Watu' : 'People'}
        title={t('members')}
        subtitle={`${members.length} ${lang === 'sw' ? 'washarika wote' : 'total members'}`}
      />

      {/* ── Stat band ───────────────────────────────────────────────────────
          One dark band, edge to edge, continuing the header above it — the
          same figure treatment as the dashboard's KPI strip, so a count means
          the same thing and looks the same on both screens.

          ⚠ These were four framed .stat-card tiles in an auto-fit grid with
            12px gaps, floating inside a 960px column. Four frames, four gaps
            and a gutter to show four numbers.

          ⚠ The cards still drop when their field is absent at this caller's
            tier — a Katibu never receives willing_to_volunteer, and a
            Volunteers cell reading 0 would be read as "nobody volunteers"
            rather than "not yours to count". That logic is unchanged. */}
      {(() => {
        const cells = [
          { label: 'Total Members', value: members.length, show: true, primary: true },
          { label: 'Active',        value: activeCount,    show: hasStatusField },
          { label: 'Transferred',   value: transferCount,  show: hasStatusField },
          { label: 'Volunteers',    value: volunteerCount, show: hasVolunteer },
        ].filter(c => c.show);
        return (
          <div className="members-stats" style={{
            display: 'grid',
            gridTemplateColumns: `repeat(${cells.length}, 1fr)`,
            background: 'var(--navy-dark)',
            borderBottom: '1px solid var(--border-default)',
          }}>
            {cells.map((c, i) => (
              <div key={c.label} style={{
                padding: '1.375rem 1.5rem',
                borderRight: i < cells.length - 1 ? '1px solid rgba(255,255,255,.08)' : 'none',
                minWidth: 0,
              }}>
                <div className="stat-label" style={{ color: 'rgba(255,255,255,.42)' }}>{c.label}</div>
                <div className="font-display" style={{
                  fontSize: c.primary ? 34 : 28, fontWeight: 700, letterSpacing: '-0.02em',
                  lineHeight: 1, marginTop: 9, fontVariantNumeric: 'tabular-nums',
                  color: c.primary ? 'var(--gold)' : 'var(--text-inverse)',
                }}>
                  {c.value}
                </div>
              </div>
            ))}
          </div>
        );
      })()}

      {/* ⚠ was padding '24px 32px' with maxWidth 960 — a parish of several
          hundred read down a narrow strip with the rest of the screen empty.
          Bands reach both edges now; only the controls keep side padding, and
          the list rows carry their own. */}
      <div>

        {/* ── Search + Add ── */}
        <div className="flex gap-3 items-center members-pad" style={{ paddingTop: 20, paddingBottom: 12 }}>
          <div className="search-bar" style={{ flex: 1 }}>
            <svg width="14" height="14" viewBox="0 0 16 16" fill="none" style={{ flexShrink: 0, color: 'var(--text-disabled)' }}>
              <circle cx="6.5" cy="6.5" r="5.5" stroke="currentColor" strokeWidth="1.5"/>
              <path d="M11 11l3 3" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"/>
            </svg>
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={
                ['name',
                 fieldAvailable('email') && 'email',
                 hasOccupation && 'occupation',
                 fieldAvailable('jumuiya') && 'jumuiya',
                 fieldAvailable('ahadi_number') && 'ahadi no.',
                ].filter(Boolean).join(', ') + '…'
              }
            />
            {search && (
              <button onClick={() => setSearch('')} className="btn btn-ghost btn-icon" style={{ width: 22, height: 22, fontSize: 13, flexShrink: 0 }}>
                ×
              </button>
            )}
          </div>

          {/* Was `pastor || elder`. Backwards on both counts: 'pastor' had
              been renamed, so the person who can do this lost the button,
              while elders — who hold no usajili grant and are refused by
              requireRegistryAdmin — kept one that could only fail. Admitting
              a member is usajili:write: admin:katibu and super_admin. */}
          {access.can('usajili', 'write') && (
            <button onClick={() => setShowAddMember(true)} className="btn btn-primary" style={{ whiteSpace: 'nowrap', flexShrink: 0 }}>
              + Add Member
            </button>
          )}
        </div>

        {/* ── Prominent Filter Bar ── */}
        <div className="filter-bar members-pad">
          {/* Header row: label + clear-all */}
          <div className="flex items-center justify-between filter-bar__header">
            <span className="filter-bar__title">Filter members</span>
            {hasActiveFieldFilters && (
              <button onClick={clearAllFieldFilters} className="btn btn-ghost btn-sm" style={{ color: 'var(--danger)', fontSize: 11 }}>
                Clear all
              </button>
            )}
          </div>

          {/* Chip row */}
          <div className="flex items-center gap-2 flex-wrap">

            {/* Jumuiya */}
            <FilterChip label="Jumuiya" active={!!jumuiyaFilter} onClear={() => setJumuiyaFilter('')}>
              <select
                value={jumuiyaFilter}
                onChange={(e) => setJumuiyaFilter(e.target.value)}
                className={`filter-chip__select${jumuiyaFilter ? ' filter-chip__select--active' : ''}`}
              >
                <option value="">All jumuiya</option>
                {jumuiyaOptions.map(j => <option key={j} value={j}>{j}</option>)}
              </select>
            </FilterChip>

            {/* Ministry */}
            <FilterChip label="Ministry" active={!!ministryFilter} onClear={() => setMinistryFilter('')}>
              <select
                value={ministryFilter}
                onChange={(e) => setMinistryFilter(e.target.value)}
                className={`filter-chip__select${ministryFilter ? ' filter-chip__select--active' : ''}`}
              >
                <option value="">All ministries</option>
                {ministries.map(mn => <option key={mn.id} value={mn.id}>{mn.name}</option>)}
              </select>
            </FilterChip>

            {/* Gender — hidden when the tier does not send it, since a
                filter that can only ever match nothing is a trap. */}
            {hasGender && (
            <FilterChip label="Gender" active={!!genderFilter} onClear={() => setGenderFilter('')}>
              <select
                value={genderFilter}
                onChange={(e) => setGenderFilter(e.target.value)}
                className={`filter-chip__select${genderFilter ? ' filter-chip__select--active' : ''}`}
              >
                <option value="">All genders</option>
                <option value="Male">Male ♂</option>
                <option value="Female">Female ♀</option>
              </select>
            </FilterChip>
            )}

            {/* Occupation / Profession */}
            {hasOccupation && (
            <FilterChip label="Occupation" active={!!occupationFilter} onClear={() => setOccupationFilter('')}>
              <select
                value={occupationFilter}
                onChange={(e) => setOccupationFilter(e.target.value)}
                className={`filter-chip__select${occupationFilter ? ' filter-chip__select--active' : ''}`}
              >
                <option value="">All occupations</option>
                {occupationOptions.map(o => <option key={o} value={o}>{o}</option>)}
              </select>
            </FilterChip>
            )}

          </div>
        </div>

        {/* ── Status pills ── */}
        <div className="flex gap-2 items-center members-pad" style={{ paddingTop: 12, paddingBottom: 12, flexWrap: 'wrap', borderBottom: '1px solid var(--border-default)' }}>
          {STATUS_PILLS.map((f) => (
            <button
              key={f.id}
              onClick={() => setStatusFilter(f.id)}
              className={`tab-pill ${statusFilter === f.id ? 'active' : ''}`}
            >
              {f.label}
              <span className="badge badge-neutral" style={{ fontSize: 10, padding: '1px 6px', marginLeft: 2 }}>
                {f.count}
              </span>
            </button>
          ))}
        </div>

        {/* ── Selection bar ──────────────────────────────────────────────
            Appears only once something is ticked, so the page is unchanged
            for everyone who is not sending. */}
        {canSend && selected.size > 0 && (
          <div
            className="members-pad"
            style={{
              display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap',
              paddingTop: 12, paddingBottom: 12,
              borderBottom: '1px solid var(--border-default)',
              borderLeft: '2px solid var(--navy)',
              background: 'color-mix(in srgb, var(--navy) 5%, transparent)',
            }}
          >
            <span className="text-sm font-semibold" style={{ color: 'var(--navy)' }}>
              {selected.size} {lang === 'sw' ? 'wamechaguliwa' : 'selected'}
            </span>
            {hiddenSelected > 0 && (
              <span className="text-xs" style={{ color: 'var(--text-tertiary)' }}>
                {hiddenSelected} {lang === 'sw'
                  ? 'hawaonekani kwenye vichujio vya sasa'
                  : 'not shown under the current filters'}
              </span>
            )}
            {selected.size > userApi.SMS_MAX_RECIPIENTS && (
              <span className="text-xs" style={{ color: 'var(--danger)', fontWeight: 600 }}>
                {lang === 'sw'
                  ? `Kikomo ni ${userApi.SMS_MAX_RECIPIENTS} kwa mara moja.`
                  : `One send reaches at most ${userApi.SMS_MAX_RECIPIENTS}.`}
              </span>
            )}
            {!apiReady && (
              <span className="text-xs" style={{ color: 'var(--danger)', fontWeight: 600 }}>
                lib/api.js is out of date — replace it to send messages.
              </span>
            )}
            <div className="flex gap-2" style={{ marginLeft: 'auto' }}>
              <button onClick={() => setSelected(new Set())} className="btn btn-ghost btn-sm">
                {lang === 'sw' ? 'Ondoa chaguo' : 'Clear'}
              </button>
              <button
                onClick={() => setShowSend(true)}
                className="btn btn-primary btn-sm"
                disabled={!apiReady || selected.size > (userApi.SMS_MAX_RECIPIENTS ?? 300)}
              >
                {lang === 'sw' ? 'Tuma ujumbe' : 'Send message'}
              </button>
            </div>
          </div>
        )}

        {/* ── Member List ── */}
        <div>
          {loading ? (
            <div className="empty-state">
              <div className="skeleton" style={{ width: 160, height: 16, borderRadius: 8 }} />
              <div className="skeleton" style={{ width: 120, height: 12, borderRadius: 8, marginTop: 8 }} />
            </div>
          ) : displayed.length === 0 ? (
            <div className="empty-state">
              <span className="empty-state-icon">🔍</span>
              <p className="empty-state-title">No members found</p>
              <p className="empty-state-body">
                {search ? `No results for "${search}"` : 'Try adjusting your filters'}
              </p>
            </div>
          ) : (
            <div>
              {canSend && (
                <label
                  className="flex items-center gap-3 members-pad"
                  style={{ paddingTop: 11, paddingBottom: 11, borderBottom: '1px solid var(--border-subtle)', cursor: 'pointer' }}
                >
                  <input
                    type="checkbox"
                    className="checkbox"
                    checked={allShownPicked}
                    onChange={toggleAllShown}
                    style={{ flexShrink: 0 }}
                  />
                  <span className="text-xs" style={{ color: 'var(--text-tertiary)' }}>
                    {lang === 'sw'
                      ? `Chagua wote wanaoonekana (${displayed.length})`
                      : `Select all shown (${displayed.length})`}
                  </span>
                </label>
              )}
              {displayed.map((m) => (
                <MemberCard
                  key={m.id}
                  m={m}
                  user={user}
                  access={access}
                  lang={lang}
                  selectable={canSend}
                  selected={selected.has(m.id)}
                  onSelect={toggleOne}
                  onEdit={() => setEditUser({ ...m })}
                  onToggle={() => handleToggle(m)}
                  onDelete={() => setDeleteId(m.id)}
                />
              ))}
            </div>
          )}
        </div>

        {/* Count */}
        {!loading && displayed.length > 0 && (
          <p className="text-xs text-right members-pad" style={{ margin: '12px 0 24px', color: 'var(--text-disabled)' }}>
            Showing {displayed.length} of {members.length} members
          </p>
        )}
      </div>

      {/* Profile Edit Modal */}
      {editUser && (
        <ProfileModal
          member={editUser}
          user={user}
          access={access}
          lang={lang}
          onClose={() => setEditUser(null)}
          onSaved={() => { setEditUser(null); fetchMembers(); showToast(lang === 'sw' ? 'Msharika amesasishwa' : 'Member updated'); }}
        />
      )}

      {/* Add Member Modal */}
      {showAddMember && (
        <AdminAddMemberModal
          onClose={() => setShowAddMember(false)}
          onAdded={() => {
            setShowAddMember(false);
            fetchMembers();
            showToast('Member added successfully');
          }}
        />
      )}

      {/* Send Message Modal */}
      {showSend && selected.size > 0 && (
        <SendMessageModal
          memberIds={[...selected]}
          lang={lang}
          onClose={() => setShowSend(false)}
          onSent={() => {
            setShowSend(false);
            // Cleared only on a completed send — closing with Ghairi keeps
            // the selection, because rebuilding forty ticks is a punishment
            // for changing your mind.
            setSelected(new Set());
            showToast(lang === 'sw' ? 'Ujumbe umetumwa' : 'Message sent');
          }}
        />
      )}

      {/* Delete Confirm Modal */}
      <Modal isOpen={!!deleteId} onClose={() => setDeleteId(null)} title={t('delete_member')}>
        <p className="text-sm" style={{ color: 'var(--text-secondary)', margin: '0 0 20px' }}>
          {t('confirm_delete')}
        </p>
        <div className="flex gap-2 justify-end">
          <button onClick={() => setDeleteId(null)} className="btn btn-secondary">{t('cancel')}</button>
          <button onClick={() => handleDelete(deleteId)} className="btn btn-danger">{t('delete')}</button>
        </div>
      </Modal>

      <Toast toast={toast} />

      <style>{`
        @keyframes spin { to { transform: rotate(360deg); } }

        /* ── Edge to edge ───────────────────────────────────────
           One gutter value, declared once, so every band lines up on the same
           vertical. Was a 32px page padding plus per-element padding inside a
           960px column, which is why nothing quite agreed with anything. */
        .members-pad { padding-left: 2.5rem; padding-right: 2.5rem; }
        @media (max-width: 720px) {
          .members-pad    { padding-left: 1.125rem; padding-right: 1.125rem; }
          .members-stats  { grid-template-columns: repeat(2, 1fr) !important; }
        }
        @media (max-width: 420px) {
          .members-stats  { grid-template-columns: 1fr !important; }
        }

        /* A register is read by running down it, so a row has to answer to the
           cursor. .member-row is the only hover on this page. */
        .member-row { transition: background 120ms ease; }
        .member-row:hover { background: var(--surface-page); }

        /* ── Filter bar container ───────────────────────────── */
        .filter-bar {
          padding-top: 14px;
          padding-bottom: 14px;
          border-bottom: 1px solid var(--border-default);
        }
        .filter-bar__header {
          margin-bottom: 10px;
        }
        .filter-bar__title {
          font-size: 10px;
          font-weight: 700;
          text-transform: uppercase;
          letter-spacing: 0.08em;
          color: var(--text-tertiary);
        }

        /* ── Individual filter chip ─────────────────────────── */
        .filter-chip {
          display: inline-flex;
          align-items: center;
          height: 36px;
          padding: 0 6px 0 12px;
          border-radius: 8px;
          border: 1.5px solid var(--border-default);
          background: var(--surface-page);
          gap: 0;
          transition: border-color 0.12s ease, background 0.12s ease;
        }
        .filter-chip--active {
          border-color: var(--navy);
          background: color-mix(in srgb, var(--navy) 7%, transparent);
        }

        /* Label inside chip */
        .filter-chip__label {
          font-size: 10px;
          font-weight: 700;
          text-transform: uppercase;
          letter-spacing: 0.08em;
          color: var(--text-tertiary);
          white-space: nowrap;
          margin-right: 6px;
          pointer-events: none;
          user-select: none;
        }
        .filter-chip--active .filter-chip__label {
          color: var(--navy);
        }

        /* × clear button */
        .filter-chip__clear {
          width: 22px !important;
          height: 22px !important;
          font-size: 14px !important;
          flex-shrink: 0;
          margin-left: 2px;
          color: var(--navy) !important;
          opacity: 0.7;
        }
        .filter-chip__clear:hover { opacity: 1; }

        /* Select inside chip — borderless, transparent */
        .filter-chip__select {
          height: 24px;
          border: none !important;
          background: transparent !important;
          box-shadow: none !important;
          outline: none !important;
          font-size: 12px;
          font-weight: 400;
          color: var(--text-secondary);
          padding: 0 24px 0 2px;
          min-width: 110px;
          cursor: pointer;
        }
        .filter-chip__select--active {
          font-weight: 600;
          color: var(--navy);
        }
      `}</style>
    </div>
  );
}