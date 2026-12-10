/* eslint-env jest */
import { assembleSpanOptions } from '../src/utils/spanAssemblyUtils';

// Titus 1:2, tN quote `ἐπ’ ἐλπίδι ζωῆς αἰωνίου`; expected `với hy vọng chắc chắn về sự sống đời đời`
const verse = 'với hy vọng chắc chắn về sự sống đời đời mà Thiên Chúa, Đấng không nói dối, đã hứa từ trước mọi thời đại.';
const parts = [
  { renderings: { 'niềm hy vọng': 3, 'hy vọng': 2 }, quoteIndex: 1 },
  { renderings: { 'sự sống': 4 }, quoteIndex: 2 },
  { renderings: { 'đời đời': 6 }, quoteIndex: 3 },
];
const words = option => option.selections.map(({ text, occurrence }) => (occurrence > 1 ? `${text}:${occurrence}` : text)).join(' ');

describe('assembleSpanOptions', () => {
  test('joins the parts found in the verse with the words between them', () => {
    const options = assembleSpanOptions(verse, parts, 'vi', { quoteWordCount: 4 });

    expect(options.map(words)).toEqual([
      'hy vọng chắc chắn về sự sống đời đời:2',
      'hy vọng sự sống đời đời:2',
    ]);
    expect(options[0]).toMatchObject({
      isSpanSuggestion: true, spanParts: 3, spanGapWords: 3,
    });
    // 3 of 4 quote words covered: 80 x 0.75 = 60, less 5 per gap word
    expect(options[0].confidence).toBe(45);
    expect(options[1].confidence).toBe(35);
  });

  test('parts next to each other give one option', () => {
    const options = assembleSpanOptions(verse, parts.slice(1), 'vi', { quoteWordCount: 2 });
    expect(options.map(words)).toEqual(['sự sống đời đời:2']);
    expect(options[0].confidence).toBe(80);
  });

  test('a part too far from the others is left out', () => {
    const far = [...parts.slice(1), { renderings: { 'thời đại': 1 }, quoteIndex: 0 }];

    expect(assembleSpanOptions(verse, far, 'vi', { quoteWordCount: 3, maxGapWords: 2 }).map(words))
      .toEqual(['sự sống đời đời:2']);
  });

  test('fewer than two parts in the verse give nothing', () => {
    expect(assembleSpanOptions(verse, parts.slice(0, 1), 'vi')).toEqual([]);
    expect(assembleSpanOptions(verse, [{ renderings: { 'đức tin': 2 } }, parts[1]], 'vi')).toEqual([]);
  });

  test('quote words outside the parts extend the span on the same side', () => {
    // quote: ἐπ’ (not in a part) ἐλπίδι ζωῆς αἰωνίου → one verse word before the span
    const options = assembleSpanOptions(verse, parts, 'vi', { quoteWordCount: 4, quoteWordsRendered: [true, true, true, true] });

    expect(options.map(words)).toEqual([
      'với hy vọng chắc chắn về sự sống đời đời:2',
      'hy vọng chắc chắn về sự sống đời đời:2',
      'hy vọng sự sống đời đời:2',
    ]);
    expect(options[0].isExtendedSpan).toBe(true);
    expect(options.map(option => option.confidence)).toEqual([45, 42, 35]);
  });

  test('a quote word that is not rendered does not extend the span', () => {
    const options = assembleSpanOptions(verse, parts, 'vi', { quoteWordCount: 4, quoteWordsRendered: [false, true, true, true] });

    expect(options[0].isExtendedSpan).toBeUndefined();
  });

  test('occurrences are counted in the verse', () => {
    const options = assembleSpanOptions('a b c a b d', [{ renderings: { b: 1 } }, { renderings: { d: 1 } }], 'en');
    expect(options.map(words)).toEqual(['b:2 d']);
  });
});
