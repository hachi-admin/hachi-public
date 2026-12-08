/* global apiUrl, _authHeaders, _handleUnauthorized, showToast, _currentUser */
/* exported _loadDevBoard, _devSelectOption, _devNoteInput, _devSubmitDecision, _devCancelDecision */
/* ═══════════════════════════════════════════════════════════
   dev-board.js — 運用 › 開発 (Gov M2.2 + M3.4).

   Board of active specs, stage-labelled GitHub issues, and PR check status from
   GET /api/dev/board (hachi-core). 判断待ち issues with parsed 決めること options assigned to
   the signed-in developer can be answered right here via POST /api/dev/decisions (writes a
   comment and swaps stage:blocked-decision → stage:decided / stage:deferred; shows 決定済み
   when already decided or the label is gone). Other rows open GitHub.

   Layout: 判断待ち · あなたの担当 (answerable) and 判断待ち · ほかの人 sit on top; remaining
   issues are grouped by proj:* with the project's spec version badge (vX.Y), each row showing a
   PR/status dot, issue/PR/spec meta, and stage chip (or amber 仕様が更新済み when pinned to an
   older spec version). Active specs list at the bottom.

   Loaded before app.js (app.js opens the page in the URL hash while it loads); uses app.js's
   apiUrl, _authHeaders, _handleUnauthorized, showToast, _currentUser, and shared/ui.js esc,
   only when called. _renderDevBoard is pure so scripts/smoke-render.js can exercise it against
   stub data.
   ═══════════════════════════════════════════════════════════ */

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
const _devDrafts = new Map();  // key -> { choice: '0'..'3'|'__other__'|'', freeText: string }
const _devDecided = new Map(); // key -> { status: 'decided'|'deferred'|'already_decided', choice, freeText, message }
const _devPending = new Set(); // keys currently posting
const _devErrors = new Map();  // key -> error message

function _devToast(msg, type = 'info') {
  if (typeof showToast === 'function') showToast(msg, type);
}

function _devCurrentLogin() {
  if (typeof _currentUser === 'undefined' || !_currentUser) return '';
  return String(_currentUser.login || _currentUser.sub || '').trim().replace(/^@/, '');
}

function _devViewer(data) {
  const v = data?.viewer?.login ?? data?.viewer ?? data?.currentUser?.login ?? data?.currentUser?.sub ?? data?.currentUser;
  return String(v || _devCurrentLogin()).trim().replace(/^@/, '').toLowerCase();
}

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

function _devRepoName(repo) {
  return String(repo || '').trim().replace(/^hachi-admin\//, '') || 'hachi-core';
}

function _devApiRepo(issue) {
  const r = String(issue?.repo || '').trim();
  return r || _devFullRepo(issue?.repo);
}

function _devIssueKey(issue) {
  return `${_devFullRepo(issue?.repo)}#${Number(issue?.number) || 0}`;
}

function _devDecision(issue) {
  const raw = issue?.decision && typeof issue.decision === 'object' ? issue.decision : null;
  const rawOpts = Array.isArray(raw?.options) ? raw.options : (Array.isArray(issue?.options) ? issue.options : []);
  const options = rawOpts
    .map((o) => {
      if (typeof o === 'string') return { label: o.trim(), detail: '', recommended: false };
      if (!o || typeof o !== 'object') return null;
      const label = String(o.label ?? o.title ?? o.name ?? o.text ?? '').trim();
      const detail = String(o.effect ?? o.description ?? o.detail ?? o.summary ?? o.note ?? '').trim();
      const recommended = Boolean(o.recommended ?? o.isRecommended ?? o.rec);
      return label ? { label, detail, recommended } : null;
    })
    .filter(Boolean);
  // Keep recommended option first while preserving relative order of the rest.
  options.sort((a, b) => (b.recommended ? 1 : 0) - (a.recommended ? 1 : 0));

  const question = String(raw?.question ?? issue?.question ?? '').trim() || String(issue?.title || '').trim();
  const decider = String(raw?.decider ?? raw?.owner ?? issue?.decider ?? '').trim().replace(/^@/, '');
  const spec = raw?.spec || raw?.specRef || issue?.specRef || '';
  const canDecide = typeof issue?.canDecide === 'boolean' ? issue.canDecide
    : typeof raw?.canDecide === 'boolean' ? raw.canDecide
    : typeof issue?.canAnswer === 'boolean' ? issue.canAnswer
    : typeof raw?.canAnswer === 'boolean' ? raw.canAnswer
    : null;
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
    options,
    decider,
    spec,
    canDecide,
    alreadyDecided,
    createdAt: issue?.createdAt || issue?.created_at || raw?.createdAt || '',
  };
}

function _devIsMine(decision, viewer) {
  if (!decision || decision.options.length < 2) return false;
  if (decision.decider && viewer) return decision.decider.toLowerCase() === viewer;
  if (typeof decision.canDecide === 'boolean') return decision.canDecide;
  return true;
}

function _devDraftFor(key, decision, ui) {
  if (ui?.drafts?.has(key)) return ui.drafts.get(key);
  return { choice: decision.options[0]?.recommended ? '0' : '', freeText: '' };
}

function _devDecisionState(key, decision, ui) {
  const local = ui?.decided?.get(key);
  if (local) return local;
  if (decision.alreadyDecided) {
    return { status: 'already_decided', choice: '', freeText: '', message: 'すでに決定済みです' };
  }
  return null;
}

function _devIsAlreadyDecided(status, data) {
  if (status === 409 || status === 410) return true;
  if (data && typeof data === 'object') {
    if (data.alreadyDecided === true || data.already_decided === true) return true;
    const st = String(data.status || data.code || '').toLowerCase();
    if (st === 'already_decided' || st === 'already-decided' || st === 'not_blocked') return true;
    const err = String(data.error || data.message || '');
    if (/already.?decided|決定済み|blocked-decision.*(なし|ない|missing|gone|removed)|label.*(gone|missing|removed)/i.test(err)) {
      return true;
    }
  }
  return false;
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

function _devDecisionMeta(issue, decision, specs, now) {
  const url = _devIssueUrl(issue);
  const num = issue?.number != null && issue.number !== '' ? `#${issue.number}` : '';
  const repoRef = [_devRepoName(issue?.repo), num].filter(Boolean).join(' ');
  const ref = _devParseSpecRef(decision.spec || issue?.specRef);
  const specObj = _devFindSpec(specs, _devProj(issue), ref);
  const drifted = _devSpecDrift(issue, specs, ref);

  const specFile = ref.path ? ref.path.split('/').pop() : (ref.id ? `${ref.id}.md` : '');
  const specText = specFile
    ? `仕様 ${specFile}${ref.version ? ` v${ref.version}` : ''}`
    : (ref.version ? `仕様 v${ref.version}` : '');
  const specLink = specText && (specObj || ref.path)
    ? `<a class="dev-dec-link" href="${esc(_devSpecUrl(specObj || { path: ref.path }))}" target="_blank" rel="noopener">${esc(specText)}</a>`
    : (specText ? esc(specText) : '');
  const driftHtml = drifted
    ? ` <span class="dev-chip is-warn"${drifted.pinned && drifted.current ? ` title="${esc(`v${drifted.pinned} → v${drifted.current}`)}"` : ''}>仕様が更新済み</span>`
    : '';

  const line1 = [
    repoRef ? `<a class="dev-dec-link" href="${esc(url)}" target="_blank" rel="noopener">${esc(repoRef)}</a>` : '',
    specLink,
  ].filter(Boolean).join(' · ') + driftHtml;

  const ago = _devAgo(decision.createdAt, now);
  const line2 = [
    decision.decider ? `決める人 @${decision.decider}` : '',
    ago ? `起票 ${ago}` : '',
  ].filter(Boolean).map(esc).join(' · ');

  return `<div class="dev-dec-meta">${line1 ? `<div>${line1}</div>` : ''}${line2 ? `<div>${line2}</div>` : ''}</div>`;
}

function _devDecisionItem(issue, decision, specs, now, ui, idx, total) {
  const key = _devIssueKey(issue);
  const decided = _devDecisionState(key, decision, ui);
  const pending = Boolean(ui?.pending?.has(key));
  const err = ui?.errors?.get(key) || '';
  const metaHtml = _devDecisionMeta(issue, decision, specs, now);

  if (decided) {
    const doneNote = decided.status === 'already_decided'
      ? (decided.message || 'すでに決定済みです')
      : decided.status === 'deferred'
        ? '今回は見送りました · GitHub に反映済み'
        : `${decided.choice || '回答'}${decided.freeText ? `（${decided.freeText}）` : ''} に決定 · GitHub に反映済み`;
    return `<div class="dev-dec is-decided" data-dev-key="${esc(key)}">
      <div class="dev-dec-done-hd">
        <span class="dg-dot is-ok" aria-hidden="true"></span>
        <div class="dev-dec-q">${esc(decision.question)}</div>
        <span class="dev-chip is-ok">決定済み</span>
      </div>
      <div class="dev-dec-done-note">${esc(doneNote)}</div>
      ${metaHtml}
    </div>`;
  }

  const draft = _devDraftFor(key, decision, ui);
  const radioName = `dev-dec-${key}`;
  const optHtml = decision.options.map((opt, i) => {
    const val = String(i);
    const sel = draft.choice === val;
    return `<label class="dev-opt${sel ? ' is-sel' : ''}${opt.recommended ? ' is-rec' : ''}">
      <input type="radio" class="dev-opt-radio" name="${esc(radioName)}" value="${val}" data-dev-key="${esc(key)}"${sel ? ' checked' : ''}${pending ? ' disabled' : ''} onchange="_devSelectOption(this)">
      <span class="dev-opt-body">
        ${opt.recommended ? '<span class="dev-opt-rec">⭐ おすすめ</span>' : ''}
        <strong class="dev-opt-label">${esc(opt.label)}</strong>
        ${opt.detail ? `<span class="dev-opt-desc">${esc(opt.detail)}</span>` : ''}
      </span>
    </label>`;
  }).join('');

  const otherSel = draft.choice === '__other__';
  const otherHtml = `<label class="dev-opt${otherSel ? ' is-sel' : ''}">
    <input type="radio" class="dev-opt-radio" name="${esc(radioName)}" value="__other__" data-dev-key="${esc(key)}"${otherSel ? ' checked' : ''}${pending ? ' disabled' : ''} onchange="_devSelectOption(this)">
    <span class="dev-opt-body">
      <strong class="dev-opt-label">その他（自由に書く）</strong>
    </span>
  </label>${otherSel ? `<textarea class="dev-dec-note" rows="2" placeholder="決定内容や理由を書く…" data-dev-key="${esc(key)}"${pending ? ' disabled' : ''} oninput="_devNoteInput(this)">${esc(draft.freeText || '')}</textarea>` : ''}`;

  const canSubmit = !pending && Boolean(draft.choice)
    && (draft.choice !== '__other__' || Boolean(String(draft.freeText || '').trim()));

  return `<div class="dev-dec" data-dev-key="${esc(key)}">
    ${total > 1 ? `<div class="dev-dec-idx">${idx + 1} / ${total}</div>` : ''}
    <div class="dev-dec-q">${esc(decision.question)}</div>
    <div class="dev-dec-opts" role="radiogroup" aria-label="${esc(decision.question)}">${optHtml}${otherHtml}</div>
    ${metaHtml}
    ${err ? `<div class="dev-dec-err" role="alert">${esc(err)}</div>` : ''}
    <div class="dev-dec-acts">
      <button type="button" class="dev-dec-submit" data-dev-key="${esc(key)}"${canSubmit ? '' : ' disabled'} onclick="_devSubmitDecision(this)">${pending ? '反映中…' : '決定して GitHub に反映'}</button>
      <button type="button" class="ws-more dev-dec-cancel" data-dev-key="${esc(key)}"${pending ? ' disabled' : ''} onclick="_devCancelDecision(this)">今回は見送る</button>
    </div>
  </div>`;
}

function _devSpecRow(spec) {
  const id = String(spec?.id || '').trim();
  const title = String(spec?.title || '').trim();
  const status = String(spec?.status || '').trim();
  const ver = _devNormVer(spec?.version);
  const primary = title || id || String(spec?.path || '—');
  const subParts = [];
  if (title && id && title !== id) subParts.push(id);
  if (status) subParts.push(status);
  return `<a class="dev-row dev-spec-row" href="${esc(_devSpecUrl(spec))}" target="_blank" rel="noopener">
    <div class="dev-main">
      <div class="dev-title">${esc(primary)}</div>
      ${subParts.length ? `<div class="dev-meta">${subParts.map(esc).join(' · ')}</div>` : ''}
    </div>
    ${ver ? `<span class="dev-ver">v${esc(ver)}</span>` : ''}
  </a>`;
}

function _renderDevBoard(data, now = Date.now(), ui = null) {
  if (!data || typeof data !== 'object') {
    return '<div class="bud-empty">表示する開発データがありません。</div>';
  }
  const state = ui || {
    drafts: _devDrafts,
    decided: _devDecided,
    pending: _devPending,
    errors: _devErrors,
    viewer: _devViewer(data),
  };
  const viewer = String(state.viewer ?? _devViewer(data)).trim().replace(/^@/, '').toLowerCase();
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
    const mine = [];
    const others = [];
    for (const issue of blocked) {
      const decision = _devDecision(issue);
      const key = _devIssueKey(issue);
      if (_devIsMine(decision, viewer) || _devDecisionState(key, decision, state)) {
        mine.push({ issue, decision });
      } else {
        others.push({ issue, decision });
      }
    }
    if (mine.length) {
      cards.push(`<section class="dev-card dev-card-blocked" aria-label="判断待ち">
        <div class="dev-card-hd">
          <div class="dev-card-title">判断待ち · あなたの担当</div>
          <span class="dev-card-count">${mine.length}</span>
        </div>
        <div class="dev-decs">${mine.map((item, idx) => _devDecisionItem(item.issue, item.decision, specs, now, state, idx, mine.length)).join('')}</div>
      </section>`);
    }
    if (others.length) {
      const hasDecider = others.some((item) => Boolean(item.decision.decider));
      const title = mine.length || hasDecider ? '判断待ち · ほかの人' : '判断待ち';
      const cls = mine.length ? 'dev-card dev-card-blocked-other' : 'dev-card dev-card-blocked';
      cards.push(`<section class="${cls}" aria-label="${esc(title)}">
        <div class="dev-card-hd">
          <div class="dev-card-title">${esc(title)}</div>
          <span class="dev-card-count">${others.length}</span>
        </div>
        <div class="dev-rows">${others.map((item) => _devIssueRow(item.issue, specs, { showProj: true, showDecider: true })).join('')}</div>
      </section>`);
    }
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

function _devPaintBoard() {
  const el = document.getElementById('dev-board-body');
  if (el && _devBoardData) el.innerHTML = _renderDevBoard(_devBoardData, Date.now());
}

function _devFindIssueByKey(key) {
  const issues = Array.isArray(_devBoardData?.issues) ? _devBoardData.issues : [];
  return issues.find((i) => _devIssueKey(i) === key) || null;
}

function _devKeyFrom(keyOrEl) {
  if (keyOrEl && typeof keyOrEl === 'object') return String(keyOrEl.dataset?.devKey || '');
  return String(keyOrEl || '');
}

function _devSelectOption(keyOrEl, value) {
  const key = _devKeyFrom(keyOrEl);
  if (!key) return;
  const val = keyOrEl && typeof keyOrEl === 'object' ? String(keyOrEl.value ?? '') : String(value ?? '');
  const prev = _devDrafts.get(key) || { choice: '', freeText: '' };
  _devDrafts.set(key, { ...prev, choice: val });
  _devErrors.delete(key);
  _devPaintBoard();
  if (val === '__other__' && typeof document !== 'undefined') {
    const el = document.getElementById('dev-board-body');
    const escKey = key.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
    const ta = el?.querySelector?.(`textarea.dev-dec-note[data-dev-key="${escKey}"]`);
    ta?.focus?.();
  }
}

function _devNoteInput(keyOrEl, value) {
  const key = _devKeyFrom(keyOrEl);
  if (!key) return;
  const text = keyOrEl && typeof keyOrEl === 'object' ? String(keyOrEl.value ?? '') : String(value ?? '');
  const prev = _devDrafts.get(key) || { choice: '__other__', freeText: '' };
  _devDrafts.set(key, { ...prev, freeText: text });
  // Toggle submit button disabled state in-place so typing never loses textarea focus.
  if (keyOrEl && typeof keyOrEl === 'object') {
    const card = keyOrEl.closest?.('.dev-dec');
    const btn = card?.querySelector?.('.dev-dec-submit');
    if (btn) btn.disabled = _devPending.has(key) || !text.trim();
  }
}

async function _devPostDecision(key, payload, opts = {}) {
  _devPending.add(key);
  _devErrors.delete(key);
  _devPaintBoard();
  try {
    const res = await fetch(apiUrl('/api/dev/decisions'), {
      method: 'POST',
      headers: { ..._authHeaders(), 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (res.status === 401) { _handleUnauthorized(); return; }
    const data = await res.json().catch(() => ({}));
    if (_devIsAlreadyDecided(res.status, data)) {
      _devDecided.set(key, {
        status: 'already_decided',
        choice: String(data?.choice || ''),
        freeText: '',
        message: 'すでに GitHub または他で決定済みのため、書き込みは行いませんでした。',
      });
      _devToast('すでに決定済みです', 'info');
      return;
    }
    if (!res.ok) {
      const msg = data?.error || `HTTP ${res.status}`;
      _devErrors.set(key, msg);
      _devToast(msg, 'error');
      return;
    }
    const deferred = opts.cancel || data?.status === 'deferred';
    _devDecided.set(key, {
      status: deferred ? 'deferred' : 'decided',
      choice: String(data?.choice || payload.choice || ''),
      freeText: String(payload.freeText || ''),
      message: String(data?.message || ''),
    });
    _devToast(deferred ? '見送りとして GitHub に反映しました' : 'GitHub に反映しました', 'success');
  } catch (e) {
    const msg = e?.message || String(e);
    _devErrors.set(key, msg);
    _devToast(`反映に失敗しました（${msg}）`, 'error');
  } finally {
    _devPending.delete(key);
    _devPaintBoard();
  }
}

async function _devSubmitDecision(keyOrEl) {
  const key = _devKeyFrom(keyOrEl);
  if (!key || _devPending.has(key)) return;
  const issue = _devFindIssueByKey(key);
  if (!issue) return;
  const decision = _devDecision(issue);
  const draft = _devDraftFor(key, decision, { drafts: _devDrafts });
  if (!draft.choice) return;

  const repo = _devApiRepo(issue);
  const number = Number(issue.number);
  let payload;
  if (draft.choice === '__other__') {
    const freeText = String(draft.freeText || '').trim();
    if (!freeText) return;
    payload = { repo, number, choice: 'その他', freeText };
  } else {
    const idx = Number(draft.choice);
    const opt = Number.isInteger(idx) ? decision.options[idx] : null;
    if (!opt) return;
    payload = { repo, number, choice: opt.label };
  }
  await _devPostDecision(key, payload);
}

async function _devCancelDecision(keyOrEl) {
  const key = _devKeyFrom(keyOrEl);
  if (!key || _devPending.has(key)) return;
  const issue = _devFindIssueByKey(key);
  if (!issue) return;
  if (typeof window !== 'undefined' && typeof window.confirm === 'function') {
    if (!window.confirm('この判断を今回は見送りますか？')) return;
  }
  const payload = {
    repo: _devApiRepo(issue),
    number: Number(issue.number),
    choice: 'キャンセル',
    cancel: true,
  };
  await _devPostDecision(key, payload, { cancel: true });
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
    const stillBlocked = new Set(
      (Array.isArray(data.issues) ? data.issues : [])
        .filter((i) => _devStage(i).key === 'blocked-decision')
        .map(_devIssueKey)
    );
    for (const k of [..._devDecided.keys()]) {
      if (!stillBlocked.has(k)) {
        _devDecided.delete(k);
        _devDrafts.delete(k);
        _devErrors.delete(k);
      }
    }
    el.innerHTML = _renderDevBoard(data, Date.now());
  } catch (e) {
    el.innerHTML = `<div class="bud-empty is-bad">読み込めませんでした（${esc(e.message || String(e))}）</div>`;
  }
}
