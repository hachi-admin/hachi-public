/* global apiUrl, _authHeaders, _handleUnauthorized, esc, _currentUser */
/* exported _loadPipelines, setOpsView, _cpPause, _cpRunNow, _wsAct, _wsSetViewport, _wsOpen, _loadTodayHealth */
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

   Pipeline cards can pause/resume via POST /api/pipelines/:id/pause and run once via
   POST /api/pipelines/:id/run-now; the ワークステーション card
   below them (second half of this file) acts on the Mac runner. Uses app.js's apiUrl, _authHeaders,
   _handleUnauthorized and shared/ui.js esc, only when called; _cpRender is pure so
   scripts/smoke-render.js can run it against stub data.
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
const _CP_RUNNING = new Set(['running', 'pending', 'queued', 'claimed']);
const _CP_JA = /[\u3040-\u30ff\u4e00-\u9fff]/;
const _CP_RUN_REASONS = {
  paused: '一時停止中です',
  pipeline_paused: '一時停止中です',
  is_paused: '一時停止中です',
  disabled: '停止中です',
  pipeline_disabled: '停止中です',
  running: 'すでに実行中です',
  already_running: 'すでに実行中です',
  pipeline_running: 'すでに実行中です',
  in_progress: 'すでに実行中です',
  active: 'すでに実行中です',
  busy: 'すでに実行中です',
  pending: 'すでに実行待ちです',
  queued: 'すでに実行待ちです',
  already_pending: 'すでに実行待ちです',
  already_queued: 'すでに実行待ちです',
  budget: '今月の予算上限に達しています',
  budget_cap: '今月の予算上限に達しています',
  budget_exceeded: '今月の予算上限に達しています',
  budget_reached: '今月の予算上限に達しています',
  spend_cap: '今月の予算上限に達しています',
  spend_cap_reached: '今月の予算上限に達しています',
  monthly_cap: '今月の予算上限に達しています',
  monthly_cap_reached: '今月の予算上限に達しています',
  cap_reached: '今月の予算上限に達しています',
  over_cap: '今月の予算上限に達しています',
  over_budget: '今月の予算上限に達しています',
  token_budget: '今月の予算上限に達しています',
  quota_exceeded: '今月の予算上限に達しています',
  unsupported: 'このパイプラインは手動実行に対応していません',
  not_supported: 'このパイプラインは手動実行に対応していません',
  no_runnable_job: 'このパイプラインは手動実行に対応していません',
  no_job: 'このパイプラインは手動実行に対応していません',
};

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

const _cpIsPaused = (p) => Boolean(p?.paused) || !p?.enabled;
const _cpIsRunning = (p) => Boolean(p?.running) || _CP_RUNNING.has(p?.lastRun?.status);
/* The button follows the pause switch only: a pipeline that is off because its jobs are off in the
   calendar is not paused, so 再開 there would be refused (409). X has no scheduled jobs here (400):
   it is switched on and off in its own settings. */
const _cpCanPause = (p) => Boolean(p?.id) && p.id !== 'x-affiliate';

function _cpRunNowReasonJa(data) {
  const reason = typeof data?.reason === 'string' ? data.reason.trim() : '';
  const code = typeof data?.code === 'string' ? data.code.trim()
    : (typeof data?.error?.code === 'string' ? data.error.code.trim() : '');
  const msg = typeof data?.error === 'string' ? data.error.trim()
    : (typeof data?.error?.message === 'string' ? data.error.message.trim()
      : (typeof data?.message === 'string' ? data.message.trim() : ''));
  if (_CP_JA.test(reason)) return reason;
  if (_CP_JA.test(msg)) return msg;
  const norm = (s) => s.toLowerCase().replace(/[\s-]+/g, '_');
  for (const s of [reason, code, msg]) {
    if (s && _CP_RUN_REASONS[norm(s)]) return _CP_RUN_REASONS[norm(s)];
  }
  const hay = `${reason} ${code} ${msg}`.toLowerCase();
  if (/pause/.test(hay)) return '一時停止中です';
  if (/running|in[_\s-]?progress|already[_\s-]?(queued|pending|active)|pending\s+task/.test(hay)) return 'すでに実行中です';
  if (/cap|budget|spend|quota|limit/.test(hay)) return '今月の予算上限に達しています';
  if (/disabled|not\s+enabled/.test(hay)) return '停止中です';
  if (/unsupported|not\s+supported|no\s+(runnable|scheduled)/.test(hay)) return 'このパイプラインは手動実行に対応していません';
  return reason || msg || '現在は実行できません';
}

/* One status per card, in the order the operator acts on it: off, needs a look, fine. A card
   "needs a look" when its last run failed, or when at least 3 runs finished this week and a fifth
   or more of them failed — one failure among two runs is noise, not a trend. */
function _cpState(p) {
  if (_cpIsPaused(p)) return ['off', '停止中'];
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

function _cpCard(p, jpyPerUsd, now, ui = {}) {
  const [name, cadence] = _CP_NAMES[p.id] ?? [p.title || p.id, p.cadence || ''];
  const [tone, label] = _cpState(p);
  const paused = p.paused === true;
  const stopped = _cpIsPaused(p);
  const running = _cpIsRunning(p);
  const busy = Boolean(ui.busyId && ui.busyId === p.id);
  const runDisabled = busy || stopped || running;
  const er = p.errorRate7d ?? { failed: 0, total: 0, rate: 0 };
  const last = p.lastRun;
  const failedLast = _CP_FAILED.has(last?.status);
  const spend = (s) => (s?.tracked === false ? '未計測' : _cpYen(s?.jpy));
  const cardErr = ui.error && ui.errorId === p.id ? `<div class="cp-err" role="alert">${esc(ui.error)}</div>` : '';
  return `<article class="cp-card is-${tone}">
    <div class="cp-hd"><b>${esc(name)}</b><span class="cp-pill is-${tone}">${label}</span></div>
    <div class="cp-cadence">${esc(cadence)}</div>
    <dl class="cp-stats">
      <div><dt>最終実行</dt><dd${failedLast ? ' class="is-bad"' : ''}>${last ? `${_cpAgo(last.at, now)} · ${esc(_CP_STATUS[last.status] ?? last.status ?? '—')}` : '—'}</dd></div>
      <div><dt>エラー（7日）</dt><dd${tone === 'bad' && er.failed ? ' class="is-bad"' : ''}>${er.total ? `${er.failed}/${er.total}（${Math.round((er.rate ?? 0) * 100)}%）` : '—'}</dd></div>
      <div><dt>費用 7日 / 30日</dt><dd>${p.spend7d?.tracked === false ? '<small>未計測</small>' : `${spend(p.spend7d)}<small> / ${spend(p.spend30d)}</small>`}</dd></div>
    </dl>
    ${failedLast && last.error ? `<div class="cp-err">${esc(last.error)}</div>` : ''}
    ${_cpCanPause(p) ? `<div class="cp-acts">
      <button type="button" class="ws-btn${paused ? ' is-pri' : ''}" data-pipeline-id="${esc(p.id)}" onclick="_cpPause(this.dataset.pipelineId,${!paused})"${busy ? ' disabled' : ''}>${paused ? '再開' : '一時停止'}</button>
      <button type="button" class="ws-btn${stopped ? '' : ' is-pri'}" data-pipeline-id="${esc(p.id)}" onclick="_cpRunNow(this.dataset.pipelineId)"${runDisabled ? ' disabled' : ''}>今すぐ実行</button>
    </div>` : ''}
    ${cardErr}
    ${_cpDrawer(p, jpyPerUsd, now)}
  </article>`;
}

/* data: the /api/pipelines body. Returns the HTML for #cp-body. */
function _cpRender(data, now = Date.now(), ui = {}) {
  const list = data?.pipelines ?? [];
  const err = ui.error && (!ui.errorId || !list.some((p) => p.id === ui.errorId))
    ? `<div class="bud-notice is-bad">${esc(ui.error)}</div>` : '';
  if (!list.length) return `${err}<div class="bud-empty">パイプラインの情報がまだありません</div>`;
  const rate = Number(data.jpyPerUsd) || 150;
  const loose = data.unassignedAgents ?? [];
  return `${err}<div class="cp-grid">${list.map((p) => _cpCard(p, rate, now, ui)).join('')}</div>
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

const _cpUi = { busyId: '', error: '', errorId: '' };
let _cpLoadedAt = 0;
let _cpData = null;   // last /api/pipelines body, shared with 今日's health card

function _cpPaint() {
  const body = document.getElementById('cp-body');
  if (body && _cpData) body.innerHTML = _cpRender(_cpData, Date.now(), _cpUi);
  const today = document.getElementById('today-health');
  if (today) today.innerHTML = _todayHealthHtml(_cpData, _wsData, _wsUiState());
}

async function _fetchPipelines() {
  const res = await fetch(apiUrl('/api/pipelines'), { headers: _authHeaders() });
  if (res.status === 401) { _handleUnauthorized(); return false; }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
  _cpData = data;
  _cpLoadedAt = Date.now();
  _cpPaint();
  return true;
}

async function _loadPipelines(force = false) {
  if (!_cpMount()) return;
  const body = document.getElementById('cp-body');
  // The page is opened often and the numbers move slowly; refetch at most once a minute unless asked.
  if (!force && Date.now() - _cpLoadedAt < 60_000 && body.innerHTML) return;
  _loadWorkstations();
  if (!body.innerHTML) body.innerHTML = '<div class="bud-empty">読み込み中…</div>';
  _cpUi.error = '';
  _cpUi.errorId = '';
  try {
    await _fetchPipelines();
  } catch (e) {
    body.innerHTML = `<div class="bud-notice is-bad">パイプラインを読み込めませんでした（${esc(e.message)}）。
      <button type="button" class="cp-refresh" onclick="_loadPipelines(true)">もう一度</button></div>`;
  }
}

async function _cpPause(id, paused) {
  if (!id || _cpUi.busyId) return;
  _cpUi.error = '';
  _cpUi.errorId = '';
  _cpUi.busyId = id;
  _cpPaint();
  let failed = '';
  try {
    const res = await fetch(apiUrl(`/api/pipelines/${encodeURIComponent(id)}/pause`), {
      method: 'POST',
      headers: { ..._authHeaders(), 'Content-Type': 'application/json' },
      body: JSON.stringify({ paused: Boolean(paused) }),
    });
    if (res.status === 401) { _cpUi.busyId = ''; _cpPaint(); _handleUnauthorized(); return; }
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
    _cpUi.busyId = '';
    await _fetchPipelines();
    return;
  } catch (e) {
    failed = e.message;
  }
  _cpUi.busyId = '';
  _cpUi.error = `${paused ? '一時停止' : '再開'}できませんでした（${failed}）`;
  _cpPaint();
}

async function _cpRunNow(id) {
  if (!id || _cpUi.busyId) return;
  _cpUi.error = '';
  _cpUi.errorId = '';
  _cpUi.busyId = id;
  _cpPaint();
  let failed = '';
  let conflict = false;
  try {
    const res = await fetch(apiUrl(`/api/pipelines/${encodeURIComponent(id)}/run-now`), {
      method: 'POST',
      headers: { ..._authHeaders(), 'Content-Type': 'application/json' },
      body: '{}',
    });
    if (res.status === 401) { _cpUi.busyId = ''; _cpPaint(); _handleUnauthorized(); return; }
    const data = await res.json().catch(() => ({}));
    if (res.status === 409) {
      conflict = true;
      failed = _cpRunNowReasonJa(data);
    } else if (!res.ok) {
      throw new Error(data.error || `HTTP ${res.status}`);
    } else {
      _cpUi.busyId = '';
      await _fetchPipelines();
      return;
    }
  } catch (e) {
    failed = e.message;
  }
  _cpUi.busyId = '';
  if (conflict) {
    const ok = await _fetchPipelines().catch(() => true);
    if (ok === false) return;
  }
  _cpUi.errorId = id;
  _cpUi.error = `実行できませんでした（${failed}）`;
  _cpPaint();
}

/* ═══════════════════════════════════════════════════════════
   ワークステーション — the Mac job runner (hachi-core src/routes/workstations.js, MAC-RUNNER.md).

   Compact card on the page: Mac name, status dot + pill (no heartbeat for 2 minutes reads as
   offline whatever the stored status says), one line for the running or last job, one primary
   action (実行 when online/offline, 再開 when paused, トークン再発行 when revoked, 登録 when no Mac),
   and 詳細 ›. Tapping opens the detail sheet (#detail-overlay) holding everything from PR #71:
   stats, browser check form (URL + viewport), previous result + screenshot, the last 20 jobs with
   cancel on queued ones, Pause / Resume, and settings (token rotate/revoke, requesters, limits).

   Every route needs a requester on system_config/workstations; anyone else gets 403 and sees a
   one-line note instead. Tokens come back once, from register and reissue, and are shown once.
   _wsRender and _wsSheet are pure, like _cpRender, so scripts/smoke-render.js runs them on stubs.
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
const _wsWhat = (j) => (j.type === 'browser-check' ? _wsHost(j.params?.url) : `${j.type ?? ''} ${j.params?.repo ?? ''}`.trim());

function _wsState(ws, paused, now) {
  if (ws.status === 'revoked') return ['bad', '失効済み'];
  if (paused || ws.status === 'paused') return ['warn', '一時停止中'];
  if (!(now - _wsMs(ws.lastSeenAt) <= _WS_OFFLINE_MS)) return ['off', 'オフライン'];
  return ['ok', 'オンライン'];
}

function _wsNotices(ui) {
  const token = ui.token ? `<div class="bud-notice">新しいトークン（この画面でのみ表示）: <code class="mono ws-token">${esc(ui.token)}</code>
      <br>Mac の config.json に貼り付けてください。閉じると二度と表示されません。</div>` : '';
  const err = ui.error ? `<div class="bud-notice is-bad">${esc(ui.error)}</div>` : '';
  return token + err;
}

function _wsMeta(data, ui, now) {
  const list = data?.workstations ?? [];
  const jobs = data?.jobs ?? [];
  const paused = data?.paused === true;
  const ws = list.find((w) => w.status !== 'revoked') ?? list[0] ?? null;
  if (!ws) return { list, jobs, paused, ws: null };
  const [tone, label] = _wsState(ws, paused, now);
  const day = _wsDay(now);
  const perDay = data.limits?.perRequesterDay?.['browser-check'] ?? 20;
  const today = jobs.filter((j) => j.type === 'browser-check' && j.day === day && (!ui.me || j.requestedBy === ui.me)).length;
  const queueMax = data.limits?.queueMax ?? 10;
  const active = jobs.filter((j) => ['queued', 'claimed', 'running'].includes(j.status));
  const queued = active.filter((j) => j.status === 'queued').length;
  const running = active.find((j) => j.status === 'running' || j.status === 'claimed') ?? null;
  const block = ws.status === 'revoked' ? 'このMacのトークンは失効しています（設定から再発行）'
    : queued >= queueMax ? 'キューが上限に達しています'
    : today >= perDay ? `本日の上限（${perDay}件）に達しました` : '';
  const note = block || (tone === 'warn' ? '一時停止中: 依頼はキューに入りますが、再開するまで実行されません'
    : tone === 'off' ? 'Mac がオフラインです: 依頼はキューで待ちます' : '許可リスト外のURLはMac側で拒否されます');
  const others = list.filter((w) => w !== ws);
  return { list, jobs, paused, ws, tone, label, perDay, today, queueMax, active, queued, running, block, note, others };
}

function _wsLine(m, now) {
  if (m.ws.status === 'revoked') return { text: 'このMacのトークンは失効しています（設定から再発行）', bad: true };
  if (m.running) {
    const st = _WS_JOB[m.running.status]?.[1] ?? '実行中';
    const what = _wsWhat(m.running);
    return { text: `${st} · ${what}${m.queued ? ` · 待機 ${m.queued}件` : ''}`, bad: false };
  }
  if (m.queued > 0) {
    const next = m.active[0];
    return { text: `待機中 ${m.queued}件 · ${_wsWhat(next)}`, bad: false };
  }
  const last = m.jobs.find((j) => ['done', 'failed', 'expired', 'cancelled'].includes(j.status));
  if (last) {
    const ago = _wsAgo(last.updatedAt, now);
    const what = _wsWhat(last);
    if (_wsRefused(last)) return { text: `前回 ${ago} · 拒否 · ${what}`, bad: true };
    if (last.status === 'done') {
      const http = last.result?.httpStatus;
      const bad = Number.isFinite(http) && http >= 400;
      return { text: `前回 ${ago} · ${what} · ${http ? `HTTP ${http}` : '完了'}`, bad };
    }
    const st = _WS_JOB[last.status]?.[1] ?? last.status;
    return { text: `前回 ${ago} · ${st} · ${what}`, bad: last.status === 'failed' || last.status === 'expired' };
  }
  return { text: `最終通信 ${_wsAgo(m.ws.lastSeenAt, now)} · まだ実行されていません`, bad: false };
}

function _wsJobRow(j) {
  const [tone, label] = _wsRefused(j) ? ['bad', '拒否'] : (_WS_JOB[j.status] ?? ['wait', j.status ?? '—']);
  const what = _wsWhat(j);
  return `<li class="ws-job">
      <span class="ws-tag is-${tone}">${esc(label)}</span><span class="ws-u" title="${esc(j.error ?? '')}">${esc(what)}</span>
      <span class="ws-who">${esc(j.requestedBy ?? '')}</span>${j.status === 'queued'
        ? `<button type="button" class="ws-x" aria-label="取り消す" onclick="_wsAct('cancel','${esc(j.id)}')">×</button>` : ''}${_wsRefused(j)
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
    ${errs.length ? `<details class="cp-more" data-ws-details="errors"><summary>エラーの詳細（${errs.length}）</summary>
      <ul class="cp-list">${errs.slice(0, 30).map((e) => `<li class="cp-row"><span class="mono ws-err">${esc(e)}</span></li>`).join('')}</ul></details>` : ''}`;
}

function _wsSettings(ws, data, ui) {
  const perDay = data.limits?.perRequesterDay?.['browser-check'] ?? 20;
  const queueMax = data.limits?.queueMax ?? 10;
  return `<details class="cp-more" data-ws-details="settings"><summary>設定（トークン再発行・依頼できる人）</summary>
    ${ws ? `<div class="ws-row ws-set-acts">
      <button type="button" class="ws-btn" onclick="_wsAct('rotate','${esc(ws.id)}')"${ui.busy ? ' disabled' : ''}>トークン再発行</button>
      ${ws.status === 'revoked' ? '' : `<button type="button" class="ws-btn is-danger" onclick="_wsAct('revoke','${esc(ws.id)}')"${ui.busy ? ' disabled' : ''}>トークン失効</button>`}
    </div>` : ''}
    <div class="cp-sub">依頼できる人</div><div class="mono ws-small">${(data.requesters ?? []).map(esc).join(', ') || '—'}</div>
    <div class="cp-sub">上限</div><div class="ws-small">ブラウザ確認 ${perDay}件/人・日 · キュー ${queueMax}件</div>
  </details>`;
}

// The one main action on the Mac card, here and on 今日.
function _wsPrimary(m, ui) {
  const dis = ui.busy ? ' disabled' : '';
  if (m.ws.status === 'revoked') return `<button type="button" class="ws-btn is-pri" onclick="_wsAct('rotate','${esc(m.ws.id)}')"${dis}>トークン再発行</button>`;
  if (m.paused || m.ws.status === 'paused') return `<button type="button" class="ws-btn is-pri" onclick="_wsAct('pause')"${dis}>再開</button>`;
  return `<button type="button" class="ws-btn is-pri" onclick="_wsOpen('run')"${dis}>実行</button>`;
}

/* 今日's second card: is anything broken? Only failed or stopped pipelines get a row; when none
   are, one green line says so. Then the Mac in one row with the same main action as on 運用.
   No pipeline data yet, a 403 or no Mac registered: that part is left out, never shown as an error. */
function _todayHealthHtml(cpData, wsData, ui = {}, now = Date.now()) {
  const row = (tone, title, sub, foot) => `<article class="dg-sum-row is-${tone}">
      <div class="dg-card-main"><div class="dg-card-title"><span class="dg-dot is-${tone}" aria-hidden="true"></span><span class="feed-text">${title}</span></div>
        ${sub ? `<div class="dg-card-sub" title="${esc(sub)}">${esc(sub)}</div>` : ''}</div>
      <div class="dg-card-foot">${foot}</div></article>`;
  const ops = '<button type="button" class="ws-more" onclick="navTo(\'overview\',true)">運用 ›</button>';
  const rows = [];
  const list = cpData?.pipelines ?? [];
  if (list.length) {
    const broken = list.map((p) => [p, _cpState(p)]).filter(([, [tone]]) => tone === 'bad' || tone === 'off');
    for (const [p, [tone, label]] of broken) {
      const [name] = _CP_NAMES[p.id] ?? [p.title || p.id];
      const last = p.lastRun ? `最終実行 ${_cpAgo(p.lastRun.at, now)} · ${_CP_STATUS[p.lastRun.status] ?? '—'}` : '';
      rows.push(row(tone === 'bad' ? 'bad' : 'off', `${esc(name)} · ${label}`, last,
        '<button type="button" class="ws-btn is-pri" onclick="navTo(\'overview\',true)">見る</button>'));
    }
    const fine = list.length - broken.length;
    if (!broken.length) rows.push(row('ok', `パイプライン ${list.length}件すべて正常`, '', ops));
    else if (fine) rows.push(`<div class="dg-sum-foot">他のパイプライン ${fine}件は正常 · ${ops}</div>`);
  }
  if (wsData && !wsData.forbidden) {
    const m = _wsMeta(wsData, ui, now);
    if (m.ws) {
      const line = _wsLine(m, now);
      rows.push(row(m.tone === 'warn' ? 'warn' : m.tone, `${esc(m.ws.name || m.ws.id)} · ${m.label}`, line.text,
        `${_wsPrimary(m, ui)}<button type="button" class="ws-more" onclick="_wsOpen()">詳細 ›</button>`));
    }
  }
  return rows.length ? `<section class="dg-sum-card" aria-label="パイプラインとMac">${rows.join('')}</section>` : '';
}

/* data: the GET /api/workstations body, or { forbidden: true } after a 403.
   ui: { me, url, viewport, token, error, busy } — form state and the one-time token, kept by the loader.
   Renders the compact Mac card: name, status dot + pill, 1-line job status, 1 primary action, 詳細 ›. */
function _wsRender(data, ui = {}, now = Date.now()) {
  if (data?.forbidden) return '<div class="bud-empty">ワークステーション: 依頼権限がありません</div>';
  const notices = _wsNotices(ui);
  const m = _wsMeta(data, ui, now);
  if (!m.ws) {
    return `<section class="ws"><div class="ws-title">ワークステーション</div>${notices}
      <article class="cp-card ws-card">
        <div class="cp-hd"><b>Mac 未登録</b><span class="cp-pill is-off">未登録</span></div>
        <div class="ws-line">名前を付けて登録すると、Mac に設定するトークンが一度だけ表示されます。</div>
        <div class="ws-row"><input id="ws-name" class="ws-input" placeholder="mac-main" maxlength="60" autocomplete="off">
          <button type="button" class="ws-btn is-pri" onclick="_wsAct('register')"${ui.busy ? ' disabled' : ''}>登録</button></div>
      </article></section>`;
  }
  const line = _wsLine(m, now);
  const primary = _wsPrimary(m, ui);
  return `<section class="ws"><div class="ws-title">ワークステーション</div>${notices}
    <article class="cp-card ws-card is-${m.tone}">
      <div class="cp-hd"><b>${esc(m.ws.name || m.ws.id)}</b><span class="cp-pill is-${m.tone}">${m.label}</span></div>
      <div class="ws-line${line.bad ? ' is-bad' : ''}" title="${esc(line.text)}">${esc(line.text)}</div>
      <div class="ws-foot">${primary}<button type="button" class="ws-more" onclick="_wsOpen()">詳細 ›</button></div>
    </article></section>`;
}

/* The tap sheet for the Mac card — every PR #71 control stays reachable in one tap. */
function _wsSheet(data, ui = {}, now = Date.now()) {
  if (data?.forbidden) return '<div class="ws-sheet" id="ws-sheet"><div class="bud-empty">ワークステーション: 依頼権限がありません</div></div>';
  const notices = _wsNotices(ui);
  const m = _wsMeta(data, ui, now);
  if (!m.ws) {
    return `<div class="ws-sheet" id="ws-sheet">
      <div class="ws-sheet-hd"><div class="p-title">ワークステーション</div><span class="cp-pill is-off">未登録</span></div>
      ${notices}<div class="bud-empty">Mac がまだ登録されていません</div></div>`;
  }
  const vp = ui.viewport || '390x844';
  const others = m.others.length
    ? `<div class="ws-small">ほかに ${m.others.length} 台（${m.others.map((w) => esc(w.name || w.id)).join(', ')}）</div>` : '';
  const canRun = !m.block && !ui.busy;
  return `<div class="ws-sheet" id="ws-sheet">
    <div class="ws-sheet-hd">
      <div class="p-title">${esc(m.ws.name || m.ws.id)}</div>
      <span class="cp-pill is-${m.tone}">${m.label}</span>
    </div>
    ${notices}
    <dl class="cp-stats">
      <div><dt>最終通信</dt><dd>${_wsAgo(m.ws.lastSeenAt, now)}</dd></div>
      <div><dt>今日の実行</dt><dd${m.today >= m.perDay ? ' class="is-bad"' : ''}>${m.today}<small> / ${m.perDay}</small></dd></div>
      <div><dt>バージョン</dt><dd>${esc(m.ws.version || '—')}</dd></div>
    </dl>${others}
    <section class="ws-sec">
      <div class="ws-h2">ブラウザ確認</div>
      <input id="ws-url" class="ws-input" type="url" inputmode="url" placeholder="https://" value="${esc(ui.url || '')}" autocomplete="off"${canRun ? ' onkeydown="if(event.key===\'Enter\'){event.preventDefault();_wsAct(\'run\')}"' : ''}>
      <div class="ws-row">
        <div class="cp-toggle">${_WS_VIEWPORTS.map(([v, l]) => `<button type="button" class="${v === vp ? 'on' : ''}" onclick="_wsSetViewport('${v}')">${l}</button>`).join('')}</div>
        <button type="button" class="ws-btn is-pri" onclick="_wsAct('run')"${canRun ? '' : ' disabled'}>実行</button>
      </div>
      <div class="ws-small ws-note${m.block ? ' is-bad' : ''}">${m.note}</div>
    </section>
    <section class="ws-sec">${_wsLast(m.jobs, now)}</section>
    <section class="ws-sec">
      <div class="ws-h2">キュー（${m.active.length} / ${m.queueMax}）</div>
      ${m.jobs.length ? `<ul class="ws-jobs">${m.jobs.slice(0, 20).map(_wsJobRow).join('')}</ul>` : '<div class="bud-empty">待機中のジョブはありません</div>'}
    </section>
    <section class="ws-sec">
      ${m.ws.status === 'revoked' ? '' : `<div class="ws-row">
        <button type="button" class="ws-btn" onclick="_wsAct('pause')"${ui.busy ? ' disabled' : ''}>${m.paused ? '再開' : '一時停止'}</button>
      </div>`}
      ${_wsSettings(m.ws, data, ui)}
    </section>
  </div>`;
}

/* ── load and act ─────────────────────────────────────────── */

const _wsUi = { url: '', viewport: '390x844', token: '', error: '', busy: false };
let _wsData = null;

function _wsUiState() {
  return { ..._wsUi, me: (typeof _currentUser !== 'undefined' && _currentUser?.sub) || '' };
}

function _wsPaint() {
  if (!_wsData) return;
  const ui = _wsUiState();
  const body = document.getElementById('ws-body');
  if (body) body.innerHTML = _wsRender(_wsData, ui);
  const today = document.getElementById('today-health');
  if (today) today.innerHTML = _todayHealthHtml(_cpData, _wsData, ui);
  const ov = document.getElementById('detail-overlay');
  const content = document.getElementById('detail-content');
  if (ov?.classList.contains('open') && content?.querySelector('#ws-sheet')) {
    const openKeys = [...content.querySelectorAll('details[data-ws-details][open]')].map((el) => el.dataset.wsDetails);
    content.innerHTML = _wsSheet(_wsData, ui);
    for (const k of openKeys) {
      const el = content.querySelector(`details[data-ws-details="${k}"]`);
      if (el) el.open = true;
    }
  }
}

function _wsOpen(focus) {
  if (!_wsData) return;
  const ov = document.getElementById('detail-overlay');
  const content = document.getElementById('detail-content');
  if (!ov || !content) return;
  document.getElementById('detail-panel')?.classList.add('panel-wide');
  content.innerHTML = _wsSheet(_wsData, _wsUiState());
  ov.classList.add('open');
  if (focus === 'run') {
    const input = document.getElementById('ws-url');
    if (input) setTimeout(() => input.focus(), 50);
  }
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
  // 今日 reads the Mac too, before 運用 has ever been opened; the card there is mounted when it is.
  const cp = document.getElementById('control-plane');
  if (cp && !document.getElementById('ws-body')) {
    const body = document.createElement('div');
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

/* 今日's health card: pipelines and the Mac, at most once a minute unless asked. A failure leaves
   the card as it was; 運用 is where the error is shown. */
let _todayHealthAt = 0;
async function _loadTodayHealth(force = false) {
  if (!force && Date.now() - _todayHealthAt < 60_000) return;
  _todayHealthAt = Date.now();
  await Promise.allSettled([
    _wsFetch('/api/pipelines').then((d) => { if (!d.forbidden) _cpData = d; }),
    _loadWorkstations(),
  ]);
  const today = document.getElementById('today-health');
  if (today) today.innerHTML = _todayHealthHtml(_cpData, _wsData, _wsUiState());
}

function _wsSetViewport(v) {
  _wsUi.url = document.getElementById('ws-url')?.value ?? _wsUi.url;
  _wsUi.viewport = v;
  _wsPaint();
}

async function _wsAct(kind, id) {
  const urlEl = document.getElementById('ws-url');
  if (urlEl) _wsUi.url = urlEl.value.trim();
  const name = document.getElementById('ws-name')?.value.trim();   // read before _wsPaint redraws the card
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
