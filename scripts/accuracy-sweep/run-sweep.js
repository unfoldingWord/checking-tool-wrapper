#!/usr/bin/env node
/**
 * Runs one sweep's code on the accuracy sweep requests (plans/accuracy-history-spreadsheet.md,
 * Step 2). The code is a past commit's `src`, compiled to `lib` in its own git worktree by
 * `scripts/accuracy-sweep/worktree.sh`; the requests are from `__tests__/accuracySweepJobs.test.js`.
 * Plain Node (20 or later, for `fetch`), so the old code calls the AI server over HTTP as it did
 * without translationCore. Every run, algorithm and AI, uses the cases of `jobs/sample.json`, so
 * the algorithm, AI-only and combined numbers are on the same checks.
 *
 * Usage:
 *   scripts/accuracy-sweep/run-sweep.js --lib DIR --set SET --out FILE [--limit N]
 *     [--url URL --model MODEL]
 *   --lib     the worktree's compiled `lib` folder
 *   --set     known-hist, known-nohist, tamil-hist or tamil-nohist
 *   --out     results file (JSON lines: { id, result, elapsedMs }); a rerun skips the ids it has
 *   --limit   only the first N requests (smoke tests)
 *   --url, --model  AI server and model id; without them the algorithm path is run. AI runs ask
 *             the AI for every case: `algorithmCertainConfidence` is 101, and `worktree.sh` patches
 *             commits whose cutoff cannot be set. The temperature is left to each commit's default.
 *   --jobs    requests folder (default llm-eval-results/accuracy-sweeps/jobs)
 * SWEEP_DEBUG=1 keeps the old code's console output (each query and answer).
 */
const fs = require('fs');
const path = require('path');

/**
 * Reads the command line into an object.
 * @param {string[]} argv - arguments after the script name
 * @returns {object}
 */
function parseArgs(argv) {
  const args = {};

  for (let i = 0; i < argv.length; i++) {
    args[argv[i].replace(/^--/, '')] = argv[++i];
  }
  return args;
}

/**
 * Loads the suggestions module of a compiled commit: `checkingSuggestionsUtils`, or its name before
 * 2026-11-14, `autoCheckingUtils`.
 * @param {string} libDir - the worktree's `lib` folder
 * @returns {object} the module
 */
function loadSuggestions(libDir) {
  // an import of tc-ui-toolkit requires its stylesheets, which jest stubs; plain Node does not
  require.extensions['.css'] = () => {};

  for (const name of ['checkingSuggestionsUtils', 'autoCheckingUtils']) {
    const file = path.resolve(libDir, 'utils', `${name}.js`);

    if (fs.existsSync(file)) {
      return require(file);
    }
  }
  throw new Error(`no suggestions module in ${libDir}/utils`);
}

/**
 * The ids already in a results file, so a rerun can resume.
 * @param {string} file - JSON lines results file
 * @returns {Set<string>}
 */
function doneIds(file) {
  if (!fs.existsSync(file)) {
    return new Set();
  }
  return new Set(fs.readFileSync(file, 'utf8').split('\n').filter(Boolean).map(line => JSON.parse(line).id));
}

async function main() {
  const args = parseArgs(process.argv.slice(2));

  if (!args.lib || !args.set || !args.out) {
    console.error('usage: run-sweep.js --lib DIR --set SET --out FILE [--limit N] [--url URL --model MODEL]');
    process.exit(2);
  }

  const jobsDir = path.resolve(args.jobs || 'llm-eval-results/accuracy-sweeps/jobs');
  let jobs = JSON.parse(fs.readFileSync(path.join(jobsDir, `${args.set}.json`), 'utf8'));

  // the same checks for every run (plans/accuracy-history-spreadsheet.md)
  const ids = new Set(JSON.parse(fs.readFileSync(path.join(jobsDir, 'sample.json'), 'utf8')).ids);
  jobs = jobs.filter(job => ids.has(job.id.replace(/#nohist$/, '')));

  if (args.limit) {
    jobs = jobs.slice(0, Number(args.limit));
  }

  const log = console.log;

  // the old code logs every query; keep the output to this script's own lines (SWEEP_DEBUG=1 keeps it)
  if (!process.env.SWEEP_DEBUG) {
    console.log = () => {};
    console.warn = () => {};
    console.info = () => {};
    console.debug = () => {};
  }

  const { getBestSelections } = loadSuggestions(args.lib);
  const done = doneIds(args.out);
  const aiSettings = args.url ? {
    llmQueryUrl: args.url, currentModel: args.model, algorithmCertainConfidence: 101,
  } : {};
  fs.mkdirSync(path.dirname(path.resolve(args.out)), { recursive: true });
  const out = fs.openSync(args.out, 'a');
  const start = Date.now();
  let count = 0;

  for (const job of jobs) {
    if (!done.has(job.id)) {
      const t0 = Date.now();
      let result;

      try {
        // eslint-disable-next-line no-await-in-loop
        const results = await getBestSelections([{ ...job.options, ...aiSettings }]);
        result = Array.isArray(results) ? results[0] : results;
      } catch (e) {
        result = { error: true, message: String(e?.message || e) };
      }
      fs.writeSync(out, `${JSON.stringify({
        id: job.id, result, elapsedMs: Date.now() - t0,
      })}\n`);
      count++;

      if (count % 500 === 0) {
        log(`${args.set}: ${count + done.size}/${jobs.length} (${((Date.now() - start) / count).toFixed(0)} ms each)`);
      }
    }
  }
  fs.closeSync(out);
  log(`${args.set}: ${jobs.length} requests, ${count} run now, ${done.size} from before, ${((Date.now() - start) / 1000).toFixed(0)} s`);
}

main().catch(e => {
  console.error(e);
  process.exit(1);
});
