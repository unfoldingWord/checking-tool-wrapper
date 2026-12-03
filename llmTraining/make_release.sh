#!/bin/bash
# Assembles the release folders of the chosen model and its small companion from the builds in
# llmTraining/outputs (RUN below: r0v2, plans/improve-single-prompt.md Step 8A; the first release was
# d3, plans/fine-tune-qwen3.md), each with its model
# card (llmTraining/model-card*/README.md) and the Apache 2.0 LICENSE (its base model's copy):
#   llmTraining/outputs/release/uw-tw-qwen3-1.7b-mlx-5bit/  MLX 5-bit, for Mac
#   llmTraining/outputs/release/uw-tw-qwen3-1.7b-GGUF/      GGUF Q5_K_M, for Windows and Linux
#   llmTraining/outputs/release/uw-tw-qwen3-0.6b-mlx-6bit/  MLX 6-bit, for Mac
#   llmTraining/outputs/release/uw-tw-qwen3-0.6b-GGUF/      GGUF Q6_K, for Windows and Linux (0.6B: Q4_K_M loses accuracy)
#   llmTraining/outputs/release/uw-tw-qwen3-4b-mlx-5bit/    MLX 5-bit, for Mac (large option, Qwen3-4B-Instruct-2507)
#   llmTraining/outputs/release/uw-tw-qwen3-4b-GGUF/        GGUF Q5_K_M, for Windows and Linux
# Run from the repo folder after building the 5-bit and GGUF builds (llmTraining/README.md). Rerun it
# after changing the card; it replaces the release folders.
#
# It also writes llmTraining/outputs/github-release/, flat files for a GitHub release (release assets
# cannot be folders): each MLX build zipped (it unpacks to the model folder LM Studio expects), each
# GGUF file as is, the cards as <name>-README.md, the LICENSE and SHA256SUMS. GitHub allows up to
# 2 GiB per file, so a GGUF file over that (the 4B, ~2.7 GiB) is split into parts of 1.5 GiB
# (<file>.part-aa, .part-ab), with <file>.JOIN.txt telling how to join them back (cat on Mac and
# Linux, copy /b on Windows) and the whole file's SHA-256 to check the result. Any other file over
# 2 GiB (the 4B MLX zip) is left out, with a note: publish it on Hugging Face, which takes the 4B
# builds whole. Use a draft release while the cards have TODOs:
#   gh release create models-test-YYYY-MM-DD llmTraining/outputs/github-release/* --draft \
#     --title "translationWords suggestion models (test)" --notes "..."
#
# Upload (after the card's TODOs are done; REPO is the Hugging Face repository, e.g. org/name):
#   llmTraining/.venv/bin/hf auth login
#   llmTraining/.venv/bin/hf upload REPO-MLX-5bit llmTraining/outputs/release/uw-tw-qwen3-1.7b-mlx-5bit .
#   llmTraining/.venv/bin/hf upload REPO-GGUF llmTraining/outputs/release/uw-tw-qwen3-1.7b-GGUF .
#   (and the same for the two uw-tw-qwen3-0.6b folders)
set -euo pipefail

OUT=llmTraining/outputs
REL=$OUT/release
# the training run whose builds are released: uw-tw-qwen3-1.7b-$RUN-5bit, uw-tw-qwen3-1.7b-$RUN-GGUF, ...
RUN=${RUN:-r0v6}
# per model, when the release mixes runs: the 0.6B is r0v8 (2026-12-02: trained on the ORIGINAL WORDS
# line, which the 1.7B and 4B use as well without it, and on the 2026-12-01 data; it gained without
# history, while the 1.7B r0v8 did not beat r0v6; llm-eval-results/r0v8, spreadsheets/model-results.xlsx)
RUN_1_7B=${RUN_1_7B:-$RUN}
RUN_0_6B=${RUN_0_6B:-r0v8}
RUN_4B=${RUN_4B:-$RUN}
# the models to release (each needs its MLX and GGUF builds for RUN), e.g. MODELS="1.7b 0.6b" while the
# 4B is still training
MODELS=${MODELS:-1.7b 0.6b 4b}
wants() { [[ " $MODELS " == *" $1 "* ]]; }

# release NAME MLX_DIR MLX_TAG GGUF_FILE GGUF_TAG CARD BASE_REPO_DIR
release() {
  local name=$1 mlx=$2 mlxTag=$3 gguf=$4 ggufTag=$5 card=$6 baseDir=$7
  local base license
  base=$(ls -d ~/.cache/huggingface/hub/"$baseDir"/snapshots/*/ | head -1)
  license=${base}LICENSE
  for f in "$card" "$mlx/model.safetensors" "$gguf" "$license"; do
    [ -e "$f" ] || { echo "missing: $f" >&2; exit 1; }
  done
  grep -q "Apache License" "$license" || { echo "not the Apache license: $license" >&2; exit 1; }

  # MLX: the model folder, with the card in place of the README mlx_lm.convert writes
  mkdir -p "$REL/$name-mlx-$mlxTag" "$REL/$name-GGUF"
  cp "$mlx"/* "$REL/$name-mlx-$mlxTag/"
  cp "$card" "$REL/$name-mlx-$mlxTag/README.md"
  cp "$license" "$REL/$name-mlx-$mlxTag/LICENSE"

  # GGUF: one file, renamed for release; the card without the MLX library tag
  cp "$gguf" "$REL/$name-GGUF/$name-$ggufTag.gguf"
  sed '/^library_name: mlx$/d' "$card" > "$REL/$name-GGUF/README.md"
  cp "$license" "$REL/$name-GGUF/LICENSE"

  if grep -q "TODO" "$card"; then
    echo "note: $card still has TODOs ($(grep -c TODO "$card") lines); finish them before uploading"
  fi
}

rm -rf "${REL:?}"
wants 1.7b && release uw-tw-qwen3-1.7b "$OUT/uw-tw-qwen3-1.7b-$RUN_1_7B-5bit" 5bit \
  "$OUT/uw-tw-qwen3-1.7b-$RUN_1_7B-GGUF/uw-tw-qwen3-1.7b-$RUN_1_7B-Q5_K_M.gguf" Q5_K_M \
  llmTraining/model-card/README.md models--Qwen--Qwen3-1.7B
wants 0.6b && release uw-tw-qwen3-0.6b "$OUT/uw-tw-qwen3-0.6b-$RUN_0_6B-6bit" 6bit \
  "$OUT/uw-tw-qwen3-0.6b-$RUN_0_6B-GGUF/uw-tw-qwen3-0.6b-$RUN_0_6B-Q6_K.gguf" Q6_K \
  llmTraining/model-card-0.6b/README.md models--Qwen--Qwen3-0.6B
wants 4b && release uw-tw-qwen3-4b "$OUT/uw-tw-qwen3-4b-$RUN_4B-5bit" 5bit \
  "$OUT/uw-tw-qwen3-4b-$RUN_4B-GGUF/uw-tw-qwen3-4b-$RUN_4B-Q5_K_M.gguf" Q5_K_M \
  llmTraining/model-card-4b/README.md models--Qwen--Qwen3-4B-Instruct-2507
du -sh "$REL"/*

# flat files for a GitHub release
GH=$OUT/github-release
rm -rf "${GH:?}"
mkdir -p "$GH"
for dir in "$REL"/*-mlx-*; do
  (cd "$REL" && zip -q -r -X "../github-release/$(basename "$dir").zip" "$(basename "$dir")" -x '*.DS_Store')
done
for dir in "$REL"/*-GGUF; do
  name=$(basename "$dir" -GGUF)
  cp "$dir"/*.gguf "$GH/"
  cp "$dir/README.md" "$GH/$name-README.md"
done
cp "$REL/uw-tw-qwen3-1.7b-GGUF/LICENSE" "$GH/LICENSE"
# GitHub refuses release files over 2 GiB: split a GGUF file, with instructions to join it back;
# leave out anything else
GH_MAX=$((2 * 1024 * 1024 * 1024))
for f in "$GH"/*; do
  if [ "$(stat -f %z "$f")" -gt "$GH_MAX" ]; then
    base=$(basename "$f")
    if [[ "$base" != *.gguf ]]; then
      echo "note: $base is over 2 GiB, too big for a GitHub release; left out (publish it on Hugging Face)"
      rm "$f"
      continue
    fi
    sum=$(shasum -a 256 "$f" | cut -d' ' -f1)
    split -b 1536m "$f" "$f.part-"
    rm "$f"
    parts=$(cd "$GH" && ls "$base".part-* | tr '\n' ' ')
    cat > "$f.JOIN.txt" <<JOIN
$base is over GitHub's 2 GiB limit per file, so it is uploaded in parts:
  $parts
Download all the parts into one folder, then join them in order.

Mac or Linux (Terminal):
  cat $base.part-* > $base

Windows (Command Prompt, not PowerShell):
  copy /b $(echo "$parts" | sed 's/ $//; s/ /+/g') $base

Then check the joined file. Its SHA-256 must be:
  $sum
  Mac:     shasum -a 256 $base
  Linux:   sha256sum $base
  Windows: certutil -hashfile $base SHA256
The parts can be deleted after that.
JOIN
    echo "note: $base is over 2 GiB; split into $parts(see $base.JOIN.txt)"
  fi
done
(cd "$GH" && shasum -a 256 -- * > SHA256SUMS)
ls -l "$GH" | awk 'NR > 1 {printf "%8.1f MB  %s\n", $5 / 1048576, $9}'
