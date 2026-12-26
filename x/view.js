/* ═══════════════════════════════════════════════════════════
   view.js — everything the X app shows, as plain functions that return HTML strings.

   No DOM and no fetch here, so node --test runs every screen against sample data (view.test.mjs).
   Look: XBT1 D4 "A. ダーク系すりガラス" (projects/xbt1/mockups/look-a-glass.html). Four tabs:
   ① 今日 ② note 連携 ③ X のデザイン (D5, read only) ④ 実績. The selector picks each post (D3);
   the owner only copies it to X and taps 投稿済み.
   ═══════════════════════════════════════════════════════════ */

export const TABS = [
  { id: 'today', label: '今日' },
  { id: 'notes', label: 'note連携' },
  { id: 'design', label: 'デザイン' },
  { id: 'history', label: '実績' },
];
export const SLOT = { morning: { label: '朝', window: '7:30〜8:30' }, noon: { label: '昼', window: '12:00〜13:00' }, night: { label: '夜', window: '20:00〜22:00' } };
export const ANGLE = { discovery: '意外な発見', takeaway: '持ち帰り', question: '問い' };
export const SKILL = { 'standalone-trend-lens': '1行視点', 'standalone-mini-verify': 'ミニ検証', 'standalone-reader-question': '問いかけ' };
const STATE = { ready: '投稿待ち', posted: '投稿済み', rejected: '見送り', skipped: '見送り', expired: '期限切れ' };

const esc = (x) => String(x ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const yen = (micro) => `¥${Math.round(Number(micro || 0) / 1e6).toLocaleString('ja-JP')}`;

/* ── dates (JST) ── */
const jst = (iso) => { const t = Date.parse(iso || ''); return Number.isNaN(t) ? null : new Date(t + 9 * 3600e3); };
export function shortDate(iso) { const d = jst(iso); return d ? `${d.getUTCMonth() + 1}/${d.getUTCDate()}` : ''; }
function clock(iso) { const d = jst(iso); return d ? `${d.getUTCHours()}:${String(d.getUTCMinutes()).padStart(2, '0')}` : ''; }

/** Same count as hachi-core x-affiliate/text-rules.js weightedLength: full-width 2, else 1, URL 23. */
const FULLWIDTH_CHAR_RE = /[ᄀ-ᇿ⺀-鿿가-힯豈-﫿！-｠￠-￦]/u;
export function weightedLength(text = '') {
  const value = String(text);
  let n = (value.match(/https:\/\/[^\s]+/g) || []).length * 23;
  for (const ch of value.replace(/https:\/\/[^\s]+/g, '')) n += FULLWIDTH_CHAR_RE.test(ch) ? 2 : 1;
  return n;
}
export const intentUrl = (body) => `https://x.com/intent/post?text=${encodeURIComponent(body || '')}`;

export function parseHash(hash = '') {
  const id = String(hash).replace(/^#/, '');
  return TABS.some(t => t.id === id) ? id : 'today';
}

export function renderTabs(active, { badge = {} } = {}) {
  return `<nav class="tabs glass">${TABS.map(t => `<a href="#${t.id}" class="${t.id === active ? 'on' : ''}">${esc(t.label)}${badge[t.id] ? `<b>${badge[t.id]}</b>` : ''}</a>`).join('')}</nav>`;
}

function header(title, sub) {
  return `<header class="hd"><div><h1>${esc(title)}</h1><div class="sub">${sub}</div></div><a class="pill" href="https://hachi-org.github.io/tandem/" target="_blank" rel="noopener">判断・設定 → Tandem</a></header>`;
}
const loadingBox = () => '<div class="card glass empty">読み込み中…</div>';
const errorBox = (msg) => `<div class="card glass empty">読み込めませんでした: ${esc(msg)}</div>`;

function budgetCard(budget, extra = '') {
  const m = budget?.month || {};
  const d = budget?.day || {};
  const used = Number(m.spentMicroJPY || 0) + Number(m.reservedMicroJPY || 0);
  const pct = m.limitMicroJPY ? Math.min(100, Math.round((used / m.limitMicroJPY) * 100)) : 0;
  return `<section class="card glass budget"><div class="row"><span>今月の AI 予算 <b>${yen(used)}</b> / ${yen(m.limitMicroJPY)}</span><span class="dim">X API ¥0</span></div>
<div class="bar"><i style="width:${pct}%"></i></div>
<div class="row dim"><span>今日 ${yen(Number(d.spentMicroJPY || 0) + Number(d.reservedMicroJPY || 0))} / ${yen(d.limitMicroJPY)}</span><span>${extra}</span></div></section>`;
}

/* ── ① 今日 ── */
function draftKind(d) {
  if (d.sourceKind === 'note') return `note連携 · ${esc(ANGLE[d.angleType] || 'note')}`;
  return `独立発信 · ${esc(SKILL[d.skillId] || '独立')}`;
}
export function renderDraft(d) {
  const slot = SLOT[d.slot];
  const len = weightedLength(d.body);
  const ok = d.validation?.ok !== false && len <= 280;
  const score = typeof d.review?.score === 'number' ? `選び役 ${d.review.score}点` : '';
  return `<article class="card glass draft" data-id="${esc(d.id)}">
<div class="chips"><span class="chip ${d.sourceKind === 'note' ? 'blue' : ''}">${draftKind(d)}</span>${slot ? `<span class="chip ${d.slot === 'night' && d.sourceKind === 'note' ? 'warm' : ''}">${esc(slot.label)} ${esc(slot.window)}</span>` : ''}<span class="len ${ok ? 'ok' : 'ng'}">${len}/280 ${ok ? 'OK' : '超過'}</span></div>
<p class="body">${esc(d.body).replace(/\n/g, '<br>')}</p>
${score || d.review?.reason ? `<div class="why">${esc(score)}${score && d.review?.reason ? ' · ' : ''}${esc(d.review?.reason || '')}</div>` : ''}
<div class="acts"><button class="btn white" data-act="copy">本文をコピー</button><a class="btn" href="${esc(intentUrl(d.body))}" target="_blank" rel="noopener">X で開く ↗</a><button class="btn green" data-act="posted">投稿済み</button></div>
</article>`;
}
export function renderToday(data, { loading, error, posted = [] } = {}) {
  const drafts = data?.drafts || [];
  const note = drafts.filter(d => d.sourceKind === 'note').length;
  const sub = data ? `${shortDate(`${data.date}T03:00:00Z`)} · 残${drafts.length}件（独立${drafts.length - note} : note${note}）` : '';
  let list;
  if (error) list = errorBox(error);
  else if (loading) list = loadingBox();
  else if (!drafts.length) list = '<div class="card glass empty">いま投稿待ちの下書きはありません。<br>選び役が次の枠の案を選ぶと、ここに出ます。</div>';
  else list = drafts.map(renderDraft).join('');
  const done = posted.map(p => `<div class="done glass"><span class="ck">✓</span><span class="t">${esc(p.label)}</span><span class="dim">${esc(clock(p.postedAt))} 済</span></div>`).join('');
  return `${header('今日の発信', esc(sub))}${data ? budgetCard(data.budget, `未確認 ${drafts.length}/10`) : ''}${list}${done}`;
}

/* ── ② note 連携 ── */
function likesLine(l) {
  if (!l) return '<span class="dim">スキ: note の数字はまだありません</span>';
  const f = (v) => (v == null ? '—' : v);
  return `<span>スキ +1日 <b>${f(l.d1)}</b> · +7日 <b>${f(l.d7)}</b> · 今 <b>${f(l.now)}</b></span>`;
}
export function renderNoteRow(a) {
  const d = a.draft;
  const st = d ? `${STATE[d.state] || d.state}${d.angleType ? ` · ${ANGLE[d.angleType] || ''}` : ''}${d.postedAt ? ` · ${shortDate(d.postedAt)} ${clock(d.postedAt)}` : ''}` : '紹介文はまだありません';
  const url = a.noteUrl
    ? `<a class="link" href="${esc(a.noteUrl)}" target="_blank" rel="noopener">${esc(a.noteUrl.replace(/^https:\/\//, ''))}</a>`
    : `<form class="urlform" data-article="${esc(a.articleId)}"><input name="u" type="url" inputmode="url" placeholder="https://note.com/…/n/…" aria-label="note の URL"><button class="btn small">登録</button></form>`;
  return `<article class="card glass nrow"><div class="dim">${esc(shortDate(a.publishedAt))} 公開</div><div class="t">${esc(a.title || '(無題)')}</div>
<div class="chips"><span class="chip ${d?.state === 'posted' ? 'greenc' : d?.state === 'ready' ? 'blue' : ''}">${esc(st)}</span></div>
<div class="row small">${likesLine(a.likes)}</div>${url}</article>`;
}
export function renderNotes(data, { loading, error } = {}) {
  const items = data?.articles || [];
  const missing = items.filter(a => !a.noteUrl).length;
  const sub = data ? `直近${data.days}日の公開 ${items.length}本${missing ? ` · URL 未登録 ${missing}本` : ''}` : '';
  let list;
  if (error) list = errorBox(error);
  else if (loading) list = loadingBox();
  else if (!items.length) list = '<div class="card glass empty">この期間に公開した記事はありません。</div>';
  else list = items.map(renderNoteRow).join('');
  return `${header('note連携', esc(sub))}<div class="hint">公開した記事の note URL を登録すると、紹介文に URL が入り、スキの伸びも追えます。</div>${list}`;
}

/* ── ③ X のデザイン（読むだけ） ── */
export function renderDesign(data, { loading, error } = {}) {
  if (error) return `${header('X のデザイン', '')}${errorBox(error)}`;
  if (loading || !data) return `${header('X のデザイン', '')}${loadingBox()}`;
  const g = data.design || {};
  const r = data.recent || {};
  const rate = r.adoptionRate == null ? '—' : `${Math.round(r.adoptionRate * 100)}%`;
  const rules = g.rules || {};
  return `${header('X のデザイン', `版 ${esc(g.version)} · 読むだけ（変えるときは Tandem で決めます）`)}
<section class="card glass"><h2>コンセプト</h2><p class="body">${esc(g.concept)}</p><ul class="dots">${(g.tone || []).map(t => `<li>${esc(t)}</li>`).join('')}</ul></section>
<section class="card glass"><h2>選び役（直近${esc(r.days ?? 7)}日）</h2><div class="stats"><div><b>${esc(r.made ?? 0)}</b><span>作った案</span></div><div><b>${esc(r.selected ?? 0)}</b><span>採用</span></div><div><b>${rate}</b><span>採用率</span></div><div><b>${esc(r.meanSelectedScore ?? '—')}</b><span>平均点</span></div></div></section>
<section class="card glass"><h2>独立発信（週${(g.standaloneSkills || []).reduce((s, k) => s + (k.perWeek || 0), 0)}本）</h2>${(g.standaloneSkills || []).map(k => `<div class="li"><span>${esc(k.label)}</span><span class="dim">週${esc(k.perWeek)} · ${(k.slots || []).map(s => esc(SLOT[s]?.label || s)).join('/')}</span></div>`).join('')}<div class="foot">${esc(g.slotRule || '')}</div></section>
<section class="card glass"><h2>note 紹介の切り口</h2>${(g.noteAngles || []).map(a => `<div class="li col"><span>${esc(a.label)} <span class="dim">· ${esc(a.fits)}</span></span><span class="dim">${esc(a.shape)}</span></div>`).join('')}</section>
<section class="card glass"><h2>規則</h2><div class="li"><span>文字数</span><span class="dim">${esc(rules.maxWeightedLength)}以内（全角2・URL 23）</span></div><div class="li"><span>ハッシュタグ</span><span class="dim">${esc(rules.hashtags?.min ?? 0)}〜${esc(rules.hashtags?.max ?? 2)}個</span></div><div class="li"><span>採用の最低点</span><span class="dim">${esc(rules.minSelectScore)}点</span></div><div class="li"><span>投稿の期限</span><span class="dim">${esc(rules.expiresHours)}時間</span></div><div class="li"><span>予算</span><span class="dim">月 ¥${esc(g.budget?.monthlyYen)} · 日 ¥${esc(g.budget?.dailyYen)}</span></div></section>
<section class="card glass"><h2>決めたこと</h2>${(g.decisions || []).slice().reverse().map(d => `<div class="li col"><span><b>${esc(d.id)}</b> <span class="dim">${esc(d.date)}</span></span><span>${esc(d.text)}</span></div>`).join('')}</section>`;
}

/* ── ④ 実績 ── */
export function renderHistory(data, { loading, error } = {}) {
  if (error) return `${header('実績', '')}${errorBox(error)}`;
  if (loading || !data) return `${header('実績', '')}${loadingBox()}`;
  const days = data.posted || [];
  const total = days.reduce((s, d) => s + d.note + d.standalone, 0);
  const max = Math.max(1, ...days.map(d => d.note + d.standalone));
  const s = data.selection || {};
  const rate = s.adoptionRate == null ? '—' : `${Math.round(s.adoptionRate * 100)}%`;
  const bars = days.length
    ? `<div class="bars">${days.slice(-14).map(d => `<div class="bc"><div class="bs"><i class="n" style="height:${(d.note / max) * 100}%"></i><i class="s" style="height:${(d.standalone / max) * 100}%"></i></div><span>${esc(String(Number(d.date.slice(8))))}</span></div>`).join('')}</div><div class="legend"><span><i class="n"></i>note連携</span><span><i class="s"></i>独立発信</span></div>`
    : '<div class="empty small">まだ投稿の記録はありません。</div>';
  return `${header('実績', `直近${esc(data.days)}日 · 投稿 ${total}本`)}
<section class="card glass"><h2>日ごとの投稿</h2>${bars}</section>
<section class="card glass"><h2>選び役</h2><div class="stats"><div><b>${esc(s.made ?? 0)}</b><span>作った案</span></div><div><b>${esc(s.selected ?? 0)}</b><span>採用</span></div><div><b>${esc(s.rejected ?? 0)}</b><span>見送り</span></div><div><b>${rate}</b><span>採用率</span></div></div></section>
${budgetCard(data.budget, `期間の生成費 ${yen(data.usageMicroJPY)}`)}`;
}
