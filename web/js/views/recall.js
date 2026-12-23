// Active recall: write a section from memory, get graded on its key ideas. Mirrors Features/Study/RecallView.swift.
// Graders in the browser: the key-idea matcher (always, locally) and the community server's local model (when signed in).
import { h, clear, redraw, surface, sectionTitle, select, button, pill, spinner, haptic, emptyState, toast } from "../ui.js";
import { icon } from "../icons.js";
import { gradeRecall, shortDate } from "../domain.js";
import { uuid } from "../db.js";
import { log } from "../diagnostics.js";
import { chapterPicker } from "./cloze.js";
import { passageText } from "./question-ui.js";

const MIN_ANSWER = 20;
const GRADERS = { keywords: "Automat (idei cheie)", server: "AI pe serverul comunității" };
const STATUS = {
  covered: { label: "Acoperită", icon: "checkCircle", color: "var(--success)" },
  partial: { label: "Parțial", icon: "half", color: "var(--terracotta)" },
  missing: { label: "Lipsește", icon: "circle", color: "var(--text-2)" },
};
const graderLabel = (g) => (g.startsWith("on-device") ? "AI pe dispozitiv" : g.startsWith("server") ? "AI pe server" : "automată");

export async function recallView(ctx, query) {
  const id = query.get("ch");
  if (!id) return chapterPicker(ctx, { title: "Active recall", path: "/recall", countKey: "recallCount",
    intro: "Alegi o secțiune din manual, scrii tot ce îți amintești despre ea, apoi răspunsul tău este comparat cu ideile esențiale ale secțiunii." });
  const { content, data, community } = ctx;
  const info = content.chapterInfo(id);
  if (!info) return { title: "Active recall", tab: "studiu", el: emptyState("warning", "Capitol necunoscut") };
  const body = await content.chapter(id);
  if (!body.recall.length) return { title: "Active recall", tab: "studiu", el: emptyState("brain", "Capitolul nu are secțiuni potrivite") };

  const texts = new Map(body.paragraphs.map((p) => [p.pid, p.text]));
  const originalText = (s) => s.pids.map((pid) => texts.get(pid)).filter(Boolean).join("\n\n");
  const randomIndex = (except) => {
    const n = body.recall.length;
    if (n === 1) return 0;
    let i;
    do i = Math.floor(Math.random() * n); while (i === except);
    return i;
  };

  let index = randomIndex(-1), grader = "keywords", grading = false;
  const section = () => body.recall[index];
  const work = h("div", { class: "stack", style: { gap: "16px" } }), history = h("div"), picker = h("div"), graderBox = h("div", { class: "stack", style: { gap: "6px" } });

  const pick = (i) => { index = i; drawPicker(); drawEditor(); };

  function drawPicker() {
    redraw(picker, h("label", { class: "surface tight row" }, h("span", { class: "sr-only", text: "Secțiunea" }),
      h("div", { style: { flex: "1", minWidth: "0" } }, select(String(index), [{ value: "random", label: "La întâmplare" },
        ...body.recall.map((s, i) => ({ value: String(i), label: `${s.heading} · p. ${s.page}` }))], (v) => pick(v === "random" ? randomIndex(index) : Number(v)), "Schimbă secțiunea"))));
  }

  const serverAvailable = () => community.signedIn && community.serverAI?.available === true;

  function drawGrader() {
    if (grader === "server" && !serverAvailable()) grader = "keywords";
    const options = ["keywords", ...(serverAvailable() ? ["server"] : [])].map((g) => ({ value: g, label: GRADERS[g] }));
    redraw(graderBox,
      options.length > 1 ? h("label", { class: "row" }, h("span", { text: "Evaluare" }), h("div", { style: { flex: "1" } }, select(grader, options, (v) => { grader = v; drawGrader(); }, "Evaluare"))) : null,
      h("p", { class: "footnote", style: { margin: 0 }, text: grader === "server"
        ? `Răspunsul este trimis serverului comunității, care îl evaluează cu modelul lui (${community.serverAI?.model ?? "local"}).`
        : "Evaluare automată, în browser: răspunsul nu este trimis nicăieri. Verifică acoperirea ideilor, nu corectitudinea afirmațiilor." }));
  }

  function drawEditor() {
    const s = section();
    const text = h("textarea", { class: "reading-sm", rows: "9", "aria-label": "Răspunsul tău", autocorrect: "off", spellcheck: "false", // grading looks for the student's own terms
      style: { minHeight: "200px" }, on: { input: () => { submit.disabled = grading || text.value.trim().length < MIN_ANSWER; } } });
    const error = h("p", { class: "err", role: "alert", style: { margin: 0 } });
    const submit = button("Evaluează", async () => {
      if (grading || text.value.trim().length < MIN_ANSWER) return;
      grading = true;
      submit.disabled = true;
      submit.textContent = "Se evaluează…";
      text.readOnly = true;
      error.textContent = "";
      try {
        const result = await gradeAnswer(s, text.value);
        if (section() === s) drawResult(s, result);
        drawHistory();
      } catch (e) {
        error.textContent = e.message;
        text.readOnly = false;
        submit.disabled = false;
        submit.textContent = "Evaluează";
      } finally {
        grading = false;
      }
    }, { disabled: true });
    drawGrader();
    clear(work).append(prompt(s), text, graderBox, error, submit);
  }

  const prompt = (s) => h("div", {}, h("div", { text: `Scrie din memorie tot ce știi despre „${s.heading}”.` }),
    h("div", { class: "footnote", text: `Pagina ${s.page} · ${s.ideas.length} idei esențiale${s.ideasGenerated ? " extrase de AI" : " (propozițiile textului)"}` }));

  async function gradeAnswer(s, answer) {
    const builtin = async () => gradeRecall(await content.lexicon(), s.ideas, originalText(s), answer);
    let result;
    if (grader === "server") {
      try {
        result = await community.gradeOnServer(s.key, answer);
      } catch (e) {
        // The server failed (offline, no model): grade here and say so.
        log("grading", "error", `Server grading failed: ${e.message}`);
        result = { ...(await builtin()), warning: `${GRADERS.server} nu a răspuns (${e.message}); am folosit evaluarea automată.` };
      }
    } else result = await builtin();
    try {
      await data.write([{ store: "recall", value: { id: uuid(), sectionKey: s.key, heading: s.heading, chapterID: id, answer, score: result.score, result, grader: result.grader, createdAt: Date.now() } },
        data.recordActivity("recall")]);
    } catch (e) {
      toast(`Încercarea nu a putut fi salvată: ${e.message}`);
    }
    haptic(result.score >= 60 ? "success" : "error");
    return result;
  }

  function drawResult(s, result) {
    const original = h("div", { class: "stack", hidden: true, style: { marginTop: "10px" } },
      passageText(originalText(s), null, { chapterID: id, pid: s.pids[0] ?? null, page: s.page, heading: s.heading }),
      h("p", { class: "footnote", style: { margin: 0 }, text: "Selectează text pentru notiță sau flashcard." }));
    const toggle = h("button", { type: "button", class: "linkbtn", "aria-expanded": "false", on: { click: () => {
      original.hidden = !original.hidden;
      toggle.setAttribute("aria-expanded", String(!original.hidden));
      toggle.textContent = original.hidden ? "Compară cu textul din manual" : "Ascunde textul din manual";
    } }, text: "Compară cu textul din manual" });
    const card = resultCard(result, s);
    clear(work).append(prompt(s), card, surface({}, toggle, original), button("Altă secțiune", () => { pick(randomIndex(index)); window.scrollTo({ top: 0 }); }, { kind: "secondary" }));
    card.focus({ preventScroll: true });
    card.scrollIntoView({ block: "start" }); // the score first, below the navigation bar
  }

  function drawHistory() {
    const list = data.all("recall").filter((a) => a.chapterID === id).sort((a, b) => b.createdAt - a.createdAt);
    clear(history);
    if (!list.length) return;
    history.append(sectionTitle("Încercări anterioare", String(list.length)), h("div", { class: "group" }, list.slice(0, 10).map((a) => h("div", { class: "cell" },
      h("div", { class: "grow" }, h("div", { text: a.heading }), h("div", { class: "caption", text: `${shortDate(a.createdAt)} · ${graderLabel(a.grader)}` })),
      h("span", { class: "headline", text: `${a.score}%` })))));
  }

  drawPicker();
  drawEditor();
  drawHistory();
  const off = community.onChange(drawGrader);
  return {
    title: "Active recall", tab: "studiu", reading: true, onLeave: off,
    el: h("div", { class: "stack", style: { gap: "16px", paddingTop: "8px" } }, h("div", { class: "headline secondary", text: info.title }), picker, work, history),
  };
}

function ring(score) {
  const NS = "http://www.w3.org/2000/svg", R = 34, C = 2 * Math.PI * R;
  const svg = document.createElementNS(NS, "svg");
  const add = (tag, attrs, text) => {
    const el = document.createElementNS(NS, tag);
    for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
    if (text) el.textContent = text;
    svg.appendChild(el);
  };
  for (const [k, v] of Object.entries({ class: "ring", viewBox: "0 0 76 76", role: "img", "aria-label": `Scor ${score} la sută` })) svg.setAttribute(k, v);
  add("circle", { cx: 38, cy: 38, r: R, class: "ring-track" });
  if (score > 0) add("circle", { cx: 38, cy: 38, r: R, class: "ring-value", "stroke-dasharray": `${(C * score) / 100} ${C}`, transform: "rotate(-90 38 38)" });
  add("text", { x: 38, y: 44, "text-anchor": "middle", class: "ring-text" }, `${score}%`);
  return svg;
}

function resultCard(r, section) {
  const covered = r.ideas.filter((i) => i.status === "covered").length;
  return surface({ class: "stack", tabindex: "-1", style: { gap: "14px", scrollMarginTop: "72px" } },
    h("div", { class: "row", style: { gap: "16px" } }, ring(r.score), h("div", {},
      h("div", { class: "headline", text: r.score >= 80 ? "Foarte bine" : r.score >= 50 ? "Pe drumul cel bun" : "Mai citește secțiunea" }),
      h("div", { class: "secondary", style: { fontSize: "15px" }, text: `${covered} din ${r.ideas.length} idei acoperite` }))),
    r.warning ? h("div", { class: "warnline row" }, icon("warning", 16), r.warning) : null,
    r.feedback ? h("div", { class: "secondary", text: r.feedback }) : null,
    r.errors?.length ? h("div", { class: "stack", style: { gap: "6px" } }, h("div", { class: "row", style: { color: "var(--danger)", fontWeight: "600" } }, icon("octagon", 18), "Afirmații care contrazic manualul"),
      r.errors.map((e) => h("div", { text: `• ${e}` }))) : null,
    h("div", { class: "stack", style: { gap: "8px" } }, h("div", { class: "headline", style: { fontSize: "15px" }, text: "Idei esențiale" }),
      r.ideas.map((v) => {
        const st = STATUS[v.status] ?? STATUS.missing;
        return h("div", { class: "idea" }, h("span", { style: { color: st.color } }, icon(st.icon, 18)), h("div", {}, h("div", { class: "reading-sm", text: v.idea }), h("div", { class: "caption", style: { color: st.color }, text: st.label })));
      })),
    r.missingTerms.length ? h("div", { class: "stack", style: { gap: "6px" } }, h("div", { class: "headline", style: { fontSize: "15px" }, text: "Termeni cheie care lipsesc" }),
      h("div", { class: "flow" }, r.missingTerms.map((t) => pill(t, { tint: "var(--terracotta)" })))) : null,
    section.ideasGenerated ? null : h("div", { class: "caption", text: "Pentru această secțiune ideile esențiale sunt propozițiile textului." }));
}
