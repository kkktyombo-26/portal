// Usage (from project root): node backend/migrate-push-subscriptions.js
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });
const pool = require('./config/db');

(async () => {
  try {
    await pool.query(`
      CREATE TABLE IF NOT EXISTS push_subscriptions (
        id            INT AUTO_INCREMENT PRIMARY KEY,
        user_id       INT NULL,
        endpoint      TEXT NOT NULL,
        endpoint_hash CHAR(64) NOT NULL UNIQUE,
        p256dh        VARCHAR(255) NOT NULL,
        auth          VARCHAR(255) NOT NULL,
        created_at    TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        INDEX (user_id)
      )`);
    await pool.query('ALTER TABLE push_subscriptions MODIFY user_id INT NULL');
    console.log('✓ push_subscriptions ready');
  } catch (err) {
    console.error('✗ Migration failed:', err.message);
    process.exitCode = 1;
  } finally {
    await pool.end();
  }
})();
