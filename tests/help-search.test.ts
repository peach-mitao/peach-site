import assert from 'node:assert/strict';
import test from 'node:test';
import {handleHelpSearch, type HelpSearchEnv} from '../worker/help-search.ts';

const endpoint = 'https://peach.video/.well-known/search';

test('公开帮助支持 GET 与 QUERY，返回原文和官网来源', async () => {
  const env: HelpSearchEnv = {HELP_SEARCH: {async search(options) {
    assert.deepEqual(options, {query: 'Docker 数据卷'});
    return {chunks: [
      { score: 0.9, text: 'Docker 使用 /data 持久卷。', item: { key: 'help/index.md' } },
      { score: 0.4, text: ' unrelated ', item: { key: 'https://example.com/help/' } },
    ]};
  }}};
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

test('公开帮助区分输入错误、限流和索引故障', async () => {
  let allowed = false;
  let searches = 0;
  const env: HelpSearchEnv = {
    HELP_SEARCH_LIMIT: {async limit() { return {success: allowed}; }},
    HELP_SEARCH: {async search() { searches++; throw new Error('index unavailable'); }},
  };
  assert.equal((await handleHelpSearch(new Request(endpoint), env)).status, 400);
  assert.equal((await handleHelpSearch(new Request(endpoint, { method: 'POST' }), env)).status, 405);
  const valid = new Request(endpoint + '?q=Docker');
  const limited = await handleHelpSearch(valid, env);
  assert.equal(limited.status, 429);
  assert.equal(limited.headers.get('Retry-After'), '60');
  assert.equal(searches, 0);
  allowed = true;
  assert.equal((await handleHelpSearch(valid, env)).status, 503);
  assert.equal(searches, 1);
});
