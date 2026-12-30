/* ═══════════════════════════════════════════════════════════
   api-client.js — the only file in Hachi Studio that talks to the backend.

   Screens call these functions and never build a URL, a header or a login redirect themselves,
   so moving the backend to another service later means changing API_BASE and this file only.
   Backend today: hachi-core /api/sites/* (projects/web1/SPEC-THIN-BUILD.md, section 5).

   Login is Dash's: GitHub OAuth, allowlisted users only, token in localStorage 'dash-jwt' on this
   origin (same as sites/sites.js). Responses are the server's JSON as is; errors are Error(message).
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
  onAuth: () => {},
};
let base = DEFAULT_API;

/**
 * Pick the API base (?api= wins and is remembered, then localStorage 'nogem-api', then Cloud Run).
 * `base` forces one; the other options replace the browser globals in tests.
 * `onAuth(kind)` is told 'login' (about to go to GitHub) or 'forbidden' so the screen can say so.
 */
export function configure(opts = {}) {
  for (const k of ['fetch', 'storage', 'location', 'history', 'redirect', 'onAuth']) if (opts[k]) env[k] = opts[k];
  const fromUrl = env.location ? new URLSearchParams(env.location.search).get('api') : null;
  if (fromUrl) env.storage?.setItem('nogem-api', fromUrl);
  base = (opts.base || fromUrl || env.storage?.getItem('nogem-api') || DEFAULT_API).replace(/\/$/, '');
  return base;
}
export const apiBase = () => base;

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

/* ── one request ── */
export async function request(path, { method = 'GET', body, as = 'json', allow409 = false } = {}) {
  const res = await env.fetch(`${base}${path}`, {
    method,
    headers: { ...(jwt() ? { Authorization: `Bearer ${jwt()}` } : {}), ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}) },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  if (res.status === 401) { env.onAuth('login'); login(); throw new Error('ログインが必要です'); }
  if (res.status === 403) { env.onAuth('forbidden'); throw new Error('権限がありません'); }
  if (as !== 'json') {
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return as === 'blob' ? res.blob() : res.text();
  }
  const data = await res.json().catch(() => ({}));
  if (res.status === 409 && allow409) return { error: data.error || 'HTTP 409' };
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
  return data;
}

const id = (x) => encodeURIComponent(x);
const post = (path, body = {}) => request(path, { method: 'POST', body });
const put = (path, body) => request(path, { method: 'PUT', body });
const del = (path) => request(path, { method: 'DELETE' });
const TYPE_KINDS = new Set(['designs', 'blocks']);
const kindOf = (kind) => { if (!TYPE_KINDS.has(kind)) throw new Error(`unknown type kind: ${kind}`); return kind; };

/* ── read ── */
export const overview = () => request('/api/sites/overview');
export const getPage = (pageId) => request(`/api/sites/pages/${id(pageId)}`);
export const pageHtml = (pageId) => request(`/api/sites/pages/${id(pageId)}/html`, { as: 'text' });
export const pageHtmlBlob = (pageId) => request(`/api/sites/pages/${id(pageId)}/html?download=1`, { as: 'blob' });
/** Preview HTML for a design or section type that may not be saved yet. */
export const sample = (body) => request('/api/sites/sample', { method: 'POST', body, as: 'text' });

/* ── write ── */
export const createSite = (body) => post('/api/sites/sites', body);
export const updateSite = (siteId, body) => put(`/api/sites/sites/${id(siteId)}`, body);
export const deleteSite = (siteId) => del(`/api/sites/sites/${id(siteId)}`);

export const createPage = (body) => post('/api/sites/pages', body);
export const updatePage = (pageId, body) => put(`/api/sites/pages/${id(pageId)}`, body);
export const deletePage = (pageId) => del(`/api/sites/pages/${id(pageId)}`);
/** AI first draft; the page goes to review. */
export const generatePage = (pageId) => post(`/api/sites/pages/${id(pageId)}/generate`);
export const setPageStatus = (pageId, action) => post(`/api/sites/pages/${id(pageId)}/status`, { action });

/** kind = 'designs' | 'blocks'. Pass { fromId } to copy a type; built-in types refuse delete (409). */
export const createType = (kind, body) => post(`/api/sites/${kindOf(kind)}`, body);
export const updateType = (kind, typeId, body) => put(`/api/sites/${kindOf(kind)}/${id(typeId)}`, body);
export const deleteType = (kind, typeId) => del(`/api/sites/${kindOf(kind)}/${id(typeId)}`);

export const createRef = (body) => post('/api/sites/refs', body);
export const updateRef = (refId, body) => put(`/api/sites/refs/${id(refId)}`, body);
export const deleteRef = (refId) => del(`/api/sites/refs/${id(refId)}`);

/** GitHub Pages publish. Not connected (or nothing publishable) comes back as { error }, not a throw. */
export const publishSite = (siteId) => request(`/api/sites/sites/${id(siteId)}/publish`, { method: 'POST', body: {}, allow409: true });
