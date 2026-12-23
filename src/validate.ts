import type { ValidationCompletion } from '@bob-translate/types';
import { OFFICIAL_GEMINI_ENDPOINT, type PluginConfig } from './config';
import { createApiError, toProviderError } from './error';
import { PROTOCOLS } from './protocols';
import {
  createGenerationRequest,
  createHeaders,
  requestData,
  requestText,
} from './transport';

const requireArray = (value: unknown): void => {
  if (Array.isArray(value)) return;
  throw createApiError('API 返回的内容无法识别，请检查 API URL 或网络');
};

const checkConnection = async (config: PluginConfig): Promise<void> => {
  const { createValidationBody } = PROTOCOLS[config.protocol];
  const listModels = (url: string) =>
    requestData(config, { method: 'GET', url, header: createHeaders(config) });

  if (config.provider === 'openai') {
    const { data } = await listModels('https://api.openai.com/v1/models');
    return requireArray(data);
  }
  if (config.endpoint === OFFICIAL_GEMINI_ENDPOINT) {
    const { models } = await listModels(config.endpoint);
    return requireArray(models);
  }

  const body = createValidationBody(config);
  const request = createGenerationRequest(config, false, body);
  if (config.protocol === '/messages') {
    // Default thinking can spend the whole validation budget before any text.
    const { content, type } = await requestData(config, request);
    return requireArray(type === 'message' && content);
  }
  await requestText(config, request);
};

export const validateConnection = async (
  config: PluginConfig,
): Promise<Parameters<ValidationCompletion>[0]> => {
  try {
    await checkConnection(config);
    return { result: true };
  } catch (error) {
    return { result: false, error: toProviderError(config, error) };
  }
};
