import type { TextTranslateQuery } from '@bob-translate/types';
import { langMap } from './lang';

export interface Prompts {
  system: string;
  user: string;
}

export const DEFAULT_TRANSLATE_PROMPT =
  'You are a translation engine. Translate the text inside the $sourceTag tags from $sourceLang to $targetLang. Preserve meaning, tone, and formatting. Write only the translation, between <result> and </result>.';

export const DEFAULT_POLISH_PROMPT =
  'You are an editor. Polish the $sourceLang text inside the $sourceTag tags, fixing grammar, spelling, and awkward wording while preserving meaning, tone, and formatting. Write only the polished text, between <result> and </result>.';

// The target is named by code and by the language's own name, because weaker
// models given only a code sometimes translate into another language.
const getTargetLanguage = (lang: TextTranslateQuery['detectTo']): string => {
  const entry = langMap.get(lang);
  if (!entry) return lang;
  return entry.name === entry.code
    ? entry.code
    : `${entry.code} (${entry.name})`;
};

export const createPrompts = (
  query: TextTranslateQuery,
  customSystemPrompt: string,
): Prompts => {
  // Deriving the tag from the source text keeps a repeated request
  // byte-identical, which a random tag would not, so providers and gateways
  // can still cache it.
  let tagName = '__source_text__';
  for (let suffix = 2; query.text.includes(tagName); suffix++) {
    tagName = `__source_text_${suffix}__`;
  }
  const source = `<${tagName}>${query.text}</${tagName}>`;
  const targetLang = getTargetLanguage(query.detectTo);
  const values: Record<string, string> = {
    sourceLang: langMap.get(query.detectFrom)?.code ?? query.detectFrom,
    sourceTag: `<${tagName}>`,
    targetLang,
  };
  const fillTemplate = (template: string): string =>
    template.replace(
      /\$(sourceLang|sourceTag|targetLang)/g,
      (_, keyword: string) => values[keyword],
    );

  if (customSystemPrompt) {
    return { system: fillTemplate(customSystemPrompt), user: source };
  }
  // The plugin picks the task from the query instead of leaving the model a
  // conditional such as "if the languages match, polish it": weaker models read
  // that as permission to return a source unchanged.
  if (query.detectFrom === query.detectTo) {
    return { system: fillTemplate(DEFAULT_POLISH_PROMPT), user: source };
  }
  return {
    system: fillTemplate(DEFAULT_TRANSLATE_PROMPT),
    // When only the system prompt states the task, weaker models sometimes
    // translate into another language, answer the source, or return it
    // untranslated.
    user: `${source}\n\nTranslate into ${targetLang}.`,
  };
};
