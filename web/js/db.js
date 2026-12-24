// User data in the browser (IndexedDB), mirroring the SwiftData store of the iOS app.
// All collections are loaded into memory at start (they are small) and written through on every change, so views
// read synchronously. Schema changes go through MIGRATIONS: append a step, never edit a shipped one.
// Times are stored as epoch milliseconds (absolute instants); views format them in the local time zone.
import { log } from "./diagnostics.js";

const DB_NAME = "genmed";

export const STORES = ["tests", "answers", "notes", "questions", "community", "decks", "cards", "recall", "cloze", "events", "kv"];

const MIGRATIONS = [
  // v1
  (db) => {
    db.createObjectStore("tests", { keyPath: "id" });
    db.createObjectStore("answers", { keyPath: "id" }).createIndex("testId", "testId");
    db.createObjectStore("notes", { keyPath: "id" });
    db.createObjectStore("questions", { keyPath: "id" });
    db.createObjectStore("community", { keyPath: "remoteID" });
    db.createObjectStore("decks", { keyPath: "id" });
    db.createObjectStore("cards", { keyPath: "id" }).createIndex("deckId", "deckId");
    db.createObjectStore("recall", { keyPath: "id" });
    db.createObjectStore("cloze", { keyPath: "id" });
    db.createObjectStore("events", { keyPath: "id" });
    db.createObjectStore("kv", { keyPath: "key" });
  },
];

/** Upper-case UUIDv4 matching iOS format; falls back to getRandomValues on plain HTTP origins where randomUUID is absent. */
export function uuid() {
  if (typeof globalThis.crypto !== "undefined" && typeof globalThis.crypto.randomUUID === "function") {
    return globalThis.crypto.randomUUID().toUpperCase();
  }
  const bytes = new Uint8Array(16);
  if (typeof globalThis.crypto !== "undefined" && typeof globalThis.crypto.getRandomValues === "function") {
    globalThis.crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < 16; i++) bytes[i] = Math.floor(Math.random() * 256);
  }
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("").toUpperCase();
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

const req = (r) => new Promise((resolve, reject) => { r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error); });
const done = (tx) => new Promise((resolve, reject) => {
  tx.oncomplete = () => resolve();
  tx.onerror = () => reject(tx.error);
  tx.onabort = () => reject(tx.error ?? new Error("Tranzacția a fost anulată."));
});

export class Data {
  constructor(name = DB_NAME) {
    this.name = name;
    this.db = null;
    this.mem = Object.fromEntries(STORES.map((s) => [s, new Map()]));
    this.listeners = new Set();
  }

  async open() {
    this.db = await new Promise((resolve, reject) => {
      const r = indexedDB.open(this.name, MIGRATIONS.length);
      r.onupgradeneeded = (e) => {
        for (let v = e.oldVersion; v < MIGRATIONS.length; v++) MIGRATIONS[v](r.result, r.transaction);
      };
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => reject(r.error);
      r.onblocked = () => reject(new Error("Baza de date este folosită de altă filă cu o versiune mai veche a aplicației."));
    });
    await this.reload();
  }

  async reload() {
    const tx = this.db.transaction(STORES, "readonly");
    const all = await Promise.all(STORES.map((s) => req(tx.objectStore(s).getAll())));
    STORES.forEach((s, i) => {
      const key = s === "community" ? "remoteID" : s === "kv" ? "key" : "id";
      this.mem[s] = new Map(all[i].map((o) => [o[key], o]));
    });
  }

  onChange(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); }
  emit() { for (const fn of this.listeners) fn(); }

  all(store) { return [...this.mem[store].values()]; }
  get(store, key) { return this.mem[store].get(key) ?? null; }

  /** Writes several records (puts and deletes) in one transaction; memory is updated only if it commits. */
  async write(ops) {
    const stores = [...new Set(ops.map((o) => o.store))];
    const tx = this.db.transaction(stores, "readwrite");
    for (const o of ops) {
      const os = tx.objectStore(o.store);
      if (o.delete !== undefined) os.delete(o.delete); else os.put(o.value);
    }
    try {
      await done(tx);
    } catch (e) {
      log("data", "error", `Write failed (${stores.join(",")}): ${e?.message ?? e}`);
      throw e;
    }
    for (const o of ops) {
      const key = o.store === "community" ? "remoteID" : o.store === "kv" ? "key" : "id";
      if (o.delete !== undefined) this.mem[o.store].delete(o.delete); else this.mem[o.store].set(o.value[key], o.value);
    }
    this.emit();
  }

  put(store, value) { return this.write([{ store, value }]); }
  remove(store, key) { return this.write([{ store, delete: key }]); }

  /** Replaces the given stores' contents atomically (backup restore, reset). */
  async replaceAll(contents) {
    const stores = Object.keys(contents);
    const tx = this.db.transaction(stores, "readwrite");
    for (const s of stores) {
      const os = tx.objectStore(s);
      os.clear();
      for (const v of contents[s]) os.put(v);
    }
    await done(tx);
    await this.reload();
    this.emit();
  }

  // ---- helpers shared by screens

  kv(key, fallback = null) { return this.get("kv", key)?.value ?? fallback; }
  setKV(key, value) { return this.put("kv", { key, value }); }

  recordActivity(kind, at = Date.now()) {
    return { store: "events", value: { id: uuid(), kind, at } };
  }

  answersOf(testId) { return this.all("answers").filter((a) => a.testId === testId); }
  answerOf(testId, qid) { return this.get("answers", `${testId}|${qid}`); }

  /** Final answers only (an exam in progress holds drafts that may still change), oldest first. */
  answerHistory() {
    return this.all("answers")
      .filter((a) => { const t = this.get("tests", a.testId); return t && (t.live || t.finishedAt != null); })
      .map((a) => ({ qid: a.qid, exact: a.exact, at: a.answeredAt }))
      .sort((a, b) => a.at - b.at);
  }

  async defaultDeck() {
    const decks = this.all("decks").sort((a, b) => a.createdAt - b.createdAt);
    if (decks.length) return decks[0];
    const deck = { id: uuid(), name: "Flashcarduri", createdAt: Date.now() };
    await this.put("decks", deck);
    return deck;
  }
}
