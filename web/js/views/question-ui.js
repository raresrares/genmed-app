// Shared question pieces: option rows, header, correction panel, source passage. Mirrors Features/Tests/QuestionViews.swift.
import { h, append, clear, pill, sheet, spinner, surface } from "../ui.js";
import { icon } from "../icons.js";
import { LETTERS, fold } from "../domain.js";
import { openCardEditor } from "./editors.js";

/** mark: "idle" | "selected" | {correct, marked} */
export function optionRow(letter, text, mark, multiple, onClick) {
  const revealed = typeof mark === "object";
  const marked = mark === "selected" || (revealed && mark.marked);
  const cls = ["option", multiple ? "multi" : "", mark === "selected" ? "selected" : "", revealed ? "revealed" : "",
    revealed && mark.correct ? "correct" : "", revealed && !mark.correct && mark.marked ? "wrong" : "", revealed && mark.marked ? "marked" : ""].join(" ");
  const status = revealed ? (mark.correct ? icon(mark.marked ? "checkCircle" : "circle", 22) : mark.marked ? icon("xCircle", 22) : null) : null;
  const value = mark === "selected" ? "marcată" : revealed ? `${mark.correct ? "corectă" : "greșită"}, ${mark.marked ? "marcată de tine" : "nemarcată"}` : "";
  return h("button", { type: "button", class: cls, "aria-pressed": String(marked), "aria-label": `Varianta ${letter}: ${text}${value ? `, ${value}` : ""}`,
    on: { click: onClick } },
    h("span", { class: "letter", text: letter }), h("span", { style: { flex: "1" }, text }),
    status ? h("span", { class: "status", style: { color: mark.correct ? "var(--success)" : "var(--danger)" } }, status) : null);
}

export function questionHeader(ctx, number, total, record) {
  const ch = record.chapterID ? ctx.content.chapterInfo(record.chapterID) : null;
  return h("div", {},
    h("div", { class: "row" },
      pill(record.correct.length === 1 ? "CS" : "CM", { tint: record.correct.length === 1 ? "var(--accent)" : "var(--terracotta)",
        label: record.correct.length === 1 ? "Complement simplu: un singur răspuns corect" : "Complement multiplu: 2–4 răspunsuri corecte" }),
      record.source !== "bank" ? pill(record.author ? `de ${record.author}` : record.source === "mine" ? "Grila mea" : "Comunitate", { iconName: "user" }) : null,
      h("span", { class: "spacer" }), h("span", { class: "footnote", text: `${number} / ${total}` })),
    h("div", { class: "stem", text: record.stem }),
    ch ? h("div", { class: "footnote", text: ch.title + (record.page ? ` · p. ${record.page}` : "") }) : null);
}

/** Correction: result, correct letters, explanation, manual quote per option, source and flashcard buttons. */
export function explanationPanel(ctx, record, options, evidence, correctLetters, result) {
  const hasEvidence = evidence.some((e) => e);
  return surface({ class: "stack", style: { gap: "12px" } },
    result ? h("div", { class: "row" },
      h("span", { style: { color: result.exact ? "var(--success)" : "var(--danger)" } }, icon(result.exact ? "seal" : "xCircle", 22)),
      h("span", { class: "headline", text: result.exact ? "Corect" : "Greșit" }), h("span", { class: "spacer" }),
      h("span", { class: "footnote", text: `${result.points} / ${result.maxPoints} puncte` })) : null,
    h("div", { class: "headline", style: { fontSize: "15px" }, text: `Răspuns corect: ${correctLetters.join(", ")}` }),
    record.explanation ? h("div", { class: "reading-sm", text: record.explanation }) : null,
    hasEvidence ? h("div", { class: "muted-box stack", style: { gap: "8px" } },
      h("div", { class: "footnote", style: { fontWeight: "600" }, text: "Ce spune manualul" }),
      evidence.map((q, i) => q ? h("div", { class: "ev-row" }, h("b", { class: correctLetters.includes(LETTERS[i]) ? "ok" : "", text: LETTERS[i] }),
        h("span", { class: "quote", text: `„${q}”` })) : null)) : null,
    h("div", { class: "row", style: { flexWrap: "wrap" } },
      record.pid && record.chapterID ? h("button", { type: "button", class: "bordered", on: { click: () => openSource(ctx, ctx.content.citation({
        chapterID: record.chapterID, heading: record.heading, page: record.page, pid: record.pid })) } }, icon("book", 16), "Sursa") : null,
      h("button", { type: "button", class: "bordered", on: { click: () => openCardEditor(ctx, null, {
        front: `${record.stem}\n\n${options.map((o, i) => `${LETTERS[i]}. ${o}`).join("\n")}`,
        back: `Corect: ${correctLetters.join(", ")}\n\n${record.explanation}`, chapterID: record.chapterID, pid: record.pid, page: record.page }) } },
        icon("plusCard", 16), "Flashcard")),
    record.source === "bank" ? h("div", { class: "caption", text: "Grilă și explicație generate automat din manual. Verifică în sursă." }) : null);
}

/** Paragraph text with the quote highlighted; selectable (Notiță / Flashcard menu). */
export function passageText(text, quote, source) {
  const el = h("div", { class: "reading selectable", dataset: { source: JSON.stringify(source) } });
  let start = -1, len = 0;
  if (quote) {
    const ft = fold(text), fq = fold(quote);
    if (ft.length === text.length && fq.length === quote.length) { start = ft.indexOf(fq); len = quote.length; }
    else { start = text.indexOf(quote); len = quote.length; }
  }
  if (start >= 0) el.append(text.slice(0, start), h("mark", { class: "highlight", text: text.slice(start, start + len) }), text.slice(start + len));
  else el.textContent = text;
  return el;
}

export function openSource(ctx, citation) {
  const body = h("div", { class: "stack", style: { paddingTop: "12px" } }, spinner());
  sheet({ title: "Sursa", body });
  ctx.content.chapter(citation.chapterID).then((ch) => {
    const p = ch.paragraphs.find((x) => x.pid === citation.pid);
    append(clear(body), [
      h("div", { class: "headline", text: citation.bookTitle }),
      h("div", { class: "footnote", text: citation.chapterTitle }),
      p ? h("div", { class: "headline", style: { color: "var(--accent)", fontSize: "15px" }, text: p.heading }) : null,
      p ? passageText(p.text, citation.quote, { chapterID: citation.chapterID, pid: p.pid, page: p.page, heading: p.heading })
        : h("p", { class: "err", text: "Paragraful nu a fost găsit în conținut." }),
      p ? h("div", { class: "footnote", text: `Pagina ${p.page} din fișierul capitolului. Selectează text pentru notiță sau flashcard.` }) : null]);
  }).catch((e) => body.replaceChildren(h("p", { class: "err", text: e.message })));
}
