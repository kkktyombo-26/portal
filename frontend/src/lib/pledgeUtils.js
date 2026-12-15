/**
 * lib/pledgeUtils.js
 * ──────────────────
 * Shared formatting helpers for the Pledge Campaign module.
 * Kept outside page.jsx so Next.js App Router does not reject
 * them as invalid Page export fields.
 */

export function fmtMoney(n) {
  const num = Number(n) || 0;
  if (num >= 1_000_000) return `${(num / 1_000_000).toFixed(1)}M`;
  if (num >= 1_000)     return `${(num / 1_000).toFixed(0)}K`;
  return num.toLocaleString();
}

export function fmtDate(d) {
  if (!d) return '—';
  return new Date(d).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
}

export function pctBar(paid, pledged) {
  if (!pledged || pledged <= 0) return 0;
  return Math.min(100, Math.round((paid / pledged) * 100));
}



/**
 * Year helpers — add these to lib/pledgeUtils.js (alongside fmtMoney, fmtDate,
 * pctBar) and import them from BOTH app/dashboard/page.jsx and
 * app/dashboard/pledges/page.jsx, so the two screens can never disagree about
 * which year they open on.
 *
 * In pledges/page.jsx, delete the local defaultPledgeYear() and replace the
 * availableYears / selectedYear memos with:
 *
 *   const availableYears = useMemo(() => pledgeYearsOf(campaigns), [campaigns]);
 *   const selectedYear   = useMemo(
 *     () => resolvePledgeYear(yearChoice, availableYears, defaultYear, 'all'),
 *     [yearChoice, availableYears, defaultYear],
 *   );
 */

/** From October the parish opens next year's pledges. */
export function defaultPledgeYear(now = new Date()) {
  return now.getMonth() >= 9 ? now.getFullYear() + 1 : now.getFullYear();
}

/** Distinct years present in the rows, newest first. */
export function pledgeYearsOf(rows = []) {
  const set = new Set(
    rows
      .map(r => r?.pledge_year ?? r?.year)
      .filter(v => v != null && v !== '')   // Number(null) is 0 — would add a year "0"
      .map(Number)
      .filter(Number.isFinite),
  );
  return [...set].sort((a, b) => b - a);
}

/**
 * Order of preference:
 *   1. the user's choice, if the register still holds it ('all' always valid)
 *   2. the default year (next year from October, else this year)
 *   3. the calendar year
 *   4. the newest year that has rows
 *   5. whenEmpty — 'all' on the pledges page, the default year on the dashboard
 */
export function resolvePledgeYear(choice, available, defaultYear, whenEmpty = 'all') {
  if (choice === 'all') return 'all';
  if (choice !== null && available.includes(choice)) return choice;
  if (available.includes(defaultYear)) return defaultYear;
  const calendarYear = new Date().getFullYear();
  if (available.includes(calendarYear)) return calendarYear;
  return available[0] ?? whenEmpty;
}