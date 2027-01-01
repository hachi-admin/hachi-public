import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import * as api from './api-client.js';

let calls, store, redirects, replies;
const storage = { getItem: (k) => (k in store ? store[k] : null), setItem: (k, val) => { store[k] = String(val); } };
const reply = (status, body = {}) => ({ status, ok: status >= 200 && status < 300, json: async () => body });
const fetch = async (url, init) => { calls.push({ url, ...init }); return replies.shift() ?? reply(200, {}); };
const setup = ({ href = 'https://hachi-org.github.io/hachi-public/knowledge/', jwt = 'JWT' } = {}) => {
  calls = []; replies = []; redirects = [];
  store = jwt ? { 'dash-jwt': jwt } : {};
  const location = { href, search: new URL(href).search };
  const history = { replaceState: (_s, _t, url) => { location.href = url; location.search = new URL(url).search; } };
  return api.configure({ fetch, storage, location, history, redirect: (u) => redirects.push(u) });
};
beforeEach(() => setup());

test('only GETs, with the Dash token', async () => {
  await api.search({ q: 'AI エージェント', kind: 'news' });
  await api.node('a/b');
  await api.graph('a', 2);
  await api.graph('a', 5);
  await api.stats();
  assert.deepEqual(calls.map(c => c.method), ['GET', 'GET', 'GET', 'GET', 'GET']);
  assert.equal(calls[0].url, `${api.DEFAULT_API}/api/knowledge/search?q=AI+%E3%82%A8%E3%83%BC%E3%82%B8%E3%82%A7%E3%83%B3%E3%83%88&kind=news&days=30&limit=20`);
  assert.equal(calls[1].url, `${api.DEFAULT_API}/api/knowledge/nodes/a%2Fb`);
  assert.match(calls[2].url, /graph\/a\?hops=2$/);
  assert.match(calls[3].url, /graph\/a\?hops=1$/);
  assert.deepEqual(calls[4].headers, { Authorization: 'Bearer JWT' });
});

test('no kind → no kind parameter', async () => {
  await api.search({ q: 'x' });
  assert.doesNotMatch(calls[0].url, /kind=/);
});

test('401 sends to the GitHub login and comes back here', async () => {
  replies.push(reply(401));
  await assert.rejects(api.stats(), /ログインが必要です/);
  assert.equal(redirects[0], `${api.DEFAULT_API}/auth/login?return=${encodeURIComponent('https://hachi-org.github.io/hachi-public/knowledge/')}`);
});

test('403, 429 and other errors read plainly', async () => {
  replies.push(reply(403), reply(429, { error: 'daily search limit reached' }), reply(404, { error: 'not found' }));
  await assert.rejects(api.stats(), /権限がありません/);
  await assert.rejects(api.search({ q: 'x' }), /今日の検索の上限/);
  await assert.rejects(api.node('z'), /not found/);
});

test('?token= is stored and removed; an allowed ?api= is remembered', () => {
  setup({ href: 'http://localhost:5500/knowledge/?token=NEW&api=http://localhost:9/#q=a', jwt: '' });
  assert.equal(api.captureToken(), true);
  assert.equal(store['dash-jwt'], 'NEW');
  assert.equal(store['nogem-api'], 'http://localhost:9');
  assert.equal(api.signedIn(), true);
});
