# `genMed` — Sprint 0 & Sprint 1 Build Summary

All work was isolated under `/Users/rares/main/residency/sprints/` (`residency-synth-rag` and `/Users/rares/main/docs` were kept strictly read-only).

## Completed Deliverables

### Sprint 0 — Legal Scrub, Official Printed Pages & Content Format v2
- **Official Printed Page Mapping** (`factory/extract_page_map.py`, `factory/book_page_map.json`, `factory/canonical_chapters.json`):
  - Extracted real printed textbook page numbers across all **39 chapter PDFs (874 pages)** from `/Users/rares/main/docs/Cărți rezi pe capitole/` and verified against `tematica-rezidentiat-nov-2026.pdf` (including non-contiguous subchapter jumps such as Kumar Hematologie p. 327–336, 352–355 and Cardiologie p. 1045–1048, 1051–1127).
  - Canonicalized all 39 chapter titles (fixed truncated Cap. 37, legacy cedilla diacritics `ş/ţ` → `ș/ț`, and OCR garbage headings).
- **Content Format v2 Compiler** (`factory/build_content_v2.py` → `content-v2/` + mirrored to `ios/GenMed/Resources/Content/`):
  - **5,031 legal-scrubbed questions** (`1,239 CS`, `3,792 CM`), including **1,483 multi-hop questions** from `ms_v2.json` with post-shuffle per-option rationale alignment (`optionRationales[5]`), 10-second objectives, and AMBOSS-style hints.
  - **167 VLM Table/Cutoff Speed Drills** extracted from `export/mm_chunks.jsonl` + Romanian 950-pt Specialty × University Center cutoffs (`factory/cutoffs_ro.json` → `content-cutoffs.json`).
  - Split question bank into **39 lazy-loaded per-chapter JSON files** (`content-questions-<cid>.json`).
  - Stripped **all 6,319 verbatim textbook paragraphs**, `ReaderView` / `Citește manualul`, `/api/paragraphs` (now returns HTTP `410`), raw `evidence` quotes, verbatim cloze sentences, and raw book snippets from `/api/chat` and `/api/recall/grade`.
- **Automated Legal-Scrub CI Gate** (`factory/check_legal_scrub.py`):
  - Verified **0 forbidden keys**, **0 verbatim ≥16-word spans** against all 6,319 source paragraphs, **5,031 well-formed questions**, and **39 chapters with official printed pages**.
- **App Store Compliance Fixes**:
  - Disabled unmoderated Community UGC for v1.0 (`AM_FEATURE_COMMUNITY = NO` in `ios/Config/Shared.xcconfig`, hidden in Web).
  - Implemented `DELETE /api/account` + in-app Account Deletion UI on both Web and iOS (Apple Guideline 5.1.1(v) / GDPR).
  - Added `POST /api/reports` + 1-tap **"Raportează eroare"** modal on every question (Web + iOS).
  - Fixed proxy-safe IP rate limiting (`TRUST_PROXY=1` + `CF-Connecting-IP` / `X-Forwarded-For`) and removed raw Python traceback leaks on HTTP 500 in `app/server.py`.

### Sprint 1 — AMBOSS × UWorld UX & Full Web ↔ iOS 1:1 Parity
- **Official 950-Point Exam Engine** (`web/js/domain.js`, `ios/GenMed/Domain/TestBuilder.swift`): Enforces exact **50 CS (4 pts) + 150 CM (5 pts) = 200 questions (950 max points)** in `exam` mode.
- **UWorld + AMBOSS Question Runner** (`web/js/views/{runner,question-ui}.js`, `ios/GenMed/Features/Tests/{TestRunnerView,QuestionViews}.swift`):
  - Option Strike-Through (`—` button / right-click on Web, strikethrough button on iOS).
  - AMBOSS **"Indiciu"** toggle + Web **"Evidențiază capcane"** (highlights negations and numeric thresholds).
  - UWorld explanation layout: **Obiectiv de 10 secunde**, per-option `A–E` rationales, official printed book page badge, clickable **AMBOSS Concept Card** bottom-sheet, and contextual **UAsk AI chips**.
- **Book-Companion Mode (*Cu cartea pe birou*)**: Replaced textbook reader on both Web (`/companion/:id`) and iOS (`BookCompanionView`) with printed-page-range selectors, Exam-Yield badges, highlight tips, Concept Cards, and page-targeted drills.
- **Cifre, Doze & Tabele Speed Trainer**: Live on both Web (`/cifre`) and iOS (`CutoffsTrainerView`).
- **Specialty × Center Cutoff Predictor (*"Unde intri azi?"*)**: Live on both Web (`results.js`) and iOS (`TestResultsView.swift`).
- **Mistake-DNA Analytics** (`domain.js`, `home.js`, `results.js`): Classifies CM over-selection, CM under-selection, negation traps, numeric traps, and top ROI weak chapters.
- **Native iOS Parity & Web Fixes**:
  - Shipped **UAsk AI & Global Search (`AssistantView`)** and **1-click Chapter Flashcard Deck Generation** natively on iOS.
  - Fixed `localQuestionSearch` bug in `web/js/views/assistant.js` (`q.chapter` / `q.stem`).
  - Added **Anki `.tsv` export** in Web Settings and **PWA Service Worker** (`web/sw.js`).
  - Relabeled offline recall stem matcher honestly (*"Verificare termeni cheie (offline)"*).

## Running Locally

```bash
# 1. Start the local legal-scrubbed backend + Web PWA (connect vLLM via SSH tunnel to fep.grid.pub.ro)
LLM_URL=http://127.0.0.1:8000/v1 /opt/homebrew/bin/python3 /Users/rares/main/residency/sprints/app/server.py
# Open http://localhost:8790/genmed/

# 2. Re-run Legal-Scrub CI Gate + Web Unit Tests
/opt/homebrew/bin/python3 /Users/rares/main/residency/sprints/factory/check_legal_scrub.py
/opt/homebrew/bin/node --test /Users/rares/main/residency/sprints/web/tests/*.test.mjs
```

## Ready for Sprint 2
- Production **FastAPI + PostgreSQL + Redis** backend + incremental Web ↔ iOS Cloud Sync deployable to **`narsil`** (4 vCPU, 5.7 GB RAM, 162 GB free disk) with Caddy HTTPS + vLLM tunnel to `rares.stanca@fep.grid.pub.ro`.
- StoreKit 2 (RevenueCat) + Stripe / Oblio e-Factura entitlements.


---

## Sprint 2 — Production Backend (FastAPI + Postgres + Redis), Cloud Sync, Billing & `narsil` Deploy Stack

### Completed Deliverables
- **Modular FastAPI Service** (`backend/app/`):
  - `config.py`, `db.py`, `models.py` (SQLAlchemy 2.0 ORM supporting PostgreSQL in prod & SQLite in dev/tests: `User`, `RefreshToken`, `PasswordResetToken`, `Entitlement`, `SyncRecord`, `QuestionReport`, `InvoiceLog`).
  - `security.py`: Argon2id password hashing, JWT access tokens + rotating refresh tokens, HttpOnly `Secure` `SameSite=Lax` web cookies, proxy-safe IP extractor (`CF-Connecting-IP` / `X-Forwarded-For` behind Caddy/Cloudflare), Redis sliding-window rate limiter + daily AI quota counter + response cache (with in-memory dev/test fallback).
  - `routers/auth.py`: Register/Login (username or email), rotating JWT refresh, Forgot/Reset Password, and Apple Guideline 5.1.1(v) / GDPR **`DELETE /api/v1/account`** full cascade deletion (plus backward-compatible `/api/*` aliases).
  - `routers/sync.py`: **`POST /api/v1/sync`** cursor-based bi-directional delta sync between Web IndexedDB and iOS SwiftData (append-only for `answers/events/recall/cloze`, LWW `updated_at` for `notes/cards/decks/tests/questions`).
  - `rag.py` & `routers/ai.py`: Server-side syllabus-locked BM25 RAG + pluggable OpenAI-compatible `LLMRouter` (pointed to vLLM on `rares.stanca@fep.grid.pub.ro`), Redis 7-day response cache for repeated `UAsk` queries, per-tier daily AI quotas (`5/day` Free, `80/day` Pro), **0 raw textbook snippets** returned to clients.
  - `routers/content.py`: Gated Content v2 delivery (`/genmed/content/*`, `/api/v1/content/*`), HTTP `410 Gone` on `/api/paragraphs`, `POST /api/v1/reports` + Admin report triage (`GET/PATCH /api/v1/admin/reports`).
  - `routers/billing.py`: Dynamic **Countdown Season Pass** pricing (`GET /api/v1/billing/pricing`), Stripe Checkout with mandatory **OUG 34/2014 Art. 16 lit. m** digital withdrawal waiver, HMAC-verified Stripe webhook + idempotent Oblio e-Factura log, and **RevenueCat** iOS StoreKit 2 entitlement sync webhook.
- **Client Wiring**:
  - Web `community.js` + `settings.js`: wired `syncCloudProgress()` (`POST /api/v1/sync`) + live Free/Pro tier display.
  - iOS `CommunityAPI.swift` + `ios/Config/Release.xcconfig`: wired `syncDelta()` + `EntitlementInfo` + production `COMMUNITY_BASE_URL = https://api.genmed.ro`.
- **`narsil` Production Deployment Stack** (`backend/`):
  - `Dockerfile`, `docker-compose.yml` (`postgres:16-alpine` + `redis:7-alpine` + `api` + `caddy:2-alpine` auto-HTTPS), `Caddyfile`, `.env.example`, `deploy/vllm_tunnel.service` (persistent `autossh` tunnel to `rares.stanca@fep.grid.pub.ro`), and `deploy/setup_narsil.sh`.

### Running the Production FastAPI Backend Locally

```bash
cd /Users/rares/main/residency/sprints/backend
.venv/bin/uvicorn app.main:app --host 127.0.0.1 --port 8791 --reload
# Open http://localhost:8791/genmed/  |  Swagger docs: http://localhost:8791/docs
```
