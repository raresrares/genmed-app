#!/usr/bin/env bash
# Connects a running genmed_uask_vllm SLURM node on fep.grid.pub.ro to Raspberry Pi gandalf's
# Docker bridge (172.17.0.1:8000 -> http://host.docker.internal:8000/v1 inside backend-api-1).
# Usage: bash start_uask_tunnel.sh <compute-node-hostname> [local_port]
set -euo pipefail

NODE="${1:?Usage: $0 <compute-node-hostname, e.g. dgxh100-precis-wn02>}"
LOCAL_PORT="${2:-18000}"

echo "1) Forwarding Mac 127.0.0.1:${LOCAL_PORT} -> ${NODE}:8000 via fep..."
ssh -fNT -o ExitOnForwardFailure=yes -o ServerAliveInterval=30 -o ServerAliveCountMax=3 \
  -L "127.0.0.1:${LOCAL_PORT}:${NODE}:8000" fep

echo "2) Reverse-forwarding gandalf 172.17.0.1:8000 -> Mac 127.0.0.1:${LOCAL_PORT}..."
ssh -fNT -p 49385 -o ExitOnForwardFailure=yes -o ServerAliveInterval=30 -o ServerAliveCountMax=3 \
  -R "172.17.0.1:8000:127.0.0.1:${LOCAL_PORT}" rares@100.69.14.55

echo "3) Verifying Pi /health LLM status..."
sleep 2
curl -sf http://100.69.14.55/health && echo ""
