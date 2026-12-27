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
import { type EvalCase, evalSets, flagReply } from './eval-cases.mts';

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
if (
  !apiKeys ||
  !values.model ||
  !cases ||
  !(Number.isInteger(runs) && runs > 0)
) {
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
      const response = await fetch(url, {
        method: method ?? 'POST',
        headers: header as Record<string, string>,
        body: JSON.stringify(body),
        // Following a redirect could send the API key to another host.
        redirect: 'error',
        signal: AbortSignal.timeout(120_000),
      });
      const text = await response.text();
      let data: unknown = text;
      try {
        data = JSON.parse(text);
      } catch {
        // Bob also passes a body that is not JSON on as text.
      }
      return { data, response: { statusCode: response.status } };
    },
  },
});

const judge = async (evalCase: EvalCase) => {
  const { from, to, text } = evalCase;
  const query = { text, detectFrom: from, detectTo: to, onStream: () => {} };
  const completion = await translateText(
    config,
    query as unknown as TextTranslateQuery,
  );
  if ('error' in completion) {
    return { flag: 'ERROR', reply: completion.error.message };
  }
  const { toParagraphs = [] } = completion.result as TextTranslateResult;
  const reply = toParagraphs.join('\n');
  return { flag: flagReply(evalCase, reply), reply };
};

const jobs = cases.flatMap((evalCase, index) =>
  Array.from({ length: runs }, () => ({ evalCase, index })),
);
const replies: string[][] = cases.map(() => []);
let flagged = 0;
await Promise.all(
  Array.from({ length: CONCURRENCY }, async () => {
    for (let job = jobs.shift(); job; job = jobs.shift()) {
      const { flag, reply } = await judge(job.evalCase);
      if (flag) flagged++;
      replies[job.index].push(flag ? `${flag} ${reply}` : reply);
    }
  }),
);

for (const [index, { kind, from, to, text }] of cases.entries()) {
  console.log(`\n[${kind}] ${from} -> ${to}: ${JSON.stringify(text)}`);
  const counts = Map.groupBy(replies[index], (reply) => reply);
  for (const [reply, { length }] of counts) {
    console.log(`  ${length}x ${JSON.stringify(reply)}`);
  }
}
console.log(
  `\n${values.model}, reasoning ${values.reasoning}, ${values.set}: ${flagged} of ${cases.length * runs} flagged. Read the replies for answers, wrong languages, and notes.`,
);
