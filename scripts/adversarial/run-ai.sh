#!/bin/bash
# Step 4 of plans/adversarial-suggestions.md: runs the released models (sweep S8's builds in
# scripts/accuracy-sweep/sweeps.json) on every family and base file of llm-eval-results/adversarial/jobs,
# with the ADV worktree's code, one build at a time, through the caching proxy (sharing the accuracy
# sweeps' caches, so base checks the sweeps already asked cost nothing). Safe to rerun.
#
#   scripts/adversarial/run-ai.sh          SIZES="0.6b 1.7b 4b" and FAMILIES="A1 ..." limit the runs
set -euo pipefail

REPO=$(cd "$(dirname "$0")/../.." && pwd)
cd "$REPO"
SIZES=${SIZES:-0.6b 1.7b 4b}
LIB=$(dirname "$REPO")/checking-tool-wrapper-sweeps/ADV/lib
JOBS=llm-eval-results/adversarial/jobs
OUT=llm-eval-results/adversarial
CACHE=llm-eval-results/accuracy-sweeps/cache
FAMILIES=${FAMILIES:-A1 A2 A3 A4 A5 B1 B2 B3 B4}
PORT=8080
PROXY=8090
mkdir -p "$OUT/results" "$OUT/logs" "$CACHE"

for size in $SIZES; do
  build=$(node -e "console.log(require('./scripts/accuracy-sweep/sweeps.json').sweeps.find(s => s.id === 'S8').models['$size'])")
  alias=$(basename "$build" .gguf | tr 'A-Z' 'a-z')
  while lsof -i :$PORT > /dev/null 2>&1 || lsof -i :$PROXY > /dev/null 2>&1; do sleep 10; done
  echo "== $alias $(date)"
  llama-server -m "llmTraining/outputs/$build" --alias "$alias" -np 1 -c 8192 --jinja --seed 42 --port $PORT \
    > "$OUT/logs/server-$alias.log" 2>&1 &
  server=$!
  curl -s --retry 120 --retry-connrefused --retry-delay 1 --retry-all-errors "http://localhost:$PORT/health" > /dev/null
  node scripts/accuracy-sweep/ai-cache-proxy.js $PROXY "http://localhost:$PORT" "$CACHE/$alias.jsonl" \
    > "$OUT/logs/proxy-$alias.log" 2>&1 &
  proxy=$!
  sleep 1
  for family in $FAMILIES; do
    for set in "$family" "$family-base"; do
      node scripts/accuracy-sweep/run-sweep.js --lib "$LIB" --jobs "$JOBS" --set "$set" \
        --url "http://localhost:$PROXY" --model "$alias" --out "$OUT/results/$set.$size.jsonl" \
        2>&1 | grep -v '^Warning' | tail -1 | sed "s/^/$size /"
    done
  done
  kill $proxy; wait $proxy 2> /dev/null || true
  tail -1 "$OUT/logs/proxy-$alias.log"
  kill $server; wait $server 2> /dev/null || true
done
echo "== done $(date)"
