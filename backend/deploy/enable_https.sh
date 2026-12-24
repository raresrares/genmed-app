#!/usr/bin/env bash
# Activates automatic Let's Encrypt HTTPS on gandalf once DNS A-records and router ports 80/443 are ready.
# Usage: bash ~/genmed-prod/backend/deploy/enable_https.sh [domain] [api_domain]
set -euo pipefail

DOMAIN="${1:-genmed.ro}"
API_DOMAIN="${2:-api.${DOMAIN}}"
ENV_FILE="${HOME}/genmed-prod/backend/.env"

PUB_IP=$(curl -4 -sf --max-time 5 ifconfig.me)
DNS_IP=$(getent ahostsv4 "$DOMAIN" | awk '{print $1; exit}' || true)
API_IP=$(getent ahostsv4 "$API_DOMAIN" | awk '{print $1; exit}' || true)

echo "Pi public IP : ${PUB_IP}"
echo "${DOMAIN} DNS : ${DNS_IP:-<not resolved>}"
echo "${API_DOMAIN} DNS : ${API_IP:-<not resolved>}"

if [ "${FORCE:-0}" != "1" ]; then
  if [ "$DNS_IP" != "$PUB_IP" ] || [ "$API_IP" != "$PUB_IP" ]; then
    echo "ERROR: Point A records for ${DOMAIN} and ${API_DOMAIN} to ${PUB_IP} first (or run FORCE=1 $0)."
    exit 1
  fi
fi

python3 - "$ENV_FILE" "$DOMAIN" "$API_DOMAIN" <<'PY'
import sys, pathlib
p = pathlib.Path(sys.argv[1])
dom, api_dom = sys.argv[2], sys.argv[3]
lines = p.read_text().splitlines()
updates = {
    "GENMED_SITE_ADDRESS": f"{dom}, {api_dom}",
    "COOKIE_SECURE": "true",
    "PUBLIC_BASE_URL": f"https://{dom}",
    "CORS_ORIGINS": f"https://{dom},https://{api_dom},http://100.69.14.55,http://gandalf.tail4a9503.ts.net",
}
seen = set()
out = []
for ln in lines:
    k = ln.split("=", 1)[0]
    if k in updates:
        out.append(f"{k}={updates[k]}")
        seen.add(k)
    else:
        out.append(ln)
for k, v in updates.items():
    if k not in seen:
        out.append(f"{k}={v}")
p.write_text("\n".join(out) + "\n")
PY
chmod 600 "$ENV_FILE"

cd "${HOME}/genmed-prod/backend"
sudo docker-compose up -d
sleep 5
echo "Verifying HTTPS on https://${DOMAIN}/health ..."
curl -sf "https://${DOMAIN}/health" && echo ""
echo "HTTPS LIVE for ${DOMAIN} and ${API_DOMAIN}!"
