-- Additive profile fields and in-app notifications.
-- Safe runner: node scripts/migrateProfile.js
-- Does not delete users or existing records.

USE fuel_negombo;

DROP PROCEDURE IF EXISTS fdps_profile_migration;
DELIMITER $$
CREATE PROCEDURE fdps_profile_migration()
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.COLUMNS
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'users' AND COLUMN_NAME = 'phone'
  ) THEN
    ALTER TABLE users ADD COLUMN phone VARCHAR(20) NULL;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM information_schema.COLUMNS
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'users' AND COLUMN_NAME = 'vehicle_model'
  ) THEN
    ALTER TABLE users ADD COLUMN vehicle_model VARCHAR(100) NULL;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM information_schema.COLUMNS
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'users' AND COLUMN_NAME = 'profile_photo'
  ) THEN
    ALTER TABLE users ADD COLUMN profile_photo VARCHAR(255) NULL;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM information_schema.COLUMNS
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'users' AND COLUMN_NAME = 'pending_email'
  ) THEN
    ALTER TABLE users ADD COLUMN pending_email VARCHAR(150) NULL;
  END IF;

  CREATE TABLE IF NOT EXISTS user_notifications (
    notification_id INT AUTO_INCREMENT PRIMARY KEY,
    user_id INT NOT NULL,
    category VARCHAR(50) NOT NULL,
    title VARCHAR(150) NOT NULL,
    body VARCHAR(500) NOT NULL,
    is_read TINYINT(1) NOT NULL DEFAULT 0,
    event_key VARCHAR(191) NOT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    UNIQUE KEY uq_user_notification_event (event_key),
    KEY idx_user_notifications_user (user_id, is_read, created_at),
    CONSTRAINT fk_user_notifications_user
      FOREIGN KEY (user_id) REFERENCES users(user_id) ON DELETE CASCADE
  ) ENGINE=InnoDB;
END$$
DELIMITER ;

CALL fdps_profile_migration();
DROP PROCEDURE IF EXISTS fdps_profile_migration;
