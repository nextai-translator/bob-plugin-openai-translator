import { describe, expect, it, spyOn } from 'bun:test';
import info from '../../public/info.json';
import {
  CHAT,
  CHAT_URL,
  CLAUDE,
  cancelSignal,
  captureRequest,
  GEMINI,
  PLAIN,
  RESPONSES,
} from './host';

const SYSTEM = 'Translate <__source_text__>.';
const USER = '<__source_text__>Hello</__source_text__>';
const GEMINI_URL = 'https://generativelanguage.googleapis.com/v1beta/models';

describe('translation request', () => {
  it.each([
    [
      'Responses',
      RESPONSES,
      'https://api.openai.com/v1/responses',
      { Authorization: 'Bearer key' },
      { model: 'gpt-6-luna', stream: true, instructions: SYSTEM, input: USER },
    ],
    [
      'Chat Completions',
      { ...CHAT, model: 'custom', customModel: ' local ' },
      CHAT_URL,
      { Authorization: 'Bearer key' },
      {
        model: 'local',
        stream: true,
        messages: [
          { role: 'system', content: SYSTEM },
          { role: 'user', content: USER },
        ],
      },
    ],
    [
      'MiniMax',
      { model: 'MiniMax-M3' },
      'https://api.minimax.io/v1/chat/completions',
      { Authorization: 'Bearer key' },
      {
        model: 'MiniMax-M3',
        stream: true,
        messages: [
          { role: 'system', content: SYSTEM },
          { role: 'user', content: USER },
        ],
        reasoning_split: true,
      },
    ],
    [
      'Messages',
      CLAUDE,
      'https://api.anthropic.com/v1/messages',
      { 'anthropic-version': '2026-10-21', 'x-api-key': 'key' },
      {
        model: 'claude-haiku-5-5',
        max_tokens: 32000,
        stream: true,
        system: SYSTEM,
        messages: [{ role: 'user', content: USER }],
      },
    ],
    [
      'Gemini',
      GEMINI,
      `${GEMINI_URL}/gemini-helium:streamGenerateContent?alt=sse`,
      { 'x-goog-api-key': 'key' },
      {
        system_instruction: { parts: [{ text: SYSTEM }] },
        contents: [{ role: 'user', parts: [{ text: USER }] }],
      },
    ],
  ])('follows the %s contract', async (_name, options, url, header, body) => {
    const request = await captureRequest({ ...options, ...PLAIN });
    expect(request).toMatchObject({ method: 'POST', url });
    expect(request.header).toEqual({
      'Content-Type': 'application/json',
      ...header,
    });
    expect(request.body).toEqual(body);
    expect(request.cancelSignal).toBe(cancelSignal);
  });

  it('sends a regular request when streaming is off', async () => {
    const request = await captureRequest({ ...RESPONSES, stream: 'disable' });
    expect(request.body).toMatchObject({ stream: false });
    expect(request.streamHandler).toBeUndefined();
    expect(request.cancelSignal).toBe(cancelSignal);
  });

  it('works with only an API key', async () => {
    const request = await captureRequest({});
    expect(request.url).toBe('https://api.openai.com/v1/responses');
    expect(request.body).toMatchObject({
      model: info.options.find(({ identifier }) => identifier === 'model')
        ?.defaultValue,
    });
  });

  it.each([
    [0, 'key-one'],
    [0.5, 'key-two'],
    [0.99, 'key-three'],
  ])('with a random value of %p uses %s', async (value, key) => {
    const random = spyOn(Math, 'random').mockReturnValue(value);
    const request = await captureRequest({
      apiKeys: ' key-one, ,key-two ,key-three',
    });
    random.mockRestore();
    expect(request.header?.Authorization).toBe(`Bearer ${key}`);
  });

  it.each([
    [
      { apiUrl: 'gateway.example/v1/responses//' },
      'https://gateway.example/v1/responses',
    ],
    [
      { apiUrl: ' http://localhost:1/v1/messages/ ' },
      'http://localhost:1/v1/messages',
    ],
    [
      { apiUrl: 'https://gateway.example/v1beta/models/?tenant=a' },
      'https://gateway.example/v1beta/models/gpt-6-luna:generateContent?tenant=a',
    ],
    [
      { model: 'custom', customModel: 'gemini-next' },
      `${GEMINI_URL}/gemini-next:generateContent`,
    ],
  ])('sends %p to %s', async (options, url) => {
    const request = await captureRequest({ ...options, stream: 'disable' });
    expect(request.url).toBe(url);
  });

  it('keeps a configured Gemini query when streaming', async () => {
    const request = await captureRequest({
      apiUrl: 'https://gateway.example/v1beta/models?tenant=a',
    });
    expect(request.url).toEndWith(
      '/gpt-6-luna:streamGenerateContent?tenant=a&alt=sse',
    );
  });

  it.each([
    [
      'https://r.openai.azure.com/openai/v1/responses?api-version=1',
      { 'api-key': 'key' },
    ],
    [
      'https://proxy.example/openai/deployments/d/responses',
      { 'api-key': 'key' },
    ],
    [
      'https://api.groq.com/openai/v1/chat/completions',
      { Authorization: 'Bearer key' },
    ],
    [
      'https://a.example/responses?u=/openai/deployments/d',
      { Authorization: 'Bearer key' },
    ],
    [
      'https://gateway.example/v1/messages',
      { 'anthropic-version': '2026-10-21', 'x-api-key': 'key' },
    ],
    ['https://gateway.example/v1beta/models', { 'x-goog-api-key': 'key' }],
  ])('authenticates %s with %p', async (apiUrl, header) => {
    const request = await captureRequest({ apiUrl });
    expect(request.header).toEqual({
      'Content-Type': 'application/json',
      ...header,
    });
  });

  it.each([
    ['https://api.minimaxi.com:443/v1/chat/completions', true],
    ['https://api-us.minimax.io/v1/chat/completions', true],
    ['https://api.minimax.io/v1/responses', undefined],
    [CHAT_URL, undefined],
  ])('splits MiniMax reasoning at %s: %p', async (apiUrl, reasoning_split) => {
    const { body } = await captureRequest({ apiUrl, model: 'MiniMax-M3' });
    expect((body as Record<string, unknown>).reasoning_split).toBe(
      reasoning_split as never,
    );
  });
});

describe('disabled reasoning', () => {
  const RESPONSES_GATEWAY = { apiUrl: 'https://gateway.example/v1/responses' };
  const CLAUDE_GATEWAY = { apiUrl: 'https://gateway.example/v1/messages' };
  const GEMINI_GATEWAY = { apiUrl: 'https://gateway.example/v1beta/models' };

  const getBodies = (options: Record<string, string>) =>
    Promise.all(
      ['default', 'disable'].map(
        async (reasoningMode) =>
          (await captureRequest({ ...options, reasoningMode })).body,
      ),
    );
  const thinkingLevel = (level: string) => ({
    generationConfig: { thinkingConfig: { thinkingLevel: level } },
  });

  it.each([
    ['gpt-6-luna', {}, { reasoning: { effort: 'none' } }],
    ['gpt-6.2-sol', {}, { reasoning: { effort: 'low' } }],
    ['gpt-6-luna', CHAT, { reasoning_effort: 'none' }],
    ['claude-haiku-5-5', {}, { thinking: { type: 'disabled' } }],
    ['claude-sonnet-5-5', {}, { thinking: { type: 'between_tools' } }],
    ['claude-sonnet-5-6', {}, { output_config: { effort: 'low' } }],
    ['gemini-helium', {}, thinkingLevel('minimal')],
    ['gemini-4-hydrogen', {}, thinkingLevel('low')],
    ['MiniMax-M3', {}, { thinking: { type: 'disabled' } }],
    ['MiniMax-M3.1-Flash', {}, { reasoning_effort: 'low' }],
    // Only native formats accept a vendor namespace
    [
      'vendor/claude-haiku-5-5',
      CLAUDE_GATEWAY,
      { thinking: { type: 'disabled' } },
    ],
    ['vendor/gemini-helium', GEMINI_GATEWAY, thinkingLevel('minimal')],
    ['vendor/gpt-6-luna', RESPONSES_GATEWAY, {}],
    // Other models and other formats get no guess
    ['gpt-6-luna-snapshot', {}, {}],
    ['claude-next', {}, {}],
    ['gemini-next', {}, {}],
    ['MiniMax-next', {}, {}],
    ['claude-haiku-5-5', CHAT, {}],
    ['constructor', RESPONSES_GATEWAY, {}],
  ])('sends %s %p the fields %p', async (model, options, fields) => {
    const [base, disabled] = await getBodies({ model, ...options });
    expect(disabled).toEqual({ ...base, ...fields });
  });

  it('is available for every model in the menu', async () => {
    const menu = info.options.find(({ identifier }) => identifier === 'model');
    for (const { value } of menu?.menuValues ?? []) {
      if (value === 'custom') continue;
      const [base, disabled] = await getBodies({ model: value });
      expect(disabled, value).not.toEqual(base);
      expect(JSON.stringify(disabled), value).toMatch(
        /"(?:disabled|low|minimal|none)"/,
      );
    }
  });
});
