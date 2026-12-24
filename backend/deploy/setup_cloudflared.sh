#!/usr/bin/env bash
# Zero-port-forward public HTTPS setup for genMed on Raspberry Pi (gandalf) using Cloudflare Tunnel.
# Usage:
#   1. In Cloudflare Zero Trust Dashboard -> Networks -> Tunnels -> Create Tunnel ("genmed-pi")
#   2. Add Public Hostname: genmed.ro -> Service: http://127.0.0.1:80
#      (Optional) api.genmed.ro -> Service: http://127.0.0.1:80
#   3. Copy the Tunnel Token and run on gandalf:
#      CLOUDFLARE_TUNNEL_TOKEN="eyJ..." bash ~/genmed-prod/backend/deploy/setup_cloudflared.sh
#   4. Also set COOKIE_SECURE=true and PUBLIC_BASE_URL=https://genmed.ro in ~/genmed-prod/backend/.env
#      and run: cd ~/genmed-prod/backend && sudo docker-compose up -d
set -euo pipefail

TOKEN="${CLOUDFLARE_TUNNEL_TOKEN:-${1:-}}"
if [ -z "$TOKEN" ]; then
  echo "Usage: CLOUDFLARE_TUNNEL_TOKEN=<token> bash $0" >&2
  exit 1
fi

ARCH="$(dpkg --print-architecture)"
if ! command -v cloudflared >/dev/null 2>&1; then
  echo "Installing cloudflared for Debian ${ARCH}..."
  DEB_URL="https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-linux-${ARCH}.deb"
  TMP_DEB="/tmp/cloudflared-${ARCH}.deb"
  curl -fsSL "$DEB_URL" -o "$TMP_DEB"
  sudo dpkg -i "$TMP_DEB"
  rm -f "$TMP_DEB"
fi

echo "Registering cloudflared systemd service..."
sudo cloudflared service uninstall >/dev/null 2>&1 || true
sudo cloudflared service install "$TOKEN"
sudo systemctl enable --now cloudflared
sudo systemctl status cloudflared --no-pager

echo ""
echo "Cloudflare Tunnel is LIVE! Make sure your Tunnel routes genmed.ro -> http://127.0.0.1:80,"
echo "and set COOKIE_SECURE=true + PUBLIC_BASE_URL=https://genmed.ro in ~/genmed-prod/backend/.env."
