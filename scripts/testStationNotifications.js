require('dotenv').config();
const bcrypt = require('bcryptjs');
const pool = require('../config/db');
const { runStationNotificationMigration } = require('./migrateStationNotifications');

const results = [];
function record(name, ok, detail) {
  results.push({ name, ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ` — ${detail}` : ''}`);
}

function client(base) {
  let cookie = '';
  return {
    async request(method, urlPath, body) {
      const response = await fetch(base + urlPath, {
        method,
        headers: { 'content-type': 'application/json', ...(cookie ? { cookie } : {}) },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      const setCookie = typeof response.headers.getSetCookie === 'function' ? response.headers.getSetCookie() : [];
      if (setCookie.length) cookie = setCookie.map((item) => item.split(';')[0]).join('; ');
      const data = await response.json().catch(() => ({}));
      return { status: response.status, data };
    },
  };
}

async function main() {
  await runStationNotificationMigration();
  const [staffRows] = await pool.query(
    `SELECT user_id, email, station_id FROM users WHERE email = 'staff@fuelnegombo.lk' LIMIT 1`
  );
  const staff = staffRows[0];
  if (!staff || !staff.station_id) throw new Error('The demo staff account has no assigned station.');
  const [stationRows] = await pool.query(
    `SELECT fs.station_id, fs.demand_level, fs.operating_hours, fs.fuel_available,
            qd.queue_length, qd.wait_time_minutes
     FROM fuel_stations fs
     LEFT JOIN queue_details qd ON qd.station_id = fs.station_id
     WHERE fs.station_id = ?`,
    [staff.station_id]
  );
  const station = stationRows[0];

  const sender = String(process.env.BREVO_SENDER_EMAIL || '').trim();
  const [local, domain] = sender.split('@');
  const stamp = Date.now();
  const email = local && domain ? `${local}+fdps-station-${stamp}@${domain}` : `fdps-station-${stamp}@example.com`;
  const otherEmail = local && domain ? `${local}+fdps-other-${stamp}@${domain}` : `fdps-other-${stamp}@example.com`;
  const passwordHash = await bcrypt.hash('Testpass1', 10);
  const [inserted] = await pool.query(
    `INSERT INTO users (name, email, password_hash, vehicle_type, role, email_verified, email_verified_at)
     VALUES ('Station Subscriber', ?, ?, 'Car', 'user', 1, NOW())`,
    [email, passwordHash]
  );
  const [otherInserted] = await pool.query(
    `INSERT INTO users (name, email, password_hash, vehicle_type, role, email_verified, email_verified_at)
     VALUES ('Other User', ?, ?, 'Car', 'user', 1, NOW())`,
    [otherEmail, passwordHash]
  );
  const userId = inserted.insertId;
  const otherId = otherInserted.insertId;

  const app = require('../server');
  const server = app.listen(0);
  const base = `http://127.0.0.1:${server.address().port}`;
  const userApi = client(base);
  const otherApi = client(base);
  const staffApi = client(base);
  const stranger = client(base);
  try {
    record('subscriber can log in', (await userApi.request('POST', '/api/auth/login', { email, password: 'Testpass1' })).status === 200);
    record('second user can log in', (await otherApi.request('POST', '/api/auth/login', { email: otherEmail, password: 'Testpass1' })).status === 200);
    record('staff can log in', (await staffApi.request('POST', '/api/auth/login', { email: staff.email, password: 'staff123' })).status === 200);
    const prefs = await userApi.request('PUT', '/api/user/notification-preferences', {
      fuelDemandAlerts: true,
      queueAlerts: true,
      availabilityAlerts: true,
      stationStatusAlerts: true,
      inAppNotifications: true,
    });
    const subscribed = await userApi.request('PUT', '/api/user/station-subscriptions', { stationIds: [station.station_id] });
    record('preferences and subscription save', prefs.status === 200 && subscribed.status === 200 && subscribed.data.stationIds.includes(station.station_id));

    const high = await staffApi.request('PUT', `/api/staff/queue/${station.station_id}`, { queueLength: 30, waitTimeMinutes: 40 });
    const low = await staffApi.request('PUT', `/api/staff/queue/${station.station_id}`, { queueLength: 2, waitTimeMinutes: 5 });
    const [queueMail] = await pool.query(
      `SELECT status, payload_json FROM email_delivery_log
       WHERE email = ? AND template_key = 'queue_alert' ORDER BY log_id DESC LIMIT 1`,
      [email]
    );
    const queuePayload = queueMail.length ? JSON.parse(queueMail[0].payload_json) : {};
    record(
      'queue change from a high count to a low count is accepted by Brevo',
      high.status === 200 && low.status === 200 && low.data.notifications.accepted >= 1 && queueMail[0] && queueMail[0].status === 'accepted' && String(queuePayload.subject).includes('Queue Status Updated') && String(queuePayload.text).includes('Low') && !String(queuePayload.text).includes('Testpass1'),
      queuePayload.subject
    );
    const beforeSame = await pool.query('SELECT COUNT(*) AS total FROM email_delivery_log WHERE email = ? AND template_key = ?', [email, 'queue_alert']);
    const same = await staffApi.request('PUT', `/api/staff/queue/${station.station_id}`, { queueLength: 2, waitTimeMinutes: 5 });
    const afterSame = await pool.query('SELECT COUNT(*) AS total FROM email_delivery_log WHERE email = ? AND template_key = ?', [email, 'queue_alert']);
    record('unchanged queue does not send another email', same.status === 200 && same.data.notifications.changed === false && Number(beforeSame[0][0].total) === Number(afterSame[0][0].total));

    const nextDemand = station.demand_level === 'High' ? 'Medium' : 'High';
    const demand = await staffApi.request('PUT', `/api/staff/demand/${station.station_id}`, { demandLevel: nextDemand, notes: 'notification test' });
    const [demandMail] = await pool.query(
      `SELECT status, payload_json FROM email_delivery_log WHERE email = ? AND template_key = 'demand_alert' ORDER BY log_id DESC LIMIT 1`,
      [email]
    );
    const demandPayload = demandMail.length ? JSON.parse(demandMail[0].payload_json) : {};
    record(
      'demand change is accepted by Brevo',
      demand.status === 200 && demand.data.notifications.accepted >= 1 && demandMail[0].status === 'accepted' && String(demandPayload.subject).includes('Fuel Demand Changed'),
      `${station.demand_level} -> ${nextDemand}`
    );

    const availability = await staffApi.request('PUT', `/api/staff/station/${station.station_id}`, {
      operatingHours: station.operating_hours,
      fuelAvailable: Number(station.fuel_available) !== 1,
    });
    const [availabilityMail] = await pool.query(
      `SELECT status, payload_json FROM email_delivery_log
       WHERE email = ? AND template_key IN ('availability_alert','station_alert') ORDER BY log_id DESC LIMIT 1`,
      [email]
    );
    record('fuel availability change is accepted by Brevo', availability.status === 200 && availability.data.notifications.accepted >= 1 && availabilityMail[0].status === 'accepted');

    const [otherMail] = await pool.query('SELECT COUNT(*) AS total FROM email_delivery_log WHERE email = ?', [otherEmail]);
    record('a user who is not subscribed receives nothing', Number(otherMail[0].total) === 0);

    await userApi.request('PUT', '/api/user/notification-preferences', {
      fuelDemandAlerts: true,
      queueAlerts: false,
      availabilityAlerts: true,
      stationStatusAlerts: true,
      inAppNotifications: true,
    });
    const [queueBeforeOptOut] = await pool.query('SELECT COUNT(*) AS total FROM email_delivery_log WHERE email = ? AND template_key = ?', [email, 'queue_alert']);
    const optedOut = await staffApi.request('PUT', `/api/staff/queue/${station.station_id}`, { queueLength: 18, waitTimeMinutes: 20 });
    const [queueAfterOptOut] = await pool.query('SELECT COUNT(*) AS total FROM email_delivery_log WHERE email = ? AND template_key = ?', [email, 'queue_alert']);
    record('disabled queue emails are not sent', optedOut.status === 200 && Number(queueBeforeOptOut[0].total) === Number(queueAfterOptOut[0].total));

    await userApi.request('PUT', '/api/user/station-subscriptions', { stationIds: [] });
    const [demandBeforeUnsub] = await pool.query('SELECT COUNT(*) AS total FROM email_delivery_log WHERE email = ? AND template_key = ?', [email, 'demand_alert']);
    const unsubscribed = await staffApi.request('PUT', `/api/staff/demand/${station.station_id}`, { demandLevel: station.demand_level, notes: 'restore during test' });
    const [demandAfterUnsub] = await pool.query('SELECT COUNT(*) AS total FROM email_delivery_log WHERE email = ? AND template_key = ?', [email, 'demand_alert']);
    record('unsubscribed user does not receive the station demand email', unsubscribed.status === 200 && Number(demandBeforeUnsub[0].total) === Number(demandAfterUnsub[0].total));

    await userApi.request('PUT', '/api/user/station-subscriptions', { stationIds: [station.station_id] });
    await userApi.request('PUT', '/api/user/notification-preferences', {
      availabilityAlerts: true,
      stationStatusAlerts: true,
      inAppNotifications: true,
    });
    const originalKey = process.env.BREVO_API_KEY;
    process.env.BREVO_API_KEY = 'invalid-test-key';
    const failedSend = await staffApi.request('PUT', `/api/staff/station/${station.station_id}`, {
      operatingHours: station.operating_hours,
      fuelAvailable: Number(station.fuel_available) === 1,
    });
    const [savedStation] = await pool.query('SELECT fuel_available FROM fuel_stations WHERE station_id = ?', [station.station_id]);
    const [failedLog] = await pool.query(
      `SELECT status FROM email_delivery_log WHERE email = ? AND status = 'failed' ORDER BY log_id DESC LIMIT 1`,
      [email]
    );
    record(
      'database update remains when Brevo rejects the email',
      failedSend.status === 200 && Number(savedStation[0].fuel_available) === (Number(station.fuel_available) === 1 ? 1 : 0) && failedLog.length === 1,
      failedSend.data.notifications && failedSend.data.notifications.error
    );
    process.env.BREVO_API_KEY = originalKey;
    const adminApi = client(base);
    record('admin can log in for retry', (await adminApi.request('POST', '/api/auth/login', { email: 'admin@fuelnegombo.lk', password: 'admin123' })).status === 200);
    const retried = await adminApi.request('POST', '/api/admin/notification-retries', {});
    const [retriedLog] = await pool.query(
      `SELECT status FROM email_delivery_log WHERE email = ? ORDER BY log_id DESC LIMIT 1`,
      [email]
    );
    record('failed station email can be retried once and is then accepted', retried.status === 200 && retried.data.accepted >= 1 && retriedLog[0].status === 'accepted');
    const secondRetry = await adminApi.request('POST', '/api/admin/notification-retries', {});
    const [afterSecond] = await pool.query(
      `SELECT status FROM email_delivery_log WHERE email = ? ORDER BY log_id DESC LIMIT 1`,
      [email]
    );
    record('retry does not send the accepted email again', secondRetry.status === 200 && afterSecond[0].status === 'accepted' && secondRetry.data.accepted === 0);

    const [notes] = await pool.query('SELECT notification_id FROM user_notifications WHERE user_id = ? LIMIT 1', [userId]);
    const hidden = notes.length ? await otherApi.request('PUT', `/api/user/notifications/${notes[0].notification_id}/read`) : { status: 404 };
    record('another user cannot mark this notification read', hidden.status === 404);
    const forbidden = await stranger.request('GET', '/api/user/notifications');
    record('anonymous users cannot read notifications', forbidden.status === 401);
    const userStaff = await userApi.request('PUT', `/api/staff/queue/${station.station_id}`, { queueLength: 2, waitTimeMinutes: 5 });
    record('a normal user cannot update a station', userStaff.status === 403);
  } finally {
    await pool.query('UPDATE fuel_stations SET demand_level = ?, operating_hours = ?, fuel_available = ? WHERE station_id = ?', [
      station.demand_level, station.operating_hours, station.fuel_available, station.station_id,
    ]);
    if (station.queue_length === null || station.queue_length === undefined) {
      await pool.query('DELETE FROM queue_details WHERE station_id = ?', [station.station_id]);
    } else {
      await pool.query(
        'UPDATE queue_details SET queue_length = ?, wait_time_minutes = ? WHERE station_id = ?',
        [station.queue_length, station.wait_time_minutes, station.station_id]
      );
    }
    await pool.query('DELETE FROM user_notifications WHERE user_id IN (?, ?)', [userId, otherId]);
    await pool.query('DELETE FROM email_delivery_log WHERE user_id IN (?, ?) OR email IN (?, ?)', [userId, otherId, email, otherEmail]);
    await pool.query('DELETE FROM station_subscriptions WHERE user_id IN (?, ?)', [userId, otherId]);
    await pool.query('DELETE FROM notification_preferences WHERE user_id IN (?, ?)', [userId, otherId]);
    await pool.query('DELETE FROM demand_levels WHERE reported_by IN (?, ?) AND notes IN (?, ?)', [staff.user_id, staff.user_id, 'notification test', 'restore during test']);
    await pool.query('DELETE FROM users WHERE user_id IN (?, ?)', [userId, otherId]);
    server.close();
  }

  const failed = results.filter((item) => !item.ok);
  console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
  await pool.end();
  process.exit(failed.length ? 1 : 0);
}

main().catch(async (err) => {
  console.error(err.stack || err.message);
  try { await pool.end(); } catch (closeErr) { console.error(closeErr.message); }
  process.exit(1);
});
