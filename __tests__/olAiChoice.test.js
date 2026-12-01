/**
 * Part 1 of plans/original-language-history-ai.md (word alignments off): on the checks the app
 * sends to the AI, when the AI's and the algorithm's top answers differ, who is right, split by the
 * algorithm's original-language (OL) evidence; and whether a rule that shows the algorithm's answer
 * for some of that evidence would beat the app.
 *
 * Reads saved runs, no AI server: the `promptEval` DEV and TEST cases, the baseline AI runs made
 * with `LLM_TRAINING_OL_HISTORY=same` (`<set>_<model>_ol-same_prompt-baseline.results.json`), and
 * reruns the algorithm with `explainAlgorithm` and the same-project OL history (deterministic; the
 * saved `_Algorithm_ol-same` results have no `features`), checking its answers match the saved ones.
 * Scores the app's answer as `LlmRequestQueue` makes it: the AI's options merged with the
 * algorithm's (`mergeBestSelections`), or the algorithm's alone when the AI gave none.
 *
 * Rules are picked on DEV with the reference model and scored on TEST for every model.
 *
 * Run:
 *   npm run measure:ol-ai-choice
 * Settings:
 *   LLM_OL_CHOICE_MODELS     comma-separated model names in the result file names (default: the
 *                            two shipped fine-tunes and stock Qwen3-1.7B)
 *   LLM_OL_CHOICE_REFERENCE  the model the rules are picked with (default the shipped 1.7B)
 *   LLM_OL_CHOICE_MIN_CASES  disagreements a rule's group needs on DEV (default 10)
 *   LLM_OL_CHOICE_MIN_GAIN   how many more right answers the algorithm needs there (default 3)
 * Writes `llmTrainingData/promptEval/results/olAiChoice.report.txt` and `olAiChoice.json`.
 */
import fs from 'fs';
import path from 'path';
import { getBestSelections } from '../src/utils/checkingSuggestionsUtils';
import { testCaseToSelectionOptions } from './helpers/suggestionsHelpers';
import { buildRunOlHistories } from './helpers/olHistoryHelpers';
import {
  appOptions,
  buildChoiceRows,
  confidenceBand,
  isOtherLemmaRendering,
  mcnemarP,
  normalizePhrase,
  optionText,
  pickPreferAlgorithmKeys,
  scorePreferAlgorithmRule,
  tabulateDisagreements,
} from './helpers/olAiChoiceHelpers';

const env = process.env;
const RUN = env.LLM_OL_AI_CHOICE === '1';
const ROOT = path.resolve(__dirname, '..');
const EVAL_DIR = path.join(ROOT, 'llmTrainingData', 'promptEval');
const RESULTS_DIR = path.join(EVAL_DIR, 'results');
const SOURCE_DIR = path.join(ROOT, 'llmTrainingData');
const MODELS = (env.LLM_OL_CHOICE_MODELS || 'uw-tw-qwen3-1.7b-Q5_K_M,uw-tw-qwen3-0.6b-Q6_K,qwen3-1.7b-stock-Q5_K_M')
  .split(',').map(name => name.trim()).filter(Boolean);
const REFERENCE = env.LLM_OL_CHOICE_REFERENCE || MODELS[0];
const LIMITS = {
  minCases: Number(env.LLM_OL_CHOICE_MIN_CASES || 10),
  minGain: Number(env.LLM_OL_CHOICE_MIN_GAIN || 3),
};
const SETS = ['dev', 'test'];

/** the ways the disagreements are split */
const KEYINGS = [
  { name: 'OL evidence x algorithm band', keyOf: row => `${row.ol} ${row.band}` },
  { name: 'OL evidence x exact GL key x path', keyOf: row => `${row.ol} ${row.exactKey ? 'exact' : 'related'} ${row.path}` },
  { name: 'OL evidence', keyOf: row => row.ol },
];

describe('olAiChoiceHelpers', () => {
  const option = (text, confidence, features) => ({
    selections: [{ text, occurrence: 1 }], confidence, ...(features ? { features } : {}),
  });

  test('confidenceBand', () => {
    expect(confidenceBand(94)).toBe('90-94');
    expect(confidenceBand(70)).toBe('70-79');
    expect(confidenceBand(10)).toBe('1-49');
    expect(confidenceBand(undefined)).toBe('none');
  });

  test('appOptions follows LlmRequestQueue: fallback, algorithm first, merge', () => {
    const algorithm = [option('fe', 90)];
    expect(appOptions({ bestSelections: [] }, algorithm)).toEqual({ options: algorithm, source: 'fallback' });
    expect(appOptions({ bestSelections: [option('la fe', 100)], algorithmFirst: true }, algorithm).source)
      .toBe('algorithmFirst');

    // the algorithm's option has the higher confidence, so it comes first
    const merged = appOptions({ bestSelections: [option('creer', 80)] }, algorithm);
    expect(merged.source).toBe('merged');
    expect(optionText(merged.options[0])).toBe('fe');
  });

  test('isOtherLemmaRendering', () => {
    const history = { lemma: { πίστις: { fe: 3 }, πιστεύω: { creer: 2, Fe: 1 } } };
    expect(isOtherLemmaRendering('creer', history, 'πίστις')).toBe(true);
    expect(isOtherLemmaRendering('fe', history, 'πίστις')).toBe(false); // the check's lemma has it
    expect(isOtherLemmaRendering('amor', history, 'πίστις')).toBe(false);
    expect(isOtherLemmaRendering('creer', null, 'πίστις')).toBe(false);
  });

  const cases = [
    { id: 'a', expected: ['fe'] },
    { id: 'b', expected: ['creer'] },
    { id: 'c', expected: ['amor'] },
    { id: 'd', expected: ['paz'] },
  ];
  const aiById = new Map([
    ['a', { bestSelections: [option('creer', 90)] }],
    ['b', { bestSelections: [option('creer', 90)] }],
    ['c', { bestSelections: [] }],
    ['d', { bestSelections: [option('paz', 100)], algorithmFirst: true }],
  ]);
  const algorithmById = new Map([
    ['a', [option('fe', 85, {
      olKey: 'form', exactKey: true, path: 'verbatim',
    })]],
    ['b', [option('fe', 85, {
      olKey: 'lemma', exactKey: true, path: 'verbatim',
    })]],
    ['c', [option('amor', 60, {})]],
    ['d', [option('paz', 100, {})]],
  ]);
  const rows = buildChoiceRows(cases, aiById, algorithmById);

  test('buildChoiceRows leaves out the algorithmFirst cases and scores the app with the fallback', () => {
    expect(rows.map(row => row.id)).toEqual(['a', 'b', 'c']);
    expect(rows.map(row => [row.aiRight, row.algorithmRight, row.appRight])).toEqual([
      [false, true, false], [true, false, true], [false, true, true],
    ]);
    expect(rows[0]).toMatchObject({
      ol: 'form', band: '80-89', agree: false,
    });
  });

  test('tabulateDisagreements, pickPreferAlgorithmKeys and scorePreferAlgorithmRule', () => {
    const keyOf = row => row.ol;
    const table = tabulateDisagreements(rows, keyOf);

    expect(Object.fromEntries(table)).toEqual({
      form: {
        n: 1, aiRight: 0, algorithmRight: 1, appRight: 0,
      },
      lemma: {
        n: 1, aiRight: 1, algorithmRight: 0, appRight: 1,
      },
    });
    expect(pickPreferAlgorithmKeys(table, { minCases: 1, minGain: 1 })).toEqual(['form']);
    expect(scorePreferAlgorithmRule(rows, keyOf, ['form'])).toEqual({
      cases: 3, appTop1: 2, ruleTop1: 3, onlyApp: 0, onlyRule: 1, changed: 1,
    });
  });

  test('mcnemarP', () => {
    expect(mcnemarP(0, 0)).toBe(1);
    expect(mcnemarP(0, 6)).toBeCloseTo(0.03125);
  });
});

/**
 * @param {string} file
 * @returns {*} parsed JSON
 */
function readJson(file) {
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

/**
 * Reruns the algorithm with `explainAlgorithm` and the same-project OL history.
 * @param {Array<object>} cases
 * @param {Map<string, object>} olHistories - by case id (`buildRunOlHistories`)
 * @returns {Promise<Map<string, Array<object>>>} the options by case id
 */
async function runAlgorithm(cases, olHistories) {
  const byId = new Map();

  for (const testCase of cases) {
    // eslint-disable-next-line no-await-in-loop
    const [result] = await getBestSelections({ ...testCaseToSelectionOptions(testCase, { olHistories }), explainAlgorithm: true });
    byId.set(testCase.id, result?.bestSelections || []);
  }
  return byId;
}

/**
 * @param {number} count
 * @param {number} total
 * @returns {string}
 */
function pct(count, total) {
  return total ? `${((100 * count) / total).toFixed(1)}%` : '-';
}

/**
 * @param {Map<string, object>} table - from `tabulateDisagreements`
 * @returns {Array<string>} lines, most disagreements first
 */
function formatTable(table) {
  const entries = [...table.entries()].sort((a, b) => b[1].n - a[1].n);
  const width = Math.max(10, ...entries.map(([key]) => key.length));
  return [
    `${'group'.padEnd(width)}      n   AI right  algorithm right  app right  algorithm - app`,
    ...entries.map(([key, cell]) => [
      key.padEnd(width),
      String(cell.n).padStart(6),
      String(cell.aiRight).padStart(10),
      String(cell.algorithmRight).padStart(16),
      String(cell.appRight).padStart(10),
      String(cell.algorithmRight - cell.appRight).padStart(16),
    ].join(' ')),
  ];
}

(RUN ? describe : describe.skip)('OL evidence and the choice between the AI and the algorithm', () => {
  test('tabulates the saved runs and scores rules picked on DEV', async () => {
    const lines = [];
    const out = {
      models: MODELS, reference: REFERENCE, limits: LIMITS, sets: {},
    };
    const rowsBy = {}; // set -> model -> rows

    for (const set of SETS) {
      const cases = readJson(path.join(EVAL_DIR, `${set}.json`));
      const cache = new Map();
      const olHistories = buildRunOlHistories(cases, SOURCE_DIR, cache);
      const groupHistories = new Map();
      const keys = new Map();

      for (const testCase of cases) {
        const built = testCase.sourceFile && cache.get(testCase.sourceFile)?.get(testCase.sourceId);

        if (built) {
          groupHistories.set(testCase.id, built);
          keys.set(testCase.id, built.keys);
        }
      }

      // eslint-disable-next-line no-await-in-loop
      const algorithmById = await runAlgorithm(cases, olHistories);
      const saved = readJson(path.join(RESULTS_DIR, `${set}_Algorithm_ol-same.results.json`));
      const differ = saved.filter(item => normalizePhrase(optionText(item.result?.bestSelections?.[0])) !==
        normalizePhrase(optionText(algorithmById.get(item.id)?.[0]))).length;

      lines.push(`${set.toUpperCase()}: ${cases.length} cases; the rerun algorithm's top answer differs from the saved ` +
        `_Algorithm_ol-same on ${differ}`);
      expect(differ).toBe(0);
      rowsBy[set] = {};
      out.sets[set] = { cases: cases.length, models: {} };

      for (const model of MODELS) {
        const file = path.join(RESULTS_DIR, `${set}_${model}_ol-same_prompt-baseline.results.json`);

        if (!fs.existsSync(file)) {
          lines.push(`  ${model}: no run (${path.basename(file)})`);
          continue;
        }

        const aiById = new Map(readJson(file).map(item => [item.id, item.result]));
        const rows = buildChoiceRows(cases, aiById, algorithmById, { groupHistories, keys });
        const count = predicate => rows.filter(predicate).length;
        const disagree = rows.filter(row => !row.aiEmpty && row.hasAlgorithm && !row.agree);
        const wrongAi = rows.filter(row => !row.aiEmpty && !row.aiRight);
        const summary = {
          aiBound: rows.length,
          aiEmpty: count(row => row.aiEmpty),
          aiTop1: count(row => row.aiRight),
          appTop1: count(row => row.appRight),
          algorithmTop1: count(row => row.algorithmRight),
          appTopFromAlgorithmOnly: count(row => row.appIsAlgorithmOnly),
          appTopFromAlgorithmOnlyRight: count(row => row.appIsAlgorithmOnly && row.appRight),
          agree: count(row => !row.aiEmpty && row.agree),
          agreeRight: count(row => !row.aiEmpty && row.agree && row.aiRight),
          disagree: disagree.length,
          aiWrong: wrongAi.length,
          aiWrongOtherLemma: wrongAi.filter(row => row.aiOtherLemma).length,
          aiRightOtherLemma: count(row => row.aiRight && row.aiOtherLemma),
        };

        rowsBy[set][model] = rows;
        out.sets[set].models[model] = { summary, tables: {} };
        lines.push('', `== ${set.toUpperCase()} ${model}: ${summary.aiBound} checks sent to the AI`);
        lines.push(`AI top-1 ${pct(summary.aiTop1, summary.aiBound)}; app (merged, fallback) ${pct(summary.appTop1, summary.aiBound)}; ` +
          `algorithm alone ${pct(summary.algorithmTop1, summary.aiBound)}; AI gave nothing ${summary.aiEmpty}`);
        lines.push(`the merge put an option only the algorithm gave on top ${summary.appTopFromAlgorithmOnly} times ` +
          `(right ${summary.appTopFromAlgorithmOnlyRight})`);
        lines.push(`AI and algorithm agree ${summary.agree} (right ${summary.agreeRight}); differ ${summary.disagree}`);
        lines.push(`wrong AI answers that the group's OL history has only under another lemma: ${summary.aiWrongOtherLemma} ` +
          `of ${summary.aiWrong} (right AI answers of that kind: ${summary.aiRightOtherLemma})`);

        for (const { name, keyOf } of KEYINGS) {
          const table = tabulateDisagreements(rows, keyOf);
          out.sets[set].models[model].tables[name] = Object.fromEntries(table);
          lines.push('', `-- disagreements by ${name}`, ...formatTable(table));
        }
      }
    }

    lines.push('', `== Rules picked on DEV with ${REFERENCE} (groups with >= ${LIMITS.minCases} disagreements where ` +
      `the algorithm is right >= ${LIMITS.minGain} more times than the app), scored on each set and model`);
    out.rules = [];

    for (const { name, keyOf } of KEYINGS) {
      const devRows = rowsBy.dev?.[REFERENCE];

      if (!devRows) {
        lines.push(`no DEV run for ${REFERENCE}`);
        break;
      }

      const picked = pickPreferAlgorithmKeys(tabulateDisagreements(devRows, keyOf), LIMITS);
      lines.push('', `-- ${name}: prefer the algorithm for ${picked.length ? picked.join('; ') : 'nothing'}`);
      const rule = {
        keying: name, picked, scores: {},
      };

      for (const set of SETS) {
        for (const model of Object.keys(rowsBy[set] || {})) {
          const score = scorePreferAlgorithmRule(rowsBy[set][model], keyOf, picked);
          rule.scores[`${set} ${model}`] = score;
          lines.push(`${set.padEnd(5)} ${model.padEnd(26)} app ${pct(score.appTop1, score.cases)} -> rule ` +
            `${pct(score.ruleTop1, score.cases)} (${score.onlyApp} / ${score.onlyRule}, p ${mcnemarP(score.onlyApp, score.onlyRule).toPrecision(2)})`);
        }
      }
      out.rules.push(rule);
    }

    const report = lines.join('\n');
    fs.writeFileSync(path.join(RESULTS_DIR, 'olAiChoice.report.txt'), `${report}\n`);
    fs.writeFileSync(path.join(RESULTS_DIR, 'olAiChoice.json'), JSON.stringify(out, null, 2));
    console.log(report);
  }, 60 * 60 * 1000);
});
