const mysql = require('mysql2/promise');
const fs = require('fs');
const path = require('path');
const bcrypt = require('bcryptjs');
require('dotenv').config();

async function setupDatabase() {
  const connection = await mysql.createConnection({
    host: process.env.DB_HOST || 'localhost',
    user: process.env.DB_USER || 'root',
    password: process.env.DB_PASSWORD || '',
    multipleStatements: true,
  });

  const schemaPath = path.join(__dirname, '..', 'database', 'schema.sql');
  const schema = fs.readFileSync(schemaPath, 'utf8');
  await connection.query(schema);

  const adminHash = await bcrypt.hash('admin123', 10);
  const staffHash = await bcrypt.hash('staff123', 10);
  const userHash = await bcrypt.hash('user123', 10);

  await connection.query('USE fuel_negombo');

  await connection.query(
    `INSERT IGNORE INTO users (name, email, password_hash, vehicle_type, role)
     VALUES ('System Admin', 'admin@fuelnegombo.lk', ?, 'Car', 'admin')`,
    [adminHash]
  );

  await connection.query(
    `INSERT IGNORE INTO users (name, email, password_hash, vehicle_type, role, station_id)
     VALUES ('Station Staff', 'staff@fuelnegombo.lk', ?, 'Car', 'staff', 1)`,
    [staffHash]
  );

  await connection.query(
    `INSERT IGNORE INTO users (name, email, password_hash, vehicle_type, role)
     VALUES ('Demo User', 'user@fuelnegombo.lk', ?, 'Car', 'user')`,
    [userHash]
  );

  console.log('Database setup complete!');
  console.log('Default accounts:');
  console.log('  Admin: admin@fuelnegombo.lk / admin123');
  console.log('  Staff: staff@fuelnegombo.lk / staff123');
  console.log('  User:  user@fuelnegombo.lk / user123');

  const { runEmailMigration } = require('./migrateEmail');
  await runEmailMigration(connection);

  await connection.end();
}

setupDatabase().catch((err) => {
  console.error('Database setup failed:', err.message);
  process.exit(1);
});
