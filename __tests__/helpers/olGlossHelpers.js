/**
 * The check's original-language (OL) words for prompt experiments (plans/original-language-history-ai.md,
 * Part 3): Strong's numbers as the lexicons key them, and short English glosses from the
 * unfoldingWord lexicons translationCore downloads (`ugl` for Greek, `uhl` for Hebrew, in
 * `~/translationCore/resources/en/lexicons/<id>/<version>/content/<number>.json`, each
 * `{brief, long}`).
 */
import fs from 'fs';
import os from 'os';
import path from 'path';

/** where translationCore keeps the English lexicons; `LLM_LEXICON_DIR` overrides it */
export const DEFAULT_LEXICON_DIR = path.join(os.homedir(), 'translationCore', 'resources', 'en', 'lexicons');

/**
 * Parses a Strong's number as the OL bibles write it: Hebrew with prefixes (`c:H5945b`, `H0136`),
 * Greek with five digits whose last is a sense digit (`G15770` is G1577).
 * @param {string} [strong]
 * @returns {{testament: string, number: number}|null} - testament 'G' or 'H'; null when not a
 *   Strong's number
 */
export function parseStrong(strong) {
  const match = /^([GH])(\d+)/.exec(String(strong || '').split(':').pop());

  if (!match) {
    return null;
  }

  const [, testament, digits] = match;
  const number = testament === 'G' && digits.length === 5 ? Number(digits.slice(0, 4)) : Number(digits);
  return number ? { testament, number } : null;
}

/**
 * @param {string} [strong]
 * @returns {string} e.g. 'G1577', 'H136'; '' when not a Strong's number
 */
export function formatStrong(strong) {
  const parsed = parseStrong(strong);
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
 * Makes a lookup of a Strong's number's short English gloss (the lexicon entry's `brief`). A Hebrew
 * number with a letter (`H5945b`, "Most High") gets none: `uhl` has entries only for the plain
 * numbers, whose sense can differ (`H5945` is "elevation").
 * @param {string} [lexiconDir] - defaults to `LLM_LEXICON_DIR` or {@link DEFAULT_LEXICON_DIR}
 * @returns {function(string): string} - the gloss, '' when the number or the entry is missing
 */
export function makeGlossLookup(lexiconDir = process.env.LLM_LEXICON_DIR || DEFAULT_LEXICON_DIR) {
  const folders = { G: findContentFolder(path.join(lexiconDir, 'ugl')), H: findContentFolder(path.join(lexiconDir, 'uhl')) };
  const cache = new Map();

  return strong => {
    const parsed = parseStrong(strong);
    const folder = parsed && folders[parsed.testament];

    if (!folder || /^H\d+[a-z]/i.test(String(strong).split(':').pop())) {
      return '';
    }

    const file = path.join(folder, `${parsed.number}.json`);

    if (!cache.has(file)) {
      let brief = '';

      try {
        brief = String(JSON.parse(fs.readFileSync(file, 'utf8')).brief || '').replace(/<[^>]*>/g, '').trim();
      } catch (e) {
        brief = '';
      }
      cache.set(file, brief);
    }
    return cache.get(file);
  };
}

/**
 * The ORIGINAL WORDS line's text: each word's lemma (else its surface form) and Strong's number,
 * with its gloss in quotes when `getGloss` is given and has one, joined by '; '. The language is
 * Greek or Hebrew by the first Strong's number.
 * @param {Array<{word: string, lemma?: string, strong?: string}>} [olWords]
 * @param {function(string): string} [getGloss] - leave out for no glosses
 * @returns {string} e.g. `ORIGINAL WORDS (Greek): ἐκκλησία (G1577) "an assembly, congregation, church"`,
 *   '' when there are no words
 */
export function formatOlWordsLine(olWords, getGloss) {
  const words = (olWords || []).filter(item => item && (item.lemma || item.word));

  if (!words.length) {
    return '';
  }

  const testament = words.map(item => parseStrong(item.strong)?.testament).find(Boolean);
  const language = testament === 'H' ? 'Hebrew' : 'Greek';
  const parts = words.map(item => {
    const strong = formatStrong(item.strong);
    const gloss = getGloss && item.strong ? getGloss(item.strong) : '';
    return [item.lemma || item.word, strong && `(${strong})`, gloss && `"${gloss}"`].filter(Boolean).join(' ');
  });
  return `ORIGINAL WORDS (${language}): ${parts.join('; ')}`;
}
