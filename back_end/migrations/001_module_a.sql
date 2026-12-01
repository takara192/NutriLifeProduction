SET XACT_ABORT ON;

BEGIN TRY
    BEGIN TRANSACTION;

    CREATE TABLE dbo.Users (
        id VARCHAR(32) NOT NULL CONSTRAINT PK_Users PRIMARY KEY,
        email_normalized NVARCHAR(254) COLLATE Latin1_General_100_BIN2 NOT NULL,
        password_hash VARCHAR(255) NOT NULL,
        created_at DATETIME2(7) NOT NULL CONSTRAINT DF_Users_created_at DEFAULT (SYSUTCDATETIME()),
        timezone VARCHAR(80) NOT NULL CONSTRAINT DF_Users_timezone DEFAULT ('Asia/Ho_Chi_Minh'),
        CONSTRAINT UQ_Users_email_normalized UNIQUE (email_normalized),
        CONSTRAINT CK_Users_email_normalized CHECK (
            DATALENGTH(email_normalized) > 0
            AND DATALENGTH(email_normalized) = DATALENGTH(LTRIM(RTRIM(email_normalized)))
            AND email_normalized = LOWER(email_normalized COLLATE Latin1_General_100_CI_AS)
                COLLATE Latin1_General_100_BIN2
        )
    );

    CREATE TABLE dbo.Sessions (
        id VARCHAR(32) NOT NULL CONSTRAINT PK_Sessions PRIMARY KEY,
        user_id VARCHAR(32) NOT NULL,
        device_info NVARCHAR(100) NOT NULL,
        created_at DATETIME2(7) NOT NULL CONSTRAINT DF_Sessions_created_at DEFAULT (SYSUTCDATETIME()),
        revoked_at DATETIME2(7) NULL,
        refresh_token_hash CHAR(64) NOT NULL,
        CONSTRAINT FK_Sessions_Users FOREIGN KEY (user_id) REFERENCES dbo.Users (id),
        CONSTRAINT UQ_Sessions_refresh_token_hash UNIQUE (refresh_token_hash)
    );

    CREATE TABLE dbo.PasswordResetRequests (
        id VARCHAR(32) NOT NULL CONSTRAINT PK_PasswordResetRequests PRIMARY KEY,
        user_id VARCHAR(32) NOT NULL,
        token_hash CHAR(64) NOT NULL,
        expires_at DATETIME2(7) NOT NULL,
        used_at DATETIME2(7) NULL,
        CONSTRAINT FK_PasswordResetRequests_Users FOREIGN KEY (user_id) REFERENCES dbo.Users (id),
        CONSTRAINT UQ_PasswordResetRequests_token_hash UNIQUE (token_hash)
    );

    CREATE TABLE dbo.GoalVersions (
        id VARCHAR(32) NOT NULL CONSTRAINT PK_GoalVersions PRIMARY KEY,
        user_id VARCHAR(32) NOT NULL,
        effective_date DATE NOT NULL,
        calories_target INT NOT NULL,
        protein_g DECIMAL(10, 2) NULL,
        carbs_g DECIMAL(10, 2) NULL,
        fat_g DECIMAL(10, 2) NULL,
        CONSTRAINT FK_GoalVersions_Users FOREIGN KEY (user_id) REFERENCES dbo.Users (id)
    );

    CREATE TABLE dbo.ReminderRules (
        id VARCHAR(32) NOT NULL CONSTRAINT PK_ReminderRules PRIMARY KEY,
        user_id VARCHAR(32) NOT NULL,
        [type] VARCHAR(50) NOT NULL,
        cron_pattern VARCHAR(120) NOT NULL,
        is_active BIT NOT NULL CONSTRAINT DF_ReminderRules_is_active DEFAULT (1),
        device_tokens NVARCHAR(MAX) NOT NULL CONSTRAINT DF_ReminderRules_device_tokens DEFAULT (N'[]'),
        CONSTRAINT FK_ReminderRules_Users FOREIGN KEY (user_id) REFERENCES dbo.Users (id),
        CONSTRAINT UQ_ReminderRules_user_id_id UNIQUE (user_id, id),
        CONSTRAINT CK_ReminderRules_device_tokens CHECK (ISJSON(device_tokens) = 1)
    );

    CREATE TABLE dbo.Notifications (
        id VARCHAR(32) NOT NULL CONSTRAINT PK_Notifications PRIMARY KEY,
        user_id VARCHAR(32) NOT NULL,
        reminder_rule_id VARCHAR(32) NOT NULL,
        scheduled_at DATETIME2(7) NOT NULL,
        sent_at DATETIME2(7) NULL,
        read_at DATETIME2(7) NULL,
        CONSTRAINT FK_Notifications_Users FOREIGN KEY (user_id) REFERENCES dbo.Users (id),
        CONSTRAINT FK_Notifications_ReminderRules FOREIGN KEY (user_id, reminder_rule_id)
            REFERENCES dbo.ReminderRules (user_id, id),
        CONSTRAINT UQ_Notifications_schedule UNIQUE (user_id, reminder_rule_id, scheduled_at)
    );

    COMMIT TRANSACTION;
END TRY
BEGIN CATCH
    IF XACT_STATE() <> 0
        ROLLBACK TRANSACTION;
    THROW;
END CATCH;
