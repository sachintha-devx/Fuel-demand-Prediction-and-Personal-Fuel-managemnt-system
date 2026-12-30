require('dotenv').config();
const express = require('express');
const session = require('express-session');
const path = require('path');

const authRoutes = require('./routes/auth');
const userRoutes = require('./routes/user');
const profileRoutes = require('./routes/profile');
const stationRoutes = require('./routes/stations');
const staffRoutes = require('./routes/staff');
const adminRoutes = require('./routes/admin');
const chatbotRoutes = require('./routes/chatbot');
const weatherRoutes = require('./routes/weather');

const app = express();
const PORT = process.env.PORT || 3000;

app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(
  session({
    secret: process.env.SESSION_SECRET || 'fuel-negombo-secret',
    resave: false,
    saveUninitialized: false,
    cookie: {
      maxAge: 24 * 60 * 60 * 1000,
      httpOnly: true,
      sameSite: 'lax',
    },
  })
);

app.use(express.static(path.join(__dirname, 'public')));

app.use('/api/auth', authRoutes);
app.use('/api/user', profileRoutes);
app.use('/api/user', userRoutes);
app.use('/api/stations', stationRoutes);
app.use('/api/staff', staffRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api/chatbot', chatbotRoutes);
app.use('/api/weather', weatherRoutes);

app.get('/api/health', (req, res) => {
  res.json({ status: 'ok', system: 'Fuel Demand Prediction System - Negombo Town' });
});

async function start() {
  try {
    const { runEmailMigration } = require('./scripts/migrateEmail');
    const { runProfileMigration } = require('./scripts/migrateProfile');
    const { runStationNotificationMigration } = require('./scripts/migrateStationNotifications');
    const { cleanupExpiredEmailRecords } = require('./services/emailVerification');
    await runEmailMigration();
    await runProfileMigration();
    await runStationNotificationMigration();
    await cleanupExpiredEmailRecords();
    setInterval(() => {
      cleanupExpiredEmailRecords().catch((err) => {
        console.error(`Email cleanup failed: ${err.message}`);
      });
    }, 10 * 60 * 1000);
  } catch (err) {
    console.error(`Email migration failed: ${err.message}`);
  }

  app.listen(PORT, () => {
    console.log(`Fuel Management System running at http://localhost:${PORT}`);
  });
}

if (require.main === module) {
  start();
}

module.exports = app;
