// Read-only learning content: the same JSON bundle the iOS app ships (built by ios/tools/build_content.py),
// served by the server at /genmed/content/. Mirrors GenMed/Content/ContentStore.swift.
import { LETTERS } from "./domain.js";
import { log } from "./diagnostics.js";

export const SUPPORTED_FORMAT = 1;

export class ContentError extends Error {}

const LETTER_SET = new Set(LETTERS);

/** Structural check; malformed questions are dropped at load instead of breaking a quiz. */
export function isWellFormed(q) {
  return Array.isArray(q.options) && q.options.length === 5 && Array.isArray(q.evidence) && q.evidence.length === 5 &&
    Array.isArray(q.correct) && q.correct.length >= 1 && q.correct.length <= 4 && q.correct.every((L) => LETTER_SET.has(L)) &&
    typeof q.stem === "string" && q.stem.length > 0;
}

/** Validates the bank against the index: returns {questions: Map, byChapter: Map, dropped}. Pure, unit-tested. */
export function indexQuestions(index, all) {
  if (!index || typeof index.format !== "number" || !Array.isArray(index.chapters)) throw new ContentError("Indexul conținutului este invalid.");
  if (index.format > SUPPORTED_FORMAT) throw new ContentError(`Conținutul are formatul ${index.format}, mai nou decât această versiune a aplicației.`);
  if (!Array.isArray(all)) throw new ContentError("Banca de grile este invalidă.");
  const known = new Set(index.chapters.map((c) => c.id));
  const questions = new Map(), byChapter = new Map();
  let dropped = 0;
  for (const q of all) {
    if (!q || !isWellFormed(q) || !known.has(q.chapter) || questions.has(q.id)) { dropped++; continue; }
    questions.set(q.id, q);
    if (!byChapter.has(q.chapter)) byChapter.set(q.chapter, []);
    byChapter.get(q.chapter).push(q.id);
  }
  return { questions, byChapter, dropped };
}

export class ContentStore {
  constructor(base = "content/", fetchImpl = (...a) => fetch(...a)) {
    this.base = base;
    this.fetch = fetchImpl;
    this.index = null;
    this.questions = new Map();
    this.byChapter = new Map();
    this.dropped = 0;
    this.chapterCache = new Map();
    this.lexiconPromise = null;
  }

  async get(name, versioned = true) {
    const url = `${this.base}${name}.json${versioned && this.index ? `?v=${encodeURIComponent(this.index.version)}` : ""}`;
    let res;
    try {
      res = await this.fetch(url, { cache: versioned ? "default" : "no-cache" });
    } catch (e) {
      throw new ContentError(`Conținutul nu a putut fi descărcat (${e.message}). Verifică conexiunea la server.`);
    }
    if (!res.ok) throw new ContentError(`Lipsește fișierul de conținut „${name}.json” (HTTP ${res.status}). Rulează ios/tools/build_content.py.`);
    try { return await res.json(); } catch { throw new ContentError(`Fișierul de conținut „${name}.json” este deteriorat.`); }
  }

  async load() {
    this.index = await this.get("content-index", false);
    const { questions, byChapter, dropped } = indexQuestions(this.index, await this.get("content-questions"));
    Object.assign(this, { questions, byChapter, dropped });
    if (dropped) log("content", "error", `Dropped ${dropped} malformed questions`);
    log("content", "info", `Content ${this.index.version}: ${questions.size} questions, ${this.index.chapters.length} chapters`);
  }

  get chapters() { return this.index?.chapters ?? []; }
  get books() { return this.index?.books ?? []; }
  chapterInfo(id) { return this.chapters.find((c) => c.id === id) ?? null; }
  book(id) { return this.books.find((b) => b.id === id) ?? null; }
  chaptersInBook(book) { return this.chapters.filter((c) => c.book === book); }
  chapterOrder(id) { const i = this.chapters.findIndex((c) => c.id === id); return i < 0 ? Number.MAX_SAFE_INTEGER : i; }

  chapter(id) {
    if (!this.chapterInfo(id)) return Promise.reject(new ContentError(`Capitolul ${id} nu există în conținut.`));
    if (!this.chapterCache.has(id)) {
      const p = this.get(`content-chapter-${id}`);
      p.catch(() => this.chapterCache.delete(id));
      this.chapterCache.set(id, p);
    }
    return this.chapterCache.get(id);
  }

  lexicon() {
    if (!this.lexiconPromise) {
      this.lexiconPromise = this.get("content-lexicon");
      this.lexiconPromise.catch(() => { this.lexiconPromise = null; });
    }
    return this.lexiconPromise;
  }

  citation({ chapterID, heading = null, page = null, pid = null, quote = null }) {
    const ch = this.chapterInfo(chapterID);
    return { bookTitle: ch ? this.book(ch.book)?.title ?? "" : "", chapterTitle: ch?.title ?? "", chapterID, heading, page, pid, quote };
  }
}

/** A question as the quiz screens need it, whatever its source (bank, own, community). Same ids as iOS. */
export function bankRecord(q) {
  return { id: q.id, stem: q.stem, options: q.options, correct: q.correct, chapterID: q.chapter, page: q.page,
           heading: q.heading, pid: q.pid, explanation: q.explanation, evidence: q.evidence, source: "bank", author: null };
}

export function userRecord(q) {
  return { id: `u-${q.id}`, stem: q.stem, options: q.options, correct: [...q.correct].sort(), chapterID: q.chapterID ?? null,
           page: null, heading: null, pid: null, explanation: q.explanation ?? "", evidence: ["", "", "", "", ""], source: "mine", author: null };
}

export function communityRecord(q) {
  return { id: `c-${q.remoteID}`, stem: q.stem, options: q.options, correct: [...q.correct].sort(), chapterID: q.chapterID ?? null,
           page: null, heading: null, pid: null, explanation: q.explanation ?? "", evidence: ["", "", "", "", ""], source: "community",
           author: q.author };
}
