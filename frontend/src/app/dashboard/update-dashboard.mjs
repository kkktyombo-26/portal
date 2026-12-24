// Usage: node fix-kpi.mjs page.jsx
import fs from 'node:fs';

const file = process.argv[2] ?? 'page.jsx';
const original = fs.readFileSync(file, 'utf8');
const eol = original.includes('\r\n') ? '\r\n' : '\n';
let s = original.replace(/\r\n/g, '\n');

function swap(re, text) {
  if (!re.test(s)) {
    console.log(`Not found: ${re}. Nothing was changed.`);
    process.exit(1);
  }
  s = s.replace(re, () => text);
}

const line = "'1px solid rgba(255,255,255,.08)'";

// More than four figures wrap into two rows.
swap(/function KpiStrip\(\{ cells \}\) \{\n/,
  'function KpiStrip({ cells }) {\n  const cols = cells.length > 4 ? Math.ceil(cells.length / 2) : cells.length;\n');
swap(/gridTemplateColumns: `repeat\(\$\{cells\.length\}, 1fr\)`,/,
  'gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))`,');
swap(/borderRight: i < cells\.length - 1 \? '1px solid rgba\(255,255,255,\.08\)' : 'none',/,
  `borderRight: (i + 1) % cols ? ${line} : 'none',\n          borderTop: i >= cols ? ${line} : 'none',`);

// Text scales with the screen and wraps instead of ending in "...".
swap(/fontSize: c\.primary \? 36 : 30,/,
  "fontSize: c.primary ? 'clamp(24px, 2.6vw, 34px)' : 'clamp(22px, 2.2vw, 28px)',");
swap(/overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',(?=\s*\}\}>\s*\{c\.value\})/,
  "overflowWrap: 'break-word',");

fs.writeFileSync(file, s.replace(/\n/g, eol));
console.log('Updated ' + file);