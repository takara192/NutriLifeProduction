-- Module A: federated identity and short-lived OAuth/handoff state.
SET XACT_ABORT ON;
BEGIN TRANSACTION;

IF OBJECT_ID('dbo.googleidentities', 'U') IS NULL
BEGIN
    CREATE TABLE dbo.googleidentities (
        subject VARCHAR(255) NOT NULL PRIMARY KEY,
        user_id VARCHAR(32) NOT NULL UNIQUE REFERENCES dbo.users(id),
        email NVARCHAR(254) NOT NULL
    );
END;

IF OBJECT_ID('dbo.googleattempts', 'U') IS NULL
BEGIN
    CREATE TABLE dbo.googleattempts (
        state_hash VARCHAR(64) NOT NULL PRIMARY KEY,
        browser_hash VARCHAR(64) NULL,
        nonce VARCHAR(128) NOT NULL,
        verifier VARCHAR(128) NOT NULL,
        client VARCHAR(8) NOT NULL,
        device NVARCHAR(100) NOT NULL,
        handoff_challenge VARCHAR(64) NULL,
        link_session_id VARCHAR(32) NULL REFERENCES dbo.sessions(id),
        expires VARCHAR(32) NOT NULL,
        used VARCHAR(32) NULL
    );
END;

IF OBJECT_ID('dbo.googlehandoffs', 'U') IS NULL
BEGIN
    CREATE TABLE dbo.googlehandoffs (
        code_hash VARCHAR(64) NOT NULL PRIMARY KEY,
        user_id VARCHAR(32) NOT NULL REFERENCES dbo.users(id),
        challenge VARCHAR(64) NOT NULL,
        device NVARCHAR(100) NOT NULL,
        expires VARCHAR(32) NOT NULL,
        used VARCHAR(32) NULL
    );
END;

COMMIT TRANSACTION;
