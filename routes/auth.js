const express = require('express');
const bcrypt = require('bcryptjs');
const pool = require('../config/db');
const { establishSession } = require('../middleware/auth');
const { rateLimit } = require('../middleware/rateLimit');
const {
  startRegistration,
  verifyRegistration,
  resendOtp,
  verificationStatus,
} = require('../services/emailVerification');
const { sendWelcomeEmail } = require('../services/email/notifications');

const router = express.Router();
const registerLimit = rateLimit({ windowMs: 15 * 60 * 1000, max: 10 });
const verifyLimit = rateLimit({ windowMs: 15 * 60 * 1000, max: 20 });
const resendLimit = rateLimit({ windowMs: 15 * 60 * 1000, max: 8 });

function sendFlowError(res, err) {
  if (err.statusCode) {
    return res.status(err.statusCode).json({ error: err.message });
  }
  console.error(`Authentication request failed: ${err.message}`);
  return res.status(500).json({ error: 'Request could not be completed.' });
}

router.post('/register', registerLimit, async (req, res) => {
  try {
    const result = await startRegistration(req.body);
    res.status(202).json(result);
  } catch (err) {
    sendFlowError(res, err);
  }
});

router.post('/verify-email', verifyLimit, async (req, res) => {
  try {
    const user = await verifyRegistration({
      email: req.body.email,
      otp: req.body.otp,
    });
    await establishSession(req, user);
    const welcomeEmail = await sendWelcomeEmail(user);
    res.status(201).json({
      message: 'Email verified successfully',
      user: {
        id: user.user_id,
        name: user.name,
        email: user.email,
        role: user.role,
        vehicleType: user.vehicle_type,
      },
      welcomeEmail: {
        delivered: Boolean(welcomeEmail.delivered),
        error: welcomeEmail.delivered ? undefined : welcomeEmail.error || undefined,
      },
    });
  } catch (err) {
    sendFlowError(res, err);
  }
});

router.post('/resend-otp', resendLimit, async (req, res) => {
  try {
    const result = await resendOtp(req.body.email);
    res.json(result);
  } catch (err) {
    sendFlowError(res, err);
  }
});

router.get('/verification-status', verifyLimit, async (req, res) => {
  try {
    const result = await verificationStatus(req.query.email);
    res.json(result);
  } catch (err) {
    sendFlowError(res, err);
  }
});

router.post('/login', async (req, res) => {
  try {
    const { email, password } = req.body;
    if (!email || !password) {
      return res.status(400).json({ error: 'Email and password are required' });
    }

    let users;
    try {
      [users] = await pool.query(
        'SELECT user_id, name, email, password_hash, vehicle_type, role, station_id, email_verified FROM users WHERE email = ?',
        [email]
      );
    } catch (err) {
      if (err.code !== 'ER_BAD_FIELD_ERROR') throw err;
      [users] = await pool.query(
        'SELECT user_id, name, email, password_hash, vehicle_type, role, station_id FROM users WHERE email = ?',
        [email]
      );
    }

    if (users.length === 0) {
      return res.status(401).json({ error: 'Invalid email or password' });
    }

    const user = users[0];
    const valid = await bcrypt.compare(password, user.password_hash);
    if (!valid) {
      return res.status(401).json({ error: 'Invalid email or password' });
    }

    if (user.email_verified !== undefined && Number(user.email_verified) === 0) {
      return res.status(403).json({ error: 'Please verify your email before logging in' });
    }

    await establishSession(req, user);

    res.json({
      message: 'Login successful',
      user: {
        id: user.user_id,
        name: user.name,
        email: user.email,
        role: user.role,
        vehicleType: user.vehicle_type,
        stationId: user.station_id,
      },
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/logout', (req, res) => {
  req.session.destroy(() => {
    res.json({ message: 'Logged out successfully' });
  });
});

router.get('/me', async (req, res) => {
  if (!req.session.userId) {
    return res.status(401).json({ error: 'Not authenticated' });
  }

  try {
    let users;
    try {
      [users] = await pool.query(
        `SELECT user_id, name, email, vehicle_type, role, station_id, phone, vehicle_model,
                profile_photo, email_verified, created_at
         FROM users WHERE user_id = ?`,
        [req.session.userId]
      );
    } catch (err) {
      if (err.code !== 'ER_BAD_FIELD_ERROR') throw err;
      [users] = await pool.query(
        'SELECT user_id, name, email, vehicle_type, role, station_id FROM users WHERE user_id = ?',
        [req.session.userId]
      );
    }
    if (users.length === 0) {
      return res.status(404).json({ error: 'User not found' });
    }
    const user = users[0];
    res.json({
      id: user.user_id,
      name: user.name,
      email: user.email,
      role: user.role,
      vehicleType: user.vehicle_type,
      stationId: user.station_id,
      phone: user.phone || '',
      vehicleModel: user.vehicle_model || '',
      profilePhoto: user.profile_photo || null,
      emailVerified: user.email_verified === undefined ? true : Number(user.email_verified) === 1,
      createdAt: user.created_at || null,
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.get('/fuel-prices', async (req, res) => {
  try {

    const [prices] = await pool.query(
      'SELECT fuel_type, price FROM fuel_prices ORDER BY id'
    );

    res.json(prices);

  } catch (err) {

    res.status(500).json({
      error: err.message
    });

  }
});

module.exports = router;
