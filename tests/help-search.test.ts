import assert from 'node:assert/strict';
import test from 'node:test';
import {handleHelpSearch} from '../worker/help-search.ts';

const endpoint = 'https://peach.video/.well-known/search';
const env = { HELP_SEARCH_URL: 'https://example.com/search' };

test('公开帮助支持 GET 与 QUERY，返回原文和官网来源', async t => {
  t.mock.method(globalThis, 'fetch', async (url: string, options: RequestInit) => {
    assert.equal(url, env.HELP_SEARCH_URL);
    assert.equal(options.method, 'POST');
    assert.deepEqual(JSON.parse(String(options.body)), { messages: [{ role: 'user', content: 'Docker 数据卷' }] });
    return Response.json({ success: true, result: { chunks: [
      { score: 0.9, text: 'Docker 使用 /data 持久卷。', item: { key: 'help/index.md' } },
      { score: 0.4, text: ' unrelated ', item: { key: 'https://example.com/help/' } },
    ] } });
  });
  const expected = '## https://peach.video/help/ (score: 0.900)\n\nDocker 使用 /data 持久卷。';
  for (const request of [
    new Request(endpoint + '?' + new URLSearchParams({ q: 'Docker 数据卷' })),
    new Request(endpoint, { method: 'QUERY', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ q: 'Docker 数据卷' }) }),
  ]) {
    const response = await handleHelpSearch(request, env);
    assert.equal(response.status, 200);
    const body = await response.text();
    assert.ok(body.includes(expected));
    assert.doesNotMatch(body, /example\.com|unrelated/);
  }
});

test('公开帮助区分输入错误、上游限流和索引故障', async t => {
  let upstream = 429;
  t.mock.method(globalThis, 'fetch', async () => new Response(null, { status: upstream }));
  assert.equal((await handleHelpSearch(new Request(endpoint), env)).status, 400);
  assert.equal((await handleHelpSearch(new Request(endpoint, { method: 'POST' }), env)).status, 405);
  const valid = new Request(endpoint + '?q=Docker');
  assert.equal((await handleHelpSearch(valid, env)).status, 429);
  upstream = 503;
  assert.equal((await handleHelpSearch(valid, env)).status, 503);
});
