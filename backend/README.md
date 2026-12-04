# Backend services

All four services run on Node.js, Express and MySQL. They use the same `DB_*` configuration. The integrated web and Android app keep their existing API origins and routes.

- `account/src/` handles authentication, profile, goals, reminders and notifications.
- `nutrition/` handles the food catalog, image analysis, meals and water.
- `planning/` handles recipes, weekly plans and shopping using TypeScript and Knex.
- `db/` holds the shared Knex migrations and database helpers. `integration/` contains session verification shared by B, C and D.
- `workout/src/` handles the activity diary, motion analysis and Health Connect with MySQL.

Run `pnpm db:migrate` from the repository root to apply migrations 001–007. The nutrition schema uses the three ordered scripts in `nutrition/database/`. Set account-only OAuth, email, reminder and AI variables in `account/.env` if they differ from the shared configuration.

Use [PRODUCT_RELEASE.md](../docs/PRODUCT_RELEASE.md) for the full startup, test and legacy import commands.
