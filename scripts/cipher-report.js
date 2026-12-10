#!/usr/bin/env node
/**
 * Scores the cipher runs of plans/cipher-language.md (Step 6) against the plain version.
 *
 *   node scripts/cipher-report.js [MODEL...]     MODEL e.g. uw-tw-qwen3-1.7b or qwen3-4b-2507-stock (default: every model run)
 *
 * For each model, source language and version (`code`, `cipher`, `cipher2`), with history and without,
 * it runs scripts/compare-prompt-variants.js on the plain cases (plain run as A, the version's run as
 * B, decoded by `npm run compare:cipher-runs`, with the plain algorithm results for the app's
 * fallback) and reads top-1, wrong answers at confidence 80 or more and the paired McNemar p. It also
 * counts top answers with a word that is not in the verse, and scores the AI alone (`scoreAiOnly`: the checks
 * sent to the AI, no algorithm fallback; the `ai*` fields). "all" pools every language (written to
 * llmTrainingData/cipher/pooled/). Prints Markdown tables and writes llmTrainingData/cipher/report.json.
 * Run `npm run compare:cipher-runs` with CIPHER_COMPARE_LABEL=<model>_ol-same for each model first.
 */
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const { mcnemarP, scoreRun } = require('./compare-prompt-variants');

const DIR = path.join(__dirname, '..', 'llmTrainingData', 'cipher');
const LABEL = '_ol-same';
const readJson = file => JSON.parse(fs.readFileSync(file, 'utf8'));
const writeJson = (file, data) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(data));
};

const langs = fs.readdirSync(path.join(DIR, 'plain')).filter(f => f.endsWith('.json') && !f.includes('-nohist'))
  .map(f => f.replace(/\.json$/, '')).sort();
const models = process.argv.slice(2).length ? process.argv.slice(2) :
  [...new Set(fs.readdirSync(path.join(DIR, 'plain', 'results'))
    .map(f => (f.match(/_((?:uw-|qwen)[^_]+)_ol-same\.results\.json$/) || [])[1]).filter(Boolean))].sort();

/** the result file of a run; ciphered runs are read decoded */
function resultsFile(version, file, model) {
  const base = path.join(DIR, version, 'results', `${file}_${model}${LABEL}`);
  return fs.existsSync(`${base}.decoded.results.json`) ? `${base}.decoded.results.json` : `${base}.results.json`;
}

/** the words of a text, as a loose check (split on spaces and punctuation) */
const words = text => (text || '').normalize('NFC').split(/[\s\p{P}]+/u).filter(Boolean);

/** top answers with a word not in the (plain) verse */
function notInVerse(cases, results) {
  const verses = new Map(cases.map(c => [c.id, new Set(words(c.verse))]));
  return results.filter(r => {
    const top = r.result?.bestSelections?.[0];
    const verse = verses.get(r.id);
    return top && verse && top.selections.some(s => words(s.text).some(w => !verse.has(w)));
  }).length;
}

/**
 * The AI alone, on the checks sent to it: the checks the algorithm answered first (confidence 95 or more) are
 * left out, and an empty AI answer counts as wrong (no algorithm fallback). The algorithm is scored on the
 * same checks for comparison. Plain and ciphered runs send the same checks, as the algorithm's answers match.
 */
function scoreAiOnly(files) {
  const cases = readJson(files.cases);
  const a = readJson(files.a);
  const b = readJson(files.b);
  const asked = new Set(a.filter(r => r.result && !r.result.algorithmFirst).map(r => r.id));
  const askedCases = cases.filter(c => asked.has(c.id));
  const none = new Map();
  const score = results => scoreRun(askedCases, results.filter(r => !r.result?.algorithmFirst), none)
    .filter(Boolean);
  const scoredA = score(a);
  const scoredB = score(b);
  const algorithm = scoreRun(askedCases, readJson(files.algorithm), none).filter(Boolean);
  const right = scored => scored.filter(s => s.right).length;
  const wrong80 = scored => scored.filter(s => !s.right && s.confidence !== null && s.confidence >= 80).length;
  const rightA = new Set(scoredA.filter(s => s.right).map(s => s.id));
  const rightB = new Set(scoredB.filter(s => s.right).map(s => s.id));
  const onlyA = [...rightA].filter(id => !rightB.has(id)).length;
  const onlyB = [...rightB].filter(id => !rightA.has(id)).length;
  return {
    aiChecks: askedCases.length,
    aiAlgorithmTop: right(algorithm),
    aiTopA: right(scoredA),
    aiTopB: right(scoredB),
    aiEmptyA: scoredA.filter(s => s.aiEmpty).length,
    aiEmptyB: scoredB.filter(s => s.aiEmpty).length,
    aiWrong80A: wrong80(scoredA),
    aiWrong80B: wrong80(scoredB),
    aiP: askedCases.length ? mcnemarP(onlyA, onlyB) : null,
  };
}

/** runs compare-prompt-variants and reads the B column */
function compare(casesFile, aFile, bFile, algorithmFile) {
  const out = execFileSync('node', [path.join(__dirname, 'compare-prompt-variants.js'), '-a', algorithmFile,
    casesFile, aFile, bFile], { encoding: 'utf8', maxBuffer: 1 << 26 });
  // the values after a row's label (labels hold numbers too: 'top-1', 'wrong at >= 80')
  const row = name => (out.split('\n').find(line => line.startsWith(name)) || '').slice(name.length);
  const nums = line => (line.match(/\d+(\.\d+)?(e-?\d+)?/g) || []).map(Number);
  const [aTop, , bTop] = nums(row('top-1'));
  const [aWrong80, bWrong80] = nums(row('wrong at >= 80'));
  const paired = row('paired:');
  return {
    cases: nums(row('cases'))[0], aTop, bTop, aWrong80, bWrong80,
    onlyA: Number((paired.match(/right only in A (\d+)/) || [])[1]),
    onlyB: Number((paired.match(/right only in B (\d+)/) || [])[1]),
    p: (paired.match(/McNemar p ([\d.e-]+)/) || [])[1],
  };
}

/** the case, run and algorithm files of one language or of all languages pooled */
function filesFor(lang, hist, version, model) {
  const file = hist ? lang : `${lang}-nohist`;

  if (lang !== 'all') {
    return {
      cases: path.join(DIR, 'plain', `${file}.json`),
      a: resultsFile('plain', file, model),
      b: resultsFile(version, file, model),
      algorithm: path.join(DIR, 'plain', 'results', `${file}_Algorithm${LABEL}.results.json`),
    };
  }

  const pooled = path.join(DIR, 'pooled', `${model}-${version}-${hist ? 'hist' : 'nohist'}`);
  const each = langs.map(l => filesFor(l, hist, version, model));
  const join = key => each.flatMap(f => readJson(f[key]));
  writeJson(`${pooled}-cases.json`, join('cases'));
  writeJson(`${pooled}-a.json`, join('a'));
  writeJson(`${pooled}-b.json`, join('b'));
  writeJson(`${pooled}-algorithm.json`, join('algorithm'));
  return {
    cases: `${pooled}-cases.json`, a: `${pooled}-a.json`, b: `${pooled}-b.json`, algorithm: `${pooled}-algorithm.json`,
  };
}

const pct = (n, total) => `${(100 * n / total).toFixed(1)}%`;
const report = [];

for (const model of models) {
  for (const hist of [true, false]) {
    const versions = ['code', 'cipher', 'cipher2']
      .filter(v => fs.existsSync(resultsFile(v, hist ? langs[0] : `${langs[0]}-nohist`, model)));
    const lines = [
      `\n### ${model}, ${hist ? 'with history' : 'no history'}\n`,
      `| Language | Checks | Algorithm | Plain | ${versions.map(v => `${v} | wrong ≥80`).join(' | ')} | Plain wrong ≥80 |`,
      `|---|---|---|---|${versions.map(() => '---|---').join('|')}|---|`,
    ];

    for (const lang of [...langs, 'all']) {
      const cells = [];
      let first;

      for (const version of versions) {
        const files = filesFor(lang, hist, version, model);
        const scored = compare(files.cases, files.a, files.b, files.algorithm);
        const cases = readJson(files.cases);
        const algorithmTop = hist ? compare(files.cases, files.algorithm, files.algorithm, files.algorithm).aTop : 0;
        scored.notInVerseA = notInVerse(cases, readJson(files.a));
        scored.notInVerseB = notInVerse(cases, readJson(files.b));
        report.push({
          model, hist, lang, version, algorithmTop, ...scored, ...scoreAiOnly(files),
        });
        first = first || { ...scored, algorithmTop };
        cells.push(`${pct(scored.bTop, scored.cases)} (p ${scored.p}) | ${scored.bWrong80}`);
      }
      lines.push(`| ${lang} | ${first.cases} | ${hist ? pct(first.algorithmTop, first.cases) : '—'} | ` +
        `${pct(first.aTop, first.cases)} | ${cells.join(' | ')} | ${first.aWrong80} |`);
    }
    console.log(lines.join('\n'));
  }
}

const notIn = report.filter(r => r.notInVerseA || r.notInVerseB);
console.log(`\nTop answers with a word not in the verse: ${notIn.length ? notIn.map(r =>
  `${r.model} ${r.lang}${r.hist ? '' : '-nohist'} plain ${r.notInVerseA}, ${r.version} ${r.notInVerseB}`).join('; ') : 'none'}`);
writeJson(path.join(DIR, 'report.json'), report);
