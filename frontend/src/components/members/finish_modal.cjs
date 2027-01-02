#!/usr/bin/env node
// Run from the frontend root:  node finish_modal.cjs AdminMemberModal.jsx
const fs = require('fs');

const file = process.argv[2];
if (!file) { console.error('Give the path to AdminMemberModal.jsx'); process.exit(1); }
const raw = fs.readFileSync(file, 'utf8');
let s = raw.replace(/\r\n/g, '\n');
if (s.includes('<MemberEssentials')) { console.log('Already updated. Nothing changed.'); process.exit(0); }

// [name, pattern, replacement]. §0§ and §1§ stand for the matched text and its first group.
const edits = [
  [
    "save details before success screen",
    "(setResult\\(\\{.*?\\}\\);)\\s*(const extra = \\{\\};.*?)(?=\\s*onAdded\\?\\.\\(data\\.userId\\);)",
    "§2§\n      §1§"
  ],
  [
    "goNext/goBack",
    "  const goNext = \\(\\) => \\{.*?(?=  // [^\\n]*Dependants helpers)",
    ""
  ],
  [
    "quick add",
    "[ \\t]*// ADD: save from the first step.*?(?=  /\\*\\*\\n   \\* Copy the temporary password)",
    ""
  ],
  [
    "add another",
    "setResult\\(null\\); setStep\\(0\\);",
    "setResult(null); setStep(-1);"
  ],
  [
    "step bar",
    "<StepBar steps=\\{WIZARD_STEPS\\} current=\\{step\\} />.*?(?=<div className=\\\"modal-body space-y-4\\\">)",
    ""
  ],
  [
    "essentials",
    "\\{/\\*[^\\n]*Step 0: Account basics",
    "<MemberEssentials form={form} set={set} errors={errors} lang={lang} />\n\n              <button type=\"button\" className=\"btn btn-secondary w-full\" aria-expanded={step >= 0}\n                onClick={() => setStep(s => (s < 0 ? STEP.account : -1))}>\n                {lang === 'sw' ? 'Taarifa za Ziada (hiari)' : 'Additional information (optional)'}\n              </button>\n\n              {step >= 0 && (\n                <div className=\"tabs-pill\" style={{ flexWrap: 'wrap' }}>\n                  {WIZARD_STEPS.filter(s => s.key !== 'residence').map(s => (\n                    <button key={s.key} type=\"button\" onClick={() => setStep(STEP[s.key])}\n                      className={`tab-pill ${step === STEP[s.key] ? 'active' : ''}`}>\n                      {s.short}\n                    </button>\n                  ))}\n                </div>\n              )}\n\n              §0§"
  ],
  [
    "name and phone",
    "<SectionLabel>Required</SectionLabel>.*?(?=<Field\\s+label=\\\"Email\\\")",
    ""
  ],
  [
    "student and ahadi",
    "<label className=\\\"field-row cursor-pointer mb-1\\\">\\s*<input type=\\\"checkbox\\\" className=\\\"checkbox\\\"\\s*checked=\\{form\\.is_student\\}.*?(?=<Field label=\\\"Namba ya usharika\\\">)",
    "<div className=\"grid grid-cols-1 sm:grid-cols-2 gap-3\">\n                    "
  ],
  [
    "marital status",
    "<Field label=\\\"Marital status\\\">.*?</Field>",
    ""
  ],
  [
    "residence",
    "\\{/\\*[^\\n]*Step 4: Residence.*?(?=\\{/\\*[^\\n]*Step 5: Spiritual)",
    ""
  ],
  [
    "footer",
    "\\{/\\* Wizard footer \\*/\\}.*?(?=\\s*</>\\s*\\)\\}\\s*\\{/\\*[^\\n]*BULK TAB)",
    "<div className=\"modal-footer\">\n              <button onClick={onClose} className=\"btn btn-secondary\">Cancel</button>\n              <button onClick={handleSingleSubmit} disabled={saving} className=\"btn btn-primary\">\n                {saving ? 'Adding…' : 'Add member'}\n              </button>\n            </div>"
  ]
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