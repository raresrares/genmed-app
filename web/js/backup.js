// Backup export/restore in exactly the iOS format (GenMed/Persistence/Backup.swift), so a backup made on the iPhone
// restores in the browser and vice versa. Dates: ISO 8601 UTC without fractional seconds (what Swift's .iso8601
// decoder accepts). Pure functions over plain records: unit-tested in Node.

export const FORMAT = 1;
export const APP = "genMed";

export const isoUTC = (ms) => new Date(ms).toISOString().replace(/\.\d{3}Z$/, "Z");

function ms(value, what) {
  const t = typeof value === "number" ? value : Date.parse(value);
  if (!Number.isFinite(t)) throw new BackupError(`dată invalidă (${what})`);
  return t;
}

export class BackupError extends Error {}

const opt = (v) => (v === undefined ? null : v);

/** collections: {tests, answers, notes, questions, decks, cards, recall, cloze, events} as stored in IndexedDB. */
export function exportBackup(c, contentVersion, now = Date.now()) {
  const answersByTest = new Map();
  for (const a of c.answers) {
    if (!answersByTest.has(a.testId)) answersByTest.set(a.testId, []);
    answersByTest.get(a.testId).push(a);
  }
  const strip = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== null && v !== undefined));
  const file = {
    format: FORMAT,
    app: APP,
    exportedAt: isoUTC(now),
    contentVersion: contentVersion ?? undefined,
    tests: [...c.tests].sort((a, b) => a.createdAt - b.createdAt).map((t) => strip({
      id: t.id, title: t.title, mode: t.mode, createdAt: isoUTC(t.createdAt),
      finishedAt: t.finishedAt != null ? isoUTC(t.finishedAt) : null, live: t.live, timeLimit: t.timeLimit,
      items: t.items, flagged: t.flagged, currentIndex: t.currentIndex,
      score: t.score, maxScore: t.maxScore, exactCount: t.exactCount,
      answers: (answersByTest.get(t.id) ?? []).sort((a, b) => a.answeredAt - b.answeredAt).map((a) => ({
        qid: a.qid, selected: a.selected, exact: a.exact, points: a.points, maxPoints: a.maxPoints, answeredAt: isoUTC(a.answeredAt),
      })),
    })),
    notes: c.notes.map((n) => strip({
      id: n.id, title: n.title, body: n.body, tags: n.tags, chapterID: n.chapterID, pid: n.pid, page: n.page,
      createdAt: isoUTC(n.createdAt), updatedAt: isoUTC(n.updatedAt),
    })),
    questions: c.questions.filter((q) => !q.pendingDeletion).map((q) => strip({
      id: q.id, stem: q.stem, options: q.options, correct: q.correct, explanation: q.explanation ?? "", chapterID: q.chapterID,
      visibility: q.visibility, createdAt: isoUTC(q.createdAt), updatedAt: isoUTC(q.updatedAt),
    })),
    decks: c.decks.map((d) => ({
      id: d.id, name: d.name, createdAt: isoUTC(d.createdAt),
      cards: c.cards.filter((k) => k.deckId === d.id).map((k) => strip({
        id: k.id, front: k.front, back: k.back, chapterID: k.chapterID, pid: k.pid, page: k.page, ease: k.ease,
        intervalDays: k.intervalDays, reps: k.reps, lapses: k.lapses, due: isoUTC(k.due), createdAt: isoUTC(k.createdAt),
      })),
    })),
    recall: c.recall.map((r) => ({
      id: r.id, sectionKey: r.sectionKey, heading: r.heading, chapterID: r.chapterID, answer: r.answer,
      result: strip({ ...r.result, warning: opt(r.result.warning) }), createdAt: isoUTC(r.createdAt),
    })),
    cloze: c.cloze.map((z) => ({ pid: z.pid, chapterID: z.chapterID, right: z.right, total: z.total, createdAt: isoUTC(z.createdAt) })),
    events: c.events.map((e) => ({ kind: e.kind, at: isoUTC(e.at) })),
  };
  if (file.contentVersion === undefined) delete file.contentVersion;
  return JSON.stringify(file, null, 2);
}

const isPerm = (p) => Array.isArray(p) && p.length === 5 && [...p].sort().join() === "0,1,2,3,4";

/** Parses and validates a backup file; throws BackupError with a Romanian message. */
export function parseBackup(text) {
  let f;
  try { f = JSON.parse(text); } catch { throw new BackupError("Fișierul nu este o copie de siguranță genMed (JSON invalid)."); }
  if (!f || typeof f !== "object" || f.app !== APP) throw new BackupError("Fișierul nu este o copie de siguranță genMed (alt format).");
  if (typeof f.format !== "number") throw new BackupError("Fișierul nu este o copie de siguranță genMed (lipsește formatul).");
  if (f.format > FORMAT) throw new BackupError(`Copia de siguranță are formatul ${f.format}, mai nou decât această aplicație.`);
  for (const k of ["tests", "notes", "questions", "decks", "recall", "cloze", "events"]) {
    if (!Array.isArray(f[k])) throw new BackupError(`Copia de siguranță conține date invalide: lipsește „${k}”.`);
  }
  for (const q of f.questions) {
    if (!Array.isArray(q.options) || q.options.length !== 5 || !Array.isArray(q.correct) || q.correct.length < 1 || q.correct.length > 4) {
      throw new BackupError(`Copia de siguranță conține date invalide: grila „${String(q.stem ?? "").slice(0, 40)}”.`);
    }
  }
  for (const t of f.tests) {
    if (!Array.isArray(t.items) || t.items.some((i) => !isPerm(i.perm))) {
      throw new BackupError(`Copia de siguranță conține date invalide: testul „${t.title}”.`);
    }
  }
  return f;
}

/** Converts a parsed backup into IndexedDB records (store -> list). Shared questions come back as private. */
export function backupToRecords(f) {
  const out = { tests: [], answers: [], notes: [], questions: [], decks: [], cards: [], recall: [], cloze: [], events: [] };
  for (const t of f.tests) {
    out.tests.push({
      id: t.id, title: t.title, mode: t.mode, createdAt: ms(t.createdAt, "test"), finishedAt: t.finishedAt ? ms(t.finishedAt, "test") : null,
      live: !!t.live, timeLimit: t.timeLimit ?? 0, items: t.items, flagged: t.flagged ?? [], currentIndex: t.currentIndex ?? 0,
      score: t.score ?? null, maxScore: t.maxScore ?? null, exactCount: t.exactCount ?? null,
    });
    for (const a of t.answers ?? []) {
      out.answers.push({ id: `${t.id}|${a.qid}`, testId: t.id, qid: a.qid, selected: a.selected, exact: !!a.exact, points: a.points,
                         maxPoints: a.maxPoints, answeredAt: ms(a.answeredAt, "răspuns") });
    }
  }
  for (const n of f.notes) {
    out.notes.push({ id: n.id, title: n.title, body: n.body ?? "", tags: n.tags ?? [], chapterID: n.chapterID ?? null, pid: n.pid ?? null,
                     page: n.page ?? null, createdAt: ms(n.createdAt, "notiță"), updatedAt: ms(n.updatedAt ?? n.createdAt, "notiță") });
  }
  for (const q of f.questions) {
    out.questions.push({ id: q.id, stem: q.stem, options: q.options, correct: q.correct, explanation: q.explanation ?? "",
                         chapterID: q.chapterID ?? null, visibility: "private", createdAt: ms(q.createdAt, "grilă"),
                         updatedAt: ms(q.updatedAt ?? q.createdAt, "grilă"), remoteID: null, needsSync: false, pendingDeletion: false });
  }
  for (const d of f.decks) {
    out.decks.push({ id: d.id, name: d.name, createdAt: ms(d.createdAt, "set") });
    for (const k of d.cards ?? []) {
      out.cards.push({ id: k.id, deckId: d.id, front: k.front, back: k.back, chapterID: k.chapterID ?? null, pid: k.pid ?? null,
                       page: k.page ?? null, ease: k.ease, intervalDays: k.intervalDays, reps: k.reps, lapses: k.lapses,
                       due: ms(k.due, "card"), createdAt: ms(k.createdAt, "card") });
    }
  }
  for (const r of f.recall) {
    out.recall.push({ id: r.id, sectionKey: r.sectionKey, heading: r.heading, chapterID: r.chapterID, answer: r.answer,
                      score: r.result?.score ?? 0, result: r.result, grader: r.result?.grader ?? "builtin", createdAt: ms(r.createdAt, "recall") });
  }
  f.cloze.forEach((z, i) => out.cloze.push({ id: `${ms(z.createdAt, "completare")}-${i}`, pid: z.pid, chapterID: z.chapterID,
                                             right: z.right, total: z.total, createdAt: ms(z.createdAt, "completare") }));
  f.events.forEach((e, i) => out.events.push({ id: `${ms(e.at, "activitate")}-${i}`, kind: e.kind, at: ms(e.at, "activitate") }));
  return out;
}
