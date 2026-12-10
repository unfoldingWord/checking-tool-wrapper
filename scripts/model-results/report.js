#!/usr/bin/env node
/**
 * Scores the release models against R0v8 on the benchmark, Tamil and Old Testament test sets, check by
 * check, and the en_ugl v0 → v0.2 gloss check, into llm-eval-results/model-results.json for
 * llmTraining/model_results_sheet.py (spreadsheets/model-results.xlsx). Results not run yet are left
 * out. Run from the repo folder:
 *
 *   scripts/model-results/report.js
 *
 * Top-1 is scored as the app shows it (`scoreRun` of scripts/compare-prompt-variants.js: the algorithm's
 * answer when the AI gives none). Every comparison uses the same prompt on both sides: the release
 * models' no-history runs with the ORIGINAL WORDS line are the `-ol` runs for the 1.7B and 4B (their
 * plain runs on the benchmark and Tamil predate the line; the OT set was only scored with it); the with-history sets are the `-sv` ones (no same-verse history).
 */
const fs = require('fs');
const path = require('path');
const { mcnemarP, scoreRun } = require('../compare-prompt-variants');

const ROOT = path.resolve(__dirname, '../..');
const EVAL = path.join(ROOT, 'llm-eval-results');
const SETS = [
  {
    dir: 'benchmark', file: 'bench-test-sv', label: 'Benchmark', history: 'with history',
  },
  {
    dir: 'benchmark', file: 'bench-test-nohist', label: 'Benchmark', history: 'no history', olRelease: true,
  },
  {
    dir: 'tamil', file: 'tamil-test-sv', label: 'Tamil (untrained language)', history: 'with history',
  },
  {
    dir: 'tamil', file: 'tamil-test-nohist', label: 'Tamil (untrained language)', history: 'no history', olRelease: true,
  },
  {
    dir: 'ot-test', file: 'ot-test', label: 'Old Testament (1 Samuel, Vietnamese Ruth)', history: 'with history',
  },
  {
    dir: 'ot-test', file: 'ot-test-nohist', label: 'Old Testament (1 Samuel, Vietnamese Ruth)', history: 'no history',
  },
];
const MODELS = [
  {
    size: '0.6B', release: 'uw-tw-qwen3-0.6b-r0v7-q6_k', releaseName: 'R0v7', candidate: 'uw-tw-qwen3-0.6b-r0v8-q6_k',
  },
  {
    size: '1.7B', release: 'uw-tw-qwen3-1.7b-r0v6-q5_k_m', releaseName: 'R0v6', candidate: 'uw-tw-qwen3-1.7b-r0v8-q5_k_m',
  },
  {
    size: '4B', release: 'uw-tw-qwen3-4b-r0v6-q5_k_m', releaseName: 'R0v6', candidate: 'uw-tw-qwen3-4b-r0v8-q5_k_m',
  },
];

const readJson = file => JSON.parse(fs.readFileSync(file, 'utf8'));

/**
 * The results file of a model on a set, or null.
 * @param {object} set
 * @param {string} model - alias
 * @param {boolean} [ol] - the `-ol` run (release 1.7B and 4B, no history)
 * @returns {Array|null}
 */
function results(set, model, ol = false) {
  const file = path.join(EVAL, set.dir, 'cases/results', `${set.file}_${model}${ol ? '-ol' : ''}_prompt-baseline.results.json`);
  return fs.existsSync(file) ? readJson(file) : null;
}

function main() {
  const rows = [];

  for (const set of SETS) {
    const cases = readJson(path.join(EVAL, set.dir, 'cases', `${set.file}.json`));
    const algorithm = new Map(readJson(path.join(EVAL, set.dir, 'cases/results', `${set.file}_Algorithm.results.json`))
      .map(item => [item.id, item.result]));
    const scores = run => new Map(scoreRun(cases, run, algorithm).filter(Boolean).map(s => [s.id, s]));

    for (const model of MODELS) {
      // the release 1.7B and 4B were scored on these no-history sets before the ORIGINAL WORDS line too
      const useOl = set.olRelease && model.size !== '0.6B';
      const releaseRun = results(set, model.release, useOl);
      const candidateRun = results(set, model.candidate);
      const release = releaseRun && scores(releaseRun);
      const candidate = candidateRun && scores(candidateRun);
      const row = {
        set: set.label, history: set.history, size: model.size, release: model.releaseName, checks: cases.length,
      };

      if (release) {
        row.releaseTop1 = [...release.values()].filter(s => s.right).length / release.size;
        row.releaseWrong80 = [...release.values()].filter(s => !s.right && s.confidence >= 80).length / release.size;
      }

      if (candidate) {
        row.candidateTop1 = [...candidate.values()].filter(s => s.right).length / candidate.size;
        row.candidateWrong80 = [...candidate.values()].filter(s => !s.right && s.confidence >= 80).length / candidate.size;
      }

      if (release && candidate) {
        let onlyRelease = 0;
        let onlyCandidate = 0;

        for (const [id, a] of release) {
          const b = candidate.get(id);

          if (b && a.right && !b.right) {
            onlyRelease++;
          } else if (b && !a.right && b.right) {
            onlyCandidate++;
          }
        }
        Object.assign(row, {
          onlyRelease, onlyCandidate, p: mcnemarP(onlyRelease, onlyCandidate),
        });
      }
      rows.push(row);
    }
  }

  // en_ugl v0 -> v0.2 (brief_modern): the no-history checks whose ORIGINAL WORDS line changes
  const gloss = [];
  const glossDir = path.join(EVAL, 'gloss-v02');
  const glossModels = [
    ['0.6B R0v7', 'uw-tw-qwen3-0.6b-r0v7-q6_k'], ['0.6B R0v8', 'uw-tw-qwen3-0.6b-r0v8-q6_k'],
    ['1.7B R0v6', 'uw-tw-qwen3-1.7b-r0v6-q5_k_m'], ['1.7B R0v8', 'uw-tw-qwen3-1.7b-r0v8-q5_k_m'],
    ['4B R0v6', 'uw-tw-qwen3-4b-r0v6-q5_k_m'], ['4B R0v8', 'uw-tw-qwen3-4b-r0v8-q5_k_m'],
  ];

  for (const [name, model] of glossModels) {
    const counts = {
      model: name, checks: 0, rightV0: 0, rightV02: 0, changed: 0,
    };
    let found = true;

    for (const set of ['bench-gloss-nohist', 'tamil-gloss-nohist']) {
      const casesFile = path.join(glossDir, 'cases', `${set}.json`);
      const files = ['v0', 'v0.2'].map(lex => path.join(glossDir, `results-${lex}`, `${set}_${model}_prompt-baseline.results.json`));

      if (!fs.existsSync(casesFile) || !files.every(f => fs.existsSync(f))) {
        found = false;
        break;
      }

      const cases = readJson(casesFile);
      const [v0, v02] = files.map(f => new Map(scoreRun(cases, readJson(f), new Map()).filter(Boolean).map(s => [s.id, s])));

      for (const c of cases) {
        counts.checks++;
        counts.rightV0 += v0.get(c.id)?.right ? 1 : 0;
        counts.rightV02 += v02.get(c.id)?.right ? 1 : 0;
      }

      // answers that changed: compare the top answers' text
      const answers = f => new Map(readJson(f).map(x => [x.id, JSON.stringify(x.result?.bestSelections?.[0]?.selections || [])]));
      const [a0, a2] = files.map(answers);
      counts.changed += cases.filter(c => a0.get(c.id) !== a2.get(c.id)).length;
    }

    if (found) {
      gloss.push(counts);
    }
  }

  const out = path.join(EVAL, 'model-results.json');

  fs.writeFileSync(out, `${JSON.stringify({
    createdAt: new Date().toISOString(), rows, gloss,
  }, null, 1)}\n`);
  console.log(`model-results.json: ${rows.length} rows (${rows.filter(r => r.candidateTop1 !== undefined).length} with R0v8), ` +
    `${gloss.length} gloss rows`);
}

main();
