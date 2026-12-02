#!/usr/bin/env node
/**
 * Scores prompt variants for tc-ui-toolkit's Translate Selection button (plans/translate-selection-prompt.md):
 * the AI is asked to translate the selected target-language words into the gateway language.
 *
 * Usage:
 *   scripts/eval-translate-selection-prompt.js [-u URL] [-m model1,model2] [-v variant1,variant2] [-n N] CASES.json...
 * e.g.
 *   scripts/eval-translate-selection-prompt.js -u http://localhost:1234 -m uw-tw-qwen3-1.7b \
 *     llmTrainingData/vi_glt_tit_book_unfoldingWord_en.json
 *
 * Each case of a training-data file (`npm run build:llm-training-data`) gives the target-language verse,
 * the translator's selections in it, and the gateway-language phrase those words translate (`glPhrase`),
 * which is used as the reference answer. The selections are what the button sends; `glPhrase` is never
 * sent to the AI.
 *
 * Scores per model and variant:
 *   - wrongLang: the answer is in the target language, not the gateway language (it has letters the
 *     target language uses and the gateway language does not, or half its words are words of the
 *     selection) - the reported bug
 *   - hit: the answer shares a content word with `glPhrase` (a rough "right meaning")
 *   - f1: word-overlap F1 against `glPhrase` (low even for good answers that use other words)
 *   - verbose: the answer has more than one line or more than 12 words
 *   - ms: median time per request
 * Answers are saved to llmTrainingData/translateSelectionEval/ for reading by hand.
 */
const fs = require('fs');
const path = require('path');
const { optimizeSelections } = require('tc-ui-toolkit/lib/VerseCheck/helpers/selectionHelpers');

const SEPARATOR = ' … ';
const OUT_DIR = path.join(__dirname, '..', 'llmTrainingData', 'translateSelectionEval');

const args = process.argv.slice(2);
let baseUrl = 'http://localhost:1234';
let models = ['uw-tw-qwen3-1.7b'];
let variantNames = null;
let limit = 0;
const caseFiles = [];

for (let i = 0; i < args.length; i++) {
  const arg = args[i];

  if (arg === '-u') {
    baseUrl = args[++i];
  } else if (arg === '-m') {
    models = args[++i].split(',');
  } else if (arg === '-v') {
    variantNames = args[++i].split(',');
  } else if (arg === '-n') {
    limit = parseInt(args[++i], 10);
  } else {
    caseFiles.push(arg);
  }
}

/** English names of the languages in the training data, as Intl.DisplayNames gives them */
function languageName(code) {
  try {
    const name = new Intl.DisplayNames(['en'], { type: 'language' }).of(code);
    return name && name.toLowerCase() !== code.toLowerCase() ? name : '';
  } catch (e) {
    return '';
  }
}

function describe(code, fallback) {
  const name = languageName(code);
  return name && code ? `${name} (${code})` : (name || code || fallback);
}

/** selection text as tc-ui-toolkit sent it before 2026-11-29: every selection separated */
function selectionTextUnmerged(selections) {
  return selections.map(s => s.text.trim()).join(SEPARATOR);
}

/** selection text as tc-ui-toolkit sends it now (getSelectionsText): adjacent words joined */
function selectionTextMerged(verse, selections) {
  return optimizeSelections(verse, selections.map(s => ({ ...s }))).map(s => s.text).join(SEPARATOR);
}

/** the verse with each merged selection put in ⟦ ⟧ */
function markedVerse(verse, selections) {
  const merged = optimizeSelections(verse, selections.map(s => ({ ...s })));
  let out = verse;

  // mark from the end so earlier positions stay valid
  const positions = merged.map(sel => {
    let start = -1;

    for (let n = 0; n < sel.occurrence; n++) {
      start = out.indexOf(sel.text, start + 1);
    }
    return { start, text: sel.text };
  }).filter(p => p.start >= 0).sort((a, b) => b.start - a.start);

  positions.forEach(({ start, text }) => {
    out = out.slice(0, start) + '⟦' + text + '⟧' + out.slice(start + text.length);
  });
  return out;
}

const SYSTEM_CURRENT = 'You are a careful Bible translation assistant. You translate text accurately ' +
  'and literally, keeping the meaning it has in its verse. Answer with only the translation, with no ' +
  'notes or explanation.';

/** one worked example per gateway language, for the few-shot variant (made up, not from the cases) */
const FEW_SHOT = {
  'en': {
    tl: 'Indonesian (id)', verse: 'Pada mulanya adalah Firman, dan Firman itu bersama-sama dengan Allah.', sel: 'bersama-sama dengan Allah', answer: 'with God',
  },
  'es-419': {
    tl: 'Indonesian (id)', verse: 'Pada mulanya adalah Firman, dan Firman itu bersama-sama dengan Allah.', sel: 'bersama-sama dengan Allah', answer: 'con Dios',
  },
};

/**
 * Prompt variants. Each returns { system, user } or { messages }.
 * `c` = { verse, selOld, selMerged, marked, tl, glCode, gl, glName }
 */
/**
 * worked examples (made up, not from the cases, no words for God so no names leak into answers):
 * [language, verse, selection, { en, 'es-419' }]
 */
const EXAMPLES = [
  ['Indonesian (id)', 'Lalu ia kembali ke rumah ayahnya dengan sukacita.', 'rumah ayahnya',
    { 'en': 'his father\'s house', 'es-419': 'la casa de su padre' }],
  ['Swahili (sw)', 'Watoto walikula mkate wote uliobaki mezani.', 'mkate wote',
    { 'en': 'all the bread', 'es-419': 'todo el pan' }],
  ['French (fr)', 'Elle a marché longtemps dans le désert avant de trouver de l\'eau.', 'a marché longtemps',
    { 'en': 'walked for a long time', 'es-419': 'caminó mucho tiempo' }],
];

/** the short request (as in `short`), optionally with the verse as context */
function askText(c, tl, sel, verse) {
  let text = `Translate this ${tl} text into ${c.glName}. Reply with only the ${c.glName} translation` +
    (verse ? ' of the text, not of the whole verse' : '') + '.\n\n' + `${tl} text: ${sel}\n`;

  if (verse) {
    text += `(It comes from this verse: ${verse})\n`;
  }
  return text + `${c.glName} translation:`;
}

/** chat turns: the first `count` examples, then the case */
function fewShotMessages(c, count, withVerse) {
  const messages = [];

  EXAMPLES.slice(0, count).forEach(([tl, verse, sel, answers]) => {
    messages.push({ role: 'user', content: askText(c, tl, sel, withVerse && verse) });
    messages.push({ role: 'assistant', content: answers[c.glCode] || answers.en });
  });
  messages.push({ role: 'user', content: askText(c, c.tl, c.selMerged, withVerse && c.verse) });
  return messages;
}

const VARIANTS = {
  // what the user saw: GL code only, every selected word separated
  old: c => ({
    system: SYSTEM_CURRENT,
    user: `Translate the selected ${c.tl} text into the language with code "${c.glCode}".\n` +
      `Selections that are not next to each other in the verse are separated by "…"; ` +
      `keep that separator between their translations.\n\n` +
      `Verse: ${c.verse}\n\nSelected text: ${c.selOld}\n\nTranslation:`,
  }),
  // tc-ui-toolkit now: GL name + code, adjacent words joined
  current: c => ({
    system: SYSTEM_CURRENT,
    user: `Translate the selected ${c.tl} text into ${c.gl}.\n` +
      `Selections that are not next to each other in the verse are separated by "…"; ` +
      `keep that separator between their translations.\n\n` +
      `Verse: ${c.verse}\n\nSelected text: ${c.selMerged}\n\nTranslation:`,
  }),
  // current without the verse
  noVerse: c => ({
    system: SYSTEM_CURRENT,
    user: `Translate the selected ${c.tl} text into ${c.gl}.\n` +
      `Parts that are not next to each other are separated by "…"; keep that separator.\n\n` +
      `Selected text: ${c.selMerged}\n\nTranslation:`,
  }),
  // short user-only prompt ending in the GL name, no verse
  short: c => ({
    user: `Translate this ${c.tl} text into ${c.glName}. Reply with only the ${c.glName} translation.\n\n` +
      `${c.tl}: ${c.selMerged}\n${c.glName}:`,
  }),
  // short, with the verse as context after the text, and the GL name last
  shortCtx: c => ({
    user: `Translate this ${c.tl} text into ${c.glName}. Reply with only the ${c.glName} translation ` +
      `of the text, not of the whole verse.\n\n` +
      `${c.tl} text: ${c.selMerged}\n` +
      `(It comes from this verse: ${c.verse})\n\n${c.glName} translation:`,
  }),
  // the selection marked in the verse
  marked: c => ({
    system: SYSTEM_CURRENT,
    user: `In this ${c.tl} verse the selected words are in ⟦ ⟧:\n${c.marked}\n\n` +
      `Translate only the selected words into ${c.glName}. Do not repeat the ${c.tl} words.\n` +
      `${c.glName} translation:`,
  }),
  // one worked example as earlier chat turns, then the short prompt
  fewShot: c => {
    const ex = FEW_SHOT[c.glCode] || FEW_SHOT.en;
    const ask = (tl, sel) => `Translate this ${tl} text into ${c.glName}. Reply with only the ${c.glName} translation.\n\n` +
      `${tl}: ${sel}\n${c.glName}:`;
    return {
      messages: [
        { role: 'user', content: ask(ex.tl, ex.sel) },
        { role: 'assistant', content: ex.answer },
        { role: 'user', content: ask(c.tl, c.selMerged) },
      ],
    };
  },
  // one neutral example, no verse
  fewShot1: c => ({ messages: fewShotMessages(c, 1, false) }),
  // three neutral examples, no verse
  fewShot3: c => ({ messages: fewShotMessages(c, 3, false) }),
  // three neutral examples, each with its verse as context
  fewShot3Ctx: c => ({ messages: fewShotMessages(c, 3, true) }),
  // what tc-ui-toolkit ships since 2026-11-29 (the author's simplified prompt): no verse
  simplified: c => ({
    system: 'You are a careful translation assistant. You translate text accurately ' +
      'and literally, keeping the meaning. Answer with only the translation, with no ' +
      'notes or explanation.',
    user: `Translate this ${c.tl} text into ${c.gl}:\n${c.selMerged}`,
  }),
  // three examples without verses, then the case with its verse as context
  fewShot3CtxLast: c => {
    const messages = fewShotMessages(c, 3, false);
    messages[messages.length - 1] = { role: 'user', content: askText(c, c.tl, c.selMerged, c.verse) };
    return { messages };
  },
  // verse first as background, then the short request; three examples in the same form
  ctxFirst3: c => {
    const ask = (tl, sel, verse) => `Context (do not translate): ${verse}\n\n` +
      `Translate this ${tl} text into ${c.glName}. Reply with only the ${c.glName} translation.\n` +
      `${tl} text: ${sel}\n${c.glName} translation:`;
    const messages = [];

    EXAMPLES.forEach(([tl, verse, sel, answers]) => {
      messages.push({ role: 'user', content: ask(tl, sel, verse) });
      messages.push({ role: 'assistant', content: answers[c.glCode] || answers.en });
    });
    messages.push({ role: 'user', content: ask(c.tl, c.selMerged, c.verse) });
    return { messages };
  },
  // current system prompt, then three examples with verses
  fewShot3CtxSys: c => ({ messages: [{ role: 'system', content: SYSTEM_CURRENT }, ...fewShotMessages(c, 3, true)] }),
};

const STOP_WORDS = new Set(('the a an of to in on at by for and or is are was be his her its their our your my ' +
  'el la los las un una unos unas de del al en y o a por para su sus que lo se').split(' '));

function words(text) {
  return (text || '').toLowerCase().normalize('NFC').replace(/[^\p{L}\p{M}\p{N}\s'-]/gu, ' ').split(/\s+/).filter(Boolean);
}

/** letters Vietnamese uses that English and Spanish do not */
const VIETNAMESE_LETTERS = /[ăâđêôơưạảấầẩẫậắằẳẵặẹẻẽếềểễệỉịọỏốồổỗộớờởỡợụủứừửữựỳỵỷỹìòùỳĩũ]/iu;

function clean(answer) {
  let text = (answer || '').replace(/<think>[\s\S]*?<\/think>/g, '').replace(/<\/?think>/g, '').trim();
  return text.replace(/^["“”'`]+|["“”'`]+$/g, '').trim();
}

function score(c, raw) {
  const answer = clean(raw);
  const firstLine = answer.split('\n').find(l => l.trim()) || '';
  const answerWords = words(firstLine);
  const selWords = new Set(words(c.selMerged));
  const refWords = words(c.glPhrase);
  const fromSelection = answerWords.filter(w => selWords.has(w)).length;
  const wrongLang = !answerWords.length ? false :
    (c.targetLang === 'vi' && VIETNAMESE_LETTERS.test(firstLine)) || fromSelection / answerWords.length >= 0.5;
  const content = ws => ws.filter(w => !STOP_WORDS.has(w));
  const refContent = new Set(content(refWords));
  const hit = content(answerWords).some(w => refContent.has(w));
  const common = answerWords.filter(w => refWords.includes(w)).length;
  const p = answerWords.length ? common / answerWords.length : 0;
  const r = refWords.length ? common / refWords.length : 0;
  const f1 = p + r ? 2 * p * r / (p + r) : 0;
  const verbose = answer.split('\n').filter(l => l.trim()).length > 1 || answerWords.length > 12;
  return {
    answer, empty: !answerWords.length, wrongLang, hit, f1, verbose,
  };
}

async function ask(model, prompt) {
  let messages = prompt.messages;

  if (!messages) {
    messages = [];

    if (prompt.system) {
      messages.push({ role: 'system', content: `/no_think\n${prompt.system}` });
    }
    messages.push({ role: 'user', content: `/no_think\n${prompt.user}` });
  } else {
    messages = messages.map((m, i) => (m.role === 'user' && i === messages.length - 1 ?
      { ...m, content: `/no_think\n${m.content}` } : m));
  }

  const start = Date.now();
  const res = await fetch(`${baseUrl}/v1/chat/completions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model, messages, temperature: 0.1, max_tokens: 160, stream: false,
    }),
  });

  if (!res.ok) {
    throw new Error(`${res.status} ${await res.text()}`);
  }

  const data = await res.json();
  const msg = data.choices?.[0]?.message || {};
  return { raw: msg.content || msg.reasoning_content || '', ms: Date.now() - start };
}

async function runPool(items, worker, size = 4) {
  const results = new Array(items.length);
  let next = 0;

  await Promise.all(new Array(size).fill(0).map(async () => {
    while (next < items.length) {
      const i = next++;
      results[i] = await worker(items[i]);
    }
  }));
  return results;
}

function median(values) {
  const v = [...values].sort((a, b) => a - b);
  return v.length ? v[Math.floor(v.length / 2)] : 0;
}

const pct = (n, d) => `${(100 * n / (d || 1)).toFixed(0)}%`.padStart(5);

async function main() {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const names = variantNames || Object.keys(VARIANTS);
  const summary = [];

  for (const file of caseFiles) {
    let cases = JSON.parse(fs.readFileSync(file, 'utf8')).filter(c => c.selections?.length && c.glPhrase);

    if (limit) {
      cases = cases.slice(0, limit);
    }

    const caseName = path.basename(file, '.json');
    const prepared = cases.map(c => ({
      id: c.id,
      targetLang: c.targetLang,
      glPhrase: c.glPhrase,
      verse: c.verse,
      selOld: selectionTextUnmerged(c.selections),
      selMerged: selectionTextMerged(c.verse, c.selections),
      marked: markedVerse(c.verse, c.selections),
      tl: describe(c.targetLang, 'the target language'),
      glCode: c.glLang,
      gl: describe(c.glLang, 'English'),
      glName: languageName(c.glLang) || 'English',
    }));

    console.log(`\n${caseName}: ${prepared.length} cases`);
    console.log('model'.padEnd(22), 'variant'.padEnd(9), 'wrongLang', '  hit', '   f1', 'verbose', 'empty', '   ms');

    for (const model of models) {
      for (const name of names) {
        const results = await runPool(prepared, async c => {
          try {
            const { raw, ms } = await ask(model, VARIANTS[name](c));
            return {
              id: c.id, glPhrase: c.glPhrase, selection: c.selMerged, ms, ...score(c, raw),
            };
          } catch (e) {
            return {
              id: c.id, glPhrase: c.glPhrase, selection: c.selMerged, error: e.message, empty: true,
            };
          }
        });
        const n = results.length;
        const count = key => results.filter(r => r[key]).length;
        const row = {
          caseName, model, variant: name, n,
          wrongLang: count('wrongLang'), hit: count('hit'), verbose: count('verbose'), empty: count('empty'),
          errors: count('error'),
          f1: results.reduce((t, r) => t + (r.f1 || 0), 0) / n,
          medianMs: median(results.filter(r => r.ms).map(r => r.ms)),
        };
        summary.push(row);
        console.log(model.padEnd(22), name.padEnd(9), pct(row.wrongLang, n).padStart(9), pct(row.hit, n),
          row.f1.toFixed(2).padStart(5), pct(row.verbose, n).padStart(7), pct(row.empty, n), String(row.medianMs).padStart(5),
          row.errors ? ` errors: ${row.errors} (${results.find(r => r.error).error.slice(0, 80)})` : '');
        fs.writeFileSync(path.join(OUT_DIR, `${caseName}_${model.replace(/\//g, '_')}_${name}.results.json`),
          JSON.stringify(results, null, 2));
      }
    }
  }

  fs.writeFileSync(path.join(OUT_DIR, `summary-${Date.now()}.json`), JSON.stringify(summary, null, 2));
}

main().catch(e => {
  console.error(e);
  process.exit(1);
});
