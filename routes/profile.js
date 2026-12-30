const express = require('express');
const bcrypt = require('bcryptjs');
const pool = require('../config/db');
const { requireAuth } = require('../middleware/auth');
const { getVehicleTypes } = require('../services/fuelCalculator');
const { validateEmail } = require('../services/validators');
const { AuthFlowError } = require('../services/email/errors');
const { issueEmailChangeOtp, consumeOtp } = require('../services/emailVerification');
const { createNotification } = require('../services/userNotifications');
const {
  upload,
  saveProfilePhoto,
  removeStoredPhoto,
} = require('../services/profilePhoto');

const router = express.Router();

function profileFromRow(row) {
  return {
    id: row.user_id,
    name: row.name,
    email: row.email,
    phone: row.phone || '',
    role: row.role,
    vehicleType: row.vehicle_type,
    vehicleModel: row.vehicle_model || '',
    profilePhoto: row.profile_photo || null,
    emailVerified: Number(row.email_verified) === 1,
    pendingEmail: row.pending_email || null,
    createdAt: row.created_at || null,
  };
}

async function loadOwnProfile(userId) {
  const [rows] = await pool.query(
    `SELECT user_id, name, email, phone, vehicle_type, vehicle_model, profile_photo,
            role, email_verified, pending_email, created_at, password_hash
     FROM users WHERE user_id = ?`,
    [userId]
  );
  return rows[0] || null;
}

router.get('/profile', requireAuth, async (req, res) => {
  try {
    const user = await loadOwnProfile(req.session.userId);
    if (!user) return res.status(404).json({ error: 'User not found' });
    const profile = profileFromRow(user);
    delete profile.password_hash;
    res.json(profile);
  } catch (err) {
    res.status(500).json({ error: 'Profile could not be loaded.' });
  }
});

router.put('/profile', requireAuth, async (req, res) => {
  try {
    const name = typeof req.body.name === 'string' ? req.body.name.trim() : '';
    const phone = typeof req.body.phone === 'string' ? req.body.phone.trim() : '';
    const vehicleType = typeof req.body.vehicleType === 'string' ? req.body.vehicleType.trim() : '';
    const vehicleModel = typeof req.body.vehicleModel === 'string' ? req.body.vehicleModel.trim() : '';
    if (!name || name.length > 100) {
      return res.status(400).json({ error: 'Enter a name of 100 characters or fewer.' });
    }
    if (phone && !/^[0-9+\-()\s]{7,20}$/.test(phone)) {
      return res.status(400).json({ error: 'Enter a valid phone number.' });
    }
    if (!getVehicleTypes().includes(vehicleType)) {
      return res.status(400).json({ error: 'Select a supported vehicle type.' });
    }
    if (vehicleModel.length > 100) {
      return res.status(400).json({ error: 'Vehicle model must be 100 characters or fewer.' });
    }

    await pool.query(
      `UPDATE users
       SET name = ?, phone = ?, vehicle_type = ?, vehicle_model = ?
       WHERE user_id = ?`,
      [name, phone || null, vehicleType, vehicleModel || null, req.session.userId]
    );
    req.session.name = name;
    const user = await loadOwnProfile(req.session.userId);
    res.json({ message: 'Profile updated', profile: profileFromRow(user) });
  } catch (err) {
    res.status(500).json({ error: 'Profile could not be updated.' });
  }
});

router.post('/profile/photo', requireAuth, (req, res) => {
  upload.single('photo')(req, res, async (err) => {
    if (err) {
      return res.status(400).json({ error: 'Upload a JPEG, PNG, or WebP image up to 2 MB.' });
    }
    try {
      if (!req.file || !req.file.buffer) {
        return res.status(400).json({ error: 'Choose an image to upload.' });
      }
      const user = await loadOwnProfile(req.session.userId);
      if (!user) return res.status(404).json({ error: 'User not found' });
      const relativePath = saveProfilePhoto(req.session.userId, req.file.buffer);
      await pool.query('UPDATE users SET profile_photo = ? WHERE user_id = ?', [
        relativePath,
        req.session.userId,
      ]);
      if (user.profile_photo && user.profile_photo !== relativePath) {
        removeStoredPhoto(user.profile_photo);
      }
      res.json({ message: 'Profile photo updated', profilePhoto: relativePath });
    } catch (uploadError) {
      res.status(uploadError.statusCode || 500).json({
        error: uploadError.statusCode ? uploadError.message : 'Profile photo could not be saved.',
      });
    }
  });
});

router.delete('/profile/photo', requireAuth, async (req, res) => {
  try {
    const user = await loadOwnProfile(req.session.userId);
    if (!user) return res.status(404).json({ error: 'User not found' });
    removeStoredPhoto(user.profile_photo);
    await pool.query('UPDATE users SET profile_photo = NULL WHERE user_id = ?', [req.session.userId]);
    res.json({ message: 'Profile photo removed', profilePhoto: null });
  } catch (err) {
    res.status(500).json({ error: 'Profile photo could not be removed.' });
  }
});

router.post('/profile/email', requireAuth, async (req, res) => {
  try {
    const emailError = validateEmail(req.body.email || '');
    if (emailError) return res.status(400).json({ error: emailError });
    const nextEmail = req.body.email.trim();
    const user = await loadOwnProfile(req.session.userId);
    if (!user) return res.status(404).json({ error: 'User not found' });
    const passwordMatches = await bcrypt.compare(req.body.currentPassword || '', user.password_hash);
    if (!passwordMatches) {
      return res.status(401).json({ error: 'Current password is incorrect' });
    }
    if (nextEmail.toLowerCase() === String(user.email).toLowerCase()) {
      return res.status(400).json({ error: 'That is already your email address.' });
    }
    const [taken] = await pool.query(
      `SELECT user_id FROM users
       WHERE (email = ? OR pending_email = ?) AND user_id <> ?`,
      [nextEmail, nextEmail, req.session.userId]
    );
    if (taken.length) return res.status(409).json({ error: 'Email already registered' });

    await issueEmailChangeOtp({ email: nextEmail, name: user.name });
    await pool.query('UPDATE users SET pending_email = ? WHERE user_id = ?', [nextEmail, req.session.userId]);
    res.status(202).json({
      message: 'Verification code sent',
      pendingEmail: nextEmail,
      expiresInSeconds: 300,
    });
  } catch (err) {
    if (err instanceof AuthFlowError || err.statusCode) {
      return res.status(err.statusCode).json({ error: err.message });
    }
    res.status(500).json({ error: 'Email verification could not be started.' });
  }
});

router.post('/profile/email/verify', requireAuth, async (req, res) => {
  try {
    const user = await loadOwnProfile(req.session.userId);
    if (!user || !user.pending_email) {
      return res.status(400).json({ error: 'There is no email change waiting for verification.' });
    }
    await consumeOtp(user.pending_email, req.body.otp);
    await pool.query(
      `UPDATE users
       SET email = ?, pending_email = NULL, email_verified = 1, email_verified_at = NOW()
       WHERE user_id = ?`,
      [user.pending_email, req.session.userId]
    );
    await createNotification({
      userId: req.session.userId,
      category: 'security',
      title: 'Email address verified',
      body: 'Your account email address was changed and verified.',
      eventKey: `email-changed:${req.session.userId}:${Date.now()}`,
    });
    res.json({ message: 'Email address updated', email: user.pending_email, emailVerified: true });
  } catch (err) {
    if (err instanceof AuthFlowError || err.statusCode) {
      return res.status(err.statusCode).json({ error: err.message });
    }
    if (err.code === 'ER_DUP_ENTRY') {
      return res.status(409).json({ error: 'Email already registered' });
    }
    res.status(500).json({ error: 'Email address could not be updated.' });
  }
});

router.get('/notifications', requireAuth, async (req, res) => {
  try {
    let rows;
    try {
      [rows] = await pool.query(
        `SELECT notification_id, category, title, body, is_read, created_at, station_id, link_path
         FROM user_notifications
         WHERE user_id = ?
         ORDER BY created_at DESC
         LIMIT 50`,
        [req.session.userId]
      );
    } catch (columnErr) {
      if (columnErr.code !== 'ER_BAD_FIELD_ERROR') throw columnErr;
      [rows] = await pool.query(
        `SELECT notification_id, category, title, body, is_read, created_at
         FROM user_notifications
         WHERE user_id = ?
         ORDER BY created_at DESC
         LIMIT 50`,
        [req.session.userId]
      );
    }
    res.json(rows.map((row) => ({
      id: row.notification_id,
      category: row.category,
      title: row.title,
      body: row.body,
      read: Number(row.is_read) === 1,
      createdAt: row.created_at,
      stationId: row.station_id || null,
      link: row.link_path || null,
    })));
  } catch (err) {
    if (err.code === 'ER_NO_SUCH_TABLE') return res.json([]);
    res.status(500).json({ error: 'Notifications could not be loaded.' });
  }
});

router.put('/notifications/read-all', requireAuth, async (req, res) => {
  try {
    await pool.query('UPDATE user_notifications SET is_read = 1 WHERE user_id = ?', [req.session.userId]);
    res.json({ message: 'Notifications marked as read' });
  } catch (err) {
    res.status(500).json({ error: 'Notifications could not be updated.' });
  }
});

router.put('/notifications/:id/read', requireAuth, async (req, res) => {
  try {
    const [result] = await pool.query(
      `UPDATE user_notifications SET is_read = 1
       WHERE notification_id = ? AND user_id = ?`,
      [req.params.id, req.session.userId]
    );
    if (!result.affectedRows) return res.status(404).json({ error: 'Notification not found' });
    res.json({ message: 'Notification marked as read' });
  } catch (err) {
    res.status(500).json({ error: 'Notification could not be updated.' });
  }
});

module.exports = router;
