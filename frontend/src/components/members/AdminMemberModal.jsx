'use client';

import { useState, useRef, useEffect, useCallback } from 'react';
import { authApi, groupApi } from '../../lib/api';
import * as XLSX from 'xlsx';
import { JUMUIYA_LIST } from '../../lib/constants';
import { useAuth } from '../../hooks/useAuth';
import { ROLE_LABELS, DEPARTMENT_LABELS } from '../../lib/permissions';

/* ─── Visual language (BSS-KKKT-2026-064) ─────────────────────────────────────
 * Carried across from the landing page (059), the dashboard (060), the sidebar
 * (061), the register (062) and the shared components (063). A wizard is a
 * WORKING SURFACE — nine steps of typing — so the fields stay light. The dark
 * is spent on the chrome: the header band, which is what the rest of the app
 * now does at the top of every screen.
 *
 * ⚠ ONE STEP PER FIELD IS WHAT "EMPTY" LOOKS LIKE. Step 3 (Work) asks for
 *   Occupation and nothing else. Step 4 (Residence) asks for Jumuiya and
 *   nothing else. A 600px modal with nine dots across the top, a heading, a
 *   subheading and one text box is the same complaint that started this
 *   series. Merging Work + Residence + Spiritual into one step would take the
 *   wizard from nine to seven and give each screen something to hold — and
 *   because STEP is derived from WIZARD_STEPS it is safe to do. Left alone:
 *   how many questions to put in front of the Katibu at once is the parish's
 *   call, not a styling decision. Flagged, not done.
 * ──────────────────────────────────────────────────────────────────────────── */

// ── Icons ──────────────────────────────────────────────────────────────────
const Icon = ({ path, size = 16, className = '' }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none"
    stroke="currentColor" strokeWidth={1.8} strokeLinecap="round"
    strokeLinejoin="round" className={className}>
    <path d={path} />
  </svg>
);
const ICONS = {
  x:          'M18 6L6 18M6 6l12 12',
  check:      'M20 6L9 17l-5-5',
  copy:       'M8 4H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8l-4-4H8zM14 2v6h6',
  eye:        'M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8zM12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z',
  eyeOff:     'M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24M1 1l22 22',
  upload:     'M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M17 8l-5-5-5 5M12 3v12',
  download:   'M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3',
  user:       'M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2M12 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8z',
  users:      'M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2M23 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75',
  alert:      'M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0zM12 9v4M12 17h.01',
  trash:      'M3 6h18M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2',
  plus:       'M12 5v14M5 12h14',
  chevronR:   'M9 18l6-6-6-6',
  chevronL:   'M15 18l-6-6 6-6',
  heart:      'M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z',
  briefcase:  'M20 7H4a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2zM16 7V5a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v2',
  mapPin:     'M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0zM12 7a3 3 0 1 0 0 6 3 3 0 0 0 0-6z',
  baby:       'M9 12h6M9 16h6M3 8h18M5 8V6a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v2M5 8l1 12a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2L19 8',
  key:        'M21 2l-2 2m-7.61 7.61a5.5 5.5 0 1 1-7.778 7.778 5.5 5.5 0 0 1 7.777-7.777zm0 0L15.5 7.5m0 0l3 3L22 7l-3-3m-3.5 3.5L19 4',
  hash:       'M4 9h16M4 15h16M10 3L8 21M16 3l-2 18',
};

// ── Shared primitives ──────────────────────────────────────────────────────
function Field({ label, error, hint, children, className = '' }) {
  return (
    <div className={`form-group ${className}`}>
      {label && <label className="form-label">{label}</label>}
      {children}
      {hint  && <p className="form-hint">{hint}</p>}
      {error && <p className="form-error">{error}</p>}
    </div>
  );
}
function TextInput({ className = '', ...props }) {
  return <input className={`input ${className}`} {...props} />;
}
function SelectInput({ children, ...props }) {
  return <select className="select" {...props}>{children}</select>;
}

// ── Step progress bar ──────────────────────────────────────────────────────
/**
 * The step indicator.
 *
 * ⚠ THESE WERE NINE BUTTONS WITH NOTHING BEHIND THEM.
 *
 *   Each step rendered `<button type="button" disabled={i > current}>` and no
 *   onClick. Steps at or before the current one were therefore ENABLED,
 *   focusable buttons that did nothing when pressed — so anyone reaching this
 *   form by keyboard tabbed through up to nine dead controls before arriving
 *   at the first field, and a screen reader announced each as an actionable
 *   button. Clicking one did nothing at all.
 *
 *   They are not controls, so they are not buttons. The list is marked up as
 *   a list with aria-current on the step in progress, which is what the step
 *   indicator actually is.
 *
 *   If going back by clicking a completed step is wanted, that is a real
 *   feature and wants a real onClick — `onJump` below is where it goes. It is
 *   deliberately not wired: jumping backwards past a validation gate is a
 *   decision about the flow, not a styling choice.
 */
function StepBar({ steps, current }) {
  return (
    <div className="px-6 py-4 border-b border-subtle">
      <ol className="flex items-center justify-between mb-2" style={{ listStyle: 'none', margin: 0, padding: 0 }}>
        {steps.map((s, i) => {
          const done    = i < current;
          const here    = i === current;
          return (
            <li
              key={i}
              aria-current={here ? 'step' : undefined}
              className="flex flex-col items-center gap-1 flex-1"
            >
              <div
                className="w-7 h-7 rounded-full flex items-center justify-center text-xs font-semibold transition"
                style={{
                  background: done ? 'var(--gold)'
                            : here ? 'var(--navy)'
                                   : 'var(--border-subtle)',
                  color:      done ? 'var(--navy-dark)'
                            : here ? 'var(--text-inverse)'
                                   : 'var(--text-disabled)',
                  // ⚠ was ring-2 ring-offset-2, whose offset is painted in the
                  //   page background colour — a white halo on any ground that
                  //   is not white. A gold border needs no offset.
                  border: here ? '2px solid var(--gold)' : '2px solid transparent',
                  flexShrink: 0,
                }}
              >
                {done ? <Icon path={ICONS.check} size={13} /> : i + 1}
              </div>
              <span
                className="hidden sm:block text-[10px] font-medium leading-tight text-center transition"
                style={{
                  color: here ? 'var(--navy)'
                       : done ? 'var(--gold-dark)'
                              : 'var(--text-disabled)',
                }}
              >
                {s.short}
              </span>
            </li>
          );
        })}
      </ol>
      <div className="progress-bar mt-1">
        <div className="progress-fill" style={{ width: `${(current / (steps.length - 1)) * 100}%` }} />
      </div>
    </div>
  );
}

// ── Constants ──────────────────────────────────────────────────────────────
const EMPTY_FORM = {
  // Step 0 – Account basics
  full_name: '', email: '', phone: '', role: 'member', department: '',
  namba_ya_usharika: '', ahadi_number: '',
  is_student: false, school_name: '', student_until: '',
  // Step 1 – Personal
  gender: '', date_of_birth: '', place_of_birth: '',
  // Step 2 – Marital
  marital_status: '', spouse_name: '', spouse_phone: '',
  // Step 3 – Professional
  occupation: '',
  // Step 4 – Residence
  jumuiya: '',
  // Step 5 – Spiritual
  baptism_date: '', confirmation_date: '', takes_communion: '',
  // Step 6 – Dependants (array, separate state)
  // Step 7 – Password
  password: '', autoPassword: true,
};

const EMPTY_DEPENDANT = { full_name: '', date_of_birth: '', relationship: '' };

/**
 * Groups and ministries (BSS-KKKT-2026-031).
 *
 * ⚠ THESE ARE NOT DEPARTMENTS, AND CANNOT BE.
 *
 * The Department selector on step 0 exists only for role 'admin', and its
 * four values are PERMISSION KEYS: config/permissions.js builds `admin:fedha`
 * and looks it up in MATRIX. Put 'Kwaya Kuu' in that box and two things
 * happen — routes/auth.js rejects it outright with
 * body('department').isIn(DEPARTMENT_LIST), and if it somehow got past,
 * keyFor() would find no MATRIX['admin:kwaya_kuu'] and return null, which
 * denies the account everything. A ministry is not a committee of the church
 * council and must not be typed as one.
 *
 * Where they belong is `groups` — migration BSS-KKKT-2026-005 folded the
 * ministries and committees catalogues into one table, with group_members
 * carrying role_in_group for the office a person holds there.
 */
const EMPTY_GROUP = { group_id: '', role_in_group: 'Mwanachama' };

/**
 * The offices a group fills, as the parish writes them.
 *
 * A fixed list rather than a free box: 'Katibu', 'katibu' and 'KATIBU MSDZ'
 * are three different strings to a database and one office to a person, and
 * nothing can be counted once they diverge. Msdz / Msaidizi is written out
 * in full here for the same reason.
 */
const GROUP_OFFICES = [
  'Mwenyekiti',
  'Mwenyekiti Msaidizi',
  'Katibu',
  'Katibu Msaidizi',
  'Mhazini',
  'Mhazini Msaidizi',
  'Mwanachama',
];

/**
 * The four group types this step is about.
 *
 * groups.type also allows 'jumuiya' and 'vingine'. Jumuiya is left out
 * because it is already asked for by name on the Residence step, and
 * because the server agrees: syncMemberGroups treats exactly
 * huduma | kwaya | idara | kamati as the ministry set and refuses the rest
 * as "non-spiritual". Asked for by ?types= so the filtering is the
 * server's, not a guess made after the fact.
 */
const GROUP_TYPE_LABELS = {
  idara:  'Umoja / Idara',
  kwaya:  'Kwaya',
  huduma: 'Huduma',
  kamati: 'Kamati',
};
const GROUP_TYPE_ORDER = ['idara', 'kwaya', 'huduma', 'kamati'];
const GROUP_TYPES_QUERY = GROUP_TYPE_ORDER.join(',');

/** GET /api/groups answers { success, data: rows }; this keeps what the form
 *  needs. A row whose type is not one of the four is dropped rather than
 *  filed under a heading it does not belong to. */
function normaliseGroups(payload) {
  const rows =
    (Array.isArray(payload) && payload) ||
    payload?.data ||
    payload?.groups ||
    [];
  return (Array.isArray(rows) ? rows : [])
    .filter(g => g && g.id != null && !g.is_archived && GROUP_TYPE_LABELS[g.type])
    .map(g => ({
      id:   g.id,
      name: g.name_sw || g.name || `#${g.id}`,
      type: g.type,
    }));
}

/**
 * Additional roles (BSS-KKKT-2026-027).
 *
 * `role` + `department` on step 0 is the PRIMARY role. These are the others:
 * the Mweka Hazina who is also a Mzee wa Kanisa, the Katibu Msaidizi who also
 * runs a jumuiya. They are written to user_roles after the member exists.
 */
const EMPTY_EXTRA_ROLE = { role: '', department: '' };

/**
 * Mirrors canCombine() in config/permissions.js.
 *
 * ⚠ A COURTESY, NOT A RULE. The server refuses the same combination and is
 * the only thing that decides; this exists so the person assigning roles is
 * told at the point of choosing rather than after pressing Add.
 * If the two ever disagree, the server wins and this is the one to fix.
 */
function combinationProblem(roles) {
  const held = roles.filter(Boolean);
  if (held.length > 1 && held.includes('auditor')) {
    return 'The Auditor role cannot be combined with another role — an ' +
           'auditor reviews the work of others and must not also be able to ' +
           'change it.';
  }
  return null;
}

const WIZARD_STEPS = [
  { key: 'account',    short: 'Account',    label: 'Account basics',      icon: ICONS.user },
  { key: 'personal',   short: 'Personal',   label: 'Personal details',    icon: ICONS.user },
  { key: 'marital',    short: 'Marital',    label: 'Marital information', icon: ICONS.heart },
  { key: 'work',       short: 'Work',       label: 'Professional',        icon: ICONS.briefcase },
  { key: 'residence',  short: 'Residence',  label: 'Residence',           icon: ICONS.mapPin },
  { key: 'spiritual',  short: 'Spiritual',  label: 'Spiritual',           icon: ICONS.heart },
  { key: 'groups',     short: 'Groups',     label: 'Groups & ministries', icon: ICONS.users },
  { key: 'dependants', short: 'Dependants', label: 'Dependants',          icon: ICONS.baby },
  { key: 'password',   short: 'Password',   label: 'Password',            icon: ICONS.key },
];

/**
 * Step index by name.
 *
 * ⚠ The step checks were written as literals — `if (s === 7)` for the
 * password rules, with handleSingleSubmit calling validateStep(7). Inserting
 * Groups at 6 pushes Password to 8, and the only reason the rules kept
 * running is that BOTH literals were 7 and so happened to still agree with
 * each other. The rule had already stopped naming the password step: it now
 * named Dependants, and pressing Next there ran the password checks. Change
 * either number alone — or add one more step — and a short password stops
 * being checked at all with nothing to show for it. Derive, never count.
 */
const STEP = Object.fromEntries(WIZARD_STEPS.map((s, i) => [s.key, i]));
const LAST_STEP = WIZARD_STEPS.length - 1;

// ── Bulk: column map ───────────────────────────────────────────────────────
const COL_MAP = {
  // ── KKKT Excel (Swahili) ─────────────────────────────────────────────────
  'ahadi number':               'ahadi_number',
  'jina la msharika':           'full_name',
  'namba ya simu':              'phone',
  'gander':                     'gender',
  'marital status':             'marital_status',
    'student':                    'is_student',
  'is student':                 'is_student',
  'mwanafunzi':                 'is_student',
  'school':                     'school_name',
  'school name':                'school_name',
  'shule':                      'school_name',
  'student until':              'student_until',
  'kazi/ujuzi':                 'occupation',
  'kazi':                       'occupation',
  'ujuzi':                      'occupation',
  'jumuiya':                    'jumuiya',

  // ── Generic template (English) ───────────────────────────────────────────
  'full name':                  'full_name',
  'fullname':                   'full_name',
  'name':                       'full_name',
  'email':                      'email',
  'phone':                      'phone',
  'phone number':               'phone',
  'role':                       'role',
  'namba ya usharika':          'namba_ya_usharika',
  'membership number':          'namba_ya_usharika',
  'member number':              'namba_ya_usharika',
  'password':                   'password',
  'gender':                     'gender',
  'date of birth':              'date_of_birth',
  'dob':                        'date_of_birth',
  'place of birth':             'place_of_birth',
  'spouse name':                'spouse_name',
  'spouse phone':               'spouse_phone',
  'occupation':                 'occupation',
};

const VALID_ROLES = new Set(Object.keys(ROLE_LABELS));

/**
 * Every spelling of a role that resolves to a matrix key.
 *
 * The keys themselves ('group_leader'), and both labels the parish is shown in
 * the UI ('Group Leader', 'Kiongozi wa Jumuiya'), all folded the same way:
 * lowercased, with runs of spaces and hyphens turned into underscores.
 *
 * ⚠ THE SWAHILI MATTERS HERE. This parish works in Swahili and the register is
 *   kept in Swahili. A spreadsheet with "Mzee wa Kanisa" against a name is the
 *   likeliest thing to arrive, and matching only the English labels and the
 *   snake_case keys would reject the parish's own words for its own offices.
 *
 *   Built from ROLE_LABELS, so a role added to the matrix brings both of its
 *   spellings with it and this list never has to be edited.
 */
const foldRole = (v) => String(v ?? '').trim().toLowerCase().replace(/[\s-]+/g, '_');

const ROLE_LOOKUP = (() => {
  const map = new Map();
  for (const key of Object.keys(ROLE_LABELS)) {
    map.set(foldRole(key), key);
    for (const l of ['en', 'sw']) {
      const label = ROLE_LABELS[key]?.[l];
      if (label) map.set(foldRole(label), key);
    }
  }
  return map;
})();

const roleOptions = (lang) =>
  Object.keys(ROLE_LABELS).map(r => ({
    value: r,
    label: ROLE_LABELS[r]?.[lang === 'sw' ? 'sw' : 'en'] ?? ROLE_LABELS[r]?.en ?? r,
  }));

const departmentOptions = (lang) =>
  Object.keys(DEPARTMENT_LABELS).map(d => ({
    value: d,
    label: DEPARTMENT_LABELS[d]?.[lang === 'sw' ? 'sw' : 'en'] ?? DEPARTMENT_LABELS[d]?.en ?? d,
  }));

const isValidAhadi = (v) => {
  const t = String(v ?? '').trim();
  return /^[0-9]{1,32}$/.test(t) && !/^0+$/.test(t);
};

const MARITAL_VALUES = new Set([
  'Ameoa', 'Hajaoa', 'Ameolewa', 'Hajaolewa',
  'Mjane', 'Mgane', 'Talikiwa', 'Tengana', 'Anaishi na mtu',
]);
const MARITAL_ALIASES = {
  'talaka':          'Talikiwa',
  'divorced':        'Talikiwa',
  'separated':       'Tengana',
  'anaishi na mtu':  'Anaishi na mtu',
  'married':         'Ameoa',
  'single':          'Hajaoa',
};

const STUDENT_YES = new Set(['yes', 'ndio', 'ndiyo', 'true', '1', 'student', 'mwanafunzi']);
const STUDENT_NO  = new Set(['no', 'hapana', 'false']);

// ── Bulk: download template ────────────────────────────────────────────────
function downloadTemplate() {
  const headers = [
    'Full Name', 'Email', 'Phone', 'Ahadi Number', 'Role', 'Namba Ya Usharika', 'Password',
    'Gender', 'Date of Birth', 'Place of Birth',
    'Marital Status', 'Spouse Name', 'Spouse Phone',
    'Occupation', 'Student', 'School Name', 'Student Until',
    'Jumuiya',
  ];

  const hints = [
    'Required', 'Optional if phone/ahadi given', 'Optional if email given',
    'Plain number from the register e.g. 421', 'member (only a Super Admin may set another)',
    'e.g. U-001', 'Leave blank to auto-generate',
    'Male | Female', 'YYYY-MM-DD', '',
    'Ameoa | Ameolewa | Hajaoa | Hajaolewa | Mjane | Mgane | Talikiwa | Tengana | Anaishi na mtu',
    '', '',                                   // spouse name, spouse phone
    '',                                       // occupation
    'Optional: Yes | No', 'Optional, students only', 'Optional YYYY-MM-DD',
    '',                                       // jumuiya
  ];

  const example = [
    'Maria Joseph', 'maria@example.com', '+255700000001', '5', 'member', 'U-001', '',
    'Female', '1990-05-15', 'Dar es Salaam',
    'Ameolewa', 'Joseph Mwangi', '+255700000002',
    'Teacher',
    '', '', '',                               // student, school, until
    'Jumuiya ya Upendo',
  ];

  const ws = XLSX.utils.aoa_to_sheet([headers, hints, example]);
  ws['!cols'] = headers.map(h => ({ wch: Math.max(h.length + 4, 20) }));
  ws['!freeze'] = { xSplit: 0, ySplit: 2 };

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Members');
  XLSX.writeFile(wb, 'members_template.xlsx');
}

// ── Bulk: parse workbook ───────────────────────────────────────────────────
function parseWorkbook(arrayBuffer) {
  const wb = XLSX.read(arrayBuffer, { type: 'array', cellDates: true });
  const allUsers = [];

  for (const sheetName of wb.SheetNames) {
    const ws   = wb.Sheets[sheetName];
    const rows = XLSX.utils.sheet_to_json(ws, { header: 1, defval: '' });
    if (rows.length < 2) continue;

    let headerIdx = 0;
    for (let i = 0; i < Math.min(5, rows.length); i++) {
      const joined = rows[i].map(c => String(c).toLowerCase().trim()).join(' ');
      if (
        joined.includes('jina la msharika') ||
        joined.includes('ahadi number') ||
        joined.includes('full name') ||
        joined.includes('fullname')
      ) { headerIdx = i; break; }
    }

    const rawHeaders = rows[headerIdx].map(h => String(h).toLowerCase().trim());

    /**
     * Is the row under the headers the template's hints row?
     *
     * ⚠ This used to look at the EMAIL column alone. Delete that column from
     *   the template — which anyone importing a register of phone numbers
     *   would do — and emailColIdx is -1, isHintsRow is false, and the hints
     *   row is parsed as a member: full_name "Required", ahadi number "Plain
     *   number from the register e.g. 421".
     *
     *   It is caught downstream today (that ahadi fails isValidAhadi) but only
     *   by luck, and it is reported as a bad row rather than as the template's
     *   own instructions. Now it asks the whole row, against the phrases the
     *   template actually writes, so no single column has to survive.
     */
    const HINT_MARKERS = ['required', 'optional', 'leave blank', 'yyyy-mm-dd', 'only a super admin'];
    const nextRow = rows[headerIdx + 1] || [];
    const hintHits = nextRow.filter(c =>
      HINT_MARKERS.some(m => String(c).toLowerCase().includes(m))).length;
    const isHintsRow = hintHits >= 2;
    const dataStart = headerIdx + (isHintsRow ? 2 : 1);

    const fieldIndex = {};
    rawHeaders.forEach((h, i) => { if (COL_MAP[h]) fieldIndex[COL_MAP[h]] = i; });
    if (!('full_name' in fieldIndex)) continue;

    for (let r = dataStart; r < rows.length; r++) {
      const row = rows[r];
      if (row.every(c => c === '' || c === null || c === undefined)) continue;

      const firstCell = String(row[0] ?? '').trim().toUpperCase();
      if (['JENGO', 'UWAKILI', 'MFUKO WA ELIMU', 'MAENDELEO'].some(k => firstCell.includes(k))) continue;

      const user = {};
      for (const [field, idx] of Object.entries(fieldIndex)) {
        let val = row[idx];

        if (val instanceof Date) {
          val = `${val.getFullYear()}-${String(val.getMonth()+1).padStart(2,'0')}-${String(val.getDate()).padStart(2,'0')}`;
        }

        val = (val === null || val === undefined) ? '' : String(val).trim();
        if (!val || val === '0') continue;

        if (field === 'gender') {
          const g = val.toLowerCase();
          val = g === 'male' ? 'Male' : g === 'female' ? 'Female' : val;
        }

        if (field === 'marital_status') {
          const alias = MARITAL_ALIASES[val.toLowerCase()];
          if (alias) val = alias;
          else {
            const exact = [...MARITAL_VALUES].find(m => m.toLowerCase() === val.toLowerCase());
            if (exact) val = exact;
          }
        }
            if (field === 'is_student') {
          const v = val.toLowerCase();
          if (STUDENT_YES.has(v))     val = true;
          else if (STUDENT_NO.has(v)) val = false;
          else user._studentUnknown = true;   // reported by validateRows
        }
        user[field] = val;
      }

      /**
       * ⚠ AN UNRECOGNISED ROLE WAS SILENTLY DEMOTED TO 'member'.
       *
       *   The old code replaced anything VALID_ROLES did not hold with
       *   'member' and said nothing. VALID_ROLES holds the matrix's own
       *   snake_case keys, so a spreadsheet written the way a person writes —
       *   "Group Leader", "Mweka Hazina", "Super Admin" — matched none of
       *   them, became 'member', and the preview row then showed "✓ Ready".
       *
       *   Worse, validateRows could never report it: its check is
       *   `u.role !== 'member'`, and by then the role WAS 'member'. So the
       *   one guard meant to stop a non-super-admin assigning roles was
       *   blind to exactly the rows where the role had been thrown away.
       *
       *   Somebody importing a year of the register with an office against
       *   each name got a parish of plain members and a screen full of ticks.
       *
       *   Now: the key, the English label and the SWAHILI label all resolve —
       *   'group_leader', 'Group Leader' and 'Kiongozi wa Jumuiya' are one
       *   role. Anything still unknown is KEPT as typed and carried to
       *   validateRows, which reports it by name. A role nobody recognises is
       *   a question for the person uploading, not something to quietly decide
       *   for them.
       */
      const rawRole = String(user.role ?? '').trim();
      if (!rawRole) {
        user.role = 'member';
      } else {
        const resolved = ROLE_LOOKUP.get(foldRole(rawRole));
        if (resolved) {
          user.role = resolved;
        } else {
          user.role = rawRole;      // kept verbatim, for validateRows to name
          user._roleUnknown = true;
        }
      }

      user._sheet = sheetName;
      user._row   = r + 1;
      allUsers.push(user);
    }
  }

  if (allUsers.length === 0) throw new Error('No valid member rows found in spreadsheet.');
  return allUsers;
}

// ── Bulk: validate rows ────────────────────────────────────────────────────
function validateRows(rows, canAssignRoles) {
  const seenAhadi = new Map();

  return rows.map(u => {
    const errs = [];
    if (!u.full_name) errs.push('Missing name');
    if (!u.email && !u.phone && !u.ahadi_number)
      errs.push('Needs email, phone, or ahadi number');
    else if (u.email && !/\S+@\S+\.\S+/.test(u.email))
      errs.push('Invalid email');

    if (u._studentUnknown) {
      errs.push(`Student "${u.is_student}" should be Yes or No`);
    }

    if (u.ahadi_number) {
      if (!isValidAhadi(u.ahadi_number)) {
        errs.push(`Ahadi "${u.ahadi_number}" is not a plain number`);
      } else if (u.is_student !== true) {
        // Students share an adult's number, so only adults must be unique.
        const canon = String(u.ahadi_number).trim().replace(/^0+/, '');
        if (seenAhadi.has(canon)) {
          errs.push(`Ahadi ${canon} already used on row ${seenAhadi.get(canon)}`);
        } else {
          seenAhadi.set(canon, u._row);
        }
      }
    }

    if (u.marital_status && !MARITAL_VALUES.has(u.marital_status)) {
      errs.push(`Marital status "${u.marital_status}" is not recognised`);
    }

    // ⚠ Reported, not silently demoted — see the note in parseWorkbook. The
    //   row is held back so whoever uploaded can fix the spelling or clear
    //   the column, rather than discovering a parish of plain members later.
    if (u._roleUnknown) {
      errs.push(`Role "${u.role}" is not one of the parish's roles`);
    } else if (u.role && u.role !== 'member' && !canAssignRoles) {
      errs.push(`Only a Super Admin may assign the role "${u.role}"`);
    }

    return { ...u, _errors: errs };
  });
}

// ── BulkPreviewTable ───────────────────────────────────────────────────────
function BulkPreviewTable({ rows, onRemove }) {
  const sheetCounts = rows.reduce((acc, r) => {
    if (r._sheet) acc[r._sheet] = (acc[r._sheet] || 0) + 1;
    return acc;
  }, {});
  const sheetNames = Object.keys(sheetCounts);

  return (
    <div className="card overflow-hidden">
      <div className="overflow-x-auto max-h-64">
        <table className="data-table">
          <thead>
            <tr>
              <th className="w-8">#</th>
              <th>Sheet</th>
              <th>Name</th>
              <th>Phone</th>
              <th>Ahadi No.</th>
              <th>Gender</th>
              <th>Marital</th>
              <th>Occupation</th>
              <th>Jumuiya</th>
              <th>Status</th>
              <th className="w-8" />
            </tr>
          </thead>
          <tbody>
            {rows.map((u, idx) => {
              const hasErr = u._errors?.length > 0;
              return (
                <tr key={idx} className={hasErr ? 'bg-[var(--danger-bg)]' : ''}>
                  <td className="text-[var(--text-tertiary)]">{u._row}</td>
                  <td className="text-[var(--text-tertiary)] text-xs whitespace-nowrap">{u._sheet || '—'}</td>
                  <td className="font-medium max-w-[140px] truncate">
                             {u.full_name || <span className="text-[var(--danger)] italic">missing</span>}
                    {u.is_student === true && (
                      <span className="ml-1 text-xs text-[var(--text-tertiary)]">(student)</span>
                    )}
                  </td>
                  <td className="text-[var(--text-secondary)]">{u.phone || '—'}</td>
                  <td className="text-[var(--text-secondary)]">{u.ahadi_number || '—'}</td>
                  <td className="text-[var(--text-secondary)]">{u.gender || '—'}</td>
                  <td className="text-[var(--text-secondary)] text-xs max-w-[90px] truncate">{u.marital_status || '—'}</td>
                  <td className="text-[var(--text-secondary)] text-xs max-w-[100px] truncate">{u.occupation || '—'}</td>
                  <td className="text-[var(--text-secondary)] text-xs max-w-[90px] truncate">{u.jumuiya || '—'}</td>
                  <td>
                    {hasErr
                      ? <span className="text-[var(--danger)] text-xs">{u._errors.join(', ')}</span>
                      : <span className="text-[var(--success)] text-xs font-medium">✓ Ready</span>}
                  </td>
                  <td>
                    <button onClick={() => onRemove(idx)}
                      className="btn btn-ghost btn-icon btn-sm text-[var(--text-disabled)] hover:text-[var(--danger)]">
                      <Icon path={ICONS.trash} size={12} />
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <div className="card-footer flex items-center gap-2 flex-wrap">
        <span className="text-xs text-[var(--text-tertiary)]">{rows.length} rows total</span>
        {sheetNames.length > 1 && sheetNames.map(s => (
          <span key={s} className="text-xs text-[var(--text-tertiary)]">
            · {s}: {sheetCounts[s]}
          </span>
        ))}
        {rows.some(r => r._errors?.length > 0) && (
          <>
            <span className="text-[var(--border-default)]">·</span>
            <span className="text-xs text-[var(--danger)]">
              {rows.filter(r => r._errors?.length > 0).length} rows have errors and will be skipped
            </span>
          </>
        )}
      </div>
    </div>
  );
}

// ── BulkResultsSummary ─────────────────────────────────────────────────────
function BulkResultsSummary({ summary, results, onClose, onReset }) {
  const skipped = results.filter(r => r.status !== 'created');
  return (
    <div className="px-6 py-6 space-y-5">
      <div className="flex gap-3">
        <div className="flex-1 banner banner-success text-center flex-col items-center justify-center py-4">
          <p className="text-2xl font-bold">{summary.created}</p>
          <p className="text-xs mt-0.5">Added</p>
        </div>
        <div className="flex-1 card px-4 py-3 text-center">
          <p className="text-2xl font-bold text-[var(--text-secondary)]">{summary.skipped}</p>
          <p className="text-xs text-[var(--text-tertiary)] mt-0.5">Skipped</p>
        </div>
        <div className="flex-1 banner banner-gold text-center flex-col items-center justify-center py-4">
          <p className="text-2xl font-bold">{summary.total}</p>
          <p className="text-xs mt-0.5">Total rows</p>
        </div>
      </div>

      {skipped.length > 0 && (
        <div>
          <p className="stat-label mb-2">Skipped rows</p>
          <div className="card overflow-hidden max-h-44 overflow-y-auto">
            {skipped.map((r, i) => (
              <div key={i} className="flex items-start gap-2 px-3 py-2 border-b border-subtle last:border-b-0 bg-[var(--danger-bg)]">
                <Icon path={ICONS.alert} size={13} className="text-[var(--danger)] flex-shrink-0 mt-0.5" />
                <div>
                  <span className="text-xs font-medium text-[var(--text-primary)]">
                    Row {r.row}{r.name ? ` — ${r.name}` : ''}
                  </span>
                  <p className="text-xs text-[var(--danger)]">{r.reason}</p>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="flex gap-2 pt-1">
        <button onClick={onReset} className="btn btn-secondary flex-1">Upload another file</button>
        <button onClick={onClose} className="btn btn-primary flex-1">Done</button>
      </div>
    </div>
  );
}

// ── Section heading helper ─────────────────────────────────────────────────
function SectionLabel({ children }) {
  return <p className="stat-label mb-3 mt-1">{children}</p>;
}

// ── Dependant row ──────────────────────────────────────────────────────────
function DependantRow({ dep, idx, onChange, onRemove }) {
  return (
    <div className="card card-body grid grid-cols-1 sm:grid-cols-3 gap-3 relative">
      <button type="button" onClick={() => onRemove(idx)}
        className="btn btn-ghost btn-icon btn-sm absolute top-2 right-2 text-[var(--text-disabled)] hover:text-[var(--danger)]">
        <Icon path={ICONS.trash} size={13} />
      </button>
      <Field label="Full name">
        <TextInput value={dep.full_name}
          onChange={e => onChange(idx, 'full_name', e.target.value)}
          placeholder="e.g. John Joseph" />
      </Field>
      <Field label="Date of birth">
        <TextInput type="date" value={dep.date_of_birth}
          onChange={e => onChange(idx, 'date_of_birth', e.target.value)} />
      </Field>
      <Field label="Relationship">
        <SelectInput value={dep.relationship}
          onChange={e => onChange(idx, 'relationship', e.target.value)}>
          <option value="">— Select —</option>
          <option value="Mwana">Mwana (Child)</option>
          <option value="Mke">Mke (Wife)</option>
          <option value="Mume">Mume (Husband)</option>
          <option value="Ndugu">Ndugu (Sibling)</option>
          <option value="Mzazi">Mzazi (Parent)</option>
          <option value="Mwingine">Mwingine (Other)</option>
        </SelectInput>
      </Field>
    </div>
  );
}

// ════════════════════════════════════════════════════════════════════════════
// Main modal
// ════════════════════════════════════════════════════════════════════════════
export default function AdminAddMemberModal({ onClose, onAdded }) {
  const { lang, access } = useAuth();
  const canAssignRoles = Boolean(access?.isSuperAdmin);

  const [tab, setTab] = useState('single');

  // ── Single – wizard state ────────────────────────────────────────────────
  const [step, setStep]             = useState(0);
  const [form, setForm]             = useState(EMPTY_FORM);
  const [dependants, setDependants] = useState([]);
  const [extraRoles, setExtraRoles] = useState([]);
  const [groups,     setGroups]     = useState([]);   // chosen: [{ group_id, role_in_group }]
  const [errors, setErrors]         = useState({});
  const [saving, setSaving]         = useState(false);
  const [showPw, setShowPw]         = useState(false);
  const [result, setResult]         = useState(null);
  // 'idle' | 'copied' | 'selected' | 'failed' — a boolean could not tell the
  // difference between "it is on your clipboard" and "it is selected, press
  // Ctrl-C", and on this parish's http origin the second is the usual answer.
  const [copyState, setCopyState]   = useState('idle');

  /**
   * Hold the page still while the wizard is open.
   *
   * ⚠ components/ui/Modal.jsx locks body scroll; this modal — which is far
   *   taller and far longer-lived — did not. Scrolling past its end scrolled
   *   the member register behind it, and coming back the page was somewhere
   *   else entirely.
   *
   * ⚠ Escape is DELIBERATELY NOT bound, and neither is a click on the overlay.
   *   Modal.jsx closes on both, which is right for a confirm dialog. Nine
   *   steps of typed answers are not a confirm dialog: a stray Escape would
   *   throw away a member's whole record with no warning and nothing to undo
   *   it. Cancel is the way out, and it is always on screen.
   */
  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = prev; };
  }, []);

  // ── Group catalogue (BSS-KKKT-2026-031) ──────────────────────────────────
  // Loaded once when the modal opens. A failure here is NOT fatal: the rest
  // of the wizard works, and the Groups step says what happened instead of
  // showing an empty dropdown that looks like a parish with no ministries.
  const [groupCatalogue, setGroupCatalogue] = useState([]);
  const [groupsLoading,  setGroupsLoading]  = useState(true);
  const [groupsError,    setGroupsError]    = useState('');

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res  = await groupApi.getAll({ types: GROUP_TYPES_QUERY, is_archived: '0' });
        const list = normaliseGroups(res?.data);
        if (!cancelled) setGroupCatalogue(list);
      } catch (err) {
        if (!cancelled) {
          setGroupsError(err?.response?.data?.message ?? err?.message ?? 'Could not load the groups list.');
        }
      } finally {
        if (!cancelled) setGroupsLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, []);

  // ── Bulk state ───────────────────────────────────────────────────────────
  const [bulkRows, setBulkRows]     = useState(null);
  const [bulkFile, setBulkFile]     = useState(null);
  const [parseError, setParseError] = useState('');
  const [uploading, setUploading]   = useState(false);
  const [bulkResult, setBulkResult] = useState(null);
  const [isDragging, setIsDragging] = useState(false);
  const fileInputRef = useRef(null);

  // ── Form helpers ─────────────────────────────────────────────────────────
  const set = (k, v) => {
    setForm(f => ({ ...f, [k]: v }));
    setErrors(e => ({ ...e, [k]: undefined }));
  };

  // ── Step validation ───────────────────────────────────────────────────────
  const validateStep = (s) => {
    const e = {};
    if (s === STEP.account) {
      if (!form.full_name.trim()) e.full_name = 'Full name is required.';
      if (!form.email.trim() && !form.phone.trim() && !form.ahadi_number.trim())
        e.email = 'At least an email, phone, or ahadi number is required.';
      else if (form.email.trim() && !/\S+@\S+\.\S+/.test(form.email))
        e.email = 'Enter a valid email address.';

      if (form.ahadi_number.trim() && !isValidAhadi(form.ahadi_number))
        e.ahadi_number = 'An ahadi number is digits only (e.g. 421).';

      if (form.role !== 'member' && !canAssignRoles)
        e.role = 'Only a Super Admin may assign a role other than member.';
      if (form.role === 'admin' && !form.department)
        e.department = "Role 'admin' requires a department.";

      // ── Additional roles ──────────────────────────────────────────────
      const filled = extraRoles.filter(r => r.role);
      if (filled.length && !canAssignRoles) {
        e.extra_roles = 'Only a Super Admin may assign additional roles.';
      } else if (filled.length) {
        if (filled.some(r => r.role === 'admin' && !r.department)) {
          e.extra_roles = "An additional 'admin' role needs a department.";
        } else {
          // A duplicate is not an error the server would reject loudly — it
          // answers ALREADY_HELD and moves on — but silently accepting the
          // same role twice on the form makes it look as though two were
          // added. Key on role + department: admin:fedha and admin:katibu
          // are genuinely two.
          const keys = filled.map(r => `${r.role}:${r.department || ''}`);
          const primary = `${form.role}:${form.role === 'admin' ? form.department : ''}`;
          if (new Set(keys).size !== keys.length) {
            e.extra_roles = 'The same role is listed twice.';
          } else if (keys.includes(primary)) {
            e.extra_roles = 'That is already the main role above.';
          } else {
            const problem = combinationProblem([form.role, ...filled.map(r => r.role)]);
            if (problem) e.extra_roles = problem;
          }
        }
      }
    }
    if (s === STEP.groups) {
      const chosen = groups.filter(g => g.group_id !== '');
      if (chosen.length !== groups.length) {
        e.groups = 'Choose a group on every row, or remove the empty one.';
      } else {
        const ids = chosen.map(g => String(g.group_id));
        if (new Set(ids).size !== ids.length) {
          // Two offices in one group is a real thing — but it is two people,
          // not one person twice. group_members keys on (group, member).
          e.groups = 'The same group is listed twice.';
        }
      }
    }

    if (s === STEP.password) {
      if (!form.autoPassword && form.password.length < 6)
        e.password = 'Password must be at least 6 characters.';
    }
    return e;
  };

  const goNext = () => {
    const e = validateStep(step);
    if (Object.keys(e).length) { setErrors(e); return; }
    setErrors({});
    setStep(s => Math.min(s + 1, LAST_STEP));
  };
  const goBack = () => { setErrors({}); setStep(s => Math.max(s - 1, 0)); };

  // ── Dependants helpers ────────────────────────────────────────────────────
  const addDependant    = ()        => setDependants(d => [...d, { ...EMPTY_DEPENDANT }]);
  const removeDependant = (i)       => setDependants(d => d.filter((_, idx) => idx !== i));
  const updateDependant = (i, k, v) => setDependants(d =>
    d.map((dep, idx) => idx === i ? { ...dep, [k]: v } : dep)
  );

  const addExtraRole    = ()        => setExtraRoles(r => [...r, { ...EMPTY_EXTRA_ROLE }]);
  const removeExtraRole = (i)       => setExtraRoles(r => r.filter((_, idx) => idx !== i));
  const updateExtraRole = (i, k, v) => setExtraRoles(r => r.map((row, idx) =>
    // Switching away from 'admin' drops the department with it, so a stale
    // value cannot ride along on a role that has no departments.
    idx === i ? { ...row, [k]: v, ...(k === 'role' && v !== 'admin' ? { department: '' } : {}) } : row
  ));

  const addGroup    = ()        => setGroups(g => [...g, { ...EMPTY_GROUP }]);
  const removeGroup = (i)       => setGroups(g => g.filter((_, idx) => idx !== i));
  const updateGroup = (i, k, v) => {
    setGroups(g => g.map((row, idx) => (idx === i ? { ...row, [k]: v } : row)));
    setErrors(e => ({ ...e, groups: undefined }));
  };

  // ── Final submit ──────────────────────────────────────────────────────────
  /**
   * Put the new member into the groups chosen on the Groups step.
   *
   * Runs AFTER the member exists, one call per group, and never throws: the
   * member has already been created by the time this runs, so a group that
   * will not take them must not be reported as a failure to add the member.
   * Each outcome is carried to the success screen by name.
   */
  const assignGroups = async (userId) => {
    const chosen = groups.filter(g => g.group_id !== '');
    if (!userId || chosen.length === 0) return [];

    const settled = await Promise.allSettled(
      chosen.map(g =>
        groupApi.addMember(g.group_id, {
          // ⚠ user_id, NOT member_id. groupRoutes.js validates
          // body('user_id').isInt({ min: 1 }) and the controller reads
          // req.body.user_id; the column it lands in is group_members
          // .member_id, which is what makes the wrong name so easy to pick.
          user_id:       userId,
          role_in_group: g.role_in_group || 'Mwanachama',
          // Today, so the membership has a start. `year` is left out on
          // purpose: addGroupMember resolves it as
          // body.year → the group's own year → the current year, and the
          // group's own year is the right answer for a cohort group such as
          // "Baraza la Wazee 2008". Sending today's year would file a new
          // member under the wrong cohort.
          joined_date:   new Date().toISOString().slice(0, 10),
        })
      )
    );

    return settled.map((s, i) => {
      const g    = chosen[i];
      const name = groupCatalogue.find(c => String(c.id) === String(g.group_id))?.name
                   ?? `#${g.group_id}`;
      return s.status === 'fulfilled'
        ? { name, office: g.role_in_group, ok: true }
        : {
            name, office: g.role_in_group, ok: false,
            reason: s.reason?.response?.data?.message ?? s.reason?.message ?? 'Failed',
          };
    });
  };

  const handleSingleSubmit = async () => {
    const e = validateStep(STEP.password);
    if (Object.keys(e).length) { setErrors(e); return; }
    setSaving(true);
    try {
      const payload = {
        full_name:         form.full_name.trim()         || undefined,
        email:             form.email.trim()             || undefined,
        phone:             form.phone.trim()             || undefined,
        role:              form.role,
        department:        form.role === 'admin' ? form.department : undefined,
        namba_ya_usharika: form.namba_ya_usharika.trim() || undefined,
        ahadi_number:      form.ahadi_number.trim()      || undefined,
         ...(form.is_student
          ? {
              is_student:    true,
              school_name:   form.school_name.trim() || undefined,
              student_until: form.student_until      || undefined,
            }
          : {}),
        gender:            form.gender                   || undefined,
        date_of_birth:     form.date_of_birth            || undefined,
        place_of_birth:    form.place_of_birth.trim()    || undefined,
        marital_status:    form.marital_status           || undefined,
        spouse_name:       form.spouse_name.trim()       || undefined,
        spouse_phone:      form.spouse_phone.trim()      || undefined,
        occupation:        form.occupation.trim()        || undefined,
        jumuiya:           form.jumuiya.trim()           || undefined,
        baptism_date:      form.baptism_date             || undefined,
        confirmation_date: form.confirmation_date        || undefined,
        takes_communion:   form.takes_communion === ''
                             ? undefined
                             : form.takes_communion === 'true',
        dependants: dependants
          .filter(d => d.full_name.trim())
          .map(({ full_name, date_of_birth, relationship }) => ({
            full_name,
            date_of_birth:  date_of_birth  || undefined,
            relationship:   relationship   || undefined,
          })),
        password: form.autoPassword ? undefined : form.password,
        // Only sent when there is something to send, so an ordinary
        // single-role creation posts exactly what it posted before.
        ...(extraRoles.some(r => r.role)
          ? {
              extra_roles: extraRoles
                .filter(r => r.role)
                .map(r => ({
                  role: r.role,
                  department: r.role === 'admin' ? r.department : undefined,
                })),
            }
          : {}),
      };
      const res  = await authApi.adminCreate(payload);
      const data = res.data;
      const groupResults = await assignGroups(data.userId);
      setResult({
        name:              form.full_name,
        email:             form.email,
        temporaryPassword: data.temporaryPassword ?? null,
        groups:            groupResults,
      });
      onAdded?.(data.userId);
    } catch (err) {
      const msg = err?.response?.data?.message ?? err?.message ?? 'Something went wrong.';
      setErrors({ _global: msg });
    } finally {
      setSaving(false);
    }
  };

    // ADD: save from the first step with only the basics
  const handleQuickAdd = () => {
    const e = validateStep(STEP.account);
    if (Object.keys(e).length) { setErrors(e); return; }
    handleSingleSubmit();
  };

  /**
   * Copy the temporary password.
   *
   * ⚠ navigator.clipboard DOES NOT EXIST ON THIS PARISH'S DEPLOYMENT.
   *
   *   The Clipboard API is gated on a SECURE CONTEXT: https, or localhost.
   *   This app is served from a LAN address over plain http — the console
   *   traces from the parish show 192.168.43.189:5000 — and a LAN IP is not a
   *   secure context, so `navigator.clipboard` is undefined there.
   *
   *   The old one line was:
   *       navigator.clipboard.writeText(result.temporaryPassword);
   *   which throws "Cannot read properties of undefined (reading 'writeText')"
   *   before setCopied ever runs. The tick never appears, nothing reaches the
   *   clipboard, and the person is left looking at the ONE screen in the whole
   *   app that shows a password they have to pass to a parishioner — with a
   *   button that silently does nothing.
   *
   *   Three routes, in order, and the UI says which one happened:
   *     1. the Clipboard API, when the page is actually secure;
   *     2. execCommand('copy') over a selection — deprecated, still the only
   *        thing that works on plain http, and present in every browser the
   *        parish will be using;
   *     3. neither: select the text so one Ctrl-C finishes the job, and say
   *        so rather than showing a tick that is not true.
   */
  const pwRef = useRef(null);

  const selectPassword = () => {
    const node = pwRef.current;
    if (!node) return false;
    const sel = window.getSelection?.();
    const range = document.createRange();
    range.selectNodeContents(node);
    sel?.removeAllRanges();
    sel?.addRange(range);
    return true;
  };

  const copyPassword = async () => {
    const text = result?.temporaryPassword;
    if (!text) return;

    // 1. The real thing, where the browser will allow it.
    if (navigator.clipboard?.writeText) {
      try {
        await navigator.clipboard.writeText(text);
        setCopyState('copied');
        setTimeout(() => setCopyState('idle'), 2000);
        return;
      } catch {
        // Permission refused, or an http origin that reports the API but
        // rejects the call. Fall through rather than report success.
      }
    }

    // 2. The selection route, which is what plain http leaves us.
    if (selectPassword()) {
      let ok = false;
      try { ok = document.execCommand('copy'); } catch { ok = false; }
      if (ok) {
        window.getSelection?.()?.removeAllRanges();
        setCopyState('copied');
        setTimeout(() => setCopyState('idle'), 2000);
        return;
      }
      // 3. Still selected, so Ctrl-C finishes it. Say that, don't claim a copy.
      setCopyState('selected');
      return;
    }

    setCopyState('failed');
  };

  // ── Bulk helpers ──────────────────────────────────────────────────────────
  const processFile = useCallback(async (file) => {
    setParseError(''); setBulkRows(null); setBulkFile(null);
    if (!file) return;
    const ext = file.name.split('.').pop().toLowerCase();
    if (!['xlsx', 'xls', 'csv'].includes(ext)) {
      setParseError('Upload an Excel (.xlsx/.xls) or CSV file.'); return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setParseError('File is too large. Max 5 MB.'); return;
    }
    try {
      const buffer    = await file.arrayBuffer();
      const parsed    = parseWorkbook(buffer);
      const validated = validateRows(parsed, canAssignRoles);
      setBulkRows(validated);
      setBulkFile(file);
    } catch (err) { setParseError(err.message); }
  }, [canAssignRoles]);

  const handleFileInput = e => processFile(e.target.files[0]);
  const handleDrop = e => {
    e.preventDefault(); setIsDragging(false);
    processFile(e.dataTransfer.files[0]);
  };
  const removeRow = idx => setBulkRows(r => {
    const n = r.filter((_, i) => i !== idx);
    return n.length ? n : null;
  });

  const handleBulkUpload = async () => {
    if (!bulkRows?.length) return;
    const validRows = bulkRows.filter(r => !r._errors?.length);
    if (!validRows.length) {
      setParseError('All rows have errors. Fix the file and re-upload.'); return;
    }
    setUploading(true);
    try {
      // ⚠ _roleUnknown joins the other underscore-prefixed markers that must
      //   not reach the API. A row carrying it never gets this far — it is an
      //   error row — but stripping it here keeps the rule in one place.
        const payload = validRows.map(
        ({ _row, _errors, _sheet, _roleUnknown, _studentUnknown, ...u }) => u
      );
      const res = await authApi.adminBulkCreate({ users: payload });
      setBulkResult(res.data);
      onAdded?.();
    } catch (err) {
      setParseError(err?.response?.data?.message ?? err?.message ?? 'Something went wrong.');
    } finally { setUploading(false); }
  };

  const resetBulk = () => {
    setBulkRows(null); setBulkFile(null);
    setParseError(''); setBulkResult(null);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  // ── Derived flags ─────────────────────────────────────────────────────────
  const isMarried    = ['Ameoa', 'Ameolewa'].includes(form.marital_status);
  const isCohabiting = form.marital_status === 'Anaishi na mtu';

  // ── Success screen ────────────────────────────────────────────────────────
  if (result) return (
    <div className="modal-overlay">
      <div className="modal max-w-md">
        <div className="px-6 py-8 text-center">
          <div className="w-14 h-14 rounded-full bg-[var(--success-bg)] flex items-center justify-center mx-auto mb-4">
            <Icon path={ICONS.check} size={24} className="text-[var(--success)]" />
          </div>
          <h2 className="card-title mb-1">Member Added</h2>
          <p className="text-sm text-[var(--text-secondary)] mb-5">
            <span className="font-medium text-[var(--text-primary)]">{result.name}</span> has been added and can now log in.
          </p>

          {result.temporaryPassword && (
            <div className="banner banner-gold text-left mb-5">
              <div className="w-full">
                <p className="text-xs font-semibold mb-2 uppercase tracking-wide">
                  Temporary password — share with member
                </p>
                <div className="flex items-center gap-2">
                  {/* Selectable on purpose: route 3 below leaves the text
                      selected so one Ctrl-C finishes the job. */}
                  <code
                    ref={pwRef}
                    className="flex-1 input font-mono text-sm truncate h-9 flex items-center px-3"
                    style={{ userSelect: 'all' }}
                  >
                    {result.temporaryPassword}
                  </code>
                  <button onClick={copyPassword}
                    className="btn btn-secondary btn-sm btn-icon"
                    title={copyState === 'copied' ? 'Copied' : 'Copy'}>
                    {copyState === 'copied'
                      ? <Icon path={ICONS.check} size={14} className="text-[var(--success)]" />
                      : <Icon path={ICONS.copy} size={14} />}
                  </button>
                </div>
                {copyState === 'selected' && (
                  <p className="text-xs mt-2" style={{ opacity: 0.9 }}>
                    Selected — press Ctrl-C (⌘-C) to copy. This browser only
                    allows one-click copying over https.
                  </p>
                )}
                {copyState === 'failed' && (
                  <p className="text-xs mt-2" style={{ color: 'var(--danger)' }}>
                    This browser would not copy it. Select the password above
                    and copy it by hand — it is not shown again.
                  </p>
                )}
                {result.email && (
                  <p className="text-xs mt-2 opacity-80">
                    A welcome email has been sent to {result.email}.
                  </p>
                )}
              </div>
            </div>
          )}

          {/* Group outcomes (BSS-KKKT-2026-031). The member was created
              before any of these ran, so a failure here is a group that did
              not take them — not a member who was not added. Named one by
              one, because "2 of 3 groups" tells nobody which one to redo. */}
          {result.groups?.length > 0 && (
            <div className="card overflow-hidden text-left mb-5">
              {result.groups.map((g, i) => (
                <div key={i}
                  className={`flex items-start gap-2 px-3 py-2 border-b border-subtle last:border-b-0 ${g.ok ? '' : 'bg-[var(--danger-bg)]'}`}>
                  <Icon
                    path={g.ok ? ICONS.check : ICONS.alert}
                    size={13}
                    className={`flex-shrink-0 mt-0.5 ${g.ok ? 'text-[var(--success)]' : 'text-[var(--danger)]'}`}
                  />
                  <div>
                    <span className="text-xs font-medium text-[var(--text-primary)]">
                      {g.name} — {g.office}
                    </span>
                    {!g.ok && <p className="text-xs text-[var(--danger)]">{g.reason}</p>}
                  </div>
                </div>
              ))}
            </div>
          )}

          <div className="flex gap-2">
            <button
              onClick={() => { setForm(EMPTY_FORM); setDependants([]); setExtraRoles([]); setGroups([]); setResult(null); setStep(0); }}
              className="btn btn-secondary flex-1">
              Add another
            </button>
            <button onClick={onClose} className="btn btn-primary flex-1">Done</button>
          </div>
        </div>
      </div>
    </div>
  );

  // ── Main modal ────────────────────────────────────────────────────────────
  return (
    <div className="modal-overlay">
      <div className="modal" style={{ maxWidth: '600px' }}>

        {/* Header — dark, like every other band at the top of a screen. */}
        <div
          className="modal-header"
          style={{ background: 'var(--navy-dark)', borderBottomColor: 'rgba(255,255,255,.08)' }}
        >
          <div style={{ minWidth: 0 }}>
            <h2 className="modal-title font-display" style={{ color: 'var(--text-inverse)' }}>
              Add Member
            </h2>
            <p className="mt-0.5" style={{ fontSize: 12, color: 'rgba(255,255,255,.5)' }}>
              Members will be immediately active — no approval needed.
            </p>
          </div>
          <button onClick={onClose} className="btn btn-ghost-inverse btn-icon btn-sm" aria-label="Close">
            <Icon path={ICONS.x} size={16} />
          </button>
        </div>

        {/* Tabs */}
        <div className="tabs px-6 pt-2">
          {[
            { id: 'single', label: 'Single member', icon: ICONS.user },
            { id: 'bulk',   label: 'Bulk upload',   icon: ICONS.users },
          ].map(t => (
            <button key={t.id} onClick={() => setTab(t.id)}
              className={`tab ${tab === t.id ? 'active' : ''}`}>
              <Icon path={t.icon} size={14} />
              {t.label}
            </button>
          ))}
        </div>

        {/* ── SINGLE TAB ──────────────────────────────────────────────────── */}
        {tab === 'single' && (
          <>
            <StepBar steps={WIZARD_STEPS} current={step} />

            <div className="px-6 pt-4 pb-1 flex items-center gap-2">
              <div className="w-8 h-8 rounded-full bg-[var(--navy-50)] flex items-center justify-center flex-shrink-0">
                <Icon path={WIZARD_STEPS[step].icon} size={14} className="text-[var(--navy)]" />
              </div>
              <div>
                <h3 className="text-sm font-semibold text-[var(--text-primary)]">{WIZARD_STEPS[step].label}</h3>
                <p className="text-xs text-[var(--text-tertiary)]">Step {step + 1} of {WIZARD_STEPS.length}</p>
              </div>
            </div>

            <div className="modal-body space-y-4">

              {errors._global && (
                <div className="banner banner-danger">
                  <Icon path={ICONS.alert} size={15} className="flex-shrink-0 mt-0.5" />
                  <span>{errors._global}</span>
                </div>
              )}

              {/* ── Step 0: Account basics ─────────────────────────────── */}
              {step === STEP.account && (
                <>
                  <SectionLabel>Required</SectionLabel>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <Field label="Full name *" error={errors.full_name}>
                      <TextInput
                        value={form.full_name}
                        onChange={e => set('full_name', e.target.value)}
                        placeholder="Maria Joseph"
                      />
                    </Field>
                    <Field label="Phone" error={!form.email.trim() && !form.phone.trim() && !form.ahadi_number.trim() ? errors.email : undefined}>
                      <TextInput
                        type="tel"
                        value={form.phone}
                        onChange={e => set('phone', e.target.value)}
                        placeholder="+255 700 000 000"
                      />
                    </Field>
                  </div>

                  <Field
                    label="Email"
                    error={form.email.trim() ? errors.email : undefined}
                    hint="At least one of email, phone, or ahadi number is required.">
                    <TextInput
                      type="email"
                      value={form.email}
                      onChange={e => set('email', e.target.value)}
                      placeholder="maria@example.com (optional)"
                    />
                  </Field>

                  {!form.email.trim() && !form.phone.trim() && !form.ahadi_number.trim() && errors.email && (
                    <p className="form-error -mt-2">{errors.email}</p>
                  )}

                  <div className="divider" />
                  <SectionLabel>Church records</SectionLabel>
                   <label className="field-row cursor-pointer mb-1">
                    <input type="checkbox" className="checkbox"
                      checked={form.is_student}
                      onChange={e => set('is_student', e.target.checked)} />
                    <span>This member is a student (mwanafunzi)</span>
                  </label>

                  {form.is_student && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <Field label="School name">
                        <TextInput value={form.school_name}
                          onChange={e => set('school_name', e.target.value)} />
                      </Field>
                      <Field label="Student until" hint="Leave blank if not known.">
                        <TextInput type="date" value={form.student_until}
                          onChange={e => set('student_until', e.target.value)} />
                      </Field>
                    </div>
                  )}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <Field
                      label={form.is_student ? "Parent or guardian's Ahadi Number" : 'Ahadi Number'}
                      error={errors.ahadi_number}
                      hint={form.is_student
                        ? 'The number this student sits under. The adult can be added later.'
                        : 'Plain number from the church register (e.g. 5, 421)'}>
                      <div className="relative">
                        <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-[var(--text-tertiary)]">
                          <Icon path={ICONS.hash} size={13} />
                        </span>
                        <TextInput
                          value={form.ahadi_number}
                          onChange={e => set('ahadi_number', e.target.value.replace(/[^0-9]/g, '').slice(0, 32))}
                          placeholder="e.g. 421"
                          inputMode="numeric"
                          pattern="[0-9]*"
                          className="pl-7"
                        />
                      </div>
                    </Field>
                    <Field label="Namba ya usharika">
                      <TextInput
                        value={form.namba_ya_usharika}
                        onChange={e => set('namba_ya_usharika', e.target.value)}
                        placeholder="U-001"
                      />
                    </Field>
                  </div>

                  {canAssignRoles ? (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <Field label="Role" error={errors.role}>
                        <SelectInput value={form.role} onChange={e => set('role', e.target.value)}>
                          {roleOptions(lang).map(o => (
                            <option key={o.value} value={o.value}>{o.label}</option>
                          ))}
                        </SelectInput>
                      </Field>
                      {form.role === 'admin' && (
                        <Field
                          label="Department *"
                          error={errors.department}
                          hint="An admin with no department is denied everything.">
                          <SelectInput value={form.department} onChange={e => set('department', e.target.value)}>
                            <option value="">— Select —</option>
                            {departmentOptions(lang).map(o => (
                              <option key={o.value} value={o.value}>{o.label}</option>
                            ))}
                          </SelectInput>
                        </Field>
                      )}
                    </div>
                  ) : (
                    <Field
                      label="Role"
                      hint="Only a Super Admin may assign another role. Create the account, then change the role from the members screen.">
                      <TextInput value="Member" disabled readOnly />
                    </Field>
                  )}

                  {/* ── Additional roles (BSS-KKKT-2026-027) ──────────────
                      One person is often two things here: the Mweka Hazina
                      who is also a Mzee wa Kanisa, the Katibu Msaidizi who
                      also runs a jumuiya. The role above is the PRIMARY one —
                      what the identity strip shows; these are added on top
                      and the permission matrix unions them. */}
                  {canAssignRoles && (
                    <>
                      <div className="divider" />
                      <SectionLabel>Additional roles</SectionLabel>

                      {extraRoles.length === 0 ? (
                        <div className="flex items-center justify-between gap-3 flex-wrap">
                          <p className="form-hint" style={{ margin: 0 }}>
                            Most members hold one role. Add another only when this
                            person genuinely does both jobs.
                          </p>
                          <button type="button" onClick={addExtraRole} className="btn btn-secondary btn-sm">
                            <Icon path={ICONS.plus} size={13} />
                            Add a role
                          </button>
                        </div>
                      ) : (
                        <div className="space-y-2">
                          {extraRoles.map((r, i) => (
                            <div key={i} className="flex items-end gap-2">
                              <Field label={i === 0 ? 'Role' : undefined} className="flex-1 mb-0">
                                <SelectInput
                                  value={r.role}
                                  onChange={e => updateExtraRole(i, 'role', e.target.value)}
                                >
                                  <option value="">— Select —</option>
                                  {roleOptions(lang)
                                    /* 'member' is what everyone already is, so
                                        offering it as an EXTRA role is noise. */
                                    .filter(o => o.value !== 'member')
                                    .map(o => (
                                      <option key={o.value} value={o.value}>{o.label}</option>
                                    ))}
                                </SelectInput>
                              </Field>

                              {r.role === 'admin' && (
                                <Field label={i === 0 ? 'Department' : undefined} className="flex-1 mb-0">
                                  <SelectInput
                                    value={r.department}
                                    onChange={e => updateExtraRole(i, 'department', e.target.value)}
                                  >
                                    <option value="">— Select —</option>
                                    {departmentOptions(lang).map(o => (
                                      <option key={o.value} value={o.value}>{o.label}</option>
                                    ))}
                                  </SelectInput>
                                </Field>
                              )}

                              <button
                                type="button"
                                onClick={() => removeExtraRole(i)}
                                className="btn btn-ghost btn-icon btn-sm text-[var(--text-disabled)] hover:text-[var(--danger)] mb-1"
                                aria-label="Remove this role"
                              >
                                <Icon path={ICONS.trash} size={13} />
                              </button>
                            </div>
                          ))}

                          <button type="button" onClick={addExtraRole} className="btn btn-secondary btn-sm">
                            <Icon path={ICONS.plus} size={13} />
                            Add another role
                          </button>
                        </div>
                      )}

                      {errors.extra_roles && <p className="form-error">{errors.extra_roles}</p>}
                    </>
                  )}
                </>
              )}

              {/* ── Step 1: Personal ──────────────────────────────────── */}
              {step === STEP.personal && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <Field label="Gender">
                    <SelectInput value={form.gender} onChange={e => set('gender', e.target.value)}>
                      <option value="">— Select —</option>
                      <option value="Male">Male</option>
                      <option value="Female">Female</option>
                    </SelectInput>
                  </Field>
                  <Field label="Date of birth">
                    <TextInput type="date" value={form.date_of_birth}
                      onChange={e => set('date_of_birth', e.target.value)} />
                  </Field>
                  <Field label="Place of birth" className="sm:col-span-2">
                    <TextInput value={form.place_of_birth}
                      onChange={e => set('place_of_birth', e.target.value)}
                      placeholder="e.g. Dar es Salaam" />
                  </Field>
                </div>
              )}

              {/* ── Step 2: Marital ───────────────────────────────────── */}
              {step === STEP.marital && (
                <>
                  <Field label="Marital status">
                    <SelectInput value={form.marital_status} onChange={e => set('marital_status', e.target.value)}>
                      <option value="">— Select —</option>
                      <option value="Ameoa">Ameoa (Married — Male)</option>
                      <option value="Ameolewa">Ameolewa (Married — Female)</option>
                      <option value="Hajaoa">Hajaoa (Single — Male)</option>
                      <option value="Hajaolewa">Hajaolewa (Single — Female)</option>
                      <option value="Mjane">Mjane (Widower — Male)</option>
                      <option value="Mgane">Mgane (Widow — Female)</option>
                      <option value="Talikiwa">Talikiwa (Divorced)</option>
                      <option value="Tengana">Tengana (Separated)</option>
                      <option value="Anaishi na mtu">Anaishi na mtu (Cohabiting)</option>
                    </SelectInput>
                  </Field>

                  {(isMarried || isCohabiting) && (
                    <>
                      <div className="divider" />
                      <SectionLabel>{isCohabiting ? 'Partner information' : 'Spouse information'}</SectionLabel>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <Field label={isCohabiting ? 'Partner name' : 'Spouse name'}>
                          <TextInput value={form.spouse_name}
                            onChange={e => set('spouse_name', e.target.value)}
                            placeholder="Full name" />
                        </Field>
                        <Field label={isCohabiting ? 'Partner phone' : 'Spouse phone'}>
                          <TextInput type="tel" value={form.spouse_phone}
                            onChange={e => set('spouse_phone', e.target.value)}
                            placeholder="+255 700 000 000" />
                        </Field>
                      </div>
                    </>
                  )}
                </>
              )}

              {/* ── Step 3: Professional ─────────────────────────────── */}
              {step === STEP.work && (
                <Field label="Occupation">
                  <TextInput value={form.occupation}
                    onChange={e => set('occupation', e.target.value)}
                    placeholder="e.g. Teacher" />
                </Field>
              )}

              {/* ── Step 4: Residence ─────────────────────────────────── */}
              {step === STEP.residence && (
                <Field label="Jumuiya">
                  <TextInput
                    list="jumuiya-options"
                    value={form.jumuiya}
                    onChange={e => set('jumuiya', e.target.value)}
                    placeholder="Select or type jumuiya…"
                  />
                  <datalist id="jumuiya-options">
                    {JUMUIYA_LIST.map(j => <option key={j} value={j} />)}
                  </datalist>
                </Field>
              )}

              {/* ── Step 5: Spiritual ─────────────────────────────────── */}
              {step === STEP.spiritual && (
                <>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <Field label="Baptism date">
                      <TextInput type="date" value={form.baptism_date}
                        onChange={e => set('baptism_date', e.target.value)} />
                    </Field>
                    <Field label="Confirmation date">
                      <TextInput type="date" value={form.confirmation_date}
                        onChange={e => set('confirmation_date', e.target.value)} />
                    </Field>
                  </div>
                  <Field label="Takes communion?">
                    <SelectInput value={form.takes_communion}
                      onChange={e => set('takes_communion', e.target.value)}>
                      <option value="">— Not specified —</option>
                      <option value="true">Yes — Ndio</option>
                      <option value="false">No — Hapana</option>
                    </SelectInput>
                  </Field>
                </>
              )}

              {/* ── Step 6: Groups & ministries (BSS-KKKT-2026-031) ────
                  The umoja, kwaya, huduma and kamati of the parish, with the
                  office this person holds in each: "UMOJA WA VIJANA — KATIBU".
                  Written to group_members after the member exists, NOT to
                  users.department — see the note by EMPTY_GROUP for why that
                  box cannot take them. */}
              {step === STEP.groups && (
                <>
                  {groupsLoading ? (
                    <div className="space-y-2">
                      {[1, 2].map(i => (
                        <div key={i} className="skeleton" style={{ height: 44, borderRadius: 8 }} />
                      ))}
                    </div>
                  ) : groupsError ? (
                    <div className="banner banner-danger">
                      <Icon path={ICONS.alert} size={15} className="flex-shrink-0 mt-0.5" />
                      <div>
                        <p className="font-medium text-sm">Could not load the groups list</p>
                        <p className="text-xs mt-0.5 opacity-80">{groupsError}</p>
                        <p className="text-xs mt-1 opacity-80">
                          You can finish adding the member and set their groups afterwards.
                        </p>
                      </div>
                    </div>
                  ) : groupCatalogue.length === 0 ? (
                    <div className="empty-state py-8">
                      <Icon path={ICONS.users} size={36} className="empty-state-icon" />
                      <p className="empty-state-title">No groups yet</p>
                      <p className="empty-state-body">
                        The parish has no groups, ministries or committees on record.
                      </p>
                    </div>
                  ) : groups.length === 0 ? (
                    <div className="empty-state py-8">
                      <Icon path={ICONS.users} size={36} className="empty-state-icon" />
                      <p className="empty-state-title">No groups yet</p>
                      <p className="empty-state-body">
                        Add the umoja, kwaya, huduma or kamati this member belongs to,
                        and the office they hold in each.
                      </p>
                      <div className="empty-state-actions">
                        <button type="button" onClick={addGroup} className="btn btn-secondary">
                          <Icon path={ICONS.plus} size={14} />
                          Add a group
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="space-y-2">
                      {groups.map((g, i) => (
                        <div key={i} className="flex items-end gap-2">
                          <Field label={i === 0 ? 'Group' : undefined} className="flex-1 mb-0">
                            <SelectInput
                              value={g.group_id}
                              onChange={e => updateGroup(i, 'group_id', e.target.value)}
                            >
                              <option value="">— Select —</option>
                              {GROUP_TYPE_ORDER
                                .filter(type => groupCatalogue.some(c => c.type === type))
                                .map(type => (
                                  <optgroup key={type} label={GROUP_TYPE_LABELS[type]}>
                                    {groupCatalogue
                                      .filter(c => c.type === type)
                                      .map(c => (
                                        <option key={c.id} value={c.id}>{c.name}</option>
                                      ))}
                                  </optgroup>
                                ))}
                            </SelectInput>
                          </Field>

                          <Field label={i === 0 ? 'Office' : undefined} className="flex-1 mb-0">
                            <SelectInput
                              value={g.role_in_group}
                              onChange={e => updateGroup(i, 'role_in_group', e.target.value)}
                            >
                              {GROUP_OFFICES.map(o => (
                                <option key={o} value={o}>{o}</option>
                              ))}
                            </SelectInput>
                          </Field>

                          <button
                            type="button"
                            onClick={() => removeGroup(i)}
                            className="btn btn-ghost btn-icon btn-sm text-[var(--text-disabled)] hover:text-[var(--danger)] mb-1"
                            aria-label="Remove this group"
                          >
                            <Icon path={ICONS.trash} size={13} />
                          </button>
                        </div>
                      ))}

                      <button type="button" onClick={addGroup} className="btn btn-secondary btn-sm">
                        <Icon path={ICONS.plus} size={13} />
                        Add another group
                      </button>
                    </div>
                  )}

                  {errors.groups && <p className="form-error">{errors.groups}</p>}
                </>
              )}

              {/* ── Step 7: Dependants ───────────────────────────────── */}
              {step === STEP.dependants && (
                <>
                  {dependants.length === 0 ? (
                    <div className="empty-state py-8">
                      <Icon path={ICONS.baby} size={36} className="empty-state-icon" />
                      <p className="empty-state-title">No dependants yet</p>
                      <p className="empty-state-body">
                        Add children or other family members who depend on this member.
                      </p>
                      <div className="empty-state-actions">
                        <button type="button" onClick={addDependant} className="btn btn-secondary">
                          <Icon path={ICONS.plus} size={14} />
                          Add dependant
                        </button>
                      </div>
                    </div>
                  ) : (
                    <>
                      <div className="space-y-3">
                        {dependants.map((dep, i) => (
                          <DependantRow key={i} dep={dep} idx={i}
                            onChange={updateDependant} onRemove={removeDependant} />
                        ))}
                      </div>
                      <button type="button" onClick={addDependant}
                        className="btn btn-secondary w-full mt-1">
                        <Icon path={ICONS.plus} size={14} />
                        Add another dependant
                      </button>
                    </>
                  )}
                </>
              )}

              {/* ── Step 8: Password ─────────────────────────────────── */}
              {step === STEP.password && (
                <>
                  <label className="field-row cursor-pointer mb-1">
                    <input type="checkbox" className="checkbox"
                      checked={form.autoPassword}
                      onChange={e => set('autoPassword', e.target.checked)} />
                    <span>Auto-generate a temporary password</span>
                  </label>

                  {form.autoPassword ? (
                    <div className="banner banner-gold">
                      <Icon path={ICONS.key} size={15} className="flex-shrink-0 mt-0.5" />
                      <p className="text-sm">
                        A random password will be generated and shown after saving.
                        The member will also receive it by email if one was provided.
                      </p>
                    </div>
                  ) : (
                    <Field label="Password" error={errors.password}>
                      {/* ⚠ was <div className="input-group">, with the button
                          absolutely positioned inside it. That only lands
                          correctly if .input-group is itself positioned — if
                          globals.css ever drops position:relative from it, the
                          eye flies to the corner of the modal. The Ahadi field
                          on step 0 already wraps its icon in an explicit
                          `relative`; this now matches, so neither depends on a
                          class it does not own. */}
                      <div className="relative">
                        <TextInput
                          type={showPw ? 'text' : 'password'}
                          value={form.password}
                          onChange={e => set('password', e.target.value)}
                          placeholder="Min. 6 characters"
                          className="pr-10"
                        />
                        <button type="button" onClick={() => setShowPw(s => !s)}
                          aria-label={showPw ? 'Hide password' : 'Show password'}
                          className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[var(--text-tertiary)] hover:text-[var(--text-primary)] transition">
                          <Icon path={showPw ? ICONS.eyeOff : ICONS.eye} size={15} />
                        </button>
                      </div>
                    </Field>
                  )}
                </>
              )}
            </div>

            {/* Wizard footer */}
            <div className="modal-footer">
              {step > 0 && (
                <button onClick={goBack} className="btn btn-ghost mr-auto">
                  <Icon path={ICONS.chevronL} size={14} />
                  Back
                </button>
              )}
              <button onClick={onClose} className="btn btn-secondary">Cancel</button>
                {/* ADD */}
              {step === STEP.account && (
                <button onClick={handleQuickAdd} disabled={saving} className="btn btn-secondary">
                  {saving ? 'Adding…' : 'Add now'}
                </button>
              )}
             
              {step < LAST_STEP ? (
                <button onClick={goNext} className="btn btn-primary">
                  Next
                  <Icon path={ICONS.chevronR} size={14} />
                </button>
              ) : (
                <button onClick={handleSingleSubmit} disabled={saving} className="btn btn-primary">
                  {saving && (
                    <span className="w-3.5 h-3.5 rounded-full animate-spin" style={{
                      // ⚠ was border-white/40 border-t-white — a literal white
                      //   on a button whose own colour comes from a token.
                      border: '2px solid rgba(255,255,255,.4)',
                      borderTopColor: 'var(--text-inverse)',
                    }} />
                  )}
                  {saving ? 'Adding…' : 'Add member'}
                </button>
              )}
            </div>
          </>
        )}

        {/* ── BULK TAB ────────────────────────────────────────────────────── */}
        {tab === 'bulk' && (
          <>
            {bulkResult ? (
              <BulkResultsSummary
                summary={bulkResult.summary}
                results={bulkResult.results}
                onClose={onClose}
                onReset={resetBulk}
              />
            ) : (
              <>
                <div className="modal-body space-y-4">

                  <div className="card card-body flex items-center justify-between">
                    <div>
                      <p className="font-medium text-sm text-[var(--text-primary)]">Download template</p>
                      <p className="form-hint mt-0.5">
                        Fill in the spreadsheet, then upload below.
                        Your KKKT Excel file (.xlsx) is also accepted directly.
                      </p>
                    </div>
                    <button onClick={downloadTemplate} className="btn btn-secondary btn-sm">
                      <Icon path={ICONS.download} size={13} />
                      .xlsx
                    </button>
                  </div>

                  {!bulkRows && (
                    <div
                      onDragOver={e => { e.preventDefault(); setIsDragging(true); }}
                      onDragLeave={() => setIsDragging(false)}
                      onDrop={handleDrop}
                      onClick={() => fileInputRef.current?.click()}
                      className={`border-2 border-dashed rounded-lg px-6 py-10 flex flex-col items-center text-center cursor-pointer transition
                        ${isDragging
                          ? 'border-[var(--gold)] bg-[var(--gold-subtle)]'
                          : 'border-[var(--border-default)] hover:border-[var(--border-strong)] hover:bg-[var(--surface-page)]'}`}
                    >
                      <div className="w-10 h-10 rounded-full bg-[var(--surface-page)] flex items-center justify-center mb-3">
                        <Icon path={ICONS.upload} size={18} className="text-[var(--text-tertiary)]" />
                      </div>
                      <p className="text-sm font-medium text-[var(--text-primary)]">
                        Drop your file here, or{' '}
                        <span className="text-[var(--gold)] underline underline-offset-2">browse</span>
                      </p>
                      <p className="form-hint mt-1">
                        .xlsx, .xls, or .csv · up to 1200 members · 5 MB max
                      </p>
                      <p className="form-hint mt-0.5">
                        KKKT Excel (WANAUME &amp; WANAWAKE sheets) processed automatically
                      </p>
                      <input ref={fileInputRef} type="file" accept=".xlsx,.xls,.csv"
                        onChange={handleFileInput} className="hidden" />
                    </div>
                  )}

                  {parseError && (
                    <div className="banner banner-danger">
                      <Icon path={ICONS.alert} size={15} className="flex-shrink-0 mt-0.5" />
                      <div>
                        <p className="font-medium text-sm">Could not read file</p>
                        <p className="text-xs mt-0.5 opacity-80">{parseError}</p>
                      </div>
                    </div>
                  )}

                  {bulkRows && (
                    <>
                      <div className="flex items-center justify-between">
                        <p className="stat-label">Preview — {bulkFile?.name}</p>
                        <button onClick={resetBulk}
                          className="text-xs text-[var(--text-tertiary)] hover:text-[var(--text-primary)] underline underline-offset-2 transition">
                          Replace file
                        </button>
                      </div>
                      <BulkPreviewTable rows={bulkRows} onRemove={removeRow} />
                    </>
                  )}
                </div>

                <div className="modal-footer">
                  <button onClick={onClose} className="btn btn-secondary">Cancel</button>
                  <button
                    onClick={handleBulkUpload}
                    disabled={!bulkRows || uploading || bulkRows.filter(r => !r._errors?.length).length === 0}
                    className="btn btn-primary"
                  >
                    {uploading && (
                      <span className="w-3.5 h-3.5 rounded-full animate-spin" style={{
                      // ⚠ was border-white/40 border-t-white — a literal white
                      //   on a button whose own colour comes from a token.
                      border: '2px solid rgba(255,255,255,.4)',
                      borderTopColor: 'var(--text-inverse)',
                    }} />
                    )}
                    {uploading
                      ? 'Uploading…'
                      : bulkRows
                        ? `Add ${bulkRows.filter(r => !r._errors?.length).length} members`
                        : 'Add members'}
                  </button>
                </div>
              </>
            )}
          </>
        )}

      </div>
    </div>
  );
}