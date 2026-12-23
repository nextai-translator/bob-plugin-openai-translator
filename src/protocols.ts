import type { ServiceError } from '@bob-translate/types';
import type { ApiProtocol, PluginConfig } from './config';
import {
  createApiError,
  createUnfinishedError,
  errorTypeForStatus,
} from './error';
import { asRecord, asString, getPath, isRecord, type Json } from './json';
import type { Prompts } from './prompt';
import { getLowestReasoning } from './reasoning';

export interface Protocol {
  /** The API's name in error messages. */
  name: string;
  /** Present only when requests do not go to the configured endpoint itself. */
  getUrl?(config: PluginConfig, stream: boolean): string;
  createAuthHeaders(config: PluginConfig): Record<string, string>;
  createBody(config: PluginConfig, prompts: Prompts): Json;
  createValidationBody(config: PluginConfig): Json;
  findStreamError(event: Json): ServiceError | undefined;
  readStreamText(event: Json): string | null | undefined;
  /** Present only when a stream without this event is known to be cut off. */
  isStreamEnd?(event: Json): boolean;
  findResponseError(data: Json): ServiceError | undefined;
  readText(data: Json): string;
  createHttpError(statusCode: number, data: Json): ServiceError;
}

const VALIDATION_PROMPT = 'Reply with OK.';

const createOpenAiAuthHeaders = ({
  apiKey,
  provider,
}: PluginConfig): Record<string, string> =>
  provider === 'azure-openai'
    ? { 'api-key': apiKey }
    : { Authorization: `Bearer ${apiKey}` };

const isOpenAiAuthError = (error: Json): boolean =>
  asString(error.code).includes('api_key') ||
  /authentication|permission/.test(asString(error.type));

const createOpenAiError = (
  error: Json,
  defaultMessage: string,
): ServiceError => {
  const addition = ['code', 'type', 'param']
    .filter((field) => asString(error[field]))
    .map((field) => `${field}: ${error[field]}`)
    .join(', ');
  return {
    type: isOpenAiAuthError(error) ? 'secretKey' : 'api',
    message: asString(error.message) || defaultMessage,
    ...(addition && { addition }),
  };
};

const findOpenAiError = ({ error }: Json): ServiceError | undefined =>
  isRecord(error) ? createOpenAiError(error, 'API request failed') : undefined;

const createOpenAiHttpError = (
  statusCode: number,
  data: Json,
): ServiceError => {
  const error = isRecord(data.error) ? data.error : data;
  const message = [data.error, error.message].find(
    (text) => typeof text === 'string',
  );
  return {
    type: isOpenAiAuthError(error)
      ? 'secretKey'
      : errorTypeForStatus(statusCode),
    message: message ?? `HTTP ${statusCode}`,
    addition: JSON.stringify(data),
  };
};

const findResponsesError = (data: Json): ServiceError | undefined => {
  const defaultMessage = 'Responses API request failed';
  if (data.type === 'error') return createOpenAiError(data, defaultMessage);

  // Stream events wrap the response object that a regular request returns.
  const response = isRecord(data.response) ? data.response : data;
  if (data.type === 'response.failed' || response.status === 'failed') {
    return createOpenAiError(asRecord(response.error), defaultMessage);
  }
  if (data.type === 'response.incomplete' || response.status === 'incomplete') {
    const reason = asString(getPath(response, 'incomplete_details', 'reason'));
    return reason
      ? { ...createUnfinishedError(reason), addition: `Reason: ${reason}` }
      : createApiError('API 响应未完成');
  }
  return undefined;
};

const responses: Protocol = {
  name: 'Responses API',
  createAuthHeaders: createOpenAiAuthHeaders,
  createBody: ({ model, stream }, { system, user }) => ({
    model,
    stream,
    instructions: system,
    input: user,
  }),
  createValidationBody: ({ model }) => ({
    model,
    input: VALIDATION_PROMPT,
    stream: false,
  }),
  findStreamError: (event) =>
    findResponsesError(event) ?? findOpenAiError(event),
  readStreamText: ({ type, delta }) =>
    type === 'response.output_text.delta' ? asString(delta) : '',
  isStreamEnd: (event) =>
    event.type === 'response.completed' &&
    getPath(event, 'response', 'status') === 'completed',
  findResponseError: findResponsesError,
  readText: (data) => {
    const output = (data.output || []) as Array<{
      type?: string;
      content?: Array<{ type?: string; text?: string }>;
    }>;
    // Spreading rejects a content object, which flatMap alone would accept.
    return output
      .filter((item) => item.type === 'message')
      .flatMap((item) => [...(item.content || [])])
      .filter((content) => content.type === 'output_text')
      .map((content) => content.text || '')
      .join('');
  },
  createHttpError: createOpenAiHttpError,
};

const findTruncation = (data: Json): ServiceError | undefined => {
  const reason = getPath(data, 'choices', '0', 'finish_reason');
  return reason === 'length' || reason === 'content_filter'
    ? createUnfinishedError(reason)
    : undefined;
};

// Keeps MiniMax reasoning out of the translated text.
const splitMiniMaxReasoning = ({ provider }: PluginConfig): Json =>
  provider === 'minimax' ? { reasoning_split: true } : {};

const chatCompletions: Protocol = {
  name: 'Chat Completions API',
  createAuthHeaders: createOpenAiAuthHeaders,
  createBody: (config, { system, user }) => ({
    model: config.model,
    stream: config.stream,
    messages: [
      { role: 'system', content: system },
      { role: 'user', content: user },
    ],
    ...splitMiniMaxReasoning(config),
  }),
  createValidationBody: (config) => {
    const reasoning =
      config.provider === 'minimax' ? getLowestReasoning(config) : {};
    return {
      model: config.model,
      messages: [{ role: 'user', content: VALIDATION_PROMPT }],
      stream: false,
      ...splitMiniMaxReasoning(config),
      ...reasoning,
      // A cap could cut off a model that always thinks before it writes any text.
      ...(reasoning.thinking ? { max_completion_tokens: 8 } : {}),
    };
  },
  findStreamError: (event) => findTruncation(event) ?? findOpenAiError(event),
  readStreamText: (event) =>
    getPath(event, 'choices', '0', 'delta', 'content') as string | null,
  findResponseError: findTruncation,
  readText: (data) =>
    asString(getPath(data, 'choices', '0', 'message', 'content')),
  createHttpError: createOpenAiHttpError,
};

const createAnthropicError = (value: unknown): ServiceError => {
  const error = asRecord(value);
  const type = asString(error.type);
  return {
    type:
      type === 'authentication_error' || type === 'permission_error'
        ? 'secretKey'
        : 'api',
    message: asString(error.message) || 'Messages API request failed',
    ...(type && { addition: `type: ${type}` }),
  };
};

const findAnthropicStop = (reason: unknown): ServiceError | undefined =>
  typeof reason === 'string' &&
  reason !== 'end_turn' &&
  reason !== 'stop_sequence'
    ? createUnfinishedError(reason)
    : undefined;

const messages: Protocol = {
  name: 'Messages API',
  createAuthHeaders: ({ apiKey }) => ({
    'anthropic-version': '2026-10-21',
    'x-api-key': apiKey,
  }),
  createBody: ({ model, stream }, { system, user }) => ({
    model,
    // Messages requires an output cap, and thinking spends from the same budget.
    max_tokens: 32000,
    stream,
    system,
    messages: [{ role: 'user', content: user }],
  }),
  createValidationBody: ({ model }) => ({
    model,
    max_tokens: 16,
    messages: [{ role: 'user', content: VALIDATION_PROMPT }],
  }),
  findStreamError: (event) => {
    if (event.type === 'error') return createAnthropicError(event.error);
    return event.type === 'message_delta'
      ? findAnthropicStop(getPath(event, 'delta', 'stop_reason'))
      : undefined;
  },
  readStreamText: (event) => {
    const { type, text } = asRecord(event.delta);
    return event.type === 'content_block_delta' && type === 'text_delta'
      ? asString(text)
      : '';
  },
  isStreamEnd: (event) => event.type === 'message_stop',
  findResponseError: (data) => findAnthropicStop(data.stop_reason),
  readText: (data) => {
    const blocks = Array.isArray(data.content) ? data.content : [];
    return blocks
      .map(asRecord)
      .filter((block) => block.type === 'text')
      .map((block) => asString(block.text))
      .join('');
  },
  createHttpError: (statusCode, data) =>
    data.type === 'error'
      ? createAnthropicError(data.error)
      : {
          type: errorTypeForStatus(statusCode),
          message: `HTTP ${statusCode}`,
          addition: JSON.stringify(data),
        },
};

const getGeminiFinishReason = (data: Json): unknown =>
  getPath(data, 'candidates', '0', 'finishReason');

const findGeminiError = (data: Json): ServiceError | undefined => {
  if (!isRecord(data.error)) {
    const reason = getGeminiFinishReason(data);
    return typeof reason === 'string' && reason !== 'STOP'
      ? createUnfinishedError(reason)
      : undefined;
  }

  const status = asString(data.error.status);
  const message =
    typeof data.error.message === 'string'
      ? data.error.message
      : 'Gemini API error';
  return {
    type:
      status === 'UNAUTHENTICATED' ||
      status === 'PERMISSION_DENIED' ||
      message.includes('API key')
        ? 'secretKey'
        : 'api',
    message,
    addition: status,
  };
};

const readGeminiText = (data: Json): string => {
  const parts = getPath(data, 'candidates', '0', 'content', 'parts') || [];
  return (parts as Array<{ text?: string }>)
    .map((part) => part.text || '')
    .join('');
};

const generateContent: Protocol = {
  name: 'Gemini API',
  getUrl: ({ endpoint, model }, stream) => {
    const [path, ...query] = endpoint.split('?');
    const operation = stream ? 'streamGenerateContent' : 'generateContent';
    const parameters = [query.join('?'), stream ? 'alt=sse' : '']
      .filter(Boolean)
      .join('&');
    const url = `${path}/${model}:${operation}`;
    return parameters ? `${url}?${parameters}` : url;
  },
  createAuthHeaders: ({ apiKey }) => ({ 'x-goog-api-key': apiKey }),
  createBody: (_config, { system, user }) => ({
    system_instruction: { parts: [{ text: system }] },
    contents: [{ role: 'user', parts: [{ text: user }] }],
  }),
  createValidationBody: () => ({
    contents: [{ role: 'user', parts: [{ text: VALIDATION_PROMPT }] }],
  }),
  findStreamError: findGeminiError,
  readStreamText: readGeminiText,
  isStreamEnd: (event) => getGeminiFinishReason(event) === 'STOP',
  findResponseError: findGeminiError,
  readText: readGeminiText,
  createHttpError: (statusCode, data) =>
    findGeminiError(data) ?? {
      type: statusCode === 401 ? 'secretKey' : 'api',
      message: `Gemini API returned HTTP ${statusCode}`,
      addition: JSON.stringify(data),
    },
};

export const PROTOCOLS: Record<ApiProtocol, Protocol> = {
  '/chat/completions': chatCompletions,
  '/messages': messages,
  '/models': generateContent,
  '/responses': responses,
};
