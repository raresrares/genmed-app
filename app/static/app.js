"use strict";
// ---------------------------------------------------------------- utilities
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const V = () => $("#view");
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"}[c]));
const L5 = "ABCDE";
const fold = s => String(s || "").toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/ş/g, "s").replace(/ţ/g, "t");
const pct = (a, b) => b ? Math.round(100 * a / b) : 0;
const fmtDate = t => new Date(t * 1000).toLocaleString("ro-RO", {day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit"});
const fmtTime = s => { s = Math.max(0, Math.round(s)); const h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60), x = s % 60; return (h ? h + ":" : "") + String(m).padStart(h ? 2 : 1, "0") + ":" + String(x).padStart(2, "0"); };

async function api(path, opt = {}) {
  const r = await fetch("/api" + path, {method: opt.method || (opt.body ? "POST" : "GET"),
    headers: {"Content-Type": "application/json"}, body: opt.body ? JSON.stringify(opt.body) : undefined});
  const j = await r.json().catch(() => ({}));
  if (r.status === 401) { S.user = null; renderAuth(); throw new Error(j.error || "401"); }
  if (!r.ok) { toast(j.error || "Eroare"); throw new Error(j.error || r.status); }
  return j;
}
const put = (p, b) => api(p, {method: "PUT", body: b});
const del = p => api(p, {method: "DELETE"});

function toast(msg) {
  const t = $("#toast"); t.textContent = msg; t.hidden = false;
  clearTimeout(toast._t); toast._t = setTimeout(() => t.hidden = true, 2600);
}
function modal(html, onMount) {
  $("#mbody").innerHTML = html; $("#modal").hidden = false;
  const f = $("#mbody input, #mbody textarea, #mbody select"); if (f) f.focus();
  onMount && onMount($("#mbody"));
}
function closeModal() { $("#modal").hidden = true; $("#mbody").innerHTML = ""; }
$("#modal").addEventListener("click", e => { if (e.target.id === "modal") closeModal(); });
document.addEventListener("keydown", e => { if (e.key === "Escape" && !$("#modal").hidden) closeModal(); });

// ---------------------------------------------------------------- state
const S = {user: null, llm: null, studyModel: null, catalog: null, timer: null};
async function catalog(force) {
  if (!S.catalog || force) S.catalog = await api("/catalog");
  return S.catalog;
}
const chapById = id => S.catalog?.chapters.find(c => c.id === id);
const BOOKS = {Kumar: "Kumar & Clark — Medicină clinică", Lawrence: "Lawrence — Chirurgie generală", Sinopsis: "Sinopsis de medicină"};
function chapterSelect(name, value, opts = {}) {
  const groups = {};
  for (const c of S.catalog.chapters) (groups[c.book] ||= []).push(c);
  return `<select name="${name}" ${opts.id ? `id="${opts.id}"` : ""}>${opts.empty ? `<option value="">${opts.empty}</option>` : ""}${
    Object.entries(groups).map(([b, cs]) => `<optgroup label="${esc(BOOKS[b] || b)}">${cs.map(c =>
      `<option value="${c.id}" ${c.id === value ? "selected" : ""}>${esc(c.chapter)}${opts.counts ? ` (${c.n_questions})` : ""}</option>`).join("")}</optgroup>`).join("")}</select>`;
}

// ---------------------------------------------------------------- theme, nav, router
const root = document.documentElement;
root.dataset.theme = localStorage.getItem("theme") || "";
$("#theme").onclick = () => {
  const dark = root.dataset.theme === "dark" || (!root.dataset.theme && matchMedia("(prefers-color-scheme: dark)").matches);
  root.dataset.theme = dark ? "light" : "dark"; localStorage.setItem("theme", root.dataset.theme);
};
$("#menu").onclick = () => $("#nav").classList.toggle("open");
$("#logout").onclick = async () => { await api("/logout", {body: {}}); S.user = null; renderAuth(); };

const ROUTES = [];
const R = (rx, fn, nav) => ROUTES.push([rx, fn, nav]);
async function router() {
  clearInterval(S.timer); S.timer = null; hideSel();
  if (!S.user) return renderAuth();
  const h = location.hash.slice(1) || "/";
  for (const [rx, fn, nav] of ROUTES) {
    const m = h.match(rx);
    if (m) {
      $$("#nav a[data-r]").forEach(a => a.classList.toggle("on", a.dataset.r === nav));
      $("#nav").classList.remove("open");
      V().innerHTML = `<p class="muted">Se încarcă…</p>`;
      try { await catalog(); await fn(...m.slice(1)); } catch (e) { console.error(e); if (!V().textContent.trim() || V().textContent === "Se încarcă…") V().innerHTML = `<div class="empty">${esc(e.message)}</div>`; }
      V().focus({preventScroll: true});
      return;
    }
  }
  location.hash = "#/";
}
window.addEventListener("hashchange", () => { window.scrollTo(0, 0); router(); });

// ---------------------------------------------------------------- auth
function renderAuth() {
  $("#nav").style.display = "none"; $("#menu").style.display = "none";
  V().innerHTML = `<div class="auth card">
    <h1>Rezidențiat</h1><p class="lede">Grile, rezumate, flashcarduri și active recall pe capitolele din bibliografie.</p>
    <form id="af" class="grid">
      <label class="f">Nume<input name="name" autocomplete="username" required></label>
      <label class="f">Parolă<input name="password" type="password" autocomplete="current-password" required></label>
      <div class="row"><button class="pri" name="login">Intră</button><button name="register" type="button">Cont nou</button></div>
      <p class="small muted">Contul este local, pe acest server. Grilele tale marcate „publice” sunt vizibile celorlalți utilizatori ai lui.</p>
    </form></div>`;
  const f = $("#af");
  const go = async reg => {
    const body = {name: f.name.value, password: f.password.value};
    try { S.user = await api(reg ? "/register" : "/login", {body}); await start(); } catch (e) {}
  };
  f.onsubmit = e => { e.preventDefault(); go(false); };
  f.register.onclick = () => go(true);
}
async function start() {
  const me = await api("/me");
  S.user = me.user; S.llm = me.llm; S.studyModel = me.study_model;
  if (!S.user) return renderAuth();
  $("#nav").style.display = ""; $("#menu").style.display = "";
  $("#who").textContent = S.user.name;
  router();
}

// ---------------------------------------------------------------- home
R(/^\/$/, async () => {
  const [st, tests, wrong] = await Promise.all([api("/stats"), api("/tests"), api("/wrong")]);
  const open = tests.tests.filter(t => !t.finished);
  const per = Object.entries(st.per_chapter).map(([cid, v]) => ({c: chapById(cid), ...v})).filter(x => x.c)
    .sort((a, b) => b.seen - a.seen).slice(0, 12);
  V().innerHTML = `<h1>Bună, ${esc(S.user.name)}</h1>
  <p class="lede">${st.bank.toLocaleString("ro-RO")} grile din ${S.catalog.chapters.length} capitole (Kumar, Lawrence, Sinopsis), fiecare cu explicație și citat din manual.</p>
  <div class="grid g4">
    <div class="card tile"><b>${st.distinct}</b><span>grile rezolvate (${(100 * st.distinct / st.bank).toFixed(st.distinct * 100 < st.bank * 10 ? 1 : 0)}% din bancă)</span></div>
    <div class="card tile"><b>${st.answers ? pct(st.exact, st.answers) + "%" : "—"}</b><span>răspunsuri complet corecte</span></div>
    <div class="card tile"><b>${wrong.now_wrong}</b><span>grile de reluat</span></div>
    <div class="card tile"><b>${st.due_cards}</b><span>flashcarduri de repetat azi</span></div>
  </div>
  ${open.length ? `<h2>Teste neterminate</h2><div class="list">${open.slice(0, 4).map(t => `<a class="item" href="#/test/${t.id}">
    <span class="t">${esc(t.title)}</span><span class="muted small">${t.answered} / ${t.n} răspunsuri · ${fmtDate(t.created)}</span><span class="sp"></span><span class="pill acc">Continuă</span></a>`).join("")}</div>` : ""}
  <h2>Începe</h2>
  <div class="grid g3">
    <a class="card" href="#/simulare"><h3>Simulare de examen</h3><span class="ink2 small">200 de grile din capitolele parcurse, cu cronometru de 4 ore.</span></a>
    <a class="card" href="#/gresite"><h3>Reia grilele greșite</h3><span class="ink2 small">Doar grilele la care ultimul răspuns a fost greșit.</span></a>
    <a class="card" href="#/pagini"><h3>Test pe interval de pagini</h3><span class="ink2 small">Grile strict din paginile citite azi.</span></a>
    <a class="card" href="#/recall"><h3>Active recall</h3><span class="ink2 small">Scrie din memorie, compară cu manualul.</span></a>
    <a class="card" href="#/completari"><h3>Fill in the blanks</h3><span class="ink2 small">Completează termenii cheie din frazele manualului.</span></a>
    <a class="card" href="#/flashcards"><h3>Flashcarduri</h3><span class="ink2 small">Repetiție spațiată pe seturile tale.</span></a>
  </div>
  ${per.length ? `<h2>Pe capitole</h2><div class="card"><table><tr><th>Capitol</th><th class="num">Rezolvate</th><th class="num">Corecte</th><th style="width:30%"></th></tr>
    ${per.map(x => `<tr><td>${esc(x.c.chapter)} <span class="muted small">${x.c.book}</span></td><td class="num">${x.seen} / ${x.c.n_questions}</td><td class="num">${pct(x.right, x.seen)}%</td>
    <td><div class="bar"><i style="width:${pct(x.right, x.seen)}%"></i></div></td></tr>`).join("")}</table></div>` : ""}
  <h2>Alte activități</h2>
  <p class="ink2">Active recall: ${st.recall_n} încercări${st.recall_n ? `, scor mediu ${Math.round(st.recall_avg)}%` : ""} ·
  Fill in the blanks: ${st.cloze_total ? `${st.cloze_right} / ${st.cloze_total} corecte` : "niciun exercițiu"} ·
  ${st.notes} notițe · ${st.my_questions} grile proprii</p>`;
}, "home");

// ---------------------------------------------------------------- simulation builder
function chapterPicker(counts = "n_questions", extra = {}) {
  const groups = {};
  for (const c of S.catalog.chapters) (groups[c.book] ||= []).push(c);
  return Object.entries(groups).map(([b, cs]) => `<div class="book"><div class="row">
    <label class="chk"><input type="checkbox" data-book="${b}"><b>${esc(BOOKS[b] || b)}</b></label><span class="sp"></span>
    <span class="muted small">${cs.reduce((a, c) => a + (extra[c.id] ?? c[counts]), 0)} grile</span></div>
    <div class="chlist">${cs.map(c => `<label class="chk"><input type="checkbox" name="cid" value="${c.id}" data-b="${b}">
      <span>${esc(c.chapter)}</span><span class="n">${extra[c.id] ?? c[counts]}</span></label>`).join("")}</div></div>`).join("");
}
function wirePicker(el, onChange) {
  $$("input[data-book]", el).forEach(bx => bx.onchange = () => {
    $$(`input[data-b="${bx.dataset.book}"]`, el).forEach(x => x.checked = bx.checked); onChange();
  });
  $$("input[name=cid]", el).forEach(x => x.onchange = () => {
    const all = $$(`input[data-b="${x.dataset.b}"]`, el), b = $(`input[data-book="${x.dataset.b}"]`, el);
    b.checked = all.every(y => y.checked); b.indeterminate = !b.checked && all.some(y => y.checked); onChange();
  });
}
R(/^\/simulare$/, async () => {
  const mine = S.catalog.mine, comm = S.catalog.community;
  const nMine = Object.values(mine).reduce((a, b) => a + b, 0), nComm = Object.values(comm).reduce((a, b) => a + b, 0);
  V().innerHTML = `<h1>Simulare de examen</h1>
  <p class="lede">Alege capitolele parcurse. Testul ia grile la întâmplare doar din ele; la examen sunt 200 de grile în 4 ore.</p>
  <form id="sf" class="grid">
    <div class="card"><div class="row" style="margin-bottom:8px"><h3 style="margin:0">Capitole</h3><span class="sp"></span>
      <button type="button" class="link" id="all">Toate</button><button type="button" class="link" id="none">Niciunul</button></div>
      <div id="picker">${chapterPicker()}</div></div>
    <div class="card grid g2">
      <div class="grid">
        <label class="f">Număr de grile<input type="number" name="n" value="200" min="1" max="3807"></label>
        <label class="f">Mod<select name="mode"><option value="exam">Examen: cronometrat, corectare la final</option>
          <option value="practice">Antrenament: fără cronometru</option></select></label>
        <label class="f" id="tlw">Timp (minute)<input type="number" name="minutes" value="240" min="1"></label>
      </div>
      <div class="grid" style="align-content:start">
        <label class="chk"><input type="checkbox" name="live"> <span>Corectare în timp real<br><span class="small muted">Vezi răspunsul corect și explicația imediat după fiecare grilă.</span></span></label>
        <label class="chk"><input type="checkbox" name="shuffle_q" checked> <span>Amestecă ordinea grilelor<br><span class="small muted">Altfel: întâi complement simplu, apoi multiplu, pe capitole.</span></span></label>
        <label class="chk"><input type="checkbox" name="shuffle_opts" checked> <span>Amestecă variantele de răspuns</span></label>
        <label class="chk"><input type="checkbox" name="unseen"> <span>Doar grile nerezolvate încă</span></label>
        <label class="chk"><input type="checkbox" name="bank" checked> <span>Banca de grile (${S.catalog.chapters.reduce((a, c) => a + c.n_questions, 0)})</span></label>
        <label class="chk"><input type="checkbox" name="mine" ${nMine ? "" : "disabled"}> <span>Grilele mele (${nMine})</span></label>
        <label class="chk"><input type="checkbox" name="community" ${nComm ? "" : "disabled"}> <span>Grile din comunitate (${nComm})</span></label>
      </div></div>
    <div class="row"><button class="pri">Începe testul</button><span id="sel" class="muted small"></span></div>
  </form>`;
  const f = $("#sf");
  const upd = () => {
    const ids = $$("input[name=cid]:checked", f).map(x => x.value);
    const n = ids.reduce((a, id) => a + (f.bank.checked ? chapById(id).n_questions : 0) + (f.mine.checked ? mine[id] || 0 : 0) + (f.community.checked ? comm[id] || 0 : 0), 0);
    $("#sel").textContent = ids.length ? `${ids.length} capitole · ${n} grile disponibile` : "Niciun capitol ales: se folosesc toate.";
    $("#tlw").style.display = f.mode.value === "exam" ? "" : "none";
  };
  wirePicker(f, upd); upd();
  f.mode.onchange = upd; [f.bank, f.mine, f.community].forEach(x => x.onchange = upd);
  f.n.oninput = () => { if (f.mode.value === "exam") f.minutes.value = Math.max(1, Math.round(240 * (+f.n.value || 0) / 200)); };
  $("#all").onclick = () => { $$("input[type=checkbox][name=cid], input[data-book]", f).forEach(x => { x.checked = true; x.indeterminate = false; }); upd(); };
  $("#none").onclick = () => { $$("input[type=checkbox][name=cid], input[data-book]", f).forEach(x => { x.checked = false; x.indeterminate = false; }); upd(); };
  f.onsubmit = async e => {
    e.preventDefault();
    const body = {mode: f.mode.value, n: +f.n.value, cids: $$("input[name=cid]:checked", f).map(x => x.value),
      live: f.live.checked, shuffle_q: f.shuffle_q.checked, shuffle_opts: f.shuffle_opts.checked, unseen: f.unseen.checked,
      sources: {bank: f.bank.checked, mine: f.mine.checked, community: f.community.checked},
      time_limit: f.mode.value === "exam" ? Math.round(+f.minutes.value * 60) : 0,
      title: f.mode.value === "exam" ? "Simulare de examen" : "Antrenament"};
    const t = await api("/tests", {body});
    if (t.n < body.n) toast(`Doar ${t.n} grile disponibile în selecție.`);
    location.hash = `#/test/${t.id}`;
  };
}, "simulare");

// ---------------------------------------------------------------- wrong questions
R(/^\/gresite$/, async () => {
  const w = await api("/wrong");
  const rows = Object.entries(w.by_chapter).map(([cid, n]) => ({c: chapById(cid), n, cid})).filter(x => x.c).sort((a, b) => b.n - a.n);
  V().innerHTML = `<h1>Grile greșite</h1>
  <p class="lede">O grilă rămâne aici cât timp ultimul tău răspuns la ea a fost greșit. Când o rezolvi corect, iese din listă.</p>
  ${!w.ever_wrong ? `<div class="empty">Nu ai încă grile greșite. Rezolvă un test și revino.</div>` : `
  <form id="wf" class="grid">
    <div class="card"><div class="row"><b>${w.now_wrong}</b> grile de reluat acum<span class="sp"></span><span class="muted small">${w.ever_wrong} greșite cel puțin o dată</span></div>
    ${rows.length ? `<table style="margin-top:10px"><tr><th></th><th>Capitol</th><th class="num">Grile</th></tr>${rows.map(x =>
      `<tr><td style="width:30px"><input type="checkbox" name="cid" value="${x.cid}" aria-label="${esc(x.c.chapter)}"></td><td>${esc(x.c.chapter)} <span class="small muted">${x.c.book}</span></td><td class="num">${x.n}</td></tr>`).join("")}</table>` : ""}
    </div>
    <div class="card grid" style="gap:8px">
      <label class="chk"><input type="checkbox" name="ever"> <span>Include și grilele greșite odată, dar rezolvate corect între timp (${w.ever_wrong})</span></label>
      <label class="chk"><input type="checkbox" name="live" checked> <span>Corectare în timp real</span></label>
      <label class="chk"><input type="checkbox" name="shuffle_opts" checked> <span>Amestecă variantele</span></label>
      <label class="f">Număr maxim de grile<input type="number" name="n" value="50" min="1"></label>
    </div>
    <div class="row"><button class="pri">Reia grilele</button><span class="small muted">Fără capitole bifate: toate.</span></div>
  </form>`}`;
  const f = $("#wf"); if (!f) return;
  f.onsubmit = async e => {
    e.preventDefault();
    const t = await api("/tests", {body: {mode: "wrong", ever: f.ever.checked, n: +f.n.value, live: f.live.checked,
      shuffle_opts: f.shuffle_opts.checked, cids: $$("input[name=cid]:checked", f).map(x => x.value), title: "Reluare grile greșite"}});
    location.hash = `#/test/${t.id}`;
  };
}, "gresite");

// ---------------------------------------------------------------- page range
R(/^\/pagini(?:\/(c\d+))?$/, async (cid0) => {
  const params = new URLSearchParams(location.hash.split("?")[1] || "");
  const c0 = cid0 || S.catalog.chapters[0].id;
  V().innerHTML = `<h1>Interval de pagini</h1>
  <p class="lede">Alege capitolul și paginile citite. Poți da un test doar din grilele generate din acele pagini, exersa completări sau reciti textul.</p>
  <form id="pf" class="card grid" style="gap:12px">
    <div class="row"><label class="f" style="flex:1;min-width:260px">Capitol${chapterSelect("cid", c0, {counts: true})}</label>
      <label class="f">De la pagina<input type="number" name="from" min="1" value="1"></label>
      <label class="f">până la<input type="number" name="to" min="1" value="10"></label></div>
    <div id="pinfo" class="small muted"></div>
    <div class="row"><button class="pri" name="test">Test din aceste pagini</button><button type="button" name="cloze">Fill in the blanks</button>
      <button type="button" name="read">Citește paginile</button>
      <label class="chk small"><input type="checkbox" name="live" checked> corectare în timp real</label></div>
  </form><div id="pread"></div>`;
  const f = $("#pf");
  const setRange = () => { const c = chapById(f.cid.value); f.from.min = f.to.min = c.pages[0]; f.from.max = f.to.max = c.pages[1];
    f.from.value = c.pages[0]; f.to.value = Math.min(c.pages[1], c.pages[0] + 9); info(); };
  const info = async () => {
    const r = await api(`/paragraphs?cid=${f.cid.value}&from=${f.from.value}&to=${f.to.value}`);
    const nq = r.paragraphs.reduce((a, p) => a + p.n_questions, 0);
    const c = chapById(f.cid.value);
    $("#pinfo").textContent = `Capitolul are paginile ${c.pages[0]}–${c.pages[1]}. În interval: ${r.paragraphs.length} paragrafe, ${nq} grile.`;
    f.test.disabled = !nq; return r;
  };
  f.cid.onchange = setRange; f.from.onchange = f.to.onchange = info;
  setRange();
  if (params.get("from")) { f.from.value = params.get("from"); f.to.value = params.get("to"); info(); }
  f.onsubmit = async e => {
    e.preventDefault();
    const c = chapById(f.cid.value);
    const t = await api("/tests", {body: {mode: "pages", cid: f.cid.value, page_from: +f.from.value, page_to: +f.to.value, n: 1000,
      live: f.live.checked, shuffle_q: true, shuffle_opts: true, title: `${c.chapter}, p. ${f.from.value}–${f.to.value}`}});
    location.hash = `#/test/${t.id}`;
  };
  f.cloze.onclick = () => location.hash = `#/completari?cid=${f.cid.value}&from=${f.from.value}&to=${f.to.value}`;
  f.read.onclick = async () => {
    const r = await info();
    const c = chapById(f.cid.value);
    $("#pread").innerHTML = `<h2>${esc(c.chapter)}, p. ${f.from.value}–${f.to.value}</h2>
      <p class="small muted">Selectează text pentru a-l salva în notițe sau ca flashcard.</p>
      <div class="card selectable">${r.paragraphs.map(p => `<div class="para" data-pid="${esc(p.pid)}"><div class="meta">p. ${p.page} · ${esc(p.heading)}${p.n_questions ? ` · <span class="pill">${p.n_questions} grilă</span>` : ""}</div><p>${esc(p.text)}</p></div>`).join("")}</div>`;
    S.selRef = {cid: c.id, chapter: c.chapter, book: c.book};
  };
}, "pagini");

// ---------------------------------------------------------------- test taking
R(/^\/test\/(\d+)$/, async (id) => {
  const T = await api(`/tests/${id}`);
  const done = !!T.finished;
  if (done) return renderResults(T);
  let cur = T.items.findIndex(x => !x.selected.length && !x.result); if (cur < 0) cur = 0;
  const flags = new Set(JSON.parse(localStorage.getItem("flags" + id) || "[]"));
  const deadline = T.time_limit ? T.created + T.time_limit : null;
  const offset = Date.now() / 1000 - T.now;
  V().innerHTML = `<div class="testbar"><div class="row"><b>${esc(T.title)}</b><span class="pill">${T.items.length} grile</span>
    ${T.live ? `<span class="pill acc">corectare în timp real</span>` : ""}<span class="sp"></span>
    ${deadline ? `<span class="timer" id="tm"></span>` : ""}<span class="small muted" id="cnt"></span>
    <button class="pri" id="fin">Termină testul</button></div><div class="qnav" id="qn"></div></div>
    <div id="qa"></div>`;
  const qn = $("#qn");
  const nav = () => {
    qn.innerHTML = T.items.map((x, i) => `<button class="${i === cur ? "cur " : ""}${x.result ? (x.result.exact ? "ok" : "ko") : x.selected.length ? "ans" : ""}${flags.has(x.qid) ? " flag" : ""}" data-i="${i}" aria-label="Grila ${i + 1}">${i + 1}</button>`).join("");
    $("#cnt").textContent = `${T.items.filter(x => x.selected.length).length} / ${T.items.length} răspunse`;
  };
  qn.onclick = e => { const b = e.target.closest("button"); if (b) { cur = +b.dataset.i; show(); } };
  const show = () => {
    const it = T.items[cur], locked = !!it.result;
    $("#qa").innerHTML = `<div class="row small muted"><span>Grila ${cur + 1} din ${T.items.length}</span>
      <span class="pill ${it.type === "CS" ? "" : "acc"}">${it.type === "CS" ? "Complement simplu: un singur răspuns" : "Complement multiplu: 2–4 răspunsuri"}</span>
      ${it.source !== "bank" ? `<span class="pill warn">${it.source === "mine" ? "grila ta" : "comunitate · " + esc(it.author || "")}</span>` : ""}
      <span class="sp"></span><span>${esc(it.chapter)}${it.page ? `, p. ${it.page}` : ""}</span></div>
      <div class="q">${esc(it.question)}</div>
      <div id="opts">${it.options.map(o => optHTML(o, it)).join("")}</div>
      <div id="fb">${it.result ? feedbackHTML(it) : ""}</div>
      <div class="row" style="margin-top:14px"><button id="prev" ${cur ? "" : "disabled"}>← Înapoi</button>
        ${T.live && !locked ? `<button class="pri" id="check">Verifică</button>` : ""}
        <button id="next">${cur < T.items.length - 1 ? "Următoarea →" : "La final"}</button><span class="sp"></span>
        <button id="flag">${flags.has(it.qid) ? "Scoate marcajul" : "Marchează pentru revenire"}</button></div>
      <p class="small muted">Taste: A–E bifează, Enter ${T.live ? "verifică / " : ""}trece mai departe, ← → navighează.</p>`;
    nav();
    $$(".opt", $("#qa")).forEach(el => el.onclick = () => toggle(el.dataset.l));
    $("#prev").onclick = () => { cur--; show(); };
    $("#next").onclick = () => { if (cur < T.items.length - 1) { cur++; show(); } else $("#fin").focus(); };
    $("#flag").onclick = () => { flags.has(it.qid) ? flags.delete(it.qid) : flags.add(it.qid); localStorage.setItem("flags" + id, JSON.stringify([...flags])); show(); };
    if ($("#check")) $("#check").onclick = check;
    wireFeedback($("#fb"), it);
  };
  const toggle = async L => {
    const it = T.items[cur]; if (it.result) return;
    let s = new Set(it.selected);
    if (it.type === "CS") s = s.has(L) ? new Set() : new Set([L]); else s.has(L) ? s.delete(L) : s.add(L);
    it.selected = [...s].sort();
    $$(".opt", $("#qa")).forEach(el => el.classList.toggle("sel", s.has(el.dataset.l)));
    nav();
    if (!T.live) await api(`/tests/${id}/answer`, {body: {qid: it.qid, selected: it.selected}});
  };
  const check = async () => {
    const it = T.items[cur];
    if (!it.selected.length) return toast("Alege cel puțin o variantă.");
    const r = await api(`/tests/${id}/answer`, {body: {qid: it.qid, selected: it.selected}});
    it.result = r.result; it.explain = r.explain; show();
  };
  const finish = async (auto) => {
    const left = T.items.filter(x => !x.selected.length).length;
    if (!auto && left && !confirm(`${left} grile fără răspuns. Termini testul?`)) return;
    await api(`/tests/${id}/finish`, {body: {}});
    clearInterval(S.timer); router();
  };
  $("#fin").onclick = () => finish(false);
  document.onkeydown = e => {
    if (!location.hash.startsWith("#/test/") || e.target.matches("input,textarea,select") || !$("#modal").hidden) return;
    const k = e.key.toUpperCase();
    if (L5.includes(k) && k.length === 1) toggle(k);
    else if (e.key === "ArrowRight" && cur < T.items.length - 1) { cur++; show(); }
    else if (e.key === "ArrowLeft" && cur) { cur--; show(); }
    else if (e.key === "Enter") { const it = T.items[cur]; if (T.live && !it.result && it.selected.length) check(); else if (cur < T.items.length - 1) { cur++; show(); } }
  };
  if (deadline) {
    const tick = () => { const left = deadline - (Date.now() / 1000 - offset); const el = $("#tm"); if (!el) return clearInterval(S.timer);
      el.textContent = "⏱ " + fmtTime(left); el.classList.toggle("low", left < 300);
      if (left <= 0) { clearInterval(S.timer); toast("Timpul a expirat."); finish(true); } };
    tick(); S.timer = setInterval(tick, 1000);
  }
  show();
}, "simulare");

function optHTML(o, it, review) {
  const ex = it.explain, sel = it.selected.includes(o.letter);
  let cls = sel ? "sel" : "", tag = "";
  if (ex) {
    const right = ex.correct.includes(o.letter);
    cls = right && sel ? "right sel" : sel ? "wrong sel" : right ? "missed" : "";
    tag = right ? `<span class="tag pill good">corect</span>` : sel ? `<span class="tag pill bad">greșit</span>` : "";
  }
  const ev = ex && ex.evidence ? ex.evidence[L5.indexOf(o.letter)] : "";
  return `<div class="opt ${cls} ${ex ? "locked" : ""}" data-l="${o.letter}" role="checkbox" aria-checked="${sel}" tabindex="0">
    <span class="L">${o.letter}</span><span>${esc(o.text)}${ev ? `<span class="ev">„${esc(ev)}”</span>` : ""}</span>${tag}</div>`;
}
function feedbackHTML(it) {
  const r = it.result, ex = it.explain; if (!ex) return "";
  const p = ex.paragraph;
  return `<div class="row" style="margin-top:6px">${r.unanswered ? `<span class="pill">fără răspuns</span>` : r.exact ? `<span class="pill good">Corect</span>` : `<span class="pill bad">Greșit</span>`}
    <span class="small muted">${r.points} / ${r.max_points} puncte · răspuns corect: <b>${ex.correct.join("")}</b></span></div>
    ${ex.explanation ? `<div class="expl"><b>Explicație.</b> ${esc(ex.explanation)}</div>` : ""}
    ${p ? `<details><summary>Textul din manual: ${esc(p.book)}, ${esc(p.chapter)}, p. ${p.page} · ${esc(p.heading)}</summary>
      <div class="src selectable" data-pid="${esc(p.pid)}" style="margin-top:8px">${highlight(p.text, ex.evidence)}</div></details>` : ""}
    <div class="row small" style="margin-top:8px"><button class="link" data-a="card">+ Flashcard din grilă</button>
    <button class="link" data-a="note">+ Notiță</button>${p ? `<a href="#/pagini/${p.cid}?from=${p.page}&to=${p.page}">Deschide pagina</a>` : ""}</div>`;
}
function highlight(text, quotes) {
  let h = esc(text);
  for (const q of (quotes || []).filter(Boolean)) {
    const parts = q.split(/\.\.\.|…/).map(s => s.trim()).filter(s => s.length > 12);
    for (const part of parts) { const e = esc(part); if (h.includes(e)) h = h.replace(e, `<mark>${e}</mark>`); }
  }
  return h;
}
function wireFeedback(el, it) {
  if (!el || !it.explain) return;
  const ex = it.explain;
  const a = (n) => $(`[data-a="${n}"]`, el);
  if (a("card")) a("card").onclick = () => cardDialog({front: it.question + "\n\n" + it.options.map(o => o.letter + ". " + o.text).join("\n"),
    back: `Corect: ${ex.correct.join("")}\n\n${ex.explanation || ""}`, source: {qid: it.qid}});
  if (a("note")) a("note").onclick = () => noteDialog({title: it.question.slice(0, 90), body: `${it.question}\nRăspuns corect: ${ex.correct.map(L => L + ". " + it.options[L5.indexOf(L)].text).join("; ")}\n\n${ex.explanation || ""}`,
    tags: [chapById(ex.paragraph?.cid)?.chapter || ""].filter(Boolean), ref: {qid: it.qid}});
}

function renderResults(T) {
  const ans = T.items.filter(x => !x.result?.unanswered).length;
  const wrongs = T.items.filter(x => !x.result?.exact);
  const per = {};
  for (const it of T.items) { const k = it.chapter || "—"; (per[k] ||= [0, 0]); per[k][1]++; if (it.result?.exact) per[k][0]++; }
  let filter = "all";
  V().innerHTML = `<h1>${esc(T.title)}</h1><p class="lede">Încheiat ${fmtDate(T.finished)} · ${T.items.length} grile</p>
  <div class="grid g4 result-tiles">
    <div class="card tile"><b>${T.score} / ${T.max_score}</b><span>puncte, punctaj de tip rezidențiat (${pct(T.score, T.max_score)}%)</span></div>
    <div class="card tile"><b>${T.n_exact} / ${T.items.length}</b><span>grile complet corecte (${pct(T.n_exact, T.items.length)}%)</span></div>
    <div class="card tile"><b>${ans}</b><span>grile răspunse</span></div>
    <div class="card tile"><b>${T.finished && T.time_limit !== null ? fmtTime(T.finished - T.created) : "—"}</b><span>timp folosit</span></div></div>
  <p class="small muted">Punctaj: complement simplu 4 puncte; complement multiplu 1 punct pentru fiecare variantă judecată corect (5 puncte), 0 dacă marchezi mai puțin de 2 sau mai mult de 4 variante.</p>
  ${Object.keys(per).length > 1 ? `<details><summary>Pe capitole</summary><table style="margin-top:8px">${Object.entries(per).sort((a, b) => b[1][1] - a[1][1]).map(([k, v]) =>
    `<tr><td>${esc(k)}</td><td class="num">${v[0]} / ${v[1]}</td><td style="width:30%"><div class="bar"><i style="width:${pct(v[0], v[1])}%"></i></div></td></tr>`).join("")}</table></details>` : ""}
  <div class="row" style="margin:14px 0"><div class="tabs" style="margin:0;border:0" id="flt">
    <a href="javascript:void 0" data-f="all" class="on">Toate (${T.items.length})</a><a href="javascript:void 0" data-f="wrong">Greșite sau fără răspuns (${wrongs.length})</a></div>
    <span class="sp"></span>${wrongs.length ? `<button id="redo" class="pri">Reia greșelile</button>` : ""}<button id="delt" class="danger">Șterge testul</button></div>
  <div id="rev"></div>`;
  const draw = () => {
    const items = filter === "all" ? T.items : wrongs;
    $("#rev").innerHTML = items.map(it => `<div class="card qrev" data-q="${it.qid}"><div class="head"><b>#${it.n}</b><span class="pill">${it.type}</span>${esc(it.chapter)}${it.page ? `, p. ${it.page}` : ""}</div>
      <div class="q">${esc(it.question)}</div>${it.options.map(o => optHTML(o, it, true)).join("")}<div class="fb">${feedbackHTML(it)}</div></div>`).join("") || `<div class="empty">Nicio grilă.</div>`;
    $$(".qrev", $("#rev")).forEach(el => wireFeedback($(".fb", el), T.items.find(x => x.qid === el.dataset.q)));
  };
  $("#flt").onclick = e => { const a = e.target.closest("a"); if (!a) return; filter = a.dataset.f; $$("#flt a").forEach(x => x.classList.toggle("on", x === a)); draw(); };
  if ($("#redo")) $("#redo").onclick = async () => {
    const t = await api("/tests", {body: {mode: "wrong", n: 1000, live: true, title: "Reluare: " + T.title}});
    location.hash = `#/test/${t.id}`;
  };
  $("#delt").onclick = async () => { if (confirm("Ștergi testul și răspunsurile lui?")) { await del(`/tests/${T.id}`); location.hash = "#/istoric"; } };
  draw();
}

R(/^\/istoric$/, async () => {
  const {tests} = await api("/tests");
  V().innerHTML = `<h1>Istoric teste</h1>${tests.length ? `<div class="card"><table><tr><th>Test</th><th>Data</th><th class="num">Grile</th><th class="num">Corecte</th><th class="num">Punctaj</th><th></th></tr>
    ${tests.map(t => `<tr><td><a href="#/test/${t.id}">${esc(t.title)}</a></td><td>${fmtDate(t.created)}</td><td class="num">${t.n}</td>
    <td class="num">${t.finished ? `${t.n_exact} (${pct(t.n_exact, t.n)}%)` : "—"}</td><td class="num">${t.finished ? `${t.score} / ${t.max_score}` : `<span class="pill acc">în lucru: ${t.answered}/${t.n}</span>`}</td>
    <td><button class="link danger" data-del="${t.id}">Șterge</button></td></tr>`).join("")}</table></div>` : `<div class="empty">Niciun test încă.</div>`}`;
  $$("[data-del]").forEach(b => b.onclick = async () => { if (confirm("Ștergi testul?")) { await del(`/tests/${b.dataset.del}`); router(); } });
}, "istoric");

// ---------------------------------------------------------------- summaries
function bookList(href, flag) {
  const groups = {};
  for (const c of S.catalog.chapters) (groups[c.book] ||= []).push(c);
  return Object.entries(groups).map(([b, cs]) => `<h2>${esc(BOOKS[b] || b)}</h2><div class="list">${cs.map(c =>
    `<a class="item" href="${href(c)}"><span class="t">${esc(c.chapter)}</span><span class="sp"></span>
      ${c[flag] ? `<span class="pill good">generat de AI</span>` : `<span class="pill">încă negenerat</span>`}<span class="muted small">${c.n_questions} grile</span></a>`).join("")}</div>`).join("");
}
R(/^\/rezumate$/, async () => {
  V().innerHTML = `<h1>Rezumatele capitolelor</h1><p class="lede">Sinteza fiecărui capitol și punctele cheie ale fiecărei secțiuni, scrise de un model local (${esc(S.studyModel || "Qwen3.6-27B")}) doar din textul manualului.</p>
    ${S.studyModel ? "" : `<div class="note-box">Conținutul AI nu este încă încărcat. Se generează pe cluster; până atunci vezi doar structura capitolelor.</div>`}${bookList(c => `#/capitol/${c.id}`, "has_summary")}`;
}, "rezumate");
R(/^\/capitol\/(c\d+)$/, async (cid) => {
  const c = await api(`/chapter/${cid}`);
  V().innerHTML = `<p class="small"><a href="#/rezumate">← Rezumate</a></p><h1>${esc(c.chapter)}</h1>
  <p class="lede">${esc(BOOKS[c.book] || c.book)} · paginile ${c.pages[0]}–${c.pages[1]} · ${c.n_questions} grile</p>
  <div class="row" style="margin-bottom:14px"><a class="btn" href="#/harta/${cid}">Mindmap</a><a class="btn" href="#/recall?cid=${cid}">Active recall</a>
    <a class="btn" href="#/completari?cid=${cid}">Fill in the blanks</a><a class="btn" href="#/pagini/${cid}">Test pe pagini</a></div>
  ${c.summary ? `<div class="card sum selectable"><h3>Sinteză</h3>${c.summary.rezumat.split(/\n+/).map(p => `<p>${esc(p)}</p>`).join("")}
    <h3 style="margin-top:14px">De reținut</h3><ul class="kp">${c.summary.puncte_cheie.map(x => `<li>${esc(x)}</li>`).join("")}</ul>
    <p class="small muted" style="margin:12px 0 0">Generat de ${esc(c.model)} din textul capitolului. Verifică cifrele importante în manual.</p></div>`
    : `<div class="note-box">Sinteza acestui capitol nu a fost generată încă.</div>`}
  ${c.headings.length ? `<h2>Pe secțiuni (${c.headings.length})</h2><div class="card heads selectable">${c.headings.map(h => `<details><summary>${esc(h.heading)}</summary><ul>${h.points.map(p => `<li>${esc(p)}</li>`).join("")}</ul></details>`).join("")}</div>` : ""}`;
  S.selRef = {cid, chapter: c.chapter, book: c.book};
}, "rezumate");

// ---------------------------------------------------------------- mindmaps
R(/^\/harti$/, async () => {
  V().innerHTML = `<h1>Mindmaps</h1><p class="lede">Harta fiecărui capitol: tema centrală, ramurile principale și detaliile lor. Trage pentru a muta, rotița sau butoanele pentru zoom, click pe o ramură pentru a o restrânge.</p>${bookList(c => `#/harta/${c.id}`, "has_mindmap")}`;
}, "harti");
R(/^\/harta\/(c\d+)$/, async (cid) => {
  const c = await api(`/chapter/${cid}`);
  const m = c.mindmap;
  V().innerHTML = `<p class="small"><a href="#/harti">← Mindmaps</a></p><div class="row"><h1 style="margin:0">${esc(c.chapter)}</h1><span class="sp"></span>
    <button id="zi" aria-label="Mărește">+</button><button id="zo" aria-label="Micșorează">−</button><button id="zr">Centrează</button><button id="exp">Descarcă SVG</button></div>
    <p class="small muted">${m.generated ? `Generată de ${esc(c.model)} din rezumatele secțiunilor.` : `Hartă provizorie din titlurile secțiunilor și termenii lor frecvenți; versiunea AI nu a fost generată încă.`}</p>
    <svg id="mm" role="img" aria-label="Mindmap ${esc(c.chapter)}"></svg>`;
  drawMindmap($("#mm"), m);
}, "harti");

function drawMindmap(svg, m) {
  const NS = "http://www.w3.org/2000/svg";
  const mk = (t, a, p) => { const e = document.createElementNS(NS, t); for (const k in a) e.setAttribute(k, a[k]); p && p.appendChild(e); return e; };
  const wrap = (s, n) => { const w = String(s).split(/\s+/), out = []; let l = ""; for (const x of w) { if ((l + " " + x).trim().length > n && l) { out.push(l); l = x; } else l = (l + " " + x).trim(); } if (l) out.push(l); return out.slice(0, 4); };
  const tree = {label: m.centru, children: (m.ramuri || []).map(r => ({label: r.titlu, children: (r.noduri || []).map(n => ({label: n.titlu, children: (n.detalii || []).map(d => ({label: d, children: []}))}))}))};
  const collapsed = new Set();
  let view = {x: 0, y: 0, k: 1};
  const g = mk("g", {}, svg);
  const W = () => svg.clientWidth, Hh = () => svg.clientHeight;
  function layout() {
    g.innerHTML = "";
    const half = [[], []];
    tree.children.forEach((b, i) => half[i % 2 === 0 ? 1 : 0].push(b)); // alternate right/left
    const COLW = [0, 250, 230, 210], ROW = 26;
    const place = (node, depth, side, y0) => { // returns height used
      node.depth = depth; node.side = side;
      const kids = collapsed.has(node) ? [] : node.children;
      const lines = wrap(node.label, depth === 1 ? 26 : depth === 2 ? 30 : 34);
      node.lines = lines; const own = Math.max(ROW, lines.length * 15 + 10);
      if (!kids.length) { node.y = y0 + own / 2; return own; }
      let y = y0, tot = 0;
      for (const k of kids) { const h = place(k, depth + 1, side, y); y += h + 6; tot += h + 6; }
      tot -= 6; tot = Math.max(tot, own);
      node.y = (kids[0].y + kids[kids.length - 1].y) / 2;
      return tot;
    };
    for (const side of [0, 1]) {
      const hs = half[side].map(b => place(b, 1, side, 0)); // measure
      const total = hs.reduce((a, b) => a + b + 22, -22);
      let y = -total / 2;
      half[side].forEach((b, i) => { place(b, 1, side, y); y += hs[i] + 22; });
    }
    const X = (n) => { let x = 0; for (let d = 1; d <= n.depth; d++) x += COLW[d]; return n.side ? x : -x; };
    const draw = (node, parent) => {
      const x = node.depth ? X(node) : 0, y = node.depth ? node.y : 0;
      node.x = x;
      if (parent) {
        const px = parent.depth ? parent.x + (node.side ? parent.w / 2 : -parent.w / 2) : 0, py = parent.depth ? parent.y : 0;
        const nx = node.depth === 3 ? x + (node.side ? -4 : 4) : x + (node.side ? -node.w / 2 : node.w / 2);
        mk("path", {d: `M${px},${py} C${(px + nx) / 2},${py} ${(px + nx) / 2},${y} ${nx},${y}`}, g);
      }
      return [x, y];
    };
    // sizes
    const measure = n => { n.w = n.depth === 0 ? 180 : n.depth === 3 ? 0 : Math.min(220, Math.max(...n.lines.map(l => l.length)) * 7 + 22); (collapsed.has(n) ? [] : n.children).forEach(measure); };
    tree.depth = 0; tree.lines = wrap(tree.label, 22); measure(tree);
    const all = [];
    const walk = (n, p) => { draw(n, p); all.push(n); (collapsed.has(n) ? [] : n.children).forEach(k => walk(k, n)); };
    tree.children.forEach(k => walk(k, tree));
    all.unshift(tree); tree.x = 0; tree.y = 0;
    for (const n of all) {
      const gg = mk("g", {class: `node n${n.depth}`, transform: `translate(${n.x},${n.y})`, tabindex: n.children.length ? 0 : -1}, g);
      const h = n.lines.length * 15 + 10;
      if (n.depth < 3) mk("rect", {x: -n.w / 2, y: -h / 2, width: n.w, height: h, rx: n.depth === 0 ? 14 : 8}, gg);
      const anchor = n.depth === 3 ? (n.side ? "start" : "end") : "middle";
      n.lines.forEach((l, i) => { const t = mk("text", {x: 0, y: -h / 2 + 17 + i * 15, "text-anchor": anchor}, gg); t.textContent = l; });
      if (n.children.length && n.depth) {
        const t = mk("text", {x: (n.side ? 1 : -1) * (n.w / 2 + 10), y: 4, "text-anchor": "middle", class: "mut"}, gg);
        t.textContent = collapsed.has(n) ? "+" : "";
        gg.addEventListener("click", e => { e.stopPropagation(); collapsed.has(n) ? collapsed.delete(n) : collapsed.add(n); layout(); });
        gg.addEventListener("keydown", e => { if (e.key === "Enter") { collapsed.has(n) ? collapsed.delete(n) : collapsed.add(n); layout(); } });
      }
    }
    apply();
  }
  const apply = () => g.setAttribute("transform", `translate(${W() / 2 + view.x},${Hh() / 2 + view.y}) scale(${view.k})`);
  const fit = () => { const b = g.getBBox(); const k = Math.min(1.2, (W() - 40) / b.width, (Hh() - 40) / b.height); view = {k, x: -(b.x + b.width / 2) * k, y: -(b.y + b.height / 2) * k}; apply(); };
  layout(); fit();
  let drag = null;
  svg.onpointerdown = e => { drag = {x: e.clientX - view.x, y: e.clientY - view.y}; svg.classList.add("drag"); svg.setPointerCapture(e.pointerId); };
  svg.onpointermove = e => { if (drag) { view.x = e.clientX - drag.x; view.y = e.clientY - drag.y; apply(); } };
  svg.onpointerup = () => { drag = null; svg.classList.remove("drag"); };
  svg.onwheel = e => { e.preventDefault(); const f = e.deltaY < 0 ? 1.1 : 1 / 1.1; view.k *= f; view.x *= f; view.y *= f; apply(); };
  const z = f => { view.k *= f; view.x *= f; view.y *= f; apply(); };
  $("#zi").onclick = () => z(1.2); $("#zo").onclick = () => z(1 / 1.2); $("#zr").onclick = fit;
  $("#exp").onclick = () => {
    const clone = svg.cloneNode(true); const cs = getComputedStyle(document.documentElement);
    const css = `text{font:12.5px sans-serif;fill:${cs.getPropertyValue("--ink")}}.n0 rect{fill:${cs.getPropertyValue("--acc")}}.n0 text{fill:#fff;font-weight:700}.n1 rect{fill:${cs.getPropertyValue("--accbg")};stroke:${cs.getPropertyValue("--acc")}}.n2 rect{fill:#fff;stroke:#ccc}path{fill:none;stroke:#ccc;stroke-width:1.5}`;
    const st = document.createElementNS(NS, "style"); st.textContent = css; clone.prepend(st);
    clone.setAttribute("xmlns", NS); clone.setAttribute("width", W()); clone.setAttribute("height", Hh());
    const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([clone.outerHTML], {type: "image/svg+xml"}));
    a.download = "mindmap.svg"; a.click();
  };
}

// ---------------------------------------------------------------- active recall
R(/^\/recall(?:\?.*)?$/, async () => {
  const params = new URLSearchParams(location.hash.split("?")[1] || "");
  const cid = params.get("cid") || "";
  const hist = await api("/recall/history");
  V().innerHTML = `<h1>Active recall</h1>
  <p class="lede">Alege o secțiune din manual, scrie tot ce îți amintești despre ea, apoi compară cu textul original. ${S.llm?.available
    ? `Răspunsul este evaluat de modelul local <b>${esc(S.llm.model)}</b>.`
    : `Evaluarea folosește ideile esențiale ale secțiunii${S.studyModel ? ` (extrase de ${esc(S.studyModel)})` : ""} și caută fiecare idee în răspunsul tău după termenii ei cheie.`}</p>
  ${S.llm?.available ? "" : `<div class="info-box">Pentru evaluare făcută de un model (care verifică și dacă afirmațiile tale sunt corecte), pornește serverul cu <code>LLM_URL</code> spre un model local. Vezi README.</div>`}
  <div class="card row" style="margin-top:12px"><label class="f" style="flex:1;min-width:240px">Capitol${chapterSelect("cid", cid, {id: "rc", empty: "Orice capitol"})}</label>
    <label class="f" style="flex:1;min-width:240px">Secțiune<select id="rs"><option value="">La întâmplare</option></select></label>
    <button class="pri" id="rgo">Alege secțiunea</button></div>
  <div id="rbox"></div>
  ${hist.history.length ? `<h2>Încercări anterioare</h2><div class="card"><table><tr><th>Secțiune</th><th>Data</th><th class="num">Scor</th><th>Evaluare</th></tr>${hist.history.slice(0, 15).map(h =>
    `<tr><td><a href="#/recall?key=${encodeURIComponent(h.item)}">${esc(h.title)}</a></td><td>${fmtDate(h.created)}</td><td class="num">${Math.round(h.score)}%</td><td class="small muted">${h.grader === "builtin" ? "automată" : esc(h.grader.replace("llm:", "model: "))}</td></tr>`).join("")}</table></div>` : ""}`;
  const loadSections = async () => {
    const v = $("#rc").value; $("#rs").innerHTML = `<option value="">La întâmplare</option>`;
    if (!v) return;
    const r = await api(`/recall/sections?cid=${v}`);
    $("#rs").innerHTML += r.sections.map(s => `<option value="${esc(s.key)}">p. ${s.page} · ${esc(s.heading.slice(0, 80))}</option>`).join("");
  };
  $("#rc").onchange = loadSections; await loadSections();
  const go = async (key) => {
    const it = await api(key ? `/recall/item?key=${encodeURIComponent(key)}` : `/recall/item?cid=${$("#rc").value}`);
    $("#rbox").innerHTML = `<div class="card" style="margin-top:14px"><div class="small muted">${esc(it.book)} · ${esc(it.chapter)} · p. ${it.page}</div>
      <h2 style="margin:4px 0 4px">${esc(it.heading)}</h2><p class="ink2 small">Scrie din memorie tot ce știi despre această secțiune: definiții, cauze, criterii, cifre, tratament. ${it.n_ideas} idei esențiale de acoperit.</p>
      <textarea id="ra" style="min-height:200px" placeholder="Scrie aici…"></textarea>
      <div class="row" style="margin-top:8px"><button class="pri" id="rgr">Evaluează</button><button id="rsk">Altă secțiune</button><span class="sp"></span><span class="small muted" id="rwc"></span></div></div><div id="rres"></div>`;
    $("#ra").focus();
    $("#ra").oninput = () => $("#rwc").textContent = `${$("#ra").value.trim().split(/\s+/).filter(Boolean).length} cuvinte`;
    $("#rsk").onclick = () => go("");
    $("#rgr").onclick = async () => {
      if ($("#ra").value.trim().length < 15) return toast("Scrie mai mult înainte de evaluare.");
      $("#rgr").disabled = true; $("#rgr").textContent = "Se evaluează…";
      try {
        const r = await api("/recall/grade", {body: {key: it.key, answer: $("#ra").value}});
        $("#rres").innerHTML = recallResult(r, it);
        $("#rres").scrollIntoView({behavior: "smooth"});
        $$("[data-mk]", $("#rres")).forEach(b => b.onclick = () => cardDialog({front: `${it.heading}: ${b.dataset.mk}`, back: b.dataset.mk, source: {recall: it.key}}));
      } finally { $("#rgr").disabled = false; $("#rgr").textContent = "Evaluează din nou"; }
    };
  };
  $("#rgo").onclick = () => go($("#rs").value);
  if (params.get("key")) go(params.get("key"));
}, "recall");

function recallResult(r, it) {
  const st = {covered: ["good", "acoperită"], partial: ["warn", "parțial"], missing: ["bad", "lipsește"]};
  return `<div class="card" style="margin-top:14px">${r.warning ? `<div class="note-box" style="margin-bottom:10px">${esc(r.warning)}</div>` : ""}
    <div class="row"><span class="score">${r.score}%</span><span class="ink2">${r.ideas.filter(x => x.status === "covered").length} din ${r.ideas.length} idei acoperite
    · evaluare ${r.grader === "builtin" ? "automată (fără model)" : "de " + esc(r.grader.replace("llm:", ""))}</span></div>
    ${r.feedback ? `<p class="ink2">${esc(r.feedback)}</p>` : ""}
    <h3>Ideile esențiale</h3><ul class="ideas">${r.ideas.map(x => `<li><span class="pill ${st[x.status][0]} st">${st[x.status][1]}</span>${esc(x.idea)}
      ${x.status !== "covered" ? ` <button class="link small" data-mk="${esc(x.idea)}">+ flashcard</button>` : ""}</li>`).join("")}</ul>
    ${r.errors?.length ? `<h3>Afirmații care contrazic manualul</h3><ul>${r.errors.map(e => `<li>${esc(e)}</li>`).join("")}</ul>` : ""}
    ${r.missing_terms?.length ? `<p class="small"><b>Termeni cheie omiși:</b> ${r.missing_terms.map(esc).join(", ")}</p>` : ""}
    ${r.found_terms?.length ? `<p class="small muted"><b>Termeni cheie prezenți:</b> ${r.found_terms.map(esc).join(", ")}</p>` : ""}
    ${r.ideas_generated ? "" : `<p class="small muted">Ideile esențiale sunt deocamdată propozițiile textului; versiunea extrasă de model nu a fost generată pentru această secțiune.</p>`}
    <details open><summary>Textul original</summary><div class="src selectable" style="margin-top:8px">${esc(r.original)}</div></details></div>`;
}

// ---------------------------------------------------------------- fill in the blanks
const near = (a, b) => {
  a = fold(a).trim(); b = fold(b).trim(); if (a === b) return true;
  if (b.length < 6 || Math.abs(a.length - b.length) > 1) return false;
  let i = 0, j = 0, e = 0; while (i < a.length && j < b.length) { if (a[i] === b[j]) { i++; j++; } else { if (++e > 1) return false; if (a.length > b.length) i++; else if (b.length > a.length) j++; else { i++; j++; } } }
  return e + (a.length - i) + (b.length - j) <= 1;
};
R(/^\/completari(?:\?.*)?$/, async () => {
  const p = new URLSearchParams(location.hash.split("?")[1] || "");
  const cid = p.get("cid") || S.catalog.chapters[0].id, c = chapById(cid);
  V().innerHTML = `<h1>Fill in the blanks</h1><p class="lede">Fraze cheie din manual cu termenii importanți lipsă. Diacriticele și o greșeală de tastare sunt tolerate.</p>
  <form id="cf" class="card row"><label class="f" style="flex:1;min-width:240px">Capitol${chapterSelect("cid", cid)}</label>
    <label class="f">De la pagina<input type="number" name="from" value="${p.get("from") || c.pages[0]}"></label><label class="f">până la<input type="number" name="to" value="${p.get("to") || c.pages[1]}"></label>
    <label class="f">Fraze<input type="number" name="n" value="10" min="1" max="50"></label><button class="pri">Generează</button></form><div id="cz"></div>`;
  const f = $("#cf");
  f.cid.onchange = () => { const cc = chapById(f.cid.value); f.from.value = cc.pages[0]; f.to.value = cc.pages[1]; };
  const load = async () => {
    const r = await api(`/cloze?cid=${f.cid.value}&from=${f.from.value}&to=${f.to.value}&n=${f.n.value}`);
    if (!r.items.length) { $("#cz").innerHTML = `<div class="empty" style="margin-top:14px">Nu există fraze potrivite în acest interval.</div>`; return; }
    const gen = r.items.some(x => x.generated);
    $("#cz").innerHTML = `<p class="small muted" style="margin-top:12px">${gen ? `Fraze și termeni aleși de ${esc(S.studyModel)} și verificați literă cu literă în manual.` : "Termenii lipsă sunt aleși automat (cuvintele cele mai specifice din frază); varianta aleasă de model nu a fost generată încă."}</p>
    <div class="list">${r.items.map((it, i) => `<div class="card" data-i="${i}"><div class="small muted">${esc(it.heading)} · p. ${it.page}</div>
      <div class="cz">${it.parts.map((pt, j) => pt.blank ? `<input data-a="${esc(pt.blank)}" style="width:${Math.max(7, pt.blank.length + 2)}ch" aria-label="Termen lipsă" autocomplete="off" spellcheck="false">` : esc(pt.t)).join("")}</div></div>`).join("")}</div>
    <div class="row" style="margin-top:12px"><button class="pri" id="cchk">Verifică</button><button id="cshow">Arată răspunsurile</button><button id="cnew">Alte fraze</button><span class="sp"></span><b id="cres"></b></div>`;
    const inputs = $$("#cz input");
    inputs.forEach((x, i) => x.onkeydown = e => { if (e.key === "Enter") { e.preventDefault(); (inputs[i + 1] || $("#cchk")).focus(); } });
    inputs[0]?.focus();
    let saved = false;
    $("#cchk").onclick = async () => {
      let right = 0;
      inputs.forEach(x => { const ok = near(x.value, x.dataset.a); x.classList.toggle("ok", ok); x.classList.toggle("ko", !ok && x.value.trim() !== ""); right += ok;
        if (!ok && x.value.trim() && !x.nextElementSibling?.classList?.contains("ans")) x.insertAdjacentHTML("afterend", `<span class="ans">${esc(x.dataset.a)}</span>`); });
      $("#cres").textContent = `${right} / ${inputs.length} corecte`;
      if (!saved) { saved = true; for (const it of r.items) {} await api("/cloze/result", {body: {pid: r.items.map(x => x.pid).join(","), right, total: inputs.length}}); }
    };
    $("#cshow").onclick = () => inputs.forEach(x => { if (!near(x.value, x.dataset.a)) { x.value = x.dataset.a; x.classList.add("ko"); } });
    $("#cnew").onclick = load;
  };
  f.onsubmit = e => { e.preventDefault(); load(); };
  load();
}, "completari");

// ---------------------------------------------------------------- flashcards
async function decks() { return (await api("/decks")).decks; }
function cardDialog(pre = {}) {
  decks().then(ds => {
    modal(`<h3>Flashcard nou</h3><form id="cdf" class="grid">
      <label class="f">Set<select name="deck">${ds.map(d => `<option value="${d.id}">${esc(d.name)}</option>`).join("")}</select></label>
      <label class="f">Față (întrebarea)<textarea name="front" required>${esc(pre.front || "")}</textarea></label>
      <label class="f">Verso (răspunsul)<textarea name="back" required>${esc(pre.back || "")}</textarea></label>
      <div class="row"><button class="pri">Salvează</button><button type="button" onclick="closeModal()">Renunță</button></div></form>`, el => {
      const f = $("#cdf", el); const last = localStorage.getItem("lastDeck"); if (last && ds.some(d => d.id == last)) f.deck.value = last;
      f.onsubmit = async e => { e.preventDefault(); localStorage.setItem("lastDeck", f.deck.value);
        await api("/cards", {body: {deck_id: +f.deck.value, front: f.front.value, back: f.back.value, source: pre.source || null}}); closeModal(); toast("Flashcard salvat."); };
    });
  });
}
R(/^\/flashcards$/, async () => {
  const ds = await decks();
  V().innerHTML = `<h1>Flashcarduri</h1><p class="lede">Seturi proprii, repetate după algoritmul de repetiție spațiată SM-2: cardurile știute revin tot mai rar, cele greșite revin în aceeași zi.</p>
  <div class="row" style="margin-bottom:12px"><button class="pri" id="nd">Set nou</button><button id="nc">Flashcard nou</button></div>
  ${ds.length ? `<div class="list">${ds.map(d => `<div class="item"><a class="t" href="#/set/${d.id}">${esc(d.name)}</a><span class="muted small">${d.n} carduri · ${d.new} noi</span><span class="sp"></span>
    ${d.due ? `<span class="pill acc">${d.due} de repetat</span>` : `<span class="pill">nimic de repetat</span>`}<a class="btn ${d.due ? "pri" : ""}" href="#/studiu/${d.id}">Studiază</a></div>`).join("")}</div>` : `<div class="empty">Niciun set.</div>`}`;
  $("#nd").onclick = () => modal(`<h3>Set nou</h3><form id="ndf" class="grid"><label class="f">Nume<input name="name" required></label><div class="row"><button class="pri">Creează</button></div></form>`,
    el => $("#ndf", el).onsubmit = async e => { e.preventDefault(); await api("/decks", {body: {name: e.target.name.value}}); closeModal(); router(); });
  $("#nc").onclick = () => cardDialog();
}, "flashcards");
R(/^\/set\/(\d+)$/, async (id) => {
  const {deck, cards, now} = await api(`/decks/${id}/cards`);
  V().innerHTML = `<p class="small"><a href="#/flashcards">← Flashcarduri</a></p><div class="row"><h1 style="margin:0">${esc(deck.name)}</h1><span class="sp"></span>
    <a class="btn pri" href="#/studiu/${id}">Studiază</a><button id="add">Adaugă card</button><button id="ren">Redenumește</button><button class="danger" id="dd">Șterge setul</button></div>
    <p class="muted">${cards.length} carduri</p>
    ${cards.length ? `<div class="card"><table><tr><th>Față</th><th>Verso</th><th>Următoarea repetare</th><th></th></tr>${cards.map(c => `<tr><td>${esc(c.front.slice(0, 140))}</td><td class="ink2">${esc(c.back.slice(0, 140))}</td>
      <td class="small">${c.reps === 0 && c.due === 0 ? "nou" : c.due <= now ? "acum" : fmtDate(c.due)}</td><td style="white-space:nowrap"><button class="link" data-e="${c.id}">Editează</button> <button class="link danger" data-d="${c.id}">Șterge</button></td></tr>`).join("")}</table></div>` : `<div class="empty">Setul e gol. Adaugă carduri aici sau din explicațiile grilelor, active recall și textul manualului.</div>`}`;
  $("#add").onclick = () => modal(`<h3>Card nou</h3><form id="af2" class="grid"><label class="f">Față<textarea name="front" required></textarea></label><label class="f">Verso<textarea name="back" required></textarea></label>
    <div class="row"><button class="pri">Salvează și adaugă altul</button><button type="button" onclick="closeModal();router()">Gata</button></div></form>`, el => {
    const f = $("#af2", el); f.onsubmit = async e => { e.preventDefault(); await api("/cards", {body: {deck_id: +id, front: f.front.value, back: f.back.value}}); f.reset(); f.front.focus(); toast("Card adăugat."); }; });
  $("#ren").onclick = () => modal(`<h3>Redenumește</h3><form id="rf" class="grid"><input name="name" value="${esc(deck.name)}" required><div class="row"><button class="pri">Salvează</button></div></form>`,
    el => $("#rf", el).onsubmit = async e => { e.preventDefault(); await put(`/decks/${id}`, {name: e.target.name.value}); closeModal(); router(); });
  $("#dd").onclick = async () => { if (confirm(`Ștergi setul „${deck.name}” cu ${cards.length} carduri?`)) { await del(`/decks/${id}`); location.hash = "#/flashcards"; } };
  $$("[data-d]").forEach(b => b.onclick = async () => { await del(`/cards/${b.dataset.d}`); router(); });
  $$("[data-e]").forEach(b => b.onclick = () => { const c = cards.find(x => x.id == b.dataset.e);
    modal(`<h3>Editează cardul</h3><form id="ef" class="grid"><label class="f">Față<textarea name="front">${esc(c.front)}</textarea></label><label class="f">Verso<textarea name="back">${esc(c.back)}</textarea></label><div class="row"><button class="pri">Salvează</button></div></form>`,
      el => $("#ef", el).onsubmit = async e => { e.preventDefault(); await put(`/cards/${c.id}`, {front: e.target.front.value, back: e.target.back.value}); closeModal(); router(); }); });
}, "flashcards");
R(/^\/studiu\/(\d+)$/, async (id) => {
  let {deck, cards} = await api(`/decks/${id}/study`);
  let extra = false;
  if (!cards.length) { const r = await api(`/decks/${id}/study?all=1`); cards = r.cards; extra = true; }
  let i = 0, shown = false, done = 0;
  const draw = () => {
    if (i >= cards.length) { V().innerHTML = `<p class="small"><a href="#/flashcards">← Flashcarduri</a></p><div class="empty">Gata pentru azi: ${done} carduri repetate. <a href="#/set/${id}">Vezi setul</a></div>`; return; }
    const c = cards[i];
    V().innerHTML = `<p class="small"><a href="#/flashcards">← Flashcarduri</a></p><div class="row"><h1 style="margin:0">${esc(deck.name)}</h1><span class="sp"></span><span class="muted">${i + 1} / ${cards.length}</span></div>
      ${extra ? `<p class="small muted">Nu ai carduri scadente; repeți câteva la întâmplare.</p>` : ""}
      <div class="card fc" id="fc" tabindex="0" style="margin-top:12px"><div>${esc(c.front)}</div>${shown ? `<div class="back">${esc(c.back)}</div>` : `<div class="small muted" style="margin-top:16px">Click sau Spațiu pentru răspuns</div>`}</div>
      ${shown ? `<div class="row grades" style="margin-top:12px">${[["Din nou", "10 min"], ["Greu", ""], ["Bine", ""], ["Ușor", ""]].map((g, k) => `<button data-g="${k}" ${k === 2 ? 'class="pri"' : ""}>${g[0]}<small>${k + 1}</small></button>`).join("")}</div>` : ""}`;
    $("#fc").onclick = () => { shown = true; draw(); };
    $$("[data-g]").forEach(b => b.onclick = () => grade(+b.dataset.g));
  };
  const grade = async g => { await api(`/cards/${cards[i].id}/review`, {body: {grade: g}}); if (g === 0 && !extra) cards.push(cards[i]); i++; done++; shown = false; draw(); };
  document.onkeydown = e => { if (!location.hash.startsWith("#/studiu/") || e.target.matches("input,textarea")) return;
    if (e.key === " " && !shown) { e.preventDefault(); shown = true; draw(); } else if (shown && "1234".includes(e.key)) grade(+e.key - 1); };
  draw();
}, "flashcards");

// ---------------------------------------------------------------- notes
function noteDialog(pre = {}) {
  modal(`<h3>Notiță nouă</h3><form id="nf" class="grid"><label class="f">Titlu<input name="title" value="${esc(pre.title || "")}"></label>
    <label class="f">Text<textarea name="body" style="min-height:160px">${esc(pre.body || "")}</textarea></label>
    <label class="f">Etichete (separate prin virgulă)<input name="tags" value="${esc((pre.tags || []).join(", "))}"></label>
    <div class="row"><button class="pri">Salvează</button><button type="button" onclick="closeModal()">Renunță</button></div></form>`, el => {
    const f = $("#nf", el);
    f.onsubmit = async e => { e.preventDefault(); await api("/notes", {body: {title: f.title.value, body: f.body.value, tags: f.tags.value.split(","), ref: pre.ref || null}}); closeModal(); toast("Notiță salvată."); };
  });
}
R(/^\/notite$/, async () => {
  let {notes} = await api("/notes");
  let curId = notes[0]?.id || null, q = "", tag = "";
  const tags = () => [...new Set(notes.flatMap(n => n.tags))].sort();
  V().innerHTML = `<h1>Notițe</h1><p class="lede">Fraze cheie, idei și observații. Poți salva și direct din textul manualului: selectează textul și alege „Salvează în notițe”.</p>
  <div class="row" style="margin-bottom:12px"><input type="search" id="nq" placeholder="Caută în notițe" style="flex:1;min-width:200px"><select id="nt"></select><button class="pri" id="nn">Notiță nouă</button></div>
  <div class="notes"><div class="list" id="nl"></div><div id="ne"></div></div>`;
  const list = () => {
    $("#nt").innerHTML = `<option value="">Toate etichetele</option>` + tags().map(t => `<option ${t === tag ? "selected" : ""}>${esc(t)}</option>`).join("");
    const shown = notes.filter(n => (!q || fold(n.title + " " + n.body + " " + n.tags.join(" ")).includes(fold(q))) && (!tag || n.tags.includes(tag)));
    $("#nl").innerHTML = shown.map(n => `<div class="item ${n.id === curId ? "on" : ""}" data-id="${n.id}"><span class="t">${esc(n.title)}</span><span class="b">${esc(n.body.slice(0, 120))}</span>
      <span class="small muted">${fmtDate(n.updated)}${n.tags.length ? " · " + n.tags.map(esc).join(", ") : ""}</span></div>`).join("") || `<div class="empty">Nicio notiță.</div>`;
    $$("#nl .item").forEach(el => el.onclick = () => { curId = +el.dataset.id; list(); edit(); });
  };
  const edit = () => {
    const n = notes.find(x => x.id === curId);
    if (!n) { $("#ne").innerHTML = ""; return; }
    $("#ne").innerHTML = `<form id="nef" class="card grid"><input name="title" value="${esc(n.title)}" style="font-weight:600;font-size:16px">
      <textarea name="body" style="min-height:320px">${esc(n.body)}</textarea><input name="tags" value="${esc(n.tags.join(", "))}" placeholder="Etichete, separate prin virgulă">
      ${n.ref?.qid ? `<p class="small muted">Din grila ${esc(n.ref.qid)}</p>` : n.ref?.chapter ? `<p class="small muted">Din ${esc(n.ref.book || "")} · ${esc(n.ref.chapter)}</p>` : ""}
      <div class="row"><button class="pri">Salvează</button><button type="button" id="ncard">Fă flashcard</button><span class="sp"></span><button type="button" class="danger" id="ndel">Șterge</button><span class="small muted" id="nsaved"></span></div></form>`;
    const f = $("#nef");
    f.onsubmit = async e => { e.preventDefault(); const r = await put(`/notes/${n.id}`, {title: f.title.value, body: f.body.value, tags: f.tags.value.split(",")});
      Object.assign(n, r); notes.sort((a, b) => b.updated - a.updated); list(); $("#nsaved").textContent = "Salvat."; };
    $("#ndel").onclick = async () => { if (confirm("Ștergi notița?")) { await del(`/notes/${n.id}`); notes = notes.filter(x => x.id !== n.id); curId = notes[0]?.id; list(); edit(); } };
    $("#ncard").onclick = () => cardDialog({front: f.title.value, back: f.body.value, source: {note: n.id}});
  };
  $("#nq").oninput = e => { q = e.target.value; list(); };
  $("#nt").onchange = e => { tag = e.target.value; list(); };
  $("#nn").onclick = async () => { const r = await api("/notes", {body: {title: "Notiță nouă", body: " "}}); notes.unshift(r); curId = r.id; list(); edit(); $("#nef").title.select(); };
  list(); edit();
}, "notite");

// ---------------------------------------------------------------- own questions + community
function questionForm(q = {}) {
  const opts = q.options || ["", "", "", "", ""], corr = q.correct || [];
  return `<form id="qf" class="grid">
    <label class="f">Enunț<textarea name="question" required style="min-height:80px">${esc(q.question || "")}</textarea></label>
    ${L5.split("").map((L, i) => `<div class="row"><label class="chk" title="Corectă"><input type="checkbox" name="c" value="${L}" ${corr.includes(L) ? "checked" : ""}><b>${L}</b></label>
      <input name="o${i}" value="${esc(opts[i])}" required style="flex:1" placeholder="Varianta ${L}"></div>`).join("")}
    <p class="small muted" style="margin:0">Bifează variantele corecte: una pentru complement simplu, 2–4 pentru complement multiplu.</p>
    <label class="f">Explicație (opțional)<textarea name="explanation" style="min-height:70px">${esc(q.explanation || "")}</textarea></label>
    <div class="row"><label class="f" style="flex:1">Capitol${chapterSelect("cid", q.cid, {empty: "Fără capitol"})}</label>
      <label class="f">Vizibilitate<select name="visibility"><option value="private">Privată, doar pentru mine</option><option value="shared" ${q.visibility === "shared" ? "selected" : ""}>Publică, în comunitate</option></select></label></div>
    <div class="row"><button class="pri">Salvează</button><button type="button" onclick="closeModal()">Renunță</button></div></form>`;
}
function wireQuestionForm(el, q) {
  const f = $("#qf", el);
  f.onsubmit = async e => {
    e.preventDefault();
    const body = {question: f.question.value, options: [0, 1, 2, 3, 4].map(i => f["o" + i].value), correct: $$("input[name=c]:checked", f).map(x => x.value),
      explanation: f.explanation.value, cid: f.cid.value, visibility: f.visibility.value};
    if (q?.qid) await put(`/myquestions/${q.qid.slice(2)}`, body); else await api("/myquestions", {body});
    closeModal(); toast("Grilă salvată."); await catalog(true); router();
  };
}
function uqCard(q, mine) {
  return `<div class="card qrev"><div class="head">${q.visibility === "shared" ? `<span class="pill acc">publică</span>` : `<span class="pill">privată</span>`}
    <span class="pill">${q.correct.length === 1 ? "CS" : "CM"}</span>${esc(q.chapter || "fără capitol")}${q.author ? ` · de ${esc(q.author)}` : ""}<span class="sp"></span>
    ${mine ? `<button class="link" data-ed="${q.qid}">Editează</button><button class="link danger" data-dl="${q.qid}">Șterge</button>` : ""}</div>
    <div class="q">${esc(q.question)}</div>${q.options.map((o, i) => `<div class="opt locked ${q.correct.includes(L5[i]) ? "missed" : ""}"><span class="L">${L5[i]}</span><span>${esc(o)}</span>
    ${q.correct.includes(L5[i]) ? `<span class="tag pill good">corect</span>` : ""}</div>`).join("")}${q.explanation ? `<div class="expl">${esc(q.explanation)}</div>` : ""}</div>`;
}
R(/^\/grilele-mele$/, async () => {
  const {questions} = await api("/myquestions");
  V().innerHTML = `<h1>Grilele mele</h1><p class="lede">Formulează propriile grile. Cele private le vezi doar tu; cele publice apar în Comunitate pentru ceilalți utilizatori. Le poți include în simulări.</p>
    <div class="row" style="margin-bottom:12px"><button class="pri" id="nq">Grilă nouă</button>${questions.length ? `<a class="btn" href="javascript:void 0" id="tq">Test din grilele mele</a>` : ""}</div>
    ${questions.map(q => uqCard(q, true)).join("") || `<div class="empty">Nu ai încă grile proprii.</div>`}`;
  $("#nq").onclick = () => modal(`<h3>Grilă nouă</h3>${questionForm()}`, el => wireQuestionForm(el));
  if ($("#tq")) $("#tq").onclick = async () => { const t = await api("/tests", {body: {mode: "practice", n: 1000, live: true, sources: {bank: false, mine: true}, title: "Grilele mele"}}); location.hash = `#/test/${t.id}`; };
  $$("[data-ed]").forEach(b => b.onclick = () => { const q = questions.find(x => x.qid === b.dataset.ed); modal(`<h3>Editează grila</h3>${questionForm(q)}`, el => wireQuestionForm(el, q)); });
  $$("[data-dl]").forEach(b => b.onclick = async () => { if (confirm("Ștergi grila?")) { await del(`/myquestions/${b.dataset.dl.slice(2)}`); await catalog(true); router(); } });
}, "grilele-mele");
R(/^\/comunitate$/, async () => {
  const {questions} = await api("/community");
  const others = questions.filter(q => !q.mine);
  V().innerHTML = `<h1>Comunitate</h1><p class="lede">Grilele publicate de utilizatorii acestui server. ${others.length} de la alții, ${questions.length - others.length} de la tine.</p>
    ${others.length ? `<div class="row" style="margin-bottom:12px"><button class="pri" id="tq">Test din grilele comunității</button></div>` : ""}
    ${questions.map(q => uqCard(q, q.mine)).join("") || `<div class="empty">Nicio grilă publică încă. Publică una din „Grilele mele”.</div>`}`;
  if ($("#tq")) $("#tq").onclick = async () => { const t = await api("/tests", {body: {mode: "practice", n: 1000, live: true, sources: {bank: false, community: true}, title: "Grile din comunitate"}}); location.hash = `#/test/${t.id}`; };
  $$("[data-ed]").forEach(b => b.onclick = () => { const q = questions.find(x => x.qid === b.dataset.ed); modal(`<h3>Editează grila</h3>${questionForm(q)}`, el => wireQuestionForm(el, q)); });
  $$("[data-dl]").forEach(b => b.onclick = async () => { if (confirm("Ștergi grila?")) { await del(`/myquestions/${b.dataset.dl.slice(2)}`); await catalog(true); router(); } });
}, "comunitate");

// ---------------------------------------------------------------- save selected text
let selText = "";
function hideSel() { $("#selpop").hidden = true; }
document.addEventListener("mouseup", e => {
  if (e.target.closest("#selpop")) return;
  setTimeout(() => {
    const s = getSelection(), t = s.toString().trim();
    const host = s.anchorNode && (s.anchorNode.nodeType === 1 ? s.anchorNode : s.anchorNode.parentElement)?.closest(".selectable, .src, .para");
    if (!t || t.length < 3 || !host) return hideSel();
    selText = t;
    const pidEl = host.closest("[data-pid]") || s.anchorNode.parentElement?.closest("[data-pid]");
    S.selPid = pidEl?.dataset.pid;
    const r = s.getRangeAt(0).getBoundingClientRect(), p = $("#selpop");
    p.style.left = Math.max(8, r.left + scrollX) + "px"; p.style.top = (r.top + scrollY - 44) + "px"; p.hidden = false;
  }, 0);
});
$("#selpop").onclick = e => {
  const a = e.target.dataset.act; hideSel(); if (!a) return;
  const ref = Object.assign({}, S.selRef || {}, S.selPid ? {pid: S.selPid} : {});
  const tagc = ref.chapter ? [ref.chapter] : [];
  if (a === "note") noteDialog({title: selText.slice(0, 80), body: selText + (ref.chapter ? `\n\n— ${ref.book || ""}, ${ref.chapter}` : ""), tags: tagc, ref});
  else cardDialog({front: "", back: selText, source: ref});
};

start();
