/* global apiUrl, _authHeaders, _handleUnauthorized */
/* exported _loadDevBoard */
/* ═══════════════════════════════════════════════════════════
   dev-board.js — 運用 › 開発 (Dash M2.4).

   Read-only board of active specs, stage-labelled GitHub issues, and PR check status from
   GET /api/dev/board (hachi-core). Decisions are answered in Tandem (OUTLINE.md P1 /
   TANDEM-BRIDGE.md §3 #2), so 判断待ち rows render read-only with a `Tandem で回答 ↗` link
   instead of an inline form. Remaining issues are grouped by proj:* with the project's spec
   version badge (vX.Y), each row showing a PR/status dot, issue/PR/spec meta, and stage chip
   (or amber 仕様が更新済み when pinned to an older spec version). Active specs list at the
   bottom.

   Loaded before app.js (app.js opens the page in the URL hash while it loads); uses app.js's
   apiUrl, _authHeaders, _handleUnauthorized, and shared/ui.js esc, only when called.
   _renderDevBoard is pure so scripts/smoke-render.js can exercise it against stub data.
   ═══════════════════════════════════════════════════════════ */

const _DEV_TANDEM_URL = 'https://hachi-org.github.io/tandem/?board=hachi';

const _DEV_STAGES = {
  'blocked-decision': { label: '判断待ち', order: 0, tone: 'warn' },
  decided:            { label: '決定済み', order: 1, tone: 'ok' },
  'in-review':        { label: 'レビュー', order: 1, tone: 'ok' },
  'ready-for-ai':     { label: 'AI待ち',   order: 2, tone: 'neutral' },
  spec:               { label: '仕様',     order: 3, tone: 'neutral' },
  idea:               { label: 'アイデア', order: 4, tone: 'neutral' },
  deferred:           { label: '見送り',   order: 5, tone: 'neutral' },
  done:               { label: '完了',     order: 5, tone: 'ok' },
  closed:             { label: '完了',     order: 5, tone: 'ok' },
};

let _devBoardData = null;

function _devStage(issue) {
  const raw = String(issue?.stage || (issue?.state === 'closed' ? 'done' : '')).trim().replace(/^stage:/, '');
  if (!raw) return { key: '', label: '', order: 9, tone: 'neutral' };
  const hit = _DEV_STAGES[raw];
  return hit ? { key: raw, ...hit } : { key: raw, label: raw, order: 8, tone: 'neutral' };
}

function _devProj(issue) {
  return String(issue?.proj || '').trim().replace(/^proj:/, '');
}

function _devShortRepo(repo) {
  const r = String(repo || '').trim().replace(/^hachi-admin\//, '');
  if (r === 'hachi-core') return 'core';
  if (r === 'hachi-public') return 'public';
  return r || 'core';
}

function _devFullRepo(repo) {
  const r = String(repo || '').trim();
  if (!r || r === 'core') return 'hachi-admin/hachi-core';
  if (r === 'public') return 'hachi-admin/hachi-public';
  return r.includes('/') ? r : `hachi-admin/${r}`;
}

function _devSafeGithubUrl(url) {
  return typeof url === 'string' && /^https:\/\/github\.com\//.test(url) ? url : '';
}

function _devIssueUrl(issue) {
  const direct = _devSafeGithubUrl(issue?.url || issue?.htmlUrl || issue?.html_url);
  if (direct) return direct;
  const full = _devFullRepo(issue?.repo);
  if (issue?.number != null && issue.number !== '') {
    return `https://github.com/${full}/issues/${encodeURIComponent(issue.number)}`;
  }
  return `https://github.com/${full}/issues`;
}

function _devSpecUrl(spec) {
  const direct = _devSafeGithubUrl(spec?.url || spec?.htmlUrl || spec?.html_url);
  if (direct) return direct;
  const p = String(spec?.path || '').replace(/^\/+/, '');
  if (p) {
    const encoded = p.split('/').map(encodeURIComponent).join('/');
    return `https://github.com/hachi-admin/hachi-core/blob/main/${encoded}`;
  }
  return 'https://github.com/hachi-admin/hachi-core/tree/main/docs/specs';
}

function _devNormVer(v) {
  return String(v ?? '').trim().replace(/^v/i, '');
}

function _devParseSpecRef(ref) {
  if (!ref) return { path: '', id: '', version: '' };
  if (typeof ref === 'object') {
    const path = String(ref.path || '').trim();
    const id = String(ref.id || ref.slug || '').trim()
      || path.split('/').pop().replace(/\.md$/i, '');
    return { path, id, version: _devNormVer(ref.version) };
  }
  const s = String(ref).trim();
  if (!s) return { path: '', id: '', version: '' };
  const at = s.lastIndexOf('@');
  if (at >= 0) {
    const target = s.slice(0, at).trim();
    const version = _devNormVer(s.slice(at + 1));
    const id = target.split('/').pop().replace(/\.md$/i, '');
    return { path: target.includes('/') ? target : '', id, version };
  }
  if (/^v?\d+(?:\.\d+)*$/i.test(s)) return { path: '', id: '', version: _devNormVer(s) };
  const id = s.split('/').pop().replace(/\.md$/i, '');
  return { path: s.includes('/') ? s : '', id, version: '' };
}

function _devCompareVer(a, b) {
  const pa = _devNormVer(a).split('.');
  const pb = _devNormVer(b).split('.');
  if (!pa[0] || !pb[0]) return 0;
  const len = Math.max(pa.length, pb.length);
  for (let i = 0; i < len; i++) {
    const na = Number(pa[i] ?? 0);
    const nb = Number(pb[i] ?? 0);
    if (!Number.isFinite(na) || !Number.isFinite(nb)) return 0;
    if (na !== nb) return na < nb ? -1 : 1;
  }
  return 0;
}

function _devFindSpec(specs, proj, ref) {
  if (!Array.isArray(specs) || !specs.length) return null;
  if (ref?.path) {
    const byPath = specs.find((s) => s?.path === ref.path);
    if (byPath) return byPath;
  }
  if (ref?.id) {
    const byId = specs.find((s) => s?.id === ref.id || (s?.path && s.path.endsWith(`/${ref.id}.md`)));
    if (byId) return byId;
  }
  if (proj) {
    const byProj = specs.find((s) => s?.proj === proj || s?.id === proj || String(s?.id || '').startsWith(`${proj}-`));
    if (byProj) return byProj;
  }
  return null;
}

// Returns null when the issue's pinned spec is current, else { pinned, current }
// (either may be '' when only a bare flag is known).
function _devSpecDrift(issue, specs, ref) {
  const sd = issue?.specDrift;
  if (sd && typeof sd === 'object') {
    return { pinned: _devNormVer(sd.pinned ?? ref.version), current: _devNormVer(sd.current) };
  }
  if (sd === true || issue?.specDrifted === true || issue?.specOutdated === true || issue?.specStale === true) {
    return { pinned: ref.version, current: '' };
  }
  if (typeof issue?.specRef === 'object' && issue.specRef?.drifted === true) return { pinned: ref.version, current: '' };
  if (sd === false || issue?.specDrifted === false || issue?.specOutdated === false) return null;
  if (!ref.version) return null;
  const spec = _devFindSpec(specs, _devProj(issue), ref);
  if (!spec) return null;
  const current = _devNormVer(spec.version);
  return current && _devCompareVer(ref.version, current) < 0 ? { pinned: ref.version, current } : null;
}

function _devPrState(pr) {
  if (!pr || typeof pr !== 'object') return null;
  const checks = String(pr.checks || '').toLowerCase();
  const state = String(pr.state || '').toLowerCase();
  if (['failing', 'fail', 'failure', 'error', 'red', 'cancelled', 'timed_out'].includes(checks)) {
    return { tone: 'bad', suffix: '失敗', label: 'PR チェック失敗' };
  }
  if (['pending', 'running', 'in_progress', 'queued', 'amber', 'expected'].includes(checks)) {
    return { tone: 'warn', suffix: '確認中', label: 'PR チェック確認中' };
  }
  if (['passing', 'pass', 'success', 'green'].includes(checks) || state === 'merged') {
    return { tone: 'ok', suffix: '', label: 'PR チェック通過' };
  }
  if (state === 'closed') {
    return { tone: 'off', suffix: 'クローズ', label: 'PR クローズ' };
  }
  return { tone: 'warn', suffix: '確認中', label: 'PR 確認中' };
}

function _devRowDot(issue, stage, drifted) {
  const pr = _devPrState(issue?.pr);
  if (pr) return { tone: pr.tone, label: pr.label };
  if (stage.key === 'blocked-decision') return { tone: 'warn', label: '判断待ち' };
  if (stage.key === 'decided') return { tone: 'ok', label: '決定済み' };
  if (drifted) return { tone: 'warn', label: '仕様が更新済み' };
  return { tone: 'off', label: 'PR なし' };
}

function _devDecision(issue) {
  const raw = issue?.decision && typeof issue.decision === 'object' ? issue.decision : null;
  const question = String(raw?.question ?? issue?.question ?? '').trim() || String(issue?.title || '').trim();
  const decider = String(raw?.decider ?? raw?.owner ?? issue?.decider ?? '').trim().replace(/^@/, '');
  const spec = raw?.spec || raw?.specRef || issue?.specRef || '';
  const labelNames = Array.isArray(issue?.labels)
    ? issue.labels.map((l) => String(typeof l === 'string' ? l : l?.name || '').trim())
    : null;
  const labelGone = Boolean(labelNames && !labelNames.includes('stage:blocked-decision'));
  const rawSt = String(raw?.status || '').toLowerCase();
  const alreadyDecided = Boolean(
    issue?.alreadyDecided === true
    || raw?.alreadyDecided === true
    || raw?.decided === true
    || rawSt === 'decided'
    || rawSt === 'already_decided'
    || labelGone
  );
  return {
    question,
    decider,
    spec,
    alreadyDecided,
    createdAt: issue?.createdAt || issue?.created_at || raw?.createdAt || '',
  };
}

function _devAgo(iso, now) {
  const t = Date.parse(iso || '');
  if (!Number.isFinite(t)) return '';
  const m = Math.max(0, Math.round((now - t) / 60000));
  if (m < 1) return 'たった今';
  if (m < 60) return `${m}分前`;
  if (m < 48 * 60) return `${Math.round(m / 60)}時間前`;
  return `${Math.round(m / 1440)}日前`;
}

function _devIssueRow(issue, specs, opts = {}) {
  const stage = _devStage(issue);
  const proj = _devProj(issue);
  const ref = _devParseSpecRef(issue?.specRef);
  const drifted = _devSpecDrift(issue, specs, ref);
  const prState = _devPrState(issue?.pr);
  const dot = _devRowDot(issue, stage, drifted);
  const url = _devIssueUrl(issue);
  const decider = opts.showDecider ? _devDecision(issue).decider : '';

  const metaParts = [];
  const num = issue?.number != null && issue.number !== '' ? `#${issue.number}` : '';
  const repoRef = [_devShortRepo(issue?.repo), num].filter(Boolean).join(' ');
  if (repoRef) metaParts.push(repoRef);
  if (opts.showProj && proj) metaParts.push(proj);
  if (decider) metaParts.push(`決める人 @${decider}`);
  if (issue?.pr && issue.pr.number != null) {
    metaParts.push(`PR #${issue.pr.number}${prState?.suffix ? ` ${prState.suffix}` : ''}`);
  }
  if (ref.version) metaParts.push(`仕様 v${ref.version}`);

  const chipParts = [];
  if (drifted) {
    const tip = drifted.pinned && drifted.current ? ` title="${esc(`v${drifted.pinned} → v${drifted.current}`)}"` : '';
    chipParts.push(`<span class="dev-chip is-warn"${tip}>仕様が更新済み</span>`);
  }
  if (stage.label) {
    const cls = stage.tone === 'warn' ? ' is-warn' : stage.tone === 'ok' ? ' is-ok' : '';
    chipParts.push(`<span class="dev-chip${cls}">${esc(stage.label)}</span>`);
  }

  return `<a class="dev-row" href="${esc(url)}" target="_blank" rel="noopener">
    <span class="dg-dot is-${dot.tone}" title="${esc(dot.label)}" aria-label="${esc(dot.label)}"></span>
    <div class="dev-main">
      <div class="dev-title">${esc(issue?.title || num || '—')}</div>
      ${metaParts.length ? `<div class="dev-meta">${metaParts.map(esc).join(' · ')}</div>` : ''}
    </div>
    ${chipParts.length ? `<div class="dev-chips">${chipParts.join('')}</div>` : ''}
  </a>`;
}

function _devBlockedRow(issue, specs, now) {
  const decision = _devDecision(issue);
  const stage = decision.alreadyDecided
    ? { key: 'decided', label: '決定済み', order: 1, tone: 'ok' }
    : _devStage(issue);
  const proj = _devProj(issue);
  const ref = _devParseSpecRef(decision.spec || issue?.specRef);
  const specObj = _devFindSpec(specs, proj, ref);
  const drifted = _devSpecDrift(issue, specs, ref);
  const prState = _devPrState(issue?.pr);
  const dot = _devRowDot(issue, stage, drifted);
  const url = _devIssueUrl(issue);

  const num = issue?.number != null && issue.number !== '' ? `#${issue.number}` : '';
  const repoRef = [_devShortRepo(issue?.repo), num].filter(Boolean).join(' ');
  const headline = decision.question || issue?.title || num || '—';

  const metaParts = [];
  if (repoRef) metaParts.push(esc(repoRef));
  if (proj) metaParts.push(esc(proj));
  if (decision.decider) metaParts.push(esc(`決める人 @${decision.decider}`));
  if (issue?.pr && issue.pr.number != null) {
    metaParts.push(esc(`PR #${issue.pr.number}${prState?.suffix ? ` ${prState.suffix}` : ''}`));
  }
  const specFile = ref.path ? ref.path.split('/').pop() : (ref.id ? `${ref.id}.md` : '');
  const specText = ref.version
    ? `仕様 v${ref.version}`
    : (specFile ? `仕様 ${specFile}` : '');
  if (specText) {
    metaParts.push(
      specObj || ref.path
        ? `<a class="dev-meta-link" href="${esc(_devSpecUrl(specObj || { path: ref.path }))}" target="_blank" rel="noopener">${esc(specText)}</a>`
        : esc(specText)
    );
  }
  const ago = _devAgo(decision.createdAt, now);
  if (ago) metaParts.push(esc(`起票 ${ago}`));

  const rightParts = [];
  if (drifted) {
    const tip = drifted.pinned && drifted.current ? ` title="${esc(`v${drifted.pinned} → v${drifted.current}`)}"` : '';
    rightParts.push(`<span class="dev-chip is-warn"${tip}>仕様が更新済み</span>`);
  }
  if (decision.alreadyDecided) {
    rightParts.push('<span class="dev-chip is-ok">決定済み</span>');
  } else {
    rightParts.push(`<a class="dev-tandem-link" href="${esc(_DEV_TANDEM_URL)}" target="_blank" rel="noopener">Tandem で回答 ↗</a>`);
  }

  return `<div class="dev-row dev-row-blocked${decision.alreadyDecided ? ' is-decided' : ''}">
    <span class="dg-dot is-${dot.tone}" title="${esc(dot.label)}" aria-label="${esc(dot.label)}"></span>
    <div class="dev-main">
      <a class="dev-title dev-title-link" href="${esc(url)}" target="_blank" rel="noopener">${esc(headline)}</a>
      ${metaParts.length ? `<div class="dev-meta">${metaParts.join(' · ')}</div>` : ''}
    </div>
    <div class="dev-chips dev-blocked-acts">${rightParts.join('')}</div>
  </div>`;
}

const _DEV_SPEC_STATUS = { draft: '下書き', approved: '承認済み', shifting: '見直し中', shipped: '完成' };

function _devSpecRow(spec) {
  const id = String(spec?.id || '').trim();
  const title = String(spec?.title || '').trim();
  const status = String(spec?.status || '').trim();
  const ver = _devNormVer(spec?.version);
  const primary = title || id || String(spec?.path || '—');
  const subParts = [];
  if (title && id && title !== id) subParts.push(id);
  if (status) subParts.push(_DEV_SPEC_STATUS[status.toLowerCase()] || status);
  return `<a class="dev-row dev-spec-row" href="${esc(_devSpecUrl(spec))}" target="_blank" rel="noopener">
    <div class="dev-main">
      <div class="dev-title">${esc(primary)}</div>
      ${subParts.length ? `<div class="dev-meta">${subParts.map(esc).join(' · ')}</div>` : ''}
    </div>
    ${ver ? `<span class="dev-ver">v${esc(ver)}</span>` : ''}
  </a>`;
}

function _renderDevBoard(data, now = Date.now()) {
  if (!data || typeof data !== 'object') {
    return '<div class="bud-empty">表示する開発データがありません。</div>';
  }
  const specs = Array.isArray(data.specs) ? data.specs : [];
  const issues = Array.isArray(data.issues) ? data.issues : [];

  const blocked = [];
  const rest = [];
  for (const issue of issues) {
    if (_devStage(issue).key === 'blocked-decision') blocked.push(issue);
    else rest.push(issue);
  }

  const cards = [];

  if (blocked.length) {
    cards.push(`<section class="dev-card dev-card-blocked" aria-label="判断待ち">
      <div class="dev-card-hd">
        <div class="dev-card-title">判断待ち</div>
        <span class="dev-card-count">${blocked.length}</span>
      </div>
      <div class="dev-rows">${blocked.map((issue) => _devBlockedRow(issue, specs, now)).join('')}</div>
    </section>`);
  }

  const groups = new Map();
  for (const issue of rest) {
    const p = _devProj(issue);
    if (!groups.has(p)) groups.set(p, []);
    groups.get(p).push(issue);
  }
  const projKeys = [...groups.keys()].sort((a, b) => {
    if (!a && b) return 1;
    if (a && !b) return -1;
    return 0;
  });

  for (const proj of projKeys) {
    const list = [...groups.get(proj)].sort((a, b) => {
      const d = _devStage(a).order - _devStage(b).order;
      return d || ((Number(a?.number) || 0) - (Number(b?.number) || 0));
    });
    let projSpec = _devFindSpec(specs, proj, null);
    if (!projSpec) {
      for (const issue of list) {
        projSpec = _devFindSpec(specs, '', _devParseSpecRef(issue?.specRef));
        if (projSpec) break;
      }
    }
    const specVer = projSpec ? _devNormVer(projSpec.version) : '';
    const right = specVer
      ? `<a class="dev-spec-badge" href="${esc(_devSpecUrl(projSpec))}" target="_blank" rel="noopener">仕様 v${esc(specVer)}</a>`
      : `<span class="dev-card-count">${list.length}</span>`;
    cards.push(`<section class="dev-card">
      <div class="dev-card-hd">
        <div class="dev-card-title">${esc(proj || 'その他')}</div>
        ${right}
      </div>
      <div class="dev-rows">${list.map((i) => _devIssueRow(i, specs)).join('')}</div>
    </section>`);
  }

  if (specs.length) {
    cards.push(`<section class="dev-card" aria-label="仕様書">
      <div class="dev-card-hd">
        <div class="dev-card-title">仕様書</div>
        <span class="dev-card-count">${specs.length}</span>
      </div>
      <div class="dev-rows">${specs.map(_devSpecRow).join('')}</div>
    </section>`);
  }

  if (!cards.length) {
    return '<div class="bud-empty">表示する開発タスクや仕様書がありません。</div>';
  }

  const ago = _devAgo(data.fetchedAt, now);
  return `<div class="dev-board">${cards.join('')}${ago ? `<div class="dev-foot">更新: ${esc(ago)}</div>` : ''}</div>`;
}

async function _devBoardFetch(path) {
  const res = await fetch(apiUrl(path), { headers: { ..._authHeaders() } });
  if (res.status === 401) { _handleUnauthorized(); throw new Error('ログインが必要です'); }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
  return data;
}

async function _loadDevBoard() {
  const el = document.getElementById('dev-board-body');
  if (!el) return;
  if (!_devBoardData) el.innerHTML = '<div class="bud-empty">読み込み中…</div>';
  try {
    const data = await _devBoardFetch('/api/dev/board');
    _devBoardData = data;
    el.innerHTML = _renderDevBoard(data, Date.now());
  } catch (e) {
    el.innerHTML = `<div class="bud-empty is-bad">読み込めませんでした（${esc(e.message || String(e))}）</div>`;
  }
}
