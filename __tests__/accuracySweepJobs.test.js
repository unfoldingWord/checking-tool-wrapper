/* eslint-env jest */
/**
 * Builds the requests of the accuracy sweeps (plans/accuracy-history-spreadsheet.md, Step 2): every
 * case of `llmTrainingData/*.json` as the request `getBestSelections` gets, with and without
 * history, and the fixed sample the AI runs on. Each sweep's code (in its own git worktree, see
 * `scripts/accuracy-sweep/`) answers the same requests, so the sweeps compare the code, not the
 * data.
 *
 *   ACCURACY_SWEEP_JOBS=1 npx jest __tests__/accuracySweepJobs.test.js
 *
 * Writes to `llm-eval-results/accuracy-sweeps/jobs/` (git-ignored):
 *   known-hist.json, known-nohist.json   the languages in training projects, with and without history
 *   tamil-hist.json, tamil-nohist.json   Tamil (`ta_*` files), in no training project
 *   sample.json                          the case ids the AI runs on, and how they were drawn
 * Each request file is a list of `{ id, file, expected, options }`: `options` is what
 * `testCaseToSelectionOptions` builds, with the case's same-project original-language history
 * (`LLM_TRAINING_OL_HISTORY=same`) and words with glosses. Older code ignores the fields it does
 * not know. No-history ids end in `#nohist`.
 *
 * Settings:
 *   ACCURACY_SWEEP_JOBS          set to 1 to build
 *   ACCURACY_SWEEP_DATA_DIR      case files (default llmTrainingData)
 *   ACCURACY_SWEEP_OUT_DIR       output (default llm-eval-results/accuracy-sweeps/jobs)
 *   ACCURACY_SWEEP_SAMPLE_CAP    cases per file in the AI sample (default 300; Tamil keeps all)
 *   ACCURACY_SWEEP_SAMPLE_SEED   seed of the sample (default 20261130)
 *   ACCURACY_SWEEP_OL_HISTORY    `same` (default) or `books`: also the history of each project's other
 *                                books, as the app reads it (sweep S8+; LLM_TRAINING_TC_HOME, default
 *                                ~/translationCore); default output then jobs-books
 */
import fs from 'fs';
import os from 'os';
import path from 'path';
import { testCaseToSelectionOptions } from './helpers/suggestionsHelpers';
import { buildRunOlHistories } from './helpers/olHistoryHelpers';
import {
  seededShuffle, toEvalCase, withoutHistory,
} from './helpers/promptEvalCases';

const env = process.env;
const BUILD = env.ACCURACY_SWEEP_JOBS === '1';
const ROOT = path.resolve(__dirname, '..');
const DATA_DIR = path.resolve(ROOT, env.ACCURACY_SWEEP_DATA_DIR || 'llmTrainingData');
const OUT_DIR = path.resolve(ROOT, env.ACCURACY_SWEEP_OUT_DIR ||
  `llm-eval-results/accuracy-sweeps/${env.ACCURACY_SWEEP_OL_HISTORY === 'books' ? 'jobs-books' : 'jobs'}`);
const SAMPLE_CAP = Number(env.ACCURACY_SWEEP_SAMPLE_CAP || 300);
const SAMPLE_SEED = Number(env.ACCURACY_SWEEP_SAMPLE_SEED || 20261130);
const OL_MODE = env.ACCURACY_SWEEP_OL_HISTORY || 'same';
const TC_HOME = env.LLM_TRAINING_TC_HOME || path.join(os.homedir(), 'translationCore');

/**
 * Whether a case file is Tamil, the language in no training project.
 * @param {string} file - case file name, with or without `.json`
 * @returns {boolean}
 */
export function isTamilFile(file) {
  return file.startsWith('ta_');
}

/**
 * Draws the AI sample: up to `cap` cases per file in a seeded random order, every case of the
 * files `keepAll` accepts.
 * @param {Object<string, string[]>} idsByFile - case ids by file
 * @param {object} options
 * @param {number} options.cap - cases per file
 * @param {number} options.seed - seed of the order
 * @param {function(string): boolean} [options.keepAll] - files kept whole
 * @returns {string[]} the sampled ids, file by file in name order
 */
export function drawSample(idsByFile, {
  cap, seed, keepAll = () => false,
}) {
  return Object.keys(idsByFile).sort().flatMap(file => (keepAll(file) ?
    idsByFile[file] :
    seededShuffle(idsByFile[file], seed).slice(0, cap)));
}

/**
 * The request of one case, as the sweep runner sends it.
 * @param {object} evalCase - a case of {@link toEvalCase}, maybe {@link withoutHistory}
 * @param {Map} [olHistories] - from `buildRunOlHistories`
 * @returns {{id: string, file: string, expected: string[], options: object}}
 */
export function toSweepJob(evalCase, olHistories) {
  const options = testCaseToSelectionOptions(evalCase, { olHistories });

  for (const key of Object.keys(options)) {
    if (options[key] === undefined || options[key] === null) {
      delete options[key];
    }
  }
  return {
    id: evalCase.id, file: evalCase.sourceFile, expected: evalCase.expected, options,
  };
}

describe('accuracy sweep requests', () => {
  test('drawSample caps each file, keeps the listed files whole and is repeatable', () => {
    const idsByFile = {
      a: ['a1', 'a2', 'a3', 'a4'], ta_x: ['t1', 't2', 't3'], b: ['b1'],
    };
    const options = {
      cap: 2, seed: 7, keepAll: isTamilFile,
    };
    const sample = drawSample(idsByFile, options);

    expect(sample.filter(id => id.startsWith('a'))).toHaveLength(2);
    expect(sample.filter(id => id.startsWith('t'))).toEqual(['t1', 't2', 't3']);
    expect(sample).toContain('b1');
    expect(drawSample(idsByFile, options)).toEqual(sample);
  });

  test('toSweepJob keeps the request fields and drops empty ones', () => {
    const evalCase = toEvalCase({
      id: 'c1', verse: 'la fe', targetLang: 'es', glPhrase: 'faith', glLang: 'en',
      expected: ['fe'], history: { faith: { fe: 2 } },
    }, 'es_x');
    const job = toSweepJob(evalCase);

    expect(job).toMatchObject({
      id: 'es_x/c1', file: 'es_x', expected: ['fe'],
      options: {
        verseText: 'la fe', alignedGLText: 'faith', selectionsData: { selections: { faith: { fe: 2 } } },
      },
    });
    expect(Object.keys(job.options)).not.toContain('llmQueryUrl');
    expect(toSweepJob(withoutHistory(evalCase)).options.selectionsData).toEqual({ selections: {} });
  });

  (BUILD ? test : test.skip)('writes the requests and the sample', () => {
    const files = fs.readdirSync(DATA_DIR).filter(f => f.endsWith('.json')).sort();
    const sets = {
      'known-hist': [], 'known-nohist': [], 'tamil-hist': [], 'tamil-nohist': [],
    };
    const idsByFile = {};
    const cache = new Map();

    for (const file of files) {
      const base = file.replace(/\.json$/, '');
      const cases = JSON.parse(fs.readFileSync(path.join(DATA_DIR, file), 'utf8')).map(c => toEvalCase(c, base));
      const olHistories = buildRunOlHistories(cases, DATA_DIR, cache, { mode: OL_MODE, tcHome: TC_HOME });
      const lang = isTamilFile(base) ? 'tamil' : 'known';

      sets[`${lang}-hist`].push(...cases.filter(c => Object.keys(c.history || {}).length)
        .map(c => toSweepJob(c, olHistories)));
      sets[`${lang}-nohist`].push(...cases.map(c => toSweepJob(withoutHistory(c))));
      idsByFile[base] = cases.map(c => c.id);
    }
    fs.mkdirSync(OUT_DIR, { recursive: true });

    for (const [name, jobs] of Object.entries(sets)) {
      fs.writeFileSync(path.join(OUT_DIR, `${name}.json`), JSON.stringify(jobs));
      console.log(`accuracy sweep requests: ${name} ${jobs.length}`);
    }

    const ids = drawSample(idsByFile, {
      cap: SAMPLE_CAP, seed: SAMPLE_SEED, keepAll: isTamilFile,
    });

    fs.writeFileSync(path.join(OUT_DIR, 'sample.json'), `${JSON.stringify({
      cap: SAMPLE_CAP, seed: SAMPLE_SEED, keptWhole: 'ta_*', files: files.length, count: ids.length, ids,
    }, null, 1)}\n`);
    console.log(`accuracy sweep sample: ${ids.length} cases (with history; the no-history ids add #nohist)`);
  }, 3600000);
});
