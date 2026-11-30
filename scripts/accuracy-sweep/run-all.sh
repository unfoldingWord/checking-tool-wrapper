#!/bin/bash
# Steps 3 and 4 of plans/accuracy-history-spreadsheet.md: runs every sweep of sweeps.json on the
# sample, the algorithm first, then the AI, one model build at a time. Each build gets its own
# llama-server (seed 42, one slot) with the caching proxy in front, and every sweep that uses the
# build runs through it in order, so repeated requests come from the cache. Safe to rerun: the
# results files resume, and the caches keep every answer.
#
#   scripts/accuracy-sweep/run-all.sh [algorithm|ai|all]   (default all)
#   SIZES="0.6b 1.7b 4b" limits the AI runs to those sizes.
#
# Needs the worktrees (worktree.sh) and the requests (__tests__/accuracySweepJobs.test.js, both
# jobs and jobs-books). Writes llm-eval-results/accuracy-sweeps/results/<sweep>/<set>.<Algorithm|size>.jsonl,
# the caches in llm-eval-results/accuracy-sweeps/cache/ and logs in llm-eval-results/accuracy-sweeps/logs/.
set -euo pipefail

REPO=$(cd "$(dirname "$0")/../.." && pwd)
cd "$REPO"
WHAT=${1:-all}
SIZES=${SIZES:-0.6b 1.7b 4b}
WT=$(dirname "$REPO")/checking-tool-wrapper-sweeps
OUT=llm-eval-results/accuracy-sweeps
SETS="known-hist known-nohist tamil-hist tamil-nohist"
PORT=8080
PROXY=8090
mkdir -p "$OUT/results" "$OUT/cache" "$OUT/logs"

# one line per sweep: id worktree jobs
sweeps() {
  node -e "for (const s of require('./scripts/accuracy-sweep/sweeps.json').sweeps)
    console.log(s.id, s.worktree || s.id, s.jobs)"
}

if [ "$WHAT" = all ] || [ "$WHAT" = algorithm ]; then
  while read -r id wt jobs; do
    for set in $SETS; do
      node scripts/accuracy-sweep/run-sweep.js --lib "$WT/$wt/lib" --jobs "$OUT/$jobs" --set "$set" \
        --out "$OUT/results/$id/$set.Algorithm.jsonl" 2>&1 | grep -v '^Warning' | tail -1 | sed "s/^/$id algorithm /"
    done
  done < <(sweeps)
fi

[ "$WHAT" = all ] || [ "$WHAT" = ai ] || exit 0

for size in $SIZES; do
  # the builds of this size, in the order the sweeps first use them
  builds=$(node -e "const seen = []; for (const s of require('./scripts/accuracy-sweep/sweeps.json').sweeps)
    if (!seen.includes(s.models['$size'])) seen.push(s.models['$size']); console.log(seen.join(' '))")
  for build in $builds; do
    alias=$(basename "$build" .gguf | tr 'A-Z' 'a-z')
    while lsof -i :$PORT > /dev/null 2>&1 || lsof -i :$PROXY > /dev/null 2>&1; do sleep 10; done
    echo "== $alias $(date)"
    llama-server -m "llmTraining/outputs/$build" --alias "$alias" -np 1 -c 8192 --jinja --seed 42 --port $PORT \
      > "$OUT/logs/server-$alias.log" 2>&1 &
    server=$!
    curl -s --retry 120 --retry-connrefused --retry-delay 1 --retry-all-errors "http://localhost:$PORT/health" > /dev/null
    node scripts/accuracy-sweep/ai-cache-proxy.js $PROXY "http://localhost:$PORT" "$OUT/cache/$alias.jsonl" \
      > "$OUT/logs/proxy-$alias.log" 2>&1 &
    proxy=$!
    sleep 1
    while read -r id wt jobs; do
      if [ "$(node -e "const s = require('./scripts/accuracy-sweep/sweeps.json').sweeps.find(x => x.id === '$id');
        console.log(s.models['$size'])")" = "$build" ]; then
        for set in $SETS; do
          node scripts/accuracy-sweep/run-sweep.js --lib "$WT/$wt/lib" --jobs "$OUT/$jobs" --set "$set" \
            --url "http://localhost:$PROXY" --model "$alias" --out "$OUT/results/$id/$set.$size.jsonl" \
            2>&1 | grep -v '^Warning' | tail -1 | sed "s/^/$id $size /"
        done
      fi
    done < <(sweeps)
    kill $proxy; wait $proxy 2> /dev/null || true
    tail -1 "$OUT/logs/proxy-$alias.log"
    kill $server; wait $server 2> /dev/null || true
  done
done
echo "== done $(date)"
