CREATE TABLE dbo.profile_health (
    user_id CHAR(32) NOT NULL PRIMARY KEY REFERENCES dbo.users(id),
    conditions NVARCHAR(MAX) NOT NULL,
    avoided_tags NVARCHAR(MAX) NOT NULL,
    updated_at DATETIME2(3) NOT NULL DEFAULT SYSUTCDATETIME(),
    CONSTRAINT profile_health_conditions_json CHECK (ISJSON(conditions) = 1),
    CONSTRAINT profile_health_avoided_tags_json CHECK (ISJSON(avoided_tags) = 1)
);

CREATE TABLE dbo.food_safety_profiles (
    food_id BIGINT NOT NULL PRIMARY KEY REFERENCES dbo.foods(id) ON DELETE CASCADE,
    tags_json NVARCHAR(MAX) NOT NULL,
    complete BIT NOT NULL DEFAULT 0,
    updated_at DATETIME2(3) NOT NULL DEFAULT SYSUTCDATETIME(),
    CONSTRAINT food_safety_profiles_tags_json CHECK (ISJSON(tags_json) = 1)
);
