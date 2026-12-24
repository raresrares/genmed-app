// Content loading: valid data, malformed questions, missing and corrupt files (the cases of InfrastructureTests.swift).
import test from "node:test";
import assert from "node:assert/strict";
import { ContentStore, ContentError, bankRecord, userRecord, communityRecord } from "../js/content.js";

const index = { format: 1, version: "test", builtAt: "2026-12-20T10:00:00Z", books: [{ id: "Kumar", title: "Kumar & Clark", short: "Kumar", field: "Medicină internă" }],
  chapters: [{ id: "c0", book: "Kumar", title: "Cap 1. Test", pageFrom: 1, pageTo: 3, questionCount: 2 }] };
const question = (id, over = {}) => ({ id, stem: "S", options: ["o0", "o1", "o2", "o3", "o4"], correct: ["A"], pid: "Kumar/1#1", chapter: "c0", page: 2,
  heading: "H", explanation: "E", evidence: ["", "", "", "", ""], ...over });

const store = (files) => {
  const requests = [];
  const s = new ContentStore("content/", async (url) => {
    requests.push(url);
    const body = files[url.replace(/^content\/|\.json.*$/g, "")];
    return body === undefined ? { ok: false, status: 404 } : { ok: true, status: 200, json: async () => (typeof body === "string" ? JSON.parse(body) : body) };
  });
  return Object.assign(s, { requests });
};

test("loads and indexes valid content, asking for versioned files", async () => {
  const s = store({ "content-index": index, "content-questions": [question("q1"), question("q2")], "content-chapter-c0": { id: "c0", cloze: [] } });
  await s.load();
  assert.equal(s.questions.size, 2);
  assert.deepEqual(s.byChapter.get("c0"), ["q1", "q2"]);
  await s.chapter("c0");
  await s.chapter("c0");
  assert.deepEqual(s.requests, ["content/content-index.json", "content/content-questions.json?v=test", "content/content-chapter-c0.json?v=test"]);
});

test("drops malformed questions instead of failing", async () => {
  const s = store({ "content-index": index, "content-questions": [question("ok"), question("four", { options: ["a", "b", "c", "d"] }),
    question("bad-letter", { correct: ["Z"] }), question("orphan", { chapter: "c9" }), question("ok"), null] });
  await s.load();
  assert.deepEqual([...s.questions.keys()], ["ok"]);
  assert.equal(s.dropped, 5);
});

test("missing, corrupt and newer files fail with a message", async () => {
  await assert.rejects(store({ "content-index": index }).load(), /content-questions\.json/);
  await assert.rejects(store({ "content-index": '{"format": 1,' }).load(), /content-index/);
  await assert.rejects(store({ "content-index": { ...index, format: 99 }, "content-questions": [] }).load(), /99/);
});

test("an unknown chapter is refused; a failed download can be retried", async () => {
  const files = { "content-index": index, "content-questions": [question("q1")] };
  const s = store(files);
  await s.load();
  await assert.rejects(s.chapter("c7"), ContentError);
  await assert.rejects(s.chapter("c0"), ContentError);
  files["content-chapter-c0"] = { id: "c0" };
  assert.equal((await s.chapter("c0")).id, "c0");
});

test("question ids are the ones iOS uses", () => {
  const own = { id: "ABC", stem: "S", options: [], correct: ["D", "B"] };
  assert.equal(bankRecord(question("q1")).id, "q1");
  assert.equal(userRecord(own).id, "u-ABC");
  assert.deepEqual(userRecord(own).correct, ["B", "D"]);
  assert.equal(communityRecord({ ...own, remoteID: 7, author: "ana" }).id, "c-7");
});


test("Format v2 loads lazy per-chapter question files without raw book evidence", async () => {
  const idx2 = { format: 2, version: "v2test", builtAt: "2026-12-24T00:00:00Z",
    books: [{ id: "Kumar", title: "Kumar & Clark", short: "Kumar", field: "Medicină internă" }],
    chapters: [{ id: "c7", book: "Kumar", title: "Cap. 30. Cardiologie", pageFrom: 1045, pageTo: 1128, questionCount: 1 }] };
  const qv2 = { id: "q-v2", kind: "multihop", pattern: "synthesis", stem: "Stem", options: ["a", "b", "c", "d", "e"],
    correct: ["A", "B"], chapter: "c7", page: 1082, printedPages: [1082], heading: "IC",
    hint: "Indiciu", explanation: "Obiectiv", optionRationales: ["C", "C", "G", "G", "G"], conceptIds: ["c7-ic"] };
  const s = store({ "content-index": idx2, "content-questions-c7": [qv2], "content-cutoffs": { drills: [], roCutoffs: null } });
  await s.load();
  assert.equal(s.questions.size, 1);
  assert.equal(bankRecord(s.questions.get("q-v2")).hint, "Indiciu");
  assert.deepEqual(bankRecord(s.questions.get("q-v2")).printedPages, [1082]);
});

test("Format v2 handles HTTP 402 paywall gracefully on startup and unlocks after reloadUnlocked", async () => {
  const idx2 = {
    format: 2, version: "v2pw", builtAt: "2026-12-24T00:00:00Z",
    books: [{ id: "Kumar", title: "Kumar & Clark", short: "Kumar", field: "Medicină internă" }],
    chapters: [
      { id: "c0", book: "Kumar", title: "Cap. 10. ATI", pageFrom: 1, pageTo: 10, questionCount: 1 },
      { id: "c7", book: "Kumar", title: "Cap. 30. Cardiologie", pageFrom: 1045, pageTo: 1128, questionCount: 1 },
    ],
  };
  let isPro = false;
  const s = new ContentStore("content/", async (url) => {
    const key = url.replace(/^content\/|\.json.*$/g, "");
    if (key === "content-index") return { ok: true, status: 200, json: async () => idx2 };
    if (key === "content-questions-c0") return { ok: true, status: 200, json: async () => [question("q0", { chapter: "c0" })] };
    if (key === "content-questions-c7") {
      if (!isPro) return { ok: false, status: 402, json: async () => ({ error: "Capitol Pro", code: "pro_required", chapter: "c7" }) };
      return { ok: true, status: 200, json: async () => [question("q7", { chapter: "c7" })] };
    }
    if (key === "content-chapter-c7" && !isPro) {
      return { ok: false, status: 402, json: async () => ({ error: "Capitol Pro", code: "pro_required", chapter: "c7" }) };
    }
    return { ok: false, status: 404 };
  });

  await s.load();
  assert.equal(s.questions.size, 1);
  assert.equal(s.isChapterLocked("c0"), false);
  assert.equal(s.isChapterLocked("c7"), true);
  await assert.rejects(s.chapter("c7"), (e) => e instanceof ContentError && e.status === 402 && e.code === "pro_required");

  isPro = true;
  await s.reloadUnlocked();
  assert.equal(s.isChapterLocked("c7"), false);
  assert.equal(s.questions.size, 2);
});
