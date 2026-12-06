import {
  caseTargetTexts,
  cipherFromKey,
  cipherGroup,
  makeCipher,
  makeCipherKey,
  mapCaseTargetText,
} from './helpers/cipherLanguage';

const SAMPLES = {
  ta: 'இயேசு கிறிஸ்துவின் கிருபை கௌரவம், ஒளவை; பொது அறிவு.',
  bn: 'প্রভু যীশু খ্রীষ্টের অনুগ্রহ, বিশ্বাস ও শান্তি। ড়ঢ়য়',
  ne: 'हाम्रा प्रभु येशू ख्रीष्‍टको अनुग्रह, ऋषि र ऐश्‍वर्य।',
  ar: 'نِعْمَةُ رَبِّنَا يَسُوعَ الْمَسِيحِ، آمِين. إِيمَان وَأُمَّة',
  vi: 'Ân điển của Đức Chúa Jêsus Christ, Người ở với ƯỚC.',
  es: 'La fe en Jesucristo, nuestro Señor; ¡Amén! PABLO, Pedro y Andrés.',
  en: 'The grace of our Lord Jesus Christ be with you all. Amen.',
  tg: 'Файзи Худованди мо Исои Масеҳ бо ҳамаи шумо бод. Ӯ омин.',
};

const words = text => text.split(/[\s\p{P}]+/u).filter(Boolean);

describe('cipherLanguage', () => {
  describe('cipherGroup', () => {
    test.each([
      ['a', 'Latin:vowel'],
      ['b', 'Latin:consonant'],
      ['đ', 'Latin:consonant'],
      ['и', 'Cyrillic:vowel'],
      ['ҳ', 'Cyrillic:consonant'],
      ['அ', 'Tamil:vowel'],
      ['க', 'Tamil:consonant'],
      ['ி', 'Tamil:sign'],
      ['ௗ', 'Tamil:sign'], // AU length mark, in NFD of ௌ
      ['ঋ', 'Bengali:vowel'],
      ['ক', 'Bengali:consonant'],
      ['ে', 'Bengali:sign'],
      ['ए', 'Devanagari:vowel'],
      ['ा', 'Devanagari:sign'],
      ['ب', 'Arabic:letter'],
    ])('%s is in %s', (ch, group) => {
      expect(cipherGroup(ch)).toBe(group);
    });

    test.each([
      ['A', 'uppercase: grouped by its lowercase form'],
      ['ß', 'its uppercase is two letters'],
      ['5', 'digit'],
      [',', 'punctuation'],
      ['́', 'accent'],
      ['्', 'virama'],
      ['़', 'nukta'],
      ['்', 'Tamil virama (pulli)'],
      ['َ', 'Arabic short vowel mark'],
      ['ّ', 'shadda'],
      ['‍', 'zero width joiner'],
      ['ﬁ', 'ligature, a compatibility character'],
      ['ª', 'ordinal indicator, a compatibility character'],
      ['…', 'ellipsis'],
    ])('%s is kept (%s)', ch => {
      expect(cipherGroup(ch)).toBeNull();
    });
  });

  describe.each(Object.keys(SAMPLES))('%s', lang => {
    const text = SAMPLES[lang];
    const cipher = makeCipher([text]);
    const encoded = cipher.encode(text);

    test('changes the text', () => {
      expect(encoded).not.toBe(text);
    });

    test('decoding gives back the original text', () => {
      expect(cipher.decode(encoded)).toBe(text.normalize('NFC'));
    });

    test('NFKD lengths do not change', () => {
      expect(encoded.normalize('NFKD').length).toBe(text.normalize('NFKD').length);
      words(text).forEach(word => {
        expect(cipher.encode(word).normalize('NFKD').length).toBe(word.normalize('NFKD').length);
      });
    });

    test('no two words become the same', () => {
      const unique = [...new Set(words(text).map(w => w.normalize('NFC')))];
      expect(new Set(unique.map(cipher.encode)).size).toBe(unique.length);
    });

    test('keeps spaces, punctuation, digits and case', () => {
      const shape = ch => {
        if (!cipherGroup(ch.toLowerCase())) {
          return ch;
        }
        return ch === ch.toLowerCase() ? 'x' : 'X';
      };

      const kept = t => [...t.normalize('NFD')].map(shape).join('');
      expect(kept(encoded)).toBe(kept(text));
    });

    test('swaps letters only within their group', () => {
      Object.entries(cipher.key).forEach(([from, to]) => {
        expect(cipherGroup(to)).toBe(cipherGroup(from));
      });
    });

    test('a letter stays the same only when it is alone in its group', () => {
      const groupSizes = {};

      Object.keys(cipher.key).forEach(ch => {
        groupSizes[cipherGroup(ch)] = (groupSizes[cipherGroup(ch)] || 0) + 1;
      });
      Object.entries(cipher.key).forEach(([from, to]) => {
        expect(from === to).toBe(groupSizes[cipherGroup(from)] === 1);
      });
    });
  });

  test('keeps USFM markers, which the app removes by name', () => {
    const text = 'Nguyện \\f + \\ft Cụm từ \\fq Đây\\fq* rõ\\f*\n\\p \\ts\\*\n\\q1 Bô-ô.';
    const cipher = makeCipher([text]);
    const encoded = cipher.encode(text);
    const markers = t => t.match(/\\[A-Za-z0-9]+\*?|\\\*/g);
    expect(markers(encoded)).toEqual(['\\f', '\\ft', '\\fq', '\\fq*', '\\f*', '\\p', '\\ts', '\\*', '\\q1']);
    expect(encoded).not.toBe(text.normalize('NFC'));
    expect(cipher.decode(encoded)).toBe(text.normalize('NFC'));
    expect(Object.keys(cipher.key)).not.toContain('q'); // only in markers
  });

  test('the key uses only letters in the texts', () => {
    const key = makeCipherKey([SAMPLES.en]);
    const letters = new Set([...SAMPLES.en.toLowerCase()]);

    Object.entries(key).forEach(([from, to]) => {
      expect(letters.has(from)).toBe(true);
      expect(letters.has(to)).toBe(true);
    });
  });

  test('the same texts and seed give the same key, another seed another key', () => {
    const texts = [SAMPLES.ta, SAMPLES.bn];
    expect(makeCipherKey(texts, 1)).toEqual(makeCipherKey([...texts], 1));
    expect(makeCipherKey(texts, 1)).not.toEqual(makeCipherKey(texts, 2));
  });

  test('a key saved as JSON decodes later', () => {
    const cipher = makeCipher([SAMPLES.ne]);
    const loaded = cipherFromKey(JSON.parse(JSON.stringify(cipher.key)));
    expect(loaded.decode(cipher.encode(SAMPLES.ne))).toBe(SAMPLES.ne.normalize('NFC'));
  });

  test('a key that maps two letters to one is refused', () => {
    expect(() => cipherFromKey({ a: 'e', o: 'e' })).toThrow('two letters');
  });

  test('round trip and NFKD lengths hold for random text in whole Unicode blocks', () => {
    const ranges = [
      [0x0020, 0x024F], [0x0300, 0x036F], [0x0400, 0x04FF], [0x0600, 0x06FF],
      [0x0900, 0x097F], [0x0980, 0x09FF], [0x0B80, 0x0BFF], [0x1EA0, 0x1EFF],
    ];
    const chars = [];

    ranges.forEach(([from, to]) => {
      for (let cp = from; cp <= to; cp++) {
        const ch = String.fromCodePoint(cp);

        if (/^[\p{L}\p{M}\p{N}\p{P}\p{Zs}]$/u.test(ch)) {
          chars.push(ch);
        }
      }
    });

    let seed = 7;

    const random = () => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return seed / 2147483648;
    };

    const texts = Array.from({ length: 200 }, () =>
      Array.from({ length: 50 }, () => chars[Math.floor(random() * chars.length)]).join(''));
    const cipher = makeCipher(texts);

    texts.forEach(text => {
      const encoded = cipher.encode(text);
      expect(encoded.normalize('NFKD').length).toBe(text.normalize('NFKD').length);
      expect(cipher.decode(encoded)).toBe(text.normalize('NFC'));
    });
  });

  describe('cases', () => {
    const testCase = {
      id: 'x',
      targetLang: 'es-419',
      glPhrase: 'faith',
      verse: 'la fe y la Fe',
      expected: ['fe'],
      selections: [{ text: 'fe', occurrence: 1 }],
      history: {
        faith: {
          'fe': 3, 'Fe': 1, 'la fe': 2,
        },
      },
      olWords: [{ word: 'πίστις' }],
    };

    test('caseTargetTexts lists the verse, answers, selections and renderings, not the GL phrases', () => {
      expect(caseTargetTexts(testCase)).toEqual(['la fe y la Fe', 'fe', 'fe', 'fe', 'Fe', 'la fe']);
    });

    test('mapCaseTargetText changes only target text and the language code', () => {
      const changed = mapCaseTargetText(testCase, t => t.toUpperCase(), 'qag');

      expect(changed).toEqual({
        ...testCase,
        targetLang: 'qag',
        verse: 'LA FE Y LA FE',
        expected: ['FE'],
        selections: [{ text: 'FE', occurrence: 1 }],
        history: { faith: { 'FE': 4, 'LA FE': 2 } }, // renderings that become one are counted together
      });
      expect(testCase.history.faith.fe).toBe(3);
    });

    test('a ciphered case decodes back', () => {
      const cipher = makeCipher(caseTargetTexts(testCase));
      const ciphered = mapCaseTargetText(testCase, cipher.encode, 'qag');
      expect(ciphered.verse).not.toBe(testCase.verse);
      expect(mapCaseTargetText(ciphered, cipher.decode, 'es-419')).toEqual(testCase);
    });
  });
});
