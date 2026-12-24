import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as v from './view.js';

// Sample data in the shapes hachi-core /api/knowledge/* returns (src/routes/knowledge-web.js).
const results = [
  { id: 'a', kind: 'news', title: '国内企業の AI エージェント導入、試験運用が半数を超える', source: 'ITmedia NEWS', publishedAt: '2026-12-22T00:00:00Z', similarity: 0.912, degree: 6 },
  { id: 'b', kind: 'note_trend', title: 'AI エージェントに経理を1か月任せてみた', source: 'note', publishedAt: '2026-12-23T00:00:00Z', similarity: 0.88, degree: 0 },
];
const graph = {
  root: 'a', hops: 2,
  nodes: [{ id: 'a', kind: 'news', title: 'ルート' }, { id: 'b', kind: 'trend', title: 'B' }, { id: 'c', kind: 'wiki', title: 'C' }, { id: 'd', kind: 'foreign', title: 'D' }],
  edges: [{ a: 'a', b: 'b', type: 'similar', weight: 0.9 }, { a: 'a', b: 'c', type: 'used_together', weight: 0.8 }, { a: 'b', b: 'd', type: 'similar', weight: 0.82 }],
};
const leaks = (html) => assert.doesNotMatch(html, /undefined|NaN|\[object Object\]/);

test('hash round trip keeps the screen', () => {
  const s = { q: 'AI エージェント', f: 'trend', id: 'x/1', view: 'graph' };
  assert.deepEqual(v.parseHash(v.toHash(s)), s);
  assert.deepEqual(v.parseHash(''), { q: '', f: 'all', id: '', view: '' });
  assert.equal(v.parseHash('#f=nope').f, 'all');
  assert.equal(v.toHash({ q: '', f: 'all', id: '', view: '' }), '#');
});

test('mergeResults: best first, one row per fragment, capped', () => {
  const m = v.mergeResults([[{ id: 'x', similarity: 0.7 }, { id: 'y', similarity: 0.9 }], [{ id: 'x', similarity: 0.8 }]], 2);
  assert.deepEqual(m.map(r => [r.id, r.similarity]), [['y', 0.9], ['x', 0.8]]);
  assert.equal(v.mergeResults([[{ id: 'a', similarity: 1 }, { id: 'b', similarity: 0.5 }]], 1).length, 1);
});

test('every filter maps to kinds the API knows', () => {
  const known = new Set(['trend', 'news', 'wiki', 'foreign', 'note_trend']);
  for (const f of v.FILTERS) for (const k of f.kinds) assert.ok(known.has(k), k);
});

test('search screen: empty, loading, no hits, error, results', () => {
  const s = v.parseHash('#q=AI');
  assert.match(v.renderResults(v.parseHash(''), []), /言葉を入れると/);
  assert.match(v.renderResults(s, [], { loading: true }), /探しています/);
  assert.match(v.renderResults({ ...s, f: 'wiki' }, []), /ありませんでした（Wiki）/);
  assert.match(v.renderResults(s, [], { error: '権限がありません' }), /権限がありません/);
  const html = v.renderResults(s, results);
  leaks(html);
  assert.match(html, /0\.91/);
  assert.match(html, /ニュース · ITmedia NEWS · 12\/22/);
  assert.match(html, /つながり 6 本/);
  assert.match(html, /つながりなし/);
  assert.match(html, /note トレンド · 12\/23/);
  assert.match(html, /href="#q=AI&amp;id=a"/);
});

test('top: counts line, filter tabs, stopped ingest warning, no write buttons', () => {
  const st = { total: 4812, byKind: {}, today: { ingested: 120 }, usage: { runs: 7 }, ingestOn: false };
  const html = v.renderTop(v.parseHash('#q=AI&f=news'), st);
  leaks(html);
  assert.match(html, /断片 4,812 件 · 今日の取り込み 120 件 · 記事への供給 7 回/);
  assert.match(html, /class="on">ニュース/);
  assert.match(html, /取り込みはまだ止まっています/);
  assert.doesNotMatch(html, /追加する|ブロック|統合する/);
  assert.match(v.renderTop(v.parseHash(''), null), /読み込み中/);
});

test('question text is escaped in the search box', () => {
  assert.match(v.renderTop({ q: '"><b>', f: 'all' }, null), /value="&quot;&gt;&lt;b&gt;"/);
});

test('graph: root in the middle, hop 2 outside hop 1, every node and edge drawn', () => {
  const pos = v.layoutGraph(graph, { w: 360, h: 380 });
  assert.deepEqual([pos.get('a').x, pos.get('a').y], [180, 190]);
  const d = (id) => Math.hypot(pos.get(id).x - 180, pos.get(id).y - 190);
  assert.ok(d('d') > d('b'));
  for (const p of pos.values()) { assert.ok(p.x >= 0 && p.x <= 360); assert.ok(p.y >= 0 && p.y <= 380); }
  const svg = v.graphSvg(graph, { q: 'AI', f: 'all' }, { w: 360, h: 380 });
  leaks(svg);
  assert.equal((svg.match(/<circle/g) || []).length, 4);
  assert.equal((svg.match(/<line/g) || []).length, 3);
  assert.match(svg, /class="e used"/);
});

test('graph card: nothing without a question, a note when alone', () => {
  assert.equal(v.renderGraphCard(v.parseHash(''), null), '');
  assert.match(v.renderGraphCard(v.parseHash('#q=AI'), { root: 'a', nodes: [{ id: 'a' }], edges: [] }), /まだつながりがありません/);
  assert.match(v.renderGraphCard(v.parseHash('#q=AI'), graph), /全画面で見る/);
});

test('detail: meta, source link, neighbours; unsafe URLs are not links', () => {
  const data = {
    node: { id: 'a', kind: 'news', title: 'T', text: '本文', url: 'https://www.itmedia.co.jp/x', source: 'ITmedia NEWS', region: 'domestic', tags: ['AI'], publishedAt: '2026-12-22T00:00:00Z', ingestedAt: '2026-12-21T21:00:00Z', degree: 2, duplicateOf: null },
    neighbours: [{ id: 'b', type: 'similar', weight: 0.88, kind: 'trend', title: 'B' }, { id: 'c', type: 'used_together', weight: 1, kind: 'wiki', title: 'C' }],
  };
  const s = v.parseHash('#q=AI&id=a');
  const html = v.renderDetail(s, data, { similarity: 0.91 });
  leaks(html);
  assert.match(html, /ニュース · 類似度 0\.91/);
  assert.match(html, /ITmedia NEWS · 2026\/12\/22 公開 · 12\/22 6:00 取込/);
  assert.match(html, /出典: itmedia\.co\.jp\/x/);
  assert.match(html, /同テーマ[\s\S]*一緒に使用/);
  assert.match(html, /href="#q=AI" class="back"/);
  const bad = v.renderDetail(s, { node: { ...data.node, url: 'javascript:alert(1)' }, neighbours: [] });
  assert.doesNotMatch(bad, /javascript:/);
  assert.match(bad, /まだつながりはありません/);
  assert.match(v.renderDetail(s, null, { error: 'not found' }), /not found/);
});

test('graph screen lists every other fragment', () => {
  const html = v.renderGraphView(v.parseHash('#q=AI&id=a&view=graph'), graph);
  leaks(html);
  assert.match(html, /4 件/);
  assert.equal((html.match(/class="rel"/g) || []).length, 3);
  assert.match(html, /href="#q=AI&amp;id=a" class="back"/);
});
