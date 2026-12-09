/* eslint-env jest */
import {
  buildAlignmentQuoteIndex, calibrateQuoteConfidences, getAlignmentQuoteHistory, getLemmaKey, toAlignedVerse,
} from '../src/utils/alignmentQuoteHistoryUtils';
import {
  addAlignmentHistoryToCase, addSpanOptions, getAlignmentHistoryLabel,
} from './helpers/twHistoryHelpers';

const olWord = (text, lemma) => ({
  type: 'word', text, lemma,
});
const align = (top, bottom) => ({
  topWords: top.map(([word, occurrence = 1]) => ({ word, occurrence })),
  bottomWords: bottom.map(([word, occurrence = 1]) => ({ word, occurrence })),
});

// three verses with "ζωῆς αἰωνίου" (eternal life), aligned to Vietnamese "sự sống đời đời"
const makeVerse = (projectName, bookId, verse, aligned = true) => toAlignedVerse({
  projectName, bookId, chapter: 1, verse,
  verseText: 'có sự sống đời đời',
  alignments: [
    align([['ἔχει']], [['có']]),
    ...(aligned ?
      [align([['ζωῆς']], [['sự'], ['sống']]), align([['αἰωνίου']], [['đời'], ['đời', 2]])] :
      [align([['ζωῆς'], ['αἰωνίου']], [['sự'], ['sống'], ['đời'], ['đời', 2]])]),
  ],
}, [olWord('ἔχει', 'ἔχω'), olWord('ζωῆς', 'ζωή'), olWord('αἰωνίου', 'αἰώνιος')]);

describe('alignmentQuoteHistoryUtils', () => {
  const verses = [
    makeVerse('vi_glt_tit_book', 'tit', 2),
    makeVerse('vi_glt_tit_book', 'tit', 3),
    makeVerse('vi_glt_jhn_book', 'jhn', 4, false),
  ];
  const index = buildAlignmentQuoteIndex(verses);
  const options = {
    targetLang: 'vi',
    isExcluded: verse => verse.projectName === 'vi_glt_tit_book' && String(verse.verse) === '2',
    sourceOf: verse => (verse.projectName === 'vi_glt_tit_book' ? 'same' : 'otherBooks'),
  };

  it('toAlignedVerse counts occurrences and keys lemmas in NFC', () => {
    expect(verses[0].olWords.map(word => word.occurrence)).toEqual([1, 1, 1]);
    expect(getLemmaKey('ζωή'.normalize('NFD'))).toEqual('ζωή');
    expect(toAlignedVerse({ alignments: [], verseText: 'x' }, [olWord('a', 'a')])).toBeNull();
  });

  it('finds the whole quote in other verses, by source, leaving out the excluded verse', () => {
    const { whole } = getAlignmentQuoteHistory(index, ['ζωή', 'αἰώνιος'], options);

    expect(whole).toEqual({
      same: { 'sự sống đời đời': 1 }, // verse 3; verse 2 is the check's own
      otherBooks: { 'sự sống đời đời': 1 },
    });
  });

  it('gives the longest runs of a longer quote as parts, leaving out runs inside another', () => {
    const { whole, parts } = getAlignmentQuoteHistory(index, ['ἔχω', 'ζωή', 'αἰώνιος', 'ἀγάπη'], options);
    expect(whole).toEqual({ same: {}, otherBooks: {} });
    expect(parts).toEqual([
      {
        lemmas: ['ἔχω', 'ζωή', 'αἰώνιος'], quoteIndex: 0, same: { 'có sự sống đời đời': 1 }, otherBooks: { 'có sự sống đời đời': 1 },
      },
    ]);
  });

  it('a run aligned together with other words has no rendering of its own', () => {
    const { whole } = getAlignmentQuoteHistory(index, ['ζωή'], options);
    // the jhn verse aligns ζωῆς with αἰωνίου, so it gives nothing for ζωή alone
    expect(whole).toEqual({ same: { 'sự sống': 1 }, otherBooks: {} });
  });
});

describe('alignment history in runs', () => {
  const testCase = {
    glPhrase: 'Eternal Life', glLang: 'en', targetLang: 'vi', verse: 'Ông có sự sống đời đời',
    history: { other: { khác: 1 } },
    history_alignment: { 'eternal life': { 'sự sống đời đời': 2 } },
    history_alignment_other_books: { 'eternal life': { 'sự sống vĩnh cửu': 1 } },
    alignment_parts: [
      {
        lemmas: ['ζωή'], quoteIndex: 0, same: { 'sự sống': 3 }, otherBooks: {},
      },
      {
        lemmas: ['αἰώνιος'], quoteIndex: 1, same: { 'đời đời': 2 }, otherBooks: { 'vĩnh cửu': 1 },
      },
    ],
    olWords: [{ lemma: 'ζωή', morph: 'Gr,N' }, { lemma: 'αἰώνιος', morph: 'Gr,A' }],
  };

  it('adds the same project or every book', () => {
    expect(addAlignmentHistoryToCase(testCase, { mode: 'same' }).history).toEqual({ 'other': { khác: 1 }, 'eternal life': { 'sự sống đời đời': 2 } });
    expect(addAlignmentHistoryToCase(testCase, { mode: 'books' }).history['eternal life'])
      .toEqual({ 'sự sống đời đời': 2, 'sự sống vĩnh cửu': 1 });
  });

  it('adds combinations of the parts with combos', () => {
    const history = addAlignmentHistoryToCase(testCase, { mode: 'same', parts: 'combos' }).history;
    expect(history['eternal life']).toEqual({ 'sự sống đời đời': 4, 'đời đời sự sống': 2 });
  });

  it('leaves a case without alignment history as it is', () => {
    const plain = { history: {} };
    expect(addAlignmentHistoryToCase(plain, { mode: 'books' })).toBe(plain);
  });

  it('builds span options from the alignment parts', () => {
    const options = addSpanOptions(testCase, [], { alignmentMode: 'same' });
    expect(options[0].selections.map(selection => selection.text)).toEqual(['sự', 'sống', 'đời', 'đời']);
  });

  it('labels the run', () => {
    expect(getAlignmentHistoryLabel()).toEqual('');
    expect(getAlignmentHistoryLabel('books', 'combos', true)).toEqual('_al-books-combos-span');
  });
});

describe('calibrateQuoteConfidences', () => {
  const option = (text, confidence, extra = {}) => ({
    selections: text.split(' ').map(word => ({ text: word, occurrence: 1 })), confidence, ...extra,
  });
  const details = {
    glPhrase: 'in the truth', targetLang: 'vi', selectionHistory: { truth: { 'Chân lý': 3 } },
  };

  it('keeps a full-length rendering from the selection history', () => {
    const options = [option('trong chân lý', 90)];

    expect(calibrateQuoteConfidences(options, { ...details, selectionHistory: { 'in the truth': { 'trong chân lý': 1 } } }))
      .toEqual(options);
  });

  it('lowers renderings from alignment history and short ones, and sorts best first', () => {
    const result = calibrateQuoteConfidences([
      option('chân lý', 99), // selection history, short: x0.8
      option('lẽ thật', 99), // alignment, short: x0.4
      option('trong lẽ thật', 99), // alignment, full: x0.8
      option('ở trong lẽ', 50, { isSpanSuggestion: true }), // span: kept
    ], details);

    expect(result.map(item => [item.selections.map(s => s.text).join(' '), item.confidence])).toEqual([
      ['chân lý', 79], ['trong lẽ thật', 79], ['ở trong lẽ', 50], ['lẽ thật', 40],
    ]);
  });

  it('handles no options', () => {
    expect(calibrateQuoteConfidences(undefined, details)).toEqual([]);
  });
});
