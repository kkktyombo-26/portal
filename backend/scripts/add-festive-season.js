/**
 * Adds the 2026/27 festive services to the existing `schedule` block.
 * Keeps every row already there, and is safe to run twice.
 *
 *   Put this in backend/ and run:  node backend/add-festive-services.js
 */
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });
const pool = require('../config/db');

const row = (date, dayKey, time, timeSw, serviceEn, serviceSw) =>
  ({ date, dayKey, time, timeSw, serviceEn, serviceSw, highlight: true });

const FESTIVE = [
  row('2026-12-24', 'thursday', '7:00 PM', '1:00 Usiku',
      'Christmas Eve Service', 'Alhamisi Usiku Mtakatifu'),
  row('2026-12-25', 'friday', '7:00 AM', '1:00 Asubuhi',
      'Christmas Service', 'Ibada ya Christmas'),
  row('2026-12-26', 'saturday', '7:00 AM', '1:00 Asubuhi',
      "Second Christmas Service and Children's Baptism",
      'Ibada ya Christmas ya Pili na Ubatizo wa Watoto'),
  row('2026-12-31', 'thursday', '9:00 PM', '3:00 Usiku',
      "New Year's Eve Service with Holy Communion",
      'Ibada ya Usiku wa Mwaka Mpya na Kushiriki Chakula cha Bwana'),
  row('2027-01-01', 'friday', '7:00 AM', '1:00 Asubuhi',
      "New Year's Day Service", 'Ibada ya Mwaka Mpya'),
];

async function main() {
  try {
    const [found] = await pool.query(
      "SELECT data FROM site_content WHERE block_key = 'schedule'");
    if (!found.length) throw new Error('No schedule block yet. Run the seed first.');

    const current = typeof found[0].data === 'string'
      ? JSON.parse(found[0].data) : found[0].data;
    const dates = new Set(FESTIVE.map(r => r.date));
    const next = [...current.filter(r => !dates.has(r.date)), ...FESTIVE];

    await pool.query(
      "UPDATE site_content SET data = ? WHERE block_key = 'schedule'",
      [JSON.stringify(next)]);
    console.log(`Schedule saved: ${next.length} rows (${FESTIVE.length} festive).`);
  } catch (err) {
    console.error('Error:', err.message);
    process.exitCode = 1;
  } finally {
    await pool.end().catch(() => {});
  }
}

main();