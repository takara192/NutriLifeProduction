-- Requires the Users table from 001_module_a.sql.
-- Holds AI-extracted plans until the user confirms them; rows here are not goals.
IF OBJECT_ID(N'dbo.DraftGoals', N'U') IS NULL
BEGIN
    CREATE TABLE dbo.DraftGoals (
        id VARCHAR(32) NOT NULL CONSTRAINT PK_DraftGoals PRIMARY KEY,
        user_id VARCHAR(32) NOT NULL,
        source_text NVARCHAR(500) NOT NULL,
        sessions_per_week INT NOT NULL,
        free_days NVARCHAR(MAX) NOT NULL,
        reminder_times NVARCHAR(MAX) NOT NULL,
        created VARCHAR(32) NOT NULL,
        CONSTRAINT FK_DraftGoals_Users FOREIGN KEY (user_id) REFERENCES dbo.Users (id)
    );
    CREATE INDEX ix_draftgoals_user_id ON dbo.DraftGoals (user_id);
END;

-- Drafts expire and can be confirmed once. Older rows keep NULL expires, which never counts as valid.
IF COL_LENGTH(N'dbo.DraftGoals', 'expires') IS NULL
    ALTER TABLE dbo.DraftGoals ADD expires VARCHAR(32) NULL;
IF COL_LENGTH(N'dbo.DraftGoals', 'used') IS NULL
    ALTER TABLE dbo.DraftGoals ADD used VARCHAR(32) NULL;
