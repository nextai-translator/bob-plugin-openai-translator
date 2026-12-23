#!/usr/bin/env bun

import path from 'node:path';
import type { TextTranslateQuery } from '@bob-translate/types';
import { parseOptions } from '../src/config';
import { translateText } from '../src/translate';

const SAMPLES = 9;
const TEXT_DELTAS = 200;

const measure = async (
  iterations: number,
  operation: () => unknown,
): Promise<number> => {
  const run = async () => {
    const start = Bun.nanoseconds();
    for (let index = 0; index < iterations; index += 1) {
      const result = operation();
      if (result instanceof Promise) await result;
    }
    return (Bun.nanoseconds() - start) / iterations;
  };
  await run();
  const samples: number[] = [];
  for (let sample = 0; sample < SAMPLES; sample += 1) samples.push(await run());
  return samples.sort((left, right) => left - right)[Math.floor(SAMPLES / 2)];
};

const options = { apiKeys: 'benchmark-key', reasoningMode: 'disable' };
const query = {
  text: 'Benchmark translation',
  detectFrom: 'en',
  detectTo: 'zh-Hans',
  onStream: () => {},
} as unknown as TextTranslateQuery;

const event = (data: object) => `data: ${JSON.stringify(data)}\n\n`;
const delta = (text: string) =>
  event({ type: 'response.output_text.delta', delta: text });
const streamChunks = [
  delta('<result>'),
  ...Array.from({ length: TEXT_DELTAS }, () => delta('word ')),
  delta('</result>'),
  event({ type: 'response.completed', response: { status: 'completed' } }),
];

// Bob's transport, answering at once so that only the plugin's work is timed.
Object.assign(globalThis, {
  $http: {
    request: async () => ({
      data: {
        output: [
          { type: 'message', content: [{ type: 'output_text', text: 'x' }] },
        ],
      },
      response: { statusCode: 200 },
    }),
    streamRequest: (
      request: Parameters<(typeof $http)['streamRequest']>[0],
    ) => {
      for (const text of streamChunks) {
        request.streamHandler?.({ text, rawData: {} as never });
      }
      request.handler?.({ response: { statusCode: 200 } } as never);
    },
  },
});

const regularConfig = parseOptions({ ...options, stream: 'disable' });
const streamConfig = parseOptions(options);
for (const config of [regularConfig, streamConfig]) {
  const completion = await translateText(config, query);
  if ('error' in completion) throw new Error(completion.error.message);
}

const results = {
  'option parsing': await measure(100_000, () => parseOptions(options)),
  'regular translation': await measure(100_000, () =>
    translateText(regularConfig, query),
  ),
  [`streamed translation, ${TEXT_DELTAS} text deltas`]: await measure(500, () =>
    translateText(streamConfig, query),
  ),
};
for (const [name, nanoseconds] of Object.entries(results)) {
  console.log(`${name}: ${nanoseconds.toFixed(1)} ns/op`);
}

const bundle = Bun.file(path.resolve(import.meta.dir, '../dist/main.js'));
console.log(`bundle: ${bundle.size.toLocaleString('en-US')} bytes`);
