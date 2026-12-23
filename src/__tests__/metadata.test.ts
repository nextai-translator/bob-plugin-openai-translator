import { describe, expect, it } from 'bun:test';
import info from '../../public/info.json';
import { DEFAULT_POLISH_PROMPT, DEFAULT_TRANSLATE_PROMPT } from '../prompt';

// Bob requires numeric heights; the type makes any other value fail lint.
const options: Array<{
  identifier: string;
  textConfig?: { height?: number };
}> = info.options;

const read = (path: string): Promise<string> =>
  Bun.file(new URL(`../../${path}`, import.meta.url)).text();

describe('copies outside the code', () => {
  it('shows the default prompt as a placeholder, never as a default', () => {
    const option = options.find(
      ({ identifier }) => identifier === 'customSystemPrompt',
    );
    expect(option).not.toHaveProperty('defaultValue');
    expect(option?.textConfig).toMatchObject({
      placeholderText: DEFAULT_TRANSLATE_PROMPT,
      keyWords: ['$sourceLang', '$sourceTag', '$targetLang'],
    });
  });

  it.each([
    'docs/configuration_manual_CN.md',
    'docs/configuration_manual_EN.md',
  ])('gives users the current default prompts in %s', async (path) => {
    const manual = await read(path);
    expect(manual).toContain(DEFAULT_TRANSLATE_PROMPT);
    expect(manual).toContain(DEFAULT_POLISH_PROMPT);
  });

  it.each(['README.md', 'docs/README_EN.md'])(
    'states the minimum Bob version in %s',
    async (path) => {
      expect(await read(path)).toContain(info.minBobVersion);
    },
  );
});
