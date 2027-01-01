'use client';

import { useMemo, useState } from 'react';

const yes = (v) => v === 1 || v === true || v === '1';
const no = (v) => v === 0 || v === false || v === '0';

const ageOf = (dob) => {
  if (!dob) return null;
  const b = new Date(dob);
  const t = new Date();
  const beforeBirthday =
    t.getMonth() < b.getMonth() || (t.getMonth() === b.getMonth() && t.getDate() < b.getDate());
  return t.getFullYear() - b.getFullYear() - (beforeBirthday ? 1 : 0);
};

// option = [value, English, Swahili, test]
const is = (key, ...values) => (m) => values.includes(m[key]);
const answer = (key) => [
  ['yes', 'Yes', 'Ndiyo', (m) => yes(m[key])],
  ['no', 'No', 'Hapana', (m) => no(m[key])],
  ['blank', 'Not answered', 'Haijajibiwa', (m) => !yes(m[key]) && !no(m[key])],
];
const ages = (value, en, sw, min, max) => [
  value, en, sw,
  (m) => { const a = ageOf(m.date_of_birth); return a !== null && a >= min && a <= max; },
];

const GROUPS = [
  { key: 'gender', en: 'Gender', sw: 'Jinsia', options: [
    ['m', 'Male', 'Mwanaume', is('gender', 'Male')],
    ['f', 'Female', 'Mwanamke', is('gender', 'Female')],
  ] },
  { key: 'is_student', en: 'Student', sw: 'Mwanafunzi', options: [
  ['yes', 'Students', 'Wanafunzi', (m) => yes(m.is_student)],
  ['no', 'Non-students', 'Si wanafunzi', (m) => !yes(m.is_student)],
] },
  { key: 'jumuiya', en: 'Jumuiya', sw: 'Jumuiya', select: true },
  { key: 'ministries', en: 'Ministry', sw: 'Huduma', select: true },
  { key: 'occupation', en: 'Occupation', sw: 'Kazi', select: true },
  { key: 'is_baptized', en: 'Baptized', sw: 'Amebatizwa', options: answer('is_baptized') },
  { key: 'is_confirmed', en: 'Confirmed', sw: 'Amepata kipaimara', options: answer('is_confirmed') },
  { key: 'takes_communion', en: 'Takes communion', sw: 'Anashiriki meza ya Bwana', options: answer('takes_communion') },
  { key: 'marital_status', en: 'Marital status', sw: 'Hali ya ndoa', options: [
    ['single', 'Single', 'Hajaoa / Hajaolewa', is('marital_status', 'Hajaoa', 'Hajaolewa')],
    ['married', 'Married', 'Ameoa / Ameolewa', is('marital_status', 'Ameoa', 'Ameolewa')],
    ['widowed', 'Widowed', 'Mjane / Mgane', is('marital_status', 'Mjane', 'Mgane')],
    ['divorced', 'Divorced', 'Talikiwa', is('marital_status', 'Talikiwa')],
    ['separated', 'Separated', 'Tengana', is('marital_status', 'Tengana')],
    ['partner', 'Living with partner', 'Anaishi na mtu', is('marital_status', 'Anaishi na mtu')],
  ] },
  { key: 'marriage_type', en: 'Marriage type', sw: 'Aina ya ndoa', options: [
    ['church', 'Christian', 'Kikristo', is('marriage_type', 'Kikristo')],
    ['other', 'Non-Christian', 'Si ya Kikristo', is('marriage_type', 'Siya Kikristo')],
  ] },
  { key: 'date_of_birth', en: 'Age', sw: 'Umri', options: [
    ages('child', 'Under 18', 'Chini ya 18', 0, 17),
    ages('youth', '18–35', '18–35', 18, 35),
    ages('adult', '36–59', '36–59', 36, 59),
    ages('elder', '60 and over', '60 na zaidi', 60, 200),
  ] },
  { key: 'willing_to_volunteer', en: 'Willing to volunteer', sw: 'Yuko tayari kujitolea', options: answer('willing_to_volunteer') },
];

/** Filters the list and returns everything <MemberFilters /> needs. */
export function useMemberFilters(members = [], ministries = [], lang = 'en') {
  const [selected, setSelected] = useState({}); // { groupKey: [values] }
  const t = (en, sw) => (lang === 'sw' ? sw : en);

  // A filter only appears if the server sent that column to this viewer.
  const groups = useMemo(() => GROUPS
    .filter((g) => members.some((m) => m[g.key] !== undefined))
    .map((g) => {
      if (!g.select) return g;
      const options = g.key === 'ministries'
        ? ministries.map((mn) => [String(mn.id), mn.name, mn.name,
            (m) => (m.ministries || []).some((x) => String(x.ministry_id) === String(mn.id))])
        : [...new Set(members.map((m) => m[g.key]).filter(Boolean))].sort()
            .map((v) => [v, v, v, is(g.key, v)]);
      return { ...g, options };
    })
    .filter((g) => g.options.length > 0), [members, ministries]);

  // Within one group: any choice matches. Across groups: all must match.
  const filtered = useMemo(() => members.filter((m) => groups.every((g) => {
    const picked = selected[g.key];
    if (!picked?.length) return true;
    return g.options.some(([v, , , test]) => picked.includes(v) && test(m));
  })), [members, groups, selected]);

  const toggle = (key, value) => setSelected((s) => {
    const current = s[key] || [];
    return { ...s, [key]: current.includes(value) ? current.filter((v) => v !== value) : [...current, value] };
  });

  const choose = (key, value) => setSelected((s) => ({ ...s, [key]: value ? [value] : [] }));

  return { filtered, groups, selected, toggle, choose, clear: () => setSelected({}), t, total: members.length };
}

export default function MemberFilters({ shown, groups, selected, toggle, choose, clear, t, total }) {
  const [open, setOpen] = useState(false);

  const active = groups.flatMap((g) => g.options
    .filter(([v]) => selected[g.key]?.includes(v))
    .map(([v, en, sw]) => ({ key: g.key, v, label: `${t(g.en, g.sw)}: ${t(en, sw)}` })));

  return (
    <section className="mf">
      <div className="bar">
        <button type="button" className="chip" aria-expanded={open} onClick={() => setOpen(!open)}>
          {t('Filters', 'Vichujio')}{active.length > 0 && ` (${active.length})`}
        </button>
        <p aria-live="polite">
          {t(`Showing ${shown} of ${total} members`, `Washarika ${shown} kati ya ${total}`)}
        </p>
      </div>

      {active.length > 0 && (
        <div className="row">
          {active.map((a) => (
            <button type="button" key={a.key + a.v} className="chip on" onClick={() => toggle(a.key, a.v)}>
              {a.label} <span aria-hidden="true">×</span>
            </button>
          ))}
          <button type="button" className="link" onClick={clear}>{t('Clear all', 'Futa vyote')}</button>
        </div>
      )}

      {open && (
        <div className="panel">
          {groups.map((g) => (
            <fieldset key={g.key}>
              <legend>{t(g.en, g.sw)}</legend>
              {g.select ? (
                <div className="row">
                  <select aria-label={t(g.en, g.sw)} value={selected[g.key]?.[0] || ''} onChange={(e) => choose(g.key, e.target.value)}>
                    <option value="">{t('All', 'Zote')}</option>
                    {g.options.map(([v, en, sw]) => <option key={v} value={v}>{t(en, sw)}</option>)}
                  </select>
                </div>
              ) : (
              <div className="row">
                {g.options.map(([v, en, sw]) => {
                  const on = !!selected[g.key]?.includes(v);
                  return (
                    <button type="button" key={v} className={on ? 'chip on' : 'chip'} aria-pressed={on} onClick={() => toggle(g.key, v)}>
                      {t(en, sw)}
                    </button>
                  );
                })}
              </div>
              )}
            </fieldset>
          ))}
        </div>
      )}

      <style jsx>{`
        .mf { padding: 4px 0 12px; }
        .bar { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 8px; }
        p { margin: 0; font-size: 14px; opacity: 0.7; }
        .row { display: flex; flex-wrap: wrap; gap: 8px; }
        .mf > .row { margin-top: 12px; align-items: center; }
        .chip { min-height: 40px; padding: 0 14px; font: inherit; font-size: 14px; color: inherit;
          background: transparent; border: 1px solid var(--border-default, #ccc); border-radius: 20px; cursor: pointer; }
        .chip.on { background: var(--navy, #1f2a52); border-color: var(--navy, #1f2a52); color: #fff; }
        .link { background: none; border: 0; color: inherit; font: inherit; font-size: 14px; text-decoration: underline; cursor: pointer; }
        select { width: 100%; min-height: 40px; padding: 0 10px; font: inherit; font-size: 14px; color: inherit;
          background: var(--surface-page, transparent); border: 1px solid var(--border-default, #ccc); border-radius: 8px; }
        button:focus-visible, select:focus-visible { outline: 2px solid var(--gold, #b8902f); outline-offset: 2px; }
        .panel { display: grid; grid-template-columns: repeat(auto-fit, minmax(240px, 1fr)); gap: 0 24px; margin-top: 12px; }
        fieldset { border: 0; border-top: 1px solid var(--border-default, #ddd); margin: 0; padding: 12px 0 16px; min-width: 0; }
        legend { float: left; width: 100%; margin-bottom: 8px; font-size: 14px; font-weight: 600; }
        legend + .row { clear: both; }
      `}</style>
    </section>
  );
}