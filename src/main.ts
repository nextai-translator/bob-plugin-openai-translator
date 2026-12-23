import type { PluginValidate, TextTranslate } from '@bob-translate/types';
import { parseOptions } from './config';
import { toServiceError } from './error';
import { supportLanguageList } from './lang';
import { translateText } from './translate';
import { validateConnection } from './validate';

export const translate: TextTranslate = (query) => {
  try {
    void translateText(parseOptions($option), query).then((completion) =>
      query.onCompletion(completion),
    );
  } catch (error) {
    query.onCompletion({ error: toServiceError(error) });
  }
};

export const pluginValidate: PluginValidate = (completion) => {
  try {
    void validateConnection(parseOptions($option)).then(completion);
  } catch (error) {
    completion({ result: false, error: toServiceError(error) });
  }
};

export const pluginTimeoutInterval = () => 120;

export const supportLanguages = () =>
  supportLanguageList.map(([standardLang]) => standardLang);
