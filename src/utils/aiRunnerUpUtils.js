/**
 * The AI's runner-up answer (plans/combined-suggestion-quality.md, Step 4): the answer the fine-tuned model
 * would have given next, from the token probabilities of its first answer. At the place in the answer field
 * where the next most likely token is most likely, that token is forced and the model finishes the answer
 * in a second request. Shown second in the list, it raised the 1.7B's top-2 from 7,801 to 8,056 of 9,250
 * checks, with top-1 unchanged.
 *
 * Plain functions only; the requests are made in `checkingSuggestionsUtils.js`.
 */

/** how many top tokens to ask the server for at each place of the answer */
export const AI_RUNNER_UP_TOP_LOGPROBS = 5;

/**
 * The runner-up token must be at least this likely: 1% gave the most right answers in the top 2
 * (+255 against +222 at 5%), shown in about a third of the checks.
 */
export const AI_RUNNER_UP_MIN_PROB = 0.01;

/** the second request is only made when the first answer took less than this, in milliseconds */
export const AI_RUNNER_UP_MAX_FIRST_QUERY_MS = 1500;

/** response tokens for the second request: one answer row */
export const AI_RUNNER_UP_MAX_TOKENS = 48;

const QUOTE_BYTE = 0x22; // "

/**
 * The UTF-8 bytes of a token: its `bytes` when the server gives them, else its text.
 * @param {{bytes?: number[], token?: string}} token
 * @returns {number[]}
 */
export function tokenBytes(token) {
  if (Array.isArray(token?.bytes)) {
    return token.bytes;
  }
  return utf8Encode(token?.token || '');
}

/**
 * @param {string} text
 * @returns {number[]} its UTF-8 bytes
 */
export function utf8Encode(text) {
  const binary = unescape(encodeURIComponent(text)); // one character per byte
  return Array.from(binary, char => char.charCodeAt(0));
}

/**
 * Decodes UTF-8 bytes, or gives null when they are not whole characters (a token can be part of one,
 * e.g. in Tamil or Bengali). Works without `TextDecoder` or `Buffer`.
 * @param {number[]} bytes
 * @returns {string|null}
 */
export function utf8DecodeWhole(bytes) {
  try {
    return decodeURIComponent(bytes.map(byte => `%${(byte & 0xff).toString(16).padStart(2, '0')}`).join(''));
  } catch (e) {
    return null;
  }
}

/**
 * The token positions of the first answer field: after the opening quote, up to and including the token
 * holding the closing quote.
 * @param {Array<{bytes?: number[], token?: string}>} tokens
 * @returns {number[]}
 */
export function answerFieldPositions(tokens) {
  const positions = [];
  let quotes = 0;

  for (let i = 0; i < (tokens || []).length; i++) {
    const bytes = tokenBytes(tokens[i]);
    const count = bytes.filter(byte => byte === QUOTE_BYTE).length;

    if (quotes >= 1 || (quotes === 0 && count >= 2)) {
      positions.push(i);
    } else if (quotes === 0 && count === 1 && utf8DecodeWhole(bytes)?.trim() !== '"') {
      positions.push(i); // a token holding the opening quote and answer text
    }
    quotes += count;

    if (quotes >= 2) {
      break;
    }
  }
  return positions;
}

/**
 * Whether two tokens are the same: by id when the server gives ids (llama.cpp), else by bytes.
 * @param {object} a
 * @param {object} b
 * @returns {boolean}
 */
function sameToken(a, b) {
  if (a.id !== undefined && b.id !== undefined) {
    return a.id === b.id;
  }

  const aBytes = tokenBytes(a);
  const bBytes = tokenBytes(b);
  return aBytes.length === bBytes.length && aBytes.every((byte, i) => byte === bBytes[i]);
}

/**
 * The branch place: the answer-field position whose best other token is most likely. Only the single most
 * likely place is used; taking the next when the first was already listed did worse.
 * @param {Array<object>} tokens - the first answer's tokens, each `{token, bytes, logprob, id?, top_logprobs}`
 * @returns {{position: number, prob: number, token: object, startBytes: number[]}|null} - `token` is the
 *   runner-up token, `startBytes` the answer up to and including it
 */
export function findRunnerUpBranch(tokens) {
  let best = null;

  for (const position of answerFieldPositions(tokens)) {
    const chosen = tokens[position];
    const other = (chosen.top_logprobs || []).find(top => !sameToken(top, chosen));

    if (other && Number.isFinite(other.logprob)) {
      const prob = Math.exp(other.logprob);

      if (!best || prob > best.prob) {
        best = {
          position, prob, token: other,
        };
      }
    }
  }

  if (!best) {
    return null;
  }

  const startBytes = [...tokens.slice(0, best.position).flatMap(tokenBytes), ...tokenBytes(best.token)];
  return { ...best, startBytes };
}

/**
 * Key of an option's words, ignoring case: the same words at another place in the verse are another option.
 * @param {object} option
 * @returns {string}
 */
function optionWordsKey(option) {
  return (option?.selections || [])
    .map(({ text, occurrence }) => `${(text || '').toLowerCase()}${occurrence > 1 ? `:${occurrence}` : ''}`)
    .join(' ');
}

/**
 * Puts the AI's runner-up answer second in the list, when it is likely enough, its words are not listed
 * already and option 2 is not a rendering chosen before for the exact GL phrase (as the edge-word option).
 * Its confidence is kept below option 1's.
 * @param {Array<object>} list - the suggestion list, best first
 * @param {{option: object, prob: number}} [runnerUp] - the AI's runner-up answer and its token's probability
 * @param {object} [settings]
 * @param {number} [settings.minProb=AI_RUNNER_UP_MIN_PROB]
 * @param {Array<object>} [settings.exactHistoryOptions] - the algorithm's options, which carry
 *   `isExactHistoryRendering`
 * @returns {Array<object>} - the list, with the runner-up second when added
 */
export function addAiRunnerUpOption(list, runnerUp, { minProb = AI_RUNNER_UP_MIN_PROB, exactHistoryOptions = [] } = {}) {
  const option = runnerUp?.option;

  if (!list?.length || !option?.selections?.length || !(runnerUp.prob >= minProb)) {
    return list;
  }

  const exact = new Set([...exactHistoryOptions, ...list].filter(o => o?.isExactHistoryRendering).map(optionWordsKey));

  if (list[1] && exact.has(optionWordsKey(list[1]))) {
    return list;
  }

  if (list.some(listed => optionWordsKey(listed) === optionWordsKey(option))) {
    return list; // it agrees with the list
  }

  const confidence = Math.max(0, Math.min(option.confidence ?? 0, (list[0].confidence || 1) - 1));
  return [list[0], { ...option, confidence }, ...list.slice(1)];
}
