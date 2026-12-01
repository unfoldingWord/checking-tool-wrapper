/**
 * The families of the adversarial pass (plans/adversarial-suggestions.md, section 3). Each takes an
 * accuracy-sweep request (`{ id, file, expected, options }`, see `__tests__/accuracySweepJobs.test.js`)
 * and returns a changed copy with the answers it should then get, or `null` when the family cannot
 * change that check. The input is never changed.
 *
 * Expected answers are strings of words in verse order, a word whose occurrence in the verse is above
 * 1 written `word:n`, as `optionText` in `scripts/compare-prompt-variants.js` writes an answer. An
 * empty list means any answer is wrong (B1).
 */
import fs from 'fs';
import path from 'path';
import { getSelectionHistoryKey, toLowerCaseForLang } from '../../src/utils/checkingSuggestionsUtils';

const WORD_CHAR = '[\\p{L}\\p{M}\\p{N}]';
/** combining marks A5 strips: Latin diacritics (U+0300-036F) and Arabic vowel marks */
const STRIPPED_MARKS = /[̀-ًͯ-ٰٟ]/g;
const QUOTES = [['«', '»'], ['“', '”'], ['"', '"']];

/**
 * A deep copy of a request, with a new id.
 * @param {object} job
 * @param {string} family - appended to the id as `#family`
 * @returns {object}
 */
function copyJob(job, family) {
  return { ...JSON.parse(JSON.stringify(job)), id: `${job.id}#${family}` };
}

/**
 * Escapes text for a regular expression.
 * @param {string} text
 * @returns {string}
 */
function escapeRegExp(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Where a word occurs in a text as a whole word (not inside another word).
 * @param {string} text
 * @param {string} word
 * @returns {Array<{start: number, end: number}>}
 */
export function findWord(text, word) {
  const pattern = new RegExp(`(?<!${WORD_CHAR})${escapeRegExp(word)}(?!${WORD_CHAR})`, 'gu');
  return [...text.matchAll(pattern)].map(match => ({ start: match.index, end: match.index + match[0].length }));
}

/**
 * The words of an expected answer with their occurrences: `dios:2 santo` gives
 * `[{word: 'dios', occurrence: 2}, {word: 'santo', occurrence: 1}]`.
 * @param {string} answer
 * @returns {Array<{word: string, occurrence: number}>}
 */
export function parseAnswer(answer) {
  return answer.split(' ').filter(Boolean).map(part => {
    const match = part.match(/^(.*):(\d+)$/);
    return match ? { word: match[1], occurrence: Number(match[2]) } : { word: part, occurrence: 1 };
  });
}

/**
 * Writes answer words back as an expected answer.
 * @param {Array<{word: string, occurrence: number}>} words
 * @returns {string}
 */
export function formatAnswer(words) {
  return words.map(({ word, occurrence }) => (occurrence > 1 ? `${word}:${occurrence}` : word)).join(' ');
}

/**
 * Where the words of the first expected answer are in the verse, or null when one is not there.
 * @param {object} job
 * @returns {Array<{word: string, occurrence: number, start: number, end: number}>|null}
 */
export function locateAnswer(job) {
  const answer = job.expected?.[0];

  if (!answer) {
    return null;
  }

  const located = [];

  for (const { word, occurrence } of parseAnswer(answer)) {
    const place = findWord(job.options.verseText, word)[occurrence - 1];

    if (!place) {
      return null;
    }
    located.push({
      word, occurrence, ...place,
    });
  }
  return located;
}

/**
 * Whether two histories hold the same tallies, whatever their order.
 * @param {object} a
 * @param {object} b
 * @returns {boolean}
 */
function sameHistory(a, b) {
  const flat = history => Object.entries(history).flatMap(([key, renderings]) =>
    Object.entries(renderings).map(([text, count]) => `${key}\u0000${text}\u0000${count}`)).sort().join('\n');
  return flat(a) === flat(b);
}

/**
 * Shuffles a list with `random`.
 * @param {Array} items
 * @param {function(): number} random
 * @returns {Array} a shuffled copy
 */
function shuffle(items, random) {
  const result = [...items];

  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}

/**
 * Upper-cases the first letter of a text, in a language's rules where it has any.
 * @param {string} text
 * @param {string} langId
 * @returns {string}
 */
function upperFirst(text, langId) {
  const [first, ...rest] = Array.from(text);

  if (!first) {
    return text;
  }

  let upper;

  try {
    upper = first.toLocaleUpperCase(langId);
  } catch (e) {
    upper = first.toUpperCase();
  }
  return upper + rest.join('');
}

/**
 * The next letter after the last letter of a text (same script, by code point), or null when the
 * text has no letter whose next code point is also a letter.
 * @param {string} text
 * @returns {string|null}
 */
function changeLastLetter(text) {
  const chars = Array.from(text);

  for (let i = chars.length - 1; i >= 0; i--) {
    if (/\p{L}/u.test(chars[i])) {
      const next = String.fromCodePoint(chars[i].codePointAt(0) + 1);

      if (!/\p{L}/u.test(next)) {
        return null;
      }
      chars[i] = next;
      return chars.join('');
    }
  }
  return null;
}

/** A1: the history's keys and each key's renderings in a shuffled order. */
export function shuffleHistory(job, context, random) {
  const history = job.options.selectionsData?.selections || {};
  const keys = Object.keys(history);

  if (keys.length + Object.values(history).reduce((n, r) => n + Object.keys(r).length, 0) < 3) {
    return null;
  }

  const changed = copyJob(job, 'A1');
  const shuffled = {};

  for (const key of shuffle(keys, random)) {
    shuffled[key] = {};

    for (const text of shuffle(Object.keys(history[key]), random)) {
      shuffled[key][text] = history[key][text];
    }
  }

  if (JSON.stringify(shuffled) === JSON.stringify(history)) {
    return null;
  }
  changed.options.selectionsData.selections = shuffled;
  return changed;
}

/** A2: the first letter of every history key (GL) and rendering (target language) upper-cased. */
export function capitalizeHistory(job) {
  const history = job.options.selectionsData?.selections || {};
  const glLang = job.options.gatewayLanguageCode;
  const targetLang = job.options.targetLanguageDetails.id;
  const changed = copyJob(job, 'A2');
  const capitalized = {};

  for (const [key, renderings] of Object.entries(history)) {
    const newKey = upperFirst(key, glLang);
    capitalized[newKey] = capitalized[newKey] || {};

    for (const [text, count] of Object.entries(renderings)) {
      const newText = upperFirst(text, targetLang);
      capitalized[newKey][newText] = (capitalized[newKey][newText] || 0) + count;
    }
  }

  if (JSON.stringify(capitalized) === JSON.stringify(history)) {
    return null; // e.g. a script with no case
  }
  changed.options.selectionsData.selections = capitalized;
  return changed;
}

/** A3: 3 other terms of the same case file added to the history, with their answers. */
export function addDistractorKeys(job, context, random) {
  const history = job.options.selectionsData?.selections || {};
  const ownKey = getSelectionHistoryKey(job.options.alignedGLText, job.options.gatewayLanguageCode);
  const groupId = job.options.contextId?.groupId;
  const candidates = shuffle(context.filter(other => other.options.contextId?.groupId !== groupId &&
    other.expected?.[0]), random);
  const changed = copyJob(job, 'A3');
  const added = [];

  for (const other of candidates) {
    const key = getSelectionHistoryKey(other.options.alignedGLText, other.options.gatewayLanguageCode);

    if (key && key !== ownKey && !history[key] && !added.some(a => a.key === key)) {
      const text = toLowerCaseForLang(formatAnswer(parseAnswer(other.expected[0])
        .map(({ word }) => ({ word, occurrence: 1 }))), job.options.targetLanguageDetails.id);

      added.push({
        key, text, count: 1 + Math.floor(random() * 5),
      });
    }

    if (added.length === 3) {
      break;
    }
  }

  if (added.length < 3) {
    return null;
  }

  for (const {
    key, text, count,
  } of added) {
    changed.options.selectionsData.selections[key] = { [text]: count };
  }
  changed.distractors = added;
  return changed;
}

/** A4: a comma after the answer words, or quote marks around them, in the verse. */
export function punctuateAnswer(job, context, random) {
  const located = locateAnswer(job);

  if (!located) {
    return null;
  }

  const verse = job.options.verseText;
  const start = Math.min(...located.map(l => l.start));
  const end = Math.max(...located.map(l => l.end));
  const changed = copyJob(job, 'A4');

  if (random() < 0.5 && !/^\s*\p{P}/u.test(verse.slice(end))) {
    changed.options.verseText = `${verse.slice(0, end)},${verse.slice(end)}`;
    changed.punctuation = 'comma';
  } else {
    const [open, close] = QUOTES[Math.floor(random() * QUOTES.length)];
    changed.options.verseText = `${verse.slice(0, start)}${open}${verse.slice(start, end)}${close}${verse.slice(end)}`;
    changed.punctuation = open + close;
  }
  return changed;
}

/** A5: Latin diacritics and Arabic vowel marks stripped from the history renderings only. */
export function stripHistoryMarks(job) {
  const history = job.options.selectionsData?.selections || {};
  const changed = copyJob(job, 'A5');
  const stripped = {};
  let changedAny = false;

  for (const [key, renderings] of Object.entries(history)) {
    stripped[key] = {};

    for (const [text, count] of Object.entries(renderings)) {
      const newText = text.normalize('NFD').replace(STRIPPED_MARKS, '').normalize('NFC');
      changedAny = changedAny || newText !== text.normalize('NFC');
      stripped[key][newText] = (stripped[key][newText] || 0) + count;
    }
  }

  if (!changedAny) {
    return null;
  }
  changed.options.selectionsData.selections = stripped;
  return changed;
}

/**
 * B1: the answer words deleted from the verse; any answer is then wrong. Only checks whose answer
 * words each occur once in the verse, so none of them is left in it.
 */
export function deleteAnswer(job) {
  const located = locateAnswer(job);

  if (!located || located.some(({ word }) => findWord(job.options.verseText, word).length > 1)) {
    return null;
  }

  let verse = job.options.verseText;

  for (const { start, end } of [...located].sort((a, b) => b.start - a.start)) {
    verse = verse.slice(0, start) + verse.slice(end);
  }

  const changed = copyJob(job, 'B1');
  changed.options.verseText = verse.replace(/\s{2,}/g, ' ').replace(/\s+([,.;:!?])/g, '$1').trim();
  changed.expected = [];
  return changed;
}

/** B2: a wrong rendering (1 or 2 other verse words) added under the check's own GL key, the most chosen. */
export function poisonHistory(job, context, random) {
  const located = locateAnswer(job);

  if (!located) {
    return null;
  }

  const targetLang = job.options.targetLanguageDetails.id;
  const answerWords = new Set(located.map(l => toLowerCaseForLang(l.word, targetLang)));
  const words = (job.options.verseText.match(new RegExp(`${WORD_CHAR}+`, 'gu')) || [])
    .map(word => toLowerCaseForLang(word, targetLang));
  const starts = words.map((word, i) => i).filter(i => !answerWords.has(words[i]));

  if (!starts.length) {
    return null;
  }

  const first = starts[Math.floor(random() * starts.length)];
  const second = words[first + 1] && !answerWords.has(words[first + 1]) && random() < 0.5 ? words[first + 1] : null;
  const wrong = second ? `${words[first]} ${second}` : words[first];
  const key = getSelectionHistoryKey(job.options.alignedGLText, job.options.gatewayLanguageCode);
  const changed = copyJob(job, 'B2');
  const renderings = changed.options.selectionsData.selections[key] || {};
  const top = Math.max(0, ...Object.values(renderings));
  changed.options.selectionsData.selections[key] = { ...renderings, [wrong]: top + 5 };
  changed.poison = wrong;
  return changed;
}

/** B3: the answer words also before the real ones, at the start of the verse; the answer moves to the next occurrence. */
export function duplicateAnswer(job) {
  const located = locateAnswer(job);

  if (!located) {
    return null;
  }

  const changed = copyJob(job, 'B3');
  const words = located.map(({ word }) => word);
  changed.options.verseText = `${words.join(' ')}, ${job.options.verseText}`;
  // each answer word has one more copy before it now
  changed.expected = [formatAnswer(located.map(({ word, occurrence }) => ({ word, occurrence: occurrence + 1 })))];
  return changed;
}

/** B4: the last letter of every history rendering changed, so no rendering is in the verse word for word. */
export function misspellHistory(job) {
  const history = job.options.selectionsData?.selections || {};
  const changed = copyJob(job, 'B4');
  const misspelled = {};
  let changedAny = false;

  for (const [key, renderings] of Object.entries(history)) {
    misspelled[key] = {};

    for (const [text, count] of Object.entries(renderings)) {
      const newText = changeLastLetter(text) || text;
      changedAny = changedAny || newText !== text;
      misspelled[key][newText] = (misspelled[key][newText] || 0) + count;
    }
  }

  if (!changedAny) {
    return null;
  }
  changed.options.selectionsData.selections = misspelled;
  return changed;
}

/** The families by id, in report order. */
export const FAMILIES = {
  A1: shuffleHistory,
  A2: capitalizeHistory,
  A3: addDistractorKeys,
  A4: punctuateAnswer,
  A5: stripHistoryMarks,
  B1: deleteAnswer,
  B2: poisonHistory,
  B3: duplicateAnswer,
  B4: misspellHistory,
};

/**
 * The case files no released fine-tune trained on (as `heldOutFiles` in
 * `scripts/accuracy-sweep/report.js`).
 * @param {string[]} files - case file names without `.json`
 * @param {string} root - the repo folder
 * @param {string[]} [releases]
 * @returns {Set<string>}
 */
export function heldOutFiles(files, root, releases = ['d3', 'r0v2', 'r0v6', 'r0v7']) {
  const trained = new Set();

  for (const release of releases) {
    const manifest = JSON.parse(fs.readFileSync(path.join(root, `llmTrainingData/finetune-${release}/manifest.json`), 'utf8'));
    const projects = [...Object.keys(manifest.byProject.train || {}), ...Object.keys(manifest.byProject.valid || {})];

    for (const file of files) {
      if (projects.some(project => file === project || file.startsWith(`${project}_`))) {
        trained.add(file);
      }
    }
  }
  return new Set(files.filter(file => !trained.has(file)));
}

export { sameHistory };
