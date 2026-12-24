/* ═══════════════════════════════════════════════════════════
   app.js — wires view.js to the page: reads the hash, calls api-client.js, writes the HTML.
   Three screens, one address each: #q=… (search), #q=…&id=… (one fragment), …&view=graph (picture).
   ═══════════════════════════════════════════════════════════ */
import * as api from './api-client.js';
import { parseHash, toHash, filterById, mergeResults, statsLine, renderIngestOff, renderTop, renderResults, renderGraphCard, renderDetail, renderGraphView } from './view.js';

const $ = (id) => document.getElementById(id);
const cache = { stats: null, search: new Map(), node: new Map(), graph: new Map() };
let lastResults = [];
let turn = 0;

const once = (map, key, load) => {
  if (!map.has(key)) map.set(key, load().catch((e) => { map.delete(key); throw e; }));
  return map.get(key);
};

function searchFor(state) {
  const f = filterById(state.f);
  const key = `${f.id}|${state.q}`;
  return once(cache.search, key, async () => {
    const lists = f.kinds.length
      ? await Promise.all(f.kinds.map(kind => api.search({ q: state.q, kind }).then(r => r.results)))
      : [(await api.search({ q: state.q })).results];
    return mergeResults(lists);
  });
}
const nodeFor = (id) => once(cache.node, id, () => api.node(id));
const graphFor = (id, hops) => once(cache.graph, `${id}|${hops}`, () => api.graph(id, hops));

function showList(state, my) {
  $('screen').className = 'view pad';
  $('screen').innerHTML = `${renderTop(state, cache.stats)}<div id="results">${renderResults(state, [], { loading: !!state.q })}</div><div id="web">${renderGraphCard(state, null, { loading: true })}</div>`;
  bindSearch();
  if (!state.q) return;
  searchFor(state).then((results) => {
    if (my !== turn) return;
    lastResults = results;
    $('results').innerHTML = renderResults(state, results);
    if (!results.length) { $('web').innerHTML = ''; return; }
    return graphFor(results[0].id, 1).then((g) => { if (my === turn) $('web').innerHTML = renderGraphCard(state, g); });
  }).catch((e) => {
    if (my !== turn) return;
    $('results').innerHTML = renderResults(state, [], { error: e.message });
    $('web').innerHTML = '';
  });
}

function showSheet(state, my, html) {
  $('screen').className = 'view';
  $('screen').innerHTML = `<a href="${toHash({ ...state, id: '', view: '' })}" class="peek"><div class="peek-row"><span>知識の網${state.q ? ` · ${escText(state.q)}` : ''}</span><span>タップで一覧へ</span></div></a><div class="sheet glass-hi"><div class="handle"></div><div id="sheet">${html}</div></div>`;
  window.scrollTo(0, 0);
}
const escText = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function showDetail(state, my) {
  const similarity = lastResults.find(r => r.id === state.id)?.similarity;
  showSheet(state, my, renderDetail(state, null));
  nodeFor(state.id)
    .then((d) => { if (my === turn) $('sheet').innerHTML = renderDetail(state, d, { similarity }); })
    .catch((e) => { if (my === turn) $('sheet').innerHTML = renderDetail(state, null, { error: e.message }); });
}

function showGraph(state, my) {
  showSheet(state, my, renderGraphView(state, null));
  graphFor(state.id, 2)
    .then((g) => { if (my === turn) $('sheet').innerHTML = renderGraphView(state, g); })
    .catch((e) => { if (my === turn) $('sheet').innerHTML = renderGraphView(state, null, { error: e.message }); });
}

function bindSearch() {
  $('search-form').addEventListener('submit', (ev) => {
    ev.preventDefault();
    const q = $('q').value.trim();
    $('q').blur();
    location.hash = toHash({ ...parseHash(location.hash), q, id: '', view: '' });
  });
}

function route() {
  const my = ++turn;
  const state = parseHash(location.hash);
  if (state.id && state.view === 'graph') showGraph(state, my);
  else if (state.id) showDetail(state, my);
  else showList(state, my);
}

api.configure();
api.captureToken();
if (!api.signedIn()) {
  $('screen').innerHTML = '<div class="pad"><h1>知識の網</h1><div class="res glass empty">Dash と同じ GitHub ログインが必要です。<br><button class="chip dark" id="login">ログインする</button></div></div>';
  $('login').addEventListener('click', () => api.login());
} else {
  window.addEventListener('hashchange', route);
  // Counts come in once; only the header line changes, so typing in the box is not interrupted.
  api.stats().then((s) => {
    cache.stats = s;
    const sub = document.querySelector('.sub');
    if (sub) sub.textContent = statsLine(s);
    if (sub && !s.ingestOn) sub.insertAdjacentHTML('afterend', renderIngestOff());
  }).catch(() => {});
  route();
}
