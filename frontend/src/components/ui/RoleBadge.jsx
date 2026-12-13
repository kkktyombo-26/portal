"use client";
import { ROLE_LABELS, DEPARTMENT_LABELS } from '../../lib/permissions';

/* ─── BSS-KKKT-2026-063 ───────────────────────────────────────────────────────
 * ⚠ THE SECOND COPY OF THE ROLE MAP, WITH FOUR OF THE ELEVEN ROLES.
 *
 *   Sidebar.jsx carries this note at the top of the file:
 *
 *     "Role and department labels live in lib/permissions.js, next to the
 *      access helper, because the dashboard header needs the same strings.
 *      Two copies of this map is how the first version ended up with four of
 *      the eleven roles."
 *
 *   This file WAS that second copy, with four of the eleven roles:
 *
 *     const ROLE_LABELS = {
 *       pastor:       { en: 'Pastor',       sw: 'Mchungaji' },
 *       elder:        { en: 'Elder',        sw: 'Mzee' },
 *       group_leader: { en: 'Group Leader', sw: 'Kiongozi' },
 *       member:       { en: 'Member',       sw: 'Msharika' },
 *     };
 *
 *   It shadowed the real export of the same name, and the fallback
 *   `ROLE_LABELS[role]?.[lang] || role` meant a missing entry printed the
 *   DATABASE VALUE. Measured against the live matrix, in the member register:
 *
 *     super_admin    → "super_admin"
 *     admin          → "admin"
 *     mweka_hazina   → "mweka_hazina"
 *     mhasibu        → "mhasibu"
 *     auditor        → "auditor"
 *     muinjilisti    → "muinjilisti"
 *     mtheolojia     → "mtheolojia"
 *     parish_worker  → "parish_worker"
 *
 *   Eight of eleven roles rendered as raw snake_case to the Katibu reading the
 *   register. 'pastor', the one entry that cannot occur — migration 003
 *   renamed it to super_admin — was the only role given the darkest dot.
 *
 *   It also disagreed with the real labels where it did match: the parish's
 *   own wording is "Mzee wa Kanisa" and "Kiongozi wa Jumuiya", not "Mzee" and
 *   "Kiongozi". A member register that abbreviates the eldership is not
 *   showing the parish its own structure.
 *
 * ⚠ DEPARTMENT IS ACCEPTED HERE BUT NEVER ARRIVES. `u.department` is in no
 *   field tier in config/permissions.js, so no page can pass it today and
 *   every admin reads as a bare "Admin". The prop is here so that adding the
 *   column to the tiers is the only change needed. See the note at the foot of
 *   this file — the same gap blocks saving an admin's record entirely.
 * ──────────────────────────────────────────────────────────────────────────── */

/**
 * Four weights of dot, by how much of the parish a role answers for. Derived
 * from the role, never hand-listed per role, so a role added to the matrix
 * gets a dot without this file being touched.
 */
const PARISH_WIDE = new Set(['super_admin', 'admin']);
const STEWARDSHIP = new Set(['mweka_hazina', 'mhasibu', 'auditor']);
const PASTORAL    = new Set(['elder', 'group_leader', 'muinjilisti', 'mtheolojia', 'parish_worker']);

function dotVariant(role) {
  if (PARISH_WIDE.has(role)) return 'gold';
  if (STEWARDSHIP.has(role)) return 'navy';
  if (PASTORAL.has(role))    return 'muted';
  return 'faint';
}

const DOT_COLOR = {
  gold:  'var(--gold)',
  navy:  'var(--navy)',
  muted: 'var(--text-tertiary)',
  faint: 'var(--text-disabled)',
};

/**
 * A member's role, as the parish words it.
 *
 * @param {object}  p
 * @param {string}  p.role          users.role
 * @param {string} [p.department]   users.department, for role 'admin'
 * @param {string} [p.lang]         'en' | 'sw'
 */
export default function RoleBadge({ role, department = null, lang = 'en' }) {
  const l = lang === 'sw' ? 'sw' : 'en';

  const roleText = ROLE_LABELS[role]?.[l] ?? ROLE_LABELS[role]?.en ?? null;
  const deptText = department ? (DEPARTMENT_LABELS[department]?.[l] ?? department) : null;

  /**
   * ⚠ An unknown role is NOT printed raw.
   *
   *   `|| role` is how eight real roles came to be shown as snake_case. A role
   *   this file does not recognise is either a matrix entry newer than
   *   lib/permissions.js or a value no migration should have left behind, and
   *   neither is something to put in front of the Katibu as if it were a
   *   title. It renders as the value in a monospace face, visibly a raw datum
   *   rather than a label, with the role in the tooltip so whoever reports it
   *   can say what they saw.
   */
  if (!roleText) {
    return (
      <span className="inline-flex items-center gap-1.5" title={`Unmapped role: ${role ?? '—'}`}>
        <span className="status-dot" style={{ background: 'var(--danger)', flexShrink: 0 }} />
        <span className="font-mono" style={{
          fontSize: '0.6875rem', fontWeight: 600,
          color: 'var(--danger)', letterSpacing: '0.02em',
        }}>
          {role ?? '—'}
        </span>
      </span>
    );
  }

  const label = deptText ? `${roleText} — ${deptText}` : roleText;

  return (
    <span className="inline-flex items-center gap-1.5" title={label}>
      <span
        className="status-dot"
        style={{ background: DOT_COLOR[dotVariant(role)], flexShrink: 0 }}
      />
      <span style={{
        fontSize: '0.6875rem',
        fontWeight: 700,
        letterSpacing: '0.08em',
        textTransform: 'uppercase',
        color: 'var(--text-tertiary)',
        whiteSpace: 'nowrap',
      }}>
        {label}
      </span>
    </span>
  );
}

/**
 * ─────────────────────────────────────────────────────────────────────────────
 * ⚠ THE DEPARTMENT COLUMN IS NEVER SENT, AND IT BLOCKS MORE THAN THIS BADGE
 *
 * FIELD_TIERS in config/permissions.js lists `u.role` and no tier — not even
 * `full` — lists `u.department`. So GET /api/users never returns it, and:
 *
 *   1. Every `admin` reads as a bare "Admin" wherever a member is listed. A
 *      Milki admin and a Fedha admin are the same word on screen, which is the
 *      exact thing DEPARTMENT_LABELS exists to prevent — its own doc comment
 *      says so.
 *
 *   2. MORE SERIOUSLY — an admin's record cannot be saved at all. In
 *      app/dashboard/members/page.jsx, handleSave does:
 *
 *        const nextRole = payload.role ?? form.role;        // 'admin'
 *        const nextDept = payload.department ?? form.department;  // undefined
 *        if (nextRole === 'admin' && !nextDept) { showToast(…); return; }
 *
 *      A super_admin correcting an admin's PHONE never touches role, so
 *      payload.role is undefined, nextRole falls back to 'admin', nextDept
 *      falls back to a field the server never sent, and the guard refuses the
 *      save before it leaves the browser. The department is sitting in the
 *      database the whole time. Five of the thirteen permission keys are
 *      admin:<department>, so five groups of staff records are unsaveable from
 *      the register, and the toast blames a missing department.
 *
 * THE FIX IS TWO LINES AND NEITHER IS IN THIS FILE:
 *   • add 'u.department' to FIELD_TIERS.full (and to the leader tier if the
 *     parish wants an elder to see which committee an admin sits on);
 *   • in members/page.jsx, run that guard only when the role was actually
 *     touched — `if (payload.role === 'admin' && !nextDept)` — because when
 *     role is untouched the server already holds a consistent pair and the
 *     client has nothing to check it against.
 *
 * Both are left undone deliberately: one is a schema-tier decision for the
 * parish and the other changes save behaviour, neither of which belongs in a
 * restyle. Flagged rather than fixed.
 * ─────────────────────────────────────────────────────────────────────────────
 */