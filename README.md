# NFKD-viz
 
A web app for checking the output of a named entity recognition (NER) model.
 
An NER model reads text and tags the entities in it. Given *"Maria joined Acme Corp in Berlin"*, it should tag *Maria* as a person, *Acme Corp* as an organization and *Berlin* as a location.
 
Models get some of these wrong, so reviewers go through the tags and mark each one **correct (TP)** or **wrong (FP)**. The app turns those verdicts into precision and coverage numbers, per document and for the whole project.
 
## What you can do
 
- Upload a dataset (CSV or JSON) and read each document with its entities highlighted in place.
- Review entities one by one. A verdict applies to every mention with the same class and normalized text.
- Work as a team. Roles are per project, and a document is locked while someone reviews it.
- Track quality in **Metrics** (current document) and **Analytics** (whole project).
- Save versions, revert to an earlier one, and export your work as CSV, JSON or PDF.
 
## Screenshots
 
**Annotate.** Highlighted entities in the text, with the review panel open.
 
<img width="1916" height="832" alt="image" src="https://github.com/user-attachments/assets/f59f7076-4909-490a-8d4a-a2b4fc67d848" />

 
**Metrics.** Precision and coverage for the selected document, split by class.
 
<img width="1917" height="832" alt="image" src="https://github.com/user-attachments/assets/f8eb73ef-ef56-44ee-be1f-44129fc88368" />

 
**Analytics.** The project-wide report, also exportable as a PDF.
 
<img width="1917" height="547" alt="image" src="https://github.com/user-attachments/assets/5314b8dc-143f-45d3-8cb7-702541e4b753" />

<img width="1917" height="830" alt="image" src="https://github.com/user-attachments/assets/77bc44ab-49fb-4a6f-a15b-d51c93cda658" />

<img width="1876" height="395" alt="image" src="https://github.com/user-attachments/assets/e803ac32-d136-4819-8358-91fa96572ed0" />

<img width="1880" height="457" alt="image" src="https://github.com/user-attachments/assets/de4c7db3-a409-446d-892a-2c3f8ecde540" />

<img width="1867" height="632" alt="image" src="https://github.com/user-attachments/assets/35ecc540-1aad-4b78-8628-a8f053979a9f" />

<img width="1882" height="615" alt="image" src="https://github.com/user-attachments/assets/e8717869-044c-44e1-b815-eaf76ba2cda1" />

<img width="1868" height="75" alt="image" src="https://github.com/user-attachments/assets/38374c75-0bce-4a8f-970c-256fba1e960a" />

**Versions.** Saved snapshots of the documents and their reviews.
 
![Versions tab](docs/screenshots/versions.png)

<img width="1907" height="607" alt="image" src="https://github.com/user-attachments/assets/46061af5-e2a2-491b-9ca4-b1e73972c381" />

 
## How it fits together
 
The React app in the browser talks to a FastAPI backend over REST. A WebSocket pushes lock and review changes to everyone working in the same project. All data lives in PostgreSQL.
 
```mermaid
flowchart LR
    subgraph Browser
        UI["React app"]
    end
 
    subgraph Frontend host
        Static["Static build<br/>Vercel (nginx locally)"]
    end
 
    subgraph API["FastAPI service (Render)"]
        Core["API"]
    end
 
    DB[("PostgreSQL<br/>Neon")]
 
    Static -. serves .-> UI
    UI -->|"REST + JWT"| Core
    UI <-->|"WebSocket"| Core
    Core --> DB
```
 
### Inside the API
 
A request passes through four layers from left to right. Each box is a module in `backend/app`.
 
```mermaid
flowchart LR
    Req(["Request"])
    subgraph L1["auth"]
        direction TB
        subgraph L1r0[" "]
            direction LR
            n1["JWT"] ~~~ n2["Roles"]
        end
        subgraph L1r1[" "]
            direction LR
            n3["Rate limits"]
        end
        L1r0 ~~~ L1r1
    end
    subgraph L2["routers"]
        direction TB
        subgraph L2r0[" "]
            direction LR
            n4["projects"] ~~~ n5["documents"]
        end
        subgraph L2r1[" "]
            direction LR
            n6["reviews"] ~~~ n7["metrics"]
        end
        subgraph L2r2[" "]
            direction LR
            n8["exports"] ~~~ n9["versions"]
        end
        subgraph L2r3[" "]
            direction LR
            n10["locks"]
        end
        L2r0 ~~~ L2r1 ~~~ L2r2 ~~~ L2r3
    end
    subgraph L3["services"]
        direction TB
        subgraph L3r0[" "]
            direction LR
            n11["ingestion"] ~~~ n12["reviews"]
        end
        subgraph L3r1[" "]
            direction LR
            n13["analytics"] ~~~ n14["PDF export"]
        end
        subgraph L3r2[" "]
            direction LR
            n15["versioning"] ~~~ n16["locking"]
        end
        L3r0 ~~~ L3r1 ~~~ L3r2
    end
    subgraph L4["models"]
        direction TB
        subgraph L4r0[" "]
            direction LR
            n17["user"] ~~~ n18["project"]
        end
        subgraph L4r1[" "]
            direction LR
            n19["document"] ~~~ n20["review"]
        end
        subgraph L4r2[" "]
            direction LR
            n21["version"] ~~~ n22["lock"]
        end
        L4r0 ~~~ L4r1 ~~~ L4r2
    end
    DB[("PostgreSQL")]
    Req --> L1 --> L2 --> L3 --> L4 --> DB
    classDef row fill:none,stroke:none
    class L1r0,L1r1,L2r0,L2r1,L2r2,L2r3,L3r0,L3r1,L3r2,L4r0,L4r1,L4r2 row
```
 
| Layer | Job |
| --- | --- |
| auth | Checks who is calling and what their role allows. |
| routers | One file per area. They take the request and call a service. |
| services | The actual work: reading uploads, saving reviews, building analytics and PDFs, versioning, locking. |
| models | The database tables, defined with SQLAlchemy. Alembic keeps them in sync through migrations. |
 
### What is stored
 
```mermaid
erDiagram
    USER ||--o{ MEMBERSHIP : has
    PROJECT ||--o{ MEMBERSHIP : has
    PROJECT ||--o{ DOCUMENT : contains
    PROJECT ||--o{ VERSION : "saved as"
    DOCUMENT ||--o{ ENTITY : has
    DOCUMENT ||--o| LOCK : "held by one user"
    ENTITY ||--o{ REVIEW : "gets verdicts"
```
 
## Using it
 
1. **Sign up** and create a project. You become its owner.
2. **Upload a dataset** from the project card.
3. **Open a document.** It locks for you, so nobody else edits it at the same time.
4. **Click a highlighted entity** and mark it TP or FP. Use Undo if you slip.
5. **Check Metrics** for the current document and **Analytics** for the whole project.
6. **Invite teammates** from the Team tab.
7. **Save a version** when you reach a good point, and **export** from the project when you are done.
 
## Input format
 
Upload the original file. No preprocessing is needed. Each row or object is one whole document.
 
| Format | Shape |
| --- | --- |
| CSV | One row per document |
| JSON | A list of document objects |
 
Fields:
 
```
source, document_id, cleaned_title, document_text, entities, triplets
```
 
`entities` is a JSON array. Each item needs `entity_text` and `entity_class`. `entity_confidence_score`, `start_char` and `end_char` are optional.
 
```json
{
  "source": "news_feed",
  "document_id": "D0001",
  "cleaned_title": "Maria joins Acme",
  "document_text": "Maria joined Acme Corp in Berlin last year.",
  "entities": [
    { "entity_text": "Maria", "entity_class": "PERSON", "entity_confidence_score": 0.98 },
    { "entity_text": "Acme Corp", "entity_class": "ORGANIZATION", "entity_confidence_score": 0.95 },
    { "entity_text": "Berlin", "entity_class": "LOCATION", "entity_confidence_score": 0.97 }
  ]
}
```
 
A few things to know:
 
- Offsets are zero-based, count characters in `document_text`, and `end_char` is exclusive.
- Entities are matched to the text and highlighted, including nested ones such as `New York` inside `New York Times`.
- An entity that can't be found in the text is still kept. It is listed under the document, and the upload summary tells you how many.
- When a text appears several times, each entity is assigned to a different occurrence where possible. If the model meant a later one, check that case by hand.
- `triplets` is accepted and ignored.
 
## Teams and sharing
 
Roles belong to a project, not to an account.
 
| Role | Can do |
| --- | --- |
| Owner | Everything: invite people, manage members, change datasets, revert versions, delete the project |
| Reviewer | Lock documents, review entities, save versions |
| Viewer | Read, inspect and export |
 
To invite someone, open the **Team** tab, enter their email and a role, and choose **Create share link**. Copy the link and send it yourself. The app does not send email.
 
The link works once and expires after seven days. **Generate link** replaces it with a fresh one, and **Revoke** cancels it. The person signs up or signs in with the invited email and accepts the invitation.
 
## Datasets
 
- **New project.** Use **Upload Dataset** on the project card.
- **Replace a dataset.** Use **Change Dataset**. The current documents and reviews are saved first as a version called *Before dataset change*.
- **Repair a dataset.** Uploading a matching file through the API fixes entities without clearing reviews.
 
Unlock all documents before replacing a dataset.
 
## Versions and deletion
 
A version is a snapshot of the documents and their reviews. Save one any time from the top bar.
 
Reverting, like changing a dataset, backs up the current state first, so it can itself be undone. It is blocked while any document is locked.
 
```mermaid
flowchart LR
    A["Change Dataset"] --> C["Current state<br/>saved as a version"]
    B["Revert to a version"] --> C
    C --> D["Change applied"]
```
 
Deleting a project does not remove it straight away. It moves to **Recently deleted**, where an owner can restore it for 30 days. After that a daily cleanup job removes it for good.
 
```mermaid
stateDiagram-v2
    [*] --> Active
    Active --> RecentlyDeleted: Owner deletes
    RecentlyDeleted --> Active: Restore within 30 days
    RecentlyDeleted --> [*]: Daily cleanup after 30 days
```
 
## Security
 
- Access tokens are short-lived (15 minutes) and refresh tokens last 7 days.
- Every project route checks the caller's role.
- Login is limited to 10 requests a minute and signup to 5, per client IP. The counters live in memory, so this assumes a single API instance.
- Request logs record method, path, status, duration and a request ID. Query strings are left out because they can carry tokens.
 
## Run it locally
 
You need Docker with Compose.
 
```sh
cp .env.example .env     # then set JWT_SECRET_KEY
docker compose up --build
```
 
Open [localhost:5173](http://localhost:5173) for the app. The API docs are at [localhost:8000/docs](http://localhost:8000/docs).
 
To load a demo project, place your dataset at `data/sample.json` and run:
 
```sh
docker compose exec api python -m scripts.seed
```
 
Then sign in with `ner-demo@example.com` / `nukener-demo-password`.
 
## Deployment
 
| Part | Service | Setup |
| --- | --- | --- |
| Database | Neon | Create a Postgres database and copy its connection string. |
| API | Render | Python web service, root directory `backend`. |
| Web app | Vercel | Root directory `web`, Vite preset. |
 
**Render**
 
- Build command: `pip install -r requirements.txt`
- Start command: `alembic upgrade head && exec uvicorn app.main:app --host 0.0.0.0 --port "$PORT" --no-access-log --forwarded-allow-ips "${FORWARDED_ALLOW_IPS:-}"`
- Add a daily cron job that runs `python -m app.maintenance`. It removes projects deleted more than 30 days ago.
 
| Variable | Value |
| --- | --- |
| `ENVIRONMENT` | `production` |
| `DATABASE_URL` | Neon connection string |
| `JWT_SECRET_KEY` | A long random secret |
| `FRONTEND_URL` | The Vercel URL |
| `FRONTEND_ORIGINS` | The Vercel URL (comma-separated if more than one) |
| `MAX_UPLOAD_BYTES` | Optional. Defaults to 20 MiB. |
 
**Vercel**
 
- Set `VITE_API_BASE_URL` to the Render API URL.
- Deploy the web app first, then set `FRONTEND_URL` and `FRONTEND_ORIGINS` on Render and redeploy the API.
 
## Project layout
 
```
nukener-viz/
├── backend/                       # Python / FastAPI
│   ├── app/
│   │   ├── auth/                  # Login, JWTs, permissions, rate limits
│   │   ├── models/                # SQLAlchemy database models
│   │   ├── schemas/               # API request and response types
│   │   ├── routers/               # Projects, documents, reviews, metrics, exports
│   │   ├── services/              # Ingestion, analytics, PDF export, versioning
│   │   └── main.py                # API entry point
│   ├── alembic/                   # Database migrations
│   ├── scripts/seed.py            # Local demo data loader
│   ├── tests/                     # Backend tests
│   └── Dockerfile
│
├── web/                           # React / TypeScript / Vite
│   ├── src/
│   │   ├── app/                   # App setup, routing, theme
│   │   ├── api/                   # API client and shared types
│   │   ├── components/            # Shared UI components
│   │   ├── features/
│   │   │   ├── auth/
│   │   │   ├── dashboard/
│   │   │   └── project/
│   │   │       ├── shell/         # Project layout and navigation
│   │   │       ├── annotate/      # Document and entity review
│   │   │       ├── metrics/       # Selected document metrics
│   │   │       ├── analytics/     # Project metrics, charts, and exports
│   │   │       ├── team/
│   │   │       └── versions/
│   │   ├── hooks/                 # Document locks and WebSocket updates
│   │   └── lib/                   # Entity spans and ontology colors
│   ├── vercel.json
│   └── Dockerfile
│
├── data/                          # Local demo dataset instructions
├── docs/                          # Architecture and screenshots
├── docker-compose.yml             # Local development stack
├── .env.example
└── README.md
```
 
