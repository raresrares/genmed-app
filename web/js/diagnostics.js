// Persistent logging and error capture without third parties: a capped log in localStorage that the student
// can download from Setări › Diagnostic. Nothing is sent anywhere. Mirrors Services/Diagnostics.swift.

const KEY = "genmed.log";
const MAX_LINES = 800;

function read() {
  try { return JSON.parse(localStorage.getItem(KEY) || "[]"); } catch { return []; }
}

export function log(category, level, message) {
  const line = `${new Date().toISOString()} ${level.toUpperCase()} [${category}] ${message}`;
  (level === "error" || level === "fault" ? console.error : console.info)(line);
  try {
    const lines = read();
    lines.push(line);
    localStorage.setItem(KEY, JSON.stringify(lines.slice(-MAX_LINES)));
  } catch {
    // Storage full or disabled: the console line above is all we can do.
  }
}

export const logLines = () => read();

export const errorLines = () => read().filter((l) => / (ERROR|FAULT) /.test(l));

export function clearLog() {
  try { localStorage.removeItem(KEY); } catch { /* ignore */ }
}

/** Captures uncaught errors and rejected promises (the browser's equivalent of crash reports). */
export function startDiagnostics(version) {
  window.addEventListener("error", (e) => {
    log("app", "fault", `Uncaught ${e.message} at ${e.filename}:${e.lineno}:${e.colno}${e.error?.stack ? " | " + e.error.stack.split("\n").slice(0, 6).join(" | ") : ""}`);
  });
  window.addEventListener("unhandledrejection", (e) => {
    const r = e.reason;
    log("app", "fault", `Unhandled rejection: ${r?.message ?? r}${r?.stack ? " | " + r.stack.split("\n").slice(0, 6).join(" | ") : ""}`);
  });
  log("app", "info", `Launch web ${version} (${navigator.userAgent})`);
}
