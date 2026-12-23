// The student's own questions and the shared community ones. Mirrors Features/Questions/QuestionViews+Mine.swift.
import { h, redraw, group, cell, pill, emptyState, confirmDelete } from "../ui.js";
import { icon } from "../icons.js";
import { count, relative } from "../domain.js";
import { communityRecord } from "../content.js";
import { createTest, defaultConfig } from "./tests.js";
import { openReview } from "./results.js";
import { openQuestionEditor } from "./editors.js";

const kindPill = (q) => pill(q.correct.length === 1 ? "CS" : "CM", { tint: q.correct.length === 1 ? "var(--accent)" : "var(--terracotta)" });

/** Starts a test and opens it; a failure is shown in the list. */
const starter = (ctx, make, onError) => async () => {
  try { ctx.go(`/test/${await make()}`); } catch (e) { onError(e.message); }
};

export function myQuestionsView(ctx) {
  const { data, content, community } = ctx;
  const body = h("div");
  let error = null;

  const start = starter(ctx, () => createTest(ctx, { ...defaultConfig("practice"), count: 999, includeBank: false, includeMine: true }, { title: "Grilele mele" }),
    (m) => { error = m; draw(); });

  const remove = (q) => confirmDelete("Ștergi grila?", q.stem.slice(0, 140), async () => {
    // Still on the server: hide now, withdraw on the next sync.
    if (q.remoteID != null) await data.put("questions", { ...data.get("questions", q.id), pendingDeletion: true, needsSync: true });
    else await data.remove("questions", q.id);
    draw();
    community.sync();
  });

  const row = (q) => {
    const shared = q.visibility === "shared";
    const ch = q.chapterID ? content.chapterInfo(q.chapterID) : null;
    return h("div", { class: "cell" },
      h("button", { type: "button", class: "rowbtn", on: { click: () => openQuestionEditor(ctx, data.get("questions", q.id) ?? q, draw) } },
        h("div", { class: "clamp3", text: q.stem }),
        h("div", { class: "flow", style: { margin: "4px 0 2px" } }, kindPill(q),
          pill(shared ? "Partajată" : "Privată", { iconName: shared ? "people" : "lock", tint: shared ? "var(--accent)" : "var(--text-2)" }),
          shared && q.needsSync ? pill(community.signedIn ? "Se trimite" : "Neconectat", { iconName: "upload", tint: "var(--terracotta)" }) : null),
        ch ? h("div", { class: "caption", text: ch.title }) : null),
      h("button", { type: "button", class: "iconbtn", "aria-label": `Șterge grila ${q.stem.slice(0, 60)}`, on: { click: () => remove(q) } }, icon("trash", 20)));
  };

  function draw() {
    const questions = data.all("questions").filter((q) => !q.pendingDeletion).sort((a, b) => b.updatedAt - a.updatedAt);
    redraw(body,
      questions.length ? group(null, cell({ onClick: start, iconName: "play", title: `Test din grilele mele (${questions.length})` })) : null,
      error ? h("p", { class: "err", role: "alert", text: error }) : null,
      questions.length ? group(null, questions.map(row), "Grilele private rămân doar în acest browser. Cele partajate sunt trimise serverului comunității când ești conectat.")
        : emptyState("pencil", "Nicio grilă proprie", "Scrie grile cu 5 variante și 1–4 răspunsuri corecte."));
  }

  draw();
  return {
    title: "Grilele mele", large: true, tab: "grile", el: body, onLeave: community.onChange(draw), // "Se trimite" disappears once synced
    actions: [h("button", { type: "button", class: "iconbtn", "aria-label": "Grilă nouă", on: { click: () => openQuestionEditor(ctx, null, draw) } }, icon("plus", 22))],
  };
}

export function communityView(ctx) {
  const { data, content, community } = ctx;
  const body = h("div");
  let error = null;

  const start = starter(ctx, () => createTest(ctx, { ...defaultConfig("community"), count: 999 }), (m) => { error = m; draw(); });

  const row = (q) => {
    const ch = q.chapterID ? content.chapterInfo(q.chapterID) : null;
    const record = communityRecord(q);
    return h("button", { type: "button", class: "cell", on: { click: () => openReview(ctx, 1, 1, record, { qid: record.id, perm: [0, 1, 2, 3, 4] }, null, { preview: true }) } },
      h("div", { class: "grow" }, h("div", { class: "clamp3", text: q.stem }),
        h("div", { class: "row caption", style: { gap: "6px", marginTop: "4px" } }, kindPill(q), `de ${q.author}${ch ? ` · ${ch.title}` : ""}`)));
  };

  function draw() {
    const questions = data.all("community").sort((a, b) => b.updatedAt - a.updatedAt);
    redraw(body,
      group(null, [
        ...(community.signedIn ? [cell({ title: "Conectat ca", detail: community.user.name }), community.lastSync ? cell({ title: "Actualizat", detail: relative(community.lastSync) }) : null,
          cell({ onClick: () => community.sync(), iconName: "redo", title: community.syncing ? "Se sincronizează…" : "Sincronizează acum" })]
          : [cell({ href: "#/cont", iconName: "user", title: "Conectează-te", subtitle: "Ai nevoie de un cont pe acest server ca să vezi și să partajezi grile." })]),
        questions.length ? cell({ onClick: start, iconName: "play", title: `Test din grilele comunității (${questions.length})` }) : null,
      ]),
      community.lastError ? h("p", { class: "warnline", text: community.lastError }) : null,
      error ? h("p", { class: "err", role: "alert", text: error }) : null,
      questions.length ? group(count(questions.length, "grilă partajată", "grile partajate"), questions.map(row))
        : community.signedIn && !community.syncing ? emptyState("people", "Nicio grilă partajată încă", "Grilele pe care colegii le marchează „partajate” apar aici.") : null);
  }

  draw();
  const off = community.onChange(draw);
  community.sync();
  return { title: "Comunitate", large: true, tab: "grile", el: body, onLeave: off };
}
