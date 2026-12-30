/**
 * controllers/phoneLoginController.js
 * ─────────────────────────────────────
 * Passwordless phone-number OTP login via NextSMS.
 *
 * Because NextSMS is a plain SMS gateway (not a verify service),
 * we manage OTP generation, hashing, expiry and attempt-counting
 * ourselves using the phone_login_otps table.
 *
 * Flow:
 *   POST /api/auth/phone-login/request
 *     1. Normalise phone to 255XXXXXXXXX (NextSMS format)
 *     2. REQUIRE the caller to resolve to somebody in users, is_active = 1
 *        — queries all stored formats of the phone simultaneously
 *        — body may also carry `ahadi_number`, which is what lets the two
 *          failures be told apart. Nothing is sent in any of them:
 *            ALREADY_VERIFIED      409  verified before; sign in with the
 *                                        password, unless purpose='reset'
 *            PHONE_MISMATCH        409  ahadi on file, phone does not match
 *            NOT_IN_REGISTER       404  ahadi not on file at all
 *            PHONE_NOT_IN_REGISTER 404  no ahadi given; both still possible
 *          (BSS-KKKT-2026-067; see the block in requestPhoneOTP)
 *     3. Rate-limit: max 3 OTP requests per phone per 10 minutes
 *     4. Invalidate any previous unused OTPs
 *     5. Generate 6-digit OTP, bcrypt-hash and store it
 *     6. Generate a plain-text password, bcrypt-hash and save to users.password
 *     7. Send a single SMS containing both the OTP and the new password
 *
 *   POST /api/auth/phone-login/verify
 *     1. Fetch latest unused, unexpired OTP for the phone
 *     2. Check attempt count (max 5)
 *     3. bcrypt.compare the submitted code
 *     4. Mark OTP used, issue verifiedToken (registration) or JWT (login)
 *     5. If user exists and is active → login path (JWT)
 *        If no user found → registration path (verifiedToken only)
 *        ⚠ That second case is no longer reachable through /request: an
 *          unknown number never gets an OTP, so no OTP row exists to verify.
 *          The branch is left in place because it is also reached by rows
 *          created before BSS-KKKT-2026-067, and removing it would strand
 *          anyone mid-flow at deploy time.
 *
 * ── BSS-KKKT-2026-017: what "verified" means here ──────────────────────────
 * A successful verify stamps phone_login_otps.verified_at, .user_id and
 * .purpose. That is the phone-verification register, read by Fedha na
 * Mipango, the Katibu Msaidizi and the Mchungaji at /dashboard/uthibitisho.
 *
 * ⚠ It does NOT touch users.is_verified, and must never be changed to.
 * That column means "an admin has approved this registration" — authController
 * sets it on approval and the pending queue is WHERE is_active = 0 AND
 * is_verified = 0. Setting it from an OTP would let anyone who can receive one
 * SMS approve their own membership and vanish from the Katibu's queue.
 *
 * Security:
 *   • OTP stored as bcrypt hash — never plain text
 *   • 20-minute OTP expiry
 *   • Max 5 wrong attempts before OTP invalidated
 *   • Max 3 OTP requests per phone per 10 minutes (counted in SQL, below)
 *   ⚠ This list used to claim "IP-level rate limiting at the route layer
 *     (express-rate-limit)". There is no express-rate-limit in this repo —
 *     grep it. The per-phone count below is the only throttle there has ever
 *     been. Corrected rather than left, because a security note that promises
 *     a control nobody implemented is worse than no note.
 *   • Password stored as bcrypt hash — plain text only appears in SMS
 *   • verifiedToken is a 32-byte random hex, expires in 15 minutes
 *
 * Supported input formats (all resolve to 255XXXXXXXXX internally):
 *   +255 617 833 806   → 255617833806
 *   +255617833806      → 255617833806
 *   255 617 833 806    → 255617833806
 *   255617833806       → 255617833806
 *   0617833806         → 255617833806
 *   0617 833 806       → 255617833806
 *   617833806          → 255617833806
 *
 * DB requirement — phone_login_otps must have:
 *   verified_token   VARCHAR(64)  NULL
 *   token_expires_at DATETIME     NULL
 *   UNIQUE INDEX on verified_token
 */

const bcrypt = require('bcryptjs');
const jwt    = require('jsonwebtoken');
const crypto = require('crypto');
const db     = require('../config/db');
const { sendSMS } = require('../services/smsService');
// BSS-KKKT-2026-027 — the same additional roles authController loads. This
// file mints its own token, so it has to load them too or a member who signs
// in by phone silently loses every role but their primary.
const { listExtraRoles } = require('../services/userRoles');
// The register's own spelling of a pledge number. Not re-implemented here:
// clearanceController, userController and pledgeImportController all compare
// against config/ahadiNumber.canonical(), and a second copy of those rules is
// how '0421' stops matching '421'.
const ahadi = require('../config/ahadiNumber');

// ── Constants ─────────────────────────────────────────────────────────────────
const OTP_LENGTH            = 6;
const OTP_TTL_MINUTES       = 20;
const VERIFIED_TOKEN_MINUTES = 15;   // how long the registration token is valid
const MAX_ATTEMPTS          = 5;
const MAX_REQUESTS          = 3;     // per phone per REQUEST_WINDOW minutes
const REQUEST_WINDOW        = 10;    // minutes
const LOGIN_URL             = 'www.kkktdmpyombo.org/auth/login';

// ── Helpers ───────────────────────────────────────────────────────────────────

function generateOTP() {
  // Cryptographically random 6-digit number, zero-padded
  return String(crypto.randomInt(0, 1_000_000)).padStart(OTP_LENGTH, '0');
}

/**
 * generatePassword
 * ────────────────
 * Produces a memorable but reasonably secure 10-character password.
 * Character set deliberately avoids visually ambiguous characters
 * (0/O, 1/l/I) so the SMS recipient can type it accurately.
 */
function generatePassword() {
  const lower   = 'abcdefghjkmnpqrstuvwxyz';
  const upper   = 'ABCDEFGHJKMNPQRSTUVWXYZ';
  const digits  = '23456789';
  const symbols = '!@#';

  const all  = lower + upper + digits + symbols;
  const pick = (set) => set[crypto.randomInt(0, set.length)];

  const chars = [
    pick(lower),
    pick(upper),
    pick(digits),
    pick(symbols),
    ...Array.from({ length: 6 }, () => pick(all)),
  ];

  for (let i = chars.length - 1; i > 0; i--) {
    const j = crypto.randomInt(0, i + 1);
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }

  return chars.join('');
}

/**
 * ── BSS-KKKT-2026-003 ──────────────────────────────────────────────────────
 * `department` must be in the payload. Role 'admin' is scoped to one of
 * milki / tehama / fedha / katibu, and permissionKey() returns null without
 * it — denying everything. An admin who signs in by phone would otherwise
 * get a token that unlocks nothing, with no clue why.
 *
 * The SELECT in verifyPhoneOTP that feeds this was widened to include the
 * column; a missing field here silently becomes undefined, not an error.
 *
 * Kept in step with generateToken() in authController.js. If you change one,
 * change both — or better, move both to a shared module.
 */
function generateToken(user) {
  return jwt.sign(
    {
      id:         user.id,
      role:       user.role,
      name:       user.full_name,
      department: user.department ?? null,
      // BSS-KKKT-2026-027. Additional roles, [{ role, department }, ...].
      // Must match authController.generateToken exactly: a member who signs
      // in by phone would otherwise get a token carrying only their primary
      // role, and silently lose every other one until they signed in again
      // by password. The header of this file already warns that these two
      // minters have to be patched together.
      roles:      Array.isArray(user.roles) ? user.roles : [],
      groupId:    user.group_id,
    },
    process.env.JWT_SECRET,
    { expiresIn: process.env.JWT_EXPIRES_IN || '7d' }
  );
}

/**
 * normalisePhone
 * ──────────────
 * Strips all whitespace, dashes, parentheses, then converts any
 * Tanzanian phone format to the canonical 255XXXXXXXXX form used
 * by NextSMS and stored in the database.
 */
function normalisePhone(raw) {
  if (!raw) return null;

  let p = String(raw).replace(/[\s\-().]/g, '');

  if (p.startsWith('+255')) return p.slice(1);         // +255... → 255...
  if (p.startsWith('255'))  return p;                  // already canonical
  if (p.startsWith('0'))    return '255' + p.slice(1); // 07... → 2557...
  if (p.length === 9)       return '255' + p;          // bare 9-digit
  return '255' + p;                                    // last-resort prefix
}

/**
 * phoneVariants
 * ─────────────
 * Returns every format the same number might be stored as in the DB.
 * Handles legacy data where numbers were saved in different formats.
 */
function phoneVariants(canonical) {
  const local    = canonical.slice(3);  // 9-digit: 617833806
  const withZero = '0' + local;         // 0617833806
  const withPlus = '+' + canonical;     // +255617833806

  return [canonical, withPlus, withZero, local];
}


// ═══════════════════════════════════════════════════════════════════════════
// POST /api/auth/phone-login/request
// ═══════════════════════════════════════════════════════════════════════════
exports.requestPhoneOTP = async (req, res, next) => {
  try {
    const rawPhone = req.body.phone;

    if (!rawPhone) {
      console.warn('[PhoneOTP] Request missing phone number');
      return res.status(400).json({
        success: false,
        message: 'Phone number is required. / Nambari ya simu inahitajika.',
      });
    }

    const phone    = normalisePhone(rawPhone);
    const variants = phoneVariants(phone);

    // ── 1. Look up user — match against all stored formats ───────────────────
    // A missing user IS an error now — see the block below the lookup. The
    // number has to be in the register before anything is sent to it.
    const placeholders = variants.map(() => '?').join(', ');

    const [rows] = await db.execute(
      `SELECT id, full_name, phone, is_active
       FROM   users
       WHERE  phone IN (${placeholders})
       LIMIT  1`,
      variants
    );

    const existingUser = rows[0] ?? null;

    /**
     * ── The caller must resolve to somebody in the register ────────────────
     * Ref: BSS-KKKT-2026-067
     *
     * ⚠ WHAT THIS REPLACES. The comment above the lookup used to read:
     *
     *     "A missing user is NOT an error here — the phone may belong to a new
     *      registrant. We still send the OTP; the verify step decides the path."
     *
     *   So an unknown number was sent a code and the person then waited on
     *   something that could never let them in. Both faults the parish hit on
     *   the first Sunday of OTP sign-ups looked identical from the outside:
     *   the office had a different number recorded for them, or they were not
     *   in the register at all. Either way: type a number, get a code, nothing
     *   happens.
     *
     * ⚠ THE AHADI NUMBER IS WHAT TELLS THOSE TWO APART.
     *
     *   From a phone number alone they cannot be separated — an absent number
     *   is absent whether the caller is a stranger or a member whose number was
     *   mistyped. users.ahadi_number is the parish's own identifier for a
     *   person and is UNIQUE, so asking for it alongside the phone turns one
     *   unanswerable question into two answerable ones:
     *
     *     ahadi found, phone matches    → send the code, as before
     *     ahadi found, phone different  → PHONE_MISMATCH. The two do not go
     *                                     together — see the note there for
     *                                     why it says no more than that.
     *     ahadi not found               → NOT_IN_REGISTER. Not in the system;
     *                                     the office has to add them.
     *     no ahadi given                → PHONE_NOT_IN_REGISTER, which names
     *                                     both possibilities, because without
     *                                     the ahadi number that is all that is
     *                                     honestly known.
     *

     * ⚠ Answering plainly rather than staying vague is the parish's own
     *   decision, taken knowing it tells an unauthenticated caller whether a
     *   number is on file. Chosen, not overlooked.
     *
     *   Consequence, also accepted: signing yourself up with a number the
     *   parish has never seen is no longer possible. New people are added by
     *   the office. The email path (POST /auth/verify-email-otp) still mints a
     *   verifiedToken that register() accepts.
     */
    if (!existingUser) {
      const canonicalAhadi = ahadi.canonical(req.body.ahadi_number);

      if (canonicalAhadi) {
        const [ahadiRows] = await db.execute(
          `SELECT id FROM users WHERE ahadi_number = ? LIMIT 1`,
          [canonicalAhadi]
        );

        if (ahadiRows.length > 0) {
          /**
           * ⚠ DO NOT SAY "we have a different number recorded for YOU".
           *
           *   That asserts the found record is the caller's, which this
           *   endpoint does not know and which is sometimes false: the parish
           *   has already seen members quote an ahadi number that turned out
           *   to belong to a different parishioner — misread off a card, or
           *   written down wrongly by whoever passed it on. Telling that
           *   person "we have another number for you" is a statement about
           *   somebody else's record, delivered as a fact about their own.
           *
           *   So the answer says only that the two do not go together, which
           *   is true in both cases — their phone is stale on file, or the
           *   ahadi number is not theirs — and lets Tehama establish which.
           *
           * ⚠ AND IT CARRIES NOTHING ABOUT THE RECORD THAT MATCHED. No name,
           *   no masked number, no "ends in 806", no count. Anyone can read an
           *   ahadi number off a pledge card left on a bench; none of them may
           *   learn anything about whose it is from this reply.
           */
          console.log(
            `[PhoneOTP] Refused — ahadi ${canonicalAhadi} does not match the ` +
            `phone given (${phone})`
          );
          return res.status(409).json({
            success: false,
            code:    'PHONE_MISMATCH',
            message:
              'Namba ya ahadi na nambari ya simu hazilingani kwenye kumbukumbu ' +
              'zetu. Tafadhali piga simu kwa Tehama ili kuhakiki taarifa zako. ' +
              '/ The pledge number and phone number do not match our records. ' +
              'Please call Tehama to have your details checked.',
          });
        }

        console.log(`[PhoneOTP] Refused — ahadi ${canonicalAhadi} not in register`);
        return res.status(404).json({
          success: false,
          code:    'NOT_IN_REGISTER',
          message:
            'Hujasajiliwa kwenye daftari la usharika. Tafadhali fika ofisi ya ' +
            'usharika ili uandikishwe kwanza. / You are not in the parish ' +
            'register. Please visit the parish office to be registered first.',
        });
      }

      console.log(`[PhoneOTP] Refused — phone not in register: ${phone}`);
      return res.status(404).json({
        success: false,
        code:    'PHONE_NOT_IN_REGISTER',
        message:
          'Nambari hii ya simu haipo kwenye daftari la usharika. Huenda bado ' +
          'hujasajiliwa, au nambari iliyoandikwa kwa jina lako ni tofauti na ' +
          'hii. Weka namba yako ya ahadi ili tukueleze kwa usahihi, au fika ' +
          'ofisi ya usharika. / This phone number is not in the parish ' +
          'register. Either you are not registered yet, or the number recorded ' +
          'for you is different from this one. Enter your pledge number so we ' +
          'can tell you which, or visit the parish office.',
      });
    }

    // If a user exists but their account is inactive (pending approval),
    // block the OTP request so they can't bypass the approval gate.
    if (existingUser && !existingUser.is_active) {
      console.log(`[PhoneOTP] Request for inactive account: ${phone}`);
      return res.status(403).json({
        success: false,
        code:    'ACCOUNT_PENDING',
        message:
          'Akaunti yako bado haikuidhinishwa. Tafadhali subiri idhini ya kiongozi. ' +
          '/ Your account is pending approval. Please wait for a leader to approve it.',
      });
    }

    // Use the canonical form of the stored phone (or the input if new user)
    const canonicalPhone = existingUser
      ? normalisePhone(existingUser.phone)
      : phone;

    /* ── 1c. ONE VERIFICATION PER MEMBER (BSS-KKKT-2026-068) ──────────────────
     *
     * Phone verification is a FIRST-TIME step, not a way to sign in. A member
     * who has already verified signs in with their phone number and the
     * password they were sent. Two reasons, and the second is the worse one:
     *
     *   1. EVERY REQUEST COSTS AN SMS. NextSMS bills per message and per
     *      segment, and this message is long — a greeting, the code, the
     *      password and the URL, comfortably more than one segment. A parish
     *      of several hundred signing in by SMS every time is a bill for
     *      nothing, since the password already works.
     *
     *   2. EVERY REQUEST RESETS THE PASSWORD. Further down, this handler
     *      generates a new password and writes it over the member's existing
     *      one before composing the SMS. So a member who asked for a code —
     *      to sign in the ordinary way, perhaps having mislaid the first SMS —
     *      silently invalidated the password they had saved. Anyone who did
     *      this twice had two dead passwords and a third in a message they had
     *      not read yet. That is the behaviour /dashboard/uthibitisho warns
     *      about in its own comment, and this gate is what finally stops it:
     *      past here, the password is only ever rewritten on a deliberate
     *      reset.
     *
     * "Already verified" is asked of phone_login_otps.verified_at — the
     * verification register itself — and NOT of users.is_verified, which means
     * "an admin approved this registration" and must never be conflated with
     * this. The warning at the head of this file says so, and it still holds.
     *
     * ⚠ A FORGOTTEN PASSWORD MUST STILL GET THROUGH. That is the one case
     *   where a second code is right, so the gate is skipped when the caller
     *   asks for a reset explicitly. It has to be explicit: if the frontend
     *   could reach the reset path by accident, both problems above come
     *   straight back, and silently.
     */
    const wantsReset = req.body.purpose === 'reset' || req.body.reset === true;

    if (existingUser && !wantsReset) {
      const [verifiedRows] = await db.execute(
        `SELECT 1
           FROM phone_login_otps
          WHERE phone IN (${placeholders})
            AND verified_at IS NOT NULL
          LIMIT 1`,
        variants
      );

      if (verifiedRows.length) {
        console.log(`[PhoneOTP] Already verified, no SMS sent: ${canonicalPhone}`);
        return res.status(409).json({
          success: false,
          code:    'ALREADY_VERIFIED',
          message:
            'Akaunti yako tayari imethibitishwa. Ingia kwa nambari yako ya simu ' +
            'na nenosiri ulilotumiwa kwa SMS. / Your account is already verified. ' +
            'Sign in with your phone number and the password you were sent by SMS.',
        });
      }
    }

    // ── 2. Rate-limit: max 3 OTP requests per phone per 10 minutes ──────────
    const [[{ recentCount }]] = await db.execute(
      `SELECT COUNT(*) AS recentCount
       FROM   phone_login_otps
       WHERE  phone      = ?
         AND  created_at > DATE_SUB(NOW(), INTERVAL ? MINUTE)`,
      [canonicalPhone, REQUEST_WINDOW]
    );

    if (recentCount >= MAX_REQUESTS) {
      console.log(`[PhoneOTP] Rate limit exceeded for phone: ${canonicalPhone}`);
      return res.status(429).json({
        success: false,
        code:    'RATE_LIMITED',
        message:
          `Ombi nyingi sana. Tafadhali subiri dakika ${REQUEST_WINDOW} kisha jaribu tena. ` +
          `/ Too many requests. Please wait ${REQUEST_WINDOW} minutes and try again.`,
      });
    }

    // ── 3. Invalidate all previous unused OTPs for this phone ───────────────
    await db.execute(
      `UPDATE phone_login_otps SET used = 1 WHERE phone = ? AND used = 0`,
      [canonicalPhone]
    );

    // ── 4. Generate, hash and store OTP ─────────────────────────────────────
    const otp       = generateOTP();
    const otpHash   = await bcrypt.hash(otp, 10);
    const expiresAt = new Date(Date.now() + OTP_TTL_MINUTES * 60 * 1000);

    await db.execute(
      `INSERT INTO phone_login_otps (phone, otp_hash, expires_at)
       VALUES (?, ?, ?)`,
      [canonicalPhone, otpHash, expiresAt]
    );

    // ── 5. Build SMS ──────────────────────────────────────────────────────────
    //
    // ⚠ Was `if (existingUser) { … } else { … }`, the else branch composing an
    //   OTP-only message for a new registrant. Past the register gate above
    //   existingUser cannot be null, so that branch became unreachable — and an
    //   unreachable branch that still reads like policy is how a later reader
    //   concludes unknown numbers are served. Removed rather than left.
    //
    // ⚠ This rewrites the member's password, and that is now CORRECT rather
    //   than a bug, because of the gate at 1c: a member who has verified
    //   before cannot reach this line at all unless they explicitly asked for
    //   a reset. So the only requests that get here are a first verification —
    //   where there is no saved password to lose — and a deliberate "I forgot
    //   my password", where replacing it is the entire point.
    //
    //   Before that gate existed this ran on EVERY request, which is what
    //   /dashboard/uthibitisho warns about: a member asking for a second code
    //   destroyed the password they already had.
    const plainPassword  = generatePassword();
    const hashedPassword = await bcrypt.hash(plainPassword, 12);

    await db.execute(
      `UPDATE users SET password = ? WHERE id = ?`,
      [hashedPassword, existingUser.id]
    );

    const firstName = existingUser.full_name.split(' ')[0];
    const message =
      `Habari ${firstName},\n` +
      `Nambari yako ya uthibitisho (OTP): ${otp}\n` +
      `Inaisha baada ya dakika ${OTP_TTL_MINUTES}.\n\n` +
      `Unaweza pia kuingia kwa nambari yako ya simu na nenosiri hili:\n` +
      `Simu: ${canonicalPhone}\n` +
      `Nenosiri: ${plainPassword}\n` +
      `Tovuti: ${LOGIN_URL}\n\n` +
      `Usimwambie mtu yeyote nenosiri hili.`;

    // ── 6. Send via NextSMS ──────────────────────────────────────────────────
    await sendSMS(canonicalPhone, message);

    console.log(`[PhoneOTP] OTP sent → phone=${canonicalPhone} userId=${existingUser.id}`);

    return res.json({
      success: true,
      message:
        'OTP imetumwa kwa nambari yako ya simu. Itaisha baada ya dakika 5. ' +
        '/ OTP sent to your phone number. It expires in 5 minutes.',
    });

  } catch (err) {
    if (err.message?.startsWith('NextSMS')) {
      console.log(`[PhoneOTP] SMS delivery failed: ${err.message}`);
      return res.status(502).json({
        success: false,
        code:    'SMS_FAILED',
        message:
          'Imeshindwa kutuma OTP kwa sasa. Tafadhali jaribu tena. ' +
          '/ Failed to send OTP at this time. Please try again.',
      });
    }
    next(err);
  }
};


// ═══════════════════════════════════════════════════════════════════════════
// POST /api/auth/phone-login/verify
//
// Two outcomes depending on whether a user account exists for the phone:
//
//   isRegistration: true  — no account found; return verifiedToken so the
//                           frontend can proceed to /api/auth/register
//
//   isRegistration: false — existing active account; return JWT (normal login)
// ═══════════════════════════════════════════════════════════════════════════
exports.verifyPhoneOTP = async (req, res, next) => {
  try {
    const { phone: rawPhone, otp } = req.body;

    if (!rawPhone || !otp) {
      console.log(`[PhoneOTP] Verification request missing phone number or OTP`);
      return res.status(400).json({
        success: false,
        message:
          'Nambari ya simu na OTP zinahitajika. ' +
          '/ Phone number and OTP are required.',
      });
    }

    const phone    = normalisePhone(rawPhone);
    const variants = phoneVariants(phone);

    const FAIL = {
      success: false,
      code:    'OTP_INVALID',
      message:
        'OTP si sahihi au imeisha muda wake. Tafadhali omba OTP mpya. ' +
        '/ OTP is invalid or has expired. Please request a new OTP.',
    };

    // ── 1. Fetch latest unused, unexpired OTP ────────────────────────────────
    const placeholders = variants.map(() => '?').join(', ');

    const [otpRows] = await db.execute(
      `SELECT id, otp_hash, expires_at, attempts, phone
       FROM   phone_login_otps
       WHERE  phone      IN (${placeholders})
         AND  used       = 0
         AND  expires_at > NOW()
       ORDER  BY created_at DESC
       LIMIT  1`,
      variants
    );

    if (otpRows.length === 0) {
      console.log(`[PhoneOTP] No valid OTP found for phone: ${phone}`);
      return res.status(400).json(FAIL);
    }

    const record = otpRows[0];

    // ── 2. Check attempt count ───────────────────────────────────────────────
    if (record.attempts >= MAX_ATTEMPTS) {
      await db.execute(
        `UPDATE phone_login_otps SET used = 1 WHERE id = ?`,
        [record.id]
      );
      return res.status(400).json({
        success: false,
        code:    'TOO_MANY_ATTEMPTS',
        message:
          'Umejaribu mara nyingi sana. Tafadhali omba OTP mpya. ' +
          '/ Too many failed attempts. Please request a new OTP.',
      });
    }

    // ── 3. Verify OTP ────────────────────────────────────────────────────────
    const isValid = await bcrypt.compare(String(otp), record.otp_hash);

    if (!isValid) {
      await db.execute(
        `UPDATE phone_login_otps SET attempts = attempts + 1 WHERE id = ?`,
        [record.id]
      );

      const remaining = MAX_ATTEMPTS - (record.attempts + 1);

      if (remaining <= 0) {
        await db.execute(
          `UPDATE phone_login_otps SET used = 1 WHERE id = ?`,
          [record.id]
        );
        return res.status(400).json({
          success: false,
          code:    'TOO_MANY_ATTEMPTS',
          message:
            'Umejaribu mara nyingi sana. Tafadhali omba OTP mpya. ' +
            '/ Too many failed attempts. Please request a new OTP.',
        });
      }

      return res.status(400).json({
        success: false,
        code:    'OTP_WRONG',
        message:
          `OTP si sahihi. Majaribio ${remaining} yaliyobaki. ` +
          `/ Incorrect OTP. ${remaining} attempt${remaining === 1 ? '' : 's'} remaining.`,
        attemptsRemaining: remaining,
      });
    }

    // ── 4. Mark OTP used ─────────────────────────────────────────────────────
    await db.execute(
      `UPDATE phone_login_otps SET used = 1 WHERE id = ?`,
      [record.id]
    );

    // ── 4b. Generate and store a short-lived verified token ──────────────────
    // This token is carried by the frontend into POST /api/auth/register.
    // It proves the phone was verified without needing the full OTP flow again.
    const verifiedToken  = crypto.randomBytes(32).toString('hex');
    const tokenExpiresAt = new Date(Date.now() + VERIFIED_TOKEN_MINUTES * 60 * 1000);

    // verified_at is stamped in the SAME statement as the token, because the
    // token is the thing that proves the code was accepted — writing one
    // without the other is how the register ends up disagreeing with itself.
    // Ref: BSS-KKKT-2026-017.
    //
    // ⚠ expires_at is overwritten here with the TOKEN's 15-minute expiry,
    // not the OTP's. That is pre-existing behaviour, kept as-is: used = 1 is
    // already set above so the code cannot be replayed. But it does mean
    // expires_at means two different things depending on the row, and the
    // token_expires_at column this file's header asks for is never written.
    // Do not read expires_at as the OTP window on a verified row.
    await db.execute(
      `UPDATE phone_login_otps
          SET verified_token = ?,
              expires_at     = ?,
              verified_at    = NOW()
        WHERE id = ?`,
      [verifiedToken, tokenExpiresAt, record.id]
    );
    

    // ── 5. Check whether a user account exists for this phone ────────────────
    const [userRows] = await db.execute(
      `SELECT id, full_name, email, role, department, group_id, phone,
              namba_ya_usharika, ahadi_number, profile_photo_url,
              is_active, is_verified, created_at
       FROM   users
       WHERE  phone IN (${placeholders})
       LIMIT  1`,
      variants
    );

    // ── 4c. Attribute the verification ───────────────────────────────────────
    // Ref: BSS-KKKT-2026-017. Feeds the phone-verification register read by
    // Fedha na Mipango, the Katibu Msaidizi and the Mchungaji.
    //
    // WHY THIS CANNOT THROW
    // The three columns arrive with migration 13. If the code is deployed
    // before the migration runs, this UPDATE fails with 1054 Unknown column —
    // and an unguarded failure here would take down LOGIN ITSELF for every
    // member, to keep a report tidy. The register may lag; sign-in may not.
    // (pledgeEnrolment.js swallows its errors for the same reason, and a
    // deploy gap on that one is exactly how member 440 ended up unenrolled.)
    //
    // user_id is set HERE rather than when the code is issued, so that an
    // unverified request stays unattributed. The register counts
    // verifications, not attempts.
    try {
      await db.execute(
        `UPDATE phone_login_otps
            SET user_id = ?,
                purpose = ?
          WHERE id = ?`,
        [
          userRows.length ? userRows[0].id : null,
          userRows.length ? 'login' : 'registration',
          record.id,
        ]
      );
    } catch (recordErr) {
      console.warn(
        `[PhoneOTP] verification not recorded (otp id=${record.id}): ${recordErr.message}` +
        (recordErr.errno === 1054 ? ' — run backend/migrate-verification-13.js' : '')
      );
    }

    // ── Registration path — phone verified but no account yet ────────────────
    if (userRows.length === 0) {
      console.log(`[PhoneOTP] ✅ Phone verified (new registrant) — phone=${phone}`);
      return res.json({
        success:        true,
        isRegistration: true,
        verifiedToken,          // carry this into POST /api/auth/register
        phone,                  // canonical form — frontend pre-fills the field
      });
    }

    const user = userRows[0];

    // Inactive (pending) accounts — block login
    if (!user.is_active) {
      console.log(`[PhoneOTP] Account inactive: ${phone}`);
      return res.status(403).json({
        success: false,
        code:    'ACCOUNT_INACTIVE',
        message:
          'Akaunti yako bado haikuidhinishwa. Tafadhali subiri idhini ya kiongozi. ' +
          '/ Your account has not been approved yet. Please wait for a leader to approve it.',
      });
    }

    // ── Login path — existing active user ────────────────────────────────────
    await db.execute(
      `UPDATE users SET last_login = NOW() WHERE id = ?`,
      [user.id]
    );

    user.roles = await listExtraRoles(user.id);
    const token = generateToken(user);

    console.log(`[PhoneOTP] ✅ Login success — userId=${user.id} phone=${normalisePhone(user.phone)}`);

    return res.json({
      success:        true,
      isRegistration: false,
      token,
      user,
      // verifiedToken is also returned here in case the client ever needs it,
      // but for a login it should be ignored.
      verifiedToken,
    });

  } catch (err) { next(err); }
};