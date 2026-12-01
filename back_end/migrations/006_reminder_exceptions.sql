-- Requires Users (001). One-off changes to the weekly reminder schedule.
-- original_time is 'HH:MM' for one reminder, or '' for every reminder on occurrence_date.
IF OBJECT_ID(N'dbo.ReminderExceptions', N'U') IS NULL
BEGIN
    CREATE TABLE dbo.ReminderExceptions (
        id VARCHAR(32) NOT NULL CONSTRAINT PK_ReminderExceptions PRIMARY KEY,
        user_id VARCHAR(32) NOT NULL,
        occurrence_date DATE NOT NULL,
        original_time VARCHAR(5) NOT NULL CONSTRAINT DF_ReminderExceptions_original_time DEFAULT (''),
        action VARCHAR(8) NOT NULL,
        new_date DATE NULL,
        new_time VARCHAR(5) NULL,
        created VARCHAR(32) NOT NULL,
        CONSTRAINT FK_ReminderExceptions_Users FOREIGN KEY (user_id) REFERENCES dbo.Users (id),
        CONSTRAINT UQ_ReminderExceptions_occurrence UNIQUE (user_id, occurrence_date, original_time),
        CONSTRAINT CK_ReminderExceptions_action CHECK (
            (action = 'skip' AND new_date IS NULL AND new_time IS NULL)
            OR (action = 'move' AND new_date IS NOT NULL AND new_time IS NOT NULL))
    );
    CREATE INDEX ix_reminderexceptions_user_id ON dbo.ReminderExceptions (user_id);
END;
