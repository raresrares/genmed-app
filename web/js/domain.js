// Pure learning logic of genMed, ported 1:1 from the iOS app (GenMed/Domain/*.swift) so both apps
// score, schedule and grade identically. No DOM, no storage: everything here is unit-tested in Node.

export const LETTERS = ["A", "B", "C", "D", "E"];
const LETTER_SET = new Set(LETTERS);

// ---------------------------------------------------------------- text

/** Lower-case, compatibility-decomposed, combining marks removed ("Ţesut" -> "tesut"). */
export function fold(s) {
  return String(s).toLowerCase().normalize("NFKD").replace(/\p{Mn}/gu, "");
}

/** ASCII alphanumeric runs of the folded text. */
export function words(s) {
  return fold(s).match(/[a-z0-9]+/g) ?? [];
}

/** Six-letter stems of the content words (length ≥ 4, not a stop word, not a number). */
export function contentStems(s, stopwords, length = 6) {
  return words(s).filter((w) => w.length >= 4 && !stopwords.has(w) && !/^[0-9]+$/.test(w)).map((w) => w.slice(0, length));
}

/** Splits on sentence ends followed by an upper-case letter or "(". */
export function sentences(text) {
  const t = String(text).split(/\s+/).filter(Boolean).join(" ");
  return t.split(/(?<=[.;!?])\s+(?=[\p{Lu}(])/u).filter(Boolean);
}

/** Accent-insensitive "contains" for search fields. */
export function matches(haystack, query) {
  const q = fold(query).trim();
  return !q || fold(haystack).includes(q);
}

// ---------------------------------------------------------------- scoring

export const maxPoints = (correctCount) => (correctCount === 1 ? 4 : 5);

/** Residency scoring: CS 4 points or 0; CM 1 point per option judged right, 0 if fewer than 2 or more than 4 marked. */
export function grade(correct, selected) {
  const c = new Set(correct);
  const s = new Set(selected.filter((L) => LETTER_SET.has(L)));
  const exact = c.size === s.size && [...c].every((L) => s.has(L));
  if (c.size === 1) return { exact, points: exact ? 4 : 0, maxPoints: 4 };
  if (s.size < 2 || s.size > 4) return { exact, points: 0, maxPoints: 5 };
  return { exact, points: LETTERS.filter((L) => s.has(L) === c.has(L)).length, maxPoints: 5 };
}

/** 4 hours for 200 questions, scaled. */
export const examTimeLimit = (n) => Math.round((4 * 3600 * n) / 200);

/** Fill-in-the-blank: case and diacritics ignored; one typo allowed for terms of 6+ letters. */
export function clozeCorrect(answer, expected) {
  const a = [...fold(answer).trim()];
  const b = [...fold(expected).trim()];
  if (a.join("") === b.join("")) return true;
  if (b.length < 6 || Math.abs(a.length - b.length) > 1) return false;
  let i = 0, j = 0, edits = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) { i++; j++; continue; }
    if (++edits > 1) return false;
    if (a.length > b.length) i++;
    else if (b.length > a.length) j++;
    else { i++; j++; }
  }
  return edits + (a.length - i) + (b.length - j) <= 1;
}

// ---------------------------------------------------------------- permutations

/** perm[i] is the original option shown at screen position i. */
export const toOriginal = (perm, screenLetters) =>
  screenLetters.map((L) => LETTERS.indexOf(L)).filter((i) => i >= 0).map((i) => LETTERS[perm[i]]).sort();

export const toScreen = (perm, originalLetters) =>
  originalLetters.map((L) => LETTERS.indexOf(L)).filter((o) => o >= 0).map((o) => perm.indexOf(o))
    .filter((i) => i >= 0).map((i) => LETTERS[i]).sort();

// ---------------------------------------------------------------- spaced repetition (SM-2)

export const REVIEW_GRADES = [
  { value: 0, label: "Din nou" }, { value: 1, label: "Greu" }, { value: 2, label: "Bine" }, { value: 3, label: "Ușor" },
];
export const MIN_EASE = 1.3;
const DAY = 86_400_000;

/** schedule: {ease, intervalDays, reps, lapses, due(ms)}; grade 0 again, 1 hard, 2 good, 3 easy. */
export function sm2(s, g, now) {
  const n = { ...s };
  if (g === 0) {
    n.reps = 0; n.lapses = s.lapses + 1; n.intervalDays = 0;
    n.ease = Math.max(MIN_EASE, s.ease - 0.2);
    n.due = now + 600_000;
    return n;
  }
  if (s.reps === 0) n.intervalDays = g === 3 ? 3 : 1;
  else if (s.reps === 1) n.intervalDays = g === 1 ? 3 : 6;
  else n.intervalDays = s.intervalDays * (g === 1 ? 1.2 : g === 2 ? s.ease : s.ease * 1.3);
  n.ease = Math.max(MIN_EASE, s.ease + (g === 1 ? -0.15 : g === 3 ? 0.15 : 0));
  n.reps = s.reps + 1;
  n.due = now + n.intervalDays * DAY;
  return n;
}

export function sm2Preview(s, g, now) {
  const seconds = (sm2(s, g, now).due - now) / 1000;
  if (seconds < 3600) return `${Math.round(seconds / 60)} min`;
  const days = seconds / 86400;
  if (days < 30) return `${Math.round(days)} z`;
  return `${formatDecimal(days / 30, 0, 1)} luni`;
}

export const newSchedule = (now) => ({ ease: 2.5, intervalDays: 0, reps: 0, lapses: 0, due: now });

// ---------------------------------------------------------------- wrong-question review (Leitner)

export const BOX_DAYS = [0, 1, 3, 7];

/** attempts: [{qid, exact, at(ms)}] -> Map qid -> state, for every question ever answered wrong. */
export function wrongStates(attempts) {
  const out = new Map();
  for (const a of [...attempts].sort((x, y) => x.at - y.at)) {
    const s = out.get(a.qid);
    if (s) {
      out.set(a.qid, a.exact
        ? { ...s, correctStreak: s.correctStreak + 1, lastAnswer: a.at }
        : { ...s, lastWrong: a.at, correctStreak: 0, lastAnswer: a.at, timesWrong: s.timesWrong + 1 });
    } else if (!a.exact) {
      out.set(a.qid, { qid: a.qid, lastWrong: a.at, correctStreak: 0, lastAnswer: a.at, timesWrong: 1 });
    }
  }
  return out;
}

export const isMastered = (s) => s.correctStreak >= 3;
export const dueDate = (s) => s.lastAnswer + BOX_DAYS[Math.min(s.correctStreak, BOX_DAYS.length - 1)] * DAY;
export const isDue = (s, now) => !isMastered(s) && dueDate(s) <= now;

/** Due questions, most often missed first, then the longest-waiting. */
export function dueQueue(attempts, now) {
  return [...wrongStates(attempts).values()].filter((s) => isDue(s, now))
    .sort((a, b) => b.timesWrong - a.timesWrong || dueDate(a) - dueDate(b)).map((s) => s.qid);
}

// ---------------------------------------------------------------- streak

/** Local calendar day key in a given IANA time zone (the browser's by default). */
export function dayKey(ms, timeZone) {
  return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(ms);
}

function previousDay(key) {
  const d = new Date(`${key}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
}

/** Consecutive local days with study activity, ending today (or yesterday if nothing yet today). */
export function streak(dates, now, timeZone) {
  const days = new Set(dates.map((d) => dayKey(d, timeZone)));
  let day = dayKey(now, timeZone);
  if (!days.has(day)) {
    day = previousDay(day);
    if (!days.has(day)) return 0;
  }
  let n = 0;
  while (days.has(day)) { n++; day = previousDay(day); }
  return n;
}

// ---------------------------------------------------------------- test building

export class TestBuildError extends Error {}

/**
 * config: {mode, count, shuffleQuestions, shuffleOptions, timeLimit?}
 * pool: candidate ids; lookup: Map id -> record {correct, chapterID, page}; chapterOrder: id -> number.
 * random: () => [0,1) (injectable for tests).
 */
export function buildTest(config, pool, lookup, chapterOrder, random = Math.random) {
  const unique = [...new Set(pool)].filter((id) => lookup.has(id));
  if (!unique.length) throw new TestBuildError("Nu există grile pentru selecția aleasă.");
  const n = Math.max(1, Math.min(config.count, unique.length));
  let chosen = shuffle(unique, random).slice(0, n);
  if (!config.shuffleQuestions) {
    const key = (id) => {
      const q = lookup.get(id);
      return [q.correct.length === 1 ? 0 : 1, chapterOrder(q.chapterID ?? ""), q.page ?? 0, id];
    };
    chosen.sort((a, b) => compareTuples(key(a), key(b)));
  }
  const items = chosen.map((qid) => ({ qid, perm: config.shuffleOptions ? shuffle([0, 1, 2, 3, 4], random) : [0, 1, 2, 3, 4] }));
  const timeLimit = config.timeLimit ?? (config.mode === "exam" ? examTimeLimit(n) : 0);
  return { items, timeLimit, poolSize: unique.length };
}

function compareTuples(a, b) {
  for (let i = 0; i < a.length; i++) {
    if (a[i] < b[i]) return -1;
    if (a[i] > b[i]) return 1;
  }
  return 0;
}

export function shuffle(arr, random = Math.random) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// ---------------------------------------------------------------- recall grading (key ideas)

/**
 * On-device key-idea matcher (same as KeywordRecallGrader in Swift and grade_recall_builtin in server.py).
 * lexicon: {stopwords: [...], idf: {stem: weight}}.
 */
export function gradeRecall(lexicon, ideas, originalText, answer) {
  const stop = lexicon._stopSet ?? (lexicon._stopSet = new Set(lexicon.stopwords));
  const idf = (stem) => lexicon.idf[stem] ?? 3;
  const answerStems = new Set(contentStems(answer, stop));
  const verdicts = [];
  for (const idea of ideas) {
    const stems = [...new Set(contentStems(idea, stop))];
    if (!stems.length) continue;
    const total = stems.reduce((t, s) => t + idf(s), 0);
    const hit = stems.filter((s) => answerStems.has(s)).reduce((t, s) => t + idf(s), 0);
    const f = total > 0 ? hit / total : 0;
    verdicts.push({ idea, status: f >= 0.5 ? "covered" : f >= 0.25 ? "partial" : "missing" });
  }
  const weight = { covered: 1, partial: 0.5, missing: 0 };
  const score = Math.round((100 * verdicts.reduce((t, v) => t + weight[v.status], 0)) / Math.max(verdicts.length, 1));

  const counts = new Map();
  for (const s of contentStems(originalText, stop)) counts.set(s, (counts.get(s) ?? 0) + 1);
  const rank = (s) => (lexicon.idf[s] ?? 0) * (1 + Math.log(counts.get(s)));
  const ranked = [...counts.keys()].sort((a, b) => rank(b) - rank(a) || (a < b ? -1 : a > b ? 1 : 0)).slice(0, 25);
  const surface = new Map();
  for (const t of String(originalText).split(/[^\p{L}-]+/u)) {
    if ([...t].length < 4) continue;
    const stem = fold(t).slice(0, 6);
    if (!surface.has(stem)) surface.set(stem, t);
  }
  return {
    score,
    ideas: verdicts,
    missingTerms: ranked.filter((s) => !answerStems.has(s)).slice(0, 12).map((s) => surface.get(s) ?? s),
    foundTerms: ranked.filter((s) => answerStems.has(s)).slice(0, 12).map((s) => surface.get(s) ?? s),
    errors: [],
    feedback: "Evaluare automată pe dispozitiv: fiecare idee esențială este căutată în răspunsul tău după termenii ei cheie " +
      "(fără diacritice, după rădăcina cuvântului). Nu verifică dacă afirmațiile tale sunt corecte.",
    grader: "builtin",
  };
}

// ---------------------------------------------------------------- validation

export function validateQuestion(stem, options, correct) {
  if (!String(stem).trim()) return "Scrie enunțul grilei.";
  const opts = options.map((o) => String(o).trim());
  if (opts.length !== 5 || opts.some((o) => !o)) return "Completează toate cele 5 variante.";
  if (new Set(opts.map(fold)).size < 5) return "Variantele trebuie să fie diferite.";
  if (correct.length < 1 || correct.length > 4) return "Alege între 1 și 4 variante corecte.";
  return null;
}

/** Same rules as the iOS app: HTTPS, or HTTP for this machine / local network. Returns a normalised URL or null. */
export function validateServer(text) {
  let s = String(text).trim();
  while (s.endsWith("/")) s = s.slice(0, -1);
  let u;
  try { u = new URL(s); } catch { return null; }
  if (u.search || u.hash || !u.hostname) return null;
  const host = u.hostname.toLowerCase();
  const local = host === "localhost" || host === "127.0.0.1" || host === "[::1]" || host.endsWith(".local");
  if (u.protocol === "https:" || (u.protocol === "http:" && local)) return s;
  return null;
}

// ---------------------------------------------------------------- Romanian formatting

const RO = "ro-RO";
export const formatNumber = (n) => new Intl.NumberFormat(RO).format(n);

export function formatDecimal(x, min, max) {
  return new Intl.NumberFormat(RO, { minimumFractionDigits: min, maximumFractionDigits: max }).format(x);
}

/** Romanian plural for counted nouns: 1 grilă, 2 grile, 20 de grile, 101 grile. */
export function count(n, one, few) {
  if (n === 1) return `1 ${one}`;
  const rem = n % 100;
  if (n === 0 || (rem >= 1 && rem <= 19)) return `${formatNumber(n)} ${few}`;
  return `${formatNumber(n)} de ${few}`;
}

/** "37%", "0,4%", "<0,1%". */
export function percent(part, whole) {
  if (!(whole > 0) || !(part > 0)) return "0%";
  const p = (100 * part) / whole;
  if (p < 0.1) return `<${formatDecimal(0.1, 1, 1)}%`;
  if (p < 1) return `${formatDecimal(p, 1, 1)}%`;
  return `${Math.round(p)}%`;
}

export function duration(seconds) {
  const s = Math.max(0, Math.floor(seconds));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60;
  const p2 = (x) => String(x).padStart(2, "0");
  return h > 0 ? `${h}:${p2(m)}:${p2(r)}` : `${p2(m)}:${p2(r)}`;
}

export function shortDate(ms) {
  return new Intl.DateTimeFormat(RO, { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }).format(ms);
}

export function dayDate(ms) {
  return new Intl.DateTimeFormat(RO, { day: "numeric", month: "short", year: "numeric" }).format(ms);
}

export function relative(ms, now = Date.now()) {
  const rtf = new Intl.RelativeTimeFormat(RO, { numeric: "auto" });
  const s = Math.round((ms - now) / 1000);
  const abs = Math.abs(s);
  if (abs < 60) return rtf.format(s, "second");
  if (abs < 3600) return rtf.format(Math.round(s / 60), "minute");
  if (abs < 86400) return rtf.format(Math.round(s / 3600), "hour");
  return rtf.format(Math.round(s / 86400), "day");
}
