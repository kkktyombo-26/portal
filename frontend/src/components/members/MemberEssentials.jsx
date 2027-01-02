'use client';

import { JUMUIYA_LIST } from '../../lib/constants';

// Same card, labels and order as "Taarifa Muhimu" on ProfilePage.

const MARITAL = [
  ['Ameoa', 'Ameoa', 'Married (man)'], ['Ameolewa', 'Ameolewa', 'Married (woman)'],
  ['Hajaoa', 'Hajaoa', 'Single (man)'], ['Hajaolewa', 'Hajaolewa', 'Single (woman)'],
  ['Mjane', 'Mjane', 'Widowed (Mjane)'], ['Mgane', 'Mgane', 'Widowed (Mgane)'],
  ['Talikiwa', 'Talikiwa', 'Divorced'], ['Tengana', 'Tengana', 'Separated'],
  ['Anaishi na mtu', 'Anaishi na mtu', 'Living with partner'],
];

const grid = {
  display: 'grid',
  gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))',
  gap: '1rem',
};

function Field({ id, label, hint, error, children }) {
  return (
    <div className="form-group">
      <label className="form-label" htmlFor={id}>{label}</label>
      {children}
      {hint && <p className="form-hint">{hint}</p>}
      {error && <p className="form-error">{error}</p>}
    </div>
  );
}

export default function MemberEssentials({ form, set, errors, lang }) {
  const L = (sw, en) => (lang === 'sw' ? sw : en);
  const student = Boolean(form.is_student);

  const done = [
    form.ahadi_number, form.marital_status, form.jumuiya,
    form.elder_name.trim(), form.is_baptized, form.is_confirmed,
  ].filter(Boolean).length;

  const text = (key, label, props = {}, hint) => (
    <Field id={`m-${key}`} label={label} hint={hint} error={errors[key]}>
      <input id={`m-${key}`} className="input" value={form[key]}
        onChange={e => set(key, e.target.value)} {...props} />
    </Field>
  );

  const select = (key, label, options) => (
    <Field id={`m-${key}`} label={label} error={errors[key]}>
      <select id={`m-${key}`} className="select" value={form[key]}
        onChange={e => set(key, e.target.value)}>
        <option value="">{L('Chagua', 'Select')}</option>
        {options.map(([v, sw, en]) => <option key={v} value={v}>{L(sw, en)}</option>)}
      </select>
    </Field>
  );

  const yesNo = [['yes', 'Ndio', 'Yes'], ['no', 'Hapana', 'No']];

  return (
    <section className="card">
      <div className="card-header">
        <div style={{ minWidth: 0 }}>
          <div className="card-title">{L('Taarifa Muhimu', 'Essential information')}</div>
          <div className="card-subtitle">
            {L('Taarifa za daftari la usharika.', 'Details for the parish register.')}
          </div>
        </div>
        <span className={`badge ${done === 6 ? 'badge-success' : 'badge-gold'}`} style={{ flexShrink: 0 }}>
          {done}/6 {L('zimekamilika', 'complete')}
        </span>
      </div>

      <div className="card-body">
        <div className="progress-bar" style={{ marginBottom: '1.5rem' }}>
          <div className={`progress-fill ${done === 6 ? 'success' : ''}`} style={{ width: `${(done / 6) * 100}%` }} />
        </div>

        <div style={grid}>
          <div className="field-row" style={{ gridColumn: '1 / -1' }}>
            <input id="m-is_student" type="checkbox" className="checkbox"
              checked={student} onChange={e => set('is_student', e.target.checked)} />
            <label htmlFor="m-is_student">{L('Ni mwanafunzi', 'This member is a student')}</label>
          </div>
          {student && text('school_name', L('Shule / Chuo', 'School or college'))}
          {student && text('student_until', L('Mwanafunzi hadi (hiari)', 'Student until (optional)'), { type: 'date' })}

          {text('full_name', L('Jina kamili *', 'Full name *'))}
          {text('phone', L('Simu', 'Phone'), { type: 'tel', placeholder: '+255 700 000 000' })}
       {text('ahadi_number', L('Namba ya Ahadi', 'Pledge number'), {
  inputMode: 'numeric',
  onChange: e => set('ahadi_number', e.target.value.replace(/[^0-9]/g, '').slice(0, 32)),
})}
          {select('marital_status', L('Hali ya Ndoa', 'Marital status'), MARITAL)}
          {select('jumuiya', 'Jumuiya', JUMUIYA_LIST.map(j => [j, j, j]))}
          {text('elder_name', L('Mzee wa Kanisa', 'Church elder'))}
          {text('elder_phone', L('Simu ya Mzee', "Elder's phone"), { type: 'tel' })}
          {select('is_baptized', L('Ubatizo', 'Baptised'), yesNo)}
          {select('is_confirmed', L('Kipaimara', 'Confirmed'), yesNo)}
        </div>
      </div>
    </section>
  );
}

// The "Taarifa za Ziada" header and pill tabs, as on ProfilePage.
export function AdditionalHeader({ lang, open, onToggle, tabs, active, onSelect }) {
  const L = (sw, en) => (lang === 'sw' ? sw : en);
  const current = tabs.find(t => t.key === active);

  return (
    <>
      <div>
        <button type="button" onClick={onToggle} aria-expanded={open}
          style={{
            width: '100%', display: 'flex', alignItems: 'center', gap: '1rem',
            justifyContent: 'space-between', textAlign: 'left',
            background: 'none', border: 'none', cursor: 'pointer', padding: '0.5rem 0',
          }}>
          <span>
            <span className="font-display" style={{ display: 'block', fontSize: '1.0625rem', fontWeight: 600, color: 'var(--text-primary)' }}>
              {L('Taarifa za Ziada', 'Additional information')}
            </span>
            <span style={{ display: 'block', fontSize: '0.8125rem', color: 'var(--text-tertiary)' }}>
              {L('Hiari. Unaweza kukamilisha wakati wowote.', 'Optional. You can complete these any time.')}
            </span>
          </span>
          <span className="btn btn-secondary btn-sm" style={{ flexShrink: 0, pointerEvents: 'none' }}>
            {open ? L('Funga', 'Close') : L('Fungua', 'Open')}
          </span>
        </button>
        <hr className="divider" />
      </div>

      {open && (
        <>
          <div className="tabs-pill" style={{ overflowX: 'auto', scrollbarWidth: 'none' }}>
            {tabs.map(t => (
              <button key={t.key} type="button" onClick={() => onSelect(t.key)}
                className={`tab-pill ${active === t.key ? 'active' : ''}`}>
                {t.short}
              </button>
            ))}
          </div>
          <div className="divider-label">{current?.label}</div>
        </>
      )}
    </>
  );
}