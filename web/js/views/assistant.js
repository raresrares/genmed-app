// Cited RAG AI Chat ("Întreabă manualele") + Global Search over textbook paragraphs, VLM tables/figures, and questions.
import { h, clear, surface, sectionTitle, pill, button, spinner, emptyState, aiBadge } from "../ui.js";
import { icon } from "../icons.js";
import { api } from "../community.js";
import { matches } from "../domain.js";
import { openCardEditor } from "./editors.js";

const state = {
  tab: "chat", // "chat" | "search"
  mode: "academic", // "academic" | "simplified"
  cid: "",
  question: "",
  searchQuery: "",
  loading: false,
  error: null,
  chatResult: null,
  searchResult: null,
};

function citationCard(ctx, c) {
  const modLabel = c.modality && c.modality !== "text" ? c.modality.toUpperCase() : null;
  const href = c.cid ? `#/manual/${c.cid}${c.page ? `?from=${c.page}&to=${c.page}` : ""}` : null;
  return surface(
    { class: "stack", style: { gap: "6px" } },
    h(
      "div",
      { class: "row", style: { flexWrap: "wrap", gap: "6px", alignItems: "center" } },
      pill(`[${c.n}]`),
      modLabel ? pill(modLabel, { tint: "var(--terracotta)" }) : null,
      h("span", { class: "footnote", style: { fontWeight: "600" }, text: `${c.book} · ${c.chapter}` }),
      c.page ? h("span", { class: "footnote", text: `p. ${c.page}` }) : null,
      h("span", { class: "spacer" }),
      href ? h("a", { href, class: "footnote", style: { color: "var(--accent)", fontWeight: "600" }, text: "Deschide în manual" }) : null
    ),
    c.heading ? h("div", { class: "footnote", style: { fontWeight: "600" }, text: c.heading }) : null,
    h("p", { class: "reading", style: { margin: 0, fontSize: "14px" }, text: c.snippet }),
    h(
      "div",
      { class: "row", style: { gap: "8px" } },
      button(
        "Salvează flashcard",
        () => openCardEditor(ctx, null, {
          front: c.heading ? `${c.heading} (${c.book}, p. ${c.page ?? "?"})` : `${c.chapter}`,
          back: c.snippet,
          chapterID: c.cid || null,
          pid: c.pid || null,
          page: c.page ?? null,
        }),
        { kind: "secondary", small: true }
      )
    )
  );
}

function localQuestionSearch(ctx, query, cid) {
  const out = [];
  for (const q of ctx.content.questions.values()) {
    if (cid && q.chapterID !== cid) continue;
    const hay = `${q.question} ${q.options.join(" ")}`;
    if (matches(hay, query)) {
      const ch = ctx.content.chapterInfo(q.chapterID);
      out.push({
        qid: q.id,
        cid: q.chapterID,
        book: ch?.book ?? "",
        chapter: ch?.title ?? "",
        page: q.page,
        question: q.question,
        type: q.correct.length === 1 ? "CS" : "CM",
      });
      if (out.length >= 20) break;
    }
  }
  return out;
}

export function assistantView(ctx, query) {
  if (query?.get("tab") === "search") state.tab = "search";
  if (query?.get("ch")) state.cid = query.get("ch");

  const body = h("div", { class: "stack" });

  async function runChat() {
    const q = state.question.trim();
    if (!q) return;
    state.loading = true;
    state.error = null;
    draw();
    try {
      state.chatResult = await api("POST", "/api/chat", {
        question: q,
        mode: state.mode,
        cid: state.cid || undefined,
        k: 5,
      }, { timeout: 120000 });
    } catch (e) {
      state.error = e.kind === "unauthorized"
        ? "Autentifică-te în Setări › Cont pentru a folosi tutorele AI și căutarea pe server."
        : e.message;
    } finally {
      state.loading = false;
      draw();
    }
  }

  async function runSearch() {
    const q = state.searchQuery.trim();
    if (!q) return;
    state.loading = true;
    state.error = null;
    draw();
    try {
      const qs = new URLSearchParams({ q, limit: "15" });
      if (state.cid) qs.set("cid", state.cid);
      state.searchResult = await api("GET", `/api/search?${qs.toString()}`);
    } catch (e) {
      // Offline / unauthenticated fallback: search local bank questions
      state.searchResult = {
        query: q,
        paragraphs: [],
        questions: localQuestionSearch(ctx, q, state.cid),
        offlineFallback: true,
      };
      if (e.kind === "unauthorized") {
        state.error = "Neautentificat: afișez doar rezultatele din grilele locale. Autentifică-te în Setări › Cont pentru căutarea completă în manuale și tabele.";
      }
    } finally {
      state.loading = false;
      draw();
    }
  }

  function chapterPicker() {
    return h(
      "select",
      {
        "aria-label": "Filtrează pe capitol",
        value: state.cid,
        on: { change: (e) => { state.cid = e.target.value; } },
      },
      h("option", { value: "", text: "Toate capitolele (Kumar, Lawrence, Sinopsis)" }),
      ctx.content.chapters.map((c) => h("option", { value: c.id, text: `${c.book} · ${c.title}` }))
    );
  }

  function draw() {
    clear(body);

    // Mode switcher: AI Chat vs Global Search
    const switcher = h(
      "div",
      { class: "row", style: { gap: "8px" } },
      button("Întreabă AI", () => { state.tab = "chat"; state.error = null; draw(); }, { kind: state.tab === "chat" ? "primary" : "secondary" }),
      button("Căutare în manuale", () => { state.tab = "search"; state.error = null; draw(); }, { kind: state.tab === "search" ? "primary" : "secondary" })
    );
    body.appendChild(switcher);

    if (state.tab === "chat") {
      const input = h("textarea", {
        rows: 3,
        placeholder: "Ex.: Care sunt criteriile de severitate și tratamentul de primă intenție în pancreatita acută?",
        value: state.question,
        on: {
          input: (e) => { state.question = e.target.value; },
          keydown: (e) => { if ((e.metaKey || e.ctrlKey) && e.key === "Enter") runChat(); },
        },
      });
      const styleToggle = h(
        "div",
        { class: "row", style: { gap: "8px", flexWrap: "wrap" } },
        button("Academic", () => { state.mode = "academic"; draw(); }, { kind: state.mode === "academic" ? "primary" : "secondary", small: true }),
        button("Simplificat", () => { state.mode = "simplified"; draw(); }, { kind: state.mode === "simplified" ? "primary" : "secondary", small: true }),
        h("span", { class: "spacer" }),
        button(state.loading ? "Se caută…" : "Întreabă", runChat, { disabled: state.loading })
      );

      body.appendChild(
        surface(
          { class: "stack", style: { gap: "10px" } },
          h("div", { class: "footnote", text: "Răspuns strict din bibliografia oficială (paragrafe + tabele/figuri VLM), cu citări exacte [1]–[5]." }),
          chapterPicker(),
          input,
          styleToggle
        )
      );

      if (state.error) {
        body.appendChild(surface({ class: "stack", style: { gap: "8px" } },
          h("div", { class: "footnote", style: { color: "var(--terracotta)" }, text: state.error }),
          !ctx.community.signedIn ? h("a", { href: "#/cont", class: "footnote", style: { color: "var(--accent)", fontWeight: "600" }, text: "Mergi la Setări › Cont" }) : null));
      }
      if (state.loading) body.appendChild(spinner());

      if (state.chatResult && !state.loading) {
        const r = state.chatResult;
        body.appendChild(
          surface(
            { class: "stack", style: { gap: "10px" } },
            h("div", { class: "row", style: { gap: "8px", flexWrap: "wrap" } },
              aiBadge(r.generator === "extractive" ? "Extractiv (BM25)" : r.generator),
              pill(r.mode === "simplified" ? "Simplificat" : "Academic", { tint: "var(--text-2)" })),
            r.warning ? h("div", { class: "footnote", style: { color: "var(--terracotta)" }, text: r.warning }) : null,
            ...r.answer.split(/\n{2,}/).map((p) => h("p", { class: "reading", style: { margin: 0 }, text: p }))
          )
        );
        if (r.citations?.length) {
          body.appendChild(sectionTitle("Surse citate", String(r.citations.length)));
          for (const c of r.citations) body.appendChild(citationCard(ctx, c));
        }
      }
    } else {
      const input = h("input", {
        type: "search",
        placeholder: "Caută un termen, medicament, scor sau valoare prag…",
        value: state.searchQuery,
        on: {
          input: (e) => { state.searchQuery = e.target.value; },
          keydown: (e) => { if (e.key === "Enter") runSearch(); },
        },
      });
      body.appendChild(
        surface(
          { class: "stack", style: { gap: "10px" } },
          chapterPicker(),
          h("div", { class: "row", style: { gap: "8px" } },
            h("div", { style: { flex: "1" } }, input),
            button(state.loading ? "Caut…" : "Caută", runSearch, { disabled: state.loading }))
        )
      );

      if (state.error) {
        body.appendChild(surface({}, h("div", { class: "footnote", style: { color: "var(--terracotta)" }, text: state.error })));
      }
      if (state.loading) body.appendChild(spinner());

      if (state.searchResult && !state.loading) {
        const sr = state.searchResult;
        if (!sr.paragraphs.length && !sr.questions.length) {
          body.appendChild(emptyState("search", "Niciun rezultat", "Încearcă un termen mai scurt sau elimină filtrul de capitol."));
        }
        if (sr.paragraphs.length) {
          body.appendChild(sectionTitle("Pasaje & Tabele din manuale", String(sr.paragraphs.length)));
          sr.paragraphs.forEach((p, idx) => body.appendChild(citationCard(ctx, { ...p, n: idx + 1 })));
        }
        if (sr.questions.length) {
          body.appendChild(sectionTitle("Grile potrivite", String(sr.questions.length)));
          for (const q of sr.questions) {
            body.appendChild(
              surface(
                { class: "stack", style: { gap: "4px" } },
                h("div", { class: "row", style: { gap: "6px" } },
                  pill(q.type),
                  h("span", { class: "footnote", text: `${q.book} · ${q.chapter}${q.page ? `, p. ${q.page}` : ""}` })),
                h("div", { style: { fontWeight: "500" }, text: q.question })
              )
            );
          }
        }
      }
    }
  }

  draw();
  return { title: "Întreabă AI & Căutare", large: true, tab: "studiu", el: body };
}
