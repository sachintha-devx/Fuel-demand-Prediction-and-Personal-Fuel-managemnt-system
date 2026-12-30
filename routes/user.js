const express = require('express');
const pool = require('../config/db');
const { requireAuth } = require('../middleware/auth');
const { calculateFuelRequired, getVehicleTypes } = require('../services/fuelCalculator');
const {
  predictForAllStations,
  getCurrentDay,
  getCurrentTime,
} = require('../services/predictionEngine');
const { recommendStations } = require('../services/stationRecommender');
const { normalizePredictionInput, validatePassword } = require('../services/validators');
const {
  sendPredictionEmail,
  sendPasswordChangedEmail,
} = require('../services/email/notifications');
const { createNotification } = require('../services/userNotifications');
const bcrypt = require('bcryptjs');

const router = express.Router();

router.get('/vehicle-types', (req, res) => {
  res.json(getVehicleTypes());
});

router.post('/calculate', requireAuth, async (req, res) => {
  try {
    const { vehicleType, distance } = req.body;
    if (!vehicleType || !distance || distance <= 0) {
      return res.status(400).json({ error: 'Vehicle type and valid distance are required' });
    }

    const result = calculateFuelRequired(vehicleType, distance);

    await pool.query(
      'INSERT INTO fuel_calculations (user_id, vehicle_type, distance, required_fuel) VALUES (?, ?, ?, ?)',
      [req.session.userId, result.vehicleType, result.distance, result.requiredFuel]
    );

    await pool.query('UPDATE users SET vehicle_type = ? WHERE user_id = ?', [
      vehicleType,
      req.session.userId,
    ]);

    res.json(result);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.get('/history', requireAuth, async (req, res) => {
  try {
    const [rows] = await pool.query(
      'SELECT * FROM fuel_calculations WHERE user_id = ? ORDER BY created_at DESC LIMIT 20',
      [req.session.userId]
    );
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.get('/predict', requireAuth, async (req, res) => {
  try {
    const day = req.query.day || getCurrentDay();
    const time = req.query.time ? `${req.query.time}:00` : getCurrentTime();

    const [stations] = await pool.query('SELECT * FROM fuel_stations ORDER BY station_name');
    const [rules] = await pool.query('SELECT * FROM prediction_rules ORDER BY priority DESC');

    const predictions = predictForAllStations(stations, rules, day, time);

    for (const pred of predictions) {
      await pool.query(
        'INSERT INTO predictions (user_id, station_id, day, time_slot, predicted_demand) VALUES (?, ?, ?, ?, ?)',
        [req.session.userId, pred.stationId, day, time.slice(0, 5), pred.predictedDemand]
      );
    }

    res.json({ day, time: time.slice(0, 5), predictions });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.get('/recommend', requireAuth, async (req, res) => {
  try {
    const day = req.query.day || getCurrentDay();
    const time = req.query.time ? `${req.query.time}:00` : getCurrentTime();

    const [stations] = await pool.query(`
      SELECT fs.*, qd.queue_length, qd.wait_time_minutes
      FROM fuel_stations fs
      LEFT JOIN queue_details qd ON fs.station_id = qd.station_id
      ORDER BY fs.station_name
    `);
    const [rules] = await pool.query('SELECT * FROM prediction_rules ORDER BY priority DESC');

    const predictions = predictForAllStations(stations, rules, day, time);
    const predictionMap = Object.fromEntries(predictions.map((p) => [p.stationId, p]));

    const stationsWithPredictions = stations.map((s) => {

      const prediction = predictionMap[s.station_id];

      let queueLength;
      let waitTime;

      switch (prediction?.predictedDemand) {

        case 'Very High':
          queueLength = Math.floor(Math.random() * 15) + 20;
          waitTime = Math.floor(Math.random() * 20) + 30;
          break;

        case 'High':
          queueLength = Math.floor(Math.random() * 10) + 10;
          waitTime = Math.floor(Math.random() * 15) + 15;
          break;

        case 'Medium':
          queueLength = Math.floor(Math.random() * 8) + 5;
          waitTime = Math.floor(Math.random() * 10) + 5;
          break;

        default:
          queueLength = Math.floor(Math.random() * 5);
          waitTime = Math.floor(Math.random() * 5);
      }

      return {
        ...s,
        queue_length: queueLength,
        wait_time_minutes: waitTime,
        prediction
      };
    });

    const recommendations = recommendStations(stationsWithPredictions);

    res.json({
      day,
      time: time.slice(0, 5),
      recommendations,
      topRecommendation: recommendations[0] || null,
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/predict/email', requireAuth, async (req, res) => {
  try {
    const parsed = normalizePredictionInput(req.body || {});
    if (parsed.error) {
      return res.status(400).json({ error: parsed.error });
    }
    const result = await sendPredictionEmail({
      userId: req.session.userId,
      day: parsed.value.day,
      time: parsed.value.time,
    });
    if (result.skipped && result.reason === 'duplicate') {
      return res.json({ message: 'This prediction was already emailed.', duplicate: true });
    }
    if (!result.delivered) {
      return res.status(502).json({ error: result.error || 'Prediction email was not accepted by Brevo.' });
    }
    res.json({
      message: 'Prediction email sent',
      messageId: result.messageId,
    });
  } catch (err) {
    res.status(500).json({ error: 'Prediction email could not be sent.' });
  }
});

router.get('/notification-preferences', requireAuth, async (req, res) => {
  try {
    const [rows] = await pool.query(
      `SELECT fuel_demand_alerts, queue_alerts, price_alerts, system_notifications,
              availability_alerts, station_status_alerts, in_app_notifications
       FROM notification_preferences WHERE user_id = ?`,
      [req.session.userId]
    );
    const prefs = rows[0] || {};
    res.json({
      fuelDemandAlerts: Boolean(prefs.fuel_demand_alerts),
      queueAlerts: Boolean(prefs.queue_alerts),
      priceAlerts: Boolean(prefs.price_alerts),
      systemNotifications: Boolean(prefs.system_notifications),
      availabilityAlerts: Boolean(prefs.availability_alerts),
      stationStatusAlerts: Boolean(prefs.station_status_alerts),
      inAppNotifications: prefs.in_app_notifications === undefined ? true : Boolean(prefs.in_app_notifications),
    });
  } catch (err) {
    res.status(500).json({ error: 'Notification preferences could not be loaded.' });
  }
});

router.put('/notification-preferences', requireAuth, async (req, res) => {
  try {
    const fuelDemandAlerts = req.body.fuelDemandAlerts ? 1 : 0;
    const queueAlerts = req.body.queueAlerts ? 1 : 0;
    const priceAlerts = req.body.priceAlerts ? 1 : 0;
    const systemNotifications = req.body.systemNotifications ? 1 : 0;
    const availabilityAlerts = req.body.availabilityAlerts ? 1 : 0;
    const stationStatusAlerts = req.body.stationStatusAlerts ? 1 : 0;
    const inAppNotifications = req.body.inAppNotifications === false || req.body.inAppNotifications === 0 ? 0 : 1;
    await pool.query(
      `INSERT INTO notification_preferences
        (user_id, fuel_demand_alerts, queue_alerts, price_alerts, system_notifications,
         availability_alerts, station_status_alerts, in_app_notifications)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE
         fuel_demand_alerts = VALUES(fuel_demand_alerts),
         queue_alerts = VALUES(queue_alerts),
         price_alerts = VALUES(price_alerts),
         system_notifications = VALUES(system_notifications),
         availability_alerts = VALUES(availability_alerts),
         station_status_alerts = VALUES(station_status_alerts),
         in_app_notifications = VALUES(in_app_notifications)`,
      [req.session.userId, fuelDemandAlerts, queueAlerts, priceAlerts, systemNotifications, availabilityAlerts, stationStatusAlerts, inAppNotifications]
    );
    res.json({
      message: 'Notification preferences saved',
      fuelDemandAlerts: Boolean(fuelDemandAlerts),
      queueAlerts: Boolean(queueAlerts),
      priceAlerts: Boolean(priceAlerts),
      systemNotifications: Boolean(systemNotifications),
      availabilityAlerts: Boolean(availabilityAlerts),
      stationStatusAlerts: Boolean(stationStatusAlerts),
      inAppNotifications: Boolean(inAppNotifications),
    });
  } catch (err) {
    res.status(500).json({ error: 'Notification preferences could not be saved.' });
  }
});

router.get('/station-subscriptions', requireAuth, async (req, res) => {
  try {
    const [rows] = await pool.query(
      `SELECT station_id FROM station_subscriptions
       WHERE user_id = ? AND status = 'active' ORDER BY station_id`,
      [req.session.userId]
    );
    res.json(rows.map((row) => row.station_id));
  } catch (err) {
    if (err.code === 'ER_NO_SUCH_TABLE') return res.json([]);
    res.status(500).json({ error: 'Station subscriptions could not be loaded.' });
  }
});

router.put('/station-subscriptions', requireAuth, async (req, res) => {
  const requested = Array.isArray(req.body.stationIds) ? req.body.stationIds : null;
  if (!requested) return res.status(400).json({ error: 'Select the stations you want to follow.' });
  const stationIds = [...new Set(requested.map((id) => Number(id)).filter((id) => Number.isInteger(id) && id > 0))].slice(0, 30);
  const conn = await pool.getConnection();
  try {
    if (stationIds.length) {
      const [found] = await conn.query(
        'SELECT station_id FROM fuel_stations WHERE station_id IN (?)',
        [stationIds]
      );
      if (found.length !== stationIds.length) {
        return res.status(400).json({ error: 'One or more selected stations do not exist.' });
      }
    }
    await conn.beginTransaction();
    await conn.query('DELETE FROM station_subscriptions WHERE user_id = ?', [req.session.userId]);
    if (stationIds.length) {
      await conn.query(
        'INSERT INTO station_subscriptions (user_id, station_id, status) VALUES ?',
        [stationIds.map((stationId) => [req.session.userId, stationId, 'active'])]
      );
    }
    await conn.commit();
    res.json({ message: 'Station subscriptions saved', stationIds });
  } catch (err) {
    await conn.rollback().catch(() => {});
    res.status(500).json({ error: 'Station subscriptions could not be saved.' });
  } finally {
    conn.release();
  }
});

router.put('/password', requireAuth, async (req, res) => {
  try {
    const { currentPassword, newPassword, confirmPassword } = req.body || {};
    if (!currentPassword || !newPassword || !confirmPassword) {
      return res.status(400).json({ error: 'Current password, new password, and confirmation are required.' });
    }
    if (newPassword !== confirmPassword) {
      return res.status(400).json({ error: 'Password and confirmation password do not match.' });
    }
    const passwordError = validatePassword(newPassword);
    if (passwordError) {
      return res.status(400).json({ error: passwordError });
    }

    const [users] = await pool.query(
      'SELECT user_id, name, email, password_hash FROM users WHERE user_id = ?',
      [req.session.userId]
    );
    if (!users.length) {
      return res.status(404).json({ error: 'User not found' });
    }
    const matches = await bcrypt.compare(currentPassword, users[0].password_hash);
    if (!matches) {
      return res.status(401).json({ error: 'Current password is incorrect' });
    }

    const passwordHash = await bcrypt.hash(newPassword, 10);
    await pool.query('UPDATE users SET password_hash = ? WHERE user_id = ?', [
      passwordHash,
      req.session.userId,
    ]);
    await createNotification({
      userId: users[0].user_id,
      category: 'security',
      title: 'Password changed',
      body: 'Your account password was changed. If this was not you, contact your system administrator.',
      eventKey: `password-changed:${users[0].user_id}:${Date.now()}`,
    }).catch(() => {});
    let securityEmail = { delivered: false, error: 'Security email could not be sent.' };
    try {
      securityEmail = await sendPasswordChangedEmail(users[0]);
    } catch (emailErr) {
      securityEmail = { delivered: false, error: 'Security email could not be sent.' };
    }
    res.json({
      message: 'Password updated',
      passwordUpdated: true,
      securityEmail: {
        delivered: Boolean(securityEmail.delivered),
        error: securityEmail.delivered ? undefined : (securityEmail.error || 'Security email could not be sent.'),
      },
    });
  } catch (err) {
    res.status(500).json({ error: 'Password could not be updated.' });
  }
});

router.put('/vehicle', requireAuth, async (req, res) => {
  try {
    const { vehicleType, travelDistance } = req.body;
    await pool.query('UPDATE users SET vehicle_type = ? WHERE user_id = ?', [
      vehicleType,
      req.session.userId,
    ]);
    res.json({ message: 'Vehicle details updated', vehicleType, travelDistance });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
