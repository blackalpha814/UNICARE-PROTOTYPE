CREATE TABLE IF NOT EXISTS migrations (
  version VARCHAR(64) PRIMARY KEY,
  checksum CHAR(64) NOT NULL,
  started_at DATETIME(3) NOT NULL,
  completed_at DATETIME(3) NULL,
  duration_ms INT NULL,
  outcome ENUM('running','success','failed') NOT NULL,
  diagnostics TEXT NULL
);

CREATE TABLE IF NOT EXISTS users (
  id VARCHAR(64) PRIMARY KEY,
  name VARCHAR(160) NOT NULL,
  email VARCHAR(254) NOT NULL UNIQUE,
  role ENUM('Administrator','Employee','Incident Investigator') NOT NULL,
  password_hash VARCHAR(255) NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  deactivated_at DATETIME(3) NULL
);

CREATE TABLE IF NOT EXISTS user_mfa (
  user_id VARCHAR(64) PRIMARY KEY,
  enabled BOOLEAN NOT NULL DEFAULT FALSE,
  method VARCHAR(32) NULL,
  secret_ciphertext VARBINARY(512) NULL,
  FOREIGN KEY (user_id) REFERENCES users(id)
);

CREATE TABLE IF NOT EXISTS sessions (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  user_id VARCHAR(64) NOT NULL,
  token_hash CHAR(64) NOT NULL UNIQUE,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  last_seen_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  expires_at DATETIME(3) NOT NULL,
  revoked_at DATETIME(3) NULL,
  FOREIGN KEY (user_id) REFERENCES users(id),
  INDEX (user_id, expires_at)
);

CREATE TABLE IF NOT EXISTS training_modules (
  id VARCHAR(100) PRIMARY KEY,
  title VARCHAR(80) NOT NULL,
  summary VARCHAR(300) NOT NULL,
  risk ENUM('High','Medium','Low') NOT NULL,
  minutes SMALLINT UNSIGNED NOT NULL,
  status ENUM('draft','published','archived') NOT NULL DEFAULT 'draft',
  version INT UNSIGNED NOT NULL DEFAULT 1,
  content_json JSON NOT NULL,
  created_by VARCHAR(64) NOT NULL,
  updated_by VARCHAR(64) NOT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  FOREIGN KEY (created_by) REFERENCES users(id),
  FOREIGN KEY (updated_by) REFERENCES users(id),
  INDEX(status)
);

CREATE TABLE IF NOT EXISTS module_versions (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  module_id VARCHAR(100) NOT NULL,
  version INT UNSIGNED NOT NULL,
  content_json JSON NOT NULL,
  created_by VARCHAR(64) NOT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UNIQUE KEY(module_id, version),
  FOREIGN KEY (module_id) REFERENCES training_modules(id),
  FOREIGN KEY (created_by) REFERENCES users(id)
);

CREATE TABLE IF NOT EXISTS training_assignments (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  user_id VARCHAR(64) NOT NULL,
  module_id VARCHAR(100) NOT NULL,
  module_version INT UNSIGNED NOT NULL,
  status ENUM('not_started','in_progress','failed','completed') NOT NULL DEFAULT 'not_started',
  progress TINYINT UNSIGNED NOT NULL DEFAULT 0,
  due_at DATETIME(3) NULL,
  started_at DATETIME(3) NULL,
  completed_at DATETIME(3) NULL,
  UNIQUE KEY(user_id, module_id, module_version),
  FOREIGN KEY (user_id) REFERENCES users(id),
  FOREIGN KEY (module_id) REFERENCES training_modules(id)
);

CREATE TABLE IF NOT EXISTS assessment_attempts (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  user_id VARCHAR(64) NOT NULL,
  assessment_type ENUM('pre','post') NOT NULL,
  module_id VARCHAR(100) NULL,
  module_version INT UNSIGNED NULL,
  attempt_number INT UNSIGNED NOT NULL,
  answers_json JSON NOT NULL,
  score TINYINT UNSIGNED NOT NULL,
  passed BOOLEAN NOT NULL DEFAULT FALSE,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  FOREIGN KEY (user_id) REFERENCES users(id),
  INDEX(user_id, assessment_type)
);

CREATE TABLE IF NOT EXISTS scenario_results (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  user_id VARCHAR(64) NOT NULL,
  scenario_id VARCHAR(100) NOT NULL,
  selected_index TINYINT UNSIGNED NOT NULL,
  safe BOOLEAN NOT NULL,
  feedback TEXT NOT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UNIQUE KEY(user_id, scenario_id),
  FOREIGN KEY (user_id) REFERENCES users(id)
);

CREATE TABLE IF NOT EXISTS incidents (
  id VARCHAR(32) PRIMARY KEY,
  reporter_id VARCHAR(64) NOT NULL,
  category VARCHAR(120) NOT NULL,
  severity ENUM('Low','Medium','High') NOT NULL,
  status ENUM('New','Acknowledged','Under investigation','Action required','Resolved','Closed') NOT NULL DEFAULT 'New',
  summary TEXT NOT NULL,
  assigned_investigator VARCHAR(64) NULL,
  investigation_notes TEXT NULL,
  actions TEXT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  closed_at DATETIME(3) NULL,
  FOREIGN KEY (reporter_id) REFERENCES users(id),
  FOREIGN KEY (assigned_investigator) REFERENCES users(id),
  INDEX(status, severity)
);

CREATE TABLE IF NOT EXISTS audit_events (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  actor_id VARCHAR(64) NULL,
  action VARCHAR(100) NOT NULL,
  entity_type VARCHAR(64) NOT NULL,
  entity_id VARCHAR(100) NULL,
  details_json JSON NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  FOREIGN KEY (actor_id) REFERENCES users(id),
  INDEX(created_at, entity_type)
);
