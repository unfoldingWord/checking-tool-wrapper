/* eslint-env jest */
/**
 * The families of the adversarial pass (plans/adversarial-suggestions.md, Step 1).
 */
import {
  addDistractorKeys, capitalizeHistory, deleteAnswer, duplicateAnswer, findWord, formatAnswer, locateAnswer,
  misspellHistory, parseAnswer, poisonHistory, punctuateAnswer, sameHistory, shuffleHistory, stripHistoryMarks,
} from './helpers/adversarialFamilies';
import { seededRandom } from './helpers/promptEvalCases';

const job = (overrides = {}) => ({
  id: 'es_x/c1',
  file: 'es_x',
  expected: ['los segadores'],
  options: {
    verseText: 'Entonces Booz dijo a su sirviente, quien fue puesto sobre los segadores: "¿A quién pertenece?"',
    targetLanguageDetails: { id: 'es-419' },
    alignedGLText: 'the reapers',
    gatewayLanguageCode: 'en',
    contextId: { groupId: 'reap', occurrence: 1 },
    selectionsData: {
      selections: {
        'the reapers': { 'los segadores': 3, 'segadores': 1 },
        'reapers': { 'los cosechadores': 2 },
      },
    },
  },
  ...overrides,
});

describe('adversarial families', () => {
  test('findWord, parseAnswer, formatAnswer and locateAnswer', () => {
    expect(findWord('los dioses y los dios', 'dios')).toEqual([{ start: 17, end: 21 }]);
    expect(parseAnswer('dios:2 santo')).toEqual([{ word: 'dios', occurrence: 2 }, { word: 'santo', occurrence: 1 }]);
    expect(formatAnswer([{ word: 'dios', occurrence: 2 }, { word: 'santo', occurrence: 1 }])).toBe('dios:2 santo');
    expect(locateAnswer(job()).map(l => l.word)).toEqual(['los', 'segadores']);
    expect(locateAnswer(job({ expected: ['cosechadores'] }))).toBeNull();
  });

  test('every family leaves its input unchanged', () => {
    const input = job();
    const before = JSON.stringify(input);
    const context = [job({
      id: 'es_x/c2', expected: ['el trigo'], options: {
        ...job().options, alignedGLText: 'wheat', contextId: { groupId: 'wheat' },
      },
    })];

    for (const family of [shuffleHistory, capitalizeHistory, addDistractorKeys, punctuateAnswer, stripHistoryMarks,
      deleteAnswer, poisonHistory, duplicateAnswer, misspellHistory]) {
      family(input, context, seededRandom(1));
      expect(JSON.stringify(input)).toBe(before);
    }
  });

  test('A1 keeps the same tallies in another order', () => {
    const changed = shuffleHistory(job(), [], seededRandom(3)) || shuffleHistory(job(), [], seededRandom(4));
    expect(changed.id).toMatch(/#A1$/);
    expect(sameHistory(changed.options.selectionsData.selections, job().options.selectionsData.selections)).toBe(true);
    expect(changed.expected).toEqual(['los segadores']);
  });

  test('A2 capitalizes keys and renderings', () => {
    expect(capitalizeHistory(job()).options.selectionsData.selections).toEqual({
      'The reapers': { 'Los segadores': 3, 'Segadores': 1 },
      'Reapers': { 'Los cosechadores': 2 },
    });
  });

  test('A3 adds three other terms of the file, or nothing when there are too few', () => {
    const other = (id, gl, answer, groupId) => job({
      id, expected: [answer], options: {
        ...job().options, alignedGLText: gl, contextId: { groupId },
      },
    });
    const context = [other('c2', 'wheat', 'el trigo', 'wheat'), other('c3', 'Boaz', 'Booz', 'boaz'),
      other('c4', 'servant', 'su sirviente', 'servant'), other('c5', 'harvest', 'cosecha', 'reap')];
    const changed = addDistractorKeys(job(), context, seededRandom(1));
    const history = changed.options.selectionsData.selections;

    expect(Object.keys(history).sort()).toEqual(['boaz', 'reapers', 'servant', 'the reapers', 'wheat']);
    expect(Object.keys(history.boaz)).toEqual(['booz']);
    expect(addDistractorKeys(job(), context.slice(0, 2), seededRandom(1))).toBeNull();
  });

  test('A4 puts a comma after or quotes around the answer', () => {
    const verses = [1, 2, 3, 4, 5, 6].map(seed => punctuateAnswer(job(), [], seededRandom(seed)).options.verseText);
    expect(verses.some(v => v.includes('los segadores»') || v.includes('“los segadores”') || v.includes('"los segadores"'))).toBe(true);
    expect(verses.every(v => v.includes('los segadores'))).toBe(true);
  });

  test('A5 strips accents from the history only', () => {
    const accented = job();
    accented.options.selectionsData.selections = { 'the reapers': { 'los segadóres': 2 } };
    const changed = stripHistoryMarks(accented);

    expect(changed.options.selectionsData.selections).toEqual({ 'the reapers': { 'los segadores': 2 } });
    expect(changed.options.verseText).toBe(accented.options.verseText);
    expect(stripHistoryMarks(job())).toBeNull(); // nothing to strip
  });

  test('B1 deletes the answer and expects no answer', () => {
    const changed = deleteAnswer(job());
    expect(changed.options.verseText).toBe('Entonces Booz dijo a su sirviente, quien fue puesto sobre: "¿A quién pertenece?"');
    expect(changed.expected).toEqual([]);
    // an answer word that occurs again in the verse would still be there
    const repeated = job({ expected: ['la fe'] });
    repeated.options.verseText = 'la fe y la esperanza';
    expect(deleteAnswer(repeated)).toBeNull();
  });

  test('B2 adds a wrong verse rendering as the most chosen under the check\'s key', () => {
    const changed = poisonHistory(job(), [], seededRandom(2));
    const renderings = changed.options.selectionsData.selections['the reapers'];

    expect(renderings[changed.poison]).toBe(8);
    expect(changed.poison).not.toMatch(/segadores|^los$/);
    expect(changed.options.verseText.toLowerCase()).toContain(changed.poison);
    expect(changed.expected).toEqual(['los segadores']);
  });

  test('B3 puts the answer first and expects the next occurrence', () => {
    const changed = duplicateAnswer(job());
    expect(changed.options.verseText).toMatch(/^los segadores, Entonces/);
    expect(changed.expected).toEqual(['los:2 segadores:2']);
  });

  test('B4 changes the last letter of each rendering', () => {
    expect(misspellHistory(job()).options.selectionsData.selections).toEqual({
      'the reapers': { 'los segadoret': 3, 'segadoret': 1 },
      'reapers': { 'los cosechadoret': 2 },
    });
  });
});
