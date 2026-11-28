# Plan: original-language history on the AI path

Started 2026-11-26, split out of `plans/original-language-history.md` (its Step 5). Status: Part 1
measured 2026-11-26: no rule preferring the algorithm by its OL evidence helps the shipped
fine-tunes, and the H2 check shows that dropping other lemmas' renderings (2b) would remove about
as many right answers as wrong ones, so 2b is not run. Next: 2a. Part 1 of that step (ordering the prompt's history lines by OL match, variant `O1`) was
measured there and gave no gain; this plan holds what is left.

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

## Open questions

- Later area: OL history with word alignments on (`llmUseAlignmentHistory`). Not measured: the
  evaluation data has no alignment-history cases, so it needs cases built with that history first.
- Do older projects record an OL version that matches the `ugnt`/`uhb` used for the lemma lookup?
  (Also open in the other plan.)
