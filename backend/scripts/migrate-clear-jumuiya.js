/**
 * clear-jumuiya.js: sets users.jumuiya to empty for every member. No backup.
 * Usage: node backend/scripts/clear-jumuiya.js
 */
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });
const pool = require('../config/db');

async function main() {
  try {
    const [[col]] = await pool.query(`
      SELECT IS_NULLABLE FROM information_schema.COLUMNS
       WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'users' AND COLUMN_NAME = 'jumuiya'
    `);
    const empty = col.IS_NULLABLE === 'YES' ? 'NULL' : "''";
    const [res] = await pool.query(`UPDATE users SET jumuiya = ${empty}`);
    console.log(`✓ jumuiya cleared to ${empty} (${res.affectedRows} rows)`);

    const [[left]] = await pool.query(
      `SELECT COUNT(*) AS n FROM users WHERE jumuiya IS NOT NULL AND jumuiya <> ''`
    );
    console.log(`  Members still holding a jumuiya: ${left.n}`);
  } catch (err) {
    console.error('❌ Failed:', err.message);
    process.exit(1);
  } finally {
    await pool.end();
    process.exit(0);
  }
}
main();