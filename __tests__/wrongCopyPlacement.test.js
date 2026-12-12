/* eslint-env jest */
/**
 * Step 3 of plans/combined-suggestion-quality.md: the signals for choosing the copy of a repeated
 * answer, dumped for every check of the release eval sets, to study the checks
 * `placeSelectionsInVerse` puts on the wrong copy.
 *
 *   WRONG_COPY_DUMP=1 npx jest --no-watchman __tests__/wrongCopyPlacement.test.js
 *
 * One JSON row per check (`WRONG_COPY_OUT`, default llm-eval-results/merged-list/placement-signals.jsonl):
 * the set, project, reference, the OL place (`getCheckOlPlace`), the check's OL occurrence and how
 * many times its first OL word occurs in the OL verse, the GL place of the GL phrase in the GL verse,
 * the verse's word count, the expected answer's start, and, when its words occur as a run more than
 * once, the run starts and which is right.
 *
 * Settings: WRONG_COPY_ROOT (default llm-eval-results), WRONG_COPY_SETS (as MERGED_LIST_SETS),
 * WRONG_COPY_DIR (every case file in that folder instead, e.g. llmTrainingData), WRONG_COPY_OUT,
 * WRONG_COPY_TC_HOME (default ~/translationCore).
 */
import fs from 'fs';
import os from 'os';
import path from 'path';
import { getWordList, normalizeForCompare } from '../src/utils/checkingSuggestionsUtils';
import {
  getCheckOlPlace, getCheckOlWords, getOlVerseWords, getOrigLangId,
} from '../src/utils/originalLanguageUtils';
import { testCaseToSelectionOptions } from './helpers/suggestionsHelpers';
import { makeOlBibleLoader } from './helpers/olHistoryHelpers';
import { parseAnswer } from './helpers/adversarialFamilies';

const env = process.env;
const ROOT = path.resolve(__dirname, '..');
const describeIf = env.WRONG_COPY_DUMP === '1' ? describe : describe.skip;

/**
 * The non-overlapping runs of `runWords` in the verse, left to right, as `placeSelectionsInVerse`
 * finds them.
 * @param {string[]} normalizedWordList
 * @param {string[]} runWords - normalized
 * @returns {number[]} start positions
 */
function findRuns(normalizedWordList, runWords) {
  const starts = [];

  for (let start = 0; start <= normalizedWordList.length - runWords.length; start++) {
    if (runWords.every((word, offset) => normalizedWordList[start + offset] === word)) {
      starts.push(start);
      start += runWords.length - 1;
    }
  }
  return starts;
}

/**
 * The start of the expected answer in the verse, or null when its words are not an adjacent run.
 * @param {string} answer - `word:n` for a later occurrence
 * @param {string[]} wordList
 * @returns {number[]|null} - positions
 */
function answerPositions(answer, wordList) {
  const positions = parseAnswer(answer || '').map(({ word, occurrence }) => {
    let seen = 0;
    return wordList.findIndex(w => w === word && ++seen === occurrence);
  });

  if (!positions.length || positions.some((p, i) => p < 0 || (i && p !== positions[i - 1] + 1))) {
    return null;
  }
  return positions;
}

/**
 * Where the GL phrase starts in the GL verse, as a share of its words, or null.
 * @param {string} glPhrase
 * @param {string} glVerse
 * @param {string} glLang
 * @returns {number|null}
 */
function glPlace(glPhrase, glVerse, glLang) {
  const verseWords = getWordList(glVerse || '').map(w => normalizeForCompare(w, glLang));
  const phraseWords = getWordList(glPhrase || '').map(w => normalizeForCompare(w, glLang));
  const starts = phraseWords.length ? findRuns(verseWords, phraseWords) : [];
  return starts.length && verseWords.length ? starts[0] / verseWords.length : null;
}

describeIf('dump placement signals (WRONG_COPY_DUMP=1)', () => {
  test('writes one row per check', () => {
    const root = path.resolve(ROOT, env.WRONG_COPY_ROOT || 'llm-eval-results');
    const sets = (env.WRONG_COPY_SETS || 'benchmark/bench-test-sv ot-test/ot-test tamil/tamil-test-sv').split(/\s+/);
    const olBibles = makeOlBibleLoader(env.WRONG_COPY_TC_HOME || path.join(os.homedir(), 'translationCore'));
    const outPath = path.resolve(ROOT, env.WRONG_COPY_OUT || 'llm-eval-results/merged-list/placement-signals.jsonl');
    const lines = [];

    fs.mkdirSync(path.dirname(outPath), { recursive: true });

    // WRONG_COPY_DIR: every case file in a folder (e.g. llmTrainingData) instead of the eval sets
    const caseFiles = env.WRONG_COPY_DIR ?
      fs.readdirSync(path.resolve(ROOT, env.WRONG_COPY_DIR)).filter(file => file.endsWith('.json'))
        .map(file => ({ name: file.replace(/\.json$/, ''), file: path.resolve(ROOT, env.WRONG_COPY_DIR, file) })) :
      sets.map(set => {
        const [dir, name] = set.split('/');
        return { name, file: path.join(root, dir, 'cases', `${name}.json`) };
      });

    for (const { name, file } of caseFiles) {
      const testCases = JSON.parse(fs.readFileSync(file, 'utf8'));

      if (!Array.isArray(testCases)) {
        continue;
      }

      for (const testCase of testCases) {
        const options = testCaseToSelectionOptions(testCase);
        const { contextId } = options;
        const langId = testCase.targetLang;
        const wordList = getWordList(options.verseText);
        const olBook = olBibles.getBook(contextId?.reference?.bookId);
        const olPlace = getCheckOlPlace(contextId, olBook);
        const olWords = getCheckOlWords(contextId, olBook);
        const { chapter, verse } = contextId?.reference || {};
        const verseObjects = olBook?.[chapter]?.[verse]?.verseObjects;
        const origLangId = getOrigLangId(contextId?.reference?.bookId);
        const olVerseWords = verseObjects ? getOlVerseWords(verseObjects) : [];
        const firstOl = olWords?.[0]?.word;
        const olCount = firstOl ?
          olVerseWords.filter(w => normalizeForCompare(w?.text ?? w, origLangId) ===
            normalizeForCompare(firstOl, origLangId)).length : null;
        const positions = answerPositions(testCase.expected?.[0], wordList);
        let runs = null;
        let rightRun = null;

        if (positions) {
          const normalized = wordList.map(w => normalizeForCompare(w, langId));
          runs = findRuns(normalized, positions.map(p => normalized[p]));
          rightRun = runs.indexOf(positions[0]);
        }

        lines.push(JSON.stringify({
          set: name,
          id: testCase.id,
          project: testCase.sourceFile || testCase.id.split('/')[0],
          lang: langId,
          chapter,
          verse,
          olPlace,
          olOccurrence: contextId?.occurrence,
          olCount,
          olVerseLength: olVerseWords.length,
          olWordCount: olWords?.length ?? null,
          glPlace: glPlace(testCase.glPhrase, testCase.glVerse, testCase.glLang),
          verseLength: wordList.length,
          answerStart: positions ? positions[0] : null,
          answerLength: positions ? positions.length : null,
          runs: runs && runs.length > 1 ? runs : null,
          rightRun: runs && runs.length > 1 ? rightRun : null,
        }));
      }
    }

    fs.writeFileSync(outPath, `${lines.join('\n')}\n`);
    console.log(`wrote ${lines.length} rows to ${outPath}`);
  });
});
