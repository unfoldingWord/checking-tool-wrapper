---
license: apache-2.0
base_model: Qwen/Qwen3-0.6B
pipeline_tag: text-generation
library_name: mlx
tags:
  - bible-translation
  - translationcore
  - translationwords
  - qwen3
  - lora
  - mlx
  - gguf
language:
  - multilingual
  - en
  - ar
  - ru
  - es
  - vi
  - te
  - fa
  - id
  - bn
  - ne
  - hi
  - gu
  - or
---

<!--
DRAFT model card for uw-tw-qwen3-0.6b, version r0v8 (2026-12-02; earlier releases d3, r0v2 and r0v7), the
small companion of uw-tw-qwen3-1.7b r0v6. Before publishing:
- TODO: set the published repository names (MLX and GGUF) and the download links below.
- TODO: fill in the owners and source links in the attribution tables (see "Training data").
The training data and attribution sections are the same as the 1.7B card (llmTraining/model-card);
keep them in step, except that this version's training data is newer (R0v8, below). Figures are from
llm-eval-results/r0v8 and baseline-sv (scored 2026-12-01/02; spreadsheets/model-results.xlsx).
-->

# uw-tw-qwen3-0.6b (translationWords suggestions, small)

A very small model, fine-tuned from [Qwen3-0.6B](https://huggingface.co/Qwen/Qwen3-0.6B), that helps
Bible translation checkers in [translationCore](https://github.com/unfoldingWord/translationCore). In a
translationWords check, the checker selects the words in their translation (the target language)
that render a key term from the gateway-language (GL) text. This model suggests those words, with a
confidence, so the checker can accept or correct them.

It is the small companion of **uw-tw-qwen3-1.7b**, trained in the same way on newer data (more Old
Testament books), with the `ORIGINAL WORDS` line in its no-history examples (see How to use it). **Use
the 1.7B model when the computer can run it** (about 1.1 GB): it is about 4 points more accurate with
history and 12 with none on the benchmark below. This model is for computers with too little memory
for the 1.7B.

It is meant to run on the checker's own computer, offline, through a local OpenAI-compatible server
(LM Studio on Mac, or a llama.cpp server), as one part of translationCore's suggestions. The final
choice always stays with the checker.

## Builds

| Build | For | Size | Run it with |
|---|---|---|---|
| MLX 6-bit | Mac (Apple silicon) | 0.5 GB | LM Studio (MLX engine) |
| GGUF Q6_K | Windows, Linux | 0.5 GB | llama.cpp (`llama-server`) |

Both builds are 6-bit, and they score about the same (78.1% top-1 each on the benchmark below). For the first version, 4-bit rounding cost accuracy at this size (GGUF Q4_K_M 63.0% against
64.7% for Q8_0, p = 0.02), while 5 to 8 bits scored within noise of each other on both engines; 6
bits keep a margin above the 4-bit loss at 0.5 GB.

**Engine note:** on a Mac, LM Studio's *llama.cpp* engine gave noticeably different and worse
answers than llama.cpp itself (`llama-server`) for Qwen3 models (measured with the 1.7B). On a Mac,
use the MLX build. LM Studio's Windows and Linux engines have not been tested yet.

## How to use it

The model was trained on the exact request translationCore's checking tool sends: its system prompt
(`LLM_SINGLE_SYSTEM_PROMPT`) and a user message built by `buildTranslationOptionsPrompt` in
[`checking-tool-wrapper`](https://github.com/unfoldingWord/checking-tool-wrapper)
(`src/utils/checkingSuggestionsUtils.js`), with thinking turned off (`/no_think` and
`chat_template_kwargs: {"enable_thinking": false}`). The user message gives the verse, the GL
phrase, and the checker's earlier selections for that key term ("history"). The model answers with
up to three CSV rows, best first:

```
"selected words",confidence
```

When a check has no earlier selections, translationCore sends a separate system prompt and adds
an `ORIGINAL WORDS` line: the Greek or Hebrew words the GL phrase translates, with their Strong's
numbers and short English glosses (since 2026-11-28). This version was trained with that line on
its no-history examples, which the 1.7B and 4B models do not need but this smaller model gains
from (see Results). The glosses come from translationCore's English lexicons; the newer Greek lexicon
(en_ugl v0.2, with modernized glosses) changes the line for about 1% of no-history checks, and the
answers on them did not change in number (34 and 36 of 106 right). Use it with translationCore's prompt. A different prompt may work, but it has
not been measured.

- **One request per call.** The model was trained on single requests. With several checks batched
  in one call, the 1.7B version drops the `### REQUEST n` markers and most answers come back empty
  (36% top-1 with 4 checks per call, against 75% one at a time); this model was not tested batched
  and is expected to do the same. In translationCore, keep `llmGrouping` at 1,
  the default. Nothing warns you if it is raised: translationCore falls back to its matching
  algorithm when the model gives no answer, so suggestions quietly get worse instead of failing.
- **Temperature 0.1** (translationCore's default). Answers are short (about 8 tokens).
- **Let the algorithm answer first.** translationCore's matching algorithm answers on its own when
  it is certain (confidence 100) and asks the model otherwise. This model is most accurate with
  that cutoff at 100, the default.

## Results

"Top-1" is how often the first suggestion is exactly the words the translator aligned, scored as
translationCore shows it (the algorithm answers when it is certain, and is the fallback when the
model gives nothing). "Wrong at ≥ 80" counts first suggestions that were wrong but shown with
confidence 80 or more, the ones a checker is most likely to accept by mistake. "No history" is the
same checks with the checker's earlier selections removed, as for a project's first checks; with
no history translationCore caps the AI's confidence at 70, and the requests have the `ORIGINAL
WORDS` line translationCore now sends. All runs at temperature 0.1 (seed 42),
one request per call; GGUF builds with llama.cpp (`llama-server`), MLX builds with `mlx_lm.server`.

### Benchmark (3,447 checks held out from training)

Six projects no version of the model trains on: Nepali (2 Corinthians, Titus), Bengali (Ephesians),
Spanish (Ruth), English Titus under five GLs (Arabic, Indonesian, Spanish, Farsi, Russian), and
Arabic Luke under the English and Russian GLs. Since 2026-12-01 a check's history leaves out the
answers of other checks in the same verse, which would give its words away; the earlier cards used
3,479 checks with those answers in, so their numbers are a little different.

| Model | Size | Without Arabic Luke (819) | Arabic Luke (2,628) | All | No history (3,479) | Wrong at ≥ 80 | Median time |
|---|---|---|---|---|---|---|---|
| uw-tw-qwen3-1.7b r0v6, GGUF Q5_K_M (for comparison) | 1.2 GB | **73.0%** | **85.4%** | **82.5%** | **78.6%** | 212 | 120 ms |
| **This model, MLX 6-bit** | 0.5 GB | 67.8% | 81.4% | 78.1% | 66.0% | 230 | — ¹ |
| **This model, GGUF Q6_K** | 0.5 GB | 67.5% | 81.4% | 78.1% | 66.7% | 233 | 68 ms |
| Previous version (r0v7), GGUF Q6_K | 0.5 GB | 69.4% | 80.4% | 77.8% | 63.9% | 226 | 71 ms |
| Algorithm alone | | 54.5% | 62.9% | 60.9% | 0% | 76 | |

¹ Not measured on an idle computer (the MLX build was scored while another model trained); the
previous version's MLX build took 88 ms.

Against the previous version (both GGUF, paired): with history level (158 checks right only for this
version against 148, p = 0.61; without Arabic Luke 39 against 54, p = 0.15, and on Arabic Luke 119
against 94, p = 0.10, neither significant); with no history **400 against 303 (p < 0.001)**. Arabic
Luke scores high partly because the training data's Arabic-GL files take their GL phrases from the
same Arabic text.

### Old Testament (1,434 checks held out from training)

New in this version: two Old Testament projects held out from training, Arabic 1 Samuel (English GL)
and Vietnamese Ruth (English GL), while Genesis, Exodus, Nehemiah, Psalms and Isaiah in other
languages were added to the training data.

| Model | 1 Samuel (1,275) | Ruth (159) | All | No history | Wrong at ≥ 80 |
|---|---|---|---|---|---|
| uw-tw-qwen3-1.7b r0v6, GGUF Q5_K_M (for comparison) | **80.5%** | **59.1%** | **78.2%** | **71.8%** | 160 |
| **This model, MLX 6-bit** | 79.8% | 49.7% | 76.5% | 62.8% | 171 |
| **This model, GGUF Q6_K** | 80.0% | 49.7% | 76.6% | 62.4% | 174 |
| Previous version (r0v7), GGUF Q6_K | 78.9% | 49.7% | 75.7% | 58.8% | 161 |
| Algorithm alone | 64.8% | 43.4% | 62.4% | 0% | 25 |

Against the previous version (paired): with history 70 against 56 (p = 0.25, level); with no history
**161 against 109 (p = 0.002)**.

### A language in no training project (Tamil, 4,369 checks)

Five Tamil books (Acts, Luke, John, 1 Corinthians, Hebrews) under the Arabic GL, which no version
of the model trains on:

| Model | Top-1 | No history (4,404) | Wrong at ≥ 80 |
|---|---|---|---|
| uw-tw-qwen3-1.7b r0v6, GGUF Q5_K_M (for comparison) | **77.0%** | **66.8%** | 256 |
| **This model, GGUF Q6_K** | 72.3% | 42.2% | 296 |
| Previous version (r0v7), GGUF Q6_K | 72.3% | 43.4% | 288 |
| Algorithm alone | 61.8% | 0% | 80 |

Level with the previous version: with history 138 against 141 (p = 0.90); with no history 370 against
423 (p = 0.07, not significant, but the one result that leans the other way).

### Suitability suite

translationCore's model suitability suite (55 hand-written and real cases, asked 3 times) was not
rerun for this version; the previous version's GGUF scored 58% top-1 (9% wrong at ≥ 80), below
the suite's 70% bar. The suite is small, and its real cases come from projects that are also in the
training data, so the held-out checks above are the measure to rely on.

## Training

- **Base model:** Qwen/Qwen3-0.6B (same tokenizer and chat template as Qwen3-1.7B).
- **Method:** LoRA, rank 16 (scale 1.0, no dropout) on every layer's attention and MLP projections,
  with Apple MLX (`mlx-lm` 0.32.2, `mlx` 0.32.4) on a Mac. Loss on the answer only.
- **Settings:** 2 epochs (8,766 steps), batch 8, learning rate 2e-4 with 100 warmup steps and
  cosine decay, maximum length 2,048 tokens, seed 3407: the 1.7B model's recipe unchanged. About
  5.3 hours.
- **Then:** the adapter is merged into the base weights and quantized (MLX 6-bit; GGUF with
  llama.cpp, Q6_K).
- **Settings choice:** taken from the 1.7B model, where LoRA rank 64, a full fine-tune and other
  training sets were compared; they were not tuned again for 0.6B.

Scripts, configurations and the full results are in `llmTraining/` (`lora-r16-r0v8-0.6b.yaml`),
`plans/fine-tune-qwen3.md` and `plans/improve-single-prompt.md` of the checking-tool-wrapper
repository.

## Training data

35,065 training and 1,936 validation examples, built from translationWords checks in aligned
translationCore projects. Each example is the prompt translationCore sends and, as the answer, the
words the translator aligned to the key term.

- **Target languages:** Vietnamese, Russian, English, Telugu, Hindi, Odia, Gujarati, Arabic,
  Bengali, Farsi, Nepali, Spanish (Latin America) and Indonesian.
- **Gateway languages:** English (50% of training examples), Russian (33%), Arabic (16%) and
  Spanish (1%).
- **Testaments:** about a third of the checks are Old Testament (Hebrew), two thirds New Testament
  (Greek).
- **History** as translationCore counts it: GL phrases and renderings lowercased, so entries that
  differ only by case are one entry; the answers of other checks in the same verse are left out.
- **Confidence labels** follow a fixed rule, not a measurement: 95 when the answer is an earlier
  rendering found word for word in the verse, 75 when it is related to one, 55 when the history
  has nothing related. 931 examples (3%) pair a check with another verse that contains none of
  its words, answered with nothing at confidence 0, so the model learns to give no answer.
- **No-history examples:** 3,103 examples (9%) repeat a training check with the history removed,
  labelled 55, so the model learns the request translationCore sends for a project's first checks,
  with its `ORIGINAL WORDS` line.
- **Left out:** checks the algorithm already gets right with certainty (most of them), checks the
  algorithm is certain about but wrong, answers that could not be found in the verse, and checks
  from the test projects (the benchmark, Tamil, Tajik, Arabic 1 Samuel and Vietnamese Ruth) and the
  suitability suite.

**Changes from the previous version (r0v7):** Old Testament books added (Arabic Genesis; English
Isaiah and Psalms under the Arabic GL; Russian Exodus and Nehemiah; Nepali Obadiah) with Russian
John and Vietnamese John; the history without same-verse answers; and the new Old Testament test
projects. Before that, r0v7 had added Hindi, Gujarati and Odia, the lowercase history and the
`ORIGINAL WORDS` line.

The training data is licensed under various open licenses. It comes
from the work of the translation teams below, and of the gateway-language teams whose texts they
aligned to.  See the LICENSE.md file of each project for details.

Target-language projects in the training and validation data (52):

Training data is on https://git.door43.org/

| Project | Language | Book | Aligned to (GL) |
|---|---|---|---|
| `BSOJ/ar_avd/gen.usfm` | Arabic | Genesis | English (ULT) |
| `BSOJ/ar_avd/heb.usfm` | Arabic | Hebrews | English (ULT) |
| `BSOJ/ar_avd/tit.usfm` | Arabic | Titus | English (ULT), Spanish (GLT) |
| `BSOJ/ar_avt/psa.usfm` | Arabic | Psalms | English (ULT) |
| `translationCore-Create-BCS/bn_glt/2co.usfm` | Bengali | 2 Corinthians | Arabic (AVD), English (ULT) |
| `translationCore-Create-BCS/bn_glt/luk.usfm` | Bengali | Luke | English (ULT) |
| `translationCore-Create-BCS/bn_glt/tit.usfm` | Bengali | Titus | English (ULT), Spanish (GLT) |
| `unfoldingWord/en_ult/gal.usfm` | English | Galatians | Arabic (AVD) |
| `unfoldingWord/en_ult/isa.usfm` | English | Isaiah | Arabic (AVD) |
| `unfoldingWord/en_ult/jos.usfm` | English | Joshua | Russian (RLOB) |
| `unfoldingWord/en_ult/luk.usfm` | English | Luke | Russian (RLOB) |
| `unfoldingWord/en_ult/psa.usfm` | English | Psalms | Arabic (AVD) |
| `fa_gl/fa_glt/1ti.usfm` | Farsi | 1 Timothy | English (ULT), Russian (RLOB) |
| `fa_gl/fa_glt/jas.usfm` | Farsi | James | English (ULT) |
| `fa_gl/fa_glt/mrk.usfm` | Farsi | Mark | English (ULT) |
| `translationCore-Create-BCS/gu_glt/1co.usfm` | Gujarati | 1 Corinthians | English (ULT), Russian (RLOB) |
| `translationCore-Create-BCS/gu_glt/luk.usfm` | Gujarati | Luke | English (ULT), Russian (RLOB) |
| `translationCore-Create-BCS/hi_glt/1co.usfm` | Hindi | 1 Corinthians | English (ULT) |
| `translationCore-Create-BCS/hi_glt/heb.usfm` | Hindi | Hebrews | English (ULT) |
| `translationCore-Create-BCS/hi_glt/jhn.usfm` | Hindi | John | English (ULT) |
| `translationCore-Create-BCS/hi_glt/luk.usfm` | Hindi | Luke | English (ULT) |
| `id_gl/id_glt/1ti.usfm` | Indonesian | 1 Timothy | English (ULT) |
| `id_gl/id_glt/3jn.usfm` | Indonesian | 3 John | English (ULT) |
| `id_gl/id_glt/tit.usfm` | Indonesian | Titus | English (ULT), Spanish (GLT) |
| `translationCore-Create-BCS/ne_glt/1jn.usfm` | Nepali | 1 John | Russian (RLOB) |
| `translationCore-Create-BCS/ne_glt/eph.usfm` | Nepali | Ephesians | English (ULT) |
| `translationCore-Create-BCS/ne_glt/gal.usfm` | Nepali | Galatians | Arabic (AVD) |
| `translationCore-Create-BCS/ne_glt/oba.usfm` | Nepali | Obadiah | Russian (RLOB) |
| `translationCore-Create-BCS/ne_glt/rut.usfm` | Nepali | Ruth | English (ULT) |
| `translationCore-Create-BCS/or_glt/1co.usfm` | Odia | 1 Corinthians | Russian (RLOB) |
| `translationCore-Create-BCS/or_glt/eph.usfm` | Odia | Ephesians | Russian (RLOB) |
| `translationCore-Create-BCS/or_glt/jhn.usfm` | Odia | John | Russian (RLOB) |
| `translationCore-Create-BCS/or_glt/mrk.usfm` | Odia | Mark | Russian (RLOB) |
| `ru_gl/ru_rlob/exo.usfm` | Russian | Exodus | English (ULT) |
| `ru_gl/ru_rlob/gen.usfm` | Russian | Genesis | English (ULT) |
| `ru_gl/ru_rlob/jhn.usfm` | Russian | John | English (ULT) |
| `ru_gl/ru_rlob/luk.usfm` | Russian | Luke | Arabic (AVD), English (ULT) |
| `ru_gl/ru_rlob/neh.usfm` | Russian | Nehemiah | English (ULT) |
| `ru_gl/ru_rlob/tit.usfm` | Russian | Titus | English (ULT), Spanish (GLT) |
| `es-419_gl/es-419_est/jon.usfm` | Spanish (Latin America) | Jonah | English (ULT) |
| `es-419_gl/es-419_glt/3jn.usfm` | Spanish (Latin America) | 3 John | English (ULT) |
| `es-419_gl/es-419_glt/est.usfm` | Spanish (Latin America) | Esther | English (ULT) |
| `es-419_gl/es-419_glt/jon.usfm` | Spanish (Latin America) | Jonah | English (ULT) |
| `es-419_gl/es-419_glt/tit.usfm` | Spanish (Latin America) | Titus | English (ULT) |
| `translationCore-Create-BCS/te_glt/1co.usfm` | Telugu | 1 Corinthians | English (ULT) |
| `translationCore-Create-BCS/te_glt/luk.usfm` | Telugu | Luke | English (ULT), Russian (RLOB) |
| `translationCore-Create-BCS/te_glt/tit.usfm` | Telugu | Titus | English (ULT), Spanish (GLT) |
| `vi_gl/vi_glt/1co.usfm` | Vietnamese | 1 Corinthians | English (ULT), Russian (RLOB) |
| `vi_gl/vi_glt/heb.usfm` | Vietnamese | Hebrews | English (ULT) |
| `vi_gl/vi_glt/jhn.usfm` | Vietnamese | John | Russian (RLOB) |
| `vi_gl/vi_glt/luk.usfm` | Vietnamese | Luke | Arabic (AVD), English (ULT), Russian (RLOB) |
| `vi_gl/vi_glt/tit.usfm` | Vietnamese | Titus | English (ULT), Spanish (GLT) |

Gateway-language texts the projects are aligned to (versions as in the training data; owners are
their Door43 organizations):

| GL text | Version | Owner |
|---|---|---|
| English, unfoldingWord Literal Text (ULT) | v91, v92 | unfoldingWord |
| Spanish (Latin America), GLT | v42 | es-419_gl |
| Arabic, Van Dyke (AVD) | v6.9 | BSOJ |
| Russian, RLOB | v13.0 | ru_gl |


## Limitations

- **Tied to translationCore's prompt.** If that prompt changes, the model should be retrained, or at
  least measured again (see checking-tool-wrapper).
- **The answers are alignments, not selections.** The training answers are the words translators
  aligned to a key term, which can include small words a checker would leave out.
- **Confidences are a rule, not a probability.** They follow the labeling rule above and are not
  calibrated. How well they separate right from wrong answers has not been measured.
- **Coverage.** About half the training examples use an English GL. Tamil is the only language
  tested that is in no training project, and the model was not tested with GLs beyond those listed.
  The Old Testament test is two books (1 Samuel and Ruth); Ruth is short (159 checks).
- **Very small model.** With no earlier selections it is right about two times in three on the
  benchmark (66.7%, against 78.6% for the 1.7B model) and less than half the time on Tamil (42.2%), and it
  is trained to mark those answers with a lower confidence (55).

## License

The model weights are released under the
[Apache License 2.0](https://www.apache.org/licenses/LICENSE-2.0), as is the base model, Qwen3-0.6B.

