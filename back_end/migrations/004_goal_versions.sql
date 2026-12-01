-- GoalVersions already exists from 001_module_a.sql with the columns the API uses.
-- The API keeps one version per (user, effective_date) and looks goals up by
-- "greatest effective_date <= target date", so this index enforces the first and serves the second.
-- Fails if a user already has two versions on the same date; resolve those rows first.
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'UQ_GoalVersions_user_effective'
                                           AND object_id = OBJECT_ID(N'dbo.GoalVersions'))
    CREATE UNIQUE INDEX UQ_GoalVersions_user_effective ON dbo.GoalVersions (user_id, effective_date);
