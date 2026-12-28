const router = require('express').Router();
const { body } = require('express-validator');
const db = require('../config/db');
const { authenticate } = require('../middleware/auth');
const validate = require('../middleware/validate');
const { hash, pushToAll } = require('../services/push');
const { requireRegistryAdmin, blockReadOnly } = require('../middleware/permissions');

// Only real browser push services, so the server can't be aimed elsewhere.
const PUSH_HOSTS = /(^fcm\.googleapis\.com|\.push\.services\.mozilla\.com|\.push\.apple\.com|\.notify\.windows\.com)$/;

const endpointRule = body('endpoint')
  .isURL({ protocols: ['https'], require_protocol: true }).bail()
  .custom((v) => PUSH_HOSTS.test(new URL(v).hostname));

router.post('/subscribe', authenticate, [
  endpointRule,
  body('keys.p256dh').isString().isLength({ min: 1, max: 255 }),
  body('keys.auth').isString().isLength({ min: 1, max: 255 }),
], validate, async (req, res, next) => {
  try {
    const { endpoint, keys } = req.body;
    // One row per browser. On a shared phone the latest user takes it over.
    await db.execute(
      `INSERT INTO push_subscriptions (user_id, endpoint, endpoint_hash, p256dh, auth)
       VALUES (?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE user_id = VALUES(user_id),
         p256dh = VALUES(p256dh), auth = VALUES(auth)`,
      [req.user.id, endpoint, hash(endpoint), keys.p256dh, keys.auth]);
    res.json({ success: true });
  } catch (err) { next(err); }
});

router.post('/unsubscribe', authenticate, [endpointRule], validate, async (req, res, next) => {
  try {
    await db.execute(
      'DELETE FROM push_subscriptions WHERE endpoint_hash = ? AND user_id = ?',
      [hash(req.body.endpoint), req.user.id]);
    res.json({ success: true });
  } catch (err) { next(err); }
});

// Visitors who are not signed in. Never changes who owns an existing row.
router.post('/subscribe-public', [
  endpointRule,
  body('keys.p256dh').isString().isLength({ min: 1, max: 255 }),
  body('keys.auth').isString().isLength({ min: 1, max: 255 }),
], validate, async (req, res, next) => {
  try {
    const { endpoint, keys } = req.body;
    await db.execute(
      `INSERT INTO push_subscriptions (endpoint, endpoint_hash, p256dh, auth)
       VALUES (?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE p256dh = VALUES(p256dh), auth = VALUES(auth)`,
      [endpoint, hash(endpoint), keys.p256dh, keys.auth]);
    res.json({ success: true });
  } catch (err) { next(err); }
});

// Send an update to every subscriber.
router.post('/announce', authenticate, blockReadOnly, requireRegistryAdmin, [
  body('title').trim().isLength({ min: 1, max: 80 }),
  body('message').trim().isLength({ min: 1, max: 200 }),
], validate, async (req, res) => {
  await pushToAll({ title: req.body.title, body: req.body.message, url: '/' });
  res.json({ success: true });
});

module.exports = router;
