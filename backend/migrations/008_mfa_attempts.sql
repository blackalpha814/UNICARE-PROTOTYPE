CREATE TABLE IF NOT EXISTS mfa_login_attempts (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  challenge_hash CHAR(64) NOT NULL,
  succeeded BOOLEAN NOT NULL,
  attempted_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  INDEX (challenge_hash, attempted_at)
);
