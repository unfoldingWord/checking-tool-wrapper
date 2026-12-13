/* eslint-env jest */
/**
 * Scores the suggestion list the app shows in AI mode (Step 0 of plans/combined-suggestion-quality.md):
 * for each case of each set, the algorithm is run now with the real `getBestSelections`, the saved AI
 * run's answer is merged in with the real `mergeBestSelections` (or the algorithm's list is used alone
 * when it is certain or the AI gave nothing, as `getBestSelections` and `LlmRequestQueue` do), and the
 * list is scored: top-1, top-2, top-3, right answer anywhere, by path, and for checks with no right
 * option, how the closest option differs from the answer and whether it is one word off
 * (`helpers/mergedListHelpers.js`). `compare-prompt-variants.js` scores the AI's answer alone, without
 * the merge.
 *
 * Skipped unless `MERGED_LIST_SCORE=1`. Run it with `npm run score:merged-list`, e.g.
 *   MERGED_LIST_ROOT="/Volumes/T7-2nd/uW Llm Training/llm-eval-results" npm run score:merged-list
 *
 * Environment variables:
 *   MERGED_LIST_SCORE          set to 1 to run
 *   MERGED_LIST_ROOT           folder holding the sets (default llm-eval-results); a set `dir/name` is
 *                              read from `<root>/<dir>/cases/<name>.json`, and its AI runs from
 *                              `<root>/<dir>/cases/results/<name>_<model><suffix>.results.json`
 *   MERGED_LIST_SETS           space-separated `dir/name` sets (default
 *                              "benchmark/bench-test-sv ot-test/ot-test tamil/tamil-test-sv")
 *   MERGED_LIST_MODELS         space-separated model ids of the saved AI runs (default: the release
 *                              models, uw-tw-qwen3-0.6b-r0v7-q6_k uw-tw-qwen3-1.7b-r0v6-q5_k_m
 *                              uw-tw-qwen3-4b-r0v6-q5_k_m); a missing run file is reported and skipped.
 *                              `Algorithm` scores AI suggestions off: the algorithm's list alone
 *   MERGED_LIST_RESULT_SUFFIX  suffix of the AI run files after the model id (default _prompt-baseline)
 *   MERGED_LIST_OL_HISTORY     `same` or `books`: give the algorithm each case's original-language
 *                              history, as the app does (`buildRunOlHistories`, as in
 *                              run:llm-training-data); `books` also adds the other books' GL-keyed
 *                              history. Default: none, as the saved release runs were made
 *   MERGED_LIST_OL_SOURCE_DIR  folder of the training files the cases' `sourceFile` names, for
 *                              MERGED_LIST_OL_HISTORY (default llmTrainingData)
 *   MERGED_LIST_TC_HOME        translationCore folder, for `books` and the OL bibles of the placement
 *                              (default ~/translationCore)
 *   MERGED_LIST_PLACEMENT      `ol` (default) places repeated words as the app does when the verse is
 *                              not aligned: by where the original-language quote sits in its verse
 *                              (`getCheckOlPlace`, from the newest ugnt/uhb in MERGED_LIST_TC_HOME), else
 *                              by the check's occurrence. The algorithm gets it as `placement`, and the
 *                              saved AI answers (placed by occurrence when they were run) are placed
 *                              again (`placeOptionsAgain`). `none` keeps the occurrence only, as the
 *                              saved runs were made
 *   MERGED_LIST_CERTAIN        the algorithm's certain confidence (default ALGORITHM_CERTAIN_CONFIDENCE)
 *   MERGED_LIST_OUT            output folder (default llm-eval-results/merged-list); it gets
 *                              `<label>.report.txt`, `<label>.summary.json` (the tallies) and
 *                              `<label>.checks.jsonl` (one row per check and model: the list with
 *                              confidences and sources, the right rank, the miss kind)
 *   MERGED_LIST_EDGE_WORDS     the edge-word option `LlmRequestQueue` adds (`addEdgeWordOption`;
 *                              plans/combined-suggestion-quality.md, Step 2), with each project's counts
 *                              built from its cases' first expected answers as `Container.js` builds them
 *                              from saved selections: `all` (default; every other verse, a finished
 *                              project), `earlier` (only verses before the check, a project checked
 *                              from the start of the book) or `none`
 *   MERGED_LIST_AI_ALT         a file from `__tests__/aiSecondAnswer.test.js`: the AI's second answers from
 *                              token probabilities, for MERGED_LIST_AI_ALT_MODEL (default the 1.7B); each
 *                              row gets `aiAlts` (text, prob, right), and with MERGED_LIST_AI_ALT_MIN_PROB
 *                              the most likely one at or above it goes second, on the AI and fallback
 *                              paths, before the edge-word option (plans/combined-suggestion-quality.md,
 *                              Step 4)
 *   MERGED_LIST_EXPLAIN        set to 1 to run the algorithm with `explainAlgorithm` and add to each row of
 *                              `checks.jsonl` the algorithm's options with their `features` (`algorithm`)
 *                              the AI's options as placed (`aiOptions`) and the verse's words as the app
 *                              splits them (`verseWords`), for finding rules on the
 *                              list (plans/combined-suggestion-quality.md, Step 1)
 *   MERGED_LIST_LABEL          file name label (default `merged-list`, plus `_ol-<mode>` with OL history)
 */
import fs from 'fs';
import os from 'os';
import path from 'path';
import { addAiRunnerUpOption } from '../src/utils/aiRunnerUpUtils';
import {
  getBestSelections, getWordList, ALGORITHM_CERTAIN_CONFIDENCE,
} from '../src/utils/checkingSuggestionsUtils';
import { getCheckOlCount, getCheckOlPlace } from '../src/utils/originalLanguageUtils';
import { addEdgeWordOption, getEdgeWordsForVerse } from '../src/utils/edgeWordUtils';
import { testCaseToSelectionOptions, optionText } from './helpers/suggestionsHelpers';
import { buildRunOlHistories, makeOlBibleLoader } from './helpers/olHistoryHelpers';
import {
  LIST_PATHS, MISS_KINDS, ONE_WORD_KINDS,
  addToTally, buildAppList, parseAiAlts, buildCaseEdgeWordCounts, classifyMiss, edgeWordCountsBefore, edgeWordProjectOf, findOneWordOff, formatMergedListReport, newTally, placeOptionsAgain,
  rightRank, scoreList, toFirstRun, wordOverlap,
} from './helpers/mergedListHelpers';

const RUN = process.env.MERGED_LIST_SCORE === '1';
const REPO = path.join(__dirname, '..');
const resolve = dir => (path.isAbsolute(dir) ? dir : path.join(REPO, dir));
const words = value => (value || '').split(/\s+/).filter(Boolean);

const option = (text, confidence, extra = {}) => ({
  selections: words(text).map(word => {
    const [t, occurrence] = word.split(':');
    return { text: t, occurrence: Number(occurrence) || 1 };
  }),
  confidence,
  ...extra,
});
const texts = list => list.map(optionText);

describe('mergedListHelpers', () => {
  beforeEach(() => {
    jest.spyOn(console, 'log').mockImplementation(() => {});
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  test('buildAppList uses the algorithm alone when it is certain, even with an AI answer', () => {
    const built = buildAppList({
      algorithmOptions: [option('fe', 95)],
      aiResult: { bestSelections: [option('la fe', 99)] },
    });
    expect(built.path).toBe(LIST_PATHS.CERTAIN);
    expect(texts(built.list)).toEqual(['fe']);
    expect(built.list[0].isAlgorithmSuggestion).toBe(true);
  });

  test('buildAppList takes the certain confidence as given', () => {
    const built = buildAppList({
      algorithmOptions: [option('fe', 95)],
      aiResult: { bestSelections: [option('la fe', 99)] },
      certainConfidence: 100,
    });
    expect(built.path).toBe(LIST_PATHS.AI);
    expect(texts(built.list)).toEqual(['la fe', 'fe']);
  });

  test('buildAppList merges the AI options with the algorithm options', () => {
    const algorithmOptions = [option('amor', 60), option('fe', 40)];
    const built = buildAppList({ algorithmOptions, aiResult: { bestSelections: [option('fe', 75)] } });
    expect(built.path).toBe(LIST_PATHS.AI);
    expect(texts(built.list)).toEqual(['fe', 'amor']);
    expect(built.list[0]).toMatchObject({
      isAiSuggestion: true, isAlgorithmSuggestion: true, confidence: 75,
    });
    expect(algorithmOptions[1].isAlgorithmSuggestion).toBeUndefined(); // inputs are copied
  });

  test('buildAppList falls back to the algorithm when the AI gave nothing, and marks a run without an AI answer', () => {
    const algorithmOptions = [option('fe', 60)];
    expect(buildAppList({ algorithmOptions, aiResult: { bestSelections: [] } }).path).toBe(LIST_PATHS.FALLBACK);
    expect(buildAppList({ algorithmOptions, aiResult: { error: 'timeout' } }).path).toBe(LIST_PATHS.FALLBACK);
    expect(buildAppList({ algorithmOptions, aiResult: { algorithmFirst: true } }).path).toBe(LIST_PATHS.NO_AI_RUN);
    expect(buildAppList({ algorithmOptions }).path).toBe(LIST_PATHS.NO_AI_RUN);
  });

  test('rightRank compares normalized text with the occurrence', () => {
    const list = [option('fe', 70), option('La fe:2', 60)];
    expect(rightRank(list, ['la fe:2'])).toBe(1);
    expect(rightRank(list, ['la fe'])).toBe(-1);
    expect(rightRank(list, ['x', 'fe'])).toBe(0);
  });

  test('wordOverlap is the F1 of shared words', () => {
    expect(wordOverlap(['a'], ['a', 'b'])).toBeCloseTo(2 / 3);
    expect(wordOverlap(['a', 'a'], ['a'])).toBeCloseTo(2 / 3);
    expect(wordOverlap(['c'], ['a'])).toBe(0);
    expect(wordOverlap([], ['a'])).toBe(0);
  });

  test('classifyMiss names how the closest option differs from the answer', () => {
    const verse = 'Y la fe de ellos, y la fe.';
    expect(classifyMiss([], ['fe'], verse)).toEqual({ kind: MISS_KINDS.NO_OPTIONS, rank: -1 });
    expect(classifyMiss([option('amor', 60), option('fe', 50)], ['fe:2'], verse))
      .toEqual({ kind: MISS_KINDS.WRONG_COPY, rank: 1 });
    expect(classifyMiss([option('fe', 60)], ['la fe'], verse)).toEqual({ kind: MISS_KINDS.TOO_SHORT, rank: 0 });
    expect(classifyMiss([option('fe', 60)], ['Y fe'], verse)).toEqual({ kind: MISS_KINDS.TOO_SHORT_GAP, rank: 0 });
    expect(classifyMiss([option('la fe de', 60)], ['la fe'], verse)).toEqual({ kind: MISS_KINDS.TOO_LONG, rank: 0 });
    expect(classifyMiss([option('de fe', 60)], ['la fe'], verse)).toEqual({ kind: MISS_KINDS.PARTIAL, rank: 0 });
    expect(classifyMiss([option('fe la', 60)], ['la fe'], verse)).toEqual({ kind: MISS_KINDS.SAME_WORDS, rank: 0 });
    expect(classifyMiss([option('ellos', 60)], ['la fe'], verse)).toEqual({ kind: MISS_KINDS.NO_SHARED_WORD, rank: -1 });
  });

  test('classifyMiss picks the option with the most overlap, the earlier one on a tie', () => {
    const verse = 'Y la fe de ellos';

    expect(classifyMiss([option('ellos', 70), option('fe', 60), option('la', 50)], ['la fe'], verse))
      .toEqual({ kind: MISS_KINDS.TOO_SHORT, rank: 1 });
  });

  test('findOneWordOff finds one word more before or after, or one word less, in the first two options', () => {
    const verse = 'Y la fe de ellos, y la fe.';
    expect(findOneWordOff([option('fe', 60)], ['la fe'], verse)).toEqual({ kind: ONE_WORD_KINDS.WORD_BEFORE, rank: 0 });
    expect(findOneWordOff([option('amor', 70), option('fe', 60)], ['fe de'], verse))
      .toEqual({ kind: ONE_WORD_KINDS.WORD_AFTER, rank: 1 });
    expect(findOneWordOff([option('la fe de', 60)], ['la fe'], verse)).toEqual({ kind: ONE_WORD_KINDS.WORD_LESS, rank: 0 });
    expect(findOneWordOff([option('fe', 60)], ['Y fe'], verse)).toBeNull(); // not contiguous in the verse
    expect(findOneWordOff([option('a', 70), option('b', 60), option('fe', 50)], ['la fe'], verse)).toBeNull(); // third place
  });

  test('placeOptionsAgain moves a saved option from its occurrence to the copy nearest the original-language place', () => {
    const verse = 'Dios dijo y Dios vio';
    const saved = [option('Dios:2', 80), option('vio', 60)];
    const placed = placeOptionsAgain(saved, verse, { occurrence: 2, olPlace: 0.05 }, 'es');
    expect(texts(placed)).toEqual(['Dios', 'vio']);
    expect(texts(saved)).toEqual(['Dios:2', 'vio']); // inputs are not changed
    expect(toFirstRun([{ text: 'Dios', occurrence: 2 }], ['Dios', 'dijo', 'y', 'Dios'], 'es'))
      .toEqual([{ text: 'Dios', occurrence: 1 }]);
  });

  test('scoreList and addToTally count ranks, misses and one-word-off options', () => {
    const verse = 'Y la fe de ellos';
    const tally = newTally();
    addToTally(tally, scoreList({ list: [option('fe', 70)], path: LIST_PATHS.AI }, { expected: ['fe'] }, verse));
    addToTally(tally, scoreList({ list: [option('amor', 70), option('fe', 60)], path: LIST_PATHS.AI }, { expected: ['fe'] }, verse));
    addToTally(tally, scoreList({ list: [option('fe', 99)], path: LIST_PATHS.CERTAIN }, { expected: ['la fe'] }, verse));
    expect(tally).toMatchObject({
      n: 3, top1: 1, top2: 2, top3: 2, anywhere: 2, missing: 1,
      misses: { [MISS_KINDS.TOO_SHORT]: 1 },
      oneWordOff: { [`${ONE_WORD_KINDS.WORD_BEFORE}@1`]: 1 },
    });
    expect(tally.byPath[LIST_PATHS.AI]).toEqual({
      n: 2, rank1: 1, rank2: 1, rank3: 0, rank4plus: 0, missing: 0,
    });
    expect(formatMergedListReport({ ALL: { m: tally } })).toContain('m\t3\t1 (33.3%)\t2 (66.7%)');
  });
});

(RUN ? describe : describe.skip)('score the merged suggestion list (MERGED_LIST_SCORE=1)', () => {
  test('scores each set and model', async () => {
    jest.spyOn(console, 'log').mockImplementation(() => {});
    jest.spyOn(console, 'warn').mockImplementation(() => {});
    const root = resolve(process.env.MERGED_LIST_ROOT || 'llm-eval-results');
    const sets = words(process.env.MERGED_LIST_SETS || 'benchmark/bench-test-sv ot-test/ot-test tamil/tamil-test-sv');
    const models = words(process.env.MERGED_LIST_MODELS ||
      'uw-tw-qwen3-0.6b-r0v7-q6_k uw-tw-qwen3-1.7b-r0v6-q5_k_m uw-tw-qwen3-4b-r0v6-q5_k_m');
    const suffix = process.env.MERGED_LIST_RESULT_SUFFIX ?? '_prompt-baseline';
    const olMode = process.env.MERGED_LIST_OL_HISTORY;
    const olSourceDir = resolve(process.env.MERGED_LIST_OL_SOURCE_DIR || 'llmTrainingData');
    const tcHome = process.env.MERGED_LIST_TC_HOME || path.join(os.homedir(), 'translationCore');
    const certainConfidence = Number(process.env.MERGED_LIST_CERTAIN) || ALGORITHM_CERTAIN_CONFIDENCE;
    const outDir = resolve(process.env.MERGED_LIST_OUT || 'llm-eval-results/merged-list');
    const placementMode = process.env.MERGED_LIST_PLACEMENT || 'ol';
    const explain = process.env.MERGED_LIST_EXPLAIN === '1';
    const edgeMode = process.env.MERGED_LIST_EDGE_WORDS || 'all';
    const aiAltPath = process.env.MERGED_LIST_AI_ALT;
    const aiAltModel = process.env.MERGED_LIST_AI_ALT_MODEL || 'uw-tw-qwen3-1.7b-r0v6-q5_k_m';
    const aiAltMinProb = process.env.MERGED_LIST_AI_ALT_MIN_PROB ? Number(process.env.MERGED_LIST_AI_ALT_MIN_PROB) : null;
    const aiAlts = aiAltPath ? new Map(fs.readFileSync(resolve(aiAltPath), 'utf8').split('\n').filter(Boolean)
      .map(line => JSON.parse(line)).map(row => [row.id, row.alts])) : null;

    if (!['all', 'earlier', 'none'].includes(edgeMode)) {
      throw new Error(`MERGED_LIST_EDGE_WORDS must be 'all', 'earlier' or 'none', not '${edgeMode}'`);
    }

    const label = process.env.MERGED_LIST_LABEL ||
      `merged-list${olMode ? `_ol-${olMode}` : ''}${placementMode === 'ol' ? '' : `_place-${placementMode}`}` +
      `${edgeMode === 'all' ? '' : `_edge-${edgeMode}`}`;

    if (!['ol', 'none'].includes(placementMode)) {
      throw new Error(`MERGED_LIST_PLACEMENT must be 'ol' or 'none', not '${placementMode}'`);
    }

    const olBibles = placementMode === 'ol' ? makeOlBibleLoader(tcHome) : null;
    let placedChecks = 0;

    if (olMode && !['same', 'books'].includes(olMode)) {
      throw new Error(`MERGED_LIST_OL_HISTORY must be 'same' or 'books', not '${olMode}'`);
    }

    fs.mkdirSync(outDir, { recursive: true });
    const checksPath = path.join(outDir, `${label}.checks.jsonl`);
    const checksOut = fs.openSync(checksPath, 'w');
    const tallies = { ALL: Object.fromEntries(models.map(model => [model, newTally()])) };
    const notes = [];
    const olCache = new Map();

    for (const set of sets) {
      const [dir, name] = set.includes('/') ? set.split('/') : ['', set];
      const casesDir = path.join(root, dir, 'cases');
      const testCases = JSON.parse(fs.readFileSync(path.join(casesDir, `${name}.json`), 'utf8'));
      const runs = new Map();

      for (const model of models) {
        if (model === 'Algorithm') {
          runs.set(model, null);
          continue;
        }

        const runPath = path.join(casesDir, 'results', `${name}_${model}${suffix}.results.json`);

        if (fs.existsSync(runPath)) {
          runs.set(model, new Map(JSON.parse(fs.readFileSync(runPath, 'utf8')).map(item => [item.id, item.result])));
        } else {
          notes.push(`no AI run ${runPath}: ${model} skipped for ${name}`);
        }
      }

      const olHistories = olMode ? buildRunOlHistories(testCases, olSourceDir, olCache, { mode: olMode, tcHome }) : undefined;
      tallies[name] = Object.fromEntries([...runs.keys()].map(model => [model, newTally()]));
      const edgeCounts = edgeMode === 'none' ? null :
        buildCaseEdgeWordCounts(testCases, testCase => testCaseToSelectionOptions(testCase).verseText);

      for (const testCase of testCases) {
        const options = testCaseToSelectionOptions(testCase, { olHistories });

        if (explain) {
          options.explainAlgorithm = true;
        }

        const olBook = olBibles ? olBibles.getBook(options.contextId?.reference?.bookId) : null;
        const olPlace = olBook ? getCheckOlPlace(options.contextId, olBook) : null;
        const placement = Number.isFinite(olPlace) ? {
          occurrence: options.contextId?.occurrence, olPlace, olCount: getCheckOlCount(options.contextId, olBook),
        } : null;

        if (placement) {
          options.placement = placement;
          placedChecks++;
        }

        // eslint-disable-next-line no-await-in-loop
        const [algorithm] = await getBestSelections(options);
        const algorithmOptions = algorithm?.error ? [] : algorithm?.bestSelections || [];
        const reference = options.contextId?.reference;
        const projectCounts = edgeCounts?.get(edgeWordProjectOf(testCase));
        const edgeWords = projectCounts && reference ? getEdgeWordsForVerse(
          edgeMode === 'earlier' ? edgeWordCountsBefore(projectCounts, reference) : projectCounts,
          options.verseText, reference, options.targetLanguageDetails?.id) : null;

        for (const [model, run] of runs) {
          const saved = run?.get(testCase.id);
          const aiResult = placement && saved?.bestSelections ? {
            ...saved,
            bestSelections: placeOptionsAgain(saved.bestSelections, options.verseText, placement,
              options.targetLanguageDetails?.id),
          } : saved;
          const appList = model === 'Algorithm' ?
            { list: algorithmOptions.map(o => ({ ...o, isAlgorithmSuggestion: true })), path: LIST_PATHS.ALGORITHM_ONLY } :
            buildAppList({
              algorithmOptions, aiResult, certainConfidence,
            });
          const alts = aiAlts && model === aiAltModel && [LIST_PATHS.AI, LIST_PATHS.FALLBACK].includes(appList.path) ?
            parseAiAlts(aiAlts.get(testCase.id), options.verseText, placement, options.targetLanguageDetails?.id) : null;
          const withAlt = alts && aiAltMinProb !== null ? {
            ...appList,
            // the app's own function, with the most likely runner-up as the app makes it
            list: addAiRunnerUpOption(appList.list, alts[0], { minProb: aiAltMinProb, exactHistoryOptions: algorithmOptions }),
          } : appList;
          const built = edgeWords ? {
            ...withAlt,
            list: addEdgeWordOption(withAlt.list, {
              verseText: options.verseText,
              edgeWords,
              langId: options.targetLanguageDetails?.id,
              exactHistoryOptions: algorithmOptions,
            }),
          } : withAlt;
          const score = scoreList(built, testCase, options.verseText);
          addToTally(tallies[name][model], score);
          addToTally(tallies.ALL[model], score);
          fs.writeSync(checksOut, `${JSON.stringify({
            set: name,
            id: testCase.id,
            model,
            expected: testCase.expected,
            glPhrase: testCase.glPhrase,
            list: built.list.map(o => ({
              text: optionText(o),
              confidence: o.confidence,
              ai: !!o.isAiSuggestion,
              edge: !!o.isEdgeWordSuggestion,
              algorithm: !!o.isAlgorithmSuggestion,
            })),
            ...score,
            ...(alts && {
              aiAlts: alts.map(({ option, prob }) => ({
                text: optionText(option), prob, right: rightRank([option], testCase.expected) === 0,
              })),
            }),
            ...(explain && {
              algorithm: algorithmOptions.map(o => ({
                text: optionText(o), confidence: o.confidence, features: o.features,
              })),
              verseWords: getWordList(options.verseText),
              aiOptions: (aiResult?.algorithmFirst ? [] : aiResult?.bestSelections || [])
                .map(o => ({ text: optionText(o), confidence: o.confidence })),
            }),
          })}\n`);
        }
      }
    }
    fs.closeSync(checksOut);

    const report = [
      `Merged suggestion list, ${new Date().toISOString()}`,
      `root ${root}; sets ${sets.join(' ')}; AI runs *${suffix}; certain at ${certainConfidence}; ` +
        `OL history ${olMode || 'none'}; placement ${placementMode}; edge words ${edgeMode}` +
        (olBibles ? ` (original-language place found for ${placedChecks} checks)` : ''),
      ...notes,
      '',
      formatMergedListReport(tallies),
    ].join('\n');
    fs.writeFileSync(path.join(outDir, `${label}.report.txt`), report);
    fs.writeFileSync(path.join(outDir, `${label}.summary.json`), JSON.stringify(tallies, null, 2));
    process.stdout.write(`${report}\nsaved ${path.join(outDir, label)}.{report.txt,summary.json,checks.jsonl}\n`);
    expect(tallies.ALL[models[0]].n).toBeGreaterThan(0);
  }, 6 * 60 * 60 * 1000);
});
