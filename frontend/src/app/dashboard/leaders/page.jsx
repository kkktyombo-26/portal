'use client';
import { useState, useEffect, useCallback } from 'react';
import { useAuth } from '../../../hooks/useAuth';
import { userApi } from '../../../lib/api';
import PageHeader from '../../../components/ui/PageHeader';
import Modal from '../../../components/ui/Modal';
import Toast from '../../../components/ui/Toast';
import RoleBadge from '../../../components/ui/RoleBadge';
import RoleAccess from '../../../components/ui/RoleAccess';
import { ROLE_LABELS, DEPARTMENT_LABELS, roleLabel } from '../../../lib/permissions';

const pick = (map, key, lang) => map[key]?.[lang === 'sw' ? 'sw' : 'en'] ?? map[key]?.en ?? key;

function Avatar({ src, name }) {
  const [failedSrc, setFailedSrc] = useState(null);
  const box = { width: 44, height: 44, borderRadius: '50%', flexShrink: 0 };
  if (src && failedSrc !== src) {
    return <img src={src} alt="" onError={() => setFailedSrc(src)} style={{ ...box, objectFit: 'cover' }} />;
  }
  const initials = (name || '?').split(' ').filter(Boolean).slice(0, 2).map(n => n[0]).join('').toUpperCase();
  return (
    <div className="avatar avatar-gold" aria-hidden="true" style={{ ...box, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 15, fontWeight: 700 }}>
      {initials}
    </div>
  );
}

export default function LeadersPage() {
  const { user, lang, access } = useAuth();
  const sw = lang === 'sw';
  const lc = sw ? 'sw' : 'en';
  const [people, setPeople] = useState([]);
  const [info, setInfo] = useState({ byUser: {}, catalog: {} });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [edit, setEdit] = useState(null); // { person, role, department }
  const [removing, setRemoving] = useState(null); // { person, role, department, primary }
  const [saving, setSaving] = useState(false);
  const [toast, setToast] = useState(null);

  const notify = (msg, type = 'success') => {
    setToast({ msg, type });
    setTimeout(() => setToast(null), 3000);
  };

  const load = useCallback(async () => {
    try {
      const [res, roles] = await Promise.all([userApi.getAll(), userApi.getRoleAccess()]);
      setPeople(res.data?.data ?? []);
      setInfo(roles.data.data);
      setError('');
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (access.loaded && access.isSuperAdmin) load();
  }, [access.loaded, access.isSuperAdmin, load]);

  if (!access.loaded) return <div className="empty-state">…</div>;
  if (!access.isSuperAdmin) {
    return (
      <div className="empty-state">
        <p className="empty-state-title">{sw ? 'Hauna ruhusa' : 'No access'}</p>
      </div>
    );
  }

  const isLeader = p => (p.role && p.role !== 'member') || info.byUser[p.id]?.roles.length > 0;

  // No search: leaders only. Searching looks through everyone, so a member can be appointed.
  const q = search.trim().toLowerCase();
  const shown = people.filter(p => (q ? p.full_name?.toLowerCase().includes(q) : isLeader(p)));

  // One section per main role, in the order ROLE_LABELS defines them.
  const groups = Object.keys(ROLE_LABELS)
    .map(role => [role, shown.filter(p => (p.role || 'member') === role)])
    .filter(([, list]) => list.length);

  const run = async (action, done, message) => {
    try {
      setSaving(true);
      await action();
      done(null);
      notify(message);
      load();
    } catch (e) {
      notify(e.message, 'error');
    } finally {
      setSaving(false);
    }
  };

  const save = () => {
    const { person, role, department } = edit;
    run(() => userApi.update(person.id, { role, department: role === 'admin' ? department : null }),
      setEdit, sw ? 'Cheo kimebadilishwa' : 'Role changed');
  };

  const remove = () => {
    const { person, role, department, primary } = removing;
    run(() => primary
      ? userApi.update(person.id, { role: 'member', department: null })
      : userApi.removeRole(person.id, role, department),
    setRemoving, sw ? 'Cheo kimeondolewa' : 'Role removed');
  };

  const unchanged = edit && edit.role === (edit.person.role || 'member')
    && (edit.role !== 'admin' || edit.department === (edit.person.department || ''));

  return (
    <div>
      <PageHeader
        breadcrumb={sw ? 'Watu' : 'People'}
        title={sw ? 'Viongozi' : 'Leaders'}
        subtitle={`${people.filter(isLeader).length} ${sw ? 'viongozi' : 'leaders'}`}
      />

      <div style={{ padding: '20px clamp(18px, 4vw, 40px)' }}>
        <input
          className="input"
          value={search}
          onChange={e => setSearch(e.target.value)}
          aria-label={sw ? 'Tafuta kwa jina' : 'Search by name'}
          placeholder={sw ? 'Tafuta msharika ili umpe cheo…' : 'Search any member to give them a role…'}
        />

        {error && <div className="banner banner-danger" style={{ marginTop: 16 }}>{error}</div>}
        {loading && <p className="empty-state-body">…</p>}
        {!loading && !error && !groups.length && (
          <p className="empty-state-body">{sw ? 'Hakuna aliyepatikana.' : 'No one found.'}</p>
        )}

        {groups.map(([role, list]) => (
          <section key={role} style={{ marginTop: 28 }}>
            <h2 className="text-sm font-bold" style={{ color: 'var(--navy)', margin: 0, paddingBottom: 8, borderBottom: '2px solid var(--navy)' }}>
              {pick(ROLE_LABELS, role, lang)} ({list.length})
            </h2>
            {list.map(p => {
              const isSelf = Number(p.id) === Number(user?.id);
              const held = info.byUser[p.id];
              const roles = held
                ? [{ role: p.role, department: p.department, primary: true }, ...held.roles].filter(r => r.role && r.role !== 'member')
                : [];
              return (
                <div key={p.id} style={{ padding: '12px 0', borderBottom: '1px solid var(--border-subtle)' }}>
                  <div className="flex items-center justify-between" style={{ gap: 12 }}>
                    <div className="flex items-center gap-3" style={{ minWidth: 0 }}>
                      <Avatar src={p.profile_photo_url} name={p.full_name} />
                      <div style={{ minWidth: 0 }}>
                        <p className="text-sm font-semibold" style={{ margin: 0, color: 'var(--text-primary)' }}>{p.full_name}</p>
                        <div className="flex items-center gap-2" style={{ flexWrap: 'wrap', marginTop: 3 }}>
                          <RoleBadge role={p.role} lang={lang} />
                          <span className="text-xs" style={{ color: 'var(--text-tertiary)' }}>
                            {[p.department && pick(DEPARTMENT_LABELS, p.department, lang), p.jumuiya, p.phone].filter(Boolean).join(', ')}
                          </span>
                        </div>
                      </div>
                    </div>
                    <button
                      className="btn btn-secondary btn-sm"
                      disabled={isSelf}
                      title={isSelf ? (sw ? 'Huwezi kubadili cheo chako' : 'You cannot change your own role') : undefined}
                      onClick={() => setEdit({ person: p, role: p.role || 'member', department: p.department || '' })}
                    >
                      {isSelf ? (sw ? 'Wewe' : 'You') : (sw ? 'Badili cheo' : 'Change role')}
                    </button>
                  </div>

                  {roles.length > 0 && (
                    <details style={{ marginTop: 8 }}>
                      <summary className="text-xs font-semibold" style={{ cursor: 'pointer', color: 'var(--navy)' }}>
                        {sw ? 'Vyeo na ruhusa' : 'Roles and permissions'}
                      </summary>
                      {roles.map(r => (
                        <div key={`${r.role}:${r.department || ''}`} className="flex items-center justify-between" style={{ gap: 12, marginTop: 8 }}>
                          <span className="text-sm">
                            {roleLabel(r, lc)} ({r.primary ? (sw ? 'cheo kikuu' : 'main role') : (sw ? 'cheo cha ziada' : 'extra role')})
                          </span>
                          {!isSelf && (
                            <button className="btn btn-secondary btn-sm" onClick={() => setRemoving({ person: p, ...r })}>
                              {sw ? 'Ondoa cheo' : 'Remove role'}
                            </button>
                          )}
                        </div>
                      ))}
                      <p className="text-xs font-semibold" style={{ margin: '12px 0 0' }}>
                        {sw ? 'Anachoweza kufanya (vyeo vyote)' : 'What they can do (all roles combined)'}
                      </p>
                      <RoleAccess grant={held.access} lang={lang} />
                    </details>
                  )}
                </div>
              );
            })}
          </section>
        ))}
      </div>

      <Modal isOpen={!!edit} onClose={() => setEdit(null)} title={edit?.person.full_name}>
        {edit && (
          <>
            <label className="form-label">{sw ? 'Cheo kikuu' : 'Main role'}</label>
            <select className="select" value={edit.role} onChange={e => setEdit({ ...edit, role: e.target.value, department: '' })}>
              {Object.keys(ROLE_LABELS).map(r => <option key={r} value={r}>{pick(ROLE_LABELS, r, lang)}</option>)}
            </select>

            {edit.role === 'admin' && (
              <>
                <label className="form-label" style={{ marginTop: 12 }}>{sw ? 'Idara' : 'Department'}</label>
                <select className="select" value={edit.department} onChange={e => setEdit({ ...edit, department: e.target.value })}>
                  <option value="">{sw ? 'Chagua idara' : 'Select department'}</option>
                  {Object.keys(DEPARTMENT_LABELS).map(d => <option key={d} value={d}>{pick(DEPARTMENT_LABELS, d, lang)}</option>)}
                </select>
              </>
            )}

            {(edit.role !== 'admin' || edit.department) && (
              <>
                <p className="text-xs font-semibold" style={{ margin: '14px 0 0' }}>
                  {sw ? 'Cheo hiki kinaruhusu' : 'This role allows'}
                </p>
                <RoleAccess grant={info.catalog[edit.role === 'admin' ? `admin:${edit.department}` : edit.role]} lang={lang} />
              </>
            )}

            {edit.role === 'super_admin' && edit.person.role !== 'super_admin' && (
              <p className="text-xs" style={{ color: 'var(--danger)' }}>
                {sw ? 'Mtu huyu atapata ruhusa zote.' : 'This person will get full access, including changing roles.'}
              </p>
            )}

            <div className="flex gap-2 justify-end" style={{ marginTop: 20 }}>
              <button className="btn btn-secondary" onClick={() => setEdit(null)}>{sw ? 'Ghairi' : 'Cancel'}</button>
              <button className="btn btn-primary" onClick={save} disabled={saving || unchanged || (edit.role === 'admin' && !edit.department)}>
                {saving ? '…' : (sw ? 'Badili cheo' : 'Change role')}
              </button>
            </div>
          </>
        )}
      </Modal>

      <Modal isOpen={!!removing} onClose={() => setRemoving(null)} title={removing?.person.full_name}>
        {removing && (
          <>
            <p className="text-sm">
              {sw ? 'Ondoa cheo cha ' : 'Remove the role '}<strong>{roleLabel(removing, lc)}</strong>?
            </p>
            <p className="text-xs">
              {removing.primary
                ? (sw ? 'Cheo kikuu kitakuwa Msharika. Vyeo vya ziada vitabaki.' : 'Their main role becomes Member. Any extra roles stay.')
                : (sw ? 'Vyeo vingine vitabaki.' : 'Their other roles stay.')}
            </p>
            <div className="flex gap-2 justify-end" style={{ marginTop: 20 }}>
              <button className="btn btn-secondary" onClick={() => setRemoving(null)}>{sw ? 'Ghairi' : 'Cancel'}</button>
              <button className="btn btn-primary" onClick={remove} disabled={saving}>
                {saving ? '…' : (sw ? 'Ondoa cheo' : 'Remove role')}
              </button>
            </div>
          </>
        )}
      </Modal>

      <Toast toast={toast} />
    </div>
  );
}