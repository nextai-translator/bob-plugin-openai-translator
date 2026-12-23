import { describe, expect, it } from 'bun:test';
import {
  CHAT,
  CLAUDE,
  GEMINI,
  PLAIN,
  RESPONSES,
  runTranslate,
  textResult,
} from './host';

const getCompletion = async (
  options: Record<string, string>,
  reply: Parameters<typeof runTranslate>[1],
) =>
  (await runTranslate({ ...PLAIN, ...options, stream: 'disable' }, reply))
    .completion;

const responsesText = (text: string) => ({
  status: 'completed',
  output: [{ type: 'message', content: [{ type: 'output_text', text }] }],
});

describe('regular response', () => {
  it.each([
    [
      'Responses',
      RESPONSES,
      {
        output: [
          { type: 'reasoning', content: [{ type: 'text', text: 'hmm' }] },
          {
            type: 'message',
            content: [
              { type: 'output_text', text: '  你' },
              { type: 'output_text', text: '好\n' },
            ],
          },
        ],
      },
    ],
    [
      'Chat Completions',
      CHAT,
      {
        choices: [{ message: { content: '  你好\n' }, finish_reason: 'stop' }],
      },
    ],
    [
      'Messages',
      CLAUDE,
      {
        type: 'message',
        stop_reason: 'end_turn',
        content: [
          { type: 'thinking', thinking: 'hmm' },
          { type: 'text', text: '  你' },
          { type: 'text', text: '好\n' },
        ],
      },
    ],
    [
      'Gemini',
      GEMINI,
      {
        candidates: [
          {
            content: { parts: [{ text: '  你' }, { text: '好\n' }] },
            finishReason: 'STOP',
          },
        ],
      },
    ],
  ])('joins the visible text of a %s body', async (_name, options, data) => {
    expect(await getCompletion(options, { data })).toEqual({
      result: textResult('  你好\n'),
    });
  });

  it('extracts the result only when the prompt asks for tags', async () => {
    const data = responsesText('Note\n<result>\n你好\n</result>');
    expect(
      await getCompletion({ ...RESPONSES, customSystemPrompt: '' }, { data }),
    ).toMatchObject({ result: { toParagraphs: ['你好'] } });
    expect(await getCompletion(RESPONSES, { data })).toMatchObject({
      result: { toParagraphs: ['Note\n<result>\n你好\n</result>'] },
    });
  });

  it.each([
    [
      RESPONSES,
      {
        ...responsesText('partial'),
        status: 'incomplete',
        incomplete_details: { reason: 'max_output_tokens' },
      },
      'API 响应未完成：max_output_tokens',
    ],
    [
      RESPONSES,
      { status: 'failed', error: { message: 'model crashed' } },
      'model crashed',
    ],
    [
      CHAT,
      {
        choices: [{ finish_reason: 'length', message: { content: 'partial' } }],
      },
      'API 响应未完成：length',
    ],
    [
      CHAT,
      {
        choices: [
          { finish_reason: 'aborted', message: { content: 'partial' } },
        ],
      },
      'API 响应未完成：aborted',
    ],
    [CHAT, { error: { message: 'quota' } }, 'quota'],
    [
      CLAUDE,
      { stop_reason: 'refusal', content: [{ type: 'text', text: 'partial' }] },
      'API 响应未完成：refusal',
    ],
    [
      CLAUDE,
      {
        stop_reason: 'model_context_window_exceeded',
        content: [{ type: 'text', text: 'partial' }],
      },
      'API 响应未完成：model_context_window_exceeded',
    ],
    [
      GEMINI,
      {
        candidates: [
          {
            finishReason: 'MAX_TOKENS',
            content: { parts: [{ text: 'partial' }] },
          },
        ],
      },
      'API 响应未完成：MAX_TOKENS',
    ],
    [RESPONSES, responsesText('  '), 'API 未返回译文'],
    [
      RESPONSES,
      {
        output: [
          ...responsesText('part').output,
          { type: 'message', content: {} },
        ],
      },
      'Responses API returned no text',
    ],
    [RESPONSES, { output: [null] }, 'Responses API returned no text'],
    [RESPONSES, null, 'Responses API returned no text'],
    [CHAT, { choices: [] }, 'Chat Completions API returned no text'],
    [CLAUDE, { content: [] }, 'Messages API returned no text'],
    [GEMINI, { candidates: [] }, 'Gemini API returned no text'],
  ])('fails for %p with %p', async (options, data, message) => {
    expect(await getCompletion(options, { data })).toMatchObject({
      error: { type: 'api', message },
    });
  });
});

describe('HTTP error', () => {
  it.each([
    [CHAT, 400, { error: { message: 'bad' } }, 'api', 'bad'],
    [CHAT, 401, { error: { message: 'bad' } }, 'secretKey', 'bad'],
    [CHAT, 403, { error: 'denied' }, 'secretKey', 'denied'],
    [CHAT, 400, { message: 'top' }, 'api', 'top'],
    [
      CHAT,
      403,
      'blocked by\n  proxy',
      'secretKey',
      'HTTP 403: blocked by proxy',
    ],
    [CHAT, 502, '<html>Bad gateway</html>', 'api', 'HTTP 502'],
    [CHAT, 400, '{"error":{"message":"bad"}}', 'api', 'bad'],
    [CHAT, 500, { detail: 'busy' }, 'api', 'HTTP 500: {"detail":"busy"}'],
    [CHAT, 500, undefined, 'api', 'HTTP 500'],
    [
      RESPONSES,
      400,
      { error: { code: 'invalid_api_key', message: 'bad' } },
      'secretKey',
      'bad',
    ],
    [GEMINI, 403, { error: { message: 'no' } }, 'secretKey', 'no'],
  ])(
    'maps %p %i %p to %s: %s',
    async (options, statusCode, data, type, message) => {
      expect(await getCompletion(options, { statusCode, data })).toMatchObject({
        error: { type, message },
      });
    },
  );

  it.each([
    [
      CLAUDE,
      { type: 'error', error: { type: 'permission_error', message: 'no' } },
      'type: permission_error',
    ],
    [
      GEMINI,
      { error: { status: 'PERMISSION_DENIED', message: 'no' } },
      'PERMISSION_DENIED',
    ],
    [
      GEMINI,
      { error: { status: 'INVALID_ARGUMENT', message: 'API key not valid' } },
      'INVALID_ARGUMENT',
    ],
  ])(
    'summarizes a native error body for %p',
    async (options, data, addition) => {
      expect(
        await getCompletion(options, { statusCode: 400, data }),
      ).toMatchObject({
        error: { type: 'secretKey', message: data.error.message, addition },
      });
    },
  );
});

describe('failed connection', () => {
  const bobError = { message: 'offline', debugMessage: 'NSURLError' };

  it.each(['enable', 'disable'])(
    'reports a network error with stream %s',
    async (stream) => {
      const options = { ...CLAUDE, stream };
      const error = {
        type: 'network',
        troubleshootingLink: 'https://platform.claude.com/docs/en/api/overview',
      };
      expect(
        (await runTranslate(options, { error: bobError })).completion,
      ).toEqual({
        error: {
          ...error,
          message: 'offline',
          addition: JSON.stringify(bobError),
        },
      });
      expect(
        (await runTranslate(options, { thrown: new Error('reset') }))
          .completion,
      ).toEqual({ error: { ...error, message: 'reset' } });
    },
  );

  it('reads the error format of older Bob versions', async () => {
    expect(
      await getCompletion(RESPONSES, {
        error: { code: -1009, localizedDescription: 'offline' },
      }),
    ).toMatchObject({ error: { type: 'network', message: 'offline' } });
  });
});
