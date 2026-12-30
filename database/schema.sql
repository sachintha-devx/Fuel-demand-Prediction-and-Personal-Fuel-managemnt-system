CREATE DATABASE IF NOT EXISTS fuel_negombo;
USE fuel_negombo;

CREATE TABLE IF NOT EXISTS users (
  user_id INT AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(100) NOT NULL,
  email VARCHAR(150) NOT NULL UNIQUE,
  password_hash VARCHAR(255) NOT NULL,
  vehicle_type VARCHAR(50) DEFAULT 'Car',
  role ENUM('user', 'staff', 'admin') DEFAULT 'user',
  station_id INT NULL,
  phone VARCHAR(20) NULL,
  vehicle_model VARCHAR(100) NULL,
  profile_photo VARCHAR(255) NULL,
  pending_email VARCHAR(150) NULL,
  email_verified TINYINT(1) NOT NULL DEFAULT 1,
  email_verified_at DATETIME NULL DEFAULT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS fuel_stations (
  station_id INT AUTO_INCREMENT PRIMARY KEY,
  station_name VARCHAR(150) NOT NULL,
  location VARCHAR(200) NOT NULL,
  area VARCHAR(100) NOT NULL,
  demand_level ENUM('Low', 'Medium', 'High', 'Very High') DEFAULT 'Medium',
  operating_hours VARCHAR(100) DEFAULT '6:00 AM - 10:00 PM',
  fuel_available TINYINT(1) DEFAULT 1,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS prediction_rules (
  rule_id INT AUTO_INCREMENT PRIMARY KEY,
  day_of_week VARCHAR(20) NOT NULL,
  time_start TIME NOT NULL,
  time_end TIME NOT NULL,
  location_area VARCHAR(100) NOT NULL,
  demand_level ENUM('Low', 'Medium', 'High', 'Very High') NOT NULL,
  description VARCHAR(255),
  priority INT DEFAULT 1
);

CREATE TABLE IF NOT EXISTS predictions (
  prediction_id INT AUTO_INCREMENT PRIMARY KEY,
  user_id INT NOT NULL,
  station_id INT NOT NULL,
  day VARCHAR(20) NOT NULL,
  time_slot VARCHAR(50) NOT NULL,
  predicted_demand ENUM('Low', 'Medium', 'High', 'Very High') NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (user_id) REFERENCES users(user_id) ON DELETE CASCADE,
  FOREIGN KEY (station_id) REFERENCES fuel_stations(station_id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS fuel_calculations (
  calculation_id INT AUTO_INCREMENT PRIMARY KEY,
  user_id INT NOT NULL,
  vehicle_type VARCHAR(50) NOT NULL,
  distance DECIMAL(10, 2) NOT NULL,
  required_fuel DECIMAL(10, 2) NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (user_id) REFERENCES users(user_id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS queue_details (
  queue_id INT AUTO_INCREMENT PRIMARY KEY,
  station_id INT NOT NULL UNIQUE,
  queue_length INT DEFAULT 0,
  wait_time_minutes INT DEFAULT 0,
  updated_by INT NULL,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  FOREIGN KEY (station_id) REFERENCES fuel_stations(station_id) ON DELETE CASCADE,
  FOREIGN KEY (updated_by) REFERENCES users(user_id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS demand_levels (
  demand_id INT AUTO_INCREMENT PRIMARY KEY,
  station_id INT NOT NULL,
  demand_level ENUM('Low', 'Medium', 'High', 'Very High') NOT NULL,
  reported_by INT NULL,
  notes TEXT,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  FOREIGN KEY (station_id) REFERENCES fuel_stations(station_id) ON DELETE CASCADE,
  FOREIGN KEY (reported_by) REFERENCES users(user_id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS chatbot_knowledge (
  knowledge_id INT AUTO_INCREMENT PRIMARY KEY,
  question_pattern VARCHAR(255) NOT NULL,
  answer TEXT NOT NULL,
  category VARCHAR(100) DEFAULT 'General'
);

-- Seed fuel stations in Negombo
INSERT INTO fuel_stations (station_name, location, area, demand_level, operating_hours) VALUES
('CPC Fuel Station - Negombo Main', 'Main Street, Negombo', 'Negombo Town', 'High', '6:00 AM - 10:00 PM'),
('IOC Fuel Station - Sea Street', 'Sea Street, Negombo', 'Negombo Town', 'Medium', '6:00 AM - 10:00 PM'),
('LAUGFS Fuel Station - Kurana', 'Kurana Road, Negombo', 'Kurana', 'Medium', '6:00 AM - 10:00 PM'),
('CPC Fuel Station - Dalupotha', 'Dalupotha, Negombo', 'Dalupotha', 'Low', '6:00 AM - 9:00 PM'),
('IOC Fuel Station - Kochchikade', 'Kochchikade Road, Negombo', 'Kochchikade', 'Medium', '6:00 AM - 10:00 PM'),
('LAUGFS Fuel Station - Periyamulla', 'Periyamulla, Negombo', 'Periyamulla', 'Low', '6:00 AM - 9:00 PM'),
('CPC Fuel Station - Ettukala', 'Ettukala Road, Negombo', 'Ettukala', 'Medium', '6:00 AM - 10:00 PM'),
('IOC Fuel Station - Pamunugama', 'Pamunugama Road, Negombo', 'Pamunugama', 'Low', '6:00 AM - 9:00 PM'),
('CPC Fuel Station - Katana', 'Katana Road, Negombo', 'Katana', 'Medium', '6:00 AM - 10:00 PM'),
('LAUGFS Fuel Station - Dankotuwa Road', 'Dankotuwa Road, Negombo', 'Dankotuwa Road', 'High', '6:00 AM - 10:00 PM');

-- Seed queue details
INSERT INTO queue_details (station_id, queue_length, wait_time_minutes) VALUES
(1, 25, 45), (2, 12, 20), (3, 8, 15), (4, 5, 10),
(5, 15, 25), (6, 3, 5), (7, 10, 18), (8, 4, 8),
(9, 14, 22), (10, 20, 35);

-- Seed prediction rules (rule-based, no AI)
INSERT INTO prediction_rules (day_of_week, time_start, time_end, location_area, demand_level, description, priority) VALUES
('Monday', '06:00:00', '09:00:00', 'Negombo Town', 'High', 'Weekday morning rush', 2),
('Monday', '17:00:00', '20:00:00', 'Negombo Town', 'High', 'Weekday evening rush', 2),
('Tuesday', '06:00:00', '09:00:00', 'Negombo Town', 'High', 'Weekday morning rush', 2),
('Tuesday', '17:00:00', '20:00:00', 'Negombo Town', 'High', 'Weekday evening rush', 2),
('Wednesday', '06:00:00', '09:00:00', 'Negombo Town', 'High', 'Weekday morning rush', 2),
('Wednesday', '17:00:00', '20:00:00', 'Negombo Town', 'High', 'Weekday evening rush', 2),
('Thursday', '06:00:00', '09:00:00', 'Negombo Town', 'High', 'Weekday morning rush', 2),
('Thursday', '17:00:00', '20:00:00', 'Negombo Town', 'High', 'Weekday evening rush', 2),
('Friday', '06:00:00', '10:00:00', 'Negombo Town', 'Very High', 'Friday morning peak', 3),
('Friday', '16:00:00', '21:00:00', 'Negombo Town', 'Very High', 'Friday evening peak', 3),
('Saturday', '08:00:00', '12:00:00', 'Negombo Town', 'Very High', 'Saturday morning peak', 3),
('Saturday', '14:00:00', '18:00:00', 'Negombo Town', 'High', 'Saturday afternoon', 2),
('Sunday', '08:00:00', '11:00:00', 'Negombo Town', 'Medium', 'Sunday morning', 1),
('Sunday', '14:00:00', '18:00:00', 'Negombo Town', 'Low', 'Sunday afternoon', 1),
('Monday', '10:00:00', '15:00:00', 'Negombo Town', 'Medium', 'Midday weekday', 1),
('Saturday', '08:00:00', '12:00:00', 'Kurana', 'Medium', 'Kurana Saturday', 1),
('Friday', '17:00:00', '20:00:00', 'Dankotuwa Road', 'High', 'Dankotuwa Friday evening', 2),
('Monday', '06:00:00', '09:00:00', 'Dalupotha', 'Low', 'Dalupotha morning', 1),
('Sunday', '08:00:00', '12:00:00', 'Pamunugama', 'Low', 'Pamunugama Sunday', 1),
('Friday', '16:00:00', '20:00:00', 'Katana', 'Medium', 'Katana Friday', 1);

-- Seed chatbot knowledge base
INSERT INTO chatbot_knowledge (question_pattern, answer, category) VALUES
('fuel shortage', 'During fuel shortages, use this system to check demand predictions and find stations with shorter queues in Negombo.', 'General'),
('queue', 'Queue lengths are updated by station staff. Check the Recommended Stations section for the lowest crowd levels.', 'Queues'),
('how much fuel', 'Use the Fuel Calculator: enter your vehicle type and travel distance to get your required fuel amount.', 'Calculator'),
('best time', 'Generally, Sunday afternoons and early weekday mornings (before 6 AM) have lower demand. Avoid Friday evenings.', 'Prediction'),
('negombo stations', 'We cover 10 fuel stations across Negombo Town, Kurana, Dalupotha, Kochchikade, and surrounding areas.', 'Stations'),
('vehicle types', 'Supported vehicle types: Car, Motorcycle, Three-wheeler, Van, Bus, and Truck. Each has different fuel efficiency.', 'Calculator'),
('register', 'Click Register on the login page to create a free account and start planning your fuel visits.', 'Account'),
('staff update', 'Fuel station staff can log in to update queue status and demand conditions for their assigned station.', 'Staff');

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

CREATE TABLE IF NOT EXISTS user_notifications (
  notification_id INT AUTO_INCREMENT PRIMARY KEY,
  user_id INT NOT NULL,
  category VARCHAR(50) NOT NULL,
  title VARCHAR(150) NOT NULL,
  body VARCHAR(500) NOT NULL,
  is_read TINYINT(1) NOT NULL DEFAULT 0,
  event_key VARCHAR(191) NOT NULL,
  station_id INT NULL,
  link_path VARCHAR(255) NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_user_notification_event (event_key),
  KEY idx_user_notifications_user (user_id, is_read, created_at),
  CONSTRAINT fk_user_notifications_user
    FOREIGN KEY (user_id) REFERENCES users(user_id) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS notification_preferences (
  user_id INT NOT NULL PRIMARY KEY,
  fuel_demand_alerts TINYINT(1) NOT NULL DEFAULT 0,
  queue_alerts TINYINT(1) NOT NULL DEFAULT 0,
  price_alerts TINYINT(1) NOT NULL DEFAULT 0,
  system_notifications TINYINT(1) NOT NULL DEFAULT 0,
  availability_alerts TINYINT(1) NOT NULL DEFAULT 0,
  station_status_alerts TINYINT(1) NOT NULL DEFAULT 0,
  in_app_notifications TINYINT(1) NOT NULL DEFAULT 1,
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
  status ENUM('pending','sent','accepted','failed') NOT NULL DEFAULT 'pending',
  provider_message_id VARCHAR(191) NULL,
  error_message VARCHAR(500) NULL,
  payload_json MEDIUMTEXT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_email_event (event_key),
  KEY idx_email_delivery_email (email),
  CONSTRAINT fk_email_delivery_user
    FOREIGN KEY (user_id) REFERENCES users(user_id) ON DELETE SET NULL
) ENGINE=InnoDB;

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

-- Default admin (password: admin123) - bcrypt hash generated at runtime in setup script
-- Default staff (password: staff123) assigned to station 1
-- Default user (password: user123)
