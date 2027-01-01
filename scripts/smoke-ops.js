/**
 * smoke-ops.js — render smoke test for Hachi Ops (ops/).
 *
 * Same idea as smoke-render.js for Dash: run the screens, don't just read them. Here the whole
 * path runs — ops/api-client.js against a fake fetch, then each ops/ops.js render function on
 * the view model it returns — for the cases that are hardest to reach by tapping around: normal,
 * empty, a Mac the account may not see (403), checks API not deployed yet (404), every source
 * failing, and a month over its cap. Output must be HTML that does not leak `undefined`, `NaN`
 * or `[object Object]`, and must carry the words that state matters for.
 *
 * Usage: node scripts/smoke-ops.js
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';

const read = (p) => fs.readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const clientSrc = read('ops/api-client.js');
const uiSrc = read('ops/ops.js');

// Both are classic browser scripts. Run them with no document so ops.js does not boot.
// shared/api-base.js is loaded before them on the page, as here.
const HachiApiBase = createRequire(import.meta.url)('../shared/api-base.js');
const sandbox = {};
const OpsClient = new Function('globalThis', 'HachiApiBase', `${clientSrc}\nreturn OpsClient;`)(sandbox, HachiApiBase);
const OpsUI = new Function('globalThis', `${uiSrc}\nreturn OpsUI;`)(sandbox);

const NOW = Date.parse('2026-12-24T00:40:00Z');
const ago = (min) => new Date(NOW - min * 60_000).toISOString();

const FULL = {
  '/api/spend': {
    current: {
      month: '2026-12', spentJpy: 3180, capJpy: 5000, remainingJpy: 1820, searches: 1920, freeSearchesLeft: 2880,
      byDay: [{ day: 1, jpy: 120 }],
      byModel: [
        { model: 'gemini-2.5-flash', jpy: 1840, calls: 820 },
        { model: 'gemini-3.1-flash-lite', jpy: 620, calls: 1400 },
        { model: 'gemini-3.1-flash-image', jpy: 720, images: 70 },
      ],
    },
    forecast: { projectedJpy: 4210, billedJpyAtMost: 4210, capHitDay: null },
    settings: { monthlySearchLimit: 4800 },
    history: [
      { month: '2026-07', spentJpy: 2400 }, { month: '2026-08', spentJpy: 2800 }, { month: '2026-09', spentJpy: 3400 },
      { month: '2026-10', spentJpy: 3000 }, { month: '2026-11', spentJpy: 3300 },
    ],
  },
  '/api/spend/roi?days=28': {
    days: 28, totals: { costJpy: 2900, posts: 18, likes: 229, costPerLikeJpy: 12.7 },
    account: { followersStart: 100, followersEnd: 130, followersChange: 30 },
    magazines: [
      { name: 'AI 仕事術', posts: 8, likes: 142, costJpy: 1200, verdict: '良好' },
      { name: 'ガジェット比較', posts: 4, likes: 19, costJpy: 900, verdict: '見直し', costEstimated: true },
    ],
  },
  '/api/ops/checks': {
    checks: [
      { type: 'log_monitor', status: 'completed', updatedAt: ago(40), failed24h: 0, result: 'No anomalies' },
      { type: 'integrity_audit', status: 'completed', updatedAt: ago(400), failed24h: 0 },
      { type: 'feed_health_check', status: 'completed', updatedAt: ago(300), failed24h: 1, result: 'NHK 遅延' },
      { type: 'system_audit', status: 'failed', updatedAt: ago(3000), failed24h: 0, error: 'timeout' },
    ],
  },
  '/api/inbox?status=pending': { items: [{ id: 'i1', action: 'NHK ニュース RSS 取得遅延（32分）', lastSeenAt: ago(30) }] },
  '/api/ops/fact-check-open': { items: [] },
  '/api/ops/approvals?status=pending': { items: [] },
  '/api/workstations': {
    paused: false,
    workstations: [{ id: 'w1', name: 'mac-mini-01', status: 'active', lastSeenAt: ago(1), version: '1.4.0' }],
    jobs: [
      { id: 'j1', type: 'browser-check', status: 'done', params: { url: 'https://hachi-admin.github.io/hachi-public/ops/' },
        result: { httpStatus: 200, loadMs: 1200 }, updatedAt: ago(8), requestedBy: 'lucasmasuno' },
      { id: 'j2', type: 'browser-check', status: 'failed', error: 'refused: not allowed', params: { url: 'https://example.com' }, updatedAt: ago(90) },
    ],
    limits: { perRequesterDay: { lucasmasuno: 20 }, queueMax: 10 },
    requesters: ['lucasmasuno'],
  },
  '/api/pipelines': { pipelines: [{ id: 'p1', lastRun: { status: 'completed' } }, { id: 'p2', lastRun: { status: 'failed' } }] },
  '/api/agents/models': {
    availableModels: [{ id: 'gemini-2.5-flash', label: 'Gemini 2.5 Flash', inputPer1M: 0.3, outputPer1M: 2.5 }],
    agents: [{ id: 'article-writer', name: '執筆', defaultModel: 'gemini-2.5-flash' }],
  },
  '/api/job-schedules': { jobs: [{ type: 'log_monitor', enabled: true, nextRunAt: ago(-20) }, { type: 'system_audit', enabled: false }] },
  '/api/dashboard/access': { allowedUsers: ['lucasmasuno', 'hachi-ops'] },
};

function clientFor(routes) {
  const fetch = async (url) => {
    const path = url.replace(OpsClient.DEFAULT_API_BASE, '');
    const r = routes[path];
    if (r === undefined) return { status: 500, ok: false, json: async () => ({ error: 'boom' }) };
    if (typeof r === 'number') return { status: r, ok: r < 400, json: async () => ({}) };
    return { status: 200, ok: true, json: async () => structuredClone(r) };
  };
  return OpsClient.createOpsClient({
    fetch, now: () => NOW, apiBase: OpsClient.DEFAULT_API_BASE,
    storage: { getItem: () => 'jwt', setItem() {}, removeItem() {} }, location: null, history: null,
  });
}

async function renderAll(routes) {
  const c = clientFor(routes);
  const links = c.EXTERNAL_LINKS;
  return {
    home: OpsUI.renderHome(await c.fetchHome(), links),
    cost: OpsUI.renderCost(await c.fetchCostAndModels(), links),
    monitor: OpsUI.renderMonitor(await c.fetchMonitoringAndMac(), links),
  };
}

let failures = 0;
async function check(name, routes, expect) {
  try {
    const out = await renderAll(routes);
    for (const [screen, html] of Object.entries(out)) {
      assert.equal(typeof html, 'string', `${screen} returned ${typeof html}`);
      for (const leak of ['undefined', 'NaN', '[object Object]', 'null']) {
        assert.ok(!html.includes(leak), `${screen} leaks "${leak}"`);
      }
      assert.ok(!/<form|<button|method=/i.test(html), `${screen} has a control; Ops is view only`);
    }
    expect(out);
    console.log(`  ✓ ${name}`);
  } catch (err) {
    failures += 1;
    console.error(`  ✖ ${name}: ${err.message}`);
  }
}

console.log('smoke-ops: rendering ops/ screens');

await check('normal day', FULL, ({ home, cost, monitor }) => {
  assert.match(home, /¥3,180/);
  assert.match(home, /注意あり|異常あり/);
  assert.match(home, /システム監査<\/span><span class="bad">失敗/);
  assert.match(home, /オンライン/);
  assert.match(home, /要確認 1 件/);
  assert.match(cost, /Gemini 2\.5 Flash/);
  assert.match(cost, /執筆/);
  assert.match(cost, /12月/);
  assert.match(cost, /AI 仕事術/);
  assert.match(monitor, /mac-mini-01/);
  assert.match(monitor, /拒否/);
  assert.match(monitor, /hachi-ops/);
  assert.match(monitor, /停止中/);
  assert.match(home, /hachi-org\.github\.io\/tandem\/" target="_blank" rel="noopener"/);
});

const EMPTY = Object.fromEntries(Object.keys(FULL).map((k) => [k, {}]));
await check('empty answers', EMPTY, ({ home, cost, monitor }) => {
  assert.match(home, /¥0/);
  assert.match(home, /未実行/);
  assert.match(home, /未登録/);
  assert.match(home, /確認できません/);
  assert.match(home, /未実行の点検 4 件/);
  assert.ok(!/>正常</.test(home), 'no check has run, so the home must not say healthy');
  assert.match(cost, /今月の利用はまだありません/);
  assert.match(cost, /この期間の公開はありません/);
  assert.match(monitor, /登録された Mac はありません/);
});

await check('Mac forbidden (403) and checks not deployed (404)', { ...FULL, '/api/workstations': 403, '/api/ops/checks': 404 }, ({ home, monitor }) => {
  assert.match(home, /閲覧権限なし/);
  assert.match(home, /準備中/);
  assert.match(monitor, /閲覧権限がありません/);
  assert.match(monitor, /予定だけ表示します/);
  assert.ok(!/一部を読み込めませんでした/.test(home), '403/404 are expected states, not errors');
});

await check('every source fails (500)', {}, ({ home, cost, monitor }) => {
  for (const html of [home, cost, monitor]) assert.match(html, /一部を読み込めませんでした/);
  assert.match(home, /状態を取れません/);
});

const OVER = structuredClone(FULL);
OVER['/api/spend'].current.spentJpy = 5100;
OVER['/api/spend'].current.capReachedAt = ago(60);
OVER['/api/spend'].forecast.projectedJpy = 7000;
await check('over the monthly cap', OVER, ({ home, cost }) => {
  assert.match(home, /異常あり/);
  assert.match(home, /上限に到達/);
  assert.match(cost, /上限に到達/);
  assert.match(home, /width:100%/);
});

await check('hostile text is escaped', {
  ...FULL, '/api/inbox?status=pending': { items: [{ id: 'x', action: '<img src=x onerror=alert(1)>' }] },
}, ({ home, monitor }) => {
  assert.ok(!home.includes('<img'), 'home');
  assert.ok(!monitor.includes('<img'), 'monitor');
});

for (const [name, auth] of [['sign-in', { unauthorized: true, loginUrl: 'https://x/auth/login' }], ['forbidden', { forbidden: true, loginUrl: 'https://x' }], ['offline', {}]]) {
  const html = OpsUI.renderGate(auth);
  if (/undefined|NaN/.test(html)) { failures += 1; console.error(`  ✖ gate ${name} leaks`); } else console.log(`  ✓ gate: ${name}`);
}

if (failures) {
  console.error(`\nsmoke-ops: ${failures} case(s) failed`);
  process.exit(1);
}
console.log('smoke-ops: all cases passed');
