// Settings, community account, backup and diagnostics. Mirrors Features/Settings/SettingsView.swift.
import { h, redraw, group, cell, stepperCell, button, segmented, dialog, download, logo, toast } from "../ui.js";
import { icon } from "../icons.js";
import { count, dayKey, shortDate, exportAnkiTSV, CANDIDATE_STAGES } from "../domain.js";
import { readProfile } from "./profile.js";
import { exportBackup, parseBackup, backupToRecords } from "../backup.js";
import { api } from "../community.js";
import { log, logLines, errorLines, clearLog } from "../diagnostics.js";
import { VERSION } from "../app.js";

export function settingsView(ctx) {
  const { content, community } = ctx;
  const body = h("div");
  const line = (iconName, text, muted = true) => h("div", { class: `cell ${muted ? "secondary" : ""}` }, h("span", { class: "ic" }, icon(iconName, 22)), h("div", { class: "grow", text }));

  function draw() {
    const ai = community.serverAI;
    const profile = readProfile(ctx.data);
    const goal = profile.dailyGoal;
    const stageLbl = CANDIDATE_STAGES[profile.stage]?.label ?? "Recapitulare";
    const profileDetail = profile.coveredChapters.length ? `${stageLbl} · ${profile.coveredChapters.length} cap.` : stageLbl;
    const tierLabel = community.entitlement?.tier && community.entitlement.tier !== "free" ? `Pro (${community.entitlement.tier})` : "Free";
    redraw(body,
      group("Profil de candidat", [
        cell({ href: "#/profil", iconName: "user", title: "Etapă & capitole parcurse", detail: profileDetail }),
        stepperCell(`Obiectiv zilnic: ${goal} grile / zi`, goal, 10, 300, 10, async (v) => {
          await ctx.data.setKV("study.dailyGoal", v);
          draw();
        }),
      ], "Personalizează ecranul Acasă și pre-filtrează testele pe capitolele tale."),
      group("Cont, Sync & Abonament", [
        cell({ href: "#/cont", iconName: "people", title: "Cont & Cloud Sync", detail: community.user ? `${community.user.name} · ${tierLabel}` : "neconectat" }),
        cell({ href: "#/abonament", iconName: "sparkles", title: "Abonament genMed Pro", detail: tierLabel === "Free" ? "Season Pass" : "Activ", role: tierLabel === "Free" ? "accent" : null }),
      ]),
      group("Avertisment și surse", [
        cell({ href: "#/avertisment", iconName: "crossCase", title: "Avertisment medical" }),
        cell({ href: "#/surse", iconName: "books", title: "Referințe și surse" }),
        cell({ href: "#/confidentialitate", iconName: "hand", title: "Confidențialitate" }),
      ]),
      group("Evaluare la active recall", [
        line("checkCircle", "Verificarea offline pe cuvinte cheie funcționează mereu în browser.", false),
        community.signedIn ? (ai?.available ? line("server", `Verificare AI pe server activă (${ai.model ?? "vLLM"}).`, false) : line("server", "Nu există un model AI pornit pe server.")) : null,
      ]),
      group("Datele mele", cell({ href: "#/date", iconName: "drive", title: "Copie de siguranță și ștergere" })),
      group("Diagnostic", cell({ href: "#/diagnostic", iconName: "stethoscope", title: "Jurnal și erori" })),
      group(null, [
        h("div", { class: "cell", style: { gap: "14px" } }, logo(44), h("div", {}, h("div", { class: "headline", text: "genMed" }), h("div", { class: "footnote", text: "Pregătire pentru rezidențiat" }))),
        cell({ title: "Versiune", detail: `${VERSION} (web)` }), cell({ title: "Conținut", detail: content.index?.version ?? "–" }),
      ]));
  }

  draw();
  return { title: "Setări", large: true, tab: "setari", el: body, onLeave: community.onChange(draw) };
}

// ---------------------------------------------------------------- account

export function accountView(ctx) {
  const { community } = ctx;
  const serverBox = h("div"), accountBox = h("div");
  let health = null, checking = false, registering = false, busy = false, message = null;

  async function checkServer() {
    checking = true;
    drawServer();
    try {
      const r = await api("GET", "/health");
      health = `Serverul răspunde (${r.status}${r.questions != null ? `, ${count(r.questions, "grilă", "grile")}` : ""}).`;
    } catch (e) {
      health = e.message;
    }
    checking = false;
    drawServer();
  }

  function drawServer() {
    redraw(serverBox, group("Server", [
      cell({ title: "Adresă", detail: location.origin }),
      cell({ onClick: checking ? null : checkServer, title: checking ? "Se verifică…" : "Verifică serverul", role: "accent" }),
      health ? h("div", { class: "cell footnote", role: "status", text: health }) : null,
    ], "Contul este pe serverul de pe care ai deschis genMed, nu la terți."));
  }

  // The form is built once, so typing is never interrupted by a redraw.
  const name = h("input", { type: "text", placeholder: "Nume de utilizator (sau email la autentificare)", "aria-label": "Nume de utilizator", autocomplete: "username", autocapitalize: "none", spellcheck: "false", maxlength: "120", on: { input: () => update() } });
  const email = h("input", { type: "email", placeholder: "Email (recomandat pentru recuperare parolă)", "aria-label": "Email", autocomplete: "email", autocapitalize: "none", spellcheck: "false", maxlength: "160", on: { input: () => update() } });
  const emailCell = h("div", { class: "cell" }, email);
  const password = h("input", { type: "password", placeholder: "Parolă", "aria-label": "Parolă", on: { input: () => update() } });
  const submit = h("button", { type: "submit", class: "btn primary" });
  const error = h("p", { class: "err", role: "alert", style: { margin: "8px 16px 0" } });
  const mode = h("div", { class: "cell" }), hint = h("span");
  const minLength = () => (registering ? 8 : 1);
  const ready = () => !busy && !!name.value.trim() && password.value.length >= minLength();

  // Password reset inline panel
  let showForgot = false, resetStep = "request", resetStatus = null, resetBusy = false;
  const resetEmail = h("input", { type: "email", placeholder: "Adresa de email a contului", "aria-label": "Email pentru resetare" });
  const resetToken = h("input", { type: "text", placeholder: "Codul de resetare primit", "aria-label": "Cod de resetare" });
  const resetPass = h("input", { type: "password", placeholder: "Parola nouă (min. 8 caractere)", "aria-label": "Parola nouă" });
  const forgotWrap = h("div");

  function drawForgot() {
    if (!showForgot || registering) { redraw(forgotWrap); return; }
    const sendCode = async () => {
      if (!resetEmail.value.trim() || resetBusy) return;
      resetBusy = true; resetStatus = null; drawForgot();
      try {
        const r = await community.forgotPassword(resetEmail.value.trim());
        resetStep = "confirm";
        if (r.dev_reset_token) resetToken.value = r.dev_reset_token;
        resetStatus = "Dacă există un cont cu acest email, am generat codul de resetare. Introdu-l mai jos alături de parola nouă.";
      } catch (e) {
        resetStatus = e.message;
      } finally {
        resetBusy = false; drawForgot();
      }
    };
    const confirmReset = async () => {
      if (!resetToken.value.trim() || resetPass.value.length < 8 || resetBusy) return;
      resetBusy = true; resetStatus = null; drawForgot();
      try {
        await community.resetPassword(resetToken.value.trim(), resetPass.value);
        resetStatus = "Parola a fost schimbată! Te poți autentifica acum cu parola nouă.";
        resetToken.value = ""; resetPass.value = ""; resetStep = "request";
      } catch (e) {
        resetStatus = e.message;
      } finally {
        resetBusy = false; drawForgot();
      }
    };
    redraw(forgotWrap, group("Resetare parolă", [
      h("div", { class: "cell" }, resetEmail),
      cell({ onClick: sendCode, title: resetBusy ? "Se trimite…" : "Trimite cod de resetare", role: "accent" }),
      resetStep === "confirm" ? h("div", { class: "cell" }, resetToken) : null,
      resetStep === "confirm" ? h("div", { class: "cell" }, resetPass) : null,
      resetStep === "confirm" ? cell({ onClick: confirmReset, title: resetBusy ? "Se salvează…" : "Setează parola nouă", role: "accent" }) : null,
      resetStatus ? h("div", { class: "cell footnote", role: "status", text: resetStatus }) : null,
    ]));
  }

  const forgotBtn = h("button", {
    type: "button",
    class: "linkbtn",
    style: { margin: "10px 16px 0", fontSize: "14px" },
    text: "Ai uitat parola?",
    on: { click: () => { showForgot = !showForgot; resetStatus = null; drawForgot(); } },
  });

  function update() {
    redraw(mode, h("div", { class: "grow" }, segmented([{ value: false, label: "Am cont" }, { value: true, label: "Cont nou" }], registering, (v) => { registering = v; message = null; if (v) showForgot = false; update(); drawForgot(); }, "Tip de cont")));
    emailCell.hidden = !registering;
    forgotBtn.hidden = registering;
    password.setAttribute("autocomplete", registering ? "new-password" : "current-password");
    submit.textContent = busy ? "Se conectează…" : registering ? "Creează contul" : "Conectează-te";
    submit.disabled = !ready();
    error.textContent = message ?? "";
    hint.textContent = registering
      ? "Parola trebuie să aibă cel puțin 8 caractere. Adresa de email îți permite recuperarea parolei și sincronizarea Web ↔ iOS."
      : "Autentifică-te pentru Cloud Sync Web ↔ iOS, UAsk AI și abonamentul genMed Pro.";
  }

  const form = h("form", { on: { submit: async (e) => {
    e.preventDefault();
    if (!ready()) return;
    busy = true; message = null;
    update();
    try {
      await community.signIn(name.value.trim(), password.value, registering, registering ? email.value.trim() : null);
      password.value = "";
    } catch (err) {
      message = err.message;
    }
    busy = false;
    update();
    drawAccount();
  } } }, group("Cont", [mode, h("div", { class: "cell" }, name), emailCell, h("div", { class: "cell" }, password)], hint), error, h("div", { style: { marginTop: "14px" } }, submit), forgotBtn, forgotWrap);

  let shown = null;
  function drawAccount() {
    if (!community.signedIn) {
      if (shown !== form) { accountBox.replaceChildren(form); shown = form; }
      return;
    }
    shown = null;
    redraw(accountBox, group("Cont", [
      cell({ title: "Utilizator", detail: community.user.name }),
      community.user.email ? cell({ title: "Email", detail: community.user.email }) : null,
      community.lastSync ? cell({ title: "Ultima sincronizare", detail: shortDate(community.lastSync) }) : null,
      community.lastError ? h("div", { class: "cell warnline", text: community.lastError }) : null,
      cell({ onClick: async () => {
        try { await community.syncCloudProgress(); toast("Progres sincronizat în cloud ✓"); drawAccount(); }
        catch (e) { toast(e.message); }
      }, title: "Sincronizează progresul în cloud (Web ↔ iOS)", role: "accent" }),
      cell({ href: "#/abonament", title: "Plan activ", detail: community.entitlement?.tier === "free" ? "Free → Upgrade Pro" : `genMed Pro (${community.entitlement?.tier})` }),
      cell({ onClick: () => community.signOut(), title: "Deconectează-te", role: "destructive" }),
      cell({ onClick: () => dialog({
        title: "Ștergi definitiv contul?",
        message: "Contul tău și toate datele sincronizate de pe server vor fi șterse ireversibil (conform GDPR / Apple 5.1.1).",
        actions: [{ label: "Șterge contul definitiv", role: "destructive", onClick: async () => {
          try { await api("DELETE", "/api/account", {}); await community.signOut(); toast("Contul a fost șters definitiv."); drawAccount(); }
          catch (e) { toast(e.message); }
        } }, { label: "Anulează", role: "cancel" }],
      }), title: "Șterge contul definitiv", role: "destructive" }),
    ]));
  }

  drawServer();
  update();
  drawForgot();
  drawAccount();
  return { title: "Cont & Cloud Sync", tab: "setari", el: h("div", {}, serverBox, accountBox), onLeave: community.onChange(drawAccount) };
}

// ---------------------------------------------------------------- backup, restore, reset

const COLLECTIONS = ["tests", "answers", "notes", "questions", "decks", "cards", "recall", "cloze", "events"];

export function dataView(ctx) {
  const { data, content } = ctx;
  const status = h("p", { class: "footnote", role: "status", style: { margin: "12px 16px 0" } });
  const say = (text) => { status.textContent = text; };

  const exportData = () => {
    try {
      const text = exportBackup(Object.fromEntries(COLLECTIONS.map((s) => [s, data.all(s)])), content.index?.version);
      download(`genMed-${dayKey(Date.now())}.json`, text);
      say("Copia de siguranță a fost descărcată.");
    } catch (e) {
      log("data", "error", `Export failed: ${e.message}`);
      say(`Exportul a eșuat: ${e.message}`);
    }
  };

  const restore = async (records) => {
    try {
      await data.replaceAll(records);
      log("data", "info", `Restored backup: ${records.tests.length} tests, ${records.notes.length} notes`);
      say("Datele au fost restaurate.");
    } catch (e) {
      log("data", "error", `Restore failed: ${e?.message ?? e}`);
      say(`Restaurarea a eșuat; datele actuale nu au fost modificate. ${e?.message ?? ""}`);
    }
  };

  const file = h("input", { type: "file", accept: ".json,application/json", hidden: true, on: { change: async () => {
    const chosen = file.files[0];
    file.value = ""; // choosing the same file again must fire "change"
    if (!chosen) return;
    let parsed, records;
    try {
      parsed = parseBackup(await chosen.text());
      records = backupToRecords(parsed); // reads every date before anything is replaced
    } catch (e) {
      say(e.message);
      return;
    }
    dialog({ title: "Înlocuiești datele actuale?",
      message: `Copia din ${shortDate(Date.parse(parsed.exportedAt))}: ${count(records.tests.length, "test", "teste")}, ${count(records.notes.length, "notiță", "notițe")}, ${count(records.cards.length, "card", "carduri")}. Datele actuale vor fi înlocuite.`,
      actions: [{ label: "Restaurează", role: "destructive", onClick: () => restore(records) }, { label: "Anulează", role: "cancel" }] });
  } } });

  const reset = () => dialog({ title: "Ștergi tot progresul?",
    message: "Testele, notițele, flashcardurile și grilele tale vor fi șterse din acest browser. Acțiunea nu poate fi anulată; exportă întâi o copie dacă vrei să le păstrezi.",
    actions: [{ label: "Șterge definitiv", role: "destructive", onClick: async () => {
      try { await data.replaceAll(Object.fromEntries(COLLECTIONS.map((s) => [s, []]))); say("Progresul a fost șters."); } catch (e) { say(`Ștergerea a eșuat: ${e?.message ?? e}`); }
    } }, { label: "Anulează", role: "cancel" }] });

  return {
    title: "Datele mele", tab: "setari",
    el: h("div", {},
      group("Export", [
        cell({ onClick: exportData, iconName: "download", title: "Descarcă copia de siguranță (JSON)" }),
        cell({ onClick: () => {
          const cards = data.all("cards");
          if (!cards.length) { say("Nu ai încă flashcarduri de exportat."); return; }
          download(`genMed-Anki-${dayKey(Date.now())}.tsv`, exportAnkiTSV(cards, "genMed"), "text/tab-separated-values");
          say(`Exportate ${cards.length} flashcarduri în format Anki (.tsv).`);
        }, iconName: "download", title: "Exportă flashcarduri pentru Anki (.tsv)" }),
      ],
        "Copia JSON se deschide și în aplicația genMed pentru iPhone și iPad. Fișierul .tsv se importă direct în Anki (File › Import)."),
      group("Restaurare", cell({ onClick: () => file.click(), iconName: "upload", title: "Restaurează dintr-un fișier…" }),
        "Înlocuiește toate datele din acest browser cu cele din fișier, făcut aici sau în aplicația iOS. Grilele partajate revin ca private."),
      group("Ștergere", cell({ onClick: reset, iconName: "trash", title: "Șterge tot progresul", role: "destructive" }),
        "Datele există doar în acest browser. Dacă ștergi datele de navigare sau folosești alt browser, le recuperezi numai dintr-o copie de siguranță."),
      file, status),
  };
}

// ---------------------------------------------------------------- diagnostics

export function diagnosticsView(ctx) {
  const body = h("div");
  function draw() {
    const lines = logLines(), errors = errorLines();
    redraw(body,
      group("Jurnal", [
        cell({ onClick: () => download(`genMed-jurnal-${dayKey(Date.now())}.txt`, logLines().join("\n"), "text/plain"), iconName: "download", title: "Descarcă jurnalul", detail: count(lines.length, "linie", "linii") }),
        cell({ onClick: () => { clearLog(); toast("Jurnalul a fost șters."); draw(); }, iconName: "trash", title: "Șterge jurnalul", role: "destructive" }),
      ], "Jurnalul rămâne în acest browser. Nimic nu este trimis automat: îl descarci și îl partajezi tu, dacă vrei, cu cine întreține aplicația."),
      group(`Erori (${errors.length})`, errors.length ? errors.slice(-30).reverse().map((l) => h("div", { class: "cell logline", text: l })) : h("div", { class: "cell secondary", text: "Nicio eroare." })));
  }
  draw();
  return { title: "Diagnostic", tab: "setari", el: body };
}
