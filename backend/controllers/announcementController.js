const db = require('../config/db');
const { can, MODULES } = require('../config/permissions');

const canModerate = (user) => can(user, MODULES.TEHAMA, 'manage');

// GET /api/announcements — each role sees relevant announcements
exports.getAnnouncements = async (req, res, next) => {
  try {
    const { role, id: userId, groupId } = req.user;
    let sql, params = [];

    if (canModerate(req.user)) {
      // Super Admin and Tehama see every announcement
      sql = `SELECT a.*, u.full_name as author_name, u.role as author_role,
                    g.name as group_name
             FROM announcements a
             JOIN users u ON a.author_id = u.id
             LEFT JOIN \`groups\` g ON a.group_id = g.id
             ORDER BY a.created_at DESC`;
    } else {
      // Members/leaders see church-wide + their group announcements
      sql = `SELECT a.*, u.full_name as author_name, u.role as author_role,
                    g.name as group_name
             FROM announcements a
             JOIN users u ON a.author_id = u.id
             LEFT JOIN \`groups\` g ON a.group_id = g.id
             WHERE a.scope = 'church'
                OR (a.scope = 'group' AND a.group_id = ?)
             ORDER BY a.created_at DESC`;
      params = [groupId || 0];
    }

    const [rows] = await db.execute(sql, params);
    res.json({ success: true, data: rows });
  } catch (err) { next(err); }
};

// POST /api/announcements — pastor broadcasts to church, leaders to their group
exports.createAnnouncement = async (req, res, next) => {
  try {
    const { role, id: authorId, groupId } = req.user;
  const { title_en, title_sw, body_en, body_sw, scope, image_url } = req.body;


    // Members cannot broadcast
    if (role === 'member') return res.status(403).json({ success: false, message: 'Members cannot post announcements.' });

    // Group leaders can only broadcast to their group
    const finalScope = role === 'pastor' ? (scope || 'church') : 'group';
    const finalGroupId = finalScope === 'group' ? groupId : null;

    const [result] = await db.execute(
      `INSERT INTO announcements (title_en, title_sw, body_en, body_sw, scope, group_id, author_id, image_url)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [title_en, title_sw, body_en, body_sw, finalScope, finalGroupId, authorId, image_url || null]
    );
    const [rows] = await db.execute(
      `SELECT a.*, u.full_name as author_name FROM announcements a
       JOIN users u ON a.author_id = u.id WHERE a.id = ?`, [result.insertId]
    );
    res.status(201).json({ success: true, data: rows[0], message: 'Announcement published.' });
  } catch (err) { next(err); }
};


// announcementController.js
exports.updateAnnouncement = async (req, res, next) => {
  try {
    const { id: userId } = req.user;
    const [rows] = await db.execute('SELECT * FROM announcements WHERE id = ?', [req.params.id]);
    if (!rows.length) return res.status(404).json({ success: false, message: 'Not found.' });

    const moderator = canModerate(req.user);
    if (!moderator && rows[0].author_id !== userId)
      return res.status(403).json({ success: false, message: 'Access denied.' });

    const { title_en, title_sw, body_en, body_sw, scope, image_url } = req.body;

    // Only a moderator may change the audience, and a group announcement
    // needs a group to belong to or nobody would see it.
    let finalScope = rows[0].scope;
    if (moderator && (scope === 'church' || scope === 'group')) {
      if (scope === 'church' || rows[0].group_id != null) finalScope = scope;
    }

    await db.execute(
      `UPDATE announcements SET title_en=?, title_sw=?, body_en=?, body_sw=?, scope=?, image_url=? WHERE id=?`,
      [title_en, title_sw, body_en, body_sw, finalScope, image_url || null, req.params.id]
    );
    const [updated] = await db.execute(
      `SELECT a.*, u.full_name as author_name FROM announcements a JOIN users u ON a.author_id = u.id WHERE a.id = ?`,
      [req.params.id]
    );
    res.json({ success: true, data: updated[0] });
  } catch (err) { next(err); }
};

// DELETE /api/announcements/:id — pastor or original author
exports.deleteAnnouncement = async (req, res, next) => {
  try {
    const { id: userId } = req.user;
    const [rows] = await db.execute('SELECT * FROM announcements WHERE id = ?', [req.params.id]);
    if (rows.length === 0) return res.status(404).json({ success: false, message: 'Announcement not found.' });

    if (!canModerate(req.user) && rows[0].author_id !== userId) {
      return res.status(403).json({ success: false, message: 'Access denied.' });
    }

    await db.execute('DELETE FROM announcements WHERE id = ?', [req.params.id]);
    res.json({ success: true, message: 'Announcement deleted.' });
  } catch (err) { next(err); }
};