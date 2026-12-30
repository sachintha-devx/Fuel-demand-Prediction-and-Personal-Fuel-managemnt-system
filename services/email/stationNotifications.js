const pool = require('../../config/db');
const { alertEmail } = require('./templates');
const { deliverTracked } = require('./notifications');
const { createNotification } = require('../userNotifications');

const DEMAND_LEVELS = ['Low', 'Medium', 'High', 'Very High'];
const EMAIL_FLAGS = {
  queue: 'queue_alerts',
  demand: 'fuel_demand_alerts',
  availability: 'availability_alerts',
  station: 'station_status_alerts',
};

function appBase() {
  const configured = String(process.env.APP_BASE_URL || '').trim();
  if (configured) return configured.replace(/\/$/, '');
  return `http://localhost:${process.env.PORT || 3000}`;
}

function queueLevel(length) {
  const count = Number(length);
  if (!Number.isFinite(count)) return null;
  if (count <= 8) return 'Low';
  if (count <= 20) return 'Moderate';
  return 'High';
}

function queueChangeIsMeaningful(previous, next) {
  if (!previous || previous.queueLength === null || previous.queueLength === undefined) return true;
  const lengthChanged = Number(previous.queueLength) !== Number(next.queueLength);
  const waitChanged = Number(previous.waitTime) !== Number(next.waitTime);
  return lengthChanged || waitChanged;
}

function demandChanged(previous, next) {
  return String(previous || '') !== String(next || '');
}

function summarize(results) {
  const list = results || [];
  return {
    attempted: list.length,
    accepted: list.filter((item) => item.status === 'accepted').length,
    failed: list.filter((item) => item.error).length,
    skipped: list.filter((item) => item.skipped).length,
    inAppCreated: list.filter((item) => item.inApp).length,
  };
}

async function stationRecipients(stationId, emailFlags) {
  const flags = (Array.isArray(emailFlags) ? emailFlags : [emailFlags])
    .filter((flag) => Object.values(EMAIL_FLAGS).includes(flag));
  if (!flags.length) throw new Error('Unknown station notification preference');
  const emailEnabled = flags.map((flag) => `COALESCE(p.${flag}, 0) = 1`).join(' OR ');
  const [rows] = await pool.query(
    `SELECT u.user_id, u.name, u.email, u.email_verified,
            CASE WHEN ${emailEnabled} THEN 1 ELSE 0 END AS email_enabled,
            COALESCE(p.in_app_notifications, 1) AS in_app_enabled
     FROM station_subscriptions s
     INNER JOIN users u ON u.user_id = s.user_id
     LEFT JOIN notification_preferences p ON p.user_id = u.user_id
     WHERE s.station_id = ? AND s.status = 'active'`,
    [stationId]
  );
  return rows;
}

async function notifySubscribers({
  station,
  templateKey,
  subject,
  details,
  previousStamp,
  emailFlag,
  emailFlags,
}) {
  const recipients = await stationRecipients(station.station_id, emailFlags || emailFlag);
  const link = `${appBase()}/dashboard.html`;
  const when = new Date().toLocaleString('en-LK', {
    timeZone: 'Asia/Colombo',
    hour12: true,
    year: 'numeric',
    month: 'short',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
  const fullDetails = [
    { label: 'Station', value: station.station_name },
    { label: 'Location', value: `${station.location}${station.area ? ` (${station.area})` : ''}` },
    { label: 'Update type', value: templateKey.replace('_', ' ') },
    ...details,
    { label: 'Updated', value: when },
  ];
  const results = [];
  for (const user of recipients) {
    const eventKey = `${templateKey}:${station.station_id}:${user.user_id}:${previousStamp}`;
    const content = alertEmail({
      title: subject,
      name: user.name,
      details: fullDetails,
      actionUrl: link,
      actionLabel: 'Open FuelNet Negombo',
    });
    let emailResult = { skipped: true, reason: 'preference_or_unverified' };
    const verified = Number(user.email_verified) === 1;
    if (verified && Number(user.email_enabled) === 1) {
      emailResult = await deliverTracked({
        userId: user.user_id,
        email: user.email,
        toName: user.name,
        templateKey,
        eventKey,
        payload: { subject: content.subject, html: content.html, text: content.text, toName: user.name },
        ...content,
      });
    }
    let inApp = false;
    if (Number(user.in_app_enabled) === 1 && !(emailResult.skipped && emailResult.reason === 'duplicate')) {
      inApp = await createNotification({
        userId: user.user_id,
        stationId: station.station_id,
        linkPath: '/dashboard.html',
        category: templateKey,
        title: subject,
        body: content.text,
        eventKey: `inapp:${eventKey}`,
      }).catch(() => false);
    }
    results.push({ email: user.email, ...emailResult, inApp: Boolean(inApp) });
  }
  return { changed: true, ...summarize(results), results };
}

async function loadStation(stationId) {
  const [rows] = await pool.query(
    `SELECT station_id, station_name, location, area, demand_level, operating_hours, fuel_available
     FROM fuel_stations WHERE station_id = ?`,
    [stationId]
  );
  return rows[0] || null;
}

async function notifyQueueChange(stationId, previous, next) {
  if (!queueChangeIsMeaningful(previous, next)) {
    return { changed: false, attempted: 0, accepted: 0, failed: 0, skipped: 0, reason: 'unchanged' };
  }
  const station = await loadStation(stationId);
  if (!station) return { changed: true, attempted: 0, accepted: 0, failed: 0, reason: 'station_missing' };
  const lengthChanged = !previous
    || previous.queueLength === null
    || previous.queueLength === undefined
    || Number(previous.queueLength) !== Number(next.queueLength);
  const waitChanged = !previous
    || previous.waitTime === null
    || previous.waitTime === undefined
    || Number(previous.waitTime) !== Number(next.waitTime);
  const subject = waitChanged && !lengthChanged
    ? 'FuelNet Alert: Waiting Time Updated'
    : 'FuelNet Alert: Queue Status Updated';
  const previousLevel = previous && previous.queueLength !== null && previous.queueLength !== undefined
    ? queueLevel(previous.queueLength)
    : 'Not recorded';
  const nextLevel = queueLevel(next.queueLength);
  return notifySubscribers({
    station,
    templateKey: 'queue_alert',
    subject,
    emailFlag: EMAIL_FLAGS.queue,
    previousStamp: `${previous ? previous.queueLength : 'none'}-${previous ? previous.waitTime : 'none'}-${next.queueLength}-${next.waitTime}-${next.updatedAt || ''}`,
    details: [
      { label: 'Previous queue level', value: `${previousLevel} (${previous && previous.queueLength !== null && previous.queueLength !== undefined ? previous.queueLength : 'not recorded'} vehicles)` },
      { label: 'New queue level', value: `${nextLevel} (${next.queueLength} vehicles)` },
      { label: 'Previous estimated wait', value: previous && previous.waitTime !== null && previous.waitTime !== undefined ? `${previous.waitTime} minutes` : 'Not recorded' },
      { label: 'Estimated waiting time', value: `${next.waitTime} minutes` },
    ],
  });
}

async function notifyDemandChange(stationId, previousLevel, nextLevel) {
  if (!demandChanged(previousLevel, nextLevel) || !DEMAND_LEVELS.includes(nextLevel)) {
    return { changed: false, attempted: 0, accepted: 0, failed: 0, skipped: 0, reason: 'unchanged' };
  }
  const station = await loadStation(stationId);
  if (!station) return { changed: true, attempted: 0, accepted: 0, failed: 0, reason: 'station_missing' };
  const rank = { Low: 1, Medium: 2, High: 3, 'Very High': 4 };
  const direction = rank[nextLevel] > rank[previousLevel] ? 'increased' : 'decreased';
  return notifySubscribers({
    station,
    templateKey: 'demand_alert',
    subject: 'FuelNet Alert: Fuel Demand Changed',
    emailFlag: EMAIL_FLAGS.demand,
    previousStamp: `${previousLevel || 'none'}-${nextLevel}-${Date.now()}`,
    details: [
      { label: 'Previous demand', value: previousLevel || 'Not recorded' },
      { label: 'New demand', value: nextLevel },
      { label: 'Change', value: previousLevel ? `Demand ${direction}` : 'Demand recorded' },
    ],
  });
}

async function notifyStationChange(stationId, previous, next) {
  const availabilityChanged = Number(previous.fuelAvailable) !== Number(next.fuelAvailable);
  const hoursChanged = String(previous.operatingHours || '') !== String(next.operatingHours || '');
  if (!availabilityChanged && !hoursChanged) {
    return { changed: false, attempted: 0, accepted: 0, failed: 0, skipped: 0, reason: 'unchanged' };
  }
  const station = await loadStation(stationId);
  if (!station) return { changed: true, attempted: 0, accepted: 0, failed: 0, reason: 'station_missing' };
  const details = [];
  let subject = 'FuelNet Alert: Important Station Update';
  let templateKey = 'station_alert';
  let emailFlags = [EMAIL_FLAGS.station];
  if (availabilityChanged) {
    details.push(
      { label: 'Previous fuel availability', value: Number(previous.fuelAvailable) === 1 ? 'Available' : 'Not available' },
      { label: 'Fuel availability', value: Number(next.fuelAvailable) === 1 ? 'Available' : 'Not available' }
    );
    if (!hoursChanged && Number(next.fuelAvailable) === 1 && Number(previous.fuelAvailable) === 0) {
      subject = 'FuelNet Alert: Station Reopened';
      templateKey = 'availability_alert';
      emailFlags = [EMAIL_FLAGS.availability, EMAIL_FLAGS.station];
    } else if (!hoursChanged) {
      subject = 'FuelNet Alert: Fuel Availability Updated';
      templateKey = 'availability_alert';
      emailFlags = [EMAIL_FLAGS.availability];
    }
  }
  if (hoursChanged && availabilityChanged) {
    emailFlags = [EMAIL_FLAGS.availability, EMAIL_FLAGS.station];
  }
  if (hoursChanged) {
    details.push(
      { label: 'Previous operating hours', value: previous.operatingHours || 'Not recorded' },
      { label: 'Operating hours', value: next.operatingHours || 'Not recorded' }
    );
  }
  return notifySubscribers({
    station,
    templateKey,
    subject,
    emailFlag: emailFlags,
    previousStamp: `${previous.fuelAvailable}-${next.fuelAvailable}-${previous.operatingHours || ''}-${next.operatingHours || ''}-${Date.now()}`,
    details,
  });
}

async function retryFailedStationNotifications(limit = 20) {
  const [rows] = await pool.query(
    `SELECT user_id, email, template_key, event_key, payload_json
     FROM email_delivery_log
     WHERE status = 'failed'
       AND template_key IN ('queue_alert','demand_alert','availability_alert','station_alert')
     ORDER BY log_id ASC
     LIMIT ?`,
    [Number(limit) || 20]
  );
  const results = [];
  for (const row of rows) {
    let payload = null;
    try { payload = JSON.parse(row.payload_json || 'null'); } catch (err) { payload = null; }
    if (!payload || !payload.subject || !payload.html) {
      results.push({ email: row.email, error: 'The original email content is not available for retry.' });
      continue;
    }
    const result = await deliverTracked({
      userId: row.user_id,
      email: row.email,
      toName: payload.toName || '',
      templateKey: row.template_key,
      eventKey: row.event_key,
      subject: payload.subject,
      html: payload.html,
      text: payload.text || payload.subject,
      payload,
    });
    results.push({ email: row.email, ...result });
  }
  return summarize(results);
}

module.exports = {
  queueLevel,
  queueChangeIsMeaningful,
  notifyQueueChange,
  notifyDemandChange,
  notifyStationChange,
  retryFailedStationNotifications,
};
