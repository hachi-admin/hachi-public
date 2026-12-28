/* ═══════════════════════════════════════════════════════════
   app.js — wires view.js to the page: reads the hash, calls api-client.js, writes the HTML.
   One address per tab: #today, #notes, #design, #history.
   ═══════════════════════════════════════════════════════════ */
import * as api from './api-client.js';
import { parseHash, renderTabs, renderToday, renderNotes, renderDesign, renderHistory, SKILL, ANGLE } from './view.js';

const $ = (id) => document.getElementById(id);
const LOAD = { today: api.today, notes: api.noteLinks, design: api.design, history: api.history };
const RENDER = { today: renderToday, notes: renderNotes, design: renderDesign, history: renderHistory };
const cache = {};
const postedToday = [];
let turn = 0;

function toast(text) {
  const t = $('toast');
  t.textContent = text;
  t.classList.add('on');
  setTimeout(() => t.classList.remove('on'), 1800);
}

function paint(tab, data, opts = {}) {
  const missing = cache.notes?.articles?.filter(a => !a.noteUrl).length;
  $('screen').innerHTML = RENDER[tab](data, { ...opts, posted: postedToday });
  $('tabs').innerHTML = renderTabs(tab, { badge: { notes: missing || 0 } });
}

async function route(force = false) {
  const my = ++turn;
  const tab = parseHash(location.hash);
  if (cache[tab] && !force) { paint(tab, cache[tab]); return; }
  paint(tab, null, { loading: true });
  try {
    cache[tab] = await LOAD[tab]();
    if (my === turn) paint(tab, cache[tab]);
  } catch (e) {
    if (my === turn) paint(tab, null, { error: e.message });
  }
}

async function onClick(ev) {
  const btn = ev.target.closest('button[data-act]');
  if (!btn) return;
  const card = btn.closest('.draft');
  const draft = cache.today?.drafts?.find(d => d.id === card?.dataset.id);
  if (!draft) return;
  if (btn.dataset.act === 'copy') {
    await navigator.clipboard.writeText(draft.body).then(() => toast('コピーしました'), () => toast('コピーできませんでした'));
    return;
  }
  btn.disabled = true;
  try {
    const r = await api.markPosted(draft.id);
    postedToday.push({ label: draft.sourceKind === 'note' ? `note連携（${ANGLE[draft.angleType] || 'note'}）` : `独立発信（${SKILL[draft.skillId] || '独立'}）`, postedAt: r.postedAt });
    cache.today.drafts = cache.today.drafts.filter(d => d.id !== draft.id);
    delete cache.history;
    paint('today', cache.today);
    toast('投稿済みにしました');
  } catch (e) {
    btn.disabled = false;
    toast(e.message);
  }
}

async function onSubmit(ev) {
  const form = ev.target.closest('form.urlform');
  if (!form) return;
  ev.preventDefault();
  const url = form.u.value.trim();
  if (!url) return;
  try {
    await api.setNoteUrl(form.dataset.article, url);
    toast('note の URL を登録しました');
    route(true);
  } catch (e) {
    toast(e.message);
  }
}

api.configure();
api.captureToken();
if (!api.signedIn()) {
  $('screen').innerHTML = '<header class="hd"><div><h1>X 発信</h1></div></header><div class="card glass empty">Dash と同じ GitHub ログインが必要です。<br><button class="btn white" id="login">ログインする</button></div>';
  $('login').addEventListener('click', () => api.login());
} else {
  window.addEventListener('hashchange', () => route());
  document.addEventListener('click', onClick);
  document.addEventListener('submit', onSubmit);
  route();
  api.noteLinks().then((d) => { cache.notes = d; $('tabs').innerHTML = renderTabs(parseHash(location.hash), { badge: { notes: d.articles.filter(a => !a.noteUrl).length } }); }).catch(() => {});
}
