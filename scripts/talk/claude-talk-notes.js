/**
 * Speaker notes for the slides of plans/working-with-claude-opus-talk.md, one entry per slide in
 * order: talking points to say, then where each number comes from. They show in the speaker notes
 * and in presenter view (Google Slides: Slideshow ▸ Presenter view; PowerPoint: Slide Show ▸ Use
 * Presenter View), which opens in its own window that can be moved to another screen.
 * Minutes are the plan's budget for each slide (15 in all).
 */
const notes = [
  {
    minutes: 0,
    points: [
      'Welcome. This talk is about learning to work with Claude Opus in Claude Code on a real, existing project.',
      'The examples all come from one project: improving the translationWords suggestions in translationCore during November 2026.',
      'The project is the case study, not the subject. You do not need to know translationCore.',
    ],
    sources: ['Plan section 1.'],
  },
  {
    minutes: 1,
    points: [
      'The question we set out to answer: can Claude Opus carry real work on an existing project?',
      'The case study in one line: when a checker reviews a key term, the tool suggests which words in the verse translate it, in any language.',
      'It uses two things: the history of how translators rendered the term before, and a small AI model on the user\'s own computer.',
      'One number to remember: with no history to go on, the first suggestion went from right 12% of the time to 70%.',
      'The rest of the talk is how we worked with Claude to get there.',
    ],
    sources: [
      '12.3% → 70.3%: first suggestion exactly right, with AI (1.7B model with the algorithm), no history, 1,583 checks no released fine-tune trained on; 2026-11-04 vs 2026-11-29. spreadsheets/accuracy-history.xlsx; plan 4.2.',
    ],
  },
  {
    minutes: 2.5,
    points: [
      'This is the process I use every day. Nothing here is special to our project.',
      'A local checkout and a feature branch, as for any work.',
      '/init writes CLAUDE.md, a guide to the project for Claude. Commit it, and ask Claude to update it now and then. Ours now records the commands, the design decisions and the plan behind each one.',
      'Ask Claude for a plan as a Markdown file in plans/, and commit it. Claude keeps it up to date as the work goes.',
      'Claude asks questions right away. When there are many, I answer them by editing the plan file.',
      'After any break, I just ask "what is the next step?" The plan is the memory between sessions.',
      'I read every commit before Claude makes it. That has caught real problems.',
      'When I think of something new, I ask Claude to add it to the plan for later, so it does not derail the current step.',
    ],
    sources: [
      'Plan section 3.1. With several repos, check each out locally and give Claude the path (here ../tc-ui-toolkit and ../translationCore). /export saves a session; now used mainly to search earlier answers.',
    ],
  },
  {
    minutes: 1.5,
    points: [
      'This is part of a real request I gave Claude. Four parts matter most.',
      'Plan only, no code yet: planning and doing are separate steps.',
      'Who will read the plan: a later Claude session with no memory of this one. So the plan needs exact files and lines, the commit hash, and a "done when" check for each step.',
      'Ask, don\'t guess: open questions go at the end, each with a recommended answer. I answer them.',
      'Check my hunches against the code: I give my ideas, and Claude confirms or corrects each one before building on it.',
      'Then we work one step at a time, one commit per step, so any step can be reverted on its own.',
      'The handout has a general version of this template you can copy.',
    ],
    sources: [
      'plans/AI_prompt-algorithm-improve-partial-match.md and plans/AI_prompt-improve-llm-suggestions.md; plan section 3.2. Commits name their step (e.g. 8b4618b); 2c9a569 is a real revert.',
    ],
  },
  {
    minutes: 2.5,
    points: [
      'An honest picture, the good and the uncomfortable.',
      'Letting go of control is scary, mostly from experience with older models: watching it run scripts, install software or change other repos.',
      'It still makes the occasional rookie mistake, which I catch by reviewing changes before each commit: misreading something and heading the wrong way, or the wrong variable in a condition. But fewer than older models.',
      'The busy work is gone, like adding a UI element or localization.',
      'It is humbling: more elegant code than mine, and it found obvious bugs that had been there for years.',
      'Experimenting got cheap: the effort of setting up a test no longer limits what I try.',
      'It is great at spreadsheets that give an overview of a feature\'s goals. You will see one at the end.',
      'The quote: I thought I was managing a junior developer. Now it feels like it is coaching me. It still needs me for the domain knowledge.',
    ],
    sources: [
      'Plan section 5.1. Also: a plan keeps me on track (it helps with ADHD); Opus 5.5 works well for this, while Fable used credits much faster without a clear improvement.',
    ],
  },
  {
    minutes: 2,
    points: [
      'To train and test, we needed checks whose right answers we knew. There were almost none: 148 saved selections.',
      'My idea: translators\' word alignments already say which words translate each Greek or Hebrew word. So the alignments are the answers.',
      'The process, person and Claude together: find aligned bibles on DCS; Claude checks they are really aligned; I import them into translationCore; Claude turns the alignments into checks.',
      'The chart: 77,704 checks in 15 languages. Orange is held out, never trained on. All of Tamil is held out, so we can tell skill from memory.',
      'The model: Qwen3, chosen for speed and accuracy, with a 0.6B size for older PCs.',
      'Training takes a lot of disk and time, and Claude insists on testing every model before it is used. Several runs were not released because of that.',
      'The pattern: you bring the domain; Claude builds the tooling.',
    ],
    sources: [
      'Plan 3.4 and 3.5; spreadsheets/training-data.xlsx (2026-12-02): 87 files from 66 projects, 6 gateway languages, 25,819 OT and 51,885 NT checks. Training 68,443 checks (52 projects); held out 9,261 (14 projects). R0v8: 35,065 train, 1,936 validation, 6,534 test examples. 101 GB in llmTraining/outputs; about 1.5 to 5 hours per 1.7B run. Qwen2.5 followed instructions less well; Qwen3.5 was very slow.',
    ],
  },
  {
    minutes: 1.5,
    points: [
      'Ask Claude for measurements, not opinions. Three examples.',
      'Our hand-written test cases said 83% right. Real cases from translators\' work said 36%. Our own cases flattered the model.',
      'One line in the prompt, "PREVIOUS TRANSLATIONS: none", dropped the small model from 16.4% to 0.8%. It read "none" as "give no answer". Only a measurement finds that.',
      'About 20 prompt variants measured in one plan; one was kept.',
      'So: a baseline before every change, held-out data, paired comparisons, and pass/fail gates written before the run.',
      '"Not adopted" is a normal result, and knowing that is worth it.',
    ],
    sources: [
      'Plan 3.3 and 4.3. 83% and 87% on 23 hand-written cases vs 36% and 45% on 25 real cases (improve-llm-suggestions.md, Outcome); the slide shows the first model\'s pair. 16.4% → 0.8%: improve-single-prompt.md, N1. Paired comparison: exact McNemar p (scripts/compare-prompt-variants.js).',
    ],
  },
  {
    minutes: 1.5,
    points: [
      'Quick practical tips.',
      '/btw asks a question while Claude keeps working. Questions only, not changes.',
      'ESC: if you spot a mistake after hitting return, stop Claude and send the fix.',
      '/recap catches you up after a long run.',
      'You can keep giving instructions during long runs; Claude queues them or restarts the job.',
      'When a question from Claude makes no sense, ask it to explain and give options.',
      'Have Claude script your slow steps, and make long jobs resumable and cached, so stopping or rerunning costs little.',
    ],
    sources: [
      'Plan section 5.2. ESC twice goes back to an earlier message to edit and resend it (try it before the talk). Scripts: a beta-version bump and npm pack .tgz builder; a translationCore package.json updater. Resumable runs: scripts/accuracy-sweep/run-sweep.js; cache: scripts/accuracy-sweep/ai-cache-proxy.js.',
    ],
  },
  {
    minutes: 1.5,
    points: [
      'The result, from a spreadsheet Claude built. Each point re-runs that date\'s code and models on the same held-out checks.',
      'The biggest jump was fine-tuning on our own data, between 11-11 and 11-17.',
      'Without history, from nearly useless to about 70% right.',
      'Tamil, which no model was trained on, gained as much as the trained languages. The model learned a skill, not answers.',
      'And the second point of this slide: Claude is great at overview spreadsheets like this one. Others can see the progress without reading the plans.',
    ],
    sources: [
      'spreadsheets/accuracy-history.xlsx, Summary sheet; plan 4.2. 1,583 known-language checks and 4,404 Tamil checks; 1.7B model with the algorithm. 11-29+ adds history from the project\'s other books. Points are steps, not evenly spaced days.',
      'Caveat: the 2026-12-02 rebuild gave the same numbers as 12-01, so it most likely re-scored runs made before the same-verse history change; the with-history numbers may be a little high for every row alike (not checked).',
      '4B: with history 61.0% → 77.9%, no history 36.6% → 73.2%. 0.6B, no history: 1.9% → 58.6%.',
    ],
  },
  {
    minutes: 1,
    points: [
      'Four things to take home.',
      'Start from a plan file in the repo. It is the memory between sessions.',
      'You decide; Claude recommends. Answer its questions and review its commits.',
      'Bring the domain knowledge. The best data idea needed someone who knows the field.',
      'Measure, and accept "not adopted".',
      'The handout has the plan-request template, the workflow and the full case study. Questions?',
    ],
    sources: ['Plan section 5.3.'],
  },
];

/**
 * The notes text for one slide.
 * @param {number} index - the slide's position, from 0
 * @returns {string}
 */
function notesFor(index) {
  const { minutes, points, sources } = notes[index];
  const head = minutes ? `TALKING POINTS (about ${minutes} min)` : 'TALKING POINTS';
  return [head, ...points.map(t => `• ${t}`), '', 'SOURCES', ...sources.map(t => `• ${t}`)].join('\n');
}

module.exports = { notes, notesFor };
