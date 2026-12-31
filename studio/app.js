/* ═══════════════════════════════════════════════════════════
   app.js — Hachi Studio screens: ① sites (#/), ② page edit + preview (#/page/:id),
   ③ type catalogue (#/types), ④ delivery and publishing (#/deliver/:siteId).

   Every backend call goes through api-client.js; site state and cost come from state.js.
   Look: studio.css (G3 clear prism). Spec: projects/web1/SPEC-THIN-BUILD.md, SPEC-GITHUB-PAGES.md and LOOK-G3.md.
   ═══════════════════════════════════════════════════════════ */

import * as api from './api-client.js?v=2';
import { SITE_STATE_JA, siteState, siteCost, pagesOf, publishInfo } from './state.js?v=2';

const doc = window.document;
const $ = (id) => doc.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const PAGE_JA = { draft: '下書き', review: '確認待ち', approved: '承認済み', published: '公開中', unpublished: '取り下げ' };
// Same rough rate as sites/ so the two screens show the same yen while both exist.
const JPY_PER_USD = 200;
const yen = (usd) => (Number.isFinite(usd) ? `¥${Math.round(usd * JPY_PER_USD).toLocaleString('ja-JP')}` : '—');
const LOCKED = new Set(['approved', 'published']);
const safeUrl = (u) => (/^https?:\/\//.test(String(u || '')) ? u : '#');

function when(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  const now = new Date();
  const hm = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  const day = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diff = Math.round((day(now) - day(d)) / 86400000);
  if (diff === 0) return `今日 ${hm}`;
  if (diff === 1) return `昨日 ${hm}`;
  return `${d.getMonth() + 1}/${d.getDate()}`;
}

function whenDateTime(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  const now = new Date();
  const hm = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  const day = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diff = Math.round((day(now) - day(d)) / 86400000);
  if (diff === 0) return `今日 ${hm}`;
  if (diff === 1) return `昨日 ${hm}`;
  const prefix = d.getFullYear() === now.getFullYear() ? '' : `${d.getFullYear()}/`;
  return `${prefix}${d.getMonth() + 1}/${d.getDate()} ${hm}`;
}

function toast(msg, type = 'info') {
  const el = Object.assign(doc.createElement('div'), { className: `toast ${type}`, textContent: msg });
  doc.body.appendChild(el);
  window.requestAnimationFrame(() => el.classList.add('show'));
  window.setTimeout(() => { el.classList.remove('show'); window.setTimeout(() => el.remove(), 300); }, 3200);
}

/** Run an action with its button disabled; errors become a toast. */
async function busy(btn, fn) {
  btn?.setAttribute('disabled', '');
  try { return await fn(); } catch (e) { toast(e.message, 'error'); return null; } finally { btn?.removeAttribute('disabled'); }
}

/* ── state ── */
const S = {
  data: null,
  page: null, // the open page with its blocks
  siteId: window.localStorage.getItem('studio-site') || '',
  filter: 'all',
  pane: 'edit', // phone only: 'edit' | 'preview'
  width: 'phone', // preview width
  typeTab: 'designs',
  typeId: null,
  newSite: false,
};
const site = (id) => S.data.sites.find((s) => s.id === id);
const designName = (id) => S.data.designs.find((d) => d.id === id)?.name || '';
const sitePages = (siteId) => pagesOf(S.data.pages, siteId).sort((a, b) => String(a.slug).localeCompare(String(b.slug)));
function pickSite(id) { S.siteId = id || ''; if (id) window.localStorage.setItem('studio-site', id); }

async function reload() { S.data = await api.overview(); }

/* ── router ── */
function route() {
  const [, name = '', arg = ''] = (window.location.hash || '#/').split('/');
  return { name: name || 'sites', arg: decodeURIComponent(arg) };
}
const go = (hash) => { if (window.location.hash === hash) render(); else window.location.hash = hash; };

async function render() {
  const { name, arg } = route();
  doc.querySelectorAll('.tab').forEach((t) => t.classList.toggle('on', t.dataset.tab === name));
  const main = $('main');
  try {
    if (name === 'page') await renderPage(main, arg);
    else if (name === 'types') renderTypes(main);
    else if (name === 'deliver') renderDeliver(main, arg);
    else renderSites(main);
  } catch (e) {
    main.innerHTML = `<div class="card"><div class="sub">読み込めませんでした: ${esc(e.message)}</div></div>`;
  }
  window.scrollTo(0, 0);
}

function header(left, right = '') { $('hd').innerHTML = `<div class="hd-left">${left}</div>${right}`; }
const brand = (title = 'Hachi') => `<div class="brand">${title === 'Hachi' ? '⬡ Hachi' : esc(title)}<span class="brand-sub">Studio</span></div>`;
const statePill = (state, label) => `<span class="pill"><span class="dot ${esc(state)}"></span>${esc(label)}</span>`;

/* ═══ ① sites ═══ */
function renderSites(main) {
  header(brand(), '<button class="btn pri" id="new-site">＋ 新しい案件</button>');
  const d = S.data;
  const rows = d.sites.map((s) => { const pages = pagesOf(d.pages, s.id); return { s, pages, state: siteState(pages), cost: siteCost(pages) }; })
    .sort((a, b) => String(b.s.updatedAt || '').localeCompare(String(a.s.updatedAt || '')));
  const count = (st) => rows.filter((r) => r.state === st).length;
  const shown = S.filter === 'all' ? rows : rows.filter((r) => r.state === S.filter);
  const total = rows.reduce((sum, r) => sum + r.cost, 0);
  const chip = (key, label, n) => `<button class="chip${S.filter === key ? ' on' : ''}" data-filter="${key}">${label} ${n}</button>`;
  const pub = publishInfo(d);
  const pubTip = pub.connected
    ? `GitHub Pages 接続済み${pub.repo ? `（${esc(pub.repo)}）` : ''} ・ 承認済みページを一括公開できます`
    : 'GitHub Pages 未接続 ・ 単一HTML納品は設定不要ですぐ使えます';

  main.innerHTML = `
    ${S.newSite ? siteForm() : ''}
    <div class="kpi">
      <div><div class="kv">${rows.length}</div><div class="kl">案件</div></div>
      <div><div class="kv"><span class="dot review"></span>${count('review')}</div><div class="kl">確認待ち</div></div>
      <div><div class="kv">${yen(total)}</div><div class="kl">AI費の合計</div></div>
    </div>
    <div class="chips">${chip('all', 'すべて', rows.length)}${chip('review', '確認待ち', count('review'))}${chip('draft', '下書き', count('draft'))}${count('approved') ? chip('approved', '承認済み', count('approved')) : ''}${chip('published', '公開中', count('published'))}</div>
    <div class="cards">${shown.map(siteCard).join('') || `<div class="card empty">${rows.length ? 'この状態の案件はありません' : 'まだ案件がありません。「＋ 新しい案件」から作ります。'}</div>`}</div>
    <div class="tip"><span class="dot ${pub.connected ? 'live' : ''}"></span><span>${pubTip}</span></div>`;

  $('new-site').onclick = () => { S.newSite = !S.newSite; renderSites(main); };
  main.querySelectorAll('[data-filter]').forEach((b) => { b.onclick = () => { S.filter = b.dataset.filter; renderSites(main); }; });
  main.querySelectorAll('[data-edit]').forEach((b) => { b.onclick = () => openSite(b.dataset.edit); });
  main.querySelectorAll('[data-deliver]').forEach((b) => { b.onclick = () => { pickSite(b.dataset.deliver); go(`#/deliver/${encodeURIComponent(b.dataset.deliver)}`); }; });
  if (S.newSite) bindSiteForm(main);
}

function siteCard({ s, pages, state, cost }) {
  const last = pages.reduce((m, p) => (String(p.updatedAt || '') > m ? String(p.updatedAt) : m), String(s.updatedAt || ''));
  const note = state === 'published' && s.url ? esc(String(s.url).replace(/^https?:\/\//, ''))
    : !pages.length ? 'ページ未作成'
      : state === 'review' ? '確認用HTML 準備OK'
        : state === 'approved' ? '承認済み・納品できます'
          : pages.some((p) => (p.sectionCount || 0) > 0) ? '下書き中' : 'ブリーフ入力済み・初稿待ち';
  return `<div class="card">
    <div class="between"><div class="card-title">${esc(s.name || '（無題）')}</div>${statePill(state, SITE_STATE_JA[state])}</div>
    ${s.purpose ? `<div class="sub">${esc(s.purpose)}</div>` : ''}
    <div class="meta">${pages.length}ページ ・ 更新 ${when(last)} ・ AI費 ${yen(cost)}${designName(s.designId) ? ` ・ 型: ${esc(designName(s.designId))}` : ''}</div>
    <div class="between foot"><div class="foot-note">${note}</div><div class="row" style="flex:none">
      ${state === 'published' && s.url ? `<a class="btn sm" href="${esc(safeUrl(s.url))}" target="_blank" rel="noopener">開く ↗</a>` : `<button class="btn sm" data-deliver="${esc(s.id)}">HTML</button>`}
      <button class="btn sm pri" data-edit="${esc(s.id)}">編集</button></div></div>
  </div>`;
}

function siteForm() {
  return `<div class="card" id="site-form">
    <div class="card-title">新しい案件</div>
    <label class="field"><span>案件名（お店・教室の名前）</span><input class="input" id="ns-name" placeholder="例: 焼き菓子店 こむぎ"></label>
    <label class="field"><span>目的（何のためのサイトか）</span><input class="input" id="ns-purpose" placeholder="例: 店舗案内と取り置き予約"></label>
    <label class="field"><span>想定読者</span><input class="input" id="ns-audience" placeholder="例: 近所の家族連れ"></label>
    <label class="field"><span>デザインの型</span><select class="select" id="ns-design">${S.data.designs.map((x) => `<option value="${esc(x.id)}">${esc(x.name)}</option>`).join('')}</select></label>
    <div class="row"><button class="btn pri" id="ns-create">案件を作る</button><button class="btn" id="ns-cancel">やめる</button></div>
  </div>`;
}
function bindSiteForm(main) {
  $('ns-cancel').onclick = () => { S.newSite = false; renderSites(main); };
  $('ns-create').onclick = () => busy($('ns-create'), async () => {
    const s = await api.createSite({ name: $('ns-name').value.trim() || '新しい案件', purpose: $('ns-purpose').value, audience: $('ns-audience').value, designId: $('ns-design').value });
    const p = await api.createPage({ siteId: s.id, title: 'トップページ', slug: 'top', brief: '' });
    S.newSite = false; pickSite(s.id);
    await reload();
    toast('案件を作りました。ブリーフを書いてください', 'success');
    go(`#/page/${encodeURIComponent(p.id)}`);
  });
}

function openSite(siteId) {
  pickSite(siteId);
  const first = sitePages(siteId)[0];
  go(first ? `#/page/${encodeURIComponent(first.id)}` : '#/page');
}

/* ═══ ② page edit + preview ═══ */
async function renderPage(main, pageId) {
  if (!pageId) {
    const mine = sitePages(S.siteId);
    const p = mine.find((x) => x.id === S.page?.id) || mine[0] || (site(S.siteId) ? null : S.data.pages[0]);
    if (p) { go(`#/page/${encodeURIComponent(p.id)}`); return; }
    header(brand('編集'));
    main.innerHTML = `<div class="card empty">${S.data.sites.length ? 'この案件にはまだページがありません。' : 'まず案件を作ってください。'}</div>
      ${S.siteId && site(S.siteId) ? '<button class="btn pri" id="pg-first">＋ 最初のページを作る</button>' : '<a class="btn pri" href="#/">案件一覧へ</a>'}`;
    if ($('pg-first')) $('pg-first').onclick = () => addPage();
    return;
  }
  if (S.page?.id !== pageId) S.page = await api.getPage(pageId);
  pickSite(S.page.siteId);
  drawEditor(main);
}

const blocksById = () => Object.fromEntries(S.data.blocks.map((b) => [b.id, b]));

function fieldInput(f, value, path) {
  if (f.kind === 'list') {
    const items = Array.isArray(value) ? value : [];
    return `<div class="field"><span>${esc(f.label || f.key)}（${items.length}件）</span>
      ${items.map((it, i) => `<div class="list-item">${(f.itemFields || []).map((sf) => fieldInput(sf, it?.[sf.key], `${path}.${i}.${sf.key}`)).join('')}
        <button class="btn sm danger" data-del="${esc(`${path}.${i}`)}">この項目を消す</button></div>`).join('')}
      <button class="btn sm" data-add="${esc(path)}">＋ 項目を足す</button></div>`;
  }
  const hint = f.maxLength ? `<em class="num">${f.maxLength}字目安</em>` : '';
  const v = esc(value ?? '');
  return `<label class="field"><span>${esc(f.label || f.key)}${hint}</span>${f.kind === 'longtext'
    ? `<textarea class="textarea" data-path="${esc(path)}">${v}</textarea>`
    : `<input class="input" data-path="${esc(path)}" value="${v}"${f.kind === 'url' ? ' placeholder="https://…"' : ''}>`}</label>`;
}

function drawEditor(main) {
  const p = S.page;
  const s = site(p.siteId) || {};
  const pages = sitePages(p.siteId);
  const blocks = blocksById();
  const design = S.data.designs.find((d) => d.id === (p.designId || s.designId));
  const colors = design?.tokens?.colors || {};
  header(`<a class="back" href="#/">← 案件</a><span class="hd-title">${esc(s.name || '')}</span>`, statePill(p.status, PAGE_JA[p.status] || p.status));

  main.innerHTML = `
    <div class="row" style="flex-wrap:nowrap">
      <select class="select" id="pg-sel" style="flex:1;font-weight:700">${pages.map((x) => `<option value="${esc(x.id)}"${x.id === p.id ? ' selected' : ''}>${esc(x.title || '（無題）')} (/${esc(x.slug || '')}/)</option>`).join('')}</select>
      <button class="btn" id="pg-add">＋ ページ</button>
    </div>
    <div class="seg phone-only" id="pane-seg"><button data-pane="edit" class="${S.pane === 'edit' ? 'on' : ''}">編集（入力・型）</button><button data-pane="preview" class="${S.pane === 'preview' ? 'on' : ''}">プレビュー</button></div>
    <div class="split edit">
      <div class="stack${S.pane === 'edit' ? '' : ' pane-off'}" id="pane-edit">
        <div class="card">
          <div class="row" style="flex-wrap:nowrap">
            <label class="field" style="flex:2"><span>タイトル</span><input class="input" id="pe-title" value="${esc(p.title || '')}"></label>
            <label class="field" style="flex:1"><span>URL の一部</span><input class="input" id="pe-slug" value="${esc(p.slug || '')}"></label>
          </div>
          <label class="field"><span>ブリーフ（AIが事実として使う内容）<em class="num" id="brief-n">${(p.brief || '').length}字</em></span><textarea class="textarea tall" id="pe-brief" placeholder="お店の説明・営業時間・予約方法など、ページに書いてよい事実だけ">${esc(p.brief || '')}</textarea></label>
          <div class="between foot">
            <label class="field" style="flex:1"><span>デザインの型</span><select class="select" id="pe-design"><option value="">案件の既定${designName(s.designId) ? `（${esc(designName(s.designId))}）` : ''}</option>${S.data.designs.map((x) => `<option value="${esc(x.id)}"${x.id === p.designId ? ' selected' : ''}>${esc(x.name)}</option>`).join('')}</select></label>
            <div class="swatches">${['primary', 'accent', 'background', 'surface', 'text'].map((k) => `<span style="background:${esc(colors[k] || '#ccc')}"></span>`).join('')}</div>
          </div>
          ${S.data.refs.length ? `<div class="field"><span>参考サイト（AI に渡すメモ）</span><div class="row">${S.data.refs.map((r) => `<label class="pill"><input type="checkbox" data-ref="${esc(r.id)}"${(p.refIds || []).includes(r.id) ? ' checked' : ''}> ${esc(r.title || r.url)}</label>`).join('')}</div></div>` : ''}
          ${p.generationNotes ? `<div class="notes">AI からの申し送り: ${esc(p.generationNotes)}</div>` : ''}
        </div>
        <div class="card">
          <div class="between"><span class="label">セクション（${(p.blocks || []).length}件）</span></div>
          <div class="items" id="pe-sections">${(p.blocks || []).map((sec, i) => {
            const b = blocks[sec.blockId];
            return `<details class="item sec"><summary class="between"><span class="grow"><b>${i + 1}. ${esc(b?.name || sec.blockId)}</b><small>${esc(b?.description || '')}</small></span>
              <span class="mv"><button data-up="${i}" aria-label="上へ">↑</button><button data-down="${i}" aria-label="下へ">↓</button><button data-rm="${i}">削除</button></span></summary>
              <div class="fields">${(b?.fields || []).map((f) => fieldInput(f, sec.content?.[f.key], `${i}.${f.key}`)).join('') || '<div class="meta">この型は見つかりません</div>'}</div>
            </details>`;
          }).join('') || '<div class="meta">まだセクションがありません。下から足すか「AIで書く」で組み立てます。</div>'}</div>
          <div class="row" style="flex-wrap:nowrap"><select class="select" id="pe-addsel" style="flex:1">${S.data.blocks.map((b) => `<option value="${esc(b.id)}">${esc(b.name)}</option>`).join('')}</select><button class="btn" id="pe-addsec">＋ 追加</button></div>
        </div>
      </div>
      <div class="stack sticky${S.pane === 'preview' ? '' : ' pane-off'}" id="pane-preview">
        <div class="card">
          <div class="between"><span class="label">プレビュー</span><div class="seg mini" id="width-seg"><button data-w="phone" class="${S.width === 'phone' ? 'on' : ''}">スマホ幅</button><button data-w="pc" class="${S.width === 'pc' ? 'on' : ''}">PC幅</button></div></div>
          <div class="frame-wrap${S.width === 'phone' ? ' phone' : ''}"><iframe id="pe-frame" title="ページのプレビュー" sandbox="allow-same-origin"></iframe></div>
        </div>
      </div>
    </div>
    <div class="actions">
      <button class="btn" id="pe-save">保存</button>
      <button class="btn pri" id="pe-gen">AIで書く</button>
      ${LOCKED.has(p.status) ? '<button class="btn" id="pe-reopen">確認待ちへ</button>' : '<button class="btn" id="pe-approve">承認</button>'}
      <button class="btn" id="pe-dl">HTML保存</button>
    </div>
    <div class="center-note">AI費 ${yen(p.costUsd)}（${p.costCalls || 0}回）${LOCKED.has(p.status) ? ' ・ 変更を保存すると確認待ちに戻ります' : ' ・ 承認したページだけが公開されます'}</div>
    <div class="row" style="justify-content:center"><button class="btn sm danger" id="pe-del">このページを削除</button></div>`;
  bindEditor(main);
  preview();
}

/** The form as a PUT body; section fields are read back into their nested place by data-path. */
function collect() {
  const p = S.page;
  const blocks = (p.blocks || []).map((s) => ({ ...s, content: window.structuredClone(s.content || {}) }));
  doc.querySelectorAll('#pe-sections [data-path]').forEach((inp) => {
    const parts = inp.dataset.path.split('.');
    let o = blocks[Number(parts.shift())].content;
    while (parts.length > 1) {
      const k = parts.shift();
      o[k] = o[k] ?? (/^\d+$/.test(parts[0]) ? [] : {});
      o = o[k];
    }
    o[parts[0]] = inp.value;
  });
  return {
    title: $('pe-title').value, slug: $('pe-slug').value, brief: $('pe-brief').value,
    designId: $('pe-design').value || null,
    refIds: [...doc.querySelectorAll('[data-ref]')].filter((c) => c.checked).map((c) => c.dataset.ref),
    blocks,
  };
}

function bindEditor(main) {
  const redraw = () => drawEditor(main);
  const mutate = (fn) => { const c = collect(); fn(c.blocks); S.page = { ...S.page, ...c }; redraw(); };
  const stop = (e) => { e.preventDefault(); e.stopPropagation(); };
  const sec = $('pe-sections');
  sec.querySelectorAll('[data-up]').forEach((b) => { b.onclick = (e) => { stop(e); mutate((bl) => { const i = +b.dataset.up; if (i > 0) [bl[i - 1], bl[i]] = [bl[i], bl[i - 1]]; }); }; });
  sec.querySelectorAll('[data-down]').forEach((b) => { b.onclick = (e) => { stop(e); mutate((bl) => { const i = +b.dataset.down; if (i < bl.length - 1) [bl[i + 1], bl[i]] = [bl[i], bl[i + 1]]; }); }; });
  sec.querySelectorAll('[data-rm]').forEach((b) => { b.onclick = (e) => { stop(e); mutate((bl) => bl.splice(+b.dataset.rm, 1)); }; });
  sec.querySelectorAll('[data-add]').forEach((b) => { b.onclick = () => mutate((bl) => {
    const [i, ...path] = b.dataset.add.split('.');
    let o = bl[+i].content;
    for (const k of path.slice(0, -1)) o = o[k] = o[k] ?? (/^\d+$/.test(k) ? [] : {});
    const k = path[path.length - 1];
    o[k] = [...(Array.isArray(o[k]) ? o[k] : []), {}];
  }); });
  sec.querySelectorAll('[data-del]').forEach((b) => { b.onclick = () => mutate((bl) => {
    const [i, ...path] = b.dataset.del.split('.');
    let o = bl[+i].content;
    for (const k of path.slice(0, -2)) o = o[k];
    o[path[path.length - 2]].splice(+path[path.length - 1], 1);
  }); });
  $('pe-addsec').onclick = () => mutate((bl) => bl.push({ blockId: $('pe-addsel').value, content: {} }));
  $('pe-brief').oninput = (e) => { $('brief-n').textContent = `${e.target.value.length}字`; };
  $('pg-sel').onchange = (e) => go(`#/page/${encodeURIComponent(e.target.value)}`);
  $('pg-add').onclick = () => addPage();
  main.querySelectorAll('[data-pane]').forEach((b) => { b.onclick = () => { S.page = { ...S.page, ...collect() }; S.pane = b.dataset.pane; redraw(); }; });
  main.querySelectorAll('[data-w]').forEach((b) => { b.onclick = () => { S.page = { ...S.page, ...collect() }; S.width = b.dataset.w; redraw(); }; });
  $('pe-save').onclick = () => savePage();
  $('pe-gen').onclick = () => generate();
  if ($('pe-approve')) $('pe-approve').onclick = () => setStatus('approve');
  if ($('pe-reopen')) $('pe-reopen').onclick = () => setStatus('reopen');
  $('pe-dl').onclick = () => busy($('pe-dl'), () => downloadPage(S.page));
  $('pe-del').onclick = () => busy($('pe-del'), async () => {
    if (!window.confirm('このページを削除しますか？')) return;
    await api.deletePage(S.page.id);
    S.page = null; await reload(); toast('削除しました'); go('#/page');
  });
}

async function addPage() {
  const title = window.prompt('新しいページの名前', 'アクセス・予約');
  if (title === null) return;
  await busy(null, async () => {
    const p = await api.createPage({ siteId: S.siteId, title: title || '新しいページ', slug: '', brief: '' });
    await reload(); toast('ページを作りました', 'success');
    go(`#/page/${encodeURIComponent(p.id)}`);
  });
}

/** Save; an approved or published page goes back to review (store.js), so say so first. */
async function savePage({ quiet = false } = {}) {
  if (LOCKED.has(S.page.status) && !window.confirm('変更を保存すると、このページは確認待ちに戻ります。保存しますか？')) return false;
  const ok = await busy($('pe-save'), async () => {
    S.page = await api.updatePage(S.page.id, collect());
    await reload();
    return true;
  });
  if (ok && !quiet) { toast('保存しました', 'success'); drawEditor($('main')); }
  return !!ok;
}

async function generate() {
  if (!(await savePage({ quiet: true }))) return;
  await busy($('pe-gen'), async () => {
    toast('AI が書いています（10〜30秒）…');
    await api.generatePage(S.page.id);
    S.page = await api.getPage(S.page.id);
    await reload();
    toast('書けました。内容を確かめて承認してください', 'success');
    S.pane = 'preview';
    drawEditor($('main'));
  });
}

async function setStatus(action) {
  await busy(null, async () => {
    S.page = { ...S.page, ...(await api.setPageStatus(S.page.id, action)) };
    await reload();
    toast(action === 'approve' ? '承認しました（公開は「納品・公開」から）' : '確認待ちに戻しました', 'success');
    drawEditor($('main'));
  });
}

async function preview() {
  const f = $('pe-frame');
  if (!f) return;
  f.srcdoc = await api.pageHtml(S.page.id).catch((e) => `<p style="font:14px sans-serif;padding:20px">${esc(e.message)}</p>`);
}

async function downloadPage(p) {
  const blob = await api.pageHtmlBlob(p.id);
  const url = URL.createObjectURL(blob);
  const a = Object.assign(doc.createElement('a'), { href: url, download: `${p.slug || 'page'}.html` });
  doc.body.appendChild(a); a.click(); a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 4000);
}

/* ═══ ③ type catalogue ═══ */
const COLOR_LABELS = { primary: '主色', accent: '強調色', background: '背景', surface: '面', text: '文字', muted: '薄い文字', onPrimary: '主色の上の文字' };
const DENSITY = { compact: '詰める', normal: 'ふつう', airy: 'ゆったり' };

function renderTypes(main) {
  header(brand('型のカタログ'));
  const tab = S.typeTab;
  const list = tab === 'designs' ? S.data.designs : tab === 'blocks' ? S.data.blocks : S.data.refs;
  if (tab !== 'refs') S.typeId = list.some((x) => x.id === S.typeId) ? S.typeId : list[0]?.id;
  const used = (designId) => S.data.sites.filter((s) => s.designId === designId).length;
  const cur = list.find((x) => x.id === S.typeId);

  main.innerHTML = `
    <div class="seg" id="type-seg">
      <button data-tt="designs" class="${tab === 'designs' ? 'on' : ''}">デザイン型 ${S.data.designs.length}</button>
      <button data-tt="blocks" class="${tab === 'blocks' ? 'on' : ''}">セクション ${S.data.blocks.length}</button>
      <button data-tt="refs" class="${tab === 'refs' ? 'on' : ''}">参考サイト ${S.data.refs.length}</button>
    </div>
    ${tab === 'refs' ? refsView() : `<div class="split types">
      <div class="stack">${list.map((x) => typeCard(x, tab, used)).join('') || '<div class="card empty">まだありません</div>'}
        ${cur && !cur.isSystem ? `<div class="card" id="type-editor">${tab === 'designs' ? designEditor(cur) : blockEditor(cur)}</div>` : ''}
        <div class="tip"><span class="dot"></span>初期収録の型は削除できません。複製して配色や語り口を変えて使います。</div>
      </div>
      <div class="stack sticky"><div class="card">
        <div class="between"><span class="label">見本プレビュー: ${esc(cur?.name || '')}</span></div>
        <div class="frame-wrap"><iframe id="type-frame" title="型の見本" sandbox="allow-same-origin"></iframe></div>
        <div class="meta" id="type-err"></div>
      </div></div>
    </div>`}`;

  main.querySelectorAll('[data-tt]').forEach((b) => { b.onclick = () => { S.typeTab = b.dataset.tt; S.typeId = null; renderTypes(main); }; });
  main.querySelectorAll('[data-pick]').forEach((b) => { b.onclick = () => { S.typeId = b.dataset.pick; renderTypes(main); $('type-editor')?.scrollIntoView({ block: 'start' }); }; });
  main.querySelectorAll('[data-copy]').forEach((b) => { b.onclick = () => busy(b, async () => {
    const r = await api.createType(tab, { fromId: b.dataset.copy });
    await reload(); S.typeId = r.id; toast('複製しました。名前と中身を変えて保存してください', 'success'); renderTypes(main);
    $('type-editor')?.scrollIntoView({ block: 'start' });
  }); });
  if (tab === 'refs') { bindRefs(main); return; }
  if (cur) bindTypeEditor(main, tab, cur);
}

function typeCard(x, tab, used) {
  const c = x.tokens?.colors || {};
  const tag = [x.isSystem ? '初期収録' : '自作', tab === 'designs' ? `${used(x.id)}案件` : x.type].filter(Boolean).join(' ・ ');
  return `<div class="card${x.id === S.typeId ? ' glass' : ''}"${x.id === S.typeId ? ' style="border-color:rgba(2,132,199,.35)"' : ''}>
    <div class="between"><div class="card-title">${esc(x.name)}</div><span class="pill">${esc(tag)}</span></div>
    ${x.tone || x.description ? `<div class="sub">${tab === 'designs' && x.tone ? `語り口: ${esc(String(x.tone).slice(0, 40))}` : esc(x.description)}</div>` : ''}
    <div class="between">${tab === 'designs' ? `<div class="swatches">${['primary', 'accent', 'background', 'surface', 'text'].map((k) => `<span style="background:${esc(c[k] || '#ccc')}"></span>`).join('')}</div>` : '<span></span>'}
      <div class="row" style="flex:none"><button class="btn sm" data-pick="${esc(x.id)}">${x.isSystem ? '見本' : '編集'}</button><button class="btn sm${x.isSystem ? ' pri' : ''}" data-copy="${esc(x.id)}">${x.isSystem ? '複製して編集' : '複製'}</button></div></div>
  </div>`;
}

function designEditor(d) {
  const t = d.tokens || {}; const c = t.colors || {};
  return `<div class="card-title">${d.isSystem ? '見本を見る' : '編集'}: ${esc(d.name)}</div>
    <label class="field"><span>名前</span><input class="input" id="de-name" value="${esc(d.name || '')}"></label>
    <label class="field"><span>説明</span><input class="input" id="de-desc" value="${esc(d.description || '')}"></label>
    <label class="field"><span>語り口（AI への指示）</span><textarea class="textarea" id="de-tone">${esc(d.tone || '')}</textarea></label>
    <label class="field"><span>想定読者</span><input class="input" id="de-aud" value="${esc(d.audience || '')}"></label>
    <div class="colors">${Object.entries(COLOR_LABELS).map(([k, lab]) => `<label>${lab}<input type="color" data-color="${k}" value="${esc(c[k] || '#888888')}"></label>`).join('')}</div>
    <div class="row">
      <label class="field" style="width:110px"><span>角の丸み(px)</span><input class="input" id="de-radius" type="number" min="0" max="40" value="${esc(String(t.radius ?? 12))}"></label>
      <label class="field" style="width:120px"><span>余白</span><select class="select" id="de-density">${Object.entries(DENSITY).map(([k, v]) => `<option value="${k}"${t.density === k ? ' selected' : ''}>${v}</option>`).join('')}</select></label>
      <label class="field" style="width:120px"><span>最大幅(px)</span><input class="input" id="de-max" type="number" min="600" max="1600" value="${esc(String(t.maxWidth ?? 1040))}"></label>
    </div>
    ${typeButtons(d)}`;
}

function blockEditor(b) {
  return `<div class="card-title">${b.isSystem ? '見本を見る' : '編集'}: ${esc(b.name)}</div>
    <div class="row" style="flex-wrap:nowrap"><label class="field" style="flex:2"><span>名前</span><input class="input" id="be-name" value="${esc(b.name || '')}"></label>
      <label class="field" style="flex:1"><span>種類（type）</span><input class="input" id="be-type" value="${esc(b.type || '')}"></label></div>
    <label class="field"><span>説明</span><input class="input" id="be-desc" value="${esc(b.description || '')}"></label>
    <label class="field"><span>書き方の指示（AI へ）</span><textarea class="textarea" id="be-guide">${esc(b.guide || '')}</textarea></label>
    <label class="field"><span>項目（JSON）</span><textarea class="textarea code" id="be-fields">${esc(JSON.stringify(b.fields || [], null, 2))}</textarea></label>
    <label class="field"><span>テンプレート</span><textarea class="textarea code" id="be-tpl">${esc(b.template || '')}</textarea></label>
    <label class="field"><span>CSS（.blk-${esc(b.type || 'type')} から）</span><textarea class="textarea code" id="be-css">${esc(b.css || '')}</textarea></label>
    <label class="field"><span>見本の値（JSON）</span><textarea class="textarea code" id="be-sample">${esc(JSON.stringify(b.sample || {}, null, 2))}</textarea></label>
    <label class="field"><span>見本に使うデザインの型</span><select class="select" id="be-design">${S.data.designs.map((x) => `<option value="${esc(x.id)}">${esc(x.name)}</option>`).join('')}</select></label>
    ${typeButtons(b)}`;
}

const typeButtons = (x) => (x.isSystem
  ? '<div class="meta">初期収録の型はここでは変えません。「複製して編集」で自分の型を作ります。</div>'
  : '<div class="row"><button class="btn pri" id="ty-save">保存</button><button class="btn danger" id="ty-del">削除</button></div>');

function bindTypeEditor(main, kind, cur) {
  const draft = kind === 'designs'
    ? () => {
      const t = cur.tokens || {};
      return { name: $('de-name').value, description: $('de-desc').value, tone: $('de-tone').value, audience: $('de-aud').value,
        tokens: { ...t, colors: Object.fromEntries([...main.querySelectorAll('[data-color]')].map((i) => [i.dataset.color, i.value])),
          radius: Number($('de-radius').value), density: $('de-density').value, maxWidth: Number($('de-max').value) } };
    }
    : () => {
      const parse = (id, what) => { try { return JSON.parse($(id).value || 'null'); } catch { throw new Error(`${what} の JSON が正しくありません`); } };
      return { name: $('be-name').value, type: $('be-type').value.replace(/[^\w-]/g, ''), description: $('be-desc').value, guide: $('be-guide').value,
        fields: parse('be-fields', '項目') || [], template: $('be-tpl').value, css: $('be-css').value, sample: parse('be-sample', '見本の値') || {} };
    };
  const editing = !!$('type-editor');
  let timer;
  const sample = () => { window.clearTimeout(timer); timer = window.setTimeout(async () => {
    try {
      $('type-err').textContent = '';
      const body = kind === 'designs' ? { design: { ...cur, ...(editing ? draft() : {}) } }
        : { block: { ...cur, ...(editing ? draft() : {}) }, designId: editing ? $('be-design').value : S.data.designs[0]?.id };
      $('type-frame').srcdoc = await api.sample(body);
    } catch (e) { $('type-err').textContent = e.message; }
  }, 300); };
  $('type-editor')?.querySelectorAll('input,select,textarea').forEach((i) => i.addEventListener('input', sample));
  sample();
  if ($('ty-save')) $('ty-save').onclick = () => busy($('ty-save'), async () => { await api.updateType(kind, cur.id, draft()); await reload(); toast('保存しました', 'success'); renderTypes(main); });
  if ($('ty-del')) $('ty-del').onclick = () => busy($('ty-del'), async () => {
    if (!window.confirm(`「${cur.name}」を削除しますか？`)) return;
    await api.deleteType(kind, cur.id); S.typeId = null; await reload(); toast('削除しました'); renderTypes(main);
  });
}

function refsView() {
  return `<div class="card">
      <div class="card-title">参考サイトを登録</div>
      <div class="sub">真似たい点・避けたい点のメモです。ページで選ぶと AI に渡ります（サイトの中身は取りに行きません）。</div>
      <label class="field"><span>URL</span><input class="input" id="rf-url" placeholder="https://…"></label>
      <label class="field"><span>名前</span><input class="input" id="rf-title"></label>
      <label class="field"><span>参考にする点・避ける点</span><textarea class="textarea" id="rf-note"></textarea></label>
      <div class="row"><button class="btn pri" id="rf-add">登録</button></div>
    </div>
    <div class="items">${S.data.refs.map((r) => `<div class="item"><div class="grow"><div class="t"><a href="${esc(safeUrl(r.url))}" target="_blank" rel="noopener">${esc(r.title || r.url)}</a></div><div class="meta" style="white-space:pre-line">${esc(r.note || '')}</div></div><button class="btn sm danger" data-rfdel="${esc(r.id)}">削除</button></div>`).join('') || '<div class="card empty">まだありません</div>'}</div>`;
}
function bindRefs(main) {
  $('rf-add').onclick = () => busy($('rf-add'), async () => {
    await api.createRef({ url: $('rf-url').value, title: $('rf-title').value, note: $('rf-note').value });
    await reload(); toast('登録しました', 'success'); renderTypes(main);
  });
  main.querySelectorAll('[data-rfdel]').forEach((b) => { b.onclick = () => busy(b, async () => {
    if (!window.confirm('この参考サイトを削除しますか？')) return;
    await api.deleteRef(b.dataset.rfdel); await reload(); renderTypes(main);
  }); });
}

/* ═══ ④ delivery and publishing ═══ */
function renderDeliver(main, siteId) {
  if (siteId) pickSite(siteId);
  const s = site(S.siteId) || S.data.sites[0];
  if (!s) { header(brand('納品・公開')); main.innerHTML = '<div class="card empty">まだ案件がありません。</div><a class="btn pri" href="#/">案件一覧へ</a>'; return; }
  pickSite(s.id);
  const pages = sitePages(s.id);
  const state = siteState(pages);
  const ready = pages.filter((p) => LOCKED.has(p.status)).length;
  const pub = publishInfo(S.data);
  const pubRows = [
    pub.repo ? `<div class="pub-row"><span class="k">公開先リポジトリ</span><span class="v">${esc(pub.repo)}</span></div>` : '',
    s.url ? `<div class="pub-row"><span class="k">公開済み URL</span><span class="v"><a href="${esc(safeUrl(s.url))}" target="_blank" rel="noopener">${esc(s.url)}</a></span></div>` : '',
    s.publishedAt ? `<div class="pub-row"><span class="k">最終公開日時</span><span class="v">${esc(whenDateTime(s.publishedAt))}</span></div>` : '',
  ].filter(Boolean).join('');
  header(brand('納品・公開'), statePill(state, SITE_STATE_JA[state]));
  const others = S.data.sites.filter((x) => x.id !== s.id && x.url);

  main.innerHTML = `
    <select class="select" id="dv-site" style="font-weight:700">${S.data.sites.map((x) => `<option value="${esc(x.id)}"${x.id === s.id ? ' selected' : ''}>${esc(x.name)}</option>`).join('')}</select>
    <div class="split deliver">
      <div class="stack">
        <div class="card">
          <div class="between"><div class="card-title">単一 HTML 納品</div>${statePill('live', '設定不要')}</div>
          <div class="sub">先方への確認用や、そのまま納品する静的 HTML（JS なし）を保存できます。</div>
          <div class="items">${pages.map((p) => `<div class="item"><div class="grow"><div class="t">${esc(p.title || '（無題）')} (/${esc(p.slug || '')}/)</div>
            <div class="meta"><span class="dot ${esc(p.status)}"></span> ${PAGE_JA[p.status] || esc(p.status)} ・ AI費 ${yen(p.costUsd)}</div></div>
            <button class="btn sm${p.status === 'review' || LOCKED.has(p.status) ? ' pri' : ''}" data-dl="${esc(p.id)}">HTML保存</button></div>`).join('') || '<div class="meta">まだページがありません</div>'}</div>
        </div>
        <div class="card">
          <div class="between"><div class="card-title">納品・独自ドメインメモ</div><span class="meta">案件のメモに保存</span></div>
          <textarea class="textarea" id="dv-notes" placeholder="例: 12/24 に確認用 HTML を送付。OK 後に独自ドメインの希望を確認する。">${esc(s.notes || '')}</textarea>
          <div class="between"><span class="meta">最終更新: ${when(s.updatedAt)}</span><button class="btn pri sm" id="dv-save">メモを保存</button></div>
        </div>
      </div>
      <div class="stack">
        <div class="card">
          <div class="between"><div class="card-title">GitHub Pages 一括公開</div>${statePill(pub.connected ? 'live' : '', pub.connected ? '接続済み' : '未接続')}</div>
          <div class="between"><span class="label">公開対象（承認済みのみ）</span><span class="label num">${ready} / ${pages.length} ページ</span></div>
          <div class="bar"><i style="width:${pages.length ? Math.round((ready / pages.length) * 100) : 0}%"></i></div>
          ${pub.connected
            ? `<div class="sub">承認済みのページを GitHub Pages に一括公開します。未承認のページは公開されません。</div>
               ${pubRows ? `<div class="pub-info">${pubRows}</div>` : ''}
               <div class="row">
                 <button class="btn pri" id="dv-publish"${ready ? '' : ' disabled'}>${s.url ? '更新して公開' : '一括公開'}</button>
                 ${s.url ? `<a class="btn" href="${esc(safeUrl(s.url))}" target="_blank" rel="noopener">公開ページを開く ↗</a>` : ''}
               </div>
               <div class="notes">公開後、反映まで30〜60秒かかる場合があります。</div>`
            : `<div class="sub">GitHub Pages の公開先リポジトリがまだ設定されていません。設定が完了すると、承認済みページを確認用 URL（*.github.io）へ一括公開できます。それまでは単一 HTML 納品で渡せます。</div>
               ${pubRows ? `<div class="pub-info">${pubRows}</div>` : ''}
               <div class="meta">未承認のページは公開されません</div>`}
        </div>
        ${others.map((x) => `<div class="card"><div class="between"><div class="grow" style="min-width:0"><div class="card-title" style="font-size:14px">公開中の別案件: ${esc(x.name)}</div>
          <div class="meta"><span class="dot live"></span> ${esc(String(x.url).replace(/^https?:\/\//, ''))}</div></div><a class="btn sm" href="${esc(safeUrl(x.url))}" target="_blank" rel="noopener">開く ↗</a></div></div>`).join('')}
      </div>
    </div>`;

  $('dv-site').onchange = (e) => go(`#/deliver/${encodeURIComponent(e.target.value)}`);
  main.querySelectorAll('[data-dl]').forEach((b) => { b.onclick = () => busy(b, () => downloadPage(pages.find((p) => p.id === b.dataset.dl))); });
  $('dv-save').onclick = () => busy($('dv-save'), async () => { await api.updateSite(s.id, { notes: $('dv-notes').value }); await reload(); toast('メモを保存しました', 'success'); renderDeliver(main, s.id); });
  if ($('dv-publish')) $('dv-publish').onclick = () => busy($('dv-publish'), async () => {
    const r = await api.publishSite(s.id);
    if (r.error) { toast(r.error, 'error'); return; }
    await reload();
    toast(`公開しました（${r.pages?.length ?? ready}ページ）。反映まで30〜60秒かかる場合があります`, 'success');
    renderDeliver(main, s.id);
  });
}

/* ── start ── */
async function start() {
  api.configure({ onAuth: (kind) => { if (kind === 'forbidden') $('main').innerHTML = '<div class="card"><div class="sub">このアカウントには Hachi Studio（Dash）の利用権限がありません。</div></div>'; } });
  api.captureToken();
  if (!api.signedIn()) {
    $('main').innerHTML = '<div class="card"><div class="card-title">ログイン</div><div class="sub">Dash と同じ GitHub アカウントでログインします。</div><div class="row"><button class="btn pri" id="login">GitHub でログイン</button></div></div>';
    $('login').onclick = () => api.login();
    return;
  }
  await reload();
  window.addEventListener('hashchange', render);
  await render();
}
start().catch((e) => { $('main').innerHTML = `<div class="card"><div class="sub">読み込めませんでした: ${esc(e.message)}</div></div>`; });
