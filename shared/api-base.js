/* ═══════════════════════════════════════════════════════════
   shared/api-base.js — which backend a page may talk to (SYS1 M5.4a).

   Every page sends the Dash login token (valid 7 days) to its API base, so the base must never
   come from a link alone: `?api=https://evil.example` used to receive the token. Now only the
   hachi-core Cloud Run origin is accepted, plus http://localhost:* and http://127.0.0.1:* while
   the page itself is open on localhost or 127.0.0.1 (local tests, scripts/shots.mjs).
   Origins are compared exactly (new URL(x).origin); a prefix check would let
   https://hachi-core-….run.app.example.com through. A remembered 'nogem-api' value that breaks
   the rule is removed, so a value stored before this rule cannot keep working.

   Classic script (Dash, Ops, Quiz, Vocab load it with <script>); the ES module pages import it
   for its side effect and read globalThis.HachiApiBase. node tests can require() it.
   ═══════════════════════════════════════════════════════════ */

/* global module */
(function (root) {
  const DEFAULT_API = 'https://hachi-core-685554938840.asia-northeast1.run.app';
  const ALLOWED_ORIGINS = Object.freeze([DEFAULT_API]);
  const LOCAL_HOSTS = Object.freeze(['localhost', '127.0.0.1']);
  const STORAGE_KEY = 'nogem-api';

  function _url(value) {
    if (typeof value !== 'string' || !value.trim()) return null;
    try { return new URL(value.trim()); } catch { return null; }
  }

  /** The origin of `value` if a page at `pageHref` may send the token there, else ''. */
  function allowedOrigin(value, pageHref) {
    const u = _url(value);
    if (!u) return '';
    if (ALLOWED_ORIGINS.includes(u.origin)) return u.origin;
    const page = _url(pageHref);
    const localPage = !!page && LOCAL_HOSTS.includes(page.hostname);
    if (localPage && u.protocol === 'http:' && LOCAL_HOSTS.includes(u.hostname)) return u.origin;
    return '';
  }

  function _get(storage) {
    try { return storage ? storage.getItem(STORAGE_KEY) : null; } catch { return null; }
  }
  function _set(storage, v) {
    try { if (storage) storage.setItem(STORAGE_KEY, v); } catch { /* quota / privacy mode */ }
  }
  function _remove(storage) {
    try { if (storage) storage.removeItem(STORAGE_KEY); } catch { /* ignore */ }
  }

  /**
   * ?api= wins and is remembered when allowed; else the remembered value when allowed (a
   * remembered value that is not allowed is removed); else DEFAULT_API.
   * `search` is location.search, `pageHref` is location.href.
   */
  function resolve({ search = '', pageHref = '', storage = null } = {}) {
    const fromUrl = allowedOrigin(new URLSearchParams(search || '').get('api'), pageHref);
    if (fromUrl) {
      _set(storage, fromUrl);
      return fromUrl;
    }
    const stored = _get(storage);
    if (stored) {
      const fromStorage = allowedOrigin(stored, pageHref);
      if (fromStorage) return fromStorage;
      _remove(storage);
    }
    return DEFAULT_API;
  }

  const api = Object.freeze({ DEFAULT_API, STORAGE_KEY, allowedOrigin, resolve });
  root.HachiApiBase = api;
  if (typeof module === 'object' && module && module.exports) module.exports = api;
})(globalThis);
