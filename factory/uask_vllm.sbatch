#!/usr/bin/env bash
#SBATCH --job-name=genmed_uask_vllm
#SBATCH --partition=dgxh100
#SBATCH --gres=gpu:1
#SBATCH --cpus-per-task=8
#SBATCH --mem=120G
#SBATCH --time=12:00:00
#SBATCH --output=uask_vllm_%j.log

# Serves Qwen3.6-27B-FP8 (OpenAI-compatible vLLM) for genMed live UAsk AI & semantic recall grading.
set -euo pipefail

source ~/anaconda3/etc/profile.d/conda.sh
conda activate "${SYNTH_ENV:-phd}"
[ -e /usr/lib64/libstdc++.so.6 ] && export LD_PRELOAD=/usr/lib64/libstdc++.so.6
export HF_HOME=/export/projects/nlp/.cache
export PYTHONUNBUFFERED=1

MODEL="${MODEL:-Qwen/Qwen3.6-27B-FP8}"
PORT="${PORT:-8000}"

VLAN33_IP=$(ip -4 -o addr show | awk '$4 ~ /^172\.33\./ {sub(/\/.*/, "", $4); print $4; exit}')
echo "== UASK_NODE=$(hostname) VLAN33_IP=${VLAN33_IP:-$(hostname)} PORT=$PORT MODEL=$MODEL JOB=${SLURM_JOB_ID:-local} START=$(date) =="
exec vllm serve "$MODEL" \
  --served-model-name app-grader \
  --host 0.0.0.0 \
  --port "$PORT" \
  --max-model-len 16384 \
  --gpu-memory-utilization 0.9 \
  --trust-remote-code
