CREATE TABLE IF NOT EXISTS meal_analyses (
  id CHAR(36) NOT NULL,
  draft_id CHAR(36) NOT NULL,
  owner_id VARCHAR(120) NOT NULL,
  status VARCHAR(24) NOT NULL,
  meal_name VARCHAR(120) NOT NULL,
  note VARCHAR(400) NOT NULL DEFAULT '',
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_meal_analyses_draft (draft_id),
  KEY idx_meal_analyses_owner_created (owner_id, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS meal_drafts (
  id CHAR(36) NOT NULL,
  analysis_id CHAR(36) NOT NULL,
  owner_id VARCHAR(120) NOT NULL,
  status VARCHAR(24) NOT NULL,
  meal_name VARCHAR(120) NOT NULL,
  note VARCHAR(400) NOT NULL DEFAULT '',
  items JSON NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  confirmed_at TIMESTAMP NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_meal_drafts_analysis (analysis_id),
  KEY idx_meal_drafts_owner_created (owner_id, created_at),
  CONSTRAINT fk_meal_drafts_analysis FOREIGN KEY (analysis_id) REFERENCES meal_analyses(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

