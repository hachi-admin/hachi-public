/* ═══════════════════════════════════════════════════════════
   api-client.js — the only file in the knowledge browser that talks to the backend.

   Read only: the four GET routes of hachi-core /api/knowledge/* (projects/knw1/SPEC-THIN-BUILD.md,
   section 5). Nothing here writes; add, block and merge are Tandem question cards (KNW1 D3).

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

/* ── one GET ── */
export async function get(path) {
  const res = await env.fetch(`${base}${path}`, { method: 'GET', headers: jwt() ? { Authorization: `Bearer ${jwt()}` } : {} });
  if (res.status === 401) { login(); throw new Error('ログインが必要です'); }
  if (res.status === 403) throw new Error('権限がありません');
  const data = await res.json().catch(() => ({}));
  if (res.status === 429) throw new Error('今日の検索の上限に達しました。明日また使えます');
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
  return data;
}

const qs = (o) => new URLSearchParams(Object.entries(o).filter(([, v]) => v !== undefined && v !== null && v !== '')).toString();

export const search = ({ q, kind, days = 30, limit = 20 }) => get(`/api/knowledge/search?${qs({ q, kind, days, limit })}`);
export const node = (id) => get(`/api/knowledge/nodes/${encodeURIComponent(id)}`);
export const graph = (id, hops = 1) => get(`/api/knowledge/graph/${encodeURIComponent(id)}?hops=${hops === 2 ? 2 : 1}`);
export const stats = () => get('/api/knowledge/stats');
