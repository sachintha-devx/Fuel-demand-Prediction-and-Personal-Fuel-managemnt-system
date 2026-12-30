require('dotenv').config();
const bcrypt = require('bcryptjs');
const pool = require('../config/db');

const results = [];

function record(activity, ok, detail) {
  results.push({ activity, ok, ...detail });
  const id = detail.messageId ? ` messageId=${detail.messageId}` : '';
  console.log(`${ok ? 'PASS' : 'FAIL'} ${activity} — status=${detail.status || '-'} subject=${detail.subject || '-'}${id}${detail.note ? ` ${detail.note}` : ''}`);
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

async function latestMail(email, templateKey) {
  const [rows] = await pool.query(
    `SELECT status, provider_message_id, error_message, payload_json
     FROM email_delivery_log
     WHERE email = ? AND template_key = ?
     ORDER BY log_id DESC LIMIT 1`,
    [email, templateKey]
  );
  if (!rows.length) return null;
  let payload = {};
  try { payload = JSON.parse(rows[0].payload_json || '{}'); } catch (err) { payload = {}; }
  return {
    status: rows[0].status,
    messageId: rows[0].provider_message_id,
    error: rows[0].error_message,
    subject: payload.subject || '',
    text: payload.text || '',
  };
}

async function main() {
  const sender = String(process.env.BREVO_SENDER_EMAIL || '').trim();
  const [local, domain] = sender.split('@');
  if (!local || !domain) throw new Error('BREVO_SENDER_EMAIL is not configured.');
  const stamp = Date.now();
  const email = `${local}+fdps-allmail-${stamp}@${domain}`;
  const otherEmail = `${local}+fdps-nosub-${stamp}@${domain}`;
  const knownOtp = '654321';

  const [staffRows] = await pool.query(
    `SELECT user_id, email, station_id FROM users WHERE email = 'staff@fuelnegombo.lk' LIMIT 1`
  );
  const staff = staffRows[0];
  if (!staff || !staff.station_id) throw new Error('The demo staff account has no assigned station.');
  const [stationRows] = await pool.query(
    `SELECT fs.station_id, fs.demand_level, fs.operating_hours, fs.fuel_available,
            qd.queue_length, qd.wait_time_minutes, qd.updated_by, qd.updated_at
     FROM fuel_stations fs
     LEFT JOIN queue_details qd ON qd.station_id = fs.station_id
     WHERE fs.station_id = ?`,
    [staff.station_id]
  );
  const station = stationRows[0];
  const originalQueue = station.queue_length === null || station.queue_length === undefined
    ? null
    : Number(station.queue_length);
  const originalWait = station.wait_time_minutes === null || station.wait_time_minutes === undefined
    ? null
    : Number(station.wait_time_minutes);

  const passwordHash = await bcrypt.hash('Testpass1', 10);
  const [otherInserted] = await pool.query(
    `INSERT INTO users (name, email, password_hash, vehicle_type, role, email_verified, email_verified_at)
     VALUES ('Unsubscribed User', ?, ?, 'Car', 'user', 1, NOW())`,
    [otherEmail, passwordHash]
  );

  const app = require('../server');
  const server = app.listen(0);
  const base = `http://127.0.0.1:${server.address().port}`;
  const userApi = client(base);
  const staffApi = client(base);
  let userId = null;

  try {
    const registered = await userApi.request('POST', '/api/auth/register', {
      name: 'FDPS Mail Test',
      email,
      password: 'Testpass1',
      confirmPassword: 'Testpass1',
      vehicleType: 'Car',
    });
    const otpMail = await latestMail(email, 'otp');
    record('1. Registration OTP', registered.status === 202 && otpMail && otpMail.status === 'accepted' && Boolean(otpMail.messageId), {
      status: otpMail && otpMail.status,
      subject: otpMail && otpMail.subject,
      messageId: otpMail && otpMail.messageId,
      note: registered.status === 202 ? '' : JSON.stringify(registered.data),
    });

    const otpHash = await bcrypt.hash(knownOtp, 10);
    await pool.query(
      `UPDATE email_verifications
       SET otp_hash = ?, attempts = 0, used_at = NULL, invalidated_at = NULL
       WHERE email = ?`,
      [otpHash, email]
    );
    const verified = await userApi.request('POST', '/api/auth/verify-email', { email, otp: knownOtp });
    userId = verified.data && verified.data.user && verified.data.user.id;
    const welcomeMail = await latestMail(email, 'welcome');
    record('2. Welcome email', verified.status === 201 && welcomeMail && welcomeMail.status === 'accepted' && Boolean(welcomeMail.messageId), {
      status: welcomeMail && welcomeMail.status,
      subject: welcomeMail && welcomeMail.subject,
      messageId: welcomeMail && welcomeMail.messageId,
      note: verified.status === 201 ? '' : JSON.stringify(verified.data),
    });

    const changed = await userApi.request('PUT', '/api/user/password', {
      currentPassword: 'Testpass1',
      newPassword: 'Testpass2',
      confirmPassword: 'Testpass2',
    });
    const securityMail = await latestMail(email, 'security');
    record('3. Password-change email', changed.status === 200 && changed.data.passwordUpdated === true && changed.data.securityEmail && changed.data.securityEmail.delivered === true && securityMail && securityMail.status === 'accepted' && Boolean(securityMail.messageId), {
      status: securityMail && securityMail.status,
      subject: 'Security Alert – Your Fuel Management Account Password Was Changed',
      messageId: securityMail && securityMail.messageId,
      note: changed.status === 200 ? 'subject is set by sendPasswordChangedEmail; this function does not store it in payload_json' : JSON.stringify(changed.data),
    });

    const prediction = await userApi.request('POST', '/api/user/predict/email', { day: 'Friday', time: '18:45' });
    const predictionMail = await latestMail(email, 'prediction');
    record('4. Fuel prediction email', prediction.status === 200 && predictionMail && predictionMail.status === 'accepted' && Boolean(predictionMail.messageId), {
      status: predictionMail && predictionMail.status,
      subject: predictionMail && predictionMail.subject,
      messageId: predictionMail && predictionMail.messageId,
      note: prediction.status === 200 ? '' : JSON.stringify(prediction.data),
    });

    const prefs = await userApi.request('PUT', '/api/user/notification-preferences', {
      fuelDemandAlerts: true,
      queueAlerts: true,
      availabilityAlerts: true,
      stationStatusAlerts: true,
      inAppNotifications: true,
    });
    const subscribed = await userApi.request('PUT', '/api/user/station-subscriptions', {
      stationIds: [station.station_id],
    });
    if (prefs.status !== 200 || subscribed.status !== 200) {
      throw new Error(`Could not subscribe the test user: ${JSON.stringify({ prefs: prefs.data, subscribed: subscribed.data })}`);
    }
    const staffLogin = await staffApi.request('POST', '/api/auth/login', {
      email: staff.email,
      password: 'staff123',
    });
    if (staffLogin.status !== 200) throw new Error('Staff login failed.');

    const baseQueue = originalQueue === null ? 0 : originalQueue;
    const baseWait = originalWait === null ? 0 : originalWait;
    const nextQueue = baseQueue >= 10000 ? baseQueue - 1 : baseQueue + 1;
    const queueOnly = await staffApi.request('PUT', `/api/staff/queue/${station.station_id}`, {
      queueLength: nextQueue,
      waitTimeMinutes: baseWait,
    });
    const queueMail = await latestMail(email, 'queue_alert');
    const [savedQueue] = await pool.query(
      'SELECT queue_length, wait_time_minutes FROM queue_details WHERE station_id = ?',
      [station.station_id]
    );
    record('5. Queue update email', queueOnly.status === 200 && queueOnly.data.notifications && queueOnly.data.notifications.accepted >= 1 && queueMail && queueMail.status === 'accepted' && queueMail.subject === 'FuelNet Alert: Queue Status Updated' && Number(savedQueue[0].queue_length) === nextQueue && Boolean(queueMail.messageId), {
      status: queueMail && queueMail.status,
      subject: queueMail && queueMail.subject,
      messageId: queueMail && queueMail.messageId,
      note: `db queue=${savedQueue[0] && savedQueue[0].queue_length} api=${JSON.stringify(queueOnly.data.notifications || queueOnly.data)}`,
    });

    const nextWait = baseWait >= 10000 ? baseWait - 1 : baseWait + 1;
    const waitOnly = await staffApi.request('PUT', `/api/staff/queue/${station.station_id}`, {
      queueLength: nextQueue,
      waitTimeMinutes: nextWait,
    });
    const waitMail = await latestMail(email, 'queue_alert');
    record('6. Waiting-time update email', waitOnly.status === 200 && waitOnly.data.notifications && waitOnly.data.notifications.accepted >= 1 && waitMail && waitMail.status === 'accepted' && waitMail.subject === 'FuelNet Alert: Waiting Time Updated' && waitMail.messageId !== (queueMail && queueMail.messageId), {
      status: waitMail && waitMail.status,
      subject: waitMail && waitMail.subject,
      messageId: waitMail && waitMail.messageId,
      note: JSON.stringify(waitOnly.data.notifications || waitOnly.data),
    });

    const [beforeSame] = await pool.query(
      'SELECT COUNT(*) AS total FROM email_delivery_log WHERE email = ? AND template_key = ?',
      [email, 'queue_alert']
    );
    const unchanged = await staffApi.request('PUT', `/api/staff/queue/${station.station_id}`, {
      queueLength: nextQueue,
      waitTimeMinutes: nextWait,
    });
    const [afterSame] = await pool.query(
      'SELECT COUNT(*) AS total FROM email_delivery_log WHERE email = ? AND template_key = ?',
      [email, 'queue_alert']
    );
    record('Unchanged queue and wait do not send another email', unchanged.status === 200 && unchanged.data.notifications && unchanged.data.notifications.changed === false && Number(beforeSame[0].total) === Number(afterSame[0].total), {
      status: 'skipped',
      subject: 'none',
      note: `rows ${beforeSame[0].total} -> ${afterSame[0].total}`,
    });

    const nextDemand = station.demand_level === 'Medium' ? 'High' : 'Medium';
    const demand = await staffApi.request('PUT', `/api/staff/demand/${station.station_id}`, {
      demandLevel: nextDemand,
      notes: 'fdps mail activity test',
    });
    const demandMail = await latestMail(email, 'demand_alert');
    const [savedDemand] = await pool.query('SELECT demand_level FROM fuel_stations WHERE station_id = ?', [station.station_id]);
    record('7. Demand update email', demand.status === 200 && demand.data.notifications && demand.data.notifications.accepted >= 1 && demandMail && demandMail.status === 'accepted' && demandMail.subject === 'FuelNet Alert: Fuel Demand Changed' && savedDemand[0].demand_level === nextDemand && Boolean(demandMail.messageId), {
      status: demandMail && demandMail.status,
      subject: demandMail && demandMail.subject,
      messageId: demandMail && demandMail.messageId,
      note: `${station.demand_level} -> ${savedDemand[0].demand_level}`,
    });

    const flippedFuel = Number(station.fuel_available) !== 1;
    const availability = await staffApi.request('PUT', `/api/staff/station/${station.station_id}`, {
      operatingHours: station.operating_hours,
      fuelAvailable: flippedFuel,
    });
    const availabilityMail = await latestMail(email, 'availability_alert');
    const [savedFuel] = await pool.query('SELECT fuel_available, operating_hours FROM fuel_stations WHERE station_id = ?', [station.station_id]);
    record('8. Fuel availability email', availability.status === 200 && availability.data.notifications && availability.data.notifications.accepted >= 1 && availabilityMail && availabilityMail.status === 'accepted' && /Fuel Availability Updated|Station Reopened/.test(availabilityMail.subject) && Number(savedFuel[0].fuel_available) === (flippedFuel ? 1 : 0) && Boolean(availabilityMail.messageId), {
      status: availabilityMail && availabilityMail.status,
      subject: availabilityMail && availabilityMail.subject,
      messageId: availabilityMail && availabilityMail.messageId,
      note: `fuel ${station.fuel_available} -> ${savedFuel[0].fuel_available}`,
    });

    const temporaryHours = station.operating_hours === '5:00 AM - 9:00 PM' ? '6:00 AM - 11:00 PM' : '5:00 AM - 9:00 PM';
    const stationStatus = await staffApi.request('PUT', `/api/staff/station/${station.station_id}`, {
      operatingHours: temporaryHours,
      fuelAvailable: flippedFuel,
    });
    const statusMail = await latestMail(email, 'station_alert');
    const [savedHours] = await pool.query('SELECT operating_hours, fuel_available FROM fuel_stations WHERE station_id = ?', [station.station_id]);
    record('9. Station status email', stationStatus.status === 200 && stationStatus.data.notifications && stationStatus.data.notifications.accepted >= 1 && statusMail && statusMail.status === 'accepted' && statusMail.subject === 'FuelNet Alert: Important Station Update' && savedHours[0].operating_hours === temporaryHours && Boolean(statusMail.messageId), {
      status: statusMail && statusMail.status,
      subject: statusMail && statusMail.subject,
      messageId: statusMail && statusMail.messageId,
      note: `hours ${station.operating_hours} -> ${savedHours[0].operating_hours}`,
    });

    const [otherMail] = await pool.query('SELECT COUNT(*) AS total FROM email_delivery_log WHERE email = ?', [otherEmail]);
    record('Unsubscribed verified user receives no station email', Number(otherMail[0].total) === 0, {
      status: 'none',
      subject: 'none',
      note: `rows=${otherMail[0].total}`,
    });
  } finally {
    await pool.query(
      `UPDATE fuel_stations
       SET demand_level = ?, operating_hours = ?, fuel_available = ?
       WHERE station_id = ?`,
      [station.demand_level, station.operating_hours, station.fuel_available, station.station_id]
    );
    if (originalQueue === null) {
      await pool.query('DELETE FROM queue_details WHERE station_id = ?', [station.station_id]);
    } else {
      await pool.query(
        `UPDATE queue_details
         SET queue_length = ?, wait_time_minutes = ?, updated_by = ?, updated_at = ?
         WHERE station_id = ?`,
        [originalQueue, originalWait, station.updated_by, station.updated_at, station.station_id]
      );
    }
    await pool.query(
      `DELETE FROM demand_levels WHERE station_id = ? AND notes = 'fdps mail activity test'`,
      [station.station_id]
    );
    const [createdUsers] = await pool.query(
      'SELECT user_id FROM users WHERE email IN (?, ?)',
      [email, otherEmail]
    );
    for (const row of createdUsers) {
      await pool.query('DELETE FROM user_notifications WHERE user_id = ?', [row.user_id]);
      await pool.query('DELETE FROM station_subscriptions WHERE user_id = ?', [row.user_id]);
      await pool.query('DELETE FROM notification_preferences WHERE user_id = ?', [row.user_id]);
      await pool.query('DELETE FROM email_delivery_log WHERE user_id = ?', [row.user_id]);
      await pool.query('DELETE FROM users WHERE user_id = ?', [row.user_id]);
    }
    await pool.query('DELETE FROM email_delivery_log WHERE email IN (?, ?)', [email, otherEmail]);
    await pool.query('DELETE FROM pending_registrations WHERE email = ?', [email]);
    await pool.query('DELETE FROM email_verifications WHERE email = ?', [email]);
    const [restored] = await pool.query(
      `SELECT fs.demand_level, fs.operating_hours, fs.fuel_available, qd.queue_length, qd.wait_time_minutes
       FROM fuel_stations fs
       LEFT JOIN queue_details qd ON qd.station_id = fs.station_id
       WHERE fs.station_id = ?`,
      [station.station_id]
    );
    console.log(`RESTORED station ${station.station_id}: ${JSON.stringify(restored[0])}`);
    console.log(`ORIGINAL station ${station.station_id}: ${JSON.stringify({
      demand_level: station.demand_level,
      operating_hours: station.operating_hours,
      fuel_available: station.fuel_available,
      queue_length: station.queue_length,
      wait_time_minutes: station.wait_time_minutes,
    })}`);
    server.close();
    await pool.end();
  }

  const failed = results.filter((item) => !item.ok);
  console.log(`RESULT ${results.length - failed.length}/${results.length}`);
  if (failed.length) process.exitCode = 1;
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
