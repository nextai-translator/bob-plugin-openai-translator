#!/usr/bin/env bun

// A local Chat Completions API for testing the packaged plugin inside Bob. The
// source text picks the reply: translate "mock drop" to see how Bob shows a
// connection that closes halfway. The replies that end early or slowly do so
// only when streaming. The steps are in .github/contributing.md.

import http, { type ServerResponse } from 'node:http';

const PORT = 18766;
const MODEL_TEXT = ['The ', 'mock ', 'reply ', 'arrives ', 'in ', 'parts.'];

const errorBody = (code: string, message: string) =>
  JSON.stringify({ error: { code, message } });

const httpErrors: Record<string, [number, string, string]> = {
  'azure-401': [401, 'application/json', errorBody('401', 'Mock: bad key')],
  'empty-500': [500, 'text/plain', ''],
  'html-502': [502, 'text/html', '<html>Mock: bad gateway</html>'],
  'openai-401': [
    401,
    'application/json',
    errorBody('invalid_api_key', 'Mock: bad key'),
  ],
  'text-403': [403, 'text/plain', 'Mock: blocked by the gateway'],
};

const streamEndings: Record<string, (response: ServerResponse) => void> = {
  // The connection closes halfway. macOS reports no error for this one.
  drop: (response) => response.destroy(),
  // The server closes normally but never says that the reply is finished.
  'no-finish': (response) => response.end(),
  // The connection is reset. macOS reports NSURLErrorDomain -1005.
  reset: (response) => response.socket?.resetAndDestroy(),
};

const SCENARIOS = [
  ...Object.keys(httpErrors),
  ...Object.keys(streamEndings),
  'length',
  'long',
  'ok',
  'slow',
  'split',
].sort();

const choice = (fields: object, finish_reason: string | null) => ({
  choices: [{ index: 0, finish_reason, ...fields }],
});

const server = http.createServer(async (request, response) => {
  let body = '';
  for await (const chunk of request) body += chunk;
  const { messages = [], stream = false } = JSON.parse(body || '{}');
  const source = String(messages.at(-1)?.content ?? '');
  const requested = /\bmock ([a-z\d-]+)/.exec(source)?.[1];
  // Bob may send real translations here while the mock service is enabled, so
  // the log names a known scenario and never text from the source.
  const name = SCENARIOS.find((scenario) => scenario === requested) ?? 'ok';

  const start = Date.now();
  console.log(`${name}: request, ${stream ? 'streaming' : 'not streaming'}`);
  response.on('close', () => {
    const outcome = response.writableFinished
      ? 'answered'
      : 'connection closed early';
    console.log(`${name}: ${outcome} after ${Date.now() - start} ms`);
  });

  const httpError = httpErrors[name];
  if (httpError) {
    const [status, type, text] = httpError;
    response.writeHead(status, { 'content-type': type }).end(text);
    return;
  }

  const finishReason = name === 'length' ? 'length' : 'stop';
  if (!stream) {
    const content = `<result>${MODEL_TEXT.join('')}</result>`;
    response
      .writeHead(200, { 'content-type': 'application/json' })
      .end(JSON.stringify(choice({ message: { content } }, finishReason)));
    return;
  }

  response.writeHead(200, { 'content-type': 'text/event-stream' });
  if (name === 'split') {
    // Every packet starts or ends inside a character, which Bob cannot decode.
    const bytes = Buffer.from(
      [...'<result>一二三四五六七八九十</result>']
        .map((content) => choice({ delta: { content } }, null))
        .concat(choice({ delta: {} }, 'stop'))
        .map((event) => `data: ${JSON.stringify(event)}\n\n`)
        .join(''),
    );
    const cuts = [...'三五八'].map((text) => bytes.indexOf(text) + 1);
    for (const [index, cut] of [...cuts, bytes.length].entries()) {
      response.write(bytes.subarray(cuts[index - 1] ?? 0, cut));
      await Bun.sleep(300);
    }
    response.end();
    return;
  }
  const send = (content: string, finish_reason: string | null = null) =>
    response.write(
      `data: ${JSON.stringify(choice({ delta: { content } }, finish_reason))}\n\n`,
    );
  // Split tags show whether a partial tag ever reaches the window.
  send('<res');
  send('ult>');
  const repeat = name === 'long' ? 200 : name === 'slow' ? 20 : 1;
  const delay = name === 'long' ? 8 : 200;
  const endsEarly = Object.hasOwn(streamEndings, name);
  const parts = endsEarly
    ? MODEL_TEXT.slice(0, 3)
    : Array(repeat).fill(MODEL_TEXT).flat();
  for (const text of parts) {
    if (response.destroyed) return;
    send(text);
    await Bun.sleep(delay);
  }
  if (endsEarly) {
    streamEndings[name](response);
    return;
  }
  if (finishReason === 'stop') {
    send('</re');
    send('sult>');
  }
  send('', finishReason);
  response.end('data: [DONE]\n\n');
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`API URL: http://127.0.0.1:${PORT}/v1/chat/completions`);
  console.log(`Translate "mock NAME", where NAME is ${SCENARIOS.join(', ')}.`);
});
