/* eslint-env jest */
/**
 * Steps 1-2 of plans/repeated-words-placement.md: for every case whose answer's words occur as a run
 * more than once in the verse, which run is right and which run each signal picks.
 *
 *   REPEATED_PLACEMENT=1 npx jest --no-watchman __tests__/repeatedPlacement.test.js
 *
 * Signals (the plan, section 2): S-occ, today's rule (`contextId.occurrence`, else the first run, as
 * `moveSelectionsToOccurrence`); S-first (always the first run); S-ol and S-gl (the run nearest the
 * relative place of the original-language quote in its verse, or of the GL phrase in the GL verse);
 * S-both (S-occ when the OL occurrence is above 1 and the verse has that many runs, else S-ol, else
 * S-gl, else S-occ). Writes `llm-eval-results/repeated-placement/cases.json` and `summary.json`, and
 * prints the rates overall, by target language and for held-out files, with each signal compared with
 * S-occ (exact McNemar p).
 *
 * Settings: REPEATED_PLACEMENT_DATA_DIR (default llmTrainingData), REPEATED_PLACEMENT_TC_HOME
 * (default ~/translationCore), REPEATED_PLACEMENT_OUT_DIR.
 */
import fs from 'fs';
import os from 'os';
import path from 'path';
import { getWordList, normalizeForCompare } from '../src/utils/checkingSuggestionsUtils';
import {
  getLooseOlForm, getOlVerseWords, getOrigLangId, getQuoteOlWords,
} from '../src/utils/originalLanguageUtils';
import { mcnemarP } from '../scripts/compare-prompt-variants';
import { makeOlBibleLoader } from './helpers/olHistoryHelpers';
import { addGlVerses } from './helpers/promptEvalCases';
import { heldOutFiles, parseAnswer } from './helpers/adversarialFamilies';

const env = process.env;
const RUN = env.REPEATED_PLACEMENT === '1';
const ROOT = path.resolve(__dirname, '..');
const DATA_DIR = path.resolve(ROOT, env.REPEATED_PLACEMENT_DATA_DIR || 'llmTrainingData');
const TC_HOME = env.REPEATED_PLACEMENT_TC_HOME || path.join(os.homedir(), 'translationCore');
const OUT_DIR = path.resolve(ROOT, env.REPEATED_PLACEMENT_OUT_DIR || 'llm-eval-results/repeated-placement');
export const SIGNALS = ['occ', 'first', 'ol', 'gl', 'both'];

/**
 * The non-overlapping runs of `runWords` in the verse, left to right, as `moveSelectionsToOccurrence`
 * finds them.
 * @param {string[]} normalizedWordList
 * @param {string[]} runWords - normalized
 * @returns {number[]} start positions
 */
export function findRuns(normalizedWordList, runWords) {
  const starts = [];

  for (let start = 0; start <= normalizedWordList.length - runWords.length; start++) {
    if (runWords.every((word, offset) => normalizedWordList[start + offset] === word)) {
      starts.push(start);
      start += runWords.length - 1;
    }
  }
  return starts;
}

/**
 * Where the expected answer is: the start of its run among the runs of its words, or null when its
 * words are not an adjacent run of the verse.
 * @param {string} answer - expected answer, `word:n` for a later occurrence
 * @param {string[]} wordList - verse words (`getWordList`)
 * @param {string} langId
 * @returns {{runs: number[], right: number}|null} - run starts, and the index of the right one
 */
export function locateRuns(answer, wordList, langId) {
  const positions = parseAnswer(answer).map(({ word, occurrence }) => {
    let seen = 0;
    return wordList.findIndex(verseWord => verseWord === word && ++seen === occurrence);
  });

  if (positions.some((p, i) => p < 0 || (i && p !== positions[i - 1] + 1))) {
    return null;
  }

  const normalized = wordList.map(word => normalizeForCompare(word, langId));
  const runs = findRuns(normalized, positions.map(p => normalized[p]));
  const right = runs.indexOf(positions[0]);
  return right < 0 ? null : { runs, right };
}

/**
 * The run nearest a relative place (0 to 1) in the verse.
 * @param {number[]} runs - run starts
 * @param {number} verseLength - verse words
 * @param {number} place
 * @returns {number} index of the run
 */
export function nearestRun(runs, verseLength, place) {
  let best = 0;

  runs.forEach((start, i) => {
    if (Math.abs(start / verseLength - place) < Math.abs(runs[best] / verseLength - place)) {
      best = i;
    }
  });
  return best;
}

/**
 * Today's rule: the `occurrence`th run when the verse has that many, else the first.
 * @param {number} runCount
 * @param {number} occurrence
 * @returns {number}
 */
export function occurrenceRun(runCount, occurrence) {
  return occurrence > 1 && runCount >= occurrence ? occurrence - 1 : 0;
}

/**
 * The relative place (0 to 1) of the check's original-language quote in its OL verse, or null.
 * @param {object} contextId
 * @param {object|null} olBook
 * @returns {number|null}
 */
export function olPlace(contextId, olBook) {
  const {
    chapter, verse, bookId,
  } = contextId?.reference || {};
  const verseObjects = olBook?.[chapter]?.[verse]?.verseObjects;
  const quoteWords = verseObjects && getQuoteOlWords(contextId, verseObjects);

  if (!quoteWords) {
    return null;
  }

  const verseWords = getOlVerseWords(verseObjects);
  const origLangId = getOrigLangId(bookId);
  const { word, occurrence } = quoteWords[0];

  for (const toKey of [w => normalizeForCompare(w, origLangId), w => getLooseOlForm(w, origLangId)]) {
    let seen = 0;
    const index = verseWords.findIndex(v => toKey(v.text) === toKey(word) && ++seen === (occurrence || 1));

    if (index >= 0) {
      return index / verseWords.length;
    }
  }
  return null;
}

/**
 * The relative place (0 to 1) of the GL phrase in the GL verse, by words, or null. When the phrase
 * occurs more than once there, the check's occurrence picks one (the first when there are fewer).
 * @param {string} glPhrase
 * @param {string} glVerse
 * @param {string} glLang
 * @param {number} occurrence
 * @returns {number|null}
 */
export function glPlace(glPhrase, glVerse, glLang, occurrence) {
  const verseWords = getWordList(glVerse || '').map(w => normalizeForCompare(w, glLang));
  const phraseWords = getWordList(glPhrase || '').map(w => normalizeForCompare(w, glLang));

  if (!verseWords.length || !phraseWords.length) {
    return null;
  }

  const runs = findRuns(verseWords, phraseWords);
  return runs.length ? runs[occurrenceRun(runs.length, occurrence)] / verseWords.length : null;
}

/**
 * The run each signal picks.
 * @param {{runs: number[], verseLength: number, occurrence: number, ol: number|null, gl: number|null}} c
 * @returns {Object<string, number>}
 */
export function picks(c) {
  const occ = occurrenceRun(c.runs.length, c.occurrence);
  const ol = c.ol === null ? null : nearestRun(c.runs, c.verseLength, c.ol);
  const gl = c.gl === null ? null : nearestRun(c.runs, c.verseLength, c.gl);
  let both = occ;

  if (!(c.occurrence > 1 && c.runs.length >= c.occurrence)) {
    both = ol ?? gl ?? occ;
  }
  return {
    occ, first: 0, ol: ol ?? occ, gl: gl ?? occ, both,
  };
}

/**
 * Rates of each signal over some cases, with each compared with S-occ.
 * @param {Array<object>} cases - with `right` and `picks`
 * @returns {object}
 */
export function rates(cases) {
  const result = { cases: cases.length };

  for (const signal of SIGNALS) {
    const right = c => c.picks[signal] === c.right;
    const occRight = c => c.picks.occ === c.right;

    result[signal] = {
      right: cases.filter(right).length,
      onlyOcc: cases.filter(c => occRight(c) && !right(c)).length,
      onlySignal: cases.filter(c => right(c) && !occRight(c)).length,
    };
    result[signal].p = mcnemarP(result[signal].onlyOcc, result[signal].onlySignal);
  }
  return result;
}

describe('repeated-words placement', () => {
  test('findRuns, locateRuns, nearestRun and occurrenceRun', () => {
    const words = ['Y', 'vio', 'Dios', 'sus', 'obras', 'y', 'se', 'arrepintió', 'Dios', 'del', 'mal'];
    expect(findRuns(words, ['Dios'])).toEqual([2, 8]);
    expect(locateRuns('Dios:2', words, 'es')).toEqual({ runs: [2, 8], right: 1 });
    expect(locateRuns('vio Dios', words, 'es')).toEqual({ runs: [1], right: 0 });
    expect(locateRuns('Dios obras', words, 'es')).toBeNull(); // not adjacent
    expect(nearestRun([2, 8], 11, 0.7)).toBe(1);
    expect(occurrenceRun(2, 2)).toBe(1);
    expect(occurrenceRun(2, 3)).toBe(0);
  });

  test('picks: S-both trusts an OL occurrence above 1, else the OL place, else the GL place', () => {
    const base = { runs: [2, 8], verseLength: 11 };

    expect(picks({
      ...base, occurrence: 2, ol: 0.1, gl: 0.1,
    }).both).toBe(1);
    expect(picks({
      ...base, occurrence: 1, ol: 0.8, gl: 0.1,
    }).both).toBe(1);
    expect(picks({
      ...base, occurrence: 1, ol: null, gl: 0.8,
    }).both).toBe(1);
    expect(picks({
      ...base, occurrence: 1, ol: null, gl: null,
    })).toEqual({
      occ: 0, first: 0, ol: 0, gl: 0, both: 0,
    });
  });

  test('glPlace finds the GL phrase by words', () => {
    expect(glPlace('God', 'And God saw their deeds, and God relented', 'en', 1)).toBeCloseTo(1 / 8);
    expect(glPlace('God', 'And God saw their deeds, and God relented', 'en', 2)).toBeCloseTo(6 / 8);
    expect(glPlace('Lord', 'And God saw', 'en', 1)).toBeNull();
  });

  (RUN ? test : test.skip)('measures the signals on the case files', () => {
    const files = fs.readdirSync(DATA_DIR).filter(f => f.endsWith('.json')).sort();
    const held = heldOutFiles(files.map(f => f.replace(/\.json$/, '')), ROOT);
    const { getBook } = makeOlBibleLoader(TC_HOME);
    const cases = [];
    let checks = 0;

    for (const file of files) {
      const base = file.replace(/\.json$/, '');
      const fileCases = JSON.parse(fs.readFileSync(path.join(DATA_DIR, file), 'utf8'));
      addGlVerses(fileCases, TC_HOME);
      checks += fileCases.length;

      for (const c of fileCases) {
        const wordList = getWordList(c.verse || '');
        const located = c.expected?.[0] && locateRuns(c.expected[0], wordList, c.targetLang);

        if (located && located.runs.length > 1) {
          const occurrence = c.contextId?.occurrence || 1;
          const entry = {
            id: `${base}/${c.id}`, file: base, lang: c.targetLang, heldOut: held.has(base),
            runs: located.runs, right: located.right, verseLength: wordList.length, occurrence,
            ol: olPlace(c.contextId, getBook(c.contextId?.reference?.bookId)),
            gl: glPlace(c.glPhrase, c.glVerse, c.glLang, occurrence),
          };
          entry.picks = picks(entry);
          cases.push(entry);
        }
      }
    }

    const byLang = {};

    cases.forEach(c => {
      (byLang[c.lang] = byLang[c.lang] || []).push(c);
    });

    const summary = {
      checks, repeated: cases.length,
      withOl: cases.filter(c => c.ol !== null).length,
      withGl: cases.filter(c => c.gl !== null).length,
      all: rates(cases),
      heldOut: rates(cases.filter(c => c.heldOut)),
      byLang: Object.fromEntries(Object.entries(byLang).map(([lang, list]) => [lang, rates(list)])),
    };
    fs.mkdirSync(OUT_DIR, { recursive: true });
    fs.writeFileSync(path.join(OUT_DIR, 'cases.json'), JSON.stringify(cases));
    fs.writeFileSync(path.join(OUT_DIR, 'summary.json'), `${JSON.stringify(summary, null, 1)}\n`);

    const line = (name, r) => `${name.padEnd(10)} ${String(r.cases).padStart(6)}  ` + SIGNALS.map(s =>
      `${s} ${(100 * r[s].right / r.cases).toFixed(1)}%${s === 'occ' ? '' : ` (${r[s].onlySignal}/${r[s].onlyOcc} p ${r[s].p.toPrecision(2)})`}`).join('  ');

    console.log([
      `repeated-run checks: ${cases.length} of ${checks}; OL place found ${summary.withOl}, GL place ${summary.withGl}`,
      'signal: right; (right only with it / only with occ, p)',
      line('all', summary.all), line('held out', summary.heldOut),
      ...Object.entries(summary.byLang).sort((a, b) => b[1].cases - a[1].cases).map(([lang, r]) => line(lang, r)),
    ].join('\n'));
  }, 3600000);
});
