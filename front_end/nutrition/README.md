# Nutrition web

React/Vite UI for the food catalog, manual meal entry, image analysis review/edit, and meal/water diary.

Run from repository root with `pnpm dev:nutrition:web`; it listens on port 5175 and proxies `/api` to port 5000. Start the Express service with `pnpm dev:nutrition:api`. Configure `GEMINI_API_KEY` in the ignored `back_end/.env` for image analysis.
