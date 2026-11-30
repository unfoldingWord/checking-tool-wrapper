# Plan: a spreadsheet of the accuracy gains so far

Written 2026-11-30 against commit `3ae364d` on branch `feature-mcleanb-add-suggestions-support`.
Status: plan only; nothing run yet.

Goal: one spreadsheet that shows, sweep by sweep, how much the suggestions improved from the
first algorithm and prompt to today. Each sweep re-measures the code and models as they were at
one point in the history, on the same checks, so the rows can be compared.

## 1. What the spreadsheet shows

For each **sweep** (a point in the history, section 3), for each **subset** of checks and each
**method**, the top-1 accuracy (the first suggestion is exactly the words the translator aligned,
scored as `summarizeTestResults` scores it), with the number of checks.

- **Subsets** (section 2): known languages with history, known languages with no history, Tamil
  (in no training project) with history, Tamil with no history.
- **Methods:**
  - **Algorithm only:** `getBestSelections` with no AI server.
  - **AI only:** the model's first answer for every check. No algorithm-first, and no fallback to
    the algorithm. A check where the model gives no answer counts as wrong.
  - **AI with algorithm:** what the app showed at that sweep. The algorithm answers alone when it is
    certain (if the sweep's code has a cutoff), and is the fallback when the model gives nothing.
- **Models:** 0.6B, 1.7B and 4B, for AI only and AI with algorithm. A model that did not exist at a
  sweep (for example, no 4B fine-tune before R0v2) is shown as "n/a".
- **Also per cell:** wrong answers shown with confidence 80 or more, the ones a checker is most
  likely to accept by mistake. Confidence rules changed between sweeps, so this is a secondary
  column.
- **Change from the previous sweep:** for AI with algorithm, the checks right only before and only
  after, with an exact McNemar p (as `scripts/compare-prompt-variants.js` computes it). The checks
  are the same in every sweep, so the pairs are valid.

## 2. The checks

- **Source:** every case file in `llmTrainingData/*.json`: 78 files, 60,207 checks (counted
  2026-11-30), test and training projects together, as asked.
- **Tamil:** the 5 `ta_*` files, 4,404 checks. They are in no training project of any model.
  The 2 Tajik (`tg_*`) files have 11 checks, too few to report on their own, so they stay with the
  known languages.
- **With history:** each case with the history recorded in its file. Cases whose recorded history
  is empty are left out of this subset, since they are no-history checks already.
- **No history:** every case again, with its history removed (as the `*-nohist` evaluation sets do).
- **Original-language history:** sweeps whose code reads it get `LLM_TRAINING_OL_HISTORY=same`
  (case-file history only, the same in every sweep). The other-book history the app also reads
  (Part 2a of `plans/original-language-history-ai.md`) goes in one extra row at the end (section 3).

**Trained-on checks inflate the fine-tunes' scores.** Most of these checks are training examples
for the fine-tunes. R0v6 and R0v7 train on every project except the 6 benchmark projects, Tamil and
Tajik. Scoring a fine-tune on its own training checks measures memory as much as skill. So each
fine-tune cell is also split into **held out** (projects that model never trained on, taken from
its `llmTrainingData/finetune-*/manifest.json`) and **trained on**. The held-out column is the fair
comparison between stock and fine-tuned models.

### Size: a sample for the AI, everything for the algorithm

The algorithm is cheap: a full pass over the 60,207 checks takes minutes, so every sweep uses all
of them.

The AI is not cheap. From the release scoring (median per check: 0.6B about 75 ms, 1.7B about
130 ms, 4B about 280 ms), all 60,207 checks with and without history (about 120,000 requests) is
about 17 hours per sweep for the three models. With about six AI sweeps that is over 100 hours.

**Recommended:** the AI runs on a fixed sample. Take at most 300 checks per file, drawn with a fixed
seed: 14,880 checks, or about 30,000 requests with and without history. That is about 4 to 5 hours
per sweep for the three models, and about a day of machine time in all. Tamil keeps all 4,404
checks, so the untrained-language rows are full. The algorithm columns are reported on both the
full set and the sample, so the two can be compared.

## 3. The sweeps

Each sweep is a commit, with the models that were current then. "AI" means the AI-only and AI with
algorithm columns are rerun. "Reuse" means the AI path did not change, so the earlier AI answers are
reused and only the combined score is recomputed. Step 1 checks every commit below by its diff and
dates before anything runs.

| # | Date | Commit | What changed | Models | AI |
|---|---|---|---|---|---|
| S0 | 2026-11-04 | `ce1d85f` | **Starting point:** the first algorithm and the first AI prompt (the last commit before `plans/algorithm-partial-match.md`) | stock Qwen3-0.6B, Qwen3-1.7B, Qwen3-4B-Instruct-2507 | AI |
| S1 | 2026-11-05 | `f7ff1da` | Algorithm: partial and fuzzy matching (`plans/algorithm-partial-match.md`, Steps 1-5) | stock | reuse, if the AI path is unchanged |
| S2 | 2026-11-10 | to find (around `239067d`) | AI prompt, history lines, answer mapping and confidence (`plans/improve-llm-suggestions.md`); algorithm-first at 100 | stock | AI |
| S3 | 2026-11-17/18 | to find | First fine-tunes, D3 (`plans/fine-tune-qwen3.md`) | D3 1.7B and 0.6B; 4B stock | AI |
| S4 | 2026-11-21 | `bf148a3` | Algorithm: history-based confidence, fuzzy pass by confidence, algorithm-first at 95 (`plans/algorithm-confidence.md`) | D3 | reuse, recompute the combined score |
| S5 | 2026-11-25 | to find (after `c074e87`, `0c3342a`) | Prompt: separate system prompt with no history (N3); lowercase history keys; fine-tunes R0v2, the first 4B fine-tune (`plans/improve-single-prompt.md`) | R0v2 | AI |
| S6 | 2026-11-26 | `8423dd1` | Algorithm: original-language history (`plans/original-language-history.md`) | R0v2 | reuse, recompute the combined score |
| S7 | 2026-11-28 | `7c96a38` | Prompt: the ORIGINAL WORDS line with no history (OL2) | R0v2 | AI, no-history subsets only |
| S8 | 2026-11-29 | `3ae364d` (today) | Fine-tunes R0v6 (1.7B, 4B) and R0v7 (0.6B), on more languages | R0v6, R0v7 | AI |
| S8+ | 2026-11-29 | `3ae364d` | The same as S8, with the other books' history the app also reads (`LLM_TRAINING_OL_HISTORY=books`) | R0v6, R0v7 | AI |

Releases only. The experimental fine-tunes (R0, R0v4, R0v5, R1, R1b) are left out.

Builds on disk (`llmTraining/outputs`, checked 2026-11-30): stock GGUF for all three sizes; D3
GGUF for 1.7B and 0.6B; R0v2, R0v6 and R0v7 GGUF. The stock 4B has Q8_0 only, while the
fine-tunes are Q5_K_M (Step 2 makes a stock Q5_K_M so the comparison is like for like).

## 4. Decisions

- **Old code runs as it was.** Each sweep runs that commit's `src/` in its own git worktree, with
  today's `node_modules` linked in. A small adapter (Step 1) turns each case into the call that
  commit's `getBestSelections` takes. Where a signature or history format changed, the adapter
  converts the case, and the plan records how.
- **The same server and settings for every sweep:** `llama-server`, one request per call,
  temperature 0.1, seed 42, GGUF builds. Today's prompt is not used for old sweeps: each sweep sends
  the prompt of its own commit.
- **Thinking off in every sweep.** `/no_think` reached the prompt on 2026-11-09, so S0 and S1 would
  otherwise let stock Qwen3 think: slow, and a different test. Thinking is turned off on the server
  instead (`--chat-template-kwargs '{"enable_thinking":false}'`), whatever the prompt says. The
  Qwen3-4B-Instruct-2507 has no thinking mode anyway.
- **Single requests only.** The app batched requests by default early on, but the fine-tunes must be
  used one at a time, and batches mix in a separate effect. One request per call throughout.
- **Spreadsheet format: Excel (`.xlsx`),** written by a Python script with `openpyxl` (installed in
  the git-ignored `llmTraining/.venv`). An `.ods` file needs its XML written by hand. Excel files
  open in LibreOffice, Numbers and Google Sheets.

## 5. Steps

### Step 1. Find and check the sweep commits (OFFLINE)

For each row of section 3, confirm the commit by its diff and date. Fill in the ones marked "to
find". For the "reuse" rows, check that the AI path did not change between the commits: the prompt
builders, `queryAiAPI`, the answer parsing and mapping, and the confidence caps. If it did, the row
becomes an AI row.

### Step 2. The time-machine runner (OFFLINE)

- `scripts/sweep-worktree.sh SWEEP COMMIT`: makes `../ctw-sweeps/<sweep>` with `git worktree add`
  and links `node_modules` in.
- `__tests__/accuracySweep.test.js` (skipped unless `ACCURACY_SWEEP_RUN=1`): copied into the
  worktree and run there with jest. It reads the case files from the main checkout, runs the
  algorithm on all of them, runs the AI on the sample with no algorithm-first, and saves one
  results file per sweep, subset and model in `llm-eval-results/accuracy-sweeps/`. The case
  sample is drawn once and saved in `llm-eval-results/accuracy-sweeps/sample.json`.
- Smoke-test every sweep on 100 cases. A sweep whose code cannot run is recorded with the reason,
  not silently dropped.
- Make the stock 4B Q5_K_M GGUF.

### Step 3. Algorithm on every sweep (OFFLINE, minutes each)

All 60,207 checks, with and without history, for S0 to S8+.

### Step 4. AI sweeps (LIVE, about a day of machine time)

The AI rows of section 3, one model at a time, with a script like
`llm-eval-results/o2-books/run.sh` that starts and stops `llama-server` for each build.

### Step 5. Score and build the spreadsheet (OFFLINE)

- Scoring: `scripts/accuracy-sweep-report.js` computes each cell from the saved results: AI with
  algorithm from the AI-only answers, the algorithm results and the sweep's cutoff (as
  `topOneByThreshold` does), and the McNemar comparison with the previous sweep. It writes one
  long table, `llm-eval-results/accuracy-sweeps/table.json`.
- Spreadsheet: `llmTraining/accuracy_sheet.py` writes `llm-eval-results/accuracy-sweeps/accuracy-history.xlsx` with these sheets:
  - **Summary:** one row per sweep. AI with algorithm for each model and subset, on held-out checks,
    plus algorithm only. A line chart of the same.
  - **By method:** algorithm only, AI only and AI with algorithm, for each sweep, model and subset,
    held out and trained on.
  - **Changes:** right only before and only after, with the p-value, for each sweep against the
    previous one.
  - **Sweeps:** what each sweep is: date, commit, change, plan and models (section 3).
  - **Data:** the long table, for filtering and pivoting.
  - **Notes:** how it was measured: the subsets, the sample, and why trained-on checks are inflated.

### Step 6. Check and record (OFFLINE)

- S8's numbers must match the release scoring on the benchmark projects within noise: 1.7B 82.1%
  with history and 78.6% without.
- Record the result and the spreadsheet's location in this plan.

## 6. Risks

- **Old code may not run on today's case files.** History keys were lowercased on 2026-11-25. Older
  code compared case-sensitively, so it could score a little lower here than it did in the app at
  the time. Step 2's smoke test shows how much.
- **Stock-model rows depend on the server.** On a Mac, LM Studio's llama.cpp engine gave different,
  lower answers than plain `llama-server`, so only `llama-server` is used.
- **The sample.** 300 checks per file weights small projects more than the full data would. The
  algorithm columns on both the full set and the sample show how much.

## 7. Open questions for the author

1. **"The untrained language te":** this plan takes it to mean **Tamil** (`ta`), the language in no
   training project. Telugu (`te`, 5 files) is in the training data of every fine-tune since R0v2.
   If you meant Telugu, it would be reported as a known language with its own rows.
  - answer: yes use Tamil instead
2. **AI sample or full data?** The recommendation is the 300-per-file sample (about a day of machine
   time) over the full data (over 100 hours).
  - answer: yes use smaller sample size
3. **Trained-on split:** the plan reports held-out and trained-on separately, and leads with
   held-out. Is that what you want in the Summary sheet, or should it show all checks together?
  - answer: yes do that

