/* eslint-env jest */
import { ALGORITHM } from '../src/common/constants';
import {
  addAiRunnerUpOption,
  AI_RUNNER_UP_MAX_FIRST_QUERY_MS,
  answerFieldPositions,
  findRunnerUpBranch,
  utf8DecodeWhole,
  utf8Encode,
} from '../src/utils/aiRunnerUpUtils';
import { getBestTWordSelectionWithConfidenceFromLlm } from '../src/utils/checkingSuggestionsUtils';
import { LlmRequestQueue } from '../src/utils/LlmRequestQueue';

/**
 * A token as llama-server reports it.
 * @param {string} text
 * @param {number} prob
 * @param {Array<[string, number]>} [others] - other top tokens and their probabilities
 * @param {boolean} [withIds=true] - llama.cpp gives ids, LM Studio does not
 * @returns {object}
 */
function token(text, prob, others = [], withIds = true) {
  const entry = (t, p) => ({
    token: t, bytes: utf8Encode(t), logprob: Math.log(p), ...(withIds && { id: idOf(t) }),
  });
  return { ...entry(text, prob), top_logprobs: [entry(text, prob), ...others.map(([t, p]) => entry(t, p))] };
}

const ids = new Map();

/**
 * @param {string} text
 * @returns {number} a made-up token id
 */
function idOf(text) {
  if (!ids.has(text)) {
    ids.set(text, ids.size + 100);
  }
  return ids.get(text);
}

/**
 * @param {string} text
 * @param {number} confidence
 * @param {object} [extra]
 * @returns {object}
 */
function option(text, confidence, extra = {}) {
  return {
    selections: text.split(' ').map(word => ({ text: word, occurrence: 1 })), confidence, ...extra,
  };
}

const textsOf = list => list.map(o => o.selections.map(s => s.text).join(' '));

// `"iglesia",98` where "la" was the runner-up for the first answer token (20%)
const answerTokens = withIds => [
  token('"', 0.99, [], withIds),
  token('iglesia', 0.75, [['la', 0.2], ['Iglesia', 0.03]], withIds),
  token('"', 0.95, [[' de', 0.04]], withIds),
  token(',', 0.99, [], withIds),
  token('98', 0.6, [['95', 0.4]], withIds), // outside the answer field
];

describe('runner-up branch', () => {
  test('answerFieldPositions covers the answer words and the closing quote', () => {
    expect(answerFieldPositions(answerTokens(true))).toEqual([1, 2]);
    expect(answerFieldPositions([token('"la', 0.9), token(' iglesia"', 0.9)])).toEqual([0, 1]);
  });

  test('findRunnerUpBranch takes the most likely other token in the answer field', () => {
    const branch = findRunnerUpBranch(answerTokens(true));
    expect(branch.position).toBe(1);
    expect(branch.prob).toBeCloseTo(0.2);
    expect(branch.token.id).toBe(idOf('la'));
    expect(utf8DecodeWhole(branch.startBytes)).toBe('"la');
  });

  test('findRunnerUpBranch compares by bytes when there are no ids', () => {
    expect(utf8DecodeWhole(findRunnerUpBranch(answerTokens(false)).startBytes)).toBe('"la');
  });

  test('utf8DecodeWhole gives null for part of a character', () => {
    const tamil = utf8Encode('கிறிஸ்து');
    expect(utf8DecodeWhole(tamil)).toBe('கிறிஸ்து');
    expect(utf8DecodeWhole(tamil.slice(0, 4))).toBeNull();
  });
});

describe('addAiRunnerUpOption', () => {
  const runnerUp = { option: option('la iglesia', 90, { isAiRunnerUp: true }), prob: 0.2 };

  test('puts it second, below option 1', () => {
    const list = addAiRunnerUpOption([option('iglesia', 80), option('Dios', 50)], runnerUp);
    expect(textsOf(list)).toEqual(['iglesia', 'la iglesia', 'Dios']);
    expect(list[1].confidence).toBe(79);
  });

  test('not when unlikely, listed already, or option 2 is an exact history rendering', () => {
    const list = [option('iglesia', 80), option('Dios', 50)];
    expect(addAiRunnerUpOption(list, { ...runnerUp, prob: 0.005 })).toBe(list);
    expect(addAiRunnerUpOption([option('iglesia', 80), option('La iglesia', 50)], runnerUp)).toHaveLength(2);
    expect(addAiRunnerUpOption(list, runnerUp, { exactHistoryOptions: [option('Dios', 50, { isExactHistoryRendering: true })] }))
      .toBe(list);
  });
});

describe('getBestTWordSelectionWithConfidenceFromLlm asks for the runner-up', () => {
  const request = {
    wordList: ['para', 'la', 'iglesia', 'de', 'Dios'],
    targetLangCode: 'es-419',
    glPhrase: 'church',
    glLangCode: 'en',
    previousTranslationData: { church: { iglesia: 3 } },
    lmOptions: { model: 'm', temperature: 0.1 },
  };
  let now;

  beforeEach(() => {
    now = 0;
    jest.spyOn(Date, 'now').mockImplementation(() => now);
    jest.spyOn(console, 'log').mockImplementation(() => {});
    jest.spyOn(console, 'warn').mockImplementation(() => {});
  });

  afterEach(() => {
    delete window.AiAPIs;
    jest.restoreAllMocks();
  });

  /**
   * @param {object} settings
   * @returns {object} the mocked `window.AiAPIs`
   */
  function mockAiAPIs({
    withIds = true, firstQueryMs = 300, features = {
      logprobs: true, prefill: true, tokenCompletion: true,
    },
  } = {}) {
    const query = jest.fn(async (input, options) => { // eslint-disable-line require-await
      if (options.prefill) {
        return { replyText: ' iglesia",80' }; // LM Studio gives only what follows
      }
      now += firstQueryMs;
      return { replyText: '"iglesia",98', tokenLogprobs: options.topLogprobs ? answerTokens(withIds) : undefined };
    });
    const completeTokens = jest.fn().mockResolvedValue({ bytes: utf8Encode(' iglesia",80') });

    window.AiAPIs = {
      query, completeTokens, features,
    };
    return window.AiAPIs;
  }

  test('by token ids on a llama.cpp server', async () => {
    const AiAPIs = mockAiAPIs();
    const result = await getBestTWordSelectionWithConfidenceFromLlm(request);

    expect(AiAPIs.query.mock.calls[0][1].topLogprobs).toBe(5);
    expect(AiAPIs.completeTokens).toHaveBeenCalledTimes(1);
    const { tokenIds, messages } = AiAPIs.completeTokens.mock.calls[0][0];
    expect(tokenIds).toEqual([idOf('"'), idOf('la')]);
    expect(messages.map(m => m.role)).toEqual(['system', 'user']);
    expect(messages[1].content.startsWith('/no_think\n')).toBe(true);
    expect(textsOf(result.bestSelections)).toEqual(['iglesia']);
    expect(textsOf([result.aiRunnerUp.option])).toEqual(['la iglesia']);
    expect(result.aiRunnerUp.prob).toBeCloseTo(0.2);
  });

  test('by a text prefill when the tokens have no ids (LM Studio)', async () => {
    const AiAPIs = mockAiAPIs({ withIds: false });
    const result = await getBestTWordSelectionWithConfidenceFromLlm(request);

    expect(AiAPIs.completeTokens).not.toHaveBeenCalled();
    expect(AiAPIs.query).toHaveBeenCalledTimes(2);
    const [input, options] = AiAPIs.query.mock.calls[1];
    expect(options.prefill).toBe('"la');
    expect(input).toBe(AiAPIs.query.mock.calls[0][0]); // the same prompt, /no_think once
    expect(textsOf([result.aiRunnerUp.option])).toEqual(['la iglesia']);
  });

  test(`no second request when the first took ${AI_RUNNER_UP_MAX_FIRST_QUERY_MS} ms or more`, async () => {
    const AiAPIs = mockAiAPIs({ firstQueryMs: AI_RUNNER_UP_MAX_FIRST_QUERY_MS });
    const result = await getBestTWordSelectionWithConfidenceFromLlm(request);

    expect(AiAPIs.query).toHaveBeenCalledTimes(1);
    expect(AiAPIs.completeTokens).not.toHaveBeenCalled();
    expect(result.aiRunnerUp).toBeUndefined();
    expect(textsOf(result.bestSelections)).toEqual(['iglesia']);
  });

  test('not asked for with thinking on, or from a translationCore without the features', async () => {
    let AiAPIs = mockAiAPIs();
    await getBestTWordSelectionWithConfidenceFromLlm({ ...request, lmOptions: { ...request.lmOptions, enable_thinking: true } });
    expect(AiAPIs.query.mock.calls[0][1].topLogprobs).toBeUndefined();

    AiAPIs = mockAiAPIs({ features: { messages: true } });
    const result = await getBestTWordSelectionWithConfidenceFromLlm(request);
    expect(AiAPIs.query.mock.calls[0][1].topLogprobs).toBeUndefined();
    expect(AiAPIs.query).toHaveBeenCalledTimes(1);
    expect(result.aiRunnerUp).toBeUndefined();
  });

  test('a failed second request leaves the first answer', async () => {
    const AiAPIs = mockAiAPIs();
    AiAPIs.completeTokens.mockRejectedValue(new Error('no /completion'));
    AiAPIs.query.mockImplementation(async (input, options) => { // eslint-disable-line require-await
      if (options.prefill) {
        throw new Error('down');
      }
      return { replyText: '"iglesia",98', tokenLogprobs: answerTokens(true) };
    });

    const result = await getBestTWordSelectionWithConfidenceFromLlm(request);

    expect(textsOf(result.bestSelections)).toEqual(['iglesia']);
    expect(result.aiRunnerUp).toBeUndefined();
  });
});

describe('LlmRequestQueue adds the runner-up', () => {
  test('second, after the merge and before the edge-word option', async () => {
    const log = jest.spyOn(console, 'log').mockImplementation(() => {});
    const queue = new LlmRequestQueue({});
    queue.processNextRequestIfNotBusy = jest.fn();
    queue.doQuery = jest.fn((_, request) => Promise.resolve([request.llmQueryUrl ?
      {
        error: false, model: 'test-model', bestSelections: [option('iglesia', 90)], request,
        aiRunnerUp: { option: option('iglesia de', 70, { isAiRunnerUp: true }), prob: 0.1 },
      } :
      {
        error: false, model: ALGORITHM, bestSelections: [option('Dios', 50)], request,
      }]));

    const callback = jest.fn();

    queue.makeSuggestionRequest({
      key: 'k', llmQueryUrl: 'http://localhost:1234', verseText: 'y la iglesia de Dios',
      edgeWords: { before: { la: [3, 1] }, after: {} }, targetLanguageDetails: { id: 'es' },
    }, callback);
    await queue.processNextRequest();
    log.mockRestore();

    expect(textsOf(callback.mock.calls[0][0].bestSelections)).toEqual(['iglesia', 'la iglesia', 'iglesia de', 'Dios']);
  });

  test('on the fallback path, when the AI gave no parsed answer', async () => {
    const log = jest.spyOn(console, 'log').mockImplementation(() => {});
    const queue = new LlmRequestQueue({});
    queue.processNextRequestIfNotBusy = jest.fn();
    queue.doQuery = jest.fn((_, request) => Promise.resolve([request.llmQueryUrl ?
      {
        error: false, model: '', bestSelections: [], request,
        aiRunnerUp: { option: option('iglesia', 55, { isAiRunnerUp: true }), prob: 0.3 },
      } :
      {
        error: false, model: ALGORITHM, bestSelections: [option('Dios', 50)], request,
      }]));

    const callback = jest.fn();

    queue.makeSuggestionRequest({
      key: 'k', llmQueryUrl: 'http://localhost:1234', verseText: 'y la iglesia de Dios', targetLanguageDetails: { id: 'es' },
    }, callback);
    await queue.processNextRequest();
    log.mockRestore();

    const list = callback.mock.calls[0][0].bestSelections;
    expect(textsOf(list)).toEqual(['Dios', 'iglesia']);
    expect(list[1].confidence).toBe(49);
  });
});
