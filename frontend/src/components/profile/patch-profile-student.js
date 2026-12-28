/**
 * Adds student support to the profile page.
 * Usage:  node patch-profile-student.js path/to/profile/page.jsx
 * Writes a .bak copy first. Changes nothing unless every anchor is found once.
 */
const fs = require('fs');

const file = process.argv[2];
if (!file) { console.error('Usage: node patch-profile-student.js <path to page.jsx>'); process.exit(1); }

const original = fs.readFileSync(file, 'utf8');
if (original.includes('studentParentNo')) { console.log('Already patched. Nothing to do.'); process.exit(0); }

const EOL = original.includes('\r\n') ? '\r\n' : '\n';

// Matches the anchor whatever its spacing or line endings are.
const pattern = (anchor) => new RegExp(
  anchor.trim().split(/\s+/).map(p => p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('\\s+'), 'g');

const patches = [
  { name: 'labels', mode: 'after',
    anchor: `maritalTengana: { sw: 'Tengana', en: 'Separated' },`,
    text: `
  isStudent:       { sw: 'Mimi ni mwanafunzi', en: 'I am a student' },
  schoolName:      { sw: 'Shule / Chuo', en: 'School or college' },
  studentUntil:    { sw: 'Mwanafunzi hadi (hiari)', en: 'Student until (optional)' },
  studentParentNo: { sw: 'Namba ya Ahadi ya mzazi au mlezi', en: "Parent or guardian's pledge number" },
  studentLinked:   { sw: 'Umeunganishwa na mzazi au mlezi wako.', en: 'You are linked to your parent or guardian.' },
  studentWaiting:  { sw: 'Inasubiri mzazi au mlezi asajiliwe.', en: 'Waiting for your parent or guardian to be registered.' },
  studentHint:     { sw: 'Weka namba ya ahadi ya mzazi au mlezi wako.', en: "Enter your parent or guardian's pledge number." },` },

  { name: 'completeness', mode: 'replace',
    anchor: `!!profile.ahadi_number,`,
    text: `!!(profile.ahadi_number || profile.claimed_ahadi || profile.pledge_holder_id),` },

  { name: 'sync after save', mode: 'replace',
    anchor: `for (const k of Object.keys(payload)) {`,
    text: `const synced = 'ahadi_number' in payload
            ? [...Object.keys(payload), 'claimed_ahadi', 'pledge_holder_id']
            : Object.keys(payload);
          for (const k of synced) {` },

  { name: 'save payload', mode: 'before',
    anchor: `ahadi_number: profile.ahadi_number ?? null,`,
    text: `is_student:     Boolean(Number(profile.is_student)),
      school_name:    Number(profile.is_student) ? (profile.school_name || null) : null,
      student_until:  Number(profile.is_student) ? (profile.student_until?.split('T')[0] || null) : null,
      ` },

  { name: 'student controls', mode: 'before',
    anchor: `{/* 1 — Namba ya Ahadi */}`,
    text: `<div className="field-row" style={{ gridColumn: '1 / -1' }}>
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

              ` },

  { name: 'pledge number label', mode: 'replace',
    anchor: `<Field label={L('pledgeNo')} hint={L('pledgeHint')} id="ahadi_number">`,
    text: `<Field id="ahadi_number"
                label={Number(profile.is_student) ? L('studentParentNo') : L('pledgeNo')}
                hint={!Number(profile.is_student) ? L('pledgeHint')
                  : profile.pledge_holder_id ? L('studentLinked')
                  : profile.claimed_ahadi ? L('studentWaiting')
                  : L('studentHint')}>` },

  { name: 'pledge number value', mode: 'replace',
    anchor: `value={profile.ahadi_number ?? ''}`,
    text: `value={profile.ahadi_number ?? (Number(profile.is_student) ? profile.claimed_ahadi : null) ?? ''}` },
];

const problems = patches
  .map(p => ({ name: p.name, found: (original.match(pattern(p.anchor)) || []).length }))
  .filter(p => p.found !== 1);

if (problems.length) {
  console.error('Nothing changed. These spots were not found exactly once:');
  problems.forEach(p => console.error(`  - ${p.name}: found ${p.found}`));
  process.exit(1);
}

let out = original;
for (const p of patches) {
  const text = p.text.replace(/\r?\n/g, EOL);
  out = out.replace(pattern(p.anchor), (match) =>
    p.mode === 'after'  ? match + text :
    p.mode === 'before' ? text + match : text);
}

fs.writeFileSync(`${file}.bak`, original);
fs.writeFileSync(file, out);
console.log(`Patched ${patches.length} places. Backup saved as ${file}.bak`);