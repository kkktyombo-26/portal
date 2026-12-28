const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });

const pool = require('../config/db');

(async () => {
  try {
    await pool.query(`
      ALTER TABLE users
        ADD COLUMN is_student       TINYINT(1)   NOT NULL DEFAULT 0,
        ADD COLUMN school_name      VARCHAR(255) NULL,
        ADD COLUMN student_until    DATE         NULL,
        ADD COLUMN pledge_holder_id INT          NULL,
        ADD COLUMN claimed_ahadi    VARCHAR(20)  NULL,
        ADD INDEX idx_users_holder  (pledge_holder_id),
        ADD INDEX idx_users_claimed (claimed_ahadi),
        ADD CONSTRAINT fk_users_holder FOREIGN KEY (pledge_holder_id)
            REFERENCES users(id) ON DELETE SET NULL
    `);
    console.log('✅ Student columns added');
  } catch (err) {
    if (err.code === 'ER_DUP_FIELDNAME') console.log('⚠️ Already applied.');
    else { console.error('❌', err.message); process.exitCode = 1; }
  } finally { await pool.end(); }
})();