#!/usr/bin/env bash
# Harvest scaled_extra.jsonl from fep.grid.pub.ro, rebuild Content v2, run Legal-Scrub CI gate,
# verify Web & Backend tests, and sync updated Content v2 to Raspberry Pi (gandalf) and narsil.
set -euo pipefail

SPRINTS="/Users/rares/main/residency/sprints"
PY="/opt/homebrew/bin/python3"
NODE="/opt/homebrew/bin/node"

echo "== 1. Harvesting scaled_extra.jsonl from fep.grid.pub.ro =="
scp -q fep:~/genmed-scale/scaled_extra.jsonl "$SPRINTS/factory/scaled_extra.jsonl"
wc -l "$SPRINTS/factory/scaled_extra.jsonl"

echo "== 2. Rebuilding Content Format v2 (web + iOS resources) =="
"$PY" "$SPRINTS/factory/build_content_v2.py"

echo "== 3. Running Legal-Scrub CI Gate (0 verbatim spans allowed) =="
"$PY" "$SPRINTS/factory/check_legal_scrub.py"

echo "== 4. Running Web & Backend test suites =="
"$NODE" --test "$SPRINTS/web/tests/"*.test.mjs
(cd "$SPRINTS/backend" && .venv/bin/python -m pytest -v tests/test_backend.py)

echo "== 5. Deploying updated Content v2 to Raspberry Pi (gandalf) =="
rsync -az --delete -e 'ssh -p 49385' "$SPRINTS/content-v2/" rares@100.69.14.55:~/genmed-prod/content-v2/
ssh -p 49385 rares@100.69.14.55 'cd ~/genmed-prod/backend && sudo docker-compose restart api'

echo "== 6. Deploying updated Content v2 to narsil =="
rsync -az --delete "$SPRINTS/content-v2/" narsil:~/genmed-prod/content-v2/
ssh narsil bash /home/rares/genmed-prod/backend/deploy/start_narsil_userspace.sh

echo "== 7. Verifying live /health on Raspberry Pi =="
sleep 4
curl -sf http://100.69.14.55/health && echo ""
echo "HARVEST_AND_DEPLOY_COMPLETE"
