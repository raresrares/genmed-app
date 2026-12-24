// Small DOM toolkit for genMed web. Everything is built with createElement/textContent: no innerHTML, so text from
// the manual, the server or the student can never inject markup.
import { icon } from "./icons.js";
import { pickTip, categoryMeta, TIP_CATEGORIES } from "./tips.js";

export function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  let value;
  for (const [k, v] of Object.entries(props ?? {})) {
    if (v === null || v === undefined || v === false) continue;
    if (k === "value") value = v; // set as a property after children exist (textarea, select)
    else if (k === "class") el.className = v;
    else if (k === "text") el.textContent = v;
    else if (k === "style") Object.assign(el.style, v);
    else if (k === "vars") for (const [n, val] of Object.entries(v)) el.style.setProperty(n, val);
    else if (k === "on") for (const [ev, fn] of Object.entries(v)) el.addEventListener(ev, fn);
    else if (k === "dataset") Object.assign(el.dataset, v);
    else if (k in el && typeof v !== "string") el[k] = v;
    else el.setAttribute(k, v === true ? "" : v);
  }
  append(el, children);
  if (value !== undefined) el.value = value;
  return el;
}

export function append(el, children) {
  for (const c of children.flat(Infinity)) {
    if (c === null || c === undefined || c === false) continue;
    el.appendChild(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return el;
}

export const clear = (el) => { while (el.firstChild) el.removeChild(el.firstChild); return el; };

const FOCUSABLE = "button, a[href], input, select, textarea, summary";

/** Position of the focused control inside el (-1 if none), so a redraw can put keyboard focus back. */
export const focusIndex = (el) => (el.contains(document.activeElement) ? [...el.querySelectorAll(FOCUSABLE)].indexOf(document.activeElement) : -1);
export const focusAt = (el, i) => {
  const t = i >= 0 ? el.querySelectorAll(FOCUSABLE)[i] : null;
  // A stepper that reached its limit is disabled: keep focus on the other half.
  (t?.disabled ? [...t.parentElement.children].find((x) => !x.disabled && x.matches(FOCUSABLE)) : t)?.focus({ preventScroll: true });
};

/** Replaces el's children without losing keyboard focus (a stepper can be pressed repeatedly). */
export function redraw(el, ...children) {
  const at = focusIndex(el);
  append(clear(el), children);
  focusAt(el, at);
}

export const haptic = (kind = "tap") => {
  if (!navigator.vibrate) return;
  navigator.vibrate(kind === "error" ? [20, 40, 20] : kind === "success" ? [12, 30, 12] : 8);
};

// ---------------------------------------------------------------- building blocks

export const surface = (props = {}, ...children) => h("div", { ...props, class: `surface ${props.class ?? ""}` }, ...children);

export function pill(text, { iconName = null, tint = "var(--accent)", label = null } = {}) {
  return h("span", { class: "pill", vars: { "--pill": tint }, "aria-label": label }, iconName ? icon(iconName, 12) : null, text);
}

export const aiBadge = (model) =>
  pill(model ? `Generat de AI · ${model}` : "Generat de AI", { iconName: "sparkles", tint: "var(--text-2)",
    label: "Conținut generat de inteligență artificială; verifică în manual" });

export function sectionTitle(text, trailing = null) {
  return h("div", { class: "section-title" }, h("h2", { text }), trailing ? h("span", { text: trailing }) : null);
}

export function meter(fraction, tint = null) {
  const pct = Math.max(fraction > 0 ? 1.5 : 0, Math.min(100, fraction * 100));
  return h("div", { class: "meter", "aria-hidden": "true", vars: tint ? { "--meter": tint } : {} }, h("i", { style: { width: `${pct}%` } }));
}

export function statTile(value, label, iconName, tint = "var(--accent)") {
  return surface({ class: "tight stat", role: "group" },
    h("span", { style: { color: tint } }, icon(iconName, 20)), h("div", { class: "value", text: value }), h("div", { class: "label", text: label }));
}

export function featureTile(href, title, subtitle, iconName, badge = null) {
  return h("a", { href, class: "surface tight tile" },
    h("span", { class: "badge-ic" }, icon(iconName, 20)),
    h("div", { style: { flex: "1" } }, h("h3", {}, title, badge ? " " : null, badge ? pill(badge, { tint: "var(--terracotta)" }) : null), h("p", { text: subtitle })),
    h("span", { class: "secondary" }, icon("chevronRight", 16)));
}

export function cell({ href = null, onClick = null, iconName = null, title, subtitle = null, detail = null, chevron = !!href,
                       role = null, children = [] } = {}) {
  const tag = href ? "a" : onClick ? "button" : "div";
  const el = h(tag, { class: `cell ${role ?? ""}`, href, type: tag === "button" ? "button" : null, on: onClick ? { click: onClick } : {} },
    iconName ? h("span", { class: "ic" }, icon(iconName, 22)) : null,
    h("div", { class: "grow" }, h("div", {}, title), subtitle ? h("div", { class: "footnote" }, subtitle) : null),
    children,
    detail !== null ? h("span", { class: "detail" }, detail) : null,
    chevron ? h("span", { class: "chev" }, icon("chevronRight", 16)) : null);
  return el;
}

export function group(label, cells, footer = null) {
  return h("section", {}, label ? h("div", { class: "group-label", text: label }) : null,
    h("div", { class: "group" }, cells), footer ? h("div", { class: "group-foot" }, footer) : null);
}

export function toggleCell(label, checked, onChange) {
  const input = h("input", { type: "checkbox", role: "switch", checked, on: { change: (e) => { haptic(); onChange(e.target.checked); } } });
  return h("label", { class: "cell", style: { cursor: "pointer" } },
    h("div", { class: "grow", text: label }), h("span", { class: "switch" }, input, h("span")));
}

export function stepperCell(label, value, min, max, step, onChange) {
  const dec = h("button", { type: "button", text: "−", "aria-label": `Scade ${label}`, disabled: value - step < min,
    on: { click: () => onChange(Math.max(min, value - step)) } });
  const inc = h("button", { type: "button", text: "+", "aria-label": `Crește ${label}`, disabled: value + step > max,
    on: { click: () => onChange(Math.min(max, value + step)) } });
  return h("div", { class: "cell" }, h("div", { class: "grow", text: label }), h("span", { class: "stepper" }, dec, inc));
}

/** Editable numeric row with direct typing, optional quick presets, and -/+ buttons. */
export function numberCell(label, value, min, max, step, onChange, { presets = [], testid = null } = {}) {
  const clamp = (raw) => {
    const n = parseInt(String(raw), 10);
    if (!Number.isFinite(n)) return value;
    return Math.max(min, Math.min(max, n));
  };
  const input = h("input", {
    type: "number",
    inputmode: "numeric",
    class: "num-input",
    min: String(min),
    max: String(max),
    value: String(value),
    "aria-label": label,
    "data-testid": testid,
    on: {
      change: (e) => { const v = clamp(e.target.value); e.target.value = String(v); if (v !== value) onChange(v); },
      keydown: (e) => { if (e.key === "Enter") { e.preventDefault(); const v = clamp(e.target.value); if (v !== value) onChange(v); } },
    },
  });
  const dec = h("button", { type: "button", text: "−", "aria-label": `Scade ${label}`, disabled: value <= min,
    on: { click: () => onChange(Math.max(min, value - step)) } });
  const inc = h("button", { type: "button", text: "+", "aria-label": `Crește ${label}`, disabled: value >= max,
    on: { click: () => onChange(Math.min(max, value + step)) } });
  const validPresets = presets.filter((p) => p >= min && p <= max);
  return h("div", { class: "cell", style: { flexDirection: "column", alignItems: "stretch", gap: "10px" } },
    h("div", { class: "row", style: { gap: "10px" } },
      h("div", { class: "grow", style: { fontWeight: "500" }, text: label }),
      h("span", { class: "stepper num-stepper" }, dec, input, inc)),
    validPresets.length ? h("div", { class: "preset-row" }, validPresets.map((p) =>
      h("button", {
        type: "button",
        class: `chip-btn${p === value ? " active" : ""}`,
        "aria-pressed": String(p === value),
        text: String(p),
        on: { click: () => onChange(p) },
      }))) : null);
}

export function select(value, options, onChange, label) {
  const el = h("select", { "aria-label": label, on: { change: (e) => onChange(e.target.value) } });
  for (const o of options) {
    if (o.group) {
      const g = h("optgroup", { label: o.group });
      for (const x of o.options) g.appendChild(h("option", { value: x.value, text: x.label, selected: x.value === value }));
      el.appendChild(g);
    } else el.appendChild(h("option", { value: o.value, text: o.label, selected: o.value === value }));
  }
  return el;
}

export const selectCell = (label, value, options, onChange) =>
  h("label", { class: "cell" }, h("div", { class: "grow", text: label }), select(value, options, onChange, label));

export function segmented(options, value, onChange, label) {
  return h("div", { class: "segmented", role: "radiogroup", "aria-label": label },
    options.map((o) => h("button", { type: "button", role: "radio", "aria-checked": String(o.value === value), class: o.value === value ? "on" : "",
      on: { click: () => onChange(o.value) } }, o.icon ? icon(o.icon, 16, o.label) : o.label)));
}

export function emptyState(iconName, title, desc = null, action = null) {
  return h("div", { class: "empty" }, icon(iconName, 48), h("h3", { text: title }), desc ? h("p", { text: desc }) : null, action);
}

export const spinner = () => h("div", { class: "spinner", role: "progressbar", "aria-label": "Se încarcă" });

/** Video-game style loading card displaying a curated Rezidențiat tip across 3 categories. */
export function loadingTip(message = "Se încarcă…") {
  let tip = pickTip();
  const box = h("div", { class: "loading-tip", "data-testid": "loading-tip" });
  function draw() {
    const meta = categoryMeta(tip.category);
    clear(box);
    box.append(
      spinner(),
      h("p", { class: "footnote", style: { margin: "0 0 14px", textAlign: "center" }, text: message }),
      surface({ class: "stack tip-card", style: { gap: "10px" } },
        h("div", { class: "row", style: { alignItems: "center" } },
          pill(meta.label, { tint: meta.tint }),
          h("span", { class: "spacer" }),
          h("button", { type: "button", class: "linkbtn", style: { fontSize: "13px", fontWeight: "600" }, text: "Alt sfat",
            on: { click: () => { tip = pickTip(); draw(); } } })),
        h("p", { style: { margin: 0, fontSize: "15px", lineHeight: "1.45" }, text: tip.text })),
    );
  }
  draw();
  return box;
}

/** Interactive Rezidențiat tip card with category filters (Medicină · Învățare · Strategie examen). */
export function tipCard() {
  let filter = null;
  let tip = pickTip();
  const wrap = surface({ class: "stack tip-card", style: { gap: "10px" }, "data-testid": "study-tip-card" });
  const cats = [null, ...Object.keys(TIP_CATEGORIES)];

  function draw() {
    const meta = categoryMeta(tip.category);
    clear(wrap);
    wrap.append(
      h("div", { class: "row", style: { alignItems: "center" } },
        pill(meta.label, { tint: meta.tint }),
        h("span", { class: "spacer" }),
        h("button", { type: "button", class: "linkbtn", style: { fontSize: "13px", fontWeight: "600" }, text: "Alt sfat",
          on: { click: () => { tip = pickTip(filter); draw(); } } })),
      h("p", { style: { margin: 0, fontSize: "15px", lineHeight: "1.45" }, text: tip.text }),
      h("div", { class: "preset-row" }, cats.map((cid) =>
        h("button", {
          type: "button",
          class: `chip-btn${filter === cid ? " active" : ""}`,
          text: cid ? TIP_CATEGORIES[cid].label : "Toate",
          on: { click: () => { filter = cid; tip = pickTip(filter); draw(); } },
        }))),
    );
  }
  draw();
  return wrap;
}

export function logo(size = 64) {
  return h("span", { class: "logo", vars: { "--s": `${size}px` }, style: { width: `${size}px`, height: `${size}px` }, role: "img", "aria-label": "genMed" },
    h("span", {}, h("b", { text: "GM" }), h("i")));
}

export function button(label, onClick, { kind = "primary", disabled = false, iconName = null, small = false, testid = null } = {}) {
  return h("button", { type: "button", class: `btn ${kind}${small ? " small" : ""}`, disabled, "data-testid": testid, on: { click: onClick } }, iconName ? icon(iconName, 18) : null, label);
}

// ---------------------------------------------------------------- overlays

let toastTimer = null;
export function toast(message) {
  document.querySelector(".toast")?.remove();
  const el = h("div", { class: "toast", role: "status", text: message });
  document.body.appendChild(el);
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.remove(), 3200);
}

const overlayStack = [];

function trapFocus(container, e) {
  if (e.key !== "Tab") return;
  const f = [...container.querySelectorAll("button, a[href], input, select, textarea, [tabindex]:not([tabindex='-1'])")].filter((x) => !x.disabled);
  if (!f.length) return;
  if (e.shiftKey && document.activeElement === f[0]) { e.preventDefault(); f[f.length - 1].focus(); }
  else if (!e.shiftKey && document.activeElement === f[f.length - 1]) { e.preventDefault(); f[0].focus(); }
}

/** iOS-style sheet. confirm: {label, onClick(close), disabled}. Returns {close, body, setConfirm}. */
export function sheet({ title, cancelLabel = "Anulează", confirm = null, body, onClose = null, dismissible = true }) {
  const previous = document.activeElement;
  const confirmBtn = confirm ? h("button", { type: "button", class: "strong", text: confirm.label, disabled: !!confirm.disabled,
    on: { click: () => confirm.onClick(close) } }) : null;
  const panel = h("div", { class: "sheet", role: "dialog", "aria-modal": "true", "aria-label": title },
    h("header", {},
      h("div", {}, h("button", { type: "button", text: confirm ? cancelLabel : "Gata", on: { click: () => close() } })),
      h("div", { class: "title", text: title }),
      h("div", { class: "trail" }, confirmBtn)),
    h("div", { class: "body" }, body));
  const scrim = h("div", { class: "scrim", on: { mousedown: (e) => { if (e.target === scrim && dismissible) close(); } } }, panel);
  const onKey = (e) => {
    if (overlayStack[overlayStack.length - 1] !== scrim) return;
    if (e.key === "Escape" && dismissible) close();
    trapFocus(panel, e);
  };
  function close() {
    if (!scrim.isConnected) return;
    scrim.remove();
    overlayStack.splice(overlayStack.indexOf(scrim), 1);
    document.removeEventListener("keydown", onKey);
    onClose?.();
    previous?.focus?.();
  }
  if (dismissible) scrim.dismiss = close;
  document.addEventListener("keydown", onKey);
  overlayStack.push(scrim);
  document.body.appendChild(scrim);
  (panel.querySelector(".body input, .body textarea, .body select") ?? panel.querySelector("header button"))?.focus();
  return { close, panel, setConfirm: (disabled) => { if (confirmBtn) confirmBtn.disabled = disabled; } };
}

/** Confirmation dialog. actions: [{label, role: "destructive"|"cancel"|"default", onClick}] */
export function dialog({ title, message = null, actions }) {
  const previous = document.activeElement;
  const box = h("div", { class: "dialog", role: "alertdialog", "aria-modal": "true", "aria-label": title },
    h("h3", { text: title }), message ? h("p", { text: message }) : null,
    h("div", { class: "actions" }, actions.map((a) => h("button", { type: "button",
      class: `btn ${a.role === "destructive" ? "secondary" : a.role === "cancel" ? "secondary" : "primary"}`,
      style: a.role === "destructive" ? { color: "var(--danger)" } : {}, text: a.label,
      on: { click: () => { close(); a.onClick?.(); } } }))));
  const scrim = h("div", { class: "scrim", style: { alignItems: "center" } }, box);
  const onKey = (e) => {
    if (overlayStack[overlayStack.length - 1] !== scrim) return;
    if (e.key === "Escape") { close(); actions.find((a) => a.role === "cancel")?.onClick?.(); }
    trapFocus(box, e);
  };
  function close() {
    scrim.remove();
    overlayStack.splice(overlayStack.indexOf(scrim), 1);
    document.removeEventListener("keydown", onKey);
    previous?.focus?.();
  }
  scrim.dismiss = close;
  document.addEventListener("keydown", onKey);
  overlayStack.push(scrim);
  document.body.appendChild(scrim);
  box.querySelector("button")?.focus();
}

/** Asks before deleting; every list with a trash button uses it. */
export const confirmDelete = (title, message, onConfirm) => dialog({ title, message,
  actions: [{ label: "Șterge", role: "destructive", onClick: onConfirm }, { label: "Anulează", role: "cancel" }] });

export const searchField = (value, label, onInput) =>
  h("input", { type: "search", value, placeholder: label, "aria-label": label, autocomplete: "off", spellcheck: "false", on: { input: (e) => onInput(e.target.value) } });

export const overlayOpen = () => overlayStack.length > 0;

/** Called when the address changes (Back button). Editors stay open, so typed text is never lost by navigating. */
export const closeOverlays = () => { for (const scrim of [...overlayStack].reverse()) scrim.dismiss?.(); };

/** Saves text as a file the student chooses where to keep (backups, logs, mindmap images). */
export function download(filename, text, type = "application/json") {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = h("a", { href: url, download: filename });
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
