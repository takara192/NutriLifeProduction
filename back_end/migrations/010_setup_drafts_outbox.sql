-- Module A 1.1. Run after migrations 001..009 on SQL Server.
SET XACT_ABORT ON;
BEGIN TRANSACTION;

IF COL_LENGTH('dbo.reminderrules', 'active_from') IS NULL
    ALTER TABLE dbo.reminderrules ADD active_from DATE NULL;
IF COL_LENGTH('dbo.reminderrules', 'active_until') IS NULL
    ALTER TABLE dbo.reminderrules ADD active_until DATE NULL;
IF COL_LENGTH('dbo.reminderrules', 'setup_managed') IS NULL
    ALTER TABLE dbo.reminderrules ADD setup_managed BIT NOT NULL CONSTRAINT DF_rules_setup DEFAULT 0;
IF COL_LENGTH('dbo.notifications', 'claim_until') IS NULL
    ALTER TABLE dbo.notifications ADD claim_until VARCHAR(32) NULL;

IF OBJECT_ID('dbo.setupdrafts', 'U') IS NULL
BEGIN
    CREATE TABLE dbo.setupdrafts (
        id VARCHAR(32) NOT NULL PRIMARY KEY,
        user_id VARCHAR(32) NOT NULL REFERENCES dbo.users(id),
        revision INT NOT NULL DEFAULT 1,
        source_text NVARCHAR(4000) NOT NULL,
        payload NVARCHAR(MAX) NOT NULL,
        status VARCHAR(24) NOT NULL,
        expires VARCHAR(32) NOT NULL,
        confirmation_hash VARCHAR(64) NULL,
        result NVARCHAR(MAX) NULL,
        CONSTRAINT CK_SetupDraft_payload CHECK (ISJSON(payload) = 1)
    );
    CREATE INDEX IX_setupdrafts_user_id ON dbo.setupdrafts(user_id);
END;

IF OBJECT_ID('dbo.pushdeliveries', 'U') IS NULL
BEGIN
    CREATE TABLE dbo.pushdeliveries (
        id VARCHAR(32) NOT NULL PRIMARY KEY,
        notification_id VARCHAR(32) NOT NULL REFERENCES dbo.notifications(id) ON DELETE CASCADE,
        token_hash VARCHAR(64) NOT NULL,
        token VARCHAR(512) NOT NULL,
        status VARCHAR(16) NOT NULL DEFAULT 'pending',
        attempts INT NOT NULL DEFAULT 0,
        last_error VARCHAR(100) NULL,
        CONSTRAINT UQ_PushDelivery_target UNIQUE(notification_id, token_hash)
    );
    CREATE INDEX IX_pushdeliveries_notification_id ON dbo.pushdeliveries(notification_id);
END;

COMMIT TRANSACTION;
