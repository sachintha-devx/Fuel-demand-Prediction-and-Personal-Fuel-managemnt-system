require('dotenv').config();
const fs = require('fs');
const path = require('path');
const bcrypt = require('bcryptjs');
const pool = require('../config/db');
const { runEmailMigration } = require('./migrateEmail');
const { runProfileMigration } = require('./migrateProfile');
const { securityEmail } = require('../services/email/templates');
const { detectImage } = require('../services/profilePhoto');

const results = [];
function record(name, ok, detail) {
  results.push({ name, ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ` — ${detail}` : ''}`);
}

function client(base) {
  let cookie = '';
  return {
    async request(method, urlPath, body, form) {
      const response = await fetch(base + urlPath, {
        method,
        headers: form ? (cookie ? { cookie } : {}) : { 'content-type': 'application/json', ...(cookie ? { cookie } : {}) },
        body: form || (body === undefined ? undefined : JSON.stringify(body)),
      });
      const setCookie = typeof response.headers.getSetCookie === 'function' ? response.headers.getSetCookie() : [];
      if (setCookie.length) cookie = setCookie.map((item) => item.split(';')[0]).join('; ');
      const data = await response.json().catch(() => ({}));
      return { status: response.status, data };
    },
  };
}

async function main() {
  const [beforeUsers] = await pool.query('SELECT user_id, email, role FROM users ORDER BY user_id');
  await runEmailMigration();
  await runProfileMigration();
  const [columns] = await pool.query(
    `SELECT COLUMN_NAME FROM information_schema.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'users'
       AND COLUMN_NAME IN ('phone','vehicle_model','profile_photo','pending_email')`
  );
  record('profile columns exist', columns.length === 4, `${columns.length} columns`);

  const passwordMail = securityEmail({
    name: 'Test User',
    subject: 'Security Alert – Your Fuel Management Account Password Was Changed',
    eventText: 'Your Fuel Management account password was changed. If you did not make this change, contact your system administrator immediately.',
    occurredAt: '20 Nov 2026, 02:00 pm',
  });
  record(
    'password email has the required subject and no password value',
    passwordMail.subject === 'Security Alert – Your Fuel Management Account Password Was Changed'
      && !passwordMail.text.includes('Testpass')
      && passwordMail.text.includes('contact your system administrator'),
    passwordMail.subject
  );
  record('image check accepts PNG and rejects text', detectImage(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64')) === 'png' && detectImage(Buffer.from('not an image')) === null);

  const app = require('../server');
  const server = app.listen(0);
  const base = `http://127.0.0.1:${server.address().port}`;
  const api = client(base);
  const sender = String(process.env.BREVO_SENDER_EMAIL || '').trim();
  const [local, domain] = sender.split('@');
  const email = local && domain
    ? `${local}+fdps-profile-${Date.now()}@${domain}`
    : `fdps-profile-test-${Date.now()}@example.com`;
  const passwordHash = await bcrypt.hash('Testpass1', 10);
  const [inserted] = await pool.query(
    `INSERT INTO users (name, email, password_hash, vehicle_type, role, email_verified, email_verified_at)
     VALUES ('Profile Test', ?, ?, 'Car', 'user', 1, NOW())`,
    [email, passwordHash]
  );
  const userId = inserted.insertId;
  const login = await api.request('POST', '/api/auth/login', { email, password: 'Testpass1' });
  record('profile test user can log in', login.status === 200, `status ${login.status}`);

  const profile = await api.request('GET', '/api/user/profile');
  record('profile shows current details', profile.status === 200 && profile.data.email === email && profile.data.role === 'user');
  const updated = await api.request('PUT', '/api/user/profile', {
    name: 'Profile Updated',
    phone: '0771234567',
    vehicleType: 'Motorcycle',
    vehicleModel: 'Honda Dio',
    role: 'admin',
  });
  const again = await api.request('GET', '/api/user/profile');
  record(
    'profile update keeps the user role',
    updated.status === 200 && again.data.name === 'Profile Updated' && again.data.phone === '0771234567' && again.data.vehicleModel === 'Honda Dio' && again.data.role === 'user'
  );

  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
  const good = new FormData();
  good.append('photo', new Blob([png], { type: 'image/png' }), 'avatar.png');
  const uploaded = await api.request('POST', '/api/user/profile/photo', null, good);
  record('PNG profile photo uploads', uploaded.status === 200 && String(uploaded.data.profilePhoto).startsWith('/uploads/profiles/'), uploaded.data.profilePhoto);
  const firstPath = uploaded.data.profilePhoto;
  const bad = new FormData();
  bad.append('photo', new Blob([Buffer.from('hello')], { type: 'image/png' }), 'avatar.png');
  const rejected = await api.request('POST', '/api/user/profile/photo', null, bad);
  record('non-image upload is rejected', rejected.status === 400, rejected.data.error);
  const replacement = new FormData();
  replacement.append('photo', new Blob([png], { type: 'image/png' }), 'next.png');
  const replaced = await api.request('POST', '/api/user/profile/photo', null, replacement);
  const oldFile = path.join(__dirname, '..', 'public', firstPath || '');
  record('replacement removes the previous upload', replaced.status === 200 && firstPath !== replaced.data.profilePhoto && !fs.existsSync(oldFile));

  const logo = path.join(__dirname, '..', 'public', 'images', 'logo.png');
  const logoBefore = fs.existsSync(logo) ? fs.statSync(logo).size : null;
  await pool.query('UPDATE users SET profile_photo = ? WHERE user_id = ?', ['/images/logo.png', userId]);
  const removedUnsafe = await api.request('DELETE', '/api/user/profile/photo');
  const logoAfter = fs.existsSync(logo) ? fs.statSync(logo).size : null;
  record('removing a photo does not delete shared assets', removedUnsafe.status === 200 && logoBefore === logoAfter);

  const wrong = await api.request('PUT', '/api/user/password', { currentPassword: 'wrong', newPassword: 'Testpass2', confirmPassword: 'Testpass2' });
  const weak = await api.request('PUT', '/api/user/password', { currentPassword: 'Testpass1', newPassword: 'password', confirmPassword: 'password' });
  const mismatch = await api.request('PUT', '/api/user/password', { currentPassword: 'Testpass1', newPassword: 'Testpass2', confirmPassword: 'Testpass3' });
  record('bad password changes are rejected', wrong.status === 401 && weak.status === 400 && mismatch.status === 400, `${wrong.status}/${weak.status}/${mismatch.status}`);

  const changed = await api.request('PUT', '/api/user/password', { currentPassword: 'Testpass1', newPassword: 'Testpass2', confirmPassword: 'Testpass2' });
  const fresh = client(base);
  const newLogin = await fresh.request('POST', '/api/auth/login', { email, password: 'Testpass2' });
  const oldLogin = await client(base).request('POST', '/api/auth/login', { email, password: 'Testpass1' });
  record(
    'successful password change allows only the new password and Brevo accepts the alert',
    changed.status === 200 && changed.data.passwordUpdated === true && changed.data.securityEmail.delivered === true && newLogin.status === 200 && oldLogin.status === 401,
    `email ${changed.data.securityEmail && changed.data.securityEmail.delivered}`
  );

  const originalKey = process.env.BREVO_API_KEY;
  process.env.BREVO_API_KEY = 'invalid-test-key';
  const duringFailure = await fresh.request('PUT', '/api/user/password', { currentPassword: 'Testpass2', newPassword: 'Testpass3', confirmPassword: 'Testpass3' });
  process.env.BREVO_API_KEY = originalKey;
  const afterFailure = await client(base).request('POST', '/api/auth/login', { email, password: 'Testpass3' });
  record(
    'password remains updated when Brevo rejects the security email',
    duringFailure.status === 200 && duringFailure.data.passwordUpdated === true && duringFailure.data.securityEmail.delivered === false && afterFailure.status === 200,
    duringFailure.data.securityEmail && duringFailure.data.securityEmail.error
  );

  const forbidden = await api.request('GET', '/api/admin/analytics');
  record('user cannot open admin analytics', forbidden.status === 401 || forbidden.status === 403, `status ${forbidden.status}`);
  const health = await api.request('GET', '/api/health');
  const predict = await fresh.request('GET', '/api/user/predict?day=Monday&time=08:00');
  record('prediction still responds', health.status === 200 && predict.status === 200 && Array.isArray(predict.data.predictions));
  if (predict.status === 200) {
    await pool.query('DELETE FROM predictions WHERE user_id = ?', [userId]);
  }

  const notes = await fresh.request('GET', '/api/user/notifications');
  record('password change creates a personal notification', notes.status === 200 && notes.data.some((item) => item.title === 'Password changed'));

  await pool.query('DELETE FROM user_notifications WHERE user_id = ?', [userId]);
  await pool.query('DELETE FROM email_delivery_log WHERE user_id = ? OR email = ?', [userId, email]);
  await pool.query('DELETE FROM users WHERE user_id = ?', [userId]);
  const uploads = path.join(__dirname, '..', 'public', 'uploads', 'profiles');
  if (fs.existsSync(uploads)) {
    fs.readdirSync(uploads).filter((name) => name.startsWith(`${userId}-`)).forEach((name) => fs.unlinkSync(path.join(uploads, name)));
  }
  server.close();
  const [afterUsers] = await pool.query('SELECT user_id, email, role FROM users ORDER BY user_id');
  record('existing users unchanged', JSON.stringify(beforeUsers) === JSON.stringify(afterUsers), `${afterUsers.length} users`);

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
