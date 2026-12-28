import test from 'node:test';
import assert from 'node:assert/strict';
import { weightedLength, intentUrl, parseHash, renderTabs, renderToday, renderNotes, renderDesign, renderHistory, yen } from './view.js';
import * as S from './sample.mjs';

test('weightedLength counts like hachi-core text-rules', () => {
  assert.equal(weightedLength('abc'), 3);
  assert.equal(weightedLength('あいう'), 6);
  assert.equal(weightedLength('見て https://note.com/hachi/n/n84a2c'), 4 + 1 + 23);
});

test('parseHash falls back to today', () => {
  assert.equal(parseHash('#design'), 'design');
  assert.equal(parseHash('#nope'), 'today');
  assert.equal(parseHash(''), 'today');
});

test('today shows each selected draft with copy, X and posted buttons', () => {
  const html = renderToday(S.today);
  assert.equal((html.match(/data-act="posted"/g) || []).length, 2);
  assert.match(html, /note連携 · 意外な発見/);
  assert.match(html, /独立発信 · ミニ検証/);
  assert.match(html, /残2件（独立1 : note1）/);
  assert.match(html, new RegExp(intentUrl(S.today.drafts[1].body).replace(/[?.*+()[\]\\]/g, '\\$&')));
  assert.match(renderToday({ ...S.today, drafts: [] }), /投稿待ちの下書きはありません/);
});

test('today escapes draft text', () => {
  const html = renderToday({ ...S.today, drafts: [{ ...S.today.drafts[0], body: '<script>x</script>' }] });
  assert.ok(!html.includes('<script>x'));
});

test('note links: URL form only where the URL is missing, likes at +1/+7 days', () => {
  const html = renderNotes(S.notes);
  assert.equal((html.match(/class="urlform"/g) || []).length, 1);
  assert.match(html, /URL 未登録 1本/);
  assert.match(html, /\+1日 <b>22<\/b> · \+7日 <b>51<\/b>/);
});

test('design is read only and shows the weekly mix and decisions', () => {
  const html = renderDesign(S.design);
  assert.ok(!/<button|<form/.test(html));
  assert.match(html, /独立発信（週14本）/);
  assert.match(html, /43%/);
  assert.match(html, /D7/);
});

test('history totals posts and shows the budget', () => {
  const html = renderHistory(S.history);
  const total = S.history.posted.reduce((s, d) => s + d.note + d.standalone, 0);
  assert.match(html, new RegExp(`投稿 ${total}本`));
  assert.match(html, /期間の生成費 ¥52/);
  assert.equal(yen(1.6e6), '¥2');
});

test('errors and loading render without data', () => {
  for (const r of [renderToday, renderNotes, renderDesign, renderHistory]) {
    assert.match(r(null, { error: 'boom' }), /boom/);
    assert.match(r(null, { loading: true }), /読み込み中/);
  }
  assert.match(renderTabs('notes', { badge: { notes: 2 } }), /class="on">note連携<b>2<\/b>/);
});
