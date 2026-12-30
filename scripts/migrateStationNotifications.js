const pool = require('../config/db');

async function ensureColumn(conn, schema, table, column, definition) {
  const [rows] = await conn.query(
    `SELECT COUNT(*) AS total FROM information_schema.COLUMNS
     WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ? AND COLUMN_NAME = ?`,
    [schema, table, column]
  );
  if (Number(rows[0].total) > 0) return;
  await conn.query(`ALTER TABLE \`${table}\` ADD COLUMN \`${column}\` ${definition}`);
}

async function runStationNotificationMigration(existingConnection) {
  const conn = existingConnection || await pool.getConnection();
  const release = !existingConnection;
  try {
    const [dbRows] = await conn.query('SELECT DATABASE() AS db_name');
    const schema = dbRows[0] && dbRows[0].db_name;
    if (!schema) throw new Error('No database selected for the station notification migration.');

    await ensureColumn(conn, schema, 'notification_preferences', 'availability_alerts', 'TINYINT(1) NOT NULL DEFAULT 0');
    await ensureColumn(conn, schema, 'notification_preferences', 'station_status_alerts', 'TINYINT(1) NOT NULL DEFAULT 0');
    await ensureColumn(conn, schema, 'notification_preferences', 'in_app_notifications', 'TINYINT(1) NOT NULL DEFAULT 1');
    await ensureColumn(conn, schema, 'user_notifications', 'station_id', 'INT NULL');
    await ensureColumn(conn, schema, 'user_notifications', 'link_path', 'VARCHAR(255) NULL');
    await ensureColumn(conn, schema, 'email_delivery_log', 'payload_json', 'MEDIUMTEXT NULL');

    const [statusColumn] = await conn.query(
      `SELECT COLUMN_TYPE FROM information_schema.COLUMNS
       WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'email_delivery_log' AND COLUMN_NAME = 'status'`,
      [schema]
    );
    if (statusColumn.length && !String(statusColumn[0].COLUMN_TYPE).includes('accepted')) {
      await conn.query(
        `ALTER TABLE email_delivery_log
         MODIFY status ENUM('pending','sent','accepted','failed') NOT NULL DEFAULT 'pending'`
      );
    }

    await conn.query(`
      CREATE TABLE IF NOT EXISTS station_subscriptions (
        subscription_id INT AUTO_INCREMENT PRIMARY KEY,
        user_id INT NOT NULL,
        station_id INT NOT NULL,
        status ENUM('active','paused') NOT NULL DEFAULT 'active',
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        UNIQUE KEY uq_station_subscription (user_id, station_id),
        KEY idx_station_subscriptions_station (station_id, status)
      ) ENGINE=InnoDB
    `);

    const [userFk] = await conn.query(
      `SELECT CONSTRAINT_NAME FROM information_schema.TABLE_CONSTRAINTS
       WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'station_subscriptions'
         AND CONSTRAINT_NAME = 'fk_station_subscriptions_user'`,
      [schema]
    );
    if (!userFk.length) {
      await conn.query(
        `ALTER TABLE station_subscriptions
         ADD CONSTRAINT fk_station_subscriptions_user
         FOREIGN KEY (user_id) REFERENCES users(user_id) ON DELETE CASCADE`
      ).catch(() => {});
    }
    const [stationFk] = await conn.query(
      `SELECT CONSTRAINT_NAME FROM information_schema.TABLE_CONSTRAINTS
       WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'station_subscriptions'
         AND CONSTRAINT_NAME = 'fk_station_subscriptions_station'`,
      [schema]
    );
    if (!stationFk.length) {
      await conn.query(
        `ALTER TABLE station_subscriptions
         ADD CONSTRAINT fk_station_subscriptions_station
         FOREIGN KEY (station_id) REFERENCES fuel_stations(station_id) ON DELETE CASCADE`
      ).catch(() => {});
    }
  } finally {
    if (release) conn.release();
  }
}

if (require.main === module) {
  runStationNotificationMigration()
    .then(async () => {
      console.log('Station notification migration completed.');
      await pool.end();
    })
    .catch(async (err) => {
      console.error(err.message);
      try { await pool.end(); } catch (closeErr) { console.error(closeErr.message); }
      process.exit(1);
    });
}

module.exports = { runStationNotificationMigration };
