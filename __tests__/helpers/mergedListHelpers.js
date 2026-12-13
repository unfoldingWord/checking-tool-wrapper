/**
 * Helpers for scoring the suggestion list the app shows in AI mode: the AI's options merged with the
 * algorithm's (`mergeBestSelections`), or the algorithm's alone when it is certain or the AI gave
 * nothing. Used by `__tests__/scoreMergedList.test.js` (Step 0 of plans/combined-suggestion-quality.md).
 */
import { mergeBestSelections } from '../../src/utils/LlmRequestQueue';
import {
  ALGORITHM_CERTAIN_CONFIDENCE, getWordList, normalizeForCompare, placeSelectionsInVerse, toVerseTextSelections,
  parseLlmSelectionOptions,
} from '../../src/utils/checkingSuggestionsUtils';
import { countEdgeWords } from '../../src/utils/edgeWordUtils';

import { normalizePhrase, optionText } from './suggestionsHelpers';

/** how the list of a check was built */
export const LIST_PATHS = {
  CERTAIN: 'certain', // the algorithm's top option reached the certain confidence: its list alone, no AI
  AI: 'ai', // the AI's options merged with the algorithm's
  FALLBACK: 'fallback', // the AI gave no option: the algorithm's list alone
  NO_AI_RUN: 'noAiRun', // the saved AI run has no AI answer for the check (e.g. it was certain then)
  ALGORITHM_ONLY: 'algorithmOnly', // AI suggestions off: the algorithm's list (the model `Algorithm`)
};

/** kinds of the closest option when no option is right, see {@link classifyMiss} */
export const MISS_KINDS = {
  NO_OPTIONS: 'noOptions',
  WRONG_COPY: 'wrongCopy', // the answer's words, at another copy in the verse (answer is `word:n`)
  SAME_WORDS: 'sameWords', // the answer's words in another order or count
  TOO_SHORT: 'tooShort', // some of the answer's words and no others; the answer is contiguous in the verse
  TOO_SHORT_GAP: 'tooShortGap', // as TOO_SHORT, but the answer is not contiguous in the verse
  TOO_LONG: 'tooLong', // every word of the answer and more
  PARTIAL: 'partial', // some of the answer's words and others
  NO_SHARED_WORD: 'noSharedWord',
};

/** one word more or less than an option in the first two places, see {@link findOneWordOff} */
export const ONE_WORD_KINDS = {
  WORD_BEFORE: 'wordBefore', // the answer is the option with the verse word just before it
  WORD_AFTER: 'wordAfter', // the answer is the option with the verse word just after it
  WORD_LESS: 'wordLess', // the answer is the option without its first or last word
};

const stripOccurrence = word => word.replace(/:\d+$/, '');

/**
 * The words of a phrase, normalized as answers are compared (`normalizePhrase`), with or without
 * their `:n` occurrence suffixes.
 * @param {string} phrase
 * @param {boolean} [keepOccurrence=false]
 * @returns {string[]}
 */
export function phraseWords(phrase, keepOccurrence = false) {
  const words = normalizePhrase(phrase).split(/\s+/).filter(Boolean);
  return keepOccurrence ? words : words.map(stripOccurrence);
}

/**
 * The verse's words as the app splits them (`getWordList`), normalized as answers are compared, joined
 * with single spaces and padded with one space at each end, to look for a phrase as whole words.
 * @param {string} verseText
 * @returns {string}
 */
export function verseWordsString(verseText) {
  return ` ${getWordList(verseText || '').map(normalizePhrase).filter(Boolean).join(' ')} `;
}

/**
 * The selections put back on the first run of their words (the inverse of moving them), when they
 * are an adjacent run of verse words; otherwise unchanged.
 * @param {Array<{text: string, occurrence: number}>} selections
 * @param {string[]} wordList
 * @param {string} langId
 * @returns {Array<{text: string, occurrence: number}>}
 */
export function toFirstRun(selections, wordList, langId) {
  const positions = (selections || []).map(({ text, occurrence }) => {
    let seen = 0;
    return wordList.findIndex(word => word === text && ++seen === (occurrence || 1));
  });

  if (!positions.length || positions.some((p, i) => p < 0 || (i && p !== positions[i - 1] + 1))) {
    return selections;
  }

  const normalized = wordList.map(word => normalizeForCompare(word, langId));
  const runWords = positions.map(p => normalized[p]);
  const start = normalized.findIndex((_, s) => runWords.every((word, o) => normalized[s + o] === word));
  return runWords.map((_, offset) => {
    const text = wordList[start + offset];
    let occurrence = 0;

    for (let i = 0; i <= start + offset; i++) {
      occurrence += wordList[i] === text ? 1 : 0;
    }
    return { text, occurrence };
  });
}

/**
 * Places a saved run's options again as `getBestSelections` would with the original-language place:
 * each option is put back on the first run of its words ({@link toFirstRun}; the saved runs were placed
 * by the check's occurrence only), then placed with `placeSelectionsInVerse`. Used for the AI answers,
 * since the algorithm is run again with the placement.
 * @param {Array<object>} options - `bestSelections`
 * @param {string} verseText
 * @param {{occurrence?: number, olPlace?: number|null}} placement
 * @param {string} langId
 * @returns {Array<object>} new options; the inputs are not changed
 */
export function placeOptionsAgain(options, verseText, placement, langId) {
  const wordList = getWordList(verseText || '');
  return (options || []).map(option => {
    if (!option?.selections?.length) {
      return option;
    }

    const selections = placeSelectionsInVerse(toFirstRun(option.selections, wordList, langId), wordList, placement, langId);
    return { ...option, selections: toVerseTextSelections(selections, wordList, verseText) };
  });
}

/**
 * Builds the list the app shows for one check in AI mode, as `getBestSelections` and
 * `LlmRequestQueue.processNextRequest` do: the algorithm's list alone when its top option reaches
 * the certain confidence or the AI gave no option, otherwise `mergeBestSelections` of the AI's
 * options and the algorithm's. Options are copied, so the inputs are not changed.
 * @param {object} params
 * @param {Array<object>} params.algorithmOptions - the algorithm's `bestSelections` for the check
 * @param {object} [params.aiResult] - the saved AI run's `result` for the check; missing, or with
 *   `algorithmFirst`, means the run has no AI answer for it
 * @param {number} [params.certainConfidence=ALGORITHM_CERTAIN_CONFIDENCE]
 * @returns {{list: Array<object>, path: string}} - `path` is one of {@link LIST_PATHS}
 */
export function buildAppList({
  algorithmOptions = [], aiResult, certainConfidence = ALGORITHM_CERTAIN_CONFIDENCE,
}) {
  const algorithm = algorithmOptions.map(option => ({ ...option, isAlgorithmSuggestion: true }));

  if (algorithm[0]?.confidence >= certainConfidence) {
    return { list: algorithm, path: LIST_PATHS.CERTAIN };
  }

  if (!aiResult || aiResult.algorithmFirst) {
    return { list: algorithm, path: LIST_PATHS.NO_AI_RUN };
  }

  const ai = (aiResult.error ? [] : aiResult.bestSelections || [])
    .filter(option => option?.selections?.length)
    .map(option => ({ ...option, isAiSuggestion: true }));

  if (!ai.length) {
    return { list: algorithm, path: LIST_PATHS.FALLBACK };
  }
  return { list: algorithm.length ? mergeBestSelections(ai, algorithm) : ai, path: LIST_PATHS.AI };
}

/**
 * Where the first right option is in a list. An option is right when its text (`word:n` for a later
 * copy) equals one of the expected answers once normalized, as every scorer in this repo compares.
 * @param {Array<object>} list
 * @param {string[]} expected - the case's `expected` answers
 * @returns {number} its index, or -1 when no option is right
 */
export function rightRank(list, expected) {
  const answers = (expected || []).map(normalizePhrase);
  return list.findIndex(option => answers.includes(normalizePhrase(optionText(option))));
}

const countWords = words => words.reduce((counts, word) => counts.set(word, (counts.get(word) || 0) + 1), new Map());

/**
 * Word overlap of two phrases (F1 of the shared words, counting repeats), without occurrence suffixes.
 * @param {string[]} optionWords
 * @param {string[]} answerWords
 * @returns {number} from 0 to 1
 */
export function wordOverlap(optionWords, answerWords) {
  if (!optionWords.length || !answerWords.length) {
    return 0;
  }

  const answerCounts = countWords(answerWords);
  let shared = 0;

  countWords(optionWords).forEach((count, word) => {
    shared += Math.min(count, answerCounts.get(word) || 0);
  });

  if (!shared) {
    return 0;
  }

  const precision = shared / optionWords.length;
  const recall = shared / answerWords.length;
  return (2 * precision * recall) / (precision + recall);
}

/**
 * For a check with no right option: the option closest to the answer (most word overlap, the earlier
 * one on a tie) and how it differs from it. Only the first expected answer is compared.
 * @param {Array<object>} list
 * @param {string[]} expected - the case's `expected` answers
 * @param {string} verseText - the target verse, to tell whether the answer is contiguous
 * @returns {{kind: string, rank: number}} - `kind` is one of {@link MISS_KINDS}; `rank` is the
 *   closest option's index (-1 with no options or no shared word)
 */
export function classifyMiss(list, expected, verseText) {
  if (!list.length) {
    return { kind: MISS_KINDS.NO_OPTIONS, rank: -1 };
  }

  const answer = expected?.[0] || '';
  const answerWords = phraseWords(answer);
  const answerPhrase = answerWords.join(' ');
  const options = list.map(option => phraseWords(optionText(option)));
  const wrongCopy = options.findIndex(words => words.join(' ') === answerPhrase);

  if (wrongCopy >= 0) {
    return { kind: MISS_KINDS.WRONG_COPY, rank: wrongCopy };
  }

  const scores = options.map(words => wordOverlap(words, answerWords));
  const rank = scores.reduce((best, score, i) => (score > scores[best] ? i : best), 0);

  if (!scores[rank]) {
    return { kind: MISS_KINDS.NO_SHARED_WORD, rank: -1 };
  }

  const optionSet = new Set(options[rank]);
  const answerSet = new Set(answerWords);
  const inAnswer = [...optionSet].every(word => answerSet.has(word));
  const inOption = [...answerSet].every(word => optionSet.has(word));
  let kind = MISS_KINDS.PARTIAL;

  if (inAnswer && inOption) {
    kind = MISS_KINDS.SAME_WORDS;
  } else if (inAnswer) {
    const contiguous = verseWordsString(verseText).includes(` ${answerPhrase} `);
    kind = contiguous ? MISS_KINDS.TOO_SHORT : MISS_KINDS.TOO_SHORT_GAP;
  } else if (inOption) {
    kind = MISS_KINDS.TOO_LONG;
  }
  return { kind, rank };
}

/**
 * For a check with no right option: whether the answer is one of the first two options with one word
 * more (the verse word just before or after it; the answer must be contiguous in the verse) or one
 * word less (its first or last word dropped). Occurrences are not compared.
 * @param {Array<object>} list
 * @param {string[]} expected - the case's `expected` answers; only the first is compared
 * @param {string} verseText
 * @returns {{kind: string, rank: number}|null} - `kind` is one of {@link ONE_WORD_KINDS}, `rank` the
 *   option's index (0 or 1); null when neither option is one word off
 */
export function findOneWordOff(list, expected, verseText) {
  const answerWords = phraseWords(expected?.[0] || '');
  const answer = answerWords.join(' ');
  const verse = verseWordsString(verseText);

  for (let rank = 0; rank < Math.min(2, list.length); rank++) {
    const words = phraseWords(optionText(list[rank]));
    const option = words.join(' ');

    if (!option) {
      continue;
    }

    if (answerWords.length === words.length + 1 && verse.includes(` ${answer} `)) {
      if (answer.startsWith(`${option} `)) {
        return { kind: ONE_WORD_KINDS.WORD_AFTER, rank };
      }

      if (answer.endsWith(` ${option}`)) {
        return { kind: ONE_WORD_KINDS.WORD_BEFORE, rank };
      }
    }

    if (words.length === answerWords.length + 1 && answer &&
      (option.startsWith(`${answer} `) || option.endsWith(` ${answer}`))) {
      return { kind: ONE_WORD_KINDS.WORD_LESS, rank };
    }
  }
  return null;
}

/**
 * Scores one check's list: where the right option is and, when none is, how the closest one differs.
 * @param {{list: Array<object>, path: string}} built - from {@link buildAppList}
 * @param {object} testCase - with `expected`
 * @param {string} verseText - the verse as sent to `getBestSelections`
 * @returns {{path: string, rank: number, miss: ?{kind: string, rank: number},
 *   oneWordOff: ?{kind: string, rank: number}}}
 */
export function scoreList({ list, path }, testCase, verseText) {
  const rank = rightRank(list, testCase.expected);

  if (rank >= 0) {
    return {
      path, rank, miss: null, oneWordOff: null,
    };
  }
  return {
    path,
    rank,
    miss: classifyMiss(list, testCase.expected, verseText),
    oneWordOff: findOneWordOff(list, testCase.expected, verseText),
  };
}

/** an empty tally for {@link addToTally} */
export function newTally() {
  return {
    n: 0,
    top1: 0,
    top2: 0,
    top3: 0,
    anywhere: 0,
    missing: 0,
    byPath: {}, // path -> {n, rank1, rank2, rank3, rank4plus, missing}
    misses: {}, // MISS_KINDS -> count
    oneWordOff: {}, // `${kind}@${rank + 1}` -> count
  };
}

/**
 * Adds one scored check to a tally.
 * @param {object} tally - from {@link newTally}
 * @param {object} score - from {@link scoreList}
 * @returns {object} the tally
 */
export function addToTally(tally, score) {
  const { path, rank } = score;
  const byPath = tally.byPath[path] || (tally.byPath[path] = {
    n: 0, rank1: 0, rank2: 0, rank3: 0, rank4plus: 0, missing: 0,
  });

  tally.n++;
  byPath.n++;

  if (rank < 0) {
    tally.missing++;
    byPath.missing++;
    tally.misses[score.miss.kind] = (tally.misses[score.miss.kind] || 0) + 1;

    if (score.oneWordOff) {
      const key = `${score.oneWordOff.kind}@${score.oneWordOff.rank + 1}`;
      tally.oneWordOff[key] = (tally.oneWordOff[key] || 0) + 1;
    }
    return tally;
  }

  tally.anywhere++;
  tally.top1 += rank === 0 ? 1 : 0;
  tally.top2 += rank <= 1 ? 1 : 0;
  tally.top3 += rank <= 2 ? 1 : 0;
  byPath[rank <= 2 ? `rank${rank + 1}` : 'rank4plus']++;
  return tally;
}

const percent = (count, n) => (n ? `${((100 * count) / n).toFixed(1)}%` : '-');

/**
 * A text report of tallies by set and model.
 * @param {object} tallies - set name -> model -> tally ({@link newTally}); the set `ALL` holds the totals
 * @returns {string}
 */
export function formatMergedListReport(tallies) {
  const lines = [];

  for (const [setName, models] of Object.entries(tallies)) {
    lines.push(`== ${setName}`);
    lines.push(['model', 'n', 'top-1', 'top-2', 'top-3', 'anywhere', 'missing'].join('\t'));

    for (const [model, t] of Object.entries(models)) {
      lines.push([model, t.n, `${t.top1} (${percent(t.top1, t.n)})`, `${t.top2} (${percent(t.top2, t.n)})`,
        `${t.top3} (${percent(t.top3, t.n)})`, `${t.anywhere} (${percent(t.anywhere, t.n)})`, t.missing].join('\t'));
    }

    for (const [model, t] of Object.entries(models)) {
      const paths = Object.entries(t.byPath)
        .map(([path, p]) => `${path} ${p.n}: ${p.rank1}/${p.rank2}/${p.rank3}/${p.rank4plus}/${p.missing}`)
        .join('; ');
      const misses = Object.entries(t.misses).sort((a, b) => b[1] - a[1])
        .map(([kind, count]) => `${kind} ${count}`).join(', ');
      const oneWord = Object.entries(t.oneWordOff).sort()
        .map(([kind, count]) => `${kind} ${count}`).join(', ');
      lines.push(`  ${model}`);
      lines.push(`    by path (rank 1/2/3/4+/missing): ${paths}`);
      lines.push(`    missing, closest option: ${misses || '-'}`);
      lines.push(`    missing, one word off option 1 or 2: ${oneWord || '-'}`);
    }
    lines.push('');
  }
  return lines.join('\n');
}

/**
 * Parses an answer such as `la fe:2` into selections.
 * @param {string} answer
 * @returns {Array<{text: string, occurrence: number}>}
 */
export function answerToSelections(answer) {
  return (answer || '').split(/\s+/).filter(Boolean).map(word => {
    const match = word.match(/^(.*):(\d+)$/);
    return match ? { text: match[1], occurrence: Number(match[2]) } : { text: word, occurrence: 1 };
  });
}

/**
 * The edge-word counts of each project in a case set, as `Container.js` counts a project's saved
 * selections (`countEdgeWords`), taking each case's first expected answer as its saved selection: the
 * project as if every check were done.
 * @param {Array<object>} testCases
 * @param {function(object): string} verseTextOf - a case's verse text as sent to `getBestSelections`
 * @returns {Map<string, object>} - counts by project (the case's `sourceFile`, else its id up to `/`)
 */
export function buildCaseEdgeWordCounts(testCases, verseTextOf) {
  const entriesByProject = new Map();

  for (const testCase of testCases || []) {
    const project = edgeWordProjectOf(testCase);
    const reference = testCase.contextId?.reference;

    if (!reference) {
      continue;
    }

    const entries = entriesByProject.get(project) || entriesByProject.set(project, []).get(project);

    entries.push({
      reference, verseText: verseTextOf(testCase), selections: answerToSelections(testCase.expected?.[0]),
    });
  }

  const langOf = new Map(testCases.map(testCase => [edgeWordProjectOf(testCase), testCase.targetLang]));
  return new Map([...entriesByProject].map(([project, entries]) => [project, countEdgeWords(entries, langOf.get(project))]));
}

/**
 * The project a case belongs to, for {@link buildCaseEdgeWordCounts}.
 * @param {object} testCase
 * @returns {string}
 */
export function edgeWordProjectOf(testCase) {
  return testCase.sourceFile || String(testCase.id || '').split('/')[0];
}

/**
 * Edge-word counts with only the verses before a reference: a project checked from the start of the
 * book up to this check.
 * @param {object} counts - from `countEdgeWords`
 * @param {object} reference - `{chapter, verse}`
 * @returns {object}
 */
export function edgeWordCountsBefore(counts, reference) {
  const before = ([chapter, verse]) => chapter < reference.chapter || (chapter === reference.chapter && verse < reference.verse);
  return {
    byVerse: Object.fromEntries(Object.entries(counts?.byVerse || {})
      .filter(([key]) => before(key.split(':').map(Number)))),
  };
}

/**
 * The AI's second answers from token probabilities (`__tests__/aiSecondAnswer.test.js`), parsed as the
 * app parses an AI answer and placed as the app places it, best probability first; ones not in the
 * verse are dropped.
 * @param {Array<{text: string, prob: number}>} alts
 * @param {string} verseText
 * @param {object|null} placement
 * @param {string} langId
 * @returns {Array<{option: object, prob: number}>}
 */
export function parseAiAlts(alts, verseText, placement, langId) {
  const wordList = getWordList(verseText || '');
  return (alts || []).map(({ text, prob }) => {
    const [option] = parseLlmSelectionOptions(text, wordList);

    if (!option) {
      return null;
    }

    const [placed] = placement ? placeOptionsAgain([option], verseText, placement, langId) : [option];
    return {
      option: {
        ...placed, isAiSuggestion: true, isAiAltSuggestion: true,
      }, prob,
    };
  }).filter(Boolean).sort((a, b) => b.prob - a.prob);
}
