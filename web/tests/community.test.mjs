// Community client and sync against a fake server: error mapping, push/pull, and edits made while a request is running.
import test from "node:test";
import assert from "node:assert/strict";
import { api, Community } from "../js/community.js";

const reply = (status, body, headers = {}) => ({ ok: status < 400, status, headers: new Headers(headers), json: async () => { if (body === undefined) throw new Error("not JSON"); return body; } });

test("failures are mapped to messages, never thrown raw", async () => {
  const call = (fetchImpl) => api("GET", "/x", undefined, { fetchImpl });
  await assert.rejects(call(async () => { throw new TypeError("network"); }), { kind: "offline" });
  await assert.rejects(call(async () => { throw Object.assign(new Error(), { name: "AbortError" }); }), { kind: "timeout" });
  await assert.rejects(call(async () => reply(401, {})), { kind: "unauthorized" });
  await assert.rejects(call(async () => reply(429, {}, { "Retry-After": "30" })), { kind: "rateLimited", retryAfter: 30 });
  await assert.rejects(call(async () => reply(500, { error: "Ceva nu a mers." })), { kind: "server", status: 500, message: "Ceva nu a mers." });
  await assert.rejects(call(async () => reply(502)), { kind: "server", status: 502 });
  await assert.rejects(call(async () => reply(200)), { kind: "invalidResponse" });
});

/** The part of Data (js/db.js) that sync uses, in memory. */
class MemoryData {
  constructor(questions = []) { this.mem = { questions: new Map(questions.map((q) => [q.id, q])), community: new Map(), kv: new Map() }; }
  key(store) { return store === "community" ? "remoteID" : store === "kv" ? "key" : "id"; }
  all(s) { return [...this.mem[s].values()]; }
  get(s, k) { return this.mem[s].get(k) ?? null; }
  kv(k, d = null) { return this.get("kv", k)?.value ?? d; }
  async write(ops) { for (const o of ops) { if (o.delete !== undefined) this.mem[o.store].delete(o.delete); else this.mem[o.store].set(o.value[this.key(o.store)], o.value); } }
  put(store, value) { return this.write([{ store, value }]); }
  remove(store, key) { return this.write([{ store, delete: key }]); }
  setKV(key, value) { return this.put("kv", { key, value }); }
}

const own = (over = {}) => ({ id: "Q1", stem: "S", options: ["a", "b", "c", "d", "e"], correct: ["A"], explanation: "", chapterID: null, visibility: "shared", remoteID: null, needsSync: true, pendingDeletion: false, ...over });

/** Runs one sync with a scripted server; returns the requests made. */
async function sync(data, handler) {
  const requests = [];
  const original = globalThis.fetch;
  globalThis.fetch = async (path, { method, body }) => { const r = [method, path, body ? JSON.parse(body) : null]; requests.push(r); return handler(...r); };
  try {
    const c = new Community(data);
    c.user = { id: 1, name: "ana" };
    await c.sync();
    return { requests: requests.map(([m, p]) => `${m} ${p}`), community: c };
  } finally {
    globalThis.fetch = original;
  }
}
const server = (over = {}) => (method, path) => over[`${method} ${path}`]?.() ?? (method === "GET" ? reply(200, { questions: [] }) : reply(200, { id: 42, ok: true }));

test("a shared question is created, updated and withdrawn", async () => {
  const data = new MemoryData([own()]);
  assert.deepEqual((await sync(data, server())).requests, ["POST /api/myquestions", "GET /api/community"]);
  assert.deepEqual([data.get("questions", "Q1").remoteID, data.get("questions", "Q1").needsSync], [42, false]);
  await data.put("questions", { ...data.get("questions", "Q1"), needsSync: true });
  assert.equal((await sync(data, server())).requests[0], "PUT /api/myquestions/42");
  await data.put("questions", { ...data.get("questions", "Q1"), pendingDeletion: true, needsSync: true });
  assert.equal((await sync(data, server())).requests[0], "DELETE /api/myquestions/42");
  assert.equal(data.get("questions", "Q1"), null);
});

test("a question the server lost is created again", async () => {
  const data = new MemoryData([own({ remoteID: 7 })]);
  const { requests } = await sync(data, server({ "PUT /api/myquestions/7": () => reply(404, { error: "nu există" }) }));
  assert.deepEqual(requests.slice(0, 2), ["PUT /api/myquestions/7", "POST /api/myquestions"]);
  assert.equal(data.get("questions", "Q1").remoteID, 42);
});

test("an edit made while the upload is running is kept and stays queued", async () => {
  const data = new MemoryData([own()]);
  await sync(data, server({ "POST /api/myquestions": () => { data.put("questions", { ...data.get("questions", "Q1"), stem: "editată" }); return reply(200, { id: 42 }); } }));
  const q = data.get("questions", "Q1");
  assert.deepEqual([q.stem, q.remoteID, q.needsSync], ["editată", 42, true]);
});

test("a question deleted while it is being uploaded is withdrawn, not resurrected", async () => {
  const data = new MemoryData([own()]);
  await sync(data, server({ "POST /api/myquestions": () => { data.remove("questions", "Q1"); return reply(200, { id: 42 }); } }));
  assert.equal(data.get("questions", "Q1").pendingDeletion, true);
  assert.equal((await sync(data, server())).requests[0], "DELETE /api/myquestions/42");
  assert.equal(data.get("questions", "Q1"), null);
});

test("pull caches other students' questions and skips malformed ones", async () => {
  const data = new MemoryData();
  await data.put("community", { remoteID: 1, stem: "retrasă" });
  const good = { qid: "u-5", question: "Q?", options: ["a", "b", "c", "d", "e"], correct: ["B"], author: "ion", cid: "c1", updated: 1000, mine: false };
  await sync(data, server({ "GET /api/community": () => reply(200, { questions: [good, { ...good, qid: "u-6", mine: true }, { ...good, qid: "u-7", options: ["a"] }, { ...good, qid: "x" }] }) }));
  assert.deepEqual(data.all("community").map((q) => [q.remoteID, q.author, q.updatedAt]), [[5, "ion", 1_000_000]]);
});

test("a failed sync keeps changes queued; an expired session signs out", async () => {
  const data = new MemoryData([own()]);
  const failed = await sync(data, server({ "POST /api/myquestions": () => reply(500, { error: "Eroare." }) }));
  assert.equal(failed.community.lastError, "Eroare.");
  assert.equal(data.get("questions", "Q1").needsSync, true);
  assert.equal((await sync(data, server({ "POST /api/myquestions": () => reply(401, {}) }))).community.signedIn, false);
});

test("server grades are normalised to what a backup may contain", async () => {
  const original = globalThis.fetch;
  globalThis.fetch = async () => reply(200, { score: 72.6, ideas: [{ idea: "x", status: "covered" }, { idea: "y", status: "altceva" }], grader: "llm:m", feedback: "" });
  try {
    const r = await new Community(new MemoryData()).gradeOnServer("k", "a");
    assert.deepEqual([r.score, r.ideas.map((i) => i.status), r.grader, "warning" in r], [73, ["covered", "missing"], "server:llm:m", false]);
  } finally { globalThis.fetch = original; }
});
