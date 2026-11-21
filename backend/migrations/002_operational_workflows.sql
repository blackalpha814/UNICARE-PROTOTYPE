CREATE TABLE IF NOT EXISTS mfa_challenges (
  id CHAR(64) PRIMARY KEY,
  user_id VARCHAR(64) NOT NULL,
  challenge_hash CHAR(64) NOT NULL UNIQUE,
  expires_at DATETIME(3) NOT NULL,
  used_at DATETIME(3) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  FOREIGN KEY (user_id) REFERENCES users(id),
  INDEX (expires_at)
);

CREATE TABLE IF NOT EXISTS module_attempts (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  user_id VARCHAR(64) NOT NULL,
  module_id VARCHAR(100) NOT NULL,
  module_version INT UNSIGNED NOT NULL,
  attempt_number INT UNSIGNED NOT NULL,
  answers_json JSON NOT NULL,
  score TINYINT UNSIGNED NOT NULL,
  passed BOOLEAN NOT NULL DEFAULT FALSE,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  FOREIGN KEY (user_id) REFERENCES users(id),
  FOREIGN KEY (module_id) REFERENCES training_modules(id),
  INDEX (user_id, module_id, module_version)
);

CREATE TABLE IF NOT EXISTS incident_events (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  incident_id VARCHAR(32) NOT NULL,
  actor_id VARCHAR(64) NOT NULL,
  action VARCHAR(80) NOT NULL,
  from_status VARCHAR(40) NULL,
  to_status VARCHAR(40) NULL,
  notes TEXT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  FOREIGN KEY (incident_id) REFERENCES incidents(id),
  FOREIGN KEY (actor_id) REFERENCES users(id),
  INDEX (incident_id, created_at)
);

CREATE TABLE IF NOT EXISTS password_reset_tokens (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  user_id VARCHAR(64) NOT NULL,
  token_hash CHAR(64) NOT NULL UNIQUE,
  expires_at DATETIME(3) NOT NULL,
  used_at DATETIME(3) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  FOREIGN KEY (user_id) REFERENCES users(id),
  INDEX (expires_at)
);
