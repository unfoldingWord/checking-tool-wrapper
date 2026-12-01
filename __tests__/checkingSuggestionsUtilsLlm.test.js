/* eslint-env jest */
import { ALGORITHM } from '../src/common/constants';
import {
  buildTranslationOptionsPrompt,
  capConfidenceWithoutHistory,
  getBestSelections,
  getBestTWordSelectionWithConfidenceFromLlm,
  getAlgorithmCertainConfidenceSetting,
  getExtraParams,
  LLM_NO_HISTORY_MAX_CONFIDENCE,
  parseLlmSelectionOptions,
  queryAiAPI,
} from '../src/utils/checkingSuggestionsUtils';
import viTranslationData from './__fixtures__/tWords/vi_translationData.json';

const wordList = ['Para', 'la', 'iglesia', 'de', 'Éfeso', 'y', 'la', 'iglesia', 'de', 'Roma'];
const iglesia = [{ text: 'iglesia', occurrence: 1 }];
const laIglesia = [{ text: 'la', occurrence: 1 }, { text: 'iglesia', occurrence: 1 }];

describe('parseLlmSelectionOptions', () => {
  test.each([
    ['standard CSV', '"iglesia",98\n"la iglesia",70'],
    ['rows on one line', '"iglesia",98 "la iglesia",70'],
    ['think block with example rows', '<think>maybe "Roma",40 fits</think>\n"iglesia",98\n"la iglesia",70'],
    ['untagged reasoning before the answer', 'The phrase means church.\nExample: "Roma",10\n\nAnswer:\n"iglesia",98\n"la iglesia",70'],
    ['harmony channels', '<|channel|>analysis<|message|>"Roma",5<|end|><|start|>assistant<|channel|>final<|message|>"iglesia",98\n"la iglesia",70'],
    ['markdown fence and list', '```csv\n1. "iglesia", 98%\n2. "la iglesia", 70%\n```'],
    ['curly quotes and semicolons', '“iglesia”;98\n“la iglesia”;70'],
    ['JSON array', '[{"rendering":"iglesia","confidence":0.98},{"rendering":"la iglesia","confidence":0.7}]'],
    ['JSON object wrapper', '{"options":[["iglesia",98],["la iglesia",70]]}'],
    ['unquoted rows', 'iglesia,98\nla iglesia,70'],
    ['positions despite instructions', '"iglesia:3",98\n"la:2 iglesia:3",70'],
  ])('handles %s', (_, answer) => {
    expect(parseLlmSelectionOptions(answer, wordList)).toEqual([
      { selections: iglesia, confidence: 98 },
      { selections: laIglesia, confidence: 70 },
    ]);
  });

  test('restores casing and accents from the verse', () => {
    expect(parseLlmSelectionOptions('"para la iglesia de efeso",90', wordList)).toEqual([{
      selections: [
        { text: 'Para', occurrence: 1 },
        { text: 'la', occurrence: 1 },
        { text: 'iglesia', occurrence: 1 },
        { text: 'de', occurrence: 1 },
        { text: 'Éfeso', occurrence: 1 },
      ],
      confidence: 90,
    }]);
  });

  test('phrase and confidence on separate lines', () => {
    expect(parseLlmSelectionOptions('iglesia\n98', wordList)).toEqual([{ selections: iglesia, confidence: 98 }]);
  });

  test('merges duplicates, caps at 3 options and sorts by confidence', () => {
    const answer = '"iglesia",60\n"Iglesia",95\n"la iglesia",70\n"de Roma",50\n"Roma",40';
    expect(parseLlmSelectionOptions(answer, wordList).map(option => option.confidence)).toEqual([95, 70, 50]);
  });

  test.each([
    ['markers run together on one line', '###REQUEST1"iglesia",98###REQUEST2"",0###REQUEST3"",0'],
    ['markers on their own lines', '### REQUEST 1\n"iglesia",98\n### REQUEST 2\n"",0'],
  ])('parses the first request of a batched answer with %s', (_, answer) => {
    expect(parseLlmSelectionOptions(answer, wordList)).toEqual([{ selections: iglesia, confidence: 98 }]);
    expect(parseLlmSelectionOptions(answer, wordList, 1)).toEqual([]);
  });

  test('parses the requested entry of a batched answer', () => {
    const answer = '###REQUEST1"",0###REQUEST2"Roma",95###REQUEST3"",0';

    expect(parseLlmSelectionOptions(answer, wordList, 1)).toEqual([{ selections: [{ text: 'Roma', occurrence: 1 }], confidence: 95 }]);
  });

  test('returns no options for the "none" answer or unrelated text', () => {
    expect(parseLlmSelectionOptions('"",0', wordList)).toEqual([]);
    expect(parseLlmSelectionOptions('I cannot answer that, 100', wordList)).toEqual([]);
  });
});

describe.skip('getBestTWordSelectionWithConfidenceFromLlm', () => {
  afterEach(() => {
    delete window.AiAPIs;
  });

  test('queries the AI with a capped response length and parses the answer', async () => {
    const query = jest.fn().mockResolvedValue({ replyText: '<think>hmm</think>"iglesia",98', actualModel: 'test-model' });
    window.AiAPIs = { query };

    const results = await getBestTWordSelectionWithConfidenceFromLlm({
      wordList,
      targetLangCode: 'es-419',
      glPhrase: 'church',
      glLangCode: 'en',
      previousTranslationData: { church: { iglesia: 3 } },
    });

    expect(query.mock.calls[0][1].maxTokens).toBe(2048);
    expect(query.mock.calls[0][0]).toContain('"iglesia" (chosen 3 times for "church")');
    expect(results).toMatchObject({
      error: false,
      model: 'test-model',
      bestSelections: [{ selections: iglesia, confidence: 98 }],
    });
  });

  test('reports a failed request as an error', async () => {
    window.AiAPIs = { query: jest.fn().mockResolvedValue({ error: true }) };

    const results = await getBestTWordSelectionWithConfidenceFromLlm({
      wordList,
      targetLangCode: 'es-419',
      glPhrase: 'church',
      glLangCode: 'en',
      previousTranslationData: {},
    });

    expect(results).toMatchObject({ error: true, bestSelections: [] });
  });

  // /no_think at the end of the system prompt made qwen3-4b drop the batch markers (plan W13)
  test('puts /no_think at the start of the system prompt when thinking is off', async () => {
    const query = jest.fn().mockResolvedValue({ replyText: '"iglesia",98' });
    window.AiAPIs = { query };
    const request = {
      wordList, targetLangCode: 'es-419', glPhrase: 'church', glLangCode: 'en', previousTranslationData: {},
    };

    await getBestTWordSelectionWithConfidenceFromLlm(request);
    await getBestTWordSelectionWithConfidenceFromLlm({ ...request, lmOptions: { enable_thinking: true } });

    expect(query.mock.calls[0][1].systemPrompt.startsWith('/no_think\n')).toBe(true);
    expect(query.mock.calls[0][1].systemPrompt.trim().endsWith('/no_think')).toBe(false);
    expect(query.mock.calls[1][1].systemPrompt).not.toContain('/no_think');
  });
});

describe('getBestTWordSelectionWithConfidenceFromLlm with an array', () => {
  const romaList = ['para', 'la', 'iglesia', 'de', 'Roma'];
  const requests = [
    {
      wordList, targetLangCode: 'es-419', glPhrase: 'church', glLangCode: 'en', previousTranslationData: {},
    },
    {
      wordList: romaList, targetLangCode: 'es-419', glPhrase: 'Rome', glLangCode: 'en', previousTranslationData: {},
    },
  ];

  afterEach(() => {
    delete window.AiAPIs;
  });

  test('sends all requests in one query and splits the answer per request', async () => {
    const query = jest.fn().mockResolvedValue({
      replyText: '<think>### REQUEST 2\n"de",10</think>\n### REQUEST 1\n"iglesia",98\n### REQUEST 2\n"Roma",95',
      actualModel: 'test-model',
    });
    window.AiAPIs = { query };

    const results = await getBestTWordSelectionWithConfidenceFromLlm(requests);

    expect(query).toHaveBeenCalledTimes(1);
    expect(query.mock.calls[0][0]).toContain('### REQUEST 1');
    expect(query.mock.calls[0][0]).toContain('### REQUEST 2');
    expect(results).toMatchObject([
      {
        error: false, model: 'test-model', bestSelections: [{ selections: iglesia, confidence: 98 }],
      },
      {
        error: false, model: 'test-model', bestSelections: [{ selections: [{ text: 'Roma', occurrence: 1 }], confidence: 95 }],
      },
    ]);
  });

  test('splits an answer with the markers run together on one line', async () => {
    window.AiAPIs = { query: jest.fn().mockResolvedValue({ replyText: '###REQUEST1"iglesia",98###REQUEST2"Roma",95' }) };

    const results = await getBestTWordSelectionWithConfidenceFromLlm(requests);

    expect(results[0].bestSelections).toEqual([{ selections: iglesia, confidence: 98 }]);
    expect(results[1].bestSelections).toEqual([{ selections: [{ text: 'Roma', occurrence: 1 }], confidence: 95 }]);
  });

  test('leaves unanswered requests empty', async () => {
    window.AiAPIs = { query: jest.fn().mockResolvedValue({ replyText: '### REQUEST 1\n"iglesia",98' }) };

    const results = await getBestTWordSelectionWithConfidenceFromLlm(requests);

    expect(results[0].bestSelections).toEqual([{ selections: iglesia, confidence: 98 }]);
    expect(results[1]).toMatchObject({ error: false, bestSelections: [] });
  });

  test('reports a failed request as an error for every request', async () => {
    window.AiAPIs = { query: jest.fn().mockResolvedValue({ error: true }) };

    const results = await getBestTWordSelectionWithConfidenceFromLlm(requests);

    expect(results).toMatchObject([{ error: true, bestSelections: [] }, { error: true, bestSelections: [] }]);
  });

  test.each([
    ['one row per request is split in order', '"iglesia",98\n"",0', [[{ selections: iglesia, confidence: 98 }], []]],
    ['more rows than requests are left unanswered', '"iglesia",98\n"la iglesia",70\n"",0', [[], []]],
    ['fewer rows than requests are left unanswered', '"iglesia",98', [[], []]],
  ])('an answer without markers: %s', async (_, replyText, expected) => {
    window.AiAPIs = { query: jest.fn().mockResolvedValue({ replyText }) };

    const results = await getBestTWordSelectionWithConfidenceFromLlm(requests);

    expect(results.map(result => result.bestSelections)).toEqual(expected);
  });

  test('returns an empty array for no requests', async () => {
    expect(await getBestTWordSelectionWithConfidenceFromLlm([])).toEqual([]);
  });
});

describe('buildTranslationOptionsPrompt previous translations', () => {
  const VERSE_HEB_9_12 = 'cũng chẳng phải bởi huyết của dê đực và bò con, nhưng bởi huyết của chính mình, Ngài đã vào trong các nơi thánh một lần đủ cả, tự mình kiếm được sự cứu chuộc đời đời.';
  const historyLines = input => input.split('\n').filter(line => / \(chosen \d+ times? for "/.test(line));

  test('keeps a related key whose rendering is in the verse (vi Heb 9:12)', () => {
    const { input } = buildTranslationOptionsPrompt(VERSE_HEB_9_12, 'vi', 'holy places', 'en',
      viTranslationData['ἅγια'].selections);

    expect(input).toContain('"các nơi thánh" (chosen 1 time for "of the holy places")');
  });

  test('lists flat history', () => {
    const { input } = buildTranslationOptionsPrompt('Pablo saludó a la iglesia', 'es-419', 'church', 'en',
      { 'iglesia': 7, 'la iglesia': 3 });

    expect(historyLines(input)).toEqual([
      '"iglesia" (chosen 7 times for "church")',
      '"la iglesia" (chosen 3 times for "church")',
    ]);
  });

  test('sends at most 5 lines when no rendering is in the verse', () => {
    const history = {};

    for (let i = 0; i < 40; i++) {
      history[`key ${i}`] = { [`palabra${i}`]: i + 1 };
    }

    const { input } = buildTranslationOptionsPrompt('Pablo saludó a la iglesia', 'es-419', 'church', 'en', history);
    expect(historyLines(input)).toHaveLength(5);
  });

  test('keeps a rendering found in the verse in another form', () => {
    const { input } = buildTranslationOptionsPrompt('सब विश्वासी एक साथ थे', 'hi', 'faith', 'en',
      { faith: { 'विश्वास': 5 } });

    expect(historyLines(input)).toEqual(['"विश्वास" (chosen 5 times for "faith")']);
  });

  test('lists the better GL key match first', () => {
    const { input } = buildTranslationOptionsPrompt('Por la fe Abraham obedeció y la ley fue dada', 'es-419',
      'the faith', 'en', { 'the law': { 'la ley': 9 }, 'faith': { 'fe': 2 } });
    const lines = historyLines(input);

    expect(lines).toEqual([
      '"fe" (chosen 2 times for "faith")',
      '"la ley" (chosen 9 times for "the law")',
    ]);
  });
});

describe('parseLlmSelectionOptions maps answer words to the verse', () => {
  const words = text => text.split(' ');
  const sel = text => text.split(' ').map(word => ({ text: word, occurrence: 1 }));
  const kirche = words('und die Kirchengemeinde versammelte sich');
  const casa = words('la casa de la madre y la hija');

  test.each([
    ['a compound form, keeping its confidence', '"Kirche",85', kirche, [{ selections: sel('Kirchengemeinde'), confidence: 85 }]],
    ['a compound form, capping a high confidence', '"Kirche",98', kirche, [{ selections: sel('Kirchengemeinde'), confidence: 90 }]],
    ['no unrelated word for a word not in the verse', '"mesa",90', casa, []],
    ['nothing for gateway-language words', '"the church of Ephesus",95', wordList, []],
    ['nothing when half the words are missing', '"la iglesia",40', casa, []],
    ['nothing for confidence 0', '"la casa",0', casa, []],
    ['an inflected form in a non-Latin script', '"विश्वास",95', words('सब विश्वासी एक साथ थे'), [{ selections: sel('विश्वासी'), confidence: 90 }]],
    ['an inflected word in a phrase', '"cuando se reúnen",85', words('cuando se reúnan para comer'), [{ selections: sel('cuando se reúnan'), confidence: 85 }]],
  ])('%s', (_, answer, verseWords, expected) => {
    expect(parseLlmSelectionOptions(answer, verseWords)).toEqual(expected);
  });
});

describe('AI system prompts', () => {
  test('are the same for every request of a kind, with the inflected-form example only for single requests', () => {
    const first = buildTranslationOptionsPrompt('Pablo saludó a la iglesia', 'es-419', 'church', 'en', { church: { iglesia: 2 } });
    const second = buildTranslationOptionsPrompt('सब विश्वासी एक साथ थे', 'hi', 'faith', 'en', { faith: { 'विश्वास': 3 } });
    const batch = buildTranslationOptionsPrompt('Pablo saludó a la iglesia', 'es-419', 'church', 'en', {}, true);

    expect(second.systemPrompt).toBe(first.systemPrompt);
    expect(first.systemPrompt).toContain('Example 2:');
    expect(first.systemPrompt).toContain('Copy exactly those words');
    expect(batch.systemPrompt).not.toContain('Example 2:');
    expect(batch.systemPrompt).not.toContain('Copy exactly those words');
    expect(batch.input).toBe(buildTranslationOptionsPrompt('Pablo saludó a la iglesia', 'es-419', 'church', 'en', {}).input);
  });

  test('a single request with no history lines gets the fixed no-history prompt (N3); a batch does not', () => {
    const withHistory = buildTranslationOptionsPrompt('Pablo saludó a la iglesia', 'es-419', 'church', 'en', { church: { iglesia: 2 } });
    const empty = buildTranslationOptionsPrompt('Pablo saludó a la iglesia', 'es-419', 'church', 'en', {});
    const otherEmpty = buildTranslationOptionsPrompt('सब विश्वासी एक साथ थे', 'hi', 'faith', 'en', { faith: {} });
    const batch = buildTranslationOptionsPrompt('Pablo saludó a la iglesia', 'es-419', 'church', 'en', {}, true);
    const batchWithHistory = buildTranslationOptionsPrompt('Pablo saludó a la iglesia', 'es-419', 'church', 'en', { church: { iglesia: 2 } }, true);

    expect(empty.systemPrompt).not.toBe(withHistory.systemPrompt);
    expect(otherEmpty.systemPrompt).toBe(empty.systemPrompt);
    expect(empty.systemPrompt).not.toMatch(/PREVIOUS|previous|chosen/);
    expect(empty.systemPrompt).toContain('confidence is a whole number from 0 to 70');
    expect(empty.input).not.toContain('PREVIOUS TRANSLATIONS');
    expect(batch.systemPrompt).toBe(batchWithHistory.systemPrompt);
  });
});

describe('getBestSelections temperature', () => {
  afterEach(() => {
    delete window.AiAPIs;
  });

  test.each([
    ['a setting of 0 is used', 0, 0],
    ['no setting uses 0.1', undefined, 0.1],
  ])('%s', async (_, llmTemperature, expected) => {
    const query = jest.fn().mockResolvedValue({ replyText: '"iglesia",98' });
    window.AiAPIs = { query };

    await getBestSelections({
      verseText: 'Pablo saludó a la iglesia',
      llmQueryUrl: 'http://localhost:1234',
      targetLanguageDetails: { id: 'es-419' },
      alignedGLText: 'church',
      gatewayLanguageCode: 'en',
      selectionsData: { selections: {} },
      llmTemperature,
    });

    expect(query.mock.calls[0][1].temperature).toBe(expected);
  });
});

describe('AI extra request params', () => {
  const originalFetch = global.fetch;

  afterEach(() => {
    delete window.AiAPIs;
    global.fetch = originalFetch;
  });

  test('getBestSelections passes llmExtraParams to the AI query', async () => {
    const query = jest.fn().mockResolvedValue({ replyText: '"iglesia",98' });
    window.AiAPIs = { query };

    await getBestSelections({
      verseText: 'Pablo saludó a la iglesia',
      llmQueryUrl: 'http://localhost:1234',
      targetLanguageDetails: { id: 'es-419' },
      alignedGLText: 'church',
      gatewayLanguageCode: 'en',
      selectionsData: { selections: {} },
      llmExtraParams: { seed: 42 },
    });

    expect(query.mock.calls[0][1].extraParams).toEqual({ seed: 42 });
  });

  test('direct request merges extra params, which cannot replace model, stream or messages', async () => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: false, status: 500, text: () => Promise.resolve('error'),
    });

    await expect(queryAiAPI('question', {
      baseUrl: 'http://localhost:1234',
      model: 'my-model',
      temperature: 0.1,
      extraParams: {
        seed: 42,
        temperature: 0.5,
        top_k: undefined,
        model: 'other',
        stream: false,
        messages: [],
      },
    })).rejects.toThrow();

    const body = JSON.parse(global.fetch.mock.calls[0][1].body);

    expect(body.seed).toBe(42);
    expect(body.temperature).toBe(0.5); // extra params can override the sampling settings
    expect('top_k' in body).toBe(false); // undefined keys are left out
    expect(body.model).toBe('my-model');
    expect(body.stream).toBe(true);
    expect(body.messages.map(message => message.role)).toEqual(['system', 'user']);
  });

  test.each([
    ['missing', undefined],
    ['null', null],
    ['an array', [1, 2]],
    ['a string', 'seed=42'],
  ])('getExtraParams ignores extra params that are %s', (_, extraParams) => {
    expect(getExtraParams(extraParams)).toEqual({});
  });
});

describe('getBestSelections with AI and a certain algorithm answer', () => {
  afterEach(() => {
    delete window.AiAPIs;
  });

  test('answers a confidence-100 job with the algorithm and sends only the other job', async () => {
    const query = jest.fn().mockResolvedValue({ replyText: '"Roma",95', actualModel: 'test-model' });
    window.AiAPIs = { query };
    const job = {
      llmQueryUrl: 'http://localhost:1234',
      targetLanguageDetails: { id: 'es-419' },
      gatewayLanguageCode: 'en',
    };

    const results = await getBestSelections([
      {
        ...job, verseText: 'Pablo saludó a la iglesia en Corinto', alignedGLText: 'church',
        selectionsData: { selections: { church: { 'la iglesia': 7 } } },
      },
      {
        ...job, verseText: 'para la iglesia de Roma', alignedGLText: 'Rome', selectionsData: { selections: {} },
      },
    ]);

    expect(query).toHaveBeenCalledTimes(1);
    expect(query.mock.calls[0][0]).toContain('para la iglesia de Roma');
    expect(query.mock.calls[0][0]).not.toContain('Corinto');
    expect(results).toMatchObject([
      {
        model: ALGORITHM, elapsedStr: '0', algorithmFirst: true,
        bestSelections: [{ selections: [{ text: 'la', occurrence: 1 }, { text: 'iglesia', occurrence: 1 }], confidence: 100 }],
      },
      { model: 'test-model', bestSelections: [{ selections: [{ text: 'Roma', occurrence: 1 }], confidence: LLM_NO_HISTORY_MAX_CONFIDENCE }] }, // no history: capped
    ]);
  });

  test('sends thinking off unless llmEnableThinking is set', async () => {
    const query = jest.fn().mockResolvedValue({ replyText: '"Roma",95', actualModel: 'test-model' });
    window.AiAPIs = { query };
    const job = {
      llmQueryUrl: 'http://localhost:1234', targetLanguageDetails: { id: 'es-419' }, gatewayLanguageCode: 'en',
      verseText: 'para la iglesia de Roma', alignedGLText: 'Rome', selectionsData: { selections: {} },
    };

    await getBestSelections([job]);
    await getBestSelections([{ ...job, llmEnableThinking: true }]);

    expect(query.mock.calls[0][1].enable_thinking).toBe(false);
    expect(query.mock.calls[0][0]).toContain('/no_think');
    expect(query.mock.calls[1][1].enable_thinking).toBe(true);
    expect(query.mock.calls[1][0]).not.toContain('/no_think');
    expect(query.mock.calls[1][1].systemPrompt).not.toContain('/no_think');
  });

  test('asks the AI for a confidence-100 job when algorithmCertainConfidence is above 100', async () => {
    const query = jest.fn().mockResolvedValue({ replyText: '"iglesia",90', actualModel: 'test-model' });
    window.AiAPIs = { query };

    const results = await getBestSelections([{
      llmQueryUrl: 'http://localhost:1234',
      targetLanguageDetails: { id: 'es-419' },
      gatewayLanguageCode: 'en',
      verseText: 'Pablo saludó a la iglesia en Corinto',
      alignedGLText: 'church',
      selectionsData: { selections: { church: { 'la iglesia': 7 } } },
      algorithmCertainConfidence: 101,
    }]);

    expect(query).toHaveBeenCalledTimes(1);
    expect(results[0].algorithmFirst).toBeUndefined();
    expect(results[0]).toMatchObject({ model: 'test-model', bestSelections: [{ selections: [{ text: 'iglesia', occurrence: 1 }], confidence: 90 }] });
  });

  test.each([
    ['used when the top option reaches it', 50, true], // the related-key option scores in the 50s
    ['the default when not a number', '80', false],
  ])('algorithmCertainConfidence is %s', async (_, algorithmCertainConfidence, algorithmFirst) => {
    const query = jest.fn().mockResolvedValue({ replyText: '"iglesia",90', actualModel: 'test-model' });
    window.AiAPIs = { query };

    // a related GL key, so the algorithm's top option is below 100
    const results = await getBestSelections([{
      llmQueryUrl: 'http://localhost:1234',
      targetLanguageDetails: { id: 'es-419' },
      gatewayLanguageCode: 'en',
      verseText: 'Pablo saludó a la iglesia en Corinto',
      alignedGLText: 'churches',
      selectionsData: { selections: { church: { 'la iglesia': 7 } } },
      algorithmCertainConfidence,
    }]);

    expect(query).toHaveBeenCalledTimes(algorithmFirst ? 0 : 1);
    expect(results[0].model).toBe(algorithmFirst ? ALGORITHM : 'test-model');
    expect(!!results[0].algorithmFirst).toBe(algorithmFirst);

    if (algorithmFirst) {
      expect(results[0].bestSelections[0].confidence).toBeGreaterThanOrEqual(50);
      expect(results[0].bestSelections[0].confidence).toBeLessThan(100);
    }
  });
});

describe('AI confidence without history (N5)', () => {
  const job = selections => ({
    verseText: 'Pablo saludó a la iglesia',
    llmQueryUrl: 'http://localhost:1234',
    targetLanguageDetails: { id: 'es-419' },
    alignedGLText: 'church',
    gatewayLanguageCode: 'en',
    selectionsData: { selections },
  });

  afterEach(() => {
    delete window.AiAPIs;
  });

  test(`is capped at ${LLM_NO_HISTORY_MAX_CONFIDENCE} with no history, keeping the order`, async () => {
    window.AiAPIs = { query: jest.fn().mockResolvedValue({ replyText: '"iglesia",98\n"la iglesia",75\n"a",40' }) };
    const [result] = await getBestSelections(job({}));

    expect(result.bestSelections.map(option => option.confidence)).toEqual([70, 70, 40]);
    expect(result.bestSelections[0].selections).toEqual([{ text: 'iglesia', occurrence: 1 }]);
  });

  test('is unchanged with history', async () => {
    window.AiAPIs = { query: jest.fn().mockResolvedValue({ replyText: '"iglesia",98' }) };
    // a rendering not in the verse, so the algorithm is not certain and the AI is asked
    const [result] = await getBestSelections(job({ church: { congregación: 3 } }));

    expect(result.bestSelections[0].confidence).toBe(98);
  });

  test('capConfidenceWithoutHistory leaves empty and history results alone', () => {
    const result = { error: false, bestSelections: [{ selections: [], confidence: 90 }] };

    expect(capConfidenceWithoutHistory(result, { church: { iglesia: 1 } })).toBe(result);
    expect(capConfidenceWithoutHistory({ error: true, bestSelections: [] }, {})).toEqual({ error: true, bestSelections: [] });
    expect(capConfidenceWithoutHistory(result, { church: {} }).bestSelections[0].confidence).toBe(70);
    expect(result.bestSelections[0].confidence).toBe(90);
  });
});

describe('getAlgorithmCertainConfidenceSetting', () => {
  test('reads the name tc-ui-toolkit saves, then the older name', () => {
    expect(getAlgorithmCertainConfidenceSetting({ algorithmCertainConfidence: 97 })).toBe(97);
    expect(getAlgorithmCertainConfidenceSetting({ llmAlgorithmCertainConfidence: 90 })).toBe(90);
    expect(getAlgorithmCertainConfidenceSetting({ algorithmCertainConfidence: 97, llmAlgorithmCertainConfidence: 90 })).toBe(97);
    expect(getAlgorithmCertainConfidenceSetting({ algorithmCertainConfidence: 0 })).toBe(0);
  });

  test('gives undefined when neither is a number, so the default is used', () => {
    expect(getAlgorithmCertainConfidenceSetting(null)).toBeUndefined();
    expect(getAlgorithmCertainConfidenceSetting({})).toBeUndefined();
    expect(getAlgorithmCertainConfidenceSetting({ algorithmCertainConfidence: '97' })).toBeUndefined();
    expect(getAlgorithmCertainConfidenceSetting({ algorithmCertainConfidence: undefined, llmAlgorithmCertainConfidence: 92 })).toBe(92);
  });
});

describe('parseLlmSelectionOptions on model output in odd shapes (plans/adversarial-suggestions.md, C3)', () => {
  const wordList = ['para', 'la', 'iglesia', 'de', 'Éfeso'];
  const verseWords = new Set(wordList);
  const shown = options => options.map(({ selections, confidence }) =>
    [selections.map(({ text }) => text).join(' '), confidence]);

  test.each([
    ['fenced JSON', '```json\n[{"text":"iglesia","confidence":95}]\n```', [['iglesia', 95]]],
    ['prose around the rows', 'Sure! Here are the options:\n"iglesia",95\nHope this helps.', [['iglesia', 95]]],
    ['a closed think block', '<think>reasoning about la iglesia</think>\n"iglesia",90', [['iglesia', 90]]],
    ['an unclosed think block', '<think>reasoning about la iglesia and more', []],
    ['confidence over 100', '"iglesia",150', [['iglesia', 100]]],
    ['negative confidence', '"iglesia",-5', []],
    ['a word for the confidence', '"iglesia",high', []],
    ['NaN confidence', '"iglesia",NaN', []],
    ['a decimal confidence', '"iglesia",95.7', [['iglesia', 96]]],
    ['no confidence', '"iglesia"', [['iglesia', 50]]],
    ['words not in the verse', '"casa",95', []],
    ['empty text', '', []],
    ['blank lines', '\n\n\n', []],
    ['empty rows among good ones', '"iglesia",95\n\n"la iglesia",80\n,\n""', [['iglesia', 95], ['la iglesia', 80]]],
    ['the same rows many times', Array(50).fill('"iglesia",90\n"la",50').join('\n'), [['iglesia', 90], ['la', 50]]],
    ['JSON with other keys', '[{"answer":"iglesia","confidence":"90"}]', [['iglesia', 90]]],
    ['a JSON object, not a list', '{"text":"iglesia","confidence":90}', [['iglesia', 90]]],
    ['null', 'null', []],
  ])('%s', (_, answer, expected) => {
    const options = parseLlmSelectionOptions(answer, wordList);

    expect(shown(options)).toEqual(expected);
    // whatever the shape: verse words only, confidences 1-100
    options.forEach(({ selections, confidence }) => {
      expect(selections.every(({ text }) => verseWords.has(text))).toBe(true);
      expect(confidence).toBeGreaterThanOrEqual(1);
      expect(confidence).toBeLessThanOrEqual(100);
    });
  });
});
