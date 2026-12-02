import mysql from 'mysql2/promise';
import fs from 'fs';
import dotenv from 'dotenv';
dotenv.config();

console.log('Attempting connection with:');
console.log('  Host:', process.env.DB_HOST);
console.log('  Port:', process.env.DB_PORT);
console.log('  User:', process.env.DB_USER);
console.log('  DB:  ', process.env.DB_NAME);

try {
  const conn = await mysql.createConnection({
    host:     process.env.DB_HOST,
    port:     parseInt(process.env.DB_PORT),
    user:     process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    database: process.env.DB_NAME,
    ssl: {
      ca: fs.readFileSync('./ca.pem'),
    },
    connectTimeout: 30000,
  });

  console.log('✅ Connected!');
  const [rows] = await conn.query('SELECT 1 + 1 AS result');
  console.log('✅ Query OK:', rows);
  await conn.end();

} catch (err) {
  console.error('❌ Failed:', err.message);
  console.error('   Code:', err.code);
  console.error('   Errno:', err.errno);
}