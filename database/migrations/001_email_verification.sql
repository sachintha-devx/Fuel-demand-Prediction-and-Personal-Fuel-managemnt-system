-- Additive email verification migration for fuel_negombo.
-- Safe runner: node scripts/migrateEmail.js
-- Existing users receive email_verified = 1 through the column default.
-- This script does not delete users, stations, predictions, or queue records.

USE fuel_negombo;

DROP PROCEDURE IF EXISTS fdps_email_migration;
DELIMITER $$
CREATE PROCEDURE fdps_email_migration()
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.COLUMNS
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'users' AND COLUMN_NAME = 'email_verified'
  ) THEN
    ALTER TABLE users ADD COLUMN email_verified TINYINT(1) NOT NULL DEFAULT 1;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM information_schema.COLUMNS
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'users' AND COLUMN_NAME = 'email_verified_at'
  ) THEN
    ALTER TABLE users ADD COLUMN email_verified_at DATETIME NULL DEFAULT NULL;
  END IF;

  CREATE TABLE IF NOT EXISTS pending_registrations (
    pending_id INT AUTO_INCREMENT PRIMARY KEY,
    name VARCHAR(100) NOT NULL,
    email VARCHAR(150) NOT NULL,
    password_hash VARCHAR(255) NOT NULL,
    vehicle_type VARCHAR(50) DEFAULT 'Car',
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    expires_at DATETIME NOT NULL,
    UNIQUE KEY uq_pending_email (email)
  ) ENGINE=InnoDB;

  CREATE TABLE IF NOT EXISTS email_verifications (
    verification_id INT AUTO_INCREMENT PRIMARY KEY,
    email VARCHAR(150) NOT NULL,
    otp_hash VARCHAR(255) NOT NULL,
    expires_at DATETIME NOT NULL,
    attempts INT NOT NULL DEFAULT 0,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    used_at DATETIME NULL,
    invalidated_at DATETIME NULL,
    KEY idx_email_verifications_email (email),
    KEY idx_email_verifications_expires (expires_at)
  ) ENGINE=InnoDB;

  CREATE TABLE IF NOT EXISTS notification_preferences (
    user_id INT NOT NULL PRIMARY KEY,
    fuel_demand_alerts TINYINT(1) NOT NULL DEFAULT 0,
    queue_alerts TINYINT(1) NOT NULL DEFAULT 0,
    price_alerts TINYINT(1) NOT NULL DEFAULT 0,
    system_notifications TINYINT(1) NOT NULL DEFAULT 0,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    CONSTRAINT fk_notification_preferences_user
      FOREIGN KEY (user_id) REFERENCES users(user_id) ON DELETE CASCADE
  ) ENGINE=InnoDB;

  CREATE TABLE IF NOT EXISTS email_delivery_log (
    log_id INT AUTO_INCREMENT PRIMARY KEY,
    user_id INT NULL,
    email VARCHAR(150) NOT NULL,
    template_key VARCHAR(50) NOT NULL,
    event_key VARCHAR(191) NOT NULL,
    status ENUM('pending','sent','failed') NOT NULL DEFAULT 'pending',
    provider_message_id VARCHAR(191) NULL,
    error_message VARCHAR(500) NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    UNIQUE KEY uq_email_event (event_key),
    KEY idx_email_delivery_email (email),
    CONSTRAINT fk_email_delivery_user
      FOREIGN KEY (user_id) REFERENCES users(user_id) ON DELETE SET NULL
  ) ENGINE=InnoDB;
END$$
DELIMITER ;

CALL fdps_email_migration();
DROP PROCEDURE IF EXISTS fdps_email_migration;
