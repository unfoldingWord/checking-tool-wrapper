#!/bin/bash
# Makes the git worktree of one accuracy sweep (plans/accuracy-history-spreadsheet.md, Step 2) and
# compiles its src to lib with that commit's own babel settings, for scripts/accuracy-sweep/run-sweep.js.
#
#   scripts/accuracy-sweep/worktree.sh SWEEP COMMIT
#
# The worktree is ../checking-tool-wrapper-sweeps/SWEEP (outside this repo, so jest here does not
# find its tests), with this checkout's node_modules linked in. Rerunning it rebuilds lib.
#
# Patch: a commit whose algorithm-first cutoff is a fixed ALGORITHM_CERTAIN_CONFIDENCE (before
# 2026-11-17, when the algorithmCertainConfidence option came in) gets it raised to 101, so the
# AI-only runs ask the AI for every check. The cutoff is applied again when scoring.
set -euo pipefail

if [ $# -ne 2 ] || [ "$1" = "-h" ]; then
  sed -n '2,12p' "$0" | sed 's/^# \{0,1\}//'
  exit 2
fi
SWEEP=$1
COMMIT=$2
REPO=$(cd "$(dirname "$0")/../.." && pwd)
BASE=$(dirname "$REPO")/checking-tool-wrapper-sweeps
WT=$BASE/$SWEEP

mkdir -p "$BASE"
if [ ! -d "$WT" ]; then
  git -C "$REPO" worktree add --detach "$WT" "$COMMIT" > /dev/null
fi
if [ "$(git -C "$WT" rev-parse --short=7 HEAD)" != "$(git -C "$REPO" rev-parse --short=7 "$COMMIT")" ]; then
  echo "error: $WT is at $(git -C "$WT" rev-parse --short=7 HEAD), not $COMMIT" >&2
  exit 1
fi
[ -e "$WT/node_modules" ] || ln -s "$REPO/node_modules" "$WT/node_modules"

for f in "$WT/src/utils/checkingSuggestionsUtils.js" "$WT/src/utils/autoCheckingUtils.js"; do
  if [ -f "$f" ] && grep -q '^const ALGORITHM_CERTAIN_CONFIDENCE = 100;' "$f" && ! grep -q 'algorithmCertainConfidence' "$f"; then
    sed -i '' 's/^const ALGORITHM_CERTAIN_CONFIDENCE = 100;/const ALGORITHM_CERTAIN_CONFIDENCE = 101; \/\/ accuracy sweep patch: ask the AI for every check/' "$f"
    echo "patched: $(basename "$f") ALGORITHM_CERTAIN_CONFIDENCE 100 -> 101"
  fi
done

rm -rf "$WT/lib"
(cd "$WT" && NODE_ENV=production npx babel src -d lib > /dev/null)
echo "$SWEEP: $WT at $(git -C "$WT" log -1 --format='%h %ad %s' --date=short)"
