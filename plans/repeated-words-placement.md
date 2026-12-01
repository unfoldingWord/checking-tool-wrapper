# Plan: place suggestions at the right copy of repeated words

Written 2026-12-01 against commit `0b4f5a5` on branch `feature-mcleanb-add-suggestions-support`.
Status: Steps 1-4 done 2026-12-01 (rule S-ol, in the app with S-align first; see Results). Next: Step 5,
the end-to-end check.

From Finding 2 of `plans/adversarial-suggestions.md`: when a suggestion's words occur more than once
in the verse, the suggestion is often placed on the wrong copy, and the AI path shows it with high
confidence. This plan measures ways to choose the copy, then puts the best one in the app.

## 1. What we know

**How placement works now** (line numbers at `0b4f5a5`, `src/utils/checkingSuggestionsUtils.js`):
- Both paths find a rendering at its **first** match in the verse: the algorithm through its match
  functions (`findContiguousMatchPositions`, line 1666, and the others), the AI path through
  `resolveLlmPhraseInVerse` inside `parseLlmSelectionOptions` (line 3123). The models give words, not
  places.
- `getBestSelections` (line 5252) then calls `moveSelectionsToOccurrence` (line 1625; the call is at
  line 5368) when the check's `contextId.occurrence` is above 1: it moves the selection to the nth
  run of the same words, if the words are adjacent, were placed on the first run and the verse has n
  runs. `contextId.occurrence` is the occurrence of the check's **original-language** quote in its
  verse, so this assumes the nth original word is rendered by the nth target run.
- The algorithm lowers its confidence when its words occur more than once (`repeatedInVerse`, 0.5,
  in `scoreSuggestionFromHistory`, line 2048). The AI path has no such check.
- The UI applies the best suggestion whenever it has a confidence
  (`../tc-ui-toolkit/src/VerseCheck/CheckArea/index.js`, line 625, on branch
  `feature-mcleanb-add-suggestions-support`); there is no confidence threshold. So a lower confidence
  only changes the number the checker sees: **the fix has to be the placement itself.** It shows up
  to 3 numbered suggestions.

**Measured** (2026-12-01, `llmTrainingData/*.json`, the expected answers being the translators'
alignments; quick script, to be redone in Step 1):
- 8,623 of 60,207 checks (14.3%) have their answer at a later occurrence of its words (`word:2`).
- 4,635 checks have an answer whose words occur as a run 2 or more times in the verse. Today's rule
  (`contextId.occurrence`, else the first run) picks the right run in **66.1%** (3,062); the first
  run is right in 49.1%. By target language: Spanish 45%, Russian 57%, English 58%, Vietnamese 64%,
  Odia 79%.
- On the 2,167 later-occurrence checks of the accuracy sweep's S8 runs, top-1 is 24.7% (algorithm)
  to 47.3% (4B), and about 15% get the right words at the wrong place, nearly all at confidence 80+
  for the models.

## 2. Signals for choosing the copy

Each is available to `getBestSelections` in the app, or can be made so:

| Signal | What it says | In the app | In the case files |
|---|---|---|---|
| S-occ (today) | `contextId.occurrence` of the OL quote: the nth run | yes | yes |
| S-ol | Where the OL quote sits in its OL verse (word index / verse length): pick the run at the nearest relative place in the target verse | `Container.js` already loads the OL book for `olWords` (`getCheckOlWords`, `src/utils/originalLanguageUtils.js`) | no OL verse; Step 1 reads it from the newest `ugnt`/`uhb`, as `npm run add:ol-words` does |
| S-gl | Where the GL phrase sits in the GL verse, the same way | the GL verse is loaded for the GL phrase (`getAlignedTextFromBible`); not passed to `getBestSelections` today | no; `addGlVerses` in `__tests__/helpers/promptEvalCases.js` adds `glVerse` to cases |
| S-both | S-occ when the OL occurrence is above 1 (it is direct evidence), else the nearest of S-ol/S-gl | | |
| S-align | The project's own word alignment of the verse: the target words aligned to the check's OL quote (and occurrence) say which run it is (author, 2026-12-01: use it when it exists) | `getVerseAlignments` and `getAlignedTargetWords` in `src/utils/alignmentHistoryUtils.js` read it | it is where the expected answers come from, so it cannot be measured on them; see Step 2 |

S-align comes first whenever the verse is aligned: it is the translator's own statement of which
words render the quote. The other signals are for verses not yet aligned. Relative position is a weak signal across word orders (e.g. verb-final languages), so it is
measured, not assumed. No second suggestion on another place of the same words (author,
2026-12-01): the single suggestion is placed as well as possible.

## 3. Decisions

- **Offline first.** Placement happens after both paths answer, so every signal can be measured by
  re-placing the saved answers of the accuracy sweep's S8 runs (`llm-eval-results/accuracy-sweeps/results/S8/`)
  and rescoring them: no model runs, no retraining. Only the final check (Step 5) runs anything.
- **One function for both paths**, replacing the `moveSelectionsToOccurrence` call in
  `getBestSelections`, so the algorithm and the AI answers are placed the same way.
- **No prompt change and no retraining here.** Asking the model for a place (e.g. numbered verse
  words) would change the prompt the fine-tunes were trained on; that is a later option if this
  plan's gain is small.
- **Adopt a signal only if** it is right more often than S-occ on the repeated-run checks, with an
  exact McNemar p below 0.05, and does not lower top-1 on the other checks (it cannot change checks
  whose answer occurs once, so this guards the code path only).
- The **checks used**: every case file for the placement measure (placement is not learned, so
  trained-on checks are fair here); the held-out split reported separately as well.

## 4. Steps

### Step 1. The placement data and baseline (OFFLINE)

`__tests__/repeatedPlacement.test.js` (skipped unless `REPEATED_PLACEMENT=1`) builds, for every case
whose answer's words occur as a run more than once in the verse:
- the runs (word positions, with `getWordList` as the app splits words) and which one is right
  (from the expected `word:n`);
- `contextId.occurrence`;
- the OL quote's relative place in its OL verse (from `ugnt`/`uhb`; Strong's and occurrence as
  `getCheckOlWords` finds them);
- the GL phrase's relative place in the GL verse (`addGlVerses`; the GL bible as
  `buildLlmTrainingData.test.js` chooses it).

It writes `llm-eval-results/repeated-placement/cases.json` and prints, overall and by target
language, how often each signal picks the right run, and how often the right run is first or second
by each.

Done when: the S-occ rate reproduces section 1's 66.1% (within the rounding of the quick script's
run matching) and each signal has a rate.

### Step 2. Choose the rule (OFFLINE)

Compare S-occ, S-ol, S-gl and S-both pairwise (McNemar), overall, by language and on held-out files.
Record the table in this plan. Pick the rule for unaligned verses by the section 3 test; if none beats
S-occ, keep S-occ for them. S-align is not measured here (on these cases it is the answer); Step 3
checks only that it is used when present and that partial or missing alignments fall back to the rule.

Done when: the plan's Results section names the rule and its numbers.

### Step 3. The function and its unit tests (OFFLINE, `src` change)

`placeSelectionsInVerse(selections, wordList, placement)` in `checkingSuggestionsUtils.js`, where
`placement` holds what the rule needs (`occurrence`, and the OL/GL relative places when used):
- moves the selections to the chosen run, under the same safety rules as `moveSelectionsToOccurrence`
  (adjacent words, placed on the first run).

`getBestSelections` calls it for every option instead of `moveSelectionsToOccurrence`.
`Container.js` passes the extra placement fields with each job (the OL verse is already loaded there;
the GL verse needs passing if S-gl is chosen). Unit tests in `__tests__/checkingSuggestionsUtils.test.js`.

Done when: `npm test` passes, with tests for each rule case.

### Step 4. Rescore the saved answers (OFFLINE)

`scripts/repeated-placement/rescore.js` re-places the top answers of the S8 results (algorithm and
the three models' AI-only and combined) with the new function and rescores them with
`scripts/accuracy-sweep/report.js`'s scoring: top-1, wrong at 80+,
before and after, on the sweep sample, held out and all.

Done when: the numbers are recorded; top-1 on checks whose answer occurs once is unchanged.

### Step 5. Check with the code (OFFLINE, then LIVE)

- A worktree at the new commit (`scripts/accuracy-sweep/worktree.sh`); the algorithm on the sweep
  sample and on adversarial B3 (`scripts/adversarial/report.js`).
- The 1.7B on the sweep's repeated-run checks only (a few hundred requests; the proxy cache answers
  the rest), to confirm Step 4's estimate end to end.

Done when: the results match Step 4 within noise and are recorded.

## Results

### Steps 1-2 (2026-12-01): S-ol, the original-language place, chooses the copy

`REPEATED_PLACEMENT=1 npx jest --no-watchman __tests__/repeatedPlacement.test.js` over all 87 case
files (78,337 checks, after the 2026-12-01 additions): 6,738 checks (8.6%) have an answer whose words
occur as an adjacent run more than once in the verse. The OL place was found for all of them, the GL
place for 6,600. Share of checks where each signal picks the right run (and, against S-occ, the
checks right only with the signal / only with S-occ, exact McNemar p):

| Signal | All (6,738) | Held out (2,343) |
|---|---|---|
| S-occ, today's rule | 64.3% | 60.9% |
| S-first | 50.6% (159 / 1,078) | 52.4% |
| **S-ol** | **88.8%** (2,152 / 502, p 6e-242) | **90.0%** (835 / 154, p 1e-113) |
| S-gl | 70.7% (934 / 500, p 1e-30) | 68.6% |
| S-both | 87.9% (1,979 / 383, p 2e-258) | 88.6% |

By target language, S-ol against S-occ: Arabic 97.4 against 59.8%, Spanish 98.2 / 47.4, Russian
92.8 / 56.9, English 90.7 / 58.6, Vietnamese 87.8 / 66.1, Persian 86.9 / 62.3, Gujarati 85.7 / 75.3,
Bengali 84.6 / 72.1, Nepali 84.0 / 69.3, Odia 84.0 / 78.5, Telugu 82.5 / 67.9, Hindi 81.3 / 71.1,
Tamil 75.1 / 73.8 (p 0.83: no gain, no loss). S-both is a little better than S-ol for Hindi, Odia,
Nepali and Tamil, but worse overall: where the OL occurrence is above 1, the nth run is often not the
nth word's rendering, and the place does better.

**Decision: the rule for unaligned verses is S-ol**, falling back to S-occ when the OL place is not
found (the app has the OL verse for `olWords`). It beats S-occ by the section 3 test overall, on
held-out files and in every language but Tamil, where it is level. S-align comes first when the verse
is aligned. Since 8.6% of checks repeat their answer's words, moving from 64% to 89% right copies is
worth about 2 points of placement over all checks, for answers whose words are right; Step 4
measures the real top-1 gain on the saved answers.

### Steps 3-4 (2026-12-01): in the app; +1.3 to +1.9 points top-1 for the known languages

- `placeSelectionsInVerse` (`src/utils/checkingSuggestionsUtils.js`) replaces the
  `moveSelectionsToOccurrence` call in `getBestSelections`, for both paths: the run nearest the
  project's aligned words for the quote (`placement.alignedSelections`), else the run at the nearest
  share of the verse to the OL quote's place (`placement.olPlace`, from `getCheckOlPlace` in
  `src/utils/originalLanguageUtils.js`), else the check's occurrence. `Container.js` adds `placement`
  to each request (`getPlacementForCheck`: the OL book it already loads for `olWords`, and the verse's
  alignment read with `getVerseAlignments`/`getAlignedTargetWords`). `moveSelectionsToOccurrence` is
  kept (exported, tested). Unit tests in `__tests__/checkingSuggestionsUtils.test.js` and
  `__tests__/originalLanguageHistory.test.js`; Step 1's measure uses `getCheckOlPlace` now (on the
  case files after the same-verse change: 6,485 repeated-run checks, S-ol 88.9% against S-occ 64.6%).
- Step 4 (`REPEATED_PLACEMENT_RESCORE=1 npx jest --no-watchman __tests__/repeatedPlacementRescore.test.js`)
  put the saved top answers of the accuracy sweep's S8 runs back on the first run of their words and
  placed them by the new rule (the verse's alignment not used: the expected answers come from it).
  Top-1 on the sweep sample, before → after (AI with algorithm, as the app shows it):

  | Checks | Algorithm | 0.6B | 1.7B | 4B |
  |---|---|---|---|---|
  | Known languages, with history | 51.1 → 52.1% | 73.5 → 74.8% | 76.0 → 77.3% | 77.5 → 78.9% |
  | the same, held out | 55.1 → 56.7% | 70.8 → 72.5% | 75.2 → 77.1% | 77.4 → 79.3% |
  | Known languages, no history | (no answers) | 63.0 → 64.2% | 70.0 → 71.2% | 73.8 → 75.1% |
  | Tamil, with history | 61.2 → 61.3% | 72.0 → 72.1% | 76.8 → 76.9% | 77.8 → 77.8% |
  | Tamil, no history | (no answers) | 43.4 → 43.4% | 66.8 → 66.8% | 72.6 → 72.5% |

  Wrong answers at 80+ fell by 1.2-1.7 points for the models on the known languages with history
  (1.7B 12.4 → 11.2%), since the moved answers had been wrong with high confidence. Tamil is level,
  as Step 2 found. The app gains more where the verse is aligned (S-align), which this cannot measure.

## Future: parse the AI's answer onto the right copy (author, 2026-12-01)

Not part of Steps 3-5; a later plan, measured with the same data (`llm-eval-results/repeated-placement/cases.json`
and the S8 AI results). Today the AI path finds the answer's words at their **first** match while
parsing (`resolveLlmPhraseInVerse`, line 3032, called from `parseLlmSelectionOptions`, line 3123), and
only afterwards is the whole selection moved to another run, and only when its words are adjacent.
Ideas to measure, cheapest first:

1. **Place while parsing.** Pass the placement hint (S-align, else the OL place) into
   `parseLlmSelectionOptions`, so each answer is resolved to the right copy directly instead of
   being moved after. This also covers what moving cannot: answers whose words are not adjacent in the
   verse, and answers where only some words repeat (choose each repeated word's copy nearest the OL
   place, keeping the words in verse order and close together).
2. **Use the other rows.** A model often gives a longer row that includes a neighbouring word (e.g.
   `"se arrepintió Dios"` besides `"Dios"`); a row whose extra words occur only once fixes which copy
   the short answer means. Parse all rows first, then place the top answer where a longer row places
   the same words.
3. **Let the model say the copy.** Accept `word:n` (the form the expected answers use) or a short
   context in a row, if the model gives one. The fine-tunes were never shown either, so this needs a
   prompt change and retraining (`plans/fine-tune-qwen3.md`), and is the last resort if 1-2 leave much.

Each is scored on the repeated-run checks for the right copy, and on all checks for top-1, as in
Step 4.

## 5. Risks

- **Relative position across word orders.** OL, GL and target orders can differ a lot within a
  verse. Step 2 measures by language, and the rule can be limited to where it helps.
- **The expected occurrence comes from alignments**, which can be wrong or partial; a few "right"
  runs may not be what a checker would select.
- **Non-adjacent answers** are left as they are (as today): runs are only defined for adjacent words.

## 6. Open questions for the author

1. The second option puts the same words on another copy as the next suggestion. Is that useful in
   the UI, or confusing (two suggestions that read the same)? If the UI shows the place (e.g.
   highlights the words), it is clearer; the numbered list shows only text and confidence
   (`CheckArea/index.js`, line 1166).
   - answer (2026-12-01): no; don't add a suggestion for another place of a repeated word.
2. When the project's own word alignment of the verse exists, it says which copy renders the quote
   (it is where the expected answers come from). Should the app use it to place suggestions?
   - answer (2026-12-01): yes. Added as S-align (section 2), used first when the verse is aligned.
