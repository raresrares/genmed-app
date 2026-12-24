// Community sharing through the server this page is served from (app/server.py). The browser uses the server's
// HttpOnly session cookie (same origin), so no token is ever readable by page scripts. Mirrors CommunityService.swift:
// private questions never leave the browser; shared ones are pushed; other students' ones are cached locally.
import { log } from "./diagnostics.js";
import { LETTERS } from "./domain.js";

export class APIError extends Error {
  constructor(kind, message, extra = {}) {
    super(message);
    this.kind = kind;
    Object.assign(this, extra);
  }
}

const MESSAGES = {
  offline: "Nu există conexiune la server.",
  timeout: "Serverul nu a răspuns la timp.",
  unauthorized: "Sesiunea a expirat. Autentifică-te din nou.",
};

/** HTTP client; maps every failure to APIError (offline, timeout, unauthorized, rateLimited, server, invalidResponse). */
export async function api(method, path, body, { timeout = 20000, fetchImpl = (...a) => fetch(...a) } = {}) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), timeout);
  let res;
  try {
    res = await fetchImpl(path, {
      method, credentials: "same-origin", signal: ctl.signal,
      headers: { Accept: "application/json", ...(body !== undefined ? { "Content-Type": "application/json" } : {}) },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch (e) {
    log("network", "error", `${method} ${path}: ${e.name}`);
    throw e.name === "AbortError" ? new APIError("timeout", MESSAGES.timeout) : new APIError("offline", MESSAGES.offline);
  } finally {
    clearTimeout(timer);
  }
  let data = null;
  try { data = await res.json(); } catch { /* not JSON */ }
  if (!res.ok) {
    log("network", "error", `${method} ${path}: HTTP ${res.status}`);
    if (res.status === 401) throw new APIError("unauthorized", MESSAGES.unauthorized);
    if (res.status === 429) {
      const after = parseInt(res.headers.get("Retry-After") ?? "", 10);
      throw new APIError("rateLimited", `Prea multe cereri. Reîncearcă${Number.isFinite(after) ? ` peste ${after} s` : " puțin mai târziu"}.`, { retryAfter: after });
    }
    throw new APIError("server", data?.error ?? `Serverul a răspuns cu eroarea ${res.status}.`, { status: res.status });
  }
  if (data === null) throw new APIError("invalidResponse", "Răspuns neașteptat de la server (format).");
  return data;
}

export class Community {
  constructor(data, { fetchImpl = null } = {}) {
    this.data = data;
    this.fetchImpl = fetchImpl;
    this.user = null;
    this.serverAI = null;
    this.entitlement = { tier: "free", expires_at: null };
    this.content = null;
    this.syncing = false;
    this.lastError = null;
    this.listeners = new Set();
  }

  _api(method, path, body, opts = {}) {
    return api(method, path, body, this.fetchImpl ? { ...opts, fetchImpl: this.fetchImpl } : opts);
  }

  onChange(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); }
  emit() { for (const fn of this.listeners) fn(); }
  get signedIn() { return !!this.user; }
  get lastSync() { return this.data.kv("community.lastSync"); }

  async refresh() {
    try {
      const me = await this._api("GET", "/api/me");
      this.user = me.user;
      this.serverAI = me.llm ?? null;
      this.entitlement = me.entitlement ?? { tier: "free", expires_at: null };
      this.lastError = null;
      if (this.entitlement.tier !== "free" && this.content?.reloadUnlocked) {
        this.content.reloadUnlocked().catch(() => {});
      }
    } catch (e) {
      this.lastError = e.message;
    }
    this.emit();
  }

  async signIn(name, password, register, email = null) {
    const body = { name, password };
    if (register && email && String(email).trim()) body.email = String(email).trim();
    const res = await this._api("POST", register ? "/api/register" : "/api/login", body);
    this.user = { id: res.id, name: res.name, email: res.email ?? null };
    log("network", "info", "Signed in to genMed server");
    await this.refresh();
    try { await this.syncCloudProgress(); } catch { /* background cloud sync best-effort on login */ }
  }

  async forgotPassword(email) {
    return this._api("POST", "/api/v1/auth/forgot-password", { email: String(email).trim() });
  }

  async resetPassword(token, newPassword) {
    return this._api("POST", "/api/v1/auth/reset-password", { token: String(token).trim(), new_password: newPassword });
  }

  async fetchPricing() {
    return this._api("GET", "/api/v1/billing/pricing");
  }

  async createCheckout(plan, acceptedOug34Waiver) {
    return this._api("POST", "/api/v1/billing/checkout", { plan, accepted_oug34_waiver: !!acceptedOug34Waiver });
  }

  async signOut() {
    try { await this._api("POST", "/api/logout", {}); } catch { /* local sign-out anyway */ }
    this.user = null;
    this.serverAI = null;
    this.entitlement = { tier: "free", expires_at: null };
    this.emit();
  }

  /** Bi-directional Cloud Sync of study progress (tests, answers, cards, notes, recall, events) via POST /api/v1/sync. */
  async syncCloudProgress() {
    if (!this.signedIn) return;
    const STORES = ["tests", "answers", "decks", "cards", "notes", "recall", "cloze", "events"];
    const cursor = this.data.kv("cloud.cursor", 0);
    const lastPushAt = this.data.kv("cloud.lastPushAt", 0);
    const changes = [];
    for (const st of STORES) {
      for (const rec of this.data.all(st)) {
        const ts = (rec.updatedAt ?? rec.finishedAt ?? rec.answeredAt ?? rec.createdAt ?? rec.at ?? Date.now()) / 1000;
        if (ts >= lastPushAt / 1000 - 1) {
          changes.push({ store: st, record_id: String(rec.id), payload: rec, deleted: false, updated_at: ts });
        }
      }
    }
    const res = await this._api("POST", "/api/v1/sync", { since_cursor: cursor, changes: changes.slice(0, 500) });
    const ops = [];
    for (const ch of res.changes ?? []) {
      if (!STORES.includes(ch.store)) continue;
      if (ch.deleted) ops.push({ store: ch.store, delete: ch.record_id });
      else if (ch.payload && ch.payload.id != null) ops.push({ store: ch.store, value: ch.payload });
    }
    const now = Date.now();
    ops.push({ store: "kv", value: { key: "cloud.cursor", value: res.cursor ?? cursor } });
    ops.push({ store: "kv", value: { key: "cloud.lastPushAt", value: now } });
    ops.push({ store: "kv", value: { key: "community.lastSync", value: now } });
    if (ops.length) await this.data.write(ops);
    this.emit();
  }

  /** Pushes pending changes of shared questions, then refreshes the community cache. Failures keep changes queued. */
  async sync() {
    if (!this.signedIn || this.syncing) return;
    this.syncing = true;
    this.emit();
    try {
      await this.push();
      await this.pull();
      await this.data.setKV("community.lastSync", Date.now());
      this.lastError = null;
    } catch (e) {
      if (e.kind === "unauthorized") this.user = null;
      this.lastError = e.message;
      log("network", "error", `Sync failed: ${e.message}`);
    } finally {
      this.syncing = false;
      this.emit();
    }
  }

  async push() {
    for (const q of this.data.all("questions").filter((x) => x.needsSync)) {
      const next = { ...q };
      if (q.pendingDeletion || q.visibility === "private") {
        if (q.remoteID != null) {
          try { await this._api("DELETE", `/api/myquestions/${q.remoteID}`, {}); } catch (e) { if (e.status !== 404) throw e; }
          next.remoteID = null;
        }
        if (q.pendingDeletion) { await this.data.remove("questions", q.id); continue; }
        next.needsSync = false;
      } else {
        const body = { question: q.stem, options: q.options, correct: [...q.correct].sort(), explanation: q.explanation ?? "",
                       cid: q.chapterID ?? "", visibility: "shared" };
        if (q.remoteID != null) {
          try { await this._api("PUT", `/api/myquestions/${q.remoteID}`, body); } catch (e) {
            if (e.status !== 404) throw e;
            next.remoteID = (await this._api("POST", "/api/myquestions", body)).id;
          }
        } else {
          next.remoteID = (await this._api("POST", "/api/myquestions", body)).id;
        }
        next.needsSync = false;
      }
      await this.settle(q, next);
    }
  }

  /** Stores the result of a push. The student may have edited or deleted the question while the request was running:
   *  their version wins and stays queued. */
  settle(sent, next) {
    const now = this.data.get("questions", sent.id);
    if (now === sent) return this.data.put("questions", next);
    if (now) return this.data.put("questions", { ...now, remoteID: next.remoteID, needsSync: true });
    if (next.remoteID != null) return this.data.put("questions", { ...next, pendingDeletion: true, needsSync: true });
  }

  async pull() {
    const res = await this._api("GET", "/api/community");
    const now = Date.now();
    const keep = new Set();
    const ops = [];
    for (const r of res.questions ?? []) {
      const rid = typeof r.qid === "string" && r.qid.startsWith("u-") ? parseInt(r.qid.slice(2), 10) : NaN;
      if (r.mine || !Number.isFinite(rid) || !Array.isArray(r.options) || r.options.length !== 5 || !Array.isArray(r.correct) ||
          r.correct.length < 1 || r.correct.length > 4 || !r.correct.every((L) => LETTERS.includes(L))) continue;
      keep.add(rid);
      ops.push({ store: "community", value: { remoteID: rid, author: r.author ?? "anonim", stem: r.question, options: r.options,
        correct: r.correct, explanation: r.explanation ?? "", chapterID: r.cid || null,
        updatedAt: r.updated ? r.updated * 1000 : now, fetchedAt: now } });
    }
    for (const q of this.data.all("community")) if (!keep.has(q.remoteID)) ops.push({ store: "community", delete: q.remoteID });
    if (ops.length) await this.data.write(ops);
  }

  async gradeOnServer(sectionKey, answer) {
    const r = await this._api("POST", "/api/recall/grade", { key: sectionKey, answer }, { timeout: 200000 });
    return { score: Math.round(Math.max(0, Math.min(100, Number(r.score) || 0))), // iOS backups need a whole number
             ideas: (r.ideas ?? []).map((i) => ({ idea: i.idea, status: ["covered", "partial"].includes(i.status) ? i.status : "missing" })),
             missingTerms: r.missing_terms ?? [], foundTerms: r.found_terms ?? [], errors: r.errors ?? [], feedback: r.feedback ?? "",
             grader: `server:${r.grader}`, ...(r.warning ? { warning: r.warning } : {}) };
  }
}
