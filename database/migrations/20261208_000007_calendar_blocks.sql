-- Owner calendar: typed blocks (vacations, personal, events…), whole-day blocks and weekly repeats.
-- `reason` stays the internal note (never shown to customers). Repeats are stored as one row per
-- occurrence sharing `series_id`, so availability keeps a single, simple overlap check.
ALTER TABLE availability_blocks
  ADD COLUMN kind ENUM('vacation','personal','event','training','health','other') NOT NULL DEFAULT 'other',
  ADD COLUMN all_day TINYINT(1) NOT NULL DEFAULT 0,
  ADD COLUMN series_id CHAR(36) NULL,
  ADD COLUMN created_by BIGINT UNSIGNED NULL,
  ADD COLUMN updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP;
CREATE INDEX idx_blocks_series ON availability_blocks (series_id);
CREATE INDEX idx_orders_paid_at ON orders (paid_at);
