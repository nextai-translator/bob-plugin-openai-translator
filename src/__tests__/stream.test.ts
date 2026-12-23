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
  chunks: Array<string | Uint8Array>,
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

  it('keeps characters that arrive in two or more chunks', async () => {
    const bytes = Buffer.from(
      sse(chatDelta('你'), chatDelta('好😀'), chatDelta('', 'stop')),
    );
    for (const size of [1, 2, 5, 64]) {
      const chunks = Array.from(
        { length: Math.ceil(bytes.length / size) },
        (_, index) => bytes.subarray(index * size, (index + 1) * size),
      );
      const { completion } = await run(CHAT, [Buffer.alloc(0), ...chunks]);
      expect(completion).toEqual({ result: textResult('你好😀') });
    }
  });

  it('accepts a byte order mark in its own chunks', async () => {
    const { completion } = await run(CHAT, [
      Buffer.from([0xef, 0xbb]),
      Buffer.from([0xbf]),
      sse(chatDelta('你好', 'stop')),
    ]);
    expect(completion).toEqual({ result: textResult('你好') });
  });

  it('shows the text before a character that never arrives whole', async () => {
    const bytes = Buffer.from(sse(chatDelta('你'), chatDelta('好')));
    const { streamed } = await run(CHAT, [
      bytes.subarray(0, bytes.indexOf('好') + 1),
    ]);
    expect(streamed).toEqual([textResult('你')]);
  });

  it.each([
    ['alone', [0xff]],
    ['in a longer chunk', [0xff, 0xff, 0xff, 0xff]],
    ['after a comment', [...Buffer.from(': ping'), 0xff, 0x0a, 0x0a]],
  ])('fails on invalid bytes %s', async (_name, damaged) => {
    const { completion, streamed } = await run(CHAT, [
      sse(chatDelta('你')),
      Buffer.from(damaged),
      sse(chatDelta('好', 'stop')),
    ]);
    expect(streamed).toEqual([textResult('你')]);
    expect(completion).toMatchObject({
      error: { message: 'API 返回的数据无法读取，译文可能不完整，请重试' },
    });
  });

  it('fails when the last chunk ends inside a character', async () => {
    const { completion } = await run(CHAT, [
      Buffer.concat([
        Buffer.from(sse(chatDelta('你', 'stop'))),
        Buffer.from([0xff]),
      ]),
    ]);
    expect(completion).toHaveProperty('error');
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
    expect(streamed).toEqual(['你', '你好'].map(textResult));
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
      error: {
        type: 'api',
        message: '连接提前结束，译文可能不完整。如果每次都这样，请关闭流式输出',
      },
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
      [{ type: 'error', error: { code: 'server_error', message: 'busy' } }],
      { type: 'api', message: 'busy', addition: 'code: server_error' },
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
      [chatDelta('partial'), chatDelta('', 'network_error')],
      { type: 'api', message: 'API 响应未完成：network_error' },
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
      error: {
        type: 'api',
        message: 'API 返回的数据无法读取，译文可能不完整，请重试',
        addition,
      },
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
    [CHAT, 400, [sse({ error: { message: 'bad' } })], 'api', 'bad'],
    [CHAT, 502, ['a'.repeat(300)], 'api', `HTTP 502: ${'a'.repeat(200)}`],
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
