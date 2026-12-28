/* ═══════════════════════════════════════════════════════════
   vocab/export.js — Export legacy browser SRS progress (sb-srs-v1)
   Read-only helper for migrating flashcards progress to hachi-org/study.
   ═══════════════════════════════════════════════════════════ */

const SRS_KEY = 'sb-srs-v1';
const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

function readSrs(storage) {
  const store = storage || (typeof localStorage !== 'undefined' ? localStorage : null);
  if (!store) {
    return { ok: false, srs: {}, count: 0, empty: false, error: 'storage_unavailable' };
  }
  let raw = null;
  try {
    raw = store.getItem(SRS_KEY);
  } catch {
    return { ok: false, srs: {}, count: 0, empty: false, error: 'storage_unavailable' };
  }
  if (raw === null || raw === '') {
    return { ok: true, srs: {}, count: 0, empty: true };
  }
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { ok: false, srs: {}, count: 0, empty: false, error: 'invalid_json' };
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { ok: false, srs: {}, count: 0, empty: false, error: 'invalid_json' };
  }
  const srs = Object.create(null);
  let count = 0;
  for (const key of Object.keys(parsed)) {
    if (FORBIDDEN_KEYS.has(key)) continue;
    const entry = parsed[key];
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) continue;
    srs[key] = entry;
    count++;
  }
  return { ok: true, srs: Object.assign({}, srs), count, empty: count === 0 };
}

function buildExportFilename(now) {
  const d = now instanceof Date ? now : new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `hachi-vocab-progress-${y}-${m}-${day}.json`;
}

function buildExportPayload(srs) {
  return JSON.stringify(srs, null, 2);
}

function downloadSrs(options) {
  const opts = options || {};
  const storage = opts.storage || (typeof localStorage !== 'undefined' ? localStorage : null);
  const doc = opts.document || (typeof document !== 'undefined' ? document : null);
  const urlApi = opts.URL || (typeof URL !== 'undefined' ? URL : null);
  const BlobCtor = opts.Blob || (typeof Blob !== 'undefined' ? Blob : null);
  const res = readSrs(storage);
  if (!res.ok) return { exported: false, count: 0, reason: res.error || 'invalid_json' };
  if (res.count === 0) return { exported: false, count: 0, reason: 'empty' };
  if (!doc || !urlApi || !BlobCtor) return { exported: false, count: res.count, reason: 'no_browser_api' };

  const filename = buildExportFilename(opts.now);
  const payload = buildExportPayload(res.srs);
  const blob = new BlobCtor([payload], { type: 'application/json' });
  const objectUrl = urlApi.createObjectURL(blob);
  const link = doc.createElement('a');
  link.href = objectUrl;
  link.download = filename;
  link.style.display = 'none';
  if (doc.body && typeof doc.body.appendChild === 'function') {
    doc.body.appendChild(link);
  }
  link.click();
  if (link.parentNode && typeof link.parentNode.removeChild === 'function') {
    link.parentNode.removeChild(link);
  }
  setTimeout(() => {
    try { urlApi.revokeObjectURL(objectUrl); } catch { /* ignore */ }
  }, 1000);
  return { exported: true, count: res.count, filename, payload };
}

function mountExportUI(options) {
  const opts = options || {};
  const doc = opts.document || (typeof document !== 'undefined' ? document : null);
  const storage = opts.storage || (typeof localStorage !== 'undefined' ? localStorage : null);
  if (!doc) return null;

  const statusEl = doc.getElementById('export-status');
  const btnEl = doc.getElementById('export-btn');
  const feedbackEl = doc.getElementById('export-feedback');
  if (!statusEl && !btnEl) return null;

  const state = readSrs(storage);
  if (!state.ok) {
    if (statusEl) {
      statusEl.textContent = 'このブラウザの単語の記録（sb-srs-v1）を読み込めませんでした。';
    }
    if (btnEl) btnEl.disabled = true;
  } else if (state.count === 0) {
    if (statusEl) {
      statusEl.textContent = 'このブラウザには単語の記録がありません。そのまま新しいアプリへ進めます。';
    }
    if (btnEl) btnEl.disabled = true;
  } else {
    if (statusEl) {
      statusEl.textContent = `このブラウザに ${state.count} 語分の単語の記録（sb-srs-v1）があります。`;
    }
    if (btnEl) btnEl.disabled = false;
  }

  if (btnEl && typeof btnEl.addEventListener === 'function') {
    btnEl.addEventListener('click', () => {
      const result = downloadSrs({
        storage,
        document: doc,
        URL: opts.URL,
        Blob: opts.Blob,
        now: opts.now,
      });
      if (!feedbackEl) return;
      if (result.exported) {
        feedbackEl.textContent = `${result.count} 語分の記録を ${result.filename} として書き出しました。新しいアプリの「データ管理」から取り込めます。`;
      } else if (result.reason === 'empty') {
        feedbackEl.textContent = '書き出せる単語の記録がありません。';
      } else {
        feedbackEl.textContent = '記録の書き出しに失敗しました。';
      }
    });
  }
  return state;
}

const VocabExport = {
  SRS_KEY,
  readSrs,
  buildExportFilename,
  buildExportPayload,
  downloadSrs,
  mountExportUI,
};

if (typeof window !== 'undefined') {
  window.VocabExport = VocabExport;
}
if (typeof document !== 'undefined') {
  mountExportUI();
}
