/* global apiUrl, _authHeaders, _handleUnauthorized, showToast, navTo */
/* exported setHeldFilter, toggleHeld, toggleAllHeld, releaseHeld, dropHeld, releaseSelectedHeld */
/* ═══════════════════════════════════════════════════════════
   held.js — 確認待ち (記事).

   Magazines on approval mode `hold` write each article in full and stop before the wiki publish and
   the #articles post: the doc ends `status: 'held'`. This page is where they wait. 公開 runs the two
   skipped steps (POST /api/articles/:id/release); 外す takes the draft out of the queue, kept in
   Firestore (POST /api/articles/:id/drop). WXR書き出し opens noteインポート, whose file already
   includes held drafts — the note import is the real publish step.

   Layout: the compact list the operator chose (2026-12-07, hachi-note-bulk mockup held-list-a).
   Rows come from GET /api/articles (the newest 200, filtered here by status).

   Loaded before app.js (app.js opens the page in the URL hash while it loads); it uses app.js's
   apiUrl, _authHeaders, _handleUnauthorized, showToast and navTo, and shared/ui.js esc, only when called.
   ═══════════════════════════════════════════════════════════ */

const HELD_FILTERS = [['held', '確認待ち'], ['published', '公開済み'], ['dropped', '外した'], ['all', 'すべて']];
let _heldArticles = [];
let _heldCats = new Map();
let _heldFilter = 'held';
const _heldSel = new Set();

async function _heldFetch(path, opts = {}) {
  const res = await fetch(apiUrl(path), { ...opts, headers: { ..._authHeaders(), ...(opts.body ? { 'Content-Type': 'application/json' } : {}) } });
  if (res.status === 401) { _handleUnauthorized(); throw new Error('ログインが必要です'); }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
  return data;
}

/* The server's reasons, in the page's words. */
function _heldError(msg) {
  if (/no saved publish request/.test(msg)) return '公開用のデータがありません。noteインポートで書き出してください';
  if (/^not held/.test(msg)) return 'もう確認待ちではありません';
  return msg;
}

function _heldRow(a) {
  const held = a.status === 'held';
  const sel = _heldSel.has(a.id);
  const cat = _heldCats.get(a.categoryId) || '';
  const chars = Number(a.charCount) || 0;
  const meta = [cat, chars ? `${chars.toLocaleString('ja-JP')}字` : ''].filter(Boolean).map(esc).join(' · ');
  const flags = a.heroFindings?.length ? '<span class="ws-tag is-bad">画像を確認</span>' : '';
  const state = held ? ''
    : a.status === 'published' ? (a.wikiUrl ? `<a class="ws-tag is-ok" href="${esc(a.wikiUrl)}" target="_blank" rel="noopener">公開済み</a>` : '<span class="ws-tag is-ok">公開済み</span>')
    : a.status === 'dropped' ? '<span class="ws-tag">外した</span>'
    : `<span class="ws-tag">${esc(a.status || '—')}</span>`;
  const id = esc(a.id);
  return `<div class="held-row${sel ? ' is-sel' : ''}">
    ${held ? `<input type="checkbox" class="held-check" aria-label="選択" ${sel ? 'checked' : ''} onchange="toggleHeld('${id}', this.checked)">` : '<span class="held-check"></span>'}
    ${a.heroUrl ? `<img class="held-thumb" src="${esc(a.heroUrl)}" alt="" loading="lazy">` : '<div class="held-thumb"></div>'}
    <div class="held-main">
      <div class="held-title">${esc(a.title || a.id)}</div>
      ${meta ? `<div class="held-meta">${meta}</div>` : ''}
      ${flags || state ? `<div class="held-flags">${flags}${state}</div>` : ''}
    </div>
    ${held ? `<div class="held-acts">
      <button type="button" class="ws-btn is-pri" onclick="releaseHeld('${id}', this)">公開</button>
      <button type="button" class="ws-more" onclick="dropHeld('${id}', this)">外す</button>
    </div>` : ''}
  </div>`;
}

function _renderHeld() {
  const heldCount = _heldArticles.filter((a) => a.status === 'held').length;
  const rows = _heldFilter === 'all' ? _heldArticles : _heldArticles.filter((a) => a.status === _heldFilter);
  const tabs = HELD_FILTERS.map(([k, label]) => `<button class="cat-tab${k === _heldFilter ? ' active' : ''}" onclick="setHeldFilter('${k}')">${label}${k === 'held' && heldCount ? ` <b class="held-count">${heldCount}</b>` : ''}</button>`).join('');
  const isHeld = _heldFilter === 'held';
  const flagged = rows.filter((a) => a.heroFindings?.length).length;
  const summary = rows.length ? `<div class="held-summary"><span>${rows.length}件${flagged ? ` · ${flagged}件に要確認` : ''}</span>
    ${isHeld ? `<button class="held-link" onclick="toggleAllHeld()">${_heldSel.size === rows.length ? '選択を外す' : 'すべて選択'}</button>` : ''}</div>` : '';
  const empty = isHeld ? '確認待ちの記事はありません。マガジンの承認を「下書きで止める」にすると、書き終えた記事がここに並びます。'
    : '該当する記事はありません。';
  const bar = isHeld && heldCount ? `<div class="held-bar">
    <span>${_heldSel.size}件を選択中</span>
    <button type="button" class="ws-btn" onclick="navTo('note-import', true)">WXR書き出し</button>
    <button type="button" class="ws-btn is-pri" ${_heldSel.size ? '' : 'disabled'} onclick="releaseSelectedHeld(this)">まとめて公開</button>
  </div>` : '';
  return `<div class="held-tabs">${tabs}</div>${summary}
    ${rows.length ? `<div class="held-list">${rows.map(_heldRow).join('')}</div>` : `<div class="bud-empty">${empty}</div>`}
    ${bar}`;
}

function _paintHeld() {
  const el = document.getElementById('held-body');
  if (el) el.innerHTML = _renderHeld();
}

async function _loadHeld() {
  const el = document.getElementById('held-body');
  if (!el) return;
  if (!_heldArticles.length) el.innerHTML = '<div class="bud-empty">読み込み中…</div>';
  try {
    const [arts, cats] = await Promise.all([
      _heldFetch('/api/articles?limit=200'),
      _heldFetch('/api/article-categories').catch(() => ({ categories: [] })),
    ]);
    _heldArticles = Array.isArray(arts.articles) ? arts.articles : [];
    _heldCats = new Map((cats.categories ?? []).map((c) => [c.id, c.name]));
    const heldIds = new Set(_heldArticles.filter((a) => a.status === 'held').map((a) => a.id));
    for (const id of [..._heldSel]) if (!heldIds.has(id)) _heldSel.delete(id);
    _paintHeld();
  } catch (e) {
    el.innerHTML = `<div class="bud-empty is-bad">読み込めませんでした（${esc(e.message || String(e))}）</div>`;
  }
}

function setHeldFilter(k) { _heldFilter = k; _paintHeld(); }

function toggleHeld(id, on) {
  if (on) _heldSel.add(id); else _heldSel.delete(id);
  _paintHeld();
}

function toggleAllHeld() {
  const held = _heldArticles.filter((a) => a.status === 'held').map((a) => a.id);
  if (_heldSel.size === held.length) _heldSel.clear(); else held.forEach((id) => _heldSel.add(id));
  _paintHeld();
}

/* One article's new state, written locally so the row moves at once; the reload confirms it. */
function _heldSet(id, status) {
  const a = _heldArticles.find((x) => x.id === id);
  if (a) a.status = status;
  _heldSel.delete(id);
}

async function releaseHeld(id, btn) {
  btn?.setAttribute('disabled', 'true');
  try {
    await _heldFetch(`/api/articles/${encodeURIComponent(id)}/release`, { method: 'POST', body: '{}' });
    _heldSet(id, 'published');
    showToast('公開しました', 'success');
    _paintHeld();
  } catch (e) {
    showToast(`公開できませんでした（${_heldError(e.message)}）`, 'error');
    btn?.removeAttribute('disabled');
  }
}

async function dropHeld(id, btn) {
  btn?.setAttribute('disabled', 'true');
  try {
    await _heldFetch(`/api/articles/${encodeURIComponent(id)}/drop`, { method: 'POST', body: '{}' });
    _heldSet(id, 'dropped');
    showToast('外しました（記事は残っています）', 'success');
    _paintHeld();
  } catch (e) {
    showToast(`外せませんでした（${_heldError(e.message)}）`, 'error');
    btn?.removeAttribute('disabled');
  }
}

/* One at a time: each release is a wiki publish plus a Discord post, and a failure on one should
   not stop the rest. */
async function releaseSelectedHeld(btn) {
  const ids = [..._heldSel];
  if (!ids.length || !window.confirm(`${ids.length}件を公開しますか？ Wiki に載り、#articles に投稿されます。`)) return;
  btn?.setAttribute('disabled', 'true');
  let ok = 0;
  const failed = [];
  for (const id of ids) {
    try {
      await _heldFetch(`/api/articles/${encodeURIComponent(id)}/release`, { method: 'POST', body: '{}' });
      _heldSet(id, 'published');
      ok += 1;
    } catch (e) {
      failed.push(_heldError(e.message));
    }
    _paintHeld();
  }
  if (failed.length) showToast(`${ok}件を公開、${failed.length}件は失敗（${failed[0]}）`, 'error', 6000);
  else showToast(`${ok}件を公開しました`, 'success');
  _loadHeld();
}
