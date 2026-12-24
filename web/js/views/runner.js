// Taking a test (Sprint 1: option strike-through, AMBOSS "Indiciu" hint, trap highlighter).
// Mirrors Features/Tests/TestRunnerModel.swift and TestRunnerView.swift.
import { h, append, clear, sheet, dialog, haptic, emptyState } from "../ui.js";
import { icon } from "../icons.js";
import { LETTERS, grade, maxPoints, toOriginal, toScreen, duration, count } from "../domain.js";
import { optionRow, questionHeader, explanationPanel } from "./question-ui.js";

export function runnerView(ctx, testID) {
  const { data } = ctx;
  const test = data.get("tests", testID);
  if (!test) return { title: "Test", tab: "grile", el: emptyState("doc", "Testul nu mai există") };
  const records = ctx.records(test.items.map((i) => i.qid));
  let index = Math.min(Math.max(test.currentIndex ?? 0, 0), Math.max(test.items.length - 1, 0));
  let selection = new Set();
  const struckByQid = new Map(); // qid -> Set(screenLetter)
  const hintShown = new Set();   // qids whose AMBOSS hint was toggled open
  let highlightTraps = false;

  const item = () => test.items[index];
  const record = () => records.get(item()?.qid);
  const answer = () => data.answerOf(test.id, item().qid);
  const revealed = () => test.finishedAt != null || (test.live && !!answer());
  const deadline = test.timeLimit > 0 ? test.createdAt + test.timeLimit * 1000 : null;
  const answeredCount = () => data.answersOf(test.id).length;

  const loadSelection = () => {
    const a = answer();
    selection = new Set(a ? toScreen(item().perm, a.selected) : []);
  };
  loadSelection();

  const saveTest = (patch) => { Object.assign(test, patch); return data.put("tests", { ...test }); };

  const answerRecord = (selected) => {
    const g = grade(record().correct, selected);
    return { id: `${test.id}|${item().qid}`, testId: test.id, qid: item().qid, selected, exact: g.exact, points: g.points, maxPoints: g.maxPoints, answeredAt: Date.now() };
  };

  function toggleStrike(L) {
    if (revealed()) return;
    const qid = item().qid;
    const set = struckByQid.get(qid) ?? new Set();
    if (set.has(L)) set.delete(L);
    else { set.add(L); selection.delete(L); }
    struckByQid.set(qid, set);
    haptic();
    draw();
  }

  function toggle(L) {
    const r = record();
    if (!r || revealed()) return;
    const struck = struckByQid.get(item().qid);
    if (struck?.has(L)) struck.delete(L);
    if (r.correct.length === 1) selection = selection.has(L) && selection.size === 1 ? new Set() : new Set([L]);
    else selection.has(L) ? selection.delete(L) : selection.add(L);
    haptic();
    if (!test.live) {
      const original = toOriginal(item().perm, [...selection]);
      const op = original.length ? { store: "answers", value: answerRecord(original) } : { store: "answers", delete: `${test.id}|${item().qid}` };
      data.write([op]).then(tick, () => {});
    }
    draw();
  }

  async function check() {
    if (!test.live || revealed() || !selection.size || !record()) return;
    const a = answerRecord(toOriginal(item().perm, [...selection]));
    await data.write([{ store: "answers", value: a }, data.recordActivity("answer")]);
    haptic(a.exact ? "success" : "error");
    draw();
  }

  function go(i) {
    if (i < 0 || i >= test.items.length) return;
    index = i;
    loadSelection();
    saveTest({ currentIndex: i });
    draw();
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  async function finish() {
    if (test.finishedAt != null) return;
    const now = Date.now();
    let score = 0, max = 0, exact = 0;
    const answers = new Map(data.answersOf(test.id).map((a) => [a.qid, a]));
    for (const it of test.items) {
      max += maxPoints(records.get(it.qid)?.correct.length ?? 2);
      const a = answers.get(it.qid);
      if (a) { score += a.points; if (a.exact) exact++; }
    }
    const ops = [{ store: "tests", value: { ...test, score, maxScore: max, exactCount: exact, finishedAt: now } }];
    if (!test.live) for (const a of answers.values()) ops.push({ store: "answers", value: { ...a, answeredAt: now } }, data.recordActivity("answer", now));
    await data.write(ops);
    haptic("success");
    ctx.replace(`/rezultate/${test.id}`);
  }

  const confirmFinish = () => {
    const missing = test.items.length - answeredCount();
    dialog({ title: "Închei testul?", message: missing > 0 ? `Ai ${count(missing, "grilă", "grile")} fără răspuns; ${missing === 1 ? "va" : "vor"} primi 0 puncte.` : "Ai răspuns la toate grilele.",
      actions: [{ label: "Încheie și vezi rezultatele", onClick: finish }, { label: "Continuă testul", role: "cancel" }] });
  };

  const status = (i) => {
    const qid = test.items[i].qid;
    const a = data.answerOf(test.id, qid);
    const flagged = test.flagged.includes(qid);
    if (!a) return flagged ? "flagged" : "";
    if (test.finishedAt != null || test.live) return a.exact ? "right" : "wrong";
    return flagged ? "flagged" : "answered";
  };
  const STATUS = { answered: ["circle", "cu răspuns"], flagged: ["flagFill", "marcată"], right: ["check", "corectă"], wrong: ["x", "greșită"], "": [null, "fără răspuns"] };

  function openNavigator() {
    const s = sheet({ title: `${answeredCount()} din ${test.items.length} cu răspuns`, body: h("div", { class: "stack", style: { paddingTop: "14px" } },
      h("div", { class: "navgrid" }, test.items.map((_, i) => {
        const st = status(i);
        return h("button", { type: "button", class: `${st} ${i === index ? "cur" : ""}`, "aria-label": `Grila ${i + 1}, ${STATUS[st][1]}`,
          on: { click: () => { s.close(); go(i); } } }, h("span", { text: String(i + 1) }), STATUS[st][0] ? icon(STATUS[st][0], 10) : null);
      })),
      h("div", { class: "row footnote", style: { flexWrap: "wrap", gap: "14px" } }, ["answered", "flagged", "right", "wrong"].map((k) =>
        h("span", { class: "row", style: { gap: "4px" } }, icon(STATUS[k][0], 12), STATUS[k][1]))),
      test.finishedAt == null ? h("button", { type: "button", class: "btn secondary", text: "Încheie testul", on: { click: () => { s.close(); confirmFinish(); } } }) : null) });
  }

  const content = h("div", { class: "stack", style: { paddingTop: "8px" } });
  const prevBtn = h("button", { type: "button", class: "iconbtn", "aria-label": "Grila anterioară", on: { click: () => go(index - 1) } }, icon("chevronLeft", 22));
  const nextBtn = h("button", { type: "button", class: "iconbtn", "aria-label": "Grila următoare", on: { click: () => go(index + 1) } }, icon("chevronRight", 22));
  const primary = h("button", { type: "button", class: "btn primary", "data-testid": "runner-primary", on: { click: () => primaryAction() } });
  const bottom = h("div", { class: "bottombar" }, h("div", { class: "inner" }, prevBtn, primary, nextBtn));
  const flagBtn = h("button", { type: "button", class: "iconbtn warn", "data-testid": "runner-flag", on: { click: () => {
    const qid = item().qid;
    saveTest({ flagged: test.flagged.includes(qid) ? test.flagged.filter((x) => x !== qid) : [...test.flagged, qid] });
    haptic(); draw();
  } } });
  const timerEl = h("span", { class: "timer footnote", style: { fontVariantNumeric: "tabular-nums", fontWeight: "600", marginRight: "4px" } });

  function primaryAction() {
    if (test.live && !revealed()) check();
    else if (index >= test.items.length - 1) { if (test.finishedAt == null) confirmFinish(); else ctx.replace(`/rezultate/${test.id}`); }
    else go(index + 1);
  }

  function draw() {
    const r = record();
    clear(content);
    if (!r) {
      content.append(emptyState("trash", "Grila nu mai există", "A fost ștearsă după ce ai început testul."));
    } else {
      const options = [0, 1, 2, 3, 4].map((i) => r.options[item().perm[i]]);
      const rationales = [0, 1, 2, 3, 4].map((i) => (r.optionRationales ?? r.evidence ?? [])[item().perm[i]] ?? "");
      const correct = new Set(toScreen(item().perm, r.correct));
      const shown = revealed();
      const struck = struckByQid.get(item().qid) ?? new Set();
      const isHintOpen = hintShown.has(item().qid);

      const toolsRow = !shown && test.mode !== "exam" ? h("div", { class: "row", style: { gap: "8px", flexWrap: "wrap" } },
        r.hint ? h("button", {
          type: "button", class: "chip-btn", "data-testid": "runner-hint",
          text: isHintOpen ? "Ascunde indiciu" : "Indiciu (AMBOSS)",
          on: { click: () => { isHintOpen ? hintShown.delete(item().qid) : hintShown.add(item().qid); draw(); } },
        }) : null,
        h("button", {
          type: "button", class: "chip-btn", "data-testid": "runner-traps",
          text: highlightTraps ? "Capcane evidențiate ✓" : "Evidențiază capcane",
          on: { click: () => { highlightTraps = !highlightTraps; draw(); } },
        })) : null;

      append(content, [
        questionHeader(ctx, index + 1, test.items.length, r, { highlightTraps }),
        toolsRow,
        !shown && isHintOpen && r.hint ? h("div", { class: "hint-box", text: `Indiciu: ${r.hint}` }) : null,
        h("div", { class: "stack", style: { gap: "8px" } }, LETTERS.map((L, i) =>
          optionRow(L, options[i], shown ? { correct: correct.has(L), marked: selection.has(L) } : selection.has(L) ? "selected" : "idle",
            r.correct.length > 1, () => toggle(L), { struck: struck.has(L), onToggleStrike: () => toggleStrike(L), highlightTraps }))),
        !shown ? h("div", { class: "footnote", text: (r.correct.length === 1 ? "Alege un singur răspuns." : "Alege între 2 și 4 răspunsuri.") + " Apasă „—” sau click dreapta ca să tai o variantă." }) : null,
        shown ? explanationPanel(ctx, r, options, rationales, [...correct].sort(), answer() ? { exact: answer().exact, points: answer().points, maxPoints: answer().maxPoints } : null) : null,
      ]);
    }
    prevBtn.disabled = index === 0;
    nextBtn.disabled = index >= test.items.length - 1;
    primary.textContent = test.live && !revealed() ? "Verifică" : index >= test.items.length - 1 ? (test.finishedAt == null ? "Încheie testul" : "Rezultate") : "Următoarea";
    primary.disabled = test.live && !revealed() && selection.size === 0;
    const flagged = test.flagged.includes(item()?.qid);
    flagBtn.replaceChildren(icon(flagged ? "flagFill" : "flag", 22));
    flagBtn.setAttribute("aria-label", flagged ? "Elimină marcajul" : "Marchează pentru revenire");
    tick();
  }

  function tick() {
    if (!deadline) { timerEl.textContent = `${answeredCount()} / ${test.items.length}`; return; }
    const left = Math.max(0, Math.floor((deadline - Date.now()) / 1000));
    timerEl.replaceChildren(icon("timer", 14), ` ${duration(left)}`);
    timerEl.classList.toggle("low", left < 600);
    timerEl.setAttribute("aria-label", `Timp rămas ${Math.floor(left / 3600)} ore ${Math.floor((left % 3600) / 60)} minute`);
    if (left === 0 && test.finishedAt == null) finish();
  }

  const onKey = (e) => {
    if (e.target.closest?.("input, textarea, select") || e.metaKey || e.ctrlKey || e.altKey || document.querySelector(".scrim")) return;
    const k = e.key.toUpperCase();
    if (LETTERS.includes(k)) { e.preventDefault(); toggle(k); }
    else if (e.key === "Enter") { e.preventDefault(); primaryAction(); }
    else if (e.key === "ArrowRight") go(index + 1);
    else if (e.key === "ArrowLeft") go(index - 1);
  };

  draw();
  document.addEventListener("keydown", onKey);
  const timer = setInterval(tick, 1000);
  if (deadline && Date.now() >= deadline && test.finishedAt == null) setTimeout(finish, 0);

  return {
    title: test.title, tab: "grile", hideTabs: true, reading: true,
    actions: [timerEl, flagBtn, h("button", { type: "button", class: "iconbtn", "aria-label": "Toate grilele", on: { click: openNavigator } }, icon("grid", 22))],
    el: content, bottom,
    onLeave: () => { document.removeEventListener("keydown", onKey); clearInterval(timer); },
  };
}
