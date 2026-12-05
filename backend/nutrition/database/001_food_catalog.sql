CREATE TABLE IF NOT EXISTS foods (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  name VARCHAR(120) NOT NULL,
  category VARCHAR(40) NOT NULL,
  calories DECIMAL(8,1) NOT NULL DEFAULT 0 COMMENT 'kcal per 100 g',
  protein DECIMAL(8,1) NOT NULL DEFAULT 0 COMMENT 'g per 100 g',
  carbs DECIMAL(8,1) NOT NULL DEFAULT 0 COMMENT 'g per 100 g',
  fat DECIMAL(8,1) NOT NULL DEFAULT 0 COMMENT 'g per 100 g',
  owner_id VARCHAR(120) NULL COMMENT 'NULL means shared catalog item',
  is_active TINYINT NOT NULL DEFAULT 1,
  revision INT NOT NULL DEFAULT 1,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_foods_owner_category (owner_id, category),
  KEY idx_foods_name (name)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS food_servings (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  food_id BIGINT UNSIGNED NOT NULL,
  name VARCHAR(80) NOT NULL,
  grams DECIMAL(8,1) NOT NULL,
  PRIMARY KEY (id),
  KEY idx_food_servings_food (food_id),
  CONSTRAINT fk_food_servings_food FOREIGN KEY (food_id) REFERENCES foods(id) ON DELETE CASCADE,
  CONSTRAINT chk_food_servings_grams CHECK (grams > 0)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

INSERT INTO foods (id, name, category, calories, protein, carbs, fat, owner_id) VALUES
  (1, 'Cơm trắng', 'Tinh bột', 130, 2.7, 28.2, 0.3, NULL),
  (2, 'Ức gà luộc', 'Đạm', 165, 31, 0, 3.6, NULL),
  (3, 'Trứng gà luộc', 'Đạm', 155, 13, 1.1, 11, NULL),
  (4, 'Rau muống luộc', 'Rau củ', 19, 2.6, 3.1, 0.2, NULL),
  (5, 'Chuối', 'Trái cây', 89, 1.1, 22.8, 0.3, NULL),
  (6, 'Khoai lang luộc', 'Tinh bột', 86, 1.6, 20.1, 0.1, NULL),
  (7, 'Đậu hũ trắng', 'Đạm', 76, 8.1, 1.9, 4.8, NULL),
  (8, 'Cá hồi áp chảo', 'Đạm', 206, 22.1, 0, 12.4, NULL),
  (9, 'Bơ', 'Trái cây', 160, 2, 8.5, 14.7, NULL),
  (10, 'Sữa chua không đường', 'Sữa', 61, 3.5, 4.7, 3.3, NULL),
  (11, 'Yến mạch', 'Tinh bột', 389, 16.9, 66.3, 6.9, NULL),
  (12, 'Bông cải xanh luộc', 'Rau củ', 35, 2.4, 7.2, 0.4, NULL)
ON DUPLICATE KEY UPDATE id = VALUES(id);

INSERT INTO food_servings (food_id, name, grams)
SELECT f.id, s.name, s.grams
FROM (
  SELECT 1 food_id, '1 chén cơm' name, 150 grams UNION ALL SELECT 1, '1/2 chén', 75 UNION ALL
  SELECT 2, '1 miếng', 100 UNION ALL SELECT 2, '1/2 miếng', 50 UNION ALL
  SELECT 3, '1 quả', 50 UNION ALL SELECT 3, '2 quả', 100 UNION ALL
  SELECT 4, '1 đĩa', 100 UNION ALL SELECT 4, '1 bát', 60 UNION ALL
  SELECT 5, '1 quả', 118 UNION ALL
  SELECT 6, '1 củ', 130 UNION ALL SELECT 6, '1/2 củ', 65 UNION ALL
  SELECT 7, '1 miếng', 100 UNION ALL SELECT 7, '1/2 miếng', 50 UNION ALL
  SELECT 8, '1 miếng', 120 UNION ALL SELECT 8, '1/2 miếng', 60 UNION ALL
  SELECT 9, '1/2 quả', 75 UNION ALL SELECT 9, '1 quả', 150 UNION ALL
  SELECT 10, '1 hộp', 100 UNION ALL SELECT 10, '2 hộp', 200 UNION ALL
  SELECT 11, '1/2 cốc', 40 UNION ALL SELECT 11, '1 cốc', 80 UNION ALL
  SELECT 12, '1 bát', 100 UNION ALL SELECT 12, '1/2 bát', 50
) s JOIN foods f ON f.id = s.food_id
WHERE NOT EXISTS (
  SELECT 1 FROM food_servings existing WHERE existing.food_id = f.id AND existing.name = s.name
);

UPDATE food_servings SET name = '1 miếng' WHERE food_id = 2 AND name = '1 miếng vừa';
UPDATE food_servings SET name = '1 đĩa' WHERE food_id = 4 AND name = '1 đĩa nhỏ';
UPDATE food_servings SET name = '1 miếng' WHERE food_id = 8 AND name = '1 miếng vừa';
DELETE FROM food_servings WHERE food_id = 5 AND name = '1 quả nhỏ';
UPDATE food_servings SET name = '1 quả' WHERE food_id = 5 AND name = '1 quả vừa';
UPDATE food_servings SET name = '1 củ' WHERE food_id = 6 AND name = '1 củ vừa';
