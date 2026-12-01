CREATE TABLE IF NOT EXISTS meals (
  id CHAR(36) NOT NULL,
  owner_id VARCHAR(120) NOT NULL,
  meal_name VARCHAR(120) NOT NULL,
  meal_type VARCHAR(24) NOT NULL,
  consumed_on DATE NOT NULL,
  source VARCHAR(16) NOT NULL DEFAULT 'manual',
  idempotency_key VARCHAR(80) NOT NULL,
  version INT UNSIGNED NOT NULL DEFAULT 1,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_meals_owner_idempotency (owner_id, idempotency_key),
  KEY idx_meals_owner_date (owner_id, consumed_on)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS meal_items (
  id CHAR(36) NOT NULL,
  meal_id CHAR(36) NOT NULL,
  food_id BIGINT UNSIGNED NOT NULL,
  food_name VARCHAR(120) NOT NULL COMMENT 'Snapshot at confirmation time',
  grams DECIMAL(8,1) NOT NULL,
  calories DECIMAL(8,1) NOT NULL DEFAULT 0,
  protein DECIMAL(8,1) NOT NULL DEFAULT 0,
  carbs DECIMAL(8,1) NOT NULL DEFAULT 0,
  fat DECIMAL(8,1) NOT NULL DEFAULT 0,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_meal_items_meal (meal_id),
  CONSTRAINT fk_meal_items_meal FOREIGN KEY (meal_id) REFERENCES meals(id) ON DELETE CASCADE,
  CONSTRAINT chk_meal_items_grams CHECK (grams > 0)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS water_entries (
  id CHAR(36) NOT NULL,
  owner_id VARCHAR(120) NOT NULL,
  consumed_on DATE NOT NULL,
  amount_ml INT UNSIGNED NOT NULL,
  consumed_at DATETIME NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_water_entries_owner_date (owner_id, consumed_on),
  CONSTRAINT chk_water_entries_amount CHECK (amount_ml > 0)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
