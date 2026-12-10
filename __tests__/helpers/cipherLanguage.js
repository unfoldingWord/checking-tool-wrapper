/**
 * A letter-substitution cipher that turns a real target language into one no model has seen
 * (plans/cipher-language.md, Section 2). Ported from scripts/cipher-language-prototype.py.
 *
 * - Text is read as NFD, each letter is replaced, and the result is written as NFC. Characters with a
 *   compatibility form (e.g. '…', 'ﬁ', 'ª') are kept, so NFKD lengths, and the edit distances the app
 *   uses (it compares words in NFKD), do not change, and the plain NFC text differs from the ciphered
 *   text only in its letters. (The prototype read NFKD, which also turned '…' into '...'.)
 * - Letters are swapped only within their group: the same script and the same kind (vowels, consonants,
 *   the independent vowels of Indic scripts, Indic vowel signs). Case, accents, digits, spaces and
 *   punctuation are kept, and so are USFM markers (`\p`, `\q1`, `\f*`, `\ts\*`): the app removes them
 *   with `usfmjs.removeMarker`, and a changed marker (`\p` to `\h`) changes what text it removes.
 * - The key covers only the letters in the texts it is made from, so the ciphered text uses the same
 *   letters as the source. It is one cycle per group, so no letter stays the same unless it is alone in
 *   its group. Make one key per source language from all of that language's texts.
 *
 * Unlike the prototype, the Indic vowels are found by their place in the Unicode block (Node has no
 * character names), so vocalic R and L count as vowels, and the key comes from a different random
 * generator: keys from the two do not match.
 */

/**
 * A USFM marker, e.g. `\p`, `\q1`, `\f*`, or `\*`, in a capturing group, so `split` keeps it. Any
 * letters after a backslash count, not only ASCII, so a letter after a backslash is never ciphered into
 * a marker that decoding would then leave alone.
 */
const USFM_MARKER = /(\\[\p{L}\p{M}\p{N}]+\*?|\\\*)/u;

/** the default seed (the plan's date) */
export const DEFAULT_CIPHER_SEED = 20261204;

/** scripts a letter can belong to; any other letter is grouped by its 256-character block */
const SCRIPTS = [
  'Latin', 'Greek', 'Cyrillic', 'Armenian', 'Georgian', 'Hebrew', 'Arabic', 'Syriac', 'Thaana',
  'Devanagari', 'Bengali', 'Gurmukhi', 'Gujarati', 'Oriya', 'Tamil', 'Telugu', 'Kannada', 'Malayalam',
  'Sinhala', 'Thai', 'Lao', 'Tibetan', 'Myanmar', 'Khmer', 'Ethiopic', 'Mongolian', 'Hangul', 'Han',
  'Hiragana', 'Katakana',
].map(name => ({ name, re: new RegExp(`^\\p{Script=${name}}$`, 'u') }));

/** Indic scripts whose blocks follow the ISCII layout, where vowels sit at fixed offsets */
const INDIC_BLOCKS = {
  Devanagari: 0x0900, Bengali: 0x0980, Gurmukhi: 0x0A00, Gujarati: 0x0A80, Oriya: 0x0B00,
  Tamil: 0x0B80, Telugu: 0x0C00, Kannada: 0x0C80, Malayalam: 0x0D00,
};

/** vowels of cased scripts (lowercase, as in NFD: accents are separate marks) */
const CASED_VOWELS = new Set([...'aeiouyæøœəɛɔɪʊı', ...'аеиоуыэюяіїєәөүұ', ...'αεηιουω']);

const CASED = /^[\p{Ll}\p{Lu}]$/u;
const OTHER_LETTER = /^\p{Lo}$/u;
const MARK = /^[\p{Mn}\p{Mc}]$/u;

/**
 * @param {string} ch - one character
 * @returns {string|undefined} the script's name, or 'U+xx00' for the block of one not listed
 */
function scriptOf(ch) {
  const found = SCRIPTS.find(({ re }) => re.test(ch));
  return found ? found.name : `U+${(ch.codePointAt(0) >> 8).toString(16).toUpperCase()}00`;
}

/**
 * Whether an Indic character at this offset in its block is an independent vowel or a vowel sign.
 * Vowel signs leave out the nukta, avagraha, virama and the Telugu and Kannada length marks (0x55,
 * 0x56), which have a non-zero combining class, so swapping them could reorder marks when normalized.
 * @param {number} offset
 * @returns {{vowel: boolean, sign: boolean}}
 */
function indicKind(offset) {
  return {
    vowel: (offset >= 0x04 && offset <= 0x14) || offset === 0x60 || offset === 0x61,
    sign: offset === 0x3A || offset === 0x3B || (offset >= 0x3E && offset <= 0x4C) ||
      offset === 0x4E || offset === 0x4F || offset === 0x57 || offset === 0x62 || offset === 0x63,
  };
}

/**
 * The group a character is swapped within, or null for one that is kept.
 * @param {string} ch - one character, lowercase if the script has case
 * @returns {string|null} e.g. 'Latin:vowel', 'Tamil:sign', 'Arabic:letter'
 */
export function cipherGroup(ch) {
  if (ch.normalize('NFKD') !== ch) { // a compatibility character, e.g. 'ﬁ' or 'ª'
    return null;
  }

  if (CASED.test(ch)) {
    const upper = ch.toUpperCase();

    // only letters whose case changes one-for-one, so case can be kept and undone
    if (ch !== ch.toLowerCase() || [...upper].length !== 1 || upper.toLowerCase() !== ch) {
      return null;
    }

    // a lowercase letter with no capital (e.g. 'ƛ' before Unicode 16) is swapped only with others like
    // it: a capital that became one could not keep its case
    if (upper === ch) {
      return `${scriptOf(ch)}:caseless`;
    }
    return `${scriptOf(ch)}:${CASED_VOWELS.has(ch) ? 'vowel' : 'consonant'}`;
  }

  const isLetter = OTHER_LETTER.test(ch);

  if (!isLetter && !MARK.test(ch)) {
    return null;
  }

  const script = scriptOf(ch);
  const blockStart = INDIC_BLOCKS[script];

  if (blockStart === undefined) {
    return isLetter ? `${script}:letter` : null;
  }

  const kind = indicKind(ch.codePointAt(0) - blockStart);

  if (isLetter) {
    return `${script}:${kind.vowel ? 'vowel' : 'consonant'}`;
  }
  return kind.sign ? `${script}:sign` : null;
}

/**
 * A small seeded random number generator (mulberry32).
 * @param {number} seed
 * @returns {function(): number} numbers in [0, 1)
 */
function seededRandom(seed) {
  let a = seed >>> 0;

  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Makes a key from the letters in the texts.
 * @param {string[]} texts - all target-language text of one source language
 * @param {number} [seed]
 * @returns {Object<string, string>} each letter (lowercase, NFD) to the letter that replaces it
 */
export function makeCipherKey(texts, seed = DEFAULT_CIPHER_SEED) {
  const letters = new Set();

  for (const text of texts) {
    for (const ch of text.split(USFM_MARKER).filter((part, i) => i % 2 === 0).join(' ').normalize('NFD')) {
      letters.add(ch.toLowerCase().length === ch.length ? ch.toLowerCase() : ch);
    }
  }

  const groups = {};

  for (const ch of [...letters].sort()) {
    const group = cipherGroup(ch);

    if (group) {
      (groups[group] = groups[group] || []).push(ch);
    }
  }

  const random = seededRandom(seed);
  const key = {};

  for (const group of Object.keys(groups).sort()) {
    const list = groups[group];

    for (let i = list.length - 1; i > 0; i--) { // Fisher-Yates
      const j = Math.floor(random() * (i + 1));
      [list[i], list[j]] = [list[j], list[i]];
    }
    list.forEach((ch, i) => {
      key[ch] = list[(i + 1) % list.length]; // one cycle, so no letter maps to itself
    });
  }
  return key;
}

/**
 * Applies a key to a text.
 * @param {string} text
 * @param {Object<string, string>} key
 * @returns {string} NFC
 */
function substitute(text, key) {
  return text.split(USFM_MARKER).map((part, i) => (i % 2 ? part : substituteLetters(part, key)))
    .join('').normalize('NFC');
}

/**
 * Applies a key to text with no USFM markers.
 * @param {string} text
 * @param {Object<string, string>} key
 * @returns {string} NFD
 */
function substituteLetters(text, key) {
  let out = '';

  for (const ch of text.normalize('NFD')) {
    const lower = ch.toLowerCase();
    const to = lower.length === ch.length ? key[lower] : undefined;

    if (to === undefined) {
      out += ch;
    } else {
      out += ch === lower ? to : to.toUpperCase();
    }
  }
  return out;
}

/**
 * A cipher from a key, which can be saved as JSON and loaded later to decode answers.
 * @param {Object<string, string>} key - from makeCipherKey
 * @returns {{key: Object<string, string>, encode: function(string): string, decode: function(string): string}}
 *   decode(encode(t)) is t in NFC
 */
export function cipherFromKey(key) {
  const inverse = {};

  for (const [from, to] of Object.entries(key)) {
    if (inverse[to] !== undefined) {
      throw new Error(`cipher key maps two letters to '${to}'`);
    }
    inverse[to] = from;
  }
  return {
    key,
    encode: text => substitute(text, key),
    decode: text => substitute(text, inverse),
  };
}

/**
 * Makes a cipher from the letters in the texts.
 * @param {string[]} texts - all target-language text of one source language
 * @param {number} [seed]
 * @returns {{key: Object<string, string>, encode: function(string): string, decode: function(string): string}}
 */
export function makeCipher(texts, seed = DEFAULT_CIPHER_SEED) {
  return cipherFromKey(makeCipherKey(texts, seed));
}

/**
 * The source languages of the plan (Section 1): the R0v8 test projects of each language (neither R0v8
 * nor R0v6, the 1.7B release, trained on them), the private-use code the ciphered and code-only versions
 * get, and how many checks to sample (0 for all). Tajik (`tg_ult_3jn`, 11 checks) is left out: too few.
 */
export const CIPHER_SOURCES = {
  'ta': {
    code: 'qaa', sample: 1000,
    projects: ['ta_irv_1co', 'ta_irv_act', 'ta_irv_heb', 'ta_irv_jhn', 'ta_irv_luk'],
  },
  'ar': {
    code: 'qab', sample: 1000, projects: ['ar_avd_luk', 'ar_avd_1sa'],
  },
  'ne': {
    code: 'qac', sample: 0, projects: ['ne_glt_2co', 'ne_glt_tit'],
  },
  'en': {
    code: 'qad', sample: 0, projects: ['en_ult_tit'],
  },
  'vi': {
    code: 'qae', sample: 0, projects: ['vi_glt_rut'],
  },
  'bn': {
    code: 'qaf', sample: 0, projects: ['bn_glt_eph'],
  },
  'es-419': {
    code: 'qag', sample: 0, projects: ['es-419_est_rut'],
  },
};

/**
 * Every target-language text of a case: the verse, the expected answers, the saved selections and the
 * history renderings. The gateway phrases (history keys, `glPhrase`) and `olWords` are not.
 * @param {object} testCase
 * @returns {string[]}
 */
export function caseTargetTexts(testCase) {
  return [
    testCase.verse,
    ...(testCase.expected || []),
    ...(testCase.selections || []).map(selection => selection.text),
    ...Object.values(testCase.history || {}).flatMap(renderings => Object.keys(renderings)),
  ].filter(text => typeof text === 'string');
}

/**
 * A copy of a case with every target-language text (see {@link caseTargetTexts}) changed by `change`.
 * History renderings that become the same text are counted together.
 * @param {object} testCase
 * @param {function(string): string} change - e.g. a cipher's `encode`, or NFC normalization
 * @param {string} [targetLang] - the new `targetLang` (default unchanged)
 * @returns {object}
 */
export function mapCaseTargetText(testCase, change, targetLang = testCase.targetLang) {
  const history = {};

  for (const [glKey, renderings] of Object.entries(testCase.history || {})) {
    history[glKey] = {};

    for (const [rendering, count] of Object.entries(renderings)) {
      const changed = change(rendering);
      history[glKey][changed] = (history[glKey][changed] || 0) + count;
    }
  }
  return {
    ...testCase,
    targetLang,
    verse: typeof testCase.verse === 'string' ? change(testCase.verse) : testCase.verse,
    expected: (testCase.expected || []).map(change),
    selections: (testCase.selections || []).map(selection => ({ ...selection, text: change(selection.text) })),
    history,
  };
}
