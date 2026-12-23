import { describe, expect, it } from 'bun:test';
import { extractResultText } from '../result';

describe('complete reply', () => {
  it.each([
    [
      'drops commentary and blank lines around the block',
      'Note: kept names.\n<result>\n你好\n</result>\nDone.',
      '你好',
    ],
    ['keeps the first indentation', '<result>    a\n</result>', '    a'],
    [
      'takes the last block after a self-correction',
      '<result>good坏参半</result>\n\nWait, corrected:\n\n<result>好坏参半</result>',
      '好坏参半',
    ],
    [
      'skips an empty block',
      '<result>你好</result>\n<result></result>',
      '你好',
    ],
    [
      'prefers a closed block to a later unfinished one',
      '<result>第一版</result>\n<result>半句',
      '第一版',
    ],
    ['accepts an unclosed block', '<result>你好', '你好'],
    ['returns nothing for an empty block', '<result></result>', ''],
    ['keeps a reply without tags', 'plain text', 'plain text'],
    ['drops a lone closing tag', '你好</result>\n', '你好'],
  ])('%s', (_name, reply, expected) => {
    expect(extractResultText(reply, true, 'Hello')).toBe(expected);
  });
});

describe('partial reply', () => {
  it.each([
    ['hides text before the block', 'Note: kept names.\n<res', ''],
    ['shows an open block', '<result>你好', '你好'],
    ['hides a partial closing tag', '<result>你好</res', '你好'],
    [
      'keeps the closed block while a correction is written',
      '<result>一</result>\nWait\n<result>二',
      '一',
    ],
    [
      'swaps in the correction once it closes',
      '<result>一</result>\nWait\n<result>二</result>',
      '二',
    ],
  ])('%s', (_name, reply, expected) => {
    expect(extractResultText(reply, false, 'Hello')).toBe(expected);
  });
});

describe('source that contains result tags', () => {
  const WRAP = 'Wrap it in <result>x</result>';

  it.each([
    [
      'Add </result> before saving.',
      true,
      '<result>保存前添加 </result>。</result>',
      '保存前添加 </result>。',
    ],
    ['Append </result>', true, '添加 </result>', '添加 </result>'],
    [
      WRAP,
      true,
      '<result>用 <result>x</result> 包住</result>',
      '用 <result>x</result> 包住',
    ],
    [
      WRAP,
      false,
      '<result>用 <result>x</result> 包',
      '用 <result>x</result> 包',
    ],
    [WRAP, false, '<result>用 <result>x</res', '用 <result>x'],
    // Similar text is not a tag
    ['Close </results>.', true, '<result>一</result><result>二</result>', '二'],
  ])('%s (complete: %p) %s', (source, complete, reply, expected) => {
    expect(extractResultText(reply, complete, source)).toBe(expected);
  });
});
