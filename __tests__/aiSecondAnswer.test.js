/* eslint-env jest */
/**
 * Step 4 of plans/combined-suggestion-quality.md, the cheap check before any retrain: the fine-tuned
 * model's next most likely answer, from llama-server's token probabilities.
 *
 *   AI_ALT=1 npx jest --no-watchman __tests__/aiSecondAnswer.test.js
 *
 * For each case it sends the app's prompt (`buildSingleRequestMessages`, which a parity test keeps equal
 * to what `getBestSelections` sends) to llama-server's `/completion` at temperature 0 with the top token
 * probabilities, then branches: at the `AI_ALT_BRANCHES` places in the answer field (the closing quote
 * included, which gives a longer answer) where the runner-up token is most likely, it forces that token
 * and lets the model finish. One JSON row per case: `{id, greedy, alts: [{text, prob, position}]}`, where
 * `prob` is the runner-up token's probability. `npm run score:merged-list` with `MERGED_LIST_AI_ALT`
 * scores them in second place.
 *
 * Settings: AI_ALT_URL (default http://localhost:8080, a llama-server), AI_ALT_ROOT (default
 * llm-eval-results), AI_ALT_SETS (as MERGED_LIST_SETS), AI_ALT_LIMIT (cases per set), AI_ALT_BRANCHES
 * (default 2), AI_ALT_CONCURRENCY (default 4, the server's `-np`), AI_ALT_OUT (default
 * llm-eval-results/merged-list/ai-alt.jsonl; cases already in it are skipped, so a run can resume),
 * AI_ALT_MODEL (the model name, needed by a router-mode llama-server or LM Studio), AI_ALT_KEY (API key).
 *
 * AI_ALT_MODE=chat does the same through `/v1/chat/completions` only (`logprobs`, `top_logprobs` and the
 * forced start sent as a final assistant message, a prefill), as a server without llama.cpp's
 * `/completion` (LM Studio) would have to: a branch whose start ends inside a character cannot be sent
 * as text and is left out (`skipped` counts them).
 */
import fs from 'fs';
import http from 'http';
import path from 'path';
import {
  answerFieldPositions, findRunnerUpBranch, tokenBytes, utf8DecodeWhole,
} from '../src/utils/aiRunnerUpUtils';
import { buildSingleRequestMessages } from './helpers/fineTuneHelpers';

const env = process.env;
const ROOT = path.resolve(__dirname, '..');
const describeIf = env.AI_ALT === '1' ? describe : describe.skip;

/**
 * POSTs JSON to the server.
 * @param {string} href
 * @param {object} body
 * @returns {Promise<object>}
 */
function postJson(href, body) {
  return new Promise((resolve, reject) => {
    const url = new URL(href);
    const data = Buffer.from(JSON.stringify(env.AI_ALT_MODEL ? { model: env.AI_ALT_MODEL, ...body } : body));
    const request = http.request({
      hostname: url.hostname, port: url.port, path: url.pathname, method: 'POST',
      headers: {
        'Content-Type': 'application/json', 'Content-Length': data.length,
        ...(env.AI_ALT_KEY ? { Authorization: `Bearer ${env.AI_ALT_KEY}` } : {}),
      },
    }, response => {
      const chunks = [];
      response.on('data', chunk => chunks.push(chunk));
      response.on('end', () => {
        try {
          resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
        } catch (e) {
          reject(e);
        }
      });
    });
    request.on('error', reject);
    request.end(data);
  });
}

/**
 * The branch places: the answer-field positions whose best other token is most likely. With a count of 1
 * this is the app's `findRunnerUpBranch`.
 * @param {Array<object>} tokens - `completion_probabilities` or chat `logprobs.content`
 * @param {number} count
 * @returns {Array<{position: number, id?: number, bytes: number[], prob: number}>}
 */
export function branchPlaces(tokens, count) {
  if (count === 1) {
    const branch = findRunnerUpBranch(tokens);
    return branch ? [{
      position: branch.position, id: branch.token.id, bytes: tokenBytes(branch.token), prob: branch.prob,
    }] : [];
  }

  return answerFieldPositions(tokens).map(position => {
    const token = tokens[position];
    const same = top => (top.id !== undefined && token.id !== undefined ? top.id === token.id :
      Buffer.compare(Buffer.from(tokenBytes(top)), Buffer.from(tokenBytes(token))) === 0);
    const other = (token.top_logprobs || []).find(top => !same(top));
    return other ? {
      position, id: other.id, bytes: tokenBytes(other), prob: Math.exp(other.logprob),
    } : null;
  }).filter(Boolean).sort((a, b) => b.prob - a.prob).slice(0, count);
}

/**
 * Branches one case through `/v1/chat/completions` with a text prefill.
 * @param {string} url
 * @param {Array<object>} messages
 * @param {number} branches
 * @returns {Promise<{greedy: string, alts: Array<object>, skipped: number}>}
 */
async function branchByChat(url, messages, branches) {
  const common = { temperature: 0, chat_template_kwargs: { enable_thinking: false } };
  const greedy = await postJson(`${url}/v1/chat/completions`, {
    ...common, messages, max_tokens: 64, logprobs: true, top_logprobs: 5,
  });
  const choice = greedy.choices?.[0] || {};
  const tokens = choice.logprobs?.content || [];
  const alts = [];
  let skipped = 0;

  for (const place of branchPlaces(tokens, branches)) {
    const start = utf8DecodeWhole([...tokens.slice(0, place.position).flatMap(tokenBytes), ...place.bytes]);

    if (start === null) { // ends inside a character
      skipped++;
      continue;
    }

    // eslint-disable-next-line no-await-in-loop
    const branch = await postJson(`${url}/v1/chat/completions`, {
      ...common, max_tokens: 48, messages: [...messages, { role: 'assistant', content: start }],
    });
    const reply = branch.choices?.[0]?.message?.content || '';

    // llama-server gives the whole assistant message, LM Studio only what follows the prefill
    alts.push({
      text: reply.startsWith(start) ? reply : start + reply, prob: place.prob, position: place.position,
    });
  }
  return {
    greedy: choice.message?.content || '', alts, skipped,
  };
}

/**
 * Runs `worker` over `items` with at most `limit` at a time.
 * @param {Array} items
 * @param {number} limit
 * @param {function(*): Promise} worker
 * @returns {Promise<void>}
 */
async function pool(items, limit, worker) {
  let next = 0;

  const run = async () => {
    while (next < items.length) {
      const item = items[next++];
      // eslint-disable-next-line no-await-in-loop
      await worker(item);
    }
  };
  await Promise.all(Array.from({ length: limit }, run));
}

describeIf('AI second answers from token probabilities (AI_ALT=1)', () => {
  test('branches each case', async () => {
    const url = env.AI_ALT_URL || 'http://localhost:8080';
    const root = path.resolve(ROOT, env.AI_ALT_ROOT || 'llm-eval-results');
    const sets = (env.AI_ALT_SETS || 'benchmark/bench-test-sv ot-test/ot-test tamil/tamil-test-sv').split(/\s+/);
    const limit = Number(env.AI_ALT_LIMIT) || Infinity;
    const branches = Number(env.AI_ALT_BRANCHES) || 2;
    const outPath = path.resolve(ROOT, env.AI_ALT_OUT || 'llm-eval-results/merged-list/ai-alt.jsonl');
    const done = new Set(fs.existsSync(outPath) ?
      fs.readFileSync(outPath, 'utf8').split('\n').filter(Boolean).map(line => JSON.parse(line).id) : []);
    const cases = sets.flatMap(set => {
      const [dir, name] = set.split('/');
      return JSON.parse(fs.readFileSync(path.join(root, dir, 'cases', `${name}.json`), 'utf8')).slice(0, limit);
    }).filter(testCase => !done.has(testCase.id));
    const out = fs.openSync(outPath, 'a');
    let count = 0;

    await pool(cases, Number(env.AI_ALT_CONCURRENCY) || 4, async testCase => {
      try {
        const { messages } = buildSingleRequestMessages(testCase);

        if (env.AI_ALT_MODE === 'chat') {
          const row = await branchByChat(url, messages, branches);
          fs.writeSync(out, `${JSON.stringify({ id: testCase.id, ...row })}\n`);
          return;
        }

        const { prompt } = await postJson(`${url}/apply-template`, { messages, chat_template_kwargs: { enable_thinking: false } });
        const greedy = await postJson(`${url}/completion`, {
          prompt, n_predict: 64, temperature: 0, n_probs: 5, cache_prompt: true,
        });
        const tokens = greedy.completion_probabilities || [];
        const alts = [];

        for (const place of branchPlaces(tokens, branches)) {
          const prefixIds = tokens.slice(0, place.position).map(token => token.id);
          const prefixBytes = tokens.slice(0, place.position).flatMap(token => token.bytes || []);
          // eslint-disable-next-line no-await-in-loop
          const branch = await postJson(`${url}/completion`, {
            prompt: [prompt, ...prefixIds, place.id], n_predict: 48, temperature: 0, n_probs: 1, cache_prompt: true,
          });
          const altBytes = place.bytes;
          const branchBytes = (branch.completion_probabilities || []).flatMap(token => token.bytes || []);

          alts.push({
            text: Buffer.from([...prefixBytes, ...altBytes, ...branchBytes]).toString('utf8'),
            prob: place.prob,
            position: place.position,
          });
        }
        fs.writeSync(out, `${JSON.stringify({
          id: testCase.id, greedy: greedy.content, alts,
        })}\n`);
      } catch (e) {
        console.warn(`aiSecondAnswer - ${testCase.id} failed`, e.message);
      }

      if (++count % 500 === 0) {
        console.log(`aiSecondAnswer - ${count} of ${cases.length}`);
      }
    });
    fs.closeSync(out);
  }, 24 * 60 * 60 * 1000);
});
