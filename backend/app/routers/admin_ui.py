"""Admin Question Error Triage UI (/admin/reports) for fast physician QA & continuous Qbank improvement."""
from fastapi import APIRouter, Depends, Request
from fastapi.responses import HTMLResponse
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..db import get_db
from ..models import QuestionReport, User
from ..security import get_admin_user

router = APIRouter(tags=["admin"])

ADMIN_HTML = """<!DOCTYPE html>
<html lang="ro">
<head>
<meta charset="utf-8">
<title>genMed · Admin Triage Rapoarte</title>
<meta name="viewport" content="width=device-width, initial-scale=1">
<style>
  body { font-family: -apple-system, BlinkMacSystemFont, system-ui, sans-serif; background: #F7F5F0; color: #1C2321; margin: 0; padding: 24px; }
  .wrap { max-width: 960px; margin: 0 auto; }
  h1 { color: #1F6E68; margin: 0 0 8px; }
  .bar { display: flex; gap: 10px; align-items: center; flex-wrap: wrap; margin: 16px 0; }
  .card { background: #fff; border: 1px solid #E2DFD7; border-radius: 12px; padding: 14px 16px; margin-bottom: 10px; }
  .pill { display: inline-block; padding: 2px 9px; border-radius: 999px; font-size: 12px; font-weight: 600; background: #F1EEE7; }
  .pill.open { background: #FBE9E7; color: #B3261E; }
  .pill.fixed { background: #E6F2E6; color: #2E7D32; }
  button, select { padding: 7px 12px; border-radius: 8px; border: 1px solid #E2DFD7; background: #fff; cursor: pointer; font-size: 14px; }
  button.ok { background: #1F6E68; color: #fff; border-color: #1F6E68; }
  .meta { color: #5A6461; font-size: 13px; margin: 4px 0 8px; }
  .note { margin: 6px 0 10px; white-space: pre-wrap; }
</style>
</head>
<body>
<div class="wrap">
  <h1>genMed · Triage Rapoarte Grile</h1>
  <div class="meta">Autentifică-te cu un cont de administrator în <code>/genmed/#/cont</code> apoi reîncarcă această pagină.</div>
  <div class="bar">
    <select id="status">
      <option value="open">Deschise (open)</option>
      <option value="fixed">Corectate (fixed)</option>
      <option value="dismissed">Respinse (dismissed)</option>
    </select>
    <button onclick="load()">Reîncarcă</button>
    <span id="summary" class="meta"></span>
  </div>
  <div id="list"></div>
</div>
<script>
async function load() {
  const st = document.getElementById('status').value;
  const list = document.getElementById('list');
  const sum = document.getElementById('summary');
  list.innerHTML = 'Se încarcă…';
  const r = await fetch('/api/v1/admin/reports?status=' + encodeURIComponent(st), { credentials: 'same-origin' });
  if (!r.ok) { list.innerHTML = '<div class="card">Acces refuzat (HTTP ' + r.status + '). Autentifică-te ca admin.</div>'; return; }
  const data = await r.json();
  sum.textContent = data.reports.length + ' rapoarte';
  if (!data.reports.length) { list.innerHTML = '<div class="card">Niciun raport în această stare.</div>'; return; }
  list.innerHTML = data.reports.map(x => `
    <div class="card">
      <div><strong>${x.qid}</strong> <span class="pill ${x.status}">${x.status}</span> <span class="pill">${x.reason}</span></div>
      <div class="meta">Capitol: ${x.chapter || '–'} · Pagina: ${x.page ?? '–'} · ${new Date(x.created_at * 1000).toLocaleString('ro-RO')}</div>
      <div class="note">${(x.note || '(fără detalii)').replace(/</g, '&lt;')}</div>
      <div style="display:flex;gap:8px">
        <button class="ok" onclick="setStatus(${x.id}, 'fixed')">Marchează corectat ✓</button>
        <button onclick="setStatus(${x.id}, 'dismissed')">Respinge</button>
      </div>
    </div>
  `).join('');
}
async function setStatus(id, status) {
  await fetch('/api/v1/admin/reports/' + id, {
    method: 'PATCH', credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ status }),
  });
  load();
}
document.getElementById('status').addEventListener('change', load);
load();
</script>
</body>
</html>"""


@router.get("/admin/reports", response_class=HTMLResponse)
def admin_reports_page(_request: Request):
    return HTMLResponse(content=ADMIN_HTML)


@router.get("/api/v1/admin/stats")
def admin_report_stats(_admin: User = Depends(get_admin_user), db: Session = Depends(get_db)):
    rows = db.execute(select(QuestionReport.status, func.count(QuestionReport.id)).group_by(QuestionReport.status)).all()
    return {"reports_by_status": {st: n for st, n in rows}}
