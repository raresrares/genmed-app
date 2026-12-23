// Results of a finished test: score, 950-pt Specialty Cutoff Predictor ("Unde intri azi?"), Mistake-DNA, per-chapter breakdown.
// Mirrors Features/Tests/TestResultsView.swift.
import { h, surface, meter, group, segmented, sheet, button, emptyState, pill, select } from "../ui.js";
import { icon } from "../icons.js";
import { LETTERS, maxPoints, toScreen, duration, formatDecimal, mistakeDNA, predictSpecialties } from "../domain.js";
import { optionRow, questionHeader, explanationPanel } from "./question-ui.js";
import { createTest } from "./tests.js";

const filters = new Map();
let chosenCenter = "București";
const fmt = (x) => formatDecimal(x, 0, 2);

export async function resultsView(ctx, testID) {
  const { data, content } = ctx;
  const t = data.get("tests", testID);
  if (!t) return { title: "Rezultate", tab: "grile", el: emptyState("doc", "Testul nu mai există") };
  const records = ctx.records(t.items.map((i) => i.qid));
  const answers = new Map(data.answersOf(t.id).map((a) => [a.qid, a]));
  const filter = filters.get(testID) ?? "all";
  const score = t.score ?? 0, max = t.maxScore ?? 0;
  const wrongIDs = t.items.map((i) => i.qid).filter((q) => !answers.get(q)?.exact);

  const { roCutoffs } = await content.cutoffs();
  const dna = mistakeDNA([...answers.values()], records);

  const retry = async () => {
    const id = await createTest(ctx, { mode: "practice", count: wrongIDs.length, live: true, shuffleQuestions: true, shuffleOptions: true },
      { title: "Reia greșelile", pool: wrongIDs });
    ctx.replace(`/test/${id}`);
  };

  const stat = (value, label) => h("div", {}, h("div", { class: "headline", text: value }), h("div", { class: "caption", text: label }));
  const summary = surface({ class: "stack", style: { gap: "14px", marginTop: "8px" } },
    h("div", { class: "row", style: { alignItems: "baseline" } },
      h("span", { style: { font: "700 34px var(--rounded)" }, text: `${fmt(score)} / ${fmt(max)}` }),
      h("span", { class: "headline secondary", text: "puncte" }), h("span", { class: "spacer" }),
      h("span", { style: { font: "600 22px var(--rounded)", color: "var(--accent)" }, text: max > 0 ? `${Math.round((100 * score) / max)}%` : "–" })),
    meter(max > 0 ? score / max : 0),
    h("div", { class: "row", style: { gap: "22px", flexWrap: "wrap" } },
      stat(String(t.exactCount ?? 0), "complet corecte"), stat(String(t.items.length - answers.size), "fără răspuns"),
      t.finishedAt ? stat(duration((t.finishedAt - t.createdAt) / 1000), "durată") : null),
    wrongIDs.length ? button(wrongIDs.length === 1 ? "Reia grila greșită sau fără răspuns" : `Reia cele ${wrongIDs.length} greșite sau fără răspuns`, retry, { iconName: "redo" }) : null);

  // "Unde intri azi?" Specialty Cutoff Predictor
  let cutoffCard = null;
  if (roCutoffs?.specialties?.length && max > 0) {
    const centers = Object.keys(roCutoffs.specialties[0].centers);
    const pred = predictSpecialties(score, max, roCutoffs, chosenCenter);
    cutoffCard = surface({ class: "stack", style: { gap: "10px", marginTop: "14px" } },
      h("div", { class: "row", style: { gap: "8px", flexWrap: "wrap", alignItems: "center" } },
        h("div", { class: "headline", text: `Unde intri azi? · ${pred.projected} / ${pred.scale} pct` }),
        h("span", { class: "spacer" }),
        h("div", { style: { width: "160px" } }, select(chosenCenter, centers.map((c) => ({ value: c, label: c })), (v) => { chosenCenter = v; ctx.refresh(); }, "Centru universitar"))),
      h("div", { class: "footnote", text: pred.passed
        ? `Peste pragul de promovare (${pred.passMin} pct). ${pred.admitted.length} specialități accesibile în ${chosenCenter}.`
        : `Sub pragul de promovare de 60% (${pred.passMin} pct) — îți lipsesc ${pred.passMin - pred.projected} puncte.` }),
      pred.admitted.length ? h("div", { class: "uask-chips" }, pred.admitted.slice(0, 6).map((s) => pill(`${s.name} (≥${s.cutoff})`, { tint: "var(--success)" }))) : null,
      pred.close.length ? h("div", { class: "stack", style: { gap: "4px" } },
        h("div", { class: "caption", text: "Aproape de prag (sub 35 pct diferență):" }),
        h("div", { class: "uask-chips" }, pred.close.slice(0, 4).map((s) => pill(`${s.name} (${s.diff} pct)`, { tint: "var(--terracotta)" })))) : null);
  }

  // Mistake-DNA of this test
  const dnaCard = dna.wrongTotal > 0 ? surface({ class: "stack", style: { gap: "8px", marginTop: "14px" } },
    h("div", { class: "headline", text: "ADN-ul greșelilor din acest test" }),
    h("div", { class: "dna-bar" },
      dna.cmOver ? pill(`Over-selection CM: ${dna.cmOver}`, { tint: "var(--terracotta)" }) : null,
      dna.cmUnder ? pill(`Under-selection CM: ${dna.cmUnder}`, { tint: "var(--terracotta)" }) : null,
      dna.negation ? pill(`Capcane negație: ${dna.negation}`, { tint: "var(--danger)" }) : null,
      dna.numeric ? pill(`Valori/praguri: ${dna.numeric}`, { tint: "var(--accent)" }) : null,
      dna.multihop ? pill(`Integrative: ${dna.multihop}`, { tint: "var(--accent)" }) : null)) : null;

  // per chapter
  const rows = new Map();
  for (const it of t.items) {
    const r = records.get(it.qid);
    const ch = r?.chapterID ?? "";
    const row = rows.get(ch) ?? { id: ch, title: content.chapterInfo(ch)?.title ?? "Fără capitol", total: 0, exact: 0, points: 0, max: 0 };
    row.total++; row.max += maxPoints(r?.correct.length ?? 2);
    const a = answers.get(it.qid);
    if (a) { row.points += a.points; if (a.exact) row.exact++; }
    rows.set(ch, row);
  }
  const chapters = group("Pe capitole", [...rows.values()].sort((a, b) => content.chapterOrder(a.id) - content.chapterOrder(b.id)).map((r) =>
    h("div", { class: "cell", style: { flexDirection: "column", alignItems: "stretch", gap: "6px" } },
      h("div", { class: "row" }, h("span", { style: { flex: "1" }, text: r.title }),
        h("span", { class: "footnote", style: { fontVariantNumeric: "tabular-nums" }, text: `${r.exact}/${r.total} corecte · ${fmt(r.points)}/${fmt(r.max)} p` })),
      meter(r.max > 0 ? r.points / r.max : 0))));

  const match = (it) => {
    const a = answers.get(it.qid);
    return filter === "all" || (filter === "wrong" && a && !a.exact) || (filter === "unanswered" && !a) || (filter === "flagged" && t.flagged.includes(it.qid));
  };
  const shown = t.items.map((it, i) => [it, i]).filter(([it]) => match(it));
  const list = group("Grile", [
    h("div", { class: "cell" }, segmented([{ value: "all", label: "Toate" }, { value: "wrong", label: "Greșite" }, { value: "unanswered", label: "Goale" }, { value: "flagged", label: "Marcate" }],
      filter, (v) => { filters.set(testID, v); ctx.refresh(); }, "Arată")),
    ...shown.map(([it, i]) => {
      const a = answers.get(it.qid), r = records.get(it.qid);
      return h("button", { type: "button", class: "cell", on: { click: () => openReview(ctx, i + 1, t.items.length, r, it, a) }, disabled: !r },
        h("span", { style: { color: !a ? "var(--text-2)" : a.exact ? "var(--success)" : "var(--danger)" } }, icon(!a ? "dashed" : a.exact ? "checkCircle" : "xCircle", 20)),
        h("div", { class: "grow" }, h("div", { text: `${i + 1}. ${r?.stem ?? "(grilă ștearsă)"}` }),
          h("div", { class: "caption", text: a ? `${fmt(a.points)}/${fmt(a.maxPoints)} puncte` : "fără răspuns" })),
        t.flagged.includes(it.qid) ? h("span", { style: { color: "var(--terracotta)" } }, icon("flagFill", 14)) : null);
    }),
    shown.length ? null : h("div", { class: "cell footnote", text: "Nicio grilă în această categorie." }),
  ]);

  return { title: "Rezultate", tab: "grile", el: h("div", {}, summary, cutoffCard, dnaCard, chapters, list) };
}

export function openReview(ctx, number, total, record, item, answer, { preview = false } = {}) {
  const perm = item.perm;
  const options = [0, 1, 2, 3, 4].map((i) => record.options[perm[i]]);
  const rationales = [0, 1, 2, 3, 4].map((i) => (record.optionRationales ?? record.evidence ?? [])[perm[i]] ?? "");
  const correct = new Set(toScreen(perm, record.correct));
  const marked = new Set(answer ? toScreen(perm, answer.selected) : []);
  sheet({ title: preview ? "Grilă" : `Grila ${number}`, body: h("div", { class: "stack", style: { paddingTop: "12px" } },
    questionHeader(ctx, number, total, record),
    h("div", { class: "stack", style: { gap: "8px" } }, LETTERS.map((L, i) => optionRow(L, options[i], { correct: correct.has(L), marked: marked.has(L) }, record.correct.length > 1, () => {}))),
    !answer && !preview ? pill("Fără răspuns", { iconName: "dashed", tint: "var(--text-2)" }) : null,
    explanationPanel(ctx, record, options, rationales, [...correct].sort(), answer ? { exact: answer.exact, points: answer.points, maxPoints: answer.maxPoints } : null)) });
}
