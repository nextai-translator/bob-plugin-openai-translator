import type { ServiceError } from '@bob-translate/types';
import { DOCUMENTATION_URLS, type PluginConfig } from './config';
import { asRecord } from './json';

const isServiceError = (value: unknown): value is ServiceError => {
  const { type, message } = asRecord(value);
  return typeof type === 'string' && typeof message === 'string';
};

const serialize = (value: unknown): string => {
  try {
    return JSON.stringify(value) ?? String(value);
  } catch {
    return String(value);
  }
};

export const toServiceError = (
  error: unknown,
  defaultMessage = '未知错误',
): ServiceError => {
  if (isServiceError(error)) return error;
  if (error instanceof Error) {
    return { type: 'api', message: error.message || defaultMessage };
  }
  if (typeof error === 'string') {
    return { type: 'unknown', message: error || defaultMessage };
  }
  // Bob releases before 1.8.0 name the text localizedDescription.
  const { message, localizedDescription } = asRecord(error);
  return {
    type: 'unknown',
    message:
      [message, localizedDescription].find(
        (text) => typeof text === 'string',
      ) || defaultMessage,
    addition: serialize(error),
  };
};

export const toProviderError = (
  config: PluginConfig,
  error: unknown,
): ServiceError => ({
  troubleshootingLink: DOCUMENTATION_URLS[config.provider],
  ...toServiceError(error),
});

export const createApiError = (message: string): ServiceError => ({
  type: 'api',
  message,
});

export const createUnfinishedError = (reason: string): ServiceError =>
  createApiError(`API 响应未完成：${reason}`);

export const errorTypeForStatus = (statusCode: number): 'api' | 'secretKey' =>
  statusCode === 401 || statusCode === 403 ? 'secretKey' : 'api';
