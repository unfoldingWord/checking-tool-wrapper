/* eslint-env jest */
/**
 * Builds the case files of plans/cipher-language.md (Step 3) in `llmTrainingData/cipher/` (git-ignored),
 * one folder per version of the same checks:
 *   plain/     the real text, normalized to NFC, so it differs from the cipher only in its letters
 *   code/      the same text with the private-use language code (`qaa` for Tamil, ...)
 *   cipher/    ciphered text with the private-use code (key seed `DEFAULT_CIPHER_SEED`)
 *   cipher2/   the same with a second key (seed + 1), to check the result does not depend on the key
 * Each folder has `<lang>.json` (the sampled checks, with history) and `<lang>-nohist.json` (the same
 * with no history), and `sources/`, the whole source files of that version, which the runner reads for
 * the original-language history (`LLM_TRAINING_OL_SOURCE_DIR`). `keys.json` has each cipher's keys, to
 * decode the answers, and `manifest.json` the settings and counts.
 *
 * Each source language's whole files are ciphered first, with one key made from all of their text;
 * then the same check ids are sampled for every version (`CIPHER_SOURCES` in
 * `helpers/cipherLanguage.js`: 1,000 of Tamil and of Arabic, all of the others; seeded). The build
 * checks that every version has the same ids and that each ciphered case decodes back to the plain one.
 *
 * Skipped unless `CIPHER_CASES_BUILD=1`; run it with `npm run build:cipher-cases`. Then run each
 * version, e.g.
 *   LLM_TRAINING_DATA_DIR=llmTrainingData/cipher/plain LLM_TRAINING_OL_SOURCE_DIR=llmTrainingData/cipher/plain/sources \
 *     LLM_TRAINING_OL_HISTORY=same npm run run:llm-training-data
 *
 * Environment variables:
 *   CIPHER_CASES_BUILD     set to 1 to build
 *   CIPHER_CASES_DATA_DIR  training data folder (default llmTrainingData)
 *   CIPHER_CASES_OUT_DIR   output folder (default llmTrainingData/cipher)
 *
 * jest is used because it is the repo's only babel runner; Node's `fs` is used because `fs-extra` is
 * mocked globally.
 */
import fs from 'fs';
import path from 'path';
import { execSync } from 'child_process';
import {
  caseTargetTexts, CIPHER_SOURCES, cipherFromKey, DEFAULT_CIPHER_SEED, makeCipherKey, mapCaseTargetText,
} from './helpers/cipherLanguage';
import {
  projectOfFile, seededShuffle, toEvalCase, withoutHistory,
} from './helpers/promptEvalCases';

const env = process.env;
const BUILD = env.CIPHER_CASES_BUILD === '1';
const ROOT = path.resolve(__dirname, '..');
const DATA_DIR = path.resolve(ROOT, env.CIPHER_CASES_DATA_DIR || 'llmTrainingData');
const OUT_DIR = path.resolve(ROOT, env.CIPHER_CASES_OUT_DIR || 'llmTrainingData/cipher');

/** the seed of the check sample */
const SAMPLE_SEED = 20261204;

/** the versions built; `seed` makes a ciphered one */
const VERSIONS = [
  { name: 'plain' },
  { name: 'code', privateCode: true },
  {
    name: 'cipher', privateCode: true, seed: DEFAULT_CIPHER_SEED,
  },
  {
    name: 'cipher2', privateCode: true, seed: DEFAULT_CIPHER_SEED + 1,
  },
];

const nfc = text => text.normalize('NFC');

const readJson = file => JSON.parse(fs.readFileSync(file, 'utf8'));

const writeJson = (file, data) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `${JSON.stringify(data, null, 2)}\n`);
};

/**
 * The source files of a language, without `.json`.
 * @param {string[]} projects
 * @returns {string[]}
 */
function sourceFilesOf(projects) {
  return fs.readdirSync(DATA_DIR)
    .filter(file => file.endsWith('.json') && projects.includes(projectOfFile(file.replace(/\.json$/, ''))))
    .map(file => file.replace(/\.json$/, ''))
    .sort();
}

const describeIfBuild = BUILD ? describe : describe.skip;

describeIfBuild('build the cipher case files', () => {
  test('builds every version', () => {
    const manifest = {
      plan: 'plans/cipher-language.md',
      built: new Date().toISOString(),
      commit: execSync('git rev-parse --short HEAD', { cwd: ROOT }).toString().trim(),
      sampleSeed: SAMPLE_SEED,
      versions: VERSIONS,
      languages: {},
    };
    const keys = {};

    for (const [lang, {
      code, sample, projects,
    }] of Object.entries(CIPHER_SOURCES)) {
      const files = sourceFilesOf(projects);
      expect(files.length).toBeGreaterThan(0);

      const plainSources = Object.fromEntries(files.map(file =>
        [file, readJson(path.join(DATA_DIR, `${file}.json`)).map(testCase => mapCaseTargetText(testCase, nfc))]));
      const allIds = files.flatMap(file => plainSources[file].map(testCase => `${file}/${testCase.id}`));
      expect(new Set(allIds).size).toBe(allIds.length);

      const chosen = new Set(sample ? seededShuffle(allIds, SAMPLE_SEED).slice(0, sample) : allIds);
      const texts = Object.values(plainSources).flat().flatMap(caseTargetTexts);
      const caseIds = {};

      manifest.languages[lang] = {
        code, projects, files, checks: allIds.length, sampled: chosen.size,
      };

      for (const version of VERSIONS) {
        let change = nfc;

        if (version.seed !== undefined) {
          const key = makeCipherKey(texts, version.seed);
          keys[version.name] = keys[version.name] || { seed: version.seed, keys: {} };
          keys[version.name].keys[lang] = key;
          change = cipherFromKey(key).encode;
        }

        const cases = [];

        for (const file of files) {
          const sources = plainSources[file].map(testCase =>
            mapCaseTargetText(testCase, change, version.privateCode ? code : testCase.targetLang));
          writeJson(path.join(OUT_DIR, version.name, 'sources', `${file}.json`), sources);
          cases.push(...sources.map(testCase => toEvalCase(testCase, file)).filter(c => chosen.has(c.id)));
        }
        writeJson(path.join(OUT_DIR, version.name, `${lang}.json`), cases);
        writeJson(path.join(OUT_DIR, version.name, `${lang}-nohist.json`), cases.map(withoutHistory));
        caseIds[version.name] = cases;
      }

      // the same checks in every version, and each cipher decodes back to the plain text
      const plain = caseIds.plain;
      expect(plain.length).toBe(chosen.size);

      for (const version of VERSIONS) {
        const cases = caseIds[version.name];
        expect(cases.map(c => c.id)).toEqual(plain.map(c => c.id));

        const decode = version.seed !== undefined ? cipherFromKey(keys[version.name].keys[lang]).decode : t => t;

        cases.forEach((testCase, i) => {
          expect(mapCaseTargetText(testCase, decode, plain[i].targetLang)).toEqual(plain[i]);
        });
      }
      console.log(`${lang}: ${files.length} files, ${allIds.length} checks, ${chosen.size} sampled`);
    }
    writeJson(path.join(OUT_DIR, 'keys.json'), keys);
    writeJson(path.join(OUT_DIR, 'manifest.json'), manifest);
  });
});

describe('buildCipherCases', () => {
  test('every source language has a distinct private-use code', () => {
    const codes = Object.values(CIPHER_SOURCES).map(source => source.code);
    expect(new Set(codes).size).toBe(codes.length);
    codes.forEach(code => expect(code).toMatch(/^q[a-t][a-z]$/));
  });
});
