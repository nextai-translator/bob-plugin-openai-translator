import { describe, expect, it } from 'bun:test';
import info from '../../public/info.json';
import {
  DEFAULT_POLISH_PROMPT,
  DEFAULT_TRANSLATE_PROMPT,
} from '../utils/prompt';

const read = (relativePath: string): Promise<string> =>
  Bun.file(new URL(`../../${relativePath}`, import.meta.url)).text();

describe('documentation consistency', () => {
  it('gives users the current default prompts to copy', async () => {
    for (const path of [
      'docs/configuration_manual_CN.md',
      'docs/configuration_manual_EN.md',
    ]) {
      const manual = await read(path);
      expect(manual).toContain(DEFAULT_TRANSLATE_PROMPT);
      expect(manual).toContain(DEFAULT_POLISH_PROMPT);
    }
  });

  it('states the minimum Bob version in both READMEs', async () => {
    for (const path of ['README.md', 'docs/README_EN.md']) {
      expect(await read(path)).toContain(info.minBobVersion);
    }
  });
});
