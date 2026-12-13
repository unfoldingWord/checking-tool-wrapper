# Combined suggestion quality: the right answer first, or at least second

Started 2026-12-12.

## Goal

In AI mode the app shows one list: the AI's options merged with the algorithm's by `mergeBestSelections` (`src/utils/LlmRequestQueue.js`). Checks the algorithm is certain about (`algorithmFirst`) show the algorithm's list alone. The goal is that the option closest to what the translator selects is **first in that list, or at least second**.

Earlier plans measured top-1, and sometimes top-3, of one path at a time. None measured top-2 of the list the user sees. This plan:
- sets that measure as the target;
- gathers what the other plans tried and proposed;
- lays out the steps that can still move it.

## Metric

On the saved runs of the release models (0.6B R0v7 Q6_K, 1.7B R0v6 Q5_K_M, 4B R0v6 Q5_K_M), for the sets `bench-test-sv` (3,447 checks), `ot-test` (1,434) and `tamil-test-sv` (4,369), 9,250 in all:
- **top-1, top-2 and top-3** of the merged list as the app builds it: certain checks, AI checks, and the fallback to the algorithm when the AI gives nothing.
- "Right" means the option's words are exactly the translator's aligned words, as in every earlier plan.
- **Closest when none is right.** Each check with no right option is sorted by how its best option differs from the answer: too short, too long, the right words at the wrong copy, partial overlap, or no shared word. This shows what kind of fix each miss needs.

The saved runs are on the backup drive: `/Volumes/T7-2nd/uW Llm Training/llm-eval-results/{benchmark,ot-test,tamil}/cases/results`.

## Baseline (2026-12-12, with the Step 8 contained-answer rule)

Measured with `npm run score:merged-list` (Step 0). It runs the algorithm with the real `getBestSelections`, merges the saved AI answers with the real `mergeBestSelections`, and compares occurrences. It also places repeated words as the app does when the verse is not aligned: by where the original-language quote sits in its verse (`placeSelectionsInVerse` with `olPlace`). The saved runs were placed by the check's occurrence only, so the scorer places their AI answers again.

**Placement changes the baseline.** With placement by occurrence only (`MERGED_LIST_PLACEMENT=none`, as the eval runs were made), the scorer gives the first offline count exactly: top-1 6,973 / 7,336 / 7,465, top-2 7,351 / 7,676 / 7,801. With the app's placement, top-1 rises +106 / +107 / +102 and top-2 +110 / +111 / +111. "The right words at another copy" falls from 186 to 75 for the 1.7B. The eval runs scored without it understate the app by about 1.2 points.

Original-language history (`MERGED_LIST_OL_HISTORY=same`), which the app gives the algorithm and the saved runs did not, changes little (measured with placement by occurrence):
- top-1: +3 / +7 / +3 (0.6B / 1.7B / 4B);
- top-2: −12 / −12 / −7.

| All 9,250 checks | 0.6B | 1.7B | 4B |
|---|---|---|---|
| top-1 | 7,079 (76.5%) | 7,443 (80.5%) | 7,567 (81.8%) |
| top-2 | 7,461 (80.7%) | 7,787 (84.2%) | 7,912 (85.5%) |
| top-3 | 7,477 (80.8%) | 7,799 (84.3%) | 7,926 (85.7%) |
| right answer anywhere | 7,477 (80.8%) | 7,800 (84.3%) | 7,926 (85.7%) |
| right answer missing | 1,773 | 1,450 | 1,324 |

| top-1 / top-2 by set, 1.7B | top-1 | top-2 |
|---|---|---|
| bench-test-sv | 83.6% | 86.8% |
| ot-test | 83.5% | 88.6% |
| tamil-test-sv | 77.0% | 80.7% |

The other models follow the same pattern. Bench top-2: 0.6B 83.1%, 4B 88.6%. Tamil top-2: 77.0% and 81.5%.

By path, 1.7B (right at rank 1 / 2 / 3 / missing):
- certain checks: 2,400 / 4 / 0 / 112
- AI checks: 5,043 / 340 / 12 / 1,278
- fallback: 0 / 0 / 0 / 60

### What this says

1. **Top-2 is already almost the ceiling.** When the right answer is in the list, it is first or second in all but 12-15 checks. Reordering the list can add at most **344 checks (3.7 points) to top-1** for the 1.7B, and nothing to top-2.
2. **To raise top-2, the right answer has to get into the list.** It is missing in 15.7% of checks for the 1.7B, and 88% of those (1,278) are AI checks.
3. **The AI gives one option.** The fine-tunes always answer one row (`plans/fine-tune-qwen3.md` L660; `plans/improve-single-prompt.md`: "0 of 835 with more"). So below the AI's answer, the list holds only the algorithm's options.

### The 1,450 checks with no right option (1.7B), by the closest option

| Closest option | Checks |
|---|---|
| too short, answer is contiguous in the verse | 469 |
| no shared word with the answer | 464 |
| too short, answer has a gap | 205 |
| too long | 121 |
| the right words at another copy in the verse | 75 |
| no options at all | 52 |
| same words, other order or count | 38 |
| partial overlap | 26 |

For the 0.6B the "no shared word" row is 769; for the 4B it is 328. The other rows are similar. "No shared word" is largest on Tamil (300 of 839 misses for the 1.7B). "Another copy" is now mostly Tamil (55 of 75); 19 are on bench-test-sv and 1 on ot-test.

- **Too short:** most are one word short. In the first offline count, 521 too-short options had 1 word where the answer had 2.
- **Almost never a history rendering.** The missing answer is a history rendering in only 128 checks (offline count), the same 128 for every model. So most missing answers are spans the history never held, usually a history rendering plus a word.
- **One word more or less.** In **428 checks**, the answer is the first or second option plus the verse word right before it (276) or right after it (152). It is the first or second option minus its first or last word in another **120**. The 0.6B has 466 and 65; the 4B has 391 and 167. Nearly all are on the first option. This is the largest bucket that a list-side change could reach.

Examples: `ٱلْمُعَلِّمُ` → `أَيُّهَا ٱلْمُعَلِّمُ` (Arabic); `கூடிவந்த` → `தாங்கள் கூடிவந்த` (Tamil); `மனம் மாறவேண்டும்` → `மாறவேண்டும்` (too long).

## What the plans already tried

Status: **A** = adopted in the app, **R** = tried and rejected, **M** = measured and not adopted, **P** = proposed and not tried, **D** = deferred.

### Merge and confidence (`plans/algorithm-confidence.md`)
- **A** Order the algorithm's options by `scoreSuggestionFromHistory` (Steps 3-4). Test AUC went from 0.789 to 0.874.
- **A** Skip the AI when the algorithm's confidence is 95 or more (Step 6). The 95-99 band is right 91% of the time for the algorithm, 86% for the AI.
- **M** Score the AI's answers from history (Step 5b). The first suggestion got 2.9-5.4 points worse; McNemar 297/107.
- **M** Scale or shift the algorithm's confidence in the merge (Step 8). No change moved top-1 more than ±0.4 points, and each gain for one model cost another.
  - The AI's 95s are right 72-76% of the time, so the AI is not better calibrated.
  - When the two top answers differ, the AI is right more often: 1.7B 618 against 272.
- **A** The contained-answer rule (Step 8): +12 / +15 / +6 top-1.
- **Out of scope by an earlier decision (Q4):** longer "plus more" selections, and finding answers that are not listed. The buckets above show that is where most of the gap now is.

### Placement (`plans/repeated-words-placement.md`)
- **A** Place repeated words by the original-language position. Right for 88.8% of repeated answers, against 64.3% by occurrence. Top-1 rose 1.3-1.4 points.
- **R (author)** A second suggestion on another copy of the same words.
- **D** Place answers while parsing the AI's answer; use the AI's other rows; let the model answer `word:n`.

### History sources
- **A** Original-language keys for the algorithm (`plans/original-language-history.md`, Steps 2-4). About +0.3 points, with fewer wrong answers at 95+.
- **A** History from the project's other books. On the eval sets it raises the algorithm (benchmark 60.4 → 62.6%, Tamil 61.2 → 69.8%; `plans/original-language-history-ai.md` 2a). The saved runs do not include it, so they understate the algorithm's options.
- **R** Order the AI's history lines by original-language match (O1), and OL-only renderings for the AI (O2): no gain.
- **R** Choose between the AI and the algorithm by original-language evidence (OL-AI Part 1): the AI won in every group.
- **A** The ORIGINAL WORDS line, only for requests without history (OL2; 0.6B retrained as R0v7). On requests with history it was rejected.
- **A (off by default)** Word alignments as history (`plans/alignment-history.md`). Algorithm top-1 +71 to +75 per set; 1.7B +14 and +25. The cost: more confident wrong answers (238 → 275).
- **D** The verse's own alignment as an `alignmentFirst` suggestion.

### Prompt (`plans/improve-llm-suggestions.md`, `improve-single-prompt.md`, `prompt-span-experiments.md`)
- **A**
  - History-line selection (C1);
  - answer-to-verse mapping with the 90 cap (C2/C3);
  - the copy-exactly rule (P3b);
  - the inflected-form example (P5);
  - a separate no-history prompt (N3);
  - the 70 cap without history (N5).
- **M/R** X1 (mark lines in or out of the verse) and X3 (GL verse).
- **M/R** X4/X4b: the algorithm's options in the prompt. +3.6 points on stock 1.7B, but a tie once retrained (R1b).
- **M/R** X5/X6, S1-S6, N1/N2/N4/N6/N34.
- **R** Span rule rewrites C0-C7: "the fine-tunes barely react to rule text", so span errors must be fixed by training.
- **R (author, speed)** Thinking mode. It was the largest prompt-side gain: stock 1.7B DEV 44.6 → 50.3%, at 165 → 6,073 ms median.

### Training (`plans/fine-tune-qwen3.md`, `improve-single-prompt.md` Steps 7-8A, `cipher-language.md`)
- **A** D3, then R0v2, then R0v6 (1.7B, 4B) and R0v7 (0.6B). Benchmark with history: 82.1% for the 1.7B.
- **R**
  - D2 (cases whose answer has words not in the history): the answers became too wide;
  - R1 (N34 + X4b);
  - R0v4, r64, full fine-tune, Qwen2.5-0.5B.
- **Fixed confidence labels:** 95, 75 and 55 by a fixed rule, never fitted to how often they are right.
- **Span errors of the fine-tune** (D3 TEST): 182 of 272 wrong answers. Too short 136, of which 103 miss one word; too long 46. Missing words on NEW-DEV: "of" 36, "the" 31, "a" 22.

## Proposed but not tried

1. **Cap rule B** (`prompt-span-experiments.md`): cap AI options that are not word for word a history rendering. In the merge at cap 60, stock 1.7B: 9 gained, 1 lost. Not checked on the fine-tunes.
2. **D2 with a smaller share,** or only cases without `historyInVerseButDiffers` (`fine-tune-qwen3.md`).
3. **Training labels with several ranked rows,** so the AI fills slot 2 (`prompt-span-experiments.md` §6).
4. **Training labels for inflected GL words that become analytic target phrases** ("of angels", "a seed").
5. **Measured confidence labels for training,** in place of 95/75/55.
6. **For the poisoned-history case:** require original-language agreement for 95+, or show the algorithm only when the AI agrees (`adversarial-suggestions.md`).
7. **Fold accents** when matching history to the verse.
8. **The C6 split of rule 3,** for too-long answers.
9. **For languages not in Qwen3's list:** use the algorithm, or a lower cap (`cipher-language.md`).
10. **Thinking mode in a background queue only.**

## Steps

### Step 0: a merged-list scorer in the repo (done 2026-12-12)
`npm run score:merged-list` (`__tests__/scoreMergedList.test.js`, helpers in `__tests__/helpers/mergedListHelpers.js`):
- For each case of each set it runs the algorithm with the real `getBestSelections`, then builds the list as the app does (`buildAppList`):
  - the algorithm alone when its top option reaches `ALGORITHM_CERTAIN_CONFIDENCE`;
  - the saved AI answer merged in with the real `mergeBestSelections`;
  - the algorithm alone when the AI gave nothing.
- It prints top-1/2/3, "anywhere" and the ranks by path.
- For each check with no right option, it prints how the closest option differs (`classifyMiss`) and whether option 1 or 2 is one word off (`findOneWordOff`).
- It saves the report, the tallies and one row per check and model, with the list, to `llm-eval-results/merged-list/`.

Settings are `MERGED_LIST_*` variables in the test's header. The saved runs are on the backup drive, e.g. `MERGED_LIST_ROOT="/Volumes/T7-2nd/uW Llm Training/llm-eval-results" npm run score:merged-list`, which takes about 16 seconds. `MERGED_LIST_OL_HISTORY=same|books` gives the algorithm the original-language history (and, with `books`, the other books' history). `MERGED_LIST_PLACEMENT` is `ol` by default: repeated words are placed by the original-language place, as in the app, using the OL bibles in `~/translationCore/resources`. `none` keeps the occurrence only, as the saved runs were made. `toFirstRun` moved from `repeatedPlacementRescore.test.js` to the helpers for this.

Its unit tests run in `npm test`.

`compare-prompt-variants.js` scores the AI's answer without the merge (`plans/original-language-history-ai.md`), so it cannot be the scorer.

Still to do for the measure: score sets whose AI runs were made with other-book history (`_ol-books`), so the AI's answers and the algorithm's options are both as in the app.

### Step 1: reorder the first two (ceiling 344 checks top-1, 1.7B) (done 2026-12-12)
Look for evidence that tells the 344 rank-2 checks from the 7,443 rank-1 ones. Step 8 found confidences cannot. Candidate evidence:
- original-language history agreeing with one option;
- the AI's answer matching a lower algorithm option;
- placement signals;
- the AI and the algorithm agreeing on part of the words.

Adopt only with gains on every model and no loss on Tamil.

#### Result (2026-12-12): one rule adopted, +9 to +14 top-1

**How it was measured.** The scorer gained `MERGED_LIST_EXPLAIN=1`, which saves each check's algorithm options with their `features` and the AI's options. I took every AI check where the right answer is first or second and the list has two options. A swap gains where the right answer is second and loses where it is first.

**What does not separate them.** The first table split the pairs by:
- where each option came from (AI, algorithm or both);
- how the two relate (one inside the other, overlapping, or no shared word);
- whether each is a rendering chosen before for the exact GL phrase.

No large cell gains. The biggest cells lose 2-10 times what they gain, e.g. AI first and algorithm second with no shared word: 1.7B 77 gained / 229 lost. "Algorithm above the AI, no shared word" gains for the 1.7B and 4B (19/11, 20/7) but loses for the 0.6B (7/22).

**The rule search.** I searched conjunctions of up to three conditions on:
- the sources and how the two options relate;
- each option's confidence band and the gap between them;
- whether each option is a history rendering (any key, or the exact key);
- the second option's algorithm features (path, exact key, count, repeated in the verse, neighbour, competing renderings);
- the GL phrase's length.

Of 648 rules that gain on every model with no set losing more than one, the best all reduce to the same thing. **Rule A:** when the second option is a rendering chosen before for this exact GL phrase, found word for word (the algorithm gives its words with `isExactHistoryRendering`), and the first option is not, swap them.

| Rule A, checks swapped right / wrong | bench | OT | Tamil | net | McNemar p |
|---|---|---|---|---|---|
| 0.6B R0v7 | 5 / 2 | 5 / 1 | 9 / 2 | +14 | 0.007 |
| 1.7B R0v6 | 6 / 5 | 2 / 2 | 8 / 0 | +9 | 0.093 |
| 4B R0v6 | 3 / 1 | 2 / 1 | 7 / 1 | +9 | 0.035 |

- **Same with original-language history.** The cells are identical with `MERGED_LIST_OL_HISTORY=same`.
- **The variant "the first option is not under the exact key by its text"** does worse on the held-out sets (1.7B 36 / 26).

**Held-out check.** The rule was found by searching these same checks, so it was tested on checks it was not chosen from: NEW-DEV (1,000) and FT-DEV (539) with the older D3 1.7B and 0.6B (`llmTrainingData/promptEval/results/*_prompt-baseline`; scored by pointing `MERGED_LIST_ROOT` at a folder whose `pe/cases` links to `llmTrainingData/promptEval`).
- 0.6B: 51 gained, 3 lost (+48, 948 → 996, 61.6% → 64.7%).
- 1.7B: 29 gained, 5 lost (+24, 1,027 → 1,051, 66.7% → 68.3%).

The older models gain more, probably because their own first answers are weaker.

**Adopted** in `mergeBestSelections`, after the Step 8 move. It swaps the first two when the second option's words are an algorithm option with `isExactHistoryRendering` and the first's are not. An option kept as the AI's copy is recognized by its words. Both options keep their confidences. Unit tests are in `__tests__/LlmRequestQueue.test.js`.

**Replayed with the real code** (`npm run score:merged-list`), top-1 (top-2 is unchanged):

| | 0.6B | 1.7B | 4B |
|---|---|---|---|
| all 9,250 checks | 7,079 → 7,093 (+14) | 7,443 → 7,452 (+9) | 7,567 → 7,576 (+9) |
| bench-test-sv | +3 | +1 | +2 |
| ot-test | +4 | 0 | +1 |
| tamil-test-sv | +7 | +8 | +6 |

**What is left.** For the 1.7B the right answer is still second in 335 checks. Nothing else found gains on every model, so the rest of the ceiling needs evidence these runs do not hold, or a better first answer. Reordering is close to done; the larger gains are in Steps 2-4.

### Step 2: one word more or less as a second option (ceiling 428 + 120, 1.7B) (done 2026-12-12: the edge-word option)
Add candidates for when the AI's answer or the algorithm's top option is short by one word: the option plus the word right before or after it in the verse, or the option minus one edge word. Each needs language-neutral evidence:
- the extra word sits next to the same rendering in other history renderings (the algorithm already computes `neighbourExtendsRendering`);
- or the extra word appears in the GL phrase's other renderings;
- or, for a trim, the shorter span is a history rendering.

Put the candidate in slot 2 (never 1) at first. Measure:
- how many checks gain top-2;
- how many lose a right option from slot 2 (344 are at risk).

This reopens Q4 of `plans/algorithm-confidence.md`, which needs the author's yes. It must not use target-language word lists (CLAUDE.md).

#### Result (2026-12-12): measured offline; the edge-word option is in the app (see below)

**Method.**
- The scorer's `MERGED_LIST_EXPLAIN=1` rows now also hold the verse's words as the app splits them (`verseWords`).
- For each check, offline, I built the four neighbours of option 1: the verse word before it, the word after it, and it without its first or its last word.
- Placing one second gains when it is right and the top two held no right answer. It loses when it pushes a right option 2 to third place.
- The offline compare lowercases and NFC-normalizes, close to but not exactly the app's `normalizePhrase`. Its counts are within a few checks of the scorer's.
- The analysis scripts are in the session's scratchpad, not in the repo.

**History is too weak as evidence.** For the 1.7B, option 1's neighbours hold the right answer in 476 checks (word before 255, after 135, trims 86). But placed blindly they are right only 1.6-7.4% of the time:
- the word before 3.0%, the word after 1.6%;
- without the first word 7.4%, without the last word 3.3%.

The history-based evidence the plan proposed barely helps, because the added word is seldom in any rendering of the group:
- The extra word at the edge of a history rendering: right 21%, but only 71 candidates.
- The extra word anywhere in the history: 14.7% of 143.
- A threshold policy on history cells, fitted on two sets and applied to the third, adds +34/-13 top-2 for the 1.7B, with the candidate shown right 15% of the time.
- The right added words are a long tail: 267 different words in 390 right answers. Some are clear patterns per project, e.g. Arabic `يَا` (vocative) right 11 of 11 times, Tamil `ஒரு` 14 of 36.

**The evidence that works: the project's own edge words.** In the same project's other checks (all groups, leaving out the check's own verse), count how often the translator *included* a word when it sat just before (or after) a selection, against how often they left it out. This is learned from the translator's selections, so it needs no word list.

For the 1.7B, the word before with an inclusion rate ≥ 0.5, seen ≥ 3 times, is right:
- 40.3% (62/154) on the release sets;
- 39.5% (51/129) on held-out NEW-DEV/FT-DEV with the D3 1.7B.

The word after by the same test is right 14% and 27%. Trims by the same test are inconsistent (without the first word, a dropped word never included: 35% vs 8%).

**Policy measured:** add the best qualifying candidate (by inclusion rate) as option 2, never first. If option 2 exists, it is pushed to third unless it is an exact history rendering (`notExact`; pushing those too loses a few more checks).

All verses of the project (a finished project):

| Policy | 0.6B | 1.7B | 4B | held 0.6B / 1.7B (D3) |
|---|---|---|---|---|
| before, rate ≥ 0.5, n ≥ 3 | +61/-5 (40% of 154 shown) | +62/-3 (41% of 153) | +48/-4 (33%) | +54/-7, +51/-3 (41%) |
| before, rate ≥ 0.34, n ≥ 3 | +74/-5 (31%) | +78/-3 (33% of 238) | +62/-5 (27%) | +62/-8, +58/-4 (43%) |
| before or after, rate ≥ 0.34, n ≥ 3 | +78/-5 (27%) | **+85/-5 (29% of 297)** | +71/-6 (25%) | +70/-9, +68/-6 (40%) |
| before or after, rate ≥ 0.25, n ≥ 3 | +93/-10 (20%) | +101/-9 (21% of 478) | +87/-12 (19%) | +76/-16, +73/-13 (30%) |

Only verses earlier in the book (a project being checked front to back, the pessimistic case):

| Policy | 0.6B | 1.7B | 4B | held 0.6B / 1.7B (D3) |
|---|---|---|---|---|
| before, rate ≥ 0.5, n ≥ 3 | +33/-4 (29%) | +31/-2 (29% of 108) | +30/-1 (28%) | +41/-8, +38/-2 (49%) |
| before, rate ≥ 0.34, n ≥ 3 | +42/-5 (27%) | +42/-3 (27% of 155) | +39/-2 (26%) | +44/-8, +38/-3 (43%) |
| before or after, rate ≥ 0.34, n ≥ 3 | +44/-5 (24%) | +47/-5 (25% of 191) | +44/-3 (24%) | +51/-8, +46/-5 (41%) |

- **Gain on every model and set.** The 1.7B with "before or after, ≥ 0.34" and all verses: bench +39, OT +16, Tamil +25.
- **Top-1 cannot drop:** the candidate is never placed first.
- **Size:** for the 1.7B, top-2 rises by about +0.5 points (earlier verses only) to +0.9 (all verses).
- **Cost:** a candidate is shown in 2-3% of checks, and 60-75% of those are wrong.

#### In the app (2026-12-12): the edge-word option, "before or after, rate ≥ 0.34, n ≥ 3"

The author chose the broader policy.

**Code.**
- `src/utils/edgeWordUtils.js`:
  - `countEdgeWords` counts a project's saved selections.
  - `getEdgeWordsForVerse` gives the counts of one verse's words from every other verse.
  - `addEdgeWordOption` builds the option and inserts it.
  - `readProjectSelectionEntries` reads every group's index file of the tool and book.
- `Container.js`, `getEdgeWordsForCheck`:
  - translationWords only.
  - Reads the current project's selections once per project and book, and again after a selection is saved.
  - Sends each request its `edgeWords`.
- `LlmRequestQueue.processNextRequest` adds the option after the merge or fallback, on every path: AI lists, certain (`algorithmFirst`) lists, fallback lists and algorithm-only lists. It goes in before the AI result is cached.
- **Settings in the code:**
  - `EDGE_WORD_MIN_SEEN` 3, `EDGE_WORD_MIN_RATE` 0.34. Note that 1 of 3 is 0.333, so it does not qualify.
  - The higher rate wins; before wins a tie.
  - The option is shown with confidence `EDGE_WORD_OPTION_CONFIDENCE` (30), or one below option 1 if that is lower.
  - It is marked `isEdgeWordSuggestion`.
  - It is not added when option 2 is an exact history rendering (by its own flag, or by the algorithm's copy of the same words), or when the list already has those words.
- **Not done:** counts from other projects in the same language (not measured).

**Real-code check** (`npm run score:merged-list`; the scorer builds each project's counts from its cases' first expected answers, `MERGED_LIST_EDGE_WORDS=all|earlier|none`). Top-1 is unchanged on every model. Top-2, 9,250 checks:

| | none | earlier verses | all verses |
|---|---|---|---|
| 0.6B R0v7 | 7,461 | 7,500 (+39) | 7,534 (+73) |
| 1.7B R0v6 | 7,787 | 7,829 (+42) | 7,867 (+80) |
| 4B R0v6 | 7,912 | 7,953 (+41) | 7,977 (+65) |
| algorithm alone (AI off) | 6,013 | 6,084 (+71) | 6,124 (+111) |

These match the offline net counts: 1.7B +85-5 = +80 with all verses, and +47-5 = +42 with earlier verses only.

- **1.7B by set (all verses):** bench +39, OT +16, Tamil +25.
- **Held-out** (NEW-DEV + FT-DEV, 1,539 checks), top-2, all verses / earlier verses only:
  - D3 0.6B: 1,111 → 1,172 / 1,154.
  - D3 1.7B: 1,160 → 1,222 / 1,201.
  - Algorithm alone: 846 → 911 / 891.
- **Real projects** are between the two cases: a translator who checks a book group by group has saved selections across the whole book for the groups already done.

### Step 3: the right words at another copy (75 checks, 1.7B, with the app's placement) (done 2026-12-12)
The author earlier turned down a second suggestion on another copy. Look first at why `placeSelectionsInVerse` chose the wrong copy in these 75 (55 of them Tamil). Then bring them to the author: fix the placement, or reconsider the second-copy option for these cases only. (The author chose: improve placement only, Q3.)

#### Result (2026-12-12): one placement rule, +14 top-1 for each model

**Why the copy was wrong.** For an unaligned verse the app takes the copy nearest the original-language (OL) place, as a share of the verse. That works poorly where the word order differs most from Greek and Hebrew: Tamil, which puts the verb last, was 74% right, against 85-98% for most other languages. In the app an aligned verse is placed by its alignment instead, so this is about unaligned verses only.

**Signals measured** (`WRONG_COPY_DUMP=1 npx jest --no-watchman __tests__/wrongCopyPlacement.test.js` writes the signals per check; the analysis scripts are in the session's scratchpad). On the 560 checks of the eval sets whose answer repeats, right copy:

| Signal | All | Tamil | Arabic |
|---|---|---|---|
| OL place (the app before) | 86.2% | 74.4% | 96.5% |
| occurrence alone | 64.8% | 74.0% | 58.9% |
| **occurrence when the OL verse has as many copies of the quote's word as the target verse has runs, else OL place** | **90.4%** | **84.3%** | 97.7% |
| a per-project map from OL place to target place, learned from the project's other answers | 81.8% | 65.0% | 96.5% |
| GL place (where the GL phrase sits in the GL verse) | 72.0% | 60.5% | 82.6% |

The count match makes the occurrence direct evidence: with two copies of the Greek word and two copies of the target words, the check's second occurrence is the second copy. The learned map did worse and was dropped.

**Checked on all case files** (`llmTrainingData`, 6,449 repeated answers): count match alone, 89.6% → 91.0% (175 gained, 82 lost, p 7e-9), but Russian (-2), Persian (-3) and Bengali (-1) a little worse. With a guard, that the nth copy lies within 0.3 of the OL place (`OCCURRENCE_MATCH_MAX_PLACE_DISTANCE`): 91.6% (153 gained, 25 lost) and no language worse; Tamil gains less (+11 instead of +22 checks). The guard was chosen on this data.

**In the app.**
- `getCheckOlCount` (`originalLanguageUtils.js`) counts the quote's first word in its OL verse.
- `Container.js` adds it to each request's `placement` (`olCount`).
- `placeSelectionsInVerse` takes the nth copy when the counts match and the guard holds, else the nearest copy to the OL place, as before.

**Real-code check** (`npm run score:merged-list`):

| | top-1 before → after | top-2 (no edge words) |
|---|---|---|
| 0.6B R0v7 | 7,093 → 7,107 | 7,461 → 7,475 |
| 1.7B R0v6 | 7,452 → 7,466 | 7,787 → 7,801 |
| 4B R0v6 | 7,576 → 7,590 | 7,912 → 7,926 |
| algorithm alone | 5,777 → 5,787 | 6,013 → 6,023 |

- By set, top-1: bench +5/+6/+5, OT -1 for each model (one check), Tamil +10/+9/+10.
- Wrong-copy misses for the 1.7B: 75 → 62. Without the guard, 33 of the 75 would have been fixed; with it, 13.
- With the edge-word option too (all verses): top-2 7,548 / 7,881 / 7,991.
- Held-out (NEW-DEV + FT-DEV, D3 models), top-1: 996 → 1,002 and 1,051 → 1,057; algorithm 735 → 737.

**Left:** the 62 still wrong are mostly Tamil checks where the counts differ or the guard blocks the move. Placing while parsing the AI's answer (`plans/repeated-words-placement.md`, Future) is still open.

### Step 4: a second row from the AI (for the 464 with no shared word, and the too-short ones) (done 2026-12-12: the runner-up answer from token probabilities, no retrain)
Retrain with labels holding a second row. For example: the algorithm's best other option when it differs, the history rendering one word shorter or longer, or the answer from another history key. Give each row a confidence measured on held-out data (proposal 5).
- This is the only step that changes the model, and the most costly.
- Run it after Steps 1-2 show how much a second slot is worth.
- Check it does not lower top-1 (D2 widened answers).

#### Result (2026-12-12): the cheap check, the model's runner-up answer from token probabilities

Before any retrain (Q4), I measured the answer the current 1.7B (R0v6 Q5_K_M) would have given next.

**Method** (`__tests__/aiSecondAnswer.test.js`, `AI_ALT=1`; 9,250 checks, about 70 minutes on llama-server with `-np 4`):
1. Send the app's prompt (`buildSingleRequestMessages`, kept equal to the app's by the exporter's parity test) to llama-server's `/completion` at temperature 0, with the top 5 token probabilities.
2. In the answer field (the closing quote included, which gives a longer answer), find where the runner-up token is most likely.
3. Force that token by its id and let the model finish greedily.
4. The scorer (`MERGED_LIST_AI_ALT`, `MERGED_LIST_AI_ALT_MIN_PROB`) parses that answer as the app does, places it, and puts it second on the AI and fallback paths when the runner-up token's probability is at least the cutoff. It is skipped when its words are already listed, or when option 2 is an exact history rendering. It goes in before the edge-word option.

**Only the single most likely branch.** Taking the next branch when the first is already listed did worse (+223 net against +284 at 0.5%, offline count). A listed runner-up agrees with the list, and the next branch mostly pushes a right option 2 down. Moving a listed runner-up from third to second changed about 30 checks, so that was dropped too.

**Offline sweep** (1.7B, most likely branch only, without the exact-history skip):

| Cutoff | Shown | Right when shown | Gained top-2 | Lost | Net | bench / OT / Tamil |
|---|---|---|---|---|---|---|
| 0.5% | 3,630 | 10% | 378 | 94 | +284 | +108 / +36 / +140 |
| 1% | 3,166 | 12% | 368 | 89 | +279 | +105 / +33 / +141 |
| 2% | 2,645 | 13% | 347 | 78 | +269 | +97 / +33 / +139 |
| 5% | 1,963 | 16% | 310 | 66 | +244 | +91 / +30 / +123 |

**Real code** (`npm run score:merged-list`). Top-1 is unchanged (7,466); top-2 out of 9,250:

| | no edge words | edge words, all verses |
|---|---|---|
| no runner-up | 7,801 | 7,881 |
| runner-up, cutoff 1% | **8,056 (+255)** | **8,098** (+217) |
| runner-up, cutoff 5% | 8,023 (+222) | 8,067 (+186) |

- **By set, cutoff 1%, no edge words:** bench 2,998 → 3,101, OT 1,270 → 1,303, Tamil 3,533 → 3,652. Tamil gains most, unlike the edge-word option.
- **Size:** the largest gain of this plan. With both options, the 1.7B's top-2 is 87.5%, up from 84.2% at the start of the plan, and the checks with no right option fall from 1,450 to 1,042.
- **Overlap:** the two options overlap. Edge words add +80 alone, but only +42 on top of the runner-up.
- **Cost:** at 1%, a runner-up is shown in about a third of checks, and is right 12% of the time. At 5%, in a fifth of checks, right 16%.
- **Not measured:** the 0.6B and 4B, and held-out data. The cutoff was chosen on these sets.

**What the app would need** (written before it was built; see "In the app" below):
1. **Token probabilities from the server.** OpenAI-style `logprobs` / `top_logprobs` on chat completions. Both servers translationCore uses give them (see "Server check" below).
2. **A second request** that continues the answer from the forced token. llama-server's `/completion` takes token ids. Over chat completions it would need an assistant prefill as text, and a runner-up token can be part of a character (seen in Bengali), so that path needs care.
3. **Changes in translationCore** (`electronite/queryAiApisFromMainProcess.js`) to pass the logprobs settings through, and return the probabilities, when queries go through `window.AiAPIs`.
4. **Cost:** one extra request for about a third of the checks, about 0.3 s each on this computer.

#### Server check (2026-12-12): which servers give token probabilities

translationCore talks to two kinds of server, both through streamed `/v1/chat/completions` (`electronite/queryAiApisFromMainProcess.js`):
- the llama-server it bundles (`electronite/llamaServerManager.js`, llama.cpp b12651, router mode over `~/translationCore/models`, with an API key);
- any OpenAI-compatible server at a URL, LM Studio by default.

Ollama is not installed here and was not checked.

**Probe results** (a one-off probe script, then `aiSecondAnswer.test.js` with the new `AI_ALT_MODE=chat`, `AI_ALT_MODEL` and `AI_ALT_KEY`):

| | bundled llama-server b12651 (router) | LM Studio 0.4.30, GGUF | LM Studio, MLX |
|---|---|---|---|
| `logprobs` + `top_logprobs` 5, not streamed | yes, with token `id` and `bytes` | yes, `bytes`, no `id` | yes, `bytes`, no `id` |
| same, streamed (as the app sends) | yes | yes | yes |
| final assistant message continued (prefill) | yes; the reply repeats the prefill | yes; the reply is only what follows | continues, but put `</think>` after it (stock Qwen3 0.6B) |
| `/completion` with token ids | yes, through the router (needs `model`) | no (`Unexpected endpoint`) | no |
| `/v1/completions` logprobs | yes | `logprobs: null` | `logprobs: null` |

**Does a text prefill find the same runner-up as the token-id branch?** Same 300 checks (first 100 of bench, OT, Tamil), most likely branch only, the 1.7B in `~/translationCore/models` (not the r0v6 build scored above):
- **Bundled server, chat prefill vs token ids:** when the forced start can be sent as text, the answer is the same (168 of 169). But a start that ends inside a character cannot be sent as text: that left out 61 of 100 bench and 70 of 100 Tamil checks (none in OT, which has Arabic and Vietnamese answers whose branch points fell on whole characters).
- **LM Studio, chat prefill:** it never gives a start that ends inside a character. Its token strings for partial characters seem to lose bytes, so the forced start is often a bare space, and the model then writes a number or `।` (e.g. `"খ্রীষ্ট 95"` where the token-id branch gives `"খ্রীষ্ট খ্রীষ্ট"`). Its first answers also differ from llama.cpp's in 4-11% of checks (known: LM Studio's engine on the Mac).
- **Wrong first answers fixed by the runner-up** (exact match of the answer field, not the app's scorer; small sample):

| | bench (18 wrong) | OT | Tamil (34 wrong) | all |
|---|---|---|---|---|
| bundled, token ids | 10 | 8 of 25 | 7 | 25 |
| bundled, chat prefill | 5 | 8 of 25 | 4 | 17 |
| LM Studio, chat prefill | 7 | 12 of 29 | 2 | 21 |

- 255 of 300 LM Studio checks failed with 4 requests at a time, while the model was loaded on demand. The cause was not looked at. All 300 ran one at a time.

**What this means for the app:**
- With the bundled llama-server, use `/completion` with token ids for the branch. translationCore owns that server, so the main process can call it directly. Over chat completions, more than half of the non-Latin branches are lost.
- With LM Studio, only the text prefill is possible. It works for Latin and Arabic script, and is much weaker for Tamil.
- Either way, translationCore's main process needs a new call: return the probabilities from the first request, and run the branch request.

#### In the app (2026-12-12)

**checking-tool-wrapper:**
- `src/utils/aiRunnerUpUtils.js`: finding the branch (`findRunnerUpBranch`), whole-character checks, and `addAiRunnerUpOption`, which the scorer now uses too.
- `getBestTWordSelectionWithConfidenceFromLlm` (single requests, thinking off, `lmOptions.runnerUp` not false):
  1. The first query asks for 5 top tokens. A server that refuses is asked again without them, and is not asked for them again in the session.
  2. **The second request is only made when the first query took less than 1.5 s** (`AI_RUNNER_UP_MAX_FIRST_QUERY_MS`), and only when the runner-up token is at least 1% likely (`AI_RUNNER_UP_MIN_PROB`).
  3. When the tokens have ids (llama.cpp), the answer is continued by token ids (`completeAiTokens`); if that fails, or there are no ids (LM Studio), as a text prefill, unless the start ends inside a character.
  4. The parsed answer is returned as `aiRunnerUp` (`{option, prob}`, the option marked `isAiSuggestion` and `isAiRunnerUp`), outside `bestSelections`.
- `getBestSelections` places it like the other options; `LlmRequestQueue` adds it on the AI and fallback paths, after the merge and before the edge-word option, as scored.
- Batches (`llmGrouping` above 1) get no runner-up.

**translationCore** (`electronite/`):
- `queryAiApiFromMainProcess` takes `topLogprobs` (and returns `tokenLogprobs` from the stream) and `prefill`.
- New `completeTokensFromMainProcess` and `window.AiAPIs.completeTokens` (`ai-apis:complete-tokens`, with `localServer`).
- `features`: `logprobs`, `prefill`, `tokenCompletion`. An older translationCore has none of them, and gets no runner-up.

**Checks:**
- `npm run score:merged-list` with the app's `addAiRunnerUpOption`: top-1 7,466, top-2 8,056 (no edge words) and 8,098 (edge words), the same as above.
- End to end (wrapper → translationCore's main-process code → server, 20 bench and 20 Tamil checks, temperature 0):
  - bundled llama-server: the same runner-up as the token-id measurement in all 40 (20 with one); 355 ms per check at the median, both requests included;
  - LM Studio: the same as the prefill measurement in all 40 (15 with one). The first check took 5.8 s while the model loaded, so it got no second request.

**Against a retrain** (Step 4 as first written): this gets a second AI answer from the shipped models without new training data. A retrain is only worth measuring if the app cannot get token probabilities from the servers people use.

### Step 5: smaller levers to re-measure on the merged list
- Cap rule B on the fine-tunes.
- Alignment history on.
- Thinking mode for a background pre-fetch.

None of these was measured as merged top-2.

## Decisions needed
- **Q1:** Is top-2 of the merged list (as measured above) the headline measure, with top-1 kept as a guard (no loss allowed)?
  - **Decided 2026-12-12 (author):** yes.
    - Top-2 of the merged list (`npm run score:merged-list`) is the headline measure.
    - Top-1 is the guard: no significant loss overall (McNemar), and no loss of more than a few checks on any set.
    - Both are reported for all three release models.
- **Q2:** Reopen "longer selections / unlisted answers" (Q4 of `algorithm-confidence.md`) for Step 2?
  - **Decided 2026-12-12 (author):** yes, measurement first.
    - Build the one-word-more/less options offline, as option 2 or 3, never first.
    - Measure them with the scorer: checks gained and checks lost for top-2, per set and model.
    - Bring the numbers back before any app change.
- **Q3:** Revisit the second suggestion on another copy (Step 3), or only improve placement?
  - **Decided 2026-12-12 (author):** only improve placement.
    - Study the 75 checks (55 of them Tamil) where the app's placement picks the wrong copy, and fix the rule if a pattern shows.
    - The 2026-12-01 decision stands: no second suggestion on another copy of the same words.
- **Q4:** Is a retrain for a second AI row (Step 4) in scope for this round?
  - **Decided 2026-12-12 (author):** conditional.
    - Do Steps 1-3 first, then decide using the scorer's numbers on what is still missing.
    - Before any retrain, try the cheap check: the current model's next most likely answer, from llama-server's token probabilities, scored in second place.
    - If a retrain follows, train the 1.7B only.

## Caveats
- One saved run per model, at temperature 0.1.
- The saved AI runs had no other-book or original-language history. The scorer can give the algorithm original-language history; the AI's answers stay as saved.
- The miss kinds compare words split at spaces, after the answer comparison's normalization. For scripts written without spaces, the kinds are rough.
- "Right" is exact equality with the aligned words. Answers the translator would accept but did not align count as misses (`improve-single-prompt.md`, Risk: the hand-check of 30 disagreements was never done).
