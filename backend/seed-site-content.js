/**
 * seed-site-content.js
 * ────────────────────
 * Creates the site_content table if it doesn't exist, then seeds
 * all CMS content blocks. Safe to re-run at any time.
 *
 * Usage (run from project root):
 *   node backend/seed-site-content.js            ← migrate + upsert
 *   node backend/seed-site-content.js --fresh    ← truncate then re-seed
 *
 * ⚠ THE PATHS ARE NOT COUNTED ANY MORE — see the resolver below.
 * ──────────────────────────────────────────────────────────────
 * This file used './config/db' and __dirname/.env, which is right in
 * backend/ and wrong one level deeper. Both forms have now been got wrong
 * once each, in different directions, so the script finds the backend by
 * looking for config/db.js instead of counting '..'s. The quiet half is why
 * it matters: a wrong path to .env makes dotenv do nothing silently, and the
 * pool then connects with no credentials at all.
 *
 * ⚠ ONE THING WAS WRONG (BSS-KKKT-2026-036)
 * ─────────────────────────────────────────
 *     hero_slides and staff were seeded EMPTY. The landing page falls back to
 *     the versions hardcoded in app/page.jsx when a block is empty, so the
 *     site looked right — but anyone opening those two in the content editor
 *     found nothing, and changing one word meant retyping four slides or
 *     three leadership cards from scratch. They are seeded from the page's
 *     own defaults now, so the editor opens on what is live.
 *
 * ⚠ AND IT WRITES STRAIGHT TO THE TABLE, so none of the API's checks apply.
 *   That is the one remaining way to put a shape in the database the page
 *   cannot render — a dayKey outside the seven prints "undefined" to every
 *   visitor, and a string where t.days or t.portal_features is expected
 *   throws on render. Every block is therefore run through the SAME
 *   validation the API uses (config/siteBlocks.js) before anything is
 *   written, and a block that fails stops the seed rather than being stored.
 */

const path = require('path');
const fs   = require('fs');

// ─── Finding the backend, from wherever this script has been put ─────────────
//
// ⚠ DO NOT go back to counting directories. This script has now been run from
//   backend/ and from backend/scripts/, and a hard-coded './config/db' or
//   '../..' is wrong in one of them. Worse, the two halves fail differently:
//
//     the wrong path to config/db  → "Cannot find module". Loud.
//     the wrong path to .env       → dotenv finds no file and SAYS NOTHING.
//                                    The pool then connects with no
//                                    credentials and MySQL answers
//                                    "Access denied for user 'root'@'localhost'
//                                    (using password: NO)", which reads like a
//                                    database fault and is a missing .env.
//
//   So the backend root is found by looking for config/db.js, walking up from
//   this file, and .env is taken from beside it. Both are printed before
//   anything connects, and a missing one stops the script instead of letting
//   it fail later as something else.

function findUp(rel, from, levels = 5) {
  const tried = [];
  let dir = from;
  for (let i = 0; i <= levels; i++) {
    const candidate = path.join(dir, rel);
    tried.push(candidate);
    if (fs.existsSync(candidate)) return { found: candidate, dir, tried };
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return { found: null, dir: null, tried };
}

const dbHit = findUp(path.join('config', 'db.js'), __dirname);
if (!dbHit.found) {
  console.error('\n\u274c  Could not find config/db.js. Looked for:\n   ' + dbHit.tried.join('\n   '));
  console.error('\n    Put this script inside the backend, or beside the folder that holds config/.\n');
  process.exit(1);
}

/** The directory that holds config/ — the backend root, whatever it is called. */
const BACKEND = dbHit.dir;

const envPath = fs.existsSync(path.join(BACKEND, '.env'))
  ? path.join(BACKEND, '.env')
  : (fs.existsSync(path.join(path.dirname(BACKEND), '.env'))
      ? path.join(path.dirname(BACKEND), '.env')
      : null);

if (!envPath) {
  console.error('\n\u274c  No .env found next to config/, nor one level above it.');
  console.error('    Looked in:\n      ' + path.join(BACKEND, '.env') +
                '\n      ' + path.join(path.dirname(BACKEND), '.env'));
  console.error('\n    Without it the pool connects with no credentials and MySQL says');
  console.error("    \"Access denied for user 'root'@'localhost' (using password: NO)\".\n");
  process.exit(1);
}

const envResult = require('dotenv').config({ path: envPath });
if (envResult.error) {
  console.error(`\n\u274c  Could not read ${envPath}: ${envResult.error.message}\n`);
  process.exit(1);
}

const pool = require(dbHit.found);

/** Printed before connecting, so a credentials error is traceable at a glance. */
function reportPaths() {
  console.log(`   .env     ${envPath}`);
  console.log(`   config   ${dbHit.found}`);
  const hasCreds = ['DB_PASSWORD', 'MYSQL_PASSWORD', 'DATABASE_URL', 'DB_PASS']
    .some(k => process.env[k] !== undefined && process.env[k] !== '');
  if (!hasCreds) {
    console.log('   \u26a0  that .env sets no database password. If the next line is');
    console.log('      "Access denied ... (using password: NO)", this is why.');
  }
  console.log('');
}

/** Says what an access-denied actually means, rather than leaving it as MySQL put it. */
function explainDbError(err) {
  if (err && err.code === 'ER_ACCESS_DENIED_ERROR') {
    console.error(`\n    The credentials came from ${envPath}`);
    console.error('    "(using password: NO)" means none reached MySQL — check that file');
    console.error('    has DB_USER and DB_PASSWORD, and that it is the one named above.');
  }
}

const { BLOCK_KEYS, cleanBlock } = require(path.join(BACKEND, 'config', 'siteBlocks'));

// ── Block definitions ────────────────────────────────────────────────────────
//
// ⚠ THIS IS THE CONTENT NOW, NOT A MIRROR OF IT (BSS-KKKT-2026-055).
//
// These used to mirror defaults in app/page.jsx, which the page fell back to
// while a block was empty. Those defaults have been deleted: the page draws
// only what site_content holds, and a block with no row is a section the
// public site does not render.
//
// So this file is not a copy of anything — on a fresh parish it IS the
// homepage, and running it is a step of setting the site up rather than a
// convenience. Editing a value here changes nothing already in the database;
// the content editor does that.
//
// The label blocks are the one exception: translations_en and translations_sw
// OVERLAY the T table in app/page.jsx rather than replacing it, and eight of
// T's keys are deliberately not seeded. smoke/seedcontent.js diffs the shared
// ones, because a label this file gets wrong is one the page would otherwise
// have supplied correctly.
//
// ⚠ THREE HAD ALREADY DRIFTED (BSS-KKKT-2026-054). The rule above was
//   written and then not kept, which is why smoke/seedcontent.js now diffs
//   this list against T in app/page.jsx key by key rather than trusting it:
//
//     pastor_bio (en)  only the first of two sentences
//     pastor_bio (sw)  the same, in Swahili
//     portal_login(sw) "mwanachama" for "msharika" — club member, not
//                      parishioner, and the rest of the product says
//                      washarika throughout
//
//   Each one would have been published by the next seed run, silently, as a
//   quiet edit nobody made. pastor_name (sw) still disagrees and is left
//   alone: the page says "Mchungaji Delemi" and this file says "Mchungaji
//   Joshua Delem", and which is the Mchungaji's name is not a thing to guess.

const BLOCKS = [
  {
    block_key: 'translations_en',
    data: {
      hero_tag:           'Kanisa La Kiinjili La Kilutheri',
      hero_sub:           'A community of faith, love, and worship in Dar es Salaam.',
      hero_cta:           'Join Our Community',
      hero_cta2:          'Sign In',
      carousel_title:     'Life at Yombo',
      carousel_sub:       'Sundays, ministries, and the moments that make us one.',
      schedule_title:     'Weekly Timetable',
      schedule_sub:       'Our regular services and ministry programmes.',
      schedule_note:      'Times may vary on special occasions.',
      map_title:          'Find Us',
      map_sub:            'We are located in Yombo, Dar es Salaam — Tanzania.',
      portal_title:       'Get Personalised Updates',
      portal_sub:         'Register through our portal to access the full service schedule, group announcements, and exclusive church resources — tailored for you.',
      portal_cta:         'Register Now',
      portal_login:       'Already a member? Sign In',
      portal_features:    ['Announcements & alerts', 'Group schedules', 'Event reminders', 'Digital resources'],
      pastor_title:       'Meet Our Pastor',
      pastor_name:        'Mchungaji Joshua Delem',
      pastor_role:        'Senior Pastor, KKKT DMP Yombo',
      pastor_bio:         'Leading our congregation with faith, wisdom, and love. Pastor Delem shepherds the Yombo community with a heart for God and the people of Dar es Salaam.',
      pastor_meet:        'Meet with Pastor Delem',
      pastor_hours_title: 'Pastoral Office Hours',
      pastor_hours_note:  'Walk-ins welcome. For urgent matters, contact the church office.',
      youtube_title:      'Watch & Worship',
      youtube_sub:        'Sermons, praise, and worship — anytime, anywhere.',
      youtube_cta:        'Subscribe on YouTube',
      youtube_empty:      'New videos coming soon. Subscribe to get notified!',
      footer_rights:      'All rights reserved.',
    },
  },
  {
    block_key: 'translations_sw',
    data: {
      hero_tag:           'Kanisa La Kiinjili La Kilutheri',
      hero_sub:           'Jumuia ya imani, upendo, na ibada huko Dar es Salaam.',
      hero_cta:           'Jiunge Nasi',
      hero_cta2:          'Ingia',
      carousel_title:     'KARIBU Yombo',
      carousel_sub:       'Ibada za Jumapili, huduma, na nyakati zinazotufanya tuwe moja.',
      schedule_title:     'Ratiba ya Wiki',
      schedule_sub:       'Huduma zetu za kawaida na mipango ya wizara.',
      schedule_note:      'Nyakati zinaweza kubadilika kwa matukio maalum.',
      map_title:          'Tukuta',
      map_sub:            'Tuko Yombo, Dar es Salaam — Tanzania.',
      portal_title:       'Pata Taarifa Maalum Kwako',
      portal_sub:         'Jiandikishe kupitia mfumo wetu ili upate ratiba kamili, matangazo ya vikundi, na rasilimali za kanisa — maalum kwako.',
      portal_cta:         'Jiandikishe Sasa',
      portal_login:       'Tayari msharika? Ingia',
      portal_features:    ['Matangazo & arifa', 'Ratiba za vikundi', 'Ukumbusho wa matukio', 'Rasilimali za kidijitali'],
      pastor_title:       'Kukutana na Mchungaji Wetu',
      pastor_name:        'Mchungaji Joshua Delem',
      pastor_role:        'Mchungaji Mkuu, KKKT DMP Yombo',
      pastor_bio:         'Anaongoza mkutano wetu kwa imani, hekima, na upendo. Mchungaji Delemi anachunga jumuia ya Yombo kwa moyo wa Mungu na watu wa Dar es Salaam.',
      pastor_meet:        'Kukutana na Mchungaji Delemi',
      pastor_hours_title: 'Masaa ya Ofisi ya Uchungaji',
      pastor_hours_note:  'Karibu bila miadi. Kwa mambo ya haraka, wasiliana na ofisi ya kanisa.',
      youtube_title:      'Tazama & Abudu',
      youtube_sub:        'Mahubiri, sifa, na ibada — wakati wowote, mahali popote.',
      youtube_cta:        'Jiunge YouTube',
      youtube_empty:      'Video mpya zinakuja hivi karibuni. Jiunge ili upate arifa!',
      footer_rights:      'Haki zote zimehifadhiwa.',
    },
  },
  {
    block_key: 'schedule',
    data: [
      { dayKey: 'sunday',    time: '7:00 AM',  serviceEn: 'Early Morning Service',     serviceSw: 'Ibada ya Asubuhi',         highlight: true  },
      { dayKey: 'sunday',    time: '10:00 AM', serviceEn: 'Main Sunday Worship',        serviceSw: 'Ibada Kuu ya Jumapili',    highlight: true  },
      { dayKey: 'sunday',    time: '3:00 PM',  serviceEn: 'Youth & Children Service',   serviceSw: 'Ibada ya Vijana & Watoto', highlight: false },
      { dayKey: 'wednesday', time: '5:30 PM',  serviceEn: 'Midweek Bible Study',        serviceSw: 'Mafunzo ya Biblia',        highlight: false },
      { dayKey: 'friday',    time: '6:00 PM',  serviceEn: 'Friday Prayer Night',        serviceSw: 'Usiku wa Sala',            highlight: true  },
      { dayKey: 'saturday',  time: '9:00 AM',  serviceEn: 'Choir & Ministry Rehearsal', serviceSw: 'Mazoezi ya Kwaya',         highlight: false },
    ],
  },
  {
    block_key: 'pastor_hours',
    data: [
      { dayKey: 'monday',    timeEn: '9:00 AM – 12:00 PM',  timeSw: '9:00 – 12:00 Asubuhi'  },
      { dayKey: 'tuesday',   timeEn: '2:00 PM – 5:00 PM',   timeSw: '2:00 – 5:00 Mchana'    },
      { dayKey: 'wednesday', timeEn: '9:00 AM – 11:00 AM',  timeSw: '9:00 – 11:00 Asubuhi'  },
      { dayKey: 'thursday',  timeEn: '2:00 PM – 5:00 PM',   timeSw: '2:00 – 5:00 Mchana'    },
      { dayKey: 'friday',    timeEn: '10:00 AM – 12:00 PM', timeSw: '10:00 – 12:00 Asubuhi' },
    ],
  },
  {
    block_key: 'gallery_slides',
    data: [
      { url: '/sunday.jpeg',    captionEn: 'Sunday Worship',         captionSw: 'Ibada ya Jumapili' },
      { url: '/community.jpeg', captionEn: 'Community & Fellowship', captionSw: 'Ushirika & Umoja' },
      { url: '/kwaya.jpeg',     captionEn: 'Choir Ministration',     captionSw: 'Huduma ya Kwaya'   },
      { url: '/worship2.jpeg',  captionEn: 'Prayer & Intercession',  captionSw: 'Sala na Uombezi'   },
      { url: '/vijana.jpeg',    captionEn: 'Youth Ministry',         captionSw: 'Huduma ya Vijana'  },
      { url: '/special.jpeg',   captionEn: 'Special Events',         captionSw: 'Matukio Maalum'    },
    ],
  },
  {
    // The four slides buildHeroSlides() falls back to, written out so the
    // editor opens on what the site is showing. isEaster drives the
    // countdown; isDigital the @handles.
    block_key: 'hero_slides',
    data: [
      {
        id: 'welcome',
        bg: '/worship1.jpeg',
        tagEn: 'Kanisa La Kiinjili La Kilutheri',
        tagSw: 'Kanisa La Kiinjili La Kilutheri',
        titleLines:   ['KKKT DMP', 'YOMBO'],
        titleLinesSw: ['KKKT DMP', 'YOMBO'],
        subEn: 'A community of faith, love, and worship in Dar es Salaam.',
        subSw: 'Jumuia ya imani, upendo, na ibada huko Dar es Salaam.',
        cta:    { label: 'Join Our Community', labelSw: 'Jiunge Nasi', href: '/auth/register' },
        ctaAlt: { label: 'Sign In',            labelSw: 'Ingia',       href: '/auth/login' },
      },
      {
        id: 'mavuno',
        bg: '/pasaka.jpeg',
        tagEn: 'Special Event',
        tagSw: 'Matukio Maalum',
        titleLines:   ['MAVUNO', '2026'],
        titleLinesSw: ['MAVUNO', '2026'],
        subEn: 'Celebrating the MAVUNO Festival. Join us for our special MAVUNO services.',
        subSw: 'Maadimisho ya Sikukuu ya MAVUNO 2026. Karibuni umtolee BWANA kwa moyo wa shukrani.',
        cta: { label: 'View Schedule', labelSw: 'Angalia Ratiba', href: '#schedule' },
        isEaster: true,
      },
      {
        id: 'youtube',
        bg: '/youtube.jpeg',
        tagEn: 'New! YouTube Channel',
        tagSw: 'Mpya! Chaneli ya YouTube',
        titleLines:   ['WATCH US', 'ONLINE'],
        titleLinesSw: ['TAZAMA', 'MTANDAONI'],
        subEn: "We've launched our YouTube channel! Watch our sermons and worship sessions anytime, anywhere.",
        subSw: 'Tumefungua chaneli yetu ya YouTube! Tazama mahubiri na ibada zetu wakati wowote.',
        cta:    { label: 'Subscribe on YouTube', labelSw: 'Jiunge YouTube',  href: 'https://www.youtube.com/@KKKTDMPYOMBO', external: true },
        ctaAlt: { label: 'Follow on Instagram',  labelSw: 'Fuata Instagram', href: 'https://www.instagram.com/kkktyombo/',  external: true },
        isDigital: true,
      },
      {
        id: 'community',
        bg: '/community.jpeg',
        tagEn: 'Community',
        tagSw: 'Ushirika',
        titleLines:   ['BE PART', 'OF US'],
        titleLinesSw: ['JIUNGE', 'NASI'],
        subEn: 'Register on our digital portal to access announcements, schedules, and exclusive resources.',
        subSw: 'Jiandikishe kwenye mfumo wetu wa kidijitali na upate matangazo, ratiba, na rasilimali maalum.',
        cta:    { label: 'Register Now', labelSw: 'Jiandikishe Sasa', href: '/auth/register' },
        ctaAlt: { label: 'Learn More',   labelSw: 'Jifunze Zaidi',    href: '#carousel' },
      },
    ],
  },
  {
    // DEFAULT_STAFF from app/page.jsx. The pastor's card took its name from
    // the translation overlay when it was a code default; a stored row
    // carries its own, so it is written out here in both languages.
    block_key: 'staff',
    data: [
      {
        photo: '/pastor.jpeg',
        altEn: 'Pastor',       altSw: 'Mchungaji',
        nameEn: 'Mchungaji Joshua Delem', nameSw: 'Mchungaji Joshua Delem',
        roleEn: 'Senior Pastor', roleSw: 'Mchungaji Mkuu',
        badgeEn: 'Our Shepherd', badgeSw: 'Kiongozi Wetu',
        featured: true,
      },
      {
        photo: '/evangelist.jpeg',
        altEn: 'Evangelist',   altSw: 'Mwinjilisti',
        nameEn: 'Evangelist Amos Mntwambwe', nameSw: 'Mwinjilisti Amos Mntwambwe',
        roleEn: 'Evangelist',  roleSw: 'Mwinjilisti',
        badgeEn: 'The Word',   badgeSw: 'Neno',
        featured: false,
      },
      {
        photo: '/parish.jpeg',
        altEn: 'Parish Worker', altSw: 'Parish Worker',
        nameEn: 'P/W Hilda Chuma', nameSw: 'P/W Hilda Chuma',
        roleEn: 'Parish Worker', roleSw: 'Parish Worker',
        badgeEn: 'Community',   badgeSw: 'Jamii',
        featured: false,
      },
    ],
  },
];

// ─────────────────────────────────────────────────────────────────────────────

/**
 * Run every block through the API's own checks before touching the database.
 *
 * Returns the cleaned blocks, or throws with everything that is wrong at
 * once — a seed that stops halfway leaves the site in a state nobody chose.
 */
function validateAll(blocks) {
  const problems = [];
  const cleaned  = [];

  const seen = new Set();
  for (const block of blocks) {
    const key = block.block_key;

    if (seen.has(key)) { problems.push(`${key}: listed twice.`); continue; }
    seen.add(key);

    if (!BLOCK_KEYS.includes(key)) {
      problems.push(`${key}: not a block the landing page reads. Known: ${BLOCK_KEYS.join(', ')}.`);
      continue;
    }

    const result = cleanBlock(key, block.data);
    if (result.fatal) { problems.push(`${key}: ${result.fatal}`); continue; }
    if (result.errors.length) {
      result.errors.forEach(e => problems.push(`${key}: ${e}`));
      continue;
    }
    if (result.ignored.length) {
      // Not fatal — but a field nobody reads is a field somebody wrote by
      // mistake, so it is said out loud rather than quietly dropped.
      console.log(`  ! ${key}: ignoring unknown field(s): ${result.ignored.join(', ')}`);
    }

    cleaned.push({ block_key: key, data: result.data });
  }

  const missing = BLOCK_KEYS.filter(k => !seen.has(k));
  if (missing.length) {
    console.log(`  ! not seeded (left to the page's own defaults): ${missing.join(', ')}`);
  }

  if (problems.length) {
    const err = new Error(`${problems.length} problem(s) in the seed data:\n   - ${problems.join('\n   - ')}`);
    err.problems = problems;
    throw err;
  }
  return cleaned;
}

async function main() {
  console.log('\n╔══════════════════════════════════════╗');
  console.log('║  Church Portal — Site Content Seed  ║');
  console.log('╚══════════════════════════════════════╝\n');

  try {
    // ── 1. Check the data BEFORE the database ───────────────
    // Nothing is written if anything is wrong, so a bad edit to this file
    // cannot half-apply and leave the public page broken.
    reportPaths();
    console.log('Checking seed data against config/siteBlocks.js...');
    const blocks = validateAll(BLOCKS);
    console.log(`  ✓ ${blocks.length} block(s) valid\n`);

    // ── 2. Create table — updated_by is INT (signed) to match users.id ──
    console.log('⚙️   Running migration...');
    await pool.query(`
      CREATE TABLE IF NOT EXISTS site_content (
        id          INT           NOT NULL AUTO_INCREMENT,
        block_key   VARCHAR(60)   NOT NULL,
        data        JSON          NOT NULL,
        updated_by  INT           NULL,
        updated_at  TIMESTAMP     NOT NULL DEFAULT CURRENT_TIMESTAMP
                                           ON UPDATE CURRENT_TIMESTAMP,
        created_at  TIMESTAMP     NOT NULL DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY (id),
        CONSTRAINT uq_site_content_block_key UNIQUE (block_key),
        CONSTRAINT fk_sc_updated_by FOREIGN KEY (updated_by)
          REFERENCES users (id)
          ON DELETE SET NULL
          ON UPDATE CASCADE,
        INDEX idx_sc_block_key  (block_key),
        INDEX idx_sc_updated_by (updated_by),
        INDEX idx_sc_updated_at (updated_at)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);
    console.log('  ✓ site_content table ready\n');

    // ── 3. Optionally wipe ───────────────────────────────────
    const flag = process.argv[2];
    if (flag === '--fresh') {
      await pool.query('TRUNCATE TABLE site_content');
      console.log('🗑️  Cleared site_content\n');
    }

    // ── 4. Upsert blocks ─────────────────────────────────────
    //
    // ⚠ This OVERWRITES whatever the parish has edited. Re-running it after
    //   someone has used the content editor puts these values back. That is
    //   what --fresh makes obvious and what a plain re-run does quietly, so
    //   the row count written is reported below.
    console.log('Seeding blocks...');
    for (const block of blocks) {
      await pool.query(
        `INSERT INTO site_content (block_key, data)
         VALUES (?, ?)
         ON DUPLICATE KEY UPDATE data = VALUES(data)`,
        [block.block_key, JSON.stringify(block.data)]
      );
      const count = Array.isArray(block.data)
        ? `${block.data.length} row(s)`
        : `${Object.keys(block.data).length} label(s)`;
      console.log(`  ✓ ${block.block_key.padEnd(18)} ${count}`);
    }

    // ── 5. Verify ────────────────────────────────────────────
    const [rows] = await pool.query(
      'SELECT block_key, updated_at FROM site_content ORDER BY id'
    );

    console.log('\n✅  Seeding complete.\n');
    console.log('📋  Blocks in database:');
    rows.forEach(r =>
      console.log(`   • ${r.block_key.padEnd(20)} updated_at: ${r.updated_at}`)
    );
    console.log('');

  } catch (err) {
    console.error('\n❌  Error:', err.message);
    explainDbError(err);
    // ⚠ The original exited 0 whatever happened, so a failed seed looked
    //   like a successful one to anything running it — a deploy script, a
    //   Makefile, a person reading $?.
    process.exitCode = 1;
  } finally {
    // ⚠ Guarded. When the connection itself failed, pool.end() throws too —
    // and thrown from a finally it replaces the message that explains what
    // happened with a second stack trace about a closed pool.
    await pool.end().catch(() => {});
  }
}

main();