/* exported OpsUI */
/* ═══════════════════════════════════════════════════════════
   ops/ops.js — Hachi Ops (SYS1) three read-only screens.

   Home · Cost and models · Monitoring and Mac, in the glass look the owner chose (D4) and laid
   out as the M2.4 prototype (projects/sys1/mockups/prototype.html).

   - Data comes only from OpsClient (ops/api-client.js), already normalised; this file never
     sees an HTTP path or a raw hachi-core payload (SPEC-THIN-BUILD §3.1).
   - View only (D1): no forms, no buttons that change anything. Every "what to do about it" row
     links out to Tandem, where decisions are made.
   - The render functions are pure (view model in, HTML string out) so scripts/smoke-ops.js can
     run them against empty, failed and over-cap data without a browser.
   ═══════════════════════════════════════════════════════════ */

const OpsUI = (function () {
  const TZ = 'Asia/Tokyo';
  const TAB_DEFS = [
    { id: 'home', label: 'ホーム' },
    { id: 'cost', label: '費用とモデル' },
    { id: 'monitor', label: '監視・Mac' },
  ];
  const REFRESH_MS = 60_000;

  /* ── Formatting ───────────────────────────────────────── */

  function escHtml(s) {
    return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  function num(n) {
    const v = Number(n);
    return Number.isFinite(v) ? Math.round(v).toLocaleString('ja-JP') : '0';
  }

  function yen(n) {
    return `¥${num(n)}`;
  }

  function pct(n) {
    const v = Number(n);
    if (!Number.isFinite(v)) return 0;
    return Math.max(0, Math.min(100, Math.round(v)));
  }

  function _parts(iso) {
    const d = new Date(iso);
    if (!iso || Number.isNaN(d.getTime())) return null;
    const p = {};
    for (const x of new Intl.DateTimeFormat('ja-JP', {
      timeZone: TZ, month: 'numeric', day: 'numeric', hour: 'numeric', minute: '2-digit', hourCycle: 'h23',
    }).formatToParts(d)) p[x.type] = x.value;
    return p;
  }

  // "12/24 9:40"
  function fmtWhen(iso) {
    const p = _parts(iso);
    return p ? `${p.month}/${p.day} ${p.hour}:${p.minute}` : '—';
  }

  function monthLabel(ym) {
    const m = /^(\d{4})-(\d{2})/.exec(String(ym || ''));
    return m ? `${Number(m[2])}月` : '';
  }

  function monthTitle(ym) {
    const m = /^(\d{4})-(\d{2})/.exec(String(ym || ''));
    return m ? `${m[1]}年${Number(m[2])}月` : '';
  }

  /* ── Small building blocks ────────────────────────────── */

  const TONE_CLASS = { ok: 'ok', warn: 'warn', bad: 'bad', idle: 'muted', off: 'warn', unknown: 'muted' };

  function tone(t, text) {
    return `<span class="${TONE_CLASS[t] || 'muted'}">${escHtml(text)}</span>`;
  }

  function bar(usedPct, markPct, thin) {
    const mark = Number.isFinite(Number(markPct)) && Number(markPct) > 0
      ? `<b style="left:${pct(markPct)}%"></b>`
      : '';
    return `<div class="bar${thin ? ' thin' : ''}"><i style="width:${pct(usedPct)}%"></i>${mark}</div>`;
  }

  function header(title, sub, links) {
    return `<div class="hd"><div class="hd-l"><h1>${escHtml(title)}</h1><div class="sub">${escHtml(sub)}</div></div>`
      + `<a class="dash-go" href="${escHtml(links.dash)}">Dash ›</a></div>`;
  }

  function tandemLink(text, links) {
    return `<a class="card link" href="${escHtml(links.tandem)}" target="_blank" rel="noopener">`
      + `<span>${escHtml(text)}</span><span class="go">Tandem で見る ›</span></a>`;
  }

  const SOURCE_LABELS = {
    spend: '費用', spendRoi: 'マガジン別 ROI', agentModels: 'モデル', opsChecks: '定期点検',
    jobSchedules: '定期実行の予定', inbox: '受信箱', factChecks: 'ファクトチェック', approvals: '承認待ち',
    workstations: 'Mac ワーカー', pipelines: 'エージェント', dashboardAccess: 'ログイン許可',
  };

  function errorsCard(errors) {
    if (!Array.isArray(errors) || !errors.length) return '';
    const names = [...new Set(errors.map((e) => SOURCE_LABELS[e.source] || e.source))].join('・');
    return `<div class="card note-card"><div class="lb">${tone('warn', '一部を読み込めませんでした')}</div>`
      + `<div class="m">${escHtml(names)}。ほかの表示はそのまま使えます。</div></div>`;
  }

  /* ── Status words ─────────────────────────────────────── */

  const SIGNAL = {
    ok: { word: '正常', cls: 'ok' },
    warn: { word: '注意あり', cls: 'warn' },
    bad: { word: '異常あり', cls: 'bad' },
    unknown: { word: '確認できません', cls: 'unknown' },
  };

  const MAC_STATE = {
    ok: { word: 'オンライン', tone: 'ok' },
    warn: { word: '一時停止中', tone: 'warn' },
    off: { word: 'オフライン', tone: 'warn' },
    bad: { word: '失効', tone: 'bad' },
    unregistered: { word: '未登録', tone: 'idle' },
    forbidden: { word: '閲覧権限なし', tone: 'idle' },
  };

  function checkWord(item) {
    if (item.tone === 'bad') return item.failed24h > 0 ? `失敗（24h ${item.failed24h} 件）` : '失敗';
    if (item.tone === 'warn') return item.failed24h > 0 ? `注意（24h 失敗 ${item.failed24h}）` : '注意';
    if (item.tone === 'ok') return '正常';
    return item.status === 'never' ? '未実行' : '—';
  }

  /* ── Screen 1: Home ───────────────────────────────────── */

  function renderHome(vm, links) {
    const b = vm.budget || {};
    const checks = vm.checks || { items: [] };
    const alerts = vm.alerts || {};
    const mac = vm.mac || {};
    const agent = vm.agentBadge || {};
    const sig = SIGNAL[vm.signal] || SIGNAL.warn;

    const badN = (checks.badCount || 0) + (b.capReached ? 1 : 0) + (mac.state === 'bad' ? 1 : 0);
    const warnN = (checks.warnCount || 0) + (alerts.total || 0);

    const capLine = b.capJpy > 0 ? `上限 ${yen(b.capJpy)} ›` : '上限なし ›';
    const budgetState = b.capReached
      ? tone('bad', '上限に到達')
      : (b.projectedOverCap
        ? tone('warn', b.capHitDay ? `${b.capHitDay}日に上限の見込み` : '月末に上限超えの見込み')
        : `<span>月末予測 ${pct(b.projectedPct)}%</span>`);

    const checkRows = checks.unavailable
      ? `<div class="li"><span>点検の結果</span>${tone('idle', 'まだ取れません（準備中）')}</div>`
      : (checks.items || []).map((it) => `<div class="li"><span>${escHtml(it.label)}</span>${tone(it.tone, checkWord(it))}</div>`).join('');

    const macState = MAC_STATE[mac.state] || MAC_STATE.off;

    const top = (alerts.topItems || []).slice(0, 3)
      .map((a) => `<span class="li-sub">・${escHtml(a.title)}</span>`).join('');
    const agentText = agent.state === 'unknown'
      ? 'エージェント（別アプリ） 状態を取れません'
      : `エージェント（別アプリ） 要確認 ${num(agent.badCount)} 件`;

    return `<section class="screen">`
      + header('Hachi 運用', `${fmtWhen(vm.fetchedAt)} 更新 · 見るだけ`, links)
      + `<div class="card sig"><div class="dot ${sig.cls}"></div><div><div class="big">${sig.word}</div>`
      + `<div class="m">注意 ${num(warnN)} 件 · 異常 ${num(badN)} 件${vm.signal === 'unknown' ? (checks.unavailable ? ' · 点検の結果を取れません' : ` · 未実行の点検 ${num(checks.neverCount)} 件`) : ''}</div></div></div>`
      + errorsCard(vm.errors)
      + `<a class="card" href="#cost"><div class="row"><span class="lb">今月の AI 費用</span><span class="lb2">${capLine}</span></div>`
      + `<div class="num">${yen(b.spentJpy)}<small> / 予測 ${yen(b.projectedJpy)}</small></div>`
      + bar(b.usedPct, b.capJpy > 0 ? b.projectedPct : 0)
      + `<div class="row m"><span>${pct(b.usedPct)}% 使用</span>${budgetState}</div>`
      + `<div class="sep"></div><div class="row"><span class="lb">検索の無料枠</span><span class="v">${num(b.searches)} / ${num(b.searchLimit)}</span></div>`
      + bar(b.searchLimit > 0 ? (b.searches / b.searchLimit) * 100 : 0, 0, true)
      + `</a>`
      + `<a class="card" href="#monitor"><div class="row"><span class="lb">定期点検</span><span class="lb2">詳細 ›</span></div>${checkRows}</a>`
      + `<a class="card" href="#monitor"><div class="row"><span class="lb">Mac ワーカー</span>${tone(macState.tone, `${macState.word} ›`)}</div>`
      + `<div class="m">${escHtml(mac.summaryLine || '')}</div></a>`
      + `<a class="card link" href="${escHtml(links.tandem)}" target="_blank" rel="noopener">`
      + `<span>対応が要るもの ${num(alerts.total)} 件${top}</span><span class="go">Tandem で見る ›</span></a>`
      + `<a class="card link" href="${escHtml(agent.href || links.agt1)}"><span>${escHtml(agentText)}</span><span class="go">開く ›</span></a>`
      + `</section>`;
  }

  /* ── Screen 2: Cost and models ────────────────────────── */

  function historyChart(spend) {
    const cur = { month: spend.month, spentJpy: spend.spentJpy };
    const past = (spend.history || []).filter((h) => h.month && h.month !== spend.month)
      .sort((a, b) => a.month.localeCompare(b.month)).slice(-5);
    const cols = spend.month ? [...past, cur] : past;
    if (!cols.length) return '';
    const max = Math.max(1, ...cols.map((c) => c.spentJpy));
    return `<div class="chart">${cols.map((c) => {
      const h = Math.max(3, Math.round((c.spentJpy / max) * 40));
      return `<div class="col${c === cur ? ' cur' : ''}"><i style="height:${h}px"></i><span>${escHtml(monthLabel(c.month))}</span></div>`;
    }).join('')}</div>`;
  }

  function verdictTone(v) {
    if (/良|続け|keep|good/i.test(v)) return 'ok';
    if (/見直|止め|停止|悪|review|stop|cut/i.test(v)) return 'warn';
    return 'idle';
  }

  function renderCost(vm, links) {
    const s = vm.spend || {};
    const roi = vm.roi || { totals: {}, magazines: [] };
    const models = vm.models || { textCatalog: [], imageCatalog: [], agentAssignments: [] };
    const infra = vm.infra || { items: [] };
    const storage = vm.storage || {};

    const catalog = new Map((models.textCatalog || []).map((m) => [m.id, m]));
    const usersOf = (modelId) => (models.agentAssignments || [])
      .filter((a) => a.effectiveModel === modelId).map((a) => a.name);

    const byModel = [...(s.byModel || [])].sort((a, b) => b.jpy - a.jpy).slice(0, 6);
    const modelRows = byModel.length
      ? byModel.map((m) => {
        const cat = catalog.get(m.model);
        const users = usersOf(m.model);
        const subParts = [];
        if (users.length) subParts.push(users.length > 3 ? `${users.slice(0, 3).join('・')} ほか ${users.length - 3}` : users.join('・'));
        if (cat && (cat.inputPer1M || cat.outputPer1M)) subParts.push(`入力 $${cat.inputPer1M} / 出力 $${cat.outputPer1M}（100万語）`);
        if (m.images) subParts.push(`画像 ${num(m.images)} 枚`);
        else if (m.calls) subParts.push(`${num(m.calls)} 回`);
        return `<div class="li"><span>${escHtml(cat?.label || m.model || '不明')}`
          + `<span class="li-sub">${escHtml(subParts.join(' · '))}</span></span><span class="v">${yen(m.jpy)}</span></div>`;
      }).join('')
      : '<div class="m">今月の利用はまだありません。</div>';
    const imagePrices = (models.imageCatalog || []).map((m) => m.priceText).join('・');

    const mags = (roi.magazines || []).slice(0, 8);
    const magRows = mags.length
      ? mags.map((m) => `<div class="li"><span>${escHtml(m.name)}`
        + `<span class="li-sub">${num(m.posts)} 本 · スキ ${num(m.likes)} · ${yen(m.costJpy)}${m.costEstimated ? '（概算）' : ''}</span></span>`
        + `${tone(verdictTone(m.verdict), m.verdict || '—')}</div>`).join('')
      : '<div class="m">この期間の公開はありません。</div>';
    const perLike = roi.totals.costPerLikeJpy !== null && roi.totals.costPerLikeJpy !== undefined
      ? ` · スキ1つ ${yen(roi.totals.costPerLikeJpy)}`
      : '';

    const searchPct = s.searchLimit > 0 ? (s.searches / s.searchLimit) * 100 : 0;

    return `<section class="screen">`
      + header('費用とモデル', `${monthTitle(s.month) || '今月'} · 上限変更と切替は Tandem`, links)
      + errorsCard(vm.errors)
      + `<div class="card"><div class="row"><span class="lb">今月の AI 費用</span><span class="lb2">${s.capJpy > 0 ? `上限 ${yen(s.capJpy)}` : '上限なし'}</span></div>`
      + `<div class="num">${yen(s.spentJpy)}<small> / 予測 ${yen(s.projectedJpy)} · 残 ${yen(s.remainingJpy)}</small></div>`
      + bar(s.usedPct, s.capJpy > 0 ? s.projectedPct : 0)
      + `<div class="row m"><span>${pct(s.usedPct)}% 使用</span>`
      + (s.capReached ? tone('bad', '上限に到達') : `<span>月末予測 ${pct(s.projectedPct)}%</span>`) + `</div>`
      + historyChart(s)
      + `<div class="sep"></div><div class="row"><span class="lb">検索の無料枠（月 ${num(s.searchLimit)} 回）</span>`
      + `<span class="v">${num(s.searches)} / ${num(s.searchLimit)}</span></div>`
      + bar(searchPct, 0, true)
      + `<div class="row m"><span>${pct(searchPct)}% 使用</span><span>残り ${num(s.freeSearchesLeft)} 回</span></div></div>`
      + `<div class="card"><div class="row"><span class="lb">モデル別の内訳と単価</span><span class="lb2">今の割り当て</span></div>${modelRows}`
      + (imagePrices ? `<div class="m pad-t">画像モデルの単価（目安）: ${escHtml(imagePrices)}</div>` : '')
      + `</div>`
      + `<div class="card"><div class="row"><span class="lb">マガジン別 ROI（直近 ${num(roi.days)} 日）</span>`
      + `<span class="lb2">公開 ${num(roi.totals.posts)} 本${perLike}</span></div>${magRows}</div>`
      + `<div class="card"><div class="row"><span class="lb">GCP 概算（目安）</span><span class="v">約 ${yen(infra.monthlyJpy)} / 月</span></div>`
      + `<div class="m">${escHtml((infra.items || []).map((i) => `${i.label} ${i.estimate}`).join(' · '))}</div>`
      + `<div class="sep"></div><div class="row"><span class="lb">画像の保存容量</span><span class="lb2">${escHtml(storage.note || '')}</span></div></div>`
      + tandemLink('上限変更・モデル切替の依頼', links)
      + `</section>`;
  }

  /* ── Screen 3: Monitoring and Mac ─────────────────────── */

  const ALERT_KIND = { inbox: '受信箱', fact_check: 'ファクトチェック', approval: '承認待ち' };
  const JOB_WORD = { queued: '待機中', claimed: '受付済み', running: '実行中', done: '完了', failed: '失敗', cancelled: '取消', expired: '期限切れ' };

  function jobResult(j) {
    if (j.status === 'done' && j.result) {
      const http = j.result.httpStatus ? `${j.result.httpStatus}` : '完了';
      const secs = j.result.loadMs !== null && j.result.loadMs !== undefined ? ` · ${(j.result.loadMs / 1000).toFixed(1)}s` : '';
      const t = j.result.httpStatus && j.result.httpStatus >= 400 ? 'warn' : 'ok';
      return tone(t, `${http}${secs}`);
    }
    if (j.status === 'failed') return tone('bad', j.refused ? '拒否' : '失敗');
    if (j.status === 'expired' || j.status === 'cancelled') return tone('warn', JOB_WORD[j.status]);
    return tone('idle', JOB_WORD[j.status] || j.status || '—');
  }

  function renderMonitor(vm, links) {
    const checks = vm.checks || [];
    const alerts = vm.alerts || {};
    const mac = vm.mac || { workstations: [], jobs: [], limits: {} };
    const access = vm.access || { allowedUsers: [] };

    const failed24h = checks.reduce((n, c) => n + (c.failed24h || 0), 0);
    const checkRows = vm.checksUnavailable
      ? `<div class="m">点検の結果はまだ取れません（準備中）。予定だけ表示します。</div>`
        + checks.map((c) => `<div class="li"><span>${escHtml(c.label)}<span class="li-sub">${escHtml(c.cadence)}`
          + `${c.enabled === false ? ' · 停止中' : ''}${c.nextRunAt ? ` · 次回 ${fmtWhen(c.nextRunAt)}` : ''}</span></span>${tone('idle', '—')}</div>`).join('')
      : checks.map((c) => {
        const sub = [c.cadence, c.enabled === false ? '停止中' : '', c.lastRunAt ? `${fmtWhen(c.lastRunAt)} 実行` : '未実行']
          .filter(Boolean).join(' · ');
        const why = c.tone === 'bad' || c.tone === 'warn' ? (c.error || c.summary) : '';
        return `<div class="li"><span>${escHtml(c.label)}<span class="li-sub">${escHtml(sub)}</span>`
          + (why ? `<span class="li-sub">${escHtml(why.slice(0, 80))}</span>` : '')
          + `</span>${tone(c.tone, checkWord(c))}</div>`;
      }).join('');

    const allAlerts = [...(alerts.factChecks || []), ...(alerts.inboxPending || []), ...(alerts.approvalsPending || [])];
    const alertRows = allAlerts.length
      ? allAlerts.slice(0, 8).map((a) => `<div class="li"><span>${escHtml(a.title)}`
        + (a.lastSeenAt ? `<span class="li-sub">${fmtWhen(a.lastSeenAt)}</span>` : '')
        + `</span><span class="lb2">${escHtml(ALERT_KIND[a.kind] || '')}</span></div>`).join('')
        + (allAlerts.length > 8 ? `<div class="m">ほか ${num(allAlerts.length - 8)} 件</div>` : '')
      : '<div class="m">ありません。</div>';

    const macState = MAC_STATE[mac.state] || MAC_STATE.off;
    let macBody;
    if (mac.forbidden) {
      macBody = '<div class="m">このアカウントには Mac ワーカーの閲覧権限がありません。</div>';
    } else if (!(mac.workstations || []).length) {
      macBody = '<div class="m">登録された Mac はありません。</div>';
    } else {
      const ws = mac.workstations.find((w) => w.status !== 'revoked') || mac.workstations[0];
      const limit = Object.values(mac.limits?.perRequesterDay || {})[0];
      const info = [ws.name, ws.lastSeenAt ? `最終応答 ${fmtWhen(ws.lastSeenAt)}` : '通信記録なし',
        ws.version ? `v${ws.version}` : '', limit ? `上限 ${num(limit)} 件/日` : '']
        .filter(Boolean).join(' · ');
      const jobs = (mac.jobs || []).slice(0, 5);
      macBody = `<div class="m">${escHtml(info)}</div>`
        + (mac.paused ? `<div class="m">${tone('warn', '受付を一時停止しています')}</div>` : '')
        + `<div class="sep"></div><div class="lb">直近のジョブ</div>`
        + (jobs.length
          ? jobs.map((j) => `<div class="li"><span>${escHtml(j.target || j.type)}`
            + `<span class="li-sub">${fmtWhen(j.updatedAt || j.createdAt)}${j.requestedBy ? ` · ${escHtml(j.requestedBy)}` : ''}</span></span>${jobResult(j)}</div>`).join('')
          : '<div class="m">まだありません。</div>');
    }

    const users = access.allowedUsers || [];
    const pills = users.length
      ? `<div class="pill-row">${users.map((u) => `<span class="pill">${escHtml(u)}</span>`).join('')}</div>`
      : '<div class="m">取得できませんでした。</div>';

    return `<section class="screen">`
      + header('監視・Mac', `${fmtWhen(vm.fetchedAt)} 更新 · 操作は Tandem から`, links)
      + errorsCard(vm.errors)
      + `<div class="card"><div class="row"><span class="lb">定期点検（${num(checks.length)}種）</span>`
      + (vm.checksUnavailable ? tone('idle', '準備中') : tone(failed24h ? 'warn' : 'ok', `24h 失敗 ${num(failed24h)} 件`))
      + `</div>${checkRows}</div>`
      + `<div class="card"><div class="row"><span class="lb">未解決アラート</span>${tone(allAlerts.length ? 'warn' : 'ok', `${num(allAlerts.length)} 件`)}</div>${alertRows}</div>`
      + `<div class="card"><div class="row"><span class="lb">Mac ワーカー</span>${tone(macState.tone, macState.word)}</div>${macBody}</div>`
      + `<div class="card"><div class="row"><span class="lb">ログイン許可ユーザー</span><span class="lb2">${num(users.length)} 名（確認のみ）</span></div>${pills}</div>`
      + tandemLink('異常対応・Mac 停止・権限追加', links)
      + `</section>`;
  }

  /* ── Sign-in gate and loading ─────────────────────────── */

  function renderGate(auth) {
    const a = auth || {};
    let title = '読み込めませんでした';
    let body = '通信を確かめて、もう一度開いてください。';
    let action = '<a class="card link" href="./"><span>もう一度読み込む</span><span class="go">開く ›</span></a>';
    if (a.unauthorized) {
      title = 'サインインが必要です';
      body = 'Dash と同じ GitHub アカウントでサインインします。';
      action = `<a class="card link" href="${escHtml(a.loginUrl || '')}"><span>GitHub でサインイン</span><span class="go">開く ›</span></a>`;
    } else if (a.forbidden) {
      title = '閲覧権限がありません';
      body = 'このアカウントは Hachi 運用の許可リストに入っていません。';
      action = `<a class="card link" href="${escHtml(a.loginUrl || '')}"><span>別のアカウントでサインイン</span><span class="go">開く ›</span></a>`;
    }
    return `<section class="screen"><div class="hd"><div class="hd-l"><h1>Hachi 運用</h1><div class="sub">見るだけ</div></div></div>`
      + `<div class="card"><div class="lb">${escHtml(title)}</div><div class="m">${escHtml(body)}</div></div>${action}</section>`;
  }

  function renderLoading(title) {
    return `<section class="screen"><div class="hd"><div class="hd-l"><h1>${escHtml(title)}</h1><div class="sub">読み込み中…</div></div></div>`
      + '<div class="card skel"></div><div class="card skel"></div><div class="card skel"></div></section>';
  }

  function renderTabs(active) {
    return TAB_DEFS.map((t) => `<a href="#${t.id}"${t.id === active ? ' class="on" aria-current="page"' : ''}>${t.label}</a>`).join('');
  }

  /* ── Boot (browser only) ──────────────────────────────── */

  function boot(client) {
    const root = document.getElementById('ops-app');
    const tabs = document.getElementById('ops-tabs');
    if (!root || !tabs) return;
    const links = client.EXTERNAL_LINKS;
    const cache = {};
    const views = {
      home: { title: 'Hachi 運用', load: () => client.fetchHome(), render: renderHome },
      cost: { title: '費用とモデル', load: () => client.fetchCostAndModels(), render: renderCost },
      monitor: { title: '監視・Mac', load: () => client.fetchMonitoringAndMac(), render: renderMonitor },
    };
    let current = '';

    function routeId() {
      const id = String(location.hash || '').replace(/^#/, '');
      return views[id] ? id : 'home';
    }

    async function show(id, force) {
      current = id;
      tabs.innerHTML = renderTabs(id);
      const view = views[id];
      const hit = cache[id];
      if (hit && !force && Date.now() - hit.at < REFRESH_MS) {
        root.innerHTML = view.render(hit.vm, links);
        return;
      }
      root.innerHTML = hit ? view.render(hit.vm, links) : renderLoading(view.title);
      let vm;
      try {
        vm = await view.load();
      } catch {
        if (current === id) root.innerHTML = renderGate({});
        return;
      }
      if (vm.authError?.unauthorized && vm.authError.loginUrl) {
        location.replace(vm.authError.loginUrl);
        return;
      }
      if (vm.authError?.forbidden) {
        root.innerHTML = renderGate(vm.authError);
        tabs.innerHTML = '';
        return;
      }
      cache[id] = { at: Date.now(), vm };
      if (current === id) root.innerHTML = view.render(vm, links);
    }

    window.addEventListener('hashchange', () => { show(routeId()); window.scrollTo(0, 0); });
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible' && current) show(current);
    });

    root.innerHTML = renderLoading('Hachi 運用');
    client.verifyAuth().then((auth) => {
      if (auth.ok) { show(routeId()); return; }
      if (auth.unauthorized && auth.loginUrl) { location.replace(auth.loginUrl); return; }
      root.innerHTML = renderGate(auth);
    });
  }

  if (typeof document !== 'undefined' && typeof window !== 'undefined' && window.OpsClient) {
    boot(window.OpsClient);
  }

  return Object.freeze({ renderHome, renderCost, renderMonitor, renderGate, renderLoading, renderTabs, fmtWhen });
})();

if (typeof globalThis !== 'undefined') {
  globalThis.OpsUI = OpsUI;
}
