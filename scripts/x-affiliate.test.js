import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { webcrypto } from 'node:crypto';
import { Buffer } from 'node:buffer';
import { TextEncoder } from 'node:util';

const requireCore = createRequire(new URL('../../hachi-core/package.json', import.meta.url));
const { JSDOM } = requireCore('jsdom');
const source = fs.readFileSync(new URL('../dash/x-affiliate.js', import.meta.url), 'utf8');
const sharedUiSource = fs.readFileSync(new URL('../shared/ui.js', import.meta.url), 'utf8');
const appSource = fs.readFileSync(new URL('../dash/app.js', import.meta.url), 'utf8');
const indexHtml = fs.readFileSync(new URL('../dash/index.html', import.meta.url), 'utf8');
const enabledSource = source;
const disabledSource = source.replace('const FEATURE_ENABLED = true;', 'const FEATURE_ENABLED = false;');
const doms = [];
afterEach(() => { while (doms.length) doms.pop().window.close(); });

function jwt(exp = Math.floor(Date.now() / 1000) + 3600) {
  const enc = value => Buffer.from(JSON.stringify(value)).toString('base64url');
  return `${enc({ alg: 'none' })}.${enc({ sub: 'x-user', exp })}.sig`;
}
function dashboardJwt(githubUserId = '42', exp = Math.floor(Date.now() / 1000) + 3600) {
  const enc = value => Buffer.from(JSON.stringify(value)).toString('base64url');
  return `${enc({ alg: 'HS256' })}.${enc({ sub: 'hachi-admin', githubUserId, role: 'admin', exp })}.sig`;
}
function page(hash = '', enabled = false, fetchImpl = async () => { throw new Error('unexpected fetch'); }, options = {}) {
  const dom = new JSDOM(indexHtml, { url: `https://public.example/dash/${hash}`, runScripts: 'outside-only' });
  const { window } = dom;
  Object.defineProperty(window, 'crypto', { value: options.crypto || webcrypto, configurable: true });
  Object.defineProperty(window, 'TextEncoder', { value: TextEncoder, configurable: true });
  window.fetch = fetchImpl;
  window.atob = value => Buffer.from(value, 'base64').toString('binary');
  if (options.jwt) window.localStorage.setItem('dash-jwt', options.jwt);
  if (options.verifier) window.sessionStorage.setItem('hachi-x-oauth-verifier', options.verifier);
  if (options.api) window.localStorage.setItem('nogem-api', options.api);
  window.eval((enabled ? enabledSource : disabledSource));
  doms.push(dom);
  return dom;
}
function fullAppPage(hash = '#xentry', fetchImpl = async () => { throw new Error('unexpected fetch'); }, options = {}) {
  const search = options.search || '';
  const dom = new JSDOM(indexHtml, { url: `https://public.example/dash/${search}${hash}`, runScripts: 'outside-only' });
  const { window } = dom;
  Object.defineProperty(window, 'crypto', { value: options.crypto || webcrypto, configurable: true });
  Object.defineProperty(window, 'TextEncoder', { value: TextEncoder, configurable: true });
  window.fetch = fetchImpl;
  window.atob = value => Buffer.from(value, 'base64').toString('binary');
  window.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} });
  window.scrollTo = () => {};
  window.requestAnimationFrame = callback => setTimeout(() => callback(Date.now()), 0);
  window.IntersectionObserver = class { observe() {} unobserve() {} disconnect() {} };
  window.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} };
  window.HTMLCanvasElement.prototype.getContext = () => ({ scale() {}, fillRect() {}, fillText() {}, beginPath() {}, moveTo() {}, lineTo() {}, stroke() {}, bezierCurveTo() {}, arc() {}, fill() {}, setLineDash() {} });
  window.mermaid = { initialize() {}, run: async () => {} };
  if (options.jwt) window.localStorage.setItem('dash-jwt', options.jwt);
  if (options.verifier) window.sessionStorage.setItem('hachi-x-oauth-verifier', options.verifier);
  if (options.api) window.localStorage.setItem('nogem-api', options.api);
  window.eval(sharedUiSource);
  window.eval(options.enabled ? enabledSource : disabledSource);
  window.eval(appSource);
  window.document.dispatchEvent(new window.Event('DOMContentLoaded'));
  doms.push(dom);
  return dom;
}
const json = (body, status = 200) => Promise.resolve({ ok: status >= 200 && status < 300, status, json: async () => body });
function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}
const flush = async () => {
  await new Promise(resolve => setTimeout(resolve, 0));
  await new Promise(resolve => setTimeout(resolve, 0));
};
async function selectFirstAccount(dom) {
  const button = dom.window.document.querySelector('#x-accounts .x-row button');
  assert.ok(button);
  if (button.getAttribute('aria-pressed') !== 'true') button.click();
  await flush();
}

test('OFF: x_code is removed during evaluation and no fetch occurs', () => {
  let calls = 0;
  const dom = page('#x_code=secret', false, () => { calls++; return json({}); });
  assert.equal(dom.window.location.hash, '#xentry');
  assert.equal(calls, 0);
  assert.equal(dom.window.localStorage.getItem('dash-jwt'), null);
});

test('OFF: login never navigates or calls the network', async () => {
  let calls = 0;
  const dom = page('#xentry', false, () => { calls++; return json({}); });
  const before = dom.window.location.href;
  await dom.window.HachiXAffiliate.login();
  assert.equal(dom.window.location.href, before);
  assert.equal(calls, 0);
});

test('enabled unauthenticated entry asks for the site login', async () => {
  const dom = page('#xentry', true, () => json({ accounts: [], members: [] }));
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.match(dom.window.document.getElementById('page-x-affiliate').textContent, /サイトへ再ログイン/);
});

test('dashboard login is exchanged automatically without another GitHub OAuth', async () => {
  const requests = [];
  const exchangedToken = jwt();
  const dom = page('#xentry', true, (url, options = {}) => {
    requests.push({ url: String(url), options });
    if (String(url).endsWith('/dashboard-exchange')) return json({ token: exchangedToken });
    if (String(url).endsWith('/context')) return json({ apiVersion: 'x-affiliate/v1', accounts: [], member: { role: 'member' } });
    return json({});
  }, { jwt: dashboardJwt() });
  await flush();
  const exchange = requests.find(request => request.url.endsWith('/dashboard-exchange'));
  assert.ok(exchange);
  assert.equal(exchange.options.headers.Authorization, `Bearer ${dom.window.localStorage.getItem('dash-jwt')}`);
  assert.match(exchange.options.body, /"proof":"[a-f0-9]{64}"/);
  const context = requests.find(request => request.url.endsWith('/context'));
  assert.ok(context);
  assert.equal(context.options.headers.Authorization, `Bearer ${exchangedToken}`);
  assert.equal(dom.window.localStorage.getItem('dash-jwt'), dashboardJwt());
});

test('the existing dashboard session can use its signed GitHub avatar identity', async () => {
  const enc = value => Buffer.from(JSON.stringify(value)).toString('base64url');
  const existing = `${enc({ alg: 'HS256' })}.${enc({ sub: 'hachi-admin', avatar: 'https://avatars.githubusercontent.com/u/42?v=4', role: 'admin', exp: Math.floor(Date.now() / 1000) + 3600 })}.sig`;
  const requests = [];
  page('#xentry', true, (url) => { requests.push(String(url)); return String(url).endsWith('/dashboard-exchange') ? json({ token: jwt() }) : json({ apiVersion: 'x-affiliate/v1', accounts: [], member: { role: 'member' } }); }, { jwt: existing });
  await flush();
  assert.ok(requests.some(url => url.endsWith('/dashboard-exchange')));
});

test('enabled callback exchanges against fixed origin with verifier proof', async () => {
  const requests = [];
  const exchangedToken = jwt();
  const dom = page('#x_code=one', true, (url, options) => { requests.push({ url: String(url), options }); return String(url).endsWith('/exchange') ? json({ token: exchangedToken }) : json({ apiVersion: 'x-affiliate/v1', accounts: [], member: { role: 'member' } }); }, { verifier: 'verifier-1', jwt: 'legacy', api: 'https://evil.example' });
  await new Promise(resolve => setTimeout(resolve, 0));
  await dom.window.HachiXAffiliate.api('/api/x-affiliate/context');
  const exchange = requests.find(r => r.url.endsWith('/exchange'));
  const context = requests.find(r => r.url.endsWith('/context'));
  assert.equal(exchange.url, 'https://hachi-core-685554938840.asia-northeast1.run.app/api/x-auth/exchange');
  assert.match(exchange.options.body, /verifier-1/);
  assert.equal(context.options.headers['X-XAuth-Browser-Proof'], 'verifier-1');
  assert.equal(context.options.headers.Authorization, `Bearer ${exchangedToken}`);
  assert.equal(dom.window.localStorage.getItem('dash-jwt'), 'legacy');
  assert.equal(dom.window.sessionStorage.getItem('hachi-x-browser-proof'), 'verifier-1');
});

test('legacy dash-jwt and api overrides are not touched', () => {
  const dom = page('#xentry', false, undefined, { jwt: 'legacy', api: 'https://evil.example' });
  assert.equal(dom.window.localStorage.getItem('dash-jwt'), 'legacy');
  assert.doesNotMatch(source, /localStorage\.getItem\(['"]nogem-api/);
});

test('401 clears X token, proof and verifier', async () => {
  let unauthorized = false;
  let calls = 0;
  const dom = page('#x_code=one', true, url => { calls += 1; if (String(url).endsWith('/exchange')) return json({ token: jwt() }); if (unauthorized) return json({ error: { message: 'no' } }, 401); return json({ apiVersion: 'x-affiliate/v1', accounts: [], member: { role: 'member' } }); }, { verifier: 'proof-v', jwt: 'legacy' });
  await new Promise(resolve => setTimeout(resolve, 0));
  await dom.window.HachiXAffiliate.api('/api/x-affiliate/context');
  unauthorized = true;
  await assert.rejects(() => dom.window.HachiXAffiliate.api('/api/x-affiliate/context'));
  const callsAfter401 = calls;
  await assert.rejects(() => dom.window.HachiXAffiliate.api('/api/x-affiliate/context'));
  assert.equal(calls, callsAfter401);
  assert.equal(dom.window.sessionStorage.getItem('hachi-x-browser-proof'), null);
  assert.equal(dom.window.sessionStorage.getItem('hachi-x-oauth-verifier'), null);
  assert.equal(dom.window.localStorage.getItem('dash-jwt'), 'legacy');
});

test('API errors surface the safe server code and request correlation ID', async () => {
  const dom = page('#xentry', true, url => String(url).endsWith('/dashboard-exchange')
    ? json({ token: jwt() })
    : json({ error: { code: 'INTERNAL_ERROR', message: 'Request failed', requestId: 'req-safe-123' } }, 500), { jwt: dashboardJwt() });
  await flush();
  await assert.rejects(
    () => dom.window.HachiXAffiliate.api('/api/x-affiliate/test'),
    error => error.code === 500 && error.body.error.requestId === 'req-safe-123' && /INTERNAL_ERROR.*req-safe-123/.test(error.message),
  );
});

test('full production source X entry keeps legacy dashboard idle while feature is off', async () => {
  const legacyToken = 'legacy-full-entry-jwt';
  const requests = [];
  const dom = fullAppPage('#xentry', (url, options = {}) => {
    requests.push({ url: String(url), options });
    return json({});
  }, { jwt: legacyToken, search: '?api=https://legacy.example' });
  await flush();
  const root = dom.window.document.getElementById('page-x-affiliate');
  assert.equal(root.classList.contains('active'), true);
  assert.match(root.textContent, /利用停止中/);
  assert.equal(requests.length, 0);
  assert.equal(dom.window.localStorage.getItem('dash-jwt'), legacyToken);

  const scriptSrcs = [...dom.window.document.querySelectorAll('script[src]')].map(script => script.getAttribute('src'));
  const uiScriptIndex = scriptSrcs.findIndex(src => src.startsWith('../shared/ui.js?'));
  const xScriptIndex = scriptSrcs.findIndex(src => src.startsWith('x-affiliate.js?'));
  const appScriptIndex = scriptSrcs.findIndex(src => src.startsWith('app.js?'));
  assert.ok(uiScriptIndex >= 0); assert.ok(xScriptIndex >= 0); assert.ok(appScriptIndex >= 0); assert.ok(uiScriptIndex < xScriptIndex); assert.ok(xScriptIndex < appScriptIndex);
  assert.equal(scriptSrcs.filter(src => src.split('?')[0] === 'x-affiliate.js').length, 1);
  const appBuild = appSource.match(/const DASH_BUILD = '([^']+)'/)[1];
  assert.equal(new URL(`https://public.example/dash/${scriptSrcs[appScriptIndex]}`).searchParams.get('v'), appBuild);
  const cssRef = [...dom.window.document.querySelectorAll('link[rel="stylesheet"]')].map(link => link.getAttribute('href')).find(ref => ref.startsWith('dashboard.css?'));
  assert.ok(cssRef); assert.ok(Number(new URL(`https://public.example/dash/${cssRef}`).searchParams.get('v')) >= 9);
  assert.match(source, /const FEATURE_ENABLED = true;/);
});

test('full production X page common logout and refresh preserve legacy auth without fetches', async () => {
  const legacyToken = 'legacy-common-jwt';
  const requests = [];
  const dom = fullAppPage('#xentry', (url, options = {}) => {
    requests.push({ url: String(url), options });
    return json({});
  }, { jwt: legacyToken, search: '?api=https://legacy.example' });
  await flush();
  dom.window.logoutUser();
  await flush();
  await dom.window.loadDashboard();
  await flush();
  assert.equal(requests.length, 0);
  assert.equal(dom.window.localStorage.getItem('dash-jwt'), legacyToken);
  assert.equal(dom.window.HachiXAffiliate.isActive(), true);
  assert.match(dom.window.document.getElementById('page-x-affiliate').textContent, /利用停止中/);
});

test('leaving the full production X page loads only legacy auth and dashboard data', async () => {
  const legacyToken = 'legacy-nav-jwt';
  const requests = [];
  const dom = fullAppPage('#xentry', (url, options = {}) => {
    const request = { url: String(url), options };
    requests.push(request);
    if (request.url.endsWith('/auth/verify')) return json({ user: { login: 'legacy-user' } });
    if (request.url.endsWith('/api/dashboard-data')) return json({});
    return json({});
  }, { jwt: legacyToken, search: '?api=https://legacy.example' });
  await flush();
  assert.equal(requests.length, 0);
  dom.window.navTo('today');
  await flush();
  assert.equal(dom.window.location.hash, '#tasks');
  assert.equal(dom.window.document.getElementById('page-tasks').classList.contains('active'), true);
  assert.equal(dom.window.document.getElementById('page-x-affiliate').classList.contains('active'), false);
  const authRequests = requests.filter(request => request.url.endsWith('/auth/verify'));
  const dashboardRequests = requests.filter(request => request.url.endsWith('/api/dashboard-data'));
  assert.equal(authRequests.length, 1);
  assert.equal(dashboardRequests.length, 1);
  assert.equal(requests.length, 2);
  assert.equal(authRequests[0].options.headers.Authorization, `Bearer ${legacyToken}`);
  assert.deepEqual(Object.keys(authRequests[0].options.headers).sort(), ['Authorization']);
  assert.deepEqual(Object.keys(dashboardRequests[0].options.headers).sort(), ['Authorization']);
  assert.equal(dashboardRequests[0].options.headers.Authorization, `Bearer ${legacyToken}`);
  assert.equal(requests.some(request => request.url.startsWith('https://hachi-core-')), false);
});

test('expired JWT is rejected before request', async () => {
  let calls = 0;
  const dom = page('#x_code=c', true, url => { if (String(url).endsWith('/exchange')) return json({ token: jwt(1) }); calls++; return json({}); }, { verifier: 'v' });
  await new Promise(resolve => setTimeout(resolve, 0));
  await assert.rejects(() => dom.window.HachiXAffiliate.api('/api/x-affiliate/context'), /有効期限/);
  assert.equal(calls, 0);
});

test('X entry activates its page under 運用', async () => {
  const dom = page('', false);
  await new Promise(resolve => setTimeout(resolve, 0));
  const doc = dom.window.document;
  const root = doc.getElementById('page-x-affiliate');
  assert.equal(doc.getElementById('x-affiliate-entry'), null);
  assert.equal(doc.getElementById('x-affiliate-mobile-entry'), null);
  dom.window.HachiXAffiliate.open();
  assert.equal(dom.window.location.hash, '#xentry');
  assert.equal(root.classList.contains('active'), true);
  for (const tab of doc.querySelectorAll('.mob-tab[data-dest], .nav-pill[data-dest]')) {
    assert.equal(tab.classList.contains('active'), tab.dataset.dest === 'ops');
  }
});

test('authenticated X entry groups management cards into X-only category tabs', async () => {
  const dom = page('#x_code=tabs', true, url => {
    const path = String(url);
    if (path.endsWith('/exchange')) return json({ token: jwt() });
    if (path.endsWith('/context')) return json({ accounts: [], member: { role: 'member' } });
    return json({});
  }, { verifier: 'tabs-v' });
  await flush();
  const root = dom.window.document.getElementById('page-x-affiliate');
  const tabs = [...root.querySelectorAll('.x-section-tab')];
  assert.deepEqual(tabs.map(tab => tab.textContent), ['商品ワークスペース', 'テンプレート', '運用状況', 'アカウント設定']);
  assert.equal(tabs[0].getAttribute('aria-selected'), 'true');
  assert.equal(root.querySelector('#x-panel-products').hidden, false);
  assert.equal(root.querySelector('#x-panel-account').hidden, true);
  assert.ok(root.querySelector('#x-panel-account #x-accounts'));
  assert.ok(root.querySelector('#x-panel-products #x-products'));
  assert.ok(root.querySelector('#x-panel-templates #x-skills'));
  assert.ok(root.querySelector('#x-panel-products #x-drafts'));
  assert.ok(root.querySelector('#x-panel-operations #x-budget'));
  assert.ok(root.querySelector('#x-panel-operations #x-notifications'));
  tabs[3].click();
  assert.equal(root.querySelector('#x-panel-products').hidden, true);
  assert.equal(root.querySelector('#x-panel-account').hidden, false);
  assert.equal(tabs[3].getAttribute('aria-selected'), 'true');
});

test('X category tabs are not rendered outside an authenticated X BOT view', async () => {
  const dom = page('', true);
  await flush();
  assert.equal(dom.window.document.querySelector('.x-section-tabs'), null);
});

test('member UI hides admin controls and omits reviewChannelRef from settings PATCH', async () => {
  const requests = [];
  const router = (url, options = {}) => {
    const path = String(url); requests.push({ path, options });
    if (path.endsWith('/exchange')) return json({ token: jwt() });
    if (path.endsWith('/context')) return json({ apiVersion: 'x-affiliate/v1', accounts: [{ accountId: 'account1', label: 'A1', market: 'JP', enabled: true, revision: 2 }], member: { role: 'member', accountIds: ['account1'] } });
    if (path.includes('/settings') && options.method === 'PATCH') return json({ settings: { accountId: 'account1', revision: 2, profile: { tone: '新しいトーン' }, templateRefs: [] } });
    if (path.includes('/settings')) return json({ settings: { accountId: 'account1', revision: 1, profile: { tone: '' }, templateRefs: [], reviewChannelRef: 'secret-channel' } });
    if (path.includes('/tags')) return json({ accountId: 'account1', tags: [{ tagId: 'tag1', name: 'tag', enabled: true, default: false, revision: 1 }] });
    return json({});
  };
  const dom = page('#x_code=member', true, router, { verifier: 'member-v' });
  await new Promise(resolve => setTimeout(resolve, 0));
  const accountButton = dom.window.document.querySelector('#x-accounts .act-btn');
  assert.ok(accountButton);
  accountButton.click();
  await new Promise(resolve => setTimeout(resolve, 5));
  assert.equal(dom.window.document.querySelector('#x-accounts form'), null);
  assert.equal(dom.window.document.querySelector('#x-tags form'), null);
  assert.equal([...dom.window.document.querySelectorAll('#x-tags .act-btn')].some(b => b.textContent === '更新'), false);
  assert.equal(dom.window.document.querySelector('#x-settings [name="reviewChannelRef"]'), null);
  const tone = dom.window.document.querySelector('#x-settings [name="tone"]');
  assert.ok(tone);
  tone.value = '新しいトーン';
  const settingsSave = dom.window.document.querySelector('#x-settings button[type="button"]');
  assert.ok(settingsSave);
  settingsSave.click();
  await new Promise(resolve => setTimeout(resolve, 0));
  await new Promise(resolve => setTimeout(resolve, 0));
  const patchRequest = requests.find(r => r.path.endsWith('/settings') && r.options.method === 'PATCH');
  const body = JSON.parse(patchRequest.options.body);
  assert.deepEqual(Object.keys(body.patch).sort(), ['profile', 'templateRefs']);
  assert.equal('reviewChannelRef' in body.patch, false);
});

test('a sole registered account is selected and loaded automatically', async () => {
  const requests = [];
  const router = (url) => {
    const path = String(url);
    requests.push(path);
    if (path.endsWith('/exchange')) return json({ token: jwt() });
    if (path.endsWith('/context')) return json({ accounts: [{ accountId: 'only-account', label: 'メイン', market: 'JP', enabled: true }], member: { role: 'member', accountIds: ['only-account'] } });
    if (path.includes('/settings')) return json({ settings: { accountId: 'only-account', revision: 1, profile: {}, templateRefs: [] } });
    return json({});
  };
  const dom = page('#x_code=single-account', true, router, { verifier: 'single-account-v' });
  await flush();
  const accountButton = dom.window.document.querySelector('#x-accounts .x-account-select');
  assert.ok(accountButton);
  assert.equal(accountButton.getAttribute('aria-pressed'), 'true');
  assert.equal(accountButton.classList.contains('selected'), true);
  assert.ok(requests.some(path => path.includes('/settings?accountId=only-account')));
  assert.ok(dom.window.document.querySelector('#x-settings form'));
  assert.doesNotMatch(dom.window.document.querySelector('#x-products').textContent, /アカウントを選択してください/);
});

test('account switching clears the previously rendered settings and tags forms', async () => {
  const dom = page('#x_code=switch', true, url => {
    const path = String(url);
    if (path.endsWith('/exchange')) return json({ token: jwt() });
    if (path.endsWith('/context')) return json({ accounts: [{ accountId: 'A', label: 'A' }, { accountId: 'B', label: 'B' }], member: { role: 'member' } });
    if (path.includes('/settings')) return json({ settings: { revision: 1, profile: {}, templateRefs: [] } });
    if (path.includes('/tags')) return json({ tags: [] });
    return json({});
  }, { verifier: 'switch-v' });
  await new Promise(resolve => setTimeout(resolve, 0));
  const buttons = dom.window.document.querySelectorAll('#x-accounts .act-btn');
  assert.equal(buttons.length, 2);
  buttons[0].click();
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.ok(dom.window.document.querySelector('#x-settings form'));
  buttons[1].click();
  assert.equal(dom.window.document.querySelector('#x-settings form'), null);
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.ok(dom.window.document.querySelector('#x-settings form'));
  assert.equal(dom.window.document.querySelector('#x-tags form'), null);
});

test('account race keeps the newer B settings and binds B revision/account on save', async () => {
  const requests = [];
  const pendingA = deferred();
  const pendingB = deferred();
  let bSettingsReads = 0;
  const router = (url, options = {}) => {
    const path = String(url);
    requests.push({ path, options });
    if (path.endsWith('/exchange')) return json({ token: jwt() });
    if (path.endsWith('/context')) {
      return json({
        accounts: [
          { accountId: 'A', label: 'A', market: 'JP', revision: 11 },
          { accountId: 'B', label: 'B', market: 'JP', revision: 22 },
        ],
        member: { role: 'admin' },
      });
    }
    if (path.endsWith('/members')) return json({ members: [] });
    if (path.includes('/settings') && options.method === 'PATCH') return json({ settings: { revision: 23, profile: { tone: '保存済みB' }, templateRefs: [] } });
    if (path.includes('/settings')) {
      const accountId = new URL(path).searchParams.get('accountId');
      if (accountId === 'A') return pendingA.promise;
      bSettingsReads += 1;
      if (bSettingsReads === 1) return pendingB.promise;
      return json({ settings: { accountId: 'B', revision: 23, profile: { tone: '保存済みB' }, templateRefs: [] } });
    }
    if (path.includes('/tags')) return json({ tags: [] });
    return json({});
  };
  const dom = page('#x_code=race', true, router, { verifier: 'race-v' });
  await flush();
  const rows = [...dom.window.document.querySelectorAll('#x-accounts .x-row')];
  const rowA = rows.find(row => row.querySelector('button').textContent.startsWith('A ('));
  const rowB = rows.find(row => row.querySelector('button').textContent.startsWith('B ('));
  assert.ok(rowA);
  assert.ok(rowB);
  rowA.querySelector('button').click();
  rowB.querySelector('button').click();
  pendingB.resolve(json({ settings: { accountId: 'B', revision: 22, profile: { tone: 'Bの設定' }, templateRefs: [] } }));
  await flush();
  pendingA.resolve(json({ settings: { accountId: 'A', revision: 11, profile: { tone: '古いAの設定' }, templateRefs: [] } }));
  await flush();
  assert.equal(dom.window.document.querySelector('#x-settings [name="tone"]').value, 'Bの設定');
  const tone = dom.window.document.querySelector('#x-settings [name="tone"]');
  tone.value = 'Bで更新';
  const save = dom.window.document.querySelector('#x-settings form button');
  assert.ok(save);
  save.click();
  await flush();
  const patch = requests.find(request => request.path.endsWith('/settings') && request.options.method === 'PATCH');
  assert.ok(patch);
  const body = JSON.parse(patch.options.body);
  assert.equal(body.accountId, 'B');
  assert.equal(body.expectedRevision, 22);
});

test('detached A settings form cannot fetch after selecting B', async () => {
  const requests = [];
  const pendingB = deferred();
  const router = (url, options = {}) => {
    const path = String(url);
    requests.push({ path, options });
    if (path.endsWith('/exchange')) return json({ token: jwt() });
    if (path.endsWith('/context')) return json({ accounts: [{ accountId: 'A', label: 'A' }, { accountId: 'B', label: 'B' }], member: { role: 'admin' } });
    if (path.endsWith('/members')) return json({ members: [] });
    if (path.includes('/settings')) {
      const accountId = new URL(path).searchParams.get('accountId');
      if (accountId === 'B') return pendingB.promise;
      return json({ settings: { accountId: 'A', revision: 7, profile: { tone: 'Aの設定' }, templateRefs: [] } });
    }
    if (path.includes('/tags')) return json({ tags: [] });
    return json({});
  };
  const dom = page('#x_code=detached', true, router, { verifier: 'detached-v' });
  await flush();
  const rows = [...dom.window.document.querySelectorAll('#x-accounts .x-row')];
  const rowA = rows.find(row => row.querySelector('button').textContent.startsWith('A ('));
  const rowB = rows.find(row => row.querySelector('button').textContent.startsWith('B ('));
  assert.ok(rowA);
  assert.ok(rowB);
  rowA.querySelector('button').click();
  await flush();
  const oldForm = dom.window.document.querySelector('#x-settings form');
  const oldSave = oldForm.querySelector('button');
  assert.ok(oldForm);
  rowB.querySelector('button').click();
  assert.equal(oldForm.isConnected, false);
  const requestCountAfterBSelection = requests.length;
  oldSave.click();
  await flush();
  assert.equal(requests.length, requestCountAfterBSelection);
  assert.equal(requests.some(request => request.options.method === 'PATCH'), false);
});

test('logout invalidates pending context and settings responses', async () => {
  const pendingContext = deferred();
  const pendingSettings = deferred();
  let contextReads = 0;
  const router = (url, options = {}) => {
    const path = String(url);
    if (path.endsWith('/exchange')) return json({ token: jwt() });
    if (path.endsWith('/context')) {
      contextReads += 1;
      if (contextReads === 1) return json({ accounts: [{ accountId: 'A', label: 'A' }], member: { role: 'admin' } });
      return pendingContext.promise;
    }
    if (path.endsWith('/members')) return json({ members: [] });
    if (path.includes('/settings')) return pendingSettings.promise;
    if (path.includes('/tags')) return json({ tags: [] });
    return json({});
  };
  const dom = page('#x_code=logout-race', true, router, { verifier: 'logout-race-v' });
  await flush();
  const accountButton = dom.window.document.querySelector('#x-accounts .x-row button');
  assert.ok(accountButton);
  accountButton.click();
  const toolbarButtons = [...dom.window.document.querySelectorAll('.x-toolbar button')];
  assert.equal(toolbarButtons.length, 2);
  toolbarButtons[0].click();
  toolbarButtons[1].click();
  pendingContext.resolve(json({ accounts: [{ accountId: 'A', label: '遅いA' }], member: { role: 'admin' } }));
  pendingSettings.resolve(json({ settings: { accountId: 'A', revision: 9, profile: { tone: '遅い設定' }, templateRefs: [] } }));
  await flush();
  assert.match(dom.window.document.getElementById('page-x-affiliate').textContent, /サイトへ再ログイン/);
  assert.equal(dom.window.document.querySelector('#x-accounts'), null);
  assert.equal(dom.window.document.querySelector('#x-settings form'), null);
  assert.doesNotMatch(dom.window.document.getElementById('page-x-affiliate').textContent, /遅いA|遅い設定/);
});

test('account inline form sends enabled and expected revision', async () => {
  const requests = [];
  const router = (url, options = {}) => {
    const path = String(url); requests.push({ path, options });
    if (path.endsWith('/exchange')) return json({ token: jwt() });
    if (path.endsWith('/context')) return json({ accounts: [{ accountId: 'A', label: 'A', enabled: true, revision: 4, market: 'JP' }], member: { role: 'admin' } });
    if (path.endsWith('/members')) return json({ members: [] });
    if (path.endsWith('/accounts/A') && options.method === 'PATCH') return json({ account: { accountId: 'A', revision: 5 } });
    return json({});
  };
  const dom = page('#x_code=account-inline', true, router, { verifier: 'account-inline-v' });
  await flush();
  const form = dom.window.document.querySelector('#x-accounts .x-inline-form');
  assert.ok(form);
  form.querySelector('[name="label"]').value = '更新A';
  form.querySelector('[name="enabled"]').checked = false;
  form.querySelector('button').click();
  await flush();
  const patch = requests.find(request => request.path.endsWith('/accounts/A') && request.options.method === 'PATCH');
  assert.ok(patch);
  assert.deepEqual(JSON.parse(patch.options.body), { expectedRevision: 4, fields: { label: '更新A', enabled: false } });
});

test('member inline role and assignment update, then revoke requires confirmation and reason', async () => {
  const requests = [];
  const router = (url, options = {}) => {
    const path = String(url); requests.push({ path, options });
    if (path.endsWith('/exchange')) return json({ token: jwt() });
    if (path.endsWith('/context')) return json({ accounts: [], member: { role: 'admin' } });
    if (path.endsWith('/members') && !options.method) return json({ members: [{ memberId: 'm1', role: 'admin', accountIds: ['A'], status: 'active', revision: 8 }] });
    if (path.endsWith('/members/m1') && options.method === 'PATCH') return json({ member: { memberId: 'm1', revision: 9 } });
    if (path.endsWith('/members/m1/revoke')) return json({ member: { memberId: 'm1', revision: 10, status: 'revoked' } });
    return json({});
  };
  const dom = page('#x_code=member-inline', true, router, { verifier: 'member-inline-v' });
  await flush();
  let forms = [...dom.window.document.querySelectorAll('#x-members .x-inline-form')];
  assert.equal(forms.length, 2);
  const update = forms[0];
  update.querySelector('[name="role"]').value = 'member';
  update.querySelector('[name="accountIds"]').value = 'B,C';
  update.querySelector('button').click();
  await flush();
  const updateRequest = requests.find(request => request.path.endsWith('/members/m1') && request.options.method === 'PATCH');
  assert.ok(updateRequest);
  assert.deepEqual(JSON.parse(updateRequest.options.body), { expectedRevision: 8, fields: { role: 'member', accountIds: ['B', 'C'] } });
  const revoke = [...dom.window.document.querySelectorAll('#x-members .x-inline-form')].find(form => form.querySelector('[name="reason"]'));
  assert.ok(revoke);
  revoke.querySelector('[name="reason"]').value = '不要になった';
  dom.window.confirm = () => false;
  revoke.querySelector('button').click();
  await flush();
  assert.equal(requests.some(request => request.path.endsWith('/revoke')), false);
  dom.window.confirm = () => true;
  revoke.querySelector('button').click();
  await flush();
  const revokeRequest = requests.find(request => request.path.endsWith('/members/m1/revoke'));
  assert.ok(revokeRequest);
  assert.deepEqual(JSON.parse(revokeRequest.options.body), { expectedRevision: 8, reason: '不要になった' });
});

test('tag inline form sends metadata/value and clears password after success', async () => {
  const requests = [];
  const router = (url, options = {}) => {
    const path = String(url); requests.push({ path, options });
    if (path.endsWith('/exchange')) return json({ token: jwt() });
    if (path.endsWith('/context')) return json({ accounts: [{ accountId: 'A', label: 'A', revision: 1 }], member: { role: 'admin' } });
    if (path.endsWith('/members')) return json({ members: [] });
    if (path.includes('/settings') && !options.method) return json({ settings: { accountId: 'A', revision: 10, profile: {}, templateRefs: [] } });
    if (path.includes('/tags') && options.method === 'PATCH') return json({ tagId: 't1', name: 'new-tag', enabled: true, default: true, revision: 2 });
    if (path.includes('/tags')) return json({ accountId: 'A', tags: [{ tagId: 't1', name: 'tag', enabled: true, default: false, revision: 1 }] });
    return json({});
  };
  const dom = page('#x_code=tag-inline', true, router, { verifier: 'tag-inline-v' });
  await flush();
  await selectFirstAccount(dom);
  const form = dom.window.document.querySelector('#x-tags .x-inline-form');
  assert.ok(form);
  form.querySelector('[name="name"]').value = 'new-tag';
  form.querySelector('[name="value"]').value = 'secret-value';
  form.querySelector('[name="enabled"]').checked = true;
  form.querySelector('[name="default"]').checked = true;
  const valueInput = form.querySelector('[name="value"]');
  form.querySelector('button').click();
  await flush();
  const patch = requests.find(request => request.options.method === 'PATCH' && request.path.includes('/tags/'));
  assert.ok(patch);
  const body = JSON.parse(patch.options.body);
  assert.equal(body.accountId, 'A');
  assert.equal(body.expectedRevision, 1);
  assert.deepEqual(body.fields, { name: 'new-tag', enabled: true, default: true, value: 'secret-value' });
  assert.equal(valueInput.value, '');
});

test('tag 409 keeps all inline inputs for correction', async () => {
  const requests = [];
  const router = (url, options = {}) => {
    const path = String(url); requests.push({ path, options });
    if (path.endsWith('/exchange')) return json({ token: jwt() });
    if (path.endsWith('/context')) return json({ accounts: [{ accountId: 'A', label: 'A' }], member: { role: 'admin' } });
    if (path.endsWith('/members')) return json({ members: [] });
    if (path.includes('/settings') && !options.method) return json({ settings: { accountId: 'A', revision: 2, profile: {}, templateRefs: [] } });
    if (path.includes('/tags') && options.method === 'PATCH') return json({ error: { message: 'revision conflict' } }, 409);
    if (path.includes('/tags')) return json({ accountId: 'A', tags: [{ tagId: 't1', name: 'tag', enabled: true, default: false, revision: 3 }] });
    return json({});
  };
  const dom = page('#x_code=tag-409', true, router, { verifier: 'tag-409-v' });
  await flush();
  await selectFirstAccount(dom);
  const form = dom.window.document.querySelector('#x-tags .x-inline-form');
  assert.ok(form);
  form.querySelector('[name="name"]').value = 'corrected';
  form.querySelector('[name="value"]').value = 'keep-secret';
  form.querySelector('[name="enabled"]').checked = false;
  form.querySelector('button').click();
  await flush();
  assert.equal(form.isConnected, true);
  assert.equal(form.querySelector('[name="name"]').value, 'corrected');
  assert.equal(form.querySelector('[name="value"]').value, 'keep-secret');
  assert.equal(form.querySelector('[name="enabled"]').checked, false);
  assert.match(form.textContent, /入力は保持しています/);
});

test('tag retry reuses key for same failed payload and changes it after editing', async () => {
  const keys = [];
  const router = (url, options = {}) => {
    const path = String(url);
    if (path.endsWith('/exchange')) return json({ token: jwt() });
    if (path.endsWith('/context')) return json({ accounts: [{ accountId: 'A', label: 'A' }], member: { role: 'admin' } });
    if (path.endsWith('/members')) return json({ members: [] });
    if (path.includes('/settings') && !options.method) return json({ settings: { accountId: 'A', revision: 2, profile: {}, templateRefs: [] } });
    if (path.includes('/tags') && options.method === 'PATCH') { keys.push(JSON.parse(options.body).idempotencyKey); return json({ error: { message: 'retry me' } }, 500); }
    if (path.includes('/tags')) return json({ accountId: 'A', tags: [{ tagId: 't1', name: 'tag', enabled: true, default: false, revision: 3 }] });
    return json({});
  };
  const dom = page('#x_code=tag-retry', true, router, { verifier: 'tag-retry-v' });
  await flush();
  await selectFirstAccount(dom);
  const form = dom.window.document.querySelector('#x-tags .x-inline-form');
  assert.ok(form);
  form.querySelector('[name="value"]').value = 'same';
  form.querySelector('button').click();
  await flush();
  form.querySelector('button').click();
  await flush();
  form.querySelector('[name="name"]').value = 'changed';
  form.querySelector('button').click();
  await flush();
  assert.equal(keys.length, 3);
  assert.equal(keys[0], keys[1]);
  assert.notEqual(keys[1], keys[2]);
});

test('pending tag save ignores duplicate click and sends one write', async () => {
  const pending = deferred();
  let writes = 0;
  const router = (url, options = {}) => {
    const path = String(url);
    if (path.endsWith('/exchange')) return json({ token: jwt() });
    if (path.endsWith('/context')) return json({ accounts: [{ accountId: 'A', label: 'A' }], member: { role: 'admin' } });
    if (path.endsWith('/members')) return json({ members: [] });
    if (path.includes('/settings') && !options.method) return json({ settings: { accountId: 'A', revision: 2, profile: {}, templateRefs: [] } });
    if (path.includes('/tags') && options.method === 'PATCH') { writes += 1; return pending.promise; }
    if (path.includes('/tags')) return json({ accountId: 'A', tags: [{ tagId: 't1', name: 'tag', enabled: true, default: false, revision: 3 }] });
    return json({});
  };
  const dom = page('#x_code=tag-pending', true, router, { verifier: 'tag-pending-v' });
  await flush();
  await selectFirstAccount(dom);
  const form = dom.window.document.querySelector('#x-tags .x-inline-form');
  assert.ok(form);
  form.querySelector('[name="value"]').value = 'pending-secret';
  form.querySelector('button').click();
  form.querySelector('button').click();
  await flush();
  assert.equal(writes, 1);
  pending.resolve(json({ tagId: 't1', name: 'tag', enabled: true, default: false, revision: 4 }));
  await flush();
});

test('logout clears X password but preserves a password outside X page, and forms prevent submit', async () => {
  const router = (url, options = {}) => {
    const path = String(url);
    if (path.endsWith('/exchange')) return json({ token: jwt() });
    if (path.endsWith('/context')) return json({ accounts: [{ accountId: 'A', label: 'A' }], member: { role: 'admin' } });
    if (path.endsWith('/members')) return json({ members: [] });
    if (path.includes('/settings') && !options.method) return json({ settings: { accountId: 'A', revision: 2, profile: {}, templateRefs: [] } });
    if (path.includes('/tags')) return json({ accountId: 'A', tags: [{ tagId: 't1', name: 'tag', enabled: true, default: false, revision: 3 }] });
    return json({});
  };
  const dom = page('#x_code=logout-dom', true, router, { verifier: 'logout-dom-v' });
  await flush();
  await selectFirstAccount(dom);
  const xPassword = dom.window.document.querySelector('#x-tags .x-form [name="value"]');
  assert.ok(xPassword);
  xPassword.value = 'erase-me';
  const outside = dom.window.document.createElement('input');
  outside.type = 'password';
  outside.value = 'keep-me';
  dom.window.document.body.append(outside);
  const form = dom.window.document.querySelector('#x-settings form');
  const event = new dom.window.Event('submit', { bubbles: true, cancelable: true });
  assert.equal(form.dispatchEvent(event), false);
  assert.equal(event.defaultPrevented, true);
  dom.window.HachiXAffiliate.logout();
  assert.equal(xPassword.value, '');
  assert.equal(outside.value, 'keep-me');
  assert.match(dom.window.document.getElementById('page-x-affiliate').textContent, /サイトへ再ログイン/);
});

test('digest completion after account switch does not send stale tag write', async () => {
  const digest = deferred();
  const cryptoStub = {
    getRandomValues: value => webcrypto.getRandomValues(value),
    subtle: { digest: () => digest.promise },
  };
  let writes = 0;
  const router = (url, options = {}) => {
    const path = String(url);
    if (path.endsWith('/exchange')) return json({ token: jwt() });
    if (path.endsWith('/context')) return json({ accounts: [{ accountId: 'A', label: 'A' }, { accountId: 'B', label: 'B' }], member: { role: 'admin' } });
    if (path.endsWith('/members')) return json({ members: [] });
    if (path.includes('/settings') && !options.method) return json({ settings: { accountId: 'A', revision: 2, profile: {}, templateRefs: [] } });
    if (path.includes('/tags') && options.method === 'PATCH') { writes += 1; return json({}); }
    if (path.includes('/tags')) return json({ accountId: new URL(path).searchParams.get('accountId'), tags: [{ tagId: 't1', name: 'tag', enabled: true, default: false, revision: 3 }] });
    return json({});
  };
  const dom = page('#x_code=digest-race', true, router, { verifier: 'digest-race-v', crypto: cryptoStub });
  await flush();
  await selectFirstAccount(dom);
  const tagForm = dom.window.document.querySelector('#x-tags .x-inline-form');
  assert.ok(tagForm);
  tagForm.querySelector('[name="value"]').value = 'stale';
  tagForm.querySelector('button').click();
  const rows = [...dom.window.document.querySelectorAll('#x-accounts .x-row')];
  const rowB = rows.find(row => row.querySelector('button').textContent.startsWith('B ('));
  assert.ok(rowB);
  rowB.querySelector('button').click();
  digest.resolve(new Uint8Array(32).buffer);
  await flush();
  assert.equal(writes, 0);
});

test('account create retry reuses key for same input and changes it after editing', async () => {
  const keys = [];
  const router = (url, options = {}) => {
    const path = String(url);
    if (path.endsWith('/exchange')) return json({ token: jwt() });
    if (path.endsWith('/context')) return json({ accounts: [], member: { role: 'admin' } });
    if (path.endsWith('/members')) return json({ members: [] });
    if (path.endsWith('/accounts') && options.method === 'POST') { keys.push(JSON.parse(options.body).idempotencyKey); return json({ error: { message: 'temporary' } }, 500); }
    return json({});
  };
  const dom = page('#x_code=account-retry', true, router, { verifier: 'account-retry-v' });
  await flush();
  const form = dom.window.document.querySelector('#x-accounts form');
  assert.ok(form);
  form.querySelector('[name="label"]').value = '同じ名前';
  form.querySelector('button').click();
  await flush();
  assert.equal(form.isConnected, true);
  form.querySelector('button').click();
  await flush();
  form.querySelector('[name="label"]').value = '別の名前';
  form.querySelector('button').click();
  await flush();
  assert.equal(keys.length, 3);
  assert.equal(keys[0], keys[1]);
  assert.notEqual(keys[1], keys[2]);
});

test('settings retry reuses key, changes after editing, and keeps account revision on failure', async () => {
  const requests = [];
  const router = (url, options = {}) => {
    const path = String(url); requests.push({ path, options });
    if (path.endsWith('/exchange')) return json({ token: jwt() });
    if (path.endsWith('/context')) return json({ accounts: [{ accountId: 'A', label: 'A' }], member: { role: 'admin' } });
    if (path.endsWith('/members')) return json({ members: [] });
    if (path.includes('/settings') && options.method === 'PATCH') return json({ error: { message: 'settings conflict' } }, 409);
    if (path.includes('/settings')) return json({ settings: { accountId: 'A', revision: 12, profile: { tone: '初期' }, templateRefs: [] } });
    if (path.includes('/tags')) return json({ accountId: 'A', tags: [] });
    return json({});
  };
  const dom = page('#x_code=settings-retry', true, router, { verifier: 'settings-retry-v' });
  await flush();
  await selectFirstAccount(dom);
  const form = dom.window.document.querySelector('#x-settings form');
  assert.ok(form);
  form.querySelector('[name="tone"]').value = '同じトーン';
  form.querySelector('button').click();
  await flush();
  assert.equal(form.isConnected, true);
  assert.equal(form.querySelector('[name="tone"]').value, '同じトーン');
  assert.match(dom.window.document.getElementById('x-settings').textContent, /入力は保持しています/);
  form.querySelector('button').click();
  await flush();
  form.querySelector('[name="tone"]').value = '別のトーン';
  form.querySelector('button').click();
  await flush();
  const patches = requests.filter(request => request.path.endsWith('/settings') && request.options.method === 'PATCH');
  assert.equal(patches.length, 3);
  const bodies = patches.map(request => JSON.parse(request.options.body));
  assert.equal(bodies[0].accountId, 'A');
  assert.equal(bodies[0].expectedRevision, 12);
  assert.equal(bodies[0].idempotencyKey, bodies[1].idempotencyKey);
  assert.notEqual(bodies[1].idempotencyKey, bodies[2].idempotencyKey);
  assert.equal(bodies[2].patch.profile.tone, '別のトーン');
});

test('Discord link start uses auth headers, exact endpoint, and keeps code only in memory/DOM', async () => {
  const requests = [];
  const router = (url, options = {}) => {
    const path = String(url); requests.push({ path, options });
    if (path.endsWith('/exchange')) return json({ token: jwt() });
    if (path.endsWith('/context')) return json({ accounts: [], member: { role: 'member' }, selfLink: null });
    if (path.endsWith('/link/start')) return json({ challengeId: 'challenge-1', code: 'nonce-one', expiresAt: Date.now() + 600000, revision: 0 });
    return json({});
  };
  const dom = page('#x_code=link-start', true, router, { verifier: 'link-start-v' });
  await flush();
  const start = [...dom.window.document.querySelectorAll('#x-link button')].find(button => button.textContent.includes('開始'));
  assert.ok(start);
  start.click();
  await flush();
  const request = requests.find(item => item.path.endsWith('/link/start'));
  assert.ok(request);
  assert.equal(request.options.method, 'POST');
  assert.equal('body' in request.options, false);
  assert.match(request.options.headers.Authorization, /^Bearer /);
  assert.equal(request.options.headers['X-XAuth-Browser-Proof'], 'link-start-v');
  const linkText = dom.window.document.querySelector('#x-link').textContent;
  assert.match(linkText, /\/x-link code:nonce-one/);
  assert.equal(linkText.split('nonce-one').length - 1, 1);
  const sessionValues = Object.keys(dom.window.sessionStorage).map(key => [key, dom.window.sessionStorage.getItem(key)]);
  assert.equal(sessionValues.some(([key, value]) => key.includes('link') || value.includes('nonce-one')), false);
  assert.equal(dom.window.localStorage.getItem('x-link-challenge'), null);
});

test('issued Discord link status cannot finalize', async () => {
  const requests = [];
  const router = (url, options = {}) => {
    const path = String(url); requests.push({ path, options });
    if (path.endsWith('/exchange')) return json({ token: jwt() });
    if (path.endsWith('/context')) return json({ accounts: [], member: { role: 'member' }, selfLink: null });
    if (path.endsWith('/link/start')) return json({ challengeId: 'challenge-issued', code: 'nonce-issued', expiresAt: Date.now() + 600000, revision: 0 });
    if (path.includes('/link/status')) return json({ status: 'issued', revision: 0 });
    return json({});
  };
  const dom = page('#x_code=link-issued', true, router, { verifier: 'link-issued-v' });
  await flush();
  const start = [...dom.window.document.querySelectorAll('#x-link button')].find(button => button.textContent.includes('開始'));
  assert.ok(start); start.click(); await flush();
  const status = [...dom.window.document.querySelectorAll('#x-link button')].find(button => button.textContent === '状態を確認');
  assert.ok(status); status.click(); await flush();
  assert.equal(dom.window.document.querySelector('#x-link [name="discordConfirmed"]'), null);
  assert.equal(requests.some(item => item.path.endsWith('/link/finalize')), false);
});

test('confirmed Discord link hides code and finalizes only after explicit checkbox', async () => {
  const requests = [];
  const router = (url, options = {}) => {
    const path = String(url); requests.push({ path, options });
    if (path.endsWith('/exchange')) return json({ token: jwt() });
    if (path.endsWith('/context')) return json({ accounts: [], member: { role: 'member' }, selfLink: null });
    if (path.endsWith('/link/start')) return json({ challengeId: 'challenge-confirm', code: 'nonce-confirm', expiresAt: Date.now() + 600000, revision: 0 });
    if (path.includes('/link/status')) return json({ status: 'discord_confirmed', revision: 1, discordDisplay: 'Alice#1', discordUserId: 'discord-1' });
    if (path.endsWith('/link/finalize')) return json({ status: 'active', discordUserId: 'discord-1', revision: 1 });
    return json({});
  };
  const dom = page('#x_code=link-confirm', true, router, { verifier: 'link-confirm-v' });
  await flush();
  const start = [...dom.window.document.querySelectorAll('#x-link button')].find(button => button.textContent.includes('開始'));
  assert.ok(start); start.click(); await flush();
  const status = [...dom.window.document.querySelectorAll('#x-link button')].find(button => button.textContent === '状態を確認');
  assert.ok(status); status.click(); await flush();
  const linkBox = dom.window.document.querySelector('#x-link');
  assert.doesNotMatch(linkBox.textContent, /nonce-confirm/);
  assert.match(linkBox.textContent, /Alice#1/);
  const checkbox = linkBox.querySelector('[name="discordConfirmed"]');
  const finalize = [...linkBox.querySelectorAll('button')].find(button => button.textContent.includes('確定'));
  assert.ok(checkbox); assert.ok(finalize); assert.equal(finalize.disabled, true);
  checkbox.checked = true; checkbox.dispatchEvent(new dom.window.Event('change', { bubbles: true }));
  assert.equal(finalize.disabled, false);
  finalize.click(); await flush();
  const request = requests.find(item => item.path.endsWith('/link/finalize'));
  assert.ok(request);
  const body = JSON.parse(request.options.body);
  assert.equal(body.challengeId, 'challenge-confirm');
  assert.equal(body.expectedRevision, 1);
  assert.equal(body.confirm, true);
  assert.equal('expectedLinkRevision' in body, false);
  assert.match(body.idempotencyKey, /^[a-f0-9]+$/);
});

test('relink finalize includes current selfLink revision', async () => {
  const requests = [];
  const router = (url, options = {}) => {
    const path = String(url); requests.push({ path, options });
    if (path.endsWith('/exchange')) return json({ token: jwt() });
    if (path.endsWith('/context')) return json({ accounts: [], member: { role: 'member' }, selfLink: { status: 'active', revision: 7, discordUserId: 'old-discord' } });
    if (path.endsWith('/link/start')) return json({ challengeId: 'challenge-relink', code: 'nonce-relink', expiresAt: Date.now() + 600000, revision: 0 });
    if (path.includes('/link/status')) return json({ status: 'discord_confirmed', revision: 1, discordDisplay: 'New#2', discordUserId: 'new-discord' });
    if (path.endsWith('/link/finalize')) return json({ status: 'active', discordUserId: 'new-discord', revision: 8 });
    return json({});
  };
  const dom = page('#x_code=link-relink', true, router, { verifier: 'link-relink-v' });
  await flush();
  const start = [...dom.window.document.querySelectorAll('#x-link button')].find(button => button.textContent.includes('再連携'));
  assert.ok(start); start.click(); await flush();
  const status = [...dom.window.document.querySelectorAll('#x-link button')].find(button => button.textContent === '状態を確認');
  assert.ok(status); status.click(); await flush();
  const checkbox = dom.window.document.querySelector('#x-link [name="discordConfirmed"]');
  assert.ok(checkbox); checkbox.checked = true; checkbox.dispatchEvent(new dom.window.Event('change', { bubbles: true }));
  const finalize = [...dom.window.document.querySelectorAll('#x-link button')].find(button => button.textContent.includes('確定'));
  assert.ok(finalize); finalize.click(); await flush();
  const request = requests.find(item => item.path.endsWith('/link/finalize'));
  assert.ok(request);
  assert.equal(JSON.parse(request.options.body).expectedLinkRevision, 7);
});

test('finalize 409 preserves confirmed metadata, retry key, and blocks duplicate write', async () => {
  const requests = [];
  const router = (url, options = {}) => {
    const path = String(url); requests.push({ path, options });
    if (path.endsWith('/exchange')) return json({ token: jwt() });
    if (path.endsWith('/context')) return json({ accounts: [], member: { role: 'member' }, selfLink: null });
    if (path.endsWith('/link/start')) return json({ challengeId: 'challenge-409', code: 'nonce-409', expiresAt: Date.now() + 600000, revision: 0 });
    if (path.includes('/link/status')) return json({ status: 'discord_confirmed', revision: 1, discordDisplay: 'Retry#3', discordUserId: 'retry-discord' });
    if (path.endsWith('/link/finalize')) return json({ error: { message: 'link conflict' } }, 409);
    return json({});
  };
  const dom = page('#x_code=link-409', true, router, { verifier: 'link-409-v' });
  await flush();
  const start = [...dom.window.document.querySelectorAll('#x-link button')].find(button => button.textContent.includes('開始'));
  assert.ok(start); start.click(); await flush();
  const status = [...dom.window.document.querySelectorAll('#x-link button')].find(button => button.textContent === '状態を確認');
  assert.ok(status); status.click(); await flush();
  const checkbox = dom.window.document.querySelector('#x-link [name="discordConfirmed"]');
  assert.ok(checkbox); checkbox.checked = true; checkbox.dispatchEvent(new dom.window.Event('change', { bubbles: true }));
  const finalize = [...dom.window.document.querySelectorAll('#x-link button')].find(button => button.textContent.includes('確定'));
  assert.ok(finalize); finalize.click(); await flush();
  assert.match(dom.window.document.querySelector('#x-link').textContent, /Retry#3|状態を再確認/);
  assert.doesNotMatch(dom.window.document.querySelector('#x-link').textContent, /nonce-409/);
  finalize.click(); finalize.click(); await flush();
  const writes = requests.filter(item => item.path.endsWith('/link/finalize'));
  assert.equal(writes.length, 2);
  assert.equal(JSON.parse(writes[0].options.body).idempotencyKey, JSON.parse(writes[1].options.body).idempotencyKey);
  assert.equal(dom.window.document.querySelector('#x-link [name="discordConfirmed"]').checked, true);
});

test('logout invalidates delayed link status without restoring challenge data', async () => {
  const pendingStatus = deferred();
  const requests = [];
  const router = (url, options = {}) => {
    const path = String(url); requests.push({ path, options });
    if (path.endsWith('/exchange')) return json({ token: jwt() });
    if (path.endsWith('/context')) return json({ accounts: [], member: { role: 'member' }, selfLink: null });
    if (path.endsWith('/link/start')) return json({ challengeId: 'challenge-logout', code: 'nonce-logout', expiresAt: Date.now() + 600000, revision: 0 });
    if (path.includes('/link/status')) return pendingStatus.promise;
    return json({});
  };
  const dom = page('#x_code=link-logout', true, router, { verifier: 'link-logout-v' });
  await flush();
  const start = [...dom.window.document.querySelectorAll('#x-link button')].find(button => button.textContent.includes('開始'));
  assert.ok(start); start.click(); await flush();
  const status = [...dom.window.document.querySelectorAll('#x-link button')].find(button => button.textContent === '状態を確認');
  assert.ok(status); status.click();
  dom.window.HachiXAffiliate.logout();
  pendingStatus.resolve(json({ status: 'discord_confirmed', revision: 1, discordDisplay: 'Late#4', discordUserId: 'late' }));
  await flush();
  assert.match(dom.window.document.getElementById('page-x-affiliate').textContent, /サイトへ再ログイン/);
  assert.doesNotMatch(dom.window.document.getElementById('page-x-affiliate').textContent, /nonce-logout|Late#4/);
});

test('logout invalidates delayed finalize without clearing the new login state or fetching context', async () => {
  const pendingFinalize = deferred();
  const requests = [];
  let contextReads = 0;
  const router = (url, options = {}) => {
    const path = String(url); requests.push({ path, options });
    if (path.endsWith('/exchange')) return json({ token: jwt() });
    if (path.endsWith('/context')) {
      contextReads += 1;
      return json({ accounts: [], member: { role: 'member' }, selfLink: null });
    }
    if (path.endsWith('/link/start')) return json({ challengeId: 'challenge-finalize-logout', code: 'nonce-finalize-logout', expiresAt: Date.now() + 600000, revision: 0 });
    if (path.includes('/link/status')) return json({ status: 'discord_confirmed', revision: 1, discordDisplay: 'Late#5', discordUserId: 'late-finalize' });
    if (path.endsWith('/link/finalize')) return pendingFinalize.promise;
    return json({});
  };
  const dom = page('#x_code=link-finalize-logout', true, router, { verifier: 'link-finalize-logout-v' });
  await flush();
  const start = [...dom.window.document.querySelectorAll('#x-link button')].find(button => button.textContent.includes('開始'));
  assert.ok(start); start.click(); await flush();
  const status = [...dom.window.document.querySelectorAll('#x-link button')].find(button => button.textContent === '状態を確認');
  assert.ok(status); status.click(); await flush();
  const checkbox = dom.window.document.querySelector('#x-link [name="discordConfirmed"]');
  assert.ok(checkbox); checkbox.checked = true; checkbox.dispatchEvent(new dom.window.Event('change', { bubbles: true }));
  const finalize = [...dom.window.document.querySelectorAll('#x-link button')].find(button => button.textContent.includes('確定'));
  assert.ok(finalize); finalize.click(); await flush();
  assert.equal(requests.filter(item => item.path.endsWith('/link/finalize')).length, 1);
  const contextBeforeResolve = contextReads;
  dom.window.HachiXAffiliate.logout();
  pendingFinalize.resolve(json({ status: 'active', discordUserId: 'late-finalize', revision: 2 }));
  await flush();
  assert.match(dom.window.document.getElementById('page-x-affiliate').textContent, /サイトへ再ログイン/);
  assert.doesNotMatch(dom.window.document.getElementById('page-x-affiliate').textContent, /Late#5|late-finalize|nonce-finalize-logout/);
  assert.equal(contextReads, contextBeforeResolve);
});

test('detached finalize form ignores a late success without reloading context', async () => {
  const pendingFinalize = deferred();
  const requests = [];
  let contextReads = 0;
  const router = (url, options = {}) => {
    const path = String(url); requests.push({ path, options });
    if (path.endsWith('/exchange')) return json({ token: jwt() });
    if (path.endsWith('/context')) {
      contextReads += 1;
      return json({ accounts: [], member: { role: 'member' }, selfLink: null });
    }
    if (path.endsWith('/link/start')) return json({ challengeId: 'challenge-finalize-detached', code: 'nonce-finalize-detached', expiresAt: Date.now() + 600000, revision: 0 });
    if (path.includes('/link/status')) return json({ status: 'discord_confirmed', revision: 1, discordDisplay: 'Detached#6', discordUserId: 'detached-finalize' });
    if (path.endsWith('/link/finalize')) return pendingFinalize.promise;
    return json({});
  };
  const dom = page('#x_code=link-finalize-detached', true, router, { verifier: 'link-finalize-detached-v' });
  await flush();
  const start = [...dom.window.document.querySelectorAll('#x-link button')].find(button => button.textContent.includes('開始'));
  assert.ok(start); start.click(); await flush();
  const status = [...dom.window.document.querySelectorAll('#x-link button')].find(button => button.textContent === '状態を確認');
  assert.ok(status); status.click(); await flush();
  const checkbox = dom.window.document.querySelector('#x-link [name="discordConfirmed"]');
  assert.ok(checkbox); checkbox.checked = true; checkbox.dispatchEvent(new dom.window.Event('change', { bubbles: true }));
  const finalize = [...dom.window.document.querySelectorAll('#x-link button')].find(button => button.textContent.includes('確定'));
  assert.ok(finalize); finalize.click(); await flush();
  assert.equal(requests.filter(item => item.path.endsWith('/link/finalize')).length, 1);
  const contextBeforeResolve = contextReads;
  const oldLinkBox = dom.window.document.getElementById('x-link');
  oldLinkBox.replaceChildren();
  assert.equal(finalize.isConnected, false);
  pendingFinalize.resolve(json({ status: 'active', discordUserId: 'detached-finalize', revision: 2 }));
  await flush();
  assert.equal(contextReads, contextBeforeResolve);
  assert.equal(requests.filter(item => item.path.endsWith('/link/start')).length, 1);
  const newCheckbox = oldLinkBox.querySelector('[name="discordConfirmed"]');
  const newFinalize = [...oldLinkBox.querySelectorAll('button')].find(button => button.textContent.includes('確定'));
  assert.ok(newCheckbox); assert.ok(newFinalize);
  assert.match(oldLinkBox.textContent, /Detached#6/);
  assert.equal(newCheckbox.checked, true);
  assert.equal(newFinalize.disabled, false);
  newCheckbox.checked = false; newCheckbox.dispatchEvent(new dom.window.Event('change', { bubbles: true }));
  assert.equal(newFinalize.disabled, true);
  newCheckbox.checked = true; newCheckbox.dispatchEvent(new dom.window.Event('change', { bubbles: true }));
  assert.equal(newFinalize.disabled, false);
});

test('new link start replaces old challenge and expired challenge disables operations', async () => {
  let starts = 0;
  const requests = [];
  const router = (url, options = {}) => {
    const path = String(url); requests.push({ path, options });
    if (path.endsWith('/exchange')) return json({ token: jwt() });
    if (path.endsWith('/context')) return json({ accounts: [], member: { role: 'member' }, selfLink: null });
    if (path.endsWith('/link/start')) {
      starts += 1;
      return json({ challengeId: `challenge-${starts}`, code: starts === 1 ? 'old-code' : 'expired-code', expiresAt: starts === 1 ? Date.now() + 600000 : Date.now() - 1, revision: 0 });
    }
    return json({});
  };
  const dom = page('#x_code=link-restart', true, router, { verifier: 'link-restart-v' });
  await flush();
  let start = [...dom.window.document.querySelectorAll('#x-link button')].find(button => button.textContent.includes('開始'));
  assert.ok(start); start.click(); await flush();
  assert.match(dom.window.document.querySelector('#x-link').textContent, /old-code/);
  const restart = [...dom.window.document.querySelectorAll('#x-link button')].find(button => button.textContent === '再開始');
  assert.ok(restart); restart.click(); await flush();
  assert.doesNotMatch(dom.window.document.querySelector('#x-link').textContent, /old-code/);
  assert.match(dom.window.document.querySelector('#x-link').textContent, /期限が切れ/);
  assert.equal([...dom.window.document.querySelectorAll('#x-link button')].some(button => button.textContent === '状態を確認'), false);
  assert.equal(requests.filter(item => item.path.includes('/link/status')).length, 0);
});

test('dirty settings keeps form revision and tag settingsRevision snapshot', async () => {
  const requests = [];
  let settingsReads = 0;
  let tagReads = 0;
  const router = (url, options = {}) => {
    const path = String(url); requests.push({ path, options });
    if (path.endsWith('/exchange')) return json({ token: jwt() });
    if (path.endsWith('/context')) return json({ accounts: [{ accountId: 'A', label: 'A', revision: 1, market: 'JP' }], member: { role: 'admin' } });
    if (path.includes('/settings') && options.method === 'PATCH') return json({ error: { message: 'conflict' } }, 409);
    if (path.includes('/settings')) { settingsReads += 1; return json({ settings: { accountId: 'A', revision: settingsReads === 1 ? 2 : 3, profile: { tone: settingsReads === 1 ? 'server' : 'other-change' }, templateRefs: [] } }); }
    if (path.includes('/tags') && options.method === 'PATCH') return json({ tagId: 't', revision: 2 });
    if (path.includes('/tags')) { tagReads += 1; return json({ accountId: 'A', settingsRevision: tagReads === 1 ? 2 : 3, tags: [{ tagId: 't', name: 'tag', enabled: true, default: false, revision: 1 }] }); }
    return json({});
  };
  const dom = page('#x_code=dirty-revision', true, router, { verifier: 'dirty-revision-v' });
  await flush(); await selectFirstAccount(dom);
  const settings = dom.window.document.querySelector('#x-settings form');
  const tags = dom.window.document.querySelector('#x-tags form');
  settings.querySelector('[name="tone"]').value = 'local';
  settings.querySelector('[name="tone"]').dispatchEvent(new dom.window.Event('input', { bubbles: true }));
  tags.querySelector('[name="value"]').value = 'secret';
  tags.querySelector('button').click();
  await flush();
  settings.querySelector('button').click();
  await flush();
  const patch = requests.find(r => r.path.endsWith('/settings') && r.options.method === 'PATCH');
  const tagPatch = requests.find(r => r.path.includes('/tags/t') && r.options.method === 'PATCH');
  assert.equal(JSON.parse(patch.options.body).expectedRevision, 2);
  assert.equal(JSON.parse(tagPatch.options.body).expectedSettingsRevision, 2);
  assert.equal(settings.querySelector('[name="tone"]').value, 'local');
});

test('product import sends at most the entered rows, shows partial results, and retries only failed rows', async () => {
  const requests = [];
  const importResult = { importId: 'import-1', revision: 0, status: 'partial_success', rows: [
    { row: 1, status: 'needs_completion', productId: 'JP-B012345678', errorCode: 'PRODUCT_ADAPTER_NOT_CONFIGURED' },
    { row: 2, status: 'failed', productId: null, errorCode: 'URL_HOST_NOT_ALLOWED' },
  ] };
  const router = (url, options = {}) => {
    const path = String(url); requests.push({ path, options });
    if (path.endsWith('/exchange')) return json({ token: jwt() });
    if (path.endsWith('/context')) return json({ accounts: [{ accountId: 'A', label: 'A', market: 'JP' }], member: { role: 'admin' } });
    if (path.endsWith('/members')) return json({ members: [] });
    if (path.includes('/settings')) return json({ settings: { accountId: 'A', revision: 0, profile: {}, templateRefs: [] } });
    if (path.includes('/tags')) return json({ tags: [] });
    if (path.includes('/products?')) return json({ products: [] });
    if (path.endsWith('/imports') && options.method === 'POST') return json(importResult);
    if (path.endsWith('/imports/import-1/retry')) return json({ importId: 'import-1', acceptedRows: [1], skippedRows: [2] });
    if (path.endsWith('/imports/import-1')) return json({ ...importResult, revision: 1 });
    return json({});
  };
  const dom = page('#x_code=products-import', true, router, { verifier: 'products-import-v' });
  await flush(); await selectFirstAccount(dom);
  const form = dom.window.document.querySelector('#x-products .x-product-import');
  assert.ok(form);
  form.querySelector('textarea').value = 'https://www.amazon.co.jp/dp/B012345678\nhttps://evil.example/item';
  form.querySelector('button').click(); await flush(); await flush();
  const create = requests.find(request => request.path.endsWith('/imports') && request.options.method === 'POST');
  const body = JSON.parse(create.options.body);
  assert.equal(body.accountId, 'A');
  assert.equal(body.urls.length, 2);
  assert.match(body.clientRequestId, /^[a-f0-9]{64}$/);
  assert.match(dom.window.document.querySelector('#x-products').textContent, /1行目 · needs_completion/);
  const retry = [...dom.window.document.querySelectorAll('#x-products button')].find(button => button.textContent === '失敗・不足行を再試行');
  assert.ok(retry); retry.click(); await flush();
  const retryRequest = requests.find(request => request.path.endsWith('/imports/import-1/retry'));
  assert.deepEqual(JSON.parse(retryRequest.options.body), { rowIds: [1, 2], expectedRevision: 0 });
});

test('product cards link to the canonical URL and product picker explains IDs', async () => {
  const product = { productId: 'JP-B012345678', asin: 'B012345678', name: '卓上ライト', canonicalUrl: 'https://www.amazon.co.jp/dp/B012345678', catalogStatus: 'available', revision: 2, features: ['角度調整可能'], tags: ['デスク'] };
  const router = (url) => {
    const path = String(url);
    if (path.endsWith('/exchange')) return json({ token: jwt() });
    if (path.endsWith('/context')) return json({ accounts: [{ accountId: 'a1', label: 'A', market: 'JP' }], member: { role: 'admin' } });
    if (path.endsWith('/members')) return json({ members: [] });
    if (path.includes('/settings')) return json({ settings: { accountId: 'a1', revision: 0, profile: {}, templateRefs: [] } });
    if (path.includes('/products?')) return json({ products: [{ product, accountProduct: { accountId: 'a1', productId: product.productId, revision: 1, enabled: true, scheduleEnabled: false, operatorNote: '' }, readiness: { ready: true, missing: [] } }] });
    if (path.includes('/tags')) return json({ tags: [] });
    if (path.includes('/skills')) return json({ skills: [], candidates: [] });
    if (path.includes('/drafts?')) return json({ drafts: [] });
    return json({});
  };
  const dom = page('#x_code=product-link', true, router, { verifier: 'product-link-v' });
  await flush();
  const link = dom.window.document.querySelector('.x-product-link');
  assert.equal(link.href, product.canonicalUrl);
  assert.equal(link.target, '_blank');
  assert.match(link.rel, /noopener/);
  const picker = dom.window.document.querySelector('#x-drafts [name="productPicker"]');
  assert.ok(picker);
  assert.match(picker.options[0].textContent, /卓上ライト/);
  assert.match(picker.options[0].textContent, /B012345678/);
  assert.match(picker.options[0].textContent, /JP-B012345678/);
  picker.options[0].selected = true;
  picker.dispatchEvent(new dom.window.Event('change', { bubbles: true }));
  assert.deepEqual([...picker.selectedOptions].map(option => option.value), ['JP-B012345678']);
});

test('CSV product import accepts ASIN, manual facts, source and product tags', async () => {
  const requests = [];
  const product = { productId: 'JP-B012345678', asin: 'B012345678', name: '', canonicalUrl: 'https://www.amazon.co.jp/dp/B012345678', catalogStatus: 'input_pending', revision: 0, features: [], tags: [] };
  const router = (url, options = {}) => {
    const path = String(url); requests.push({ path, options });
    if (path.endsWith('/exchange')) return json({ token: jwt() });
    if (path.endsWith('/context')) return json({ accounts: [{ accountId: 'a1', label: 'A', market: 'JP' }], member: { role: 'member' } });
    if (path.endsWith('/product-genres')) return json(productGenreFixture());
    if (path.includes('/settings')) return json({ settings: { accountId: 'a1', revision: 0, profile: {}, templateRefs: [] } });
    if (path.includes('/products?')) return json({ products: [{ product, accountProduct: { accountId: 'a1', productId: product.productId, revision: 0, enabled: true, scheduleEnabled: false, operatorNote: '' }, readiness: { missing: ['name', 'features', 'source'] } }] });
    if (path.endsWith('/imports') && options.method === 'POST') return json({ importId: 'i1', status: 'needs_completion', revision: 0, rows: [{ row: 1, status: 'needs_completion', productId: product.productId }] });
    if (path.endsWith('/products/JP-B012345678') && options.method === 'PATCH') return json({ product: { ...product, revision: 1 } });
    return json({});
  };
  const dom = page('#x_code=product-csv', true, router, { verifier: 'product-csv-v' });
  await flush();
  const file = { text: async () => 'asin,name,features,source,tags\nB012345678,卓上ライト,角度調整可能|高さ調整,商品ページで確認,デスク|照明' };
  const input = dom.window.document.querySelector('.x-product-csv-import input[type="file"]');
  Object.defineProperty(input, 'files', { configurable: true, value: [file] });
  dom.window.document.querySelector('.x-product-csv-import button').click();
  await flush();
  const imported = requests.find(request => request.path.endsWith('/imports') && request.options.method === 'POST');
  assert.ok(imported);
  assert.deepEqual(JSON.parse(imported.options.body).urls, ['https://www.amazon.co.jp/dp/B012345678']);
  const patch = requests.find(request => request.path.endsWith('/products/JP-B012345678') && request.options.method === 'PATCH');
  assert.ok(patch);
  const body = JSON.parse(patch.options.body);
  assert.deepEqual(body.fields.tags, ['デスク', '照明']);
  assert.deepEqual(body.fields.features, ['角度調整可能', '高さ調整']);
  assert.equal(Object.hasOwn(body.fields, 'category'), false, 'omitting the optional genre column leaves the category unchanged');
  assert.equal(body.sourceNote, '商品ページで確認');
});

test('CSV category is optional, valid values are patched, and invalid values stop before URL registration', async () => {
  const validRequests = [];
  const product = { productId: 'JP-B012345678', asin: 'B012345678', name: '', canonicalUrl: 'https://www.amazon.co.jp/dp/B012345678', catalogStatus: 'input_pending', revision: 0, features: [], tags: [] };
  const validRouter = (url, options = {}) => {
    const path = String(url); validRequests.push({ path, options });
    if (path.endsWith('/exchange')) return json({ token: jwt() });
    if (path.endsWith('/context')) return json({ workspace: { workspaceId: 'w1' }, accounts: [{ accountId: 'a1', label: 'A' }], member: { role: 'member' } });
    if (path.endsWith('/product-genres')) return json(productGenreFixture());
    if (path.includes('/settings')) return json({ settings: { revision: 0, profile: {}, templateRefs: [] } });
    if (path.includes('/products?')) return json({ products: [{ product, accountProduct: { accountId: 'a1', productId: product.productId, revision: 0, enabled: true }, readiness: { missing: [] } }] });
    if (path.endsWith('/imports') && options.method === 'POST') return json({ importId: 'i1', rows: [{ row: 1, productId: product.productId }] });
    if (path.endsWith('/products/JP-B012345678') && options.method === 'PATCH') return json({ product: { ...product, revision: 1 } });
    return json({});
  };
  const valid = page('#x_code=csv-valid-genre', true, validRouter, { verifier: 'csv-valid-genre-v' });
  await flush(); await selectFirstAccount(valid); await flush();
  const validInput = valid.window.document.querySelector('.x-product-csv-import input[type="file"]');
  Object.defineProperty(validInput, 'files', { configurable: true, value: [{ text: async () => 'asin,商品ジャンル,source\nB012345678,家電,商品ページで分類を確認' }] });
  valid.window.document.querySelector('.x-product-csv-import button').click(); await flush(); await flush();
  const validPatch = validRequests.find(request => request.path.endsWith('/products/JP-B012345678') && request.options.method === 'PATCH');
  assert.ok(validPatch);
  assert.equal(JSON.parse(validPatch.options.body).fields.category, '家電');

  const invalidRequests = [];
  const invalidRouter = (url, options = {}) => {
    const path = String(url); invalidRequests.push({ path, options });
    if (path.endsWith('/exchange')) return json({ token: jwt() });
    if (path.endsWith('/context')) return json({ workspace: { workspaceId: 'w1' }, accounts: [{ accountId: 'a1', label: 'A' }], member: { role: 'member' } });
    if (path.endsWith('/product-genres')) return json(productGenreFixture());
    if (path.includes('/settings')) return json({ settings: { revision: 0, profile: {}, templateRefs: [] } });
    if (path.includes('/products?')) return json({ products: [] });
    return json({});
  };
  const invalid = page('#x_code=csv-invalid-genre', true, invalidRouter, { verifier: 'csv-invalid-genre-v' });
  await flush(); await selectFirstAccount(invalid); await flush();
  const invalidInput = invalid.window.document.querySelector('.x-product-csv-import input[type="file"]');
  Object.defineProperty(invalidInput, 'files', { configurable: true, value: [{ text: async () => 'asin,category,source\nB012345678,PC周辺機器,商品ページで確認' }] });
  invalid.window.document.querySelector('.x-product-csv-import button').click(); await flush();
  assert.match(invalid.window.document.querySelector('.x-product-csv-import').textContent, /2行目: 商品ジャンル「PC周辺機器」/);
  assert.equal(invalidRequests.some(request => request.path.endsWith('/imports') && request.options.method === 'POST'), false, 'invalid genres are rejected before any URL import');
});

test('CSV category validation waits for an in-flight genre master request', async () => {
  const requests = [];
  let resolveGenres;
  const genreMaster = new Promise(resolve => { resolveGenres = resolve; });
  const product = { productId: 'JP-B012345678', asin: 'B012345678', name: '', canonicalUrl: 'https://www.amazon.co.jp/dp/B012345678', catalogStatus: 'input_pending', revision: 0, features: [], tags: [] };
  const router = (url, options = {}) => {
    const path = String(url); requests.push({ path, options });
    if (path.endsWith('/exchange')) return json({ token: jwt() });
    if (path.endsWith('/context')) return json({ workspace: { workspaceId: 'w1' }, accounts: [{ accountId: 'a1', label: 'A' }], member: { role: 'member' } });
    if (path.endsWith('/product-genres')) return genreMaster;
    if (path.includes('/settings')) return json({ settings: { revision: 0, profile: {}, templateRefs: [] } });
    if (path.includes('/products?')) return json({ products: [{ product, accountProduct: { accountId: 'a1', productId: product.productId, revision: 0, enabled: true }, readiness: { missing: [] } }] });
    if (path.endsWith('/imports') && options.method === 'POST') return json({ importId: 'i1', rows: [{ row: 1, productId: product.productId }] });
    if (path.endsWith('/products/JP-B012345678') && options.method === 'PATCH') return json({ product: { ...product, revision: 1 } });
    return json({});
  };
  const dom = page('#x_code=csv-genre-master-race', true, router, { verifier: 'csv-genre-master-race-v' });
  await flush(); await selectFirstAccount(dom); await flush();
  assert.ok(requests.some(request => request.path.endsWith('/product-genres')));
  const input = dom.window.document.querySelector('.x-product-csv-import input[type="file"]');
  Object.defineProperty(input, 'files', { configurable: true, value: [{ text: async () => 'asin,category,source\nB012345678,家電,商品ページで分類を確認' }] });
  dom.window.document.querySelector('.x-product-csv-import button').click();
  await flush();
  assert.equal(requests.some(request => request.path.endsWith('/imports') && request.options.method === 'POST'), false, 'CSV waits instead of validating against an empty, still-loading master');
  resolveGenres(json(productGenreFixture()));
  await flush(); await flush(); await flush();
  const imported = requests.find(request => request.path.endsWith('/imports') && request.options.method === 'POST');
  assert.ok(imported, 'the valid category is imported after the master finishes loading');
  const patch = requests.find(request => request.path.endsWith('/products/JP-B012345678') && request.options.method === 'PATCH');
  assert.ok(patch);
  assert.equal(JSON.parse(patch.options.body).fields.category, '家電');
});

test('shared genre master completion rerenders the current account editor after switching accounts', async () => {
  const requests = [];
  const pendingGenres = deferred();
  const products = { A: workspaceProductFixture('product-A', 'A'), B: workspaceProductFixture('product-B', 'B') };
  products.A.product.category = '食品'; products.B.product.category = '文具';
  const router = (url, options = {}) => {
    const path = String(url); requests.push({ path, options });
    if (path.endsWith('/exchange')) return json({ token: jwt() });
    if (path.endsWith('/context')) return json({ workspace: { workspaceId: 'w1' }, accounts: [{ accountId: 'A', label: 'A' }, { accountId: 'B', label: 'B' }], member: { role: 'member' } });
    if (path.endsWith('/product-genres')) return pendingGenres.promise;
    if (path.includes('/settings')) return json({ settings: { revision: 0, profile: {}, templateRefs: [] } });
    if (path.includes('/products?')) { const accountId = new URL(path, 'https://x').searchParams.get('accountId'); return json({ products: [products[accountId]] }); }
    if (path.includes('/drafts?')) return json({ drafts: [] });
    return json({});
  };
  const dom = page('#x_code=genre-switch-race', true, router, { verifier: 'genre-switch-race-v' });
  await flush();
  const accounts = dom.window.document.querySelectorAll('#x-accounts .x-row button');
  accounts[0].click(); await flush();
  assert.equal(dom.window.document.querySelector('#x-product-detail [name="category"]').disabled, true);
  accounts[1].click(); await flush();
  const before = dom.window.document.querySelector('#x-product-detail [name="category"]');
  assert.equal(before.value, '文具');
  assert.equal(before.disabled, true);
  pendingGenres.resolve(json(productGenreFixture()));
  await flush(); await flush();
  const after = dom.window.document.querySelector('#x-product-detail [name="category"]');
  assert.equal(after.value, '文具');
  assert.equal(after.disabled, false, 'the B-scope waiter rerenders its editor after the shared request completes');
  assert.equal(requests.filter(request => request.path.endsWith('/product-genres')).length, 1);
});

test('CSV category wait abandoned after account switch sends no old-scope writes', async () => {
  const requests = [];
  const pendingGenres = deferred();
  const products = { A: workspaceProductFixture('product-A', 'A'), B: workspaceProductFixture('product-B', 'B') };
  const router = (url, options = {}) => {
    const path = String(url); requests.push({ path, options });
    if (path.endsWith('/exchange')) return json({ token: jwt() });
    if (path.endsWith('/context')) return json({ workspace: { workspaceId: 'w1' }, accounts: [{ accountId: 'A', label: 'A' }, { accountId: 'B', label: 'B' }], member: { role: 'member' } });
    if (path.endsWith('/product-genres')) return pendingGenres.promise;
    if (path.includes('/settings')) return json({ settings: { revision: 0, profile: {}, templateRefs: [] } });
    if (path.includes('/products?')) { const accountId = new URL(path, 'https://x').searchParams.get('accountId'); return json({ products: [products[accountId]] }); }
    if (path.includes('/drafts?')) return json({ drafts: [] });
    if (path.endsWith('/imports') && options.method === 'POST') return json({ importId: 'i1', rows: [{ row: 1, productId: products.A.product.productId }] });
    return json({});
  };
  const dom = page('#x_code=csv-account-race', true, router, { verifier: 'csv-account-race-v' });
  await flush();
  const accounts = dom.window.document.querySelectorAll('#x-accounts .x-row button');
  accounts[0].click(); await flush();
  const form = dom.window.document.querySelector('.x-product-csv-import');
  const input = form.querySelector('input[type="file"]');
  Object.defineProperty(input, 'files', { configurable: true, value: [{ text: async () => 'asin,category,source\nB012345678,家電,商品ページで確認' }] });
  form.querySelector('button').click(); await flush();
  assert.equal(requests.some(request => request.path.endsWith('/imports') && request.options.method === 'POST'), false);
  accounts[1].click(); await flush();
  pendingGenres.resolve(json(productGenreFixture()));
  await flush(); await flush();
  assert.equal(requests.some(request => request.path.endsWith('/imports') && request.options.method === 'POST'), false, 'A import is stopped after the CSV form leaves the active account scope');
  assert.equal(requests.some(request => request.path.includes('/products/') && request.options.method === 'PATCH'), false, 'no product patch is sent for the detached A form');
});

test('product genre master failure preserves legacy value and allows other product edits', async () => {
  const requests = [];
  const item = { product: { productId: 'JP-B012345678', asin: 'B012345678', name: '取得名', category: '旧ジャンル', features: ['特徴'], catalogStatus: 'available', revision: 2 }, accountProduct: { accountId: 'a1', productId: 'JP-B012345678', revision: 3, enabled: true }, readiness: { ready: true, missing: [] } };
  const router = (url, options = {}) => {
    const path = String(url); requests.push({ path, options });
    if (path.endsWith('/exchange')) return json({ token: jwt() });
    if (path.endsWith('/context')) return json({ workspace: { workspaceId: 'w1' }, accounts: [{ accountId: 'a1', label: 'A' }], member: { role: 'member' } });
    if (path.endsWith('/product-genres')) return json({ error: { message: 'unavailable' } }, 503);
    if (path.includes('/settings')) return json({ settings: { revision: 0, profile: {}, templateRefs: [] } });
    if (path.includes('/products?')) return json({ products: [item] });
    if (path.endsWith('/products/JP-B012345678') && options.method === 'PATCH') return json({ ok: true });
    return json({});
  };
  const dom = page('#x_code=genre-master-failed', true, router, { verifier: 'genre-master-failed-v' });
  await flush(); await selectFirstAccount(dom); await flush();
  const form = dom.window.document.querySelector('#x-product-detail form');
  assert.equal(form.elements.category.value, '旧ジャンル');
  assert.equal(form.elements.category.disabled, true);
  assert.match(form.textContent, /現在の値と他の入力は保持されます/);
  form.elements.name.value = '手修正名'; form.elements.name.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
  form.elements.sourceNote.value = '確認元'; form.elements.sourceNote.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
  form.querySelector('button').click(); await flush();
  const patch = requests.find(request => request.path.endsWith('/products/JP-B012345678') && request.options.method === 'PATCH');
  assert.ok(patch);
  assert.deepEqual(JSON.parse(patch.options.body).fields, { name: '手修正名' });
});

test('disabled genre select stays disabled after another product field receives a 409', async () => {
  const item = { product: { productId: 'JP-B012345678', asin: 'B012345678', name: '取得名', category: '旧ジャンル', features: ['特徴'], catalogStatus: 'available', revision: 2 }, accountProduct: { accountId: 'a1', productId: 'JP-B012345678', revision: 3, enabled: true }, readiness: { ready: true, missing: [] } };
  const router = (url, options = {}) => {
    const path = String(url);
    if (path.endsWith('/exchange')) return json({ token: jwt() });
    if (path.endsWith('/context')) return json({ workspace: { workspaceId: 'w1' }, accounts: [{ accountId: 'a1', label: 'A' }], member: { role: 'member' } });
    if (path.endsWith('/product-genres')) return json({ error: { message: 'unavailable' } }, 503);
    if (path.includes('/settings')) return json({ settings: { revision: 0, profile: {}, templateRefs: [] } });
    if (path.includes('/products?')) return json({ products: [item] });
    if (path.endsWith('/products/JP-B012345678') && options.method === 'PATCH') return json({ error: { message: 'conflict' } }, 409);
    return json({});
  };
  const dom = page('#x_code=genre-disabled-conflict', true, router, { verifier: 'genre-disabled-conflict-v' });
  await flush(); await selectFirstAccount(dom); await flush();
  const form = dom.window.document.querySelector('#x-product-detail form');
  assert.equal(form.elements.category.disabled, true);
  form.elements.name.value = '手修正名'; form.elements.name.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
  form.elements.sourceNote.value = '確認元'; form.elements.sourceNote.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
  form.querySelector('button').click(); await flush();
  assert.match(form.textContent, /入力は保持しています/);
  assert.equal(form.elements.category.disabled, true, 'conflict restoration retains the select disabled state from before save');
});

test('product genre draft is scoped to its account when switching accounts', async () => {
  const products = { A: workspaceProductFixture('p-A', 'A'), B: workspaceProductFixture('p-B', 'B') };
  products.A.product.category = '食品'; products.B.product.category = '文具';
  const router = url => {
    const path = String(url);
    if (path.endsWith('/exchange')) return json({ token: jwt() });
    if (path.endsWith('/context')) return json({ workspace: { workspaceId: 'w1' }, accounts: [{ accountId: 'A', label: 'A' }, { accountId: 'B', label: 'B' }], member: { role: 'member' } });
    if (path.endsWith('/product-genres')) return json(productGenreFixture());
    const accountId = new URL(path, 'https://x').searchParams.get('accountId');
    if (path.includes('/settings')) return json({ settings: { revision: 0, profile: {}, templateRefs: [] } });
    if (path.includes('/products?')) return json({ products: [products[accountId]] });
    if (path.includes('/drafts?')) return json({ drafts: [] });
    return json({});
  };
  const dom = page('#x_code=genre-account-scope', true, router, { verifier: 'genre-account-scope-v' });
  await flush();
  const accounts = dom.window.document.querySelectorAll('#x-accounts .x-row button');
  accounts[0].click(); await flush();
  let category = dom.window.document.querySelector('#x-product-detail [name="category"]');
  category.value = 'キッチン'; category.dispatchEvent(new dom.window.Event('change', { bubbles: true }));
  accounts[1].click(); await flush();
  assert.equal(dom.window.document.querySelector('#x-product-detail [name="category"]').value, '文具');
  accounts[0].click(); await flush();
  category = dom.window.document.querySelector('#x-product-detail [name="category"]');
  assert.equal(category.value, 'キッチン');
});

test('product editor binds both revisions, sends only changed manual fields, and preserves input on conflict', async () => {
  const requests = [];
  const item = { product: { productId: 'JP-B012345678', asin: 'B012345678', name: '取得名', features: ['特徴A'], catalogStatus: 'available', revision: 4 }, accountProduct: { accountId: 'A', productId: 'JP-B012345678', enabled: true, operatorNote: '旧メモ', revision: 7 }, readiness: { missing: [], ready: true } };
  const router = (url, options = {}) => {
    const path = String(url); requests.push({ path, options });
    if (path.endsWith('/exchange')) return json({ token: jwt() });
    if (path.endsWith('/context')) return json({ workspace: { workspaceId: 'w1' }, accounts: [{ accountId: 'A', label: 'A', market: 'JP' }], member: { role: 'member' } });
    if (path.endsWith('/product-genres')) return json(productGenreFixture());
    if (path.includes('/settings')) return json({ settings: { accountId: 'A', revision: 0, profile: {}, templateRefs: [] } });
    if (path.includes('/tags')) return json({ tags: [] });
    if (path.includes('/products?')) return json({ products: [item] });
    if (path.includes('/products/JP-B012345678') && options.method === 'PATCH') return json({ error: { message: 'conflict' } }, 409);
    return json({});
  };
  const dom = page('#x_code=products-edit', true, router, { verifier: 'products-edit-v' });
  await flush(); await selectFirstAccount(dom);
  const form = dom.window.document.querySelector('#x-product-detail .x-product-editor');
  for (const [name, value] of Object.entries({ name: '手修正名', features: '特徴A\n特徴B', operatorNote: '新メモ', sourceNote: '独自資料で確認' })) {
    const input = form.querySelector(`[name="${name}"]`); input.value = value; input.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
  }
  form.elements.category.value = '文具'; form.elements.category.dispatchEvent(new dom.window.Event('change', { bubbles: true }));
  form.querySelector('button').click(); await flush();
  const patch = requests.find(request => request.path.includes('/products/JP-B012345678') && request.options.method === 'PATCH');
  const body = JSON.parse(patch.options.body);
  assert.equal(body.expectedRevision, 4);
  assert.equal(body.expectedAccountRevision, 7);
  assert.deepEqual(body.fields.features, ['特徴A', '特徴B']);
  assert.equal(body.fields.name, '手修正名');
  assert.equal(body.fields.category, '文具');
  assert.equal(body.sourceNote, '独自資料で確認');
  assert.equal(form.querySelector('[name="name"]').value, '手修正名');
  assert.equal(form.elements.category.value, '文具', 'a conflict keeps the selected genre in the product-scoped editor draft');
  assert.match(form.textContent, /入力は保持しています/);
  assert.equal([...dom.window.document.querySelectorAll('#x-products button')].some(button => button.textContent === 'アーカイブ'), false);
});

test('product-specific unsaved information survives switching to another product and back', async () => {
  const products = [workspaceProductFixture('p1', 'A'), workspaceProductFixture('p2', 'A')];
  const router = (url) => {
    const path = String(url);
    if (path.endsWith('/exchange')) return json({ token: jwt() });
    if (path.endsWith('/context')) return json({ accounts: [{ accountId: 'A', label: 'A' }], member: { role: 'member' } });
    if (path.includes('/settings')) return json({ settings: { revision: 0, profile: {}, templateRefs: [] } });
    if (path.includes('/products?')) return json({ products });
    if (path.includes('/drafts?')) return json({ drafts: [] });
    return json({});
  };
  const dom = page('#x_code=product-buffer', true, router, { verifier: 'product-buffer-v' }); await flush(); await selectFirstAccount(dom);
  const input = dom.window.document.querySelector('#x-product-detail [name="features"]'); input.value = '編集中のp1特徴'; input.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
  const rows = dom.window.document.querySelectorAll('#x-products .x-workspace-product'); rows[1].click();
  dom.window.document.querySelectorAll('#x-products .x-workspace-product')[0].click();
  assert.equal(dom.window.document.querySelector('#x-product-detail [name="features"]').value, '編集中のp1特徴');
});

test('filter selection note clears when selection returns to a visible product', async () => {
  const products = [workspaceProductFixture('p1', 'A'), workspaceProductFixture('p2', 'A')];
  const router = (url, options = {}) => {
    const path = String(url);
    if (path.endsWith('/exchange')) return json({ token: jwt() });
    if (path.endsWith('/context')) return json({ accounts: [{ accountId: 'A', label: 'A' }], member: { role: 'member' } });
    if (path.includes('/settings')) return json({ settings: { revision: 0, profile: {}, templateRefs: [] } });
    if (path.includes('/products?')) return json({ products });
    if (path.includes('/drafts?')) return json({ drafts: [] });
    return json({});
  };
  const dom = page('#x_code=filter-selection-note', true, router, { verifier: 'filter-selection-note-v' }); await flush(); await selectFirstAccount(dom);
  const filter = dom.window.document.querySelector('#x-products .x-product-filter');
  filter.querySelector('[name="q"]').value = '商品 p2'; filter.querySelector('button').click();
  assert.ok(dom.window.document.querySelector('#x-products .x-filter-selection-note'));
  dom.window.document.querySelector('#x-products .x-workspace-product').click();
  assert.equal(dom.window.document.querySelector('#x-products .x-filter-selection-note'), null);
  const refresh = [...dom.window.document.querySelectorAll('#x-product-detail button')].find(button => button.textContent === '商品情報を取得し直す'); refresh.click(); await flush();
  assert.equal(dom.window.document.querySelector('#x-products .x-filter-selection-note'), null, 'the existing-items redraw must not leave a stale out-of-filter note');
});

test('product review filter separates uncreated, waiting, reviewed, and archived drafts', async () => {
  const products = ['new', 'waiting', 'approved', 'rejected', 'archived', 'mixed'].map(id => workspaceProductFixture(`p-${id}`, 'A'));
  const drafts = [
    ['waiting', 'needs_review'],
    ['approved', 'approved'],
    ['rejected', 'rejected'],
    ['archived', 'archived'],
    ['mixed', 'needs_review'],
    ['mixed', 'approved'],
  ].map(([product, state], index) => ({ draftId: `d${index}`, generationGroupId: `g${index}`, variantId: `v${index}`, productIds: [`p-${product}`], state, revision: 1, body: '本文', validation: { ok: true } }));
  const router = (url) => {
    const path = String(url);
    if (path.endsWith('/exchange')) return json({ token: jwt() });
    if (path.endsWith('/context')) return json({ accounts: [{ accountId: 'A', label: 'A' }], member: { role: 'member' } });
    if (path.includes('/settings')) return json({ settings: { revision: 0, profile: {}, templateRefs: [] } });
    if (path.includes('/products?')) return json({ products });
    if (path.includes('/drafts?')) return json({ drafts });
    return json({});
  };
  const dom = page('#x_code=product-review-filter', true, router, { verifier: 'product-review-filter-v' }); await flush(); await selectFirstAccount(dom);
  const filter = dom.window.document.querySelector('#x-products .x-product-filter');
  const apply = value => {
    filter.querySelector('[name="review"]').value = value;
    filter.querySelector('button').click();
    return [...dom.window.document.querySelectorAll('#x-products .x-workspace-product strong')].map(item => item.textContent);
  };
  assert.deepEqual(apply('not_created'), ['商品 p-new']);
  assert.deepEqual(apply('needs_review'), ['商品 p-waiting', '商品 p-mixed']);
  assert.deepEqual(apply('reviewed'), ['商品 p-approved', '商品 p-rejected', '商品 p-mixed']);
  assert.deepEqual(apply('approved'), ['商品 p-approved', '商品 p-mixed']);
  assert.deepEqual(apply('rejected'), ['商品 p-rejected']);
  assert.deepEqual(apply('archived'), ['商品 p-archived']);
  assert.match(dom.window.document.querySelector('#x-products .x-workspace-product .x-product-review-progress').textContent, /候補未作成|レビュー待ち|採用済み|見送り|保管/);
});

test('validation failure after save never reviews and keeps the saved revision through product switching', async () => {
  const requests = []; const products = [workspaceProductFixture('p1', 'a1'), workspaceProductFixture('p2', 'a1')];
  const draft = { draftId: 'd1', generationGroupId: 'g1', variantId: 'v1', productIds: ['p1'], state: 'needs_review', revision: 1, body: '元本文', validation: { ok: true } };
  const router = (url, options = {}) => {
    const path = String(url); requests.push({ path, options });
    if (path.endsWith('/exchange')) return json({ token: jwt() });
    if (path.endsWith('/context')) return json({ accounts: [{ accountId: 'a1', label: 'A' }], member: { role: 'member' } });
    if (path.includes('/settings')) return json({ settings: { revision: 0, profile: {}, templateRefs: [] } });
    if (path.includes('/products?')) return json({ products });
    if (path.includes('/drafts?')) return json({ drafts: [draft] });
    if (path.endsWith('/drafts/d1') && options.method === 'PATCH') return json({ publicDraft: { ...draft, revision: 2, body: '保存済みだが検証NG', validation: { ok: false, errors: ['fact_ref_invalid'] } } });
    if (path.endsWith('/drafts/d1/review')) return json({ publicDraft: { ...draft, state: 'approved', revision: 3 } });
    return json({});
  };
  const dom = page('#x_code=save-validation', true, router, { verifier: 'save-validation-v' }); await flush(); await selectFirstAccount(dom);
  const textarea = dom.window.document.querySelector('#x-drafts textarea'); textarea.value = '保存済みだが検証NG'; textarea.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
  const approve = [...dom.window.document.querySelectorAll('#x-drafts button')].find(button => button.textContent === '保存して採用'); approve.click(); await flush();
  const patches = requests.filter(item => item.path.endsWith('/drafts/d1') && item.options.method === 'PATCH');
  assert.equal(patches.length, 1);
  assert.equal(requests.filter(item => item.path.endsWith('/drafts/d1/review')).length, 0);
  assert.equal(approve.textContent, '採用'); assert.equal(approve.disabled, true);
  approve.disabled = false; approve.click(); await flush();
  assert.equal(requests.filter(item => item.path.endsWith('/drafts/d1/review')).length, 0, 'a forced second click must still respect saved validation');
  dom.window.document.querySelectorAll('#x-products .x-workspace-product')[1].click();
  dom.window.document.querySelectorAll('#x-products .x-workspace-product')[0].click();
  assert.equal(dom.window.document.querySelector('#x-drafts textarea').value, '保存済みだが検証NG', 'old GET revision must not overwrite the newer PATCH snapshot');
});

test('save success followed by review failure retries review at saved revision without another PATCH', async () => {
  const requests = []; let reviewAttempts = 0;
  const draft = { draftId: 'd1', generationGroupId: 'g1', variantId: 'v1', productIds: ['p1'], state: 'needs_review', revision: 1, body: '元本文', validation: { ok: true } };
  const router = (url, options = {}) => {
    const path = String(url); requests.push({ path, options });
    if (path.endsWith('/exchange')) return json({ token: jwt() });
    if (path.endsWith('/context')) return json({ accounts: [{ accountId: 'a1', label: 'A' }], member: { role: 'member' } });
    if (path.includes('/settings')) return json({ settings: { revision: 0, profile: {}, templateRefs: [] } });
    if (path.includes('/products?')) return json({ products: [workspaceProductFixture('p1', 'a1')] });
    if (path.includes('/drafts?')) return json({ drafts: [draft] });
    if (path.endsWith('/drafts/d1') && options.method === 'PATCH') return json({ publicDraft: { ...draft, revision: 2, body: '保存済み本文', validation: { ok: true } } });
    if (path.endsWith('/drafts/d1/review')) {
      reviewAttempts += 1;
      if (reviewAttempts === 1) return json({ error: { code: 'temporary_review_failure', message: 'review unavailable' } }, 503);
      return json({ publicDraft: { ...draft, revision: 3, body: '保存済み本文', state: 'approved', validation: { ok: true } } });
    }
    return json({});
  };
  const dom = page('#x_code=partial-review', true, router, { verifier: 'partial-review-v' }); await flush(); await selectFirstAccount(dom);
  const textarea = dom.window.document.querySelector('#x-drafts textarea'); textarea.value = '保存済み本文'; textarea.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
  [...dom.window.document.querySelectorAll('#x-drafts button')].find(button => button.textContent === '保存して採用').click(); await flush();
  assert.match(dom.window.document.querySelector('#x-drafts').textContent, /本文は保存済み、採用は未完了/);
  const approve = [...dom.window.document.querySelectorAll('#x-drafts button')].find(button => button.textContent === '採用'); approve.click(); await flush();
  assert.equal(requests.filter(item => item.path.endsWith('/drafts/d1') && item.options.method === 'PATCH').length, 1);
  const reviews = requests.filter(item => item.path.endsWith('/drafts/d1/review')).map(item => JSON.parse(item.options.body));
  assert.deepEqual(reviews.map(body => body.expectedRevision), [2, 2]);
  assert.equal(dom.window.document.querySelector('#x-drafts textarea').value, '保存済み本文');
});

test('adapter-disabled refresh stays visibly unavailable and does not masquerade as success', async () => {
  const item = { product: { productId: 'JP-B012345678', asin: 'B012345678', catalogStatus: 'input_pending', revision: 0 }, accountProduct: { accountId: 'A', productId: 'JP-B012345678', enabled: true, revision: 0 }, readiness: { missing: ['name', 'features', 'source'], ready: false } };
  const router = (url, options = {}) => {
    const path = String(url);
    if (path.endsWith('/exchange')) return json({ token: jwt() });
    if (path.endsWith('/context')) return json({ accounts: [{ accountId: 'A', label: 'A', market: 'JP' }], member: { role: 'admin' } });
    if (path.endsWith('/members')) return json({ members: [] });
    if (path.includes('/settings')) return json({ settings: { accountId: 'A', revision: 0, profile: {}, templateRefs: [] } });
    if (path.includes('/tags')) return json({ tags: [] });
    if (path.includes('/products?')) return json({ products: [item] });
    if (path.endsWith('/refresh') && options.method === 'POST') return json({ error: { code: 'PRODUCT_ADAPTER_NOT_CONFIGURED', message: 'Request failed' } }, 503);
    return json({});
  };
  const dom = page('#x_code=products-refresh', true, router, { verifier: 'products-refresh-v' });
  await flush(); await selectFirstAccount(dom);
  const refresh = [...dom.window.document.querySelectorAll('#x-product-detail button')].find(button => button.textContent === '商品情報を取得し直す');
  assert.ok(refresh); refresh.click(); await flush();
  assert.match(dom.window.document.querySelector('#x-product-detail').textContent, /Request failed/);
});

test('full app history back from X redraws the same legacy page and reloads once', async () => {
  const pending = deferred(); const requests = [];
  const dom = fullAppPage('#tasks', (url, options = {}) => {
    requests.push(String(url));
    if (String(url).endsWith('/auth/verify')) return json({ user: { login: 'u' } });
    if (String(url).endsWith('/api/dashboard-data')) return pending.promise;
    return json({});
  }, { jwt: jwt(), search: '?api=https://legacy.example' });
  await flush();
  dom.window.location.hash = 'xentry'; await flush();
  dom.window.history.back(); await flush();
  pending.resolve(json({ registry: [], tasks: [], sources: [], settings: {} }));
  await flush();
  assert.equal(dom.window.location.hash, '#tasks');
  assert.equal(dom.window.document.getElementById('page-tasks').classList.contains('active'), true);
  assert.equal(requests.filter(url => url.endsWith('/api/dashboard-data')).length, 2);
});

test('legacy deferred auth/data responses cannot overwrite X entry', async () => {
  for (const phase of ['auth', 'dashboard']) for (const outcome of [200, 401, 403, 'reject']) {
    const gate = deferred(); const requests = []; const legacyToken = `legacy-${phase}-${outcome}`;
    const dom = fullAppPage('#tasks', (url) => {
      const path = String(url); requests.push(path);
      if (path.endsWith('/auth/verify')) return phase === 'auth' ? gate.promise : json({ user: { login: 'u' } });
      if (path.endsWith('/api/dashboard-data')) return phase === 'dashboard' ? gate.promise : json({});
      return json({});
    }, { jwt: legacyToken, search: '?api=https://legacy.example' });
    await flush();
    const dashboardBeforeX = requests.filter(path => path.endsWith('/api/dashboard-data')).length;
    dom.window.navTo('x-affiliate', true);
    if (outcome === 'reject') gate.reject(new Error('offline'));
    else gate.resolve(json(outcome === 403 ? { error: 'denied' } : {}, outcome));
    await flush();
    assert.match(dom.window.document.getElementById('page-x-affiliate').textContent, /利用停止中/);
    assert.equal(dom.window.localStorage.getItem('dash-jwt'), legacyToken);
    assert.equal(requests.filter(path => path.endsWith('/api/dashboard-data')).length, dashboardBeforeX);
    dom.window.close();
  }
});

const skillFixture = () => ({
  id: 'text-amazon-hook-fixed', version: '1.0.0', status: 'active', priority: 30, revision: 0,
  body: '# 構成テンプレート\n本文', validationScope: 'synthetic_only',
  angles: [{ id: 'feature', label: '確認済みの特徴' }],
  example: { angleId: 'feature', productIds: ['fixture-p1'], blocks: [
    { kind: 'hook', text: '机の配線、気にならない？Amazonで見つけた整理用品の気になる1品', factRefs: [] },
    { kind: 'product_fact', text: '合成商品は整理に使える', factRefs: ['f1'] },
  ] },
  exampleValidation: { valid: true, errors: [] }, assignment: { enabled: false, priority: null, revision: 0 }, usage: { enabledAccountCount: 2 },
});

const workspaceProductFixture = (productId = 'p1', accountId = 'a1') => ({
  product: { productId, asin: `B${String(productId).replace(/\D/g, '').padStart(9, '0').slice(-9)}`, name: `商品 ${productId}`, canonicalUrl: 'https://www.amazon.co.jp/dp/B012345678', catalogStatus: 'available', revision: 1, features: ['確認済みの特徴'], facts: [], tags: [] },
  accountProduct: { accountId, productId, revision: 1, enabled: true, scheduleEnabled: false, operatorNote: '' },
  readiness: { ready: true, missing: [], requiresRecheck: false },
});
const productGenreFixture = () => ({ genres: ['日用品', 'ガジェット', 'キッチン', '旅行用品', '食品', '家電', '健康用品', '文具', 'ファッション'].map((categoryValue, index) => ({ genreId: `genre-${index}`, categoryValue, label: categoryValue })) });

test('Skill catalog shows all adoption decisions and imports only through an admin action', async () => {
  const requests = []; let imported = false;
  const router = (url, options = {}) => {
    const path = String(url); requests.push({ path, options });
    if (path.endsWith('/exchange')) return json({ token: jwt() });
    if (path.endsWith('/context')) return json({ accounts: [{ accountId: 'A', label: 'A', market: 'JP' }], member: { role: 'admin' } });
    if (path.endsWith('/members')) return json({ members: [] });
    if (path.includes('/settings')) return json({ settings: { accountId: 'A', revision: 0, profile: {}, templateRefs: [] } });
    if (path.includes('/tags')) return json({ tags: [] });
    if (path.includes('/products?')) return json({ products: [] });
    if (path.endsWith('/skills/import')) { imported = true; return json({ imported: ['text-amazon-hook-fixed'], candidateCount: 11 }); }
    if (path.includes('/skills?')) return json({ imported, source: { repository: 'hachi-aff', commit: 'fixed-commit' }, candidates: [
      { id: 'text-amazon-hook-fixed', decision: 'adopt', reason: '合成構造検証済み' },
      { id: 'text-sale-alert', decision: 'hold', reason: '価格条件が未整備' },
      { id: 'text-fashion-room', decision: 'exclude', reason: 'Amazon用途外' },
    ], skills: imported ? [skillFixture()] : [] });
    return json({});
  };
  const dom = page('#x_code=skill-import', true, router, { verifier: 'skill-import-v' });
  await flush(); await selectFirstAccount(dom);
  const skillBox = dom.window.document.getElementById('x-skills');
  assert.match(skillBox.textContent, /候補11件の採用・保留理由/);
  assert.match(skillBox.textContent, /価格条件が未整備/);
  const importButton = [...skillBox.querySelectorAll('button')].find(button => button.textContent === '採用候補5件を取り込む');
  assert.ok(importButton); importButton.click(); await flush();
  const request = requests.find(item => item.path.endsWith('/skills/import'));
  assert.ok(request); assert.match(JSON.parse(request.options.body).idempotencyKey, /^[a-f0-9]{64}$/);
  assert.match(skillBox.textContent, /text-amazon-hook-fixed @ 1.0.0/);
});

test('member can change only the account Skill assignment and conflict keeps inputs', async () => {
  const requests = [];
  const router = (url, options = {}) => {
    const path = String(url); requests.push({ path, options });
    if (path.endsWith('/exchange')) return json({ token: jwt() });
    if (path.endsWith('/context')) return json({ accounts: [{ accountId: 'A', label: 'A', market: 'JP' }], member: { role: 'member' } });
    if (path.includes('/settings')) return json({ settings: { accountId: 'A', revision: 0, profile: {}, templateRefs: [] } });
    if (path.includes('/tags')) return json({ tags: [] });
    if (path.includes('/products?')) return json({ products: [] });
    if (path.includes('/assignment')) return json({ error: { message: 'conflict' } }, 409);
    if (path.includes('/skills?')) return json({ imported: true, source: {}, candidates: [], skills: [skillFixture()] });
    return json({});
  };
  const dom = page('#x_code=skill-member', true, router, { verifier: 'skill-member-v' });
  await flush(); await selectFirstAccount(dom);
  const skill = dom.window.document.querySelector('#x-skills .x-skill');
  assert.equal(skill.querySelectorAll('form[data-admin-only]').length, 0);
  const form = skill.querySelector('form');
  form.querySelector('[name="enabled"]').checked = true;
  form.querySelector('[name="priority"]').value = '72';
  form.querySelector('button').click(); await flush();
  const request = requests.find(item => item.path.includes('/assignment'));
  const body = JSON.parse(request.options.body);
  assert.deepEqual(body.fields, { enabled: true, priority: 72 }); assert.equal(body.expectedRevision, 0); assert.equal(body.accountId, 'A');
  assert.equal(form.querySelector('[name="priority"]').value, '72'); assert.match(form.textContent, /最新状態を再確認/);
});

test('Skill assignment reload preserves another dirty editor and its original revision', async () => {
  const requests = []; let skillReads = 0;
  const router = (url, options = {}) => {
    const path = String(url); requests.push({ path, options });
    if (path.endsWith('/exchange')) return json({ token: jwt() });
    if (path.endsWith('/context')) return json({ accounts: [{ accountId: 'A', label: 'A', market: 'JP' }], member: { role: 'admin' } });
    if (path.endsWith('/members')) return json({ members: [] });
    if (path.includes('/settings')) return json({ settings: { accountId: 'A', revision: 0, profile: {}, templateRefs: [] } });
    if (path.includes('/tags')) return json({ tags: [] });
    if (path.includes('/products?')) return json({ products: [] });
    if (path.includes('/assignment')) return json({ assignment: { enabled: true, priority: null, revision: 1 } });
    if (path.includes('/skills/text-amazon-hook-fixed') && options.method === 'PATCH') return json({ error: { message: 'revision conflict' } }, 409);
    if (path.includes('/skills?')) { skillReads += 1; return json({ imported: true, source: {}, candidates: [], skills: [{ ...skillFixture(), revision: skillReads > 1 ? 1 : 0 }] }); }
    return json({});
  };
  const dom = page('#x_code=skill-draft', true, router, { verifier: 'skill-draft-v' });
  await flush(); await selectFirstAccount(dom);
  const skill = dom.window.document.querySelector('#x-skills .x-skill');
  const forms = skill.querySelectorAll('form[data-admin-only]');
  const versionForm = forms[1]; const assignment = skill.querySelector('form:not([data-admin-only])');
  versionForm.querySelector('[name="body"]').value = '編集中の本文';
  versionForm.querySelector('[name="body"]').dispatchEvent(new dom.window.Event('input', { bubbles: true }));
  assignment.querySelector('[name="enabled"]').checked = true;
  assignment.querySelector('button').click(); await flush();
  const nextVersionForm = dom.window.document.querySelectorAll('#x-skills .x-skill form[data-admin-only]')[1];
  assert.equal(nextVersionForm.querySelector('[name="body"]').value, '編集中の本文');
  const body = JSON.parse(requests.find(item => item.path.includes('/assignment')).options.body);
  assert.equal(body.expectedRevision, 0);
  nextVersionForm.querySelector('[name="version"]').value = '1.1.0';
  nextVersionForm.querySelector('button').click(); await flush();
  const versionRequest = requests.find(item => item.path.includes('/skills/text-amazon-hook-fixed') && item.options.method === 'PATCH');
  assert.equal(JSON.parse(versionRequest.options.body).expectedRevision, 0);
  assert.equal(nextVersionForm.querySelector('[name="body"]').value, '編集中の本文');
});

test('late preview response is discarded after preview input changes', async () => {
  const gate = deferred();
  const router = (url, options = {}) => {
    const path = String(url);
    if (path.endsWith('/exchange')) return json({ token: jwt() });
    if (path.endsWith('/context')) return json({ accounts: [{ accountId: 'A', label: 'A', market: 'JP' }], member: { role: 'member' } });
    if (path.includes('/settings')) return json({ settings: { accountId: 'A', revision: 0, profile: {}, templateRefs: [] } });
    if (path.includes('/tags')) return json({ tags: [] });
    if (path.includes('/products?')) return json({ products: [] });
    if (path.includes('/skills?')) return json({ imported: true, source: {}, candidates: [], skills: [skillFixture()] });
    if (path.endsWith('/skill-allocation-previews')) return gate.promise;
    return json({});
  };
  const dom = page('#x_code=skill-preview-late', true, router, { verifier: 'skill-preview-late-v' });
  await flush(); await selectFirstAccount(dom);
  const form = dom.window.document.querySelector('#x-skills .x-skill-preview-form');
  form.querySelector('[name="productIds"]').value = 'p1'; form.querySelector('[name="requestedVariantCount"]').value = '1';
  form.querySelector('button').click(); await flush();
  form.querySelector('[name="productIds"]').value = 'p2';
  form.querySelector('[name="productIds"]').dispatchEvent(new dom.window.Event('input', { bubbles: true }));
  gate.resolve(json({ status: 'ready', productionReady: false, allocations: [] })); await flush();
  assert.equal(dom.window.document.querySelector('#x-skills .x-skill-preview'), null);
});

test('admin Skill body edit always creates a named version with its matching structure example', async () => {
  const requests = [];
  const router = (url, options = {}) => {
    const path = String(url); requests.push({ path, options });
    if (path.endsWith('/exchange')) return json({ token: jwt() });
    if (path.endsWith('/context')) return json({ accounts: [{ accountId: 'A', label: 'A', market: 'JP' }], member: { role: 'admin' } });
    if (path.endsWith('/members')) return json({ members: [] });
    if (path.includes('/settings')) return json({ settings: { accountId: 'A', revision: 0, profile: {}, templateRefs: [] } });
    if (path.includes('/tags')) return json({ tags: [] });
    if (path.includes('/products?')) return json({ products: [] });
    if (path.includes('/skills/text-amazon-hook-fixed') && options.method === 'PATCH') return json({ skill: { version: '1.1.0' }, revision: 1 });
    if (path.includes('/skills?')) return json({ imported: true, source: {}, candidates: [], skills: [skillFixture()] });
    return json({});
  };
  const dom = page('#x_code=skill-version', true, router, { verifier: 'skill-version-v' });
  await flush(); await selectFirstAccount(dom);
  const forms = dom.window.document.querySelectorAll('#x-skills .x-skill form[data-admin-only]');
  const form = forms[1]; assert.ok(form);
  assert.match(dom.window.document.querySelector('#x-skills .x-skill').textContent, /利用中の2 account/);
  form.querySelector('[name="version"]').value = '1.1.0';
  form.querySelector('[name="body"]').value += '\n更新';
  form.querySelector('button').click(); await flush();
  const request = requests.find(item => item.path.includes('/skills/text-amazon-hook-fixed') && item.options.method === 'PATCH');
  const body = JSON.parse(request.options.body);
  assert.equal(body.expectedRevision, 0); assert.equal(body.fields.version, '1.1.0'); assert.match(body.fields.body, /更新/); assert.equal(body.fields.example.angleId, 'feature');
});

test('allocation preview shows the exact Skill and does not call a generation endpoint', async () => {
  const requests = [];
  const router = (url, options = {}) => {
    const path = String(url); requests.push({ path, options });
    if (path.endsWith('/exchange')) return json({ token: jwt() });
    if (path.endsWith('/context')) return json({ accounts: [{ accountId: 'A', label: 'A', market: 'JP' }], member: { role: 'member' } });
    if (path.includes('/settings')) return json({ settings: { accountId: 'A', revision: 0, profile: {}, templateRefs: [] } });
    if (path.includes('/tags')) return json({ tags: [] });
    if (path.includes('/products?')) return json({ products: [] });
    if (path.includes('/skills?')) return json({ imported: true, source: {}, candidates: [], skills: [skillFixture()] });
    if (path.endsWith('/skill-allocation-previews')) return json({ status: 'ready', productionReady: false, allocations: [{ variantId: 'variant-1', skillId: 'text-amazon-hook-fixed', skillVersion: '1.0.0', angleId: 'feature', factRefs: ['f1'] }] });
    return json({});
  };
  const dom = page('#x_code=skill-preview', true, router, { verifier: 'skill-preview-v' });
  await flush(); await selectFirstAccount(dom);
  const form = dom.window.document.querySelector('#x-skills .x-skill-preview-form');
  form.querySelector('[name="productIds"]').value = 'JP-B012345678';
  form.querySelector('[name="requestedVariantCount"]').value = '1';
  form.querySelector('button').click(); await flush();
  const request = requests.find(item => item.path.endsWith('/skill-allocation-previews'));
  assert.deepEqual(JSON.parse(request.options.body).productIds, ['JP-B012345678']);
  assert.match(form.textContent, /text-amazon-hook-fixed@1.0.0/);
  assert.match(form.textContent, /productionReady=false/);
  assert.equal(requests.some(item => item.path.includes('/generation-jobs')), false);
});

test('L4 generation form keeps variant count separate and sends one grouped request', async () => {
  const requests = []; let generationAttempts = 0;
  const generationSkill = { ...skillFixture(), angles: [...skillFixture().angles, { id: 'context', label: 'Use context', requiredFactTypes: [] }] };
  const router = (url, options = {}) => {
    const path = String(url); requests.push({ path, options });
    if (path.endsWith('/exchange')) return json({ token: jwt() });
    if (path.endsWith('/context')) return json({ apiVersion: 'x-affiliate/v1', accounts: [{ accountId: 'a1', label: 'A', market: 'JP', enabled: true, revision: 0 }], member: { role: 'member', accountIds: ['a1'] } });
    if (path.includes('/settings')) return json({ settings: { accountId: 'a1', revision: 0, profile: {}, templateRefs: [] } });
    if (path.includes('/tags')) return json({ accountId: 'a1', tags: [] });
    if (path.includes('/products?')) return json({ products: [workspaceProductFixture('p1', 'a1'), workspaceProductFixture('p2', 'a1')] });
    if (path.includes('/skills?')) return json({ imported: true, skills: [generationSkill], candidates: [] });
    if (path.endsWith('/skill-allocation-previews')) {
      const payload = JSON.parse(options.body);
      if (!payload.requested?.length) return json({ diagnostics: [{ skillId: 'text-amazon-hook-fixed', eligible: true, angleIds: ['feature', 'context'] }] });
      return json({ status: 'ready', allocations: payload.requested, productIds: payload.productIds, requestedVariantCount: payload.requestedVariantCount });
    }
    if (path.endsWith('/generations')) { generationAttempts += 1; return generationAttempts === 1 ? json({ error: { code: 'provider_response_unknown', message: 'timeout' } }, 503) : json({ job: { status: 'completed' }, draftIds: ['d1', 'd2'] }); }
    if (path.includes('/drafts?')) return json({ drafts: [] });
    return json({});
  };
  const dom = page('#x_code=l4', true, router, { verifier: 'l4-v' }); await flush(); await selectFirstAccount(dom);
  let form = dom.window.document.querySelector('#x-drafts .x-generation-form'); assert.ok(form);
  let button = form.querySelector('button');
  assert.equal(form.querySelector('[name="productPicker"]').selectedOptions[0].value, 'p1');
  assert.equal(form.querySelector('[name="requestedVariantCount"]').value, '1', 'candidate count starts at one even when multiple options are available');
  let allocation = form.querySelector('[name="allocation-0"]'); allocation.value = 'text-amazon-hook-fixed::feature'; allocation.dispatchEvent(new dom.window.Event('change', { bubbles: true }));
  dom.window.document.querySelectorAll('#x-products .x-workspace-product')[1].click(); await flush();
  dom.window.document.querySelectorAll('#x-products .x-workspace-product')[0].click(); await flush();
  form = dom.window.document.querySelector('#x-drafts .x-generation-form');
  assert.equal(form.querySelector('[name="allocation-0"]').value, 'text-amazon-hook-fixed::feature', 'template selection survives switching products and back');
  button = form.querySelector('button');
  const secondProduct = form.querySelector('.x-generation-product-option input[value="p2"]'); secondProduct.checked = true; secondProduct.dispatchEvent(new dom.window.Event('change', { bubbles: true })); await flush();
  const count = form.querySelector('[name="requestedVariantCount"]'); count.value = '2'; count.dispatchEvent(new dom.window.Event('change', { bubbles: true }));
  const allocations = [...form.querySelectorAll('[name^="allocation-"]')]; allocations[0].value = 'text-amazon-hook-fixed::feature'; allocations[0].dispatchEvent(new dom.window.Event('change', { bubbles: true })); allocations[1].value = 'text-amazon-hook-fixed::context'; allocations[1].dispatchEvent(new dom.window.Event('change', { bubbles: true }));
  button.click(); await flush();
  assert.equal(requests.some(item => item.path.endsWith('/generations')), false, 'preflight confirmation must be a separate user action');
  assert.equal(button.textContent, '確認した条件で候補を生成');
  count.value = '1'; count.dispatchEvent(new dom.window.Event('change', { bubbles: true }));
  assert.equal(button.textContent, '割当を確認', 'changing candidate count invalidates a prior preflight');
  count.value = '2'; count.dispatchEvent(new dom.window.Event('change', { bubbles: true }));
  assert.deepEqual([...form.querySelectorAll('[name^="allocation-"]')].map(select => select.value), ['text-amazon-hook-fixed::feature', 'text-amazon-hook-fixed::context']);
  button.click(); await flush(); assert.equal(button.textContent, '確認した条件で候補を生成');
  button.click(); await flush();
  const request = requests.find(item => item.path.endsWith('/api/x-affiliate/generations')); assert.ok(request); const firstKey = JSON.parse(request.options.body).idempotencyKey;
  assert.equal(button.textContent, '確認した条件で候補を生成', 'uncertain generation result keeps the confirmed payload and retry state');
  button.click(); await flush();
  const generationRequests = requests.filter(item => item.path.endsWith('/api/x-affiliate/generations'));
  assert.equal(generationRequests.length, 2);
  const body = JSON.parse(generationRequests[1].options.body);
  assert.equal(JSON.parse(generationRequests[1].options.body).idempotencyKey, firstKey, 'an uncertain retry reuses the same billable-operation key');
  assert.deepEqual(body.productIds, ['p1', 'p2']); assert.equal(body.requestedVariantCount, 2); assert.equal(body.requested.length, 2); assert.equal(typeof body.idempotencyKey, 'string');
});

test('generation result and job id remain visible after drafts reload', async () => {
  const requests = [];
  const router = (url, options = {}) => {
    const path = String(url); requests.push({ path, options });
    if (path.endsWith('/exchange')) return json({ token: jwt() });
    if (path.endsWith('/context')) return json({ accounts: [{ accountId: 'a1', label: 'A', market: 'JP', enabled: true, revision: 0 }], member: { role: 'member', accountIds: ['a1'] } });
    if (path.includes('/settings')) return json({ settings: { accountId: 'a1', revision: 0, profile: {}, templateRefs: [] } });
    if (path.includes('/tags')) return json({ accountId: 'a1', tags: [] });
    if (path.includes('/products?')) return json({ products: [workspaceProductFixture('p1', 'a1')] });
    if (path.includes('/skills?')) return json({ imported: true, skills: [skillFixture()], candidates: [] });
    if (path.endsWith('/skill-allocation-previews')) {
      const payload = JSON.parse(options.body);
      if (!payload.requested?.length) return json({ diagnostics: [{ skillId: 'text-amazon-hook-fixed', eligible: true, angleIds: ['feature'] }] });
      return json({ status: 'ready', allocations: payload.requested, productIds: payload.productIds, requestedVariantCount: payload.requestedVariantCount });
    }
    if (path.endsWith('/generations')) return json({ job: { jobId: 'job-unknown-1', status: 'unknown', errorCode: 'PROVIDER_RESPONSE_UNKNOWN', createdDraftCount: 0 }, draftIds: [] });
    if (path.includes('/drafts?')) return json({ drafts: [] });
    return json({});
  };
  const dom = page('#x_code=generation-result', true, router, { verifier: 'generation-result-v' }); await flush(); await selectFirstAccount(dom);
  const form = dom.window.document.querySelector('#x-drafts .x-generation-form'); assert.ok(form);
  const allocation = form.querySelector('[name="allocation-0"]'); allocation.value = 'text-amazon-hook-fixed::feature'; allocation.dispatchEvent(new dom.window.Event('change', { bubbles: true }));
  form.querySelector('button').click(); await flush(); form.querySelector('button').click(); await flush();
  const status = dom.window.document.querySelector('#x-drafts .x-status');
  assert.ok(status);
  assert.match(status.textContent, /生成結果を確認できません/);
  assert.match(status.textContent, /job-unknown-1/);
  assert.match(status.textContent, /PROVIDER_RESPONSE_UNKNOWN/);
  assert.equal(status.dataset.kind, 'warn');
  assert.match(dom.window.document.querySelector('#x-generation-status').textContent, /job-unknown-1/);
  assert.match(dom.window.document.querySelector('#x-generation-status').textContent, /PROVIDER_RESPONSE_UNKNOWN/);
  assert.ok(dom.window.document.querySelector('#x-drafts .x-generation-form'));
  assert.ok(requests.some(item => item.path.endsWith('/api/x-affiliate/generations')));
});

test('blocked final generation preflight keeps the reason and never calls generation', async () => {
  const requests = [];
  const router = (url, options = {}) => {
    const path = String(url); requests.push({ path, options });
    if (path.endsWith('/exchange')) return json({ token: jwt() });
    if (path.endsWith('/context')) return json({ accounts: [{ accountId: 'a1', label: 'A' }], member: { role: 'member' } });
    if (path.includes('/settings')) return json({ settings: { revision: 0, profile: {}, templateRefs: [] } });
    if (path.includes('/products?')) return json({ products: [workspaceProductFixture('p1', 'a1')] });
    if (path.includes('/skills?')) return json({ imported: true, skills: [skillFixture()] });
    if (path.endsWith('/skill-allocation-previews')) {
      const payload = JSON.parse(options.body);
      return payload.requested?.length
        ? json({ status: 'blocked', allocations: [], blockingReasons: [{ code: 'fixture_block_reason' }] })
        : json({ diagnostics: [{ skillId: 'text-amazon-hook-fixed', eligible: true, angleIds: ['feature'] }] });
    }
    return json({});
  };
  const dom = page('#x_code=preflight-blocked', true, router, { verifier: 'preflight-blocked-v' }); await flush(); await selectFirstAccount(dom);
  const form = dom.window.document.querySelector('#x-drafts .x-generation-form');
  const slot = form.querySelector('[name="allocation-0"]'); slot.value = 'text-amazon-hook-fixed::feature'; slot.dispatchEvent(new dom.window.Event('change', { bubbles: true }));
  form.querySelector('button').click(); await flush();
  assert.match(form.textContent, /fixture_block_reason/);
  assert.equal(requests.some(item => item.path.endsWith('/generations')), false);
});

test('L4 comparison shows grouped drafts and review uses the displayed revision', async () => {
  const requests = []; const drafts = [{ draftId: 'd1', generationGroupId: 'g1', variantId: 'variant-1', state: 'needs_review', skillId: 's1', skillVersion: '1.0.0', angleId: 'a1', productIds: ['p1'], revision: 4, validation: { ok: true, errors: [] }, body: '本文\nhttps://www.amazon.co.jp/dp/B012345678?tag=x-22\n#PR', regenerationComparison: { beforeBody: '再生成前の本文', beforeContentRevision: 2, afterContentRevision: 3 } }, { draftId: 'd2', generationGroupId: 'g1', variantId: 'variant-2', state: 'needs_review', skillId: 's2', skillVersion: '1.0.0', angleId: 'a2', productIds: ['p1'], revision: 7, validation: { ok: false, errors: ['fact_ref_invalid'] }, body: '作業版\n#PR' }];
  const router = (url, options = {}) => {
    const path = String(url); requests.push({ path, options });
    if (path.endsWith('/exchange')) return json({ token: jwt() });
    if (path.endsWith('/context')) return json({ apiVersion: 'x-affiliate/v1', accounts: [{ accountId: 'a1', label: 'A', market: 'JP', enabled: true, revision: 0 }], member: { role: 'member', accountIds: ['a1'] } });
    if (path.includes('/settings')) return json({ settings: { accountId: 'a1', revision: 0, profile: {}, templateRefs: [] } });
    if (path.includes('/tags')) return json({ accountId: 'a1', tags: [] });
    if (path.includes('/products')) return json({ products: [] });
    if (path.includes('/skills')) return json({ imported: false, skills: [], candidates: [] });
    if (path.includes('/drafts?')) return json({ drafts });
    if (path.includes('/drafts/d1/review')) return json({ ...drafts[0], state: 'approved', revision: 5 });
    return json({});
  };
  const dom = page('#x_code=l4-review', true, router, { verifier: 'l4-review-v' }); await flush(); await selectFirstAccount(dom);
  const cards = dom.window.document.querySelectorAll('#x-drafts .x-draft'); assert.equal(cards.length, 2); assert.match(cards[1].textContent, /登録済みの特徴に沿って書き直してください/);
  assert.equal(cards[0].querySelector('.x-regeneration-before').textContent, '再生成前の本文');
  assert.equal(cards[0].querySelector('textarea[name="body"]').value, drafts[0].body, 'the current text stays editable separately from the read-only prior text');
  const groupAction = [...cards[0].querySelectorAll('button')].find(button => button.textContent === 'この案を採用し残りを見送り');
  const firstBody = cards[0].querySelector('textarea'); firstBody.value += '\n未保存'; firstBody.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
  assert.equal(groupAction.disabled, true);
  groupAction.disabled = false; groupAction.click(); await flush();
  assert.equal(requests.some(item => item.path.includes('/draft-groups/')), false, 'group adoption must be blocked while any member body is dirty');
  firstBody.value = drafts[0].body; firstBody.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
  const approve = [...cards[0].querySelectorAll('button')].find(button => button.textContent === '採用'); approve.click(); await flush();
  const request = requests.find(item => item.path.includes('/drafts/d1/review')); assert.ok(request); const body = JSON.parse(request.options.body); assert.equal(body.expectedRevision, 4); assert.equal(body.entrypoint, 'public');
  const invalidApprove = [...cards[1].querySelectorAll('button')].find(button => button.textContent === '採用'); assert.equal(invalidApprove.disabled, true);
});

test('L5 budget is account scoped and unknown reservations are visible', async () => {
  const requests = [];
  const router = (url, options = {}) => {
    const path = String(url); requests.push({ path, options });
    if (path.endsWith('/exchange')) return json({ token: jwt() });
    if (path.endsWith('/context')) return json({ accounts: [{ accountId: 'a1', label: 'A', market: 'JP' }], member: { role: 'member', accountIds: ['a1'] } });
    if (path.includes('/settings')) return json({ settings: { accountId: 'a1', revision: 0, profile: {}, templateRefs: [], schedule: { enabled: false } } });
    if (path.includes('/budget')) return json({ monthly: { spentMicroJPY: 2000000, reservedMicroJPY: 1000000, limitMicroJPY: 10000000 }, reservations: [{ status: 'unknown', jobId: 'j1' }] });
    if (path.includes('/notifications')) return json({ notifications: [] });
    return json({});
  };
  const dom = page('#x_code=l5-budget', true, router, { verifier: 'l5-budget-v' }); await flush(); await selectFirstAccount(dom); await flush();
  assert.match(dom.window.document.querySelector('#x-budget').textContent, /月次/);
  assert.match(dom.window.document.querySelector('#x-budget').textContent, /応答不明の予約 1件/);
  assert.equal(new URL(requests.find(item => item.path.includes('/budget')).path).searchParams.get('accountId'), 'a1');
});

test('L5 failed notification retry requeues only the notification', async () => {
  const requests = []; let notificationReads = 0;
  const router = (url, options = {}) => {
    const path = String(url); requests.push({ path, options });
    if (path.endsWith('/exchange')) return json({ token: jwt() });
    if (path.endsWith('/context')) return json({ accounts: [{ accountId: 'a1', label: 'A', market: 'JP' }], member: { role: 'member', accountIds: ['a1'] } });
    if (path.includes('/settings')) return json({ settings: { accountId: 'a1', revision: 0, profile: {}, templateRefs: [] } });
    if (path.includes('/notifications')) { notificationReads += 1; return json({ notifications: notificationReads === 1 ? [{ notificationId: 'n1', status: 'failed', attempts: 2, event: 'draft_created' }] : [{ notificationId: 'n1', status: 'queued', attempts: 3, event: 'draft_created' }] }); }
    if (path.includes('/notification-jobs/n1/retry')) return json({ notification: { notificationId: 'n1', status: 'queued', attempts: 3 } });
    return json({});
  };
  const dom = page('#x_code=l5-notify', true, router, { verifier: 'l5-notify-v' }); await flush(); await selectFirstAccount(dom); await flush();
  dom.window.document.querySelector('#x-notifications button').click(); await flush();
  const retry = requests.find(item => item.path.includes('/notification-jobs/n1/retry')); assert.ok(retry);
  assert.deepEqual(JSON.parse(retry.options.body), { expectedAttempts: 2 });
  assert.equal(requests.some(item => item.path.endsWith('/generations')), false);
});

test('L5 schedule setting is admin-only and starts disabled', async () => {
  const requests = [];
  const router = (url, options = {}) => {
    const path = String(url); requests.push({ path, options });
    if (path.endsWith('/exchange')) return json({ token: jwt() });
    if (path.endsWith('/context')) return json({ accounts: [{ accountId: 'a1', label: 'A', market: 'JP' }], member: { role: 'admin' } });
    if (path.includes('/settings') && options.method === 'PATCH') return json({ settings: { accountId: 'a1', revision: 1, profile: {}, templateRefs: [], schedule: { enabled: false } } });
    if (path.includes('/settings')) return json({ settings: { accountId: 'a1', revision: 0, profile: {}, templateRefs: [], schedule: { enabled: false } } });
    return json({});
  };
  const dom = page('#x_code=l5-schedule', true, router, { verifier: 'l5-schedule-v' }); await flush(); await selectFirstAccount(dom); await flush();
  const schedule = dom.window.document.querySelector('#x-settings [name="scheduleEnabled"]'); assert.ok(schedule); assert.equal(schedule.checked, false);
  schedule.checked = true; dom.window.document.querySelector('#x-settings form button').click(); await flush();
  const patch = requests.find(item => item.path.endsWith('/settings') && item.options.method === 'PATCH'); assert.ok(patch); assert.deepEqual(JSON.parse(patch.options.body).patch.schedule, { enabled: true });
});

test('L5 regeneration preserves instruction on 409 and exposes archive/restore', async () => {
  const requests = []; const draft = { draftId: 'd1', generationGroupId: 'g1', variantId: 'v1', state: 'needs_review', skillId: 's1', skillVersion: '1.0.0', angleId: 'a1', productIds: ['p1'], revision: 4, validation: { ok: true, errors: [] }, body: '本文' };
  const router = (url, options = {}) => {
    const path = String(url); requests.push({ path, options });
    if (path.endsWith('/exchange')) return json({ token: jwt() });
    if (path.endsWith('/context')) return json({ accounts: [{ accountId: 'a1', label: 'A', market: 'JP' }], member: { role: 'member', accountIds: ['a1'] } });
    if (path.includes('/settings')) return json({ settings: { accountId: 'a1', revision: 0, profile: {}, templateRefs: [] } });
    if (path.includes('/budget')) return json({ operation: { limitMicroJPY: 10000000 } });
    if (path.includes('/drafts?')) return json({ drafts: [draft] });
    if (path.includes('/regenerate')) return json({ error: { message: 'busy' } }, 409);
    return json({});
  };
  const dom = page('#x_code=l5-regen', true, router, { verifier: 'l5-regen-v' }); await flush(); await selectFirstAccount(dom); await flush();
  const form = dom.window.document.querySelector('.x-regeneration-form'); assert.ok(form); form.elements.instruction.value = 'リンクの説明を短くする';
  form.querySelector('button').click(); await flush();
  const request = requests.find(item => item.path.includes('/regenerate')); assert.ok(request); assert.equal(JSON.parse(request.options.body).instruction, 'リンクの説明を短くする');
  assert.match(form.textContent, /入力は保持しています/);
  assert.ok([...dom.window.document.querySelectorAll('#x-drafts button')].some(button => button.textContent === '保管'));
});

test('L5 normal regeneration sends target revision instruction key and shows terminal job', async () => {
  const requests = []; let reads = 0;
  const router = (url, options = {}) => { const path = String(url); requests.push({ path, options }); if (path.endsWith('/exchange')) return json({ token: jwt() }); if (path.endsWith('/context')) return json({ accounts: [{ accountId: 'a1', label: 'A' }], member: { role: 'member' } }); if (path.includes('/settings')) return json({ settings: { revision: 0, profile: {}, templateRefs: [] } }); if (path.includes('/products?')) return json({ products: [workspaceProductFixture('p1', 'a1')] }); if (path.includes('/budget')) return json({ operation: { limitMicroJPY: 10000000 } }); if (path.includes('/generation-jobs/j1')) return json({ job: { jobId: 'j1', status: 'completed' } }); if (path.includes('/drafts?')) return json({ drafts: [{ draftId: 'd1', generationGroupId: 'g', variantId: 'v', productIds: ['p1'], state: 'needs_review', skillId: 's', skillVersion: '1', angleId: 'a', revision: reads++ ? 5 : 4, body: reads ? '更新本文' : '元本文', validation: { ok: true } }] }); if (path.includes('/regenerate')) return json({ job: { jobId: 'j1', status: 'queued', estimatedMaxMicroJPY: 10000000 } }); return json({}); };
  const dom = page('#x_code=normal-regen', true, router, { verifier: 'normal-regen-v' }); await flush(); await selectFirstAccount(dom); await flush(); const form = dom.window.document.querySelector('.x-regeneration-form'); form.elements.instruction.value = '説明を短くする'; form.querySelector('button').click(); await flush(); const req = requests.find(r => r.path.includes('/regenerate')); const body = JSON.parse(req.options.body); assert.equal(body.expectedRevision, 4); assert.equal(body.instruction, '説明を短くする'); assert.equal(typeof body.idempotencyKey, 'string'); assert.ok(requests.some(r => r.path.endsWith('/generation-jobs/j1'))); assert.equal(dom.window.document.querySelector('#x-drafts textarea').value, '更新本文');
});

test('L5 unknown notification remains visible without automatic POST', async () => {
  const requests = []; const router = (url, options = {}) => { const path = String(url); requests.push({ path, options }); if (path.endsWith('/exchange')) return json({ token: jwt() }); if (path.endsWith('/context')) return json({ accounts: [{ accountId: 'a1', label: 'A' }], member: { role: 'member' } }); if (path.includes('/settings')) return json({ settings: { revision: 0, profile: {}, templateRefs: [] } }); if (path.includes('/notifications')) return json({ notifications: [{ notificationId: 'n', status: 'unknown', attempts: 1 }] }); return json({}); };
  const dom = page('#x_code=unknown-notify', true, router, { verifier: 'unknown-v' }); await flush(); await selectFirstAccount(dom); await flush(); assert.match(dom.window.document.querySelector('#x-notifications').textContent, /unknown/); assert.equal(requests.some(r => r.path.includes('/notification-jobs/')), false);
});

test('L5 archived restore preserves card on 429', async () => {
  const requests = []; const router = (url, options = {}) => { const path = String(url); requests.push({ path, options }); if (path.endsWith('/exchange')) return json({ token: jwt() }); if (path.endsWith('/context')) return json({ accounts: [{ accountId: 'a1', label: 'A' }], member: { role: 'member' } }); if (path.includes('/settings')) return json({ settings: { revision: 0, profile: {}, templateRefs: [] } }); if (path.includes('/products?')) return json({ products: [workspaceProductFixture('p1', 'a1')] }); if (path.includes('/drafts?')) return json({ drafts: [{ draftId: 'd1', generationGroupId: 'g', variantId: 'v', productIds: ['p1'], state: 'archived', revision: 3, body: '保管本文', validation: { ok: true } }] }); if (path.includes('/review')) return json({ error: { message: 'full' } }, 429); return json({}); };
  const dom = page('#x_code=restore-429', true, router, { verifier: 'restore-v' }); await flush(); await selectFirstAccount(dom); await flush(); const b = [...dom.window.document.querySelectorAll('#x-drafts button')].find(x => x.textContent === '保管から復元'); b.click(); await flush(); assert.ok(requests.some(r => r.path.includes('/review'))); assert.equal(dom.window.document.querySelector('#x-drafts textarea').value, '保管本文'); assert.match(dom.window.document.querySelector('#x-drafts').textContent, /保管/);
});

test('L5 member has no schedule checkbox and admin failed save preserves checked input', async () => {
  const base = (role, requests) => (url, options = {}) => { const path = String(url); requests.push({ path, options }); if (path.endsWith('/exchange')) return json({ token: jwt() }); if (path.endsWith('/context')) return json({ accounts: [{ accountId: 'a1', label: 'A' }], member: { role } }); if (path.includes('/settings') && options.method === 'PATCH') return json({ error: { message: 'conflict' } }, 409); if (path.includes('/settings')) return json({ settings: { revision: 0, profile: {}, templateRefs: [], schedule: { enabled: false } } }); return json({}); };
  const member = page('#x_code=member-schedule', true, base('member', []), { verifier: 'member-schedule-v' }); await flush(); await selectFirstAccount(member); await flush(); assert.equal(member.window.document.querySelector('#x-settings [name="scheduleEnabled"]'), null);
  const requests = []; const admin = page('#x_code=admin-schedule', true, base('admin', requests), { verifier: 'admin-schedule-v' }); await flush(); await selectFirstAccount(admin); await flush(); const input = admin.window.document.querySelector('#x-settings [name="scheduleEnabled"]'); input.checked = true; admin.window.document.querySelector('#x-settings form button').click(); await flush(); assert.equal(input.checked, true);
});

test('L5 group lock disables review buttons', async () => {
  const router = (url, options = {}) => { const path = String(url); if (path.endsWith('/exchange')) return json({ token: jwt() }); if (path.endsWith('/context')) return json({ accounts: [{ accountId: 'a1', label: 'A' }], member: { role: 'member' } }); if (path.includes('/settings')) return json({ settings: { revision: 0, profile: {}, templateRefs: [] } }); if (path.includes('/products?')) return json({ products: [workspaceProductFixture('p1', 'a1')] }); if (path.includes('/drafts?')) return json({ drafts: [{ draftId: 'd1', generationGroupId: 'g', variantId: 'v1', productIds: ['p1'], state: 'needs_review', revision: 1, body: 'a', validation: { ok: true }, regeneration: { status: 'running', jobId: 'j' } }, { draftId: 'd2', generationGroupId: 'g', variantId: 'v2', productIds: ['p1'], state: 'needs_review', revision: 1, body: 'b', validation: { ok: true } }] }); return json({}); };
  const dom = page('#x_code=group-lock', true, router, { verifier: 'group-lock-v' }); await flush(); await selectFirstAccount(dom); await flush(); assert.equal([...dom.window.document.querySelectorAll('#x-drafts button')].filter(b => b.textContent === '採用').every(b => b.disabled), true);
});

test('L5 regenerationLock unknown is refreshed from GET and remains visible', async () => {
  const requests = []; const router = (url) => { const path = String(url); requests.push(path); if (path.endsWith('/exchange')) return json({ token: jwt() }); if (path.endsWith('/context')) return json({ accounts: [{ accountId: 'a1', label: 'A' }], member: { role: 'member' } }); if (path.includes('/settings')) return json({ settings: { revision: 0, profile: {}, templateRefs: [] } }); if (path.includes('/products?')) return json({ products: [workspaceProductFixture('p1', 'a1')] }); if (path.includes('/budget')) return json({ operation: { limitMicroJPY: 10000000 } }); if (path.includes('/generation-jobs/j-unknown')) return json({ job: { jobId: 'j-unknown', status: 'unknown', errorCode: 'provider_response_unknown' } }); if (path.includes('/drafts?')) return json({ drafts: [{ draftId: 'd1', generationGroupId: 'g', variantId: 'v1', productIds: ['p1'], state: 'needs_review', revision: 2, body: '本文', validation: { ok: true }, regenerationLock: { jobId: 'j-unknown', status: 'unknown' } }] }); return json({}); };
  const dom = page('#x_code=lock-unknown', true, router, { verifier: 'lock-unknown-v' }); await flush(); await selectFirstAccount(dom); await flush(); assert.match(dom.window.document.querySelector('#x-drafts').textContent, /unknown/); assert.ok(requests.some(path => path.includes('/generation-jobs/j-unknown')));
});

test('L5 delayed budget enables regeneration without losing edited instruction', async () => {
  const delayed = deferred(); let budgetCalls = 0; const router = (url) => { const path = String(url); if (path.endsWith('/exchange')) return json({ token: jwt() }); if (path.endsWith('/context')) return json({ accounts: [{ accountId: 'a1', label: 'A' }], member: { role: 'member' } }); if (path.includes('/settings')) return json({ settings: { revision: 0, profile: {}, templateRefs: [] } }); if (path.includes('/products?')) return json({ products: [workspaceProductFixture('p1', 'a1')] }); if (path.includes('/budget')) { budgetCalls += 1; return delayed.promise; } if (path.includes('/drafts?')) return json({ drafts: [{ draftId: 'd1', generationGroupId: 'g', variantId: 'v1', productIds: ['p1'], state: 'needs_review', revision: 1, body: '本文', validation: { ok: true } }] }); return json({}); };
  const dom = page('#x_code=budget-late', true, router, { verifier: 'budget-late-v' }); await flush(); await selectFirstAccount(dom); await flush(); const form = dom.window.document.querySelector('.x-regeneration-form'); assert.ok(form, `draft UI: ${dom.window.document.querySelector('#x-drafts').textContent}`); const instruction = form.elements.instruction; instruction.value = '修正意図を保持'; const action = form.querySelector('[data-regeneration-action]'); assert.equal(action.disabled, true); delayed.resolve(json({ operation: { limitMicroJPY: 10000000 } })); await flush(); assert.equal(instruction.value, '修正意図を保持'); assert.equal(action.disabled, false); assert.equal(budgetCalls, 1);
});

test('L5 account switch ignores delayed budget, job, and scheduled responses from old account', async () => {
  const delayed = { A: { budget: deferred(), job: deferred(), schedule: deferred() }, B: { budget: deferred(), job: deferred(), schedule: deferred() } }; const router = (url) => { const path = String(url); if (path.endsWith('/exchange')) return json({ token: jwt() }); if (path.endsWith('/context')) return json({ accounts: [{ accountId: 'A', label: 'A' }, { accountId: 'B', label: 'B' }], member: { role: 'member' } }); const account = new URL(path, 'https://x').searchParams.get('accountId') || (path.includes('/generation-jobs/') ? (path.includes('A') ? 'A' : 'B') : 'B'); if (path.includes('/settings')) return json({ settings: { revision: 0, profile: {}, templateRefs: [] } }); if (path.includes('/products?')) return json({ products: [workspaceProductFixture(`p-${account}`, account)] }); if (path.includes('/budget')) return delayed[account].budget.promise; if (path.includes('/scheduled-runs')) return delayed[account].schedule.promise; if (path.includes('/generation-jobs/')) return delayed[account].job.promise; if (path.includes('/drafts?')) return json({ drafts: [{ draftId: `${account}-d`, generationGroupId: 'g', variantId: 'v', productIds: [`p-${account}`], state: 'needs_review', revision: 1, body: account, validation: { ok: true }, regenerationLock: { jobId: `${account}-job`, status: 'running' } }] }); return json({}); };
  const dom = page('#x_code=account-delay', true, router, { verifier: 'account-delay-v' }); await flush(); const buttons = dom.window.document.querySelectorAll('#x-accounts .x-row button'); buttons[0].click(); await flush(); buttons[1].click(); await flush(); delayed.A.budget.resolve(json({ operation: { limitMicroJPY: 111 }, marker: 'A' })); delayed.A.job.resolve(json({ job: { jobId: 'A-job', status: 'unknown' } })); delayed.A.schedule.resolve(json({ runs: [{ day: 'A', status: 'A-old' }] })); delayed.B.budget.resolve(json({ operation: { limitMicroJPY: 222 }, marker: 'B' })); delayed.B.job.resolve(json({ job: { jobId: 'B-job', status: 'running' } })); delayed.B.schedule.resolve(json({ runs: [{ day: 'B', status: 'B-current' }] })); await flush(); assert.doesNotMatch(dom.window.document.querySelector('#x-budget').textContent, /A-old|111/); assert.match(dom.window.document.querySelector('#x-budget').textContent, /B-current|222/);
});

test('L5 failed regeneration keeps the original body and exposes terminal status', async () => {
  const requests = []; let draftReads = 0; const router = (url) => { const path = String(url); requests.push(path); if (path.endsWith('/exchange')) return json({ token: jwt() }); if (path.endsWith('/context')) return json({ accounts: [{ accountId: 'a1', label: 'A' }], member: { role: 'member' } }); if (path.includes('/settings')) return json({ settings: { revision: 0, profile: {}, templateRefs: [] } }); if (path.includes('/products?')) return json({ products: [workspaceProductFixture('p1', 'a1')] }); if (path.includes('/budget')) return json({ operation: { limitMicroJPY: 10000000 } }); if (path.includes('/regenerate')) return json({ job: { jobId: 'j-failed', status: 'queued' } }); if (path.includes('/generation-jobs/j-failed')) return json({ job: { jobId: 'j-failed', status: 'failed', errorCode: 'GENERATION_OUTPUT_INVALID', validationErrors: ['weighted_length_exceeded'], providerDiagnostic: { code: 'INVALID_ARGUMENT', message: 'Request contains an invalid argument.' } } }); if (path.includes('/drafts?')) return json({ drafts: [{ draftId: 'd1', generationGroupId: 'g', variantId: 'v1', productIds: ['p1'], state: 'needs_review', revision: draftReads++, body: '元本文', validation: { ok: true } }] }); return json({}); };
  const dom = page('#x_code=regen-failed', true, router, { verifier: 'regen-failed-v' }); await flush(); await selectFirstAccount(dom); await flush(); const form = dom.window.document.querySelector('.x-regeneration-form'); form.elements.instruction.value = '短くする'; form.querySelector('[data-regeneration-action]').click(); await flush(); await flush(); await flush(); const text = dom.window.document.querySelector('#x-drafts').textContent; assert.equal(dom.window.document.querySelector('#x-drafts textarea').value, '元本文'); assert.match(text, /再生成: 失敗/); assert.match(text, /j-failed/); assert.match(text, /GENERATION_OUTPUT_INVALID/); assert.match(text, /投稿全体がXの文字数上限を超えています/); assert.match(text, /INVALID_ARGUMENT/); assert.match(text, /Request contains an invalid argument/); assert.ok(requests.some(path => path.includes('/generation-jobs/j-failed')));
});

test('L5 delayed regenerate response after account switch does not populate the new scope', async () => {
  const delayed = deferred(); const requests = []; const router = (url, options = {}) => { const path = String(url); requests.push({ path, options }); if (path.endsWith('/exchange')) return json({ token: jwt() }); if (path.endsWith('/context')) return json({ accounts: [{ accountId: 'A', label: 'A' }, { accountId: 'B', label: 'B' }], member: { role: 'member' } }); if (path.includes('/settings')) return json({ settings: { revision: 0, profile: {}, templateRefs: [] } }); if (path.includes('/products?')) { const accountId = new URL(path, 'https://x').searchParams.get('accountId'); return json({ products: [workspaceProductFixture(`p-${accountId}`, accountId)] }); } if (path.includes('/budget')) return json({ operation: { limitMicroJPY: 10000000 } }); if (path.includes('/drafts?')) { const accountId = new URL(path, 'https://x').searchParams.get('accountId'); return json({ drafts: [{ draftId: 'd1', generationGroupId: 'g', variantId: 'v', productIds: [`p-${accountId}`], state: 'needs_review', revision: 1, body: '本文', validation: { ok: true } }] }); } if (path.includes('/regenerate')) return delayed.promise; return json({}); };
  const dom = page('#x_code=regen-scope', true, router, { verifier: 'regen-scope-v' }); await flush(); const accounts = dom.window.document.querySelectorAll('#x-accounts .x-row button'); accounts[0].click(); await flush(); const form = dom.window.document.querySelector('.x-regeneration-form'); form.elements.instruction.value = 'Aの修正'; form.querySelector('[data-regeneration-action]').click(); await flush(); accounts[1].click(); await flush(); delayed.resolve(json({ job: { jobId: 'A-job', status: 'failed' } })); await flush(); await flush(); assert.equal(requests.some(item => item.path.includes('/generation-jobs/A-job')), false); assert.doesNotMatch(dom.window.document.querySelector('#x-drafts').textContent, /A-job/);
});

test('L5 product genre saves and approved account queue stays separate from candidate review', async () => {
  const requests = [];
  let category = '家電';
  const router = (url, options = {}) => {
    const path = String(url); requests.push({ path, options });
    if (path.endsWith('/exchange')) return json({ token: jwt() });
    if (path.endsWith('/context')) return json({ workspace: { workspaceId: 'w1' }, accounts: [{ accountId: 'a1', label: 'A' }], member: { role: 'member' } });
    if (path.endsWith('/product-genres')) return json(productGenreFixture());
    if (path.includes('/settings')) return json({ settings: { revision: 0, profile: {}, templateRefs: [] } });
    if (path.includes('/products/') && options.method === 'PATCH') { category = JSON.parse(options.body).fields.category; return json({ ok: true }); }
    if (path.includes('/products?')) {
      const p1 = workspaceProductFixture('p1', 'a1'); p1.product.category = category;
      const p2 = workspaceProductFixture('p2', 'a1'); p2.product.category = 'キッチン';
      return json({ products: [p1, p2] });
    }
    if (path.includes('/drafts?')) return json({ drafts: [
      { draftId: 'd-review', generationGroupId: 'g-review', variantId: 'v1', productIds: ['p1'], state: 'needs_review', revision: 1, body: '確認中の本文', validation: { ok: true } },
      { draftId: 'd-approved', generationGroupId: 'g-approved', variantId: 'v2', productIds: ['p2'], state: 'approved', revision: 2, body: '採用済み\n本文 https://example.com?a=1&b=2', validation: { ok: true } },
    ] });
    return json({});
  };
  const dom = page('#x_code=genre-queue', true, router, { verifier: 'genre-queue-v' });
  await flush(); await selectFirstAccount(dom); await flush();
  const products = dom.window.document.querySelectorAll('#x-products .x-workspace-product');
  assert.match(products[0].textContent, /ジャンル: 家電/);
  products[0].click(); await flush();
  const editor = dom.window.document.querySelector('#x-product-detail form');
  assert.equal(editor.elements.category.value, '家電');
  editor.elements.category.value = 'キッチン'; editor.elements.category.dispatchEvent(new dom.window.Event('change', { bubbles: true }));
  editor.elements.sourceNote.value = '商品ページのカテゴリを確認'; editor.elements.sourceNote.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
  editor.querySelector('button').click(); await flush(); await flush();
  const patchRequest = requests.find(item => item.path.endsWith('/api/x-affiliate/products/p1'));
  assert.ok(patchRequest);
  assert.equal(JSON.parse(patchRequest.options.body).fields.category, 'キッチン');
  assert.equal(JSON.parse(patchRequest.options.body).sourceNote, '商品ページのカテゴリを確認');
  assert.equal(dom.window.document.querySelector('#x-products .x-workspace-product').textContent.includes('ジャンル: キッチン'), true);

  const draftsBox = dom.window.document.querySelector('#x-drafts');
  assert.match(draftsBox.textContent, /候補を確認（1件）/);
  assert.match(draftsBox.textContent, /投稿待ち（1件）/);
  assert.match(draftsBox.textContent, /ジャンル: キッチン/);
  assert.equal(draftsBox.querySelector('.x-draft textarea[name="body"]').value, '確認中の本文');
  assert.doesNotMatch(draftsBox.querySelector('#x-candidate-workspace').textContent, /採用済み\n本文/);
  [...draftsBox.querySelectorAll('[role="tab"]')].find(tab => tab.textContent.includes('投稿待ち')).click();
  assert.match(draftsBox.textContent, /商品 p2/);
  assert.match(draftsBox.textContent, /ジャンル: キッチン/);
  assert.match(draftsBox.textContent, /採用済み\n本文 https:\/\/example.com\?a=1&b=2/);
  const compose = draftsBox.querySelector('.x-compose-link');
  const composeUrl = new URL(compose.href);
  assert.equal(composeUrl.searchParams.get('text'), '採用済み\n本文 https://example.com?a=1&b=2');
  assert.match(draftsBox.textContent, /投稿済みにはなりません/);
  assert.equal(requests.some(item => item.path.includes('/review')), false);
});

test('P1 operations puts answer summary first and folds detailed budget tiles and older history', async () => {
  const router = (url) => {
    const path = String(url);
    if (path.endsWith('/exchange')) return json({ token: jwt() });
    if (path.endsWith('/context')) return json({ accounts: [{ accountId: 'a1', label: 'A', market: 'JP' }], member: { role: 'member', accountIds: ['a1'] } });
    if (path.includes('/settings')) return json({ settings: { accountId: 'a1', revision: 0, profile: {}, templateRefs: [], schedule: { enabled: true } } });
    if (path.includes('/budget')) return json({
      monthly: { spentMicroJPY: 2000000, reservedMicroJPY: 0, unknownMicroJPY: 0, limitMicroJPY: 10000000 },
      daily: { spentMicroJPY: 1000000, reservedMicroJPY: 0, unknownMicroJPY: 0, limitMicroJPY: 5000000 },
      operation: { limitMicroJPY: 1000000 },
      unreviewed: { used: 2, reserved: 0, limit: 20 },
    });
    if (path.includes('/notifications')) return json({
      notifications: [
        { notificationId: 'n1', status: 'sent', attempts: 1, event: 'draft_created' },
        { notificationId: 'n2', status: 'sent', attempts: 1, event: 'draft_created' },
        { notificationId: 'n3', status: 'sent', attempts: 1, event: 'draft_created' },
        { notificationId: 'n4', status: 'sent', attempts: 1, event: 'draft_created' },
      ],
    });
    if (path.includes('/scheduled-runs')) return json({
      runs: [
        { day: '2026-12-08', status: 'completed', jobId: 'j4' },
        { day: '2026-12-07', status: 'completed', jobId: 'j3' },
        { day: '2026-12-06', status: 'completed', jobId: 'j2' },
        { day: '2026-12-05', status: 'completed', jobId: 'j1' },
      ],
    });
    return json({});
  };
  const dom = page('#x_code=ops-p1-ok', true, router, { verifier: 'ops-p1-ok-v' });
  await flush(); await selectFirstAccount(dom); await flush();
  const doc = dom.window.document;
  const opsCards = [...doc.querySelectorAll('#x-panel-operations > .x-card')];
  assert.ok(opsCards[0].querySelector('#x-ops-summary'));
  assert.match(doc.querySelector('#x-ops-summary .x-ops-head').textContent, /異常なし/);
  assert.equal(doc.querySelectorAll('#x-ops-summary .x-ops-stat').length, 3);
  const budgetDetails = doc.querySelector('#x-budget .x-budget-details');
  assert.ok(budgetDetails);
  assert.equal(budgetDetails.open, false);
  assert.equal(budgetDetails.querySelectorAll('.x-budget-kpi').length, 4);
  const runsMore = doc.querySelector('#x-budget .x-runs-more');
  assert.ok(runsMore);
  assert.equal(runsMore.open, false);
  const notifMore = doc.querySelector('#x-notifications .x-notif-more');
  assert.ok(notifMore);
  assert.equal(notifMore.open, false);
});

test('P1 operations surfaces failures and unknown reservations in summary before details', async () => {
  const router = (url) => {
    const path = String(url);
    if (path.endsWith('/exchange')) return json({ token: jwt() });
    if (path.endsWith('/context')) return json({ accounts: [{ accountId: 'a1', label: 'A', market: 'JP' }], member: { role: 'member', accountIds: ['a1'] } });
    if (path.includes('/settings')) return json({ settings: { accountId: 'a1', revision: 0, profile: {}, templateRefs: [], schedule: { enabled: false } } });
    if (path.includes('/budget')) return json({
      monthly: { spentMicroJPY: 2000000, reservedMicroJPY: 1000000, limitMicroJPY: 10000000 },
      reservations: [{ status: 'unknown', jobId: 'j-unk' }],
    });
    if (path.includes('/notifications')) return json({
      notifications: [
        { notificationId: 'n-ok', status: 'sent', attempts: 1, event: 'draft_created' },
        { notificationId: 'n-bad', status: 'failed', attempts: 2, event: 'draft_created' },
      ],
    });
    return json({});
  };
  const dom = page('#x_code=ops-p1-bad', true, router, { verifier: 'ops-p1-bad-v' });
  await flush(); await selectFirstAccount(dom); await flush();
  const doc = dom.window.document;
  const summary = doc.querySelector('#x-ops-summary');
  assert.match(summary.querySelector('.x-ops-head').textContent, /対応が必要な項目 2件/);
  assert.match(summary.textContent, /通知の失敗 1件/);
  assert.match(summary.textContent, /応答不明の予約 1件/);
  const budgetChildren = [...doc.querySelector('#x-budget').children];
  const warnIdx = budgetChildren.findIndex(node => node.textContent.includes('応答不明の予約 1件'));
  const detailsIdx = budgetChildren.findIndex(node => node.classList.contains('x-budget-details'));
  assert.ok(warnIdx >= 0 && detailsIdx > warnIdx);
  assert.match(doc.querySelector('#x-notifications .x-row').textContent, /failed/);
});
