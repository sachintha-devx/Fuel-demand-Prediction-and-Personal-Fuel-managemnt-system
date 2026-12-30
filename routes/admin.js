const express = require('express');
const pool = require('../config/db');
const { requireRole } = require('../middleware/auth');
const { notifyFuelPriceUpdate } = require('../services/email/notifications');
const { retryFailedStationNotifications } = require('../services/email/stationNotifications');

const router = express.Router();

router.get('/users', requireRole('admin'), async (req, res) => {
  try {
    const [users] = await pool.query(
      'SELECT user_id, name, email, vehicle_type, role, station_id, created_at FROM users ORDER BY created_at DESC'
    );
    res.json(users);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.delete('/users/:id', requireRole('admin'), async (req, res) => {
  try {
    if (parseInt(req.params.id) === req.session.userId) {
      return res.status(400).json({ error: 'Cannot delete your own account' });
    }
    await pool.query('DELETE FROM users WHERE user_id = ?', [req.params.id]);
    res.json({ message: 'User deleted' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.get('/stations', requireRole('admin'), async (req, res) => {
  try {
    const [stations] = await pool.query('SELECT * FROM fuel_stations ORDER BY station_name');
    res.json(stations);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/stations', requireRole('admin'), async (req, res) => {
  try {
    const { stationName, location, area, demandLevel, operatingHours } = req.body;
    const [result] = await pool.query(
      'INSERT INTO fuel_stations (station_name, location, area, demand_level, operating_hours) VALUES (?, ?, ?, ?, ?)',
      [stationName, location, area, demandLevel || 'Medium', operatingHours || '6:00 AM - 10:00 PM']
    );
    await pool.query('INSERT INTO queue_details (station_id, queue_length, wait_time_minutes) VALUES (?, 0, 0)', [
      result.insertId,
    ]);
    res.status(201).json({ message: 'Station added', stationId: result.insertId });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.put('/stations/:id', requireRole('admin'), async (req, res) => {
  try {
    const { stationName, location, area, demandLevel, operatingHours, fuelAvailable } = req.body;
    await pool.query(
      'UPDATE fuel_stations SET station_name = ?, location = ?, area = ?, demand_level = ?, operating_hours = ?, fuel_available = ? WHERE station_id = ?',
      [stationName, location, area, demandLevel, operatingHours, fuelAvailable ? 1 : 0, req.params.id]
    );
    res.json({ message: 'Station updated' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.delete('/stations/:id', requireRole('admin'), async (req, res) => {
  try {
    await pool.query('DELETE FROM fuel_stations WHERE station_id = ?', [req.params.id]);
    res.json({ message: 'Station deleted' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.get('/analytics', requireRole('admin'), async (req, res) => {
  try {
    const [userCount] = await pool.query('SELECT COUNT(*) as count FROM users WHERE role = "user"');
    const [stationCount] = await pool.query('SELECT COUNT(*) as count FROM fuel_stations');
    const [calcCount] = await pool.query('SELECT COUNT(*) as count FROM fuel_calculations');
    const [predCount] = await pool.query('SELECT COUNT(*) as count FROM predictions');

    const [demandByStation] = await pool.query(`
      SELECT fs.station_name, fs.demand_level, qd.queue_length, qd.wait_time_minutes
      FROM fuel_stations fs
      LEFT JOIN queue_details qd ON fs.station_id = qd.station_id
      ORDER BY qd.queue_length DESC
    `);

    const [recentPredictions] = await pool.query(`
      SELECT p.predicted_demand, COUNT(*) as count
      FROM predictions p
      GROUP BY p.predicted_demand
      ORDER BY count DESC
    `);

    const [recentCalculations] = await pool.query(`
      SELECT vehicle_type, COUNT(*) as count, AVG(required_fuel) as avg_fuel
      FROM fuel_calculations
      GROUP BY vehicle_type
    `);

    res.json({
      summary: {
        totalUsers: userCount[0].count,
        totalStations: stationCount[0].count,
        totalCalculations: calcCount[0].count,
        totalPredictions: predCount[0].count,
      },
      demandByStation,
      predictionBreakdown: recentPredictions,
      calculationsByVehicle: recentCalculations,
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.get('/chatbot', requireRole('admin'), async (req, res) => {
  try {
    const [rows] = await pool.query('SELECT * FROM chatbot_knowledge ORDER BY category, knowledge_id');
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/chatbot', requireRole('admin'), async (req, res) => {
  try {
    const { questionPattern, answer, category } = req.body;
    const [result] = await pool.query(
      'INSERT INTO chatbot_knowledge (question_pattern, answer, category) VALUES (?, ?, ?)',
      [questionPattern, answer, category || 'General']
    );
    res.status(201).json({ message: 'Knowledge entry added', id: result.insertId });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.delete('/chatbot/:id', requireRole('admin'), async (req, res) => {
  try {
    await pool.query('DELETE FROM chatbot_knowledge WHERE knowledge_id = ?', [req.params.id]);
    res.json({ message: 'Knowledge entry deleted' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/* FUEL PRICES */

router.get('/fuel-prices', async (req, res) => {
  try {
    const [prices] = await pool.query(
      'SELECT * FROM fuel_prices ORDER BY id'
    );

    res.json(prices);

  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.put('/fuel-prices/:id', requireRole('admin'), async (req, res) => {
  try {

    const { price } = req.body;

    await pool.query(
      'UPDATE fuel_prices SET price = ? WHERE id = ?',
      [price, req.params.id]
    );

    const [updatedPrices] = await pool.query(
      'SELECT * FROM fuel_prices WHERE id = ?',
      [req.params.id]
    );
    if (updatedPrices[0]) {
      notifyFuelPriceUpdate(updatedPrices[0]).catch(() => {
        console.error('Fuel price email notification failed');
      });
    }

    res.json({
      message: 'Fuel price updated'
    });

  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/notification-retries', requireRole('admin'), async (req, res) => {
  try {
    const result = await retryFailedStationNotifications(20);
    res.json({ message: 'Failed station notifications were retried', ...result });
  } catch (err) {
    res.status(500).json({ error: 'Failed notifications could not be retried.' });
  }
});

module.exports = router;
