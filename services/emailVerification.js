const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const pool = require('../config/db');
const { AuthFlowError } = require('./email/errors');
const { validateRegistration, validateEmail } = require('./validators');
const { sendOtpEmail, sendEmailChangeOtp } = require('./email/notifications');

const OTP_TTL_MS = 5 * 60 * 1000;
const RESEND_COOLDOWN_MS = 60 * 1000;
const MAX_ATTEMPTS = 5;
const MAX_OTPS_PER_HOUR = 5;
const PENDING_TTL_MS = 24 * 60 * 60 * 1000;

function generateOtp() {
  return String(crypto.randomInt(0, 1000000)).padStart(6, '0');
}

async function assertOtpLimits(email) {
  const [recent] = await pool.query(
    `SELECT created_at FROM email_verifications
     WHERE email = ?
     ORDER BY verification_id DESC
     LIMIT 1`,
    [email]
  );
  if (recent.length) {
    const elapsed = Date.now() - new Date(recent[0].created_at).getTime();
    if (elapsed < RESEND_COOLDOWN_MS) {
      const wait = Math.ceil((RESEND_COOLDOWN_MS - elapsed) / 1000);
      throw new AuthFlowError(`Please wait ${wait} seconds before requesting a new code.`, 429);
    }
  }

  const [countRows] = await pool.query(
    `SELECT COUNT(*) AS total FROM email_verifications
     WHERE email = ? AND created_at > NOW() - INTERVAL 1 HOUR`,
    [email]
  );
  if (Number(countRows[0].total) >= MAX_OTPS_PER_HOUR) {
    throw new AuthFlowError('Too many verification codes were requested. Please try again later.', 429);
  }
}

async function storeOtp(email, otpHash) {
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    await conn.query(
      `UPDATE email_verifications
       SET invalidated_at = NOW()
       WHERE email = ? AND used_at IS NULL AND invalidated_at IS NULL`,
      [email]
    );
    const expiresAt = new Date(Date.now() + OTP_TTL_MS);
    await conn.query(
      `INSERT INTO email_verifications (email, otp_hash, expires_at, attempts)
       VALUES (?, ?, ?, 0)`,
      [email, otpHash, expiresAt]
    );
    await conn.commit();
    return expiresAt;
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
}

async function issueOtp({ email, name, deliver = true }) {
  await assertOtpLimits(email);
  const otp = generateOtp();
  const otpHash = await bcrypt.hash(otp, 10);

  if (deliver) {
    const sent = await sendOtpEmail({ email, name, otp });
    if (!sent.delivered) {
      throw new AuthFlowError(sent.error || 'Verification email could not be sent.', 502);
    }
  }

  const expiresAt = await storeOtp(email, otpHash);
  return {
    expiresAt,
    ...(deliver ? {} : { otp }),
  };
}

async function upsertPending(registration) {
  const expiresAt = new Date(Date.now() + PENDING_TTL_MS);
  await pool.query(
    `INSERT INTO pending_registrations (name, email, password_hash, vehicle_type, expires_at)
     VALUES (?, ?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE
       name = VALUES(name),
       password_hash = VALUES(password_hash),
       vehicle_type = VALUES(vehicle_type),
       expires_at = VALUES(expires_at)`,
    [
      registration.name,
      registration.email,
      registration.passwordHash,
      registration.vehicleType,
      expiresAt,
    ]
  );
}

async function startRegistration(body) {
  const validated = validateRegistration(body);
  if (validated.error) {
    throw new AuthFlowError(validated.error, 400);
  }
  const registration = validated.value;

  const [existing] = await pool.query('SELECT user_id FROM users WHERE email = ?', [registration.email]);
  if (existing.length) {
    throw new AuthFlowError('Email already registered', 409);
  }

  await assertOtpLimits(registration.email);
  const passwordHash = await bcrypt.hash(registration.password, 10);
  await upsertPending({ ...registration, passwordHash });

  await issueOtp({ email: registration.email, name: registration.name, deliver: true });

  return {
    message: 'Verification code sent',
    verificationRequired: true,
    email: registration.email,
    expiresInSeconds: OTP_TTL_MS / 1000,
    resendCooldownSeconds: RESEND_COOLDOWN_MS / 1000,
  };
}

async function resendOtp(email) {
  const emailError = validateEmail(email);
  if (emailError) throw new AuthFlowError(emailError, 400);
  const normalized = email.trim();

  const [pendingRows] = await pool.query(
    'SELECT name, expires_at FROM pending_registrations WHERE email = ?',
    [normalized]
  );
  if (!pendingRows.length || new Date(pendingRows[0].expires_at) < new Date()) {
    throw new AuthFlowError('No pending registration was found for this email. Please register again.', 404);
  }

  await issueOtp({ email: normalized, name: pendingRows[0].name, deliver: true });
  return {
    message: 'Verification code sent',
    email: normalized,
    expiresInSeconds: OTP_TTL_MS / 1000,
    resendCooldownSeconds: RESEND_COOLDOWN_MS / 1000,
  };
}

async function verificationStatus(email) {
  const emailError = validateEmail(email || '');
  if (emailError) throw new AuthFlowError(emailError, 400);
  const normalized = email.trim();
  const [pendingRows] = await pool.query(
    'SELECT expires_at FROM pending_registrations WHERE email = ?',
    [normalized]
  );
  const pending = pendingRows.length > 0 && new Date(pendingRows[0].expires_at) >= new Date();
  if (!pending) {
    return { pending: false };
  }

  const [otpRows] = await pool.query(
    `SELECT expires_at, attempts, created_at
     FROM email_verifications
     WHERE email = ? AND used_at IS NULL AND invalidated_at IS NULL
     ORDER BY verification_id DESC
     LIMIT 1`,
    [normalized]
  );
  const active = otpRows[0];
  const expiresInSeconds = active
    ? Math.max(0, Math.ceil((new Date(active.expires_at).getTime() - Date.now()) / 1000))
    : 0;
  const cooldownMs = active ? RESEND_COOLDOWN_MS - (Date.now() - new Date(active.created_at).getTime()) : 0;
  return {
    pending: true,
    expiresInSeconds,
    resendCooldownSeconds: Math.max(0, Math.ceil(cooldownMs / 1000)),
    attemptsRemaining: active ? Math.max(0, MAX_ATTEMPTS - Number(active.attempts)) : 0,
  };
}

async function verifyRegistration({ email, otp }) {
  const emailError = validateEmail(email || '');
  if (emailError) throw new AuthFlowError(emailError, 400);
  const code = typeof otp === 'string' ? otp.trim() : '';
  if (!/^\d{6}$/.test(code)) {
    throw new AuthFlowError('Enter the 6-digit verification code.', 400);
  }
  const normalized = email.trim();

  const conn = await pool.getConnection();
  let finished = false;
  try {
    await conn.beginTransaction();
    const [pendingRows] = await conn.query(
      `SELECT pending_id, name, email, password_hash, vehicle_type, expires_at
       FROM pending_registrations WHERE email = ? FOR UPDATE`,
      [normalized]
    );
    if (!pendingRows.length || new Date(pendingRows[0].expires_at) < new Date()) {
      const [usedRows] = await conn.query(
        `SELECT verification_id FROM email_verifications
         WHERE email = ? AND used_at IS NOT NULL
         ORDER BY verification_id DESC LIMIT 1`,
        [normalized]
      );
      if (usedRows.length && pendingRows.length === 0) {
        throw new AuthFlowError('This verification code has already been used.', 400);
      }
      throw new AuthFlowError('This registration has expired. Please register again.', 400);
    }

    const [otpRows] = await conn.query(
      `SELECT verification_id, otp_hash, expires_at, attempts, used_at, invalidated_at
       FROM email_verifications
       WHERE email = ? AND used_at IS NULL AND invalidated_at IS NULL
       ORDER BY verification_id DESC
       LIMIT 1
       FOR UPDATE`,
      [normalized]
    );
    if (!otpRows.length) {
      throw new AuthFlowError('Invalid or expired verification code.', 400);
    }

    const record = otpRows[0];
    if (new Date(record.expires_at) < new Date()) {
      throw new AuthFlowError('Verification code has expired. Request a new code.', 400);
    }
    if (Number(record.attempts) >= MAX_ATTEMPTS) {
      await conn.query(
        'UPDATE email_verifications SET invalidated_at = NOW() WHERE verification_id = ?',
        [record.verification_id]
      );
      await conn.commit();
      finished = true;
      throw new AuthFlowError('Too many incorrect attempts. Request a new verification code.', 429);
    }

    const matches = await bcrypt.compare(code, record.otp_hash);
    if (!matches) {
      const attempts = Number(record.attempts) + 1;
      await conn.query(
        `UPDATE email_verifications
         SET attempts = ?, invalidated_at = IF(? >= ?, NOW(), invalidated_at)
         WHERE verification_id = ?`,
        [attempts, attempts, MAX_ATTEMPTS, record.verification_id]
      );
      await conn.commit();
      finished = true;
      const remaining = MAX_ATTEMPTS - attempts;
      throw new AuthFlowError(
        remaining > 0
          ? `Incorrect verification code. ${remaining} attempts remaining.`
          : 'Too many incorrect attempts. Request a new verification code.',
        remaining > 0 ? 400 : 429
      );
    }

    await conn.query(
      'UPDATE email_verifications SET used_at = NOW() WHERE verification_id = ?',
      [record.verification_id]
    );

    const pending = pendingRows[0];
    const [result] = await conn.query(
      `INSERT INTO users (name, email, password_hash, vehicle_type, role, email_verified, email_verified_at)
       VALUES (?, ?, ?, ?, 'user', 1, NOW())`,
      [pending.name, pending.email, pending.password_hash, pending.vehicle_type]
    );
    await conn.query('DELETE FROM pending_registrations WHERE pending_id = ?', [pending.pending_id]);
    await conn.commit();
    finished = true;

    return {
      user_id: result.insertId,
      name: pending.name,
      email: pending.email,
      role: 'user',
      vehicle_type: pending.vehicle_type,
      station_id: null,
    };
  } catch (err) {
    if (!finished) {
      await conn.rollback();
    }
    if (err.code === 'ER_DUP_ENTRY') {
      throw new AuthFlowError('Email already registered', 409);
    }
    throw err;
  } finally {
    conn.release();
  }
}

async function issueEmailChangeOtp({ email, name }) {
  const normalized = email.trim();
  await assertOtpLimits(normalized);
  const otp = generateOtp();
  const otpHash = await bcrypt.hash(otp, 10);
  const sent = await sendEmailChangeOtp({ email: normalized, name, otp });
  if (!sent.delivered) {
    throw new AuthFlowError(sent.error || 'Verification email could not be sent.', 502);
  }
  await storeOtp(normalized, otpHash);
  return { expiresInSeconds: OTP_TTL_MS / 1000 };
}

async function consumeOtp(email, otp) {
  const emailError = validateEmail(email || '');
  if (emailError) throw new AuthFlowError(emailError, 400);
  const code = typeof otp === 'string' ? otp.trim() : '';
  if (!/^\d{6}$/.test(code)) {
    throw new AuthFlowError('Enter the 6-digit verification code.', 400);
  }
  const normalized = email.trim();
  const conn = await pool.getConnection();
  let finished = false;
  try {
    await conn.beginTransaction();
    const [otpRows] = await conn.query(
      `SELECT verification_id, otp_hash, expires_at, attempts
       FROM email_verifications
       WHERE email = ? AND used_at IS NULL AND invalidated_at IS NULL
       ORDER BY verification_id DESC
       LIMIT 1
       FOR UPDATE`,
      [normalized]
    );
    if (!otpRows.length) {
      throw new AuthFlowError('Invalid or expired verification code.', 400);
    }
    const record = otpRows[0];
    if (new Date(record.expires_at) < new Date()) {
      throw new AuthFlowError('Verification code has expired. Request a new code.', 400);
    }
    if (Number(record.attempts) >= MAX_ATTEMPTS) {
      await conn.query(
        'UPDATE email_verifications SET invalidated_at = NOW() WHERE verification_id = ?',
        [record.verification_id]
      );
      await conn.commit();
      finished = true;
      throw new AuthFlowError('Too many incorrect attempts. Request a new verification code.', 429);
    }
    const matches = await bcrypt.compare(code, record.otp_hash);
    if (!matches) {
      const attempts = Number(record.attempts) + 1;
      await conn.query(
        `UPDATE email_verifications
         SET attempts = ?, invalidated_at = IF(? >= ?, NOW(), invalidated_at)
         WHERE verification_id = ?`,
        [attempts, attempts, MAX_ATTEMPTS, record.verification_id]
      );
      await conn.commit();
      finished = true;
      const remaining = MAX_ATTEMPTS - attempts;
      throw new AuthFlowError(
        remaining > 0
          ? `Incorrect verification code. ${remaining} attempts remaining.`
          : 'Too many incorrect attempts. Request a new verification code.',
        remaining > 0 ? 400 : 429
      );
    }
    await conn.query(
      'UPDATE email_verifications SET used_at = NOW() WHERE verification_id = ?',
      [record.verification_id]
    );
    await conn.commit();
    finished = true;
    return true;
  } catch (err) {
    if (!finished) await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
}

async function cleanupExpiredEmailRecords() {
  await pool.query('DELETE FROM pending_registrations WHERE expires_at < NOW()');
  await pool.query(
    `DELETE FROM email_verifications
     WHERE (used_at IS NOT NULL AND used_at < NOW() - INTERVAL 1 DAY)
        OR (invalidated_at IS NOT NULL AND invalidated_at < NOW() - INTERVAL 1 DAY)
        OR (expires_at < NOW() - INTERVAL 1 HOUR)`
  );
}

module.exports = {
  generateOtp,
  startRegistration,
  resendOtp,
  verificationStatus,
  verifyRegistration,
  cleanupExpiredEmailRecords,
  issueOtp,
  issueEmailChangeOtp,
  consumeOtp,
  OTP_TTL_MS,
  MAX_ATTEMPTS,
};
