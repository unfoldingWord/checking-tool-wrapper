/* eslint-env jest */
/**
 * Builds the requests of the adversarial pass (plans/adversarial-suggestions.md, Step 2) from the
 * accuracy sweeps' requests with history (`llm-eval-results/accuracy-sweeps/jobs/known-hist.json`
 * and `tamil-hist.json`, from `__tests__/accuracySweepJobs.test.js`), held-out checks only.
 *
 *   ADVERSARIAL_JOBS=1 npx jest __tests__/adversarialJobs.test.js
 *
 * For each family of `__tests__/helpers/adversarialFamilies.js`, the checks are taken in a seeded
 * order and changed until there are ADVERSARIAL_KNOWN known-language and ADVERSARIAL_TAMIL Tamil
 * checks the family could change. Writes to `llm-eval-results/adversarial/jobs/` (git-ignored):
 *   <family>.json       the changed requests (ids end in #<family>)
 *   <family>-base.json  the same checks unchanged, with their own ids
 *   sample.json         every id, for `scripts/accuracy-sweep/run-sweep.js`
 *   manifest.json       counts per family, and how many checks each family could not change
 *   examples.txt        5 checks per family before and after, to read (plan, section 6)
 *
 * Settings: ADVERSARIAL_KNOWN (default 1000), ADVERSARIAL_TAMIL (500), ADVERSARIAL_SEED (20261201),
 * ADVERSARIAL_SOURCE_DIR (llm-eval-results/accuracy-sweeps/jobs), ADVERSARIAL_OUT_DIR.
 */
import fs from 'fs';
import path from 'path';
import { FAMILIES, heldOutFiles } from './helpers/adversarialFamilies';
import { seededRandom, seededShuffle } from './helpers/promptEvalCases';

const env = process.env;
const BUILD = env.ADVERSARIAL_JOBS === '1';
const ROOT = path.resolve(__dirname, '..');
const SOURCE_DIR = path.resolve(ROOT, env.ADVERSARIAL_SOURCE_DIR || 'llm-eval-results/accuracy-sweeps/jobs');
const OUT_DIR = path.resolve(ROOT, env.ADVERSARIAL_OUT_DIR || 'llm-eval-results/adversarial/jobs');
const KNOWN = Number(env.ADVERSARIAL_KNOWN || 1000);
const TAMIL = Number(env.ADVERSARIAL_TAMIL || 500);
const SEED = Number(env.ADVERSARIAL_SEED || 20261201);

/**
 * Changes checks with one family, in a seeded order, until `limit` are changed.
 * @param {function} family
 * @param {Array<object>} jobs - candidate requests
 * @param {Map<string, Array<object>>} byFile - every request of each case file, for the family's context
 * @param {number} limit
 * @param {number} seed
 * @returns {{changed: Array<object>, base: Array<object>, skipped: number}}
 */
export function applyFamily(family, jobs, byFile, limit, seed) {
  const random = seededRandom(seed);
  const changed = [];
  const base = [];
  let skipped = 0;

  for (const job of seededShuffle(jobs, seed)) {
    if (changed.length >= limit) {
      break;
    }

    const result = family(job, (byFile.get(job.file) || []).filter(other => other.id !== job.id), random);

    if (result) {
      changed.push(result);
      base.push(job);
    } else {
      skipped++;
    }
  }
  return {
    changed, base, skipped,
  };
}

/**
 * A short before/after of one changed check, for examples.txt.
 * @param {object} before
 * @param {object} after
 * @returns {string}
 */
function describeChange(before, after) {
  const lines = [`${after.id}  (GL "${before.options.alignedGLText}")`];

  if (before.options.verseText !== after.options.verseText) {
    lines.push(`  verse before: ${before.options.verseText}`, `  verse after:  ${after.options.verseText}`);
  } else {
    lines.push(`  verse: ${before.options.verseText}`);
  }

  const history = job => JSON.stringify(job.options.selectionsData?.selections || {});

  if (history(before) !== history(after)) {
    lines.push(`  history before: ${history(before)}`, `  history after:  ${history(after)}`);
  }
  lines.push(`  expected: ${JSON.stringify(before.expected)} -> ${JSON.stringify(after.expected)}`);

  for (const extra of ['poison', 'punctuation', 'distractors']) {
    if (after[extra]) {
      lines.push(`  ${extra}: ${JSON.stringify(after[extra])}`);
    }
  }
  return lines.join('\n');
}

describe('adversarial requests', () => {
  test('applyFamily stops at the limit and counts the checks it could not change', () => {
    const jobs = [1, 2, 3, 4, 5].map(n => ({
      id: `f/${n}`, file: 'f', n,
    }));
    const evenOnly = job => (job.n % 2 ? null : { ...job, id: `${job.id}#X` });
    const {
      changed, base, skipped,
    } = applyFamily(evenOnly, jobs, new Map(), 5, 1);

    expect(changed.map(j => j.id).sort()).toEqual(['f/2#X', 'f/4#X']);
    expect(base.map(j => j.id).sort()).toEqual(['f/2', 'f/4']);
    expect(skipped).toBe(3);
    expect(applyFamily(evenOnly, jobs, new Map(), 1, 1).changed).toHaveLength(1);
  });

  (BUILD ? test : test.skip)('writes the requests', () => {
    const read = name => JSON.parse(fs.readFileSync(path.join(SOURCE_DIR, `${name}.json`), 'utf8'));
    const known = read('known-hist');
    const tamil = read('tamil-hist');
    const held = heldOutFiles([...new Set([...known, ...tamil].map(job => job.file))], ROOT);
    const byFile = new Map();

    for (const job of [...known, ...tamil]) {
      byFile.set(job.file, [...(byFile.get(job.file) || []), job]);
    }

    const pools = { known: known.filter(job => held.has(job.file)), tamil: tamil.filter(job => held.has(job.file)) };
    const manifest = {
      createdAt: new Date().toISOString(), seed: SEED, limits: { known: KNOWN, tamil: TAMIL },
      heldOutFiles: [...held].sort(), pools: { known: pools.known.length, tamil: pools.tamil.length }, families: {},
    };
    const ids = [];
    const examples = [];
    fs.mkdirSync(OUT_DIR, { recursive: true });

    Object.entries(FAMILIES).forEach(([id, family], f) => {
      const parts = {
        known: applyFamily(family, pools.known, byFile, KNOWN, SEED + f),
        tamil: applyFamily(family, pools.tamil, byFile, TAMIL, SEED + 100 + f),
      };
      const changed = [...parts.known.changed, ...parts.tamil.changed];
      const base = [...parts.known.base, ...parts.tamil.base];

      fs.writeFileSync(path.join(OUT_DIR, `${id}.json`), JSON.stringify(changed));
      fs.writeFileSync(path.join(OUT_DIR, `${id}-base.json`), JSON.stringify(base));
      ids.push(...changed.map(job => job.id), ...base.map(job => job.id));
      manifest.families[id] = {
        known: parts.known.changed.length, tamil: parts.tamil.changed.length,
        skippedKnown: parts.known.skipped, skippedTamil: parts.tamil.skipped,
      };
      examples.push(`== ${id} (${family.name}): ${changed.length} checks`,
        ...changed.slice(0, 3).concat(parts.tamil.changed.slice(0, 2)).map(after =>
          describeChange(base[changed.indexOf(after)], after)), '');
      console.log(`adversarial ${id}: ${parts.known.changed.length} known, ${parts.tamil.changed.length} Tamil`);
    });
    fs.writeFileSync(path.join(OUT_DIR, 'sample.json'), JSON.stringify({ ids: [...new Set(ids)] }));
    fs.writeFileSync(path.join(OUT_DIR, 'manifest.json'), `${JSON.stringify(manifest, null, 1)}\n`);
    fs.writeFileSync(path.join(OUT_DIR, 'examples.txt'), examples.join('\n'));
  }, 3600000);
});
