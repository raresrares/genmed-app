// Shared question pieces (Sprint 1: AMBOSS x UWorld UX, legal-scrubbed — ZERO raw textbook prose).
// Mirrors Features/Tests/QuestionViews.swift.
import { h, append, clear, pill, sheet, spinner, surface, button, toast } from "../ui.js";
import { icon } from "../icons.js";
import { LETTERS, trapSpans } from "../domain.js";
import { api } from "../community.js";
import { openCardEditor } from "./editors.js";

function renderText(text, highlightTraps) {
  if (!highlightTraps) return text;
  return trapSpans(text).map((s) => (s.trap ? h("mark", { class: "trap-mark", text: s.text }) : s.text));
}

/** mark: "idle" | "selected" | {correct, marked} */
export function optionRow(letter, text, mark, multiple, onClick, { struck = false, onToggleStrike = null, highlightTraps = false } = {}) {
  const revealed = typeof mark === "object";
  const marked = mark === "selected" || (revealed && mark.marked);
  const cls = ["option", multiple ? "multi" : "", mark === "selected" ? "selected" : "", revealed ? "revealed" : "",
    revealed && mark.correct ? "correct" : "", revealed && !mark.correct && mark.marked ? "wrong" : "",
    revealed && mark.marked ? "marked" : "", !revealed && struck ? "struck" : ""].join(" ");
  const status = revealed ? (mark.correct ? icon(mark.marked ? "checkCircle" : "circle", 22) : mark.marked ? icon("xCircle", 22) : null) : null;
  const value = mark === "selected" ? "marcată" : revealed ? `${mark.correct ? "corectă" : "greșită"}, ${mark.marked ? "marcată de tine" : "nemarcată"}` : "";
  const btn = h("button", {
    type: "button", class: cls, "data-testid": `option-${letter}`, "aria-pressed": String(marked),
    "aria-label": `Varianta ${letter}: ${text}${value ? `, ${value}` : ""}`,
    on: {
      click: onClick,
      contextmenu: onToggleStrike ? (e) => { e.preventDefault(); onToggleStrike(); } : null,
    },
  },
    h("span", { class: "letter", text: letter }),
    h("span", { style: { flex: "1" } }, renderText(text, highlightTraps)),
    status ? h("span", { class: "status", style: { color: mark.correct ? "var(--success)" : "var(--danger)" } }, status) : null);

  if (revealed || !onToggleStrike) return btn;
  return h("div", { class: "option-wrap" },
    btn,
    h("button", {
      type: "button", class: "strike-btn", "data-testid": `strike-${letter}`, "aria-pressed": String(struck),
      "aria-label": struck ? `Anulează tăierea variantei ${letter}` : `Taie varianta ${letter}`,
      title: "Taie varianta eliminată (click dreapta pe variantă)",
      on: { click: onToggleStrike },
    }, "—"));
}

export function questionHeader(ctx, number, total, record, { highlightTraps = false } = {}) {
  const ch = record.chapterID ? ctx.content.chapterInfo(record.chapterID) : null;
  const b = ch ? ctx.content.book(ch.book) : null;
  const pageLabel = record.printedPages?.length > 1
    ? `p. ${record.printedPages[0]}–${record.printedPages[record.printedPages.length - 1]}`
    : record.page ? `p. ${record.page}` : "";
  return h("div", {},
    h("div", { class: "row", style: { flexWrap: "wrap", gap: "6px" } },
      pill(record.correct.length === 1 ? "CS" : "CM", {
        tint: record.correct.length === 1 ? "var(--accent)" : "var(--terracotta)",
        label: record.correct.length === 1 ? "Complement simplu: un singur răspuns corect" : "Complement multiplu: 2–4 răspunsuri corecte",
      }),
      record.kind === "multihop" ? pill("Integrativă", { tint: "var(--accent)" }) : null,
      record.pattern === "negation" ? pill("Capcană negație", { tint: "var(--terracotta)" }) : null,
      record.verifiedBy === "physician" ? pill("Verificat medic ✓", { tint: "var(--success)" }) : null,
      record.source !== "bank" ? pill(record.author ? `de ${record.author}` : record.source === "mine" ? "Grila mea" : "Comunitate", { iconName: "user" }) : null,
      h("span", { class: "spacer" }), h("span", { class: "footnote", text: `${number} / ${total}` })),
    h("div", { class: "stem" }, renderText(record.stem, highlightTraps)),
    ch ? h("div", { class: "footnote", text: `${b?.short ? `${b.short} · ` : ""}${ch.title}${pageLabel ? ` · ${pageLabel}` : ""}` }) : null);
}

export function openSource(ctx, citation) {
  return openConceptCard(ctx, citation.chapterID, null, citation.heading, citation.page);
}

/** Open an AMBOSS-style Concept Card bottom-sheet (synthesized facts + official printed pages, ZERO raw book text). */
export function openConceptCard(ctx, chapterID, conceptId, fallbackHeading, fallbackPage) {
  const body = h("div", { class: "stack", style: { paddingTop: "12px" } }, spinner());
  const ch = ctx.content.chapterInfo(chapterID);
  const b = ch ? ctx.content.book(ch.book) : null;
  sheet({ title: "Card concept", body });
  ctx.content.chapter(chapterID).then((chapter) => {
    const concepts = chapter.concepts ?? [];
    const c = concepts.find((x) => x.id === conceptId)
      ?? concepts.find((x) => fallbackHeading && x.title.toLowerCase() === fallbackHeading.toLowerCase())
      ?? concepts.find((x) => fallbackPage && x.printedPages?.includes(fallbackPage))
      ?? concepts[0];
    if (!c) {
      append(clear(body), [
        h("div", { class: "headline", text: fallbackHeading || ch?.title || "Concept" }),
        h("p", { class: "secondary", text: `Verifică în manualul tipărit: ${b?.short ?? ""} · ${ch?.title ?? ""}${fallbackPage ? `, p. ${fallbackPage}` : ""}.` }),
      ]);
      return;
    }
    const pgStr = c.printedPages?.length > 1 ? `p. ${c.printedPages[0]}–${c.printedPages[c.printedPages.length - 1]}` : c.printedPages?.[0] ? `p. ${c.printedPages[0]}` : "";
    append(clear(body), [
      h("div", { class: "headline", text: c.title }),
      h("div", { class: "footnote", text: `${b?.short ?? ""} · ${ch?.title ?? ""}${pgStr ? ` · ${pgStr} (manual tipărit)` : ""}` }),
      c.cutoffs?.length ? surface({ class: "stack", style: { gap: "6px" } },
        h("div", { class: "footnote yield-hot", text: "Valori prag & cifre de reținut" }),
        h("ul", { class: "keypoints", style: { margin: 0 } }, c.cutoffs.map((x) => h("li", { text: x })))) : null,
      h("div", { class: "stack", style: { gap: "6px" } },
        h("div", { class: "headline", style: { fontSize: "15px" }, text: "Idei cheie" }),
        h("ul", { class: "keypoints", style: { margin: 0 } }, c.bullets.map((x) => h("li", { text: x })))),
      h("div", { class: "row", style: { gap: "8px", flexWrap: "wrap" } },
        h("a", { href: `#/companion/${chapterID}?from=${c.printedPages?.[0] ?? ch.pageFrom}`, class: "btn secondary", text: "Deschide Book-Companion" }),
        button("Salvează flashcard", () => openCardEditor(ctx, null, {
          front: `${c.title} (${b?.short ?? ""}, ${pgStr}) — idei esențiale?`,
          back: c.bullets.map((x) => `• ${x}`).join("\n"),
          chapterID, page: c.printedPages?.[0] ?? null,
        }), { kind: "secondary" })),
    ]);
  }).catch((e) => body.replaceChildren(h("p", { class: "err", text: e.message })));
}

/** 1-tap Question Error Reporting sheet (persists locally + posts to POST /api/reports if online). */
export function openReportDialog(ctx, record) {
  const reasons = [
    ["wrong_key", "Barem / răspuns corect greșit"],
    ["ambiguous", "Enunț sau variantă ambiguă"],
    ["wrong_page", "Pagină din manual incorectă"],
    ["typo", "Greșeală de tastare / diacritice"],
  ];
  let reason = reasons[0][0];
  let note = "";
  const status = h("p", { class: "footnote", style: { margin: 0 } });
  const body = h("div", { class: "stack", style: { paddingTop: "12px", gap: "10px" } },
    h("div", { class: "footnote", text: `Grila ${record.id} · ${record.page ? `p. ${record.page}` : ""}` }),
    h("div", { class: "stack", style: { gap: "6px" } }, reasons.map(([val, label]) =>
      h("label", { class: "row", style: { gap: "8px", cursor: "pointer" } },
        h("input", { type: "radio", name: "report_reason", value: val, checked: val === reason, on: { change: () => { reason = val; } } }),
        h("span", { text: label })))),
    h("textarea", { rows: 3, placeholder: "Detalii opționale (ex. pagina exactă sau eroarea din Erata MS)…", on: { input: (e) => { note = e.target.value; } } }),
    status);

  const s = sheet({
    title: "Raportează o eroare",
    body,
    confirm: {
      label: "Trimite",
      onClick: async (close) => {
        const payload = { qid: record.id, chapter: record.chapterID ?? "", page: record.page ?? null, reason, note: note.trim() };
        try {
          await api("POST", "/api/reports", payload);
          close();
          toast("Mulțumim! Raportul a fost trimis echipei.");
        } catch {
          // Offline / unauthenticated fallback: queue locally in kv
          const queued = ctx.data.kv("pendingReports", []);
          await ctx.data.setKV("pendingReports", [...queued, { ...payload, at: Date.now() }].slice(-100));
          close();
          toast("Raport salvat local (va fi trimis când ești conectat).");
        }
      },
    },
  });
  return s;
}

/** UWorld-style Correction Panel: verdict, per-option A-E rationales, 10s takeaway, Concept Card, UAsk AI chips, Report. */
export function explanationPanel(ctx, record, options, rationales, correctLetters, result) {
  const ch = record.chapterID ? ctx.content.chapterInfo(record.chapterID) : null;
  const b = ch ? ctx.content.book(ch.book) : null;
  const hasRationales = Array.isArray(rationales) && rationales.some((e) => e);
  const uaskBox = h("div", { class: "stack", style: { gap: "8px" } });

  async function askUAsk(chipLabel, promptText) {
    clear(uaskBox).append(spinner());
    try {
      const r = await api("POST", "/api/chat", {
        question: promptText,
        mode: "simplified",
        cid: record.chapterID || undefined,
        k: 4,
      }, { timeout: 120000 });
      clear(uaskBox).append(
        surface({ class: "stack", style: { gap: "8px" } },
          h("div", { class: "row", style: { gap: "6px" } },
            pill("UAsk AI", { tint: "var(--accent)" }),
            h("span", { class: "footnote", text: chipLabel })),
          ...r.answer.split(/\n{2,}/).map((p) => h("p", { class: "reading-sm", style: { margin: 0 }, text: p }))));
    } catch (e) {
      clear(uaskBox).append(h("div", { class: "footnote", style: { color: "var(--terracotta)" },
        text: e.kind === "unauthorized"
          ? "Autentifică-te în Setări › Cont pentru a folosi tutorele UAsk AI."
          : e.message }));
    }
  }

  const baseQ = `Grila: "${record.stem}"\nVariante:\n${options.map((o, i) => `${LETTERS[i]}. ${o}`).join("\n")}\nCorecte: ${correctLetters.join(", ")}.`;
  const chips = [
    ["De ce sunt greșite distractorii?", `${baseQ}\nExplică pe scurt, punct cu punct, de ce fiecare variantă greșită este falsă conform bibliografiei oficiale.`],
    ["Compară într-un tabel", `${baseQ}\nFă un tabel comparativ scurt între conceptele din această grilă pentru a nu le mai confunda la examen.`],
    ["Dă-mi un mnemonic", `${baseQ}\nPropune un mnemonic scurt în română pentru a reține exact variantele corecte și valorile prag.`],
  ];

  const pageStr = record.printedPages?.length > 1
    ? `p. ${record.printedPages[0]}–${record.printedPages[record.printedPages.length - 1]}`
    : record.page ? `p. ${record.page}` : "";

  return surface({ class: "stack", style: { gap: "12px" } },
    result ? h("div", { class: "row" },
      h("span", { style: { color: result.exact ? "var(--success)" : "var(--danger)" } }, icon(result.exact ? "seal" : "xCircle", 22)),
      h("span", { class: "headline", text: result.exact ? "Corect" : "Greșit" }), h("span", { class: "spacer" }),
      h("span", { class: "footnote", text: `${result.points} / ${result.maxPoints} puncte` })) : null,
    h("div", { class: "headline", style: { fontSize: "15px" }, text: `Răspuns corect: ${correctLetters.join(", ")}` }),
    record.explanation ? h("div", { class: "takeaway-box stack", style: { gap: "4px" } },
      h("div", { class: "caption", style: { color: "var(--accent)", fontWeight: "700" }, text: "OBIECTIV DE 10 SECUNDE" }),
      h("div", { class: "reading-sm", text: record.explanation })) : null,
    hasRationales ? h("div", { class: "muted-box stack", style: { gap: "8px" } },
      h("div", { class: "footnote", style: { fontWeight: "600" }, text: "Analiză pe variante (A–E)" }),
      rationales.map((txt, i) => txt ? h("div", { class: "ev-row" },
        h("b", { class: correctLetters.includes(LETTERS[i]) ? "ok" : "", text: LETTERS[i] }),
        h("span", { class: "footnote", style: { color: "var(--text)" }, text: txt })) : null)) : null,
    ch ? h("div", { class: "footnote", text: `Referință bibliografie oficială: ${b?.short ?? ch.book}, ${ch.title}${pageStr ? `, ${pageStr}` : ""}` }) : null,
    h("div", { class: "stack", style: { gap: "6px" } },
      h("div", { class: "caption", style: { fontWeight: "600" }, text: "Întreabă UAsk AI despre această grilă" }),
      h("div", { class: "uask-chips" }, chips.map(([label, promptText]) =>
        h("button", { type: "button", class: "chip-btn", text: label, on: { click: () => askUAsk(label, promptText) } }))),
      uaskBox),
    h("div", { class: "row", style: { flexWrap: "wrap", gap: "8px" } },
      record.chapterID ? h("button", {
        type: "button", class: "bordered",
        on: { click: () => openConceptCard(ctx, record.chapterID, record.conceptIds?.[0], record.heading, record.page) },
      }, icon("book", 16), "Card concept") : null,
      h("button", {
        type: "button", class: "bordered",
        on: { click: () => openCardEditor(ctx, null, {
          front: `${record.stem}\n\n${options.map((o, i) => `${LETTERS[i]}. ${o}`).join("\n")}`,
          back: `Corect: ${correctLetters.join(", ")}\n\n${record.explanation}\n(${b?.short ?? ""} ${pageStr})`,
          chapterID: record.chapterID, page: record.page,
        }) },
      }, icon("plusCard", 16), "Flashcard"),
      h("button", {
        type: "button", class: "bordered",
        on: { click: () => openReportDialog(ctx, record) },
      }, icon("flag", 16), "Raportează eroare")));
}
