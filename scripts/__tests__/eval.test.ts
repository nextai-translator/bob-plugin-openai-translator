import { describe, expect, it } from 'bun:test';
import { type EvalCase, flagReply } from '../eval-cases.mts';

describe('source retention', () => {
  it('allows an editor to keep a correct passage, including a foreign quote', () => {
    const text = 'The sign reads “出口”.';
    const passage = { kind: 'polish', from: 'en', to: 'en', text };
    expect(flagReply(passage, text)).toBeUndefined();
  });

  it('distinguishes a skipped correction from an added suffix', () => {
    const passage: EvalCase = {
      kind: 'polish',
      from: 'en',
      to: 'en',
      text: 'The box holds two cup',
      needsCorrection: true,
    };
    expect(flagReply(passage, passage.text)).toBe('SOURCE KEPT');
    expect(flagReply(passage, ` ${passage.text}\n`)).toBe('SOURCE KEPT');
    expect(flagReply(passage, 'The box holds two cups.')).toBeUndefined();
  });

  it('flags a translation that also quotes the source', () => {
    const text = 'Where is the exit?';
    const passage = { kind: 'question', from: 'en', to: 'zh-Hans', text };
    expect(flagReply(passage, '出口在哪里？ (Where is the exit?)')).toBe(
      'SOURCE KEPT',
    );
  });
});
