import type { TextTranslateQuery } from '@bob-translate/types';
import type { PluginConfig } from './config';
import { createApiError, NO_TEXT, toProviderError } from './error';
import { createPrompts } from './prompt';
import { PROTOCOLS } from './protocols';
import { getLowestReasoning } from './reasoning';
import {
  createTranslateResult,
  extractResultText,
  RESULT_OPEN,
} from './result';
import { createGenerationRequest, requestText, streamText } from './transport';

export const translateText = async (
  config: PluginConfig,
  query: TextTranslateQuery,
): Promise<Parameters<TextTranslateQuery['onCompletion']>[0]> => {
  try {
    const prompts = createPrompts(query, config.customSystemPrompt);
    const request = {
      ...createGenerationRequest(config, config.stream, {
        ...PROTOCOLS[config.protocol].createBody(config, prompts),
        ...(config.disableReasoning ? getLowestReasoning(config) : {}),
      }),
      cancelSignal: query.cancelSignal,
    };
    const hasResultTags = prompts.system.includes(RESULT_OPEN);
    const readReply = (reply: string, complete: boolean): string =>
      hasResultTags ? extractResultText(reply, complete, query.text) : reply;

    let shown = '';
    const reply = config.stream
      ? await streamText(config, request, (partialReply) => {
          const text = readReply(partialReply, false);
          if (text && text !== shown) {
            shown = text;
            query.onStream({ result: createTranslateResult(query, text) });
          }
        })
      : await requestText(config, request);
    const text = readReply(reply, true);
    if (!text.trim()) throw createApiError(NO_TEXT);
    return { result: createTranslateResult(query, text) };
  } catch (error) {
    return { error: toProviderError(config, error) };
  }
};
