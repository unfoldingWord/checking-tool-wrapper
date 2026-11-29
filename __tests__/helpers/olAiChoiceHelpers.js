/**
 * Helpers for Part 1 of plans/original-language-history-ai.md: on the checks the app sends to the
 * AI, who is right when the AI's and the algorithm's top answers differ, split by the algorithm's
 * original-language (OL) evidence, and what a rule preferring the algorithm there would give.
 * Used by `__tests__/olAiChoice.test.js`.
 */
import { normalizer } from 'string-punctuation-tokenizer';
import { mergeBestSelections } from '../../src/utils/LlmRequestQueue';

/** the algorithm confidence bands the AI-bound checks are split into (95+ skips the AI) */
export const CHOICE_BANDS = [
  { band: '90-94', min: 90 },
  { band: '80-89', min: 80 },
  { band: '70-79', min: 70 },
  { band: '50-69', min: 50 },
  { band: '1-49', min: 1 },
  { band: 'none', min: -Infinity },
];

/**
 * @param {string} [phrase]
 * @returns {string} normalized for comparing answers, as `compare-prompt-variants.js` compares them
 */
export function normalizePhrase(phrase) {
  return normalizer(phrase || '').toLowerCase().trim();
}

/**
 * @param {object} [option] - `{selections: [{text, occurrence}], confidence}`
 * @returns {string} the words, with `:n` after a word whose occurrence is above 1
 */
export function optionText(option) {
  return (option?.selections || [])
    .map(({ text, occurrence }) => (occurrence > 1 ? `${text}:${occurrence}` : text))
    .join(' ');
}

/**
 * @param {object} [option]
 * @returns {string} the words without occurrences, normalized: the rendering as the history has it
 */
export function optionRendering(option) {
  return normalizePhrase((option?.selections || []).map(({ text }) => text).join(' '));
}

/**
 * @param {number|undefined} confidence - the algorithm's top confidence, undefined for no option
 * @returns {string} its band from {@link CHOICE_BANDS}
 */
export function confidenceBand(confidence) {
  const value = typeof confidence === 'number' ? confidence : -Infinity;
  return CHOICE_BANDS.find(({ min }) => value >= min).band;
}

/**
 * @param {object} [features] - an algorithm option's `features` (`explainAlgorithm`)
 * @returns {string} 'form' or 'lemma' when the option's rendering is in the check's OL history
 *   under that key, else 'none'
 */
export function olEvidence(features) {
  return features?.olKey === 'form' || features?.olKey === 'lemma' ? features.olKey : 'none';
}

/**
 * The options the app shows for an AI-mode check (`LlmRequestQueue.processNextRequest`): the
 * algorithm's own when it answered first or the AI gave none, else the AI's and the algorithm's
 * merged with `mergeBestSelections`.
 * @param {object} aiResult - the AI run's result for the check (`{bestSelections, algorithmFirst}`)
 * @param {Array<object>} algorithmOptions - the algorithm's `bestSelections`
 * @returns {{options: Array<object>, source: string}} - source 'algorithmFirst', 'fallback' or 'merged'
 */
export function appOptions(aiResult, algorithmOptions) {
  const ai = aiResult?.bestSelections || [];

  if (aiResult?.algorithmFirst) {
    return { options: ai, source: 'algorithmFirst' };
  }

  if (!ai.length) {
    return { options: algorithmOptions || [], source: 'fallback' };
  }

  if (!algorithmOptions?.length) {
    return { options: ai, source: 'merged' };
  }

  const log = console.log;

  console.log = () => {}; // mergeBestSelections logs each dropped option

  try {
    return { options: mergeBestSelections(ai, algorithmOptions), source: 'merged' };
  } finally {
    console.log = log;
  }
}

/**
 * Whether the AI's top answer is a rendering the group's OL history has only under other lemmas
 * than the check's (H2 of plans/original-language-history.md).
 * @param {string} rendering - normalized, from {@link optionRendering}
 * @param {{lemma: object}|undefined} groupHistory - the case's full same-project OL tallies
 *   (`buildOlHistories`), every lemma of the group
 * @param {string|undefined} ownLemma - the check's lemma key
 * @returns {boolean}
 */
export function isOtherLemmaRendering(rendering, groupHistory, ownLemma) {
  if (!rendering || !groupHistory?.lemma || !ownLemma) {
    return false;
  }

  const has = counts => Object.keys(counts || {}).some(key => normalizePhrase(key) === rendering);

  if (has(groupHistory.lemma[ownLemma])) {
    return false;
  }
  return Object.entries(groupHistory.lemma).some(([lemma, counts]) => lemma !== ownLemma && has(counts));
}

/**
 * One row per case the app sends to the AI (not `algorithmFirst`), with what the analysis needs.
 * @param {Array<object>} cases - the case file
 * @param {Map<string, object>} aiById - AI results by case id (`result` of the run files)
 * @param {Map<string, Array<object>>} algorithmById - the algorithm's options (with `features`)
 * @param {object} [olContext]
 * @param {Map<string, object>} [olContext.groupHistories] - full OL tallies by case id
 * @param {Map<string, object>} [olContext.keys] - the case's OL keys by case id
 * @returns {Array<object>} rows: `id`, `aiEmpty`, `aiRight`, `algorithmRight`, `appRight`,
 *   `appIsAlgorithmOnly` (the merged top is an option only the algorithm gave), `agree` (same top
 *   answer), `band`, `ol`, `exactKey`, `path`, `count`, `aiConfidence`, `aiOtherLemma`
 */
export function buildChoiceRows(cases, aiById, algorithmById, olContext = {}) {
  const rows = [];

  for (const testCase of cases) {
    const ai = aiById.get(testCase.id);

    if (!ai || ai.algorithmFirst || !testCase.expected?.length) {
      continue;
    }

    const expected = testCase.expected.map(normalizePhrase);
    const isRight = option => !!option && expected.includes(normalizePhrase(optionText(option)));
    const algorithmOptions = algorithmById.get(testCase.id) || [];
    const algorithmTop = algorithmOptions[0];
    const aiTop = (ai.bestSelections || [])[0];
    const app = appOptions(ai, algorithmOptions);
    const appTop = app.options[0];
    const features = algorithmTop?.features;
    const sameAs = (a, b) => !!a && !!b && normalizePhrase(optionText(a)) === normalizePhrase(optionText(b));

    rows.push({
      id: testCase.id,
      aiEmpty: !aiTop,
      aiRight: isRight(aiTop),
      algorithmRight: isRight(algorithmTop),
      appRight: isRight(appTop),
      appIsAlgorithmOnly: !!appTop && !!aiTop && !(ai.bestSelections || []).some(option => sameAs(option, appTop)),
      agree: sameAs(aiTop, algorithmTop),
      hasAlgorithm: !!algorithmTop,
      band: confidenceBand(algorithmTop?.confidence),
      ol: olEvidence(features),
      exactKey: !!features?.exactKey,
      path: features?.path || '',
      count: features?.count || 0,
      aiConfidence: aiTop?.confidence ?? null,
      aiOtherLemma: !!aiTop && isOtherLemmaRendering(optionRendering(aiTop),
        olContext.groupHistories?.get(testCase.id), olContext.keys?.get(testCase.id)?.lemma),
    });
  }
  return rows;
}

/**
 * Counts the rows where the AI and the algorithm both answered and differ, by a key.
 * @param {Array<object>} rows - from {@link buildChoiceRows}
 * @param {function(object): string} keyOf
 * @returns {Map<string, {n: number, aiRight: number, algorithmRight: number, appRight: number}>}
 */
export function tabulateDisagreements(rows, keyOf) {
  const table = new Map();

  for (const row of rows) {
    if (row.aiEmpty || !row.hasAlgorithm || row.agree) {
      continue;
    }

    const key = keyOf(row);

    if (!table.has(key)) {
      table.set(key, {
        n: 0, aiRight: 0, algorithmRight: 0, appRight: 0,
      });
    }

    const cell = table.get(key);
    cell.n++;
    cell.aiRight += row.aiRight ? 1 : 0;
    cell.algorithmRight += row.algorithmRight ? 1 : 0;
    cell.appRight += row.appRight ? 1 : 0;
  }
  return table;
}

/**
 * The keys of a table where preferring the algorithm wins: the algorithm is right more often than
 * the app's answer by at least `minGain`, on at least `minCases` disagreements.
 * @param {Map<string, object>} table - from {@link tabulateDisagreements}
 * @param {{minCases?: number, minGain?: number}} [limits]
 * @returns {Array<string>}
 */
export function pickPreferAlgorithmKeys(table, { minCases = 10, minGain = 3 } = {}) {
  return [...table.entries()]
    .filter(([, cell]) => cell.n >= minCases && cell.algorithmRight - cell.appRight >= minGain)
    .map(([key]) => key);
}

/**
 * Scores a rule that shows the algorithm's top answer on the AI-bound rows whose key is in `keys`,
 * and the app's answer elsewhere, against the app as it is.
 * @param {Array<object>} rows - from {@link buildChoiceRows}
 * @param {function(object): string} keyOf
 * @param {Array<string>} keys
 * @returns {{cases: number, appTop1: number, ruleTop1: number, onlyApp: number, onlyRule: number,
 *   changed: number}}
 */
export function scorePreferAlgorithmRule(rows, keyOf, keys) {
  const chosen = new Set(keys);
  const result = {
    cases: rows.length, appTop1: 0, ruleTop1: 0, onlyApp: 0, onlyRule: 0, changed: 0,
  };

  for (const row of rows) {
    const useAlgorithm = row.hasAlgorithm && chosen.has(keyOf(row));
    const ruleRight = useAlgorithm ? row.algorithmRight : row.appRight;

    result.appTop1 += row.appRight ? 1 : 0;
    result.ruleTop1 += ruleRight ? 1 : 0;
    result.onlyApp += row.appRight && !ruleRight ? 1 : 0;
    result.onlyRule += ruleRight && !row.appRight ? 1 : 0;
    result.changed += useAlgorithm && row.appRight !== row.algorithmRight ? 1 : 0;
  }
  return result;
}

/**
 * Exact two-sided McNemar test (binomial on the discordant pairs).
 * @param {number} onlyA
 * @param {number} onlyB
 * @returns {number} p
 */
export function mcnemarP(onlyA, onlyB) {
  const n = onlyA + onlyB;
  const k = Math.min(onlyA, onlyB);
  let tail = 0;
  let coefficient = 1;

  for (let i = 0; i <= k; i++) {
    tail += coefficient;
    coefficient = (coefficient * (n - i)) / (i + 1);
  }
  return Math.min(1, (2 * tail) / 2 ** n);
}
