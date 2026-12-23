import type { HttpResponse, ServiceError } from '@bob-translate/types';
import { createParser } from 'eventsource-parser';
import { DOCUMENTATION_URLS, type PluginConfig } from './config';
import { createApiError, errorTypeForStatus, toServiceError } from './error';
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

export const requestData = async (
  config: PluginConfig,
  request: HttpRequest,
): Promise<Json> => {
  const response = await receive(config, () => $http.request(request));
  const { statusCode } = response.response;
  const data = asRecord(response.data);
  if (statusCode >= 400) {
    throw PROTOCOLS[config.protocol].createHttpError(statusCode, data);
  }
  return data;
};

export const requestText = async (
  config: PluginConfig,
  request: HttpRequest,
): Promise<string> => {
  const { findResponseError, name, readText } = PROTOCOLS[config.protocol];
  const data = await requestData(config, request);
  const error = findResponseError(data);
  if (error) throw error;

  let text = '';
  try {
    text = readText(data);
  } catch {
    // The response does not have the API's shape.
  }
  if (!text) throw createApiError(`${name} returned no text`);
  return text;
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
  let streamError: ServiceError | undefined;
  let providerError: ServiceError | undefined;

  const failParsing = (addition: string) => {
    streamError = { ...createApiError('流式响应格式无效'), addition };
  };
  const handleEvent = (data: string) => {
    if (!data || data === '[DONE]') return;
    try {
      const event = JSON.parse(data);
      const error = findStreamError(event);
      if (error) {
        providerError = error;
        streamError = error;
        return;
      }
      if (isStreamEnd?.(event)) ended = true;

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
          streamHandler: (chunk) => {
            if (closed || streamError || !chunk.text) return;
            if (body.length <= MAX_BODY_LENGTH) body += chunk.text;
            parser.feed(chunk.text);
          },
          handler: (result) => {
            closed = true;
            resolve(result);
          },
        });
      }),
  );

  // Bob can deliver a plain JSON error body through streamHandler while omitting it from handler.
  if (
    !streamError &&
    body.length <= MAX_BODY_LENGTH &&
    body.trimStart().startsWith('{')
  ) {
    try {
      providerError = findStreamError(JSON.parse(body));
      streamError = providerError;
    } catch {
      // The body is not one JSON document, so the status and stream decide.
    }
  }

  const { statusCode } = response;
  if (statusCode >= 400) {
    const preview = body
      .slice(0, ERROR_PREVIEW_LENGTH)
      .replace(/\s+/g, ' ')
      .trim();
    throw (
      providerError ?? {
        type: errorTypeForStatus(statusCode),
        message:
          preview && !preview.startsWith('<')
            ? `HTTP ${statusCode}: ${preview}`
            : `HTTP ${statusCode}`,
      }
    );
  }
  if (streamError) throw streamError;
  if (isStreamEnd && !ended) throw createApiError('API 流式响应未正常完成');
  return text;
};
