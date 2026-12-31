import { test } from 'node:test';
import assert from 'node:assert/strict';
import { siteState, siteCost, pagesOf, publishInfo } from './state.js';

const pages = (...statuses) => statuses.map((status) => ({ status }));

test('siteState: no pages is a draft', () => {
  assert.equal(siteState([]), 'draft');
  assert.equal(siteState(), 'draft');
});

test('siteState: one published page makes the site published', () => {
  assert.equal(siteState(pages('draft', 'published', 'review')), 'published');
});

test('siteState: approved only when every page is approved', () => {
  assert.equal(siteState(pages('approved', 'approved')), 'approved');
  assert.equal(siteState(pages('approved', 'draft')), 'draft');
});

test('siteState: review when a page waits, otherwise draft', () => {
  assert.equal(siteState(pages('draft', 'review', 'approved')), 'review');
  assert.equal(siteState(pages('draft', 'unpublished')), 'draft');
  assert.equal(siteState(pages('unpublished')), 'draft');
});

test('siteCost: sums costUsd and skips pages without one', () => {
  assert.equal(siteCost([{ costUsd: 0.0123 }, {}, { costUsd: 0.002 }, { costUsd: null }, { costUsd: 'x' }]), 0.0143);
  assert.equal(siteCost([]), 0);
});

test('siteCost: no float noise', () => {
  assert.equal(siteCost([{ costUsd: 0.1 }, { costUsd: 0.2 }]), 0.3);
});

test('pagesOf: only that site', () => {
  const all = [{ id: 'a', siteId: 's1' }, { id: 'b', siteId: 's2' }, { id: 'c', siteId: 's1' }];
  assert.deepEqual(pagesOf(all, 's1').map((p) => p.id), ['a', 'c']);
});

test('publishInfo: reads overview.publish for GitHub Pages', () => {
  assert.deepEqual(publishInfo({
    publish: { provider: 'github-pages', connected: true, repo: 'hachi-admin/hachi-sites', baseUrl: 'https://hachi-admin.github.io/hachi-sites' },
    netlify: { connected: false },
  }), {
    provider: 'github-pages',
    connected: true,
    repo: 'hachi-admin/hachi-sites',
    baseUrl: 'https://hachi-admin.github.io/hachi-sites',
  });
});

test('publishInfo: falls back to legacy overview.netlify when overview.publish is absent', () => {
  assert.deepEqual(publishInfo({ netlify: { connected: true } }), {
    provider: 'github-pages',
    connected: true,
    repo: '',
    baseUrl: '',
  });
  assert.deepEqual(publishInfo({ netlify: { connected: false } }), {
    provider: 'github-pages',
    connected: false,
    repo: '',
    baseUrl: '',
  });
});

test('publishInfo: prefers overview.publish over legacy overview.netlify and handles empty/object repo', () => {
  assert.deepEqual(publishInfo({ publish: { provider: 'github-pages', connected: false }, netlify: { connected: true } }), {
    provider: 'github-pages',
    connected: false,
    repo: '',
    baseUrl: '',
  });
  assert.deepEqual(publishInfo({ publish: { connected: true, repo: { owner: 'hachi-admin', repo: 'hachi-sites' } } }), {
    provider: 'github-pages',
    connected: true,
    repo: 'hachi-admin/hachi-sites',
    baseUrl: '',
  });
  assert.deepEqual(publishInfo(null), { provider: 'github-pages', connected: false, repo: '', baseUrl: '' });
  assert.deepEqual(publishInfo(), { provider: 'github-pages', connected: false, repo: '', baseUrl: '' });
});
