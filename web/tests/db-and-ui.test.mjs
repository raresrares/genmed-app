// Tests for Data helpers (answerHistory draft filtering, defaultDeck, listeners, uuid) and ui.js primitives.
import test from "node:test";
import assert from "node:assert/strict";
import { installDOM, InMemoryData } from "./dom-harness.mjs";

installDOM();
const { uuid } = await import("../js/db.js");
const { h, clear, pill, meter, surface, emptyState, segmented, toggleCell, stepperCell, select } = await import("../js/ui.js");

test("uuid produces uppercase UUIDs matching iOS backup format, including HTTP fallback without randomUUID", () => {
  const re = /^[0-9A-F]{8}-[0-9A-F]{4}-4[0-9A-F]{3}-[89AB][0-9A-F]{3}-[0-9A-F]{12}$/;
  assert.match(uuid(), re);
  const realCrypto = globalThis.crypto;
  const origDesc = Object.getOwnPropertyDescriptor(globalThis, "crypto");
  Object.defineProperty(globalThis, "crypto", {
    configurable: true,
    value: { getRandomValues: (arr) => realCrypto.getRandomValues(arr) },
  });
  try {
    const id = uuid();
    assert.match(id, re);
    assert.notEqual(id, uuid());
  } finally {
    Object.defineProperty(globalThis, "crypto", origDesc);
  }
});

test("InMemoryData answerHistory excludes unfinished exam drafts and sorts chronologically", async () => {
  const data = new InMemoryData();
  await data.put("tests", { id: "T_LIVE", live: true, finishedAt: null });
  await data.put("tests", { id: "T_DRAFT", live: false, finishedAt: null });
  await data.put("tests", { id: "T_DONE", live: false, finishedAt: 5000 });
  await data.write([
    { store: "answers", value: { id: "T_DONE|q2", testId: "T_DONE", qid: "q2", exact: true, answeredAt: 3000 } },
    { store: "answers", value: { id: "T_LIVE|q1", testId: "T_LIVE", qid: "q1", exact: false, answeredAt: 1000 } },
    { store: "answers", value: { id: "T_DRAFT|q3", testId: "T_DRAFT", qid: "q3", exact: true, answeredAt: 2000 } },
  ]);

  const hist = data.answerHistory();
  assert.deepEqual(hist.map((a) => a.qid), ["q1", "q2"]);
  assert.equal(data.answersOf("T_DRAFT").length, 1);
  assert.equal(data.answerOf("T_LIVE", "q1").exact, false);
});

test("defaultDeck creates one deck and reuses it on subsequent calls; onChange unsubscribes cleanly", async () => {
  const data = new InMemoryData();
  let calls = 0;
  const off = data.onChange(() => { calls++; });
  const d1 = await data.defaultDeck();
  const d2 = await data.defaultDeck();
  assert.equal(d1.id, d2.id);
  assert.equal(calls, 1);
  off();
  await data.setKV("k", 1);
  assert.equal(calls, 1);
});

test("ui.js builds safe textContent DOM trees without innerHTML injection", () => {
  const xss = '<img src=x onerror="alert(1)">';
  const el = surface({ "data-testid": "card" }, pill(xss), meter(0.5), emptyState("bolt", xss, "Desc"));
  assert.equal(el.getAttribute("data-testid"), "card");
  // No img element created: text is strictly escaped as text nodes
  assert.equal(el.querySelectorAll("img").length, 0);
  assert.ok(el.textContent.includes(xss));
  clear(el);
  assert.equal(el.childNodes.length, 0);
});

test("ui.js interactive controls (segmented, stepper, toggle, select) dispatch callbacks", () => {
  let picked = null;
  const seg = segmented([{ value: "a", label: "A" }, { value: "b", label: "B" }], "a", (v) => { picked = v; }, "Mode");
  seg.querySelectorAll("button")[1].click();
  assert.equal(picked, "b");

  let stepped = 10;
  const step = stepperCell("Grile", 10, 5, 20, 5, (v) => { stepped = v; });
  const [dec, inc] = step.querySelectorAll("button");
  inc.click();
  assert.equal(stepped, 15);
  dec.click();
  assert.equal(stepped, 5);

  let toggled = false;
  const tog = toggleCell("Live", false, (v) => { toggled = v; });
  const chk = tog.querySelector("input");
  chk.checked = true;
  chk.dispatchEvent({ type: "change" });
  assert.equal(toggled, true);

  let selVal = "c1";
  const sel = select("c1", [{ value: "c1", label: "Cap 1" }, { value: "c2", label: "Cap 2" }], (v) => { selVal = v; }, "Cap");
  sel.value = "c2";
  sel.dispatchEvent({ type: "change" });
  assert.equal(selVal, "c2");
});
