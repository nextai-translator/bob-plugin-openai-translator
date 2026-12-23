import { describe, expect, it } from 'bun:test';
import { CHAT, CLAUDE, GEMINI, RESPONSES, runValidate } from './host';

const BEARER = { Authorization: 'Bearer key' };
const PROMPT = 'Reply with OK.';
const MESSAGES = [{ role: 'user', content: PROMPT }];
const CHAT_REPLY = { choices: [{ message: { content: 'OK' } }] };
const RESPONSES_REPLY = {
  output: [{ type: 'message', content: [{ type: 'output_text', text: 'OK' }] }],
};
const GEMINI_URL = 'https://generativelanguage.googleapis.com/v1beta/models';
const MINIMAX_URL = 'https://api.minimax.io/v1/chat/completions';

describe('connection validation', () => {
  it.each([
    [
      { model: 'gpt-6-luna' },
      BEARER,
      { method: 'GET', url: 'https://api.openai.com/v1/models' },
      { data: [] },
    ],
    [
      { apiUrl: 'https://gateway.example/v1/responses', model: 'gpt-6-luna' },
      BEARER,
      {
        method: 'POST',
        url: 'https://gateway.example/v1/responses',
        body: { model: 'gpt-6-luna', input: PROMPT, stream: false },
      },
      RESPONSES_REPLY,
    ],
    [
      {
        apiUrl: 'https://r.openai.azure.com/openai/v1/chat/completions',
        model: 'gpt-6-luna',
      },
      { 'api-key': 'key' },
      {
        method: 'POST',
        url: 'https://r.openai.azure.com/openai/v1/chat/completions',
        body: { model: 'gpt-6-luna', messages: MESSAGES, stream: false },
      },
      CHAT_REPLY,
    ],
    [
      { model: 'MiniMax-M3' },
      BEARER,
      {
        method: 'POST',
        url: MINIMAX_URL,
        body: {
          model: 'MiniMax-M3',
          messages: MESSAGES,
          max_completion_tokens: 8,
          reasoning_split: true,
          stream: false,
          thinking: { type: 'disabled' },
        },
      },
      CHAT_REPLY,
    ],
    [
      { model: 'MiniMax-M4' },
      BEARER,
      {
        method: 'POST',
        url: MINIMAX_URL,
        body: {
          model: 'MiniMax-M4',
          messages: MESSAGES,
          reasoning_effort: 'low',
          reasoning_split: true,
          stream: false,
        },
      },
      CHAT_REPLY,
    ],
    [
      { model: 'claude-haiku-5-5' },
      { 'anthropic-version': '2026-10-21', 'x-api-key': 'key' },
      {
        method: 'POST',
        url: 'https://api.anthropic.com/v1/messages',
        body: {
          model: 'claude-haiku-5-5',
          max_tokens: 16,
          messages: MESSAGES,
        },
      },
      // Thinking can use up the budget before any text
      { type: 'message', stop_reason: 'max_tokens', content: [] },
    ],
    [
      { model: 'gemini-helium' },
      { 'x-goog-api-key': 'key' },
      { method: 'GET', url: GEMINI_URL },
      { models: [] },
    ],
    [
      {
        apiUrl: 'https://gateway.example/v1/models?a=b',
        model: 'gemini-helium',
      },
      { 'x-goog-api-key': 'key' },
      {
        method: 'POST',
        url: 'https://gateway.example/v1/models/gemini-helium:generateContent?a=b',
        body: { contents: [{ role: 'user', parts: [{ text: PROMPT }] }] },
      },
      { candidates: [{ content: { parts: [{ text: 'OK' }] } }] },
    ],
  ])('checks %p', async (options, header, expected, data) => {
    // The reasoning setting must not change what validation sends.
    for (const reasoningMode of ['default', 'disable']) {
      const { requests, validation } = await runValidate(
        { ...options, reasoningMode },
        { data },
      );
      expect(requests).toEqual([
        {
          ...expected,
          header: { 'Content-Type': 'application/json', ...header },
        } as never,
      ]);
      expect(validation).toEqual({ result: true });
    }
  });

  it.each([
    [RESPONSES, {}, 'Models API returned an unexpected response'],
    [GEMINI, {}, 'Gemini Models API returned an unexpected response'],
    [CLAUDE, {}, 'Messages API returned an unexpected response'],
    [CHAT, {}, 'Chat Completions API returned no text'],
    [
      { apiUrl: 'https://gateway.example/v1/responses' },
      {
        output: [
          { type: 'message', content: { type: 'output_text', text: 'OK' } },
        ],
      },
      'Responses API returned no text',
    ],
  ])('rejects %p answering %p', async (options, data, message) => {
    const { validation } = await runValidate(options, { data });
    expect(validation).toEqual({
      result: false,
      error: {
        type: 'api',
        message,
        troubleshootingLink: expect.stringMatching(/^https:/),
      },
    });
  });

  it('reports a rejected key', async () => {
    const { validation } = await runValidate(
      {},
      { statusCode: 401, data: { error: { message: 'bad key' } } },
    );
    expect(validation).toMatchObject({
      result: false,
      error: { type: 'secretKey', message: 'bad key' },
    });
  });

  it('reports a failed connection', async () => {
    const { validation } = await runValidate(
      {},
      { thrown: new Error('reset') },
    );
    expect(validation).toMatchObject({
      result: false,
      error: { type: 'network', message: 'reset' },
    });
  });
});
