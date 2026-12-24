// Cloud Sync (POST /api/v1/sync), injectable fetchImpl, auth lifecycle, and entitlement state.
import test from "node:test";
import assert from "node:assert/strict";
import { Community } from "../js/community.js";
import { InMemoryData } from "./dom-harness.mjs";

const reply = (status, body, headers = {}) => ({
  ok: status < 400, status, headers: new Headers(headers),
  json: async () => (body === undefined ? Promise.reject(new Error("no json")) : body),
});

test("Community uses injected fetchImpl for signIn, refresh, entitlement, and signOut", async () => {
  const calls = [];
  const data = new InMemoryData();
  const c = new Community(data, {
    fetchImpl: async (path, init) => {
      calls.push([init.method, path]);
      if (path === "/api/login") return reply(200, { id: 5, name: "radu" });
      if (path === "/api/me") return reply(200, { user: { id: 5, name: "radu" }, llm: { available: true, model: "qwen38" }, entitlement: { tier: "pro_season", expires_at: 2_000_000_000 } });
      if (path === "/api/v1/sync") return reply(200, { cursor: 1, applied: 0, skipped: 0, changes: [] });
      if (path === "/api/logout") return reply(200, { ok: true });
      return reply(404, {});
    },
  });

  await c.signIn("radu", "secret123", false);
  assert.equal(c.signedIn, true);
  assert.equal(c.entitlement.tier, "pro_season");
  assert.equal(c.serverAI.available, true);
  assert.deepEqual(calls, [["POST", "/api/login"], ["GET", "/api/me"], ["POST", "/api/v1/sync"]]);

  await c.signOut();
  assert.equal(c.signedIn, false);
  assert.equal(c.entitlement.tier, "free");
  assert.equal(c.serverAI, null);
});

test("syncCloudProgress pushes local records, applies remote upserts and deletes, and advances cursor", async () => {
  const data = new InMemoryData();
  const now = Date.now();
  await data.put("notes", { id: "N1", title: "Local Note", body: "Text", updatedAt: now });
  await data.put("notes", { id: "N_OLD", title: "Will be deleted remotely", body: "", updatedAt: now });

  let pushedBody = null;
  const c = new Community(data, {
    fetchImpl: async (path, init) => {
      assert.equal(path, "/api/v1/sync");
      pushedBody = JSON.parse(init.body);
      return reply(200, {
        cursor: 14,
        applied: 2,
        skipped: 0,
        changes: [
          { store: "notes", record_id: "N_REMOTE", deleted: false, payload: { id: "N_REMOTE", title: "From iPhone", body: "Synced", updatedAt: now + 1000 } },
          { store: "notes", record_id: "N_OLD", deleted: true, payload: null },
          { store: "unknown_store", record_id: "X", deleted: false, payload: { id: "X" } },
        ],
      });
    },
  });

  // Unauthenticated syncCloudProgress is a safe no-op
  await c.syncCloudProgress();
  assert.equal(pushedBody, null);

  c.user = { id: 1, name: "ana" };
  await c.syncCloudProgress();

  assert.equal(pushedBody.since_cursor, 0);
  assert.equal(pushedBody.changes.length, 2);
  assert.equal(data.kv("cloud.cursor"), 14);
  assert.ok(data.kv("cloud.lastPushAt") > 0);
  assert.equal(data.get("notes", "N_REMOTE").title, "From iPhone");
  assert.equal(data.get("notes", "N_OLD"), null);
});
