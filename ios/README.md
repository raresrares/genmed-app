# genMed: iOS app for residency-exam preparation

A native SwiftUI app for iPhone and iPad (iOS 17+), built on the same dataset as the web app in `app/`: 3,807 questions with explanations and the quotes they rest on, the three manuals (6,319 paragraphs) and the AI study content (summaries, mindmaps, key ideas, blanks). The UI is in Romanian. Everything works offline. The only network feature, the question-sharing community, is optional.

> **Before publishing anywhere:** the app bundle contains text from the manuals (Kumar & Clark, Lawrence, Sinopsis) and questions derived from them. Distributing it, on the App Store or through TestFlight to other people, needs the rights to that text. See "Limits".

## Features

| Feature | Where in the app |
|---|---|
| Custom exam simulations | Grile › Simulare de examen: chapters you covered, N questions (default 200), 4 h per 200 questions, single-answer (CS) questions first, residency scoring (CS 4 p; CM 1 p per option, 0 if fewer than 2 or more than 4 marked) |
| Smart repeat of wrong questions | Grile › Repetă grilele greșite: a Leitner schedule; a wrong question comes back after 1, 3 and 7 days and retires after 3 correct answers in a row |
| Real-time correction | "Corectură după fiecare grilă": right/wrong, points, explanation, the manual's quote for every option, source passage |
| Randomisation | question order and option order (A–E remapped per question, scored correctly) |
| Page-range tests | Grile › Test pe interval de pagini, or "Test pe aceste pagini" under the manual reader |
| Notes | Studiu › Notițe; or select any text from the manual › "Notiță" (keeps the source) |
| Own questions, private or shared | Grile › Grilele mele (private ones stay on the device) · Grile › Comunitate |
| Flashcards | Flashcarduri: decks, SM-2 repetition (Din nou / Greu / Bine / Ușor) with flip animation and haptics; select text › "Flashcard"; "Flashcard" under every explanation |
| Detailed explanations | under every question, with "Sursa" opening the paragraph |
| Chapter summaries | Studiu › chapter › Rezumatul capitolului (AI, labelled) |
| Mindmaps | Studiu › chapter › Mindmap: pinch or button zoom, fold branches, outline view, share as image |
| AI-evaluated active recall | Studiu › Active recall: key-idea grading on the device (always); Apple's on-device model (iOS 26+, when it supports Romanian); or the community server's local model |
| Fill in the blanks | Studiu › Fill in the blanks: accents and one typo tolerated |

Compliance (App Store guidelines 1.4.1, 5.1.1, 2.1):
- **Disclaimer:** a medical disclaimer must be accepted at first launch. It stays available under Setări › Avertisment medical.
- **Citations:** every question, summary, mindmap and flashcard made from the manual cites its source (book, chapter, page, quote). See Setări › Referințe și surse.
- **Privacy:** in-app privacy policy, a privacy manifest (`PrivacyInfo.xcprivacy`), no tracking and no third-party SDKs.
- **No placeholder content:** the app is populated with the real dataset.

## Build and run

Requires Xcode 27 or newer, plus the dataset in `export/` and `app/data/`. Neither is committed: they contain the book text.

```bash
python3 ios/tools/build_content.py
```

```bash
python3 ios/tools/generate_project.py
```

```bash
open ios/GenMed.xcodeproj
```

- `build_content.py` writes `GenMed/Resources/Content/` (about 20 MB). It reuses `app/server.py`'s processing, so both apps show the same content.
- `generate_project.py` is only needed after changing targets or build settings. Source files are picked up automatically (folder-synchronized groups).
- Run the `GenMed` scheme on an iPhone or iPad simulator.

### Install on your own iPhone

A free Apple ID is enough. The app then stays valid for 7 days; after that, install it again (your progress is kept).

1. Put your signing team in `Config/Local.xcconfig` (not committed; `Shared.xcconfig` includes it): `DEVELOPMENT_TEAM = <team id>`. Find the id in Xcode › Settings › Accounts, or in your Apple Development certificate. If the bundle id `ro.genmed.app` is taken, add `PRODUCT_BUNDLE_IDENTIFIER = <your own id>` there too.
2. Connect the iPhone by cable, unlock it and tap **Trust**. Turn on **Settings › Privacy & Security › Developer Mode** (it appears after the first connection to Xcode) and let the phone restart.
3. Build, sign and install:

```bash
xcodebuild -project ios/GenMed.xcodeproj -scheme GenMed -configuration Release -destination 'generic/platform=iOS' -derivedDataPath build/device -allowProvisioningUpdates build
```

```bash
xcrun devicectl device install app --device <iPhone UDID> build/device/Build/Products/Release-iphoneos/GenMed.app
```

   `xcrun devicectl list devices` shows the UDID. Or simply pick the iPhone in Xcode and press Run.
   If `devicectl` fails with "The tunnel connection failed", install over the older USB channel instead (tested on 2026-12-22 with ios-deploy 1.12.2 and iOS 27.2):

```bash
ios-deploy --id <iPhone UDID> --no-wifi --bundle build/device/Build/Products/Release-iphoneos/GenMed.app
```
4. With a free account, the first launch asks you to trust the developer under **Settings › General › VPN & Device Management**.

The community server only listens on this Mac (127.0.0.1), so signing in and sharing don't work from the phone yet; everything else works offline.

### Environments and configuration

| Configuration | xcconfig | Community server |
|---|---|---|
| Debug | `Config/Debug.xcconfig` | `http://localhost:8790` (the local `app/server.py`) |
| Staging | `Config/Staging.xcconfig` | set `COMMUNITY_BASE_URL` before archiving; separate bundle id `ro.genmed.app.staging` |
| Release | `Config/Release.xcconfig` | empty by default: the app works offline and students can enter a server under Setări |

- **Feature flags** (`AM_FEATURE_COMMUNITY`, `AM_FEATURE_ON_DEVICE_AI`) live in `Config/Shared.xcconfig` and are read by `FeatureFlags`.
- **No secrets** are in the project. Each user's session token is kept in the Keychain.
- **Server address:** HTTPS is required, except for `localhost` and `.local` hosts.

## Test

```bash
ios/tools/ci.sh
```

The same script runs in CI (`.github/workflows/genmed-ci.yml`). It runs:
- **Server tests** (`app/tests/`, 21): health, native tokens, community round trip, wrong credentials, invalid JSON, oversized bodies, wrong field types, expired and revoked tokens, rate limits, and the genMed web routes. They use invented fixture data, not the dataset.
- **Web app tests** (`web/tests/`, 32, Node 22.7 or newer): the same learning logic and expected values as the iOS tests, content loading, backups, community sync.
- **iOS unit tests** (`GenMedTests/`, 56):
  - scoring, blanks, SM-2, the wrong-question schedule;
  - streaks across time zones, test building, option permutations;
  - grading, with stems checked against `server.py` output;
  - Romanian plurals and number formats;
  - malformed and missing content files, backup export and restore round trip, UTC dates in backups, restoring a backup made by the web app (`web-backup.json`);
  - network failures (offline, timeout, HTTP 401/429/500/502, unexpected JSON).
- **A Release build.**

Verified on 2026-12-21:
- `ci.sh` passed locally.
- The iOS tests passed on iPhone 17 Pro (iOS 26.5) and on iPad Pro 13" (iOS 17.4).
- Both simulators were also used by hand, including community sync between them through a test server.
- The GitHub workflow itself has not run yet, because there is no repository. The runner label and Xcode path may need adjusting on first run.

## Architecture

```
GenMed/
  App/          entry point, disclaimer gate, tab view, typed navigation (Route + Router per tab)
  Theme/        colours (light/dark), type ramp (SF Rounded titles, New York for reading), components, haptics, logo
  Content/      read-only bundled content: Codable models, loader (validates and drops malformed items), citations
  Domain/       pure logic, unit-tested: scoring, SM-2, wrong-question schedule, streak, test builder, recall grader, text folding
  Persistence/  SwiftData models (VersionedSchema V1 + migration plan), backup export/restore, store helpers
  Services/     community API client, sync, Keychain, on-device AI grader, config/feature flags, logging + MetricKit crash reports
  Features/     one folder per area; screens hold no business logic (models: TestRunnerModel, RecallModel, ProgressStats, TestPool)
```

- **Learning content** is read-only JSON in the bundle, loaded off the main thread. Chapter bodies load on first use.
- **User data** (tests, answers, notes, decks, own questions, recall attempts, study events) is stored in SwiftData. Dates are absolute instants (UTC) and are shown in the device's time zone.
- **Schema changes:** add `SchemaV2` and a migration stage in `Persistence/Models.swift`. Never edit V1 in place.
- **Community sync:**
  - Shared questions are pushed: created, updated, or withdrawn when made private or deleted.
  - Other students' questions are pulled into a local cache, so community tests work offline.
  - Failures leave changes queued for the next sync.
- **Diagnostics:**
  - os.Logger, plus a rotating log file in Application Support.
  - MetricKit crash and hang reports are saved locally.
  - Both can be shared from Setări › Diagnostic. Nothing is sent automatically.
- **iPad:** content sits in a centred readable column (820 pt; 720 pt for reading), the dashboard grids widen, and the mindmap uses the full canvas. Portrait and landscape are supported, and hardware-keyboard shortcuts work in tests (A–E, Return) and flashcards (1–4, space).

## Community server

The community uses `app/server.py`, which also serves genMed web (`web/`, the browser version of this app) at `/genmed/`.

Endpoints the app uses:
- `GET /health`
- `POST /api/register|login|logout`, with `"client": "native"`, which returns a bearer token instead of a cookie
- `GET /api/me`
- `GET /api/community`
- `POST|PUT|DELETE /api/myquestions`
- `POST /api/recall/grade`

Server-side protections:
- every field is validated;
- body limit of 1 MB;
- passwords of at least 8 characters (PBKDF2);
- sessions expire after 365 days;
- rate limits of 10 login/register attempts per minute per IP and 120 writes per minute per user (`RATE_AUTH_PER_MIN`, `RATE_WRITES_PER_MIN`);
- no CORS headers, so only same-origin browsers and native clients can call it.

Run it with `PORT`, `APP_DB` and `APP_DATA` (see the top of `server.py`). For production, put it behind HTTPS (a reverse proxy with TLS). It binds to 127.0.0.1.

## Deploy

Not automated yet. It needs:
- an Apple Developer team;
- a decision on the content rights;
- a hosted HTTPS community server, if sharing is wanted.

Then:
1. **Team and bundle id:** set the team in `Config/Local.xcconfig` (for CI, pass `DEVELOPMENT_TEAM=` on the `xcodebuild` command line), the bundle id in `Config/Shared.xcconfig`, and `COMMUNITY_BASE_URL` in `Config/Release.xcconfig` (and in Staging).
2. **Signing secrets:** add an App Store Connect API key and signing certificates as CI secrets.
3. **Upload job:** add a job to the workflow that runs `xcodebuild archive` and `-exportArchive` with `ExportOptions.plist` (method `app-store-connect`) and uploads to TestFlight.
4. **App Store Connect:**
   - Fill in the App Privacy section to match `PrivacyInfo.xcprivacy`. User content and user ID are collected only for community sharing; there is no tracking.
   - Use the Education category, and give a review note explaining the medical disclaimer and the sources screen.

## Limits

- **Content rights:** the bundle includes book paragraphs and quotes. This is fine for personal or research use, but publishing needs permission from the rights holders (or content written for the app).
- **AI content:** questions, explanations, summaries, mindmaps and key ideas were generated by local models and checked automatically, not by a physician. The app labels this content everywhere it appears.
- **On-device AI grading:** Apple's model does not support Romanian on the tested system, so the app uses its key-idea grader, or the server's model when connected. Key-idea grading measures coverage, not correctness.
- **Sync scope:** only shared questions sync. Tests, notes, flashcards and private questions stay on each device; use Setări › Copie de siguranță to move them, also between this app and genMed web (same file format).
- **Staging environment:** the configuration exists, but no staging server is hosted.
