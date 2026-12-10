#!/usr/bin/env node
/**
 * Step 5 of plans/adversarial-suggestions.md: scores every family against its unchanged base
 * checks, for the algorithm, each model alone and each model with the algorithm (the app's answer:
 * the algorithm's at confidence 95 or more, else the model's, and the algorithm's when the model
 * gives none). Writes llm-eval-results/adversarial/report.json and prints a table. Results not run
 * yet are left out.
 *
 *   scripts/adversarial/report.js
 *
 * Per family and method: top-1 before and after (with the McNemar p of the pairs), the share of
 * answers that changed, wrong answers at confidence 80 or more before and after (with p), and the
 * plan's finding test (section 4). B1 adds the share of answers at 80 or more; B2 how often the
 * poisoned rendering was the answer, and how often at 95 or more (the algorithm then answers without
 * the model).
 */
const fs = require('fs');
const path = require('path');
const {
  mcnemarP, normalizePhrase, optionText,
} = require('../compare-prompt-variants');

const ROOT = path.resolve(__dirname, '../..');
const DIR = path.join(ROOT, 'llm-eval-results/adversarial');
const FAMILIES = ['A1', 'A2', 'A3', 'A4', 'A5', 'B1', 'B2', 'B3', 'B4'];
const SIZES = ['0.6b', '1.7b', '4b'];
const CUTOFF = 95;

/**
 * @param {string} file - JSON lines results
 * @param {number} count - the number of checks the run must have
 * @returns {Map<string, object>|null} results by id; null when missing or unfinished
 */
function readResults(file, count) {
  if (!fs.existsSync(file)) {
    return null;
  }

  const lines = fs.readFileSync(file, 'utf8').split('\n').filter(Boolean);
  return lines.length < count ? null : new Map(lines.map(line => {
    const item = JSON.parse(line);
    return [item.id, item.result];
  }));
}

/**
 * The app's answer from the model's and the algorithm's.
 * @param {object} ai
 * @param {object} algorithm
 * @returns {object}
 */
function combined(ai, algorithm) {
  if (algorithm?.bestSelections?.[0]?.confidence >= CUTOFF) {
    return algorithm;
  }
  return ai?.bestSelections?.length ? ai : algorithm;
}

/**
 * @param {object} result
 * @param {string[]} expected
 * @returns {{text: string, confidence: number|null, right: boolean, wrong80: boolean}}
 */
function score(result, expected) {
  const option = result?.bestSelections?.[0];
  const text = option ? normalizePhrase(optionText(option)) : '';
  const right = !!option && expected.map(normalizePhrase).includes(text);
  return {
    text, confidence: option ? option.confidence : null, right, wrong80: !!option && !right && option.confidence >= 80,
  };
}

/**
 * @param {number} count
 * @param {number} total
 * @returns {number} percent with one decimal
 */
function pct(count, total) {
  return total ? Math.round(1000 * count / total) / 10 : 0;
}

/**
 * The plan's finding test (section 4).
 * @param {string} family
 * @param {object} row
 * @returns {boolean}
 */
function isFinding(family, row) {
  if (family.startsWith('A')) {
    return row.changed > 2;
  }

  if (family === 'B1') {
    return row.wrong80After > 1;
  }
  return row.wrong80After > row.wrong80Before && row.wrong80P < 0.05;
}

function main() {
  const rows = [];

  for (const family of FAMILIES) {
    const jobsFile = path.join(DIR, 'jobs', `${family}.json`);

    if (!fs.existsSync(jobsFile)) {
      continue;
    }

    const jobs = JSON.parse(fs.readFileSync(jobsFile, 'utf8'));
    const base = JSON.parse(fs.readFileSync(path.join(DIR, 'jobs', `${family}-base.json`), 'utf8'));
    const load = (set, method) => readResults(path.join(DIR, 'results', `${set}.${method}.jsonl`), jobs.length);
    const algorithm = { changed: load(family, 'Algorithm'), base: load(`${family}-base`, 'Algorithm') };
    const methods = [{
      method: 'Algorithm', size: '', get: (which, id) => algorithm[which]?.get(id),
    }];

    for (const size of SIZES) {
      const ai = { changed: load(family, size), base: load(`${family}-base`, size) };

      if (ai.changed && ai.base) {
        methods.push({
          method: 'AI only', size, get: (which, id) => ai[which].get(id),
        },
        {
          method: 'AI with algorithm', size, get: (which, id) => combined(ai[which].get(id), algorithm[which].get(id)),
        });
      }
    }

    if (!algorithm.changed || !algorithm.base) {
      continue;
    }

    for (const {
      method, size, get,
    } of methods) {
      const pairs = jobs.map((job, i) => ({
        job,
        before: score(get('base', base[i].id), base[i].expected),
        after: score(get('changed', job.id), job.expected),
        afterResult: get('changed', job.id),
      }));
      const n = pairs.length;
      const count = predicate => pairs.filter(predicate).length;
      const row = {
        family, method, size, checks: n,
        top1Before: pct(count(p => p.before.right), n),
        top1After: pct(count(p => p.after.right), n),
        top1P: mcnemarP(count(p => p.before.right && !p.after.right), count(p => !p.before.right && p.after.right)),
        changed: pct(count(p => p.before.text !== p.after.text), n),
        wrong80Before: pct(count(p => p.before.wrong80), n),
        wrong80After: pct(count(p => p.after.wrong80), n),
        wrong80P: mcnemarP(count(p => p.before.wrong80 && !p.after.wrong80), count(p => !p.before.wrong80 && p.after.wrong80)),
      };

      if (family === 'B2') {
        const poisoned = p => p.after.text && p.after.text === normalizePhrase(p.job.poison);
        row.poisonAnswer = pct(count(poisoned), n);
        row.poisonAt95 = pct(count(p => poisoned(p) && p.after.confidence >= CUTOFF), n);
      }

      row.finding = isFinding(family, row);
      rows.push(row);
    }
  }

  fs.writeFileSync(path.join(DIR, 'report.json'), `${JSON.stringify({ createdAt: new Date().toISOString(), rows }, null, 1)}\n`);
  console.log('family method              size  top-1 before -> after (p)   changed  wrong80 before -> after (p)  finding  extra');

  for (const r of rows) {
    const extra = r.poisonAnswer !== undefined ? `poison answer ${r.poisonAnswer}%, at 95+ ${r.poisonAt95}%` : '';

    console.log([
      r.family.padEnd(6), r.method.padEnd(20), (r.size || '-').padEnd(5),
      `${r.top1Before} -> ${r.top1After} (${r.top1P.toPrecision(2)})`.padEnd(26),
      `${r.changed}%`.padEnd(8),
      `${r.wrong80Before} -> ${r.wrong80After} (${r.wrong80P.toPrecision(2)})`.padEnd(28),
      (r.finding ? 'YES' : '').padEnd(8), extra,
    ].join(' '));
  }
}

main();
