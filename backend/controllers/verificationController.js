/**
 * controllers/verificationController.js
 * ─────────────────────────────────────
 * The phone-verification register.
 * Ref: BSS-KKKT-2026-017
 *
 * WHAT IT ANSWERS
 * ───────────────
 * Which members have proved their phone number by OTP — and therefore can
 * actually sign in — and which never have. The second half is the useful one
 * in practice: it is the list of members the Katibu needs to chase, and it
 * cannot be derived from anywhere else in the system.
 *
 * WHO REACHES IT
 * ──────────────
 * MODULES.UTHIBITISHO at 'read'. The parish named three keys:
 *
 *     admin:fedha     Fedha na Mipango
 *     admin:katibu    Katibu Msaidizi
 *     super_admin     Mchungaji, Katibu — by ALL ACCESS
 *
 * Nobody else, including admin:tehama, who administers accounts and might
 * plausibly want it. They were not named, so they do not have it; one line in
 * config/permissions.js adds them if the parish decides otherwise.
 *
 * ⚠ THERE IS NO WRITE ACTION HERE, AND NONE MAY BE ADDED
 * ──────────────────────────────────────────────────────
 * The obvious next feature is a "resend code" button next to each member.
 * Do not build it on this screen, and do not grant uthibitisho above 'read'.
 *
 * requestPhoneOTP generates a NEW PASSWORD for the member, writes its hash to
 * users.password, and sends it by SMS — all BEFORE anything is verified. So a
 * resend button would let its holder:
 *
 *   • silently invalidate any member's existing password, locking them out of
 *     their own account, and
 *   • have a working password for that account delivered to the member's
 *     phone, for any member in the parish, at will.
 *
 * That is not a reporting screen, it is a password-reset tool for 1057
 * accounts. The register reads; it never triggers. (The underlying behaviour
 * in requestPhoneOTP is worth fixing on its own account — the password should
 * be issued at VERIFY, not at REQUEST — but until it is, this screen must not
 * give anyone a button that fires it.)
 *
 * WHAT IT NEVER RETURNS
 * ─────────────────────
 * otp_hash and verified_token are not in any SELECT in this file, and the
 * lists are explicit rather than `*` so that adding a column to the table
 * cannot quietly start shipping it to a browser. verified_token in particular
 * is a live credential: it completes a registration for fifteen minutes.
 *
 * Member FIELDS come from memberColumns(), not from a list written here —
 * so admin:fedha and admin:katibu see the four fields the role spec allows
 * them (namba ya ahadi, jina, phone, mtaa/jumuiya) and the Mchungaji sees the
 * full record, with no second copy of the tiering to drift.
 */

const db = require('../config/db');
const {
  MODULES,
  can,
  memberColumns,
  memberView,
  moduleScope,
} = require('../config/permissions');

// Page sizes. The parish has ~1057 members, so the default shows a useful
// slice and the ceiling still allows "give me everyone" in one call.
const DEFAULT_LIMIT = 100;
const MAX_LIMIT     = 1000;

// Incomplete registrations are a short follow-up list, not a dataset.
const MAX_INCOMPLETE = 50;

const STATUSES = new Set(['all', 'verified', 'never']);

/**
 * The verified-OTP aggregate, as a derived table.
 *
 * One row per member who has ever had a code accepted. Both conditions
 * matter: user_id IS NOT NULL excludes codes sent to phones with no account,
 * and verified_at IS NOT NULL excludes codes that expired or ran out of
 * attempts — `used = 1` alone is true for all three and counting it would
 * report failed sign-ins as successful ones.
 */
const VERIFIED_AGG = `
  SELECT user_id,
         COUNT(*)         AS verified_count,
         MIN(verified_at) AS first_verified_at,
         MAX(verified_at) AS last_verified_at
    FROM phone_login_otps
   WHERE user_id     IS NOT NULL
     AND verified_at IS NOT NULL
   GROUP BY user_id
`;

/** Clamp to a sane integer; anything unreadable falls back to the default. */
function intParam(value, fallback, max) {
  const n = Number.parseInt(value, 10);
  if (!Number.isFinite(n) || n < 0) return fallback;
  return max === undefined ? n : Math.min(n, max);
}

/**
 * Row scope for this module.
 *
 * Every key that currently holds uthibitisho has member scope 'all', so this
 * adds nothing today. It is here so that granting the module to a narrower
 * role later — a kiongozi wa jumuiya chasing his own community, say — scopes
 * the rows instead of handing over the parish.
 *
 * ⚠ Jumuiya is matched on the TEXT column, not group_id: at KKKT DMP Yombo
 * every users.group_id is NULL and the community lives in users.jumuiya.
 * A group_id join here would silently match nobody.
 */
function scopeClause(user) {
  const scope = moduleScope(user, MODULES.UTHIBITISHO);

  if (scope === 'all') return { sql: '', params: [] };

  if (scope === 'group') {
    if (!user.jumuiya) {
      // Fail closed: no jumuiya on the account means no rows, not all rows.
      return { sql: ' AND 1 = 0', params: [] };
    }
    return { sql: ' AND u.jumuiya = ?', params: [user.jumuiya] };
  }

  return { sql: ' AND u.id = ?', params: [user.id] };
}

// ═══════════════════════════════════════════════════════════════════════════
// GET /api/verifications
//
//   ?status=all | verified | never      which half of the register
//   ?q=<text>                           name, pledge number or phone
//   ?jumuiya=<text>                      one community
//   ?limit, ?offset
// ═══════════════════════════════════════════════════════════════════════════
exports.listVerifications = async (req, res, next) => {
  try {
    if (!can(req.user, MODULES.UTHIBITISHO, 'read')) {
      return res.status(403).json({ success: false, message: 'Access denied.' });
    }

    // Belt and braces: the field tier comes from member access, so a key that
    // somehow held uthibitisho without member read has nothing it may show.
    const cols = memberColumns(req.user);
    if (!cols) {
      return res.status(403).json({
        success: false,
        message: 'Access denied — this register shows member records.',
      });
    }

    const status  = STATUSES.has(req.query.status) ? req.query.status : 'all';
    const limit   = intParam(req.query.limit, DEFAULT_LIMIT, MAX_LIMIT) || DEFAULT_LIMIT;
    const offset  = intParam(req.query.offset, 0);
    const q       = String(req.query.q ?? '').trim();
    const jumuiya = String(req.query.jumuiya ?? '').trim();

    // ── WHERE ────────────────────────────────────────────────────────────────
    // is_active = 1 only. An unapproved account is refused at the OTP request
    // step (ACCOUNT_PENDING), so it can never verify — counting those rows
    // would pad "never verified" with people who are not yet members and make
    // the number look like a problem to solve.
    let where = ' WHERE u.is_active = 1';
    const params = [];

    const scoped = scopeClause(req.user);
    where += scoped.sql;
    params.push(...scoped.params);

    if (status === 'verified') where += ' AND v.user_id IS NOT NULL';
    if (status === 'never')    where += ' AND v.user_id IS NULL';

    if (jumuiya) {
      where += ' AND u.jumuiya = ?';
      params.push(jumuiya);
    }

    if (q) {
      where += ' AND (u.full_name LIKE ? OR u.phone LIKE ? OR u.ahadi_number LIKE ?)';
      const like = `%${q}%`;
      params.push(like, like, like);
    }

    const from = `
        FROM users u
        LEFT JOIN (${VERIFIED_AGG}) v ON v.user_id = u.id
    `;

    // ── Count, for the pager ─────────────────────────────────────────────────
    const [[counted]] = await db.query(
      `SELECT COUNT(*) AS total ${from} ${where}`,
      params
    );

    // ── The page ─────────────────────────────────────────────────────────────
    // Never-verified rows sort last when both halves are shown: MySQL puts
    // NULL first on a DESC sort, which would open the screen on the members
    // who have done nothing.
    const order = status === 'never'
      ? ' ORDER BY u.full_name ASC'
      : ' ORDER BY v.last_verified_at IS NULL, v.last_verified_at DESC, u.full_name ASC';

    const [rows] = await db.query(
      `SELECT ${cols},
              v.verified_count,
              v.first_verified_at,
              v.last_verified_at
         ${from}
         ${where}
         ${order}
        LIMIT ${limit} OFFSET ${offset}`,
      params
    );

    // ── Summary tiles ────────────────────────────────────────────────────────
    // Scoped and jumuiya-filtered like the list, but NOT narrowed by `status`
    // or `q` — the tiles are the denominator the list is a slice of, so they
    // must not move when the user types in the search box.
    let summaryWhere = ' WHERE u.is_active = 1' + scoped.sql;
    const summaryParams = [...scoped.params];
    if (jumuiya) { summaryWhere += ' AND u.jumuiya = ?'; summaryParams.push(jumuiya); }

    const [[summary]] = await db.query(
      `SELECT COUNT(*)                                        AS members,
              COALESCE(SUM(v.user_id IS NOT NULL), 0)         AS verified,
              COALESCE(SUM(v.user_id IS NULL), 0)             AS never_verified,
              COALESCE(SUM(v.last_verified_at >= CURDATE()), 0)                        AS verified_today,
              COALESCE(SUM(v.last_verified_at >= DATE_SUB(CURDATE(), INTERVAL 7 DAY)), 0) AS verified_week
         ${from}
         ${summaryWhere}`,
      summaryParams
    );

    return res.json({
      success: true,
      data: {
        summary: {
          members:        Number(summary.members),
          verified:       Number(summary.verified),
          never_verified: Number(summary.never_verified),
          verified_today: Number(summary.verified_today),
          verified_week:  Number(summary.verified_week),
        },
        rows,
        total:  Number(counted.total),
        limit,
        offset,
        status,
        // The field tier the rows were built from. The client uses it to pick
        // a table layout; it is not a permission and decides nothing.
        fields: memberView(req.user).fields,
      },
    });
  } catch (err) {
    // A missing column means migration 13 has not run on this server. Say so,
    // rather than letting a 500 with a raw MySQL message reach the screen.
    if (err.errno === 1054) {
      return res.status(503).json({
        success: false,
        code: 'MIGRATION_PENDING',
        message:
          'Daftari la uthibitisho bado haliko tayari kwenye seva hii. ' +
          '/ The verification register is not ready on this server yet ' +
          '(run backend/migrate-verification-13.js).',
      });
    }
    return next(err);
  }
};

// ═══════════════════════════════════════════════════════════════════════════
// GET /api/verifications/incomplete
//
// Phones that passed OTP but have no account behind them: someone began
// registering and stopped. The Katibu admits members, so this is his
// follow-up list.
//
// These are NOT member records — there is no member to show — so the
// response is the phone number and the timing, nothing else. No name exists
// to withhold.
// ═══════════════════════════════════════════════════════════════════════════
exports.listIncompleteRegistrations = async (req, res, next) => {
  try {
    if (!can(req.user, MODULES.UTHIBITISHO, 'read')) {
      return res.status(403).json({ success: false, message: 'Access denied.' });
    }

    const limit = intParam(req.query.limit, MAX_INCOMPLETE, MAX_INCOMPLETE) || MAX_INCOMPLETE;

    // purpose = 'registration' AND user_id IS NULL, not one or the other:
    // a row can be purpose 'login' with a NULL user_id if the account was
    // deleted afterwards (the FK is ON DELETE SET NULL), and that is a
    // departed member, not an unfinished registration.
    const [rows] = await db.query(
      `SELECT phone,
              MAX(verified_at) AS last_verified_at,
              COUNT(*)         AS attempts
         FROM phone_login_otps
        WHERE user_id     IS NULL
          AND verified_at IS NOT NULL
          AND purpose      = 'registration'
        GROUP BY phone
        ORDER BY last_verified_at DESC
        LIMIT ${limit}`
    );

    return res.json({ success: true, data: { rows, limit } });
  } catch (err) {
    if (err.errno === 1054) {
      return res.status(503).json({
        success: false,
        code: 'MIGRATION_PENDING',
        message:
          'Daftari la uthibitisho bado haliko tayari kwenye seva hii. ' +
          '/ The verification register is not ready on this server yet ' +
          '(run backend/migrate-verification-13.js).',
      });
    }
    return next(err);
  }
};