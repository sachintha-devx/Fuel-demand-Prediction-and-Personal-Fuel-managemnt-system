const crypto = require('crypto');
const pool = require('../../config/db');
const { sendTransactionalEmail } = require('./brevoClient');
const {
  otpEmail,
  emailChangeOtp,
  welcomeEmail,
  securityEmail,
  predictionEmail,
  alertEmail,
} = require('./templates');
const { createNotification } = require('../userNotifications');
const { predictForAllStations, getCurrentDay, getCurrentTime } = require('../predictionEngine');

const DEMAND_ORDER = { Low: 1, Medium: 2, High: 3, 'Very High': 4 };

function lockName(eventKey) {
  return crypto.createHash('sha256').update(String(eventKey)).digest('hex').slice(0, 32);
}

function minuteBucket(date = new Date()) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}${pad(date.getHours())}${pad(date.getMinutes())}`;
}

function colomboNow() {
  return new Date().toLocaleString('en-LK', {
    timeZone: 'Asia/Colombo',
    hour12: true,
    year: 'numeric',
    month: 'short',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

async function markFailed(conn, eventKey, message) {
  await conn.query(
    `UPDATE email_delivery_log
     SET status = 'failed', error_message = ?
     WHERE event_key = ?`,
    [String(message || 'Email could not be delivered.').slice(0, 500), eventKey]
  );
}

async function deliverTracked({
  userId = null,
  email,
  toName,
  templateKey,
  eventKey,
  subject,
  html,
  text,
  payload = null,
  send = sendTransactionalEmail,
}) {
  const conn = await pool.getConnection();
  const name = lockName(eventKey);
  try {
    await conn.query('SELECT GET_LOCK(?, 10)', [name]);
    const [existing] = await conn.query(
      'SELECT status, created_at FROM email_delivery_log WHERE event_key = ?',
      [eventKey]
    );
    if (existing.length) {
      const row = existing[0];
      if (row.status === 'sent' || row.status === 'accepted') {
        return { accepted: true, delivered: false, skipped: true, reason: 'duplicate', status: row.status };
      }
      if (row.status === 'pending') {
        const age = Date.now() - new Date(row.created_at).getTime();
        if (age < 2 * 60 * 1000) {
          return { delivered: false, skipped: true, reason: 'in_progress' };
        }
      }
    }

    await conn.query(
      `INSERT INTO email_delivery_log (user_id, email, template_key, event_key, status, payload_json)
       VALUES (?, ?, ?, ?, 'pending', ?)
       ON DUPLICATE KEY UPDATE status = 'pending', error_message = NULL,
         payload_json = COALESCE(VALUES(payload_json), payload_json)`,
      [userId, email, templateKey, eventKey, payload ? JSON.stringify(payload).slice(0, 65000) : null]
    );

    try {
      const result = await send({ toEmail: email, toName, subject, html, text });
      if (!result || !result.delivered || !result.messageId) {
        const reason = 'Brevo did not confirm that it accepted the email.';
        await markFailed(conn, eventKey, reason);
        return { delivered: false, error: reason };
      }
      await conn.query(
        `UPDATE email_delivery_log
         SET status = 'accepted', provider_message_id = ?, error_message = NULL
         WHERE event_key = ?`,
        [String(result.messageId).slice(0, 191), eventKey]
      );
      return { accepted: true, status: 'accepted', delivered: true, messageId: result.messageId };
    } catch (err) {
      const message = err.publicMessage || 'Email could not be delivered.';
      await markFailed(conn, eventKey, message);
      return { delivered: false, error: message, code: err.code || 'provider' };
    }
  } finally {
    await conn.query('SELECT RELEASE_LOCK(?)', [name]).catch(() => {});
    conn.release();
  }
}

async function preferenceRow(userId) {
  const [rows] = await pool.query(
    `SELECT fuel_demand_alerts, queue_alerts, price_alerts, system_notifications
     FROM notification_preferences WHERE user_id = ?`,
    [userId]
  );
  return rows[0] || null;
}

async function subscribers(flag) {
  const allowed = ['fuel_demand_alerts', 'queue_alerts', 'price_alerts', 'system_notifications'];
  if (!allowed.includes(flag)) {
    throw new Error('Unknown notification preference');
  }
  const [rows] = await pool.query(
    `SELECT u.user_id, u.name, u.email
     FROM users u
     INNER JOIN notification_preferences p ON p.user_id = u.user_id
     WHERE p.${flag} = 1
       AND (u.email_verified = 1 OR u.email_verified IS NULL)`
  );
  return rows;
}

async function sendOtpEmail({ email, name, otp }) {
  const content = otpEmail({ name, otp });
  return deliverTracked({
    email,
    toName: name,
    templateKey: 'otp',
    eventKey: `otp:${email}:${crypto.randomBytes(8).toString('hex')}`,
    ...content,
  });
}

async function sendWelcomeEmail(user) {
  const content = welcomeEmail({ name: user.name });
  return deliverTracked({
    userId: user.user_id || user.id,
    email: user.email,
    toName: user.name,
    templateKey: 'welcome',
    eventKey: `welcome:${user.user_id || user.id}`,
    ...content,
  });
}

async function sendSecurityNotification(user, eventText) {
  const content = securityEmail({
    name: user.name,
    eventText,
    occurredAt: colomboNow(),
  });
  return deliverTracked({
    userId: user.user_id || user.id,
    email: user.email,
    toName: user.name,
    templateKey: 'security',
    eventKey: `security:${user.user_id || user.id}:${Date.now()}`,
    ...content,
  });
}

async function sendEmailChangeOtp({ email, name, otp }) {
  const content = emailChangeOtp({ name, otp });
  return deliverTracked({
    email,
    toName: name,
    templateKey: 'email-change',
    eventKey: `email-change:${email}:${crypto.randomBytes(8).toString('hex')}`,
    ...content,
  });
}

async function sendPasswordChangedEmail(user) {
  const occurredAt = colomboNow();
  const content = securityEmail({
    name: user.name,
    subject: 'Security Alert – Your Fuel Management Account Password Was Changed',
    eventText: 'Your Fuel Management account password was changed. If you did not make this change, contact your system administrator immediately.',
    occurredAt,
  });
  return deliverTracked({
    userId: user.user_id || user.id,
    email: user.email,
    toName: user.name,
    templateKey: 'security',
    eventKey: `security:${user.user_id || user.id}:${Date.now()}`,
    ...content,
  });
}

async function sendOptionalSystemNotice(user, { subject, message, send } = {}) {
  const prefs = await preferenceRow(user.user_id || user.id);
  if (!prefs || Number(prefs.system_notifications) !== 1) {
    return { delivered: false, skipped: true, reason: 'preference_disabled' };
  }
  const content = alertEmail({
    title: subject || 'FuelNet notice',
    name: user.name,
    details: [{ label: 'Notice', value: message || '' }],
  });
  return deliverTracked({
    userId: user.user_id || user.id,
    email: user.email,
    toName: user.name,
    templateKey: 'system',
    eventKey: `system:${user.user_id || user.id}:${crypto.randomBytes(6).toString('hex')}`,
    subject: content.subject,
    html: content.html,
    text: content.text,
    send,
  });
}

function queueText(value) {
  if (value === null || value === undefined) return 'Not available';
  return String(value);
}

function waitText(value) {
  if (value === null || value === undefined) return 'Not available';
  return `${value} min`;
}

async function sendPredictionEmail({ userId, day, time }) {
  const [users] = await pool.query(
    'SELECT user_id, name, email, email_verified FROM users WHERE user_id = ?',
    [userId]
  );
  if (!users.length) {
    return { delivered: false, error: 'User not found.' };
  }
  const user = users[0];
  if (Number(user.email_verified) === 0) {
    return { delivered: false, error: 'Verify your email before requesting prediction emails.' };
  }

  const scheduleDay = day || getCurrentDay();
  const scheduleTime = time || getCurrentTime();
  const [stations] = await pool.query(
    `SELECT fs.*, qd.queue_length, qd.wait_time_minutes, qd.updated_at AS queue_updated_at
     FROM fuel_stations fs
     LEFT JOIN queue_details qd ON fs.station_id = qd.station_id
     ORDER BY fs.station_name`
  );
  const [rules] = await pool.query('SELECT * FROM prediction_rules ORDER BY priority DESC');
  const predictions = predictForAllStations(stations, rules, scheduleDay, scheduleTime);
  const stationById = Object.fromEntries(stations.map((station) => [station.station_id, station]));

  const emailStations = predictions.map((prediction) => {
    const station = stationById[prediction.stationId] || {};
    return {
      stationName: prediction.stationName,
      location: prediction.location,
      area: prediction.area,
      predictedDemand: prediction.predictedDemand,
      currentDemandLevel: prediction.currentDemandLevel,
      queueText: queueText(station.queue_length),
      waitText: waitText(station.wait_time_minutes),
      fuelStatus: Number(station.fuel_available) === 1 ? 'Recorded as available' : 'Recorded as not available',
      queueUpdatedAt: station.queue_updated_at
        ? new Date(station.queue_updated_at).toLocaleString('en-LK', { timeZone: 'Asia/Colombo' })
        : 'Not recorded',
      reasoning: prediction.reasoning,
    };
  });

  const best = [...emailStations].sort(
    (a, b) => (DEMAND_ORDER[a.predictedDemand] || 9) - (DEMAND_ORDER[b.predictedDemand] || 9)
  )[0];
  const recommendation = best
    ? `${best.stationName} has the lowest predicted demand in this forecast (${best.predictedDemand}). ${best.reasoning}`
    : 'No station prediction was available.';
  const queueNotes = emailStations
    .filter((station) => station.queueUpdatedAt !== 'Not recorded')
    .slice(0, 3)
    .map((station) => `${station.stationName} queue record updated ${station.queueUpdatedAt}`)
    .join('. ');
  const limitations = [
    'These figures come from the rule-based predictor and the station records stored in FuelNet.',
    'They are not a live fuel-stock guarantee.',
    queueNotes || 'No queue update time is recorded for these stations.',
  ].join(' ');

  const content = predictionEmail({
    name: user.name,
    generatedAt: colomboNow(),
    day: scheduleDay,
    time: scheduleTime,
    stations: emailStations,
    recommendation,
    limitations,
  });

  const result = await deliverTracked({
    userId: user.user_id,
    email: user.email,
    toName: user.name,
    templateKey: 'prediction',
    eventKey: `predict:${user.user_id}:${scheduleDay}:${scheduleTime.slice(0, 5)}:${Math.floor(Date.now() / 120000)}`,
    ...content,
  });
  return {
    ...result,
    recipient: user.email,
    stationCount: emailStations.length,
    stations: emailStations.map((station) => ({
      stationName: station.stationName,
      location: station.location,
      predictedDemand: station.predictedDemand,
      queueText: station.queueText,
      waitText: station.waitText,
    })),
  };
}

async function fanOut(flag, templateKey, eventKeyFor, contentFor) {
  let users = [];
  try {
    users = await subscribers(flag);
  } catch (err) {
    if (err.code === 'ER_NO_SUCH_TABLE' || err.code === 'ER_BAD_FIELD_ERROR') {
      return { delivered: false, skipped: true, reason: 'preferences_unavailable', results: [] };
    }
    throw err;
  }
  if (!users.length) {
    return { delivered: false, skipped: true, reason: 'no_subscribers', results: [] };
  }

  const results = [];
  for (const user of users) {
    const content = contentFor(user);
    const eventKey = eventKeyFor(user);
    const result = await deliverTracked({
      userId: user.user_id,
      email: user.email,
      toName: user.name,
      templateKey,
      eventKey,
      ...content,
    });
    if (!(result.skipped && result.reason === 'duplicate')) {
      const plain = content.text || content.subject || 'Account notification';
      await createNotification({
        userId: user.user_id,
        category: templateKey,
        title: content.subject || 'FuelNet notification',
        body: plain,
        eventKey: `inapp:${eventKey}`,
      }).catch(() => {});
    }
    results.push({ email: user.email, ...result });
  }
  return {
    delivered: results.some((item) => item.delivered),
    results,
  };
}

async function notifyQueueUpdate(stationId) {
  const [rows] = await pool.query(
    `SELECT fs.station_id, fs.station_name, fs.location, fs.area,
            qd.queue_length, qd.wait_time_minutes, qd.updated_at
     FROM fuel_stations fs
     LEFT JOIN queue_details qd ON qd.station_id = fs.station_id
     WHERE fs.station_id = ?`,
    [stationId]
  );
  if (!rows.length || rows[0].queue_length === null || rows[0].queue_length === undefined) {
    return { delivered: false, skipped: true, reason: 'queue_not_recorded' };
  }
  const station = rows[0];
  const stamp = minuteBucket();
  return fanOut(
    'queue_alerts',
    'queue_alert',
    (user) => `queue:${station.station_id}:${station.queue_length}:${station.wait_time_minutes}:${stamp}:${user.user_id}`,
    (user) => alertEmail({
      title: 'Fuel station queue update',
      name: user.name,
      details: [
        { label: 'Station', value: station.station_name },
        { label: 'Location', value: `${station.location} (${station.area})` },
        { label: 'Queue length', value: String(station.queue_length) },
        { label: 'Estimated wait', value: `${station.wait_time_minutes} minutes` },
        {
          label: 'Record updated',
          value: station.updated_at
            ? new Date(station.updated_at).toLocaleString('en-LK', { timeZone: 'Asia/Colombo' })
            : 'Not recorded',
        },
      ],
    })
  );
}

async function notifyDemandUpdate(stationId) {
  const [rows] = await pool.query(
    `SELECT station_id, station_name, location, area, demand_level
     FROM fuel_stations WHERE station_id = ?`,
    [stationId]
  );
  if (!rows.length) return { delivered: false, skipped: true, reason: 'station_missing' };
  const station = rows[0];
  if (station.demand_level !== 'High' && station.demand_level !== 'Very High') {
    return { delivered: false, skipped: true, reason: 'demand_not_actionable' };
  }
  const stamp = minuteBucket();
  return fanOut(
    'fuel_demand_alerts',
    'demand_alert',
    (user) => `demand:${station.station_id}:${station.demand_level}:${stamp}:${user.user_id}`,
    (user) => alertEmail({
      title: 'Fuel demand alert',
      name: user.name,
      details: [
        { label: 'Station', value: station.station_name },
        { label: 'Location', value: `${station.location} (${station.area})` },
        { label: 'Recorded demand', value: station.demand_level },
        { label: 'Note', value: 'This alert uses the demand level saved by station staff.' },
      ],
    })
  );
}

async function notifyFuelPriceUpdate(priceRow) {
  if (!priceRow) return { delivered: false, skipped: true, reason: 'price_missing' };
  const stamp = minuteBucket();
  return fanOut(
    'price_alerts',
    'price_alert',
    (user) => `price:${priceRow.id}:${priceRow.price}:${stamp}:${user.user_id}`,
    (user) => alertEmail({
      title: 'Fuel price update',
      name: user.name,
      details: [
        { label: 'Fuel type', value: priceRow.fuel_type },
        { label: 'Updated price', value: `Rs. ${priceRow.price}` },
        {
          label: 'Record updated',
          value: priceRow.updated_at
            ? new Date(priceRow.updated_at).toLocaleString('en-LK', { timeZone: 'Asia/Colombo' })
            : colomboNow(),
        },
      ],
    })
  );
}

module.exports = {
  deliverTracked,
  sendOtpEmail,
  sendEmailChangeOtp,
  sendWelcomeEmail,
  sendSecurityNotification,
  sendPasswordChangedEmail,
  sendOptionalSystemNotice,
  sendPredictionEmail,
  notifyQueueUpdate,
  notifyDemandUpdate,
  notifyFuelPriceUpdate,
};
