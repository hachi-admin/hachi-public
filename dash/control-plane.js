/* global apiUrl, _authHeaders, _handleUnauthorized, esc, _currentUser */
/* exported _loadPipelines, setOpsView, _wsAct, _wsSetViewport */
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

   The pipeline cards are read-only; the ワークステーション card below them (second half of this file)
   acts. Uses app.js's apiUrl, _authHeaders, _handleUnauthorized and shared/ui.js esc, only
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
  _loadWorkstations();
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

/* ═══════════════════════════════════════════════════════════
   ワークステーション — the Mac job runner (hachi-core src/routes/workstations.js, MAC-RUNNER.md).

   One card per registered Mac: online or not (no heartbeat for 2 minutes reads as offline whatever
   the stored status says), today's browser checks against the per-person limit, a form that queues
   a browser check, Pause (the kill switch every worker obeys) and Revoke (the token stops working
   and the worker exits). Beside it: the last 20 jobs and the latest finished check.

   Every route needs a requester on system_config/workstations; anyone else gets 403 and sees a
   one-line note instead. Tokens come back once, from register and reissue, and are shown once.
   _wsRender is pure, like _cpRender, so scripts/smoke-render.js runs it against stub data.
   ═══════════════════════════════════════════════════════════ */

const _WS_OFFLINE_MS = 2 * 60_000;
const _WS_JOB = { queued: ['wait', '待機中'], claimed: ['run', '受付済み'], running: ['run', '実行中'], done: ['ok', '完了'],
  failed: ['bad', '失敗'], cancelled: ['wait', '取消'], expired: ['bad', '期限切れ'] };
const _WS_VIEWPORTS = [['390x844', 'スマホ 390'], ['1280x800', 'PC 1280']];

// Firestore timestamps reach the browser as {_seconds}; tests and older rows use ISO strings.
function _wsMs(t) {
  if (t == null) return NaN;
  if (typeof t === 'object') return (Number(t._seconds ?? t.seconds) || 0) * 1000 || NaN;
  return typeof t === 'number' ? t : Date.parse(t);
}
const _wsAgo = (t, now) => (Number.isFinite(_wsMs(t)) ? _cpAgo(new Date(_wsMs(t)).toISOString(), now) : '—');
const _wsDay = (now) => new Date(now).toISOString().slice(0, 10);   // the server counts days in UTC
const _wsHost = (u) => String(u ?? '').replace(/^https?:\/\//, '');
const _wsRefused = (j) => j.status === 'failed' && /^refused/.test(j.error ?? '');

function _wsState(ws, paused, now) {
  if (ws.status === 'revoked') return ['bad', '失効済み'];
  if (paused || ws.status === 'paused') return ['warn', '一時停止中'];
  if (!(now - _wsMs(ws.lastSeenAt) <= _WS_OFFLINE_MS)) return ['off', 'オフライン'];
  return ['ok', 'オンライン'];
}

function _wsJobRow(j) {
  const [tone, label] = _wsRefused(j) ? ['bad', '拒否'] : (_WS_JOB[j.status] ?? ['wait', j.status ?? '—']);
  const what = j.type === 'browser-check' ? _wsHost(j.params?.url) : `${j.type ?? ''} ${j.params?.repo ?? ''}`;
  return `<li class="ws-job">
      <span class="ws-tag is-${tone}">${esc(label)}</span><span class="ws-u" title="${esc(j.error ?? '')}">${esc(what)}</span>
      <span class="ws-who">${esc(j.requestedBy ?? '')}</span>${j.status === 'queued'
        ? `<button type="button" class="ws-x" aria-label="取り消す" onclick="_wsAct('cancel','${esc(j.id)}')">✕</button>` : ''}${_wsRefused(j)
        ? `<span class="ws-why">${esc(j.error.replace(/^refused( on the Mac)?:\s*/, ''))}</span>` : ''}</li>`;
}

function _wsLast(jobs, now) {
  // A refused job never ran, so it has nothing to show here; its reason sits under its queue row.
  const last = jobs.find((j) => j.type === 'browser-check' && ['done', 'failed', 'expired'].includes(j.status) && !_wsRefused(j));
  if (!last) return '<div class="ws-h2">前回の結果</div><div class="bud-empty">まだ実行されていません</div>';
  const r = last.result ?? {};
  const n = (a) => (Array.isArray(a) ? a.length : Number.isFinite(a) ? a : '—');
  const shot = /^https:\/\//.test(r.screenshotUrl ?? '')
    ? `<a class="ws-shot" href="${esc(r.screenshotUrl)}" target="_blank" rel="noopener"><img src="${esc(r.screenshotUrl)}" alt="スクリーンショット" loading="lazy"></a>`
    : '<div class="ws-shot is-empty">スクリーンショットなし</div>';
  const errs = [last.error, ...(r.consoleErrors ?? []), ...(r.failedRequests ?? []), ...(r.blockedNavigations ?? [])].filter(Boolean);
  const http = r.httpStatus;
  const view = r.viewport ?? last.params?.viewport;
  return `<div class="ws-h2">前回の結果 · ${_wsAgo(last.updatedAt, now)} · <span class="ws-u">${esc(_wsHost(last.params?.url))}</span></div>
    <div class="ws-res">${shot}<dl class="ws-dl">
      <div><dt>HTTP</dt><dd class="${http >= 400 || last.status !== 'done' ? 'is-bad' : http ? 'is-ok' : ''}">${http ?? (last.status === 'done' ? '—' : esc(_WS_JOB[last.status]?.[1] ?? '—'))}</dd></div>
      <div><dt>読み込み</dt><dd>${Number.isFinite(r.loadMs) ? `${(r.loadMs / 1000).toFixed(1)}秒` : '—'}</dd></div>
      <div><dt>コンソールエラー</dt><dd${n(r.consoleErrors) > 0 ? ' class="is-bad"' : ''}>${n(r.consoleErrors)}</dd></div>
      <div><dt>失敗した通信</dt><dd${n(r.failedRequests) > 0 ? ' class="is-bad"' : ''}>${n(r.failedRequests)}</dd></div>
      <div><dt>ブロック</dt><dd>${n(r.blockedNavigations)}</dd></div>
      <div><dt>画面</dt><dd>${esc(String(view ?? '—').replace('x', '×'))}</dd></div></dl></div>
    ${errs.length ? `<details class="cp-more"><summary>エラーの詳細（${errs.length}）</summary>
      <ul class="cp-list">${errs.slice(0, 30).map((e) => `<li class="cp-row"><span class="mono ws-err">${esc(e)}</span></li>`).join('')}</ul></details>` : ''}`;
}

function _wsSettings(ws, data) {
  return `<details class="cp-more"><summary>設定（トークン再発行・依頼できる人）</summary>
    ${ws ? `<button type="button" class="ws-btn" onclick="_wsAct('rotate','${esc(ws.id)}')">トークン再発行</button>` : ''}
    <div class="cp-sub">依頼できる人</div><div class="mono ws-small">${(data.requesters ?? []).map(esc).join(', ') || '—'}</div>
    <div class="cp-sub">上限</div><div class="ws-small">ブラウザ確認 ${data.limits?.perRequesterDay?.['browser-check'] ?? 20}件/人・日 · キュー ${data.limits?.queueMax ?? 10}件</div>
  </details>`;
}

/* data: the GET /api/workstations body, or { forbidden: true } after a 403.
   ui: { me, url, viewport, token, error, busy } — form state and the one-time token, kept by the loader. */
function _wsRender(data, ui = {}, now = Date.now()) {
  if (data?.forbidden) return '<div class="bud-empty">ワークステーション: 依頼権限がありません</div>';
  const list = data?.workstations ?? [];
  const jobs = data?.jobs ?? [];
  const paused = data?.paused === true;
  const token = ui.token ? `<div class="bud-notice">新しいトークン（この画面でのみ表示）: <code class="mono ws-token">${esc(ui.token)}</code>
      <br>Mac の config.json に貼り付けてください。閉じると二度と表示されません。</div>` : '';
  const err = ui.error ? `<div class="bud-notice is-bad">${esc(ui.error)}</div>` : '';
  if (!list.length) {
    return `<section class="ws"><div class="ws-title">ワークステーション</div>${token}${err}
      <article class="cp-card"><div class="bud-empty">Mac がまだ登録されていません。名前を付けて登録すると、Mac に設定するトークンが一度だけ表示されます。</div>
      <div class="ws-row"><input id="ws-name" class="ws-input" placeholder="mac-main" maxlength="60" autocomplete="off">
        <button type="button" class="ws-btn is-pri" onclick="_wsAct('register')"${ui.busy ? ' disabled' : ''}>登録</button></div></article></section>`;
  }
  const ws = list.find((w) => w.status !== 'revoked') ?? list[0];
  const [tone, label] = _wsState(ws, paused, now);
  const day = _wsDay(now);
  const perDay = data.limits?.perRequesterDay?.['browser-check'] ?? 20;
  const today = jobs.filter((j) => j.type === 'browser-check' && j.day === day && (!ui.me || j.requestedBy === ui.me)).length;
  const queueMax = data.limits?.queueMax ?? 10;
  const active = jobs.filter((j) => ['queued', 'claimed', 'running'].includes(j.status));
  const queued = active.filter((j) => j.status === 'queued').length;
  const block = ws.status === 'revoked' ? 'このMacのトークンは失効しています（設定から再発行）'
    : queued >= queueMax ? 'キューが上限に達しています'
    : today >= perDay ? `本日の上限（${perDay}件）に達しました` : '';
  const vp = ui.viewport || '390x844';
  const note = block || (tone === 'warn' ? '一時停止中: 依頼はキューに入りますが、再開するまで実行されません'
    : tone === 'off' ? 'Mac がオフラインです: 依頼はキューで待ちます' : '許可リスト外のURLはMac側で拒否されます');
  const others = list.length > 1 ? `<div class="ws-small">ほかに ${list.length - 1} 台（${list.filter((w) => w !== ws).map((w) => esc(w.name || w.id)).join(', ')}）</div>` : '';
  return `<section class="ws"><div class="ws-title">ワークステーション</div>${token}${err}<div class="ws-wrap">
    <article class="cp-card is-${tone}">
      <div class="cp-hd"><b>${esc(ws.name || ws.id)}</b><span class="cp-pill is-${tone}">● ${label}</span></div>
      <dl class="cp-stats">
        <div><dt>最終通信</dt><dd>${_wsAgo(ws.lastSeenAt, now)}</dd></div>
        <div><dt>今日の実行</dt><dd${today >= perDay ? ' class="is-bad"' : ''}>${today}<small> / ${perDay}</small></dd></div>
        <div><dt>バージョン</dt><dd>${esc(ws.version || '—')}</dd></div>
      </dl>${others}
      <div class="ws-h2">ブラウザ確認</div>
      <input id="ws-url" class="ws-input" type="url" inputmode="url" placeholder="https://" value="${esc(ui.url || '')}" autocomplete="off">
      <div class="ws-row"><div class="cp-toggle">${_WS_VIEWPORTS.map(([v, l]) => `<button type="button" class="${v === vp ? 'on' : ''}" onclick="_wsSetViewport('${v}')">${l}</button>`).join('')}</div>
        <button type="button" class="ws-btn is-pri" onclick="_wsAct('run')"${block || ui.busy ? ' disabled' : ''}>実行</button></div>
      <div class="ws-small ws-note${block ? ' is-bad' : ''}">${note}</div>
      ${ws.status === 'revoked' ? '' : `<div class="ws-row">
        <button type="button" class="ws-btn" onclick="_wsAct('pause')"${ui.busy ? ' disabled' : ''}>${paused ? '再開' : '一時停止'}</button>
        <button type="button" class="ws-btn is-danger" onclick="_wsAct('revoke','${esc(ws.id)}')"${ui.busy ? ' disabled' : ''}>トークン失効</button></div>`}
      ${_wsSettings(ws, data)}
    </article>
    <article class="cp-card">
      <div class="ws-h2">キュー（${active.length} / ${queueMax}）</div>
      ${jobs.length ? `<ul class="ws-jobs">${jobs.slice(0, 10).map(_wsJobRow).join('')}</ul>` : '<div class="bud-empty">待機中のジョブはありません</div>'}
      ${_wsLast(jobs, now)}
    </article></div></section>`;
}

/* ── load and act ─────────────────────────────────────────── */

const _wsUi = { url: '', viewport: '390x844', token: '', error: '', busy: false };
let _wsData = null;

function _wsPaint() {
  const body = document.getElementById('ws-body');
  if (body && _wsData) body.innerHTML = _wsRender(_wsData, { ..._wsUi, me: (typeof _currentUser !== 'undefined' && _currentUser?.sub) || '' });
}

async function _wsFetch(path, body) {
  const res = await fetch(apiUrl(path), body === undefined ? { headers: _authHeaders() }
    : { method: 'POST', headers: { ..._authHeaders(), 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  if (res.status === 401) { _handleUnauthorized(); throw new Error('ログインが必要です'); }
  const data = await res.json().catch(() => ({}));
  if (res.status === 403 && body === undefined) return { forbidden: true };
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
  return data;
}

async function _loadWorkstations() {
  let body = document.getElementById('ws-body');
  if (!body) {
    const cp = document.getElementById('control-plane');
    if (!cp) return;
    body = document.createElement('div');
    body.id = 'ws-body';
    cp.appendChild(body);
  }
  _wsUi.error = '';
  try {
    _wsData = await _wsFetch('/api/workstations');
  } catch (e) {
    _wsData = _wsData ?? { workstations: [], jobs: [] };
    _wsUi.error = `ワークステーションを読み込めませんでした（${e.message}）`;
  }
  _wsPaint();
}

function _wsSetViewport(v) {
  _wsUi.url = document.getElementById('ws-url')?.value ?? _wsUi.url;
  _wsUi.viewport = v;
  _wsPaint();
}

async function _wsAct(kind, id) {
  const urlEl = document.getElementById('ws-url');
  if (urlEl) _wsUi.url = urlEl.value.trim();
  const sure = { revoke: 'このMacのトークンを失効させますか？ Mac は次の通信で停止し、再発行するまで動きません。',
    rotate: 'トークンを再発行しますか？ 今のトークンはすぐに使えなくなります。' }[kind];
  if (sure && !confirm(sure)) return;
  _wsUi.error = ''; _wsUi.token = ''; _wsUi.busy = true; _wsPaint();
  let failed = '';
  try {
    if (kind === 'run') {
      if (!/^https:\/\/\S+$/.test(_wsUi.url)) throw new Error('https:// で始まるURLを入力してください');
      await _wsFetch('/api/workstation-jobs', { type: 'browser-check', params: { url: _wsUi.url, viewport: _wsUi.viewport } });
    } else if (kind === 'cancel') await _wsFetch(`/api/workstation-jobs/${encodeURIComponent(id)}/cancel`, {});
    else if (kind === 'pause') await _wsFetch('/api/workstations/pause', { paused: !_wsData?.paused });
    else if (kind === 'revoke') await _wsFetch(`/api/workstations/${encodeURIComponent(id)}/revoke`, {});
    else if (kind === 'rotate') _wsUi.token = (await _wsFetch(`/api/workstations/${encodeURIComponent(id)}/rotate-token`, {})).token;
    else if (kind === 'register') {
      const name = document.getElementById('ws-name')?.value.trim();
      if (!name) throw new Error('名前を入力してください');
      _wsUi.token = (await _wsFetch('/api/workstations', { name })).token;
    }
  } catch (e) {
    failed = e.message;
  }
  _wsUi.busy = false;
  await _loadWorkstations();
  if (failed) { _wsUi.error = failed; _wsPaint(); }
}
