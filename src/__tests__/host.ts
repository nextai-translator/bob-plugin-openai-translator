import type { Data, TextTranslateQuery } from '@bob-translate/types';
import { pluginValidate, translate } from '../main';

type Options = Record<string, string>;
type HttpRequest = Parameters<(typeof $http)['streamRequest']>[0];

interface Reply {
  data?: unknown;
  chunks?: Array<string | Uint8Array>;
  statusCode?: number;
  /** An error that Bob reports next to the response. */
  error?: unknown;
  /** An error that Bob throws instead of answering. */
  thrown?: unknown;
}

// Bob gives no text for bytes that are not valid UTF-8 on their own.
const createData = (initial: Uint8Array): Data => {
  let bytes = initial;
  return {
    appendData: (data: Data) => {
      bytes = Buffer.concat([bytes, Buffer.from(data.toByteArray())]);
    },
    get length() {
      return bytes.length;
    },
    subData: (start: number, end: number) =>
      createData(bytes.subarray(start, end)),
    toByteArray: () => [...bytes],
    toUTF8: () => {
      try {
        return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
      } catch {
        return undefined;
      }
    },
  } as Data;
};

const installHost = (options: Options, reply: Reply) => {
  const requests: HttpRequest[] = [];
  const host = { requests, delivered: Promise.resolve() };
  const response = {
    response: { statusCode: reply.statusCode ?? 200 },
    ...(reply.error ? { error: reply.error } : {}),
  };
  const start = (request: HttpRequest) => {
    requests.push(request);
    if (reply.thrown) throw reply.thrown;
  };
  const deliver = async (request: HttpRequest) => {
    const send = (chunk: string | Uint8Array) => {
      const rawData = createData(Buffer.from(chunk as string));
      const text = rawData.toUTF8();
      request.streamHandler?.({
        rawData,
        ...(text === undefined ? {} : { text }),
      });
    };
    const chunks = reply.chunks ?? [];
    await Bun.sleep(0);
    chunks.forEach(send);
    await Bun.sleep(0);
    for (let call = 0; call < 2; call++) {
      request.handler?.(response as never);
      send(chunks.join(''));
    }
  };
  Object.assign(globalThis, {
    $option: { apiKeys: 'key', ...options },
    $http: {
      request: async (request: HttpRequest) => {
        start(request);
        return { ...response, data: reply.data };
      },
      // Bob returns at once, delivers through callbacks without the body, and
      // can still call them after a cancelled or finished request.
      streamRequest: (request: HttpRequest) => {
        start(request);
        host.delivered = deliver(request);
      },
    },
  });
  return host;
};

const getOnly = <T>(items: T[]): T => {
  if (items.length !== 1) throw new Error(`Expected 1, got ${items.length}`);
  return items[0];
};

export const cancelSignal = {} as TextTranslateQuery['cancelSignal'];

export const runTranslate = async (
  options: Options,
  reply: Reply,
  query: Partial<TextTranslateQuery> = {},
) => {
  const host = installHost(options, reply);
  const completions: unknown[] = [];
  const streamed: unknown[] = [];
  translate(
    {
      cancelSignal,
      detectFrom: 'en',
      detectTo: 'zh-Hans',
      from: 'auto',
      to: 'auto',
      text: 'Hello',
      onCompletion: (completion) => completions.push(completion),
      onStream: ({ result }) => streamed.push(result),
      ...query,
    },
    () => {},
  );
  await host.delivered;
  await Bun.sleep(0);
  return {
    completion: getOnly(completions),
    requests: host.requests,
    streamed,
  };
};

export const runValidate = async (options: Options, reply: Reply) => {
  const host = installHost(options, reply);
  const validations: unknown[] = [];
  pluginValidate((validation) => validations.push(validation));
  await host.delivered;
  await Bun.sleep(0);
  return { requests: host.requests, validation: getOnly(validations) };
};

export const captureRequest = async (
  options: Options,
  query?: Partial<TextTranslateQuery>,
) => getOnly((await runTranslate(options, { data: {} }, query)).requests);

export const textResult = (text: string) => ({
  from: 'en',
  to: 'zh-Hans',
  content: { format: 'markdown', text },
  toParagraphs: [text],
});

export const sse = (...events: unknown[]): string =>
  events.map((event) => `data: ${JSON.stringify(event)}\n\n`).join('');

export const CHAT_URL = 'https://gateway.example/v1/chat/completions';

export const CHAT = { apiUrl: CHAT_URL };
export const CLAUDE = { model: 'claude-haiku-5-5' };
export const GEMINI = { model: 'gemini-helium' };
export const RESPONSES = { model: 'gpt-6-luna' };

// The default prompts hold text back until a <result> tag, so tests about
// other behavior use a prompt that shows the reply as it is.
export const PLAIN = { customSystemPrompt: 'Translate $sourceTag.' };
