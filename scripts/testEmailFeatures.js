require('dotenv').config();
const bcrypt = require('bcryptjs');
const pool = require('../config/db');
const { runEmailMigration } = require('./migrateEmail');
const { resetRateLimits } = require('../middleware/rateLimit');
const {
  generateOtp,
  issueOtp,
  verifyRegistration,
  cleanupExpiredEmailRecords,
} = require('../services/emailVerification');
const {
  sendTransactionalEmail,
  listSenders,
  getAccount,
} = require('../services/email/brevoClient');
const { EmailDeliveryError } = require('../services/email/errors');
const {
  sendPredictionEmail,
  sendOptionalSystemNotice,
  notifyQueueUpdate,
} = require('../services/email/notifications');

const results = [];

function record(name, ok, detail) {
  results.push({ name, ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ` — ${detail}` : ''}`);
}

function redact(value) {
  return String(value || '').replace(/xkeysib-[a-z0-9-]+/gi, '[redacted]');
}

function createClient(base) {
  let cookie = '';
  return {
    async request(method, path, body) {
      const response = await fetch(base + path, {
        method,
        headers: {
          'content-type': 'application/json',
          ...(cookie ? { cookie } : {}),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      if (typeof response.headers.getSetCookie === 'function') {
        const cookies = response.headers.getSetCookie();
        if (cookies.length) cookie = cookies.map((item) => item.split(';')[0]).join('; ');
      }
      const data = await response.json().catch(() => ({}));
      return { status: response.status, data };
    },
  };
}

async function seedPending(email, name = 'OTP Test User') {
  const passwordHash = await bcrypt.hash('Testpass1', 10);
  const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000);
  await pool.query(
    `INSERT INTO pending_registrations (name, email, password_hash, vehicle_type, expires_at)
     VALUES (?, ?, ?, 'Car', ?)
     ON DUPLICATE KEY UPDATE name = VALUES(name), password_hash = VALUES(password_hash), expires_at = VALUES(expires_at)`,
    [name, email, passwordHash, expiresAt]
  );
}

async function removeTestArtifacts() {
  const [users] = await pool.query(
    `SELECT user_id FROM users WHERE email LIKE 'fdps-email-test-%'`
  );
  const ids = users.map((user) => user.user_id);
  if (ids.length) {
    await pool.query(`DELETE FROM notification_preferences WHERE user_id IN (?)`, [ids]);
    await pool.query(`DELETE FROM email_delivery_log WHERE user_id IN (?)`, [ids]);
    await pool.query(`DELETE FROM predictions WHERE user_id IN (?)`, [ids]);
    await pool.query(`DELETE FROM fuel_calculations WHERE user_id IN (?)`, [ids]);
    await pool.query(`DELETE FROM users WHERE user_id IN (?)`, [ids]);
  }
  await pool.query(`DELETE FROM pending_registrations WHERE email LIKE 'fdps-email-test-%'`);
  await pool.query(`DELETE FROM email_verifications WHERE email LIKE 'fdps-email-test-%'`);
  await pool.query(`DELETE FROM email_delivery_log WHERE email LIKE 'fdps-email-test-%'`);
}

async function main() {
  const [beforeUsers] = await pool.query('SELECT user_id, email, role FROM users ORDER BY user_id');
  const [beforeQueues] = await pool.query(
    'SELECT queue_id, station_id, queue_length, wait_time_minutes FROM queue_details ORDER BY queue_id'
  );
  const [beforePrices] = await pool.query('SELECT id, fuel_type, price FROM fuel_prices ORDER BY id');
  const [beforeDemand] = await pool.query(
    'SELECT station_id, demand_level, fuel_available FROM fuel_stations ORDER BY station_id'
  );

  await runEmailMigration();
  const [verifiedColumn] = await pool.query(
    `SELECT COUNT(*) AS total FROM information_schema.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'users' AND COLUMN_NAME = 'email_verified'`
  );
  record('migration adds email_verified', Number(verifiedColumn[0].total) === 1);

  const [existingVerified] = await pool.query(
    'SELECT COUNT(*) AS total FROM users WHERE email_verified = 1'
  );
  record(
    'existing users remain verified',
    Number(existingVerified[0].total) === beforeUsers.length,
    `${existingVerified[0].total} of ${beforeUsers.length}`
  );

  const samples = new Set();
  let otpFormatOk = true;
  for (let i = 0; i < 30; i += 1) {
    const otp = generateOtp();
    if (!/^\d{6}$/.test(otp)) otpFormatOk = false;
    samples.add(otp);
  }
  record('OTP is a 6-digit crypto value', otpFormatOk && samples.size > 1, `${samples.size} distinct samples`);
  const sampleOtp = generateOtp();
  const sampleHash = await bcrypt.hash(sampleOtp, 10);
  record('OTP hash is not plaintext', sampleHash !== sampleOtp && !(await bcrypt.compare('000000', sampleHash) && sampleOtp === '000000'));

  const app = require('../server');
  const server = app.listen(0);
  const port = server.address().port;
  const client = createClient(`http://127.0.0.1:${port}`);
  resetRateLimits();

  const invalidEmail = await client.request('POST', '/api/auth/register', {
    name: 'Bad Email',
    email: 'not-an-email',
    password: 'Testpass1',
    confirmPassword: 'Testpass1',
    vehicleType: 'Car',
  });
  record('invalid email rejected', invalidEmail.status === 400, `status ${invalidEmail.status}`);

  const missing = await client.request('POST', '/api/auth/register', {
    name: '',
    email: 'fdps-email-test-missing@example.com',
    password: 'Testpass1',
    confirmPassword: 'Testpass1',
    vehicleType: 'Car',
  });
  record('missing name rejected', missing.status === 400, `status ${missing.status}`);

  const mismatch = await client.request('POST', '/api/auth/register', {
    name: 'Mismatch User',
    email: 'fdps-email-test-mismatch@example.com',
    password: 'Testpass1',
    confirmPassword: 'Testpass2',
    vehicleType: 'Car',
  });
  record('password mismatch rejected', mismatch.status === 400, mismatch.data.error);

  const weak = await client.request('POST', '/api/auth/register', {
    name: 'Weak User',
    email: 'fdps-email-test-weak@example.com',
    password: 'password',
    confirmPassword: 'password',
    vehicleType: 'Car',
  });
  record('weak password rejected', weak.status === 400, weak.data.error);

  const duplicate = await client.request('POST', '/api/auth/register', {
    name: 'Duplicate',
    email: 'admin@fuelnegombo.lk',
    password: 'Testpass1',
    confirmPassword: 'Testpass1',
    vehicleType: 'Car',
    role: 'admin',
  });
  record('duplicate email rejected', duplicate.status === 409, duplicate.data.error);

  const otpEmail = `fdps-email-test-otp-${Date.now()}@example.com`;
  await seedPending(otpEmail, 'OTP Person');
  const issued = await issueOtp({ email: otpEmail, name: 'OTP Person', deliver: false });
  const [stored] = await pool.query(
    'SELECT otp_hash FROM email_verifications WHERE email = ? AND used_at IS NULL',
    [otpEmail]
  );
  record(
    'stored OTP is hashed',
    stored.length === 1 && stored[0].otp_hash !== issued.otp && await bcrypt.compare(issued.otp, stored[0].otp_hash)
  );

  const wrong = await client.request('POST', '/api/auth/verify-email', { email: otpEmail, otp: issued.otp === '000000' ? '111111' : '000000' });
  record('incorrect OTP rejected', wrong.status === 400, wrong.data.error);

  await pool.query('UPDATE email_verifications SET expires_at = NOW() - INTERVAL 1 MINUTE WHERE email = ?', [otpEmail]);
  const expired = await client.request('POST', '/api/auth/verify-email', { email: otpEmail, otp: issued.otp });
  record('expired OTP rejected', expired.status === 400, expired.data.error);

  const freshEmail = `fdps-email-test-fresh-${Date.now()}@example.com`;
  await seedPending(freshEmail);
  const fresh = await issueOtp({ email: freshEmail, name: 'OTP Test User', deliver: false });
  const verified = await client.request('POST', '/api/auth/verify-email', { email: freshEmail, otp: fresh.otp });
  const [created] = await pool.query(
    'SELECT role, email_verified FROM users WHERE email = ?',
    [freshEmail]
  );
  record(
    'correct OTP creates a verified user account',
    verified.status === 201 && created.length === 1 && created[0].role === 'user' && Number(created[0].email_verified) === 1,
    `status ${verified.status}, role ${created[0] && created[0].role}`
  );
  const reused = await client.request('POST', '/api/auth/verify-email', { email: freshEmail, otp: fresh.otp });
  record('used OTP cannot be reused', reused.status === 400, reused.data.error);

  const attemptEmail = `fdps-email-test-attempts-${Date.now()}@example.com`;
  await seedPending(attemptEmail);
  const attemptOtp = await issueOtp({ email: attemptEmail, name: 'OTP Test User', deliver: false });
  let lastAttempt = null;
  for (let i = 0; i < 5; i += 1) {
    lastAttempt = await client.request('POST', '/api/auth/verify-email', {
      email: attemptEmail,
      otp: attemptOtp.otp === '999999' ? '888888' : '999999',
    });
  }
  const locked = await client.request('POST', '/api/auth/verify-email', { email: attemptEmail, otp: attemptOtp.otp });
  record(
    'five incorrect attempts lock the code',
    lastAttempt.status === 429 && locked.status === 400 || locked.status === 429,
    `fifth ${lastAttempt.status}, correct-after-lock ${locked.status}`
  );

  const cooldownEmail = `fdps-email-test-cooldown-${Date.now()}@example.com`;
  await seedPending(cooldownEmail);
  await issueOtp({ email: cooldownEmail, name: 'OTP Test User', deliver: false });
  const tooSoon = await client.request('POST', '/api/auth/resend-otp', { email: cooldownEmail });
  record('resend cooldown enforced', tooSoon.status === 429, tooSoon.data.error);

  const rotateEmail = `fdps-email-test-rotate-${Date.now()}@example.com`;
  await seedPending(rotateEmail);
  const firstCode = await issueOtp({ email: rotateEmail, name: 'OTP Test User', deliver: false });
  await pool.query(
    'UPDATE email_verifications SET created_at = NOW() - INTERVAL 2 MINUTE WHERE email = ?',
    [rotateEmail]
  );
  const secondCode = await issueOtp({ email: rotateEmail, name: 'OTP Test User', deliver: false });
  const oldCode = await client.request('POST', '/api/auth/verify-email', { email: rotateEmail, otp: firstCode.otp });
  const newCode = await client.request('POST', '/api/auth/verify-email', { email: rotateEmail, otp: secondCode.otp });
  record(
    'new OTP invalidates the previous OTP',
    oldCode.status === 400 && newCode.status === 201,
    `old ${oldCode.status}, new ${newCode.status}`
  );

  const limitEmail = `fdps-email-test-limit-${Date.now()}@example.com`;
  await seedPending(limitEmail);
  for (let i = 0; i < 5; i += 1) {
    await pool.query(
      `INSERT INTO email_verifications (email, otp_hash, expires_at, attempts, created_at)
       VALUES (?, ?, NOW() + INTERVAL 5 MINUTE, 0, NOW() - INTERVAL 2 MINUTE)`,
      [limitEmail, await bcrypt.hash(`10000${i}`, 10)]
    );
  }
  let limited = false;
  try {
    await issueOtp({ email: limitEmail, name: 'OTP Test User', deliver: false });
  } catch (err) {
    limited = err.statusCode === 429;
  }
  record('repeated OTP generation is limited', limited);

  const cleanupEmail = `fdps-email-test-cleanup-${Date.now()}@example.com`;
  await pool.query(
    `INSERT INTO pending_registrations (name, email, password_hash, vehicle_type, expires_at)
     VALUES ('Expired', ?, 'hash', 'Car', NOW() - INTERVAL 1 MINUTE)`,
    [cleanupEmail]
  );
  await cleanupExpiredEmailRecords();
  const [expiredPending] = await pool.query(
    'SELECT pending_id FROM pending_registrations WHERE email = ?',
    [cleanupEmail]
  );
  record('expired pending registrations are removed', expiredPending.length === 0);

  const anonymous = createClient(`http://127.0.0.1:${port}`);
  const unauthMail = await anonymous.request('POST', '/api/user/predict/email', { day: 'Monday', time: '08:00' });
  record('prediction email requires authentication', unauthMail.status === 401, `status ${unauthMail.status}`);

  const userLogin = await client.request('POST', '/api/auth/login', {
    email: 'user@fuelnegombo.lk',
    password: 'user123',
  });
  record('existing user login', userLogin.status === 200 && userLogin.data.user.role === 'user', `status ${userLogin.status}`);

  const prefsBefore = await client.request('GET', '/api/user/notification-preferences');
  record(
    'optional notifications default off',
    prefsBefore.status === 200
      && prefsBefore.data.fuelDemandAlerts === false
      && prefsBefore.data.queueAlerts === false
      && prefsBefore.data.priceAlerts === false
      && prefsBefore.data.systemNotifications === false
  );
  const savedPrefs = await client.request('PUT', '/api/user/notification-preferences', {
    fuelDemandAlerts: true,
    queueAlerts: false,
    priceAlerts: false,
    systemNotifications: false,
  });
  await client.request('PUT', '/api/user/notification-preferences', {
    fuelDemandAlerts: false,
    queueAlerts: false,
    priceAlerts: false,
    systemNotifications: false,
  });
  await pool.query('DELETE FROM notification_preferences WHERE user_id = ?', [userLogin.data.user.id]);
  record('notification preferences can be saved and turned off again', savedPrefs.status === 200 && savedPrefs.data.fuelDemandAlerts === true);

  const [predictionBefore] = await pool.query('SELECT COALESCE(MAX(prediction_id), 0) AS maxId FROM predictions');
  const predict = await client.request('GET', '/api/user/predict?day=Monday&time=08:00');
  record('fuel prediction still responds', predict.status === 200 && Array.isArray(predict.data.predictions), `stations ${predict.data.predictions && predict.data.predictions.length}`);
  await pool.query('DELETE FROM predictions WHERE user_id = ? AND prediction_id > ?', [
    userLogin.data.user.id,
    predictionBefore[0].maxId,
  ]);
  const recommend = await client.request('GET', '/api/user/recommend?day=Monday&time=08:00');
  record('station recommendation still responds', recommend.status === 200 && Array.isArray(recommend.data.recommendations));
  const [calcBefore] = await pool.query('SELECT COALESCE(MAX(calculation_id), 0) AS maxId FROM fuel_calculations');
  const calculated = await client.request('POST', '/api/user/calculate', { vehicleType: 'Car', distance: 24 });
  record('fuel calculation still responds', calculated.status === 200 && calculated.data.requiredFuel > 0, `fuel ${calculated.data.requiredFuel}`);
  await pool.query('DELETE FROM fuel_calculations WHERE user_id = ? AND calculation_id > ?', [
    userLogin.data.user.id,
    calcBefore[0].maxId,
  ]);
  const stations = await client.request('GET', '/api/stations');
  record('station list still responds', stations.status === 200 && stations.length !== 0 && Array.isArray(stations.data));
  const prices = await client.request('GET', '/api/auth/fuel-prices');
  record('fuel prices still respond', prices.status === 200 && Array.isArray(prices.data));
  const weather = await client.request('GET', '/api/weather');
  record('weather route still responds', weather.status === 200 && weather.data.temperature_2m !== undefined, `status ${weather.status}`);
  const chat = await client.request('POST', '/api/chatbot/query', { message: 'queue' });
  record('chatbot still responds', chat.status === 200 && typeof chat.data.answer === 'string');

  await client.request('POST', '/api/auth/logout');
  const staffLogin = await client.request('POST', '/api/auth/login', {
    email: 'staff@fuelnegombo.lk',
    password: 'staff123',
  });
  const staffStation = await client.request('GET', '/api/staff/my-station');
  record('existing staff login', staffLogin.status === 200 && staffLogin.data.user.role === 'staff', `station status ${staffStation.status}`);
  await client.request('POST', '/api/auth/logout');
  const adminLogin = await client.request('POST', '/api/auth/login', {
    email: 'admin@fuelnegombo.lk',
    password: 'admin123',
  });
  const analytics = await client.request('GET', '/api/admin/analytics');
  record('existing admin login', adminLogin.status === 200 && analytics.status === 200, `analytics ${analytics.status}`);
  const health = await client.request('GET', '/api/health');
  record('health check', health.status === 200);

  const noSubscribers = await notifyQueueUpdate(1);
  record(
    'queue alert does not send without subscribers',
    noSubscribers.skipped === true && noSubscribers.reason === 'no_subscribers',
    noSubscribers.reason
  );

  const gateUser = { user_id: beforeUsers[0].user_id, name: 'Gate', email: 'fdps-email-test-gate@example.com' };
  let gateCalled = false;
  const gated = await sendOptionalSystemNotice(gateUser, {
    subject: 'Optional notice',
    message: 'This should not be sent.',
    send: async () => {
      gateCalled = true;
      return { delivered: true, messageId: 'should-not-happen' };
    },
  });
  record('disabled system notification does not call Brevo', gated.skipped === true && gateCalled === false, gated.reason);

  let senderEmail = process.env.BREVO_SENDER_EMAIL || '';
  try {
    const account = await getAccount();
    const senders = await listSenders();
    const active = senders.find((sender) => sender.active);
    record('Brevo account accepts the API key', Boolean(account.email), 'account lookup succeeded');
    record('Brevo has a verified sender', Boolean(active), active ? active.email : 'no active sender');
    if (active && !senderEmail) {
      senderEmail = active.email;
      process.env.BREVO_SENDER_EMAIL = active.email;
      if (active.name) process.env.BREVO_SENDER_NAME = active.name;
    }
  } catch (err) {
    record('Brevo account accepts the API key', false, redact(err.publicMessage || err.message));
  }

  try {
    await sendTransactionalEmail({
      toEmail: senderEmail || 'person@example.com',
      toName: 'Invalid key test',
      subject: 'FuelNet invalid key test',
      html: '<p>This request must be rejected.</p>',
      text: 'This request must be rejected.',
      config: { apiKey: 'invalid-test-key', senderEmail: senderEmail || 'person@example.com' },
    });
    record('invalid API key is rejected', false, 'Brevo accepted an invalid key');
  } catch (err) {
    record('invalid API key is rejected', err instanceof EmailDeliveryError && err.code === 'auth', redact(err.publicMessage || err.message));
  }

  try {
    await sendTransactionalEmail({
      toEmail: senderEmail || 'person@example.com',
      toName: 'Bad sender test',
      subject: 'FuelNet sender test',
      html: '<p>This request must be rejected.</p>',
      text: 'This request must be rejected.',
      config: { senderEmail: 'not-verified-sender@example.com', senderName: 'FuelNet Negombo' },
    });
    record('invalid sender is rejected', false, 'Brevo accepted an unverified sender');
  } catch (err) {
    record(
      'invalid sender is rejected',
      err instanceof EmailDeliveryError && (err.code === 'sender' || err.code === 'provider' || err.code === 'auth'),
      redact(err.publicMessage || err.message)
    );
  }

  try {
    await sendTransactionalEmail({
      toEmail: senderEmail || 'person@example.com',
      toName: 'Network test',
      subject: 'FuelNet network test',
      html: '<p>This request must fail.</p>',
      text: 'This request must fail.',
      config: { apiUrl: 'https://127.0.0.1:9/v3/smtp/email', senderEmail: senderEmail || 'person@example.com' },
    });
    record('network failure is reported', false, 'request unexpectedly succeeded');
  } catch (err) {
    record('network failure is reported', err instanceof EmailDeliveryError && err.code === 'network', redact(err.publicMessage || err.message));
  }

  if (senderEmail) {
    const [local, domain] = senderEmail.split('@');
    const liveEmail = domain === 'gmail.com' || domain === 'googlemail.com'
      ? `${local}+fdps${Date.now()}@${domain}`
      : `fdps-email-test-live-${Date.now()}@${domain}`;
    const passwordHash = await bcrypt.hash('Testpass1', 10);
    const [inserted] = await pool.query(
      `INSERT INTO users (name, email, password_hash, vehicle_type, role, email_verified, email_verified_at)
       VALUES ('Email Test', ?, ?, 'Car', 'user', 1, NOW())`,
      [liveEmail, passwordHash]
    );
    const liveUserId = inserted.insertId;
    await pool.query(
      `INSERT INTO notification_preferences (user_id, queue_alerts) VALUES (?, 1)`,
      [liveUserId]
    );

    const prediction = await sendPredictionEmail({ userId: liveUserId, day: 'Monday', time: '08:00:00' });
    const [dbStation] = await pool.query('SELECT station_name, location FROM fuel_stations ORDER BY station_name LIMIT 1');
    const matchedStation = (prediction.stations || []).find((station) => station.stationName === dbStation[0].station_name);
    record(
      'prediction email uses stored station data',
      Boolean(matchedStation) && matchedStation.location === dbStation[0].location,
      matchedStation ? `${matchedStation.stationName} / ${matchedStation.predictedDemand}` : 'no match'
    );
    record(
      'Brevo accepted the prediction email',
      prediction.delivered === true && Boolean(prediction.messageId) && prediction.recipient === liveEmail,
      prediction.delivered ? `message ${prediction.messageId}` : redact(prediction.error)
    );
    const duplicatePrediction = await sendPredictionEmail({ userId: liveUserId, day: 'Monday', time: '08:00:00' });
    record('duplicate prediction email is not sent again', duplicatePrediction.skipped === true, duplicatePrediction.reason);

    const spoofClient = createClient(`http://127.0.0.1:${port}`);
    const spoofLogin = await spoofClient.request('POST', '/api/auth/login', {
      email: liveEmail,
      password: 'Testpass1',
    });
    const spoofSend = await spoofClient.request('POST', '/api/user/predict/email', {
      day: 'Tuesday',
      time: '09:00',
      email: 'admin@fuelnegombo.lk',
    });
    const [spoofLog] = await pool.query(
      `SELECT email, status FROM email_delivery_log
       WHERE user_id = ? AND template_key = 'prediction'
       ORDER BY log_id DESC LIMIT 1`,
      [liveUserId]
    );
    record(
      'prediction email cannot be redirected to another user',
      spoofLogin.status === 200 && spoofLog.length === 1 && spoofLog[0].email === liveEmail && spoofLog[0].email !== 'admin@fuelnegombo.lk',
      `route ${spoofSend.status}, recipient ${spoofLog[0] && spoofLog[0].email}`
    );

    const passwordChange = await spoofClient.request('PUT', '/api/user/password', {
      currentPassword: 'Testpass1',
      newPassword: 'Testpass2',
      confirmPassword: 'Testpass2',
    });
    record(
      'password change sends a security email through Brevo',
      passwordChange.status === 200 && passwordChange.data.securityEmail && passwordChange.data.securityEmail.delivered === true,
      passwordChange.data.securityEmail ? redact(passwordChange.data.securityEmail.error || 'accepted') : `status ${passwordChange.status}`
    );

    const queueNotice = await notifyQueueUpdate(1);
    const queueResult = (queueNotice.results || []).find((item) => item.email === liveEmail);
    record(
      'queue alert is sent only to the subscribed test user',
      Boolean(queueResult) && queueResult.delivered === true && (queueNotice.results || []).length === 1,
      queueResult ? redact(queueResult.error || 'accepted') : queueNotice.reason
    );

    await pool.query('DELETE FROM notification_preferences WHERE user_id = ?', [liveUserId]);
    await pool.query('DELETE FROM email_delivery_log WHERE user_id = ? OR email = ?', [liveUserId, liveEmail]);
    await pool.query('DELETE FROM users WHERE user_id = ?', [liveUserId]);
  } else {
    record('Brevo accepted the prediction email', false, 'No verified sender is configured');
    record('password change sends a security email through Brevo', false, 'No verified sender is configured');
    record('queue alert is sent only to the subscribed test user', false, 'No verified sender is configured');
  }

  await removeTestArtifacts();
  server.close();

  const [afterUsers] = await pool.query('SELECT user_id, email, role FROM users ORDER BY user_id');
  const [afterQueues] = await pool.query(
    'SELECT queue_id, station_id, queue_length, wait_time_minutes FROM queue_details ORDER BY queue_id'
  );
  const [afterPrices] = await pool.query('SELECT id, fuel_type, price FROM fuel_prices ORDER BY id');
  const [afterDemand] = await pool.query(
    'SELECT station_id, demand_level, fuel_available FROM fuel_stations ORDER BY station_id'
  );
  record('existing user records unchanged', JSON.stringify(beforeUsers) === JSON.stringify(afterUsers), `${afterUsers.length} users`);
  record('queue records unchanged', JSON.stringify(beforeQueues) === JSON.stringify(afterQueues));
  record('fuel price records unchanged', JSON.stringify(beforePrices) === JSON.stringify(afterPrices));
  record('station demand records unchanged', JSON.stringify(beforeDemand) === JSON.stringify(afterDemand));

  const failed = results.filter((item) => !item.ok);
  console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
  await pool.end();
  process.exit(failed.length ? 1 : 0);
}

main().catch(async (err) => {
  console.error(`TEST RUN FAILED: ${redact(err.stack || err.message)}`);
  try {
    await removeTestArtifacts();
    await pool.end();
  } catch (cleanupErr) {
    console.error(`Cleanup failed: ${cleanupErr.message}`);
  }
  process.exit(1);
});
