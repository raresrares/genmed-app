// Zero-dependency lightweight DOM + in-memory Data + fixture ContentStore harness for testing real Web views in Node.
import { ContentStore, bankRecord, userRecord, communityRecord } from "../js/content.js";
import { Community } from "../js/community.js";
import { STORES, uuid } from "../js/db.js";

class FakeClassList {
  constructor(el) { this.el = el; }
  _set() { return new Set((this.el.className || "").split(/\s+/).filter(Boolean)); }
  _save(s) { this.el.className = [...s].join(" "); }
  add(...names) { const s = this._set(); names.forEach((n) => n && s.add(n)); this._save(s); }
  remove(...names) { const s = this._set(); names.forEach((n) => s.delete(n)); this._save(s); }
  contains(n) { return this._set().has(n); }
  toggle(n, force) {
    const s = this._set();
    const on = force === undefined ? !s.has(n) : !!force;
    if (on) s.add(n); else s.delete(n);
    this._save(s);
    return on;
  }
}

class FakeStyle {
  constructor() { this._props = {}; }
  setProperty(k, v) { this._props[k] = String(v); }
  getPropertyValue(k) { return this._props[k] ?? ""; }
}

export class FakeNode {
  constructor(nodeType) {
    this.nodeType = nodeType;
    this.parentNode = null;
    this.childNodes = [];
  }
  get parentElement() { return this.parentNode instanceof FakeElement ? this.parentNode : null; }
  get firstChild() { return this.childNodes[0] ?? null; }
  get children() { return this.childNodes.filter((c) => c instanceof FakeElement); }
  appendChild(child) {
    if (child.parentNode) child.parentNode.removeChild(child);
    child.parentNode = this;
    this.childNodes.push(child);
    return child;
  }
  append(...nodes) {
    for (const n of nodes) this.appendChild(n instanceof FakeNode ? n : new FakeTextNode(String(n)));
  }
  removeChild(child) {
    const i = this.childNodes.indexOf(child);
    if (i >= 0) { this.childNodes.splice(i, 1); child.parentNode = null; }
    return child;
  }
  remove() { if (this.parentNode) this.parentNode.removeChild(this); }
  replaceChildren(...nodes) {
    while (this.firstChild) this.removeChild(this.firstChild);
    this.append(...nodes);
  }
  contains(node) {
    if (node === this) return true;
    return this.childNodes.some((c) => c.contains(node));
  }
}

export class FakeTextNode extends FakeNode {
  constructor(data) { super(3); this.data = data; }
  get textContent() { return this.data; }
  set textContent(v) { this.data = String(v); }
}

export class FakeElement extends FakeNode {
  constructor(tag) {
    super(1);
    this.tagName = tag.toUpperCase();
    this.attrs = new Map();
    this.listeners = new Map();
    this.style = new FakeStyle();
    this.dataset = {};
    this.classList = new FakeClassList(this);
    this.disabled = false;
    this.checked = false;
    this.hidden = false;
    this._value = "";
  }
  get className() { return this.attrs.get("class") ?? ""; }
  set className(v) { this.attrs.set("class", String(v)); }
  get id() { return this.attrs.get("id") ?? ""; }
  set id(v) { this.attrs.set("id", String(v)); }
  get value() { return this._value; }
  set value(v) { this._value = String(v ?? ""); }
  get textContent() { return this.childNodes.map((c) => c.textContent).join(""); }
  set textContent(v) { this.replaceChildren(new FakeTextNode(String(v ?? ""))); }
  setAttribute(k, v) {
    this.attrs.set(k, String(v));
    if (k.startsWith("data-")) {
      const camel = k.slice(5).replace(/-([a-z])/g, (_, c) => c.toUpperCase());
      this.dataset[camel] = String(v);
    }
  }
  getAttribute(k) { return this.attrs.has(k) ? this.attrs.get(k) : null; }
  hasAttribute(k) { return this.attrs.has(k); }
  removeAttribute(k) { this.attrs.delete(k); }
  addEventListener(ev, fn) {
    if (!fn) return;
    if (!this.listeners.has(ev)) this.listeners.set(ev, new Set());
    this.listeners.get(ev).add(fn);
  }
  removeEventListener(ev, fn) { this.listeners.get(ev)?.delete(fn); }
  dispatchEvent(ev) {
    ev.target = ev.target ?? this;
    ev.currentTarget = this;
    ev.preventDefault = ev.preventDefault ?? (() => {});
    ev.stopPropagation = ev.stopPropagation ?? (() => {});
    for (const fn of [...(this.listeners.get(ev.type) ?? [])]) fn(ev);
    return true;
  }
  click() {
    if (this.disabled) return;
    this.dispatchEvent({ type: "click" });
  }
  focus() { globalThis.document.activeElement = this; }
  matches(sel) {
    return sel.split(",").map((s) => s.trim()).some((part) => {
      if (part.startsWith(".")) return this.classList.contains(part.slice(1));
      if (part.startsWith("#")) return this.id === part.slice(1);
      if (part.includes(".") && !part.includes("[")) {
        const [tag, ...classes] = part.split(".");
        if (tag && tag !== "*" && this.tagName !== tag.toUpperCase()) return false;
        return classes.every((c) => this.classList.contains(c));
      }
      const attrMatch = part.match(/^([a-z0-9*]*)\[([^\]=]+)(?:="([^"]*)")?\]$/i);
      if (attrMatch) {
        const [, tag, attr, val] = attrMatch;
        if (tag && tag !== "*" && this.tagName !== tag.toUpperCase()) return false;
        return val === undefined ? this.hasAttribute(attr) : this.getAttribute(attr) === val;
      }
      return this.tagName === part.toUpperCase();
    });
  }
  closest(sel) {
    let cur = this;
    while (cur instanceof FakeElement) {
      if (cur.matches(sel)) return cur;
      cur = cur.parentElement;
    }
    return null;
  }
  querySelectorAll(sel) {
    const out = [];
    const walk = (n) => {
      for (const c of n.childNodes) {
        if (c instanceof FakeElement) {
          if (c.matches(sel)) out.push(c);
          walk(c);
        }
      }
    };
    walk(this);
    return out;
  }
  querySelector(sel) { return this.querySelectorAll(sel)[0] ?? null; }
  byTestId(id) { return this.querySelector(`[data-testid="${id}"]`); }
}

/** Installs a clean Mini-DOM onto globalThis for Node view tests. */
export function installDOM() {
  const docListeners = new Map();
  const body = new FakeElement("body");
  const document = {
    body,
    activeElement: null,
    title: "",
    visibilityState: "visible",
    createElement: (tag) => new FakeElement(tag),
    createElementNS: (_ns, tag) => new FakeElement(tag),
    createTextNode: (t) => new FakeTextNode(t),
    getElementById: (id) => body.querySelector(`#${id}`),
    querySelector: (sel) => body.querySelector(sel),
    querySelectorAll: (sel) => body.querySelectorAll(sel),
    addEventListener: (ev, fn) => {
      if (!docListeners.has(ev)) docListeners.set(ev, new Set());
      docListeners.get(ev).add(fn);
    },
    removeEventListener: (ev, fn) => docListeners.get(ev)?.delete(fn),
    dispatchEvent: (ev) => {
      ev.target = ev.target ?? body;
      ev.preventDefault = ev.preventDefault ?? (() => {});
      for (const fn of [...(docListeners.get(ev.type) ?? [])]) fn(ev);
    },
  };
  globalThis.Node = FakeNode;
  globalThis.Element = FakeElement;
  globalThis.document = document;
  globalThis.window = { scrollTo: () => {}, scrollY: 0, scrollX: 0, innerWidth: 1024, addEventListener: () => {}, removeEventListener: () => {} };
  globalThis.location = { hash: "#/", replace: (h) => { globalThis.location.hash = h; }, reload: () => {} };
  if (!globalThis.navigator) globalThis.navigator = {};
  return document;
}

/** Complete in-memory Data store mirroring js/db.js APIs without requiring IndexedDB. */
export class InMemoryData {
  constructor() {
    this.mem = Object.fromEntries(STORES.map((s) => [s, new Map()]));
    this.listeners = new Set();
  }
  _key(store) { return store === "community" ? "remoteID" : store === "kv" ? "key" : "id"; }
  onChange(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); }
  emit() { for (const fn of this.listeners) fn(); }
  all(store) { return [...this.mem[store].values()]; }
  get(store, key) { return this.mem[store].get(key) ?? null; }
  async write(ops) {
    for (const o of ops) {
      if (o.delete !== undefined) this.mem[o.store].delete(o.delete);
      else this.mem[o.store].set(o.value[this._key(o.store)], o.value);
    }
    this.emit();
  }
  put(store, value) { return this.write([{ store, value }]); }
  remove(store, key) { return this.write([{ store, delete: key }]); }
  async replaceAll(contents) {
    for (const [s, arr] of Object.entries(contents)) {
      this.mem[s] = new Map(arr.map((v) => [v[this._key(s)], v]));
    }
    this.emit();
  }
  kv(key, fallback = null) { return this.get("kv", key)?.value ?? fallback; }
  setKV(key, value) { return this.put("kv", { key, value }); }
  recordActivity(kind, at = Date.now()) { return { store: "events", value: { id: uuid(), kind, at } }; }
  answersOf(testId) { return this.all("answers").filter((a) => a.testId === testId); }
  answerOf(testId, qid) { return this.get("answers", `${testId}|${qid}`); }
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

export const FIXTURE_V2_FILES = {
  "content-index.json": {
    format: 2, version: "testv2", builtAt: "2026-12-24T00:00:00Z", erataVersion: "MS-2026",
    books: [{ id: "Kumar", title: "Kumar & Clark", short: "Kumar & Clark", field: "Medicină internă", examWeight: 0.52 }],
    chapters: [{
      id: "c7", book: "Kumar", title: "Cap. 30. Cardiologie", pageFrom: 1045, pageTo: 1128,
      printedRanges: [[1045, 1128]], questionCount: 2, csCount: 1, cmCount: 1, multihopCount: 0,
      conceptCount: 1, cutoffDrillCount: 2, estRealExamHits: 40, yieldTier: "hot",
      hasSummary: true, hasAIMindmap: true, recallCount: 1, clozeCount: 1,
    }],
  },
  "content-questions-c7.json": [
    {
      id: "q-cs-1", kind: "single", pattern: "negation",
      stem: "Care afirmație NU este corectă privind insuficiența cardiacă (FEVS <40%)?",
      options: ["Opt A", "Opt B", "Opt C", "Opt D", "Opt E"],
      correct: ["B"], chapter: "c7", page: 1082, printedPages: [1082], heading: "Insuficiența cardiacă",
      hint: "Verifică pragul FEVS.", explanation: "Obiectiv 10s: FEVS <40% definește IC cu fracție redusă.",
      optionRationales: ["R0", "R1 corect", "R2", "R3", "R4"], conceptIds: ["c7-ic"],
    },
    {
      id: "q-cm-2", kind: "multihop", pattern: "numeric",
      stem: "Selectați afirmațiile corecte despre hipertensiune (TA >= 140/90 mmHg):",
      options: ["M0", "M1", "M2", "M3", "M4"],
      correct: ["A", "C"], chapter: "c7", page: 1090, printedPages: [1090], heading: "HTA",
      hint: "Există 2 variante corecte.", explanation: "Obiectiv 10s: prag diagnostic 140/90 mmHg.",
      optionRationales: ["C0", "G1", "C2", "G3", "G4"], conceptIds: ["c7-ic"],
    },
  ],
  "content-chapter-c7.json": {
    id: "c7", printedRanges: [[1045, 1128]],
    summary: { text: "Rezumat original Cardiologie.", keyPoints: ["FEVS <40%", "TA >= 140/90 mmHg"] },
    sections: [{ heading: "Insuficiența cardiacă", points: ["FEVS <40% definește HFrEF."] }],
    concepts: [{ id: "c7-ic", title: "Insuficiența cardiacă", printedPages: [1082], bullets: ["FEVS <40%"], cutoffs: ["FEVS <40%"], traps: ["NU confunda cu HFpEF"] }],
    pageGuides: [{ pageFrom: 1080, pageTo: 1085, questionCount: 1, concepts: ["c7-ic"], highlightTips: ["FEVS <40%"], recallKeys: ["c7|IC"] }],
    mindmap: { center: "Cardiologie", generated: true, branches: [{ title: "IC", nodes: [{ title: "HFrEF", details: ["FEVS <40%"] }] }] },
    recall: [{ key: "c7|IC", heading: "Insuficiența cardiacă", page: 1082, printedPages: [1082], ideas: ["FEVS redusă sub 40%", "IECA de primă linie"], ideasGenerated: true }],
    cloze: [{ pid: "c7|syn", page: 1082, heading: "IC", generated: true, parts: [{ text: "Valoarea prag este " }, { blank: "FEVS" }, { text: "." }] }],
  },
  "content-cutoffs.json": {
    drills: [
      { id: "cut-1", chapter: "c7", book: "Kumar", printedPage: 1082, category: "cutoff", heading: "IC", prompt: "FEVS redusă?", answer: "< 40%", source: "Kumar · p. 1082" },
      { id: "cut-2", chapter: "c7", book: "Kumar", printedPage: 1090, category: "score", heading: "HTA", prompt: "Prag HTA grad 1?", answer: ">= 140/90 mmHg", source: "Kumar · p. 1090" },
    ],
    roCutoffs: {
      scaleMax: 950, passThresholdFraction: 0.6,
      specialties: [
        { name: "Cardiologie", centers: { "București": 832, "Cluj-Napoca": 815 } },
        { name: "Medicină internă", centers: { "București": 720, "Cluj-Napoca": 710 } },
        { name: "Medicină de familie", centers: { "București": 590, "Cluj-Napoca": 580 } },
      ],
    },
  },
  "content-lexicon.json": { stopwords: ["si", "in", "la", "este"], idf: { fevs: 5, ieca: 5, insuf: 4 } },
};

export async function makeTestContext({ files = FIXTURE_V2_FILES, fetchImpl = null } = {}) {
  const fetcher = async (url) => {
    const clean = url.split("?")[0].replace(/^content\//, "");
    const hit = files[clean];
    if (!hit) return { ok: false, status: 404 };
    return { ok: true, status: 200, json: async () => structuredClone(hit) };
  };
  const content = new ContentStore("content/", fetcher);
  await content.load();
  const data = new InMemoryData();
  const community = new Community(data, { fetchImpl });
  const navLog = [];
  const ctx = {
    content, data, community, navLog,
    record(id) {
      if (id.startsWith("u-")) { const q = data.get("questions", id.slice(2)); return q && !q.pendingDeletion ? userRecord(q) : null; }
      if (id.startsWith("c-")) { const q = data.get("community", parseInt(id.slice(2), 10)); return q ? communityRecord(q) : null; }
      const q = content.questions.get(id);
      return q ? bankRecord(q) : null;
    },
    records(ids) { return new Map(ids.map((id) => [id, ctx.record(id)]).filter(([, r]) => r)); },
    go(p) { navLog.push(["go", p]); },
    replace(p) { navLog.push(["replace", p]); },
    back() { navLog.push(["back"]); },
    refresh() { navLog.push(["refresh"]); },
  };
  return ctx;
}
