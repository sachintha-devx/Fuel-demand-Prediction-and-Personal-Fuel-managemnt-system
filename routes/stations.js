const express = require('express');
const pool = require('../config/db');
const { requireAuth } = require('../middleware/auth');

const router = express.Router();

router.get('/', requireAuth, async (req, res) => {
  try {
    const [stations] = await pool.query(`
      SELECT fs.*, qd.queue_length, qd.wait_time_minutes
      FROM fuel_stations fs
      LEFT JOIN queue_details qd ON fs.station_id = qd.station_id
      ORDER BY fs.station_name
    `);
    res.json(stations);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.get('/:id', requireAuth, async (req, res) => {
  try {
    const [stations] = await pool.query(
      `SELECT fs.*, qd.queue_length, qd.wait_time_minutes
       FROM fuel_stations fs
       LEFT JOIN queue_details qd ON fs.station_id = qd.station_id
       WHERE fs.station_id = ?`,
      [req.params.id]
    );
    if (stations.length === 0) {
      return res.status(404).json({ error: 'Station not found' });
    }
    res.json(stations[0]);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
