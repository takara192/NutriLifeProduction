-- Soft-deleted reminder rules stay in place because Notifications reference them.
IF COL_LENGTH(N'dbo.ReminderRules', N'deleted_at') IS NULL
    ALTER TABLE dbo.ReminderRules ADD deleted_at VARCHAR(32) NULL;

IF NOT EXISTS (
    SELECT 1 FROM sys.indexes
    WHERE name = N'UQ_ReminderRules_user_id_id'
      AND object_id = OBJECT_ID(N'dbo.ReminderRules')
)
    CREATE UNIQUE INDEX UQ_ReminderRules_user_id_id ON dbo.ReminderRules (user_id, id);

IF NOT EXISTS (
    SELECT 1 FROM sys.indexes
    WHERE name = N'IX_Notifications_user_schedule'
      AND object_id = OBJECT_ID(N'dbo.Notifications')
)
    CREATE INDEX IX_Notifications_user_schedule ON dbo.Notifications (user_id, scheduled_at, id);
