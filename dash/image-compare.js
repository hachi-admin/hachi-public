/* global apiUrl, _authHeaders, _handleUnauthorized, showToast */
/* exported queueImageCompare, openImageCompare */
/* ═══════════════════════════════════════════════════════════
   image-compare.js — 画像比較 (記事).

   An image-model comparison used to be queued only from the operator's terminal. hachi-core now
   keeps reviewed plans in config/image-compare-plans/ and serves them at /api/image-compare: this
   page lists them with their price, queues one with a tap (POST /api/image-compare/:name, priced
   and capped by the server, a double tap queues it once) and, once the run is done, shows its
   pictures per prompt (GET /api/image-compare/:name, result.results = [{prompt, model, url, error}]).

   Only a plan with no run, or a failed or cancelled one, gets the 依頼する button; the server
   refuses the rest anyway. The run is picked up by the next heartbeat (~10 min).

   Loaded before app.js (app.js opens the page in the URL hash while it loads); it uses app.js's
   apiUrl, _authHeaders, _handleUnauthorized and showToast, and shared/ui.js esc, only when called.
   ═══════════════════════════════════════════════════════════ */

const IC_STATUS = { pending: '順番待ち', running: '生成中', completed: '完了', failed: '失敗', cancelled: '取り消し' };
const IC_REQUEUE = new Set(['failed', 'cancelled']);
let _icPlans = [];
const _icRuns = new Map(); // plan name -> GET /api/image-compare/:name
let _icOpen = '';

async function _icFetch(path, opts = {}) {
  const res = await fetch(apiUrl(path), { ...opts, headers: { ..._authHeaders(), ...(opts.body ? { 'Content-Type': 'application/json' } : {}) } });
  if (res.status === 401) { _handleUnauthorized(); throw new Error('ログインが必要です'); }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
  return data;
}

/* The server's reasons, in the page's words. */
function _icError(msg) {
  if (/^already queued/.test(msg)) return 'もう依頼済みです';
  if (/over its maxUsd/.test(msg)) return '値段が上限を超えています';
  if (/no such plan/.test(msg)) return 'このプランはありません';
  return msg;
}

const _icUsd = (n) => `$${(Number(n) || 0).toFixed(2)}`;

function _icCanQueue(p) {
  return !p.error && (!p.task || IC_REQUEUE.has(p.task.status));
}

/* Pictures of a finished run: one block per prompt, one tile per model. */
function _icGrid(run) {
  const rows = Array.isArray(run?.result?.results) ? run.result.results : [];
  if (!rows.length) return '<div class="bud-empty">画像はありません。</div>';
  const byPrompt = new Map();
  for (const r of rows) {
    if (!byPrompt.has(r.prompt)) byPrompt.set(r.prompt, []);
    byPrompt.get(r.prompt).push(r);
  }
  const spent = run.result.spentUsd != null ? `<div class="ic-spent">使った金額 ${_icUsd(run.result.spentUsd)}</div>` : '';
  return spent + [...byPrompt].map(([prompt, tiles]) => `<div class="ic-prompt">
    <div class="ic-prompt-id">${esc(prompt || '—')}</div>
    <div class="ic-tiles">${tiles.map((t) => `<figure class="ic-tile">
      ${t.url ? `<a href="${esc(t.url)}" target="_blank" rel="noopener"><img src="${esc(t.url)}" alt="${esc(`${prompt} / ${t.model}`)}" loading="lazy"></a>`
        : `<div class="ic-noimg">${esc(t.error || '画像なし')}</div>`}
      <figcaption>${esc(t.model || '')}</figcaption>
    </figure>`).join('')}</div>
  </div>`).join('');
}

function _icCard(p) {
  const name = esc(p.name);
  if (p.error) {
    return `<div class="ic-card"><div class="ic-title">${name}</div>
      <div class="bud-empty is-bad">プランを読めません（${esc(p.error)}）</div></div>`;
  }
  const st = p.task?.status;
  const tag = st ? `<span class="ws-tag${st === 'completed' ? ' is-ok' : st === 'failed' ? ' is-bad' : ''}">${esc(IC_STATUS[st] || st)}</span>`
    : '<span class="ws-tag">未依頼</span>';
  const meta = [`${Number(p.images) || 0}枚`, `約 ${_icUsd(p.usd)}`, `上限 ${_icUsd(p.maxUsd)}`,
    `モデル ${(p.models || []).length}`].join(' · ');
  const run = _icRuns.get(p.name);
  const open = _icOpen === p.name;
  const note = st === 'pending' || st === 'running' ? '<div class="ic-note">約10分で作られます。あとで「更新」を押してください。</div>'
    : st === 'failed' && run?.error ? `<div class="bud-empty is-bad">${esc(run.error)}</div>` : '';
  const acts = [
    _icCanQueue(p) ? `<button type="button" class="ws-btn is-pri" onclick="queueImageCompare('${name}', this)">${st ? 'もう一度依頼する' : '依頼する'}（約 ${_icUsd(p.usd)}）</button>` : '',
    st === 'completed' ? `<button type="button" class="ws-btn" onclick="openImageCompare('${name}')">${open ? '画像を閉じる' : '画像を見る'}</button>` : '',
  ].filter(Boolean).join('');
  return `<div class="ic-card">
    <div class="ic-head"><div class="ic-title">${esc(p.title || p.name)}</div>${tag}</div>
    <div class="ic-meta">${esc(meta)}</div>
    ${note}
    ${acts ? `<div class="ic-acts">${acts}</div>` : ''}
    ${open ? `<div class="ic-result">${run ? _icGrid(run) : '<div class="bud-empty">読み込み中…</div>'}</div>` : ''}
  </div>`;
}

function _renderImageCompare() {
  if (!_icPlans.length) return '<div class="bud-empty">プランはありません。hachi-core の config/image-compare-plans/ に置くとここに並びます。</div>';
  return `<div class="ic-hd"><span>${_icPlans.length}件のプラン</span>
    <button type="button" class="held-link" onclick="_loadImageCompare()">更新</button></div>
    <div class="ic-list">${_icPlans.map(_icCard).join('')}</div>`;
}

function _paintImageCompare() {
  const el = document.getElementById('image-compare-body');
  if (el) el.innerHTML = _renderImageCompare();
}

async function _loadImageCompare() {
  const el = document.getElementById('image-compare-body');
  if (!el) return;
  if (!_icPlans.length) el.innerHTML = '<div class="bud-empty">読み込み中…</div>';
  try {
    const data = await _icFetch('/api/image-compare');
    _icPlans = Array.isArray(data.plans) ? data.plans : [];
    // A failed run's reason and an open result are read again, so 更新 shows the latest.
    await Promise.all(_icPlans.filter((p) => p.task?.status === 'failed' || (p.task?.status === 'completed' && _icOpen === p.name))
      .map((p) => _icFetch(`/api/image-compare/${encodeURIComponent(p.name)}`).then((r) => _icRuns.set(p.name, r)).catch(() => {})));
    _paintImageCompare();
  } catch (e) {
    el.innerHTML = `<div class="bud-empty is-bad">読み込めませんでした（${esc(e.message || String(e))}）</div>`;
  }
}

async function openImageCompare(name) {
  _icOpen = _icOpen === name ? '' : name;
  _paintImageCompare();
  if (!_icOpen || _icRuns.has(name)) return;
  try {
    _icRuns.set(name, await _icFetch(`/api/image-compare/${encodeURIComponent(name)}`));
  } catch (e) {
    showToast(`画像を読めませんでした（${e.message}）`, 'error');
    _icOpen = '';
  }
  _paintImageCompare();
}

async function queueImageCompare(name, btn) {
  const p = _icPlans.find((x) => x.name === name);
  if (!p || !window.confirm(`「${p.title || p.name}」を依頼しますか？ ${p.images}枚、約 ${_icUsd(p.usd)} かかります。`)) return;
  btn?.setAttribute('disabled', 'true');
  try {
    await _icFetch(`/api/image-compare/${encodeURIComponent(name)}`, { method: 'POST', body: '{}' });
    p.task = { ...(p.task || {}), status: 'pending' };
    _icRuns.delete(name);
    showToast('依頼しました。約10分で作られます', 'success');
    _paintImageCompare();
  } catch (e) {
    showToast(`依頼できませんでした（${_icError(e.message)}）`, 'error');
    btn?.removeAttribute('disabled');
  }
}
