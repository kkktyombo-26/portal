'use client';
import { useState, useEffect, useRef, useCallback } from 'react';
import Link from 'next/link';
import { isAuthenticated } from '../lib/auth';
import api, { siteContentApi } from '../lib/api';
import InstallButton from '../components/InstallButton';



// ── Translations (hardcoded defaults — DB values overlay these) ───────────────
const T = {
  en: {
    nav_services: 'Services', nav_schedule: 'Schedule', nav_location: 'Find Us',
    login: 'Sign In', go_portal: 'Portal',
    hero_tag: 'Kanisa La Kiinjili La Kilutheri',
    hero_title: 'KKKT DMP\nYOMBO',
    hero_sub: 'A community of faith, love, and worship in Dar es Salaam.',
    hero_cta: 'Join Our Community', hero_cta2: 'Sign In',
    carousel_title: 'Life at Yombo',
    carousel_sub: 'Sundays, ministries, and the moments that make us one.',
    schedule_title: 'Weekly Timetable',
    schedule_sub: 'Our regular services and ministry programmes.',
    schedule_note: 'Times may vary on special occasions.',
    map_title: 'Find Us',
    map_sub: 'We are located in Yombo, Dar es Salaam — Tanzania.',
    map_address: 'Kanisa La Kiinjili La Kilutheri, Ushirika Wa Yombo, Dar es Salaam, Tanzania',
    portal_title: 'Get Personalised Updates',
    portal_sub: 'Register through our portal to access the full service schedule, group announcements, and exclusive church resources — tailored for you.',
    portal_cta: 'Register Now',
    portal_login: 'Already a member? Sign In',
    portal_features: ['Announcements & alerts', 'Group schedules', 'Event reminders', 'Digital resources'],
    footer_rights: 'All rights reserved.',
    pastor_title: 'Meet Our Pastor',
    pastor_name: 'Mchungaji Joshua Delem',
    pastor_role: 'Senior Pastor, KKKT DMP Yombo',
    pastor_bio: 'Leading our congregation with faith, wisdom, and love. Pastor Delem shepherds the Yombo community with a heart for God and the people of Dar es Salaam.',
    pastor_meet: 'Meet with Pastor Delem',
    pastor_hours_title: 'Pastoral Office Hours',
    pastor_hours_note: 'Walk-ins welcome. For urgent matters, contact the church office.',
    youtube_title: 'Watch & Worship',
    youtube_sub: 'Sermons, praise, and worship — anytime, anywhere.',
    youtube_cta: 'Subscribe on YouTube',
    youtube_empty: 'New videos coming soon. Subscribe to get notified!',
    days: { sunday: 'Sunday', monday: 'Monday', tuesday: 'Tuesday', wednesday: 'Wednesday', thursday: 'Thursday', friday: 'Friday', saturday: 'Saturday' },
  },
  sw: {
    nav_services: 'Huduma', nav_schedule: 'Ratiba', nav_location: 'Eneo Letu',
    login: 'Ingia', go_portal: 'Portal',
    hero_tag: 'Kanisa La Kiinjili La Kilutheri',
    hero_title: 'KKKT DMP\nYOMBO',
    hero_sub: 'Jumuia ya imani, upendo, na ibada huko Dar es Salaam.',
    hero_cta: 'Jiunge Nasi', hero_cta2: 'Ingia',
    carousel_title: 'KARIBU Yombo',
    carousel_sub: 'Ibada za Jumapili, huduma, na nyakati zinazotufanya tuwe moja.',
    schedule_title: 'Ratiba ya Wiki',
    schedule_sub: 'Huduma zetu za kawaida na mipango ya wizara.',
    schedule_note: 'Nyakati zinaweza kubadilika kwa matukio maalum.',
    map_title: 'Tukuta',
    map_sub: 'Tuko Yombo, Dar es Salaam — Tanzania.',
    map_address: 'Kanisa La Kiinjili La Kilutheri, Ushirika Wa Yombo, Dar es Salaam, Tanzania',
    portal_title: 'Pata Taarifa Maalum Kwako',
    portal_sub: 'Jiandikishe kupitia mfumo wetu ili upate ratiba kamili, matangazo ya vikundi, na rasilimali za kanisa — maalum kwako.',
    portal_cta: 'Jiandikishe Sasa',
    portal_login: 'Tayari msharika? Ingia',
    portal_features: ['Matangazo & arifa', 'Ratiba za vikundi', 'Ukumbusho wa matukio', 'Rasilimali za kidijitali'],
    footer_rights: 'Haki zote zimehifadhiwa.',
    pastor_title: 'Kukutana na Mchungaji Wetu',
    pastor_name: 'Mchungaji Delemi',
    pastor_role: 'Mchungaji Mkuu, KKKT DMP Yombo',
    pastor_bio: 'Anaongoza mkutano wetu kwa imani, hekima, na upendo. Mchungaji Delemi anachunga jumuia ya Yombo kwa moyo wa Mungu na watu wa Dar es Salaam.',
    pastor_meet: 'Kukutana na Mchungaji Delemi',
    pastor_hours_title: 'Masaa ya Ofisi ya Uchungaji',
    pastor_hours_note: 'Karibu bila miadi. Kwa mambo ya haraka, wasiliana na ofisi ya kanisa.',
    youtube_title: 'Tazama & Abudu',
    youtube_sub: 'Mahubiri, sifa, na ibada — wakati wowote, mahali popote.',
    youtube_cta: 'Jiunge YouTube',
    youtube_empty: 'Video mpya zinakuja hivi karibuni. Jiunge ili upate arifa!',
    days: { sunday: 'Jumapili', monday: 'Jumatatu', tuesday: 'Jumanne', wednesday: 'Jumatano', thursday: 'Alhamisi', friday: 'Ijumaa', saturday: 'Jumamosi' },
  },
};

// ── No hardcoded content (BSS-KKKT-2026-055) ─────────────────────────────────
//
// DEFAULT_SCHEDULE, DEFAULT_PASTOR_HOURS, DEFAULT_GALLERY_SLIDES, DEFAULT_STAFF
// and the four hero slides buildHeroSlides() used to fall back to all lived
// here. They are gone: site_content is the only source of content now.
//
// WHY. They were a second copy of the parish's own content, and the two drifted
// exactly as a second copy does — the seed had lost a sentence from the
// pastor's bio in both languages and said "mwanachama" where this file said
// "msharika" (BSS-KKKT-2026-054). Worse, the duplication was invisible: a block
// that failed to load looked identical to a block that was simply unedited,
// because both showed the words below.
//
// ⚠ WHAT THIS COSTS. An empty block now renders NOTHING, and its section is
//   not drawn at all. Before the seed has run, the homepage is a bare banner.
//   That is the intended trade: a blank section is a visible, fixable problem,
//   where silently-correct-looking stale content is not.
//
//   So run `node backend/seed-site-content.js` on a fresh install. The seed
//   carries what used to be here.
//
// ⚠ The LABELS in T above are NOT content and have NOT been removed. Eight of
//   them — nav_services, nav_schedule, nav_location, login, go_portal,
//   hero_title, map_address and days — are deliberately not seeded at all, and
//   t.days[dayKey] is dereferenced by both the schedule and the office hours,
//   so dropping T would print "undefined" down the page. The translation
//   blocks OVERLAY T; they do not replace it.

// ── Hero slides builder ────────────────────────────────────────────────────────
/** Pick the language, falling back to the other rather than printing nothing. */
const pickLang = (lang, en, sw) =>
  (lang === 'sw' ? (sw || en) : (en || sw)) ?? '';

/** Title lines, by language, defaulting to [] — the carousel calls .map on
 *  this, so a slide saved without any took the whole page down. */
const pickLines = (lang, en, sw) => {
  const want = lang === 'sw' ? sw : en;
  if (Array.isArray(want) && want.length) return want;
  const other = lang === 'sw' ? en : sw;
  return Array.isArray(other) ? other : [];
};

/** A stored button → the shape the hero renders. */
const pickCta = (lang, cta) => {
  if (!cta || (!cta.label && !cta.labelSw)) return undefined;
  return {
    label: pickLang(lang, cta.label, cta.labelSw),
    href:  cta.href || '#',
    ...(cta.external ? { external: true } : {}),
  };
};

// ── Hero slides builder ───────────────────────────────────────────────────────
// CHANGED: passes `posterOnly` through. Set posterOnly: true on a slide in
// site_content when the image already contains its own title and subtitle.
const buildHeroSlides = (lang, countdown, dbSlides) => {
  if (!Array.isArray(dbSlides)) return [];
  return dbSlides.map((s, i) => ({
    id:         s.id || `slide-${i + 1}`,
    bg:         s.bg,
    tag:        pickLang(lang, s.tagEn ?? s.tag, s.tagSw),
    titleLines: pickLines(lang, s.titleLines, s.titleLinesSw),
    sub:        pickLang(lang, s.subEn ?? s.sub, s.subSw),
    cta:        pickCta(lang, s.cta),
    ctaAlt:     pickCta(lang, s.ctaAlt),
    isEaster:   Boolean(s.isEaster),
    isDigital:  Boolean(s.isDigital),
    posterOnly: Boolean(s.posterOnly),
    ...(s.isEaster ? { countdown } : {}),
  }));
};

// ── Schedule: weekly rows and dated rows ──────────────────────────────────────
// A row without `date` repeats weekly. A row with `date` (YYYY-MM-DD) is a
// one-off service and is hidden once that day has passed in Dar es Salaam.
const todayInDar = () =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Dar_es_Salaam' }).format(new Date());

/** Upcoming dated services first, in date order, then the weekly ones. */
const buildSchedule = (rows) => {
  const today = todayInDar();
  const dated = rows.filter(r => r.date && r.date >= today)
                    .sort((a, b) => a.date.localeCompare(b.date));
  return [...dated, ...rows.filter(r => !r.date)];
};

/** '2026-12-24' → '24 DEC' / '24 DES' */
const shortDate = (iso, lang) =>
  new Intl.DateTimeFormat(lang === 'sw' ? 'sw-TZ' : 'en-GB', {
    day: 'numeric', month: 'short', timeZone: 'UTC',
  }).format(new Date(`${iso}T12:00:00Z`)).toUpperCase();

// ── Swahili hours ─────────────────────────────────────────────────────────────
// Swahili time counts from 6 o'clock: 7:00 AM is "1:00 Asubuhi" and 7:00 PM is
// "1:00 Usiku". Every AM/PM time in the text is converted, so ranges work too.
// Text without AM/PM is returned as it is.
const toSwahiliTime = (text) =>
  String(text ?? '').replace(/(\d{1,2}):(\d{2})\s*([AP])\.?M\.?/gi, (_, h, m, ap) => {
    const h24 = (Number(h) % 12) + (ap.toUpperCase() === 'P' ? 12 : 0);
    const period = h24 >= 5 && h24 < 12 ? 'Asubuhi'
                 : h24 >= 12 && h24 < 16 ? 'Mchana'
                 : h24 >= 16 && h24 < 19 ? 'Jioni'
                 : 'Usiku';
    return `${(h24 + 6) % 12 || 12}:${m} ${period}`;
  });

// ── SVG atoms (using CSS vars) ────────────────────────────────────────────────
const LutherRose = ({ size = 80 }) => (
  <img src="/luther.webp" alt="Luther Rose" width={size} height={size} style={{ objectFit: 'contain', display: 'block' }}/>
);

const YTIcon = ({ size = 20 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor">
    <path d="M23.5 6.2a3 3 0 0 0-2.1-2.1C19.5 3.6 12 3.6 12 3.6s-7.5 0-9.4.5A3 3 0 0 0 .5 6.2C0 8.1 0 12 0 12s0 3.9.5 5.8a3 3 0 0 0 2.1 2.1c1.9.5 9.4.5 9.4.5s7.5 0 9.4-.5a3 3 0 0 0 2.1-2.1c.5-1.9.5-5.8.5-5.8s0-3.9-.5-5.8zM9.6 15.6V8.4l6.3 3.6-6.3 3.6z"/>
  </svg>
);

const IGIcon = ({ size = 20 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor">
    <path d="M12 2.163c3.204 0 3.584.012 4.85.07 3.252.148 4.771 1.691 4.919 4.919.058 1.265.069 1.645.069 4.849 0 3.205-.012 3.584-.069 4.849-.149 3.225-1.664 4.771-4.919 4.919-1.266.058-1.644.07-4.85.07-3.204 0-3.584-.012-4.849-.07-3.26-.149-4.771-1.699-4.919-4.92-.058-1.265-.07-1.644-.07-4.849 0-3.204.013-3.583.07-4.849.149-3.227 1.664-4.771 4.919-4.919 1.266-.057 1.645-.069 4.849-.069zm0-2.163c-3.259 0-3.667.014-4.947.072-4.358.2-6.78 2.618-6.98 6.98-.059 1.281-.073 1.689-.073 4.948 0 3.259.014 3.668.072 4.948.2 4.358 2.618 6.78 6.98 6.98 1.281.058 1.689.072 4.948.072 3.259 0 3.668-.014 4.948-.072 4.354-.2 6.782-2.618 6.979-6.98.059-1.28.073-1.689.073-4.948 0-3.259-.014-3.667-.072-4.947-.196-4.354-2.617-6.78-6.979-6.98-1.281-.059-1.69-.073-4.949-.073zm0 5.838c-3.403 0-6.162 2.759-6.162 6.162s2.759 6.163 6.162 6.163 6.162-2.759 6.162-6.163c0-3.403-2.759-6.162-6.162-6.162zm0 10.162c-2.209 0-4-1.79-4-4 0-2.209 1.791-4 4-4s4 1.791 4 4c0 2.21-1.791 4-4 4zm6.406-11.845c-.796 0-1.441.645-1.441 1.44s.645 1.44 1.441 1.44c.795 0 1.439-.645 1.439-1.44s-.644-1.44-1.439-1.44z"/>
  </svg>
);

const ArrowRight = ({ size = 14 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round">
    <path d="M5 12h14M12 5l7 7-7 7"/>
  </svg>
);

const MapPin = ({ size = 16 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
    <path d="M12 2C8.13 2 5 5.13 5 9c0 5.25 7 13 7 13s7-7.75 7-13c0-3.87-3.13-7-7-7z"/>
    <circle cx="12" cy="9" r="2.5"/>
  </svg>
);

const ClockIcon = ({ size = 16 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
    <circle cx="12" cy="12" r="10"/>
    <path d="M12 6v6l4 2"/>
  </svg>
);

// ── Custom hooks ──────────────────────────────────────────────────────────────
/**
 * Fade a section in when it scrolls into view.
 *
 * ⚠ IT USED TO HIDE THREE SECTIONS COMPLETELY (BSS-KKKT-2026-059).
 *
 * The old version took a plain ref and observed `ref.current` inside a mount
 * effect with [] deps. That works only for an element that exists on the FIRST
 * render — and since BSS-KKKT-2026-055 the schedule, the gallery and the
 * leadership section are each gated on their block having rows:
 *
 *     {schedule.length > 0 && <section>…</section>}
 *
 * `db` is {} until /api/site-content answers, so on the first render those
 * three are not in the tree at all. ref.current was null, observe() was never
 * called, and when the data arrived they mounted at opacity 0 and stayed there
 * forever. The hero, the YouTube block and the footer were fine for one reason
 * only: they are the sections that are not behind a condition.
 *
 * A CALLBACK ref fixes it properly — React calls it whenever the node
 * attaches, including a mount that happens three hundred milliseconds later.
 *
 * ⚠ AND IT FAILS VISIBLE, NOT HIDDEN. The timer below shows the content
 *   regardless if the observer has not fired. A reveal is decoration; the
 *   content is not, and "invisible" is the one failure mode this hook must
 *   never have again.
 */
function useReveal(threshold = 0.12) {
  const [vis, setVis] = useState(false);
  const obRef = useRef(null);

  const ref = useCallback((node) => {
    if (obRef.current) { obRef.current.disconnect(); obRef.current = null; }
    if (!node) return;
    if (typeof IntersectionObserver === 'undefined') { setVis(true); return; }
    const ob = new IntersectionObserver(
      ([e]) => { if (e.isIntersecting) { setVis(true); ob.disconnect(); } },
      { threshold }
    );
    ob.observe(node);
    obRef.current = ob;
  }, [threshold]);

  useEffect(() => {
    if (vis) return undefined;
    const t = setTimeout(() => setVis(true), 1500);
    return () => clearTimeout(t);
  }, [vis]);

  useEffect(() => () => { if (obRef.current) obRef.current.disconnect(); }, []);

  return [ref, vis];
}

function useIsMobile(bp = 768) {
  const [mob, setMob] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia(`(max-width: ${bp}px)`);
    setMob(mq.matches);
    const h = (e) => setMob(e.matches);
    mq.addEventListener('change', h);
    return () => mq.removeEventListener('change', h);
  }, [bp]);
  return mob;
}

function useEasterCountdown() {
  const easterDate = new Date('2025-04-20T06:00:00');
  const [cd, setCd] = useState({ days: 0, hours: 0, minutes: 0, seconds: 0 });
  useEffect(() => {
    const tick = () => {
      const diff = easterDate.getTime() - Date.now();
      if (diff <= 0) { setCd({ days: 0, hours: 0, minutes: 0, seconds: 0 }); return; }
      setCd({
        days:    Math.floor(diff / 86400000),
        hours:   Math.floor((diff % 86400000) / 3600000),
        minutes: Math.floor((diff % 3600000) / 60000),
        seconds: Math.floor((diff % 60000) / 1000),
      });
    };
    tick();
    const t = setInterval(tick, 1000);
    return () => clearInterval(t);
  }, []);
  return cd;
}

function useYouTubeVideos() {
  const [videos,  setVideos]  = useState([]);
  const [loading, setLoading] = useState(true);
  const [error,   setError]   = useState(null);
  useEffect(() => {
    api.get('/youtube/dashboard')
      .then(res => setVideos((res?.data?.data?.latestVideos ?? []).slice(0, 6)))
      .catch(e => setError(e.message))
      .finally(() => setLoading(false));
  }, []);
  return { videos, loading, error };
}

function useLive() {
  const [live, setLive] = useState(null);
  useEffect(() => {
    const check = () => api.get('/youtube/live')
      .then(res => { if (res.data?.success) setLive(res.data.data); })
      .catch(() => {}); // keep the last known state
    check();
    const t = setInterval(check, 60_000);
    return () => clearInterval(t);
  }, []);
  return live?.isLive && live.videoId ? live : null;
}

/**
 * The page's content.
 *
 * ⚠ IT SAYS SO WHEN IT FAILS (BSS-KKKT-2026-055).
 *
 * This used to end in `.catch(() => {})`. While the file carried its own
 * defaults that was survivable — a failed request looked like an unedited
 * site. With the defaults gone it looks like a blank one, and three quite
 * different problems were indistinguishable and all silent:
 *
 *   • the site_content table has never been created (run the seed)
 *   • the API is down or the wrong NEXT_PUBLIC_API_URL is baked in
 *   • the parish genuinely has not written anything yet
 *
 * So the first two now say which they are, in the console, where whoever is
 * looking at an empty homepage will look second.
 */
function useSiteContent() {
  const [db, setDb]         = useState({});
  const [loaded, setLoaded] = useState(false);
  const [failed, setFailed] = useState(null);
  useEffect(() => {
    siteContentApi.getAll()
      .then(res => { if (res.data?.success) setDb(res.data.data ?? {}); })
      .catch(err => {
        setFailed(err?.message || 'unknown error');
        // eslint-disable-next-line no-console
        console.warn(
          '[KKKT] Could not load /api/site-content, so the page has no content ' +
          'to show. Check the API is up and that site_content exists ' +
          '(node backend/seed-site-content.js). Reason:', err?.message ?? err,
        );
      })
      .finally(() => setLoaded(true));
  }, []);
  return { db, loaded, failed };
}

// ── YouTube helpers ───────────────────────────────────────────────────────────
function fmt(n) {
  if (n == null) return '—';
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000)     return `${(n / 1_000).toFixed(1)}K`;
  return n.toLocaleString();
}
function parseDuration(iso) {
  if (!iso) return '';
  const m = iso.match(/PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?/);
  if (!m) return '';
  const h = +(m[1]||0), mn = +(m[2]||0), s = +(m[3]||0);
  return h ? `${h}:${String(mn).padStart(2,'0')}:${String(s).padStart(2,'0')}` : `${mn}:${String(s).padStart(2,'0')}`;
}
function timeAgo(dateStr) {
  const d = (Date.now() - new Date(dateStr).getTime()) / 1000;
  if (d < 3600)    return `${Math.floor(d / 60)}m ago`;
  if (d < 86400)   return `${Math.floor(d / 3600)}h ago`;
  if (d < 2592000) return `${Math.floor(d / 86400)}d ago`;
  return new Date(dateStr).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}

// ═════════════════════════════════════════════════════════════════════════════
// IMAGE-LED, EDGE-TO-EDGE (BSS-KKKT-2026-058)
//
// The previous pass was editorial and light: a framed photo beside a headline,
// a centred 1180px column, a lot of air. It read as empty, because a page whose
// content is mostly type needs a great deal of type to fill it, and a parish
// landing page does not have that — it has PHOTOGRAPHS.
//
// So the photographs lead now, and nothing is boxed:
//
//   • the hero is full-bleed. The slide's `bg` fills the viewport at full
//     strength with a navy scrim rising from the bottom, and the words sit on
//     it. Not a 38% wash behind text, and not a framed picture beside it.
//   • the gallery is a MOSAIC, not a carousel. Every photo the parish has
//     uploaded is on screen at once, the first one twice the size. A carousel
//     shows one image and implies the rest; a mosaic shows the parish.
//   • leadership is full-bleed portrait tiles with the name over the image,
//     instead of alternating rows separated by whitespace.
//   • the schedule is a dense dated list — a bordered day/time block, then the
//     service — rather than ruled rows with air between them.
//   • sections run to the viewport edge. Text gets inner padding; images get
//     none.
//
// ⚠ DARK, AND DELIBERATELY. The palette is unchanged — navy and gold, the same
//   CSS variables — but the base is navy-dark again rather than the light
//   surface. A photograph on a light page is a rectangle sitting on paper; on
//   a dark one it is the page. That is the whole reason the light pass felt
//   thin, and it is why the one light band left is the pastoral section, to
//   stop the dark becoming monotonous.
//
// ⚠ STILL NOT ONE NEW FIELD. Same seven blocks from config/siteBlocks.js. The
//   editor, the seed, the controller and the schema are untouched.
//
// ⚠ THE SECTION IDS ARE LOAD-BEARING. #home, #carousel, #pastor, #schedule,
//   #youtube and #location are what lib/siteBlocks.js anchors point at, what
//   the content editor's Live tab scrolls to, and what the nav links use.
//   smoke/blocks.js checks every anchor is a real id here.
//
// ⚠ EMPTY BLOCKS STILL HIDE THEIR SECTION (BSS-KKKT-2026-055).
// ═════════════════════════════════════════════════════════════════════════════

/** A gold rule — the one motif the page is built around. */
function Rule({ w = 48, h = 3, color = 'var(--gold)', style }) {
  return <div style={{ width: w, height: h, background: color, borderRadius: 2, flexShrink: 0, ...style }} />;
}

/** 01 ─── EYEBROW */
function Eyebrow({ n, children, light = true, style }) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 14, ...style }}>
      {n && (
        <span className="font-mono" style={{ fontSize: 11, fontWeight: 700, color: 'var(--gold)', letterSpacing: '0.08em' }}>
          {n}
        </span>
      )}
      <div style={{ width: 24, height: 1, background: light ? 'rgba(255,255,255,0.3)' : 'var(--border-strong)' }} />
      <span style={{
        fontSize: 10, fontWeight: 800, letterSpacing: '0.18em', textTransform: 'uppercase',
        color: light ? 'rgba(255,255,255,0.55)' : 'var(--text-tertiary)',
      }}>{children}</span>
    </div>
  );
}

function Display({ children, light = true, size, style }) {
  return (
    <h2 className="font-display" style={{
      fontSize: size || 'clamp(1.9rem,4vw,3rem)', fontWeight: 800, lineHeight: 1.04,
      letterSpacing: '-0.03em', color: light ? '#fff' : 'var(--navy)', ...style,
    }}>
      {children}
    </h2>
  );
}

/**
 * Inner padding for text. There is no centred max-width column any more — the
 * page runs to the edge and the words are inset from it.
 */
const PAD = (isMob) => ({
  paddingLeft:  isMob ? 22 : 'clamp(28px, 5vw, 72px)',
  paddingRight: isMob ? 22 : 'clamp(28px, 5vw, 72px)',
});

// ⚠ LONGHAND, AND SPREAD AT EVERY CALL SITE (BSS-KKKT-2026-059).
//
// It returned the shorthand string '0 22px', and the hero set it as `padding`
// in the same object as paddingTop and paddingBottom. React warns about
// exactly that, because the result then depends on key order:
//
//     Warning: Updating a style property during rerender (padding) when a
//     conflicting property is set (paddingTop)
//
// Returning the two sides separately means there is no shorthand left to
// clash with, at any call site, ever.

// ── Mobile Drawer ─────────────────────────────────────────────────────────────
function MobileDrawer({ open, onClose, lang, switchLang, authed, t }) {
  const navLinks = [
    { href: '#schedule', label: t.nav_schedule },
    { href: '#carousel', label: t.nav_services },
    { href: '#pastor',   label: t.pastor_title },
    { href: '#youtube',  label: 'YouTube' },
    { href: '#location', label: t.nav_location },
  ];

  return (
    <>
      <div
        onClick={onClose}
        className="fixed inset-0 z-40"
        style={{
          background: 'var(--surface-overlay)',
          backdropFilter: 'blur(4px)',
          opacity: open ? 1 : 0,
          pointerEvents: open ? 'auto' : 'none',
          transition: 'opacity var(--dur-slow) var(--ease-default)',
        }}
      />
      <div
        className="drawer drawer-left"
        style={{
          maxWidth: 320,
          background: 'var(--navy-dark)',
          borderRight: '1px solid rgba(255,255,255,.08)',
          transform: open ? 'translateX(0)' : 'translateX(-100%)',
          transition: 'transform var(--dur-slow) var(--ease-default)',
          animation: 'none',
          display: 'flex', flexDirection: 'column', overflowY: 'auto',
        }}
      >
        <div style={{
          display: 'flex', alignItems: 'center', justifyContent: 'space-between',
          padding: '20px 22px', borderBottom: '1px solid var(--border-nav)',
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 11 }}>
            <div style={{ width: 34, height: 34, borderRadius: '50%', overflow: 'hidden', border: '1.5px solid var(--gold)' }}>
              <LutherRose size={34}/>
            </div>
            <div>
              <p className="font-display" style={{ fontSize: 13, fontWeight: 800, color: '#fff', letterSpacing: '-0.02em' }}>KKKT DMP</p>
              <span className="font-mono" style={{ display: 'block', fontSize: 9, color: 'var(--gold)', fontWeight: 700, letterSpacing: '0.16em', textTransform: 'uppercase' }}>Yombo</span>
            </div>
          </div>
          <button onClick={onClose} className="btn btn-ghost-inverse btn-icon btn-sm" style={{ borderRadius: 8, fontSize: 18 }} aria-label="Close menu">×</button>
        </div>

        <nav style={{ padding: '16px 10px', flex: 1 }}>
          {navLinks.map(({ href, label }, i) => (
            <a
              key={href} href={href} onClick={onClose}
              style={{
                display: 'flex', alignItems: 'baseline', gap: 14,
                padding: '13px 14px', textDecoration: 'none',
                borderBottom: '1px solid rgba(255,255,255,0.06)',
              }}
            >
              <span className="font-mono" style={{ fontSize: 10, color: 'var(--gold)', fontWeight: 700 }}>
                {String(i + 1).padStart(2, '0')}
              </span>
              <span className="font-display" style={{ fontSize: 17, fontWeight: 700, color: '#fff', letterSpacing: '-0.01em' }}>
                {label}
              </span>
            </a>
          ))}
        </nav>

        <div style={{ padding: '16px 18px 34px', borderTop: '1px solid var(--border-nav)' }}>
          <div className="tabs-pill" style={{ marginBottom: 12 }}>
            {['en', 'sw'].map(l => (
              <button
                key={l}
                onClick={() => switchLang(l)}
                className={`tab-pill${lang === l ? ' active' : ''}`}
                style={{ flex: 1, textAlign: 'center', letterSpacing: '0.06em', fontSize: 12 }}
              >
                {l === 'en' ? 'English' : 'Kiswahili'}
              </button>
            ))}
          </div>
          <Link href={authed ? '/dashboard' : '/auth/login'} onClick={onClose} className="btn btn-primary btn-lg" style={{ width: '100%', borderRadius: 99 }}>
            {authed ? t.go_portal : t.login}
          </Link>

                    <InstallButton lang={lang} style={{ marginTop: 10 }} />
        </div>
      </div>
    </>
  );
}

// ── Hero ──────────────────────────────────────────────────────────────────────
/**
 * Full-bleed photograph, words anchored to the bottom over a scrim.
 *
 * ⚠ `bg` IS THE PAGE HERE, not a texture behind it. It is shown at full
 *   strength; readability comes from the gradient below it, which is opaque
 *   where the words are and clear where the photograph should be seen.
 */





// ── Hero ──────────────────────────────────────────────────────────────────────
/**
 * Posters are never cropped.
 *
 * Each slide image is drawn twice:
 *   1. a blurred, darkened copy with `cover`, filling the whole hero, so there
 *      are never empty bars;
 *   2. the real image with `contain`, so no part of it is cut off.
 *
 * On mobile the poster gets its own area between the topbar and the text
 * block. The text block's height is measured so the two never overlap.
 * On desktop the poster fills the hero and the text sits over the scrim.
 *
 * `posterOnly` slides skip the tag, title and subtitle, because the image
 * already carries them. Buttons, countdown and social handles still show.
 */


// ── Desktop hero: whole posters, 2–3 across ──────────────────────────────────
function HeroPosters({ slides }) {
  const [vw, setVw] = useState(1280);
  const [pos, setPos] = useState(0);
  const [hover, setHover] = useState(false);

  useEffect(() => {
    const on = () => setVw(window.innerWidth);
    on();
    window.addEventListener('resize', on);
    return () => window.removeEventListener('resize', on);
  }, []);

  const perView = Math.min(vw >= 1280 ? 3 : 2, slides.length);
  const maxPos = slides.length - perView;
  const current = Math.min(pos, maxPos);
  const gap = 20;

  const move = (step) => setPos(current + step > maxPos ? 0 : current + step < 0 ? maxPos : current + step);

  // Auto-advance, paused while the mouse is over the posters.
  useEffect(() => {
    if (maxPos <= 0 || hover) return undefined;
    const t = setInterval(() => setPos(p => (p >= maxPos ? 0 : p + 1)), 7000);
    return () => clearInterval(t);
  }, [maxPos, hover]);

  const arrow = { width: 44, height: 44, borderRadius: '50%', border: '1px solid rgba(255,255,255,0.3)', background: 'transparent', color: '#fff', fontSize: 20, cursor: 'pointer' };

  return (
    <section id="home" style={{ background: 'var(--navy-dark)', padding: '88px clamp(28px,5vw,72px) 32px' }}
      onMouseEnter={() => setHover(true)} onMouseLeave={() => setHover(false)}>
      <div style={{ overflow: 'hidden' }}>
        <div style={{ display: 'flex', gap, transition: 'transform 0.6s ease',
          transform: `translateX(calc(${-current} * (100% + ${gap}px) / ${perView}))` }}>
          {slides.map((s) => (
            <div key={s.id} style={{ flex: `0 0 calc((100% - ${(perView - 1) * gap}px) / ${perView})`, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 14 }}>
              <img src={s.bg} alt={s.titleLines.join(' ')}
                style={{ width: '100%', height: 'min(72vh, 640px)', objectFit: 'contain' }} />
              {!s.posterOnly && (
                <p className="font-display" style={{ fontSize: 18, fontWeight: 700, textAlign: 'center' }}>
                  {s.titleLines.join(' ')}
                </p>
              )}
              {s.cta && (s.cta.external
                ? <a href={s.cta.href} target="_blank" rel="noopener noreferrer" className="btn btn-primary" style={{ borderRadius: 99 }}>{s.cta.label}</a>
                : <Link href={s.cta.href} className="btn btn-primary" style={{ borderRadius: 99 }}>{s.cta.label}</Link>)}
            </div>
          ))}
        </div>
      </div>
      {maxPos > 0 && (
        <div style={{ display: 'flex', justifyContent: 'center', gap: 12, marginTop: 24 }}>
          <button type="button" aria-label="Previous" style={arrow} onClick={() => move(-1)}>‹</button>
          <button type="button" aria-label="Next" style={arrow} onClick={() => move(1)}>›</button>
        </div>
      )}
    </section>
  );
}


// ── Hero ──────────────────────────────────────────────────────────────────────
/**
 * MOBILE: posters are never cropped.
 * DESKTOP: the former look, a full-width `cover` photograph under a scrim.
 *
 * On mobile each slide image is drawn twice:
 *   1. a blurred, darkened copy with `cover`, filling the whole hero, so there
 *      are never empty bars;
 *   2. the real image with `contain`, so no part of it is cut off.
 *
 * On mobile the poster gets its own area between the topbar and the text
 * block. The text block's height is measured so the two never overlap.
 * On desktop the poster fills the hero and the text sits over the scrim.
 *
 * `posterOnly` slides skip the tag, title and subtitle, because the image
 * already carries them. Buttons, countdown and social handles still show.
 */
function HeroCarousel({ lang, isMob, dbSlides }) {
  const countdown = useEasterCountdown();
  const slides = buildHeroSlides(lang, countdown, dbSlides);
  const [active,  setActive]  = useState(0);
  const [drag,    setDrag]    = useState(null);
  const [animKey, setAnimKey] = useState(0);
  const autoRef = useRef(null);

  // Height of the text block, so the mobile poster area stops above it.
  const textRef = useRef(null);
  const [textH, setTextH] = useState(0);

  const resetAuto = useCallback(() => {
    if (autoRef.current) clearInterval(autoRef.current);
    if (slides.length < 2) return;
    autoRef.current = setInterval(() => {
      setActive(a => (a + 1) % slides.length);
      setAnimKey(k => k + 1);
    }, 7000);
  }, [slides.length]);

  useEffect(() => {
    resetAuto();
    return () => { if (autoRef.current) clearInterval(autoRef.current); };
  }, [resetAuto]);

  // Keep `active` valid if the slide list shrinks.
  useEffect(() => {
    if (slides.length > 0 && active >= slides.length) setActive(0);
  }, [slides.length, active]);

  useEffect(() => {
    const el = textRef.current;
    if (!el) return undefined;
    const measure = () => setTextH(el.offsetHeight);
    measure();
    if (typeof ResizeObserver === 'undefined') return undefined;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [animKey, active, isMob, lang, slides.length]);

  const goTo = (i) => {
    if (slides.length === 0) return;
    setActive(((i % slides.length) + slides.length) % slides.length);
    setAnimKey(k => k + 1);
    resetAuto();
  };

  const onDown = (e) => setDrag(e.clientX ?? e.touches?.[0]?.clientX ?? null);
  const onUp   = (e) => {
    if (drag === null) return;
    const x = e.clientX ?? e.changedTouches?.[0]?.clientX ?? 0;
    if (Math.abs(x - drag) > 40) goTo(active + (x < drag ? 1 : -1));
    setDrag(null);
  };

  // Nothing to show: a bare band, because .topbar sits over the hero.
  if (slides.length === 0) {
    return (
      <section id="home" style={{ minHeight: '46svh', background: 'var(--navy-dark)', position: 'relative' }}>
        <div style={{
          position: 'absolute', left: 0, top: 0, bottom: 0, width: 4,
          background: 'linear-gradient(to bottom, var(--gold), var(--gold-dark))',
        }}/>
      </section>
    );
  }

  if (!isMob) return <HeroPosters slides={slides} />;

  const s = slides[active] ?? slides[0];
  // Desktop keeps the former look (cover + words); poster-only hiding is mobile only.
  const showWords = !(isMob && s.posterOnly);

  return (
    <section
      id="home"
      style={{
        position: 'relative', minHeight: '100svh',
        background: 'var(--navy-dark)', overflow: 'hidden',
        display: 'flex', flexDirection: 'column', justifyContent: 'flex-end',
        cursor: 'grab',
      }}
      onMouseDown={onDown} onMouseUp={onUp}
      onTouchStart={onDown} onTouchEnd={onUp}
    >
      {isMob ? (
        <>
          {/* Mobile layer 1: blurred backdrop, fills the hero so there are never bars */}
          {slides.map((sl, i) => (
            <div
              key={`bg-${sl.id}`}
              aria-hidden="true"
              style={{
                position: 'absolute', inset: 0, pointerEvents: 'none',
                backgroundImage: sl.bg ? `url('${sl.bg}')` : undefined,
                backgroundSize: 'cover', backgroundPosition: 'center',
                filter: 'blur(28px) brightness(0.5) saturate(1.1)',
                transform: 'scale(1.2)',
                opacity: i === active ? 1 : 0,
                transition: 'opacity 1.1s ease',
              }}
            />
          ))}

          {/* Mobile layer 2: the full image, never cropped, above the text block */}
          <div style={{
            position: 'absolute', left: 0, right: 0, pointerEvents: 'none',
            top: 64,
            bottom: textH + 3,
            transition: 'bottom 0.3s ease',
          }}>
            {slides.map((sl, i) => sl.bg && (
              <img
                key={`fg-${sl.id}`}
                src={sl.bg}
                alt=""
                draggable={false}
                loading={i === 0 ? 'eager' : 'lazy'}
                decoding="async"
                fetchPriority={i === 0 ? 'high' : 'auto'}
                style={{
                  position: 'absolute', inset: 0, width: '100%', height: '100%',
                  objectFit: 'contain', objectPosition: 'center',
                  opacity: i === active ? 1 : 0,
                  transition: 'opacity 1.1s ease',
                  userSelect: 'none',
                }}
              />
            ))}
          </div>

          {/* Mobile scrim: only behind the text */}
          <div style={{
            position: 'absolute', left: 0, right: 0, bottom: 0, height: textH + 40, pointerEvents: 'none',
            background: 'linear-gradient(to top, rgba(6,13,26,0.97) 0%, rgba(6,13,26,0.9) 70%, transparent 100%)',
          }}/>
        </>
      ) : (
        <>
          {/* Desktop: the former look. Full-width cover photographs, crossfading */}
          {slides.map((sl, i) => (
            <div
              key={sl.id}
              style={{
                position: 'absolute', inset: 0,
                backgroundImage: sl.bg ? `url('${sl.bg}')` : undefined,
                backgroundSize: 'cover', backgroundPosition: 'center',
                opacity: i === active ? 1 : 0,
                transition: 'opacity 1.1s ease',
                transform: i === active ? 'scale(1.03)' : 'scale(1)',
                pointerEvents: 'none',
              }}
            />
          ))}

          {/* Desktop scrim: opaque where the words are, clear across the picture */}
          <div style={{
            position: 'absolute', inset: 0, pointerEvents: 'none',
            background: 'linear-gradient(to top, rgba(6,13,26,0.94) 0%, rgba(6,13,26,0.78) 26%, rgba(6,13,26,0.28) 58%, rgba(6,13,26,0.45) 100%)',
          }}/>
        </>
      )}

      <div style={{
        position: 'absolute', left: 0, top: 0, bottom: 0, width: 4,
        background: 'linear-gradient(to bottom, var(--gold), var(--gold-dark))',
      }}/>

      {/* Words, bottom-anchored */}
      <div
        ref={textRef}
        key={animKey}
        style={{
          position: 'relative', zIndex: 2, ...PAD(isMob),
          paddingBottom: isMob ? 28 : 68,
          paddingTop: isMob ? 16 : 120,
          animation: 'slide-up 0.7s ease both',
        }}
      >
        {showWords && (
          <>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 16 }}>
              <div style={{ width: 22, height: 22, borderRadius: '50%', overflow: 'hidden', border: '1.5px solid var(--gold)', flexShrink: 0 }}>
                <LutherRose size={22}/>
              </div>
              <span style={{ fontSize: 10, fontWeight: 800, letterSpacing: '0.18em', textTransform: 'uppercase', color: 'var(--gold)' }}>
                {s.tag}
              </span>
            </div>

            <h1 className="font-display" style={{
              fontSize: isMob ? 'clamp(2.2rem,10vw,3.2rem)' : 'clamp(3.6rem,7.5vw,6.6rem)',
              fontWeight: 800, lineHeight: 0.95, letterSpacing: '-0.04em',
              color: '#fff', marginBottom: isMob ? 14 : 20, maxWidth: '15ch',
              textShadow: '0 2px 24px rgba(0,0,0,0.35)',
            }}>
              {s.titleLines.map((line, i) => <span key={i} style={{ display: 'block' }}>{line}</span>)}
            </h1>

            <p style={{
              fontSize: isMob ? 14 : 17, lineHeight: 1.7, color: 'rgba(255,255,255,0.78)',
              maxWidth: '44ch', marginBottom: isMob ? 18 : 26,
            }}>{s.sub}</p>
          </>
        )}

        {/* Countdown */}
        {s.isEaster && s.countdown && (
          <div style={{
            display: 'flex', marginBottom: isMob ? 18 : 26, maxWidth: 400,
            borderTop: '1px solid rgba(255,255,255,0.2)',
            borderBottom: '1px solid rgba(255,255,255,0.2)',
          }}>
            {[
              { v: s.countdown.days,    l: lang === 'sw' ? 'Siku' : 'Days'  },
              { v: s.countdown.hours,   l: lang === 'sw' ? 'Saa'  : 'Hours' },
              { v: s.countdown.minutes, l: lang === 'sw' ? 'Dak'  : 'Mins'  },
              { v: s.countdown.seconds, l: lang === 'sw' ? 'Sek'  : 'Secs'  },
            ].map(({ v, l }, i) => (
              <div key={l} style={{
                flex: 1, padding: '11px 0', textAlign: 'center',
                borderLeft: i === 0 ? 'none' : '1px solid rgba(255,255,255,0.14)',
              }}>
                <p className="font-mono" style={{ fontSize: isMob ? '1.25rem' : '1.6rem', fontWeight: 800, color: 'var(--gold)', lineHeight: 1 }}>
                  {String(v).padStart(2, '0')}
                </p>
                <p className="font-mono" style={{ fontSize: 8.5, fontWeight: 700, letterSpacing: '0.14em', textTransform: 'uppercase', color: 'rgba(255,255,255,0.5)', marginTop: 5 }}>{l}</p>
              </div>
            ))}
          </div>
        )}

        {s.isDigital && (
          <div style={{ display: 'flex', gap: 16, marginBottom: isMob ? 16 : 24, flexWrap: 'wrap' }}>
            {[
              { icon: <YTIcon size={13}/>, label: '@KKKTDMPYOMBO', color: '#FF0000' },
              { icon: <IGIcon size={13}/>, label: '@kkktyombo',     color: '#E1306C' },
            ].map(({ icon, label, color }) => (
              <span key={label} className="font-mono" style={{
                display: 'inline-flex', alignItems: 'center', gap: 7,
                fontSize: 11, fontWeight: 700, color: 'rgba(255,255,255,0.85)',
              }}>
                <span style={{ color }}>{icon}</span>{label}
              </span>
            ))}
          </div>
        )}

        <div style={{ display: 'flex', alignItems: 'center', gap: isMob ? 16 : 22, flexWrap: 'wrap' }}>
          {s.cta && (s.cta.external
            ? <a href={s.cta.href} target="_blank" rel="noopener noreferrer" className="btn btn-primary btn-lg" style={{ borderRadius: 99, gap: 8 }}>
                {s.cta.label}<ArrowRight size={13}/>
              </a>
            : <Link href={s.cta.href} className="btn btn-primary btn-lg" style={{ borderRadius: 99, gap: 8 }}>
                {s.cta.label}<ArrowRight size={13}/>
              </Link>
          )}
          {s.ctaAlt && (s.ctaAlt.external
            ? <a href={s.ctaAlt.href} target="_blank" rel="noopener noreferrer" className="btn btn-ghost-inverse btn-lg" style={{ borderRadius: 99 }}>
                {s.ctaAlt.label}
              </a>
            : <Link href={s.ctaAlt.href} className="btn btn-ghost-inverse btn-lg" style={{ borderRadius: 99 }}>
                {s.ctaAlt.label}
              </Link>
          )}
        </div>
      </div>

      {/* Slide bars, flush to the bottom edge */}
      {slides.length > 1 && (
        <div style={{ position: 'relative', zIndex: 2, display: 'flex', gap: 2, width: '100%' }}>
          {slides.map((_, i) => (
            <button
              key={i}
              onClick={() => goTo(i)}
              aria-label={`Slide ${i + 1}`}
              aria-current={i === active}
              style={{
                flex: 1, height: 3, padding: 0, border: 'none', cursor: 'pointer',
                background: i === active ? 'var(--gold)' : 'rgba(255,255,255,0.22)',
                transition: 'background var(--dur-slow) var(--ease-default)',
              }}
            />
          ))}
        </div>
      )}
    </section>
  );
}



// ── Gallery mosaic ────────────────────────────────────────────────────────────
/**
 * Every photograph at once, edge to edge, the first one twice the size.
 *
 * ⚠ This replaced a carousel. A carousel shows one photograph and asks the
 *   visitor to believe in the others; with six uploaded, five of them were
 *   never seen. The parish's own pictures are the strongest thing this page
 *   has, so they are all on screen.
 */
function GalleryMosaic({ lang, slides, isMob }) {
  if (slides.length === 0) return null;
  const cols = isMob ? 2 : 4;

  return (
    <div style={{
      display: 'grid',
      gridTemplateColumns: `repeat(${cols}, 1fr)`,
      gridAutoRows: isMob ? '46vw' : '19vw',
      gap: 3,
    }}>
      {slides.map((s, i) => {
        const big = i === 0;
        const caption = lang === 'sw' ? s.captionSw : s.captionEn;
        return (
          <div
            key={i}
            style={{
              position: 'relative', overflow: 'hidden',
              gridColumn: big ? 'span 2' : 'span 1',
              gridRow: big ? 'span 2' : 'span 1',
              background: 'var(--navy)',
            }}
          >
            <img
              src={s.url}
              alt=""
              style={{
                width: '100%', height: '100%', objectFit: 'cover', display: 'block',
                transition: 'transform 0.9s ease',
              }}
              onMouseEnter={e => { e.currentTarget.style.transform = 'scale(1.05)'; }}
              onMouseLeave={e => { e.currentTarget.style.transform = 'scale(1)'; }}
            />
            <div style={{
              position: 'absolute', inset: 0, pointerEvents: 'none',
              background: 'linear-gradient(to top, rgba(6,13,26,0.86) 0%, rgba(6,13,26,0.18) 48%, transparent 72%)',
            }}/>
            {caption && (
              <div style={{ position: 'absolute', left: 0, right: 0, bottom: 0, padding: big ? '18px 20px' : '12px 14px', pointerEvents: 'none' }}>
                <span className="font-mono" style={{
                  display: 'block', fontSize: 9, fontWeight: 700, letterSpacing: '0.14em',
                  textTransform: 'uppercase', color: 'var(--gold)', marginBottom: 5,
                }}>
                  {String(i + 1).padStart(2, '0')}
                </span>
                <p className="font-display" style={{
                  fontSize: big ? (isMob ? '1.05rem' : '1.5rem') : (isMob ? '0.8rem' : '1rem'),
                  fontWeight: 700, color: '#fff', lineHeight: 1.25, letterSpacing: '-0.015em',
                }}>
                  {caption}
                </p>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

// ── Leadership tile ───────────────────────────────────────────────────────────
/** A portrait with the name written on it. */
function StaffTile({ member, lang, isMob, wide }) {
  const name = member.name ?? (lang === 'sw' ? member.nameSw : member.nameEn);
  const role = lang === 'sw' ? (member.roleSw ?? '') : (member.roleEn ?? '');
  const badge = lang === 'sw' ? (member.badgeSw ?? '') : (member.badgeEn ?? '');
  const alt = lang === 'sw' ? (member.altSw ?? member.roleSw ?? '') : (member.altEn ?? member.roleEn ?? '');

  return (
    <div style={{
      position: 'relative', overflow: 'hidden',
      aspectRatio: isMob ? '3/4' : (wide ? '4/5' : '3/4'),
      background: 'linear-gradient(160deg, var(--navy) 0%, var(--navy-dark) 100%)',
      gridColumn: wide && !isMob ? 'span 2' : 'span 1',
    }}>
      <img
        src={member.photo}
        alt={alt}
        style={{
          width: '100%', height: '100%', objectFit: 'cover', objectPosition: 'center top',
          display: 'block', transition: 'transform 0.9s ease',
        }}
        onMouseEnter={e => { e.currentTarget.style.transform = 'scale(1.04)'; }}
        onMouseLeave={e => { e.currentTarget.style.transform = 'scale(1)'; }}
        onError={e => {
          e.currentTarget.style.display = 'none';
          const sib = e.currentTarget.nextElementSibling;
          if (sib) sib.style.display = 'flex';
        }}
      />
      <div style={{ display: 'none', position: 'absolute', inset: 0, alignItems: 'center', justifyContent: 'center' }}>
        <svg width="64" height="64" viewBox="0 0 64 64" fill="none"><circle cx="32" cy="24" r="14" fill="rgba(196,154,42,0.25)"/><ellipse cx="32" cy="58" rx="22" ry="14" fill="rgba(196,154,42,0.12)"/></svg>
      </div>

      <div style={{
        position: 'absolute', inset: 0, pointerEvents: 'none',
        background: 'linear-gradient(to top, rgba(6,13,26,0.92) 0%, rgba(6,13,26,0.3) 45%, transparent 68%)',
      }}/>

      <div style={{ position: 'absolute', left: 0, right: 0, bottom: 0, padding: isMob ? '18px 16px' : '24px 22px' }}>
        {badge && (
          <span className="font-mono" style={{
            display: 'inline-block', fontSize: 9, fontWeight: 700, letterSpacing: '0.16em',
            textTransform: 'uppercase', color: 'var(--navy-dark)', background: 'var(--gold)',
            padding: '3px 8px', borderRadius: 2, marginBottom: 10,
          }}>{badge}</span>
        )}
        <h3 className="font-display" style={{
          fontSize: wide && !isMob ? 'clamp(1.5rem,2.2vw,2rem)' : (isMob ? '1.15rem' : '1.35rem'),
          fontWeight: 800, color: '#fff', lineHeight: 1.1, letterSpacing: '-0.025em', marginBottom: 6,
        }}>{name}</h3>
        <p className="font-mono" style={{
          fontSize: 10, fontWeight: 600, letterSpacing: '0.12em', textTransform: 'uppercase',
          color: 'rgba(255,255,255,0.6)',
        }}>{role}</p>
        {member.bio && wide && !isMob && (
          <p style={{ fontSize: 13, color: 'rgba(255,255,255,0.72)', lineHeight: 1.7, marginTop: 12, maxWidth: '42ch' }}>
            {member.bio}
          </p>
        )}
      </div>
    </div>
  );
}

// ── Video Card ────────────────────────────────────────────────────────────────
/** The 11-character YouTube ID, from the URL or from video.id. */
const getVideoId = (v) =>
  v.url?.match(/(?:v=|youtu\.be\/|shorts\/|live\/|embed\/)([\w-]{11})/)?.[1]
  ?? (/^[\w-]{11}$/.test(v.id) ? v.id : null);


  // ── Live banner: sits above the hero, only while a stream is live ─────────────
function LiveBanner({ live, lang, isMob }) {
  const sw = lang === 'sw';
  return (
    <section id="live" style={{ background: '#000', paddingTop: 64 }}>
      {/* paddingTop clears the fixed nav bar */}
      <div style={{
        position: 'relative', width: '100%', aspectRatio: '16/9',
        maxWidth: isMob ? undefined : 1280, margin: '0 auto',
      }}>
        <iframe
          key={live.videoId}
          src={`https://www.youtube-nocookie.com/embed/${encodeURIComponent(live.videoId)}?autoplay=1&mute=1&playsinline=1&rel=0`}
          title={live.title}
          allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
          allowFullScreen
          referrerPolicy="strict-origin-when-cross-origin"
          style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', border: 0 }}
        />
      </div>

      <div style={{
        ...PAD(isMob), paddingTop: 12, paddingBottom: 14,
        maxWidth: isMob ? undefined : 1280, margin: '0 auto',
        display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap',
      }}>
        <span className="font-mono" style={{
          display: 'inline-flex', alignItems: 'center', gap: 7,
          background: '#FF0000', color: '#fff', borderRadius: 3,
          padding: '3px 9px', fontSize: 10, fontWeight: 800,
          letterSpacing: '0.14em', textTransform: 'uppercase',
        }}>
          <span style={{ width: 6, height: 6, borderRadius: '50%', background: '#fff' }} />
          {sw ? 'Mubashara' : 'Live now'}
        </span>
        <span className="font-display" style={{ fontSize: isMob ? 14 : 16, fontWeight: 700, flex: 1, minWidth: 0 }}>
          {live.title}
        </span>
        {live.viewerCount > 0 && (
          <span className="font-mono" style={{ fontSize: 11, color: 'rgba(255,255,255,0.55)' }}>
            {fmt(live.viewerCount)} {sw ? 'wanaangalia' : 'watching'}
          </span>
        )}
      </div>
    </section>
  );
}

function VideoCard({ video, playing, onPlay, lang }) {
  const videoId = getVideoId(video);

  const play = () => {
    // No usable ID: open YouTube instead of showing a broken player.
    if (!videoId) { window.open(video.url, '_blank', 'noopener,noreferrer'); return; }
    onPlay();
  };




  return (
    <div>
      <div style={{ position: 'relative', aspectRatio: '16/9', background: 'var(--navy)', overflow: 'hidden', marginBottom: 12 }}>
        {playing && videoId ? (
          <iframe
            src={`https://www.youtube-nocookie.com/embed/${videoId}?autoplay=1&rel=0&playsinline=1`}
            title={video.title}
            allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; fullscreen"
            allowFullScreen
            referrerPolicy="strict-origin-when-cross-origin"
            style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', border: 0 }}
          />
        ) : (
          <button
            type="button"
            onClick={play}
            aria-label={`${lang === 'sw' ? 'Cheza' : 'Play'}: ${video.title}`}
            style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', border: 0, background: 'none', cursor: 'pointer', color: 'rgba(255,255,255,0.3)' }}
          >
            {video.thumbnail
              ? <img src={video.thumbnail} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}/>
              : <YTIcon size={34}/>}

            <span
              style={{
                position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center',
                background: 'rgba(6,13,26,0.15)', transition: 'background var(--dur-base)',
              }}
              onMouseEnter={e => { e.currentTarget.style.background = 'rgba(6,13,26,0.42)'; }}
              onMouseLeave={e => { e.currentTarget.style.background = 'rgba(6,13,26,0.15)'; }}
            >
              <span style={{ width: 44, height: 44, borderRadius: '50%', background: 'var(--gold)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                <svg width="14" height="14" viewBox="0 0 24 24" fill="var(--navy-dark)"><path d="M8 5v14l11-7z"/></svg>
              </span>
            </span>

            {video.duration && (
              <span className="font-mono" style={{ position: 'absolute', bottom: 7, right: 7, background: 'rgba(6,13,26,0.9)', color: '#fff', fontSize: 10, padding: '3px 6px', fontWeight: 600 }}>
                {parseDuration(video.duration)}
              </span>
            )}
          </button>
        )}
      </div>

      <a href={video.url} target="_blank" rel="noopener noreferrer" className="font-display" style={{
        fontSize: 14.5, fontWeight: 700, color: '#fff', textDecoration: 'none', lineHeight: 1.4, letterSpacing: '-0.01em', marginBottom: 6,
        display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden',
      }}>{video.title}</a>

      <div className="font-mono" style={{ display: 'flex', gap: 12, fontSize: 10, color: 'rgba(255,255,255,0.45)', fontWeight: 600, letterSpacing: '0.06em' }}>
        {video.viewCount != null && <span>{fmt(video.viewCount)} views</span>}
        {video.publishedAt && <span>{timeAgo(video.publishedAt)}</span>}
      </div>
    </div>
  );
}


function VideoSkeleton() {
  return (
    <div>
      <div className="skeleton" style={{ aspectRatio: '16/9', marginBottom: 12 }}/>
      <div className="skeleton" style={{ height: 13, marginBottom: 7 }}/>
      <div className="skeleton" style={{ height: 9, width: '45%' }}/>
    </div>
  );
}

// ── Main Page ─────────────────────────────────────────────────────────────────
export default function LandingPage() {
  const [lang,       setLang]       = useState('sw');
  const [authed,     setAuthed]     = useState(false);
  const [navSolid,   setNavSolid]   = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [playingId, setPlayingId] = useState(null);
  const isMob = useIsMobile();
  const { videos, loading: ytLoading, error: ytError } = useYouTubeVideos();
  const { db } = useSiteContent();

  // Merge translations
  const tBase = T[lang];
  const tDB   = db[lang === 'en' ? 'translations_en' : 'translations_sw'] ?? {};
  const t     = { ...tBase, ...tDB };

  // Live data. Every one of these is whatever site_content holds and nothing
  // else; a section whose list is empty is not drawn (BSS-KKKT-2026-055).
  const arr = (v) => (Array.isArray(v) ? v : []);
  const schedule      = buildSchedule(arr(db.schedule));
  // Weekly / festive switch. Until the visitor picks one, festive is shown
  // while there are upcoming dated services. With none left, the buttons go
  // away and the weekly list shows on its own.
  const [picked, setPicked] = useState(null);
  const festive = schedule.filter(s => s.date);
  const weekly  = schedule.filter(s => !s.date);
  const view = festive.length === 0 ? 'weekly'
             : weekly.length === 0  ? 'festive'
             : (picked ?? 'festive');
  const shown = view === 'festive' ? festive : weekly;
  const pastorHours   = arr(db.pastor_hours);
  const gallerySlides = arr(db.gallery_slides);
  const dbHeroSlides  = arr(db.hero_slides);

  // ⚠ The pastor's card used to have t.pastor_name injected into it here,
  //   because DEFAULT_STAFF carried `name: null` for row 0. With the defaults
  //   gone the name comes from the row's own nameEn/nameSw like everybody
  //   else's — which is also why the editor's Leadership block must have a
  //   name typed into it.
  const staffCards = arr(db.staff);

  useEffect(() => {
    setAuthed(isAuthenticated());

    /**
     * ⚠ ?lang= WINS, AND IS NOT SAVED (BSS-KKKT-2026-055).
     *
     * The content editor frames this page to show what a block looks like
     * live, and needs it in the language being edited. It cannot steer that
     * through localStorage: the frame is same-origin, so 'church_lang' is the
     * very key hooks/useAuth.jsx reads — writing it would change the
     * dashboard's own language behind the user's back.
     *
     * So the query parameter is honoured and deliberately NOT written back.
     * Clicking the EN/SW buttons still saves, because that is a person
     * choosing.
     */
    // ⚠ if/else, not an early return: everything below this — including the
    //   scroll listener that gives the nav its background — has to run either
    //   way. A `return` here left /?lang=sw with a permanently transparent nav.
    const asked = new URLSearchParams(window.location.search).get('lang');
    if (asked === 'en' || asked === 'sw') {
      setLang(asked);
    } else {
      const saved = localStorage.getItem('church_lang');
      if (saved === 'en' || saved === 'sw') setLang(saved);
    }
    const onScroll = () => setNavSolid(window.scrollY > 60);
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  const live=useLive();

  const switchLang = (l) => { setLang(l); localStorage.setItem('church_lang', l); };

  const [schRef,  schVis]  = useReveal();
  const [carRef,  carVis]  = useReveal();
  const [pastRef, pastVis] = useReveal();
  const [ytRef,   ytVis]   = useReveal();
  const [mapRef,  mapVis]  = useReveal();
  const [porRef,  porVis]  = useReveal();

  /**
   * Section numbers, counted over the sections actually drawn.
   *
   * ⚠ Not hardcoded. A parish with no gallery would otherwise read 01 Ratiba,
   *   03 Viongozi — a gap a visitor can only read as something missing.
   */
  const drawn = [
    schedule.length      > 0 && 'schedule',
    gallerySlides.length > 0 && 'carousel',
    (staffCards.length > 0 || pastorHours.length > 0) && 'pastor',
    'youtube',
    'location',
  ].filter(Boolean);
  const num = (key) => String(drawn.indexOf(key) + 1).padStart(2, '0');

  const band = isMob ? '56px 0' : 'clamp(64px, 6.5vw, 96px) 0';
  const reveal = (vis) => ({
    opacity: vis ? 1 : 0,
    transform: vis ? 'none' : 'translateY(20px)',
    transition: 'opacity 0.7s ease, transform 0.7s ease',
  });

  /** Three letters of the day, for the schedule's date block. */
  const dayShort = (key) => String(t.days?.[key] ?? '').slice(0, 3).toUpperCase();

  return (
    <div style={{ fontFamily: "'Inter', system-ui, sans-serif", background: 'var(--navy-dark)', color: '#fff', minHeight: '100vh', overflowX: 'hidden' }}>
      <style>{`
        *  { box-sizing: border-box; margin: 0; padding: 0; }
        section { scroll-margin-top: 64px; }
        ::-webkit-scrollbar { width: 5px; }
        ::-webkit-scrollbar-thumb { background: var(--gold-dark); border-radius: 99px; }
        @media (prefers-reduced-motion: reduce) {
          *, *::before, *::after { animation-duration: .01ms !important; transition-duration: .01ms !important; }
        }
      `}</style>

      <MobileDrawer open={drawerOpen} onClose={() => setDrawerOpen(false)} lang={lang} switchLang={switchLang} authed={authed} t={t}/>

      {/* ══ NAV ══════════════════════════════════════════════════════════════ */}
      <nav
        className="topbar"
        style={{
          background: navSolid ? 'rgba(6,13,26,0.94)' : 'transparent',
          borderBottom: navSolid ? '1px solid rgba(255,255,255,0.1)' : '1px solid transparent',
          backdropFilter: navSolid ? 'blur(14px)' : 'none',
          boxShadow: 'none',
          transition: 'background var(--dur-slow), border-color var(--dur-slow)',
          padding: isMob ? '0 18px' : '0 clamp(28px, 5vw, 72px)',
          gap: 16,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 11, flex: 1, minWidth: 0 }}>
          <div style={{ width: 34, height: 34, borderRadius: '50%', overflow: 'hidden', border: '1.5px solid var(--gold)', flexShrink: 0 }}>
            <LutherRose size={34}/>
          </div>
          <div style={{ minWidth: 0 }}>
            <p className="font-display" style={{ fontSize: 14, fontWeight: 800, color: '#fff', letterSpacing: '-0.02em', lineHeight: 1.1 }}>KKKT DMP</p>
            <span className="font-mono" style={{ display: 'block', fontSize: 9, fontWeight: 700, letterSpacing: '0.18em', textTransform: 'uppercase', color: 'var(--gold)' }}>Yombo</span>
          </div>
        </div>

        {!isMob && (
          <div style={{ display: 'flex', alignItems: 'center', gap: 26 }}>
            {[
              ['#schedule', t.nav_schedule],
              ['#carousel', t.nav_services],
              ['#pastor',   t.pastor_title.split(' ').slice(-2).join(' ')],
              ['#youtube',  'YouTube'],
              ['#location', t.nav_location],
            ].map(([href, label]) => (
              <a
                key={href} href={href}
                style={{
                  fontSize: 12.5, fontWeight: 600, color: 'rgba(255,255,255,0.7)',
                  textDecoration: 'none', paddingBottom: 3, borderBottom: '2px solid transparent',
                  transition: 'color var(--dur-fast), border-color var(--dur-fast)',
                }}
                onMouseEnter={e => { e.currentTarget.style.color = '#fff'; e.currentTarget.style.borderBottomColor = 'var(--gold)'; }}
                onMouseLeave={e => { e.currentTarget.style.color = 'rgba(255,255,255,0.7)'; e.currentTarget.style.borderBottomColor = 'transparent'; }}
              >{label}</a>
            ))}
          </div>
        )}

        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexShrink: 0 }}>
          {!isMob && (
            <div style={{ display: 'flex', gap: 2 }}>
              {[
                { href: 'https://www.youtube.com/@KKKTDMPYOMBO', icon: <YTIcon size={14}/>, color: '#FF0000' },
                { href: 'https://www.instagram.com/kkktyombo/',  icon: <IGIcon size={14}/>, color: '#E1306C' },
              ].map(({ href, icon, color }) => (
                <a
                  key={href} href={href} target="_blank" rel="noopener noreferrer"
                  style={{
                    width: 32, height: 32, borderRadius: '50%', color: 'rgba(255,255,255,0.6)',
                    display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
                    transition: 'color var(--dur-fast)',
                  }}
                  onMouseEnter={e => { e.currentTarget.style.color = color; }}
                  onMouseLeave={e => { e.currentTarget.style.color = 'rgba(255,255,255,0.6)'; }}
                >{icon}</a>
              ))}
            </div>
          )}

          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            {['en', 'sw'].map((l, i) => (
              <span key={l} style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                {i === 1 && <span style={{ width: 1, height: 11, background: 'rgba(255,255,255,0.25)' }} />}
                <button
                  onClick={() => switchLang(l)}
                  className="font-mono"
                  style={{
                    background: 'none', border: 'none', cursor: 'pointer',
                    fontSize: 11, fontWeight: 700, letterSpacing: '0.1em', textTransform: 'uppercase',
                    color: lang === l ? '#fff' : 'rgba(255,255,255,0.45)',
                    borderBottom: lang === l ? '2px solid var(--gold)' : '2px solid transparent',
                    // All four sides, never the shorthand beside one of them.
                    paddingTop: 0, paddingLeft: 0, paddingRight: 0, paddingBottom: 2,
                  }}
                >{l}</button>
              </span>
            ))}
          </div>

          {!isMob && (
            <Link href={authed ? '/dashboard' : '/auth/login'} className="btn btn-primary btn-sm" style={{ borderRadius: 99, fontWeight: 700, marginLeft: 6 }}>
              {authed ? t.go_portal : t.login}
            </Link>
          )}

          {isMob && (
            <button
              onClick={() => setDrawerOpen(true)}
              aria-label="Menu"
              style={{
                width: 38, height: 38, borderRadius: 9, border: '1px solid rgba(255,255,255,0.22)',
                background: 'transparent', cursor: 'pointer',
                display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 4,
              }}
            >
              {[0,1,2].map(i => <span key={i} style={{ width: 15, height: 1.5, borderRadius: 99, background: '#fff', display: 'block' }}/>)}
            </button>
          )}
        </div>
      </nav>
{/* ══ LIVE — above the hero, only while streaming ══ */}
{live && <LiveBanner live={live} lang={lang} isMob={isMob} />}

{/* ══ HERO ══ */}
<HeroCarousel lang={lang} isMob={isMob} dbSlides={dbHeroSlides}/>

      {/* ══ SCHEDULE — a dense dated list, like a what's-on panel ═══════════ */}
      {schedule.length > 0 && (
      <section id="schedule" style={{ background: 'var(--navy)', padding: band }}>
        <div ref={schRef} style={{ ...PAD(isMob), ...reveal(schVis) }}>
          <div style={{
            display: 'grid', gridTemplateColumns: isMob ? '1fr' : '0.75fr 1.25fr',
            gap: isMob ? 28 : 56, alignItems: 'start',
          }}>
            <div>
              <Eyebrow n={num('schedule')}>{t.nav_schedule}</Eyebrow>
              <Display>{view === 'festive'
                ? (lang === 'sw' ? 'Ratiba ya Sikukuu' : 'Festive Timetable')
                : t.schedule_title}</Display>
              <Rule style={{ margin: '16px 0 18px' }} />
              <p style={{ fontSize: isMob ? 14 : 15.5, color: 'rgba(255,255,255,0.6)', lineHeight: 1.8, maxWidth: '38ch' }}>
                {view === 'festive'
                  ? (lang === 'sw' ? 'Ibada za msimu huu wa sikukuu.' : 'Services for this festive season.')
                  : t.schedule_sub}
              </p>
              <p className="font-mono" style={{ fontSize: 10.5, color: 'rgba(255,255,255,0.38)', fontStyle: 'italic', lineHeight: 1.7, marginTop: 16 }}>
                * {t.schedule_note}
              </p>
            </div>

            <div>
              {festive.length > 0 && weekly.length > 0 && (
                <div className="tabs-pill" style={{ marginBottom: 14 }}>
                  {[
                    ['festive', lang === 'sw' ? 'Sikukuu' : 'Festive'],
                    ['weekly',  lang === 'sw' ? 'Kila Wiki' : 'Weekly'],
                  ].map(([key, label]) => (
                    <button
                      key={key}
                      type="button"
                      onClick={() => setPicked(key)}
                      aria-pressed={view === key}
                      className={`tab-pill${view === key ? ' active' : ''}`}
                      style={{ flex: 1, textAlign: 'center', fontSize: 12 }}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              )}
              {shown.map((s, i) => (
                <div
                  key={`${view}-${i}`}
                  style={{
                    display: 'flex', alignItems: 'center', gap: isMob ? 14 : 20,
                    padding: isMob ? '12px 0' : '14px 0',
                    borderBottom: '1px solid rgba(255,255,255,0.09)',
                    opacity: schVis ? 1 : 0,
                    transform: schVis ? 'none' : 'translateX(-10px)',
                    transition: `opacity 0.45s ease ${i * 55}ms, transform 0.45s ease ${i * 55}ms`,
                  }}
                >
                  {/* Date block */}
                  <div style={{
                    flexShrink: 0, width: isMob ? 58 : 66, textAlign: 'center',
                    padding: isMob ? '8px 4px' : '10px 6px', borderRadius: 3,
                    border: `1px solid ${s.highlight ? 'var(--gold)' : 'rgba(255,255,255,0.16)'}`,
                    background: s.highlight ? 'rgba(196,154,42,0.14)' : 'transparent',
                  }}>
                    <p className="font-mono" style={{
                      fontSize: 9.5, fontWeight: 700, letterSpacing: '0.1em',
                      color: s.highlight ? 'var(--gold)' : 'rgba(255,255,255,0.5)', marginBottom: 2,
                    }}>{s.date ? shortDate(s.date, lang) : dayShort(s.dayKey)}</p>
                    <p className="font-mono" style={{
                      fontSize: isMob ? 11 : 12, fontWeight: 800, color: '#fff', lineHeight: 1.1, whiteSpace: 'nowrap',
                    }}>{toSwahiliTime(s.time || s.timeSw).split(' ')[0]}</p>
                  </div>

                  <div style={{ flex: 1, minWidth: 0 }}>
                    <p className="font-display" style={{
                      fontSize: isMob ? '1rem' : '1.2rem', fontWeight: 700, color: '#fff',
                      letterSpacing: '-0.02em', lineHeight: 1.3,
                    }}>
                      {lang === 'sw' ? s.serviceSw : s.serviceEn}
                    </p>
                    <p className="font-mono" style={{ fontSize: 10.5, color: 'rgba(255,255,255,0.45)', marginTop: 4, letterSpacing: '0.06em' }}>
                      {t.days[s.dayKey]} · {toSwahiliTime(s.time || s.timeSw)}
                    </p>
                  </div>

                  {s.highlight && (
                    <span className="font-mono" style={{
                      flexShrink: 0, fontSize: 8.5, fontWeight: 700, letterSpacing: '0.14em',
                      textTransform: 'uppercase', color: 'var(--navy-dark)', background: 'var(--gold)',
                      padding: '3px 7px', borderRadius: 2,
                    }}>
                      {lang === 'sw' ? 'Kuu' : 'Main'}
                    </span>
                  )}
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>
      )}

      {/* ══ GALLERY — full bleed, every photo at once ═══════════════════════ */}
      {/* ⚠ Not drawn when the block is empty (BSS-KKKT-2026-055). */}
      {gallerySlides.length > 0 && (
      <section id="carousel" style={{ background: 'var(--navy-dark)', paddingTop: isMob ? 52 : 80 }}>
        <div ref={carRef} style={reveal(carVis)}>
          <div style={{ ...PAD(isMob), marginBottom: isMob ? 26 : 38, maxWidth: 680 }}>
            <Eyebrow n={num('carousel')}>{t.nav_services}</Eyebrow>
            <Display>{t.carousel_title}</Display>
            <Rule style={{ margin: '16px 0 18px' }} />
            <p style={{ fontSize: isMob ? 14 : 15.5, color: 'rgba(255,255,255,0.6)', lineHeight: 1.8 }}>
              {t.carousel_sub}
            </p>
          </div>
          <GalleryMosaic lang={lang} slides={gallerySlides} isMob={isMob}/>
        </div>
      </section>
      )}

      {/* ══ LEADERSHIP ═══════════════════════════════════════════════════════ */}
      {/* Holds the tiles (staff), the bio (a translation key) and the office
          hours (pastor_hours). Drawn while either block has rows. */}
      {(staffCards.length > 0 || pastorHours.length > 0) && (
      <section id="pastor" style={{ background: 'var(--navy-dark)', paddingTop: isMob ? 56 : 88 }}>
        <div ref={pastRef} style={reveal(pastVis)}>
          <div style={{ ...PAD(isMob), marginBottom: isMob ? 26 : 38, maxWidth: 680 }}>
            <Eyebrow n={num('pastor')}>{lang === 'sw' ? 'Viongozi' : 'Leadership'}</Eyebrow>
            <Display>{t.pastor_title}</Display>
            <Rule style={{ margin: '16px 0 18px' }} />
            <p style={{ fontSize: isMob ? 14 : 15.5, color: 'rgba(255,255,255,0.6)', lineHeight: 1.8 }}>
              {lang === 'sw' ? 'Viongozi wetu wa kiroho walioteuliwa kutumika.' : 'Our dedicated spiritual leaders called to serve.'}
            </p>
          </div>

          {staffCards.length > 0 && (
            <div style={{
              display: 'grid',
              gridTemplateColumns: isMob ? '1fr' : `repeat(${Math.min(Math.max(staffCards.length, 2), 4)}, 1fr)`,
              gap: 3,
            }}>
              {staffCards.map((member, idx) => (
                <StaffTile
                  key={idx}
                  member={member}
                  lang={lang}
                  isMob={isMob}
                  wide={Boolean(member.featured) && staffCards.length > 2}
                />
              ))}
            </div>
          )}

          {/* The one light band — bio and office hours */}
          <div style={{ background: 'var(--surface-page)', color: 'var(--text-primary)', padding: band, marginTop: staffCards.length > 0 ? 0 : 0 }}>
            <div style={{
              ...PAD(isMob), display: 'grid',
              gridTemplateColumns: isMob ? '1fr' : '1fr 1fr',
              gap: isMob ? 36 : 64, alignItems: 'start',
            }}>
              <div>
                <Eyebrow light={false}>{lang === 'sw' ? 'Kuhusu Mchungaji' : 'About the Pastor'}</Eyebrow>
                <p style={{ fontSize: isMob ? 15 : 17, color: 'var(--text-primary)', lineHeight: 1.85, marginBottom: 24, maxWidth: '42ch' }}>
                  {t.pastor_bio}
                </p>
                <Link href="/auth/register" className="btn btn-primary" style={{ borderRadius: 99, gap: 8 }}>
                  {t.pastor_meet}<ArrowRight size={12}/>
                </Link>
              </div>

              {pastorHours.length > 0 && (
                <div>
                  <Eyebrow light={false}>{t.pastor_hours_title}</Eyebrow>
                  <div style={{ borderTop: '1px solid var(--border-default)' }}>
                    {pastorHours.map((h, i) => (
                      <div key={i} style={{
                        display: 'flex', alignItems: 'baseline', justifyContent: 'space-between',
                        gap: 16, padding: '13px 0', borderBottom: '1px solid var(--border-subtle)',
                      }}>
                        <span style={{ fontSize: 14, fontWeight: 700, color: 'var(--navy)' }}>{t.days[h.dayKey]}</span>
                        <span className="font-mono" style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-secondary)', whiteSpace: 'nowrap' }}>
                          {toSwahiliTime(h.timeEn || h.timeSw)}
                        </span>
                      </div>
                    ))}
                  </div>
                  <p style={{ fontSize: 11, color: 'var(--text-tertiary)', fontStyle: 'italic', lineHeight: 1.7, marginTop: 12 }}>
                    * {t.pastor_hours_note}
                  </p>
                </div>
              )}
            </div>
          </div>
        </div>
      </section>
      )}

      {/* ══ YOUTUBE ══════════════════════════════════════════════════════════ */}
      <section id="youtube" style={{ background: 'var(--navy-dark)', padding: band }}>
        <div ref={ytRef} style={{ ...PAD(isMob), ...reveal(ytVis) }}>
          <div style={{
            display: 'flex', alignItems: isMob ? 'flex-start' : 'flex-end', justifyContent: 'space-between',
            flexDirection: isMob ? 'column' : 'row', gap: 22, marginBottom: isMob ? 28 : 40,
          }}>
            <div style={{ maxWidth: 560 }}>
              <Eyebrow n={num('youtube')}>{lang === 'sw' ? 'Chaneli Mpya' : 'New Channel'}</Eyebrow>
              <Display>{t.youtube_title}</Display>
              <Rule style={{ margin: '16px 0 18px' }} />
              <p style={{ fontSize: isMob ? 14 : 15.5, color: 'rgba(255,255,255,0.6)', lineHeight: 1.8, maxWidth: '44ch' }}>
                {t.youtube_sub}
              </p>
            </div>
            <a href="https://www.youtube.com/@KKKTDMPYOMBO" target="_blank" rel="noopener noreferrer"
               className="btn btn-lg" style={{ background: '#FF0000', borderColor: '#FF0000', color: '#fff', borderRadius: 99, gap: 8, flexShrink: 0 }}>
              <YTIcon size={15}/>{t.youtube_cta}
            </a>
          </div>

          {ytLoading ? (
            <div style={{ display: 'grid', gridTemplateColumns: isMob ? '1fr' : 'repeat(auto-fill,minmax(260px,1fr))', gap: isMob ? 24 : 26 }}>
              {[1,2,3,4].map(i => <VideoSkeleton key={i}/>)}
            </div>
          ) : ytError || videos.length === 0 ? (
            <div style={{ textAlign: 'center', padding: isMob ? '44px 20px' : '64px 40px', border: '1px dashed rgba(255,255,255,0.18)' }}>
              <div style={{ color: '#FF0000', marginBottom: 14, display: 'flex', justifyContent: 'center' }}><YTIcon size={28}/></div>
              <p className="font-display" style={{ fontSize: '1.05rem', fontWeight: 700, color: '#fff', marginBottom: 16, letterSpacing: '-0.015em' }}>
                {t.youtube_empty}
              </p>
              <a href="https://www.youtube.com/@KKKTDMPYOMBO" target="_blank" rel="noopener noreferrer"
                 className="font-mono" style={{ fontSize: 12, fontWeight: 700, color: '#fff', textDecoration: 'none', borderBottom: '2px solid var(--gold)', paddingBottom: 2 }}>
                @KKKTDMPYOMBO
              </a>
            </div>
          ) : (
            <div style={{ display: 'grid', gridTemplateColumns: isMob ? '1fr' : 'repeat(auto-fill,minmax(260px,1fr))', gap: isMob ? 24 : 26 }}>
             {videos.map((v) => (
  <VideoCard
    key={v.id}
    video={v}
    lang={lang}
    playing={playingId === v.id}
    onPlay={() => setPlayingId(v.id)}
  />
))}
            </div>
          )}
        </div>
      </section>

      {/* ══ LOCATION — map to the edge ═══════════════════════════════════════ */}
      <section id="location" style={{ background: 'var(--navy)' }}>
        <div ref={mapRef} style={reveal(mapVis)}>
          <div style={{
            display: 'grid', gridTemplateColumns: isMob ? '1fr' : '0.85fr 1.15fr',
            alignItems: 'stretch', minHeight: isMob ? undefined : 460,
          }}>
            <div style={{ padding: isMob ? '52px 22px' : 'clamp(56px,6vw,88px) clamp(28px,5vw,72px)', display: 'flex', flexDirection: 'column', justifyContent: 'center' }}>
              <Eyebrow n={num('location')}>{t.nav_location}</Eyebrow>
              <Display>{t.map_title}</Display>
              <Rule style={{ margin: '16px 0 18px' }} />
              <p style={{ fontSize: isMob ? 14 : 15.5, color: 'rgba(255,255,255,0.6)', lineHeight: 1.8, marginBottom: 24, maxWidth: '34ch' }}>
                {t.map_sub}
              </p>
              <div style={{ display: 'flex', gap: 12, alignItems: 'flex-start', paddingTop: 20, borderTop: '1px solid rgba(255,255,255,0.14)' }}>
                <span style={{ color: 'var(--gold)', flexShrink: 0, marginTop: 2 }}><MapPin size={16}/></span>
                <p style={{ fontSize: 13.5, color: 'rgba(255,255,255,0.78)', lineHeight: 1.75 }}>{t.map_address}</p>
              </div>
            </div>

            <div style={{ minHeight: isMob ? 320 : undefined }}>
              <iframe
                src="https://www.google.com/maps/embed?pb=!1m14!1m8!1m3!1d70476.635097538!2d39.2377202!3d-6.864696!3m2!1i1024!2i768!4f13.1!3m3!1m2!1s0x185c4a001f086fdb%3A0x8bf3060642c53afa!2sKanisa%20La%20Kiinjili%20La%20Kilutheri%20Ushirika%20Wa%20Yombo!5e1!3m2!1sen!2stz!4v1775278389841!5m2!1sen!2stz"
                width="100%" height="100%"
                style={{ border: 0, display: 'block', minHeight: isMob ? 320 : 460 }}
                allowFullScreen loading="lazy"
                referrerPolicy="no-referrer-when-downgrade"
                title="KKKT DMP Yombo"
              />
            </div>
          </div>
        </div>
      </section>

      {/* ══ PORTAL CTA ═══════════════════════════════════════════════════════ */}
      <section style={{ background: 'var(--navy-dark)', padding: isMob ? '64px 0' : 'clamp(80px,8vw,120px) 0', position: 'relative', overflow: 'hidden' }}>
        <div style={{
          position: 'absolute', inset: 0, pointerEvents: 'none',
          background: 'radial-gradient(60% 70% at 50% 0%, rgba(196,154,42,0.16), transparent 70%)',
        }}/>
        <div ref={porRef} style={{ ...PAD(isMob), textAlign: 'center', position: 'relative', zIndex: 1, ...reveal(porVis) }}>
          <div style={{ display: 'flex', justifyContent: 'center', marginBottom: 22 }}>
            <div style={{ width: 54, height: 54, borderRadius: '50%', overflow: 'hidden', border: '1.5px solid var(--gold)' }}>
              <LutherRose size={54}/>
            </div>
          </div>

          <h2 className="font-display" style={{
            fontSize: isMob ? 'clamp(1.9rem,8vw,2.4rem)' : 'clamp(2.4rem,4.4vw,3.6rem)',
            fontWeight: 800, color: '#fff', lineHeight: 1.06, letterSpacing: '-0.03em', marginBottom: 18,
          }}>
            {t.portal_title}
          </h2>
          <Rule w={56} style={{ margin: '0 auto 22px' }} />
          <p style={{ fontSize: isMob ? 14.5 : 16, color: 'rgba(255,255,255,0.65)', lineHeight: 1.85, maxWidth: 520, margin: '0 auto 26px' }}>
            {t.portal_sub}
          </p>

          <p className="font-mono" style={{
            display: 'flex', justifyContent: 'center', flexWrap: 'wrap',
            gap: isMob ? '8px 12px' : '8px 16px', marginBottom: 32,
            fontSize: 10.5, fontWeight: 600, letterSpacing: '0.1em',
            textTransform: 'uppercase', color: 'rgba(255,255,255,0.5)',
          }}>
            {t.portal_features.map((f, i) => (
              <span key={i} style={{ display: 'inline-flex', alignItems: 'center', gap: isMob ? 12 : 16 }}>
                {i > 0 && <span style={{ color: 'var(--gold)' }}>·</span>}
                {f}
              </span>
            ))}
          </p>

          <div style={{ display: 'flex', justifyContent: 'center', gap: isMob ? 14 : 20, flexWrap: 'wrap', flexDirection: isMob ? 'column' : 'row', alignItems: 'center' }}>
            <Link href="/auth/register" className="btn btn-primary btn-xl" style={{ borderRadius: 99, gap: 8, ...(isMob ? { width: '100%' } : {}) }}>
              {t.portal_cta}<ArrowRight size={13}/>
            </Link>
            <Link href="/auth/login" style={{ fontSize: 13.5, fontWeight: 700, color: '#fff', textDecoration: 'none', borderBottom: '2px solid var(--gold)', paddingBottom: 2 }}>
              {t.portal_login}
            </Link>

        <InstallButton lang={lang} style={isMob ? { width: '100%' } : undefined} />
          </div>
        </div>
      </section>

      {/* ══ FOOTER ═══════════════════════════════════════════════════════════ */}
      <footer style={{ background: '#040a14', padding: isMob ? '36px 22px 30px' : '48px clamp(28px,5vw,72px) 36px' }}>
        <div>
          <div style={{
            display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between',
            flexWrap: 'wrap', gap: 24, paddingBottom: 24, borderBottom: '1px solid rgba(255,255,255,0.09)',
          }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 13 }}>
              <div style={{ width: 40, height: 40, borderRadius: '50%', overflow: 'hidden', border: '1.5px solid var(--gold)', flexShrink: 0 }}>
                <LutherRose size={40}/>
              </div>
              <div>
                <p className="font-display" style={{ fontSize: 15, fontWeight: 800, color: '#fff', letterSpacing: '-0.02em', lineHeight: 1.2 }}>
                  KKKT DMP YOMBO
                </p>
                <span style={{ display: 'block', fontSize: 11, color: 'rgba(255,255,255,0.4)', marginTop: 3 }}>
                  Kanisa La Kiinjili La Kilutheri
                </span>
              </div>
            </div>

            <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
              {[
                { href: 'https://www.youtube.com/@KKKTDMPYOMBO', icon: <YTIcon size={15}/>, label: 'YouTube', color: '#FF0000' },
                { href: 'https://www.instagram.com/kkktyombo/',  icon: <IGIcon size={15}/>, label: 'Instagram', color: '#E1306C' },
              ].map(({ href, icon, label, color }) => (
                <a
                  key={label} href={href} target="_blank" rel="noopener noreferrer"
                  style={{
                    display: 'inline-flex', alignItems: 'center', gap: 7,
                    padding: '9px 15px', borderRadius: 99, textDecoration: 'none',
                    border: '1px solid rgba(255,255,255,0.16)', color: 'rgba(255,255,255,0.78)',
                    fontSize: 11.5, fontWeight: 700,
                    transition: 'border-color var(--dur-fast), background var(--dur-fast)',
                  }}
                  onMouseEnter={e => { e.currentTarget.style.background = `${color}22`; e.currentTarget.style.borderColor = `${color}55`; }}
                  onMouseLeave={e => { e.currentTarget.style.background = 'transparent'; e.currentTarget.style.borderColor = 'rgba(255,255,255,0.16)'; }}
                >
                  <span style={{ color }}>{icon}</span>{label}
                </a>
              ))}
            </div>
          </div>

          <p className="font-mono" style={{ fontSize: 10, color: 'rgba(255,255,255,0.3)', fontWeight: 500, textAlign: 'center', letterSpacing: '0.06em', paddingTop: 22 }}>
            © {new Date().getFullYear()} KKKT DMP YOMBO · {t.footer_rights}
          </p>
        </div>
      </footer>
    </div>
  );
}