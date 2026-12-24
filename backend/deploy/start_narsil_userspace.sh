#!/usr/bin/env bash
# Userspace deployment on narsil (no sudo/Docker required).
set -euo pipefail

cd ~/genmed-prod/backend
if [ ! -x .venv/bin/pip ]; then
  rm -rf .venv
  python3 -m venv --without-pip .venv
  curl -sS https://bootstrap.pypa.io/get-pip.py | .venv/bin/python -q
fi
.venv/bin/pip install -q -r requirements.txt

if [ ! -f .env ]; then
  SECRET=$(.venv/bin/python -c "import secrets; print(secrets.token_hex(32))")
  cat > .env <<ENV
ENV=production
JWT_SECRET=${SECRET}
DATABASE_URL=sqlite:////home/rares/genmed-prod/backend/genmed_prod.db
REDIS_URL=
WEB_DIR=/home/rares/genmed-prod/web
CONTENT_DIR=/home/rares/genmed-prod/content-v2
TRUST_PROXY=true
COOKIE_SECURE=false
EXAM_DATE=2027-11-14
LLM_URL=http://127.0.0.1:8000/v1
ENV
fi

pkill -f "uvicorn app.main:app" 2>/dev/null || true
sleep 1
.venv/bin/python -c "from app.db import init_db; init_db()"
nohup .venv/bin/uvicorn app.main:app --host 0.0.0.0 --port 8790 --workers 2 --proxy-headers --forwarded-allow-ips='*' > ~/genmed-prod/uvicorn.log 2>&1 < /dev/null &
sleep 4
curl -sf http://127.0.0.1:8790/health && echo ""
curl -s -o /dev/null -w "genmed_status=%{http_code}\n" http://127.0.0.1:8790/genmed/
curl -s -o /dev/null -w "paragraphs_status=%{http_code}\n" http://127.0.0.1:8790/api/paragraphs
curl -s -o /dev/null -w "admin_reports_status=%{http_code}\n" http://127.0.0.1:8790/admin/reports
