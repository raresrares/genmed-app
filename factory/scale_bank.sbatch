#!/usr/bin/env bash
#SBATCH --job-name=genmed_scale_bank
#SBATCH --partition=dgx
#SBATCH --gres=gpu:1
#SBATCH --cpus-per-task=8
#SBATCH --mem=64G
#SBATCH --time=08:00:00
#SBATCH --output=scale_bank_%j.log

# Sprint 3 batch job for fep.grid.pub.ro:
# Starts local vLLM (Qwen3-32B / Qwen3.8-27B) and scales starved chapters to >=250 Qs/chapter (~12k–15k total).
set -euo pipefail

MODEL="${MODEL:-Qwen/Qwen2.5-32B-Instruct}"
PORT="${PORT:-8000}"

python3 -m vllm.entrypoints.openai.api_server \
  --model "$MODEL" --host 127.0.0.1 --port "$PORT" --max-model-len 8192 &
VLLM_PID=$!
trap "kill $VLLM_PID 2>/dev/null || true" EXIT

for _ in $(seq 1 120); do
  curl -sf "http://127.0.0.1:${PORT}/v1/models" >/dev/null && break
  sleep 5
done

LLM_URL="http://127.0.0.1:${PORT}/v1" python3 scale_starved_chapters.py --target-min 260 --max-new 8000 --out scaled_extra.jsonl
