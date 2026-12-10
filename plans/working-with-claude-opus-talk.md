# Plan: a talk on learning to work with Claude Opus in Claude Code

Started 2026-12-01 at commit `adc505a` on branch `feature-mcleanb-add-suggestions-support`
(first as `plans/teaching-improving-suggestions.md`; renamed 2026-12-02 when the focus moved to
Claude). Status: outline and source material ready; the author's process, lessons, and model
choice and training notes added 2026-12-02. Open: slide format, live demo (section 6).

## 1. Goal and decisions

A **15-minute talk** (plus a handout) for **developers and technical leads** who use, or want to
use, Claude Code with Claude Opus on their own projects. They do not need to know translationCore.

The subject is **learning to work with Claude Opus**: the day-to-day process, how to ask for and
work from a plan, how to keep its work honest, what it is like to hand over control, and practical
tips. The case study is improving translationCore's translationWords suggestions (November 2026);
it supplies the real examples, and its accuracy gains are the proof that the process works, not
the subject.

Decided by the author:
- Focus: learning to use Claude Opus; the suggestions project is the case study (2026-12-02).
- Audience: developers and technical leads (2026-12-01).
- Length: about 15 minutes (2026-12-01). The talk carries the process, one example of each habit
  and the lessons; everything else in this plan is handout material.
- No claims about time spent or cost (2026-12-01).
- Using word alignments as the expected answers was the author's idea (2026-12-01).

A listener should leave with:
1. A process they can start on Monday: branch, `CLAUDE.md`, a plan file, answer its questions,
   "what is the next step?", review every commit.
2. A template for asking Claude for a plan.
3. Habits that keep the work honest: real test data, baselines, held-out checks, "not adopted" as
   a normal result.
4. An honest picture of what working with Claude is like, the good and the uncomfortable.

## 2. The talk (15 minutes, 9 slides)

Claude first; the case study appears as examples inside each point.

| Min | Slide | Content | Source |
|---|---|---|---|
| 1 | Why this talk | What we set out to learn: can Claude Opus carry real work on an existing project? The case study in one line (suggest which words translate a key term, in any language) and one number: with no history, 12% → 70% right. | 4.1, 4.2 |
| 2.5 | The workflow | Branch → `/init` and `CLAUDE.md` → plan file in `plans/` → answer questions → "what is the next step?" → review each commit → add new ideas to the plan. | 3.1 |
| 1.5 | Asking for a plan | `plans/AI_prompt-algorithm-improve-partial-match.md` with its key parts highlighted: "plan only", "who will read the plan", "check my hunches against the code", "ask, don't guess". | 3.2 |
| 2.5 | What it's like | Letting go of control; fewer rookie mistakes, but still some; humbled by elegant code and old bugs found; busy work gone; cheap to experiment; great at overview spreadsheets of the feature's goals; "I thought I was managing a junior developer; now it coaches me." | 5.1 |
| 2 | Training our own model | Choosing Qwen3 (speed vs accuracy, a 0.6B for old PCs). The data: aligned bibles found on DCS → checked by Claude → imported into translationCore → Claude turns alignments into 77,704 checks (alignments as answers was the author's idea). Hold data out; lots of disk and time; Claude tests every model before it is used. You bring the domain; Claude builds the tooling. Show the Summary sheet of `spreadsheets/training-data.xlsx` (checks by language, training vs test). | 3.4, 3.5 |
| 1.5 | Keep it honest | Ask for measurements, not opinions: real data (hand-written cases 83% vs real 36%), baselines, "not adopted" as a normal result. One surprise: "PREVIOUS TRANSLATIONS: none" took the model from 16.4% to 0.8%. | 3.3, 4.3 |
| 1.5 | Tips | `/btw`, `/recap`, ESC to stop a mistaken message, instructions during long runs, scripts for slow steps, "explain and give me options", `/export`. | 5.2 |
| 1.5 | The result | Show the spreadsheet Claude built, `accuracy-history.xlsx`: its Summary sheet and chart of accuracy from 2026-11-04 to 11-29, with and without history, plus Tamil (never trained on). Two points in one slide: the result, and the lesson that Claude is great at overview spreadsheets of a feature's goals. | 4.2, 5.1 |
| 1 | Take-home | Start with a plan file; you decide, Claude recommends; bring the domain knowledge; measure. Point to the handout. | 5.3 |

The handout holds: the plan-request template, the workflow, the full lists in section 5, and the
case study (results table, data story, model choice and training, surprises).

## 3. Working with Claude: the process (source material)

### 3.1 The day-to-day workflow (the author's process)

With an existing project and Claude Code (Opus):
1. **Check out the repo locally** and **create a feature branch** for the work.
2. **Run `/init`.** It writes `CLAUDE.md`, a guide to the project for Claude. Commit it, and every
   so often tell Claude to update it. (This repo's `CLAUDE.md` now records commands, design
   decisions and the plan behind each one.)
3. **Ask Claude to write a plan** as a Markdown file in `plans/`, and commit it. Claude updates it
   as the work goes (status, results, decisions), so it can pick up where it left off after an
   interrupted session.
4. **Answer its questions.** Claude starts asking right away. When there are many, answer by
   editing the plan file (plans end with "Open questions", each with a recommended answer);
   otherwise answer in the chat.
5. **When you come back after an interruption, ask "what is the next step?"**
6. **Review every commit before Claude makes it.** This has caught real problems.
7. **When you think of something to try, ask Claude to add it to the plan for later**, so it does
   not derail the current step.
8. **Several repos:** check each out locally and give Claude the path (here: `../tc-ui-toolkit`
   and `../translationCore` alongside this one).
9. **`/export`** saves the session. At first it seemed needed in case a session was lost, but the
   plan has been enough for that; it is now mainly for searching earlier answers. (Example in the
   repo: `sessions/2026-11-25-050320-read-this-file.txt`.)

### 3.2 Asking for a plan

`plans/AI_prompt-algorithm-improve-partial-match.md` and `plans/AI_prompt-improve-llm-suggestions.md`
are the template. Their parts:
- **"Deliver the plan only. Do not change any code."** Planning and doing are separate.
- **"Who will read the plan":** a later Claude session with no memory of this one. So: exact
  functions and line numbers, the commit hash to spot drift, a "done when" check per step, every
  decision with its reason, and open questions instead of guesses.
- **What Claude cannot know:** the languages involved (any script, compound words, no word
  lists), the return contract, "`npm test` must pass after every step".
- **"Things I have noticed. Check each one against the code before relying on it."** Give your
  hunches, and have Claude confirm or correct each one (`algorithm-partial-match.md`, section 1.1).
- **How to measure** is part of the request.

Then: one step at a time, one commit per step, with the step named in the commit message (e.g.
`8b4618b … (Step 1 of plans/algorithm-partial-match.md)`), so each can be reverted alone
(`2c9a569` is a real revert). Each plan grows a dated **Results** section: what ran, the numbers,
the decision.

### 3.3 Measure before believing

- **Baseline** before every change.
- **A try-out set and a test set** (DEV 1,500 cases; TEST looked at once), because many variants
  tried on one set will find some that win by chance (`improve-single-prompt.md`, Risks).
- **Paired comparison:** "right only before / right only after" on the same checks, with an exact
  McNemar p (`scripts/compare-prompt-variants.js`), not two averages.
- **Held-out checks** for the fine-tunes: scoring a model on its training checks measures memory.
- **Gates written before the run:** if one is not met, stop and ask (`prompt-span-experiments.md`,
  Step 2).
- **"Not adopted" is a normal result.** About 20 prompt variants were measured in one plan; one was
  kept.
- **Claude builds the measuring tools:** the evaluation suite, data builders, run comparer,
  calibration harness, and for the history table a "time machine" (each old commit in its own git
  worktree, a caching proxy, resumable runs).

### 3.4 The test and training data

Nothing in 3.3 works, and no model can be trained, without checks whose right answers are known.
There were none at the start.

**Where the answers come from.** Checkers' saved selections barely exist: 148 checks across the
projects (`accuracy-history-spreadsheet.md`, section 4). The author's idea: translators' **word
alignments** already say which target words translate each Greek or Hebrew word. So a check's
expected answer is the target words aligned to its quote, and its history is the aligned answers of
earlier checks in the same group. The cost, recorded as a risk: alignments can include small words
a checker would leave out (`fine-tune-qwen3.md`, Risks).

**How it started (2026-11-09 to 11-13):**
1. **23 hand-written cases**, each aimed at one weakness. Stock models got 83% and 87%.
2. **25 real cases** from aligned projects. The same models got 36% and 45%
   (`improve-llm-suggestions.md`, Outcome). Our own cases flattered the model.
3. **A bulk builder** (`__tests__/buildLlmTrainingData.test.js`) that turns every check of an
   aligned project into a case: 26,369 checks from 26 projects at first.

**How we gathered more aligned projects (the author's process, person and Claude together):**
1. **Find aligned bibles on DCS** (Door43 Content Service). The DCS search is built into `tc-source-content-updater`. So opened that repo and created the aligned Bible search plan.
2. **Have Claude check** that the USFM files actually are aligned by verifying they contain alignment markers, and list the ones
   that do.  After Claude generated list:
3. Then I **Downloaded** those repos as zip files.
4. I **Imported** the aligned USFM into translationCore and select the gateway language for
   translationWords.
5. **Have Claude build the cases:** one per translationWords check in the project, with the right
   answer made by mapping the check's original-language quote to the target language through the
   word alignments (`scripts/rebuild-llm-training-data.sh` rebuilds them all).

Result by 2026-12-02 (`spreadsheets/training-data.xlsx`): **77,704 checks in 87 files** from
66 projects: 15 target languages, 6 gateway languages (English, Russian, Arabic, Latin American
Spanish, Indonesian, Farsi), 25,819 Old Testament and 51,885 New Testament checks. (On 2026-11-30:
60,207 checks in 78 files.)

**How the data got better:**
- **Split data by project** (target language, bibleId, translation type), since the same verses appear in several files; otherwise test verses leak
  into training.
- **Filter cases that teach nothing**, judged per language: a fixed word limit would have dropped
  mostly Vietnamese, which writes each syllable as a word (348 of 382 cases, against 17).
- **Train on what the app actually asks the AI**; cases the algorithm answers with certainty were
  mostly dropped.
- **Look with your own eyes:** Claude made a hand-check page; the author judged 50 doubtful cases,
  all right, so they were kept.
- **Check the data is what you think:** the "Arabic" phrases were English, because the Arabic `arst`
  bible has English text aligned in most books. Fixed, and guarded by a check (`c804d99`, `cc63f03`).
- **Ask Claude to identify gaps in the data**, identifies languages with insufficient book data, testaments with insufficient data.
- **Broaden where thin:** 76% of training examples had the English GL and none an English target.
  More languages lifted the fine-tunes: English-target test files with no history went from
  33-53% to 56-74% (`improve-single-prompt.md`, Step 8A).
- **Keep data and app in step:** a test fails if the app's prompt changes without the exporter.
- **Don't let the history give the answer away** (2026-12-01): a check's history no longer holds
  the answers of other checks in the same verse, which in testing and training could reveal the
  check's own words (commit `362a439`).
- **An Old Testament test project** (`ar_avd_1sa`) is now held out too (commit `508e0b0`).

### 3.5 Choosing and training the AI model

**Choosing a model.** The suggestions run on the user's own computer, so the model had to balance
speed and accuracy, and some users have older PCs with little memory and no GPU. The author's
comparison:
- **Qwen3** was chosen: trained on 119 languages and dialects (Qwen's published figure), gave the
  best results, followed instructions well, and was quick with thinking turned off. Its 0.6B size
  runs on low-memory PCs.
- **Qwen2.5** followed instructions less well (its 0.5B was also tried as a fine-tune and not
  chosen; `fine-tune-qwen3.md`, 2026-11-20).
- **Qwen3.5** was very slow, even with thinking turned off.

**Training** (`plans/fine-tune-qwen3.md`, `llmTraining/`): LoRA fine-tunes with Apple MLX on a Mac,
then converted to GGUF for Windows and Linux. Released in three sizes: 1.7B (the default), 0.6B
(for low-memory PCs) and 4B.

What we learned:
- **Hold some data out.** 14 whole projects (9,261 checks, one language, Tamil, entirely) are never
  trained on; the other 52 projects (68,443 checks) are. After filtering, the latest fine-tune
  (R0v8) has 35,065 training, 1,936 validation and 6,534 test examples
  (`spreadsheets/training-data.xlsx`). Testing on held-out projects shows whether training helps
  languages the model has not seen, or makes them worse.
- **Training uses a lot of disk.** `llmTraining/outputs` holds 101 GB (checked 2026-12-02).
- **Training takes a long time:** about 1.5 to 5 hours per 1.7B run on the Mac
  (`fine-tune-qwen3.md`, Results; R0v2 took 4.8 hours), plus conversion and scoring, and there were many runs.
- **Claude insists on testing the trained model** against both the training and the held-out data
  before it is used, to make sure it actually helps. Several runs were not released because of
  this (e.g. R1 and R1b in `improve-single-prompt.md`, Step 7).
- **A language nobody trained on** (Tamil) tells skill from memory: it gained as much as the trained
  languages (4.2).

## 4. The case study: translationWords suggestions (source material)

### 4.1 The problem in plain words

When a checker reviews a translationWords check, they select the target-language words that
translate a key term. The suggestions feature guesses those words with a **matching algorithm**
(how translators rendered the term before, the "history") and a **small AI model** on the user's
own computer. The target can be any language, so nothing can assume English or Latin script.

### 4.2 Accuracy over time

From `spreadsheets/accuracy-history.xlsx` (rebuilt 2026-12-02, 4B included;
`plans/accuracy-history-spreadsheet.md`). Each row re-runs that date's code and models on the same
checks, none of which any released fine-tune trained on: 1,583 known-language checks and 4,404
Tamil checks. Top-1: the first suggestion is exactly the words the translator aligned. "With AI":
what translationCore showed, the 1.7B model (the default) with the algorithm. The 2026-12-02
rebuild gives the same numbers as the 2026-12-01 one, so it most likely re-scored the same runs,
which used the case files from before the same-verse history change (3.4); if so, the "with
history" numbers may be a little high for every row alike (inference, not checked: the run files
are not in this checkout).

| Date | What changed | Algorithm only, with history | With AI, with history | With AI, no history | Tamil with AI, with history | Tamil with AI, no history |
|---|---|---|---|---|---|---|
| 11-04 | Starting point (stock Qwen3 1.7B) | 53.1% | 49.8% | 12.3% | 54.8% | 5.1% |
| 11-05 | Algorithm: partial and fuzzy matching | 54.0% | 50.2% | 12.3% | 57.6% | 5.1% |
| 11-11 | AI prompt and answer parsing; temperature 0.7 → 0.1 | 55.0% | 55.0% | 15.9% | 58.2% | 14.0% |
| 11-17 | First fine-tuned models | 55.0% | 72.3% | 59.1% | 75.6% | 45.0% |
| 11-21 | Algorithm confidence fitted on data | 55.0% | 71.9% | 59.1% | 75.4% | 45.0% |
| 11-25 | No-history prompt; retrained models | 55.0% | 74.6% | 67.1% | 76.0% | 59.6% |
| 11-26 | Algorithm: original-language history | 55.1% | 74.5% | 67.1% | 76.1% | 59.6% |
| 11-28 | Original words in the no-history prompt | 55.1% | 74.5% | 68.3% | 76.1% | 63.7% |
| 11-29 | Models retrained on more languages | 55.1% | 75.2% | 70.3% | 76.8% | 66.8% |
| 11-29 | Plus history from the project's other books | 57.7% | 75.4% | 70.3% | 77.7% | 66.8% |

What to point out:
- The biggest jump was fine-tuning on our own data (11-11 → 11-17): +17 points with history, +43
  without.
- Without history the stock model was nearly useless (12%; 5% on Tamil); now 70% and 67%.
- Tamil, never trained on, gained as much as the trained languages: the models learned a skill.
- Some careful changes moved accuracy by less than a point. They had other value (11-21 made the
  confidence numbers honest), and the table says so plainly.
- The 0.6B model (for low-memory computers), no history: 1.9% → 58.6%.
- The 4B model (the large option), with AI, known languages: with history 61.0% → 77.9%; no
  history 36.6% → 73.2%. The stock 4B started far ahead of the stock 1.7B, but the fine-tuned 1.7B
  closed most of the gap (75.4% and 70.3%).

### 4.3 Surprises the measurements found

1. **One word can break a small model.** `PREVIOUS TRANSLATIONS: none` dropped the 1.7B from 16.4%
   to 0.8%: it read "none" as "give no answer" (`improve-single-prompt.md`, N1).
2. **Placement matters.** Moving `/no_think` to the end of the system prompt broke batched answers
   on the small model (`improve-llm-suggestions.md`, 3.6).
3. **Intuition about evidence can be wrong.** How often translators chose a rendering did not
   predict whether it was right (`algorithm-confidence.md`).
4. **Prompt tweaks rarely beat training,** and a prompt that helps a stock model can hurt a
   fine-tune that learned the old one.
5. **The scoring tool changes the score.** LM Studio's llama.cpp engine on the Mac gave lower,
   different answers than plain `llama-server` for the same model file.

### 4.4 The plans, in order

| Date | Plan | Outcome |
|---|---|---|
| 11-05 | `algorithm-partial-match.md`: matching when the exact term is not in the history | Adopted, 6 steps, one commit each |
| 11-09 | `improve-llm-suggestions.md`: prompt, parsing, evaluation suite | Adopted; built the measuring tools |
| 11-15 | `fine-tune-qwen3.md`: train small Qwen3 models on translators' alignments | Adopted; the largest gain |
| 11-20 | `algorithm-confidence.md`: make confidences mean what they say | Adopted |
| 11-22 | `improve-single-prompt.md`: ~20 prompt variants, 3 retrains | Mostly not adopted |
| 11-24 | `prompt-span-experiments.md`: answers too short or too long | Not adopted |
| 11-25 | `alignment-history.md`: word alignments as extra history | Built, off by default after measuring |
| 11-26 | `original-language-history.md`, `-ai.md`: history keyed by Greek and Hebrew | Algorithm adopted; AI partly |
| 11-30 | `accuracy-history-spreadsheet.md`: re-run every past version | The table in 4.2 |

## 5. Lessons about working with Claude

### 5.1 What it's like (the author's experience)

- **Letting go of control is scary,** mostly because of experience with older models: watching
  Claude run shell scripts, install software or change other repos.
- **It still makes the occasional rookie mistake,** caught by reviewing code changes before commit: it could misread something and
  head the wrong way, or the use wrong variable in a condition. But makes fewer mistakes than in older molder.
- **It removes the busy work** that used to take so much time, such as adding a UI element or
  localization.
- **It is humbling:** it does things more elegantly than I have been doing them, and finds obvious
  bugs that have been there for years.
- **Experimenting got cheap.** Before, the effort of setting up a test limited what I could try.
- **It is great at spreadsheets that give a high-level overview of the feature's goals.** For
  example, `spreadsheets/accuracy-history.xlsx`
  (`plans/accuracy-history-spreadsheet.md`): one Summary sheet with a chart of accuracy at each
  step, plus sheets by method, changes with p-values, what each step was, and notes on how it
  was measured. And `spreadsheets/training-data.xlsx`: the training and test data by file,
  project, target language and gateway language, with the fine-tune's split. Both are something
  to show others without asking them to read the plans.
- **It seems to sense where I'm going.** When I ask about something, it often sees where that could
  lead and starts offering options.
- **The roles shifted.** I thought I was managing a junior developer; now it feels like it is
  managing and coaching me. It needs me for the domain knowledge and experience (the alignments
  idea, the languages, which models users can run), but it learns quickly.
- **A plan keeps me on track.** Working from a plan helps with ADHD: I just ask what the next
  step is.
- **Model choice:** Opus 5.5 works well for this process. In my experience Fable used credits much
  faster (cost me money on Pro plan) without a clear improvement.

### 5.2 Tips

- **`/btw`** asks a question while Claude is working. It is for questions only, not changes.
- **Keep giving instructions during long runs.** Claude either queues them as the next task, or
  stops the running job and restarts it with the new directions.
- **`/recap`** (or just ask) after a process has run for hours.
- **ESC is your friend.** If you notice a mistake in your message only after you hit return,
  press ESC to stop Claude before it acts on it, then send the corrected message. Pressing ESC
  twice goes back to an earlier message so you can edit it and send it again.
- **When a question from Claude doesn't make sense, ask it to explain and give options.**
- **When you identify bottlenecks, have Claude write custom scripts.** For testing libraries locally with `npm pack`, Claude wrote a
  script that bumps the beta version and builds the `.tgz`, and another in translationCore that
  points `package.json` at the newest `.tgz` before building.
- **Ask Claude to make long jobs safe to stop and restart.** The accuracy history table reruns old
  versions of the code against local AI models. The plan estimated about 26 hours of model time
  for it, on a sample of at most 300 checks per case file; the full data would have been over 100
  hours (`plans/accuracy-history-spreadsheet.md`, "Size" and Step 4). Two things Claude built
  in made that workable:
  - *Resumable runs.* Each run writes its results one line per check as it goes
    (`scripts/accuracy-sweep/run-sweep.js`). If the run stops (a crash, a reboot, the laptop
    closed), running it again skips the checks that are already done and carries on.
  - *A cache of AI answers.* A small proxy sits between the code and the model server
    (`scripts/accuracy-sweep/ai-cache-proxy.js`). It saves every answer, and when it sees the
    same request again (same model, same prompt) it returns the saved answer instead of asking
    the model. Many old versions send identical prompts, so only the first one pays for the
    model's time. With a fixed seed the model gives the same answer either way, so the cache
    changes no result, only the time.
  - The lesson: before starting a job that runs for hours, ask Claude to make it resumable and to
    cache the expensive calls. Then stopping it, fixing a bug or rerunning it costs little.

### 5.3 Take-home lessons

1. **Start from a plan file in the repo.** It is the memory between sessions and keeps both of you
   on track.
2. **Write the request like a spec for a stranger:** what to deliver, what Claude cannot know, how
   to measure, and "ask instead of guessing".
3. **You decide; Claude recommends.** Answer its open questions, review its commits.
4. **Bring the domain knowledge.** The best data idea (alignments) and the bad data (English
   "Arabic") needed a person who knows the field.
5. **Real data before features.** Hand-written cases flatter; real data tells the truth. To train
   a model, plan for lots of data, disk and time, and keep some data out for testing.
6. **Measure, and accept "not adopted".** Most ideas did not help, and knowing that was worth it.

## 6. Open questions for the author

1. **Slide format:** a claude.ai slide deck, Google Slides or PowerPoint? *Recommended:* a claude.ai
   deck in unfoldingWord colors; it can be downloaded as PowerPoint or PDF.
2. **Live demo:** show Claude Code writing a small plan live, or recorded examples only?
   *Recommended:* recorded examples (screenshots of a plan's open questions and of "what is the
   next step?"); 15 minutes leaves no room for waiting.
3. **Work before 2026-11-04** (building the feature, August to October): leave it out?
   *Recommended:* yes, for a 15-minute talk.

## 7. Steps to build it

1. **Finish the numbers** — done 2026-12-02: the spreadsheet is rebuilt with the 4B runs
   (`spreadsheets/accuracy-history.xlsx`), and the table in 4.2 matches its Summary sheet.
2. **Write the handout:** the plan-request template made general (no translationCore names), the
   results table, the data story and section 5. Done when: the author approves it.
3. **Build the slides** from section 2: a screenshot of the spreadsheet's Summary sheet and chart
   (`spreadsheets/accuracy-history.xlsx`) and of `spreadsheets/training-data.xlsx`'s Summary sheet,
   the workflow as a diagram, an excerpt of
   the request file, one plan's open questions with answers. Format per Q1, in unfoldingWord colors.
4. **Dry run.** Check every number on a slide against its source. Done when: each claim has its
   source in the speaker notes and the talk fits 15 minutes.
