'use client';

import { useState, useEffect, useCallback, useRef } from 'react';
import { useAuth } from '../../hooks/useAuth';
import { useTranslation } from '../../lib/i18n';
import { userApi, dependantApi, groupApi, commitmentApi } from '../../lib/api';
import R2UploadService from '../../lib/r2UploadService';
import { JUMUIYA_LIST } from '../../lib/constants';
// BSS-KKKT-2026-027 — a member may hold more than one role, and the card
// below used to print users.role raw.
import { allRoleLabels } from '../../lib/permissions';

/* ─── Structure ───────────────────────────────────────────────────────────────
 * TAARIFA MUHIMU (prerequisite) — six fields, always open, saved on their own:
 *   Namba ya Ahadi · Hali ya Ndoa · Jumuiya · Mzee wa Kanisa
 *   Ubatizo (Ndio/Hapana) · Kipaimara (Ndio/Hapana)
 * Everything else is TAARIFA ZA ZIADA (advanced) — collapsed by default, the
 * original seven tabs untouched behind the disclosure.
 *
 * Each of the six owns its field exclusively: the duplicate controls for
 * jumuiya, elder and marital status were removed from the Address and Family
 * tabs so there is only one place to change each value. The exact baptism and
 * confirmation dates stay in the Spiritual tab as optional detail, revealed
 * only once the matching answer here is Ndio.
 *
 * Styling: classes and variables from globals.css. This file previously used
 * stone, amber, red and green Tailwind utilities, none of which exist -
 * theme.colors replaces Tailwind's defaults with navy/gold/neutral/semantic.
 * ──────────────────────────────────────────────────────────────────────────── */

// Schema notes (see migrate-member-profile-02.js):
//   ahadi_number   VARCHAR(32) UNIQUE  - created by migrate-roles-03.js, NOT
//                                        by migration 001, which never
//                                        mentions it. 002 only verifies it,
//                                        which is why its check reports the
//                                        column missing if 03 has not run.
//                                        Digits only; see config/ahadiNumber.js
//   is_baptized    TINYINT(1)          - added by migration 002
//   is_confirmed   TINYINT(1)          - added by migration 002
//   marital_status ENUM                - 002 adds 'Anaishi na mtu'
// Until 002 runs, the Ndio/Hapana answers fall back to "a date is present",
// so the screen still works - it just cannot record a Ndio without a date.
// Every name written here must also be in userApi.update's column whitelist.

// ── Icons ─────────────────────────────────────────────────────────────────
const Icon = ({ path, size = 18, className = '', style }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none"
    stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round"
    className={className} style={style}>
    <path d={path} />
  </svg>
);
const icons = {
  user:      'M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2M12 3a4 4 0 1 0 0 8 4 4 0 0 0 0-8z',
  lock:      'M19 11H5a2 2 0 0 0-2 2v7a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7a2 2 0 0 0-2-2zM7 11V7a5 5 0 0 1 10 0v4',
  heart:     'M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z',
  briefcase: 'M20 7H4a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2zM16 7V5a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v2',
  mapPin:    'M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0zM12 10a1 1 0 1 0 0-2 1 1 0 0 0 0 2z',
  users:     'M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2M9 3a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM23 21v-2a4 4 0 0 1-3-3.87M16 3.13a4 4 0 0 1 0 7.75',
  check:     'M20 6L9 17l-5-5',
  plus:      'M12 5v14M5 12h14',
  trash:     'M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6',
  eye:       'M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8zM12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z',
  eyeOff:    'M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24M1 1l22 22',
  cross:     'M12 2v20M2 12h20',
  upload:    'M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M17 8l-5-5-5 5M12 3v12',
  file:      'M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8zM14 2v6h6',
  camera:    'M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2zM12 17a4 4 0 1 0 0-8 4 4 0 0 0 0 8z',
  x:         'M18 6L6 18M6 6l12 12',
  chevron:   'M6 9l6 6 6-6',
  tag:       'M20.59 13.41l-7.17 7.17a2 2 0 0 1-2.83 0L2 12V2h10l8.59 8.59a2 2 0 0 1 0 2.82zM7 7h.01',
};

/**
 * The year the member is committing FOR.
 * Ref: BSS-KKKT-2026-019
 *
 * The parish opens next year's pledges towards the end of the current one, so
 * from October the form commits for the year ahead: in December 2026 that is
 * 2027. Hardcoding 2027 would have quietly stopped being true next December
 * and nobody would have noticed until members committed against a closed year.
 *
 * The heading always prints the year, so which year is being committed is
 * never left to be inferred.
 */
function commitmentYear(now = new Date()) {
  return now.getMonth() >= 9 ? now.getFullYear() + 1 : now.getFullYear();
}

const money = (n) => new Intl.NumberFormat('en-TZ').format(Number(n || 0));

/** Digits only — the server strips separators, but never let a letter leave here. */
const amountDigits = (v) => String(v ?? '').replace(/[^0-9]/g, '').slice(0, 12);

// ── Labels for the prerequisite block ─────────────────────────────────────
// Kept local so the screen does not depend on new i18n keys existing yet.
// Move them into lib/i18n when convenient and swap L() for t().
const LABELS = {
  essentials:    { sw: 'Taarifa Muhimu',  en: 'Essential information' },
  essentialsSub: { sw: 'Sehemu hizi sita zinahitajika kwa daftari la usharika.',
                   en: 'These six fields are required for the parish register.' },
  pledgeNo:      { sw: 'Namba ya Ahadi',  en: 'Pledge number' },
  pledgeHint:    { sw: 'Namba kwenye kadi yako ya ahadi. Ukiiacha wazi haitabadilika — Fedha na Mipango peke yake inaweza kuiondoa.',
                   en: 'The number on your pledge card. Leaving it blank changes nothing — only Fedha na Mipango can remove one.' },
  marital:       { sw: 'Hali ya Ndoa',    en: 'Marital status' },
  jumuiya:       { sw: 'Jumuiya',         en: 'Jumuiya' },
  elder:         { sw: 'Mzee wa Kanisa',  en: 'Church elder' },
  elderPhone:    { sw: 'Simu ya Mzee',    en: "Elder's phone" },
  baptism:       { sw: 'Ubatizo',         en: 'Baptised' },
  confirmation:  { sw: 'Kipaimara',       en: 'Confirmed' },
  yes:           { sw: 'Ndio',            en: 'Yes' },
  no:            { sw: 'Hapana',          en: 'No' },
  select:        { sw: 'Chagua',          en: 'Select' },
  advanced:      { sw: 'Taarifa za Ziada', en: 'Additional information' },
  advancedSub:   { sw: 'Hiari. Unaweza kukamilisha wakati wowote.',
                   en: 'Optional. You can complete these any time.' },
  open:          { sw: 'Fungua',          en: 'Open' },
  close:         { sw: 'Funga',           en: 'Close' },
  done:          { sw: 'zimekamilika',    en: 'complete' },
  allDone:       { sw: 'Taarifa muhimu zote zimekamilika.',
                   en: 'All essential information is complete.' },
  changeIn:      { sw: 'Ibadilishe katika Taarifa Muhimu juu.',
                   en: 'Change this in Essential information above.' },
  optionalDate:  { sw: 'Tarehe (hiari)',  en: 'Date (optional)' },
  notBaptised:   { sw: 'Jibu "Ndio" kwenye Ubatizo juu kuweka tarehe.',
                   en: 'Answer "Yes" to Baptised above to record a date.' },
  notConfirmed:  { sw: 'Jibu "Ndio" kwenye Kipaimara juu kuweka tarehe.',
                   en: 'Answer "Yes" to Confirmed above to record a date.' },
  pledges:       { sw: 'Ahadi za Mwaka',  en: 'Annual pledges' },
  pledgesSub:    { sw: 'Kiasi unachojitolea kutoa kwa mwaka mzima kwa kila ahadi ya kanisa.',
                   en: 'The amount you commit to give over the whole year, for each church pledge.' },
  pledgesNone:   { sw: 'Fedha na Mipango hawajafungua ahadi za mwaka huu bado.',
                   en: 'Fedha na Mipango have not opened this year\u2019s pledges yet.' },
  pledgeNeedNo:  { sw: 'Weka Namba ya Ahadi juu, hifadhi, kisha uweke ahadi zako.',
                   en: 'Record your pledge number above, save, then commit your amounts.' },
  pledgeCommitted: { sw: 'Imekwisha wekwa. Wasiliana na Fedha na Mipango kuibadilisha.',
                     en: 'Committed. Contact Fedha na Mipango to change it.' },
  pledgeAwaiting:  { sw: 'Inasubiri idhini ya Fedha na Mipango.',
                     en: 'Awaiting authorisation from Fedha na Mipango.' },
  pledgeNotYet:  { sw: 'Bado hujaweka',   en: 'Not committed yet' },
  pledgeTotal:   { sw: 'Jumla',           en: 'Total' },
  perYear:       { sw: 'kwa mwaka',       en: 'per year' },
  pledgeOnce:    { sw: 'Unaweka kiasi mara moja; baada ya hapo Fedha na Mipango peke yao wanaweza kukibadilisha.',
                   en: 'You set the amount once; after that only Fedha na Mipango can change it.' },

  /* ⚠ THE TWO STATUSES THIS SCREEN COULD NOT SHOW (BSS-KKKT-2026-065).
   *
   *   routes/auth.js holds the real list and accepts NINE values. This screen
   *   offered seven: Mgane (widow) and Tengana (separated) were missing.
   *
   *   A widow opening her own profile therefore found Hali ya Ndoa showing
   *   "Chagua" — a <select> whose value matches no <option> falls back to the
   *   first one — while her status sat correctly in the database. The Family
   *   tab's banner read "Hali ya Ndoa: —" for the same reason. And this is one
   *   of the SIX REQUIRED fields the page counts towards its own completeness
   *   badge, so she was shown a blank for a field the page called complete.
   *
   *   The real hazard was the repair: seeing a blank on a required field, the
   *   obvious thing to do is pick something — and that overwrites a true
   *   status with a guess.
   *
   *   i18n has no marital_mgane or marital_tengana key, so the labels are
   *   local, which is the pattern this file's own header sets out for exactly
   *   this case. Move them to lib/i18n and swap in t() when convenient.
   */
  maritalMgane:   { sw: 'Mgane',   en: 'Widow' },
  maritalTengana: { sw: 'Tengana', en: 'Separated' },
  isStudent:       { sw: 'Mimi ni mwanafunzi', en: 'I am a student' },
  schoolName:      { sw: 'Shule / Chuo', en: 'School or college' },
  studentUntil:    { sw: 'Mwanafunzi hadi (hiari)', en: 'Student until (optional)' },
  studentParentNo: { sw: 'Namba ya Ahadi ya mzazi au mlezi', en: "Parent or guardian's pledge number" },
  studentLinked:   { sw: 'Umeunganishwa na mzazi au mlezi wako.', en: 'You are linked to your parent or guardian.' },
  studentWaiting:  { sw: 'Inasubiri mzazi au mlezi asajiliwe.', en: 'Waiting for your parent or guardian to be registered.' },
  studentHint:     { sw: 'Weka namba ya ahadi ya mzazi au mlezi wako.', en: "Enter your parent or guardian's pledge number." },
};

// ── Primitives on the design system ───────────────────────────────────────
function Grid({ children, min = 240, style }) {
  return (
    <div style={{
      display: 'grid',
      gridTemplateColumns: `repeat(auto-fit, minmax(${min}px, 1fr))`,
      gap: '1rem',
      ...style,
    }}>
      {children}
    </div>
  );
}

function Field({ label, hint, error, children, span = false, id }) {
  return (
    <div className="form-group" style={span ? { gridColumn: '1 / -1' } : undefined}>
      {label && <label className="form-label" htmlFor={id}>{label}</label>}
      {children}
      {hint  && <p className="form-hint">{hint}</p>}
      {error && <p className="form-error">{error}</p>}
    </div>
  );
}

const Input  = ({ className = '', ...p }) => <input  className={`input ${className}`.trim()} {...p} />;
const Select = ({ className = '', children, ...p }) => (
  <select className={`select ${className}`.trim()} {...p}>{children}</select>
);

function TinyCross({ style }) {
  return (
    <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden
      style={{ color: 'var(--gold)', flexShrink: 0, ...style }}>
      <line x1="6" y1="1" x2="6" y2="11" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
      <line x1="1" y1="6" x2="11" y2="6" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
    </svg>
  );
}

function Spinner({ size = 20 }) {
  return (
    <span className="animate-spin" style={{
      display: 'inline-block', width: size, height: size, borderRadius: '50%',
      border: '2px solid var(--border-default)', borderTopColor: 'var(--gold)',
      flexShrink: 0,
    }} />
  );
}

function SubHeading({ children }) {
  return (
    <div className="divider-label" style={{ margin: '0 0 1rem' }}>
      <span style={{ flex: '0 0 auto' }}>{children}</span>
    </div>
  );
}

function ServiceCheck({ id, label, checked, onChange }) {
  return (
    <div className="field-row">
      <input id={id} type="checkbox" className="checkbox" checked={checked} onChange={onChange} />
      <label htmlFor={id}>{label}</label>
    </div>
  );
}

function ProgressRing({ percent, size = 64 }) {
  const r = (size - 6) / 2;
  const circ = 2 * Math.PI * r;
  const offset = circ - (percent / 100) * circ;
  return (
    <svg width={size} height={size} style={{ position: 'absolute', inset: 0, transform: 'rotate(-90deg)' }}>
      <circle cx={size/2} cy={size/2} r={r} fill="none" stroke="rgba(255,255,255,0.25)" strokeWidth="3" />
      <circle cx={size/2} cy={size/2} r={r} fill="none" stroke="var(--text-inverse)" strokeWidth="3"
        strokeDasharray={circ} strokeDashoffset={offset}
        strokeLinecap="round" style={{ transition: 'stroke-dashoffset 0.2s' }} />
    </svg>
  );
}

function SaveBtn({ saving, saved, onClick, label, savedLabel, loadingLabel, className = '' }) {
  return (
    <button
      onClick={onClick}
      disabled={saving}
      className={`btn btn-primary ${className}`.trim()}
      style={saved ? { background: 'var(--success)', borderColor: 'var(--success)' } : undefined}
    >
      {saving
        ? <span className="animate-spin" style={{
            width: 15, height: 15, borderRadius: '50%', flexShrink: 0,
            border: '2px solid rgba(255,255,255,0.35)', borderTopColor: 'var(--text-inverse)',
            display: 'inline-block',
          }} />
        : <Icon path={saved ? icons.check : icons.upload} size={15} />
      }
      <span>{saving ? loadingLabel : saved ? savedLabel : label}</span>
    </button>
  );
}

// ════════════════════════════════════════════════════════════════════════════
export default function ProfilePage() {

  const { user: authUser, lang, access } = useAuth();
  const { t } = useTranslation(lang);

  // Membership status, is_active and group_id are administrative — see the
  // gate in userController.updateUser. Same expression as the members screen.
  const canAdminister = Boolean(access?.can('tehama', 'manage') || access?.isSuperAdmin);
  const L = key => LABELS[key][lang === 'sw' ? 'sw' : 'en'];

  const TABS = [
    { id: 'personal',   label: t('tab_personal'),   icon: icons.user },
    { id: 'family',     label: t('tab_family'),      icon: icons.heart },
    { id: 'work',       label: t('tab_work'),        icon: icons.briefcase },
    { id: 'address',    label: t('tab_address'),     icon: icons.mapPin },
    { id: 'spiritual',  label: t('tab_spiritual'),   icon: icons.cross },
    { id: 'dependants', label: t('tab_dependants'),  icon: icons.users },
    { id: 'security',   label: t('tab_security'),    icon: icons.lock },
  ];

  const MEMBER_STATUS = [
    { value: 'hai',       label: t('status_hai') },
    { value: 'amehamia',  label: t('status_amehamia') },
    { value: 'amefariki', label: t('status_amefariki') },
  ];
  /**
   * All NINE values routes/auth.js accepts, in the order the register uses:
   * married, single, widowed, then the rest. Mgane and Tengana were missing —
   * see the note by LABELS.maritalMgane.
   *
   * ⚠ THIS LIST EXISTS IN FOUR PLACES AND NO TWO AGREED. routes/auth.js has
   *   nine; AdminAddMemberModal has nine; app/dashboard/members/page.jsx has
   *   eight (no 'Anaishi na mtu', so a cohabiting member's status reads blank
   *   in the register exactly as a widow's did here); this screen had seven.
   *   The same shape as the role map that printed snake_case — one truth on
   *   the server, copies on the client, and the copies drift.
   *
   *   The fix is one exported list consumed by all three, next to JUMUIYA_LIST
   *   in lib/constants.js, mirrored from routes/auth.js. Not done here because
   *   it touches two screens this change is not about; the register's gap is
   *   flagged rather than fixed.
   */
  const MARITAL_STATUS = [
    { value: 'Ameoa',          label: t('marital_ameoa') },
    { value: 'Ameolewa',       label: t('marital_ameolewa') },
    { value: 'Hajaoa',         label: t('marital_hajaoa') },
    { value: 'Hajaolewa',      label: t('marital_hajaolewa') },
    { value: 'Mjane',          label: t('marital_mjane') },
    { value: 'Mgane',          label: L('maritalMgane') },
    { value: 'Talikiwa',       label: t('marital_talaka') },   // ENUM value; label unchanged
    { value: 'Tengana',        label: L('maritalTengana') },
    { value: 'Anaishi na mtu', label: t('marital_cohabiting') },
  ];
  const MARRIAGE_TYPE = [
    { value: 'Kikristo',      label: t('marriage_church') },
    { value: 'Siya Kikristo', label: t('marriage_civil') },
  ];

  const [showAdvanced, setShowAdvanced] = useState(false);
  const [activeTab, setActiveTab] = useState('personal');
  const [profile,   setProfile]   = useState(null);
  const [loading,   setLoading]   = useState(true);
  const [error,     setError]     = useState(null);

  const [sectionState, setSectionState] = useState({});
  const setSaving = (key, val) =>
    setSectionState(s => ({ ...s, [key]: { ...s[key], saving: val } }));
  const setSaved = (key, val) =>
    setSectionState(s => ({ ...s, [key]: { ...s[key], saved: val } }));
  const ss = key => ({
    saving: sectionState[key]?.saving ?? false,
    saved:  sectionState[key]?.saved  ?? false,
  });

  const [photoStage,    setPhotoStage]    = useState('idle');
  const [photoProgress, setPhotoProgress] = useState(0);
  const [photoError,    setPhotoError]    = useState(null);
  const photoInputRef = useRef(null);

  const [cvStage,    setCvStage]    = useState('idle');
  const [cvProgress, setCvProgress] = useState(0);
  const [cvFileName, setCvFileName] = useState(null);
  const [cvError,    setCvError]    = useState(null);
  const cvInputRef = useRef(null);

  const spiritualFetched = useRef(false);

  const [spiritualGroups,  setSpiritualGroups] = useState({ ministries: [], committees: [] });
  const [memberGroupIds,   setMemberGroupIds]  = useState([]);
  const [minLoading,       setMinLoading]  = useState(false);

  const [dependants, setDependants] = useState([]);
  const [depLoading, setDepLoading] = useState(false);
  const [depForm,    setDepForm]    = useState({ full_name: '', relationship: '', date_of_birth: '' });
  const [depError,   setDepError]   = useState('');

  // ── Annual pledge commitments (BSS-KKKT-2026-019) ───────────────────────
  // commitYear is fixed for the life of the mount rather than recomputed on
  // every render: a member filling the form across midnight on 30 September
  // would otherwise watch the heading change year under them mid-edit.
  const [commitYear] = useState(() => commitmentYear());
  const [commitments,    setCommitments]    = useState(null);   // null = not loaded
  const [commitDraft,    setCommitDraft]    = useState({});     // campaign_id → digits
  const [commitCanCommit, setCommitCanCommit] = useState(false);
  const [commitNote,     setCommitNote]     = useState(null);

  // Save failures, shown in the page rather than in a native alert().
  const [notice, setNotice] = useState(null);   // { kind: 'error', text }

  const [pwForm,  setPwForm]  = useState({ current_password: '', new_password: '', confirm: '' });
  const [pwError, setPwError] = useState('');
  const [showPw,  setShowPw]  = useState({ current_password: false, new_password: false, confirm: false });

  useEffect(() => {
    if (!authUser?.id) return;
    setLoading(true);
    userApi.getOne(authUser.id)
      .then(res => { setProfile(res.data.data ?? res.data); setError(null); })
      .catch(() => setError('Could not load profile. Please refresh.'))
      .finally(() => setLoading(false));
  }, [authUser?.id]);

  // The pledge block sits on the PRIMARY form, so it loads with the page
  // rather than on a tab. A failure here must not blank the essentials: the
  // six fields above are independent of it, so the list is simply left null
  // and the block reports that it could not load.
  const loadCommitments = useCallback(async () => {
    if (!authUser?.id) return;
    try {
      const res = await commitmentApi.list(commitYear);
      const d = res.data?.data ?? {};
      setCommitments(d.campaigns ?? []);
      setCommitCanCommit(Boolean(d.can_commit));
      // Seed the draft from committed figures so the boxes are not blank for
      // amounts that already exist; open ones stay empty.
      setCommitDraft(prev => {
        const next = { ...prev };
        for (const c of d.campaigns ?? []) {
          if (next[c.campaign_id] === undefined) {
            next[c.campaign_id] = c.amount === null ? '' : String(c.amount);
          }
        }
        return next;
      });
    } catch {
      setCommitments([]);
      setCommitCanCommit(false);
    }
  }, [authUser?.id, commitYear]);

  useEffect(() => { loadCommitments(); }, [loadCommitments]);

  // Spiritual groups load when the Spiritual tab is first opened inside the
  // advanced disclosure.
  useEffect(() => {
    if (!authUser?.id) return;
    if (!showAdvanced || activeTab !== 'spiritual') return;
    if (spiritualFetched.current) return;
    spiritualFetched.current = true;

    setMinLoading(true);
    Promise.all([
      groupApi.getAll({ types: 'huduma,kwaya,idara,kamati' }),
      groupApi.getMemberGroups(authUser.id),
    ])
      .then(([allGroups, memberGroups]) => {
        const groups = allGroups.data.data ?? [];
        const ministryTypes = ['huduma', 'kwaya', 'idara'];
        setSpiritualGroups({
          ministries: groups.filter(g => ministryTypes.includes(g.type)),
          committees: groups.filter(g => g.type === 'kamati'),
        });
        setMemberGroupIds(
          (memberGroups.data.data ?? []).map(m => Number(m.group_id ?? m.id))
        );
      })
      .catch((err) => {
        console.error('spiritual fetch error:', err);
        spiritualFetched.current = false;
      })
      .finally(() => setMinLoading(false));
  }, [authUser?.id, activeTab, showAdvanced]);

  useEffect(() => {
    if (!authUser?.id) return;
    if (!showAdvanced || activeTab !== 'dependants') return;
    setDepLoading(true);
    dependantApi.getAll(authUser.id)
      .then(res => setDependants(res.data.data ?? []))
      .catch(() => {})
      .finally(() => setDepLoading(false));
  }, [authUser?.id, activeTab, showAdvanced]);

  const setField = useCallback((key, val) =>
    setProfile(p => p ? { ...p, [key]: val } : p), []);

  const saveSection = async (sectionKey, payload) => {
    setNotice(null);
    setSaving(sectionKey, true);
    try {
      const res = await userApi.update(authUser.id, payload);

      // Sync the saved keys back from the server's own row. The server does
      // not always store what was typed: 0421 is canonicalised to 421, and a
      // blank Namba ya Ahadi from the member themselves is IGNORED rather
      // than clearing a number already issued (only Fedha may un-issue one —
      // see userController.updateUser). Without this the screen would keep
      // showing the empty box, the save would report success, and the number
      // would still be in the database with nothing to explain the mismatch.
      //
      // Only the keys this section posted are copied, so a half-finished edit
      // in another collapsed section is not overwritten.
      const row = res?.data?.data;
      if (row) {
        setProfile(prev => {
          if (!prev) return prev;
          const next = { ...prev };
          const synced = 'ahadi_number' in payload
            ? [...Object.keys(payload), 'claimed_ahadi', 'pledge_holder_id']
            : Object.keys(payload);
          for (const k of synced) {
            if (Object.prototype.hasOwnProperty.call(row, k)) next[k] = row[k];
          }
          return next;
        });
      }

      setSaved(sectionKey, true);
      setTimeout(() => setSaved(sectionKey, false), 2500);
      return true;
    } catch (err) {
      // ⚠ was alert(). A native dialog blocks the page, cannot be styled, is
      //   dismissed by a stray Enter before it has been read, and on a phone
      //   reads as a browser warning rather than as this app saying something.
      //   The message now lands in the page, beside the Save button that
      //   failed, and stays there until the next attempt.
      setNotice({
        kind: 'error',
        text: err?.response?.data?.message ?? 'Save failed. Please try again.',
      });
      return false;
    } finally {
      setSaving(sectionKey, false);
    }
  };

  async function handlePhotoChange(e) {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = '';
    setPhotoError(null);
    setPhotoProgress(0);
    if (file.size > 5 * 1024 * 1024) { setPhotoError('Image must be under 5 MB.'); return; }
    const localPreview = URL.createObjectURL(file);
    setField('_photoPreview', localPreview);
    try {
      setPhotoStage('uploading');
      const result = await R2UploadService.uploadFromFile({
        file, folder: 'church_portal/profile_photos',
        onProgress: pct => setPhotoProgress(pct),
      });
      setPhotoStage('saving');
      await userApi.update(authUser.id, { profile_photo_url: result.secureUrl });
      setField('profile_photo_url', result.secureUrl);
      setField('_photoPreview', null);
      URL.revokeObjectURL(localPreview);
      setPhotoStage('done');
      setTimeout(() => setPhotoStage('idle'), 2000);
    } catch {
      setPhotoError('Photo upload failed. Please try again.');
      setField('_photoPreview', null);
      URL.revokeObjectURL(localPreview);
      setPhotoStage('idle');
    }
  }

  async function handleCvChange(e) {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = '';
    setCvError(null);
    setCvProgress(0);
    setCvFileName(file.name);
    if (file.size > 10 * 1024 * 1024) { setCvError('CV must be under 10 MB.'); setCvFileName(null); return; }
    try {
      setCvStage('uploading');
      const result = await R2UploadService.uploadFromFile({
        file, folder: 'church_portal/cvs',
        onProgress: pct => setCvProgress(pct),
      });
      setCvStage('saving');
      await userApi.update(authUser.id, { cv_url: result.secureUrl });
      setField('cv_url', result.secureUrl);
      setCvStage('done');
      setTimeout(() => setCvStage('idle'), 2000);
    } catch {
      setCvError('CV upload failed. Please try again.');
      setCvStage('idle');
      setCvFileName(null);
    }
  }

  // ── Ubatizo / Kipaimara as Ndio / Hapana ────────────────────────────────
  // Reads the boolean when the column exists, otherwise infers "Ndio" from a
  // stored date. Returns true | false | null (null = not yet answered).
const answer = (bool, date) => {
  if (bool === true  || bool === 1 || bool === '1') return true;
  if (bool === false || bool === 0 || bool === '0') return false;
  return date ? true : null;
};

  const baptized  = profile ? answer(profile.is_baptized,  profile.baptism_date)      : null;
  const confirmed = profile ? answer(profile.is_confirmed, profile.confirmation_date) : null;

  const setAnswer = (boolKey, dateKey) => (value) => {
    if (value === '') { setField(boolKey, null); return; }
    const yes = value === 'yes';
    setField(boolKey, yes);
    if (!yes) setField(dateKey, null);   // Hapana clears any stored date
  };

  const toSelect = v => (v === true ? 'yes' : v === false ? 'no' : '');

  // ── Prerequisite completeness ───────────────────────────────────────────
  // Campaigns that count towards the badge: the ones the member can act on,
  // plus the ones already settled. A campaign locked for want of a pledge
  // number is left OUT — the number is itself one of the six above, so
  // counting its consequence as well would hold the score below 100% for a
  // reason already on screen and make the bar impossible to finish.
  const countableCommitments = (commitments ?? []).filter(
    c => c.locked !== 'no_number' && c.locked !== 'not_live'
  );

  const essentials = profile ? [
    !!(profile.ahadi_number || profile.claimed_ahadi || profile.pledge_holder_id),
    !!profile.marital_status,
    !!profile.jumuiya,
    !!profile.elder_name,
    baptized  !== null,
    confirmed !== null,
    // Committed or awaiting a decision both count as answered; only 'open'
    // is outstanding.
    ...countableCommitments.map(c => c.state !== 'open'),
  ] : [];
  const filled = essentials.filter(Boolean).length;
  const total  = essentials.length || 6;
  const pct    = Math.round((filled / total) * 100);

  // Only open campaigns are editable, so only those are sent.
  const openCommitments = (commitments ?? []).filter(c => c.locked === null);
  const committedTotal  = (commitments ?? [])
    .filter(c => c.state === 'committed' || c.state === 'awaiting')
    .reduce((sum, c) => sum + Number(c.amount || 0), 0);

  /**
   * Saves the six fields, then the pledge commitments.
   *
   * ⚠ SEQUENTIAL, NOT Promise.all. Committing requires a pledge number on the
   * account, and a member typing their Namba ya Ahadi and their pledge amount
   * in the same visit is the ordinary first-time case. Run in parallel, the
   * commitment would reach a server that has not yet seen the number and come
   * back NO_AHADI_NUMBER — on the one save where it matters most.
   */
  const saveEssentials = async () => {
    setCommitNote(null);

    const ok = await saveSection('essentials', {
      is_student:     Boolean(Number(profile.is_student)),
      school_name:    Number(profile.is_student) ? (profile.school_name || null) : null,
      student_until:  Number(profile.is_student) ? (profile.student_until?.split('T')[0] || null) : null,
      ahadi_number:   profile.ahadi_number   ?? null,
      marital_status: profile.marital_status ?? null,
      jumuiya:        profile.jumuiya        ?? null,
      elder_name:     profile.elder_name     ?? null,
      elder_phone:    profile.elder_phone    ?? null,
      is_baptized:    baptized,
      is_confirmed:   confirmed,
      baptism_date:      baptized  ? (profile.baptism_date      || null) : null,
      confirmation_date: confirmed ? (profile.confirmation_date || null) : null,
    });
    // The pledge number may have failed validation; committing against a
    // number the server rejected would be worse than not committing.
    if (!ok) return;

    // Empty boxes are not sent. A blank is "I have not decided", which is
    // what a placeholder already means — sending 0 would record a stated
    // commitment of nothing and lock the field on a member who simply
    // skipped it.
    const payload = openCommitments
      .map(c => ({ campaign_id: c.campaign_id, digits: amountDigits(commitDraft[c.campaign_id]) }))
      .filter(x => x.digits !== '')
      .map(x => ({ campaign_id: x.campaign_id, annual_amount: Number(x.digits) }));

    if (!payload.length) { await loadCommitments(); return; }

    setSaving('essentials', true);
    try {
      const res     = await commitmentApi.save(commitYear, payload);
      const results = res.data?.data?.results ?? [];
      const blocked = results.filter(r => r.outcome !== 'committed');
      if (blocked.length) {
        setCommitNote({
          kind: 'warn',
          text: blocked
            .map(r => `${r.campaign_name ?? r.campaign_id}: ${
              r.outcome === 'already_committed'      ? L('pledgeCommitted')
              : r.outcome === 'awaiting_authorisation' ? L('pledgeAwaiting')
              : r.outcome === 'changed_meanwhile'      ? L('pledgeAwaiting')
              : r.outcome === 'invalid_amount'         ? (lang === 'sw' ? 'Kiasi si sahihi' : 'Invalid amount')
              : r.outcome
            }`)
            .join(' · '),
        });
      } else {
        setSaved('essentials', true);
        setTimeout(() => setSaved('essentials', false), 2500);
      }
    } catch (err) {
      setCommitNote({
        kind: 'error',
        text: err?.response?.data?.message
          ?? (lang === 'sw' ? 'Imeshindwa kuhifadhi ahadi.' : 'Could not save the pledges.'),
      });
    } finally {
      setSaving('essentials', false);
      await loadCommitments();
    }
  };

  const savePersonal = () => saveSection('personal', {
    full_name: profile.full_name, email: profile.email, phone: profile.phone,
    gender: profile.gender, date_of_birth: profile.date_of_birth,
    place_of_birth: profile.place_of_birth, member_since: profile.member_since,
    // Sent only when the caller can actually write it; the server would drop
    // it anyway, but sending a field that is always ignored hides real bugs.
    ...(canAdminister ? { member_status: profile.member_status } : {}),
    willing_to_volunteer: profile.willing_to_volunteer,
  });

  const saveFamily = () => {
    const married = ['Ameoa', 'Ameolewa'].includes(profile.marital_status);
    const cohab   = profile.marital_status === 'Anaishi na mtu';
    return saveSection('family', {
      marriage_type:           married ? profile.marriage_type           : null,
      marriage_date:           married ? profile.marriage_date           : null,
      marriage_place:          married ? profile.marriage_place          : null,
      spouse_name:             married ? profile.spouse_name             : null,
      spouse_phone:            married ? profile.spouse_phone            : null,
      cohabiting_partner_name: cohab   ? profile.cohabiting_partner_name : null,
    });
  };

  const saveWork = () => saveSection('work', {
    occupation: profile.occupation, workplace: profile.workplace,
    education: profile.education, profession: profile.profession,
  });

  // street / district / region / postal_code are not columns on users and have
  // no control on this screen, so they are no longer sent. area_name, block_no
  // and slp do exist but have no control yet - add fields before sending them.
  const saveAddress = () => saveSection('address', {
    previous_church: profile.previous_church,
    neighbour_member_name: profile.neighbour_member_name,
    neighbour_member_phone: profile.neighbour_member_phone,
  });

  // Spiritual now carries only the optional dates plus group membership;
  // the Ndio/Hapana answers belong to the prerequisite block.
  /**
   * Two independent writes: the sacrament dates, and group membership.
   *
   * ⚠ This was Promise.all inside one try/catch, so if the group sync failed
   *   the dates had ALREADY been written — and the member was told "Save
   *   failed. Please try again." Pressing Save again rewrote dates that were
   *   never the problem, and the real failure was never named. One rejection
   *   reported both halves as lost.
   *
   *   allSettled, and each half reports itself.
   */
  const saveSpiritual = async () => {
    setNotice(null);
    setSaving('spiritual', true);
    try {
      const [dates, groups] = await Promise.allSettled([
        userApi.update(authUser.id, {
          baptism_date:      baptized  ? (profile.baptism_date      || null) : null,
          confirmation_date: confirmed ? (profile.confirmation_date || null) : null,
          takes_communion:   profile.takes_communion ?? false,
        }),
        groupApi.syncMemberGroups(authUser.id, memberGroupIds),
      ]);

      const failed = [];
      const reason = (r) =>
        r.reason?.response?.data?.message ?? r.reason?.message ?? 'failed';
      if (dates.status  === 'rejected') failed.push(`${t('profile_sacraments')}: ${reason(dates)}`);
      if (groups.status === 'rejected') failed.push(`${t('profile_ministries')}: ${reason(groups)}`);

      if (failed.length) {
        setNotice({ kind: 'error', text: failed.join(' · ') });
      } else {
        setSaved('spiritual', true);
        setTimeout(() => setSaved('spiritual', false), 2500);
      }
    } finally {
      setSaving('spiritual', false);
    }
  };

  const addDependant = async () => {
    if (!depForm.full_name.trim()) { setDepError(t('profile_dep_name_placeholder')); return; }
    setDepError('');
    try {
      const res = await dependantApi.add(authUser.id, depForm);
      setDependants(d => [...d, res.data.data]);
      setDepForm({ full_name: '', relationship: '', date_of_birth: '' });
    } catch (err) {
      setDepError(err?.response?.data?.message ?? 'Could not add dependant.');
    }
  };

  const removeDependant = async (depId) => {
    if (!confirm(t('profile_dep_remove_confirm'))) return;
    try {
      await dependantApi.remove(authUser.id, depId);
      setDependants(d => d.filter(x => x.id !== depId));
    } catch (err) {
      setDepError(err?.response?.data?.message ?? err?.message ?? 'Could not remove dependant.');
    }
  };

  const toggleGroup = (id) => {
    const nid = Number(id);
    setMemberGroupIds(prev =>
      prev.includes(nid) ? prev.filter(x => x !== nid) : [...prev, nid]
    );
  };

  const saveSecurity = async () => {
    if (pwForm.new_password !== pwForm.confirm) { setPwError(t('profile_pw_mismatch')); return; }
    if (pwForm.new_password.length < 8)          { setPwError(t('profile_pw_tooshort')); return; }
    setPwError('');
    setSaving('security', true);
    try {
      await userApi.changePassword(authUser.id, {
        current_password: pwForm.current_password,
        new_password:     pwForm.new_password,
      });
      setSaved('security', true);
      setPwForm({ current_password: '', new_password: '', confirm: '' });
      setTimeout(() => setSaved('security', false), 2500);
    } catch (err) {
      setPwError(err?.response?.data?.message ?? 'Could not change password.');
    } finally {
      setSaving('security', false);
    }
  };

  const isMarried    = ['Ameoa', 'Ameolewa'].includes(profile?.marital_status);
  const isCohabiting = profile?.marital_status === 'Anaishi na mtu';

  const ministryGroups = spiritualGroups.ministries.reduce((acc, g) => {
    const cat = g.type === 'kwaya' ? 'Choir' : g.type === 'idara' ? 'Umoja' : 'Spiritual';
    if (!acc[cat]) acc[cat] = [];
    acc[cat].push(g);
    return acc;
  }, {});

  const avatarSrc = profile?._photoPreview || profile?.profile_photo_url || null;

  /**
   * Every role this member holds, labelled and in the current language.
   *
   * Built from authUser rather than from `profile`, because getOne() returns
   * the member field tier — which carries u.role but NOT u.department, so an
   * admin could not be told apart from another admin. /api/auth/me carries
   * both, plus extra_roles. This is always the viewer's own profile, so the
   * two are the same person.
   *
   * Falls back to the plain role if the session predates 027.
   */
  const roleLine = (authUser
    ? allRoleLabels(authUser, authUser.extra_roles ?? [], lang === 'sw' ? 'sw' : 'en')
    : []
  ).join(' · ');

  if (loading) return (
    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', height: '16rem' }}>
      <Spinner size={24} />
    </div>
  );
  if (error) return (
    <div className="empty-state"><p className="empty-state-body" style={{ color: 'var(--danger)' }}>{error}</p></div>
  );
  if (!profile) return null;

  const marital = MARITAL_STATUS.find(s => s.value === profile.marital_status)?.label;

  return (
    <div style={{ minHeight: '100vh', background: 'var(--surface-page)' }}>

      {/* ── Identity band ───────────────────────────────────────────────
          ⚠ This was TWO bands: a white header strip holding a small cross,
            the words "My profile" and an email, and then a separate card
            below it with the photograph in it. The first held nothing the
            second did not say better, and the member's own photograph — the
            one image on their own page — was a 64px circle inside a framed
            card inside a column.

            One dark band now, like the top of every other screen, with the
            photograph in it at a size you can recognise a face at. The
            upload affordance, the progress ring, the done badge and the
            status dot are all unchanged; only the ground they sit on is. */}
      <div style={{
        background: 'var(--navy-dark)',
        borderBottom: '1px solid var(--border-default)',
        padding: '1.5rem',
      }}>
        <div style={{
          maxWidth: 768, margin: '0 auto',
          display: 'flex', alignItems: 'center', gap: '1.25rem',
        }}>
          <div className="profile-avatar-wrap" style={{ position: 'relative', flexShrink: 0 }}>
            <div className="avatar" style={{ width: 72, height: 72, fontSize: '1.625rem', fontWeight: 700 }}>
              {avatarSrc
                ? <img src={avatarSrc} alt={profile.full_name} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                : (profile.full_name?.trim() || '?')[0].toUpperCase()
              }
            </div>
            {photoStage === 'idle' || photoStage === 'done' ? (
              <label
                className="profile-avatar-overlay"
                title={t('profile_add_photo')}
                style={{
                  position: 'absolute', inset: 0, borderRadius: '50%',
                  display: 'flex', alignItems: 'center', justifyContent: 'center',
                  background: 'rgba(36,19,48,0.55)', cursor: 'pointer',
                  opacity: 0, transition: 'opacity 150ms var(--ease-out)',
                  color: 'var(--text-inverse)',
                }}
              >
                <Icon path={icons.camera} size={20} />
                <input ref={photoInputRef} type="file"
                  accept="image/jpeg,image/png,image/webp"
                  style={{ display: 'none' }} onChange={handlePhotoChange} />
              </label>
            ) : (
              <div style={{
                position: 'absolute', inset: 0, borderRadius: '50%',
                background: 'rgba(36,19,48,0.7)',
                display: 'flex', alignItems: 'center', justifyContent: 'center',
              }}>
                <ProgressRing percent={photoProgress} size={72} />
                <span style={{ position: 'absolute', color: 'var(--text-inverse)', fontSize: 11, fontWeight: 700 }}>
                  {photoStage === 'saving' ? '…' : `${photoProgress}%`}
                </span>
              </div>
            )}
            {photoStage === 'done' && (
              <span style={{
                position: 'absolute', bottom: -2, right: -2, width: 22, height: 22, borderRadius: '50%',
                background: 'var(--success)', border: '2px solid var(--navy-dark)',
                display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--text-inverse)',
              }}>
                <Icon path={icons.check} size={11} />
              </span>
            )}
            {(photoStage === 'idle' || photoStage === 'done') && (
              <span className={`status-dot ${profile.member_status === 'hai' ? 'active' : 'inactive'}`}
                style={{ position: 'absolute', bottom: 1, right: 1, width: 15, height: 15, border: '2px solid var(--navy-dark)' }} />
            )}
          </div>

          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 3 }}>
              <TinyCross />
              <span className="stat-label" style={{ color: 'rgba(255,255,255,.42)' }}>
                {t('profile_my_profile')}
              </span>
            </div>
            <p className="font-display" style={{
              fontSize: 'clamp(19px, 2.2vw, 24px)', fontWeight: 700, letterSpacing: '-0.02em',
              lineHeight: 1.15, color: 'var(--text-inverse)',
              overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
            }}>
              {profile.full_name}
            </p>
            {/* ⚠ NOT {profile.role} (BSS-KKKT-2026-027).
                That printed the raw column — "mweka_hazina", which
                textTransform: capitalize rendered as "Mweka_hazina" — and for
                an admin it printed "admin" with no department, so a Fedha
                admin and a Milki admin read identically on their own profile.
                It also showed ONE role, which is now wrong for anyone the
                parish has deliberately given two.

                allRoleLabels() takes the primary plus the extras from
                /api/auth/me and returns them properly labelled in the current
                language: "Mweka Hazina · Mzee wa Kanisa". */}
            <p style={{ fontSize: '0.75rem', color: 'var(--gold)', marginTop: 3 }}>
              {roleLine || t('member')}
              {' · '}
              {MEMBER_STATUS.find(s => s.value === profile.member_status)?.label ?? t('member')}
            </p>
            {profile.email && (
              <p style={{ fontSize: '0.75rem', color: 'rgba(255,255,255,.4)', marginTop: 2 }}>
                {profile.email}
              </p>
            )}
            {photoError && <p className="form-error" style={{ marginTop: 4 }}>{photoError}</p>}
            {!avatarSrc && photoStage === 'idle' && (
              <button onClick={() => photoInputRef.current?.click()}
                className="btn btn-ghost-inverse btn-sm"
                style={{ marginTop: 5, paddingLeft: '0.5rem', paddingRight: '0.5rem' }}>
                {t('profile_add_photo')}
              </button>
            )}
          </div>

          <span className="font-mono" style={{ fontSize: '0.75rem', color: 'rgba(255,255,255,.3)', flexShrink: 0, alignSelf: 'flex-start' }}>
            #{String(profile.id).padStart(4, '0')}
          </span>
        </div>
      </div>

      {/* ⚠ The form column keeps its 768px measure ON PURPOSE. Everything
          else in this series went edge to edge, but a form is read line by
          line: a label and its input stretched across 1400px put the two so
          far apart that the eye loses which belongs to which, and a date box
          a metre wide is absurd. Edge to edge is for bands of content; a
          measure is for things you fill in. The band above is full width, the
          fields below are not, and that is the right way round. */}
      <div style={{
        maxWidth: 768, margin: '0 auto',
        padding: '1.5rem 1rem 6rem',
        display: 'flex', flexDirection: 'column', gap: '1rem',
      }}>

        {/* Save failures land here, in the page, not in a native alert(). */}
        {notice && (
          <div className={`banner ${notice.kind === 'error' ? 'banner-danger' : 'banner-gold'}`}
            style={{ alignItems: 'center' }}>
            <span>{notice.text}</span>
          </div>
        )}

        {/* ══ TAARIFA MUHIMU — prerequisite ═══════════════════════════════ */}
        <section className="card prose-full">
          <div className="card-header">
            <div style={{ minWidth: 0 }}>
              <div className="card-title">{L('essentials')}</div>
              <div className="card-subtitle">{L('essentialsSub')}</div>
            </div>
            <span className={`badge ${filled === total ? 'badge-success' : 'badge-gold'}`} style={{ flexShrink: 0 }}>
              {filled}/{total} {L('done')}
            </span>
          </div>

          <div className="card-body">
            <div className="progress-bar" style={{ marginBottom: '1.5rem' }}>
              <div className={`progress-fill ${filled === total ? 'success' : ''}`.trim()} style={{ width: `${pct}%` }} />
            </div>

            <Grid>
              <div className="field-row" style={{ gridColumn: '1 / -1' }}>
                <input id="is_student" type="checkbox" className="checkbox"
                  checked={Boolean(Number(profile.is_student))}
                  onChange={e => setField('is_student', e.target.checked)} />
                <label htmlFor="is_student">{L('isStudent')}</label>
              </div>
              {Boolean(Number(profile.is_student)) && (
                <>
                  <Field label={L('schoolName')} id="school_name">
                    <Input id="school_name" value={profile.school_name ?? ''}
                      onChange={e => setField('school_name', e.target.value)} />
                  </Field>
                  <Field label={L('studentUntil')} id="student_until">
                    <Input id="student_until" type="date"
                      value={profile.student_until?.split('T')[0] ?? ''}
                      onChange={e => setField('student_until', e.target.value)} />
                  </Field>
                </>
              )}

              {/* 1 — Namba ya Ahadi */}
              {/* ⚠ The pledge number is a PLAIN NUMBER and the server now
                  refuses anything else with 400 AHADI_INVALID — see
                  config/ahadiNumber.js (BSS-KKKT-2026-005).

                  inputMode="numeric" only chooses a keyboard; it does not
                  stop a pasted or typed letter. Without the strip below, one
                  stray character fails the WHOLE essentials save — marital
                  status, jumuiya, elder and both sacrament answers included —
                  and the alert would name none of them.

                  Leading zeros are allowed through on purpose: someone
                  reading 0421 off a card should type what they see, and the
                  server canonicalises it to 421. */}
              <Field id="ahadi_number"
                label={Number(profile.is_student) ? L('studentParentNo') : L('pledgeNo')}
                hint={!Number(profile.is_student) ? L('pledgeHint')
                  : profile.pledge_holder_id ? L('studentLinked')
                  : profile.claimed_ahadi ? L('studentWaiting')
                  : L('studentHint')}>
                <div className="input-group">
                  <Icon path={icons.tag} size={16} className="input-icon" />
                  <Input id="ahadi_number" value={profile.ahadi_number ?? (Number(profile.is_student) ? profile.claimed_ahadi : null) ?? ''}
                    onChange={e => setField('ahadi_number',
                      e.target.value.replace(/[^0-9]/g, '').slice(0, 32))}
                    placeholder="—" inputMode="numeric" pattern="[0-9]*" />
                </div>
              </Field>

              {/* 2 — Hali ya Ndoa */}
              <Field label={L('marital')} id="marital_status">
                <Select id="marital_status" value={profile.marital_status ?? ''}
                  onChange={e => setField('marital_status', e.target.value)}>
                  <option value="">{L('select')}</option>
                  {MARITAL_STATUS.map(s => <option key={s.value} value={s.value}>{s.label}</option>)}
                </Select>
              </Field>

              {/* 3 — Jumuiya */}
              <Field label={L('jumuiya')} id="jumuiya">
                <Select id="jumuiya" value={profile.jumuiya ?? ''}
                  onChange={e => setField('jumuiya', e.target.value)}>
                  <option value="">{L('select')}</option>
                  {JUMUIYA_LIST.map(j => <option key={j} value={j}>{j}</option>)}
                </Select>
              </Field>

              {/* 4 — Mzee wa Kanisa */}
              <Field label={L('elder')} id="elder_name">
                <Input id="elder_name" value={profile.elder_name ?? ''}
                  onChange={e => setField('elder_name', e.target.value)}
                  placeholder={t('profile_elder_name_placeholder')} />
              </Field>
              <Field label={L('elderPhone')} id="elder_phone">
                <Input id="elder_phone" type="tel" value={profile.elder_phone ?? ''}
                  onChange={e => setField('elder_phone', e.target.value)}
                  placeholder={t('profile_phone_placeholder')} />
              </Field>

              {/* 5 — Ubatizo */}
              <Field label={L('baptism')} id="is_baptized">
                <Select id="is_baptized" value={toSelect(baptized)}
                  onChange={e => setAnswer('is_baptized', 'baptism_date')(e.target.value)}>
                  <option value="">{L('select')}</option>
                  <option value="yes">{L('yes')}</option>
                  <option value="no">{L('no')}</option>
                </Select>
              </Field>

              {/* 6 — Kipaimara */}
              <Field label={L('confirmation')} id="is_confirmed">
                <Select id="is_confirmed" value={toSelect(confirmed)}
                  onChange={e => setAnswer('is_confirmed', 'confirmation_date')(e.target.value)}>
                  <option value="">{L('select')}</option>
                  <option value="yes">{L('yes')}</option>
                  <option value="no">{L('no')}</option>
                </Select>
              </Field>
            </Grid>

            {/* ══ Ahadi za Mwaka — the church-wide campaigns for the year ══
                Ref: BSS-KKKT-2026-019

                Fedha na Mipango open the campaigns; this block only reads
                whichever ones exist for commitYear and lets the member state
                their own amount. It creates nothing and names nobody.

                An amount can be set ONCE. After that the box locks and the
                hint says to contact Fedha na Mipango. That is not politeness:
                clearance measures payments against the promise, so an
                editable promise would let a member pledge 500,000, pay
                100,000, then drop the pledge to 100,000 and read as cleared. */}
            <div style={{ marginTop: '1.75rem' }}>
              <SubHeading>{`${L('pledges')} ${commitYear}`}</SubHeading>
              <p className="form-hint" style={{ margin: '-0.5rem 0 1rem' }}>
                {L('pledgesSub')}
              </p>

              {commitments === null ? (
                <div style={{ display: 'flex', justifyContent: 'center', padding: '1rem 0' }}>
                  <Spinner size={16} />
                </div>
              ) : commitments.length === 0 ? (
                /* No campaigns for this year yet. Says so rather than
                   rendering an empty grid that looks broken. */
                <p className="form-hint">{L('pledgesNone')}</p>
              ) : (
                <>
                  {!commitCanCommit && (
                    <div className="banner banner-gold" style={{ marginBottom: '1rem', alignItems: 'center' }}>
                      <span>{L('pledgeNeedNo')}</span>
                    </div>
                  )}

                  <Grid min={260}>
                    {commitments.map((c) => {
                      const editable = c.locked === null;
                      // One place decides the hint, from the server's own
                      // `locked`, so the screen cannot invent a reason the
                      // server does not recognise.
                      const hint =
                        c.locked === 'committed' ? L('pledgeCommitted')
                        : c.locked === 'awaiting'  ? L('pledgeAwaiting')
                        : c.locked === 'no_number' ? L('pledgeNeedNo')
                        : (c.description || undefined);
                      const draft = commitDraft[c.campaign_id] ?? '';
                      const shown = editable
                        ? (draft === '' ? '' : money(draft))
                        : (c.amount === null ? '' : money(c.amount));
                      return (
                        <Field
                          key={c.campaign_id}
                          label={`${c.campaign_name} (TSh)`}
                          hint={hint}
                          id={`commit-${c.campaign_id}`}
                        >
                          <Input
                            id={`commit-${c.campaign_id}`}
                            value={shown}
                            onChange={e => setCommitDraft(d => ({
                              ...d, [c.campaign_id]: amountDigits(e.target.value),
                            }))}
                            disabled={!editable}
                            placeholder={editable ? '0' : L('pledgeNotYet')}
                            inputMode="numeric"
                            pattern="[0-9,]*"
                            autoComplete="off"
                          />
                        </Field>
                      );
                    })}
                  </Grid>

                  {committedTotal > 0 && (
                    <p style={{
                      marginTop: '0.75rem', fontSize: '0.8125rem',
                      color: 'var(--text-secondary)',
                    }}>
                      {L('pledgeTotal')}:{' '}
                      <strong style={{ color: 'var(--text-primary)' }}>
                        {money(committedTotal)}/=
                      </strong>{' '}
                      {L('perYear')}
                    </p>
                  )}

                  {commitCanCommit && openCommitments.length > 0 && (
                    <p className="form-hint" style={{ marginTop: '0.5rem' }}>
                      {L('pledgeOnce')}
                    </p>
                  )}

                  {commitNote && (
                    <p className={commitNote.kind === 'error' ? 'form-error' : 'form-hint'}
                      style={{ marginTop: '0.5rem' }}>
                      {commitNote.text}
                    </p>
                  )}
                </>
              )}
            </div>

            {filled === total && (
              <div className="banner banner-success" style={{ marginTop: '1.25rem', alignItems: 'center' }}>
                <Icon path={icons.check} size={15} style={{ flexShrink: 0 }} />
                <span>{L('allDone')}</span>
              </div>
            )}
          </div>

          <div className="card-footer">
            <SaveBtn {...ss('essentials')} onClick={saveEssentials}
              label={t('save')} savedLabel={`${t('save')}!`} loadingLabel={t('loading')} />
          </div>
        </section>

        {/* ══ TAARIFA ZA ZIADA — advanced, collapsed ══════════════════════ */}
        <div style={{ marginTop: '0.75rem' }}>
          <button
            onClick={() => setShowAdvanced(v => !v)}
            aria-expanded={showAdvanced}
            style={{
              width: '100%', display: 'flex', alignItems: 'center', gap: '1rem',
              justifyContent: 'space-between', textAlign: 'left',
              background: 'none', border: 'none', cursor: 'pointer',
              padding: '0.5rem 0',
            }}
          >
            <span style={{ minWidth: 0 }}>
              <span className="font-display" style={{
                display: 'block', fontSize: '1.0625rem', fontWeight: 600,
                letterSpacing: '-0.015em', color: 'var(--text-primary)',
              }}>
                {L('advanced')}
              </span>
              <span style={{ display: 'block', fontSize: '0.8125rem', color: 'var(--text-tertiary)', marginTop: 2 }}>
                {L('advancedSub')}
              </span>
            </span>
            <span className="btn btn-secondary btn-sm" style={{ flexShrink: 0, pointerEvents: 'none' }}>
              {showAdvanced ? L('close') : L('open')}
              <Icon path={icons.chevron} size={14}
                style={{ transform: showAdvanced ? 'rotate(180deg)' : 'none', transition: 'transform 200ms var(--ease-out)' }} />
            </span>
          </button>
          <hr className="divider" />
        </div>

        {showAdvanced && (
          <div className="animate-slide-down prose-full" style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>

            {/* Tab bar */}
            <div className="tabs-pill" style={{ scrollbarWidth: 'none' }}>
              {TABS.map(tab => (
                <button key={tab.id} onClick={() => setActiveTab(tab.id)}
                  className={`tab-pill ${activeTab === tab.id ? 'active' : ''}`.trim()}>
                  <Icon path={tab.icon} size={13} />
                  {tab.label}
                </button>
              ))}
            </div>

            {/* ── PERSONAL ── */}
            {activeTab === 'personal' && (
              <div>
                <SubHeading>{t('profile_personal_info')}</SubHeading>
                <Grid>
                  <Field label={t('profile_full_name')}>
                    <Input value={profile.full_name ?? ''} onChange={e => setField('full_name', e.target.value)} />
                  </Field>
                  <Field label={t('profile_email_address')}>
                    <Input type="email" value={profile.email ?? ''} onChange={e => setField('email', e.target.value)}
                      placeholder={t('profile_email_placeholder')} />
                  </Field>
                  <Field label={t('profile_phone')}>
                    <Input type="tel" value={profile.phone ?? ''} onChange={e => setField('phone', e.target.value)}
                      placeholder={t('profile_phone_placeholder')} />
                  </Field>
                  <Field label={t('profile_gender')}>
                    <Select value={profile.gender ?? ''} onChange={e => setField('gender', e.target.value)}>
                      <option value="">{t('profile_select')}</option>
                      {/* Must match ENUM('Male','Female'). MySQL matches
                          case-insensitively on write but reads back 'Male',
                          so a lowercase value never re-selects on reload. */}
                      <option value="Male">{t('profile_gender_male')}</option>
                      <option value="Female">{t('profile_gender_female')}</option>
                    </Select>
                  </Field>
                  <Field label={t('profile_dob')}>
                    <Input type="date" value={profile.date_of_birth?.split('T')[0] ?? ''}
                      onChange={e => setField('date_of_birth', e.target.value)} />
                  </Field>
                  <Field label={t('profile_place_of_birth')}>
                    <Input value={profile.place_of_birth ?? ''} onChange={e => setField('place_of_birth', e.target.value)}
                      placeholder={t('profile_pob_placeholder')} />
                  </Field>
                  <Field label={t('profile_member_since')}>
                    <Input type="date" value={profile.member_since?.split('T')[0] ?? ''}
                      onChange={e => setField('member_since', e.target.value)} />
                  </Field>
                  {/* ⚠ ADMINISTRATIVE FIELD. updateUser only writes
                      member_status for tehama:manage or super_admin — for
                      anyone else it is silently dropped. Left editable, this
                      let a member set themselves to 'amehamia', press Save,
                      be told it saved, and see the old value on reload with
                      no explanation. Shown read-only instead; the people who
                      can change it do so from the members screen. */}
                  <Field label={t('profile_member_status')}
                    hint={canAdminister ? undefined : L('changeIn')}>
                    {canAdminister ? (
                      <Select value={profile.member_status ?? ''} onChange={e => setField('member_status', e.target.value)}>
                        <option value="">{t('profile_select')}</option>
                        {MEMBER_STATUS.map(s => <option key={s.value} value={s.value}>{s.label}</option>)}
                      </Select>
                    ) : (
                      <Input
                        value={MEMBER_STATUS.find(s => s.value === profile.member_status)?.label ?? '—'}
                        disabled readOnly />
                    )}
                  </Field>
                  <Field label={t('profile_volunteer')} span>
                    <Select value={profile.willing_to_volunteer ? 'yes' : 'no'}
                      onChange={e => setField('willing_to_volunteer', e.target.value === 'yes')}>
                      <option value="yes">{t('profile_yes')}</option>
                      <option value="no">{t('profile_no')}</option>
                    </Select>
                  </Field>
                </Grid>

                {/* CV upload */}
                <div style={{ marginTop: '1.5rem' }}>
                  <SubHeading>{t('profile_cv_heading')}</SubHeading>
                  <input ref={cvInputRef} type="file" accept=".pdf,.doc,.docx"
                    style={{ display: 'none' }} onChange={handleCvChange} />
                  <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '0.75rem' }}>
                    <button type="button" onClick={() => cvInputRef.current?.click()}
                      disabled={cvStage === 'uploading' || cvStage === 'saving'}
                      className="btn btn-secondary">
                      <Icon path={icons.upload} size={14} />
                      {profile.cv_url ? t('profile_cv_replace') : t('profile_cv_upload')}
                    </button>
                    {(cvStage === 'uploading' || cvStage === 'saving') && (
                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: '0.75rem', color: 'var(--text-secondary)' }}>
                        <Spinner size={14} />
                        {cvStage === 'uploading'
                          ? <>{t('profile_cv_uploading')} {cvProgress}%</>
                          : t('profile_cv_saving')}
                        {cvStage === 'uploading' && (
                          <span className="progress-bar" style={{ width: 96, display: 'block' }}>
                            <span className="progress-fill" style={{ display: 'block', width: `${cvProgress}%` }} />
                          </span>
                        )}
                      </div>
                    )}
                    {cvStage === 'done' && (
                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.375rem', fontSize: '0.75rem', fontWeight: 500, color: 'var(--success)' }}>
                        <Icon path={icons.check} size={13} />{t('profile_cv_uploaded')}
                      </div>
                    )}
                    {cvStage === 'idle' && cvFileName && (
                      <span style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', maxWidth: 180, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {cvFileName}
                      </span>
                    )}
                    {profile.cv_url && cvStage === 'idle' && (
                      <a href="/dashboard/profile/cv" style={{ display: 'flex', alignItems: 'center', gap: '0.375rem', fontSize: '0.75rem', marginLeft: 'auto' }}>
                        <Icon path={icons.file} size={13} />{t('profile_cv_view')}
                      </a>
                    )}
                  </div>
                  {cvError && <p className="form-error" style={{ marginTop: '0.5rem' }}>{cvError}</p>}
                  {cvStage === 'idle' && !cvError && (
                    <p className="form-hint" style={{ marginTop: '0.375rem' }}>{t('profile_cv_hint')}</p>
                  )}
                </div>
              </div>
            )}

            {/* ── FAMILY ── */}
            {activeTab === 'family' && (
              <div>
                <SubHeading>{t('profile_family_title')}</SubHeading>
                <div className="banner banner-gold" style={{ marginBottom: '1.25rem', alignItems: 'center' }}>
                  <span>
                    <strong>{L('marital')}:</strong> {marital ?? '—'} · {L('changeIn')}
                  </span>
                </div>
                {!isMarried && !isCohabiting ? (
                  <p className="form-hint">{t('profile_select')}</p>
                ) : (
                  <Grid>
                    {isCohabiting && (
                      <Field label={t('profile_partner_name')} span>
                        <Input value={profile.cohabiting_partner_name ?? ''}
                          onChange={e => setField('cohabiting_partner_name', e.target.value)}
                          placeholder={t('profile_partner_placeholder')} />
                      </Field>
                    )}
                    {isMarried && (
                      <>
                        <Field label={t('profile_marriage_type')}>
                          <Select value={profile.marriage_type ?? ''} onChange={e => setField('marriage_type', e.target.value)}>
                            <option value="">{t('profile_select')}</option>
                            {MARRIAGE_TYPE.map(s => <option key={s.value} value={s.value}>{s.label}</option>)}
                          </Select>
                        </Field>
                        <Field label={t('profile_marriage_date')}>
                          <Input type="date" value={profile.marriage_date?.split('T')[0] ?? ''}
                            onChange={e => setField('marriage_date', e.target.value)} />
                        </Field>
                        <Field label={t('profile_marriage_place')}>
                          <Input value={profile.marriage_place ?? ''} onChange={e => setField('marriage_place', e.target.value)}
                            placeholder={t('profile_marriage_place_placeholder')} />
                        </Field>
                        <Field label={t('profile_spouse_name')}>
                          <Input value={profile.spouse_name ?? ''} onChange={e => setField('spouse_name', e.target.value)} />
                        </Field>
                        <Field label={t('profile_spouse_phone')}>
                          <Input type="tel" value={profile.spouse_phone ?? ''} onChange={e => setField('spouse_phone', e.target.value)}
                            placeholder={t('profile_phone_placeholder')} />
                        </Field>
                      </>
                    )}
                  </Grid>
                )}
              </div>
            )}

            {/* ── WORK ── */}
            {activeTab === 'work' && (
              <div>
                <SubHeading>{t('profile_work_title')}</SubHeading>
                <Grid>
                  <Field label={t('profile_occupation')}>
                    <Input value={profile.occupation ?? ''} onChange={e => setField('occupation', e.target.value)}
                      placeholder={t('profile_occupation_placeholder')} />
                  </Field>
                  <Field label={t('profile_workplace')}>
                    <Input value={profile.workplace ?? ''} onChange={e => setField('workplace', e.target.value)} />
                  </Field>
                  <Field label={t('profile_education')}>
                    <Select value={profile.education ?? ''} onChange={e => setField('education', e.target.value)}>
                      <option value="">{t('profile_select')}</option>
                      <option value="none">{t('profile_edu_none')}</option>
                      <option value="primary">{t('profile_edu_primary')}</option>
                      <option value="secondary">{t('profile_edu_secondary')}</option>
                      <option value="diploma">{t('profile_edu_diploma')}</option>
                      <option value="degree">{t('profile_edu_degree')}</option>
                      <option value="postgraduate">{t('profile_edu_postgrad')}</option>
                    </Select>
                  </Field>
                  <Field label={t('profile_profession')}>
                    <Input value={profile.profession ?? ''} onChange={e => setField('profession', e.target.value)}
                      placeholder={t('profile_profession_placeholder')} />
                  </Field>
                </Grid>
              </div>
            )}

            {/* ── ADDRESS ── */}
            {activeTab === 'address' && (
              <div>
                <SubHeading>{t('profile_church_history')}</SubHeading>
                <Grid style={{ marginBottom: '1.5rem' }}>
                  <Field label={t('profile_prev_church')} span>
                    <Input value={profile.previous_church ?? ''} onChange={e => setField('previous_church', e.target.value)}
                      placeholder={t('profile_prev_church_placeholder')} />
                  </Field>
                </Grid>
                <SubHeading>{t('profile_neighbour_ref')}</SubHeading>
                <Grid>
                  <Field label={t('profile_neighbour_name')}>
                    <Input value={profile.neighbour_member_name ?? ''} onChange={e => setField('neighbour_member_name', e.target.value)}
                      placeholder={t('profile_neighbour_name_placeholder')} />
                  </Field>
                  <Field label={t('profile_neighbour_phone')}>
                    <Input type="tel" value={profile.neighbour_member_phone ?? ''}
                      onChange={e => setField('neighbour_member_phone', e.target.value)}
                      placeholder={t('profile_phone_placeholder')} />
                  </Field>
                </Grid>
              </div>
            )}

            {/* ── SPIRITUAL ── */}
            {activeTab === 'spiritual' && (
              <div>
                <SubHeading>{t('profile_sacraments')}</SubHeading>
                <Grid style={{ marginBottom: '1.5rem' }}>
                  <Field label={`${L('baptism')} — ${L('optionalDate')}`}
                    hint={baptized ? undefined : L('notBaptised')}>
                    <Input type="date" disabled={!baptized}
                      value={profile.baptism_date?.split('T')[0] ?? ''}
                      onChange={e => setField('baptism_date', e.target.value)} />
                  </Field>
                  <Field label={`${L('confirmation')} — ${L('optionalDate')}`}
                    hint={confirmed ? undefined : L('notConfirmed')}>
                    <Input type="date" disabled={!confirmed}
                      value={profile.confirmation_date?.split('T')[0] ?? ''}
                      onChange={e => setField('confirmation_date', e.target.value)} />
                  </Field>
                  <div className="field-row" style={{ gridColumn: '1 / -1' }}>
                    <input id="takes_communion" type="checkbox" className="checkbox"
                      checked={!!profile.takes_communion}
                      onChange={e => setField('takes_communion', e.target.checked)} />
                    <label htmlFor="takes_communion">
                      {t('profile_communion')}
                      <span style={{ color: 'var(--text-tertiary)', marginLeft: 4 }}>{t('profile_communion_sub')}</span>
                    </label>
                  </div>
                </Grid>

                {minLoading ? (
                  <div style={{ display: 'flex', justifyContent: 'center', padding: '1.5rem 0' }}><Spinner /></div>
                ) : (
                  <>
                    <SubHeading>{t('profile_ministries')}</SubHeading>
                    {spiritualGroups.ministries.length === 0 ? (
                      <p className="form-hint" style={{ marginBottom: '1.5rem' }}>{t('profile_no_ministries')}</p>
                    ) : (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem', marginBottom: '2rem' }}>
                        {Object.entries(ministryGroups).map(([cat, items]) => (
                          <div key={cat}>
                            <p className="stat-label" style={{ marginBottom: '0.5rem' }}>{cat}</p>
                            <Grid min={200}>
                              {items.map(g => (
                                <ServiceCheck key={g.id} id={`grp-${g.id}`} label={g.name}
                                  checked={memberGroupIds.includes(Number(g.id))}
                                  onChange={() => toggleGroup(g.id)} />
                              ))}
                            </Grid>
                          </div>
                        ))}
                      </div>
                    )}
                    <SubHeading>{t('profile_committees')}</SubHeading>
                    {spiritualGroups.committees.length === 0 ? (
                      <p className="form-hint">{t('profile_no_committees')}</p>
                    ) : (
                      <Grid min={200}>
                        {spiritualGroups.committees.map(g => (
                          <ServiceCheck key={g.id} id={`grp-${g.id}`} label={g.name}
                            checked={memberGroupIds.includes(Number(g.id))}
                            onChange={() => toggleGroup(g.id)} />
                        ))}
                      </Grid>
                    )}
                  </>
                )}
              </div>
            )}

            {/* ── DEPENDANTS ── */}
            {activeTab === 'dependants' && (
              <div>
                <SubHeading>{t('profile_dependants_title')}</SubHeading>
                <p className="form-hint" style={{ marginBottom: '0.75rem' }}>{t('profile_dependants_hint')}</p>
                <Grid min={180}>
                  <Field>
                    <Input placeholder={t('profile_dep_name_placeholder')} value={depForm.full_name}
                      onChange={e => setDepForm(f => ({ ...f, full_name: e.target.value }))} />
                  </Field>
                  <Field>
                    <Select value={depForm.relationship}
                      onChange={e => setDepForm(f => ({ ...f, relationship: e.target.value }))}>
                      <option value="">{t('profile_dep_relationship')}</option>
                      <option value="child">{t('profile_dep_child')}</option>
                      <option value="parent">{t('profile_dep_parent')}</option>
                      <option value="sibling">{t('profile_dep_sibling')}</option>
                      <option value="other">{t('profile_dep_other')}</option>
                    </Select>
                  </Field>
                  <Field>
                    <Input type="date" value={depForm.date_of_birth}
                      onChange={e => setDepForm(f => ({ ...f, date_of_birth: e.target.value }))} />
                  </Field>
                </Grid>
                {depError && <p className="form-error" style={{ marginTop: '0.5rem' }}>{depError}</p>}
                <button onClick={addDependant} className="btn btn-primary" style={{ marginTop: '0.75rem' }}>
                  <Icon path={icons.plus} size={14} />
                  {t('profile_add_dependant')}
                </button>

                <hr className="divider" style={{ margin: '1.5rem 0' }} />

                {depLoading ? (
                  <div style={{ display: 'flex', justifyContent: 'center', padding: '2rem 0' }}><Spinner /></div>
                ) : dependants.length === 0 ? (
                  <div className="empty-state"><p className="empty-state-body">{t('profile_no_dependants')}</p></div>
                ) : (
                  <div>
                    {dependants.map((dep, i) => (
                      <div key={dep.id}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '1rem', padding: '0.875rem 0' }}>
                          {/* ⚠ was dep.full_name[0].toUpperCase() — ''[0] is
                              undefined, so one dependant stored with a blank
                              name takes the whole tab down with a TypeError.
                              The add form trims, but a row already in the
                              database does not have to. */}
                          <div className="avatar avatar-sm" aria-hidden>
                            {(dep.full_name?.trim() || '?')[0].toUpperCase()}
                          </div>
                          <div style={{ flex: 1, minWidth: 0 }}>
                            <p style={{ fontSize: '0.875rem', fontWeight: 500, color: 'var(--text-primary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                              {dep.full_name}
                            </p>
                            <p style={{ fontSize: '0.75rem', color: 'var(--text-tertiary)', textTransform: 'capitalize' }}>
                              {dep.relationship || '—'}
                              {dep.date_of_birth
                                ? ` · ${t('profile_dep_born')} ${new Date(dep.date_of_birth).toLocaleDateString(lang === 'sw' ? 'sw-TZ' : 'en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}`
                                : ''}
                            </p>
                          </div>
                          <button onClick={() => removeDependant(dep.id)}
                            className="btn btn-ghost btn-icon btn-sm"
                            aria-label={t('profile_dep_remove_confirm')}>
                            <Icon path={icons.trash} size={15} />
                          </button>
                        </div>
                        {i < dependants.length - 1 && <hr className="divider" />}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* ── SECURITY ── */}
            {activeTab === 'security' && (
              <div>
                <SubHeading>{t('profile_security_title')}</SubHeading>
                <div style={{ maxWidth: 384, display: 'flex', flexDirection: 'column', gap: '1rem' }}>
                  {[
                    { key: 'current_password', label: t('profile_current_password') },
                    { key: 'new_password',     label: t('profile_new_password') },
                    { key: 'confirm',          label: t('profile_confirm_password') },
                  ].map(({ key, label }) => (
                    <Field key={key} label={label} id={key}>
                      <div style={{ position: 'relative' }}>
                        <Input
                          id={key}
                          type={showPw[key] ? 'text' : 'password'}
                          value={pwForm[key]}
                          onChange={e => setPwForm(f => ({ ...f, [key]: e.target.value }))}
                          style={{ paddingRight: '2.5rem' }}
                        />
                        <button type="button"
                          onClick={() => setShowPw(s => ({ ...s, [key]: !s[key] }))}
                          aria-label={label}
                          style={{
                            position: 'absolute', right: 8, top: '50%', transform: 'translateY(-50%)',
                            background: 'none', border: 'none', cursor: 'pointer', padding: 2,
                            color: 'var(--text-tertiary)', display: 'flex',
                          }}>
                          <Icon path={showPw[key] ? icons.eyeOff : icons.eye} size={15} />
                        </button>
                      </div>
                    </Field>
                  ))}
                  {pwError && <p className="form-error">{pwError}</p>}
                  <p className="form-hint">{t('profile_pw_hint')}</p>
                </div>
              </div>
            )}

          </div>
        )}
      </div>

      {/* Floating save — only for the advanced tab in view. The prerequisite
          block saves from its own footer so the two never compete. */}
      {showAdvanced && activeTab !== 'dependants' && (
        <div className="fab-profile-save">
          <SaveBtn
            {...ss(activeTab)}
            onClick={{
              personal:  savePersonal,
              family:    saveFamily,
              work:      saveWork,
              address:   saveAddress,
              spiritual: saveSpiritual,
              security:  saveSecurity,
            }[activeTab]}
            label={t('save')} savedLabel={`${t('save')}!`} loadingLabel={t('loading')}
            className="btn-lg"
          />
        </div>
      )}

      <style>{`
        .profile-avatar-wrap:hover .profile-avatar-overlay { opacity: 1; }
        .tabs-pill::-webkit-scrollbar { display: none; }
      `}</style>
    </div>
  );
}