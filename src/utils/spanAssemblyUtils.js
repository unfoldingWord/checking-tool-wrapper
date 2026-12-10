/**
 * Span assembly for translationNotes suggestions (plans/translation-notes-suggestions.md, Step 4c).
 *
 * A translationNotes quote is usually several original-language words. The translationWords history
 * gives renderings for some of them (the quote's "parts"). This finds each part's renderings in the
 * target verse and joins the nearest placements into one suggestion that runs from the first part
 * to the last, with the verse words between them, since a translator's rendering of a phrase holds
 * words no single part covers (e.g. `với hy vọng chắc chắn về sự sống đời đời` for
 * `ἐπ’ ἐλπίδι ζωῆς αἰωνίου`, where the parts give `hy vọng`, `sự sống` and `đời đời`).
 *
 * The confidences here are provisional: they are to be fitted on the translationNotes case files.
 */
import {
  getWordList, normalizeForCompare, splitIntoWords, wordSimilarity,
} from './checkingSuggestionsUtils';

/** most parts placed (the search tries every combination of their placements); the most chosen are kept */
export const MAX_SPAN_PARTS = 6;
/** most placements of one part tried, best first */
const MAX_PLACEMENTS_PER_PART = 4;
/** most renderings of one part searched, most chosen first */
const MAX_RENDERINGS_PER_PART = 8;
/** default for `maxGapWords`: verse words between the parts allowed, at least */
export const SPAN_MIN_GAP_WORDS = 3;
/** the most a span suggestion's confidence can be (it is provisional, see the file header) */
export const SPAN_MAX_CONFIDENCE = 80;

/**
 * @typedef {object} SpanPart
 * @property {Object<string, number>} renderings - `{ rendering: count }` for this part of the quote
 * @property {number} [quoteIndex] - where the part's first word is in the quote
 * @property {number} [wordCount=1] - how many quote words the part covers
 */

/**
 * Builds span suggestions for a quote from the renderings of its parts.
 * @param {string} verseText - the target verse
 * @param {Array<SpanPart>} parts - the quote's parts that have renderings, for different quote words
 * @param {string} targetLangId - for comparing words
 * @param {object} [options]
 * @param {number} [options.quoteWordCount] - original-language words in the quote, for the
 *   coverage in the confidence and the gap allowed (default: the parts' words)
 * @param {number} [options.maxGapWords] - verse words between parts allowed (default: the larger
 *   of `SPAN_MIN_GAP_WORDS` and `quoteWordCount`)
 * @param {boolean} [options.withPartsOnly=true] - also return the parts' words without the words
 *   between them, as another option, when they differ from the span
 * @param {Array<boolean>} [options.quoteWordsRendered] - for each quote word, whether it usually has
 *   target words (false e.g. for the Greek article). When given, quote words outside the parts are
 *   added as verse words on the same side of the span (`isExtendedSpan`), first, and the span as it
 *   is follows: quote words before the first part become words before the span, in the parts' order
 *   in the verse (after it when the verse has the parts the other way round)
 * @returns {Array<{selections: Array<{text: string, occurrence: number}>, confidence: number,
 *   isSpanSuggestion: boolean, spanParts: number, spanGapWords: number}>} - best first; `[]` when
 *   fewer than two parts are found in the verse close enough together
 */
export function assembleSpanOptions(verseText, parts, targetLangId, options = {}) {
  const wordList = getWordList(verseText || '');
  const normalized = wordList.map(word => normalizeForCompare(word, targetLangId));
  const partWords = (parts || []).reduce((sum, part) => sum + (part.wordCount || 1), 0);
  const quoteWordCount = options.quoteWordCount || partWords;
  const maxGapWords = options.maxGapWords ?? Math.max(SPAN_MIN_GAP_WORDS, quoteWordCount);
  const withPartsOnly = options.withPartsOnly !== false;

  const totalCount = part => Object.values(part.renderings || {}).reduce((sum, count) => sum + count, 0);
  const placed = [...(parts || [])]
    .sort((a, b) => totalCount(b) - totalCount(a))
    .slice(0, MAX_SPAN_PARTS)
    .map(part => ({ part, placements: findPlacements(part.renderings, normalized, targetLangId) }))
    .filter(({ placements }) => placements.length);

  if (placed.length < 2) {
    return [];
  }

  const best = chooseSpan(placed, maxGapWords);

  if (!best) {
    return [];
  }

  const covered = new Set(best.placements.flatMap(({ start, end }) => range(start, end)));
  const gapWords = best.end - best.start + 1 - covered.size;
  const coveredQuoteWords = best.items.reduce((sum, { part }) => sum + (part.wordCount || 1), 0);
  const coverage = Math.min(1, coveredQuoteWords / quoteWordCount);
  const confidence = clamp(Math.round(SPAN_MAX_CONFIDENCE * coverage) - 5 * gapWords, 1, SPAN_MAX_CONFIDENCE);
  const toSelections = indexes => indexes.map(index => ({
    text: wordList[index],
    occurrence: wordList.slice(0, index + 1).filter(word => word === wordList[index]).length,
  }));
  const result = [];
  const extended = extendSpan(best, options.quoteWordsRendered, wordList.length);

  if (extended) {
    result.push({
      selections: toSelections(range(extended.start, extended.end)),
      confidence,
      isSpanSuggestion: true,
      isExtendedSpan: true,
      spanParts: best.items.length,
      spanGapWords: gapWords,
    });
  }
  result.push({
    selections: toSelections(range(best.start, best.end)),
    confidence: extended ? clamp(confidence - 3, 1, SPAN_MAX_CONFIDENCE) : confidence,
    isSpanSuggestion: true,
    spanParts: best.items.length,
    spanGapWords: gapWords,
  });

  if (withPartsOnly && gapWords > 0) {
    result.push({
      selections: toSelections([...covered].sort((a, b) => a - b)),
      confidence: clamp(confidence - 10, 1, SPAN_MAX_CONFIDENCE),
      isSpanSuggestion: true,
      spanParts: best.items.length,
      spanGapWords: 0,
    });
  }
  return result;
}

/**
 * The span with a verse word added for each rendered quote word outside the parts, on the same side.
 * @param {{items: Array, start: number, end: number}} best - from {@link chooseSpan}
 * @param {Array<boolean>|undefined} quoteWordsRendered
 * @param {number} verseLength - words in the verse
 * @returns {{start: number, end: number}|null} - null when nothing is added
 */
function extendSpan(best, quoteWordsRendered, verseLength) {
  if (!Array.isArray(quoteWordsRendered) || best.items.some(({ part }) => typeof part.quoteIndex !== 'number')) {
    return null;
  }

  const firstQuote = Math.min(...best.items.map(({ part }) => part.quoteIndex));
  const lastQuote = Math.max(...best.items.map(({ part }) => part.quoteIndex + (part.wordCount || 1) - 1));
  const before = quoteWordsRendered.filter((rendered, index) => rendered && index < firstQuote).length;
  const after = quoteWordsRendered.filter((rendered, index) => rendered && index > lastQuote).length;
  // the part first in the quote: is it first in the verse too?
  const firstPart = best.items.find(({ part }) => part.quoteIndex === firstQuote);
  const sameOrder = firstPart.placement.start === best.start;
  const left = sameOrder ? before : after;
  const right = sameOrder ? after : before;
  const start = Math.max(0, best.start - left);
  const end = Math.min(verseLength - 1, best.end + right);
  return start !== best.start || end !== best.end ? { start, end } : null;
}

/**
 * Where a part's renderings are in the verse: each rendering's words in a row, compared exactly
 * (after `normalizeForCompare`), else by `wordSimilarity` when no rendering of the part is found
 * exactly (inflected forms).
 * @param {Object<string, number>} renderings
 * @param {Array<string>} normalized - the verse words, normalized
 * @param {string} targetLangId
 * @returns {Array<{start: number, end: number, count: number}>} - most chosen first, then verse order;
 *   at most `MAX_PLACEMENTS_PER_PART`, no two at the same place
 */
function findPlacements(renderings, normalized, targetLangId) {
  const list = Object.entries(renderings || {})
    .filter(([rendering, count]) => rendering && count > 0)
    .sort((a, b) => b[1] - a[1])
    .slice(0, MAX_RENDERINGS_PER_PART)
    .map(([rendering, count]) => ({ words: splitIntoWords(rendering).map(word => normalizeForCompare(word, targetLangId)), count }))
    .filter(({ words }) => words.length);

  const search = same => {
    const found = [];

    for (const { words, count } of list) {
      for (let start = 0; start + words.length <= normalized.length; start++) {
        if (words.every((word, i) => same(word, normalized[start + i]))) {
          found.push({
            start, end: start + words.length - 1, count,
          });
        }
      }
    }
    return found;
  };

  let found = search((a, b) => a === b);

  if (!found.length) {
    found = search((a, b) => a === b || wordSimilarity(a, b) > 0);
  }

  const seen = new Set();
  return found.filter(({ start, end }) => {
    const key = `${start}-${end}`;

    if (seen.has(key)) {
      return false;
    }
    seen.add(key);
    return true;
  }).slice(0, MAX_PLACEMENTS_PER_PART);
}

/**
 * Picks one placement for as many parts as possible within the gap allowed: most parts, then the
 * shortest span, then the most chosen renderings.
 * @param {Array<{part: SpanPart, placements: Array}>} placed
 * @param {number} maxGapWords
 * @returns {{items: Array, placements: Array, start: number, end: number}|null} - null when no two
 *   parts fit
 */
function chooseSpan(placed, maxGapWords) {
  let best = null;

  const consider = items => {
    if (items.length < 2) {
      return;
    }

    const placements = items.map(item => item.placement);
    const start = Math.min(...placements.map(p => p.start));
    const end = Math.max(...placements.map(p => p.end));
    const covered = new Set(placements.flatMap(p => range(p.start, p.end))).size;

    if (end - start + 1 - covered > maxGapWords) {
      return;
    }

    const score = [items.length, -(end - start), placements.reduce((sum, p) => sum + p.count, 0)];

    if (!best || compareScores(score, best.score) > 0) {
      best = {
        items, placements, start, end, score,
      };
    }
  };

  // each part: one of its placements, or left out
  const walk = (index, items) => {
    if (index === placed.length) {
      consider(items);
      return;
    }
    walk(index + 1, items);

    for (const placement of placed[index].placements) {
      walk(index + 1, [...items, { part: placed[index].part, placement }]);
    }
  };
  walk(0, []);
  return best;
}

function compareScores(a, b) {
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) {
      return a[i] - b[i];
    }
  }
  return 0;
}

function range(start, end) {
  return Array.from({ length: end - start + 1 }, (_, i) => start + i);
}

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}
