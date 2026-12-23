// Decks, cards and the SM-2 review session. Mirrors Features/Flashcards/FlashcardViews.swift.
import { h, clear, redraw, group, cell, button, sheet, emptyState, searchField, confirmDelete, haptic, toast } from "../ui.js";
import { icon } from "../icons.js";
import { REVIEW_GRADES, sm2, sm2Preview, count, matches, dayDate, shuffle } from "../domain.js";
import { uuid } from "../db.js";
import { openCardEditor } from "./editors.js";
import { openSource } from "./question-ui.js";

const cardsOf = (data, deckID) => data.all("cards").filter((c) => c.deckId === deckID);
const isCardDue = (now) => (c) => c.due <= now;

// ---------------------------------------------------------------- decks

export async function decksView(ctx) {
  const { data } = ctx;
  await data.defaultDeck(); // the first visit creates one, as on iOS
  const body = h("div");

  const deleteDeck = (deck) => {
    const cards = cardsOf(data, deck.id);
    confirmDelete(`Ștergi setul „${deck.name}”?`, cards.length ? `Se șterg și cardurile din el (${cards.length}). Acțiunea nu poate fi anulată.` : "Setul este gol.", async () => {
      await data.write([{ store: "decks", delete: deck.id }, ...cards.map((c) => ({ store: "cards", delete: c.id }))]);
      if (!data.all("decks").length) await data.defaultDeck();
      draw();
    });
  };

  function draw() {
    const due = isCardDue(Date.now());
    const total = data.all("cards").filter(due).length;
    redraw(body,
      group(null, total ? cell({ href: "#/repetitie", iconName: "play", title: `Repetă toate cardurile scadente (${total})` })
        : h("div", { class: "cell secondary" }, h("span", { class: "ic" }, icon("checkCircle", 22)), "Niciun card scadent acum"),
        "Cardurile revin după un interval care crește cu fiecare răspuns bun (repetiție spațiată SM-2). Creează carduri din orice text al manualului: selectează-l și alege „Flashcard”."),
      group("Seturi", data.all("decks").sort((a, b) => a.createdAt - b.createdAt).map((deck) => {
        const cards = cardsOf(data, deck.id);
        const fresh = cards.filter((c) => c.reps === 0).length;
        return h("div", { class: "cell" },
          h("a", { class: "rowbtn", href: `#/set/${deck.id}` }, h("div", { class: "headline", text: deck.name }),
            h("div", { class: "footnote", text: `${count(cards.length, "card", "carduri")} · ${cards.filter(due).length} de repetat · ${count(fresh, "nou", "noi")}` })),
          h("button", { type: "button", class: "iconbtn", "aria-label": `Șterge setul ${deck.name}`, on: { click: () => deleteDeck(deck) } }, icon("trash", 20)));
      })));
  }

  const newDeck = () => {
    const create = async (close) => {
      const name = [...input.value.trim()].slice(0, 100).join("");
      if (!name) return;
      try { await data.put("decks", { id: uuid(), name, createdAt: Date.now() }); } catch (e) { toast(`Setul nu a putut fi salvat: ${e.message}`); return; }
      close();
      draw();
    };
    const input = h("input", { type: "text", placeholder: "Nume", "aria-label": "Numele setului", on: {
      input: () => s.setConfirm(!input.value.trim()), keydown: (e) => { if (e.key === "Enter") { e.preventDefault(); create(s.close); } } } });
    const s = sheet({ title: "Set nou", confirm: { label: "Creează", disabled: true, onClick: create }, body: group("Nume", h("div", { class: "cell" }, input)) });
  };

  draw();
  return {
    title: "Flashcarduri", large: true, tab: "flashcarduri", el: body,
    actions: [h("button", { type: "button", class: "iconbtn", "aria-label": "Set nou", on: { click: newDeck } }, icon("folderPlus", 22))],
  };
}

// ---------------------------------------------------------------- one deck

export function deckView(ctx, deckID) {
  const { data } = ctx;
  const deck = data.get("decks", deckID);
  if (!deck) return { title: "Set", tab: "flashcarduri", el: emptyState("cards", "Setul nu mai există") };
  let query = "";
  const list = h("div");

  const row = (c) => h("div", { class: "cell" },
    h("button", { type: "button", class: "rowbtn", on: { click: () => openCardEditor(ctx, c, null, draw) } },
      h("div", { class: "clamp2", text: c.front || "(fără față)" }),
      h("div", { class: "clamp2 footnote", text: c.back }),
      h("div", { class: "caption", text: c.reps === 0 ? "nou" : `următoarea: ${dayDate(c.due)}` })),
    h("button", { type: "button", class: "iconbtn", "aria-label": `Șterge cardul ${c.front.slice(0, 60)}`, on: { click: () =>
      confirmDelete("Ștergi cardul?", c.front.slice(0, 140), async () => { await data.remove("cards", c.id); draw(); }) } }, icon("trash", 20)));

  function draw() {
    const cards = cardsOf(data, deckID).sort((a, b) => b.createdAt - a.createdAt);
    const due = cards.filter(isCardDue(Date.now())).length;
    const shown = cards.filter((c) => matches(`${c.front} ${c.back}`, query));
    search.hidden = !cards.length;
    redraw(list,
      cards.length ? group(null, cell({ href: `#/repetitie?set=${deckID}`, iconName: "play", title: `Repetă (${count(due, "scadent", "scadente")})` }))
        : emptyState("cards", "Niciun card în acest set", "Adaugă unul cu + sau selectează text în manual și alege „Flashcard”."),
      cards.length ? group(count(cards.length, "card", "carduri"), shown.length ? shown.map(row) : h("div", { class: "cell footnote", text: "Niciun card găsit." })) : null);
  }

  const search = searchField("", "Caută în carduri", (v) => { query = v; draw(); });
  draw();
  return {
    title: deck.name, large: true, tab: "flashcarduri", el: h("div", {}, search, list),
    actions: [h("button", { type: "button", class: "iconbtn", "aria-label": "Card nou", on: { click: () => openCardEditor(ctx, null, { deckID }, draw) } }, icon("plus", 22))],
  };
}

// ---------------------------------------------------------------- review session

/** Flip, then rate; ratings reschedule the card with SM-2. "?set=<id>" limits the session to one deck. */
export function cardStudyView(ctx, query) {
  const { data, content } = ctx;
  const deckID = query.get("set");
  let queue = [], reviewed = 0, flipped = false, busy = false;
  const root = h("div", { class: "stack", style: { gap: "20px", paddingTop: "8px" } });

  const load = (all) => {
    const cards = data.all("cards").filter((c) => !deckID || c.deckId === deckID);
    queue = all ? shuffle(cards) : cards.filter(isCardDue(Date.now())).sort((a, b) => a.due - b.due);
    flipped = false;
    draw();
  };

  let cardEl = null, backFace = null, frontFace = null, controls = null;

  function flip() {
    if (flipped || !queue.length) return;
    flipped = true;
    haptic();
    cardEl.classList.add("flipped");
    frontFace.inert = true;
    backFace.inert = false;
    drawControls();
    backFace.focus({ preventScroll: true }); // screen readers read the answer
  }

  async function rate(grade) {
    if (!flipped || busy) return;
    busy = true; // a double tap must not rate the next card too
    const card = queue[0];
    const updated = { ...card, ...sm2(card, grade, Date.now()) };
    try {
      await data.write([{ store: "cards", value: updated }, data.recordActivity("card")]);
    } catch (e) {
      toast(`Evaluarea nu a putut fi salvată: ${e.message}`);
      return;
    } finally {
      busy = false;
    }
    haptic();
    reviewed++;
    flipped = false;
    queue.shift();
    if (grade === 0) queue.push(updated); // "Din nou" comes back in this session once the others are done
    draw();
  }

  function drawControls() {
    clear(controls);
    if (!flipped) { controls.append(button("Arată răspunsul", flip)); return; }
    const now = Date.now();
    controls.append(h("div", { class: "grades" }, REVIEW_GRADES.map((g) => h("button", { type: "button", class: g.value === 0 ? "again" : g.value === 2 ? "good" : "", on: { click: () => rate(g.value) } },
      g.label, h("small", { text: sm2Preview(queue[0], g.value, now) })))));
  }

  function draw() {
    clear(root);
    const card = queue[0];
    if (!card) {
      root.append(emptyState("seal", reviewed > 0 ? "Gata pentru azi" : "Niciun card de repetat",
        reviewed > 0 ? `Ai repetat ${count(reviewed, "card", "carduri")}.` : "Cardurile noi și cele scadente apar aici.",
        reviewed === 0 && data.all("cards").some((c) => !deckID || c.deckId === deckID) ? button("Repetă toate cardurile oricum", () => load(true), { kind: "secondary" }) : null));
      return;
    }
    const ch = card.chapterID ? content.chapterInfo(card.chapterID) : null;
    frontFace = h("div", { class: "face" }, h("div", { class: "caption", text: "Întrebare" }), h("div", { class: "reading", text: card.front }));
    backFace = h("div", { class: "face back", tabindex: "-1" }, h("div", { class: "caption", text: "Răspuns" }), h("div", { class: "reading", style: { flex: "1" }, text: card.back }),
      card.pid && ch ? h("button", { type: "button", class: "linkbtn footnote", style: { textAlign: "left", color: "var(--accent)" }, on: { click: () =>
        openSource(ctx, content.citation({ chapterID: card.chapterID, page: card.page, pid: card.pid })) } }, `Sursa: ${ch.title}${card.page ? ` · p. ${card.page}` : ""}`) : null);
    backFace.inert = true;
    cardEl = h("div", { class: "flipcard", on: { click: flip } }, frontFace, backFace);
    controls = h("div");
    root.append(h("div", { class: "footnote", style: { textAlign: "center" }, role: "status", text: `${count(reviewed, "repetat", "repetate")} · ${count(queue.length, "rămas", "rămase")}` }),
      h("div", { class: "card-stage" }, cardEl), controls);
    drawControls();
  }

  const onKey = (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey || e.repeat || document.querySelector(".scrim") || !queue.length) return;
    if (!flipped && e.key === " " && !e.target.closest?.("button, a")) { e.preventDefault(); flip(); }
    else if (flipped && /^[1-4]$/.test(e.key)) { e.preventDefault(); rate(Number(e.key) - 1); }
  };
  document.addEventListener("keydown", onKey);
  load(false);
  return { title: "Repetiție", tab: "flashcarduri", reading: true, el: root, onLeave: () => document.removeEventListener("keydown", onKey) };
}
