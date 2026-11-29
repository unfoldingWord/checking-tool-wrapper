# Plan: original-language history on the AI path

Started 2026-11-26, split out of `plans/original-language-history.md` (its Step 5). Status: Part 1
measured 2026-11-26: no rule preferring the algorithm by its OL evidence helps the shipped
fine-tunes, and the H2 check shows that dropping other lemmas' renderings (2b) would remove about
as many right answers as wrong ones, so 2b is not run. Part 3a measured 2026-11-28: the ORIGINAL
WORDS line with English glosses (OL2) helps both shipped fine-tunes without history (+3.0 and +3.7
points on TEST-NOHIST) with no retrain; with history it is a wash. A run on 365 untrained cases
goes the same way (not significant alone; pooled p 0.003 and 0.004). OL2 is in the app for
no-history requests. Part 3b measured 2026-11-29: retraining on the line helps the 0.6B (+2.3-2.6
points without history; released as r0v7) but not the 1.7B, which uses it as well untrained; the line
on requests with history does not help (not adopted). Part 2a measured 2026-11-29: O2 with the
other books' history gives no gain (not adopted), but the other books' history raises the algorithm
a lot, so the evaluation sets understate the history the app sends. (In the other plan, Step 5's first part, ordering the prompt's
history lines by OL match, variant `O1`, gave no gain; this plan holds what was left.)

## Scope: first area, word alignments off

The first area of investigation (author, 2026-11-26) is improving the AI suggestions with OL
history **with word alignments off** (`llmUseAlignmentHistory`, the default): the AI and the
algorithm get the selection history only, and the algorithm also gets the OL tally of those
selections (same project and other books).

The evaluation data already matches this: the training-data builders read alignments only to find
each case's answer (`getAlignedTargetWords`), never as history, so every DEV/TEST run so far is
"alignments off". OL history with alignments on is a later area (see Open questions).

## Where things stand

- The algorithm gets original-language (OL) history in the app (`plans/original-language-history.md`,
  Steps 2-4): the same project's checks, the other books of every project the selection history
  reads (also where the GL bible lacks the book), and the word alignments when that setting is on.
- The AI prompt does not use it. It gains only indirectly: more answers reach 95+ and skip the AI,
  and the algorithm's options are merged into the AI's.
- `O1` (same history, lines ordered by OL match) changed few answers and gained nothing on the
  shipped fine-tunes `uw-tw-qwen3-1.7b-Q5_K_M`, `uw-tw-qwen3-0.6b-Q6_K` or stock Qwen3-1.7B
  (p ≥ 0.25 on DEV and TEST; table in the other plan, Step 5). Within the lines that fit the verse,
  the order barely matters to these models.
- So what is left: use the OL history around the AI rather than in its line order (Part 1, which
  needs no model runs), give the AI history it does not get today or leave out misleading lines
  (Part 2, same prompt format), or put the OL key itself in the prompt (Part 3, a retrain).

## Part 1: choosing between the AI and the algorithm with OL evidence (no model runs)

The app asks the AI on every check whose algorithm answer is below 95, then merges the algorithm's
options into the AI's and keeps the higher confidence for options both give. The algorithm's
OL features (`explainAlgorithm`: an OL form or lemma match, its count) are not used in that choice.

Offline, from saved runs (the `_ol-same` baseline results of the shipped fine-tunes on DEV and
TEST; the saved `_Algorithm_ol-same` results have no `features`, so the script reruns the algorithm
with `explainAlgorithm` and the same-project OL history, which is deterministic and needs no server):
1. On the AI-bound cases where the AI's and the algorithm's top answers differ, who is right, split
   by the algorithm's OL evidence (form match / lemma match / none, and its count) and its
   confidence band.
2. If some OL-backed group favours the algorithm clearly (on DEV, then confirmed on TEST), try a
   rule: prefer the algorithm's answer there, or skip the AI (a per-feature `algorithmFirst`, beside
   `ALGORITHM_CERTAIN_CONFIDENCE`). Score it with the app's fallback, as `compare-prompt-variants.js`
   does, and count wrong answers at 80+.
3. Check whether the confidences stay honest (the UI applies any suggestion with a confidence).

Cost: a script over existing result files; no server. Then redo it with the other-book history of
Part 2, step 1, which gives the algorithm more OL evidence.

**Measured 2026-11-26** (`npm run measure:ol-ai-choice`, `__tests__/olAiChoice.test.js`; report in
`llmTrainingData/promptEval/results/olAiChoice.report.txt`). The rerun algorithm's top answers match
the saved `_Algorithm_ol-same` ones on every case. The app's answer is scored as `LlmRequestQueue`
makes it (merged with `mergeBestSelections`, or the algorithm's alone when the AI gave none).

On the AI-bound checks where the AI and the algorithm both answer and differ (right answers, AI /
algorithm; DEV 1,500 and TEST 639 AI-bound checks):

| model, set | differ | OL form | OL lemma | no OL evidence |
|---|---|---|---|---|
| `uw-tw-qwen3-1.7b-Q5_K_M` DEV | 506 | 50 / 23 of 86 | 132 / 6 of 184 | 174 / 3 of 236 |
| `uw-tw-qwen3-1.7b-Q5_K_M` TEST | 221 | 11 / 9 of 31 | 36 / 3 of 57 | 55 / 12 of 133 |
| `uw-tw-qwen3-0.6b-Q6_K` DEV | 494 | 50 / 22 of 80 | 121 / 7 of 181 | 152 / 11 of 233 |
| `uw-tw-qwen3-0.6b-Q6_K` TEST | 241 | 10 / 11 of 35 | 32 / 12 of 68 | 49 / 14 of 138 |
| `qwen3-1.7b-stock-Q5_K_M` DEV | 419 | 19 / 69 of 109 | 22 / 42 of 136 | 31 / 42 of 174 |

- **No rule for the shipped fine-tunes.** When they disagree with the algorithm, the fine-tunes are
  right far more often in every group, also with OL evidence. No group of OL evidence x confidence
  band, or OL evidence x exact GL key x path, reaches the bar (≥ 10 disagreements on DEV where the
  algorithm is right ≥ 3 more times than the app). The closest is an OL form match on an exact-key
  verbatim rendering (DEV 21 vs 19, TEST 4 vs 1, for the 1.7B): too few cases to act on.
- Only the stock model is beaten by the algorithm where the algorithm has OL form evidence (DEV
  69 vs 19); the app does not ship it, and the fine-tunes replace it.
- **The merge** (`mergeBestSelections`) puts an option only the algorithm gave on top 12 times on DEV
  for the 1.7B (1 right) and 4 times on TEST (2 right): the app's top-1 on the AI-bound DEV checks is
  76.6% against the AI's own 77.2%. Small, but `compare-prompt-variants.js` scores the AI's answer
  without the merge, so its top-1 is slightly off from what the user sees.
- **Not adopted.** Rerun with the other-book history (2a) only if that changes the OL evidence a lot.

## Part 2: the same prompt format with OL history

### 2a: OL-only renderings in the prompt (variant `O2`), with other-book history

No retraining: `O2` keeps the app's prompt format and adds renderings only the OL history has,
shown as chosen for the GL phrase (`withOlHistoryOrder(true)` in `__tests__/helpers/promptVariants.js`,
`addOlRenderings` in `formatPreviousTranslations`, experiments only).

**Why it is worth a run.** With same-project OL history, O2 added lines to 11 DEV cases and no TEST
case, so it was not run. The OL history from other books is where the GL history loses renderings:
GL bibles with missing books (es-419, id and fa `glt`, ru `rlob`). There the algorithm gained
63.0% → 69.2% on the 227 held-out cases with lost history (Step 4). The AI sees none of that today.

**Expected size.** Small overall: the gains sit in a few es-419, ru, id and fa files.

Steps:
1. **Runner.** Add a cross-book mode to `buildRunOlHistories` (`__tests__/helpers/olHistoryHelpers.js`),
   e.g. `LLM_TRAINING_OL_HISTORY=books`, reusing how `__tests__/olCrossBook.test.js` builds the
   other books' history (training files of the same target language and resource id, same
   testament). Result files get `_ol-books`.
2. **GL history too.** The other books' checks also add GL-keyed history where the case file's GL
   bible keys them, which changes the baseline prompt. Decide whether the mode adds both (as the
   app does) and rerun the baseline with it; don't compare with the `_ol-same` runs.
3. **Algorithm.** Run it first with the new mode on DEV and TEST
   (`LLM_TRAINING_DATA_DIR=llmTrainingData/promptEval npm run run:llm-training-data`), since it
   decides which cases skip the AI. Count how many AI-bound prompts O2 changes before running models.
4. **Models.** Baseline and O2 on DEV and TEST, the same server and settings as Part 1 of the other
   plan (bundled `llama-server`, temperature 0.1, seed 42): the two shipped fine-tunes and stock
   `qwen3-1.7b-stock-Q5_K_M`.
5. **Compare** with `scripts/compare-prompt-variants.js -a <set>_Algorithm_ol-books.results.json`,
   overall and on the cases with lost history; also wrong answers at 80+.

**Result (2026-11-29): not adopted.** Run on the benchmark (`bench-test`, 3,479 checks) with the
release models (R0v6 1.7B and R0v7 0.6B GGUF, `llama-server`, temperature 0.1, seed 42) instead of
DEV and TEST; stock Qwen3 was not run.

- **Runner.** `LLM_TRAINING_OL_HISTORY=books` (`buildRunOlHistories(..., { mode: 'books' })` and
  `buildOtherBookHistories` in `__tests__/helpers/olHistoryHelpers.js`) reads the project's other
  books from the translationCore projects folder (`LLM_TRAINING_TC_HOME`, default `~/translationCore`)
  as the app does: their OL tallies, and the GL-keyed tallies (`glExtra`) where the first aligned GL
  bible keys them, added to the case's history. So the baseline prompt changes too, and these runs are
  compared only with each other. Unit tests in `__tests__/olHistory.test.js`.
- **Algorithm** (the history the app reads is larger than the case files'):

  | Set | Case-file history | + other books (`_ol-books`) |
  |---|---|---|
  | Benchmark (3,479) | 2,102 (60.4%) | 2,178 (62.6%) |
  | Tamil (4,404), same-project OL history | 2,695 (61.2%) | 3,072 (69.8%) |

  No-answer checks drop from 640 to 533 on the benchmark and from 967 to 439 on Tamil. The
  evaluation sets, built from one book at a time, understate what the app sends for projects with
  several books checked; the measured accuracies are likely low for those projects.
- **O2 changes few prompts:** 201 AI-bound benchmark prompts, 1 on Tamil (Tamil not run with models).
- **Models** (baseline against O2, both `_ol-books`, app's fallback to the algorithm):

  | Model | Baseline | O2 | Only baseline / only O2 | p | Wrong at ≥ 80 |
  |---|---|---|---|---|---|
  | R0v6 1.7B | 82.3% | 82.4% | 11 / 15 | 0.56 | 273 → 283 |
  | R0v7 0.6B | 77.8% | 78.0% | 9 / 17 | 0.17 | 310 → 315 |

  Both within noise, with slightly more confident wrong answers. With the other books' history the
  baseline itself is about where it is with the case-file history (82.1% and 77.4%).

### 2b: leaving out other lemmas' renderings (H2)

A group (e.g. *faith*: πίστις, πιστεύω, πιστός) can hold renderings of a lemma other than the
check's; the history lines show them all. A variant (`O3`) could drop or move down the renderings
the OL history only has under another lemma of the group. First measure offline how often a wrong
AI answer is such a rendering (Part 1's script); run the models only if that is a real share of the
errors.

**Measured 2026-11-26 (Part 1's script): not run.** AI top answers that the group's same-project OL
history has only under another lemma of the group, wrong / right:

| model | DEV | TEST |
|---|---|---|
| `uw-tw-qwen3-1.7b-Q5_K_M` | 40 of 330 wrong / 33 right | 10 of 255 wrong / 28 right |
| `uw-tw-qwen3-0.6b-Q6_K` | 42 of 388 wrong / 32 right | 13 of 283 wrong / 28 right |

Translators often render different lemmas of a group with the same words, so "only under another
lemma" does not mark a wrong answer: leaving those renderings out would cost about as many right
answers as it would fix on DEV, and more on TEST.

**Adopt** O2 if it wins on TEST for the shipped fine-tunes with no clear loss elsewhere.
Then it moves into the app's prompt (`formatPreviousTranslations` gets the OL tally from `selectionsData.olHistory`),
the parity tests (`promptVariants.test.js`, `buildFineTuneData.test.js`) change with it, and the
fine-tuning data is rebuilt for the next training run.

## Part 3: the OL key in the prompt (a retrain)

Showing the OL word (lemma, maybe form) in the prompt or in the history lines is a new format: the
fine-tuned models were not trained on it, so it needs new fine-tuning data and a retrain
(`plans/fine-tune-qwen3.md`, `llmTraining/`).

Only worth starting if Part 2 shows the AI uses OL-derived history, or if the algorithm's OL gains
(H2, telling a group's lemmas apart; H3, form) suggest the model could too. Before that:
- decide the format (a line per request with the OL lemmas; or OL keys on the history lines) and
  measure it on stock models first as a prompt variant;
- check the training data has the OL words (`olWords`, `npm run add:ol-words`) for every case, and
  how the no-history share should look;
- the cost: rebuild `build:finetune-data`, retrain the 1.7B (and 0.6B, 4B), rescore on TEST, new
  release builds.

### 3a: the OL words as a prompt variant, before any retrain (started 2026-11-28)

The author asked to test it on the models as they are first. Never tested before:
`plans/improve-single-prompt.md` left the OL quote out unmeasured (small models read Greek and
Hebrew script poorly; the GL verse carries the position).

- **Variants** (`withOlWords` in `__tests__/helpers/promptVariants.js`; the app's prompt unchanged):
  an `ORIGINAL WORDS (Greek|Hebrew):` line under GATEWAY PHRASE, with the field described in both of
  the app's system prompts (history and no-history) and shown in every example (ἐκκλησία G1577,
  πιστεύω G4100, ἄρρωστος G732).
  - `OL1`: each word's lemma and Strong's number, e.g. `ORIGINAL WORDS (Hebrew): אֲדֹנָי (H136)`.
  - `OL2`: OL1 plus the lexicon's short English gloss, e.g. `ἐκκλησία (G1577) "an assembly,
    congregation, church"`.
- **Data:** every DEV, DEV-NOHIST, TEST and TEST-NOHIST case has `olWords`, so every request gets the
  line; `testCaseToSelectionOptions` puts them on the job and `getBestSelections` on the AI request
  (`olWords`, eval only, like `glVerseText`). The glosses are the `brief` of translationCore's English
  lexicons (`~/translationCore/resources/en/lexicons/ugl`, `uhl`; `__tests__/helpers/olGlossHelpers.js`):
  every word of the four sets has one, except the 170 of 4,393 Hebrew words with a lettered Strong's
  number (`H5945b`, "Most High"), whose lexicon entry is the plain number's ("elevation"), so OL2
  leaves their gloss out. Hebrew briefs are short (median 6 characters), Greek ones longer (median 17).
- **Runs** (`llm-eval-results/ol-words-20261128/run.sh`): the span plan's server and settings
  (bundled `llama-server` build 12651, router over `llmTraining/outputs/eval-models`, port 8080,
  temperature 0.1, seed 42) and same-project OL history (`LLM_TRAINING_OL_HISTORY=same`, as the
  app). Stock Qwen3-1.7B Q5_K_M, Qwen3-0.6B Q6_K and Qwen3-4B-2507 Q4_K_M on DEV and DEV-NOHIST; the
  shipped fine-tunes `uw-tw-qwen3-1.7b-Q5_K_M` and `uw-tw-qwen3-0.6b-Q6_K` on TEST and TEST-NOHIST,
  since DEV may hold cases they were trained on. Baselines rerun where no `_ol-same` one existed.
- **Adopt** only as a retrain candidate (Part 3): a stock-model gain shows the models can use the
  line; the fine-tunes were not trained on it.

**Measured 2026-11-28** (25 runs, 04:46-06:45; logs, `compare.txt` and the server version in
`llm-eval-results/ol-words-20261128/`). Top-1 as the app shows it (fallback to the algorithm), against
the app's prompt, with the paired counts (right only in baseline / only in the variant) and exact
McNemar p; then the split by the GL phrase's length:

| model, set | OL1 | OL2 | 1-word phrases, OL1 / OL2 | 2+-word phrases, OL1 / OL2 |
|---|---|---|---|---|
| fine-tune 1.7B, TEST | 67.3 → 67.4% (17 / 18, p 1.0) | 67.3% (18 / 18, p 1.0) | 71.1 → 74.2% (0 / 12, **p 0.0005**) / 73.9% (1 / 12, **p 0.003**) | 64.0 → 61.5% (17 / 6, **p 0.035**) / 61.5% (17 / 6, **p 0.035**) |
| fine-tune 1.7B, TEST-NOHIST | 53.4 → **56.0%** (27 / 49, **p 0.015**) | **56.4%** (34 / 59, **p 0.012**) | 56.0 → 60.6% (p 0.004) / 61.1% (p 0.002) | 51.1 → 52.0% / 52.3% (n.s.) |
| fine-tune 0.6B, TEST | 63.8 → 62.8% (23 / 14, p 0.19) | 64.1% (15 / 17, p 0.86) | 69.1 → 67.8% / 70.1% | 59.2 → 58.3% / 58.8% |
| fine-tune 0.6B, TEST-NOHIST | 37.4 → 37.0% (45 / 42, p 0.83) | **41.1%** (43 / 74, **p 0.005**) | 37.3 → 38.6% / **46.0%** (14 / 48, **p 2e-5**) | 37.4 → 35.6% / 36.7% |
| stock 1.7B, DEV | 38.5 → **41.4%** (64 / 107, **p 0.001**) | **41.7%** (66 / 113, **p 0.0006**) | 45.8 → 45.8% / 46.8% | 34.6 → 39.0% (**p 0.0001**) / 38.9% (**p 0.0003**) |
| stock 1.7B, DEV-NOHIST | 16.7 → **11.3%** (64 / 24, **p 2e-5 worse**) | **8.7%** (82 / 22, **p 3e-9 worse**) | 23.0 → 15.5% / 12.4% | 12.8 → 8.8% / 6.4% |
| stock 0.6B, DEV | 39.3 → 38.9% (50 / 45, p 0.68) | 38.1% (56 / 39, p 0.10) | | |
| stock 0.6B, DEV-NOHIST | 1.2 → 0.5% (p 0.27) | 0.9% (p 0.79) | | |
| 4B, DEV | 53.7 → **55.5%** (57 / 85, **p 0.023**) | 54.6% (75 / 89, p 0.31) | 59.1 → 59.3% / 58.7% | 50.7 → 53.5% (**p 0.009**) / 52.4% |
| 4B, DEV-NOHIST | 40.9 → **45.5%** (35 / 69, **p 0.001**) | **44.3%** (48 / 73, **p 0.029**) | 52.7 → 54.1% / 53.4% | 33.8 → 40.3% (**p 0.0004**) / 38.8% (**p 0.017**) |

Other measures (baseline → OL1 / OL2):
- **No option** (the AI gave none): fine-tune 1.7B TEST-NOHIST 29 → 20 / 16; fine-tune 0.6B
  TEST-NOHIST 87 → 64 / **25**; stock 1.7B DEV 378 → 570 / 595 and DEV-NOHIST 158 → 326 / 430 (it
  gives up far more often); 4B DEV-NOHIST 59 → 81 / 102.
- **Wrong at ≥ 80** (with history; no-history answers are capped at 70): fine-tune 1.7B 99 → 98 / 97;
  fine-tune 0.6B 95 → 102 / 100; stock 1.7B 576 → 385 / 410; 4B 440 → 428 / 453.
- **Median time:** fine-tune 1.7B TEST 144 → 183 / 186 ms (+27%), TEST-NOHIST 188 → 197 / 206;
  0.6B +3-5 ms; LM Studio and translationCore's own llama-server were running during the runs, so
  the times are noisier than in the earlier plans.

What it shows:
- **Unlike every rewording tried before, the shipped fine-tunes use this line without a retrain**
  (H4 of the span plan: rule text barely reached them). It is new information, not new wording.
- **Without history it helps both shipped fine-tunes:** OL2 +3.0 points for the 1.7B (p 0.012) and
  +3.7 for the 0.6B (p 0.005), mostly on one-word GL phrases (0.6B +8.7, p 2e-5), and they give up
  less often. OL1 helps the 1.7B (+2.6, p 0.015) but not the 0.6B: for the small model the English
  meaning is what matters.
- **With history it is a wash for the fine-tunes:** the 1.7B gains on one-word phrases (+3.1, 0 / 12)
  and loses as much on multi-word ones (−2.5, 17 / 6), so the total does not move. The multi-word
  loss looks like a span effect: one Greek word for several GL words may pull the answer shorter
  (too-short answers 136 → 153 with OL1). Not checked case by case yet.
- **Stock models are mixed:** the stock 1.7B gains with history (+3 points, fewer confident wrong
  answers) and loses badly without (it answers `"",0` far more often); the stock 0.6B does not change;
  the 4B gains on both sets, most without history (+4.6 with OL1).
- **Caveats:** 20 comparisons, so p 0.01-0.03 alone is weak (Bonferroni at 0.05 would need
  p < 0.0025, which only the split rows reach); TEST has been used by several plans; the 4B's best
  variant (OL1) differs from the fine-tunes' (OL2).

**Candidates, not adopted yet:**
- **OL2 for no-history requests only** (as N4 was built): a prompt change the shipped fine-tunes gain
  from without a retrain (+3.0 and +3.7 points on TEST-NOHIST). Confirm on a set not used before
  (e.g. `ftdev-nohist`/`newdev-nohist`, if the current fine-tunes were not trained on their cases)
  before it goes in the app: the app would need the check's OL words on the job (`getCheckOlKeys`
  already finds them in `Container.js`) and the lexicons.
- **The ORIGINAL WORDS line in a retrain** (Part 3): with history the fine-tunes already gain on
  one-word phrases; training could keep that and teach the multi-word spans.

**Confirmation run 2026-11-28** (`llm-eval-results/ol-words-20261128/run-confirm.sh`,
`compare-confirm.txt`): `llmTrainingData/promptEval/newdev-nohist-fresh.json`, the 365 cases of
`newdev-nohist` that are not in the shipped fine-tunes' training or validation data
(`finetune-r0v2/*.meta.jsonl`; TEST is the only set wholly outside it). Narrow: 4 projects, 342 of
the cases with an English target (`en_ult_jos`, `en_ult_luk` with a Russian GL, `en_ult_gal` with an
Arabic GL), where every model does poorly.

| fine-tune | baseline | OL1 | OL2 | no option, baseline → OL1 / OL2 |
|---|---|---|---|---|
| 1.7B | 24.7% | 24.9% (11 / 12, p 1.0) | 27.1% (10 / 19, p 0.14) | 22 → 17 / **2** |
| 0.6B | 15.6% | **12.6%** (18 / 7, **p 0.043 worse**) | 17.3% (17 / 23, p 0.43) | 105 → 109 / **57** |

- **OL2 goes the same way, but not significantly** on this set alone (+2.4 and +1.7 points); the
  0.6B's gain is again on one-word GL phrases (11.1 → 16.9%, 3 / 15, p 0.0075), and both give up far
  less often. Pooled with TEST-NOHIST (paired counts summed): 1.7B 44 / 78, **p 0.003**; 0.6B 60 / 97,
  **p 0.004**.
- **OL1 does not hold up for the 0.6B** (worse here, p 0.043; pooled 63 / 49, p 0.22) and only weakly
  for the 1.7B (pooled 38 / 61, p 0.027). The English meaning is the part that helps.
- More answers are too short with OL2 (1.7B 138 → 156, 0.6B 102 → 151): answers it used to leave
  empty now come back, often as one word of a multi-word expected answer.

**Status: OL2 adopted for single requests with no history (author, 2026-11-28).** The gain is about
2-4 points on two independent sets for both shipped fine-tunes, significant when pooled.

**In the app (2026-11-28):**
- `buildTranslationOptionsPrompt` takes the check's `olWords` (7th argument); for a single request
  with no history lines and at least one word it uses `LLM_SINGLE_NO_HISTORY_OL_SYSTEM_PROMPT` (the
  no-history prompt with the ORIGINAL WORDS field and example lines, byte for byte OL2's) and adds the
  line under GATEWAY PHRASE (`formatOriginalWordsLine`). Requests with history lines, batches, and
  checks whose OL words are not found send what they sent before (two fixed no-history prompts, both
  cached by the server).
- `Container.js` puts `olWords` on each job: `getCheckOlWordsWithGlosses` (`originalLanguageUtils.js`)
  finds the quote's words in the OL book the history already loads, and `getOlLexiconGloss` reads
  each gloss from `resources/en/lexicons/ugl|uhl/<newest>/content/<n>.json` (cached per session; no
  gloss for a lettered Hebrew number or a missing lexicon, so the line falls back to word and number).
- Eval and training data: `testCaseToSelectionOptions` adds the glosses the same way
  (`addGlosses`), the fine-tuning exporter passes `olWords`, so its no-history examples get the line;
  `beforeOL` keeps the earlier prompt for the variants built on it. Unit tests check that the app's OL
  prompt equals OL2's, that baseline sends what OL2 sent without history, and that the app sends the
  exporter's prompt.
- **Gate run** (`llm-eval-results/ol-words-20261128/run-app.sh`, the app's code path with no prompt
  override): both shipped fine-tunes give the same top answer as the OL2 runs on all 835
  TEST-NOHIST checks (1.7B 56.4%, 0.6B 41.1%), and the same as the earlier baseline on all 835 TEST
  checks (none of which has an empty history).
- **Not changed:** stock Qwen3-1.7B did worse with OL2 without history (DEV-NOHIST 16.7% -> 8.7%):
  users who point the app at the stock 1.7B instead of the fine-tunes lose on those checks. The 4B
  gained (+3.4); the stock 0.6B did not change.

### 3b: retraining on the ORIGINAL WORDS line, and the line with history (2026-11-28/29)

Against the r0v6 release (`plans/improve-single-prompt.md`, Step 8A), on its benchmark (3,479 checks:
the first 835 TEST checks plus Arabic Luke) and on Tamil (4,404 checks, a language in no training
project); llama-server, temperature 0.1, seed 42; logs in `llm-eval-results/r0v7/`. First `npm run
add:ol-words` filled the 12 data files built before the builder wrote `olWords` (Hindi, Odia, the
newer Nepali files, Spanish GLT Esther), so every case has them.

**R0v6 untrained, with the app's prompt** (the line on no-history requests): without history the
1.7B goes 77.4 → 78.6% on the benchmark and 61.9 → 66.8% on Tamil; the 0.6B 59.8 → 61.3% and
33.4 → 41.1%.

**R0v7** (`lora-r16-r0v7*.yaml`): R0v6's data rebuilt with the app's prompt, so the 2,384 no-history
examples carry the line and nothing else changes (same examples, same order). Its test projects
must name Tamil and Tajik too (`LLM_FINETUNE_TEST_PROJECTS` replaces the default list; the first
build put them in training). R0v7 against R0v6, both with the line where the app sends it:

| Model | Set | R0v6 → R0v7 (only R0v6 / only R0v7, p) |
|---|---|---|
| 1.7B | benchmark, history | 82.1 → 81.3% (108 / 81, p 0.058) |
| 1.7B | benchmark, no history | 78.6 → 78.0% (183 / 162, p 0.28) |
| 1.7B | Tamil, history | 76.8 → 76.8% (125 / 123, p 0.95) |
| 1.7B | Tamil, no history | 66.8 → 65.9% (296 / 257, p 0.11) |
| 0.6B | benchmark, history | 77.4 → 77.4% (137 / 139, p 0.95) |
| 0.6B | benchmark, no history | 61.3 → **63.9%** (270 / 363, **p 0.0003**) |
| 0.6B | Tamil, history | 72.0 → 72.0% (113 / 112, p 1.0) |
| 0.6B | Tamil, no history | 41.1 → **43.4%** (310 / 410, **p 0.0002**) |

The 1.7B uses the line as well without training on it (its with-history dip is on examples that
did not change, so likely run-to-run variation of training); the 0.6B gains 2.3-2.6 points more
from training, and gives up less (Tamil empty answers 48 → 16). **Release: R0v6 1.7B and 4B, R0v7
0.6B** (`make_release.sh` takes the run per model).

**Step 3 untrained: the line on requests with history too** (variant `OL2` with the history prompt),
R0v6 against the app's prompt (no line with history):

| Model | Set | without → with the line (p) | wrong ≥ 80 | median ms |
|---|---|---|---|---|
| 1.7B | benchmark | 82.1 → 82.2% (56 / 57, p 1.0) | 260 → 272 | 118 → 130 |
| 1.7B | Tamil | 76.8 → 76.6% (129 / 121, p 0.66) | 310 → 314 | 162 → 174 |
| 0.6B | benchmark | 77.4 → **76.5%** (83 / 51, **p 0.007 worse**) | 279 → 294 | 68 → 77 |
| 0.6B | Tamil | 72.0 → 71.7% (82 / 67, p 0.25) | 350 → 355 | 88 → 99 |

As on the earlier models: one-word GL phrases gain a little and multi-word ones lose (1.7B, first 835
checks: 76.2 → 77.5% and 68.5 → 66.4%), with more confident wrong answers and about 10% more time.
**Not adopted**, and not worth a retrain: the line helps where there is no history; with history
lines it adds nothing.

## Open questions

- Later area: OL history with word alignments on (`llmUseAlignmentHistory`). Not measured: the
  evaluation data has no alignment-history cases, so it needs cases built with that history first.
- Do older projects record an OL version that matches the `ugnt`/`uhb` used for the lemma lookup?
  (Also open in the other plan.)
