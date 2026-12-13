// lib/siteBlocks.js
// ─────────────────────────────────────────────────────────────────────────────
// Browser copy of config/siteBlocks.js — the shape of every editable block on
// the public landing page. Ref: BSS-KKKT-2026-035
//
// ⚠ GENERATED FROM THE SERVER'S COPY, and checked against it by
// smoke/blocks.js. The server validates what the editor sends against
// config/siteBlocks.js; this is the same description, so the form draws
// exactly the fields the server will accept. If you add a field, add it
// THERE and regenerate — a field added only here is dropped on save and
// reported back in ignoredFields, which looks like the editor losing work.
//
// The same split already exists for permissions (config/permissions.js and
// lib/permissions.js) for the same reason: the server cannot import an ES
// module and the browser should not import a CommonJS one.
// ─────────────────────────────────────────────────────────────────────────────

export const DAY_KEYS = ["sunday","monday","tuesday","wednesday","thursday","friday","saturday"];

/** Day names as the landing page shows them, for the editor preview.
 *  The page takes these from t.days, which an overlay may replace. */
export const DAY_LABELS = {
  "sunday": {
    "en": "Sunday",
    "sw": "Jumapili"
  },
  "monday": {
    "en": "Monday",
    "sw": "Jumatatu"
  },
  "tuesday": {
    "en": "Tuesday",
    "sw": "Jumanne"
  },
  "wednesday": {
    "en": "Wednesday",
    "sw": "Jumatano"
  },
  "thursday": {
    "en": "Thursday",
    "sw": "Alhamisi"
  },
  "friday": {
    "en": "Friday",
    "sw": "Ijumaa"
  },
  "saturday": {
    "en": "Saturday",
    "sw": "Jumamosi"
  }
};

/** Keys of T in app/page.jsx that are NOT plain strings; the page
 *  dereferences both, so an overlay must keep their shape. */
export const TRANSLATION_SHAPES = {
  "days": "days",
  "portal_features": "list"
};

export const BLOCKS = {
  "hero_slides": {
    "kind": "list",
    "max": 10,
    "anchor": "/#home",
    "labelEn": "Hero slides",
    "labelSw": "Bango Kuu",
    "item": [
      {
        "key": "id",
        "kind": "slug",
        "max": 40,
        "labelEn": "Slide id",
        "labelSw": "Kitambulisho"
      },
      {
        "key": "bg",
        "kind": "url",
        "max": 2000,
        "labelEn": "Background image",
        "labelSw": "Picha ya nyuma",
        "image": true
      },
      {
        "key": "tagEn",
        "kind": "text",
        "max": 80,
        "labelEn": "Eyebrow (English)",
        "labelSw": "Kichwa kidogo (Kiingereza)"
      },
      {
        "key": "tagSw",
        "kind": "text",
        "max": 80,
        "labelEn": "Eyebrow (Swahili)",
        "labelSw": "Kichwa kidogo (Kiswahili)"
      },
      {
        "key": "titleLines",
        "kind": "lines",
        "max": 3,
        "lineMax": 40,
        "labelEn": "Title lines (English)",
        "labelSw": "Mistari ya kichwa (Kiingereza)"
      },
      {
        "key": "titleLinesSw",
        "kind": "lines",
        "max": 3,
        "lineMax": 40,
        "labelEn": "Title lines (Swahili)",
        "labelSw": "Mistari ya kichwa (Kiswahili)"
      },
      {
        "key": "subEn",
        "kind": "rich",
        "max": 400,
        "labelEn": "Subtitle (English)",
        "labelSw": "Maelezo (Kiingereza)"
      },
      {
        "key": "subSw",
        "kind": "rich",
        "max": 400,
        "labelEn": "Subtitle (Swahili)",
        "labelSw": "Maelezo (Kiswahili)"
      },
      {
        "key": "cta",
        "kind": "cta",
        "labelEn": "Primary button",
        "labelSw": "Kitufe cha kwanza"
      },
      {
        "key": "ctaAlt",
        "kind": "cta",
        "labelEn": "Second button",
        "labelSw": "Kitufe cha pili"
      },
      {
        "key": "isEaster",
        "kind": "bool",
        "labelEn": "Show countdown",
        "labelSw": "Onyesha hesabu"
      },
      {
        "key": "isDigital",
        "kind": "bool",
        "labelEn": "Show social handles",
        "labelSw": "Onyesha mitandao"
      }
    ]
  },
  "gallery_slides": {
    "kind": "list",
    "max": 24,
    "anchor": "/#carousel",
    "labelEn": "Gallery",
    "labelSw": "Picha",
    "item": [
      {
        "key": "url",
        "kind": "url",
        "max": 2000,
        "labelEn": "Photo",
        "labelSw": "Picha",
        "image": true,
        "required": true
      },
      {
        "key": "captionEn",
        "kind": "text",
        "max": 120,
        "labelEn": "Caption (English)",
        "labelSw": "Maelezo (Kiingereza)"
      },
      {
        "key": "captionSw",
        "kind": "text",
        "max": 120,
        "labelEn": "Caption (Swahili)",
        "labelSw": "Maelezo (Kiswahili)"
      }
    ]
  },
  "schedule": {
    "kind": "list",
    "max": 40,
    "anchor": "/#schedule",
    "labelEn": "Service schedule",
    "labelSw": "Ratiba ya Ibada",
    "item": [
      {
        "key": "dayKey",
        "kind": "day",
        "labelEn": "Day",
        "labelSw": "Siku",
        "required": true
      },
      {
        "key": "time",
        "kind": "text",
        "max": 40,
        "labelEn": "Time",
        "labelSw": "Saa",
        "required": true
      },
      {
        "key": "serviceEn",
        "kind": "text",
        "max": 140,
        "labelEn": "Service (English)",
        "labelSw": "Ibada (Kiingereza)"
      },
      {
        "key": "serviceSw",
        "kind": "text",
        "max": 140,
        "labelEn": "Service (Swahili)",
        "labelSw": "Ibada (Kiswahili)"
      },
      {
        "key": "highlight",
        "kind": "bool",
        "labelEn": "Main service",
        "labelSw": "Ibada kuu"
      }
    ]
  },
  "pastor_hours": {
    "kind": "list",
    "max": 14,
    "anchor": "/#pastor",
    "labelEn": "Pastoral hours",
    "labelSw": "Masaa ya Mchungaji",
    "item": [
      {
        "key": "dayKey",
        "kind": "day",
        "labelEn": "Day",
        "labelSw": "Siku",
        "required": true
      },
      {
        "key": "timeEn",
        "kind": "text",
        "max": 60,
        "labelEn": "Hours (English)",
        "labelSw": "Masaa (Kiingereza)"
      },
      {
        "key": "timeSw",
        "kind": "text",
        "max": 60,
        "labelEn": "Hours (Swahili)",
        "labelSw": "Masaa (Kiswahili)"
      }
    ]
  },
  "staff": {
    "kind": "list",
    "max": 24,
    "anchor": "/#pastor",
    "labelEn": "Leadership",
    "labelSw": "Viongozi",
    "item": [
      {
        "key": "photo",
        "kind": "url",
        "max": 2000,
        "labelEn": "Photo",
        "labelSw": "Picha",
        "image": true,
        "required": true
      },
      {
        "key": "nameEn",
        "kind": "text",
        "max": 120,
        "labelEn": "Name (English)",
        "labelSw": "Jina (Kiingereza)"
      },
      {
        "key": "nameSw",
        "kind": "text",
        "max": 120,
        "labelEn": "Name (Swahili)",
        "labelSw": "Jina (Kiswahili)"
      },
      {
        "key": "roleEn",
        "kind": "text",
        "max": 120,
        "labelEn": "Role (English)",
        "labelSw": "Wadhifa (Kiingereza)"
      },
      {
        "key": "roleSw",
        "kind": "text",
        "max": 120,
        "labelEn": "Role (Swahili)",
        "labelSw": "Wadhifa (Kiswahili)"
      },
      {
        "key": "badgeEn",
        "kind": "text",
        "max": 40,
        "labelEn": "Badge (English)",
        "labelSw": "Lebo (Kiingereza)"
      },
      {
        "key": "badgeSw",
        "kind": "text",
        "max": 40,
        "labelEn": "Badge (Swahili)",
        "labelSw": "Lebo (Kiswahili)"
      },
      {
        "key": "altEn",
        "kind": "text",
        "max": 120,
        "labelEn": "Image alt (English)",
        "labelSw": "Maelezo ya picha (Kiingereza)"
      },
      {
        "key": "altSw",
        "kind": "text",
        "max": 120,
        "labelEn": "Image alt (Swahili)",
        "labelSw": "Maelezo ya picha (Kiswahili)"
      },
      {
        "key": "bio",
        "kind": "rich",
        "max": 600,
        "labelEn": "Short bio",
        "labelSw": "Wasifu mfupi"
      },
      {
        "key": "featured",
        "kind": "bool",
        "labelEn": "Featured card",
        "labelSw": "Kadi kuu"
      }
    ]
  },
  "translations_en": {
    "kind": "map",
    "max": 200,
    "lang": "en",
    "anchor": "/",
    "labelEn": "English labels",
    "labelSw": "Maneno ya Kiingereza"
  },
  "translations_sw": {
    "kind": "map",
    "max": 200,
    "lang": "sw",
    "anchor": "/",
    "labelEn": "Swahili labels",
    "labelSw": "Maneno ya Kiswahili"
  }
};

export const BLOCK_KEYS = ["hero_slides","gallery_slides","schedule","pastor_hours","staff","translations_en","translations_sw"];

/** The label for a block or a field, in the editor's language. */
export const label = (spec, lang) =>
  (lang === 'sw' ? spec.labelSw : spec.labelEn) || spec.labelEn || spec.key || '';