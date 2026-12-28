const db = require('../config/db');

// For a student with an ahadi number: link to the holder if there is one,
// otherwise park the number in claimed_ahadi until the holder is added.
async function placeStudent(canon) {
  if (!canon) return { holderId: null, claimed: null };
  const [rows] = await db.execute(
    'SELECT id FROM users WHERE ahadi_number = ? AND is_student = 0 LIMIT 1', [canon]
  );
  return rows.length
    ? { holderId: rows[0].id, claimed: null }
    : { holderId: null, claimed: canon };
}

// When an adult gets this number, adopt every waiting student.
async function linkWaitingStudents(holderId, canon) {
  const [r] = await db.execute(
    `UPDATE users SET pledge_holder_id = ?, claimed_ahadi = NULL
      WHERE is_student = 1 AND claimed_ahadi = ? AND id <> ?`,
    [holderId, canon, holderId]
  );
  return r.affectedRows;
}

module.exports = { placeStudent, linkWaitingStudents };