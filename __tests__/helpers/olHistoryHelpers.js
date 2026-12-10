/**
 * Helpers for Step 1 of plans/original-language-history.md: original-language (OL) words in the
 * case files, and OL-keyed histories built from them.
 *
 * The case files keep only each case's `olWords` (the quote's words with lemma, Strong's number and
 * morphology). The OL history of a case is built when needed from the cases before it in the same
 * group of the same file ({@link buildOlHistories}), as the GL `history` was built from the checks
 * before it. That avoids a second copy of every history in the files.
 *
 * Node's `fs` is used because `fs-extra` is mocked globally.
 */
import fs from 'fs';
import path from 'path';
import {
  getOrigLangId, getOlKeys, getQuoteOlWords,
} from '../../src/utils/originalLanguageUtils';
import {
  cleanGlQuote, getSelectionHistoryKey, isGlBookAligned,
} from '../../src/utils/checkingSuggestionsUtils';
import { bibleIdSort, getAlignedTextFromBible } from '../../src/helpers/gatewayLanguageHelpers';
import { isNT } from '../../src/common/booksOfTheBible';

/** the OL bibles read from `<translationCore>/resources/<lang>/bibles/<id>/` */
export const OL_BIBLES = { 'el-x-koine': 'ugnt', 'hbo': 'uhb' };
export const OL_BIBLE_OWNER = 'unfoldingWord';

/**
 * Loads books of the newest unfoldingWord OL bible, caching them.
 * @param {string} tcHome - translationCore folder
 * @returns {{getBook: function(string): (object|null), versionOf: function(string): (string|null)}} -
 *   `getBook(bookId)` gives `{ chapter: { verse: { verseObjects } } }`, null when the book is missing
 */
export function makeOlBibleLoader(tcHome) {
  const books = {};
  const versions = {};

  const versionOf = bookId => {
    const langId = getOrigLangId(bookId);

    if (!(langId in versions)) {
      const folder = path.join(tcHome, 'resources', langId, 'bibles', OL_BIBLES[langId]);
      versions[langId] = getNewestOwnerVersion(folder, OL_BIBLE_OWNER);
    }
    return versions[langId] ? `${OL_BIBLES[langId]}/${versions[langId]}` : null;
  };

  const getBook = bookId => {
    if (!(bookId in books)) {
      const version = versionOf(bookId);
      const folder = version && path.join(tcHome, 'resources', getOrigLangId(bookId), 'bibles', version, bookId);
      books[bookId] = folder && fs.existsSync(folder) ? readBookFolder(folder) : null;
    }
    return books[bookId];
  };
  return { getBook, versionOf };
}

/**
 * The newest `v<version>_<owner>` folder name in a folder.
 * @param {string} folder
 * @param {string} owner
 * @returns {string|null}
 */
export function getNewestOwnerVersion(folder, owner) {
  if (!fs.existsSync(folder)) {
    return null;
  }

  const suffix = `_${owner}`;
  const numbers = name => name.slice(1, -suffix.length).split('.').map(Number);
  const versions = fs.readdirSync(folder)
    .filter(name => name.endsWith(suffix) && /^v[\d.]+$/.test(name.slice(0, -suffix.length)))
    .sort((a, b) => {
      const pa = numbers(a);
      const pb = numbers(b);

      for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
        if ((pa[i] || 0) !== (pb[i] || 0)) {
          return (pa[i] || 0) - (pb[i] || 0);
        }
      }
      return 0;
    });
  return versions.pop() || null;
}

function readBookFolder(folder) {
  const book = {};

  for (const file of fs.readdirSync(folder).filter(name => /^\d+\.json$/.test(name))) {
    book[parseInt(file, 10)] = JSON.parse(fs.readFileSync(path.join(folder, file), 'utf8'));
  }
  return book;
}

/**
 * The OL words of a case's quote, from the OL bible.
 * @param {object} contextId
 * @param {function(string): (object|null)} getBook - from {@link makeOlBibleLoader}
 * @returns {Array<object>|null} - see `getQuoteOlWords`
 */
export function getCaseOlWords(contextId, getBook) {
  const {
    bookId, chapter, verse,
  } = contextId?.reference || {};
  const verseObjects = getBook(bookId)?.[chapter]?.[verse]?.verseObjects;
  return verseObjects ? getQuoteOlWords(contextId, verseObjects) : null;
}

/**
 * Adds `olWords` to every case that has a `contextId`, right after `contextId`; cases whose quote
 * is not found get `olWords: null`. Other fields and their order are kept.
 * @param {Array<object>} entries
 * @param {function(string): (object|null)} getBook
 * @returns {{entries: Array<object>, found: number, notFound: number}}
 */
export function addOlWordsToCases(entries, getBook) {
  let found = 0;
  let notFound = 0;
  const result = entries.map(entry => {
    if (!entry?.contextId) {
      return entry;
    }

    const olWords = getCaseOlWords(entry.contextId, getBook);

    if (olWords) {
      found++;
    } else {
      notFound++;
    }

    const out = {};

    for (const [key, value] of Object.entries(entry)) {
      if (key !== 'olWords') {
        out[key] = value;
      }

      if (key === 'contextId') {
        out.olWords = olWords;
      }
    }
    return out;
  });
  return {
    entries: result, found, notFound,
  };
}

/**
 * The target-language rendering of a case's answer, as the history counts it.
 * @param {object} entry - with `selections` and `targetLang`
 * @returns {string}
 */
export function getCaseRendering(entry) {
  return getSelectionHistoryKey((entry.selections || []).map(selection => selection.text).join(' '), entry.targetLang);
}

function increment(tally, key, rendering) {
  if (!key) {
    return;
  }
  tally[key] = tally[key] || {};
  tally[key][rendering] = (tally[key][rendering] || 0) + 1;
}

/**
 * Builds, for every case of one case file, histories from the cases before it in the same group
 * (in file order, which is the order of the group's checks), other than cases in the same verse (same
 * book, chapter and verse)
 * (since 2026-12-01, as the case files' `history`: their answers would give the case's words away):
 *  - `lemma`: `{ lemmaKey: { rendering: count } }`
 *  - `form`: `{ formKey: { rendering: count } }`
 *  - `gl`: `{ glPhrase: { rendering: count } }` from the same earlier cases, for comparing like with
 *    like: the file's `history` also counts the group's first checks, which have no case of their own
 *  - `glForm`: `{ 'glPhrase|formKey': { rendering: count } }`, the GL phrase and the OL form together
 * Cases without `olWords` add nothing to the OL tallies.
 * @param {Array<object>} entries - one file's cases
 * @returns {Map<string, {lemma: object, form: object, gl: object, glForm: object,
 *   keys: object|null}>} - by case id; `keys` is the case's own OL keys (`getOlKeys`)
 */
export function buildOlHistories(entries) {
  // the earlier cases of each group: { verse, keys, rendering, glKey }
  const byGroup = new Map();
  const result = new Map();

  for (const entry of entries) {
    if (!entry?.contextId) {
      continue;
    }

    const groupId = entry.groupId || entry.contextId.groupId;
    const {
      bookId, chapter, verse: verseId,
    } = entry.contextId.reference || {};
    const verse = `${bookId} ${chapter}:${verseId}`;
    const keys = getOlKeys(entry.olWords, entry.contextId.reference?.bookId);
    const tallies = {
      lemma: {}, form: {}, gl: {}, glForm: {},
    };

    for (const earlier of byGroup.get(groupId) || []) {
      if (earlier.verse !== verse) {
        increment(tallies.lemma, earlier.keys?.lemma, earlier.rendering);
        increment(tallies.form, earlier.keys?.form, earlier.rendering);
        increment(tallies.gl, earlier.glKey, earlier.rendering);
        increment(tallies.glForm, earlier.keys && getGlFormKey(earlier.glKey, earlier.keys), earlier.rendering);
      }
    }
    result.set(entry.id, { ...tallies, keys });

    if (!byGroup.has(groupId)) {
      byGroup.set(groupId, []);
    }
    byGroup.get(groupId).push({
      verse, keys, rendering: getCaseRendering(entry), glKey: getSelectionHistoryKey(entry.glPhrase || '', entry.glLang),
    });
  }
  return result;
}

/**
 * The parts of a training file name: `<lang>_<resource>_<book>_book_<owner...>_<glLang>`.
 * @param {string} file - e.g. 'ne_glt_2co_book_unfoldingWord_en'
 * @returns {{project: string, book: string}}
 */
function fileParts(file) {
  const [lang, resource, book] = file.split('_');
  return { project: `${lang}_${resource}`, book };
}

/**
 * The GL bible book the app's history reads for `book` (`loadAlignedGlBookForSuggestions`): the
 * first bible of the GL, in `bibleIdSort` order, with a version for `owner` whose book is aligned,
 * else the first with the book.
 * @param {string} tcHome - translationCore folder
 * @param {string} glLang
 * @param {string} owner
 * @param {string} book
 * @param {Map} cache - loaded books by `glLang/owner/book`
 * @returns {object|null}
 */
function loadAppGlBook(tcHome, glLang, owner, book, cache) {
  const key = `${glLang}/${owner}/${book}`;

  if (!cache.has(key)) {
    const biblesFolder = path.join(tcHome, 'resources', glLang, 'bibles');
    const ids = fs.existsSync(biblesFolder) ? fs.readdirSync(biblesFolder).filter(id => !id.startsWith('.')).sort(bibleIdSort) : [];
    let found = null;

    for (const id of ids) {
      const version = getNewestOwnerVersion(path.join(biblesFolder, id), owner);
      const bookFolder = version && path.join(biblesFolder, id, version, book);
      const bookData = bookFolder && fs.existsSync(bookFolder) ? readBookFolder(bookFolder) : null;

      if (bookData && isGlBookAligned(bookData)) {
        found = bookData;
        break;
      }
      found = found || bookData || null;
    }
    cache.set(key, found);
  }
  return cache.get(key);
}

/**
 * History from a case file's other books (plans/original-language-history-ai.md, Part 2a), as the
 * app's history reads the other books of every project with the same target language and resource
 * id, in the same testament (`fetchPreviousSelectionData`): for every group, the GL-keyed tally of
 * the checks the case file's GL can key (re-keyed with the GL bible the app picks for that book) and
 * the OL tallies of all the checks, keyed or not. One training file per other book is the source of
 * its checks (the largest; every file of a book holds the same checks under different GLs).
 * @param {string} file - the case file, e.g. 'ne_glt_2co_book_unfoldingWord_en'
 * @param {{glLang: string, owner: string}} gl - the case file's GL
 * @param {string} sourceDir - folder of the training files
 * @param {string} tcHome - translationCore folder (for the GL bibles)
 * @param {{files?: Array<string>, glBooks?: Map}} [shared] - listing and GL books shared between calls
 * @returns {Map<string, {gl: object, lemma: object, form: object}>} - tallies by group id
 */
export function buildOtherBookHistories(file, gl, sourceDir, tcHome, shared = {}) {
  shared.files = shared.files || fs.readdirSync(sourceDir).filter(name => name.endsWith('.json')).map(name => name.slice(0, -5));
  shared.glBooks = shared.glBooks || new Map();
  const { project, book } = fileParts(file);
  const sources = new Map(); // other book -> its largest file

  for (const other of shared.files) {
    const parts = fileParts(other);

    if (parts.project !== project || parts.book === book || isNT(parts.book) !== isNT(book)) {
      continue;
    }

    const size = fs.statSync(path.join(sourceDir, `${other}.json`)).size;

    if (!sources.has(parts.book) || size > sources.get(parts.book).size) {
      sources.set(parts.book, { other, size });
    }
  }

  const byGroup = new Map();

  for (const [otherBook, { other }] of sources) {
    const glBook = loadAppGlBook(tcHome, gl.glLang, gl.owner, otherBook, shared.glBooks);

    for (const entry of JSON.parse(fs.readFileSync(path.join(sourceDir, `${other}.json`), 'utf8'))) {
      const groupId = entry.groupId || entry.contextId?.groupId;

      if (!groupId) {
        continue;
      }

      if (!byGroup.has(groupId)) {
        byGroup.set(groupId, {
          gl: {}, lemma: {}, form: {},
        });
      }

      const tallies = byGroup.get(groupId);
      const rendering = getCaseRendering(entry);
      const keys = getOlKeys(entry.olWords, otherBook);
      const glText = glBook && getAlignedTextFromBible(entry.contextId, glBook);
      increment(tallies.gl, glText ? getSelectionHistoryKey(cleanGlQuote(glText), gl.glLang) : null, rendering);
      increment(tallies.lemma, keys?.lemma, rendering);
      increment(tallies.form, keys?.form, rendering);
    }
  }
  return byGroup;
}

/**
 * Adds the counts of tally `b` into a copy of tally `a`.
 * @param {object} a
 * @param {object} b
 * @returns {object}
 */
export function addTallies(a, b) {
  const result = cloneTally(a);

  for (const [key, renderings] of Object.entries(b || {})) {
    result[key] = result[key] || {};

    for (const [rendering, count] of Object.entries(renderings)) {
      result[key][rendering] = (result[key][rendering] || 0) + count;
    }
  }
  return result;
}

/** the id suffix of the `promptEval` cases whose history was removed (`buildPromptEvalCases.test.js`) */
const NO_HISTORY_ID_SUFFIX = '#nohist';

/**
 * The OL history to send with each case of a run (`selectionsData.olHistory`, as the app sends
 * `getOlHistoryForCheck`), built from the earlier cases of its group with {@link buildOlHistories}:
 * the same-project history of Step 2 of plans/original-language-history.md. A case with
 * `sourceFile` and `sourceId` (the `promptEval` sets) gets the history of its case in that training
 * file; any other case gets the history from `testCases`, taken as one file. Only the tallies under
 * the case's own keys are kept, which is all the algorithm and the prompt read. Cases whose history
 * was removed on purpose (ids ending `#nohist`, the `*-nohist` sets) get none: they stand for a check
 * with no history at all.
 * @param {Array<object>} testCases - the cases of one run
 * @param {string} sourceDir - folder of the training files named by `sourceFile`
 * @param {Map<string, Map>} [cache] - built histories by file name, shared between calls
 * @param {object} [options]
 * @param {string} [options.mode='same'] - 'books' adds the case file's other books
 *   ({@link buildOtherBookHistories}): their OL tallies to the OL history, and their GL-keyed tally
 *   as `glExtra`, which `testCaseToSelectionOptions` adds to the case's `history`, as the app's
 *   history includes them (plans/original-language-history-ai.md, Part 2a); `promptEval` cases only
 * @param {string} [options.tcHome] - translationCore folder, for 'books'
 * @returns {Map<string, {keys: {lemma: string, form: string}, lemma: object, form: object,
 *   glExtra?: object}>} - by case id; cases without OL keys and no `glExtra` are left out
 * @throws {Error} when a `sourceFile` is missing from `sourceDir`
 */
export function buildRunOlHistories(testCases, sourceDir, cache = new Map(), { mode = 'same', tcHome } = {}) {
  const otherBooks = new Map(); // case file -> buildOtherBookHistories
  const shared = {};

  const otherOf = testCase => {
    if (!otherBooks.has(testCase.sourceFile)) {
      const owner = (testCase.source || '').replace(/^.*, GL /, '').split(' ')[1]?.split('_').slice(1).join('_');

      otherBooks.set(testCase.sourceFile, buildOtherBookHistories(testCase.sourceFile,
        { glLang: testCase.glLang, owner }, sourceDir, tcHome, shared));
    }
    return otherBooks.get(testCase.sourceFile).get(testCase.groupId || testCase.contextId?.groupId);
  };

  const historiesOf = file => {
    if (!cache.has(file)) {
      const filePath = path.join(sourceDir, `${file}.json`);

      if (!fs.existsSync(filePath)) {
        throw new Error(`buildRunOlHistories: source file not found: ${filePath}`);
      }
      cache.set(file, buildOlHistories(JSON.parse(fs.readFileSync(filePath, 'utf8'))));
    }
    return cache.get(file);
  };

  let own = null;
  const result = new Map();

  for (const testCase of testCases || []) {
    let built;

    if (String(testCase.id).endsWith(NO_HISTORY_ID_SUFFIX)) {
      continue;
    }

    if (testCase.sourceFile && testCase.sourceId) {
      built = historiesOf(testCase.sourceFile).get(testCase.sourceId);
    } else {
      own = own || buildOlHistories(testCases);
      built = own.get(testCase.id);
    }

    const keys = built?.keys;
    const other = mode === 'books' && testCase.sourceFile ? otherOf(testCase) : null;
    const lemma = keys && addTallies(built.lemma[keys.lemma] ? { [keys.lemma]: built.lemma[keys.lemma] } : {},
      other?.lemma[keys.lemma] ? { [keys.lemma]: other.lemma[keys.lemma] } : {});
    const form = keys && addTallies(built.form[keys.form] ? { [keys.form]: built.form[keys.form] } : {},
      other?.form[keys.form] ? { [keys.form]: other.form[keys.form] } : {});
    const glExtra = other && Object.keys(other.gl).length ? other.gl : null;

    if (keys || glExtra) {
      result.set(testCase.id, {
        ...(keys ? {
          keys, lemma, form,
        } : {}),
        ...(glExtra ? { glExtra } : {}),
      });
    }
  }
  return result;
}

/**
 * The key of the `glForm` tally.
 * @param {string} glKey - lowercased GL phrase
 * @param {{form: string}} olKeys
 * @returns {string}
 */
export function getGlFormKey(glKey, olKeys) {
  return `${glKey}|${olKeys.form}`;
}

function cloneTally(tally) {
  const copy = {};

  for (const [key, renderings] of Object.entries(tally)) {
    copy[key] = { ...renderings };
  }
  return copy;
}

/** names of the counters {@link measureOlHistory} keeps */
export const OL_MEASURES = [
  'cases', 'olWordsFound',
  'glExact', 'glExactHasAnswer', 'anyKeyHasAnswer',
  'glSameExact', 'glSameExactHasAnswer', 'sameAnyKeyHasAnswer',
  'lemmaExact', 'lemmaExactHasAnswer', 'lemmaTop', 'glSameTop',
  'formExact', 'formExactHasAnswer',
  'glOrLemmaExactHasAnswer', 'lemmaOnlyHasAnswer', 'glSameOnlyHasAnswer',
  ...['glForm', 'glSame', 'form', 'lemma', 'pool'].flatMap(name => [`${name}InVerse`, `${name}InVerseRight`]),
];

/**
 * Orders of keys tried by {@link measureOlHistory}'s in-verse proxy: the first key with a rendering
 * in the verse gives the answer. `glSame,pool` is close to today's algorithm (exact GL key, else
 * every rendering of the group).
 */
export const OL_KEY_ORDERS = [
  'glSame,pool',
  'lemma,glSame,pool',
  'glSame,lemma,pool',
  'glSame,form,pool',
  'form,glSame,lemma,pool',
  'glSame,form,lemma,pool',
  'glForm,glSame,form,lemma,pool',
];
OL_MEASURES.push(...OL_KEY_ORDERS.map(order => `order:${order}`));

/**
 * Counts, for the cases of one file, how often each key of the history is exact for the case and
 * how often the case's answer is a rendering under it:
 *  - `gl*`: the file's `history` and the case's GL phrase (what the algorithm uses today);
 *  - `glSame*`: GL phrase, history from the same earlier cases as the OL histories;
 *  - `lemma*`, `form*`: the OL histories;
 *  - `*Top`: the answer is the most counted rendering under the exact key (ties count as top);
 *  - `lemmaOnlyHasAnswer` / `glSameOnlyHasAnswer`: the answer is under one exact key but not the other;
 *  - `<key>InVerse` / `<key>InVerseRight`, a rough proxy for the algorithm, which only suggests
 *    renderings it finds in the verse: some rendering under the exact key (`pool`: under any key) is
 *    in the verse (lowercased text contains it), and the most counted of those is the answer alone;
 *  - `order:<keys>`: the in-verse proxy trying the keys in that order ({@link OL_KEY_ORDERS}).
 * @param {Array<object>} entries - one file's cases, with `olWords`
 * @returns {object} - counters named in {@link OL_MEASURES}
 */
export function measureOlHistory(entries) {
  const counts = Object.fromEntries(OL_MEASURES.map(name => [name, 0]));
  const histories = buildOlHistories(entries);

  for (const entry of entries) {
    const built = entry?.contextId && histories.get(entry.id);

    if (!built) {
      continue;
    }

    const rendering = getCaseRendering(entry);
    const glKey = getSelectionHistoryKey(entry.glPhrase || '', entry.glLang);
    const history = entry.history || {};
    const has = (tally, key) => Boolean(key && tally[key] && rendering in tally[key]);

    const isTop = (tally, key) => {
      const renderings = key && tally[key];

      if (!renderings || !(rendering in renderings)) {
        return false;
      }
      return renderings[rendering] === Math.max(...Object.values(renderings));
    };

    const anyHas = tally => Object.values(tally).some(renderings => rendering in renderings);
    const verse = getSelectionHistoryKey(entry.verse || '', entry.targetLang);
    const pool = {};

    for (const renderings of Object.values(built.gl)) {
      for (const [text, count] of Object.entries(renderings)) {
        pool[text] = (pool[text] || 0) + count;
      }
    }

    const inVerse = {
      glForm: inVerseTop(built.glForm, built.keys && getGlFormKey(glKey, built.keys), verse, rendering),
      glSame: inVerseTop(built.gl, glKey, verse, rendering),
      form: inVerseTop(built.form, built.keys?.form, verse, rendering),
      lemma: inVerseTop(built.lemma, built.keys?.lemma, verse, rendering),
      pool: inVerseTop({ pool }, 'pool', verse, rendering),
    };

    for (const [name, result] of Object.entries(inVerse)) {
      counts[`${name}InVerse`] += result === null ? 0 : 1;
      counts[`${name}InVerseRight`] += result ? 1 : 0;
    }

    for (const order of OL_KEY_ORDERS) {
      const first = order.split(',').map(name => inVerse[name]).find(result => result !== null);
      counts[`order:${order}`] += first ? 1 : 0;
    }

    counts.cases++;
    counts.olWordsFound += built.keys ? 1 : 0;
    counts.glExact += glKey in history ? 1 : 0;
    counts.glExactHasAnswer += has(history, glKey) ? 1 : 0;
    counts.anyKeyHasAnswer += anyHas(history) ? 1 : 0;
    counts.glSameExact += glKey in built.gl ? 1 : 0;
    counts.glSameExactHasAnswer += has(built.gl, glKey) ? 1 : 0;
    counts.glSameTop += isTop(built.gl, glKey) ? 1 : 0;
    counts.sameAnyKeyHasAnswer += anyHas(built.gl) ? 1 : 0;
    counts.lemmaExact += built.keys && built.keys.lemma in built.lemma ? 1 : 0;
    counts.lemmaExactHasAnswer += has(built.lemma, built.keys?.lemma) ? 1 : 0;
    counts.lemmaTop += isTop(built.lemma, built.keys?.lemma) ? 1 : 0;
    counts.formExact += built.keys && built.keys.form in built.form ? 1 : 0;
    counts.formExactHasAnswer += has(built.form, built.keys?.form) ? 1 : 0;

    const lemmaHas = has(built.lemma, built.keys?.lemma);
    const glHas = has(built.gl, glKey);
    counts.glOrLemmaExactHasAnswer += lemmaHas || glHas ? 1 : 0;
    counts.lemmaOnlyHasAnswer += lemmaHas && !glHas ? 1 : 0;
    counts.glSameOnlyHasAnswer += glHas && !lemmaHas ? 1 : 0;
  }
  return counts;
}

/**
 * The in-verse proxy for one key: whether the most counted rendering under `key` that is in the
 * verse is the answer, and the only one with that count.
 * @param {object} tally - `{ key: { rendering: count } }`
 * @param {string|null} key
 * @param {string} verse - lowercased verse text
 * @param {string} rendering - the answer
 * @returns {boolean|null} - null when no rendering under the key is in the verse
 */
function inVerseTop(tally, key, verse, rendering) {
  const found = Object.entries((key && tally[key]) || {}).filter(([text]) => text && verse.includes(text));

  if (!found.length) {
    return null;
  }

  const best = Math.max(...found.map(([, count]) => count));
  const top = found.filter(([, count]) => count === best);
  return top.length === 1 && top[0][0] === rendering;
}

/**
 * Adds counters together.
 * @param {object} total - changed in place
 * @param {object} counts
 * @returns {object} total
 */
export function addCounts(total, counts) {
  for (const name of OL_MEASURES) {
    total[name] = (total[name] || 0) + (counts[name] || 0);
  }
  return total;
}
