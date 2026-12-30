-- Additive station subscriptions and notification fields.
-- Safe runner: node scripts/migrateStationNotifications.js
-- Does not delete users, stations, queues, or historical rows.

USE fuel_negombo;

CREATE TABLE IF NOT EXISTS station_subscriptions (
  subscription_id INT AUTO_INCREMENT PRIMARY KEY,
  user_id INT NOT NULL,
  station_id INT NOT NULL,
  status ENUM('active','paused') NOT NULL DEFAULT 'active',
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_station_subscription (user_id, station_id),
  KEY idx_station_subscriptions_station (station_id, status),
  CONSTRAINT fk_station_subscriptions_user
    FOREIGN KEY (user_id) REFERENCES users(user_id) ON DELETE CASCADE,
  CONSTRAINT fk_station_subscriptions_station
    FOREIGN KEY (station_id) REFERENCES fuel_stations(station_id) ON DELETE CASCADE
) ENGINE=InnoDB;
