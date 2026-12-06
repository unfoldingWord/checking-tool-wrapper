#!/bin/bash
# Runs the release models on the cipher case files of plans/cipher-language.md (Step 5).
#
#   scripts/cipher-run-models.sh [-p PORT] MODEL...      MODEL: 0.6b, 1.7b, 4b or 4b-stock
#
# For each model it starts llama-server as the earlier runs did (-np 1 -c 8192 --jinja --seed 42),
# with scripts/cipher-usage-proxy.js in front to log each reply's finish_reason and token counts in
# llmTrainingData/cipher/usage-<model>.jsonl, then runs every case file of the `plain`, `code` and
# `cipher` versions (and `cipher2` for the 1.7B, the plan's second key) with LLM_TRAINING_OL_HISTORY=same.
# 4b-stock is Qwen3-4B-Instruct-2507 (the 4B's base) at the release's quantization, Q5_K_M, made with
# llama-quantize from llmTraining/outputs/qwen3-4b-2507-stock-GGUF/qwen3-4b-2507-stock-bf16.gguf.
# A file whose results exist is skipped, so the script can be run again after a stop.
# Run `npm run build:cipher-cases` and the algorithm on every version first (Steps 3 and 4).
set -euo pipefail
cd "$(dirname "$0")/.."

PORT=8080
while getopts "p:h" opt; do
  case $opt in
    p) PORT=$OPTARG ;;
    *) sed -n '2,12p' "$0"; exit 2 ;;
  esac
done
shift $((OPTIND - 1))
[ $# -gt 0 ] || { sed -n '2,12p' "$0"; exit 2; }
PROXY_PORT=$((PORT + 1))
DIR=llmTrainingData/cipher

for model in "$@"; do
  case $model in
    0.6b) gguf=release-gguf/uw-tw-qwen3-0.6b-Q6_K.gguf; versions="plain code cipher" ;;
    1.7b) gguf=release-gguf/uw-tw-qwen3-1.7b-Q5_K_M.gguf; versions="plain code cipher cipher2" ;;
    4b) gguf=release-gguf/uw-tw-qwen3-4b-Q5_K_M.gguf; versions="plain code cipher" ;;
    4b-stock) gguf=qwen3-4b-2507-stock-GGUF/qwen3-4b-2507-stock-Q5_K_M.gguf; versions="plain code cipher" ;;
    *) echo "unknown model $model"; exit 2 ;;
  esac
  alias=uw-tw-qwen3-$model
  [ "$model" = 4b-stock ] && alias=qwen3-4b-2507-stock
  gguf=llmTraining/outputs/$gguf
  [ -f "$gguf" ] || { echo "missing $gguf (Step 1)"; exit 1; }

  echo "== $alias: $(llama-server --version 2>&1 | grep version)"
  llama-server -m "$gguf" --alias "$alias" -np 1 -c 8192 --jinja --seed 42 --port "$PORT" \
    > "$DIR/llama-server-$model.log" 2>&1 &
  server=$!
  node scripts/cipher-usage-proxy.js "$PROXY_PORT" "$PORT" "$DIR/usage-$model.jsonl" > /dev/null 2>&1 &
  proxy=$!
  trap 'kill $server $proxy 2>/dev/null || true' EXIT
  for _ in $(seq 1 120); do curl -sf "localhost:$PORT/health" > /dev/null && break; sleep 1; done
  curl -sf "localhost:$PORT/health" > /dev/null || { echo "llama-server did not start"; exit 1; }

  for version in $versions; do
    for case_file in "$DIR/$version"/*.json; do
      name=$(basename "$case_file" .json)
      if [ -f "$DIR/$version/results/${name}_${alias}_ol-same.summary.json" ]; then
        echo "have $version/$name"
        continue
      fi
      echo "$(date '+%H:%M:%S') $version/$name"
      LLM_TRAINING_DATA_DIR="$DIR/$version" LLM_TRAINING_OL_SOURCE_DIR="$DIR/$version/sources" \
        LLM_TRAINING_OL_HISTORY=same LLM_TRAINING_FILES="$name" \
        LLM_TRAINING_URL="http://127.0.0.1:$PROXY_PORT" LLM_TRAINING_MODEL="$alias" \
        npm run run:llm-training-data > "$DIR/$version/run-${name}_${alias}.log" 2>&1 ||
        { echo "failed: see $DIR/$version/run-${name}_${alias}.log"; exit 1; }
    done
  done
  kill $server $proxy 2>/dev/null || true
  wait $server 2>/dev/null || true
  trap - EXIT
done
echo "$(date '+%H:%M:%S') done"
