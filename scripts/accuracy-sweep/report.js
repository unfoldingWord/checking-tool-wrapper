#!/usr/bin/env node
/**
 * Scores the accuracy sweeps (plans/accuracy-history-spreadsheet.md, Step 5) into one long table,
 * `llm-eval-results/accuracy-sweeps/table.json`, which `llmTraining/accuracy_sheet.py` turns into the
 * spreadsheet. Run it from the repo folder; results still running are left out (rerun it later).
 *
 *   scripts/accuracy-sweep/report.js
 *
 * For each sweep of `sweeps.json`, subset (`known-hist`, `known-nohist`, `tamil-hist`, `tamil-nohist`),
 * split and method, the top-1 (the first suggestion is one of the expected answers, compared as
 * `scripts/compare-prompt-variants.js` compares them), wrong answers with confidence 80 or more, and
 * checks with no answer:
 * - **Algorithm:** the sweep's algorithm results.
 * - **AI only:** the model's answer for every check (the runs asked the AI for every check); no
 *   answer counts as wrong.
 * - **AI with algorithm:** what the sweep's app showed: the algorithm's answer when its top
 *   confidence is at least the sweep's cutoff, else the AI's, and the algorithm's when the AI gave none.
 * Splits: `held out` is the checks of the case files no released fine-tune (D3, R0v2, R0v6, R0v7)
 * trained on, read from each `llmTrainingData/finetune-<release>/manifest.json` (`byProject` train and
 * valid); `trained on` the rest; `all` both. Every Tamil check is held out.
 * Changes: for each row, the checks right only in the previous sweep and only in this one (the same
 * checks in every sweep), with an exact McNemar p.
 */
const fs = require('fs');
const path = require('path');
const {
  mcnemarP, normalizePhrase, optionText,
} = require('../compare-prompt-variants');

const ROOT = path.resolve(__dirname, '../..');
const OUT = path.join(ROOT, 'llm-eval-results/accuracy-sweeps');
const RELEASES = ['d3', 'r0v2', 'r0v6', 'r0v7'];
const SETS = ['known-hist', 'known-nohist', 'tamil-hist', 'tamil-nohist'];
const SIZES = ['0.6b', '1.7b', '4b'];
const SUBSET_LABELS = {
  'known-hist': 'Known languages, with history',
  'known-nohist': 'Known languages, no history',
  'tamil-hist': 'Tamil, with history',
  'tamil-nohist': 'Tamil, no history',
};

/**
 * Reads a JSON lines results file into a Map by id, or null when it is missing or incomplete.
 * @param {string} file
 * @param {number} expectedCount - the number of checks the run must have
 * @returns {Map<string, object>|null}
 */
function readResults(file, expectedCount) {
  if (!fs.existsSync(file)) {
    return null;
  }

  const lines = fs.readFileSync(file, 'utf8').split('\n').filter(Boolean);

  if (lines.length < expectedCount) {
    return null;
  }
  return new Map(lines.map(line => {
    const item = JSON.parse(line);
    return [item.id, item.result];
  }));
}

/**
 * The case files no released fine-tune trained on.
 * @param {string[]} files - case file names without `.json`
 * @returns {Set<string>}
 */
function heldOutFiles(files) {
  const trained = new Set();

  for (const release of RELEASES) {
    const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, `llmTrainingData/finetune-${release}/manifest.json`), 'utf8'));
    const projects = [...Object.keys(manifest.byProject.train || {}), ...Object.keys(manifest.byProject.valid || {})];

    for (const file of files) {
      if (projects.some(project => file === project || file.startsWith(`${project}_`))) {
        trained.add(file);
      }
    }
  }
  return new Set(files.filter(file => !trained.has(file)));
}

/**
 * Scores one check's answer.
 * @param {object|undefined} result - `{bestSelections}` from `getBestSelections`
 * @param {string[]} expected - normalized expected answers
 * @returns {{right: boolean, wrong80: boolean, none: boolean}}
 */
function scoreAnswer(result, expected) {
  const option = result?.bestSelections?.[0];

  if (!option) {
    return {
      right: false, wrong80: false, none: true,
    };
  }

  const right = expected.includes(normalizePhrase(optionText(option)));
  return {
    right, wrong80: !right && option.confidence >= 80, none: false,
  };
}

/**
 * The answer the sweep's app showed for one check.
 * @param {object|undefined} aiResult
 * @param {object|undefined} algorithmResult
 * @param {number|null} cutoff - the sweep's algorithm-first confidence; null for none
 * @returns {object|undefined} the result whose first option was shown
 */
function combined(aiResult, algorithmResult, cutoff) {
  const algorithmTop = algorithmResult?.bestSelections?.[0]?.confidence;

  if (cutoff !== null && algorithmTop >= cutoff) {
    return algorithmResult;
  }
  return aiResult?.bestSelections?.length ? aiResult : algorithmResult;
}

function main() {
  const { sweeps } = JSON.parse(fs.readFileSync(path.join(__dirname, 'sweeps.json'), 'utf8'));
  const sample = new Set(JSON.parse(fs.readFileSync(path.join(OUT, 'jobs/sample.json'), 'utf8')).ids);
  const jobsBySet = {};
  const files = new Set();

  for (const set of SETS) {
    jobsBySet[set] = JSON.parse(fs.readFileSync(path.join(OUT, 'jobs', `${set}.json`), 'utf8'))
      .filter(job => sample.has(job.id.replace(/#nohist$/, '')))
      .map(job => ({
        id: job.id, file: job.file, expected: job.expected.map(normalizePhrase),
      }));
    jobsBySet[set].forEach(job => files.add(job.file));
  }

  const heldOut = heldOutFiles([...files]);
  const splitOf = job => (heldOut.has(job.file) ? 'held out' : 'trained on');
  const rows = [];
  // right/wrong per check of the previous sweep, by row key, for the changes
  const previous = new Map();
  const missing = [];

  for (const sweep of sweeps) {
    for (const set of SETS) {
      const jobs = jobsBySet[set];
      const resultsDir = path.join(OUT, 'results', sweep.id);
      const algorithm = readResults(path.join(resultsDir, `${set}.Algorithm.jsonl`), jobs.length);

      if (!algorithm) {
        missing.push(`${sweep.id} ${set} Algorithm`);
        continue;
      }

      const methods = [{
        method: 'Algorithm', size: '', model: 'algorithm', answer: id => algorithm.get(id),
      }];

      for (const size of SIZES) {
        const ai = readResults(path.join(resultsDir, `${set}.${size}.jsonl`), jobs.length);
        const model = path.basename(sweep.models[size], '.gguf');

        if (!ai) {
          missing.push(`${sweep.id} ${set} ${size}`);
          continue;
        }
        methods.push({
          method: 'AI only', size, model, answer: id => ai.get(id),
        }, {
          method: 'AI with algorithm', size, model, answer: id => combined(ai.get(id), algorithm.get(id), sweep.cutoff),
        });
      }

      for (const {
        method, size, model, answer,
      } of methods) {
        const scored = jobs.map(job => ({ job, ...scoreAnswer(answer(job.id), job.expected) }));
        const splits = set.startsWith('tamil') ? ['held out'] : ['held out', 'trained on', 'all'];

        for (const split of splits) {
          const inSplit = scored.filter(s => split === 'all' || splitOf(s.job) === split);
          const key = [set, split, method, size].join('|');
          const rights = new Map(inSplit.map(s => [s.job.id, s.right]));
          const before = previous.get(key);
          let change = {};

          if (before) {
            let onlyBefore = 0;
            let onlyAfter = 0;

            for (const [id, right] of rights) {
              if (before.rights.get(id) && !right) {
                onlyBefore++;
              } else if (!before.rights.get(id) && right) {
                onlyAfter++;
              }
            }
            change = {
              previousSweep: before.sweep, onlyBefore, onlyAfter, p: mcnemarP(onlyBefore, onlyAfter),
            };
          }
          previous.set(key, { sweep: sweep.id, rights });
          rows.push({
            sweep: sweep.id, date: sweep.date, set, subset: SUBSET_LABELS[set], split, method, size, model,
            cases: inSplit.length,
            top1: inSplit.filter(s => s.right).length,
            wrong80: inSplit.filter(s => s.wrong80).length,
            noAnswer: inSplit.filter(s => s.none).length,
            ...change,
          });
        }
      }
    }
  }

  const table = {
    createdAt: new Date().toISOString(),
    sample: { checks: sample.size, heldOutFiles: [...heldOut].sort() },
    sweeps,
    missing,
    rows,
  };
  fs.writeFileSync(path.join(OUT, 'table.json'), `${JSON.stringify(table, null, 1)}\n`);
  console.log(`table.json: ${rows.length} rows; ${heldOut.size} held-out files; not yet done: ${missing.length ? missing.join(', ') : 'none'}`);
}

main();
