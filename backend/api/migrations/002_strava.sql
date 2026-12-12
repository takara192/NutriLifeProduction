CREATE TABLE dbo.strava_connections (
    user_id CHAR(32) NOT NULL PRIMARY KEY REFERENCES dbo.users(id) ON DELETE CASCADE,
    athlete_id BIGINT NOT NULL UNIQUE,
    access_secret NVARCHAR(1024) NOT NULL,
    refresh_secret NVARCHAR(1024) NOT NULL,
    token_expires BIGINT NOT NULL,
    connected_at DATETIME2(3) NOT NULL DEFAULT SYSUTCDATETIME(),
    last_synced_at DATETIME2(3),
    sync_status NVARCHAR(16) NOT NULL DEFAULT 'pending'
);

CREATE TABLE dbo.strava_oauth_attempts (
    state_digest CHAR(64) NOT NULL PRIMARY KEY,
    user_id CHAR(32) NOT NULL REFERENCES dbo.users(id) ON DELETE CASCADE,
    session_id CHAR(32) NOT NULL,
    client NVARCHAR(8) NOT NULL CHECK (client IN ('web', 'native')),
    expires_at DATETIME2(3) NOT NULL
);

CREATE INDEX ix_strava_attempt_expiry ON dbo.strava_oauth_attempts(expires_at);

CREATE TABLE dbo.strava_activity_cache (
    user_id CHAR(32) NOT NULL REFERENCES dbo.strava_connections(user_id) ON DELETE CASCADE,
    activity_id BIGINT NOT NULL,
    name NVARCHAR(150) NOT NULL,
    sport_type NVARCHAR(48) NOT NULL,
    started_at DATETIME2(3) NOT NULL,
    moving_seconds INT NOT NULL CHECK (moving_seconds >= 0),
    distance_m DECIMAL(12,2),
    expires_at DATETIME2(3) NOT NULL,
    CONSTRAINT pk_strava_activity_cache PRIMARY KEY (user_id, activity_id)
);

CREATE INDEX ix_strava_cache_expiry ON dbo.strava_activity_cache(expires_at);

CREATE TABLE dbo.strava_sync_jobs (
    id CHAR(64) NOT NULL PRIMARY KEY,
    user_id CHAR(32) NOT NULL REFERENCES dbo.strava_connections(user_id) ON DELETE CASCADE,
    activity_id BIGINT,
    kind NVARCHAR(16) NOT NULL CHECK (kind IN ('initial', 'create', 'update', 'delete', 'revoke')),
    page INT NOT NULL DEFAULT 1,
    event_time BIGINT NOT NULL,
    pending_at DATETIME2(3) NOT NULL DEFAULT SYSUTCDATETIME(),
    attempts INT NOT NULL DEFAULT 0,
    expires_at DATETIME2(3) NOT NULL DEFAULT DATEADD(day, 2, SYSUTCDATETIME())
);

CREATE INDEX ix_strava_jobs_due ON dbo.strava_sync_jobs(pending_at, user_id);
