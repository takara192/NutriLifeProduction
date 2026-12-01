-- Requires 006_reminder_exceptions.sql and 001 (ReminderRules).
-- An exception now belongs to one reminder rule. reminder_rule_id is NULL only for
-- "skip every reminder on that date". Moves must name their rule, so rows written before
-- this migration that are moves keep NULL and are ignored by the scheduler.
IF COL_LENGTH(N'dbo.ReminderExceptions', N'reminder_rule_id') IS NULL
    ALTER TABLE dbo.ReminderExceptions ADD reminder_rule_id VARCHAR(32) NULL;

IF NOT EXISTS (SELECT 1 FROM sys.foreign_keys WHERE name = N'FK_ReminderExceptions_ReminderRules')
    ALTER TABLE dbo.ReminderExceptions ADD CONSTRAINT FK_ReminderExceptions_ReminderRules
        FOREIGN KEY (reminder_rule_id) REFERENCES dbo.ReminderRules (id);

-- One change per (user, rule, occurrence). SQL Server treats NULL rule ids as equal here,
-- which is the intent: a single "all rules" exception per user, date and time.
IF EXISTS (SELECT 1 FROM sys.key_constraints WHERE name = N'UQ_ReminderExceptions_occurrence'
                                               AND parent_object_id = OBJECT_ID(N'dbo.ReminderExceptions'))
    ALTER TABLE dbo.ReminderExceptions DROP CONSTRAINT UQ_ReminderExceptions_occurrence;

ALTER TABLE dbo.ReminderExceptions ADD CONSTRAINT UQ_ReminderExceptions_occurrence
    UNIQUE (user_id, reminder_rule_id, occurrence_date, original_time);
