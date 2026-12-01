# Backend services

- `src/` and `db/`: TypeScript, Express and MySQL for recipes, weekly plans and shopping.
- `nutrition/`: Express/MySQL for food catalog, image analysis, meals and water.
- `workout/`: Express/SQLite for activity diary, motion analysis and Health Connect.
- `account/`: FastAPI for authentication, profile, goals, reminders and assistant.

Each service uses its own local environment file and data. Never commit real API keys, passwords, tokens or user data. See `../docs/INTEGRATION_GUIDE.md` for startup commands and ports.
