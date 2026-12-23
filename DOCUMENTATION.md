# `residency-synth-rag` & `genMed` — Technical Documentation

> **Notice on content rights:** The dataset derived from the Romanian medical residency textbooks (*Kumar & Clark*, *Lawrence*, *Sinopsis de medicină*) is for personal and academic research use only. Public redistribution requires permission from the respective rights holders.

---

## 1. Overview

`residency-synth-rag` combines an end-to-end **medical RAG & synthetic MCQ research pipeline** with a **multi-platform residency exam practice suite (`genMed`)**:

1. **Cluster Research & Generation Pipeline (`synth/`)** — Runs on an NVIDIA H100 SLURM cluster using local open-weight models only (vLLM + PyMuPDF + SentenceTransformers). Extracts 6,319 paragraphs from 39 chapter PDFs, generates and cross-family-validates 3,807 single-paragraph MCQs, builds multi-hop bridge MCQs (`s11_multihop.py`), benchmarks 17 model runs × 16 RAG conditions + 14 prompt variants + GEPA + J-lens interpretability, and generates AI study content (`s10_study_content.py`).
2. **Backend & Legacy Web App (`app/`)** — Zero-dependency Python (`ThreadingHTTPServer` + SQLite WAL) providing the REST API (`/api/*`), built-in BM25 search (`/api/search`), cited RAG Q&A (`/api/chat`), optional local LLM active-recall grading, the legacy web app (`/`), and serving `genMed web` (`/genmed/`).
3. **`genMed Web` (`web/`)** — Clean-room browser mirror of the iOS app: vanilla HTML/CSS/ES modules, zero build step, strict CSP, IndexedDB persistence, and 1:1 domain parity with iOS.
4. **`genMed iOS` (`ios/GenMed/`)** — Native SwiftUI + SwiftData app for iPhone and iPad (iOS 17+), offline-first with bundled read-only content, optional community sync, Keychain auth, MetricKit diagnostics, and Apple `FoundationModels` on-device recall grading (iOS 26+).

---

## 2. System Architecture

```mermaid
flowchart TD
    subgraph HPC["Cluster Pipeline (synth/ · H100 · SLURM · vLLM)"]
        PDF["39 Chapter PDFs (874 pages)\nKumar 16 · Lawrence 17 · Sinopsis 6"]
        S01["s01_extract.py\nPyMuPDF -> 6,319 paragraphs"]
        S01B["s01b_extract_multimodal.py\nRender PNGs -> VLM tables/figures"]
        S02["s02_generate.py\nQwen3.8-27B -> 4,216 raw MCQs"]
        S03["s03_validate.py\nMedGemma-27B judge -> 3,807 kept"]
        RAG["rag.py + rag_multimodal.py\nBM25 + Dense + ColQwen2 RRF"]
        S10["s10_study_content.py\nSummaries, mindmaps, ideas, clozes"]
        S11["s11_multihop.py\nTwo-paragraph bridge MCQs"]
        PDF --> S01
        PDF --> S01B
        S01 --> S02 --> S03
        S01 --> RAG
        S01B --> RAG
        S01 --> S10
        S01 --> S11
    end

    subgraph DATA["Exported Artifacts"]
        EXP["export/\nparagraphs.jsonl · synthetic_questions.jsonl"]
        SC["app/data/\nstudy_content.json · explanations.json"]
        BUNDLE["ios/GenMed/Resources/Content/\ncontent-*.json (~20 MB)"]
        S03 --> EXP
        S10 --> SC
        EXP --> BUNDLE
        SC --> BUNDLE
    end

    subgraph CLIENTS["Backend & Clients"]
        SRV["app/server.py\nPython stdlib HTTP + SQLite WAL\n/api/search · /api/chat · /api/*"]
        LEG["Legacy Web SPA (/)\napp/static/"]
        WEB["genMed Web (/genmed/)\nweb/ · IndexedDB"]
        IOS["genMed iOS\nSwiftUI · SwiftData"]
        EXP --> SRV
        SC --> SRV
        SRV --> LEG
        SRV --> WEB
        BUNDLE --> WEB
        BUNDLE --> IOS
        SRV -. "Community Sync + LLM Chat/Recall" .-> IOS
    end
```

---

## 3. Repository Layout

| Directory / File | Purpose |
|---|---|
| `synth/` | HPC pipeline: PDF extraction (`s01_extract.py`, `s01b_extract_multimodal.py`), MCQ generation (`s02_generate.py`), validation (`s03_validate.py`), HyDE (`s03b_hyde.py`), retrieval (`rag.py`, `rag_multimodal.py`, `s04_retrieval.py`), answering (`s05_rag_answer.py`), real-exam linking (`s06_link_real.py`), prompt sensitivity (`s07_prompt_sens.py`), error analysis (`s08_errors.py`), GEPA (`s09_gepa.py`), study content (`s10_study_content.py`), multi-hop MCQs (`s11_multihop.py`), J-lens (`jlens_fit.py`, `jlens_compare.py`). |
| `app/` | Python backend (`server.py`), SQLite DB (`app.db`), cached explanations & study content (`data/`), legacy SPA (`static/`), SLURM vLLM server script (`llm_server.sbatch`), and HTTP test suite (`tests/test_server.py`). |
| `web/` | `genMed web` browser app: `index.html`, `css/genmed.css`, `js/domain.js` (pure domain logic), `js/db.js` (IndexedDB), `js/backup.js` (iOS-compatible JSON export/import), `js/community.js`, `js/views/*`, and Node unit tests (`tests/*.test.mjs`). |
| `ios/` | Native SwiftUI Xcode project (`GenMed.xcodeproj`), source (`GenMed/`), unit tests (`GenMedTests/`), build/CI scripts (`tools/build_content.py`, `tools/ci.sh`). |
| `export/` | Exported dataset (`paragraphs.jsonl`, `synthetic_questions.jsonl`, CSV equivalents). |
| `results/` | Raw benchmark outputs (`retrieval.csv`, `retrieval_real.csv`, `rag_answer_summary.csv`, `real_linking.json`, `validation_stats.json`, `prompt_sensitivity.*`, `error_summary.csv`). |
| `*.html` | Interactive evaluation reports (`residency-report.html`, `synth-report.html`, `rag-methods.html`, `question-review.html`). |

---

## 4. Shared Domain Rules

Implemented identically across `app/server.py`, `web/js/domain.js`, and `ios/GenMed/Domain/*.swift` (verified by cross-platform unit tests):

- **Residency Exam Scoring:**
  - **CS (single correct answer):** `4` points if exact match, `0` otherwise.
  - **CM (2–4 correct answers):** `1` point per option judged correctly (out of 5), **`0` points** if fewer than 2 or more than 4 options are selected.
- **Exam Timer:** Scaled linearly from the real exam (`4 hours × N / 200`).
- **Flashcards (SM-2):** 4 grades (`0=Din nou`, `1=Greu`, `2=Bine`, `3=Ușor`), initial ease `2.5`, minimum `1.3`; lapses reset `reps = 0` and re-queue in 10 minutes.
- **Wrong-Question Scheduling:**
  - `web/` & `ios/`: 4-box Leitner schedule (`0, 1, 3, 7` days); retired after 3 consecutive exact answers.
  - `app/server.py` (legacy): pool of questions whose most recent (or any) answer was wrong.
- **Fill-in-the-Blanks (Cloze):** Case- and diacritic-folded comparison; 1 edit tolerated for terms of ≥ 6 characters.
- **Active Recall Grading:**
  1. Local OpenAI-compatible vLLM endpoint (`LLM_URL`) with JSON-schema structured output (`covered` / `partial` / `missing` + `errors` contradictions).
  2. Apple `FoundationModels` on-device (iOS 26+, when `ro_RO` is supported).
  3. Built-in IDF-weighted 6-character stem coverage matcher (coverage only; cannot detect factual contradictions).

---

## 5. Backend REST API (`app/server.py`)

### Environment Variables

| Variable | Default | Description |
|---|---|---|
| `PORT` | `8790` | Local TCP port (`127.0.0.1`). |
| `APP_DATA` | `../export` | Directory containing `paragraphs.jsonl` and `synthetic_questions.jsonl` (and optional `mm_chunks.jsonl`). |
| `APP_DB` | `app/app.db` | SQLite database path (WAL mode). |
| `GENMED_WEB` | `../web` | Static directory served at `/genmed/`. |
| `GENMED_CONTENT` | `../ios/GenMed/Resources/Content` | JSON content bundle served at `/genmed/content/`. |
| `LLM_URL` | `""` | Optional local OpenAI-compatible vLLM URL (e.g., `http://localhost:8000/v1`) for `/api/recall/grade` and `/api/chat`. |
| `LLM_MODEL` | auto | Model ID queried from `LLM_URL/models` if unset. |
| `RATE_AUTH_PER_MIN` | `10` | Per-IP login/register rate limit. |
| `RATE_WRITES_PER_MIN` | `120` | Per-user write rate limit. |

### Endpoints

- **Health & Auth:**
  - `GET /health` — Server status, question/chapter counts, study content status.
  - `POST /api/register`, `POST /api/login` — Web sets HttpOnly `sid` cookie; `"client": "native"` returns a `Bearer` token.
  - `POST /api/logout`, `GET /api/me`.
- **Search & Cited RAG Chat:**
  - `GET /api/search?q=<query>&kind=all|paragraphs|questions&cid=<chapter>&limit=10` — Built-in BM25Okapi search across all textbook paragraphs, multimodal table/figure chunks (if loaded), and questions.
  - `POST /api/chat` — Body: `{"question": "...", "mode": "academic"|"simplified", "cid": "", "k": 5, "use_llm": true}`. Retrieves top-`k` passages with BM25, generates a strictly grounded Romanian answer with inline `[1]`–`[k]` citations via `LLM_URL` (or falls back to an extractive cited summary if `LLM_URL` is unset), and returns full source citations (`book`, `chapter`, `heading`, `page`, `pid`, `snippet`).
- **Catalog & Reading:** `GET /api/catalog`, `GET /api/paragraphs?cid=&from=&to=`, `GET /api/chapter/:cid`.
- **Tests & Stats:** `POST /api/tests`, `GET /api/tests`, `GET /api/tests/:tid`, `POST /api/tests/:tid/answer`, `POST /api/tests/:tid/finish`, `DELETE /api/tests/:tid`, `GET /api/questions/:qid/explain`, `GET /api/wrong`, `GET /api/stats`.
- **Notes & Community:** `GET/POST/PUT/DELETE /api/notes`, `GET/POST/PUT/DELETE /api/myquestions`, `GET /api/community`.
- **Flashcards, Recall & Cloze:** `GET/POST/PUT/DELETE /api/decks`, `GET /api/decks/:did/cards`, `GET /api/decks/:did/study`, `POST/PUT/DELETE /api/cards`, `POST /api/cards/:cid/review`, `GET /api/recall/item`, `GET /api/recall/sections`, `POST /api/recall/grade`, `GET /api/recall/history`, `GET /api/cloze`, `POST /api/cloze/result`.

---

## 6. Research Benchmark Summary (`residency-report.html`)

- **Corpus:** 39 chapter PDFs (874 pages) → 6,319 paragraphs → 3,807 validated synthetic MCQs.
- **Real-exam coverage:** 725/800 real questions fully supported by text paragraphs, 71 partially supported, 4 unsupported (75/800 = 9.4% gap).
- **RAG accuracy lift:** Best retrieval improves real-exam exact-match accuracy by **+17 to +41 points** across 17 model runs. **Qwen3.6-27B** reaches **92%** open-book (vs 74% closed-book).
- **Best text retrievers (real exam):** `hybrid_section` (R@1 = 88.1%, R@10 = 99.5%), `hybrid_para_hyde` (R@1 = 87.9%, R@10 = 99.6%), `hybrid_para_ctx` (R@10 = 99.75%).
- **Prompt sensitivity & GEPA:** Equivalent rewordings swing accuracy by 2–18 points (20–42% flip rate); GEPA prompts tuned on synthetic data transfer **≈ 0 pts** to the real exam.

---

## 7. Multimodal RAG Pipeline (`synth/s01b_extract_multimodal.py` & `synth/rag_multimodal.py`)

The 39 scanned PDFs contain **565 pages referencing figures** and **140+ pages referencing tables**, stored with MRC-layered scan compression (so naive `page.get_images()` returns broken scan masks). The multimodal pipeline solves this in two stages on the H100 cluster:

```bash
# 1. Render all 874 pages to 180-DPI PNGs (CPU, ~1 min)
python synth/s01b_extract_multimodal.py render --dpi 180

# 2. Extract Markdown tables, cropped figures + Romanian descriptions via local VLM (GPU)
./synth/submit.sh --job-name=mm_parse synth/job.sbatch \
  "s01b_extract_multimodal.py parse --model gemma3-27b" \
  "s01b_extract_multimodal.py export"

# 3. Embed page images with ColQwen2 and evaluate Tri-Modal RRF (BM25 + bge-m3 + ColQwen2)
./synth/submit.sh --job-name=mm_rag synth/job.sbatch \
  "rag_multimodal.py embed" \
  "rag_multimodal.py eval"
```

---

## 8. Running & Testing

```bash
# Start backend (legacy SPA at /, genMed web at /genmed/)
python3 app/server.py

# Build genMed content bundle for web & iOS
python3 ios/tools/build_content.py

# Run backend tests
python3 -m unittest discover -s app/tests -v

# Run genMed web tests (Node 22.7+)
node --test web/tests/*.test.mjs

# Run full CI suite (server + web + iOS XCTests + Release build)
ios/tools/ci.sh
```
