/**
 * controllers/clearanceController.js
 * ──────────────────────────────────
 * Pledge clearances — elders record, Fedha na Mipango authorises.
 * Ref: BSS-KKKT-2026-004
 *
 * The workflow
 * ────────────
 *   1. An elder types an ahadi number.
 *   2. The system returns that member's pledges AND NOTHING ELSE — no name,
 *      no phone, no address, no jumuiya. See the note on the lookup below.
 *   3. The elder enters an amount against one or more of those pledges.
 *   4. Each entry becomes a pledge_payments row with source='elder' and
 *      status='pending_confirmation'. It does NOT count yet.
 *   5. admin:fedha approves or rejects, singly or in bulk. Only on approval
 *      does the money count toward fulfilment.
 *
 * Separation of duties is the point: the person who collects and records is
 * never the person who authorises. An elder holds uwakili:write and cannot
 * reach the approval endpoints; admin:fedha holds uwakili:full.
 *
 * What an elder still cannot do
 * ─────────────────────────────
 * Elders hold NO sadaka grant. Not campaign lists, not totals, not reports,
 * not another member's payment history, not a member record. The parish rule
 * "Elder = Not Sadaka" is intact; this is a narrow submit-for-approval
 * capability that happens to write to the offerings tables.
 */

const db = require('../config/db');
const { MODULES, can, moduleScope } = require('../config/permissions');
const ahadi = require('../config/ahadiNumber');

const SCOPE = () => MODULES.UWAKILI;

const denied = (res, message = 'Access denied.') =>
  res.status(403).json({ success: false, message });

const VALID_METHODS = ['cash', 'bank_transfer', 'mobile_money', 'cheque'];

/** Clearance row scope for this caller: 'all' | 'group' | 'own'. */
const clearanceScope = (user) => moduleScope(user, MODULES.UWAKILI);

/**
 * SQL fragment restricting `users u` to the members this caller may clear.
 *
 * An elder is scoped to his own jumuiya by members.scope. A number outside it
 * is reported as NOT FOUND rather than forbidden — a 403 would confirm that
 * the number exists and belongs to someone, which is precisely the detail the
 * parish asked to withhold.
 */
async function memberScopeClause(user) {
  const scope = clearanceScope(user);

  if (scope === 'all') return { clause: '1=1', params: [] };
  if (scope !== 'group') return { clause: 'u.id = ?', params: [user.id] };

  // ── Why this reads the database instead of trusting the token ───────────
  //
  // ⚠ THIS CLAUSE USED TO BE `u.group_id = ?` AND MATCHED NOTHING.
  //
  // KKKT DMP Yombo organises its members by JUMUIYA — a name stored on
  // users.jumuiya ('KIWALANI', 'Jumuiya ya Upendo'). users.group_id belongs to
  // the `groups` table, which this parish does not populate: a live check of
  // the register found members with a jumuiya and group_id NULL.
  //
  // So the old clause took the `group_id == null` branch and returned 1=0,
  // which denies everything. Every elder lookup answered 404 whatever number
  // was typed, and nothing in the response said why — it looked exactly like a
  // register with no pledge numbers in it.
  //
  // Both keys are honoured now, because either may be the one in use:
  //   • group_id, when the parish has put members into `groups`
  //   • jumuiya,  which is what is actually filled in today
  //
  // The caller's own values are read from the database rather than the token:
  // the JWT carries only id, role, department and groupId, so jumuiya is not
  // in it, and an elder's jumuiya can be corrected without forcing every
  // elder to sign in again.
  //
  // With neither populated this still returns 1=0 — an elder whose own record
  // says nothing about where they serve must not be handed the whole parish.
  // That case is now worth an operator's attention, so it is logged.
  const [[me]] = await db.execute(
    'SELECT group_id, jumuiya FROM users WHERE id = ?',
    [user.id]
  );

  const gid = me?.group_id ?? null;
  const jum = String(me?.jumuiya ?? '').trim();

  const parts = [];
  const params = [];
  if (gid != null) { parts.push('u.group_id = ?'); params.push(gid); }
  if (jum)         { parts.push('u.jumuiya = ?');  params.push(jum); }

  if (!parts.length) {
    console.warn(
      `[clearances] user ${user.id} (${user.role}) is jumuiya-scoped but has ` +
      'neither group_id nor jumuiya set — every lookup will return not found. ' +
      'Set their jumuiya on the members screen.'
    );
    return { clause: '1=0', params: [] };
  }

  return { clause: `(${parts.join(' OR ')})`, params };
}

/** The number a person pays under: their own, or for a student the parent's. */
const NUMBER_SQL = `COALESCE(u.ahadi_number,
  (SELECT h.ahadi_number FROM users h WHERE h.id = u.pledge_holder_id),
  u.claimed_ahadi)`;

/** The caller's scope, plus students whose parent is inside it. */
async function payerScope(user) {
  const { clause, params } = await memberScopeClause(user);
  return {
    clause: `(${clause} OR u.pledge_holder_id IN (SELECT u.id FROM users u WHERE ${clause}))`,
    params: [...params, ...params],
  };
}

/**
 * Recalculate is_fulfilled for a set of pledges, counting CONFIRMED payments
 * only — matching addPayment, updatePayment and deletePayment in
 * pledgeController. All four must agree or a pledge drifts.
 */
async function recalcFulfilment(pledgeIds) {
  const ids = [...new Set(pledgeIds.map(Number).filter(Boolean))];
  if (!ids.length) return;

  const ph = ids.map(() => '?').join(', ');
  await db.execute(
    `UPDATE member_pledges mp
        SET mp.is_fulfilled = (
          mp.annual_amount > 0 AND
          COALESCE((SELECT SUM(pp.amount) FROM pledge_payments pp
                     WHERE pp.pledge_id = mp.id AND pp.status = 'confirmed'), 0)
            >= mp.annual_amount
        )
      WHERE mp.id IN (${ph})`,
    ids
  );
}

// ═══════════════════════════════════════════════════════════════════════════
// GET /api/pledges/clearances/lookup?ahadi_number=...
// ═══════════════════════════════════════════════════════════════════════════
//
// ⚠ THE RESPONSE CONTAINS NO PERSONAL DETAILS. BY DESIGN.
// One exception: when students share a number, first names are sent so the
// payment lands on the right person.
//
// The parish was explicit: an elder recording a pledge payment is not
// entitled to the member's name, phone, address or jumuiya. So this returns
// the ahadi number the elder already typed, plus one row per pledge:
// campaign, year, and the balance still owed.
//
// The balance is included because an elder cannot record a sensible payment
// blind — they need to know what is outstanding. It is pledge data, not
// personal data, and it stops short of the full giving history (what was
// pledged, what has been paid, when, by what method).
//
// If you want it stricter, drop balance_due from the SELECT; the UI degrades
// to "enter an amount" with no guidance. If you want it looser, add
// mp.annual_amount and the paid total.
exports.lookupByAhadi = async (req, res, next) => {
  try {
    if (!can(req.user, SCOPE(), 'read')) return denied(res);

    // The pledge number is a plain number stored as text, so '0421', '421'
    // and ' 421 ' are three strings for one pledge. Canonicalise before the
    // query or an elder who types 421 gets "not found" for a member the
    // register holds as 0421. See config/ahadiNumber.js.
    const raw = ahadi.canonical(req.query.ahadi_number);
    if (!raw) {
      return res.status(400).json({
        success: false,
        code:    'AHADI_INVALID',
        message: ahadi.INVALID_MESSAGE,
      });
    }

    const { clause, params } = await payerScope(req.user);

    // ── Step 1: resolve the member, and ONLY the member ────────────────────
    //
    // ⚠ WHY THIS IS NOW TWO QUERIES.
    //
    // It used to be one, joining member_pledges. That join meant a member who
    // exists, whose pledge number is right there on the admin dashboard, but
    // who has NO ACTIVE PLEDGE ROW, produced an empty result — and the elder
    // was told "that number was not found". Two completely different facts
    // reported as one, and the wrong one: the elder goes looking for a typo in
    // a number that is perfectly correct.
    //
    // The dashboard reads `users` alone, which is why the number is plainly
    // visible there and invisible here.
    //
    // Step 1 answers "may this caller clear pledges for this number?" and
    // step 2 answers "are there any to clear?". Only step 1's failure stays
    // deliberately vague — see below.
    const [found] = await db.execute(
      `SELECT u.id, u.full_name, u.is_student
         FROM users u
        WHERE (u.ahadi_number = ? OR u.claimed_ahadi = ?
               OR u.pledge_holder_id IN (SELECT id FROM users WHERE ahadi_number = ?))
          AND u.is_active = 1
          AND u.member_status = 'hai'
          AND (${clause})`,
      [raw, raw, raw, ...params]
    );

    if (!found.length) {
      // Deliberately the same answer for FOUR different situations: no such
      // number, a number in another jumuiya, a deactivated account, and a
      // member who has transferred or died. Telling them apart would confirm
      // that a number belongs to someone, which is exactly the detail the
      // parish asked to withhold from elders.
      //
      // If the parish would rather an elder be told "this member has
      // transferred" so they stop collecting, that is a policy decision and a
      // deliberate relaxation — not a bug to fix here.
      return res.status(404).json({
        success: false,
        code:    'AHADI_NOT_FOUND',
        message: 'Namba hii haipatikani. / That number was not found.',
      });
    }

    // Several people can pay under one number. Only then are first names sent,
    // so the elder can tell who paid.
    const ids = found.map(f => f.id);
    const shared = found.some(f => Number(f.is_student) === 1);
    const payers = new Map(found.map(f => [f.id, {
      first_name: String(f.full_name || '').trim().split(/\s+/)[0],
      is_student: Number(f.is_student) === 1,
    }]));

    // ── Step 2: the pledges there are to clear ─────────────────────────────
    const [rows] = await db.execute(
      `SELECT
         u.id               AS member_id,
         mp.id              AS pledge_id,
         mp.pledge_year,
         mp.status          AS pledge_status,
         mp.is_fulfilled,
         -- BSS-KKKT-2026-010. Every numbered member is subscribed to every
         -- church-wide campaign, so most of what comes back here is a
         -- PLACEHOLDER: a real subscription with no stated amount.
         --
         -- This must reach the screen. balance_due on a placeholder is 0, and
         -- an elder reading "Jengo — baki 0/=" concludes the member owes
         -- nothing, when the truth is that nobody has said what they owe. The
         -- two are opposite facts behind the same zero.
         mp.is_placeholder,
         mp.annual_amount,
         -- A figure from a sheet that Fedha has not authorised. Shown as
         -- waiting, never as the pledge: the elder must not record against a
         -- number that may yet be rejected.
         (mp.staged_amount IS NOT NULL) AS has_staged_amount,
         pc.id              AS campaign_id,
         pc.name            AS campaign_name,
         pt.name_sw         AS pledge_type_name,
         GREATEST(
           mp.annual_amount - COALESCE((
             SELECT SUM(pp.amount) FROM pledge_payments pp
              WHERE pp.pledge_id = mp.id AND pp.status = 'confirmed'
           ), 0),
           0
         )                  AS balance_due,
         COALESCE((
           SELECT SUM(pp2.amount) FROM pledge_payments pp2
            WHERE pp2.pledge_id = mp.id
              AND pp2.status = 'pending_confirmation'
         ), 0)              AS pending_amount
       FROM users u
       JOIN member_pledges   mp ON mp.member_id = u.id
       -- LEFT, not INNER. An inner join here hid the whole member whenever a
       -- pledge had a NULL campaign_id or pointed at a deleted campaign: the
       -- row vanished and the elder was told the number did not exist. A
       -- pledge with no campaign is a data problem to see, not to hide.
       LEFT JOIN pledge_campaigns pc ON pc.id = mp.campaign_id
       LEFT JOIN pledge_types     pt ON pt.id = mp.pledge_type_id
       WHERE u.id IN (${ids.map(() => '?').join(', ')})
         AND mp.status = 'active'
       ORDER BY u.is_student, u.full_name, mp.pledge_year DESC, pc.name IS NULL, pc.name ASC`,
      ids
    );

    if (!rows.length) {
      // The number IS right and the member IS reachable — there is simply
      // nothing outstanding to record against. Saying so is safe: the elder
      // typed the number themselves and is entitled to clear pledges for this
      // jumuiya, so this discloses nothing they did not already supply. And
      // it is the difference between "check your spelling" and "there is no
      // pledge here" — which is the whole point of the message.
      //
      // Still no name, phone, address or jumuiya in the response.
      return res.status(404).json({
        success: false,
        code:    'NO_ACTIVE_PLEDGE',
        ahadi_number: raw,
        message: 'Namba hii haina ahadi hai ya kulipia. ' +
                 '/ This number has no active pledge to record against.',
      });
    }

    res.json({
      success: true,
      data: {
        ahadi_number: raw,
        pledges: rows.map(r => ({
          pledge_id:        r.pledge_id,
          payer:            shared ? payers.get(r.member_id) : null,
          campaign_id:      r.campaign_id,
          campaign_name:    r.campaign_name ?? '(Ahadi bila kampeni)',
          pledge_type_name: r.pledge_type_name,
          pledge_year:      r.pledge_year,
          balance_due:      Number(r.balance_due),
          pending_amount:   Number(r.pending_amount),
          is_fulfilled:     !!r.is_fulfilled,
          // Still no personal detail of any kind here — an amount and a
          // campaign say nothing about who the member is, which is the rule
          // this endpoint exists to keep.
          is_placeholder:   !!r.is_placeholder,
          pledged_amount:   Number(r.annual_amount || 0),
          awaiting_import:  !!r.has_staged_amount,
        })),
      },
    });
  } catch (err) { next(err); }
};

// ═══════════════════════════════════════════════════════════════════════════
// POST /api/pledges/clearances
// Body: { entries: [{ pledge_id, amount, payment_date?, payment_method?,
//                     receipt_number?, notes? }], ... }
// ═══════════════════════════════════════════════════════════════════════════
exports.submitClearances = async (req, res, next) => {
  try {
    if (!can(req.user, SCOPE(), 'write')) return denied(res);

    const { entries } = req.body;
    if (!Array.isArray(entries) || entries.length === 0) {
      return res.status(400).json({ success: false, message: 'entries must be a non-empty array.' });
    }
    if (entries.length > 100) {
      return res.status(400).json({ success: false, message: 'Maximum 100 entries per submission.' });
    }

    // Re-resolve every pledge_id against the caller's scope. The client sent
    // these ids, so they are not trusted: without this an elder could post a
    // pledge_id belonging to another jumuiya and the row would be created.
    const ids = [...new Set(entries.map(e => parseInt(e.pledge_id, 10)).filter(Boolean))];
    if (!ids.length) {
      return res.status(400).json({ success: false, message: 'Each entry needs a pledge_id.' });
    }

    const { clause, params } = await payerScope(req.user);
    const ph = ids.map(() => '?').join(', ');

    const [reachable] = await db.execute(
      `SELECT mp.id, mp.member_id, ${NUMBER_SQL} AS ahadi_number
         FROM member_pledges mp
         JOIN users u ON u.id = mp.member_id
        WHERE mp.id IN (${ph})
          AND mp.status = 'active'
          AND u.is_active = 1
          AND u.member_status = 'hai'
          AND (${clause})`,
      [...ids, ...params]
    );

    const allowed = new Map(reachable.map(r => [r.id, r]));

    const results = [];
    const created = [];

    for (let i = 0; i < entries.length; i++) {
      const row = i + 1;
      const e = entries[i];
      const pledgeId = parseInt(e.pledge_id, 10);
      const amount = Number(e.amount);

      if (!allowed.has(pledgeId)) {
        results.push({ row, status: 'skipped', reason: 'Pledge not found in your scope.' });
        continue;
      }
      if (!Number.isFinite(amount) || amount <= 0) {
        results.push({ row, status: 'skipped', pledge_id: pledgeId, reason: 'amount must be greater than 0.' });
        continue;
      }
      const method = e.payment_method || 'cash';
      if (!VALID_METHODS.includes(method)) {
        results.push({
          row, status: 'skipped', pledge_id: pledgeId,
          reason: `payment_method must be one of: ${VALID_METHODS.join(', ')}`,
        });
        continue;
      }

      const paymentDate = e.payment_date || new Date().toISOString().slice(0, 10);

      try {
        const [ins] = await db.execute(
          `INSERT INTO pledge_payments
             (pledge_id, amount, payment_date, payment_method, receipt_number,
              notes, recorded_by, status, source)
           VALUES (?, ?, ?, ?, ?, ?, ?, 'pending_confirmation', 'elder')`,
          [
            pledgeId, amount, paymentDate, method,
            e.receipt_number || null, e.notes || null, req.user.id,
          ]
        );
        created.push(ins.insertId);
        results.push({
          row, status: 'submitted', pledge_id: pledgeId,
          payment_id: ins.insertId, amount,
          ahadi_number: allowed.get(pledgeId).ahadi_number,
        });
      } catch (rowErr) {
        console.error(`Clearance row ${row} failed:`, rowErr.message);
        results.push({ row, status: 'error', pledge_id: pledgeId, reason: 'Could not save this entry.' });
      }
    }

    const submitted = results.filter(r => r.status === 'submitted');

    // No fulfilment recalculation here, deliberately: nothing has been
    // approved, so nothing counts yet.
    res.status(submitted.length ? 201 : 400).json({
      success: submitted.length > 0,
      message: submitted.length
        ? `Maombi ${submitted.length} yametumwa kwa idhini ya Fedha na Mipango.`
        : 'Hakuna maombi yaliyotumwa.',
      summary: {
        total:     entries.length,
        submitted: submitted.length,
        skipped:   results.filter(r => r.status === 'skipped').length,
        errored:   results.filter(r => r.status === 'error').length,
      },
      results,
    });
  } catch (err) { next(err); }
};

// ═══════════════════════════════════════════════════════════════════════════
// GET /api/pledges/clearances/mine
// What this elder has submitted, and what became of it.
// ═══════════════════════════════════════════════════════════════════════════
exports.myClearances = async (req, res, next) => {
  try {
    if (!can(req.user, SCOPE(), 'read')) return denied(res);

    const limit = Math.min(parseInt(req.query.limit, 10) || 50, 200);
    const status = req.query.status;
    const VALID = ['pending_confirmation', 'confirmed', 'rejected'];
    if (status && !VALID.includes(status)) {
      return res.status(400).json({ success: false, message: `status must be one of: ${VALID.join(', ')}` });
    }

    const conditions = ["pp.source = 'elder'", 'pp.recorded_by = ?'];
    const params = [req.user.id];
    if (status) { conditions.push('pp.status = ?'); params.push(status); }

    // Still no personal details — the elder sees the ahadi number they typed.
    const [rows] = await db.execute(
      `SELECT pp.id, pp.amount, pp.payment_date, pp.payment_method,
              pp.receipt_number, pp.status, pp.created_at,
              pp.confirmed_at, pp.rejection_reason,
              ${NUMBER_SQL} AS ahadi_number,
              pc.name AS campaign_name, mp.pledge_year
         FROM pledge_payments pp
         JOIN member_pledges   mp ON mp.id = pp.pledge_id
         JOIN users            u  ON u.id  = mp.member_id
         LEFT JOIN pledge_campaigns pc ON pc.id = mp.campaign_id
        WHERE ${conditions.join(' AND ')}
        ORDER BY pp.created_at DESC
        LIMIT ${limit}`,
      params
    );

    res.json({ success: true, data: rows });
  } catch (err) { next(err); }
};

// ═══════════════════════════════════════════════════════════════════════════
// GET /api/pledges/clearances/pending     [approvers only]
// The authorisation queue. Approvers DO see who the money is for — they
// cannot sensibly authorise otherwise, and admin:fedha already holds member
// read at the basic tier.
// ═══════════════════════════════════════════════════════════════════════════
exports.pendingClearances = async (req, res, next) => {
  try {
    if (!can(req.user, SCOPE(), 'delete')) return denied(res);

    const limit = Math.min(parseInt(req.query.limit, 10) || 100, 500);
    const conditions = ["pp.source = 'elder'", "pp.status = 'pending_confirmation'"];
    const params = [];

    if (req.query.campaign_id) {
      conditions.push('mp.campaign_id = ?');
      params.push(parseInt(req.query.campaign_id, 10));
    }
    if (req.query.recorded_by) {
      conditions.push('pp.recorded_by = ?');
      params.push(parseInt(req.query.recorded_by, 10));
    }

    const [rows] = await db.execute(
      `SELECT pp.id, pp.amount, pp.payment_date, pp.payment_method,
              pp.receipt_number, pp.notes, pp.created_at,
              pp.pledge_id,
              ${NUMBER_SQL} AS ahadi_number, u.full_name AS member_name, u.jumuiya,
              rec.full_name AS recorded_by_name, pp.recorded_by,
              pc.id   AS campaign_id,
              pc.name AS campaign_name,
              mp.pledge_year, mp.annual_amount,
              COALESCE((SELECT SUM(c.amount) FROM pledge_payments c
                         WHERE c.pledge_id = mp.id AND c.status = 'confirmed'), 0)
                AS confirmed_to_date
         FROM pledge_payments pp
         JOIN member_pledges   mp  ON mp.id  = pp.pledge_id
         JOIN users            u   ON u.id   = mp.member_id
         LEFT JOIN users       rec ON rec.id = pp.recorded_by
         LEFT JOIN pledge_campaigns pc ON pc.id = mp.campaign_id
        WHERE ${conditions.join(' AND ')}
        ORDER BY pp.created_at ASC
        LIMIT ${limit}`,
      params
    );

    const total = rows.reduce((sum, r) => sum + Number(r.amount || 0), 0);

    res.json({
      success: true,
      summary: { count: rows.length, total_amount: total },
      data: rows,
    });
  } catch (err) { next(err); }
};

// ═══════════════════════════════════════════════════════════════════════════
// PATCH /api/pledges/clearances/approve   Body: { payment_ids: [...] }
// PATCH /api/pledges/clearances/reject    Body: { payment_ids: [...], reason }
// Bulk or single — the UI passes one id or fifty.
// ═══════════════════════════════════════════════════════════════════════════
async function decide(req, res, next, decision) {
  try {
    if (!can(req.user, SCOPE(), 'delete')) return denied(res);

    const { payment_ids: raw, reason } = req.body;
    if (!Array.isArray(raw) || raw.length === 0) {
      return res.status(400).json({ success: false, message: 'payment_ids must be a non-empty array.' });
    }
    if (raw.length > 500) {
      return res.status(400).json({ success: false, message: 'Maximum 500 ids per request.' });
    }

    const ids = [...new Set(raw.map(n => parseInt(n, 10)).filter(Boolean))];
    if (!ids.length) {
      return res.status(400).json({ success: false, message: 'No valid payment_ids supplied.' });
    }

    const ph = ids.map(() => '?').join(', ');

    // Only elder-submitted rows that are still pending. A row already decided
    // is reported as skipped rather than silently re-decided, so two approvers
    // working the same queue cannot double-apply anything.
    const [eligible] = await db.execute(
      `SELECT id, pledge_id FROM pledge_payments
        WHERE id IN (${ph}) AND source = 'elder' AND status = 'pending_confirmation'`,
      ids
    );

    const eligibleIds = eligible.map(r => r.id);
    const skipped = ids.filter(id => !eligibleIds.includes(id));

    if (!eligibleIds.length) {
      return res.status(409).json({
        success: false,
        code: 'NOTHING_PENDING',
        message: 'None of those entries are still awaiting a decision.',
        skipped,
      });
    }

    const now = new Date().toISOString().slice(0, 19).replace('T', ' ');
    const eph = eligibleIds.map(() => '?').join(', ');

    if (decision === 'confirmed') {
      await db.execute(
        `UPDATE pledge_payments
            SET status = 'confirmed', confirmed_by = ?, confirmed_at = ?,
                rejection_reason = NULL
          WHERE id IN (${eph})`,
        [req.user.id, now, ...eligibleIds]
      );
      // Only now does the money count.
      await recalcFulfilment(eligible.map(r => r.pledge_id));
    } else {
      await db.execute(
        `UPDATE pledge_payments
            SET status = 'rejected', confirmed_by = ?, confirmed_at = ?,
                rejection_reason = ?
          WHERE id IN (${eph})`,
        [req.user.id, now, reason ? String(reason).slice(0, 255) : null, ...eligibleIds]
      );
      // A rejected row might previously have been counted if it was ever
      // confirmed, so recalculate either way.
      await recalcFulfilment(eligible.map(r => r.pledge_id));
    }

    res.json({
      success: true,
      message: decision === 'confirmed'
        ? `Maombi ${eligibleIds.length} yameidhinishwa.`
        : `Maombi ${eligibleIds.length} yamekataliwa.`,
      summary: { decided: eligibleIds.length, skipped: skipped.length },
      decided: eligibleIds,
      skipped,
    });
  } catch (err) { next(err); }
}

exports.approveClearances = (req, res, next) => decide(req, res, next, 'confirmed');
exports.rejectClearances  = (req, res, next) => decide(req, res, next, 'rejected');