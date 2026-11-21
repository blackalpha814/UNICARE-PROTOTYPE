ALTER TABLE training_modules
  ADD COLUMN archived_at DATETIME(3) NULL DEFAULT NULL AFTER updated_at;
