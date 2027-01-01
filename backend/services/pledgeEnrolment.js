/**
 * services/pledgeEnrolment.js
 * ───────────────────────────
 * Ref: BSS-KKKT-2026-010
 *
 * Every numbered member and every student is subscribed to every church-wide
 * campaign. Students never own an ahadi_number, so is_student admits them.
 *
 * WHAT A PLACEHOLDER IS
 * ─────────────────────
 * A member_pledges row with is_placeholder = 1 and annual_amount = 0. It
 * means "this member belongs to this campaign and nobody has stated an
 * amount yet". It is NOT a pledge of zero shillings, and the difference
 * matters in three places:
 *
 *   · Fulfilment. Every path that sets is_fulfilled already requires
 *     annual_amount > 0, so a placeholder can never read as fulfilled. Had
 *     it not, 982 members would have been reported as having paid up in
 *     full the moment this ran.
 *   · The importer. It fills placeholders rather than inserting beside them.
 *   · Anything a person reads. "Hakuna ahadi bado" (no pledge yet), never
 *     "ahadi 0/=", which a member would read as the parish believing they
 *     promised nothing.
 *
 * A member who genuinely pledges nothing gets is_placeholder = 0 and
 * annual_amount = 0 — a stated figure that happens to be zero. The flag
 * records whether a human has spoken, which is exactly the distinction in
 * "a default pledge of 0 if the member has not explicitly put one".
 *
 * WHY ONE FILE
 * ────────────
 * Enrolment happens at four unrelated moments: a pledge number is issued, a
 * member is created with one, a thousand are created at once, and a new
 * church-wide campaign opens. config/memberReach.js was extracted after the
 * same rule had been written three times and carried the same two bugs in
 * each copy. One function, four callers.
 *
 * IDEMPOTENT
 * ──────────
 * Everything here relies on the UNIQUE (member_id, campaign_id) key that
 * migration 08 adds, via INSERT ... ON DUPLICATE KEY UPDATE on a column set
 * to its own value — a no-op touch. Running enrolment twice changes nothing,
 * so a caller never has to ask whether it has already run. Without that key
 * the same member would collect a new placeholder on every call.
 *
 * The assigned column is qualified as member_pledges.member_id, and has to
 * be: pledge_campaigns carries a member_id too, so an unqualified one is
 * ambiguous in a statement that joins both. See NO_OP_ON_DUPLICATE.
 *
 * NEVER THROWS INTO A REQUEST
 * ───────────────────────────
 * enrolMember() and enrolCampaign() return a count and swallow their own
 * errors into the log. Enrolment is a consequence of the caller's action,
 * not the action itself: a member whose pledge number saved must not get a
 * 500 because a placeholder could not be written, which would tell them the
 * number failed when it did not. The migration can be re-run to repair any
 * gap, and listMissing() reports one.
 */

const db = require('../config/db');

/** A member is enrolled only while they are a live member of this parish. */
const MEMBER_IS_LIVE = "u.is_active = 1 AND u.member_status = 'hai'";

/** Who gets pledge rows: numbered members, and students (who own no number). */
const IS_ENROLLABLE = '(u.ahadi_number IS NOT NULL OR u.is_student = 1)';

/**
 * Columns written for a placeholder. status is 'active' — the SUBSCRIPTION is
 * real and takes effect at once, which is what lets an elder record a payment
 * against it. The AMOUNT is what has not been decided, and that is carried by
 * is_placeholder, not by status. Overloading status to mean both is what this
 * codebase has been unpicking all week.
 */
const PLACEHOLDER_SQL = `
  INSERT INTO member_pledges
    (campaign_id, member_id, pledge_type_id, pledge_year,
     annual_amount, is_fulfilled, status, is_placeholder, created_by)
  SELECT pc.id, u.id, pc.pledge_type_id, pc.pledge_year,
         0, 0, 'active', 1, ?
    FROM users u
    CROSS JOIN pledge_campaigns pc
   WHERE pc.is_active = 1
     AND pc.scope = 'church'
     AND ${IS_ENROLLABLE}
     AND ${MEMBER_IS_LIVE}
`;

// Qualified with the table name, and it must stay that way.
//
// In an INSERT ... SELECT ... ON DUPLICATE KEY UPDATE, MySQL resolves the
// assigned column against BOTH the target table and the SELECT's tables. The
// SELECT below cross-joins pledge_campaigns, which has a member_id of its own
// — it is how a scope='member' campaign names its member — so a bare
// `member_id = member_id` is ambiguous and the statement fails with 1052.
// That is what broke the first run of migration 08 against the live database.
const NO_OP_ON_DUPLICATE =
  ' ON DUPLICATE KEY UPDATE member_pledges.member_id = member_pledges.member_id';

/**
 * Enrol one member into every church-wide campaign.
 * Called when a pledge number is issued — by Fedha, by an admin, or by the
 * member themselves on their profile.
 *
 * @returns {Promise<number>} placeholders created (0 if already enrolled)
 */
async function enrolMember(memberId, actorId = null) {
  const id = Number(memberId);
  if (!Number.isFinite(id) || id <= 0) return 0;

  try {
    const [res] = await db.execute(
      `${PLACEHOLDER_SQL} AND u.id = ?${NO_OP_ON_DUPLICATE}`,
      [actorId, id]
    );
    // With ON DUPLICATE KEY UPDATE, MySQL reports affectedRows as 1 for a
    // row inserted, 2 for a row updated, and 0 for a row set to its own
    // current value. `member_id = member_id` is always that third case, so
    // affectedRows is exactly the number of NEW placeholders and an
    // already-enrolled member reports 0. That is the whole trick: the count
    // is meaningful without a separate existence check.
    return res.affectedRows || 0;
  } catch (err) {
    console.error(`[enrolment] member ${id} not enrolled:`, err.message);
    return 0;
  }
}

/**
 * Enrol many members at once. Used by the bulk member uploader, where a
 * thousand rows land in one request and a query each would be a thousand
 * round trips.
 */
async function enrolMembers(memberIds, actorId = null) {
  const ids = [...new Set((memberIds || []).map(Number).filter(n => Number.isFinite(n) && n > 0))];
  if (!ids.length) return 0;

  let created = 0;
  const CHUNK = 500;   // keeps the IN list and the placeholder list sane
  for (let i = 0; i < ids.length; i += CHUNK) {
    const slice = ids.slice(i, i + CHUNK);
    try {
      const [res] = await db.execute(
        `${PLACEHOLDER_SQL} AND u.id IN (${slice.map(() => '?').join(',')})${NO_OP_ON_DUPLICATE}`,
        [actorId, ...slice]
      );
      created += res.affectedRows || 0;   // inserts only — see enrolMember
    } catch (err) {
      console.error(`[enrolment] chunk of ${slice.length} not enrolled:`, err.message);
    }
  }
  return created;
}

/**
 * Enrol every numbered member and student into ONE campaign.
 * Called when a church-wide campaign is created, so the parish does not have
 * to be re-enrolled by hand each year.
 *
 * Takes no notice of the campaign's scope on purpose — the caller decides
 * that, because a group-scoped campaign enrols its group and not the parish.
 * Passing a group campaign here would subscribe all 982 members to it.
 */
async function enrolCampaign(campaignId, actorId = null) {
  const id = Number(campaignId);
  if (!Number.isFinite(id) || id <= 0) return 0;

  try {
    const [res] = await db.execute(
      `INSERT INTO member_pledges
         (campaign_id, member_id, pledge_type_id, pledge_year,
          annual_amount, is_fulfilled, status, is_placeholder, created_by)
       SELECT pc.id, u.id, pc.pledge_type_id, pc.pledge_year,
              0, 0, 'active', 1, ?
         FROM pledge_campaigns pc
         CROSS JOIN users u
        WHERE pc.id = ?
          AND ${IS_ENROLLABLE}
          AND ${MEMBER_IS_LIVE}${NO_OP_ON_DUPLICATE}`,   // qualified — pc has a member_id too
      [actorId, id]
    );
    return res.affectedRows || 0;   // inserts only — see enrolMember
  } catch (err) {
    console.error(`[enrolment] campaign ${id} not enrolled:`, err.message);
    return 0;
  }
}

/**
 * How many (member, church campaign) pairs have no row at all.
 *
 * Zero is the only healthy answer. A non-zero count means enrolment failed
 * somewhere and was swallowed into the log, which is the price of never
 * failing a caller's request. The migration repairs it; this reports it, so
 * a dashboard or a scheduled check can notice without anyone reading logs.
 */
async function listMissing() {
  const [[row]] = await db.execute(`
    SELECT COUNT(*) AS n
      FROM users u
      CROSS JOIN pledge_campaigns pc
      LEFT JOIN member_pledges mp
             ON mp.member_id = u.id AND mp.campaign_id = pc.id
     WHERE pc.is_active = 1
       AND pc.scope = 'church'
       AND ${IS_ENROLLABLE}
       AND ${MEMBER_IS_LIVE}
       AND mp.id IS NULL
  `);
  return Number(row?.n || 0);
}

module.exports = {
  enrolMember,
  enrolMembers,
  enrolCampaign,
  listMissing,
  MEMBER_IS_LIVE,
};