// Read-only learning content (Format v2, legal-scrubbed, lazy per-chapter question loading).
// Mirrors GenMed/Content/ContentStore.swift. Backward-compatible with Format 1 in tests.
import { LETTERS } from "./domain.js";
import { log } from "./diagnostics.js";

export const SUPPORTED_FORMAT = 2;

export class ContentError extends Error {
  constructor(message, extra = {}) {
    super(message);
    Object.assign(this, extra);
  }
}

const LETTER_SET = new Set(LETTERS);

/** Structural check; malformed questions are dropped at load instead of breaking a quiz. */
export function isWellFormed(q) {
  const rationales = q.optionRationales ?? q.evidence;
  return Array.isArray(q.options) && q.options.length === 5 &&
    (!rationales || (Array.isArray(rationales) && rationales.length === 5)) &&
    Array.isArray(q.correct) && q.correct.length >= 1 && q.correct.length <= 4 &&
    q.correct.every((L) => LETTER_SET.has(L)) &&
    typeof q.stem === "string" && q.stem.length > 0;
}

/** Validates a list of questions against the index: returns {questions: Map, byChapter: Map, dropped}. Pure, unit-tested. */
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
    this.questionFilesLoaded = new Set();
    this.questionFilePromises = new Map();
    this.lockedChapters = new Set();
    this.lexiconPromise = null;
    this.cutoffsPromise = null;
  }

  async get(name, versioned = true) {
    const url = `${this.base}${name}.json${versioned && this.index ? `?v=${encodeURIComponent(this.index.version)}` : ""}`;
    let res;
    try {
      res = await this.fetch(url, { cache: versioned ? "default" : "no-cache" });
    } catch (e) {
      throw new ContentError(`Conținutul nu a putut fi descărcat (${e.message}). Verifică conexiunea la server.`);
    }
    if (res.status === 402) {
      let body = null;
      try { body = await res.json(); } catch { /* ignore */ }
      throw new ContentError(body?.error ?? "Capitol disponibil în genMed Pro.", { status: 402, code: "pro_required", chapter: body?.chapter });
    }
    if (!res.ok) throw new ContentError(`Lipsește fișierul de conținut „${name}.json” (HTTP ${res.status}).`, { status: res.status });
    try { return await res.json(); } catch { throw new ContentError(`Fișierul de conținut „${name}.json” este deteriorat.`); }
  }

  async load() {
    this.index = await this.get("content-index", false);
    if (!this.index || typeof this.index.format !== "number" || !Array.isArray(this.index.chapters)) {
      throw new ContentError("Indexul conținutului este invalid.");
    }
    if (this.index.format > SUPPORTED_FORMAT) {
      throw new ContentError(`Conținutul are formatul ${this.index.format}, mai nou decât această versiune a aplicației.`);
    }
    if (this.index.format === 1) {
      const { questions, byChapter, dropped } = indexQuestions(this.index, await this.get("content-questions"));
      Object.assign(this, { questions, byChapter, dropped });
      for (const ch of this.index.chapters) this.questionFilesLoaded.add(ch.id);
    } else {
      // Format v2: load all 39 small chapter question files in parallel (cached by browser + SW)
      await this.ensureQuestions(this.index.chapters.map((c) => c.id));
    }
    if (this.dropped) log("content", "error", `Dropped ${this.dropped} malformed questions`);
    log("content", "info", `Content v${this.index.format} (${this.index.version}): ${this.questions.size} questions, ${this.index.chapters.length} chapters`);
  }

  /** Lazily loads question files for specific chapter IDs (Format v2). */
  async ensureQuestions(chapterIDs) {
    const missing = [...new Set(chapterIDs)].filter((cid) => this.chapterInfo(cid) && !this.questionFilesLoaded.has(cid));
    if (!missing.length) return;
    await Promise.all(missing.map((cid) => {
      if (!this.questionFilePromises.has(cid)) {
        const p = this.get(`content-questions-${cid}`).then((list) => {
          if (!Array.isArray(list)) throw new ContentError(`Banca capitolului ${cid} este invalidă.`);
          const ids = [];
          for (const q of list) {
            if (!q || !isWellFormed(q) || q.chapter !== cid || this.questions.has(q.id)) { this.dropped++; continue; }
            this.questions.set(q.id, q);
            ids.push(q.id);
          }
          this.byChapter.set(cid, ids);
          this.lockedChapters.delete(cid);
          this.questionFilesLoaded.add(cid);
        }).catch((e) => {
          this.questionFilePromises.delete(cid);
          if (e?.status === 402 || e?.code === "pro_required") {
            this.lockedChapters.add(cid);
            this.byChapter.set(cid, []);
            this.questionFilesLoaded.add(cid);
            return;
          }
          throw e;
        });
        this.questionFilePromises.set(cid, p);
      }
      return this.questionFilePromises.get(cid);
    }));
  }

  isChapterLocked(cid) { return this.lockedChapters.has(cid); }

  /** Re-fetches previously paywall-locked chapters after a user signs in or activates Pro. */
  async reloadUnlocked() {
    if (!this.lockedChapters.size) return;
    const ids = [...this.lockedChapters];
    for (const cid of ids) {
      this.lockedChapters.delete(cid);
      this.questionFilesLoaded.delete(cid);
      this.chapterCache.delete(cid);
    }
    await this.ensureQuestions(ids);
  }

  get chapters() { return this.index?.chapters ?? []; }
  get books() { return this.index?.books ?? []; }
  get totalQuestions() { return this.questions.size || this.index?.totalQuestions || 0; }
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

  cutoffs() {
    if (!this.cutoffsPromise) {
      this.cutoffsPromise = this.get("content-cutoffs").catch(() => ({ drills: [], roCutoffs: null }));
    }
    return this.cutoffsPromise;
  }

  citation({ chapterID, heading = null, page = null, printedPages = null }) {
    const ch = this.chapterInfo(chapterID);
    return {
      bookTitle: ch ? this.book(ch.book)?.short ?? this.book(ch.book)?.title ?? "" : "",
      chapterTitle: ch?.title ?? "",
      chapterID,
      heading,
      page,
      printedPages: printedPages ?? (page ? [page] : []),
    };
  }
}

/** A question as the quiz screens need it, whatever its source (bank, own, community). Same ids as iOS. */
export function bankRecord(q) {
  const rationales = q.optionRationales ?? q.evidence ?? ["", "", "", "", ""];
  return {
    id: q.id,
    kind: q.kind ?? "single",
    pattern: q.pattern ?? "recall",
    stem: q.stem,
    options: q.options,
    correct: q.correct,
    chapterID: q.chapter,
    page: q.page,
    printedPages: q.printedPages ?? (q.page ? [q.page] : []),
    heading: q.heading ?? "",
    hint: q.hint ?? "",
    explanation: q.explanation ?? "",
    optionRationales: rationales,
    evidence: rationales,
    conceptIds: q.conceptIds ?? [],
    verifiedBy: q.verifiedBy ?? "ai_dual",
    source: "bank",
    author: null,
  };
}

export function userRecord(q) {
  return {
    id: `u-${q.id}`, kind: "user", pattern: "recall", stem: q.stem, options: q.options, correct: [...q.correct].sort(),
    chapterID: q.chapterID ?? null, page: null, printedPages: [], heading: null, hint: "",
    explanation: q.explanation ?? "", optionRationales: ["", "", "", "", ""], evidence: ["", "", "", "", ""],
    conceptIds: [], verifiedBy: "user", source: "mine", author: null,
  };
}

export function communityRecord(q) {
  return {
    id: `c-${q.remoteID}`, kind: "community", pattern: "recall", stem: q.stem, options: q.options, correct: [...q.correct].sort(),
    chapterID: q.chapterID ?? null, page: null, printedPages: [], heading: null, hint: "",
    explanation: q.explanation ?? "", optionRationales: ["", "", "", "", ""], evidence: ["", "", "", "", ""],
    conceptIds: [], verifiedBy: "community", source: "community", author: q.author,
  };
}
