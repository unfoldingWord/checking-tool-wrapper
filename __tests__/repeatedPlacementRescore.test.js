/* eslint-env jest */
/**
 * Step 4 of plans/repeated-words-placement.md: re-places the saved answers of the accuracy sweep's S8
 * runs (`llm-eval-results/accuracy-sweeps/results/S8/`) with `placeSelectionsInVerse` and the
 * original-language place, and rescores them; no model runs.
 *
 *   REPEATED_PLACEMENT_RESCORE=1 npx jest --no-watchman __tests__/repeatedPlacementRescore.test.js
 *
 * The saved answers were already moved by the check's occurrence (`moveSelectionsToOccurrence`), so
 * each is first put back on the first run of its words, then placed by the new rule. The verse's own
 * alignment is not used (the expected answers come from it). Prints top-1 and wrong answers at 80+,
 * before and after, for the algorithm, each model alone and with the algorithm (cutoff 95), on the
 * sweep sample, held out and all; writes `llm-eval-results/repeated-placement/rescore.json`.
 */
import fs from 'fs';
import os from 'os';
import path from 'path';
import {
  getWordList, normalizeForCompare, placeSelectionsInVerse,
} from '../src/utils/checkingSuggestionsUtils';
import { getCheckOlPlace } from '../src/utils/originalLanguageUtils';
import { normalizePhrase, optionText } from '../scripts/compare-prompt-variants';
import { makeOlBibleLoader } from './helpers/olHistoryHelpers';
import { heldOutFiles } from './helpers/adversarialFamilies';

const RUN = process.env.REPEATED_PLACEMENT_RESCORE === '1';
const ROOT = path.resolve(__dirname, '..');
const SWEEP = path.join(ROOT, 'llm-eval-results/accuracy-sweeps');
const SETS = ['known-hist', 'known-nohist', 'tamil-hist', 'tamil-nohist'];
const METHODS = ['Algorithm', '0.6b', '1.7b', '4b'];
const CUTOFF = 95;

/**
 * The selections put back on the first run of their words (the inverse of moving them), when they
 * are an adjacent run of verse words; otherwise unchanged.
 * @param {Array<{text: string, occurrence: number}>} selections
 * @param {string[]} wordList
 * @param {string} langId
 * @returns {Array<{text: string, occurrence: number}>}
 */
export function toFirstRun(selections, wordList, langId) {
  const positions = (selections || []).map(({ text, occurrence }) => {
    let seen = 0;
    return wordList.findIndex(word => word === text && ++seen === (occurrence || 1));
  });

  if (!positions.length || positions.some((p, i) => p < 0 || (i && p !== positions[i - 1] + 1))) {
    return selections;
  }

  const normalized = wordList.map(word => normalizeForCompare(word, langId));
  const runWords = positions.map(p => normalized[p]);
  const start = normalized.findIndex((_, s) => runWords.every((word, o) => normalized[s + o] === word));
  return runWords.map((_, offset) => {
    const text = wordList[start + offset];
    let occurrence = 0;

    for (let i = 0; i <= start + offset; i++) {
      occurrence += wordList[i] === text ? 1 : 0;
    }
    return { text, occurrence };
  });
}

describe('repeated-words placement rescoring', () => {
  test('toFirstRun puts a moved selection back on the first run', () => {
    const verse = ['Y', 'vio', 'Dios', 'y', 'Dios', 'del'];
    expect(toFirstRun([{ text: 'Dios', occurrence: 2 }], verse, 'es')).toEqual([{ text: 'Dios', occurrence: 1 }]);
    expect(toFirstRun([{ text: 'vio', occurrence: 1 }], verse, 'es')).toEqual([{ text: 'vio', occurrence: 1 }]);
  });

  (RUN ? test : test.skip)('rescores the S8 answers', () => {
    const { getBook } = makeOlBibleLoader(path.join(os.homedir(), 'translationCore'));
    const sample = new Set(JSON.parse(fs.readFileSync(path.join(SWEEP, 'jobs/sample.json'), 'utf8')).ids);
    const rows = [];

    for (const set of SETS) {
      const jobs = JSON.parse(fs.readFileSync(path.join(SWEEP, 'jobs', `${set}.json`), 'utf8'))
        .filter(job => sample.has(job.id.replace(/#nohist$/, '')));
      const held = heldOutFiles([...new Set(jobs.map(job => job.file))], ROOT);
      const read = method => new Map(fs.readFileSync(path.join(SWEEP, 'results/S8', `${set}.${method}.jsonl`), 'utf8')
        .split('\n').filter(Boolean).map(line => {
          const item = JSON.parse(line);
          return [item.id, item.result];
        }));
      const results = Object.fromEntries(METHODS.map(method => [method, read(method)]));

      const placed = (result, job) => {
        const option = result?.bestSelections?.[0];

        if (!option) {
          return result;
        }

        const lang = job.options.targetLanguageDetails.id;
        const wordList = getWordList(job.options.verseText);
        const olPlace = getCheckOlPlace(job.options.contextId, getBook(job.options.contextId?.reference?.bookId));
        const selections = placeSelectionsInVerse(toFirstRun(option.selections, wordList, lang), wordList,
          { occurrence: job.options.contextId?.occurrence, olPlace }, lang);
        return { ...result, bestSelections: [{ ...option, selections }, ...result.bestSelections.slice(1)] };
      };

      const score = (result, job) => {
        const option = result?.bestSelections?.[0];
        const right = !!option && job.expected.map(normalizePhrase).includes(normalizePhrase(optionText(option)));
        return { right, wrong80: !!option && !right && option.confidence >= 80 };
      };

      const combined = (ai, algorithm) => {
        const algorithmFirst = algorithm?.bestSelections?.[0]?.confidence >= CUTOFF;
        return algorithmFirst || !ai?.bestSelections?.length ? algorithm : ai;
      };

      const methods = [['Algorithm', '', job => results.Algorithm.get(job.id)]];

      ['0.6b', '1.7b', '4b'].forEach(size => methods.push(
        ['AI only', size, job => results[size].get(job.id)],
        ['AI with algorithm', size, job => combined(results[size].get(job.id), results.Algorithm.get(job.id))],
      ));

      for (const [method, size, get] of methods) {
        for (const split of ['all', 'held out']) {
          const inSplit = jobs.filter(job => split === 'all' || held.has(job.file));
          const before = inSplit.map(job => score(get(job), job));
          // re-place each source before combining, as the app places after both paths answer
          const after = inSplit.map(job => {
            if (method === 'AI with algorithm') {
              const ai = placed(results[size].get(job.id), job);
              const algorithm = placed(results.Algorithm.get(job.id), job);
              return score(combined(ai, algorithm), job);
            }
            return score(placed(get(job), job), job);
          });
          const count = (list, key) => list.filter(s => s[key]).length;

          rows.push({
            set, split, method, size, checks: inSplit.length,
            top1Before: count(before, 'right'), top1After: count(after, 'right'),
            wrong80Before: count(before, 'wrong80'), wrong80After: count(after, 'wrong80'),
          });
        }
      }
    }
    fs.mkdirSync(path.join(ROOT, 'llm-eval-results/repeated-placement'), { recursive: true });
    fs.writeFileSync(path.join(ROOT, 'llm-eval-results/repeated-placement/rescore.json'), `${JSON.stringify(rows, null, 1)}\n`);
    const pct = (n, d) => `${(100 * n / d).toFixed(1)}%`;

    console.log(rows.filter(r => r.split === 'all' || r.set.endsWith('hist')).map(r =>
      `${r.set.padEnd(13)} ${r.split.padEnd(9)} ${`${r.method} ${r.size}`.padEnd(23)} top-1 ${pct(r.top1Before, r.checks)} -> ${pct(r.top1After, r.checks)}` +
      `  wrong80 ${pct(r.wrong80Before, r.checks)} -> ${pct(r.wrong80After, r.checks)}`).join('\n'));
  }, 3600000);
});
