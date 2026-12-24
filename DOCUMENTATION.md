# `genMed` — Complete System, Architecture & Operations Documentation

> [!NOTE]
> **Version:** `2.0.0` (Backend) · `1.0.0` (Web PWA & Native iOS) · **Content Format:** v2 (`e76f1de6b2b3` — `12,310` legal-scrubbed questions across `39` chapters).
> **Repository:** `git@github.com:raresrares/genmed-app.git` · **Local Workspace:** [sprints/](./)

---

## 1. Product Overview & Design Principles

**`genMed`** is a Romanian medical residency (*Rezidențiat*) exam preparation platform modeled after **AMBOSS** and **UWorld**, built specifically for the official Romanian Ministry of Health bibliography (**Kumar & Clark**, **Lawrence**, and **Sinopsis** + **Erata MS**).

### Core Product Capabilities
- **Official 950-Point Exam Engine:** Exact Romanian *Rezidențiat* exam blueprint — `50 CS` (complement simplu, `4 pts` each) + `150 CM` (complement multiplu, `5 pts` each, `2–4` options required) = `200` questions / `950` max points, `4`-hour timer, plus **"Unde intri azi?"** specialty × university center cutoff projection.
- **AMBOSS × UWorld Question Runner:** Option strike-through, AMBOSS-style clinical **Indiciu** (hints, disabled in exam mode), negation & numeric trap highlighter, 10-second learning objective, per-option `A–E` rationales, clickable **Concept Cards**, contextual **UAsk AI** chips, and 1-tap error reporting.
- **Book-Companion Mode (*Cu cartea pe birou*):** Replaces illegal textbook PDF viewers with printed-page-range selectors (`p. from–to`), Exam-Yield tiers, highlight guides, Concept Cards, and page-targeted drills aligned to physical printed pages.
- **High-Yield Active Study Suite:** **Cifre, Doze & Tabele** (`167` speed drills), **Active Recall** (offline stem coverage + optional semantic AI grading), **Fill in the Blanks (Cloze)**, **Mindmaps**, **SM-2 Flashcards** (with 1-click chapter deck generation and **Anki `.tsv`** export), **Leitner Wrong-Question Spaced Review** (`1 → 3 → 7` days, mastered after `3` consecutive exact answers), **Mistake-DNA** cognitive error diagnostics, and **Exam Countdown + Daily Goal**.
- **UAsk AI Tutor:** Syllabus-locked RAG assistant grounded in the official bibliography with printed-page citations `[1]`, `[2]`, Redis 7-day caching, per-tier daily quotas, and automatic dual-upstream LLM failover.
- **True Multi-Platform Parity:** Offline-first **Web PWA** (zero external frameworks, IndexedDB + Service Worker) and **Native iOS/iPadOS** app (Swift 6, SwiftUI, SwiftData, StoreKit 2), sharing a 1:1 JSON backup schema and cursor-based **Bi-Directional Cloud Sync** (`POST /api/v1/sync`).

### Non-Negotiable Legal & Compliance Invariants
> [!IMPORTANT]
> 1. **Zero Copyrighted Book Prose Exposed:** Raw textbook paragraphs are **never** bundled in client apps or returned by any API endpoint. `/api/paragraphs` and `/api/v1/paragraphs` permanently return HTTP `410 Gone`. Every content build must pass [check_legal_scrub.py](./factory/check_legal_scrub.py) with `0` forbidden keys and `0` verbatim ≥16-word spans.
> 2. **Apple App Store Compliance:** Unmoderated UGC is gated off for v1.0 (`AM_FEATURE_COMMUNITY = NO`), in-app cascading account deletion (`DELETE /api/v1/account`) is always reachable (Guideline 5.1.1(v)), native iOS monetization uses StoreKit 2, and [PrivacyInfo.xcprivacy](./ios/GenMed/Resources/PrivacyInfo.xcprivacy) declares all collected types.
> 3. **Romanian Consumer & GDPR Compliance:** Web checkout enforces the **OUG 34/2014 art. 16 lit. m** digital-content withdrawal waiver checkbox; landing and legal pages (`/termeni`, `/confidentialitate`) include **ANPC SAL**, **UE SOL**, and **ANSPDCP** disclosures.

---

## 2. System Architecture

```mermaid
flowchart TD
    subgraph Clients["Clients (Web PWA & Native iOS)"]
        WEB["Web PWA (/genmed/)\nES Modules + IndexedDB + sw.js"]
        IOS["Native iOS App (GenMed)\nSwift 6 + SwiftUI + SwiftData + StoreKit 2"]
        MKT["Landing & Legal Pages\n/  /termeni  /confidentialitate"]
    end

    subgraph Edge["Edge & Reverse Proxy (Raspberry Pi gandalf)"]
        CF["Cloudflare Tunnel (Optional)\nZero-Port-Forward HTTPS + DDoS"]
        CADDY["Caddy 2 (Docker)\n:80 / :443 + Zstd/Gzip + Security Headers"]
    end

    subgraph Backend["FastAPI Application (2 Uvicorn Workers)"]
        API["FastAPI App (app/main.py)\nAuth · Sync · Content · AI · Billing · Admin"]
        RAG["RAGEngine (app/rag.py)\nIn-RAM BM25 Index + Dual-Upstream LLMRouter"]
    end

    subgraph Storage["Stateful Services (Docker Compose)"]
        PG["PostgreSQL 16\n7 Tables + Daily 03:30 pg_dump"]
        REDIS["Redis 7 (192MB LRU + AOF)\nRate Limits · Daily Quotas · 7d UAsk Cache"]
        CV2["Content Format v2 (Read-Only Mount)\n12,310 Qs · 39 Chapters · 167 Drills"]
    end

    subgraph Inference["AI Inference (Dual-Upstream Failover)"]
        VLLM["Primary: vLLM on FEP H100\nQwen3.6-27B-FP8 via SSH VLAN33 Tunnel"]
        CLOUD["Fallback: Cloud OpenAI-Compatible API\n(LLM_FALLBACK_URL)"]
    end

    WEB --> CADDY
    IOS --> CADDY
    MKT --> CADDY
    CF --> CADDY
    CADDY --> API
    API --> PG
    API --> REDIS
    API --> CV2
    API --> RAG
    RAG --> VLLM
    RAG -. "Automatic failover" .-> CLOUD
```

### Workspace & Repository Layout
| Path | Purpose | Version Control / Policy |
| :--- | :--- | :--- |
| [sprints/backend/](./backend) | Production FastAPI service, Docker Compose, Caddyfile, static landing/legal pages, deploy scripts, Pytest suite | Active dev → mirrored to `genmed-app/backend/` |
| [sprints/web/](./web) | Zero-dependency Web PWA (`index.html`, `sw.js`, `css/`, `js/`, `tests/`) | Active dev → mirrored to `genmed-app/web/` |
| [sprints/ios/](./ios) | Native iOS/iPadOS SwiftUI app, StoreKit 2, SwiftData, Xcode generator, Swift Testing suites | Active dev → mirrored to `genmed-app/ios/` (excluding `Resources/Content/`) |
| [sprints/factory/](./factory) | Page-map extractor, Content v2 compiler, Legal-Scrub CI gate, H100 SLURM bank scaler | Local build tooling (not shipped to public GitHub) |
| [sprints/content-v2/](./content-v2) | Compiled `32.88 MB` Format v2 JSON bundle (`12,310` questions, `39` chapters) | Generated artifact deployed to servers & iOS bundle |
| `/Users/rares/main/genmed-app` | Clean shipping Git repository (`git@github.com:raresrares/genmed-app.git`) | Pushed to `main`; triggers GitHub Actions CI |
| `/Users/rares/main/docs` & `residency-synth-rag` | Source textbooks & raw RAG extraction | **Strictly read-only** — never modified or distributed |

---

## 3. Content Factory & Content Format v2

### Build Pipeline
1. **Official Printed Page Mapping** ([extract_page_map.py](./factory/extract_page_map.py) → [book_page_map.json](./factory/book_page_map.json), [canonical_chapters.json](./factory/canonical_chapters.json)): Maps every PDF page of all `39` chapters (`874` pages) to real printed textbook numbers (handling non-contiguous subchapter ranges) and normalizes Romanian diacritics (`ș`/`ț`).
2. **Cluster Question Bank Scaling** ([scale_starved_chapters.py](./factory/scale_starved_chapters.py), [scale_bank.sbatch](./factory/scale_bank.sbatch)): Generates original CS/CM questions with post-shuffle `A–E` rationales, hints, takeaways, and printed page tags via vLLM on `fep.grid.pub.ro` H100 GPUs.
3. **Content Format v2 Compilation** ([build_content_v2.py](./factory/build_content_v2.py)): Emits lazy per-chapter bundles into `sprints/content-v2/` and mirrors them into `sprints/ios/GenMed/Resources/Content/`.
4. **Automated Legal-Scrub Gate** ([check_legal_scrub.py](./factory/check_legal_scrub.py)): Verifies schema integrity, printed page bounds, zero forbidden raw-text keys (`paragraphs`, `evidence`, `snippet`), and zero ≥16-word verbatim overlaps against source textbooks.

### Current Content v2 Dataset (`version: e76f1de6b2b3`)
- **Total Questions:** `12,310` (`3,925 CS` · `8,385 CM`), `285–454` questions per chapter:
  - **Kumar & Clark (Medicină internă):** `5,122` questions
  - **Lawrence (Chirurgie):** `5,316` questions
  - **Sinopsis:** `1,872` questions
- **Chapters:** `39` chapters across `3` manuals (`content-questions-<cid>.json` + `content-chapter-<cid>.json`)
- **Speed Drills & Cutoffs:** `167` VLM-extracted numeric cutoff/table drills + Romanian 950-pt specialty × university center cutoffs (`content-cutoffs.json`)
- **Offline Recall Lexicon:** Romanian stopwords + IDF stem weights (`content-lexicon.json`)

### Content v2 File Manifest
| File | Loaded When | Paywall Gate (`ENFORCE_CONTENT_PAYWALL=true`) |
| :--- | :--- | :--- |
| `content-index.json` | App launch (unversioned, `no-cache`) | Always open |
| `content-cutoffs.json` | Lazy (Cifre trainer / Results projection) | Always open |
| `content-lexicon.json` | Lazy (Offline Active Recall grader) | Always open |
| `content-questions-<cid>.json` | Parallel on launch (`?v=<version>`) | Open for `FREE_PREVIEW_CHAPTERS` (`c0`, `c13`) & Pro; `402` for Free |
| `content-chapter-<cid>.json` | On chapter view open (`?v=<version>`) | Open for `FREE_PREVIEW_CHAPTERS` (`c0`, `c13`) & Pro; `402` for Free |

---

## 4. Backend Service Documentation (`FastAPI`)

Entrypoint: [main.py](./backend/app/main.py) · Config: [config.py](./backend/app/config.py) · Security: [security.py](./backend/app/security.py) · RAG/LLM: [rag.py](./backend/app/rag.py)

### 4.1 Complete HTTP Endpoint Reference

#### Public Web, Landing, Legal & Health
| Method | Path | Auth | Description |
| :--- | :--- | :--- | :--- |
| `GET` | `/` | Public | Romanian marketing landing page ([landing.html](./backend/app/static_pages/landing.html)) with interactive CM demo & live pricing |
| `GET` | `/termeni` | Public | Romanian Terms of Service + OUG 34/2014 art. 16 lit. m + ANPC SAL/SOL |
| `GET` | `/confidentialitate` | Public | GDPR Privacy Policy (Reg. UE 2016/679 + ANSPDCP) |
| `GET` | `/static/{filename}` | Public | Strict allow-listed static assets (`.css`, `.js`, `.svg`, `.png`) for landing/legal pages |
| `GET` | `/genmed/{path}` | Public | Serves Web PWA SPA shell & assets with `GENMED_CSP` header |
| `GET` | `/health` | Public | Health check: `status`, `version`, loaded `questions`, `chapters`, and live `llm` status |

> [!NOTE]
> In `ENV=production`, `/docs`, `/redoc`, and `/openapi.json` are automatically disabled (`404`).

#### Authentication & Account Lifecycle ([auth.py](./backend/app/routers/auth.py))
| Method | Path (and legacy alias) | Auth | Description |
| :--- | :--- | :--- | :--- |
| `POST` | `/api/v1/auth/register` (`/api/register`) | Public (Rate-limited) | Creates user (`name`, `password` ≥8 chars, optional `email`). Web sets HttpOnly `gm_access` + `gm_refresh` cookies; `client="native"` returns JWT + refresh token in JSON. |
| `POST` | `/api/v1/auth/login` (`/api/login`) | Public (Rate-limited) | Authenticates by username **or** email using Argon2id verification. |
| `POST` | `/api/v1/auth/refresh` | Refresh token / cookie | Rotates refresh token (revokes old, issues new access + refresh pair). |
| `POST` | `/api/v1/auth/logout` (`/api/logout`) | Optional | Revokes `gm_refresh` in DB and clears all auth cookies. |
| `GET` | `/api/v1/auth/me` (`/api/me`) | Optional | Returns `{ user, entitlement: { tier, expires_at }, llm }`. |
| `POST` | `/api/v1/auth/forgot-password` | Public (Rate-limited) | Creates 1-hour single-use hashed reset token (anti-enumeration: always returns `{"ok": true}`; includes `dev_reset_token` only in `ENV=development`). |
| `POST` | `/api/v1/auth/reset-password` | Public (Rate-limited) | Validates token, updates Argon2id hash, and revokes all active refresh tokens. |
| `DELETE` | `/api/v1/account` (`/api/account`) | Required | **Apple 5.1.1(v) / GDPR cascade delete:** removes `sync_records`, `refresh_tokens`, `password_reset_tokens`, `entitlements`, `question_reports`, and `users` row, and clears cookies. |

#### Cloud Sync ([sync.py](./backend/app/routers/sync.py))
| Method | Path | Auth | Description |
| :--- | :--- | :--- | :--- |
| `POST` | `/api/v1/sync` | Required | Bi-directional cursor-based delta sync (`since_cursor`, up to `500` changes/req, max `120 KB`/record). Allowed stores: `tests`, `answers`, `decks`, `cards`, `notes`, `recall`, `cloze`, `events`, `questions`. Uses append-only merge for `answers`/`events`/`recall`/`cloze` and Last-Write-Wins (`updated_at`) for mutable records, with tombstone `deleted: true` propagation. |

#### Content, Search & Question Error Reports ([content.py](./backend/app/routers/content.py), [admin_ui.py](./backend/app/routers/admin_ui.py))
| Method | Path | Auth | Description |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/v1/paragraphs` (`/api/paragraphs`) | Public | Permanently returns `410 Gone` (zero textbook redistribution). |
| `GET` | `/api/v1/content/access` | Optional | Returns `{ tier, expires_at, paywall_enforced, free_chapters }`. |
| `GET` | `/genmed/content/{filename}` (`/api/v1/content/{filename}`) | Optional | Strict regex-validated Content v2 JSON serving; enforces HTTP `402` on locked chapters when `ENFORCE_CONTENT_PAYWALL=true`. |
| `GET` | `/api/v1/search` (`/api/search`) | Public | BM25 search across concepts & questions (`q`, `kind`, `cid`, `limit`). Strips `text`/`snippet` — returns only bibliographic pointers & question stems. |
| `POST` | `/api/v1/reports` (`/api/reports`) | Optional | Submits a question error report (`qid`, `chapter`, `page`, `reason`, `note`), rate-limited `30/min`. |
| `GET` | `/admin/reports` | Public HTML (API gated) | Lightweight HTML physician triage dashboard backed by admin APIs. |
| `GET` | `/api/v1/admin/reports` | Admin | Lists up to 200 reports filtered by `status` (`open`, `fixed`, `dismissed`). |
| `PATCH` | `/api/v1/admin/reports/{id}` | Admin | Updates report status (`open`, `fixed`, `dismissed`). |
| `GET` | `/api/v1/admin/stats` | Admin | Returns grouped counts of reports by status. |

#### AI Tutor & Semantic Active Recall ([ai.py](./backend/app/routers/ai.py))
| Method | Path | Auth | Description |
| :--- | :--- | :--- | :--- |
| `POST` | `/api/v1/chat` (`/api/chat`) | Required | **UAsk AI:** consumes daily quota (`5/day` Free, `80/day` Pro), runs BM25 retrieval, checks 7-day Redis cache, queries primary LLM → automatic fallback LLM → extractive citation fallback. Returns `{ answer, citations, mode, generator, warning, cached, quota }`. |
| `POST` | `/api/v1/recall/grade` (`/api/recall/grade`) | Required | Semantic Active Recall evaluation (`key`, `answer`) with structured `ideas`, `errors`, `score` (`0..100`), `feedback`, and automatic offline keyword fallback. |

#### Billing & Entitlements ([billing.py](./backend/app/routers/billing.py))
| Method | Path | Auth | Description |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/v1/billing/pricing` | Public | Computes dynamic **Countdown Season Pass** price (`clamp(round(days_left * 1.6), 129, 449)` RON) + monthly price (`59` RON) + tier limits. |
| `POST` | `/api/v1/billing/checkout` | Required | Requires `accepted_oug34_waiver: true`; creates Stripe Checkout Session (`subscription` for `pro_monthly`, one-time `payment` for `pro_season`). |
| `POST` | `/api/v1/billing/webhooks/stripe` | Stripe HMAC | Verifies `Stripe-Signature`, idempotently activates entitlement on `checkout.session.completed`, logs `invoice_logs` row for RO e-Factura/Oblio. |
| `POST` | `/api/v1/billing/webhooks/revenuecat` | Bearer secret | Syncs iOS StoreKit 2 purchases (`INITIAL_PURCHASE`, `RENEWAL`, `NON_RENEWING_PURCHASE`, `EXPIRATION`) into shared `entitlements`. |
| `GET` | `/api/v1/billing/status` | Required | Returns current user's `{ tier, expires_at, pricing }`. |

### 4.2 Database Schema ([models.py](./backend/app/models.py))

```mermaid
erDiagram
    users ||--o{ refresh_tokens : "has sessions"
    users ||--o{ password_reset_tokens : "requests reset"
    users ||--o| entitlements : "owns plan"
    users ||--o{ sync_records : "syncs progress"
    users ||--o{ question_reports : "submits"
    users ||--o{ invoice_logs : "billed via"

    users {
        int id PK
        string email UK
        string name UK
        string password_hash
        string apple_sub UK
        bool is_admin
        float created_at
    }
    refresh_tokens {
        int id PK
        int user_id FK
        string token_hash UK
        float expires_at
        float revoked_at
    }
    password_reset_tokens {
        int id PK
        int user_id FK
        string token_hash UK
        float expires_at
        float used_at
    }
    entitlements {
        int user_id PK,FK
        string tier
        string source
        float expires_at
        string stripe_customer_id
        float updated_at
    }
    sync_records {
        int id PK
        int user_id FK
        int seq
        string store
        string record_id
        text payload_json
        bool deleted
        float updated_at
    }
    question_reports {
        int id PK
        int user_id FK
        string qid
        string chapter
        int page
        string reason
        text note
        string status
    }
    invoice_logs {
        int id PK
        int user_id FK
        string provider
        string external_id UK
        string plan
        float amount_ron
        string efactura_status
    }
```

### 4.3 Security Controls
- **Passwords:** Argon2id (`time_cost=2`, `memory_cost=65536`, `parallelism=2`).
- **Tokens & Cookies:** Short-lived HS256 JWT access token (`30` min) + rotating `90`-day refresh tokens stored strictly as SHA-256 hashes in Postgres. Browser sessions use `HttpOnly; SameSite=Lax; Path=/` cookies (`Secure` when `COOKIE_SECURE=true`) so page JS never reads credentials.
- **Rate Limiting & Quotas:** Proxy-safe IP extraction (`CF-Connecting-IP` → first `X-Forwarded-For` when `TRUST_PROXY=true`) backed by Redis sorted-set sliding windows (`rl:*`, default `12/min` auth, `120/min` writes, `30/min` reports) and UTC daily counters (`quota:*`). Falls back to thread-safe memory in dev/tests.
- **HTTP Hardening:** `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, `X-Frame-Options: DENY`, strict `Content-Security-Policy` (`default-src 'self'; script-src 'self'; style-src 'self'; object-src 'none'; frame-ancestors 'none'`), and global sanitized HTTP 500 handler (no stack traces leaked).

### 4.4 Environment Variables ([.env.example](./backend/.env.example))
| Variable | Default | Purpose |
| :--- | :--- | :--- |
| `ENV` | `development` | Set `production` to disable `/docs`, `/redoc`, `/openapi.json`, and dev reset tokens |
| `DATABASE_URL` | SQLite local | PostgreSQL connection string (`postgresql+psycopg://...`) in Docker Compose |
| `REDIS_URL` | `""` | `redis://redis:6379/0` in prod; empty uses in-memory fallback |
| `JWT_SECRET` | dev placeholder | 64-hex random secret for HS256 JWT signing |
| `COOKIE_SECURE` | `false` | Set `true` once serving over HTTPS (`genmed.ro`) |
| `TRUST_PROXY` | `false` | `true` behind Caddy / Cloudflare Tunnel |
| `GENMED_SITE_ADDRESS` | `:80` | Caddy site address (`genmed.ro, api.genmed.ro` for Let's Encrypt auto-HTTPS) |
| `PUBLIC_BASE_URL` | `https://genmed.ro` | Base URL for Stripe Checkout return links |
| `CORS_ORIGINS` | localhost + genmed.ro | Comma-separated allowed CORS origins |
| `LLM_URL` / `LLM_API_KEY` / `LLM_MODEL` | `""` | Primary OpenAI-compatible LLM (`http://host.docker.internal:8000/v1` on `gandalf`) |
| `LLM_FALLBACK_URL` / `LLM_FALLBACK_API_KEY` / `LLM_FALLBACK_MODEL` | `""` | Automatic 24/7 cloud failover endpoint (e.g. Groq, OpenRouter, OpenAI) |
| `ENFORCE_CONTENT_PAYWALL` | `false` | Flip to `true` to gate non-preview chapters behind HTTP `402` for Free users |
| `FREE_PREVIEW_CHAPTERS` | `c0,c13` | Comma-separated chapter IDs always accessible to Free users |
| `EXAM_DATE` | `2027-11-14` | Official exam date driving Countdown Season Pass pricing |
| `MONTHLY_PRICE_RON` / `SEASON_MIN_RON` / `SEASON_MAX_RON` | `59` / `129` / `449` | Pricing bounds in RON |
| `FREE_AI_DAILY_LIMIT` / `PRO_AI_DAILY_LIMIT` | `5` / `80` | Daily UAsk AI / semantic recall quota per tier |
| `STRIPE_SECRET_KEY` / `STRIPE_WEBHOOK_SECRET` | `""` | Stripe Checkout & HMAC webhook verification |
| `REVENUECAT_WEBHOOK_SECRET` | `""` | Bearer secret for iOS StoreKit 2 entitlement sync webhook |
| `OBLIO_EMAIL` / `OBLIO_SECRET` / `OBLIO_CIF` / `RESEND_API_KEY` | `""` | Romanian RO e-Factura & transactional email credentials |

---

## 5. Web Progressive Web App (`sprints/web/`)

Built with **zero external runtime dependencies** (vanilla ES Modules, CSS custom properties implementing the *"Botanical Scrubs & Warm Parchment"* light/dark palette in [genmed.css](./web/css/genmed.css)). Every DOM node is created via `createElement` + `textContent` in [ui.js](./web/js/ui.js) (zero `innerHTML` XSS surface).

### Core Modules
- [app.js](./web/js/app.js): App bootstrap, disclaimer gate, 5-tab shell, hash router, selection-to-note/flashcard popover, HTTP `402` Pro paywall view fallback, and Service Worker registration.
- [domain.js](./web/js/domain.js): Pure learning logic mirrored 1:1 with Swift (`grade`, `buildTest` with `25% CS / 75% CM` exam layout, `sm2`, `wrongStates`/`dueQueue`, `mistakeDNA`, `predictSpecialties`, `trapSpans`, `gradeRecall`, `clozeCorrect`, `streak`, `examCountdown`, `dailyGoalProgress`, `exportAnkiTSV`).
- [content.js](./web/js/content.js): Format v2 lazy loader with HTTP `402` locked-chapter tracking (`isChapterLocked`, `reloadUnlocked`).
- [db.js](./web/js/db.js) & [backup.js](./web/js/backup.js): IndexedDB wrapper (`tests`, `answers`, `decks`, `cards`, `notes`, `questions`, `community`, `recall`, `cloze`, `events`, `kv`) + lossless JSON backup compatible with iOS `Backup.swift`.
- [community.js](./web/js/community.js): Cookie-authenticated API client (`signIn` with optional email, `forgotPassword`, `resetPassword`, `syncCloudProgress`, `fetchPricing`, `createCheckout`, `gradeOnServer`) with injectable `{ fetchImpl }` for unit tests.
- [sw.js](./web/sw.js): Offline Service Worker (cache-first for immutable `?v=` Content v2 files, network-first with offline fallback for app shell, bypasses `/api/`).

### Web Hash Route Map ([routes.js](./web/js/views/routes.js))
| Tab | Routes | View Module |
| :--- | :--- | :--- |
| **Acasă** | `#/`, `#/carte/:id` | [home.js](./web/js/views/home.js) (Countdown, Daily Goal, Mistake-DNA, Resume, Quick Tiles, Specialties) |
| **Grile** | `#/grile`, `#/setup/:mode`, `#/test/:id`, `#/rezultate/:id`, `#/istoric`, `#/grilele-mele` | [tests.js](./web/js/views/tests.js), [runner.js](./web/js/views/runner.js), [results.js](./web/js/views/results.js), [questions.js](./web/js/views/questions.js) |
| **Studiu** | `#/studiu`, `#/capitol/:id`, `#/companion/:id`, `#/rezumat/:id`, `#/mindmap/:id`, `#/cifre`, `#/recall`, `#/completari`, `#/notite`, `#/asistent`, `#/surse` | [study.js](./web/js/views/study.js), [mindmap.js](./web/js/views/mindmap.js), [cutoffs.js](./web/js/views/cutoffs.js), [recall.js](./web/js/views/recall.js), [cloze.js](./web/js/views/cloze.js), [notes.js](./web/js/views/notes.js), [assistant.js](./web/js/views/assistant.js), [legal.js](./web/js/views/legal.js) |
| **Flashcarduri** | `#/flashcarduri`, `#/set/:id`, `#/repetitie` | [flashcards.js](./web/js/views/flashcards.js) |
| **Setări** | `#/setari`, `#/abonament`, `#/cont`, `#/date`, `#/diagnostic`, `#/avertisment`, `#/confidentialitate` | [settings.js](./web/js/views/settings.js), [upgrade.js](./web/js/views/upgrade.js), [legal.js](./web/js/views/legal.js) |

---

## 6. Native iOS / iPadOS App (`sprints/ios/`)

Built in **Swift 6** (strict concurrency, `IPHONEOS_DEPLOYMENT_TARGET = 17.0`, iPhone + iPad `TARGETED_DEVICE_FAMILY = "1,2"`), using **SwiftUI**, **Observation** (`@Observable`), **SwiftData**, and **StoreKit 2**.

### Xcode Project & Configuration
- **Reproducible Project Generation:** [generate_project.py](./ios/tools/generate_project.py) writes `GenMed.xcodeproj` using Xcode 16+ `PBXFileSystemSynchronizedRootGroup`, so every `.swift` file under `GenMed/` and `GenMedTests/` automatically joins its target.
- **Configurations:**
  - [Shared.xcconfig](./ios/Config/Shared.xcconfig): `PRODUCT_BUNDLE_IDENTIFIER = ro.genmed.app`, `AM_FEATURE_COMMUNITY = NO`, `AM_FEATURE_ON_DEVICE_AI = YES`, optional `#include? "Local.xcconfig"` (copy from [Local.xcconfig.example](./ios/Config/Local.xcconfig.example) for personal `DEVELOPMENT_TEAM` signing).
  - [Release.xcconfig](./ios/Config/Release.xcconfig): `COMMUNITY_BASE_URL = https://api.genmed.ro`.

### Module Breakdown
- **App Shell (`GenMed/App/`):** [GenMedApp.swift](./ios/GenMed/App/GenMedApp.swift) injects `ContentStore`, `CommunityService`, `StoreKitManager`, and SwiftData `ModelContainer`. [RootView.swift](./ios/GenMed/App/RootView.swift) enforces onboarding disclaimer acceptance (skippable via `-ui-testing` / `--skip-disclaimer`), starts StoreKit 2 `Transaction.updates`, and triggers foreground Cloud Sync.
- **Domain (`GenMed/Domain/`):** Pure `Sendable` business logic matching Web 1:1 — [Scoring.swift](./ios/GenMed/Domain/Scoring.swift), [TestBuilder.swift](./ios/GenMed/Domain/TestBuilder.swift), [SpacedRepetition.swift](./ios/GenMed/Domain/SpacedRepetition.swift), [RecallGrading.swift](./ios/GenMed/Domain/RecallGrading.swift), [TextTools.swift](./ios/GenMed/Domain/TextTools.swift), and [Analytics.swift](./ios/GenMed/Domain/Analytics.swift) (`SpecialtyPredictor`, `MistakeDNA`, `ChapterBreakdown`, `AssistantSearch`, `CutoffDrillFilter`, `CompanionFilter`, `ExamCountdown`, `DailyGoal`).
- **Persistence (`GenMed/Persistence/`):** [Models.swift](./ios/GenMed/Persistence/Models.swift) (`SchemaV1` with 10 SwiftData `@Model` classes: `TestSession`, `Answer`, `Note`, `UserQuestion`, `CommunityQuestion`, `Deck`, `Card`, `RecallAttempt`, `ClozeAttempt`, `StudyEvent`), [Store.swift](./ios/GenMed/Persistence/Store.swift), and [Backup.swift](./ios/GenMed/Persistence/Backup.swift).
- **Services (`GenMed/Services/`):**
  - [CommunityAPI.swift](./ios/GenMed/Services/CommunityAPI.swift) & [CommunityService.swift](./ios/GenMed/Services/CommunityService.swift): Bearer auth stored via `TokenStorage` ([Keychain.swift](./ios/GenMed/Services/Keychain.swift)), email registration, forgot/reset password, UAsk AI chat, error reporting, account deletion, and `syncCloudProgress(context:)` (works even when `community.enabled == false`).
  - [StoreKitManager.swift](./ios/GenMed/Services/StoreKitManager.swift): StoreKit 2 product loading, purchases, restoration, and real-time entitlement updates.
  - [OnDeviceGrader.swift](./ios/GenMed/Services/OnDeviceGrader.swift) & [Diagnostics.swift](./ios/GenMed/Services/Diagnostics.swift) (MetricKit crash reports + local log viewer).
- **Features (`GenMed/Features/`):**
  - `Home/`: [HomeView.swift](./ios/GenMed/Features/Home/HomeView.swift) (Exam Countdown, Daily Goal meter, Resume, Quick Starts, Mistake-DNA card, Specialties, Progress).
  - `Tests/`: `TestsHubView`, `TestSetupView`, `TestRunnerView` + `TestRunnerModel`, `QuestionViews`, [TestResultsView.swift](./ios/GenMed/Features/Tests/TestResultsView.swift) (950-pt Specialty Predictor + Mistake-DNA + Chapter Breakdown).
  - `Study/`: `StudyHubView`, `BookCompanionView`, `CutoffsTrainerView`, `AssistantView` (UAsk AI + Search), `SummaryView` (1-tap flashcard deck generation), `MindmapView`, `RecallView`, `ClozeView`, `NotesView`.
  - `Settings/`: [SettingsView.swift](./ios/GenMed/Features/Settings/SettingsView.swift) (always-visible Account/Sync/Deletion + Daily Goal stepper + Backup/Export + Diagnostics), [UpgradeView.swift](./ios/GenMed/Features/Settings/UpgradeView.swift).

---

## 7. Infrastructure, Deployment & Operations Runbook

### Server Topology
| Host | Role | Access / Endpoint | Stack |
| :--- | :--- | :--- | :--- |
| **`gandalf`** (Raspberry Pi, Debian 13 arm64) | **Primary Production** | `ssh -p 49385 rares@100.69.14.55` · `http://100.69.14.55` | Docker Compose: `postgres:16-alpine`, `redis:7-alpine`, `backend-api` (2 workers), `caddy:2-alpine` |
| **`narsil`** (Linux x86_64) | **Staging / Mirror** | `ssh narsil` · `http://192.168.0.123:8790` | Userspace Uvicorn + SQLite WAL ([start_narsil_userspace.sh](./backend/deploy/start_narsil_userspace.sh)) |
| **`fep.grid.pub.ro`** (SLURM H100 cluster) | **Primary LLM & Bank Factory** | `ssh fep` (compute nodes reachable over VLAN 33 `172.33.0.0/16`) | vLLM (`Qwen/Qwen3.6-27B-FP8`, served as `app-grader`, [uask_vllm.sbatch](./factory/uask_vllm.sbatch)) |

### Operational Commands

#### 1. Deploy Updates to Raspberry Pi `gandalf`
```bash
rsync -avz --delete --exclude '.venv' --exclude '__pycache__' --exclude '.pytest_cache' --exclude '.env' --exclude '*.db*' \
  -e "ssh -p 49385" /Users/rares/main/residency/sprints/backend/ rares@100.69.14.55:~/genmed-prod/backend/
rsync -avz --delete --exclude 'tests' \
  -e "ssh -p 49385" /Users/rares/main/residency/sprints/web/ rares@100.69.14.55:~/genmed-prod/web/
ssh -p 49385 rares@100.69.14.55 'cd ~/genmed-prod/backend && sudo docker-compose up -d --build api'
```

#### 2. Expose Public HTTPS (`genmed.ro`)
- **Option A — Zero Port Forwarding (Recommended):** Run [setup_cloudflared.sh](./backend/deploy/setup_cloudflared.sh) with your Cloudflare Zero Trust Tunnel token routing `genmed.ro → http://127.0.0.1:80`:
  ```bash
  ssh -p 49385 rares@100.69.14.55 'CLOUDFLARE_TUNNEL_TOKEN="eyJ..." bash ~/genmed-prod/backend/deploy/setup_cloudflared.sh'
  ```
- **Option B — Direct Port 80/443 Caddy Auto-HTTPS:** Point DNS A-records to your router, forward TCP 80/443 to `192.168.1.136`, and run [enable_https.sh](./backend/deploy/enable_https.sh).
- For either option, set `COOKIE_SECURE=true`, `PUBLIC_BASE_URL=https://genmed.ro`, and (when ready to gate Free users) `ENFORCE_CONTENT_PAYWALL=true` in `gandalf:~/genmed-prod/backend/.env`, then `sudo docker-compose up -d`.

#### 3. UAsk AI Live Tunnel & 24/7 Failover
- Submit H100 vLLM job on FEP: `sbatch factory/uask_vllm.sbatch` (reads `VLAN33_IP` from job log).
- Forward `VLAN33_IP:8000 → Mac:18000 → gandalf 172.17.0.1:8000` (helper: [start_uask_tunnel.sh](./backend/deploy/start_uask_tunnel.sh)); container `backend-api-1` reaches it at `LLM_URL=http://host.docker.internal:8000/v1`.
- For uninterrupted 24/7 AI when SLURM jobs expire, populate `LLM_FALLBACK_URL`, `LLM_FALLBACK_API_KEY`, and `LLM_FALLBACK_MODEL` in `gandalf:~/genmed-prod/backend/.env`.

#### 4. PostgreSQL Backups, Restore & Account Seeding
- **Automated Daily Backup:** Cron runs [backup_postgres.sh](./backend/deploy/backup_postgres.sh) every day at `03:30` (`~/genmed-backups/genmed-YYYYMMDD-HHMMSS.sql.gz`, `14`-day retention, verified via `gzip -t`).
- **Restore from Backup:**
  ```bash
  gunzip -c ~/genmed-backups/genmed-YYYYMMDD-HHMMSS.sql.gz | sudo docker exec -i backend-postgres-1 psql -U genmed -d genmed
  ```
- **Seed / Manage Admin & Reviewer Accounts:** Run [seed_accounts.py](./backend/deploy/seed_accounts.py) inside `backend-api-1` with `-e PYTHONPATH=/srv/backend` (credentials stored `chmod 600` at `gandalf:~/genmed-prod/.accounts.txt`).

---

## 8. Automated Testing & CI/CD (`149` Tests)

GitHub Actions workflow: [.github/workflows/ci.yml](./.github/workflows/ci.yml) runs automatically on every push/PR to `main` across `ubuntu-latest` and `macos-15-intel`.

| Suite | Count | Key Coverage | Local Command |
| :--- | :---: | :--- | :--- |
| **Backend Pytest** ([test_backend.py](./backend/tests/test_backend.py)) | **13** | Auth/cookies/refresh/reset/delete, proxy-safe rate limits, Cloud Sync LWW & tombstones, Stripe/RevenueCat HMAC webhooks, HTTP `402` paywall gate, Landing/Legal CSP, Dual-LLM automatic failover, Admin RBAC | `cd sprints/backend && .venv/bin/python -m pytest -v` |
| **Web Node + Mini-DOM** ([web/tests/](./web/tests)) | **57** | Domain scoring/SM-2/Leitner/Mistake-DNA/Cutoffs, Backup iOS interop, Content v2 + HTTP `402` unlock, Routes, Cloud Sync, interactive `runnerView`/`resultsView`/`cutoffsView`/`upgradeView`/`homeView`/`accountView` | `cd sprints/web && /opt/homebrew/bin/node --test tests/*.test.mjs` |
| **iOS Swift Testing** ([GenMedTests/](./ios/GenMedTests)) | **79** | Domain logic, Backup interop, Format v2 ContentStore, `TestRunnerModel`, `ProgressStats`/`TestPool`, `Analytics` (Specialty/MistakeDNA/Countdown/DailyGoal), `CommunityAPI`/`CommunityService` + Cloud Sync & Reset, `StoreKitManager` | `cd sprints/ios && xcodebuild -project GenMed.xcodeproj -scheme GenMed -destination 'platform=iOS Simulator,name=iPhone 18 Pro' CODE_SIGNING_ALLOWED=NO test` |
| **Legal-Scrub CI Gate** ([check_legal_scrub.py](./factory/check_legal_scrub.py)) | `12,310` Qs | `0` forbidden keys, `0` verbatim ≥16-word spans, valid printed pages across `39` chapters | `python3 sprints/factory/check_legal_scrub.py sprints/content-v2` |
| **iOS ARM64 Release Archive** | Device build | Validates `generic/platform=iOS` Release archive (`-validate-for-store`) | `cd sprints/ios && xcodebuild -project GenMed.xcodeproj -scheme GenMed -configuration Release -destination 'generic/platform=iOS' CODE_SIGNING_ALLOWED=NO archive` |

---

## 9. Final Pre-Launch Go-Live Checklist

> [!TIP]
> For App Store Connect screenshots, review notes, and signing steps, see [APP_STORE_LAUNCH_CHECKLIST.md](./APP_STORE_LAUNCH_CHECKLIST.md). For full sprint-by-sprint history, see [SPRINT_LOG.md](./SPRINT_LOG.md).

1. **Legal Entity Details:** Replace `[Denumire SRL/PFA · CUI · Reg. Com. · Sediu]` placeholders in [landing.html](./backend/app/static_pages/landing.html), [termeni.html](./backend/app/static_pages/termeni.html), and [confidentialitate.html](./backend/app/static_pages/confidentialitate.html).
2. **Domain & HTTPS:** Attach Cloudflare Tunnel (`setup_cloudflared.sh`) or Caddy DNS (`enable_https.sh`) to `genmed.ro` and set `COOKIE_SECURE=true` in `gandalf:~/genmed-prod/backend/.env`.
3. **Production Keys & Paywall:** Populate `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `REVENUECAT_WEBHOOK_SECRET`, `RESEND_API_KEY`, `LLM_FALLBACK_*`, and flip `ENFORCE_CONTENT_PAYWALL=true` when opening paid subscriptions.
4. **App Store Connect & TestFlight:** Create `genmed_pro_season` (non-consumable / non-renewing) and `genmed_pro_monthly` (auto-renewable) IAPs, add `DEVELOPMENT_TEAM` to `ios/Config/Local.xcconfig`, archive in Xcode Organizer, and submit using `reviewer@genmed.ro` (already seeded with Pro access on `gandalf`).
