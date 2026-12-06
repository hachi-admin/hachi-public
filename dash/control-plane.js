/* global apiUrl, _authHeaders, _handleUnauthorized, esc */
/* exported _loadPipelines, setOpsView */
/* ═══════════════════════════════════════════════════════════
   control-plane.js — パイプライン cards on top of 運用 › エージェント.

   Forty-odd agents answer "is Note publishing running, failing, or costing too much?" badly, one
   by one. hachi-core groups them into five business pipelines (src/knowledge/pipelines.js) and
   GET /api/pipelines returns one row each: enabled, cadence, last run, 7-day error rate, 7/30-day
   spend in yen, and the jobs and agents behind it. Here each row is a compact card; the jobs and
   agents sit in a drawer under the card, closed by default.

   The pixel office (office.js) stays one toggle away: the toggle sets a class on the page and CSS
   hides whichever view is off, so the office's own draw loop stops while it is hidden (its
   IntersectionObserver sees it leave the screen). The choice is remembered per browser.

   Read-only. Uses app.js's apiUrl, _authHeaders, _handleUnauthorized and shared/ui.js esc, only
   when called; _cpRender is pure so scripts/smoke-render.js can run it against stub data.
   ═══════════════════════════════════════════════════════════ */

const _CP_VIEW_KEY = 'dash-ops-view';

// The API's titles and cadences are English; the dashboard reads Japanese. Unknown ids fall back
// to what the API sent, so a sixth pipeline shows up without a change here.
const _CP_NAMES = {
  'note-publishing': ['note 記事', 'マガジンごとに毎日 + 週1の調査'],
  'x-affiliate': ['X 自動投稿', '有効なアカウントごとに1日1回（9:00）'],
  'mail-finance': ['メール・経理', 'メールは数時間ごと + 毎日のコスト報告'],
  'audits-health': ['監査・ヘルス', 'ログ監視は毎時 + 日次・週次の監査'],
  'core-chat': ['チャット・企画', '随時 + 毎日のニュース + 週次・月次の振り返り'],
};
const _CP_FREQ = { hourly: '毎時', daily: '毎日', weekly: '毎週', monthly: '毎月' };
const _CP_STATUS = { completed: '完了', failed: '失敗', abandoned: '中断', unknown: '不明', running: '実行中',
  pending: '待機中', queued: '待機中', no_candidate: '対象なし', product_claimed: '処理済み' };
const _CP_FAILED = new Set(['failed', 'abandoned', 'unknown']);

const _cpYen = (n) => `¥${Math.round(Number(n) || 0).toLocaleString('ja-JP')}`;

function _cpAgo(iso, now) {
  const t = Date.parse(iso || '');
  if (!Number.isFinite(t)) return '—';
  const m = Math.max(0, Math.round((now - t) / 60000));
  if (m < 1) return 'たった今';
  if (m < 60) return `${m}分前`;
  if (m < 48 * 60) return `${Math.round(m / 60)}時間前`;
  return `${Math.round(m / 1440)}日前`;
}

/* One status per card, in the order the operator acts on it: off, needs a look, fine. A card
   "needs a look" when its last run failed, or when at least 3 runs finished this week and a fifth
   or more of them failed — one failure among two runs is noise, not a trend. */
function _cpState(p) {
  if (!p.enabled) return ['off', '停止中'];
  const er = p.errorRate7d ?? {};
  if (_CP_FAILED.has(p.lastRun?.status) || ((er.total ?? 0) >= 3 && (er.rate ?? 0) >= 0.2)) return ['bad', '要確認'];
  if (!p.lastRun) return ['idle', '実行なし'];
  return ['ok', '動作中'];
}

function _cpDrawer(p, jpyPerUsd, now) {
  const jobs = p.jobs ?? [];
  const agents = p.agents ?? [];
  if (!jobs.length && !agents.length) return '';
  const jobRows = jobs.map((j) => `<li class="cp-row${j.enabled ? '' : ' is-off'}">
      <span>${esc(j.label || j.type)}</span>
      <span class="cp-row-meta">${j.enabled ? esc(_CP_FREQ[j.freq] ?? j.freq ?? '') : 'オフ'}${j.enabled && j.nextRunAt ? ` · 次回 ${esc(new Date(j.nextRunAt).toLocaleString('ja-JP', { timeZone: 'Asia/Tokyo', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }))}` : ''}${!j.enabled ? '' : j.lastQueuedAt ? ` · 前回 ${_cpAgo(j.lastQueuedAt, now)}` : ''}</span></li>`).join('');
  const agentRows = agents.map((a) => `<li class="cp-row${a.enabled ? '' : ' is-off'}">
      <span class="mono">${esc(a.id)}</span>
      <span class="cp-row-meta"><span class="mono">${esc(a.effectiveModel || '—')}</span>${a.overrideModel ? ' <em>変更済み</em>' : ''}${a.enabled ? '' : ' · オフ'}
        · ${_cpYen((Number(a.spend7dUsd) || 0) * jpyPerUsd)}</span></li>`).join('');
  return `<details class="cp-more">
    <summary>内訳（ジョブ ${jobs.length}・エージェント ${agents.length}）</summary>
    ${jobs.length ? `<div class="cp-sub">ジョブ</div><ul class="cp-list">${jobRows}</ul>` : ''}
    ${agents.length ? `<div class="cp-sub">エージェント（モデル · 7日の費用）</div><ul class="cp-list">${agentRows}</ul>` : ''}
  </details>`;
}

function _cpCard(p, jpyPerUsd, now) {
  const [name, cadence] = _CP_NAMES[p.id] ?? [p.title || p.id, p.cadence || ''];
  const [tone, label] = _cpState(p);
  const er = p.errorRate7d ?? { failed: 0, total: 0, rate: 0 };
  const last = p.lastRun;
  const failedLast = _CP_FAILED.has(last?.status);
  const spend = (s) => (s?.tracked === false ? '未計測' : _cpYen(s?.jpy));
  return `<article class="cp-card is-${tone}">
    <div class="cp-hd"><b>${esc(name)}</b><span class="cp-pill is-${tone}">${label}</span></div>
    <div class="cp-cadence">${esc(cadence)}</div>
    <dl class="cp-stats">
      <div><dt>最終実行</dt><dd${failedLast ? ' class="is-bad"' : ''}>${last ? `${_cpAgo(last.at, now)} · ${esc(_CP_STATUS[last.status] ?? last.status ?? '—')}` : '—'}</dd></div>
      <div><dt>エラー（7日）</dt><dd${tone === 'bad' && er.failed ? ' class="is-bad"' : ''}>${er.total ? `${er.failed}/${er.total}（${Math.round((er.rate ?? 0) * 100)}%）` : '—'}</dd></div>
      <div><dt>費用 7日 / 30日</dt><dd>${p.spend7d?.tracked === false ? '<small>未計測</small>' : `${spend(p.spend7d)}<small> / ${spend(p.spend30d)}</small>`}</dd></div>
    </dl>
    ${failedLast && last.error ? `<div class="cp-err">${esc(last.error)}</div>` : ''}
    ${_cpDrawer(p, jpyPerUsd, now)}
  </article>`;
}

/* data: the /api/pipelines body. Returns the HTML for #cp-body. */
function _cpRender(data, now = Date.now()) {
  const list = data?.pipelines ?? [];
  if (!list.length) return '<div class="bud-empty">パイプラインの情報がまだありません</div>';
  const rate = Number(data.jpyPerUsd) || 150;
  const loose = data.unassignedAgents ?? [];
  return `<div class="cp-grid">${list.map((p) => _cpCard(p, rate, now)).join('')}</div>
    <div class="cp-foot">${data.generatedAt ? `${_cpAgo(data.generatedAt, now)}に集計` : ''}${loose.length
      ? ` · どのパイプラインにも入っていないエージェント: <span class="mono">${loose.map(esc).join(', ')}</span>` : ''}</div>`;
}

/* ── mount, toggle, load ─────────────────────────────────── */

function _cpMount() {
  const page = document.getElementById('page-overview');
  if (!page) return null;
  let root = document.getElementById('control-plane');
  if (!root) {
    root = document.createElement('section');
    root.id = 'control-plane';
    root.className = 'cp';
    root.innerHTML = `<div class="cp-bar">
        <div class="cp-toggle" role="tablist" aria-label="表示">
          <button type="button" role="tab" data-view="cards" onclick="setOpsView('cards')">パイプライン</button>
          <button type="button" role="tab" data-view="office" onclick="setOpsView('office')">オフィス</button>
        </div>
        <button type="button" class="cp-refresh" onclick="_loadPipelines(true)" aria-label="更新">更新</button>
      </div>
      <div id="cp-body"></div>`;
    page.insertBefore(root, page.firstChild);
    setOpsView(localStorage.getItem(_CP_VIEW_KEY) || 'cards');
  }
  return root;
}

function setOpsView(view) {
  const v = view === 'office' ? 'office' : 'cards';
  localStorage.setItem(_CP_VIEW_KEY, v);
  document.getElementById('page-overview')?.classList.toggle('cp-office', v === 'office');
  document.querySelectorAll('#control-plane .cp-toggle button').forEach((b) => {
    const on = b.dataset.view === v;
    b.classList.toggle('on', on); b.setAttribute('aria-selected', String(on));
  });
}

let _cpLoadedAt = 0;
async function _loadPipelines(force = false) {
  if (!_cpMount()) return;
  const body = document.getElementById('cp-body');
  // The page is opened often and the numbers move slowly; refetch at most once a minute unless asked.
  if (!force && Date.now() - _cpLoadedAt < 60_000 && body.innerHTML) return;
  if (!body.innerHTML) body.innerHTML = '<div class="bud-empty">読み込み中…</div>';
  try {
    const res = await fetch(apiUrl('/api/pipelines'), { headers: _authHeaders() });
    if (res.status === 401) { _handleUnauthorized(); return; }
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
    body.innerHTML = _cpRender(data);
    _cpLoadedAt = Date.now();
  } catch (e) {
    body.innerHTML = `<div class="bud-notice is-bad">パイプラインを読み込めませんでした（${esc(e.message)}）。
      <button type="button" class="cp-refresh" onclick="_loadPipelines(true)">もう一度</button></div>`;
  }
}
