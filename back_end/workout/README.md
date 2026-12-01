# Workout service

Express API for activity history, workout drafts, camera motion coaching, reports and Health Connect imports.

- Development API: port `3002`, SQLite data under `back_end/workout/data/`.
- Start from repository root with `pnpm dev:workout:api`.
- Web UI runs at `http://127.0.0.1:5174` with `pnpm dev:workout:web`.
- Local development identities are fixtures only. Production startup needs the team's auth adapter and cursor secret.
- Android camera features use MediaPipe models under `Android/app/src/main/assets/`; Health Connect is available only in the `full` build variant.

See `docs/INTEGRATION_GUIDE.md` and the `back_end/workout/test/` source tree for integration details and feature coverage.
