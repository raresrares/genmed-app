// Notes with tags and search. Mirrors Features/Notes/NotesViews.swift.
import { h, redraw, pill, emptyState, searchField, confirmDelete } from "../ui.js";
import { icon } from "../icons.js";
import { matches, relative } from "../domain.js";
import { openNoteEditor } from "./editors.js";

const filter = { search: "", tag: null }; // kept while moving between screens

export function notesView(ctx) {
  const { data, content } = ctx;
  const list = h("div", { class: "stack" });

  const row = (n) => {
    const ch = n.chapterID ? content.chapterInfo(n.chapterID) : null;
    return h("div", { class: "cell" },
      h("button", { type: "button", class: "rowbtn", on: { click: () => openNoteEditor(ctx, n, null, draw) } },
        h("div", { class: "headline", text: n.title }),
        n.body ? h("div", { class: "clamp3 secondary", style: { fontSize: "15px" }, text: n.body }) : null,
        h("div", { class: "caption", text: [ch?.title, relative(n.updatedAt)].filter(Boolean).join(" · ") }),
        n.tags.length ? h("div", { class: "flow", style: { marginTop: "4px" } }, n.tags.map((t) => pill(`#${t}`))) : null),
      h("button", { type: "button", class: "iconbtn", "aria-label": `Șterge notița ${n.title}`, on: { click: () =>
        confirmDelete(`Ștergi notița „${n.title}”?`, "Acțiunea nu poate fi anulată.", async () => { await data.remove("notes", n.id); draw(); }) } }, icon("trash", 20)));
  };

  function draw() {
    const notes = data.all("notes").sort((a, b) => b.updatedAt - a.updatedAt);
    const tags = [...new Set(notes.flatMap((n) => n.tags))].sort((a, b) => a.localeCompare(b, "ro"));
    if (filter.tag && !tags.includes(filter.tag)) filter.tag = null;
    const shown = notes.filter((n) => matches(`${n.title} ${n.body} ${n.tags.join(" ")}`, filter.search) && (!filter.tag || n.tags.includes(filter.tag)));
    search.hidden = !notes.length;
    redraw(list,
      tags.length ? h("div", { class: "flow", role: "group", "aria-label": "Etichete" }, tags.map((t) => h("button", { type: "button", class: "linkbtn", "aria-pressed": String(filter.tag === t),
        on: { click: () => { filter.tag = filter.tag === t ? null : t; draw(); } } }, pill(`#${t}`, { tint: filter.tag === t ? "var(--terracotta)" : "var(--accent)" })))) : null,
      !notes.length ? emptyState("note", "Nicio notiță", "Scrie una cu butonul de sus sau selectează text în manual și alege „Notiță”.")
        : shown.length ? h("div", { class: "group" }, shown.map(row)) : emptyState("search", "Nicio notiță găsită"));
  }

  const search = searchField(filter.search, "Caută în notițe", (v) => { filter.search = v; draw(); });
  draw();
  return {
    title: "Notițe", large: true, tab: "studiu",
    actions: [h("button", { type: "button", class: "iconbtn", "aria-label": "Notiță nouă", on: { click: () => openNoteEditor(ctx, null, null, draw) } }, icon("pencil", 22))],
    el: h("div", { class: "stack" }, search, list),
  };
}
