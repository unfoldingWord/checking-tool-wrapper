/* eslint-env jest */
/**
 * `withoutSameVerseHistory`: the case files' history without the answers of earlier checks in the same
 * verse (2026-12-01), and the in-place edit of the case files built before then:
 *
 *   LLM_TRAINING_SAME_VERSE_HISTORY=1 [LLM_TRAINING_SAME_VERSE_REBUILT_DIR=DIR] \
 *     npx jest --no-watchman __tests__/sameVerseHistory.test.js
 *
 * Edits every file in `llmTrainingData` with `withoutSameVerseHistory`, keeping ids and the other
 * fields. A group's first check has no case of its own, so when it shares a verse with the next check
 * its answer cannot be taken off here; with LLM_TRAINING_SAME_VERSE_REBUILT_DIR (files rebuilt with the
 * builder, e.g. into a scratch folder) the cases the rebuild drops for that reason are dropped too.
 * Then the history of every `llmTrainingData/promptEval` case with a `sourceFile` is replaced by its
 * source case's, and cases whose source was dropped are dropped. Rerun the algorithm afterwards.
 */
import fs from 'fs';
import path from 'path';
import { withoutSameVerseHistory } from './helpers/suggestionsHelpers';
import { isSameVerse } from './buildLlmTrainingData.test';

const entry = (id, verse, glPhrase, answer, history, { bookId = 'jon', groupId = 'god' } = {}) => ({
  id,
  targetLang: 'es-419',
  glLang: 'en',
  groupId,
  glPhrase,
  history,
  selections: answer.split(' ').map(text => ({ text, occurrence: 1 })),
  contextId: {
    reference: {
      bookId, chapter: 3, verse,
    }, groupId,
  },
});

describe('withoutSameVerseHistory', () => {
  test('takes off the answers of earlier cases in the same verse, keeping the rest', () => {
    const {
      entries, changed, dropped, unmatched,
    } = withoutSameVerseHistory([
      entry('a', 9, 'God', 'Dios', { god: { dios: 1 } }),
      entry('b', 10, 'God', 'Dios', { god: { dios: 2 } }),
      // b is in the same verse: its Dios comes off; a's stays
      entry('c', 10, 'God', 'Dios', { god: { dios: 3 } }),
    ]);

    expect(entries.map(e => e.history)).toEqual([{ god: { dios: 1 } }, { god: { dios: 2 } }, { god: { dios: 2 } }]);
    expect({
      changed, dropped, unmatched,
    }).toEqual({
      changed: 1, dropped: [], unmatched: 0,
    });
  });

  test('drops a case whose history becomes empty, but still counts its answer for later cases', () => {
    const { entries, dropped } = withoutSameVerseHistory([
      entry('a', 10, 'God', 'Dios', { lord: { señor: 1 } }),
      entry('b', 10, 'God', 'Dios', { god: { dios: 1 } }),
      entry('c', 10, 'the God', 'el Dios', { god: { dios: 2 } }),
    ]);

    expect(dropped).toEqual(['b', 'c']);
    expect(entries.map(e => e.id)).toEqual(['a']);
  });

  test('other groups, other books and unmatched answers', () => {
    const result = withoutSameVerseHistory([
      entry('a', 10, 'God', 'Dios', { god: { dios: 1 } }),
      entry('b', 10, 'God', 'Dios', { god: { dios: 1 } }, { groupId: 'lord' }), // another group
      entry('c', 10, 'God', 'Dios', { god: { dios: 1 } }, { bookId: 'rut' }), // another book
      entry('d', 10, 'God', 'Dios', { lord: { dios: 1 }, god: { deidad: 1 } }), // a's answer is not in it
    ]);

    expect(result.entries.map(e => e.history)).toEqual([
      { god: { dios: 1 } }, { god: { dios: 1 } }, { god: { dios: 1 } }, { lord: { dios: 1 }, god: { deidad: 1 } },
    ]);
    expect(result.unmatched).toBe(1);
  });

  test('isSameVerse compares book, chapter and verse', () => {
    const ref = (bookId, chapter, verse) => ({
      reference: {
        bookId, chapter, verse,
      },
    });
    expect(isSameVerse(ref('jon', 3, 10), ref('jon', '3', '10'))).toBe(true);
    expect(isSameVerse(ref('jon', 3, 10), ref('rut', 3, 10))).toBe(false);
    expect(isSameVerse(ref('jon', 3, 10), ref('jon', 3, 9))).toBe(false);
  });
});

const EDIT = process.env.LLM_TRAINING_SAME_VERSE_HISTORY === '1';
const REBUILT_DIR = process.env.LLM_TRAINING_SAME_VERSE_REBUILT_DIR;

(EDIT ? describe : describe.skip)('edit the case files in place', () => {
  test('takes same-verse answers out of every case file and the prompt-eval sets', () => {
    const dataDir = path.resolve(__dirname, '..', 'llmTrainingData');
    const historiesByFile = new Map();
    const report = [];
    const totals = {
      cases: 0, changed: 0, dropped: 0, gap: 0, unmatched: 0, rebuiltDiffer: 0,
    };

    for (const name of fs.readdirSync(dataDir).filter(f => f.endsWith('.json')).sort()) {
      const file = path.join(dataDir, name);
      const entries = JSON.parse(fs.readFileSync(file, 'utf8'));
      const edited = withoutSameVerseHistory(entries);
      let kept = edited.entries;
      let gap = 0;
      let rebuiltDiffer = 0;
      const rebuiltFile = REBUILT_DIR && path.join(REBUILT_DIR, name);

      if (rebuiltFile && fs.existsSync(rebuiltFile)) {
        const rebuilt = new Map(JSON.parse(fs.readFileSync(rebuiltFile, 'utf8')).map(e => [e.id, e]));
        const sorted = history => JSON.stringify(Object.keys(history).sort()
          .map(key => [key, Object.entries(history[key]).sort()]));
        // a case the rebuild has no more, whose history was only same-verse answers: the gap
        const before = new Map(entries.map(e => [e.id, e]));

        kept = kept.filter(e => {
          if (rebuilt.has(e.id) || !before.has(e.id)) {
            return true;
          }
          gap++;
          return false;
        });
        rebuiltDiffer = kept.filter(e => rebuilt.has(e.id) && sorted(rebuilt.get(e.id).history) !== sorted(e.history)).length;
      }

      historiesByFile.set(name.replace(/\.json$/, ''), new Map(kept.map(e => [e.id, e.history])));

      if (kept.length !== entries.length || edited.changed) {
        fs.writeFileSync(file, `${JSON.stringify(kept, null, 2)}\n`);
      }
      report.push(`${name}: ${entries.length} cases, ${edited.changed} histories changed, ${edited.dropped.length} dropped, ` +
        `${gap} dropped as the rebuild does, ${edited.unmatched} unmatched, ${rebuiltDiffer} differ from the rebuild`);
      totals.cases += entries.length;
      totals.changed += edited.changed;
      totals.dropped += edited.dropped.length;
      totals.gap += gap;
      totals.unmatched += edited.unmatched;
      totals.rebuiltDiffer += rebuiltDiffer;
    }

    const evalDir = path.join(dataDir, 'promptEval');
    const evalTotals = { changed: 0, dropped: 0 };

    for (const name of fs.existsSync(evalDir) ? fs.readdirSync(evalDir).filter(f => f.endsWith('.json')).sort() : []) {
      const file = path.join(evalDir, name);
      const entries = JSON.parse(fs.readFileSync(file, 'utf8'));

      if (!Array.isArray(entries)) {
        continue;
      }

      let changed = 0;
      const kept = [];

      for (const entry of entries) {
        const histories = entry?.sourceFile && historiesByFile.get(entry.sourceFile);

        if (!histories || String(entry.id).endsWith('#nohist')) {
          kept.push(entry);
        } else if (!histories.has(entry.sourceId)) {
          evalTotals.dropped++;
        } else if (JSON.stringify(histories.get(entry.sourceId)) !== JSON.stringify(entry.history)) {
          changed++;
          kept.push({ ...entry, history: histories.get(entry.sourceId) });
        } else {
          kept.push(entry);
        }
      }

      if (changed || kept.length !== entries.length) {
        fs.writeFileSync(file, `${JSON.stringify(kept, null, 2)}\n`);
      }
      evalTotals.changed += changed;
      report.push(`promptEval/${name}: ${entries.length} cases, ${changed} histories changed, ${entries.length - kept.length} dropped`);
    }
    report.push(`total: ${JSON.stringify(totals)}; promptEval: ${JSON.stringify(evalTotals)}`);
    fs.mkdirSync(path.join(dataDir, 'results'), { recursive: true });
    fs.writeFileSync(path.join(dataDir, 'results', 'sameVerseHistoryEdit.txt'), `${report.join('\n')}\n`);
    console.log(report.slice(-1)[0]);
  }, 3600000);
});
