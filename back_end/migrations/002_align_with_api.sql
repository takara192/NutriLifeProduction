-- Aligns the tables from 001_module_a.sql with the SQLAlchemy models in nutrimate/db.py.
-- Idempotent: every step checks the current shape first, so it is safe to re-run and
-- safe on a database where the API's own create_all already created the tables.
-- The API stores timestamps as ISO-8601 strings (VARCHAR(32), UTC, e.g. 2026-11-30T08:27:02+00:00).
-- DDL that touches a column created earlier in this script runs through EXEC so it compiles
-- only after that column exists.
SET XACT_ABORT ON;

BEGIN TRY
    BEGIN TRANSACTION;

    ---------------------------------------------------------------- Users
    IF COL_LENGTH('dbo.Users', 'email_normalized') IS NOT NULL AND COL_LENGTH('dbo.Users', 'email') IS NULL
        EXEC sp_rename 'dbo.Users.email_normalized', 'email', 'COLUMN';

    IF COL_LENGTH('dbo.Users', 'password_hash') IS NOT NULL AND COL_LENGTH('dbo.Users', 'password') IS NULL
        EXEC sp_rename 'dbo.Users.password_hash', 'password', 'COLUMN';

    IF COL_LENGTH('dbo.Users', 'revision') IS NULL
        ALTER TABLE dbo.Users ADD revision INT NOT NULL CONSTRAINT DF_Users_revision DEFAULT (1);

    IF COL_LENGTH('dbo.Users', 'created_at') IS NOT NULL AND COL_LENGTH('dbo.Users', 'created') IS NULL
    BEGIN
        EXEC('ALTER TABLE dbo.Users ADD created VARCHAR(32) NULL');
        EXEC('UPDATE dbo.Users SET created = CONVERT(VARCHAR(19), created_at, 126) + ''+00:00''');
        EXEC('ALTER TABLE dbo.Users ALTER COLUMN created VARCHAR(32) NOT NULL');
        ALTER TABLE dbo.Users DROP CONSTRAINT DF_Users_created_at;
        ALTER TABLE dbo.Users DROP COLUMN created_at;
    END;

    -- `timezone` has no model field; its NOT NULL DEFAULT keeps API inserts working, so it stays.

    -------------------------------------------------------------- Sessions
    IF COL_LENGTH('dbo.Sessions', 'device_info') IS NOT NULL AND COL_LENGTH('dbo.Sessions', 'device') IS NULL
        EXEC sp_rename 'dbo.Sessions.device_info', 'device', 'COLUMN';

    -- The API tracks access tokens by SHA-256 digest. Rows that predate this column cannot
    -- hold a valid token, so they get a unique placeholder and an already-passed expiry.
    IF COL_LENGTH('dbo.Sessions', 'digest') IS NULL
    BEGIN
        EXEC('ALTER TABLE dbo.Sessions ADD digest VARCHAR(64) NULL');
        EXEC('UPDATE dbo.Sessions SET digest = LOWER(CONVERT(VARCHAR(64), HASHBYTES(''SHA2_256'', id), 2))');
        EXEC('ALTER TABLE dbo.Sessions ALTER COLUMN digest VARCHAR(64) NOT NULL');
        EXEC('ALTER TABLE dbo.Sessions ADD CONSTRAINT UQ_Sessions_digest UNIQUE (digest)');
    END;

    IF COL_LENGTH('dbo.Sessions', 'created_at') IS NOT NULL AND COL_LENGTH('dbo.Sessions', 'created') IS NULL
    BEGIN
        EXEC('ALTER TABLE dbo.Sessions ADD created VARCHAR(32) NULL');
        EXEC('UPDATE dbo.Sessions SET created = CONVERT(VARCHAR(19), created_at, 126) + ''+00:00''');
        EXEC('ALTER TABLE dbo.Sessions ALTER COLUMN created VARCHAR(32) NOT NULL');
        ALTER TABLE dbo.Sessions DROP CONSTRAINT DF_Sessions_created_at;
        ALTER TABLE dbo.Sessions DROP COLUMN created_at;
    END;

    IF COL_LENGTH('dbo.Sessions', 'expires') IS NULL
    BEGIN
        EXEC('ALTER TABLE dbo.Sessions ADD expires VARCHAR(32) NULL');
        EXEC('UPDATE dbo.Sessions SET expires = created');
        EXEC('ALTER TABLE dbo.Sessions ALTER COLUMN expires VARCHAR(32) NOT NULL');
    END;

    IF COL_LENGTH('dbo.Sessions', 'revoked_at') IS NOT NULL AND COL_LENGTH('dbo.Sessions', 'revoked') IS NULL
    BEGIN
        EXEC('ALTER TABLE dbo.Sessions ADD revoked VARCHAR(32) NULL');
        EXEC('UPDATE dbo.Sessions SET revoked = CONVERT(VARCHAR(19), revoked_at, 126) + ''+00:00''');
        ALTER TABLE dbo.Sessions DROP COLUMN revoked_at;
    END;

    IF COL_LENGTH('dbo.Sessions', 'last_seen') IS NULL
        ALTER TABLE dbo.Sessions ADD last_seen VARCHAR(32) NULL;

    -- Legacy sessions have no refresh token, so the column must be nullable. A plain UNIQUE
    -- constraint would allow only one NULL, so uniqueness applies to non-NULL values only.
    IF EXISTS (SELECT 1 FROM sys.key_constraints WHERE name = 'UQ_Sessions_refresh_token_hash'
                                                   AND parent_object_id = OBJECT_ID('dbo.Sessions'))
        ALTER TABLE dbo.Sessions DROP CONSTRAINT UQ_Sessions_refresh_token_hash;
    IF EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID('dbo.Sessions')
                                           AND name = 'refresh_token_hash' AND (is_nullable = 0 OR max_length <> 64))
        ALTER TABLE dbo.Sessions ALTER COLUMN refresh_token_hash VARCHAR(64) NULL;
    IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'UX_Sessions_refresh_token_hash'
                                               AND object_id = OBJECT_ID('dbo.Sessions'))
        EXEC('CREATE UNIQUE INDEX UX_Sessions_refresh_token_hash ON dbo.Sessions (refresh_token_hash)
              WHERE refresh_token_hash IS NOT NULL');

    IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'ix_sessions_user_id'
                                               AND object_id = OBJECT_ID('dbo.Sessions'))
        CREATE INDEX ix_sessions_user_id ON dbo.Sessions (user_id);

    ------------------------------------------------- PasswordResetRequests
    IF COL_LENGTH('dbo.PasswordResetRequests', 'expires_at') IS NOT NULL
       AND COL_LENGTH('dbo.PasswordResetRequests', 'expires') IS NULL
    BEGIN
        EXEC('ALTER TABLE dbo.PasswordResetRequests ADD expires VARCHAR(32) NULL');
        EXEC('UPDATE dbo.PasswordResetRequests
              SET expires = CONVERT(VARCHAR(19), expires_at, 126) + ''+00:00''');
        EXEC('ALTER TABLE dbo.PasswordResetRequests ALTER COLUMN expires VARCHAR(32) NOT NULL');
        ALTER TABLE dbo.PasswordResetRequests DROP COLUMN expires_at;
    END;

    IF COL_LENGTH('dbo.PasswordResetRequests', 'used_at') IS NOT NULL
       AND COL_LENGTH('dbo.PasswordResetRequests', 'used') IS NULL
    BEGIN
        EXEC('ALTER TABLE dbo.PasswordResetRequests ADD used VARCHAR(32) NULL');
        EXEC('UPDATE dbo.PasswordResetRequests SET used = CONVERT(VARCHAR(19), used_at, 126) + ''+00:00''');
        ALTER TABLE dbo.PasswordResetRequests DROP COLUMN used_at;
    END;

    -- token_hash stays CHAR(64): the model's VARCHAR(64) behaves the same for 64-char SHA-256 hex.

    IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'ix_password_reset_requests_user_id'
                                               AND object_id = OBJECT_ID('dbo.PasswordResetRequests'))
        CREATE INDEX ix_password_reset_requests_user_id ON dbo.PasswordResetRequests (user_id);

    COMMIT TRANSACTION;
END TRY
BEGIN CATCH
    IF XACT_STATE() <> 0
        ROLLBACK TRANSACTION;
    THROW;
END CATCH;
