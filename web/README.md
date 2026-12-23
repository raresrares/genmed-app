# genMed web

The browser version of the iOS app in `ios/`: same screens, same content, same scoring and scheduling, same backup format. Plain HTML, CSS and ES modules, with no build step and no dependencies. The UI is in Romanian.

## Run

```bash
python3 app/server.py
```

Open http://localhost:8790/genmed/. It needs the content bundle in `ios/GenMed/Resources/Content/` (written by `ios/tools/build_content.py`; not committed, because it contains the book text).

## Test

```bash
node --test web/tests/*.test.mjs
```

Needs Node 22.7 or newer. `ios/tools/ci.sh` runs these with the server and iOS tests.

- **`domain.test.mjs`** has the cases and expected values of `ios/GenMedTests/DomainTests.swift`. When you change a rule in one app, change both.
- **`backup.test.mjs`** checks that the export equals `ios/GenMedTests/web-backup.json`, which the iOS tests restore. After an intended format change, rewrite the file with `UPDATE_FIXTURES=1` and run the iOS tests.
- **`content.test.mjs`, `community.test.mjs`:** malformed or missing content, and sync, including edits made while an upload is running.
- **Screens** have no automated tests. Check them in the browser, on desktop and phone widths and in dark mode.

## Structure

```
index.html            no inline scripts or styles: the server's Content-Security-Policy blocks them
css/genmed.css        palette, type ramp and components (light and dark)
js/app.js             start-up, disclaimer gate, router (#/address), navigation bars, text-selection menu
js/domain.js          pure logic: scoring, blanks, SM-2, wrong-question schedule, streak, test builder, recall grader
js/content.js         loads and validates the content bundle
js/db.js              student data in IndexedDB, with versioned migrations
js/backup.js          export and import in the iOS format
js/community.js       API client and sync of shared questions
js/diagnostics.js     log and error capture, kept in the browser
js/ui.js, icons.js    small DOM toolkit; never innerHTML, so text cannot inject markup
js/views/             one file per area; routes.js lists every address
```

## Differences from iOS

- **Where data lives:** in this browser only. Clearing the site's browsing data deletes it, and Safari may delete it after 7 days without a visit. Setări › Datele mele exports a backup, which also opens in the iOS app.
- **Server:** the community server is always the one the page came from. The session is an HttpOnly cookie shared with the older app at `/`, so signing out of one signs out of both.
- **Recall grading:** key ideas in the browser, or the server's model when signed in. Apple's on-device model is not available to web pages.
- **Offline:** pages already open keep working, but opening or reloading the app needs the server.
- **Several tabs:** each tab keeps its own copy of the data in memory; reload a tab to see changes made in another.
