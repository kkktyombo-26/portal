#!/usr/bin/env node
// Run from the frontend root:  node update_modal.cjs components/members/AdminMemberModal.jsx
const fs = require('fs');

const file = process.argv[2];
if (!file) { console.error('Give the path to AdminMemberModal.jsx'); process.exit(1); }
const raw = fs.readFileSync(file, 'utf8');
let s = raw.replace(/\r\n/g, '\n');
if (s.includes('MemberEssentials')) { console.log('Already updated. Nothing changed.'); process.exit(0); }

// [name, pattern, replacement]. §0§ and §1§ stand for the matched text and its first group.
const edits = [
  ["import",
    "import \\{ authApi, groupApi \\} from '\\.\\./\\.\\./lib/api';",
    "import { authApi, groupApi, userApi } from '../../lib/api';\nimport MemberEssentials from './MemberEssentials';"],
  ["form fields",
    "password: '', autoPassword: true,\\n",
    "password: '', autoPassword: true,\n  elder_name: '', elder_phone: '', is_baptized: '', is_confirmed: '',\n"],
  ["step state",
    "(const \\[step, setStep\\]\\s*=\\s*useState)\\(0\\);",
    "§1§(-1); // open tab, -1 = closed"],
  ["goNext/goBack",
    "  const goNext = \\(\\) => \\{.*?(?=  // [^\\n]*Dependants helpers)",
    ""],
  ["quick add",
    "[ \\t]*// ADD: save from the first step.*?(?=  /\\*\\*\\n   \\* Copy the temporary password)",
    ""],
  ["validation",
    "const e = validateStep\\(STEP\\.password\\);\\n\\s*if \\(Object\\.keys\\(e\\)\\.length\\) \\{ setErrors\\(e\\); return; \\}",
    "for (const s of [STEP.account, STEP.groups, STEP.password]) {\n      const e = validateStep(s);\n      if (Object.keys(e).length) { setErrors(e); setStep(s); return; }\n    }"],
  ["extra fields",
    "const groupResults = await assignGroups\\(data\\.userId\\);",
    "const groupResults = await assignGroups(data.userId);\n      const extra = {};\n      if (form.elder_name.trim())  extra.elder_name   = form.elder_name.trim();\n      if (form.elder_phone.trim()) extra.elder_phone  = form.elder_phone.trim();\n      if (form.is_baptized)        extra.is_baptized  = form.is_baptized === 'yes';\n      if (form.is_confirmed)       extra.is_confirmed = form.is_confirmed === 'yes';\n      if (Object.keys(extra).length) {\n        try { await userApi.update(data.userId, extra); }\n        catch (err) {\n          groupResults.push({ name: 'Elder / baptism / confirmation', office: 'not saved', ok: false, reason: err.message });\n        }\n      }"],
  ["add another",
    "setResult\\(null\\); setStep\\(0\\);",
    "setResult(null); setStep(-1);"],
  ["step bar",
    "<StepBar steps=\\{WIZARD_STEPS\\} current=\\{step\\} />.*?(?=<div className=\\\"modal-body space-y-4\\\">)",
    ""],
  ["essentials",
    "\\{/\\*[^\\n]*Step 0: Account basics",
    "<MemberEssentials form={form} set={set} errors={errors} lang={lang} />\n\n              <button type=\"button\" className=\"btn btn-secondary w-full\" aria-expanded={step >= 0}\n                onClick={() => setStep(s => (s < 0 ? STEP.account : -1))}>\n                {lang === 'sw' ? 'Taarifa za Ziada (hiari)' : 'Additional information (optional)'}\n              </button>\n\n              {step >= 0 && (\n                <div className=\"tabs-pill\" style={{ flexWrap: 'wrap' }}>\n                  {WIZARD_STEPS.filter(s => s.key !== 'residence').map(s => (\n                    <button key={s.key} type=\"button\" onClick={() => setStep(STEP[s.key])}\n                      className={`tab-pill ${step === STEP[s.key] ? 'active' : ''}`}>\n                      {s.short}\n                    </button>\n                  ))}\n                </div>\n              )}\n\n              §0§"],
  ["name and phone",
    "<SectionLabel>Required</SectionLabel>.*?(?=<Field\\s+label=\\\"Email\\\")",
    ""],
  ["student and ahadi",
    "<label className=\\\"field-row cursor-pointer mb-1\\\">\\s*<input type=\\\"checkbox\\\" className=\\\"checkbox\\\"\\s*checked=\\{form\\.is_student\\}.*?(?=<Field label=\\\"Namba ya usharika\\\">)",
    "<div className=\"grid grid-cols-1 sm:grid-cols-2 gap-3\">\n                    "],
  ["marital status",
    "<Field label=\\\"Marital status\\\">.*?</Field>",
    ""],
  ["residence",
    "\\{/\\*[^\\n]*Step 4: Residence.*?(?=\\{/\\*[^\\n]*Step 5: Spiritual)",
    ""],
  ["footer",
    "\\{/\\* Wizard footer \\*/\\}.*?(?=\\s*</>\\s*\\)\\}\\s*\\{/\\*[^\\n]*BULK TAB)",
    "<div className=\"modal-footer\">\n              <button onClick={onClose} className=\"btn btn-secondary\">Cancel</button>\n              <button onClick={handleSingleSubmit} disabled={saving} className=\"btn btn-primary\">\n                {saving ? 'Adding…' : 'Add member'}\n              </button>\n            </div>"],
];

for (const [name, pattern, replacement] of edits) {
  const re = new RegExp(pattern, 's');
  if (!re.test(s)) { console.error(`Could not find: ${name}. Nothing changed.`); process.exit(1); }
  s = s.replace(re, (...m) => replacement.replace(/§(\d)§/g, (_, i) => m[Number(i)]));
}

fs.copyFileSync(file, file + '.bak');
if (raw.includes('\r\n')) s = s.replace(/\n/g, '\r\n');
fs.writeFileSync(file, s);
console.log(`Updated. Original saved as ${file}.bak`);