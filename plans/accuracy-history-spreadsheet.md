# Plan: a spreadsheet of the accuracy gains so far

Written 2026-11-30 against commit `3ae364d` on branch `feature-mcleanb-add-suggestions-support`.
Status: Steps 1 and 2 done 2026-11-30; Steps 3 and 4 (the runs) done except the 4B fine-tunes;
Step 5 built 2026-12-01 from the finished runs.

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
- **With history:** each case with the history recorded in its file. (Cases with empty recorded
  history would be left out; there are none.)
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

### Size: one sample for every method

The AI is not cheap. From the release scoring (median per check: 0.6B about 75 ms, 1.7B about
130 ms, 4B about 280 ms), all 60,207 checks with and without history (about 120,000 requests) is
about 17 hours per sweep for the three models. With about six AI sweeps that is over 100 hours.

**Decided (author, 2026-11-30):** a fixed sample, and the **algorithm runs on the same sample as the
AI**, so the algorithm, AI-only and combined numbers are on exactly the same checks. At most 300
checks per file are drawn with seed 20261130, and Tamil keeps all its checks: **17,784 checks**
(13,380 known-language, 4,404 Tamil), so 35,568 requests with and without history. The sample is in
`llm-eval-results/accuracy-sweeps/jobs/sample.json`.

## 3. The sweeps

Each sweep is a commit, with the models that were current then (confirmed in Step 1; the list, with
the model files, is `scripts/accuracy-sweep/sweeps.json`). "Same requests as" means the sweep's code
sends byte-for-byte the same AI requests as the earlier sweep (Step 1); the caching proxy then
answers them without the model when the model is the same, but each sweep still parses the answers
with its own code. "Cutoff" is the confidence at which the sweep's app let the algorithm answer
alone.

| # | Date | Commit | What changed | Models | Cutoff | Same requests as |
|---|---|---|---|---|---|---|
| S0 | 2026-11-04 | `ce1d85f` | **Starting point:** the first algorithm and the first AI prompt (the last commit before `plans/algorithm-partial-match.md`); temperature 0.7 | stock Qwen3-0.6B, Qwen3-1.7B, Qwen3-4B-Instruct-2507 | none | |
| S1 | 2026-11-05 | `f7ff1da` | Algorithm: partial and fuzzy matching (`plans/algorithm-partial-match.md`, Steps 1-5) | stock | none | S0 |
| S2 | 2026-11-11 | `47e7eb1` | AI prompt, history lines, answer mapping and confidence; temperature 0.1 (`plans/improve-llm-suggestions.md`) | stock | 100 | |
| S3 | 2026-11-17 | `ccae8d8` | First fine-tunes, D3 (released 2026-11-19; `plans/fine-tune-qwen3.md`) | D3 1.7B and 0.6B; 4B stock | 100 | S2 |
| S4 | 2026-11-21 | `bf148a3` | Algorithm: history-based confidence, fuzzy pass by confidence (`plans/algorithm-confidence.md`) | D3; 4B stock | 95 | S3 |
| S5 | 2026-11-25 | `0c3342a` | Prompt: separate system prompt with no history (N3); lowercase history keys; fine-tunes R0v2, the first 4B fine-tune (`plans/improve-single-prompt.md`) | R0v2 | 95 | S4 with history |
| S6 | 2026-11-26 | `8423dd1` | Algorithm: original-language history (`plans/original-language-history.md`) | R0v2 | 95 | S5 |
| S7 | 2026-11-28 | `7c96a38` | Prompt: the ORIGINAL WORDS line with no history (OL2) | R0v2 | 95 | S6 with history |
| S8 | 2026-11-29 | `589a0fb` (today) | Fine-tunes R0v6 (1.7B, 4B) and R0v7 (0.6B), on more languages | R0v6, R0v7 | 95 | S7 |
| S8+ | 2026-11-29 | `589a0fb` | The same as S8, with the other books' history the app also reads (`jobs-books`) | R0v6, R0v7 | 95 | S8 with no history |

Releases only. The experimental fine-tunes (R0, R0v4, R0v5, R1, R1b) are left out.

Builds on disk (`llmTraining/outputs`, checked 2026-11-30): stock GGUF for all three sizes; D3
GGUF for 1.7B and 0.6B; R0v2, R0v6 and R0v7 GGUF. Quantization as released: 0.6B Q6_K, 1.7B and 4B
Q5_K_M; the stock 4B Q5_K_M was made in Step 2 (it had Q8_0 only).

## 4. Decisions

- **Old code runs as it was.** Each sweep runs that commit's `src/` in its own git worktree, compiled
  with its own babel settings. Every commit's `getBestSelections` takes the same request fields
  (checked in Step 2), and older code ignores the fields it does not know (`olHistory`, `olWords`),
  so all sweeps get the same requests and no conversion is needed.
- **One patch:** S0 to S2 have a fixed algorithm-first cutoff (S2: 100), which the
  `algorithmCertainConfidence` option could not change until 2026-11-17. `worktree.sh` raises S2's
  to 101 so its AI-only run asks the AI for every check; the cutoff is applied again when scoring.
- **The same server for every sweep:** `llama-server --seed 42 -np 1`, one request per call (the
  default of every sweep's app), GGUF builds. Each sweep sends its own commit's prompt and
  **temperature**: 0.7 for S0 and S1 (the app's default then), 0.1 from S2 (part of the
  `plans/improve-llm-suggestions.md` changes).
- **No alignment history (author, 2026-11-30).** No request gets the extra history the app adds from
  word alignments when "Use word alignments" (`llmUseAlignmentHistory`) is on. That history is added
  only in `src/Container.js` (`fetchAlignmentHistoryEntries`, `getSuggestionHistory`); the runner
  calls `getBestSelections` directly, and the requests hold only the case's history and its
  original-language history and words. (The case files themselves are built from alignments: each
  answer is the aligned target words, and the history is the aligned answers of earlier checks in the
  group, standing in for saved selections, since only 148 checks in the projects have a saved
  translationWords selection.)
- **Thinking was off in every sweep's code.** S0 already sent `/no_think` and
  `enable_thinking: false` (checked in the recorded requests), so no server setting is needed.
- **Caching proxy.** The runs go through `scripts/accuracy-sweep/ai-cache-proxy.js`, which answers a
  request it has seen before (same model, same body) from its cache. With the seed fixed the server
  is deterministic (Step 2: proxied answers equal direct ones), so the cache changes no answer,
  only the time. Timings are therefore not reported.
- **Spreadsheet format: Excel (`.xlsx`),** written by a Python script with `openpyxl` (installed in
  the git-ignored `llmTraining/.venv`). An `.ods` file needs its XML written by hand. Excel files
  open in LibreOffice, Numbers and Google Sheets.

## 5. Steps

### Step 1. Find and check the sweep commits (OFFLINE) — done 2026-11-30

- The commits of section 3 were chosen from the history of `src/utils` and `src/Container.js` and
  the plans' dates: S2 is the last commit of the `plans/improve-llm-suggestions.md` work (11-11),
  S3 the code when D3 was released (last commit before 11-20), S5 the end of 11-25 (N3, R0v2 and the
  lowercase keys), S8 today's head.
- Instead of judging "reuse" from diffs, each sweep's code was run against a stand-in server that
  recorded the requests, on the first 300 sample checks of each subset. Requests are byte-for-byte
  the same for S0 = S1, S2 = S3 = S4, S5 = S6, S7 = S8, and S4 = S5 and S6 = S7 with history. They
  change at S2 (the prompt rewrite and temperature 0.7 to 0.1), at S5 with no history (N3) and at
  S7 with no history (OL2). Parsing changed in some of the same-request steps, so answers are not
  copied between sweeps; the caching proxy (section 4) gives each sweep's code the same raw answers.

### Step 2. The time-machine runner (OFFLINE) — done 2026-11-30

- `__tests__/accuracySweepJobs.test.js` (`ACCURACY_SWEEP_JOBS=1`) builds the requests once, in
  `llm-eval-results/accuracy-sweeps/jobs/`: `known-hist`, `known-nohist` (55,803 each), `tamil-hist`,
  `tamil-nohist` (4,404 each), as `testCaseToSelectionOptions` builds them with same-project
  original-language history and glossed `olWords`, and `sample.json`. With
  `ACCURACY_SWEEP_OL_HISTORY=books` it writes `jobs-books/` for S8+ (the same sample). Its unit
  tests run in `npm test`.
- `scripts/accuracy-sweep/worktree.sh SWEEP COMMIT` makes
  `../checking-tool-wrapper-sweeps/<sweep>` (outside the repo, so jest here does not find its tests),
  links `node_modules`, applies the S2 patch and compiles `src` to `lib`. All nine are made.
- `scripts/accuracy-sweep/run-sweep.js --lib DIR --set SET --out FILE [--url URL --model MODEL]`
  runs one sweep's `getBestSelections` in plain Node 20 (so the old code calls the server with
  `fetch` as it did outside translationCore) on the sample's requests, and writes JSON lines that a
  rerun resumes. AI runs set `algorithmCertainConfidence: 101`. It stubs `.css` requires (an import
  of tc-ui-toolkit loads stylesheets).
- `scripts/accuracy-sweep/ai-cache-proxy.js` is the caching proxy; `sweeps.json` lists the sweeps.
- Smoke tests: every sweep ran the algorithm on 100 checks of three subsets and the AI (stock
  0.6B) on 20 checks with and without history, with no errors. Rough algorithm top-1 on the 100
  known-language checks with history: S0 69, S1 to S8 68; Tamil 49 (S0) to 59. Stock 0.6B with
  S0's prompt answered none of 20, e.g. English words for an Arabic verse (`"of Aaron",98`), which
  the old code rightly could not place in the verse: that is the starting point, not a runner
  fault.
- The stock 4B Q5_K_M GGUF is made.

### Step 3. Algorithm on every sweep (OFFLINE, minutes)

The sample, with and without history, for S0 to S8+.

### Step 4. AI sweeps (LIVE, about 26 hours of machine time)

One `llama-server` per build, the proxy in front, every sweep that uses the build run through it
(the repeats come from the cache). Model time, at the release scoring's speeds (0.6B about 75 ms,
1.7B 130 ms, 4B 280 ms per request; stock models may be slower): full runs for stock at S0 and at
S2, D3 (0.6B, 1.7B), R0v2 and R0v6/R0v7, and no-history-only runs for R0v2 at S7 and with-history
only for S8+. `scripts/accuracy-sweep/run-all.sh [algorithm|ai|all]` runs Steps 3 and 4 (started
2026-11-30; results in `llm-eval-results/accuracy-sweeps/results/<sweep>/<set>.<Algorithm|size>.jsonl`).

### Step 5. Score and build the spreadsheet (OFFLINE) — built 2026-12-01, 4B to fill in

Done as below, with two differences: the scorer is `scripts/accuracy-sweep/report.js` and **held out**
is one fixed set for every sweep and model: the 19 case files no released fine-tune (D3, R0v2, R0v6,
R0v7) trained on (from each `finetune-<release>/manifest.json`, `byProject` train and valid): the
benchmark projects, Tamil, Tajik and `vi_glt_rut_book_Door43-Catalog_en`. Rebuild after the runs with
`scripts/accuracy-sweep/report.js && llmTraining/.venv/bin/python llmTraining/accuracy_sheet.py`
(`openpyxl` 3.1.5 in `llmTraining/.venv`). Checks: S8 on Tamil matches the release scoring (1.7B
76.8% with history, 66.8% and 0.6B 43.4% without), and the S8+ algorithm on Tamil matches Part 2a
(69.8%).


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

- **Today's case files under old code.** History keys were lowercased on 2026-11-25. Older code
  compared case-sensitively, so it could score a little lower here than it did in the app at the
  time. The smoke test shows the old code runs; the size of this effect is not measured.
- **Stock-model rows depend on the server.** On a Mac, LM Studio's llama.cpp engine gave different,
  lower answers than plain `llama-server`, so only `llama-server` is used.
- **The sample.** 300 checks per file weights small projects more than the full data would.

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

