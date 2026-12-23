import type { HttpResponse, ServiceError } from '@bob-translate/types';
import { createParser } from 'eventsource-parser';
import { DOCUMENTATION_URLS, type PluginConfig } from './config';
import { createApiError, NO_TEXT, toServiceError } from './error';
import { asRecord, type Json } from './json';
import { PROTOCOLS } from './protocols';

type HttpRequest = Parameters<(typeof $http)['request']>[0];

const MAX_BODY_LENGTH = 1024 * 1024;
const ERROR_PREVIEW_LENGTH = 200;

export const createHeaders = (
  config: PluginConfig,
): Record<string, string> => ({
  'Content-Type': 'application/json',
  ...PROTOCOLS[config.protocol].createAuthHeaders(config),
});

export const createGenerationRequest = (
  config: PluginConfig,
  stream: boolean,
  body: Json,
): HttpRequest => ({
  method: 'POST',
  url: PROTOCOLS[config.protocol].getUrl?.(config, stream) ?? config.endpoint,
  header: createHeaders(config),
  body,
});

const receive = async (
  config: PluginConfig,
  send: () => Promise<HttpResponse>,
): Promise<HttpResponse> => {
  try {
    const response = await send();
    if (response.error) throw response.error;
    return response;
  } catch (error) {
    throw {
      ...toServiceError(error, '网络请求失败'),
      type: 'network',
      troubleshootingLink: DOCUMENTATION_URLS[config.provider],
    } satisfies ServiceError;
  }
};

const parseJson = (text: string): unknown => {
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
};

const createHttpError = (
  { protocol }: PluginConfig,
  statusCode: number,
  body: unknown,
): ServiceError => {
  const data = asRecord(typeof body === 'string' ? parseJson(body) : body);
  const providerMessage = [
    data.error,
    asRecord(data.error).message,
    data.message,
  ].find((text) => text && typeof text === 'string') as string | undefined;
  const preview = (typeof body === 'string' ? body : JSON.stringify(body) || '')
    .slice(0, ERROR_PREVIEW_LENGTH)
    .replace(/\s+/g, ' ')
    .trim();
  const isReadable = preview && !preview.startsWith('<');
  return {
    type: 'api',
    ...PROTOCOLS[protocol].findStreamError(data),
    ...((statusCode === 401 || statusCode === 403) && { type: 'secretKey' }),
    message:
      providerMessage ??
      (isReadable ? `HTTP ${statusCode}: ${preview}` : `HTTP ${statusCode}`),
  };
};

export const requestData = async (
  config: PluginConfig,
  request: HttpRequest,
): Promise<Json> => {
  const response = await receive(config, () => $http.request(request));
  const { statusCode } = response.response;
  if (statusCode >= 400) {
    throw createHttpError(config, statusCode, response.data);
  }
  return asRecord(response.data);
};

export const requestText = async (
  config: PluginConfig,
  request: HttpRequest,
): Promise<string> => {
  const { findResponseError, readText } = PROTOCOLS[config.protocol];
  const data = await requestData(config, request);
  const error = findResponseError(data);
  if (error) throw error;

  let text = '';
  try {
    text = readText(data);
  } catch {
    // The response does not have the API's shape.
  }
  if (!text) throw createApiError(NO_TEXT);
  return text;
};

// Returns the text and the bytes after it that do not decode yet. Bob 1.22.0
// has no `length` on its data objects, and `subData` fails at the end of them.
const decode = (bytes: number[]): [text: string, rest: number[]] => {
  for (let end = bytes.length; end > 0 && end > bytes.length - 4; end -= 1) {
    const text = $data.fromByteArray(bytes.slice(0, end)).toUTF8();
    if (typeof text === 'string') return [text, bytes.slice(end)];
  }
  return ['', bytes];
};

export const streamText = async (
  config: PluginConfig,
  request: HttpRequest,
  onText: (text: string) => void,
): Promise<string> => {
  const { findStreamError, isStreamEnd, readStreamText } =
    PROTOCOLS[config.protocol];
  let body = '';
  let text = '';
  let ended = false;
  let closed = false;
  let undecoded: number[] = [];
  let streamError: ServiceError | undefined;
  let errorEvent: Json | undefined;

  const failParsing = (addition: string) => {
    streamError = {
      ...createApiError('API 返回的数据无法读取，译文可能不完整，请重试'),
      addition,
    };
  };
  const handleEvent = (data: string) => {
    if (!data) return;
    if (data === '[DONE]') {
      ended ||= isStreamEnd(data);
      return;
    }
    try {
      const event = JSON.parse(data);
      const error = findStreamError(event);
      if (error) {
        errorEvent = event;
        streamError = error;
        return;
      }
      ended ||= isStreamEnd(event);

      const delta = readStreamText(event);
      if (!delta) return;
      text += delta;
      onText(text);
    } catch (error) {
      failParsing(
        error instanceof SyntaxError
          ? 'SSE event data is not valid JSON'
          : 'Unable to parse SSE event',
      );
    }
  };
  const parser = createParser({
    maxBufferSize: MAX_BODY_LENGTH,
    onError: (error) => {
      if (error.type === 'max-buffer-size-exceeded') failParsing(error.message);
    },
    onEvent: (event) => handleEvent(event.data),
  });

  const { response } = await receive(
    config,
    () =>
      // Bob returns through handler, not a Promise, when handler is present.
      new Promise((resolve) => {
        $http.streamRequest({
          ...request,
          streamHandler: ({ text: chunk, rawData }) => {
            if (closed || streamError) return;
            // Bob decodes each chunk alone and gives no text when a chunk
            // starts or ends inside a character. Waiting bytes are damaged when
            // the next chunk starts a character or they exceed three bytes.
            let isDamaged = undecoded.length > 0;
            if (!chunk) {
              [chunk, undecoded] = decode([
                ...undecoded,
                ...rawData.toByteArray(),
              ]);
              isDamaged = undecoded.length > 3;
            }
            if (isDamaged) {
              failParsing('The stream is not valid UTF-8');
              return;
            }
            if (!chunk) return;
            if (body.length <= MAX_BODY_LENGTH) body += chunk;
            parser.feed(chunk);
          },
          handler: (result) => {
            closed = true;
            resolve(result);
          },
        });
      }),
  );

  // Bob delivers an error body only through streamHandler, usually as plain
  // JSON, which the SSE parser ignores.
  const { statusCode } = response;
  if (statusCode >= 400) {
    throw createHttpError(config, statusCode, errorEvent ?? body);
  }
  if (streamError) throw streamError;
  if (!ended || undecoded.length) {
    throw (
      findStreamError(asRecord(parseJson(body))) ??
      createApiError(
        '连接提前结束，译文可能不完整。如果每次都这样，请关闭流式输出',
      )
    );
  }
  return text;
};
