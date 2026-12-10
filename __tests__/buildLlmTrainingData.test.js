/* eslint-env jest */
/**
 * Builds AI training data from the translationWords checks of a word-aligned translationCore
 * project. Writes `llmTrainingData/<project>_<glOwner>_<glLang>.json` (one file per
 * project) in the repo folder. With `LLM_TRAINING_TOOL=translationNotes` it builds from the
 * project's translationNotes checks instead, into `llmTrainingData/translationNotes/`
 * (`npm run build:tn-training-data`; plans/translation-notes-suggestions.md, Step 1). The history is
 * then what the app gives a translationNotes check today: the earlier answers of the same tN group
 * (e.g. figs-metaphor), keyed by GL phrase. Each tN case also gets `history_tw`: the translationWords
 * history of the original-language words in its quote. It holds the aligned answers of the
 * translationWords checks (any group) of the same project whose quote lemmas all occur in the tN
 * quote (`olWords`), other than checks in the same verse, counted like `history`
 * (`{ glPhrase: { targetText: count } }`). `history_tw_other_books` is the same from the other
 * projects with the same target language and resource id as the folder names give them (e.g.
 * `vi_glt_*`, as the app's selection history reads them), each book's GL phrases from its own book
 * of the GL bible. They are kept apart to measure the other books' part; the full translationWords
 * history is both together. Each is `{}` when no translationWords check matches. `tw_parts` holds the
 * same answers by the original-language words they are for, in quote order, for combining them into
 * renderings of the whole quote (`twHistoryHelpers.js`):
 * `[{ lemmas: ['ἐλπίς'], quoteIndex: 1, same: { rendering: count }, otherBooks: { rendering: count } }]`.
 * Each tN case also gets its word alignment history (plans/translation-notes-suggestions.md, Step 3), from
 * every aligned verse of those projects other than its own: `history_alignment` (the same project) and
 * `history_alignment_other_books`, the target words aligned to the same run of original-language lemmas
 * as the whole quote, keyed by the case's own GL phrase, and `alignment_parts` (runs of the quote, in the
 * shape of `tw_parts`; `getAlignmentQuoteHistory` in `src/utils/alignmentQuoteHistoryUtils.js`). The app
 * uses alignment history only when the user turns on "Use word alignments", and many languages have no
 * aligned books, so it is kept apart from `history` and runs add it only when asked.
 *
 * Skipped unless `LLM_TRAINING_BUILD=1`, so `npm test` does not read the translationCore folder.
 * Run it with `npm run build:llm-training-data`, e.g.
 *   LLM_TRAINING_PROJECTS=es-419_glt_jon_book LLM_TRAINING_GL_OWNER=unfoldingWord \
 *     LLM_TRAINING_GL_LANG=en npm run build:llm-training-data
 *
 * For each project:
 *  - the checks are read from `.apps/translationCore/index/translationWords/<book>/<groupId>.json`,
 *    in the order of that file (the order of the group menu);
 *  - a check's correct answer is the target words the translator aligned to the check's
 *    original-language quote (from `.apps/translationCore/alignmentData/<book>/<chapter>.json`),
 *    in verse order, found by `getAlignedTargetWords` in `src/utils/alignmentHistoryUtils.js`. Checks
 *    whose quote is not aligned, or is aligned together with other original words, or whose
 *    answer is longer than `LLM_TRAINING_MAX_WORDS`, have no correct answer, so they are neither
 *    saved nor used as history. Selections saved in translationCore are not used;
 *  - only groups with more than `MIN_GROUP_CHECKS` checks that have a correct answer are saved;
 *  - the GL phrase is the GL bible text aligned to the check's quote, cleaned as the app cleans it
 *    (`getAlignedTextFromBible` and `cleanGlQuote`). The GL bible is the first bible of the
 *    gateway language, in `bibleIdSort` order, that has a version for the GL owner;
 *  - the history holds only the correct answers of the checks before it in the same group, other than
 *    checks in the same verse (since 2026-12-01: their answers would give this check's words away),
 *    tallied with the app's `getSelectionsForBook`: `{ glPhrase: { selectedText: count } }`. A
 *    check with an empty history (the first check of a group, or one whose earlier checks have no
 *    GL phrase) teaches nothing about using history, so it is not saved, but its answer is still
 *    history for the checks after it;
 *
 * Each entry has the fields of the `llmEval` cases (`id`, `targetLang`, `glLang`, `verse`,
 * `glPhrase`, `occurrence`, `history`, `expected`, `tags`, `madeUp`, `source`) plus `glOwner`,
 * `groupId`, `contextId`, `olWords` (the quote's original-language words with lemma, Strong's
 * number and morphology, from the newest unfoldingWord `ugnt`/`uhb` in the resources; null when not
 * found; see plans/original-language-history.md) and `selections` (the correct answer in the form
 * translationCore saves a selection, one per word). The `id` is unique within a file:
 * `train-<targetLang>-<book>-<chapter>-<verse>-<groupId>-<checkId>[-<occurrence>]`.
 *
 * To rebuild every file already in the output folder, use `scripts/rebuild-llm-training-data.sh`.
 *
 * Environment variables:
 *   LLM_TRAINING_BUILD      set to 1 to build
 *   LLM_TRAINING_PROJECTS   space-separated project folder names (required)
 *   LLM_TRAINING_TOOL       translationWords (default) or translationNotes
 *   LLM_TRAINING_GL_OWNER   GL organization, e.g. unfoldingWord (default: the project's
 *                           translationWords owner in its manifest)
 *   LLM_TRAINING_GL_LANG    GL language code, e.g. en (default: the project's translationWords
 *                           gateway language in its manifest)
 *   LLM_TRAINING_TC_HOME    translationCore folder (default ~/translationCore)
 *   LLM_TRAINING_OUT_DIR    output folder (default <repo>/llmTrainingData, or
 *                           <repo>/llmTrainingData/translationNotes for translationNotes)
 *   LLM_TRAINING_MAX_WORDS  longest answer kept, in words (default: no limit)
 *   LLM_TRAINING_GL_BIBLE   GL bible id to use, e.g. avd (default: the first aligned one, see
 *                           `loadGlBook`). For a GL bible whose book has the wrong text: Arabic
 *                           `arst` v4.9_BSOJ has English (UST-like) text aligned in most books
 *                           (Titus and 1 Timothy are Arabic), so use `avd` for those
 *   LLM_TRAINING_LOWERCASE_HISTORY  set to 1 to only convert the `history` of every case file already
 *                           in `LLM_TRAINING_LOWERCASE_DIRS` (space-separated, default llmTrainingData
 *                           and llmTrainingData/promptEval) to the app's lowercase keys
 *                           (`toAppSelectionHistory`), for files built before 2026-11-26; ids and
 *                           everything else are kept. Rerun the algorithm on them afterwards
 *   LLM_TRAINING_ALLOW_GL_MISMATCH  set to 1 to build for a GL other than the project's translationWords
 *                           GL in its manifest. Normally refused: the project's check index is
 *                           written by translationCore for the GL last selected there, and other
 *                           GLs list different checks, so the file would hold the wrong checks
 *
 * jest is used because it is the repo's only babel runner; Node's `fs` is used because
 * `fs-extra` is mocked globally.
 */
import fs from 'fs';
import os from 'os';
import path from 'path';
import { bibleIdSort, getAlignedTextFromBible } from '../src/helpers/gatewayLanguageHelpers';
import {
  cleanGlQuote, getSelectionHistoryKey, getSelectionsForBook,
} from '../src/utils/checkingSuggestionsUtils';
import {
  getAlignedTargetWords, getAlignmentChapterPath, getVerseAlignments,
} from '../src/utils/alignmentHistoryUtils';
import {
  buildAlignmentQuoteIndex, getAlignmentQuoteHistory, toAlignedVerse,
} from '../src/utils/alignmentQuoteHistoryUtils';
import { toAppSelectionHistory } from './helpers/suggestionsHelpers';
import { getCaseOlWords, makeOlBibleLoader } from './helpers/olHistoryHelpers';

const env = process.env;
const BUILD = env.LLM_TRAINING_BUILD === '1';
const TC_HOME = env.LLM_TRAINING_TC_HOME || path.join(os.homedir(), 'translationCore');
const PROJECTS = (env.LLM_TRAINING_PROJECTS || '').split(/\s+/).filter(Boolean);
const TOOL_NAME = env.LLM_TRAINING_TOOL || 'translationWords';
const TOOL_ABBREVIATIONS = { translationWords: 'tW', translationNotes: 'tN' };
const IS_TN = TOOL_NAME === 'translationNotes';
const OUT_DIR = env.LLM_TRAINING_OUT_DIR ||
  path.join(__dirname, '..', 'llmTrainingData', ...(IS_TN ? ['translationNotes'] : []));
/** a group is saved only when it has more checks with a correct answer than this */
const MIN_GROUP_CHECKS = 2;
/** longest answer kept, in words */
const MAX_WORDS = parseInt(env.LLM_TRAINING_MAX_WORDS, 10) || Infinity;

console.log('buildLlmTrainingData.test.js - environment data:', {
  BUILD,
  TC_HOME,
  TOOL_NAME,
  PROJECTS,
  OUT_DIR,
});

const describeIfBuild = BUILD ? describe : describe.skip;
const LOWERCASE_HISTORY = env.LLM_TRAINING_LOWERCASE_HISTORY === '1';
const describeIfLowercaseHistory = LOWERCASE_HISTORY ? describe : describe.skip;

describeIfLowercaseHistory('convert case files to the app\'s lowercase history keys', () => {
  test('rewrites the history of every case, keeping ids and the other fields', () => {
    const repo = path.join(__dirname, '..');
    const dirs = (env.LLM_TRAINING_LOWERCASE_DIRS || 'llmTrainingData llmTrainingData/promptEval').split(/\s+/).filter(Boolean);
    let files = 0;
    let cases = 0;
    let changed = 0;

    for (const dir of dirs) {
      const folder = path.resolve(repo, dir);

      for (const name of fs.readdirSync(folder).filter(file => file.endsWith('.json')).sort()) {
        const file = path.join(folder, name);
        const entries = JSON.parse(fs.readFileSync(file, 'utf8'));

        if (!Array.isArray(entries)) {
          continue;
        }

        let fileChanged = 0;
        const converted = entries.map(entry => {
          if (!entry || typeof entry !== 'object' || !('history' in entry)) {
            return entry;
          }

          const history = toAppSelectionHistory(entry.history, entry.glLang, entry.targetLang);

          if (JSON.stringify(history) === JSON.stringify(entry.history)) {
            return entry;
          }
          fileChanged++;
          return { ...entry, history };
        });

        files++;
        cases += entries.length;
        changed += fileChanged;

        if (fileChanged) {
          fs.writeFileSync(file, `${JSON.stringify(converted, null, 2)}\n`);
        }
        expect(converted.map(entry => entry?.id)).toEqual(entries.map(entry => entry?.id));
      }
    }
    console.log(`lowercase history: ${changed} of ${cases} cases changed in ${files} files (${dirs.join(', ')})`);
  });
});

describeIfBuild('build llm training data', () => {
  test('LLM_TRAINING_TOOL is a checking tool', () => {
    expect(Object.keys(TOOL_ABBREVIATIONS)).toContain(TOOL_NAME);
  });

  test('LLM_TRAINING_PROJECTS is set', () => {
    expect(PROJECTS.length).toBeGreaterThan(0);
  });

  test.each(PROJECTS.map(name => [name]))('writes training data for %s', name => {
    const {
      file, entries, groups, total, answered,
    } = buildProject(name);
    console.log(`${name}: ${entries.length} checks from ${groups} groups written to ${path.relative(process.cwd(), file)}`);

    if (!entries.length) {
      throw new Error(answered ?
        `${name}: ${answered} of ${total} checks have aligned target words, but no group has more than ${MIN_GROUP_CHECKS} of them` :
        `${name}: none of ${total} ${TOOL_NAME} checks has aligned target words, so there is no training data (has the project been aligned?)`);
    }
  });
});

/**
 * Builds and writes the training data for one project.
 * @param {string} name - project folder name, e.g. 'es-419_glt_jon_book'
 * @returns {{file: string, entries: Array<object>, groups: number, total: number,
 *   answered: number}} - `total` checks in the project, `answered` with a correct answer
 */
function buildProject(name) {
  const projectPath = path.join(TC_HOME, 'projects', name);
  const manifest = readJson(path.join(projectPath, 'manifest.json'));
  const targetLang = manifest.target_language.id;
  const bookId = manifest.project.id;
  const glLang = env.LLM_TRAINING_GL_LANG || manifest.toolsSelectedGLs?.[TOOL_NAME];
  const glOwner = env.LLM_TRAINING_GL_OWNER || manifest.toolsSelectedOwners?.[TOOL_NAME];

  if (!glLang || !glOwner) {
    throw new Error(`${name}: set LLM_TRAINING_GL_LANG and LLM_TRAINING_GL_OWNER (the manifest has no ${TOOL_NAME} GL)`);
  }

  // the project's check index is written by translationCore for the GL last selected there; for
  // another GL it holds the wrong checks (each GL's translationWords lists different checks)
  const projectGlLang = manifest.toolsSelectedGLs?.[TOOL_NAME];
  const projectGlOwner = manifest.toolsSelectedOwners?.[TOOL_NAME];

  if (projectGlLang && projectGlOwner && (projectGlLang !== glLang || projectGlOwner !== glOwner) &&
    env.LLM_TRAINING_ALLOW_GL_MISMATCH !== '1') {
    throw new Error(`${name}: its ${TOOL_NAME} checks are for GL ${projectGlOwner}/${projectGlLang}, the GL last ` +
      `selected in translationCore, not ${glOwner}/${glLang}. Open the project in translationCore with ` +
      `${glOwner}/${glLang} selected for ${TOOL_NAME}, or set LLM_TRAINING_ALLOW_GL_MISMATCH=1 to build anyway.`);
  }

  const { glBook, glBibleName } = loadGlBook(glLang, glOwner, bookId);
  const { getBook: getOlBook } = makeOlBibleLoader(TC_HOME);
  const indexFolder = path.join(projectPath, '.apps', 'translationCore', 'index', TOOL_NAME, bookId);
  const chapters = {};
  const alignmentChapters = {};
  const entries = [];
  let groups = 0;
  let total = 0;
  let answered = 0;
  // translationNotes: the project's translationWords checks with an answer, for `history_tw`
  const twChecks = IS_TN ? loadTwChecksOfLanguage(name, targetLang, glLang, glOwner, getOlBook) : null;
  // translationNotes: every aligned verse of those projects, for `history_alignment` (Step 3)
  const alignmentIndex = IS_TN ? loadAlignmentIndexOfLanguage(name, targetLang, getOlBook) : null;

  for (const file of fs.readdirSync(indexFolder).filter(f => f.endsWith('.json')).sort()) {
    const groupChecks = readJson(path.join(indexFolder, file)).filter(check => check?.contextId);
    total += groupChecks.length;
    const checks = groupChecks.map(({ contextId }) => {
      const verseText = getVerseText(projectPath, bookId, contextId.reference, chapters);
      const alignments = getVerseAlignments(projectPath, bookId, contextId.reference, alignmentChapters, readJsonIfExists);
      const answer = verseText && alignments ?
        getAlignedTargetWords(contextId, verseText, alignments, targetLang, MAX_WORDS) : null;
      return answer && {
        contextId, verseText, answer, selections: answer.selections,
      };
    }).filter(Boolean);
    answered += checks.length;

    if (checks.length <= MIN_GROUP_CHECKS) {
      continue;
    }

    const groupEntries = checks.map((check, index) => {
      const glText = getAlignedTextFromBible(check.contextId, glBook);

      if (!glText) {
        return null;
      }

      // only the correct answers of the checks before this one in the group, counted as the app counts
      // them: GL keys and renderings lowercased (`getSelectionHistoryKey`). Checks in the same verse are
      // left out (2026-12-01): in the app an earlier check of the verse may be selected already, but
      // here its answer would give this check's words away, so it helps neither training nor testing
      const earlier = checks.slice(0, index).filter(other => !isSameVerse(other.contextId, check.contextId));
      const history = getSelectionsForBook(earlier, glLang, null, glBook, {}, null, undefined, targetLang);

      if (!Object.keys(history).length) {
        return null;
      }

      const olWords = getCaseOlWords(check.contextId, getOlBook);
      const twHistoryOf = sameProject => getTwHistoryForQuote(
        twChecks.filter(twCheck => (twCheck.projectName === name) === sameProject),
        check.contextId, olWords, glLang, targetLang);
      const historyTw = twChecks ? twHistoryOf(true) : undefined;
      const historyTwOtherBooks = twChecks ? twHistoryOf(false) : undefined;
      const twParts = twChecks ? getTwPartsForQuote(twChecks, check.contextId, olWords, name, targetLang) : undefined;
      const glPhrase = cleanGlQuote(glText);
      const alignment = alignmentIndex ?
        getAlignmentHistoryForCase(alignmentIndex, check.contextId, olWords, name, getSelectionHistoryKey(glPhrase, glLang), targetLang) :
        {};
      return toEntry(name, check, {
        targetLang, glLang, glOwner, glPhrase, history, historyTw, historyTwOtherBooks, twParts, glBibleName,
        olWords, ...alignment,
      });
    }).filter(Boolean);

    if (groupEntries.length) {
      groups++;
      entries.push(...groupEntries);
    }
  }

  if (twChecks) {
    const has = key => entry => Object.keys(entry[key]).length > 0;
    const withTw = entries.filter(has('history_tw')).length;
    const withOther = entries.filter(has('history_tw_other_books')).length;
    const withEither = entries.filter(entry => has('history_tw')(entry) || has('history_tw_other_books')(entry)).length;
    const projects = [...new Set(twChecks.map(check => check.projectName))].sort();

    console.log(`${name}: ${twChecks.length} translationWords checks with an answer in ${projects.join(', ')}; ` +
      `of ${entries.length} cases, ${withTw} have history_tw (same project), ${withOther} history_tw_other_books, ` +
      `${withEither} either`);
  }

  if (alignmentIndex) {
    const has = key => entry => Object.keys(entry[key]).length > 0;
    const withSame = entries.filter(has('history_alignment')).length;
    const withOther = entries.filter(has('history_alignment_other_books')).length;
    const withParts = entries.filter(entry => entry.alignment_parts.length > 0).length;

    console.log(`${name}: ${alignmentIndex.verses.length} aligned verses; of ${entries.length} cases, ${withSame} have ` +
      `history_alignment (same project), ${withOther} history_alignment_other_books, ${withParts} alignment_parts`);
  }

  const outFile = path.join(OUT_DIR, `${name}_${glOwner}_${glLang}.json`);

  if (entries.length) {
    fs.mkdirSync(OUT_DIR, { recursive: true });
    fs.writeFileSync(outFile, `${JSON.stringify(entries, null, 2)}\n`);
  }
  return {
    file: outFile, entries, groups, total, answered,
  };
}

/**
 * Reads the translationWords checks of every project with the same target language and resource id
 * as `name` (from the folder names: `vi_glt_tit_book` → `vi`, `glt`), with each book's GL bible book.
 * A project whose GL bible book is missing is skipped.
 * @param {string} name - the current project's folder name
 * @param {string} targetLang
 * @param {string} glLang
 * @param {string} glOwner
 * @param {function(string): (object|null)} getOlBook
 * @returns {Array<{projectName: string, glBook: object, contextId: object, selections: Array,
 *   lemmas: Array<string>}>}
 */
function loadTwChecksOfLanguage(name, targetLang, glLang, glOwner, getOlBook) {
  const prefix = name.split('_').slice(0, 2).join('_') + '_';
  const projectsFolder = path.join(TC_HOME, 'projects');
  const checks = [];
  const glBooks = {};

  for (const projectName of fs.readdirSync(projectsFolder).filter(f => f.startsWith(prefix)).sort()) {
    const projectPath = path.join(projectsFolder, projectName);
    const manifest = readJsonIfExists(path.join(projectPath, 'manifest.json'));
    const bookId = manifest?.project?.id;

    if (!bookId || manifest.target_language?.id !== targetLang) {
      continue;
    }

    if (!(bookId in glBooks)) {
      try {
        glBooks[bookId] = loadGlBook(glLang, glOwner, bookId).glBook;
      } catch (e) {
        glBooks[bookId] = null;
      }
    }

    if (!glBooks[bookId]) {
      console.log(`${projectName}: no ${glLang} GL bible book ${bookId}, so its translationWords checks are not used`);
      continue;
    }

    for (const check of loadTwChecks(projectPath, bookId, targetLang, getOlBook, {}, {})) {
      checks.push({
        projectName, glBook: glBooks[bookId], ...check,
      });
    }
  }
  return checks;
}

/**
 * Indexes every aligned verse of the projects with the same target language and resource id as
 * `name` (as {@link loadTwChecksOfLanguage} picks them) by runs of original-language lemmas
 * (`buildAlignmentQuoteIndex`), for the alignment history of translationNotes quotes.
 * @param {string} name - the current project's folder name
 * @param {string} targetLang
 * @param {function(string): (object|null)} getOlBook
 * @returns {object} - from `buildAlignmentQuoteIndex`
 */
function loadAlignmentIndexOfLanguage(name, targetLang, getOlBook) {
  const prefix = name.split('_').slice(0, 2).join('_') + '_';
  const projectsFolder = path.join(TC_HOME, 'projects');
  const verses = [];

  for (const projectName of fs.readdirSync(projectsFolder).filter(f => f.startsWith(prefix)).sort()) {
    const projectPath = path.join(projectsFolder, projectName);
    const manifest = readJsonIfExists(path.join(projectPath, 'manifest.json'));
    const bookId = manifest?.project?.id;
    const olBook = bookId && getOlBook(bookId);

    if (!olBook || manifest.target_language?.id !== targetLang) {
      continue;
    }

    const alignmentFolder = path.dirname(getAlignmentChapterPath(projectPath, bookId, 1));
    const chapterFiles = fs.existsSync(alignmentFolder) ? fs.readdirSync(alignmentFolder).filter(f => /^\d+\.json$/.test(f)) : [];
    const chapters = {};

    for (const file of chapterFiles) {
      const chapter = file.replace('.json', '');
      const alignmentChapter = readJsonIfExists(path.join(alignmentFolder, file)) || {};

      for (const verse of Object.keys(alignmentChapter)) {
        const aligned = toAlignedVerse({
          projectName, bookId, chapter, verse,
          verseText: getVerseText(projectPath, bookId, { chapter, verse }, chapters),
          alignments: alignmentChapter[verse]?.alignments,
        }, olBook[chapter]?.[verse]?.verseObjects);

        if (aligned) {
          verses.push(aligned);
        }
      }
    }
  }
  return buildAlignmentQuoteIndex(verses);
}

/**
 * A translationNotes case's alignment history (plans/translation-notes-suggestions.md, Step 3), from
 * the verses that align the same run of lemmas as its quote, other than its own verse:
 * `history_alignment` (the current project's other verses) and `history_alignment_other_books`, each
 * `{ glKey: { rendering: count } }` keyed by the case's own GL phrase (the renderings are of the same
 * original words, so they are for this phrase), and `alignment_parts` (runs of the quote, in the shape
 * of `tw_parts`).
 * @param {object} alignmentIndex - from {@link loadAlignmentIndexOfLanguage}
 * @param {object} contextId - the translationNotes check
 * @param {Array<{lemma: string}>|null} olWords - its quote's original-language words
 * @param {string} projectName - the current project
 * @param {string} glKey - the case's GL phrase as the history keys it
 * @param {string} targetLang
 * @returns {{historyAlignment: object, historyAlignmentOtherBooks: object, alignmentParts: Array}}
 */
export function getAlignmentHistoryForCase(alignmentIndex, contextId, olWords, projectName, glKey, targetLang) {
  const { whole, parts } = olWords?.length ? getAlignmentQuoteHistory(alignmentIndex, olWords.map(word => word.lemma), {
    targetLang,
    isExcluded: verse => verse.projectName === projectName && isSameVerse(
      {
        reference: {
          bookId: verse.bookId, chapter: verse.chapter, verse: verse.verse,
        },
      }, contextId),
    sourceOf: verse => (verse.projectName === projectName ? 'same' : 'otherBooks'),
  }) : { whole: { same: {}, otherBooks: {} }, parts: [] };
  const keyed = tally => (Object.keys(tally).length && glKey ? { [glKey]: tally } : {});
  return {
    historyAlignment: keyed(whole.same),
    historyAlignmentOtherBooks: keyed(whole.otherBooks),
    alignmentParts: parts,
  };
}

/**
 * Reads a project's translationWords checks (every group) whose quote has aligned target words, with
 * their original-language lemmas, for the `history_tw` of its translationNotes cases. The answers
 * come from the alignments, as the cases' own answers do; saved selections are not used.
 * @param {string} projectPath
 * @param {string} bookId
 * @param {string} targetLang
 * @param {function(string): (object|null)} getOlBook
 * @param {object} chapters - cache of target chapter files, changed in place
 * @param {object} alignmentChapters - cache of alignment chapter files, changed in place
 * @returns {Array<{contextId: object, selections: Array, lemmas: Array<string>}>} - empty when the
 *   project has no translationWords checks
 */
function loadTwChecks(projectPath, bookId, targetLang, getOlBook, chapters, alignmentChapters) {
  const folder = path.join(projectPath, '.apps', 'translationCore', 'index', 'translationWords', bookId);

  if (!fs.existsSync(folder)) {
    return [];
  }

  const checks = [];

  for (const file of fs.readdirSync(folder).filter(f => f.endsWith('.json')).sort()) {
    for (const { contextId } of readJson(path.join(folder, file)).filter(check => check?.contextId)) {
      const verseText = getVerseText(projectPath, bookId, contextId.reference, chapters);
      const alignments = getVerseAlignments(projectPath, bookId, contextId.reference, alignmentChapters, readJsonIfExists);
      const answer = verseText && alignments ?
        getAlignedTargetWords(contextId, verseText, alignments, targetLang, MAX_WORDS) : null;
      const lemmas = answer && (getCaseOlWords(contextId, getOlBook) || []).map(word => word.lemma).filter(Boolean);

      if (lemmas?.length) {
        checks.push({
          contextId, selections: answer.selections, lemmas,
        });
      }
    }
  }
  return checks;
}

/**
 * The translationWords history of a translationNotes quote: the answers of the translationWords checks
 * whose lemmas all occur in the quote, other than checks in the same verse (their answers would give
 * part of this check's words away), counted as the app counts selection history.
 * @param {Array<{glBook: object, contextId: object, selections: Array, lemmas: Array<string>}>}
 *   twChecks - from {@link loadTwChecksOfLanguage}; `glBook` gives the check's GL phrase
 * @param {object} contextId - the translationNotes check
 * @param {Array<{lemma: string}>|null} olWords - its quote's original-language words
 * @param {string} glLang
 * @param {string} targetLang
 * @returns {object} - `{ glPhrase: { targetText: count } }`; `{}` when nothing matches
 */
export function getTwHistoryForQuote(twChecks, contextId, olWords, glLang, targetLang) {
  const quoteLemmas = new Set((olWords || []).map(word => word.lemma).filter(Boolean));

  if (!quoteLemmas.size) {
    return {};
  }

  const matching = twChecks.filter(check => !isSameVerse(check.contextId, contextId) &&
    check.lemmas.every(lemma => quoteLemmas.has(lemma)));
  const history = {};

  // each book's checks with that book of the GL bible
  for (const glBook of new Set(matching.map(check => check.glBook))) {
    getSelectionsForBook(matching.filter(check => check.glBook === glBook), glLang, null, glBook, history,
      null, undefined, targetLang);
  }
  return history;
}

/**
 * The translationWords answers for the words of a translationNotes quote, by the original-language
 * words they are for (the tW check's lemmas), in quote order: the same matching as
 * {@link getTwHistoryForQuote}, with the renderings lowercased as the history keys them.
 * @param {Array<{projectName: string, contextId: object, selections: Array, lemmas: Array<string>}>} twChecks
 * @param {object} contextId - the translationNotes check
 * @param {Array<{lemma: string}>|null} olWords - its quote's original-language words
 * @param {string} projectName - the current project, whose answers go in `same`
 * @param {string} targetLang
 * @returns {Array<{lemmas: Array<string>, quoteIndex: number, same: object, otherBooks: object}>} -
 *   sorted by `quoteIndex` (the first quote word with the part's first lemma), then longest first
 */
export function getTwPartsForQuote(twChecks, contextId, olWords, projectName, targetLang) {
  const quoteLemmas = (olWords || []).map(word => word.lemma);
  const quoteLemmaSet = new Set(quoteLemmas.filter(Boolean));
  const parts = new Map();

  for (const check of twChecks) {
    if (isSameVerse(check.contextId, contextId) || !check.lemmas.every(lemma => quoteLemmaSet.has(lemma))) {
      continue;
    }

    const key = check.lemmas.join(' ');

    if (!parts.has(key)) {
      parts.set(key, {
        lemmas: check.lemmas, quoteIndex: quoteLemmas.indexOf(check.lemmas[0]), same: {}, otherBooks: {},
      });
    }

    const rendering = getSelectionHistoryKey(check.selections.map(word => word.text).join(' '), targetLang);
    const tally = parts.get(key)[check.projectName === projectName ? 'same' : 'otherBooks'];
    tally[rendering] = (tally[rendering] || 0) + 1;
  }
  return [...parts.values()].sort((a, b) => (a.quoteIndex - b.quoteIndex) || (b.lemmas.length - a.lemmas.length));
}

/**
 * Whether two checks are in the same verse (same book, chapter and verse, as their references give them).
 * @param {object} a - contextId
 * @param {object} b - contextId
 * @returns {boolean}
 */
export function isSameVerse(a, b) {
  return ['bookId', 'chapter', 'verse'].every(key => String(a?.reference?.[key]) === String(b?.reference?.[key]));
}

/**
 * Turns a check into a training entry.
 * @param {string} projectName
 * @param {{contextId: object, verseText: string, answer: object, selections: Array}} check
 * @param {object} details
 * @returns {object}
 */
function toEntry(projectName, check, {
  targetLang, glLang, glOwner, glPhrase, history, historyTw, historyTwOtherBooks, twParts, glBibleName, olWords,
  historyAlignment, historyAlignmentOtherBooks, alignmentParts,
}) {
  const {
    contextId, verseText, answer, selections,
  } = check;
  const {
    bookId, chapter, verse,
  } = contextId.reference;
  const occurrence = contextId.occurrence || 1;

  return {
    // the check id makes it unique: a verse can have several checks of one group (different words)
    id: `train-${targetLang}-${bookId}-${chapter}-${verse}-${contextId.groupId}-${contextId.checkId}${occurrence > 1 ? `-${occurrence}` : ''}`,
    targetLang,
    glLang,
    glOwner,
    groupId: contextId.groupId,
    verse: verseText,
    glPhrase,
    ...(occurrence > 1 ? { occurrence } : {}),
    history,
    ...(historyTw ? { history_tw: historyTw } : {}),
    ...(historyTwOtherBooks ? { history_tw_other_books: historyTwOtherBooks } : {}),
    ...(twParts ? { tw_parts: twParts } : {}),
    ...(historyAlignment ? { history_alignment: historyAlignment } : {}),
    ...(historyAlignmentOtherBooks ? { history_alignment_other_books: historyAlignmentOtherBooks } : {}),
    ...(alignmentParts ? { alignment_parts: alignmentParts } : {}),
    expected: [answer.text],
    selections,
    contextId: {
      reference: contextId.reference,
      tool: contextId.tool,
      groupId: contextId.groupId,
      checkId: contextId.checkId,
      quote: contextId.quote,
      quoteString: contextId.quoteString,
      occurrence,
      // the note text, for testing it in the prompt (plans/translation-notes-suggestions.md)
      ...(IS_TN ? { occurrenceNote: contextId.occurrenceNote || '' } : {}),
    },
    olWords,
    tags: ['training', ...(IS_TN ? [TOOL_NAME] : []), contextId.groupId],
    madeUp: false,
    source: `${projectName} ${chapter}:${verse}, ${TOOL_ABBREVIATIONS[TOOL_NAME]} ${contextId.groupId}, GL ${glLang} ${glBibleName}`,
  };
}

/**
 * Reads one target-language verse from the project, caching the chapter files.
 * @param {string} projectPath
 * @param {string} bookId
 * @param {{chapter: number|string, verse: number|string}} reference
 * @param {object} chapters - cache of chapter files, changed in place
 * @returns {string} - '' when the verse is not found
 */
function getVerseText(projectPath, bookId, { chapter, verse }, chapters) {
  if (!(chapter in chapters)) {
    chapters[chapter] = readJsonIfExists(path.join(projectPath, bookId, `${chapter}.json`)) || {};
  }

  const text = chapters[chapter][verse];
  return typeof text === 'string' ? text.trim() : '';
}

/**
 * Loads the book of the GL bible: the first bible id of the gateway language, in `bibleIdSort`
 * order, with a version folder for `glOwner` (the newest such version) whose book is aligned to
 * the original language; if none is aligned, the first with the book. `LLM_TRAINING_GL_BIBLE` names
 * the bible id instead. A GL bible can be aligned
 * for some books only (e.g. Arabic `arst` v4.9 has Titus aligned but not Galatians, which `avd`
 * has), and the app finds a check's GL phrase in the first bible that gives aligned text
 * (`getAlignedGLTextHelperMajor`), so an unaligned book is skipped here too.
 * @param {string} glLang - e.g. 'en'
 * @param {string} glOwner - e.g. 'unfoldingWord'
 * @param {string} bookId
 * @returns {{glBook: object, glBibleName: string}} - `glBibleName` like 'ult/v91_unfoldingWord'
 */
function loadGlBook(glLang, glOwner, bookId) {
  const biblesFolder = path.join(TC_HOME, 'resources', glLang, 'bibles');
  const allBibleIds = fs.existsSync(biblesFolder) ? fs.readdirSync(biblesFolder).sort(bibleIdSort) : [];
  const bibleIds = env.LLM_TRAINING_GL_BIBLE ? [env.LLM_TRAINING_GL_BIBLE] : allBibleIds;
  let firstWithBook = null;

  for (const bibleId of bibleIds) {
    const version = getNewestVersion(path.join(biblesFolder, bibleId), glOwner);
    const bookFolder = version && path.join(biblesFolder, bibleId, version, bookId);

    if (bookFolder && fs.existsSync(bookFolder)) {
      const found = { glBook: readBook(bookFolder), glBibleName: `${bibleId}/${version}` };

      if (isBookAligned(found.glBook)) {
        return found;
      }
      firstWithBook = firstWithBook || found;
    }
  }

  if (firstWithBook) {
    return firstWithBook;
  }
  throw new Error(`no ${glLang} bible from ${glOwner} with book ${bookId} in ${biblesFolder}`);
}

/**
 * Whether any verse of a GL book is aligned to the original language (has a `zaln` milestone).
 * @param {object} book - chapters by number, each verses by number
 * @returns {boolean}
 */
function isBookAligned(book) {
  const hasAlignment = objects => (objects || []).some(object =>
    object?.tag === 'zaln' || hasAlignment(object?.children));

  return Object.values(book).some(chapter => Object.values(chapter || {})
    .some(verse => hasAlignment(verse?.verseObjects)));
}

/**
 * The newest `vNN_<owner>` folder in a bible folder.
 * @param {string} folder
 * @param {string} owner
 * @returns {string|undefined}
 */
function getNewestVersion(folder, owner) {
  if (!fs.statSync(folder).isDirectory()) {
    return undefined;
  }

  const suffix = `_${owner}`;
  return fs.readdirSync(folder)
    .filter(name => name.endsWith(suffix) && /^v[\d.]+$/.test(name.slice(0, -suffix.length)))
    .sort((a, b) => compareVersions(a.slice(1, -suffix.length), b.slice(1, -suffix.length)))
    .pop();
}

function compareVersions(a, b) {
  const pa = a.split('.').map(Number);
  const pb = b.split('.').map(Number);

  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const diff = (pa[i] || 0) - (pb[i] || 0);

    if (diff) {
      return diff;
    }
  }
  return 0;
}

/**
 * Reads a bible book folder of `<chapter>.json` files into `{ chapter: { verse: verseData } }`.
 * @param {string} folder
 * @returns {object}
 */
function readBook(folder) {
  const book = {};

  for (const file of fs.readdirSync(folder).filter(f => /^\d+\.json$/.test(f))) {
    book[parseInt(file, 10)] = readJson(path.join(folder, file));
  }
  return book;
}

function readJson(file) {
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

function readJsonIfExists(file) {
  return fs.existsSync(file) ? readJson(file) : null;
}
