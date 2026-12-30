const pool = require('../config/db');

const PREFERENCE_TABLE = `
  CREATE TABLE IF NOT EXISTS notification_preferences (
    user_id INT NOT NULL PRIMARY KEY,
    fuel_demand_alerts TINYINT(1) NOT NULL DEFAULT 0,
    queue_alerts TINYINT(1) NOT NULL DEFAULT 0,
    price_alerts TINYINT(1) NOT NULL DEFAULT 0,
    system_notifications TINYINT(1) NOT NULL DEFAULT 0,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    CONSTRAINT fk_notification_preferences_user
      FOREIGN KEY (user_id) REFERENCES users(user_id) ON DELETE CASCADE
  ) ENGINE=InnoDB
`;

const PREFERENCE_TABLE_NO_FK = `
  CREATE TABLE IF NOT EXISTS notification_preferences (
    user_id INT NOT NULL PRIMARY KEY,
    fuel_demand_alerts TINYINT(1) NOT NULL DEFAULT 0,
    queue_alerts TINYINT(1) NOT NULL DEFAULT 0,
    price_alerts TINYINT(1) NOT NULL DEFAULT 0,
    system_notifications TINYINT(1) NOT NULL DEFAULT 0,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
  ) ENGINE=InnoDB
`;

const DELIVERY_TABLE = `
  CREATE TABLE IF NOT EXISTS email_delivery_log (
    log_id INT AUTO_INCREMENT PRIMARY KEY,
    user_id INT NULL,
    email VARCHAR(150) NOT NULL,
    template_key VARCHAR(50) NOT NULL,
    event_key VARCHAR(191) NOT NULL,
    status ENUM('pending','sent','failed') NOT NULL DEFAULT 'pending',
    provider_message_id VARCHAR(191) NULL,
    error_message VARCHAR(500) NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    UNIQUE KEY uq_email_event (event_key),
    KEY idx_email_delivery_email (email),
    CONSTRAINT fk_email_delivery_user
      FOREIGN KEY (user_id) REFERENCES users(user_id) ON DELETE SET NULL
  ) ENGINE=InnoDB
`;

const DELIVERY_TABLE_NO_FK = `
  CREATE TABLE IF NOT EXISTS email_delivery_log (
    log_id INT AUTO_INCREMENT PRIMARY KEY,
    user_id INT NULL,
    email VARCHAR(150) NOT NULL,
    template_key VARCHAR(50) NOT NULL,
    event_key VARCHAR(191) NOT NULL,
    status ENUM('pending','sent','failed') NOT NULL DEFAULT 'pending',
    provider_message_id VARCHAR(191) NULL,
    error_message VARCHAR(500) NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    UNIQUE KEY uq_email_event (event_key),
    KEY idx_email_delivery_email (email)
  ) ENGINE=InnoDB
`;

async function columnExists(conn, schema, table, column) {
  const [rows] = await conn.query(
    `SELECT COUNT(*) AS total
     FROM information_schema.COLUMNS
     WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ? AND COLUMN_NAME = ?`,
    [schema, table, column]
  );
  return Number(rows[0].total) > 0;
}

async function ensureColumn(conn, schema, table, column, definition) {
  if (await columnExists(conn, schema, table, column)) return false;
  await conn.query(`ALTER TABLE \`${table}\` ADD COLUMN \`${column}\` ${definition}`);
  return true;
}

async function createTable(conn, statement, fallback) {
  try {
    await conn.query(statement);
  } catch (err) {
    const foreignKeyFailure = [1215, 1452, 150, 1824, 1822].includes(err.errno) || err.code === 'ER_CANNOT_ADD_FOREIGN';
    if (!foreignKeyFailure || !fallback) throw err;
    await conn.query(fallback);
  }
}

async function runEmailMigration(existingConnection) {
  const conn = existingConnection || await pool.getConnection();
  const release = !existingConnection;
  try {
    const [dbRows] = await conn.query('SELECT DATABASE() AS db_name');
    const schema = dbRows[0] && dbRows[0].db_name;
    if (!schema) {
      throw new Error('No database selected for the email migration.');
    }

    await ensureColumn(conn, schema, 'users', 'email_verified', 'TINYINT(1) NOT NULL DEFAULT 1');
    await ensureColumn(conn, schema, 'users', 'email_verified_at', 'DATETIME NULL DEFAULT NULL');

    await conn.query(`
      CREATE TABLE IF NOT EXISTS pending_registrations (
        pending_id INT AUTO_INCREMENT PRIMARY KEY,
        name VARCHAR(100) NOT NULL,
        email VARCHAR(150) NOT NULL,
        password_hash VARCHAR(255) NOT NULL,
        vehicle_type VARCHAR(50) DEFAULT 'Car',
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        expires_at DATETIME NOT NULL,
        UNIQUE KEY uq_pending_email (email)
      ) ENGINE=InnoDB
    `);

    await conn.query(`
      CREATE TABLE IF NOT EXISTS email_verifications (
        verification_id INT AUTO_INCREMENT PRIMARY KEY,
        email VARCHAR(150) NOT NULL,
        otp_hash VARCHAR(255) NOT NULL,
        expires_at DATETIME NOT NULL,
        attempts INT NOT NULL DEFAULT 0,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        used_at DATETIME NULL,
        invalidated_at DATETIME NULL,
        KEY idx_email_verifications_email (email),
        KEY idx_email_verifications_expires (expires_at)
      ) ENGINE=InnoDB
    `);

    await createTable(conn, PREFERENCE_TABLE, PREFERENCE_TABLE_NO_FK);
    await createTable(conn, DELIVERY_TABLE, DELIVERY_TABLE_NO_FK);
    return { database: schema, ok: true };
  } finally {
    if (release) conn.release();
  }
}

if (require.main === module) {
  runEmailMigration()
    .then((result) => {
      console.log(`Email migration applied on ${result.database}`);
      process.exit(0);
    })
    .catch((err) => {
      console.error(`Email migration failed: ${err.message}`);
      process.exit(1);
    });
}

module.exports = { runEmailMigration };
