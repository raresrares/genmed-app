# Rezidențiat: practice app

A local web app for residency-exam practice over our dataset: 3,807 synthetic questions, each with an explanation and evidence quotes, plus the 6,319 book paragraphs (Kumar, Lawrence, Sinopsis).
It uses only the Python standard library (http.server + SQLite), so there is nothing to install.

```bash
python3 app/server.py
```

Open http://localhost:8790 and create an account. Accounts, answers, notes, flashcards and your own questions live in `app/app.db`.

## Features

| Feature | Where | How it works |
|---|---|---|
| Custom exam simulations | Simulare examen | Pick chapters (or whole books); N questions (default 200) drawn only from them; 4-hour timer scaled to N; residency scoring (single answer 4 points, multiple 1 point per option, 0 if fewer than 2 or more than 4 marked). Can include your own and community questions, or only unseen ones. |
| Repeat wrong questions | Grile greșite | A question stays in the pool while your **last** answer to it was wrong. Filter by chapter; optionally include everything ever answered wrong. Every finished test also has "Reia greșelile". |
| Real-time correction | toggle on every test | After each question: right/wrong, points, correct letters, explanation, evidence quote under each option, and the source paragraph with the quotes highlighted. |
| Randomisation | toggles on every test | Shuffles question order and option order (A–E are remapped per question and scored correctly). Without shuffling, single-answer questions come first, then multiple-answer, as in the exam. |
| Page-range tests | Interval de pagini | Chapter + pages from–to: test only on questions generated from those pages, fill-in-the-blanks from them, or re-read the paragraphs. |
| Notes | Notițe | Notes with tags and search. Select any book text in the app to save it as a note or a flashcard; "+ Notiță" under every explanation. |
| Own questions, private or shared | Grilele mele, Comunitate | 5 options, 1–4 correct, optional explanation and chapter. Shared questions are visible to every account on this server and can be included in simulations. |
| Flashcards | Flashcarduri | Decks and cards with SM-2 spaced repetition (Again/Hard/Good/Easy, keys 1–4). Cards can be created from questions, notes, selected text and missed recall ideas. |
| Detailed explanations | every question | The explanation and per-option evidence quotes written when the question was generated from the book, plus the full source paragraph (book, chapter, page, section). |
| Chapter summaries | Rezumate | Chapter synthesis, key points, and 1–5 points per section. AI generated (see below). |
| Mindmaps | Mindmaps | Centre, branches, nodes and details, drawn as an interactive SVG (drag, zoom, collapse branches, download). AI generated; until then a provisional map built from section titles. |
| AI-evaluated active recall | Active recall | Pick a section (or a random one), write from memory, get a score, which key ideas were covered, partly covered or missing, contradictions, missed key terms, and the original text. |
| Fill in the blanks | Fill in the blanks | Key sentences from the book with medical terms blanked. Accents and one typo are tolerated. |

## AI content (local models only)

Nothing is sent to an external API.

- **Summaries, mindmaps, key ideas, blanks:** `synth/s10_study_content.py` runs on the cluster with Qwen3.6-27B (vLLM) and writes `export/study_content.json`. Copy that file to `app/data/study_content.json` and restart the server. Blank sentences and terms are kept only if they appear word for word in the paragraph.
- **Active recall grading:**
  - With `LLM_URL` set to an OpenAI-compatible endpoint of a local model, the model grades each answer: idea coverage, contradictions with the text, score and feedback. To serve Qwen3.6-27B on the cluster, use `app/llm_server.sbatch` and an SSH tunnel; the steps are in that file.
  - Without `LLM_URL`, a built-in matcher checks each key idea against your answer by its key terms, ignoring accents and word endings. It cannot tell whether what you wrote is correct, and the app says so.
- **Without the generated file:**
  - Summaries show as "not generated".
  - Mindmaps fall back to section titles.
  - Recall uses the paragraph's own sentences as the ideas.
  - Blanks use the most specific words of each sentence.

## Files

- `server.py`: API, scoring, SM-2, recall graders, blanks.
- `static/`: single-page front end, in Romanian.
- `data/explanations.json`: per-question explanation and evidence, cached from `question-review.html` on the first run.
- `data/study_content.json`: the AI-generated study content, when present.

## genMed web

The browser version of the iOS app is served at http://localhost:8790/genmed/, from `web/` and the iOS content bundle. See `web/README.md`. It shares accounts and shared questions with this app; everything else it saves stays in the browser.

## Server for the iOS app (genMed)

The same server is the community backend of the iOS app in `ios/`:
- **`GET /health`:** status, number of questions and chapters, and whether study content is loaded.
- **Native sign-in:** `POST /api/login` and `/api/register` with `"client": "native"` return a token in the body (no cookie). The app sends it as `Authorization: Bearer <token>`. `POST /api/logout` revokes it. The web app keeps using its HttpOnly cookie.
- **Protections:**
  - every input field is validated (wrong JSON types get a 400, bodies over 1 MB get a 413);
  - new accounts need passwords of at least 8 characters;
  - sessions expire after 365 days;
  - rate limits apply: `RATE_AUTH_PER_MIN` (default 10 login/register attempts per IP) and `RATE_WRITES_PER_MIN` (default 120 writes per user), answered with 429 and `Retry-After`.
- **`APP_DB`:** chooses the SQLite file, for example a separate database for a test or staging instance.

Tests: run `python3 -m unittest discover -s app/tests`. They cover this API and the `/genmed/` routes, and use invented fixture data in `tests/fixtures/`, never the real dataset.
