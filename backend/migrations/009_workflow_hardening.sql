CREATE TABLE IF NOT EXISTS retake_entitlements (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  user_id VARCHAR(64) NOT NULL,
  assessment_id VARCHAR(100) NOT NULL,
  source_request_id BIGINT UNSIGNED NULL,
  attempts_remaining TINYINT UNSIGNED NOT NULL,
  granted_by VARCHAR(64) NOT NULL,
  granted_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UNIQUE KEY (source_request_id),
  FOREIGN KEY (user_id) REFERENCES users(id),
  FOREIGN KEY (granted_by) REFERENCES users(id),
  INDEX (user_id, assessment_id)
);

INSERT IGNORE INTO retake_entitlements
  (user_id, assessment_id, source_request_id, attempts_remaining, granted_by)
SELECT user_id, assessment_id, id, 2, COALESCE(reviewed_by, user_id)
FROM retake_requests
WHERE status='approved';

ALTER TABLE audit_events
  ADD COLUMN IF NOT EXISTS source_ip VARCHAR(64) NULL AFTER details_json,
  ADD COLUMN IF NOT EXISTS user_agent VARCHAR(512) NULL AFTER source_ip;

CREATE TABLE IF NOT EXISTS password_reset_requests (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  email VARCHAR(254) NOT NULL,
  ip VARCHAR(64) NOT NULL,
  requested_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  INDEX (email, ip, requested_at)
);

-- Rollback: revoke these objects in a follow-up migration only.
