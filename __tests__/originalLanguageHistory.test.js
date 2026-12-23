/* eslint-env jest */
/**
 * The original-language history as the app reads it (plans/original-language-history.md, Step 3):
 * the OL-keyed tally of `countOlSelections`, counted through the `onBookChecks` hook of
 * `fetchPreviousSelectionData`, also for books whose GL bible is missing. `fs-extra` is mocked.
 */
import fs from 'fs-extra';
import { fetchPreviousSelectionData } from '../src/utils/checkingSuggestionsUtils';
import {
  countOlSelections, getCheckOlKeys, getOlHistoryForCheck, loadOlBookForSuggestions, newOlSelections,
} from '../src/utils/originalLanguageUtils';

const projectsFolder = '/tc/projects';
const ugntFolder = '/tc/resources/el-x-koine/bibles/ugnt';
const olWord = (text, lemma, strong) => ({
  type: 'word', text, lemma, strong, morph: 'Gr,N,,,,,AFS,',
});
const olBooks = {
  tit: { 1: { 1: { verseObjects: [olWord('πίστιν', 'πίστις', 'G41020')] }, 2: { verseObjects: [olWord('πίστει', 'πίστις', 'G41020')] } } },
  phm: { 1: { 5: { verseObjects: [olWord('πίστιν', 'πίστις', 'G41020')] } } },
};
const check = (bookId, chapter, verse, quote, selections) => ({
  selections,
  contextId: {
    reference: {
      bookId, chapter, verse,
    },
    tool: 'translationWords', groupId: 'faith', quote, occurrence: 1, checkId: `${bookId}${verse}`,
  },
});
const sel = text => [{
  text, occurrence: 1, occurrences: 1,
}];

describe('original-language history', () => {
  test('countOlSelections counts each check by lemma and form, lowercasing the renderings', () => {
    const olSelections = newOlSelections();
    const counted = countOlSelections([
      check('tit', 1, 1, 'πίστιν', sel('Fe')),
      check('tit', 1, 2, 'πίστει', sel('fe')),
      check('tit', 1, 2, 'ἐλπίς', sel('esperanza')), // not in the verse
      check('tit', 1, 1, 'πίστιν', undefined), // no selection
    ], olBooks.tit, olSelections, 'es');

    expect(counted).toBe(2);
    expect(olSelections).toEqual({
      lemma: { 'πίστις': { fe: 2 } },
      form: { 'πιστιν': { fe: 1 }, 'πιστει': { fe: 1 } },
    });
  });

  test('getCheckOlPlace gives the quote\'s place in its OL verse, or null', () => {
    // eslint-disable-next-line global-require
    const { getCheckOlPlace } = require('../src/utils/originalLanguageUtils');
    const book = {
      1: {
        1: {
          verseObjects: [olWord('καὶ', 'καί', 'G25320'), olWord('πίστιν', 'πίστις', 'G41020'),
            olWord('καὶ', 'καί', 'G25320'), olWord('πίστιν', 'πίστις', 'G41020')],
        },
      },
    };
    const contextId = occurrence => ({ ...check('tit', 1, 1, 'πίστιν').contextId, occurrence });

    expect(getCheckOlPlace(contextId(1), book)).toBe(0.25);
    expect(getCheckOlPlace(contextId(2), book)).toBe(0.75);
    expect(getCheckOlPlace({ ...contextId(1), quote: 'ἐλπίς' }, book)).toBeNull();
    expect(getCheckOlPlace(contextId(1), null)).toBeNull();
  });

  test('getCheckOlCount counts the quote\'s first word in its OL verse, or gives null', () => {
    // eslint-disable-next-line global-require
    const { getCheckOlCount } = require('../src/utils/originalLanguageUtils');
    const book = {
      1: {
        1: {
          verseObjects: [olWord('καὶ', 'καί', 'G25320'), olWord('πίστιν', 'πίστις', 'G41020'),
            olWord('καὶ', 'καί', 'G25320'), olWord('πίστιν', 'πίστις', 'G41020'), olWord('ἐλπίδα', 'ἐλπίς', 'G16800')],
        },
      },
    };
    const { contextId } = check('tit', 1, 1, 'πίστιν');

    expect(getCheckOlCount(contextId, book)).toBe(2);
    expect(getCheckOlCount({ ...contextId, quote: 'ἐλπίδα' }, book)).toBe(1);
    expect(getCheckOlCount({ ...contextId, quote: 'ἀγάπη' }, book)).toBeNull();
    expect(getCheckOlCount(contextId, null)).toBeNull();
  });

  test('getCheckOlKeys and getOlHistoryForCheck find the check\'s keys, or give null', () => {
    const olSelections = { lemma: { 'πίστις': { fe: 2 } }, form: {} };
    const { contextId } = check('tit', 1, 2, 'πίστει');

    expect(getCheckOlKeys(contextId, olBooks.tit)).toEqual({ lemma: 'πίστις', form: 'πιστει' });
    expect(getCheckOlKeys(contextId, null)).toBeNull();
    expect(getOlHistoryForCheck(olSelections, contextId, olBooks.tit)).toEqual({ ...olSelections, keys: { lemma: 'πίστις', form: 'πιστει' } });
    expect(getOlHistoryForCheck(null, contextId, olBooks.tit)).toBeNull();
    expect(getOlHistoryForCheck(olSelections, check('tit', 1, 2, 'ἐλπίς').contextId, olBooks.tit)).toBeNull();
  });

  describe('read from the projects', () => {
    beforeEach(() => {
      fs.__resetMockFS();

      for (const [bookId, book] of Object.entries(olBooks)) {
        for (const [chapter, verses] of Object.entries(book)) {
          fs.outputJsonSync(`${ugntFolder}/v0.34_unfoldingWord/${bookId}/${chapter}.json`, verses);
        }
      }
      fs.outputJsonSync(`${ugntFolder}/v0.30_unfoldingWord/tit/1.json`, {});
      // the GL bible has Titus only
      fs.outputJsonSync('/tc/resources/en/bibles/ult/v1_unfoldingWord/tit/1.json', {
        1: {
          verseObjects: [{
            tag: 'zaln', type: 'milestone', content: 'πίστιν', occurrence: 1, occurrences: 1,
            children: [{
              tag: 'w', type: 'word', text: 'faith', occurrence: 1, occurrences: 1,
            }],
            endTag: 'zaln-e\\*',
          }],
        },
      });

      const index = (name, bookId, checks) => fs.outputJsonSync(
        `${projectsFolder}/${name}/.apps/translationCore/index/translationWords/${bookId}/faith.json`, checks);
      index('es-419_glt_tit_book', 'tit', [check('tit', 1, 1, 'πίστιν', sel('fe'))]);
      index('es-419_glt_phm_book', 'phm', [check('phm', 1, 5, 'πίστιν', sel('la fe'))]);
      index('es-419_ulb_phm_book', 'phm', [check('phm', 1, 5, 'πίστιν', sel('otra'))]); // another resource
    });

    test('loadOlBookForSuggestions reads the newest unfoldingWord version and caches the book', () => {
      const cache = {};
      expect(loadOlBookForSuggestions(projectsFolder, 'tit', cache)).toEqual(olBooks.tit);
      expect(loadOlBookForSuggestions(projectsFolder, 'jud', cache)).toBeNull();
      expect(Object.keys(cache).sort()).toEqual(['jud', 'tit']);
    });

    test('fetchPreviousSelectionData counts the OL history also where the GL bible has no book', () => {
      const olSelections = newOlSelections();
      const olBooksCache = {};
      const onBookChecks = jest.fn((checks, bookId, folder) =>
        countOlSelections(checks, loadOlBookForSuggestions(folder, bookId, olBooksCache), olSelections, 'es-419'));
      const { contextId } = check('tit', 1, 1, 'πίστιν');
      const glHistory = fetchPreviousSelectionData(`${projectsFolder}/es-419_glt_tit_book`, contextId, { ult: {} }, null,
        'translationWords', 'faith', 'en', 'unfoldingWord', { contextId }, {
          glBibleId: null, targetLangId: null, resourceId: null, bibles: {},
        }, { onBookChecks });

      expect(glHistory).toEqual({ faith: { fe: 1 } }); // Philemon has no GL book
      expect(onBookChecks.mock.calls.map(([, bookId]) => bookId).sort()).toEqual(['phm', 'tit']);
      expect(olSelections.lemma).toEqual({ 'πίστις': { 'fe': 1, 'la fe': 1 } });
    });

    test('fetchPreviousSelectionData reads each book from the first GL bible that has it aligned', () => {
      const verse = (word, aligned) => ({
        verseObjects: aligned ? [{
          tag: 'zaln', type: 'milestone', content: 'πίστιν', occurrence: 1, occurrences: 1,
          children: [{
            tag: 'w', type: 'word', text: word, occurrence: 1, occurrences: 1,
          }],
          endTag: 'zaln-e\\*',
        }] : [{
          tag: 'w', type: 'word', text: word, occurrence: 1, occurrences: 1,
        }],
      });
      // ult (first in bibleIdSort order) has Philemon but not aligned; ust has it aligned
      fs.outputJsonSync('/tc/resources/en/bibles/ult/v1_unfoldingWord/phm/1.json', { 5: verse('faith', false) });
      fs.outputJsonSync('/tc/resources/en/bibles/ust/v1_unfoldingWord/phm/1.json', { 5: verse('trust', true) });
      const { contextId } = check('tit', 1, 1, 'πίστιν');
      const fetch = glBibles => fetchPreviousSelectionData(`${projectsFolder}/es-419_glt_tit_book`, contextId, glBibles, null,
        'translationWords', 'faith', 'en', 'unfoldingWord', { contextId }, {
          glBibleId: null, targetLangId: null, resourceId: null, bibles: {},
        });

      // before 2026-11-29 Philemon gave no GL key, since ult (the first bible) has it unaligned
      expect(fetch({ ult: {}, ust: {} })).toEqual({ faith: { fe: 1 }, trust: { 'la fe': 1 } });
      // with no aligned copy of a book, the first bible with it is used, as before
      expect(fetch({ ult: {} })).toEqual({ faith: { fe: 1 } });
    });
  });
});

describe('original-language words and glosses for the AI prompt', () => {
  // eslint-disable-next-line global-require
  const {
    getCheckOlWords, getCheckOlWordsWithGlosses, getOlLexiconGloss,
  } = require('../src/utils/originalLanguageUtils');
  const resourcesFolder = '/tc/resources';
  const tit = { 1: { 1: { verseObjects: [olWord('πίστιν', 'πίστις', 'G41020')] } } };
  const contextId = {
    reference: {
      bookId: 'tit', chapter: 1, verse: 1,
    },
    quote: 'πίστιν', occurrence: 1,
  };

  beforeEach(() => {
    fs.__resetMockFS();
    fs.outputJsonSync(`${resourcesFolder}/en/lexicons/ugl/v0_Door43-Catalog/content/4102.json`, { brief: 'faith, belief, trust', long: 'x' });
    fs.outputJsonSync(`${resourcesFolder}/en/lexicons/uhl/v0.1_Door43-Catalog/content/5945.json`, { brief: 'elevation', long: 'x' });
    fs.outputJsonSync(`${resourcesFolder}/en/lexicons/ugl/v0_Door43-Catalog/content/2853.json`, {
      brief: 'I join closely, cleave to', brief_modern: 'I join closely, cling to', long: 'x',
    });
  });

  test('getCheckOlWords finds the quote\'s words, or gives null', () => {
    expect(getCheckOlWords(contextId, tit)).toEqual([{
      word: 'πίστιν', occurrence: 1, lemma: 'πίστις', strong: 'G41020', morph: 'Gr,N,,,,,AFS,',
    }]);
    expect(getCheckOlWords(contextId, null)).toBeNull();
    expect(getCheckOlWords({ ...contextId, quote: 'ἐλπίς' }, tit)).toBeNull();
  });

  test('getOlLexiconGloss reads brief_modern, else the brief, and caches it; none for a lettered Hebrew number or a missing entry', () => {
    const cache = {};
    expect(getOlLexiconGloss(resourcesFolder, 'G41020', cache)).toBe('faith, belief, trust');
    expect(getOlLexiconGloss(resourcesFolder, 'c:H5945', cache)).toBe('elevation');
    expect(getOlLexiconGloss(resourcesFolder, 'l:H5945b', cache)).toBe('');
    expect(getOlLexiconGloss(resourcesFolder, 'G99990', cache)).toBe('');
    expect(getOlLexiconGloss('/no/resources', 'G41020', {})).toBe('');
    expect(cache.G4102).toBe('faith, belief, trust');
    // brief_modern (plain modern English) comes first when the entry has one
    expect(getOlLexiconGloss(resourcesFolder, 'G28530', cache)).toBe('I join closely, cling to');
  });

  test('getOlLexiconGloss uses the newest version from any org', () => {
    fs.outputJsonSync(`${resourcesFolder}/en/lexicons/ugl/v0.5_unfoldingWord/content/4102.json`, { brief: 'trust, faith', long: 'x' });
    expect(getOlLexiconGloss(resourcesFolder, 'G41020', {})).toBe('trust, faith');
  });

  test('getCheckOlWordsWithGlosses', () => {
    expect(getCheckOlWordsWithGlosses(contextId, tit, resourcesFolder, {})).toEqual([{
      word: 'πίστιν', lemma: 'πίστις', strong: 'G41020', gloss: 'faith, belief, trust',
    }]);
    expect(getCheckOlWordsWithGlosses(contextId, null, resourcesFolder, {})).toBeNull();
  });
});
