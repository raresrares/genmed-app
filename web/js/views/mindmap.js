// Chapter mindmap: centre -> branches -> nodes (with details), laid out left to right like the iOS MindmapTree.
// Drawn as SVG so it can be zoomed and downloaded. Tap a branch to fold it; outline view for screen readers.
import { h, segmented, aiBadge, pill, download, emptyState } from "../ui.js";
import { icon } from "../icons.js";

const NS = "http://www.w3.org/2000/svg";
const s = (tag, attrs = {}, ...children) => {
  const el = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) if (v !== null && v !== undefined) el.setAttribute(k, v);
  for (const c of children) if (c) el.appendChild(c);
  return el;
};

const FONT = 'ui-rounded, "SF Pro Rounded", -apple-system, system-ui, sans-serif';
const STYLES = {
  center: { font: `700 17px ${FONT}`, size: 17, max: 180, padX: 12, padY: 10, line: 21 },
  branch: { font: `600 15px ${FONT}`, size: 15, max: 200, padX: 12, padY: 10, line: 19 },
  nodeTitle: { font: `600 13px ${FONT}`, size: 13, line: 17 },
  detail: { font: `400 12px ${FONT}`, size: 12, line: 15 },
};
const NODE_MAX = 240, NODE_PAD = 10;

let measureCtx = null;
function measure(text, font) {
  measureCtx ??= document.createElement("canvas").getContext("2d");
  measureCtx.font = font;
  return measureCtx.measureText(text).width;
}

function wrap(text, font, max, maxLines = 4) {
  const words = String(text).split(/\s+/).filter(Boolean);
  const lines = [];
  let line = "";
  for (const w of words) {
    const next = line ? `${line} ${w}` : w;
    if (line && measure(next, font) > max) { lines.push(line); line = w; } else line = next;
  }
  if (line) lines.push(line);
  return lines.slice(0, maxLines);
}

/** Computes positions of every box; pure geometry given the map and the folded branches. */
export function layoutMindmap(map, collapsed) {
  const box = (text, st) => {
    const lines = wrap(text, st.font, st.max);
    const w = Math.max(...lines.map((l) => measure(l, st.font)), 20) + st.padX * 2;
    return { lines, w, h: lines.length * st.line + st.padY * 2 };
  };
  const center = box(map.center, STYLES.center);
  const branches = map.branches.map((b, bi) => {
    const label = collapsed.has(bi) ? `${b.title}  (+${b.nodes.length})` : b.title;
    const bb = box(label, STYLES.branch);
    const nodes = collapsed.has(bi) ? [] : b.nodes.map((n) => {
      const title = wrap(n.title, STYLES.nodeTitle.font, NODE_MAX - NODE_PAD * 2, 3);
      const details = n.details.flatMap((d) => wrap(`• ${d}`, STYLES.detail.font, NODE_MAX - NODE_PAD * 2, 3));
      const w = Math.max(...title.map((l) => measure(l, STYLES.nodeTitle.font)), ...details.map((l) => measure(l, STYLES.detail.font)), 40) + NODE_PAD * 2;
      return { title, details, w: Math.min(NODE_MAX, w), h: title.length * STYLES.nodeTitle.line + details.length * STYLES.detail.line + NODE_PAD * 2 + (details.length ? 3 : 0) };
    });
    const nodesH = nodes.reduce((t, n) => t + n.h, 0) + Math.max(0, nodes.length - 1) * 8;
    return { ...bb, nodes, blockH: Math.max(bb.h, nodesH), nodesH };
  });
  const M = 24;
  const bx = M + center.w + 56;
  const bw = Math.max(0, ...branches.map((b) => b.w));
  const nx = bx + bw + 44;
  let y = M;
  for (const b of branches) {
    b.x = bx; b.y = y + (b.blockH - b.h) / 2;
    let ny = y + (b.blockH - b.nodesH) / 2;
    for (const n of b.nodes) { n.x = nx; n.y = ny; ny += n.h + 8; }
    y += b.blockH + 18;
  }
  center.x = M; center.y = M;
  const width = Math.max(nx + Math.max(0, ...branches.flatMap((b) => b.nodes.map((n) => n.w))), bx + bw) + M;
  const height = Math.max(y - 18 + M, center.y + center.h + M);
  return { center, branches, width, height };
}

const curve = (x1, y1, x2, y2) => {
  const dx = (x2 - x1) / 2;
  return `M${x1},${y1} C${x1 + dx},${y1} ${x2 - dx},${y2} ${x2},${y2}`;
};

function drawSVG(map, collapsed, onToggle) {
  const L = layoutMindmap(map, collapsed);
  const svg = s("svg", { viewBox: `0 0 ${L.width} ${L.height}`, role: "img", "aria-label": `Mindmap: ${map.center}`, class: "mindmap" });
  const paths = s("g", { class: "mm-lines", fill: "none" });
  svg.appendChild(paths);
  const text = (lines, x, y, st, cls) => {
    const t = s("text", { class: cls, x, y, "font-size": st.size });
    lines.forEach((l, i) => { const ts = s("tspan", { x, dy: i === 0 ? 0 : st.line }); ts.textContent = l; t.appendChild(ts); });
    return t;
  };
  const c = L.center;
  svg.appendChild(s("rect", { class: "mm-center", x: c.x, y: c.y, width: c.w, height: c.h, rx: 12 }));
  svg.appendChild(text(c.lines, c.x + STYLES.center.padX, c.y + STYLES.center.padY + STYLES.center.size - 3, STYLES.center, "mm-center-text"));
  L.branches.forEach((b, bi) => {
    paths.appendChild(s("path", { d: curve(c.x + c.w, c.y + c.h / 2, b.x, b.y + b.h / 2) }));
    const g = s("g", { class: "mm-branch", tabindex: "0", role: "button", "aria-expanded": String(!collapsed.has(bi)), "aria-label": `${map.branches[bi].title}: ${collapsed.has(bi) ? "desfășoară" : "restrânge"}` });
    g.appendChild(s("rect", { x: b.x, y: b.y, width: b.w, height: b.h, rx: 12 }));
    g.appendChild(text(b.lines, b.x + STYLES.branch.padX, b.y + STYLES.branch.padY + STYLES.branch.size - 3, STYLES.branch, "mm-branch-text"));
    g.addEventListener("click", () => onToggle(bi));
    g.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onToggle(bi); } });
    svg.appendChild(g);
    for (const n of b.nodes) {
      paths.appendChild(s("path", { d: curve(b.x + b.w, b.y + b.h / 2, n.x, n.y + n.h / 2) }));
      svg.appendChild(s("rect", { class: "mm-node", x: n.x, y: n.y, width: n.w, height: n.h, rx: 10 }));
      svg.appendChild(text(n.title, n.x + NODE_PAD, n.y + NODE_PAD + STYLES.nodeTitle.size - 2, STYLES.nodeTitle, "mm-node-title"));
      if (n.details.length) {
        svg.appendChild(text(n.details, n.x + NODE_PAD, n.y + NODE_PAD + n.title.length * STYLES.nodeTitle.line + 3 + STYLES.detail.size - 1, STYLES.detail, "mm-detail"));
      }
    }
  });
  return { svg, width: L.width, height: L.height };
}

const viewState = new Map(); // chapter -> {collapsed, scale, outline}

export async function mindmapView(ctx, id) {
  const { content } = ctx;
  const info = content.chapterInfo(id);
  if (!info) return { title: "Mindmap", tab: "studiu", el: emptyState("warning", "Capitol necunoscut") };
  const map = (await content.chapter(id)).mindmap;
  if (!viewState.has(id)) viewState.set(id, { collapsed: new Set(), scale: null, outline: false });
  const st = viewState.get(id);

  const wrapEl = h("div", { class: "mindmap-wrap" });
  let current = null;
  const apply = () => {
    if (!current) return;
    current.svg.setAttribute("width", Math.round(current.width * st.scale));
    current.svg.setAttribute("height", Math.round(current.height * st.scale));
  };
  const draw = () => {
    current = drawSVG(map, st.collapsed, (bi) => { st.collapsed.has(bi) ? st.collapsed.delete(bi) : st.collapsed.add(bi); draw(); });
    wrapEl.replaceChildren(current.svg);
    if (st.scale === null) st.scale = Math.min(1, Math.max(0.45, (Math.min(window.innerWidth, 1400) - 8) / current.width));
    apply();
  };
  const zoom = (f) => { st.scale = Math.min(2.5, Math.max(0.3, st.scale * f)); apply(); };
  wrapEl.addEventListener("wheel", (e) => { if (e.ctrlKey) { e.preventDefault(); zoom(e.deltaY < 0 ? 1.08 : 1 / 1.08); } }, { passive: false });

  const exportSVG = () => {
    const clone = current.svg.cloneNode(true);
    const css = getComputedStyle(document.documentElement);
    const v = (n) => css.getPropertyValue(n).trim();
    clone.setAttribute("xmlns", NS);
    clone.setAttribute("width", current.width);
    clone.setAttribute("height", current.height);
    const style = s("style");
    style.textContent = `text{font-family:${FONT}} .mm-lines path{stroke:${v("--accent")};stroke-opacity:.55;stroke-width:2}
      .mm-center{fill:${v("--accent")}} .mm-center-text{fill:${v("--on-accent")};font-weight:700}
      .mm-branch rect{fill:${v("--accent")};fill-opacity:.14} .mm-branch-text{fill:${v("--text")};font-weight:600}
      .mm-node{fill:${v("--surface")};stroke:${v("--border")}} .mm-node-title{fill:${v("--text")};font-weight:600} .mm-detail{fill:${v("--text-2")}}`;
    clone.insertBefore(s("rect", { width: "100%", height: "100%", fill: v("--bg") }), clone.firstChild);
    clone.insertBefore(style, clone.firstChild);
    download(`mindmap-${info.title.replace(/[^\p{L}\p{N}]+/gu, "-")}.svg`, new XMLSerializer().serializeToString(clone), "image/svg+xml");
  };

  const outline = h("div", { class: "column" }, h("div", { class: "group-label", text: map.center }),
    h("div", { class: "group" }, map.branches.map((b) => h("details", { class: "cell", style: { display: "block" } },
      h("summary", { class: "headline", style: { cursor: "pointer" }, text: b.title }),
      b.nodes.map((n) => h("div", { style: { margin: "8px 0 0 12px" } }, h("div", { style: { fontWeight: "600" }, text: n.title }),
        n.details.map((d) => h("div", { class: "footnote", text: `• ${d}` }))))))));

  const header = h("div", { class: "column row", style: { paddingBottom: "8px", paddingTop: "4px" } },
    map.generated ? aiBadge(content.index.studyModel) : pill("Provizorie: din titlurile secțiunilor", { iconName: "list", tint: "var(--text-2)" }),
    h("span", { class: "spacer" }),
    segmented([{ value: false, label: "Hartă", icon: "mindmap" }, { value: true, label: "Listă", icon: "list" }], st.outline,
      (v) => { st.outline = v; ctx.refresh(); }, "Vizualizare"));

  if (!st.outline) draw();
  return {
    title: info.title, tab: "studiu", wide: true,
    actions: st.outline ? [] : [
      h("button", { type: "button", class: "iconbtn", "aria-label": "Micșorează", on: { click: () => zoom(1 / 1.25) } }, icon("zoomOut", 22)),
      h("button", { type: "button", class: "iconbtn", "aria-label": "Mărește", on: { click: () => zoom(1.25) } }, icon("zoomIn", 22)),
      h("button", { type: "button", class: "iconbtn", "aria-label": "Descarcă imaginea", on: { click: exportSVG } }, icon("download", 22)),
    ],
    el: h("div", {}, header, st.outline ? outline : wrapEl),
  };
}
