CREATE TABLE dbo.[foods] (
    [id] BIGINT IDENTITY(1,1) NOT NULL,
    [name] NVARCHAR(120) NOT NULL,
    [category] NVARCHAR(40) NOT NULL,
    [calories] DECIMAL(8,1) NOT NULL DEFAULT 0,
    [protein] DECIMAL(8,1) NOT NULL DEFAULT 0,
    [carbs] DECIMAL(8,1) NOT NULL DEFAULT 0,
    [fat] DECIMAL(8,1) NOT NULL DEFAULT 0,
    [owner_id] NVARCHAR(120) NULL,
    [is_active] TINYINT NOT NULL DEFAULT 1,
    [revision] INT NOT NULL DEFAULT 1,
    [created_at] DATETIME2(3) NOT NULL DEFAULT SYSUTCDATETIME(),
    PRIMARY KEY ([id])
);

CREATE INDEX [idx_foods_owner_category] ON dbo.[foods] ([owner_id], [category]);

CREATE INDEX [idx_foods_name] ON dbo.[foods] ([name]);

CREATE TABLE dbo.[food_servings] (
    [id] BIGINT IDENTITY(1,1) NOT NULL,
    [food_id] BIGINT NOT NULL,
    [name] NVARCHAR(80) NOT NULL,
    [grams] DECIMAL(8,1) NOT NULL,
    PRIMARY KEY ([id]),
    CONSTRAINT fk_food_servings_food FOREIGN KEY ([food_id]) REFERENCES dbo.foods([id]) ON DELETE CASCADE,
    CONSTRAINT chk_food_servings_grams CHECK (grams > 0)
);

CREATE INDEX [idx_food_servings_food] ON dbo.[food_servings] ([food_id]);

CREATE TABLE dbo.[meal_analyses] (
    [id] CHAR(36) NOT NULL,
    [draft_id] CHAR(36) NOT NULL,
    [owner_id] NVARCHAR(120) NOT NULL,
    [status] NVARCHAR(24) NOT NULL,
    [meal_name] NVARCHAR(120) NOT NULL,
    [note] NVARCHAR(400) NOT NULL DEFAULT '',
    [created_at] DATETIME2(3) NOT NULL DEFAULT SYSUTCDATETIME(),
    PRIMARY KEY ([id]),
    UNIQUE ([draft_id])
);

CREATE INDEX [idx_meal_analyses_owner_created] ON dbo.[meal_analyses] ([owner_id], [created_at]);

CREATE TABLE dbo.[meal_drafts] (
    [id] CHAR(36) NOT NULL,
    [analysis_id] CHAR(36) NOT NULL,
    [owner_id] NVARCHAR(120) NOT NULL,
    [status] NVARCHAR(24) NOT NULL,
    [meal_name] NVARCHAR(120) NOT NULL,
    [note] NVARCHAR(400) NOT NULL DEFAULT '',
    [items] NVARCHAR(MAX) NOT NULL,
    [created_at] DATETIME2(3) NOT NULL DEFAULT SYSUTCDATETIME(),
    [confirmed_at] DATETIME2(3) NULL,
    PRIMARY KEY ([id]),
    CONSTRAINT fk_meal_drafts_analysis FOREIGN KEY ([analysis_id]) REFERENCES dbo.meal_analyses([id]) ON DELETE CASCADE,
    UNIQUE ([analysis_id])
);

CREATE INDEX [idx_meal_drafts_owner_created] ON dbo.[meal_drafts] ([owner_id], [created_at]);

CREATE TABLE dbo.[meals] (
    [id] CHAR(36) NOT NULL,
    [owner_id] NVARCHAR(120) NOT NULL,
    [meal_name] NVARCHAR(120) NOT NULL,
    [meal_type] NVARCHAR(24) NOT NULL,
    [consumed_on] DATE NOT NULL,
    [source] NVARCHAR(16) NOT NULL DEFAULT 'manual',
    [idempotency_key] NVARCHAR(80) NOT NULL,
    [version] INT NOT NULL DEFAULT 1,
    [created_at] DATETIME2(3) NOT NULL DEFAULT SYSUTCDATETIME(),
    [updated_at] DATETIME2(3) NOT NULL DEFAULT SYSUTCDATETIME(),
    PRIMARY KEY ([id]),
    UNIQUE ([owner_id], [idempotency_key])
);

CREATE INDEX [idx_meals_owner_date] ON dbo.[meals] ([owner_id], [consumed_on]);

CREATE TABLE dbo.[meal_items] (
    [id] CHAR(36) NOT NULL,
    [meal_id] CHAR(36) NOT NULL,
    [food_id] BIGINT NOT NULL,
    [food_name] NVARCHAR(120) NOT NULL,
    [grams] DECIMAL(8,1) NOT NULL,
    [calories] DECIMAL(8,1) NOT NULL DEFAULT 0,
    [protein] DECIMAL(8,1) NOT NULL DEFAULT 0,
    [carbs] DECIMAL(8,1) NOT NULL DEFAULT 0,
    [fat] DECIMAL(8,1) NOT NULL DEFAULT 0,
    [created_at] DATETIME2(3) NOT NULL DEFAULT SYSUTCDATETIME(),
    PRIMARY KEY ([id]),
    CONSTRAINT fk_meal_items_meal FOREIGN KEY ([meal_id]) REFERENCES dbo.meals([id]) ON DELETE CASCADE,
    CONSTRAINT chk_meal_items_grams CHECK (grams > 0)
);

CREATE INDEX [idx_meal_items_meal] ON dbo.[meal_items] ([meal_id]);

CREATE TABLE dbo.[water_entries] (
    [id] CHAR(36) NOT NULL,
    [owner_id] NVARCHAR(120) NOT NULL,
    [consumed_on] DATE NOT NULL,
    [amount_ml] INT NOT NULL,
    [consumed_at] DATETIME2(3) NOT NULL,
    [created_at] DATETIME2(3) NOT NULL DEFAULT SYSUTCDATETIME(),
    PRIMARY KEY ([id]),
    CONSTRAINT chk_water_entries_amount CHECK (amount_ml > 0)
);

CREATE INDEX [idx_water_entries_owner_date] ON dbo.[water_entries] ([owner_id], [consumed_on]);

CREATE TABLE [dbo].[Recipes] (
    [id] CHAR(36),
    [ownerId] CHAR(36) null,
    [revision] int not null,
    [publishedVersionId] CHAR(36) null,
    [draftVersionId] CHAR(36) null,
    [createdAt] DATETIME2(3) not null CONSTRAINT [recipes_createdat_default] DEFAULT SYSUTCDATETIME(),
    [updatedAt] DATETIME2(3) not null CONSTRAINT [recipes_updatedat_default] DEFAULT SYSUTCDATETIME(),
    [archivedAt] DATETIME2(3) null,
    CONSTRAINT [Recipes_pkey] PRIMARY KEY ([id]),
    check (revision >= 1)
);

CREATE INDEX [recipes_ownerid_updatedat_index] ON [dbo].[Recipes] ([ownerId], [updatedAt]);

CREATE TABLE [dbo].[RecipeVersions] (
    [id] CHAR(36),
    [recipeId] CHAR(36) not null,
    [version] int not null,
    [state] nvarchar(16) not null,
    [title] nvarchar(150) null,
    [servings] decimal(18, 6) null,
    [instructions] nvarchar(max) null,
    [mealTypesJson] nvarchar(100) not null,
    [createdAt] DATETIME2(3) not null CONSTRAINT [recipeversions_createdat_default] DEFAULT SYSUTCDATETIME(),
    [energyKcal] decimal(18, 6) null,
    [proteinG] decimal(18, 6) null,
    [carbG] decimal(18, 6) null,
    [fatG] decimal(18, 6) null,
    [previewJson] nvarchar(max) not null,
    CONSTRAINT [RecipeVersions_pkey] PRIMARY KEY ([id]),
    CONSTRAINT [recipeversions_recipeid_foreign] FOREIGN KEY ([recipeId]) REFERENCES dbo.[Recipes] ([id]),
    check (energyKcal >= 0),
    check (proteinG >= 0),
    check (carbG >= 0),
    check (fatG >= 0),
    check (servings > 0),
    check (version >= 1),
    check (state IN ('DRAFT', 'ACTIVE')),
    check (state <> 'ACTIVE' OR (title IS NOT NULL AND servings IS NOT NULL AND energyKcal IS NOT NULL AND proteinG IS NOT NULL AND carbG IS NOT NULL AND fatG IS NOT NULL))
);

CREATE UNIQUE INDEX [recipeversions_recipeid_version_unique] ON [dbo].[RecipeVersions] ([recipeId], [version]) WHERE [recipeId] IS NOT NULL AND [version] IS NOT NULL;

CREATE UNIQUE INDEX [recipeversions_recipeid_id_unique] ON [dbo].[RecipeVersions] ([recipeId], [id]);

ALTER TABLE [dbo].[Recipes] ADD CONSTRAINT [FK_Recipes_publishedVersionId] FOREIGN KEY ([id], [publishedVersionId]) REFERENCES dbo.[RecipeVersions] ([recipeId], [id]);

ALTER TABLE [dbo].[Recipes] ADD CONSTRAINT [FK_Recipes_draftVersionId] FOREIGN KEY ([id], [draftVersionId]) REFERENCES dbo.[RecipeVersions] ([recipeId], [id]);

CREATE TABLE [dbo].[RecipeIngredients] (
    [id] CHAR(36),
    [versionId] CHAR(36) not null,
    [position] int not null,
    [foodId] CHAR(36) not null,
    [displayName] nvarchar(150) not null,
    [amount] decimal(18, 6) not null,
    [unit] nvarchar(24) not null,
    [normalizedQty] decimal(18, 6) null,
    [normalizedUnit] nvarchar(24) null,
    [foodSnapshotJson] nvarchar(max) not null,
    CONSTRAINT [RecipeIngredients_pkey] PRIMARY KEY ([id]),
    CONSTRAINT [recipeingredients_versionid_foreign] FOREIGN KEY ([versionId]) REFERENCES dbo.[RecipeVersions] ([id]),
    check (position >= 0),
    check (amount > 0),
    check (normalizedQty > 0)
);

CREATE UNIQUE INDEX [recipeingredients_versionid_position_unique] ON [dbo].[RecipeIngredients] ([versionId], [position]) WHERE [versionId] IS NOT NULL AND [position] IS NOT NULL;

CREATE TABLE [dbo].[RecipeCreateRequests] (
    [ownerId] CHAR(36) not null,
    [requestId] CHAR(36) not null,
    [payloadHash] nvarchar(64) not null,
    [responseJson] nvarchar(max) null,
    CONSTRAINT [RecipeCreateRequests_pkey] PRIMARY KEY ([ownerId], [requestId])
);

CREATE TABLE [dbo].[WeeklyPlans] (
    [id] CHAR(36),
    [userId] CHAR(36) not null,
    [weekStart] date not null,
    [revision] int not null,
    [createdAt] DATETIME2(3) not null CONSTRAINT [weeklyplans_createdat_default] DEFAULT SYSUTCDATETIME(),
    [updatedAt] DATETIME2(3) not null CONSTRAINT [weeklyplans_updatedat_default] DEFAULT SYSUTCDATETIME(),
    CONSTRAINT [WeeklyPlans_pkey] PRIMARY KEY ([id]),
    check (revision >= 1 AND DATEDIFF(day, '19000101', weekStart) % 7 = 0)
);

CREATE UNIQUE INDEX [weeklyplans_userid_weekstart_unique] ON [dbo].[WeeklyPlans] ([userId], [weekStart]) WHERE [userId] IS NOT NULL AND [weekStart] IS NOT NULL;

CREATE TABLE [dbo].[PlanItems] (
    [id] CHAR(36),
    [planId] CHAR(36) not null,
    [date] date not null,
    [mealType] nvarchar(16) not null,
    [recipeVersionId] CHAR(36) not null,
    [portions] decimal(18, 6) not null,
    [fromRevision] int not null,
    [state] nvarchar(16) not null,
    CONSTRAINT [PlanItems_pkey] PRIMARY KEY ([id]),
    CONSTRAINT [planitems_planid_foreign] FOREIGN KEY ([planId]) REFERENCES dbo.[WeeklyPlans] ([id]),
    CONSTRAINT [planitems_recipeversionid_foreign] FOREIGN KEY ([recipeVersionId]) REFERENCES dbo.[RecipeVersions] ([id]),
    check (portions > 0 AND fromRevision >= 1),
    check (mealType IN ('BREAKFAST', 'LUNCH', 'DINNER', 'SNACK')),
    check (state IN ('ACTIVE', 'ARCHIVED'))
);

CREATE INDEX [planitems_planid_state_date_mealtype_index] ON [dbo].[PlanItems] ([planId], [state], [date], [mealType]);

CREATE TABLE [dbo].[PlanItemHistory] (
    [planItemId] CHAR(36) not null,
    [date] date not null,
    [mealType] nvarchar(16) not null,
    [recipeVersionId] CHAR(36) not null,
    [portions] decimal(18, 6) not null,
    [fromRevision] int not null,
    [toRevision] int not null,
    CONSTRAINT [planitemhistory_planitemid_foreign] FOREIGN KEY ([planItemId]) REFERENCES dbo.[PlanItems] ([id]),
    CONSTRAINT [planitemhistory_recipeversionid_foreign] FOREIGN KEY ([recipeVersionId]) REFERENCES dbo.[RecipeVersions] ([id]),
    CONSTRAINT [PlanItemHistory_pkey] PRIMARY KEY ([planItemId], [fromRevision]),
    check (portions > 0 AND fromRevision >= 1),
    check (mealType IN ('BREAKFAST', 'LUNCH', 'DINNER', 'SNACK')),
    check (toRevision > fromRevision)
);

CREATE TABLE [dbo].[PlanRequests] (
    [userId] CHAR(36) not null,
    [operation] nvarchar(16) not null,
    [requestId] CHAR(36) not null,
    [payloadHash] nvarchar(64) not null,
    [responseJson] nvarchar(max) null,
    CONSTRAINT [PlanRequests_pkey] PRIMARY KEY ([userId], [operation], [requestId])
);

CREATE TABLE [dbo].[ShoppingLists] (
    [id] CHAR(36),
    [planId] CHAR(36) not null,
    [sourceRevision] int null,
    [revision] int not null CONSTRAINT [shoppinglists_revision_default] DEFAULT '0',
    [state] nvarchar(16) not null CONSTRAINT [shoppinglists_state_default] DEFAULT 'STALE',
    [updatedAt] DATETIME2(3) not null CONSTRAINT [shoppinglists_updatedat_default] DEFAULT SYSUTCDATETIME(),
    CONSTRAINT [ShoppingLists_pkey] PRIMARY KEY ([id]),
    CONSTRAINT [shoppinglists_planid_foreign] FOREIGN KEY ([planId]) REFERENCES dbo.[WeeklyPlans] ([id]),
    check (revision >= 0 AND (sourceRevision IS NULL OR sourceRevision >= 1)),
    check (state IN ('STALE', 'CURRENT'))
);

CREATE UNIQUE INDEX [shoppinglists_planid_unique] ON [dbo].[ShoppingLists] ([planId]) WHERE [planId] IS NOT NULL;

CREATE TABLE [dbo].[ShoppingItems] (
    [id] CHAR(36),
    [listId] CHAR(36) not null,
    [foodId] CHAR(36) not null,
    [name] nvarchar(160) not null,
    [unit] nvarchar(24) not null,
    [computedQty] decimal(18, 6) not null,
    [overrideQty] decimal(18, 6) null,
    [previousComputedQty] decimal(18, 6) null,
    [status] nvarchar(20) not null,
    [sourceFingerprint] nvarchar(64) not null,
    [contributionsJson] nvarchar(max) not null,
    [updatedAt] DATETIME2(3) not null CONSTRAINT [shoppingitems_updatedat_default] DEFAULT SYSUTCDATETIME(),
    CONSTRAINT [ShoppingItems_pkey] PRIMARY KEY ([id]),
    CONSTRAINT [shoppingitems_listid_foreign] FOREIGN KEY ([listId]) REFERENCES dbo.[ShoppingLists] ([id]),
    check (computedQty >= 0 AND (overrideQty IS NULL OR overrideQty >= 0)),
    check (status IN ('PENDING', 'PURCHASED', 'NEEDS_REVIEW', 'ARCHIVED'))
);

CREATE UNIQUE INDEX [shoppingitems_listid_foodid_unit_unique] ON [dbo].[ShoppingItems] ([listId], [foodId], [unit]) WHERE [listId] IS NOT NULL AND [foodId] IS NOT NULL AND [unit] IS NOT NULL;

CREATE INDEX [shoppingitems_listid_status_index] ON [dbo].[ShoppingItems] ([listId], [status]);

ALTER TABLE [dbo].[ShoppingItems] ADD [archivedSnapshotJson] nvarchar(max) null;

CREATE TABLE [dbo].[nutrimate_plan_meal_drafts] (
    [id] nvarchar(36),
    [owner_id] nvarchar(36) not null,
    [request_id] nvarchar(36) not null,
    [plan_item_id] nvarchar(36) not null,
    [plan_revision] int not null,
    [snapshot] nvarchar(max) not null,
    [confirmed_portions] decimal(18, 6) null,
    [meal_id] nvarchar(36) null,
    CONSTRAINT [nutrimate_plan_meal_drafts_pkey] PRIMARY KEY ([id])
);

CREATE UNIQUE INDEX [plan_meal_draft_owner_request] ON [dbo].[nutrimate_plan_meal_drafts] ([owner_id], [request_id]) WHERE [owner_id] IS NOT NULL AND [request_id] IS NOT NULL;

CREATE TABLE [dbo].[nutrimate_plan_meal_links] (
    [meal_id] nvarchar(36),
    [plan_item_id] nvarchar(36) not null,
    [plan_revision] int not null,
    CONSTRAINT [nutrimate_plan_meal_links_pkey] PRIMARY KEY ([meal_id])
);

CREATE UNIQUE INDEX [nutrimate_plan_meal_links_plan_item_id_unique] ON [dbo].[nutrimate_plan_meal_links] ([plan_item_id]) WHERE [plan_item_id] IS NOT NULL;

CREATE TABLE dbo.[users] (
    [id] CHAR(32) PRIMARY KEY,
    [email] NVARCHAR(254) NOT NULL,
    [password] NVARCHAR(255) NOT NULL,
    [created] NVARCHAR(32) NOT NULL,
    [revision] INT NOT NULL DEFAULT 1,
    UNIQUE ([email])
);

CREATE TABLE dbo.[sessions] (
    [id] CHAR(32) PRIMARY KEY,
    [user_id] CHAR(32) NOT NULL,
    FOREIGN KEY ([user_id]) REFERENCES dbo.users([id]),
    [digest] CHAR(64) NOT NULL,
    [refresh_token_hash] CHAR(64) NULL,
    [device] NVARCHAR(100) NOT NULL,
    [created] NVARCHAR(32) NOT NULL,
    [expires] NVARCHAR(32) NOT NULL,
    [revoked] NVARCHAR(32) NULL,
    [last_seen] NVARCHAR(32) NULL,
    UNIQUE ([digest])
);

CREATE INDEX [session_owner] ON dbo.[sessions] ([user_id], [revoked], [expires]);

CREATE TABLE dbo.[profiles] (
    [user_id] CHAR(32) NOT NULL,
    FOREIGN KEY ([user_id]) REFERENCES dbo.users([id]),
    PRIMARY KEY ([user_id]),
    [name] NVARCHAR(100) NULL,
    [birth_date] DATE NULL,
    [height_cm] FLOAT NULL,
    [weight_kg] FLOAT NULL,
    [activity_level] NVARCHAR(16) NULL,
    [dietary_preferences] NVARCHAR(MAX) NOT NULL,
    [allergies] NVARCHAR(MAX) NOT NULL
);

CREATE TABLE dbo.[goalversions] (
    [id] CHAR(32) PRIMARY KEY,
    [user_id] CHAR(32) NOT NULL,
    FOREIGN KEY ([user_id]) REFERENCES dbo.users([id]),
    [effective_date] DATE NOT NULL,
    [calories_target] INT NOT NULL,
    [protein_g] DECIMAL(10,2) NULL,
    [carbs_g] DECIMAL(10,2) NULL,
    [fat_g] DECIMAL(10,2) NULL,
    UNIQUE ([user_id], [effective_date])
);

CREATE TABLE dbo.[draftgoals] (
    [id] CHAR(32) PRIMARY KEY,
    [user_id] CHAR(32) NOT NULL,
    FOREIGN KEY ([user_id]) REFERENCES dbo.users([id]),
    [source_text] NVARCHAR(500) NOT NULL,
    [sessions_per_week] INT NOT NULL,
    [free_days] NVARCHAR(MAX) NOT NULL,
    [reminder_times] NVARCHAR(MAX) NOT NULL,
    [created] NVARCHAR(32) NOT NULL,
    [expires] NVARCHAR(32) NULL,
    [used] NVARCHAR(32) NULL
);

CREATE TABLE dbo.[setupdrafts] (
    [id] CHAR(32) PRIMARY KEY,
    [user_id] CHAR(32) NOT NULL,
    FOREIGN KEY ([user_id]) REFERENCES dbo.users([id]),
    [revision] INT NOT NULL DEFAULT 1,
    [source_text] NVARCHAR(MAX) NOT NULL,
    [payload] NVARCHAR(MAX) NOT NULL,
    [status] NVARCHAR(24) NOT NULL,
    [expires] NVARCHAR(32) NOT NULL,
    [confirmation_hash] CHAR(64) NULL,
    [result] NVARCHAR(MAX) NULL
);

CREATE INDEX [setup_owner] ON dbo.[setupdrafts] ([user_id], [status], [expires]);

CREATE TABLE dbo.[reminderrules] (
    [id] CHAR(32) PRIMARY KEY,
    [user_id] CHAR(32) NOT NULL,
    FOREIGN KEY ([user_id]) REFERENCES dbo.users([id]),
    [type] NVARCHAR(50) NOT NULL,
    [cron_pattern] NVARCHAR(120) NOT NULL,
    [is_active] TINYINT NOT NULL DEFAULT 1,
    [device_tokens] NVARCHAR(MAX) NOT NULL,
    [deleted_at] NVARCHAR(32) NULL,
    [active_from] DATE NULL,
    [active_until] DATE NULL,
    [setup_managed] TINYINT NOT NULL DEFAULT 0,
    UNIQUE ([user_id], [id])
);

CREATE TABLE dbo.[reminderexceptions] (
    [id] CHAR(32) PRIMARY KEY,
    [user_id] CHAR(32) NOT NULL,
    FOREIGN KEY ([user_id]) REFERENCES dbo.users([id]),
    [reminder_rule_id] CHAR(32) NULL,
    [occurrence_date] DATE NOT NULL,
    [original_time] NVARCHAR(5) NOT NULL DEFAULT '',
    [action] NVARCHAR(8) NOT NULL,
    [new_date] DATE NULL,
    [new_time] NVARCHAR(5) NULL,
    [created] NVARCHAR(32) NOT NULL,
    [rule_scope] AS (COALESCE(reminder_rule_id, '')) PERSISTED,
    FOREIGN KEY ([user_id], [reminder_rule_id]) REFERENCES dbo.reminderrules([user_id], [id]),
    UNIQUE ([user_id], [rule_scope], [occurrence_date], [original_time])
);

CREATE TABLE dbo.[notifications] (
    [id] CHAR(32) PRIMARY KEY,
    [user_id] CHAR(32) NOT NULL,
    FOREIGN KEY ([user_id]) REFERENCES dbo.users([id]),
    [reminder_rule_id] CHAR(32) NOT NULL,
    [scheduled_at] NVARCHAR(32) NOT NULL,
    [sent_at] NVARCHAR(32) NULL,
    [read_at] NVARCHAR(32) NULL,
    [claim_until] NVARCHAR(32) NULL,
    FOREIGN KEY ([user_id], [reminder_rule_id]) REFERENCES dbo.reminderrules([user_id], [id]),
    UNIQUE ([user_id], [reminder_rule_id], [scheduled_at])
);

CREATE INDEX [inbox] ON dbo.[notifications] ([user_id], [scheduled_at], [id]);

CREATE TABLE dbo.[pushdevices] (
    [session_id] CHAR(32) PRIMARY KEY,
    [token_hash] CHAR(64) NOT NULL,
    [token] NVARCHAR(512) NOT NULL,
    FOREIGN KEY ([session_id]) REFERENCES dbo.sessions([id]),
    UNIQUE ([token_hash])
);

CREATE TABLE dbo.[pushdeliveries] (
    [id] CHAR(32) PRIMARY KEY,
    [notification_id] CHAR(32) NOT NULL,
    [token_hash] CHAR(64) NOT NULL,
    [token] NVARCHAR(512) NOT NULL,
    [status] NVARCHAR(16) NOT NULL DEFAULT 'pending',
    [attempts] INT NOT NULL DEFAULT 0,
    [last_error] NVARCHAR(100) NULL,
    FOREIGN KEY ([notification_id]) REFERENCES dbo.notifications([id]) ON DELETE CASCADE,
    UNIQUE ([notification_id], [token_hash])
);

CREATE TABLE dbo.[passwordresetrequests] (
    [id] CHAR(32) PRIMARY KEY,
    [user_id] CHAR(32) NOT NULL,
    FOREIGN KEY ([user_id]) REFERENCES dbo.users([id]),
    [token_hash] CHAR(64) NOT NULL,
    [expires] NVARCHAR(32) NOT NULL,
    [used] NVARCHAR(32) NULL,
    UNIQUE ([token_hash])
);

CREATE TABLE dbo.[googleidentities] (
    [subject] NVARCHAR(255) PRIMARY KEY,
    [user_id] CHAR(32) NOT NULL,
    FOREIGN KEY ([user_id]) REFERENCES dbo.users([id]),
    [email] NVARCHAR(254) NOT NULL,
    UNIQUE ([user_id])
);

CREATE TABLE dbo.[googleattempts] (
    [state_hash] CHAR(64) PRIMARY KEY,
    [browser_hash] CHAR(64) NULL,
    [nonce] NVARCHAR(128) NOT NULL,
    [verifier] NVARCHAR(128) NOT NULL,
    [client] NVARCHAR(8) NOT NULL,
    [device] NVARCHAR(100) NOT NULL,
    [handoff_challenge] NVARCHAR(64) NULL,
    [link_session_id] CHAR(32) NULL,
    [expires] NVARCHAR(32) NOT NULL,
    [used] NVARCHAR(32) NULL,
    FOREIGN KEY ([link_session_id]) REFERENCES dbo.sessions([id])
);

CREATE TABLE dbo.[googlehandoffs] (
    [code_hash] CHAR(64) PRIMARY KEY,
    [user_id] CHAR(32) NOT NULL,
    FOREIGN KEY ([user_id]) REFERENCES dbo.users([id]),
    [challenge] NVARCHAR(64) NOT NULL,
    [device] NVARCHAR(100) NOT NULL,
    [expires] NVARCHAR(32) NOT NULL,
    [used] NVARCHAR(32) NULL
);

CREATE TABLE dbo.[exercise_types] (
    [id] NVARCHAR(64) PRIMARY KEY,
    [code] NVARCHAR(64) NOT NULL,
    [name] NVARCHAR(120) NOT NULL,
    [measurement_mode] NVARCHAR(24) NOT NULL,
    [instructions] NVARCHAR(MAX) NOT NULL,
    [is_active] TINYINT NOT NULL DEFAULT 1,
    [display_order] INT NOT NULL,
    UNIQUE ([code])
);

CREATE TABLE dbo.[workouts] (
    [id] CHAR(36) PRIMARY KEY,
    [user_id] NVARCHAR(64) NOT NULL,
    [name] NVARCHAR(120) NOT NULL,
    [started_at] CHAR(24) NOT NULL,
    [ended_at] CHAR(24) NULL,
    [duration_seconds] INT NOT NULL CHECK (duration_seconds > 0),
    [notes] NVARCHAR(MAX) NULL,
    [request_key] NVARCHAR(128) NOT NULL,
    [payload_hash] CHAR(64) NOT NULL,
    [created_at] CHAR(24) NOT NULL,
    [revision] INT NOT NULL DEFAULT 1,
    [updated_at] CHAR(24) NULL,
    [deleted_at] CHAR(24) NULL,
    UNIQUE ([user_id], [request_key])
);

CREATE INDEX [workouts_history] ON dbo.[workouts] ([user_id], [started_at] DESC, [id] DESC);

CREATE TABLE dbo.[workout_exercises] (
    [id] CHAR(36) PRIMARY KEY,
    [workout_id] CHAR(36) NOT NULL,
    [exercise_type_id] NVARCHAR(64) NOT NULL,
    [position] INT NOT NULL,
    [code_snapshot] NVARCHAR(64) NOT NULL,
    [name_snapshot] NVARCHAR(120) NOT NULL,
    [mode_snapshot] NVARCHAR(24) NOT NULL,
    [continuous_seconds] INT NULL CHECK (continuous_seconds > 0),
    [notes] NVARCHAR(MAX) NULL,
    FOREIGN KEY ([workout_id]) REFERENCES dbo.workouts([id]) ON DELETE CASCADE,
    FOREIGN KEY ([exercise_type_id]) REFERENCES dbo.exercise_types([id]),
    UNIQUE ([workout_id], [position])
);

CREATE TABLE dbo.[workout_sets] (
    [id] CHAR(36) PRIMARY KEY,
    [workout_exercise_id] CHAR(36) NOT NULL,
    [position] INT NOT NULL,
    [reps] INT NULL CHECK (reps >= 0),
    [duration_seconds] INT NULL CHECK (duration_seconds > 0),
    [ended_early] TINYINT NOT NULL,
    [notes] NVARCHAR(MAX) NULL,
    FOREIGN KEY ([workout_exercise_id]) REFERENCES dbo.workout_exercises([id]) ON DELETE CASCADE,
    UNIQUE ([workout_exercise_id], [position])
);

CREATE TABLE dbo.[mutation_receipts] (
    [user_id] NVARCHAR(64) NOT NULL,
    [request_key] NVARCHAR(128) NOT NULL,
    [operation] NVARCHAR(32) NOT NULL,
    [target_id] CHAR(36) NOT NULL,
    [payload_hash] CHAR(64) NOT NULL,
    [response_json] NVARCHAR(MAX) NULL,
    PRIMARY KEY ([user_id], [request_key])
);

CREATE INDEX [receipt_target] ON dbo.[mutation_receipts] ([user_id], [target_id], [operation]);

CREATE TABLE dbo.[workout_drafts] (
    [id] CHAR(36) PRIMARY KEY,
    [user_id] NVARCHAR(64) NOT NULL,
    [form_json] NVARCHAR(MAX) NOT NULL,
    [revision] INT NOT NULL,
    [updated_at] CHAR(24) NOT NULL,
    [deleted_at] CHAR(24) NULL,
    [completed_workout_id] CHAR(36) NULL
);

CREATE INDEX [drafts_owner] ON dbo.[workout_drafts] ([user_id], [updated_at] DESC);

CREATE TABLE dbo.[workout_set_analyses] (
    [capture_id] CHAR(36) PRIMARY KEY,
    [user_id] NVARCHAR(64) NOT NULL,
    [workout_set_id] CHAR(36) NOT NULL,
    [data_json] NVARCHAR(MAX) NOT NULL CHECK (ISJSON(data_json) = 1),
    FOREIGN KEY ([workout_set_id]) REFERENCES dbo.workout_sets([id]) ON DELETE CASCADE,
    UNIQUE ([workout_set_id])
);

CREATE TABLE dbo.[motion_leases] (
    [user_id] NVARCHAR(64) PRIMARY KEY,
    [capture_id] CHAR(36) NOT NULL,
    [controller_id] CHAR(36) NOT NULL,
    [lease_token] CHAR(36) NOT NULL,
    [draft_id] CHAR(36) NULL,
    [expires_at] BIGINT NOT NULL
);

CREATE TABLE dbo.[activity_timers] (
    [capture_id] CHAR(36) PRIMARY KEY,
    [user_id] NVARCHAR(64) NOT NULL,
    [workout_exercise_id] CHAR(36) NOT NULL,
    [data_json] NVARCHAR(MAX) NOT NULL CHECK (ISJSON(data_json) = 1),
    FOREIGN KEY ([workout_exercise_id]) REFERENCES dbo.workout_exercises([id]) ON DELETE CASCADE,
    UNIQUE ([workout_exercise_id])
);

CREATE TABLE dbo.[hc_connections] (
    [user_id] NVARCHAR(64) NOT NULL,
    [scope_id] CHAR(36) NOT NULL,
    [permission_status] NVARCHAR(32) NOT NULL,
    [checked_at] CHAR(24) NOT NULL,
    [accepting] TINYINT NOT NULL DEFAULT 1,
    PRIMARY KEY ([user_id], [scope_id])
);

CREATE TABLE dbo.[hc_imports] (
    [id] CHAR(36) PRIMARY KEY,
    [user_id] NVARCHAR(64) NOT NULL,
    [scope_id] CHAR(36) NOT NULL,
    [record_id] NVARCHAR(128) NOT NULL,
    [origin] NVARCHAR(200) NOT NULL,
    [source_modified_at] CHAR(24) NOT NULL,
    [name] NVARCHAR(120) NOT NULL,
    [exercise_code] NVARCHAR(64) NOT NULL,
    [started_at] CHAR(24) NOT NULL,
    [ended_at] CHAR(24) NOT NULL,
    [duration_seconds] INT NOT NULL,
    [status] NVARCHAR(32) NOT NULL,
    [revision] INT NOT NULL,
    [source_hash] NVARCHAR(64) NOT NULL,
    [created_at] CHAR(24) NOT NULL,
    [updated_at] CHAR(24) NOT NULL,
    [deleted_at] CHAR(24) NULL,
    [decision] NVARCHAR(32) NULL,
    UNIQUE ([user_id], [scope_id], [origin], [record_id])
);

CREATE INDEX [hc_history] ON dbo.[hc_imports] ([user_id], [started_at] DESC);

CREATE TABLE dbo.[workout_write_locks] (
    [user_id] NVARCHAR(64) PRIMARY KEY
);

ALTER TABLE dbo.[workouts] ADD [coach_energy_json] NVARCHAR(MAX) NULL;

CREATE TABLE dbo.[training_goals] (
    [user_id] NVARCHAR(64) NOT NULL,
    [effective_on] CHAR(10) NOT NULL,
    [data_json] NVARCHAR(MAX) NOT NULL,
    PRIMARY KEY ([user_id], [effective_on])
);

CREATE TABLE dbo.[training_sessions] (
    [id] CHAR(36) PRIMARY KEY,
    [user_id] NVARCHAR(64) NOT NULL,
    [planned_on] CHAR(10) NOT NULL,
    [scheduled_on] CHAR(10) NOT NULL,
    [status] NVARCHAR(24) NOT NULL,
    [revision] INT NOT NULL,
    [goal_json] NVARCHAR(MAX) NOT NULL,
    [plan_json] NVARCHAR(MAX) NOT NULL,
    [results_json] NVARCHAR(MAX) NOT NULL,
    [started_at] CHAR(24) NULL,
    [rest_until] BIGINT NULL,
    [finished_at] CHAR(24) NULL,
    [workout_id] CHAR(36) NULL,
    [summary_json] NVARCHAR(MAX) NULL,
    [active_user] AS (CASE WHEN status = 'ACTIVE' THEN user_id END) PERSISTED,
    FOREIGN KEY ([workout_id]) REFERENCES dbo.workouts([id]),
    UNIQUE ([user_id], [planned_on]),
    UNIQUE ([user_id], [scheduled_on])
);

CREATE INDEX [training_sessions_schedule] ON dbo.[training_sessions] ([user_id], [scheduled_on]);

CREATE UNIQUE INDEX [training_sessions_unique_1] ON dbo.[training_sessions] ([workout_id]) WHERE [workout_id] IS NOT NULL;

CREATE UNIQUE INDEX [training_sessions_unique_4] ON dbo.[training_sessions] ([user_id]) WHERE [status] = 'ACTIVE';

ALTER TABLE [dbo].[users] ADD [role] nvarchar(16) not null CONSTRAINT [users_role_default] DEFAULT 'member', [is_active] bit not null CONSTRAINT [users_is_active_default] DEFAULT '1';

CREATE TABLE [dbo].[admin_audit] (
    [id] bigint identity(1,1) not null primary key,
    [actor_id] nvarchar(32) not null,
    [action] nvarchar(64) not null,
    [target_id] nvarchar(120) not null,
    [details] nvarchar(max) not null,
    [created] nvarchar(32) not null
);

CREATE INDEX [admin_audit_created_id_index] ON [dbo].[admin_audit] ([created], [id]);

CREATE TABLE [dbo].[admin_lock] (
    [id] int,
    CONSTRAINT [admin_lock_pkey] PRIMARY KEY ([id])
);

INSERT INTO dbo.[admin_lock] ([id]) VALUES (1);

CREATE TABLE dbo.[workout_catalog_exercises] (
    [code] NVARCHAR(64) PRIMARY KEY,
    [name] NVARCHAR(120) NOT NULL,
    [category] NVARCHAR(16) NOT NULL CHECK (category IN ('WARMUP','MAIN','COOLDOWN')),
    [muscles] NVARCHAR(200) NOT NULL,
    [active] BIT NOT NULL,
    [revision] INT NOT NULL
);

CREATE TABLE dbo.[workout_catalog_variants] (
    [exercise_code] NVARCHAR(64) NOT NULL,
    [code] NVARCHAR(64) NOT NULL,
    [name] NVARCHAR(120) NOT NULL,
    [difficulty] INT NOT NULL,
    [active] BIT NOT NULL,
    [measurement] NVARCHAR(8) NOT NULL CHECK (measurement IN ('REPS','SECONDS')),
    [details] NVARCHAR(MAX) NOT NULL,
    PRIMARY KEY ([exercise_code], [code]),
    FOREIGN KEY ([exercise_code]) REFERENCES dbo.workout_catalog_exercises([code])
);

CREATE TABLE dbo.[workout_programs] (
    [id] CHAR(36) PRIMARY KEY,
    [level] NVARCHAR(16) NOT NULL,
    [goal] NVARCHAR(16) NOT NULL,
    [current_version] INT NULL,
    UNIQUE ([level], [goal])
);

CREATE TABLE dbo.[workout_program_versions] (
    [program_id] CHAR(36) NOT NULL,
    [version] INT NOT NULL,
    [revision] INT NOT NULL,
    [title] NVARCHAR(120) NOT NULL,
    [editor_id] NVARCHAR(64) NOT NULL,
    [draft] NVARCHAR(MAX) NULL,
    [published_at] DATETIME2(3) NULL,
    PRIMARY KEY ([program_id], [version]),
    FOREIGN KEY ([program_id]) REFERENCES dbo.workout_programs([id])
);

CREATE TABLE dbo.[workout_program_weeks] (
    [program_id] CHAR(36) NOT NULL,
    [version] INT NOT NULL,
    [week_no] TINYINT NOT NULL CHECK (week_no BETWEEN 1 AND 4),
    PRIMARY KEY ([program_id], [version], [week_no]),
    FOREIGN KEY ([program_id], [version]) REFERENCES dbo.workout_program_versions([program_id], [version])
);

CREATE TABLE dbo.[workout_program_sessions] (
    [id] CHAR(36) PRIMARY KEY,
    [program_id] CHAR(36) NOT NULL,
    [version] INT NOT NULL,
    [week_no] TINYINT NOT NULL,
    [track] NVARCHAR(12) NOT NULL,
    [position] TINYINT NOT NULL,
    [title] NVARCHAR(120) NOT NULL,
    [minutes] TINYINT NOT NULL,
    FOREIGN KEY ([program_id], [version], [week_no]) REFERENCES dbo.workout_program_weeks([program_id], [version], [week_no]),
    UNIQUE ([program_id], [version], [week_no], [track], [position])
);

CREATE TABLE dbo.[workout_program_items] (
    [session_id] CHAR(36) NOT NULL,
    [format] CHAR(5) NOT NULL CHECK (format IN ('FULL','SHORT')),
    [position] TINYINT NOT NULL,
    [exercise_code] NVARCHAR(64) NOT NULL,
    [variant_code] NVARCHAR(64) NOT NULL,
    [sets] INT NOT NULL CHECK (sets > 0),
    [target] INT NOT NULL CHECK (target > 0),
    [rest_seconds] INT NOT NULL,
    [snapshot] NVARCHAR(MAX) NULL,
    PRIMARY KEY ([session_id], [format], [position]),
    FOREIGN KEY ([session_id]) REFERENCES dbo.workout_program_sessions([id]) ON DELETE CASCADE,
    FOREIGN KEY ([exercise_code], [variant_code]) REFERENCES dbo.workout_catalog_variants([exercise_code], [code])
);

ALTER TABLE [dbo].[users] ADD [email_verification_required] bit not null CONSTRAINT [users_email_verification_required_default] DEFAULT '0', [email_verified_at] nvarchar(32) null;

CREATE TABLE [dbo].[emailverifications] (
    [user_id] CHAR(32),
    [challenge_id] nvarchar(32) not null,
    [code_hash] nvarchar(64) null,
    [pending_password] nvarchar(255) null,
    [expires] nvarchar(32) not null,
    [attempts] int not null CONSTRAINT [emailverifications_attempts_default] DEFAULT '0',
    [last_sent] nvarchar(32) not null,
    [window_start] nvarchar(32) not null,
    [send_count] int not null CONSTRAINT [emailverifications_send_count_default] DEFAULT '1',
    [delivery_state] nvarchar(16) not null,
    [used_at] nvarchar(32) null,
    CONSTRAINT [emailverifications_pkey] PRIMARY KEY ([user_id]),
    CONSTRAINT [emailverifications_user_id_foreign] FOREIGN KEY ([user_id]) REFERENCES dbo.[users] ([id])
);

CREATE UNIQUE INDEX [emailverifications_challenge_id_unique] ON [dbo].[emailverifications] ([challenge_id]) WHERE [challenge_id] IS NOT NULL;

CREATE TABLE dbo.[workout_profiles] (
    [user_id] NVARCHAR(64) PRIMARY KEY,
    [settings] NVARCHAR(MAX) NOT NULL,
    [health_notice_ack_at] DATETIME2(3) NOT NULL,
    [version] INT NOT NULL
);

CREATE TABLE dbo.[workout_plans] (
    [id] CHAR(36) PRIMARY KEY,
    [user_id] NVARCHAR(64) NOT NULL,
    [program_id] CHAR(36) NOT NULL,
    [program_version] INT NOT NULL,
    [level] NVARCHAR(16) NOT NULL,
    [goal] NVARCHAR(16) NOT NULL,
    [track] NVARCHAR(12) NOT NULL,
    [status] NVARCHAR(12) NOT NULL,
    [total_sessions] INT NOT NULL,
    [next_seq_no] INT NOT NULL,
    [recommendation_reason] NVARCHAR(500) NOT NULL,
    [version] INT NOT NULL,
    [started_on] DATE NOT NULL,
    [started_at] DATETIME2(3) NOT NULL,
    [ended_at] DATETIME2(3) NULL,
    [request_id] CHAR(36) NOT NULL,
    [request_hash] CHAR(64) NOT NULL,
    [active_user_id] AS (CASE WHEN status='ACTIVE' THEN user_id END) PERSISTED,
    FOREIGN KEY ([user_id]) REFERENCES dbo.workout_profiles([user_id]),
    FOREIGN KEY ([program_id], [program_version]) REFERENCES dbo.workout_program_versions([program_id], [version]),
    UNIQUE ([user_id], [request_id])
);

CREATE INDEX [workout_plans_ix_1] ON dbo.[workout_plans] ([user_id], [started_at]);

CREATE UNIQUE INDEX [workout_plans_unique_1] ON dbo.[workout_plans] ([user_id]) WHERE [status] = 'ACTIVE';

CREATE TABLE dbo.[workout_plan_sessions] (
    [id] CHAR(36) PRIMARY KEY,
    [plan_id] CHAR(36) NOT NULL,
    [source_session_id] CHAR(36) NOT NULL,
    [seq_no] INT NOT NULL,
    [week_no] TINYINT NOT NULL,
    [kind] NVARCHAR(8) NOT NULL,
    [test_kind] NVARCHAR(8) NULL,
    [title] NVARCHAR(120) NOT NULL,
    [minutes] INT NOT NULL,
    [status] NVARCHAR(8) NOT NULL,
    [origin] NVARCHAR(MAX) NOT NULL,
    [workout_id] CHAR(36) NULL,
    [done_on] DATE NULL,
    FOREIGN KEY ([plan_id]) REFERENCES dbo.workout_plans([id]),
    FOREIGN KEY ([source_session_id]) REFERENCES dbo.workout_program_sessions([id]),
    UNIQUE ([plan_id], [seq_no])
);

CREATE INDEX [workout_plan_sessions_ix_1] ON dbo.[workout_plan_sessions] ([plan_id], [done_on]);

CREATE UNIQUE INDEX [workout_plan_sessions_unique_1] ON dbo.[workout_plan_sessions] ([workout_id]) WHERE [workout_id] IS NOT NULL;

CREATE TABLE dbo.[workout_plan_items] (
    [plan_session_id] CHAR(36) NOT NULL,
    [format] NVARCHAR(5) NOT NULL,
    [position] TINYINT NOT NULL,
    [item_key] CHAR(36) NOT NULL,
    [exercise_code] NVARCHAR(64) NOT NULL,
    [variant_code] NVARCHAR(64) NOT NULL,
    [sets] INT NOT NULL,
    [target] INT NOT NULL,
    [rest_seconds] INT NOT NULL,
    [snapshot] NVARCHAR(MAX) NOT NULL,
    [modified] BIT NOT NULL,
    PRIMARY KEY ([plan_session_id], [format], [position]),
    FOREIGN KEY ([plan_session_id]) REFERENCES dbo.workout_plan_sessions([id]),
    FOREIGN KEY ([exercise_code], [variant_code]) REFERENCES dbo.workout_catalog_variants([exercise_code], [code])
);

CREATE TABLE dbo.[workout_custom_sets] (
    [id] CHAR(36) PRIMARY KEY,
    [user_id] NVARCHAR(64) NOT NULL,
    [name] NVARCHAR(120) NOT NULL,
    [version] INT NOT NULL,
    [copied_from_plan_session_id] CHAR(36) NULL,
    [created_at] DATETIME2(3) NOT NULL,
    [updated_at] DATETIME2(3) NOT NULL,
    [deleted_at] DATETIME2(3) NULL,
    FOREIGN KEY ([copied_from_plan_session_id]) REFERENCES dbo.workout_plan_sessions([id])
);

CREATE INDEX [workout_custom_sets_ix_1] ON dbo.[workout_custom_sets] ([user_id], [deleted_at]);

CREATE TABLE dbo.[workout_custom_set_items] (
    [custom_set_id] CHAR(36) NOT NULL,
    [position] TINYINT NOT NULL,
    [exercise_code] NVARCHAR(64) NOT NULL,
    [variant_code] NVARCHAR(64) NOT NULL,
    [sets] INT NOT NULL,
    [target] INT NOT NULL,
    [rest_seconds] INT NOT NULL,
    [snapshot] NVARCHAR(MAX) NOT NULL,
    PRIMARY KEY ([custom_set_id], [position]),
    FOREIGN KEY ([custom_set_id]) REFERENCES dbo.workout_custom_sets([id]),
    FOREIGN KEY ([exercise_code], [variant_code]) REFERENCES dbo.workout_catalog_variants([exercise_code], [code])
);

CREATE TABLE dbo.[workout_custom_set_days] (
    [custom_set_id] CHAR(36) NOT NULL,
    [scheduled_date] DATE NOT NULL,
    PRIMARY KEY ([custom_set_id], [scheduled_date]),
    FOREIGN KEY ([custom_set_id]) REFERENCES dbo.workout_custom_sets([id])
);

CREATE INDEX [workout_custom_set_days_ix_1] ON dbo.[workout_custom_set_days] ([scheduled_date]);

CREATE TABLE dbo.[workout_runs] (
    [id] CHAR(36) PRIMARY KEY,
    [user_id] NVARCHAR(64) NOT NULL,
    [source] NVARCHAR(16) NOT NULL,
    [plan_session_id] CHAR(36) NULL,
    [started_on] DATE NOT NULL,
    [started_ms] BIGINT NOT NULL,
    [updated_ms] BIGINT NOT NULL,
    [status] NVARCHAR(16) NOT NULL,
    [device] CHAR(36) NOT NULL,
    [epoch] INT NOT NULL,
    [revision] INT NOT NULL,
    [active_seconds] INT NOT NULL,
    [weight_kg] DECIMAL(6,2) NULL,
    [snapshot] NVARCHAR(MAX) NOT NULL,
    [state] NVARCHAR(MAX) NOT NULL,
    [start_hash] CHAR(64) NOT NULL,
    [deleted_at] DATETIME2(3) NULL,
    [active_user_id] AS (CASE WHEN status='IN_PROGRESS' THEN user_id END) PERSISTED,
    FOREIGN KEY([plan_session_id]) REFERENCES dbo.workout_plan_sessions([id])
);

CREATE INDEX [workout_runs_ix_1] ON dbo.[workout_runs] ([user_id], [started_on]);

CREATE INDEX [workout_runs_ix_2] ON dbo.[workout_runs] ([status], [started_on]);

CREATE UNIQUE INDEX [workout_runs_unique_1] ON dbo.[workout_runs] ([user_id]) WHERE [status] = 'IN_PROGRESS';

CREATE TABLE dbo.[workout_run_commands] (
    [run_id] CHAR(36) NOT NULL,
    [command_id] CHAR(36) NOT NULL,
    [hash] CHAR(64) NOT NULL,
    PRIMARY KEY([run_id], [command_id]),
    FOREIGN KEY([run_id]) REFERENCES dbo.workout_runs([id]) ON DELETE CASCADE
);

CREATE TABLE dbo.[workout_adjustments] (
    [id] CHAR(36) PRIMARY KEY,
    [run_id] CHAR(36) NOT NULL,
    [plan_id] CHAR(36) NOT NULL,
    [sequence_no] INT NOT NULL,
    [direction] NVARCHAR(8) NOT NULL,
    [changes] NVARCHAR(MAX) NOT NULL,
    [undone_at] DATETIME2(3) NULL,
    FOREIGN KEY([run_id]) REFERENCES dbo.workout_runs([id]),
    FOREIGN KEY([plan_id]) REFERENCES dbo.workout_plans([id]),
    UNIQUE ([run_id])
);

CREATE TABLE dbo.[workout_week_targets] (
    [user_id] NVARCHAR(64) NOT NULL,
    [week_start] DATE NOT NULL,
    [target] TINYINT NOT NULL,
    PRIMARY KEY([user_id], [week_start])
);

CREATE TABLE dbo.[workout_plan_reminders] (
    [user_id] NVARCHAR(64) PRIMARY KEY,
    [rule_id] CHAR(32) NOT NULL
);

CREATE TABLE dbo.[workout_offline_preparations] (
    [id] CHAR(36) PRIMARY KEY,
    [user_id] NVARCHAR(64) NOT NULL,
    [device] CHAR(36) NOT NULL,
    [source] NVARCHAR(16) NOT NULL,
    [snapshot] NVARCHAR(MAX) NOT NULL,
    [weight_kg] DECIMAL(6,2) NULL,
    [created_ms] BIGINT NOT NULL,
    [used_run] CHAR(36) NULL,
    [request_hash] CHAR(64) NULL
);

CREATE INDEX [workout_offline_preparations_ix_1] ON dbo.[workout_offline_preparations] ([user_id], [device], [created_ms]);

CREATE UNIQUE INDEX [workout_offline_preparations_unique_1] ON dbo.[workout_offline_preparations] ([used_run]) WHERE [used_run] IS NOT NULL;
