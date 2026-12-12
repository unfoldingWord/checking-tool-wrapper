/* eslint-env jest */
import fs from 'fs-extra';
import path from 'path-extra';
import {
  addEdgeWordOption,
  countEdgeWords,
  EDGE_WORD_OPTION_CONFIDENCE,
  getEdgeWordsForVerse,
  readProjectSelectionEntries,
  selectionRunPositions,
} from '../src/utils/edgeWordUtils';
import { ALGORITHM } from '../src/common/constants';
import { LlmRequestQueue } from '../src/utils/LlmRequestQueue';

const sel = (text, occurrence = 1) => ({ text, occurrence });
const words = text => text.split(' ').map(word => sel(word));
const option = (text, confidence, extra = {}) => ({
  selections: words(text), confidence, ...extra,
});
const entry = (chapter, verse, verseText, selections) => ({
  reference: { chapter, verse }, verseText, selections,
});

describe('selectionRunPositions', () => {
  const wordList = ['el', 'hijo', 'de', 'el', 'padre'];

  test('gives the positions of a contiguous run, each word at its occurrence', () => {
    expect(selectionRunPositions([sel('el', 2), sel('padre')], wordList)).toEqual([3, 4]);
  });

  test('gives null for a missing word, a gap or no selections', () => {
    expect(selectionRunPositions([sel('madre')], wordList)).toBeNull();
    expect(selectionRunPositions([sel('hijo'), sel('padre')], wordList)).toBeNull();
    expect(selectionRunPositions([], wordList)).toBeNull();
  });
});

describe('countEdgeWords and getEdgeWordsForVerse', () => {
  // `la` is included before `iglesia` twice and left out before `ley` once
  const entries = [
    entry(1, 1, 'vio la iglesia hoy', [sel('la'), sel('iglesia')]),
    entry(1, 2, 'con la iglesia de', [sel('la'), sel('iglesia')]),
    entry(1, 3, 'por la ley', [sel('ley')]),
    entry(1, 4, 'la gracia', [sel('la'), sel('gracia')]),
  ];
  const counts = countEdgeWords(entries, 'es');

  test('counts each edge of the other verses, only for the verse words', () => {
    const edgeWords = getEdgeWordsForVerse(counts, 'La gracia de Dios', { chapter: 2, verse: 1 }, 'es');

    expect(edgeWords.before.la).toEqual([3, 1]);
    expect(edgeWords.after.de).toEqual([0, 1]);
    expect(edgeWords.before.vio).toBeUndefined(); // not in the verse
  });

  test('leaves out the check\'s own verse', () => {
    const edgeWords = getEdgeWordsForVerse(counts, 'la gracia', { chapter: 1, verse: 4 }, 'es');

    expect(edgeWords.before.la).toEqual([2, 1]);
  });

  test('a one-word selection counts only the words just outside it', () => {
    const one = countEdgeWords([entry(1, 1, 'a b c', [sel('b')])], 'es');

    expect(getEdgeWordsForVerse(one, 'a b c', { chapter: 9, verse: 9 }, 'es'))
      .toEqual({ before: { a: [0, 1] }, after: { c: [0, 1] } });
  });

  test('gives null without counts or verse', () => {
    expect(getEdgeWordsForVerse(null, 'a', {}, 'es')).toBeNull();
    expect(getEdgeWordsForVerse(counts, '', {}, 'es')).toBeNull();
  });
});

describe('addEdgeWordOption', () => {
  const verseText = 'y la iglesia de Dios';
  const edgeWords = { before: { la: [2, 1], y: [0, 9] }, after: { de: [1, 3] } };
  const params = {
    verseText, edgeWords, langId: 'es',
  };
  let log;

  beforeEach(() => {
    log = jest.spyOn(console, 'log').mockImplementation(() => {});
  });

  afterEach(() => {
    log.mockRestore();
  });

  test('adds the first option plus the edge word with the higher rate, second', () => {
    const options = [option('iglesia', 90), option('Dios', 60)];
    const result = addEdgeWordOption(options, params);

    expect(result).toEqual([
      options[0],
      option('la iglesia', EDGE_WORD_OPTION_CONFIDENCE, { isEdgeWordSuggestion: true }),
      options[1],
    ]);
  });

  test('takes the word after when only it qualifies, at its occurrence', () => {
    const result = addEdgeWordOption([option('iglesia', 90)], {
      ...params, verseText: 'la iglesia de la iglesia de', edgeWords: { before: { la: [1, 5] }, after: { de: [3, 3] } },
    });

    expect(result[1].selections).toEqual([sel('iglesia'), sel('de')]);
  });

  test('needs a word seen 3 times and included at least 34% of them (so not 1 of 3)', () => {
    expect(addEdgeWordOption([option('iglesia', 90)], { ...params, edgeWords: { before: { la: [2, 0] }, after: {} } }))
      .toHaveLength(1);
    expect(addEdgeWordOption([option('iglesia', 90)], { ...params, edgeWords: { before: { la: [1, 3] }, after: {} } }))
      .toHaveLength(1);
    expect(addEdgeWordOption([option('iglesia', 90)], { ...params, edgeWords: { before: { la: [1, 2] }, after: {} } }))
      .toHaveLength(1);
    expect(addEdgeWordOption([option('iglesia', 90)], { ...params, edgeWords: { before: { la: [2, 3] }, after: {} } }))
      .toHaveLength(2);
  });

  test('keeps a second option that is an exact history rendering, by its own flag or the algorithm copy', () => {
    const second = option('Dios', 80);

    expect(addEdgeWordOption([option('iglesia', 90), { ...second, isExactHistoryRendering: true }], params)).toHaveLength(2);
    expect(addEdgeWordOption([option('iglesia', 90), second], { ...params, exactHistoryOptions: [{ ...option('Dios', 70), isExactHistoryRendering: true }] })).toHaveLength(2);
  });

  test('does not add an option already in the list', () => {
    const options = [option('iglesia', 90), option('Dios', 70), option('la iglesia', 40)];

    expect(addEdgeWordOption(options, params)).toBe(options);
  });

  test('stays below the first option, and leaves a list it cannot extend as it is', () => {
    expect(addEdgeWordOption([option('iglesia', 20)], params)[1].confidence).toBe(19);
    expect(addEdgeWordOption([option('Dios', 90)], params)).toHaveLength(1); // nothing after, `de` before is not counted before
    expect(addEdgeWordOption([option('y', 90)], params)).toHaveLength(1);
    expect(addEdgeWordOption([], params)).toEqual([]);
    expect(addEdgeWordOption([option('iglesia', 90)], { ...params, edgeWords: null })).toHaveLength(1);
  });
});

describe('readProjectSelectionEntries', () => {
  const project = path.join('projects', 'es-419_ulb_tit_book');
  const folder = path.join(project, '.apps/translationCore/index/translationWords/tit');
  const contextId = (chapter, verse) => ({
    reference: {
      bookId: 'tit', chapter, verse,
    },
  });

  beforeEach(() => {
    fs.__resetMockFS();
    fs.outputJsonSync(path.join(folder, 'god.json'), [
      { contextId: contextId(1, 1), selections: [sel('Dios')] },
      { contextId: contextId(1, 2), selections: [] },
    ]);
    fs.outputJsonSync(path.join(folder, 'faith.json'), [{ contextId: contextId(1, 1), selections: [sel('fe')] }]);
    fs.outputFileSync(path.join(folder, 'notes.txt'), 'x');
  });

  test('reads every group\'s saved selections with their verse text', () => {
    const entries = readProjectSelectionEntries(project, 'translationWords', 'tit', () => 'la fe de Dios');

    expect(entries.map(({ selections }) => selections[0].text).sort()).toEqual(['Dios', 'fe']);
    expect(entries[0].verseText).toBe('la fe de Dios');
  });

  test('gives nothing for a missing folder', () => {
    expect(readProjectSelectionEntries(project, 'translationWords', 'gal', () => 'x')).toEqual([]);
  });
});

describe('LlmRequestQueue adds the edge-word option', () => {
  test('after the merge, on the AI path', async () => {
    const log = jest.spyOn(console, 'log').mockImplementation(() => {});
    const queue = new LlmRequestQueue({});
    queue.processNextRequestIfNotBusy = jest.fn();
    queue.doQuery = jest.fn((_, request) => Promise.resolve([request.llmQueryUrl ?
      {
        error: false, model: 'test-model', bestSelections: [option('iglesia', 90)], request,
      } :
      {
        error: false, model: ALGORITHM, bestSelections: [option('Dios', 50, { isAlgorithmSuggestion: true })], request,
      }]));

    const callback = jest.fn();

    queue.makeSuggestionRequest({
      key: 'k', llmQueryUrl: 'http://localhost:1234', verseText: 'y la iglesia de Dios',
      edgeWords: { before: { la: [3, 1] }, after: {} }, targetLanguageDetails: { id: 'es' },
    }, callback);
    await queue.processNextRequest();
    log.mockRestore();

    expect(callback.mock.calls[0][0].bestSelections.map(o => o.selections.map(s => s.text).join(' ')))
      .toEqual(['iglesia', 'la iglesia', 'Dios']);
  });
});
