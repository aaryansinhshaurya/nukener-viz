# NFKD-viz

**NFKD NER Review**

A collaborative application for checking named entity predictions. Reviewers mark predictions as true positives (**TP**) or false positives (**FP**). The metrics page reports precision (`TP / (TP + FP)`) and review coverage, both overall and by entity class.

## Quickstart

Install Docker with the Compose plugin, then run from the repository root. In PowerShell, `Copy-Item .env.example .env` also works.

```sh
cp .env.example .env
docker compose up --build
```

Open the [review app](http://localhost:5173) and create an account. To try the upload flow, create a project and choose **Upload Dataset**. To check email, request a password reset for that account and open the [Mailpit inbox](http://localhost:8025). FastAPI serves [interactive API docs](http://localhost:8000/docs).

### Seed a demo project

Put the owner-supplied JSON dataset at `data/sample.json`, then run this command while Compose is up.

```sh
docker compose exec api python -m scripts.seed
```

Sign in locally as `ner-demo@example.com` with `nukener-demo-password` and open **NER Review Demo**. Rerunning the seed preserves the existing project and its reviews. The sample is gitignored and seeding is disabled in production.

## Architecture

```mermaid
flowchart LR
    Browser[Browser] -->|React app| Web[nginx locally / Vercel in production]
    Browser <-->|HTTP API and WebSocket| API[FastAPI / Render in production]
    API -->|SQLAlchemy and Alembic| DB[PostgreSQL locally / Neon in production]
    API -->|Invitation and password reset email| Mail[Mailpit locally / Resend or SMTP in production]
```

See [architecture and local service boundaries](docs/architecture.md) for details.

## Screenshots

![Project dashboard showing a demo project and dataset actions](docs/screenshots/dashboard.png)

![Annotation workspace with highlighted entities and the entity review panel open](docs/screenshots/annotation.png)

## Input

Upload CSV rows with `source, document_id, cleaned_title, chunk_id, chunk_text, entities, triplets`, JSON lists of chunk objects, or JSONL with one chunk object per line. Each row is one chunk; input row order is preserved within each document. `entities` is a JSON array containing `entity_text`, `entity_class`, and optionally `entity_confidence_score`, `start_char`, and `end_char`. Offsets are zero-based and `end_char` is exclusive. Every item in `entities` is loaded with its original text and class. Exact matches in `chunk_text` are highlighted, including nested entities such as `HTS coils` inside `3-4.5 Tesla HTS coils`; equivalent mathematical notation is also accepted. Unmatched items are listed below their chunk. The upload response reports how many entries have no text highlight. Confidence is displayed with the entity and does not affect reviews or metrics. `triplets` is accepted but ignored.

Upload the original CSV, JSON, or JSONL file directly; no preprocessing script is required. Newline-delimited JSON is also accepted when saved with a `.json` extension. Repeated mentions are assigned to distinct occurrences where possible; inspect ambiguous cases if the model intended a later occurrence.

## Local backend

```powershell
cd backend
python -m venv .venv
.venv\Scripts\python.exe -m pip install -r requirements.txt
Copy-Item .env.example .env
# Set DATABASE_URL and JWT_SECRET_KEY in .env.
.venv\Scripts\alembic.exe upgrade head
.venv\Scripts\python.exe -m uvicorn app.main:app --reload --no-proxy-headers --no-access-log
```

### React development server

Run these commands from the repository root with Node.js 24 and the API running.

```sh
cd web
npm ci
npm run dev
```

Vite serves the app at `http://localhost:5173` and uses the API at `http://localhost:8000` by default. For a different API, set `VITE_API_BASE_URL` in `web/.env.local` or in the shell before starting Vite. Set the corresponding frontend origin in the API's `FRONTEND_URL` and `FRONTEND_ORIGINS`. To use the Vite server with the Compose backend, start only the backend services with `docker compose up --build db mailpit api` so port 5173 is available to Vite. [Vite environment variables](https://vite.dev/guide/env-and-mode)

## Environment variables

The root `.env` supplies `JWT_SECRET_KEY` to Compose. Compose uses its own local database and email settings. Use [backend/.env.example](backend/.env.example) as a reference for native or hosted API environments. The browser API origin is set at build time with `VITE_API_BASE_URL`. Compose passes `http://localhost:8000`, and the Vercel build uses your Render API origin.

| Variable | Local Compose | Hosted API |
| --- | --- | --- |
| `ENVIRONMENT` | `development` | `production` |
| `DATABASE_URL` | `postgresql://postgres:postgres@db:5432/ner_platform` | Neon connection string with TLS |
| `JWT_SECRET_KEY` | Set in the root `.env` | Set a separate long random secret |
| `FRONTEND_URL` | `http://localhost:5173` | Frontend origin used in email and share links |
| `FRONTEND_ORIGINS` | `http://localhost:5173` | Comma-separated CORS origins |
| `MAX_UPLOAD_BYTES` | Defaults to `20971520` (20 MiB) | Set to override the default |
| `RESEND_API_KEY`, `EMAIL_FROM` | Empty | Resend key and verified sender when using Resend |
| `SMTP_HOST`, `SMTP_PORT` | `mailpit`, `1025` | SMTP server and port when using SMTP |
| `SMTP_USER`, `SMTP_PASSWORD` | Empty | Provide both if required by the SMTP provider |
| `SMTP_FROM`, `SMTP_TLS` | `noreply@nukener.local`, `false` | SMTP sender and TLS setting required by the provider |

## Sharing projects

Owners share a project from its **Team** tab. Enter a coworker's email and role, then choose **Create share link**. When email delivery is configured, the API sends the link with the project name, role, and seven-day expiry. **Copy link** is available for manual sharing, including when delivery fails.

Choose **Generate link** for an existing pending invitation to issue and email a fresh link. Each new link expires after seven days and replaces the previous link. **Revoke** stops an unused link. The recipient signs up or signs in with the invited email and accepts the invitation to open the shared project.

Set `FRONTEND_URL` to the frontend origin so copied links point to the deployed app. Owners receive the raw link only when they create or regenerate it. The backend stores only its hash.

## Password reset email

Password reset still requires an email provider. Configure `RESEND_API_KEY` and `EMAIL_FROM` for Resend, or the SMTP settings in [backend/.env.example](backend/.env.example) on a host that permits SMTP. If no provider is configured, the password reset endpoint returns 503. Password reset links expire after one hour and are single-use. Invitations do not depend on this email configuration.

## Authentication rate limits and request logs

Login allows 10 requests per minute per client IP. Signup and password reset requests each allow five. The endpoints have independent counters and return HTTP 429 with `Retry-After` when a limit is reached. The limits assume one API instance and one worker because counters live in memory.

The API logs method, path, HTTP status, duration, and a generated request ID. WebSocket records capture upgrade status and duration. The request logger omits query strings, and the default Uvicorn access and WebSocket handshake entries are suppressed.

## Repairing entities in an existing project

Use **Upload Dataset** on an empty project card to load a CSV, JSON, or JSONL file. **Change Dataset** replaces an existing dataset and saves its documents and review history under **Versions** as **Before dataset change**. Unlock the project's documents before changing its dataset. The default upload API still supports repairing a matching dataset without clearing reviews. Existing sentence-based projects are retained by the database migration as chunks, and old saved versions remain inspectable and restorable.

Roles belong to projects, not accounts. Creating a project makes the creator an owner. Owners can invite owners, reviewers, or viewers. Owners manage invitations, members, and deletion; owners and reviewers may review and save versions; viewers may inspect and export.

## Versions and deletion

Owners can choose **Revert** next to a saved version and confirm the change. The API checks that the project is still in the state the owner confirmed and saves a backup before reverting. Active document locks block a revert. Snapshot inspection and comparison are available through the API.

Owner deletion moves a project to Recently deleted. Owners may restore it for 30 days. Schedule `python -m app.maintenance` once daily on the backend host to permanently purge projects whose recovery window has expired. The maintenance command also removes old password reset records.

## Deployment

1. **Neon.** Create a Postgres database and copy its direct connection string with TLS for `DATABASE_URL`. [Neon connection guide](https://neon.com/docs/connect/connect-from-any-app)
2. **Render.** Use a Python web service rooted at `backend`. Set the production variables from the table, then set the build command to `pip install -r requirements.txt` and the start command to `alembic upgrade head && exec uvicorn app.main:app --host 0.0.0.0 --port "$PORT" --no-access-log --forwarded-allow-ips "${FORWARDED_ALLOW_IPS:-}"`. [Render FastAPI guide](https://render.com/docs/deploy-fastapi)
3. **Vercel.** Set **Root Directory** to `web` and **Framework Preset** to **Vite**. Set `VITE_API_BASE_URL` to the HTTPS origin of the Render API. The project configuration runs `npm run build` and deploys `dist`. Set `FRONTEND_URL` and `FRONTEND_ORIGINS` on Render to the Vercel origin and redeploy the API. [Vite on Vercel](https://vercel.com/docs/frameworks/frontend/vite)

Render's public ingress forwards client addresses in `X-Forwarded-For`. The limiter uses the client address resolved by Uvicorn. Before configuring `FORWARDED_ALLOW_IPS`, confirm the connecting ingress and chain for your service, including any private-network routes. Set it to the comma-separated exact IP addresses of verified trusted proxy hops. Uvicorn 0.30.6 checks the chain from right to left with a specific allowlist. Leave the variable empty until the hops are verified. An empty setting uses the direct peer for rate limiting, so requests sharing a proxy can share a limit. Compose disables forwarded headers. [Render ingress guidance](https://render.com/articles/how-render-handles-ddos-attacks) · [Uvicorn 0.30.6 proxy handling](https://github.com/encode/uvicorn/blob/0.30.6/uvicorn/middleware/proxy_headers.py)

## Checks

```sh
docker compose run --rm api python -m unittest discover -s tests -v
docker compose run --rm api alembic heads
npm --prefix web ci
npm --prefix web run build
```
