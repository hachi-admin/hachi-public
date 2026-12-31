/* ═══════════════════════════════════════════════════════════
   state.js — pure helpers the screens use on /api/sites/overview data. No DOM, no fetch.

   A site has no status of its own; it is read from its pages (page.status is
   draft | review | approved | published | unpublished, hachi-core src/sites/store.js):
     published  one page or more is published
     approved   every page is approved or published
     review     one page or more waits for review
     draft      anything else, and a site with no pages
   ═══════════════════════════════════════════════════════════ */

export const SITE_STATE_JA = { published: '公開中', approved: '承認済み', review: '確認待ち', draft: '下書き' };

const DONE = new Set(['approved', 'published']);

export function siteState(pages = []) {
  if (!pages.length) return 'draft';
  if (pages.some((p) => p.status === 'published')) return 'published';
  if (pages.every((p) => DONE.has(p.status))) return 'approved';
  if (pages.some((p) => p.status === 'review')) return 'review';
  return 'draft';
}

/** AI cost of a site in USD: the sum of its pages' costUsd (pages never generated have none). */
export function siteCost(pages = []) {
  const total = pages.reduce((sum, p) => sum + (Number.isFinite(p.costUsd) ? p.costUsd : 0), 0);
  return Math.round(total * 1e6) / 1e6;
}

/** The pages of one site, from overview().pages. */
export const pagesOf = (pages = [], siteId) => pages.filter((p) => p.siteId === siteId);

/**
 * Normalize publishing status from /api/sites/overview.
 * Prefers overview.publish (GitHub Pages); falls back to legacy overview.netlify when the backend
 * has not been updated yet.
 */
export function publishInfo(data) {
  const src = data?.publish ?? data?.netlify ?? {};
  const rawRepo = src.repo;
  const repo = typeof rawRepo === 'string'
    ? rawRepo.trim()
    : rawRepo && typeof rawRepo === 'object' && rawRepo.owner && (rawRepo.repo || rawRepo.name)
      ? `${String(rawRepo.owner).trim()}/${String(rawRepo.repo || rawRepo.name).trim()}`
      : '';
  return {
    provider: src.provider || 'github-pages',
    connected: !!src.connected,
    repo,
    baseUrl: typeof src.baseUrl === 'string' ? src.baseUrl.trim() : '',
  };
}
