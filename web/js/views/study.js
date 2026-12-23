// Studiu tab: hub, chapter hub, summary, manual reader. Mirrors Features/Study/StudyHubView.swift.
import { h, featureTile, sectionTitle, surface, group, cell, aiBadge, stepperCell, button, emptyState } from "../ui.js";
import { icon } from "../icons.js";
import { count, newSchedule } from "../domain.js";
import { uuid } from "../db.js";
import { createTest } from "./tests.js";

export function studyHub(ctx) {
  const { content } = ctx;
  return {
    title: "Studiu", large: true, tab: "studiu",
    el: h("div", { class: "stack" },
      sectionTitle("Învață"),
      featureTile("#/asistent", "Întreabă AI & Căutare în manuale", "Răspunsuri cu citări din bibliografie (Academic / Simplificat) și căutare rapidă.", "sparkles", "Nou"),
      featureTile("#/recall", "Active recall evaluat de AI", "Alegi o secțiune, scrii din memorie, primești evaluarea pe idei esențiale.", "brain"),
      featureTile("#/completari", "Fill in the blanks", "Fraze din manual cu termenii cheie lipsă.", "insert"),
      featureTile("#/notite", "Notițe", "Notițele tale, cu legătură la pasajul din manual.", "note"),
      featureTile("#/surse", "Referințe și surse", "Bibliografia și cum a fost creat conținutul.", "books"),
      sectionTitle("Capitole", String(content.chapters.length)),
      h("p", { class: "footnote", style: { margin: "0" }, text: "Rezumat, mindmap, textul manualului, recall și grile pentru fiecare capitol." }),
      content.books.map((b) => h("section", {}, h("div", { class: "group-label", style: { marginLeft: "4px" }, text: b.title }),
        h("div", { class: "group" }, content.chaptersInBook(b.id).map((c) => cell({ href: `#/capitol/${c.id}`, title: c.title })))))),
  };
}

export function chapterHub(ctx, id) {
  const { content } = ctx;
  const ch = content.chapterInfo(id);
  if (!ch) return { title: "Capitol", tab: "studiu", el: emptyState("warning", "Capitol necunoscut") };
  return {
    title: ch.title, tab: "studiu",
    el: h("div", {},
      h("div", { class: "group", style: { marginTop: "8px" } }, h("div", { class: "cell", style: { flexDirection: "column", alignItems: "flex-start", gap: "2px" } },
        h("div", { class: "footnote", text: content.book(ch.book)?.title ?? ch.book }),
        h("div", { class: "footnote", text: `Paginile ${ch.pageFrom}–${ch.pageTo} · ${ch.questionCount} grile · ${ch.paragraphCount} paragrafe` }))),
      group("Recapitulare", [
        cell({ href: `#/rezumat/${id}`, iconName: "doc", title: "Rezumatul capitolului", detail: ch.hasSummary ? "AI" : null }),
        cell({ href: `#/mindmap/${id}`, iconName: "mindmap", title: "Mindmap", detail: ch.hasAIMindmap ? "AI" : null }),
        cell({ href: `#/manual/${id}`, iconName: "pages", title: "Citește manualul" }),
      ]),
      group("Exersează", [
        cell({ href: `#/recall?ch=${id}`, iconName: "brain", title: "Active recall", detail: count(ch.recallCount, "secțiune", "secțiuni") }),
        cell({ href: `#/completari?ch=${id}`, iconName: "insert", title: "Fill in the blanks", detail: count(ch.clozeCount, "frază", "fraze") }),
      ]),
      group("Grile", [
        cell({ href: `#/setup/practice?ch=${id}`, iconName: "bolt", title: "Antrenament pe capitol" }),
        cell({ href: `#/setup/pages?ch=${id}`, iconName: "pages", title: "Test pe interval de pagini" }),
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
        value: {
          id: uuid(),
          deckId: deck.id,
          front,
          back,
          source: { chapterID: id, pid: null, page: info.pageFrom },
          ...newSchedule(now),
          createdAt: now,
        },
      });
    }
    if (ops.length) await ctx.data.write(ops);
    ctx.go(`/set/${deck.id}`);
  };
  const hasDeckMaterial = !!(s?.keyPoints?.length || body.sections?.length);
  return {
    title: "Rezumat", tab: "studiu", reading: true,
    actions: [h("a", { href: `#/mindmap/${id}`, class: "iconbtn", "aria-label": "Mindmap" }, icon("mindmap", 22))],
    el: h("div", { class: "stack" },
      h("h1", { class: "largetitle", style: { fontSize: "26px" }, text: info.title }),
      hasDeckMaterial ? button("Generează flashcarduri din acest capitol", generateDeck, { kind: "secondary" }) : null,
      s ? surface({ class: "stack selectable", style: { gap: "12px" }, dataset: { source: JSON.stringify({ chapterID: id, pid: null, page: null, heading: "Rezumat" }) } },
        h("div", {}, aiBadge(content.index.studyModel)),
        h("h3", { class: "headline", style: { margin: 0 }, text: "Sinteză" }),
        s.text.split(/\n+/).map((p) => h("p", { class: "reading", style: { margin: 0 }, text: p })),
        h("h3", { class: "headline", style: { margin: "4px 0 0" }, text: "De reținut" }),
        h("ul", { class: "keypoints" }, s.keyPoints.map((p) => h("li", { text: p }))),
        h("div", { class: "caption", text: `Sursa: ${content.book(info.book)?.title ?? ""}, ${info.title}, paginile ${info.pageFrom}–${info.pageTo}. Verifică cifrele importante în manual.` }))
        : surface({}, h("p", { class: "secondary", style: { margin: 0 }, text: "Rezumatul acestui capitol nu a fost generat." })),
      body.sections.length ? h("div", {}, sectionTitle("Pe secțiuni", String(body.sections.length)),
        surface({ class: "tight" }, body.sections.map((sec) => h("details", { class: "section-points" },
          h("summary", { text: sec.heading }),
          h("ul", { class: "keypoints", style: { marginTop: "8px" } }, sec.points.map((p) => h("li", { text: p }))))))) : null),
  };
}

const readerPages = new Map();

export async function readerView(ctx, id, query) {
  const { content } = ctx;
  const info = content.chapterInfo(id);
  if (!info) return { title: "Manual", tab: "studiu", el: emptyState("warning", "Capitol necunoscut") };
  const body = await content.chapter(id);
  if (!readerPages.has(id)) {
    const from = parseInt(query.get("from") ?? "", 10), to = parseInt(query.get("to") ?? "", 10);
    readerPages.set(id, { from: Number.isFinite(from) ? from : info.pageFrom, to: Number.isFinite(to) ? to : info.pageTo });
  }
  const pg = readerPages.get(id);
  const paragraphs = body.paragraphs.filter((p) => p.page >= pg.from && p.page <= Math.max(pg.from, pg.to));
  const nQuestions = paragraphs.reduce((t, p) => t + p.questions, 0);
  const startTest = async () => {
    const id2 = await createTest(ctx, { mode: "pages", chapterIDs: [id], count: 999, live: true, shuffleQuestions: true, shuffleOptions: true,
      includeBank: true, pageFrom: pg.from, pageTo: pg.to });
    ctx.go(`/test/${id2}`);
  };
  const out = [];
  paragraphs.forEach((p, i) => {
    if (i === 0 || paragraphs[i - 1].heading !== p.heading) out.push(h("div", { class: "heading-label", text: p.heading }));
    out.push(h("div", { class: "stack", style: { gap: "4px" } },
      h("div", { class: "reading selectable", dataset: { source: JSON.stringify({ chapterID: id, pid: p.pid, page: p.page, heading: p.heading }) }, text: p.text }),
      h("div", { class: "caption", text: `p. ${p.page}${p.questions ? ` · ${count(p.questions, "grilă", "grile")}` : ""}` })));
  });
  ctx.data.write([ctx.data.recordActivity("reading")]).catch(() => {});
  return {
    title: "Manual", tab: "studiu", reading: true,
    el: h("div", { class: "stack" },
      h("div", { class: "group", style: { marginTop: "8px" } },
        stepperCell(`De la p. ${pg.from}`, pg.from, info.pageFrom, info.pageTo, 1, (v) => { pg.from = v; pg.to = Math.max(v, pg.to); ctx.refresh(); }),
        stepperCell(`Până la p. ${pg.to}`, pg.to, pg.from, info.pageTo, 1, (v) => { pg.to = v; ctx.refresh(); })),
      h("p", { class: "footnote", style: { margin: 0 }, text: "Selectează text și alege „Notiță” sau „Flashcard” din meniul care apare." }),
      out,
      button(`Test pe aceste pagini · ${count(nQuestions, "grilă", "grile")}`, startTest, { disabled: nQuestions === 0 })),
  };
}
