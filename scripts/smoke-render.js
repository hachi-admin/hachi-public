/**
 * Render smoke test.
 *
 * eslint's no-undef catches a name that resolves to nothing. It does not catch a function that
 * throws on a shape the data actually takes — a null where a string was assumed, an empty array
 * reaching a `[0]`. Both failure modes have now reached production on this dashboard, and both
 * shared one cause: the code was read, not run.
 *
 * This extracts the render functions from app.js and executes them against stub data, including
 * the empty and failed cases that are hardest to reach by clicking around. It asserts the output
 * is a string that does not leak `undefined`, `NaN`, or `[object Object]` — the visible symptoms
 * of a render bug, which are otherwise only noticed on a phone.
 *
 * app.js is a browser script with no exports, so functions are extracted by brace-matching and
 * evaluated in a sandbox holding the globals they touch. That is deliberately crude: it needs no
 * build step and no DOM library, so it stays runnable in CI forever.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const src = fs.readFileSync(path.join(root, 'dash/app.js'), 'utf8');

const esc = (x) => String(x ?? '').replace(/[&<>"']/g, (c) => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const store = {};
const el = () => ({ set innerHTML(v) { store.last = v; }, get innerHTML() { return store.last; },
  classList:{add(){},remove(){},toggle(){}}, querySelectorAll:()=>[], style:{} });

/* A DOM a test can actually control.
 *
 * Most render functions here take their data as arguments and return a string. Some read and write
 * the document instead — _syncHpSummaries reads the hero-preset form fields and writes each
 * section's summary — and those are exactly the ones whose output nobody sees until it is wrong on
 * a phone. Installing a field map lets them be exercised the same way as the rest. */
let _dom = null;
let _formHost = { innerHTML: '' };
let _lineHost = { innerHTML: '' };
let _hitHost = { innerHTML: '' };
const domForHits = () => { _dom = { 'hp-preview-hits': _hitHost, 'hp-sample-tabs': _hitHost }; };
const domFor = (spec) => { _dom = { 'hp-style-spec': { value: spec }, 'hp-style-form': _formHost }; };
const domForLines = (lines) => { _dom = { 'hp-example-lines': { value: lines }, 'hp-line-form': _lineHost }; };
const useDom = (fields) => { _dom = {}; for (const [k, v] of Object.entries(fields)) _dom[k] = { value: v }; };
const domText = (id) => _dom?.[id]?.textContent;

const sandbox = {
  esc, document:{
    getElementById: (id) => {
      if (!_dom) return el();
      if (!(id in _dom)) _dom[id] = { set textContent(v) { this._t = v; }, get textContent() { return this._t; } };
      return _dom[id];
    },
    querySelectorAll: () => [], querySelector: () => null,
  },
  window:{}, console, relTime:(d)=>'3分前', fmtDate:(d)=>'08-19', _catDate:(d)=>'08-19',
  _catFlaggedOnly:false,
  _wikiSelectMode:false, _wikiSelected:new Set(),
  CAT_META:{ heroTemplates:[{id:'dark_flat',label:'黒地・白抜き'},{id:'colour_block',label:'色地・白文字'}] },
  _discordChannels:[],
  _chHooks: { saveAgentChannel: async () => {}, _loadDiscordChannels: async () => {} },
  saveAgentChannel: (...a) => sandbox._chHooks.saveAgentChannel(...a),
  _loadDiscordChannels: (...a) => sandbox._chHooks._loadDiscordChannels(...a),
  apiUrl: (p) => p,
  _authHeaders: () => ({}),
  fetch: async () => ({ ok: true, json: async () => ({}) }),
  PROJECT_LANG:'JP', _I18N:{ JP:{ 'empty-factchecks':'なし','empty-sources':'なし','empty-blocked':'なし',
    'stat-agents':'エージェント','kpi-running':'実行中','kpi-completed':'完了','kpi-failed':'失敗',
    'inbox-pending':'未対応','inbox-done':'対応済み','ignored':'無視','act-done':'対応済み','act-ignore':'無視' } },
  CATEGORIES:[{id:'c1',name:'AI活用'}], CAT_ARTICLES:[], SOURCES:[], REGISTRY:[],
  COSTS:{ 'article-writer':{ tokensUsed:120000, calls:14, estimatedCost:0.42 } },
  _setText:(id,v)=>{ store[id] = v; },
  INTENSITY_MODE:'balanced', FORCE_FLASH:false, ACTIVE_PROVIDER:'gemini',
  _loadConnections:async()=>{},
  _CARD_ACTS:new Map(),
  _hpRemoveKey:()=>{}, _hpSetKey:()=>{}, _hpAddKey:()=>{}, _hpVocab:null,
  _hpSetLine:()=>{}, _hpOpenLineRow:()=>{}, _hpAddLine:()=>{}, _hpRemoveLine:()=>{}, _hpMoveLine:()=>{}, _hpOpenLine:null,
  _hpTapRegion:()=>{}, _hpRegions:null, _hpSetGlow:()=>{}, _hpSetSample:()=>{}, _hpSampleIdx:1,
  /* Mutable editor state. These are `let` bindings in app.js, so the const extractor cannot take
     them; supplied here as parameters, which is also what lets a check pick the variant or the
     selected run it wants to exercise. */
  _hpRunSel:null, _hpVariant:'standard', _hpVariants:{ short:[], standard:[], long:[] }, _ipInUse:new Set(),
  _hpSetGlowSpec:()=>{}, _hpClearGround:()=>{}, _hpSetPath:()=>{}, _hpRemovePath:()=>{},
  _hpSetHighlight:()=>{}, _hpTuneHighlight:()=>{},
  _hpAddObjField:()=>{}, _hpAddArrayItem:()=>{}, _hpAddStop:()=>{}, _hpSwitchVariant:()=>{},
  _hpApplyRunPalette:()=>{}, _hpTapRunChar:()=>{}, _hpMarkRunEmph:()=>{}, _hpSetStrokeColor:()=>{}, _hpSetStrokeEm:()=>{},
  _hpShowAddHint:()=>{}, showToast:()=>{},
  setTimeout, clearTimeout, URL, Math, Date, JSON, Object, Array, String, Number, Boolean, Map, Set, RegExp, isNaN, parseInt, parseFloat,
};

// Pull out just the functions under test plus their module-level dependencies.
/* A name the tested functions read has to be listed, or it throws `X is not defined` rather than
   evaluating to undefined — so the check fails for a reason unrelated to what it guards. That is
   how this suite went quietly red: the editor grew helpers, these lists did not, and thirteen
   checks reported a missing name instead of the behaviour they were written to catch. */
const need = ['TASK_TYPE_LABELS','TASK_TO_AGENT_ID','STATUS_JA','_JA','ROUTINE_TYPES','isRoutine','SRC_CHIP','srcChip','hostOf','_SRC_USE','_WIKI_CAT_JA','_STORAGE_FAMILY_JA','_eyeWords','_jaWrap','_nickname','_tagHue','_ipShots','_IP_SUBJECTS',
  '_hpNum','_hpIsStopList','_IP_KIND','_IP_SOURCE','_ALIGN_H','_ALIGN_V','_CAL_KIND_JA',
  '_CAT_STATUS','_CAT_QUICK','_CAT_DOT','_MONEY_LABEL','_CAT_FMT','_CAT_FLAG','_CAT_MIN_SETTLED','_catFlag','_catNum','_opts','_SKELETON_FALLBACK',
  'HP_CORE_KEYS','HP_GROUND_KEYS','HP_QUICK_KEYS','HP_DEAD_WITH_LINES','HP_VARIANT_LABEL',
  'HP_ROLE_LABELS','HP_SPLIT_LABELS','HP_SPLIT_SWATCH','HP_LINE_BLANK_ENUMS',
  'HP_VARIANT_KEYS','HP_VARIANT_LABELS'];
const fns  = ['_categoryTile','_categoryEditor','_buildCategoryCards','_catAlertStrip','_catResultsLine','_catResultsBlock','_catFlagTag','_formatStrip','_quickToggle','_moneyField','_priceHint','_catPatternGrid','_catTileMapBar','_todayStatsHtml','_todayTandemHtml','_todayUpcomingHtml','_jstDay','_todayRecentHtml','_taskTone','_taskAgentName','taskTitle','_taskCard','_routineGrid','_calTone','_calIcon','_inboxTone','_inboxCard','_inboxSheetHtml','_renderFactChecks','_buildSourceRows','_buildArticleRows','_freshChip','_wikiCard','_renderUsageKpis','_fmtBytes','_renderSettingsOverview','_renderRoutingTable','_renderRegisteredChannels','_showAssignAgentForm','_renderAssignAgentList','_toggleAgentOnChannel','_markdownToHtml','_inline','_visualSection','_syncHpSummaries','_hpSpec','_hpControl','_renderStyleForm','_hpLines','_hpLineControl','_renderLineForm','_renderPreviewHits','_renderSampleTabs','_eyeTagChips','_storageFamily',
  // Helpers the editor renderers call, listed for the same reason as the consts above.
  '_hpTypeOf','_hpStrokesCoreCtl','_hpGlowCoreCtl','_hpGroundNotice','_hpHighlightCtl','_hpPathAttr','_hpUnionCtl','_hpVariantMatches',
  '_hpObjectFields','_hpObjectAddRow','_hpArrayCtl','_hpStopListCtl',
  '_hpRunEditor','_hpRunFlatText','_hpRunExistingRange',
  '_presetApproval','_imagePromptCard','_seg','_actCard','_hpCardActs'];

let code = '';
let missing = 0;
for (const n of need) {
  const m = src.match(new RegExp(`^const ${n} = [\\s\\S]*?;$`, 'm'));
  if (m) code += m[0] + '\n';
}
for (const n of fns) {
  const i = src.indexOf(`function ${n}(`);
  // A renamed or deleted function must fail the build, not silently drop out of the test.
  if (i < 0) { console.log(`\u2717 ${n}: not found in app.js`); missing++; continue; }
  // Find the function body after its parameter list (which can contain destructured objects).
  let parens = 0, quote = '', escaped = false, close = -1;
  const open = src.indexOf('(', i);
  for (let k = open; k < src.length; k++) {
    const ch = src[k];
    if (quote) {
      if (escaped) escaped = false;
      else if (ch === '\\') escaped = true;
      else if (ch === quote) quote = '';
      continue;
    }
    if (ch === "'" || ch === '"' || ch === '`') { quote = ch; continue; }
    if (ch === '(') parens++;
    else if (ch === ')' && --parens === 0) { close = k; break; }
  }
  let j = close + 1;
  while (/\s/.test(src[j] || '')) j++;
  // Brace-match to the end of the function body.
  let d = 0;
  const start = src.slice(Math.max(0, i - 6), i) === 'async ' ? i - 6 : i;
  for (let k = j; k < src.length; k++) {
    if (src[k] === '{') d++;
    else if (src[k] === '}') { d--; if (d === 0) { code += src.slice(start, k + 1) + '\n'; break; } }
  }
}
code += `\nreturn { ${fns.join(', ')} };`;

const make = new Function(...Object.keys(sandbox), code);
const api = make(...Object.values(sandbox));

const T = (over={}) => ({ id:'t1', type:'cost_report', status:'completed', goal:'日次コスト集計', updatedAt:new Date().toISOString(), ...over });

let fail = 0;
const run = (name, fn) => { try { const out = fn(); if (/undefined|\[object Object\]|NaN/.test(String(out))) { console.log(`✗ ${name}: leaked -> ${String(out).match(/.{0,80}(undefined|NaN|\[object Object\]).{0,40}/)?.[0]}`); fail++; } else console.log(`✓ ${name}`); } catch (e) { console.log(`✗ ${name}: ${e.message}`); fail++; } };

run('_todayStatsHtml zero fail', () => {
  const h = api._todayStatsHtml({ pending:[T()], running:[], completed:[T(), T()], failed:[] }, 1240, 'JP');
  if (!h.includes("navTo('analytics',true)")) throw new Error('stats strip tap must open analytics');
  if (!h.includes('dg-stat-val is-zero')) throw new Error('0 failures must render muted');
  if (h.includes('is-fail')) throw new Error('0 failures must not render red');
  if ((h.match(/class="dg-stat"/g) || []).length !== 3) throw new Error('今日 strip must have exactly 3 numbers (P1)');
  if (!h.includes('¥1,240') || !h.includes('今月') || !h.includes('進行中')) throw new Error('missing 進行中 or 今月 spend');
  if (h.includes('エージェント')) throw new Error('agent count belongs in 分析, not 今日');
  return h;
});
run('_todayStatsHtml with fail + running', () => {
  const h = api._todayStatsHtml({ pending:[T()], running:[T()], completed:[], failed:[T()] }, null, 'JP');
  if (!h.includes('dg-stat-val is-fail')) throw new Error('failed > 0 must render red');
  if (!h.includes('dg-dot is-run')) throw new Error('running indicator dot missing');
  if (!h.includes('data-count="2"')) throw new Error('進行中 must count running + pending');
  if (!h.includes('>—<')) throw new Error('spend must read — before /api/spend answers');
  return h;
});
run('_todayStatsHtml empty', () => api._todayStatsHtml(null, null, 'JP'));
run('_todayStatsHtml spend over cap', () => {
  const h = api._todayStatsHtml({ failed:[] }, 1240, 'JP', 5000);
  if (!h.includes('今月 / ¥5,000')) throw new Error('cap missing under the spend');
  if (api._todayStatsHtml({ failed:[] }, 1240, 'JP', null).includes(' / ')) throw new Error('no cap must show no slash');
  return h;
});
run('_todayTandemHtml', () => {
  const h = api._todayTandemHtml();
  for (const x of ['https://hachi-org.github.io/tandem/?board=hachi', 'target="_blank"', 'rel="noopener"', '判断待ちは Tandem で確認', 'Tandem を開く ›', 'dg-dot is-off'])
    if (!h.includes(x)) throw new Error(`missing ${x}`);
  if (/\d+件/.test(h)) throw new Error('the pill counts nothing (D3)');
  return h;
});
{
  const now = Date.parse('2026-12-22T00:00:00Z'); // 09:00 JST
  const at = (h) => new Date(now + h * 3600e3).toISOString();
  const cp = { pipelines: [
    { id: 'p1', title: '記事', jobs: [{ type: 'article_ideas', enabled: true, nextRunAt: at(3) }, { type: 'x', label: '無効', enabled: false, nextRunAt: at(1) }] },
    { id: 'p2', title: '計測', jobs: [{ type: 'note_stats', enabled: true, nextRunAt: at(0.5) }, { type: 'cost_report', enabled: true, nextRunAt: at(20) }, { type: 'old', enabled: true, nextRunAt: at(-2) }, { type: 'none', enabled: true }] },
  ] };
  run('_todayUpcomingHtml sorted', () => {
    const h = api._todayUpcomingHtml(cp, now);
    if (h.includes('無効')) throw new Error('disabled job listed');
    if (h.includes('old') || h.includes('none')) throw new Error('past or unscheduled job listed');
    const i1 = h.indexOf('09:30'), i2 = h.indexOf('12:00'), i3 = h.indexOf('12/23 05:00');
    if (!(i1 >= 0 && i1 < i2 && i2 < i3)) throw new Error('jobs must be soonest first, JST, date when not today');
    for (const x of ['note反応の集計', '記事案を出す', '今日 2件', 'today-up-chip']) if (!h.includes(x)) throw new Error(`missing ${x}`);
    return h;
  });
  run('_todayUpcomingHtml limit', () => {
    const h = api._todayUpcomingHtml(cp, now, 1);
    if ((h.match(/today-up-row/g) || []).length !== 1) throw new Error('limit not applied');
    return h;
  });
  run('_todayUpcomingHtml before load', () => { if (api._todayUpcomingHtml(null, now) !== '') throw new Error('nothing before load'); return 'ok'; });
  run('_todayUpcomingHtml none', () => { const h = api._todayUpcomingHtml({ pipelines: [] }, now); if (!h.includes('予定されたジョブはありません')) throw new Error('empty line missing'); return h; });
}
run('_todayRecentHtml all clear', () => {
  const h = api._todayRecentHtml([], 0);
  if (!h.includes('最近の失敗はありません') || !h.includes('dg-dot is-ok')) throw new Error('all-clear line missing');
  return h;
});
run('_todayRecentHtml before load', () => api._todayRecentHtml(null, 0));
run('_todayRecentHtml failures + inbox', () => {
  const f = [1, 2, 3, 4].map((i) => T({ id: `t${i}`, status: 'failed', goal: `失敗${i}`, error: '時間切れ\nstack', updatedAt: `2026-12-2${i}T00:00:00Z` }));
  const h = api._todayRecentHtml(f, 2);
  for (const x of ['受信箱の未対応 2件', '_todayOpenLog()', "openTaskDetail('t4')", '時間切れ', 'ほかに失敗 1件', '_todayShowFailed()']) if (!h.includes(x)) throw new Error(`missing ${x}`);
  if (h.includes('stack')) throw new Error('only the first error line');
  if (h.indexOf('失敗4') > h.indexOf('失敗3')) throw new Error('newest failure first');
  if (h.includes('失敗1<')) throw new Error('limit not applied');
  return h;
});
run('_taskCard failed', () => {
  const h = api._taskCard(T({ id:'t-fail', status:'failed', type:'content', goal:'記事作成の失敗' }));
  if ((h.match(/class="ws-btn is-pri"/g) || []).length !== 1) throw new Error('failed task card must have one primary button');
  if (!h.includes('再実行') || !h.includes('詳細 ›')) throw new Error('failed task card missing retry or detail tap');
  if (!h.includes('dg-dot is-bad')) throw new Error('failed task card missing red dot');
  if (/style="color:/.test(h)) throw new Error('task card leaked inline color');
  return h;
});
run('_taskCard running', () => {
  const h = api._taskCard(T({ id:'t-run', status:'running', type:'article_generate', goal:'執筆中' }));
  if ((h.match(/class="ws-btn is-pri"/g) || []).length !== 1) throw new Error('running task card must have one primary button');
  if (!h.includes('確認') || h.includes('doTaskAction')) throw new Error('destructive stop/cancel should stay behind detail tap');
  return h;
});
run('_taskCard completed', () => {
  const h = api._taskCard(T({ id:'t-ok', status:'completed', goal:'完了タスク' }));
  if (!h.includes('見る') || !h.includes('dg-dot is-ok')) throw new Error('completed task card missing 見る or ok dot');
  return h;
});
run('_inboxCard pending compact', () => {
  const it = { id:'in-1', action:'APIキーを更新', reason:'有効期限切れ', command:'https://example.com/keys', occurrences:2, lastSeenAt:new Date().toISOString() };
  const h = api._inboxCard(it, 'pending');
  if ((h.match(/class="ws-btn is-pri"/g) || []).length !== 1) throw new Error('inbox card must have one primary button');
  if (!h.includes('対応済み') || !h.includes('詳細 ›')) throw new Error('pending inbox card missing primary action or detail tap');
  if (h.includes('inboxIgnore') || h.includes('example.com/keys') || h.includes('🚧')) throw new Error('secondary action, command, or emoji leaked onto inbox card');
  return h;
});
run('_inboxSheetHtml pending', () => {
  const it = { id:'in-1', action:'APIキーを更新', reason:'有効期限切れ', command:'https://example.com/keys', occurrences:2, lastSeenAt:new Date().toISOString() };
  const h = api._inboxSheetHtml(it, 'pending');
  for (const want of ['APIキーを更新', '有効期限切れ', '開く ↗', 'https://example.com/keys', '2回', 'inboxDone', 'inboxIgnore']) {
    if (!h.includes(want)) throw new Error(`inbox sheet missing ${want}`);
  }
  return h;
});
run('_calIcon status dots', () => {
  const h = api._calIcon({ k:'fail', tag:'失敗' }) + api._calIcon({ k:'cont', tag:'記事' }) + api._calIcon({ k:'job', tag:'ジョブ' });
  for (const want of ['dg-dot is-bad', 'dg-dot is-ok', 'dg-dot is-warn']) {
    if (!h.includes(want)) throw new Error(`calendar icon missing ${want}`);
  }
  return h;
});
run('dash/index.html header user menu + today stats', () => {
  const html = fs.readFileSync(path.join(root, 'dash/index.html'), 'utf8');
  const panel = html.match(/id="user-panel"[\s\S]*?<\/div>\s*<\/div>/)?.[0] || '';
  if (!panel.includes('id="refresh-btn"') || !panel.includes('id="lang-select-h"')) {
    throw new Error('refresh-btn and lang-select-h must live inside #user-panel');
  }
  if (!html.includes('id="today-stats"')) throw new Error('missing #today-stats strip on page-tasks');
  return 'ok';
});
run('dash/index.html + app.js settings has no #ss-mail while keeping overview connections', () => {
  const html = fs.readFileSync(path.join(root, 'dash/index.html'), 'utf8');
  const nav = html.match(/id="settings-nav"[\s\S]*?<\/nav>/)?.[0] || '';
  if (nav.includes("setSettingsSection(this,'mail')") || html.includes('id="ss-mail"')) {
    throw new Error('#ss-mail settings section or nav button must be removed');
  }
  for (const sec of ['overview', 'general', 'providers', 'models', 'admin']) {
    if (!nav.includes(`setSettingsSection(this,'${sec}')`)) throw new Error(`missing settings nav button: ${sec}`);
    if (!html.includes(`id="ss-${sec}"`)) throw new Error(`missing settings section: ss-${sec}`);
  }
  for (const removed of ['_loadMailAccounts', '_renderMailAccountCard', 'showAddMailAccountModal', 'openMailRules', '_loadMailRules', 'saveMailRule', 'deleteMailRule']) {
    if (src.includes(removed)) throw new Error(`unused mail settings UI symbol left in app.js: ${removed}`);
  }
  if (!html.includes('id="settings-connections"') || !src.includes("apiUrl('/api/mail/accounts')")) {
    throw new Error('settings overview connection check must remain intact');
  }
  return 'ok';
});
run('_routineGrid empty',      () => api._routineGrid([]));
run('_routineGrid mixed',      () => api._routineGrid([T(), T({type:'log_monitor'}), T({type:'note_stats'}), T({type:'weird_unlabelled'})]));
run('_renderFactChecks none',  () => { sandbox.window._factChecks = []; return api._renderFactChecks(), store.last; });
run('_renderFactChecks clean', () => { sandbox.window._factChecks = [{id:'2026-08-18',newsDate:'2026-08-18',counts:{verified:7},verdicts:[{verdict:'verified'}]}]; return api._renderFactChecks(), store.last; });
run('_renderFactChecks bad',   () => { sandbox.window._factChecks = [{id:'2026-08-19',newsDate:'2026-08-19',counts:{unsupported:2,verified:5},verdicts:[{verdict:'unsupported',headline:'AIが人間を超えた',reason:'出典に該当記述なし'},{verdict:'verified'}]}]; return api._renderFactChecks(), store.last; });
// Remediation states. A corrected day must drop out of the needs-attention list; an escalated or
// failed one must stay and say why it is still there.
run('_renderFactChecks corrected', () => { sandbox.window._factChecks = [{id:'d1',newsDate:'2026-08-19',counts:{unsupported:1,verified:9},remediation:{action:'corrected',corrected:1},verdicts:[{verdict:'unsupported',headline:'A',reason:'r'}]}]; api._renderFactChecks(); const out = String(store.last); if (!/対応が必要な指摘はありません/.test(out)) throw new Error('corrected day still shown as actionable'); return out; });
run('_renderFactChecks escalated', () => { sandbox.window._factChecks = [{id:'d2',newsDate:'2026-08-18',counts:{unsupported:3},remediation:{action:'approval_requested',approvalId:'a1'},verdicts:[{verdict:'unsupported',headline:'B',reason:'r'}]}]; api._renderFactChecks(); const out = String(store.last); if (!/承認待ち/.test(out)) throw new Error('escalated day does not say it is waiting on approval'); return out; });
run('_renderFactChecks remfailed', () => { sandbox.window._factChecks = [{id:'d3',newsDate:'2026-08-17',counts:{unsupported:1},remediation:{action:'failed',detail:'github 403'},verdicts:[{verdict:'unsupported',headline:'C',reason:'r'}]}]; api._renderFactChecks(); const out = String(store.last); if (!/自動訂正に失敗/.test(out)) throw new Error('failed remediation not surfaced'); return out; });
run('_buildSourceRows',        () => api._buildSourceRows([{id:'s1',name:'ITmedia AI+',type:'rss',domain:'news',url:'https://www.itmedia.co.jp/news/rss.xml',enabled:true},{id:'s2',name:'停止中ソース',type:'url',domain:'web',url:'not a url',enabled:false}]));
run('_buildSourceRows empty',  () => api._buildSourceRows([]));
run('_buildArticleRows empty', () => api._buildArticleRows());
// 賞味期限 chips: expired, last day, soon, far, evergreen, and none once published.
run('_freshChip states', () => {
  const now = Date.parse('2026-12-24T03:00:00Z');   // 12:00 JST on the 24th
  const chip = (freshUntil, status = 'draft') => api._freshChip({ freshUntil, status }, now);
  const want = [['2026-12-23', '期限切れ'], ['2026-12-24', '今日まで'], ['2026-12-26', 'あと2日'], ['2027-01-10', 'あと17日']];
  for (const [d, label] of want) if (!chip(d).includes(label)) throw new Error(`${d}: expected ${label}, got ${chip(d)}`);
  if (chip('') || chip(undefined) || chip('2026-12-23', 'published')) throw new Error('evergreen or published article got a chip');
  return want.map(([d]) => chip(d)).join('');
});
run('_buildArticleRows fresh', () => {
  sandbox.CAT_ARTICLES.splice(0, sandbox.CAT_ARTICLES.length, { id:'a1', title:'大雪の備え', status:'draft', categoryId:'c1', freshUntil:'2000-01-01' });
  try { const out = api._buildArticleRows(); if (!out.includes('期限切れ')) throw new Error('expired draft row has no chip'); return out; }
  finally { sandbox.CAT_ARTICLES.splice(0); }
});
run('_wikiCard full',          () => api._wikiCard({ slug:'ai-agents', title:'AIエージェントの設計', category:'技術', summary:'エージェントの責務分割について。', concepts:['責務分割','権限'], updatedAt:new Date().toISOString() }));
// Older pages predate the summary field; the card must degrade rather than render a blank block.
run('_wikiCard no summary',    () => api._wikiCard({ slug:'old', title:'古いページ' }));

// _renderUsageKpis writes through _setText/DOM rather than returning markup, so the assertion is
// that it does not throw. The never-measured path is the one that ships broken: storageUsage is
// null until the daily cost report has run even once.
run('_renderUsageKpis unmeasured', () => { sandbox.window._storageUsage = null; api._renderUsageKpis(); return 'ok'; });
run('_renderUsageKpis measured',   () => {
  sandbox.window._storageUsage = { ok:true, bytes:3.8e9, count:1240, measuredAt:new Date().toISOString(),
    byPrefix:[{name:'heroes',bytes:3e9,count:900},{name:'diagrams',bytes:8e8,count:340}] };
  api._renderUsageKpis(); return 'ok';
});
run('_renderUsageKpis failed',     () => { sandbox.window._storageUsage = { ok:false, reason:'no bucket' }; api._renderUsageKpis(); return 'ok'; });
run('_fmtBytes scales',            () => [0, 512, 4096, 5.2e6, 3.8e9].map(api._fmtBytes).join(' '));
// _renderSettingsOverview reads module globals and writes through the DOM; it also kicks off
// _loadConnections, which is stubbed here since the assertion is about the synchronous summary.
run('_renderSettingsOverview',     () => { api._renderSettingsOverview(); return String(store['settings-summary'] ?? store.last ?? 'ok'); });

// Channels page must work without /api/discord/* or _guildsData (DSC1 M2.4a).
run('dash has no /api/discord/ calls', () => {
  const dashDir = path.join(root, 'dash');
  for (const name of fs.readdirSync(dashDir)) {
    const content = fs.readFileSync(path.join(dashDir, name), 'utf8');
    if (content.includes('/api/discord/')) throw new Error(`${name} still calls /api/discord/`);
  }
  return 'ok';
});
run('_renderRoutingTable rows + empty', () => {
  const host = { innerHTML: '' };
  _dom = { 'routing-table': host };
  api._renderRoutingTable(
    [{ taskType: 'log_monitor', agentId: 'log-monitor-agent', channelKey: 'log-monitoring', overridden: true }],
    [{ key: 'alerts' }],
  );
  if (!host.innerHTML.includes('_saveRouting(\'log_monitor\'')) throw new Error('routing select handler missing');
  if (!host.innerHTML.includes('alerts')) throw new Error('custom channel key missing from routing select');
  api._renderRoutingTable([], []);
  if (!host.innerHTML.includes('送り先の設定はまだありません')) throw new Error('empty routing message missing');
  _dom = null;
  return 'ok';
});
run('_renderRegisteredChannels + assign form without _guildsData', () => {
  sandbox._discordChannels.splice(0, sandbox._discordChannels.length,
    { key: 'log-monitoring', id: '12345', agents: ['log-monitor-agent'] },
    { key: 'releases', id: '67890', agents: [] },
  );
  sandbox.REGISTRY.splice(0, sandbox.REGISTRY.length,
    { id: 'log-monitor-agent', name: 'Log Monitor', nameJp: '監視', descJp: '障害を監視' },
  );
  const listHost = { innerHTML: '' };
  const formHost = { style: { display: 'none' }, scrollIntoView() {} };
  const selHost = { innerHTML: '', value: '12345' };
  const boxHost = { innerHTML: '' };
  _dom = {
    'registered-channel-list': listHost,
    'assign-agent-form': formHost,
    'assign-agent-channel': selHost,
    'assign-agent-list': boxHost,
  };
  try {
    api._renderRegisteredChannels(sandbox._discordChannels);
    if (!listHost.innerHTML.includes('# log-monitoring')) throw new Error('registered channel card missing');
    if (!listHost.innerHTML.includes('>監視<')) throw new Error('assigned agent name missing from card');
    if (!listHost.innerHTML.includes('まだありません')) throw new Error('empty agent text missing from card');
    api._showAssignAgentForm();
    if (formHost.style.display !== 'block') throw new Error('assign form did not open');
    if (!selHost.innerHTML.includes('# log-monitoring')) throw new Error('registered channel missing from assign select');
    if (!boxHost.innerHTML.includes('_toggleAgentOnChannel(\'log-monitor-agent\',\'12345\',\'log-monitoring\'')) {
      throw new Error('assign list did not bind _toggleAgentOnChannel');
    }
  } finally {
    sandbox._discordChannels.length = 0;
    sandbox.REGISTRY.length = 0;
    _dom = null;
  }
  return 'ok';
});
// The docs renderer had no table or image support; documents using them rendered as literal
// pipes and stray "!". These assert the output actually contains the elements.
run('_markdownToHtml table',   () => {
  const out = api._markdownToHtml('# H\n\n| 種類 | 説明 |\n|---|---:|\n| A | 1 |\n| B | 2 |\n\nafter');
  if (!/<table class="md-table">/.test(out)) throw new Error('no table element');
  if (!/<th[^>]*>種類<\/th>/.test(out)) throw new Error('header cell missing');
  if (!/text-align:right/.test(out)) throw new Error('alignment from separator row ignored');
  if (/\|/.test(out.replace(/<[^>]+>/g, ''))) throw new Error('raw pipes leaked into the text');
  if (!/after/.test(out)) throw new Error('content after the table was swallowed');
  return 'ok';
});
run('_markdownToHtml no table', () => {
  // A lone pipe in prose must not be mistaken for a table.
  const out = api._markdownToHtml('a | b is not a table');
  if (/<table/.test(out)) throw new Error('false positive table');
  return 'ok';
});
run('_inline image',           () => {
  const out = api._inline('![hero](https://x/y.png)');
  if (!/<img src="https:\/\/x\/y.png" alt="hero"/.test(out)) throw new Error('image not rendered');
  if (/<a /.test(out)) throw new Error('image was turned into a link');
  return 'ok';
});
// The look section is new and reads CAT_META, which is empty until the meta endpoint answers —
// the state every dashboard shows for a moment on load.
const _section = (t, sum, body) => `<details><summary>${t}${sum}</summary>${body}</details>`;
run('_visualSection unset',    () => {
  const out = api._visualSection({ id: 'c1', visual: {} }, _section);
  if (!/自動/.test(out)) throw new Error('an unstyled magazine should read as 自動');
  return out.slice(0, 60);
});
run('_visualSection chosen',   () => {
  const out = api._visualSection({ id: 'c1', visual: { template: 'dark_flat', accent: '#8A2846' } }, _section);
  if (!/#8A2846/.test(out)) throw new Error('the chosen colour is missing');
  if (!/id="cat-accenthex-c1" value="#8A2846"/.test(out)) throw new Error('the chosen colour is not preserved for save');
  return 'ok';
});
run('_visualSection full',     () => {
  // A magazine that has named itself should show that name in the collapsed summary — it is the
  // most identifying thing about it, and more useful there than the word 指定あり.
  const out = api._visualSection({ id: 'c1', visual: { template: 'dark_flat', accent: '#8A2846', align: 'left', eyebrow: 'AI夜間ラボ' } }, _section);
  if (!/AI夜間ラボ/.test(out)) throw new Error('the magazine name is missing');
  if (!/class="seg-btn on"[^>]*data-v="left"/.test(out)) throw new Error('the chosen alignment is not selected');
  return 'ok';
});
run('_visualSection no meta',  () => {
  // CAT_META arrives asynchronously; rendering before it must not throw.
  const saved = sandbox.CAT_META; sandbox.CAT_META = null;
  try { return api._visualSection({ id: 'c1', visual: {} }, _section).slice(0, 40); }
  finally { sandbox.CAT_META = saved; }
});
run('_inline link still works', () => {
  const out = api._inline('[t](https://x)');
  if (!/<a href="https:\/\/x"/.test(out)) throw new Error('link broken');
  return 'ok';
});

/* The hero preset editor's collapsed sections.
 *
 * The point of collapsing them is that the panel still answers "how is this configured" without
 * being expanded, so a summary that goes blank or says `undefined` defeats the whole change. The
 * malformed-JSON cases matter most: that warning is the one thing worth knowing before pressing
 * save, and it is produced by a catch block no amount of clicking around reliably reaches.
 */
run('_syncHpSummaries on a real preset', () => {
  useDom({ 'hp-id':'vivid-badge', 'hp-template-id':'photo_scrim',
    'hp-style-spec': JSON.stringify({ face:'kaku', strokes:[], glows:[], band:{} }),
    'hp-example-lines':'[{"text":"a"},{"text":"b"}]', 'hp-example-badge':'' });
  api._syncHpSummaries();
  const got = ['hp-sum-basic','hp-sum-style','hp-sum-example'].map(domText);
  if (got.some(v => !v || /undefined|NaN|\[object/.test(v))) throw new Error(`bad summary: ${got.join(' | ')}`);
  if (!got[0].includes('vivid-badge')) throw new Error('basic summary lost the id');
  return got.join(' | ');
});

run('_syncHpSummaries warns before save when the JSON will not parse', () => {
  useDom({ 'hp-id':'x', 'hp-template-id':'light_flat', 'hp-style-spec':'{face:',
    'hp-example-lines':'[oops', 'hp-example-badge':'' });
  api._syncHpSummaries();
  if (!/JSON/.test(domText('hp-sum-style'))) throw new Error('malformed styleSpec passed silently');
  if (!/JSON/.test(domText('hp-sum-example'))) throw new Error('malformed exampleLines passed silently');
  return `${domText('hp-sum-style')} / ${domText('hp-sum-example')}`;
});

run('_syncHpSummaries on a brand new preset', () => {
  useDom({ 'hp-id':'', 'hp-template-id':'light_flat', 'hp-style-spec':'', 'hp-example-lines':'', 'hp-example-badge':'' });
  api._syncHpSummaries();
  const got = ['hp-sum-basic','hp-sum-style','hp-sum-example'].map(domText);
  if (got.some(v => !v)) throw new Error(`an empty form must still say something: ${got.join(' | ')}`);
  return got.join(' | ');
});

run('_imagePromptCard renders a sourceMode select for every recipe, offering all three modes', () => {
  const out = api._imagePromptCard({
    id: 'film-still-painterly', name: '実写スチル・絵画調変換', kind: 'hero', sourceMode: 'web_then_stylise',
    description: 'テスト', keywords: ['映画'], samples: [], isSystem: true,
  });
  if (!/<select[^>]*onchange="_setImagePromptSourceMode\('film-still-painterly',this\.value\)"/.test(out)) {
    throw new Error('expected a sourceMode <select> wired to _setImagePromptSourceMode');
  }
  for (const mode of ['ai', 'web', 'web_then_stylise']) {
    if (!new RegExp(`<option value="${mode}"`).test(out)) throw new Error(`missing option for sourceMode "${mode}"`);
  }
  if (!/<option value="web_then_stylise"[^>]* selected/.test(out)) {
    throw new Error('the recipe\'s current sourceMode must be the selected option');
  }
  return out;
});

// Dash Glass: one main button per card (承認 for a suggestion, 編集 once approved) and 詳細 › for the rest.
run('_imagePromptCard has one main action: 承認 for a suggestion, 編集 once approved', () => {
  const sug = api._imagePromptCard({ id: 'sug', name: '提案', approval: { status: 'pending' }, samples: [] });
  const ok = api._imagePromptCard({ id: 'ok', name: '承認済', approval: { status: 'approved' }, samples: [] });
  const pri = (h) => [...h.matchAll(/class="ws-btn is-pri"[^>]*>([^<]*)</g)].map((m) => m[1]);
  if (pri(sug).join() !== '承認') throw new Error(`suggestion main button: ${pri(sug)}`);
  if (pri(ok).join() !== '編集') throw new Error(`approved main button: ${pri(ok)}`);
  if (/>却下<\/button>/.test(sug)) throw new Error('却下 belongs in 詳細 ›, not on the card');
  for (const h of [sug, ok]) if (!/_openCardSheet\('ip:/.test(h)) throw new Error('missing 詳細 › sheet button');
  if (/style="background:#/.test(sug)) throw new Error('hard-coded chip colour left on the card');
  return sug + ok;
});

// P3: only real pictures; with none the card is a plain glass tile with the style's name.
run('_imagePromptCard shows only real pictures, or a name tile when there are none', () => {
  const none = api._imagePromptCard({ id: 'n', name: '水彩', approval: { status: 'approved' }, samples: [] });
  const two = api._imagePromptCard({ id: 't', name: '版画', approval: { status: 'approved' },
    samples: [{ label: '人物', url: 'https://x/a.png' }, { label: '週次市場', url: 'https://x/b.png' }] });
  const one = api._imagePromptCard({ id: 'o', name: '提案', approval: { status: 'pending' }, samples: [{ url: 'https://x/c.png' }] });
  if (!/ip-shot-name"><span>水彩/.test(none)) throw new Error('no name tile for a style without pictures');
  if (/ip-shot-wait|作成中/.test(none + two)) throw new Error('empty stand-in blocks still shown');
  if ((two.match(/<figure class="ip-shot"/g) || []).length !== 2) throw new Error('approved card should show its 2 real pictures');
  if (!/ip-shots is-single/.test(one)) throw new Error('a suggestion with one picture should be single');
  return none + two + one;
});

run('_imagePromptCard survives a recipe missing sourceMode/samples/keywords entirely', () => {
  return api._imagePromptCard({ id: 'bare', kind: 'hero' });
});

/* The generated styleSpec controls.
 *
 * This form exists because the previous one was a JSON textarea, so the cases that matter are the
 * ones a textarea handled by doing nothing: a spec mid-edit and unparseable (the form must not
 * overwrite it), a key the renderer does not read (the `ink` bug, which should now be visible in
 * the editor rather than only in a published image), and values of the wrong type or out of range.
 * All of them are reachable in normal use and none of them are reachable by clicking around once.
 */
{
  const vocabPath = new URL('../../hachi-core/src/integrations/style-vocabulary.js', import.meta.url);
  let vocab = null;
  try {
    const m = await import(vocabPath.href);
    vocab = { schema: m.STYLE_SCHEMA, groups: m.STYLE_GROUPS, lineSchema: m.LINE_SCHEMA, metals: m.METAL_NAMES };
  } catch { /* hachi-core not checked out beside this repo — skip rather than fail CI on layout */ }

  /* A second instance with the vocabulary bound.
     `_hpVocab` reaches the extracted functions as a sandbox parameter, so assigning it on the
     returned object sets a property nothing reads — the functions close over the parameter. The
     key order has to match how `make` was built. */
  const api2 = vocab ? make(...Object.keys(sandbox).map((k) => (k === '_hpVocab' ? vocab : sandbox[k]))) : null;

  const formHtml = (spec) => {
    domFor(spec);
    api2._renderStyleForm();
    return _formHost.innerHTML || '';
  };

  if (!vocab) {
    console.log('- styleSpec form checks skipped (hachi-core not adjacent)');
  } else {
    run('styleSpec form renders a real preset', () => {
      const h = formHtml(JSON.stringify({ face:'kaku', scrimMax:0.44, textZone:'left', text:'#FFFFFF' }));
      const n = (h.match(/class="hp-ctl"/g) || []).length;
      if (n !== 5) throw new Error(`expected 5 controls, got ${n}`);
      for (const key of ['face', 'scrimMax', 'textZone', 'text']) {
        if (!h.includes(`<code class="hp-ctl-key">${key}</code>`)) throw new Error(`missing ${key} control`);
      }
      if (/undefined|NaN|\[object Object\]/.test(h)) throw new Error('leaked a raw value into the markup');
      return `${n} controls`;
    });

    run('styleSpec form leaves an unparseable spec alone', () => {
      const h = formHtml('{face:');
      if (/class="hp-ctl"/.test(h)) throw new Error('built controls from a spec it could not read');
      if (!/JSON/.test(h)) throw new Error('said nothing about why the controls are missing');
      return 'refused, with a reason';
    });

    run('styleSpec form names a key the renderer will drop', () => {
      // The `ink` bug: a plausible name nothing reads, invisible until a published image was seen.
      const h = formHtml(JSON.stringify({ face:'sans', ink:'#FFEC00' }));
      /* Matched against the warning itself, not merely the letters "ink" anywhere in the markup.
         The first version of this check looked for /ink/ and passed even with the warning deleted,
         because the "add a key" picker lists `inkOverride`. */
      const warn = h.match(/読まないキー:[\s\S]*?<\/div>/);
      if (!warn) throw new Error('an unreadable key passed without comment');
      if (!/<code>[^<]*\bink\b[^<]*<\/code>/.test(warn[0])) throw new Error(`warning did not name the key: ${warn[0]}`);
      return 'flagged';
    });

    run('an unset colour reads as unset, not as a decision', () => {
      /* This check used to assert the opposite — that a null colour announced itself as null. That
         was right while `ground` was editable here, because `ground: null` is how a photo template
         says "show the photograph, do not paint over it". Ground has since left this editor with
         the rest of the background settings, and what the null vocabulary actually produced
         afterwards was every unset colour claiming 「この扱いをしない」: a choice nobody made.

         So the assertion is now that an unset colour is blank and silent, and a set one shows its
         value. Both directions matter — a blank field that still reported #FFFFFF would be the
         original lie with the wording removed. */
      const h = formHtml('{"face":"sans"}');
      if (/この扱いをしない|>null</.test(h)) throw new Error('an unset colour still talks about null');
      if (!/placeholder="未設定"/.test(h)) throw new Error('an unset colour did not read as unset');
      if (/class="form-input hp-mono" type="text" value="#/.test(h)) throw new Error('an unset colour showed a concrete value');

      const set = formHtml('{"text":"#8A2846"}');
      if (!/value="#8A2846"/.test(set)) throw new Error('a set colour lost its value');
      return 'ok';
    });

    run('the highlight is picked, not typed', () => {
      /* `highlight` is a bare shape, so the generic branch offered a key-value form — the
         difference between "pick the orange marker" and knowing that `decorationColor` exists.
         Nobody reached it, so every thumbnail kept whatever accent its template already had. The
         presets come from the server; with none loaded the control must still render. */
      const api3 = make(...Object.keys(sandbox).map((k) => (k === '_hpVocab'
        ? { ...vocab, highlights: { marker_orange: { label:'オレンジのマーカー',
            block:{ scale:1.42, color:'#FFFFFF', decoration:'marker', decorationColor:'#E2600B' } } } }
        : sandbox[k])));
      domFor(JSON.stringify({ highlight: { scale:1.42, color:'#FFFFFF', decoration:'marker', decorationColor:'#E2600B' } }));
      api3._renderStyleForm();
      const h = _formHost.innerHTML || '';
      if (/下の JSON/.test(h)) throw new Error('highlight fell through to the JSON');
      if (!/_hpSetHighlight\('marker_orange'\)/.test(h)) throw new Error('no way to pick a preset');
      if (!/hp-hl-chip on/.test(h)) throw new Error('the preset in force is not shown as chosen');
      if (!/_hpTuneHighlight\(\{decorationColor/.test(h)) throw new Error('no way to tune the marker colour');
      if (/undefined|NaN|\[object Object\]/.test(h)) throw new Error('leaked a raw value');
      return 'ok';
    });

    run('the highlight control survives a vocabulary that has not loaded', () => {
      // _hpVocab arrives asynchronously and older servers do not send `highlights` at all.
      const h = formHtml(JSON.stringify({ highlight: { decoration:'underline' } }));
      if (/undefined|\[object Object\]/.test(h)) throw new Error('leaked with no presets available');
      return 'ok';
    });

    run('the background is not this catalogue to set', () => {
      // Removing the controls is the point; leaving the values readable is the compromise. A preset
      // that still pins a ground has to say so and offer to drop it, or the setting becomes
      // invisible *and* still in force — the worst of both.
      const h = formHtml(JSON.stringify({ face:'sans', ground:'#101014', usesPhoto:true }));
      if (/_hpSetKey\('ground'/.test(h)) throw new Error('the background is still editable here');
      if (!/_hpClearGround/.test(h)) throw new Error('a preset pinning a background is not told so');
      return 'ok';
    });

    run('styleSpec form survives wrong types and out-of-range numbers', () => {
      for (const spec of ['{"face":123,"text":"red"}', '{"scrimMax":99}', '{"ground":null}', '{}']) {
        const h = formHtml(spec);
        if (/undefined|NaN|\[object Object\]/.test(h)) throw new Error(`leaked on ${spec}`);
      }
      return 'ok';
    });

    /* The per-line editor.
     *
     * The row is the tap target, so the row must carry the line's own text — a list of identical
     * 「行1 行2 行3」 would be no better than the JSON it replaced. And an authored line is user
     * data: it can be missing its text, hold a custom gradient object, or be mid-edit and
     * unparseable, none of which may produce a broken row or overwrite what is being typed.
     */
    const lineHtml = (lines, open = null) => {
      domForLines(lines);
      const a = vocab ? make(...Object.keys(sandbox).map((k) => (k === '_hpVocab' ? vocab : (k === '_hpOpenLine' ? open : sandbox[k])))) : null;
      a._renderLineForm();
      return _lineHost.innerHTML || '';
    };

    run('line rows name the line they restyle', () => {
      const h = lineHtml(JSON.stringify([{ text:'副業で', scale:0.5 }, { text:'月5万円', scale:1.6, metal:'gold' }]));
      const rows = (h.match(/class="hp-line-row/g) || []).length;
      if (rows !== 2) throw new Error(`expected 2 rows, got ${rows}`);
      // The whole point: you tap the words, not an index.
      if (!h.includes('月5万円')) throw new Error('a row did not carry its own text');
      if (/undefined|NaN|\[object Object\]/.test(h)) throw new Error('leaked a raw value');
      return `${rows} rows`;
    });

    run('opening a line gives it controls, and only it', () => {
      const h = lineHtml(JSON.stringify([{ text:'副業で' }, { text:'月5万円', metal:'gold' }]), 1);
      const ctls = (h.match(/class="hp-ctl"/g) || []).length;
      if (ctls < 5) throw new Error(`expected the line's controls, got ${ctls}`);
      if ((h.match(/hp-line-body/g) || []).length !== 1) throw new Error('more than one line opened at once');
      return `${ctls} controls`;
    });

    run('line editor survives lines a person actually produces', () => {
      for (const [label, v] of [['no text','[{"scale":1}]'], ['empty','[]'], ['unparseable','[oops'],
        ['not an array','{}'], ['custom gradient','[{"text":"x","metal":{"from":"#fff","to":"#000"}}]']]) {
        const h = lineHtml(v, 0);
        if (/undefined|NaN|\[object Object\]/.test(h)) throw new Error(`leaked on ${label}`);
      }
      return 'ok';
    });

    run('glow gets real controls, not a JSON field', () => {
      /* Glow is an object, so the generic branch would send it to the JSON — and it is the setting
         most worth reaching for per line, which is the whole reason the renderer gained per-line
         glow. An unlit line offers to light it; a lit one exposes colour, spread and strength. */
      const off = lineHtml(JSON.stringify([{ text:'月5万円', scale:1.5 }]), 0);
      if (!/この行を光らせる/.test(off)) throw new Error('an unlit line offered no way to light it');
      if (/下の JSON で編集/.test(off.split('発光')[1] ?? '')) throw new Error('glow fell through to the JSON');

      const on = lineHtml(JSON.stringify([{ text:'月5万円', scale:1.5, glow:{ color:'#FF3366', em:0.3, opacity:0.8 } }]), 0);
      if (!/value="#FF3366"/.test(on)) throw new Error('the glow colour did not reach its control');
      if ((on.match(/hp-glow-row/g) || []).length !== 2) throw new Error('expected spread and strength');
      if (!/発光をやめる/.test(on)) throw new Error('no way to turn it back off');
      return 'ok';
    });

    run('a malformed glow falls back rather than rendering nothing', () => {
      // `{color:'oops'}` is the shape a half-finished JSON edit leaves behind.
      const h = lineHtml(JSON.stringify([{ text:'x', glow:{ color:'oops' } }]), 0);
      if (!/value="#FF3366"/.test(h)) throw new Error('did not fall back to a usable colour');
      if (/undefined|NaN/.test(h)) throw new Error('leaked a raw value');
      return 'ok';
    });

    /* Marking which words carry the claim.
     *
     * The marking says *which*; the styleSpec's highlight says *how*. That indirection is the whole
     * feature — a run carrying `palette` bakes one colour into the sample and reaches no article,
     * while an `emph` run is drawn with whatever highlight the preset currently uses. So the line
     * editor has to offer the marking first, and has to say whether a line is marked at all, since
     * "no emphasis on this line" is a design decision rather than an omission. */
    run('a line says whether it marks a claim, and offers to mark one', () => {
      const sel = (line, s, e) => {
        domForLines(line);
        const a = make(...Object.keys(sandbox).map((k) => (k === '_hpVocab' ? vocab
          : k === '_hpOpenLine' ? 0 : k === '_hpRunSel' ? { start: s, end: e } : sandbox[k])));
        a._renderLineForm();
        return _lineHost.innerHTML || '';
      };
      const plain = sel(JSON.stringify([{ text: '待つのは時間の無駄' }]), 4, 8);
      if (!/強調なし/.test(plain)) throw new Error('an unmarked line does not say so');
      if (!/_hpMarkRunEmph\(0,true\)/.test(plain)) throw new Error('no way to mark the selection');

      const marked = sel(JSON.stringify([{ runs: [{ text: '待つのは' }, { text: '時間の無駄', emph: true }] }]), 4, 8);
      if (!/強調あり/.test(marked)) throw new Error('a marked line does not say so');
      if (!/_hpMarkRunEmph\(0,false\)/.test(marked)) throw new Error('no way to clear the marking');
      if (/undefined|NaN|\[object Object\]/.test(marked)) throw new Error('leaked a raw value');
      return 'ok';
    });

    run('an unparseable lines array is reported, not rebuilt from a guess', () => {
      const h = lineHtml('[oops', 0);
      if (/class="hp-line-row/.test(h)) throw new Error('built rows from something it could not read');
      if (!/JSON/.test(h)) throw new Error('said nothing about why the rows are missing');
      return 'refused, with a reason';
    });
  }
}

/* Tapping the picture.
 *
 * The renderer reports where it drew each component; these place a target over each one. The boxes
 * arrive in the hero's own 1280×670 and are laid out in percentages, so an error in the conversion
 * puts every target somewhere plausible-looking and slightly wrong — which is exactly the kind of
 * fault that survives a glance and is caught by arithmetic.
 */
{
  const REG = { width: 1280, height: 670, regions: [
    { kind:'line', index:0, left:340, top:256, right:941, bottom:318 },
    { kind:'line', index:1, left:80,  top:347, right:1200, bottom:459 },
    { kind:'badge', index:0, left:1040, top:72, right:1208, bottom:171 },
  ] };
  const hitsHtml = (regions, open = null) => {
    domForHits();
    const a = make(...Object.keys(sandbox).map((k) => (k === '_hpRegions' ? regions : (k === '_hpOpenLine' ? open : sandbox[k]))));
    a._renderPreviewHits();
    return _hitHost.innerHTML || '';
  };

  run('a target per component, named for what it edits', () => {
    const h = hitsHtml(REG);
    const n = (h.match(/class="hp-hit/g) || []).length;
    if (n !== 3) throw new Error(`expected 3 targets, got ${n}`);
    for (const label of ['1行目', '2行目', 'バッジ']) {
      if (!h.includes(`>${label}<`)) throw new Error(`no target labelled ${label}`);
    }
    return `${n} targets`;
  });

  run('boxes convert to the right place on the picture', () => {
    const h = hitsHtml(REG);
    const got = [...h.matchAll(/left:([\d.]+)%;top:([\d.]+)%;width:([\d.]+)%;height:([\d.]+)%/g)]
      .map((m) => m.slice(1).map(Number));
    // 340/1280, 256/670, 601/1280, 62/670 — computed rather than eyeballed.
    const want = [[26.5625, 38.209, 46.953, 9.254], [6.25, 51.791, 87.5, 16.716], [81.25, 10.746, 13.125, 14.776]];
    got.forEach((g, i) => g.forEach((v, j) => {
      if (Math.abs(v - want[i][j]) > 0.05) throw new Error(`target ${i} coord ${j}: ${v}%, expected ${want[i][j]}%`);
    }));
    return 'all within 0.05%';
  });

  run('the open line is marked on the picture', () => {
    if (!/hp-hit on/.test(hitsHtml(REG, 1))) throw new Error('the selected component is not shown as selected');
    if (/hp-hit on/.test(hitsHtml(REG, null))) throw new Error('marked a component with nothing selected');
    return 'ok';
  });

  run('no regions draws nothing rather than a broken overlay', () => {
    for (const v of [null, undefined, {}, { width:1280, height:670, regions: [] }]) {
      const h = hitsHtml(v);
      if (h.trim()) throw new Error(`drew something for ${JSON.stringify(v)}`);
    }
    return 'ok';
  });

  /* The three authored lengths.
   *
   * These were once a fixed list of demo titles (HP_SAMPLE_TITLES); they are now three sets of
   * lines authored per preset, and the tab shows each one's character count. The count is the part
   * worth guarding: it is how an operator sees that 短い and 長い are still empty, which is exactly
   * the state seeded presets were shipped in and nobody could see. */
  run('sample tabs count each variant, including the empty ones', () => {
    domForHits();
    const variants = { short: [], standard: [{ text:'なぜ赤字でも' }, { text:'株価が上がるのか' }], long: [] };
    const a = make(...Object.keys(sandbox).map((k) =>
      (k === '_hpVariants' ? variants : (k === '_hpVariant' ? 'short' : sandbox[k]))));
    a._renderSampleTabs();
    const h = _hitHost.innerHTML || '';
    const n = (h.match(/class="hp-sample/g) || []).length;
    if (n !== 3) throw new Error(`expected 3 variants, got ${n}`);
    for (const label of ['短い', '標準', '長い']) {
      if (!h.includes(label)) throw new Error(`no tab for ${label}`);
    }
    if (!/標準<span>14字/.test(h)) throw new Error(`the authored variant did not report its length: ${h}`);
    if ((h.match(/<span>0字/g) || []).length !== 2) throw new Error('an empty variant did not say it is empty');
    if (/undefined|NaN/.test(h)) throw new Error('leaked a raw value');
    return 'ok';
  });
}

/* control-plane.js — the パイプライン cards. Its render is pure, so it runs against the shapes
 * GET /api/pipelines actually returns: a healthy card, a failing one, an untracked (X) one, a
 * switched-off one, and the empty and missing-field cases. */
let _cpPauseFlowTest = null;
let _cpRunNowFlowTest = null;
{
  const cpSrc = fs.readFileSync(path.join(root, 'dash/control-plane.js'), 'utf8');
  const cp = new Function('esc', 'localStorage', 'document', `${cpSrc}\nreturn { _cpRender, _cpState, _cpRunNowReasonJa };`)(
    esc, { getItem: () => null, setItem() {} }, { getElementById: () => null, querySelectorAll: () => [] });
  const now = Date.parse('2026-12-07T00:00:00Z');
  const money = (jpy, tracked = true) => ({ usd: jpy / 150, jpy, calls: 3, tracked });
  const data = { generatedAt: '2026-12-06T23:58:00Z', jpyPerUsd: 150, unassignedAgents: ['pr-agent'], pipelines: [
    { id: 'note-publishing', title: 'Note Publishing', cadence: 'x', enabled: true,
      jobs: [{ type: 'note_stats', label: 'note 集計', enabled: true, freq: 'daily', nextRunAt: '2026-12-07T09:00:00Z', lastQueuedAt: '2026-12-06T09:00:00Z' }],
      lastRun: { at: '2026-12-06T21:00:00Z', status: 'completed', taskType: 'article_generate', error: null },
      errorRate7d: { failed: 1, total: 40, rate: 0.025 }, spend7d: money(1234), spend30d: money(5678),
      agents: [{ id: 'article-writer', enabled: true, effectiveModel: 'gemini-pro', overrideModel: null, tokens7d: 9, spend7dUsd: 2 }] },
    { id: 'audits-health', title: 'Audits & Health', cadence: 'y', enabled: true, jobs: [],
      lastRun: { at: '2026-12-06T23:00:00Z', status: 'failed', taskType: 'log_monitor', error: '<b>boom</b>' },
      errorRate7d: { failed: 5, total: 10, rate: 0.5 }, spend7d: money(0), spend30d: money(0), agents: [] },
    { id: 'x-affiliate', title: 'X Affiliate', cadence: 'z', enabled: false, jobs: [{ type: 'x_affiliate_heartbeat', label: 'X 自動投稿', enabled: false, freq: 'daily', nextRunAt: null, lastQueuedAt: null }],
      lastRun: null, errorRate7d: { failed: 0, total: 0, rate: 0 }, spend7d: money(0, false), spend30d: money(0, false), agents: [] },
    { id: 'brand-new', title: 'Brand New', enabled: true },
  ] };
  run('_cpRender empty',   () => cp._cpRender({}, now));
  run('_cpRender null',    () => cp._cpRender(null, now));
  run('_cpRender mixed',   () => {
    const h = cp._cpRender(data, now);
    if ((h.match(/class="cp-card /g) || []).length !== 4) throw new Error('expected 4 cards');
    for (const want of ['note 記事', '動作中', '要確認', '停止中', '未計測', '¥1,234', '1/40', 'Brand New', 'pr-agent', '&lt;b&gt;boom',
      'class="ws-btn"', '>一時停止</button>', '>今すぐ実行</button>', 'data-pipeline-id="note-publishing"',
      'onclick="_cpPause(this.dataset.pipelineId,true)"', 'onclick="_cpRunNow(this.dataset.pipelineId)"']) {
      if (!h.includes(want)) throw new Error(`missing ${want}`);
    }
    if (h.includes('data-pipeline-id="x-affiliate"')) throw new Error('X is switched in its own settings: no pause button');
    if (h.includes('>再開</button>')) throw new Error('nothing is paused: 再開 must not show');
    if (h.includes('<b>boom</b>')) throw new Error('an error message was not escaped');
    return h;
  });
  run('_cpRender paused, busy & error', () => {
    const pausedData = { ...data, pipelines: [{ ...data.pipelines[0], enabled: true, paused: true }, data.pipelines[1]] };
    const h = cp._cpRender(pausedData, now, { busyId: 'note-publishing', error: '<img onerror=1>' });
    if (!h.includes('cp-card is-off') || !h.includes('停止中') || !h.includes('>再開</button>')) throw new Error('paused card must show 停止中 and 再開');
    if (!h.includes('data-pipeline-id="note-publishing" onclick="_cpPause(this.dataset.pipelineId,false)" disabled')) throw new Error('busy card button must be disabled');
    if (h.includes('data-pipeline-id="audits-health" onclick="_cpPause(this.dataset.pipelineId,true)" disabled')) throw new Error('non-busy card button must stay enabled');
    if (!h.includes('&lt;img onerror=1&gt;') || h.includes('<img onerror=1>')) throw new Error('error notice was not escaped');
    const off = cp._cpRender({ ...data, pipelines: [{ ...data.pipelines[0], enabled: false }] }, now);
    if (!off.includes('停止中') || !off.includes('>一時停止</button>')) throw new Error('off but not paused must offer 一時停止, not 再開');
    if (!off.includes('onclick="_cpRunNow(this.dataset.pipelineId)" disabled>今すぐ実行</button>')) throw new Error('off card must disable 今すぐ実行');
    if (!h.includes('data-pipeline-id="note-publishing" onclick="_cpRunNow(this.dataset.pipelineId)" disabled>今すぐ実行</button>')) {
      throw new Error('paused/busy card must disable 今すぐ実行');
    }
    if (h.includes('data-pipeline-id="audits-health" onclick="_cpRunNow(this.dataset.pipelineId)" disabled')) {
      throw new Error('idle non-busy card must keep 今すぐ実行 enabled');
    }
    return h;
  });
  run('_cpRender running & card error', () => {
    const runningFlag = cp._cpRender({ ...data, pipelines: [{ ...data.pipelines[0], running: true }] }, now);
    if (!runningFlag.includes('onclick="_cpRunNow(this.dataset.pipelineId)" disabled>今すぐ実行</button>')) {
      throw new Error('running:true card must disable 今すぐ実行');
    }
    const runningLast = cp._cpRender({ ...data, pipelines: [{ ...data.pipelines[0], lastRun: { ...data.pipelines[0].lastRun, status: 'running' } }] }, now);
    if (!runningLast.includes('onclick="_cpRunNow(this.dataset.pipelineId)" disabled>今すぐ実行</button>')) {
      throw new Error('lastRun.status=running card must disable 今すぐ実行');
    }
    const pendingLast = cp._cpRender({ ...data, pipelines: [{ ...data.pipelines[0], lastRun: { ...data.pipelines[0].lastRun, status: 'pending' } }] }, now);
    if (!pendingLast.includes('onclick="_cpRunNow(this.dataset.pipelineId)" disabled>今すぐ実行</button>')) {
      throw new Error('lastRun.status=pending card must disable 今すぐ実行');
    }
    const cardErr = cp._cpRender(data, now, { errorId: 'note-publishing', error: '<b>一時停止中</b>' });
    if (!cardErr.includes('role="alert">&lt;b&gt;一時停止中&lt;/b&gt;</div>') || cardErr.includes('bud-notice is-bad')) {
      throw new Error('card-scoped error must render escaped inside the card');
    }
    return cardErr;
  });
  run('_cpRunNowReasonJa', () => {
    const r = cp._cpRunNowReasonJa;
    if (r({ reason: 'paused' }) !== '一時停止中です') throw new Error('paused reason mismatch');
    if (r({ reason: 'already_running' }) !== 'すでに実行中です') throw new Error('already_running reason mismatch');
    if (r({ reason: 'spend_cap' }) !== '今月の予算上限に達しています') throw new Error('spend_cap reason mismatch');
    if (r({ error: 'Pipeline is paused' }) !== '一時停止中です') throw new Error('english paused mismatch');
    if (r({ error: 'Pipeline already has a running task' }) !== 'すでに実行中です') throw new Error('english running mismatch');
    if (r({ error: '[token-budget] monthly cap reached' }) !== '今月の予算上限に達しています') throw new Error('english cap mismatch');
    if (r({ error: '今月の予算上限（¥5,000）に達しています' }) !== '今月の予算上限（¥5,000）に達しています') throw new Error('ja message must be kept');
    if (r({}) !== '現在は実行できません') throw new Error('empty 409 fallback mismatch');
    return 'ok';
  });
  run('_cpState thresholds', () => {
    const s = (p) => cp._cpState({ enabled: true, lastRun: { status: 'completed' }, ...p })[0];
    if (s({ errorRate7d: { total: 2, rate: 0.5 } }) !== 'ok') throw new Error('2 runs should not flag');
    if (s({ errorRate7d: { total: 5, rate: 0.2 } }) !== 'bad') throw new Error('20% of 5 should flag');
    if (s({ lastRun: { status: 'abandoned' } }) !== 'bad') throw new Error('a failed last run should flag');
    if (s({ lastRun: null }) !== 'idle') throw new Error('no runs should read as idle');
    const pausedState = cp._cpState({ enabled: true, paused: true, lastRun: { status: 'failed' } });
    if (pausedState[0] !== 'off' || pausedState[1] !== '停止中') throw new Error('paused pipeline must report off / 停止中');
    return 'ok';
  });

  // Interactive pause/resume flow: POST /api/pipelines/:id/pause -> reload GET /api/pipelines.
  _cpPauseFlowTest = async () => {
    const cpBody = { innerHTML: '' };
    const todayHealth = { innerHTML: '' };
    const dom = { 'cp-body': cpBody, 'today-health': todayHealth };
    const calls = [];
    let paused = false;
    let nextPauseRes = null;
    let unauthorizedCount = 0;
    const samplePipelines = () => ({
      generatedAt: '2026-12-06T23:58:00Z',
      jpyPerUsd: 150,
      pipelines: [{
        id: 'note-publishing',
        title: 'Note Publishing',
        enabled: !paused,
        paused,
        jobs: [],
        lastRun: { at: '2026-12-06T21:00:00Z', status: 'completed', taskType: 'article_generate', error: null },
        errorRate7d: { failed: 0, total: 10, rate: 0 },
        spend7d: money(500),
        spend30d: money(2000),
        agents: [],
      }],
    });
    const fakeFetch = async (url, opts = {}) => {
      calls.push({ url, method: opts.method || 'GET', body: opts.body ? JSON.parse(opts.body) : null });
      if (url === 'https://api.test/api/pipelines/note-publishing/pause' && opts.method === 'POST') {
        if (!cpBody.innerHTML.includes('disabled>')) throw new Error('button should be disabled while pause request is in flight');
        if (nextPauseRes) { const r = nextPauseRes; nextPauseRes = null; return r; }
        paused = Boolean(JSON.parse(opts.body).paused);
        return { ok: true, status: 200, json: async () => ({ ok: true, paused }) };
      }
      if (url === 'https://api.test/api/pipelines') {
        return { ok: true, status: 200, json: async () => samplePipelines() };
      }
      throw new Error(`unexpected fetch: ${opts.method || 'GET'} ${url}`);
    };
    const rt = new Function(
      'esc', 'localStorage', 'document', 'fetch', 'apiUrl', '_authHeaders', '_handleUnauthorized',
      `${cpSrc}\nreturn { _fetchPipelines, _cpPause };`
    )(
      esc,
      { getItem: () => null, setItem() {} },
      { getElementById: (id) => dom[id] ?? null, querySelectorAll: () => [] },
      fakeFetch,
      (p) => `https://api.test${p}`,
      () => ({ Authorization: 'Bearer test' }),
      () => { unauthorizedCount++; }
    );

    await rt._fetchPipelines();
    if (!cpBody.innerHTML.includes('動作中') || !cpBody.innerHTML.includes('>一時停止</button>')) {
      throw new Error('initial load should show 動作中 and 一時停止');
    }

    await rt._cpPause('note-publishing', true);
    if (calls[1].url !== 'https://api.test/api/pipelines/note-publishing/pause' || calls[1].method !== 'POST' || calls[1].body.paused !== true) {
      throw new Error('pause call did not POST { paused: true }');
    }
    if (calls[2].url !== 'https://api.test/api/pipelines' || calls[2].method !== 'GET') {
      throw new Error('pause did not reload GET /api/pipelines');
    }
    if (!cpBody.innerHTML.includes('停止中') || !cpBody.innerHTML.includes('>再開</button>')) {
      throw new Error('after pause card must show 停止中 and 再開');
    }
    if (!todayHealth.innerHTML.includes('異常あり：note 記事が停止中')) {
      throw new Error('today health card should reflect paused pipeline');
    }

    await rt._cpPause('note-publishing', false);
    if (calls[3].body.paused !== false || calls[4].url !== 'https://api.test/api/pipelines') {
      throw new Error('resume did not POST { paused: false } and reload');
    }
    if (!cpBody.innerHTML.includes('動作中') || !cpBody.innerHTML.includes('>一時停止</button>')) {
      throw new Error('after resume card must show 動作中 and 一時停止');
    }

    nextPauseRes = { ok: false, status: 500, json: async () => ({ error: 'db down' }) };
    await rt._cpPause('note-publishing', true);
    if (!cpBody.innerHTML.includes('一時停止できませんでした（db down）') || cpBody.innerHTML.includes('disabled>')) {
      throw new Error('failed pause must show error notice and re-enable button');
    }

    nextPauseRes = { ok: false, status: 401, json: async () => ({}) };
    await rt._cpPause('note-publishing', true);
    if (unauthorizedCount !== 1 || cpBody.innerHTML.includes('一時停止できませんでした')) {
      throw new Error('401 pause must invoke _handleUnauthorized without error banner');
    }
  };

  // Interactive run-now flow: POST /api/pipelines/:id/run-now -> reload GET /api/pipelines, and 409 JA reasons.
  _cpRunNowFlowTest = async () => {
    const cpBody = { innerHTML: '' };
    const todayHealth = { innerHTML: '' };
    const dom = { 'cp-body': cpBody, 'today-health': todayHealth };
    const calls = [];
    let lastStatus = 'completed';
    let nextRunRes = null;
    let unauthorizedCount = 0;
    const samplePipelines = () => ({
      generatedAt: '2026-12-06T23:58:00Z',
      jpyPerUsd: 150,
      pipelines: [{
        id: 'note-publishing',
        title: 'Note Publishing',
        enabled: true,
        paused: false,
        jobs: [],
        lastRun: { at: '2026-12-06T21:00:00Z', status: lastStatus, taskType: 'article_generate', error: null },
        errorRate7d: { failed: 0, total: 10, rate: 0 },
        spend7d: money(500),
        spend30d: money(2000),
        agents: [],
      }],
    });
    const fakeFetch = async (url, opts = {}) => {
      calls.push({ url, method: opts.method || 'GET', body: opts.body ? JSON.parse(opts.body) : null });
      if (url === 'https://api.test/api/pipelines/note-publishing/run-now' && opts.method === 'POST') {
        if (!cpBody.innerHTML.includes('onclick="_cpRunNow(this.dataset.pipelineId)" disabled>今すぐ実行</button>')) {
          throw new Error('run-now button should be disabled while request is in flight');
        }
        if (nextRunRes) { const r = nextRunRes; nextRunRes = null; return r; }
        lastStatus = 'running';
        return { ok: true, status: 202, json: async () => ({ ok: true, taskId: 't-1' }) };
      }
      if (url === 'https://api.test/api/pipelines') {
        return { ok: true, status: 200, json: async () => samplePipelines() };
      }
      throw new Error(`unexpected fetch: ${opts.method || 'GET'} ${url}`);
    };
    const rt = new Function(
      'esc', 'localStorage', 'document', 'fetch', 'apiUrl', '_authHeaders', '_handleUnauthorized',
      `${cpSrc}\nreturn { _fetchPipelines, _cpRunNow };`
    )(
      esc,
      { getItem: () => null, setItem() {} },
      { getElementById: (id) => dom[id] ?? null, querySelectorAll: () => [] },
      fakeFetch,
      (p) => `https://api.test${p}`,
      () => ({ Authorization: 'Bearer test' }),
      () => { unauthorizedCount++; }
    );

    await rt._fetchPipelines();
    if (!cpBody.innerHTML.includes('onclick="_cpRunNow(this.dataset.pipelineId)">今すぐ実行</button>')) {
      throw new Error('initial load should enable 今すぐ実行');
    }

    await rt._cpRunNow('note-publishing');
    if (calls[1].url !== 'https://api.test/api/pipelines/note-publishing/run-now' || calls[1].method !== 'POST') {
      throw new Error('run-now did not POST /api/pipelines/:id/run-now');
    }
    if (calls[2].url !== 'https://api.test/api/pipelines' || calls[2].method !== 'GET') {
      throw new Error('run-now did not reload GET /api/pipelines');
    }
    if (!cpBody.innerHTML.includes('onclick="_cpRunNow(this.dataset.pipelineId)" disabled>今すぐ実行</button>')) {
      throw new Error('running pipeline must disable 今すぐ実行 after reload');
    }

    lastStatus = 'completed';
    nextRunRes = { ok: false, status: 409, json: async () => ({ reason: 'budget_cap', error: 'monthly spend cap reached' }) };
    await rt._cpRunNow('note-publishing');
    if (!cpBody.innerHTML.includes('実行できませんでした（今月の予算上限に達しています）')) {
      throw new Error('409 budget_cap must display Japanese reason');
    }

    nextRunRes = { ok: false, status: 409, json: async () => ({ reason: 'paused' }) };
    await rt._cpRunNow('note-publishing');
    if (!cpBody.innerHTML.includes('実行できませんでした（一時停止中です）')) {
      throw new Error('409 paused must display Japanese reason');
    }

    nextRunRes = { ok: false, status: 409, json: async () => ({ error: 'already running' }) };
    await rt._cpRunNow('note-publishing');
    if (!cpBody.innerHTML.includes('実行できませんでした（すでに実行中です）')) {
      throw new Error('409 already running must display Japanese reason');
    }

    nextRunRes = { ok: false, status: 500, json: async () => ({ error: '<boom>' }) };
    await rt._cpRunNow('note-publishing');
    if (!cpBody.innerHTML.includes('実行できませんでした（&lt;boom&gt;）') || cpBody.innerHTML.includes('<boom>')) {
      throw new Error('500 run-now must display escaped error');
    }

    nextRunRes = { ok: false, status: 401, json: async () => ({}) };
    await rt._cpRunNow('note-publishing');
    if (unauthorizedCount !== 1 || cpBody.innerHTML.includes('実行できませんでした')) {
      throw new Error('401 run-now must invoke _handleUnauthorized without error notice');
    }
  };
}

/* control-plane.js, second half — the ワークステーション compact card (_wsRender) and tap sheet
 * (_wsSheet), against the GET /api/workstations body (MAC-RUNNER.md section 6) in every state
 * TEST-PLAN-M3.3 lists: never registered, online, offline for over 2 minutes, paused, revoked,
 * empty and full queue (20-job list), a job refused on the Mac, a failed job, no screenshot,
 * the daily limit, Firestore {_seconds} timestamps, and a 403 for a non-requester. */
{
  const cpSrc = fs.readFileSync(path.join(root, 'dash/control-plane.js'), 'utf8');
  const ws = new Function('esc', 'localStorage', 'document', `${cpSrc}\nreturn { _wsRender, _wsSheet, _wsState, _todayHealthHtml };`)(
    esc, { getItem: () => null, setItem() {} }, { getElementById: () => null, querySelectorAll: () => [] });
  const now = Date.parse('2026-12-07T03:00:00Z');
  const iso = (agoMs) => new Date(now - agoMs).toISOString();
  const day = '2026-12-07';
  const base = { paused: false, requesters: ['lucasmasuno'], limits: { perRequesterDay: { 'browser-check': 20, 'repo-pr': 3 }, queueMax: 10, repoPrDay: 5 } };
  const mac = { id: 'mac-main', name: 'mac-main', status: 'online', version: '0.1.0', capabilities: ['browser-check'], lastSeenAt: iso(12_000), activeJobId: null };
  const job = (o) => ({ id: 'j', type: 'browser-check', status: 'queued', requestedBy: 'lucasmasuno', day,
    params: { url: 'https://dash.example.com/ops', viewport: '390x844', waitMs: 0 }, result: null, error: null, updatedAt: iso(180_000), ...o });
  const done = job({ id: 'j-done', status: 'done', result: { httpStatus: 200, loadMs: 1800, consoleErrors: ['TypeError: x', '<b>404</b> /a.js'],
    failedRequests: [], blockedNavigations: ['https://evil.example/'], screenshotUrl: 'https://storage.example/j-done.png' } });
  const d = (o) => ({ ...base, workstations: [mac], jobs: [], ...o });
  const has = (h, ...want) => { for (const w of want) if (!h.includes(w)) throw new Error(`missing ${w}`); return h; };
  const runDisabled = (h) => /onclick="_wsAct\('run'\)" disabled/.test(h);
  const me = { me: 'lucasmasuno' };

  run('_wsRender null',             () => ws._wsRender(null, {}, now));
  run('_wsSheet null',              () => ws._wsSheet(null, {}, now));
  run('_wsRender forbidden',        () => has(ws._wsRender({ forbidden: true }, {}, now), '依頼権限がありません'));
  run('_wsSheet forbidden',         () => has(ws._wsSheet({ forbidden: true }, {}, now), '依頼権限がありません'));
  run('_wsRender never registered', () => has(ws._wsRender(d({ workstations: [] }), me, now), '登録', 'ws-name'));
  run('_wsRender register token',   () => has(ws._wsRender(d({ workstations: [] }), { token: 'abc.def' }, now), 'abc.def', '一度'));
  run('_wsRender online compact',   () => {
    const h = has(ws._wsRender(d({ jobs: [done] }), me, now), 'mac-main', 'オンライン', 'dash.example.com/ops', 'HTTP 200', '_wsOpen(\'run\')', '実行', '詳細 ›');
    if ((h.match(/class="ws-btn is-pri"/g) || []).length !== 1) throw new Error('card must have exactly one primary button');
    if (h.includes('id="ws-url"') || h.includes('トークン失効') || h.includes('j-done.png')) throw new Error('details should stay behind the tap sheet');
    if (h.includes('● オンライン')) throw new Error('duplicate literal dot inside status pill');
    return h;
  });
  run('_wsRender running job line', () => has(ws._wsRender(d({ jobs: [job({ id: 'j-run', status: 'running' }), job({ id: 'j-q', status: 'queued' })] }), me, now), '実行中', 'dash.example.com/ops', '待機 1件'));
  run('_wsRender paused compact',   () => {
    const h = has(ws._wsRender(d({ paused: true }), me, now), '一時停止中', '_wsAct(\'pause\')', '再開', '詳細 ›');
    if ((h.match(/class="ws-btn is-pri"/g) || []).length !== 1) throw new Error('paused card must have one primary button');
    return h;
  });
  run('_wsRender revoked compact',  () => {
    const h = has(ws._wsRender(d({ workstations: [{ ...mac, status: 'revoked' }] }), me, now), '失効済み', '_wsAct(\'rotate\'', 'トークン再発行', '詳細 ›');
    if (h.includes("_wsAct('revoke'")) throw new Error('revoke should not appear once revoked');
    return h;
  });
  run('_wsRender firestore time',   () => has(ws._wsRender(d({ workstations: [{ ...mac, lastSeenAt: { _seconds: (now - 30_000) / 1000, _nanoseconds: 0 } }] }), me, now), 'オンライン'));
  run('_wsRender offline > 2m',     () => has(ws._wsRender(d({ workstations: [{ ...mac, lastSeenAt: iso(5 * 60_000) }] }), me, now), 'オフライン', '5分前'));
  run('_wsRender never seen',       () => has(ws._wsRender(d({ workstations: [{ ...mac, status: 'offline', lastSeenAt: null, version: null }] }), me, now), 'オフライン'));
  // 今日's status head (案B): one line on what is broken, then the fine count and the Mac.
  const pipe = (id, o) => ({ id, enabled: true, errorRate7d: { failed: 0, total: 5, rate: 0 }, lastRun: { status: 'completed', at: iso(3_600_000) }, ...o });
  run('_todayHealthHtml empty',      () => { if (ws._todayHealthHtml(null, null, me, now) !== '') throw new Error('no data must render nothing'); return 'ok'; });
  run('_todayHealthHtml all fine',   () => {
    const h = has(ws._todayHealthHtml({ pipelines: [pipe('note-publishing'), pipe('x-affiliate')] }, { forbidden: true }, me, now), 'すべて正常', 'パイプライン 2件', '運用 ›', "navTo('overview',true)");
    if (h.includes('依頼権限') || h.includes('不明')) throw new Error('403 must leave the Mac out quietly (P5)');
    return h;
  });
  run('_todayHealthHtml broken + paused Mac', () => {
    const h = has(ws._todayHealthHtml({ pipelines: [pipe('note-publishing', { lastRun: { status: 'failed', at: iso(7_200_000) } }), pipe('x-affiliate', { enabled: false }), pipe('core-chat')] },
      d({ paused: true }), me, now), '異常あり：note 記事が失敗（ほか1件）', '他1パイプライン正常', 'Mac 一時停止中', 'dg-dot is-bad');
    if (h.includes('すべて正常')) throw new Error('all-fine line shown next to broken pipelines');
    if (h.includes('ws-btn')) throw new Error('Mac controls belong on 運用, not the 今日 head');
    return h;
  });
  run('_todayHealthHtml no Mac',     () => {
    const h = ws._todayHealthHtml({ pipelines: [pipe('core-chat')] }, d({ workstations: [] }), me, now);
    if (h.includes('未登録') || h.includes('ws-name')) throw new Error('no registered Mac must be left out of 今日');
    return h;
  });
  run('_wsSheet online',            () => {
    const h = has(ws._wsSheet(d({ jobs: [done] }), me, now), 'オンライン', 'たった今', '1<small> / 20', '0.1.0', '200', '1.8秒', '390×844', 'j-done.png', 'エラーの詳細（3）', '一時停止', 'トークン失効', 'トークン再発行', 'lucasmasuno');
    if (h.includes('<b>404</b>')) throw new Error('a console error was not escaped');
    if (runDisabled(h)) throw new Error('run should be enabled');
    return h;
  });
  run('_wsSheet offline > 2m',      () => has(ws._wsSheet(d({ workstations: [{ ...mac, lastSeenAt: iso(5 * 60_000) }] }), me, now), 'オフライン', '5分前', 'キューで待ちます'));
  run('_wsSheet paused',            () => has(ws._wsSheet(d({ paused: true }), me, now), '一時停止中', '再開'));
  run('_wsSheet revoked',           () => {
    const h = has(ws._wsSheet(d({ workstations: [{ ...mac, status: 'revoked' }] }), me, now), '失効済み', 'トークン再発行');
    if (h.includes("_wsAct('revoke'")) throw new Error('revoke should be gone once revoked');
    if (!runDisabled(h)) throw new Error('run should be disabled when revoked');
    return h;
  });
  run('_wsSheet queue empty',       () => has(ws._wsSheet(d(), me, now), 'キュー（0 / 10）', '待機中のジョブはありません', 'まだ実行されていません'));
  run('_wsSheet queue full + 20 cap', () => {
    const jobs = Array.from({ length: 24 }, (_, i) => job({ id: `j-${i}`, status: i === 0 ? 'running' : i <= 10 ? 'queued' : 'done', day: '2026-12-06' }));
    const h = has(ws._wsSheet(d({ jobs }), me, now), 'キュー（11 / 10）', 'キューが上限に達しています', '実行中', '待機中');
    if (!runDisabled(h)) throw new Error('run should be disabled with a full queue');
    if ((h.match(/class="ws-job"/g) || []).length !== 20) throw new Error('sheet should show the last 20 jobs');
    if ((h.match(/_wsAct\('cancel'/g) || []).length !== 10) throw new Error('every shown queued job gets cancel');
    return h;
  });
  run('_wsSheet refused',           () => has(ws._wsSheet(d({ jobs: [job({ id: 'j-r', status: 'failed', requestedBy: 'dev2', error: 'refused on the Mac: origin not allowed', params: { url: 'https://other-site.example/login', viewport: '390x844' } })] }), me, now), '拒否', 'other-site.example/login', 'dev2', 'origin not allowed', 'まだ実行されていません'));
  run('_wsSheet failed',            () => has(ws._wsSheet(d({ jobs: [job({ id: 'j-f', status: 'failed', error: 'timeout after 120s', params: { url: 'https://dash.example.com/ops', viewport: '1280x800' } })] }), me, now), '失敗', 'timeout after 120s', '1280×800', 'スクリーンショットなし'));
  run('_wsSheet no screenshot',     () => has(ws._wsSheet(d({ jobs: [{ ...done, result: { ...done.result, screenshotUrl: null } }] }), me, now), 'スクリーンショットなし'));
  run('_wsSheet http screenshot',   () => {
    const h = ws._wsSheet(d({ jobs: [{ ...done, result: { ...done.result, screenshotUrl: 'javascript:alert(1)' } }] }), me, now);
    if (h.includes('javascript:')) throw new Error('only https screenshots may render');
    return h;
  });
  run('_wsSheet daily limit',       () => {
    const jobs = Array.from({ length: 20 }, (_, i) => ({ ...done, id: `d-${i}` }));
    const h = has(ws._wsSheet(d({ jobs }), me, now), '20<small> / 20', '本日の上限（20件）に達しました');
    if (!runDisabled(h)) throw new Error('run should be disabled at the daily limit');
    if (ws._wsSheet(d({ jobs }), { me: 'dev2' }, now).includes('本日の上限')) throw new Error('the limit is per requester');
    return h;
  });
  run('_wsState', () => {
    if (ws._wsState({ ...mac, status: 'revoked' }, true, now)[0] !== 'bad') throw new Error('revoked wins over paused');
    if (ws._wsState({ ...mac, status: 'online', lastSeenAt: iso(3 * 60_000) }, false, now)[0] !== 'off') throw new Error('stale online is offline');
    return 'ok';
  });
}

/* 記事 (Dash Glass M3.2): a magazine tile has one main button (承認 / 停止 / 再開) plus 詳細 ›, the
 * status colour only in its dot, and 削除 only in the detail panel's menu. */
{
  const tile = (o) => api._categoryTile({ id:'c1', name:'AI活用', status:'paused', frequency:'daily', visual:{}, rating:{}, ...o });
  for (const [status, want, dot] of [['suggested','承認','is-warn'], ['active','停止','is-ok'], ['paused','再開','is-off'], ['blocked','復帰','is-bad']]) {
    run(`_categoryTile ${status}`, () => {
      const h = tile({ status, createdAt:new Date().toISOString() });
      if ((h.match(/class="ws-btn is-pri"/g) || []).length !== 1) throw new Error('tile must have one primary button');
      if (!h.includes(`>${want}</button>`) || !h.includes('詳細 ›')) throw new Error(`tile missing ${want} or detail tap`);
      if (!h.includes(`dg-dot ${dot}`)) throw new Error(`tile missing ${dot} dot`);
      if (h.includes('deleteCategory') || /style="background:color-mix/.test(h)) throw new Error('delete or a coloured chip leaked onto the tile');
      return h;
    });
  }
}
/* 読者の反応 (Note M3.3): reader results on the magazine tile and in its detail sheet. A flag adds a
 * pill and a reason but never a second button; unmeasured numbers are left out, not shown as 0; the
 * manual ★ stays separate from the reader score. */
{
  const R = (o) => ({ totalOnNote:7, settled:6, tooNew:1, totalLikes:2, meanLikes:0.3, zeroLikeCount:5, zeroLikeRate:0.83,
    measuredViews:6, totalViews:84, meanViews:14, measuredRevenue:0, revenueYen:null, readerScore:1.5, reachBasis:'views+likes',
    flag:'ok', flagReason:'', ...o });
  const cases = {
    ok:           R({ meanViews:52, meanLikes:2.8, zeroLikeRate:0.1, revenueYen:2400, measuredRevenue:2, readerScore:4.1 }),
    weak:         R({ flag:'weak', flagReason:'反応が平均の26%（直近6本）' }),
    zero_reach:   R({ flag:'zero_reach', flagReason:'公開7本すべてスキ0・平均閲覧6', settled:7, tooNew:0, meanViews:6, meanLikes:0, totalLikes:0, zeroLikeRate:1, readerScore:1 }),
    insufficient: R({ flag:'insufficient', flagReason:'公開3日以上があと3本必要', totalOnNote:3, settled:2, tooNew:1, measuredViews:0, meanViews:null, totalViews:null, readerScore:null, reachBasis:null }),
    missing:      undefined,
  };
  const cat = (results) => ({ id:'c1', name:'AI活用', status:'paused', frequency:'daily', visual:{}, rating:{ average:3.5, count:4 }, style:{}, results });
  const oneButton = (h) => { if ((h.match(/class="ws-btn is-pri"/g) || []).length !== 1) throw new Error('tile must keep one primary button'); };
  const noInlineColour = (h) => {
    const bare = h.replace(/<span class="acard-pal">[\s\S]*?<\/span>/g, '');
    if (/style="[^"]*(?:color|background)\s*:/.test(bare)) throw new Error('inline colour leaked into the results');
  };
  for (const [name, results] of Object.entries(cases)) {
    run(`_categoryTile results ${name}`, () => {
      const h = api._categoryTile(cat(results));
      oneButton(h); noInlineColour(h);
      const pill = { weak:'ws-tag is-warn">要見直し', zero_reach:'ws-tag is-bad">反応ゼロ' }[name];
      if (pill ? !h.includes(pill) : /ws-tag is-(warn|bad)/.test(h)) throw new Error(`flag pill wrong for ${name}`);
      if (name === 'missing' && h.includes('acard-results')) throw new Error('no results must mean no results line');
      if (name === 'ok' && !h.includes('閲覧 52/本 · ♡2.8/本 · 売上 ¥2,400')) throw new Error('ok line must join measured numbers');
      if (name === 'weak' && (!h.includes('閲覧 14/本 · ♡0.3/本') || h.includes('売上') || !h.includes('反応が平均の26%'))) throw new Error('weak line must omit unmeasured sales and show the reason');
      if (name === 'insufficient' && (!h.includes('acard-results is-muted">集計中 2/5本 · ♡0.3/本') || h.includes('閲覧'))) throw new Error('insufficient must say 集計中 and omit views');
      if (!h.includes('★3.5')) throw new Error('manual ★ footer must stay');
      return h;
    });
    run(`_catResultsBlock ${name}`, () => {
      const h = api._catResultsBlock(cat(results));
      if (name === 'missing') { if (h) throw new Error('no results must mean no block'); return 'ok'; }
      noInlineColour(h);
      if (!h.includes('読者の反応') || !h.includes('手動評価') || !h.includes('自動更新なし')) throw new Error('block must keep manual ★ apart');
      if ((name === 'insufficient') === h.includes('読者評価')) throw new Error('reader score shows only from 5 settled posts');
      if ((name === 'ok') !== h.includes('<span>売上</span>')) throw new Error('sales cell only when measured');
      if (name === 'weak' && !h.includes('cat-results-why">反応が平均の26%')) throw new Error('flag reason missing');
      if (name === 'insufficient' && !h.includes('あと3本必要')) throw new Error('insufficient must say how many more');
      return h;
    });
  }
  run('_catResultsLine too new', () => {
    const h = api._catResultsLine(cat(R({ totalOnNote:2, settled:0, tooNew:2, meanLikes:null, meanViews:null, flag:'insufficient' })));
    if (!h.includes('公開直後 2本（3日後に集計）')) throw new Error('too-new line missing');
    return h;
  });
  run('_catResultsLine nothing on note', () => {
    if (api._catResultsLine(cat(R({ totalOnNote:0, settled:0 })))) throw new Error('nothing on note must mean no line');
    return 'ok';
  });
  run('_categoryEditor results', () => {
    const h = api._categoryEditor(cat(cases.weak));
    if (!h.includes('読者の反応') || h.indexOf('読者の反応') > h.indexOf('書き方')) throw new Error('読者の反応 must sit above 書き方');
    if (!h.includes('手動 ★3.5')) throw new Error('header must label the manual ★');
    return h;
  });
  run('_categoryEditor no results', () => {
    const h = api._categoryEditor(cat(undefined));
    if (h.includes('読者の反応')) throw new Error('no results must mean no block');
    return h;
  });
  run('_categoryEditor style switches', () => {
    const toggle = (h, path) => h.match(new RegExp(`<input type="checkbox"( checked)? onchange="quickSetCategory\\('c1','${path}'`))?.[1] === ' checked';
    const off = api._categoryEditor(cat(undefined));
    if (toggle(off, 'style.researchFirst') || !toggle(off, 'style.tryIt') || toggle(off, 'style.requireTrial')) throw new Error('unset style must show research off, try on, required off');
    const on = api._categoryEditor({ ...cat(undefined), style: { researchFirst: true, tryIt: false, requireTrial: true } });
    if (!toggle(on, 'style.researchFirst') || toggle(on, 'style.tryIt') || !toggle(on, 'style.requireTrial')) throw new Error('stored flags must show as stored');
    return on;
  });
  run('_categoryEditor skeletonMode', () => {
    const picked = (h) => h.match(/<input type="hidden" id="catq-skel-c1" value="([^"]*)">/)?.[1];
    const def = api._categoryEditor(cat(undefined));
    if (!def.includes('<span>骨格</span>')) throw new Error('骨格 row missing');
    if (picked(def) !== 'none') throw new Error(`unset skeletonMode must default to none, got ${picked(def)}`);
    if (!/quickSetCategory\('c1','style\.skeletonMode','lens'\)/.test(def)) throw new Error('lens chip must save style.skeletonMode');
    const lens = api._categoryEditor({ ...cat(undefined), style: { skeletonMode: 'lens' } });
    if (picked(lens) !== 'lens') throw new Error('stored lens skeletonMode must be selected');
    return lens;
  });
  run('_categoryEditor trendMode', () => {
    const picked = (h) => h.match(/<input type="hidden" id="catq-trend-c1" value="([^"]*)">/)?.[1];
    const hasBtn = (h, v, label, isOn) => new RegExp(
      `class="seg-btn${isOn ? ' on' : ''}" role="radio"\\s+aria-checked="${isOn}" data-v="${v}"[^>]*onclick="_segPick\\(this\\);quickSetCategory\\('c1','style\\.trendMode','${v}'\\)">${label}</button>`
    ).test(h);
    const def = api._categoryEditor(cat(undefined));
    if (!def.includes('<span>トレンド活用</span>')) throw new Error('トレンド活用 row missing');
    if (picked(def) !== 'none') throw new Error(`unset trendMode must default to none, got ${picked(def)}`);
    if (!hasBtn(def, 'none', '使わない', true) || !hasBtn(def, 'light', '補助的に使う', false) || !hasBtn(def, 'mashup', '掛け合わせ', false)) {
      throw new Error('default trendMode buttons or handlers wrong');
    }
    const light = api._categoryEditor({ ...cat(undefined), style: { trendMode: 'light' } });
    if (picked(light) !== 'light' || !hasBtn(light, 'light', '補助的に使う', true) || !hasBtn(light, 'none', '使わない', false)) {
      throw new Error('stored light trendMode must be selected');
    }
    const mashup = api._categoryEditor({ ...cat(undefined), style: { trendMode: 'mashup' } });
    if (picked(mashup) !== 'mashup' || !hasBtn(mashup, 'mashup', '掛け合わせ', true)) {
      throw new Error('stored mashup trendMode must be selected');
    }
    try {
      sandbox.CAT_META.trendModes = [
        { id: 'none', label: '使わない', hint: 'meta none hint' },
        { id: 'light', label: '補助的に使う', hint: 'meta light hint' },
        { id: 'mashup', label: '掛け合わせ', hint: 'meta mashup hint' },
      ];
      const withMeta = api._categoryEditor({ ...cat(undefined), style: { trendMode: 'mashup' } });
      if (!withMeta.includes('meta mashup hint')) throw new Error('CAT_META.trendModes should override fallback');
      const noMetaApi = make(...Object.values({ ...sandbox, CAT_META: null }));
      const noMeta = noMetaApi._categoryEditor(cat(undefined));
      if (!hasBtn(noMeta, 'none', '使わない', true)) throw new Error('null CAT_META must fall back to built-in trendModes');
    } finally {
      delete sandbox.CAT_META.trendModes;
    }
    return light;
  });
  run('_catAlertStrip', () => {
    const list = [cat(cases.weak), cat(cases.zero_reach)];
    const h = api._catAlertStrip(list, false);
    if (!h.includes('要見直しのマガジン 2件') || !h.includes('反応ゼロ 1件 · 伸び悩み 1件') || !h.includes('dg-dot is-bad') || !h.includes('対象だけ見る')) throw new Error('strip summary wrong');
    if (!api._catAlertStrip(list, true).includes('すべて表示')) throw new Error('filter toggle label wrong');
    if (api._catAlertStrip([], false)) throw new Error('no flags must mean no strip');
    return h;
  });
  run('_buildCategoryCards blocked magazine not flagged', () => {
    // A rejected magazine stops running, so its frozen results must not keep it up for review.
    const keep = sandbox.CATEGORIES.slice();
    sandbox.CATEGORIES.splice(0, sandbox.CATEGORIES.length,
      { ...cat(cases.weak), id:'c_live', status:'active' }, { ...cat(cases.zero_reach), id:'c_blk', status:'blocked' });
    try {
      const h = api._buildCategoryCards();
      if (!h.includes('要見直しのマガジン 1件') || h.includes('反応ゼロ')) throw new Error('blocked magazine still counted or tagged');
      const d = api._catResultsBlock({ ...cat(cases.zero_reach), status:'blocked' });
      if (/ws-tag is-(warn|bad)/.test(d) || d.includes('cat-results-why')) throw new Error('blocked magazine detail still flagged');
      return h;
    } finally { sandbox.CATEGORIES.splice(0, sandbox.CATEGORIES.length, ...keep); }
  });
  run('_buildCategoryCards no flags', () => {
    Object.assign(sandbox.CATEGORIES[0], { status:'active', frequency:'daily', visual:{}, rating:{} });
    const h = api._buildCategoryCards();
    if (h.includes('dg-cat-alert')) throw new Error('strip must hide when nothing is flagged');
    return h;
  });
}
{
  const heldSrc = fs.readFileSync(path.join(root, 'dash/held.js'), 'utf8');
  const hd = new Function('esc', `${heldSrc}\nreturn { _heldRow, _renderHeld, setRows: (a) => { _heldArticles = a; } };`)(esc);
  run('_heldRow held', () => {
    const h = hd._heldRow({ id:'a1', status:'held', title:'下書き', charCount:3200, heroFindings:[{}] });
    if ((h.match(/class="ws-btn is-pri"/g) || []).length !== 1 || !h.includes('releaseHeld')) throw new Error('held row needs one primary 公開');
    if (!h.includes('dropHeld') || !h.includes('ws-tag is-bad')) throw new Error('held row missing 外す or the image flag');
    if (h.includes('chip-')) throw new Error('old coloured chip on held row');
    return h;
  });
  run('_heldRow published', () => {
    const h = hd._heldRow({ id:'a2', status:'published', title:'公開', wikiUrl:'https://example.com/w' });
    if (h.includes('releaseHeld') || !h.includes('ws-tag is-ok')) throw new Error('published row must show a tag, not actions');
    return h;
  });
  run('_renderHeld bar', () => {
    hd.setRows([{ id:'a1', status:'held', title:'下書き' }]);
    const h = hd._renderHeld();
    if (!h.includes('releaseSelectedHeld') || !h.includes("navTo('note-import', true)")) throw new Error('held bar lost bulk publish or WXR');
    return h;
  });
}
let _nbFlowTest = null;
{
  const nbSrc = fs.readFileSync(path.join(root, 'dash/note-batches.js'), 'utf8');
  const nb = new Function(
    'esc',
    `${nbSrc}\nreturn { _nbRenderList, _nbRenderDetail, _nbRenderLaunchForm, _nbResolveSpendGuard, _nbParseUrls, _nbValidateForm, _nbResolveItems, _nbFlags, _nbCounts, _nbFileNameFromHeader };`
  )(esc);
  const now = Date.parse('2026-12-08T12:00:00Z');
  const cats = new Map([['c1', 'AI活用'], ['c2', '暮らし'], ['c3', '読書']]);
  const runningBatch = {
    id: 'nb_run_1',
    status: 'running',
    createdAt: { _seconds: Math.floor((now - 15 * 60_000) / 1000) },
    input: { mode: 'categories', categoryIds: ['c1', 'c2'], count: 10, delivery: 'hold' },
    budget: { batchCapYen: 500, spentYen: 180 },
    counts: { total: 10, done: 3, running: 2, queued: 4, failed: 1, cancelled: 0 },
    angles: [
      { index: 0, categoryId: 'c1', title: 'AIメモ術', status: 'done', articleId: 'art1', costYen: 60 },
      { index: 1, categoryId: 'c2', title: '朝の段取り', status: 'done', articleId: 'art2', costYen: 55, censorFlags: ['表現注意'] },
      { index: 2, categoryId: 'c1', title: '生成中の記事', status: 'running', articleId: null },
      { index: 3, categoryId: 'c2', title: '失敗した記事', status: 'failed', articleId: null, error: 'factcheck: 出典不足' },
    ],
  };
  const doneBatch = {
    id: 'nb_done_2',
    name: '週末まとめパック',
    status: 'completed',
    createdAt: '2026-12-07T08:00:00Z',
    input: { mode: 'categories', categoryIds: ['c1', 'c2', 'c3'], count: 4, delivery: 'hold' },
    budget: { batchCapYen: 400, spentYen: 210 },
    counts: { total: 4, done: 4, running: 0, queued: 0, failed: 0, cancelled: 0 },
    export: { lastExportedAt: '2026-12-07T09:00:00Z', articleCount: 4 },
  };
  const stoppedBatch = {
    id: 'nb_stop_3',
    status: 'stopped_budget',
    stopReason: 'daily_cap',
    createdAt: '2026-12-06T08:00:00Z',
    input: { mode: 'categories', categoryIds: ['c1'], count: 10, delivery: 'hold' },
    budget: { batchCapYen: 500, spentYen: 300 },
    counts: { total: 10, done: 5, cancelled: 5, failed: 0, running: 0, queued: 0 },
  };
  const articlesMap = new Map([
    ['art1', { id: 'art1', title: 'AIメモ術（確定タイトル）', charCount: 3200, heroUrl: 'https://cdn.example.com/hero1.png', heroFindings: [{ message: '文字切れ' }], qualityFlags: ['構成を確認'] }],
    ['art2', { id: 'art2', title: '朝の段取り', charCount: 2400, heroUrl: 'javascript:alert(1)', claimCheck: { passed: false, reason: '数値未確認' } }],
  ]);

  run('_nbRenderList empty', () => {
    const h = nb._nbRenderList([], cats, now);
    if (!h.includes('bud-empty') || h.includes('<form')) throw new Error('empty batch list should show plain empty state with no launch form');
    return h;
  });
  run('_nbRenderList summary, progress, cancel only on active', () => {
    const h = nb._nbRenderList([runningBatch, doneBatch, stoppedBatch], cats, now);
    const sumPos = h.indexOf('nb-summary-card');
    const listPos = h.indexOf('nb-list');
    if (sumPos < 0 || listPos < 0 || !(sumPos < listPos)) throw new Error('answer-first summary must precede batch list (P1)');
    for (const want of ['実行中 1件', '完了 1件', 'AI活用・暮らし', '3/10件 下書き済み', '失敗 1件', '15分前', '作成中', '週末まとめパック', 'AI活用・暮らし ほか1件', '書き出し済み', '予算上限で停止', '1日の予算上限に達したため停止しました']) {
      if (!h.includes(want)) throw new Error(`batch list missing ${want}`);
    }
    if ((h.match(/onclick="cancelNoteBatch/g) || []).length !== 1) throw new Error('cancel button must render only on the active batch');
    if ((h.match(/class="ws-btn is-pri"/g) || []).length !== 3) throw new Error('each batch card needs one primary 開く button (P2)');
    if (h.includes('不明')) throw new Error('raw 不明 must not appear (P5)');
    return h;
  });
  run('_nbRenderDetail articles, hero, flags, keep/drop, cancel', () => {
    const h = nb._nbRenderDetail(runningBatch, articlesMap, cats, new Set(['art2']), now, false);
    for (const want of [
      'AIメモ術（確定タイトル）', 'https://cdn.example.com/hero1.png', '3,200字',
      '画像を確認', '品質を確認', '表現を確認', '事実関係を確認',
      '1/2件を選択中（1件除外）', '除外', '作成中', '失敗', 'factcheck: 出典不足',
      'バッチを中止', 'WXR書き出し', '‹ バッチ一覧に戻る',
    ]) {
      if (!h.includes(want)) throw new Error(`batch detail missing ${want}`);
    }
    if (h.includes('javascript:')) throw new Error('unsafe heroUrl leaked into batch detail');
    if ((h.match(/class="held-check nb-check"/g) || []).length !== 2) throw new Error('only drafted exportable articles may have keep/drop checkboxes');
    if ((h.match(/ checked onchange="/g) || []).length !== 1) throw new Error('unticked article must not be checked');
    return h;
  });
  run('_nbRenderDetail all dropped disables export & completed hides cancel', () => {
    const stoppedDetail = nb._nbRenderDetail({
      ...stoppedBatch,
      angles: [{ index: 0, categoryId: 'c1', title: '記事A', status: 'done', articleId: 'art1' }],
    }, articlesMap, cats, new Set(['art1']), now, false);
    if (stoppedDetail.includes('バッチを中止')) throw new Error('non-active batch must not show cancel button');
    if (!stoppedDetail.includes('disabled onclick="exportNoteBatchWxr')) throw new Error('export button must be disabled when 0 articles are kept');
    return stoppedDetail;
  });
  run('_nbRenderDetail XSS escaping', () => {
    const h = nb._nbRenderDetail({
      id: 'nb_"x"',
      name: '<script>alert(1)</script>',
      status: 'completed',
      counts: { total: 1, done: 1 },
      angles: [{ index: 0, title: '<img src=x onerror=1>', status: 'done', articleId: 'a\'1', error: '<b>err</b>' }],
    }, new Map(), cats, new Set(), now, false);
    if (h.includes('<script>') || h.includes('<img src=x') || h.includes('<b>err</b>')) throw new Error('raw HTML leaked into batch detail');
    return h;
  });
  run('_nbFileNameFromHeader', () => {
    if (nb._nbFileNameFromHeader('attachment; filename="batch-123.xml"', 'b1') !== 'batch-123.xml') throw new Error('plain filename parse failed');
    if (nb._nbFileNameFromHeader("attachment; filename*=UTF-8''note%20batch.xml", 'b1') !== 'note batch.xml') throw new Error('utf8 filename parse failed');
    if (nb._nbFileNameFromHeader('', 'nb_1') !== 'note-batch-nb_1.xml') throw new Error('fallback filename failed');
    return 'ok';
  });
  run('_nbResolveSpendGuard server values + fallback JST daily sum', () => {
    const fromServer = nb._nbResolveSpendGuard({
      spendCap: { dailyCapYen: 1800, defaultBatchCapYen: 600, maxBatchCapYen: 1500, estimatedArticleCostYen: 70 },
      daily: { spentYen: 420 },
    }, [], now);
    if (fromServer.dailyCapYen !== 1800 || fromServer.dailySpentYen !== 420 || fromServer.dailyRemainingYen !== 1380 || fromServer.maxBatchCapYen !== 1500 || fromServer.effectiveMaxBatchCapYen !== 1380 || fromServer.dailySource !== 'server') {
      throw new Error(`unexpected server spend guard: ${JSON.stringify(fromServer)}`);
    }
    const fromBatches = nb._nbResolveSpendGuard({ batches: [runningBatch, doneBatch] }, [runningBatch, doneBatch], now);
    // runningBatch is 15m before now (same JST day, spentYen=180); doneBatch is previous day (spentYen=210, ignored)
    if (fromBatches.dailyCapYen !== 1500 || fromBatches.dailySpentYen !== 180 || fromBatches.dailyRemainingYen !== 1320 || fromBatches.dailySource !== 'batches') {
      throw new Error(`unexpected fallback spend guard: ${JSON.stringify(fromBatches)}`);
    }
    return 'ok';
  });
  run('_nbParseUrls dedupe and reject invalid schemes', () => {
    const p = nb._nbParseUrls('https://example.com/a\n\nhttps://example.com/b\nhttps://example.com/a\njavascript:alert(1)\nnot-a-url');
    if (JSON.stringify(p.urls) !== '["https://example.com/a","https://example.com/b"]') throw new Error(`unexpected parsed urls: ${JSON.stringify(p)}`);
    if (p.duplicateCount !== 1 || p.invalid.length !== 2) throw new Error(`unexpected duplicate/invalid counts: ${JSON.stringify(p)}`);
    return 'ok';
  });
  run('_nbValidateForm categories, urls, and R2.1 spend cap refusals', () => {
    const catList = [
      { id: 'c1', name: 'AI活用', status: 'active' },
      { id: 'c2', name: '暮らし', status: 'paused' },
      { id: 'c_blk', name: '却下済み', status: 'blocked' },
    ];
    const guard = nb._nbResolveSpendGuard({ spendCap: { dailyCapYen: 1500, defaultBatchCapYen: 500, maxBatchCapYen: 2000, estimatedArticleCostYen: 60 }, daily: { spentYen: 400 } }, [], now);
    const okCats = nb._nbValidateForm({ mode: 'categories', categoryIds: ['c1', 'c2'], count: 5, budgetYen: '500', delivery: 'hold', concurrency: 2 }, guard, catList);
    if (!okCats.valid || okCats.overCap || JSON.stringify(okCats.payload) !== '{"mode":"categories","categoryIds":["c1","c2"],"count":5,"budgetYen":500,"concurrency":2,"delivery":"hold"}') {
      throw new Error(`valid categories form failed: ${JSON.stringify(okCats)}`);
    }
    const warnEst = nb._nbValidateForm({ mode: 'categories', categoryIds: ['c1'], count: 10, budgetYen: '500', delivery: 'hold', concurrency: 2 }, guard, catList);
    if (!warnEst.valid || !warnEst.warnings.length) throw new Error('estimated cost over budgetYen should warn while allowing capped run');
    const overMax = nb._nbValidateForm({ mode: 'categories', categoryIds: ['c1'], count: 5, budgetYen: '2500', delivery: 'hold', concurrency: 2 }, guard, catList);
    if (overMax.valid || !overMax.overCap || overMax.payload !== null) throw new Error('budgetYen over maxBatchCapYen must be refused');
    const overRem = nb._nbValidateForm({ mode: 'categories', categoryIds: ['c1'], count: 5, budgetYen: '1200', delivery: 'hold', concurrency: 2 }, guard, catList);
    if (overRem.valid || !overRem.overCap || overRem.payload !== null) throw new Error('budgetYen over dailyRemainingYen (1100) must be refused');
    const hitDaily = nb._nbResolveSpendGuard({ dailyCapYen: 1500, dailySpentYen: 1500 }, [], now);
    const refusedDaily = nb._nbValidateForm({ mode: 'categories', categoryIds: ['c1'], count: 3, budgetYen: '300' }, hitDaily, catList);
    if (refusedDaily.valid || !refusedDaily.overCap) throw new Error('daily cap reached must refuse submission');
    const okUrls = nb._nbValidateForm({ mode: 'urls', urlsText: 'https://example.com/1\nhttps://example.com/2', budgetYen: '300', delivery: 'hold', concurrency: 2 }, guard, catList);
    if (!okUrls.valid || JSON.stringify(okUrls.payload) !== '{"mode":"urls","urls":["https://example.com/1","https://example.com/2"],"count":2,"budgetYen":300,"concurrency":2,"delivery":"hold"}') {
      throw new Error(`valid urls form failed: ${JSON.stringify(okUrls)}`);
    }
    const badUrls = nb._nbValidateForm({ mode: 'urls', urlsText: 'https://example.com/1\nftp://bad.test/x', budgetYen: '300' }, guard, catList);
    if (badUrls.valid || badUrls.payload !== null) throw new Error('invalid URL line must refuse submission');
    return 'ok';
  });
  run('_nbRenderLaunchForm spend cap banner, categories/urls modes, escaping', () => {
    const catList = [
      { id: 'c1', name: 'AI活用', status: 'active' },
      { id: 'c2', name: '暮らし<script>x</script>', status: 'paused' },
      { id: 'c3', name: 'ブロック済み', status: 'blocked' },
    ];
    const guard = nb._nbResolveSpendGuard({ spendCap: { dailyCapYen: 1500, defaultBatchCapYen: 500, maxBatchCapYen: 2000, estimatedArticleCostYen: 60 }, daily: { spentYen: 300 } }, [], now);
    const hCat = nb._nbRenderLaunchForm({ mode: 'categories', categoryIds: ['c1'], count: 5, budgetYen: '500', delivery: 'hold', concurrency: 2 }, catList, guard);
    for (const want of ['新しいバッチ', '今日の利用 ¥300 / ¥1,500', '残り ¥1,200', '1バッチ上限 ¥2,000', 'マガジンから選ぶ', 'URLを貼る', 'AI活用', '停止中', 'バッチを開始']) {
      if (!hCat.includes(want)) throw new Error(`launch form missing ${want}`);
    }
    if (hCat.includes('ブロック済み')) throw new Error('blocked category must not appear in launch form');
    if (hCat.includes('<script>x</script>')) throw new Error('raw HTML leaked into launch form');
    if (hCat.indexOf('nb-cap-box') > hCat.indexOf('nb-mode-tabs')) throw new Error('spend cap summary must precede inputs (P1)');
    const hOver = nb._nbRenderLaunchForm({ mode: 'urls', urlsText: 'https://example.com/a', budgetYen: '2500', delivery: 'hold', concurrency: 2 }, catList, guard);
    if (!hOver.includes('id="nb-launch-submit" class="ws-btn is-pri" disabled') || !hOver.includes('1バッチの予算上限（¥2,000）を超えています。')) {
      throw new Error('over-cap launch form must disable submit and explain the cap');
    }
    return hCat;
  });
  run('dash/index.html + app.js + glass.css note-batches wiring', () => {
    const html = fs.readFileSync(path.join(root, 'dash/index.html'), 'utf8');
    const glassCss = fs.readFileSync(path.join(root, 'shared/glass.css'), 'utf8');
    const nbScript = html.indexOf('src="note-batches.js');
    const appScript = html.indexOf('src="app.js');
    if (!html.includes('id="page-note-batches" data-dest="articles"') || !html.includes('id="note-batches-body"')) {
      throw new Error('dash/index.html missing #page-note-batches or #note-batches-body');
    }
    if (!html.includes('onclick="openNoteBatchForm()"') || !html.includes('新しいバッチ')) {
      throw new Error('dash/index.html missing 新しいバッチ launch trigger');
    }
    if (nbScript < 0 || appScript < 0 || nbScript > appScript) {
      throw new Error('note-batches.js must load before app.js in dash/index.html');
    }
    if (!src.includes("['note-batches','バッチ']") || !src.includes('_loadNoteBatches()')) {
      throw new Error('dash/app.js missing 記事 › バッチ registration or _loadNoteBatches hook');
    }
    for (const sel of ['html.dg .nb-summary-card', 'html.dg .nb-art-row', 'html.dg .nb-launch-card']) {
      if (!glassCss.includes(sel)) throw new Error(`shared/glass.css missing ${sel}`);
    }
    return 'ok';
  });
  run('note-batches interactive launch, export & cancel flow', () => {
    const calls = [];
    const downloads = [];
    const toasts = [];
    let confirmResult = false;
    let confirmCount = 0;
    let createMode = 'ok';
    let serverBatches = [runningBatch];
    const host = { innerHTML: '' };
    const fakeDoc = {
      hidden: false,
      getElementById: (id) => (id === 'note-batches-body' ? host : id === 'page-note-batches' ? { classList: { contains: () => false } } : null),
      createElement: () => ({ click() { downloads.push({ href: this.href, download: this.download }); }, remove() {} }),
      body: { appendChild() {} },
    };
    const fakeFetch = async (url, opts = {}) => {
      calls.push({ url, opts });
      if (url.endsWith('/export')) {
        return {
          ok: true,
          status: 200,
          headers: { get: (k) => (k.toLowerCase() === 'content-type' ? 'application/xml; charset=utf-8' : k.toLowerCase() === 'content-disposition' ? 'attachment; filename="nb_run_1.xml"' : null) },
          blob: async () => new Blob(['<rss/>'], { type: 'application/xml' }),
        };
      }
      if (url.endsWith('/cancel')) {
        return { ok: true, status: 200, json: async () => ({ status: 'cancelled' }) };
      }
      if (url.endsWith('/api/note-batches') && opts.method === 'POST') {
        if (createMode === '429') {
          return { ok: false, status: 429, json: async () => ({ error: 'Daily spend cap reached', dailyCapYen: 1500, dailySpentYen: 1500 }) };
        }
        const reqBody = JSON.parse(opts.body);
        const created = {
          id: reqBody.mode === 'urls' ? 'nb_new_url' : 'nb_new_cat',
          status: 'queued',
          createdAt: new Date(now).toISOString(),
          input: reqBody,
          budget: { batchCapYen: reqBody.budgetYen, spentYen: 0 },
          counts: { total: reqBody.count, done: 0, queued: reqBody.count, running: 0, failed: 0, cancelled: 0 },
        };
        serverBatches = [created, ...serverBatches];
        return { ok: true, status: 201, json: async () => ({ batchId: created.id, status: created.status, batch: created }) };
      }
      if (url.includes('/api/note-batches/')) {
        return { ok: true, status: 200, json: async () => runningBatch };
      }
      if (url.includes('/api/note-batches')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            batches: serverBatches,
            spendCap: { dailyCapYen: 1500, defaultBatchCapYen: 500, maxBatchCapYen: 2000, estimatedArticleCostYen: 60 },
            daily: { spentYen: 200 },
          }),
        };
      }
      if (url.includes('/api/articles')) {
        return { ok: true, status: 200, json: async () => ({ articles: [...articlesMap.values()] }) };
      }
      return { ok: true, status: 200, json: async () => ({ categories: [{ id: 'c1', name: 'AI活用', status: 'active' }, { id: 'c2', name: '暮らし', status: 'paused' }] }) };
    };
    class MockURL extends URL {
      static createObjectURL() { return 'blob:test'; }
      static revokeObjectURL() {}
    }
    const fakeWin = { confirm: () => { confirmCount += 1; return confirmResult; } };
    const rt = new Function(
      'esc', 'apiUrl', '_authHeaders', '_handleUnauthorized', 'showToast', 'fetch', 'document', 'window', 'URL', 'Blob', 'setTimeout', 'clearTimeout',
      `${nbSrc}\nreturn { _loadNoteBatches, openNoteBatch, closeNoteBatch, toggleNoteBatchArticle, toggleAllNoteBatchArticles, exportNoteBatchWxr, cancelNoteBatch, openNoteBatchForm, closeNoteBatchForm, setNoteBatchMode, toggleNoteBatchCategory, setNoteBatchCount, updateNoteBatchField, submitNoteBatch };`
    )(esc, (p) => `https://api.test${p}`, () => ({ Authorization: 'Bearer test' }), () => {}, (m, t) => toasts.push([m, t]), fakeFetch, fakeDoc, fakeWin, MockURL, Blob, () => 0, () => {});
    if (typeof rt.openNoteBatch !== 'function' || typeof rt.exportNoteBatchWxr !== 'function' || typeof rt.submitNoteBatch !== 'function') throw new Error('missing interactive handlers');
    _nbFlowTest = async () => {
      await rt._loadNoteBatches();
      rt.openNoteBatchForm();
      if (!host.innerHTML.includes('新しいバッチ') || !host.innerHTML.includes('今日の利用 ¥200 / ¥1,500')) {
        throw new Error('openNoteBatchForm did not render launch form with R2.1 spend guard');
      }
      // Over-cap submission must be refused client-side without calling POST
      rt.toggleNoteBatchCategory('c1', true);
      rt.updateNoteBatchField('budgetYen', '2500');
      const blocked = await rt.submitNoteBatch({ preventDefault() {} });
      if (blocked !== false || calls.some((c) => c.url.endsWith('/api/note-batches') && c.opts.method === 'POST')) {
        throw new Error('over-cap submit must be refused before POST /api/note-batches');
      }
      // Valid categories batch creation
      rt.updateNoteBatchField('budgetYen', '400');
      rt.setNoteBatchCount(5);
      const createdCat = await rt.submitNoteBatch({ preventDefault() {} });
      const catPost = calls.find((c) => c.url === 'https://api.test/api/note-batches' && c.opts.method === 'POST');
      if (!createdCat || !catPost) throw new Error('valid categories batch did not POST /api/note-batches');
      const catBody = JSON.parse(catPost.opts.body);
      if (catBody.mode !== 'categories' || JSON.stringify(catBody.categoryIds) !== '["c1"]' || catBody.count !== 5 || catBody.budgetYen !== 400 || catBody.delivery !== 'hold') {
        throw new Error(`unexpected categories POST payload: ${catPost.opts.body}`);
      }
      if (host.innerHTML.includes('id="nb-launch-form"') || !host.innerHTML.includes('0/5件 下書き済み')) {
        throw new Error('created categories batch did not close form and appear in list');
      }
      // Valid URLs batch creation
      rt.openNoteBatchForm();
      rt.setNoteBatchMode('urls');
      rt.updateNoteBatchField('urlsText', 'https://example.com/one\nhttps://example.com/two');
      rt.updateNoteBatchField('budgetYen', '300');
      const createdUrl = await rt.submitNoteBatch({ preventDefault() {} });
      const urlPosts = calls.filter((c) => c.url === 'https://api.test/api/note-batches' && c.opts.method === 'POST');
      const urlBody = JSON.parse(urlPosts[1].opts.body);
      if (!createdUrl || urlBody.mode !== 'urls' || JSON.stringify(urlBody.urls) !== '["https://example.com/one","https://example.com/two"]' || urlBody.count !== 2) {
        throw new Error(`unexpected urls POST payload: ${urlPosts[1]?.opts?.body}`);
      }
      if (!host.innerHTML.includes('URL指定（2件）')) throw new Error('created URL batch did not appear in list');
      // 429 daily cap server rejection keeps form open with clear error
      createMode = '429';
      rt.openNoteBatchForm();
      rt.toggleNoteBatchCategory('c2', true);
      rt.updateNoteBatchField('budgetYen', '300');
      const rejected = await rt.submitNoteBatch({ preventDefault() {} });
      if (rejected !== false || !host.innerHTML.includes('id="nb-launch-form"') || !host.innerHTML.includes('今日の予算上限に達しているため作成できませんでした')) {
        throw new Error('429 rejection did not keep form open with Japanese error');
      }
      rt.closeNoteBatchForm();
      // Existing R3.1 detail, export & cancel checks
      await rt.openNoteBatch('nb_run_1');
      if (!host.innerHTML.includes('AIメモ術（確定タイトル）')) throw new Error('openNoteBatch did not render batch detail');
      rt.toggleNoteBatchArticle('art2', false);
      if (!host.innerHTML.includes('1/2件を選択中（1件除外）')) throw new Error('untick did not update selection summary');
      await rt.exportNoteBatchWxr('nb_run_1');
      const exp = calls.find((c) => c.url === 'https://api.test/api/note-batches/nb_run_1/export');
      if (!exp || exp.opts.method !== 'POST') throw new Error('export POST was not called');
      const body = JSON.parse(exp.opts.body);
      if (JSON.stringify(body.articleIds) !== '["art1"]' || JSON.stringify(body.dropIds) !== '["art2"]') {
        throw new Error(`unexpected export payload: ${exp.opts.body}`);
      }
      if (!downloads.length || downloads[0].download !== 'nb_run_1.xml') throw new Error('WXR xml download was not triggered');
      confirmResult = false;
      await rt.cancelNoteBatch('nb_run_1');
      if (confirmCount !== 1 || calls.some((c) => c.url.endsWith('/cancel'))) throw new Error('cancel must not fire when confirm is declined (P6)');
      confirmResult = true;
      await rt.cancelNoteBatch('nb_run_1');
      if (!calls.some((c) => c.url === 'https://api.test/api/note-batches/nb_run_1/cancel' && c.opts.method === 'POST')) {
        throw new Error('cancel POST did not fire after confirm');
      }
      if (!toasts.some(([m, t]) => t === 'success' && m.includes('WXR'))) throw new Error('missing export success toast');
    };
    return 'ok';
  });
}
let _devBoardLoadTest = null;
{
  const devSrc = fs.readFileSync(path.join(root, 'dash/dev-board.js'), 'utf8');
  const db = new Function('esc', `${devSrc}\nreturn { _renderDevBoard, _devIssueRow, _devBlockedRow, _devParseSpecRef, _devCompareVer, _devDecision };`)(esc);
  const now = Date.parse('2026-12-08T08:00:00Z');
  const specs = [
    { id: 'note-bulk-v2', title: 'note-bulk-v2', version: '1.1', status: 'approved', path: 'docs/specs/note-bulk-v2.md' },
    { id: 'agent-control-v2', title: 'agent-control-v2', version: '1.0', status: 'shifting', path: 'docs/specs/agent-control-v2.md' },
  ];
  const issues = [
    { repo: 'hachi-core', number: 199, title: 'カテゴリを hold に切替（dry run）', stage: 'ready-for-ai', proj: 'proj:note-bulk', specRef: 'docs/specs/note-bulk-v2.md@v1.1', pr: { number: 187, state: 'open', checks: 'pending' } },
    { repo: 'hachi-core', number: 200, title: 'tasks-article.js 分割', stage: 'in-review', proj: 'note-bulk', specRef: 'note-bulk-v2@v1.1', pr: { number: 197, state: 'open', checks: 'passing' } },
    { repo: 'hachi-public', number: 55, title: 'Dash 開発パネル', stage: 'idea', proj: 'note-bulk', pr: { number: 56, state: 'open', checks: 'failing' } },
    { repo: 'hachi-core', number: 203, title: 'Mac の Hachi 作業ユーザー設定', stage: 'stage:blocked-decision', proj: 'agent-control' },
    { repo: 'hachi-core', number: 202, title: '48 エージェントの棚卸し', stage: 'spec', proj: 'agent-control', specRef: 'docs/specs/agent-control-v2.md@v1.0' },
    { repo: 'hachi-core', number: 204, title: 'repo-pr ジョブ', stage: 'ready-for-ai', proj: 'agent-control', specRef: 'docs/specs/agent-control-v2.md@v0.9' },
  ];
  run('_renderDevBoard null + empty', () => {
    const a = db._renderDevBoard(null, now);
    const b = db._renderDevBoard({ specs: [], issues: [] }, now);
    if (!a.includes('bud-empty') || !b.includes('bud-empty')) throw new Error('missing empty state');
    return a + b;
  });
  run('_renderDevBoard full board', () => {
    const h = db._renderDevBoard({ specs, issues, fetchedAt: '2026-12-08T07:57:00Z' }, now);
    const blockedPos = h.indexOf('dev-card-blocked');
    const notePos = h.indexOf('>note-bulk<');
    const specsPos = h.indexOf('aria-label="仕様書"');
    if (blockedPos < 0 || notePos < 0 || !(blockedPos < notePos && notePos < specsPos)) {
      throw new Error('card order must be 判断待ち -> proj groups -> 仕様書');
    }
    if ((h.match(/Mac の Hachi 作業ユーザー設定/g) || []).length !== 1) {
      throw new Error('判断待ち issue must not be duplicated inside its proj card');
    }
    for (const want of [
      '判断待ち', 'レビュー', 'AI待ち', '仕様', 'アイデア',
      'core #203 · agent-control',
      'Tandem で回答 ↗',
      'href="https://hachi-org.github.io/tandem/?board=hachi" target="_blank" rel="noopener"',
      '仕様 v1.1', '仕様 v1.0', '仕様 v0.9', '仕様が更新済み', '承認済み', '見直し中',
      'PR #187 確認中', 'PR #197', 'PR #56 失敗',
      'dg-dot is-ok', 'dg-dot is-warn', 'dg-dot is-bad', 'dg-dot is-off',
      'https://github.com/hachi-admin/hachi-core/issues/203',
      'https://github.com/hachi-admin/hachi-public/issues/55',
      'https://github.com/hachi-admin/hachi-core/blob/main/docs/specs/note-bulk-v2.md',
      'v1.1', 'v1.0', '3分前',
    ]) {
      if (!h.includes(want)) throw new Error(`dev board missing ${want}`);
    }
    return h;
  });
  run('_renderDevBoard escaping + safe urls', () => {
    const h = db._renderDevBoard({
      specs: [{ id: 's1', title: '<b>spec</b>', version: '2.0', status: 'draft', path: 'docs/specs/s1.md', url: 'javascript:alert(1)' }],
      issues: [{ repo: 'hachi-core', number: 9, title: '<img src=x onerror=1>', stage: 'ready-for-ai', proj: 'p1', url: 'javascript:alert(2)', specDrift: true }],
    }, now);
    if (h.includes('javascript:') || h.includes('<img ') || h.includes('<b>spec</b>')) {
      throw new Error('unsafe URL or raw HTML leaked into dev board');
    }
    if (!h.includes('https://github.com/hachi-admin/hachi-core/issues/9') || !h.includes('仕様が更新済み')) {
      throw new Error('fallback GitHub URL or explicit specDrift flag missing');
    }
    return h;
  });
  run('_renderDevBoard specDrift object from API', () => {
    const h = db._renderDevBoard({
      specs: [],
      issues: [{ repo: 'hachi-core', number: 10, title: 'drift', stage: 'ready-for-ai', proj: 'p1', specRef: 'docs/specs/p1.md@v1.0', specDrift: { pinned: '1.0', current: '1.1' } }],
    }, now);
    if (!h.includes('仕様が更新済み') || !h.includes('title="v1.0 → v1.1"')) {
      throw new Error('object specDrift must show the chip with a v<pinned> → v<current> tooltip');
    }
    return h;
  });
  run('dash/index.html + app.js dev board wiring', () => {
    const html = fs.readFileSync(path.join(root, 'dash/index.html'), 'utf8');
    const devScript = html.indexOf('src="dev-board.js');
    const appScript = html.indexOf('src="app.js');
    if (!html.includes('id="page-dev" data-dest="ops"') || !html.includes('id="dev-board-body"')) {
      throw new Error('dash/index.html missing #page-dev or #dev-board-body');
    }
    if (devScript < 0 || appScript < 0 || devScript > appScript) {
      throw new Error('dev-board.js must load before app.js in dash/index.html');
    }
    if (!src.includes("['dev','開発']") || !src.includes('_loadDevBoard()')) {
      throw new Error('dash/app.js missing 運用 › 開発 registration or _loadDevBoard hook');
    }
    return 'ok';
  });
  run('_renderDevBoard 判断待ち read-only rows + Tandem link (no inline form)', () => {
    const h = db._renderDevBoard({
      viewer: 'lucasmasuno',
      specs: [{ id: 'dash-theme', title: 'dash-theme', version: '1.2', status: 'approved', path: 'docs/specs/dash-theme.md' }],
      issues: [
        {
          repo: 'hachi-public',
          number: 95,
          title: '画面のテーマ',
          stage: 'blocked-decision',
          proj: 'governance',
          specRef: 'docs/specs/dash-theme.md@v1.2',
          createdAt: '2026-12-06T08:00:00Z',
          decision: {
            question: '画面のテーマはどちらにしますか？',
            options: [
              { label: 'フラット', effect: '軽いが、全画面の調整が必要' },
              { label: 'ガラス風', effect: '今のDashに近い。追加作業が少ない', recommended: true },
            ],
            decider: '@lucasmasuno',
            spec: 'docs/specs/dash-theme.md@v1.2',
          },
        },
        {
          repo: 'hachi-core',
          number: 203,
          title: 'Mac の作業ユーザー設定',
          stage: 'blocked-decision',
          proj: 'agent-control',
          decision: {
            question: '作業ユーザーはどれにしますか？',
            options: [{ label: 'A' }, { label: 'B' }],
            decider: 'dev2',
          },
        },
        {
          repo: 'hachi-core',
          number: 210,
          title: 'すでに決まった課題',
          stage: 'decided',
          proj: 'governance',
        },
      ],
    }, now);
    for (const want of [
      '画面のテーマはどちらにしますか？',
      '作業ユーザーはどれにしますか？',
      'public #95 · governance · 決める人 @lucasmasuno',
      'core #203 · agent-control · 決める人 @dev2',
      'https://github.com/hachi-admin/hachi-core/blob/main/docs/specs/dash-theme.md',
      '仕様 v1.2',
      '起票 2日前',
      'https://github.com/hachi-admin/hachi-public/issues/95',
      'https://github.com/hachi-admin/hachi-core/issues/203',
      'Tandem で回答 ↗',
      'href="https://hachi-org.github.io/tandem/?board=hachi" target="_blank" rel="noopener"',
      'すでに決まった課題',
      '決定済み',
    ]) {
      if (!h.includes(want)) throw new Error(`read-only blocked card missing ${want}`);
    }
    if ((h.match(/Tandem で回答 ↗/g) || []).length !== 2) {
      throw new Error('every active 判断待ち row must link to Tandem');
    }
    for (const banned of [
      '<input', 'type="radio"', '<textarea', 'その他（自由に書く）',
      '決定して GitHub に反映', '今回は見送る', '⭐ おすすめ',
      '判断待ち · あなたの担当', '判断待ち · ほかの人',
    ]) {
      if (h.includes(banned)) throw new Error(`inline decision form remnant found: ${banned}`);
    }
    if (devSrc.includes('/api/dev/decisions')) {
      throw new Error('dash/dev-board.js must not call /api/dev/decisions');
    }
    return h;
  });
  run('_renderDevBoard shows 決定済み when label is gone + escapes decision fields', () => {
    const h = db._renderDevBoard({
      viewer: 'lucasmasuno',
      specs: [],
      issues: [
        {
          repo: 'hachi-public',
          number: 96,
          title: 'label gone',
          stage: 'blocked-decision',
          labels: ['stage:decided', 'proj:governance'],
          decision: {
            question: '<b>どの案にしますか？</b>',
            options: [{ label: '<img src=x>', effect: '<script>1</script>' }, { label: 'B' }],
            decider: '<lucas>',
          },
        },
      ],
    }, now);
    if (!h.includes('決定済み') || h.includes('Tandem で回答 ↗')) {
      throw new Error('issue without stage:blocked-decision label must show 決定済み without Tandem answer link');
    }
    if (h.includes('<b>どの案にしますか？</b>') || h.includes('<img src=x>') || h.includes('<script>')) {
      throw new Error('raw HTML leaked into decision row');
    }
    return h;
  });
  run('dev-board _loadDevBoard fetches /api/dev/board read-only', () => {
    const calls = [];
    const host = { innerHTML: '' };
    const fakeDoc = { getElementById: (id) => (id === 'dev-board-body' ? host : null) };
    const boardPayload = {
      specs: [{ id: 'dash-refresh', title: 'dash-refresh', version: '1.0', status: 'approved', path: 'docs/specs/dash-refresh.md' }],
      issues: [
        {
          repo: 'hachi-public',
          number: 95,
          title: 'テーマ選択',
          stage: 'blocked-decision',
          proj: 'dash-refresh',
          decision: { question: 'テーマはどれ？', decider: 'lucasmasuno' },
        },
      ],
    };
    const fakeFetch = async (url, opts = {}) => {
      calls.push({ url, opts });
      if (url.endsWith('/api/dev/board')) {
        return { ok: true, status: 200, json: async () => boardPayload };
      }
      return { ok: false, status: 404, json: async () => ({ error: 'not found' }) };
    };
    const rt = new Function(
      'esc', 'apiUrl', '_authHeaders', '_handleUnauthorized', 'fetch', 'document',
      `${devSrc}\nreturn { _loadDevBoard };`
    )(esc, (p) => `https://api.test${p}`, () => ({ Authorization: 'Bearer test' }), () => {}, fakeFetch, fakeDoc);
    _devBoardLoadTest = async () => {
      await rt._loadDevBoard();
      if (calls.length !== 1 || calls[0].url !== 'https://api.test/api/dev/board') {
        throw new Error('_loadDevBoard must only GET /api/dev/board');
      }
      if (!host.innerHTML.includes('Tandem で回答 ↗') || !host.innerHTML.includes('https://hachi-org.github.io/tandem/?board=hachi')) {
        throw new Error('_loadDevBoard did not render Tandem link');
      }
      if (host.innerHTML.includes('<input') || host.innerHTML.includes('決定して GitHub に反映')) {
        throw new Error('_loadDevBoard rendered removed inline decision controls');
      }
    };
    return 'ok';
  });
}
{
  const budSrc = fs.readFileSync(path.join(root, 'dash/budget.js'), 'utf8');
  const bd = new Function('esc', `${budSrc}\nreturn { _renderBudget, _renderNoteImport, _renderBundles };`)(esc);
  run('_renderBudget folds long help text (P1)', () => {
    const h = bd._renderBudget({
      current: { month: '2026-12', capJpy: 3000, spentJpy: 450, remainingJpy: 2550, byDay: [{ day: 1, jpy: 450 }], byModel: [], searches: 2, freeSearchesLeft: 10, heldUsd: 0 },
      forecast: { projectedJpy: 1200, dailyUsd: 0.3, basis: 'ledger', articlesPerDay: 2 },
      settings: { jpyPerUsd: 155, safety: 1.2 },
    });
    const kpiPos = h.indexOf('class="bud-kpis"');
    const capPos = h.indexOf('id="budget-cap"');
    const detailsPos = h.indexOf('<details class="bud-rules bud-help-details">');
    const helpPos = h.indexOf('30秒以内に反映されます');
    const closePos = h.indexOf('</details>', detailsPos);
    if (kpiPos < 0 || capPos < 0 || !(kpiPos < capPos)) throw new Error('budget KPIs must appear before cap form');
    if (detailsPos < 0 || closePos < 0 || !(detailsPos < helpPos && helpPos < closePos)) {
      throw new Error('long 月間予算 help paragraphs must be folded inside closed <details class="bud-rules bud-help-details">');
    }
    if (!h.includes('AI Studio の Spend') || !h.includes('換算 ¥155/$・安全率 120%')) {
      throw new Error('folded budget help must keep existing copy intact');
    }
    return h;
  });
  run('_renderBudget over & reached notices', () => {
    const over = bd._renderBudget({
      current: { month: '2026-12', capJpy: 1000, spentJpy: 800, remainingJpy: 200 },
      forecast: { projectedJpy: 1500, capHitDay: 22, billedJpyAtMost: 1000, dailyUsd: 0.5 },
      settings: { jpyPerUsd: 155, safety: 1.2 },
    });
    const reached = bd._renderBudget({
      current: { month: '2026-12', capJpy: 1000, spentJpy: 1000, remainingJpy: 0, capReachedAt: '2026-12-10T00:00:00Z' },
      forecast: { projectedJpy: 1500, dailyUsd: 0.5 },
      settings: { jpyPerUsd: 155, safety: 1.2 },
    });
    if (!over.includes('bud-notice is-warn') || !over.includes('22日ごろ')) throw new Error('missing over-pace budget notice');
    if (!reached.includes('bud-notice is-bad') || !reached.includes('今月は上限に達しました')) throw new Error('missing cap-reached budget notice');
    return over + reached;
  });
  run('_renderNoteImport', () => {
    const h = bd._renderNoteImport({ articles:[{ id:'x1', title:'記事A', bundled:true }, { id:'x2', title:'記事B' }], skipped:[{ id:'x3', title:'古い記事' }] });
    for (const want of ['bulkImportUnpublished', 'ws-tag is-ok', '未作成', '古い記事']) if (!h.includes(want)) throw new Error(`note import missing ${want}`);
    if (h.includes('chip-')) throw new Error('old coloured chip on note import');
    return h;
  });
  run('_renderBundles', () => {
    const h = bd._renderBundles({ bundles:[{ id:'b1', label:'1/1', count:2, bytes:2048, fileName:'n.xml' }] });
    if ((h.match(/class="ws-btn is-pri"/g) || []).length !== 1 || !h.includes('markNoteImported')) throw new Error('bundle needs one primary 保存 and インポート済み');
    return h;
  });
}

/* X affiliate (Dash Glass M3.7 + P1): glass tokens, status dots, answer-first operations + folded details. */
{
  const xSrc = fs.readFileSync(path.join(root, 'dash/x-affiliate.js'), 'utf8');
  const dashCss = fs.readFileSync(path.join(root, 'dash/dashboard.css'), 'utf8');
  const glassCss = fs.readFileSync(path.join(root, 'shared/glass.css'), 'utf8');
  run('x-affiliate glass markup & P1 operations', () => {
    new Function(xSrc);
    for (const want of ['statusDot', 'primaryButton', 'rowMenu', 'rowDetails', 'x-card-acts', 'x-ops-summary', 'x-ops-head', 'x-ops-strip', 'x-budget-lead', 'x-budget-details', 'x-budget-kpis', 'x-runs-more', 'x-notif-more', 'x-approved-more', 'x-skill-admin-details']) {
      if (!xSrc.includes(want)) throw new Error(`dash/x-affiliate.js missing ${want}`);
    }
    const opsPanel = xSrc.slice(xSrc.indexOf("sectionPanel('operations'"), xSrc.indexOf('activatePanel(state.activePanel)'));
    const sumIdx = opsPanel.indexOf("id: 'x-ops-summary'");
    const budIdx = opsPanel.indexOf("id: 'x-budget'");
    if (sumIdx < 0 || budIdx < 0 || !(sumIdx < budIdx)) {
      throw new Error('X BOT operations panel must render #x-ops-summary before #x-budget (P1)');
    }
    const budgetFn = xSrc.slice(xSrc.indexOf('function renderBudget('), xSrc.indexOf('async function loadBudget('));
    const warnIdx = budgetFn.indexOf('応答不明の予約');
    const detailIdx = budgetFn.indexOf('x-budget-details');
    if (warnIdx < 0 || detailIdx < 0 || !(warnIdx < detailIdx)) {
      throw new Error('renderBudget must surface warnings before folded x-budget-details (P1)');
    }
    if (/#[0-9a-fA-F]{3,6}\b/.test(xSrc.replace(/#PR|#xentry|#x_code|#x-[a-z-]+|#page-[a-z-]+/g, ''))) {
      throw new Error('hard-coded hex colour in dash/x-affiliate.js');
    }
    return 'ok';
  });
  run('x-affiliate css tokens', () => {
    const xBlock = dashCss.slice(dashCss.indexOf('/* X affiliate management cards */'), dashCss.indexOf('/* ── Hero preset editor'));
    if (/#[0-9a-fA-F]{3,6}\b/.test(xBlock.replace(/#fff\b/gi, ''))) throw new Error('hard-coded colour left in dashboard.css X affiliate block');
    if (xBlock.includes('var(--accent)') || xBlock.includes('var(--error)')) throw new Error('undefined CSS var in dashboard.css X affiliate block');
    for (const sel of ['html.dg .x-section-tabs', 'html.dg .x-card', 'html.dg .x-workspace-tabs', 'html.dg .x-ops-head', 'html.dg .x-ops-strip', 'html.dg .x-budget-details', 'html.dg .x-budget-kpis', 'html.dg .x-row-details', 'html.dg .x-product-review-progress', 'html.dg #page-budget .bud-help-details']) {
      if (!glassCss.includes(sel)) throw new Error(`shared/glass.css missing ${sel}`);
    }
    return 'ok';
  });
  run('glass.css P6 iOS switches + P4 held selected rim', () => {
    const ruleBody = (sel) => {
      const idx = glassCss.indexOf(`${sel}{`);
      if (idx < 0) throw new Error(`shared/glass.css missing ${sel}`);
      return glassCss.slice(idx + sel.length + 1, glassCss.indexOf('}', idx));
    };
    const track = ruleBody('html.dg .cat-switch-track');
    const knob = ruleBody('html.dg .cat-switch-track::after');
    const onTrack = ruleBody('html.dg .cat-switch input:checked + .cat-switch-track');
    const onKnob = ruleBody('html.dg .cat-switch input:checked + .cat-switch-track::after');
    if (!track.includes('rgba(60,60,67') || !track.includes('!important')) throw new Error('off switch track must show pill tint and override dashboard.css !important shadow');
    if (!onTrack.includes('var(--dg-live)') || !onTrack.includes('!important')) throw new Error('on switch track must use --dg-live and override !important shadow');
    if (!knob.includes('background:#fff') || !onKnob.includes('background:#fff') || onKnob.includes('var(--acc)')) {
      throw new Error('switch knob must stay white in both states (not --acc black dot)');
    }
    const heldSel = ruleBody('html.dg .held-row.is-sel');
    if (heldSel.includes('var(--dg-ink)') || heldSel.includes('#000')) throw new Error('held selected card must not use a heavy black outline');
    if (!heldSel.includes('var(--dg-glass2-bg)') || !heldSel.includes('rgba(255,255,255')) {
      throw new Error('held selected card must use glass2 fill and luminous glass rim');
    }
    return 'ok';
  });
}

if (typeof _cpPauseFlowTest === 'function') {
  try {
    await _cpPauseFlowTest();
    console.log('\u2713 control-plane async pause/resume assertions');
  } catch (err) {
    console.log(`\u2717 control-plane async pause/resume assertions: ${err.message}`);
    fail++;
  }
}

if (typeof _cpRunNowFlowTest === 'function') {
  try {
    await _cpRunNowFlowTest();
    console.log('\u2713 control-plane async run-now assertions');
  } catch (err) {
    console.log(`\u2717 control-plane async run-now assertions: ${err.message}`);
    fail++;
  }
}

if (typeof _nbFlowTest === 'function') {
  try {
    await _nbFlowTest();
    console.log('\u2713 note-batches async export & cancel assertions');
  } catch (err) {
    console.log(`\u2717 note-batches async export & cancel assertions: ${err.message}`);
    fail++;
  }
}

if (typeof _devBoardLoadTest === 'function') {
  try {
    await _devBoardLoadTest();
    console.log('\u2713 dev-board async load assertions');
  } catch (err) {
    console.log(`\u2717 dev-board async load assertions: ${err.message}`);
    fail++;
  }
}

try {
  const calls = [];
  sandbox._discordChannels.splice(0, sandbox._discordChannels.length,
    { key: 'log-monitoring', id: '12345', agents: [] },
  );
  sandbox.REGISTRY.splice(0, sandbox.REGISTRY.length,
    { id: 'log-monitor-agent', name: 'Log Monitor' },
  );
  sandbox._chHooks.saveAgentChannel = async (agentId, key) => { calls.push(['saveAgentChannel', agentId, key]); };
  sandbox._chHooks._loadDiscordChannels = async () => { calls.push(['_loadDiscordChannels']); };
  _dom = { 'assign-agent-channel': { value: '12345' }, 'assign-agent-list': { innerHTML: '' } };
  const cb = { checked: true, disabled: false };
  try {
    await api._toggleAgentOnChannel('log-monitor-agent', '12345', 'log-monitoring', cb);
    if (cb.disabled !== false) throw new Error('checkbox remained disabled');
    if (calls.length !== 2 || calls[0][0] !== 'saveAgentChannel' || calls[0][2] !== 'log-monitoring' || calls[1][0] !== '_loadDiscordChannels') {
      throw new Error(`unexpected call sequence: ${JSON.stringify(calls)}`);
    }
  } finally {
    sandbox._discordChannels.length = 0;
    sandbox.REGISTRY.length = 0;
    sandbox._chHooks.saveAgentChannel = async () => {};
    sandbox._chHooks._loadDiscordChannels = async () => {};
    _dom = null;
  }
  console.log('\u2713 _toggleAgentOnChannel works without _guildsData');
} catch (err) {
  console.log(`\u2717 _toggleAgentOnChannel works without _guildsData: ${err.message}`);
  fail++;
}

if (missing) console.log(`\n${missing} function(s) missing from app.js — update scripts/smoke-render.js`);
console.log(fail || missing ? `\nFAILED (${fail} render, ${missing} missing)` : '\nall render checks passed');
process.exit(fail || missing ? 1 : 0);
