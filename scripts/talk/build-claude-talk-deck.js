#!/usr/bin/env node
/**
 * Builds the slides for plans/working-with-claude-opus-talk.md (section 2) as a PowerPoint file,
 * in unfoldingWord colors, with native charts and speaker notes (talking points and sources, from
 * claude-talk-notes.js) that show in presenter view.
 * The .pptx opens in PowerPoint, Keynote and Google Slides (upload it to Google Drive).
 *
 *   npm install --no-save pptxgenjs        (once; not a dependency of this package)
 *   node scripts/talk/build-claude-talk-deck.js [OUT.pptx]
 *
 * OUT defaults to plans/working-with-claude-opus-talk.pptx. The numbers are written in below, from
 * spreadsheets/accuracy-history.xlsx and spreadsheets/training-data.xlsx (2026-12-02): update them
 * here when the spreadsheets change.
 */
const fs = require('fs');
const path = require('path');

let pptxgen;
let JSZip;

try {
  pptxgen = require('pptxgenjs');
  // jszip comes with pptxgenjs
  JSZip = require(require.resolve('jszip', { paths: [require.resolve('pptxgenjs')] }));
} catch (e) {
  console.error('pptxgenjs is not installed: run `npm install --no-save pptxgenjs` first.');
  process.exit(2);
}

const { notesFor } = require('./claude-talk-notes');

const OUT = process.argv[2] || path.join(__dirname, '..', '..', 'plans', 'working-with-claude-opus-talk.pptx');

// unfoldingWord brand colors
const HEX = {
  inspire: '31ADE3', ocean: '014263', tech: '231F20', cultivate: '70C9CC', kindle: 'E59D33',
  white: 'FFFFFF', mist: 'EEF7FB', grey: '5F6B73', grid: 'D9E2E7',
};
const THEME = {
  name: 'unfoldingWord',
  headFontFace: 'Calibri',
  bodyFontFace: 'Calibri',
  colors: {
    dk1: HEX.tech, lt1: HEX.white, dk2: HEX.ocean, lt2: HEX.mist,
    accent1: HEX.inspire, accent2: HEX.ocean, accent3: HEX.cultivate, accent4: HEX.kindle,
    accent5: HEX.grey, accent6: '0B7FB0', hlink: '0B7FB0', folHlink: HEX.ocean,
  },
};

const pres = new pptxgen();
pres.layout = 'LAYOUT_16x9'; // 10 x 5.625
pres.title = 'Working with Claude Opus';
pres.author = 'unfoldingWord';
pres.theme = { headFontFace: THEME.headFontFace, bodyFontFace: THEME.bodyFontFace };
const C = pres.SchemeColor;

const W = 10;
const MX = 0.5;

// Layouts
pres.defineSlideMaster({
  title: 'DARK_TITLE',
  background: { color: C.text2 },
  objects: [
    { placeholder: { options: { name: 'title', type: 'title', x: MX, y: 1.5, w: 9, h: 1.3, fontSize: 44, bold: true, color: C.background1, valign: 'bottom', margin: 0 }, text: '' } },
    { placeholder: { options: { name: 'body', type: 'body', x: MX, y: 3.0, w: 9, h: 1.2, fontSize: 20, color: C.accent3, valign: 'top', margin: 0 }, text: '' } },
  ],
});
pres.defineSlideMaster({ title: 'DARK', background: { color: C.text2 }, objects: [] });
pres.defineSlideMaster({
  title: 'CONTENT',
  background: { color: C.background1 },
  objects: [
    { placeholder: { options: { name: 'title', type: 'title', x: MX, y: 0.3, w: 9, h: 0.75, fontSize: 32, bold: true, color: C.text2, valign: 'middle', margin: 0 }, text: '' } },
  ],
  slideNumber: { x: 9.2, y: 5.2, w: 0.5, h: 0.3, fontSize: 10, color: C.accent5, align: 'right' },
});

// helpers
const box = (slide, name, x, y, w, h, fill) => slide.addShape(pres.shapes.ROUNDED_RECTANGLE, {
  x, y, w, h, rectRadius: 0.08, fill: { color: fill }, line: { color: fill }, objectName: name,
});
const circleNum = (slide, n, x, y, d, fill, color) => slide.addText(String(n), {
  shape: pres.shapes.OVAL, x, y, w: d, h: d, fill: { color: fill }, line: { color: fill },
  fontSize: Math.round(d * 30), bold: true, color, align: 'center', valign: 'middle', margin: 0,
  isTextBox: true, objectName: `step ${n}`,
});
const text = (slide, t, o) => slide.addText(t, { isTextBox: true, margin: 0, color: C.text1, fontSize: 14, valign: 'top', ...o });

// 1. Title
pres.addSection({ title: 'Opening' });
{
  const s = pres.addSlide({ masterName: 'DARK_TITLE', sectionTitle: 'Opening' });
  s.addText('Working with Claude Opus', { placeholder: 'title' });
  s.addText('What we learned using Claude Code to improve translationWords suggestions', { placeholder: 'body' });
  s.addNotes(notesFor(0));
}

// 2. Why this talk
pres.addSection({ title: 'Why' });
{
  const s = pres.addSlide({ masterName: 'CONTENT', sectionTitle: 'Why' });
  s.addText('Why this talk', { placeholder: 'title' });
  text(s, [
    { text: 'The question', options: { bold: true, color: C.accent1, fontSize: 16, breakLine: true } },
    { text: 'Can Claude Opus carry real work on an existing project?', options: { fontSize: 18, breakLine: true } },
    { text: ' ', options: { fontSize: 10, breakLine: true } },
    { text: 'The case study', options: { bold: true, color: C.accent1, fontSize: 16, breakLine: true } },
    { text: 'translationCore suggests which words in a verse translate a key term, in any language, using how translators rendered it before (the "history") and a small AI model on the user\'s own computer.', options: { fontSize: 16 } },
  ], { x: MX, y: 1.3, w: 4.9, h: 3.6 });
  box(s, 'stat card', 5.8, 1.3, 3.7, 3.4, C.text2);
  text(s, 'With no history to go on', { x: 6.1, y: 1.6, w: 3.1, h: 0.4, color: C.accent3, fontSize: 16 });
  text(s, [
    { text: '12%', options: { color: C.background1 } },
    { text: ' → ', options: { color: C.accent3 } },
    { text: '70%', options: { color: C.accent1 } },
  ], { x: 6.0, y: 2.1, w: 3.4, h: 1.2, fontSize: 46, bold: true, valign: 'middle' });
  text(s, 'of first suggestions exactly right, from the starting point to the latest version', { x: 6.1, y: 3.45, w: 3.1, h: 1.0, color: C.background1, fontSize: 14 });
  s.addNotes(notesFor(1));
}

// 3. The workflow
pres.addSection({ title: 'Working with Claude' });
{
  const s = pres.addSlide({ masterName: 'CONTENT', sectionTitle: 'Working with Claude' });
  s.addText('The workflow', { placeholder: 'title' });
  const steps = [
    ['Branch', 'Local checkout, a feature branch for the work'],
    ['/init', 'Writes CLAUDE.md, a guide to the project. Commit it; ask Claude to update it'],
    ['Plan file', 'Claude writes the plan in plans/ and keeps it up to date'],
    ['Answer', 'Reply to its open questions in the plan file or in the chat'],
    ['"What is the next step?"', 'The plan is the memory, so this works after any break'],
    ['Review', 'Read every commit before Claude makes it'],
    ['Park ideas', 'New ideas go into the plan for later, not into this step'],
  ];
  const colW = 2.05; const gap = 0.3; const top = 1.35;
  steps.forEach(([head, body], i) => {
    const row = i < 4 ? 0 : 1;
    const col = row === 0 ? i : i - 4;
    const offset = row === 0 ? 0 : (colW + gap) / 2;
    const x = MX + offset + col * (colW + gap);
    const y = top + row * 1.95;
    box(s, `card ${i + 1}`, x, y, colW, 1.7, C.background2);
    circleNum(s, i + 1, x + 0.15, y + 0.15, 0.45, C.accent1, C.background1);
    text(s, head, { x: x + 0.7, y: y + 0.15, w: colW - 0.8, h: 0.45, bold: true, color: C.text2, fontSize: 14, valign: 'middle', fit: 'shrink' });
    text(s, body, { x: x + 0.15, y: y + 0.7, w: colW - 0.3, h: 0.95, fontSize: 12, color: C.text1 });
  });
  s.addNotes(notesFor(2));
}

// 4. Asking for a plan
{
  const s = pres.addSlide({ masterName: 'CONTENT', sectionTitle: 'Working with Claude' });
  s.addText('Asking for a plan', { placeholder: 'title' });
  box(s, 'request excerpt', MX, 1.3, 4.6, 3.75, C.text2);
  text(s, 'From the request (plans/AI_prompt-algorithm-improve-partial-match.md)', { x: MX + 0.25, y: 1.45, w: 4.1, h: 0.5, fontSize: 11, color: C.accent3 });
  text(s, [
    { text: '"Deliver the plan only. Do not change any code yet."', options: { breakLine: true } },
    { text: ' ', options: { fontSize: 8, breakLine: true } },
    { text: '"Claude Opus 5.5 will carry out the plan in a later session, with no access to this conversation."', options: { breakLine: true } },
    { text: ' ', options: { fontSize: 8, breakLine: true } },
    { text: '"List anything that needs the author\'s input under \'Open questions\' instead of guessing."', options: { breakLine: true } },
    { text: ' ', options: { fontSize: 8, breakLine: true } },
    { text: '"Things I have noticed. Check each one against the code before relying on it."' },
  ], { x: MX + 0.25, y: 1.95, w: 4.1, h: 3.0, fontSize: 14, italic: true, color: C.background1 });
  const points = [
    ['Plan first, code later', 'Planning and doing are separate steps.'],
    ['Write for a stranger', 'Exact files and lines, the commit hash, a "done when" check for each step.'],
    ['Ask, don\'t guess', 'Open questions, each with a recommended answer.'],
    ['Check my hunches', 'Give your ideas; Claude confirms or corrects each one.'],
  ];
  points.forEach(([h, b], i) => {
    const y = 1.3 + i * 0.95;
    circleNum(s, i + 1, 5.45, y + 0.05, 0.4, C.accent1, C.background1);
    text(s, h, { x: 6.0, y, w: 3.5, h: 0.35, bold: true, color: C.text2, fontSize: 15 });
    text(s, b, { x: 6.0, y: y + 0.35, w: 3.5, h: 0.55, fontSize: 13 });
  });
  s.addNotes(notesFor(3));
}

// 5. What it's like
{
  const s = pres.addSlide({ masterName: 'CONTENT', sectionTitle: 'Working with Claude' });
  s.addText('What it\'s like', { placeholder: 'title' });
  const cards = [
    ['Letting go is scary', 'Watching it run scripts, install software, change other repos.'],
    ['Still a few rookie mistakes', 'Caught by reviewing changes before commit; fewer than older models.'],
    ['Busy work is gone', 'Adding a UI element or localization no longer eats the day.'],
    ['Humbling', 'More elegant code than mine, and old bugs found.'],
    ['Experimenting got cheap', 'Setting up a test no longer limits what I try.'],
    ['Overview spreadsheets', 'Great at one sheet that shows a feature\'s goals and progress.'],
  ];
  const cw = 2.85; const ch = 1.2; const gx = 0.225; const gy = 0.2;
  cards.forEach(([h, b], i) => {
    const x = MX + (i % 3) * (cw + gx);
    const y = 1.2 + Math.floor(i / 3) * (ch + gy);
    box(s, `card ${h}`, x, y, cw, ch, C.background2);
    text(s, h, { x: x + 0.2, y: y + 0.15, w: cw - 0.4, h: 0.35, bold: true, color: C.text2, fontSize: 14 });
    text(s, b, { x: x + 0.2, y: y + 0.52, w: cw - 0.4, h: 0.6, fontSize: 12 });
  });
  box(s, 'quote', MX, 4.05, 9, 0.95, C.text2);
  text(s, '"I thought I was managing a junior developer. Now it feels like it is coaching me."', {
    x: MX + 0.3, y: 4.1, w: 8.4, h: 0.85, fontSize: 18, italic: true, color: C.background1, valign: 'middle',
  });
  s.addNotes(notesFor(4));
}

// 6. Training our own model
pres.addSection({ title: 'Case study' });
{
  const s = pres.addSlide({ masterName: 'CONTENT', sectionTitle: 'Case study' });
  s.addText('Training our own model', { placeholder: 'title' });
  const flow = [
    'Find aligned bibles on DCS',
    'Claude checks the alignments',
    'Import into translationCore',
    'Claude turns alignments into checks',
  ];
  flow.forEach((t, i) => {
    const y = 1.2 + i * 0.62;
    circleNum(s, i + 1, MX, y, 0.42, i % 2 ? C.accent3 : C.accent1, i % 2 ? C.text2 : C.background1);
    text(s, t, { x: MX + 0.55, y, w: 3.4, h: 0.42, fontSize: 14, valign: 'middle' });
  });
  text(s, [
    { text: 'Model: ', options: { bold: true, color: C.text2 } },
    { text: 'Qwen3 in 0.6B, 1.7B and 4B sizes, fast with thinking off, small enough for older PCs.', options: { breakLine: true } },
    { text: 'Hold data out: ', options: { bold: true, color: C.text2 } },
    { text: 'Tamil is never trained on.', options: { breakLine: true } },
    { text: 'Claude tests every model ', options: { bold: true, color: C.text2 } },
    { text: 'before it is used.' },
  ], { x: MX, y: 3.75, w: 4.1, h: 1.35, fontSize: 13, paraSpaceAfter: 4 });

  const langs = ['Vietnamese', 'English', 'Russian', 'Arabic', 'Hindi', 'Odia', 'Telugu', 'Gujarati', 'Tamil', 'Bengali', 'Farsi', 'Nepali', 'Spanish (LatAm)', 'Indonesian', 'Tajik'];
  const train = [14682, 12805, 11408, 7202, 5455, 4428, 4376, 4371, 0, 1478, 1118, 556, 353, 211, 0];
  const test = [159, 287, 0, 3903, 0, 0, 0, 0, 4369, 95, 0, 353, 84, 0, 11];
  s.addChart(pres.charts.BAR, [
    { name: 'Training', labels: langs.slice().reverse(), values: train.slice().reverse() },
    { name: 'Held out for testing', labels: langs.slice().reverse(), values: test.slice().reverse() },
  ], {
    x: 4.85, y: 1.15, w: 4.65, h: 4.0, barDir: 'bar', barGrouping: 'stacked', objectName: 'checks by language',
    chartColors: [HEX.inspire, HEX.kindle],
    showTitle: true, title: '77,704 checks in 15 target languages', titleFontSize: 13, titleColor: HEX.ocean, titleFontFace: '+mn-lt',
    showLegend: true, legendPos: 'b', legendFontSize: 10, legendFontFace: '+mn-lt', legendColor: HEX.tech,
    catAxisLabelFontSize: 9, catAxisLabelColor: HEX.tech, catAxisLabelFontFace: '+mn-lt',
    valAxisLabelFontSize: 9, valAxisLabelColor: HEX.grey, valAxisLabelFontFace: '+mn-lt', valAxisLabelFormatCode: '#,##0',
    valGridLine: { color: HEX.grid, size: 0.5 }, catGridLine: { style: 'none' },
    barGapWidthPct: 40,
  });
  s.addNotes(notesFor(5));
}

// 7. Keep it honest
{
  const s = pres.addSlide({ masterName: 'CONTENT', sectionTitle: 'Case study' });
  s.addText('Keep it honest: ask for measurements', { placeholder: 'title' });
  const stats = [
    ['83% → 36%', 'Hand-written test cases vs real ones, same stock model. Our own cases flattered it.'],
    ['16.4% → 0.8%', 'One line, "PREVIOUS TRANSLATIONS: none", made the small model give no answer.'],
    ['~20 → 1', 'Prompt variants measured in one plan, and the one that was kept.'],
  ];
  const cw = 2.85; const gx = 0.225;
  stats.forEach(([n, b], i) => {
    const x = MX + i * (cw + gx);
    box(s, `stat ${i + 1}`, x, 1.3, cw, 2.35, C.background2);
    text(s, n, { x: x + 0.2, y: 1.45, w: cw - 0.4, h: 0.85, fontSize: 32, bold: true, color: i === 2 ? C.accent4 : C.accent1, valign: 'middle', fit: 'shrink' });
    text(s, b, { x: x + 0.2, y: 2.4, w: cw - 0.4, h: 1.15, fontSize: 13 });
  });
  text(s, [
    { text: 'Real data, a baseline before every change, held-out checks, paired comparisons, and gates written before the run.', options: { breakLine: true } },
    { text: '"Not adopted" is a normal result.', options: { bold: true, color: C.text2 } },
  ], { x: MX, y: 3.95, w: 9, h: 1.0, fontSize: 16, paraSpaceAfter: 6 });
  s.addNotes(notesFor(6));
}

// 8. Tips
pres.addSection({ title: 'Tips' });
{
  const s = pres.addSlide({ masterName: 'CONTENT', sectionTitle: 'Tips' });
  s.addText('Tips', { placeholder: 'title' });
  const tips = [
    ['/btw', 'Ask a question while Claude works. Questions only.'],
    ['ESC', 'Typo spotted after return? Stop Claude, send the fix.'],
    ['/recap', 'Catch up after a process has run for hours.'],
    ['Talk during long runs', 'Claude queues the instruction or restarts the job with it.'],
    ['"Explain and give options"', 'When a question from Claude doesn\'t make sense.'],
    ['Script the slow steps', 'e.g. bump the beta version and build the npm pack .tgz.'],
    ['Resumable, cached long jobs', 'Then stopping or rerunning costs little.'],
    ['/export', 'Save a session to search its answers later.'],
  ];
  const cw = 4.35; const gx = 0.3; const rh = 0.92;
  tips.forEach(([h, b], i) => {
    const x = MX + (i % 2) * (cw + gx);
    const y = 1.2 + Math.floor(i / 2) * rh;
    box(s, `tip ${h}`, x, y, cw, rh - 0.15, C.background2);
    text(s, h, { x: x + 0.2, y: y + 0.08, w: cw - 0.4, h: 0.3, bold: true, color: C.accent6, fontSize: 14 });
    text(s, b, { x: x + 0.2, y: y + 0.38, w: cw - 0.4, h: 0.35, fontSize: 12 });
  });
  s.addNotes(notesFor(7));
}

// 9. The result
pres.addSection({ title: 'Result' });
{
  const s = pres.addSlide({ masterName: 'CONTENT', sectionTitle: 'Result' });
  s.addText('The result, in a spreadsheet Claude built', { placeholder: 'title' });
  const dates = ['11-04', '11-05', '11-11', '11-17', '11-21', '11-25', '11-26', '11-28', '11-29', '11-29+'];
  s.addChart(pres.charts.LINE, [
    { name: 'With history', labels: dates, values: [49.8, 50.2, 55.0, 72.3, 71.9, 74.6, 74.5, 74.5, 75.2, 75.4] },
    { name: 'No history', labels: dates, values: [12.3, 12.3, 15.9, 59.1, 59.1, 67.1, 67.1, 68.3, 70.3, 70.3] },
    { name: 'Tamil, with history', labels: dates, values: [54.8, 57.6, 58.2, 75.6, 75.4, 76.0, 76.1, 76.1, 76.8, 77.7] },
    { name: 'Tamil, no history', labels: dates, values: [5.1, 5.1, 14.0, 45.0, 45.0, 59.6, 59.6, 63.7, 66.8, 66.8] },
  ], {
    x: MX, y: 1.1, w: 6.1, h: 4.05, objectName: 'accuracy over time',
    chartColors: [HEX.ocean, HEX.inspire, HEX.kindle, HEX.cultivate],
    lineSize: 2.5, lineDataSymbol: 'circle', lineDataSymbolSize: 5,
    showTitle: true, title: 'First suggestion exactly right (%), 2026', titleFontSize: 13, titleColor: HEX.ocean, titleFontFace: '+mn-lt',
    showLegend: true, legendPos: 'b', legendFontSize: 10, legendFontFace: '+mn-lt', legendColor: HEX.tech,
    catAxisLabelFontSize: 9, catAxisLabelColor: HEX.tech, catAxisLabelFontFace: '+mn-lt',
    valAxisLabelFontSize: 9, valAxisLabelColor: HEX.grey, valAxisLabelFontFace: '+mn-lt',
    valAxisMinVal: 0, valAxisMaxVal: 100, valAxisMajorUnit: 25,
    valGridLine: { color: HEX.grid, size: 0.5 }, catGridLine: { style: 'none' },
  });
  box(s, 'callout', 6.9, 1.2, 2.6, 1.45, C.text2);
  text(s, 'Biggest jump', { x: 7.1, y: 1.35, w: 2.2, h: 0.35, fontSize: 13, color: C.accent3 });
  text(s, 'Fine-tuning on our own data (11-11 → 11-17)', { x: 7.1, y: 1.7, w: 2.2, h: 0.85, fontSize: 15, bold: true, color: C.background1 });
  text(s, [
    { text: 'Tamil, never trained on, gained as much as the trained languages: the model learned a skill.', options: { breakLine: true } },
    { text: ' ', options: { fontSize: 6, breakLine: true } },
    { text: 'The sheet Claude built shows this at a glance.', options: { bold: true, color: C.text2 } },
  ], { x: 6.9, y: 2.95, w: 2.6, h: 2.0, fontSize: 14 });
  s.addNotes(notesFor(8));
}

// 10. Take-home
pres.addSection({ title: 'Close' });
{
  const s = pres.addSlide({ masterName: 'DARK', sectionTitle: 'Close' });
  text(s, 'Take-home', { x: MX, y: 0.45, w: 9, h: 0.7, fontSize: 36, bold: true, color: C.background1 });
  const pts = [
    ['Start from a plan file', 'It is the memory between sessions.'],
    ['You decide; Claude recommends', 'Answer its questions, review its commits.'],
    ['Bring the domain knowledge', 'The best data idea needed someone who knows the field.'],
    ['Measure', 'Real data, held-out checks, and "not adopted" is fine.'],
  ];
  pts.forEach(([h, b], i) => {
    const x = MX + (i % 2) * 4.6;
    const y = 1.45 + Math.floor(i / 2) * 1.5;
    circleNum(s, i + 1, x, y, 0.55, C.accent1, C.background1);
    text(s, h, { x: x + 0.75, y, w: 3.6, h: 0.45, fontSize: 18, bold: true, color: C.background1 });
    text(s, b, { x: x + 0.75, y: y + 0.48, w: 3.6, h: 0.7, fontSize: 14, color: C.accent3 });
  });
  text(s, 'The handout has the plan-request template, the workflow and the full case study.', { x: MX, y: 4.7, w: 9, h: 0.4, fontSize: 14, color: C.background1 });
  s.addNotes(notesFor(9));
}

/**
 * Writes the theme's colors into the deck. pptxgenjs sets the theme fonts but keeps Office's
 * palette, so scheme colors would show as Office blue and orange without this. Also mends
 * `<c:crossesAt val="autoZero"/>` (PowerPoint offers to repair it) and drops the ZIP's folder
 * entries.
 * @param {string} file - the deck, rewritten in place
 * @param {object} theme - { name, colors: { dk1 ... folHlink } }, six hex digits each
 */
async function applyThemeColors(file, theme) {
  const slots = ['dk1', 'lt1', 'dk2', 'lt2', 'accent1', 'accent2', 'accent3', 'accent4', 'accent5', 'accent6', 'hlink', 'folHlink'];
  const zip = await JSZip.loadAsync(fs.readFileSync(file));
  const part = 'ppt/theme/theme1.xml';
  const scheme = `<a:clrScheme name="${theme.name}">${slots.map(k => `<a:${k}><a:srgbClr val="${theme.colors[k]}"/></a:${k}>`).join('')}</a:clrScheme>`;
  const xml = (await zip.file(part).async('string'))
    .replace(/<a:clrScheme\b[\s\S]*?<\/a:clrScheme>/, () => scheme)
    .replace(/(<a:(?:theme|fontScheme)\b[^>]*?\bname=")[^"]*"/g, (_, head) => `${head}${theme.name}"`);

  if (!xml.includes(scheme)) {
    throw new Error(`${part} has no color scheme to replace`);
  }
  zip.file(part, xml);

  for (const name of Object.keys(zip.files)) {
    if (zip.files[name].dir) {
      delete zip.files[name];
    } else if (name.endsWith('.xml')) {
      const text = await zip.file(name).async('string');

      if (/<a:srgbClr val="(?![0-9A-Fa-f]{6}")/.test(text)) {
        throw new Error(`${name} has a color that is not six hex digits (a scheme color in a hex-only option)`);
      }

      if (text.includes('<c:crossesAt val="autoZero"/>')) {
        zip.file(name, text.split('<c:crossesAt val="autoZero"/>').join('<c:crosses val="autoZero"/>'));
      }
    }
  }
  fs.writeFileSync(file, await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' }));
}

(async () => {
  await pres.writeFile({ fileName: OUT });
  await applyThemeColors(OUT, THEME);
  console.log('wrote', OUT);
})();
