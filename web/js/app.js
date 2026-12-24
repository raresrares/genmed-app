// genMed web: bootstrap, router and shell. Mirrors App/*.swift (disclaimer gate, five tabs, typed routes).
import { ContentStore, bankRecord, userRecord, communityRecord } from "./content.js";
import { Data } from "./db.js";
import { Community } from "./community.js";
import { startDiagnostics, log } from "./diagnostics.js";
import { h, clear, loadingTip, emptyState, button, overlayOpen, closeOverlays, focusIndex, focusAt } from "./ui.js";
import { icon } from "./icons.js";
import { disclaimerScreen, DISCLAIMER_VERSION } from "./views/legal.js";
import { profileOnboardingScreen } from "./views/profile.js";
import { routes, matchRoute } from "./views/routes.js";
import { openNoteEditor, openCardEditor } from "./views/editors.js";

export const VERSION = "1.0.0";

const TABS = [
  { id: "acasa", label: "Acasă", icon: "house", root: "/" },
  { id: "grile", label: "Grile", icon: "checklist", root: "/grile" },
  { id: "studiu", label: "Studiu", icon: "book", root: "/studiu" },
  { id: "flashcarduri", label: "Flashcarduri", icon: "cards", root: "/flashcarduri" },
  { id: "setari", label: "Setări", icon: "gear", root: "/setari" },
];

const app = document.getElementById("app");
const ctx = { content: new ContentStore("content/"), data: new Data(), community: null };
ctx.community = new Community(ctx.data);
ctx.community.content = ctx.content;

// ---------------------------------------------------------------- question resolution (bank, own, community)

ctx.record = (id) => {
  if (id.startsWith("u-")) { const q = ctx.data.get("questions", id.slice(2)); return q && !q.pendingDeletion ? userRecord(q) : null; }
  if (id.startsWith("c-")) { const q = ctx.data.get("community", parseInt(id.slice(2), 10)); return q ? communityRecord(q) : null; }
  const q = ctx.content.questions.get(id);
  return q ? bankRecord(q) : null;
};
ctx.records = (ids) => new Map(ids.map((id) => [id, ctx.record(id)]).filter(([, r]) => r));

// ---------------------------------------------------------------- navigation

let stack = []; // [{path, title}]
let current = null;

const pathOf = () => decodeURI(location.hash.replace(/^#/, "")) || "/";

ctx.go = (path) => { location.hash = path; };
ctx.replace = (path) => {
  if (stack.length) stack[stack.length - 1].replaced = true;
  location.replace(`#${path}`);
};
ctx.back = () => {
  if (stack.length > 1) history.back();
  else ctx.replace(TABS.find((t) => t.id === current?.tab)?.root ?? "/");
};
ctx.refresh = () => render(true);

const match = (path) => matchRoute(path, routes);

function onHashChange() {
  closeOverlays();
  const path = pathOf();
  const top = stack[stack.length - 1];
  if (top?.replaced) stack[stack.length - 1] = { path, title: "" };
  else if (stack.length > 1 && stack[stack.length - 2].path === path) stack.pop();
  else if (top?.path !== path) {
    const m = match(path);
    const tabRoot = m && TABS.some((t) => t.root === path.split("?")[0]);
    stack = tabRoot ? [{ path, title: "" }] : [...stack, { path, title: "" }];
  }
  render(false);
}

// ---------------------------------------------------------------- rendering

let renderToken = 0;
const navbar = h("header", { class: "navbar" });
const main = h("main", { id: "main", tabindex: "-1" });
const tabbar = h("nav", { class: "tabbar", "aria-label": "Secțiuni" });

async function render(keepScroll) {
  const token = ++renderToken;
  current?.onLeave?.();
  const path = pathOf();
  const m = match(path);
  const scroll = keepScroll ? window.scrollY : 0;
  const focus = keepScroll ? focusIndex(app) : -1;
  if (!m) { ctx.replace("/"); return; }
  clear(main).appendChild(h("div", { class: "column narrow" }, loadingTip("Se încarcă…")));
  let view;
  try {
    view = await m.route.view(ctx, ...m.params, m.query);
  } catch (e) {
    log("app", "error", `View ${path} failed: ${e.message}`);
    if (e?.status === 402 || e?.code === "pro_required") {
      view = {
        title: "genMed Pro",
        el: emptyState(
          "lock",
          "Capitol disponibil în genMed Pro",
          e.message || "Activează genMed Pro pentru acces complet la toate cele 39 de capitole, 12.310+ grile și UAsk AI.",
          h("a", { href: "#/abonament", class: "btn primary", text: "Vezi abonamentele genMed Pro" }),
        ),
      };
    } else {
      view = { title: "Eroare", el: emptyState("warning", "Pagina nu a putut fi încărcată", e.message, button("Reîncearcă", () => render(true), { kind: "secondary" })) };
    }
  }
  if (token !== renderToken) { view.onLeave?.(); return; }
  current = { ...view, tab: view.tab ?? m.route.tab };
  if (stack.length) stack[stack.length - 1].title = view.title;
  document.title = view.title && view.title !== "genMed" ? `${view.title} · genMed` : "genMed";
  drawNavbar(view);
  clear(main);
  const column = view.wide ? view.el : h("div", { class: `column ${view.reading ? "narrow" : ""}` },
    view.large ? h("h1", { class: "largetitle", text: view.title }) : null, view.el);
  main.appendChild(column);
  if (view.bottom) main.appendChild(view.bottom);
  main.classList.toggle("notabs", !!view.hideTabs);
  tabbar.hidden = !!view.hideTabs;
  drawTabs(current.tab);
  window.scrollTo(0, scroll);
  onScroll();
  if (keepScroll) focusAt(app, focus); // same control after a refresh (toggles, steppers)
  else main.focus({ preventScroll: true });
}

function drawNavbar(view) {
  clear(navbar);
  navbar.classList.toggle("inline", !view.large);
  const prev = stack.length > 1 ? stack[stack.length - 2] : null;
  const isRoot = TABS.some((t) => t.root === pathOf().split("?")[0]);
  const lead = h("div", { class: "lead" }, !isRoot ? h("button", { type: "button", class: "back", "aria-label": "Înapoi", on: { click: ctx.back } },
    icon("chevronLeft", 22), h("span", { text: prev?.title || "Înapoi" })) : null);
  navbar.append(lead, h("div", { class: "title", text: view.title ?? "" }), h("div", { class: "trail" }, view.actions ?? []));
}

function drawTabs(active) {
  clear(tabbar);
  for (const t of TABS) {
    tabbar.appendChild(h("a", { href: `#${t.root}`, "data-testid": `tab-${t.id}`, class: t.id === active ? "active" : "", "aria-current": t.id === active ? "page" : null,
      on: { click: (e) => { if (t.id === active && pathOf() !== t.root) { e.preventDefault(); stack = []; ctx.replace(t.root); } } } },
      icon(t.icon, 24), h("span", { text: t.label })));
  }
}

function onScroll() {
  navbar.classList.toggle("scrolled", window.scrollY > 40);
}

// ---------------------------------------------------------------- selection -> note / flashcard

const selpop = h("div", { id: "selpop", hidden: true, role: "toolbar", "aria-label": "Text selectat" },
  h("button", { type: "button", text: "Notiță", on: { mousedown: (e) => e.preventDefault(), click: () => fromSelection("note") } }),
  h("button", { type: "button", text: "Flashcard", on: { mousedown: (e) => e.preventDefault(), click: () => fromSelection("card") } }));
let selection = null;

function onSelection() {
  const sel = window.getSelection();
  const text = sel?.toString().trim();
  const host = sel?.anchorNode && (sel.anchorNode.nodeType === 1 ? sel.anchorNode : sel.anchorNode.parentElement)?.closest("[data-source]");
  if (!text || !host || overlayOpen() && !host.closest(".sheet")) { selpop.hidden = true; selection = null; return; }
  selection = { text, source: JSON.parse(host.dataset.source) };
  const rect = sel.getRangeAt(0).getBoundingClientRect();
  selpop.hidden = false;
  selpop.style.left = `${Math.max(8, Math.min(window.scrollX + rect.left + rect.width / 2 - selpop.offsetWidth / 2, window.scrollX + innerWidth - selpop.offsetWidth - 8))}px`;
  selpop.style.top = `${window.scrollY + rect.top - selpop.offsetHeight - 10}px`;
}

function fromSelection(kind) {
  if (!selection) return;
  const { text, source } = selection;
  selpop.hidden = true;
  window.getSelection()?.removeAllRanges();
  if (kind === "note") openNoteEditor(ctx, null, { title: source.heading ?? "", body: `„${text}”`, chapterID: source.chapterID, pid: source.pid, page: source.page });
  else openCardEditor(ctx, null, { front: "", back: text, chapterID: source.chapterID, pid: source.pid, page: source.page });
}

// ---------------------------------------------------------------- start

async function start() {
  startDiagnostics(VERSION);
  document.body.append(selpop);
  try {
    await ctx.data.open();
  } catch (e) {
    log("data", "fault", `IndexedDB unavailable: ${e.message}`);
    clear(app).appendChild(h("div", { class: "column" }, emptyState("drive", "Datele nu pot fi salvate în acest browser",
      `Browserul nu permite stocarea locală (${e.message}). Ieși din modul privat sau permite stocarea pentru acest site.`)));
    return;
  }
  if ((ctx.data.kv("disclaimer.acceptedVersion", 0)) < DISCLAIMER_VERSION) {
    await new Promise((resolve) => {
      clear(app).appendChild(disclaimerScreen(async () => {
        await ctx.data.write([{ store: "kv", value: { key: "disclaimer.acceptedVersion", value: DISCLAIMER_VERSION } },
                              { store: "kv", value: { key: "disclaimer.acceptedAt", value: Date.now() } }]);
        resolve();
      }));
    });
  }
  clear(app).appendChild(h("div", { class: "column narrow" }, loadingTip("Se încarcă grilele și capitolele…")));
  try {
    await ctx.content.load();
  } catch (e) {
    log("content", "fault", `Content failed to load: ${e.message}`);
    clear(app).appendChild(h("div", { class: "column" }, emptyState("warning", "Conținutul nu a putut fi încărcat", e.message,
      button("Reîncearcă", () => location.reload(), { kind: "secondary" }))));
    return;
  }
  if (!ctx.data.kv("profile.completed", false)) {
    await new Promise((resolve) => {
      clear(app).appendChild(profileOnboardingScreen(ctx, resolve));
    });
  }
  clear(app).append(navbar, main, tabbar);
  window.addEventListener("hashchange", onHashChange);
  window.addEventListener("scroll", onScroll, { passive: true });
  document.addEventListener("selectionchange", () => requestAnimationFrame(onSelection));
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") ctx.community.syncCloudProgress().catch(() => {});
  });
  stack = [{ path: pathOf(), title: "" }];
  render(false);
  if ("serviceWorker" in navigator) navigator.serviceWorker.register("./sw.js").catch(() => {});
  await ctx.community.refresh();
  ctx.community.syncCloudProgress().catch(() => {});
}

export { start };

if (typeof document !== "undefined" && document.getElementById("app")) start();
