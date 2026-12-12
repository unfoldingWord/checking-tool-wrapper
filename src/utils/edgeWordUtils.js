/**
 * The edge-word suggestion (plans/combined-suggestion-quality.md, Step 2): a second suggestion made of
 * the first suggestion plus the verse word just before or after it, when the translator usually
 * includes that word at that edge of their selections in this project.
 *
 * The counts are learned from the translator's own saved selections in every group of the project
 * (`countEdgeWords`): for each word, how often it was the first (or last) word of a selection of more
 * than one word, against how often it sat just outside one. No target-language word lists are used.
 * Measured offline on the release models' runs: for the 1.7B, +85 right answers in the top two and 5
 * pushed out of them of 9,250 checks when the project is finished (+47 / -5 when only earlier verses
 * are checked), with the added option right 25-29% of the time.
 */
import fs from 'fs-extra';
import path from 'path-extra';
import { readJsonFile } from '../helpers/fileHelpers';
import { getWordList, toLowerCaseForLang } from './checkingSuggestionsUtils';

/** fewest times a word must have been seen at that edge of a selection */
export const EDGE_WORD_MIN_SEEN = 3;

/** lowest share of those times the translator included it */
export const EDGE_WORD_MIN_RATE = 0.34;

/** confidence of the added option: about how often it was right in the measurements (25-40%) */
export const EDGE_WORD_OPTION_CONFIDENCE = 30;

const BEFORE = 'before';
const AFTER = 'after';

/**
 * Key of a verse in the counts.
 * @param {object} reference - `{chapter, verse}`
 * @returns {string}
 */
const verseKey = reference => `${reference?.chapter}:${reference?.verse}`;

/**
 * Positions in `wordList` of selections that are one contiguous run of verse words, each word at its
 * occurrence.
 * @param {Array<{text: string, occurrence: number}>} selections
 * @param {string[]} wordList
 * @returns {number[]|null} - ascending positions, or null when a word is missing or the run has a gap
 */
export function selectionRunPositions(selections, wordList) {
  if (!selections?.length) {
    return null;
  }

  const positions = selections.map(({ text, occurrence = 1 }) => {
    let seen = 0;
    return wordList.findIndex(word => word === text && ++seen === (occurrence || 1));
  });

  if (positions.some((position, i) => position < 0 || (i && position !== positions[i - 1] + 1))) {
    return null;
  }
  return positions;
}

/**
 * The edge events of one saved selection: its first and last words when it has more than one word
 * (included), and the verse words just before and after it (left out).
 * @param {Array<{text: string, occurrence: number}>} selections
 * @param {string[]} wordList - the verse's words (`getWordList`)
 * @param {string} langId
 * @returns {Array<[string, string, number]>} - `[side, lowercased word, 1 if included else 0]`
 */
function edgeEvents(selections, wordList, langId) {
  const positions = selectionRunPositions(selections, wordList);

  if (!positions) {
    return [];
  }

  const lower = word => toLowerCaseForLang(word, langId);
  const first = positions[0];
  const last = positions[positions.length - 1];
  const events = [];

  if (positions.length > 1) {
    events.push([BEFORE, lower(wordList[first]), 1], [AFTER, lower(wordList[last]), 1]);
  }

  if (first > 0) {
    events.push([BEFORE, lower(wordList[first - 1]), 0]);
  }

  if (last < wordList.length - 1) {
    events.push([AFTER, lower(wordList[last + 1]), 0]);
  }
  return events;
}

/**
 * Counts the edge words of a project's saved selections.
 * @param {Array<{reference: object, verseText: string, selections: Array<{text: string, occurrence: number}>}>} entries -
 *   one per saved selection of the project (every group of the tool, one book)
 * @param {string} langId - target language code
 * @returns {{byVerse: Object<string, Array<[string, string, number]>>}} - the edge events by verse
 *   (`chapter:verse`), for {@link getEdgeWordsForVerse}
 */
export function countEdgeWords(entries, langId) {
  const byVerse = {};
  const wordLists = {};

  for (const {
    reference, verseText, selections,
  } of entries || []) {
    if (!reference || !verseText || !selections?.length) {
      continue;
    }

    const key = verseKey(reference);
    const wordList = wordLists[key] || (wordLists[key] = getWordList(verseText));
    const events = edgeEvents(selections, wordList, langId);

    if (events.length) {
      (byVerse[key] || (byVerse[key] = [])).push(...events);
    }
  }
  return { byVerse };
}

/**
 * Reads a project's saved selections of one tool and book, from every group's index file
 * (`.apps/translationCore/index/<tool>/<book>/<group>.json`), as entries for {@link countEdgeWords}.
 * @param {string} projectSaveLocation - path to the project folder
 * @param {string} toolName - e.g. `translationWords`
 * @param {string} bookId
 * @param {function(object): string} getVerseTextForCheck - the target verse text of a check's `contextId`
 * @returns {Array<{reference: object, verseText: string, selections: Array}>}
 */
export function readProjectSelectionEntries(projectSaveLocation, toolName, bookId, getVerseTextForCheck) {
  const folder = path.join(projectSaveLocation || '', '.apps/translationCore/index', toolName || '', bookId || '');
  const entries = [];

  if (!projectSaveLocation || !bookId || !fs.existsSync(folder)) {
    return entries;
  }

  for (const file of fs.readdirSync(folder)) {
    if (path.extname(file) !== '.json') {
      continue;
    }

    for (const check of readJsonFile(path.join(folder, file)) || []) {
      const { contextId, selections } = check || {};

      if (contextId?.reference && selections?.length) {
        const verseText = getVerseTextForCheck(contextId);

        if (verseText) {
          entries.push({
            reference: contextId.reference, verseText, selections,
          });
        }
      }
    }
  }
  return entries;
}

/**
 * The edge counts of the words of one verse, from every other verse of the project (a check's own
 * verse is left out: its saved selections would give its answer away).
 * @param {object} edgeWordCounts - from {@link countEdgeWords}
 * @param {string} verseText - the check's verse
 * @param {object} reference - the check's `{chapter, verse}`
 * @param {string} langId - target language code
 * @returns {{before: Object<string, [number, number]>, after: Object<string, [number, number]>}|null} -
 *   `[included, left out]` by lowercased word, for the words of the verse only; null without counts
 */
export function getEdgeWordsForVerse(edgeWordCounts, verseText, reference, langId) {
  if (!edgeWordCounts?.byVerse || !verseText) {
    return null;
  }

  const words = new Set(getWordList(verseText).map(word => toLowerCaseForLang(word, langId)));
  const own = verseKey(reference);
  const result = { [BEFORE]: {}, [AFTER]: {} };

  for (const [key, events] of Object.entries(edgeWordCounts.byVerse)) {
    if (key === own) {
      continue;
    }

    for (const [side, word, included] of events) {
      if (words.has(word)) {
        const counts = result[side][word] || (result[side][word] = [0, 0]);
        counts[included ? 0 : 1]++;
      }
    }
  }
  return result;
}

const wordsKey = option => JSON.stringify((option?.selections || []).map(({ text, occurrence }) => [text, occurrence]));

/**
 * Selections for verse positions, each word with its occurrence in the verse.
 * @param {number[]} positions
 * @param {string[]} wordList
 * @returns {Array<{text: string, occurrence: number}>}
 */
function selectionsAt(positions, wordList) {
  return positions.map(position => {
    const text = wordList[position];
    let occurrence = 0;

    for (let i = 0; i <= position; i++) {
      occurrence += wordList[i] === text ? 1 : 0;
    }
    return { text, occurrence };
  });
}

/**
 * Adds the edge-word option to a suggestion list: the first option plus the verse word just before
 * or after it, when the translator included that word at that edge at least
 * {@link EDGE_WORD_MIN_RATE} of the {@link EDGE_WORD_MIN_SEEN} or more times it was seen (the higher
 * rate wins; before on a tie). It goes second, never first, unless the second option is a rendering
 * chosen before for this exact GL phrase (`isExactHistoryRendering`), which is too often right to
 * push down. An option with the same words already in the list is not added again.
 * @param {Array<object>} options - the suggestion list, best first
 * @param {object} params
 * @param {string} params.verseText
 * @param {object|null} params.edgeWords - from {@link getEdgeWordsForVerse}
 * @param {string} params.langId - target language code
 * @param {Array<object>} [params.exactHistoryOptions] - options that may carry
 *   `isExactHistoryRendering` (the algorithm's), matched to the list by their words
 * @returns {Array<object>} - a new list with the option added (`isEdgeWordSuggestion`), or `options`
 */
export function addEdgeWordOption(options, {
  verseText, edgeWords, langId, exactHistoryOptions = [],
}) {
  const [first, second] = options || [];

  if (!first || !edgeWords || !verseText) {
    return options;
  }

  const exactWords = new Set([...exactHistoryOptions, ...options]
    .filter(option => option?.isExactHistoryRendering).map(wordsKey));

  if (second && exactWords.has(wordsKey(second))) {
    return options;
  }

  const wordList = getWordList(verseText);
  const positions = selectionRunPositions(first.selections, wordList);

  if (!positions) {
    return options;
  }

  const listed = new Set(options.map(wordsKey));
  const start = positions[0];
  const end = positions[positions.length - 1];
  const candidates = [
    start > 0 && {
      side: BEFORE, word: wordList[start - 1], positions: [start - 1, ...positions],
    },
    end < wordList.length - 1 && {
      side: AFTER, word: wordList[end + 1], positions: [...positions, end + 1],
    },
  ].filter(Boolean).map(candidate => {
    const [included = 0, leftOut = 0] = edgeWords[candidate.side]?.[toLowerCaseForLang(candidate.word, langId)] || [];
    const seen = included + leftOut;
    return {
      ...candidate, rate: seen ? included / seen : 0, seen, selections: selectionsAt(candidate.positions, wordList),
    };
  }).filter(candidate => candidate.seen >= EDGE_WORD_MIN_SEEN && candidate.rate >= EDGE_WORD_MIN_RATE &&
    !listed.has(wordsKey(candidate)));

  if (!candidates.length) {
    return options;
  }

  const best = candidates.reduce((a, b) => (b.rate > a.rate ? b : a));
  const option = {
    selections: best.selections,
    confidence: Math.max(1, Math.min(EDGE_WORD_OPTION_CONFIDENCE, (first.confidence || 0) - 1)),
    isEdgeWordSuggestion: true,
  };

  console.log(`addEdgeWordOption - added "${best.selections.map(({ text, occurrence }) => `${text}:${occurrence}`).join(' ')}" ` +
    `(${best.side} word included ${Math.round(100 * best.rate)}% of ${best.seen} times)`);
  return [first, option, ...options.slice(1)];
}
