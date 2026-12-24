// UAsk AI Tutor + Fast Global Search over concepts & 12,310+ questions.
// Fixes: search input layout (.btn.small), 2-char medical acronyms, instant local fallback + clickable question previews.
import { h, clear, surface, sectionTitle, pill, button, segmented, loadingTip, emptyState, aiBadge } from "../ui.js";
import { api } from "../community.js";
import { matches } from "../domain.js";
import { openReview } from "./results.js";

const state = {
  tab: "chat", // "chat" | "search"
  mode: "simplified", // "simplified" | "academic"
  cid: "",
  question: "",
  searchQuery: "",
  loading: false,
  error: null,
  chatResult: null,
  searchResult: null,
};

function citationCard(ctx, c) {
  const href = c.cid ? `#/companion/${c.cid}${c.page ? `?from=${c.page}&to=${c.page}` : ""}` : null;
  return surface(
    { class: "stack", style: { gap: "6px" } },
    h(
      "div",
      { class: "row", style: { flexWrap: "wrap", gap: "6px", alignItems: "center" } },
      pill(`[${c.n}]`),
      h("span", { class: "footnote", style: { fontWeight: "600" }, text: `${c.book} · ${c.chapter}` }),
      c.page ? h("span", { class: "footnote", text: `p. ${c.page}` }) : null,
      h("span", { class: "spacer" }),
      href ? h("a", { href, class: "footnote", style: { color: "var(--accent)", fontWeight: "600" }, text: "Deschide paginile →" }) : null,
    ),
    c.heading ? h("div", { class: "footnote", style: { fontWeight: "600" }, text: c.heading }) : null,
  );
}

export function resetAssistantState() {
  Object.assign(state, {
    tab: "chat", mode: "simplified", cid: "", question: "", searchQuery: "",
    loading: false, error: null, chatResult: null, searchResult: null,
  });
}

export function localQuestionSearch(ctx, query, cid) {
  const out = [];
  for (const q of ctx.content.questions.values()) {
    if (cid && q.chapter !== cid) continue;
    const hay = `${q.stem} ${q.options.join(" ")} ${q.heading ?? ""}`;
    if (matches(hay, query)) {
      const ch = ctx.content.chapterInfo(q.chapter);
      out.push({
        qid: q.id,
        cid: q.chapter,
        book: ch?.book ?? "",
        chapter: ch?.title ?? "",
        page: q.page,
        question: q.stem,
        type: q.correct.length === 1 ? "CS" : "CM",
      });
      if (out.length >= 25) break;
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
        ? "Conectează-te din Setări › Cont ca să folosești UAsk AI."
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
      const qs = new URLSearchParams({ q, limit: "20" });
      if (state.cid) qs.set("cid", state.cid);
      const res = await api("GET", `/api/search?${qs.toString()}`);
      // If BM25 misses exact short substrings (e.g. units/acronyms), supplement with instant local matches
      if (!res.questions?.length) {
        const localQs = localQuestionSearch(ctx, q, state.cid);
        if (localQs.length) res.questions = localQs;
      }
      state.searchResult = res;
    } catch {
      // Seamless local search when offline
      state.searchResult = {
        query: q,
        paragraphs: [],
        questions: localQuestionSearch(ctx, q, state.cid),
        offlineFallback: true,
      };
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
      h("option", { value: "", text: "Toate capitolele" }),
      ctx.content.chapters.map((c) => h("option", { value: c.id, text: `${c.book} · ${c.title}` })),
    );
  }

  function draw() {
    clear(body);

    body.appendChild(
      segmented(
        [{ value: "chat", label: "Întreabă AI" }, { value: "search", label: "Căutare rapidă" }],
        state.tab,
        (v) => { state.tab = v; state.error = null; draw(); },
        "Mod asistent",
      ),
    );

    if (state.tab === "chat") {
      const input = h("textarea", {
        rows: 3,
        placeholder: "Ex.: Criterii de severitate în pancreatita acută?",
        value: state.question,
        on: {
          input: (e) => { state.question = e.target.value; },
          keydown: (e) => { if ((e.metaKey || e.ctrlKey) && e.key === "Enter") runChat(); },
        },
      });
      const controls = h(
        "div",
        { class: "row", style: { gap: "8px", flexWrap: "wrap" } },
        segmented(
          [{ value: "simplified", label: "Pe scurt" }, { value: "academic", label: "Academic" }],
          state.mode,
          (v) => { state.mode = v; draw(); },
          "Stil răspuns",
        ),
        h("span", { class: "spacer" }),
        button(state.loading ? "Se caută…" : "Întreabă", runChat, { small: true, disabled: state.loading }),
      );

      body.appendChild(
        surface(
          { class: "stack", style: { gap: "10px" } },
          h("div", { class: "footnote", text: "Răspunde direct din tematica oficială și indică pagina din manual." }),
          chapterPicker(),
          input,
          controls,
        ),
      );

      if (state.error) {
        body.appendChild(surface({ class: "stack", style: { gap: "8px" } },
          h("div", { class: "footnote", style: { color: "var(--terracotta)" }, text: state.error }),
          !ctx.community.signedIn ? h("a", { href: "#/cont", class: "footnote", style: { color: "var(--accent)", fontWeight: "600" }, text: "Conectează-te →" }) : null));
      }
      if (state.loading) body.appendChild(loadingTip("UAsk AI caută în bibliografia oficială…"));

      if (state.chatResult && !state.loading) {
        const r = state.chatResult;
        body.appendChild(
          surface(
            { class: "stack", style: { gap: "10px" } },
            h("div", { class: "row", style: { gap: "8px", flexWrap: "wrap" } },
              aiBadge(r.generator === "extractive" ? "Referințe din manual" : r.generator),
              pill(r.mode === "simplified" ? "Pe scurt" : "Academic", { tint: "var(--text-2)" })),
            r.warning ? h("div", { class: "footnote", style: { color: "var(--terracotta)" }, text: r.warning }) : null,
            ...r.answer.split(/\n{2,}/).map((p) => h("p", { class: "reading", style: { margin: 0 }, text: p })),
          ),
        );
        if (r.citations?.length) {
          body.appendChild(sectionTitle("Pagini citate", String(r.citations.length)));
          for (const c of r.citations) body.appendChild(citationCard(ctx, c));
        }
      }
    } else {
      const input = h("input", {
        type: "search",
        "data-testid": "search-input",
        placeholder: "Caută termen, medicament, scor sau prag (ex. qSOFA, HbA1c)…",
        value: state.searchQuery,
        on: {
          input: (e) => { state.searchQuery = e.target.value; },
          keydown: (e) => { if (e.key === "Enter") { e.preventDefault(); runSearch(); } },
        },
      });
      const searchForm = h(
        "form",
        { class: "stack", style: { gap: "10px" }, on: { submit: (e) => { e.preventDefault(); runSearch(); } } },
        chapterPicker(),
        h("div", { class: "row", style: { gap: "8px" } },
          h("div", { style: { flex: "1", minWidth: "0" } }, input),
          h("button", { type: "submit", class: "btn primary small", "data-testid": "search-submit", disabled: state.loading, text: state.loading ? "Caut…" : "Caută" })),
        h("div", { class: "uask-chips" }, ["qSOFA", "HbA1c", "FEVS", "CURB-65", "Light"].map((term) =>
          h("button", {
            type: "button", class: "chip-btn", text: term,
            on: { click: () => { state.searchQuery = term; runSearch(); } },
          }))),
      );
      body.appendChild(surface({}, searchForm));

      if (state.error) {
        body.appendChild(surface({}, h("div", { class: "footnote", style: { color: "var(--terracotta)" }, text: state.error })));
      }
      if (state.loading) body.appendChild(loadingTip("Căutăm în manuale și în cele 12.310 grile…"));

      if (state.searchResult && !state.loading) {
        const sr = state.searchResult;
        if (!sr.paragraphs.length && !sr.questions.length) {
          body.appendChild(emptyState("search", "Niciun rezultat", "Încearcă un termen mai scurt sau caută în toate capitolele."));
        }
        if (sr.paragraphs.length) {
          body.appendChild(sectionTitle("Secțiuni din manuale", String(sr.paragraphs.length)));
          sr.paragraphs.forEach((p, idx) => body.appendChild(citationCard(ctx, { ...p, n: idx + 1 })));
        }
        if (sr.questions.length) {
          body.appendChild(sectionTitle("Grile găsite", String(sr.questions.length)));
          for (const q of sr.questions) {
            const rec = ctx.record(q.qid);
            body.appendChild(
              h("button", {
                type: "button",
                class: "surface stack",
                style: { gap: "4px", textAlign: "left", width: "100%", cursor: rec ? "pointer" : "default" },
                on: rec ? { click: () => openReview(ctx, 1, 1, rec, { qid: rec.id, perm: [0, 1, 2, 3, 4] }, null, { preview: true }) } : {},
              },
                h("div", { class: "row", style: { gap: "6px", flexWrap: "wrap" } },
                  pill(q.type, { tint: q.type === "CS" ? "var(--accent)" : "var(--terracotta)" }),
                  h("span", { class: "footnote", text: `${q.book} · ${q.chapter}${q.page ? `, p. ${q.page}` : ""}` })),
                h("div", { style: { fontWeight: "500" }, text: q.question })),
            );
          }
        }
      }
    }
  }

  draw();
  return { title: "UAsk AI & Căutare", large: true, tab: "studiu", el: body };
}
