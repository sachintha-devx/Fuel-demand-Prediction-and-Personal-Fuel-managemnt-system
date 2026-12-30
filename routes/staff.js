const express = require('express');
const pool = require('../config/db');
const { requireRole } = require('../middleware/auth');
const {
  notifyQueueChange,
  notifyDemandChange,
  notifyStationChange,
} = require('../services/email/stationNotifications');

const router = express.Router();
const DEMAND_LEVELS = ['Low', 'Medium', 'High', 'Very High'];

function assertStationAccess(req, stationId) {
  if (req.session.role === 'admin') return null;
  if (Number(req.session.stationId) !== Number(stationId)) {
    return { status: 403, error: 'You can only update your assigned station.' };
  }
  return null;
}

function wholeNumber(value, label) {
  const number = Number(value);
  if (!Number.isInteger(number) || number < 0 || number > 10000) {
    const error = new Error(`${label} must be a whole number from 0 to 10000.`);
    error.status = 400;
    throw error;
  }
  return number;
}

router.get('/my-station', requireRole('staff', 'admin'), async (req, res) => {
  try {
    const stationId = req.session.stationId || req.query.stationId;
    if (!stationId) {
      return res.status(400).json({ error: 'No station assigned' });
    }
    if (req.session.role !== 'admin' && Number(req.session.stationId) !== Number(stationId)) {
      return res.status(403).json({ error: 'You can only view your assigned station.' });
    }

    const [stations] = await pool.query(
      `SELECT fs.*, qd.queue_length, qd.wait_time_minutes
       FROM fuel_stations fs
       LEFT JOIN queue_details qd ON fs.station_id = qd.station_id
       WHERE fs.station_id = ?`,
      [stationId]
    );
    res.json(stations[0] || null);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.put('/queue/:stationId', requireRole('staff', 'admin'), async (req, res) => {
  const stationId = req.params.stationId;
  const denied = assertStationAccess(req, stationId);
  if (denied) return res.status(denied.status).json({ error: denied.error });
  const conn = await pool.getConnection();
  try {
    const queueLength = wholeNumber(req.body.queueLength, 'Queue length');
    const waitTimeMinutes = wholeNumber(req.body.waitTimeMinutes, 'Estimated wait');
    await conn.beginTransaction();
    const [existing] = await conn.query(
      'SELECT queue_length, wait_time_minutes FROM queue_details WHERE station_id = ? FOR UPDATE',
      [stationId]
    );
    const [station] = await conn.query('SELECT station_id FROM fuel_stations WHERE station_id = ?', [stationId]);
    if (!station.length) {
      await conn.rollback();
      return res.status(404).json({ error: 'Station not found' });
    }
    await conn.query(
      `INSERT INTO queue_details (station_id, queue_length, wait_time_minutes, updated_by)
       VALUES (?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE queue_length = ?, wait_time_minutes = ?, updated_by = ?`,
      [stationId, queueLength, waitTimeMinutes, req.session.userId, queueLength, waitTimeMinutes, req.session.userId]
    );
    const [saved] = await conn.query(
      'SELECT queue_length, wait_time_minutes, updated_at FROM queue_details WHERE station_id = ?',
      [stationId]
    );
    await conn.commit();
    const previous = existing[0]
      ? { queueLength: existing[0].queue_length, waitTime: existing[0].wait_time_minutes }
      : null;
    let notifications = { attempted: 0, accepted: 0, failed: 0 };
    try {
      notifications = await notifyQueueChange(stationId, previous, {
        queueLength,
        waitTime: waitTimeMinutes,
        updatedAt: saved[0] && saved[0].updated_at,
      });
    } catch (notifyErr) {
      notifications = { attempted: 0, accepted: 0, failed: 1, error: 'Notification could not be sent.' };
    }
    res.json({ message: 'Queue status updated', queueLength, waitTimeMinutes, notifications });
  } catch (err) {
    await conn.rollback().catch(() => {});
    res.status(err.status || 500).json({ error: err.status ? err.message : 'Queue status could not be updated.' });
  } finally {
    conn.release();
  }
});

router.put('/demand/:stationId', requireRole('staff', 'admin'), async (req, res) => {
  const stationId = req.params.stationId;
  const denied = assertStationAccess(req, stationId);
  if (denied) return res.status(denied.status).json({ error: denied.error });
  const demandLevel = typeof req.body.demandLevel === 'string' ? req.body.demandLevel.trim() : '';
  if (!DEMAND_LEVELS.includes(demandLevel)) {
    return res.status(400).json({ error: 'Select a valid demand level.' });
  }
  const notes = typeof req.body.notes === 'string' ? req.body.notes.slice(0, 255) : '';
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const [stations] = await conn.query(
      'SELECT demand_level FROM fuel_stations WHERE station_id = ? FOR UPDATE',
      [stationId]
    );
    if (!stations.length) {
      await conn.rollback();
      return res.status(404).json({ error: 'Station not found' });
    }
    const previousLevel = stations[0].demand_level;
    if (previousLevel === demandLevel) {
      await conn.rollback();
      return res.json({
        message: 'Demand level is unchanged',
        demandLevel,
        notifications: { changed: false, attempted: 0, accepted: 0, failed: 0 },
      });
    }
    await conn.query('UPDATE fuel_stations SET demand_level = ? WHERE station_id = ?', [demandLevel, stationId]);
    await conn.query(
      'INSERT INTO demand_levels (station_id, demand_level, reported_by, notes) VALUES (?, ?, ?, ?)',
      [stationId, demandLevel, req.session.userId, notes]
    );
    await conn.commit();
    let notifications = { attempted: 0, accepted: 0, failed: 0 };
    try {
      notifications = await notifyDemandChange(stationId, previousLevel, demandLevel);
    } catch (notifyErr) {
      notifications = { attempted: 0, accepted: 0, failed: 1, error: 'Notification could not be sent.' };
    }
    res.json({ message: 'Demand conditions updated', demandLevel, notifications });
  } catch (err) {
    await conn.rollback().catch(() => {});
    res.status(500).json({ error: 'Demand conditions could not be updated.' });
  } finally {
    conn.release();
  }
});

router.put('/station/:stationId', requireRole('staff', 'admin'), async (req, res) => {
  const stationId = req.params.stationId;
  const denied = assertStationAccess(req, stationId);
  if (denied) return res.status(denied.status).json({ error: denied.error });
  const operatingHours = typeof req.body.operatingHours === 'string' ? req.body.operatingHours.trim().slice(0, 100) : '';
  if (!operatingHours) return res.status(400).json({ error: 'Enter the operating hours.' });
  const fuelAvailable = req.body.fuelAvailable === true || req.body.fuelAvailable === 1 || req.body.fuelAvailable === '1';
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const [stations] = await conn.query(
      'SELECT operating_hours, fuel_available FROM fuel_stations WHERE station_id = ? FOR UPDATE',
      [stationId]
    );
    if (!stations.length) {
      await conn.rollback();
      return res.status(404).json({ error: 'Station not found' });
    }
    const previous = {
      operatingHours: stations[0].operating_hours,
      fuelAvailable: stations[0].fuel_available,
    };
    await conn.query(
      'UPDATE fuel_stations SET operating_hours = ?, fuel_available = ? WHERE station_id = ?',
      [operatingHours, fuelAvailable ? 1 : 0, stationId]
    );
    await conn.commit();
    let notifications = { attempted: 0, accepted: 0, failed: 0 };
    try {
      notifications = await notifyStationChange(stationId, previous, {
        operatingHours,
        fuelAvailable: fuelAvailable ? 1 : 0,
      });
    } catch (notifyErr) {
      notifications = { attempted: 0, accepted: 0, failed: 1, error: 'Notification could not be sent.' };
    }
    res.json({ message: 'Station information updated', notifications });
  } catch (err) {
    await conn.rollback().catch(() => {});
    res.status(500).json({ error: 'Station information could not be updated.' });
  } finally {
    conn.release();
  }
});

module.exports = router;
