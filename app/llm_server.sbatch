#!/bin/bash
#SBATCH --partition=dgxh100
#SBATCH --gres=gpu:1
#SBATCH --mem=120G
#SBATCH --time=12:00:00
#SBATCH --job-name=app_llm
#SBATCH --output=logs/app_llm_%j.log
# Serves a local model with an OpenAI-compatible API for the app's AI-graded active recall.
# On the cluster:   cd ~/main/synth && sbatch ~/main/synth/app_llm_server.sbatch
# The log prints the node; then on your laptop:
#   ssh -N -L 8000:<node>:8000 rares.stanca@fep.grid.pub.ro
#   LLM_URL=http://localhost:8000/v1 python3 app/server.py
source ~/anaconda3/etc/profile.d/conda.sh
conda activate phd
[ -e /usr/lib64/libstdc++.so.6 ] && export LD_PRELOAD=/usr/lib64/libstdc++.so.6
export HF_HOME=/export/projects/nlp/.cache
MODEL=${APP_LLM:-Qwen/Qwen3.6-27B-FP8}
echo "== node=$(hostname) model=$MODEL: ssh -N -L 8000:$(hostname):8000 rares.stanca@fep.grid.pub.ro =="
vllm serve $MODEL --served-model-name app-grader --host 0.0.0.0 --port 8000 --max-model-len 16384 \
  --gpu-memory-utilization 0.9 --trust-remote-code
