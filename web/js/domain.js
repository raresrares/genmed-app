// Pure learning logic of genMed v2 (ported 1:1 with iOS GenMed/Domain/*.swift).
// No DOM, no storage: everything here is unit-tested in Node.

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

/** Splits text into normal and AMBOSS-style exam-trap spans (negations, absolutes, numeric cutoffs). */
const TRAP_RX = /(\b(?:NU|nu\s+este|nu\s+sunt|nu\s+se|cu\s+excep[tț]ia|except[aâ]nd|fals[aăe]?|incorect[aăe]?|eronat[aăe]?|exclusiv|doar|numai|[iî]ntotdeauna|niciodat[aă]|obligatoriu)\b|[<>≤≥]\s*\d+(?:[.,]\d+)?(?:\s*(?:%|mg\/dL|mg|g\/dL|mmHg|mmol\/L|UI|mL|cm|mm|bpm|ani|zile|ore|luni))?|\b\d+(?:[.,]\d+)?\s*(?:%|mg\/dL|g\/dL|mmHg|mmol\/L|bpm)\b)/giu;

export function trapSpans(text) {
  const s = String(text ?? "");
  const out = [];
  let last = 0;
  for (const m of s.matchAll(TRAP_RX)) {
    if (m.index > last) out.push({ text: s.slice(last, m.index), trap: false });
    out.push({ text: m[0], trap: true });
    last = m.index + m[0].length;
  }
  if (last < s.length) out.push({ text: s.slice(last), trap: false });
  return out.length ? out : [{ text: s, trap: false }];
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

// ---------------------------------------------------------------- spaced repetition (SM-2 + FSRS-lite)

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

/** Export cards to Anki-importable TSV (Front<TAB>Back<TAB>Tags). */
export function exportAnkiTSV(cards, deckName = "genMed") {
  const clean = (s) => String(s ?? "").replace(/\t/g, " ").replace(/\r?\n/g, "<br>");
  const tag = fold(deckName).replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "") || "genmed";
  return cards.map((c) => `${clean(c.front)}\t${clean(c.back)}\t${tag}`).join("\n");
}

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

// ---------------------------------------------------------------- Mistake-DNA & Specialty Cutoffs

/**
 * Classifies wrong answers by cognitive error root cause (CM over/under-selection, negation, numeric, multi-hop)
 * and computes per-chapter lost-point ROI.
 * answers: [{qid, selected, exact, points, maxPoints}]
 */
export function mistakeDNA(answers, records) {
  let wrongTotal = 0, cmOver = 0, cmUnder = 0, cmMixed = 0, csWrong = 0;
  let negation = 0, numeric = 0, multihop = 0;
  const lostByChapter = new Map();

  for (const a of answers) {
    if (a.exact) continue;
    const r = records.get(a.qid);
    if (!r) continue;
    wrongTotal++;
    const lost = Math.max(0, (a.maxPoints ?? maxPoints(r.correct.length)) - (a.points ?? 0));
    if (r.chapterID) lostByChapter.set(r.chapterID, (lostByChapter.get(r.chapterID) ?? 0) + lost);

    if (r.correct.length === 1) {
      csWrong++;
    } else {
      const sel = new Set(a.selected ?? []);
      const corr = new Set(r.correct);
      const fp = [...sel].filter((L) => !corr.has(L)).length;
      const fn = [...corr].filter((L) => !sel.has(L)).length;
      if (fp > 0 && fn === 0) cmOver++;
      else if (fn > 0 && fp === 0) cmUnder++;
      else cmMixed++;
    }
    if (r.pattern === "negation") negation++;
    if (r.pattern === "numeric") numeric++;
    if (r.kind === "multihop") multihop++;
  }

  const topWeakChapters = [...lostByChapter.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3)
    .map(([chapterID, lostPoints]) => ({ chapterID, lostPoints: Math.round(lostPoints * 10) / 10 }));

  return { wrongTotal, cmOver, cmUnder, cmMixed, csWrong, negation, numeric, multihop, topWeakChapters };
}

/** Projects a test score onto the official 950-point Romanian Rezidențiat scale and evaluates specialties for a center. */
export function predictSpecialties(score, maxScore, roCutoffs, center = "București") {
  if (!roCutoffs?.specialties?.length || !(maxScore > 0)) return { projected: 0, passed: false, admitted: [], close: [], reach: [] };
  const scale = roCutoffs.scaleMax ?? 950;
  const projected = Math.round((score / maxScore) * scale);
  const passMin = Math.round(scale * (roCutoffs.passThresholdFraction ?? 0.6));
  const admitted = [], close = [], reach = [];
  for (const sp of roCutoffs.specialties) {
    const cut = sp.centers?.[center];
    if (cut == null) continue;
    const item = { name: sp.name, cutoff: cut, diff: projected - cut };
    if (projected >= cut) admitted.push(item);
    else if (cut - projected <= 35) close.push(item);
    else reach.push(item);
  }
  return { projected, scale, passMin, passed: projected >= passMin, admitted, close, reach };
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
 * Picks and orders questions.
 * In official "exam" mode: enforces the real Romanian Rezidențiat 25% CS / 75% CM split
 * (50 CS + 150 CM = 200 questions = 950 max points) whenever the pool has enough CS and CM items.
 */
export function buildTest(config, pool, lookup, chapterOrder, random = Math.random) {
  const unique = [...new Set(pool)].filter((id) => lookup.has(id));
  if (!unique.length) throw new TestBuildError("Nu există grile pentru selecția aleasă.");
  const n = Math.max(1, Math.min(config.count, unique.length));

  let chosen;
  if (config.mode === "exam" && n < unique.length) {
    const csPool = shuffle(unique.filter((id) => lookup.get(id).correct.length === 1), random);
    const cmPool = shuffle(unique.filter((id) => lookup.get(id).correct.length > 1), random);
    const csTarget = Math.round(n * 0.25); // 50 for n=200
    const cmTarget = n - csTarget;         // 150 for n=200
    const takeCS = csPool.slice(0, csTarget);
    const takeCM = cmPool.slice(0, cmTarget);
    chosen = [...takeCS, ...takeCM];
    if (chosen.length < n) {
      const rest = [...csPool.slice(takeCS.length), ...cmPool.slice(takeCM.length)];
      chosen.push(...rest.slice(0, n - chosen.length));
    }
    if (config.shuffleQuestions) chosen = shuffle(chosen, random);
  } else {
    chosen = shuffle(unique, random).slice(0, n);
  }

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

// ---------------------------------------------------------------- recall grading (offline keyword matcher)

/**
 * On-device key-idea coverage matcher (works offline without raw book prose).
 * lexicon: {stopwords: [...], idf: {stem: weight}}.
 */
export function gradeRecall(lexicon, ideas, referenceText, answer) {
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

  const ref = referenceText || ideas.join(" ");
  const counts = new Map();
  for (const s of contentStems(ref, stop)) counts.set(s, (counts.get(s) ?? 0) + 1);
  const rank = (s) => (lexicon.idf[s] ?? 0) * (1 + Math.log(counts.get(s)));
  const ranked = [...counts.keys()].sort((a, b) => rank(b) - rank(a) || (a < b ? -1 : a > b ? 1 : 0)).slice(0, 25);
  const surface = new Map();
  for (const t of String(ref).split(/[^\p{L}-]+/u)) {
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
    feedback: "Verificare offline pe termeni cheie: caută rădăcinile cuvintelor din ideile esențiale. Nu detectează contradicții — conectează AI pe server pentru verificare semantică.",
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

// ---------------------------------------------------------------- Exam countdown & daily goal

export const DEFAULT_EXAM_DATE = "2027-11-14";
export const DEFAULT_DAILY_GOAL = 50;

export const CANDIDATE_STAGES = {
  prima_trecere: {
    id: "prima_trecere",
    label: "Prima trecere",
    shortDesc: "Citesc manualele prima oară, capitol cu capitol.",
    recommendedGoal: 30,
  },
  recapitulare: {
    id: "recapitulare",
    label: "Recapitulare",
    shortDesc: "Am parcurs o parte din materie și fac grile constant.",
    recommendedGoal: 50,
  },
  sprint_final: {
    id: "sprint_final",
    label: "Sprint final",
    shortDesc: "Recapitulez intensiv și dau simulări complete de 950p.",
    recommendedGoal: 100,
  },
};

export function normalizeProfile(raw = null) {
  const stage = raw && CANDIDATE_STAGES[raw.stage] ? raw.stage : "recapitulare";
  const dailyGoal = Math.max(10, Math.min(300, Math.round(Number(raw?.dailyGoal) || CANDIDATE_STAGES[stage].recommendedGoal)));
  const coveredChapters = Array.isArray(raw?.coveredChapters)
    ? [...new Set(raw.coveredChapters.filter((x) => typeof x === "string" && x.length > 0))]
    : [];
  return { stage, dailyGoal, coveredChapters, completed: !!raw?.completed };
}

/**
 * Tailors the Home primary CTA and 4 daily quick tiles to the student's current stage,
 * without hiding any feature from the main tabs. Pure & unit-tested (mirrors iOS CandidateProfile.swift).
 */
export function candidateHomePlan(profile, stats = {}) {
  const p = normalizeProfile(profile);
  const wrongDue = Number(stats.wrongDue) || 0;
  const cardsDue = Number(stats.cardsDue) || 0;

  if (p.stage === "prima_trecere") {
    return {
      stage: CANDIDATE_STAGES.prima_trecere,
      primaryCTA: wrongDue >= 5
        ? { href: "#/setup/wrong", label: `Reia ${count(wrongDue, "grilă greșită", "grile greșite")} azi` }
        : { href: "#/setup/pages", label: "Test pe paginile citite azi" },
      tiles: [
        { href: "#/setup/pages", title: "Cu cartea", subtitle: "Grile strict pe paginile citite azi", icon: "pages", badge: false },
        { href: "#/studiu", title: "Capitole & Sinteze", subtitle: "Book-Companion, concepte și mindmap", icon: "book", badge: false },
        { href: "#/setup/practice", title: "Antrenament", subtitle: "Exersezi pe loc cu explicații", icon: "bolt", badge: false },
        { href: "#/asistent", title: "UAsk AI", subtitle: "Întreabă sau caută în manuale", icon: "sparkles", badge: false },
      ],
    };
  }

  if (p.stage === "sprint_final") {
    return {
      stage: CANDIDATE_STAGES.sprint_final,
      primaryCTA: wrongDue >= 10
        ? { href: "#/setup/wrong", label: `Curăță ${count(wrongDue, "grilă greșită", "grile greșite")} azi` }
        : { href: "#/setup/exam", label: "Începe o simulare 950p" },
      tiles: [
        { href: "#/setup/exam", title: "Simulare 950p", subtitle: "200 grile, 4 ore, proiecție centre", icon: "timer", badge: false },
        { href: "#/setup/wrong", title: "Repetă greșelile", subtitle: wrongDue > 0 ? `${wrongDue} de reluat azi` : "Nimic restant azi", icon: "redo", badge: wrongDue > 0 },
        { href: "#/cifre", title: "Cifre & Tabele", subtitle: "Drill rapid de praguri și doze", icon: "bolt", badge: false },
        { href: "#/repetitie", title: "Flashcarduri", subtitle: cardsDue > 0 ? `${count(cardsDue, "card", "carduri")} azi` : "Repetiție spațiată SM-2", icon: "cards", badge: cardsDue > 0 },
      ],
    };
  }

  // Default: recapitulare
  return {
    stage: CANDIDATE_STAGES.recapitulare,
    primaryCTA: wrongDue > 0
      ? { href: "#/setup/wrong", label: `Reia ${count(wrongDue, "grilă greșită", "grile greșite")} azi` }
      : { href: "#/setup/practice", label: p.coveredChapters.length ? `Antrenament (${count(p.coveredChapters.length, "capitol parcurs", "capitole parcurse")})` : "Începe un antrenament rapid" },
    tiles: [
      { href: "#/setup/practice", title: "Antrenament", subtitle: "Pe capitolele parcurse, cu explicații", icon: "bolt", badge: false },
      { href: "#/setup/wrong", title: "Repetă greșelile", subtitle: wrongDue > 0 ? `${wrongDue} de reluat azi` : "Revii la grilele greșite", icon: "redo", badge: wrongDue > 0 },
      { href: "#/cifre", title: "Cifre & Tabele", subtitle: "Praguri clinice și scoruri rapide", icon: "pages", badge: false },
      { href: "#/recall", title: "Active recall", subtitle: "Scrii din memorie ideile cheie", icon: "brain", badge: false },
    ],
  };
}

/** Days remaining until the Romanian Rezidențiat exam date. Pure, unit-tested. */
export function examCountdown(examDateIso = DEFAULT_EXAM_DATE, now = Date.now()) {
  const parsed = Date.parse(`${examDateIso}T09:00:00Z`);
  if (!Number.isFinite(parsed)) return { examDate: DEFAULT_EXAM_DATE, daysLeft: 0 };
  const daysLeft = Math.max(0, Math.ceil((parsed - now) / 86_400_000));
  return { examDate: examDateIso, daysLeft };
}

/** Progress toward the student's daily question goal. */
export function dailyGoalProgress(answeredToday, target = DEFAULT_DAILY_GOAL) {
  const safeTarget = Math.max(5, Math.min(500, Math.round(Number(target) || DEFAULT_DAILY_GOAL)));
  const answered = Math.max(0, Math.floor(Number(answeredToday) || 0));
  return {
    answered,
    target: safeTarget,
    fraction: Math.min(1, answered / safeTarget),
    reached: answered >= safeTarget,
  };
}
