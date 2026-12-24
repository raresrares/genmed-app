#!/usr/bin/env bash
#SBATCH --job-name=genmed_scale_bank
#SBATCH --partition=dgxh100
#SBATCH --gres=gpu:1
#SBATCH --cpus-per-task=8
#SBATCH --mem=120G
#SBATCH --time=12:00:00
#SBATCH --output=scale_bank_%j.log

# Sprint 3 batch job for fep.grid.pub.ro (dgxh100):
# Starts local vLLM (Qwen3.6-27B-FP8 / Qwen3.8-27B-FP8 from shared HF cache)
# and scales starved chapters to >=320 Qs/chapter (~12k–15k legal-scrubbed total).
set -euo pipefail

source ~/anaconda3/etc/profile.d/conda.sh
conda activate "${SYNTH_ENV:-phd}"
[ -e /usr/lib64/libstdc++.so.6 ] && export LD_PRELOAD=/usr/lib64/libstdc++.so.6
export HF_HOME=/export/projects/nlp/.cache
export PYTHONUNBUFFERED=1

WORK_DIR="${WORK_DIR:-$HOME/genmed-scale}"
cd "$WORK_DIR"

if [ -z "${MODEL:-}" ]; then
  if [ -d "$HF_HOME/hub/models--Qwen--Qwen3.8-27B-FP8" ]; then
    MODEL="Qwen/Qwen3.8-27B-FP8"
  elif [ -d "$HF_HOME/hub/models--Qwen--Qwen3.6-27B-FP8" ]; then
    MODEL="Qwen/Qwen3.6-27B-FP8"
  else
    MODEL="Qwen/Qwen3-32B"
  fi
fi
PORT="${PORT:-8000}"

echo "== node=$(hostname) job=${SLURM_JOB_ID:-local} model=$MODEL start=$(date) =="
vllm serve "$MODEL" \
  --host 127.0.0.1 \
  --port "$PORT" \
  --max-model-len 8192 \
  --gpu-memory-utilization 0.9 \
  --trust-remote-code \
  > "vllm_${SLURM_JOB_ID:-local}.log" 2>&1 &
VLLM_PID=$!
trap "kill $VLLM_PID 2>/dev/null || true" EXIT

READY=0
for i in $(seq 1 180); do
  if curl -sf "http://127.0.0.1:${PORT}/v1/models" >/dev/null; then
    READY=1
    echo "== vLLM ready after $((i * 5))s =="
    break
  fi
  if ! kill -0 "$VLLM_PID" 2>/dev/null; then
    echo "== vLLM exited unexpectedly! Last 50 lines: =="
    tail -n 50 "vllm_${SLURM_JOB_ID:-local}.log"
    exit 1
  fi
  sleep 5
done

if [ "$READY" != "1" ]; then
  echo "== vLLM timed out waiting to start! =="
  tail -n 50 "vllm_${SLURM_JOB_ID:-local}.log"
  exit 1
fi

LLM_URL="http://127.0.0.1:${PORT}/v1" \
  python3 scale_starved_chapters.py \
  --paragraphs "${PARAS_PATH:-$HOME/main/synth/export/paragraphs.jsonl}" \
  --index "$WORK_DIR/content-index.json" \
  --page-map "$WORK_DIR/book_page_map.json" \
  --target-min "${TARGET_MIN:-320}" \
  --max-new "${MAX_NEW:-9500}" \
  --concurrency "${CONCURRENCY:-24}" \
  --out "$WORK_DIR/scaled_extra.jsonl"

echo "== finished $(date) lines=$(wc -l < "$WORK_DIR/scaled_extra.jsonl") =="
