/**
 * Word alignment history keyed by the original-language quote (plans/translation-notes-suggestions.md,
 * Step 3): for a translationNotes quote, the target words the translators aligned to the same run of
 * original-language lemmas in other verses, from every aligned verse (not only checked ones).
 *
 * Alignment history is a suggestion source only when the user turns on "Use word alignments", and many
 * languages have no aligned books, so callers keep it apart from the selection history and must work
 * without it.
 *
 * Not exported from `src/index.js` yet: the training data builder uses it to measure the source first.
 */
import { NT_ORIG_LANG, OT_ORIG_LANG } from '../common/constants';
import { isNT } from '../common/booksOfTheBible';
import { getAlignedTargetWords } from './alignmentHistoryUtils';
import { getSelectionHistoryKey, normalizeForCompare } from './checkingSuggestionsUtils';
import { getOlVerseWords } from './originalLanguageUtils';

/** longest run of original-language words indexed (a longer quote has no whole-quote match) */
export const MAX_QUOTE_RUN = 10;
/** most verses read for one run of lemmas (common single words occur in thousands of verses) */
export const MAX_HITS_PER_RUN = 300;
/** most renderings kept for one part of a quote, the most aligned first */
export const MAX_PART_RENDERINGS = 10;

/**
 * One aligned verse, as indexed.
 * @typedef {object} AlignedVerse
 * @property {string} projectName
 * @property {string} bookId
 * @property {number|string} chapter
 * @property {number|string} verse
 * @property {string} verseText - the target verse text
 * @property {Array<{topWords: Array, bottomWords: Array}>} alignments - the verse's alignments
 * @property {Array<{text: string, occurrence: number, lemma: string}>} olWords - the verse's
 *   original-language words in order, each with its occurrence in the verse
 */

/**
 * An aligned verse ready for {@link buildAlignmentQuoteIndex}: its original-language words in order,
 * each with its occurrence (counted as the alignments count it) and lemma.
 * @param {object} verse - `{projectName, bookId, chapter, verse, verseText, alignments}`
 * @param {Array<object>} olVerseObjects - the verse in the original-language bible
 * @returns {AlignedVerse|null} - null when the verse has no original-language words or alignments
 */
export function toAlignedVerse(verse, olVerseObjects) {
  const words = getOlVerseWords(olVerseObjects);

  if (!words.length || !Array.isArray(verse?.alignments) || !verse.alignments.length || !verse.verseText) {
    return null;
  }

  const origLangId = isNT(verse.bookId) ? NT_ORIG_LANG : OT_ORIG_LANG;
  const counts = {};
  const olWords = words.map(word => {
    const key = normalizeForCompare(word.text, origLangId);
    counts[key] = (counts[key] || 0) + 1;
    return {
      text: word.text, occurrence: counts[key], lemma: getLemmaKey(word.lemma),
    };
  });
  return { ...verse, olWords };
}

/**
 * A lemma as the index keys it (NFC: the same lemma can come in different Unicode forms).
 * @param {string} lemma
 * @returns {string}
 */
export function getLemmaKey(lemma) {
  return (lemma || '').normalize('NFC');
}

/**
 * Indexes every run of up to `maxRun` consecutive original-language words of the verses by their lemmas.
 * @param {Array<AlignedVerse>} verses
 * @param {object} [options]
 * @param {number} [options.maxRun=MAX_QUOTE_RUN]
 * @returns {{verses: Array<AlignedVerse>, runs: Map<string, Array<{verseIndex: number, start: number}>>,
 *   renderings: Map<string, (string|null)>}} - `runs` by the lemmas joined with spaces; `renderings` caches
 *   the aligned target words of each run found
 */
export function buildAlignmentQuoteIndex(verses, { maxRun = MAX_QUOTE_RUN } = {}) {
  const runs = new Map();

  verses.forEach((verse, verseIndex) => {
    const lemmas = verse.olWords.map(word => word.lemma);

    for (let start = 0; start < lemmas.length; start++) {
      let key = '';

      for (let length = 1; length <= maxRun && start + length <= lemmas.length; length++) {
        const lemma = lemmas[start + length - 1];

        if (!lemma) {
          break;
        }
        key = length === 1 ? lemma : `${key} ${lemma}`;
        let list = runs.get(key);

        if (!list) {
          list = [];
          runs.set(key, list);
        }
        list.push({ verseIndex, start });
      }
    }
  });
  return {
    verses, runs, renderings: new Map(),
  };
}

/**
 * The aligned target words of a run of original-language words in an indexed verse, lowercased as a
 * history rendering; null when the run is not aligned, or is aligned together with other original
 * words (`getAlignedTargetWords`).
 * @param {object} index - from {@link buildAlignmentQuoteIndex}
 * @param {{verseIndex: number, start: number}} hit
 * @param {number} length - number of words in the run
 * @param {string} targetLang
 * @returns {string|null}
 */
export function getRunRendering(index, hit, length, targetLang) {
  const cacheKey = `${hit.verseIndex}:${hit.start}:${length}`;

  if (index.renderings.has(cacheKey)) {
    return index.renderings.get(cacheKey);
  }

  const verse = index.verses[hit.verseIndex];
  const words = verse.olWords.slice(hit.start, hit.start + length);
  const contextId = {
    reference: {
      bookId: verse.bookId, chapter: verse.chapter, verse: verse.verse,
    },
    quote: words.map(word => ({ word: word.text, occurrence: word.occurrence })),
  };
  const answer = getAlignedTargetWords(contextId, verse.verseText, verse.alignments, targetLang);
  const rendering = answer ? getSelectionHistoryKey(answer.words, targetLang) : null;
  index.renderings.set(cacheKey, rendering);
  return rendering;
}

/**
 * The alignment history of a quote: how the translators rendered the same run of lemmas in other
 * verses. The whole quote is looked up as one run; each part is the longest run starting at a quote
 * word (shorter than the whole quote) that has a rendering, leaving out parts inside another part.
 * @param {object} index - from {@link buildAlignmentQuoteIndex}
 * @param {Array<string>} quoteLemmas - the quote's lemmas in quote order (an empty lemma breaks runs)
 * @param {object} options
 * @param {string} options.targetLang
 * @param {function(AlignedVerse): boolean} options.isExcluded - leaves a verse out (the check's own
 *   verse: its alignment is the answer)
 * @param {function(AlignedVerse): string} options.sourceOf - `'same'` or `'otherBooks'` for a verse
 * @param {number} [options.maxHits=MAX_HITS_PER_RUN]
 * @param {number} [options.maxPartRenderings=MAX_PART_RENDERINGS]
 * @returns {{whole: {same: Object<string, number>, otherBooks: Object<string, number>},
 *   parts: Array<{lemmas: Array<string>, quoteIndex: number, same: Object<string, number>,
 *   otherBooks: Object<string, number>}>}} - renderings with how many verses have them; `parts` in
 *   quote order, the same shape as the translationWords parts
 */
export function getAlignmentQuoteHistory(index, quoteLemmas, {
  targetLang, isExcluded, sourceOf, maxHits = MAX_HITS_PER_RUN, maxPartRenderings = MAX_PART_RENDERINGS,
}) {
  const lemmas = (quoteLemmas || []).map(getLemmaKey);
  const count = lemmas.length;
  const tallyRun = (start, length) => tallyRenderings(index, lemmas.slice(start, start + length), {
    targetLang, isExcluded, sourceOf, maxHits,
  });
  const empty = { same: {}, otherBooks: {} };
  const whole = count && lemmas.every(Boolean) ? tallyRun(0, count) || empty : empty;
  const found = [];

  for (let start = 0; start < count; start++) {
    const longest = Math.min(count - start, count - 1, MAX_QUOTE_RUN);

    for (let length = longest; length >= 1; length--) {
      if (lemmas.slice(start, start + length).some(lemma => !lemma)) {
        continue;
      }

      const tally = tallyRun(start, length);

      if (tally) {
        found.push({
          start, length, ...tally,
        });
        break;
      }
    }
  }

  const parts = found
    .filter(part => !found.some(other => other !== part && other.start <= part.start &&
      other.start + other.length >= part.start + part.length && other.length > part.length))
    .map(part => ({
      lemmas: lemmas.slice(part.start, part.start + part.length),
      quoteIndex: part.start,
      same: topRenderings(part.same, maxPartRenderings),
      otherBooks: topRenderings(part.otherBooks, maxPartRenderings),
    }));
  return { whole, parts };
}

/**
 * The renderings of a run of lemmas in the indexed verses, by source.
 * @returns {{same: object, otherBooks: object}|null} - null when no verse has a rendering
 */
function tallyRenderings(index, lemmas, {
  targetLang, isExcluded, sourceOf, maxHits,
}) {
  const hits = index.runs.get(lemmas.join(' '));

  if (!hits?.length) {
    return null;
  }

  const tally = { same: {}, otherBooks: {} };
  let found = 0;
  let read = 0;

  for (const hit of hits) {
    const verse = index.verses[hit.verseIndex];

    if (isExcluded(verse)) {
      continue;
    }

    if (++read > maxHits) {
      break;
    }

    const rendering = getRunRendering(index, hit, lemmas.length, targetLang);

    if (rendering) {
      const source = tally[sourceOf(verse)] || tally.otherBooks;
      source[rendering] = (source[rendering] || 0) + 1;
      found++;
    }
  }
  return found ? tally : null;
}

/** the `max` most counted renderings of a tally */
function topRenderings(tally, max) {
  return Object.fromEntries(Object.entries(tally).sort((a, b) => b[1] - a[1]).slice(0, max));
}

/**
 * How much the algorithm's confidence is scaled for a translationNotes answer, by where its rendering
 * comes from and whether it has fewer words than the GL phrase (plans/translation-notes-suggestions.md,
 * Step 3, calibration). Fitted on the Vietnamese tN cases of 1 Corinthians and Hebrews (factor = right
 * answers / sum of confidences, for confidences of 60 or more), rounded, and checked on Luke, Ruth and
 * Titus: answers from alignment history alone were right far less often than their confidence said,
 * mostly because the translator's answer had a small word more (e.g. "là sự chết" for "sự chết").
 */
export const QUOTE_CONFIDENCE_FACTORS = {
  selection: { full: 1, short: 0.8 },
  alignment: { full: 0.8, short: 0.4 },
};

/**
 * Scales the algorithm's confidences for a translationNotes check with {@link QUOTE_CONFIDENCE_FACTORS}:
 * a rendering that is not in the selection history (so it came from alignment history) and a rendering
 * with fewer words than the GL phrase get lower confidences. Span options (`isSpanSuggestion`) keep
 * theirs, which are capped already. The options are returned best first.
 * @param {Array<{selections: Array<{text: string}>, confidence: number}>} options - the algorithm's options
 * @param {object} details
 * @param {string} details.glPhrase - the check's GL phrase
 * @param {Object<string, Object<string, number>>} details.selectionHistory - the history without the
 *   alignment history (`{ glKey: { rendering: count } }`)
 * @param {string} details.targetLang
 * @returns {Array<object>} - new option objects; `[]` for none
 */
export function calibrateQuoteConfidences(options, {
  glPhrase, selectionHistory, targetLang,
}) {
  const selected = new Set();

  for (const tally of Object.values(selectionHistory || {})) {
    for (const rendering of Object.keys(tally || {})) {
      selected.add(getSelectionHistoryKey(rendering, targetLang));
    }
  }

  const glWords = (glPhrase || '').split(/\s+/).filter(Boolean).length;
  return (options || []).map(option => {
    if (option.isSpanSuggestion) {
      return option;
    }

    const words = (option.selections || []).map(selection => selection.text);
    const source = selected.has(getSelectionHistoryKey(words.join(' '), targetLang)) ? 'selection' : 'alignment';
    const factor = QUOTE_CONFIDENCE_FACTORS[source][words.length < glWords ? 'short' : 'full'];
    return factor === 1 ? option : { ...option, confidence: Math.round(option.confidence * factor) };
  }).sort((a, b) => b.confidence - a.confidence);
}
