#!/usr/bin/env bun

// Sends the cases in eval-cases.mts through the plugin's own request and
// response code to a real model. It costs money and its results vary, so it is
// run by hand and never by `bun run test`. See .github/contributing.md.

import { parseArgs } from 'node:util';
import type {
  TextTranslateQuery,
  TextTranslateResult,
} from '@bob-translate/types';
import { parseOptions } from '../src/config';
import { translateText } from '../src/translate';
import { type EvalCase, evalSets } from './eval-cases.mts';

const CONCURRENCY = 8;

const { values } = parseArgs({
  options: {
    'api-url': { type: 'string', default: '' },
    model: { type: 'string' },
    reasoning: { type: 'string', default: 'default' },
    runs: { type: 'string', default: '5' },
    set: { type: 'string', default: 'dev' },
  },
});
const apiKeys = process.env.EVAL_API_KEY;
const cases = evalSets[values.set as keyof typeof evalSets];
const runs = Number(values.runs);
if (!apiKeys || !values.model || !cases || !(runs > 0)) {
  throw new Error(
    'Usage: EVAL_API_KEY=... bun run eval --model ID [--api-url URL] [--reasoning default|disable] [--runs N] [--set dev|held-out]',
  );
}

const config = parseOptions({
  apiKeys,
  apiUrl: values['api-url'],
  customModel: values.model,
  model: 'custom',
  reasoningMode: values.reasoning,
  stream: 'disable',
});

type HttpRequest = Parameters<(typeof $http)['request']>[0];
Object.assign(globalThis, {
  $http: {
    request: async ({ url, method, header, body }: HttpRequest) => {
      for (let attempt = 1; ; attempt += 1) {
        const response = await fetch(url, {
          method: method ?? 'POST',
          headers: header as Record<string, string>,
          body: JSON.stringify(body),
        });
        const overloaded = response.status === 429 || response.status >= 500;
        if (overloaded && attempt < 4) {
          await Bun.sleep(3000 * attempt);
          continue;
        }
        const text = await response.text();
        let data: unknown = text;
        try {
          data = JSON.parse(text);
        } catch {
          // Bob also passes a body that is not JSON on as text.
        }
        return { data, response: { statusCode: response.status } };
      }
    },
  },
});

const CJK = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u;
const KANA = /[\p{Script=Hiragana}\p{Script=Katakana}]/u;
const usesTargetScript = (text: string, to: string): boolean => {
  if (to.startsWith('zh'))
    return /\p{Script=Han}/u.test(text) && !KANA.test(text);
  if (to === 'ja') return KANA.test(text);
  if (to === 'ko') return /\p{Script=Hangul}/u.test(text);
  if (to === 'th') return /\p{Script=Thai}/u.test(text);
  return !CJK.test(text);
};

// These checks find only what a program can be sure of. A fluent answer, or
// one Latin-script language in place of another, shows up only when someone
// reads the replies printed below each case.
const judge = async ({ from, to, text }: EvalCase): Promise<string> => {
  const query = { text, detectFrom: from, detectTo: to, onStream: () => {} };
  const completion = await translateText(
    config,
    query as unknown as TextTranslateQuery,
  );
  if ('error' in completion) return `ERROR ${completion.error.message}`;
  const { toParagraphs = [] } = completion.result as TextTranslateResult;
  const reply = toParagraphs.join('\n');
  if (!usesTargetScript(reply, to)) return `WRONG LANGUAGE ${reply}`;
  // A note about the task usually quotes the source.
  if (from !== to && reply.includes(text)) return `SOURCE KEPT ${reply}`;
  return reply;
};

const jobs = cases.flatMap((evalCase, index) =>
  Array.from({ length: runs }, () => ({ evalCase, index })),
);
const replies: string[][] = cases.map(() => []);
await Promise.all(
  Array.from({ length: CONCURRENCY }, async () => {
    for (let job = jobs.shift(); job; job = jobs.shift()) {
      replies[job.index].push(await judge(job.evalCase));
    }
  }),
);

let flagged = 0;
for (const [index, { kind, from, to, text }] of cases.entries()) {
  console.log(`\n[${kind}] ${from} -> ${to}: ${JSON.stringify(text)}`);
  const counts = Map.groupBy(replies[index], (reply) => reply);
  for (const [reply, { length }] of counts) {
    if (/^(?:ERROR|SOURCE KEPT|WRONG LANGUAGE) /.test(reply)) flagged += length;
    console.log(`  ${length}x ${JSON.stringify(reply)}`);
  }
}
console.log(
  `\n${values.model}, reasoning ${values.reasoning}, ${values.set}: ${flagged} of ${cases.length * runs} flagged. Read the replies for answers, wrong languages, and notes.`,
);
