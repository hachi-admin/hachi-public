/* exported OpsClient */
/* ═══════════════════════════════════════════════════════════
   ops/api-client.js — Hachi Ops (SYS1) read-only data adapter.

   Boundary between the 3-screen Ops UI (ops/ops.js) and backend APIs
   (currently hachi-core; later splittable to a dedicated ops-api without
   touching UI code, per D1 / D3 / D6 in projects/sys1/SPEC-THIN-BUILD.md).

   Contract:
   - Strictly GET-only: no POST / PUT / PATCH / DELETE methods exist here.
   - Auth shares Dash's GitHub OAuth JWT (`localStorage['dash-jwt']`) and
     API base resolution (`?api=` -> `localStorage['nogem-api']` -> default
     Cloud Run URL).
   - Partial failures are isolated via `Promise.allSettled`.
   - `/api/workstations` 403 is never escalated to an app-wide auth error;
     it falls back to `{ forbidden: true }` inside the Mac card.
   - `/api/ops/checks` 404 (before M3.0 deploy) falls back safely with
     `unavailable: true`.
   - D6 fixed estimates (GCP infra, image model prices, deferred storage)
     live here as explicit constants in the normalized ViewModels.
   ═══════════════════════════════════════════════════════════ */

const OpsClient = (function () {
  const DEFAULT_API_BASE = 'https://hachi-core-685554938840.asia-northeast1.run.app';
  const DEFAULT_MONTHLY_SEARCH_LIMIT = 4800;
  const WS_OFFLINE_MS = 2 * 60_000;

  const STORAGE_KEYS = Object.freeze({
    jwt: 'dash-jwt',
    apiBase: 'nogem-api',
  });

  const ENDPOINTS = Object.freeze({
    authVerify: '/auth/verify',
    spend: '/api/spend',
    spendRoi: '/api/spend/roi?days=28',
    opsChecks: '/api/ops/checks',
    inboxPending: '/api/inbox?status=pending',
    factCheckOpen: '/api/ops/fact-check-open',
    approvalsPending: '/api/ops/approvals?status=pending',
    workstations: '/api/workstations',
    pipelines: '/api/pipelines',
    agentModels: '/api/agents/models',
    jobSchedules: '/api/job-schedules',
    dashboardAccess: '/api/dashboard/access',
  });

  const EXTERNAL_LINKS = Object.freeze({
    tandem: 'https://hachi-org.github.io/tandem/',
    agt1: '../dash/#overview',
    dash: '../dash/',
  });

  const CHECK_DEFS = Object.freeze([
    Object.freeze({ type: 'log_monitor', label: '毎時ログ監視', cadence: '毎時' }),
    Object.freeze({ type: 'integrity_audit', label: '日次整合性点検', cadence: '毎日' }),
    Object.freeze({ type: 'feed_health_check', label: 'フィード点検', cadence: '毎日' }),
    Object.freeze({ type: 'system_audit', label: 'システム監査', cadence: '毎週' }),
  ]);

  // D6 fixed estimates (image models, deferred image storage, GCP infra).
  const FIXED_IMAGE_MODEL_CATALOG = Object.freeze([
    Object.freeze({
      id: 'gemini-3.1-flash-image',
      label: 'Flash Image (Nano Banana 2)',
      usdPerImage: 0.067,
      priceText: '$0.067 / 枚',
      estimate: true,
    }),
    Object.freeze({
      id: 'gemini-3-pro-image',
      label: 'Pro Image (Nano Banana Pro)',
      usdPerImage: 0.134,
      priceText: '$0.134 / 枚',
      estimate: true,
    }),
  ]);

  const FIXED_STORAGE_INFO = Object.freeze({
    mode: 'deferred',
    note: '次段階で対応（現在は Dash で確認）',
  });

  const FIXED_GCP_INFRA_ESTIMATE = Object.freeze({
    mode: 'estimate',
    monthlyJpy: 1210,
    monthlyNote: '約 ¥1,210/月（固定目安）',
    items: Object.freeze([
      Object.freeze({ label: 'Cloud Run', estimate: '無料枠内', monthlyJpy: 0 }),
      Object.freeze({ label: 'Artifact Registry', estimate: '約 ¥1,000/月', monthlyJpy: 1000 }),
      Object.freeze({ label: 'Secret Manager', estimate: '約 ¥210/月', monthlyJpy: 210 }),
    ]),
  });

  const PIPELINE_FAILED_STATUSES = new Set(['failed', 'abandoned', 'unknown']);
  const CHECK_BAD_STATUSES = new Set(['failed', 'abandoned', 'error']);
  const CHECK_WARN_STATUSES = new Set(['warn', 'warning', 'degraded']);
  const CHECK_OK_STATUSES = new Set(['completed', 'ok', 'done', 'success', 'running', 'pending', 'queued']);
  const WS_JOB_LABELS = Object.freeze({
    queued: '待機中',
    claimed: '受付済み',
    running: '実行中',
    done: '完了',
    failed: '失敗',
    cancelled: '取消',
    expired: '期限切れ',
  });

  /* ── Pure helpers ──────────────────────────────────────── */

  function _toNumber(value, fallback = 0) {
    if (value === null || value === undefined || value === '') return fallback;
    const n = Number(value);
    return Number.isFinite(n) ? n : fallback;
  }

  function _toMs(value) {
    if (value === null || value === undefined) return NaN;
    if (value instanceof Date) return value.getTime();
    if (typeof value === 'object') {
      const sec = Number(value._seconds ?? value.seconds);
      if (Number.isFinite(sec)) return sec * 1000;
      return NaN;
    }
    if (typeof value === 'number') return Number.isFinite(value) ? value : NaN;
    return Date.parse(String(value));
  }

  function _toIso(value) {
    const ms = _toMs(value);
    return Number.isFinite(ms) ? new Date(ms).toISOString() : null;
  }

  function _relTimeJa(iso, nowMs) {
    const ms = _toMs(iso);
    if (!Number.isFinite(ms)) return '—';
    const mins = Math.max(0, Math.round((nowMs - ms) / 60_000));
    if (mins < 1) return 'たった今';
    if (mins < 60) return `${mins}分前`;
    if (mins < 48 * 60) return `${Math.round(mins / 60)}時間前`;
    return `${Math.round(mins / 1440)}日前`;
  }

  function _safeHttpsUrl(value) {
    const s = typeof value === 'string' ? value.trim() : '';
    return /^https:\/\//i.test(s) ? s : null;
  }

  function _stripTrailingSlashes(url) {
    return String(url || '').trim().replace(/\/+$/, '');
  }

  function _normalizeHttpOrigin(url) {
    const cleaned = _stripTrailingSlashes(url);
    return /^https?:\/\/[^/\s]+/i.test(cleaned) ? cleaned : '';
  }

  function _stripTokenParam(rawUrl) {
    const s = String(rawUrl || '');
    if (!s) return '';
    try {
      const parsed = new URL(s);
      parsed.searchParams.delete('token');
      return parsed.toString();
    } catch {
      return s;
    }
  }

  function _normalizeList(raw, keys) {
    if (Array.isArray(raw)) return raw;
    if (raw && typeof raw === 'object') {
      for (const k of keys) {
        if (Array.isArray(raw[k])) return raw[k];
      }
    }
    return [];
  }

  function _errorMessage(err) {
    if (!err) return '不明なエラー';
    if (typeof err === 'string') return err;
    return String(err.message || err.error || '不明なエラー');
  }

  /* ── Domain normalizers ────────────────────────────────── */

  function _normalizeSpend(raw) {
    const cur = raw?.current && typeof raw.current === 'object' ? raw.current : {};
    const fc = raw?.forecast && typeof raw.forecast === 'object' ? raw.forecast : {};
    const st = raw?.settings && typeof raw.settings === 'object' ? raw.settings : {};

    const month = typeof cur.month === 'string' ? cur.month : '';
    const capJpy = _toNumber(cur.capJpy, 0);
    const spentJpy = _toNumber(cur.spentJpy, 0);
    const remainingJpy = cur.remainingJpy !== null && cur.remainingJpy !== undefined && Number.isFinite(Number(cur.remainingJpy))
      ? Number(cur.remainingJpy)
      : Math.max(0, capJpy - spentJpy);
    const projectedJpy = _toNumber(fc.projectedJpy, 0);
    const billedJpyAtMost = fc.billedJpyAtMost !== null && fc.billedJpyAtMost !== undefined && Number.isFinite(Number(fc.billedJpyAtMost))
      ? Number(fc.billedJpyAtMost)
      : (capJpy > 0 ? Math.min(projectedJpy || spentJpy, capJpy) : projectedJpy);
    const capReachedAt = _toIso(cur.capReachedAt);
    const capReached = Boolean(cur.capReachedAt) || (capJpy > 0 && spentJpy >= capJpy);
    const projectedOverCap = capJpy > 0 && projectedJpy > capJpy;
    const capHitDay = fc.capHitDay !== null && fc.capHitDay !== undefined && Number.isFinite(Number(fc.capHitDay))
      ? Number(fc.capHitDay)
      : null;

    const searches = _toNumber(cur.searches, 0);
    const configuredSearchLimit = _toNumber(st.monthlySearchLimit, 0);
    const hasFreeLeft = cur.freeSearchesLeft !== null && cur.freeSearchesLeft !== undefined && Number.isFinite(Number(cur.freeSearchesLeft));
    const searchLimit = configuredSearchLimit > 0
      ? configuredSearchLimit
      : (hasFreeLeft ? Math.max(searches + Number(cur.freeSearchesLeft), DEFAULT_MONTHLY_SEARCH_LIMIT) : DEFAULT_MONTHLY_SEARCH_LIMIT);
    const freeSearchesLeft = hasFreeLeft
      ? Math.max(0, Number(cur.freeSearchesLeft))
      : Math.max(0, searchLimit - searches);

    const heldUsd = _toNumber(cur.heldUsd, 0);
    const usedPct = capJpy > 0 ? Math.min(100, Math.round((spentJpy / capJpy) * 1000) / 10) : 0;
    const projectedPct = capJpy > 0 ? Math.round((projectedJpy / capJpy) * 1000) / 10 : 0;

    const byDay = (Array.isArray(cur.byDay) ? cur.byDay : []).map((d) => ({
      day: _toNumber(d?.day, 0),
      jpy: _toNumber(d?.jpy, 0),
    }));
    const byModel = (Array.isArray(cur.byModel) ? cur.byModel : []).map((m) => ({
      model: String(m?.model || ''),
      jpy: _toNumber(m?.jpy, 0),
      calls: _toNumber(m?.calls, 0),
      images: _toNumber(m?.images, 0),
    }));
    const history = (Array.isArray(raw?.history) ? raw.history : []).map((h) => ({
      month: String(h?.month || ''),
      spentJpy: _toNumber(h?.spentJpy, 0),
    }));

    return {
      month,
      capJpy,
      spentJpy,
      remainingJpy,
      capReached,
      capReachedAt,
      heldUsd,
      projectedJpy,
      billedJpyAtMost,
      capHitDay,
      projectedOverCap,
      usedPct,
      projectedPct,
      dailyUsd: _toNumber(fc.dailyUsd, 0),
      basis: typeof fc.basis === 'string' ? fc.basis : '',
      articlesPerDay: _toNumber(fc.articlesPerDay, 0),
      searches,
      freeSearchesLeft,
      searchLimit,
      byDay,
      byModel,
      history,
      settings: {
        jpyPerUsd: _toNumber(st.jpyPerUsd, 0),
        safety: _toNumber(st.safety, 1),
        monthlySearchLimit: searchLimit,
      },
    };
  }

  function _normalizeRoi(raw) {
    const t = raw?.totals && typeof raw.totals === 'object' ? raw.totals : {};
    const a = raw?.account && typeof raw.account === 'object' ? raw.account : {};
    const mags = Array.isArray(raw?.magazines) ? raw.magazines : [];
    const costPerLikeJpy = t.costPerLikeJpy !== null && t.costPerLikeJpy !== undefined && Number.isFinite(Number(t.costPerLikeJpy))
      ? Number(t.costPerLikeJpy)
      : null;
    const followersStart = a.followersStart !== null && a.followersStart !== undefined && Number.isFinite(Number(a.followersStart))
      ? Number(a.followersStart)
      : null;
    const followersEnd = a.followersEnd !== null && a.followersEnd !== undefined && Number.isFinite(Number(a.followersEnd))
      ? Number(a.followersEnd)
      : null;
    const followersChange = a.followersChange !== null && a.followersChange !== undefined && Number.isFinite(Number(a.followersChange))
      ? Number(a.followersChange)
      : null;

    return {
      days: _toNumber(raw?.days, 28),
      totals: {
        costJpy: _toNumber(t.costJpy, 0),
        posts: _toNumber(t.posts, 0),
        likes: _toNumber(t.likes, 0),
        costPerLikeJpy,
      },
      account: {
        followersStart,
        followersEnd,
        followersChange,
      },
      magazines: mags.map((m) => ({
        name: String(m?.name || ''),
        status: String(m?.status || 'active'),
        why: String(m?.why || ''),
        published: _toNumber(m?.published, 0),
        attempts: _toNumber(m?.attempts, 0),
        failed: _toNumber(m?.failed, 0),
        skipped: _toNumber(m?.skipped, 0),
        posts: _toNumber(m?.posts, 0),
        likes: _toNumber(m?.likes, 0),
        costJpy: _toNumber(m?.costJpy, 0),
        costEstimated: Boolean(m?.costEstimated),
        verdict: String(m?.verdict || ''),
      })),
    };
  }

  function _normalizeModels(raw) {
    const available = Array.isArray(raw?.availableModels) ? raw.availableModels : [];
    const agents = Array.isArray(raw?.agents) ? raw.agents : [];
    return {
      textCatalog: available.map((m) => ({
        id: String(m?.id || ''),
        label: String(m?.label || m?.id || ''),
        inputPer1M: _toNumber(m?.inputPer1M, 0),
        outputPer1M: _toNumber(m?.outputPer1M, 0),
      })),
      imageCatalog: FIXED_IMAGE_MODEL_CATALOG.map((m) => ({ ...m })),
      agentAssignments: agents.map((a) => ({
        id: String(a?.id || ''),
        name: String(a?.name || a?.id || ''),
        defaultModel: a?.defaultModel ? String(a.defaultModel) : null,
        overrideModel: a?.overrideModel ? String(a.overrideModel) : null,
        effectiveModel: a?.effectiveModel ? String(a.effectiveModel) : (a?.overrideModel || a?.defaultModel || null),
        pinned: Boolean(a?.overrideModel),
      })),
    };
  }

  function _buildScheduleMap(rawSchedules) {
    const jobs = _normalizeList(rawSchedules, ['jobs', 'schedules', 'items']);
    const map = new Map();
    for (const j of jobs) {
      if (j && typeof j.type === 'string' && j.type) {
        map.set(j.type, j);
      }
    }
    return map;
  }

  function _classifyCheckTone(status, failed24h) {
    const st = String(status || 'never').toLowerCase();
    if (st === 'unavailable' || st === 'never') return 'idle';
    if (CHECK_BAD_STATUSES.has(st)) return 'bad';
    if (CHECK_WARN_STATUSES.has(st) || failed24h > 0) return 'warn';
    if (CHECK_OK_STATUSES.has(st)) return 'ok';
    return 'idle';
  }

  function _normalizeChecks(rawChecks, scheduleMap, { unavailable = false } = {}) {
    const rawList = unavailable ? [] : _normalizeList(rawChecks, ['checks', 'items']);
    const byType = new Map();
    for (const item of rawList) {
      if (item && typeof item.type === 'string' && item.type) {
        byType.set(item.type, item);
      }
    }

    const orderedTypes = CHECK_DEFS.map((d) => d.type);
    for (const type of byType.keys()) {
      if (!orderedTypes.includes(type)) orderedTypes.push(type);
    }

    const defByType = new Map(CHECK_DEFS.map((d) => [d.type, d]));
    let okCount = 0;
    let warnCount = 0;
    let badCount = 0;
    let neverCount = 0;

    const items = orderedTypes.map((type) => {
      const def = defByType.get(type);
      const raw = byType.get(type);
      const sched = scheduleMap ? scheduleMap.get(type) : null;
      const enabled = sched
        ? (sched.enabled ?? sched.schedule?.enabled ?? true) !== false
        : null;
      const nextRunAt = _toIso(sched?.nextRunAt ?? sched?.schedule?.nextRunAt);

      if (unavailable) {
        return {
          type,
          label: def?.label || type,
          cadence: def?.cadence || '',
          enabled,
          status: 'unavailable',
          tone: 'idle',
          lastRunAt: _toIso(sched?.lastQueuedAt),
          nextRunAt,
          summary: '点検 API 未配備（順次対応）',
          error: '',
          failed24h: 0,
        };
      }

      const status = typeof raw?.status === 'string' && raw.status ? raw.status : 'never';
      const failed24h = _toNumber(raw?.failed24h, 0);
      const tone = _classifyCheckTone(status, failed24h);
      if (tone === 'ok') okCount += 1;
      else if (tone === 'warn') warnCount += 1;
      else if (tone === 'bad') badCount += 1;
      else if (status === 'never') neverCount += 1;

      const summary = typeof raw?.result === 'string' && raw.result.trim()
        ? raw.result.trim()
        : (status === 'never' ? '未実行' : '');

      return {
        type,
        label: String(raw?.label || def?.label || type),
        cadence: String(raw?.cadence || def?.cadence || ''),
        enabled,
        status,
        tone,
        lastRunAt: _toIso(raw?.updatedAt ?? raw?.createdAt ?? sched?.lastQueuedAt),
        nextRunAt,
        summary,
        error: typeof raw?.error === 'string' ? raw.error : '',
        failed24h,
      };
    });

    return {
      okCount,
      warnCount,
      badCount,
      neverCount,
      unavailable,
      items,
    };
  }

  function _normalizeAlerts(rawInbox, rawFactChecks, rawApprovals, externalLinks) {
    const tandemHref = externalLinks.tandem;

    const inboxPending = _normalizeList(rawInbox, ['items', 'pending', 'inbox']).map((it) => ({
      id: String(it?.id || ''),
      kind: 'inbox',
      action: String(it?.action || it?.title || '未対応項目'),
      title: String(it?.action || it?.title || '未対応項目'),
      reason: String(it?.reason || ''),
      detail: String(it?.reason || ''),
      occurrences: _toNumber(it?.occurrences, 1),
      lastSeenAt: _toIso(it?.lastSeenAt ?? it?.updatedAt ?? it?.createdAt),
      severity: 'warn',
      href: tandemHref,
    }));

    const factChecks = _normalizeList(rawFactChecks, ['items', 'factChecks', 'open', 'runs']).map((fc) => {
      const counts = fc?.counts && typeof fc.counts === 'object' ? fc.counts : {};
      const unsupported = _toNumber(counts.unsupported, 0);
      const partial = _toNumber(counts.partial, 0);
      const severity = unsupported > 0 ? 'bad' : 'warn';
      const title = unsupported > 0
        ? `ファクトチェック: ${unsupported}件が出典と矛盾`
        : (partial > 0 ? `ファクトチェック: ${partial}件が裏づけ不足` : 'ファクトチェック要確認');
      return {
        id: String(fc?.id || fc?.newsDate || ''),
        kind: 'fact_check',
        newsDate: String(fc?.newsDate || ''),
        title,
        detail: String(fc?.remediation?.action || fc?.summary || ''),
        unsupported,
        partial,
        lastSeenAt: _toIso(fc?.updatedAt ?? fc?.createdAt),
        severity,
        href: tandemHref,
      };
    });

    const approvalsPending = _normalizeList(rawApprovals, ['items', 'approvals', 'pending']).map((a) => ({
      id: String(a?.id || ''),
      kind: 'approval',
      title: String(a?.title || a?.summary || a?.action || a?.type || '承認待ち'),
      detail: String(a?.reason || a?.summary || ''),
      lastSeenAt: _toIso(a?.updatedAt ?? a?.createdAt),
      severity: 'warn',
      href: tandemHref,
    }));

    const combined = [...factChecks, ...inboxPending, ...approvalsPending].sort((a, b) => {
      if (a.severity !== b.severity) return a.severity === 'bad' ? -1 : 1;
      const ta = _toMs(a.lastSeenAt);
      const tb = _toMs(b.lastSeenAt);
      return (Number.isFinite(tb) ? tb : 0) - (Number.isFinite(ta) ? ta : 0);
    });

    return {
      inboxPending,
      factChecks,
      approvalsPending,
      summary: {
        total: inboxPending.length + factChecks.length + approvalsPending.length,
        inboxPending: inboxPending.length,
        factCheckOpen: factChecks.length,
        approvalsPending: approvalsPending.length,
        hasCritical: factChecks.some((fc) => fc.severity === 'bad'),
        topItems: combined.slice(0, 5),
      },
    };
  }

  function _wsTargetLabel(job) {
    if (!job || typeof job !== 'object') return '';
    if (job.type === 'browser-check') {
      return String(job.params?.url || '').replace(/^https?:\/\//, '');
    }
    return `${job.type || ''} ${job.params?.repo || ''}`.trim();
  }

  function _normalizeWorkstations(raw, nowMs, { forbidden = false, failed = false } = {}) {
    if (forbidden || raw?.forbidden === true) {
      return {
        home: {
          state: 'forbidden',
          forbidden: true,
          name: null,
          lastSeenAt: null,
          summaryLine: 'Mac ワーカー閲覧権限なし',
        },
        detail: {
          forbidden: true,
          paused: false,
          state: 'forbidden',
          workstations: [],
          jobs: [],
          limits: { perRequesterDay: {}, queueMax: 10 },
          requesters: [],
        },
      };
    }

    if (failed) {
      return {
        home: {
          state: 'off',
          forbidden: false,
          name: null,
          lastSeenAt: null,
          summaryLine: 'Mac ワーカーの状態を取得できませんでした',
        },
        detail: {
          forbidden: false,
          paused: false,
          state: 'off',
          workstations: [],
          jobs: [],
          limits: { perRequesterDay: {}, queueMax: 10 },
          requesters: [],
        },
      };
    }

    const paused = raw?.paused === true;
    const rawList = Array.isArray(raw?.workstations) ? raw.workstations : [];
    const rawJobs = Array.isArray(raw?.jobs) ? raw.jobs : [];
    const limits = {
      perRequesterDay: raw?.limits?.perRequesterDay && typeof raw.limits.perRequesterDay === 'object'
        ? { ...raw.limits.perRequesterDay }
        : {},
      queueMax: _toNumber(raw?.limits?.queueMax, 10),
    };
    const requesters = Array.isArray(raw?.requesters) ? raw.requesters.map(String) : [];

    const classifyWs = (ws) => {
      if (ws?.status === 'revoked') return 'bad';
      if (paused || ws?.status === 'paused') return 'warn';
      const seenMs = _toMs(ws?.lastSeenAt);
      if (!(Number.isFinite(seenMs) && nowMs - seenMs <= WS_OFFLINE_MS)) return 'off';
      return 'ok';
    };

    const workstations = rawList.map((w) => ({
      id: String(w?.id || ''),
      name: String(w?.name || w?.id || ''),
      status: String(w?.status || ''),
      state: classifyWs(w),
      version: typeof w?.version === 'string' ? w.version : '',
      lastSeenAt: _toIso(w?.lastSeenAt),
    }));

    const jobs = rawJobs.map((j) => {
      const r = j?.result && typeof j.result === 'object' ? j.result : null;
      const errText = typeof j?.error === 'string' ? j.error : '';
      return {
        id: String(j?.id || ''),
        type: String(j?.type || ''),
        status: String(j?.status || ''),
        refused: j?.status === 'failed' && /^refused/.test(errText),
        target: _wsTargetLabel(j),
        url: typeof j?.params?.url === 'string' ? j.params.url : null,
        viewport: typeof (r?.viewport ?? j?.params?.viewport) === 'string'
          ? String(r?.viewport ?? j?.params?.viewport)
          : null,
        requestedBy: typeof j?.requestedBy === 'string' ? j.requestedBy : '',
        day: typeof j?.day === 'string' ? j.day : '',
        createdAt: _toIso(j?.createdAt),
        updatedAt: _toIso(j?.updatedAt),
        error: errText,
        result: r ? {
          httpStatus: r.httpStatus !== null && r.httpStatus !== undefined && Number.isFinite(Number(r.httpStatus))
            ? Number(r.httpStatus)
            : null,
          loadMs: r.loadMs !== null && r.loadMs !== undefined && Number.isFinite(Number(r.loadMs))
            ? Number(r.loadMs)
            : null,
          consoleErrors: Array.isArray(r.consoleErrors) ? r.consoleErrors.map(String) : [],
          failedRequests: Array.isArray(r.failedRequests) ? r.failedRequests.map(String) : [],
          blockedNavigations: Array.isArray(r.blockedNavigations) ? r.blockedNavigations.map(String) : [],
          screenshotUrl: _safeHttpsUrl(r.screenshotUrl),
        } : null,
      };
    });

    const primary = workstations.find((w) => w.status !== 'revoked') ?? workstations[0] ?? null;
    if (!primary) {
      return {
        home: {
          state: 'unregistered',
          forbidden: false,
          name: null,
          lastSeenAt: null,
          summaryLine: 'Mac 未登録',
        },
        detail: {
          forbidden: false,
          paused,
          state: 'unregistered',
          workstations,
          jobs,
          limits,
          requesters,
        },
      };
    }

    const state = primary.state;
    const active = jobs.filter((j) => j.status === 'queued' || j.status === 'claimed' || j.status === 'running');
    const running = active.find((j) => j.status === 'running' || j.status === 'claimed') ?? null;
    const queued = active.filter((j) => j.status === 'queued').length;
    const lastFinished = jobs.find((j) => ['done', 'failed', 'expired', 'cancelled'].includes(j.status)) ?? null;

    let summaryLine = '';
    if (state === 'bad') {
      summaryLine = 'トークン失効済み（Tandem で対応）';
    } else if (state === 'warn') {
      summaryLine = queued > 0 ? `一時停止中 · 待機 ${queued}件` : '一時停止中';
    } else if (state === 'off') {
      summaryLine = primary.lastSeenAt
        ? `オフライン · 最終応答 ${_relTimeJa(primary.lastSeenAt, nowMs)}`
        : 'オフライン · 通信記録なし';
    } else if (running) {
      summaryLine = `${WS_JOB_LABELS[running.status] || '実行中'} · ${running.target}${queued ? ` · 待機 ${queued}件` : ''}`;
    } else if (queued > 0) {
      summaryLine = `待機中 ${queued}件 · ${active[0]?.target || ''}`.trim();
    } else if (lastFinished) {
      const ago = _relTimeJa(lastFinished.updatedAt, nowMs);
      if (lastFinished.refused) {
        summaryLine = `前回 ${ago} · 拒否 · ${lastFinished.target}`;
      } else if (lastFinished.status === 'done') {
        const http = lastFinished.result?.httpStatus;
        summaryLine = `前回 ${ago} · ${lastFinished.target} · ${http ? `HTTP ${http}` : '完了'}`;
      } else {
        const st = WS_JOB_LABELS[lastFinished.status] || lastFinished.status;
        summaryLine = `前回 ${ago} · ${st} · ${lastFinished.target}`;
      }
    } else {
      summaryLine = `最終応答 ${_relTimeJa(primary.lastSeenAt, nowMs)} · まだ実行されていません`;
    }

    return {
      home: {
        state,
        forbidden: false,
        name: primary.name,
        lastSeenAt: primary.lastSeenAt,
        summaryLine,
      },
      detail: {
        forbidden: false,
        paused,
        state,
        workstations,
        jobs,
        limits,
        requesters,
      },
    };
  }

  function _normalizeAgentBadge(rawPipelines, externalLinks, { failed = false } = {}) {
    if (failed) {
      return {
        state: 'unknown',
        badCount: 0,
        pausedCount: 0,
        totalPipelines: 0,
        href: externalLinks.agt1,
      };
    }
    const list = Array.isArray(rawPipelines?.pipelines) ? rawPipelines.pipelines : [];
    let badCount = 0;
    let pausedCount = 0;
    for (const p of list) {
      const isPaused = Boolean(p?.paused) || p?.enabled === false;
      if (isPaused) {
        pausedCount += 1;
        continue;
      }
      const er = p?.errorRate7d && typeof p.errorRate7d === 'object' ? p.errorRate7d : {};
      const lastFailed = PIPELINE_FAILED_STATUSES.has(p?.lastRun?.status);
      const highErrorRate = _toNumber(er.total, 0) >= 3 && _toNumber(er.rate, 0) >= 0.2;
      if (lastFailed || highErrorRate) badCount += 1;
    }
    const state = badCount > 0 ? 'bad' : (pausedCount > 0 ? 'warn' : 'ok');
    return {
      state,
      badCount,
      pausedCount,
      totalPipelines: list.length,
      href: externalLinks.agt1,
    };
  }

  function computeOverallSignal({ budget, checks, alerts, mac, agentBadge, errors = [] }) {
    if (budget?.capReached) return 'bad';
    if ((checks?.badCount ?? 0) > 0) return 'bad';
    if (mac?.state === 'bad') return 'bad';
    if (alerts?.hasCritical) return 'bad';

    const cap = _toNumber(budget?.capJpy, 0);
    const spent = _toNumber(budget?.spentJpy, 0);
    const projected = _toNumber(budget?.projectedJpy, 0);
    const searchLimit = _toNumber(budget?.searchLimit, 0);
    const searches = _toNumber(budget?.searches, 0);

    if (cap > 0 && (projected > cap || spent / cap >= 0.85)) return 'warn';
    if (searchLimit > 0 && searches >= searchLimit) return 'warn';
    if ((checks?.warnCount ?? 0) > 0) return 'warn';
    if ((alerts?.total ?? 0) > 0) return 'warn';
    if (mac?.state === 'warn' || mac?.state === 'off') return 'warn';
    if (agentBadge?.state === 'bad') return 'warn';
    if (Array.isArray(errors) && errors.length > 0) return 'warn';
    // A check that never ran (or a checks API we cannot read) is not "healthy": say we cannot tell.
    if (checks?.unavailable || (checks?.neverCount ?? 0) > 0) return 'unknown';

    return 'ok';
  }

  /* ── Client factory ────────────────────────────────────── */

  function createOpsClient(env = {}) {
    const endpoints = Object.freeze({ ...ENDPOINTS, ...(env.endpoints || {}) });
    const externalLinks = Object.freeze({ ...EXTERNAL_LINKS, ...(env.externalLinks || {}) });
    const getFetch = () => env.fetch || (typeof fetch === 'function' ? fetch : null);
    const getStorage = () => {
      if ('storage' in env) return env.storage;
      return typeof localStorage !== 'undefined' ? localStorage : null;
    };
    const getLocation = () => {
      if ('location' in env) return env.location;
      return typeof location !== 'undefined' ? location : null;
    };
    const getHistory = () => {
      if ('history' in env) return env.history;
      return typeof history !== 'undefined' ? history : null;
    };
    const getNow = () => (typeof env.now === 'function' ? env.now() : Date.now());

    function _storageGet(key) {
      const s = getStorage();
      if (!s) return '';
      try { return s.getItem(key) || ''; } catch { return ''; }
    }

    function _storageSet(key, value) {
      const s = getStorage();
      if (!s) return;
      try { s.setItem(key, value); } catch { /* ignore quota/privacy errors */ }
    }

    function _storageRemove(key) {
      const s = getStorage();
      if (!s) return;
      try { s.removeItem(key); } catch { /* ignore */ }
    }

    function _searchParams() {
      const loc = getLocation();
      if (!loc) return new URLSearchParams('');
      if (typeof loc.search === 'string') return new URLSearchParams(loc.search);
      if (typeof loc.href === 'string') {
        try { return new URL(loc.href).searchParams; } catch { return new URLSearchParams(''); }
      }
      return new URLSearchParams('');
    }

    function resolveApiBase() {
      if ('apiBase' in env) return _stripTrailingSlashes(env.apiBase);
      const fromQuery = _normalizeHttpOrigin(_searchParams().get('api'));
      if (fromQuery) {
        _storageSet(STORAGE_KEYS.apiBase, fromQuery);
        return fromQuery;
      }
      const fromStorage = _normalizeHttpOrigin(_storageGet(STORAGE_KEYS.apiBase));
      if (fromStorage) return fromStorage;
      return DEFAULT_API_BASE;
    }

    function captureAuthToken() {
      const params = _searchParams();
      const token = params.get('token');
      if (!token) return '';
      _storageSet(STORAGE_KEYS.jwt, token);
      const loc = getLocation();
      const hist = getHistory();
      if (loc && typeof loc.href === 'string' && hist && typeof hist.replaceState === 'function') {
        try {
          const clean = new URL(loc.href);
          clean.searchParams.delete('token');
          hist.replaceState({}, '', clean.toString());
        } catch { /* ignore malformed URL */ }
      }
      return token;
    }

    function getToken() {
      return _storageGet(STORAGE_KEYS.jwt);
    }

    function clearToken() {
      _storageRemove(STORAGE_KEYS.jwt);
    }

    function authHeaders() {
      const jwt = getToken();
      return jwt ? { Authorization: `Bearer ${jwt}` } : {};
    }

    function buildApiUrl(path) {
      const p = String(path || '');
      if (/^https?:\/\//i.test(p)) return p;
      const base = resolveApiBase();
      return `${base}${p}`;
    }

    function buildLoginUrl(returnUrl) {
      const base = resolveApiBase();
      if (!base) return '';
      const rawReturn = returnUrl !== undefined ? returnUrl : (getLocation()?.href || '');
      const cleanReturn = _stripTokenParam(rawReturn);
      return `${base}/auth/login?return=${encodeURIComponent(cleanReturn)}`;
    }

    async function _getJson(path, { allow403AsForbidden = false, allow404AsUnavailable = false } = {}) {
      const fetchFn = getFetch();
      if (typeof fetchFn !== 'function') {
        const err = new Error('fetch is not available');
        err.status = 0;
        throw err;
      }
      const res = await fetchFn(buildApiUrl(path), {
        method: 'GET',
        headers: authHeaders(),
      });
      const data = await res.json().catch(() => ({}));

      if (res.status === 401) {
        clearToken();
        const err = new Error(data.error || 'ログインが必要です');
        err.status = 401;
        err.unauthorized = true;
        err.loginUrl = buildLoginUrl();
        throw err;
      }
      if (res.status === 403) {
        if (allow403AsForbidden) {
          return { status: 403, forbidden: true, unavailable: false, data: { forbidden: true } };
        }
        const err = new Error(data.error || 'このアプリへのアクセス権限がありません');
        err.status = 403;
        err.forbidden = true;
        err.loginUrl = buildLoginUrl();
        throw err;
      }
      if (res.status === 404 && allow404AsUnavailable) {
        return { status: 404, forbidden: false, unavailable: true, data: null };
      }
      if (!res.ok) {
        const err = new Error(data.error || `HTTP ${res.status}`);
        err.status = res.status;
        throw err;
      }
      return { status: res.status, forbidden: false, unavailable: false, data };
    }

    function _recordFailure(errors, authState, source, reason) {
      const status = _toNumber(reason?.status, 0);
      const message = _errorMessage(reason);
      errors.push({ source, status, message });
      if (reason?.unauthorized || status === 401) {
        authState.error = {
          status: 401,
          unauthorized: true,
          forbidden: false,
          loginUrl: reason?.loginUrl || buildLoginUrl(),
          message,
        };
      } else if (!authState.error && (reason?.forbidden || status === 403)) {
        authState.error = {
          status: 403,
          unauthorized: false,
          forbidden: true,
          loginUrl: reason?.loginUrl || buildLoginUrl(),
          message,
        };
      }
    }

    async function verifyAuth() {
      resolveApiBase();
      captureAuthToken();

      const base = resolveApiBase();
      if (!base) {
        return {
          ok: true,
          status: 200,
          unauthorized: false,
          forbidden: false,
          user: null,
          loginUrl: null,
          reason: 'local_dev',
        };
      }

      if (!getToken()) {
        return {
          ok: false,
          status: 401,
          unauthorized: true,
          forbidden: false,
          user: null,
          loginUrl: buildLoginUrl(),
          reason: 'missing_token',
          error: 'ログインが必要です',
        };
      }

      const fetchFn = getFetch();
      if (typeof fetchFn !== 'function') {
        return {
          ok: false,
          status: 0,
          unauthorized: false,
          forbidden: false,
          user: null,
          loginUrl: null,
          reason: 'network_error',
          error: 'fetch is not available',
        };
      }

      try {
        const res = await fetchFn(buildApiUrl(endpoints.authVerify), {
          method: 'GET',
          headers: authHeaders(),
        });
        const data = await res.json().catch(() => ({}));

        if (res.status === 401) {
          clearToken();
          return {
            ok: false,
            status: 401,
            unauthorized: true,
            forbidden: false,
            user: null,
            loginUrl: buildLoginUrl(),
            reason: 'unauthorized',
            error: data.error || 'セッションの有効期限が切れました',
          };
        }
        if (res.status === 403) {
          return {
            ok: false,
            status: 403,
            unauthorized: false,
            forbidden: true,
            user: null,
            loginUrl: buildLoginUrl(),
            reason: 'forbidden',
            error: data.error || 'このアプリへのアクセス権限がありません',
          };
        }
        if (!res.ok) {
          return {
            ok: false,
            status: res.status,
            unauthorized: false,
            forbidden: false,
            user: null,
            loginUrl: null,
            reason: 'http_error',
            error: data.error || `HTTP ${res.status}`,
          };
        }

        const user = data?.user ?? data ?? null;
        if (user?.role === 'public') {
          return {
            ok: false,
            status: 403,
            unauthorized: false,
            forbidden: true,
            user: null,
            loginUrl: buildLoginUrl(),
            reason: 'forbidden',
            error: 'このアカウントには管理者権限がありません',
          };
        }

        return {
          ok: true,
          status: res.status,
          unauthorized: false,
          forbidden: false,
          user,
          loginUrl: null,
          reason: 'ok',
        };
      } catch (err) {
        return {
          ok: false,
          status: 0,
          unauthorized: false,
          forbidden: false,
          user: null,
          loginUrl: null,
          reason: 'network_error',
          error: _errorMessage(err),
        };
      }
    }

    async function fetchHome() {
      const nowMs = getNow();
      const fetchedAt = new Date(nowMs).toISOString();
      const errors = [];
      const authState = { error: null };

      const [spendRes, checksRes, inboxRes, factCheckRes, approvalsRes, wsRes, pipelinesRes] = await Promise.allSettled([
        _getJson(endpoints.spend),
        _getJson(endpoints.opsChecks, { allow404AsUnavailable: true }),
        _getJson(endpoints.inboxPending),
        _getJson(endpoints.factCheckOpen),
        _getJson(endpoints.approvalsPending),
        _getJson(endpoints.workstations, { allow403AsForbidden: true }),
        _getJson(endpoints.pipelines),
      ]);

      let spendNorm;
      if (spendRes.status === 'fulfilled') {
        spendNorm = _normalizeSpend(spendRes.value.data);
      } else {
        _recordFailure(errors, authState, 'spend', spendRes.reason);
        spendNorm = _normalizeSpend(null);
      }

      let checks;
      if (checksRes.status === 'fulfilled') {
        checks = _normalizeChecks(checksRes.value.data, null, { unavailable: checksRes.value.unavailable });
      } else {
        _recordFailure(errors, authState, 'opsChecks', checksRes.reason);
        checks = _normalizeChecks(null, null, { unavailable: true });
      }

      const inboxRaw = inboxRes.status === 'fulfilled'
        ? inboxRes.value.data
        : (_recordFailure(errors, authState, 'inbox', inboxRes.reason), null);
      const factRaw = factCheckRes.status === 'fulfilled'
        ? factCheckRes.value.data
        : (_recordFailure(errors, authState, 'factChecks', factCheckRes.reason), null);
      const approvalsRaw = approvalsRes.status === 'fulfilled'
        ? approvalsRes.value.data
        : (_recordFailure(errors, authState, 'approvals', approvalsRes.reason), null);
      const alertsAll = _normalizeAlerts(inboxRaw, factRaw, approvalsRaw, externalLinks);

      let wsNorm;
      if (wsRes.status === 'fulfilled') {
        wsNorm = _normalizeWorkstations(wsRes.value.data, nowMs, { forbidden: wsRes.value.forbidden });
      } else {
        _recordFailure(errors, authState, 'workstations', wsRes.reason);
        wsNorm = _normalizeWorkstations(null, nowMs, { failed: true });
      }

      let agentBadge;
      if (pipelinesRes.status === 'fulfilled') {
        agentBadge = _normalizeAgentBadge(pipelinesRes.value.data, externalLinks);
      } else {
        _recordFailure(errors, authState, 'pipelines', pipelinesRes.reason);
        agentBadge = _normalizeAgentBadge(null, externalLinks, { failed: true });
      }

      const budget = {
        month: spendNorm.month,
        spentJpy: spendNorm.spentJpy,
        capJpy: spendNorm.capJpy,
        remainingJpy: spendNorm.remainingJpy,
        projectedJpy: spendNorm.projectedJpy,
        billedJpyAtMost: spendNorm.billedJpyAtMost,
        capReached: spendNorm.capReached,
        projectedOverCap: spendNorm.projectedOverCap,
        capHitDay: spendNorm.capHitDay,
        usedPct: spendNorm.usedPct,
        projectedPct: spendNorm.projectedPct,
        searches: spendNorm.searches,
        freeSearchesLeft: spendNorm.freeSearchesLeft,
        searchLimit: spendNorm.searchLimit,
        heldUsd: spendNorm.heldUsd,
      };

      const signal = computeOverallSignal({
        budget,
        checks,
        alerts: alertsAll.summary,
        mac: wsNorm.home,
        agentBadge,
        errors,
      });

      return {
        fetchedAt,
        signal,
        budget,
        checks,
        alerts: {
          total: alertsAll.summary.total,
          inboxPending: alertsAll.summary.inboxPending,
          factCheckOpen: alertsAll.summary.factCheckOpen,
          approvalsPending: alertsAll.summary.approvalsPending,
          topItems: alertsAll.summary.topItems,
        },
        mac: wsNorm.home,
        agentBadge,
        errors,
        authError: authState.error,
      };
    }

    async function fetchCostAndModels() {
      const nowMs = getNow();
      const fetchedAt = new Date(nowMs).toISOString();
      const errors = [];
      const authState = { error: null };

      const [spendRes, roiRes, modelsRes] = await Promise.allSettled([
        _getJson(endpoints.spend),
        _getJson(endpoints.spendRoi),
        _getJson(endpoints.agentModels),
      ]);

      const spend = spendRes.status === 'fulfilled'
        ? _normalizeSpend(spendRes.value.data)
        : (_recordFailure(errors, authState, 'spend', spendRes.reason), _normalizeSpend(null));

      const roi = roiRes.status === 'fulfilled'
        ? _normalizeRoi(roiRes.value.data)
        : (_recordFailure(errors, authState, 'spendRoi', roiRes.reason), _normalizeRoi(null));

      const models = modelsRes.status === 'fulfilled'
        ? _normalizeModels(modelsRes.value.data)
        : (_recordFailure(errors, authState, 'agentModels', modelsRes.reason), _normalizeModels(null));

      return {
        fetchedAt,
        spend,
        roi,
        models,
        storage: { ...FIXED_STORAGE_INFO },
        infra: {
          mode: FIXED_GCP_INFRA_ESTIMATE.mode,
          monthlyJpy: FIXED_GCP_INFRA_ESTIMATE.monthlyJpy,
          monthlyNote: FIXED_GCP_INFRA_ESTIMATE.monthlyNote,
          items: FIXED_GCP_INFRA_ESTIMATE.items.map((item) => ({ ...item })),
        },
        errors,
        authError: authState.error,
      };
    }

    async function fetchMonitoringAndMac() {
      const nowMs = getNow();
      const fetchedAt = new Date(nowMs).toISOString();
      const errors = [];
      const authState = { error: null };

      const [checksRes, schedulesRes, inboxRes, factCheckRes, approvalsRes, wsRes, accessRes] = await Promise.allSettled([
        _getJson(endpoints.opsChecks, { allow404AsUnavailable: true }),
        _getJson(endpoints.jobSchedules),
        _getJson(endpoints.inboxPending),
        _getJson(endpoints.factCheckOpen),
        _getJson(endpoints.approvalsPending),
        _getJson(endpoints.workstations, { allow403AsForbidden: true }),
        _getJson(endpoints.dashboardAccess),
      ]);

      const scheduleMap = schedulesRes.status === 'fulfilled'
        ? _buildScheduleMap(schedulesRes.value.data)
        : (_recordFailure(errors, authState, 'jobSchedules', schedulesRes.reason), new Map());

      let checksNorm;
      if (checksRes.status === 'fulfilled') {
        checksNorm = _normalizeChecks(checksRes.value.data, scheduleMap, { unavailable: checksRes.value.unavailable });
      } else {
        _recordFailure(errors, authState, 'opsChecks', checksRes.reason);
        checksNorm = _normalizeChecks(null, scheduleMap, { unavailable: true });
      }

      const inboxRaw = inboxRes.status === 'fulfilled'
        ? inboxRes.value.data
        : (_recordFailure(errors, authState, 'inbox', inboxRes.reason), null);
      const factRaw = factCheckRes.status === 'fulfilled'
        ? factCheckRes.value.data
        : (_recordFailure(errors, authState, 'factChecks', factCheckRes.reason), null);
      const approvalsRaw = approvalsRes.status === 'fulfilled'
        ? approvalsRes.value.data
        : (_recordFailure(errors, authState, 'approvals', approvalsRes.reason), null);
      const alertsAll = _normalizeAlerts(inboxRaw, factRaw, approvalsRaw, externalLinks);

      let wsNorm;
      if (wsRes.status === 'fulfilled') {
        wsNorm = _normalizeWorkstations(wsRes.value.data, nowMs, { forbidden: wsRes.value.forbidden });
      } else {
        _recordFailure(errors, authState, 'workstations', wsRes.reason);
        wsNorm = _normalizeWorkstations(null, nowMs, { failed: true });
      }

      const allowedUsers = accessRes.status === 'fulfilled'
        ? _normalizeList(accessRes.value.data, ['allowedUsers', 'users']).map(String)
        : (_recordFailure(errors, authState, 'dashboardAccess', accessRes.reason), []);

      return {
        fetchedAt,
        checksUnavailable: checksNorm.unavailable,
        checks: checksNorm.items,
        alerts: {
          inboxPending: alertsAll.inboxPending,
          factChecks: alertsAll.factChecks,
          approvalsPending: alertsAll.approvalsPending,
        },
        mac: wsNorm.detail,
        access: {
          allowedUsers,
        },
        errors,
        authError: authState.error,
      };
    }

    return Object.freeze({
      ENDPOINTS: endpoints,
      EXTERNAL_LINKS: externalLinks,
      resolveApiBase,
      captureAuthToken,
      getToken,
      clearToken,
      authHeaders,
      buildApiUrl,
      buildLoginUrl,
      verifyAuth,
      fetchHome,
      fetchCostAndModels,
      fetchMonitoringAndMac,
    });
  }

  const defaultClient = createOpsClient();
  if (typeof window !== 'undefined' && window.location && typeof localStorage !== 'undefined') {
    defaultClient.resolveApiBase();
    defaultClient.captureAuthToken();
  }

  return Object.freeze({
    DEFAULT_API_BASE,
    STORAGE_KEYS,
    ENDPOINTS,
    EXTERNAL_LINKS,
    CHECK_DEFS,
    FIXED_IMAGE_MODEL_CATALOG,
    FIXED_STORAGE_INFO,
    FIXED_GCP_INFRA_ESTIMATE,
    createOpsClient,
    computeOverallSignal,
    resolveApiBase: (...args) => defaultClient.resolveApiBase(...args),
    captureAuthToken: (...args) => defaultClient.captureAuthToken(...args),
    getToken: (...args) => defaultClient.getToken(...args),
    clearToken: (...args) => defaultClient.clearToken(...args),
    authHeaders: (...args) => defaultClient.authHeaders(...args),
    buildApiUrl: (...args) => defaultClient.buildApiUrl(...args),
    buildLoginUrl: (...args) => defaultClient.buildLoginUrl(...args),
    verifyAuth: (...args) => defaultClient.verifyAuth(...args),
    fetchHome: (...args) => defaultClient.fetchHome(...args),
    fetchCostAndModels: (...args) => defaultClient.fetchCostAndModels(...args),
    fetchMonitoringAndMac: (...args) => defaultClient.fetchMonitoringAndMac(...args),
  });
})();

if (typeof window !== 'undefined') {
  window.OpsClient = OpsClient;
}
if (typeof globalThis !== 'undefined') {
  globalThis.OpsClient = OpsClient;
}
