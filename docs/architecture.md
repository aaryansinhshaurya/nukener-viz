# Architecture

`web/` is a React and TypeScript client built with Vite. nginx serves the build on port `5173` in Compose, and Vercel serves it in production. Vite embeds the public API origin from `VITE_API_BASE_URL` at build time. The browser talks directly to the API for authentication, project data, uploads, and WebSocket updates for locks and reviews.

`backend/` contains the FastAPI routes, domain services, SQLAlchemy models, and Alembic migrations. PostgreSQL stores users, project membership, documents, predictions, reviews, and version snapshots. The API container waits for a healthy local PostgreSQL instance and runs migrations before starting Uvicorn. A named volume retains the database across container restarts.

The upload endpoint and demo seed both parse, align, and validate the dataset before inserting documents, chunks, and predictions in a transaction. The seed reads `data/sample.json` from a read-only bind mount. Mailpit captures local invitation and password reset emails, which link back to the browser app on port `5173`.

See the [README](../README.md#deployment) for the Vercel, Render, and Neon deployment configuration.
