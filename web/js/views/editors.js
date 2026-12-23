// Editors for notes, flashcards and own questions, shown as sheets from any screen.
// Mirrors NoteEditorSheet, CardEditorSheet and QuestionEditorSheet of the iOS app.
import { h, sheet, group, selectCell, haptic, toast } from "../ui.js";
import { icon } from "../icons.js";
import { LETTERS, newSchedule, validateQuestion } from "../domain.js";
import { uuid } from "../db.js";
import { log } from "../diagnostics.js";
import { openSource } from "./question-ui.js";

/** First n characters, never splitting an emoji or other surrogate pair. */
const cut = (s, n) => (s.length <= n ? s : [...s].slice(0, n).join(""));

/** An editor sheet: "Salvează" is enabled only when valid() and stays open, with a message, if saving fails. */
function editorSheet({ title, body, valid, save, saved, onSaved }) {
  const error = h("p", { class: "err", role: "alert", hidden: true });
  const s = sheet({
    title, dismissible: false, // a stray click outside must not discard what was typed
    confirm: { label: "Salvează", disabled: !valid(), onClick: async (close) => {
      if (!valid()) return;
      s.setConfirm(true);
      try {
        await save();
      } catch (e) {
        log("data", "error", `Save failed (${title}): ${e?.message ?? e}`);
        error.textContent = `Nu s-a putut salva: ${e?.message ?? "eroare necunoscută"}`;
        error.hidden = false;
        s.setConfirm(false);
        return;
      }
      haptic();
      close();
      if (saved) toast(saved);
      onSaved?.();
    } },
    body: h("div", {}, body, error),
  });
  return { refresh: () => s.setConfirm(!valid()) };
}

const TALL = { minHeight: "76px" }; // fields grow with their text (CSS field-sizing), so rows alone is not enough

const fieldCell = (el) => h("div", { class: "cell" }, el);

const sourceLabel = (ch, page) => ch.title + (page ? ` · p. ${page}` : "");

/** note: record to edit, or null for a new one pre-filled from preset {title, body, chapterID, pid, page}. */
export function openNoteEditor(ctx, note, preset = null, onSaved = null) {
  const from = note ?? preset ?? {};
  let editor = null;
  const changed = () => editor.refresh();
  const title = h("input", { type: "text", value: from.title ?? "", placeholder: "Titlu", "aria-label": "Titlu", on: { input: changed } });
  const text = h("textarea", { class: "reading-sm", rows: "9", style: { minHeight: "220px" }, value: from.body ?? "", "aria-label": "Notiță", on: { input: changed } });
  const tags = h("input", { type: "text", value: (note?.tags ?? []).join(", "), placeholder: "ex. cardio, de recitit", "aria-label": "Etichete", autocapitalize: "none" });
  const ch = from.chapterID ? ctx.content.chapterInfo(from.chapterID) : null;

  editor = editorSheet({
    title: note ? "Notiță" : "Notiță nouă",
    valid: () => !!(title.value.trim() || text.value.trim()),
    saved: note ? null : "Notița a fost salvată.",
    onSaved,
    save: () => {
      const now = Date.now();
      const fields = {
        title: cut(title.value.trim(), 200) || "Fără titlu", body: cut(text.value, 20000),
        tags: tags.value.split(",").map((t) => t.trim()).filter(Boolean).slice(0, 12), updatedAt: now,
      };
      return ctx.data.put("notes", note ? { ...note, ...fields }
        : { id: uuid(), chapterID: from.chapterID ?? null, pid: from.pid ?? null, page: from.page ?? null, createdAt: now, ...fields });
    },
    body: [
      group("Titlu", fieldCell(title)),
      group("Notiță", fieldCell(text)),
      group("Etichete", fieldCell(tags), "Separate prin virgulă. Nu scrie date care pot identifica un pacient."),
      ch ? group("Sursa", h("button", { type: "button", class: "cell accent", disabled: !from.pid, on: { click: () =>
        openSource(ctx, ctx.content.citation({ chapterID: from.chapterID, page: from.page, pid: from.pid })) } },
        h("span", { class: "ic" }, icon("book", 20)), h("div", { class: "grow", text: sourceLabel(ch, from.page) }))) : null,
    ],
  });
}

/** card: record to edit, or null for a new one pre-filled from preset {front, back, chapterID, pid, page, deckID}. */
export function openCardEditor(ctx, card, preset = null, onSaved = null) {
  const from = card ?? preset ?? {};
  const decks = ctx.data.all("decks").sort((a, b) => a.createdAt - b.createdAt);
  let deckID = preset?.deckID ?? decks[0]?.id ?? null;
  let editor = null;
  const changed = () => editor.refresh();
  const front = h("textarea", { rows: "4", style: TALL, value: from.front ?? "", placeholder: "Ce vrei să-ți amintești?", "aria-label": "Față", on: { input: changed } });
  const back = h("textarea", { rows: "6", style: TALL, value: from.back ?? "", placeholder: "Răspuns", "aria-label": "Spate", on: { input: changed } });
  const ch = from.chapterID ? ctx.content.chapterInfo(from.chapterID) : null;

  editor = editorSheet({
    title: card ? "Editează cardul" : "Card nou",
    valid: () => !!(front.value.trim() && back.value.trim()),
    saved: card ? null : "Flashcardul a fost salvat.",
    onSaved,
    save: async () => {
      const fields = { front: cut(front.value, 4000), back: cut(back.value, 8000) };
      if (card) return ctx.data.put("cards", { ...card, ...fields });
      const deck = ctx.data.get("decks", deckID) ?? await ctx.data.defaultDeck();
      const now = Date.now();
      return ctx.data.put("cards", { id: uuid(), deckId: deck.id, ...fields, chapterID: from.chapterID ?? null, pid: from.pid ?? null,
        page: from.page ?? null, ...newSchedule(now), createdAt: now });
    },
    body: [
      group("Față (întrebarea)", fieldCell(front)),
      group("Spate (răspunsul)", fieldCell(back)),
      !card && decks.length > 1 ? group(null, selectCell("Set", deckID, decks.map((d) => ({ value: d.id, label: d.name })), (v) => { deckID = v; })) : null,
      ch ? group("Sursa", h("div", { class: "cell footnote", text: sourceLabel(ch, from.page) })) : null,
    ],
  });
}

export function openQuestionEditor(ctx, question, onSaved = null) {
  const { content, community } = ctx;
  const correct = new Set(question?.correct ?? []);
  let chapterID = question?.chapterID ?? "";
  let visibility = question?.visibility ?? "private";
  let editor = null;

  const stem = h("textarea", { rows: "3", style: TALL, value: question?.stem ?? "", placeholder: "Care dintre următoarele…", "aria-label": "Enunț", on: { input: () => changed() } });
  const options = LETTERS.map((L, i) => h("textarea", { rows: "1", value: question?.options[i] ?? "", placeholder: `Varianta ${L}`, "aria-label": `Varianta ${L}`, on: { input: () => changed() } }));
  const explanation = h("textarea", { rows: "3", style: TALL, value: question?.explanation ?? "", placeholder: "De ce sunt corecte variantele alese", "aria-label": "Explicație" });
  const kind = h("span"), shareNote = h("span"), problem = h("p", { class: "warnline", role: "status" });

  const issue = () => validateQuestion(stem.value, options.map((o) => o.value), [...correct]);
  const started = () => !!(stem.value || options.some((o) => o.value) || correct.size);
  const describe = () => {
    kind.textContent = correct.size === 1 ? "Complement simplu (CS), 4 puncte." : correct.size > 1 ? "Complement multiplu (CM), 5 puncte." : "";
    shareNote.textContent = visibility !== "shared" ? ""
      : community.signedIn ? "Grila și numele tău de utilizator vor fi vizibile pentru ceilalți studenți."
      : "Conectează-te la comunitate din Setări ca să fie trimisă.";
    problem.textContent = started() ? issue() ?? "" : "";
  };
  function changed() { describe(); editor.refresh(); }

  const chapterCell = selectCell("Capitol", chapterID, [{ value: "", label: "Fără capitol" },
    ...content.books.map((b) => ({ group: b.short, options: content.chaptersInBook(b.id).map((c) => ({ value: c.id, label: c.title })) }))], (v) => { chapterID = v; });

  editor = editorSheet({
    title: question ? "Editează grila" : "Grilă nouă",
    valid: () => issue() === null,
    onSaved,
    save: async () => {
      const now = Date.now();
      // Re-read: a sync may have stored the server id while the editor was open.
      const base = question ? ctx.data.get("questions", question.id) ?? question : null;
      const fields = {
        stem: cut(stem.value.trim(), 2000), options: options.map((o) => cut(o.value.trim(), 1000)), correct: [...correct].sort(),
        explanation: cut(explanation.value, 5000), chapterID: chapterID || null, visibility, updatedAt: now,
      };
      await ctx.data.put("questions", base
        ? { ...base, ...fields, needsSync: base.visibility === "shared" || base.remoteID != null || visibility === "shared" }
        : { id: uuid(), createdAt: now, remoteID: null, pendingDeletion: false, ...fields, needsSync: visibility === "shared" });
      community.sync(); // in the background; a failure keeps the change queued
    },
    body: [
      group("Enunț", fieldCell(stem)),
      group("Variante (bifează-le pe cele corecte)", LETTERS.map((L, i) => h("div", { class: "cell", style: { alignItems: "flex-start" } },
        h("label", { class: "checkbox" }, h("input", { type: "checkbox", "aria-label": `Varianta ${L} corectă`, checked: correct.has(L),
          on: { change: (e) => { e.target.checked ? correct.add(L) : correct.delete(L); haptic(); changed(); } } })),
        h("div", { class: "grow" }, options[i]))), kind),
      group("Explicație", fieldCell(explanation)),
      group(null, [chapterCell, selectCell("Vizibilitate", visibility, [{ value: "private", label: "Privată" }, { value: "shared", label: "Partajată cu comunitatea" }],
        (v) => { visibility = v; changed(); })], shareNote),
      problem,
    ],
  });
  describe();
}
