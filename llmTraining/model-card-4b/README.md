---
license: apache-2.0
base_model: Qwen/Qwen3-4B-Instruct-2507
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
DRAFT model card for uw-tw-qwen3-4b, version r0v6 (2026-11-28; earlier release r0v2), the large
companion of uw-tw-qwen3-1.7b r0v6. Before publishing:
- TODO: set the published repository names (MLX and GGUF) and the download links below.
- TODO: fill in the owners and source links in the attribution tables (see "Training data").
The training data and attribution sections are the same as the 1.7B card (llmTraining/model-card);
keep them in step. Figures are from plans/improve-single-prompt.md (Step 8A). The builds are over
GitHub's 2 GiB limit per release file: make_release.sh splits the GGUF in two for a GitHub release
and leaves the MLX build out of it; Hugging Face takes both whole.
-->

# uw-tw-qwen3-4b (translationWords suggestions, large)

A model fine-tuned from [Qwen3-4B-Instruct-2507](https://huggingface.co/Qwen/Qwen3-4B-Instruct-2507)
that helps Bible translation checkers in [translationCore](https://github.com/unfoldingWord/translationCore).
In a translationWords check, the checker selects the words in their translation (the target
language) that render a key term from the gateway-language (GL) text. This model suggests those
words, with a confidence, so the checker can accept or correct them.

It is the large companion of **uw-tw-qwen3-1.7b**, trained on the same data in the same way. It is
the most accurate of the three: 2 points above the 1.7B model when the checker has earlier
selections for the key term (84.1% against 82.1% on the benchmark below) and 3 to 6 points above it
when there are none, as in a project's first checks. It takes about twice as long per suggestion
and 2.4 times the disk space. **Use it when the computer has the memory and time to spare;**
otherwise the 1.7B model is close behind.

It is meant to run on the checker's own computer, offline, through a local OpenAI-compatible server
(LM Studio on Mac, or a llama.cpp server), as one part of translationCore's suggestions. The final
choice always stays with the checker.

## Builds

| Build | For | Size | Run it with |
|---|---|---|---|
| MLX 5-bit | Mac (Apple silicon) | 2.8 GB | LM Studio (MLX engine) |
| GGUF Q5_K_M | Windows, Linux | 2.9 GB | llama.cpp (`llama-server`) |

In a GitHub release the GGUF build comes in two parts (`.part-aa`, `.part-ab`), since GitHub takes
files of at most 2 GiB; the MLX build is on Hugging Face only. Join them as the matching `.JOIN.txt` file says (`cat` on Mac and Linux,
`copy /b` on Windows) and check the joined file's SHA-256 it gives.

Both builds are 5-bit, as for the 1.7B model, and they score the same (84.2% and 84.1% top-1 on
the benchmark below). Other bit widths were not tested for this model.

**Engine note:** on a Mac, LM Studio's *llama.cpp* engine gave noticeably different and worse
answers than llama.cpp itself (`llama-server`) for Qwen3 models (measured with the 1.7B). On a Mac,
use the MLX build. LM Studio's Windows and Linux engines have not been tested yet.

## How to use it

The model was trained on the exact request translationCore's checking tool sends: its system prompt
(`LLM_SINGLE_SYSTEM_PROMPT`) and a user message built by `buildTranslationOptionsPrompt` in
[`checking-tool-wrapper`](https://github.com/unfoldingWord/checking-tool-wrapper)
(`src/utils/checkingSuggestionsUtils.js`), with thinking turned off (`/no_think` and
`chat_template_kwargs: {"enable_thinking": false}`; Qwen3-4B-Instruct-2507 has no thinking mode, so
for this model these change nothing). The user message gives the verse, the GL
phrase, and the checker's earlier selections for that key term ("history"). The model answers with
up to three CSV rows, best first:

```
"selected words",confidence
```

When a check has no earlier selections, translationCore sends a separate system prompt and adds
an `ORIGINAL WORDS` line: the Greek or Hebrew words the GL phrase translates, with their Strong's
numbers and short English glosses (since 2026-11-28). This model was trained before that line, but
uses it well without retraining (see Results). Use it with translationCore's prompt. A different
prompt may work, but it has not been measured.

- **One request per call.** The model was trained on single requests. With several checks batched
  in one call, the first 1.7B version dropped the `### REQUEST n` markers and most answers came back
  empty (36% top-1 with 4 checks per call, against 75% one at a time); this model was not tested
  batched and should be used one check per call. In translationCore, keep `llmGrouping` at 1,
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

### Benchmark (3,479 checks held out from training)

Six projects no version of the model trains on: Nepali (2 Corinthians, Titus), Bengali (Ephesians),
Spanish (Ruth), English Titus under five GLs (Arabic, Indonesian, Spanish, Farsi, Russian), and
Arabic Luke under the English and Russian GLs.

| Model | Size | First 835 checks | Arabic Luke (2,644) | All | No history (all) | Wrong at ≥ 80 | Median time |
|---|---|---|---|---|---|---|---|
| **This model, MLX 5-bit** | 2.8 GB | **73.4%** | **87.7%** | **84.2%** | **81.8%** | 245 | 243 ms |
| **This model, GGUF Q5_K_M** | 2.9 GB | 73.3% | 87.6% | 84.1% | 81.4% | 242 | 237 ms |
| Previous version (r0v2), GGUF Q5_K_M | 2.9 GB | 73.7% | 86.0% | 83.0% | 80.6% | 242 | 240 ms |
| uw-tw-qwen3-1.7b r0v6, GGUF Q5_K_M | 1.2 GB | 72.1% | 85.3% | 82.1% | 78.6% | 260 | 118 ms |
| uw-tw-qwen3-0.6b r0v7, GGUF Q6_K | 0.5 GB | 68.9% | 80.1% | 77.4% | 63.9% | 286 | 75 ms |
| Algorithm alone | | 53.5% | 62.6% | 60.4% | 0% | 79 | |

Against the previous version (both GGUF, paired): 142 checks right only for this version against
104 (p = 0.018), mostly on Arabic Luke (103 against 62); level on the first 835 checks (39 against
42) and with no history (152 against 125, p = 0.12). Against the 1.7B r0v6 model: 175 against 105
(p < 0.001), and 250 against 154 with no history (p < 0.001). Arabic Luke scores high partly because
the training data's Arabic-GL files take their GL phrases from the same Arabic text.

### A language in no training project (Tamil, 4,404 checks)

Five Tamil books (Acts, Luke, John, 1 Corinthians, Hebrews) under the Arabic GL, which no version
of the model trains on:

| Model | Top-1 | No history | Wrong at ≥ 80 |
|---|---|---|---|
| **This model, GGUF Q5_K_M** | **77.8%** | **72.6%** | 293 |
| Previous version (r0v2), GGUF Q5_K_M | 77.8% | 72.0% | 273 |
| uw-tw-qwen3-1.7b r0v6, GGUF Q5_K_M | 76.8% | 66.8% | 310 |
| Algorithm alone | 61.4% | 0% | 82 |

Level with the previous version (p = 0.95 with history, 0.21 without); above the 1.7B model, most of all with no
history (531 checks right only for this model against 272, p < 0.001).

### Suitability suite

translationCore's model suitability suite (55 hand-written and real cases, asked 3 times) was not
rerun for this version; the previous version's GGUF passed it, with 74% top-1 and 5% wrong at ≥ 80.
The suite is small, and its real cases come from projects that are also in the training data, so
the held-out checks above are the measure to rely on.

## Training

- **Base model:** Qwen/Qwen3-4B-Instruct-2507 (no thinking mode; its answers in training have no
  empty thinking block, unlike the 1.7B model's).
- **Method:** LoRA, rank 16 (scale 1.0, no dropout) on every layer's attention and MLP projections,
  with Apple MLX (`mlx-lm` 0.32.2, `mlx` 0.32.4) on a Mac. Loss on the answer only.
- **Settings:** 2 epochs (6,736 steps), batch 8, learning rate 2e-4 with 100 warmup steps and
  cosine decay, maximum length 2,048 tokens, seed 3407: the 1.7B model's recipe unchanged. About
  18.4 hours, using about 8 GB of memory.
- **Then:** the adapter is merged into the base weights and quantized (MLX 5-bit; GGUF with
  llama.cpp, Q5_K_M).
- **Settings choice:** taken from the 1.7B model; they were not tuned again for 4B.

Scripts, configurations and the full results are in `llmTraining/` (`lora-r16-r0v6-4b.yaml`),
`plans/fine-tune-qwen3.md` and `plans/improve-single-prompt.md` of the checking-tool-wrapper
repository.

## Training data

26,943 training and 1,505 validation examples, built from translationWords checks in aligned
translationCore projects. Each example is the prompt translationCore sends and, as the answer, the
words the translator aligned to the key term.

- **Target languages:** Vietnamese, Russian, English, Telugu, Hindi, Odia, Gujarati, Arabic,
  Bengali, Farsi, Nepali, Spanish (Latin America) and Indonesian.
- **Gateway languages:** English (53% of training examples), Russian (37%), Arabic (8%) and
  Spanish (1%).
- **History** as translationCore counts it: GL phrases and renderings lowercased, so entries that
  differ only by case are one entry.
- **Confidence labels** follow a fixed rule, not a measurement: 95 when the answer is an earlier
  rendering found word for word in the verse, 75 when it is related to one, 55 when the history
  has nothing related. 715 examples (3%) pair a check with another verse that contains none of
  its words, answered with nothing at confidence 0, so the model learns to give no answer.
- **No-history examples:** 2,384 examples (9%) repeat a training check with the history removed,
  labelled 55, so the model learns the request translationCore sends for a project's first checks.
- **Left out:** checks the algorithm already gets right with certainty (most of them), checks the
  algorithm is certain about but wrong, answers that could not be found in the verse, and checks
  from the benchmark projects and the suitability suite.

**Changes from the previous version (r0v2):** Hindi, Gujarati and Odia added, with Nepali, Bengali
Luke, Telugu 1 Corinthians and more Spanish and Indonesian books; more projects with the Russian GL;
the lowercase history; and translationCore's prompt for checks with no history (a separate system
prompt since 2026-11-25).

The training data is licensed under various open licenses. It comes
from the work of the translation teams below, and of the gateway-language teams whose texts they
aligned to.  See the LICENSE.md file of each project for details.

Target-language projects in the training and validation data (44):

Training data is on https://git.door43.org/

| Project | Language | Book | Aligned to (GL) |
|---|---|---|---|
| `BSOJ/ar_avd/heb.usfm` | Arabic | Hebrews | English (ULT) |
| `BSOJ/ar_avd/tit.usfm` | Arabic | Titus | English (ULT), Spanish (GLT) |
| `BSOJ/ar_avt/psa.usfm` | Arabic | Psalms | English (ULT) |
| `translationCore-Create-BCS/bn_glt/2co.usfm` | Bengali | 2 Corinthians | English (ULT), Arabic (AVD) |
| `translationCore-Create-BCS/bn_glt/luk.usfm` | Bengali | Luke | English (ULT) |
| `translationCore-Create-BCS/bn_glt/tit.usfm` | Bengali | Titus | English (ULT), Spanish (GLT) |
| `unfoldingWord/en_ult/gal.usfm` | English | Galatians | Arabic (AVD) |
| `unfoldingWord/en_ult/jos.usfm` | English | Joshua | Russian (RLOB) |
| `unfoldingWord/en_ult/luk.usfm` | English | Luke | Russian (RLOB) |
| `es-419_gl/es-419_est/jon.usfm` | Spanish (Latin America) | Jonah | English (ULT) |
| `es-419_gl/es-419_glt/3jn.usfm` | Spanish (Latin America) | 3 John | English (ULT) |
| `es-419_gl/es-419_glt/est.usfm` | Spanish (Latin America) | Esther | English (ULT) |
| `es-419_gl/es-419_glt/jon.usfm` | Spanish (Latin America) | Jonah | English (ULT) |
| `es-419_gl/es-419_glt/tit.usfm` | Spanish (Latin America) | Titus | English (ULT) |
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
| `translationCore-Create-BCS/ne_glt/rut.usfm` | Nepali | Ruth | English (ULT) |
| `translationCore-Create-BCS/or_glt/1co.usfm` | Odia | 1 Corinthians | Russian (RLOB) |
| `translationCore-Create-BCS/or_glt/eph.usfm` | Odia | Ephesians | Russian (RLOB) |
| `translationCore-Create-BCS/or_glt/jhn.usfm` | Odia | John | Russian (RLOB) |
| `translationCore-Create-BCS/or_glt/mrk.usfm` | Odia | Mark | Russian (RLOB) |
| `ru_gl/ru_rlob/gen.usfm` | Russian | Genesis | English (ULT) |
| `ru_gl/ru_rlob/luk.usfm` | Russian | Luke | English (ULT), Arabic (AVD) |
| `ru_gl/ru_rlob/tit.usfm` | Russian | Titus | English (ULT), Spanish (GLT) |
| `translationCore-Create-BCS/te_glt/1co.usfm` | Telugu | 1 Corinthians | English (ULT) |
| `translationCore-Create-BCS/te_glt/luk.usfm` | Telugu | Luke | English (ULT), Russian (RLOB) |
| `translationCore-Create-BCS/te_glt/tit.usfm` | Telugu | Titus | English (ULT), Spanish (GLT) |
| `vi_gl/vi_glt/1co.usfm` | Vietnamese | 1 Corinthians | English (ULT), Russian (RLOB) |
| `vi_gl/vi_glt/heb.usfm` | Vietnamese | Hebrews | English (ULT) |
| `vi_gl/vi_glt/luk.usfm` | Vietnamese | Luke | English (ULT), Arabic (AVD), Russian (RLOB) |
| `vi_gl/vi_glt/tit.usfm` | Vietnamese | Titus | English (ULT), Spanish (GLT) |

Gateway-language texts the projects are aligned to (versions as in the training data; owners are
their Door43 organizations):

| GL text | Version | Owner |
|---|---|---|
| English, unfoldingWord Literal Text (ULT) | v91 | unfoldingWord |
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
- **Size and speed.** It needs about 3 GB of disk and more memory than the 1.7B model, and takes
  about twice as long per suggestion (about 240 ms on an M5 Pro Mac) for a gain of 2 points with
  history and 3 to 6 without.

## License

The model weights are released under the
[Apache License 2.0](https://www.apache.org/licenses/LICENSE-2.0), as is the base model,
Qwen3-4B-Instruct-2507.
