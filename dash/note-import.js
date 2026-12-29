/* global apiUrl, _authHeaders, _handleUnauthorized, showToast */
/* exported _loadNoteImport, bulkImportUnpublished, markNoteImported */
/* ═══════════════════════════════════════════════════════════
   note-import.js — noteインポート (記事).

   Every article that is finished but not on note yet, gathered into as few import files as note
   accepts. Backend: /api/note-imports (GET …/unpublished, POST, …/:id/mark-imported, …/:id/file).

   Loaded before app.js (app.js opens the page in the URL hash while it loads, so these must already
   exist); it uses app.js's apiUrl, _authHeaders, _handleUnauthorized, showToast and calDownloadBundle,
   and shared/ui.js esc, only when called.
   ═══════════════════════════════════════════════════════════ */

async function _noteImportFetch(path, opts = {}) {
  const res = await fetch(apiUrl(path), { ...opts, headers: { ..._authHeaders(), ...(opts.body ? { 'Content-Type': 'application/json' } : {}) } });
  if (res.status === 401) { _handleUnauthorized(); throw new Error('ログインが必要です'); }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
  return data;
}

const _niNote = (t) => `<div class="bud-empty">${t}</div>`;

/* One stat tile: label, the number, one line of context. */
function _niKpi(label, value, sub = '', tone = '') {
  return `<div class="bud-kpi"><div class="bud-kpi-label">${label}</div>
    <div class="bud-kpi-value${tone ? ` is-${tone}` : ''}">${value}</div>${sub ? `<div class="bud-kpi-sub">${sub}</div>` : ''}</div>`;
}

function _renderNoteImport(d) {
  const arts = d?.articles ?? [];
  const skipped = d?.skipped ?? [];
  const bundled = arts.filter((x) => x.bundled).length;
  return `
    <div class="bud-kpis">
      ${_niKpi('まだ note にない記事', `${arts.length}本`, bundled ? `うち ${bundled}本はファイル作成済み` : '')}
      ${skipped.length ? _niKpi('ファイルにできない記事', `${skipped.length}本`, 'Wiki から手で移す') : ''}
    </div>
    <div class="bud-card">
      <div class="bud-form">
        <button class="save-btn" ${arts.length ? '' : 'disabled'} onclick="bulkImportUnpublished(this)">まとめてファイルを作る</button>
      </div>
      <p class="bud-help">1つのファイルにまとめます（note の上限を超える分は複数）。note の「記事 → インポート」でアップロードすると、
        すべて下書きとして入ります。見出し画像・目次・マガジンは各記事で設定してください。</p>
      <p class="bud-help">アップロードしたら「インポート済みにする」を押すと、次から一覧に出ません。</p>
      <div id="note-import-result"></div>
    </div>
    ${arts.length ? `<div class="section-hd">対象の記事</div>
      <div class="bud-card bud-table-wrap"><table class="bud-table">
        <thead><tr><th class="num">#</th><th>タイトル</th><th>状態</th></tr></thead>
        <tbody>${arts.map((x, i) => `<tr><td class="num">${i + 1}</td><td>${esc(x.title || x.id)}</td>
          <td>${x.bundled ? '<span class="ws-tag is-ok">ファイル作成済み</span>' : '<span class="ws-tag">未作成</span>'}</td></tr>`).join('')}</tbody>
      </table></div>` : ''}
    ${skipped.length ? `<div class="section-hd">ファイルにできない記事（${skipped.length}本）</div>
      <div class="bud-card"><p class="bud-help">インポート用の原稿が保存される前（2026-10-04 より前）に書かれたか、大きすぎる記事です。Wiki から手で移してください。</p>
        <ul class="bud-list">${skipped.map((x) => `<li>${esc(x.title || x.id)}</li>`).join('')}</ul></div>` : ''}`;
}

function _renderBundles(r) {
  if (!r?.bundles?.length) return _niNote('対象の記事はありませんでした。');
  return `<div class="bud-bundles">${r.bundles.map((b) => `
    <div class="bud-bundle">
      <div><b>${esc(b.label)}</b><div class="bud-why">${b.count}本・${Math.ceil((b.bytes ?? 0) / 1024)}KB</div></div>
      <div class="bud-actions">
        <button type="button" class="ws-btn is-pri" onclick="calDownloadBundle('${esc(b.id)}','${esc(b.fileName)}',this)">ファイルを保存</button>
        <button type="button" class="ws-btn" onclick="markNoteImported('${esc(b.id)}',this)">インポート済みにする</button>
      </div>
    </div>`).join('')}</div>`;
}

async function _loadNoteImport() {
  const el = document.getElementById('note-import-body');
  if (!el) return;
  el.innerHTML = _niNote('読み込み中…');
  try {
    el.innerHTML = _renderNoteImport(await _noteImportFetch('/api/note-imports/unpublished'));
  } catch (e) {
    el.innerHTML = `<div class="bud-empty is-bad">読み込めませんでした（${esc(e.message || String(e))}）</div>`;
  }
}

async function bulkImportUnpublished(btn) {
  const out = document.getElementById('note-import-result');
  btn?.setAttribute('disabled', 'true');
  try {
    const r = await _noteImportFetch('/api/note-imports', { method: 'POST', body: JSON.stringify({ includeBundled: true }) });
    if (out) out.innerHTML = _renderBundles(r);
    showToast(`${r.total}本を${r.bundles.length}ファイルにまとめました`, 'success');
  } catch (e) {
    showToast(`作れませんでした（${e.message}）`, 'error');
  } finally {
    btn?.removeAttribute('disabled');
  }
}

async function markNoteImported(id, btn) {
  btn?.setAttribute('disabled', 'true');
  try {
    const r = await _noteImportFetch(`/api/note-imports/${encodeURIComponent(id)}/mark-imported`, { method: 'POST', body: '{}' });
    showToast(`${r.marked}本をインポート済みにしました`, 'success');
    _loadNoteImport();
  } catch (e) {
    showToast(`更新できませんでした（${e.message}）`, 'error');
    btn?.removeAttribute('disabled');
  }
}
