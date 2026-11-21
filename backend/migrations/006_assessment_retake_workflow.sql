-- Keep the existing assessment attempt rows and add names used by the retake workflow.
ALTER TABLE assessment_attempts
  ADD COLUMN assessment_id VARCHAR(100) NULL AFTER user_id,
  ADD COLUMN attempted_at DATETIME(3) NULL AFTER created_at;

-- Copy the old values so no existing score history is lost.
UPDATE assessment_attempts
SET assessment_id = assessment_type,
    attempted_at = created_at
WHERE assessment_id IS NULL OR attempted_at IS NULL;

-- Make the new compatibility fields required for all future attempt rows.
ALTER TABLE assessment_attempts
  MODIFY assessment_id VARCHAR(100) NOT NULL,
  MODIFY attempted_at DATETIME(3) NOT NULL;

-- Store each learner's request without changing any existing assessment score row.
CREATE TABLE IF NOT EXISTS retake_requests (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  user_id VARCHAR(64) NOT NULL,
  assessment_id VARCHAR(100) NOT NULL,
  status ENUM('pending','approved','denied') NOT NULL DEFAULT 'pending',
  requested_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  reviewed_at DATETIME(3) NULL,
  reviewed_by VARCHAR(64) NULL,
  FOREIGN KEY (user_id) REFERENCES users(id),
  FOREIGN KEY (reviewed_by) REFERENCES users(id),
  INDEX (user_id, assessment_id, status),
  INDEX (status, requested_at)
);
