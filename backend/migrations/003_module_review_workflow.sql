CREATE TABLE IF NOT EXISTS module_review_requests (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  module_id VARCHAR(100) NOT NULL,
  requested_by VARCHAR(64) NOT NULL,
  status ENUM('pending','approved','rejected') NOT NULL DEFAULT 'pending',
  reason TEXT NULL,
  reviewed_by VARCHAR(64) NULL,
  reviewed_at DATETIME(3) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  FOREIGN KEY (module_id) REFERENCES training_modules(id),
  FOREIGN KEY (requested_by) REFERENCES users(id),
  FOREIGN KEY (reviewed_by) REFERENCES users(id),
  INDEX (module_id, status),
  INDEX (status, created_at)
);
