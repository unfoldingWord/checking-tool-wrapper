# Plan: test the suggestions on a cipher language

Written 2026-12-04 against commit `b8b4caa` on branch `feature-mcleanb-add-suggestions-support`.
Status: Steps 1 to 7 done for the 0.6B and 1.7B (2026-12-04, sheet 2026-12-06), and for the 4B release and the stock 4B (2026-12-06). Results in Section 7. The cipher was tried on 8 case files with the algorithm (Section 2).

Goal: find out how good the AI suggestions are for a language the model has never seen. Every target
language in `llmTrainingData` is one Qwen3 was trained on, Tamil and Tajik included, so none of our
tests show this. Translators will work in languages that are not on that list.

We make the unseen language ourselves: take real checks and replace the letters of the target text
with a fixed secret substitution. The checks, history and right answers stay the same, so a drop in
accuracy comes from the model no longer knowing the language.

## 1. Source languages

`spreadsheets/qwen3-languages.xlsx` lists the 119 languages Qwen3 knows. Its "Our data" column says
whether we have training checks, test checks or both for each one, as fine-tune R0v8 splits them.
The cipher languages come from the test checks of the rows marked Test or Both, which neither R0v8
nor R0v6 (the 1.7B release) was trained on:

| Source | Our data | Test checks | Used |
|---|---|---|---|
| Tamil | Test | 4,369 | 1,000, seeded sample |
| Arabic | Both | 3,903 | 1,000, seeded sample |
| Nepali | Both | 353 | all |
| English | Both | 287 | all |
| Vietnamese | Both | 159 | all |
| Bengali | Both | 95 | all |
| Spanish | Both | 84 | all |
| Tajik | Test | 11 | none, too few |

That is 2,978 checks. Tamil is the main result: the fine-tunes never trained on it, so the cipher
removes only what the stock model knows. For the others it also removes what fine-tuning taught.

## 2. The cipher

- One key per source language, from a fixed seed, used for all of that language's files.
- Normalize the text to NFKD, replace each letter, then write it as NFC. The app compares words in
  NFKD, so substituting whole composed letters changes the edit distances (Bengali lost 5 points).
- Swap vowels with vowels, consonants with consonants and vowel signs with vowel signs, in the same
  script. Keep case, accents, digits, spaces and punctuation.
- Change `verse`, `expected`, `selections[].text` and the renderings in `history`. Leave the gateway
  phrases and the original-language words alone.
- Set `targetLang` to a private-use code (`qaa` for Tamil, `qab` for Arabic, and so on), because the
  prompt shows it to the model.

Tried on 3,900 checks in 8 files (Tamil, Arabic, Nepali, Spanish, English, Vietnamese, Bengali): the
algorithm gave the same answers and confidences for every check, plain and ciphered. The working
prototype is `scripts/cipher-language-prototype.py`; its header has the commands to repeat this.

## 3. The runs

Three versions of the same checks, each with history and without:

| Version | Text | Language code | Shows |
|---|---|---|---|
| Plain | real | real | the baseline |
| Code only | real | private-use | how much the model relies on the code |
| Cipher | ciphered | private-use | accuracy on an unknown language |

Models: the release builds of the 0.6B, 1.7B and 4B, one request per query. That is about 54,000
requests. Then repeat the cipher runs on the 1.7B with a second key (about 6,000 more), to check the
result does not depend on the key.

## 4. Steps

Setting up a new Mac:

- Check out `feature-mcleanb-add-suggestions-support` and run `npm ci` (Node 20.11.1 was used here).
- Install translationCore and open it once. The runs without history read the Greek and Hebrew glosses
  from `~/translationCore/resources/en/lexicons` (`ugl` and `uhl`); `LLM_LEXICON_DIR` can name another
  copy. Use the same copy for every run.
- The models are not in the repo: Step 1 downloads them.


1. **Get the models** from the
   [v0.9.1-llms release](https://github.com/unfoldingWord/checking-tool-wrapper/releases/tag/v0.9.1-llms)
   (4.4 GB; versions as its README files give them on 2026-12-04) into `llmTraining/outputs/release-gguf/`
   (git-ignored):

   | Model | Version | File |
   |---|---|---|
   | 0.6B | R0v8 | `uw-tw-qwen3-0.6b-Q6_K.gguf` |
   | 1.7B | R0v6 | `uw-tw-qwen3-1.7b-Q5_K_M.gguf` |
   | 4B | R0v8 | `uw-tw-qwen3-4b-Q5_K_M.gguf`, in two parts: join them as its `.JOIN.txt` says |

   Check each file's SHA-256: GitHub lists it, and `.JOIN.txt` has the joined 4B's. Install `llama-server`
   (`brew install llama.cpp`) and score with it, not LM Studio.

   Done 2026-12-04 on this Mac: all eight files matched GitHub's SHA-256, the joined 4B matched its
   `.JOIN.txt` (`2fa59dc5…`), and the parts were deleted. The READMEs give the versions above.
   `llama-server` is 1.1.0 (build 12774), newer than the 1.0.0 (build 12651) of the earlier plans, so
   compare the cipher runs with each other, not with older results. Serve each model as the earlier
   runs did: `llama-server -m llmTraining/outputs/release-gguf/<file> --alias <name> -np 1 -c 8192
   --jinja --seed 42 --port 8080`.
2. **Write the cipher** in `__tests__/helpers/cipherLanguage.js`, with `encode` and `decode`. Unit
   tests in `npm test`: decoding gives back the original text, no two words become the same, and NFKD
   lengths do not change.

   Done 2026-12-04: `makeCipher(texts, seed)` and `cipherFromKey(key)` (save the key as JSON to decode
   the answers later), tested in `__tests__/cipherLanguage.test.js`. Changes from the prototype: Indic
   vowels are found by their place in the Unicode block, as Node has no character names (so vocalic R
   and L count as vowels); lowercase letters with no capital (e.g. `ƛ`) swap only with each other, or
   case is lost; the random generator differs, so the keys do not match the prototype's. Checked on
   every check of the 8 source languages (54 files, 702,526 texts): every text decodes back, keeps its
   NFKD length, and the 64,072 distinct words stay distinct. Latin letters in the other scripts' files
   are ciphered too; in Arabic one Latin vowel is alone in its group, so it stays the same. Since
   Step 3 the cipher reads NFD, not NFKD, and keeps characters with a compatibility form (`…`, `ﬁ`):
   reading NFKD turned `…` into `...`, so the cipher differed from the plain text in more than letters.
   Since Step 4 it also keeps USFM markers (a backslash and the letters after it, e.g. `\p`, `\q1`,
   `\f*`): the verses hold markers, and ciphering `\p` into `\h` or `\q` into `\s` changed what text
   `usfmjs.removeMarker` dropped.
3. **Build the case files** in `llmTrainingData/cipher/` (git-ignored), one folder per version. Cipher
   each whole source file first, then sample the same check ids for every version. Use `toEvalCase`
   and `withoutHistory` from `promptEvalCases.js`, and point `LLM_TRAINING_OL_SOURCE_DIR` at the
   matching whole files, so the original-language history is ciphered too. Normalize the plain
   version to NFC, so it differs from the cipher only in its letters.

   Done 2026-12-04: `npm run build:cipher-cases` (`__tests__/buildCipherCases.test.js`; the languages,
   projects, codes and sample sizes are `CIPHER_SOURCES` in `__tests__/helpers/cipherLanguage.js`).
   The R0v8 test projects give exactly the counts of Section 1. Four folders, each with `<lang>.json`
   and `<lang>-nohist.json` for the 7 languages (2,978 checks, 5,956 cases) and `sources/` (the whole
   files of that version, for `LLM_TRAINING_OL_SOURCE_DIR`): `plain`, `code`, `cipher` and `cipher2`
   (the second key, seed + 1). `keys.json` has the keys for decoding and `manifest.json` the settings,
   files and commit. The sample seed is 20261204. The build checks that every version has the same
   ids and that every ciphered case decodes back to its plain case. Arabic Luke is in two files (Russian
   and English GL), so the Arabic sample mixes them. Tamil and the other Indic scripts are ciphered in
   NFD, so a two-part vowel sign (e.g. Tamil `ோ` = `ெ` + `ா`) becomes two unrelated signs, which
   NFC cannot join; the text looks less natural than a real language and may take more tokens (Step 5
   checks for cut-off answers). Run each version with, e.g.:

   ```
   LLM_TRAINING_DATA_DIR=llmTrainingData/cipher/cipher \
   LLM_TRAINING_OL_SOURCE_DIR=llmTrainingData/cipher/cipher/sources \
   LLM_TRAINING_OL_HISTORY=same npm run run:llm-training-data
   ```
4. **Run the algorithm** on all versions with `LLM_TRAINING_OL_HISTORY=same`. Stop if plain and cipher
   differ on any check: the cipher has a bug.

   Done 2026-12-04. `npm run compare:cipher-runs` (`__tests__/compareCipherRuns.test.js`) decodes each
   ciphered run with `keys.json`, writes it as `<file>_<label>.decoded.results.json` (for Step 6), and
   counts the checks whose options, occurrences or confidences differ from plain; with
   `CIPHER_COMPARE_SAME=1` it fails on any. The first run found 18 differing checks (Tamil 1 and 3,
   Vietnamese 14 with the second key), all from ciphered USFM markers (see Step 2). After that fix,
   all 2,978 checks, with and without history, are the same in `code`, `cipher` and `cipher2` as in
   `plain`. The algorithm's top-1 with history: Tamil 62.3%, Arabic 63.3%, Nepali 56.7%, English
   49.8%, Vietnamese 43.4%, Bengali 70.5%, Spanish 42.9%; without history it gives no answers (0%),
   so those runs measure the AI alone.
5. **Run the models** with `npm run run:llm-training-data`. Do 100 Tamil checks first: ciphered text
   takes more tokens, so look for cut-off answers.

   Trial done 2026-12-04: the first 100 checks of `ta.json` and `ta-nohist.json`, plain and cipher, on
   the 1.7B (`llmTrainingData/cipher/trial/`), through `scripts/cipher-usage-proxy.js`, which logs each
   reply's `finish_reason` and token counts. All 378 AI requests ended with `stop` (none cut off;
   `max_tokens` is the app's 2048); answers were 17 and 19 tokens (median) and at most 56. Ciphered
   prompts were a little longer: median 827 tokens against 791, at most 1,132 (the context is 8,192). No
   empty answers. About 1 second per check. Top-1 of the AI alone (not the full scoring of Step 6;
   100 checks, so only a first look):

   | Tamil, 100 checks | Plain | Cipher |
   |---|---|---|
   | With history | 62 | 57 |
   | No history | 54 | 17 |

   Full runs started 2026-12-04 for the 0.6B and 1.7B only (the 4B is left out for now):
   `scripts/cipher-run-models.sh 0.6b 1.7b`, which starts `llama-server` and the usage proxy for each
   model, runs every file of `plain`, `code` and `cipher` (and `cipher2` for the 1.7B), skips files
   whose results exist (so it can be run again after a stop), and logs in
   `llmTrainingData/cipher/run-models.log` and `usage-<model>.jsonl`.

   Finished the same day: 98 case files, 36,295 AI requests (the rest were answered by the algorithm
   first), every reply `stop`, none empty, prompts at most 1,267 tokens.
6. **Compare.** Decode the cipher answers, then use `scripts/compare-prompt-variants.js` against the
   plain cases. Report for each model and source language: top-1, wrong answers at confidence 80 or
   more, and answers with words that are not in the verse.
   Done 2026-12-04: `npm run compare:cipher-runs` with `CIPHER_COMPARE_LABEL=<model>_ol-same` decodes
   each model's runs, then `node scripts/cipher-report.js` runs `compare-prompt-variants.js` for every
   model, language and version (plain as A, with the plain algorithm results for the app's fallback),
   pools all languages, and writes `llmTrainingData/cipher/report.md` and `report.json`. No top answer
   had a word that is not in the verse (the app keeps only answers whose words it finds in the verse).
7. **Write the results here** and add a sheet to `spreadsheets/model-results.xlsx`.

   Done 2026-12-06: results in Section 7, and the 'Cipher language' sheet of `spreadsheets/model-results.xlsx`,
   which `llmTraining/model_results_sheet.py` builds from `llmTrainingData/cipher/report.json` (pooled rows and
   a chart first, then each source language).

## 5. What the results decide

| Result on the cipher | Then |
|---|---|
| With history, the AI beats the algorithm | Keep the AI on for every language |
| With history, the AI is no better than the algorithm | Use the algorithm for languages not in the spreadsheet |
| Without history, the AI is rarely right | Hide AI suggestions without history for languages not in the spreadsheet |
| More wrong answers at 80 or more than on plain text | Lower the AI's confidence for those languages |

If the AI does badly with history, a follow-up could add ciphered checks from the Training languages
to the fine-tuning data, to teach the model to rely on the history. That needs its own plan, and test
keys that are never used in training.

## 6. Limits

The cipher is harder than most real languages. Names no longer sound alike ("Paul", "Pablo"), and there
are no loanwords or related languages to help. Read the result as a low estimate. It also keeps the
source language's word order and grammar, so it does not test unfamiliar grammar.

## 7. Results (2026-12-04)

The 0.6B (R0v8), 1.7B (R0v6) and 4B (R0v8), and the stock 4B (`Qwen3-4B-Instruct-2507`, the 4B's base,
quantized to Q5_K_M as the release is: `scripts/cipher-run-models.sh 4b-stock`; added 2026-12-06), 2,978
checks of 7 source languages, `llama-server` 1.1.0. The 4B runs took about 3 hours per model, 15,555 AI
requests each, every reply `stop`, none empty. Top-1 as the
app shows answers (the AI, else the algorithm's answer), all languages pooled. p is the exact McNemar p
of the paired comparison with plain. Full tables per language: `llmTrainingData/cipher/report.md`.

| All languages | Algorithm | Plain | Code only | Cipher | Cipher, 2nd key |
|---|---|---|---|---|---|
| 0.6B, with history | 59.5% | 73.1% | 73.0% (p 0.82) | 61.0% (p 5e-57) | — |
| 1.7B, with history | 59.5% | 77.3% | 77.4% (p 0.83) | 59.2% (p 1e-102) | 58.6% |
| 4B, with history | 59.5% | 78.6% | 78.8% (p 0.25) | 62.2% (p 7e-87) | — |
| 4B stock, with history | 59.5% | 65.9% | 66.0% (p 1.0) | 60.0% (p 4e-20) | — |
| 0.6B, no history | — | 55.8% | 56.0% (p 0.28) | 6.7% | — |
| 1.7B, no history | — | 70.3% | 69.9% (p 0.20) | 5.3% | 5.3% |
| 4B, no history | — | 75.9% | 75.9% (p 0.83) | 5.4% | — |
| 4B stock, no history | — | 53.6% | 51.6% (p 1e-5) | 1.1% | — |

The AI alone (added 2026-12-06), on the 2,207 checks sent to the AI with history (the 771 the algorithm
answered first at 95 or more are left out) and all 2,978 without; no algorithm fallback, so no answer
counts as wrong. The algorithm column is its top-1 on the same checks. Scored by `scoreAiOnly` in
`scripts/cipher-report.js` (the `ai*` fields of `report.json`).

| AI only | Algorithm | Plain | Code only | Cipher | Cipher, 2nd key |
|---|---|---|---|---|---|
| 0.6B, with history | 46.6% | 64.9% | 64.8% | 48.6% (p 3e-57) | — |
| 1.7B, with history | 46.6% | 70.6% | 70.7% | 46.3% (p 1e-102) | 45.4% |
| 4B, with history | 46.6% | 72.4% | 72.7% | 50.3% (p 7e-87) | — |
| 4B stock, with history | 46.6% | 52.8% | 52.7% | 43.5% (p 2e-23) | — |
| 0.6B, no history | — | 55.8% | 56.0% | 6.7% | — |
| 1.7B, no history | — | 70.3% | 69.9% | 5.3% | 5.3% |
| 4B, no history | — | 75.9% | 75.9% | 5.4% | — |
| 4B stock, no history | — | 53.6% | 51.6% | 1.1% | — |

So the 0.6B and 1.7B on their own also only match the algorithm on the checks they get (46.3% and 48.6%
against 46.6%), with more wrong answers at 80 or more (1.7B: 242 against 182 on plain text). The 4B
beats it by 3.7 points (50.3%, paired p 1e-5) and the stock 4B is 3.1 points below it (43.5%, p 7e-6).
Without history the ciphered 1.7B gave no answer for 172 checks (plain 5), the 4B for 45 (plain 3) and the
stock 4B for 1,873 (plain 436).

Wrong answers at confidence 80 or more, with history: algorithm 46; 1.7B plain 211, cipher 270 (second
key 246); 0.6B plain 242, cipher 288; 4B plain 211, cipher 278; stock 4B plain 564, cipher 441 (fewer
because it answers less often). Without history the app caps the AI at 70, so there are none, but
the AI still answered 94% (1.7B) and 98% (0.6B) of the ciphered checks, at a median confidence of 55,
and about 1 in 18 (1.7B) and 1 in 15 (0.6B) of those answers were right.

What the numbers show:

- **The language code does not matter.** Code only is the same as plain for both models (p 0.2 to 0.8).
  The drop on the cipher comes from the text.
- **With history, the AI on an unknown language is no better than the algorithm.** 1.7B 59.2% against
  59.5% (paired p 0.77; second key 58.6%, p 0.24); 0.6B 61.0% against 59.5% (p 0.036). But it is wrong
  at confidence 80 or more about 6 times as often (270 and 288 against 46). On plain text it beats the
  algorithm by 14 to 18 points.
- **The 4B is a little better than the algorithm on an unknown language, but not enough to trust it.**
  62.2% against 59.5% (paired: right only with the 4B 210, only with the algorithm 128, p 1e-5), and it
  beat the algorithm in 6 of 7 languages (not Vietnamese, 159 checks). It is still wrong at 80 or more
  6 times as often as the algorithm (278 against 46). On plain text it is 19 points ahead.
- **Fine-tuning is what makes the AI worth using.** The stock 4B is only 6.4 points above the algorithm on
  plain text (65.9%). On the checks sent to the AI it gets 52.8% on plain text and 43.5% on the cipher,
  against 46.6% for the algorithm, and it is wrong at 80 or more 564 times on plain text, 12 times the
  algorithm.
  On the cipher it ties the algorithm (60.0%, p 0.17) only because it often gives no answer and the
  algorithm's is used. Without history it is right on 1.1% of ciphered checks. Unlike the fine-tunes,
  the private-use code alone cost it 2 points without history (p 1e-5).
- **Without history, the AI is rarely right on an unknown language:** 5 to 7%, against 56 to 76% on
  plain text, for every fine-tune size. Only the history and the original-language words are left to go on, and the model has
  not learned to use the glosses without knowing the language.
- **Tamil, which no fine-tune trained on, behaves like the trained languages.** With history it
  dropped from 77.6% to 66.7% (1.7B) and from 78.2% to 65.9% (4B), the others similarly; without
  history to 6.3% (1.7B) and 7.0% (4B). So the drop is
  what the stock model knows of the language, not only what fine-tuning taught.
- **The result does not depend on the key:** the second key is within a point pooled (58.6% and 59.2%;
  5.3% and 5.3%), though single languages moved by up to 7 points (Spanish and Nepali, 84 and 353 checks).

Against Section 5:

| Result on the cipher | Found | Then |
|---|---|---|
| With history, the AI beats the algorithm | Only the 4B, by 2.7 points, and still 6 times as often wrong at 80+ | Not enough to keep the AI on |
| With history, the AI is no better than the algorithm | Yes for the 0.6B and 1.7B, and more confidently wrong | Use the algorithm for languages not in the spreadsheet |
| Without history, the AI is rarely right | Yes, 5 to 7% | Hide AI suggestions without history for languages not in the spreadsheet |
| More wrong answers at 80 or more than on plain text | Yes, 270 against 211 (1.7B) | Covered by using the algorithm with history |

Read this as a low estimate (Section 6): the cipher is harder than a real unknown language, and a
language close to one Qwen3 knows (a related language, shared names and loanwords) should do better.
Not decided here: how to treat languages between the two, such as a language related to one in the
spreadsheet, or whether the follow-up in Section 5 (training on ciphered checks so the model learns to
lean on the history) is worth its own plan. If the 4B's small gain is wanted, a lower confidence
cap for unknown languages (as `LLM_NO_HISTORY_MAX_CONFIDENCE` does without history) could keep the AI
on for it without the confident wrong answers; that would need measuring.
