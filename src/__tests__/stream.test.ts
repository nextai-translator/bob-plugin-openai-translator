import { describe, expect, it } from 'bun:test';
import {
  CHAT,
  CLAUDE,
  GEMINI,
  PLAIN,
  RESPONSES,
  runTranslate,
  sse,
  textResult,
} from './host';

const responsesDelta = (delta: string) => ({
  type: 'response.output_text.delta',
  delta,
});
const RESPONSES_END = {
  type: 'response.completed',
  response: { status: 'completed' },
};
const chatDelta = (content: string | null, finish_reason: unknown = null) => ({
  choices: [{ delta: { content }, finish_reason }],
});
const claudeDelta = (text: string) => ({
  type: 'content_block_delta',
  delta: { type: 'text_delta', text },
});
const claudeStop = (stop_reason: string) => ({
  type: 'message_delta',
  delta: { stop_reason },
});
const geminiChunk = (text: string, finishReason?: string) => ({
  candidates: [{ content: { parts: [{ text }] }, finishReason }],
});

const run = (
  options: Record<string, string>,
  chunks: string[],
  statusCode = 200,
) => runTranslate({ ...PLAIN, ...options }, { chunks, statusCode });

describe('streaming response', () => {
  it.each([
    [
      'Responses',
      RESPONSES,
      [responsesDelta('哈'), responsesDelta('哈'), RESPONSES_END],
    ],
    ['Chat Completions', CHAT, [chatDelta('哈'), chatDelta('哈', 'stop')]],
    [
      'Messages',
      CLAUDE,
      [
        { type: 'content_block_delta', delta: { type: 'thinking_delta' } },
        claudeDelta('哈'),
        claudeDelta('哈'),
        claudeStop('end_turn'),
        { type: 'message_stop' },
      ],
    ],
    ['Gemini', GEMINI, [geminiChunk('哈'), geminiChunk('哈', 'STOP')]],
  ])('accumulates %s text', async (_name, options, events) => {
    const { completion, streamed } = await run(options, [sse(...events)]);
    expect(streamed).toEqual(['哈', '哈哈'].map(textResult));
    expect(completion).toEqual({ result: textResult('哈哈') });
  });

  it('accepts [DONE] from a service that sends no finish_reason', async () => {
    const { completion } = await run(CHAT, [
      sse(chatDelta('你好')),
      'data: [DONE]\n\n',
    ]);
    expect(completion).toEqual({ result: textResult('你好') });
  });

  it('parses events split at any point and ignores unknown fields', async () => {
    const text = `: ping\r\nx-vendor: a\r\nretry: later\r\n${sse(
      chatDelta('你'),
      chatDelta('好'),
      chatDelta(null, 'stop'),
    ).replaceAll('\n', '\r\n')}data: [DONE]\r\n\r\n`;
    const { completion, streamed } = await run(CHAT, [...text]);
    expect(streamed).toEqual(['你', '你好'].map(textResult));
    expect(completion).toEqual({ result: textResult('你好') });
  });

  it('shows only the text inside result tags', async () => {
    const { completion, streamed } = await run(
      { ...CHAT, customSystemPrompt: '' },
      [
        ...['Note\n', '<res', 'ult>\n你', '好</re', 'sult>'].map((text) =>
          sse(chatDelta(text)),
        ),
        'data: [DONE]\n\n',
      ],
    );
    expect(streamed).toEqual(['你', '你好', '你好'].map(textResult));
    expect(completion).toEqual({ result: textResult('你好') });
  });

  it.each([
    [CHAT, chatDelta('partial')],
    [RESPONSES, responsesDelta('partial')],
    [CLAUDE, claudeDelta('partial')],
    [GEMINI, geminiChunk('partial')],
  ])('fails for %p when the end event is missing', async (options, event) => {
    const { completion, streamed } = await run(options, [sse(event)]);
    expect(streamed).toEqual([textResult('partial')]);
    expect(completion).toMatchObject({
      error: { type: 'api', message: 'API 流式响应未正常完成' },
    });
  });

  it.each([
    [
      RESPONSES,
      [{ type: 'error', code: 'invalid_api_key', message: 'bad', param: null }],
      {
        type: 'secretKey',
        message: 'bad',
        addition: 'code: invalid_api_key, type: error',
      },
    ],
    [
      RESPONSES,
      [
        responsesDelta('partial'),
        {
          type: 'response.failed',
          response: { error: { code: 'server_error', message: 'crashed' } },
        },
      ],
      { type: 'api', message: 'crashed', addition: 'code: server_error' },
    ],
    [
      RESPONSES,
      [
        {
          type: 'response.incomplete',
          response: { incomplete_details: { reason: 'content_filter' } },
        },
      ],
      {
        type: 'api',
        message: 'API 响应未完成：content_filter',
        addition: 'Reason: content_filter',
      },
    ],
    [
      CHAT,
      [{ error: { type: 'permission_error', message: 'denied' } }],
      {
        type: 'secretKey',
        message: 'denied',
        addition: 'type: permission_error',
      },
    ],
    [
      CHAT,
      [chatDelta('partial'), chatDelta('', 'insufficient_system_resource')],
      { type: 'api', message: 'API 响应未完成：insufficient_system_resource' },
    ],
    [
      CHAT,
      [{ ...chatDelta('', 'error'), error: { message: 'upstream failed' } }],
      { type: 'api', message: 'upstream failed' },
    ],
    [
      CHAT,
      [chatDelta('', 'content_filter')],
      { type: 'api', message: 'API 响应未完成：content_filter' },
    ],
    [
      CLAUDE,
      [{ type: 'error', error: { type: 'overloaded_error', message: 'busy' } }],
      { type: 'api', message: 'busy', addition: 'type: overloaded_error' },
    ],
    [
      CLAUDE,
      [claudeDelta('partial'), claudeStop('max_tokens')],
      { type: 'api', message: 'API 响应未完成：max_tokens' },
    ],
    [
      GEMINI,
      [{ error: { status: 'UNAUTHENTICATED', message: 'bad' } }],
      { type: 'secretKey', message: 'bad', addition: 'UNAUTHENTICATED' },
    ],
    [
      GEMINI,
      [geminiChunk('', 'SAFETY')],
      { type: 'api', message: 'API 响应未完成：SAFETY' },
    ],
  ])('stops %p at %p', async (options, events, error) => {
    const { completion } = await run(options, [sse(...events)]);
    expect(completion).toEqual({
      error: { troubleshootingLink: expect.any(String), ...error },
    });
  });

  it.each([
    ['data: not-json\n\n', 'SSE event data is not valid JSON'],
    ['data: null\n\n', 'Unable to parse SSE event'],
    [`data: ${'x'.repeat(1024 * 1024)}`, expect.stringContaining('buffer')],
  ])('rejects a malformed stream %#', async (text, addition) => {
    const { completion } = await run(CHAT, [sse(chatDelta('a')), text]);
    expect(completion).toMatchObject({
      error: { type: 'api', message: '流式响应格式无效', addition },
    });
  });
});

describe('streaming HTTP error', () => {
  it.each([
    [
      CHAT,
      401,
      [' {"error":{"message":"bad ', 'key","type":"authentication_error"}}'],
      'secretKey',
      'bad key',
    ],
    [
      CLAUDE,
      401,
      [
        '{"type":"error","error":{"type":"authentication_error","message":"bad"}}',
      ],
      'secretKey',
      'bad',
    ],
    [CHAT, 401, ['{"error":{"code":"401","message":"no"}}'], 'secretKey', 'no'],
    [RESPONSES, 429, ['{"error":{"message":"quota"}}'], 'api', 'quota'],
    [CHAT, 502, ['upstream\n  error\n'], 'api', 'HTTP 502: upstream error'],
    [CHAT, 502, ['a'.repeat(300)], 'api', `HTTP 502: ${'a'.repeat(200)}`],
    [CHAT, 403, ['<html>Forbidden</html>'], 'secretKey', 'HTTP 403'],
    [CHAT, 401, [], 'secretKey', 'HTTP 401'],
    [CHAT, 500, ['data: not-json\n\n'], 'api', 'HTTP 500: data: not-json'],
  ])(
    '%p %i %p becomes %s: %s',
    async (options, status, chunks, type, message) => {
      const { completion } = await run(options, chunks, status);
      expect(completion).toMatchObject({ error: { type, message } });
    },
  );

  it('reports a JSON error body sent with HTTP 200', async () => {
    const { completion } = await run(CHAT, ['{"error":{"message":"quota"}}']);
    expect(completion).toMatchObject({ error: { message: 'quota' } });
  });
});
