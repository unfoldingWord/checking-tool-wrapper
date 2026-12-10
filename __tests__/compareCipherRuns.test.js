/* eslint-env jest */
/**
 * Compares the runs of the cipher versions of plans/cipher-language.md (Steps 4 and 6) with the plain
 * version, check by check. For each version folder in `llmTrainingData/cipher/` (see
 * `buildCipherCases.test.js`) and each case file, it reads `results/<file>_<label>.results.json`,
 * decodes the ciphered answers with `keys.json`, and writes them as
 * `results/<file>_<label>.decoded.results.json`, which `scripts/compare-prompt-variants.js` can compare
 * with the plain run on the plain cases. Then it prints, per version and file, the top-1 (from the
 * run's summary) and how many checks got answers, occurrences or confidences different from plain.
 *
 * Skipped unless `CIPHER_COMPARE=1`; run it with `npm run compare:cipher-runs`, e.g.
 *   CIPHER_COMPARE_SAME=1 npm run compare:cipher-runs                    # algorithm (Step 4)
 *   CIPHER_COMPARE_LABEL=<model>_ol-same npm run compare:cipher-runs      # an AI run (Step 6)
 * With `CIPHER_COMPARE_SAME=1` the test fails if any check differs (the algorithm must give the same
 * answers on every version: a difference means the cipher has a bug).
 *
 * Environment variables:
 *   CIPHER_COMPARE        set to 1 to run
 *   CIPHER_COMPARE_DIR    the cipher folder (default llmTrainingData/cipher)
 *   CIPHER_COMPARE_LABEL  the part of the result file names after the case file (default
 *                         Algorithm_ol-same)
 *   CIPHER_COMPARE_SAME   set to 1 to fail on any difference
 *
 * jest is used because it is the repo's only babel runner; Node's `fs` is used because `fs-extra` is
 * mocked globally.
 */
import fs from 'fs';
import path from 'path';
import { cipherFromKey } from './helpers/cipherLanguage';

const env = process.env;
const RUN = env.CIPHER_COMPARE === '1';
const DIR = path.resolve(__dirname, '..', env.CIPHER_COMPARE_DIR || 'llmTrainingData/cipher');
const LABEL = env.CIPHER_COMPARE_LABEL || 'Algorithm_ol-same';
const SAME = env.CIPHER_COMPARE_SAME === '1';

const readJson = file => JSON.parse(fs.readFileSync(file, 'utf8'));

/**
 * A result with every selection text changed by `change`.
 * @param {object} result - one entry of a `.results.json`
 * @param {function(string): string} change
 * @returns {object}
 */
function mapResultText(result, change) {
  const options = result.result?.bestSelections;

  if (!options) {
    return result;
  }
  return {
    ...result,
    result: {
      ...result.result,
      bestSelections: options.map(option => ({
        ...option,
        selections: (option.selections || []).map(selection => ({ ...selection, text: change(selection.text) })),
      })),
    },
  };
}

/** what must match between versions: each option's texts, occurrences and confidence, and the flags */
const answerOf = ({ result = {} }) => JSON.stringify({
  options: (result.bestSelections || []).map(({ selections = [], confidence }) =>
    [selections.map(({ text, occurrence }) => [text, occurrence]), confidence]),
  error: !!result.error,
  algorithmFirst: !!result.algorithmFirst,
  algorithmFallback: !!result.algorithmFallback,
});

const describeIfRun = RUN ? describe : describe.skip;

describeIfRun('compare the cipher runs with plain', () => {
  test('decodes and compares every version', () => {
    const keys = readJson(path.join(DIR, 'keys.json'));
    const versions = fs.readdirSync(DIR).filter(name => fs.existsSync(path.join(DIR, name, 'results'))).sort();
    expect(versions).toContain('plain');

    const caseFiles = fs.readdirSync(path.join(DIR, 'plain')).filter(file => file.endsWith('.json'))
      .map(file => file.replace(/\.json$/, '')).sort();
    const rows = [];
    let different = 0;

    for (const file of caseFiles) {
      const lang = file.replace(/-nohist$/, '');
      const resultsOf = version => path.join(DIR, version, 'results', `${file}_${LABEL}.results.json`);
      const summaryOf = version => path.join(DIR, version, 'results', `${file}_${LABEL}.summary.json`);

      if (!fs.existsSync(resultsOf('plain'))) {
        continue;
      }

      const plain = new Map(readJson(resultsOf('plain')).map(result => [result.id, result]));

      for (const version of versions) {
        if (!fs.existsSync(resultsOf(version))) {
          continue;
        }

        let results = readJson(resultsOf(version));
        const key = keys[version]?.keys[lang];

        if (key) {
          const { decode } = cipherFromKey(key);
          results = results.map(result => mapResultText(result, decode));
          fs.writeFileSync(resultsOf(version).replace(/\.results\.json$/, '.decoded.results.json'),
            `${JSON.stringify(results, null, 2)}\n`);
        }

        const differ = results.filter(result => !plain.has(result.id) ||
          answerOf(result) !== answerOf(plain.get(result.id))).length + Math.max(0, plain.size - results.length);
        const summary = fs.existsSync(summaryOf(version)) ? readJson(summaryOf(version)) : {};

        if (version !== 'plain') {
          different += differ;
        }
        rows.push([file, version, results.length, summary.top1, summary.cases ?
          `${(100 * summary.top1 / summary.cases).toFixed(1)}%` : '', version === 'plain' ? '' : differ]);
      }
    }

    const header = ['file', 'version', 'checks', 'top1', 'top1 %', 'differ from plain'];
    const widths = header.map((h, i) => Math.max(h.length, ...rows.map(row => String(row[i] ?? '').length)));
    const line = row => row.map((cell, i) => String(cell ?? '').padEnd(widths[i])).join('  ');
    console.log([`cipher runs (${LABEL}), ${DIR}`, line(header), ...rows.map(line)].join('\n'));

    if (SAME) {
      expect(different).toBe(0);
    }
  });
});

describe('compareCipherRuns', () => {
  test('the answer key ignores timing and sees the options', () => {
    const a = {
      id: 'x', result: { bestSelections: [{ selections: [{ text: 'fe', occurrence: 1 }], confidence: 80 }] }, elapsedMs: 1,
    };
    const b = { ...a, elapsedMs: 2 };
    const c = { id: 'x', result: { bestSelections: [{ selections: [{ text: 'fe', occurrence: 2 }], confidence: 80 }] } };
    expect(answerOf(a)).toBe(answerOf(b));
    expect(answerOf(a)).not.toBe(answerOf(c));
    expect(mapResultText(a, t => t.toUpperCase()).result.bestSelections[0].selections[0].text).toBe('FE');
  });
});
