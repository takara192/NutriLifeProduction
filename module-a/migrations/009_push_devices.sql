-- Expo registrations are scoped to an authenticated session.
IF OBJECT_ID(N'dbo.pushdevices', N'U') IS NULL
BEGIN
    CREATE TABLE dbo.pushdevices (
        session_id VARCHAR(32) NOT NULL CONSTRAINT PK_pushdevices PRIMARY KEY,
        token_hash VARCHAR(64) NOT NULL CONSTRAINT UQ_pushdevices_token_hash UNIQUE,
        token VARCHAR(512) NOT NULL,
        CONSTRAINT FK_pushdevices_sessions FOREIGN KEY (session_id) REFERENCES dbo.Sessions (id)
    );
END;
