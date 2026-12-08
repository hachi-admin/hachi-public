/* global apiUrl, _authHeaders, _handleUnauthorized, showToast */
/* exported openNoteBatch, closeNoteBatch, toggleNoteBatchArticle, toggleAllNoteBatchArticles, exportNoteBatchWxr, cancelNoteBatch, openNoteBatchForm, closeNoteBatchForm, setNoteBatchMode, toggleNoteBatchCategory, toggleAllNoteBatchCategories, setNoteBatchCount, setNoteBatchDelivery, setNoteBatchConcurrency, updateNoteBatchField, submitNoteBatch */
/* ═══════════════════════════════════════════════════════════
   note-batches.js — 記事 › バッチ (Note bulk v2 R3.1 + R3.2).

   Lists recent bulk generation runs from GET /api/note-batches, launches new
   batches via POST /api/note-batches (categories + count, or pasted source URLs,
   enforcing the R2.1 spend guard caps), opens one batch (GET /api/note-batches/:id)
   to review its articles (title, hero thumbnail when present, quality/censor flags),
   lets the operator untick articles to exclude, and downloads one note.com WXR .xml
   file via POST /api/note-batches/:id/export. Active batches can be cancelled via
   POST /api/note-batches/:id/cancel.

   Loaded before app.js (app.js opens #note-batches while loading); uses app.js's
   apiUrl, _authHeaders, _handleUnauthorized, showToast and shared/ui.js esc only
   when called. Pure render/validation helpers (_nbRenderList, _nbRenderDetail,
   _nbRenderLaunchForm, _nbResolveSpendGuard, _nbParseUrls, _nbValidateForm,
   _nbResolveItems, _nbFlags, _nbCounts, _nbFileNameFromHeader) are exercised by
   scripts/smoke-render.js.
   ═══════════════════════════════════════════════════════════ */

const _NB_ACTIVE_STATUSES = new Set(['queued', 'planning', 'running']);
const _NB_NON_EXPORT_STATUSES = new Set(['pending', 'queued', 'running', 'failed', 'cancelled']);
const _NB_POLL_MS = 10_000;
const _NB_MIN_COUNT = 1;
const _NB_MAX_COUNT = 30;
const _NB_COUNT_PRESETS = [3, 5, 10, 20];
const _NB_CONCURRENCY_OPTIONS = [1, 2, 3, 4];
const _NB_DEFAULT_SPEND_CAP = Object.freeze({
  dailyCapYen: 1500,
  defaultBatchCapYen: 500,
  maxBatchCapYen: 2000,
  estimatedArticleCostYen: 60,
});

const _NB_STATUS = {
  queued:         { label: '待機中',         tone: 'run' },
  planning:       { label: '構成を作成中',   tone: 'run' },
  running:        { label: '作成中',         tone: 'run' },
  completed:      { label: '完了',           tone: 'ok' },
  partial:        { label: '一部完了',       tone: 'warn' },
  stopped_budget: { label: '予算上限で停止', tone: 'warn' },
  cancelled:      { label: '中止',           tone: 'off' },
  failed:         { label: '失敗',           tone: 'bad' },
};

const _NB_ITEM_STATUS = {
  pending:   { label: '待機中',     tone: 'off' },
  queued:    { label: '待機中',     tone: 'run' },
  running:   { label: '作成中',     tone: 'run' },
  done:      { label: '下書き済み', tone: 'ok' },
  failed:    { label: '失敗',       tone: 'bad' },
  cancelled: { label: '中止',       tone: 'off' },
};

const _NB_STOP_REASON = {
  user_cancelled:       '手動で中止しました',
  consecutive_failures: '連続失敗のため自動停止しました',
  daily_cap:            '1日の予算上限に達したため停止しました',
  batch_cap:            'このバッチの予算上限に達したため停止しました',
  budget:               '予算上限に達したため停止しました',
  budget_exceeded:      '予算上限に達したため停止しました',
  spend_cap:            '予算上限に達したため停止しました',
};

const _NB_DELIVERY_LABEL = {
  hold: '下書きで止める',
  auto: '自動公開',
};

let _nbBatches = [];
let _nbCats = new Map();
let _nbCategoryList = [];
let _nbArticles = new Map();
let _nbOpenId = null;
let _nbOpenBatch = null;
const _nbDropped = new Map();
let _nbPollTimer = null;
let _nbExporting = false;
let _nbSpendRaw = null;
let _nbFormOpen = false;
let _nbForm = _nbDefaultFormState();
let _nbListSeq = 0;

function _nbDefaultFormState(guard = _NB_DEFAULT_SPEND_CAP) {
  const def = Number(guard?.defaultBatchCapYen) || _NB_DEFAULT_SPEND_CAP.defaultBatchCapYen;
  const rem = Number(guard?.dailyRemainingYen);
  const initialCap = Number.isFinite(rem) && rem > 0 ? Math.min(def, rem) : def;
  return {
    mode: 'categories',
    categoryIds: [],
    count: 5,
    urlsText: '',
    budgetYen: String(Math.round(initialCap)),
    budgetTouched: false,
    delivery: 'hold',
    concurrency: 2,
    submitting: false,
    submitError: '',
  };
}

function _nbSafeUrl(u) {
  const s = typeof u === 'string' ? u.trim() : '';
  return /^https:\/\//.test(s) ? s : '';
}

function _nbMs(t) {
  if (t == null) return NaN;
  if (typeof t === 'object') {
    const sec = Number(t._seconds ?? t.seconds);
    return Number.isFinite(sec) ? sec * 1000 : NaN;
  }
  return typeof t === 'number' ? t : Date.parse(t);
}

function _nbDate(t, now = Date.now()) {
  const ms = _nbMs(t);
  if (!Number.isFinite(ms)) return '';
  const diffMin = Math.round((now - ms) / 60000);
  if (diffMin >= 0 && diffMin < 1) return 'たった今';
  if (diffMin >= 1 && diffMin < 60) return `${diffMin}分前`;
  if (diffMin >= 60 && diffMin < 24 * 60) return `${Math.round(diffMin / 60)}時間前`;
  return new Date(ms).toLocaleString('ja-JP', {
    timeZone: 'Asia/Tokyo',
    month: 'numeric',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function _nbYen(n) {
  return `¥${Math.round(Number(n) || 0).toLocaleString('ja-JP')}`;
}

function _nbBatchId(b) {
  return String(b?.id || b?.batchId || '').trim();
}

function _nbIsActive(status) {
  return _NB_ACTIVE_STATUSES.has(String(status || ''));
}

function _nbStatusMeta(status) {
  const key = String(status || '').trim();
  return _NB_STATUS[key] || null;
}

function _nbStopReasonText(reason) {
  const key = String(reason || '').trim();
  if (!key) return '';
  return _NB_STOP_REASON[key] || (/[\u3040-\u30FF\u4E00-\u9FFF]/.test(key) ? key : '');
}

function _nbCounts(b) {
  const c = b?.counts && typeof b.counts === 'object' ? b.counts : null;
  const angles = Array.isArray(b?.angles) ? b.angles : [];
  const countBy = (st) => angles.filter((a) => a?.status === st).length;
  const num = (v, fallback) => (v !== null && v !== undefined && Number.isFinite(Number(v)) ? Number(v) : fallback);
  const done = num(c?.done, countBy('done'));
  const failed = num(c?.failed, countBy('failed'));
  const running = num(c?.running, countBy('running'));
  const queued = num(c?.queued, countBy('queued'));
  const cancelled = num(c?.cancelled, countBy('cancelled'));
  const total = num(c?.total, num(b?.input?.count, angles.length || (Array.isArray(b?.articles) ? b.articles.length : 0)));
  return { total, done, failed, running, queued, cancelled };
}

function _nbCategoryNames(b, catsMap) {
  const names = [];
  const pushName = (name) => {
    const s = String(name || '').trim();
    if (s && !names.includes(s)) names.push(s);
  };
  if (Array.isArray(b?.categoryNames)) {
    b.categoryNames.forEach(pushName);
  }
  const ids = Array.isArray(b?.input?.categoryIds) ? b.input.categoryIds
    : Array.isArray(b?.categoryIds) ? b.categoryIds
    : [];
  for (const id of ids) {
    const found = catsMap instanceof Map ? catsMap.get(id) : catsMap?.[id];
    if (found) pushName(found);
  }
  if (!names.length && Array.isArray(b?.angles)) {
    for (const a of b.angles) {
      const found = catsMap instanceof Map ? catsMap.get(a?.categoryId) : catsMap?.[a?.categoryId];
      if (found) pushName(found);
    }
  }
  return names;
}

function _nbFormatNames(names) {
  if (!names.length) return '';
  if (names.length <= 2) return names.join('・');
  return `${names.slice(0, 2).join('・')} ほか${names.length - 2}件`;
}

function _nbBatchTitle(b, catsMap) {
  const custom = String(b?.name || b?.title || '').trim();
  if (custom) return custom;
  const names = _nbCategoryNames(b, catsMap);
  if (names.length) return _nbFormatNames(names);
  if (b?.input?.mode === 'urls' || (Array.isArray(b?.input?.urls) && b.input.urls.length)) {
    const n = Array.isArray(b?.input?.urls) ? b.input.urls.length : 0;
    return n ? `URL指定（${n}件）` : 'URL指定';
  }
  const counts = _nbCounts(b);
  return counts.total ? `バッチ（${counts.total}件）` : 'バッチ';
}

function _nbTipFromList(list) {
  if (!Array.isArray(list)) return '';
  return list
    .map((x) => (typeof x === 'string' ? x : (x?.message || x?.reason || x?.detail || x?.label || '')))
    .filter(Boolean)
    .slice(0, 3)
    .join(' / ');
}

function _nbFlags(item, article) {
  const out = [];
  const add = (label, tone, tip = '') => {
    if (!label || out.some((f) => f.label === label)) return;
    out.push({ label, tone, tip: String(tip || '') });
  };
  const sources = [item, article].filter((x) => x && typeof x === 'object');

  for (const src of sources) {
    if (Array.isArray(src.heroFindings) && src.heroFindings.length) {
      add('画像を確認', 'bad', _nbTipFromList(src.heroFindings));
    }

    const censorArr = [
      ...(Array.isArray(src.censorFindings) ? src.censorFindings : []),
      ...(Array.isArray(src.censorFlags) ? src.censorFlags : []),
      ...(Array.isArray(src.censorIssues) ? src.censorIssues : []),
    ];
    if (censorArr.length) {
      add('表現を確認', 'bad', _nbTipFromList(censorArr));
    }
    const censorObj = src.jpCensor || src.censor;
    if (censorObj && typeof censorObj === 'object') {
      const cList = censorObj.findings || censorObj.flags || censorObj.issues || [];
      const st = String(censorObj.status || '').toLowerCase();
      if (censorObj.passed === false || censorObj.ok === false || censorObj.flagged === true
        || ['flagged', 'failed', 'fail', 'bad', 'rejected'].includes(st) || (Array.isArray(cList) && cList.length)) {
        add('表現を確認', 'bad', _nbTipFromList(cList) || censorObj.reason || '');
      } else if (['warn', 'warning', 'review'].includes(st)) {
        add('表現に注意', 'run', censorObj.reason || '');
      }
    }
    const cStatus = String(src.censorStatus || '').toLowerCase();
    if (['flagged', 'failed', 'fail', 'bad', 'rejected'].includes(cStatus)) add('表現を確認', 'bad');
    else if (['warn', 'warning', 'review'].includes(cStatus)) add('表現に注意', 'run');

    const claimObj = src.claimCheck || src.factCheck;
    if (claimObj && typeof claimObj === 'object') {
      const fList = claimObj.issues || claimObj.findings || claimObj.flags || [];
      const st = String(claimObj.status || '').toLowerCase();
      if (claimObj.passed === false || claimObj.ok === false
        || ['failed', 'flagged', 'bad', 'escalated', 'needs_review'].includes(st)
        || (Array.isArray(fList) && fList.length)) {
        add('事実関係を確認', 'bad', _nbTipFromList(fList) || claimObj.reason || '');
      } else if (['warn', 'warning'].includes(st)) {
        add('事実関係に注意', 'run', claimObj.reason || '');
      }
    }

    const qArr = [
      ...(Array.isArray(src.qualityFlags) ? src.qualityFlags : []),
      ...(Array.isArray(src.qualityIssues) ? src.qualityIssues : []),
      ...(Array.isArray(src.validationFindings) ? src.validationFindings : []),
      ...(Array.isArray(src.reviewFlags) ? src.reviewFlags : []),
    ];
    if (qArr.length) {
      add('品質を確認', 'run', _nbTipFromList(qArr));
    }
    const qObj = src.quality;
    if (qObj && typeof qObj === 'object') {
      const qList = qObj.flags || qObj.issues || qObj.findings || [];
      const st = String(qObj.status || '').toLowerCase();
      if (qObj.passed === false || qObj.ok === false || ['failed', 'bad', 'rejected'].includes(st)) {
        add('品質を確認', 'bad', _nbTipFromList(qList) || qObj.reason || '');
      } else if (['warn', 'warning', 'low', 'flagged'].includes(st) || (Array.isArray(qList) && qList.length)) {
        add('品質を確認', 'run', _nbTipFromList(qList) || qObj.reason || '');
      }
    }

    if (Array.isArray(src.flags)) {
      for (const fl of src.flags) {
        const raw = typeof fl === 'string' ? fl : String(fl?.type || fl?.code || fl?.label || '');
        const low = raw.toLowerCase();
        const tip = typeof fl === 'object' ? (fl.message || fl.reason || '') : '';
        if (/censor|ng|banned/.test(low)) add('表現を確認', 'bad', tip);
        else if (/hero|image|thumb/.test(low)) add('画像を確認', 'bad', tip);
        else if (/fact|claim/.test(low)) add('事実関係を確認', 'bad', tip);
        else if (/quality|score|length|short|dup/.test(low)) add('品質を確認', 'run', tip);
        else if (/[\u3040-\u30FF\u4E00-\u9FFF]/.test(raw)) add(raw, fl?.severity === 'error' ? 'bad' : 'run', tip);
      }
    }
  }

  return out;
}

function _nbLookup(mapOrObj, key) {
  if (!key || !mapOrObj) return null;
  return mapOrObj instanceof Map ? (mapOrObj.get(key) || null) : (mapOrObj[key] || null);
}

function _nbResolveItems(batch, articlesMap, catsMap) {
  const mergedArticles = new Map();
  if (articlesMap instanceof Map) {
    for (const [k, v] of articlesMap.entries()) mergedArticles.set(k, v);
  } else if (articlesMap && typeof articlesMap === 'object') {
    for (const [k, v] of Object.entries(articlesMap)) mergedArticles.set(k, v);
  }
  if (Array.isArray(batch?.articles)) {
    for (const a of batch.articles) {
      const aid = String(a?.id || a?.articleId || '').trim();
      if (aid) mergedArticles.set(aid, { ...(mergedArticles.get(aid) || {}), ...a });
    }
  } else if (batch?.articles && typeof batch.articles === 'object') {
    for (const [aid, a] of Object.entries(batch.articles)) {
      if (aid && a && typeof a === 'object') mergedArticles.set(aid, { ...(mergedArticles.get(aid) || {}), ...a });
    }
  }

  const rawList = Array.isArray(batch?.angles) && batch.angles.length
    ? [...batch.angles].sort((a, b) => (Number(a?.index) || 0) - (Number(b?.index) || 0))
    : Array.isArray(batch?.articles)
      ? batch.articles.map((a, i) => ({
        index: i,
        articleId: a?.id || a?.articleId || '',
        categoryId: a?.categoryId || '',
        title: a?.title || '',
        status: a?.status === 'failed' || a?.status === 'cancelled' ? a.status : 'done',
        ...a,
      }))
      : [];

  return rawList.map((item, idx) => {
    const articleId = String(item?.articleId || (item?.id && mergedArticles.has(item.id) ? item.id : '')).trim();
    const art = articleId ? (mergedArticles.get(articleId) || null) : null;
    const rawStatus = String(item?.status || (articleId ? 'done' : 'pending')).trim();
    const catId = item?.categoryId || art?.categoryId || '';
    const categoryName = _nbLookup(catsMap, catId) || String(item?.categoryName || art?.categoryName || '').trim();
    const title = String(art?.title || item?.title || item?.angle || '').trim() || `記事 ${idx + 1}`;
    const heroUrl = _nbSafeUrl(item?.heroUrl || art?.heroUrl || item?.heroImageUrl || art?.heroImageUrl || item?.thumbnailUrl || art?.thumbnailUrl);
    const wikiUrl = _nbSafeUrl(art?.wikiUrl || item?.wikiUrl);
    const charCount = Number(art?.charCount ?? item?.charCount) || 0;
    const costYen = Number(item?.costYen ?? art?.costYen) || 0;
    const error = String(item?.error || '').trim();
    const flags = _nbFlags(item, art);
    const exportable = Boolean(articleId) && !_NB_NON_EXPORT_STATUSES.has(rawStatus);
    return {
      index: Number.isFinite(Number(item?.index)) ? Number(item.index) : idx,
      articleId,
      title,
      categoryName,
      status: rawStatus,
      heroUrl,
      wikiUrl,
      charCount,
      costYen,
      error,
      flags,
      exportable,
    };
  });
}

function _nbFileNameFromHeader(disposition, batchId) {
  const fallback = `note-batch-${String(batchId || 'export').replace(/[^a-zA-Z0-9_-]/g, '_')}.xml`;
  const cd = String(disposition || '');
  const utf8 = cd.match(/filename\*\s*=\s*UTF-8''([^;]+)/i);
  if (utf8) {
    try {
      const decoded = decodeURIComponent(utf8[1].trim()).replace(/[/\\]/g, '_');
      if (decoded) return decoded;
    } catch { /* fall through */ }
  }
  const plain = cd.match(/filename\s*=\s*"?([^";]+)"?/i);
  if (plain) {
    const cleaned = plain[1].trim().replace(/[/\\]/g, '_');
    if (cleaned) return cleaned;
  }
  return fallback;
}

function _nbDroppedSet(batchId) {
  if (!_nbDropped.has(batchId)) _nbDropped.set(batchId, new Set());
  return _nbDropped.get(batchId);
}

function _nbProgressBar(done, total, tone) {
  const pct = total > 0 ? Math.min(100, Math.max(0, Math.round((done / total) * 100))) : 0;
  return `<div class="nb-progress" role="progressbar" aria-valuenow="${pct}" aria-valuemin="0" aria-valuemax="100">
    <i class="is-${esc(tone)}" style="width:${pct}%"></i>
  </div>`;
}

function _nbBatchCard(b, catsMap, now) {
  const id = _nbBatchId(b);
  const title = _nbBatchTitle(b, catsMap);
  const customName = String(b?.name || b?.title || '').trim();
  const catSub = customName ? _nbFormatNames(_nbCategoryNames(b, catsMap)) : '';
  const st = _nbStatusMeta(b?.status);
  const tone = st?.tone || 'off';
  const active = _nbIsActive(b?.status);
  const counts = _nbCounts(b);
  const created = _nbDate(b?.createdAt, now);
  const budgetCap = Number(b?.budget?.batchCapYen) || 0;
  const spent = Number(b?.budget?.spentYen) || 0;
  const budgetText = budgetCap > 0 ? `${_nbYen(spent)} / ${_nbYen(budgetCap)}` : (spent > 0 ? _nbYen(spent) : '');
  const exported = Boolean(b?.export?.lastExportedAt || (Number(b?.export?.articleCount) || 0) > 0);
  const stopText = _nbStopReasonText(b?.stopReason);

  const metaParts = [];
  if (created) metaParts.push(created);
  if (counts.total > 0) metaParts.push(`${counts.done}/${counts.total}件 下書き済み`);
  else if (counts.done > 0) metaParts.push(`${counts.done}件 下書き済み`);
  if (counts.failed > 0) metaParts.push(`失敗 ${counts.failed}件`);
  if (budgetText) metaParts.push(budgetText);

  const pillCls = tone === 'warn' ? 'is-run' : `is-${tone}`;

  return `<article class="nb-card${active ? ' is-active' : ''}">
    <div class="nb-card-top">
      <div class="nb-card-title-wrap">
        <div class="nb-card-title">${esc(title)}</div>
        ${catSub ? `<div class="nb-card-sub">${esc(catSub)}</div>` : ''}
      </div>
      <div class="nb-card-badges">
        ${exported ? '<span class="ws-tag is-ok">書き出し済み</span>' : ''}
        ${st ? `<span class="ws-tag ${pillCls}">${esc(st.label)}</span>` : ''}
      </div>
    </div>
    ${counts.total > 0 ? _nbProgressBar(counts.done, counts.total, tone) : ''}
    ${metaParts.length ? `<div class="nb-card-meta">${metaParts.map(esc).join(' · ')}</div>` : ''}
    ${stopText && !active ? `<div class="nb-card-note">${esc(stopText)}</div>` : ''}
    <div class="nb-card-acts">
      <button type="button" class="ws-btn is-pri" data-batch-id="${esc(id)}" onclick="openNoteBatch(this.dataset.batchId)">開く</button>
      ${active ? `<button type="button" class="ws-more is-danger" data-batch-id="${esc(id)}" onclick="cancelNoteBatch(this.dataset.batchId, this)">中止</button>` : ''}
    </div>
  </article>`;
}

function _nbRenderList(batches, catsMap, now = Date.now()) {
  const list = Array.isArray(batches) ? batches : [];
  if (!list.length) {
    return '<div class="bud-empty">まだバッチはありません。実行されたバッチがここに並びます。</div>';
  }
  const activeCount = list.filter((b) => _nbIsActive(b?.status)).length;
  const doneCount = list.filter((b) => b?.status === 'completed').length;
  const issueCount = list.filter((b) => ['failed', 'partial', 'stopped_budget'].includes(b?.status)).length;
  const draftedTotal = list.reduce((sum, b) => sum + _nbCounts(b).done, 0);

  const leadDot = activeCount ? 'is-run' : issueCount ? 'is-warn' : 'is-ok';
  const leadParts = [];
  if (activeCount) leadParts.push(`実行中 ${activeCount}件`);
  if (doneCount) leadParts.push(`完了 ${doneCount}件`);
  if (issueCount) leadParts.push(`停止・失敗 ${issueCount}件`);
  if (!leadParts.length) leadParts.push(`直近 ${list.length}件`);

  const summary = `<div class="nb-summary-card">
    <div class="nb-summary-lead"><span class="dg-dot ${leadDot}" aria-hidden="true"></span><b>${esc(leadParts.join(' · '))}</b></div>
    <div class="nb-summary-sub">全 ${list.length}件のバッチ · 下書き合計 ${draftedTotal}件</div>
  </div>`;

  return `${summary}<div class="nb-list">${list.map((b) => _nbBatchCard(b, catsMap, now)).join('')}</div>`;
}

function _nbArticleRow(it, kept) {
  const rowCls = it.exportable ? (kept ? ' is-sel' : ' is-drop') : ' is-pending';
  const checkHtml = it.exportable
    ? `<input type="checkbox" class="held-check nb-check" aria-label="${esc(it.title)}を書き出しに含める" data-article-id="${esc(it.articleId)}" ${kept ? 'checked' : ''} onchange="toggleNoteBatchArticle(this.dataset.articleId, this.checked)">`
    : '<span class="held-check nb-check-slot" aria-hidden="true"></span>';
  const thumbHtml = it.heroUrl
    ? `<img class="held-thumb nb-thumb" src="${esc(it.heroUrl)}" alt="" loading="lazy">`
    : '';
  const titleHtml = it.wikiUrl
    ? `<a class="held-title nb-art-title" href="${esc(it.wikiUrl)}" target="_blank" rel="noopener">${esc(it.title)}</a>`
    : `<div class="held-title nb-art-title">${esc(it.title)}</div>`;
  const metaParts = [
    it.categoryName,
    it.charCount ? `${it.charCount.toLocaleString('ja-JP')}字` : '',
    it.costYen > 0 ? _nbYen(it.costYen) : '',
  ].filter(Boolean);

  const tags = [];
  if (!it.exportable) {
    const ist = _NB_ITEM_STATUS[it.status];
    if (ist) {
      const cls = ist.tone === 'warn' ? 'is-run' : `is-${ist.tone}`;
      tags.push(`<span class="ws-tag ${cls}">${esc(ist.label)}</span>`);
    }
  } else if (!kept) {
    tags.push('<span class="ws-tag">除外</span>');
  }
  for (const f of it.flags) {
    const cls = f.tone === 'bad' ? 'is-bad' : f.tone === 'run' ? 'is-run' : '';
    const tipAttr = f.tip ? ` title="${esc(f.tip)}"` : '';
    tags.push(`<span class="ws-tag ${cls}"${tipAttr}>${esc(f.label)}</span>`);
  }

  return `<div class="held-row nb-art-row${rowCls}">
    ${checkHtml}
    ${thumbHtml}
    <div class="held-main">
      ${titleHtml}
      ${metaParts.length ? `<div class="held-meta">${metaParts.map(esc).join(' · ')}</div>` : ''}
      ${tags.length ? `<div class="held-flags">${tags.join('')}</div>` : ''}
      ${it.error ? `<div class="nb-art-err">${esc(it.error)}</div>` : ''}
    </div>
  </div>`;
}

function _nbRenderDetail(batch, articlesMap, catsMap, droppedSet, now = Date.now(), exporting = false) {
  if (!batch || typeof batch !== 'object') {
    return '<div class="bud-empty">バッチが見つかりませんでした。</div>';
  }
  const id = _nbBatchId(batch);
  const title = _nbBatchTitle(batch, catsMap);
  const customName = String(batch?.name || batch?.title || '').trim();
  const catSub = customName ? _nbFormatNames(_nbCategoryNames(batch, catsMap)) : '';
  const st = _nbStatusMeta(batch.status);
  const tone = st?.tone || 'off';
  const pillCls = tone === 'warn' ? 'is-run' : `is-${tone}`;
  const active = _nbIsActive(batch.status);
  const counts = _nbCounts(batch);
  const created = _nbDate(batch.createdAt, now);
  const budgetCap = Number(batch?.budget?.batchCapYen) || 0;
  const spent = Number(batch?.budget?.spentYen) || 0;
  const delivery = _NB_DELIVERY_LABEL[batch?.input?.delivery] || '';
  const exportedAt = _nbDate(batch?.export?.lastExportedAt, now);
  const exportedCount = Number(batch?.export?.articleCount) || 0;
  const stopText = _nbStopReasonText(batch.stopReason);

  const items = _nbResolveItems(batch, articlesMap, catsMap);
  const dropped = droppedSet instanceof Set ? droppedSet : new Set();
  const exportable = items.filter((it) => it.exportable);
  const keptCount = exportable.filter((it) => !dropped.has(it.articleId)).length;
  const droppedCount = exportable.length - keptCount;
  const flaggedCount = items.filter((it) => it.flags.length > 0).length;

  const progressParts = [];
  if (counts.total > 0) progressParts.push(`${counts.done}/${counts.total}件 下書き済み`);
  else progressParts.push(`${counts.done}件 下書き済み`);
  if (counts.running > 0) progressParts.push(`作成中 ${counts.running}件`);
  if (counts.failed > 0) progressParts.push(`失敗 ${counts.failed}件`);

  const factParts = [];
  if (created) factParts.push(`作成 ${created}`);
  if (budgetCap > 0) factParts.push(`予算 ${_nbYen(spent)} / ${_nbYen(budgetCap)}`);
  else if (spent > 0) factParts.push(`費用 ${_nbYen(spent)}`);
  if (delivery) factParts.push(delivery);
  if (exportedAt) factParts.push(`最終書き出し ${exportedAt}${exportedCount ? `（${exportedCount}件）` : ''}`);

  const stopNotice = stopText && !active
    ? `<div class="bud-notice${tone === 'bad' ? ' is-bad' : tone === 'warn' ? ' is-warn' : ''}">${esc(stopText)}</div>`
    : '';

  const headCard = `<section class="nb-detail-hd">
    <div class="nb-card-top">
      <div class="nb-card-title-wrap">
        <div class="nb-detail-title">${esc(title)}</div>
        ${catSub ? `<div class="nb-card-sub">${esc(catSub)}</div>` : ''}
      </div>
      ${st ? `<span class="ws-tag ${pillCls}">${esc(st.label)}</span>` : ''}
    </div>
    <div class="nb-detail-progress">${esc(progressParts.join(' · '))}</div>
    ${counts.total > 0 ? _nbProgressBar(counts.done, counts.total, tone) : ''}
    ${factParts.length ? `<div class="nb-card-meta">${factParts.map(esc).join(' · ')}</div>` : ''}
    ${stopNotice}
    ${active ? `<div class="nb-detail-acts">
      <button type="button" class="ws-btn is-danger" data-batch-id="${esc(id)}" onclick="cancelNoteBatch(this.dataset.batchId, this)">バッチを中止</button>
    </div>` : ''}
  </section>`;

  const summary = items.length ? `<div class="held-summary nb-art-summary">
    <span>全${items.length}件${exportable.length ? ` · 書き出し対象 ${keptCount}/${exportable.length}件` : ''}${flaggedCount ? ` · ${flaggedCount}件に要確認` : ''}</span>
    ${exportable.length ? `<button type="button" class="held-link" onclick="toggleAllNoteBatchArticles()">${keptCount === exportable.length ? 'すべて外す' : 'すべて選択'}</button>` : ''}
  </div>` : '';

  const emptyMsg = active
    ? '構成を作成しています。しばらくすると記事一覧が表示されます。'
    : 'このバッチに記事はありません。';

  const listHtml = items.length
    ? `<div class="held-list nb-art-list">${items.map((it) => _nbArticleRow(it, it.exportable && !dropped.has(it.articleId))).join('')}</div>`
    : `<div class="bud-empty">${emptyMsg}</div>`;

  const barText = !exportable.length
    ? '書き出し可能な記事がまだありません'
    : droppedCount > 0
      ? `${keptCount}/${exportable.length}件を選択中（${droppedCount}件除外）`
      : `${keptCount}件を選択中`;

  const exportBar = `<div class="held-bar nb-bar">
    <span>${esc(barText)}</span>
    <button type="button" class="ws-btn is-pri" data-batch-id="${esc(id)}" ${keptCount && !exporting ? '' : 'disabled'} onclick="exportNoteBatchWxr(this.dataset.batchId, this)">${exporting ? '書き出し中…' : 'WXR書き出し'}</button>
  </div>`;

  return `<div class="nb-nav">
    <button type="button" class="ws-more nb-back" onclick="closeNoteBatch()">‹ バッチ一覧に戻る</button>
  </div>
  ${headCard}
  ${summary}
  ${listHtml}
  ${items.length ? exportBar : ''}`;
}

/* ── Launch form & R2.1 spend guard (R3.2) ──────────────── */

function _nbJstDateKey(ms = Date.now()) {
  const n = Number(ms);
  if (!Number.isFinite(n)) return '';
  return new Date(n + 9 * 3600_000).toISOString().slice(0, 10);
}

function _nbPickNum(objs, keys, minVal = 0) {
  for (const obj of objs) {
    if (!obj || typeof obj !== 'object') continue;
    for (const k of keys) {
      const v = obj[k];
      if (v === null || v === undefined || v === '' || typeof v === 'boolean') continue;
      const n = Number(v);
      if (Number.isFinite(n) && n >= minVal) return n;
    }
  }
  return null;
}

function _nbResolveSpendGuard(raw, batches = [], now = Date.now()) {
  const r = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  const capObjs = [
    r.spendGuard,
    r.spendCap,
    r.spend,
    r.caps,
    r.budget,
    r.config?.note?.spendCap,
    r.config?.spendCap,
    r.config,
    r,
  ];
  const dailyObjs = [
    r.daily,
    r.dailySpend,
    r.spendGuard?.daily,
    r.spend?.daily,
    r.spendCap?.daily,
    r.today,
    r.ledger,
    r.spendGuard,
    r.spend,
    r,
  ];

  const dailyCapYen = _nbPickNum(capObjs, ['dailyCapYen', 'dailyCap', 'dailyLimitYen'], 1)
    ?? _NB_DEFAULT_SPEND_CAP.dailyCapYen;
  const maxBatchCapYen = _nbPickNum(capObjs, ['maxBatchCapYen', 'maxBatchCap', 'batchMaxYen'], 1)
    ?? _NB_DEFAULT_SPEND_CAP.maxBatchCapYen;
  const rawDefaultBatchCap = _nbPickNum(capObjs, ['defaultBatchCapYen', 'defaultBatchCap', 'batchCapYen'], 1)
    ?? _NB_DEFAULT_SPEND_CAP.defaultBatchCapYen;
  const defaultBatchCapYen = Math.min(rawDefaultBatchCap, maxBatchCapYen);
  const estimatedArticleCostYen = _nbPickNum(capObjs, ['estimatedArticleCostYen', 'articleCostYen', 'unitCostYen'], 1)
    ?? _NB_DEFAULT_SPEND_CAP.estimatedArticleCostYen;

  let dailySpentYen = _nbPickNum(dailyObjs, ['dailySpentYen', 'todaySpentYen', 'spentTodayYen'], 0);
  if (dailySpentYen === null) {
    dailySpentYen = _nbPickNum(
      [r.daily, r.dailySpend, r.spendGuard?.daily, r.spend?.daily, r.today, r.ledger, r.spendGuard, r.spend],
      ['spentYen', 'spent'],
      0
    );
  }
  let dailySource = 'server';
  if (dailySpentYen === null) {
    dailySource = 'batches';
    const todayKey = _nbJstDateKey(now);
    const list = Array.isArray(batches) ? batches : [];
    dailySpentYen = list.reduce((sum, b) => {
      const ms = _nbMs(b?.createdAt);
      if (!Number.isFinite(ms) || _nbJstDateKey(ms) !== todayKey) return sum;
      return sum + Math.max(0, Number(b?.budget?.spentYen) || 0);
    }, 0);
  }

  const explicitRemaining = _nbPickNum(dailyObjs, ['dailyRemainingYen', 'remainingDailyYen', 'remainingYen'], 0);
  const dailyRemainingYen = explicitRemaining !== null
    ? Math.min(dailyCapYen, Math.max(0, explicitRemaining))
    : Math.max(0, dailyCapYen - dailySpentYen);
  const effectiveMaxBatchCapYen = Math.min(maxBatchCapYen, dailyRemainingYen);

  return {
    dailyCapYen: Math.round(dailyCapYen),
    defaultBatchCapYen: Math.round(defaultBatchCapYen),
    maxBatchCapYen: Math.round(maxBatchCapYen),
    estimatedArticleCostYen: Math.round(estimatedArticleCostYen),
    dailySpentYen: Math.round(dailySpentYen),
    dailyRemainingYen: Math.round(dailyRemainingYen),
    effectiveMaxBatchCapYen: Math.round(effectiveMaxBatchCapYen),
    dailySource,
  };
}

function _nbParseUrls(text) {
  const lines = String(text || '').split(/[\r\n]+/).map((s) => s.trim()).filter(Boolean);
  const seen = new Set();
  const urls = [];
  const invalid = [];
  let duplicateCount = 0;

  for (const line of lines) {
    if (!/^https?:\/\//i.test(line)) {
      invalid.push(line);
      continue;
    }
    let parsed = null;
    try { parsed = new URL(line); } catch { parsed = null; }
    if (!parsed || (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') || !parsed.hostname) {
      invalid.push(line);
      continue;
    }
    if (seen.has(line)) {
      duplicateCount += 1;
      continue;
    }
    seen.add(line);
    urls.push(line);
  }

  return { urls, invalid, duplicateCount };
}

function _nbPickableCategories(categoryList) {
  const list = Array.isArray(categoryList) ? categoryList : [];
  const clean = list
    .filter((c) => c && typeof c === 'object' && String(c.id || '').trim() && String(c.name || '').trim())
    .filter((c) => !['blocked', 'suggested'].includes(String(c.status || '').trim()));
  const rank = (c) => (c.status === 'active' ? 0 : c.status === 'paused' ? 1 : 2);
  return clean
    .map((c, idx) => ({ c, idx }))
    .sort((a, b) => rank(a.c) - rank(b.c) || a.idx - b.idx)
    .map((x) => x.c);
}

function _nbValidateForm(form, guard, categoryList = []) {
  const f = form && typeof form === 'object' ? form : _nbDefaultFormState(guard);
  const g = guard && typeof guard === 'object' ? guard : _nbResolveSpendGuard(null);
  const mode = f.mode === 'urls' ? 'urls' : 'categories';
  const errors = [];
  const warnings = [];
  let overCap = false;

  const pickable = _nbPickableCategories(categoryList);
  const pickableIds = new Set(pickable.map((c) => String(c.id)));
  const rawCatIds = Array.isArray(f.categoryIds) ? f.categoryIds : [];
  const categoryIds = [...new Set(rawCatIds.map((id) => String(id || '').trim()).filter(Boolean))]
    .filter((id) => !pickableIds.size || pickableIds.has(id));

  const parsedUrls = _nbParseUrls(f.urlsText);
  let itemCount = 0;

  if (mode === 'categories') {
    if (!categoryIds.length) {
      errors.push('マガジンを1つ以上選んでください。');
    }
    const rawCount = f.count === '' || f.count === null || f.count === undefined ? NaN : Number(f.count);
    if (!Number.isInteger(rawCount) || rawCount < _NB_MIN_COUNT || rawCount > _NB_MAX_COUNT) {
      errors.push(`記事数は${_NB_MIN_COUNT}〜${_NB_MAX_COUNT}の整数で入力してください。`);
    } else {
      itemCount = rawCount;
    }
  } else {
    if (parsedUrls.invalid.length > 0) {
      errors.push(`形式が正しくないURLが${parsedUrls.invalid.length}件あります（http:// または https:// で始まるURLを1行ずつ入力してください）。`);
    }
    if (!parsedUrls.urls.length) {
      errors.push('参考URLを1件以上入力してください。');
    } else if (parsedUrls.urls.length > _NB_MAX_COUNT) {
      errors.push(`URLは最大${_NB_MAX_COUNT}件までです（現在${parsedUrls.urls.length}件）。`);
    }
    itemCount = parsedUrls.urls.length;
  }

  const rawBudget = f.budgetYen === '' || f.budgetYen === null || f.budgetYen === undefined ? NaN : Number(f.budgetYen);
  const budgetYen = Number.isFinite(rawBudget) ? Math.round(rawBudget) : NaN;
  const estimatedCostYen = itemCount * g.estimatedArticleCostYen;
  let budgetHasError = false;

  if (g.dailySpentYen >= g.dailyCapYen || g.dailyRemainingYen <= 0) {
    overCap = true;
    budgetHasError = true;
    errors.push(`今日の予算上限（${_nbYen(g.dailyCapYen)}）に達しているため、新しいバッチは開始できません。`);
  } else if (g.dailyRemainingYen < g.estimatedArticleCostYen) {
    overCap = true;
    budgetHasError = true;
    errors.push(`今日の残り予算（${_nbYen(g.dailyRemainingYen)}）が1記事の目安（${_nbYen(g.estimatedArticleCostYen)}）を下回っているため、開始できません。`);
  }

  if (!Number.isFinite(budgetYen) || budgetYen <= 0) {
    budgetHasError = true;
    errors.push('予算上限は1円以上で入力してください。');
  } else {
    if (budgetYen > g.maxBatchCapYen) {
      overCap = true;
      budgetHasError = true;
      errors.push(`1バッチの予算上限（${_nbYen(g.maxBatchCapYen)}）を超えています。`);
    }
    if (g.dailyRemainingYen > 0 && budgetYen > g.dailyRemainingYen) {
      overCap = true;
      budgetHasError = true;
      errors.push(`今日の残り予算（${_nbYen(g.dailyRemainingYen)}）を超えています。予算上限を下げてください。`);
    }
    if (budgetYen < g.estimatedArticleCostYen) {
      budgetHasError = true;
      errors.push(`予算上限は1記事の目安（${_nbYen(g.estimatedArticleCostYen)}）以上にしてください。`);
    }
  }

  if (!budgetHasError && itemCount > 0 && estimatedCostYen > budgetYen) {
    warnings.push(`見込み費用（約${_nbYen(estimatedCostYen)}）が予算上限（${_nbYen(budgetYen)}）を超えています。上限に達した時点で自動停止します。`);
  }

  const rawConc = Number(f.concurrency);
  const concurrency = Number.isInteger(rawConc) && rawConc >= 1 && rawConc <= 4 ? rawConc : 2;
  const delivery = f.delivery === 'auto' ? 'auto' : 'hold';

  const valid = errors.length === 0;
  let payload = null;
  if (valid) {
    payload = mode === 'categories'
      ? { mode: 'categories', categoryIds, count: itemCount, budgetYen, concurrency, delivery }
      : { mode: 'urls', urls: parsedUrls.urls, count: itemCount, budgetYen, concurrency, delivery };
  }

  return {
    valid,
    overCap,
    itemCount,
    estimatedCostYen,
    budgetYen: Number.isFinite(budgetYen) ? budgetYen : 0,
    parsedUrls,
    errors,
    warnings,
    payload,
  };
}

function _nbCapTone(guard) {
  if (guard.dailyRemainingYen <= 0 || guard.dailyRemainingYen < guard.estimatedArticleCostYen) return 'bad';
  if (guard.dailyCapYen > 0 && guard.dailySpentYen / guard.dailyCapYen >= 0.75) return 'warn';
  return 'ok';
}

function _nbRenderCapBox(guard) {
  const tone = _nbCapTone(guard);
  const dotCls = tone === 'bad' ? 'is-bad' : tone === 'warn' ? 'is-warn' : 'is-ok';
  return `<div class="nb-cap-box" id="nb-cap-wrap">
    <div class="nb-cap-top">
      <div class="nb-cap-lead"><span class="dg-dot ${dotCls}" aria-hidden="true"></span><b>今日の利用 ${_nbYen(guard.dailySpentYen)} / ${_nbYen(guard.dailyCapYen)}</b></div>
      <div class="nb-cap-rem${tone === 'bad' ? ' is-bad' : ''}">残り ${_nbYen(guard.dailyRemainingYen)}</div>
    </div>
    ${_nbProgressBar(guard.dailySpentYen, guard.dailyCapYen, tone)}
    <div class="nb-cap-sub">1バッチ上限 ${_nbYen(guard.maxBatchCapYen)} · 標準 ${_nbYen(guard.defaultBatchCapYen)} · 1記事目安 ${_nbYen(guard.estimatedArticleCostYen)}</div>
  </div>`;
}

function _nbLaunchUrlsMetaText(parsed) {
  const parts = [];
  if (parsed.urls.length) parts.push(`有効なURL ${parsed.urls.length}件`);
  else parts.push('http:// または https:// で始まるURLを1行ずつ貼り付け');
  if (parsed.duplicateCount > 0) parts.push(`重複 ${parsed.duplicateCount}件を除外`);
  if (parsed.invalid.length > 0) parts.push(`形式エラー ${parsed.invalid.length}件`);
  return parts.join(' · ');
}

function _nbLaunchEstimateText(v, guard) {
  const maxAllowed = guard.effectiveMaxBatchCapYen > 0 ? guard.effectiveMaxBatchCapYen : guard.maxBatchCapYen;
  const parts = [];
  if (v.itemCount > 0) {
    parts.push(`見込み 約${_nbYen(v.estimatedCostYen)}（${v.itemCount}件 × ${_nbYen(guard.estimatedArticleCostYen)}）`);
  }
  parts.push(`指定可能な上限 ${_nbYen(maxAllowed)}`);
  return parts.join(' · ');
}

function _nbRenderLaunchNotices(v, submitError = '') {
  const out = [];
  if (submitError) {
    out.push(`<div class="bud-notice is-bad">${esc(submitError)}</div>`);
  }
  for (const msg of v.errors) {
    out.push(`<div class="bud-notice is-bad">${esc(msg)}</div>`);
  }
  for (const msg of v.warnings) {
    out.push(`<div class="bud-notice is-warn">${esc(msg)}</div>`);
  }
  return out.join('');
}

function _nbRenderLaunchForm(form, categoryList, guard) {
  const g = guard && typeof guard === 'object' ? guard : _nbResolveSpendGuard(null);
  const f = form && typeof form === 'object' ? form : _nbDefaultFormState(g);
  const cats = _nbPickableCategories(categoryList);
  const v = _nbValidateForm(f, g, cats);
  const isCats = f.mode !== 'urls';
  const selSet = new Set(Array.isArray(f.categoryIds) ? f.categoryIds : []);
  const selectedCount = cats.filter((c) => selSet.has(c.id)).length;
  const maxAllowed = g.effectiveMaxBatchCapYen > 0 ? g.effectiveMaxBatchCapYen : g.maxBatchCapYen;
  const deliveryLabel = _NB_DELIVERY_LABEL[f.delivery] || _NB_DELIVERY_LABEL.hold;

  const modeBody = isCats
    ? `<div class="nb-field">
        <div class="nb-field-hd">
          <span class="nb-field-lbl">マガジン</span>
          <div class="nb-field-act">
            <span class="nb-field-count">${selectedCount}件選択中</span>
            ${cats.length > 1 ? `<button type="button" class="held-link" onclick="toggleAllNoteBatchCategories()">${selectedCount === cats.length ? '選択を外す' : 'すべて選択'}</button>` : ''}
          </div>
        </div>
        ${cats.length
          ? `<div class="nb-cat-chips">${cats.map((c) => {
              const checked = selSet.has(c.id);
              return `<label class="nb-cat-chip${checked ? ' is-sel' : ''}">
                <input type="checkbox" value="${esc(c.id)}" ${checked ? 'checked' : ''} onchange="toggleNoteBatchCategory(this.value, this.checked)">
                <span>${esc(c.name)}</span>${c.status === 'paused' ? '<em>停止中</em>' : ''}
              </label>`;
            }).join('')}</div>`
          : '<div class="nb-field-hint">選べるマガジンがありません。先に「マガジン」画面で確認してください。</div>'}
      </div>
      <div class="nb-field">
        <label class="nb-field-lbl" for="nb-count">記事数</label>
        <div class="nb-inline-row">
          <span class="bud-input">
            <input id="nb-count" class="ws-input nb-num-input" type="number" inputmode="numeric" min="${_NB_MIN_COUNT}" max="${_NB_MAX_COUNT}" step="1" value="${esc(String(f.count ?? ''))}" oninput="updateNoteBatchField('count', this.value)">
            <em>件</em>
          </span>
          <div class="nb-presets">${_NB_COUNT_PRESETS.map((n) => `<button type="button" class="nb-preset${Number(f.count) === n ? ' is-sel' : ''}" onclick="setNoteBatchCount(${n})">${n}件</button>`).join('')}</div>
        </div>
      </div>`
    : `<div class="nb-field">
        <label class="nb-field-lbl" for="nb-urls">参考URL（1行に1件・最大${_NB_MAX_COUNT}件）</label>
        <textarea id="nb-urls" class="ws-input nb-urls-input" rows="5" placeholder="https://example.com/article-1&#10;https://example.com/article-2" oninput="updateNoteBatchField('urlsText', this.value)">${esc(f.urlsText || '')}</textarea>
        <div id="nb-launch-urls-meta" class="nb-field-hint${v.parsedUrls.invalid.length ? ' is-bad' : ''}">${esc(_nbLaunchUrlsMetaText(v.parsedUrls))}</div>
      </div>`;

  return `<form class="nb-launch-card" id="nb-launch-form" onsubmit="submitNoteBatch(event)" novalidate>
    <div class="nb-launch-hd">
      <div class="nb-detail-title">新しいバッチ</div>
      <button type="button" class="ws-more" onclick="closeNoteBatchForm()">閉じる</button>
    </div>
    ${_nbRenderCapBox(g)}
    <div class="cp-toggle nb-mode-tabs" role="tablist" aria-label="作成方法">
      <button type="button" role="tab" aria-selected="${isCats ? 'true' : 'false'}" class="${isCats ? 'on' : ''}" onclick="setNoteBatchMode('categories')">マガジンから選ぶ</button>
      <button type="button" role="tab" aria-selected="${!isCats ? 'true' : 'false'}" class="${!isCats ? 'on' : ''}" onclick="setNoteBatchMode('urls')">URLを貼る</button>
    </div>
    ${modeBody}
    <div class="nb-field">
      <label class="nb-field-lbl" for="nb-budget">このバッチの予算上限</label>
      <div class="nb-inline-row">
        <span class="bud-input">
          <input id="nb-budget" class="ws-input nb-num-input" type="number" inputmode="numeric" min="1" max="${maxAllowed}" step="50" value="${esc(String(f.budgetYen ?? ''))}" oninput="updateNoteBatchField('budgetYen', this.value)">
          <em>円</em>
        </span>
        <div id="nb-launch-estimate" class="nb-field-hint">${esc(_nbLaunchEstimateText(v, g))}</div>
      </div>
    </div>
    <details class="nb-adv" id="nb-launch-adv">
      <summary>詳細設定（${esc(deliveryLabel)} · 同時実行 ${Number(f.concurrency) || 2}）</summary>
      <div class="nb-adv-body">
        <div class="nb-adv-row">
          <span class="nb-field-lbl">完了後の扱い</span>
          <div class="cp-toggle nb-sub-toggle">
            <button type="button" class="${f.delivery !== 'auto' ? 'on' : ''}" onclick="setNoteBatchDelivery('hold')">下書きで止める</button>
            <button type="button" class="${f.delivery === 'auto' ? 'on' : ''}" onclick="setNoteBatchDelivery('auto')">自動公開</button>
          </div>
        </div>
        <div class="nb-adv-row">
          <span class="nb-field-lbl">同時実行数</span>
          <div class="cp-toggle nb-sub-toggle">${_NB_CONCURRENCY_OPTIONS.map((n) => `<button type="button" class="${(Number(f.concurrency) || 2) === n ? 'on' : ''}" onclick="setNoteBatchConcurrency(${n})">${n}</button>`).join('')}</div>
        </div>
      </div>
    </details>
    <div id="nb-launch-notices" class="nb-launch-notices">${_nbRenderLaunchNotices(v, f.submitError)}</div>
    <div class="nb-launch-foot">
      <button type="submit" id="nb-launch-submit" class="ws-btn is-pri"${v.valid && !f.submitting ? '' : ' disabled'}>${f.submitting ? '作成中…' : 'バッチを開始'}</button>
      <button type="button" class="ws-more" onclick="closeNoteBatchForm()">キャンセル</button>
    </div>
  </form>`;
}

function _nbLaunchError(err) {
  const status = Number(err?.status) || 0;
  const msg = String(err?.message || err || '').trim();
  if (status === 429 || /daily.*cap|daily.*limit|spend.*cap/i.test(msg)) {
    return '今日の予算上限に達しているため作成できませんでした。';
  }
  if (status === 400 && /budget|cap/i.test(msg)) {
    return '予算上限が許容範囲を超えています。上限を見直してください。';
  }
  if (/url.*not.*support|unsupported.*mode|mode.*urls/i.test(msg)) {
    return 'URL指定のバッチ作成は現在のサーバーでは未対応です。';
  }
  return msg || 'バッチを作成できませんでした。';
}

/* ── API & lifecycle ────────────────────────────────────── */

async function _nbFetch(path, opts = {}) {
  const res = await fetch(apiUrl(path), {
    ...opts,
    headers: { ..._authHeaders(), ...(opts.body ? { 'Content-Type': 'application/json' } : {}) },
  });
  if (res.status === 401) { _handleUnauthorized(); throw new Error('ログインが必要です'); }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.error || `HTTP ${res.status}`);
    err.status = res.status;
    err.data = data;
    throw err;
  }
  return data;
}

function _nbStopPoll() {
  if (_nbPollTimer) { clearTimeout(_nbPollTimer); _nbPollTimer = null; }
}

function _nbPageVisible() {
  const page = document.getElementById('page-note-batches');
  return Boolean(page?.classList.contains('active')) && !document.hidden;
}

function _nbSchedulePoll() {
  _nbStopPoll();
  if (!_nbPageVisible()) return;
  const needPoll = _nbOpenId
    ? _nbIsActive(_nbOpenBatch?.status)
    : _nbBatches.some((b) => _nbIsActive(b?.status));
  if (!needPoll) return;
  _nbPollTimer = setTimeout(() => {
    if (!_nbPageVisible()) { _nbStopPoll(); return; }
    if (_nbOpenId) _refreshNoteBatch(_nbOpenId, { quiet: true });
    else _loadNoteBatches({ quiet: true });
  }, _NB_POLL_MS);
}

function _nbCurrentGuard() {
  return _nbResolveSpendGuard(_nbSpendRaw, _nbBatches, Date.now());
}

function _nbPaintLaunchWrap(preserveAdvOpen = false) {
  const wrap = document.getElementById('nb-launch-wrap');
  if (!wrap) { _paintNoteBatches(); return; }
  const wasOpen = preserveAdvOpen && Boolean(document.getElementById('nb-launch-adv')?.open);
  wrap.innerHTML = _nbFormOpen ? _nbRenderLaunchForm(_nbForm, _nbCategoryList, _nbCurrentGuard()) : '';
  if (wasOpen) {
    const adv = document.getElementById('nb-launch-adv');
    if (adv) adv.open = true;
  }
}

function _nbSyncLaunchFeedback() {
  if (!_nbFormOpen) return;
  const g = _nbCurrentGuard();
  const v = _nbValidateForm(_nbForm, g, _nbCategoryList);
  const est = document.getElementById('nb-launch-estimate');
  if (est) est.textContent = _nbLaunchEstimateText(v, g);
  const urlsMeta = document.getElementById('nb-launch-urls-meta');
  if (urlsMeta) {
    urlsMeta.textContent = _nbLaunchUrlsMetaText(v.parsedUrls);
    urlsMeta.classList.toggle('is-bad', v.parsedUrls.invalid.length > 0);
  }
  const notices = document.getElementById('nb-launch-notices');
  if (notices) notices.innerHTML = _nbRenderLaunchNotices(v, _nbForm.submitError);
  const btn = document.getElementById('nb-launch-submit');
  if (btn) {
    btn.disabled = !v.valid || _nbForm.submitting;
    btn.textContent = _nbForm.submitting ? '作成中…' : 'バッチを開始';
  }
}

function _paintNoteBatches(opts = {}) {
  const el = document.getElementById('note-batches-body');
  if (!el) return;
  if (_nbOpenId && _nbOpenBatch) {
    el.innerHTML = _nbRenderDetail(_nbOpenBatch, _nbArticles, _nbCats, _nbDroppedSet(_nbOpenId), Date.now(), _nbExporting);
    return;
  }
  const listWrap = opts.preserveForm ? document.getElementById('nb-list-wrap') : null;
  if (listWrap && _nbFormOpen) {
    listWrap.innerHTML = _nbRenderList(_nbBatches, _nbCats, Date.now());
    const capWrap = document.getElementById('nb-cap-wrap');
    if (capWrap && typeof capWrap.outerHTML === 'string') {
      capWrap.outerHTML = _nbRenderCapBox(_nbCurrentGuard());
    }
    _nbSyncLaunchFeedback();
    return;
  }
  const launchHtml = _nbFormOpen ? _nbRenderLaunchForm(_nbForm, _nbCategoryList, _nbCurrentGuard()) : '';
  const listHtml = _nbRenderList(_nbBatches, _nbCats, Date.now());
  el.innerHTML = `<div id="nb-launch-wrap">${launchHtml}</div><div id="nb-list-wrap">${listHtml}</div>`;
}

async function _loadNoteBatches(opts = {}) {
  const el = document.getElementById('note-batches-body');
  if (!el) return;
  if (_nbOpenId && !opts.forceList) {
    return _refreshNoteBatch(_nbOpenId, opts);
  }
  const seq = ++_nbListSeq;
  if (!opts.quiet && !_nbBatches.length && !_nbFormOpen) {
    el.innerHTML = '<div class="bud-empty">読み込み中…</div>';
  }
  try {
    const [batchRes, catRes] = await Promise.all([
      _nbFetch('/api/note-batches?limit=20'),
      _nbFetch('/api/article-categories').catch(() => ({ categories: [] })),
    ]);
    if (seq !== _nbListSeq) return;
    const list = Array.isArray(batchRes) ? batchRes : (batchRes?.batches ?? batchRes?.items ?? []);
    _nbBatches = Array.isArray(list) ? list : [];
    if (batchRes && typeof batchRes === 'object' && !Array.isArray(batchRes)) {
      _nbSpendRaw = batchRes;
    }
    const cats = Array.isArray(catRes?.categories) ? catRes.categories : [];
    if (cats.length || !_nbCats.size) {
      _nbCategoryList = cats;
      _nbCats = new Map(cats.map((c) => [c.id, c.name]));
    }
    if (_nbFormOpen && !_nbForm.budgetTouched) {
      const g = _nbCurrentGuard();
      const def = g.dailyRemainingYen > 0 ? Math.min(g.defaultBatchCapYen, g.dailyRemainingYen) : g.defaultBatchCapYen;
      _nbForm.budgetYen = String(def);
    }
    _paintNoteBatches({ preserveForm: Boolean(opts.quiet && _nbFormOpen) });
    _nbSchedulePoll();
  } catch (e) {
    if (!opts.quiet) {
      el.innerHTML = `<div class="bud-empty is-bad">読み込めませんでした（${esc(e.message || String(e))}）</div>`;
    }
  }
}

function openNoteBatchForm() {
  _nbOpenId = null;
  _nbOpenBatch = null;
  if (!_nbFormOpen) {
    _nbFormOpen = true;
    const g = _nbCurrentGuard();
    if (!_nbForm.budgetTouched) {
      const def = g.dailyRemainingYen > 0 ? Math.min(g.defaultBatchCapYen, g.dailyRemainingYen) : g.defaultBatchCapYen;
      _nbForm.budgetYen = String(def);
    }
    _nbForm.submitError = '';
    _paintNoteBatches();
    if (!_nbCategoryList.length) {
      _loadNoteBatches({ quiet: true, forceList: true });
    }
  } else {
    const existing = document.getElementById('nb-launch-form');
    if (existing && typeof existing.scrollIntoView === 'function') existing.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    else _paintNoteBatches();
  }
}

function closeNoteBatchForm() {
  _nbFormOpen = false;
  _nbForm.submitError = '';
  _paintNoteBatches();
}

function setNoteBatchMode(mode) {
  _nbForm.mode = mode === 'urls' ? 'urls' : 'categories';
  _nbForm.submitError = '';
  _nbPaintLaunchWrap(true);
}

function toggleNoteBatchCategory(id, on) {
  const cid = String(id || '').trim();
  if (!cid) return;
  const set = new Set(_nbForm.categoryIds);
  if (on) set.add(cid);
  else set.delete(cid);
  _nbForm.categoryIds = [...set];
  _nbForm.submitError = '';
  _nbPaintLaunchWrap(true);
}

function toggleAllNoteBatchCategories() {
  const cats = _nbPickableCategories(_nbCategoryList);
  const allSelected = cats.length > 0 && cats.every((c) => _nbForm.categoryIds.includes(c.id));
  _nbForm.categoryIds = allSelected ? [] : cats.map((c) => c.id);
  _nbForm.submitError = '';
  _nbPaintLaunchWrap(true);
}

function setNoteBatchCount(n) {
  const v = Number(n);
  if (!Number.isInteger(v) || v < _NB_MIN_COUNT || v > _NB_MAX_COUNT) return;
  _nbForm.count = v;
  _nbForm.submitError = '';
  _nbPaintLaunchWrap(true);
}

function setNoteBatchDelivery(delivery) {
  _nbForm.delivery = delivery === 'auto' ? 'auto' : 'hold';
  _nbForm.submitError = '';
  _nbPaintLaunchWrap(true);
}

function setNoteBatchConcurrency(n) {
  const v = Number(n);
  _nbForm.concurrency = Number.isInteger(v) && v >= 1 && v <= 4 ? v : 2;
  _nbForm.submitError = '';
  _nbPaintLaunchWrap(true);
}

function updateNoteBatchField(field, value) {
  if (field === 'count') _nbForm.count = value;
  else if (field === 'urlsText') _nbForm.urlsText = String(value ?? '');
  else if (field === 'budgetYen') {
    _nbForm.budgetYen = String(value ?? '');
    _nbForm.budgetTouched = true;
  } else {
    return;
  }
  _nbForm.submitError = '';
  _nbSyncLaunchFeedback();
}

async function submitNoteBatch(ev) {
  if (ev && typeof ev.preventDefault === 'function') ev.preventDefault();
  if (_nbForm.submitting) return false;
  const g = _nbCurrentGuard();
  const v = _nbValidateForm(_nbForm, g, _nbCategoryList);
  if (!v.valid || !v.payload) {
    _nbForm.submitError = '';
    _nbSyncLaunchFeedback();
    return false;
  }

  _nbForm.submitting = true;
  _nbForm.submitError = '';
  _nbSyncLaunchFeedback();
  try {
    const res = await _nbFetch('/api/note-batches', {
      method: 'POST',
      body: JSON.stringify(v.payload),
    });
    const createdId = String(res?.batch?.id || res?.batchId || res?.id || '').trim();
    const createdBatch = res?.batch && typeof res.batch === 'object'
      ? res.batch
      : {
        id: createdId || `nb_${Date.now()}`,
        status: res?.status || 'queued',
        createdAt: new Date().toISOString(),
        input: v.payload,
        budget: { batchCapYen: v.payload.budgetYen, spentYen: 0, currency: 'JPY' },
        counts: { total: v.itemCount, done: 0, failed: 0, running: 0, queued: v.itemCount, cancelled: 0 },
      };
    const cid = _nbBatchId(createdBatch);
    _nbListSeq += 1;
    _nbBatches = [createdBatch, ..._nbBatches.filter((b) => _nbBatchId(b) !== cid)];
    _nbFormOpen = false;
    _nbForm = _nbDefaultFormState(_nbCurrentGuard());
    _paintNoteBatches();
    showToast('バッチを開始しました', 'success');
    _nbSchedulePoll();
    await _loadNoteBatches({ quiet: true, forceList: true });
    return true;
  } catch (e) {
    _nbForm.submitting = false;
    if (e?.data && typeof e.data === 'object') {
      _nbSpendRaw = { ...(_nbSpendRaw && typeof _nbSpendRaw === 'object' ? _nbSpendRaw : {}), ...e.data };
    }
    const msg = _nbLaunchError(e);
    _nbForm.submitError = msg;
    showToast(msg, 'error');
    _nbPaintLaunchWrap(true);
    return false;
  }
}

async function openNoteBatch(id) {
  const batchId = String(id || '').trim();
  if (!batchId) return;
  _nbFormOpen = false;
  _nbOpenId = batchId;
  _nbOpenBatch = _nbBatches.find((b) => _nbBatchId(b) === batchId) || null;
  if (_nbOpenBatch) _paintNoteBatches();
  await _refreshNoteBatch(batchId);
}

function closeNoteBatch() {
  _nbOpenId = null;
  _nbOpenBatch = null;
  _nbExporting = false;
  _paintNoteBatches();
  _loadNoteBatches({ quiet: true, forceList: true });
}

async function _refreshNoteBatch(id, opts = {}) {
  const batchId = String(id || _nbOpenId || '').trim();
  const el = document.getElementById('note-batches-body');
  if (!batchId || !el) return;
  if (!opts.quiet && !_nbOpenBatch) {
    el.innerHTML = '<div class="bud-empty">読み込み中…</div>';
  }
  try {
    const [detailRes, artsRes, catRes] = await Promise.all([
      _nbFetch(`/api/note-batches/${encodeURIComponent(batchId)}`),
      _nbFetch('/api/articles?limit=200').catch(() => ({ articles: [] })),
      _nbCats.size ? Promise.resolve(null) : _nbFetch('/api/article-categories').catch(() => ({ categories: [] })),
    ]);
    const batch = detailRes?.batch && typeof detailRes.batch === 'object'
      ? { ...detailRes.batch, ...(detailRes.articles ? { articles: detailRes.articles } : {}) }
      : detailRes;
    if (Array.isArray(artsRes?.articles)) {
      _nbArticles = new Map(artsRes.articles.map((a) => [a.id, a]));
    }
    if (catRes && Array.isArray(catRes.categories)) {
      _nbCategoryList = catRes.categories;
      _nbCats = new Map(catRes.categories.map((c) => [c.id, c.name]));
    }
    if (_nbOpenId !== batchId) return;
    _nbOpenBatch = batch;
    const idx = _nbBatches.findIndex((b) => _nbBatchId(b) === batchId);
    if (idx >= 0) _nbBatches[idx] = batch;
    _paintNoteBatches();
    _nbSchedulePoll();
  } catch (e) {
    if (!opts.quiet) {
      el.innerHTML = `<div class="nb-nav"><button type="button" class="ws-more nb-back" onclick="closeNoteBatch()">‹ バッチ一覧に戻る</button></div>
        <div class="bud-empty is-bad">読み込めませんでした（${esc(e.message || String(e))}）</div>`;
    }
  }
}

function toggleNoteBatchArticle(articleId, keep) {
  if (!_nbOpenId || !articleId) return;
  const dropped = _nbDroppedSet(_nbOpenId);
  if (keep) dropped.delete(articleId);
  else dropped.add(articleId);
  _paintNoteBatches();
}

function toggleAllNoteBatchArticles() {
  if (!_nbOpenId || !_nbOpenBatch) return;
  const dropped = _nbDroppedSet(_nbOpenId);
  const exportable = _nbResolveItems(_nbOpenBatch, _nbArticles, _nbCats).filter((it) => it.exportable);
  const keptCount = exportable.filter((it) => !dropped.has(it.articleId)).length;
  if (keptCount === exportable.length) {
    for (const it of exportable) dropped.add(it.articleId);
  } else {
    dropped.clear();
  }
  _paintNoteBatches();
}

function _nbTriggerDownload(blob, fileName) {
  const url = URL.createObjectURL(blob);
  const a = Object.assign(document.createElement('a'), { href: url, download: fileName });
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

async function exportNoteBatchWxr(id, btn) {
  const batchId = String(id || _nbOpenId || '').trim();
  if (!batchId || !_nbOpenBatch || _nbExporting) return;
  const dropped = _nbDroppedSet(batchId);
  const exportable = _nbResolveItems(_nbOpenBatch, _nbArticles, _nbCats).filter((it) => it.exportable);
  const keptIds = exportable.filter((it) => !dropped.has(it.articleId)).map((it) => it.articleId);
  const droppedIds = exportable.filter((it) => dropped.has(it.articleId)).map((it) => it.articleId);
  if (!keptIds.length) {
    showToast('書き出す記事を1件以上選んでください', 'error');
    return;
  }

  _nbExporting = true;
  btn?.setAttribute('disabled', 'true');
  _paintNoteBatches();
  try {
    const payload = droppedIds.length ? { articleIds: keptIds, dropIds: droppedIds } : { articleIds: keptIds };
    const res = await fetch(apiUrl(`/api/note-batches/${encodeURIComponent(batchId)}/export`), {
      method: 'POST',
      headers: { ..._authHeaders(), 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (res.status === 401) { _handleUnauthorized(); throw new Error('ログインが必要です'); }
    if (!res.ok) {
      const errData = await res.json().catch(() => null);
      throw new Error(errData?.error || `HTTP ${res.status}`);
    }

    const ct = String(res.headers.get('content-type') || '').toLowerCase();
    const fileName = _nbFileNameFromHeader(res.headers.get('content-disposition'), batchId);
    if (ct.includes('application/json')) {
      const data = await res.json();
      if (typeof data?.xml === 'string') {
        _nbTriggerDownload(new Blob([data.xml], { type: 'application/xml;charset=utf-8' }), data.fileName || fileName);
      } else {
        const bundleId = data?.bundleId || data?.bundles?.[0]?.id;
        if (!bundleId) throw new Error('WXRファイルを受け取れませんでした');
        const fRes = await fetch(apiUrl(`/api/note-imports/${encodeURIComponent(bundleId)}/file`), { headers: _authHeaders() });
        if (!fRes.ok) throw new Error(`HTTP ${fRes.status}`);
        _nbTriggerDownload(await fRes.blob(), data?.fileName || data?.bundles?.[0]?.fileName || fileName);
      }
    } else {
      _nbTriggerDownload(await res.blob(), fileName);
    }
    showToast(`${keptIds.length}件のWXRファイルを保存しました`, 'success');
    _nbExporting = false;
    _refreshNoteBatch(batchId, { quiet: true });
  } catch (e) {
    _nbExporting = false;
    showToast(`書き出せませんでした（${e.message}）`, 'error');
    _paintNoteBatches();
  }
}

async function cancelNoteBatch(id, btn) {
  const batchId = String(id || _nbOpenId || '').trim();
  if (!batchId) return;
  if (!window.confirm('このバッチを中止しますか？作成中の記事はそのまま完了し、残りの待機分は取り消されます。')) return;
  btn?.setAttribute('disabled', 'true');
  try {
    await _nbFetch(`/api/note-batches/${encodeURIComponent(batchId)}/cancel`, { method: 'POST', body: '{}' });
    showToast('バッチを中止しました', 'success');
    if (_nbOpenId === batchId) await _refreshNoteBatch(batchId);
    else await _loadNoteBatches();
  } catch (e) {
    showToast(`中止できませんでした（${e.message}）`, 'error');
    btn?.removeAttribute('disabled');
  }
}
