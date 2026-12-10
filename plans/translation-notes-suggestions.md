# Plan: translationNotes suggestions

Started 2026-12-07. Status: plan only; nothing built yet. Decided 2026-12-07 (author): the AI uses
the same fine-tuned models as tW, and both the AI and the algorithm use the tW selection history of
the original-language words inside the tN quote (Decisions 4 and 6, Step 4).

## Goal

Offer auto-select suggestions in translationNotes (tN), as translationWords (tW) does now. The
suggestions come mainly from:

1. **Word alignment history** (user selectable, as the "Use word alignments" checkbox is for tW,
   `plans/alignment-history.md`): what the translators aligned to the same original-language
   words elsewhere, and what is aligned to the check's quote in the current verse.
2. **translationWords history**: the tW selection history (and tW alignment history, when that
   setting is on) for the original-language words that are in the tN quote, used by both the AI
   and the algorithm.
3. **translationNotes history**: other tN checks' selections. It is unclear how much this adds;
   measure it (Step 6) before relying on it.

**Word alignments have two roles; keep them apart (clarified 2026-12-09).** The test and training
cases always take their expected answers from the word alignments. As a suggestion source, alignment
history is used only when alignment data exists and the user has turned it on, and many languages have
no aligned books. So alignment history goes under its own keys in the case files, every result is
reported with and without it, and the suggestions must stand on their own without it.

## What exists now (checked 2026-12-07)

- **The suggestion code already runs with any `toolName`.** `Container.js` passes `toolName` to
  `fetchPreviousSelectionData` and `fetchAlignmentHistoryEntries`, and `generateKey` includes
  it. Nothing excludes tN.
- **But the history is keyed for tW and is wrong for tN.** It is read per group
  (`index/<toolName>/<book>/<groupId>.json`) and keyed by the GL phrase. A tW group is one word
  (`faith`), so its history is that word's renderings. A tN group is a category
  (`figs-metaphor`, `figs-explicit`), so its history would mix the renderings of unrelated
  phrases. tN needs history keyed by the quote's words, gathered across all groups.
- **The UI is probably not on for tN (inferred, not verified).** translationCore's
  `src/tC_apps/translationNotes/src/locale/English-en_US.json` has no `suggestions` strings,
  while the translationWords and wordAlignment locale files do. Check how tc-ui-toolkit and the
  tN tool turn the suggestions UI on before Step 7.
- **tN quotes are long.** `contextId.quote` is usually an array of `{ word, occurrence }`,
  including separators such as `־`. `TN_MAX_SELECTIONS` is 10 (tW: 4).
- **Saved tN selections hardly exist locally.** In `~/translationCore/projects`: 101,943 tN
  checks, 25 with selections (16 in `es-419_tpl_eph_book`). tW: 104,745 checks, 144 with
  selections. So alignments must provide both the history and the eval answers, and there is
  almost nothing to measure the alignment-vs-selection agreement on.
- **Alignments cover most tN quotes.** Quick count (a Python script in the session, not in the
  repo; same rules as `getAlignedTargetWords`) over the 81,018 tN checks with an array quote, in
  projects with alignment data:

  | Quote alignment in the check's verse | Checks | Share |
  |---|---|---|
  | aligned exactly to the quote's words, with target words | 57,942 | 71.5% |
  | aligned exactly, but no target words | 3,209 | 4.0% |
  | all quote words aligned, but merged with other original words | 5,183 | 6.4% |
  | some quote words not aligned | 14,541 | 17.9% |
  | verse not aligned | 143 | 0.2% |

  Another 20,925 checks have a string quote (not counted). The 57,942 usable checks are in 60
  projects and 16 target languages (most: ar 8,255, ta 6,846, hi 6,494, en 6,097, vi 5,351).
  Their answers are long: 2-3 target words for 37%, 6 or more for 28%, 11 or more for 5%.
  Top groups: figs-explicit 8,762, figs-metaphor 5,997, figs-activepassive 4,621, figs-idiom
  4,123, figs-metonymy 3,804.
- **Reusable code.** `getQuoteWords` and `getAlignedTargetWords` (`alignmentHistoryUtils.js`)
  already handle array quotes. `getCheckOlKeys` / `countOlSelections`
  (`originalLanguageUtils.js`) key history by lemma and surface form. `placeSelectionsInVerse`
  places repeated words. The algorithm (`getBestTWordSelectionWithConfidenceAlgorithm`) searches
  renderings with gaps and out of order, which tN answers will need.

## Decisions to confirm

1. **Key the history by the original-language quote, not the group.** Recommend: the quote's
   lemma sequence (and surface forms) from the newest `ugnt`/`uhb`, with sub-spans as a fallback.
   The GL phrase can be a second key, as for tW.
2. **The current verse's alignment (the "verse alignment suggestion").** This is not about saved
   tN selections. If the translator has aligned the verse being checked in wordAlignment, the
   target words aligned to the tN quote's original-language words are very likely what the
   checker would select, so they can be offered directly (this is Step 5 of `plans/alignment-history.md`, deferred for tW). For tN
   it is the strongest source we have: usable for ~72% of checks. Recommend doing it first, under
   the existing `llmUseVerseAlignment` design (its own checkbox), shared with tW.
3. **How sure the verse alignment suggestion is.** Saved tN selections are what it would be
   checked against, and with only 25 we cannot measure how often the alignment equals what a
   checker would select. Options: use the 144 tW selections as a proxy, ask the
   team for projects with more checked tN, or offer the alignment without auto-apply until
   measured. Recommend: no auto-apply until measured.
4. **Same models as tW (decided 2026-12-07).** The AI path uses the shipped tW fine-tunes
   (`uw-tw-qwen3-1.7b-Q5_K_M`, `uw-tw-qwen3-0.6b-Q6_K`) with the existing prompts, so no new
   model is needed to start. The risk: they were trained to find one tW rendering (tW allows at most 4
   selections, `DEFAULT_MAX_SELECTIONS`), while tN answers are longer (6+ target words for 28% of the usable checks), and the history
   lines will cover only parts of the quote. Measure in Step 6; a tN fine-tune (Step 8) only if
   they fall short.
5. **tW history by original-language word (decided 2026-12-07).** Both the AI and the algorithm
   get the tW selection history of the original-language words in the tN quote (Step 4).
6. **The note text.** `occurrenceNote` bolds the GL words (`**trespasses** and **sins**`) and
   gives alternate translations. It may help the AI find the span. Test it as a prompt variant in
   Step 6; don't add it by default.

## Steps

### Step 1: tN eval data

**Started 2026-12-08.** The AI already gives good tN suggestions with the 1.7B tW fine-tune (author),
so test and training data come first. `npm run build:tn-training-data` (`buildLlmTrainingData.test.js`
with `LLM_TRAINING_TOOL=translationNotes`) writes to `llmTrainingData/translationNotes/`, apart from
the tW files. The history is what the app gives tN today: earlier answers of the same tN group,
keyed by GL phrase. Cases also keep `contextId.occurrenceNote`. First file:
`vi_glt_tit_book_unfoldingWord_en.json`, 100 cases from 13 groups out of 157 tN checks in 28 groups
(the rest: quote not aligned exactly, group with 2 or fewer answered checks, or first answered check of
its group, which has no history). Answers: 1-3 words 38, 4-6 33, 7 or more 29.

`history_tw` (added 2026-12-08): each tN case also has the tW history of the original-language words in
its quote, under its own key so `history` stays what the app sends today. It holds the aligned answers
of the project's tW checks (any group) whose quote lemmas all occur in the tN quote, other than checks
in the same verse, keyed by GL phrase like `history`. With the current project's tW checks only, 22 of
the Titus cases got one (25 more matched only tW checks in their own verse, left out as they give the
answer away; 53 had no Titus tW word in the quote). Since 2026-12-08 the tW checks come from every
project with the same language and resource id (`vi_glt_*`: 1co, heb, luk, rut, tit; 6,350 tW checks
with an aligned answer), each book's GL phrases from its own GL bible book. The other projects' part is
kept apart in `history_tw_other_books`, so results can be compared with and without it; `history_tw`
is the same project only. 22 of the 100 cases have `history_tw`, 43 `history_tw_other_books`, 46 either
(the two together: median 3 GL phrases and 5 renderings; at most 46 and 94, for the long greeting in 1:4;
the prompt shows at most 10 lines).

All Vietnamese projects built 2026-12-08 (their manifests name no tN GL, and their notes are English,
so `LLM_TRAINING_GL_LANG=en LLM_TRAINING_GL_OWNER=unfoldingWord`):

| File | Cases | Groups | `history_tw` | `history_tw_other_books` | either |
|---|---|---|---|---|---|
| `vi_glt_1co_book` | 1,506 | 48 | 805 | 646 | 889 |
| `vi_glt_heb_book` | 1,148 | 44 | 492 | 667 | 694 |
| `vi_glt_luk_book` | 2,748 | 61 | 1,708 | 1,565 | 1,931 |
| `vi_glt_rut_book` | 148 | 29 | 68 | 0 | 68 |
| `vi_glt_tit_book` | 100 | 13 | 22 | 43 | 46 |

Ruth gets no other-books history: the other Vietnamese projects are NT, so no lemma matches. Ruth first
gave 79 cases: 79 other checks were dropped only because Hebrew tN quotes list the maqaf `־` as a word,
which alignments never hold. `getQuoteWords` now leaves it out of quote arrays and splits quote strings
at it (also used by the app's alignment history and OL words; tests added). The tW case files of OT
projects in `llmTrainingData` were built before this and may gain checks when rebuilt. The Luke file is
32 MB, mostly `history` (the earlier answers of large tN groups such as figs-explicit).

**Algorithm baseline (2026-12-08).** `LLM_TRAINING_DATA_DIR=llmTrainingData/translationNotes npm run
run:llm-training-data`; results in `llmTrainingData/translationNotes/results/`. It uses `history` only
(what the app sends tN today); `history_tw` and `history_tw_other_books` are not read yet.

| File | Cases | Top-1 | Top-3 | No answer |
|---|---|---|---|---|
| 1co | 1,506 | 13% | 15% | 1% |
| heb | 1,148 | 12% | 14% | 2% |
| luk | 2,748 | 10% | 11% | 1% |
| rut | 148 | 2% | 2% | 4% |
| tit | 100 | 18% | 18% | 3% |
| total | 5,650 | 11% | 13% | 1% |

Top answers against the expected words (a script in the session, not in the repo): 617 exact, 1,755
too short (a subset of the expected words), 22 too long, 243 partly overlapping, 2,947 with no expected
word, 66 no answer. Mean word precision 45%, recall 23%. By the top answer's confidence: 0-19: 3,646
answers, 1% right; 20-39: 1,062, 6%; 40-59: 380, 25%; 60-79: 172, 81%; 80-99: 244, 84%; 100: 80, 94%.
So the confidence separates well: the few answers at 60 or more are mostly right, and the rest come
from the tN group's unrelated GL phrases. The answers are short because the history renderings are
short and nothing assembles a span from parts (Step 4c).

**Quote separators (2026-12-08).** Greek tN quotes in parts list `&` as a word, like the Hebrew maqaf,
and alignments never hold it, so those checks were dropped too. With the `getQuoteWords` fix the files
were rebuilt: 1co 1,889 cases, heb 1,384, luk 3,048, rut 148, tit 106; 6,575 in all (925 more, every
earlier case kept). The table above is from before; the rebuilt baseline is in the next table.

**tW history in the algorithm (2026-12-08).** `LLM_TRAINING_TW_HISTORY=same|books` adds a case's tW
history to its `history` at run time (`__tests__/helpers/twHistoryHelpers.js`, `addTwHistoryToCase`);
`LLM_TRAINING_TW_PARTS` picks `raw` (`history_tw`, plus `history_tw_other_books` with `books`),
`combos` or `both`. Combos (author's idea): from the case's `tw_parts` (added to the case files: tW
renderings by the original-language words they are for, in quote order), one rendering of each part
for different words (a multi-word tW part first), in every order of the parts with the quote order
first, keyed by the tN GL phrase; at most 4 parts, 3 renderings each (2 with 4 parts), 300 combos; the
count is the smallest count combined. Results (scored by a script in the session; prec/rec are the mean
word precision and recall of the top answer):

| Run | Top-1 | Top-3 | Prec | Rec | Answers >= 60 | right | Answers 100 | right |
|---|---|---|---|---|---|---|---|---|
| baseline (`history` only) | 9.8% | 11.5% | 45.7% | 22.9% | 508 | 85.0% | 80 | 93.8% |
| same, both | 12.0% | 14.1% | 62.7% | 30.5% | 691 | 76.8% | 122 | 90.2% |
| books, raw | 11.8% | 14.0% | 66.8% | 30.8% | 629 | 83.3% | 135 | 90.4% |
| books, combos | 10.7% | 12.4% | 51.4% | 26.7% | 627 | 75.1% | 89 | 91.0% |
| books, both | 12.7% | 15.0% | 66.1% | 32.1% | 744 | 75.7% | 135 | 90.4% |

- Best: books + both, +2.9 points top-1 over the baseline. The raw tW renderings give most of it;
  the combos add about 1 point.
- Combos reach few cases: only 1,598 of 6,575 have tW renderings for two or more different words. On
  those, top-1 goes from 1.4% (books, raw) to 5.0-5.5% with combos. In only 425 of them does every
  part's rendering appear in the expected answer; in 881 only some do and in 292 none. Even when all
  appear, the answer usually has words between the parts (e.g. `với hy vọng chắc chắn về sự sống đời
  đời` for `ἐπ’ ἐλπίδι ζωῆς αἰωνίου`), which a combo can't hold: that needs the span assembly of Step 4c.
- Confidence gets worse: answers at 60 or more were right 85.0% of the time in the baseline and 75.7%
  with books + both. Combos are keyed by the tN GL phrase itself, so the algorithm treats them as
  exact-key history. Since the UI auto-applies suggestions, check this before using combos in the app
  (e.g. key them apart, or lower their weight).

**Span assembly (Step 4c, built 2026-12-08).** `assembleSpanOptions` in `src/utils/spanAssemblyUtils.js`
(not exported from `src/index.js` yet; unit tests in `__tests__/spanAssemblyUtils.test.js`) finds each
part's renderings in the verse (exact words in a row, else by `wordSimilarity`), picks one placement for
as many parts as possible (at most 6 parts, 4 placements each) with at most `max(3, quote words)` verse
words between them, then the shortest span, and returns: the extended span (one verse word added for
each quote word outside the parts, on the same side, the Greek article not counted), the span from the
first part to the last, and the parts' words alone. Confidence (provisional): 80 x the share of quote
words the parts cover, less 5 per word between parts; the plain span 3 less when there is an extended one,
the parts alone 10 less. In the runs, `LLM_TRAINING_TW_SPANS=1` merges them into the algorithm's options
(`addSpanOptions` in `twHistoryHelpers.js`: same words keep the higher confidence; best 3 kept). Needs at
least two parts found in the verse.

| Run | Top-1 | Top-3 | Prec | Rec | Answers >= 60 | right |
|---|---|---|---|---|---|---|
| books, raw | 11.8% | 14.0% | 66.8% | 30.8% | 629 | 83.3% |
| books, raw, span (no extension) | 12.9% | 15.3% | 66.9% | 32.5% | 697 | 80.9% |
| books, raw, span | 13.0% | 15.7% | 66.7% | 32.8% | 697 | 80.8% |
| books, both | 12.7% | 15.0% | 66.1% | 32.1% | 744 | 75.7% |
| books, both, span | **13.4%** | **16.0%** | 66.2% | 33.3% | 777 | 74.5% |
| same, both, span (no extension) | 12.4% | 14.6% | 62.8% | 31.1% | 707 | 76.1% |

- Spans add about 1 point top-1 (13.4% best, against 9.8% for what the app sends tN today).
- Spans are made for few cases: books + raw gave a span top answer 282 times, right 31%; a span option
  was right in 115 cases. With the extension, 211 extended spans: 29 exact, 103 still too short,
  27 too long, 44 overlapping wrongly. Plain spans (406): 86 exact, 300 too short.
- Too short is the main failure: the answer holds words for quote words no tW part covers (e.g.
  `không có` for "there is no", `cho` for "to", `Nguyện` for a wish), and the target word order does not
  always follow the quote's, so adding words on one side often picks the wrong ones.
- The span confidences are too high for how often they are right (31% on top); they need fitting
  before any app use.
- The algorithm path is limited by the history: tW parts cover only some of a tN quote's words. The
  next measure is the AI (1.7B tW fine-tune), which the author reports already does well on tN, with and
  without the tW history lines.

**AI baseline (2026-12-08).** The released 1.7B fine-tune (r0v6, GGUF Q5_K_M from
`llmTraining/outputs/release-gguf`, SHA-256 `6f757aed…`; the `eval-models` copy `c1b04b6b…` is an older
release) on translationCore's bundled `llama-server`, seed 42, temperature 0.1, one request per query, on
what the app sends tN today (`history` only). Results `<file>_uw-tw-qwen3-1.7b-Q5_K_M.results.json`.
r0v6 trained on the tW cases of these five Vietnamese projects, so it has seen their verses (not their tN
answers); a held-out language is needed for a clean measure.

| File | Cases | Top-1 |
|---|---|---|
| 1co | 1,889 | 48% |
| heb | 1,384 | 50% |
| luk | 3,048 | 49% |
| rut | 148 | 9% |
| tit | 106 | 62% |
| total | 6,575 | 48.5% (with the app's fallback to the algorithm) |

- Against 9.8% for the algorithm. Top-3 is the same as top-1: the AI gives one option.
- Word precision 92.7%, recall 78.6%. Wrong answers: 2,422 too short, 246 too long, 295 overlapping,
  319 no expected word, 55 no answer.
- By answer length: 1-3 words 70.6% right, 4-6 48.5%, 7 or more 33.1%.
- By the algorithm's confidence: the 80 cases at 100 and 245 at 95-99 are answered by the algorithm
  (93.8% and 85.7%); below that the AI wins by far (45.3% against 3.5% at 1-59). Any
  `ALGORITHM_CERTAIN_CONFIDENCE` from 80 to 100 gives the same 48.5%.
- AI confidence of the top answer: 90 or more, 709 answers, 69.5% right; 60-89, 957, ~33%; below 60,
  4,065, 45.9%. Not calibrated for tN.
- **Ruth (9%): the GL phrases are cut short.** `getAlignedText` (tc-ui-toolkit) compares the quote's
  Hebrew words with the ULT's alignment words exactly, but they are in different Unicode normal forms:
  `בָּר֥וּךְ` in the tN quote equals the ULT's only after NFC. So "Blessed" is missing from "he by
  Yahweh", and "Do not" stands for `Đừng để bị phát giác`. Fix in tc-ui-toolkit (normalize both sides),
  then rebuild the OT files. It may also affect the GL quote translationCore shows for OT tN checks, and
  tW Hebrew GL phrases (not checked).

**Ruth NFC fix (2026-12-09).** 227 of the 418 alignment words of the ULT's Ruth 2 (v90-v92) are not NFC;
all 957 tN quote words of `vi_glt_rut` are. Fixed in two places:
- tc-ui-toolkit (`../tc-ui-toolkit`, `getAlignedText` in `src/VerseCheck/helpers/checkAreaHelpers.js`):
  compares the NFC forms of the quote and alignment words (`normalizeWordForMatch`). Not released yet.
- checking-tool-wrapper: `matchQuoteToAlignedWords` (`src/helpers/gatewayLanguageHelpers.js`) rewrites the
  quote's words in the form the alignment uses before calling `getAlignedText`, in
  `getAlignedTextFromBible` and `getAlignedGLText`, so the fix works with tc-ui-toolkit 6.2.8 and
  whatever version translationCore ships.

Rebuilt `vi_glt_rut`: 194 cases (was 148; the 46 new checks had no GL phrase before), 114 of the 148
GL phrases changed (e.g. "he by Yahweh" → "May he be blessed by Yahweh"), mean 3.8 → 6.4 words. The tW
file of `vi_glt_rut` rebuilt the same (0 of 159 GL phrases changed), so only tN quotes were affected.
`es-419_est_rut` and `ar_avd_1sa` are no longer in the projects folder, so their tW files were not checked.

| Ruth | before (148) | after (194) |
|---|---|---|
| Algorithm | 2.0% | 4.6% |
| Algorithm, tW books both + span | 3.4% | 6.2% |
| AI 1.7B r0v6 | 8.8% | 36.1% |

All five files (6,621 cases): algorithm 9.8%, tW books both + span 13.3%, AI 49.0% (was 48.5%).
`uw-tw-qwen3-1.7b-Q5_K_M.byAlgorithmConfidence.json` now holds only the Ruth run.

**AI with tW history (2026-12-08).** Same setup with `LLM_TRAINING_TW_HISTORY=books LLM_TRAINING_TW_PARTS=raw`
(the tW renderings, same project and other books, added to `history`, so they become history lines in
the prompt): 45.1% top-1 with the app's fallback, against 48.5%. Paired, by exact words (a script in the
session; it scores the baseline 49.2%, as it compares words without the runner's `normalizer`): 413
cases right only without tW history, 182 only with it, exact McNemar p ≈ 1e-21. On the 4,334 cases with
tW history 47.7% → 42.4%; the 2,241 without are unchanged (52.2%). On the cases with tW history, too-short
answers go from 1,737 to 2,042: the model, trained to pick one history rendering, answers with a tW
word's rendering instead of the whole phrase. Word recall 78.6% → 75.4%.

So the raw tW history should not go to the AI with the shipped prompt and models. It helps the
algorithm (+2 points) but the AI answers far better without it. Options: give the AI the span or combo
renderings for the whole quote instead (not measured), keep tW history for the algorithm only, or train
on tN cases with tW history lines (Step 8).


- Build tN cases the way the tW training data is built (`__tests__/buildLlmTrainingData.test.js`,
  see the `llm-eval-training` skill): for each tN check with an exact alignment, `expected` is
  `getAlignedTargetWords`.
- Keep the 57,942 usable checks; record the others by reason (as in the table above) so the
  coverage is reproducible.
- Split by project, as the tW data is, so history from other projects is fair. Leave out the
  check's own verse from every history (it holds the answer).

### Step 2: current-verse alignment as a suggestion

- `alignmentFirst` option from `getAlignedTargetWords` for the check's quote, returned without
  the AI or the algorithm (design in `plans/alignment-history.md`, Step 5).
- Check that tc-ui-toolkit shows and applies non-contiguous selections of up to 10 words, and
  what happens with answers over `TN_MAX_SELECTIONS`.
- For the "merged with other original words" case (6.4%): measure whether offering the whole
  merged alignment, at a lower confidence, is right often enough to keep.
- Clear the cached suggestion when the verse's alignment changes (same open question as for tW).

### Step 3: alignment history keyed by the quote

- New index over every aligned verse of the projects with the same target language and resource
  id (not only tN checks): original lemma sequence → target renderings with counts.
- For a tN quote: look up the whole lemma sequence; when it has no entry, combine the renderings
  of its sub-spans (longest first).
- Measure on Step 1 data, with the current verse left out. Report exact match and partial (word
  overlap) separately, since long answers will rarely match exactly.
- Watch the cost: this reads every alignment chapter of every matching project. Build it once
  per target language and cache it, rather than per group as tW does.

**Built (2026-12-09).** `src/utils/alignmentQuoteHistoryUtils.js` (not exported from `src/index.js`
yet): `toAlignedVerse` (a verse's OL words with occurrences and NFC lemmas), `buildAlignmentQuoteIndex`
(every run of up to `MAX_QUOTE_RUN` = 10 consecutive OL words, by lemmas) and
`getAlignmentQuoteHistory` (the whole quote as one run; parts = the longest run with a rendering
starting at each quote word, shorter than the quote, leaving out runs inside another; at most
`MAX_HITS_PER_RUN` = 300 verses read per run and `MAX_PART_RENDERINGS` = 10 renderings kept per part).
A run's rendering is `getAlignedTargetWords` for those OL words in that verse, so a run aligned
together with other OL words gives nothing. Quotes split with `&` are looked up as one run, so their
whole quote rarely matches; their parts still do.

The builder (`loadAlignmentIndexOfLanguage`, `getAlignmentHistoryForCase`) indexes the 2,022 aligned
verses of the five `vi_glt_*` projects (about 4 s per build) and gives each tN case, without its own
verse: `history_alignment` (same project), `history_alignment_other_books`, both keyed by the case's
own GL phrase (the renderings are of the same OL words), and `alignment_parts` (shape of `tw_parts`).
The runner adds them with `LLM_TRAINING_ALIGNMENT_HISTORY=same|books`, `LLM_TRAINING_ALIGNMENT_PARTS=
whole|combos` and `LLM_TRAINING_ALIGNMENT_SPANS=1` (`addAlignmentHistoryToCase`, `addSpanOptions` in
`__tests__/helpers/twHistoryHelpers.js`; result files `_al-<mode>-<parts>[-span]`).

Coverage (6,621 cases): 2,653 (40%) have whole-quote alignment history, and the expected answer is among
those renderings in 1,278 of them (the most aligned rendering in 721, 10.9% of all); 5,084 have parts;
6,459 (97.6%) have one or the other.

The rebuild also picked up changes in the projects: after the files were committed (2026-12-08),
the projects were saved again in translationCore (e.g. 417 tW index files and 24 alignment chapters of
`vi_glt_luk_book`), so `history_tw`, `tw_parts` and some note texts changed. The expected answers,
`history` and GL phrases did not.

**Algorithm results (2026-12-09, 6,621 cases; `score_tn.py` in the session scores by exact words, so
its numbers are 0.1-0.2 above the runner's).**

| Run | Top-1 | Top-3 | Word precision | Word recall | ≥60 (right) | 100 (right) |
|---|---|---|---|---|---|---|
| baseline (`history` only) | 9.8% | 11.5% | 45.7% | 22.9% | 513 (85.2%) | 80 (93.8%) |
| `al-same-whole` | 17.6% | 19.8% | 55.2% | 32.2% | 1,321 (73.9%) | 243 (89.7%) |
| `al-books-whole` | 18.6% | 21.4% | 56.4% | 33.4% | 1,442 (71.4%) | 244 (87.3%) |
| `al-books-combos` | 20.6% | 23.8% | 68.5% | 42.3% | 1,646 (67.8%) | 295 (82.4%) |
| `al-books-combos-span` | 21.9% | 26.3% | 70.0% | 46.1% | 2,120 (56.7%) | 295 (82.4%) |
| `tw-books-both-span` | 12.3% | 14.8% | 62.7% | 30.9% | 706 (76.9%) | 118 (89.8%) |
| `tw-books-both-span` + `al-books-whole` | 19.3% | 22.7% | 69.1% | 38.3% | 1,539 (69.1%) | 205 (86.3%) |
| `tw-books-both-span` + `al-books-combos-span` | **22.6%** | **27.4%** | **74.5%** | **47.4%** | 2,228 (56.0%) | 230 (83.0%) |

`tw-books-both-span` is 12.3% here against 13.4% on 2026-12-08: the projects' tW data changed (above).
Alignment history more than doubles the algorithm's top-1, and the same project's other verses give most
of it (17.6% of 18.6%). But the confidences no longer hold: the answers at 100 drop from 93.8% to
87.3% (whole) and 82.4% (combos), and at 95 or more the app takes the algorithm's answer without the AI.

**AI results (1.7B r0v6, `al-books-whole`, the whole-quote renderings as history lines).** 49.6% top-1
with the app's fallback (runner), against 49.0% without. Paired by exact words: 50.3% against 49.9%,
252 cases right only with alignment history, 220 only without, exact McNemar p = 0.15, so no clear
change. On the 2,653 cases with whole-quote alignment history: 64.1% against 62.9% (algorithm alone
45.0%); the 3,968 without are unchanged (41.2%). By the algorithm's confidence on those cases: at 95+
(611, answered by the algorithm) 79.4%; at 60-79 the algorithm 67.4%, the app 73.1%; below 60 the
algorithm 13.9%, the app 50.9%. Unlike the single-word tW lines (45.1%), whole-quote lines don't
hurt the AI, but they don't help it much either: the model already finds most of what they give.

**AI with combos (`al-books-combos`, 2026-12-09).** 47.7% paired, against 49.9% without alignment history:
444 cases right only with combos, 588 only without, p = 8e-6. On the 2,653 cases with whole-quote history
it is 64.0% (like `al-books-whole`, 64.1%); the loss is all in the 3,806 cases with parts only, 40.1% →
35.5% (p = 5e-14), where too-short answers rise from 1,746 to 1,951, as with the single-word tW lines.
So the AI gets the whole-quote renderings only, never combinations of parts; combos and spans are for
the algorithm.

**Calibration (2026-12-09).** At 95 or more the algorithm's answers were right 79.5% of the time with
`al-books-whole` and 72.4% with `al-books-combos` (89.1% without alignment history), and the app uses
them without the AI. Of the 126 wrong ones with `al-books-whole`, 111 were too short (the answer had a
small word more: "là sự chết" for "sự chết", "trong chân lý" for "chân lý") and in 123 the right answer
was in no history, so the algorithm could not have chosen it: the fix is the confidence, not the
choice. What predicts a wrong answer (same run, by confidence band): whether the rendering is in the
tN group's own `history` (at 95+: 97% right when full length) or came only from alignment history (81%),
and whether it has fewer words than the GL phrase (at 95+: 84% and 46%).

`calibrateQuoteConfidences` (`src/utils/alignmentQuoteHistoryUtils.js`) scales the confidence by
`QUOTE_CONFIDENCE_FACTORS`: rendering in the selection history ×1, or ×0.8 when it has fewer words than
the GL phrase; otherwise ×0.8, or ×0.4 when shorter. Span options keep their (capped) confidence. The
factors are right answers / sum of confidences at 60 or more, fitted on 1 Corinthians and Hebrews
(1.11, 0.77, 0.83, 0.40 for `al-books-whole`; 1.13, 0.79, 0.79, 0.36 for combos), rounded, and checked on
Luke, Ruth and Titus: expected calibration error 0.138 → 0.060 (whole) and 0.178 → 0.064 (combos). The
runner applies it with `LLM_TRAINING_QUOTE_CALIBRATION=1` (`_cal`):

| Algorithm run | Top-1 | ≥95 | ≥95 right | ≥95 right, held-out books |
|---|---|---|---|---|
| baseline | 9.8% | 330 | 89.1% | 91.0% |
| baseline `_cal` | 10.0% | 261 | 89.7% | 90.8% |
| `al-books-whole` | 18.6% | 615 | 79.5% | 80.6% |
| `al-books-whole_cal` | 18.8% | 157 | 96.8% | 98.4% |
| `al-books-combos` | 20.6% | 736 | 72.4% | 74.3% |
| `al-books-combos_cal` | 20.8% | 152 | 96.7% | 96.8% |
| `tw-books-both-span` + `al-books-combos-span` `_cal` | 23.0% | 122 | 96.7% | 95.6% |

Top-1 rises a little (reordering), and the answers the app would take without the AI are right about
97% of the time again. Without alignment history the calibration changes little; the baseline's 95+
answers (89%) are the existing tW scoring on tN data.

**Threshold with the AI (2026-12-09).** An AI run that asked the AI for every case
(`LLM_TRAINING_ALGORITHM_CERTAIN=101`, `al-books-whole`) scored with each algorithm run's answers used at
or above a threshold, the AI's otherwise (a script in the session; by exact words; this assumes the
calibration runs before the app's `algorithmFirst` choice, which the app does not do yet):

| Algorithm answers from | AI always | ≥100 | ≥95 | ≥80 | ≥60 |
|---|---|---|---|---|---|
| `al-books-whole` (uncalibrated) | 50.6% | 50.6% | 50.3% (615 answers, 79.5% right; AI 82.4%) | 50.2% | 49.5% |
| `al-books-whole_cal` | 50.6% | 50.6% | **50.7%** (157, 96.8%; AI 94.9%) | 50.6% | 50.6% |
| `tw-books-both-span` + `al-books-combos-span` `_cal` | 50.6% | 50.6% | 50.6% (122, 96.7%; AI 95.1%) | 49.1% | 48.0% |

With the calibration, the shipped threshold of 95 is safe again (50.7%, against 50.3% uncalibrated), but
the algorithm adds almost nothing on top of the AI: the AI is right about as often on the cases where
the algorithm is sure. For tN the algorithm's role is the suggestions without an AI model (23.0% best,
against 9.8% today), and keeping the AI from being overruled by wrong sure answers.

**Tamil (2026-12-09).** The same measurements on `ta_irv` 1 Corinthians, Acts, Hebrews, John and Luke
(7,989 cases, built as above; a language in no fine-tune's training data). The calibration factors are
the Vietnamese ones, unchanged, so Tamil is a held-out language for them.

| Algorithm run | Top-1 | ≥95 | ≥95 right |
|---|---|---|---|
| baseline | 13.0% | 310 | 89.7% |
| baseline `_cal` | 12.7% | | |
| `al-books-whole` | 23.1% | 1,048 | 81.1% |
| `al-books-whole_cal` | 22.9% | 122 | 93.4% |
| `al-books-combos_cal` | 26.1% | | |
| `tw-books-both-span` | 18.3% | | 91.1% |
| `tw-books-both-span` + `al-books-combos-span` `_cal` | 27.1% | 122 | 93.4% |

AI (r0v6 1.7B GGUF Q5_K_M, llama-server, one request per query; paired, exact McNemar p):

| Cases | n | baseline | `al-books-whole` | diff | p |
|---|---|---|---|---|---|
| all | 7,989 | 34.7% | 37.3% | +2.6 | 5e-23 (332 gained, 124 lost) |
| whole quote in alignment history | 3,161 | 55.7% | 62.3% | +6.6 | |
| parts only | 4,639 | 20.1% | 20.1% | 0 | (no change in input) |
| no alignment history | 189 | 41.8% | 41.8% | 0 | |

Unlike Vietnamese (+0.4, p=0.15), whole-quote alignment history helps the AI clearly on Tamil. Asking
the AI for every case (`certain-101`) gave 37.4% (+0.1 against the shipped threshold, p=0.42).
Threshold with the AI (algorithm answers at or above the threshold, the always-ask AI's otherwise):

| Algorithm answers from | AI always | ≥100 | ≥95 | ≥80 | ≥60 |
|---|---|---|---|---|---|
| baseline (no alignment history) | 37.4% | 37.5% | 37.6% (310, 89.7%; AI 84.5%) | 37.6% | 37.6% |
| `al-books-whole` (uncalibrated) | 37.4% | 37.5% | 37.3% (1,048, 81.1%; AI 81.7%) | 37.1% | 37.1% |
| `al-books-whole_cal` | 37.4% | 37.4% | 37.5% (122, 93.4%; AI 88.5%) | 37.5% | 37.6% |
| `tw-books-both-span` + `al-books-combos-span` `_cal` | 37.4% | 37.4% | 37.5% (122, 93.4%; AI 88.5%) | **38.2%** (909, 67.7%; AI 60.9%) | 37.3% |

Findings: the calibration holds on a new language (95+ answers 81% → 93% right, a little under the 97%
on Vietnamese); the threshold changes top-1 by at most about 1 point either way; the best Tamil mix is
the span run at ≥80 (38.2%), but that threshold is 49.1% against 50.6% on Vietnamese, so it is not a
general setting. Keep 95 with calibration. Tamil top-1 is much lower than Vietnamese (37% against 51%),
mostly in the parts-only cases (20.1%), where neither history has the whole quote.

**In the app (2026-12-09).** With "Use word alignments" on, `Container.js` builds the index for a
translationNotes session (`fetchAlignmentQuoteIndex`, in `updateAlignmentHistory`; the group alignment
entries tW uses are not read for tN) and each request's history gets the check's whole-quote alignment
history (`getQuoteAlignmentHistory`, `addQuoteAlignmentHistory`). Its `selectionsData.quoteCalibration`
makes `getBestSelections` apply `calibrateQuoteConfidences` to the algorithm's options (moved to
`checkingSuggestionsUtils.js`) before the threshold, as the threshold tables above assume. Only the
whole quote: combos and spans helped the algorithm alone but cost the AI 2.2 points on Vietnamese.
Checked against the case files (a temporary test): the app's history equals `history_alignment` +
`history_alignment_other_books` for all 7,989 Tamil and 6,621 Vietnamese cases. Building the index took
0.5 s for Tamil (3,777 aligned verses in 5 projects) and lookups about 0.1-2 ms per check. Not done:
whether translationCore shows the suggestions UI for tN at all (Step 7), and the current project's
alignments are read once per session, so alignments changed in wordAlignment show after reopening tN.

### Step 4: translationWords history for the original-language words in the tN quote

**4a. Build the history.**

- Today the OL tally (`countOlSelections`, `newOlSelections`) is counted only for the group being
  checked. tN needs one tally over all tW groups: scan every tW index file
  (`index/translationWords/<book>/*.json`) of the projects the selection history already reads,
  and count each saved selection by its OL keys (lemma and form, `getCheckOlKeys`).
- Keep the GL phrase of each tW check with its renderings (as the GL-keyed history does), so the
  AI's history lines can say what the rendering was chosen for.
- With "Use word alignments" on, add the tW alignment entries the same way
  (`fetchAlignmentHistoryEntries` with `olKeysForCheck`), across all tW groups.
- Build it once per project and cache it, not per tN group: it does not depend on the tN group.
  Update it in place when the user saves a tW selection, as `updatedPreviousSelectionsData` does.
- In the same verse, a tW check whose quote is inside the tN quote and has a saved selection (or
  alignment) gives part of the answer directly; mark those renderings as same-verse.

**4b. Look up a tN quote.**

- Get the quote's OL words from the OL bible (`getCheckOlWords`), then their keys. A tW quote can
  be several OL words, so match tW keys against runs of the tN quote's words, longest first, as
  well as single words.
- Result: for each part of the quote, its renderings with counts and their GL phrases. Record
  which quote words have no tW history (articles, particles and verbs often won't).

**4c. Algorithm.**

- Search each part's renderings in the verse as today (contiguous, gaps, out of order, fuzzy).
- Assemble candidates from the found parts in verse order: (1) the parts only; (2) the span from
  the first found part to the last, with the words between. Measure which shape matches the
  aligned answers more often, by tN category if needed (e.g. figs-activepassive may need the verb
  between).
- Pass it as `olHistory` where it fits the current option shape; extend that option for several
  parts rather than adding a second mechanism.

**4d. AI (same models as tW).**

- GATEWAY PHRASE: the GL text aligned to the whole tN quote (`getAlignedTextFromBible`), as now.
- PREVIOUS TRANSLATIONS: the parts' renderings in the existing line format
  (`"fe" (chosen 12 times for "faith")`), each with its own tW GL phrase, ranked as
  `formatPreviousTranslations` ranks them. This keeps the prompt the models were trained on;
  the lines are partial renderings, which they have not seen.
- Without any tW history: the no-history prompt with the ORIGINAL WORDS line (OL2), as now.
- Merge the algorithm's options in as `LlmRequestQueue` already does.

**4e. Measure** (in Step 6): how many tN quotes have tW history for at least one word, how much of
the expected span the parts cover, and accuracy with and without it, for the algorithm and the
AI.

### Step 5: algorithm path for tN

- Feed Steps 3-4 to the algorithm as renderings. Check that its scoring (`scoreAlgorithmicMatch`,
  `scoreSuggestionFromHistory`, `HISTORY_SCORE`) works for long renderings with gaps. Its weights
  were fitted on tW, so refit them on tN data if not.
- Keep the return contract: up to 3 `{ selections, confidence }`, best first.

### Step 6: measure each source

On Step 1 data, measure each source alone and combined:

1. current-verse alignment (when used, the checks it covers are out of the rest of the measure);
2. alignment history by quote;
3. tW history inside the quote;
4. tN history (other tN checks with the same quote, any group);
5. the AI with the shipped tW fine-tunes (Decision 4): no history, tW history lines (Step 4d),
   and with and without the note text.

Score exact match and word overlap (precision and recall of the selected words) separately: with
long answers, a suggestion that misses one small word is still useful to the checker.

Drop any source that doesn't add accuracy. Record the results in this file.

### Step 7: settings and UI

- tN uses the same checkboxes as tW ("Use word alignments", and the verse-alignment one from
  Step 2).
- Add the `suggestions` locale strings to translationCore's translationNotes tool and turn on the
  suggestions UI there.
- Cache keys already include `toolName`, so tN and tW suggestions don't mix.

### Step 8 (only if the tW models fall short in Step 6): tN training data and fine-tune

- If the tW models do worse than the algorithm on tN, or mishandle the partial history lines,
  build tN training data from Step 1 (with Step 4 history lines) and fine-tune. Follow the
  `llm-eval-training` skill. Changing the prompts for tN also means rebuilding the tW training
  data unless the tN prompts are kept separate.

## Open questions

- How does tc-ui-toolkit turn the suggestions UI on per tool? (Step 7)
- Can we get projects with checked tN, so the alignment-vs-selection agreement can be measured?
  (Decision 3)
- Do the 20,925 string-quote tN checks need the same handling as array quotes?
