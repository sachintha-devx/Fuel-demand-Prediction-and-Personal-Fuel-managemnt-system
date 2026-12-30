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

async function runProfileMigration(existingConnection) {
  const conn = existingConnection || await pool.getConnection();
  const release = !existingConnection;
  try {
    const [dbRows] = await conn.query('SELECT DATABASE() AS db_name');
    const schema = dbRows[0] && dbRows[0].db_name;
    if (!schema) throw new Error('No database selected for the profile migration.');

    await ensureColumn(conn, schema, 'users', 'phone', 'VARCHAR(20) NULL');
    await ensureColumn(conn, schema, 'users', 'vehicle_model', 'VARCHAR(100) NULL');
    await ensureColumn(conn, schema, 'users', 'profile_photo', 'VARCHAR(255) NULL');
    await ensureColumn(conn, schema, 'users', 'pending_email', 'VARCHAR(150) NULL');

    try {
      await conn.query(`
        CREATE TABLE IF NOT EXISTS user_notifications (
          notification_id INT AUTO_INCREMENT PRIMARY KEY,
          user_id INT NOT NULL,
          category VARCHAR(50) NOT NULL,
          title VARCHAR(150) NOT NULL,
          body VARCHAR(500) NOT NULL,
          is_read TINYINT(1) NOT NULL DEFAULT 0,
          event_key VARCHAR(191) NOT NULL,
          created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
          UNIQUE KEY uq_user_notification_event (event_key),
          KEY idx_user_notifications_user (user_id, is_read, created_at),
          CONSTRAINT fk_user_notifications_user
            FOREIGN KEY (user_id) REFERENCES users(user_id) ON DELETE CASCADE
        ) ENGINE=InnoDB
      `);
    } catch (err) {
      const foreignKeyFailure = [1215, 1452, 150, 1824, 1822].includes(err.errno);
      if (!foreignKeyFailure) throw err;
      await conn.query(`
        CREATE TABLE IF NOT EXISTS user_notifications (
          notification_id INT AUTO_INCREMENT PRIMARY KEY,
          user_id INT NOT NULL,
          category VARCHAR(50) NOT NULL,
          title VARCHAR(150) NOT NULL,
          body VARCHAR(500) NOT NULL,
          is_read TINYINT(1) NOT NULL DEFAULT 0,
          event_key VARCHAR(191) NOT NULL,
          created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
          UNIQUE KEY uq_user_notification_event (event_key),
          KEY idx_user_notifications_user (user_id, is_read, created_at)
        ) ENGINE=InnoDB
      `);
    }
    return { database: schema, ok: true };
  } finally {
    if (release) conn.release();
  }
}

if (require.main === module) {
  runProfileMigration()
    .then((result) => {
      console.log(`Profile migration applied on ${result.database}`);
      process.exit(0);
    })
    .catch((err) => {
      console.error(`Profile migration failed: ${err.message}`);
      process.exit(1);
    });
}

module.exports = { runProfileMigration };
