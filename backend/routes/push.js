const router = require('express').Router();
const { body } = require('express-validator');
const db = require('../config/db');
const { authenticate } = require('../middleware/auth');
const validate = require('../middleware/validate');
const { hash } = require('../services/push');

const endpointRule = body('endpoint')
  .isURL({ protocols: ['https'], require_protocol: true });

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

module.exports = router;
