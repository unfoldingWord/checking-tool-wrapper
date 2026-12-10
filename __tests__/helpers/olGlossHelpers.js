/**
 * The check's original-language (OL) words for prompt experiments (plans/original-language-history-ai.md,
 * Part 3): Strong's numbers as the lexicons key them, and short English glosses from the
 * unfoldingWord lexicons translationCore downloads (`ugl` for Greek, `uhl` for Hebrew, in
 * `~/translationCore/resources/en/lexicons/<id>/<version>/content/<number>.json`, each
 * `{brief, long}`; newer versions add `brief_modern`, `brief` in plain modern English).
 */
import fs from 'fs';
import os from 'os';
import path from 'path';
import { formatOriginalWordsLine, parseStrongNumber } from '../../src/utils/checkingSuggestionsUtils';

/** where translationCore keeps the English lexicons; `LLM_LEXICON_DIR` overrides it */
export const DEFAULT_LEXICON_DIR = path.join(os.homedir(), 'translationCore', 'resources', 'en', 'lexicons');

/**
 * Parses a Strong's number (`parseStrongNumber` in the app).
 * @param {string} [strong]
 * @returns {{testament: string, number: number}|null}
 */
export function parseStrong(strong) {
  const parsed = parseStrongNumber(strong);
  return parsed ? { testament: parsed.testament, number: parsed.number } : null;
}

/**
 * @param {string} [strong]
 * @returns {string} e.g. 'G1577', 'H136'; '' when not a Strong's number
 */
export function formatStrong(strong) {
  const parsed = parseStrongNumber(strong);
  return parsed ? `${parsed.testament}${parsed.number}` : '';
}

/**
 * @param {string} folder - a lexicon folder, e.g. `<lexicons>/ugl`
 * @returns {string|null} its `content` folder in the last version folder by name, null when missing
 */
function findContentFolder(folder) {
  if (!fs.existsSync(folder)) {
    return null;
  }

  const versions = fs.readdirSync(folder).filter(name => fs.existsSync(path.join(folder, name, 'content'))).sort();
  return versions.length ? path.join(folder, versions[versions.length - 1], 'content') : null;
}

/**
 * Makes a lookup of a Strong's number's short English gloss (the lexicon entry's `brief_modern`, else its
 * `brief`, as the app reads it in `getOlLexiconGloss`). A Hebrew
 * number with a letter (`H5945b`, "Most High") gets none: `uhl` has entries only for the plain
 * numbers, whose sense can differ (`H5945` is "elevation").
 * @param {string} [lexiconDir] - defaults to `LLM_LEXICON_DIR` or {@link DEFAULT_LEXICON_DIR}
 * @returns {function(string): string} - the gloss, '' when the number or the entry is missing
 */
export function makeGlossLookup(lexiconDir = process.env.LLM_LEXICON_DIR || DEFAULT_LEXICON_DIR) {
  const folders = { G: findContentFolder(path.join(lexiconDir, 'ugl')), H: findContentFolder(path.join(lexiconDir, 'uhl')) };
  const cache = new Map();

  return strong => {
    const parsed = parseStrongNumber(strong);
    const folder = parsed && folders[parsed.testament];

    if (!folder || parsed.lettered) {
      return '';
    }

    const file = path.join(folder, `${parsed.number}.json`);

    if (!cache.has(file)) {
      let brief = '';

      try {
        const entry = JSON.parse(fs.readFileSync(file, 'utf8'));
        brief = String(entry.brief_modern || entry.brief || '').replace(/<[^>]*>/g, '').trim();
      } catch (e) {
        brief = '';
      }
      cache.set(file, brief);
    }
    return cache.get(file);
  };
}

/**
 * The ORIGINAL WORDS line's text, as the app writes it (`formatOriginalWordsLine`): without
 * `getGloss` the glosses are left out (OL1); with it a word keeps its own `gloss`, else gets
 * `getGloss(strong)` (OL2).
 * @param {Array<{word: string, lemma?: string, strong?: string, gloss?: string}>} [olWords]
 * @param {function(string): string} [getGloss] - leave out for no glosses
 * @returns {string} e.g. `ORIGINAL WORDS (Greek): ἐκκλησία (G1577) "an assembly, congregation, church"`,
 *   '' when there are no words
 */
export function formatOlWordsLine(olWords, getGloss) {
  return formatOriginalWordsLine((olWords || []).map(item => item && { ...item, gloss: getGloss ? (item.gloss ?? (item.strong ? getGloss(item.strong) : '')) : '' }));
}

let defaultLookup = null;

/**
 * A case's OL words with their glosses, as `Container.js` sends them (`getCheckOlWordsWithGlosses`),
 * from the lexicons in `LLM_LEXICON_DIR` or translationCore's resources.
 * @param {Array<object>} [olWords] - a case's `olWords`
 * @returns {Array<{word: string, lemma: string, strong: string, gloss: string}>|undefined}
 */
export function addGlosses(olWords) {
  if (!olWords?.length) {
    return olWords;
  }
  defaultLookup = defaultLookup || makeGlossLookup();
  return olWords.map(({
    word, lemma, strong, gloss,
  }) => ({
    word, lemma, strong, gloss: gloss ?? defaultLookup(strong),
  }));
}
