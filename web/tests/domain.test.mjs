// Learning logic: the same cases (and expected values) as ios/GenMedTests/DomainTests.swift, so both apps stay identical.
//   node --test web/tests/*.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import * as D from "../js/domain.js";

const DAY = 86_400_000;
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} ≈ ${b}`);

test("scoring: single answer is all or nothing", () => {
  assert.deepEqual(D.grade(["C"], ["C"]), { exact: true, points: 4, maxPoints: 4 });
  assert.deepEqual(D.grade(["C"], ["B"]), { exact: false, points: 0, maxPoints: 4 });
  assert.equal(D.grade(["C"], ["B", "C"]).points, 0);
  assert.equal(D.grade(["C"], []).points, 0);
});

test("scoring: multiple answers score each option and need two to four marks", () => {
  assert.deepEqual(D.grade(["B", "D"], ["B", "D", "E"]), { exact: false, points: 4, maxPoints: 5 });
  assert.deepEqual(D.grade(["B", "D"], ["B", "D"]), { exact: true, points: 5, maxPoints: 5 });
  assert.equal(D.grade(["B", "D"], ["A", "C"]).points, 1);
  assert.equal(D.grade(["B", "D"], ["B"]).points, 0);
  assert.equal(D.grade(["A", "B", "C", "D"], ["A", "B", "C", "D", "E"]).points, 0);
  assert.ok(D.grade(["A"], ["A", "Z"]).exact); // unknown letters are ignored
});

test("exam time scales with length", () => {
  assert.equal(D.examTimeLimit(200), 4 * 3600);
  assert.equal(D.examTimeLimit(50), 3600);
});

test("blanks: case and diacritics ignored, one typo in long terms only", () => {
  assert.ok(D.clozeCorrect("Ciroza Hepatica", "ciroza hepatică"));
  assert.ok(D.clozeCorrect("  tesut ", "ţesut"));
  assert.ok(D.clozeCorrect("colecistia", "colecistita"));
  assert.ok(D.clozeCorrect("colecistitta", "colecistita"));
  assert.ok(!D.clozeCorrect("colecistia_x", "colecistita"));
  assert.ok(!D.clozeCorrect("ARM", "ARN"));
  assert.ok(!D.clozeCorrect("", "ARN"));
});

test("text tools match the server and Swift", () => {
  const stop = new Set(["si", "in", "la"]);
  const t = "Ţesutul cardiac și Insuficiența renală acută (IRA) apar în 2024 la pacienţii vârstnici.";
  assert.equal(D.fold("Ţesutul cardiac și Insuficiența"), "tesutul cardiac si insuficienta");
  assert.deepEqual(D.words(t), ["tesutul", "cardiac", "si", "insuficienta", "renala", "acuta", "ira", "apar", "in", "2024", "la", "pacientii", "varstnici"]);
  assert.deepEqual(D.contentStems(t, stop), ["tesutu", "cardia", "insufi", "renala", "acuta", "apar", "pacien", "varstn"]);
  assert.deepEqual(D.sentences("Prima propoziție este aici. A doua urmează; (paranteză) apoi. și final fără majusculă. Gata!"),
    ["Prima propoziție este aici.", "A doua urmează;", "(paranteză) apoi. și final fără majusculă.", "Gata!"]);
  assert.ok(D.matches("Insuficiență cardiacă", "insuficienta"));
  assert.ok(D.matches("orice", "  "));
  assert.ok(!D.matches("ficat", "rinichi"));
});

test("SM-2 schedule", () => {
  const now = 1_800_000_000_000;
  const again = D.sm2({ ease: 2.5, intervalDays: 10, reps: 4, lapses: 0, due: now }, 0, now);
  assert.deepEqual([again.reps, again.lapses, again.intervalDays, again.due], [0, 1, 0, now + 600_000]);
  near(again.ease, 2.3);
  let s = D.sm2(D.newSchedule(now), 2, now);
  assert.deepEqual([s.intervalDays, s.reps], [1, 1]);
  s = D.sm2(s, 2, now);
  assert.equal(s.intervalDays, 6);
  s = D.sm2(s, 2, now);
  near(s.intervalDays, 15);
  assert.equal(s.due, now + 15 * DAY);
  assert.equal(D.sm2(D.newSchedule(now), 3, now).intervalDays, 3);
  let low = { ...D.newSchedule(now), ease: 1.35 };
  for (let i = 0; i < 5; i++) low = D.sm2(low, 0, now);
  assert.equal(low.ease, D.MIN_EASE);
  assert.deepEqual([0, 1, 2, 3].map((g) => D.sm2Preview(D.newSchedule(now), g, now)), ["10 min", "1 z", "1 z", "3 z"]);
});

test("wrong questions return after 1, 3 and 7 days and retire after three correct answers", () => {
  const t0 = 1_800_000_000_000, at = (d) => t0 + d * DAY;
  const a = (qid, exact, day) => ({ qid, exact, at: at(day) });
  assert.deepEqual(D.dueQueue([a("q1", false, 0)], t0), ["q1"]);
  const once = [a("q", false, 0), a("q", true, 0.1)];
  assert.deepEqual(D.dueQueue(once, at(0.5)), []);
  assert.deepEqual(D.dueQueue(once, at(1.2)), ["q"]);
  const retired = [a("q", false, 0), a("q", true, 1), a("q", true, 4), a("q", true, 11)];
  assert.ok(D.isMastered(D.wrongStates(retired).get("q")));
  assert.deepEqual(D.dueQueue(retired, at(100)), []);
  const reset = D.wrongStates([a("q", false, 0), a("q", true, 1), a("q", false, 2)]).get("q");
  assert.deepEqual([reset.correctStreak, reset.timesWrong], [0, 2]);
  assert.equal(D.wrongStates([a("q", true, 0)]).size, 0);
  assert.deepEqual(D.dueQueue([a("a", false, 0), a("b", false, 0), a("b", false, 0.5)], at(1)), ["b", "a"]);
});

test("streak counts local days, also across a daylight-saving change", () => {
  const tz = "Europe/Bucharest";
  const d = (s) => Date.parse(s);
  assert.equal(D.streak([d("2026-12-18T09:00+02:00"), d("2026-12-19T23:00+02:00"), d("2026-12-20T07:00+02:00")], d("2026-12-20T20:00+02:00"), tz), 3);
  const two = [d("2026-12-18T09:00+02:00"), d("2026-12-19T09:00+02:00")];
  assert.equal(D.streak(two, d("2026-12-20T08:00+02:00"), tz), 2);
  assert.equal(D.streak(two, d("2026-12-21T08:00+02:00"), tz), 0);
  assert.equal(D.streak([d("2026-12-19T23:30+02:00"), d("2026-12-20T00:30+02:00")], d("2026-12-20T12:00+02:00"), tz), 2);
  // Clocks go forward on 29 March 2026: that day has 23 hours.
  assert.equal(D.streak([d("2026-03-28T23:30+02:00"), d("2026-03-29T12:00+03:00"), d("2026-03-30T00:10+03:00")], d("2026-03-30T09:00+03:00"), tz), 3);
});

const q = (correct, chapterID, page) => ({ correct, chapterID, page });
const lookup = new Map([["m1", q(["A", "B"], "c0", 1)], ["s2", q(["C"], "c1", 5)], ["s1", q(["A"], "c0", 9)], ["m2", q(["B", "E"], "c0", 2)]]);

test("test builder: exam layout, valid permutations, empty pools", () => {
  const order = (id) => Number(id.slice(1)) || 0;
  const exam = D.buildTest({ mode: "exam", count: 10, shuffleQuestions: false, shuffleOptions: true }, ["m1", "s2", "s1", "m2", "m1"], lookup, order);
  assert.deepEqual(exam.items.map((i) => i.qid), ["s1", "s2", "m1", "m2"]);
  assert.equal(exam.poolSize, 4);
  assert.equal(exam.timeLimit, D.examTimeLimit(4));
  const practice = D.buildTest({ mode: "practice", count: 3, shuffleQuestions: true, shuffleOptions: true }, [...lookup.keys()], lookup, () => 0);
  assert.equal(practice.items.length, 3);
  assert.equal(practice.timeLimit, 0);
  for (const i of practice.items) assert.deepEqual([...i.perm].sort(), [0, 1, 2, 3, 4]);
  assert.throws(() => D.buildTest({ mode: "practice", count: 3 }, ["deleted"], lookup, () => 0), D.TestBuildError);
});

test("option permutations map both ways", () => {
  const p = [3, 0, 4, 1, 2]; // screen A shows original D, screen B shows original A, …
  assert.deepEqual(D.toOriginal(p, ["A", "B"]), ["A", "D"]);
  assert.deepEqual(D.toScreen(p, ["A", "D"]), ["A", "B"]);
  assert.deepEqual(D.toScreen(p, D.toOriginal(p, ["C", "E"])), ["C", "E"]);
});

test("recall grading by key ideas", () => {
  const lex = () => ({ stopwords: ["si", "in", "la", "este", "sunt"], idf: { litiaz: 5, biliar: 4, colest: 6, ecogra: 5, calcul: 4 } });
  const ideas = ["Litiaza biliară este frecventă.", "Calculii sunt de colesterol.", "Diagnosticul se face prin ecografie."];
  const full = D.gradeRecall(lex(), ideas, ideas.join(" "), ideas.join(" "));
  assert.equal(full.score, 100);
  assert.ok(full.ideas.every((i) => i.status === "covered"));
  assert.deepEqual(full.missingTerms, []);
  const empty = D.gradeRecall(lex(), [ideas[1]], ideas[1], "");
  assert.equal(empty.score, 0);
  assert.ok(empty.missingTerms.includes("colesterol"));
  assert.equal(D.gradeRecall(lex(), ["Ecografia confirmă litiaza."], "", "ecografie, litiazei").ideas[0].status, "covered");
});

test("question validation", () => {
  const five = ["a", "b", "c", "d", "e"];
  assert.equal(D.validateQuestion("Q?", five, ["A"]), null);
  for (const bad of [[" ", five, ["A"]], ["Q?", ["a", "b", "c", "d", ""], ["A"]], ["Q?", ["a", "b", "c", "d", "Ă"], ["A"]],
    ["Q?", ["a", "b", "c", "d", "A"], ["A"]], ["Q?", five, []], ["Q?", five, ["A", "B", "C", "D", "E"]]]) assert.ok(D.validateQuestion(...bad));
});

test("server addresses", () => {
  assert.equal(D.validateServer("https://grile.exemplu.ro/"), "https://grile.exemplu.ro");
  assert.ok(D.validateServer("http://localhost:8790"));
  for (const bad of ["http://grile.exemplu.ro", "ftp://x.ro", "nu este adresă", "https://x.ro/?q=1"]) assert.equal(D.validateServer(bad), null);
});

test("Romanian formatting", () => {
  const c = (n) => D.count(n, "grilă", "grile");
  assert.deepEqual([1, 0, 7, 20, 101, 3807, 3820, 100].map(c),
    ["1 grilă", "0 grile", "7 grile", "20 de grile", "101 grile", "3.807 grile", "3.820 de grile", "100 de grile"]);
  assert.deepEqual([[0, 3807], [1, 3807], [10, 3807], [1904, 3807], [5, 0]].map(([a, b]) => D.percent(a, b)), ["0%", "<0,1%", "0,3%", "50%", "0%"]);
  assert.deepEqual([D.duration(59), D.duration(3600), D.duration(-5)], ["00:59", "1:00:00", "00:00"]);
});


test("official exam mode enforces 25% CS / 75% CM split (50 CS + 150 CM = 950 pts)", () => {
  const big = new Map();
  const pool = [];
  for (let i = 0; i < 80; i++) { big.set(`cs${i}`, { correct: ["A"], chapterID: "c0", page: i + 1 }); pool.push(`cs${i}`); }
  for (let i = 0; i < 200; i++) { big.set(`cm${i}`, { correct: ["A", "B"], chapterID: "c0", page: i + 1 }); pool.push(`cm${i}`); }
  const exam = D.buildTest({ mode: "exam", count: 200, shuffleQuestions: false, shuffleOptions: true }, pool, big, () => 0);
  const cs = exam.items.filter((it) => big.get(it.qid).correct.length === 1).length;
  const cm = exam.items.filter((it) => big.get(it.qid).correct.length > 1).length;
  assert.equal(cs, 50);
  assert.equal(cm, 150);
  assert.equal(cs * 4 + cm * 5, 950);
});

test("mistakeDNA classifies CM over-selection, under-selection, negation, numeric, and top ROI chapters", () => {
  const recs = new Map([
    ["q1", { correct: ["A", "B"], chapterID: "c7", pattern: "negation", kind: "single" }],
    ["q2", { correct: ["A", "B", "C"], chapterID: "c7", pattern: "numeric", kind: "multihop" }],
    ["q3", { correct: ["C"], chapterID: "c1", pattern: "recall", kind: "single" }],
  ]);
  const ans = [
    { qid: "q1", selected: ["A", "B", "C"], exact: false, points: 4, maxPoints: 5 },
    { qid: "q2", selected: ["A", "B"], exact: false, points: 4, maxPoints: 5 },
    { qid: "q3", selected: ["A"], exact: false, points: 0, maxPoints: 4 },
  ];
  const dna = D.mistakeDNA(ans, recs);
  assert.equal(dna.wrongTotal, 3);
  assert.equal(dna.cmOver, 1);
  assert.equal(dna.cmUnder, 1);
  assert.equal(dna.csWrong, 1);
  assert.equal(dna.negation, 1);
  assert.equal(dna.numeric, 1);
  assert.equal(dna.multihop, 1);
  assert.equal(dna.topWeakChapters[0].chapterID, "c1");
});

test("predictSpecialties projects score to 950-pt Romanian scale", () => {
  const ro = { scaleMax: 950, passThresholdFraction: 0.6, specialties: [
    { name: "Cardiologie", centers: { "București": 832 } },
    { name: "Medicină de familie", centers: { "București": 620 } },
  ] };
  const p = D.predictSpecialties(810, 950, ro, "București");
  assert.equal(p.projected, 810);
  assert.equal(p.passed, true);
  assert.equal(p.admitted.length, 1);
  assert.equal(p.close.length, 1);
  assert.equal(p.close[0].name, "Cardiologie");
});

test("trapSpans highlights negations and numeric cutoffs; exportAnkiTSV formats cleanly", () => {
  const spans = D.trapSpans("Care afirmație NU este adevărată pentru FEVS < 40%?");
  assert.ok(spans.some((s) => s.trap && /NU/i.test(s.text)));
  assert.ok(spans.some((s) => s.trap && /40%/.test(s.text)));
  const tsv = D.exportAnkiTSV([{ front: "F1\nLine2", back: "B1\tTab" }], "Cap 30");
  assert.equal(tsv, "F1<br>Line2\tB1 Tab\tcap_30");
});
