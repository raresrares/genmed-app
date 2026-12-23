# genMed web: progress

The first version is complete: every item of the original to-do list is done. How to run, test and change it is in `README.md`.

## Done on 2026-12-21
- **Views:** recall, blanks, flashcards, notes, own and community questions, editors, settings, legal pages, `routes.js`.
- **`index.html`,** icons and manifest.
- **Tests:** 32 in Node, 7 new server tests for `/genmed/`, and an iOS test that restores a backup written by the web app. All are in `ios/tools/ci.sh`.
- **Browser check** on desktop and phone widths, light and dark. It covered every address, and these flows: practice and exam tests, results, flashcards, notes from selected text, blanks, recall, sharing questions with a second account, backup, reset and restore.

## Problems found by the browser check and fixed
- **Blank page on first load:** the server's connection queue was too short for all the modules at once (`Server` in `app/server.py`).
- **Display:** "null" printed under answered questions, serif font on whole screens, a squeezed flashcard back, missing row dividers, overlapping title on phones.
- **Sync:** an edit or deletion made while a question was uploading was lost.
- **Keyboard:** focus was lost after every toggle or stepper press.

## Not done
- **Other browsers:** checked only in Chromium, not in Safari or Firefox, nor on a real phone.
- **Server AI grading:** checked with a simulated model and a failing server, not with a real model.
- **Opening offline** (service worker): not planned in the original list.
