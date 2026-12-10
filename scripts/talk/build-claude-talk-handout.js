#!/usr/bin/env node
/**
 * Builds the handout for plans/working-with-claude-opus-talk.md (Step 2) as a Word file, in
 * unfoldingWord colors. The .docx opens in Word, LibreOffice and Google Docs (upload it to Google
 * Drive). Its text comes from sections 3 to 5 of the plan; the plan-request template is made
 * general (no translationCore names).
 *
 *   npm install --no-save docx        (once; not a dependency of this package)
 *   node scripts/talk/build-claude-talk-handout.js [OUT.docx]
 *
 * OUT defaults to plans/working-with-claude-opus-handout.docx. The numbers are written in below,
 * from spreadsheets/accuracy-history.xlsx and spreadsheets/training-data.xlsx (2026-12-02): update
 * them here when the spreadsheets change.
 */
const fs = require('fs');
const path = require('path');

let docx;

try {
  docx = require('docx');
} catch (e) {
  console.error('docx is not installed: run `npm install --no-save docx` first.');
  process.exit(2);
}

const {
  AlignmentType, BorderStyle, Document, Footer, HeadingLevel, LevelFormat, Packer, PageNumber,
  Paragraph, ShadingType, Table, TableCell, TableRow, TextRun, WidthType,
} = docx;

const OUT = process.argv[2] || path.join(__dirname, '..', '..', 'plans', 'working-with-claude-opus-handout.docx');

// unfoldingWord brand colors
const OCEAN = '014263';
const INSPIRE = '31ADE3';
const TECH = '231F20';
const MIST = 'EEF7FB';
const GRID = 'B9CFDA';
const FONT = 'Calibri';
const MONO = 'Courier New';
const CONTENT_WIDTH = 9360; // US Letter with 1" margins, in DXA

// ---------- helpers ----------

/**
 * Text with **bold**, *italic* and `code` spans as runs (bold and italic may hold code).
 * @param {string} text
 * @param {object} [base] - run options for every run
 * @returns {TextRun[]}
 */
function runs(text, base = {}) {
  return text.split(/(\*\*[^*]+\*\*|\*[^*]+\*|`[^`]+`)/).filter(Boolean).flatMap(part => {
    if (part.startsWith('**')) {
      return runs(part.slice(2, -2), { ...base, bold: true });
    }

    if (part.startsWith('*') && part.length > 2) {
      return runs(part.slice(1, -1), { ...base, italics: true });
    }

    if (part.startsWith('`')) {
      return [new TextRun({ ...base, text: part.slice(1, -1), font: MONO, size: 19 })];
    }
    return [new TextRun({ ...base, text: part })];
  });
}

const p = (text, opts = {}) => new Paragraph({ children: runs(text), spacing: { after: 120 }, ...opts });
const h1 = text => new Paragraph({ heading: HeadingLevel.HEADING_1, children: [new TextRun(text)] });
const h2 = text => new Paragraph({ heading: HeadingLevel.HEADING_2, children: [new TextRun(text)] });
const bullet = (text, level = 0) => new Paragraph({ numbering: { reference: 'bullets', level }, children: runs(text), spacing: { after: 60 } });

/** a numbered list; each call to `numbered` gets its own reference so it restarts at 1 */
let listCount = 0;
const numberedRefs = [];

function numbered(items) {
  listCount += 1;
  const reference = `numbers-${listCount}`;
  numberedRefs.push(reference);
  return items.map(text => new Paragraph({ numbering: { reference, level: 0 }, children: runs(text), spacing: { after: 80 } }));
}

/** a shaded block of monospace lines, for the template */
function codeBlock(lines) {
  return lines.map((line, i) => new Paragraph({
    children: [new TextRun({ text: line || ' ', font: MONO, size: 18, color: TECH })],
    shading: { type: ShadingType.CLEAR, color: 'auto', fill: MIST },
    spacing: { before: i === 0 ? 120 : 0, after: i === lines.length - 1 ? 160 : 0 },
    indent: { left: 144, right: 144 },
  }));
}

/** a table with a shaded header row; widths in DXA sum to CONTENT_WIDTH */
function table(widths, header, rows, { fontSize = 18 } = {}) {
  const border = { style: BorderStyle.SINGLE, size: 4, color: GRID };
  const borders = { top: border, bottom: border, left: border, right: border };
  const cell = (text, i, isHeader) => new TableCell({
    width: { size: widths[i], type: WidthType.DXA },
    borders,
    shading: isHeader ? { type: ShadingType.CLEAR, color: 'auto', fill: OCEAN } : undefined,
    margins: { top: 60, bottom: 60, left: 100, right: 100 },
    children: [new Paragraph({
      keepNext: true, // keep the table on one page
      alignment: !isHeader && i > 0 && /^[\d.]+%$/.test(text) ? AlignmentType.RIGHT : AlignmentType.LEFT,
      children: runs(text, { size: fontSize, color: isHeader ? 'FFFFFF' : TECH, bold: isHeader || undefined }),
    })],
  });
  return new Table({
    width: { size: CONTENT_WIDTH, type: WidthType.DXA },
    columnWidths: widths,
    rows: [
      new TableRow({ tableHeader: true, cantSplit: true, children: header.map((t, i) => cell(t, i, true)) }),
      ...rows.map(r => new TableRow({ cantSplit: true, children: r.map((t, i) => cell(t, i, false)) })),
    ],
  });
}

const spacer = () => new Paragraph({ children: [], spacing: { after: 120 } });

// ---------- content ----------

const children = [
  new Paragraph({ heading: HeadingLevel.TITLE, children: [new TextRun('Working with Claude Opus')] }),
  new Paragraph({
    children: [new TextRun({ text: 'Handout: what we learned using Claude Code to improve translationWords suggestions', color: INSPIRE, size: 26 })],
    spacing: { after: 240 },
  }),
  p('This handout goes with a 15-minute talk for developers and technical leads. It is about learning to work with Claude Opus in Claude Code on an existing project: the day-to-day process, how to ask for and work from a plan, how to keep the work honest, and practical tips. The case study at the end, improving translationCore\'s translationWords suggestions in November 2026, supplies the examples and the numbers.'),

  h1('1. The day-to-day workflow'),
  ...numbered([
    '**Check out the repo locally** and **create a feature branch** for the work.',
    '**Run `/init`.** It writes `CLAUDE.md`, a guide to the project for Claude. Commit it, and every so often tell Claude to update it. (In our repo it now records commands, design decisions and the plan behind each one.)',
    '**Ask Claude to write a plan** as a Markdown file in `plans/`, and commit it. Claude updates it as the work goes (status, results, decisions), so it can pick up where it left off after an interrupted session.',
    '**Answer its questions.** Claude starts asking right away. When there are many, answer by editing the plan file (plans end with "Open questions", each with a recommended answer); otherwise answer in the chat.',
    '**When you come back after an interruption, ask "what is the next step?"**',
    '**Review every commit before Claude makes it.** This has caught real problems.',
    '**When you think of something to try, ask Claude to add it to the plan for later**, so it does not derail the current step.',
    '**Several repos:** check each one out locally and give Claude the path.',
    '**`/export`** saves the session. At first it seemed needed in case a session was lost, but the plan has been enough for that; it is now mainly for searching earlier answers.',
  ]),

  h1('2. Asking for a plan: a template'),
  p('Copy this, fill in the parts in angle brackets, and leave out what does not apply. It is a general version of the requests we used.'),
  ...codeBlock([
    'Write a plan for <the change> in <file or function>.',
    'Deliver the plan only. Do not change any code yet.',
    '',
    '## Who will read the plan',
    'Claude will carry out the plan in a later session, with no access',
    'to this conversation. It will have this repo and CLAUDE.md. So the',
    'plan has to stand on its own:',
    '- Name exact functions, files and line numbers (as of the current',
    '  commit), and include the commit hash so drift can be spotted.',
    '- Make each step small enough to finish and verify on its own, with',
    '  a concrete "done when" check (a test that passes, a command and',
    '  its expected output).',
    '- Write down every decision and why, so it is not re-opened.',
    '- List anything that needs my input under "Open questions", each',
    '  with your recommended answer, instead of guessing.',
    '',
    '## Where to save it',
    'plans/<name>.md',
    '',
    '## Background',
    '<What the code does now, its inputs and outputs, and what it must',
    'stay compatible with.>',
    '',
    '## What you cannot know from the code',
    '<Facts about the users, the data or the domain, e.g. "the text can',
    'be in any language and script; no word lists".>',
    '',
    '## The problem',
    '<What is wrong, with an example.>',
    '',
    'Things I have noticed. Check each one against the code before',
    'relying on it:',
    '- <hunch 1>',
    '- <hunch 2>',
    '',
    '## What the plan should cover',
    '1. Diagnosis: confirm or correct my observations, citing lines.',
    '2. Options with their trade-offs, and your recommendation.',
    '3. How to measure it: the baseline, the data, what counts as',
    '   better.',
    '4. Test cases to add, with concrete inputs and expected results.',
    '5. Risks.',
    '6. Steps in order. Step 0 records the baseline. One step per',
    '   change, each ending with the tests passing. Note which steps',
    '   can be reverted on their own.',
    '7. Open questions, each with your recommended answer.',
    '',
    '## Constraints',
    '- Keep <the public contract: signatures, return shapes, files>.',
    '- <No new dependencies / no network calls, as applies.>',
    '- <test command> must pass after every step.',
  ]),
  p('Why these parts:'),
  bullet('**"Deliver the plan only."** Planning and doing are separate steps.'),
  bullet('**"Who will read the plan"** is a later Claude session with no memory of this one, so the plan needs exact places, the commit hash, a "done when" check per step and every decision with its reason.'),
  bullet('**"What you cannot know"** is where your domain knowledge goes in.'),
  bullet('**"Check each one against the code"** turns your hunches into things Claude confirms or corrects, instead of things it builds on.'),
  bullet('**How to measure** is part of the request, not an afterthought.'),
  p('Then work one step at a time, with one commit per step and the step named in the commit message, so each step can be reverted on its own. Each plan grows a dated **Results** section: what ran, the numbers, the decision.'),

  h1('3. Keep the work honest: ask for measurements'),
  bullet('**A baseline** before every change.'),
  bullet('**A try-out set and a test set.** Many variants tried on one set will find some that win by chance; look at the test set once.'),
  bullet('**Paired comparisons:** on the same checks, count "right only before" and "right only after" (with an exact McNemar test), instead of comparing two averages.'),
  bullet('**Held-out data** for anything trained: scoring a model on its own training data measures memory.'),
  bullet('**Gates written before the run:** if one is not met, stop and ask.'),
  bullet('**"Not adopted" is a normal result.** About 20 prompt variants were measured in one plan; one was kept.'),
  bullet('**Let Claude build the measuring tools:** evaluation suites, data builders, run comparers. For our history table it built a "time machine": each old commit in its own git worktree, a caching proxy and resumable runs.'),

  h1('4. Tips'),
  bullet('**`/btw`** asks a question while Claude is working. It is for questions only, not changes.'),
  bullet('**Keep giving instructions during long runs.** Claude either queues them as the next task, or stops the running job and restarts it with the new directions.'),
  bullet('**`/recap`** (or just ask) after a process has run for hours.'),
  bullet('**ESC is your friend.** If you notice a mistake in your message only after you hit return, press ESC to stop Claude before it acts on it, then send the corrected message. Pressing ESC twice goes back to an earlier message so you can edit it and send it again.'),
  bullet('**When a question from Claude doesn\'t make sense, ask it to explain and give options.**'),
  bullet('**When you find a bottleneck, have Claude write a script for it.** For testing libraries locally with `npm pack`, Claude wrote a script that bumps the beta version and builds the `.tgz`, and another in the app that points `package.json` at the newest `.tgz` before building.'),
  bullet('**Ask Claude to make long jobs safe to stop and restart.** Two things made our long accuracy runs workable:'),
  bullet('*Resumable runs:* each run writes its results one line per check as it goes, so running it again after a crash or reboot skips what is done.', 1),
  bullet('*A cache of AI answers:* a small proxy between the code and the model server saves every answer and returns it when it sees the same request again. With a fixed seed the cache changes no result, only the time.', 1),

  h1('5. What it is like'),
  bullet('**Letting go of control is scary,** mostly because of experience with older models: watching Claude run shell scripts, install software or change other repos.'),
  bullet('**It still makes the occasional rookie mistake,** caught by reviewing code changes before each commit: it can misread something and head the wrong way, or use the wrong variable in a condition. But it makes fewer mistakes than older models.'),
  bullet('**It removes the busy work** that used to take so much time, such as adding a UI element or localization.'),
  bullet('**It is humbling:** it does things more elegantly than I had been doing them, and finds obvious bugs that had been there for years.'),
  bullet('**Experimenting got cheap.** Before, the effort of setting up a test limited what I could try.'),
  bullet('**It is great at spreadsheets that give a high-level overview of a feature\'s goals:** for us, one of accuracy at each step (a summary sheet with a chart, plus details and how it was measured) and one of the training and test data. Both can be shown to others without asking them to read the plans.'),
  bullet('**It seems to sense where I\'m going.** When I ask about something, it often sees where that could lead and starts offering options.'),
  bullet('**The roles shifted.** I thought I was managing a junior developer; now it feels like it is managing and coaching me. It needs me for the domain knowledge and experience, but it learns quickly.'),
  bullet('**A plan keeps me on track.** Working from a plan helps with ADHD: I just ask what the next step is.'),
  bullet('**Model choice:** Opus 5.5 works well for this process. In my experience Fable used credits much faster without a clear improvement.'),

  h1('6. Take-home lessons'),
  ...numbered([
    '**Start from a plan file in the repo.** It is the memory between sessions and keeps both of you on track.',
    '**Write the request like a spec for a stranger:** what to deliver, what Claude cannot know, how to measure, and "ask instead of guessing".',
    '**You decide; Claude recommends.** Answer its open questions, review its commits.',
    '**Bring the domain knowledge.** The best data idea (word alignments) and the bad data (English text in the "Arabic" bible) needed a person who knows the field.',
    '**Real data before features.** Hand-written cases flatter; real data tells the truth. To train a model, plan for lots of data, disk and time, and keep some data out for testing.',
    '**Measure, and accept "not adopted".** Most ideas did not help, and knowing that was worth it.',
  ]),

  h1('7. The case study: translationWords suggestions'),
  h2('The problem'),
  p('When a checker reviews a translationWords check in translationCore, they select the target-language words that translate a key term. The suggestions feature guesses those words with a **matching algorithm** (how translators rendered the term before, the "history") and a **small AI model** on the user\'s own computer. The target can be any language, so nothing can assume English or Latin script.'),

  h2('Accuracy over time'),
  p('Each row re-runs that date\'s code and models on the same checks, none of which any released fine-tune trained on: 1,583 checks in known languages and 4,404 Tamil checks. "Right" means the first suggestion is exactly the words the translator aligned. "With AI" is what translationCore showed: the 1.7B model (the default) with the algorithm. Dates are 2026.', { keepNext: true }),
  table(
    [700, 2860, 1160, 1160, 1160, 1160, 1160],
    ['Date', 'What changed', 'Algorithm only, history', 'With AI, history', 'With AI, no history', 'Tamil, history', 'Tamil, no history'],
    [
      ['11-04', 'Starting point (stock Qwen3 1.7B)', '53.1%', '49.8%', '12.3%', '54.8%', '5.1%'],
      ['11-05', 'Algorithm: partial and fuzzy matching', '54.0%', '50.2%', '12.3%', '57.6%', '5.1%'],
      ['11-11', 'AI prompt and answer parsing; temperature 0.7 → 0.1', '55.0%', '55.0%', '15.9%', '58.2%', '14.0%'],
      ['11-17', 'First fine-tuned models', '55.0%', '72.3%', '59.1%', '75.6%', '45.0%'],
      ['11-21', 'Algorithm confidence fitted on data', '55.0%', '71.9%', '59.1%', '75.4%', '45.0%'],
      ['11-25', 'No-history prompt; retrained models', '55.0%', '74.6%', '67.1%', '76.0%', '59.6%'],
      ['11-26', 'Algorithm: original-language history', '55.1%', '74.5%', '67.1%', '76.1%', '59.6%'],
      ['11-28', 'Original words in the no-history prompt', '55.1%', '74.5%', '68.3%', '76.1%', '63.7%'],
      ['11-29', 'Models retrained on more languages', '55.1%', '75.2%', '70.3%', '76.8%', '66.8%'],
      ['11-29', 'Plus history from the project\'s other books', '57.7%', '75.4%', '70.3%', '77.7%', '66.8%'],
    ],
  ),
  spacer(),
  bullet('The biggest jump was fine-tuning on our own data (11-11 → 11-17): +17 points with history, +43 without.'),
  bullet('Without history the stock model was nearly useless (12%; 5% on Tamil); now 70% and 67%.'),
  bullet('Tamil, never trained on, gained as much as the trained languages: the models learned a skill.'),
  bullet('Some careful changes moved accuracy by less than a point. They had other value (11-21 made the confidence numbers honest).'),
  bullet('The 0.6B model (for low-memory computers), no history: 1.9% → 58.6%. The 4B model (the large option), with AI: with history 61.0% → 77.9%, no history 36.6% → 73.2%.'),
  p('A caveat: these runs most likely used the test data from before a 2026-12-01 fix that stopped a check\'s history from holding the answers of other checks in the same verse. If so, the "with history" numbers may be a little high, for every row alike.', { children: runs('A caveat: these runs most likely used the test data from before a 2026-12-01 fix that stopped a check\'s history from holding the answers of other checks in the same verse. If so, the "with history" numbers may be a little high, for every row alike.', { italics: true, size: 20 }) }),

  h2('The test and training data'),
  p('Nothing above works, and no model can be trained, without checks whose right answers are known. There were none at the start.'),
  p('**Where the answers come from.** Checkers\' saved selections barely existed: 148 checks across all projects. The author\'s idea: translators\' **word alignments** already say which target words translate each Greek or Hebrew word. So a check\'s expected answer is the target words aligned to its quote, and its history is the aligned answers of earlier checks in the same group. The cost: alignments can include small words a checker would leave out.'),
  p('**How it started:**'),
  ...numbered([
    '**23 hand-written cases**, each aimed at one weakness. Stock models got 83% and 87%.',
    '**25 real cases** from aligned projects. The same models got 36% and 45%. Our own cases flattered the model.',
    '**A bulk builder** that turns every check of an aligned project into a case: 26,369 checks from 26 projects at first.',
  ]),
  p('**How we gathered more aligned projects** (person and Claude together):'),
  ...numbered([
    '**Find aligned bibles** on DCS (Door43 Content Service), using the DCS search built into one of our libraries: Claude wrote a plan for the search there.',
    '**Have Claude check** that the USFM files are actually aligned, by verifying they contain alignment markers, and list the ones that do.',
    '**Download** those repos as zip files.',
    '**Import** the aligned USFM into translationCore and select the gateway language for translationWords.',
    '**Have Claude build the cases:** one per translationWords check, with the answer made by mapping the check\'s original-language quote to the target language through the word alignments.',
  ]),
  p('**Result** (2026-12-02): 77,704 checks in 87 files from 66 projects: 15 target languages, 6 gateway languages (English, Russian, Arabic, Latin American Spanish, Indonesian, Farsi), 25,819 Old Testament and 51,885 New Testament checks.'),
  p('**How the data got better:**'),
  bullet('**Split by project**, since the same verses appear in several files; otherwise test verses leak into training.'),
  bullet('**Filter cases that teach nothing, judged per language:** a fixed word limit would have dropped mostly Vietnamese, which writes each syllable as a word (348 of 382 cases, against 17).'),
  bullet('**Train on what the app actually asks the AI;** cases the algorithm answers with certainty were mostly dropped.'),
  bullet('**Look with your own eyes:** Claude made a hand-check page; the author judged 50 doubtful cases, all right, so they were kept.'),
  bullet('**Check the data is what you think:** the "Arabic" phrases were English, because one Arabic bible has English text aligned in most books. Fixed, and guarded by a check.'),
  bullet('**Ask Claude to find the gaps:** languages and testaments with too little data.'),
  bullet('**Broaden where thin:** 76% of training examples had the English gateway language and none an English target. More languages lifted the fine-tunes: English-target test files with no history went from 33-53% to 56-74%.'),
  bullet('**Keep data and app in step:** a test fails if the app\'s prompt changes without the data exporter.'),
  bullet('**Don\'t let the history give the answer away:** a check\'s history no longer holds the answers of other checks in the same verse.'),

  h2('Choosing and training the AI model'),
  p('The suggestions run on the user\'s own computer, so the model had to balance speed and accuracy, and some users have older PCs with little memory and no GPU.'),
  bullet('**Qwen3** was chosen: trained on 119 languages and dialects (Qwen\'s published figure), gave the best results, followed instructions well, and was quick with thinking turned off. Its 0.6B size runs on low-memory PCs.'),
  bullet('**Qwen2.5** followed instructions less well. **Qwen3.5** was very slow, even with thinking turned off.'),
  p('Training: LoRA fine-tunes with Apple MLX on a Mac, converted to GGUF for Windows and Linux, released in three sizes: 1.7B (the default), 0.6B (for low-memory PCs) and 4B. What we learned:'),
  bullet('**Hold some data out.** 14 whole projects (9,261 checks, and one language, Tamil, entirely) are never trained on; the other 52 projects (68,443 checks) are. After filtering, the latest fine-tune has 35,065 training, 1,936 validation and 6,534 test examples.'),
  bullet('**Training uses a lot of disk** (101 GB of outputs) **and time** (about 1.5 to 5 hours per 1.7B run on the Mac, plus conversion and scoring, and there were many runs).'),
  bullet('**Claude insists on testing each trained model** against both the training and the held-out data before it is used. Several runs were not released because of this.'),

  h2('Surprises the measurements found'),
  ...numbered([
    '**One word can break a small model.** "PREVIOUS TRANSLATIONS: none" dropped the 1.7B from 16.4% to 0.8%: it read "none" as "give no answer".',
    '**Placement matters.** Moving `/no_think` to the end of the system prompt broke batched answers on the small model.',
    '**Intuition about evidence can be wrong.** How often translators chose a rendering did not predict whether it was right.',
    '**Prompt tweaks rarely beat training,** and a prompt that helps a stock model can hurt a fine-tune that learned the old one.',
    '**The scoring tool changes the score.** One app\'s engine on the Mac gave lower, different answers than plain `llama-server` for the same model file.',
  ]),

  h2('The plans, in order'),
  table(
    [900, 5160, 3300],
    ['Date', 'Plan', 'Outcome'],
    [
      ['11-05', 'Matching when the exact term is not in the history', 'Adopted, 6 steps, one commit each'],
      ['11-09', 'Prompt, answer parsing, evaluation suite', 'Adopted; built the measuring tools'],
      ['11-15', 'Fine-tune small Qwen3 models on translators\' alignments', 'Adopted; the largest gain'],
      ['11-20', 'Make the algorithm\'s confidences mean what they say', 'Adopted'],
      ['11-22', 'About 20 prompt variants, 3 retrains', 'Mostly not adopted'],
      ['11-24', 'Answers too short or too long', 'Not adopted'],
      ['11-25', 'Word alignments as extra history', 'Built, off by default after measuring'],
      ['11-26', 'History keyed by the Greek and Hebrew words', 'Algorithm adopted; AI partly'],
      ['11-30', 'Re-run every past version (the table above)', 'The accuracy table'],
    ],
    { fontSize: 19 },
  ),
];

// ---------- document ----------

const numberingConfig = [
  {
    reference: 'bullets',
    levels: [
      { level: 0, format: LevelFormat.BULLET, text: '•', alignment: AlignmentType.LEFT, style: { paragraph: { indent: { left: 540, hanging: 270 } } } },
      { level: 1, format: LevelFormat.BULLET, text: '–', alignment: AlignmentType.LEFT, style: { paragraph: { indent: { left: 1080, hanging: 270 } } } },
    ],
  },
  ...numberedRefs.map(reference => ({
    reference,
    levels: [{ level: 0, format: LevelFormat.DECIMAL, text: '%1.', alignment: AlignmentType.LEFT, style: { paragraph: { indent: { left: 540, hanging: 360 } } } }],
  })),
];

const doc = new Document({
  creator: 'unfoldingWord',
  title: 'Working with Claude Opus: handout',
  styles: {
    default: { document: { run: { font: FONT, size: 22, color: TECH } } },
    paragraphStyles: [
      { id: 'Title', name: 'Title', basedOn: 'Normal', next: 'Normal', run: { font: FONT, size: 48, bold: true, color: OCEAN }, paragraph: { spacing: { before: 0, after: 60 }, keepNext: true } },
      { id: 'Heading1', name: 'Heading 1', basedOn: 'Normal', next: 'Normal', quickFormat: true, run: { font: FONT, size: 32, bold: true, color: OCEAN }, paragraph: { spacing: { before: 360, after: 120 }, keepNext: true, outlineLevel: 0 } },
      { id: 'Heading2', name: 'Heading 2', basedOn: 'Normal', next: 'Normal', quickFormat: true, run: { font: FONT, size: 26, bold: true, color: INSPIRE }, paragraph: { spacing: { before: 240, after: 100 }, keepNext: true, outlineLevel: 1 } },
    ],
  },
  numbering: { config: numberingConfig },
  sections: [{
    properties: { page: { size: { width: 12240, height: 15840 }, margin: { top: 1440, bottom: 1440, left: 1440, right: 1440 } } },
    footers: {
      default: new Footer({
        children: [new Paragraph({
          alignment: AlignmentType.RIGHT,
          children: [new TextRun({ text: 'Working with Claude Opus · ', size: 18, color: '5F6B73' }), new TextRun({ children: [PageNumber.CURRENT], size: 18, color: '5F6B73' })],
        })],
      }),
    },
    children,
  }],
});

Packer.toBuffer(doc).then(buffer => {
  fs.writeFileSync(OUT, buffer);
  console.log('wrote', OUT);
});
