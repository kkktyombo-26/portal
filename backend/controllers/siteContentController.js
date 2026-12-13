// controllers/siteContentController.js
// Manages editable UI content blocks stored in the site_content table.
// Auth: read is public; write requires tehama:write (see routes/siteContent.js).
//
// ⚠ THE EDITOR WAS EDITING BLOCKS THE HOMEPAGE DOES NOT READ
// Ref: BSS-KKKT-2026-034 / 035
// ──────────────────────────────────────────────────────────
// Two rounds of the same fault. First, ALLOWED_KEYS did not contain the
// editor's keys at all, so every read was 404 and every save 400. Then,
// with the keys added, app/page.jsx turned out never to read them: it reads
//
//     hero_slides, gallery_slides, schedule, pastor_hours, staff,
//     translations_en, translations_sw
//
// and nothing else. hero / mission / events_preview / join_cta belonged to
// some other landing page. Saving them was writing to a drawer nobody opens.
//
// So the block list is now config/siteBlocks.js — one description of the
// seven, which this file validates against and the editor draws its fields
// from. A block the homepage does not read cannot be saved here, and a field
// the homepage does read cannot be dropped without this file objecting.
//
// ⚠ AND THE VALUES ARE CHECKED, WHICH THEY WERE NOT
// upsertContent did JSON.stringify(req.body) and stored it. Three ways that
// reaches the public page as a fault rather than a typo:
//
//   • href and src. The editor's LinkField refuses javascript: in the
//     browser and its comment claims "again server-side", which was untrue.
//   • dayKey. The page renders t.days[row.dayKey]; a day outside the seven
//     prints "undefined" to every visitor.
//   • the translation overlays. `days` is an object and `portal_features` an
//     array in T; overlay either with a string and the page throws on
//     t.days[...] or t.portal_features.map(...) — a blank site, from a
//     content edit.

const db = require('../config/db');
// The schema AND its checks live together in config/siteBlocks.js, so the
// seed script can apply exactly the same rules before it writes a row
// straight to the table (BSS-KKKT-2026-036). A seed that bypasses the
// checks is the one remaining way to put a shape in the database that the
// landing page cannot render.
const {
  BLOCKS, BLOCK_KEYS, BLOCK_SET, cleanBlock, isSafeHref,
} = require('../config/siteBlocks');

// ─── GET /api/site-content (public) ──────────────────────────────────────────
// Returns all blocks as { block_key: data, … } — one request, zero N+1.
exports.getAllContent = async (req, res, next) => {
  try {
    const [rows] = await db.execute(
      'SELECT block_key, data FROM site_content ORDER BY block_key'
    );
    const map = {};
    rows.forEach(r => { map[r.block_key] = r.data; });
    res.json({ success: true, data: map });
  } catch (err) { next(err); }
};

// ─── GET /api/site-content/:key (public) ─────────────────────────────────────
exports.getContent = async (req, res, next) => {
  try {
    const key = req.params.key;
    if (!BLOCK_SET.has(key)) {
      return res.status(404).json({ success: false, message: 'Unknown content block.' });
    }
    const [rows] = await db.execute(
      'SELECT block_key, data, updated_at FROM site_content WHERE block_key = ?',
      [key]
    );
    if (rows.length === 0) {
      // A block with no row is EMPTY, not missing: the landing page falls
      // back to its hardcoded defaults, and this is what every block looks
      // like on a fresh parish. Answering 404 made the editor show a load
      // error for a screen that is simply blank.
      return res.json({
        success: true,
        data: BLOCKS[key].kind === 'map' ? {} : [],
        updatedAt: null,
      });
    }
    res.json({ success: true, data: rows[0].data, updatedAt: rows[0].updated_at });
  } catch (err) { next(err); }
};

// ─── PUT /api/site-content/:key (tehama:write) ───────────────────────────────
exports.upsertContent = async (req, res, next) => {
  try {
    const key = req.params.key;
    if (!BLOCK_SET.has(key)) {
      return res.status(400).json({ success: false, message: 'Unknown content block key.' });
    }

    const payload = req.body;
    if (payload === undefined || payload === null) {
      return res.status(400).json({ success: false, message: 'Request body is required.' });
    }

    const result = cleanBlock(key, payload);
    if (result.fatal) {
      return res.status(400).json({ success: false, message: result.fatal });
    }
    if (result.errors.length) {
      return res.status(400).json({
        success: false,
        message: result.errors[0],
        errors:  result.errors,
      });
    }

    // MySQL's JSON column accepts a serialised string
    const jsonValue = JSON.stringify(result.data);

    await db.execute(
      `INSERT INTO site_content (block_key, data, updated_by)
         VALUES (?, ?, ?)
       ON DUPLICATE KEY UPDATE
         data       = VALUES(data),
         updated_by = VALUES(updated_by),
         updated_at = CURRENT_TIMESTAMP`,
      [key, jsonValue, req.user.id]
    );

    const [rows] = await db.execute(
      'SELECT block_key, data, updated_at FROM site_content WHERE block_key = ?',
      [key]
    );

    res.json({
      success:   true,
      message:   `Block "${key}" saved.`,
      data:      rows[0].data,
      updatedAt: rows[0].updated_at,
      // The editor shows these in its save toast. Always an array, so a
      // caller can read .length without a guard.
      ignoredFields: result.ignored,
    });
  } catch (err) { next(err); }
};

// ─── DELETE /api/site-content/:key (Super Admin) ─────────────────────────────
// Resets a block to the hardcoded default (removes DB row so frontend falls back).
exports.deleteContent = async (req, res, next) => {
  try {
    const key = req.params.key;
    if (!BLOCK_SET.has(key)) {
      return res.status(404).json({ success: false, message: 'Unknown content block.' });
    }
    const [result] = await db.execute(
      'DELETE FROM site_content WHERE block_key = ?', [key]
    );
    if (result.affectedRows === 0) {
      return res.status(404).json({ success: false, message: 'Block not found.' });
    }
    res.json({ success: true, message: `Block "${key}" reset to default.` });
  } catch (err) { next(err); }
};

// Exported for the editor and for tests.
exports.BLOCKS       = BLOCKS;
exports.ALLOWED_KEYS = BLOCK_SET;
exports.isSafeHref   = isSafeHref;
exports.cleanBlock   = cleanBlock;