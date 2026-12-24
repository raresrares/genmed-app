// "Cifre, Doze & Tabele" Speed Trainer — powered by VLM-extracted tables in content-cutoffs.json.
import { h, clear, surface, pill, button, select, emptyState, haptic } from "../ui.js";
import { openCardEditor } from "./editors.js";

export function filterDrills(drills, cid) {
  return cid ? drills.filter((d) => d.chapter === cid) : drills;
}

export async function cutoffsView(ctx, query) {
  const { content } = ctx;
  const { drills = [] } = await content.cutoffs();
  if (!drills.length) {
    return { title: "Cifre, Doze & Tabele", tab: "studiu", el: emptyState("bolt", "Niciun prag încărcat", "Rulează build_content_v2.py pentru a genera antrenorul de tabele.") };
  }

  let cid = query?.get("ch") ?? "";
  let idx = 0;
  let revealed = false;
  let known = 0, missed = 0;
  const body = h("div", { class: "stack" });

  const filtered = () => filterDrills(drills, cid);

  function draw() {
    clear(body);
    const list = filtered();
    const chOpts = [{ value: "", label: `Toate capitolele (${drills.length} praguri)` },
      ...content.chapters.filter((c) => drills.some((d) => d.chapter === c.id)).map((c) => ({ value: c.id, label: `${c.book} · ${c.title}` }))];

    body.appendChild(surface({ class: "row", style: { gap: "10px", flexWrap: "wrap", alignItems: "center" } },
      h("div", { style: { flex: "1", minWidth: "200px" } }, select(cid, chOpts, (v) => { cid = v; idx = 0; revealed = false; draw(); }, "Filtrează capitol")),
      pill(`✓ ${known}`, { tint: "var(--success)" }),
      pill(`✗ ${missed}`, { tint: "var(--danger)" })));

    if (!list.length) {
      body.appendChild(emptyState("bolt", "Niciun tabel extras pentru acest capitol"));
      return;
    }
    const cur = list[idx % list.length];
    body.appendChild(surface({ class: "stack", style: { gap: "14px" } },
      h("div", { class: "row", style: { gap: "8px" } },
        pill(cur.category === "cutoff" ? "Prag numeric" : "Tabel / Scor", { tint: "var(--terracotta)" }),
        h("span", { class: "footnote", text: cur.source }),
        h("span", { class: "spacer" }),
        h("span", { class: "footnote", text: `${(idx % list.length) + 1} / ${list.length}` })),
      h("div", { class: "headline", style: { fontSize: "19px", lineHeight: "1.4" }, text: cur.prompt }),
      revealed
        ? h("div", { class: "takeaway-box stack", "data-testid": "cutoff-answer", style: { gap: "8px" } },
            h("div", { class: "caption", style: { color: "var(--accent)", fontWeight: "700" }, text: "VALOARE / CRITERIU OFICIAL" }),
            h("div", { class: "headline", text: cur.answer }))
        : h("button", { type: "button", class: "btn primary", "data-testid": "cutoff-reveal", text: "Arată răspunsul", on: { click: () => { revealed = true; haptic(); draw(); } } }),
      revealed ? h("div", { class: "row", style: { gap: "8px", flexWrap: "wrap" } },
        h("button", { type: "button", class: "btn secondary", "data-testid": "cutoff-missed", text: "Nu am știut", on: { click: () => { missed++; idx++; revealed = false; haptic("error"); draw(); } } }),
        h("button", { type: "button", class: "btn primary", "data-testid": "cutoff-known", text: "Știam exact ✓", on: { click: () => { known++; idx++; revealed = false; haptic("success"); draw(); } } }),
        button("Salvează flashcard", () => openCardEditor(ctx, null, {
          front: cur.prompt, back: `${cur.answer}\n(${cur.source})`, chapterID: cur.chapter, page: cur.printedPage,
        }), { kind: "secondary", small: true })) : null));
  }

  draw();
  return { title: "Cifre, Doze & Tabele", large: true, tab: "studiu", reading: true, el: body };
}
