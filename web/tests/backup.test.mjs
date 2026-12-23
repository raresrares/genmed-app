// Backups: exact iOS format, round trip, validation. The file ios/GenMedTests/web-backup.json is what the web app exports
// for `sample`; BackupTests.swift restores it, so a format change on either side fails a test.
//   UPDATE_FIXTURES=1 node --test web/tests/backup.test.mjs     # after an intended format change
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { exportBackup, parseBackup, backupToRecords, BackupError } from "../js/backup.js";

const FIXTURE = new URL("../../ios/GenMedTests/web-backup.json", import.meta.url);
const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const at = (s) => Date.parse(s);

/** One record of every kind, with and without the optional fields. All text is invented. */
const sample = {
  tests: [
    { id: id(1), title: "Simulare de examen", mode: "exam", createdAt: at("2026-12-20T08:00:00.250Z"), finishedAt: at("2026-12-20T09:00:00Z"), live: false, timeLimit: 3600,
      items: [{ qid: "q1", perm: [4, 3, 2, 1, 0] }, { qid: `u-${id(5)}`, perm: [0, 1, 2, 3, 4] }], flagged: ["q1"], currentIndex: 1, score: 4, maxScore: 9, exactCount: 1 },
    { id: id(2), title: "Antrenament", mode: "practice", createdAt: at("2026-12-21T08:00:00Z"), finishedAt: null, live: true, timeLimit: 0,
      items: [{ qid: "q2", perm: [0, 1, 2, 3, 4] }], flagged: [], currentIndex: 0, score: null, maxScore: null, exactCount: null },
  ],
  answers: [{ id: `${id(1)}|q1`, testId: id(1), qid: "q1", selected: ["C"], exact: true, points: 4, maxPoints: 4, answeredAt: at("2026-12-20T08:30:00Z") }],
  notes: [
    { id: id(3), title: "Notă", body: "„citat”\nrândul doi", tags: ["cardio"], chapterID: "c0", pid: "Kumar/1#1", page: 2, createdAt: at("2026-12-20T10:00:00Z"), updatedAt: at("2026-12-20T11:00:00Z") },
    { id: id(4), title: "Fără sursă", body: "", tags: [], chapterID: null, pid: null, page: null, createdAt: at("2026-12-20T10:00:00Z"), updatedAt: at("2026-12-20T10:00:00Z") },
  ],
  questions: [
    { id: id(5), stem: "Întrebare?", options: ["a", "b", "c", "d", "e"], correct: ["B"], explanation: "Pentru că.", chapterID: "c0", visibility: "shared",
      createdAt: at("2026-12-20T10:00:00Z"), updatedAt: at("2026-12-20T10:00:00Z"), remoteID: 12, needsSync: false, pendingDeletion: false },
    { id: id(6), stem: "Ștearsă", options: ["a", "b", "c", "d", "e"], correct: ["A"], explanation: "", chapterID: null, visibility: "shared",
      createdAt: at("2026-12-20T10:00:00Z"), updatedAt: at("2026-12-20T10:00:00Z"), remoteID: 13, needsSync: true, pendingDeletion: true },
  ],
  decks: [{ id: id(7), name: "Flashcarduri", createdAt: at("2026-12-20T10:00:00Z") }],
  cards: [{ id: id(8), deckId: id(7), front: "Față", back: "Spate", chapterID: "c0", pid: "Kumar/1#1", page: 2, ease: 2.15, intervalDays: 7.2, reps: 3, lapses: 1,
    due: at("2026-12-28T10:00:00Z"), createdAt: at("2026-12-20T10:00:00Z") }],
  recall: [{ id: id(9), sectionKey: "c0|Secțiune", heading: "Secțiune", chapterID: "c0", answer: "răspuns scris din memorie", score: 50, grader: "builtin", createdAt: at("2026-12-20T12:00:00Z"),
    result: { score: 50, ideas: [{ idea: "Prima idee.", status: "covered" }, { idea: "A doua idee.", status: "missing" }, { idea: "A treia.", status: "partial" }], missingTerms: ["termen"], foundTerms: [], errors: [], feedback: "Evaluare automată.", grader: "builtin" } }],
  cloze: [{ id: "x", pid: "Kumar/1#1", chapterID: "c0", right: 1, total: 2, createdAt: at("2026-12-20T12:30:00Z") }],
  events: [{ id: "y", kind: "answer", at: at("2026-12-20T08:30:00Z") }, { id: "z", kind: "reading", at: at("2026-12-21T08:00:00Z") }],
};
const NOW = at("2026-12-21T12:00:00Z");

test("the committed iOS fixture is exactly what the web app exports", () => {
  const text = exportBackup(sample, "test", NOW) + "\n";
  if (process.env.UPDATE_FIXTURES) writeFileSync(FIXTURE, text);
  assert.equal(readFileSync(FIXTURE, "utf8"), text, "Export changed: check the iOS format, then run with UPDATE_FIXTURES=1");
});

test("export then restore keeps everything except server state", () => {
  const r = backupToRecords(parseBackup(exportBackup(sample, "test", NOW)));
  assert.equal(r.tests[0].createdAt, at("2026-12-20T08:00:00Z")); // whole seconds, as Swift's decoder needs
  assert.deepEqual(r.tests[0].items, sample.tests[0].items);
  assert.equal(r.tests[1].finishedAt, null);
  assert.deepEqual(r.answers, sample.answers);
  assert.deepEqual(r.notes, sample.notes);
  assert.deepEqual(r.decks, sample.decks);
  assert.deepEqual(r.cards, sample.cards);
  assert.deepEqual(r.recall, sample.recall);
  // Deleted questions are left out; shared ones come back private and must be shared again.
  assert.deepEqual(r.questions, [{ ...sample.questions[0], visibility: "private", remoteID: null }]);
  assert.deepEqual(r.events.map((e) => e.kind), ["answer", "reading"]);
  assert.equal(new Set([...r.cloze, ...r.events].map((x) => x.id)).size, 3);
});

test("no null reaches the file: Swift leaves missing optionals out", () => {
  assert.ok(!exportBackup(sample, null, NOW).includes("null"));
  assert.ok(!("contentVersion" in JSON.parse(exportBackup(sample, null, NOW))));
});

const file = (over) => JSON.stringify({ format: 1, app: "genMed", exportedAt: "2026-12-20T10:00:00Z", tests: [], notes: [], questions: [], decks: [], recall: [], cloze: [], events: [], ...over });

test("reads a file written by iOS (sorted keys, optionals left out)", () => {
  const ios = file({ decks: [{ cards: [{ back: "B", createdAt: "2026-12-20T10:00:00Z", due: "1970-01-01T02:30:00Z", ease: 2.1, front: "F", id: id(1), intervalDays: 6, lapses: 1, reps: 2 }], createdAt: "2026-12-20T10:00:00Z", id: id(2), name: "Set" }] });
  const r = backupToRecords(parseBackup(ios));
  assert.deepEqual([r.cards[0].deckId, r.cards[0].due, r.cards[0].chapterID], [id(2), 9_000_000, null]);
});

test("invalid files are refused with a Romanian message", () => {
  const badTest = { id: id(1), title: "x", mode: "exam", createdAt: "2026-12-20T10:00:00Z", items: [{ qid: "q", perm: [0, 0, 0, 0, 0] }], answers: [] };
  for (const [text, message] of [["nu e json", /JSON invalid/], ['{"app":"alta"}', /alt format/], ["null", /alt format/], [file({ format: 9 }), /formatul 9/], [file({ notes: undefined }), /notes/],
    [file({ tests: [badTest] }), /testul „x”/], [file({ questions: [{ stem: "S", options: ["a"], correct: ["A"] }] }), /grila „S”/]]) {
    assert.throws(() => parseBackup(text), (e) => e instanceof BackupError && message.test(e.message), text);
  }
  const badDate = file({ notes: [{ id: id(1), title: "n", body: "", tags: [], createdAt: "ieri", updatedAt: "ieri" }] });
  assert.throws(() => backupToRecords(parseBackup(badDate)), BackupError);
});
