const pool = require('../config/db');

async function createNotification({ userId, category, title, body, eventKey, stationId = null, linkPath = null }) {
  const values = [userId, category, String(title).slice(0, 150), String(body).slice(0, 500), eventKey];
  try {
    await pool.query(
      `INSERT INTO user_notifications (user_id, category, title, body, event_key, station_id, link_path)
       VALUES (?, ?, ?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE notification_id = notification_id`,
      [...values, stationId, linkPath]
    );
    return true;
  } catch (err) {
    if (err.code === 'ER_BAD_FIELD_ERROR') {
      await pool.query(
        `INSERT INTO user_notifications (user_id, category, title, body, event_key)
         VALUES (?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE notification_id = notification_id`,
        values
      );
      return true;
    }
    if (err.code === 'ER_NO_SUCH_TABLE') return false;
    throw err;
  }
}

module.exports = { createNotification };
