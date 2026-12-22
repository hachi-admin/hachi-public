/* Bumped with every change to a cached asset — see scripts/check-asset-version.js. */
const DASH_BUILD = '188';

/* ═══════════════════════════════════════════════════════════
   app.js — hachi Dashboard (static GitHub Pages edition)
   Auth: GitHub OAuth → JWT stored in localStorage.
   API_BASE read from ?api=... URL param; no key in URLs.
   Local dev (no ?api=): direct /api/... calls, no auth guard.
   ═══════════════════════════════════════════════════════════ */

/* ── Config from URL ─────────────────────────────────────── */
const _params = new URLSearchParams(window.location.search);
// Persist api= param so the URL is bookmarkable without query strings.
// Default to the production Cloud Run URL so no manual setup is needed.
const _DEFAULT_API = 'https://hachi-core-685554938840.asia-northeast1.run.app';
const API_BASE = (_params.get('api') || localStorage.getItem('nogem-api') || _DEFAULT_API).replace(/\/$/, '');
if (_params.get('api')) localStorage.setItem('nogem-api', _params.get('api')); // persist override

// If /auth/callback redirected here with ?token=, store it and clean the URL.
(function _handleAuthReturn() {
  const token = _params.get('token');
  if (!token) return;
  localStorage.setItem('dash-jwt', token);
  const clean = new URL(window.location.href);
  clean.searchParams.delete('token');
  window.history.replaceState({}, '', clean.toString());
})();

function _jwt()         { return localStorage.getItem('dash-jwt') || ''; }
function _authHeaders() { const j = _jwt(); return j ? { Authorization: `Bearer ${j}` } : {}; }
function apiUrl(path)   { return `${API_BASE}${path}`; }

function _jwtPayload() {
  const jwt = _jwt();
  if (!jwt) return null;
  try {
    const part = jwt.split('.')[1];
    return JSON.parse(atob(part.replace(/-/g, '+').replace(/_/g, '/')));
  } catch { return null; }
}

function _renderUserPill() {
  const p = _jwtPayload();
  const nameEl    = document.getElementById('user-name');
  const avatarEl  = document.getElementById('user-avatar');
  const detailN   = document.getElementById('user-detail-name');
  const detailL   = document.getElementById('user-detail-login');
  if (!nameEl) return;
  if (!p) { nameEl.textContent = '—'; return; }
  if (avatarEl && p.avatar) {
    avatarEl.src = `${p.avatar}&s=60`;
    avatarEl.style.display = '';
    nameEl.style.display = 'none';
    const pillBtn = document.getElementById('user-pill');
    // Sizing lives in the stylesheet. These inline overrides fought it: the button became a
    // 36px circle while the image kept its own box, so the photo read as a rounded square.
    if (pillBtn) pillBtn.classList.add('has-avatar');
  } else {
    nameEl.textContent = p.name || p.sub || '—';
  }
  if (detailN) detailN.textContent = p.name || p.sub || '—';
  if (detailL) detailL.textContent = `@${p.sub || ''}`;
}

function logoutUser() {
  if (window.HachiXAffiliate?.isActive()) { window.HachiXAffiliate.signOut(); window.HachiXAffiliate.refresh(); return; }
  localStorage.removeItem('dash-jwt');
  if (API_BASE) window.location.href = `${API_BASE}/auth/login?return=${encodeURIComponent(window.location.href)}`;
  else window.location.reload();
}

function _handleForbidden(msg) {
  document.body.innerHTML = `
    <div style="display:flex;flex-direction:column;align-items:center;justify-content:center;min-height:100vh;gap:14px;background:var(--bg);font-family:inherit;text-align:center;padding:24px">
      <div style="font-size:2.5rem">🚫</div>
      <div style="font-weight:800;color:var(--txt);font-size:1.1rem">アクセス拒否</div>
      <div style="color:var(--m);font-size:13px;max-width:340px">${esc(msg || 'このダッシュボードへのアクセス権がありません。')}</div>
      <div style="color:var(--m2);font-size:11px">ダッシュボードのオーナーに GitHub ユーザー名を許可リストへ追加するよう依頼してください。</div>
      <button onclick="logoutUser()" style="margin-top:8px;padding:10px 22px;border-radius:10px;border:none;background:var(--surf);box-shadow:var(--sh-sm);color:var(--acc);font-weight:700;cursor:pointer;font-family:inherit">別のアカウントでサインイン</button>
    </div>`;
}

let _currentUser = _jwtPayload();

// Verify JWT with backend on load; redirect to OAuth if missing or invalid.
async function _ensureAuth(isCurrent = () => true) {
  if (!API_BASE) return true; // local dev — no auth required
  if (!_jwt()) {
    window.location.href = `${API_BASE}/auth/login?return=${encodeURIComponent(window.location.href)}`;
    return false;
  }
  try {
    const res = await fetch(apiUrl('/auth/verify'), { headers: _authHeaders() });
    if (!isCurrent()) return false;
    if (res.status === 403) { _handleForbidden(); return false; }
    if (!res.ok) { _handleUnauthorized(isCurrent); return false; }
    const { user } = await res.json();
    if (!isCurrent()) return false;
    _currentUser = user;
  } catch {
    // network error — proceed, API calls will 401 if truly invalid
  }
  return true;
}

// On 401 from any API call: clear JWT and redirect to re-auth.
function _handleUnauthorized(isCurrent = () => true) {
  localStorage.removeItem('dash-jwt');
  if (API_BASE) {
    document.body.innerHTML = `<div style="display:flex;align-items:center;justify-content:center;min-height:100vh;background:var(--bg);font-family:inherit;color:var(--m);font-size:13px">セッションが期限切れです — ログインページへ移動します…</div>`;
    setTimeout(() => { if (isCurrent()) window.location.href = `${API_BASE}/auth/login?return=${encodeURIComponent(window.location.href)}`; }, 1200);
  }
}

/* ── Global state (populated after fetch) ─────────────────── */
let AVATARS = {}, DQ_AVATARS = {}, DQ_TYPE_MAP = {}, DQ_COLORS = {};
let REGISTRY = [], DETAIL_DATA = {}, TASK_STATS = { recent:[], upcoming:[], byDay:{}, byType:{} };
let ALL_BY_STATUS = {}, SOURCES = [], COSTS = {}, PRIVILEGE_MATRIX = {}, LEVEL_OVERRIDES = {};
let FORCE_FLASH = false, INTENSITY_MODE = 'balanced', ACTIVE_PROVIDER = 'gemini', PROJECT_LANG = 'JP';
let PANEL_PREFS = {}, COST_BY_DAY = {}, LAST_7_KEYS = [], COST_BY_AGENT_7D = {};
let LOCATION_PROFILE = null;
const SCALE = 6, DS = 8;
const AGENT_SOURCE_DOMAINS = { 'news-agent':'news', 'scout-agent':'scout' };

const TASK_TO_AGENT_ID = {
  deep_context:'context-agent', wiki_lint:'lint-agent', develop:'dev-agent',
  review:'review-agent', db_audit:'db-audit-agent', content:'drafting-agent',
  content_review:'editorial-agent', plan:'orchestrator', scout:'scout-agent',
};
const TASK_MODEL_MAP = {
  deep_context:'flash', wiki_lint:'flash', review:'flash', db_audit:'flash',
  develop:'pro', content:'pro', content_review:'pro', plan:'pro', scout:'pro',
};
const LV_COLORS = ['','#64748B','#38BDF8','#A78BFA','#F97316','#EF4444'];
const LV_NAMES = ['','Utility','Responder','Producer','Orchestrator','Builder'];
const FLOWS = [
  {name:'Daily Intelligence', color:'#60A5FA', agents:['news-agent','context-agent','lint-agent','scout-agent']},
  {name:'Development',        color:'#F97316', agents:['orchestrator','dev-agent','review-agent']},
  {name:'Content Pipeline',   color:'#A78BFA', agents:['orchestrator','structure-agent','drafting-agent','editorial-agent']},
  {name:'On-demand',          color:'#34D399', agents:['chat-agent','slide-agent','summary-agent']},
];

/* ═══════════════════════════════════════════════════════════
   BOOTSTRAP — load data then render
══════════════════════════════════════════════════════════════ */
/* ═══════════════════════════════════════════════════════════
   PRESENCE
══════════════════════════════════════════════════════════════
   A number that snaps from 0 to 50 is read as "the page rendered". The same number counting up
   is read as "this is the value". The difference costs one animation frame loop and is most of
   what separates a control room from a report. */

/** Count an element's number up to its value. Honours reduced-motion by simply setting it. */
function countUp(el, to, { duration = 620 } = {}) {
  if (!el) return;
  const target = Number(to) || 0;
  if (matchMedia('(prefers-reduced-motion:reduce)').matches || target === 0) {
    el.textContent = String(target); return;
  }
  const from = Number(el.dataset.shown ?? 0);
  el.dataset.shown = String(target);
  const t0 = performance.now();
  const step = (now) => {
    const p = Math.min(1, (now - t0) / duration);
    // Ease-out: fast at first, settling on the value rather than crawling to it.
    const v = from + (target - from) * (1 - (1 - p) ** 3);
    el.textContent = String(Math.round(v));
    if (p < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
  // The animation is decoration; the number is not. If frames never run — a background tab, a
  // throttled renderer, a headless browser — the value must still be right, so the end state is
  // written unconditionally rather than depending on the last frame arriving.
  setTimeout(() => { el.textContent = String(target); }, duration + 90);
}

/** Animate every counter inside a container that carries data-count. */
function _animateCounters(root = document) {
  root.querySelectorAll('[data-count]').forEach((el) => countUp(el, el.dataset.count));
}

/** Mark rows that were not in the feed last render, so new work announces itself once. */
const _seenFeedIds = new Set();
let _dashboardLoadGeneration = 0;
function _markNewFeedRows(selector = '#task-feed .feed-item') {
  const first = _seenFeedIds.size === 0;
  document.querySelectorAll(selector).forEach((el) => {
    const id = el.dataset.id || el.textContent.slice(0, 40);
    if (!_seenFeedIds.has(id)) {
      _seenFeedIds.add(id);
      // Nothing is "new" on the first paint — everything would flash at once and mean nothing.
      if (!first) el.classList.add('is-new');
    }
  });
}

async function loadDashboard() {
  if (window.HachiXAffiliate?.isActive()) {
    window._dashInvalidate?.();
    window.HachiXAffiliate.refresh();
    return;
  }
  const loadGeneration = ++_dashboardLoadGeneration;
  const isCurrent = () => loadGeneration === _dashboardLoadGeneration && !window.HachiXAffiliate?.isActive();
  if (!isCurrent()) return;
  if (!await _ensureAuth(isCurrent) || !isCurrent()) return;
  _renderUserPill();
  document.getElementById('refresh-btn')?.classList.add('busy');

  const loaderId = '_dash-load-overlay';
  const isInitial = !document.getElementById(loaderId);

  if (isInitial) {
    // First load — show skeleton placeholders so the page feels populated immediately
    _renderLoadingSkeletons();
  } else {
    // Re-fetch — show a subtle full-page overlay that fades out on completion
    const loader = document.getElementById(loaderId);
    loader.style.opacity = '.85';
    loader.style.display = 'flex';
  }

  try {
    const res = await fetch(apiUrl('/api/dashboard-data'), { headers: _authHeaders() });
    if (!isCurrent()) return;
    if (res.status === 401) { _handleUnauthorized(isCurrent); return; }
    if (res.status === 403) {
      const body = await res.json().catch(() => ({}));
      if (!isCurrent()) return;
      _handleForbidden(body.error || 'Your account is not authorized for this dashboard.');
      return;
    }
    if (!res.ok) throw new Error(`HTTP ${res.status} ${res.statusText}`);
    const data = await res.json();
    if (!isCurrent()) return;
    _applyData(data);
    _renderAll(data);

    // Create the re-fetch overlay now (hidden); it won't appear until next loadDashboard()
    if (isInitial && !document.getElementById(loaderId)) {
      const loader = document.createElement('div');
      loader.id = loaderId;
      loader.className = 'dash-loading';
      loader.style.cssText = 'position:fixed;inset:0;z-index:200;background:var(--bg);display:none';
      loader.innerHTML = '<div class="dash-loading-spinner"></div><div class="dash-loading-text">読み込み中…</div>';
      document.body.appendChild(loader);
    }
  } catch (err) {
    if (!isCurrent()) return;
    const errEl = document.querySelector('.page.active') || document.querySelector('.page');
    if (errEl) errEl.innerHTML = `
      <div class="dash-error">
        <div class="dash-error-title">ダッシュボードの読み込みに失敗しました</div>
        <div class="dash-error-msg">${esc(err.message)}</div>
        <div class="dash-error-hint">
          バックエンド <code>${API_BASE}</code> に接続できることを確認してください。<br>
          別のバックエンドを使用する場合は <code>?api=https://your-cloud-run-url</code> をURLに追加してください。
        </div>
        <button class="save-btn" style="margin-top:14px" onclick="loadDashboard()">再試行</button>
      </div>`;
  } finally {
    // Fade out the re-fetch overlay smoothly
    const loader = document.getElementById(loaderId);
    if (loader && loader.style.display !== 'none') {
      loader.style.opacity = '0';
      setTimeout(() => { loader.style.display = 'none'; loader.style.opacity = '.85'; }, 320);
    }
  }
}

function _renderLoadingSkeletons() {
  const grid = document.getElementById('agent-grid');
  if (grid) {
    grid.classList.remove('loaded');
    grid.innerHTML = Array.from({length: 8}, () =>
      `<div class="acard skel"><div class="skel-av"></div>` +
      `<div class="skel-line" style="height:11px;width:65%;margin:10px auto 6px"></div>` +
      `<div class="skel-line" style="height:9px;width:45%;margin:0 auto 4px"></div></div>`
    ).join('');
  }
  const kpi = document.getElementById('kpi-row');
  if (kpi) {
    kpi.innerHTML = Array.from({length: 4}, () =>
      `<div class="kpi-card skel">` +
      `<div class="skel-line" style="height:11px;width:55%;margin-bottom:8px"></div>` +
      `<div class="skel-line" style="height:22px;width:40%"></div></div>`
    ).join('');
  }
}

function _applyData(d) {
  AVATARS          = d.avatars         || {};
  DQ_AVATARS       = d.dqAvatars       || {};
  DQ_TYPE_MAP      = d.dqTypeMap       || {};
  DQ_COLORS        = d.dqColors        || {};
  REGISTRY         = d.registry        || [];
  DETAIL_DATA      = d.detailData      || {};
  TASK_STATS       = d.taskStats       || { recent:[], upcoming:[], byDay:{}, byType:{} };
  ALL_BY_STATUS    = d.allByStatus     || {};
  SOURCES          = d.sources         || [];
  COSTS            = d.costs           || {};
  PRIVILEGE_MATRIX = d.privilegeMatrix || {};
  LEVEL_OVERRIDES  = d.levelOverrides  || {};
  FORCE_FLASH      = !!d.forceFlash;
  INTENSITY_MODE   = d.intensityMode   || 'balanced';
  ACTIVE_PROVIDER  = d.activeProvider  || 'gemini';
  PROJECT_LANG     = d.language        || 'JP';
  _syncLangUI();
  PANEL_PREFS      = d.panelPrefs      || {};
  COST_BY_DAY      = d.costByDay       || {};
  LAST_7_KEYS      = d.last7Keys       || [];
  COST_BY_AGENT_7D = d.costByAgent7d   || {};
  LOCATION_PROFILE = d.locationProfile || null;
  // Side-load data referenced by render helpers
  window._inboxData      = d.inbox         || { pending:[], done:[], ignored:[] };
  window._factChecks     = d.factChecks    || [];
  // Measured daily by the cost report; null until it has run at least once.
  window._storageUsage   = d.storageUsage  || null;
  window._knowledgeData  = d.knowledgeData || {};
  window._routingRows    = d.routing?.rows || [];
  // Presence: counters animate to their value and genuinely new feed rows announce themselves.
  // Done here rather than inside each renderer so every panel gets it without remembering to.
  document.getElementById('refresh-btn')?.classList.remove('busy');
  // The header dot is the one always-visible sign that something is actually running. Green and
  // pulsing when an agent is working, grey when the system is merely up.
  const anyRunning = Object.values(DETAIL_DATA || {}).some((a) => a?.status === 'running');
  const dot = document.getElementById('live-dot');
  if (dot) {
    dot.className = `live-dot ${anyRunning ? 'on' : 'off'}`;
    // The asset version, so "am I looking at the new build?" is answerable by long-pressing the
    // dot rather than by diffing files against the server.
    dot.title = `${anyRunning ? '稼働中' : '待機中'} · build ${DASH_BUILD}`;
  }
  requestAnimationFrame(() => { _animateCounters(); _markNewFeedRows(); });

}

function _renderAll(d) {
  window._allChannels = d.channels || [];
  _renderAgentStatsBox();
  _renderAgentGrid();
  document.getElementById('agent-grid')?.classList.add('loaded');
  _renderKpiRow();
  _renderChannelCards(d.channels || []);
  if (d.routing) _renderRoutingTable(d.routing.rows || [], d.channels || []);
  _renderCostStrip();
  _renderTaskFeed();
  if (_activePage === 'tasks') _loadTodaySummary();
  _renderKnowledge();
  _renderInbox();
  _renderAnalytics();
  _renderSettings(d.channels || []);
  _syncProviderUI();
  _renderLocationPill();
  _renderFlashList();
  _renderBadges();
  _renderDocsTree(d.docs || []);
  _initCharts();
  _startAvatarAnimations();
}

/* ═══════════════════════════════════════════════════════════
   NAVIGATION
══════════════════════════════════════════════════════════════ */
let _activePage = 'tasks';
let _xRouteActive = location.hash === '#xentry';
let _navGeneration = 0;

/* ═══════════════════════════════════════════════════════════
   KEYBOARD ACTIVATION
   Several surfaces are clickable divs (cards, KPI tiles, queue rows). A div is
   not focusable or activatable by keyboard, so any element marked
   role="button" is activated here on Enter/Space — one handler rather than an
   onkeydown attribute repeated on every template.
══════════════════════════════════════════════════════════════ */
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Enter' && e.key !== ' ') return;
  const el = e.target.closest?.('[role="button"]');
  if (!el || el.tagName === 'BUTTON' || el.tagName === 'A') return;
  e.preventDefault();
  el.click();
});

/* ═══════════════════════════════════════════════════════════
   NAVIGATION — five destinations, named by intent
══════════════════════════════════════════════════════════════
   The dashboard had ten pages behind four pills and a ⋯ drawer, which meant the article
   pipeline — the thing this system exists to run — sat seven tabs deep inside ソース. Pages are
   now grouped by what you came to do. A destination holding one page shows no sub-navigation;
   the strip only appears where there is a real choice to make. Desktop and mobile read from this
   same table, so the two can no longer drift apart (概要 / エージェント was the same page under
   two names). */
const DESTINATIONS = {
  // 今日 is one screen (案B): decisions go to Tandem, the inbox is folded into it, the calendar
  // lives on as 運用 › 予定 because its schedule edits exist nowhere else (D4).
  today:     { label: '今日', pages: [ ['tasks','ホーム'] ] },
  articles:  { label: '記事', pages: [ ['articles','マガジン'], ['held','確認待ち'], ['note-batches','バッチ'], ['note-import','noteインポート'], ['hero-presets','文字スタイル'], ['image-prompts','画風'] ] },
  knowledge: { label: '知識', pages: [ ['knowledge','情報源'], ['wiki','Wiki'] ] },
  // X BOT is a page of 運用 (outline P4); x-affiliate.js owns its #xentry route and sign-in.
  ops:       { label: '運用', pages: [ ['overview','エージェント'], ['channels','チャンネル'], ['dev','開発'], ['analytics','分析'], ['calendar','予定'], ['x-affiliate','X BOT'] ] },
  system:    { label: '設定', pages: [ ['settings','設定'], ['budget','月間予算'], ['docs','ドキュメント'] ] },
};

// Which page each destination was last left on, so returning to 運用 does not always dump you
// back on the agent grid after you were reading 分析.
const _lastPage = {};
let _activeDest = 'today';

const _destOf = (pageId) =>
  Object.keys(DESTINATIONS).find(d => DESTINATIONS[d].pages.some(([id]) => id === pageId));

/**
 * Accepts either a destination key or a page id — deep links and old call sites both work.
 *
 * `asPage` resolves the one collision in the table above: `articles` is both a destination key and
 * the id of that destination's first page. Resolving destinations first (which is right for a nav
 * pill) meant the カテゴリ sub-tab asked for the *destination*, which restores `_lastPage` — and
 * once 文字スタイル had been visited, `_lastPage.articles` was `hero-presets`. So the tab returned
 * you to the page you were trying to leave, and カテゴリ became unreachable for the rest of the
 * session. Callers that know they mean a page say so.
 */
function navTo(target, asPage = false) {
  // 受信箱 was a page of 今日 and is now a fold on its home; old links and #inbox open the fold.
  if (target === 'inbox') { navTo('tasks', true); _todayOpenLog(); return; }
  const returningFromX = window.HachiXAffiliate?.isActive();
  { const sub = document.getElementById('dest-sub'); if (sub) sub.style.display = ''; }
  // A detail sheet belongs to the page it was opened from; it stayed on top of the next page.
  if (document.getElementById('detail-overlay')?.classList.contains('open')) closeDetail();
  let dest, pageId;
  if (!asPage && DESTINATIONS[target]) {
    dest = target;
    pageId = _lastPage[dest] ?? DESTINATIONS[dest].pages[0][0];
  } else {
    dest = _destOf(target);
    if (!dest) return;
    pageId = target;
  }
  _activeDest = dest;
  _lastPage[dest] = pageId;
  if (pageId === 'x-affiliate') { window.HachiXAffiliate?.open(); return; }
  _activePage = pageId;
  _xRouteActive = false;
  const navGeneration = ++_navGeneration;
  window.HachiXAffiliate?.setActive(false);
  _syncHash(pageId);

  const swap = () => {
    if (navGeneration !== _navGeneration || window.HachiXAffiliate?.isActive()) return;
    document.querySelectorAll('.page').forEach(p => p.classList.toggle('active', p.id === 'page-' + pageId));
    document.querySelectorAll('.nav-pill[data-dest]').forEach(p => { p.classList.toggle('active', p.dataset.dest === dest); p.setAttribute('aria-selected', String(p.dataset.dest === dest)); });
    document.querySelectorAll('.mob-tab[data-dest]').forEach(b => { b.classList.toggle('active', b.dataset.dest === dest); b.setAttribute('aria-selected', String(b.dataset.dest === dest)); });
    _renderDestSub(dest, pageId);
    window.scrollTo({ top: 0, behavior: 'instant' });
  };
  if (document.startViewTransition && !matchMedia('(prefers-reduced-motion:reduce)').matches) {
    // Tapping a second destination before the first transition settles aborts it, and an aborted
    // transition rejects. Nothing is waiting on that promise, so it surfaced as an unhandled
    // rejection in the console on every fast tap — noise that buries a real error.
    document.startViewTransition(swap).finished.catch(() => {});
  } else {
    swap();
  }
  if (returningFromX) loadDashboard();
  _initPage(pageId);
}

// A single-page destination gets no strip at all — a tab bar with one tab is furniture.
function _renderDestSub(dest, pageId) {
  const bar = document.getElementById('dest-sub');
  if (!bar) return;
  const pages = DESTINATIONS[dest]?.pages ?? [];
  if (pages.length < 2) { bar.innerHTML = ''; bar.classList.remove('show'); return; }
  bar.classList.add('show');
  bar.innerHTML = pages.map(([id, label]) =>
    `<button class="dest-sub-btn${id === pageId ? ' active' : ''}" role="tab" aria-selected="${id === pageId}" onclick="navTo('${id}',true)">${label}</button>`
  ).join('');
  _markScrollEdges(bar);
  bar.querySelector('.dest-sub-btn.active')?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
}

/* A strip of tabs wider than the phone scrolls; the fade on the side with more says so (P4: tabs
   fit or scroll visibly). Used by the section strip here and X BOT's tabs in x-affiliate.js. */
function _markScrollEdges(strip) {
  if (!strip) return;
  const mark = () => {
    const more = strip.scrollWidth - strip.clientWidth;
    strip.classList.toggle('more-l', more > 2 && strip.scrollLeft > 2);
    strip.classList.toggle('more-r', more > 2 && strip.scrollLeft < more - 2);
  };
  if (!strip._edgeWatch) {
    strip._edgeWatch = true;
    strip.addEventListener('scroll', mark, { passive: true });
    window.addEventListener('resize', mark, { passive: true });
  }
  requestAnimationFrame(mark);
}
window._markScrollEdges = _markScrollEdges;

// Per-page lazy initialisation, unchanged in behaviour — just moved out of navTo so the
// destination logic above stays readable.
/* global _loadBudget, _loadNoteImport */ // dash/budget.js, loaded before this file
/* global _loadPipelines */ // dash/control-plane.js, loaded before this file
/* global _loadHeld */ // dash/held.js, loaded before this file
/* global _loadNoteBatches */ // dash/note-batches.js, loaded before this file
/* global _loadDevBoard */ // dash/dev-board.js, loaded before this file
function _initPage(pageId) {
  if (pageId === 'analytics') { _initCharts(); _loadAnalytics(); }
  if (pageId === 'docs') _initDocsIfNeeded();
  if (pageId === 'calendar') _loadCalendar();
  if (pageId === 'wiki') _initWikiIfNeeded();
  if (pageId === 'articles') _loadTopics();
  if (pageId === 'hero-presets') _loadHeroPresets();
  if (pageId === 'image-prompts') _loadImagePrompts();
  if (pageId === 'budget') _loadBudget();            // dash/budget.js
  if (pageId === 'note-import') _loadNoteImport();   // dash/budget.js
  if (pageId === 'overview') _loadPipelines();       // dash/control-plane.js
  if (pageId === 'held') _loadHeld();                // dash/held.js
  if (pageId === 'note-batches') _loadNoteBatches(); // dash/note-batches.js
  if (pageId === 'tasks') _loadTodaySummary();
  if (pageId === 'dev') _loadDevBoard();             // dash/dev-board.js
  // 概要 is the section the page opens on, so it has to be populated here too — setSettingsSection
  // only fires when a nav button is clicked.
  if (pageId === 'settings') { _renderSettingsOverview(); _loadContextSettings(); _loadAccessUsers(); _renderSettingsLocation(); }
  if (pageId === 'channels') { _initChannelsPage(); _loadContextSettings(); _renderChannelCtxList(); }
  if (pageId === 'repos') _initReposPage();
}

document.querySelectorAll('.nav-pill[data-dest]').forEach(p => p.addEventListener('click', () => navTo(p.dataset.dest)));

/* The location hash names the current page, so a view can be linked to and survives a reload —
   previously every refresh dropped you back on the first page whatever you were reading. */
function _syncHash(pageId) {
  const h = '#' + pageId;
  if (location.hash !== h) history.replaceState(null, '', h);
}
window.addEventListener('hashchange', () => {
  const id = location.hash.slice(1);
  if (id === 'xentry') {
    const wasX = _xRouteActive;
    _xRouteActive = true;
    // Invalidate auth/data work already in flight before X owns the document.
    _dashboardLoadGeneration += 1;
    if (!wasX) window.HachiXAffiliate?.refresh();
    return;
  }
  if (id && (_xRouteActive || id !== _activePage)) {
    const leavingX = _xRouteActive;
    _xRouteActive = false;
    // Hashes name pages. This matters for `#articles`, which is also a destination key.
    navTo(id, true);
    if (leavingX) loadDashboard();
  }
});
window._dashInvalidate = () => { _dashboardLoadGeneration += 1; _xRouteActive = true; };
const _openAt = location.hash.slice(1);


function toggleDrop(id) {
  const drop = document.getElementById(id);
  if (!drop) return;
  const open = drop.classList.toggle('open');
  if (open) {
    const close = (e) => { if (!drop.contains(e.target)) { drop.classList.remove('open'); document.removeEventListener('click', close); } };
    setTimeout(() => document.addEventListener('click', close), 10);
  }
}

/* ═══════════════════════════════════════════════════════════
   TOAST + CONFIRM HELPERS  (replace blocking alert/confirm)
══════════════════════════════════════════════════════════════ */
function showToast(msg, type = 'info', duration = 3500) {
  const el = document.createElement('div');
  el.className = `toast toast-${type}`;
  el.textContent = msg;
  document.body.appendChild(el);
  requestAnimationFrame(() => el.classList.add('show'));
  setTimeout(() => {
    el.classList.remove('show');
    setTimeout(() => el.remove(), 300);
  }, duration);
}

/* A confirmation is the OS's own dialog (iOS/Android/desktop alert), not an inline banner.
 *
 * The banner was placed next to the button that asked, which kept breaking in ways that looked
 * like a dead button — behind the detail overlay, under the sticky action bar, at the foot of the
 * page — and it looked like nothing else on the phone. The operator asked for the native one
 * (2026-10-11). `targetEl` is kept in the signature for the 18 callers; it is no longer needed.
 * Deferred a tick so the tap that opened it finishes (and its press styling clears) first. */
function showConfirm(msg, onConfirm, _targetEl) {
  setTimeout(() => { if (window.confirm(msg)) onConfirm(); }, 0);
  return () => {};
}

/* ═══════════════════════════════════════════════════════════
   HELPERS
══════════════════════════════════════════════════════════════ */
function relTime(iso) {
  if (!iso) return '';
  const m = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  const en = typeof PROJECT_LANG !== 'undefined' && PROJECT_LANG === 'EN';
  if (m < 1) return en ? 'just now' : 'たった今';
  if (m < 60) return en ? m + 'm ago' : m + '分前';
  const h = Math.round(m / 60); if (h < 24) return en ? h + 'h ago' : h + '時間前';
  return en ? Math.round(h / 24) + 'd ago' : Math.round(h / 24) + '日前';
}
function fmtDate(iso) {
  if (!iso) return '';
  return new Date(iso).toLocaleString('ja-JP', { timeZone:'Asia/Tokyo', month:'2-digit', day:'2-digit', hour:'2-digit', minute:'2-digit' });
}
function cmap(colors) { const [b,a,h,d] = colors; return {0:null,1:b,2:a,3:h,4:d}; }

/* ── Agent identity: colour is type, size is permission ─────────────────────
   The roster is 35 agents. Sorting it by eye needs two properties visible before any text is
   read: what kind of thing this is, and how much it is allowed to do.

   Type drives the avatar's own palette rather than a mark beside it — a coloured rail on the edge
   of a neumorphic card fights the material, which is what the previous attempt did.

   Permission drives size and weight. A level 5 agent can change code and infrastructure; it
   should look heavier than one that may only read. The grid is a fixed 8×8, so mass comes from
   scale and from contrast: higher levels get a deeper shadow colour and a brighter highlight,
   which reads as more solid at the same silhouette. */
const TYPE_HUE = {
  intelligence: '#4C6FE7',
  knowledge:    '#8B5CF6',
  development:  '#0EA5A0',
  content:      '#E0724A',
  other:        '#94A3B8',
};

/** Mix two hex colours. `t` of 0 returns a, 1 returns b. */
function _mix(a, b, t) {
  const p = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  const [ar, ag, ab] = p(a); const [br, bg, bb] = p(b);
  const c = (x, y) => Math.round(x + (y - x) * t).toString(16).padStart(2, '0');
  return `#${c(ar, br)}${c(ag, bg)}${c(ab, bb)}`;
}

/**
 * A 4-colour palette [base, accent, highlight, dark] for an agent, from its type and level.
 * Higher levels are more saturated and more contrasted — the same shape, more weight.
 */
function agentPalette(category, level = 1) {
  const hue = TYPE_HUE[String(category || 'other').toLowerCase()] ?? TYPE_HUE.other;
  const lv = Math.min(5, Math.max(1, Number(level) || 1));
  const strength = (lv - 1) / 4;                       // 0 at L1, 1 at L5
  return [
    _mix(_mix(hue, '#FFFFFF', 0.34 - strength * 0.24), hue, strength * 0.5), // base
    _mix(hue, '#FFFFFF', 0.55 - strength * 0.25),                            // accent
    _mix(hue, '#FFFFFF', 0.80 - strength * 0.20),                            // highlight
    _mix(hue, '#0B1020', 0.34 + strength * 0.30),                            // dark / outline
  ];
}

/** One size for every agent. Level is expressed in the drawing, not in the box — a card grid with
 *  seven different avatar sizes reads as inconsistent rendering rather than as a hierarchy. */
const AVATAR_PX = 64;

/**
 * Redraw a family's art for one specific agent.
 *
 * Two problems this solves. Thirty-five agents share fifteen drawings — `detective` alone covers
 * five — so two cards could be identical but for their names. And permission was expressed as
 * size, which made a level 1 agent look like a rendering mistake beside a level 5.
 *
 * Level now drives how complete the drawing is:
 *
 *   L1  two tones. The silhouette, nothing else.
 *   L2  + highlight.
 *   L3  the art as authored.
 *   L4  + a rim, so the figure reads as lit from its own side.
 *   L5  + a crest above it. Only the agents that can change code and infrastructure wear one.
 *
 * The distinguisher is a 3×3 mark in the lower right, chosen deterministically from the agent id,
 * so two agents sharing a family are never the same image while still reading as relatives.
 */
const _MARKS = [
  [[0,2,0],[2,2,2],[0,2,0]],   // diamond
  [[2,0,2],[0,2,0],[2,0,2]],   // cross-hatch
  [[2,2,2],[2,0,2],[2,2,2]],   // ring
  [[0,0,2],[0,2,2],[2,2,2]],   // wedge
  [[2,2,0],[2,2,0],[0,0,2]],   // block + dot
  [[2,0,0],[0,2,0],[0,0,2]],   // slash
  [[0,2,0],[2,0,2],[0,2,0]],   // lozenge
  [[2,2,2],[0,2,0],[0,2,0]],   // pin
];

function _hash(str) {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return h >>> 0;
}

function agentArt(family, agentId, level = 1, sharedFamily = true) {
  const base = AVATARS[family];
  if (!base?.length) return base;
  const lv = Math.min(5, Math.max(1, Number(level) || 1));
  const n = base.length;
  const g = base.map((row) => [...row]);

  // Completeness. Flattening tones is what makes a low level look like less of a thing without
  // making it look broken.
  if (lv === 1) for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { if (g[y][x] === 2 || g[y][x] === 3) g[y][x] = 1; }
  else if (lv === 2) for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { if (g[y][x] === 3) g[y][x] = 2; }

  // L4: a staff down the right side. An agent that can write to the world outside this system
  // carries something; a rim alone read as a lighting change rather than as rank.
  if (lv >= 4) {
    const col = n - 2;
    for (let y = 3; y < n - 1; y++) if (g[y][col] === 0) g[y][col] = 4;
    for (const [y, x] of [[2, col - 1], [2, col], [2, col + 1], [3, col]]) {
      if (g[y]?.[x] === 0) g[y][x] = 2;   // the head of the staff
    }
  }
  // L5: the staff gains a blade, and a crown sits above the figure. Only the agents that can
  // change code and infrastructure wear one, so the two levels are told apart at a glance rather
  // than by reading the badge.
  if (lv >= 5) {
    const col = n - 2;
    for (const [y, x] of [[1, col - 1], [1, col], [1, col + 1], [2, col - 2], [2, col + 2], [3, col - 1], [3, col + 1]]) {
      if (g[y]?.[x] === 0) g[y][x] = 2;
    }
    const mid = Math.floor(n / 2);
    for (const [y, x] of [[0, mid - 2], [0, mid], [0, mid + 1], [1, mid - 2], [1, mid - 1], [1, mid], [1, mid + 1]]) {
      if (g[y]?.[x] === 0) g[y][x] = 3;   // crown
    }
  }

  // The distinguisher, only where a family is actually shared.
  if (sharedFamily && agentId) {
    const mark = _MARKS[_hash(agentId) % _MARKS.length];
    const oy = n - 4, ox = n - 4;
    for (let y = 0; y < 3; y++) for (let x = 0; x < 3; x++) {
      if (mark[y][x] && g[oy + y]?.[ox + x] === 0) g[oy + y][ox + x] = mark[y][x];
    }
  }
  return g;
}

/* Size-agnostic: the grid states its own resolution. Avatars were 8x8, which was fine at 40px and
   coarse at 72px — a level 5 agent draws nine screen pixels per cell and every edge is a staircase.
   Reading grid.length lets 8 and 16 coexist while they are redrawn. */
function drawGrid(ctx, grid, cm, blink, scale) {
  ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);
  if (!grid?.length) return;
  const n = grid.length;
  const px = (ctx.canvas.width / n);
  for (let y = 0; y < n; y++) for (let x = 0; x < (grid[y]?.length ?? 0); x++) {
    const v = grid[y][x]; const c = (blink && v === 3) ? cm[1] : cm[v];
    if (c) { ctx.fillStyle = c; ctx.fillRect(Math.round(x * px), Math.round(y * px), Math.ceil(px), Math.ceil(px)); }
  }
}

function nextRun(freq) {
  if (!freq) return '';
  const now = new Date(), tj = new Date(now.toLocaleString('en-US', { timeZone:'Asia/Tokyo' }));
  if (freq.includes('On-demand') || freq.includes('Inline')) return '呼ばれたとき';
  if (freq.includes('10 min')) { const m = 10 - tj.getMinutes() % 10; return `約${m}分後`; }
  if (freq.includes('07:0')) {
    const min = freq.includes('07:01') ? 1 : 0, next = new Date(tj);
    next.setHours(7, min, 0, 0); if (next <= tj) next.setDate(next.getDate() + 1);
    const dh = Math.round((next - tj) / 3600000);
    return dh < 1 ? '1時間以内' : dh < 24 ? `約${dh}時間後` : '明日 7:00';
  }
  if (freq.includes('Wed & Sun')) {
    const day = tj.getDay(), du = [3,0].map(t => (t-day+7)%7).sort((a,b)=>a-b)[0] || 7;
    const names = ['日','月','火','水','木','金','土'];
    return du === 0 ? '今日 7:00' : `${du}日後（${names[(day+du)%7]}）`;
  }
  const FREQ_JA = { weekly: '毎週', daily: '毎日', hourly: '毎時', monthly: '毎月', 'bi-weekly': '隔週', biweekly: '隔週' };
  return FREQ_JA[String(freq).toLowerCase()] || freq;
}

/* Which agent owns a task. It was only shown for the handful of types that had an explicit
   mapping, so most rows said nothing — and "whose work is this" is the first question a feed
   raises. The chip takes the agent's own type colour, so the feed and the roster agree. */
function agentChip(taskType) {
  const agentId = TASK_TO_AGENT_ID[taskType];
  const reg = agentId ? REGISTRY.find((r) => r.id === agentId) : null;
  if (!reg) return '';
  const colour = agentPalette(reg.category, reg.level || 1)[0];
  return `<span class="agent-chip" style="color:${colour}" title="${esc(reg.name)} が実行">⬡ ${esc(reg.name)}</span>`;
}

/* Routine work versus everything else.
   A feed mixing "the 09:00 cost report ran" with "someone asked for an article" makes the second
   invisible: the recurring jobs are the overwhelming majority and they are, by design, the ones
   nobody needs to read. Split, not filtered — a routine job that failed still matters. */
const ROUTINE_TYPES = new Set([
  'log_monitor', 'feed_health_check', 'cost_report', 'mail_check', 'db_audit', 'system_audit',
  'wiki_lint', 'note_stats', 'infer_location', 'repo_audit', 'materialize_dashboard_prefs',
]);
/* Japanese labels for task types. The raw type is a code identifier — "materialize dashboard
   prefs" tells you nothing about what ran or whether it mattered. */
const TASK_TYPE_LABELS = {
  log_monitor: 'エラーログの監視', feed_health_check: 'ニュース元の点検', cost_report: 'コストの集計',
  mail_check: 'メールの確認', db_audit: 'データベース点検', system_audit: 'システム点検',
  wiki_lint: 'Wikiの点検', note_stats: 'note反応の集計', infer_location: '現在地の推定',
  repo_audit: 'リポジトリ点検', materialize_dashboard_prefs: 'ダッシュボード利用の集計',
  note_study: 'noteの傾向調査', scout: 'トレンド調査', ingest: '取り込み', develop: '開発',
  review: 'レビュー', content: '記事作成', plan: '毎日の見直し',
  note_import_bundle: 'note取り込みファイルのまとめ', recipe_sample_fill: '画風の見本づくり',
  fact_check_news: 'ニュースのファクトチェック', deep_context: '知識ページの作成',
  category_backfill: 'マガジンの見た目の補完', integrity_audit: '記録の整合性チェック',
  advisor_review: '週次のアドバイス', article_generate: '記事を書く', article_ideas: '記事案を出す',
  article_url_ideas: 'URLから記事案', design_audit: 'デザイン点検', experiment_check: 'A/Bテストの確認',
  efficiency_audit: '費用対効果の点検', topic_scout: 'マガジン候補の調査', import_scout: '海外ネタの調査',
  proposal_expiry: '承認カードの期限処理', news_digest: 'ニュースダイジェスト', visionary: '新しい構想',
};

/* The row's title. Most goals are English prompts written for the agent ("Fact-check today's news
   digest (2026-10-05)") — the Japanese name of the job says the same thing to a person. A goal that
   is already Japanese is kept, and an English one ending in a Japanese subject keeps that subject:
   "Write Note article: 今日のマーケット観察" → 記事を書く：今日のマーケット観察. */
const _JA = /[\u3040-\u30ff\u4e00-\u9fff]/;
function taskTitle(t) {
  const goal = String(t.goal || '').trim();
  const label = TASK_TYPE_LABELS[t.type];
  if (_JA.test(goal.slice(0, 6)) || !label) return goal || label || String(t.type || '').replace(/_/g, ' ');
  const tail = goal.split(/:\s*/).slice(1).join(': ').trim();
  return _JA.test(tail) ? `${label}：${tail}` : label;
}

/* Routine = anything the system queued for itself. Only `source: 'user'` is a request a person
   made — everything else (scheduled jobs, the pipeline's own steps) runs whether or not anyone
   looks, so it belongs in the tile grid, not in a list that asks for attention. */
const isRoutine = (t) => ('source' in t) ? t.source !== 'user'
  : ROUTINE_TYPES.has(t.type) || /^(log_monitor|cost_report|mail_check|note_stats|feed_health)_/.test(String(t.id || ''));

/* ═══════════════════════════════════════════════════════════
   TODAY & OVERVIEW — STATS STRIP
══════════════════════════════════════════════════════════════ */
/* 今日's strip: three numbers that fit a phone without cutting a label. Failures, work in progress
   (running + waiting) and this month's spend; agents, waiting and done live in 分析. monthJpy is
   null until /api/spend answers. */
function _todayStatsHtml(byStatus, monthJpy, lang, capJpy) {
  const t = (_I18N && (_I18N[lang || PROJECT_LANG] || _I18N.JP)) || {};
  const bs = byStatus || {};
  const n = (k) => (bs[k] || []).length;
  const running = n('running');
  const active = running + n('pending');
  const failed = n('failed');
  const yen = Number.isFinite(monthJpy) ? `¥${Math.round(monthJpy).toLocaleString('ja-JP')}` : '—';
  const cap = Number(capJpy) > 0 ? ` / ¥${Math.round(capJpy).toLocaleString('ja-JP')}` : '';
  return `<button type="button" class="dg-stats-strip" onclick="navTo('analytics',true)" aria-label="稼働状況・分析を開く">
    <span class="dg-stats-row is-3">
      <span class="dg-stat"><b class="dg-stat-val${failed > 0 ? ' is-fail' : ' is-zero'}" data-count="${failed}">${failed}</b><i class="dg-stat-lbl">${esc(t['kpi-failed'] || '失敗')}</i></span>
      <span class="dg-stat"><b class="dg-stat-val${active ? '' : ' is-zero'}">${running > 0 ? '<span class="dg-dot is-run" aria-hidden="true"></span>' : ''}<span data-count="${active}">${active}</span></b><i class="dg-stat-lbl">進行中</i></span>
      <span class="dg-stat"><b class="dg-stat-val">${yen}</b><i class="dg-stat-lbl">今月${cap}</i></span>
    </span>
  </button>`;
}

/* 今日's first line (D3): whatever waits on the owner is asked on the Tandem board, so Dash
   links there instead of counting it. Grey dot on purpose: no number to be alarmed by. */
function _todayTandemHtml() {
  return `<a class="dg-sum-card today-tandem" href="https://lucasmasuno.github.io/tandem/?board=hachi" target="_blank" rel="noopener">
    <span class="dg-dot is-off" aria-hidden="true"></span><span class="today-tandem-txt">判断待ちは Tandem で確認</span>
    <span class="today-tandem-go">Tandem を開く ›</span></a>`;
}

/* 次回予定: the next enabled jobs across all pipelines, soonest first, from the /api/pipelines body
   control-plane.js already fetched. Nothing loaded yet: nothing shown. */
function _jstDay(ms) { return new Date(ms + 9 * 3600e3).toISOString().slice(0, 10); }
function _todayUpcomingHtml(cpData, now = Date.now(), limit = 5) {
  const list = cpData?.pipelines;
  if (!Array.isArray(list)) return '';
  const names = typeof _CP_NAMES !== 'undefined' ? _CP_NAMES : {};
  const jobs = [];
  for (const p of list) {
    const chip = names[p.id]?.[0] || p.title || p.id || '';
    for (const j of p.jobs ?? []) {
      const at = Date.parse(j?.nextRunAt);
      if (j?.enabled && Number.isFinite(at) && at >= now - 60_000) jobs.push({ at, label: j.label || TASK_TYPE_LABELS[j.type] || j.type || '', chip });
    }
  }
  jobs.sort((x, y) => x.at - y.at);
  const today = _jstDay(now);
  const todayN = jobs.filter((j) => _jstDay(j.at) === today).length;
  const time = (ms) => {
    const d = new Date(ms + 9 * 3600e3);
    const hm = `${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}`;
    return _jstDay(ms) === today ? hm : `${d.getUTCMonth() + 1}/${d.getUTCDate()} ${hm}`;
  };
  const rows = jobs.slice(0, limit).map((j) => `<li class="today-up-row"><span class="today-up-time">${time(j.at)}</span>
      <span class="today-up-label">${esc(j.label)}</span>${j.chip ? `<span class="today-up-chip">${esc(j.chip)}</span>` : ''}</li>`).join('');
  return `<div class="today-hd"><span>次回予定</span><span>今日 ${todayN}件</span></div>
    ${rows ? `<ul class="dg-sum-card today-up">${rows}</ul>` : '<div class="dg-empty">予定されたジョブはありません</div>'}`;
}

/* 直近の記録: the latest failures, one tap to the task, then a line for the inbox while it holds
   something only a person can fix. No failures is one green line. */
function _todayRecentHtml(failedTasks, inboxPending, limit = 3) {
  const row = (tone, title, sub, onclick) => `<button type="button" class="dg-sum-row today-rec is-${tone}" onclick="${onclick}">
      <span class="dg-card-main"><span class="dg-card-title"><span class="dg-dot is-${tone}" aria-hidden="true"></span><span class="feed-text">${esc(title)}</span></span>
        ${sub ? `<span class="dg-card-sub" title="${esc(sub)}">${esc(sub)}</span>` : ''}</span>
      <span class="today-rec-go" aria-hidden="true">›</span></button>`;
  const rows = [];
  if (inboxPending > 0) rows.push(row('warn', `受信箱の未対応 ${inboxPending}件`, '手元での対応が必要', '_todayOpenLog()'));
  const failed = [...(failedTasks || [])].sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')));
  for (const t of failed.slice(0, limit)) {
    const why = String(t.error || '').split('\n')[0].slice(0, 40);
    const sub = ['失敗', t.updatedAt ? relTime(t.updatedAt) : '', why].filter(Boolean).join(' · ');
    rows.push(row('bad', taskTitle(t), sub, t.id ? `openTaskDetail('${esc(t.id)}')` : '_todayShowFailed()'));
  }
  if (failed.length > limit) rows.push(row('bad', `ほかに失敗 ${failed.length - limit}件`, '', '_todayShowFailed()'));
  if (!failed.length) rows.push(`<div class="dg-sum-row is-ok"><span class="dg-card-main"><span class="dg-card-title"><span class="dg-dot is-ok" aria-hidden="true"></span><span class="feed-text">最近の失敗はありません</span></span></span></div>`);
  return `<section class="dg-sum-card today-recent" aria-label="直近の記録">${rows.join('')}</section>`;
}

let _todayMonthJpy = null;
let _todayCapJpy = null;
let _todayLoadedAt = 0;

function _renderTodaySummary() {
  const stats = document.getElementById('today-stats');
  if (stats) stats.innerHTML = _todayStatsHtml(ALL_BY_STATUS, _todayMonthJpy, PROJECT_LANG, _todayCapJpy);
  const pill = document.getElementById('today-tandem');
  if (pill && !pill.firstChild) pill.innerHTML = _todayTandemHtml();
  const up = document.getElementById('today-upcoming');
  if (up && typeof _cpData !== 'undefined') up.innerHTML = _todayUpcomingHtml(_cpData);
  const inboxN = (window._inboxData?.pending || []).length;
  const recent = document.getElementById('today-recent');
  if (recent) recent.innerHTML = _todayRecentHtml(ALL_BY_STATUS.failed, inboxN);
  const logN = document.getElementById('today-log-n');
  if (logN) logN.textContent = inboxN ? ` 未対応 ${inboxN}件` : '';
  // Open the fold once while something waits; after that it stays as the owner left it.
  const log = document.getElementById('today-log');
  if (log && inboxN && !log.dataset.autoOpened) { log.open = true; log.dataset.autoOpened = '1'; }
}

function _todayOpenLog() {
  const log = document.getElementById('today-log');
  if (!log) return;
  log.open = true;
  log.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

/* The month's spend and cap come from /api/spend, so 今日 asks for it at most once a minute while
   it is open; the pipelines and the Mac are control-plane.js's. A route that fails
   leaves its part out. */
/* global _loadTodayHealth, _cpData, _CP_NAMES */ // dash/control-plane.js, loaded before this file
async function _loadTodaySummary(force = false) {
  if (!force && Date.now() - _todayLoadedAt < 60_000) return;
  _todayLoadedAt = Date.now();
  const get = async (path) => {
    const res = await fetch(apiUrl(path), { headers: _authHeaders() });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return res.json();
  };
  const [spend] = await Promise.allSettled([get('/api/spend'), _loadTodayHealth(force)]);
  const jpy = spend.status === 'fulfilled' ? Number(spend.value?.current?.spentJpy) : NaN;
  if (Number.isFinite(jpy)) _todayMonthJpy = jpy;
  const cap = spend.status === 'fulfilled' ? Number(spend.value?.current?.capJpy) : NaN;
  if (Number.isFinite(cap)) _todayCapJpy = cap;
  _renderTodaySummary();
}

function _todayShowFailed() {
  const chip = document.querySelector('#page-tasks .qcat[data-status="failed"]');
  setTaskFilter(chip, 'failed');
  const all = document.getElementById('today-all');
  if (all) all.open = true;
  document.getElementById('task-feed')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function _renderAgentStatsBox() {
  _renderTodaySummary();
  const box = document.getElementById('agent-stats-box');
  if (!box) return;
  const enabled = Object.values(DETAIL_DATA).filter((d) => d.enabled !== false).length;
  const t = _I18N[PROJECT_LANG] || _I18N.JP;
  const bs = ALL_BY_STATUS || {};
  const n = (k) => (bs[k] || []).length;
  const failedN = n('failed');
  box.innerHTML = `
    <div class="asb-stat" title="${enabled} / ${REGISTRY.length} 有効"><div class="asb-val" data-count="${REGISTRY.length}">0</div><div class="asb-label">${
      enabled < REGISTRY.length ? `${t['stat-agents']}（${REGISTRY.length - enabled}停止）` : t['stat-agents']}</div></div>
    <div class="asb-sep"></div>
    <div class="asb-stat act" role="button" tabindex="0" onclick="openTaskModal('pending')"><div class="asb-val" data-count="${n('pending')}">0</div><div class="asb-label">${t['kpi-pending']}</div></div>
    <div class="asb-stat act" role="button" tabindex="0" onclick="openTaskModal('running')"><div class="asb-val" data-count="${n('running')}">0</div><div class="asb-label">${t['kpi-running']}</div></div>
    <div class="asb-stat act" role="button" tabindex="0" onclick="openTaskModal('completed')"><div class="asb-val" data-count="${n('completed')}">0</div><div class="asb-label">${t['kpi-completed']}</div></div>
    <div class="asb-stat act" role="button" tabindex="0" onclick="openTaskModal('failed')"><div class="asb-val${failedN ? ' fail' : ' is-zero'}" data-count="${failedN}">0</div><div class="asb-label">${t['kpi-failed']}</div></div>
  `;
}

/* ═══════════════════════════════════════════════════════════
   OVERVIEW — AGENT GRID
══════════════════════════════════════════════════════════════ */
/* What each permission level actually permits. Shown on the badge rather than explained in a
   legend nobody opens — the number alone means nothing until you know 5 can change code. */
const _LEVEL_HINT = {
  1: 'L1 観察 — 読むだけ。ツールを使わない',
  2: 'L2 調査 — 検索・取得など外部を読める',
  3: 'L3 執筆 — wiki や Firestore に書ける',
  4: 'L4 運用 — 外部サービスに書き込める',
  5: 'L5 開発 — コードとインフラを変更できる',
};

let _avTheme = localStorage.getItem('avTheme') || 'classic';
let _catFilter = 'all', _lvFilter = null, _trigFilter = null;

function _renderAgentGrid() {
  const grid = document.getElementById('agent-grid');
  if (!grid) return;
  const t = _I18N[PROJECT_LANG] || _I18N.JP;
  const isJP = PROJECT_LANG === 'JP';
  // Ordered by what matters when scanning a roster of 35: how much an agent may do, then what
  // kind of thing it is, then its name. Alphabetical put a level-5 code-writing agent between two
  // observers, which is the least useful arrangement available.
  const TYPE_ORDER = ['Intelligence', 'Knowledge', 'Development', 'Content'];
  const sorted = [...REGISTRY].sort((a, b) =>
    (b.level || 1) - (a.level || 1)
    || (TYPE_ORDER.indexOf(a.category) + 1 || 99) - (TYPE_ORDER.indexOf(b.category) + 1 || 99)
    || String(a.name).localeCompare(String(b.name)));

  // A family used by one agent needs no distinguishing mark; adding one anyway would be noise.
  const famCount = REGISTRY.reduce((m, r) => (m[r.avatar] = (m[r.avatar] || 0) + 1, m), {});

  grid.innerHTML = sorted.map(reg => {
    const d = DETAIL_DATA[reg.id] || {};
    const status = d.status || 'idle';
    const enabled = d.enabled !== false;
    const pct = Math.min(100, Math.round(((d.tokensUsed || 0) / (d.tokenLimit || 1)) * 100));
    // Dash Glass: the bar is ink until it nears its ceiling; only then does a status colour show.
    const barTone = pct > 80 ? ' is-bad' : pct > 50 ? ' is-warn' : '';
    const costEst = (COST_BY_AGENT_7D[reg.id] || 0);
    const trig = (d.trigger || 'interactive');
    const spark = LAST_7_KEYS.map(k => (TASK_STATS.byDay?.[k]?.agentCounts?.[reg.id] || 0)).join(',');
    const displayName = reg.name; // agent names stay English — natural in JP tech context
    const displayDesc = isJP && reg.descJp ? reg.descJp : (reg.desc || '');
    const statusLabel = t[status] || status;
    const catLabel    = t['cat-' + (reg.category || '').toLowerCase()] || reg.category || '';
    // Permission level is the one property that says what this agent is allowed to do to the
    // outside world, and it was buried in a text line. It becomes a corner badge, and the card
    // carries a type colour so a glance sorts the roster without reading.
    const lv = reg.level || 1;
    const cat = (reg.category || 'other').toLowerCase();
    return `<div class="acard acard-typed ${status} ${enabled ? '' : 'disabled'}" data-cat="${esc(cat)}" data-lv="${lv}" role="button" tabindex="0"
      aria-label="${esc(reg.name)} の詳細を開く"
      data-agent="${reg.id}" data-avatar="${reg.avatar || ''}"
      data-colors="${agentPalette(reg.category, lv).join('|')}"
      data-shared="${(famCount[reg.avatar] || 1) > 1 ? 1 : 0}"
      data-category="${reg.category || ''}" data-level="${reg.level || 1}"
      data-trigger="${trig}" data-name="${esc(reg.name)}"
      data-tools="${esc((reg.tools || []).join(','))}"
      data-spark="${spark}" data-tokens="${d.tokensUsed || 0}"
      data-anim="${status}" onclick="openDetail('${reg.id}')">
      <span class="acard-trig" title="起動のしかた">${esc(t['trig-' + trig] || trig)}</span>
      <span class="acard-badge" title="${esc(_LEVEL_HINT[lv] || '')}">
        <span class="acard-dot" aria-hidden="true"></span>L${lv}
      </span>
      <div class="acard-face">
        <canvas class="avatar" width="${AVATAR_PX}" height="${AVATAR_PX}" style="image-rendering:pixelated"></canvas>
      </div>
      <div class="acard-info">
        <div class="acard-name">${esc(displayName)}</div>
        <!-- A name and an unlabelled bar said almost nothing: not what the agent is for, not what
             the bar measures, not what it costs. These four facts answer "what is this, when does
             it run, how close is it to its ceiling, what is it costing me" without opening it. -->
        <div class="acard-desc">${esc(displayDesc)}</div>
        <div class="tok-bar-wrap" title="${(d.tokensUsed || 0).toLocaleString()} / ${(d.tokenLimit || 0).toLocaleString()} tokens"><div class="tok-bar${barTone}" style="width:${pct}%"></div></div>
        <div class="acard-nums">
          <span class="acard-pct" title="使ったトークン / 上限"${pct > 80 ? ' data-hot="1"' : ''}>上限の${pct}%</span>
          <span class="acard-cost" title="直近7日の費用">${costEst > 0 ? '7日 $' + costEst.toFixed(2) : '7日 —'}</span>
        </div>
      </div>
      ${/* One main action: the card opens the agent's sheet, where 有効化 / 無効化 and the rest live.
            The ●/○ toggle in the corner was a second action one mis-tap away from stopping an agent. */ ''}
      <div class="acard-open">${enabled ? '' : `<span class="ws-tag">${esc(t['lbl-disabled'] || '無効')}</span>`}<span class="ws-more">詳細 ›</span></div>
    </div>`;
  }).join('');

  // Sync av-theme buttons
  _syncAvThemeBtns();

  _startAvatarAnimations();
  _applyAgentFilters();
  window.HachiOffice?.render();   // the pixel office above the roster (office.js)
}

function _startAvatarAnimations() {
  document.querySelectorAll('.acard[data-agent]').forEach(card => {
    const cv = card.querySelector('canvas.avatar'); if (!cv) return;
    const ctx = cv.getContext('2d');
    const reg = REGISTRY.find(r => r.id === card.dataset.agent); if (!reg) return;
    const anim = card.dataset.anim; let t0 = 0;
    (function frame(ts) {
      if (!t0) t0 = ts; const e = ts - t0;
      const blink = e % 4200 > 4000;
      let dy = 0, dx = 0;
      if (anim === 'running') dy = Math.round(Math.sin(e/280)*3);
      else if (anim !== 'failed') dy = Math.round(Math.sin(e/1300)*2);
      if (anim === 'failed') dx = Math.round(Math.sin(e/75)*2);
      cv.style.transform = `translate(${dx}px,${dy}px)`;
      if (_avTheme === 'dq') {
        const dqType = DQ_TYPE_MAP[reg.id] || 'scholar';
        const grid = DQ_AVATARS[dqType];
        const cols = DQ_COLORS[dqType] || reg.colors;
        drawGrid(ctx, grid, {0:null,1:cols[0],2:cols[1],3:cols[2],4:cols[3]}, blink, SCALE);
      } else if (_avTheme === 'initials') {
        ctx.clearRect(0,0,cv.width,cv.height);
        ctx.fillStyle = reg.colors[0] || '#888'; ctx.fillRect(0,0,cv.width,cv.height);
        ctx.fillStyle = '#fff'; ctx.font = `bold ${cv.width*.42}px sans-serif`;
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        const initStr = PROJECT_LANG === 'JP' && reg.nameJp ? reg.nameJp.slice(0,1) : (reg.name||'?').slice(0,2).toUpperCase();
        ctx.fillText(initStr, cv.width/2, cv.height/2);
      } else {
        drawGrid(ctx,
          agentArt(card.dataset.avatar, card.dataset.agent, Number(card.dataset.level) || 1, card.dataset.shared === '1'),
          cmap(card.dataset.colors.split('|')), blink);
      }
      if (anim === 'running') { const l = Math.floor((e/55)%48); ctx.fillStyle='rgba(0,0,0,.06)'; ctx.fillRect(0,l,48,2); }
      requestAnimationFrame(frame);
    })();
  });
}

function setAvTheme(t) {
  _avTheme = t; localStorage.setItem('avTheme', t);
  _syncAvThemeBtns();
}
// By data-av, not the label: "A" never matched 'initials', so that choice never showed as picked.
function _syncAvThemeBtns() {
  document.querySelectorAll('.av-theme-btn').forEach(b => b.classList.toggle('active', b.dataset.av === _avTheme));
}

function setCatFilter(el, cat) {
  _catFilter = cat;
  document.querySelectorAll('.cat-tab').forEach(b => b.classList.toggle('active', b === el));
  _applyAgentFilters();
}

// Search was removed: with 30 agents on one screen, scanning beats typing, and the input was one
// more control competing with the grid it filtered.
function _applyAgentFilters() {
  document.querySelectorAll('.acard[data-agent]').forEach(c => {
    const ok = (_catFilter === 'all' || c.dataset.category === _catFilter)
      && (!_lvFilter || +c.dataset.level === _lvFilter)
      && (!_trigFilter || c.dataset.trigger === _trigFilter);
    c.classList.toggle('hidden', !ok);
  });
}

/* ═══════════════════════════════════════════════════════════
   OVERVIEW — KPI + COST STRIP
══════════════════════════════════════════════════════════════ */
/* The four task-state cards moved into the top strip (_renderAgentStats), so one glance answers
   what the system is doing instead of half an answer at the top and half after a scroll. */
/* The four task-state cards moved into the top strip (_renderAgentStats), so one glance answers
   what the system is doing rather than half an answer at the top and half after a scroll.
   The container is removed rather than left empty, so it takes no space. */
function _renderKpiRow() {
  document.getElementById('kpi-row')?.remove();
}

function _renderCostStrip() {
  const today = new Date().toISOString().split('T')[0];
  const dayCost = COST_BY_DAY[today] || 0;
  const el = document.getElementById('day-cost-label');
  if (el) el.textContent = dayCost > 0 ? `Today: $${dayCost.toFixed(4)}` : '';

  const sel = document.getElementById('intensity-select');
  const selS = document.getElementById('intensity-select-s');
  if (sel) sel.value = INTENSITY_MODE;
  if (selS) selS.value = INTENSITY_MODE;

  const fb = document.getElementById('flash-global-btn');
  const fbS = document.getElementById('flash-global-btn-s');
  [fb, fbS].forEach(b => { if (b) { b.textContent = FORCE_FLASH ? '節約モード：オン' : '節約モード：オフ'; b.className = 'flash-toggle ' + (FORCE_FLASH ? 'active' : 'inactive'); } });

  const cb = document.getElementById('cost-badge');
  if (cb) { cb.textContent = dayCost > 0 ? `$${dayCost.toFixed(3)}` : ''; cb.className = 'cost-badge' + (dayCost > 0.1 ? ' high' : ''); }
}

/* ═══════════════════════════════════════════════════════════
   OVERVIEW — CHANNEL CARDS
══════════════════════════════════════════════════════════════ */
function _renderChannelCards(channels) {
  const el = document.getElementById('channel-cards');
  if (!el) return;
  if (!channels || !channels.length) { el.innerHTML = '<div class="dg-empty">チャンネルはまだありません。</div>'; return; }
  el.innerHTML = channels.map(ch => `
    <div class="ch-card">
      <div class="ch-card-key">${esc(ch.key || ch.channelId || '—')}</div>
      <div class="ch-card-id">${esc(ch.channelId || '')}</div>
      ${ch.threadId ? `<div class="ch-card-thread">${esc(ch.threadId)}</div>` : ''}
      <div class="ch-card-agents">
        ${(ch.agents || []).map(a => `<span class="ch-agent-pill">${esc(a)}</span>`).join('')}
      </div>
    </div>`).join('');
}

/* ═══════════════════════════════════════════════════════════
   TASKS PAGE
══════════════════════════════════════════════════════════════ */
let _taskStatusFilter = 'all';

function setTaskFilter(el, status) {
  _taskStatusFilter = status;
  document.querySelectorAll('.qcat[data-status]').forEach(b => b.classList.toggle('active', b === el));
  _renderTaskFeed();
}

function _taskTone(status) {
  if (status === 'completed') return 'ok';
  if (status === 'running') return 'run';
  if (status === 'failed') return 'bad';
  if (status === 'pending') return 'warn';
  return 'off';
}

function _taskAgentName(taskType) {
  const agentId = (typeof TASK_TO_AGENT_ID !== 'undefined' && TASK_TO_AGENT_ID[taskType]) || null;
  const reg = agentId && Array.isArray(REGISTRY) ? REGISTRY.find((r) => r.id === agentId) : null;
  return reg?.name || (TASK_TYPE_LABELS && TASK_TYPE_LABELS[taskType]) || '';
}

function _taskCard(t) {
  const isUpcoming = t.status === 'pending' || t.status === 'running';
  const tone = _taskTone(t.status);
  const statusLabel = (typeof STATUS_JA !== 'undefined' && STATUS_JA[t.status]) || t.status || '';
  const agentName = _taskAgentName(t.type);
  const timeStr = isUpcoming ? `${relTime(t.createdAt)}に追加` : `${fmtDate(t.updatedAt)} · ${relTime(t.updatedAt)}`;
  const sub = [statusLabel, agentName, timeStr].filter(Boolean).join(' · ');
  const id = t.id ? esc(t.id) : '';
  const canRetry = Boolean(id && (t.status === 'failed' || t.status === 'cancelled'));
  const primary = !id ? ''
    : canRetry
      ? `<button type="button" class="ws-btn is-pri" onclick="doTaskAction('${id}','resume',this)">再実行</button>`
      : `<button type="button" class="ws-btn is-pri" onclick="openTaskDetail('${id}')">${isUpcoming ? '確認' : '見る'}</button>`;
  const more = canRetry
    ? `<button type="button" class="ws-more" onclick="openTaskDetail('${id}')">詳細 ›</button>`
    : '';
  const openHead = id ? ` onclick="openTaskDetail('${id}')" style="cursor:pointer"` : '';
  return `<article class="feed-item dg-task-card is-${tone}">
    <div class="dg-card-main"${openHead}>
      <div class="dg-card-title"><span class="dg-dot is-${tone}" aria-hidden="true"></span><span class="feed-text" title="${esc(t.goal)}">${esc(taskTitle(t))}</span></div>
      <div class="dg-card-sub">${esc(sub)}</div>
    </div>
    ${primary ? `<div class="dg-card-foot">${primary}${more}</div>` : ''}
  </article>`;
}

function _renderTaskFeed() {
  const el = document.getElementById('task-feed'); if (!el) return;
  let tasks;
  if (_taskStatusFilter === 'all') {
    tasks = [...(TASK_STATS.upcoming || []), ...(TASK_STATS.recent || [])];
  } else if (_taskStatusFilter === 'active') {
    tasks = [...(ALL_BY_STATUS.running || []), ...(ALL_BY_STATUS.pending || [])];
  } else {
    tasks = ALL_BY_STATUS[_taskStatusFilter] || [];
  }
  if (!tasks.length) { const t=_I18N[PROJECT_LANG]||_I18N.JP; el.innerHTML = `<div class="dg-empty">${t['empty-tasks']}</div>`; return; }

  const row = (t) => _taskCard(t);

  const shown = tasks.slice(0, 60);
  const oneOff = shown.filter((t) => !isRoutine(t));
  const routine = shown.filter(isRoutine);
  // Routine failures are promoted out of the routine group: a broken scheduled job is exactly the
  // thing that hides in a list nobody reads.
  const brokenRoutine = routine.filter((t) => t.status === 'failed');
  const quietRoutine = routine.filter((t) => t.status !== 'failed');

  const group = (label, rows, hint) => rows.length
    ? `<div class="feed-group">
         <div class="feed-group-hd"><span>${label}</span><span class="feed-group-n">${rows.length}</span></div>
         ${hint ? `<div class="feed-group-hint">${hint}</div>` : ''}
         ${rows.map(row).join('')}
       </div>` : '';

  /* Only a failure asks for anything. Work in progress is shown, finished requests are folded away,
     and the routine grid says "all fine" once per job — the old 「対応が必要かもしれない」 listed
     every finished one-off under a headline saying nothing needed doing. */
  const failedRows = [...oneOff.filter((t) => t.status === 'failed'), ...brokenRoutine];
  const activeRows = oneOff.filter((t) => t.status === 'running' || t.status === 'pending');
  const doneRows = oneOff.filter((t) => !['failed', 'running', 'pending'].includes(t.status));
  el.innerHTML =
    group('失敗したもの', failedRows, '開くと理由と再実行ボタンがあります')
    + group('実行中・順番待ち', activeRows, '')
    + (doneRows.length ? `<details class="feed-group feed-fold">
        <summary class="feed-group-hd"><span>最近終わった依頼</span><span class="feed-group-n">${doneRows.length}</span></summary>
        ${doneRows.map(row).join('')}
      </details>` : '')
    + _routineGrid(quietRoutine);
}

/* Routine work as a grid of one tile per job, not a list of every run.
   A list of forty identical "cost report completed" rows carries one bit of information — that
   nothing is wrong — and spends forty rows saying it. The tile says it once per job, and shows
   the thing a list buried: when it last ran, and whether it has been failing. */
function _routineGrid(rows) {
  if (!rows.length) return '';
  const byType = new Map();
  for (const t of rows) {
    const k = t.type || 'unknown';
    if (!byType.has(k)) byType.set(k, []);
    byType.get(k).push(t);
  }

  const tiles = [...byType.entries()].map(([type, runs]) => {
    // Runs arrive newest-first from the feed; the head is the latest.
    const latest = runs[0];
    const label = TASK_TYPE_LABELS[type] || type.replace(/_/g, ' ');
    const st = latest.status === 'completed' ? 'ok' : latest.status;
    return `<button class="rt-tile ${st}" onclick="openTaskDetail('${esc(latest.id || '')}')"
              aria-label="${esc(label)} — 最終実行 ${esc(relTime(latest.updatedAt))}">
      <div class="rt-top"><span class="rt-dot ${latest.status}"></span><span class="rt-n">${runs.length}</span></div>
      <div class="rt-name">${esc(label)}</div>
      <div class="rt-when">${esc(relTime(latest.updatedAt))}</div>
    </button>`;
  }).join('');

  return `<div class="feed-group">
    <div class="feed-group-hd"><span>定常タスク</span><span class="feed-group-n">${byType.size}</span></div>
    <div class="feed-group-hint">決まった時間に自動で走るもの。タップすると最新の実行結果を開きます。</div>
    <div class="rt-grid">${tiles}</div>
  </div>`;
}

/* ═══════════════════════════════════════════════════════════
   KNOWLEDGE PAGE
══════════════════════════════════════════════════════════════ */
let _kTab = 'sources';

function setKTab(el, tab) {
  _kTab = tab;
  document.querySelectorAll('.tab-btn[data-ktab]').forEach(b => b.classList.toggle('active', b === el));
  document.querySelectorAll('#page-knowledge .tab-content > div').forEach(d => d.classList.add('hidden'));
  document.getElementById('k-' + tab)?.classList.remove('hidden');
}

// ─── Topic categories + articles (Note article pipeline) ─────────────────────
// A topic category is a recurring content stream: an editable editorial prompt, an audience, a
// cadence, and a star rating rolled up from the articles it produced. Individual articles get
// their angle chosen per cycle by the article-angle agent, so this panel tunes the *stream*.
let CATEGORIES = [];
let CAT_ARTICLES = [];
let CAT_META = null;   // option lists from /api/article-categories/meta
let PROPOSALS = [];    // pending #approvals cards, from /api/proposals?status=pending
let _catView = 'categories';

async function _loadTopics() {
  const box = document.getElementById('k-topics');
  if (box && !box.dataset.loaded) box.innerHTML = '<div style="color:var(--m);font-size:11px;padding:8px 0">読み込み中…</div>';
  try {
    const [meta, cats, arts, props] = await Promise.all([
      CAT_META ? Promise.resolve(CAT_META)
        : fetch(apiUrl('/api/article-categories/meta'), { headers: _authHeaders() }).then(r => r.json()),
      fetch(apiUrl('/api/article-categories'), { headers: _authHeaders() }).then(r => r.json()),
      fetch(apiUrl('/api/articles?limit=100'), { headers: _authHeaders() }).then(r => r.json()),
      fetch(apiUrl('/api/proposals?status=pending'), { headers: _authHeaders() }).then(r => r.json()),
    ]);
    CAT_META = meta;
    CATEGORIES = Array.isArray(cats.categories) ? cats.categories : [];
    CAT_ARTICLES = Array.isArray(arts.articles) ? arts.articles : [];
    // Cards waiting for their day on the approval calendar are not asked yet — they live on
    // カレンダー until then, so this list stays what Discord shows.
    PROPOSALS = (Array.isArray(props.proposals) ? props.proposals : []).filter(p => p.released !== false);
  } catch { CATEGORIES = []; CAT_ARTICLES = []; PROPOSALS = []; }
  if (box) box.dataset.loaded = '1';
  _renderTopics();
}

function setCatView(v) { _catView = v; _renderTopics(); }

const _catStars = (n) => '★'.repeat(Math.round(n)) + '☆'.repeat(Math.max(0, 5 - Math.round(n)));
const _CAT_STATUS = {
  suggested: { label: '未承認', color: '#FBBF24' },
  active:    { label: '稼働中', color: '#34D399' },
  paused:    { label: '停止中', color: '#94A3B8' },
  blocked:   { label: '却下',   color: '#F87171' },
};

function _catDate(ts) {
  if (!ts) return '';
  const ms = ts._seconds ? ts._seconds * 1000 : (ts.seconds ? ts.seconds * 1000 : Date.parse(ts));
  return Number.isFinite(ms) ? new Date(ms).toISOString().slice(0, 10) : '';
}

function _renderTopics() {
  const box = document.getElementById('k-topics');
  if (!box) return;

  // Two rows with distinct jobs: what you can *do* here, and which of the two lists you are
  // looking at. They had 6px between them and 4px between the segments, which put raised shadows
  // inside each other's clearance — the crowding was the shadows overlapping, not the labels.
  const toolbar = `<div class="qs-card cat-toolbar">
    <div class="cat-toolbar-actions">
      <button class="act-card" onclick="scoutTopicsNow()" title="note のトレンドを調べ、続けて書けるテーマを提案します">
        <span class="ac-ico"><i class="ni ni-sources" aria-hidden="true"></i></span>
        <span class="ac-txt">
          <span class="ac-title">マガジンを探す</span>
          <span class="ac-desc">note のトレンドを調べ、続けて書けるテーマを提案します。承認するとそのテーマで定期的に記事が生成されます。</span>
        </span>
      </button>
      <button class="act-card" onclick="showArticleFromUrl()" title="URL の内容を踏まえた考察記事を1本だけ書きます">
        <span class="ac-ico"><i class="ni ni-articles" aria-hidden="true"></i></span>
        <span class="ac-txt">
          <span class="ac-title">URLから書く</span>
          <span class="ac-desc">記事や動画の URL を渡すと、その内容を踏まえた考察記事を1本だけ書きます。カテゴリには属しません。</span>
        </span>
      </button>
      ${/* 未設定を埋める used to stand here, and does not any more.
            It existed because the eleven categories predating the styling rule had no 文字スタイル and
            no 画風, and a toolbar button was the way to fix them in bulk. That backlog is gone —
            the styles and recipes are assigned, and new categories are styled at creation — so the
            button's whole remaining job was to keep a count on screen. A count is not a reason to
            press anything, and the number it showed was the *image* backlog, which the button could
            only reduce by spending a pro-tier call per row. Per-category redraw lives in the tile and
            the detail panel, where the row being charged for is the one you are looking at. */ ''}
    </div>
    <div class="cat-toolbar-views" role="tablist">
      <button class="cat-view-btn${_catView === 'categories' ? ' active' : ''}" role="tab" aria-selected="${_catView === 'categories'}" onclick="setCatView('categories')">マガジン <b>${CATEGORIES.length}</b></button>
      <button class="cat-view-btn${_catView === 'approvals' ? ' active' : ''}${PROPOSALS.length ? ' has-badge' : ''}" role="tab" aria-selected="${_catView === 'approvals'}" onclick="setCatView('approvals')">承認待ち <b>${PROPOSALS.length}</b></button>
      <button class="cat-view-btn${_catView === 'articles' ? ' active' : ''}" role="tab" aria-selected="${_catView === 'articles'}" onclick="setCatView('articles')">記事 <b>${CAT_ARTICLES.length}</b></button>
      <button class="cat-view-btn${_catView === 'reception' ? ' active' : ''}" role="tab" aria-selected="${_catView === 'reception'}" onclick="setCatView('reception')">note の反応</button>
      <button class="cat-view-btn${_catView === 'experiment' ? ' active' : ''}" role="tab" aria-selected="${_catView === 'experiment'}" onclick="setCatView('experiment')">実験</button>
    </div>
  </div>`;

  box.innerHTML = toolbar + (
    _catView === 'approvals'  ? _buildApprovals()   :
    _catView === 'articles'  ? _buildArticleRows()  :
    _catView === 'reception'  ? _buildReception()   :
    _catView === 'experiment' ? _buildExperiment()  :
                                _buildCategoryCards());
  if (_catView === 'reception' && !NOTE_STATS) _loadNoteStats();
  if (_catView === 'experiment' && !EXPERIMENTS) _loadExperiments();
  if (_catView === 'categories') { _observeCatThumbs(); _fillCatTilePresetOptions(); _autoSampleQueue(); }
}

// ─── #approvals, without leaving the dashboard ────────────────────────────────
// Every agent-raised decision — article-idea slates, scout suggestions, craft findings — used to
// be answerable only in Discord. This reads and resolves the same `proposals` Firestore docs
// through /api/proposals, which runs the exact executor Discord's button handler calls, so a
// decision made here queues the same task or sets the same status a click would.
const _PROP_KIND_LABEL = {
  article_idea: '記事案', category: 'マガジン提案', visionary: 'ビジョン', hero: '見た目',
  experiment_result: '実験結果', channel_audit: 'チャンネル監査', craft_study: '文体調査',
  note_study: 'note調査', efficiency_audit: '効率監査', advisor: '相談',
  scout: 'トレンド調査', craft: '文体の提案', design_approval: 'デザイン承認', category_prompt: '編集方針',
  import: '海外記事の取り込み', visionary_review: 'ビジョン',
};

function _buildApprovals() {
  if (!PROPOSALS.length) {
    return `<div style="color:var(--m);font-size:11px;padding:8px 0">承認待ちの提案はありません。</div>`;
  }
  return `<div class="note-panel">${PROPOSALS.map(_approvalCard).join('')}</div>`;
}

function _approvalCard(p) {
  const kindLabel = _PROP_KIND_LABEL[p.kind] || p.kind || '提案';
  const real = (p.choices || []).filter((c) => c.value !== '__other__' && c.value !== '__cancel__');
  const hasOther = (p.choices || []).some((c) => c.value === '__other__');
  return `<div class="note-block" data-proposal-id="${esc(p.id)}">
    <div class="src-meta" style="margin-bottom:4px">${srcChip(kindLabel, 'purple')}${srcChip(_catDate(p.createdAt))}</div>
    <h4 class="note-h" style="margin-bottom:2px">${esc(p.title || '')}</h4>
    ${p.description ? `<div style="font-size:11px;color:var(--m);line-height:1.6;margin-bottom:8px">${esc(p.description)}</div>` : ''}
    ${p.imageUrl ? `<img src="${esc(p.imageUrl)}" alt="" style="max-width:220px;border-radius:8px;display:block;margin-bottom:8px">` : ''}
    <div class="cat-toolbar-actions" style="gap:6px">
      ${real.map((c) => `<button class="act-btn resume" title="${esc(c.description || '')}"
        onclick="decideProposal('${esc(p.id)}','${esc(c.value)}',this)">${esc(c.label)}</button>`).join('')}
      <button class="act-btn cancel" onclick="decideProposal('${esc(p.id)}','__cancel__',this)">見送る</button>
      ${hasOther ? `<button class="act-btn" onclick="decideProposalFreeText('${esc(p.id)}',this)">その他（自由に書く）</button>` : ''}
    </div>
  </div>`;
}

async function decideProposal(id, value, btn) {
  btn?.setAttribute('disabled', 'true');
  const res = await fetch(apiUrl(`/api/proposals/${id}/decide`), {
    method: 'POST', headers: { ..._authHeaders(), 'Content-Type': 'application/json' },
    body: JSON.stringify({ value }),
  }).catch(() => null);
  const data = await res?.json().catch(() => null);
  if (!res?.ok) { showToast(data?.error || '反映に失敗しました', 'error'); btn?.removeAttribute('disabled'); return; }
  showToast(data.message || '反映しました', 'success');
  _loadTopics();
}

function decideProposalFreeText(id) {
  const text = window.prompt('この提案への指示を書いてください（例:「全て作成」「Bだけ承認」など）');
  if (!text || !text.trim()) return;
  (async () => {
    const res = await fetch(apiUrl(`/api/proposals/${id}/decide`), {
      method: 'POST', headers: { ..._authHeaders(), 'Content-Type': 'application/json' },
      body: JSON.stringify({ freeText: text.trim() }),
    }).catch(() => null);
    const data = await res?.json().catch(() => null);
    if (!res?.ok) { showToast(data?.error || '反映に失敗しました', 'error'); return; }
    showToast(data.message || '記録しました', data.decided ? 'success' : 'info');
    _loadTopics();
  })();
}

// ─── カレンダー: the week as it reaches the operator ──────────────────────────
// Article-idea cards are spread over the coming week by the service (a day's cards reach
// #approvals at 9:00), so a busy cycle arrives as a handful per day instead of a wall. This page
// shows that schedule — what lands on which day, what was written, and the merged note import
// files — and lets a card be answered early or moved to a lighter day.
let _calFrom = null;   // week view: 'YYYY-MM-DD' (JST) of the first day shown; null = today
let _calMode = 'week'; // 'week' | 'month'
let _calMonth = null;  // month view: 'YYYY-MM'; null = this month
let _calSel = null;    // month view: the day opened under the grid
let CAL = null;
let CAL_JOBS = null;   // /api/job-schedules
let CAL_CHANNELS = null;

const _CAL_WD = ['日','月','火','水','木','金','土'];
const _calTodayKey = () => new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10);
const _calAdd = (key, n) => new Date(Date.parse(key + 'T00:00:00Z') + n * 86400e3).toISOString().slice(0, 10);
const _calWd = (key) => new Date(key + 'T00:00:00Z').getUTCDay();
const _calLabel = (key) => {
  const d = new Date(key + 'T00:00:00Z');
  return `${d.getUTCMonth() + 1}/${d.getUTCDate()}（${_CAL_WD[d.getUTCDay()]}）`;
};
const _calTime = (iso) => iso ? new Date(iso).toLocaleTimeString('ja-JP', { timeZone: 'Asia/Tokyo', hour: '2-digit', minute: '2-digit' }) : '';
const _calMonthKey = () => _calMonth || _calTodayKey().slice(0, 7);
const _calShiftMonth = (ym, n) => {
  const [y, m] = ym.split('-').map(Number);
  const d = new Date(Date.UTC(y, m - 1 + n, 1));
  return d.toISOString().slice(0, 7);
};

async function _loadCalendar() {
  const box = document.getElementById('cal-body');
  if (!box) return;
  _renderCalNav();
  let from, days;
  if (_calMode === 'month') {
    // Monday-first grid of six weeks, so every month fits the same 7×6 shape.
    const first = _calMonthKey() + '-01';
    from = _calAdd(first, -((_calWd(first) + 6) % 7));
    days = 42;
  } else {
    // Monday to Sunday, like the month grid; the view opens on today's column (_calWeekWire).
    const anchor = _calFrom || _calTodayKey();
    from = _calAdd(anchor, -((_calWd(anchor) + 6) % 7));
    days = 7;
  }
  if (!CAL) box.innerHTML = '<div class="cal-empty">読み込み中…</div>';
  try {
    const res = await fetch(apiUrl(`/api/calendar?from=${from}&days=${days}`), { headers: _authHeaders() });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    CAL = await res.json();
  } catch (err) {
    box.innerHTML = `<div class="cal-empty">カレンダーを読み込めませんでした（${esc(err.message)}）</div>`;
    return;
  }
  _renderCalendar();
}

function _renderCalNav() {
  const nav = document.getElementById('cal-nav');
  if (!nav) return;
  const week = _calMode === 'week';
  nav.innerHTML = `
    <div class="cal-seg" role="tablist">
      <button class="cal-seg-btn${week ? ' active' : ''}" role="tab" aria-selected="${week}" onclick="calSetMode('week')">週</button>
      <button class="cal-seg-btn${week ? '' : ' active'}" role="tab" aria-selected="${!week}" onclick="calSetMode('month')">月</button>
    </div>
    <div class="cal-step">
      <button class="act-btn" onclick="calShift(-1)" aria-label="${week ? '前の週' : '前の月'}">‹</button>
      <button class="cal-range" id="cal-range" onclick="calShift(0)" title="${week ? '今週に戻る' : '今月に戻る'}">${_calRangeText()}</button>
      <button class="act-btn" onclick="calShift(1)" aria-label="${week ? '次の週' : '次の月'}">›</button>
    </div>`;
}

function calSetMode(mode) {
  if (_calMode === mode) return;
  _calMode = mode;
  _calSel = null;
  CAL = null;
  _loadCalendar();
}

function calShift(n) {
  if (_calMode === 'month') {
    _calMonth = n === 0 ? null : _calShiftMonth(_calMonthKey(), n);
    _calSel = null;
  } else {
    _calFrom = n === 0 ? null : _calAdd(CAL?.days?.[0]?.date || _calFrom || _calTodayKey(), n * 7);
    if (n !== 0) _calSel = _calFrom;
  }
  _loadCalendar();
}

// What a day weighs, in the unit a person decides in.
function _calCounts(d) {
  const planned = d.planned || [];
  const pend = d.approvals.filter((x) => x.status === 'pending');
  return {
    apprNow: new Set(pend.map((x) => x.categoryName || x.slotGroup || x.kind)).size,
    cards: pend.length,
    apprPlan: planned.filter((p) => p.mode === 'propose').length,
    artNow: d.articles.length,
    artPlan: planned.filter((p) => p.mode === 'auto').length,
    jobs: (d.jobs || []).filter(_calNotableJob),
    failed: (d.jobs || []).some((j) => j.status === 'failed'),
  };
}
// Daily jobs are left off the grid and folded in the day — a mark on every square says nothing.
const _calNotableJob = (j) => (j.freq && j.freq !== 'daily' && j.freq !== 'hourly') || j.status === 'failed';
const _calOver = (d) => d.approvals.filter((x) => x.status === 'pending' && !x.released).length > (CAL?.perDay || 8);

/* Approvals are answered in Discord — the calendar only shows *when* they arrive, one line per
   magazine, so the page is a schedule rather than a second copy of #approvals. Moving a line to
   another day is the one action here, and only for cards that have not been posted yet. */
function _calApprovalGroups(items, date) {
  const pending = items.filter((a) => a.status === 'pending');
  const done = items.filter((a) => a.status !== 'pending');
  const groups = [];
  const byKey = {};
  for (const a of pending) {
    const key = a.slotGroup || `${a.categoryId || a.kind}|${a.released ? 'r' : 'w'}`;
    if (!byKey[key]) { byKey[key] = { items: [] }; groups.push(byKey[key]); }
    byKey[key].items.push(a);
  }
  const moveOpts = Array.from({ length: 7 }, (_, i) => _calAdd(_calTodayKey(), i))
    .map((k) => `<option value="${k}"${k === date ? ' selected' : ''}>${_calLabel(k)}${k === date ? ' のまま' : ' へ移す'}</option>`).join('');
  const rows = groups.map((g) => {
    const first = g.items[0];
    const waiting = !first.released;
    const kind = _PROP_KIND_LABEL[first.kind] || first.kind;
    const head = first.categoryName || kind;
    return `<div class="cal-appr${waiting ? '' : ' sent'}">
      <div class="cal-appr-main">
        <span class="cal-item-title">${esc(head)}</span>
        <span class="cal-item-meta">${first.categoryName ? `${esc(kind)} ` : ''}${g.items.length}件 · ${waiting ? `${CAL.releaseHour ?? 9}:00 にDiscordへ届く` : '届いています・回答待ち'}</span>
      </div>
      ${waiting ? `<select class="cal-appr-move" aria-label="別の日へ移す" onchange="calMove('${esc(first.id)}',this.value,this)">${moveOpts}</select>` : ''}
    </div>`;
  }).join('');
  const decided = done.filter((a) => a.status === 'decided').length;
  const expired = done.filter((a) => a.status === 'expired').length;
  const tally = done.length
    ? `<div class="cal-appr-tally">済み ${[decided ? `回答 ${decided}件` : '', expired ? `期限切れ ${expired}件（2日間回答がなく自動で閉じたもの）` : ''].filter(Boolean).join(' · ')}</div>`
    : '';
  return rows + tally;
}

/* A magazine's sheet: when it makes ideas, said the way a person would — 「月・木の14時」 — and
   changed in place. Weekly-type cadences pick weekdays (exactly as many as the cadence has),
   every-2-days and monthly pick a day, all pick an hour. Saving never fires a start that has
   already passed; the next one follows the new days. */
const _CAL_FREQ_JA = { daily: '毎日', every_2_days: '2日ごと', twice_weekly: '週2回', weekly: '毎週', biweekly: '隔週', monthly: '毎月' };
const _CAL_WD_NEED = { weekly: 1, twice_weekly: 2, biweekly: 1 };
let _calSched = null;   // the schedule being edited in the open sheet
const _calDayOf = (iso) => new Date(Date.parse(iso) + 9 * 3600e3).toISOString().slice(0, 10);
function _calSchedText(freq, s) {
  if (!s) return '自動で決めます';
  const h = `${s.hour}:${String(s.minute || 0).padStart(2, '0')}`;
  if (_CAL_WD_NEED[freq]) return `${freq === 'biweekly' ? '隔週' : '毎週'}${s.weekdays.map((w) => _CAL_WD[w]).join('・')}曜 ${h}`;
  if (freq === 'monthly') return `毎月${Number(s.anchor.slice(8))}日 ${h}`;
  if (freq === 'every_2_days') return `2日ごと ${h}`;
  return `毎日 ${h}`;
}
// The weekday/time block of a magazine, for any sheet that concerns it; '' when the calendar has
// nothing scheduled for it.
function _calMagSched(id) {
  const all = (CAL?.days || []).flatMap((d) => d.planned || []).filter((p) => p.categoryId === id);
  if (!id || !all.length) return '';
  const p = all[0];
  const freq = p.freq || 'weekly';
  const today = _calTodayKey();
  const next = all.map((x) => _calDayOf(x.at)).find((k) => k >= today) || today;
  const seen = [...new Set(all.filter((x) => _calDayOf(x.at) >= today).map((x) => _calWd(_calDayOf(x.at))))];
  _calSched = { id, freq, weekdays: [...(p.schedule?.weekdays || seen.slice(0, _CAL_WD_NEED[freq] || 1))],
    hour: p.schedule?.hour ?? _calHour(p.at) | 0, minute: p.schedule?.minute ?? 0, anchor: p.schedule?.anchor || next };
  return `<div class="cal-sheet-sec"><div class="cal-sheet-sub">案を作る曜日・時刻<small>${esc(_CAL_FREQ_JA[freq] || '')}</small></div><div id="cal-sched-edit">${_calSchedEditor()}</div></div>`;
}
function calMagazineSheet(id) {
  const p = (CAL?.days || []).flatMap((d) => d.planned || []).find((x) => x.categoryId === id);
  const sched = _calMagSched(id);
  if (!p || !sched) { calOpenMagazine(id); return; }
  _calSheet(`${_calSheetHd('cont', p.name, p.mode === 'auto' ? '自動で記事を書いて公開' : '3案を作り、届く前にここで確認・作り直しできます', p.mode === 'auto' ? '記事を書く' : '案を作る')}${sched}`);
}
function _calSchedEditor() {
  const s = _calSched, need = _CAL_WD_NEED[s.freq];
  const hours = Array.from({ length: 96 }, (_, q) => { const h = q >> 2, m = (q % 4) * 15;
    return `<option value="${h}:${m}"${h === s.hour && m === (s.minute || 0) ? ' selected' : ''}>${h}:${String(m).padStart(2, '0')}</option>`; }).join('');
  const days14 = Array.from({ length: 14 }, (_, i) => _calAdd(_calTodayKey(), i));
  const left = need ? need - s.weekdays.length : 0;
  return `${need ? `<div class="cal-field">曜日<small>${left > 0 ? `あと${left}つ選んでください` : need > 1 ? `${need}つまで` : ''}</small>
      <div class="cal-wd-pick">${[1, 2, 3, 4, 5, 6, 0].map((w) => `<button class="cal-wd${s.weekdays.includes(w) ? ' on' : ''}" onclick="calPickWd(${w})" aria-pressed="${s.weekdays.includes(w)}">${_CAL_WD[w]}</button>`).join('')}</div></div>` : ''}
    ${s.freq === 'every_2_days' || s.freq === 'biweekly' ? `<label class="cal-field">${s.freq === 'biweekly' ? '始める週' : '次に作る日'}
      <select onchange="_calSched.anchor=this.value;calSaveSchedule()">${days14.map((k) => `<option value="${k}"${k === s.anchor ? ' selected' : ''}>${_calLabel(k)}</option>`).join('')}</select></label>` : ''}
    ${s.freq === 'monthly' ? `<label class="cal-field">日にち
      <select onchange="_calSched.anchor='2026-01-'+String(this.value).padStart(2,'0');calSaveSchedule()">${Array.from({ length: 28 }, (_, i) => i + 1).map((n) => `<option value="${n}"${n === Number(s.anchor.slice(8)) ? ' selected' : ''}>${n}日</option>`).join('')}</select></label>` : ''}
    <label class="cal-field">時刻<select onchange="[_calSched.hour,_calSched.minute]=this.value.split(':').map(Number);calSaveSchedule()">${hours}</select></label>`;
}
// Up to as many weekdays as the cadence has: a tap adds one while there is room and removes a
// chosen one; a full set is saved at once, as is any change of day or hour.
function calPickWd(w) {
  const s = _calSched, need = _CAL_WD_NEED[s.freq] || 1;
  if (s.weekdays.includes(w)) s.weekdays = s.weekdays.filter((x) => x !== w);
  else if (s.weekdays.length < need) s.weekdays = [...s.weekdays, w];
  else if (need === 1) s.weekdays = [w];
  else return;
  document.getElementById('cal-sched-edit').innerHTML = _calSchedEditor();
  if (s.weekdays.length === need) calSaveSchedule();
}
async function calSaveSchedule() {
  const s = _calSched, need = _CAL_WD_NEED[s.freq];
  if (need && s.weekdays.length !== need) return;
  const schedule = { hour: s.hour, minute: s.minute || 0, ...(need ? { weekdays: [...s.weekdays].sort() } : {}), ...(['every_2_days', 'biweekly', 'monthly'].includes(s.freq) ? { anchor: s.anchor } : {}) };
  const res = await fetch(apiUrl(`/api/article-categories/${encodeURIComponent(s.id)}`), {
    method: 'PATCH', headers: { ..._authHeaders(), 'Content-Type': 'application/json' }, body: JSON.stringify({ schedule }),
  }).catch(() => null);
  if (!res?.ok) { showToast('変更できませんでした', 'error'); return; }
  showToast(`${_calSchedText(s.freq, schedule)} にしました`, 'success');
  _loadCalendar();
}

// One idea of a slate, proposed again (about half a minute: a model call and a new tile).
async function calRegen(id, btn) {
  btn.disabled = true; btn.classList.add('busy');
  const res = await fetch(apiUrl(`/api/proposals/${encodeURIComponent(id)}/regenerate`), { method: 'POST', headers: _authHeaders() }).catch(() => null);
  const data = await res?.json().catch(() => null);
  if (!res?.ok) { btn.disabled = false; btn.classList.remove('busy'); showToast(data?.error || '作り直せませんでした', 'error'); return; }
  const row = document.getElementById(`cal-idea-${id}`);
  if (row) {
    row.id = `cal-idea-${data.id}`;
    row.querySelector('b').textContent = String(data.title || '').replace(/^\d+\.\s*/, '');
    const small = row.querySelector('small') || row.firstElementChild.appendChild(document.createElement('small'));
    small.textContent = data.description || '';
    btn.disabled = false; btn.classList.remove('busy');
    btn.setAttribute('onclick', `calRegen('${data.id}',this)`);
  }
  showToast('案を作り直しました', 'success');
  _loadCalendar();
}

// The magazine's full settings — where its cadence itself is set.
async function calOpenMagazine(id) {
  if (!id) return;
  if (!CATEGORIES.some((c) => c.id === id)) await _loadTopics().catch(() => {});
  if (!CATEGORIES.some((c) => c.id === id)) { showToast('マガジンを開けませんでした', 'error'); return; }
  openCategoryDetail(id);
}

const _CAL_JOB_STATUS = {
  scheduled: '予定', external: '外部で実行', pending: '待機中', running: '実行中',
  completed: '完了', failed: '失敗', cancelled: '中止',
};
const _calJobName = (j) => (typeof TASK_TYPE_LABELS !== 'undefined' && TASK_TYPE_LABELS[j.type]) || j.label;


function _calRangeText() {
  if (_calMode === 'month') { const [y, m] = _calMonthKey().split('-'); return `${y}年${Number(m)}月`; }
  if (!CAL?.days?.length) return '';
  const a = CAL.days[0].date, b = CAL.days[CAL.days.length - 1].date;
  return `${Number(a.slice(5, 7))}/${Number(a.slice(8))} 〜 ${Number(b.slice(5, 7))}/${Number(b.slice(8))}`;
}

/* ── One day as events ──────────────────────────────────────────────────────
   Everything on a day becomes an event with a time and a kind, so the week timetable and the day's
   time axis draw from the same list: tasks that ran, approval cards arriving, magazines' cycles to
   come, weekly jobs still to run. Kinds are colours — 承認, 記事 (ideas and articles), 調査, 週次ジョブ,
   失敗 — and 裏方: the housekeeping that runs every hour or few, which is counted, not drawn. */
const _CAL_BG = new Set([...ROUTINE_TYPES, 'note_import_bundle', 'proposal_expiry', 'integrity_audit', 'experiment_check',
  'plan', 'category_backfill', 'recipe_sample_fill', 'news_digest']);
const _CAL_CONT = new Set(['article_ideas', 'article_generate', 'article_url_ideas', 'content']);
const _CAL_KIND_JA = { appr: '記事', cont: '記事', res: '調査', job: 'ジョブ', fail: '失敗', bg: '裏方' };
// One line under a job's name: what it does.
const _CAL_DESC = {
  topic_scout: 'noteの流行りから新しいマガジン候補を探す', note_study: '伸びているnote記事の傾向を調べる',
  note_stats: '公開した記事の反応を集める', advisor_review: '1週間の動きを見て助言する', design_audit: 'ダッシュボードの見た目を点検',
  efficiency_audit: '使った費用と効果を点検', infer_location: '最近の様子から現在地を推定', visionary_review: '先の構想を考える',
  channel_audit: 'Discordのチャンネル構成を点検', news_digest: '朝のニュースをまとめて配信', scout: '国内外のトレンドを調べて報告',
  fact_check_news: 'ニュースの事実を確認', deep_context: 'Wikiの知識ページを作る', import_scout: '海外の話題から題材を探す',
};
// A finished idea run is shown by the slate it made (when it reaches Discord), so the run itself is housekeeping.
const _calKind = (t) => t.status === 'failed' ? 'fail' : _CAL_BG.has(t.type) || (t.type === 'article_ideas' && t.status === 'completed') ? 'bg' : _CAL_CONT.has(t.type) ? 'cont'
  : /audit|advisor|visionary|channel/.test(t.type) ? 'job' : 'res';
const _calHour = (iso) => { const d = new Date(Date.parse(iso) + 9 * 3600e3); return d.getUTCHours() + d.getUTCMinutes() / 60; };
const _calHm = (iso) => { const d = new Date(Date.parse(iso) + 9 * 3600e3); return `${d.getUTCHours()}:${String(d.getUTCMinutes()).padStart(2, '0')}`; };

// The calendar API carries a week's tasks; a month (or an older service) falls back to the ones
// the dashboard already holds.
function _calTasks(d) {
  if (Array.isArray(d.tasks)) return d.tasks;
  const all = [...(TASK_STATS.recent || []), ...Object.values(ALL_BY_STATUS).flat()];
  const seen = new Set();
  return all.filter((t) => t.createdAt && _calDayOf(t.createdAt) === d.date && !seen.has(t.id) && seen.add(t.id))
    .map((t) => ({ ...t, at: t.createdAt }));
}

let _calEv = [];  // events of the drawn days, indexed for the tap handlers
/* Each event is a name and a short tag — 案 (ideas), 記事, 承認, 調査, ジョブ, 失敗 — so a card reads
   "AIのなぜ？ / 案 · 14:00" rather than "記事案を出す：AIのなぜ？". */
const _CAL_TAG_JA = { res: '調査', job: 'ジョブ', fail: '失敗', bg: '裏方' };
const _calSubject = (t) => { const m = String(t.goal || '').match(/[:：]\s*([^:：]*[\u3040-\u30ff\u4e00-\u9fff][^:：]*)$/); return m ? m[1].trim() : ''; };
/* ── One card per round of ideas ──────────────────────────────────────────
   A magazine's slate is one card at the time it reaches Discord, whichever day its ideas are
   answered on. Its ideas are listed in the card with what became of each: waiting, approved (and
   then being written, written, or failed), declined, expired. The writing runs of approved ideas
   belong to that card rather than appearing as cards of their own. */
const _calIdeaKey = (t) => String(t || '').replace(/^Write:\s*/, '').replace(/^\d+\.\s*/, '').replace(/\s+/g, '').slice(0, 28);
let _calSlateByDay = {}, _calUsedTasks = new Set();
function _calBuildSlates() {
  _calSlateByDay = {}; _calUsedTasks = new Set();
  const groups = new Map();
  for (const d of CAL.days) for (const a of d.approvals) {
    if (a.kind !== 'article_idea' && a.status !== 'pending') continue;
    if (a.status === 'replaced') continue;
    const key = a.slotGroup || a.id;
    if (!groups.has(key)) groups.set(key, []);
    if (!groups.get(key).some((x) => x.id === a.id)) groups.get(key).push(a);
  }
  const writes = {}, arts = {};
  for (const d of CAL.days) {
    for (const t of _calTasks(d)) if (t.type === 'article_generate' && /^Write:\s/.test(t.goal || '')) (writes[_calIdeaKey(t.goal)] ??= []).push(t);
    for (const a of d.articles) arts[_calIdeaKey(a.title)] = a;
  }
  const days = new Set(CAL.days.map((d) => d.date));
  for (const cards of groups.values()) {
    cards.sort((a, b) => String(a.title).localeCompare(String(b.title), 'ja', { numeric: true }));
    const first = cards[0];
    const at = first.releaseAt || cards.find((c) => c.releasedAt)?.releasedAt
      || (first.slotDate ? `${first.slotDate}T00:00:00.000Z` : first.createdAt);
    const day = _calDayOf(at);
    if (!days.has(day)) continue;
    const items = cards.map((c) => {
      const title = String(c.title || '').replace(/^\d+\.\s*/, '');
      if (c.status === 'pending') return { title, state: 'wait', card: c };
      if (c.status === 'expired') return { title, state: 'expired', card: c };
      const no = c.decision === '__cancel__' || /キャンセル|却下/.test(c.decisionLabel || '');
      if (no) return { title, state: 'no', card: c };
      const runs = (writes[_calIdeaKey(title)] || []).sort((x, y) => String(x.at).localeCompare(String(y.at)));
      runs.forEach((t) => _calUsedTasks.add(t.id));
      const last = runs[runs.length - 1], art = arts[_calIdeaKey(title)];
      const write = art ? 'done' : last?.status === 'failed' ? 'failed' : last ? 'writing' : 'queued';
      return { title, state: 'yes', write, card: c, art, runs };
    });
    const ideas = first.kind === 'article_idea';
    (_calSlateByDay[day] ??= []).push({ type: 'appr', at, k: ideas ? 'cont' : 'res', icon: ideas ? null : first.kind, cards, items,
      name: first.categoryName || _PROP_KIND_LABEL[first.kind] || first.kind, date: day });
  }
}
// The common failure reasons, said in Japanese; anything else is shown as it came.
const _calErr = (e) => { const m = String(e || '');
  return /Timed out after (\d+) min/.test(m) ? `${m.match(/(\d+) min/)[1]}分で時間切れ` : /returned no body\/title/.test(m) ? '本文が返ってこなかった'
    : /no usable ideas/.test(m) ? '使える案が返ってこなかった' : m; };
function _calEvents(d) {
  const out = [];
  const add = (e) => { e.i = _calEv.length; _calEv.push(e); out.push(e); };
  for (const t of _calTasks(d)) {
    if (!t.at || _calUsedTasks.has(t.id)) continue;
    const k = _calKind(t), subj = _calSubject(t);
    const cont = _CAL_CONT.has(t.type);
    const tag = t.status === 'failed' ? '失敗' : cont ? (t.type === 'article_generate' ? '記事' : '案') : _CAL_TAG_JA[k] || '調査';
    // what it produced or does: an article's title, a job's purpose, a failure's reason
    const art = t.type === 'article_generate' ? d.articles.find((a) => a.categoryName === subj) : null;
    const lines = t.status === 'failed' ? [_calErr(t.error)] : art ? [art.title] : _CAL_DESC[t.type] ? [_CAL_DESC[t.type]] : [];
    add({ type: 'task', at: t.at, k, name: cont && subj ? subj : (TASK_TYPE_LABELS[t.type] || taskTitle(t)), tag, lines, art, task: t, date: d.date });
  }
  for (const sl of _calSlateByDay[d.date] || []) add({ ...sl });
  for (const p of d.planned || []) {
    const at = p.at < new Date().toISOString() ? new Date().toISOString() : p.at;
    add({ type: 'plan', at, k: 'cont', name: p.name, tag: p.mode === 'auto' ? '記事を書く' : '案を作る',
      // within the week the slate is being made ahead (a few heartbeats); after that it shows its ideas
      lines: p.mode !== 'auto' && Date.parse(p.at) - Date.now() < 7 * 86400e3 ? ['案を準備中…'] : [], plan: p, date: d.date });
  }
  // Scheduled runs still to come; what already ran is a task above.
  for (const j of d.jobs || []) {
    if (j.status !== 'scheduled' || !j.at) continue;
    add({ type: 'job', at: j.at, k: _calNotableJob(j) ? 'job' : 'bg', name: _calJobName(j), tag: 'ジョブ', lines: _CAL_DESC[j.type] ? [_CAL_DESC[j.type]] : [], job: j, date: d.date });
  }
  /* X (when the X tool is on, /api/calendar sends day.x): the daily generation planned at 09:00 JST
     per account, each draft posted by hand (recorded with 「投稿した」), and the day's made/approved.
     All shown on the grid (k 'job'), not folded with the background jobs: X is half the operation. */
  const x = d.x;
  if (x) {
    const nowIso = new Date().toISOString();
    for (const p of x.planned || []) {
      // Past 9:00 and not run yet: it runs on the next heartbeat, so say that rather than show a time
      // that only follows the clock.
      const late = p.at <= nowIso;
      add({ type: 'x', icon: 'x_plan', at: late ? nowIso : p.at, k: 'job', name: `X ${p.account}`, tag: 'X',
        lines: [late ? '下書きを1件つくる（このあと実行）' : '下書きを1件つくる（毎日の自動生成）'], x: { kind: 'plan', ...p }, date: d.date });
    }
    for (const p of x.posted || []) {
      add({ type: 'x', icon: 'x_post', at: p.at, k: 'job', name: `X ${p.account}`, tag: 'X', lines: ['投稿しました'], x: { kind: 'post', ...p }, date: d.date });
    }
    if (x.made || x.approved) {
      add({ type: 'x', icon: 'x_sum', at: new Date(`${d.date}T23:59:00+09:00`).toISOString(), k: 'job', name: 'X の下書き',
        tag: 'X', lines: [`作成 ${x.made}件${x.madeScheduled ? `（自動 ${x.madeScheduled}）` : ''}・承認 ${x.approved}件`], x: { kind: 'sum', ...x }, date: d.date });
    }
  }
  return out.sort((a, b) => a.at.localeCompare(b.at));
}

// ── One card ───────────────────────────────────────────────────────────────
/* A mark before the name says what it is at a glance — the note mark for anything that becomes a
   note article, an emoji per job — and the time sits at the right edge. Under the name, only
   what you would otherwise have to open the card for: the ideas, what a job does, the article. */
const _CAL_ICON = {
  topic_scout: '🧭', note_study: '📊', note_stats: '📈', advisor_review: '🧑‍🏫', design_audit: '🎨', efficiency_audit: '💰',
  infer_location: '📍', visionary_review: '🔭', channel_audit: '🗂️', news_digest: '📰', scout: '🔍', fact_check_news: '✅',
  deep_context: '📚', import_scout: '🌏', wiki_lint: '🧹', log_monitor: '🚨',
  x_plan: '𝕏', x_post: '𝕏', x_sum: '𝕏',
};
// note's own app icon (assets.st-note.com, unaltered), used to mark what becomes a note article.
const _CAL_NOTE_MARK = '<img class="cal-note" alt="note" src="data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAADAAAAAwCAYAAABXAvmHAAACTElEQVR42u2YsWoyQRSFz53ZRbAJGBRMFRv7tMkrpEyRN/ERxEryHOksA2K9nb0IVhGs06y7M+evZtD8KyRjom6YC5dlcS/L5865c+4ISaLGoVDziAARIAJEgAgQAWodSUgRSVhrg14oIj5/IuRcXshaC5LQWp/uC5CEiGCz2WC1WkFEUJYljDEoyxJFUcAYA2MMrLUwxoAklFLQWqPRaKDVauH29hbX19ceRKkjVjK/EUVRkCTH4zEBBGe73ebj4yPf3t5IksYYhkYQwMvLC0WEaZpSRKiU2kuttb+6dL99hhmNRkdBqCO+nE9rrRe1E2eVSHefSZIESikMBgNMp1MopWCMOW8bdeu+Kq21vvuQRFmWUEpBRDAcDg9C/0obrWqNJNHv99HpdCAi0FpDRGCtxXa7xWazwXK53KtzIs+yDOv1Gt1u9/uiDtUAACZJQgDUWhMAJ5PJwdo8z/n6+spms0kRoYgQgNfFbDYjSZZleRoNVEVRFLDW+qtLkkjTFE9PT3h+ft7r/27ZrNdrr62zaUBEoJT6L3f3i/v7+8raj4+Py/ZCbjO7urqq/KfzPK+Hmfvcadx9qKM5OcChDlMbgNrPA4dseKg9PznAoaUS6kjjEooAfwUgdEZOQl+mtYbWutLXfLV2d4cOFXEQQJ7n3uc7W+zM3FcMX1VtyDDz7VMJN9QvFgvM53Norf2gYq3Fw8MDbm5u/HNVte/v78iyzM8Qrvbu7g69Xq+y9iKPVS7yYMtZ59+q/ZNfIO4DESACRIAIEAEiwDnjH/GR2N7OVcY5AAAAAElFTkSuQmCC">';
function _calTone(k) {
  if (k === 'fail') return 'bad';
  if (k === 'cont') return 'ok';
  if (k === 'job' || k === 'appr') return 'warn';
  return 'off';
}
function _calIcon(e) {
  const tone = _calTone(e.k);
  const tag = e.tag || _CAL_KIND_JA[e.k] || '';
  return `<span class="dg-dot is-${tone}" aria-hidden="true"></span>${tag ? `<span class="cal-ev-tag">${esc(tag)}</span>` : ''}`;
}
const _calCard = (e, { date = false } = {}) => `<button type="button" class="cal-ev k-${e.k}" onclick="calOpenEvent(${e.i})">
    <span class="cal-ev-hd">${_calIcon(e)}<time>${date ? `${_calLabel(e.date)} ` : ''}${_calHm(e.at)}</time></span><b class="cal-ev-name">${esc(e.name)}</b>
    ${e.items ? _calItems(e.items) : (e.lines || []).filter(Boolean).length ? `<span class="cal-ev-lines">${e.lines.filter(Boolean).map((l) => `<i>${esc(l)}</i>`).join('')}</span>` : ''}</button>`;
// A mark in front of each idea says what became of it; the words are in the sheet.
const _CAL_WRITE = { done: '記事化済み', writing: '執筆中', failed: '執筆に失敗', queued: '執筆待ち' };
const _calMark = (it) => it.state === 'yes' ? (it.write === 'failed' ? '!' : '✓') : it.state === 'no' || it.state === 'expired' ? '×' : '';
/* The ideas of one slate usually open the same way (every 「AIのなぜ？」 idea is 「なぜAIは、…」), and
   that shared opening is what made the card tall. It is dropped on the card — the magazine name says
   it — and only up to a natural break, so no idea is cut mid-word. The sheet keeps the full titles. */
function _calSharedOpening(titles) {
  if (titles.length < 2) return '';
  let p = titles[0];
  for (const t of titles.slice(1)) { let i = 0; while (i < p.length && i < t.length && p[i] === t[i]) i++; p = p.slice(0, i); }
  const cut = Math.max(p.lastIndexOf('、'), p.lastIndexOf('は'), p.lastIndexOf('：'), p.lastIndexOf(' '));
  const lead = cut >= 1 ? p.slice(0, cut + 1) : '';
  // Worth it only when something substantial is left of every title.
  return lead.length >= 3 && titles.every((t) => t.length - lead.length >= 8) ? lead : '';
}
const _calItems = (items) => {
  const lead = _calSharedOpening(items.map((it) => it.title || ''));
  return `<span class="cal-ev-items">${items.map((it) => `<i class="st-${it.state}${it.write ? ` w-${it.write}` : ''}"><u>${_calMark(it)}</u>${esc(lead ? it.title.slice(lead.length).replace(/^[、\s]+/, '') : it.title)}</i>`).join('')}</span>`;
};

// ── The week on one time axis ──────────────────────────────────────────────
/* Seven day columns on one time axis; three fit, the rest scroll sideways (snapping per day).
   Every hour in which anything happens on any day gets a row, so an hour lines up across the week,
   and the stretches between shrink to a thin band.

   Scrolling is split by axis so a vertical swipe never drifts sideways: the box scrolls up and
   down; inside it only the day columns scroll left and right. A browser hands a gesture to the
   scroller of its own axis, which is the axis lock a single two-way scroller cannot give. The date
   row is its own strip, kept in step with the columns, and pinned at the top of the box; the hour
   labels sit outside the sideways scroller and take their row heights from it after drawing. */
function _calWeekAxis(days, evByDay, today) {
  const nowIso = new Date().toISOString(), nowH = _calHour(nowIso);
  const main = (d) => evByDay[d.date].filter((e) => e.k !== 'bg');
  const hours = [...new Set(days.flatMap((d) => main(d).map((e) => Math.floor(_calHour(e.at)))))].sort((a, b) => a - b);
  const segs = [];
  let prev = 0;
  for (const h of [...hours, 24]) {
    if (h > prev) {
      segs.push({ gap: true, a: prev, b: h });
    }
    if (h < 24) segs.push({ gap: false, a: h, b: h + 1 });
    prev = h + 1;
  }
  const cell = (d, s) => {
    const nowMark = d.date === today && nowH >= s.a && nowH < s.b ? `<span class="cal-wk-now" title="今 ${_calHm(nowIso)}"></span>` : '';
    if (s.gap) return `<div class="cal-wk-cell gap">${nowMark}</div>`;
    return `<div class="cal-wk-cell">${main(d).filter((e) => _calHour(e.at) >= s.a && _calHour(e.at) < s.b).map((e) => _calCard(e)).join('')}${nowMark}</div>`;
  };
  const head = days.map((d) => `<div class="cal-wk-hd${d.date === today ? ' today' : ''}${d.date < today ? ' past' : ''}${[' sun', '', '', '', '', '', ' sat'][_calWd(d.date)]}">
      <b>${Number(d.date.slice(5, 7))}/${Number(d.date.slice(8))}</b><span>${_CAL_WD[_calWd(d.date)]}</span></div>`).join('');
  const style = `style="--n:${days.length}"`;
  return `<div class="cal-wk"><div class="cal-wk-v" id="cal-wk-v">
      <div class="cal-wk-top"><div class="cal-wk-corner"></div><div class="cal-wk-hds" id="cal-wk-hds"><div class="cal-wk-row" ${style}>${head}</div></div></div>
      <div class="cal-wk-body">
        <div class="cal-wk-times">${segs.map((s) => `<div class="cal-wk-t${s.gap ? ' gap' : ''}">${s.gap ? '' : `${s.a}:00`}</div>`).join('')}</div>
        <div class="cal-wk-h" id="cal-wk-scroll"><div class="cal-wk-grid" ${style}>${segs.map((s) => days.map((d) => cell(d, s)).join('')).join('')}</div></div>
      </div></div></div>
`;
}

// After drawing: hour labels take their rows' heights, and the date strip follows the columns.
function _calWeekWire() {
  const sc = document.getElementById('cal-wk-scroll'), hds = document.getElementById('cal-wk-hds'), v = document.getElementById('cal-wk-v');
  if (!sc || !hds || !v) return;
  const n = CAL.days.length;
  const cells = sc.querySelectorAll('.cal-wk-cell');
  document.querySelectorAll('.cal-wk-times .cal-wk-t').forEach((t, r) => { t.style.height = `${cells[r * n]?.offsetHeight || 0}px`; });
  // The date strip follows the columns on the compositor where the browser can (CSS scroll-driven
  // animation, no lag); elsewhere it is moved per frame.
  const row = hds.firstElementChild;
  if (!CSS.supports?.('animation-timeline: --wkx')) {
    let raf = 0;
    sc.addEventListener('scroll', () => { if (!raf) raf = requestAnimationFrame(() => { raf = 0; row.style.transform = `translate3d(${-sc.scrollLeft}px,0,0)`; }); }, { passive: true });
  }
  const i = CAL.days.findIndex((d) => d.date === _calSel);
  if (i > 0) { sc.scrollLeft = (sc.querySelector('.cal-wk-cell')?.offsetWidth || 0) * i; if (!CSS.supports?.('animation-timeline: --wkx')) row.style.transform = `translate3d(${-sc.scrollLeft}px,0,0)`; }
  _calFit();
  const now = sc.querySelector('.cal-wk-now');
  if (now) v.scrollTop = Math.max(0, now.closest('.cal-wk-cell').offsetTop - 140);
}

/* The week grid fills the screen down to the tab bar. A fixed `100dvh - 300px` left a blank band
   on phones whose header and browser bars are a different height from the guess. */
function _calFit() {
  const v = document.getElementById('cal-wk-v');
  if (!v || !v.offsetParent) return;
  const area = v.closest('.page-area');
  const top = v.getBoundingClientRect().top + (area?.scrollTop || 0);
  const bar = document.querySelector('.mob-tab-bar');
  // A fixed bar has no offsetParent; whether it is shown is whether it has a box.
  const barBox = bar?.getClientRects().length ? bar.getBoundingClientRect() : null;
  const barTop = barBox && barBox.height ? barBox.top : window.innerHeight;
  const bottom = Math.min(window.innerHeight, barTop) - 10;
  v.style.maxHeight = 'none';
  v.style.height = `${Math.max(320, Math.round(bottom - top))}px`;  // as if the page were at its top
}
window.addEventListener('resize', () => { if (_calMode === 'week') _calFit(); }, { passive: true });

function _renderCalendar() {
  const box = document.getElementById('cal-body');
  if (!box || !CAL) return;
  const today = _calTodayKey();
  const month = _calMode === 'month';
  if (!CAL.days.some((d) => d.date === _calSel)) {
    const inView = CAL.days.filter((d) => !month || d.date.slice(0, 7) === _calMonthKey());
    _calSel = (inView.find((d) => d.date === today) ?? inView[0] ?? CAL.days[0]).date;
  }
  const range = document.getElementById('cal-range');
  if (range) range.textContent = _calRangeText();
  _calEv = [];
  _calBuildSlates();
  const evByDay = Object.fromEntries(CAL.days.map((d) => [d.date, _calEvents(d)]));
  if (month) {
    // Same events and colours as the week: one dot per thing on the day (up to six, then +n).
    const cell = (d) => {
      const ev = evByDay[d.date].filter((e) => e.k !== 'bg');
      const out = d.date.slice(0, 7) !== _calMonthKey();
      return `<button class="cal-m-cell${out ? ' out' : ''}${[' sun', '', '', '', '', '', ' sat'][_calWd(d.date)]}${d.date === today ? ' today' : ''}${d.date < today ? ' past' : ''}${d.date === _calSel ? ' sel' : ''}" onclick="calSelectDay('${d.date}')" aria-label="${_calLabel(d.date)} ${ev.length}件">
        <span class="cal-m-num">${Number(d.date.slice(8))}</span>
        <span class="cal-m-dots">${ev.slice(0, 4).map((e) => `<i class="k-${e.k}"></i>`).join('')}${ev.length > 4 ? `<small>+${ev.length - 4}</small>` : ''}</span></button>`;
    };
    const sel = CAL.days.find((d) => d.date === _calSel);
    const list = sel ? evByDay[sel.date].filter((e) => e.k !== 'bg') : [];
    box.innerHTML = `<div class="cal-month">${['月','火','水','木','金','土','日'].map((w) => `<div class="cal-m-wd">${w}</div>`).join('')}${CAL.days.map(cell).join('')}</div>
      ${sel ? `<section class="cal-mday"><div class="cal-mday-hd"><b>${_calLabel(sel.date)}</b><button class="act-btn" onclick="calSelectDay('${sel.date}')">週で見る</button></div>
        ${list.length ? `<div class="cal-mday-list">${list.map((e) => _calCard(e)).join('')}</div>` : '<div class="cal-empty">予定はありません</div>'}</section>` : ''}`;
    return;
  }
  box.innerHTML = _calWeekAxis(CAL.days, evByDay, today);
  _calWeekWire();
}

// In the month grid a tap selects a day (its events listed below); tapping it again opens the
// week starting on it.
function calSelectDay(key) {
  if (_calMode === 'month' && _calSel === key) { _calMode = 'week'; _calFrom = key; CAL = null; _loadCalendar(); return; }
  _calSel = key;
  _renderCalendar();
}

// ── Detail sheets ──────────────────────────────────────────────────────────
// Calendar sheets are a few lines: they take their own height, not the half-screen floor.
function _calSheet(html) {
  document.getElementById('detail-panel')?.classList.remove('panel-wide');
  document.getElementById('detail-panel')?.classList.add('panel-fit');
  document.getElementById('detail-content').innerHTML = `<div class="cal-sheet">${html}</div>`;
  document.getElementById('detail-overlay')?.classList.add('open');
  document.getElementById('detail-panel')?.focus();
}
const _calSheetHd = (k, title, sub, label) => `<div class="cal-sheet-top"><span class="cp-pill is-${_calTone(k)}">${esc(label || _CAL_KIND_JA[k] || '')}</span></div><div class="cal-sheet-hd">${esc(title)}</div>${sub ? `<div class="cal-item-meta">${esc(sub)}</div>` : ''}`;

// The X side of a day: what it is, and where to act on it (the X BOT screen).
function _calXSheet(e) {
  const x = e.x || {};
  const body = x.kind === 'plan'
    ? `<p class="cal-job-note">${esc(x.account)} の下書きを1件、自動でつくります（9時以降の最初のハートビート）。承認待ちが10件を超えている日は作りません。作られた下書きは X BOT の「候補を確認」に入ります。</p>`
    : x.kind === 'post'
      ? `<div class="cal-kv"><span>アカウント</span><b>${esc(x.account)}</b><span>投稿</span><b>${_calHm(x.at)}</b>${x.postUrl ? `<span>URL</span><b><a href="${esc(x.postUrl)}" target="_blank" rel="noopener">投稿を開く</a></b>` : ''}</div>`
      : `<div class="cal-kv"><span>作成</span><b>${x.made || 0}件${x.madeScheduled ? `（自動 ${x.madeScheduled}件）` : ''}</b><span>承認</span><b>${x.approved || 0}件</b></div>`;
  _calSheet(`${_calSheetHd('bg', e.name, `${_calLabel(e.date)} ${_calHm(e.at)}`, 'X')}${body}`);
}

function calOpenEvent(i) {
  const e = _calEv[i];
  if (!e) return;
  if (e.type === 'plan') return calMagazineSheet(e.plan.categoryId);
  if (e.type === 'job') return calEditJob(e.job.type);
  if (e.type === 'x') return _calXSheet(e);
  if (e.type === 'appr') {
    const sent = e.cards.some((c) => c.released);
    const open = e.items.some((it) => it.state === 'wait');
    const catId = e.cards[0].categoryId;
    const STATE = { wait: sent ? 'Discordで回答待ち' : '', no: '× 見送り', expired: '× 期限切れ（回答なし）' };
    return _calSheet(`${_calSheetHd('cont', e.name, `${_calLabel(e.date)} ${_calHm(e.at)} にDiscordの #approvals ${sent ? 'へ届きました' : 'へ届きます'}`, '記事案')}
      <div class="cal-ideas">${e.items.map((it) => `<div class="cal-idea st-${it.state}" id="cal-idea-${esc(it.card.id)}">
        <div><b>${esc(it.title)}</b>${it.card.description && it.state === 'wait' ? `<small>${esc(it.card.description)}</small>` : ''}
          <small class="cal-idea-st">${it.state === 'yes' ? `${_calMark(it)} ${/（自動）$/.test(it.card.decisionLabel || '') ? '自動で承認' : '承認'} · ${_CAL_WRITE[it.write]}${it.art?.wikiUrl ? ` · <a href="${esc(it.art.wikiUrl)}" target="_blank" rel="noopener">記事を開く</a>` : ''}` : STATE[it.state]}</small></div>
        ${it.state === 'wait' && !sent ? `<button class="cal-regen" onclick="calRegen('${esc(it.card.id)}',this)" aria-label="この案を作り直す" title="作り直す">↻</button>` : ''}</div>`).join('')}</div>
      ${open ? '<div class="cal-item-meta">届いてから24時間返事がなければ、1案目を自動で書きます。</div>' : ''}
      ${open && !sent ? `<label class="cal-field">届く日<select onchange="calMove('${esc(e.cards[0].id)}',this.value,this)">${Array.from({ length: 7 }, (_, i) => _calAdd(_calTodayKey(), i)).map((k) => `<option value="${k}"${k === e.date ? ' selected' : ''}>${_calLabel(k)}</option>`).join('')}</select></label>` : ''}
      ${catId ? _calMagSched(catId) : ''}`);
  }
  // a task
  const t = e.task;
  const cat = t.categoryId || (CAL.days.flatMap((d) => d.planned || []).find((p) => p.name === e.name)?.categoryId);
  const known = [...(TASK_STATS.recent || []), ...Object.values(ALL_BY_STATUS).flat()].some((x) => x.id === t.id);
  _calSheet(`${_calSheetHd(e.k, e.name, `${_calLabel(e.date)} ${_calHm(t.at)} · ${STATUS_JA[t.status] || t.status}`, e.tag)}
    <div class="cal-kv">
      <span>種類</span><b>${esc(TASK_TYPE_LABELS[t.type] || t.type)}</b>
      <span>開始</span><b>${_calHm(t.at)}</b>
      ${t.updatedAt && t.status !== 'pending' ? `<span>${t.status === 'running' ? '更新' : '終了'}</span><b>${_calHm(t.updatedAt)}</b>` : ''}
      ${t.error ? `<span>失敗の理由</span><b class="err">${esc(t.error)}</b>` : ''}
    </div>
    ${t.goal && _JA.test(t.goal.slice(0, 6)) ? `<p class="cal-job-note">${esc(t.goal)}</p>` : ''}
    <div class="cal-sheet-btns">
      ${cat ? `<button class="act-btn" onclick="calMagazineSheet('${esc(cat)}')">曜日・時刻を変える</button><button class="act-btn" onclick="closeDetail();calOpenMagazine('${esc(cat)}')">マガジンを開く</button>` : ''}
      ${known ? `<button class="act-btn" onclick="openTaskDetail('${esc(t.id)}')">タスクの記録</button>` : ''}
    </div>`);
}

// ── 定期ジョブ: when each recurring job runs and where it posts ──────────────
const _CAL_FREQ = { daily: '毎日', weekly: '毎週', monthly: '毎月' };
const _calHours = (sel) => Array.from({ length: 24 }, (_, h) => `<option value="${h}"${h === sel ? ' selected' : ''}>${String(h).padStart(2, '0')}:00</option>`).join('');

function _calScheduleText(s) {
  if (s.external) return '毎日（外部スケジューラ）';
  if (s.enabled === false) return '停止中';
  if (s.freq === 'hourly') return '毎時';
  const at = s.hour != null ? ` ${String(s.hour).padStart(2, '0')}:00` : '';
  if (s.freq === 'weekly') return `毎週${_CAL_WD[s.weekday]}曜${at}`;
  if (s.freq === 'monthly') return `毎月${s.dayOfMonth}日${at}`;
  return `毎日${at}`;
}

async function calToggleJobs(force) {
  const panel = document.getElementById('cal-jobs');
  if (!panel) return;
  panel.hidden = force === undefined ? !panel.hidden : !force;
  _renderCalNav();
  if (panel.hidden) return;
  panel.innerHTML = '<div class="cal-empty">読み込み中…</div>';
  try {
    const [jobs, ch] = await Promise.all([
      fetch(apiUrl('/api/job-schedules'), { headers: _authHeaders() }).then((r) => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json(); }),
      CAL_CHANNELS ? Promise.resolve({ channels: CAL_CHANNELS })
        : fetch(apiUrl('/api/channels'), { headers: _authHeaders() }).then((r) => r.json()).catch(() => ({ channels: {} })),
    ]);
    CAL_JOBS = jobs.jobs || [];
    CAL_CHANNELS = ch.channels || {};
  } catch (err) {
    panel.innerHTML = `<div class="cal-empty">定期ジョブを読み込めませんでした（${esc(err.message)}）</div>`;
    return;
  }
  _renderJobsPanel();
}

/* A job's own sheet: whether it runs, which day and hour, where it posts — each saved as it is
   changed. The full list of jobs is no longer a panel on the calendar; every job that matters
   appears on it, and tapping it is how it is edited. */
let _calJob = null;
async function calEditJob(type) {
  try {
    if (!CAL_JOBS) {
      const r = await fetch(apiUrl('/api/job-schedules'), { headers: _authHeaders() });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      CAL_JOBS = (await r.json()).jobs || [];
    }
    if (!CAL_CHANNELS) CAL_CHANNELS = (await fetch(apiUrl('/api/channels'), { headers: _authHeaders() }).then((r) => r.json()).catch(() => ({}))).channels || {};
  } catch (err) { showToast(`ジョブを読み込めませんでした（${err.message}）`, 'error'); return; }
  const j = CAL_JOBS.find((x) => x.type === type);
  if (!j) return;
  const s = j.schedule || {};
  _calJob = { type, posts: j.posts, defaultKey: j.defaultChannelKey || '', enabled: s.enabled !== false, freq: s.external ? 'daily' : s.freq, weekday: s.weekday ?? 1,
    dayOfMonth: s.dayOfMonth ?? 1, hour: s.hour ?? 9, destination: j.destination || {} };
  _calSheet(`${_calSheetHd('job', _calJobName(j), _CAL_DESC[type] || j.note || '', 'ジョブ')}<div id="cal-job-edit">${_calJobForm()}</div>`);
}
function _calJobForm() {
  const j = _calJob;
  const keys = Object.keys(CAL_CHANNELS || {}).sort();
  const destVal = j.destination.channelId ? '__id__' : (j.destination.channelKey || '');
  return `<label class="cal-switch"><span>動かす</span><span class="cat-switch"><input type="checkbox" role="switch"${j.enabled ? ' checked' : ''} onchange="_calJob.enabled=this.checked;calSaveJobSheet()"><span class="cat-switch-track" aria-hidden="true"></span></span></label>
    ${j.freq === 'weekly' ? `<div class="cal-field">曜日<div class="cal-wd-pick">${[1, 2, 3, 4, 5, 6, 0].map((w) => `<button class="cal-wd${w === j.weekday ? ' on' : ''}" onclick="_calJob.weekday=${w};calSaveJobSheet()">${_CAL_WD[w]}</button>`).join('')}</div></div>` : ''}
    ${j.freq === 'monthly' ? `<label class="cal-field">日にち<select onchange="_calJob.dayOfMonth=Number(this.value);calSaveJobSheet()">${Array.from({ length: 28 }, (_, i) => `<option value="${i + 1}"${i + 1 === j.dayOfMonth ? ' selected' : ''}>毎月${i + 1}日</option>`).join('')}</select></label>` : ''}
    <label class="cal-field">時刻<select onchange="_calJob.hour=Number(this.value);calSaveJobSheet()">${_calHours(j.hour)}</select></label>
    ${j.posts ? `<label class="cal-field">投稿先<select onchange="_calJob.destination=this.value?{channelKey:this.value}:{};calSaveJobSheet()">
      <option value=""${destVal === '' ? ' selected' : ''}>${j.defaultKey ? `#${esc(j.defaultKey)}（既定）` : '既定の場所'}</option>
      ${keys.map((k) => `<option value="${esc(k)}"${destVal === k ? ' selected' : ''}>#${esc(k)}</option>`).join('')}
      ${destVal === '__id__' ? '<option value="__id__" selected disabled>指定のチャンネル</option>' : ''}</select></label>` : ''}`;
}
async function calSaveJobSheet() {
  const j = _calJob;
  document.getElementById('cal-job-edit').innerHTML = _calJobForm();
  const res = await fetch(apiUrl(`/api/job-schedules/${encodeURIComponent(j.type)}`), {
    method: 'PUT', headers: { ..._authHeaders(), 'Content-Type': 'application/json' },
    body: JSON.stringify({ enabled: j.enabled, freq: j.freq, hour: j.hour, weekday: j.weekday, dayOfMonth: j.dayOfMonth, destination: j.destination }),
  }).catch(() => null);
  const data = await res?.json().catch(() => null);
  if (!res?.ok) { showToast(data?.error || '保存できませんでした', 'error'); return; }
  CAL_JOBS = CAL_JOBS.map((x) => (x.type === j.type ? data.job : x));
  showToast('保存しました', 'success');
  _loadCalendar();
}

function _renderJobsPanel() {
  const panel = document.getElementById('cal-jobs');
  if (!panel || !CAL_JOBS) return;
  const groups = [['news', 'ニュース'], ['research', '調査・偵察'], ['review', 'レビュー・監査']];
  const sys = CAL_JOBS.filter((j) => j.system);
  panel.innerHTML = `<div class="cal-jobs-hd">定期ジョブ <span>いつ動き、どこへ投稿するか</span>
      <button class="act-btn cal-jobs-close" onclick="calToggleJobs(false)" aria-label="閉じる">閉じる</button></div>
    ${groups.map(([g, label]) => {
      const list = CAL_JOBS.filter((j) => j.group === g && !j.system);
      return list.length ? `<div class="cal-group-label">${label}</div>${list.map(_calJobEditor).join('')}` : '';
    }).join('')}
    ${sys.length ? `<details class="cal-sys"><summary class="cal-group-label">システム（オン／オフのみ）</summary>
      ${sys.map(_calSystemJob).join('')}</details>` : ''}`;
}

// Housekeeping jobs: their cadence is what they are, so the only control is the switch.
function _calSystemJob(j) {
  const on = j.schedule.enabled !== false;
  return `<label class="cal-sys-row">
    <span class="cal-item-title">${esc(_calJobName(j))}</span>
    <span class="cal-item-meta">${esc(_calScheduleText(j.schedule))}</span>
    <span class="cat-switch"><input type="checkbox" role="switch"${on ? ' checked' : ''} onchange="calToggleSystemJob('${esc(j.type)}',this)" aria-label="${esc(j.label)}"><span class="cat-switch-track" aria-hidden="true"></span></span>
  </label>`;
}

async function calToggleSystemJob(type, input) {
  input.disabled = true;
  const enabled = input.checked;
  // Switching a job back on returns it to the built-in behaviour, which is what "on" means here.
  const res = await fetch(apiUrl(`/api/job-schedules/${encodeURIComponent(type)}`), enabled
    ? { method: 'DELETE', headers: _authHeaders() }
    : { method: 'PUT', headers: { ..._authHeaders(), 'Content-Type': 'application/json' }, body: JSON.stringify({ enabled: false }) },
  ).catch(() => null);
  const data = await res?.json().catch(() => null);
  input.disabled = false;
  if (!res?.ok) { input.checked = !enabled; showToast(data?.error || '切り替えられませんでした', 'error'); return; }
  showToast(enabled ? 'オンにしました' : 'オフにしました', 'success');
  CAL_JOBS = CAL_JOBS.map((j) => (j.type === type ? data.job : j));
}

function _calJobEditor(j) {
  const s = j.schedule;
  const dest = j.destination || {};
  const keys = Object.keys(CAL_CHANNELS || {}).sort();
  const destVal = dest.channelId ? '__id__' : (dest.channelKey || '');
  const destOpts = [`<option value=""${destVal === '' ? ' selected' : ''}>既定（${esc(j.defaultChannelKey || '—')}）</option>`]
    .concat(keys.map((k) => `<option value="${esc(k)}"${destVal === k ? ' selected' : ''}>#${esc(k)}${CAL_CHANNELS[k]?.asThread ? '（スレッド）' : ''}</option>`))
    .concat([`<option value="__id__"${destVal === '__id__' ? ' selected' : ''}>チャンネル／スレッドIDを指定…</option>`]).join('');
  const freq = s.external ? 'daily' : s.freq;
  return `<details class="cal-job-card" id="cal-job-${esc(j.type)}">
    <summary>
      <span class="cal-item-title">${esc(_calJobName(j))}</span>
      <span class="cal-item-meta">${esc(_calScheduleText(s))}${j.nextRunAt ? ` · 次回 ${esc(_calLabel(new Date(Date.parse(j.nextRunAt) + 9 * 3600e3).toISOString().slice(0, 10)))} ${esc(_calTime(j.nextRunAt))}` : ''}</span>
      ${j.managed ? srcChip('カスタム', 'purple') : srcChip('既定')}
    </summary>
    <form class="cal-job-form" onsubmit="event.preventDefault();calSaveJob('${esc(j.type)}',this)">
      ${j.note ? `<p class="cal-job-note">${esc(j.note)}</p>` : ''}
      <label class="cal-field cal-field-row"><input type="checkbox" name="enabled"${s.enabled !== false ? ' checked' : ''}> 有効</label>
      <label class="cal-field">頻度
        <select name="freq" onchange="this.form.dataset.freq=this.value">
          ${Object.entries(_CAL_FREQ).map(([v, l]) => `<option value="${v}"${v === freq ? ' selected' : ''}>${l}</option>`).join('')}
        </select></label>
      <label class="cal-field cal-only-weekly">曜日
        <select name="weekday">${_CAL_WD.map((w, i) => `<option value="${i}"${i === (s.weekday ?? 1) ? ' selected' : ''}>${w}曜</option>`).join('')}</select></label>
      <label class="cal-field cal-only-monthly">日
        <select name="dayOfMonth">${Array.from({ length: 28 }, (_, i) => `<option value="${i + 1}"${i + 1 === (s.dayOfMonth ?? 1) ? ' selected' : ''}>${i + 1}日</option>`).join('')}</select></label>
      <label class="cal-field">時刻（日本時間）
        <select name="hour">${_calHours(s.hour ?? 9)}</select></label>
      ${j.posts ? `<label class="cal-field">投稿先
        <select name="dest" onchange="this.form.dataset.dest=this.value">${destOpts}</select></label>
      <label class="cal-field cal-only-id">チャンネル／スレッドID
        <input name="channelId" inputmode="numeric" value="${esc(dest.channelId || '')}" placeholder="例: 1234567890123456789"></label>`
      : '<p class="cal-job-note">このジョブの出力は承認カードなので、#approvals に届きます（カレンダーで日を振り分けます）。</p>'}
      <div class="cal-item-actions">
        <button type="submit" class="act-btn resume">保存</button>
        ${j.managed ? `<button type="button" class="act-btn cancel cal-reset" onclick="calResetJob('${esc(j.type)}',this)">既定に戻す</button>` : ''}
      </div>
    </form>
  </details>`.replace('<form class="cal-job-form"', `<form class="cal-job-form" data-freq="${freq}" data-dest="${destVal}"`);
}

async function calSaveJob(type, form) {
  const f = new FormData(form);
  const destSel = f.get('dest') ?? '';
  const body = {
    enabled: form.enabled.checked,
    freq: f.get('freq'),
    hour: Number(f.get('hour')),
    weekday: Number(f.get('weekday')),
    dayOfMonth: Number(f.get('dayOfMonth')),
    destination: destSel === '__id__' ? { channelId: String(f.get('channelId') || '').trim() }
      : destSel ? { channelKey: destSel } : {},
  };
  const btn = form.querySelector('button[type=submit]');
  btn?.setAttribute('disabled', 'true');
  const res = await fetch(apiUrl(`/api/job-schedules/${encodeURIComponent(type)}`), {
    method: 'PUT', headers: { ..._authHeaders(), 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  }).catch(() => null);
  const data = await res?.json().catch(() => null);
  btn?.removeAttribute('disabled');
  if (!res?.ok) { showToast(data?.error || '保存できませんでした', 'error'); return; }
  showToast('保存しました。次の回から反映されます', 'success');
  CAL_JOBS = CAL_JOBS.map((j) => (j.type === type ? data.job : j));
  _renderJobsPanel();
  document.getElementById('cal-job-' + type)?.setAttribute('open', '');
  _loadCalendar();
}

async function calResetJob(type, btn) {
  if (!window.confirm('このジョブを既定の動きに戻しますか？')) return;
  btn?.setAttribute('disabled', 'true');
  const res = await fetch(apiUrl(`/api/job-schedules/${encodeURIComponent(type)}`), { method: 'DELETE', headers: _authHeaders() }).catch(() => null);
  const data = await res?.json().catch(() => null);
  if (!res?.ok) { btn?.removeAttribute('disabled'); showToast(data?.error || '戻せませんでした', 'error'); return; }
  showToast('既定に戻しました', 'success');
  CAL_JOBS = CAL_JOBS.map((j) => (j.type === type ? data.job : j));
  _renderJobsPanel();
  _loadCalendar();
}

function _calArticle(a) {
  return `<div class="cal-item done">
    <span class="cal-item-title">${a.wikiUrl ? `<a href="${esc(a.wikiUrl)}" target="_blank" rel="noopener">${esc(a.title)}</a>` : esc(a.title)}</span>
    <span class="cal-item-meta">${esc([_calTime(a.createdAt), a.categoryName, a.bundleId ? 'まとめ済み' : ''].filter(Boolean).join(' · '))}</span>
  </div>`;
}

function _calBundle(b) {
  return `<div class="cal-bundle">
    <div class="cal-bundle-hd">
      <span class="cal-item-title">📦 ${esc(b.label)}（${b.count}本）</span>
      <button class="act-btn resume" onclick="calDownloadBundle('${esc(b.id)}','${esc(b.fileName)}',this)">ファイルを保存</button>
    </div>
    <ol class="cal-bundle-list">${(b.titles || []).map((t) => `<li>${esc(t)}</li>`).join('')}</ol>
  </div>`;
}


async function calMove(id, slotDate, sel) {
  sel.disabled = true;
  const res = await fetch(apiUrl(`/api/proposals/${id}/slot`), {
    method: 'POST', headers: { ..._authHeaders(), 'Content-Type': 'application/json' },
    body: JSON.stringify({ slotDate }),
  }).catch(() => null);
  const data = await res?.json().catch(() => null);
  sel.disabled = false;
  if (!res?.ok) { showToast(data?.error || '移動できませんでした', 'error'); return; }
  showToast(`${_calLabel(slotDate)} に移しました`, 'success');
  _loadCalendar();
}

// The file needs the auth header, so it is fetched and handed to the browser as a blob.
async function calDownloadBundle(id, fileName, btn) {
  btn?.setAttribute('disabled', 'true');
  try {
    const res = await fetch(apiUrl(`/api/note-imports/${encodeURIComponent(id)}/file`), { headers: _authHeaders() });
    if (!res.ok) throw new Error((await res.json().catch(() => null))?.error || `HTTP ${res.status}`);
    const url = URL.createObjectURL(await res.blob());
    const a = Object.assign(document.createElement('a'), { href: url, download: fileName || `note-bundle-${id}.xml` });
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  } catch (err) {
    showToast(`保存できませんでした（${err.message}）`, 'error');
  } finally {
    btn?.removeAttribute('disabled');
  }
}

function _buildCategoryCards() {
  if (!CATEGORIES.length) {
    return `<div style="color:var(--m);font-size:11px;padding:8px 0">マガジンがありません。「マガジンを探す」で提案を生成できます。</div>`;
  }
  const order = { suggested: 0, active: 1, paused: 2, blocked: 3 };
  const flagged = CATEGORIES.filter((c) => _CAT_FLAG[_catFlag(c)]);
  if (!flagged.length) _catFlaggedOnly = false;
  const cards = [...(_catFlaggedOnly ? flagged : CATEGORIES)]
    .sort((a, b) => (order[a.status] ?? 9) - (order[b.status] ?? 9))
    .map(_categoryTile).join('');
  return `${_catAlertStrip(flagged, _catFlaggedOnly)}<div class="cat-tile-grid loaded">${cards}</div>`;
}

/* 読者の反応 (Note M3): what readers did with each magazine, next to the editor's own stars.
 *
 * `c.results` is written by hachi-core's syncCategoryResults() from note's public stats and the
 * manual PV/sales entries; `c.rating` stays the operator's manual ★ and is never blended in. A flag
 * is advice only — nothing here pauses a magazine — so the strip offers a filter, not an action,
 * and every card keeps its one main button. Unmeasured numbers are left out rather than shown as 0,
 * and a magazine with fewer than five settled posts is never judged. */
const _CAT_FLAG = { zero_reach: { cls: 'is-bad', label: '反応ゼロ' }, weak: { cls: 'is-warn', label: '要見直し' } };
const _CAT_MIN_SETTLED = 5;
let _catFlaggedOnly = false;
// A rejected (blocked) magazine no longer runs, so its last results stay frozen: it is not
// up for review any more and is left out of the count, the filter and the flag tags.
const _catFlag = (c) => (c.status === 'blocked' ? null : c.results?.flag);
function toggleCatFlagged() { _catFlaggedOnly = !_catFlaggedOnly; _renderTopics(); }

const _catNum = (n, digits = 0) => Number(n).toLocaleString('ja-JP', { minimumFractionDigits: digits, maximumFractionDigits: digits });

function _catAlertStrip(flagged, only) {
  if (!flagged.length) return '';
  const zero = flagged.filter((c) => _catFlag(c) === 'zero_reach').length;
  const weak = flagged.length - zero;
  const parts = [zero ? `反応ゼロ ${zero}件` : '', weak ? `伸び悩み ${weak}件` : ''].filter(Boolean).join(' · ');
  return `<div class="dg-cat-alert" role="status">
    <div class="dg-cat-alert-txt">
      <b><span class="dg-dot ${zero ? 'is-bad' : 'is-warn'}" aria-hidden="true"></span>要見直しのマガジン ${flagged.length}件</b>
      <small>${parts}（公開3日以上・${_CAT_MIN_SETTLED}本以上）</small>
    </div>
    <button type="button" class="ws-more dg-cat-alert-btn" aria-pressed="${only}" onclick="toggleCatFlagged()">${only ? 'すべて表示' : '対象だけ見る'}</button>
  </div>`;
}

// The tile's one-line answer: per-post numbers once judged, otherwise how far it is from being judged.
function _catResultsLine(c) {
  const x = c.results;
  if (!x || !x.totalOnNote) return '';
  const settled = x.settled || 0;
  const views = x.meanViews != null ? `閲覧 ${_catNum(x.meanViews)}/本` : '';
  const likes = x.meanLikes != null ? `♡${_catNum(x.meanLikes, 1)}/本` : '';
  if (settled >= _CAT_MIN_SETTLED) {
    const sales = x.revenueYen != null ? `売上 ¥${_catNum(x.revenueYen)}` : '';
    const why = _CAT_FLAG[_catFlag(c)] && x.flagReason ? `<div class="acard-results-why">${esc(x.flagReason)}</div>` : '';
    return `<div class="acard-results">${[views, likes, sales].filter(Boolean).join(' · ')}${why}</div>`;
  }
  if (settled > 0) {
    return `<div class="acard-results is-muted">${[`集計中 ${settled}/${_CAT_MIN_SETTLED}本`, views, likes].filter(Boolean).join(' · ')}</div>`;
  }
  return x.tooNew ? `<div class="acard-results is-muted">公開直後 ${x.tooNew}本（3日後に集計）</div>` : '';
}

function _catFlagTag(c) {
  const f = _CAT_FLAG[_catFlag(c)];
  return f ? `<span class="ws-tag ${f.cls}">${f.label}</span>` : '';
}

// The detail sheet's 読者の反応 block: reader numbers and the manual ★ side by side, labelled apart.
function _catResultsBlock(c) {
  const x = c.results;
  if (!x || (!x.totalOnNote && x.revenueYen == null)) return '';
  const r = c.rating || {};
  const settled = x.settled || 0;
  const kpi = (label, val, sub) => `<div class="cat-kpi"><span>${label}</span><b>${val}</b><small>${sub}</small></div>`;
  const cells = [
    x.meanViews != null ? kpi('平均閲覧', `${_catNum(x.meanViews)}<i>/本</i>`, `${x.measuredViews || 0}本で計測`) : '',
    x.meanLikes != null ? kpi('平均スキ', `${_catNum(x.meanLikes, 1)}<i>/本</i>`,
      x.zeroLikeRate != null ? `スキ0率 ${Math.round(x.zeroLikeRate * 100)}%` : `${settled}本で計測`) : '',
    x.revenueYen != null ? kpi('売上', `¥${_catNum(x.revenueYen)}`, `${x.measuredRevenue || 0}本で記録`) : '',
    settled >= _CAT_MIN_SETTLED && x.readerScore != null
      ? kpi('読者評価', `${_catNum(x.readerScore, 1)}<i> / 5</i>`, x.reachBasis === 'views+likes' ? '閲覧＋スキ基準' : 'スキ基準') : '',
    kpi('手動評価', r.count ? `★${r.average}` : '—', `${r.count ? `${r.count}本 · ` : ''}自動更新なし`),
  ].filter(Boolean).join('');
  const basis = [`note掲載 ${x.totalOnNote || 0}本`, `閲覧取得 ${x.measuredViews || 0}本`, x.tooNew ? `公開直後 ${x.tooNew}本` : '']
    .filter(Boolean).join('・');
  const notes = [
    `公開3日以上の${settled}本で集計（${basis}）。`,
    x.flag === 'insufficient' && x.flagReason ? `${esc(x.flagReason)}。` : '',
    x.revenueYen == null ? '売上は未記録のため非表示。' : '',
    'フラグは提案のみで自動停止しません。',
  ].join('');
  return `<div class="cat-block cat-results">
    <div class="cat-block-hd">読者の反応 ${_catFlagTag(c)}</div>
    ${_CAT_FLAG[_catFlag(c)] && x.flagReason ? `<div class="cat-results-why">${esc(x.flagReason)}</div>` : ''}
    <div class="cat-results-kpis">${cells}</div>
    <div class="cat-hint">${notes}</div>
  </div>`;
}

// One tile answers only: what is this, is it running, is it any good, when does it fire next.
// Everything else lives behind the click — same two-level structure as the agents page.
// Format marks reuse the dashboard's embossed .ni icon language rather than emoji. A full-colour
// raster glyph sits *on* a neumorphic surface; an embossed mark is *part* of it.
// The money state was an unlabelled icon whose shadow was clipped by the footer's overflow.
// A named chip says which scheme is in play, which is the thing worth knowing at a glance.
const _MONEY_LABEL = { amazon: 'Amazon', paid: '有料', sponsor: 'PR' };

const _CAT_FMT = {
  news_reflection: 'news', analysis: 'analysis', narrative: 'narrative',
  tutorial: 'tutorial', listicle: 'listicle', review: 'review',
};

/* The one action a tile offers inline.
 *
 * Every status has exactly one obvious next move, and it took two taps to reach — open the detail
 * overlay, find the button, tap again — for something as routine as approving a scouted topic.
 * That one is here; 却下 deliberately stays in the detail only, because it is the single
 * irreversible action on this screen ("do not re-suggest") and it should keep costing a deliberate
 * trip rather than sitting one stray thumb away from 承認. */
const _CAT_QUICK = {
  suggested: { action: 'approve', label: '承認' },
  active:    { action: 'pause',   label: '停止' },
  paused:    { action: 'resume',  label: '再開' },
  blocked:   { action: 'resume',  label: '復帰' },
};
const _CAT_DOT = { suggested: 'is-warn', active: 'is-ok', paused: 'is-off', blocked: 'is-bad' };

/* The mapping, changeable where the result of it is being looked at.
 *
 * Picking a title style and seeing what it does to this category's thumbnails were two screens
 * apart — open the detail, change a select, save, wait, go back. Judging a look is iterative, so
 * that round trip was the whole cost of the feature. Both controls sit under the picture instead.
 *
 * 変える re-renders type over the picture already generated for this category, which is free and
 * immediate; 絵を作り直す is the one that spends a pro-tier image call, and says so. */
/* Two stored samples in the tile's one picture slot — the same `.acard-shots` frame the old
 * four-panel grid used, holding two actually different photographs instead of one re-lettered four
 * ways: a symmetric, centred composition and a photograph extended sideways to carry the headline
 * (`visual.samples.center` / `.side`, written by POST .../sample with { pattern }). Each is missing
 * until generated — a pro-tier call — so an empty slot holds a button in place of the image rather
 * than a blank frame; a filled one gets a small redraw affordance in its own caption, not a second
 * row of controls. Falls back to the old single generic thumbnail when the category has neither
 * slot and no recipe pinned yet — there is nothing to choose between until it does. */
function _catPatternGrid(c, v) {
  const canGenerate = c.status === 'active' || c.status === 'paused';
  const samples = v.samples || {};
  if (!samples.center?.url && !samples.side?.url && !v.sampleUrl && !v.imagePrompt) {
    return `<div class="acard-thumb" data-cat-thumb="${esc(c.id)}"></div>`;
  }
  const panel = (key, label) => {
    const s = samples[key] || {};
    const img = s.url
      ? `<img src="${esc(s.url)}" alt="${esc(c.name)} ${label}見本" loading="lazy"
           onclick="event.stopPropagation();_openLightbox('${esc(s.url)}','${esc(c.name)}・${label}')">`
      : (canGenerate
        ? `<button class="cat-quick" id="cat-pattern-btn-${key}-${esc(c.id)}"
             onclick="event.stopPropagation();regenCategorySamplePattern('${esc(c.id)}','${key}')"
             title="画像を1枚生成します（pro課金）">作る</button>`
        : '');
    const redo = s.url && canGenerate
      ? `<button class="acard-shot-redo" id="cat-pattern-btn-${key}-${esc(c.id)}"
           onclick="event.stopPropagation();regenCategorySamplePattern('${esc(c.id)}','${key}')"
           title="作り直す（pro課金）">↻</button>`
      : '';
    return `<figure class="acard-shot"><div class="acard-shot-img">${img}</div
      ><figcaption>${label}${redo}</figcaption></figure>`;
  };
  return `<div class="acard-shots">${panel('center', '中央')}${panel('side', 'サイド')}</div>`;
}

function _catTileMapBar(c, v) {
  /* What the bar carries depends on what the tile is *for*, which depends on the status.
   *
   * It grew to four selects plus a button, and the tile ended up showing thirteen things above a
   * title that sat underneath them — the thing that identifies the card, below its settings. Counted
   * against the rule the design audit applies to everything else here (a surface carries what its
   * decision needs, and no more), most of that is tuning shown to someone who has not yet decided
   * whether to keep the category at all.
   *
   * 未承認 — the decision is 承認 or 削除, and it is made from the picture and the title. No tuning.
   *          The one exception is a category with no picture yet: it cannot be judged without one,
   *          so 絵をつける stays. 絵を作り直す does not — re-rolling a picture you already have is
   *          tuning, and it costs a pro-tier call.
   * 承認済み — the decision is how it should look, so the one control that changes the look is here,
   *          where its result is. Judging a look is iterative and this is what saves the round trip.
   *
   * 見出しの絵・本文中の絵・配色 move to the detail panel in both states. The two recipes change what
   * would be *generated* later, so their effect is not visible on the tile anyway; 配色 is not a
   * choice at all any more — it follows the 文字スタイル above it. */
  const row = (key, label, kind, cur, handler) => `
    <label class="acard-mapf">
      <select class="cat-in acard-map-sel is-row" data-label="${label}" data-selected="${esc(cur || '')}" data-kind="${kind}"
        id="cat-tile${key}-${esc(c.id)}" onchange="${handler}"
        aria-label="${esc(c.name)} の${label}">
        <option value="">自動</option>
      </select>
    </label>`;
  /* No picture button.
   *
   * It existed for a decision nobody has to make any longer: approving draws a sample once, and
   * changing the style or the colour redraws it once, because a picture is composed *for* the
   * combination that will be laid over it. What was left for the button was re-rolling a picture
   * that already matches — a pro-tier call buying a different picture rather than a better one.
   *
   * The two selects are the decisions that remain: which lettering, and which kind of picture. Both
   * are free to change here — the lettering re-renders over the photograph already stored, and the
   * recipe only decides what the *next* generation produces. */
  /* A proposal has no style or picture yet, which reads as broken unless the tile says what
     approving does: the server picks both and draws the first sample (the approve route). */
  if (c.status === 'suggested') {
    // Suggestions expire two days after they are made (article.suggestedCategoryTtlDays).
    const t = c.createdAt;
    const ms = typeof t === 'string' ? Date.parse(t) : ((t?._seconds ?? t?.seconds ?? NaN) * 1000);
    const left = Number.isFinite(ms) ? Math.max(0, Math.round((ms + 2 * 86400e3 - Date.now()) / 3600e3)) : null;
    return `<div class="cat-hint" style="padding:0 2px;min-height:0">承認すると、文字スタイルと画風を自動で選び、見本を作ります（pro課金・30秒ほど）。${left != null ? `<b>未承認のままだと、あと${left}時間で自動的に削除されます。</b>` : '未承認のまま2日たつと自動的に削除されます。'}</div>`;
  }
  if (c.status !== 'active') return '';
  /* Information, not controls. The tile used to carry two pickers that duplicated the detail panel;
     what a scan of the grid needs is what each magazine *is*: who it is for, how it looks, in what
     colours. Changing any of it is one tap away in the panel. Names fill in once the catalogues load. */
  const t = c.targeting || {};
  const reader = [
    t.ageMin != null && t.ageMax != null ? `${t.ageMin}〜${t.ageMax}歳` : '',
    t.gender === 'male' ? '男性中心' : t.gender === 'female' ? '女性中心' : '',
    t.specialization ? String(t.specialization).split(/[（(]/)[0] : '',
  ].filter(Boolean).join('・');
  const pal = c.palette;
  const fact = (k, val) => `<div class="acard-fact"><dt>${k}</dt><dd>${val}</dd></div>`;
  return `<dl class="acard-facts">
    ${reader ? fact('読者', esc(reader)) : ''}
    ${fact('文字', `<span data-name-preset="${esc(v.heroPreset || '')}">${esc(v.heroPreset ? (_heroPresets.find((p) => p.id === v.heroPreset)?.name || '…') : '記事ごと')}</span>`)}
    ${fact('画風', `<span data-name-recipe="${esc(v.imagePrompt || '')}">${esc(v.imagePrompt ? (_imagePrompts.find((r) => r.id === v.imagePrompt)?.name || '…') : '記事ごと')}</span>`)}
    ${pal ? fact('色', `<span class="acard-pal"><i style="background:${esc(pal.fill)}"></i><i style="background:${esc(pal.stroke)}"></i><i style="background:${esc(pal.emphasis)}"></i></span>`) : ''}
  </dl>`;
}

/* Repaint the palette swatch after the pinned style changed, without a full grid reload.
   `_loadTopics()` would be the honest thing, but it re-renders the tile from the *stored* sample and
   would throw away the preview just rendered for the style being judged — the one picture the
   operator is looking at while making this choice.

   The swatch is now the only place the three colours appear on a tile: the labelled 配色 row was
   removed along with the other tuning controls, because it was never a control — it reports what the
   文字スタイル above it produced, and three squares next to that select say so in a tenth of the
   space. `palette` and `paletteSource` are still decided by GET /api/article-categories; this is a
   deliberately trivial second resolution (the pinned style's palette, or nothing) that never
   reproduces the `visual.palette` fallback, so the server's answer wins on the next real read. */
function _refreshCatPalette(c, preset) {
  const id = preset?.styleSpec?.palette;
  const pal = id ? (CAT_META?.palettes || []).find((p) => p.id === id) : null;
  if (pal) { c.palette = pal; c.paletteSource = 'preset'; }
  else if (c.paletteSource === 'preset' || !preset) { c.palette = null; c.paletteSource = 'style'; }
  const card = document.querySelector(`.acard[data-id="${CSS.escape(c.id)}"]`);
  const chip = card?.querySelector('.cat-chip.cat-pal');
  if (!card) return;
  if (!pal) { chip?.remove(); return; }
  const swatches = [pal.fill, pal.stroke, pal.emphasis]
    .map((h) => `<i style="background:${esc(h)}"></i>`).join('');
  const title = `配色「${esc(pal.name)}」— 固定した文字スタイル由来（塗り ${esc(pal.fill)} / 縁 ${esc(pal.stroke)} / 強調 ${esc(pal.emphasis)}）`;
  if (chip) { chip.title = title; chip.innerHTML = swatches; return; }
  card.querySelector('.acard-foot')?.insertAdjacentHTML('beforeend',
    `<span class="cat-chip cat-pal via-preset" title="${title}">${swatches}</span>`);
}

async function setCategoryRecipe(id, field, value) {
  const res = await fetch(apiUrl(`/api/article-categories/${id}`), {
    method: 'PATCH', headers: { ..._authHeaders(), 'Content-Type': 'application/json' },
    body: JSON.stringify({ visual: { [field]: value } }),
  }).catch(() => null);
  if (!res?.ok) { showToast('変更できませんでした', 'error'); return; }
  const c = (CATEGORIES || []).find((x) => x.id === id);
  if (c?.visual) c.visual[field] = value;
  /* The four panels borrow their pictures from the chosen recipe's stored samples, so changing the
     recipe changes what they are drawn over — and "what does this recipe look like" is exactly the
     question being asked at the moment of choosing. Free: the samples already exist and only the
     lettering is re-rendered. */
  if (field === 'imagePrompt') { _catThumbDone.delete(id); _loadCatShots(id); }
  const recipe = value ? _imagePrompts.find((r) => r.id === value) : null;
  /* Says "描き直しています", not "次から使われます". The server queues a redraw on this field the
     moment it changes — but only for a category that already has a picture, and only when the new
     value actually pins something, so the message has to be true of the case in hand rather than of
     the feature in general. Clearing back to 自動 pins nothing and redraws nothing. */
  const redrawing = value && c?.visual?.sampleAt;
  showToast(value
    ? `${recipe?.name || value} に固定しました。${redrawing ? '絵を描き直しています（30秒ほど）。' : '次に絵を作るときから使われます。'}`
    : '自動に戻しました。', 'success');
  /* Telling someone a picture is being redrawn and then never showing it is the same defect as a
     button that appears to do nothing — so the promise collects itself. One late refresh, not a
     poll: the task is a single image call with a known rough duration, and there is no per-task
     endpoint for this path to watch. */
  if (redrawing) setTimeout(() => { _catThumbDone.delete(id); _loadTopics(); }, 35000);
}

function _categoryTile(c) {
  const st = _CAT_STATUS[c.status] ?? { label: c.status, color: 'var(--m)' };
  const r = c.rating || {};
  const style = c.style || {};
  const v = c.visual || {};
  const fmt = _CAT_FMT[style.format] || 'analysis';
  const earns = ((c.monetization || {}).mode || 'none') !== 'none';
  const freq = (CAT_META?.frequencies || []).find(f => f.id === c.frequency)?.label || c.frequency;
  const statusClass = c.status === 'active' ? 'done' : c.status === 'suggested' ? 'running' : c.status === 'blocked' ? 'failed' : 'idle';
  const quick = _CAT_QUICK[c.status];
  /* Whether a mapping exists is visualised two ways: the thumbnail itself (rendered lazily below,
     for the common "文字スタイル固定" case), and a small marker for pins harder to see
     at a glance — an icon rather than text, since a category grid is scanned, not read, and
     spelling out 見出しの絵/本文の絵 would be the longest text on the card for something most
     categories leave on 自動. */
  return `<div class="acard ${statusClass}" data-id="${c.id}" role="button" tabindex="0"
    aria-label="${esc(c.name)} の設定を開く"
    onkeydown="if(event.key==='Enter'||event.key===' '){event.preventDefault();openCategoryDetail('${c.id}')}"
    onclick="openCategoryDetail('${c.id}')">
    ${/* Two panels: 中央 and サイド, from `visual.samples.center`/`.side` — two different
          photographs, not one photograph shown four ways. The grid used to redraw one stored
          ground with the headline set short/long × centred/left, which answers "does this style
          hold up under real copy" but not "which composition suits this category" — a question
          that needs two actually different pictures (a symmetric centred scene vs. one built to
          carry the headline on its own extended backdrop), so it cannot be answered by re-lettering
          a single stored ground for free the way the four-panel grid did. Each slot costs a
          pro-tier generation and is made on request (regenCategorySamplePattern), drawn in the
          category's own pinned 文字スタイル so what is judged here is the real thing. */ ''}
    ${/* No picture before approval: a suggestion is a question about the topic, and its samples
         are made when it is approved. */ c.status === 'suggested' ? '' : _catPatternGrid(c, v)}
    <div class="acard-info">
      <div class="acard-name">${esc(c.name)}</div>
      ${c.definition && c.status === 'active' ? `<div class="acard-concept">${esc(c.definition)}</div>` : ''}
      ${_catTileMapBar(c, v)}
      ${/* One status line and one main button (Dash Glass): colour only in the dot, the quick
            action as the card's single button, and 削除 in the detail panel's menu (it was already
            there, under the same rule: a running category is stopped before it can go). */ ''}
      <div class="acard-chips dg-cat-row" style="margin-top:4px">
        <span class="cat-status dg-cat-status"><span class="dg-dot ${_CAT_DOT[c.status] || 'is-off'}" aria-hidden="true"></span>${st.label}</span>
        <span class="cat-chip">${esc(freq)}</span>
        ${_catFlagTag(c)}
      </div>
      ${_catResultsLine(c)}
      <div class="dg-cat-acts">
        ${quick ? `<button type="button" class="ws-btn is-pri" title="${esc(quick.label)}"
          onclick="event.stopPropagation();catAction('${c.id}','${quick.action}')">${quick.label}</button>` : ''}
        <button type="button" class="ws-more" onclick="event.stopPropagation();openCategoryDetail('${c.id}')">詳細 ›</button>
      </div>
      <div class="acard-foot">
        <span class="acard-rating">${r.count ? `★${r.average}` : '—'}</span>
        <span class="acard-count">${c.articleCount || 0}本</span>
        ${earns ? `<span class="cat-chip earns" title="${esc(_MONEY_LABEL[(c.monetization||{}).mode] || '収益化')}">${esc(_MONEY_LABEL[(c.monetization||{}).mode] || '収益')}</span>` : ''}

      </div>
    </div>
  </div>`;
}

/* Same lazy-on-scroll pattern as the preset catalogue's own cards (see `_observeHeroPreviews`):
   a full render costs a real image generation, and a category grid can run to dozens of tiles, so
   only the ones actually scrolled into view ever ask for one. */
let _catThumbObserver = null;
const _catThumbDone = new Set();

/* Fills every tile's style picker once the catalogue is in. Deliberately not awaited by the render:
   the grid is useful before the pickers are, and blocking it on a catalogue fetch would leave the
   whole list blank while one select's options load. */
function _fillCatTilePresetOptions() {
  const set = (sel, list) => document.querySelectorAll(`#page-articles [${sel}]`).forEach((el) => {
    const id = el.getAttribute(sel);
    if (id) el.textContent = list.find((x) => x.id === id)?.name || id;
  });
  _ensureHeroPresets().then(() => set('data-name-preset', _heroPresets));
  _ensureImagePrompts().then(() => set('data-name-recipe', _imagePrompts));
}

/* Approved categories get their picture without being asked twice.
 *
 * Approving a topic is the moment its look starts to matter — it is about to publish on a cadence —
 * and making the operator then hunt for 絵をつける on each tile was a second approval for something
 * already approved. Unapproved ones keep the button: spending a pro-tier image call on a topic that
 * may be rejected is the opposite trade.
 *
 * Strictly one at a time, and each id is attempted once per page load. This spends money, so the
 * two failure modes that matter are a burst of parallel calls and a retry loop on a category that
 * cannot render — a shared queue prevents the first, `_autoSampleTried` the second.
 */
const _autoSampleTried = new Set();
let _autoSampleRunning = false;

async function _autoSampleQueue() {
  if (_autoSampleRunning) return;
  /* `sampleAt`, not `samplePhotoUrl`. A category whose composite uploaded but whose bare picture
     did not has an empty samplePhotoUrl and a perfectly good sample — keyed off that, those
     categories generated a new picture on every single page load. `sampleAt` is written whenever a
     sample was produced, so it is the one field that answers "has this been done". */
  const pending = (CATEGORIES || []).filter((c) =>
    c.status === 'active' && !c.visual?.sampleAt && !_autoSampleTried.has(c.id));
  if (!pending.length) return;
  /* No announcement. It ran once per visit and sat over the cards, and the spend it was warning
     about is now bounded in a way a toast cannot improve on: each category is generated exactly
     once and never again (the server returns the stored sample unless `force` is sent), so the
     warning fires repeatedly for a cost that only happens the first time. */
  _autoSampleRunning = true;
  try {
    for (const c of pending) {
      _autoSampleTried.add(c.id);
      const res = await fetch(apiUrl(`/api/article-categories/${c.id}/sample`), {
        method: 'POST', headers: { ..._authHeaders(), 'Content-Type': 'application/json' }, body: '{}',
      }).catch(() => null);
      if (!res?.ok) continue;
      const data = await res.json().catch(() => null);
      if (!data?.url) continue;
      if (c.visual) {
        Object.assign(c.visual, {
          sampleUrl: data.url, samplePhotoUrl: data.photoUrl || '', sampleTitle: data.title,
          // Mirrors what the server just stored, so a second pass in this session sees it as done
          // even before the next _loadTopics refreshes CATEGORIES from the server.
          sampleAt: new Date().toISOString(),
        });
      }
      // Swapped in place rather than re-rendering the grid: a full re-render mid-scroll would move
      // the ground under whoever is reading it, once per category.
      const host = document.querySelector(`.acard[data-id="${CSS.escape(c.id)}"] .acard-thumb`);
      if (host) {
        host.classList.remove('is-empty');
        host.classList.add('is-sample');
        host.innerHTML = `<img src="${esc(data.url)}" alt="${esc(c.name)} のサムネ見本" loading="lazy"
          onclick="event.stopPropagation();_openLightbox('${esc(data.url)}','${esc(c.name)}')">`;
      }
    }
  } finally { _autoSampleRunning = false; }
}

/* Four panels, two axes — the same grid `_HP_VARIANTS` compares, for the same reason.
 *
 * The alignment axis was dropped once, on evidence: `resolveTemplate` honoured the override and the
 * panels still looked identical. The measurement was right and the conclusion was wrong. The
 * catalogue makes the axis visible by zeroing every line's `indent` before it renders
 * (`app.js`: `raw.map((l) => ({ ...l, indent: 0 }))`), because a per-line horizontal step is a
 * second thing moving the type sideways and it swamps the one under test. This grid was sending
 * whole titles with the server free to break them where it liked, so there was nothing holding the
 * two panels apart. With authored lines and the indents flattened, 中央 and 左 differ.
 *
 * Length is still the axis the category cannot control — a style is pinned once, then every article
 * writes its own headline at whatever length it needs — so it keeps a row.
 *
 * Two of the four preview an alignment this category will not publish in. That is the point: the
 * grid is where the layout is decided, and 「左に寄せたらどうなるか」 is unanswerable without seeing
 * it. The caption marks which one is the category's own setting. */
const _CAT_SHOTS = [
  { key: 'short', align: 'center', label: '短文・中央' },
  { key: 'short', align: 'left', label: '短文・左' },
  { key: 'long', align: 'center', label: '長文・中央' },
  { key: 'long', align: 'left', label: '長文・左' },
];

/**
 * Up to four headlines this category has actually published, most recent first.
 *
 * The panels used to set two invented lines — 「結論から言う」 and 「知らないまま続けていると
 * 確実に損をする理由」 — chosen to be one short and one long, then repeated across the pair that
 * varied alignment. Two faults at once: the words belonged to no category in particular, so a
 * 怪異譚 stream previewed in the voice of a productivity post; and the top two panels were
 * word-for-word identical, which is two quarters of the tile spent saying the same thing.
 *
 * `_loadCatThumbInto` already solved this for the single thumbnail and said why in a comment — a
 * category name set in 48pt previews a thumbnail that will never exist. The four panels simply were
 * not using it. The articles list is already loaded for this page, so this costs nothing.
 */
function _catHeadlines(c) {
  const seen = new Set();
  const out = [];
  const add = (t, emph) => {
    const v = String(t ?? '').trim();
    if (!v || seen.has(v)) return;
    seen.add(v);
    out.push({ text: v, emphasis: (emph || []).filter((e) => v.includes(e)) });
  };
  add(c.visual?.sampleTitle);
  for (const a of (CAT_ARTICLES || [])) {
    if (a.categoryId !== c.id) continue;
    /* `heroTitleText` is the headline that was set into the picture; `title` is the article's, and
       they differ whenever a hero_title was written or an approved headline replaced the writer's.
       The thumbnail's own is the right one here, with the words that were actually set apart. */
    add(a.heroTitleText || a.title || a.angle, a.heroEmphasis);
  }
  /* The category's own name is a last resort, not a sample. Set in 48pt it previews a thumbnail that
     will never exist — `_loadCatThumbInto` says the same thing about the single panel — so it is
     reached for only when the published back catalogue cannot fill both rows on its own. */
  if (out.length < 2) add(c.name);
  return out.map((h) => (h.emphasis.length ? h : { ...h, emphasis: _guessEmphasis(h.text) }));
}

/* The shortest and the longest of them, which is what the two rows are comparing.
 *
 * Picked from the real back catalogue rather than invented, and picked by extremes rather than by
 * recency: the question is whether the style survives the range this category actually writes in,
 * and the two ends are the only samples that can answer it. A category with one line answers it with
 * that line twice, which is honest — there is no range yet to fail at. */
function _catShotHeads(c) {
  const heads = _catHeadlines(c);
  if (!heads.length) { const only = { text: c.name, emphasis: [] }; return { short: only, long: only }; }
  const byLen = [...heads].sort((a, b) => a.text.length - b.text.length);
  return { short: byLen[0], long: byLen[byLen.length - 1] };
}

/* One panel when there is only one headline to set, two when the category writes at two lengths.
 *
 * A category that has published nothing has exactly one line available — its own name — and drawing
 * it twice under the captions 短文 and 長文 names a comparison that is not happening. A repeated
 * panel is worse than a missing one: it reads as the grid being broken, and it buys two renders to
 * show one thing. The single panel spans the full width, so the tile does not show a half-empty
 * row either. */
/* The category's own authored copy, when it has been written.
 *
 * `visual.sampleLines` is written by `hero-style` from the category's definition, readers and
 * palette — the same call that pins its 文字スタイル. It exists so these panels stop depending on
 * whether the pipeline has run: a category with nothing published used to show one panel, and one
 * with a single article showed the same words twice under two different captions. The copy is
 * authored lines rather than a title string, so the line breaks are decided once and both this
 * screen and the stored composite draw the same words.
 *
 * Indents flattened, as the catalogue does: a per-line horizontal step moves the type sideways and
 * would swamp the alignment the panel exists to compare. */
function _catSampleLines(c, key) {
  const raw = c?.visual?.sampleLines?.[key];
  if (!Array.isArray(raw) || raw.length < 2) return null;
  return {
    lines: raw.map((l) => ({ ...l, indent: 0 })),
    emphasis: (c.visual.sampleEmphasis?.[key] ?? []).filter(Boolean).slice(0, 2),
  };
}

/* Four panels when the copy exists, and the old article-derived pair when it does not.
 *
 * Kept rather than replaced outright: a category styled before `sampleLines` existed has none yet,
 * and four empty frames read as a broken grid where two real ones read as what they are. The
 * backfill fills the gap on its own, so this fallback shrinks to nothing without anyone acting. */
function _catShots(c) {
  if (_catSampleLines(c, 'short') && _catSampleLines(c, 'long')) return _CAT_SHOTS;
  const { short, long } = _catShotHeads(c);
  if (short.text === long.text) return [{ key: 'short', align: c.visual?.align || 'center', label: '' }];
  return [
    { key: 'short', align: c.visual?.align || 'center', label: '短文' },
    { key: 'long', align: c.visual?.align || 'center', label: '長文' },
  ];
}

/**
 * Which words to set apart, when the article did not record it.
 *
 * Only articles published after `heroEmphasis` started being stored carry the real answer, and a
 * category's back catalogue does not. Without *something* every panel draws as flat type, and the
 * emphasis colour — a third of the palette, and the part of a combination most worth judging — is
 * the one thing these panels cannot show.
 *
 * Stated as a rule rather than tuned: Japanese thumbnail headlines put the claim after a 「：」 or
 * inside 「」 often enough that reaching for those two is explainable, and anything it does not
 * match is left flat rather than guessed at. A wrong highlight would misrepresent the style, which
 * is worse than no highlight — so this only fires when the title says where the break is.
 */
function _guessEmphasis(title) {
  const quoted = title.match(/[「『]([^」』]{2,14})[」』]/);
  if (quoted) return [quoted[1]];
  const split = title.split(/[：:]/);
  if (split.length > 1) {
    const tail = split.at(-1).trim();
    if (tail.length >= 2 && tail.length <= 18) return [tail];
  }
  return [];
}

function _observeCatThumbs() {
  _catThumbObserver?.disconnect();
  _catThumbDone.clear();
  _catThumbObserver = new IntersectionObserver((entries) => {
    for (const e of entries) {
      if (!e.isIntersecting) continue;
      _catThumbObserver.unobserve(e.target);
      const id = e.target.dataset.catThumb ?? e.target.dataset.catShots;
      if (!id || _catThumbDone.has(id)) continue;
      _catThumbDone.add(id);
      if (e.target.dataset.catShots) _loadCatShots(id);
      else _loadCatThumbInto(id);
    }
  }, { rootMargin: '250px' });
  document.querySelectorAll('#page-articles [data-cat-thumb],#page-articles [data-cat-shots]')
    .forEach((el) => _catThumbObserver.observe(el));
}

/**
 * Redraw a category's four panels over the picture it already has.
 *
 * Lazy and in sequence, for the same reason the preset grid is: each panel is a server-side render,
 * and a screen of categories scrolling into view at once would open dozens of connections from a
 * phone. The renders are individually cheap and the queue is what keeps them that way — the
 * overheating reported earlier came from doing this without one.
 *
 * Nothing here generates an image. `samplePhotoUrl` is the bare photograph kept beside the
 * composite precisely so type can be re-set over it for free; if it is missing the stored composite
 * is used as the ground, which is worse (type over type) but still costs nothing and still answers
 * the layout question.
 */
async function _loadCatShots(id) {
  const c = (CATEGORIES || []).find((x) => x.id === id);
  const grid = document.querySelector(`#page-articles .acard-shots[data-cat-shots="${CSS.escape(id)}"]`);
  if (!c || !grid) return;
  const v = c.visual || {};
  await _ensureHeroPresets();
  await _ensureImagePrompts();
  const preset = _heroPresets.find((p) => p.id === v.heroPreset);

  /* This category's own picture under all four, when it has one.
   *
   * These panels briefly cycled four different grounds — the category's picture plus its recipe's
   * three stored samples — on the argument that a style reading well on a dark alley and vanishing
   * on a bright interior should be caught here rather than on publication. True as far as it goes,
   * but the samples are generic: one set per recipe, generated once and shared by every category
   * using it, of 人物 / 風景 / もの that belong to no category in particular. Three quarters of a tile
   * showing pictures this category will never publish is not a harder test, it is a different
   * subject — and it made the grid unreadable as an answer to the question actually being asked,
   * which is whether *this* headline is legible on *this* picture.
   *
   * So the ground is held constant and only the type moves, which is exactly what the 文字スタイル
   * catalogue does with `_HP_VARIANTS`: one background, 短文/長文 × 中央/左. One variable at a time.
   * The recipe's samples remain the fallback for a category that has never had a picture generated —
   * there, a borrowed ground is strictly better than a synthetic one, and it is at least drawn in
   * the treatment this category is pinned to. */
  const recipe = v.imagePrompt ? _imagePrompts.find((r) => r.id === v.imagePrompt) : null;
  /* The bare picture only — never the finished composite.
   *
   * This read `samplePhotoUrl || sampleUrl`, and `sampleUrl` is the *stored thumbnail*: a picture
   * with a headline already drawn on it. Used as a ground it got a second headline drawn over the
   * first, so a category whose bare picture was missing — which is every category drawn while it
   * was on a flat, text-only style — previewed its copy twice, overlapping. There is no reading
   * under which that is better than no ground: a synthetic backdrop previews the type honestly,
   * and two headlines on top of each other previews nothing. */
  const own = v.samplePhotoUrl || '';
  const grounds = own
    ? [own]
    : (recipe?.samples || []).map((sm) => sm.url).filter(Boolean);

  /* This category's own words, at both ends of the length it writes in. */
  const picks = _catShotHeads(c);
  const shots = _catShots(c);
  /* Authored copy if the category has it, the article-derived pair otherwise. Resolved once per
     tile rather than per panel: two panels share each length, and re-deriving would be two chances
     to disagree with itself. */
  const authored = { short: _catSampleLines(c, 'short'), long: _catSampleLines(c, 'long') };

  /* The panels render in parallel, not one after another.
   *
   * They were sequential, and each is a server-side composite — so a tile took a round trip per
   * panel and the grid filled in visibly one at a time. They have nothing to say to each other:
   * separate requests, separate frames, no shared state. The lazy observer still decides *when* a
   * tile loads; this only means a tile that has started finishes in roughly the time its slowest
   * panel takes rather than the sum of them. */
  await Promise.all(shots.map(async (shot, i) => {
    const host = grid.querySelector(`.acard-shot[data-variant="${i}"] .acard-shot-img`);
    if (!host) return;
    const head = picks[shot.key];
    const set = authored[shot.key];
    try {
      const body = JSON.stringify({
        photoUrl: grounds.length ? grounds[i % grounds.length] : '',
        /* The preset's own template, not a photo one, when the category names none.
         *
         * This read `v.template || HP_PREVIEW_GROUND`, and `HP_PREVIEW_GROUND` is `photo_scrim` — so
         * for every category that had not overridden its template (eight of eleven in production)
         * the panel previewed a *photo* template, while the publishing path resolves
         * `visual.template || preset.templateId` and gets `light_flat` or `dark_flat`. Those
         * discard the picture entirely and set the headline on a flat ground: `usesPhoto: false` is
         * their design. So the tile was showing a composition the category will never publish, over
         * a photograph it will never use — a large part of why these panels did not answer the
         * question they exist for. Same precedence as `generateCategorySample`; the constant is the
         * last resort, for a category with neither. */
        templateId: v.template || preset?.templateId || HP_PREVIEW_GROUND,
        /* The alignment under test, not the category's own — this panel exists to compare them.
         *
         * `textZone` used to be forced to 'full' here, on the reasoning that a style confining type
         * to the left 56% made 「中央」 mean "centred inside that column", which read as a lie about
         * what was shown. That reasoning predates the textZone split actually cropping the
         * photograph (hero-title.js) — before it, `textZone: left/right` only moved the type, so
         * widening it to `full` was a harmless normalisation. Now it hides the split entirely: a
         * category pinned to `photo-split-column` previewed as full-bleed photo in every panel here
         * while actually publishing a spread. The tile's whole purpose is "what will this category
         * actually look like" (see the comment on `acard-shots` above), and a preview that cannot
         * show its own split answers that question wrong. Left as the preset's own `textZone` now;
         * only `align` is the axis under comparison. */
        styleSpec: { ...(preset?.styleSpec || {}), align: shot.align },
        width: 420,
        categoryId: id,
        /* On both keys, and `visual` is the one that decides: `resolveTemplate` reads
           `visual?.align` first and only falls back to the template's own
           (`hero-templates.js:1267`). Sending the category's own here would let it outrank the
           variant, and all four panels would come out in one alignment again. */
        visual: { accent: v.accent || '', eyebrow: v.eyebrow || '', align: shot.align },
        /* Authored lines when the category has its own copy: the breaks are decided once and the
           stored composite draws the same words, so the tile and the saved sample cannot disagree.
           `article` is the fallback — the server breaks a bare title exactly as it does at publish
           time, which is the right second choice but not the same words twice. */
        ...(set ? { lines: set.lines } : { article: head.text }),
        /* The phrase set apart. Without it the mask comes out empty and the panel draws flat,
           hiding the emphasis colour — a third of the palette, and the part most worth judging.
           With authored lines the server derives nothing on its own (`hero-presets.js:953-958`
           returns `[]` rather than guessing), so this is the only way it arrives. */
        emphasis: set ? set.emphasis : head.emphasis,
      });
      const draw = () => fetch(apiUrl('/api/hero-presets/preview'), {
        method: 'POST', headers: { 'Content-Type': 'application/json', ..._authHeaders() }, body,
      }).catch(() => null);
      /* A panel that fails is retried once, and if it fails again it says so.
       *
       * `continue` used to be the whole handling, which left one empty grey frame among three drawn
       * ones. An empty frame is also what "no picture yet" looks like, so a transient render failure
       * was indistinguishable from a real state — and it read as the feature half-working rather
       * than as one request that lost. Which panel blanks moves between reloads, which is the shape
       * of a transient failure rather than a bad headline: a tile is four renders, a scrolled page
       * is forty-plus, and they are all asking one service for a fresh composite.
       *
       * So: retried, because that is what a transient failure deserves; and labelled when the retry
       * fails too, because a silent void is the one outcome that cannot be told apart from the
       * states around it. */
      let res = await draw();
      if (!res?.ok) { await new Promise((r) => setTimeout(r, 400)); res = await draw(); }
      if (!res?.ok) { host.innerHTML = '<div class="acard-shot-fail">見本を作れませんでした</div>'; return; }
      const url = URL.createObjectURL(await res.blob());
      /* Reuse the element and swap its src, rather than removing and appending.
         Removing first leaves the frame empty for a frame or two on a restyle — a second, smaller
         version of the flash this whole change is about. The click handler reads `img.src` when it
         fires rather than closing over the URL, so it stays correct across swaps. */
      let img = host.querySelector('img');
      if (!img) {
        img = document.createElement('img');
        img.loading = 'lazy';
        img.addEventListener('click', (e) => { e.stopPropagation(); _openLightbox(img.src, c.name); });
        host.appendChild(img);
      } else if (img.src.startsWith('blob:')) {
        // Ours, and about to be unreachable. Left unrevoked these accumulate for the whole session.
        URL.revokeObjectURL(img.src);
      }
      img.src = url;
      img.alt = `${c.name} の見本 ${shot.label}`;
    } catch { /* one dead panel is not worth failing the other three over */ }
  }));
}

async function _loadCatThumbInto(id) {
  const c = CATEGORIES.find((x) => x.id === id);
  const host = document.querySelector(`#page-articles [data-cat-thumb="${CSS.escape(id)}"]`);
  if (!c || !host) return;

  /* A merged sample, if one has been made: the mapped 画風's picture with the mapped
     文字スタイル drawn over it — what a thumbnail from this category will actually look like.
     Shown in preference to the title-only preview below, which renders the lettering against a
     synthetic placeholder and so cannot show the one thing worth checking (whether the type
     survives the picture). Not generated here: it costs a pro-tier image call, so it is made by
     the 見本を作り直す button in the detail panel and served from cache afterwards. */
  if (c.visual?.sampleUrl) {
    const u = c.visual.sampleUrl;
    host.innerHTML = `<img src="${esc(u)}" alt="${esc(c.name)} のサムネ見本" loading="lazy"
      onclick="event.stopPropagation();_openLightbox('${esc(u)}','${esc(c.name)}')">`;
    return;
  }

  await _ensureHeroPresets();
  /* No pinned preset is not a reason to show nothing — it means "whatever the template does on its
     own", which is a real answer and the one most of these categories are living with. Rendering it
     is what makes 自動 visible instead of theoretical. */
  const preset = _heroPresets.find((p) => p.id === c.visual?.heroPreset) || null;

  /* A title this category actually published, not its name. The articles list is already loaded for
     this page, so this costs nothing — and the category name set in 48pt previews a thumbnail that
     will never exist, which is the whole failure this preview is meant to catch. */
  const title = String(c.visual?.sampleTitle || '').trim()
    || CAT_ARTICLES.filter((a) => a.categoryId === id).map((a) => String(a.title ?? '').trim()).find(Boolean)
    || c.name || 'サンプル';

  try {
    const res = await fetch(apiUrl('/api/hero-presets/preview'), {
      method: 'POST', headers: { 'Content-Type': 'application/json', ..._authHeaders() },
      body: JSON.stringify({
        // Uses the sample's own picture when one has been generated, so the list shows type over a
        // real photograph rather than the synthetic stand-in wherever that is possible.
        photoUrl: c.visual?.samplePhotoUrl || '',
        templateId: c.visual?.template || preset?.templateId || 'photo_scrim',
        styleSpec: preset?.styleSpec || {},
        width: 640,   // see the note on the preset grid below — a list thumbnail needs no more
        categoryId: id,
        visual: { accent: c.visual?.accent || '', align: c.visual?.align || '', eyebrow: c.visual?.eyebrow || '' },
        article: title,
      }),
    });
    if (!res.ok) throw new Error();
    const url = URL.createObjectURL(await res.blob());
    host.innerHTML = `<img src="${url}" alt="${esc(c.name)} のサムネ見本" onclick="event.stopPropagation();_openLightbox('${url}','${esc(c.name)}')">`;
  } catch {
    // Leave the reserved box rather than removing it: collapsing one tile out of a grid mid-scroll
    // reflows every tile after it, and an empty frame reads as "no picture" correctly enough.
    host.classList.add('is-empty');
  }
}

// The full editor, opened in the shared detail overlay.
/* Every change in the panel saves itself. Fields with their own quick PATCH (書き方) are excluded by
   saveCategory's body; the rest are saved together, debounced. A new 画風 is the one change that
   buys a fresh picture (composed for it); everything else only re-letters the stored photographs. */
let _catSaveT = 0;
function _catAutosave(id) {
  clearTimeout(_catSaveT);
  const lbl = document.getElementById(`cat-saved-${id}`); if (lbl) lbl.textContent = '保存中…';
  _catSaveT = setTimeout(async () => {
    const c = CATEGORIES.find((x) => x.id === id);
    /* Against what this panel last saved, not CATEGORIES — other paths update that copy first, which
       made a recipe change look like no change and sent it as lettering-only (no new picture). */
    const sel = document.getElementById(`cat-imgprompt-${id}`);
    const savedRecipe = sel?.dataset.saved ?? sel?.dataset.selected ?? (c?.visual?.imagePrompt || '');
    const recipeChanged = (_catVal(`cat-imgprompt-${id}`) || '') !== savedRecipe;
    await saveCategory(id, { silent: true, reletterOnly: !recipeChanged });
    if (sel) sel.dataset.saved = _catVal(`cat-imgprompt-${id}`) || '';
    const res = await fetch(apiUrl(`/api/article-categories/${id}`), { headers: _authHeaders() }).catch(() => null);
    const fresh = res?.ok ? (await res.json().catch(() => null))?.category : null;
    if (fresh) { const i = CATEGORIES.findIndex((x) => x.id === id); if (i >= 0) CATEGORIES[i] = fresh; }
    const l2 = document.getElementById(`cat-saved-${id}`);
    if (l2) l2.textContent = recipeChanged ? '保存しました（新しい画風で見本を描き直しています）' : '保存しました';
  }, 900);
}

function openCategoryDetail(id) {
  const c = CATEGORIES.find(x => x.id === id);
  if (!c) return;
  document.getElementById('detail-content').innerHTML = _categoryEditor(c);
  const host = document.getElementById('detail-content');
  if (!host.dataset.autosave) {
    host.dataset.autosave = '1';
    const trigger = (e) => {
      const t = e.target;
      if (!t?.id || t.id.startsWith('catq-') || t.closest?.('.seg-wrap [id^="catq-"]')) return;
      const m = t.id.match(/^cat-[a-z]+-(.+)$/) || t.closest?.('[id^="cat-gallery-"]')?.id.match(/^cat-gallery-(.+)$/);
      const cid = document.querySelector('#detail-content [id^="cat-saved-"]')?.id.replace('cat-saved-', '');
      if (cid) _catAutosave(cid);
    };
    host.addEventListener('change', trigger);
    host.addEventListener('input', (e) => { if (e.target.matches('input[type=text]')) trigger(e); });
  }
  document.getElementById('detail-panel')?.classList.add('panel-wide');
  const ov = document.getElementById('detail-overlay');
  ov.classList.add('open');
  // Move focus into the dialog so keyboard and screen-reader users land inside it rather than
  // continuing to tab through the page behind.
  document.getElementById('detail-panel')?.focus();
  _moneyChanged(c.id);
  /* The style picker needs the catalogue and the preview needs the picker, so both wait on the
     same fetch — and the preview is rendered once from inside it rather than also being fired
     here, which would have drawn the un-pinned version first and replaced it a moment later. */
  _ensureHeroPresets().then(() => { _fillCatPresetOptions(c.id); _renderCatGallery(c.id); refreshCatPreview(c.id); });
  _ensurePalettes().then(() => _fillCatPaletteOptions(c.id));
  // Independent of the hero catalogue — it only fills a picker, and nothing waits on it.
  _ensureImagePrompts().then(() => _fillCatImagePromptOptions(c.id));
}

/* ── Controls a thumb can work ────────────────────────────────────────────────
 * The panel used to be selects inside folds inside a sheet: open a fold, open a select, pick, scroll
 * to 保存. Everything with a handful of values is now a row of chips you tap once (scrolls sideways
 * when there are more than fit), numbers are sliders, and only the magazine's name is typed.
 * Each chip row keeps a hidden input under the old id, so saveCategory / the preview read it as before.
 */
function _seg(id, opts, cur, { on = '', hint = true } = {}) {
  const val = cur ?? '';
  const chosen = opts.find((o) => o.id === val);
  // Up to four fit a row and are read at a glance; past that, a list is quicker than scrolling chips.
  if (opts.length > 4) {
    return `<div class="seg-wrap">
      <select id="${id}" class="cat-in" data-hints='${esc(JSON.stringify(Object.fromEntries(opts.map((o) => [o.id, o.hint || '']))))}'
        onchange="_styleHint('${id}')${on ? `;${on.replace(/%v/g, 'this.value')}` : ''}">
        ${opts.map((o) => `<option value="${esc(o.id)}"${o.id === val ? ' selected' : ''}>${esc(o.label || o.id)}</option>`).join('')}
      </select>
      ${hint ? `<em class="cat-hint" id="${id}-hint">${esc(chosen?.hint || '')}</em>` : ''}
    </div>`;
  }
  return `<div class="seg-wrap">
    <div class="seg" role="radiogroup">
      <input type="hidden" id="${id}" value="${esc(val)}">
      ${opts.map((o) => `<button type="button" class="seg-btn${o.id === val ? ' on' : ''}" role="radio"
        aria-checked="${o.id === val}" data-v="${esc(o.id)}" data-hint="${esc(o.hint || '')}"
        onclick="_segPick(this)${on ? `;${on.replace(/%v/g, `'${esc(o.id)}'`)}` : ''}">${esc(o.label || o.id)}</button>`).join('')}
    </div>
    ${hint ? `<em class="cat-hint" id="${id}-hint">${esc(chosen?.hint || '')}</em>` : ''}
  </div>`;
}
function _segPick(btn) {
  const g = btn.closest('.seg');
  const input = g.querySelector('input[type=hidden]');
  input.value = btn.dataset.v;
  // Panel fields (not the quick-saved 書き方 ones, which PATCH themselves) save on tap.
  if (!input.id.startsWith('catq-') && input.id.startsWith('cat-')) {
    const cid = document.querySelector('#detail-content [id^="cat-saved-"]')?.id.replace('cat-saved-', '');
    if (cid) _catAutosave(cid);
  }
  g.querySelectorAll('.seg-btn').forEach((b) => { const on = b === btn; b.classList.toggle('on', on); b.setAttribute('aria-checked', on); });
  const h = document.getElementById(`${input.id}-hint`);
  if (h) h.textContent = btn.dataset.hint || '';
}
const _opts = (list) => (list || []).map((o) => ({ id: o.id, label: o.label || o.id, hint: o.hint || '' }));

/* Saves on tap. These are the settings most often changed, and each is a single value, so there
   is nothing to batch: the tap is the decision. The panel is not re-rendered — that threw away
   whatever else was being adjusted — unless the server stored something other than what was sent. */
async function quickSetCategory(id, path, value) {
  const [head, tail] = path.split('.');
  const body = tail ? { [head]: { [tail]: value } } : { [head]: value };
  const res = await fetch(apiUrl(`/api/article-categories/${id}`), {
    method: 'PATCH', headers: { ..._authHeaders(), 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  }).catch(() => null);
  if (!res?.ok) { showToast('変更できませんでした', 'error'); openCategoryDetail(id); return; }
  const data = await res.json().catch(() => null);
  if (data?.category) {
    const i = CATEGORIES.findIndex((x) => x.id === id);
    if (i >= 0) CATEGORIES[i] = data.category;
    const stored = tail ? data.category[head]?.[tail] : data.category[head];
    if (stored !== undefined && stored !== value) openCategoryDetail(id);
  }
  showToast('保存しました', 'success');
}

function _quickToggle(c, path, label, on, hint) {
  return `<label class="cat-field cat-toggle">
    <span>${esc(label)}</span>
    <span class="cat-switch">
      <input type="checkbox"${on ? ' checked' : ''} onchange="quickSetCategory('${c.id}','${path}',this.checked)">
      <span class="cat-switch-track" aria-hidden="true"></span>
    </span>
    <small>${esc(hint)}</small>
  </label>`;
}

/* 相談する: anything better said in words than set with a control — the editorial line, how the
   headlines read, a new look — goes to Discord as one card, and the operator answers it there.
   The answer is drafted into choices by the editorial agent (knowledge/category-consult.js). */
async function consultCategory(id, btn) {
  if (btn) { btn.disabled = true; btn.textContent = '送っています…'; }
  const res = await fetch(apiUrl(`/api/article-categories/${id}/consult`), { method: 'POST', headers: _authHeaders() }).catch(() => null);
  if (btn) { btn.disabled = false; btn.textContent = '相談する'; }
  showToast(res?.ok ? 'Discord に相談カードを送りました。返信で変えたいことを書いてください。' : '送れませんでした',
    res?.ok ? 'success' : 'error');
}

function _categoryEditor(c) {
  const st = _CAT_STATUS[c.status] ?? { label: c.status, color: 'var(--m)' };
  const t = c.targeting || {};
  const r = c.rating || {};
  const style = c.style || {};
  const v = c.visual || {};
  const fmt = _CAT_FMT[style.format] || 'analysis';
  const lbl = (list, id) => (list || []).find(o => o.id === id)?.label || id || '—';
  const freqLabel = lbl(CAT_META?.frequencies, c.frequency);
  const q = (path) => `quickSetCategory('${c.id}','${path}',%v)`;

  /* What this magazine can do from where it is — only actions that mean something at this status
     (a rejected one can be brought back; 今すぐ1本 only once approved). The primary one stays in the
     footer next to 保存; the rest, and 削除, live behind ⋯ so the irreversible button is never the
     neighbour of the everyday one. */
  const statusPrimary = {
    suggested: ['approve', '承認'], paused: ['resume', '再開'], blocked: ['resume', '復帰'],
  }[c.status];
  const canGenerate = c.status === 'active' || c.status === 'paused';
  _CARD_ACTS.set(`cat:${c.id}`, {
    title: c.name,
    items: [
      ...(c.status === 'suggested' ? [{ label: '却下', hint: '今後スカウトから再提案されません', run: () => catAction(c.id, 'reject') }] : []),
      ...(c.status === 'active' ? [{ label: '停止', hint: '定期の生成を止める（再開できます）', run: () => catAction(c.id, 'pause') }] : []),
      { label: '中央の見本を作り直す', hint: '画面の設定で描き直します（pro 課金・30秒ほど）', run: () => regenCategorySamplePattern(c.id, 'center') },
      { label: 'サイドの見本を作り直す', hint: '画面の設定で描き直します（pro 課金・30秒ほど）', run: () => regenCategorySamplePattern(c.id, 'side') },
      ...(canGenerate ? [{ label: '今すぐ1本書く', hint: '予定とは別に1本だけ書きます', run: () => generateNow(c.id) }] : []),
      ...(c.promptPrevious && c.promptPrevious !== c.prompt
        ? [{ label: '直前の編集方針に戻す', run: () => revertCategoryPrompt(c.id) }] : []),
      { label: '削除', danger: true, hint: '元に戻せません（生成済みの記事は残ります）', run: () => deleteCategory(c.id) },
    ],
  });

  const shots = ['center', 'side'].map((k) => [k, v.samples?.[k]]).filter(([, x]) => x?.url);
  const ageMin = t.ageMin ?? 25, ageMax = t.ageMax ?? 45;

  return `
    <div class="p-header cat-head">
      <i class="ni ni-xl ni-fmt-${fmt}" aria-hidden="true"></i>
      <div style="flex:1;min-width:0">
        <div class="p-title">${esc(c.name)}</div>
        <div class="p-sub">${st.label} · ${freqLabel} · ${c.articleCount || 0}本${r.count ? ` · 手動 ★${r.average}` : ''}</div>
      </div>
      <button class="act-more is-inline" aria-label="その他の操作" onclick="_openCardSheet('cat:${c.id}')">⋯</button>
    </div>

    ${_catResultsBlock(c)}

    ${shots.length ? `<div class="cat-sample-pair">${shots.map(([k, x]) => `<figure>
      <img src="${esc(x.url)}" class="cat-sample-img" alt="${esc(c.name)}（${k === 'center' ? '中央' : 'サイド'}）" loading="lazy"
        onclick="_openLightbox('${esc(x.url)}','${esc(c.name)}')">
      <figcaption>${k === 'center' ? '中央' : 'サイド'}</figcaption></figure>`).join('')}</div>` : ''}

    <button class="consult-btn" onclick="consultCategory('${c.id}',this)">相談する</button>
    <div class="cat-hint" style="text-align:center;margin:-4px 0 6px">方針・見出しの書き方・新しい見た目など、言葉で頼みたいことは Discord で</div>

    <div class="cat-block">
      <div class="cat-block-hd">書き方 <small>タップで保存</small></div>
      <div class="cat-row"><span>頻度</span>${_seg(`catq-freq-${c.id}`, _opts(CAT_META?.frequencies), c.frequency, { on: q('frequency') })}</div>
      <div class="cat-row"><span>形式 <small>タップで構成を見る</small></span>${_formatStrip(c.id, style.format)}</div>
      <div class="cat-row"><span>語り口</span>${_seg(`catq-voice-${c.id}`, _opts(CAT_META?.voices), style.voice, { on: q('style.voice') })}</div>
      <div class="cat-row"><span>情報量</span>${_seg(`catq-depth-${c.id}`, _opts(CAT_META?.depths), style.depth, { on: q('style.depth') })}</div>
      <div class="cat-row"><span>図版</span>${_seg(`catq-vd-${c.id}`, _opts(CAT_META?.visualDensities), style.visualDensity, { on: q('style.visualDensity') })}</div>
      <div class="cat-row"><span>始め方</span>${_seg(`catq-approval-${c.id}`,
        _opts(CAT_META?.approvalModes || [{ id: 'auto', label: '自動' }, { id: 'propose', label: '案を選ぶ' }]),
        c.approvalMode ?? 'auto', { on: q('approvalMode') })}</div>
      ${_quickToggle(c, 'style.enrichQA', '読者の疑問を織り込む', style.enrichQA !== false, '1本あたり2エージェント分のコスト')}
      ${_quickToggle(c, 'style.heroTitle', '見出し画像にタイトルを入れる', style.heroTitle !== false, 'note のタイムラインでは画像が先に読まれます')}
      ${_quickToggle(c, 'style.researchFirst', '書く前にリサーチする', style.researchFirst === true, '1本あたり1エージェント分のコスト')}
      ${_quickToggle(c, 'style.tryIt', '試せる話題は試してから書く', style.tryIt !== false, 'オフにするとこの誌では試行しません')}
      ${_quickToggle(c, 'style.requireTrial', '試行を必須にする', style.requireTrial === true, '試行が1件もできなければ記事を出しません')}
    </div>

    ${_visualSection(c)}

    <div class="cat-block">
      <div class="cat-block-hd">読者</div>
      <div class="cat-row"><span>年齢 <b id="cat-age-lbl-${c.id}">${ageMin}〜${ageMax}歳</b></span>
        <div class="cat-range2">
          <input type="range" id="cat-agemin-${c.id}" min="10" max="80" step="1" value="${ageMin}" oninput="_ageSlide('${c.id}','min')">
          <input type="range" id="cat-agemax-${c.id}" min="10" max="80" step="1" value="${ageMax}" oninput="_ageSlide('${c.id}','max')">
        </div></div>
      <div class="cat-row"><span>性別</span>${_seg(`cat-gender-${c.id}`, [{ id: 'any', label: '問わず' }, { id: 'male', label: '男性中心' }, { id: 'female', label: '女性中心' }], t.gender || 'any', { hint: false })}</div>
      <div class="cat-row"><span>規模</span>${_seg(`cat-scale-${c.id}`, [{ id: 'mass', label: 'マス' }, { id: 'niche', label: 'ニッチ' }], t.scale || 'mass', { hint: false })}</div>
      <input type="hidden" id="cat-spec-${c.id}" value="${esc(t.specialization || '')}">
      ${t.specialization ? `<div class="cat-hint">専門性: ${esc(t.specialization)}（変えるときは相談する）</div>` : ''}
    </div>

    <div class="cat-block">
      <div class="cat-block-hd">収益化</div>
      ${_moneyField(c)}
    </div>

    <div class="cat-hint" id="cat-saved-${c.id}" style="text-align:center;margin-top:12px">変更はその場で保存されます</div>
    ${statusPrimary ? `<div class="p-actions"><button class="act-btn resume" onclick="catAction('${c.id}','${statusPrimary[0]}')">${statusPrimary[1]}</button></div>` : ''}`;
}

/* 形式, chosen the way a style is: a strip of tiles, each drawn as its own skeleton (the sections
   the writer must produce, from STYLE_LABELS.format[].outline). Tapping one opens the whole
   structure; choosing is the button there. */
function _formatStrip(catId, cur) {
  const fs = [...(CAT_META?.formats || [])].sort((x, y) => (y.id === cur) - (x.id === cur));
  return `<div class="pick-strip fmt-strip" id="fmt-strip-${catId}">${fs.map((f) => `
    <button type="button" class="pick-tile fmt-tile${f.id === cur ? ' on' : ''}" onclick="_openFormat('${catId}','${f.id}')">
      <span class="fmt-skel">${(f.outline || []).map(([h]) => `<i>${esc(h)}</i>`).join('')}</span>
      <span class="pick-name">${esc(f.label)}</span></button>`).join('')}</div>`;
}
function _openFormat(catId, fid) {
  const f = (CAT_META?.formats || []).find((x) => x.id === fid); if (!f) return;
  const c = CATEGORIES.find((x) => x.id === catId);
  const cur = c?.style?.format === fid;
  let sheet = document.getElementById('fmt-sheet');
  if (!sheet) {
    sheet = document.createElement('div'); sheet.id = 'fmt-sheet'; sheet.className = 'act-sheet';
    sheet.addEventListener('click', (e) => { if (e.target === sheet) sheet.classList.remove('open'); });
    document.body.appendChild(sheet);
  }
  sheet.innerHTML = `<div class="act-sheet-panel">
    <div class="act-sheet-title">${esc(f.label)}</div>
    <div class="cat-hint" style="text-align:center;margin-bottom:6px">${esc(f.hint || '')}</div>
    <ol class="fmt-outline">${(f.outline || []).map(([h, d], i) => `<li><b>${i + 1}</b><div><strong>${esc(h)}</strong><span>${esc(d)}</span></div></li>`).join('')}</ol>
    ${cur ? '<div class="cat-hint" style="text-align:center">この形式を使っています</div>'
      : `<button class="consult-btn" onclick="_pickFormat('${catId}','${fid}')">この形式にする</button>`}
    <button class="act-sheet-btn is-cancel" onclick="document.getElementById('fmt-sheet').classList.remove('open')">閉じる</button>
  </div>`;
  requestAnimationFrame(() => sheet.classList.add('open'));
}
async function _pickFormat(catId, fid) {
  document.getElementById('fmt-sheet')?.classList.remove('open');
  await quickSetCategory(catId, 'style.format', fid);
  const c = CATEGORIES.find((x) => x.id === catId);
  if (c) { c.style = { ...(c.style || {}), format: fid }; }
  const strip = document.getElementById(`fmt-strip-${catId}`);
  if (strip) strip.outerHTML = _formatStrip(catId, fid);
}

function _ageSlide(id, which) {
  const lo = document.getElementById(`cat-agemin-${id}`), hi = document.getElementById(`cat-agemax-${id}`);
  if (Number(lo.value) > Number(hi.value)) (which === 'min' ? hi : lo).value = (which === 'min' ? lo : hi).value;
  document.getElementById(`cat-age-lbl-${id}`).textContent = `${lo.value}〜${hi.value}歳`;
}

/* ── note reception ──────────────────────────────────────────────────────────
   What readers actually did with what we published. Two rules shape this panel:

   Generated and hand-written posts are never pooled. The account carries both, and the
   hand-written ones currently out-perform the pipeline — averaging them would report a
   flattering number that describes neither.

   And it says what it does not know. PV, 読了率 and 売上 live behind the operator's logged-in
   note dashboard; this reads only the public creator feed, so the panel names the gap rather
   than letting ♡ stand in for reach. */
let NOTE_STATS = null;
let _noteStatsErr = null;

async function _loadNoteStats() {
  try {
    const res = await fetch(apiUrl('/api/note-stats'), { headers: _authHeaders() });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    NOTE_STATS = await res.json();
    _noteStatsErr = null;
  } catch (e) {
    _noteStatsErr = e.message;
  }
  if (_catView === 'reception') _renderTopics();
}

function _noteBar(mean, max) {
  const pct = max > 0 ? Math.round((mean / max) * 100) : 0;
  return `<span class="note-bar"><span class="note-bar-fill" style="width:${Math.max(pct, 2)}%"></span></span>`;
}

function _buildReception() {
  if (_noteStatsErr) return `<div class="note-empty">note の反応を読み込めませんでした（${esc(_noteStatsErr)}）。</div>`;
  if (!NOTE_STATS) return `<div class="note-empty">読み込み中…</div>`;
  if (!NOTE_STATS.collected) {
    return `<div class="note-empty">まだ収集されていません。1日1回、自動で取得します。</div>`;
  }

  const g = NOTE_STATS.totals.generated;
  const m = NOTE_STATS.totals.manual;
  const cats = NOTE_STATS.byCategory ?? [];
  const maxCat = Math.max(...cats.map(c => c.meanLikes), 0);
  const top = (NOTE_STATS.generated ?? []).slice(0, 6);

  const row = (p) => `<div class="note-row">
    <div class="note-row-main">
      <div class="note-row-title">${p.url
        ? `<a href="${esc(p.url)}" target="_blank" rel="noopener">${esc(p.title)}</a>`
        : esc(p.title)}</div>
      <div class="note-row-meta">
        ${p.isPaid ? `<span class="cat-chip earns">有料 ¥${p.price}</span>` : ''}
        ${(p.hashtags ?? []).slice(0, 3).map(h => `<span class="note-tag">${esc(h)}</span>`).join('')}
        ${p.hashtags?.length ? '' : '<span class="note-warn">タグ無し</span>'}
      </div>
    </div>
    <div class="note-row-nums">
      <span class="note-likes">♡${p.likes}</span>
      ${p.trend && p.trend.likes > 0 ? `<span class="note-trend">+${p.trend.likes}</span>` : ''}
    </div>
  </div>`;

  return `<div class="note-panel">
    <div class="note-totals">
      <div class="note-stat">
        <span class="note-stat-label">自動生成</span>
        <span class="note-stat-value">${g.articles}本 · ♡${g.totalLikes}</span>
        <span class="note-stat-sub">平均 ♡${g.meanLikes}　反応ゼロ ${g.zeroLike}本</span>
      </div>
      <div class="note-stat">
        <span class="note-stat-label">手動</span>
        <span class="note-stat-value">${m.articles}本 · ♡${m.totalLikes}</span>
        <span class="note-stat-sub">平均 ♡${m.meanLikes}（比較用の基準）</span>
      </div>
    </div>

    ${cats.length ? `<div class="note-block">
      <h4 class="note-h">カテゴリ別の平均♡</h4>
      ${cats.map(c => `<div class="note-cat">
        <span class="note-cat-name">${esc(c.label)}</span>
        ${_noteBar(c.meanLikes, maxCat)}
        <span class="note-cat-num">${c.meanLikes}<span class="note-cat-n">/${c.n}本</span></span>
      </div>`).join('')}
    </div>` : ''}

    ${top.length ? `<div class="note-block">
      <h4 class="note-h">自動生成記事の反応</h4>
      ${top.map(row).join('')}
    </div>` : ''}

    <p class="note-foot">${(NOTE_STATS.missing ?? []).join('・')} は note のログイン内でのみ公開されるため、ここには含まれません。1日1回収集${NOTE_STATS.lastCollectedAt ? `（最終 ${_catDate(NOTE_STATS.lastCollectedAt)}）` : ''}。</p>
  </div>`;
}

/* ── Experiments ─────────────────────────────────────────────────────────────
   The panel's job is as much to withhold a conclusion as to show one. Style measurements move
   long before like counts do, so the arms fill with articles that cannot be scored yet — and a
   dashboard that averaged two likes into a verdict would be worse than no dashboard. */
let EXPERIMENTS = null;
let _expErr = null;

async function _loadExperiments() {
  try {
    const res = await fetch(apiUrl('/api/experiments'), { headers: _authHeaders() });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    EXPERIMENTS = await res.json();
    _expErr = null;
  } catch (e) { _expErr = e.message; }
  if (_catView === 'experiment') _renderTopics();
}

function _armCard(name, arm, label) {
  return `<div class="exp-arm">
    <div class="exp-arm-name">${name} <span>${esc(label)}</span></div>
    <div class="exp-arm-val">${arm.n ? `♡${arm.meanLikes}` : '—'}</div>
    <div class="exp-arm-sub">${arm.n}本${arm.n ? ` · 反応ゼロ ${arm.zeroLike}` : ''}</div>
  </div>`;
}

function _buildExperiment() {
  if (_expErr) return `<div class="note-empty">実験データを読み込めませんでした（${esc(_expErr)}）。</div>`;
  if (!EXPERIMENTS) return `<div class="note-empty">読み込み中…</div>`;
  const e = EXPERIMENTS.running;
  if (!e) return `<div class="note-empty">実行中の実験はありません。<br><small>一度に1軸だけ。2つ同時に走らせると、どちらの結果も解釈できなくなります。</small></div>`;

  const s = e.summary || {};
  const min = EXPERIMENTS.minPerArm ?? 10;
  const ax = (EXPERIMENTS.axes || {})[e.axis] || {};
  const pct = (n) => Math.min(100, Math.round((n / min) * 100));

  const verdict = s.verdict === 'insufficient'
    ? `<div class="exp-verdict wait">
         <b>まだ判定できません</b>
         <span>各群${min}本必要。あと${s.needMore}本。</span>
       </div>`
    : `<div class="exp-verdict ${s.verdict === 'B' ? 'win' : s.verdict === 'A' ? 'lose' : ''}">
         <b>${s.verdict === 'B' ? 'B（変更）が上' : s.verdict === 'A' ? 'A（現状）が上' : '差なし'}</b>
         <span>確度: ${s.confidence === 'suggestive' ? '示唆あり' : '弱い（差 &lt;1）'}</span>
       </div>`;

  return `<div class="note-panel">
    <div class="exp-head">
      <div class="exp-title">${esc(s.label || e.axis)}</div>
      <div class="exp-note">${esc(e.note || '')}</div>
    </div>

    <div class="exp-arms">
      ${_armCard('A', s.A || { n: 0 }, '現状')}
      ${_armCard('B', s.B || { n: 0 }, '変更')}
    </div>

    ${verdict}

    <div class="note-block">
      <h4 class="note-h">進捗</h4>
      <div class="exp-prog"><span>A</span>${_noteBar(Math.min(s.A?.n ?? 0, min), min)}<span class="exp-prog-n">${s.A?.n ?? 0}/${min}</span></div>
      <div class="exp-prog"><span>B</span>${_noteBar(Math.min(s.B?.n ?? 0, min), min)}<span class="exp-prog-n">${s.B?.n ?? 0}/${min}</span></div>
      <p class="note-foot">${e.assigned}本に割り当て済み・うち反応を測れたのは${e.measurable}本。
        公開直後の記事はまだ数えられません。</p>
    </div>

    ${s.applied !== null && s.applied !== undefined ? `<div class="note-block">
      <h4 class="note-h">指示は守られたか</h4>
      <div class="exp-applied ${s.applied < 0.5 ? 'bad' : ''}">
        <b>${Math.round(s.applied * 100)}%</b>
        <span>B群のうち、実際に文体が変わった記事の割合。<br>
        ここが低いまま差が出なければ、それは「効果がない」ではなく「実行されていない」です。</span>
      </div>
    </div>` : ''}

    ${(e.recent || []).length ? `<div class="note-block">
      <h4 class="note-h">最近の記事</h4>
      ${e.recent.slice().reverse().map(r => `<div class="note-row">
        <div class="note-row-main">
          <div class="note-row-title">${esc(r.title || '(執筆中)')}</div>
          <div class="note-row-meta">
            <span class="exp-tag arm-${r.arm}">${r.arm}</span>
            ${r.sentenceCV !== null ? `<span class="note-tag">CV ${r.sentenceCV}</span>` : ''}
            ${r.hasAuthorVoice === true ? '<span class="cat-chip earns">書き手あり</span>' : ''}
          </div>
        </div>
        <div class="note-row-nums"><span class="note-likes">${r.likes === null ? '—' : '♡' + r.likes}</span></div>
      </div>`).join('')}
    </div>` : ''}
  </div>`;
}

/* Sources and articles are the same kind of object to manage — a named thing with a handful of
   attributes and one action — so they now render through the same chip vocabulary instead of each
   inventing its own inline colours. The article list was the one that read better; this brings the
   source list to it rather than the other way round. */
const SRC_CHIP = { rss: 'blue', url: 'purple', news: 'amber', web: 'teal', wiki: 'purple' };
const srcChip = (text, tone) => `<span class="s-chip${tone ? ' ' + tone : ''}">${esc(String(text))}</span>`;
// A full URL in a metadata row is unreadable and pushes the useful attributes off the line.
// The host is the part that identifies the source; the whole URL stays on the link itself.
const hostOf = (u) => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return u || ''; } };

function _buildArticleRows() {
  if (!CAT_ARTICLES.length) return `<div style="color:var(--m);font-size:11px;padding:8px 0">記事がまだありません。</div>`;
  const catName = (id) => CATEGORIES.find(c => c.id === id)?.name || (id ? '(削除済みカテゴリ)' : 'URL考察');
  return CAT_ARTICLES.map(a => `<div class="src-row" data-id="${a.id}">
    <div class="src-body">
      <div class="src-name">${a.wikiUrl
        ? `<a href="${esc(a.wikiUrl)}" target="_blank" rel="noopener" style="color:inherit">${esc(a.title || a.angle || '(無題)')}</a>`
        : esc(a.title || a.angle || '(無題)')}</div>
      <div class="src-meta">
        ${srcChip(catName(a.categoryId), 'purple')}
        ${a.articleKind ? srcChip(a.articleKind, 'blue') : ''}
        ${a.status !== 'published' ? srcChip(a.status, 'bad') : ''}
        ${a.charCount ? srcChip(`約${a.charCount.toLocaleString()}字`) : ''}
        ${a.imageCount ? srcChip(`画像${a.imageCount}（web${a.webImageCount ?? 0}）`) : ''}
        ${srcChip(_catDate(a.publishedAt || a.createdAt))}
      </div>
    </div>
    <div class="art-score">${[1, 2, 3, 4, 5].map(n =>
      `<button type="button" class="art-star${a.score >= n ? ' on' : ''}"
        aria-label="${n}点をつける" aria-pressed="${a.score === n ? 'true' : 'false'}"
        onclick="scoreArticleRow('${a.id}',${n})">★</button>`).join('')}</div>
  </div>`).join('');
}

// A style control: the select, plus the chosen option's one-line explanation underneath. The hint
// updates on change, so the card explains what each setting actually does to the writing rather
// than showing a bare enum the user has to remember the meaning of.
/* A switch, not a select: these are on/off and the label carries the consequence, because the
   cost of turning one on is not obvious from its name. */
function _catToggle(c, key, label, on, hint) {
  return `<label class="cat-field cat-toggle">
    <span>${esc(label)}</span>
    <span class="cat-switch">
      <input type="checkbox" id="cat-${key}-${c.id}"${on ? ' checked' : ''}>
      <span class="cat-switch-track" aria-hidden="true"></span>
    </span>
    <small>${esc(hint)}</small>
  </label>`;
}

function _styleField(c, key, label, options) {
  const cur = (c.style || {})[key];
  const opts = options || [];
  const chosen = opts.find(o => o.id === cur) || opts[0] || {};
  const id = `cat-${key}-${c.id}`;
  return `<label class="cat-field cat-style-field"><span>${label}</span>
    <select id="${id}" class="cat-in" onchange="_styleHint('${id}')"
      data-hints='${esc(JSON.stringify(Object.fromEntries(opts.map(o => [o.id, o.hint || '']))))}'>
      ${opts.map(o => `<option value="${o.id}"${o.id === cur ? ' selected' : ''}>${esc(o.label || o.id)}</option>`).join('')}
    </select>
    <em class="cat-hint" id="${id}-hint">${esc(chosen.hint || '')}</em></label>`;
}

function _styleHint(selectId) {
  const el = document.getElementById(selectId);
  const out = document.getElementById(`${selectId}-hint`);
  if (!el || !out) return;
  let hints = {};
  try { hints = JSON.parse(el.dataset.hints || '{}'); } catch {}
  out.textContent = hints[el.value] || '';
}

// Monetization control. The price input only appears for `paid`, because it is the only mode where
// the number changes anything — it sets the minimum length the article must reach.
function _moneyField(c) {
  const m = c.monetization || {};
  const cur = m.mode || 'none';
  const price = m.priceYen || 0;
  return `<div class="cat-money">
    ${_seg(`cat-money-${c.id}`, _opts(CAT_META?.monetizationModes), cur, { on: `_moneyChanged('${c.id}')` })}
    <div class="cat-row" id="cat-price-wrap-${c.id}" style="${cur === 'paid' ? '' : 'display:none'}">
      <span>想定価格 <b id="cat-price-lbl-${c.id}">${price}円</b></span>
      <input type="range" class="cat-range" id="cat-price-${c.id}" min="0" max="3000" step="100" value="${price}"
        oninput="_moneyChanged('${c.id}')">
      <em class="cat-hint" id="cat-price-${c.id}-hint">${esc(_priceHint(price))}</em>
    </div>
    <input type="hidden" id="cat-moneynote-${c.id}" value="${esc(m.notes || '')}">
  </div>`;
}

// Mirrors PAID_LENGTH in categories.js — shown live so the price and the length it demands are
// visible together rather than discovered after an article comes out short.
function _priceHint(yen) {
  const y = Number(yen) || 0;
  if (y <= 0) return '価格を入れると必要な文字数が出ます';
  if (y <= 500) return '最低5,000字・目安7,000字';
  if (y <= 1000) return '最低6,000字・目安9,000字';
  return '最低10,000字・目安15,000字';
}

function _moneyChanged(id) {
  const mode = _catVal(`cat-money-${id}`);
  const wrap = document.getElementById(`cat-price-wrap-${id}`);
  if (wrap) wrap.style.display = mode === 'paid' ? '' : 'none';
  const ph = document.getElementById(`cat-price-${id}-hint`);
  if (ph) ph.textContent = _priceHint(_catVal(`cat-price-${id}`));
  const pl = document.getElementById(`cat-price-lbl-${id}`);
  if (pl) pl.textContent = `${_catVal(`cat-price-${id}`)}円`;
}

const _catVal = (id) => document.getElementById(id)?.value ?? '';

/* A magazine's look.
 *
 * This lived in the code as a map of category id → hex — not editable here, invisible when a
 * category was added, and unable to express anything but a colour. note supports マガジン, and a
 * magazine that differs only by hue is not a different magazine.
 *
 * Blank means "decide from the article", which is what every category does today, so an untouched
 * magazine keeps behaving exactly as it does now. */
function _visualSection(c) {
  const v = c.visual || {};
  const on = `queueCatPreview('${c.id}')`;
  /* Tag words are picked from the name rather than typed: tap a word of the magazine's name to
     make it a coloured tag. Re-drawn when the name changes. */
  return `<div class="cat-block">
    <div class="cat-block-hd">見た目</div>
    <div class="cat-preview-wrap">
      <img id="cat-preview-${c.id}" class="cat-preview-img" alt="見出し画像プレビュー" loading="lazy">
      <div id="cat-preview-status-${c.id}" class="cat-hint" style="margin-top:6px">読み込み中…</div>
    </div>
    <div class="cat-row cat-wide"><span>文字スタイル</span>
      <select id="cat-preset-${c.id}" class="cat-in" data-native data-selected="${esc(v.heroPreset || '')}" hidden
        onchange="queueCatPreview('${c.id}');_markCatGallery('${c.id}')" aria-label="文字スタイル">
        <option value="">未設定（要指定）</option>
      </select>
      <div id="cat-gallery-${c.id}" class="cat-gallery" aria-label="スタイルを見比べて選ぶ">
        <div class="cat-hint">読み込み中…</div>
      </div>
    </div>
    <div class="cat-row"><span>マガジン名</span>
      <input type="text" id="cat-eyebrow-${c.id}" class="cat-in" maxlength="24"
        value="${esc(v.eyebrow || '')}" placeholder="未設定" oninput="_renderEyeTags('${c.id}');${on}">
    </div>
    <div class="cat-row"><span>色を付ける語 <small>押した語がマガジン名の中で色付きの札になります</small></span>
      <input type="hidden" id="cat-eyetags-${c.id}" value="${esc((v.eyebrowEmphasis || []).join('、'))}">
      <div class="seg is-multi" id="cat-eyetags-chips-${c.id}">${_eyeTagChips(c.id, v.eyebrow || '', v.eyebrowEmphasis || [])}</div>
    </div>
    <div class="cat-row"><span>マガジン名の位置</span>${_seg(`cat-eyeplace-${c.id}`, [{ id: '', label: '見出しのすぐ上' }, { id: 'corner', label: '画像の隅に小さく' }], v.eyebrowPlacement || '', { on, hint: false })}</div>
    <div class="cat-row"><span>左右の揃え</span>${_seg(`cat-align-${c.id}`, _ALIGN_H, v.align || '', { on, hint: false })}</div>
    <div class="cat-row"><span>上下の揃え</span>${_seg(`cat-anchor-${c.id}`, _ALIGN_V, v.anchor || '', { on, hint: false })}</div>
    <div class="cat-row"><span>見出し画像の画風</span>
      <select id="cat-imgprompt-${c.id}" class="cat-in" hidden data-selected="${esc(v.imagePrompt || '')}">
        <option value="">自動（記事ごとに選ぶ）</option>
      </select></div>
    <div class="cat-row"><span>本文中の画風</span>
      <select id="cat-figprompt-${c.id}" class="cat-in" hidden data-selected="${esc(v.figurePrompt || '')}">
        <option value="">自動（記事ごとに選ぶ）</option>
      </select></div>
    <div class="cat-row"><span>配色</span>
      <select id="cat-palette-${c.id}" class="cat-in" hidden data-selected="${esc(v.palette || '')}"
        onchange="_showCatPalette('${c.id}');${on}" aria-label="配色">
        <option value="">スタイルの配色のまま</option>
      </select>
      <div id="cat-palette-strip-${c.id}" class="cat-pal-strip"></div></div>
    ${/* Kept so 保存 writes back what is stored: the template is irrelevant to HTML styles, and the
          accent override is a colour picker nobody should need — both are agent territory now. */ ''}
    <input type="hidden" id="cat-tpl-${c.id}" value="${esc(v.template || '')}">
    <input type="hidden" id="cat-accenthex-${c.id}" value="${esc(v.accent || '')}">
  </div>`;
}

const _eyeWords = (name) => String(name || '').split(/[\s、,・／/｜|]+/).map((w) => w.trim()).filter(Boolean);
function _eyeTagChips(id, name, chosen) {
  const words = _eyeWords(name);
  if (!words.length) return '<span class="cat-hint">マガジン名を入れると選べます</span>';
  // A name with no separators is one word; tagging it means the whole name becomes the tag.
  return words.map((w) => `<button type="button" class="seg-btn${chosen.includes(w) ? ' on' : ''}"
    onclick="_toggleEyeTag('${id}',this)" data-v="${esc(w)}">${esc(w)}</button>`).join('');
}
function _toggleEyeTag(id, btn) {
  btn.classList.toggle('on');
  setTimeout(() => _catAutosave(id), 0);
  const box = document.getElementById(`cat-eyetags-chips-${id}`);
  document.getElementById(`cat-eyetags-${id}`).value =
    [...box.querySelectorAll('.seg-btn.on')].map((b) => b.dataset.v).join('、');
  queueCatPreview(id);
}
function _renderEyeTags(id) {
  const name = _catVal(`cat-eyebrow-${id}`);
  const keep = _catVal(`cat-eyetags-${id}`).split('、').filter((w) => _eyeWords(name).includes(w));
  document.getElementById(`cat-eyetags-${id}`).value = keep.join('、');
  document.getElementById(`cat-eyetags-chips-${id}`).innerHTML = _eyeTagChips(id, name, keep);
}

/* Keep the picker and the hex box in step. The text box is the one that can be cleared — a colour
   input has no empty state, so without it there is no way to say "no colour chosen". */
function _syncSwatch(catId, field, fromPicker = false) {
  const hex = document.getElementById(`cat-${field}hex-${catId}`);
  const pick = document.getElementById(`cat-${field}-${catId}`);
  if (!hex || !pick) return;
  if (fromPicker) { hex.value = pick.value; return; }
  const v = hex.value.trim();
  if (/^#[0-9a-fA-F]{6}$/.test(v)) pick.value = v;
}

// ─── Live style preview ───────────────────────────────────────────────────────
// The editor changes a template id, a colour, an alignment, an eyebrow — all things a person
// cannot judge from a dropdown's current value. /api/hero-presets/preview renders the exact same
// SVG the published hero would carry, with no Firestore write, so this shows the real thing rather
// than a mocked-up approximation of it. Debounced: a colour picker fires continuously while
// dragging, and re-rendering sharp output on every tick would queue faster than it can return.
const _catPreviewTimers = {};
const _catPreviewUrls = {};

function queueCatPreview(id) {
  clearTimeout(_catPreviewTimers[id]);
  _catPreviewTimers[id] = setTimeout(() => refreshCatPreview(id), 350);
}

/* The catalogue belongs to the ヒーロー画像 tab, but the picker above lives on カテゴリ — on a
   session that opened a category first, `_heroPresets` would still be empty and the picker would
   render with nothing in it. Fetches once; every later call is free. */
async function _ensureHeroPresets() {
  if (_heroPresets.length) return _heroPresets;
  const res = await fetch(apiUrl('/api/hero-presets'), { headers: _authHeaders() }).catch(() => null);
  if (res?.ok) _heroPresets = (await res.json().catch(() => ({})))?.presets || [];
  return _heroPresets;
}

// Also used for the per-tile picker in the category list, which is the same control in a smaller
// place — hence the element rather than an id derived from the category.
function _fillCatPresetOptions(catId) { _fillPresetSelect(document.getElementById(`cat-preset-${catId}`)); }

/* The reserved value meaning "this category picks per article on purpose" (HERO_PRESET_AUTO in
   hachi-core's routes/hero-presets.js, where it is also refused as a real preset id). */
const HP_AUTO = 'auto';

function _fillPresetSelect(sel) {
  if (!sel) return;
  const want = sel.dataset.selected || '';
  const usable = _heroPresets.filter((p) => p.enabled !== false);
  /* Three options, not two. The rule is that a category pins a style — it publishes one kind of
     article and should look like one thing — so the empty option is not "automatic", it is
     "nobody has decided yet", and it says so. 自由指定 is the deliberate version of the same
     behaviour, stored as a distinct value so the two can be told apart on sight.

     Both end up asking the agent; the pipeline treats them identically. The distinction exists for
     the operator, not the renderer, which is why it lives in the stored value rather than in any
     branch that changes what gets drawn. */
  sel.innerHTML = `<option value=""${want ? '' : ' selected'}>未設定（要指定）</option>`
    + `<option value="${HP_AUTO}"${want === HP_AUTO ? ' selected' : ''}>自由指定（記事ごとに選ぶ）</option>`
    // Was `名前（templateId）`. A style no longer names a ground, and printing `undefined` in the
    // one control where a magazine pins its lettering is worse than printing nothing.
    + usable.map((p) => `<option value="${esc(p.id)}"${p.id === want ? ' selected' : ''}>${esc(p.name)}</option>`).join('');
  /* A preset that was pinned and has since been disabled or deleted would otherwise vanish from
     the list and leave the control reading 「自動」 — which is a lie about what is saved, and the
     kind that only surfaces once someone saves the category and silently drops the pin. */
  if (want && want !== HP_AUTO && !usable.some((p) => p.id === want)) {
    sel.insertAdjacentHTML('beforeend',
      `<option value="${esc(want)}" selected>${esc(want)}（無効または削除済み）</option>`);
  }
}

/* What this magazine's thumbnail is drawn from, for every render of it in the editor: the bare
   picture of its centre sample (free to re-letter), its own sample headline, and its series name. */
function _catSampleInput(c) {
  const v = c?.visual || {};
  return {
    photoUrl: v.samples?.center?.photoUrl || v.samplePhotoUrl || undefined,
    lines: v.sampleLines?.short?.length ? v.sampleLines.short : undefined,
    emphasis: v.sampleLines?.short?.length ? (v.sampleEmphasis?.short || []) : undefined,
  };
}

/* The look settings as they stand in the editor right now, saved or not. One reader for the
   preview, the gallery and 保存, so the three can never disagree about what was chosen. */
function _catVisualDraft(id) {
  return {
    accent: _catVal(`cat-accenthex-${id}`).trim(),
    align: _catVal(`cat-align-${id}`),
    anchor: _catVal(`cat-anchor-${id}`),
    eyebrow: _catVal(`cat-eyebrow-${id}`).trim(),
    eyebrowPlacement: _catVal(`cat-eyeplace-${id}`),
    eyebrowEmphasis: _catVal(`cat-eyetags-${id}`).split(/[、,，]/).map((t) => t.trim()).filter(Boolean),
    // Until the palette list has arrived the select holds only its placeholder; saving then must
    // keep what is stored rather than read the placeholder as "cleared".
    palette: (() => {
      const el = document.getElementById(`cat-palette-${id}`);
      return el && el.options.length > 1 ? el.value : (el?.dataset.selected || '');
    })(),
  };
}

/* The style gallery. The HTML/CSS styles are the catalogue; the earlier SVG styles are kept
   folded underneath because categories still pin some of them. Each tile is this category's own
   photo and headline in that style — a list of names cannot answer "does it work on *this*". */
const _catGalleryRun = {};

function _renderCatGallery(catId) {
  const host = document.getElementById(`cat-gallery-${catId}`);
  if (!host) return;
  const usable = _heroPresets.filter((p) => p.enabled !== false);
  const curated = usable.filter((p) => p.styleSpec?.engine === 'satori');
  const legacy = usable.filter((p) => p.styleSpec?.engine !== 'satori');
  const want = _catVal(`cat-preset-${catId}`) || document.getElementById(`cat-preset-${catId}`)?.dataset.selected || '';
  // The pinned style leads the row, so the strip opens on what is in force.
  curated.sort((a, b) => (b.id === want) - (a.id === want));
  const names = _autoNames(usable, (x) => _styleAttrs(x.styleSpec));
  const tile = (p) => `<button type="button" class="cat-gal-tile" data-preset="${esc(p.id)}"
      onclick="_pickCatPreset('${catId}','${esc(p.id)}')" title="${esc(p.description || p.name)}">
      <span class="cat-gal-img" data-preset="${esc(p.id)}"><span class="cat-gal-wait">…</span></span>
      <span class="cat-gal-name">${_jaWrap(names[p.id]?.nick || p.name)}</span>
      <span class="cat-gal-attrs">${esc((names[p.id]?.attrs || []).join('・'))}</span></button>`;
  const photo = _catSampleInput(CATEGORIES.find((x) => x.id === catId)).photoUrl;
  /* 自由指定 is one of the choices, not a separate control — and there is no 未設定: a magazine
     always has one of these, so offering "nothing" beside a picked style was a contradiction. */
  const free = `<button type="button" class="cat-gal-tile is-text" data-preset="${HP_AUTO}"
      onclick="_pickCatPreset('${catId}','${HP_AUTO}')"><span class="cat-gal-img"><span>記事ごとに<br>選ぶ</span></span>
      <span class="cat-gal-name">自由指定</span><span class="cat-gal-attrs">話題に合わせて毎回選ぶ</span></button>`;
  const tiles = want === HP_AUTO ? free + curated.map(tile).join('') : curated.map(tile).join('') + free;
  host.innerHTML = `${photo ? '' : '<div class="cat-hint">見本の写真がまだないので、仮の背景で描いています</div>'}
    <div class="cat-gal-grid">${tiles}</div>
    ${legacy.length ? `<details class="cat-adv"${legacy.some((p) => p.id === want) ? ' open' : ''}
        ontoggle="if(this.open)_drawCatGallery('${catId}')">
        <summary>以前のスタイル（${legacy.length}）</summary>
        <div class="cat-gal-grid">${legacy.map(tile).join('')}</div></details>` : ''}`;
  _markCatGallery(catId);
  // The gallery sits in the collapsed 見た目 section; hidden tiles are skipped, so draw on opening.
  const sec = host.closest('details.neu-sec');
  if (sec && !sec.dataset.galleryHook) {
    sec.dataset.galleryHook = '1';
    sec.addEventListener('toggle', () => { if (sec.open) _drawCatGallery(catId); });
  }
  _drawCatGallery(catId);
}

/* One render at a time, visible tiles only, and abandoned if the editor is re-rendered — a dozen
   server renders fired at once from a phone is what the preset grid learned not to do. */
async function _drawCatGallery(catId) {
  const run = (_catGalleryRun[catId] = (_catGalleryRun[catId] || 0) + 1);
  const c = CATEGORIES.find((x) => x.id === catId);
  const base = _catSampleInput(c);
  const visual = _catVisualDraft(catId);
  const cells = [...document.querySelectorAll(`#cat-gallery-${catId} .cat-gal-img`)]
    .filter((el) => !el.dataset.drawn && el.offsetParent !== null);
  for (const el of cells) {
    if (_catGalleryRun[catId] !== run) return;
    const p = _heroPresets.find((x) => x.id === el.dataset.preset);
    if (!p) continue;
    el.dataset.drawn = '1';
    // One retry after a pause: a cold or busy instance drops the odd render in a burst (503),
    // and the same request succeeds a moment later — the preset grid learned the same thing.
    const draw = () => fetch(apiUrl('/api/hero-presets/preview'), {
      method: 'POST', headers: { ..._authHeaders(), 'Content-Type': 'application/json' },
      body: JSON.stringify({
        presetId: p.id, templateId: _catVal(`cat-tpl-${catId}`) || p.templateId || 'photo_scrim',
        styleSpec: p.styleSpec || {}, categoryId: catId, visual, ...base,
        meta: { series: visual.eyebrow || c?.name || '' },
        article: c?.name || 'サンプルタイトル', width: 420,
      }),
    }).catch(() => null);
    let res = await draw();
    if (!res?.ok) { await new Promise((r) => setTimeout(r, 1500)); res = await draw(); }
    if (!res?.ok) { el.innerHTML = '<span class="cat-gal-wait">描けませんでした</span>'; delete el.dataset.drawn; continue; }
    const url = URL.createObjectURL(await res.blob());
    el.innerHTML = `<img src="${url}" alt="${esc(p.name)} の見本" loading="lazy">`;
  }
}

function _pickCatPreset(catId, presetId) {
  const sel = document.getElementById(`cat-preset-${catId}`);
  if (!sel) return;
  if (![...sel.options].some((o) => o.value === presetId)) sel.insertAdjacentHTML('beforeend', `<option value="${esc(presetId)}">${esc(presetId)}</option>`);
  sel.value = presetId;
  _markCatGallery(catId);
  queueCatPreview(catId);
  _catAutosave(catId);
}

function _markCatGallery(catId) {
  const want = _catVal(`cat-preset-${catId}`);
  document.querySelectorAll(`#cat-gallery-${catId} [data-preset]`).forEach((el) => {
    if (!el.matches('button')) return;
    const on = el.dataset.preset === want;
    el.classList.toggle(el.classList.contains('cat-quick') ? 'on' : 'is-picked', on);
    el.setAttribute('aria-pressed', String(on));
  });
}

/* Palettes with their own contrast verdicts. /api/palettes attaches `problems` to each (the
   same WCAG check the seed's tests run), so a combination that has drifted out of spec says so at
   the point of choosing instead of looking exactly like a good one. Falls back to the category
   meta's copy, which carries the colours but not the verdicts. */
let _palettes = null;

async function _ensurePalettes() {
  if (_palettes) return _palettes;
  const res = await fetch(apiUrl('/api/palettes'), { headers: _authHeaders() }).catch(() => null);
  const data = res?.ok ? await res.json().catch(() => null) : null;
  _palettes = data?.palettes || CAT_META?.palettes || [];
  return _palettes;
}

function _fillCatPaletteOptions(catId) {
  const sel = document.getElementById(`cat-palette-${catId}`);
  if (!sel) return;
  const want = sel.dataset.selected || '';
  sel.innerHTML = '<option value="">スタイルの配色のまま</option>'
    + (_palettes || []).map((p) => `<option value="${esc(p.id)}"${p.id === want ? ' selected' : ''}>`
      + `${esc(p.name || p.id)}${p.problems?.length ? '（要確認）' : ''}</option>`).join('');
  if (want && !(_palettes || []).some((p) => p.id === want)) {
    sel.insertAdjacentHTML('beforeend', `<option value="${esc(want)}" selected>${esc(want)}（削除済み）</option>`);
  }
  _pickStrip(`cat-palette-${catId}`, _paletteFace);
  _showCatPalette(catId);
}

function _showCatPalette(catId) {
  const strip = document.getElementById(`cat-palette-strip-${catId}`);
  if (!strip) return;
  const p = (_palettes || []).find((x) => x.id === _catVal(`cat-palette-${catId}`));
  if (!p) { strip.innerHTML = ''; return; }
  const chip = (hex, role) => `<span class="cat-pal-chip"><span class="cat-pal-dot" style="background:${esc(hex || '#888888')}"></span>${role}<code>${esc(hex || '')}</code></span>`;
  const src = typeof p.source === 'string' ? p.source : (p.source?.label || p.source?.name || '');
  strip.innerHTML = chip(p.fill, '塗り') + chip(p.stroke, '縁') + chip(p.emphasis, '強調')
    + (p.ground ? `<span class="cat-pal-meta">${({ dark: '暗い写真向け', light: '明るい写真向け', any: 'どの写真にも' })[p.ground] || esc(p.ground)}</span>` : '')
    + (src ? `<span class="cat-pal-meta">${esc(src)}</span>` : '')
    + (p.problems?.length ? `<div class="cat-pal-problems" role="alert">コントラスト不足：${p.problems.map(esc).join(' / ')}</div>` : '');
}

// One picker each for kind:'hero' (the cover) and kind:'figure' (in-body diagrams) — a recipe
// meant for one would be the wrong shape drawn into the other.
function _fillCatImagePromptOptionsFor(selId, kind) {
  const sel = document.getElementById(selId);
  if (!sel) return;
  const want = sel.dataset.selected || '';
  // Every 画風 can draw both the cover and the in-body figures (the server adapts the composition).
  const usable = _imagePrompts.filter((r) => r.enabled !== false && r.approval?.status !== 'rejected');
  /* A recipe's name says almost nothing about what it produces — 「夜の路地」 could be anything —
     and every recipe already keeps three generated samples in Firestore for exactly this. A
     <select> cannot carry an image, so the option text stays text and the picture is shown by the
     panels below, which draw over the chosen recipe's samples. The count is printed here so an
     operator can see which recipes have been sampled at all. */
  sel.innerHTML = '<option value="">自動（記事ごとに選ぶ）</option>'
    + usable.map((r) => `<option value="${esc(r.id)}"${r.id === want ? ' selected' : ''}>${esc(r.name || r.id)}</option>`).join('');
  if (want && !usable.some((r) => r.id === want)) {
    sel.insertAdjacentHTML('beforeend',
      `<option value="${esc(want)}" selected>${esc(want)}（無効または削除済み）</option>`);
  }
}

/* A hidden <select> chosen by eye: one tile per option, the current one first and pressed in.
   Used where the choice is visual — a picture style, a colour set — and the name says little. */
function _pickStrip(selId, face) {
  const sel = document.getElementById(selId);
  if (!sel) return;
  let box = document.getElementById(`${selId}-strip`);
  if (!box) { box = document.createElement('div'); box.id = `${selId}-strip`; box.className = 'pick-strip'; sel.after(box); }
  const opts = [...sel.options];
  const cur = sel.value || sel.dataset.selected || '';
  opts.sort((x, y) => (y.value === cur) - (x.value === cur));
  box.innerHTML = opts.map((o) => `<button type="button" class="pick-tile${o.value === cur ? ' on' : ''}" data-v="${esc(o.value)}"
      aria-pressed="${o.value === cur}">${face(o.value, o.textContent.trim())}</button>`).join('');
  box.querySelectorAll('.pick-tile').forEach((b) => b.addEventListener('click', () => {
    sel.value = b.dataset.v;
    box.querySelectorAll('.pick-tile').forEach((x) => { x.classList.toggle('on', x === b); x.setAttribute('aria-pressed', x === b); });
    sel.dispatchEvent(new window.Event('change', { bubbles: true }));
  }));
}
// Japanese names wrap only at their own separators (・ ／ 括弧), never mid-word.
const _jaWrap = (s) => esc(s).replace(/([・／/）)×\s])/g, '$1<wbr>');
const _recipeFace = (v, label) => {
  const r = _imagePrompts.find((x) => x.id === v);
  const u = r?.samples?.find?.((s) => s?.url)?.url;
  return `<span class="pick-img">${u ? `<img src="${esc(u)}" alt="" loading="lazy">` : `<span>${v ? '見本なし' : '記事ごとに<br>選ぶ'}</span>`}</span>
    <span class="pick-name">${_jaWrap(v ? (r?.name || label) : '自動')}</span>`;
};
const _paletteFace = (v, label) => {
  const p = (_palettes || []).find((x) => x.id === v);
  return `<span class="pick-dots">${p ? `<i style="background:${esc(p.fill)}"></i><i style="background:${esc(p.stroke)}"></i><i style="background:${esc(p.emphasis)}"></i>`
    : '<i class="is-style"></i>'}</span><span class="pick-name">${_jaWrap(p ? (p.name || label) : 'スタイルのまま')}</span>`;
};

function _fillCatImagePromptOptions(catId) {
  _fillCatImagePromptOptionsFor(`cat-imgprompt-${catId}`, 'hero');
  _fillCatImagePromptOptionsFor(`cat-figprompt-${catId}`, 'figure');
  _pickStrip(`cat-imgprompt-${catId}`, _recipeFace);
  _pickStrip(`cat-figprompt-${catId}`, _recipeFace);
}

async function refreshCatPreview(id) {
  const img = document.getElementById(`cat-preview-${id}`);
  const status = document.getElementById(`cat-preview-status-${id}`);
  if (!img) return;
  const c = CATEGORIES.find((x) => x.id === id);
  /* A pinned preset is what the article pipeline would actually draw with, so the preview has to
     carry its styleSpec too — showing only the template would claim the decoration was 「自動」
     when it is not. The category's own accent/align/eyebrow still layer over it, which is exactly
     what _heroStyleFor and the visual block do together at publish time. */
  const preset = _heroPresets.find((p) => p.id === _catVal(`cat-preset-${id}`));
  const body = {
    templateId: _catVal(`cat-tpl-${id}`) || preset?.templateId || undefined,
    styleSpec: preset?.styleSpec || undefined,
    categoryId: id,
    presetId: preset?.id,
    visual: _catVisualDraft(id),
    article: (c?.name || 'サンプルタイトル'),
    /* The real picture and the category's own sample headline when it has them, so this preview
       is the thumbnail an article would get rather than the name set over a grey stand-in. */
    ..._catSampleInput(c),
    meta: { series: _catVal(`cat-eyebrow-${id}`).trim() || c?.name || '' },
    width: 640,
  };
  if (!body.lines) body.lines = [{ text: c?.name || 'サンプルタイトル', scale: 1.2, indent: 0 }];
  if (status) status.textContent = '生成中…';
  /* Opening a magazine fires this together with the style gallery's renders, and a cold or busy
     instance drops the odd one in that burst (503) — the gallery already retried, this did not, so
     the main preview was the one left at 「生成できませんでした」. Same retry, and a tap redraws. */
  const draw = () => fetch(apiUrl('/api/hero-presets/preview'), {
    method: 'POST', headers: { ..._authHeaders(), 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  }).catch(() => null);
  let res = await draw();
  for (const wait of [1500, 4000]) {
    if (res?.ok) break;
    await new Promise((r) => setTimeout(r, wait));
    if (!document.getElementById(`cat-preview-${id}`)) return; // panel closed meanwhile
    res = await draw();
  }
  if (!res?.ok) {
    if (status) {
      status.textContent = 'プレビューを生成できませんでした（タップで再試行）';
      status.style.cursor = 'pointer';
      status.onclick = () => { status.onclick = null; status.style.cursor = ''; refreshCatPreview(id); };
    }
    return;
  }
  if (status) { status.onclick = null; status.style.cursor = ''; }
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  // The previous object URL is only revoked once the new one is already assigned, so the <img>
  // never has a moment with a dangling reference mid-swap.
  const prev = _catPreviewUrls[id];
  img.src = url;
  _catPreviewUrls[id] = url;
  if (prev) URL.revokeObjectURL(prev);
  if (status) status.textContent = '';
}

/* `silent` is for callers that save as a step rather than as the point — regenCategorySample
   commits the pickers before rendering against them. Those must not close the panel the operator
   is still working in, nor claim "保存しました" for an action that has not finished yet. */
async function saveCategory(id, { silent = false, reletterOnly = false } = {}) {
  const body = {
    ...(reletterOnly ? { reletterOnly: true } : {}),
    // `prompt` deliberately absent: it is changed by approving a rewrite in Discord, not by 保存.
    // Sending it from here would write back whatever the panel happened to be showing and quietly
    // undo a change approved while this panel was open.
    /* `frequency`, `format`, `voice` and `depth` are deliberately absent: the quick bar owns them
       and PATCHes them on change. Leaving them here would be worse than redundant — `_catVal`
       returns '' for an element that is not on the page, so 保存 would send four empty values and
       silently undo whatever the quick bar had just set. */
    /* approvalMode and style.* are absent for the same reason: they save on tap now, and sending
       them from here would overwrite a tap made after the panel opened with the panel's old copy. */
    monetization: {
      mode: _catVal(`cat-money-${id}`),
      priceYen: Number(_catVal(`cat-price-${id}`)) || 0,
      notes: _catVal(`cat-moneynote-${id}`),
    },
    visual: {
      template: _catVal(`cat-tpl-${id}`),
      heroPreset: _catVal(`cat-preset-${id}`),
      imagePrompt: _catVal(`cat-imgprompt-${id}`),
      figurePrompt: _catVal(`cat-figprompt-${id}`),
      // The hex box wins over the picker: it is the only one of the two that can be empty, and
      // empty is a real choice meaning "decide from the article".
      ..._catVisualDraft(id),
    },
    targeting: {
      ageMin: Number(_catVal(`cat-agemin-${id}`)),
      ageMax: Number(_catVal(`cat-agemax-${id}`)),
      gender: _catVal(`cat-gender-${id}`),
      scale: _catVal(`cat-scale-${id}`),
      specialization: _catVal(`cat-spec-${id}`),
    },
  };
  const res = await fetch(apiUrl(`/api/article-categories/${id}`), {
    method: 'PATCH', headers: { ..._authHeaders(), 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  }).catch(() => null);
  if (!res?.ok) { showToast('保存に失敗しました', 'error'); return; }
  if (silent) return;
  showToast('保存しました。次回以降の記事に反映されます。', 'success');
  closeDetail(); _loadTopics();
}

/* Where a category's confirm banner should appear.
 *
 * These actions fire from two places — the tile in the grid and the open detail overlay — and the
 * banner is an ordinary flow element, not a fixed one. Anchor it to the tile while the overlay is
 * open and it renders *behind* the overlay; give showConfirm nothing and it falls through to
 * document.body, which puts it at the foot of the page. Both are indistinguishable from the button
 * doing nothing, and the operator's next move is to press it again.
 *
 * Every one of these used to query `.cat-card`, which is not a class this dashboard has — the
 * tiles are `.acard`. So the fallback was what always ran, and no confirm banner had ever appeared
 * next to the thing it was asking about. */
const _catConfirmAnchor = (id) =>
  (document.getElementById('detail-overlay')?.classList.contains('open')
    ? document.querySelector('#detail-content .p-actions')
    : null)
  ?? document.querySelector(`.acard[data-id="${CSS.escape(id)}"]`);

function resetCategoryPrompt(id) {
  showConfirm('編集方針を最初の提案内容に戻しますか？', async () => {
    await fetch(apiUrl(`/api/article-categories/${id}/reset-prompt`), { method: 'POST', headers: _authHeaders() }).catch(() => {});
    showToast('提案内容に戻しました。', 'success');
    _loadTopics();
  }, _catConfirmAnchor(id));
}

/* Ask for a rewrite. Drafting runs a Pro-tier agent and posts a card, so the button reports what
   it is doing and stays disabled until it has — pressing it twice posts two cards for the same
   question, and the second one is answered by whoever reads it first. */
async function proposeCategoryPrompt(id) {
  const note = document.getElementById(`cat-promptnote-${id}`)?.value?.trim() || '';
  const btn = document.querySelector(`#cat-promptnote-${CSS.escape(id)} + .act-btn`);
  if (btn) { btn.disabled = true; btn.textContent = '案を作成中…'; }
  const res = await fetch(apiUrl(`/api/article-categories/${id}/propose-prompt`), {
    method: 'POST', headers: { ..._authHeaders(), 'Content-Type': 'application/json' },
    body: JSON.stringify({ note }),
  }).catch(() => null);
  if (btn) { btn.disabled = false; btn.textContent = 'Discordで変更を相談'; }
  if (!res?.ok) {
    const msg = await res?.json().catch(() => null);
    showToast(msg?.error ? `案を作れませんでした: ${msg.error}` : '案を作れませんでした', 'error');
    return;
  }
  const data = await res.json().catch(() => ({}));
  showToast(`Discord に ${data.options?.length ?? 0} 件の案を送りました。選ぶと反映されます。`, 'success');
}

function revertCategoryPrompt(id) {
  showConfirm('編集方針を直前の内容に戻しますか？', async () => {
    const cat = (CATEGORIES || []).find((c) => c.id === id);
    await fetch(apiUrl(`/api/article-categories/${id}`), {
      method: 'PATCH', headers: { ..._authHeaders(), 'Content-Type': 'application/json' },
      body: JSON.stringify({ prompt: cat?.promptPrevious ?? '', promptPrevious: cat?.prompt ?? '' }),
    }).catch(() => {});
    showToast('直前の方針に戻しました。', 'success');
    _loadTopics();
  }, _catConfirmAnchor(id));
}

/* Change the lettering without buying another picture.
 *
 * The expensive half of a thumbnail is the photograph; the title style is a render. Because the
 * sample's bare picture is kept (visual.samplePhotoUrl), trying a different preset is one call to
 * the preview renderer with that picture underneath — no image generation, no wait, and the result
 * is the real pair rather than type over a grey stand-in.
 *
 * The rendered bytes are shown immediately and saved as the category's sample, so the list keeps
 * what was just chosen rather than reverting to the old composite on the next load. */
async function restyleCategorySample(id, presetId) {
  const c = (CATEGORIES || []).find((x) => x.id === id);
  if (!c) return;
  /* All four panels, not one thumbnail. Changing the style is the one thing these four exist to
     let you compare, so redrawing a single frame would answer the question the tile stopped
     asking. `_loadCatShots` re-renders them in sequence over the picture already stored. */
  const grid = document.querySelector(`.acard[data-id="${CSS.escape(id)}"] .acard-shots`);
  if (grid) grid.style.opacity = '.4';
  try {
    await _ensureHeroPresets();
    const preset = _heroPresets.find((p) => p.id === presetId);
    // The pin is the durable part; the panels follow from it.
    const res = await fetch(apiUrl(`/api/article-categories/${id}`), {
      method: 'PATCH', headers: { ..._authHeaders(), 'Content-Type': 'application/json' },
      body: JSON.stringify({ visual: { heroPreset: presetId } }),
    }).catch(() => null);
    if (!res?.ok) { showToast('変更できませんでした', 'error'); return; }
    if (c.visual) c.visual.heroPreset = presetId;
    _refreshCatPalette(c, preset);
    _catThumbDone.delete(id);
    await _loadCatShots(id);
    /* Says that the picture is coming, because it is: the server queues a re-draw when the pinned
       style changes — the stored picture was composed for the previous palette. The four panels
       above update immediately (type over the old photograph, free); the photograph itself lands
       about half a minute later and appears on the next load. Not saying so would leave the
       operator judging a combination against a picture chosen for a different one. */
    showToast(presetId === HP_AUTO ? '記事ごとに選ぶ設定にしました。'
      : presetId ? 'このスタイルに変えました。新しい配色に合わせて絵を描き直しています（30秒ほど）。'
        : '未設定に戻しました。', 'success');
  } finally {
    if (grid) grid.style.opacity = '';
  }
}

/* Saves first when the editor is open, deliberately: the pickers above the button are unsaved form
   state, so regenerating without committing them would render the mapping that is *stored* rather
   than the one being looked at, and the resulting picture would be read as evidence about a choice
   it never used.

   Only when it is open. This is also called from the category list, where none of those fields
   exist — and `_catVal` returns '' for a missing element, so saving from there would PATCH every
   setting to empty and quietly wipe the category. The form's own presence is the test. */
/* Redraw with the recipe the magazine already has. Changing the recipe redraws by itself (the
 * server watches `visual.imagePrompt`); this is the roll-the-dice-again button, and it starts on
 * the press — the confirm it used to stop at was dropped at the operator's request. */
async function regenCategorySample(id) {
  // No confirm: the operator asked for samples to start on the press (2026-10-04).
  _regenCategorySampleNow(id);
}

async function _regenCategorySampleNow(id) {
  /* Probes a field that is only rendered inside the editor. It used to be `cat-freq`, which the
     quick bar now owns and which no longer exists in the panel — so this silently became "never in
     the editor", and pressing 絵を作り直す from the open panel would have regenerated against the
     *stored* settings rather than the unsaved ones on screen. */
  const inEditor = !!document.getElementById(`cat-agemin-${id}`);
  const btn = document.getElementById(`cat-sample-btn-${id}`);
  if (btn) { btn.disabled = true; btn.textContent = '生成中…（30秒ほど）'; }
  try {
    if (inEditor) await saveCategory(id, { silent: true });
    // Pressing 絵を作り直す is the one place a *new* picture is asked for, so it is the one place
    // that forces past the server's "return what is stored" guard.
    const res = await fetch(apiUrl(`/api/article-categories/${id}/sample`), {
      method: 'POST', headers: { ..._authHeaders(), 'Content-Type': 'application/json' },
      body: JSON.stringify({ force: true }),
    }).catch(() => null);
    if (!res?.ok) {
      const msg = await res?.json().catch(() => null);
      showToast(msg?.error ? `見本を作れませんでした: ${msg.error}` : '見本を作れませんでした', 'error');
      return;
    }
    showToast('合成見本を作りました。', 'success');
    await _loadTopics();
    // Reopening is a refresh of a panel already on screen. Called from a tile there is no panel,
    // and opening one would be the button doing something nobody asked it to.
    if (inEditor) openCategoryDetail(id);
  } finally {
    if (btn) { btn.disabled = false; btn.textContent = '見本を作り直す'; }
  }
}

/* Same button, for the pattern slots instead of the legacy flat one — see _catPatternSamples.
 * `pattern` is what tells the server which of visual.samples.center/.side to read and write; sent
 * straight through with force, since pressing this from a tile is always "make (or remake) this
 * one" rather than a check for something already there. */
async function regenCategorySamplePattern(id, pattern) {
  // No confirm, same as regenCategorySample — and the banner squeezed into the narrow tile anyway.
  _regenCategorySamplePatternNow(id, pattern);
}

async function _regenCategorySamplePatternNow(id, pattern) {
  const btn = document.getElementById(`cat-pattern-btn-${pattern}-${id}`);
  const original = btn?.textContent;
  if (btn) { btn.disabled = true; btn.textContent = '生成中…'; }
  // From the open panel the unsaved look on screen is what should be drawn, and the panel is
  // refreshed afterwards so the new sample appears at its top.
  const inEditor = !!document.getElementById(`cat-agemin-${id}`);
  showToast(`${pattern === 'center' ? '中央' : 'サイド'}の見本を作っています…（30秒ほど）`, 'info');
  try {
    if (inEditor) await saveCategory(id, { silent: true });
    const res = await fetch(apiUrl(`/api/article-categories/${id}/sample`), {
      method: 'POST', headers: { ..._authHeaders(), 'Content-Type': 'application/json' },
      body: JSON.stringify({ force: true, pattern }),
    }).catch(() => null);
    if (!res?.ok) {
      const msg = await res?.json().catch(() => null);
      showToast(msg?.error ? `見本を作れませんでした: ${msg.error}` : '見本を作れませんでした', 'error');
      return;
    }
    showToast('見本を作りました。', 'success');
    await _loadTopics();
    if (inEditor) openCategoryDetail(id);
  } finally {
    if (btn) { btn.disabled = false; if (original) btn.textContent = original; }
  }
}

async function catAction(id, action) {
  const labels = { approve: '承認', reject: '却下', pause: '停止', resume: '再開' };
  const run = async () => {
    await fetch(apiUrl(`/api/article-categories/${id}/${action}`), { method: 'POST', headers: _authHeaders() }).catch(() => {});
    showToast(`${labels[action]}しました。`, 'success');
    closeDetail(); _loadTopics();
  };
  // Rejecting is the only irreversible one here — it marks the category "do not re-suggest".
  if (action === 'reject') {
    showConfirm('却下すると今後スカウトから再提案されません。よろしいですか？', run,
      _catConfirmAnchor(id));
  } else { await run(); }
}

function deleteCategory(id) {
  showConfirm('このマガジンを完全に削除しますか？（生成済みの記事は残ります）', async () => {
    await fetch(apiUrl(`/api/article-categories/${id}`), { method: 'DELETE', headers: _authHeaders() }).catch(() => {});
    showToast('削除しました。', 'success');
    closeDetail(); _loadTopics();
  }, _catConfirmAnchor(id));
}

async function generateNow(id) {
  const res = await fetch(apiUrl(`/api/article-categories/${id}/generate`), { method: 'POST', headers: _authHeaders() }).catch(() => null);
  showToast(res?.ok ? '記事を書き始めました。完成すると #articles に投稿されます。' : '起動に失敗しました', res?.ok ? 'success' : 'error');
}

async function scoreArticleRow(id, score) {
  const res = await fetch(apiUrl(`/api/articles/${id}/score`), {
    method: 'POST', headers: { ..._authHeaders(), 'Content-Type': 'application/json' }, body: JSON.stringify({ score }),
  }).catch(() => null);
  if (!res?.ok) { showToast('評価に失敗しました', 'error'); return; }
  const out = await res.json().catch(() => ({}));
  showToast(out.average ? `${score}点を記録（カテゴリ平均 ${out.average}）` : `${score}点を記録しました`, 'success');
  _loadTopics();
}

// Ad-hoc article from any URL — the dashboard twin of the /article Discord command.
function showArticleFromUrl() {
  document.getElementById('article-url-modal')?.remove();
  const modal = document.createElement('div');
  modal.id = 'article-url-modal';
  modal.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,.6);z-index:200;display:flex;align-items:center;justify-content:center;backdrop-filter:blur(4px)';
  modal.innerHTML = `
    <div style="background:var(--bg);box-shadow:var(--sh-lg);border-radius:16px;width:min(520px,95vw);display:flex;flex-direction:column;padding:20px;gap:12px">
      <div style="font-weight:700;font-size:14px;color:var(--txt,var(--fg))">📝 URLから考察記事を書く</div>
      <div style="font-size:11px;color:var(--m)">YouTube動画・記事・論文など、URLなら何でも。題材を読み込んで背景を調べ、考察記事にします。</div>
      <input class="form-input" id="afu-url" placeholder="https://www.youtube.com/watch?v=…" style="font-size:12px">
      <input class="form-input" id="afu-note" placeholder="補足指示（任意）例: 日本の事例と比較して" style="font-size:12px">
      <div style="display:flex;gap:8px">
        <button class="save-btn" onclick="submitArticleFromUrl()">書き始める</button>
        <button class="act-btn" onclick="document.getElementById('article-url-modal').remove()">キャンセル</button>
      </div>
    </div>`;
  modal.addEventListener('click', e => { if (e.target === modal) modal.remove(); });
  document.body.appendChild(modal);
  document.getElementById('afu-url').focus();
}

async function submitArticleFromUrl() {
  const url = _catVal('afu-url').trim();
  if (!/^https?:\/\//i.test(url)) { showToast('http(s) で始まるURLを入れてください', 'error'); return; }
  const res = await fetch(apiUrl('/api/articles/from-url'), {
    method: 'POST', headers: { ..._authHeaders(), 'Content-Type': 'application/json' },
    body: JSON.stringify({ url, note: _catVal('afu-note').trim() }),
  }).catch(() => null);
  document.getElementById('article-url-modal')?.remove();
  showToast(res?.ok ? '記事を書き始めました。完成すると #articles に投稿されます。' : '起動に失敗しました', res?.ok ? 'success' : 'error');
}

async function scoutTopicsNow() {
  showToast('マガジンを探しています…（数十秒かかります）', 'info');
  await fetch(apiUrl('/api/article-categories/scout'), { method: 'POST', headers: _authHeaders() }).catch(() => {});
  setTimeout(_loadTopics, 8000);
}

// ─── Hero Image Presets ───────────────────────────────────────────────────────

let _heroPresets = [];
let _hpEditingId = null; // null = create mode, string = editing existing

async function _loadHeroPresets() {
  const listEl = document.getElementById('hero-presets-list');
  if (!listEl) return;
  listEl.innerHTML = '<div style="font-size:11px;color:var(--m);padding:12px">読み込み中…</div>';
  try {
    const res = await fetch(apiUrl('/api/hero-presets'), { headers: _authHeaders() });
    if (res.status === 401) { _handleUnauthorized(); return; }
    if (!res.ok) { listEl.innerHTML = `<div style="font-size:11px;color:var(--error);padding:12px">Error ${res.status}</div>`; return; }
    const data = await res.json();
    _heroPresets = data.presets || [];
    /* The vocabulary before the cards, because the cards need it.
       Each card now names its palette (「黒字・白フチ・藍」) rather than printing a bare hex, and the
       catalogue those names come from arrives with the vocabulary. Rendering first meant that
       opening the 文字スタイル tab directly — rather than reaching it via カテゴリ, which happens to
       load the same list — showed thirteen cards with no colours on them. Awaited rather than
       re-rendered on arrival: it is one small request, and a card that changes under the reader is
       worse than one that appears a moment later. */
    await _loadStyleVocab();
    await _ensureCategoriesForPreview();   // the shelves sort by which categories use a style
    _renderHeroPresets();
  } catch (e) {
    listEl.innerHTML = `<div style="font-size:11px;color:var(--error);padding:12px">${esc(e.message)}</div>`;
  }
}

// Which categories pin a style — shown on its card, and what sorts the older styles into shelves.
const _hpUsers = (id) => CATEGORIES.filter((c) => c.visual?.heroPreset === id);
function _hpUsedBy(id) {
  const users = _hpUsers(id);
  return users.length ? `<span class="ws-tag is-ok" title="${esc(users.map((c) => c.name).join('、'))}">使用中 ${users.length}</span>` : '';
}

function _renderHeroPresets() {
  const listEl = document.getElementById('hero-presets-list');
  if (!listEl) return;
  if (!_heroPresets.length) {
    listEl.className = '';
    listEl.innerHTML = '<div style="font-size:11px;color:var(--m);padding:12px">スタイルがありません</div>';
    return;
  }
  listEl.className = '';
  const shown = _hpFaceFilter
    ? _heroPresets.filter((p) => p.styleSpec?.face === _hpFaceFilter)
    : _heroPresets;
  /* Three shelves. The HTML/CSS styles are the catalogue the operator curated (fewer than fifteen,
     on purpose); the earlier SVG styles stay reachable because categories still pin some of them,
     and the ones nothing uses fold away instead of doubling the scroll. */
  const curated = shown.filter((p) => p.styleSpec?.engine === 'satori');
  const legacy = shown.filter((p) => p.styleSpec?.engine !== 'satori');
  const inUse = legacy.filter((p) => _hpUsers(p.id).length);
  const idle = legacy.filter((p) => !_hpUsers(p.id).length);
  const shelf = (title, hint, list) => (list.length
    ? `<div class="hp-shelf-hd">${title}<span>${hint}</span></div><div class="hp-card-grid">${list.map(_heroPresetCard).join('')}</div>` : '');
  listEl.innerHTML = _hpFaceBar(_heroPresets)
    + (shown.length
      ? shelf('厳選スタイル', `HTML/CSSで描く${curated.length}種。実際の写真の中央・サイドで表示しています`, curated)
        + shelf('使用中の以前のスタイル', 'マガジンが今も使っているSVGのスタイル', inUse)
        + (idle.length ? `<details class="hp-shelf-more"><summary>使われていない以前のスタイル（${idle.length}）</summary>
            <div class="hp-card-grid">${idle.map(_heroPresetCard).join('')}</div></details>` : '')
      : '<div style="font-size:11px;color:var(--m);padding:12px">この書体のスタイルはありません</div>');
  _observeHeroPreviews();
}

/* Previews are rendered server-side — one request and one JPEG per preset — so loading the whole
 * catalogue eagerly would be two dozen renders every time this tab is opened, on a phone, for
 * cards mostly below the fold. Each card asks for its own picture as it scrolls into view, once.
 *
 * The JSON dumps this replaced were exact and unreadable: `styleSpec を表示` told you the preset
 * set `metal` and `glows` without telling you what that looks like, which is the only question
 * anyone opens this screen with. */
let _hpPreviewObserver = null;
const _hpPreviewDone = new Set();

function _observeHeroPreviews() {
  _hpPreviewObserver?.disconnect();
  _hpPreviewDone.clear();
  _hpPreviewObserver = new IntersectionObserver((entries) => {
    for (const e of entries) {
      if (!e.isIntersecting) continue;
      _hpPreviewObserver.unobserve(e.target);
      const id = e.target.dataset.presetId;
      if (id && !_hpPreviewDone.has(id)) { _hpPreviewDone.add(id); _loadHeroPreviewInto(id); }
    }
  }, { rootMargin: '250px' });
  document.querySelectorAll('#hero-presets-list .hp-shot-grid').forEach((el) => _hpPreviewObserver.observe(el));
}

/* The four conditions every style is shown under.
 *
 * 長さ is the question a single sample cannot answer — a face that reads beautifully on 「完全版」
 * may fall apart over three wrapped lines — and 揃え is the other, because a treatment tuned for a
 * centred block often loses its balance pushed to one edge.
 *
 * The ground is the same for all four on purpose. These compare *styles against each other*, and
 * varying the background as well would mean no two panels on the screen differed by one thing. */
/* The 見本の地 switch is gone, and what it was for went with it.
 *
 * It existed because クロム・インパクト and ゴールド立体 were built to catch light on a darkened
 * picture and washed out on the 白地 the panels were hardcoded to. Those presets — and the whole
 * metal/gradient family — have since been retired from the catalogue, because their colours were
 * hand-picked ramps unrelated to anything else in the style. Nothing left in the catalogue needs a
 * particular ground to be judged.
 *
 * And a ground was never a property of a style anyway: a 文字スタイル preset describes the
 * lettering, the background comes from 画風, and `tests/unit/hero-preset-ground.test.js`
 * pins that a preset carries no ground at all. The switch was offering a choice about the
 * *preview*, in a row of controls that otherwise describe the style — which reads as though the
 * style had a background to choose.
 *
 * Fixed at the photograph, which is the case almost every style is drawn for. */
const HP_PREVIEW_GROUND = 'photo_scrim';

/* Which lettering, rather than which background — the filter this screen actually needed.
 *
 * Thirteen styles across six faces, on a phone, is a scroll. The face is the first thing anyone
 * narrows by ("I want the mincho one"), and it is already on every card as a chip. Derived from the
 * presets in hand rather than from a fixed list, so a face that no style uses is not offered and a
 * face added later appears without touching this. */
let _hpFaceFilter = '';

function _hpSetFaceFilter(face) {
  _hpFaceFilter = _hpFaceFilter === face ? '' : face;
  _renderHeroPresets();   // re-render clears the cached panels, then the observer redraws them
}

// Wiki folders are stored as English keys; the operator reads Japanese.
const _WIKI_CAT_JA = { finance: 'コスト・財務', news: 'ニュース', report: 'レポート', note_article: 'note記事', general: 'その他' };

function _hpFaceBar(presets) {
  const faces = [...new Set(presets.map((p) => p.styleSpec?.face).filter(Boolean))];
  if (faces.length < 2) return '';
  const btn = (id, label, on) => `<button class="cat-quick${on ? ' is-on' : ''}"
      data-face="${esc(id)}" onclick="_hpSetFaceFilter('${esc(id)}')">${esc(label)}</button>`;
  return `<div id="hp-face-switch" class="hp-ground-switch" role="group" aria-label="書体で絞り込む">
    <span class="hp-ground-lbl">書体</span>
    ${btn('', 'すべて', !_hpFaceFilter)}
    ${faces.map((f) => btn(f, _HP_FACE[f] ?? f, _hpFaceFilter === f)).join('')}
  </div>`;
}

const _HP_VARIANTS = [
  { key: 'short', align: 'center', label: '短文・中央' },
  { key: 'short', align: 'left', label: '短文・左' },
  { key: 'long', align: 'center', label: '長文・中央' },
  { key: 'long', align: 'left', label: '長文・左' },
];

async function _loadHeroPreviewInto(id) {
  const p = _heroPresets.find((x) => x.id === id);
  const grid = document.querySelector(`#hero-presets-list .hp-shot-grid[data-preset-id="${CSS.escape(id)}"]`);
  if (!p || !grid) return;
  if (p.styleSpec?.engine === 'satori') { await _loadSatoriPreviewInto(p, grid); return; }
  const v = _hpNormalizeVariants(p.exampleLines);

  /* In sequence, not in parallel. Each panel is a server-side render, and four cards coming into
     view at once would otherwise open sixteen connections from a phone — the renders are cheap
     individually and the queue is what keeps them that way. */
  for (const [i, variant] of _HP_VARIANTS.entries()) {
    const host = grid.querySelector(`.hp-shot[data-variant="${i}"] .hp-shot-img`);
    if (!host) continue;
    /* Indents are dropped for the comparison.
       Each authored line carries its own `indent`, applied *after* alignment (hero-title.js:1208:
       `x = originX(lineW) + indent * size`). A style whose big line is stepped 0.2em in therefore
       lands in nearly the same place whether the block was centred or flushed left, which is why
       both columns looked identical. Zeroing them leaves alignment as the only thing moving, which
       is the one question these four panels exist to answer. */
    const raw = (v[variant.key]?.length ? v[variant.key] : v.standard) ?? [];
    const lines = raw.map((l) => ({ ...l, indent: 0 }));
    /* Which phrase carries the claim, so the highlight is actually drawn.
       The sample lines are plain {text, scale} with no `emph` runs, and with no emphasis supplied
       the mask comes out entirely false (hero-title.js: emphasisMask over an empty list) — so every
       style previewed as flat type and `highlight` / `emphasisScale`, the part most worth judging,
       was the one part the picture could not show. The biggest line is the claim by construction:
       that is what the scale on these samples means. */
    const lead = raw.reduce((best, l) => ((l?.scale ?? 1) > (best?.scale ?? 0) ? l : best), null);
    const emphasis = lead?.text ? [lead.text] : [];
    const attempt = async () => {
      try {
        const res = await fetch(apiUrl('/api/hero-presets/preview'), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', ..._authHeaders() },
          body: JSON.stringify({
            templateId: HP_PREVIEW_GROUND,
            /* The alignment under test wins over whatever the style itself sets, and the text zone is
               opened to full width for all four.
               Overriding align alone was not enough: news-banner confines the type to the left 56%
               (textZone/zoneWidth), so 「中央」 meant centred *inside that column* — the heading was a
               lie — and a long headline authored for full width was clipped off at the left edge.
               The zone is still visible on the card as a chip (左56%); what these four panels answer
               is whether the lettering survives length and alignment, which is a question about the
               type. */
            styleSpec: { ...(p.styleSpec || {}), align: variant.align, textZone: 'full', zoneWidth: undefined },
            /* Half-size, which is a quarter of the pixels to decode.
               The frame is rendered at 1280×670 and these panels are a few hundred CSS pixels wide on
               a phone; asking for the full frame meant the device downloaded and decoded roughly sixty
               megapixels to fill a screen that can show a fraction of one, and it ran hot doing it.
               The renderer lays the type out against the real frame either way and downscales after,
               so the composition previewed is unchanged. */
            width: 640,
            lines,
            emphasis,
            badge: p.exampleBadge || undefined,
            article: p.name || 'サンプル見出し',
          }),
        });
        if (!res.ok) throw new Error(`Error ${res.status}`);
        const url = URL.createObjectURL(await res.blob());
        const alt = `${p.name} の見本（${variant.label}）`;
        host.innerHTML = `<img src="${url}" alt="${esc(alt)}" loading="lazy"
          onclick="_openLightbox('${url}','${esc(alt)}')">`;
        return true;
      } catch {
        return false;
      }
  };

  /* One retry before giving up, because 描けません has meant two different things.
   *
   * It is drawn for *any* failure — a 500, a 404, a dropped connection — and the ones that show up
   * here now are not the renderer refusing. Every panel in the catalogue renders when asked for on
   * its own; what fails is the occasional request in a burst, and a burst is what this screen
   * produces: four panels per card, several cards crossing into view at once, against an instance
   * that may be cold. A single lost request left a permanent 描けません on a panel that would have
   * drawn perfectly a second later.
   *
   * Once, and only once. A panel that genuinely cannot be drawn should say so rather than hammering
   * the API, and the retry exists to absorb a hiccup rather than to paper over a broken preset. */
  const ok = await attempt();
  if (!ok) {
    await new Promise((r) => setTimeout(r, 600));
    if (!(await attempt())) {
      host.innerHTML = '<div class="hp-card-shot-fail">描けません</div>';
    }
  }
  }
}

/* The HTML/CSS styles are judged on a real photograph, centre and side — the two compositions a
 * category's samples come in — because their devices (frosted cards, halos, blur behind the lines)
 * only mean something over a picture. The photos are the bare samples of a category that pins the
 * style, else of the category the style was designed on (`sampleCategory`); re-lettering them is
 * free. Categories are fetched here when this tab is opened first. */
async function _ensureCategoriesForPreview() {
  if (CATEGORIES.length) return CATEGORIES;
  const res = await fetch(apiUrl('/api/article-categories'), { headers: _authHeaders() }).catch(() => null);
  const data = res?.ok ? await res.json().catch(() => null) : null;
  if (Array.isArray(data?.categories) && !CATEGORIES.length) CATEGORIES = data.categories;
  return CATEGORIES;
}

/* At most two live renders at a time. Every style card asked for two at once — 38 requests for
   19 styles — and the slow ones timed out into 「描けません」. */
let _previewSlots = 2;
const _previewWaiters = [];
async function _withPreviewSlot(fn) {
  if (_previewSlots <= 0) await new Promise((r) => _previewWaiters.push(r));
  _previewSlots -= 1;
  try { return await fn(); } finally { _previewSlots += 1; _previewWaiters.shift()?.(); }
}

async function _loadSatoriPreviewInto(p, grid) {
  const cats = await _ensureCategoriesForPreview();
  /* A style a magazine is pinned to already has its real 中央/サイド samples stored on that
     magazine — show those instead of rendering a stand-in. They appear at once; anything else is
     drawn live, two at a time page-wide (_withPreviewSlot), so it lands later. A magazine can hold
     only one of the two (サイド is drawn after 中央 and can fail); the missing one is drawn live
     below rather than left blank, which is what it used to do. */
  const pinnedTo = cats.find((c) => c.visual?.heroPreset === p.id && c.visual?.samples?.center?.url);
  const stored = new Set();
  if (pinnedTo) {
    for (const [i, pattern] of ['center', 'side'].entries()) {
      const host = grid.querySelector(`.hp-shot[data-variant="${i}"] .hp-shot-img`);
      const url = pinnedTo.visual.samples?.[pattern]?.url;
      if (!host || !url) continue;
      const alt = `${p.name}（${pinnedTo.name}・${pattern === 'center' ? '中央' : 'サイド'}）`;
      host.innerHTML = `<img src="${esc(url)}" alt="${esc(alt)}" loading="lazy" onclick="_openLightbox('${esc(url)}','${esc(alt)}')">`;
      stored.add(pattern);
    }
    if (stored.size === 2) return;
  }
  /* Otherwise the style's own kept sample (server: previewSamples), drawn once and reused until the
     style is edited or deleted — a template does not need a fresh picture on every visit. */
  for (const [i, pattern] of ['center', 'side'].entries()) {
    const url = !stored.has(pattern) && p.previewSamples?.[pattern]?.url;
    const host = grid.querySelector(`.hp-shot[data-variant="${i}"] .hp-shot-img`);
    if (!host || !url) continue;
    const alt = `${p.name} の見本（${pattern === 'center' ? '中央' : 'サイド'}）`;
    host.innerHTML = `<img src="${esc(url)}" alt="${esc(alt)}" loading="lazy" onclick="_openLightbox('${esc(url)}','${esc(alt)}')">`;
    stored.add(pattern);
  }
  if (stored.size === 2) return;
  const withPhotos = (c) => c?.visual?.samples?.center?.photoUrl || c?.visual?.samples?.side?.photoUrl;
  const cat = cats.find((c) => c.visual?.heroPreset === p.id && withPhotos(c))
    || cats.find((c) => c.id === p.sampleCategory);
  const lines = _hpNormalizeVariants(p.exampleLines).standard;
  for (const [i, pattern] of ['center', 'side'].entries()) {
    const host = grid.querySelector(`.hp-shot[data-variant="${i}"] .hp-shot-img`);
    if (!host || stored.has(pattern)) continue;
    const photoUrl = cat?.visual?.samples?.[pattern]?.photoUrl || undefined;
    // The side photo was drawn with its empty half on one side; the lab picked it the same way.
    const zone = pattern === 'side' ? ((cat?.id || '').length % 2 === 0 ? 'left' : 'right') : 'full';
    const draw = () => fetch(apiUrl('/api/hero-presets/preview'), {
      method: 'POST', headers: { 'Content-Type': 'application/json', ..._authHeaders() },
      body: JSON.stringify({
        presetId: p.id, templateId: 'photo_scrim', styleSpec: { ...(p.styleSpec || {}), textZone: zone },
        photoUrl, lines, emphasis: [], width: 640, article: p.name, keep: pattern,
      }),
    }).catch(() => null);
    let res = await _withPreviewSlot(draw);
    if (!res?.ok) { await new Promise((r) => setTimeout(r, 1200)); res = await _withPreviewSlot(draw); }
    if (!res?.ok) { host.innerHTML = '<div class="hp-card-shot-fail">描けません</div>'; continue; }
    const url = URL.createObjectURL(await res.blob());
    const alt = `${p.name} の見本（${pattern === 'center' ? '中央' : 'サイド'}）`;
    host.innerHTML = `<img src="${url}" alt="${esc(alt)}" loading="lazy" onclick="_openLightbox('${url}','${esc(alt)}')">`;
  }
}

/* ── 文字スタイル detail ─────────────────────────────────────────────────────────
 * The same sheet as a magazine's: the real 中央/サイド pictures on top, then only what a hand does
 * well — name, emphasis colour, palette, size, spacing, position, and the glass or outline strength
 * when the style has one. Everything else (every styleSpec key, JSON) stays behind ⋯ 詳細設定.
 * Edits redraw both pictures (debounced) and are saved together with 保存.
 */
let _ss = null; // { id, name, spec, lines: 'short'|'long' }
const _ssClone = (o) => JSON.parse(JSON.stringify(o ?? {}));
function openStyleSheet(id) {
  const p = _heroPresets.find((x) => x.id === id);
  if (!p) return;
  _ss = { id, name: p.name || id, spec: _ssClone(p.styleSpec), lines: 'short' };
  document.getElementById('detail-content').innerHTML = _styleSheetHtml(p);
  document.getElementById('detail-panel')?.classList.add('panel-wide');
  document.getElementById('detail-overlay').classList.add('open');
  _ensurePalettes().then(() => { _ssRenderPalettes(); _ssRenderEmph(); });
  _ssDraw();
}
const _ssAlpha = (c) => { const m = String(c || '').match(/rgba\([^)]*,\s*([\d.]+)\)/i); return m ? Number(m[1]) : 1; };
const _ssSetAlpha = (c, a) => String(c || 'rgba(255,255,255,0.5)').replace(/rgba\(([^,]+),([^,]+),([^,]+),\s*[\d.]+\)/i, `rgba($1,$2,$3,${a})`);
function _styleSheetHtml(p) {
  const s = _ss.spec;
  const key = `hp:${p.id}`;
  const slider = (id, label, min, max, step, val, fmt) => `<div class="cat-row"><span>${label} <b id="${id}-v">${fmt(val)}</b></span>
    <input type="range" class="cat-range" id="${id}" min="${min}" max="${max}" step="${step}" value="${val}"
      oninput="_ssSlide('${id}',this.value)"></div>`;
  const outer = Array.isArray(s.strokes) && s.strokes.length ? s.strokes[s.strokes.length - 1] : null;
  return `
    <div class="p-header cat-head">
      <div style="flex:1;min-width:0">
        <div class="p-title">${esc(p.name)}</div>
        <div class="p-sub">${esc(_styleAttrs(p.styleSpec).join('・'))}</div>
      </div>
      <button class="act-more is-inline" aria-label="その他の操作" onclick="_openCardSheet('${esc(key)}')">⋯</button>
    </div>
    <div class="cat-sample-pair" id="ss-shots">
      ${['中央', 'サイド'].map((l, i) => `<figure><div class="ss-shot" data-i="${i}"><span class="cat-hint">描いています…</span></div><figcaption>${l}</figcaption></figure>`).join('')}
    </div>
    <div class="cat-row" style="margin-top:10px"><span>見出しの長さ <b id="ss-len-v">短い</b></span>
      <input type="range" class="cat-range" min="0" max="2" step="1" value="0" oninput="_ssLen(this.value)">
      <div class="range-ends"><span>短い</span><span>標準</span><span>長い</span></div></div>

    <div class="cat-block">
      <div class="cat-row"><span>名前</span>
        <input type="text" class="cat-in" id="ss-name" maxlength="40" value="${esc(_ss.name)}" oninput="_ss.name=this.value;_ssAutosave()"></div>
      <div class="cat-row"><span>強調の色</span><div class="pick-strip" id="ss-emph"></div></div>
      <div class="cat-row"><span>配色</span><div class="pick-strip" id="ss-pal"></div></div>
      ${slider('ss-size', '大きさ', 80, 200, 5, s.maxSize ?? 130, (v) => `${v}px`)}
      ${slider('ss-track', '字間', -0.08, 0.08, 0.005, s.tracking ?? 0, (v) => (Number(v) < -0.01 ? '詰める' : Number(v) > 0.01 ? '広げる' : '標準'))}
      <div class="cat-row"><span>左右の揃え</span>${_seg('ss-align', _ALIGN_H, s.align ?? '', { on: "_ssSet('align',%v)", hint: false })}</div>
      <div class="cat-row"><span>上下の揃え</span>${_seg('ss-anchor', _ALIGN_V, s.anchor ?? '', { on: "_ssSet('anchor',%v)", hint: false })}</div>
      ${s.panel ? slider('ss-glass', 'ガラスの濃さ', 0.1, 0.9, 0.05, _ssAlpha(s.panel.tint), (v) => `${Math.round(v * 100)}%`) : ''}
      ${outer ? slider('ss-stroke', '縁の太さ', 0.02, 0.16, 0.005, outer.em ?? 0.06, (v) => (v < 0.05 ? '細い' : v > 0.1 ? '太い' : '標準')) : ''}
    </div>
    <div class="cat-hint" id="ss-saved" style="text-align:center;margin-top:12px">変更はその場で保存されます</div>`;
}
// Word-style alignment names, the ones a Japanese user already knows from documents.
const _ALIGN_H = [{ id: '', label: 'おまかせ' }, { id: 'left', label: '左揃え' }, { id: 'center', label: '中央揃え' }, { id: 'right', label: '右揃え' }];
const _ALIGN_V = [{ id: '', label: 'おまかせ' }, { id: 'top', label: '上揃え' }, { id: 'center', label: '上下中央' }, { id: 'bottom', label: '下揃え' }];
function _ssSet(k, v) { if (v === '' || v == null) delete _ss.spec[k]; else _ss.spec[k] = v; _ssDraw(); }
function _ssLen(v) {
  _ss.lines = ['short', 'standard', 'long'][Number(v)] || 'short';
  document.getElementById('ss-len-v').textContent = ['短い', '標準', '長い'][Number(v)];
  _ssDraw(false);
}
function _ssSlide(id, v) {
  const n = Number(v), s = _ss.spec;
  if (id === 'ss-size') s.maxSize = n;
  if (id === 'ss-track') s.tracking = n;
  if (id === 'ss-glass' && s.panel) s.panel.tint = _ssSetAlpha(s.panel.tint, n);
  if (id === 'ss-stroke' && s.strokes?.length) {
    // The outline set keeps its proportions: every stroke scales with the outer one.
    const outer = s.strokes[s.strokes.length - 1], f = n / (outer.em || n);
    s.strokes.forEach((st) => { st.em = Math.round((st.em || n) * f * 1000) / 1000; });
  }
  const lbl = document.getElementById(`${id}-v`);
  if (lbl) lbl.textContent = id === 'ss-size' ? `${n}px` : id === 'ss-glass' ? `${Math.round(n * 100)}%`
    : id === 'ss-track' ? (n < -0.01 ? '詰める' : n > 0.01 ? '広げる' : '標準') : (n < 0.05 ? '細い' : n > 0.1 ? '太い' : '標準');
  _ssDraw();
}
function _ssRenderPalettes() {
  const box = document.getElementById('ss-pal'); if (!box) return;
  const cur = _ss.spec.palette || '';
  const opts = [{ id: '' }, ...(_palettes || [])].sort((x, y) => (y.id === cur) - (x.id === cur));
  box.innerHTML = opts.map((p) => `<button type="button" class="pick-tile${p.id === cur ? ' on' : ''}" onclick="_ssPick('palette','${esc(p.id)}',this)">${_paletteFace(p.id, p.name || '')}</button>`).join('');
}
function _ssRenderEmph() {
  const box = document.getElementById('ss-emph'); if (!box) return;
  const cur = (_ss.spec.highlight?.color || '').toUpperCase();
  const set = new Set([cur, ...(_palettes || []).map((p) => String(p.emphasis || '').toUpperCase()), '#FFD400', '#29E1CB', '#E53935', '#2F6BFF', '#FFFFFF'].filter(Boolean));
  const hsl = (hex) => {
    const m = hex.match(/^#?([0-9a-f]{6})$/i); if (!m) return [999, 0, 0];
    const [r, g, b] = [0, 2, 4].map((i) => parseInt(m[1].slice(i, i + 2), 16) / 255);
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn, l = (mx + mn) / 2;
    if (d < 0.08) return [999, 0, l]; // greys and white after the colours
    const h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
    return [(h * 60 + 360) % 360, d, l];
  };
  const sorted = [...set].sort((x, y) => { const [h1, , l1] = hsl(x), [h2, , l2] = hsl(y); return h1 - h2 || l1 - l2; });
  box.innerHTML = sorted.map((c) => `<button type="button" class="ss-dot${c === cur ? ' on' : ''}" style="--c:${esc(c)}" aria-label="${esc(c)}" onclick="_ssPick('emph','${esc(c)}',this)"></button>`).join('');
}
function _ssPick(kind, v, btn) {
  btn.parentElement.querySelectorAll('.on').forEach((x) => x.classList.remove('on'));
  btn.classList.add('on');
  if (kind === 'palette') { if (v) _ss.spec.palette = v; else delete _ss.spec.palette; }
  if (kind === 'emph') _ss.spec.highlight = { ...(_ss.spec.highlight || {}), color: v };
  _ssDraw();
}
let _ssTimer = 0, _ssRun = 0;
function _ssDraw(save = true) {
  if (save) _ssAutosave();
  clearTimeout(_ssTimer);
  _ssTimer = setTimeout(async () => {
    const run = ++_ssRun;
    const p = _heroPresets.find((x) => x.id === _ss.id); if (!p) return;
    const cats = await _ensureCategoriesForPreview();
    const withPhotos = (c) => c?.visual?.samples?.center?.photoUrl || c?.visual?.samples?.side?.photoUrl;
    const cat = cats.find((c) => c.visual?.heroPreset === p.id && withPhotos(c)) || cats.find((c) => c.id === p.sampleCategory) || cats.find(withPhotos);
    const lines = _hpNormalizeVariants(p.exampleLines)[_ss.lines] || _hpNormalizeVariants(p.exampleLines).standard;
    for (const [i, pattern] of ['center', 'side'].entries()) {
      const host = document.querySelector(`#ss-shots .ss-shot[data-i="${i}"]`);
      if (!host) continue;
      const zone = pattern === 'side' ? ((cat?.id || '').length % 2 === 0 ? 'left' : 'right') : 'full';
      // Straight to the server, not behind the list's preview queue (the list may hold twenty).
      const body = JSON.stringify({ presetId: p.id, templateId: 'photo_scrim', styleSpec: { ..._ss.spec, textZone: zone },
        photoUrl: cat?.visual?.samples?.[pattern]?.photoUrl || undefined, lines, emphasis: [], width: 640, article: _ss.name,
        meta: { series: cat?.visual?.eyebrow || cat?.name || '' } });
      let res = null;
      for (let t = 0; t < 3 && !res?.ok; t++) {
        if (t) await new Promise((r) => setTimeout(r, 1200 * t));
        if (run !== _ssRun) return;
        res = await fetch(apiUrl('/api/hero-presets/preview'), { method: 'POST',
          headers: { 'Content-Type': 'application/json', ..._authHeaders() }, body }).catch(() => null);
      }
      if (run !== _ssRun) return;
      if (!res?.ok) { host.innerHTML = '<span class="cat-hint">描けませんでした</span>'; continue; }
      const url = URL.createObjectURL(await res.blob());
      host.innerHTML = `<img src="${url}" alt="" onclick="_openLightbox('${url}','')">`;
    }
  }, 500);
}
// Every change saves itself (debounced); there is no 保存 button.
let _ssSaveT = 0;
function _ssAutosave() {
  clearTimeout(_ssSaveT);
  const el = document.getElementById('ss-saved'); if (el) el.textContent = '保存中…';
  _ssSaveT = setTimeout(async () => {
    const res = await fetch(apiUrl(`/api/hero-presets/${_ss.id}`), {
      method: 'PATCH', headers: { 'Content-Type': 'application/json', ..._authHeaders() },
      body: JSON.stringify({ name: _ss.name.trim() || _ss.id, styleSpec: _ss.spec }),
    }).catch(() => null);
    const e2 = document.getElementById('ss-saved');
    if (!res?.ok) { const e = await res?.json().catch(() => ({})); showToast(e?.error || '保存できませんでした', 'error'); if (e2) e2.textContent = '保存できませんでした'; return; }
    const i = _heroPresets.findIndex((x) => x.id === _ss.id);
    if (i >= 0) _heroPresets[i] = { ..._heroPresets[i], name: _ss.name, styleSpec: _ssClone(_ss.spec) };
    if (e2) e2.textContent = '保存しました';
  }, 900);
}

/* Start a new style from an existing one — the usual way a catalogue grows, since most new styles
   are a variation (another colour, another face) on one that already works. Saved as a new id. */
function _duplicateHeroPreset(id) {
  const p = _heroPresets.find((x) => x.id === id);
  if (!p) return;
  _showNewPresetForm();
  document.getElementById('hp-editor-title').textContent = `「${p.name}」を複製`;
  let copyId = `${id}-copy`;
  for (let n = 2; _heroPresets.some((x) => x.id === copyId); n++) copyId = `${id}-copy${n}`;
  document.getElementById('hp-id').value = copyId;
  document.getElementById('hp-name').value = `${p.name}（コピー）`;
  document.getElementById('hp-mood').value = (p.mood || []).join(', ');
  document.getElementById('hp-description').value = p.description || '';
  document.getElementById('hp-style-spec').value = JSON.stringify(p.styleSpec || {}, null, 2);
  _hpVariants = _hpNormalizeVariants(JSON.parse(JSON.stringify(p.exampleLines || {})));
  _hpVariant = 'standard';
  document.getElementById('hp-example-lines').value = JSON.stringify(_hpVariants.standard, null, 2);
  document.getElementById('hp-example-badge').value = p.exampleBadge ? JSON.stringify(p.exampleBadge, null, 2) : '';
  _syncHpSummaries();
  _renderSampleTabs();
  _loadStyleVocab().then(() => { _renderStyleForm(); _renderLineForm(); });
  _refreshPreview();
}

/* What the agent may choose from, and on whose authority.
 *
 * `enabled: false` was documented as the way to withdraw a preset but was never in the API's PATCH
 * allow-list, so the off-switch existed only in the readers. With that fixed this is where it gets
 * thrown. The approval badge distinguishes a preset somebody actually agreed to from one that
 * merely shipped as a default — a difference the catalogue previously could not express, which is
 * how a travel/documentary treatment came to be described in the agent's prompt as a combination
 * 「運用者が実際に見て採用した」. */
function _presetApproval(p) {
  const a = p.approval;
  if (a?.status === 'rejected') return { label: '却下' };
  if (a?.status === 'pending')  return { label: '承認待ち' };
  if (a?.status === 'approved') return { label: '承認済' };
  // No ledger entry — grandfathered. Named for what it is rather than shown as approved.
  return { label: p.isSystem ? '既定' : '手動追加' };
}

/* A generic full-size image viewer, built once and reused — the preview thumbnails across both the
   preset cards and the recipe cards are deliberately small (a grid of them is the point), so seeing
   one at real size needs a way out of the grid that doesn't navigate anywhere. */
function _openLightbox(url, alt = '') {
  let ov = document.getElementById('img-lightbox');
  if (!ov) {
    ov = document.createElement('div');
    ov.id = 'img-lightbox';
    ov.className = 'lightbox-ov';
    ov.onclick = (e) => { if (e.target === ov) _closeLightbox(); };
    ov.innerHTML = '<img id="img-lightbox-img" alt=""><button class="lightbox-close" onclick="_closeLightbox()" aria-label="閉じる">×</button>';
    document.body.appendChild(ov);
  }
  document.getElementById('img-lightbox-img').src = url;
  document.getElementById('img-lightbox-img').alt = alt;
  ov.classList.add('open');
}
function _closeLightbox() { document.getElementById('img-lightbox')?.classList.remove('open'); }
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') _closeLightbox(); });

/* The style, said in words, for the cases the picture cannot carry.
 *
 * A thumbnail shows what a treatment looks like; it does not show *why* two of them differ, and
 * this catalogue has pairs that are a stroke width apart. These name the decisions rather than
 * dumping the spec — the JSON dump this replaced told you the preset set `metal` and `glows`
 * without telling you anything you could act on. */
const _HP_FACE = { sans: 'サンズ', black: '極太', kaku: '角ゴ', maru: '丸ゴ', mplus: 'M+', mincho: '明朝', pop: 'ポップ',
  dela: 'デラ極太', decol: '装飾明朝', opti: 'オプティ明朝', hand: '手書き' };

/* ── Automatic names: short nickname ＋ what it actually is ──────────────────────
 * Hand-given names drift: 「ナイト・レポート（透け）」 says how it differs from one sibling and
 * nothing once a third appears. The attribute half is derived from the spec, so two styles that
 * read the same here really are the same, and a new variant names itself. The nickname is the
 * human part (the stored name minus any parenthetical); ①② separates exact twins.
 */
function _colorName(c) {
  const m = String(c || '').match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i);
  let r, g, b;
  if (m) {
    const h = m[1].length === 3 ? m[1].replace(/./g, (x) => x + x) : m[1];
    [r, g, b] = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16));
  } else {
    const q = String(c || '').match(/rgba?\(([^)]+)\)/i);
    if (!q) return '';
    [r, g, b] = q[1].split(',').map((x) => parseFloat(x));
  }
  const max = Math.max(r, g, b) / 255, min = Math.min(r, g, b) / 255, l = (max + min) / 2, d = max - min;
  if (d < 0.12) return l > 0.85 ? '白' : l < 0.18 ? '黒' : '灰';
  let h = max === r / 255 ? ((g - b) / 255 / d) % 6 : max === g / 255 ? (b - r) / 255 / d + 2 : (r - g) / 255 / d + 4;
  h = (h * 60 + 360) % 360;
  const dark = l < 0.32;
  if (h < 15 || h >= 340) return dark ? '深紅' : '赤';
  if (h < 40) return dark ? '茶' : '橙';
  if (h < 62) return dark ? 'オリーブ' : '黄';
  if (h < 150) return dark ? '深緑' : '緑';
  if (h < 185) return 'ミント';
  if (h < 205) return '水色';
  if (h < 250) return dark ? '紺' : '青';
  if (h < 290) return '紫';
  return '桃';
}
const _alphaOf = (c) => { const q = String(c || '').match(/rgba\([^)]*,\s*([\d.]+)\)/i); return q ? Number(q[1]) : 1; };
const _nickname = (name, id) => String(name || id || '').replace(/[（(][^）)]*[）)]\s*$/, '').trim();

function _styleAttrs(s = {}) {
  const out = [];
  if (s.face) out.push(_HP_FACE[s.face] ?? s.face);
  if (s.panel) {
    const tint = s.panel.tint, a = _alphaOf(tint), col = _colorName(tint);
    const light = col === '白' || col === '灰';
    out.push(`${light ? '白' : '暗い'}ガラス${a < (light ? 0.6 : 0.4) ? '薄め' : ''}`);
  }
  const strokes = s.strokes ?? (s.stroke ? [s.stroke] : []);
  if (strokes.length > 1) out.push('二重縁');
  else if (strokes.length) out.push(`${_colorName(strokes[0]?.color)}縁`);
  if (s.extrude) out.push('立体');
  if (s.glow || s.glows) out.push('発光');
  if (s.seriesBand) out.push('連載帯');
  if (s.typography?.eyebrow?.tag?.split) out.push('誌名タグ');
  const hl = s.highlight;
  if (hl?.color) out.push(`${_colorName(hl.color)}${hl.strokes?.length ? '袋文字' : '強調'}`);
  else if (s.metal) out.push('メタル');
  return out;
}

const _RECIPE_WORDS = [
  [/photo|documentary|realis/i, '実写風'], [/illustrat|drawing/i, 'イラスト'], [/watercolou?r/i, '水彩'],
  [/isometric|diorama|miniature|bento/i, '箱庭'], [/\b3d\b|render|clay/i, '立体'], [/collage/i, 'コラージュ'],
  [/film|cinematic|35mm/i, '映画調'], [/neon/i, 'ネオン'], [/anime|manga/i, 'アニメ'], [/paper.?cut|papercraft/i, '切り絵'],
  [/ink|sumi/i, '墨'], [/minimal|flat/i, 'ミニマル'], [/vintage|retro/i, 'レトロ'], [/night|dark/i, '夜'],
];
function _recipeAttrs(r = {}) {
  const text = [r.spec?.style, r.spec?.mood, r.spec?.lighting, ...(r.keywords || [])].filter(Boolean).join(' ');
  const words = [];
  for (const [re, w] of _RECIPE_WORDS) if (re.test(text) && !words.includes(w)) words.push(w);
  // The source is the chip beside it; the name line is what the pictures look like.
  return words.slice(0, 4);
}
const _IP_SOURCE_SHORT = { ai: 'AI生成', web: 'Web写真', web_then_stylise: 'Web写真加工' };

/* Same nickname and same attributes → number them in list order, so the two never look alike. */
function _autoNames(list, attrsOf) {
  const full = list.map((x) => `${_nickname(x.name, x.id)}｜${attrsOf(x).join('・')}`);
  const seen = {}, total = {};
  full.forEach((f) => { total[f] = (total[f] || 0) + 1; });
  return Object.fromEntries(list.map((x, i) => {
    const f = full[i];
    const n = total[f] > 1 ? '①②③④⑤⑥⑦⑧⑨'[(seen[f] = (seen[f] || 0) + 1) - 1] || '' : '';
    return [x.id, { nick: _nickname(x.name, x.id) + n, attrs: attrsOf(x) }];
  }));
}

function _hpTypoChips(s = {}) {
  const chip = (t, title) => `<span class="cat-chip"${title ? ` title="${esc(title)}"` : ''}>${esc(t)}</span>`;
  const out = [];
  if (s.face) out.push(chip(_HP_FACE[s.face] ?? s.face, '書体'));
  const strokes = s.strokes ?? (s.stroke ? [s.stroke] : []);
  if (strokes.length) out.push(chip(strokes.length > 1 ? `二重縁` : '縁取り', strokes.map((x) => x?.color).join(' / ')));
  else if (s.strokeMode === 'auto') out.push(chip('縁自動', '背景に応じて縁を付ける'));
  if (s.metal) out.push(chip('メタル', typeof s.metal === 'string' ? s.metal : '金属質感'));
  if (s.gradient || s.gradients) out.push(chip('グラデ', '文字にグラデーション'));
  if (s.extrude) out.push(chip('立体', '押し出し'));
  if (s.bevel) out.push(chip('面取り'));
  if (s.glow || s.glows || s.innerGlow) out.push(chip('光'));
  if (s.band) out.push(chip('帯', '文字の下に帯を敷く'));
  if (s.emphasisScale) out.push(chip(`強調${s.emphasisScale}倍`, '強調句だけ大きくする'));
  /* The combination, not a lone hex.
   *
   * This printed `#171716` under the tooltip 「文字色を固定しています。地によっては読めなくなります」,
   * which is now two things wrong at once. A style's colours are a *named* combination — 黒字・白フチ・藍
   * answers "what colour is this" and a hex does not — and the warning describes pinning as a hazard,
   * which was true when it was the exception and is false now that every style pins deliberately and
   * hero-title.js alters the photograph when a fill cannot survive the frame. The card was warning
   * the operator about the system's own design.
   *
   * `styleSpec.text` can still be set outright, and that *is* worth flagging: it is a colour stated
   * outside any combination, which is the state palettes exist to end. */
  const pal = s.palette ? (_hpVocab?.palettes || CAT_META?.palettes || []).find((q) => q.id === s.palette) : null;
  if (pal) {
    out.push(`<span class="cat-chip cat-pal" title="配色「${esc(pal.name)}」— 塗り ${esc(pal.fill)} / 縁 ${esc(pal.stroke)} / 強調 ${esc(pal.emphasis)}"
      ><i style="background:${esc(pal.fill)}"></i><i style="background:${esc(pal.stroke)}"></i><i style="background:${esc(pal.emphasis)}"></i>${esc(pal.name)}</span>`);
  } else if (s.palette) {
    out.push(chip(`配色 ${s.palette}`, 'カタログに無い配色idです'));
  }
  const ink = s.inkOverride ?? s.text;
  if (ink) {
    out.push(`<span class="cat-chip hp-ink" title="配色ではなく単独で指定された文字色です"><i style="background:${esc(ink)}"></i>${esc(ink)}</span>`);
  } else if (!pal) {
    out.push(chip('配色なし', '色を選んでいない状態。地のテンプレート任せになります'));
  }
  return out.join('');
}

/* Layout, as the five axes a style may differ on. Anything not shown is the default: 中央・全面.
   Printed only when a style actually departs from that, so the common case stays quiet. */
function _hpLayoutChips(s = {}) {
  const out = [];
  if (s.align === 'left') out.push('左寄せ');
  if (s.anchor && s.anchor !== 'center') out.push(s.anchor === 'top' ? '上' : '下');
  if (s.textZone === 'left') out.push(`左${s.zoneWidth ? Math.round(s.zoneWidth * 100) + '%' : '半分'}`);
  if (s.tilt) out.push(`傾き${s.tilt}°`);
  if (s.preferLines) out.push(`${s.preferLines}段`);
  if (!out.length) return '';
  return `<div class="hp-card-chips hp-layout" title="組み方（既定は中央・全面）">${
    out.map((t) => `<span class="cat-chip">${esc(t)}</span>`).join('')}</div>`;
}

/* ── Scroll label ─────────────────────────────────────────────────────────────
 * The common pattern (Photos, Contacts): while a long list is scrolled natively, one small label
 * rides beside the scrollbar's thumb naming the item you are on, and fades when scrolling stops.
 * No menu, no taps — the native scrollbar does the work; this only says where you are.
 */
const _SCROLL_INDEX = [
  ['#page-articles .acard[data-id]', (el) => el.querySelector('.acard-name')?.textContent],
  ['#hero-presets-list .hp-card', (el) => el.querySelector('.hp-card-name')?.title || el.querySelector('.hp-card-name')?.textContent],
  ['#image-prompts-list .hp-card', (el) => el.querySelector('.hp-card-name')?.textContent],
];
(() => {
  let tag = null, hideT = 0, raf = 0;
  const current = () => {
    for (const [sel, name] of _SCROLL_INDEX) {
      const els = [...document.querySelectorAll(sel)].filter((el) => el.offsetParent !== null);
      if (els.length < 6) continue;
      const mid = window.innerHeight * 0.35;
      let ci = 0;
      els.forEach((el, i) => { if (el.getBoundingClientRect().top <= mid) ci = i; });
      // One before, the item you are on, and the next few — each further from the current one smaller.
      return els.slice(Math.max(0, ci - 1), ci + 4).map((el, i, arr) => ({
        n: (name(el) || '').trim(), d: (el === els[ci]) ? 0 : (els.indexOf(el) < ci ? -1 : els.indexOf(el) - ci) }));
    }
    return [];
  };
  const show = (sc) => {
    const names = current();
    if (!names.length) { tag?.classList.remove('show'); return; }
    if (!tag) { tag = document.createElement('div'); tag.id = 'scroll-label'; tag.setAttribute('aria-hidden', 'true'); document.body.appendChild(tag); }
    tag.innerHTML = names.map(({ n, d }) => `<span class="d${d < 0 ? 'p' : d}">${esc(n)}</span>`).join('');
    // Follow the thumb: same fraction of the scroller's visible height as the scroll position.
    const box = sc === document || !sc.getBoundingClientRect ? { top: 0, height: window.innerHeight } : sc.getBoundingClientRect();
    const el = sc === document ? document.scrollingElement : sc;
    const frac = el.scrollTop / Math.max(1, el.scrollHeight - el.clientHeight);
    const y = box.top + 24 + frac * Math.max(0, box.height - 72);
    tag.style.top = `${Math.min(window.innerHeight - 120, Math.max(80, y))}px`;
    tag.classList.add('show');
    clearTimeout(hideT); hideT = setTimeout(() => tag.classList.remove('show'), 900);
  };
  // Capture phase: the page scrolls inside .page-area, not the window, and scroll does not bubble.
  document.addEventListener('scroll', (e) => {
    if (e.target?.closest?.('.seg,.pick-strip,.cat-gal-grid,.tab-bar,#detail-panel,#hero-preset-editor')) return;
    // A modal or sheet on top: the list behind it is not what is being scrolled.
    if (document.querySelector('.lightbox-ov.open,.overlay.open,.mob-more-sheet.open,.act-sheet.open')) {
      document.getElementById('scroll-label')?.classList.remove('show');
      return;
    }
    window.cancelAnimationFrame(raf); raf = requestAnimationFrame(() => show(e.target));
  }, { passive: true, capture: true });
})();

/* ── Card actions ──────────────────────────────────────────────────────────────
 * A row of 編集／複製／無効化／削除 under every card read as a form, not a list, and on a phone the
 * four buttons were each a third of a thumb wide. Now a card has one primary action — tapping it —
 * and the rest live in a sheet reached three ways, because each is what some hand expects:
 * ⋯ (visible, desktop), long-press (phone habit), and a full swipe.
 * A swipe carries one command per direction (an item's `swipe: 'left' | 'right'`), never a strip of
 * buttons: the card follows the finger, the command's name shows in the gap, and only a pull past
 * the threshold fires it — then the card springs back and the command asks before it acts
 * (`ask`, or the command's own confirm). A short pull does nothing.
 * Actions are closures kept per card key, so the markup carries no inline handler strings.
 */
const _CARD_ACTS = new Map();
function _actCard(key, { title, primary, items = [] }) {
  _CARD_ACTS.set(key, { title, primary, items });
  const side = (dir) => {
    const it = items.find((x) => x.swipe === dir);
    return it ? `<span class="sw-lbl is-${dir}${it.danger ? ' is-danger' : ''}">${esc(it.short || it.label)}</span>` : '';
  };
  return {
    attrs: `data-acts="${esc(key)}"`,
    more: `<button class="act-more" aria-label="その他の操作" onclick="event.stopPropagation();_openCardSheet('${esc(key)}')">⋯</button>`,
    strip: `<div class="sw-under" aria-hidden="true">${side('left')}${side('right')}</div>`,
  };
}
function _runCardAct(key, i) {
  _closeCardSheet();
  const it = _CARD_ACTS.get(key)?.items?.[i];
  if (it) it.run();
}
function _openCardSheet(key) {
  const acts = _CARD_ACTS.get(key); if (!acts) return;
  let sheet = document.getElementById('act-sheet');
  if (!sheet) {
    sheet = document.createElement('div');
    sheet.id = 'act-sheet'; sheet.className = 'act-sheet';
    sheet.addEventListener('click', (e) => { if (e.target === sheet) _closeCardSheet(); });
    document.body.appendChild(sheet);
  }
  const all = [...(acts.primary ? [{ ...acts.primary, primary: true }] : []), ...acts.items];
  sheet.innerHTML = `<div class="act-sheet-panel" role="menu">
    ${acts.title ? `<div class="act-sheet-title">${esc(acts.title)}</div>` : ''}
    ${all.map((it, i) => `<button class="act-sheet-btn${it.danger ? ' is-danger' : ''}" role="menuitem" data-i="${i}">
      <span>${esc(it.label)}</span>${it.hint ? `<small>${esc(it.hint)}</small>` : ''}</button>`).join('')}
    <button class="act-sheet-btn is-cancel" data-i="-1">閉じる</button>
  </div>`;
  sheet.querySelectorAll('.act-sheet-btn').forEach((b) => b.addEventListener('click', () => {
    const i = Number(b.dataset.i);
    _closeCardSheet();
    if (i >= 0) all[i].run();
  }));
  requestAnimationFrame(() => sheet.classList.add('open'));
}
function _closeCardSheet() { document.getElementById('act-sheet')?.classList.remove('open'); }
(() => {
  // Taps on these do their own thing; the card's primary action must not also fire.
  const OWN = 'button,select,input,textarea,a,label,[onclick]';
  const FIRE = 0.42; // share of the card's width a pull must pass to fire
  let g = null;
  const end = () => { if (g?.timer) clearTimeout(g.timer); g = null; };
  const settle = (card, inner) => {
    inner.style.transition = ''; inner.style.transform = '';
    card.classList.remove('is-swiping', 'sw-go-left', 'sw-go-right', 'is-armed');
  };
  document.addEventListener('pointerdown', (e) => {
    const card = e.target.closest('[data-acts]');
    if (!card || e.button > 0) return;
    const items = _CARD_ACTS.get(card.dataset.acts)?.items || [];
    g = { card, inner: card.querySelector('.sw-card-in'), w: card.offsetWidth || 1, x: e.clientX, y: e.clientY,
      mode: null, own: !!e.target.closest(OWN),
      left: items.find((x) => x.swipe === 'left'), right: items.find((x) => x.swipe === 'right') };
    g.timer = setTimeout(() => {
      if (!g || g.mode) return;
      g.mode = 'press';
      navigator.vibrate?.(10);
      _openCardSheet(card.dataset.acts);
    }, 480);
  }, { passive: true });
  document.addEventListener('pointermove', (e) => {
    if (!g) return;
    const dx = e.clientX - g.x, dy = e.clientY - g.y;
    if (!g.mode && (Math.abs(dx) > 8 || Math.abs(dy) > 8)) {
      clearTimeout(g.timer);
      g.mode = Math.abs(dx) > Math.abs(dy) && (g.left || g.right) ? 'swipe' : 'scroll';
      if (g.mode === 'swipe') { g.inner.style.transition = 'none'; g.card.classList.add('is-swiping'); }
    }
    if (g.mode !== 'swipe') return;
    // A direction with no command does not move at all, so the card never hints at one it lacks.
    const x = Math.max(g.left ? -g.w : 0, Math.min(g.right ? g.w : 0, dx));
    g.inner.style.transform = `translateX(${x}px)`;
    g.card.classList.toggle('sw-go-left', x < 0);
    g.card.classList.toggle('sw-go-right', x > 0);
    const armed = Math.abs(x) > g.w * FIRE;
    if (armed && !g.card.classList.contains('is-armed')) navigator.vibrate?.(8);
    g.card.classList.toggle('is-armed', armed);
    g.x0 = x;
  }, { passive: true });
  document.addEventListener('pointerup', () => {
    if (!g) return;
    const { card, inner, mode, own, w, x0 = 0, left, right } = g;
    end();
    if (mode === 'swipe') {
      settle(card, inner);
      const it = Math.abs(x0) > w * FIRE ? (x0 < 0 ? left : right) : null;
      // Let the card spring back before a native confirm() freezes the frame.
      if (it) setTimeout(() => { if (!it.ask || confirm(it.ask)) it.run(); }, 230);
      return;
    }
    if (mode || own) return;
    _CARD_ACTS.get(card.dataset.acts)?.primary?.run();
  });
  document.addEventListener('pointercancel', () => { if (g?.mode === 'swipe') settle(g.card, g.inner); end(); });
  // Long-press on a phone otherwise opens the image callout / text selection on top of the sheet.
  document.addEventListener('contextmenu', (e) => {
    const card = e.target.closest('[data-acts]');
    if (!card) return;
    e.preventDefault();
    if (!document.getElementById('act-sheet')?.classList.contains('open')) _openCardSheet(card.dataset.acts);
  });
})();

/* One main button and 詳細 › (the card's action sheet) — the Dash Glass rule for every card: the
   rest of what used to sit behind the corner ⋯ is still in the sheet, nothing is dropped. */
function _hpCardActs(key, label, run) {
  return `<div class="dg-cat-acts hp-card-acts">
    <button type="button" class="ws-btn is-pri" onclick="event.stopPropagation();${run}">${esc(label)}</button>
    <button type="button" class="ws-more" onclick="event.stopPropagation();_openCardSheet('${esc(key)}')">詳細 ›</button>
  </div>`;
}
function _heroPresetCard(p) {
  const ap = _presetApproval(p);
  const apTitle = p.approval?.decidedBy ? `決定: ${p.approval.decidedBy}` : '承認台帳に記録なし（既存項目として扱われています）';
  // Dash Glass: colour only in the status dot (ws-tag), never in the chip itself.
  const apLabel = `<span class="ws-tag ${p.approval?.status === 'rejected' ? 'is-bad' : 'is-run'}" title="${esc(apTitle)}">${ap.label}</span>`;
  const off = p.enabled === false;
  const offLabel = off ? '<span class="ws-tag">無効</span>' : '';
  /* System presets are deletable once disabled: the seeder recreated any id it could not find, so
     one is retired in place instead — the tombstone stops the seeder and every reader skips it. */
  const acts = _actCard(`hp:${p.id}`, {
    title: p.name,
    primary: { label: '編集', run: () => openStyleSheet(p.id) },
    items: [
      { label: '複製', hint: 'このスタイルを元に新しく作る', run: () => _duplicateHeroPreset(p.id) },
      { label: '詳細設定（JSON）', hint: 'すべての項目を直接編集する（上級者向け）', run: () => _editHeroPreset(p.id) },
      { label: off ? '有効化' : '無効化', swipe: off ? 'right' : 'left', ask: off ? '' : `「${p.name}」を無効にしますか？`, hint: off ? 'エージェントの選択肢に戻す' : '選択肢から外す（削除はしない）', run: () => _toggleHeroPreset(p.id, off) },
      ...(off ? [{ label: '削除', danger: true, swipe: 'left', hint: p.isSystem ? '一覧と選択肢から外れ、次のデプロイでも戻りません' : '使っていたマガジンは自動に戻ります', run: () => _deleteHeroPreset(p.id) }] : []),
    ],
  });
  return `<div class="hp-card sw-card${off ? ' is-off' : ''}" ${acts.attrs}>${acts.strip}<div class="sw-card-in">
    ${/* Four panels, not one: 長さ×揃え. A style is judged on whether it survives a long headline
          and whether it still reads pushed to one side, and a single representative sample shows
          neither. Drawing costs no image generation — this is type over a flat field — so the only
          budget is requests, and those are lazy per card and issued in sequence. */ ''}
    <div class="hp-shot-grid${p.styleSpec?.engine === 'satori' ? ' is-pair' : ''}" data-preset-id="${esc(p.id)}">
      ${(p.styleSpec?.engine === 'satori' ? ['中央（実写）', 'サイド（実写）'] : ['短文・中央', '短文・左', '長文・中央', '長文・左']).map((l, i) =>
    `<figure class="hp-shot" data-variant="${i}"><div class="hp-shot-img"></div><figcaption>${l}</figcaption></figure>`).join('')}
    </div>
    <div class="hp-card-body">
      ${(() => { const n = _autoNames(_heroPresets.length ? _heroPresets : [p], (x) => _styleAttrs(x.styleSpec))[p.id]
        ?? { nick: _nickname(p.name, p.id), attrs: _styleAttrs(p.styleSpec) };
        return `<div class="hp-card-name" title="${esc(p.name)}">${esc(n.nick)}</div>
      <div class="hp-card-attrs" title="${esc(p.id)}">${esc(n.attrs.join('・'))}</div>`; })()}
      <div class="hp-card-chips">${['pending', 'rejected'].includes(p.approval?.status) ? apLabel : ''}${offLabel}${_hpUsedBy(p.id)}</div>
      ${p.description ? `<div class="hp-card-desc">${esc(p.description)}</div>` : ''}
      ${/* What the letters are made of, and how they sit — the two things this screen manages.
            The ground is deliberately absent: it belongs to the template and is chosen per article.
            See docs/reference/HERO_TEXT_STYLE.ja.md in hachi-core. */ ''}
      ${/* 書体・縁・強調 are in the derived name line above; the raw palette id and the English mood
            tags were the agent's vocabulary, not something to judge a style by. */ ''}
    </div>
    ${_hpCardActs(`hp:${p.id}`, '編集', `openStyleSheet('${esc(p.id)}')`)}
  </div></div>`;
}

/* Withdraw a preset without deleting it.
 *
 * Deleting a system preset is refused by the API and re-seeded on the next deploy anyway, so
 * disabling is the only durable way to take one out of circulation — which is exactly what the
 * server-side comment always said and what could not be done until `enabled` reached the PATCH
 * allow-list. */
async function _toggleHeroPreset(id, currentlyOff) {
  const res = await fetch(apiUrl(`/api/hero-presets/${id}`), {
    method: 'PATCH', headers: { ..._authHeaders(), 'Content-Type': 'application/json' },
    body: JSON.stringify({ enabled: !!currentlyOff }),
  }).catch(() => null);
  if (!res?.ok) { showToast('切り替えに失敗しました', 'error'); return; }
  showToast(currentlyOff ? '有効にしました。' : '無効にしました。エージェントの選択肢から外れます。', 'success');
  _loadHeroPresets();
}

/* `exampleLines` holds one authored set per length rather than one demo — mirrors
   `_normalizeExampleLines` in src/routes/hero-presets.js so a preset saved before this existed (a
   flat array) still loads: it becomes the 標準 variant, and 短い/長い start empty rather than the
   editor guessing content that was never authored. */
function _hpNormalizeVariants(v) {
  if (Array.isArray(v)) return { short: [], standard: v, long: [] };
  if (v && typeof v === 'object') {
    return { short: v.short || [], standard: v.standard || [], long: v.long || [] };
  }
  return { short: [], standard: [], long: [] };
}

function _showNewPresetForm() {
  _hpEditingId = null;
  document.getElementById('hp-editor-title').textContent = '新しいスタイルを作成';
  document.getElementById('hp-id').value = '';
  document.getElementById('hp-id').disabled = false;
  document.getElementById('hp-name').value = '';
  document.getElementById('hp-mood').value = '';
  document.getElementById('hp-description').value = '';
  document.getElementById('hp-template-id').value = 'light_flat';
  document.getElementById('hp-style-spec').value = JSON.stringify({ face: 'sans', strokes: [], glow: { color: '#000000', em: 0.16, opacity: 0.40 } }, null, 2);
  _hpVariants = {
    short: [{ text: 'コピー', scale: 1.2, indent: 0 }],
    standard: [{ text: 'メインコピー', scale: 1.2, indent: 0 }, { text: 'サブコピー', scale: 0.48, indent: 0.1 }],
    long: [{ text: 'もう少し長いメインコピー', scale: 1.0, indent: 0 }, { text: 'もう少し長いサブコピー', scale: 0.48, indent: 0.1 }],
  };
  _hpVariant = 'standard';
  document.getElementById('hp-example-lines').value = JSON.stringify(_hpVariants.standard, null, 2);
  document.getElementById('hp-example-badge').value = '';
  document.getElementById('hp-editor-error').style.display = 'none';
  // Reset preview pane
  const img = document.getElementById('hp-preview-img');
  if (img) { img.src = ''; img.style.display = 'none'; }
  document.getElementById('hp-preview-placeholder').style.display = 'flex';
  document.getElementById('hp-preview-error').style.display = 'none';
  _syncHpSummaries();
  _renderSampleTabs();
  _loadStyleVocab().then(() => { _renderStyleForm(); _renderLineForm(); });
  _hpSheet(true);
}

function _editHeroPreset(id) {
  const p = _heroPresets.find(x => x.id === id);
  if (!p) return;
  _hpEditingId = id;
  document.getElementById('hp-editor-title').textContent = `「${p.name}」を編集`;
  document.getElementById('hp-id').value = id;
  document.getElementById('hp-id').disabled = true;
  document.getElementById('hp-name').value = p.name || '';
  document.getElementById('hp-mood').value = (p.mood || []).join(', ');
  document.getElementById('hp-description').value = p.description || '';
  document.getElementById('hp-template-id').value = 'light_flat';  // preview ground only
  document.getElementById('hp-style-spec').value = JSON.stringify(p.styleSpec || {}, null, 2);
  _hpVariants = _hpNormalizeVariants(p.exampleLines);
  _hpVariant = 'standard';
  document.getElementById('hp-example-lines').value = JSON.stringify(_hpVariants.standard, null, 2);
  document.getElementById('hp-example-badge').value = p.exampleBadge ? JSON.stringify(p.exampleBadge, null, 2) : '';
  document.getElementById('hp-editor-error').style.display = 'none';
  // Reset preview pane then trigger first render
  const img2 = document.getElementById('hp-preview-img');
  if (img2) { img2.src = ''; img2.style.display = 'none'; }
  document.getElementById('hp-preview-placeholder').style.display = 'flex';
  document.getElementById('hp-preview-error').style.display = 'none';
  _syncHpSummaries();
  _renderSampleTabs();
  _loadStyleVocab().then(() => { _renderStyleForm(); _renderLineForm(); });
  _hpSheet(true);
  _refreshPreview();
}

/* The editor opens as a sheet over the list, where you tapped — it used to unfold below the
   last card, so editing the first style meant scrolling past all twenty. */
function _hpSheet(open) {
  const ed = document.getElementById('hero-preset-editor');
  let bd = document.getElementById('hp-sheet-backdrop');
  if (!bd) {
    bd = document.createElement('div'); bd.id = 'hp-sheet-backdrop';
    bd.addEventListener('click', () => _closeHeroPresetEditor());
    document.body.appendChild(bd);
  }
  ed.style.display = open ? '' : 'none';
  ed.classList.toggle('as-sheet', open);
  bd.classList.toggle('open', open);
  document.body.classList.toggle('sheet-open', open);
  if (open) ed.scrollTop = 0;
}

function _closeHeroPresetEditor() {
  _hpSheet(false);
  _hpEditingId = null;
}

/* ── styleSpec: controls instead of hand-written JSON ─────────────────────────
 *
 * This form was a textarea holding raw JSON, which on a phone meant authoring
 * `{"face":"sans","strokes":[{"color":"#050810","em":0.038}]}` with a thumb. The vocabulary that
 * describes every key already exists in the renderer — it is what rejects a misspelt key before
 * anything draws — so the controls are generated from it rather than written out again here.
 * Duplicating it would drift, and the drift shows up as a control that sets a value the renderer
 * then silently discards.
 *
 * The textarea stays, below, as the escape hatch: the vocabulary has 56 keys and some are shapes no
 * small control expresses well (`metal`, `typography`). Both edit the same object, so neither can
 * hold a value the other cannot see.
 *
 * Only keys the spec *has* get a control, plus a picker to add one. Rendering all 56 would replace
 * a scrolling wall of JSON with a scrolling wall of sliders.
 */
let _hpVocab = null;

async function _loadStyleVocab() {
  if (_hpVocab) return _hpVocab;
  try {
    const res = await fetch(apiUrl('/api/hero-presets/vocabulary'), { headers: _authHeaders() });
    if (!res.ok) return null;
    _hpVocab = await res.json();
  } catch { return null; }
  return _hpVocab;
}

/** The spec as an object, taken from the textarea — the one place the value actually lives. */
function _hpSpec() {
  const raw = document.getElementById('hp-style-spec')?.value?.trim();
  if (!raw) return {};
  try { const v = JSON.parse(raw); return (v && typeof v === 'object' && !Array.isArray(v)) ? v : {}; }
  catch { return null; }              // null means "unparseable", which the form must not overwrite
}

function _hpWriteSpec(spec) {
  const el = document.getElementById('hp-style-spec');
  if (!el) return;
  el.value = JSON.stringify(spec, null, 2);
  _renderStyleForm();
  _syncHpSummaries();
  _debouncedPreview();
}

function _hpSetKey(key, value) {
  const spec = _hpSpec();
  if (spec === null) return;
  spec[key] = value;
  _hpWriteSpec(spec);
}

/* 未設定 removes the key rather than storing `null`.
 *
 * Both resolve to "no palette" at render time, but a stored `palette: null` is a key the preset
 * carries saying nothing, and this catalogue has been bitten twice by keys that are present and
 * inert. Absent means absent. */
function _hpSetPalette(value) {
  if (value) _hpSetKey('palette', value);
  else _hpRemoveKey('palette');
}

function _hpRemoveKey(key) {
  const spec = _hpSpec();
  if (spec === null) return;
  delete spec[key];
  _hpWriteSpec(spec);
}

function _hpAddKey(key) {
  if (!key) return;
  const d = _hpVocab?.schema?.[key];
  const spec = _hpSpec();
  if (spec === null || !d) return;
  // Start from something the renderer would accept, so adding a key never leaves the spec invalid.
  spec[key] = d.type === 'enum' ? d.options[0]
    : d.type === 'colour' ? '#FFFFFF'
      : d.type === 'range' ? Number(((d.min + d.max) / 2).toFixed(2))
        : d.type === 'bool' ? true
          : d.type === 'array' ? []
            : d.type === 'string' ? '' : {};
  _hpWriteSpec(spec);
}

const _hpNum = (v, d) => { const n = Number(v); return Number.isFinite(n) ? Math.min(d.max, Math.max(d.min, n)) : d.min; };

/* Generic, JSON-free controls for the styleSpec keys whose value is a plain object, a union of
 * shapes, or a list of them (bevel, metal, gradient, band, typography, strokes, ...). These used
 * to fall straight to "下の JSON で編集" — the operator's only way to set an outline colour, a
 * bevel, or a named gradient was to hand-write the object on a phone.
 *
 * Rather than one bespoke editor per key (fifteen-odd distinct shapes, several nested), this reads
 * the *current value's own keys* and renders a field per key, guessing the right input from its
 * runtime type — a number gets a number input, a `#RRGGBB` string gets a colour swatch, anything
 * else gets text. It cannot describe what a field named `em` means (the JSON, still reachable
 * below, is the place for that), but it never needs to know the shape in advance, which is what
 * makes one implementation cover all of them.
 *
 * Every mutation is addressed by `path` — an array of keys/indices from the spec's root down to
 * the field being changed — because these shapes nest (typography.eyebrow.sizeEm) and a flat
 * `_hpSetKey(key, value)` has no way to reach inside one.
 */
function _hpPathAttr(path) { return esc(JSON.stringify(path)); }

function _hpSetPath(path, value) {
  const spec = _hpSpec();
  if (spec === null || !path.length) return;
  let cur = spec;
  for (let i = 0; i < path.length - 1; i++) {
    const k = path[i];
    if (cur[k] == null || typeof cur[k] !== 'object') cur[k] = typeof path[i + 1] === 'number' ? [] : {};
    cur = cur[k];
  }
  cur[path[path.length - 1]] = value;
  _hpWriteSpec(spec);
}

function _hpRemovePath(path) {
  const spec = _hpSpec();
  if (spec === null || !path.length) return;
  let cur = spec;
  for (let i = 0; i < path.length - 1; i++) { if (cur == null) return; cur = cur[path[i]]; }
  if (cur == null) return;
  const last = path[path.length - 1];
  // A hole left by `delete` on an array (strokes[1] gone, strokes[2] still there) would round-trip
  // through JSON as `null`, which is a value here, not an absence — splice instead.
  if (Array.isArray(cur)) cur.splice(last, 1); else delete cur[last];
  _hpWriteSpec(spec);
}

// A value typed into the "add field" boxes has no declared type to fall back on, unlike a schema
// key — guessed from what it looks like, the same reading anyone would give it.
function _hpGuessValue(raw) {
  const s = String(raw ?? '').trim();
  if (s === 'true') return true;
  if (s === 'false') return false;
  if (/^-?\d+(\.\d+)?$/.test(s)) return Number(s);
  return s; // covers #RRGGBB and plain text alike — _hpTypeOf sorts the colour case out on redraw
}

function _hpAddObjField(path, keyElId, valElId) {
  const keyEl = document.getElementById(keyElId);
  const valEl = document.getElementById(valElId);
  const k = keyEl?.value.trim();
  if (!k) return;
  _hpSetPath([...path, k], _hpGuessValue(valEl?.value));
  keyEl.value = '';
  valEl.value = '';
}

function _hpAddArrayItem(path) {
  const spec = _hpSpec();
  if (spec === null) return;
  let cur = spec;
  for (const k of path) { if (cur[k] == null) cur[k] = []; cur = cur[k]; }
  if (!Array.isArray(cur)) return;
  cur.push({});
  _hpWriteSpec(spec);
}

function _hpAddStop(path) {
  const spec = _hpSpec();
  if (spec === null) return;
  let cur = spec;
  for (const k of path) { if (cur[k] == null) cur[k] = []; cur = cur[k]; }
  if (!Array.isArray(cur)) return;
  cur.push(['100%', '#FFFFFF']);
  _hpWriteSpec(spec);
}

// A declaration rather than an arrow const so scripts/smoke-render.js can extract it: that
// extractor brace-matches functions but reads a const only to the first line ending in `;`, which
// truncates any multi-statement arrow mid-body.
function _hpTypeOf(v) {
  if (typeof v === 'boolean') return 'bool';
  if (typeof v === 'number') return 'number';
  if (typeof v === 'string' && /^#[0-9a-fA-F]{6}$/.test(v)) return 'colour';
  return 'text';
}

// A gradient/metal override authored as a stop list — `[["0%","#FFFBE8"],["100%","#C8860B"]]`, the
// shape `stopsOf`/`addGrad` in hero-title.js resolve directly — reads much better as offset+colour
// rows than as N generic objects, so it gets its own small editor rather than falling into the
// object-list branch below.
const _hpIsStopList = (arr) => Array.isArray(arr) && arr.length > 0
  && arr.every((s) => Array.isArray(s) && s.length === 2 && typeof s[0] === 'string' && typeof s[1] === 'string');

function _hpStopListCtl(path, stops) {
  const rows = stops.map((s, idx) => {
    const offPath = [...path, idx, 0];
    const colPath = [...path, idx, 1];
    const col = /^#[0-9a-fA-F]{6}$/.test(s[1]) ? s[1] : '#FFFFFF';
    return `<div class="hp-stop-row">
      <input class="form-input hp-mono hp-stop-off" type="text" value="${esc(s[0])}" onchange="_hpSetPath(${_hpPathAttr(offPath)},this.value)">
      <input type="color" value="${col}" oninput="_hpSetPath(${_hpPathAttr(colPath)},this.value.toUpperCase())">
      <input class="form-input hp-mono" type="text" value="${esc(s[1])}" onchange="_hpSetPath(${_hpPathAttr(colPath)},this.value.toUpperCase())">
      <button class="act-btn danger hp-rm" onclick="_hpRemovePath(${_hpPathAttr([...path, idx])})">×</button>
    </div>`;
  }).join('');
  return `<div class="hp-stops">${rows}
    <button class="act-btn" onclick="_hpAddStop(${_hpPathAttr(path)})">＋ 色の段を追加</button>
  </div>`;
}

// Renders one row per existing key in `obj` — no wrapper, so this composes both as a top-level
// shape's whole body and as one item inside a list. Recurses into nested objects/arrays (e.g.
// `typography.eyebrow`) one indent level at a time.
function _hpObjectFields(path, obj) {
  const entries = Object.entries(obj && typeof obj === 'object' && !Array.isArray(obj) ? obj : {});
  return entries.map(([k, v]) => {
    const fieldPath = [...path, k];
    const rm = `<button class="act-btn danger hp-rm" onclick="_hpRemovePath(${_hpPathAttr(fieldPath)})">×</button>`;
    if (v && typeof v === 'object' && !Array.isArray(v)) {
      return `<div class="hp-obj-row hp-obj-nested">
        <div class="hp-obj-key">${esc(k)}${rm}</div>
        <div class="hp-obj-sub">${_hpObjectFields(fieldPath, v)}${_hpObjectAddRow(fieldPath)}</div>
      </div>`;
    }
    if (Array.isArray(v)) {
      return `<div class="hp-obj-row hp-obj-nested">
        <div class="hp-obj-key">${esc(k)}${rm}</div>
        <div class="hp-obj-sub">${_hpIsStopList(v) ? _hpStopListCtl(fieldPath, v) : _hpArrayCtl(fieldPath, v)}</div>
      </div>`;
    }
    const t = _hpTypeOf(v);
    const input = t === 'bool'
      ? `<input type="checkbox"${v ? ' checked' : ''} onchange="_hpSetPath(${_hpPathAttr(fieldPath)},this.checked)">`
      : t === 'number'
        ? `<input class="form-input hp-num" type="number" step="any" value="${v}" onchange="_hpSetPath(${_hpPathAttr(fieldPath)},Number(this.value))">`
        : t === 'colour'
          ? `<input type="color" value="${v}" oninput="_hpSetPath(${_hpPathAttr(fieldPath)},this.value.toUpperCase())">`
            + `<input class="form-input hp-mono" type="text" value="${esc(v)}" onchange="_hpSetPath(${_hpPathAttr(fieldPath)},this.value.toUpperCase())">`
          : `<input class="form-input" type="text" value="${esc(String(v ?? ''))}" onchange="_hpSetPath(${_hpPathAttr(fieldPath)},this.value)">`;
    return `<div class="hp-obj-row"><span class="hp-obj-key">${esc(k)}</span>${input}${rm}</div>`;
  }).join('');
}

function _hpObjectAddRow(path) {
  const id = path.map(String).join('_').replace(/[^a-zA-Z0-9_]/g, '') || 'root';
  return `<div class="hp-obj-add">
    <input class="form-input" type="text" id="hp-oak-${id}" placeholder="キー名（例: em）">
    <input class="form-input" type="text" id="hp-oav-${id}" placeholder="値（例: 0.05 / #FFFFFF / テキスト）">
    <button class="act-btn" onclick="_hpAddObjField(${_hpPathAttr(path)},'hp-oak-${id}','hp-oav-${id}')">＋</button>
  </div>`;
}

// A list of shape objects — strokes, glows. Each item is its own removable sub-panel of fields,
// since a `strokes` array with two layers is two genuinely separate things to edit, not one object
// with numbered keys.
function _hpArrayCtl(path, arr) {
  const rows = arr.map((item, idx) => {
    const itemPath = [...path, idx];
    const body = (item && typeof item === 'object' && !Array.isArray(item))
      ? `${_hpObjectFields(itemPath, item)}${_hpObjectAddRow(itemPath)}`
      : `<input class="form-input" type="text" value="${esc(String(item ?? ''))}" onchange="_hpSetPath(${_hpPathAttr(itemPath)},this.value)">`;
    return `<div class="hp-arr-item">${body}
      <button class="act-btn danger" onclick="_hpRemovePath(${_hpPathAttr(itemPath)})">この項目を削除</button></div>`;
  }).join('');
  return `<div class="hp-arr">${rows}
    <button class="act-btn" onclick="_hpAddArrayItem(${_hpPathAttr(path)})">＋ 項目を追加</button>
  </div>`;
}

// `either(...)` — a key that may hold one of several shapes (tintOutline: on/off or a colour;
// metal: a named preset, a custom {hi,mid,lo}, or a stop list). Segmented buttons pick which shape
// is in play; switching resets the value to that shape's own default so the control underneath is
// never asked to render a value of the wrong kind.
const HP_VARIANT_LABEL = { enum: '名前で指定', colour: '色', range: '数値', bool: 'オン/オフ', object: '詳細設定', array: 'リスト', string: '文字' };

function _hpVariantMatches(v, variant) {
  switch (variant.type) {
    case 'enum':   return typeof v === 'string' && variant.options.includes(v);
    case 'colour': return typeof v === 'string' && /^#[0-9a-fA-F]{6}$/.test(v);
    case 'range':  return typeof v === 'number';
    case 'bool':   return typeof v === 'boolean';
    case 'object': return v != null && typeof v === 'object' && !Array.isArray(v);
    case 'array':  return Array.isArray(v);
    case 'string': return typeof v === 'string';
    default:       return false;
  }
}

function _hpSwitchVariant(key, variantType) {
  const variant = _hpVocab?.schema?.[key]?.variants?.find((v) => v.type === variantType);
  if (!variant) return;
  const def = variant.type === 'enum' ? variant.options[0]
    : variant.type === 'colour' ? '#FFFFFF'
      : variant.type === 'range' ? Number(((variant.min + variant.max) / 2).toFixed(2))
        : variant.type === 'bool' ? true
          : variant.type === 'array' ? []
            : variant.type === 'string' ? '' : {};
  _hpSetPath([key], def);
}

function _hpUnionCtl(key, desc, value) {
  const active = desc.variants.find((vr) => _hpVariantMatches(value, vr)) ?? desc.variants[0];
  const toggle = desc.variants.map((vr) =>
    `<button class="act-btn${vr.type === active.type ? ' on' : ''}" onclick="_hpSwitchVariant('${key}','${vr.type}')">${HP_VARIANT_LABEL[vr.type] || vr.type}</button>`).join('');
  let inner;
  if (active.type === 'enum') {
    inner = `<select class="form-select" onchange="_hpSetKey('${key}',this.value)">${
      active.options.map((o) => `<option value="${esc(o)}"${o === value ? ' selected' : ''}>${esc(o)}</option>`).join('')}</select>`;
  } else if (active.type === 'colour') {
    const v = typeof value === 'string' && /^#[0-9a-fA-F]{6}$/.test(value) ? value : '#FFFFFF';
    inner = `<div class="hp-colour"><input type="color" value="${v}" oninput="_hpSetKey('${key}',this.value.toUpperCase())">`
      + `<input class="form-input hp-mono" type="text" value="${esc(v)}" onchange="_hpSetKey('${key}',this.value.toUpperCase())"></div>`;
  } else if (active.type === 'range') {
    const v = _hpNum(value, active);
    inner = `<div class="hp-range"><input type="range" min="${active.min}" max="${active.max}" step="${active.step}" value="${v}"`
      + ` oninput="this.nextElementSibling.value=this.value" onchange="_hpSetKey('${key}',Number(this.value))">`
      + `<input class="form-input hp-num" type="number" min="${active.min}" max="${active.max}" step="${active.step}" value="${v}"`
      + ` onchange="_hpSetKey('${key}',Number(this.value))"></div>`;
  } else if (active.type === 'bool') {
    inner = `<label class="hp-switch"><input type="checkbox"${value ? ' checked' : ''} onchange="_hpSetKey('${key}',this.checked)"> <span>${value ? 'する' : 'しない'}</span></label>`;
  } else if (active.type === 'object') {
    const obj = value && typeof value === 'object' && !Array.isArray(value) ? value : {};
    inner = _hpObjectFields([key], obj) + _hpObjectAddRow([key]);
  } else if (active.type === 'array') {
    const arr = Array.isArray(value) ? value : [];
    inner = _hpIsStopList(arr) ? _hpStopListCtl([key], arr) : _hpArrayCtl([key], arr);
  } else {
    inner = `<input class="form-input" type="text" value="${esc(value ?? '')}" onchange="_hpSetKey('${key}',this.value)">`;
  }
  return `<div class="hp-union-toggle">${toggle}</div>${inner}`;
}

/* These four keys only ever reach the renderer's "highlighted phrase" path (`isHot` in
   buildOverlaySvg's draw loop), which is forced entirely off whenever a preset carries authored
   exampleLines — the normal case for every seeded preset. Set on such a preset, they parse, they
   save, and they draw nothing: the silent-no-op class of bug the sample-length buttons were also
   in. Line-level equivalents exist instead — `scale`/`color`/`face`/`glow` per line in 見本. */
const HP_DEAD_WITH_LINES = new Set(['emphasisScale', 'highlight', 'accentMetal', 'accentGradient']);

function _hpControl(key, desc, value, unset = false) {
  const lbl = esc(desc.label || key);
  // Nothing to remove when the key is not in the spec — the × would read as "undo", which it isn't.
  const rm = unset ? '' : `<button class="act-btn danger hp-rm" title="この項目を外す" onclick="_hpRemoveKey('${key}')">×</button>`;
  const head = `<div class="hp-ctl-head"><span class="hp-ctl-name">${lbl}</span><code class="hp-ctl-key">${key}</code>${rm}</div>`;
  const deadWithLines = HP_DEAD_WITH_LINES.has(key) && (_hpLines() || []).some((l) => String(l?.text ?? '').trim());
  let body;

  if (key === 'palette') {
    /* The one enum whose options are not words.
     *
     * A generic enum control offers its raw values, and `navy-white-crimson` tells you nothing
     * about what it looks like — which is the whole question. The catalogue comes down with the
     * vocabulary (see /api/hero-presets/vocabulary), so the picker can name each combination and
     * show its three colours beside the current choice.
     *
     * 「未設定」 remains selectable but is no longer the norm: every seeded style now names a palette,
     * because a 文字スタイル is a choice of three related colours as much as of a typeface, and a
     * style that leaves them to the template has not chosen a look. Left in for custom styles being
     * built up a key at a time, and labelled as the gap it is.
     *
     * The `ground` hint is worded as a suggestion on purpose. Any combination may go on any ground:
     * when a fill cannot survive the frame, hero-title.js alters the *photograph* behind the type
     * (blur, or a band of the opposing value) rather than the catalogue being narrowed. */
    const cat = _hpVocab?.palettes || [];
    const cur = cat.find((q) => q.id === value);
    const sw = (q) => `<i style="background:${esc(q.fill)}"></i><i style="background:${esc(q.stroke)}"></i><i style="background:${esc(q.emphasis)}"></i>`;
    body = `<div class="hp-pal">`
      + `<select class="form-select" onchange="_hpSetPalette(this.value)">`
      + `<option value=""${cur ? '' : ' selected'}>未設定（色を選んでいない状態）</option>`
      + cat.map((q) => `<option value="${esc(q.id)}"${q.id === value ? ' selected' : ''}>${esc(q.name)}${q.ground === 'any' ? '' : q.ground === 'dark' ? '（黒地が得意）' : '（白地が得意）'}</option>`).join('')
      + '</select>'
      + (cur ? `<span class="cat-chip cat-pal" title="${esc(cur.description || '')}">${sw(cur)}</span>` : '')
      + '</div>'
      /* Where the three colours come from, under the swatches. This is the only thing separating a
         palette from three hexes somebody liked, and it is completely invisible on a swatch — so it
         is printed rather than left in the API response. `source` is served by
         /api/hero-presets/vocabulary; a palette missing one is a palette that skipped the tooling,
         which is worth seeing rather than hiding behind a fallback. */
      + (cur?.source ? `<div class="hp-palsrc">${['fill', 'stroke', 'emphasis']
        .map((r) => `<span><i style="background:${esc(cur[r])}"></i>${esc(cur.source[r] || '出典なし')}</span>`).join('')}</div>` : '');
  } else if (desc.type === 'enum') {
    body = `<select class="form-select" onchange="_hpSetKey('${key}',this.value)">${
      desc.options.map((o) => `<option value="${esc(o)}"${o === value ? ' selected' : ''}>${esc(o)}</option>`).join('')}</select>`;
  } else if (desc.type === 'colour') {
    /* No null vocabulary here any more.
     *
     * It existed for one key: `ground: null` is how a photo template says "show the photograph,
     * do not paint over it", and rendering white for that was a lie about the spec. `ground` left
     * this editor with the rest of the background settings (HP_GROUND_KEYS), and with it went the
     * only colour whose null was a decision worth stating. What remained was every *unset* colour
     * announcing 「null — この扱いをしない」 — a choice nobody made, printed under half the rows.
     *
     * A colour the preset does not set now reads as 未設定 like any other unset control, and the
     * stored value is left alone until the swatch is used. Nothing writes null from here; `×`
     * removes the key, which is what "do not set this" means for the keys that are left. */
    const blank = unset || value === null || value === undefined;
    const v = typeof value === 'string' && /^#[0-9a-fA-F]{6}$/.test(value) ? value : '#FFFFFF';
    body = `<div class="hp-colour">`
      + `<input type="color" value="${v}" oninput="_hpSetKey('${key}',this.value.toUpperCase())">`
      + `<input class="form-input hp-mono" type="text" value="${esc(blank ? '' : v)}" placeholder="未設定"`
      + ` onchange="_hpSetKey('${key}',this.value.toUpperCase())">`
      + '</div>';
  } else if (desc.type === 'range') {
    const v = _hpNum(value, desc);
    // The number is shown as well as the slider: a slider alone cannot be set to an exact value,
    // and these are design decisions people copy between presets.
    body = `<div class="hp-range"><input type="range" min="${desc.min}" max="${desc.max}" step="${desc.step}" value="${v}"`
      + ` oninput="this.nextElementSibling.value=this.value" onchange="_hpSetKey('${key}',Number(this.value))">`
      + `<input class="form-input hp-num" type="number" min="${desc.min}" max="${desc.max}" step="${desc.step}" value="${v}"`
      + ` onchange="_hpSetKey('${key}',Number(this.value))"></div>`;
  } else if (desc.type === 'bool') {
    body = `<label class="hp-switch"><input type="checkbox"${value ? ' checked' : ''} onchange="_hpSetKey('${key}',this.checked)"> <span>${value ? 'する' : 'しない'}</span></label>`;
  } else if (desc.type === 'string') {
    body = `<input class="form-input" type="text" value="${esc(value ?? '')}" onchange="_hpSetKey('${key}',this.value)">`;
  } else if (desc.type === 'union') {
    body = _hpUnionCtl(key, desc, value);
  } else if (desc.type === 'object') {
    const obj = value && typeof value === 'object' && !Array.isArray(value) ? value : {};
    body = _hpObjectFields([key], obj) + _hpObjectAddRow([key]);
  } else if (desc.type === 'array') {
    const arr = Array.isArray(value) ? value : [];
    body = _hpIsStopList(arr) ? _hpStopListCtl([key], arr) : _hpArrayCtl([key], arr);
  } else {
    body = `<div class="hp-ctl-json">⚠ 未知の型（${esc(desc.type)}）<span class="hp-ctl-hint">下の JSON で編集</span></div>`;
  }
  const deadHint = deadWithLines
    ? '<div class="hp-ctl-hint">⚠ この見本は固定行（exampleLines）を使っているため、この項目は描画に反映されません。見本の行ごとの設定（大きさ・色・書体・発光）を使ってください。</div>'
    : '';
  const unsetHint = unset ? '<div class="hp-ctl-hint">未設定 — 触ると設定されます（スタイルの既定値のまま）</div>' : '';
  return `<div class="hp-ctl${deadWithLines ? ' hp-ctl-dead' : ''}${unset ? ' hp-ctl-unset' : ''}">${head}${body}${unsetHint}${deadHint}</div>`;
}

// Always on screen regardless of whether the spec currently sets them — "what colour is the text"
// and "what colour is the outline" are the questions asked before any other, and requiring
// 項目を追加 first for exactly those read as though the control didn't exist at all.
/* Always on screen, whether or not the preset sets them.
 *
 * `palette` joins `text` because it now outranks it: a style that names a combination gets its
 * fill, edge and phrase colour from there, and a `text` sitting above an unset palette would read
 * as the decision when it is the fallback. Both showing, in this order, says which is which. */
const HP_CORE_KEYS = ['palette', 'text'];

/* The background is not this catalogue's to fix.
 *
 * A 文字スタイル preset describes the *lettering*; what sits behind it comes from 画風 and
 * from the article's own picture, and differs article to article. A preset that pins `ground` or
 * `usesPhoto` overrides that choice for every article it is ever applied to — so these are taken
 * out of the editor rather than left as a control that quietly outranks the picture.
 *
 * `scrimMax` is NOT hidden, despite having been in this list. It is how far the picture is sunk
 * for *this* lettering to read, which is a decision about the letters — and once the eleven photo
 * templates were stripped of their typography, that single number, 0.10 to 0.44, was the only
 * thing left telling them apart. Hiding it meant the operator could not see or set the one control
 * that made those treatments different from each other.
 *
 * `accentFrom` is gone from the vocabulary entirely: it only ever branched on 'category', which
 * left a one-value enum, and where the accent comes from is the template's business. */
const HP_GROUND_KEYS = ['ground', 'usesPhoto'];

/* The settings worth reaching for, on screen without being asked for.
 *
 * Everything outside 基本の色 used to require picking the key out of 項目を追加 first, which is a
 * dropdown of forty entries — so the dozen decisions actually made when designing a title (which
 * face, how tight, how many lines, what colour the emphasis is) cost the same effort as the ones
 * nobody touches. These are rendered whether or not the preset sets them; an unset one is dimmed
 * and says so, and setting it is one interaction with the control itself rather than three.
 *
 * Ordered by how often the question comes up, not by group. */
const HP_QUICK_KEYS = [
  'face', 'align', 'anchor', 'leading', 'letterSpacing', 'condense',
  'preferLines', 'maxLines', 'accent', 'metal', 'emphasisScale',
];

/* How the claim inside the headline is marked.
 *
 * `highlight` is typed as a bare shape, so it landed in the generic key-value editor — which is
 * the difference between "pick the orange marker" and knowing that `decorationColor` is a field.
 * In practice nobody reached it, and every thumbnail kept whatever accent the template already
 * had. The presets come from the server (style-vocabulary.js) so the blocks the dashboard writes
 * are the same ones the renderer documents.
 *
 * Picking replaces the block outright rather than merging into it: two half-applied presets make a
 * look neither of them describes, and the colour row below is there for tuning one afterwards. */
function _hpHighlightCtl(value) {
  const presets = _hpVocab?.highlights || {};
  const hl = (value && typeof value === 'object' && !Array.isArray(value)) ? value : null;
  const head = '<div class="hp-ctl-head"><span class="hp-ctl-name">強調句の見せ方</span>'
    + '<code class="hp-ctl-key">highlight</code>'
    + (hl ? '<button class="act-btn danger hp-rm" title="この項目を外す" onclick="_hpRemoveKey(\'highlight\')">×</button>' : '')
    + '</div>';

  // Which preset this is, if any — matched on the fields that distinguish them rather than on a
  // stored name, so a block that was tuned afterwards still shows which one it started from.
  const same = (a, b) => (a?.decoration ?? 'none') === (b?.decoration ?? 'none')
    && (a?.decorationColor ?? '') === (b?.decorationColor ?? '')
    && (a?.color ?? '') === (b?.color ?? '') && (a?.metal ?? '') === (b?.metal ?? '');
  const current = hl ? (Object.entries(presets).find(([, p]) => same(hl, p.block))?.[0] ?? '') : '';

  const chips = Object.entries(presets).map(([id, p]) =>
    `<button class="act-btn hp-hl-chip${id === current ? ' on' : ''}" onclick="_hpSetHighlight('${esc(id)}')">
       <span class="hp-hl-sw" style="background:${esc(p.block?.decorationColor || p.block?.color || '#9CA3AF')}"></span>${esc(p.label)}
     </button>`).join('');

  const tune = hl ? `
    <div class="hp-hl-tune">
      ${hl.decoration && hl.decoration !== 'none' ? `<label class="hp-hl-row"><span>マーカー色</span>
        <input type="color" value="${/^#[0-9a-fA-F]{6}$/.test(hl.decorationColor) ? hl.decorationColor : '#E2600B'}"
          oninput="_hpTuneHighlight({decorationColor:this.value.toUpperCase()})"></label>` : ''}
      ${hl.metal ? '' : `<label class="hp-hl-row"><span>文字色</span>
        <input type="color" value="${/^#[0-9a-fA-F]{6}$/.test(hl.color) ? hl.color : '#FFFFFF'}"
          oninput="_hpTuneHighlight({color:this.value.toUpperCase()})"></label>`}
      <label class="hp-hl-row"><span>大きさ</span>
        <input type="range" min="1" max="2.4" step="0.02" value="${Number.isFinite(hl.scale) ? hl.scale : 1.42}"
          oninput="this.nextElementSibling.value=this.value" onchange="_hpTuneHighlight({scale:Number(this.value)})">
        <input class="form-input hp-num" type="number" min="1" max="2.4" step="0.02"
          value="${Number.isFinite(hl.scale) ? hl.scale : 1.42}" onchange="_hpTuneHighlight({scale:Number(this.value)})"></label>
    </div>` : '';

  const hint = '<div class="hp-ctl-hint">見本の「かぎかっこ」の中が強調句として描かれます。</div>';
  return `<div class="hp-ctl${hl ? '' : ' hp-ctl-unset'}">${head}<div class="hp-hl-chips">${chips}</div>${tune}${hint}</div>`;
}

function _hpSetHighlight(id) {
  const block = _hpVocab?.highlights?.[id]?.block;
  if (!block) return;
  const spec = _hpSpec();
  if (spec === null) return;
  spec.highlight = { ...block };
  _hpWriteSpec(spec);
}

function _hpTuneHighlight(patch) {
  const spec = _hpSpec();
  if (spec === null) return;
  const cur = (spec.highlight && typeof spec.highlight === 'object' && !Array.isArray(spec.highlight))
    ? spec.highlight : {};
  spec.highlight = { ...cur, ...patch };
  _hpWriteSpec(spec);
}

/* Glow gets a written control rather than a place in HP_QUICK_KEYS, for the same reason the
   per-line editor gives it one: the vocabulary types it as a bare shape, so the generic object
   editor would offer an empty "add a field" form — technically complete, and useless as the
   two-tap answer to "make the lettering glow". */
function _hpGlowCoreCtl(value) {
  const g = (value && typeof value === 'object' && !Array.isArray(value)) ? value : null;
  const col = /^#[0-9a-fA-F]{6}$/.test(g?.color) ? g.color : '#FF3366';
  const em = Number.isFinite(g?.em) ? g.em : 0.24;
  const op = Number.isFinite(g?.opacity) ? g.opacity : 0.6;
  const head = '<div class="hp-ctl-head"><span class="hp-ctl-name">発光</span><code class="hp-ctl-key">glow</code>'
    + (g ? '<button class="act-btn danger hp-rm" title="この項目を外す" onclick="_hpRemoveKey(\'glow\')">×</button>' : '')
    + '</div>';
  const row = (label, min, max, step, v, field) => `<label class="hp-glow-row"><span>${label}</span>
    <input type="range" min="${min}" max="${max}" step="${step}" value="${v}"
      oninput="this.nextElementSibling.value=this.value" onchange="_hpSetGlowSpec({${field}:Number(this.value)})">
    <input class="form-input hp-num" type="number" min="${min}" max="${max}" step="${step}" value="${v}"
      onchange="_hpSetGlowSpec({${field}:Number(this.value)})"></label>`;
  const body = g
    ? `<div class="hp-glow">
         <div class="hp-colour">
           <input type="color" value="${col}" oninput="_hpSetGlowSpec({color:this.value.toUpperCase()})">
           <input class="form-input hp-mono" type="text" value="${esc(col)}" onchange="_hpSetGlowSpec({color:this.value.toUpperCase()})">
         </div>
         ${row('広がり', 0.05, 0.6, 0.01, em, 'em')}
         ${row('強さ', 0.1, 1, 0.05, op, 'opacity')}
       </div>`
    : `<button class="act-btn" onclick="_hpSetGlowSpec({})">文字を光らせる</button>`;
  return `<div class="hp-ctl${g ? '' : ' hp-ctl-unset'}">${head}${body}</div>`;
}

function _hpSetGlowSpec(patch) {
  const spec = _hpSpec();
  if (spec === null) return;
  const cur = (spec.glow && typeof spec.glow === 'object' && !Array.isArray(spec.glow)) ? spec.glow : null;
  spec.glow = { color: '#FF3366', em: 0.24, opacity: 0.6, ...(cur || {}), ...patch };
  _hpWriteSpec(spec);
}

function _hpGroundNotice(spec) {
  const set = HP_GROUND_KEYS.filter((k) => k in spec);
  if (!set.length) return '';
  return `<div class="hp-grp hp-ground-note">
    <div class="hp-ctl-hint">この見本は背景も固定しています（<code>${set.map(esc).join(', ')}</code>）。
    背景は「画風」と記事の画像が決めるため、外すことをおすすめします。</div>
    <button class="act-btn" onclick="_hpClearGround()">背景の指定を外す</button>
  </div>`;
}

function _hpClearGround() {
  const spec = _hpSpec();
  if (spec === null) return;
  for (const k of HP_GROUND_KEYS) delete spec[k];
  _hpWriteSpec(spec);
  showToast('背景の指定を外しました。保存すると確定します。', 'success');
}

function _renderStyleForm() {
  const host = document.getElementById('hp-style-form');
  if (!host) return;
  if (!_hpVocab) { host.innerHTML = ''; return; }

  const spec = _hpSpec();
  if (spec === null) {
    // Unparseable JSON: show nothing rather than a form built from a guess, and do not touch the
    // textarea — the operator is mid-edit and overwriting it would lose their work.
    host.innerHTML = `<div class="hp-ctl-json">⚠ JSON が不正なため項目を表示できません。下の JSON を直すと戻ります。</div>`;
    return;
  }

  // `strokes` gets its own quick control below (`_hpStrokesCoreCtl`) for the common single-layer
  // case; the generic array editor would just duplicate it under the same label.
  const hidden = (k) => HP_CORE_KEYS.includes(k) || HP_GROUND_KEYS.includes(k)
    || HP_QUICK_KEYS.includes(k) || k === 'strokes' || k === 'glow' || k === 'highlight';
  const set = Object.keys(spec).filter((k) => _hpVocab.schema[k] && !hidden(k));
  const unknown = Object.keys(spec).filter((k) => !_hpVocab.schema[k]);
  const groups = _hpVocab.groups
    .map((g) => [g, set.filter((k) => _hpVocab.schema[k].group === g.id)])
    .filter(([, keys]) => keys.length);

  const addable = Object.entries(_hpVocab.schema)
    .filter(([k]) => !(k in spec) && !hidden(k))
    .map(([k, d]) => `<option value="${k}">${esc(d.label || k)}（${k}）</option>`).join('');

  // Always on screen, but a key the preset does not carry still has to say so — otherwise 文字色
  // reads as a decision this preset made when the template is in fact choosing it.
  const core = HP_CORE_KEYS.map((k) => _hpControl(k, _hpVocab.schema[k], spec[k] ?? null, !(k in spec))).join('')
    + _hpStrokesCoreCtl(spec.strokes);

  const quick = HP_QUICK_KEYS.filter((k) => _hpVocab.schema[k])
    .map((k) => _hpControl(k, _hpVocab.schema[k], spec[k] ?? null, !(k in spec))).join('')
    + _hpHighlightCtl(spec.highlight)
    + _hpGlowCoreCtl(spec.glow);

  host.innerHTML = `
    <div class="hp-grp"><div class="hp-grp-hd">基本の色</div>${core}</div>
    <div class="hp-grp"><div class="hp-grp-hd">よく使う設定</div>${quick}</div>
    ${_hpGroundNotice(spec)}
    ${unknown.length ? `<div class="hp-ctl-json">⚠ レンダラーが読まないキー: <code>${unknown.map(esc).join(', ')}</code> — 描画時に無視されます</div>` : ''}
    ${/* Everything past よく使う設定 is folded away by default. These groups hold the settings a
          preset is fine-tuned with once and then left alone, and open they ran to several screens
          of scrolling above the controls actually being reached for. The heading says how many are
          set, so a folded group still answers "is there anything in here". */ ''}
    ${groups.map(([g, keys]) => `
      <details class="hp-grp hp-grp-fold">
        <summary><span class="hp-grp-hd">${esc(g.label)}</span><span class="hp-grp-n">${keys.length}</span></summary>
        ${keys.map((k) => _hpControl(k, _hpVocab.schema[k], spec[k])).join('')}
      </details>`).join('')}
    <div class="hp-add">
      <select class="form-select" id="hp-add-key" onchange="_hpShowAddHint(this.value)"><option value="">項目を追加…</option>${addable}</select>
      <button class="act-btn" onclick="_hpAddKey(document.getElementById('hp-add-key').value)">追加</button>
      <div class="hp-ctl-hint" id="hp-add-hint" style="display:none"></div>
    </div>`;
}

/* `strokes` is an array of layered outlines. This gives one-click editing of the first (and, for
   every seeded preset, only) layer's colour and width — the control the operator asked for by
   name ("font outline colour"). Rarer additional layers fall through to the generic array editor
   (`_hpArrayCtl`) rather than JSON, so nothing here still requires opening the JSON fallback. */
function _hpStrokesCoreCtl(value) {
  const list = Array.isArray(value) ? value : [];
  const first = list[0] || null;
  const head = '<div class="hp-ctl-head"><span class="hp-ctl-name">縁取り</span><code class="hp-ctl-key">strokes</code></div>';
  let body;
  if (!first) {
    body = '<button class="act-btn" onclick="_hpSetStrokeColor(\'#000000\')">縁取りを追加</button>';
  } else {
    const col = /^#[0-9a-fA-F]{6}$/.test(first.color) ? first.color : '#000000';
    const em = Number.isFinite(first.em) ? first.em : 0.05;
    body = `<div class="hp-colour">
        <input type="color" value="${col}" oninput="_hpSetStrokeColor(this.value.toUpperCase())">
        <input class="form-input hp-mono" type="text" value="${esc(col)}" onchange="_hpSetStrokeColor(this.value.toUpperCase())">
        <button class="act-btn" title="縁取りをやめる" onclick="_hpRemoveKey('strokes')">なし</button>
      </div>
      <div class="hp-range" style="margin-top:8px">
        <input type="range" min="0.01" max="0.2" step="0.005" value="${em}"
          oninput="this.nextElementSibling.value=this.value" onchange="_hpSetStrokeEm(Number(this.value))">
        <input class="form-input hp-num" type="number" min="0.01" max="0.2" step="0.005" value="${em}"
          onchange="_hpSetStrokeEm(Number(this.value))">
      </div>
      ${list.length > 1 ? `<div class="hp-ctl-hint">他 ${list.length - 1} 層:</div>${_hpArrayCtl(['strokes'], list)}` : ''}`;
  }
  return `<div class="hp-ctl">${head}${body}</div>`;
}

function _hpSetStrokeColor(color) {
  const spec = _hpSpec();
  if (spec === null) return;
  const list = Array.isArray(spec.strokes) ? [...spec.strokes] : [];
  list[0] = { ...(list[0] || { em: 0.05 }), color };
  spec.strokes = list;
  _hpWriteSpec(spec);
}

function _hpSetStrokeEm(em) {
  const spec = _hpSpec();
  if (spec === null) return;
  const list = Array.isArray(spec.strokes) ? [...spec.strokes] : [];
  list[0] = { ...(list[0] || { color: '#000000' }), em };
  spec.strokes = list;
  _hpWriteSpec(spec);
}

/* The native <select> for "項目を追加…" cannot show a description per option (no reliable hover
   text on <option>), so the description for whichever key is currently chosen is shown underneath
   instead, updating on selection. */
function _hpShowAddHint(key) {
  const hint = document.getElementById('hp-add-hint');
  if (!hint) return;
  const d = key && _hpVocab?.schema?.[key];
  const deadWithLines = HP_DEAD_WITH_LINES.has(key) && (_hpLines() || []).some((l) => String(l?.text ?? '').trim());
  if (!d?.desc && !deadWithLines) { hint.style.display = 'none'; hint.textContent = ''; return; }
  hint.style.display = '';
  hint.textContent = [d?.desc, deadWithLines ? '⚠ この見本は固定行を使っているため、この項目は描画に反映されません。' : ''].filter(Boolean).join(' ');
}

/* ── The lines, editable one at a time ───────────────────────────────────────
 *
 * exampleLines was a JSON array in a textarea, so changing how 「月5万円」 is set meant finding it
 * inside `[{"text":"月5万円","scale":1.6,...}]` and editing around it with a thumb. Each line now
 * gets a row showing its own text; tapping one opens the controls for that line only.
 *
 * The vocabulary comes from the renderer (`lineSchema`), same as the styleSpec controls, and for
 * the same reason. It is why there is no glow control here: the renderer takes glow from the
 * template, not the line, so offering one would set a key nothing reads.
 */
let _hpOpenLine = null;

function _hpLines() {
  const raw = document.getElementById('hp-example-lines')?.value?.trim();
  if (!raw) return [];
  try { const v = JSON.parse(raw); return Array.isArray(v) ? v : null; } catch { return null; }
}

function _hpWriteLines(lines) {
  const el = document.getElementById('hp-example-lines');
  if (!el) return;
  el.value = JSON.stringify(lines, null, 2);
  _renderLineForm();
  _renderSampleTabs();
  _renderStyleForm();
  _syncHpSummaries();
  _debouncedPreview();
}

function _hpSetLine(i, key, value) {
  const lines = _hpLines();
  if (!lines?.[i]) return;
  if (value === '' || value === null) delete lines[i][key]; else lines[i][key] = value;
  _hpWriteLines(lines);
}

/* Merge one field into a line's glow.
 *
 * The handlers used to inline the whole object and let a duplicate key shadow the earlier one —
 * valid JavaScript, and completely opaque to whoever reads the markup next. This says what it does.
 * Defaults are supplied here so the first tap produces something visible rather than a glow with no
 * colour, which draws nothing and reads as the control being broken. */
function _hpSetGlow(i, patch) {
  const cur = _hpLines()?.[i]?.glow;
  const base = (cur && typeof cur === 'object' && !Array.isArray(cur))
    ? cur
    : { color: '#FF3366', em: 0.24, opacity: 0.6 };
  _hpSetLine(i, 'glow', { ...base, ...patch });
}

function _hpOpenLineRow(i) {
  _hpOpenLine = _hpOpenLine === i ? null : i;
  // Reopening shows whatever's currently decorated, selected — so tapping back in reveals the
  // existing choice instead of looking like it was forgotten.
  _hpRunSel = _hpOpenLine === null ? null : _hpRunExistingRange(_hpLines()?.[_hpOpenLine]);
  _renderLineForm();
  _renderPreviewHits();
}
function _hpAddLine() { const l = _hpLines(); if (!l) return; l.push({ text: '新しい行', scale: 1 }); _hpOpenLine = l.length - 1; _hpWriteLines(l); }
function _hpRemoveLine(i) { const l = _hpLines(); if (!l) return; l.splice(i, 1); _hpOpenLine = null; _hpWriteLines(l); }
function _hpMoveLine(i, d) {
  const l = _hpLines();
  const j = i + d;
  if (!l || j < 0 || j >= l.length) return;
  [l[i], l[j]] = [l[j], l[i]];
  _hpOpenLine = j;
  _hpWriteLines(l);
}

// Mirrors LINE_SCHEMA's role enum (src/integrations/style-vocabulary.js) — purely a display label,
// never read by the renderer.
const HP_ROLE_LABELS = { title: 'タイトル', subtitle: 'サブタイトル', date: '日付', label: 'ラベル' };

/* Highlighting a phrase within a line, rather than only the whole line.
 *
 * `palette`（LINE_SCHEMA, style-vocabulary.js）already let a whole line pick a named two-tone fill
 * (SPLITS in hero-templates.js). The renderer's `runs` field has always been able to carry a
 * different palette per phrase — 「本当に」不安 with 不安 alone lit — but nothing wrote to it: it
 * was excluded from the per-line control list on purpose (`.filter(([k]) => k !== 'runs')`) because
 * a raw run array is not something to hand-author as JSON on a phone. This is the control for it —
 * tap characters to select a range, tap a swatch to light just that range.
 *
 * Scope, deliberately: one decorated span per line. Rebuilding `runs` from the line's own flattened
 * text on every apply is simple and correct for that case; a line that wants two independently
 * coloured phrases still needs the JSON. That covers what "highlight a word" actually asks for
 * without building a full multi-span rich-text model for a phone-sized control. */
let _hpRunSel = null; // { start, end } — character indices into the line's flattened text, inclusive

const HP_SPLIT_LABELS = { ice: '氷', cyan: 'シアン', ember: '炎', blood: '血', violet: '紫', gold: '金', steel: '鋼', toxic: '毒' };
// Representative swatch colours for the chip UI — not the real (multi-stop) gradient, just enough
// to tell the eight apart at a glance. Mirrors SPLITS in hero-templates.js.
const HP_SPLIT_SWATCH = { ice: '#1D6FC4', cyan: '#0B3F8F', ember: '#D2400C', blood: '#B3140A', violet: '#5B2BA8', gold: '#C8860B', steel: '#586B84', toxic: '#2E8B14' };

// The text a line actually draws, whether it's plain `text` or already split into `runs`.
function _hpRunFlatText(line) {
  if (Array.isArray(line?.runs) && line.runs.length) return line.runs.map((r) => String(r?.text ?? '')).join('');
  return String(line?.text ?? '');
}

// The span of the first styled run, so reopening a line restores what's already there instead of
// starting blank. A line with more than one styled run (only reachable via the JSON) shows the
// first — consistent with "one decorated span" being what this control edits.
function _hpRunExistingRange(line) {
  if (!Array.isArray(line?.runs) || !line.runs.length) return null;
  let pos = 0;
  for (const r of line.runs) {
    const len = String(r?.text ?? '').length;
    if (r?.emph || r?.palette || r?.metal || r?.gradient) return { start: pos, end: pos + len - 1 };
    pos += len;
  }
  return null;
}

function _hpRunEditor(i, line) {
  const text = _hpRunFlatText(line);
  if (!text.trim()) return '';
  const sel = _hpRunSel;
  const lo = sel ? Math.min(sel.start, sel.end ?? sel.start) : -1;
  const hi = sel ? Math.max(sel.start, sel.end ?? sel.start) : -1;
  const chars = [...text].map((ch, k) =>
    `<button class="hp-run-ch${k >= lo && k <= hi ? ' sel' : ''}" onclick="_hpTapRunChar(${i},${k})">${esc(ch)}</button>`).join('');
  const hasSel = sel && sel.end != null;
  const opts = _hpVocab?.lineSchema?.palette?.options || [];
  const marked = (line?.runs || []).some((r) => r?.emph);

  /* Two different things you can do to the words you selected, and the order matters.
   *
   * 「強調にする」 records *which* words carry the claim and leaves the look to the styleSpec's
   * highlight — so changing the highlight preset restyles every sample at once, and the marking
   * means the same thing here as the writer's per-article emphasis does in a published hero. That
   * is the one that transfers, so it leads.
   *
   * A palette fixes one specific colour into this sample and travels nowhere; it stays because a
   * two-tone line is a composition the highlight block cannot express, but it is the exception. */
  const acts = hasSel
    ? `<div class="hp-run-emph">
         <button class="act-btn hp-run-mark" onclick="_hpMarkRunEmph(${i},true)">強調にする</button>
         ${marked ? `<button class="act-btn" onclick="_hpMarkRunEmph(${i},false)">強調をやめる</button>` : ''}
       </div>
       <div class="hp-ctl-hint">この行だけの色を固定したいとき:</div>
       <div class="hp-run-chips">${
         opts.map((o) => `<button class="hp-run-chip" style="background:${HP_SPLIT_SWATCH[o] || '#888'}"
           title="${esc(HP_SPLIT_LABELS[o] || o)}" onclick="_hpApplyRunPalette(${i},'${o}')"></button>`).join('')
       }<button class="act-btn" onclick="_hpApplyRunPalette(${i},null)">色を外す</button></div>`
    : `<div class="hp-ctl-hint">文字をタップ→タップで範囲を選びます。${
        marked ? '' : 'どこも強調しない行にするなら、何も選ばないままで構いません。'}</div>`;

  return `<div class="hp-ctl hp-run-editor">
    <div class="hp-ctl-head"><span class="hp-ctl-name">強調する言葉</span>
      ${marked ? '<span class="hp-run-badge">強調あり</span>' : '<span class="hp-run-badge off">強調なし</span>'}</div>
    <div class="hp-run-text">${chars}</div>
    ${acts}
  </div>`;
}

function _hpTapRunChar(i, k) {
  if (!_hpRunSel || _hpRunSel.end != null) {
    _hpRunSel = { start: k, end: null };
  } else {
    _hpRunSel = { start: Math.min(_hpRunSel.start, k), end: Math.max(_hpRunSel.start, k) };
  }
  _renderLineForm();
}

/* Mark the selected words as the line's claim — or clear every marking on the line.
 *
 * Splitting is the same operation as applying a palette (prefix / middle / suffix), so the two
 * share `_hpSplitRun`; what differs is what the middle run is told to carry. `emph: true` carries
 * no appearance at all, which is the point: the styleSpec decides that. */
function _hpMarkRunEmph(i, on) {
  const lines = _hpLines();
  const line = lines?.[i];
  if (!line) return;
  if (!on) {
    // Clearing does not un-split the line — the breaks may be carrying sizes — it only drops the
    // marking. A line left with one plain run collapses back to bare text.
    for (const r of line.runs || []) delete r.emph;
    if ((line.runs || []).length === 1 && Object.keys(line.runs[0]).join() === 'text') {
      line.text = line.runs[0].text; delete line.runs;
    }
    _hpRunSel = null;
    _hpWriteLines(lines);
    return;
  }
  if (!_hpSplitRun(line, (mid) => ({ text: mid, emph: true }))) return;
  _hpRunSel = null;
  _hpWriteLines(lines);
}

/* Rewrite a line as prefix / selection / suffix, with the caller deciding what the selection
   carries. Returns false when there is no selection to act on. */
function _hpSplitRun(line, makeMid) {
  if (!_hpRunSel || _hpRunSel.end == null) return false;
  const text = _hpRunFlatText(line);
  const s = Math.min(_hpRunSel.start, _hpRunSel.end);
  const e = Math.max(_hpRunSel.start, _hpRunSel.end);
  const runs = [];
  if (text.slice(0, s)) runs.push({ text: text.slice(0, s) });
  const mid = text.slice(s, e + 1);
  if (mid) runs.push(makeMid(mid));
  if (text.slice(e + 1)) runs.push({ text: text.slice(e + 1) });
  if (runs.length > 1 || runs.some((r) => Object.keys(r).length > 1)) {
    line.runs = runs;
    delete line.text;
  } else {
    delete line.runs;
  }
  return true;
}

function _hpApplyRunPalette(i, palette) {
  const lines = _hpLines();
  const line = lines?.[i];
  if (!line) return;
  if (!_hpSplitRun(line, (mid) => (palette ? { text: mid, palette } : { text: mid }))) return;
  _hpRunSel = null;
  _hpWriteLines(lines);
}

// Line-level enums whose absence means "inherit the template's", not "the first option" — unlike
// the global styleSpec editor's `_hpAddKey`, which defaults a newly-added enum key to `options[0]`
// because a styleSpec key with no value would not otherwise exist. A blank line field is meaningful
// here: most lines carry no role, and most inherit the template's face rather than naming their own.
const HP_LINE_BLANK_ENUMS = { role: '未設定', face: 'テンプレートの書体', palette: 'なし（metal/gradient か地の色のまま）' };

function _hpLineControl(i, key, desc, value) {
  const lbl = esc(desc.label || key);
  const setter = (expr) => `_hpSetLine(${i},'${key}',${expr})`;
  let body;
  if (desc.type === 'enum' && key in HP_LINE_BLANK_ENUMS) {
    body = `<select class="form-select" onchange="${setter('this.value')}"><option value="">${esc(HP_LINE_BLANK_ENUMS[key])}</option>`
      + desc.options.map((o) => `<option value="${esc(o)}"${o === value ? ' selected' : ''}>${esc(HP_ROLE_LABELS[o] || o)}</option>`).join('')
      + `</select>`;
  } else if (desc.type === 'range') {
    const v = _hpNum(value ?? (key === 'scale' ? 1 : 0), desc);
    body = `<div class="hp-range"><input type="range" min="${desc.min}" max="${desc.max}" step="${desc.step}" value="${v}"`
      + ` oninput="this.nextElementSibling.value=this.value" onchange="${setter('Number(this.value)')}">`
      + `<input class="form-input hp-num" type="number" min="${desc.min}" max="${desc.max}" step="${desc.step}" value="${v}" onchange="${setter('Number(this.value)')}"></div>`;
  } else if (desc.type === 'colour') {
    const v = typeof value === 'string' && /^#[0-9a-fA-F]{6}$/.test(value) ? value : '#FFFFFF';
    body = `<div class="hp-colour"><input type="color" value="${v}" oninput="${setter('this.value.toUpperCase()')}">`
      + `<input class="form-input hp-mono" type="text" value="${esc(v)}" onchange="${setter('this.value.toUpperCase()')}">`
      + `<button class="act-btn" title="色を外す" onclick="${setter("''")}">既定</button></div>`;
  } else if (desc.type === 'bool') {
    body = `<label class="hp-switch"><input type="checkbox"${value ? ' checked' : ''} onchange="${setter('this.checked')}"> <span>${value ? 'する' : 'しない'}</span></label>`;
  } else if (desc.type === 'string') {
    body = `<input class="form-input" type="text" value="${esc(value ?? '')}" onchange="${setter('this.value')}">`;
  } else if (key === 'glow') {
    /* Glow is an object — colour, radius, opacity — so the generic object branch would send it to
       the JSON. It is also the thing most worth reaching for per line (lighting 「月5万円」 and
       leaving 「副業で」 flat is why the renderer gained per-line glow at all), so it gets real
       controls rather than being the one setting you have to hand-write. */
    const g = (value && typeof value === 'object' && !Array.isArray(value)) ? value : null;
    const col = /^#[0-9a-fA-F]{6}$/.test(g?.color) ? g.color : '#FF3366';
    const em = Number.isFinite(g?.em) ? g.em : 0.24;
    const op = Number.isFinite(g?.opacity) ? g.opacity : 0.6;
    body = g
      ? `<div class="hp-glow">
           <div class="hp-colour">
             <input type="color" value="${col}" oninput="_hpSetGlow(${i},{color:this.value.toUpperCase()})">
             <input class="form-input hp-mono" type="text" value="${esc(col)}" onchange="_hpSetGlow(${i},{color:this.value.toUpperCase()})">
           </div>
           <label class="hp-glow-row"><span>広がり</span>
             <input type="range" min="0.05" max="0.6" step="0.01" value="${em}"
               oninput="this.nextElementSibling.value=this.value" onchange="_hpSetGlow(${i},{em:Number(this.value)})">
             <input class="form-input hp-num" type="number" min="0.05" max="0.6" step="0.01" value="${em}" onchange="_hpSetGlow(${i},{em:Number(this.value)})">
           </label>
           <label class="hp-glow-row"><span>強さ</span>
             <input type="range" min="0.1" max="1" step="0.05" value="${op}"
               oninput="this.nextElementSibling.value=this.value" onchange="_hpSetGlow(${i},{opacity:Number(this.value)})">
             <input class="form-input hp-num" type="number" min="0.1" max="1" step="0.05" value="${op}" onchange="_hpSetGlow(${i},{opacity:Number(this.value)})">
           </label>
           <button class="act-btn" onclick="_hpSetLine(${i},'glow','')">発光をやめる</button>
         </div>`
      : `<button class="act-btn" onclick="_hpSetGlow(${i},{})">この行を光らせる</button>`;
  } else if (desc.type === 'union' && (_hpVocab?.metals || []).length) {
    // The named patterns the renderer resolves. A custom object stays editable in the JSON below.
    const named = typeof value === 'string' ? value : '';
    const custom = value && typeof value !== 'string';
    body = `<select class="form-select" onchange="${setter('this.value')}"><option value="">なし</option>`
      + _hpVocab.metals.map((m) => `<option value="${esc(m)}"${m === named ? ' selected' : ''}>${esc(m)}</option>`).join('')
      + `</select>${custom ? '<div class="hp-ctl-hint">独自の指定あり — 下の JSON で編集</div>' : ''}`;
  } else {
    body = `<div class="hp-ctl-json">下の JSON で編集</div>`;
  }
  return `<div class="hp-ctl"><div class="hp-ctl-head"><span class="hp-ctl-name">${lbl}</span><code class="hp-ctl-key">${key}</code></div>${body}</div>`;
}

function _renderLineForm() {
  const host = document.getElementById('hp-line-form');
  if (!host) return;
  const schema = _hpVocab?.lineSchema;
  if (!schema) { host.innerHTML = ''; return; }

  const lines = _hpLines();
  if (lines === null) {
    host.innerHTML = `<div class="hp-ctl-json">⚠ JSON が不正なため行を表示できません。下の JSON を直すと戻ります。</div>`;
    return;
  }

  host.innerHTML = lines.map((l, i) => {
    const text = String(l?.text ?? '').trim() || '（空の行）';
    const bits = [l?.scale ? `×${l.scale}` : '', l?.color || '', typeof l?.metal === 'string' ? l.metal : '', l?.face || '', l?.palette || ''].filter(Boolean).join(' · ');
    const roleBadge = HP_ROLE_LABELS[l?.role] ? `<span class="hp-line-role">${esc(HP_ROLE_LABELS[l.role])}</span>` : '';
    const open = _hpOpenLine === i;
    const head = `<button class="hp-line-row${open ? ' open' : ''}" onclick="_hpOpenLineRow(${i})">`
      + `${roleBadge}<span class="hp-line-text">${esc(text)}</span><span class="hp-line-meta">${esc(bits)}</span><span class="chev">▶</span></button>`;
    if (!open) return `<div class="hp-line">${head}</div>`;
    const ctls = Object.entries(schema)
      .filter(([k]) => k !== 'runs')
      .map(([k, d]) => _hpLineControl(i, k, d, l?.[k])).join('');
    return `<div class="hp-line">${head}<div class="hp-line-body">${ctls}
      ${_hpRunEditor(i, l)}
      <div class="hp-line-acts">
        <button class="act-btn" onclick="_hpMoveLine(${i},-1)"${i === 0 ? ' disabled' : ''}>↑</button>
        <button class="act-btn" onclick="_hpMoveLine(${i},1)"${i === lines.length - 1 ? ' disabled' : ''}>↓</button>
        <button class="act-btn danger" onclick="_hpRemoveLine(${i})">この行を削除</button>
      </div></div></div>`;
  }).join('')
    + `<button class="act-btn hp-line-add" onclick="_hpAddLine()">＋ 行を追加</button>`;
}

/* ── Tapping the picture ─────────────────────────────────────────────────────
 *
 * Restyling 「買ってよかったモノ。」 meant finding it in a list below the preview and working out
 * which row was which. The renderer now reports where it drew each line and the badge, so the
 * component itself is the control: tap the words, get that component's settings.
 *
 * Boxes arrive in the hero's own 1280×670 coordinates and are placed as percentages, so they stay
 * on their component at whatever width the preview is being shown — which changes with the
 * viewport and, on a phone, with the height cap.
 */
let _hpRegions = null;

function _renderPreviewHits() {
  const host = document.getElementById('hp-preview-hits');
  if (!host) return;
  const r = _hpRegions;
  if (!r?.regions?.length) { host.innerHTML = ''; return; }
  const pc = (v, total) => `${(v / total) * 100}%`;
  host.innerHTML = r.regions.map((x) => {
    const sel = x.kind === 'line' && _hpOpenLine === x.index;
    // A line with a role reads as "タイトル"; one without falls back to its position, which is all
    // there is to say about it until someone assigns one.
    const label = x.kind === 'badge' ? 'バッジ' : (HP_ROLE_LABELS[x.role] || `${x.index + 1}行目`);
    return `<button class="hp-hit${sel ? ' on' : ''}" title="${label}を編集"
      style="left:${pc(x.left, r.width)};top:${pc(x.top, r.height)};width:${pc(x.right - x.left, r.width)};height:${pc(x.bottom - x.top, r.height)}"
      onclick="_hpTapRegion('${x.kind}',${x.index})"><span>${label}</span></button>`;
  }).join('');
}

function _hpTapRegion(kind, index) {
  if (kind === 'line') {
    /* Open the section too. Selecting a row inside a collapsed 見本 would highlight the picture and
       show nothing, which reads as the tap having failed.

       `block: 'start'`, not 'nearest': the always-open スタイル section sits directly above 見本, so
       the opened row is often already partly on screen and 'nearest' would not move at all — which
       reads exactly like a failed tap, except the thing left on screen (スタイル, プリセット全体に
       効く設定) is the one panel that is *not* what got opened, and someone could easily mistake its
       controls for being scoped to the tapped line. Forcing the jump to the top removes that
       ambiguity; a brief flash on the row confirms which one actually opened. */
    const sec = document.getElementById('hp-sec-example');
    if (sec) sec.open = true;
    _hpOpenLineRow(index);
    _renderPreviewHits();
    const row = document.querySelectorAll('#hp-line-form .hp-line-row')[index];
    (row || document.getElementById('hp-line-form'))?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    if (row) {
      row.classList.add('hp-flash');
      setTimeout(() => row.classList.remove('hp-flash'), 900);
    }
  } else {
    const sec = document.getElementById('hp-sec-example');
    if (sec) sec.open = true;
    document.getElementById('hp-example-badge')?.closest('details')?.setAttribute('open', '');
    document.getElementById('hp-example-badge')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }
}

/* Three authored line-sets per preset, one per length, rather than one demo plus three throwaway
 * sample titles.
 *
 * The question this preview answers is "does the style hold up", and that depends almost entirely
 * on how much text arrives — a preset that looks decisive at eight characters can wrap to four
 * cramped lines at thirty. A single sample title used to stand in for that, but the renderer always
 * draws authored `exampleLines` verbatim and never falls back to wrapping a title once any are
 * present (see buildOverlaySvg's `authored` branch) — so the sample-title buttons could not
 * actually show what they claimed to. Each button now switches to its own real, editable line-set
 * instead: the buttons and the content are the same thing, so there is nothing left for them to
 * silently fail to affect.
 *
 * `_hpVariants` holds all three; `#hp-example-lines` (and everything downstream of `_hpLines()`)
 * always holds the *current* one, so the whole line-editor is unaware anything changed underneath
 * it. Switching tabs just flushes the outgoing variant and loads the incoming one into that slot. */
const HP_VARIANT_KEYS = ['short', 'standard', 'long'];
const HP_VARIANT_LABELS = { short: '短い', standard: '標準', long: '長い' };
let _hpVariants = { short: [], standard: [], long: [] };
let _hpVariant = 'standard';

function _hpSetSample(i) {
  const key = HP_VARIANT_KEYS[i];
  if (!key) return;
  const outgoing = _hpLines();
  if (outgoing !== null) _hpVariants[_hpVariant] = outgoing;
  _hpVariant = key;
  _hpOpenLine = null;
  document.getElementById('hp-example-lines').value = JSON.stringify(_hpVariants[key] || [], null, 2);
  _renderLineForm();
  _renderSampleTabs();
  _renderStyleForm();
  _syncHpSummaries();
  _debouncedPreview();
}

function _renderSampleTabs() {
  const host = document.getElementById('hp-sample-tabs');
  if (!host) return;
  host.innerHTML = HP_VARIANT_KEYS.map((key, i) => {
    const lines = key === _hpVariant ? (_hpLines() || []) : (_hpVariants[key] || []);
    const chars = lines.reduce((n, l) => n + String(l?.text ?? '').length, 0);
    return `<button class="hp-sample${key === _hpVariant ? ' on' : ''}" onclick="_hpSetSample(${i})">${esc(HP_VARIANT_LABELS[key])}<span>${chars}字</span></button>`;
  }).join('');
}

let _previewTimer = null;
function _debouncedPreview() {
  clearTimeout(_previewTimer);
  _previewTimer = setTimeout(_refreshPreview, 1000);
}

/* What each collapsed section is holding.
 *
 * The point of the accordion is that the panel answers "how is this preset configured" without
 * expanding anything — a section that collapses to nothing but its own title has hidden the
 * information rather than organised it. So each summary carries the value a reader would open the
 * section to check.
 *
 * Style is summarised by the keys the spec actually sets, not by the JSON: 「face, strokes, glows」
 * is the shape of the design, whereas 240 characters of JSON truncated at the pill's width tells
 * you nothing. Invalid JSON says so rather than showing a stale summary, since a spec that will not
 * parse is the single most useful thing to know before pressing save.
 */
function _syncHpSummaries() {
  const val = (id) => document.getElementById(id)?.value?.trim() ?? '';
  const set = (id, text) => { const el = document.getElementById(id); if (el) el.textContent = text; };

  const id = val('hp-id');
  const tpl = val('hp-template-id');
  set('hp-sum-basic', [id || '（ID未設定）', tpl].filter(Boolean).join(' · '));

  const spec = val('hp-style-spec');
  if (!spec) set('hp-sum-style', '未設定');
  else {
    try {
      const keys = Object.keys(JSON.parse(spec));
      set('hp-sum-style', keys.length ? `${keys.length}項目: ${keys.slice(0, 3).join(', ')}${keys.length > 3 ? '…' : ''}` : '空');
    } catch { set('hp-sum-style', '⚠ JSONが不正'); }
  }

  const count = (raw) => { try { const v = JSON.parse(raw); return Array.isArray(v) ? v.length : (v ? 1 : 0); } catch { return null; } };
  const lines = val('hp-example-lines') ? count(val('hp-example-lines')) : 0;
  const badge = val('hp-example-badge') ? count(val('hp-example-badge')) : 0;
  set('hp-sum-example', lines === null || badge === null
    ? '⚠ JSONが不正'
    : (lines || badge ? `${lines}行${badge ? ' + バッジ' : ''}` : 'なし'));
}

async function _refreshPreview() {
  clearTimeout(_previewTimer);
  const imgEl      = document.getElementById('hp-preview-img');
  const spinEl     = document.getElementById('hp-preview-spinner');
  const placEl     = document.getElementById('hp-preview-placeholder');
  const errEl      = document.getElementById('hp-preview-error');
  if (!imgEl) return;

  const templateId = document.getElementById('hp-template-id')?.value || 'photo_scrim';
  const rawSpec    = document.getElementById('hp-style-spec')?.value.trim() || '{}';
  const rawLines   = document.getElementById('hp-example-lines')?.value.trim() || '[]';
  const rawBadge   = document.getElementById('hp-example-badge')?.value.trim() || '';
  // Only reached if the active variant's lines are empty — the renderer always prefers authored
  // lines and falls back to wrapping this title otherwise (see buildOverlaySvg's `authored` branch).
  const article    = document.getElementById('hp-name')?.value.trim() || 'サンプル見出し';

  let styleSpec, lines, badge;
  try { styleSpec = JSON.parse(rawSpec); } catch { errEl.textContent = 'styleSpec が不正な JSON'; errEl.style.display = ''; return; }
  try { lines = rawLines ? JSON.parse(rawLines) : []; } catch { errEl.textContent = 'exampleLines が不正な JSON'; errEl.style.display = ''; return; }
  try { badge = rawBadge ? JSON.parse(rawBadge) : null; } catch { errEl.textContent = 'exampleBadge が不正な JSON'; errEl.style.display = ''; return; }

  errEl.style.display = 'none';
  spinEl.style.display = 'flex';
  placEl.style.display = 'none';

  try {
    const res = await fetch(apiUrl('/api/hero-presets/preview'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ..._authHeaders() },
      body: JSON.stringify({ templateId, styleSpec, lines, badge: badge || undefined, article }),
    });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      errEl.textContent = data.error || `Error ${res.status}`;
      errEl.style.display = '';
      spinEl.style.display = 'none';
      return;
    }
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const old = imgEl.src;
    imgEl.src = url;
    imgEl.style.display = '';
    if (old.startsWith('blob:')) URL.revokeObjectURL(old);
    /* Where each component landed, so the picture itself is the control surface.
       The header is only readable because the API exposes it through CORS — without that the
       browser receives it and refuses to hand it over, which looks exactly like the server not
       having sent it. */
    try { _hpRegions = JSON.parse(res.headers.get('X-Hero-Regions') || 'null'); } catch { _hpRegions = null; }
    _renderPreviewHits();
  } catch (e) {
    errEl.textContent = e.message;
    errEl.style.display = '';
  } finally {
    spinEl.style.display = 'none';
  }
}

async function _saveHeroPreset() {
  const errEl = document.getElementById('hp-editor-error');
  errEl.style.display = 'none';

  const id          = document.getElementById('hp-id').value.trim();
  const name        = document.getElementById('hp-name').value.trim();
  const mood        = document.getElementById('hp-mood').value.split(',').map(s => s.trim()).filter(Boolean);
  const description = document.getElementById('hp-description').value.trim();
  /* Deliberately not read into the payload. The selector below the preview chooses what ground to
     *draw the sample on*; it is not a property of the style. A text style that pinned a background
     would outrank each article's own picture everywhere it was applied. */
  const rawSpec     = document.getElementById('hp-style-spec').value.trim();
  const rawLines    = document.getElementById('hp-example-lines').value.trim();
  const rawBadge    = document.getElementById('hp-example-badge').value.trim();

  let styleSpec, activeLines, exampleBadge;
  try { styleSpec = JSON.parse(rawSpec); } catch { errEl.textContent = 'styleSpec が不正な JSON です'; errEl.style.display = ''; return; }
  try { activeLines = rawLines ? JSON.parse(rawLines) : []; } catch { errEl.textContent = 'exampleLines が不正な JSON です'; errEl.style.display = ''; return; }
  try { exampleBadge = rawBadge ? JSON.parse(rawBadge) : null; } catch { errEl.textContent = 'exampleBadge が不正な JSON です'; errEl.style.display = ''; return; }
  // The textarea only ever holds the currently selected length's lines; the other two live in
  // memory until now, when all three are assembled into what actually gets saved.
  _hpVariants[_hpVariant] = activeLines;
  const exampleLines = { short: _hpVariants.short || [], standard: _hpVariants.standard || [], long: _hpVariants.long || [] };

  const isNew = _hpEditingId === null;
  const url   = isNew ? apiUrl('/api/hero-presets') : apiUrl(`/api/hero-presets/${_hpEditingId}`);
  const method = isNew ? 'POST' : 'PATCH';
  const body  = isNew
    ? { id, name, mood, description, styleSpec, exampleLines, exampleBadge }
    : { name, mood, description, styleSpec, exampleLines, exampleBadge };

  try {
    const res = await fetch(url, { method, headers: { ...{ 'Content-Type': 'application/json' }, ..._authHeaders() }, body: JSON.stringify(body) });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) { errEl.textContent = data.error || `Error ${res.status}`; errEl.style.display = ''; return; }
    showToast('保存しました', 'success');
    _closeHeroPresetEditor();
    await _loadHeroPresets();
  } catch (e) {
    errEl.textContent = e.message;
    errEl.style.display = '';
  }
}

async function _deleteHeroPreset(id) {
  if (!confirm(`スタイル「${id}」を削除しますか？`)) return;
  try {
    const res = await fetch(apiUrl(`/api/hero-presets/${id}`), { method: 'DELETE', headers: _authHeaders() });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) { showToast(data.error || `Error ${res.status}`, 'error'); return; }
    showToast('削除しました', 'success');
    /* Remove the one card, rather than reloading the tab.
       `_loadHeroPresets()` refetches the catalogue and re-renders every card, which also throws
       away all the drawn samples and re-requests four renders per card — so deleting one entry
       repainted the whole screen and scrolled the operator back to the top. Nothing else on screen
       depends on this row, so nothing else needs to move. */
    _heroPresets = _heroPresets.filter((x) => x.id !== id);
    document.querySelector(`.hp-shot-grid[data-preset-id="${CSS.escape(id)}"]`)?.closest('.hp-card')?.remove();
  } catch (e) {
    showToast(e.message, 'error');
  }
}

// ─── End Hero Image Presets ───────────────────────────────────────────────────

/* ─── Image prompt recipes ─────────────────────────────────────────────────────
 *
 * A hero preset says how the *type* is drawn; a recipe says what the *picture* is. The library and
 * its approval loop have existed on the server since before this page did — the recipes were only
 * reachable through Discord cards and a category's `visual.imagePrompt` field, so there was no
 * screen on which to see what the catalogue contained.
 *
 * The samples are the substance of the card. A recipe's text ("cinematic, low-key, 35mm") reads as
 * plausible for almost any look, and the only honest way to judge one is to see three pictures it
 * produced and ask whether they belong to the same publication.
 */
let _imagePrompts = [];

async function _loadImagePrompts() {
  const listEl = document.getElementById('image-prompts-list');
  if (!listEl) return;
  /* Only an empty list shows 読み込み中. Swapping a full list for one line collapsed the page, so
     every refresh after an action (却下・承認・見本) threw the operator back to the top card. */
  if (!listEl.querySelector('.hp-card')) {
    listEl.className = '';
    listEl.innerHTML = '<div style="font-size:11px;color:var(--m);padding:12px">読み込み中…</div>';
  }
  try {
    const res = await fetch(apiUrl('/api/image-prompts'), { headers: _authHeaders() });
    if (res.status === 401) { _handleUnauthorized(); return; }
    if (!res.ok) { listEl.innerHTML = `<div style="font-size:11px;color:var(--error);padding:12px">Error ${res.status}</div>`; return; }
    const data = await res.json();
    _imagePrompts = data.recipes || [];
    // Recipes a live magazine uses count as approved (same rule as recipe-samples.js).
    const cats = await _ensureCategoriesForPreview().catch(() => []);
    _ipInUse = new Set(cats.filter((c) => c.status === 'active')
      .flatMap((c) => [c.visual?.imagePrompt, c.visual?.figurePrompt]).filter(Boolean));
    _renderImagePrompts();
  } catch (e) {
    listEl.innerHTML = `<div style="font-size:11px;color:var(--error);padding:12px">${esc(e.message)}</div>`;
  }
}

/* The catalogue as the category picker needs it. Same shape and same reason as
   `_ensureHeroPresets` — the picker lives on カテゴリ, the list belongs to this page. */
async function _ensureImagePrompts() {
  if (_imagePrompts.length) return _imagePrompts;
  const res = await fetch(apiUrl('/api/image-prompts'), { headers: _authHeaders() }).catch(() => null);
  if (res?.ok) _imagePrompts = (await res.json().catch(() => ({})))?.recipes || [];
  return _imagePrompts;
}

function _renderImagePrompts() {
  const listEl = document.getElementById('image-prompts-list');
  if (!listEl) return;
  // A rejected suggestion is gone from the list: it was a question, and the answer was no.
  const shown = _imagePrompts.filter((r) => r.approval?.status !== 'rejected');
  if (!shown.length) {
    listEl.className = '';
    listEl.innerHTML = '<div style="font-size:11px;color:var(--m);padding:12px">レシピがありません</div>';
    return;
  }
  listEl.className = 'hp-card-grid';
  // Switched-off recipes go last: they are kept for reference, not offered.
  const ordered = [...shown].sort((a, b) => (a.enabled === false) - (b.enabled === false));
  listEl.innerHTML = ordered.map(_imagePromptCard).join('');
}

const _IP_KIND = { hero: '見出し画像', figure: '図解' };
// Where the picture comes from: drawn from nothing, a real photo found for the article, or one restyled.
const _IP_SOURCE = { ai: 'AIで描く', web: '実写を探す', web_then_stylise: '実写を加工' };
// A tag keeps its colour everywhere it appears: hue from the word itself.
const _tagHue = (s) => { let h = 0; for (const ch of String(s)) h = (h * 31 + ch.codePointAt(0)) % 360; return h; };

// The standard sample subjects — same order as knowledge/recipe-samples.js STANDARD_SUBJECTS.
const _IP_SUBJECTS = ['人物', '風景', 'もの', '文字'];
let _ipInUse = new Set();
const _ipShots = (r) => (Array.isArray(r.samples) ? r.samples.filter((s) => s?.url) : []);

function _imagePromptCard(r) {
  const ap = _presetApproval(r);
  const off = r.enabled === false;
  const samples = _ipShots(r);
  const keywords = (r.keywords || []).slice(0, 6).map((k) => `<span class="cat-chip">${esc(k)}</span>`).join('');
  const isApproved = ap.label === '承認済';
  /* Only what a Japanese operator actually reads: `spec`'s values are the English prompt fragments
     sent straight to the image model ("Hyper-photorealistic documentary photography of..."), and
     showing them here was the generator's input leaking into the card meant for judging its
     output — the same leak image-curator's own doc comment warns against for the Discord card. The
     Japanese description is the recipe's content as far as this display is concerned. */
  // Same rule as knowledge/recipe-samples.js isRecipeApproved: no record = a suggestion → one picture.
  const approved = r.approval?.status === 'approved' || (!r.approval?.status && (!!r.isSystem || _ipInUse.has(r.id)));
  const rejected = r.approval?.status === 'rejected';
  const nm = r.name || r.id;
  /* One command per swipe direction. Left takes away (却下 for a suggestion, else 削除, or 無効化 for
     a system entry that cannot be deleted); right is the other decision (承認, or 無効化／有効化). */
  const leftIs = !approved && !rejected ? '却下' : !r.isSystem ? '削除' : 'toggle';
  const acts = _actCard(`ip:${r.id}`, {
    title: r.name || r.id,
    primary: { label: '編集', run: () => _openRecipeEditor(r.id) },
    items: [
      { label: samples.length ? '見本を作り直す' : '見本を作る', short: '見本', hint: '人物・風景・もの・文字の4枚を作り直す（承認前は1枚・画像生成が走ります）', run: () => _genImagePromptSamples(r.id) },
      ...(samples.length ? [{ label: isApproved ? '相談する' : '承認へ', hint: 'Discord に承認カードを送る', run: () => _proposeImagePrompt(r.id) }] : []),
      ...(approved ? [] : [{ label: '承認', swipe: 'right', hint: '画風として使えるようにし、4枚の見本を作る', run: () => _decideImagePrompt(r.id, 'approved') }]),
      ...(approved || rejected ? [] : [{ label: '却下', swipe: 'left', ask: `「${nm}」の提案を却下しますか？`, hint: '提案を却下する', run: () => _decideImagePrompt(r.id, 'rejected') }]),
      { label: off ? '有効化' : '無効化', swipe: leftIs === 'toggle' ? (off ? 'right' : 'left') : (approved ? 'right' : undefined),
        ask: off ? '' : `「${nm}」を無効にしますか？`, hint: off ? '記事の生成で選ばれるようにする' : '記事の生成で選ばれなくする', run: () => _toggleImagePrompt(r.id, off) },
      ...(!r.isSystem ? [{ label: '削除', danger: true, swipe: leftIs === '削除' ? 'left' : undefined, hint: '使っていたマガジンは自動に戻ります', run: () => _deleteImagePrompt(r.id) }] : []),
    ],
  });
  /* The pictures are the card, and only real ones (P3: colour means status, so no coloured or grey
     stand-in blocks). An approved 画風 shows the standard subjects it has (人物・風景・もの・文字),
     the server fills the rest in by itself; a suggestion shows the one picture it was proposed with.
     Until a picture made under another label is replaced, it stands in for the first gap. With no
     picture at all the card is a plain glass tile carrying the style's name. */
  const words = (r.keywords || []).filter((k) => /[^\x00-\x7F]/.test(k)).slice(0, 4);
  const spare = samples.filter((x) => !_IP_SUBJECTS.includes(x.label));
  const gaps = _IP_SUBJECTS.filter((l) => !samples.some((x) => x.label === l));
  const shots = approved
    ? _IP_SUBJECTS.map((label) => ({ label, s: samples.find((x) => x.label === label) || spare[gaps.indexOf(label)] })).filter((x) => x.s)
    : samples.slice(0, 1).map((s) => ({ label: '', s }));
  return `<div class="hp-card sw-card${off ? ' is-off' : ''}" data-ip-gen="${esc(r.id)}" ${acts.attrs}>${acts.strip}<div class="sw-card-in">
    <div class="ip-shots${shots.length === 1 ? ' is-single' : ''}">
      ${shots.length ? shots.map(({ label, s }) =>
    `<figure class="ip-shot"><img src="${esc(s.url)}" alt="${esc(label)}" loading="lazy" onclick="_openLightbox('${esc(s.url)}','${esc(label)}')">${label && s.label === label ? `<figcaption>${label}</figcaption>` : ''}</figure>`).join('')
    : `<div class="ip-shot ip-shot-name"><span>${_jaWrap(_nickname(r.name, r.id))}</span><small>見本はまだありません</small></div>`}
    </div>
    <div class="hp-card-body">
      <div class="hp-card-name" title="${esc(r.id)}">${_jaWrap(_nickname(r.name, r.id))}</div>
      ${r.description ? `<div class="hp-card-desc">${esc(r.description)}</div>` : ''}
      <div class="hp-card-chips">
        <select class="cat-in is-chip" title="絵の出所。Web画像を選ぶと記事の生成時に実写真を探します"
          onchange="_setImagePromptSourceMode('${esc(r.id)}',this.value)" onclick="event.stopPropagation()">
          ${Object.entries(_IP_SOURCE).map(([v, label]) =>
            `<option value="${v}"${r.sourceMode === v ? ' selected' : ''}>${esc(label)}</option>`).join('')}
        </select>
        ${!approved ? `<span class="ws-tag ${rejected ? 'is-bad' : 'is-run'}">${rejected ? '却下' : '提案'}</span>` : ''}
        ${off ? '<span class="ws-tag">無効</span>' : ''}
        ${words.map((k) => `<span class="cat-chip">${esc(k)}</span>`).join('')}
      </div>
    </div>
    ${/* A suggestion's one button is 承認; 却下 and 編集 are in 詳細 ›. */ ''}
    ${approved || rejected
      ? _hpCardActs(`ip:${r.id}`, '編集', `_openRecipeEditor('${esc(r.id)}')`)
      : _hpCardActs(`ip:${r.id}`, '承認', `_decideImagePrompt('${esc(r.id)}','approved')`)}
    ${off && r.isSystem
      ? '<div class="hp-card-note">既定の画風は削除できません。無効のままにしておけば選ばれません。</div>' : ''}
  </div></div>`;
}

/* Generating costs real image calls and takes tens of seconds, so the button says so and stays
   disabled for the duration — a second tap would spend the quota twice for the same three
   pictures. */
// Bare request, shared by the single-card button and the bulk runner below — the two differ only
// in how they report progress, not in what they ask the server to do.
async function _requestImagePromptSamples(id, { fill = false } = {}) {
  const res = await fetch(apiUrl(`/api/image-prompts/${id}/samples`), {
    method: 'POST', headers: { ..._authHeaders(), 'Content-Type': 'application/json' }, body: JSON.stringify({ fill }),
  }).catch(() => null);
  if (res?.ok) return { ok: true };
  const err = await res?.json().catch(() => ({}));
  return { ok: false, error: err?.error || `Error ${res?.status ?? '—'}` };
}

/* Fill up to three, keeping the samples a recipe already has (the server's `fill` mode). */
/* Approving makes it a full entry: the server fills its four standard samples within the hour. */
async function _decideImagePrompt(id, status) {
  const res = await fetch(apiUrl(`/api/image-prompts/${id}/approval`), {
    method: 'POST', headers: { ..._authHeaders(), 'Content-Type': 'application/json' }, body: JSON.stringify({ status }),
  }).catch(() => null);
  if (!res?.ok) { showToast('反映できませんでした', 'error'); return; }
  showToast(status === 'approved' ? '承認しました。人物・風景・もの・文字の見本を1時間以内に作ります' : '却下しました', 'success');
  if (status === 'rejected') {
    // Drop the one card where it is; the rest of the list stays put.
    _imagePrompts = _imagePrompts.map((x) => (x.id === id ? { ...x, approval: { ...(x.approval || {}), status } } : x));
    document.querySelector(`.hp-card[data-ip-gen="${CSS.escape(id)}"]`)?.remove();
    return;
  }
  _loadImagePrompts();
}

function _fillImagePromptSamples(id) {
  const r = _imagePrompts.find((x) => x.id === id);
  const n = 3 - _ipShots(r || {}).length;
  if (n <= 0) return;
  showConfirm(`「${r?.name || id}」の見本をあと${n}枚作ります（画像生成の課金・1分ほど）。今ある見本は残します。`, async () => {
    const card = document.querySelector(`#image-prompts-list [data-ip-gen="${CSS.escape(id)}"]`);
    card?.classList.add('is-busy');
    const res = await _requestImagePromptSamples(id, { fill: true });
    card?.classList.remove('is-busy');
    showToast(res.ok ? '見本を足しました' : (res.error || '見本を作れませんでした'), res.ok ? 'success' : 'error');
    if (res.ok) _loadImagePrompts();
  });
}

function _fillAllImagePromptSamples() {
  const short = _imagePrompts.filter((r) => r.enabled !== false && _ipShots(r).length < 3);
  const missing = short.reduce((n, r) => n + 3 - _ipShots(r).length, 0);
  showConfirm(`${short.length}件の画風に、見本をあと計${missing}枚作ります（画像生成の課金・1件1分ほど）。今ある見本は残します。`, async () => {
    const btn = document.getElementById('ip-fill-all');
    let done = 0, failed = 0;
    for (const r of short) {
      if (btn) { btn.disabled = true; btn.textContent = `作成中 ${done + failed + 1}/${short.length}…`; }
      const res = await _requestImagePromptSamples(r.id, { fill: true });
      res.ok ? done++ : failed++;
    }
    showToast(`見本を足しました：${done}件${failed ? `（失敗 ${failed}件）` : ''}`, failed ? 'error' : 'success');
    _loadImagePrompts();
  });
}

function _genImagePromptSamples(id) { _genImagePromptSamplesNow(id); }

async function _genImagePromptSamplesNow(id) {
  const card = document.querySelector(`#image-prompts-list [data-ip-gen="${CSS.escape(id)}"]`);
  card?.classList.add('is-busy');
  showToast('見本を生成しています…（1分ほどかかります）', 'info');
  const r = await _requestImagePromptSamples(id);
  if (!r.ok) {
    showToast(r.error || '見本を生成できませんでした', 'error');
    card?.classList.remove('is-busy');
    return;
  }
  showToast('見本を保存しました', 'success');
  _loadImagePrompts();
}


/* The recipe editor. What the reference-image flow drafts, corrected by hand — or a recipe
   written from nothing. Read first, edit on tap: recipes are rarely edited, so each section shows
   its text and becomes a field only when tapped, and every change saves itself (no save button).
   Spec fields are the prompt fragments themselves; name and description are what the list and
   the category picker show. */
const _IP_SPEC = [
  ['style', '作風', '例: 35mmフィルムの映画の一場面。浅い被写界深度'],
  ['composition', '構図', '例: 主役は右の三分の一。左に見出し用の余白を大きく空ける'],
  ['lighting', '光', '例: 濡れた路面に映るネオン。マゼンタとシアンの輪郭光'],
  ['camera', 'カメラ', '例: 50mm、目線の高さ'],
  ['color_restriction', '色の制約', '例: ティールとオレンジだけ。真っ黒は使わない'],
  ['texture', '質感', '例: 細かいフィルムの粒子'],
  ['mood', '雰囲気', '例: 孤独、深夜、静か'],
];
let _ipEditingId = null;
let _ipDraft = null;       // { name, description, spec } — the text sections
let _ipSaveTimer = null;
let _ipSaved = false;      // anything written while open → reload the list on close

function _ipSecHtml(k, label, value, ph, sub = '') {
  return `<div class="ip-sec" data-k="${k}" onclick="_ipSecEdit(this)">
      <div class="cat-label">${label}${sub ? `<small class="ip-sub">${sub}</small>` : ''}</div>
      <div class="ip-sec-v" data-ph="${esc(ph)}">${value ? esc(value) : `<span class="ip-sec-ph">${esc(ph)}</span>`}</div>
    </div>`;
}
const _ipGet = (k) => (k.startsWith('spec.') ? _ipDraft.spec[k.slice(5)] : _ipDraft[k]) || '';
function _ipSet(k, v) { if (k.startsWith('spec.')) _ipDraft.spec[k.slice(5)] = v; else _ipDraft[k] = v; }

function _ipSecEdit(el) {
  if (el.classList.contains('editing')) return;
  const k = el.dataset.k, view = el.querySelector('.ip-sec-v');
  el.classList.add('editing');
  const single = k === 'name';
  const f = document.createElement(single ? 'input' : 'textarea');
  f.className = 'cat-in';
  f.value = _ipGet(k);
  f.placeholder = view.dataset.ph;
  if (single) f.maxLength = 60; else if (k === 'description') f.maxLength = 300;
  const fit = () => { if (!single) { f.style.height = 'auto'; f.style.height = `${f.scrollHeight + 2}px`; } };
  f.oninput = fit;
  f.onblur = () => {
    const v = f.value.trim();
    el.classList.remove('editing');
    if (k === 'name' && !v && _ipEditingId) { f.replaceWith(view); return; }  // a name can't be blanked
    const changed = v !== _ipGet(k);
    _ipSet(k, v);
    view.innerHTML = v ? esc(v) : `<span class="ip-sec-ph">${esc(view.dataset.ph)}</span>`;
    f.replaceWith(view);
    if (k === 'name') _ipTitle();
    if (changed) _ipQueueSave();
  };
  if (single) f.onkeydown = (ev) => { if (ev.key === 'Enter' && !ev.isComposing) f.blur(); };
  view.replaceWith(f);
  fit();
  f.focus();
}
function _ipTitle() {
  document.getElementById('ip-edit-title').textContent = _ipEditingId ? (_ipDraft.name || _ipEditingId) : '画風を空から書く';
}
function _ipState(text, err = false) {
  const el = document.getElementById('ip-edit-state');
  el.textContent = text;
  el.classList.toggle('err', err);
}

function _openRecipeEditor(id = null) {
  const r = id ? (_imagePrompts || []).find((x) => x.id === id) : null;
  if (id && !r) return;
  _ipEditingId = id;
  _ipSaved = false;
  clearTimeout(_ipSaveTimer);
  _ipDraft = { name: r?.name || '', description: r?.description || '', spec: { ...(r?.spec || {}) } };
  const $ = (k) => document.getElementById(`ip-edit-${k}`);
  _ipTitle();
  _ipState('');
  $('idrow').style.display = r ? 'none' : '';
  $('id').value = r?.id || '';
  $('head').innerHTML = _ipSecHtml('name', '名前', _ipDraft.name, '例: シネマ：ネオン香港')
    + _ipSecHtml('description', '説明', _ipDraft.description, 'どんな絵になるか、どの記事に向くか');
  $('spec').innerHTML = _IP_SPEC.map(([k, label, ph]) => _ipSecHtml(`spec.${k}`, label, _ipDraft.spec[k], ph)).join('');
  _ipTags('negative', r?.negative || []);
  _ipTags('keywords', r?.keywords || []);
  $('centered').checked = r?.centeredSubject === true;
  // Variation: the server's defaults when the recipe has none yet.
  _ipVar = { chaos: 60, stylize: 50, weird: 10, people: 'auto', styleRef: 'low', raw: false, ...(r?.variation || {}) };
  _ipVarDraw();
  document.getElementById('ip-var-beautify').checked = _ipVar.raw !== true;
  document.getElementById('ip-edit-modal').classList.add('open');
  document.querySelector('#ip-edit-modal .ip-edit').scrollTop = 0;
  if (!r) $('id').focus();
}

/* Tags: shown as plain chips; tap the box to edit — type, Enter (or 、/,) adds, × removes,
   Backspace on an empty field takes the last one. Leaving the box saves. */
function _ipTags(k, values) {
  const box = document.getElementById(`ip-tags-${k}`);
  box._vals = [...values];
  box._editing = false;
  const draw = () => {
    box.classList.toggle('editing', box._editing);
    if (!box._editing) {
      box.innerHTML = box._vals.length
        ? box._vals.map((v) => `<span class="ip-tag">${esc(v)}</span>`).join('')
        : `<span class="ip-sec-ph">${esc(box.dataset.ph)}</span>`;
      return;
    }
    box.innerHTML = box._vals.map((v, i) => `<span class="ip-tag">${esc(v)}<button type="button" aria-label="${esc(v)}を外す" onmousedown="event.preventDefault()" onclick="event.stopPropagation();_ipTagDel('${k}',${i})">×</button></span>`).join('')
      + `<input type="text" class="ip-tag-in" placeholder="${box._vals.length ? '追加' : esc(box.dataset.ph)}" enterkeyhint="done">`;
    const inp = box.querySelector('input');
    inp.onkeydown = (ev) => {
      if ((ev.key === 'Enter' || ev.key === '、' || ev.key === ',') && !ev.isComposing) {
        ev.preventDefault();
        const v = inp.value.replace(/[、,]/g, '').trim();
        if (v && !box._vals.includes(v)) { box._vals.push(v); draw(); box.querySelector('input').focus(); }
        else inp.value = '';
      } else if (ev.key === 'Backspace' && !inp.value && box._vals.length) { box._vals.pop(); draw(); box.querySelector('input').focus(); }
    };
    inp.onblur = () => {
      const v = inp.value.trim();
      if (v && !box._vals.includes(v)) box._vals.push(v);
      box._editing = false;
      draw();
      if (box._vals.join('\n') !== box._was) _ipQueueSave();
    };
  };
  box.onclick = () => {
    if (box._editing) { box.querySelector('input')?.focus(); return; }
    box._editing = true;
    box._was = box._vals.join('\n');
    draw();
    box.querySelector('input').focus();
  };
  box._draw = draw;
  draw();
}
function _ipTagDel(k, i) {
  const box = document.getElementById(`ip-tags-${k}`);
  box._vals.splice(i, 1);
  box._draw();
  box.querySelector('input')?.focus();
}
function _ipTagVals(k) { return [...document.getElementById(`ip-tags-${k}`)._vals]; }
/* Five steps between two plain ends, like a personality test: bigger circles at the ends. */
let _ipVar = null;
const _IP_STEPS = [0, 25, 50, 75, 100];
function _ipVarDraw() {
  document.querySelectorAll('#ip-edit-var .ip-scale').forEach((el) => {
    const k = el.dataset.k, cur = _IP_STEPS.reduce((a, b) => (Math.abs(b - _ipVar[k]) < Math.abs(a - _ipVar[k]) ? b : a));
    el.querySelector('.ip-dots').innerHTML = _IP_STEPS.map((v, i) => `<button type="button" class="ip-dot s${i}${v === cur ? ' on' : ''}" aria-pressed="${v === cur}" aria-label="${i + 1}/5" onclick="_ipVar.${k}=${v};_ipVarDraw();_ipQueueSave()"></button>`).join('');
  });
  document.querySelectorAll('#ip-edit-var .ip-seg').forEach((el) => {
    el.querySelectorAll('button').forEach((b) => {
      b.classList.toggle('on', b.dataset.v === _ipVar[el.dataset.k]);
      b.type = 'button';
      b.onclick = () => { _ipVar[el.dataset.k] = b.dataset.v; _ipVarDraw(); _ipQueueSave(); };
    });
  });
}

function _closeRecipeEditor() {
  // Whatever field is still open commits (its blur queues a save), then the queue flushes.
  document.activeElement?.blur?.();
  if (_ipSaveTimer) { clearTimeout(_ipSaveTimer); _ipSaveTimer = null; _saveRecipe(); }
  document.getElementById('ip-edit-modal')?.classList.remove('open');
  if (_ipSaved) _loadImagePrompts();
}

function _ipQueueSave() {
  clearTimeout(_ipSaveTimer);
  _ipSaveTimer = setTimeout(() => { _ipSaveTimer = null; _saveRecipe(); }, 400);
}

/* Writes the whole recipe. A new one is created the first time it has an ID, a name and a 作風;
   until then nothing is sent and the header says what is missing. */
async function _saveRecipe() {
  const id = _ipEditingId || (document.getElementById('ip-edit-id').value || '').trim();
  const isNew = !_ipEditingId;
  if (isNew) {
    if (!/^[a-z0-9][a-z0-9-]{1,58}$/.test(id)) { _ipState('IDを英小文字・数字・ハイフンで入れると保存されます'); return; }
    if ((_imagePrompts || []).some((x) => x.id === id)) { _ipState('そのIDはすでに使われています', true); return; }
    if (!_ipDraft.name || !_ipDraft.spec.style) { _ipState('名前と作風を書くと保存されます'); return; }
  } else if (!_ipDraft.spec.style) { _ipState('作風が空のままでは保存できません', true); return; }
  /* Every field, blanks included: the server merges nested fields, so a field left out would keep
     its old text rather than be cleared. renderPrompt skips empty ones. */
  const spec = Object.fromEntries(_IP_SPEC.map(([k]) => [k, (_ipDraft.spec[k] || '').trim()]));
  const body = {
    name: _ipDraft.name, description: _ipDraft.description, spec,
    negative: _ipTagVals('negative'),
    keywords: _ipTagVals('keywords'),
    centeredSubject: document.getElementById('ip-edit-centered').checked,
    variation: { ..._ipVar, raw: !document.getElementById('ip-var-beautify').checked },
    ...(isNew ? { kind: 'hero', sourceMode: 'ai', enabled: true } : {}),
  };
  _ipState('保存中…');
  const res = await fetch(apiUrl(`/api/image-prompts/${encodeURIComponent(id)}`), {
    method: 'PUT', headers: { ..._authHeaders(), 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  }).catch(() => null);
  if (!res?.ok) {
    const err = await res?.json().catch(() => ({}));
    _ipState(err?.error || `保存できませんでした（${res?.status ?? '通信エラー'}）`, true);
    return;
  }
  _ipSaved = true;
  // Keep the open list's copy current, so reopening shows what was just written.
  const local = (_imagePrompts || []).find((x) => x.id === id);
  if (local) Object.assign(local, body);
  if (isNew) {
    _ipEditingId = id;
    document.getElementById('ip-edit-idrow').style.display = 'none';
    (_imagePrompts || []).push({ id, ...body });
    _ipTitle();
    showToast('レシピを作りました。「見本を作る」で見た目を確かめられます', 'success');
  }
  _ipState('保存しました');
}

async function _toggleImagePrompt(id, currentlyOff) {
  const res = await fetch(apiUrl(`/api/image-prompts/${id}`), {
    method: 'PUT', headers: { ..._authHeaders(), 'Content-Type': 'application/json' },
    body: JSON.stringify({ enabled: !!currentlyOff }),
  }).catch(() => null);
  if (!res?.ok) { showToast('切り替えに失敗しました', 'error'); return; }
  showToast(currentlyOff ? '有効にしました。' : '無効にしました。記事の生成時に選ばれなくなります。', 'success');
  _loadImagePrompts();
}

async function _setImagePromptSourceMode(id, sourceMode) {
  const res = await fetch(apiUrl(`/api/image-prompts/${id}`), {
    method: 'PUT', headers: { ..._authHeaders(), 'Content-Type': 'application/json' },
    body: JSON.stringify({ sourceMode }),
  }).catch(() => null);
  if (!res?.ok) { showToast('絵の出所を変更できませんでした', 'error'); _loadImagePrompts(); return; }
  showToast(`絵の出所を「${esc(_IP_SOURCE[sourceMode] || sourceMode)}」にしました`, 'success');
  const r = (_imagePrompts || []).find((x) => x.id === id);
  if (r) r.sourceMode = sourceMode; // avoid a full reload moving the operator's scroll position
}

async function _deleteImagePrompt(id) {
  const nm = _imagePrompts.find((r) => r.id === id)?.name || id;
  if (!confirm(`画風「${nm}」を削除しますか？使っていたマガジンは自動に戻ります。`)) return;
  try {
    const res = await fetch(apiUrl(`/api/image-prompts/${id}`), { method: 'DELETE', headers: _authHeaders() });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) { showToast(data.error || `Error ${res.status}`, 'error'); return; }
    showToast('削除しました', 'success');
    // Same reasoning as the hero presets: drop the row, leave the rest of the screen alone.
    _imagePrompts = _imagePrompts.filter((x) => x.id !== id);
    document.querySelector(`.hp-card[data-ip-gen="${CSS.escape(id)}"]`)?.remove();
  } catch (e) {
    showToast(`削除できませんでした: ${e.message}`, 'error');
  }
}

/* Approval stays a Discord decision rather than becoming a button here.
 *
 * It is the same `approve_design` ledger the hero presets use, and the ledger records who decided
 * and when — a dashboard button that wrote "approved" locally would either lose that provenance or
 * duplicate the loop that already exists. So this posts the card and the decision happens where
 * every other design decision in this system is already made. */
async function _proposeImagePrompt(id) {
  const r = _imagePrompts.find((x) => x.id === id);
  const samples = Array.isArray(r?.samples) ? r.samples.filter((s) => s?.url) : [];
  if (!samples.length) {
    showToast('先に「見本を作る」で3枚生成してください', 'error');
    return;
  }
  showToast('承認カードを作っています…', 'info');
  /* `reuseSamples` sends the three pictures already on the card — the ones just looked at and
     judged worth approving. Without it the endpoint would generate three more, so the card would
     ask about a different set of pictures than the ones that prompted the request, and bill for
     them again. */
  const res = await fetch(apiUrl(`/api/image-prompts/${id}/propose`), {
    method: 'POST', headers: { ..._authHeaders(), 'Content-Type': 'application/json' },
    body: JSON.stringify({ reuseSamples: true }),
  }).catch(() => null);
  if (!res?.ok) {
    const err = await res?.json().catch(() => ({}));
    showToast(err?.error || '承認カードを送れませんでした', 'error');
    return;
  }
  showToast('Discord に承認カードを送りました', 'success');
  _loadImagePrompts();
}

// ─── New recipe from reference images ──────────────────────────────────────
// Files never leave the browser as File objects — the API takes base64 JSON like every other
// image path in this dashboard (hero preset previews, category thumbnails), so they are read into
// data URLs client-side and the `data:...;base64,` prefix is stripped before sending.
let _ipNewImages = [];

function _openNewRecipeModal() {
  _ipNewImages = [];
  document.getElementById('ip-new-files').value = '';
  document.getElementById('ip-new-thumbs').innerHTML = '';
  document.getElementById('ip-new-note').value = '';
  document.getElementById('ip-new-id').value = '';
  document.getElementById('ip-new-error').style.display = 'none';
  document.getElementById('ip-new-modal').classList.add('open');
}
function _closeNewRecipeModal() { document.getElementById('ip-new-modal')?.classList.remove('open'); }

async function _onNewRecipeFiles(fileList) {
  const files = Array.from(fileList || []).slice(0, 5);
  const errEl = document.getElementById('ip-new-error');
  errEl.style.display = 'none';
  _ipNewImages = [];
  const thumbs = document.getElementById('ip-new-thumbs');
  thumbs.innerHTML = '';
  for (const f of files) {
    if (!f.type.startsWith('image/')) continue;
    const dataUrl = await new Promise((resolve, reject) => {
      const r = new FileReader();
      r.onload = () => resolve(r.result);
      r.onerror = reject;
      r.readAsDataURL(f);
    }).catch(() => null);
    if (!dataUrl) continue;
    const [, mimeType, data] = dataUrl.match(/^data:([^;]+);base64,(.*)$/s) || [];
    if (!data) continue;
    _ipNewImages.push({ data, mimeType: mimeType || f.type });
    thumbs.insertAdjacentHTML('beforeend', `<img src="${dataUrl}" alt="" style="width:56px;height:56px;object-fit:cover;border-radius:8px;box-shadow:var(--sh-sm)">`);
  }
  if (!_ipNewImages.length && files.length) {
    errEl.textContent = '画像を読み込めませんでした';
    errEl.style.display = '';
  }
}

async function _submitNewRecipe() {
  const errEl = document.getElementById('ip-new-error');
  const btn = document.getElementById('ip-new-submit');
  const id = document.getElementById('ip-new-id').value.trim();
  const note = document.getElementById('ip-new-note').value.trim();
  if (!/^[a-z0-9-]+$/.test(id)) {
    errEl.textContent = 'ID は英小文字・数字・ハイフンのみ';
    errEl.style.display = '';
    return;
  }
  if (!_ipNewImages.length) {
    errEl.textContent = '参考画像を1枚以上選んでください';
    errEl.style.display = '';
    return;
  }
  errEl.style.display = 'none';
  btn.disabled = true;
  btn.textContent = '解析しています…（1分ほどかかります）';
  const res = await fetch(apiUrl('/api/image-prompts/generate'), {
    method: 'POST', headers: { ..._authHeaders(), 'Content-Type': 'application/json' },
    body: JSON.stringify({ id, note, images: _ipNewImages }),
  }).catch(() => null);
  btn.disabled = false;
  btn.textContent = '生成する';
  if (!res?.ok) {
    const err = await res?.json().catch(() => ({}));
    errEl.textContent = err?.error || '作成できませんでした';
    errEl.style.display = '';
    return;
  }
  const data = await res.json();
  _closeNewRecipeModal();
  showToast(data.confidence === 'low' ? '作成しました（参考画像の傾向がばらついていました。内容を確認してください）' : '画風を作成しました', 'success');
  _loadImagePrompts();
}

function _renderKnowledge() {
  document.getElementById('k-sources').innerHTML   = _buildSourceRows(SOURCES.filter(s => !s.blocked));
  document.getElementById('k-blocked').innerHTML   = _buildBlockedSourceRows(SOURCES.filter(s => s.blocked));
  const kd = (window._knowledgeData || {});
  document.getElementById('k-followups').innerHTML = _buildSuggestedFollowupRows(kd.suggestedFollowups || []);
  document.getElementById('k-merges').innerHTML    = _buildMergeSuggestionRows(kd.mergeSuggestions || []);
  document.getElementById('k-vaults').innerHTML    = _buildVaultRows(kd.vaults || [], kd.pendingVaultTasks || []);
  document.getElementById('k-bases').innerHTML     = _buildBasesRows(kd.bases || []);
  /* Six tabs, four of them empty on any normal day, read as six things to look after. A tab only
     appears when it holds something, and says how much; 情報源 is always there. */
  const counts = {
    blocked: SOURCES.filter((x) => x.blocked).length,
    followups: (kd.suggestedFollowups || []).length,
    merges: (kd.mergeSuggestions || []).length,
    // The single default vault is the normal state, not something to visit.
    vaults: (kd.vaults || []).length > 1 || (kd.pendingVaultTasks || []).length ? (kd.vaults || []).length : 0,
    bases: (kd.bases || []).length,
  };
  for (const [tab, n] of Object.entries(counts)) {
    const b = document.querySelector(`.tab-btn[data-ktab="${tab}"]`);
    if (!b) continue;
    b.style.display = n ? '' : 'none';
    b.dataset.n = n || '';
    if (!n && _kTab === tab) setKTab(document.querySelector('.tab-btn[data-ktab="sources"]'), 'sources');
  }
  // Only 情報源 left: the tab bar would be a bar with one tab in it.
  const bar = document.querySelector('#page-knowledge .tab-bar');
  if (bar) bar.style.display = Object.values(counts).some(Boolean) ? '' : 'none';
}

// What a source feeds: the daily news digest, or trend scouting.
const _SRC_USE = { news: 'ニュース', scout: 'トレンド調査' };
function _buildSourceRows(sources) {
  if (!sources || !sources.length) { const t=_I18N[PROJECT_LANG]||_I18N.JP; return `<div style="color:var(--m);font-size:11px;padding:8px 0">${t['empty-sources']}</div>`; }
  return sources.map(s => {
    return `<div class="src-row${s.enabled ? '' : ' off'}" data-domain="${s.domain}" data-id="${s.id}">
      <div class="src-body">
        <div class="src-name">
          <a href="${esc(s.url)}" target="_blank" rel="noopener" style="color:inherit">${esc(s.name)}</a>
        </div>
        ${/* One quiet line: the coloured words (RSS / news / …) looked like tags to press. */ ''}
        <div class="src-meta src-meta-line">${esc([
          (s.type || '').toUpperCase(), _SRC_USE[s.domain] || s.domain, s.genre, hostOf(s.url),
        ].filter(Boolean).join('・'))}${s.enabled ? '' : '<span class="src-off">停止中</span>'}</div>
      </div>
      <div class="src-actions">
        ${/* The green dot was this switch — it read as a status light, not something to press. */ ''}
        <label class="cat-switch" title="${s.enabled ? '取り込み中（タップで停止）' : '停止中（タップで再開）'}">
          <input type="checkbox"${s.enabled ? ' checked' : ''} aria-label="${esc(s.name)} から取り込む"
            onchange="toggleSource('${s.id}',this.checked)">
          <span class="cat-switch-track" aria-hidden="true"></span>
        </label>
        ${/* ブロック is rare and final: behind ⋯ so the switch is the one thing on the row. */ ''}
        <details class="row-menu">
          <summary class="ws-more" aria-label="${esc(s.name)} のその他の操作">⋯</summary>
          <div class="row-menu-list">
            <button class="ws-btn is-danger src-block-btn" onclick="blockSource('${s.id}')"
              title="今後この情報源を使わない">ブロック</button>
          </div>
        </details>
      </div>
    </div>`;
  }).join('');
}

// P5: the API stores the reason in English ('manually blocked'); show plain Japanese, and the
// user's own words as they are.
function _blockedReasonJa(reason) {
  const r = String(reason || '').trim();
  const known = { 'manually blocked': '手動でブロック', 'blocked': 'ブロック中', 'manual': '手動でブロック' };
  return known[r.toLowerCase()] || r || 'ブロック中';
}

function _buildBlockedSourceRows(blocked) {
  const t=_I18N[PROJECT_LANG]||_I18N.JP; if (!blocked || !blocked.length) return `<div style="color:var(--m);font-size:11px;padding:8px 0">${t['empty-blocked']}</div>`;
  return blocked.map(s => `<div class="src-row is-blocked" data-id="${s.id}">
    <div class="src-body">
      <div class="src-name">${esc(s.name)}</div>
      <div class="src-meta"><span class="st-dot is-bad" aria-hidden="true"></span>${esc(_blockedReasonJa(s.blockedReason))}</div>
    </div>
    <button class="ws-btn" onclick="unblockSource('${s.id}')" title="ブロックを解除">解除</button>
  </div>`).join('');
}

function _buildMergeSuggestionRows(items) {
  const t=_I18N[PROJECT_LANG]||_I18N.JP; if (!items || !items.length) return `<div style="color:var(--m);font-size:11px;padding:8px 0">${t['empty-merges']}</div>`;
  return items.map(m => {
    const pct = (Number(m.similarity) * 100).toFixed(1);
    return `<div class="src-card" data-merge-id="${esc(m.id)}">
      <div class="src-card-row">
        <div class="src-card-body"><div class="src-name">${esc(m.slugAName||m.slugA)} ⇔ ${esc(m.slugBName||m.slugB)}</div>
          <div class="src-meta">${pct}${(_I18N[PROJECT_LANG]||_I18N.JP)['lbl-similar']}</div></div>
        <div class="src-card-acts">
          <button class="ws-btn is-pri" onclick="markMerged('${esc(m.id)}')">${(_I18N[PROJECT_LANG]||_I18N.JP)['act-merged']}</button>
          <button class="ws-x" aria-label="閉じる" title="閉じる" onclick="dismissMerge('${esc(m.id)}')"><i class="ni ni-close" aria-hidden="true"></i></button>
        </div>
      </div>
    </div>`;
  }).join('');
}

function _buildSuggestedFollowupRows(items) {
  if (!items || !items.length) { const t=_I18N[PROJECT_LANG]||_I18N.JP; return `<div style="color:var(--m);font-size:11px;padding:8px 0">${t['empty-followups']}</div>`; }
  const byPage = {};
  for (const it of items) (byPage[it.pageSlug] ??= { pageName: it.pageName, items:[] }).items.push(it);
  return Object.entries(byPage).map(([slug, g]) => `<div class="src-card">
    <div class="src-name">${(_I18N[PROJECT_LANG]||_I18N.JP)['src-from']} <b>${esc(g.pageName)}</b></div>
    ${g.items.map(it => `<div class="src-card-row src-fu">
      <div class="src-card-body src-fu-q">${esc(it.question)}</div>
      <div class="src-card-acts">
        <button class="ws-btn" onclick="researchFollowup('${esc(slug)}','${esc(it.question).replace(/'/g,'')}',this)">${(_I18N[PROJECT_LANG]||_I18N.JP)['act-research']}</button>
        <button class="ws-x" aria-label="閉じる" title="閉じる" onclick="dismissFollowup('${esc(slug)}','${esc(it.question).replace(/'/g,'')}',this)"><i class="ni ni-close" aria-hidden="true"></i></button>
      </div>
    </div>`).join('')}
  </div>`).join('');
}

function _buildVaultRows(vaults, pendingVaultTasks) {
  const pending = (pendingVaultTasks || []).map(p => `<div class="src-card">
    <div class="src-name">${esc(p.vaultId)} → ${esc(p.repoName)}</div>
    <div class="src-meta"><span class="st-dot is-warn" aria-hidden="true"></span>承認待ち · ${esc(p.visibility)}</div>
  </div>`).join('');
  if (!vaults || !vaults.length) return pending + `<div class="an-empty">${(_I18N[PROJECT_LANG]||_I18N.JP)['empty-vaults']}</div>`;
  return pending + vaults.slice().sort((a,b) => (b.is_default?1:0)-(a.is_default?1:0)).map(v => {
    /* Visibility is the vault's state, so it is the one coloured dot: red confidential, amber internal, green public. */
    const vc = v.visibility === 'confidential' ? 'is-bad' : v.visibility === 'internal' ? 'is-warn' : 'is-ok';
    const db = v.is_default ? `<span class="src-tag">デフォルト</span>` : '';
    return `<div class="src-card">
      <div class="src-card-row">
        <div class="src-card-body"><div class="src-name">${esc(v.id)}${db}</div>
          <div class="src-meta"><span class="st-dot ${vc}" title="${esc(v.visibility || '')}" aria-hidden="true"></span>${esc(v.categories?.join(', ') || '(任意)')} · ${v.pageCount||0} ページ</div></div>
        ${!v.is_default ? `<div class="src-card-acts"><button class="ws-x" aria-label="削除" title="削除" onclick="deleteVault('${esc(v.id)}')"><i class="ni ni-close" aria-hidden="true"></i></button></div>` : ''}
      </div>
    </div>`;
  }).join('');
}

function _buildBasesRows(bases) {
  const t=_I18N[PROJECT_LANG]||_I18N.JP; if (!bases || !bases.length) return `<div style="color:var(--m);font-size:11px;padding:8px 0">${t['empty-bases']}</div>`;
  return bases.map(b => `<div class="src-card base-row" data-base-slug="${esc(b.id)}">
    <div class="src-card-row">
      <div class="src-card-body"><div class="src-name">${esc(b.name)}</div>${b.description?`<div class="src-meta">${esc(b.description)}</div>`:''}</div>
      <div class="src-card-acts">
        <button class="ws-btn is-pri" onclick="runBase('${esc(b.id)}')">${t['act-run']}</button>
        <button class="ws-x" aria-label="削除" title="削除" onclick="deleteBase('${esc(b.id)}')"><i class="ni ni-close" aria-hidden="true"></i></button>
      </div>
    </div>
    <div class="base-result" id="baseResult-${esc(b.id)}" style="display:none;margin-top:8px"></div>
  </div>`).join('');
}

/* ═══════════════════════════════════════════════════════════
   INBOX PAGE
══════════════════════════════════════════════════════════════ */
let _iTab = 'pending';

function setITab(el, tab) {
  _iTab = tab;
  document.querySelectorAll('.tab-btn[data-itab]').forEach(b => b.classList.toggle('active', b === el));
  _renderInbox();
}

function _renderInbox() {
  _renderInboxList(_iTab);
  _renderFactChecks();
}

function _inboxTone(status) {
  if (status === 'done') return 'ok';
  if (status === 'ignored') return 'off';
  return 'warn';
}

function _inboxCard(it, status) {
  const tone = _inboxTone(status);
  const i18n = (_I18N && (_I18N[PROJECT_LANG] || _I18N.JP)) || {};
  const ago = it.lastSeenAt ? relTime(it.lastSeenAt) : '';
  const metaParts = [it.reason || '', it.occurrences > 1 ? `×${it.occurrences}` : '', ago].filter(Boolean);
  const id = esc(it.id || '');
  const st = esc(status || 'pending');
  const primary = status === 'pending'
    ? `<button type="button" class="ws-btn is-pri" onclick="inboxDone('${id}')">${esc(i18n['act-done'] || '対応済み')}</button>`
    : `<button type="button" class="ws-btn is-pri" onclick="openInboxDetail('${id}','${st}')">見る</button>`;
  const more = status === 'pending'
    ? `<button type="button" class="ws-more" onclick="openInboxDetail('${id}','${st}')">詳細 ›</button>`
    : '';
  return `<article class="inbox-item dg-inbox-card is-${tone}" data-id="${id}">
    <div class="dg-card-main" onclick="openInboxDetail('${id}','${st}')" style="cursor:pointer">
      <div class="dg-card-title"><span class="dg-dot is-${tone}" aria-hidden="true"></span><span class="inbox-action">${esc(it.action || '')}</span></div>
      ${metaParts.length ? `<div class="dg-card-sub">${esc(metaParts.join(' · '))}</div>` : ''}
    </div>
    <div class="dg-card-foot">${primary}${more}</div>
  </article>`;
}

function _inboxSheetHtml(it, status) {
  const tone = _inboxTone(status);
  const i18n = (_I18N && (_I18N[PROJECT_LANG] || _I18N.JP)) || {};
  const statusLabel = status === 'done' ? (i18n['inbox-done'] || '対応済み')
    : status === 'ignored' ? (i18n['ignored'] || '無視') : (i18n['inbox-pending'] || '未対応');
  const seen = it.lastSeenAt ? new Date(it.lastSeenAt).toLocaleString('ja-JP', { timeZone: 'Asia/Tokyo', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false }) : '—';
  const isUrl = it.command && /^https?:\/\//i.test(it.command);
  const cmdBlock = it.command
    ? (isUrl
      ? `<div class="ws-sec"><div class="ws-h2">リンク</div><a class="ws-btn" href="${esc(it.command)}" target="_blank" rel="noopener">開く ↗</a><div class="ws-small">${esc(it.command)}</div></div>`
      : `<div class="ws-sec"><div class="ws-h2">コマンド</div><code class="mono ws-token">${esc(it.command)}</code></div>`)
    : '';
  const id = esc(it.id || '');
  return `<div class="ws-sheet" id="inbox-sheet" data-inbox-id="${id}">
    <div class="ws-sheet-hd">
      <div class="p-title">${esc(it.action || '')}</div>
      <span class="cp-pill is-${tone}">${esc(statusLabel)}</span>
    </div>
    ${it.reason ? `<div class="p-value">${esc(it.reason)}</div>` : ''}
    <dl class="cp-stats">
      <div><dt>最終検知</dt><dd>${esc(seen)}</dd></div>
      <div><dt>発生回数</dt><dd>${Number(it.occurrences) || 1}回</dd></div>
    </dl>
    ${cmdBlock}
    ${status === 'pending' ? `<div class="ws-sec"><div class="ws-row">
      <button type="button" class="ws-btn is-pri" onclick="inboxDone('${id}')">${esc(i18n['act-done'] || '対応済み')}</button>
      <button type="button" class="ws-btn is-danger" onclick="inboxIgnore('${id}')">${esc(i18n['act-ignore'] || '無視')}</button>
    </div></div>` : ''}
  </div>`;
}

function openInboxDetail(id, status) {
  const buckets = window._inboxData || {};
  const list = buckets[status] || [];
  const it = list.find((x) => x.id === id)
    || [...(buckets.pending || []), ...(buckets.done || []), ...(buckets.ignored || [])].find((x) => x.id === id);
  if (!it) return;
  const ov = document.getElementById('detail-overlay');
  const content = document.getElementById('detail-content');
  if (!ov || !content) return;
  document.getElementById('detail-panel')?.classList.remove('panel-wide');
  document.getElementById('detail-panel')?.classList.add('panel-fit');
  content.innerHTML = _inboxSheetHtml(it, status);
  ov.classList.add('open');
}

function _renderInboxList(status) {
  const el = document.getElementById('inbox-list'); if (!el) return;
  const items = (window._inboxData || {})[status] || [];
  if (!items.length) { const t=_I18N[PROJECT_LANG]||_I18N.JP; el.innerHTML = `<div class="dg-empty">${status === 'pending' ? t['empty-inbox'] : t['empty-items']}</div>`; return; }
  el.innerHTML = items.map((it) => _inboxCard(it, status)).join('');
}

function _renderFactChecks() {
  const el = document.getElementById('factcheck-list'); if (!el) return;
  const fcs = (window._factChecks || []);
  const t = _I18N[PROJECT_LANG] || _I18N.JP;
  if (!fcs.length) {
    el.innerHTML = `<div style="color:var(--m);font-size:11px;padding:8px 0">${t['empty-factchecks']}</div>`;
    return;
  }

  /* Clean reports are not shown as rows.
     The panel used to render one expandable row per day, most of them saying "everything checked
     out" — which is the case nobody needs to open. Days with nothing wrong collapse into a single
     line at the bottom; only days with an unsupported or under-supported block get a row, and that
     row opens on the block itself rather than on a percentage. */
  const scored = fcs.map((fc) => {
    const c = fc.counts || {};
    const verdicts = fc.verdicts || [];
    const issues = verdicts.filter((v) => v.verdict === 'unsupported' || v.verdict === 'partial');
    const rem = fc.remediation || null;
    // A finding the system already corrected on the wiki is finished. Leaving it in the
    // needs-attention list would train you to ignore the list, which is the failure mode this
    // panel was rebuilt to avoid.
    const handled = rem?.action === 'corrected' || rem?.action === 'none';
    return { fc, rem, handled, bad: c.unsupported || 0, soft: c.partial || 0, total: verdicts.length, issues };
  });

  const actionable = scored.filter((r) => !r.handled && (r.bad > 0 || r.soft > 0));
  const corrected = scored.filter((r) => r.handled && r.bad > 0);
  const clean = scored.filter((r) => r.bad === 0 && r.soft === 0);

  if (!actionable.length) {
    const sub = corrected.length
      ? `${corrected.length}日分は自動で訂正済み。残り${clean.length}日分は指摘なし。`
      : `直近${clean.length}日分、全ブロックが出典と一致しました。`;
    el.innerHTML = `<div class="fc-allclear">
      <span class="fc-ac-pip"></span>
      <div>
        <div class="fc-ac-head">対応が必要な指摘はありません</div>
        <div class="fc-ac-sub">${esc(sub)}</div>
      </div>
    </div>`;
    return;
  }

  const rows = actionable.map(({ fc, rem, bad, soft, total, issues }) => {
    // What the system did about it, so the row says why it is still here.
    const ACT = {
      approval_requested: { cls: 'bad',  head: `${bad}件が出典と矛盾`, act: '承認待ち — #approvals で判断してください' },
      failed:             { cls: 'bad',  head: `${bad}件が出典と矛盾`, act: '自動訂正に失敗しました。手動で修正が必要です' },
      skipped:            { cls: 'warn', head: `${bad || soft}件の指摘`, act: '公開時の本文がないため自動訂正できません' },
    };
    const state = ACT[rem?.action]
      || (bad > 0
        ? { cls: 'bad',  head: `${bad}件が出典と矛盾`, act: '記事を修正するか取り下げてください' }
        : { cls: 'warn', head: `${soft}件が裏づけ不足`, act: '見出しの言い過ぎを確認してください' });

    return `<details class="fc-row ${state.cls}">
      <summary class="fc-sum">
        <span class="fc-state">
          <span class="fc-head"><span class="dg-dot is-${state.cls === 'bad' ? 'bad' : 'warn'}" aria-hidden="true"></span>${esc(state.head)}</span>
          <span class="fc-act">${esc(state.act)}</span>
        </span>
        <span class="fc-meta">
          <span class="fc-date">${esc(fc.newsDate || fc.id)} · ${total}件中</span>
          <span class="fc-open" aria-hidden="true">確認 ›</span>
        </span>
      </summary>
      <div class="fc-body">
        ${issues.slice(0, 6).map((v) => `
          <div class="fc-issue ${v.verdict}">
            <div class="fc-issue-head"><span class="dg-dot is-${v.verdict === 'unsupported' ? 'bad' : 'warn'}" aria-hidden="true"></span>${esc((v.headline || '').substring(0, 90))}</div>
            <div class="fc-issue-why">${esc(v.reason || '')}</div>
          </div>`).join('')}
      </div>
    </details>`;
  }).join('');

  // The clean days still get acknowledged, so an empty-looking panel is never ambiguous about
  // whether the check ran at all.
  // Corrections that went through are worth one line — not to be acted on, but so it is visible
  // that the system found something and dealt with it.
  const correctedNote = corrected.length
    ? `<div class="fc-clean-note">${corrected.length}日分は自動で訂正済み</div>` : '';
  const cleanNote = clean.length
    ? `<div class="fc-clean-note">他${clean.length}日分は指摘なし</div>` : '';

  el.innerHTML = rows + correctedNote + cleanNote;
}

/* ═══════════════════════════════════════════════════════════
   ANALYTICS PAGE
══════════════════════════════════════════════════════════════ */
function _renderAnalytics() {
  _renderCostTable();
  _renderPrivMatrix();
}

/* Bytes are unreadable at scale — "3831709184" tells you nothing you can act on. */
function _fmtBytes(n) {
  const b = Number(n) || 0;
  if (b >= 1e9) return `${(b / 1e9).toFixed(2)} GB`;
  if (b >= 1e6) return `${(b / 1e6).toFixed(1)} MB`;
  if (b >= 1e3) return `${Math.round(b / 1e3)} KB`;
  return `${b} B`;
}

const _STORAGE_FAMILY_JA = {
  images: '記事・ニュースの画像', 'cat-sample-photo': 'マガジン見本（写真）', 'cat-sample': 'マガジン見本',
  'recipe-sample': '画風の見本', 'hero-preview': '文字スタイルの見本', hero: '見出し画像',
};
// "cat-sample-photo-cat_ai_naze-1727…​.png" → "cat-sample-photo"; "images/…" → "images".
function _storageFamily(name) {
  const n = String(name || '');
  const known = Object.keys(_STORAGE_FAMILY_JA).sort((a, b) => b.length - a.length).find((k) => n.startsWith(k + '-') || n.startsWith(k + '/'));
  if (known) return known;
  if (n.includes('/')) return n.split('/')[0];
  const base = n.replace(/\.[a-z0-9]+$/i, '');
  const parts = base.split('-');
  const out = [];
  for (const p of parts) { if (/^(cat_|\d)|^[0-9a-f]{8,}$/i.test(p) || /_/.test(p)) break; out.push(p); }
  return out.join('-') || base;
}

/* API calls and image storage — the two things the cost picture was missing.
   Calls give the spend a shape: the same token total from forty requests instead of one points
   at a retry loop rather than a long prompt. Storage only ever grows, because generated images
   are never deleted, so it is the line that gets worse while nobody is looking. */
function _renderUsageKpis() {
  const calls = Object.values(COSTS || {}).reduce((s, c) => s + (c.calls || 0), 0);
  _setText('kpi-calls', calls ? calls.toLocaleString() : '—');

  const su = window._storageUsage;
  const hd = document.getElementById('storage-hd');
  const box = document.getElementById('storage-breakdown');

  // The measurement runs once a day inside the cost report. Before it has ever run there is no
  // figure, and saying so is better than showing a zero that looks like an answer.
  if (!su || !su.ok) {
    _setText('kpi-storage', '—');
    _setText('kpi-storage-sub', '未計測（日次で更新）');
    if (hd) hd.style.display = 'none';
    if (box) box.innerHTML = '';
    return;
  }

  _setText('kpi-storage', _fmtBytes(su.bytes));
  _setText('kpi-storage-sub', `${(su.count || 0).toLocaleString()} 件 · ${su.measuredAt ? relTime(su.measuredAt) : ''}`);

  /* The server groups by folder, and most objects sit at the top level — so each file came back
     as its own "prefix" (cat-sample-photo-ca… ×N, every name cut off). Regroup by the family the
     filename starts with, and name the family in Japanese. */
  const fam = new Map();
  for (const r of su.byPrefix || []) {
    const key = _storageFamily(r.name);
    const f = fam.get(key) || { name: key, bytes: 0, count: 0 };
    f.bytes += r.bytes || 0; f.count += r.count || 0;
    fam.set(key, f);
  }
  const rows = [...fam.values()].sort((a, b) => b.bytes - a.bytes)
    .map((f) => ({ ...f, name: _STORAGE_FAMILY_JA[f.name] || f.name }));
  if (hd) hd.style.display = rows.length ? '' : 'none';
  if (!box) return;
  const max = Math.max(1, ...rows.map((r) => r.bytes || 0));
  box.innerHTML = rows.map((r) => `<div class="st-row">
    <div class="st-name">${esc(r.name)}</div>
    <div class="st-bar"><div class="st-fill" style="width:${Math.round(((r.bytes || 0) / max) * 100)}%"></div></div>
    <div class="st-val">${_fmtBytes(r.bytes)}<span class="st-cnt">${(r.count || 0).toLocaleString()}件</span></div>
  </div>`).join('');
}

function _renderCostTable() {
  const tbody = document.getElementById('cost-table-body'); if (!tbody) return;
  const entries = Object.entries(COSTS).sort((a,b) => b[1].estimatedCost - a[1].estimatedCost);
  const t=_I18N[PROJECT_LANG]||_I18N.JP; if (!entries.length) { tbody.innerHTML = `<tr><td colspan="5" class="an-empty">${t['empty-cost']}</td></tr>`; return; }
  tbody.innerHTML = entries.map(([agentId, c]) => {
    const reg = REGISTRY.find(r => r.id === agentId);
    const model = reg ? reg.model : agentId;
    const tok = c.tokensUsed >= 1000 ? (c.tokensUsed/1000).toFixed(1)+'k' : String(c.tokensUsed||0);
    return `<tr>
      <td class="ct-name">${esc(reg?.name || agentId)}</td>
      <td class="ct-model">${esc(model)}</td>
      <td class="ct-tok">${tok}</td>
      <td class="ct-tok">${c.calls ? c.calls.toLocaleString() : '—'}</td>
      <td class="ct-cost">${c.estimatedCost > 0 ? '$'+c.estimatedCost.toFixed(4) : '—'}</td>
    </tr>`;
  }).join('');
}

function _renderPrivMatrix() {
  const el = document.getElementById('priv-matrix'); if (!el) return;
  const ALL_ACTIONS = ['read_firestore','post_discord_message','read_github_files',
    'write_wiki','backup_to_drive','query_knowledge_base','write_firestore',
    'queue_orchestrator_tasks','trigger_github_actions','manage_agent_privileges',
    'create_branch','create_pr','execute_dev_workflow'];
  el.innerHTML = Object.entries(PRIVILEGE_MATRIX).map(([lv, pm]) => {
    const allowed = new Set(pm.actions || []);
    /* Allowed reads as a solid ink pill, not allowed as a faint outline: colour stays for status. */
    return `<div class="pm-lv">
      <div class="pm-lv-name">Lv.${lv} ${LV_NAMES[lv]||''}</div>
      <div class="pm-acts">
        ${ALL_ACTIONS.map(a => `<span class="pm-act${allowed.has(a) ? ' on' : ''}">${a.replace(/_/g,' ')}</span>`).join('')}
      </div>
    </div>`;
  }).join('');
}

/* ═══════════════════════════════════════════════════════════
   SETTINGS PAGE
══════════════════════════════════════════════════════════════ */
function _renderSettings(channels) {
  // Channel assignments are now in the Channels page (channel-centric view).
  // Flash list and location are rendered by _renderFlashList() and _renderLocationPill().
}

function setSettingsSection(btn, id) {
  document.querySelectorAll('.settings-nav-btn').forEach(b => b.classList.toggle('active', b === btn));
  document.querySelectorAll('.settings-section').forEach(s => s.classList.toggle('active', s.id === 'ss-' + id));
  if (id === 'overview') _renderSettingsOverview();
  if (id === 'general') _renderSettingsLocation();
  if (id === 'mail') _loadMailAccounts();
  if (id === 'providers') _loadProviders();
  if (id === 'models') _loadModelSettings();
}

/* ── Per-agent model selection ───────────────────────────────
   Lists every agent with a dropdown of the available models (from the catalog + live pricing),
   preselected to the model that will actually run. Choosing one pins it via
   POST /api/agents/:id/settings { model }; "既定 (auto)" clears the pin. */
async function _loadModelSettings() {
  const el = document.getElementById('models-list');
  if (!el) return;
  el.innerHTML = '<div style="font-size:11px;color:var(--m)">読み込み中…</div>';
  try {
    const res = await fetch(apiUrl('/api/agents/models'), { headers: _authHeaders() });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const { availableModels = [], agents = [] } = await res.json();
    window._MODEL_CATALOG = availableModels;

    const priceLabel = (m) => `${m.label} · $${m.inputPer1M}/$${m.outputPer1M}`;
    const catalogById = Object.fromEntries(availableModels.map(m => [m.id, m]));

    const rows = agents.map(a => {
      const pinned = !!a.overrideModel;
      const opts = ['<option value="">自動（' + (catalogById[a.defaultModel]?.label || a.defaultModel || '?') + '）</option>']
        .concat(availableModels.map(m =>
          `<option value="${m.id}"${a.overrideModel === m.id ? ' selected' : ''}>${priceLabel(m)}</option>`));
      return `
        <div class="qs-card set-model-row">
          <div class="set-card-body">
            <div class="set-card-name">${esc(REGISTRY.find((r) => r.id === a.id)?.name || a.id)}</div>
            <div class="set-card-meta">
              使用中: ${catalogById[a.effectiveModel]?.label || a.effectiveModel || '?'}${pinned ? ' · 個別に指定' : ''}
            </div>
          </div>
          <select class="form-select"
                  onchange="_setAgentModel('${a.id}', this.value, this)">
            ${opts.join('')}
          </select>
        </div>`;
    });
    el.innerHTML = rows.join('') || '<div style="font-size:11px;color:var(--m)">エージェントがありません</div>';
  } catch (e) {
    el.innerHTML = '<div style="font-size:11px;color:var(--danger,#c0392b)">読み込みに失敗しました: ' + (e.message || e) + '</div>';
  }
}

async function _setAgentModel(agentId, model, selectEl) {
  const prev = selectEl ? selectEl.value : '';
  if (selectEl) selectEl.disabled = true;
  try {
    const res = await fetch(apiUrl('/api/agents/' + encodeURIComponent(agentId) + '/settings'), {
      method: 'POST',
      headers: { ..._authHeaders(), 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: model || null }),
    });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    // Refresh so the "実行モデル" line and pin badge reflect the change.
    await _loadModelSettings();
  } catch (e) {
    alert('モデルの変更に失敗しました: ' + (e.message || e));
    if (selectEl) { selectEl.disabled = false; selectEl.value = prev; }
  }
}

/* ── Settings overview ───────────────────────────────────────
   The settings page was a wall of controls grouped by subsystem, which answers "what can I
   change" and never answers "what is set right now" or "is anything broken". Most of the
   controls are also set-once — IMAP hosts, provider keys, dashboard users — so the page had no
   reason to be opened twice. This gives it one: the current configuration as sentences you can
   read, and the state of the connections everything else depends on. */
function _renderSettingsOverview() {
  const el = document.getElementById('settings-summary');
  if (el) {
    // Same keys and words as the 一般 select (conservative / balanced / aggressive).
    const INTENSITY_LABEL = { conservative: '控えめ', balanced: '標準', aggressive: '積極的' };
    const lines = [
      ['記事の言語', PROJECT_LANG === 'JP' ? '日本語' : '英語',
        'ニュース・Wiki・要約の出力言語です。'],
      ['動作の強度', INTENSITY_LABEL[INTENSITY_MODE] || INTENSITY_MODE,
        'レビューの厳しさと、承認をどれだけ求めるかが変わります。'],
      ['モデル', FORCE_FLASH ? '全エージェントで Flash（節約モード）' : 'エージェントごとの既定モデル',
        FORCE_FLASH ? '安く速くなりますが、生成物の質は下がります。' : ''],
      ['AI プロバイダー', ACTIVE_PROVIDER || 'gemini', ''],
    ];
    el.innerHTML = lines.map(([label, value, note]) => `<div class="set-line">
      <div class="set-label">${esc(label)}</div>
      <div class="set-value">${esc(value)}</div>
      ${note ? `<div class="set-note">${esc(note)}</div>` : ''}
    </div>`).join('');
  }
  _loadConnections();
}

/* Connection health. These are the failures that present as something unrelated: mail stops
   being read, or every article fails, and the cause is an expired token three layers away. */
async function _loadConnections() {
  const box = document.getElementById('settings-connections');
  if (!box) return;

  const row = (name, state, detail, hint) => `<div class="conn-row ${state}">
    <span class="conn-pip"></span>
    <div class="conn-body">
      <div class="conn-name">${esc(name)}</div>
      <div class="conn-detail">${esc(detail)}</div>
      ${hint ? `<div class="conn-hint">${esc(hint)}</div>` : ''}
    </div>
  </div>`;

  const rows = [];

  // AI providers — a missing key on the active provider stops every agent.
  try {
    const res = await fetch(apiUrl('/api/project/providers'), { headers: _authHeaders() });
    const data = await res.json();
    const active = data.activeProvider || 'gemini';
    for (const p of (data.providers || [])) {
      const isActive = p.id === active;
      rows.push(row(
        `${p.name || p.id}${isActive ? '（使用中）' : ''}`,
        p.keyConfigured ? 'ok' : (isActive ? 'bad' : 'idle'),
        p.keyConfigured ? 'キー設定済み' : 'キー未設定',
        !p.keyConfigured && isActive ? '使用中のプロバイダーにキーがありません。全エージェントが停止します。' : '',
      ));
    }
  } catch {
    rows.push(row('AI プロバイダー', 'bad', '状態を取得できませんでした', ''));
  }

  // Mail — OAuth refresh tokens have expired on a recurring cycle here, and the symptom is
  // simply that mail silently stops being scanned. Stale scans are called out as such.
  try {
    const res = await fetch(apiUrl('/api/mail/accounts'), { headers: _authHeaders() });
    const { accounts = [] } = await res.json();
    if (!accounts.length) {
      rows.push(row('Gmail', 'idle', 'アカウント未登録', ''));
    } else {
      for (const a of accounts) {
        const raw = a.lastScanAt?._seconds ? a.lastScanAt._seconds * 1000 : a.lastScanAt;
        const ts = raw ? new Date(raw).getTime() : 0;
        const hours = ts ? (Date.now() - ts) / 3600000 : Infinity;
        // Twice the configured interval is the point at which "it just has not run yet" stops
        // being the likely explanation.
        const limit = Math.max(2, Number(a.intervalHours) || 6) * 2;
        const stale = hours > limit;
        rows.push(row(
          a.email,
          stale ? 'bad' : 'ok',
          ts ? `最終スキャン ${relTime(new Date(ts).toISOString())}` : 'スキャン履歴なし',
          stale ? '想定より長く動いていません。認証の期限切れが疑われます。' : '',
        ));
      }
    }
  } catch {
    rows.push(row('Gmail', 'bad', '状態を取得できませんでした', ''));
  }

  // The dashboard is talking to the API right now, so this one is known by construction.
  rows.push(row('hachi-core API', 'ok', API_BASE || '接続済み', ''));

  box.innerHTML = rows.join('');
}

/* ── Mail accounts ─────────────────────────────────────────── */

async function _loadMailAccounts() {
  const list = document.getElementById('mail-accounts-list');
  if (!list) return;
  list.innerHTML = '<div style="font-size:11px;color:var(--m)">読み込み中…</div>';
  try {
    const res = await fetch(apiUrl('/api/mail/accounts'), { headers: _authHeaders() });
    if (!res.ok) throw new Error(res.status);
    const { accounts } = await res.json();
    if (!accounts.length) {
      list.innerHTML = '<div style="font-size:11px;color:var(--m)">アカウントがありません。「＋ 追加」でGmailを追加してください。</div>';
      return;
    }
    list.innerHTML = accounts.map(a => _renderMailAccountCard(a)).join('');
  } catch (e) {
    list.innerHTML = `<div style="font-size:11px;color:var(--red)">読み込み失敗: ${esc(e.message)}</div>`;
  }
}

function _renderMailAccountCard(a) {
  const lastScan = a.lastScanAt
    ? new Date(a.lastScanAt._seconds ? a.lastScanAt._seconds * 1000 : a.lastScanAt).toLocaleString('ja-JP', { month:'short', day:'numeric', hour:'2-digit', minute:'2-digit' })
    : 'なし';
  const oauth = a.authType === 'oauth2' || a.oauthConfigured;
  const activeBadge = a.active ? '<span class="src-tag">使用中</span>' : '';
  /* ルール is what gets opened; switching the active account and removing it are rare, so they sit behind ⋯. */
  return `<div class="set-card${a.active ? ' is-active' : ''}">
    <div class="src-card-row">
      <div class="set-card-body">
        <div class="set-card-name">${esc(a.email)}${activeBadge}</div>
        <div class="set-card-meta"><span><span class="st-dot ${oauth ? 'is-ok' : ''}" aria-hidden="true"></span>${oauth ? 'OAuth2' : 'パスワード'}</span>
          <span>IMAP: ${esc(a.host)}:${a.port}</span>
          <span>間隔: ${a.intervalHours}h</span>
          <span>最終スキャン: ${lastScan}</span></div>
      </div>
      <div class="src-card-acts">
        <button class="ws-btn is-pri" onclick="openMailRules('${esc(a.id)}','${esc(a.email)}')">ルール</button>
        <details class="row-menu">
          <summary class="ws-more" aria-label="${esc(a.email)} のその他の操作">⋯</summary>
          <div class="row-menu-list">
            ${!a.active ? `<button class="ws-btn" onclick="setMailAccountActive('${esc(a.id)}')">アクティブに設定</button>` : ''}
            <button class="ws-btn is-danger" onclick="removeMailAccount('${esc(a.id)}', '${esc(a.email)}')">削除</button>
          </div>
        </details>
      </div>
    </div>
  </div>`;
}

function showAddMailAccountModal() {
  const f = document.getElementById('mail-add-form');
  if (f) f.style.display = 'block';
  document.getElementById('add-mail-email')?.focus();
}

function hideAddMailAccountModal() {
  const f = document.getElementById('mail-add-form');
  if (f) f.style.display = 'none';
}

async function addMailAccount() {
  const get = id => document.getElementById(id)?.value.trim();
  const email = get('add-mail-email');
  if (!email || !email.includes('@')) { showToast('有効なメールアドレスを入力してください。', 'warn'); return; }
  const body = {
    email,
    host:           get('add-mail-host')        || 'imap.gmail.com',
    port:           Number(get('add-mail-port')) || 993,
    smtpHost:       get('add-mail-smtp-host')    || 'smtp.gmail.com',
    smtpPort:       Number(get('add-mail-smtp-port')) || 587,
    spamFolder:     get('add-mail-spam')         || 'Spam',
    intervalHours:  Number(get('add-mail-interval')) || 4,
    activeStartUtc: Number(get('add-mail-start-utc')),
    activeEndUtc:   Number(get('add-mail-end-utc')),
  };
  const s = document.getElementById('mail-add-status');
  if (s) s.textContent = '保存中…';
  try {
    const res = await fetch(apiUrl('/api/mail/accounts'), {
      method:'POST', headers:{..._authHeaders(),'Content-Type':'application/json'},
      body: JSON.stringify(body),
    });
    if (!res.ok) { const e = await res.json().catch(()=>({})); throw new Error(e.error || res.status); }
    hideAddMailAccountModal();
    if (s) s.textContent = '';
    showToast(`${email} を追加しました。`, 'success');
    await _loadMailAccounts();
  } catch (e) {
    if (s) s.textContent = 'Error: ' + e.message;
  }
}

async function setMailAccountActive(id) {
  try {
    const res = await fetch(apiUrl(`/api/mail/accounts/${id}`), {
      method:'PATCH', headers:{..._authHeaders(),'Content-Type':'application/json'},
      body: JSON.stringify({ active: true }),
    });
    if (!res.ok) throw new Error(res.status);
    showToast('アクティブアカウントを変更しました。', 'success');
    await _loadMailAccounts();
  } catch (e) {
    showToast('うまくいきませんでした: ' + e.message, 'error');
  }
}

async function removeMailAccount(id, email) {
  if (!confirm(`${email} を削除しますか？`)) return;
  try {
    const res = await fetch(apiUrl(`/api/mail/accounts/${id}`), { method:'DELETE', headers: _authHeaders() });
    if (!res.ok) throw new Error(res.status);
    showToast(`${email} を削除しました。`, 'success');
    await _loadMailAccounts();
    // Also hide rules panel if showing this account's rules
    const rulesSec = document.getElementById('mail-rules-section');
    if (rulesSec) rulesSec.style.display = 'none';
  } catch (e) {
    showToast('うまくいきませんでした: ' + e.message, 'error');
  }
}

/* ── Mail rules ─────────────────────────────────────────── */
let _currentRulesAccountId = null;

async function openMailRules(accountId, email) {
  _currentRulesAccountId = accountId;
  const sec = document.getElementById('mail-rules-section');
  const label = document.getElementById('mail-rules-account-label');
  if (sec) sec.style.display = 'block';
  if (label) label.textContent = email;
  await _loadMailRules(accountId);
}

async function _loadMailRules(accountId) {
  const list = document.getElementById('mail-rules-list'); if (!list) return;
  list.innerHTML = '<div style="font-size:11px;color:var(--m)">読み込み中…</div>';
  try {
    const res = await fetch(apiUrl(`/api/mail/accounts/${accountId}/rules`), { headers: _authHeaders() });
    if (!res.ok) throw new Error(res.status);
    const { rules } = await res.json();
    if (!rules.length) {
      list.innerHTML = '<div style="font-size:11px;color:var(--m)">ルールなし</div>';
      return;
    }
    list.innerHTML = rules.map(r => `<div class="set-rule">
      <span class="set-rule-field">${esc(r.field)}</span>
      <span class="set-rule-match">${esc(r.matchType)}</span>
      <span class="set-rule-pat">${esc(r.pattern)}</span>
      ${r.folder ? `<span class="set-rule-match">→ ${esc(r.folder)}</span>` : ''}
      ${r.classification ? `<span class="src-tag">${esc(r.classification)}</span>` : ''}
      <button class="ws-x" aria-label="削除" title="削除" onclick="deleteMailRule('${esc(accountId)}','${esc(r.id)}')"><i class="ni ni-close" aria-hidden="true"></i></button>
    </div>`).join('');
  } catch (e) {
    list.innerHTML = `<div style="font-size:11px;color:var(--red)">読み込み失敗: ${esc(e.message)}</div>`;
  }
}

function showAddRuleForm() {
  const f = document.getElementById('mail-rule-add-form'); if (f) f.style.display = 'block';
}
function hideAddRuleForm() {
  const f = document.getElementById('mail-rule-add-form'); if (f) f.style.display = 'none';
}

async function saveMailRule() {
  if (!_currentRulesAccountId) { showToast('アカウントを先に選択してください', 'warn'); return; }
  const get = id => document.getElementById(id)?.value.trim();
  const body = {
    field: get('rule-field') || 'from',
    matchType: get('rule-match-type') || 'contains',
    pattern: get('rule-pattern'),
    folder: get('rule-folder') || null,
    classification: get('rule-classification') || null,
  };
  if (!body.pattern) { showToast('パターンを入力してください', 'warn'); return; }
  const s = document.getElementById('mail-rule-status');
  if (s) s.textContent = '保存中…';
  try {
    const res = await fetch(apiUrl(`/api/mail/accounts/${_currentRulesAccountId}/rules`), {
      method:'POST', headers:{..._authHeaders(),'Content-Type':'application/json'},
      body: JSON.stringify(body),
    });
    if (!res.ok) { const e = await res.json().catch(()=>({})); throw new Error(e.error||res.status); }
    hideAddRuleForm();
    if (s) s.textContent = '';
    document.getElementById('rule-pattern').value = '';
    showToast('ルールを追加しました', 'success');
    await _loadMailRules(_currentRulesAccountId);
  } catch (e) {
    if (s) s.textContent = 'Error: ' + e.message;
  }
}

async function deleteMailRule(accountId, ruleId) {
  try {
    await fetch(apiUrl(`/api/mail/accounts/${accountId}/rules/${ruleId}`), { method:'DELETE', headers:_authHeaders() });
    showToast('削除しました', 'success');
    await _loadMailRules(accountId);
  } catch (e) {
    showToast('うまくいきませんでした: ' + e.message, 'error');
  }
}

/* ── Channel per-channel context window ─────────────────── */

function _renderChannelCtxList() {
  const list = document.getElementById('channel-ctx-list'); if (!list) return;
  // Use the channels already loaded (from dashboard data)
  const chans = (window._allChannels || []).filter(c => c.key);
  if (!chans.length) {
    list.innerHTML = '<div style="font-size:11px;color:var(--m)">登録済みチャンネルがありません。チャンネルを登録するとここに表示されます。</div>';
    return;
  }
  list.innerHTML = chans.map(c => {
    const cur = c.maxContextMessages ?? 20;
    return `<div style="display:flex;align-items:center;gap:10px;padding:8px 12px;background:var(--bg2);border-radius:8px">
      <span style="font-size:12px;color:var(--txt);font-weight:600;min-width:160px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(c.key)}</span>
      <input type="range" min="5" max="100" step="5" value="${cur}"
        style="flex:1" id="ctx-ch-${esc(c.channelId)}"
        oninput="document.getElementById('ctx-ch-label-${esc(c.channelId)}').textContent=this.value">
      <span id="ctx-ch-label-${esc(c.channelId)}" style="font-size:11px;font-weight:700;color:var(--txt);min-width:28px;text-align:right">${cur}</span>
      <button class="save-btn" style="font-size:10px;padding:3px 10px" onclick="saveChannelCtx('${esc(c.channelId)}','${esc(c.key)}')">保存</button>
    </div>`;
  }).join('');
}

async function saveChannelCtx(channelId, key) {
  const val = Number(document.getElementById(`ctx-ch-${channelId}`)?.value);
  if (!val) return;
  try {
    const res = await fetch(apiUrl('/api/channels'), {
      method:'POST', headers:{..._authHeaders(),'Content-Type':'application/json'},
      body: JSON.stringify({ channelId, key, maxContextMessages: val }),
    });
    if (!res.ok) throw new Error(res.status);
    showToast(`${key}: コンテキスト ${val} 件に設定しました`, 'success');
  } catch (e) {
    showToast('うまくいきませんでした: ' + e.message, 'error');
  }
}

function _renderSettingsLocation() {
  const lp = LOCATION_PROFILE;
  const el = document.getElementById('settings-loc-detail');
  if (el) {
    el.innerHTML = lp?.city
      ? `<strong style="color:var(--txt)">${esc(lp.city)}, ${esc(lp.country || '')}</strong>${lp.timezone ? ' &middot; ' + esc(lp.timezone) : ''}${lp.confidence ? ' &middot; ' + esc(lp.confidence) + ' confidence' : ''}${lp.userOverride ? ' <span style="color:var(--grn)">(manual override)</span>' : ''}`
      : '<span>No location profile yet. Infers automatically from chat + calendar signals.</span>';
  }
  const ci = document.getElementById('settings-loc-city');
  const coi = document.getElementById('settings-loc-country');
  if (lp && ci && !ci.value) ci.value = lp.city || '';
  if (lp && coi && !coi.value) coi.value = lp.countryCode || '';
}

async function saveLocationOverrideSettings() {
  const city = document.getElementById('settings-loc-city')?.value.trim();
  const cc   = document.getElementById('settings-loc-country')?.value.trim().toUpperCase();
  if (!city) { showToast('都市を入力してください。', 'warn'); return; }
  const res = await fetch(apiUrl('/api/project/location'), {
    method:'POST', headers:{..._authHeaders(),'Content-Type':'application/json'},
    body: JSON.stringify({ city, countryCode: cc || null, userOverride: true })
  });
  if (!res.ok) { showToast('保存できませんでした（' + res.status + '）', 'error'); return; }
  showToast('位置情報のオーバーライドを保存しました。', 'success');
  loadDashboard();
}

/* ═══════════════════════════════════════════════════════════
   AI PROVIDER MANAGEMENT
══════════════════════════════════════════════════════════════ */

async function _loadProviders() {
  const list = document.getElementById('providers-list');
  if (!list) return;
  list.innerHTML = '<div style="font-size:11px;color:var(--m)">読み込み中…</div>';
  try {
    const res = await fetch(apiUrl('/api/project/providers'), { headers: _authHeaders() });
    if (!res.ok) throw new Error(res.status);
    const data = await res.json();
    const sel = document.getElementById('provider-select');
    if (sel) sel.value = data.activeProvider || 'gemini';
    list.innerHTML = data.providers.map(p => _renderProviderCard(p, data.activeProvider)).join('');
  } catch (e) {
    list.innerHTML = `<div style="font-size:11px;color:var(--red)">読み込み失敗: ${esc(e.message)}</div>`;
  }
}

function _renderProviderCard(p, activeProvider) {
  const isActive = p.id === activeProvider;
  const keyLine = `<span><span class="st-dot ${p.keyConfigured ? 'is-ok' : 'is-bad'}" aria-hidden="true"></span>${p.keyConfigured ? 'キー設定済' : 'キー未設定'}</span>`;
  const overrideBadge = p.keyOverrideInFirestore ? '<span class="src-tag">Firestoreキー</span>' : '';
  const activeBadge = isActive ? '<span class="src-tag">使用中</span>' : '';
  const modelsText = p.models.join(', ');
  /* 接続テスト is the card's one action; replacing the key is rare, so it sits behind ⋯. */
  const rotateMenu = p.rotationUrl
    ? `<details class="row-menu">
        <summary class="ws-more" aria-label="${esc(p.name)} のその他の操作">⋯</summary>
        <div class="row-menu-list"><a class="ws-btn" href="${p.rotationUrl}" target="_blank" rel="noopener">キーを入れ替える</a></div>
      </details>`
    : '';
  const secretText = p.secretName ? `<span>Secret: ${esc(p.secretName)}</span>` : '';
  return `<div class="set-card${isActive ? ' is-active' : ''}">
    <div class="src-card-row">
      <div class="set-card-body">
        <div class="set-card-name">${esc(p.name)}${activeBadge}${overrideBadge}</div>
        <div class="set-card-meta">${keyLine}
          ${p.agentCount ? `<span>エージェント: ${p.agentCount}</span>` : ''}
          <span class="set-card-models">モデル: ${esc(modelsText)}</span>
          ${secretText}</div>
      </div>
      <div class="src-card-acts">
        <button class="ws-btn is-pri" onclick="testProvider('${esc(p.id)}', this)">接続テスト</button>
        ${rotateMenu}
      </div>
    </div>
    <div class="set-card-status" id="provider-test-${esc(p.id)}"></div>
  </div>`;
}

async function testProvider(id, btn) {
  const statusEl = document.getElementById(`provider-test-${id}`);
  if (btn) { btn.disabled = true; btn.textContent = '…'; }
  if (statusEl) statusEl.textContent = 'テスト中…';
  try {
    const res = await fetch(apiUrl(`/api/project/providers/${id}/test`), {
      method:'POST', headers: _authHeaders(),
    });
    const d = await res.json();
    if (d.ok) {
      if (statusEl) statusEl.innerHTML = '<span class="st-dot is-ok" aria-hidden="true"></span>接続成功';
    } else {
      if (statusEl) statusEl.innerHTML = `<span class="st-dot is-bad" aria-hidden="true"></span>${esc(d.error || 'Failed')}`;
    }
  } catch (e) {
    if (statusEl) statusEl.innerHTML = `<span class="st-dot is-bad" aria-hidden="true"></span>${esc(e.message)}`;
  } finally {
    if (btn) { btn.textContent = '接続テスト'; btn.disabled = false; }
  }
}

function _syncProviderUI() {
  const sel = document.getElementById('provider-select');
  if (sel) sel.value = ACTIVE_PROVIDER;
}

async function setActiveProvider(value) {
  ACTIVE_PROVIDER = value;
  await fetch(apiUrl('/api/project/provider'), {
    method:'POST', headers:{..._authHeaders(),'Content-Type':'application/json'},
    body: JSON.stringify({ activeProvider: value })
  }).catch(()=>{});
}

async function saveProviderKey() {
  const key = document.getElementById('provider-key-input')?.value.trim();
  if (!key) { showToast('APIキーを貼り付けてください。', 'warn'); return; }
  const btn = document.querySelector('[onclick="saveProviderKey()"]');
  const statusEl = document.getElementById('provider-key-status');
  if (btn) { btn.disabled = true; btn.textContent = '…'; }
  try {
    const res = await fetch(apiUrl('/api/project/provider'), {
      method:'POST', headers:{..._authHeaders(),'Content-Type':'application/json'},
      body: JSON.stringify({ activeProvider: ACTIVE_PROVIDER, apiKey: key })
    });
    if (!res.ok) throw new Error(res.status);
    document.getElementById('provider-key-input').value = '';
    if (statusEl) statusEl.textContent = `✓ ${ACTIVE_PROVIDER} のキーを保存しました。環境変数を上書きする場合は Cloud Run を再起動してください。`;
    if (btn) { btn.textContent = '✓'; setTimeout(() => { btn.textContent = '保存'; btn.disabled = false; }, 2000); }
  } catch (e) {
    if (statusEl) statusEl.textContent = `Failed: ${e.message}`;
    if (btn) { btn.textContent = 'ERR'; setTimeout(() => { btn.textContent = 'Save'; btn.disabled = false; }, 2000); }
  }
}

/* ═══════════════════════════════════════════════════════════
   DISCORD CHANNEL MANAGEMENT
══════════════════════════════════════════════════════════════ */
let _discordChannels = [];

async function _loadDiscordChannels() {
  if (!API_BASE) return;
  try {
    const res = await fetch(apiUrl('/api/channels'), { headers: _authHeaders() });
    if (res.status === 401) { _handleUnauthorized(); return; }
    if (!res.ok) return;
    const data = await res.json();
    _discordChannels = Object.entries(data.channels || {}).map(([key, ch]) => ({ key, ...ch }));
    _renderRegisteredChannels(_discordChannels);
    _renderSettings(_discordChannels); // refresh agent assignment dropdowns with live channel list
  } catch {}
}

function _renderRegisteredChannels(channels) {
  const el = document.getElementById('registered-channel-list'); if (!el) return;
  if (!channels || !channels.length) {
    el.innerHTML = '<div style="font-size:11px;color:var(--m);padding:8px 0">No Discord channels registered yet. Click "+ Add" to register one.</div>';
    return;
  }
  el.innerHTML = channels.map(ch => {
    const agentToggles = REGISTRY.map(reg => {
      const isAssigned = (ch.agents || []).includes(reg.id);
      const short = esc(reg.id.replace(/-agent$/, ''));
      return `<button class="ch-agent-assign-btn${isAssigned ? ' active' : ''}"
        title="${esc(reg.name)}"
        onclick="toggleChannelAgent('${esc(ch.key)}','${esc(reg.id)}',this)">${short}</button>`;
    }).join('');
    return `<div class="ch-reg-card" data-ch-key="${esc(ch.key)}">
      <div style="display:flex;align-items:center;gap:10px">
        <div style="flex:1;min-width:0">
          <div class="ch-card-key"># ${esc(ch.key)}</div>
          <div style="font-size:10px;color:var(--m);font-family:ui-monospace,monospace;margin-top:2px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(ch.id || ch.channelId || '')}</div>
          ${ch.asThread ? `<div style="font-size:9px;color:var(--acc);margin-top:2px">thread${ch.threadName ? ': ' + esc(ch.threadName) : ''}</div>` : ''}
        </div>
        <button class="act-btn cancel" onclick="removeDiscordChannel('${esc(ch.key)}')" style="font-size:8px;padding:2px 8px;flex-shrink:0">&#10005;</button>
      </div>
      <div style="margin-top:10px">
        <div class="form-label" style="font-size:9px;margin-bottom:6px">Agents posted here</div>
        <div class="ch-agent-assign-row">${agentToggles || '<span style="font-size:10px;color:var(--m)">No agents registered yet.</span>'}</div>
      </div>
    </div>`;
  }).join('');
}

async function toggleChannelAgent(channelKey, agentId, btn) {
  const isActive = btn.classList.contains('active');
  btn.disabled = true;
  await saveAgentChannel(agentId, isActive ? '' : channelKey);
  btn.classList.toggle('active', !isActive);
  btn.disabled = false;
}

function toggleRegisterForm() {
  const form = document.getElementById('reg-ch-form');
  const toggleBtn = document.getElementById('reg-ch-toggle-btn');
  const visible = form && form.style.display !== 'none';
  if (form) form.style.display = visible ? 'none' : '';
  if (toggleBtn) toggleBtn.textContent = visible ? '+ Add' : '✕ Cancel';
  if (!visible) document.getElementById('reg-ch-key')?.focus();
}

async function registerDiscordChannel() {
  const key = document.getElementById('reg-ch-key')?.value.trim();
  const id  = document.getElementById('reg-ch-id')?.value.trim();
  const asThread  = document.getElementById('reg-ch-thread')?.checked || false;
  const threadName = document.getElementById('reg-ch-threadname')?.value.trim() || undefined;
  if (!key || !id) { showToast('キーとチャンネルIDは必須です。', 'warn'); return; }
  const res = await fetch(apiUrl('/api/channels'), {
    method:'POST', headers:{..._authHeaders(),'Content-Type':'application/json'},
    body: JSON.stringify({ key, id, asThread, ...(threadName ? { threadName } : {}) })
  });
  if (res.ok) {
    ['reg-ch-key','reg-ch-id','reg-ch-threadname'].forEach(eId => { const e = document.getElementById(eId); if (e) e.value = ''; });
    const cb = document.getElementById('reg-ch-thread'); if (cb) cb.checked = false;
    showToast(`チャンネル「${key}」を登録しました。`, 'success');
    _loadDiscordChannels();
  } else showToast('保存できませんでした（' + res.status + '）', 'error');
}

// Keep old name for any legacy callers
async function addDiscordChannel() { return registerDiscordChannel(); }

function removeDiscordChannel(key) {
  const row = document.querySelector(`[data-ch-key="${CSS.escape(key)}"]`);
  showConfirm(`チャンネル「${key}」を削除しますか？`, async () => {
    if (row) row.style.opacity = '0.3';
    const res = await fetch(apiUrl(`/api/channels/${encodeURIComponent(key)}`), {
      method:'DELETE', headers:_authHeaders()
    });
    if (res.ok) { showToast(`チャンネル「${key}」を削除しました。`, 'success'); _loadDiscordChannels(); }
    else { if (row) row.style.opacity = ''; showToast('うまくいきませんでした（' + res.status + '）', 'error'); }
  }, row);
}

function resetDashLayout() {
  showConfirm('レイアウトをデフォルトに戻しますか？', async () => {
    await fetch(apiUrl('/api/dashboard/prefs'), { method:'DELETE', headers:_authHeaders() }).catch(()=>{});
    loadDashboard();
  }, document.querySelector('[onclick="resetDashLayout()"]'));
}

// ── Dashboard Access management ───────────────────────────────────────────────
async function _loadAccessUsers() {
  const listEl   = document.getElementById('access-user-list');
  const statusEl = document.getElementById('access-status');
  if (!listEl) return;
  try {
    const res  = await fetch(apiUrl('/api/dashboard/access'), { headers: _authHeaders() });
    if (!res.ok) { listEl.innerHTML = `<div style="color:var(--error);font-size:11px">読み込めませんでした</div>`; return; }
    const { allowedUsers } = await res.json();
    const me = (_currentUser?.sub || '').toLowerCase();
    listEl.innerHTML = allowedUsers.map(u => _accessRow(u, me)).join('');
    if (statusEl) statusEl.textContent = '';
  } catch (e) {
    if (listEl) listEl.innerHTML = `<div style="color:var(--error);font-size:11px">${esc(e.message)}</div>`;
  }
}

function _accessRow(u, me) {
  return `<div class="set-user${u === me ? ' is-me' : ''}">
    <span>${esc(u)}${u === me ? ' <span class="set-user-you">(you)</span>' : ''}</span>
    ${u !== me ? `<button class="ws-x" aria-label="削除" title="削除" onclick="removeDashboardUser('${esc(u)}')"><i class="ni ni-close" aria-hidden="true"></i></button>` : ''}
  </div>`;
}

async function addDashboardUser() {
  const input    = document.getElementById('access-add-input');
  const statusEl = document.getElementById('access-status');
  const login    = input?.value.trim().toLowerCase();
  if (!login) { if (statusEl) statusEl.textContent = 'Enter a GitHub username.'; return; }
  if (statusEl) statusEl.textContent = 'Adding…';
  try {
    const res = await fetch(apiUrl('/api/dashboard/access'), {
      method: 'POST', headers: { ..._authHeaders(), 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'add', login }),
    });
    const data = await res.json();
    if (!res.ok) { if (statusEl) statusEl.textContent = data.error || 'Error'; return; }
    if (input) input.value = '';
    if (statusEl) statusEl.textContent = `Added ${login}.`;
    _loadAccessUsers();
  } catch (e) { if (statusEl) statusEl.textContent = e.message; }
}

async function removeDashboardUser(login) {
  const statusEl = document.getElementById('access-status');
  showConfirm(`「${login}」のアクセス権を削除しますか？`, async () => {
    try {
      const res = await fetch(apiUrl('/api/dashboard/access'), {
        method: 'POST', headers: { ..._authHeaders(), 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'remove', login }),
      });
      const data = await res.json();
      if (!res.ok) { if (statusEl) statusEl.textContent = data.error || 'Error'; return; }
      if (statusEl) statusEl.textContent = `${login} を削除しました。`;
      _loadAccessUsers();
    } catch (e) { if (statusEl) statusEl.textContent = e.message; }
  });
}

async function saveAgentChannel(agentId, channelKey) {
  await fetch(apiUrl('/api/agent-channel'), {
    method:'POST', headers:{..._authHeaders(),'Content-Type':'application/json'},
    body: JSON.stringify({ agentId, channelKey: channelKey || '' })
  }).catch(()=>{});
}

/* ═══════════════════════════════════════════════════════════
   LOCATION PILL + MODAL
══════════════════════════════════════════════════════════════ */
function _renderLocationPill() {
  // Location is now Settings-only — delegate directly.
  _renderSettingsLocation();
}

async function saveLocationOverride() {
  const city = document.getElementById('loc-city-input')?.value.trim();
  const cc = document.getElementById('loc-country-input')?.value.trim().toUpperCase();
  if (!city) { showToast('都市名を入れてください', 'warn'); return; }
  const res = await fetch(apiUrl('/api/project/location'), {
    method:'POST', headers:{..._authHeaders(),'Content-Type':'application/json'},
    body: JSON.stringify({ city, countryCode:cc || null, userOverride:true })
  });
  if (!res.ok) { showToast('保存できませんでした（' + res.status + '）', 'error'); return; }
  loadDashboard();
}

function clearLocationOverride() {
  showConfirm('手動オーバーライドをクリアしますか？自動推論が再開されます。', async () => {
    await fetch(apiUrl('/api/project/location'), {
      method:'POST', headers:{..._authHeaders(),'Content-Type':'application/json'},
      body: JSON.stringify({ clearOverride:true })
    }).catch(()=>{});
    loadDashboard();
  }, document.getElementById('settings-loc-city'));
}

function closeLocOverlay(e) {
  if (!e || e.target === document.getElementById('loc-overlay')) {
    document.getElementById('loc-overlay')?.classList.remove('open');
  }
}

/* ═══════════════════════════════════════════════════════════
   FLASH LIST + SETTINGS
══════════════════════════════════════════════════════════════ */
function _renderFlashList() {
  const html = REGISTRY.map(reg => {
    const isFlash = FORCE_FLASH || (LEVEL_OVERRIDES && LEVEL_OVERRIDES[reg.id] === 'flash');
    return `<div style="display:flex;align-items:center;justify-content:space-between;padding:6px 8px;font-size:11px;border-bottom:1px solid color-mix(in srgb,var(--m2) 15%,transparent)">
      <span style="color:var(--txt)">${esc(reg.name)}</span>
      <button class="flash-toggle ${isFlash?'active':'inactive'}" style="font-size:9px;padding:3px 8px" onclick="toggleAgentFlash('${reg.id}',this)">
        ${isFlash ? '&#9889; Flash' : 'Pro'}
      </button>
    </div>`;
  }).join('');
  ['flash-list', 'settings-flash-list'].forEach(id => {
    const el = document.getElementById(id); if (el) el.innerHTML = html;
  });
}

async function toggleFlashGlobal() {
  await fetch(apiUrl('/api/project/settings'), {
    method:'POST', headers:{..._authHeaders(),'Content-Type':'application/json'},
    body: JSON.stringify({ forceFlash: !FORCE_FLASH })
  }).catch(()=>{});
  loadDashboard();
}

async function toggleAgentFlash(agentId, btn) {
  btn.disabled = true;
  const cur = btn.classList.contains('active');
  await fetch(apiUrl(`/api/agents/${agentId}/settings`), {
    method:'POST', headers:{..._authHeaders(),'Content-Type':'application/json'},
    body: JSON.stringify({ forceFlash: !cur })
  }).catch(()=>{});
  loadDashboard();
}

async function setIntensity(value) {
  if (!value || value === INTENSITY_MODE) return;
  const sel = document.getElementById('intensity-select');
  const selS = document.getElementById('intensity-select-s');
  if (sel) sel.value = value; if (selS) selS.value = value;
  await fetch(apiUrl('/api/project/intensity'), {
    method:'POST', headers:{..._authHeaders(),'Content-Type':'application/json'},
    body: JSON.stringify({ intensityMode: value })
  }).catch(()=>{});
  INTENSITY_MODE = value;
}

/* ═══════════════════════════════════════════════════════════
   PROJECT LANGUAGE + I18N
══════════════════════════════════════════════════════════════ */
// Translation map. Strategy:
//   - Translate: UI labels, section headers, page descriptions, action hints
//   - Keep English: agent names, status chips, category names, model names, technical terms
const _I18N = {
  JP: {
    // filter / status tabs
    'all':               'すべて',
    'pending':           '保留中',
    'task-pending':      '順番待ち',
    'inbox-pending':     '未対応',
    'inbox-done':        '対応済み',
    'running':           '実行中',
    'done':              '完了',
    'failed':            '失敗',
    'ignored':           '無視',
    // section headers (overview)
    'channels':          'チャンネル',
    'intensity':         '強度',
    'queue':             'キュー',
    'fact-checks':       'ファクトチェック',
    // placeholders
    'search-agents':     'エージェントを検索…',
    // KPI bar
    'kpi-pending':       '順番待ち',
    'kpi-running':       '実行中',
    'kpi-completed':     '完了',
    'kpi-failed':        '失敗',
    'click-view':        'タップして確認',
    // stats box
    'stat-agents':       'エージェント',
    'stat-running':      '実行中',
    'stat-failed':       '失敗',
    'stat-enabled':      '有効',
    'stat-pending':      '保留タスク',
    // analytics page
    'analytics-chart':   'トークンコスト — 直近7日',
    'analytics-costs':   '本日のコスト',
    'analytics-priv':    '権限マトリクス',
    'analytics-agent':   'エージェント',
    'analytics-tokens':  'トークン',
    'analytics-cost':    'コスト (概算)',
    // wiki page
    'wiki-pages-tab':    'Wikiページ',
    'wiki-files-tab':    'ファイル',
    'wiki-welcome':      'Wikiページを左から選択',
    'wiki-selected':     '件選択',
    'wiki-search':       '検索…',
    'wiki-no-pages':     'ページが見つかりません',
    'wiki-no-files':     'ファイルが見つかりません',
    'wiki-pages-label':  'ページ',
    'wiki-cats-label':   'カテゴリ',
    'wiki-recent-label': '最近',
    'wiki-files-label':  'ファイル',
    'wiki-types-label':  '種別',
    'wiki-results-label':'件',
    // docs page
    'docs-welcome':      'ドキュメントをツリーから選択',
    // inbox
    'inbox-sub':         '自動では実行できず、手元での対応に回されたもの',
    // sources/knowledge
    'src-sources':       '情報源',
    'src-blocked':       'ブロック済み',
    'src-followups':     '追いかける候補',
    'src-merges':        '重複ページ',
    'src-vaults':        '保存先',
    'src-bases':         'ベース',
    'src-from':          '出典:',
    // channels page
    'ch-routing':        'ルーティング',
    'ch-server':         'チャンネル一覧',
    'ch-new-folder':     '+ フォルダ',
    'ch-new-channel':    '+ チャンネル',
    'ch-add-tag':        '+ タグ',
    // settings
    'set-save':          '保存',
    'set-cancel':        'キャンセル',
    // empty states (dynamic JS strings)
    'empty-tasks':       'タスクなし',
    'empty-inbox':       '手元で対応するものはありません',
    'empty-items':       'アイテムなし',
    'empty-factchecks':  'ファクトチェックの実行記録がありません',
    'empty-sources':     'ソースなし',
    'empty-followups':   'フォローアップなし',
    'empty-channels':    'チャンネルなし',
    'empty-blocked':     'ブロック済みのソースはありません',
    'empty-merges':      '重複フラグなし',
    'empty-vaults':      'ヴォールト未登録',
    'empty-bases':       '保存済みのベースはありません',
    'empty-cost':        'データなし',
    'empty-repos':       'リポジトリなし',
    // agent detail overlay labels
    'lbl-description':   '説明',
    'lbl-model':         'モデル',
    'lbl-level':         'レベル',
    'lbl-status':        'ステータス',
    'lbl-enabled':       '有効',
    'lbl-disabled':      '無効',
    'lbl-disable':       '無効化',
    'lbl-enable':        '有効化',
    'lbl-next-run':      '次回実行',
    'lbl-token-budget':  'トークン予算',
    'lbl-in-flows':      'フロー',
    'lbl-tools':         'ツール',
    'lbl-last-task':     '最終タスク',
    'lbl-created':       '作成',
    'lbl-updated':       '更新',
    // task detail labels
    'lbl-goal':          'エージェントへの指示（原文）',
    'lbl-priority':      '優先度',
    'lbl-review':        'レビュー',
    'lbl-result':        '結果',
    'lbl-error':         'エラー',
    'lbl-branch':        'ブランチ',
    'lbl-pr':            'PR',
    // action buttons (dynamic)
    'act-cancel':        '✕ キャンセル',
    'act-stop':          '⏹ 停止',
    'act-resume':        '↻ 再開',
    'act-run':           '実行',
    'act-queuing':       '…追加中',
    'act-queued':        '✓ 追加済み',
    'act-research':      '🔬 調査',
    'act-merged':        '✓ マージ済み',
    'act-done':          '✓ 処理済み',
    'act-ignore':        '✕ 無視',
    'lbl-similar':       '% 類似度',
    // agent card chips
    'idle':              '待機中',
    'cat-intelligence':  '情報',
    'cat-knowledge':     '知識',
    'cat-development':   '開発',
    'cat-content':       '制作',
    // how an agent is set going, shown on its card
    'trig-scheduled':    '定期実行',
    'trig-queued':       'タスクで起動',
    'trig-interactive':  '会話で起動',
    'trig-inline':       '他のエージェントから',
    // wiki file type group labels
    'ext-txt':           'テキスト',
    'ext-scripts':       'スクリプト',
    'ext-other':         'その他',
  },
  EN: {
    'all':               'All',
    'pending':           'Pending',
    'task-pending':      'Queued',
    'inbox-pending':     'Open',
    'inbox-done':        'Handled',
    'running':           'Running',
    'done':              'Done',
    'failed':            'Failed',
    'ignored':           'Ignored',
    'channels':          'Channels',
    'intensity':         'Intensity',
    'queue':             'Queue',
    'fact-checks':       'Fact Checks',
    'search-agents':     'Search agents…',
    'kpi-pending':       'Pending',
    'kpi-running':       'Running',
    'kpi-completed':     'Completed',
    'kpi-failed':        'Failed',
    'click-view':        'click to view',
    'stat-agents':       'Agents',
    'stat-running':      'Running',
    'stat-failed':       'Failed',
    'stat-enabled':      'Enabled',
    'stat-pending':      'Pending tasks',
    'analytics-chart':   'Token cost — last 7 days',
    'analytics-costs':   'Agent costs today',
    'analytics-priv':    'Privilege matrix',
    'analytics-agent':   'Agent',
    'analytics-tokens':  'Tokens',
    'analytics-cost':    'Cost (est.)',
    'wiki-pages-tab':    'Wiki pages',
    'wiki-files-tab':    'Raw files',
    'wiki-welcome':      'Select a page from the wiki',
    'wiki-selected':     ' selected',
    'wiki-search':       'Search…',
    'docs-welcome':      'Select a document from the tree',
    'inbox-sub':         'What the system could not do on its own and handed to you',
    'src-sources':       'Sources',
    'src-blocked':       'Blocked',
    'src-followups':     'Follow-ups',
    'src-merges':        'Merges',
    'src-vaults':        'Vaults',
    'src-bases':         'Bases',
    'ch-routing':        'Routing',
    'ch-server':         'Server channels',
    'ch-new-folder':     '+ New folder',
    'ch-new-channel':    '+ New channel',
    'ch-add-tag':        '+ Add tag',
    'set-save':          'Save',
    'set-cancel':        'Cancel',
    'empty-tasks':       'No tasks.',
    'empty-inbox':       'No pending items — orchestrator is unblocked.',
    'empty-items':       'No items.',
    'empty-factchecks':  'No fact-check runs yet.',
    'empty-sources':     'No sources yet.',
    'empty-followups':   'No pending follow-ups.',
    'empty-channels':    'No channels found.',
    'wiki-no-pages':     'No pages found.',
    'wiki-no-files':     'No files found.',
    'wiki-pages-label':  'pages',
    'wiki-cats-label':   'categories',
    'wiki-recent-label': 'Recent',
    'wiki-files-label':  'files',
    'wiki-types-label':  'types',
    'wiki-results-label':'result(s)',
    'src-from':          'from',
    'empty-blocked':     'No blocked sources.',
    'empty-merges':      'No flagged duplicates.',
    'empty-vaults':      'No vaults registered.',
    'empty-bases':       'No saved bases.',
    'empty-cost':        'No data yet.',
    'empty-repos':       'No repositories found.',
    'lbl-description':   'Description',
    'lbl-model':         'Model',
    'lbl-level':         'Level',
    'lbl-status':        'Status',
    'lbl-enabled':       'ENABLED',
    'lbl-disabled':      'DISABLED',
    'lbl-disable':       'Disable',
    'lbl-enable':        'Enable',
    'lbl-next-run':      'Next Run',
    'lbl-token-budget':  'Token budget',
    'lbl-in-flows':      'In Flows',
    'lbl-tools':         'Tools',
    'lbl-last-task':     'Last task',
    'lbl-created':       'Created',
    'lbl-updated':       'Updated',
    'lbl-goal':          'Goal',
    'lbl-priority':      'Priority',
    'lbl-review':        'Review',
    'lbl-result':        'Result',
    'lbl-error':         'Error',
    'lbl-branch':        'Branch',
    'lbl-pr':            'PR',
    'act-cancel':        '✕ Cancel',
    'act-stop':          '⏹ Stop',
    'act-resume':        '↻ Resume',
    'act-run':           'Run',
    'act-queuing':       '…queuing',
    'act-queued':        '✓ queued',
    'act-research':      '🔬 Research',
    'act-merged':        '✓ Merged',
    'act-done':          '✓ Done',
    'act-ignore':        '✕ Ignore',
    'lbl-similar':       '% similar',
    // agent card chips
    'idle':              'idle',
    'cat-intelligence':  'Intelligence',
    'cat-knowledge':     'Knowledge',
    'cat-development':   'Development',
    'cat-content':       'Content',
    'trig-scheduled':    'Scheduled',
    'trig-queued':       'Queued',
    'trig-interactive':  'Manual',
    'trig-inline':       'Sub-agent',
    // wiki file type group labels
    'ext-txt':           'Text',
    'ext-scripts':       'Scripts',
    'ext-other':         'Other',
  },
};

function _applyI18n() {
  const t = _I18N[PROJECT_LANG] || _I18N.JP;
  document.querySelectorAll('[data-i18n]').forEach(el => {
    const v = t[el.dataset.i18n];
    if (v !== undefined) el.textContent = v;
  });
  document.querySelectorAll('[data-i18n-ph]').forEach(el => {
    const v = t[el.dataset.i18nPh];
    if (v !== undefined) el.placeholder = v;
  });
}

function _syncLangUI() {
  for (const id of ['lang-select-s', 'lang-select-h']) {
    const sel = document.getElementById(id);
    if (sel) sel.value = PROJECT_LANG;
  }
  document.documentElement.lang = PROJECT_LANG === 'JP' ? 'ja' : 'en';
  _applyI18n();
  // Re-render dynamic content that embeds translated strings
  if (Object.keys(DETAIL_DATA).length) {
    _renderAgentStatsBox();
    _renderAgentGrid();
    _renderKpiRow();
  }
}

async function setProjectLanguage(value) {
  if (!value || value === PROJECT_LANG) return;
  const res = await fetch(apiUrl('/api/project/language'), {
    method: 'POST',
    headers: { ..._authHeaders(), 'Content-Type': 'application/json' },
    body: JSON.stringify({ language: value }),
  }).catch(() => null);
  if (!res?.ok) { showToast('言語設定の更新に失敗しました', 'error'); return; }
  PROJECT_LANG = value;
  _syncLangUI();
  showToast('記事の言語を更新しました', 'success');
}

/* ═══════════════════════════════════════════════════════════
   AGENT DETAIL OVERLAY
══════════════════════════════════════════════════════════════ */
const STATUS_JA = { completed: '完了', running: '実行中', failed: '失敗', pending: '順番待ち', cancelled: '中止' };

function openDetail(id) {
  const reg = REGISTRY.find(r => r.id === id), d = DETAIL_DATA[id]; if (!reg || !d) return;
  const pct = Math.min(100, Math.round(((d.tokensUsed||0)/(d.tokenLimit||1))*100));
  const bc = pct > 80 ? '#EF4444' : pct > 50 ? '#FBBF24' : reg.colors[0];
  const lc = LV_COLORS[d.level || 1];
  const myFlows = FLOWS.filter(f => f.agents.includes(id));
  const t = _I18N[PROJECT_LANG]||_I18N.JP;

  document.getElementById('detail-content').innerHTML = `
    <div class="p-header">
      <canvas id="detailCanvas" width="${DS*8}" height="${DS*8}" style="image-rendering:pixelated;flex-shrink:0"></canvas>
      <div>
        ${/* Same English name as the card (operator's choice, 2026-10-05); the rest in Japanese. */ ''}
        <div class="p-title">${esc(reg.name || id)}</div>
        <div class="p-sub">${esc(t['cat-' + String(reg.category || d.category || '').toLowerCase()] || d.category || '')} · ${esc(_LEVEL_HINT[d.level || 1] || 'Lv.' + (d.level || 1))}</div>
      </div>
    </div>
    <div class="p-section"><div class="p-label">${t['lbl-description']}</div><div class="p-value">${esc((PROJECT_LANG==='JP'&&reg.fullDescJp)||d.fullDesc||d.desc||'')}</div></div>
    <div class="p-row">
      <div class="p-stat"><div class="s-label">${t['lbl-model']}</div><div class="s-value" style="font-size:11px">${esc(d.model||reg.model||'')}</div></div>
      <div class="p-stat"><div class="s-label">${t['lbl-level']}</div><div class="s-value" style="color:${lc}">Lv.${d.level||1}</div></div>
      <div class="p-stat"><div class="s-label">${t['lbl-status']}</div><div class="s-value" style="color:${d.enabled!==false?'#34D399':'#EF4444'};font-size:9px">
        ${d.enabled!==false?t['lbl-enabled']:t['lbl-disabled']}
        <button class="act-btn ${d.enabled!==false?'cancel':'resume'}" onclick="toggleAgent('${id}',event)" style="font-size:9px;padding:2px 8px;margin-left:4px">${d.enabled!==false?t['lbl-disable']:t['lbl-enable']}</button>
      </div></div>
      <div class="p-stat"><div class="s-label">${t['lbl-next-run']}</div><div class="s-value" style="font-size:11px">${esc(nextRun(d.frequency||reg.frequency||''))}</div></div>
    </div>
    <div class="p-section">
      <div class="p-label">${t['lbl-token-budget']}</div>
      <div class="p-bar-wrap"><div class="p-bar-fill" style="width:${pct}%;background:${bc}"></div></div>
      <div style="font-size:10px;color:var(--m);margin-top:3px">
        ${d.tokensUsed>=1000?(d.tokensUsed/1000).toFixed(1)+'k':d.tokensUsed||0} / ${((d.tokenLimit||0)/1000).toFixed(0)}k (${pct}%)
        ${d.estimatedCost>0?` · ≈$${d.estimatedCost.toFixed(4)}`:'' }
      </div>
    </div>
    ${myFlows.length ? `<div class="p-section"><div class="p-label">${t['lbl-in-flows']}</div>${myFlows.map(f=>`<div style="font-size:9px;margin-top:4px;color:${f.color}">${esc(f.name)}: ${f.agents.map(a=>{const r=REGISTRY.find(x=>x.id===a);return a===id?`<b>[${esc(r?.name||a)}]</b>`:`<span style="color:var(--m)">${esc(r?.name||a)}</span>`;}).join(' → ')}</div>`).join('')}</div>` : ''}
    ${(d.tools||reg.tools||[]).length ? `<div class="p-section"><div class="p-label">${t['lbl-tools']}</div><div style="display:flex;flex-wrap:wrap;gap:4px;margin-top:4px">${(d.tools||reg.tools||[]).map(tl=>`<span style="font-size:9px;padding:2px 6px;border-radius:4px;background:var(--accent-bg);color:var(--acc)">${esc(tl)}</span>`).join('')}</div></div>` : ''}
    ${d.task ? `<div class="p-task" style="margin-top:12px"><div class="t-label">${t['lbl-last-task']}</div><div class="t-value">${esc(STATUS_JA[d.task.status] || d.task.status || '')} · ${esc(taskTitle(d.task))}</div><div class="t-value" style="margin-top:3px;color:var(--m)">${t['lbl-created']}: ${fmtDate(d.task.createdAt)} · ${t['lbl-updated']}: ${fmtDate(d.task.updatedAt)}</div>${d.task.error?`<div style="color:var(--error);font-size:10px;margin-top:4px">${esc(d.task.error.substring(0,150))}</div>`:''}</div>` : ''}
  `;

  // Draw avatar
  const dc = document.getElementById('detailCanvas');
  if (dc) {
    const shared = REGISTRY.filter((r) => r.avatar === reg.avatar).length > 1;
    drawGrid(dc.getContext('2d'), agentArt(reg.avatar, reg.id, reg.level || 1, shared),
      cmap(agentPalette(reg.category, reg.level || 1)), false);
  }

  document.getElementById('detail-overlay').classList.add('open');
}

function closeDetail() {
  document.getElementById('detail-overlay').classList.remove('open');
  document.getElementById('detail-panel')?.classList.remove('panel-wide', 'panel-fit');
}
function closeDetailIfBg(e) { if (e.target === document.getElementById('detail-overlay')) closeDetail(); }

/* ═══════════════════════════════════════════════════════════
   TASK MODALS
══════════════════════════════════════════════════════════════ */
let _taskModal = null;

function openTaskModal(status) {
  const tasks = ALL_BY_STATUS[status] || [];
  // Reuse detail overlay
  const title = `${STATUS_JA[status] || status}のタスク（${tasks.length}）`;
  document.getElementById('detail-content').innerHTML = `
    <div class="p-title">${esc(title)}</div>
    <div style="margin-top:14px">
      ${tasks.length ? tasks.map(t => `<div class="tl-item" ${t.id ? `role="button" tabindex="0" aria-label="タスクの詳細を開く" onclick="openTaskDetail('${t.id}')" style="cursor:pointer"`:''}>
        <div class="feed-dot ${t.status}" style="margin-top:4px;flex-shrink:0"></div>
        <div class="tl-body">
          <div class="tl-goal">${esc(taskTitle(t))}</div>
          <div class="tl-meta">${fmtDate(t.createdAt)}</div>
          ${t.error ? `<div style="color:var(--error);font-size:10px">${esc(t.error.substring(0,80))}</div>` : ''}
        </div>
        ${status==='pending'&&t.id?`<button class="act-btn cancel" aria-label="中止" title="中止" onclick="doTaskAction('${t.id}','cancel',this)"><i class="ni ni-close" aria-hidden="true"></i></button>`:''}
        ${status==='running'&&t.id?`<button class="act-btn stop" onclick="doTaskAction('${t.id}','stop',this)">⏹</button>`:''}
        ${(status==='failed'||status==='cancelled')&&t.id?`<button class="act-btn resume" onclick="doTaskAction('${t.id}','resume',this)">↻</button>`:''}
      </div>`).join('') : `<div style="color:var(--m);font-size:11px;padding:8px">${(_I18N[PROJECT_LANG]||_I18N.JP)['empty-tasks']}</div>`}
    </div>`;
  document.getElementById('detail-overlay').classList.add('open');
}

function openTaskDetail(taskId) {
  const all = [...(TASK_STATS.recent||[]), ...(TASK_STATS.upcoming||[]), ...Object.values(ALL_BY_STATUS).flat()];
  const t = all.find(x => x.id === taskId); if (!t) return;
  const tone = _taskTone(t.status);
  const i18n = _I18N[PROJECT_LANG]||_I18N.JP;
  const agentName = _taskAgentName(t.type);
  document.getElementById('detail-panel')?.classList.remove('panel-wide');
  document.getElementById('detail-content').innerHTML = `
    <div class="ws-sheet" id="task-sheet">
      <div class="ws-sheet-hd">
        <div class="p-title">${esc(taskTitle(t))}</div>
        <span class="cp-pill is-${tone}">${esc(STATUS_JA[t.status] || t.status)}</span>
      </div>
      <div class="p-sub">${esc([agentName, t.id ? t.id.substring(0, 12) : ''].filter(Boolean).join(' · '))}</div>
      <div class="p-section"><div class="p-label">${i18n['lbl-goal']}</div><div class="p-value">${esc(t.goal||'—')}</div></div>
      <div class="p-row">
        ${t.priority!=null?`<div class="p-stat"><div class="s-label">${i18n['lbl-priority']}</div><div class="s-value">${t.priority}</div></div>`:''}
        ${t.createdAt?`<div class="p-stat"><div class="s-label">${i18n['lbl-created']}</div><div class="s-value" style="font-size:11px">${fmtDate(t.createdAt)}</div></div>`:''}
        ${t.updatedAt?`<div class="p-stat"><div class="s-label">${i18n['lbl-updated']}</div><div class="s-value" style="font-size:11px">${fmtDate(t.updatedAt)}</div></div>`:''}
        ${t.reviewScore!=null?`<div class="p-stat"><div class="s-label">${i18n['lbl-review']}</div><div class="s-value">${t.reviewScore}/10</div></div>`:''}
      </div>
      ${t.result?`<div class="p-section"><div class="p-label">${i18n['lbl-result']}</div><div class="p-value" style="white-space:pre-wrap;font-size:11px">${esc(t.result.substring(0,500))}</div></div>`:''}
      ${t.error?`<div class="p-section"><div class="p-label" style="color:var(--error)">${i18n['lbl-error']}</div><div class="p-value" style="color:var(--error)">${esc(t.error)}</div></div>`:''}
      ${t.branch?`<div class="p-section"><div class="p-label">${i18n['lbl-branch']}</div><div class="p-value" style="font-family:monospace">${esc(t.branch)}</div></div>`:''}
      ${t.prUrl?`<div class="p-section"><div class="p-label">${i18n['lbl-pr']}</div><div class="p-value"><a href="${esc(t.prUrl)}" target="_blank" rel="noopener">${esc(t.prUrl)}</a></div></div>`:''}
      <div class="ws-row" style="margin-top:8px">
        ${t.status==='pending'?`<button type="button" class="ws-btn is-danger" aria-label="中止" title="中止" onclick="doTaskAction('${esc(t.id)}','cancel',this)">${i18n['act-cancel']}</button>`:''}
        ${t.status==='running'?`<button type="button" class="ws-btn is-danger" onclick="doTaskAction('${esc(t.id)}','stop',this)">${i18n['act-stop']}</button>`:''}
        ${(t.status==='failed'||t.status==='cancelled')?`<button type="button" class="ws-btn is-pri" onclick="doTaskAction('${esc(t.id)}','resume',this)">${i18n['act-resume']}</button>`:''}
      </div>
    </div>`;
  document.getElementById('detail-overlay').classList.add('open');
}

/* ═══════════════════════════════════════════════════════════
   ACTION HANDLERS
══════════════════════════════════════════════════════════════ */
async function doTaskAction(taskId, action, btn) {
  btn.disabled = true; const orig = btn.textContent; btn.textContent = '…';
  try {
    const r = await fetch(apiUrl(`/api/tasks/${taskId}/action`), {
      method:'POST', headers:{..._authHeaders(),'Content-Type':'application/json'}, body:JSON.stringify({action})
    });
    const j = await r.json();
    if (j.ok) { btn.textContent = '✓'; btn.style.color = 'var(--grn)'; setTimeout(() => loadDashboard(), 800); }
    else { btn.textContent = j.error || 'ERR'; btn.style.color = 'var(--error)'; setTimeout(()=>{ btn.textContent=orig; btn.style.color=''; btn.disabled=false; }, 2000); }
  } catch { btn.textContent = 'ERR'; btn.style.color = 'var(--error)'; setTimeout(()=>{ btn.textContent=orig; btn.style.color=''; btn.disabled=false; }, 2000); }
}

async function toggleAgent(agentId, e) {
  if (e && e.stopPropagation) e.stopPropagation();
  const d = DETAIL_DATA[agentId]; const current = d ? d.enabled !== false : true;
  if (e && e.target) e.target.disabled = true;
  await fetch(apiUrl(`/api/agents/${agentId}/settings`), {
    method:'POST', headers:{..._authHeaders(),'Content-Type':'application/json'}, body:JSON.stringify({ enabled: !current })
  }).catch(()=>{});
  loadDashboard();
}

async function toggleSource(id, enabled) {
  const row = document.querySelector(`.src-row[data-id="${id}"]`);
  const dot = row?.querySelector('.src-toggle');
  if (dot) { dot.classList.toggle('on', enabled); dot.classList.toggle('off', !enabled); }
  await fetch(apiUrl(`/api/sources/${id}`), {
    method:'PATCH', headers:{..._authHeaders(),'Content-Type':'application/json'}, body:JSON.stringify({ enabled })
  }).catch(()=>{});
}

function blockSource(id) {
  const row = document.querySelector(`.src-row[data-id="${id}"]`);
  showConfirm('このソースをブロックしますか？', async () => {
    if (row) row.style.opacity = '0.3';
    await fetch(apiUrl(`/api/sources/${id}/block`), {
      method:'POST', headers:{..._authHeaders(),'Content-Type':'application/json'},
      body: JSON.stringify({ reason: 'manually blocked' })
    }).catch(()=>{});
    showToast('ソースをブロックしました。', 'success');
    loadDashboard();
  }, row);
}

function unblockSource(id) {
  const row = document.querySelector(`.src-row[data-id="${id}"]`);
  showConfirm('このソースのブロックを解除しますか？', async () => {
    await fetch(apiUrl(`/api/sources/${id}/unblock`), { method:'POST', headers:_authHeaders() }).catch(()=>{});
    showToast('ソースのブロックを解除しました。', 'success');
    loadDashboard();
  }, row);
}

async function inboxDone(id) {
  const row = document.querySelector(`[data-id="${id}"]`); if (row) row.style.opacity = '0.3';
  await fetch(apiUrl(`/api/inbox/${id}/done`), { method:'POST', headers:_authHeaders() }).catch(()=>{});
  row?.remove();
  if (window._inboxData?.pending) window._inboxData.pending = window._inboxData.pending.filter((x) => x.id !== id);
  _renderBadges();
  if (!window._inboxData?.pending?.length && _iTab === 'pending') _renderInboxList('pending');
  if (document.querySelector(`#inbox-sheet[data-inbox-id="${id}"]`)) closeDetail();
}

function inboxIgnore(id) {
  const row = document.querySelector(`[data-id="${id}"]`);
  showConfirm('解決せずに閉じますか？', async () => {
    if (row) row.style.opacity = '0.3';
    await fetch(apiUrl(`/api/inbox/${id}/ignore`), { method:'POST', headers:_authHeaders() }).catch(()=>{});
    row?.remove();
    if (window._inboxData?.pending) window._inboxData.pending = window._inboxData.pending.filter((x) => x.id !== id);
    _renderBadges();
    if (!window._inboxData?.pending?.length && _iTab === 'pending') _renderInboxList('pending');
    if (document.querySelector(`#inbox-sheet[data-inbox-id="${id}"]`)) closeDetail();
  }, row);
}

function markMerged(id) {
  const row = document.querySelector(`[data-merge-id="${id}"]`);
  showConfirm('マージ済みとしてマークしますか？', async () => {
    const res = await fetch(apiUrl(`/api/merges/${encodeURIComponent(id)}/mark-merged`), { method:'POST', headers:_authHeaders() });
    if (res.ok) row?.remove();
  }, row);
}

function dismissMerge(id) {
  const row = document.querySelector(`[data-merge-id="${id}"]`);
  showConfirm('この提案を無視しますか？', async () => {
    const res = await fetch(apiUrl(`/api/merges/${encodeURIComponent(id)}/dismiss`), { method:'POST', headers:_authHeaders() });
    if (res.ok) row?.remove();
  }, row);
}

async function researchFollowup(pageSlug, question, btn) {
  btn.disabled = true; btn.textContent = '…';
  const res = await fetch(apiUrl('/api/wiki/followup'), {
    method:'POST', headers:{..._authHeaders(),'Content-Type':'application/json'}, body:JSON.stringify({ pageSlug, question, mode:'queue' })
  });
  if (res.ok) { btn.textContent = '✓ Queued'; btn.closest('div').parentElement?.style.setProperty('opacity','0.4'); }
  else { btn.disabled = false; btn.textContent = '🔬 Research'; }
}

async function dismissFollowup(pageSlug, question, btn) {
  btn.disabled = true; btn.textContent = '…';
  const res = await fetch(apiUrl('/api/wiki/followup'), {
    method:'POST', headers:{..._authHeaders(),'Content-Type':'application/json'}, body:JSON.stringify({ pageSlug, question, mode:'dismiss' })
  });
  if (res.ok) btn.closest('div').parentElement?.remove();
  else { btn.disabled = false; btn.textContent = '✕'; }
}

function deleteVault(id) {
  const row = document.querySelector(`[data-vault-id="${id}"]`);
  showConfirm(`ヴォールト「${id}」を削除しますか？GitHubリポジトリは削除されません。`, async () => {
    const res = await fetch(apiUrl(`/api/vaults/${encodeURIComponent(id)}`), { method:'DELETE', headers:_authHeaders() });
    if (res.ok) row?.remove();
    else showToast('削除できませんでした（' + res.status + '）', 'error');
  }, row);
}

async function runBase(id) {
  const resEl = document.getElementById('baseResult-' + id); if (resEl) { resEl.style.display = 'block'; resEl.textContent = 'Running…'; }
  const res = await fetch(apiUrl(`/api/bases/${encodeURIComponent(id)}/run`), { method:'POST', headers:_authHeaders() }).catch(()=>null);
  if (!resEl) return;
  if (!res || !res.ok) { resEl.textContent = 'Run failed: ' + (res?.status || 'error'); return; }
  const data = await res.json().catch(()=>({}));
  resEl.textContent = JSON.stringify(data, null, 2);
}

function deleteBase(id) {
  const row = document.querySelector(`[data-base-slug="${id}"]`);
  showConfirm(`ベース「${id}」を削除しますか？`, async () => {
    const res = await fetch(apiUrl(`/api/bases/${encodeURIComponent(id)}`), { method:'DELETE', headers:_authHeaders() });
    if (res.ok) row?.remove();
    else showToast('削除できませんでした（' + res.status + '）', 'error');
  }, row);
}

/* ═══════════════════════════════════════════════════════════
   BADGES (nav + mobile)
══════════════════════════════════════════════════════════════ */
function _renderBadges() {
  const pendingCount = (TASK_STATS.upcoming || []).length;
  const inboxCount = (window._inboxData?.pending || []).length;

  ['tasks-badge','mob-tasks-badge'].forEach(id => {
    const el = document.getElementById(id); if (!el) return;
    el.textContent = pendingCount || '';
    el.style.display = pendingCount > 0 ? '' : 'none';
  });
  ['inbox-badge','mob-inbox-badge'].forEach(id => {
    const el = document.getElementById(id); if (!el) return;
    el.textContent = inboxCount || '';
    el.style.display = inboxCount > 0 ? '' : 'none';
  });
}

/* ═══════════════════════════════════════════════════════════
   ANALYTICS CHARTS (canvas)
══════════════════════════════════════════════════════════════ */
let _chartMode = 'bar', _chartInited = false;
const _CD = { days:[], linesOn:{total:true,done:true,failed:true,flash:true,pro:true,cost:true}, hoverDay:null, maxV:1, costMax:0.01, flashFrac:.5, PL:32, PR:42, PT:14, PB:38, H:215, W:0 };
const _LINES = [
  {key:'total', color:'#60A5FA',width:2,   fill:true,  dash:null, dk:'total'},
  {key:'done',  color:'#34D399',width:1.5, fill:false, dash:null, dk:'completed'},
  {key:'failed',color:'#EF4444',width:1.5, fill:false, dash:null, dk:'failed'},
  {key:'flash', color:'#22D3EE',width:1,   fill:false, dash:[4,3],dk:'flash'},
  {key:'pro',   color:'#A78BFA',width:1,   fill:false, dash:[4,3],dk:'pro'},
  {key:'cost',  color:'#FBBF24',width:1.5, fill:false, dash:null, dk:'cost', axis:'right'},
];

function _initCharts() {
  if (!document.getElementById('cost-chart')) return;
  _buildDays();
  drawCostChart();
}

async function _loadAnalytics() {
  try {
    const res = await fetch(apiUrl('/api/analytics'), { headers: _authHeaders() });
    if (!res.ok) return;
    const d = await res.json();

    // KPIs
    const today = d.today || new Date().toISOString().split('T')[0];
    const todayTasks = (d.byDay?.[today]?.total) ?? 0;
    const todayFail  = (d.byDay?.[today]?.failed) ?? 0;
    const newsTotal  = (d.newsHistory || []).reduce((s, n) => s + n.count, 0);
    _setText('kpi-tasks-today', todayTasks);
    _setText('kpi-tasks-fail', todayFail > 0 ? `${todayFail} 件失敗` : '');
    _setText('kpi-queue', TASK_STATS?.byStatus ? ((TASK_STATS.byStatus.pending||0) + (TASK_STATS.byStatus.running||0)) : '—');
    _setText('kpi-cost-today', `$${(COST_BY_DAY[d.today] || 0).toFixed(2)}`);
    _setText('kpi-news', newsTotal);
    _renderUsageKpis();

    // Task activity chart
    _drawTaskChart(d.byDay || {});

    // Task type breakdown
    const typeList = document.getElementById('task-type-list');
    if (typeList) {
      const entries = Object.entries(d.byType || {}).sort((a,b) => b[1]-a[1]).slice(0, 12);
      const max = Math.max(1, ...entries.map(([,v]) => v));
      typeList.innerHTML = entries.map(([type, cnt]) => {
        const pct = Math.round(cnt/max*100);
        return `<div class="tt-row">
          <span class="tt-name">${esc(type)}</span>
          <div class="tt-bar"><div class="tt-fill" style="width:${pct}%"></div></div>
          <span class="tt-cnt">${cnt}</span>
        </div>`;
      }).join('') || '<div class="an-empty">データなし</div>';
    }

    // Mail run log
    const mailLog = document.getElementById('mail-run-log');
    if (mailLog) {
      if (!d.mailRuns?.length) {
        mailLog.innerHTML = '<div class="an-empty">メールタスク実行記録なし</div>';
      } else {
        mailLog.innerHTML = d.mailRuns.slice(0, 8).map(r => {
          const dt = new Date(r.date).toLocaleString('ja-JP', { month:'short', day:'numeric', hour:'2-digit', minute:'2-digit' });
          const ok = r.status === 'completed';
          const msg = ok ? (r.result || 'OK').slice(0, 60) : (r.error || 'failed').slice(0, 60);
          return `<div class="ml-row">
            <span class="st-dot ${ok ? 'is-ok' : 'is-bad'}" aria-label="${ok ? '成功' : '失敗'}"></span>
            <div><div class="ml-date">${dt}</div><div class="ml-msg">${esc(msg)}</div></div>
          </div>`;
        }).join('');
      }
    }
  } catch { /* silent */ }
}

function _setText(id, val) { const el = document.getElementById(id); if (el) el.textContent = val; }

function _drawTaskChart(byDay) {
  const canvas = document.getElementById('task-chart'); if (!canvas) return;
  const days = [];
  for (let i = 6; i >= 0; i--) {
    const d = new Date(Date.now() - i*86400000);
    const key = d.toISOString().split('T')[0];
    const label = ['Su','Mo','Tu','We','Th','Fr','Sa'][d.getDay()];
    days.push({ key, label, completed: byDay[key]?.completed||0, failed: byDay[key]?.failed||0, total: byDay[key]?.total||0 });
  }
  const dpr = window.devicePixelRatio||1;
  const par = canvas.parentElement;
  const W = par ? par.clientWidth - 28 : 300, H = 140, PL=32, PR=8, PT=8, PB=28;
  canvas.width = W*dpr; canvas.height = H*dpr; canvas.style.width=W+'px'; canvas.style.height=H+'px';
  const ctx = canvas.getContext('2d'); ctx.scale(dpr, dpr);
  const CT = _chartTheme();
  ctx.fillStyle = CT.bg; ctx.fillRect(0,0,W,H);
  const CW = W-PL-PR, CH = H-PT-PB;
  const n = days.length, gap = CW/n, barW = Math.max(4, gap*.6);
  const maxV = Math.max(1, ...days.map(d=>d.total));
  days.forEach((d, i) => {
    const x = PL + i*gap + gap/2 - barW/2;
    const bh = (d.total/maxV)*CH;
    ctx.fillStyle = '#34D39966'; ctx.fillRect(x, PT+CH-bh, barW, bh);
    const fh = (d.failed/maxV)*CH;
    if (fh>0) { ctx.fillStyle = '#EF444466'; ctx.fillRect(x, PT+CH-fh, barW, fh); }
    ctx.fillStyle = CT.label; ctx.font = '9px Courier New'; ctx.textAlign='center';
    ctx.fillText(d.label, x+barW/2, H-PB+13);
    if (d.total>0) { ctx.fillStyle=CT.axis; ctx.font='8px Courier New'; ctx.fillText(d.total, x+barW/2, PT+CH-bh-2); }
  });
  [0,.5,1].forEach(r => {
    const y = PT+CH*(1-r); ctx.fillStyle=CT.label; ctx.font='8px Courier New'; ctx.textAlign='right';
    ctx.fillText(Math.round(maxV*r), PL-3, y+3);
    ctx.strokeStyle=CT.grid; ctx.lineWidth=.5; ctx.beginPath(); ctx.moveTo(PL,y); ctx.lineTo(W-PR,y); ctx.stroke();
  });
}

function _buildDays() {
  let ft = 0, pt = 0;
  for (const [type, cnt] of Object.entries(TASK_STATS.byType || {})) {
    if (TASK_MODEL_MAP[type] === 'flash') ft += cnt; else pt += cnt;
  }
  _CD.flashFrac = (ft+pt) > 0 ? ft/(ft+pt) : .5;
  _CD.days = [];
  for (let i = 6; i >= 0; i--) {
    const d = new Date(Date.now() - i*86400000);
    const key = d.toISOString().split('T')[0];
    const label = ['Su','Mo','Tu','We','Th','Fr','Sa'][d.getDay()];
    const co = TASK_STATS.byDay?.[key]?.completed||0, fa = TASK_STATS.byDay?.[key]?.failed||0, tot = co+fa;
    const cost = COST_BY_DAY?.[key] || 0;
    _CD.days.push({key,label,completed:co,failed:fa,total:tot,flash:Math.round(tot*_CD.flashFrac),pro:Math.round(tot*(1-_CD.flashFrac)),cost});
  }
  _CD.maxV = Math.max(1,..._CD.days.map(d=>d.total));
  _CD.costMax = Math.max(0.01,..._CD.days.map(d=>d.cost));
}

function _chartTheme() {
  const cs = getComputedStyle(document.documentElement), g = v => cs.getPropertyValue(v).trim();
  return { bg:g('--bg')||'#e7eaf1', grid:g('--div')||'#ccd3e0', axis:g('--m')||'#5c6478', label:g('--m2')||'#717b92', txt:g('--txt')||'#2b3350', warn:g('--yel')||'#f59e0b' };
}

function setCostTab(el, mode) {
  _chartMode = mode;
  document.querySelectorAll('.chart-tab[data-ctab]').forEach(t => t.classList.toggle('active', t === el));
  const lt = document.getElementById('line-toggles'); if (lt) lt.classList.toggle('hidden', mode !== 'line');
  if (mode === 'bar') drawCostChart();
  else if (mode === 'line') drawLineChart(null, null, null);
}

function drawCostChart() {
  const lc = document.getElementById('cost-chart'); if (!lc) return;
  const dpr = window.devicePixelRatio||1, par = lc.parentElement;
  const W = par ? par.clientWidth - 28 : 500, H = 160, PL=40, PR=12, PT=10, PB=30;
  lc.width = W*dpr; lc.height = H*dpr; lc.style.width = W+'px'; lc.style.height = H+'px';
  const ctx = lc.getContext('2d'); ctx.scale(dpr, dpr);
  const CT = _chartTheme();
  ctx.fillStyle = CT.bg; ctx.fillRect(0,0,W,H);
  const CW = W-PL-PR, CH = H-PT-PB;
  const days = _CD.days, n = days.length, barW = Math.max(4, CW/n*.6), gap = CW/n;
  const maxV = Math.max(1, ...days.map(d => d.total));
  days.forEach((d, i) => {
    const x = PL + i*gap + gap/2 - barW/2, bh = (d.total/maxV)*CH;
    ctx.fillStyle = '#60A5FA66'; ctx.fillRect(x, PT+CH-bh, barW, bh);
    const fh = (d.failed/maxV)*CH;
    if (fh > 0) { ctx.fillStyle = '#EF444466'; ctx.fillRect(x, PT+CH-fh, barW, fh); }
    const isH = d.key === _CD.hoverDay;
    ctx.fillStyle = isH ? CT.txt : CT.label; ctx.font = (isH ? 'bold ' : '') + '9px Courier New';
    ctx.textAlign = 'center'; ctx.fillText(d.label, x+barW/2, H-PB+13);
    if (d.total > 0) { ctx.fillStyle = CT.axis; ctx.font = '8px Courier New'; ctx.fillText(d.total, x+barW/2, PT+CH-bh-2); }
  });
  // Left axis
  [0,.5,1].forEach(r => {
    const y = PT+CH*(1-r); ctx.fillStyle = CT.label; ctx.font = '8px Courier New'; ctx.textAlign = 'right';
    ctx.fillText(Math.round(maxV*r), PL-3, y+3);
    ctx.strokeStyle = CT.grid; ctx.lineWidth = .5; ctx.beginPath(); ctx.moveTo(PL,y); ctx.lineTo(W-PR,y); ctx.stroke();
  });
}

function drawLineChart(hoverDay, cxX, hovLine) {
  const lc = document.getElementById('cost-chart'); if (!lc) return;
  const dpr = window.devicePixelRatio||1, par = lc.parentElement;
  const W = par ? par.clientWidth-28 : 500, H = _CD.H; _CD.W = W;
  lc.width = W*dpr; lc.height = H*dpr; lc.style.width = W+'px'; lc.style.height = H+'px';
  const ctx = lc.getContext('2d'); ctx.scale(dpr, dpr);
  const {PL,PR,PT,PB} = _CD, CW = W-PL-PR, CH = H-PT-PB, maxV = _CD.maxV;
  const CT = _chartTheme();
  ctx.fillStyle = CT.bg; ctx.fillRect(0,0,W,H);
  const hdi = hoverDay ? _CD.days.findIndex(d=>d.key===hoverDay) : -1;
  if (hdi >= 0) { ctx.fillStyle='rgba(128,128,128,.07)'; ctx.fillRect(PL+hdi*(CW/6)-CW/12,PT,CW/6,CH); }
  [0,.25,.5,.75,1].forEach(r => {
    const y = PT+CH*(1-r);
    ctx.strokeStyle = CT.grid; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(PL,y); ctx.lineTo(W-PR,y); ctx.stroke();
    if (r > 0) { ctx.fillStyle = CT.axis; ctx.font = '9px Courier New'; ctx.textAlign = 'right'; ctx.fillText(Math.round(maxV*r), PL-3, y+3); }
  });
  _CD.days.forEach((d,i) => {
    const x = PL+i*(CW/6), isH = d.key === hoverDay;
    ctx.fillStyle = isH ? CT.txt : CT.label; ctx.font = (isH?'bold ':'')+'10px Courier New'; ctx.textAlign = 'center';
    ctx.fillText(d.label, x, H-PB+12);
  });
  _LINES.forEach(ls => {
    if (!_CD.linesOn[ls.key]) return;
    const scale = ls.axis === 'right' ? _CD.costMax : maxV; if (scale <= 0) return;
    const isHov = ls.key === hovLine;
    const pts = _CD.days.map((d,i) => ({x:PL+i*(CW/6), y:PT+CH*(1-(d[ls.dk]||0)/scale)}));
    ctx.strokeStyle = ls.color; ctx.lineWidth = isHov ? ls.width*2.5 : ls.width;
    ctx.globalAlpha = (hovLine && !isHov) ? .4 : 1;
    if (ls.dash) ctx.setLineDash(ls.dash); else ctx.setLineDash([]);
    ctx.beginPath();
    pts.forEach((p,i) => { if (i===0) ctx.moveTo(p.x,p.y); else { const prev=pts[i-1],mx=(prev.x+p.x)/2; ctx.bezierCurveTo(mx,prev.y,mx,p.y,p.x,p.y); } });
    ctx.stroke(); ctx.setLineDash([]);
    pts.forEach(p => { ctx.fillStyle=ls.color; ctx.beginPath(); ctx.arc(p.x,p.y,isHov?3.5:2.5,0,Math.PI*2); ctx.fill(); });
    ctx.globalAlpha = 1;
  });
}

window.addEventListener('themechange', () => { if (_chartMode==='bar') drawCostChart(); else drawLineChart(null,null,null); });

/* ═══════════════════════════════════════════════════════════
   DOCS VIEWER
══════════════════════════════════════════════════════════════ */
let _docsInited = false, _activeDoc = null;

function _renderDocsTree(sections) {
  const el = document.getElementById('docs-tree'); if (!el) return;
  if (!sections || !sections.length) { el.innerHTML = '<div class="docs-welcome" style="font-size:11px">No docs configured.</div>'; return; }
  el.innerHTML = sections.map(sec => `
    <div class="docs-section">
      <div class="docs-section-label">${esc(sec.label || 'General')}</div>
      ${(sec.docs || []).map(d => `<button class="docs-tree-item" data-doc-slug="${esc(d.slug||'')}" onclick="loadDoc(this,'${esc(d.slug||'')}','${esc(d.title||d.slug||'')}')">${esc(d.title||d.slug||'')}</button>`).join('')}
    </div>`).join('');
}

async function _initDocsIfNeeded() {
  if (_docsInited || !API_BASE) return;
  _docsInited = true;
  const el = document.getElementById('docs-tree');
  if (el) el.innerHTML = '<div class="docs-welcome" style="font-size:11px">読み込み中…</div>';
  try {
    const res = await fetch(apiUrl('/api/docs/list'), { headers: _authHeaders() });
    if (res.status === 401) { _handleUnauthorized(); return; }
    const data = await res.json();
    _renderDocsTree(data.sections || []);
  } catch (e) {
    if (el) el.innerHTML = `<div class="docs-welcome" style="font-size:11px;color:var(--error)">ドキュメントを読み込めませんでした</div>`;
  }
}

async function loadDoc(btn, path, label) {
  if (!path) return;
  document.querySelectorAll('.docs-tree-item').forEach(b => b.classList.toggle('active', b === btn));
  const reader = document.getElementById('docs-reader');
  reader.innerHTML = '<div class="docs-loading">読み込み中…</div>';
  try {
    const res = await fetch(apiUrl(`/api/docs/file?slug=${encodeURIComponent(path)}`), { headers: _authHeaders() });
    if (!res.ok) throw new Error(res.status);
    const data = await res.json();
    // Phone: list → document, one pane at a time, as in the wiki (the reader was an empty box under the list).
    reader.innerHTML = `<button class="wiki-back" onclick="closeDocReading()">一覧にもどる</button>`
      + `<div class="docs-content"><h1>${esc(label)}</h1>${_markdownToHtml(data.content || '')}</div>`;
    document.querySelector('#page-docs .docs-layout')?.classList.add('reading');
    window.scrollTo({ top: 0, behavior: 'instant' });
    if (window.mermaid) {
      const nodes = reader.querySelectorAll('.mermaid');
      if (nodes.length) mermaid.run({ nodes }).catch(() => {});
    }
  } catch (e) {
    reader.innerHTML = `<div class="docs-welcome" style="color:var(--error)">読み込めませんでした: ${esc(e.message)}</div>`;
  }
}

/* ═══════════════════════════════════════════════════════════
   WIKI VIEWER
══════════════════════════════════════════════════════════════ */
let _wikiInited = false, _wikiPages = [], _wikiFiles = [], _wikiQuery = '';
let _wikiTab = 'pages'; // 'pages' | 'files'
let _wikiSelectMode = false, _wikiSelected = new Set();

async function _initWikiIfNeeded() {
  if (_wikiInited || !API_BASE) return;
  _wikiInited = true;
  const treeEl = document.getElementById('wiki-tree');
  if (treeEl) treeEl.innerHTML = '<div class="docs-welcome" style="font-size:11px">読み込み中…</div>';
  try {
    const res = await fetch(apiUrl('/api/wiki/pages'), { headers: _authHeaders() });
    if (res.status === 401) { _handleUnauthorized(); return; }
    const data = await res.json();
    _wikiPages = data.pages || [];
    _renderWikiTree(_wikiPages);
  } catch (e) {
    if (treeEl) treeEl.innerHTML = `<div class="docs-welcome" style="font-size:11px;color:var(--error)">Wikiを読み込めませんでした</div>`;
  }
}

async function _loadWikiFiles() {
  const treeEl = document.getElementById('wiki-tree'); if (!treeEl) return;
  if (_wikiFiles.length) { _renderWikiFiles(_wikiFiles); return; }
  treeEl.innerHTML = '<div class="docs-welcome" style="font-size:11px">Loading files…</div>';
  try {
    const res = await fetch(apiUrl('/api/wiki/files'), { headers: _authHeaders() });
    if (!res.ok) throw new Error(res.status);
    const data = await res.json();
    _wikiFiles = data.files || [];
    _renderWikiFiles(_wikiFiles);
  } catch (e) {
    treeEl.innerHTML = `<div class="docs-welcome" style="font-size:11px;color:var(--error)">ファイルを読み込めませんでした: ${esc(e.message)}</div>`;
  }
}

function setWikiTab(tab) {
  _wikiTab = tab;
  _wikiQuery = '';
  const searchEl = document.getElementById('wiki-search');
  if (searchEl) searchEl.value = '';
  document.getElementById('wiki-tab-pages')?.classList.toggle('active', tab === 'pages');
  document.getElementById('wiki-tab-files')?.classList.toggle('active', tab === 'files');
  if (tab === 'pages') _renderWikiTree(_wikiPages);
  else _loadWikiFiles();
}

function _wikiSearchInput(q) {
  _wikiQuery = (q || '').toLowerCase().trim();
  if (_wikiTab === 'pages') {
    _renderWikiTree(_wikiQuery
      ? _wikiPages.filter(p =>
          p.title.toLowerCase().includes(_wikiQuery) ||
          (p.category || '').toLowerCase().includes(_wikiQuery) ||
          (p.tags || []).some(t => t.toLowerCase().includes(_wikiQuery)))
      : _wikiPages);
  } else {
    _renderWikiFiles(_wikiQuery
      ? _wikiFiles.filter(f => f.path.toLowerCase().includes(_wikiQuery))
      : _wikiFiles);
  }
}

// keep old name working for any existing callers
function filterWikiPages(q) { _wikiSearchInput(q); }

/* A wiki page card, note.com's homepage shape: title, an excerpt of the actual writing, and the
   concepts it covers. The tree only ever showed titles, which made the wiki a filing cabinet —
   you had to open a page to find out whether it was the one you wanted. */
function _wikiCard(p) {
  const selAttr = _wikiSelectMode ? `data-wiki-sel="${esc(p.slug)}"` : '';
  const selBox = _wikiSelectMode
    ? `<input type="checkbox" class="wiki-sel-cb" ${_wikiSelected.has(p.slug) ? 'checked' : ''}
         onclick="event.stopPropagation();_wikiToggleSel('${esc(p.slug)}')">`
    : '';
  const concepts = (p.concepts || []).slice(0, 3)
    .map((c) => `<span class="wc-tag">${esc(c)}</span>`).join('');
  // No summary is the honest case for older pages — say so rather than leaving a blank block,
  // which reads as a loading failure.
  const body = p.summary
    ? `<div class="wc-sum">${esc(p.summary)}</div>`
    : `<div class="wc-sum wc-empty">要約なし</div>`;

  return `<button class="wiki-card${_wikiSelected.has(p.slug) ? ' wiki-sel-active' : ''}" ${selAttr}
      onclick="loadWikiPage(this,'${esc(p.slug)}','${esc(p.title)}')">
    ${selBox}
    <div class="wc-head">
      <span class="wc-title">${esc(p.title)}</span>
      ${p.category ? `<span class="wc-cat">${esc(_WIKI_CAT_JA[String(p.category).toLowerCase()] || p.category)}</span>` : ''}
    </div>
    ${body}
    <div class="wc-foot">
      ${concepts}
      ${p.updatedAt ? `<span class="wc-date">${esc(relTime(p.updatedAt))}</span>` : ''}
    </div>
  </button>`;
}

function _wikiItemBtn(id, label, badge, isFile) {
  const selAttr = _wikiSelectMode ? `data-wiki-sel="${esc(id)}"` : '';
  const checked = _wikiSelected.has(id) ? 'checked' : '';
  const selBox = _wikiSelectMode
    ? `<input type="checkbox" class="wiki-sel-cb" ${checked} onclick="event.stopPropagation();_wikiToggleSel('${esc(id)}')">`
    : '';
  const clickFn = isFile
    ? `loadWikiFile(this,'${esc(id)}')`
    : `loadWikiPage(this,'${esc(id)}','${esc(label)}')`;
  return `<button class="wiki-flat-item${_wikiSelected.has(id)?' wiki-sel-active':''}" ${selAttr} onclick="${clickFn}">
    ${selBox}<span class="wiki-flat-title">${esc(label)}</span>${badge ? `<span class="wiki-cat-badge">${esc(badge)}</span>` : ''}
  </button>`;
}

function _wikiToggleSel(id) {
  if (_wikiSelected.has(id)) _wikiSelected.delete(id);
  else _wikiSelected.add(id);
  const countEl = document.getElementById('wiki-select-count');
  if (countEl) { const t=_I18N[PROJECT_LANG]||_I18N.JP; countEl.textContent = `${_wikiSelected.size}${t['wiki-selected']}`; }
  document.querySelectorAll(`[data-wiki-sel="${CSS.escape(id)}"]`).forEach(el => {
    el.classList.toggle('wiki-sel-active', _wikiSelected.has(id));
    const cb = el.querySelector('.wiki-sel-cb');
    if (cb) cb.checked = _wikiSelected.has(id);
  });
}

function toggleWikiSelect() {
  _wikiSelectMode = !_wikiSelectMode;
  if (!_wikiSelectMode) _wikiSelected.clear();
  const bar = document.getElementById('wiki-select-bar');
  if (bar) bar.style.display = _wikiSelectMode ? 'flex' : 'none';
  const fab = document.getElementById('wiki-fab');
  if (fab) { fab.textContent = _wikiSelectMode ? '✕' : '＋'; fab.title = _wikiSelectMode ? 'Cancel selection' : 'Select multiple files'; }
  const countEl = document.getElementById('wiki-select-count');
  if (countEl) { const t=_I18N[PROJECT_LANG]||_I18N.JP; countEl.textContent = `0${t['wiki-selected']}`; }
  if (_wikiTab === 'pages') _renderWikiTree(_wikiPages);
  else _renderWikiFiles(_wikiFiles);
}

function _renderWikiTree(pages) {
  const treeEl = document.getElementById('wiki-tree'); if (!treeEl) return;
  // Preserve fab button
  const fab = document.getElementById('wiki-fab');
  if (!pages.length) {
    treeEl.innerHTML = `<div class="docs-welcome" style="font-size:11px">${(_I18N[PROJECT_LANG]||_I18N.JP)['wiki-no-pages']}</div>`;
    if (fab) treeEl.appendChild(fab);
    return;
  }

  if (_wikiQuery) {
    treeEl.innerHTML = `<div class="wiki-count">${pages.length}${(_I18N[PROJECT_LANG]||_I18N.JP)['wiki-results-label']}</div>`
      + `<div class="wiki-col">${pages.map(_wikiCard).join('')}</div>`;
  } else {
    const recent = pages.slice(0, 12);
    const groups = {};
    for (const p of pages) { const c = p.category||'General'; (groups[c]||(groups[c]=[])).push(p); }
    const catCount = Object.keys(groups).length;
    const _wt=_I18N[PROJECT_LANG]||_I18N.JP;
    /* Recent pages scroll sideways, the way note's homepage puts its newest work in a rail: the
       most recent handful is what you actually came for, and a rail shows more of them in the
       height a stacked list spends on three. Categories below stay vertical, in two columns on a
       wide screen, because those are browsed rather than skimmed. */
    treeEl.innerHTML =
      `<div class="wiki-count">${pages.length} ${_wt['wiki-pages-label']} · ${catCount} ${_wt['wiki-cats-label']}</div>` +
      `<div class="docs-section">
         <div class="docs-section-label">${_wt['wiki-recent-label']}</div>
         <div class="wiki-rail">${recent.map(_wikiCard).join('')}</div>
       </div>` +
      Object.entries(groups).map(([cat,ps])=>`<details class="wiki-cat-group">
        <summary class="docs-section-label wiki-cat-summary">${esc(_WIKI_CAT_JA[cat.toLowerCase()] || cat)} <span class="wiki-cat-count">${ps.length}</span></summary>
        <div class="wiki-col">${ps.map(_wikiCard).join('')}</div>
      </details>`).join('');
  }
  if (fab) treeEl.appendChild(fab);
}

function _renderWikiFiles(files) {
  const treeEl = document.getElementById('wiki-tree'); if (!treeEl) return;
  const fab = document.getElementById('wiki-fab');
  if (!files.length) {
    treeEl.innerHTML = `<div class="docs-welcome" style="font-size:11px">${(_I18N[PROJECT_LANG]||_I18N.JP)['wiki-no-files']}</div>`;
    if (fab) treeEl.appendChild(fab);
    return;
  }
  // Group by ext type: md, json, other
  const _xt = _I18N[PROJECT_LANG] || _I18N.JP;
  const EXT_LABEL = { md:'Markdown', json:'JSON', txt:_xt['ext-txt'], yaml:'YAML', yml:'YAML', js:_xt['ext-scripts'], ts:_xt['ext-scripts'], py:'Python' };
  const groups = {};
  for (const f of files) {
    const grp = EXT_LABEL[f.ext] || (f.dir ? f.dir.split('/')[0] : _xt['ext-other']);
    (groups[grp]||(groups[grp]=[])).push(f);
  }
  const _wf=_I18N[PROJECT_LANG]||_I18N.JP;
  treeEl.innerHTML =
    `<div class="wiki-count">${files.length} ${_wf['wiki-files-label']} · ${Object.keys(groups).length} ${_wf['wiki-types-label']}</div>` +
    Object.entries(groups).map(([grp,fs])=>`<details class="wiki-cat-group" ${grp==='Markdown'?'open':''}>
      <summary class="docs-section-label wiki-cat-summary">${esc(grp)} <span class="wiki-cat-count">${fs.length}</span></summary>
      ${fs.map(f=>_wikiItemBtn(f.path, f.name, f.dir||'', true)).join('')}
    </details>`).join('');
  if (fab) treeEl.appendChild(fab);
}

/* On a phone the wiki was a 160px-tall list stacked above the article with no way back to it —
   and the two panes overlapped, so the article showed through the list. It is now list → detail:
   one pane at a time, with a back control. Desktop keeps both panes side by side, where having
   the index permanently visible is the point. */
function openWikiReading() {
  document.querySelector('#page-wiki .docs-layout')?.classList.add('reading');
  document.getElementById('wiki-reader')?.scrollTo({ top: 0 });
  window.scrollTo({ top: 0, behavior: 'instant' });
}

function closeDocReading() {
  document.querySelector('#page-docs .docs-layout')?.classList.remove('reading');
  document.querySelectorAll('.docs-tree-item').forEach(b => b.classList.remove('active'));
}

function closeWikiPage() {
  document.querySelector('#page-wiki .docs-layout')?.classList.remove('reading');
  document.querySelectorAll('#wiki-tree .docs-tree-item').forEach(b => b.classList.remove('active'));
}

async function loadWikiFile(btn, path) {
  if (!path) return;
  openWikiReading();
  const reader = document.getElementById('wiki-reader-body');
  reader.innerHTML = '<div class="docs-loading">読み込み中…</div>';
  try {
    const res = await fetch(apiUrl(`/api/wiki/pages/${encodeURIComponent(path)}`), { headers: _authHeaders() });
    if (!res.ok) {
      // Fallback: try raw GitHub URL
      reader.innerHTML = `<div class="docs-content"><p style="color:var(--m);font-size:12px">File: <code>${esc(path)}</code></p><p style="font-size:11px;color:var(--m2)">Raw preview not available for this file type.</p></div>`;
      return;
    }
    const data = await res.json();
    reader.innerHTML = `<div class="docs-content"><h1>${esc(data.title||path)}</h1>${
      data.content ? _markdownToHtml(_stripLeadingTitle(data.content, data.title || path))
                   : `<p class="wiki-nobody">本文を読み込めませんでした${data.contentError ? `（${esc(data.contentError)}）` : ''}。</p>`}</div>`;
    if (window.mermaid) {
      const nodes = reader.querySelectorAll('.mermaid');
      if (nodes.length) mermaid.run({ nodes }).catch(()=>{});
    }
  } catch (e) {
    reader.innerHTML = `<div class="docs-welcome" style="color:var(--error)">読み込めませんでした: ${esc(e.message)}</div>`;
  }
}

async function loadWikiPage(btn, slug, title) {
  if (!slug) return;
  document.querySelectorAll('#wiki-tree .docs-tree-item').forEach(b => b.classList.toggle('active', b === btn));
  openWikiReading();
  const reader = document.getElementById('wiki-reader-body');
  reader.innerHTML = '<div class="docs-loading">読み込み中…</div>';
  try {
    const res = await fetch(apiUrl(`/api/wiki/pages/${encodeURIComponent(slug)}`), { headers: _authHeaders() });
    if (!res.ok) throw new Error(res.status);
    const data = await res.json();
    const tags = (data.tags || []).map(t => `<span class="wiki-tag">${esc(t)}</span>`).join('');
    const qs = (data.suggestedQuestions || []).map(q =>
      `<button class="wiki-q-btn" onclick="queueWikiFollowup('${esc(slug)}',this)" data-q="${esc(q)}" title="Queue as research task">${esc(q)}</button>`
    ).join('');
    const ghLink = data.wikiUrl ? `<a class="wiki-open-btn" href="${esc(data.wikiUrl)}" target="_blank" rel="noopener">↗ GitHub</a>` : '';
    const storeSlug = slug; const storeTitle = data.title || title; const storeContent = data.content || '';
    reader.innerHTML = `
      <div class="docs-content">
        <h1>${esc(data.title || title)}</h1>
        <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-bottom:10px">
          ${tags ? `<div class="wiki-tags" style="margin:0">${tags}</div>` : ''}
          ${ghLink}
          <button class="wiki-open-btn" onclick="showWikiPrompt('quiz','${esc(storeSlug)}','${esc(storeTitle)}')">クイズ</button>
          <button class="wiki-open-btn" onclick="showWikiPrompt('vocab','${esc(storeSlug)}','${esc(storeTitle)}')">単語</button>
        </div>
        ${storeContent ? _markdownToHtml(_stripLeadingTitle(storeContent, storeTitle))
          : `<p class="wiki-nobody">本文を読み込めませんでした${data.contentError ? `（${esc(data.contentError)}）` : ''}。</p>`}
        ${qs ? `<div style="margin-top:20px;border-top:1px solid var(--div);padding-top:12px"><div style="font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:.08em;color:var(--m2);margin-bottom:6px">フォローアップ候補</div>${qs}</div>` : ''}
      </div>`;
    if (window.mermaid) {
      const nodes = reader.querySelectorAll('.mermaid');
      if (nodes.length) mermaid.run({ nodes }).catch(() => {});
    }
  } catch (e) {
    reader.innerHTML = `<div class="docs-welcome" style="color:var(--error)">読み込めませんでした: ${esc(e.message)}</div>`;
  }
}

async function queueWikiFollowup(pageSlug, btn) {
  const q = btn.dataset.q;
  if (!q) return;
  btn.disabled = true; btn.textContent = (_I18N[PROJECT_LANG]||_I18N.JP)['act-queuing'];
  try {
    const res = await fetch(apiUrl('/api/wiki/followup'), {
      method: 'POST', headers: { ..._authHeaders(), 'Content-Type': 'application/json' },
      body: JSON.stringify({ pageSlug, question: q, mode: 'queue' }),
    });
    if (!res.ok) throw new Error(res.status);
    btn.textContent = (_I18N[PROJECT_LANG]||_I18N.JP)['act-queued'];
  } catch { btn.disabled = false; btn.textContent = q; }
}

function showWikiPrompt(type, slug, title) {
  const isQuiz = type === 'quiz';
  const prompt = isQuiz
    ? `You are an expert educator. Using the wiki page titled "${title}" (slug: ${slug}), create a quiz topic JSON for the hachi quiz app.

The format must match this schema:
{
  "id": "${slug}-quiz",
  "title": "${title}",
  "emoji": "💎",
  "slides": [
    { "title": "...", "bullets": ["...", "..."], "note": "..." }
  ],
  "quiz": [
    { "q": "Question?", "options": ["A", "B", "C", "D"], "answer": 0, "explanation": "..." }
  ]
}

Rules:
- 5–8 slides covering key concepts from the page
- 8–12 quiz questions, multiple choice, 4 options each
- answer is the index (0-3) of the correct option
- explanations should reference the source material
- Output only valid JSON, no markdown fencing`
    : `You are an expert educator. Using the wiki page titled "${title}" (slug: ${slug}), create vocabulary flashcard entries for the hachi vocab app.

The format must match this schema (array of entries):
[
  {
    "term": "Term or concept",
    "reading": "pronunciation or abbreviation (optional)",
    "definition": "Clear 1-2 sentence definition",
    "example": "Example sentence or use case",
    "tags": ["tag1", "tag2"]
  }
]

Rules:
- Extract 10–20 key terms, acronyms, or concepts from the page
- Definitions should be precise and self-contained
- Tags should reflect the category/domain (e.g. "finance", "AI", "market")
- Output only valid JSON array, no markdown fencing`;

  const existingModal = document.getElementById('wiki-prompt-modal');
  if (existingModal) existingModal.remove();

  const modal = document.createElement('div');
  modal.id = 'wiki-prompt-modal';
  modal.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,.6);z-index:200;display:flex;align-items:center;justify-content:center;backdrop-filter:blur(4px)';
  modal.innerHTML = `
    <div style="background:var(--bg);box-shadow:var(--sh-lg);border-radius:16px;width:min(640px,95vw);max-height:85vh;display:flex;flex-direction:column;padding:20px;gap:12px;position:relative">
      <div style="font-weight:700;font-size:14px;color:var(--txt)">${isQuiz ? '✏️ クイズプロンプト' : '📖 ボキャブラリープロンプト'} — ${esc(title)}</div>
      <div style="font-size:11px;color:var(--m)">このプロンプトをコピーして Gemini CLI または Claude Code で実行してください。</div>
      <textarea id="wiki-prompt-text" style="flex:1;min-height:280px;background:var(--bg);box-shadow:var(--sh-in);border:none;border-radius:10px;padding:12px;font-size:11px;font-family:'SF Mono','Monaco',monospace;color:var(--txt);resize:vertical;line-height:1.5" readonly>${prompt}</textarea>
      <div style="display:flex;gap:8px">
        <button class="save-btn" onclick="navigator.clipboard.writeText(document.getElementById('wiki-prompt-text').value).then(()=>{this.textContent='コピーしました';setTimeout(()=>{this.textContent='コピー'},1500)})">コピー</button>
        <button class="refresh-btn" onclick="document.getElementById('wiki-prompt-modal').remove()">閉じる</button>
      </div>
    </div>`;
  modal.addEventListener('click', e => { if (e.target === modal) modal.remove(); });
  document.body.appendChild(modal);
}

function showWikiMultiPrompt(type) {
  if (!_wikiSelected.size) { alert('Select at least one page first.'); return; }
  const isQuiz = type === 'quiz';
  const items = [..._wikiSelected];
  const pages = _wikiTab === 'pages'
    ? items.map(id => { const p = _wikiPages.find(x => x.slug===id); return p ? `"${p.title}" (slug: ${id})` : id; })
    : items.map(id => `file: ${id}`);
  const pageList = pages.map((p,i) => `${i+1}. ${p}`).join('\n');
  const ids = items.join(', ');

  const prompt = isQuiz
    ? `You are an expert educator. Using the following wiki pages, create a combined quiz topic JSON for the hachi quiz app.

Pages to cover:
${pageList}

The format must match this schema:
{
  "id": "combined-quiz",
  "title": "Combined Quiz",
  "emoji": "🧠",
  "slides": [
    { "title": "...", "bullets": ["...", "..."], "note": "..." }
  ],
  "quiz": [
    { "q": "Question?", "options": ["A", "B", "C", "D"], "answer": 0, "explanation": "..." }
  ]
}

Rules:
- 2–4 slides per source page covering key concepts
- 3–6 quiz questions per source page, multiple choice, 4 options each
- Mix questions across all pages for an integrated quiz
- answer is the index (0-3) of the correct option
- Include page title as a tag or note in each question's explanation
- Output only valid JSON, no markdown fencing`
    : `You are an expert educator. Using the following wiki pages, create vocabulary flashcard entries for the hachi vocab app.

Pages to cover:
${pageList}

The format must match this schema (array of entries):
[
  {
    "term": "Term or concept",
    "definition": "Clear 1-2 sentence definition",
    "example": "Example sentence or use case",
    "tags": ["tag1", "tag2", "source-page-slug"]
  }
]

Rules:
- Extract 5–15 key terms per source page
- Include the source page slug in the tags array so terms can be filtered by origin
- Definitions should be precise and self-contained
- Output only valid JSON array, no markdown fencing`;

  const existingModal = document.getElementById('wiki-prompt-modal');
  if (existingModal) existingModal.remove();

  const modal = document.createElement('div');
  modal.id = 'wiki-prompt-modal';
  modal.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,.6);z-index:200;display:flex;align-items:center;justify-content:center;backdrop-filter:blur(4px)';
  modal.innerHTML = `
    <div style="background:var(--bg);box-shadow:var(--sh-lg);border-radius:16px;width:min(680px,95vw);max-height:85vh;display:flex;flex-direction:column;padding:20px;gap:12px">
      <div style="font-weight:700;font-size:14px;color:var(--txt)">${isQuiz ? '✏️ クイズプロンプト' : '📖 ボキャブラリープロンプト'} — ${_wikiSelected.size} ページ</div>
      <div style="font-size:11px;color:var(--m)">対象ページ: ${esc(pages.join(' · '))}。コピーして Gemini CLI または Claude Code でローカル実行してください。</div>
      <textarea id="wiki-prompt-text" style="flex:1;min-height:300px;background:var(--bg);box-shadow:var(--sh-in);border:none;border-radius:10px;padding:12px;font-size:11px;font-family:'SF Mono','Monaco',monospace;color:var(--txt);resize:vertical;line-height:1.5" readonly>${prompt}</textarea>
      <div style="display:flex;gap:8px">
        <button class="save-btn" onclick="navigator.clipboard.writeText(document.getElementById('wiki-prompt-text').value).then(()=>{this.textContent='コピーしました';setTimeout(()=>{this.textContent='コピー'},1500)})">コピー</button>
        <button class="refresh-btn" onclick="document.getElementById('wiki-prompt-modal').remove()">閉じる</button>
      </div>
    </div>`;
  modal.addEventListener('click', e => { if (e.target === modal) modal.remove(); });
  document.body.appendChild(modal);
}

/* Wiki files repeat their title as the first heading of the body, so the reader rendered it
   twice — once as the page header, once again immediately below.

   The two are rarely byte-identical: the stored title is "2026-08-17 Daily News: AIインフラの…"
   while the body heading is "2026-08-17 · AIインフラの…". What survives both is the Japanese
   core, so that is what gets compared; a prefix test fails here because the differing part sits
   in the middle. Pages with a genuinely different first heading keep it. */
function _stripLeadingTitle(md, title) {
  if (!md || !title) return md;
  // Front matter comes off first, or the heading is never at the start and nothing matches.
  // _markdownToHtml strips it again harmlessly.
  md = String(md).replace(/^\uFEFF?---\r?\n[\s\S]*?\r?\n---\r?\n/, '');
  const squash = (x) => String(x).normalize('NFKC').replace(/[\s　]+/g, '')
    .replace(/[「」『』【】（）()・:：\-—–_,、。]/g, '').toLowerCase();
  const core = (x) => squash(x).replace(/[a-z0-9]/g, '');

  return md.replace(/^\s*#\s+(.+?)\s*(?:\n|$)/, (whole, h1) => {
    const a = squash(h1), b = squash(title);
    if (a === b) return '';
    const ca = core(h1), cb = core(title);
    // Require a real core before trusting it — two Latin-only titles both reduce to ''.
    if (ca.length >= 6 && (ca === cb || ca.includes(cb) || cb.includes(ca))) return '';
    return whole;
  });
}

function _markdownToHtml(md) {
  const blocks = [];

  // Wiki files carry a YAML front-matter block (slug, entity_type, content_hash, …). It is
  // storage metadata, not article text — rendered as markdown it becomes a horizontal rule
  // followed by twenty lines of `key: value` before the reader reaches the first sentence.
  md = String(md ?? '').replace(/^\uFEFF?---\r?\n[\s\S]*?\r?\n---\r?\n/, '');

  // ::: directive blocks. The news and editorial agents emit `:::callout 💡 TL;DR … :::end` for
  // pull-outs; with no handler the fence markers printed as literal text around the paragraph.
  md = md.replace(/^:::([a-z]+)[ \t]*(.*)\n([\s\S]*?)\n:::end[ \t]*$/gim, (_, kind, label, body) => {
    const idx = blocks.length;
    blocks.push(`<aside class="md-callout md-callout-${kind}">${
      label.trim() ? `<div class="md-callout-label">${label.trim()}</div>` : ''
    }<div class="md-callout-body">${_markdownToHtml(body.trim())}</div></aside>`);
    return `\x00BLK${idx}\x00`;
  });

  // 1. Extract <details>/<summary> blocks (editorial agent uses these for collapsibles)
  md = md.replace(/<details>([\s\S]*?)<\/details>/gi, (_, inner) => {
    const idx = blocks.length;
    const sum = inner.match(/<summary>([\s\S]*?)<\/summary>/i);
    const body = inner.replace(/<summary>[\s\S]*?<\/summary>/i, '').trim();
    const label = sum ? sum[1].trim() : 'Details';
    blocks.push(`<details><summary>${label}</summary><div style="padding:8px 0">${_markdownToHtml(body)}</div></details>`);
    return `\x00BLK${idx}\x00`;
  });

  // 2. Extract fenced code/mermaid blocks before any escaping
  md = md.replace(/```(\w*)\r?\n([\s\S]*?)```/g, (_, lang, code) => {
    const idx = blocks.length;
    const safe = code.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/\n$/,'');
    if (lang === 'mermaid') {
      blocks.push(`<div class="mermaid">${safe}</div>`);
    } else {
      const cls = lang ? ` class="language-${lang}"` : '';
      blocks.push(`<pre><code${cls}>${safe}</code></pre>`);
    }
    return `\x00BLK${idx}\x00`;
  });

  // 3. Fallback: bare "mermaid" keyword starting a line (context agent output without fences)
  md = md.replace(/^mermaid\r?\n([\s\S]*?)(?=\n(?:##|#|\n|$))/gm, (_, diagram) => {
    const idx = blocks.length;
    const safe = diagram.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').trimEnd();
    blocks.push(`<div class="mermaid">${safe}</div>`);
    return `\x00BLK${idx}\x00`;
  });

  // HTML-escape remaining text
  md = md.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');

  const out = [], lines = md.split('\n');
  let inUl = false, inOl = false, inPara = false, inBq = false;
  const flush = () => {
    if (inBq)  { out.push('</blockquote>'); inBq  = false; }
    if (inUl)  { out.push('</ul>');  inUl  = false; }
    if (inOl)  { out.push('</ol>');  inOl  = false; }
    if (inPara){ out.push('</p>');   inPara = false; }
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (/^\x00BLK\d+\x00$/.test(line.trim())) { flush(); out.push(line.trim()); continue; }
    if (!line.trim()) { flush(); continue; }

    // Headings
    const hm = line.match(/^(#{1,6}) (.+)$/);
    if (hm) { flush(); out.push(`<h${hm[1].length}>${_inline(hm[2])}</h${hm[1].length}>`); continue; }

    /* Tables.
       A pipe row followed by a separator row (|---|---|). Without this the pipes survived
       escaping and rendered as literal `| A | B |` lines inside a paragraph — so every table in
       every document looked like a mistake. Detected here rather than in _inline because a table
       spans lines, and consumed in one go so the row loop never sees its body. */
    if (line.includes('|') && /^\s*\|?[\s:-]*-[\s:|-]*\|?\s*$/.test(lines[i + 1] ?? '')) {
      const cells = (row) => row.replace(/^\s*\|/, '').replace(/\|\s*$/, '').split('|').map((c) => c.trim());
      // Alignment comes from the separator row's colons, the one piece of formatting a markdown
      // table carries that a reader actually notices — numbers right, labels left.
      const align = cells(lines[i + 1]).map((c) => (
        /^:.*:$/.test(c) ? 'center' : /:$/.test(c) ? 'right' : /^:/.test(c) ? 'left' : ''
      ));
      const head = cells(line);
      const body = [];
      let j = i + 2;
      for (; j < lines.length && lines[j].includes('|') && lines[j].trim(); j++) body.push(cells(lines[j]));

      flush();
      const th = head.map((c, n) => `<th${align[n] ? ` style="text-align:${align[n]}"` : ''}>${_inline(c)}</th>`).join('');
      const rows = body.map((r) =>
        `<tr>${r.map((c, n) => `<td${align[n] ? ` style="text-align:${align[n]}"` : ''}>${_inline(c)}</td>`).join('')}</tr>`
      ).join('');
      // Wide tables scroll inside their own container so the page body never scrolls sideways.
      out.push(`<div class="md-table-wrap"><table class="md-table"><thead><tr>${th}</tr></thead><tbody>${rows}</tbody></table></div>`);
      i = j - 1;
      continue;
    }

    // Blockquote — group consecutive > lines into one <blockquote>
    const bq = line.match(/^&gt; ?(.*)$/);
    if (bq) {
      if (inPara) { out.push('</p>'); inPara = false; }
      if (inUl)   { out.push('</ul>'); inUl = false; }
      if (inOl)   { out.push('</ol>'); inOl = false; }
      if (!inBq)  { out.push('<blockquote>'); inBq = true; }
      else out.push('<br>');
      out.push(_inline(bq[1]));
      continue;
    }
    if (inBq) { out.push('</blockquote>'); inBq = false; }

    // HR
    if (/^[-*_]{3,}$/.test(line.trim())) { flush(); out.push('<hr>'); continue; }

    // Unordered list
    const ul = line.match(/^\s*[-*+] (.+)$/);
    if (ul) {
      if (inPara) { out.push('</p>'); inPara = false; }
      if (inOl)   { out.push('</ol>'); inOl = false; }
      if (!inUl)  { out.push('<ul>'); inUl = true; }
      out.push(`<li>${_inline(ul[1])}</li>`); continue;
    }

    // Ordered list
    const ol = line.match(/^\s*\d+\. (.+)$/);
    if (ol) {
      if (inPara) { out.push('</p>'); inPara = false; }
      if (inUl)   { out.push('</ul>'); inUl = false; }
      if (!inOl)  { out.push('<ol>'); inOl = true; }
      out.push(`<li>${_inline(ol[1])}</li>`); continue;
    }

    // Table header row (followed by separator)
    if (line.startsWith('|') && (lines[i+1]||'').match(/^\|[-| :]+\|$/)) {
      flush();
      const cols = line.split('|').slice(1,-1);
      out.push(`<table><thead><tr>${cols.map(c=>`<th>${_inline(c.trim())}</th>`).join('')}</tr></thead><tbody>`);
      i++; continue; // skip separator line
    }
    // Table body row
    if (line.startsWith('|') && line.endsWith('|') && out.length && (out[out.length-1].endsWith('</tr>') || out[out.length-1].endsWith('<tbody>'))) {
      const cols = line.split('|').slice(1,-1);
      out.push(`<tr>${cols.map(c=>`<td>${_inline(c.trim())}</td>`).join('')}</tr>`);
      if (!(lines[i+1]||'').startsWith('|')) out.push('</tbody></table>');
      continue;
    }

    // Regular paragraph text
    if (inUl) { out.push('</ul>'); inUl = false; }
    if (inOl) { out.push('</ol>'); inOl = false; }
    if (!inPara) { out.push('<p>'); inPara = true; } else out.push('<br>');
    out.push(_inline(line));
  }
  flush();

  return out.join('').replace(/\x00BLK(\d+)\x00/g, (_, i) => blocks[+i]);
}

function _inline(text) {
  return text
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
    .replace(/\*(.+?)\*/g, '<em>$1</em>')
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    // Images before links: ![alt](src) also matches the link pattern, so links first would turn
    // every image into a link with a stray leading "!".
    .replace(/!\[([^\]]*)\]\(([^)]+)\)/g, '<img src="$2" alt="$1" loading="lazy">')
    .replace(/\[([^\]]+)\]\(([^)]+)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>');
}

/* ═══════════════════════════════════════════════════════════
   TELEMETRY
══════════════════════════════════════════════════════════════ */
(function initTelemetry() {
  const FLUSH_INTERVAL = 30000, MAX_BATCH = 50;
  let _buf = [], _lastActive = Date.now(), _idle = false, _timer = null;
  const _isIdle = () => _idle;

  document.addEventListener('click', e => {
    _lastActive = Date.now(); _idle = false;
    const tgt = e.target.closest('[data-panel-id]');
    if (tgt) push('click', { panelId:tgt.dataset.panelId });
  });
  ['mousemove','keydown','scroll'].forEach(ev => document.addEventListener(ev, () => { _lastActive = Date.now(); _idle = false; }, { passive:true }));

  setInterval(() => { if (Date.now() - _lastActive > 60000) _idle = true; }, 10000);

  function push(type, data) {
    _buf.push({ type, ...data, ts: Date.now() });
    if (_buf.length >= MAX_BATCH) flush();
  }

  function flush() {
    // X-only entry must never flush legacy activity (or its Note JWT) to the API.
    if (window.location.hash.startsWith('#xentry')) { _buf = []; return; }
    if (!_buf.length || _isIdle()) return;
    const batch = _buf.splice(0, MAX_BATCH);
    const payload = JSON.stringify({ events: batch });
    // sendBeacon doesn't support headers; use keepalive fetch with Bearer token instead
    fetch(apiUrl('/api/activity'), { method:'POST', keepalive:true, headers:{..._authHeaders(),'Content-Type':'application/json'}, body:payload }).catch(()=>{});
  }

  _timer = setInterval(() => { if (!_isIdle()) flush(); }, FLUSH_INTERVAL);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flush(); });

  // Panel dwell tracking
  const dwellStart = {};
  const obs = new IntersectionObserver(entries => {
    entries.forEach(en => {
      const id = en.target.dataset.panelId; if (!id) return;
      if (en.isIntersecting) { dwellStart[id] = Date.now(); push('panel_view', {panelId:id}); }
      else if (dwellStart[id]) { push('panel_dwell', {panelId:id, ms:Date.now()-dwellStart[id]}); delete dwellStart[id]; }
    });
  }, { threshold:0.2 });
  document.querySelectorAll('[data-panel-id]').forEach(el => obs.observe(el));
})();

/* ═══════════════════════════════════════════════════════════
   KEYBOARD / ESC
══════════════════════════════════════════════════════════════ */
document.addEventListener('keydown', e => {
  if (e.key === 'Escape') {
    closeDetail();
    document.getElementById('mob-more-sheet')?.classList.remove('open');
    document.querySelectorAll('.ndrop').forEach(d => d.classList.remove('open'));
  }
});

/* ═══════════════════════════════════════════════════════════
   CHANNELS PAGE
   Manages Discord channel registry + live fetch from Discord API
══════════════════════════════════════════════════════════════ */
let _guildsData = [];         // cached from last _fetchDiscordGuilds call
let _selectedGuildId = null;

function _initChannelsPage() {
  _loadDiscordChannels();
  _fetchDiscordGuilds();
  _renderRoutingTable(window._routingRows || [], window._discordChannels || []);
}

function _renderRoutingTable(rows, channels) {
  // Routing is now shown inline in the channel tree — store rows for re-render on guild fetch
  window._routingRows = rows;
  const el = document.getElementById('routing-table');
  if (!el) return; // element removed from HTML — routing is now integrated into channel tree
  const chKeys = [...new Set(channels.map(c => c.key).filter(Boolean))].sort();
  // Pretty task type labels
  const LABELS = {
    deep_context:'Deep Context', ingest:'Ingest', wiki_lint:'Wiki Lint', scout:'Scout',
    scout_external:'Scout (external)', develop:'Develop', review:'Review', db_audit:'DB Audit',
    system_audit:'System Audit', knowledge_query:'Knowledge Query', feed_health_check:'Feed Health',
    discover_source:'Discover Source', review_sources:'Review Sources', knowledge_init:'Knowledge Init',
    repo_audit:'Repo Audit', content:'Content', content_review:'Content Review', plan:'Plan',
    log_monitor:'Log Monitor', set_agent_level:'Set Agent Level', mail_check:'Mail Check',
    cost_report:'Cost Report', infer_location:'Infer Location',
  };
  const rows2 = (rows || []).sort((a,b) => a.channelKey.localeCompare(b.channelKey) || a.taskType.localeCompare(b.taskType));
  el.innerHTML = `<table style="width:100%;border-collapse:collapse;font-size:11px">
    <thead><tr style="border-bottom:1px solid var(--border)">
      <th style="padding:8px 12px;text-align:left;color:var(--m);font-weight:600">Task type</th>
      <th style="padding:8px 12px;text-align:left;color:var(--m);font-weight:600">Agent</th>
      <th style="padding:8px 12px;text-align:left;color:var(--m);font-weight:600">Channel</th>
    </tr></thead>
    <tbody>${rows2.map((r,i) => `
      <tr style="border-bottom:1px solid var(--border);background:${i%2?'transparent':'var(--card-bg)'}">
        <td style="padding:7px 12px;color:var(--txt)">${esc(LABELS[r.taskType]||r.taskType)}</td>
        <td style="padding:7px 12px;color:var(--m2)">${esc(r.agentId)}</td>
        <td style="padding:7px 12px">
          <select style="font-size:10px;padding:2px 6px;border-radius:6px;border:1px solid var(--border);background:var(--bg);color:${r.overridden?'var(--acc)':'var(--txt)'}"
            onchange="_saveRouting('${r.taskType}',this.value)">
            <option value="tasks" ${r.channelKey==='tasks'?'selected':''}>tasks</option>
            <option value="log-monitoring" ${r.channelKey==='log-monitoring'?'selected':''}>log-monitoring</option>
            <option value="mails" ${r.channelKey==='mails'?'selected':''}>mails</option>
            <option value="bug-reports" ${r.channelKey==='bug-reports'?'selected':''}>bug-reports</option>
            <option value="billing" ${r.channelKey==='billing'?'selected':''}>billing</option>
            <option value="news" ${r.channelKey==='news'?'selected':''}>news</option>
            <option value="releases" ${r.channelKey==='releases'?'selected':''}>releases</option>
            ${chKeys.filter(k=>!['tasks','log-monitoring','mails','bug-reports','billing','news','releases'].includes(k)).map(k=>`<option value="${esc(k)}" ${r.channelKey===k?'selected':''}>${esc(k)}</option>`).join('')}
          </select>
          ${r.overridden?`<span style="font-size:9px;color:var(--acc);margin-left:4px">overridden</span>`:''}
        </td>
      </tr>`).join('')}
    </tbody></table>`;
}

async function _saveRouting(taskType, channelKey) {
  const res = await fetch(apiUrl('/api/routing'), {
    method:'PATCH', headers:{..._authHeaders(),'Content-Type':'application/json'},
    body: JSON.stringify({ taskType, channelKey }),
  });
  if (!res.ok) showToast('担当の保存ができませんでした', 'error');
  else showToast(`${taskType} → ${channelKey}`, 'success');
}

// ─── Forum channel tag management ──────────────────────────────────────────
function _showAddTagForm(channelId) {
  const existing = document.getElementById('tag-form-popup');
  if (existing) existing.remove();
  const pop = document.createElement('div');
  pop.id = 'tag-form-popup';
  pop.style.cssText = 'position:fixed;top:50%;left:50%;transform:translate(-50%,-50%);z-index:9999;background:var(--bg);box-shadow:var(--sh);border-radius:12px;padding:16px;min-width:240px';
  pop.innerHTML = `
    <div style="font-size:12px;font-weight:700;margin-bottom:10px">新しいタグを追加</div>
    <input id="tag-name-input" class="form-input" placeholder="タグ名" style="margin-bottom:8px;font-size:12px">
    <input id="tag-emoji-input" class="form-input" placeholder="絵文字 (例: 📌)" style="margin-bottom:12px;font-size:12px;width:100px">
    <div style="display:flex;gap:8px">
      <button class="save-btn" onclick="_createChannelTag('${esc(channelId)}')">追加</button>
      <button class="refresh-btn" onclick="document.getElementById('tag-form-popup')?.remove()">キャンセル</button>
    </div>
    <div id="tag-form-status" style="font-size:10px;color:var(--m);margin-top:6px"></div>
  `;
  document.body.appendChild(pop);
  pop.querySelector('#tag-name-input').focus();
}

/* `nameArg` lets a suggestion chip add a tag directly. Without it this read the form inputs
   unconditionally, so a suggestion would have posted an empty name and failed silently. */
async function _createChannelTag(channelId, nameArg, emojiArg) {
  const name = nameArg || document.getElementById('tag-name-input')?.value?.trim();
  const emoji = emojiArg || document.getElementById('tag-emoji-input')?.value?.trim() || undefined;
  const status = document.getElementById('tag-form-status');
  if (!name) { if (status) status.textContent = 'タグ名を入力してください'; return; }
  if (status) status.textContent = '追加中…';
  const res = await fetch(apiUrl(`/api/discord/channels/${channelId}/tags`), {
    method: 'POST',
    headers: { ..._authHeaders(), 'Content-Type': 'application/json' },
    body: JSON.stringify({ name, emoji }),
  }).catch(() => null);
  if (!res?.ok) {
    const err = await res?.json().catch(() => ({}));
    if (status) status.textContent = err.error || 'エラーが発生しました';
    return;
  }
  document.getElementById('tag-form-popup')?.remove();
  showToast(`タグ「${name}」を追加しました`, 'success');
  // Refresh guild view
  const guild = _guildsData?.find(g => g.id === _selectedGuildId);
  if (guild) {
    const tag = (await res.json()).tags?.find(t => t.name === name);
    const ch = guild.channels.find(c => c.id === channelId);
    if (ch && tag) { ch.availableTags = (ch.availableTags || []); ch.availableTags.push(tag); _renderLiveChannels(guild); }
  }
}

/** Tags used elsewhere in this server that this channel does not have yet. */
/* Tag suggestions.
   The old version could only offer tags that already existed on another channel, so a server
   whose channels were untagged got nothing, and the first channel to be tagged got nothing by
   definition. It could only ever copy — never propose.

   Suggestions now come from what the channel *is*. A forum where bugs are reported wants
   severity and resolution states; one where articles are approved wants stages; one carrying
   news wants subject areas. Those are inferred from the channel name and from the agents and
   task types actually routed there, which is the same evidence the description line uses.
   Tags already reused elsewhere on the server still rank first — a taxonomy the operator has
   chosen beats one we guessed — with the inferred sets filling in behind. */

// Vocabularies keyed by what a channel is for. Each is a small complete set rather than a pile
// of loose words: tags are only useful as a taxonomy you can sort by.
const TAG_VOCAB = {
  triage:   [{ name: '緊急', emoji: '🔴' }, { name: '注意', emoji: '🟡' }, { name: '調査中', emoji: '🔍' },
             { name: '対応済み', emoji: '✅' }, { name: '再発', emoji: '🔁' }, { name: '様子見', emoji: '⏸' }],
  review:   [{ name: '承認待ち', emoji: '⏳' }, { name: '承認済み', emoji: '✅' }, { name: '差し戻し', emoji: '↩️' },
             { name: '要相談', emoji: '💬' }],
  content:  [{ name: '下書き', emoji: '📝' }, { name: '公開済み', emoji: '🚀' }, { name: '要リライト', emoji: '✂️' },
             { name: '反応良好', emoji: '📈' }, { name: '実験中', emoji: '🧪' }],
  news:     [{ name: 'AI', emoji: '🤖' }, { name: '経済', emoji: '💹' }, { name: '国内', emoji: '🗾' },
             { name: '海外', emoji: '🌏' }, { name: '技術', emoji: '⚙️' }],
  cost:     [{ name: '想定内', emoji: '🟢' }, { name: '超過', emoji: '🔺' }, { name: '要確認', emoji: '👀' }],
  knowledge:[{ name: '新規', emoji: '🌱' }, { name: '更新', emoji: '♻️' }, { name: '要出典', emoji: '📚' },
             { name: '古い', emoji: '🕸' }],
  ops:      [{ name: '定常', emoji: '🔄' }, { name: '手動対応', emoji: '🙋' }, { name: '自動化候補', emoji: '🤖' }],
};

// Which vocabulary fits, judged from the channel name and what is routed to it. Name first: the
// operator named it, and that is the clearest statement of intent available.
function _tagVocabFor(ch, agents = [], routedTasks = []) {
  const hay = [ch.name, ...agents, ...routedTasks].join(' ').toLowerCase();
  const picks = [];
  const match = (re, key) => { if (re.test(hay) && !picks.includes(key)) picks.push(key); };

  match(/bug|error|log|monitor|incident|障害|エラー/, 'triage');
  match(/approv|review|proposal|承認|レビュー/, 'review');
  match(/article|note|content|blog|writ|記事|投稿/, 'content');
  match(/news|digest|feed|ニュース/, 'news');
  match(/cost|billing|budget|expense|コスト|費用/, 'cost');
  match(/wiki|knowledge|doc|研究|知識/, 'knowledge');
  match(/task|ops|orchestr|system|運用|タスク/, 'ops');

  // A forum with no signal still deserves a starting point; triage states suit almost any
  // forum where threads get opened and closed.
  if (!picks.length) picks.push('triage');
  return picks.flatMap((k) => TAG_VOCAB[k] ?? []);
}

function _tagSuggestions(ch, agents = [], routedTasks = []) {
  const have = new Set((ch.availableTags || []).map((t) => t.name));

  // 1. Tags this server already uses elsewhere, most-reused first. A taxonomy already in use
  //    beats a proposed one, so these lead.
  const seen = new Map();
  const guild = _guildsData.find((g) => g.id === _selectedGuildId);
  for (const other of guild?.channels ?? []) {
    if (other.id === ch.id) continue;
    for (const t of other.availableTags ?? []) {
      if (have.has(t.name)) continue;
      if (!seen.has(t.name)) seen.set(t.name, { name: t.name, emoji: t.emoji, n: 0, reused: true });
      seen.get(t.name).n += 1;
    }
  }
  const reused = [...seen.values()].sort((a, b) => b.n - a.n);

  // 2. Then what this channel's own purpose suggests.
  const inferred = _tagVocabFor(ch, agents, routedTasks)
    .filter((t) => !have.has(t.name) && !seen.has(t.name));

  // De-duplicate across the two lists by name, preserving order.
  const out = [];
  const taken = new Set();
  for (const t of [...reused, ...inferred]) {
    if (taken.has(t.name)) continue;
    taken.add(t.name);
    out.push(t);
  }
  return out;
}

async function _addSuggestedTag(channelId, name, emoji) {
  await _createChannelTag(channelId, name, emoji).catch(() => {});
}

async function _deleteChannelTag(channelId, tagId) {
  const res = await fetch(apiUrl(`/api/discord/channels/${channelId}/tags/${tagId}`), {
    method: 'DELETE', headers: _authHeaders(),
  }).catch(() => null);
  if (!res?.ok) { showToast('タグ削除に失敗しました', 'error'); return; }
  showToast('タグを削除しました', 'success');
  const guild = _guildsData?.find(g => g.id === _selectedGuildId);
  if (guild) {
    const ch = guild.channels.find(c => c.id === channelId);
    if (ch) { ch.availableTags = (ch.availableTags || []).filter(t => t.id !== tagId); _renderLiveChannels(guild); }
  }
}

async function _fetchDiscordGuilds() {
  const btn = document.getElementById('fetch-guilds-btn');
  if (btn) { btn.disabled = true; btn.textContent = '取得中…'; }
  try {
    const res = await fetch(apiUrl('/api/discord/guilds'), { headers: _authHeaders() });
    if (res.status === 401) { _handleUnauthorized(); return; }
    if (!res.ok) { showToast('Discord から読み込めませんでした（' + res.status + '）', 'error'); return; }
    const data = await res.json();
    _guildsData = data.guilds || [];
    if (!_guildsData.length) { showToast('ボットがどのサーバーにも入っていないか、ボットのトークンが設定されていません', 'warn'); return; }
    _renderGuildPicker(_guildsData);
    if (_guildsData.length === 1) {
      _selectedGuildId = _guildsData[0].id;
      _renderLiveChannels(_guildsData[0]);
    }
    const createCard = document.getElementById('create-discord-ch-card');
    if (createCard) createCard.style.display = '';
  } catch (e) {
    showToast('チャンネル一覧を読み込めませんでした: ' + e.message, 'error');
  } finally {
    if (btn) { btn.disabled = false; btn.textContent = '↻ 読み直す'; }
  }
}

function _renderGuildPicker(guilds) {
  const picker = document.getElementById('guild-picker');
  const sel = document.getElementById('guild-select');
  if (!picker || !sel) return;
  sel.innerHTML = guilds.map(g => `<option value="${esc(g.id)}">${esc(g.name)}</option>`).join('');
  picker.style.display = guilds.length > 1 ? '' : 'none';
  if (guilds.length === 1) sel.value = guilds[0].id;
}

function _onGuildSelect(guildId) {
  _selectedGuildId = guildId;
  const guild = _guildsData.find(g => g.id === guildId);
  if (guild) _renderLiveChannels(guild);
}

const CH_TYPE_ICON = { 0:'#', 2:'🔊', 4:'📁', 5:'📢', 11:'🧵', 15:'🗂️' };

function _renderLiveChannels(guild) {
  const container = document.getElementById('discord-live-channels');
  const tree = document.getElementById('live-channel-tree');
  const parentSel = document.getElementById('new-discord-ch-parent');
  if (!container || !tree) return;

  // Populate category dropdown for new channel creation
  const cats = guild.channels.filter(c => c.type === 4).sort((a,b) => (a.position||0)-(b.position||0));
  if (parentSel) {
    parentSel.innerHTML = '<option value="">— フォルダなし —</option>'
      + cats.map(c => `<option value="${esc(c.id)}">${esc(c.name)}</option>`).join('');
  }

  // Populate bot list for new channel creation
  _renderNewChannelBotList();

  const registeredChannelMap = new Map();
  for (const ch of _discordChannels) {
    registeredChannelMap.set(String(ch.id || ch.channelId || ''), ch);
  }

  // Build task→channel map for routing indicators
  const routingByChKey = {};
  for (const row of (window._routingRows || [])) {
    if (!routingByChKey[row.channelKey]) routingByChKey[row.channelKey] = [];
    routingByChKey[row.channelKey].push(row.taskType);
  }

  function chItem(ch) {
    const icon = CH_TYPE_ICON[ch.type] || '#';
    const regCh = registeredChannelMap.get(String(ch.id));
    const isReg = !!regCh;
    const isForum = ch.type === 15;
    const cls = ['ch-tree-item', isReg ? 'registered' : ''].filter(Boolean).join(' ');
    const agents = regCh?.agents || [];

    // Routing: which task types route here via its key.
    const chKey = regCh?.key || '';
    const routedTasks = chKey ? (routingByChKey[chKey] || []) : [];

    /* What gets posted here, said in words.
       The line used to read "log-monitor ほか2 が投稿 · 5種類のタスク結果", which names the
       machinery without answering the question — you still could not tell what would appear in
       this channel. Each assigned agent now contributes a sentence describing what it posts,
       taken from the registry description it already carries. */
    const postLines = agents.map((id) => {
      const reg = REGISTRY.find((r) => r.id === id) || REGISTRY.find((r) => r.id === `${id}-agent`);
      const name = reg?.nameJp || reg?.name || id.replace('-agent', '');
      const what = reg?.descJp || reg?.desc || '';
      return what ? `${name} — ${what}` : name;
    });
    // Task results route here by channel key, independently of any agent being assigned, so a
    // channel can receive output with nobody posting to it. That is worth saying separately.
    const taskLine = routedTasks.length
      ? `タスク結果: ${routedTasks.slice(0, 4).map((t) => TASK_TYPE_LABELS[t] || String(t).replace(/_/g, ' ')).join('、')}`
        + (routedTasks.length > 4 ? ` ほか${routedTasks.length - 4}` : '')
      : '';

    const descLine = (postLines.length || taskLine)
      ? `<div class="ch-desc">
           ${postLines.map((l) => `<div class="ch-desc-line">${esc(l)}</div>`).join('')}
           ${taskLine ? `<div class="ch-desc-line muted">${esc(taskLine)}</div>` : ''}
         </div>`
      : '';

    // Tags stay. The remove control does not: it only appears once a tag is selected, because a
    // permanent × on every tag reads as four things asking to be deleted.
    const availTags = ch.availableTags || [];
    const tagChips = isForum
      ? availTags.map((tag) => `<span class="ch-chip tag" role="button" tabindex="0"
          onclick="event.stopPropagation();this.classList.toggle('armed')"
          title="${esc(tag.name)}（タップで削除ボタン）">
          ${tag.emoji ? `<span class="ch-chip-emoji">${tag.emoji}</span>` : ''}${esc(tag.name)}
          <button class="ch-chip-x" aria-label="${esc(tag.name)} を削除"
            onclick="event.stopPropagation();_deleteChannelTag('${esc(ch.id)}','${esc(tag.id)}')">
            <i class="ni ni-close" aria-hidden="true"></i></button>
        </span>`).join('')
      : '';

    // Suggestions come from tags this server already uses elsewhere. A blank box asks the operator
    // to invent a taxonomy; a list of what they have already chosen asks them to reuse one.
    const suggestions = isForum ? _tagSuggestions(ch, agents, routedTasks) : [];
    // Four rather than three: the inferred sets come as small taxonomies, and showing one
    // member of a set makes it look like a stray word instead of part of a scheme.
    const suggestChips = suggestions.slice(0, 4).map((t) =>
      `<button class="ch-chip suggest" title="${t.reused ? 'このサーバーの他のチャンネルで使われています' : 'このチャンネルの用途からの提案'}"
         onclick="event.stopPropagation();_addSuggestedTag('${esc(ch.id)}','${esc(t.name)}','${esc(t.emoji || '')}')">
         ${t.emoji ? `<span class="ch-chip-emoji">${t.emoji}</span>` : ''}${esc(t.name)}</button>`).join('');

    const tagSection = isForum
      ? `<div class="ch-tags">
          <span class="ch-group-label">タグ</span>${tagChips}
          ${suggestChips}
          <button class="ch-chip add" onclick="event.stopPropagation();_showAddTagForm('${esc(ch.id)}')"
            title="新しいタグを作る">＋ タグ</button>
        </div>`
      : '';

    const meta = tagSection;

    /* No per-row agent control. Assignment happens from the button above the tree.
       The row used to carry a button that read エージェントなし on every unassigned channel —
       most of them — which filled the tree with a label stating an absence nobody was going to
       act on there. A channel with no agents now simply says nothing. */

    return `<div class="${cls}" title="ID: ${esc(ch.id)}">
      <div class="ch-row">
        <span class="ch-icon">${icon}</span>
        <span class="ch-tree-item-name">${esc(ch.name)}</span>
        ${isReg ? `<span class="ch-tree-check" title="Key: ${esc(chKey)}">登録済</span>` : ''}
      </div>
      ${descLine}
      ${meta}
    </div>`;
  }

  const sections = [];

  // Channels in categories
  for (const cat of cats) {
    const children = guild.channels
      .filter(c => c.parentId === cat.id)
      .sort((a,b) => (a.position||0)-(b.position||0));
    // What a folder holds, counted rather than described by hand — a category's meaning is the
    // channels inside it, and those change.
    const kinds = children.reduce((m, c) => (m[c.type === 15 ? 'forum' : c.type === 2 ? 'voice' : 'text']
      = (m[c.type === 15 ? 'forum' : c.type === 2 ? 'voice' : 'text'] || 0) + 1, m), {});
    // registeredChannelMap is the registry lookup this function already builds. An earlier version
    // referenced a global CHANNELS that does not exist in this scope, which threw a ReferenceError
    // and took the whole guild fetch down with it — the page reported "Error fetching guilds".
    const regd = children.filter((c) => registeredChannelMap.has(String(c.id))).length;
    const catDesc = [
      kinds.text ? `テキスト${kinds.text}` : '', kinds.forum ? `フォーラム${kinds.forum}` : '',
      kinds.voice ? `ボイス${kinds.voice}` : '', regd ? `登録済${regd}` : '',
    ].filter(Boolean).join(' · ');

    sections.push(`
      <div style="margin-bottom:2px">
        <div class="ch-tree-cat" role="button" tabindex="0" aria-expanded="true"
          onclick="this.classList.toggle('collapsed');this.setAttribute('aria-expanded', String(!this.classList.contains('collapsed')));this.nextElementSibling.classList.toggle('hidden')">
          <span class="ch-tree-cat-icon">▾</span>
          <span class="ch-cat-name">📁 ${esc(cat.name)}</span>
          ${catDesc ? `<span class="ch-cat-desc">${esc(catDesc)}</span>` : ''}
        </div>
        <div class="ch-tree-children">${children.map(chItem).join('') || '<div style="font-size:10px;color:var(--m2);padding:4px 8px">チャンネルなし</div>'}</div>
      </div>`);
  }

  // Orphan channels (no category)
  const orphans = guild.channels
    .filter(c => c.type !== 4 && !c.parentId)
    .sort((a,b) => (a.position||0)-(b.position||0));
  if (orphans.length) {
    sections.push(`<div class="ch-tree-children" style="padding-left:0">${orphans.map(chItem).join('')}</div>`);
  }

  tree.innerHTML = sections.join('') || `<div style="font-size:11px;color:var(--m)">${(_I18N[PROJECT_LANG]||_I18N.JP)['empty-channels']}</div>`;
  container.style.display = '';
}

let _agentMenuChannelId = null;

/* Assignment moved off the rows and above the tree.
   A control on every row meant forty controls for something done a few times a year, and it was
   the thing that made every unassigned channel announce エージェントなし. Here it is one form:
   pick a channel, tick the agents. */
function _showAssignAgentForm() {
  const form = document.getElementById('assign-agent-form');
  const sel = document.getElementById('assign-agent-channel');
  if (!form || !sel) return;

  const guild = _guildsData.find((g) => g.id === _selectedGuildId);
  // Only channels that can actually be posted to. Voice channels and category folders in the
  // list would be choices that cannot work.
  const postable = (guild?.channels ?? []).filter((c) => c.type === 0 || c.type === 15);
  if (!postable.length) { showToast('先にチャンネルを取得してください', 'error'); return; }

  sel.innerHTML = postable
    .sort((a, b) => (a.name || '').localeCompare(b.name || ''))
    .map((c) => `<option value="${esc(c.id)}">${c.type === 15 ? '🗂' : '#'} ${esc(c.name)}</option>`).join('');
  form.style.display = 'block';
  _renderAssignAgentList();
  form.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}

function _hideAssignAgentForm() {
  const form = document.getElementById('assign-agent-form');
  if (form) form.style.display = 'none';
}

function _renderAssignAgentList() {
  const sel = document.getElementById('assign-agent-channel');
  const box = document.getElementById('assign-agent-list');
  if (!sel || !box) return;

  const channelId = sel.value;
  const guild = _guildsData.find((g) => g.id === _selectedGuildId);
  const channelName = (guild?.channels ?? []).find((c) => c.id === channelId)?.name || '';
  const regCh = _discordChannels.find((ch) => String(ch.id || ch.channelId || '') === String(channelId));
  const assignedHere = new Set(regCh?.agents || []);

  // An agent posts to exactly one channel, so showing where each one currently sits turns a
  // silent reassignment into a visible move.
  const agentCurrentKey = {};
  for (const ch of _discordChannels) {
    for (const aid of (ch.agents || [])) agentCurrentKey[aid] = ch.key;
  }

  box.innerHTML = REGISTRY.map((reg) => {
    const isHere = assignedHere.has(reg.id);
    const elsewhere = !isHere && agentCurrentKey[reg.id] ? agentCurrentKey[reg.id] : null;
    const what = reg.descJp || reg.desc || '';
    return `<label class="agent-menu-item">
      <input type="checkbox" ${isHere ? 'checked' : ''}
        onchange="_toggleAgentOnChannel('${esc(reg.id)}','${esc(channelId)}','${esc(channelName)}',this)">
      <span style="flex:1;min-width:0">
        <span style="font-weight:700">${esc(reg.nameJp || reg.name || reg.id)}</span>
        ${what ? `<span class="agent-menu-what">${esc(what)}</span>` : ''}
      </span>
      ${elsewhere ? `<span class="agent-menu-elsewhere">#${esc(elsewhere)}</span>` : ''}
    </label>`;
  }).join('');
}

function _openAgentMenu(channelId, channelName, event) {
  const existing = document.getElementById('agent-menu-popup');
  if (existing) { existing.remove(); }
  if (_agentMenuChannelId === channelId) { _agentMenuChannelId = null; return; }
  _agentMenuChannelId = channelId;

  const regCh = _discordChannels.find(ch => String(ch.id || ch.channelId || '') === String(channelId));
  const assignedHere = new Set(regCh?.agents || []);

  // Build agent → current channel map for exclusivity display
  const agentCurrentKey = {};
  for (const ch of _discordChannels) {
    for (const aid of (ch.agents || [])) agentCurrentKey[aid] = ch.key;
  }

  const items = REGISTRY.map(reg => {
    const isHere = assignedHere.has(reg.id);
    const elsewhere = !isHere && agentCurrentKey[reg.id] ? agentCurrentKey[reg.id] : null;
    return `<label class="agent-menu-item">
      <input type="checkbox" ${isHere ? 'checked' : ''}
        onchange="_toggleAgentOnChannel('${esc(reg.id)}','${esc(channelId)}','${esc(channelName)}',this)">
      <span style="flex:1">${esc(reg.id.replace('-agent',''))}</span>
      ${elsewhere ? `<span class="agent-menu-elsewhere">#${esc(elsewhere)}</span>` : ''}
    </label>`;
  }).join('');

  const popup = document.createElement('div');
  popup.id = 'agent-menu-popup';
  popup.className = 'agent-menu-popup';
  popup.style.position = 'fixed';
  popup.style.zIndex = '9000';
  popup.innerHTML = `<div style="font-size:10px;font-weight:700;color:var(--txt);margin-bottom:8px"># ${esc(channelName)}</div>${items}`;

  const btn = event.target.closest('button') || event.target;
  const rect = btn.getBoundingClientRect();
  popup.style.top = (rect.bottom + 6) + 'px';
  const left = Math.min(rect.left, window.innerWidth - 250);
  popup.style.left = Math.max(8, left) + 'px';
  document.body.appendChild(popup);

  setTimeout(() => document.addEventListener('click', _closeAgentMenuOutside, { capture: true, once: false }), 0);
}

function _closeAgentMenuOutside(e) {
  const popup = document.getElementById('agent-menu-popup');
  if (!popup) { document.removeEventListener('click', _closeAgentMenuOutside, { capture: true }); return; }
  if (!popup.contains(e.target)) {
    popup.remove();
    _agentMenuChannelId = null;
    document.removeEventListener('click', _closeAgentMenuOutside, { capture: true });
  }
}

async function _toggleAgentOnChannel(agentId, channelId, channelName, checkbox) {
  const isChecked = checkbox.checked;
  checkbox.disabled = true;
  try {
    // Auto-register channel if not yet registered
    let regCh = _discordChannels.find(ch => String(ch.id || ch.channelId || '') === String(channelId));
    let key = regCh?.key;
    if (!regCh) {
      key = channelName.toLowerCase().replace(/[^a-z0-9-]/g, '-').replace(/^-+|-+$/g, '') || channelId;
      const res = await fetch(apiUrl('/api/channels'), {
        method: 'POST', headers: { ..._authHeaders(), 'Content-Type': 'application/json' },
        body: JSON.stringify({ key, id: channelId })
      });
      if (!res.ok) { checkbox.checked = !isChecked; showToast('チャンネルを登録できませんでした', 'error'); return; }
    }
    await saveAgentChannel(agentId, isChecked ? key : '');
    await _loadDiscordChannels();
    // Re-render the live tree with updated data
    const guild = _guildsData.find(g => g.id === _selectedGuildId) || _guildsData[0];
    if (guild) _renderLiveChannels(guild);
  } catch (e) {
    checkbox.checked = !isChecked;
    showToast('エラー: ' + e.message, 'error');
  } finally {
    checkbox.disabled = false;
  }
}

function _renderNewChannelBotList() {
  const el = document.getElementById('new-ch-bot-list');
  if (!el || !REGISTRY.length) return;
  el.innerHTML = REGISTRY.map(a => `
    <label style="font-size:10px;display:flex;align-items:center;gap:4px;cursor:pointer;padding:3px 8px;border-radius:6px;background:var(--bg);box-shadow:var(--sh-sm)">
      <input type="checkbox" data-agent-id="${esc(a.id)}" class="new-ch-bot-check">
      ${esc(a.id.replace('-agent',''))}
    </label>`).join('');
}

function _showCreateCategoryForm() {
  document.getElementById('create-cat-form').style.display = '';
  document.getElementById('create-ch-form').style.display = 'none';
  document.getElementById('new-cat-name')?.focus();
}

function _showCreateChannelForm() {
  document.getElementById('create-ch-form').style.display = '';
  document.getElementById('create-cat-form').style.display = 'none';
  document.getElementById('new-discord-ch-name')?.focus();
}

async function createDiscordCategory() {
  const name = document.getElementById('new-cat-name')?.value.trim();
  const statusEl = document.getElementById('create-cat-status');
  const btn = document.getElementById('create-cat-btn');
  if (!name) { showToast('カテゴリー名を入力してください。', 'warn'); return; }
  if (!_selectedGuildId) { showToast('先に「読み直す」でチャンネル一覧を読み込んでください。', 'warn'); return; }
  if (btn) { btn.disabled = true; btn.textContent = '作成中…'; }
  if (statusEl) statusEl.textContent = '';
  try {
    const res = await fetch(apiUrl('/api/discord/channels/create'), {
      method:'POST', headers:{..._authHeaders(),'Content-Type':'application/json'},
      body: JSON.stringify({ guildId: _selectedGuildId, name, type: 4 })
    });
    const data = await res.json();
    if (!res.ok) { if (statusEl) statusEl.textContent = 'Error: ' + (data.error || res.status); return; }
    if (statusEl) statusEl.textContent = `✓ フォルダ「${data.channel.name}」を作成しました`;
    document.getElementById('new-cat-name').value = '';
    await _fetchDiscordGuilds();
  } catch (e) {
    if (statusEl) statusEl.textContent = 'Error: ' + e.message;
  } finally {
    if (btn) { btn.disabled = false; btn.textContent = 'フォルダを作成'; }
  }
}

function _prefillChannelForm(id, name) {
  // Auto-open the register form
  const form = document.getElementById('reg-ch-form');
  const toggleBtn = document.getElementById('reg-ch-toggle-btn');
  if (form) form.style.display = '';
  if (toggleBtn) toggleBtn.textContent = '✕ Cancel';
  const keyEl = document.getElementById('reg-ch-key');
  const idEl  = document.getElementById('reg-ch-id');
  if (keyEl && !keyEl.value) keyEl.value = name.toLowerCase().replace(/[^a-z0-9-]/g, '-');
  if (idEl) idEl.value = id;
  form?.scrollIntoView({ behavior:'smooth', block:'center' });
}

async function createDiscordChannel() {
  const name = document.getElementById('new-discord-ch-name')?.value.trim();
  const type = Number(document.getElementById('new-discord-ch-type')?.value || 0);
  const parentId = document.getElementById('new-discord-ch-parent')?.value || undefined;
  const isPrivate = document.getElementById('new-discord-ch-private')?.checked || false;
  const statusEl = document.getElementById('create-discord-ch-status');
  const btn = document.getElementById('create-discord-ch-btn');

  if (!name) { showToast('チャンネル名を入力してください。', 'warn'); return; }
  if (!_selectedGuildId) { showToast('先にDiscordからサーバーを取得してください。', 'warn'); return; }

  if (btn) { btn.disabled = true; btn.textContent = '作成中…'; }
  if (statusEl) statusEl.textContent = '';

  try {
    const res = await fetch(apiUrl('/api/discord/channels/create'), {
      method:'POST', headers:{..._authHeaders(),'Content-Type':'application/json'},
      body: JSON.stringify({
        guildId: _selectedGuildId, name, type, private: isPrivate,
        ...(parentId ? { parentId } : {})
      })
    });
    const data = await res.json();
    if (!res.ok) { if (statusEl) statusEl.textContent = 'Error: ' + (data.error || res.status); return; }
    if (statusEl) statusEl.textContent = `✓ #${data.channel.name} (${data.channel.id}) を作成しました — 下で登録してください。`;
    // Auto-register bots selected in the bot list
    const botChecks = document.querySelectorAll('.new-ch-bot-check:checked');
    const channelKey = name.toLowerCase().replace(/[^a-z0-9-]/g, '-');
    for (const cb of botChecks) {
      await saveAgentChannel(cb.dataset.agentId, channelKey).catch(()=>{});
    }
    // Pre-fill the register form
    _prefillChannelForm(data.channel.id, data.channel.name);
    // Refresh live channels
    await _fetchDiscordGuilds();
    document.getElementById('create-ch-form').style.display = 'none';
  } catch (e) {
    if (statusEl) statusEl.textContent = 'Error: ' + e.message;
  } finally {
    if (btn) { btn.disabled = false; btn.textContent = 'Discordに作成'; }
  }
}

/* ═══════════════════════════════════════════════════════════
   CONTEXT WINDOW SETTINGS
══════════════════════════════════════════════════════════════ */
let _ctxSettings = { maxContextMessages: 20, contextCompression: false, compressionModel: 'flash' };

async function _loadContextSettings() {
  if (!API_BASE) return;
  try {
    const res = await fetch(apiUrl('/api/project/context-settings'), { headers: _authHeaders() });
    if (!res.ok) return;
    const data = await res.json();
    _ctxSettings = data;
    _syncContextSettingsUI();
  } catch {}
}

function _syncContextSettingsUI() {
  const slider = document.getElementById('ctx-max-messages');
  const label  = document.getElementById('ctx-max-label');
  const btn    = document.getElementById('ctx-compress-btn');
  const model  = document.getElementById('ctx-compress-model');
  if (slider) { slider.value = _ctxSettings.maxContextMessages ?? 20; }
  if (label)  { label.textContent = _ctxSettings.maxContextMessages ?? 20; }
  if (btn)    {
    const on = !!_ctxSettings.contextCompression;
    btn.textContent = on ? 'オン' : 'オフ';
    btn.classList.toggle('active', on);
    btn.classList.toggle('inactive', !on);
  }
  if (model)  { model.value = _ctxSettings.compressionModel ?? 'flash'; }
}

function toggleContextCompression() {
  _ctxSettings.contextCompression = !_ctxSettings.contextCompression;
  _syncContextSettingsUI();
  saveContextSettings();
}

async function saveContextSettings() {
  const slider = document.getElementById('ctx-max-messages');
  const model  = document.getElementById('ctx-compress-model');
  const statusEl = document.getElementById('ctx-save-status');

  const maxContextMessages = Number(slider?.value || 20);
  const compressionModel = model?.value || 'flash';
  const contextCompression = !!_ctxSettings.contextCompression;

  if (statusEl) statusEl.textContent = '保存中…';
  try {
    const res = await fetch(apiUrl('/api/project/context-settings'), {
      method:'POST', headers:{..._authHeaders(),'Content-Type':'application/json'},
      body: JSON.stringify({ maxContextMessages, contextCompression, compressionModel })
    });
    if (statusEl) statusEl.textContent = res.ok ? '✓ 保存しました' : 'Error: ' + res.status;
    if (res.ok) _ctxSettings = { maxContextMessages, contextCompression, compressionModel };
    setTimeout(() => { if (statusEl) statusEl.textContent = ''; }, 2500);
  } catch (e) {
    if (statusEl) statusEl.textContent = 'Error: ' + e.message;
  }
}

/* ═══════════════════════════════════════════════════════════
   REPOS PAGE
══════════════════════════════════════════════════════════════ */
let _repoSearchTimer = null;
let _reposInited = false;

const PINNED_REPOS = [
  { fullName:'hachi-admin/hachi-core',  label:'hachi-core',    desc:'Framework upstream — fork base for no-gem', url:'https://github.com/hachi-admin/hachi-core' },
  { fullName:'hachi-admin/no-gem-dash', label:'no-gem-dash',   desc:'This dashboard (GitHub Pages SPA)', url:'https://github.com/hachi-admin/no-gem-dash' },
  { fullName:'hachi-admin/hachi-wiki',    label:'obsidian',      desc:'Knowledge management wiki repo', url:'https://github.com/hachi-admin/hachi-wiki' },
  { fullName:'hachi-admin/hachi-public-1', label:'hachi-public-1', desc:'Second brain knowledge base', url:'https://github.com/hachi-admin/hachi-public-1' },
];

function _renderPinnedRepos() {
  const el = document.getElementById('pinned-repos');
  if (!el) return;
  el.innerHTML = `<div class="repo-pins">
    ${PINNED_REPOS.map(r => `
      <a class="repo-pin" href="${esc(r.url)}" target="_blank" rel="noopener">
        <div class="repo-pin-name">${esc(r.label)}</div>
        <div class="repo-pin-desc">${esc(r.desc)}</div>
        <div class="repo-pin-full">${esc(r.fullName)}</div>
      </a>`).join('')}
  </div>`;
}

function _initReposPage() {
  _renderPinnedRepos();
  if (!_reposInited) { _reposInited = true; _loadRepos(); }
}

function _debouncedRepoSearch() {
  clearTimeout(_repoSearchTimer);
  _repoSearchTimer = setTimeout(_loadRepos, 400);
}

async function _loadRepos() {
  const q = document.getElementById('repo-search')?.value.trim() || '';
  const listEl = document.getElementById('repo-list'); if (!listEl) return;
  listEl.innerHTML = '<div style="font-size:11px;color:var(--m);padding:12px">読み込み中…</div>';

  try {
    const res = await fetch(apiUrl(`/api/github/repos${q ? '?q=' + encodeURIComponent(q) : ''}`), { headers: _authHeaders() });
    if (res.status === 401) { _handleUnauthorized(); return; }
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      const hint = res.status === 500
        ? ' — Check that GITHUB_ACCESS_TOKEN is set in GCP Secret Manager with repo + read:org scopes.'
        : '';
      listEl.innerHTML = `<div style="font-size:11px;color:var(--error);padding:12px">Error: ${esc(err.error || res.status)}${esc(hint)}</div>`;
      return;
    }
    const data = await res.json();
    const repos = data.repos || [];
    if (!repos.length) {
      listEl.innerHTML = `<div style="font-size:11px;color:var(--m);padding:12px">${(_I18N[PROJECT_LANG]||_I18N.JP)['empty-repos']}</div>`;
      return;
    }
    listEl.innerHTML = repos.map(_repoRow).join('');
  } catch (e) {
    listEl.innerHTML = `<div style="font-size:11px;color:var(--error);padding:12px">Error: ${esc(e.message)}</div>`;
  }
}

function _repoRow(repo) {
  const age = relTime(repo.pushedAt || repo.updatedAt);
  const lang = repo.language ? `<span class="src-tag">${esc(repo.language)}</span>` : '';
  const priv = `<span class="src-tag">${repo.private ? 'private' : 'public'}</span>`;
  const arch = repo.archived ? '<span class="src-tag is-quiet">archived</span>' : '';
  return `<div class="src-row repo-row${repo.archived ? ' off' : ''}">
    <div class="src-body">
      <div class="src-name"><a href="${esc(repo.url)}" target="_blank" rel="noopener">${esc(repo.fullName)}</a>${priv}${arch}${lang}</div>
      ${repo.description ? `<div class="src-meta">${esc(repo.description)}</div>` : ''}
      <div class="src-meta">
        ${repo.stars > 0 ? `スター ${repo.stars}  ·  ` : ''}
        ${repo.forks > 0 ? `フォーク ${repo.forks}  ·  ` : ''}
        ${esc(repo.defaultBranch)}  ·  ${age}
      </div>
    </div>
    <button class="ws-btn" onclick="_viewCollaborators('${esc(repo.fullName)}')">Collab</button>
  </div>`;
}

async function _viewCollaborators(fullName) {
  const [owner, repo] = fullName.split('/');
  document.getElementById('detail-content').innerHTML = `<div class="p-title">コラボレーター — ${esc(fullName)}</div><div style="padding:12px;color:var(--m);font-size:11px">読み込み中…</div>`;
  document.getElementById('detail-overlay').classList.add('open');
  try {
    const res = await fetch(apiUrl(`/api/github/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/collaborators`), { headers: _authHeaders() });
    const data = await res.json();
    if (data.limited) {
      document.getElementById('detail-content').innerHTML = `<div class="p-title">コラボレーター — ${esc(fullName)}</div><div style="padding:12px;color:var(--m);font-size:11px">コラボレーターの参照にはOrganizationの管理者権限が必要です。</div>`;
      return;
    }
    const collabs = data.collaborators || [];
    document.getElementById('detail-content').innerHTML = `
      <div class="p-title">コラボレーター — ${esc(fullName)}</div>
      <div style="margin-top:12px">
        ${collabs.length ? collabs.map(u => `
          <div style="display:flex;align-items:center;gap:10px;padding:6px 0;border-bottom:1px solid var(--div)">
            <img src="${esc(u.avatarUrl)}" width="24" height="24" style="border-radius:50%">
            <div style="flex:1">
              <a href="${esc(u.url)}" target="_blank" rel="noopener" style="color:var(--acc);font-size:12px">${esc(u.login)}</a>
            </div>
            <span style="font-size:10px;color:var(--m)">${esc(u.role || 'write')}</span>
          </div>`).join('') : '<div style="color:var(--m);font-size:11px">コラボレーターが見つかりません。</div>'}
      </div>`;
  } catch (e) {
    document.getElementById('detail-content').innerHTML = `<div class="p-title">Error</div><div style="color:var(--error);font-size:11px;padding:12px">${esc(e.message)}</div>`;
  }
}

async function createRepo() {
  const name = document.getElementById('new-repo-name')?.value.trim();
  const desc = document.getElementById('new-repo-desc')?.value.trim() || '';
  const isPrivate = document.getElementById('new-repo-private')?.checked ?? true;
  const autoInit = document.getElementById('new-repo-init')?.checked ?? true;
  const statusEl = document.getElementById('create-repo-status');
  const btn = document.getElementById('create-repo-btn');

  if (!name) { showToast('Repository name is required.', 'warn'); return; }
  if (btn) { btn.disabled = true; btn.textContent = 'Creating…'; }
  if (statusEl) statusEl.textContent = '';

  try {
    const res = await fetch(apiUrl('/api/github/repos'), {
      method:'POST', headers:{..._authHeaders(),'Content-Type':'application/json'},
      body: JSON.stringify({ name, description: desc, private: isPrivate, autoInit })
    });
    const data = await res.json();
    if (!res.ok) {
      if (statusEl) statusEl.textContent = 'Error: ' + (data.error || res.status);
      return;
    }
    if (statusEl) statusEl.textContent = `✓ Created: ${data.repo.fullName}`;
    document.getElementById('new-repo-name').value = '';
    document.getElementById('new-repo-desc').value = '';
    _loadRepos(); // refresh list
  } catch (e) {
    if (statusEl) statusEl.textContent = 'Error: ' + e.message;
  } finally {
    if (btn) { btn.disabled = false; btn.textContent = 'Create repository'; }
  }
}

/* ═══════════════════════════════════════════════════════════
   INIT
══════════════════════════════════════════════════════════════ */
// X affiliate has an isolated entrypoint; never let its fragment start the Note dashboard flow.
if (window.location.hash.startsWith('#xentry')) {
  // x-affiliate.js owns this route and will render its state after app.js is loaded.
} else {
// Draw the sub-navigation for whichever destination we open on, so the strip is correct before
// the first click rather than only after one.
// Guarded by _destOf, so _openAt is always a page id here — never a destination key.
if (_openAt && _destOf(_openAt)) navTo(_openAt, true); else _renderDestSub(_activeDest, _activePage);
loadDashboard();
}
