# Plan: test the suggestions on a cipher language

Written 2026-12-04 against commit `b8b4caa` on branch `feature-mcleanb-add-suggestions-support`.
Status: not started. The cipher was tried on 8 case files with the algorithm (Section 2).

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
2. **Write the cipher** in `__tests__/helpers/cipherLanguage.js`, with `encode` and `decode`. Unit
   tests in `npm test`: decoding gives back the original text, no two words become the same, and NFKD
   lengths do not change.
3. **Build the case files** in `llmTrainingData/cipher/` (git-ignored), one folder per version. Cipher
   each whole source file first, then sample the same check ids for every version. Use `toEvalCase`
   and `withoutHistory` from `promptEvalCases.js`, and point `LLM_TRAINING_OL_SOURCE_DIR` at the
   matching whole files, so the original-language history is ciphered too. Normalize the plain
   version to NFC, so it differs from the cipher only in its letters.
4. **Run the algorithm** on all versions with `LLM_TRAINING_OL_HISTORY=same`. Stop if plain and cipher
   differ on any check: the cipher has a bug.
5. **Run the models** with `npm run run:llm-training-data`. Do 100 Tamil checks first: ciphered text
   takes more tokens, so look for cut-off answers.
6. **Compare.** Decode the cipher answers, then use `scripts/compare-prompt-variants.js` against the
   plain cases. Report for each model and source language: top-1, wrong answers at confidence 80 or
   more, and answers with words that are not in the verse.
7. **Write the results here** and add a sheet to `spreadsheets/model-results.xlsx`.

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
