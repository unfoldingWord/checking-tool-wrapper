/* eslint-env jest */
import fs from 'fs-extra';
import {
  addQuoteAlignmentHistory, buildAlignmentQuoteIndex, calibrateQuoteConfidences, fetchAlignmentQuoteIndex,
  getAlignmentQuoteHistory, getLemmaKey, getQuoteAlignmentHistory, toAlignedVerse,
} from '../src/utils/alignmentQuoteHistoryUtils';
import { getAlignmentChapterPath } from '../src/utils/alignmentHistoryUtils';
import { getBestSelections } from '../src/utils/checkingSuggestionsUtils';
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

describe('app: quote alignment history from the projects folder', () => {
  const projectsFolder = '/home/tc/projects';
  const current = 'vi_glt_tit_book';
  const olVerse = { verseObjects: [olWord('ἔχει', 'ἔχω'), olWord('ζωῆς', 'ζωή'), olWord('αἰωνίου', 'αἰώνιος')] };
  const olBooks = { tit: { 1: { 1: olVerse, 2: olVerse } }, jhn: { 3: { 16: olVerse } } };
  const loadOlBook = jest.fn((folder, bookId) => olBooks[bookId] || null);
  const aligned = (life, eternal) => ({
    alignments: [
      align([['ἔχει']], [['có']]),
      align([['ζωῆς']], life.map(word => [word])),
      align([['αἰωνίου']], eternal.map((word, i) => [word, i + 1])),
    ],
  });

  /** writes a project's target verses and alignments for one chapter */
  function writeProject(name, bookId, chapter, verses, alignmentsByVerse) {
    const projectPath = `${projectsFolder}/${name}`;
    fs.outputJsonSync(`${projectPath}/${bookId}/${chapter}.json`, verses);
    fs.outputJsonSync(getAlignmentChapterPath(projectPath, bookId, chapter), alignmentsByVerse);
  }

  const contextId = {
    reference: {
      bookId: 'tit', chapter: 1, verse: 2,
    },
    tool: 'translationNotes', groupId: 'figs-explicit',
    quote: [{ word: 'ζωῆς', occurrence: 1 }, { word: 'αἰωνίου', occurrence: 1 }], occurrence: 1,
  };
  const details = {
    projectName: current, glPhrase: 'Eternal life,', glLanguageId: 'en', targetLang: 'vi',
  };

  beforeEach(() => {
    fs.__resetMockFS();
    writeProject(current, 'tit', 1, { 1: 'có sự sống đời đời', 2: 'có Sự sống mãi mãi' },
      { 1: aligned(['sự', 'sống'], ['đời', 'đời']), 2: aligned(['Sự', 'sống'], ['mãi', 'mãi']) });
    writeProject('vi_glt_jhn_book', 'jhn', 3, { 16: 'có sự sống đời đời' }, { 16: aligned(['sự', 'sống'], ['đời', 'đời']) });
    // another resource and another language are left out
    writeProject('vi_ulb_jhn_book', 'jhn', 3, { 16: 'có sự sống vĩnh cửu' }, { 16: aligned(['sự', 'sống'], ['vĩnh', 'cửu']) });
    writeProject('fr_glt_jhn_book', 'jhn', 3, { 16: 'a la vie éternelle' }, { 16: aligned(['la', 'vie'], ['éternelle']) });
  });

  it('indexes the aligned verses of the projects with the same language and resource', () => {
    const index = fetchAlignmentQuoteIndex(`${projectsFolder}/${current}`, { loadOlBook });

    expect(index.verses.map(verse => `${verse.projectName} ${verse.bookId} ${verse.chapter}:${verse.verse}`).sort())
      .toEqual(['vi_glt_jhn_book jhn 3:16', 'vi_glt_tit_book tit 1:1', 'vi_glt_tit_book tit 1:2']);
  });

  it('gives the whole quote\'s renderings keyed by the GL phrase, without the check\'s own verse', () => {
    const index = fetchAlignmentQuoteIndex(`${projectsFolder}/${current}`, { loadOlBook });

    expect(getQuoteAlignmentHistory(index, contextId, olBooks.tit, details))
      .toEqual({ 'eternal life': { 'sự sống đời đời': 2 } });
    // another verse of the current project gets the check's own verse (lowercased)
    expect(getQuoteAlignmentHistory(index, { ...contextId, reference: { ...contextId.reference, verse: 1 } }, olBooks.tit, details))
      .toEqual({ 'eternal life': { 'sự sống đời đời': 1, 'sự sống mãi mãi': 1 } });
  });

  it('gives nothing without aligned verses, the quote\'s OL words or a GL phrase', () => {
    const index = fetchAlignmentQuoteIndex(`${projectsFolder}/${current}`, { loadOlBook });

    expect(getQuoteAlignmentHistory(buildAlignmentQuoteIndex([]), contextId, olBooks.tit, details)).toEqual({});
    expect(getQuoteAlignmentHistory(index, contextId, null, details)).toEqual({});
    expect(getQuoteAlignmentHistory(index, contextId, olBooks.tit, { ...details, glPhrase: '' })).toEqual({});
    expect(fetchAlignmentQuoteIndex('/nowhere/vi_glt_tit_book', { loadOlBook }).verses).toEqual([]);
  });

  it('adds the quote history to the selection history without changing it', () => {
    const selections = { 'eternal life': { 'sự sống đời đời': 1 }, life: { 'sự sống': 2 } };
    const merged = addQuoteAlignmentHistory(selections, { 'eternal life': { 'sự sống đời đời': 2, 'sự sống vĩnh cửu': 1 } });

    expect(merged).toEqual({ 'eternal life': { 'sự sống đời đời': 3, 'sự sống vĩnh cửu': 1 }, life: { 'sự sống': 2 } });
    expect(selections['eternal life']).toEqual({ 'sự sống đời đời': 1 });
    expect(addQuoteAlignmentHistory(selections, {})).toBe(selections);
  });
});

describe('getBestSelections with quoteCalibration', () => {
  const job = selections => ({
    verseText: 'Họ có sự sống đời đời trong Ngài.',
    targetLanguageDetails: { id: 'vi' },
    alignedGLText: 'eternal life',
    gatewayLanguageCode: 'en',
    contextId: { reference: { bookId: 'tit', chapter: 1, verse: 2 }, occurrence: 1 },
    selectionsData: { selections: { 'eternal life': { 'sự sống đời đời': 6 } }, ...selections },
  });

  it('scales the algorithm\'s confidence of a rendering from alignment history only', async () => {
    const [plain] = await getBestSelections(job({}));
    const [fromAlignment] = await getBestSelections(job({ quoteCalibration: { selectionHistory: {} } }));
    const [fromSelection] = await getBestSelections(job({
      quoteCalibration: { selectionHistory: { 'eternal life': { 'sự sống đời đời': 6 } } },
    }));
    const top = result => result.bestSelections[0];

    expect(top(plain).selections.map(s => s.text).join(' ')).toBe('sự sống đời đời');
    expect(top(fromAlignment).confidence).toBe(Math.round(top(plain).confidence * 0.8));
    expect(top(fromSelection).confidence).toBe(top(plain).confidence);
  });
});
