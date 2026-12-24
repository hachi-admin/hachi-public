/* ═══════════════════════════════════════════════════════════
   view.js — everything the knowledge browser shows, as plain functions that return HTML strings.

   No DOM and no fetch here, so node --test runs every screen against sample data (view.test.mjs).
   Look: KNW1 D4 "A. すりガラス" (projects/knw1/mockups/prototype.html). View only: no add, block
   or merge buttons; those decisions are Tandem question cards (KNW1 D3).
   ═══════════════════════════════════════════════════════════ */

export const KIND_LABEL = { news: 'ニュース', foreign: '海外', trend: 'トレンド', note_trend: 'note トレンド', wiki: 'Wiki' };
const KIND_SHORT = { news: 'ニュース', foreign: '海外', trend: 'トレンド', note_trend: 'note', wiki: 'Wiki' };
export const EDGE_LABEL = { similar: '同テーマ', used_together: '一緒に使用' };

// The segmented control. The API takes one kind at a time, so a filter with two kinds is two
// searches (the question is embedded once and cached by the server for the day).
export const FILTERS = [
  { id: 'all', label: 'すべて', kinds: [] },
  { id: 'news', label: 'ニュース', kinds: ['news', 'foreign'] },
  { id: 'trend', label: 'トレンド', kinds: ['trend', 'note_trend'] },
  { id: 'wiki', label: 'Wiki', kinds: ['wiki'] },
];
export const filterById = (id) => FILTERS.find(f => f.id === id) || FILTERS[0];

const esc = (x) => String(x ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const num = (n) => Number(n || 0).toLocaleString('ja-JP');
const score = (s) => (typeof s === 'number' ? s.toFixed(2) : '');

/* ── dates (JST, the board's zone) ── */
const jst = (iso) => { const t = Date.parse(iso || ''); return Number.isNaN(t) ? null : new Date(t + 9 * 3600e3); };
export function shortDate(iso) { const d = jst(iso); return d ? `${d.getUTCMonth() + 1}/${d.getUTCDate()}` : ''; }
export function longDate(iso) { const d = jst(iso); return d ? `${d.getUTCFullYear()}/${d.getUTCMonth() + 1}/${d.getUTCDate()}` : ''; }
function clock(iso) { const d = jst(iso); return d ? `${d.getUTCHours()}:${String(d.getUTCMinutes()).padStart(2, '0')}` : ''; }

/* ── state lives in the hash, so Back works and each screen has its own address ── */
export function parseHash(hash = '') {
  const p = new URLSearchParams(String(hash).replace(/^#/, ''));
  return { q: p.get('q') || '', f: filterById(p.get('f')).id, id: p.get('id') || '', view: p.get('view') === 'graph' ? 'graph' : '' };
}
export function toHash(s) {
  const p = new URLSearchParams();
  if (s.q) p.set('q', s.q);
  if (s.f && s.f !== 'all') p.set('f', s.f);
  if (s.id) p.set('id', s.id);
  if (s.view) p.set('view', s.view);
  return `#${p.toString()}`;
}
const href = (s) => esc(toHash(s));

/** Results of one search per kind → one list, best first, no repeats. */
export function mergeResults(lists, limit = 20) {
  const seen = new Map();
  for (const r of lists.flat()) if (r?.id && !(seen.has(r.id) && seen.get(r.id).similarity >= r.similarity)) seen.set(r.id, r);
  return [...seen.values()].sort((a, b) => (b.similarity ?? 0) - (a.similarity ?? 0)).slice(0, limit);
}

// The source, unless it only repeats the kind ("Wiki · Wiki", "note トレンド · note").
function sourceLine(n) {
  const kind = KIND_LABEL[n.kind] || '';
  const src = n.source && !kind.toLowerCase().startsWith(String(n.source).toLowerCase()) ? n.source : '';
  return [src, shortDate(n.publishedAt)].filter(Boolean).join(' · ');
}

/* ── screen 1: search ── */
export function statsLine(st) {
  if (!st) return '件数を読み込み中…';
  const parts = [`断片 ${num(st.total)} 件`];
  if (st.today) parts.push(`今日の取り込み ${num(st.today.ingested)} 件`);
  if (st.usage) parts.push(`記事への供給 ${num(st.usage.runs)} 回`);
  return parts.join(' · ');
}

export const renderIngestOff = () => '<div class="warn glass">取り込みはまだ止まっています。いま見えるのはこれまでに入った断片だけです</div>';

export function renderTop(state, st) {
  const f = filterById(state.f);
  return `
  <div class="st"><span>Hachi</span><span class="ro">見るだけ</span></div>
  <h1>知識の網</h1>
  <div class="sub">${esc(statsLine(st))}</div>
  ${st && !st.ingestOn ? renderIngestOff() : ''}
  <form class="search glass" id="search-form" role="search">
    <i aria-hidden="true"></i>
    <input id="q" name="q" type="search" enterkeyhint="search" autocomplete="off" placeholder="調べたい言葉（例: AI エージェント 業務導入）" value="${esc(state.q)}" aria-label="検索する言葉">
  </form>
  <nav class="seg glass" aria-label="種類で絞り込む">${FILTERS.map(x =>
    `<a href="${href({ ...state, f: x.id, id: '', view: '' })}" class="${x.id === f.id ? 'on' : ''}">${esc(x.label)}</a>`).join('')}</nav>`;
}

export function renderResults(state, results, { loading = false, error = '' } = {}) {
  if (error) return `<div class="res glass empty">${esc(error)}</div>`;
  if (!state.q) return '<div class="res glass empty">言葉を入れると、意味が近い断片が出ます（直近30日）。</div>';
  if (loading) return '<div class="res glass empty">探しています…</div>';
  if (!results.length) {
    const f = filterById(state.f);
    return `<div class="res glass empty">直近30日に近い断片はありませんでした${f.id === 'all' ? '' : `（${esc(f.label)}）`}。</div>`;
  }
  const sel = state.id || results[0].id;
  return `<div class="res glass" aria-label="検索結果 ${results.length} 件">${results.map(r => `
    <a href="${href({ ...state, id: r.id, view: '' })}" class="r${r.id === sel ? ' sel' : ''}" data-id="${esc(r.id)}">
      <span class="sim">${score(r.similarity)}</span>
      <div class="k">${esc(KIND_LABEL[r.kind] || r.kind || '')}${sourceLine(r) ? ` · ${esc(sourceLine(r))}` : ''}</div>
      <div class="t">${esc(r.title || '(題名なし)')}</div>
      <div class="m"><span>${r.degree ? `つながり ${num(r.degree)} 本` : 'つながりなし'}</span><span class="chev">詳細 ›</span></div>
    </a>`).join('')}
  </div>`;
}

/** The small "connections of the selected fragment" card under the results. */
export function renderGraphCard(state, g, { loading = false, error = '' } = {}) {
  if (!state.q) return '';
  let body;
  if (error) body = `<div class="note">${esc(error)}</div>`;
  else if (loading || !g) body = '<div class="note">つながりを読み込み中…</div>';
  else if (g.nodes.length < 2) body = '<div class="note">この断片にはまだつながりがありません</div>';
  else body = `${graphSvg(g, state, { w: 340, h: 220 })}<div class="note">円をタップすると詳細が開きます</div>`;
  return `<div class="web glass">
    <div class="wh"><span>選んだ断片のつながり</span>${g?.root ? `<a href="${href({ ...state, id: g.root, view: 'graph' })}" class="chip dark">全画面で見る ›</a>` : ''}</div>
    ${body}
  </div>`;
}

/* ── the picture: root in the middle, hop 1 on a ring, hop 2 on an outer ring next to its parent ── */
export function layoutGraph(g, { w, h }) {
  const cx = w / 2, cy = h / 2;
  const adj = new Map(g.nodes.map(n => [n.id, []]));
  for (const e of g.edges) { adj.get(e.a)?.push(e.b); adj.get(e.b)?.push(e.a); }
  const depth = new Map([[g.root, 0]]);
  const parent = new Map();
  const queue = [g.root];
  while (queue.length) {
    const id = queue.shift();
    for (const nb of adj.get(id) || []) if (!depth.has(nb)) { depth.set(nb, depth.get(id) + 1); parent.set(nb, id); queue.push(nb); }
  }
  const pos = new Map([[g.root, { x: cx, y: cy, depth: 0 }]]);
  const ring1 = g.nodes.filter(n => depth.get(n.id) === 1);
  const outer = g.nodes.filter(n => n.id !== g.root && depth.get(n.id) !== 1);
  const twoRings = outer.length > 0;
  const r1x = (w / 2 - 34) * (twoRings ? 0.58 : 1), r1y = (h / 2 - 36) * (twoRings ? 0.58 : 1);
  ring1.forEach((n, i) => {
    const a = -Math.PI / 2 + (2 * Math.PI * i) / ring1.length;
    pos.set(n.id, { x: cx + r1x * Math.cos(a), y: cy + r1y * Math.sin(a), depth: 1, a });
  });
  // Hop 2 sits just outside its parent, fanned around the parent's angle so lines stay short.
  const kids = new Map();
  for (const n of outer) { const p = parent.get(n.id); if (!kids.has(p)) kids.set(p, []); kids.get(p).push(n); }
  const loose = kids.get(undefined) || [];
  const step = ring1.length ? Math.min(0.42, (2 * Math.PI / ring1.length) / 2.2) : 0.42;
  for (const [p, list] of kids) {
    if (p === undefined) continue;
    const base = pos.get(p)?.a ?? 0;
    list.forEach((n, j) => {
      const a = base + (j - (list.length - 1) / 2) * step;
      pos.set(n.id, { x: cx + (w / 2 - 22) * Math.cos(a), y: cy + (h / 2 - 16) * Math.sin(a), depth: 2, a });
    });
  }
  loose.forEach((n, i) => {
    const a = -Math.PI / 2 + (2 * Math.PI * (i + 0.5)) / loose.length;
    pos.set(n.id, { x: cx + (w / 2 - 22) * Math.cos(a), y: cy + (h / 2 - 16) * Math.sin(a), depth: 2, a });
  });
  return pos;
}

const clip = (s, n) => { const a = [...String(s || '')]; return a.length > n ? `${a.slice(0, n - 1).join('')}…` : a.join(''); };

export function graphSvg(g, state, { w, h, labels = true }) {
  const pos = layoutGraph(g, { w, h });
  const lines = g.edges.filter(e => pos.has(e.a) && pos.has(e.b)).map(e => {
    const a = pos.get(e.a), b = pos.get(e.b);
    const width = (1 + 2 * Math.max(0, Math.min(1, ((e.weight ?? 0.8) - 0.7) / 0.3))).toFixed(1);
    return `<line x1="${a.x.toFixed(1)}" y1="${a.y.toFixed(1)}" x2="${b.x.toFixed(1)}" y2="${b.y.toFixed(1)}" class="e ${e.type === 'used_together' ? 'used' : 'sim'}" stroke-width="${width}"/>`;
  }).join('');
  const dots = g.nodes.filter(n => pos.has(n.id)).map(n => {
    const p = pos.get(n.id);
    const r = p.depth === 0 ? 24 : p.depth === 1 ? 17 : 11;
    const inner = p.depth < 2 ? `<text x="${p.x.toFixed(1)}" y="${(p.y + 3.5).toFixed(1)}" class="in${p.depth === 0 ? ' root' : ''}">${esc(KIND_SHORT[n.kind] || '')}</text>` : '';
    const label = labels && p.depth < 2 ? `<text x="${p.x.toFixed(1)}" y="${(p.y + r + 11).toFixed(1)}" class="lb">${esc(clip(n.title, p.depth === 0 ? 12 : 8))}</text>` : '';
    return `<a href="${href({ ...state, id: n.id, view: '' })}" aria-label="${esc(n.title)}"><title>${esc(n.title)}</title><circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="${r}" class="n d${p.depth}"/>${inner}${label}</a>`;
  }).join('');
  return `<svg class="graph" viewBox="0 0 ${w} ${h}" width="100%" role="img" aria-label="つながり図 ${g.nodes.length} 件">${lines}${dots}</svg>`;
}

/* ── screen 2: one fragment ── */
export function renderDetail(state, data, { similarity, error = '' } = {}) {
  const back = `<div class="nav"><a href="${href({ ...state, id: '', view: '' })}" class="back">‹ 検索結果</a>`;
  if (error) return `${back}</div><div class="box">${esc(error)}</div>`;
  if (!data) return `${back}</div><div class="note">読み込み中…</div>`;
  const n = data.node;
  const chip = [KIND_LABEL[n.kind] || n.kind, typeof similarity === 'number' ? `類似度 ${score(similarity)}` : ''].filter(Boolean).join(' · ');
  const meta = [n.source, n.publishedAt ? `${longDate(n.publishedAt)} 公開` : '', n.ingestedAt ? `${shortDate(n.ingestedAt)} ${clock(n.ingestedAt)} 取込` : ''].filter(Boolean).join(' · ');
  const rels = data.neighbours || [];
  const safeUrl = /^https?:\/\//i.test(n.url || '') ? n.url : '';
  return `${back}<span class="chip">${esc(chip)}</span></div>
    <div class="d-meta">${esc(meta)}</div>
    <div class="d-title">${esc(n.title || '(題名なし)')}</div>
    ${n.tags?.length ? `<div class="tags">${n.tags.slice(0, 8).map(t => `<span class="tag">${esc(t)}</span>`).join('')}</div>` : ''}
    <div class="box">
      <div class="bh"><span>中身と出典</span>${n.region ? `<span class="faint">${esc(n.region)}</span>` : ''}</div>
      ${n.text ? `<div class="body-txt">${esc(clip(n.text, 600))}</div>` : ''}
      ${safeUrl ? `<a class="src-line" href="${esc(safeUrl)}" target="_blank" rel="noopener">出典: ${esc(safeUrl.replace(/^https?:\/\/(www\.)?/, ''))} ↗</a>` : '<div class="src-line">出典の URL はありません</div>'}
      ${n.duplicateOf ? `<div class="src-line">同じ内容の断片があります: <a href="${href({ ...state, id: n.duplicateOf, view: '' })}">そちらを開く</a></div>` : ''}
    </div>
    <div class="box">
      <div class="bh"><span>つながり（${rels.length}件）</span>${rels.length ? `<a href="${href({ ...state, view: 'graph' })}" class="chip dark">つながり図を開く ›</a>` : ''}</div>
      ${rels.length ? rels.map(r => `
      <a href="${href({ ...state, id: r.id, view: '' })}" class="rel"><span class="badge${r.type === 'used_together' ? ' used' : ''}">${esc(EDGE_LABEL[r.type] || r.type)}</span>
        <div class="rel-body"><div class="rel-t">${esc(r.title || '(題名なし)')}</div><div class="rel-s">${esc(KIND_LABEL[r.kind] || r.kind || '')}</div></div>
        <span class="rel-sc">${score(r.weight)} ›</span></a>`).join('') : '<div class="faint">まだつながりはありません</div>'}
    </div>
    <div class="note">見るだけの画面です。追加や統合の判断は Tandem で行います</div>`;
}

/* ── screen 3: the whole picture, two steps out ── */
export function renderGraphView(state, g, { error = '' } = {}) {
  const back = `<div class="nav"><a href="${href({ ...state, view: '' })}" class="back">‹ 断片にもどる</a><span class="chip">2歩先まで</span></div>`;
  if (error) return `${back}<div class="box">${esc(error)}</div>`;
  if (!g) return `${back}<div class="note">読み込み中…</div>`;
  const root = g.nodes.find(n => n.id === g.root);
  const others = g.nodes.filter(n => n.id !== g.root);
  return `${back}
    <div class="g-title">つながり図</div>
    <div class="g-sub">${esc(root?.title || '')}</div>
    <div class="legend glass"><span class="lg-i"><span class="ln"></span>同テーマ</span><span class="lg-i"><span class="ln dash"></span>一緒に使用</span><span>${g.nodes.length} 件</span></div>
    <div class="canvas glass">${graphSvg(g, state, { w: 360, h: 380 })}</div>
    <div class="box">
      <div class="bh"><span>図の中の断片</span></div>
      ${others.map(n => `<a href="${href({ ...state, id: n.id, view: '' })}" class="rel"><span class="badge">${esc(KIND_SHORT[n.kind] || '')}</span><div class="rel-body"><div class="rel-t">${esc(n.title || '(題名なし)')}</div></div><span class="rel-sc">›</span></a>`).join('')}
    </div>`;
}
