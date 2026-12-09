/**
 * translationWords history for translationNotes cases (plans/translation-notes-suggestions.md,
 * Step 4): adds a case's `history_tw` (same project), `history_tw_other_books` and combinations of
 * its `tw_parts` to its `history` at run time, so the case files keep the history the app sends tN
 * today. The cases are built by `buildLlmTrainingData.test.js` with `LLM_TRAINING_TOOL=translationNotes`.
 *
 * The word alignment history of the quote (Step 3: `history_alignment`, `history_alignment_other_books`
 * and `alignment_parts`) is added the same way ({@link addAlignmentHistoryToCase}). In the app it is
 * used only when the user turns on "Use word alignments", and many languages have no aligned books, so
 * runs measure with and without it.
 */
import { getSelectionHistoryKey } from '../../src/utils/checkingSuggestionsUtils';
import { assembleSpanOptions } from '../../src/utils/spanAssemblyUtils';
import { addTallies } from './olHistoryHelpers';

/** which translationWords history a run adds: the same project's, or with the other books too */
export const TW_HISTORY_MODES = ['same', 'books'];
/** what a run adds of it: the renderings as they are, their combinations, or both */
export const TW_PARTS_MODES = ['raw', 'combos', 'both'];
/** most parts combined; the parts with the most renderings are kept */
export const MAX_COMBO_PARTS = 4;
/** most renderings of a part combined (2 when there are more than 3 parts) */
export const MAX_PART_RENDERINGS = 3;
/** most combined renderings added for one case */
export const MAX_COMBO_ENTRIES = 300;
/** which alignment history a run adds: the same project's other verses, or with the other books too */
export const ALIGNMENT_HISTORY_MODES = ['same', 'books'];
/** what a run adds of it: the renderings of the whole quote, or those and the combinations of its parts */
export const ALIGNMENT_PARTS_MODES = ['whole', 'combos'];

/**
 * Combines the translationWords renderings of a translationNotes quote's parts into renderings of
 * the whole quote: one rendering of each part, in every order of the parts (the quote order first),
 * keyed by the quote's GL phrase. Only parts for different original-language words are combined:
 * a part for several words (a multi-word tW quote) is chosen before parts for one of its words.
 * @param {Array<{lemmas: Array<string>, quoteIndex: number, same: object, otherBooks: object}>} parts -
 *   a case's `tw_parts`
 * @param {string} glKey - the history key, the case's GL phrase as the history keys it
 * @param {object} [options]
 * @param {boolean} [options.otherBooks=false] - also use the other books' renderings
 * @param {number} [options.maxEntries=MAX_COMBO_ENTRIES]
 * @returns {Object<string, Object<string, number>>} - `{ glKey: { rendering: count } }`, the count
 *   being the smallest count of the renderings combined; `{}` with fewer than two parts
 */
export function buildTwComboHistory(parts, glKey, { otherBooks = false, maxEntries = MAX_COMBO_ENTRIES } = {}) {
  let chosen = chooseDistinctParts(parts, otherBooks);

  if (chosen.length < 2 || !glKey) {
    return {};
  }

  chosen = chosen.sort((a, b) => b.total - a.total).slice(0, MAX_COMBO_PARTS)
    .sort((a, b) => a.quoteIndex - b.quoteIndex);

  const perPart = chosen.length > 3 ? 2 : MAX_PART_RENDERINGS;
  const combos = cartesian(chosen.map(part => part.renderings.slice(0, perPart)))
    .map(items => ({ items, count: Math.min(...items.map(([, count]) => count)) }))
    .sort((a, b) => b.count - a.count);
  const result = {};
  let added = 0;

  for (const order of permutations(chosen.map((part, index) => index))) {
    for (const { items, count } of combos) {
      if (added >= maxEntries) {
        return { [glKey]: result };
      }

      const rendering = order.map(index => items[index][0]).join(' ');

      if (!(rendering in result)) {
        result[rendering] = count;
        added++;
      }
    }
  }
  return { [glKey]: result };
}

/**
 * The parts of a quote to combine: the parts with renderings, for different original-language words
 * (longest first, so a multi-word tW part is chosen before the parts for one of its words; then the
 * most chosen), in quote order.
 * @param {Array<{lemmas: Array<string>, quoteIndex: number, same: object, otherBooks: object}>} parts
 * @param {boolean} otherBooks - also use the other books' renderings
 * @returns {Array<{lemmas: Array<string>, quoteIndex: number, tally: Object<string, number>,
 *   renderings: Array<[string, number]>, total: number}>} - `tally` is `{ rendering: count }`,
 *   `renderings` its entries, most chosen first
 */
export function chooseDistinctParts(parts, otherBooks) {
  const tallied = (parts || []).map(part => {
    const tally = otherBooks ? addCounts(part.same, part.otherBooks) : { ...(part.same || {}) };
    const renderings = Object.entries(tally).filter(([rendering, count]) => rendering && count > 0)
      .sort((a, b) => b[1] - a[1]);
    return {
      ...part, tally: Object.fromEntries(renderings), renderings, total: renderings.reduce((sum, [, count]) => sum + count, 0),
    };
  }).filter(part => part.renderings.length);
  const used = new Set();
  const chosen = [];

  for (const part of [...tallied].sort((a, b) => (b.lemmas.length - a.lemmas.length) || (b.total - a.total))) {
    if (part.lemmas.every(lemma => !used.has(lemma))) {
      part.lemmas.forEach(lemma => used.add(lemma));
      chosen.push(part);
    }
  }
  return chosen.sort((a, b) => a.quoteIndex - b.quoteIndex);
}

/**
 * Span suggestions for a translationNotes case from its `tw_parts` and/or `alignment_parts`
 * (`assembleSpanOptions`), merged into a result's options: an option with the same words keeps the
 * higher confidence; best first, at most 3, as `getBestSelections` returns them.
 * @param {object} testCase - with `verse`, `targetLang`, `olWords`, `tw_parts`, `alignment_parts`
 * @param {Array<object>} bestSelections - the result's options
 * @param {object} options
 * @param {'same'|'books'} [options.mode] - use the `tw_parts`; `books` uses the other books'
 *   renderings too
 * @param {'same'|'books'} [options.alignmentMode] - use the `alignment_parts`, the same way
 * @returns {Array<object>}
 */
export function addSpanOptions(testCase, bestSelections, { mode, alignmentMode } = {}) {
  const sourceParts = (list, sourceMode) => (sourceMode ? list || [] : []).map(part => ({ ...part, otherBooks: sourceMode === 'books' ? part.otherBooks : {} }));
  const allParts = [...sourceParts(testCase?.tw_parts, mode), ...sourceParts(testCase?.alignment_parts, alignmentMode)];
  const parts = chooseDistinctParts(allParts, true).map(part => ({
    renderings: part.tally, quoteIndex: part.quoteIndex, wordCount: part.lemmas.length,
  }));
  const olWords = testCase?.olWords;
  const spans = assembleSpanOptions(testCase?.verse, parts, testCase?.targetLang, {
    quoteWordCount: olWords?.length || undefined,
    // the Greek article (morphology `Gr,EA,...`) usually has no target word
    quoteWordsRendered: olWords?.length ? olWords.map(word => !/^Gr,EA,/.test(word.morph || '')) : undefined,
  });

  if (!spans.length) {
    return bestSelections || [];
  }

  const keyOf = option => option.selections.map(({ text, occurrence }) => `${text}:${occurrence}`).join(' ');
  const byKey = new Map();

  for (const option of [...(bestSelections || []), ...spans]) {
    const kept = byKey.get(keyOf(option));

    if (!kept || option.confidence > kept.confidence) {
      byKey.set(keyOf(option), option);
    }
  }
  return [...byKey.values()].sort((a, b) => b.confidence - a.confidence).slice(0, 3);
}

/**
 * A case with translationWords history added to its `history`, for a run.
 * @param {object} testCase - a translationNotes case with `history_tw`, `history_tw_other_books` and
 *   `tw_parts`; a case without them is returned as it is
 * @param {object} options
 * @param {'same'|'books'} options.mode - `books` adds the other books' history too
 * @param {'raw'|'combos'|'both'} [options.parts='both'] - add the renderings as they are, their
 *   combinations ({@link buildTwComboHistory}), or both
 * @returns {object}
 */
export function addTwHistoryToCase(testCase, { mode, parts = 'both' }) {
  if (!testCase?.history_tw && !testCase?.tw_parts) {
    return testCase;
  }

  const otherBooks = mode === 'books';
  let history = testCase.history || {};

  if (parts !== 'combos') {
    history = addTallies(history, testCase.history_tw);

    if (otherBooks) {
      history = addTallies(history, testCase.history_tw_other_books);
    }
  }

  if (parts !== 'raw') {
    const glKey = getSelectionHistoryKey(testCase.glPhrase || '', testCase.glLang);
    history = addTallies(history, buildTwComboHistory(testCase.tw_parts, glKey, { otherBooks }));
  }
  return { ...testCase, history };
}

/**
 * A case with its word alignment history added to its `history`, for a run.
 * @param {object} testCase - a translationNotes case with `history_alignment`,
 *   `history_alignment_other_books` and `alignment_parts`; a case without them is returned as it is
 * @param {object} options
 * @param {'same'|'books'} options.mode - `books` adds the other books' alignments too
 * @param {'whole'|'combos'} [options.parts='whole'] - the renderings of the whole quote, or those and
 *   the combinations of its parts ({@link buildTwComboHistory})
 * @returns {object}
 */
export function addAlignmentHistoryToCase(testCase, { mode, parts = 'whole' }) {
  if (!testCase?.history_alignment && !testCase?.alignment_parts) {
    return testCase;
  }

  const otherBooks = mode === 'books';
  let history = addTallies(testCase.history || {}, testCase.history_alignment);

  if (otherBooks) {
    history = addTallies(history, testCase.history_alignment_other_books);
  }

  if (parts === 'combos') {
    const glKey = getSelectionHistoryKey(testCase.glPhrase || '', testCase.glLang);
    history = addTallies(history, buildTwComboHistory(testCase.alignment_parts, glKey, { otherBooks }));
  }
  return { ...testCase, history };
}

/**
 * The label a run's result files get for its word alignment history, e.g. `_al-books-whole`.
 * @param {string} [mode]
 * @param {string} [parts='whole']
 * @param {boolean} [spans=false] - span suggestions from the alignment parts: `-span`
 * @returns {string} - '' without a mode
 */
export function getAlignmentHistoryLabel(mode, parts = 'whole', spans = false) {
  return mode ? `_al-${mode}-${parts}${spans ? '-span' : ''}` : '';
}

/**
 * The label a run's result files get for its translationWords history, e.g. `_tw-books-combos`.
 * @param {string} [mode]
 * @param {string} [parts='both']
 * @param {boolean} [spans=false] - span suggestions added (`addSpanOptions`): `-span`
 * @returns {string} - '' without a mode
 */
export function getTwHistoryLabel(mode, parts = 'both', spans = false) {
  return mode ? `_tw-${mode}-${parts}${spans ? '-span' : ''}` : '';
}

/** adds two flat tallies, `{ rendering: count }` */
function addCounts(a, b) {
  const result = { ...(a || {}) };

  for (const [rendering, count] of Object.entries(b || {})) {
    result[rendering] = (result[rendering] || 0) + count;
  }
  return result;
}

function cartesian(lists) {
  return lists.reduce((acc, list) => acc.flatMap(prefix => list.map(item => [...prefix, item])), [[]]);
}

/** every order of `items`, the given order first */
function permutations(items) {
  if (items.length <= 1) {
    return [items];
  }
  return items.flatMap((item, index) =>
    permutations([...items.slice(0, index), ...items.slice(index + 1)]).map(rest => [item, ...rest]));
}
