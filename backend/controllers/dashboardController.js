// controllers/dashboardController.js
//
// GET /api/dashboard/counts
//
// Powers the badge numbers next to the sidebar nav items.
//
// Design notes
// ────────────
// 1. Every count here is *actionable* — it answers "is there something waiting
//    for me?", not "how many rows exist?". A badge that permanently reads 143
//    stops carrying information, so totals (all members, every announcement
//    ever posted) are deliberately not returned.
//
// 2. The whole thing is ONE database round trip. Each count is a scalar
//    subquery stitched into a single SELECT. A seven-query fan-out would cost
//    seven times the latency on an endpoint the sidebar polls.
//
// 3. Counts are built per GRANT. A caller never receives a key they are not
//    entitled to, so the response cannot leak the existence of data they
//    cannot see. A missing key means "no badge" — useSidebarCounts never
//    defaults one to 0.
//
// ─────────────────────────────────────────────────────────────────────────────
// ⚠ WHAT WAS HERE BEFORE, AND WHY IT WAS BROKEN  (BSS-KKKT-2026-003/004)
//
//     const MANAGERS        = ['pastor', 'elder'];
//     const PLEDGE_MANAGERS = ['pastor', 'elder', 'group_leader'];
//
// Four separate faults, all of them live:
//
//   a) 'pastor' NO LONGER EXISTS. It was renamed to 'super_admin'. Every test
//      against these arrays failed for the Mchungaji, so the person with ALL
//      ACCESS received NO BADGES AT ALL — no pending members, no resolutions,
//      no pledges. Silent, because a missing key renders as no badge, which
//      looks exactly like an empty queue.
//
//   b) PLEDGE_MANAGERS gave `elder` and `group_leader` a church-wide count of
//      pending pledge payments. The parish rule is "Elder = Not Sadaka" and
//      "Group Leader – Not SADAKA". Neither holds any sadaka grant, so the
//      badge sat next to a nav item they cannot see, counting rows on a page
//      they cannot open — and told them how much offering traffic the parish
//      has. That is the leak this file was supposed to prevent.
//
//   c) MANAGERS gave `elder` the registration queue, which belongs to whoever
//      holds usajili:write — that is admin:katibu, not elders. Meanwhile
//      admin:katibu, who can genuinely approve registrations, got nothing.
//
//   d) The roles who actually run the money — admin:fedha, mweka_hazina,
//      mhasibu — appeared in neither array and so received no pledge badge.
//
// Nothing below tests a role name. Every count is gated on the same
// expression as the nav item it decorates, so the badge and the page can
// never disagree. If you add a count, copy the gate from Sidebar.jsx.
// ─────────────────────────────────────────────────────────────────────────────

const db = require('../config/db');
const {
  MODULES,
  can,
  levelFor,
  moduleScope,
} = require('../config/permissions');

// How far back "new announcements" looks. Interpolated directly into SQL —
// it is a module constant, never user input.
const ANNOUNCEMENT_WINDOW_DAYS = 7;

/**
 * Build the meetings visibility condition for the `m` table alias.
 *
 * MIRRORS buildScopeCondition() in meetingsController.js — same module, same
 * moduleScope() call, same three branches. The two must stay identical or the
 * badge counts meetings the page will not list.
 *
 * Note the per-module scope lookup rather than the member scope: an elder's
 * member reach is their own jumuiya, but BSS-KKKT-2026-006 made their meeting
 * reach parish-wide, and moduleScope() is where that override lives.
 */
async function buildMeetingScope(user) {
  const scope = moduleScope(user, MODULES.VIKAO);

  if (scope === 'all') {
    return { condition: '1=1', params: [] };
  }

  const groupId = user.group_id ?? user.groupId ?? null;

  if (scope === 'group' && groupId != null) {
    return {
      condition: '(m.group_id IS NULL OR m.group_id = ?)',
      params: [groupId],
    };
  }

  // Regular member — church-level meetings plus any group they belong to.
  const [memberships] = await db.execute(
    `SELECT DISTINCT group_id FROM group_members
      WHERE member_id = ? AND status = 'active'`,
    [user.id]
  );

  const groupIds = memberships.map(r => r.group_id).filter(Boolean);

  if (!groupIds.length) {
    return { condition: 'm.group_id IS NULL', params: [] };
  }

  const placeholders = groupIds.map(() => '?').join(', ');
  return {
    condition: `(m.group_id IS NULL OR m.group_id IN (${placeholders}))`,
    params: groupIds,
  };
}

/**
 * Assemble the list of counts this particular caller is entitled to.
 * Each entry is { key, sql, params } where sql is a complete scalar subquery.
 */
async function buildCountSpec(user) {
  const groupId = user.group_id ?? user.groupId ?? null;

  // ── the gates, each copied from the nav item it decorates ───────────────
  const seesRegistry    = can(user, MODULES.USAJILI, 'write');   // Sidebar: pending-members
  const seesMeetings    = levelFor(user, MODULES.VIKAO) !== 'none'; // Sidebar: meetings
  const manageMeetings  = can(user, MODULES.VIKAO, 'write');     // Sidebar: resolutions
  const managesSadaka   = can(user, MODULES.SADAKA, 'write');    // Sidebar: pledges
  const decidesClearance= can(user, MODULES.UWAKILI, 'delete');  // Sidebar: clearances/approve

  const { condition: mScope, params: mScopeParams } = seesMeetings
    ? await buildMeetingScope(user)
    : { condition: '1=0', params: [] };

  const spec = [];

  // ── Members awaiting approval ──────────────────────────────────────────────
  // Whoever can approve a registration gets the queue — usajili:write. That
  // is admin:katibu and super_admin, and NOT elders, who cannot action it.
  if (seesRegistry) {
    spec.push({
      key: 'pendingMembers',
      sql: `SELECT COUNT(*) FROM users
             WHERE is_active = 0 AND is_verified = 0`,
      params: [],
    });
  }

  // ── Announcements posted recently ─────────────────────────────────────────
  // ⚠ RECONCILE WITH getAnnouncements(). This badge must be scoped exactly as
  // that endpoint scopes its list, or the number will not match the page.
  // I have not seen that controller; the parish-wide branch below is gated on
  // washarika scope, which is the closest grant-derived stand-in for the old
  // `role === 'pastor'` test. If getAnnouncements() scopes announcements some
  // other way, change this to match it and not the reverse.
  const seesAllAnnouncements = moduleScope(user, MODULES.WASHARIKA) === 'all';

  if (seesAllAnnouncements) {
    spec.push({
      key: 'newAnnouncements',
      sql: `SELECT COUNT(*) FROM announcements a
             WHERE a.created_at >= DATE_SUB(NOW(), INTERVAL ${ANNOUNCEMENT_WINDOW_DAYS} DAY)`,
      params: [],
    });
  } else {
    spec.push({
      key: 'newAnnouncements',
      sql: `SELECT COUNT(*) FROM announcements a
             WHERE a.created_at >= DATE_SUB(NOW(), INTERVAL ${ANNOUNCEMENT_WINDOW_DAYS} DAY)
               AND (a.scope = 'church' OR (a.scope = 'group' AND a.group_id = ?))`,
      params: [groupId || 0],
    });
  }

  // ── Events still to come (Ratiba) ─────────────────────────────────────────
  // The nav item is ungated, so the count is too.
  spec.push({
    key: 'upcomingEvents',
    sql: `SELECT COUNT(*) FROM events
           WHERE event_date >= CURDATE()`,
    params: [],
  });

  // ── Scheduled meetings still to come (Vikao) ──────────────────────────────
  if (seesMeetings) {
    spec.push({
      key: 'upcomingMeetings',
      sql: `SELECT COUNT(*) FROM meetings m
             WHERE (${mScope})
               AND m.status       = 'scheduled'
               AND m.meeting_date >= CURDATE()`,
      params: [...mScopeParams],
    });
  }

  // ── Open and overdue resolutions (Maazimio) ───────────────────────────────
  // The Maazimio nav item is gated on vikao:write, so the counts follow it.
  if (manageMeetings) {
    spec.push({
      key: 'openResolutions',
      sql: `SELECT COUNT(*) FROM meeting_resolutions mr
             JOIN meetings m ON m.id = mr.meeting_id
             WHERE (${mScope})
               AND mr.implementation_status IN ('pending', 'in_progress')`,
      params: [...mScopeParams],
    });

    spec.push({
      key: 'overdueResolutions',
      sql: `SELECT COUNT(*) FROM meeting_resolutions mr
             JOIN meetings m ON m.id = mr.meeting_id
             WHERE (${mScope})
               AND mr.implementation_status IN ('pending', 'in_progress')
               AND mr.deadline IS NOT NULL
               AND mr.deadline < CURDATE()`,
      params: [...mScopeParams],
    });
  }

  // ── Pledge payments awaiting confirmation ─────────────────────────────────
  // ⚠ EXCLUDES source='elder'.
  //
  // Elder clearances share the pending_confirmation status but are a separate
  // queue with a separate approver and a separate badge. Counting them here
  // too would (a) double-count them across two badges, and (b) show the
  // Treasurer and the Accountant a number they cannot act on, since the
  // Pledges page cannot decide an elder's row — pledgeController refuses it.
  //
  // Deliberately unscoped by group, to match the existing pending-payments
  // endpoint in pledgeController.js. If that endpoint ever gains group
  // scoping, mirror it here or the badge will disagree with the page.
  if (managesSadaka) {
    spec.push({
      key: 'pendingPledgePayments',
      sql: `SELECT COUNT(*) FROM pledge_payments
             WHERE status = 'pending_confirmation'
               AND source <> 'elder'`,
      params: [],
    });
  }

  // ── Elder clearances awaiting authorisation (BSS-KKKT-2026-004) ───────────
  // uwakili:delete — admin:fedha and super_admin. The parish asked for Fedha
  // na Mipango alone, so the Treasurer and the Accountant never receive this
  // key and never learn the size of the queue.
  if (decidesClearance) {
    spec.push({
      key: 'pendingClearances',
      sql: `SELECT COUNT(*) FROM pledge_payments
             WHERE source = 'elder'
               AND status = 'pending_confirmation'`,
      params: [],
    });
  }

  return spec;
}

// ── GET /api/dashboard/counts ────────────────────────────────────────────────
exports.getSidebarCounts = async (req, res, next) => {
  try {
    const spec = await buildCountSpec(req.user);

    if (!spec.length) {
      return res.json({ success: true, counts: {} });
    }

    const select = spec
      .map(s => `(${s.sql}) AS \`${s.key}\``)
      .join(',\n       ');

    const params = spec.flatMap(s => s.params);

    const [rows] = await db.execute(`SELECT ${select}`, params);
    const row    = rows[0] || {};

    // COUNT() can come back as a string depending on driver settings —
    // coerce so the client never has to think about it.
    const counts = {};
    for (const { key } of spec) {
      counts[key] = Number(row[key] ?? 0);
    }

    // Short cache window: the sidebar polls, and two tabs open on the same
    // account should not each hit the database every few seconds.
    //
    // `private` matters more than it looks: the response body differs per
    // grant, so a shared cache could hand one caller another's keys.
    res.set('Cache-Control', 'private, max-age=15');
    res.set('Vary', 'Authorization');
    res.json({ success: true, counts });
  } catch (err) {
    next(err);
  }
};

// Exported for the test suite, which asserts the gate set against the real
// matrix rather than against a restatement of it.
exports._buildCountSpec = buildCountSpec;