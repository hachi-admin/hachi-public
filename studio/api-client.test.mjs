import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import * as api from './api-client.js';

// A fake browser: localStorage, address bar, history and a fetch that records each call.
let calls, store, redirects, authEvents, replies;
const storage = {
  getItem: (k) => (k in store ? store[k] : null),
  setItem: (k, v) => { store[k] = String(v); },
  removeItem: (k) => { delete store[k]; },
};
const reply = (status, body, type = 'json') => ({
  status, ok: status >= 200 && status < 300,
  json: async () => (type === 'json' ? body : JSON.parse(body)),
  text: async () => (typeof body === 'string' ? body : JSON.stringify(body)),
  blob: async () => ({ blob: body }),
});
const fetch = async (url, init) => { calls.push({ url, ...init }); return replies.shift() ?? reply(200, {}); };
const setup = ({ href = 'https://hachi-org.github.io/studio/', jwt = 'JWT' } = {}) => {
  calls = []; replies = []; redirects = []; authEvents = [];
  store = jwt ? { 'dash-jwt': jwt } : {};
  const location = { href, search: new URL(href).search };
  const history = { replaceState: (_s, _t, url) => { location.href = url; location.search = new URL(url).search; } };
  return api.configure({ fetch, storage, location, history, redirect: (u) => redirects.push(u), onAuth: (k) => authEvents.push(k) });
};

beforeEach(() => setup());

test('configure: default base is Cloud Run', () => {
  assert.equal(setup(), api.DEFAULT_API);
});

test('configure: ?api= may only name the Cloud Run backend; the token never goes anywhere else', () => {
  const page = 'https://hachi-org.github.io/studio/';
  assert.equal(setup({ href: `${page}?api=${api.DEFAULT_API}/` }), api.DEFAULT_API);
  assert.equal(store['nogem-api'], api.DEFAULT_API);
  for (const bad of ['https://evil.example', `${api.DEFAULT_API}.example.com`, api.DEFAULT_API.replace('https:', 'http:'),
    'http://localhost:9999', '::not a url::']) {
    assert.equal(setup({ href: `${page}?api=${encodeURIComponent(bad)}` }), api.DEFAULT_API, bad);
    assert.equal(store['nogem-api'], undefined, bad);
  }
  replies.push(reply(200, {}));
  return api.overview().then(() => assert.ok(calls[0].url.startsWith(`${api.DEFAULT_API}/`)));
});

test('configure: a remembered unknown backend is removed', () => {
  setup();
  store['nogem-api'] = 'https://stored.example';
  assert.equal(api.configure({}), api.DEFAULT_API);
  assert.equal(store['nogem-api'], undefined);
});

test('configure: on a localhost page, ?api= and a remembered localhost backend work', () => {
  assert.equal(setup({ href: 'http://localhost:5500/studio/?api=http://localhost:9999/' }), 'http://localhost:9999');
  assert.equal(store['nogem-api'], 'http://localhost:9999');
  setup({ href: 'http://127.0.0.1:5500/studio/' });
  store['nogem-api'] = 'http://127.0.0.1:7000';
  assert.equal(api.configure({}), 'http://127.0.0.1:7000');
});

test('captureToken: stores ?token= and removes it from the URL', () => {
  setup({ href: 'https://x.test/studio/?token=NEW&a=1#/types', jwt: '' });
  assert.equal(api.captureToken(), true);
  assert.equal(store['dash-jwt'], 'NEW');
  assert.equal(api.signedIn(), true);
  assert.equal(api.captureToken(), false);
});

test('request: Bearer header, JSON body only when there is a body', async () => {
  await api.overview();
  assert.equal(calls[0].url, `${api.DEFAULT_API}/api/sites/overview`);
  assert.equal(calls[0].method, 'GET');
  assert.deepEqual(calls[0].headers, { Authorization: 'Bearer JWT' });
  assert.equal(calls[0].body, undefined);

  await api.updatePage('p/1', { title: 't' });
  assert.equal(calls[1].url, `${api.DEFAULT_API}/api/sites/pages/p%2F1`);
  assert.equal(calls[1].method, 'PUT');
  assert.deepEqual(calls[1].headers, { Authorization: 'Bearer JWT', 'Content-Type': 'application/json' });
  assert.equal(calls[1].body, '{"title":"t"}');
});

test('request: no Authorization header when signed out', async () => {
  setup({ jwt: '' });
  await api.overview();
  assert.deepEqual(calls[0].headers, {});
});

test('request: 401 goes to login with this page as return', async () => {
  replies.push(reply(401, {}));
  await assert.rejects(api.overview(), /ログインが必要です/);
  assert.deepEqual(authEvents, ['login']);
  assert.equal(redirects[0], `${api.DEFAULT_API}/auth/login?return=${encodeURIComponent('https://hachi-org.github.io/studio/')}`);
});

test('request: 403 says no permission and does not redirect', async () => {
  replies.push(reply(403, {}));
  await assert.rejects(api.overview(), /権限がありません/);
  assert.deepEqual(authEvents, ['forbidden']);
  assert.equal(redirects.length, 0);
});

test('request: server error message becomes the Error message', async () => {
  replies.push(reply(409, { error: 'built-in types cannot be deleted' }));
  await assert.rejects(api.deleteType('designs', 'd1'), /built-in types cannot be deleted/);
  replies.push(reply(500, 'oops', 'text'));
  await assert.rejects(api.overview(), /HTTP 500/);
});

test('publishSite: 409 (GitHub Pages not connected) comes back as { error }', async () => {
  replies.push(reply(409, { error: 'GitHub Pages が未接続です' }));
  assert.deepEqual(await api.publishSite('s1'), { error: 'GitHub Pages が未接続です' });
  assert.equal(calls[0].url, `${api.DEFAULT_API}/api/sites/sites/s1/publish`);
  assert.equal(calls[0].method, 'POST');
});

test('html: text for preview, blob with ?download=1 for delivery', async () => {
  replies.push(reply(200, '<html></html>', 'text'));
  assert.equal(await api.pageHtml('p1'), '<html></html>');
  replies.push(reply(200, 'B', 'text'));
  assert.deepEqual(await api.pageHtmlBlob('p1'), { blob: 'B' });
  assert.equal(calls[1].url, `${api.DEFAULT_API}/api/sites/pages/p1/html?download=1`);
  replies.push(reply(404, 'nf', 'text'));
  await assert.rejects(api.pageHtml('nope'), /HTTP 404/);
});

test('paths and methods for every write', async () => {
  await api.createSite({ name: 'n' });
  await api.updateSite('s1', { name: 'n' });
  await api.deleteSite('s1');
  await api.createPage({ siteId: 's1' });
  await api.deletePage('p1');
  await api.generatePage('p1');
  await api.setPageStatus('p1', 'approve');
  await api.createType('blocks', { fromId: 'b1' });
  await api.updateType('designs', 'd1', {});
  await api.createRef({ url: 'https://a.test' });
  await api.updateRef('r1', {});
  await api.deleteRef('r1');
  await api.sample({ designId: 'd1' });
  const got = calls.map((c) => `${c.method} ${c.url.slice(api.DEFAULT_API.length)}`);
  assert.deepEqual(got, [
    'POST /api/sites/sites', 'PUT /api/sites/sites/s1', 'DELETE /api/sites/sites/s1',
    'POST /api/sites/pages', 'DELETE /api/sites/pages/p1', 'POST /api/sites/pages/p1/generate',
    'POST /api/sites/pages/p1/status', 'POST /api/sites/blocks', 'PUT /api/sites/designs/d1',
    'POST /api/sites/refs', 'PUT /api/sites/refs/r1', 'DELETE /api/sites/refs/r1', 'POST /api/sites/sample',
  ]);
  assert.equal(calls[6].body, '{"action":"approve"}');
});

test('type kind is checked', () => {
  assert.throws(() => api.createType('pages', {}), /unknown type kind/);
});
