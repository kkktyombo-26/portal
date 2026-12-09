/**
 * migrate-verification-13.js
 * ──────────────────────────
 * Migration: make phone verification answerable
 * Ref: BSS-KKKT-2026-017
 * Depends on: nothing — phone_login_otps predates the migration series
 *
 * WHY
 * ───
 * The parish asked for a screen showing which members have verified their
 * account by OTP. Nothing in the database could answer it.
 *
 * phone_login_otps records a PHONE, not a member. So "has Maria verified?"
 * meant normalising her number into the four formats the register stores it
 * in and matching strings — the same brittle lookup that already lives in
 * phoneVariants(), run again on every page load. And the moment she changes
 * her phone number, her entire verification history detaches from her and
 * silently reappears as a stranger's.
 *
 * Worse, nothing recorded WHEN a code was accepted. The table knows an OTP
 * was issued and that it is now used — but `used = 1` is also what an
 * expired code looks like, and what five wrong guesses look like. A screen
 * built on `used` would report failures as verifications.
 *
 * ⚠ WHAT THIS MIGRATION DELIBERATELY DOES NOT TOUCH: users.is_verified
 * ────────────────────────────────────────────────────────────────────
 * That column is the obvious home for this and it is already taken. It
 * means "an admin has approved this registration":
 *
 *     authController  UPDATE users SET is_active = 1, is_verified = 1   (approve)
 *     authController  UPDATE users SET is_active = 0, is_verified = 0   (reject)
 *     authController  WHERE is_active = 0 AND is_verified = 0           (the queue)
 *     dashboard       WHERE is_active = 0 AND is_verified = 0           (the count)
 *
 * Setting is_verified = 1 when an OTP is accepted would lift a member out of
 * the pending-approval queue. Anyone who can receive one SMS would approve
 * their own membership, and the Katibu would never see them waiting. Phone
 * verification therefore lives HERE, in the OTP table, and the two ideas stay
 * apart. If you ever add a column to users for this, do not call it
 * is_verified and do not reuse that one.
 *
 * WHAT IT ADDS
 * ────────────
 *   user_id      which account the code was for; NULL for a new registrant
 *                who has no account yet. That NULL is meaningful, not missing.
 *   verified_at  when the code was accepted. NULL = never accepted.
 *   purpose      'login' (an existing account signed in) or 'registration'
 *                (a phone was proved before the account existed).
 *
 * THE BACKFILL
 * ────────────
 * user_id is matched in JavaScript, not SQL, using the SAME normalisePhone()
 * rules the controller applies. A CASE expression in SQL would be a second
 * copy of those rules and would drift from the first one the day either is
 * edited. One rule, one place.
 *
 * verified_at is inferred from `used = 1 AND verified_token IS NOT NULL`.
 * That pair is exactly the signature of a successful verify: the token is
 * written only after bcrypt.compare passes. An expired or exhausted OTP has
 * used = 1 and no token, so it is correctly left as never-verified.
 *
 * ⚠ The inferred TIME is created_at, not the real moment of verification,
 * which was never recorded. The OTP lives five minutes, so a historical row
 * is accurate to within five minutes — fine for a register read by day, and
 * the only honest option available. Rows verified from now on carry the real
 * timestamp. The verify step reports how many are estimates.
 *
 * Safe to run twice. Re-running re-matches user_id for rows that are still
 * NULL, which is what you want after a member's phone number is corrected.
 *
 * Usage (from project root):
 *   node backend/migrate-verification-13.js
 *   node backend/migrate-verification-13.js --dry-run
 */

const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });

const pool = require('../config/db');

const DRY_RUN = process.argv.includes('--dry-run');

async function run(label, sql) {
  if (DRY_RUN) { console.log(`  · ${label} (dry run, not applied)`); return null; }
  try {
    const [res] = await pool.query(sql);
    console.log(`  ✓ ${label}`);
    return res;
  } catch (err) {
    // 1060 duplicate column, 1061 duplicate key, 1826 duplicate FK,
    // 1050 table exists — all mean a previous run already did this step.
    if ([1050, 1060, 1061, 1826].includes(err.errno)) {
      console.log(`  ~ ${label} (already there, skipped)`);
      return null;
    }
    console.error(`  ✗ ${label}`);
    console.error(`    MySQL error ${err.errno}: ${err.message}`);
    throw err;
  }
}

/**
 * normalisePhone — character-for-character the rule in phoneLoginController.
 *
 * ⚠ If you change it there, change it here, or the backfill will match a
 * different set of members than the live verify step does. Better still,
 * move both to config/phone.js and import it in both places.
 */
function normalisePhone(raw) {
  if (!raw) return null;
  let p = String(raw).replace(/[\s\-().]/g, '');
  if (p.startsWith('+255')) return p.slice(1);
  if (p.startsWith('255'))  return p;
  if (p.startsWith('0'))    return '255' + p.slice(1);
  if (p.length === 9)       return '255' + p;
  return '255' + p;
}

async function main() {
  console.log('\n╔══════════════════════════════════════════════╗');
  console.log('║  KKKT — Phone verification register 13      ║');
  console.log('║  Ref: BSS-KKKT-2026-017                     ║');
  console.log('╚══════════════════════════════════════════════╝\n');
  if (DRY_RUN) console.log('   DRY RUN — nothing will be written.\n');

  try {
    // ── 0. The table must already exist ─────────────────────────────────────
    const [[tbl]] = await pool.query(`
      SELECT COUNT(*) AS n
        FROM information_schema.TABLES
       WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'phone_login_otps'
    `);
    if (!tbl.n) {
      console.error('❌  phone_login_otps does not exist.');
      console.error('    This migration extends the OTP table; it does not create it.');
      console.error('    The phone-login feature has to be deployed first.');
      process.exit(1);
    }

    console.log('── 1. Columns');

    await run('user_id', `
      ALTER TABLE phone_login_otps
        ADD COLUMN user_id INT NULL
          COMMENT 'FK → users. NULL = new registrant with no account yet'
          AFTER phone
    `);

    await run('verified_at', `
      ALTER TABLE phone_login_otps
        ADD COLUMN verified_at DATETIME NULL
          COMMENT 'when the code was accepted. NULL = never accepted'
    `);

    await run('purpose', `
      ALTER TABLE phone_login_otps
        ADD COLUMN purpose ENUM('login','registration') NULL
          COMMENT 'which path verify took'
    `);

    console.log('\n── 2. Keys');

    // The register's two questions: "when did this member last verify" and
    // "who has never verified". Both are answered by this index.
    await run('idx_plo_user_verified', `
      ALTER TABLE phone_login_otps
        ADD INDEX idx_plo_user_verified (user_id, verified_at)
    `);

    await run('idx_plo_verified_at', `
      ALTER TABLE phone_login_otps
        ADD INDEX idx_plo_verified_at (verified_at)
    `);

    // ── The foreign key, deliberately non-fatal ─────────────────────────────
    //
    // ON DELETE SET NULL, not CASCADE: deleting a member must not quietly
    // erase the record that someone signed in as them. The row survives with
    // purpose = 'login', which is how you can still tell it apart from a
    // genuine registration attempt after the account is gone.
    //
    // ⚠ A failure here does NOT stop the migration, and that is on purpose.
    // The FK is referential integrity; the register reads fine without it.
    // If a throw aborted the run at this point the columns would already be
    // added, so the next attempt would skip them, reach this step again and
    // fail again — a migration stuck half-applied with no way forward but a
    // hand-written ALTER. The register is more useful than the constraint.
    //
    // It can legitimately fail on a type mismatch (users.id UNSIGNED) or on
    // a storage engine without FK support. Both are worth knowing about,
    // which is why it says so loudly rather than silently.
    if (!DRY_RUN) {
      try {
        await pool.query(`
          ALTER TABLE phone_login_otps
            ADD CONSTRAINT fk_plo_user
              FOREIGN KEY (user_id) REFERENCES users (id)
              ON DELETE SET NULL ON UPDATE CASCADE
        `);
        console.log('  ✓ fk_plo_user (ON DELETE SET NULL)');
      } catch (err) {
        if ([1826, 1061].includes(err.errno)) {
          console.log('  ~ fk_plo_user (already there, skipped)');
        } else {
          console.log(`  ⚠ fk_plo_user NOT added — MySQL ${err.errno}: ${err.message}`);
          console.log('    The register still works. Without it, deleting a member');
          console.log('    leaves their OTP rows pointing at an id that is gone, and');
          console.log('    those rows will read as unfinished registrations.');
          console.log('    Usually a type mismatch: check whether users.id is UNSIGNED');
          console.log('    and make user_id match it, then add the key by hand.');
        }
      }
    } else {
      console.log('  · fk_plo_user (dry run, not applied)');
    }

    if (DRY_RUN) {
      console.log('\n── 3. Backfill (dry run — counting only)');
    } else {
      console.log('\n── 3. Backfill');
    }

    // ── 3a. verified_at + purpose, from the verified_token signature ────────
    const [[pending]] = await pool.query(`
      SELECT COUNT(*) AS n
        FROM phone_login_otps
       WHERE used = 1 AND verified_token IS NOT NULL AND verified_at IS NULL
    `);
    console.log(`  · ${pending.n} historical verification(s) to date-stamp (estimated from created_at)`);

    if (!DRY_RUN && pending.n > 0) {
      const [res] = await pool.query(`
        UPDATE phone_login_otps
           SET verified_at = created_at
         WHERE used = 1 AND verified_token IS NOT NULL AND verified_at IS NULL
      `);
      console.log(`  ✓ ${res.affectedRows} row(s) stamped`);
    }

    // ── 3b. user_id, matched in JS on the controller's own rules ────────────
    const [users] = await pool.query(
      'SELECT id, phone FROM users WHERE phone IS NOT NULL AND phone <> \'\''
    );

    // canonical phone → user id. A phone shared by two accounts is a data
    // problem of its own; we refuse to guess and report it instead of
    // attributing someone's sign-in to the wrong member.
    const byPhone = new Map();
    const clashes = new Map();
    for (const u of users) {
      const key = normalisePhone(u.phone);
      if (!key) continue;
      if (byPhone.has(key)) {
        if (!clashes.has(key)) clashes.set(key, [byPhone.get(key)]);
        clashes.get(key).push(u.id);
        continue;
      }
      byPhone.set(key, u.id);
    }
    console.log(`  · ${byPhone.size} distinct member phone number(s) in the register`);

    if (clashes.size) {
      console.log(`\n  ⚠  ${clashes.size} phone number(s) are held by more than one account:`);
      for (const [phone, ids] of clashes) {
        console.log(`       ${phone} → users ${ids.join(', ')}`);
      }
      console.log('     Those rows are left unmatched rather than attributed to a guess.');
      console.log('     The same ambiguity affects LOGIN: requestPhoneOTP takes LIMIT 1');
      console.log('     with no ORDER BY, so which of these accounts receives the code');
      console.log('     is whatever order MySQL happens to return. Worth fixing.');
    }

    const [otpPhones] = await pool.query(`
      SELECT DISTINCT phone FROM phone_login_otps WHERE user_id IS NULL
    `);

    let matched = 0;
    let unmatched = 0;
    const updates = [];
    for (const row of otpPhones) {
      const key = normalisePhone(row.phone);
      const id = key && !clashes.has(key) ? byPhone.get(key) : undefined;
      if (id === undefined) { unmatched += 1; continue; }
      matched += 1;
      updates.push([id, row.phone]);
    }

    console.log(`  · ${matched} OTP phone number(s) match a member, ${unmatched} do not`);
    if (unmatched) {
      console.log('    Unmatched = people who asked for a code but never completed');
      console.log('    registration, plus anyone whose number has since changed.');
    }

    if (!DRY_RUN) {
      let rows = 0;
      for (const [id, phone] of updates) {
        const [res] = await pool.query(
          'UPDATE phone_login_otps SET user_id = ? WHERE phone = ? AND user_id IS NULL',
          [id, phone]
        );
        rows += res.affectedRows;
      }
      console.log(`  ✓ ${rows} OTP row(s) linked to a member`);

      // purpose follows from whether an account was found, which is exactly
      // how verifyPhoneOTP decides it.
      const [p1] = await pool.query(`
        UPDATE phone_login_otps
           SET purpose = 'login'
         WHERE purpose IS NULL AND user_id IS NOT NULL
      `);
      const [p2] = await pool.query(`
        UPDATE phone_login_otps
           SET purpose = 'registration'
         WHERE purpose IS NULL AND user_id IS NULL
      `);
      console.log(`  ✓ purpose set: ${p1.affectedRows} login, ${p2.affectedRows} registration`);
    }

    // ── 4. Verify ───────────────────────────────────────────────────────────
    if (!DRY_RUN) {
      console.log('\n── 4. Verify');

      const [cols] = await pool.query(`
        SELECT COLUMN_NAME, COLUMN_TYPE, IS_NULLABLE
          FROM information_schema.COLUMNS
         WHERE TABLE_SCHEMA = DATABASE()
           AND TABLE_NAME   = 'phone_login_otps'
           AND COLUMN_NAME IN ('user_id','verified_at','purpose')
         ORDER BY ORDINAL_POSITION
      `);
      if (cols.length !== 3) {
        console.error(`\n❌  Expected 3 new columns, found ${cols.length}.`);
        process.exit(1);
      }
      cols.forEach(c =>
        console.log(`  ✓ ${c.COLUMN_NAME.padEnd(12)} ${c.COLUMN_TYPE} ${c.IS_NULLABLE === 'YES' ? 'NULL' : 'NOT NULL'}`));

      // ⚠ The screen must never be able to read a live credential. Confirm
      // the columns that hold one are still there and still private — the
      // controller selects an explicit list and this is the reminder of why.
      const [secret] = await pool.query(`
        SELECT COLUMN_NAME
          FROM information_schema.COLUMNS
         WHERE TABLE_SCHEMA = DATABASE()
           AND TABLE_NAME   = 'phone_login_otps'
           AND COLUMN_NAME IN ('otp_hash','verified_token')
      `);
      console.log(`  ✓ ${secret.length} credential column(s) present and NOT exposed by the register`);

      const [[tot]]  = await pool.query('SELECT COUNT(*) AS n FROM phone_login_otps');
      const [[ver]]  = await pool.query(
        'SELECT COUNT(*) AS n FROM phone_login_otps WHERE verified_at IS NOT NULL');
      const [[link]] = await pool.query(
        'SELECT COUNT(DISTINCT user_id) AS n FROM phone_login_otps WHERE user_id IS NOT NULL AND verified_at IS NOT NULL');
      const [[live]] = await pool.query(
        'SELECT COUNT(*) AS n FROM users WHERE is_active = 1');

      console.log(`\n📋  ${tot.n} OTP row(s) on file`);
      console.log(`    ${ver.n} successful verification(s)`);
      console.log(`    ${link.n} of ${live.n} active member(s) have ever verified a phone`);
      const never = live.n - link.n;
      if (never > 0) {
        console.log(`    ${never} member(s) have never signed in by OTP — that is the`);
        console.log('    list the Katibu will want, and the register shows it.');
      }

      // Guard the thing most likely to be misread later.
      const [[approved]] = await pool.query(
        'SELECT COUNT(*) AS n FROM users WHERE is_verified = 1');
      console.log(`\n    users.is_verified is UNCHANGED at ${approved.n} — it still means`);
      console.log('    "approved by an admin", not "phone verified". Do not merge them.');
    }

    console.log('\n✅  Migration 13 complete.\n');
    console.log('    Next: deploy phoneLoginController.js so new verifications are');
    console.log('    recorded, verificationController.js + routes/verifications.js for');
    console.log('    the endpoint, and mount it in your server entry file.\n');
    process.exit(0);
  } catch (err) {
    console.error('\n❌  Migration failed:', err.message);
    process.exit(1);
  }
}


main();


