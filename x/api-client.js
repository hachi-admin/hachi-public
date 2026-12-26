/* ═══════════════════════════════════════════════════════════
   api-client.js — the only file in the X app that talks to the backend.

   Four GET routes and two small writes of hachi-core /api/xpost/* (projects/xbt1/SPEC-THIN-BUILD.md,
   section 3). Rules, mix and budget are decided on Tandem (XBT1 D3), never here.

   Login is Dash's: GitHub OAuth, allowlisted users only, token in localStorage 'dash-jwt' on this
   origin. ?api= picks another backend (remembered as 'nogem-api', like studio/).
   ═══════════════════════════════════════════════════════════ */

export const DEFAULT_API = 'https://hachi-core-685554938840.asia-northeast1.run.app';

// Swappable for tests (node has no window); in the browser these are the real globals.
const browser = typeof window !== 'undefined';
const env = {
  fetch: (...a) => globalThis.fetch(...a),
  storage: browser ? window.localStorage : null,
  location: browser ? window.location : null,
  history: browser ? window.history : null,
  redirect: (url) => { window.location.href = url; },
};
let base = DEFAULT_API;

export function configure(opts = {}) {
  for (const k of ['fetch', 'storage', 'location', 'history', 'redirect']) if (opts[k]) env[k] = opts[k];
  const fromUrl = env.location ? new URLSearchParams(env.location.search).get('api') : null;
  if (fromUrl) env.storage?.setItem('nogem-api', fromUrl);
  base = (opts.base || fromUrl || env.storage?.getItem('nogem-api') || DEFAULT_API).replace(/\/$/, '');
  return base;
}

/* ── auth ── */
const jwt = () => env.storage?.getItem('dash-jwt') || '';
export const signedIn = () => !!jwt();

/** Store ?token= from the OAuth return and take it out of the address bar. */
export function captureToken() {
  if (!env.location) return false;
  const url = new URL(env.location.href);
  const token = url.searchParams.get('token');
  if (!token) return false;
  env.storage.setItem('dash-jwt', token);
  url.searchParams.delete('token');
  env.history?.replaceState({}, '', url.toString());
  return true;
}

export function login() {
  env.redirect(`${base}/auth/login?return=${encodeURIComponent(env.location?.href || '')}`);
}

/* ── one call ── */
async function call(method, path, body) {
  const headers = jwt() ? { Authorization: `Bearer ${jwt()}` } : {};
  if (body) headers['Content-Type'] = 'application/json';
  const res = await env.fetch(`${base}${path}`, { method, headers, body: body ? JSON.stringify(body) : undefined });
  if (res.status === 401) { login(); throw new Error('ログインが必要です'); }
  if (res.status === 403) throw new Error('権限がありません');
  if (res.status === 404 && path.startsWith('/api/xpost/') && method === 'GET') throw new Error('X 発信アプリはまだオフです（HACHI_XPOST_ENABLED）');
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
  return data;
}
export const get = (path) => call('GET', path);

export const today = () => get('/api/xpost/today');
export const noteLinks = (days = 30) => get(`/api/xpost/note-links?days=${days}`);
export const design = () => get('/api/xpost/design');
export const history = (days = 30) => get(`/api/xpost/history?days=${days}`);
export const markPosted = (id, postUrl) => call('POST', `/api/xpost/drafts/${encodeURIComponent(id)}/posted`, postUrl ? { postUrl } : {});
export const setNoteUrl = (articleId, noteUrl) => call('POST', `/api/xpost/notes/${encodeURIComponent(articleId)}/url`, { noteUrl });
