import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';

const HachiApiBase = createRequire(import.meta.url)('../shared/api-base.js');
const clientSource = fs.readFileSync(new URL('../ops/api-client.js', import.meta.url), 'utf8');

function loadOpsClient(globals = {}) {
  const extraGlobals = { HachiApiBase, ...globals };
  const keys = Object.keys(extraGlobals);
  const values = keys.map((k) => extraGlobals[k]);
  // Run in the host realm with shadowed globals so cross-realm Array prototypes never diverge.
  const runner = new Function(
    ...keys,
    'globalThis',
    `${clientSource}\nreturn OpsClient;`,
  );
  const sandboxGlobal = {};
  return runner(...values, sandboxGlobal);
}

function createMemoryStorage(initial = {}) {
  const map = new Map(Object.entries(initial));
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => { map.set(k, String(v)); },
    removeItem: (k) => { map.delete(k); },
    dump: () => Object.fromEntries(map.entries()),
  };
}

function createLocationAndHistory(initialUrl = 'https://hachi-admin.github.io/hachi-public/ops/') {
  let current = new URL(initialUrl);
  const replaced = [];
  const location = {
    get href() { return current.toString(); },
    get search() { return current.search; },
    get hash() { return current.hash; },
  };
  const history = {
    replaceState(_state, _title, nextUrl) {
      current = new URL(nextUrl, current);
      replaced.push(current.toString());
    },
  };
  return { location, history, replaced };
}

function jsonResponse(body, status = 200) {
  return Promise.resolve({
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  });
}

function createMockFetch(routes) {
  const calls = [];
  const fetchImpl = async (url, options = {}) => {
    const parsed = new URL(String(url));
    const key = `${parsed.pathname}${parsed.search}`;
    calls.push({ url: String(url), key, method: options.method, headers: options.headers || {} });
    const handler = routes[key] ?? routes[parsed.pathname];
    if (!handler) throw new Error(`Unexpected request: ${key}`);
    return typeof handler === 'function' ? handler({ url: String(url), key, options }) : handler;
  };
  return { fetchImpl, calls };
}

const FIXED_NOW = Date.parse('2026-12-24T09:40:00.000Z');
const OpsClient = loadOpsClient();

/* ── 1. GET-only contract ────────────────────────────────── */

test('GET-only contract: no mutating methods on OpsClient and all requests use GET', async () => {
  const mutatingNameRe = /^(post|put|patch|delete|mutate|save|update)([A-Z]|$)|[a-z](Post|Put|Patch|Delete|Mutate|Save|Update)([A-Z]|$)/;
  for (const key of Object.keys(OpsClient)) {
    assert.equal(mutatingNameRe.test(key), false, `unexpected mutating method "${key}"`);
  }
  assert.equal(/method\s*:\s*['"](POST|PUT|PATCH|DELETE)['"]/i.test(clientSource), false);

  const storage = createMemoryStorage({ 'dash-jwt': 'jwt-admin' });
  const { location, history } = createLocationAndHistory();
  const { fetchImpl, calls } = createMockFetch({
    '/auth/verify': jsonResponse({ user: { sub: 'lucasmasuno', role: 'admin' } }),
    '/api/spend': jsonResponse({}),
    '/api/spend/roi?days=28': jsonResponse({}),
    '/api/ops/checks': jsonResponse({ checks: [] }),
    '/api/inbox?status=pending': jsonResponse({ items: [] }),
    '/api/ops/fact-check-open': jsonResponse({ items: [] }),
    '/api/ops/approvals?status=pending': jsonResponse({ items: [] }),
    '/api/workstations': jsonResponse({ workstations: [], jobs: [] }),
    '/api/pipelines': jsonResponse({ pipelines: [] }),
    '/api/agents/models': jsonResponse({ availableModels: [], agents: [] }),
    '/api/job-schedules': jsonResponse({ jobs: [] }),
    '/api/dashboard/access': jsonResponse({ allowedUsers: [] }),
  });
  const client = OpsClient.createOpsClient({ fetch: fetchImpl, storage, location, history, now: () => FIXED_NOW });

  await client.verifyAuth();
  await client.fetchHome();
  await client.fetchCostAndModels();
  await client.fetchMonitoringAndMac();

  assert.ok(calls.length >= 12);
  for (const call of calls) {
    assert.equal(call.method, 'GET', `expected GET for ${call.key}, got ${call.method}`);
    assert.equal(call.headers.Authorization, 'Bearer jwt-admin');
  }
});

/* ── 2. API base resolution & ?token= capture ────────────── */

test('API base: only the Cloud Run origin is accepted; anything else falls back and is not kept', () => {
  const DEFAULT = 'https://hachi-core-685554938840.asia-northeast1.run.app';
  const resolve = (pageUrl, stored) => {
    const storage = createMemoryStorage(stored === undefined ? {} : { 'nogem-api': stored });
    const { location, history } = createLocationAndHistory(pageUrl);
    return { base: OpsClient.createOpsClient({ storage, location, history }).resolveApiBase(), storage };
  };
  const OPS = 'https://hachi-admin.github.io/hachi-public/ops/';
  assert.equal(resolve(OPS).base, DEFAULT);
  // The real backend in ?api= is accepted (trailing slashes dropped) and remembered
  {
    const { base, storage } = resolve(`${OPS}?api=${DEFAULT}///`);
    assert.equal(base, DEFAULT);
    assert.equal(storage.getItem('nogem-api'), DEFAULT);
  }
  // Unknown, look-alike, http: and broken values never become the base and are never stored
  for (const bad of [
    'https://override.example.run.app',
    `${DEFAULT}.example.com`,
    'https://hachi-core-685554938840.asia-northeast1.run.app@evil.example',
    DEFAULT.replace('https:', 'http:'),
    'http://localhost:8080',
    'javascript:alert(1)',
    'not a url',
  ]) {
    const { base, storage } = resolve(`${OPS}?api=${encodeURIComponent(bad)}`);
    assert.equal(base, DEFAULT, bad);
    assert.equal(storage.getItem('nogem-api'), null, bad);
  }
  // A remembered unknown backend is removed
  {
    const { base, storage } = resolve(OPS, 'https://stored.example.run.app/');
    assert.equal(base, DEFAULT);
    assert.equal(storage.getItem('nogem-api'), null);
  }
  // On a localhost page, a localhost backend works (local tests and shots.mjs)
  {
    const { base, storage } = resolve('http://localhost:5500/ops/?api=http://localhost:8080/');
    assert.equal(base, 'http://localhost:8080');
    assert.equal(storage.getItem('nogem-api'), 'http://localhost:8080');
  }
  assert.equal(resolve('http://127.0.0.1:5500/ops/', 'http://127.0.0.1:9').base, 'http://127.0.0.1:9');
});

test('?token= is persisted to localStorage[dash-jwt] and stripped from URL via history.replaceState', () => {
  const storage = createMemoryStorage();
  const { location, history, replaced } = createLocationAndHistory(
    'https://hachi-admin.github.io/hachi-public/ops/?api=https://api.example&token=oauth-jwt-123#cost',
  );
  const client = OpsClient.createOpsClient({ storage, location, history });

  const captured = client.captureAuthToken();
  assert.equal(captured, 'oauth-jwt-123');
  assert.equal(storage.getItem('dash-jwt'), 'oauth-jwt-123');
  assert.equal(replaced.length, 1);
  assert.equal(location.href, 'https://hachi-admin.github.io/hachi-public/ops/?api=https%3A%2F%2Fapi.example#cost');
});

test('Browser script load eagerly captures ?token= and attaches window.OpsClient', () => {
  const storage = createMemoryStorage();
  const { location, history } = createLocationAndHistory(
    'https://hachi-admin.github.io/hachi-public/ops/?token=boot-jwt-999',
  );
  const win = { location, history };
  const loaded = loadOpsClient({ window: win, location, history, localStorage: storage });

  assert.equal(win.OpsClient, loaded);
  assert.equal(storage.getItem('dash-jwt'), 'boot-jwt-999');
  assert.equal(location.href, 'https://hachi-admin.github.io/hachi-public/ops/');
});

/* ── 3. Auth verification (missing / 401 / 403 / 200) ────── */

test('verifyAuth returns 401 + loginUrl without fetching when token is missing', async () => {
  const storage = createMemoryStorage();
  const { location, history } = createLocationAndHistory('https://hachi-admin.github.io/hachi-public/ops/#home');
  const { fetchImpl, calls } = createMockFetch({});
  const client = OpsClient.createOpsClient({ fetch: fetchImpl, storage, location, history });

  const res = await client.verifyAuth();
  assert.equal(res.ok, false);
  assert.equal(res.status, 401);
  assert.equal(res.unauthorized, true);
  assert.equal(res.forbidden, false);
  assert.equal(
    res.loginUrl,
    'https://hachi-core-685554938840.asia-northeast1.run.app/auth/login?return=https%3A%2F%2Fhachi-admin.github.io%2Fhachi-public%2Fops%2F%23home',
  );
  assert.equal(calls.length, 0);
});

test('verifyAuth handles 401 by clearing dash-jwt and generating loginUrl', async () => {
  const storage = createMemoryStorage({ 'dash-jwt': 'expired-jwt' });
  const { location, history } = createLocationAndHistory('https://hachi-admin.github.io/hachi-public/ops/');
  const { fetchImpl } = createMockFetch({
    '/auth/verify': jsonResponse({ error: 'Token expired' }, 401),
  });
  const client = OpsClient.createOpsClient({ fetch: fetchImpl, storage, location, history });

  const res = await client.verifyAuth();
  assert.equal(res.ok, false);
  assert.equal(res.status, 401);
  assert.equal(res.unauthorized, true);
  assert.equal(res.forbidden, false);
  assert.equal(storage.getItem('dash-jwt'), null);
  assert.match(res.loginUrl, /\/auth\/login\?return=/);
});

test('verifyAuth handles 403 and role=public as forbidden state', async () => {
  // Explicit 403
  {
    const storage = createMemoryStorage({ 'dash-jwt': 'non-admin-jwt' });
    const { location, history } = createLocationAndHistory('https://hachi-admin.github.io/hachi-public/ops/');
    const { fetchImpl } = createMockFetch({
      '/auth/verify': jsonResponse({ error: 'Not in dashboard_access' }, 403),
    });
    const client = OpsClient.createOpsClient({ fetch: fetchImpl, storage, location, history });

    const res = await client.verifyAuth();
    assert.equal(res.ok, false);
    assert.equal(res.status, 403);
    assert.equal(res.unauthorized, false);
    assert.equal(res.forbidden, true);
    assert.match(res.loginUrl, /\/auth\/login\?return=/);
  }
  // Public role token returned on 200
  {
    const storage = createMemoryStorage({ 'dash-jwt': 'public-jwt' });
    const { location, history } = createLocationAndHistory('https://hachi-admin.github.io/hachi-public/ops/');
    const { fetchImpl } = createMockFetch({
      '/auth/verify': jsonResponse({ user: { sub: 'guest', role: 'public' } }, 200),
    });
    const client = OpsClient.createOpsClient({ fetch: fetchImpl, storage, location, history });

    const res = await client.verifyAuth();
    assert.equal(res.ok, false);
    assert.equal(res.status, 403);
    assert.equal(res.forbidden, true);
  }
});

test('verifyAuth succeeds for allowed admin user', async () => {
  const storage = createMemoryStorage({ 'dash-jwt': 'valid-admin-jwt' });
  const { location, history } = createLocationAndHistory('https://hachi-admin.github.io/hachi-public/ops/');
  const { fetchImpl } = createMockFetch({
    '/auth/verify': jsonResponse({ user: { sub: 'lucasmasuno', role: 'admin' } }, 200),
  });
  const client = OpsClient.createOpsClient({ fetch: fetchImpl, storage, location, history });

  const res = await client.verifyAuth();
  assert.equal(res.ok, true);
  assert.equal(res.status, 200);
  assert.equal(res.unauthorized, false);
  assert.equal(res.forbidden, false);
  assert.equal(res.user.sub, 'lucasmasuno');
});

/* ── 4. Normal (正常) scenarios ──────────────────────────── */

test('Normal: fetchHome, fetchCostAndModels, and fetchMonitoringAndMac return normalized ViewModels', async () => {
  const storage = createMemoryStorage({ 'dash-jwt': 'valid-jwt' });
  const { location, history } = createLocationAndHistory();
  const seenSec = Math.floor((FIXED_NOW - 45_000) / 1000); // 45s ago (online)

  const { fetchImpl } = createMockFetch({
    '/api/spend': jsonResponse({
      current: {
        month: '2026-12',
        spentJpy: 3180,
        capJpy: 5000,
        remainingJpy: 1820,
        capReachedAt: null,
        searches: 1920,
        freeSearchesLeft: 2880,
        heldUsd: 0.04,
        byDay: [{ day: 1, jpy: 120 }, { day: 24, jpy: 180 }],
        byModel: [{ model: 'gemini-3-flash-preview', jpy: 2100, calls: 420, images: 0 }],
      },
      forecast: {
        projectedJpy: 4210,
        billedJpyAtMost: 5000,
        capHitDay: null,
        dailyUsd: 0.9,
        basis: 'ledger',
        articlesPerDay: 2,
      },
      history: [{ month: '2026-11', spentJpy: 3900 }],
      settings: { jpyPerUsd: 155, safety: 1.15, monthlySearchLimit: 4800 },
    }),
    '/api/spend/roi?days=28': jsonResponse({
      days: 28,
      totals: { costJpy: 2800, posts: 24, likes: 112, costPerLikeJpy: 25 },
      account: { followersStart: 120, followersEnd: 145, followersChange: 25 },
      magazines: [{
        name: 'AI活用', status: 'active', why: '反応良好', published: 12, attempts: 13,
        failed: 1, skipped: 0, posts: 12, likes: 70, costJpy: 1400, costEstimated: false, verdict: '続ける',
      }],
    }),
    '/api/agents/models': jsonResponse({
      availableModels: [
        { id: 'gemini-3-flash-preview', label: 'Gemini 3 Flash', inputPer1M: 0.15, outputPer1M: 0.6 },
        { id: 'gemini-3.1-pro-preview', label: 'Gemini 3.1 Pro', inputPer1M: 1.25, outputPer1M: 10.0 },
      ],
      agents: [
        { id: 'article-writer', name: '記事執筆', defaultModel: 'gemini-3-flash-preview', overrideModel: 'gemini-3.1-pro-preview', effectiveModel: 'gemini-3.1-pro-preview' },
      ],
    }),
    '/api/ops/checks': jsonResponse({
      fetchedAt: '2026-12-24T09:40:00.000Z',
      checks: [
        { type: 'log_monitor', label: '毎時ログ監視', cadence: '毎時', status: 'completed', updatedAt: '2026-12-24T09:00:00.000Z', result: 'No anomalies detected', error: '', failed24h: 0 },
        { type: 'integrity_audit', label: '日次整合性点検', cadence: '毎日', status: 'completed', updatedAt: '2026-12-24T03:00:00.000Z', result: 'OK', error: '', failed24h: 0 },
        { type: 'feed_health_check', label: 'フィード点検', cadence: '毎日', status: 'completed', updatedAt: '2026-12-24T04:00:00.000Z', result: 'All feeds healthy', error: '', failed24h: 0 },
        { type: 'system_audit', label: 'システム監査', cadence: '毎週', status: 'completed', updatedAt: '2026-12-20T05:00:00.000Z', result: 'Clean', error: '', failed24h: 0 },
      ],
    }),
    '/api/job-schedules': jsonResponse({
      jobs: [
        { type: 'log_monitor', schedule: { enabled: true, freq: 'hourly' }, nextRunAt: '2026-12-24T10:00:00.000Z' },
        { type: 'integrity_audit', schedule: { enabled: true, freq: 'daily' }, nextRunAt: '2026-12-25T03:00:00.000Z' },
        { type: 'feed_health_check', schedule: { enabled: false, freq: 'daily' }, nextRunAt: null },
        { type: 'system_audit', schedule: { enabled: true, freq: 'weekly' }, nextRunAt: '2026-12-27T05:00:00.000Z' },
      ],
    }),
    '/api/inbox?status=pending': jsonResponse({ items: [] }),
    '/api/ops/fact-check-open': jsonResponse({ items: [] }),
    '/api/ops/approvals?status=pending': jsonResponse({ items: [] }),
    '/api/workstations': jsonResponse({
      paused: false,
      workstations: [{ id: 'ws-1', name: 'mac-mini-home', status: 'online', version: '1.2.0', lastSeenAt: { _seconds: seenSec } }],
      jobs: [
        {
          id: 'job-1', type: 'browser-check', status: 'done',
          params: { url: 'https://example.com/ops', viewport: '390x844' },
          requestedBy: 'lucasmasuno', updatedAt: '2026-12-24T09:35:00.000Z',
          result: { httpStatus: 200, loadMs: 820, consoleErrors: [], failedRequests: [], blockedNavigations: [], screenshotUrl: 'https://cdn.example/shot.png' },
        },
        {
          id: 'job-2', type: 'browser-check', status: 'done',
          params: { url: 'https://example.com/old', viewport: '1280x800' },
          requestedBy: 'lucasmasuno', updatedAt: '2026-12-24T08:00:00.000Z',
          result: { httpStatus: 200, loadMs: 600, screenshotUrl: 'http://insecure.example/shot.png' },
        },
      ],
      limits: { perRequesterDay: { 'browser-check': 20 }, queueMax: 10 },
      requesters: ['lucasmasuno'],
    }),
    '/api/pipelines': jsonResponse({
      pipelines: [
        { id: 'note-publishing', enabled: true, paused: false, lastRun: { status: 'completed' }, errorRate7d: { failed: 0, total: 10, rate: 0 } },
        { id: 'audits-health', enabled: true, paused: false, lastRun: { status: 'completed' }, errorRate7d: { failed: 0, total: 24, rate: 0 } },
      ],
    }),
    '/api/dashboard/access': jsonResponse({ allowedUsers: ['lucasmasuno', 'ops-reviewer'] }),
  });

  const client = OpsClient.createOpsClient({ fetch: fetchImpl, storage, location, history, now: () => FIXED_NOW });

  const home = await client.fetchHome();
  assert.equal(home.signal, 'ok');
  assert.equal(home.budget.month, '2026-12');
  assert.equal(home.budget.spentJpy, 3180);
  assert.equal(home.budget.capJpy, 5000);
  assert.equal(home.budget.remainingJpy, 1820);
  assert.equal(home.budget.projectedJpy, 4210);
  assert.equal(home.budget.capReached, false);
  assert.equal(home.budget.searches, 1920);
  assert.equal(home.budget.searchLimit, 4800);
  assert.equal(home.checks.okCount, 4);
  assert.equal(home.checks.warnCount, 0);
  assert.equal(home.checks.badCount, 0);
  assert.equal(home.checks.unavailable, false);
  assert.equal(home.alerts.total, 0);
  assert.equal(home.mac.state, 'ok');
  assert.equal(home.mac.name, 'mac-mini-home');
  assert.match(home.mac.summaryLine, /HTTP 200/);
  assert.equal(home.agentBadge.state, 'ok');
  assert.equal(home.agentBadge.badCount, 0);
  assert.equal(home.agentBadge.totalPipelines, 2);
  assert.equal(home.agentBadge.href, '../dash/#overview');
  assert.deepEqual(home.errors, []);
  assert.equal(home.authError, null);

  const cost = await client.fetchCostAndModels();
  assert.equal(cost.spend.spentJpy, 3180);
  assert.equal(cost.spend.byModel.length, 1);
  assert.equal(cost.roi.magazines.length, 1);
  assert.equal(cost.models.textCatalog.length, 2);
  assert.equal(cost.models.agentAssignments[0].pinned, true);
  // D6 fixed estimates
  assert.equal(cost.models.imageCatalog.length, 2);
  assert.equal(cost.models.imageCatalog[0].usdPerImage, 0.067);
  assert.equal(cost.models.imageCatalog[1].usdPerImage, 0.134);
  assert.equal(cost.storage.mode, 'deferred');
  assert.match(cost.storage.note, /次段階で対応/);
  assert.equal(cost.infra.mode, 'estimate');
  assert.equal(cost.infra.items.length, 3);
  assert.deepEqual(
    cost.infra.items.map((x) => [x.label, x.estimate]),
    [
      ['Cloud Run', '無料枠内'],
      ['Artifact Registry', '約 ¥1,000/月'],
      ['Secret Manager', '約 ¥210/月'],
    ],
  );
  assert.deepEqual(cost.errors, []);

  const mon = await client.fetchMonitoringAndMac();
  assert.equal(mon.checksUnavailable, false);
  assert.equal(mon.checks.length, 4);
  assert.equal(mon.checks[0].enabled, true);
  assert.equal(mon.checks[0].nextRunAt, '2026-12-24T10:00:00.000Z');
  assert.equal(mon.checks[2].enabled, false);
  assert.equal(mon.mac.forbidden, false);
  assert.equal(mon.mac.workstations[0].state, 'ok');
  assert.equal(mon.mac.jobs[0].result.screenshotUrl, 'https://cdn.example/shot.png');
  assert.equal(mon.mac.jobs[1].result.screenshotUrl, null); // non-https stripped
  assert.deepEqual(mon.access.allowedUsers, ['lucasmasuno', 'ops-reviewer']);
  assert.deepEqual(mon.errors, []);
});

/* ── 5. Empty (空) scenario ──────────────────────────────── */

test('Empty: all empty/null API payloads normalize cleanly without NaN or crashes', async () => {
  const storage = createMemoryStorage({ 'dash-jwt': 'valid-jwt' });
  const { location, history } = createLocationAndHistory();
  const { fetchImpl } = createMockFetch({
    '/api/spend': jsonResponse({}),
    '/api/spend/roi?days=28': jsonResponse({}),
    '/api/agents/models': jsonResponse({}),
    '/api/ops/checks': jsonResponse({ checks: [] }),
    '/api/job-schedules': jsonResponse({}),
    '/api/inbox?status=pending': jsonResponse({}),
    '/api/ops/fact-check-open': jsonResponse({}),
    '/api/ops/approvals?status=pending': jsonResponse({}),
    '/api/workstations': jsonResponse({}),
    '/api/pipelines': jsonResponse({}),
    '/api/dashboard/access': jsonResponse({}),
  });
  const client = OpsClient.createOpsClient({ fetch: fetchImpl, storage, location, history, now: () => FIXED_NOW });

  const [home, cost, mon] = await Promise.all([
    client.fetchHome(),
    client.fetchCostAndModels(),
    client.fetchMonitoringAndMac(),
  ]);

  assert.equal(home.signal, 'unknown'); // no check has run yet: not "healthy"
  assert.equal(home.checks.neverCount, 4);
  assert.equal(home.budget.spentJpy, 0);
  assert.equal(home.budget.searchLimit, 4800);
  assert.equal(home.checks.items.length, 4);
  assert.equal(home.checks.items.every((c) => c.status === 'never'), true);
  assert.equal(home.mac.state, 'unregistered');
  assert.equal(home.agentBadge.totalPipelines, 0);

  assert.equal(cost.roi.magazines.length, 0);
  assert.equal(cost.models.imageCatalog.length, 2);
  assert.equal(cost.storage.mode, 'deferred');
  assert.equal(cost.infra.items.length, 3);

  assert.equal(mon.checks.length, 4);
  assert.equal(mon.mac.state, 'unregistered');
  assert.deepEqual(mon.access.allowedUsers, []);

  // Verify no NaN leaks in serialized outputs
  for (const vm of [home, cost, mon]) {
    const serialized = JSON.stringify(vm);
    assert.equal(serialized.includes('NaN'), false);
  }
});

/* ── 6. Budget over-cap (上限超過) scenarios ─────────────── */

test('Over cap: capReached drives signal=bad; projected over cap drives signal=warn', async () => {
  const baseRoutes = {
    '/api/ops/checks': jsonResponse({ checks: [] }),
    '/api/inbox?status=pending': jsonResponse({ items: [] }),
    '/api/ops/fact-check-open': jsonResponse({ items: [] }),
    '/api/ops/approvals?status=pending': jsonResponse({ items: [] }),
    '/api/workstations': jsonResponse({ workstations: [], jobs: [] }),
    '/api/pipelines': jsonResponse({ pipelines: [] }),
  };

  // Reached monthly cap
  {
    const { fetchImpl } = createMockFetch({
      ...baseRoutes,
      '/api/spend': jsonResponse({
        current: {
          month: '2026-12', spentJpy: 5000, capJpy: 5000, remainingJpy: 0,
          capReachedAt: '2026-12-23T12:00:00.000Z', searches: 2000, freeSearchesLeft: 2800,
        },
        forecast: { projectedJpy: 6200, billedJpyAtMost: 5000, capHitDay: 23 },
      }),
    });
    const client = OpsClient.createOpsClient({ fetch: fetchImpl, storage: createMemoryStorage({ 'dash-jwt': 'jwt' }), now: () => FIXED_NOW });
    const home = await client.fetchHome();
    assert.equal(home.budget.capReached, true);
    assert.equal(home.budget.remainingJpy, 0);
    assert.equal(home.signal, 'bad');
  }

  // Projected over cap (not yet reached)
  {
    const { fetchImpl } = createMockFetch({
      ...baseRoutes,
      '/api/spend': jsonResponse({
        current: {
          month: '2026-12', spentJpy: 3400, capJpy: 5000, remainingJpy: 1600,
          capReachedAt: null, searches: 1500, freeSearchesLeft: 3300,
        },
        forecast: { projectedJpy: 5400, billedJpyAtMost: 5000, capHitDay: 28 },
      }),
    });
    const client = OpsClient.createOpsClient({ fetch: fetchImpl, storage: createMemoryStorage({ 'dash-jwt': 'jwt' }), now: () => FIXED_NOW });
    const home = await client.fetchHome();
    assert.equal(home.budget.capReached, false);
    assert.equal(home.budget.projectedOverCap, true);
    assert.equal(home.budget.capHitDay, 28);
    assert.equal(home.signal, 'warn');
  }
});

/* ── 7. /api/workstations 403 isolation ──────────────────── */

test('/api/workstations 403 is isolated as { forbidden: true } and never triggers app-wide auth error', async () => {
  const storage = createMemoryStorage({ 'dash-jwt': 'admin-without-ws' });
  const { location, history } = createLocationAndHistory();
  const { fetchImpl } = createMockFetch({
    '/api/spend': jsonResponse({
      current: { month: '2026-12', spentJpy: 1200, capJpy: 5000, searches: 500 },
      forecast: { projectedJpy: 2000 },
    }),
    '/api/ops/checks': jsonResponse({
      checks: [
        { type: 'log_monitor', status: 'completed', updatedAt: '2026-12-24T09:00:00.000Z', failed24h: 0 },
        { type: 'integrity_audit', status: 'completed', updatedAt: '2026-12-24T03:00:00.000Z', failed24h: 0 },
        { type: 'feed_health_check', status: 'completed', updatedAt: '2026-12-24T04:00:00.000Z', failed24h: 0 },
        { type: 'system_audit', status: 'completed', updatedAt: '2026-12-22T05:00:00.000Z', failed24h: 0 },
      ],
    }),
    '/api/job-schedules': jsonResponse({ jobs: [] }),
    '/api/inbox?status=pending': jsonResponse({ items: [] }),
    '/api/ops/fact-check-open': jsonResponse({ items: [] }),
    '/api/ops/approvals?status=pending': jsonResponse({ items: [] }),
    '/api/workstations': jsonResponse({ error: 'Not in workstation requesters' }, 403),
    '/api/pipelines': jsonResponse({ pipelines: [] }),
    '/api/dashboard/access': jsonResponse({ allowedUsers: ['admin-user'] }),
  });

  const client = OpsClient.createOpsClient({ fetch: fetchImpl, storage, location, history, now: () => FIXED_NOW });

  const home = await client.fetchHome();
  assert.equal(home.mac.state, 'forbidden');
  assert.equal(home.mac.forbidden, true);
  assert.equal(home.signal, 'ok');
  assert.equal(home.authError, null);
  assert.deepEqual(home.errors, []);
  assert.equal(home.budget.spentJpy, 1200);
  assert.equal(storage.getItem('dash-jwt'), 'admin-without-ws');

  const mon = await client.fetchMonitoringAndMac();
  assert.equal(mon.mac.forbidden, true);
  assert.equal(mon.mac.state, 'forbidden');
  assert.deepEqual(mon.mac.workstations, []);
  assert.deepEqual(mon.mac.jobs, []);
  assert.equal(mon.authError, null);
  assert.deepEqual(mon.errors, []);
  assert.deepEqual(mon.access.allowedUsers, ['admin-user']);
});

/* ── 8. /api/ops/checks 404 fallback ─────────────────────── */

test('/api/ops/checks 404 falls back safely with unavailable=true without breaking other cards', async () => {
  const storage = createMemoryStorage({ 'dash-jwt': 'valid-jwt' });
  const { location, history } = createLocationAndHistory();
  const { fetchImpl } = createMockFetch({
    '/api/spend': jsonResponse({
      current: { month: '2026-12', spentJpy: 1000, capJpy: 5000, searches: 200 },
      forecast: { projectedJpy: 1800 },
    }),
    '/api/ops/checks': jsonResponse({ error: 'Route GET:/api/ops/checks not found' }, 404),
    '/api/job-schedules': jsonResponse({
      jobs: [{ type: 'log_monitor', schedule: { enabled: true }, nextRunAt: '2026-12-24T10:00:00.000Z' }],
    }),
    '/api/inbox?status=pending': jsonResponse({ items: [] }),
    '/api/ops/fact-check-open': jsonResponse({ items: [] }),
    '/api/ops/approvals?status=pending': jsonResponse({ items: [] }),
    '/api/workstations': jsonResponse({ workstations: [], jobs: [] }),
    '/api/pipelines': jsonResponse({ pipelines: [] }),
    '/api/dashboard/access': jsonResponse({ allowedUsers: ['lucasmasuno'] }),
  });

  const client = OpsClient.createOpsClient({ fetch: fetchImpl, storage, location, history, now: () => FIXED_NOW });

  const home = await client.fetchHome();
  assert.equal(home.checks.unavailable, true);
  assert.equal(home.checks.badCount, 0);
  assert.equal(home.checks.warnCount, 0);
  assert.equal(home.checks.items.length, 4);
  assert.equal(home.checks.items.every((c) => c.status === 'unavailable'), true);
  assert.deepEqual(home.errors, []);
  assert.equal(home.signal, 'unknown'); // checks cannot be read: we cannot say healthy

  const mon = await client.fetchMonitoringAndMac();
  assert.equal(mon.checksUnavailable, true);
  assert.equal(mon.checks.length, 4);
  assert.equal(mon.checks[0].status, 'unavailable');
  assert.equal(mon.checks[0].enabled, true);
  assert.equal(mon.checks[0].nextRunAt, '2026-12-24T10:00:00.000Z');
  assert.deepEqual(mon.errors, []);
});

/* ── 9. Partial failure isolation & anomaly signals ──────── */

test('Partial failures via Promise.allSettled isolate broken sources and keep remaining data', async () => {
  const storage = createMemoryStorage({ 'dash-jwt': 'valid-jwt' });
  const { location, history } = createLocationAndHistory();
  const { fetchImpl } = createMockFetch({
    '/api/spend': jsonResponse({ error: 'Firestore timeout' }, 500),
    '/api/spend/roi?days=28': () => Promise.reject(new Error('network down')),
    '/api/agents/models': jsonResponse({ availableModels: [{ id: 'm1', label: 'M1', inputPer1M: 0.1, outputPer1M: 0.4 }], agents: [] }),
    '/api/ops/checks': jsonResponse({ checks: [{ type: 'log_monitor', status: 'failed', error: 'boom', failed24h: 2 }] }),
    '/api/inbox?status=pending': jsonResponse({ items: [{ id: 'i1', action: 'キー更新', reason: '期限切れ' }] }),
    '/api/ops/fact-check-open': jsonResponse({ items: [] }),
    '/api/ops/approvals?status=pending': jsonResponse({ items: [] }),
    '/api/workstations': jsonResponse({
      paused: false,
      workstations: [{ id: 'ws-1', name: 'mac-1', status: 'online', lastSeenAt: '2026-12-24T09:30:00.000Z' }], // 10m ago -> offline
      jobs: [],
    }),
    '/api/pipelines': jsonResponse({
      pipelines: [
        { id: 'note-publishing', enabled: true, paused: false, lastRun: { status: 'failed' }, errorRate7d: { failed: 2, total: 5, rate: 0.4 } },
      ],
    }),
  });

  const client = OpsClient.createOpsClient({ fetch: fetchImpl, storage, location, history, now: () => FIXED_NOW });

  const home = await client.fetchHome();
  assert.equal(home.signal, 'bad'); // log_monitor failed
  assert.equal(home.checks.badCount, 1);
  assert.equal(home.alerts.total, 1);
  assert.equal(home.alerts.topItems[0].href, 'https://hachi-org.github.io/tandem/');
  assert.equal(home.mac.state, 'off'); // > 2m offline
  assert.equal(home.agentBadge.state, 'bad');
  assert.equal(home.agentBadge.badCount, 1);
  assert.equal(home.errors.length, 1);
  assert.equal(home.errors[0].source, 'spend');

  const cost = await client.fetchCostAndModels();
  assert.equal(cost.models.textCatalog.length, 1);
  assert.equal(cost.models.imageCatalog.length, 2);
  assert.equal(cost.errors.length, 2);
  assert.deepEqual(cost.errors.map((e) => e.source), ['spend', 'spendRoi']);
});

test('401 on a data endpoint clears dash-jwt and surfaces authError without crashing', async () => {
  const storage = createMemoryStorage({ 'dash-jwt': 'stale-jwt' });
  const { location, history } = createLocationAndHistory('https://hachi-admin.github.io/hachi-public/ops/');
  const { fetchImpl } = createMockFetch({
    '/api/spend': jsonResponse({ error: 'Unauthorized' }, 401),
    '/api/spend/roi?days=28': jsonResponse({ magazines: [] }),
    '/api/agents/models': jsonResponse({ availableModels: [], agents: [] }),
  });

  const client = OpsClient.createOpsClient({ fetch: fetchImpl, storage, location, history, now: () => FIXED_NOW });
  const cost = await client.fetchCostAndModels();

  assert.equal(storage.getItem('dash-jwt'), null);
  assert.equal(cost.authError?.status, 401);
  assert.equal(cost.authError?.unauthorized, true);
  assert.match(cost.authError?.loginUrl || '', /\/auth\/login\?return=/);
});

test('Signal & Mac edge cases: failed24h warning, paused/revoked Mac, critical fact-check, and clean loginUrl', async () => {
  const baseRoutes = {
    '/api/spend': jsonResponse({ current: { month: '2026-12', spentJpy: 1000, capJpy: 5000 }, forecast: { projectedJpy: 2000 } }),
    '/api/inbox?status=pending': jsonResponse({ items: [] }),
    '/api/ops/fact-check-open': jsonResponse({ items: [] }),
    '/api/ops/approvals?status=pending': jsonResponse({ items: [] }),
    '/api/workstations': jsonResponse({ workstations: [], jobs: [] }),
    '/api/pipelines': jsonResponse({ pipelines: [] }),
  };

  // Completed check with failed24h > 0 + paused Mac => warn
  {
    const { fetchImpl } = createMockFetch({
      ...baseRoutes,
      '/api/ops/checks': jsonResponse({
        checks: [{ type: 'feed_health_check', status: 'completed', updatedAt: '2026-12-24T09:00:00.000Z', failed24h: 1 }],
      }),
      '/api/workstations': jsonResponse({
        paused: true,
        workstations: [{ id: 'ws-1', name: 'mac-main', status: 'online', lastSeenAt: '2026-12-24T09:39:30.000Z' }],
        jobs: [],
      }),
    });
    const client = OpsClient.createOpsClient({ fetch: fetchImpl, storage: createMemoryStorage({ 'dash-jwt': 'jwt' }), now: () => FIXED_NOW });
    const home = await client.fetchHome();
    assert.equal(home.checks.warnCount, 1);
    assert.equal(home.mac.state, 'warn');
    assert.equal(home.signal, 'warn');
  }

  // Revoked Mac => bad
  {
    const { fetchImpl } = createMockFetch({
      ...baseRoutes,
      '/api/ops/checks': jsonResponse({ checks: [] }),
      '/api/workstations': jsonResponse({
        paused: false,
        workstations: [{ id: 'ws-1', name: 'mac-main', status: 'revoked', lastSeenAt: '2026-12-24T09:39:30.000Z' }],
        jobs: [],
      }),
    });
    const client = OpsClient.createOpsClient({ fetch: fetchImpl, storage: createMemoryStorage({ 'dash-jwt': 'jwt' }), now: () => FIXED_NOW });
    const home = await client.fetchHome();
    assert.equal(home.mac.state, 'bad');
    assert.equal(home.signal, 'bad');
  }

  // Critical fact-check (unsupported > 0) => bad
  {
    const { fetchImpl } = createMockFetch({
      ...baseRoutes,
      '/api/ops/checks': jsonResponse({ checks: [] }),
      '/api/ops/fact-check-open': jsonResponse({
        items: [{ id: 'fc-1', newsDate: '2026-12-24', counts: { unsupported: 2, partial: 0 } }],
      }),
    });
    const client = OpsClient.createOpsClient({ fetch: fetchImpl, storage: createMemoryStorage({ 'dash-jwt': 'jwt' }), now: () => FIXED_NOW });
    const home = await client.fetchHome();
    assert.equal(home.alerts.factCheckOpen, 1);
    assert.equal(home.alerts.topItems[0].severity, 'bad');
    assert.equal(home.signal, 'bad');
  }

  // buildLoginUrl strips any stale ?token= from returnUrl
  {
    const client = OpsClient.createOpsClient({ storage: createMemoryStorage() });
    const url = client.buildLoginUrl('https://hachi-admin.github.io/hachi-public/ops/?token=secret&tab=cost');
    assert.equal(url.includes('secret'), false);
    assert.match(url, /tab%3Dcost/);
  }
});
