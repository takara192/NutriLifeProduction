-- Requires the Users table from 001_module_a.sql.
IF OBJECT_ID(N'dbo.profiles', N'U') IS NULL
BEGIN
    CREATE TABLE dbo.profiles (
        user_id VARCHAR(32) NOT NULL CONSTRAINT PK_profiles PRIMARY KEY,
        name NVARCHAR(100) NULL,
        birth_date DATE NULL,
        height_cm FLOAT NULL,
        weight_kg FLOAT NULL,
        activity_level VARCHAR(16) NULL,
        dietary_preferences NVARCHAR(MAX) NOT NULL,
        allergies NVARCHAR(MAX) NOT NULL,
        CONSTRAINT FK_profiles_users FOREIGN KEY (user_id) REFERENCES dbo.Users (id)
    );
END;
