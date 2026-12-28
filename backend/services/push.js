const crypto = require('crypto');
const webpush = require('web-push');
const db = require('../config/db');

const { VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT } = process.env;
const enabled = Boolean(VAPID_PUBLIC_KEY && VAPID_PRIVATE_KEY && VAPID_SUBJECT);
if (enabled) webpush.setVapidDetails(VAPID_SUBJECT, VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY);
else console.warn('[push] VAPID keys missing: push notifications are off.');

const hash = (endpoint) => crypto.createHash('sha256').update(endpoint).digest('hex');

async function send(rows, payload) {
  const body = JSON.stringify(payload);
  await Promise.all(rows.map(async (r) => {
    try {
      await webpush.sendNotification(
        { endpoint: r.endpoint, keys: { p256dh: r.p256dh, auth: r.auth } }, body,
        { timeout: 10000 });
    } catch (err) {
      if (err.statusCode === 404 || err.statusCode === 410) {
        await db.execute('DELETE FROM push_subscriptions WHERE id = ?', [r.id]);
      } else {
        console.error('[push] send failed:', err.statusCode || err.message);
      }
    }
  }));
}

// Neither function throws: a failed push must never fail the request.
async function pushToUser(userId, payload) {
  if (!enabled) return;
  try {
    const [rows] = await db.execute(
      'SELECT * FROM push_subscriptions WHERE user_id = ?', [userId]);
    await send(rows, payload);
  } catch (err) { console.error('[push]', err.message); }
}

async function pushToRegistryAdmins(payload) {
  if (!enabled) return;
  try {
    const [rows] = await db.execute(
      `SELECT p.* FROM push_subscriptions p
         JOIN users u ON u.id = p.user_id
        WHERE u.is_active = 1
          AND (u.role = 'super_admin'
               OR (u.role = 'admin' AND u.department IN ('katibu','tehama')))`);
    await send(rows, payload);
  } catch (err) { console.error('[push]', err.message); }
}

async function pushToAll(payload) {
  if (!enabled) return;
  try {
    const [rows] = await db.execute('SELECT * FROM push_subscriptions');
    await send(rows, payload);
  } catch (err) { console.error('[push]', err.message); }
}

module.exports = { hash, pushToUser, pushToRegistryAdmins, pushToAll };
