// Studiu tab (Sprint 1: Book-Companion Mode replaces textbook reader, Exam-Yield Radar, AMBOSS High-Yield toggle & Concept Cards).
// Mirrors Features/Study/StudyHubView.swift.
import { h, clear, featureTile, sectionTitle, surface, group, cell, aiBadge, numberCell, segmented, button, emptyState, pill } from "../ui.js";
import { icon } from "../icons.js";
import { count, matches, newSchedule } from "../domain.js";
import { uuid } from "../db.js";
import { createTest } from "./tests.js";
import { openConceptCard } from "./question-ui.js";

const YIELD_LABELS = { hot: "High-Yield 🔥", medium: "Mediu", standard: "Standard" };
let highYieldOnly = false;
let studyTab = "capitole"; // "capitole" | "instrumente"
let studyBookFilter = "";
let studySearch = "";

export function studyHub(ctx) {
  const { content } = ctx;
  const tabsWrap = h("div");
  const panel = h("div", { class: "stack" });

  function draw() {
    clear(tabsWrap);
    tabsWrap.appendChild(
      segmented(
        [{ value: "capitole", label: `Capitole (${content.chapters.length})` }, { value: "instrumente", label: "Instrumente" }],
        studyTab,
        (v) => { studyTab = v; draw(); },
        "Secțiuni Studiu",
      ),
    );
    clear(panel);

    if (studyTab === "instrumente") {
      panel.append(
        featureTile("#/asistent", "UAsk AI & Căutare rapidă", "Întreabă AI cu pagină din carte sau caută instant în grile.", "sparkles", "AI"),
        featureTile("#/cifre", "Cifre, Doze & Tabele", "Praguri clinice și scoruri frecvente la examen.", "bolt"),
        featureTile("#/recall", "Active recall", "Scrii din memorie ideile cheie și vezi ce ai omis.", "brain"),
        featureTile("#/completari", "Fill in the blanks", "Fraze scurte cu termenii cheie lipsă.", "insert"),
        featureTile("#/notite", "Notițele mele", "Notițe organizate pe capitole și pagini.", "note"),
        featureTile("#/surse", "Bibliografie și surse", "Tematica oficială și alinierea la Erata MS.", "books"),
      );
      return;
    }

    const filterInput = h("input", {
      type: "search",
      placeholder: "Caută capitol…",
      value: studySearch,
      on: { input: (e) => { studySearch = e.target.value; drawChaptersList(); } },
    });
    const bookChips = h("div", { class: "preset-row" }, [
      { id: "", label: "Toate" },
      ...content.books.map((b) => ({ id: b.id, label: b.short })),
    ].map((b) => h("button", {
      type: "button",
      class: `chip-btn${studyBookFilter === b.id ? " active" : ""}`,
      text: b.label,
      on: { click: () => { studyBookFilter = b.id; draw(); } },
    })));
    const listWrap = h("div", { class: "stack" });

    function drawChaptersList() {
      clear(listWrap);
      const books = studyBookFilter ? content.books.filter((b) => b.id === studyBookFilter) : content.books;
      let shownAny = false;
      for (const b of books) {
        const chs = content.chaptersInBook(b.id).filter((c) => !studySearch.trim() || matches(c.title, studySearch));
        if (!chs.length) continue;
        shownAny = true;
        listWrap.append(
          h("section", {},
            h("div", { class: "group-label", style: { marginLeft: "4px", marginTop: "8px" }, text: b.title }),
            h("div", { class: "group" }, chs.map((c) => cell({
              href: `#/capitol/${c.id}`,
              title: c.title,
              subtitle: `p. ${c.pageFrom}–${c.pageTo} · ${c.questionCount} grile`,
              detail: content.isChapterLocked?.(c.id)
                ? pill("Pro", { tint: "var(--terracotta)" })
                : (c.yieldTier === "hot" ? h("span", { class: "yield-hot", text: "High-Yield" }) : null),
            })))),
        );
      }
      if (!shownAny) listWrap.append(emptyState("search", "Niciun capitol găsit", "Încearcă alt termen sau apasă „Toate”."));
    }

    panel.append(filterInput, bookChips, listWrap);
    drawChaptersList();
  }

  draw();
  return {
    title: "Studiu", large: true, tab: "studiu",
    el: h("div", { class: "stack" }, tabsWrap, panel),
  };
}

export function chapterHub(ctx, id) {
  const { content } = ctx;
  const ch = content.chapterInfo(id);
  if (!ch) return { title: "Capitol", tab: "studiu", el: emptyState("warning", "Capitol necunoscut") };
  const rangeTxt = ch.printedRanges?.length > 1
    ? ch.printedRanges.map(([a, b]) => (a === b ? `${a}` : `${a}–${b}`)).join(", ")
    : `${ch.pageFrom}–${ch.pageTo}`;
  return {
    title: ch.title, tab: "studiu",
    el: h("div", {},
      h("div", { class: "group", style: { marginTop: "8px" } }, h("div", { class: "cell", style: { flexDirection: "column", alignItems: "flex-start", gap: "4px" } },
        h("div", { class: "row", style: { gap: "6px", flexWrap: "wrap" } },
          h("span", { class: "footnote", text: content.book(ch.book)?.title ?? ch.book }),
          ch.yieldTier ? pill(YIELD_LABELS[ch.yieldTier] ?? ch.yieldTier, { tint: ch.yieldTier === "hot" ? "var(--terracotta)" : "var(--text-2)" }) : null),
        h("div", { class: "footnote", text: `Pagini manual tipărit: ${rangeTxt} · ${ch.questionCount} grile (${ch.csCount ?? 0} CS, ${ch.cmCount ?? 0} CM)${ch.multihopCount ? ` · ${ch.multihopCount} integrative` : ""}` }))),
      group("Cu cartea pe birou", [
        cell({ href: `#/companion/${id}`, iconName: "pages", title: "Book-Companion pe pagini", detail: "High-Yield" }),
        cell({ href: `#/rezumat/${id}`, iconName: "doc", title: "Sinteză & Carduri concept", detail: ch.conceptCount ? `${ch.conceptCount} carduri` : null }),
        cell({ href: `#/mindmap/${id}`, iconName: "mindmap", title: "Mindmap", detail: ch.hasAIMindmap ? "AI" : null }),
      ]),
      group("Exersează", [
        cell({ href: `#/recall?ch=${id}`, iconName: "brain", title: "Active recall", detail: count(ch.recallCount, "secțiune", "secțiuni") }),
        cell({ href: `#/completari?ch=${id}`, iconName: "insert", title: "Fill in the blanks", detail: count(ch.clozeCount, "frază", "fraze") }),
        ch.cutoffDrillCount ? cell({ href: `#/cifre?ch=${id}`, iconName: "bolt", title: "Cifre, Doze & Tabele", detail: count(ch.cutoffDrillCount, "prag", "praguri") }) : null,
      ]),
      group("Grile", [
        cell({ href: `#/setup/practice?ch=${id}`, iconName: "bolt", title: "Antrenament pe capitol" }),
        cell({ href: `#/setup/pages?ch=${id}`, iconName: "pages", title: "Test pe interval de pagini (carte)" }),
        cell({ href: `#/setup/exam?ch=${id}`, iconName: "timer", title: "Simulare pe capitol" }),
      ])),
  };
}

export async function summaryView(ctx, id) {
  const { content } = ctx;
  const info = content.chapterInfo(id);
  if (!info) return { title: "Rezumat", tab: "studiu", el: emptyState("warning", "Capitol necunoscut") };
  const body = await content.chapter(id);
  const s = body.summary;
  const concepts = body.concepts ?? [];

  const generateDeck = async () => {
    const now = Date.now();
    const deckName = `${info.book} · ${info.title}`.slice(0, 90);
    let deck = ctx.data.all("decks").find((d) => d.name === deckName);
    const ops = [];
    if (!deck) {
      deck = { id: uuid(), name: deckName, createdAt: now };
      ops.push({ store: "decks", value: deck });
    }
    const existing = new Set(ctx.data.all("cards").filter((c) => c.deckId === deck.id).map((c) => c.back));
    const pairs = [];
    if (s?.keyPoints?.length) {
      s.keyPoints.forEach((pt, idx) => pairs.push([`${info.title} — Punct cheie #${idx + 1}`, pt]));
    }
    for (const sec of body.sections || []) {
      if (sec.points?.length) {
        pairs.push([`${info.title} · ${sec.heading} — ce trebuie reținut?`, sec.points.map((p) => `• ${p}`).join("\n")]);
      }
    }
    for (const [front, back] of pairs) {
      if (existing.has(back)) continue;
      ops.push({
        store: "cards",
        value: { id: uuid(), deckId: deck.id, front, back, source: { chapterID: id, page: info.pageFrom }, ...newSchedule(now), createdAt: now },
      });
    }
    if (ops.length) await ctx.data.write(ops);
    ctx.go(`/set/${deck.id}`);
  };

  const hasDeckMaterial = !!(s?.keyPoints?.length || body.sections?.length);
  return {
    title: "Sinteză & Concepte", tab: "studiu", reading: true,
    actions: [h("a", { href: `#/mindmap/${id}`, class: "iconbtn", "aria-label": "Mindmap" }, icon("mindmap", 22))],
    el: h("div", { class: "stack" },
      h("h1", { class: "largetitle", style: { fontSize: "26px" }, text: info.title }),
      h("div", { class: "row", style: { gap: "8px", flexWrap: "wrap" } },
        button(highYieldOnly ? "Mod High-Yield: ACTIV" : "Mod High-Yield (AMBOSS)", () => { highYieldOnly = !highYieldOnly; ctx.refresh(); },
          { kind: highYieldOnly ? "primary" : "secondary", small: true }),
        hasDeckMaterial ? button("Generează flashcarduri", generateDeck, { kind: "secondary", small: true }) : null),
      s ? surface({ class: "stack", style: { gap: "12px" } },
        h("div", {}, aiBadge(content.index.studyModel)),
        h("h3", { class: "headline", style: { margin: 0 }, text: "Sinteză" }),
        ...s.text.split(/\n+/).map((p) => h("p", { class: `reading ${highYieldOnly ? "hy-dim" : ""}`, style: { margin: 0 }, text: p })),
        h("h3", { class: "headline", style: { margin: "4px 0 0" }, text: "De reținut (High-Yield)" }),
        h("ul", { class: "keypoints" }, s.keyPoints.map((p) => h("li", { text: p }))),
        h("div", { class: "caption", text: `Referință manual tipărit: ${content.book(info.book)?.short ?? ""}, ${info.title}, p. ${info.pageFrom}–${info.pageTo}.` }))
        : surface({}, h("p", { class: "secondary", style: { margin: 0 }, text: "Sinteza acestui capitol nu este disponibilă." })),
      concepts.length ? h("div", {}, sectionTitle("Carduri de concept", String(concepts.length)),
        h("div", { class: "group" }, concepts.map((c) => {
          const isHY = c.cutoffs?.length > 0 || c.traps?.length > 0;
          const pg = c.printedPages?.length > 1 ? `p. ${c.printedPages[0]}–${c.printedPages[c.printedPages.length - 1]}` : `p. ${c.printedPages?.[0] ?? info.pageFrom}`;
          return h("button", {
            type: "button", class: `cell ${highYieldOnly && !isHY ? "hy-dim" : ""}`,
            on: { click: () => openConceptCard(ctx, id, c.id, c.title, c.printedPages?.[0]) },
          },
            h("div", { class: "grow" },
              h("div", { style: { fontWeight: "500" }, text: c.title }),
              h("div", { class: "footnote", text: `${pg} · ${c.bullets.length} idei${c.cutoffs?.length ? ` · ${c.cutoffs.length} praguri` : ""}` })),
            h("span", { class: "chev" }, icon("chevronRight", 16)));
        }))) : null),
  };
}

/** Book-Companion Mode ("Cu cartea pe birou"): zero copyrighted book text — gives real-page drills, yield & highlight tips! */
export async function companionView(ctx, id, query) {
  const { content } = ctx;
  const info = content.chapterInfo(id);
  if (!info) return { title: "Book-Companion", tab: "studiu", el: emptyState("warning", "Capitol necunoscut") };
  const body = await content.chapter(id);
  const b = content.book(info.book);

  let from = parseInt(query?.get("from") ?? "", 10);
  let to = parseInt(query?.get("to") ?? "", 10);
  if (!Number.isFinite(from) || from < info.pageFrom || from > info.pageTo) from = info.pageFrom;
  if (!Number.isFinite(to) || to < from || to > info.pageTo) to = Math.min(info.pageTo, from + 9);

  const pageQs = (content.byChapter.get(id) ?? []).filter((qid) => {
    const p = content.questions.get(qid)?.page;
    return p >= from && p <= to;
  });
  const guides = (body.pageGuides ?? []).filter((g) => g.pageTo >= from && g.pageFrom <= to);
  const concepts = (body.concepts ?? []).filter((c) => c.printedPages?.some((pg) => pg >= from && pg <= to));

  const startTest = async () => {
    const tid = await createTest(ctx, { mode: "pages", chapterIDs: [id], count: 999, live: true, shuffleQuestions: true, shuffleOptions: true, includeBank: true, pageFrom: from, pageTo: to },
      { title: `${info.title} (p. ${from}–${to})`, pool: pageQs });
    ctx.go(`/test/${tid}`);
  };

  const setRange = (nf, nt) => ctx.replace(`/companion/${id}?from=${nf}&to=${nt}`);

  return {
    title: "Cu cartea pe birou", tab: "studiu", reading: true,
    el: h("div", { class: "stack" },
      surface({ class: "stack", style: { gap: "6px" } },
        h("div", { class: "row", style: { gap: "8px", flexWrap: "wrap" } },
          h("div", { class: "headline", text: `${b?.short ?? info.book} · ${info.title}` }),
          info.yieldTier === "hot" ? pill("High-Yield 🔥", { tint: "var(--terracotta)" }) : null),
        h("div", { class: "footnote", text: "Deschide manualul tipărit la paginile pe care le citești acum, apoi fixează-le cu puncte-cheie, grile strict pe acele pagini și Active Recall." })),
      h("div", { class: "group" },
        numberCell("De la pagina", from, info.pageFrom, info.pageTo, 1, (v) => setRange(v, Math.max(v, to))),
        numberCell("Până la pagina", to, from, info.pageTo, 1, (v) => setRange(from, v))),
      button(`Grile strict din p. ${from}–${to} · ${count(pageQs.length, "grilă", "grile")}`, startTest, { disabled: pageQs.length === 0 }),
      guides.length ? h("div", { class: "stack" },
        sectionTitle("Ce să subliniezi în carte", String(guides.length)),
        guides.map((g) => surface({ class: "stack", style: { gap: "8px" } },
          h("div", { class: "row", style: { gap: "8px" } },
            pill(`p. ${g.pageFrom}–${g.pageTo}`, { tint: "var(--accent)" }),
            h("span", { class: "footnote", text: count(g.questionCount, "grilă disponibilă", "grile disponibile") })),
          g.highlightTips?.length ? h("ul", { class: "keypoints", style: { margin: 0 } }, g.highlightTips.map((t) => h("li", { text: t }))) : null))) : null,
      concepts.length ? h("div", {}, sectionTitle("Carduri de concept pe aceste pagini", String(concepts.length)),
        h("div", { class: "group" }, concepts.map((c) => h("button", {
          type: "button", class: "cell",
          on: { click: () => openConceptCard(ctx, id, c.id, c.title, c.printedPages?.[0]) },
        }, h("div", { class: "grow" }, h("div", { text: c.title }), h("div", { class: "caption", text: `p. ${c.printedPages.join(", ")}` })), h("span", { class: "chev" }, icon("chevronRight", 16)))))) : null,
      h("a", { href: `#/recall?ch=${id}`, class: "btn secondary", text: "Verifică din memorie (Active Recall)" })),
  };
}
