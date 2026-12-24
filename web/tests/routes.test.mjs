// Route table completeness, parameter decoding, query parsing, and legal-scrub check (no /reader route).
import test from "node:test";
import assert from "node:assert/strict";
import { installDOM } from "./dom-harness.mjs";

installDOM();
const { routes, matchRoute } = await import("../js/views/routes.js");

test("every route in the table has a valid tab, pattern, and view function", () => {
  const validTabs = new Set(["acasa", "grile", "studiu", "flashcarduri", "setari"]);
  assert.ok(routes.length >= 25);
  for (const r of routes) {
    assert.ok(r.pattern instanceof RegExp);
    assert.ok(validTabs.has(r.tab), `unexpected tab ${r.tab}`);
    assert.equal(typeof r.view, "function");
  }
});

test("matchRoute resolves root, parameterized, encoded, and query-string URLs", () => {
  const home = matchRoute("/");
  assert.equal(home.route.tab, "acasa");
  assert.deepEqual(home.params, []);

  const comp = matchRoute("/companion/c7?from=1080&to=1085");
  assert.equal(comp.route.tab, "studiu");
  assert.deepEqual(comp.params, ["c7"]);
  assert.equal(comp.query.get("from"), "1080");
  assert.equal(comp.query.get("to"), "1085");

  const book = matchRoute("/carte/Kumar%20%26%20Clark");
  assert.deepEqual(book.params, ["Kumar & Clark"]);

  const cifre = matchRoute("/cifre?ch=c7");
  assert.equal(cifre.route.tab, "studiu");
  assert.equal(cifre.query.get("ch"), "c7");

  const testRun = matchRoute("/test/ABC-123");
  assert.equal(testRun.route.tab, "grile");
  assert.deepEqual(testRun.params, ["ABC-123"]);

  const upg = matchRoute("/abonament?checkout=success");
  assert.equal(upg.route.tab, "setari");
  assert.equal(upg.query.get("checkout"), "success");

  const prof = matchRoute("/profil");
  assert.equal(prof.route.tab, "setari");
});

test("removed copyright-infringing /reader route does NOT exist", () => {
  assert.equal(matchRoute("/reader/c7"), null);
  assert.equal(matchRoute("/citeste/c7"), null);
  assert.equal(matchRoute("/nonexistent/page"), null);
});
