/* eslint-env jest */
import {
  addTwHistoryToCase, buildTwComboHistory, getTwHistoryLabel,
} from './helpers/twHistoryHelpers';

// the parts of the tN quote `ἐλπίδι ζωῆς αἰωνίου` (Titus 1:2)
const parts = [
  {
    lemmas: ['ἐλπίς'], quoteIndex: 0, same: { 'hy vọng': 2 }, otherBooks: { 'niềm hy vọng': 3 },
  },
  {
    lemmas: ['ζωή'], quoteIndex: 1, same: { 'sự sống': 4 }, otherBooks: {},
  },
  {
    lemmas: ['αἰώνιος'], quoteIndex: 2, same: { 'đời đời': 1 }, otherBooks: { 'đời đời': 5 },
  },
];

describe('buildTwComboHistory', () => {
  test('combines one rendering of each part in every order, the quote order first', () => {
    const history = buildTwComboHistory(parts, 'hope of eternal life');
    expect(Object.keys(history)).toEqual(['hope of eternal life']);
    expect(Object.entries(history['hope of eternal life'])).toEqual([
      ['hy vọng sự sống đời đời', 1],
      ['hy vọng đời đời sự sống', 1],
      ['sự sống hy vọng đời đời', 1],
      ['sự sống đời đời hy vọng', 1],
      ['đời đời hy vọng sự sống', 1],
      ['đời đời sự sống hy vọng', 1],
    ]);
  });

  test('with the other books, each part has more renderings and higher counts', () => {
    const renderings = buildTwComboHistory(parts, 'k', { otherBooks: true }).k;
    expect(Object.keys(renderings)).toHaveLength(2 * 6);
    expect(renderings['niềm hy vọng sự sống đời đời']).toBe(3);
    expect(renderings['hy vọng sự sống đời đời']).toBe(2);
  });

  test('a part for several words is chosen before the parts for one of its words', () => {
    const withPhrase = [
      ...parts,
      {
        lemmas: ['ζωή', 'αἰώνιος'], quoteIndex: 1, same: { 'sự sống đời đời': 1 }, otherBooks: {},
      },
    ];

    expect(Object.keys(buildTwComboHistory(withPhrase, 'k').k))
      .toEqual(['hy vọng sự sống đời đời', 'sự sống đời đời hy vọng']);
  });

  test('fewer than two parts give nothing', () => {
    expect(buildTwComboHistory(parts.slice(0, 1), 'k')).toEqual({});
    expect(buildTwComboHistory([], 'k')).toEqual({});
  });

  test('stops at maxEntries', () => {
    expect(Object.keys(buildTwComboHistory(parts, 'k', { maxEntries: 2 }).k)).toHaveLength(2);
  });
});

describe('addTwHistoryToCase', () => {
  const testCase = {
    glLang: 'en',
    glPhrase: 'Hope of eternal life',
    history: { 'in love': { 'tình yêu thương': 1 } },
    history_tw: { hope: { 'hy vọng': 2 } },
    history_tw_other_books: { hope: { 'niềm hy vọng': 3 } },
    tw_parts: parts,
  };

  test('raw adds the same project\'s history, books the other books\' too', () => {
    expect(addTwHistoryToCase(testCase, { mode: 'same', parts: 'raw' }).history).toEqual({ 'in love': { 'tình yêu thương': 1 }, 'hope': { 'hy vọng': 2 } });
    expect(addTwHistoryToCase(testCase, { mode: 'books', parts: 'raw' }).history.hope)
      .toEqual({ 'hy vọng': 2, 'niềm hy vọng': 3 });
  });

  test('combos are keyed by the lowercased GL phrase; the case itself is not changed', () => {
    const { history } = addTwHistoryToCase(testCase, { mode: 'same', parts: 'combos' });
    expect(Object.keys(history)).toEqual(['in love', 'hope of eternal life']);
    expect(testCase.history).toEqual({ 'in love': { 'tình yêu thương': 1 } });
  });

  test('a case without translationWords history is returned as it is', () => {
    const plain = { history: {} };
    expect(addTwHistoryToCase(plain, { mode: 'books' })).toBe(plain);
  });

  test('getTwHistoryLabel', () => {
    expect(getTwHistoryLabel('books', 'combos')).toBe('_tw-books-combos');
    expect(getTwHistoryLabel('', 'both')).toBe('');
  });
});
