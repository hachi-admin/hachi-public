import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const exportSource = fs.readFileSync(path.join(ROOT, 'vocab/export.js'), 'utf8');

function loadVocabExport(extraGlobals = {}) {
  const defaults = {
    window: {},
    document: undefined,
    localStorage: undefined,
    URL,
    Blob,
    setTimeout: (fn) => { fn(); return 0; },
  };
  const merged = { ...defaults, ...extraGlobals };
  const keys = Object.keys(merged);
  const values = keys.map((k) => merged[k]);
  const runner = new Function(...keys, `${exportSource}\nreturn VocabExport;`);
  return runner(...values);
}

function createMemoryStorage(initial = {}) {
  const map = new Map(Object.entries(initial));
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => { map.set(k, String(v)); },
    removeItem: (k) => { map.delete(k); },
    dump: () => Object.fromEntries(map.entries()),
  };
}

function createMockDocument(elements = {}) {
  const appended = [];
  const removed = [];
  const clicks = [];
  const body = {
    appendChild(node) {
      node.parentNode = body;
      appended.push(node);
    },
    removeChild(node) {
      removed.push(node);
      node.parentNode = null;
    },
  };
  return {
    body,
    appended,
    removed,
    clicks,
    getElementById: (id) => elements[id] || null,
    createElement(tag) {
      const node = {
        tagName: tag.toUpperCase(),
        style: {},
        href: '',
        download: '',
        parentNode: null,
        click() { clicks.push({ href: node.href, download: node.download }); },
      };
      return node;
    },
  };
}

/* ── 1. vocab/export.js unit tests ────────────────────────── */

test('readSrs reads sb-srs-v1 entries and preserves SM-2 fields', () => {
  const VocabExport = loadVocabExport();
  const sample = {
    'Capital Markets': { ease: 2.5, interval: 3, reps: 2, lapses: 0, due: 1798000000000 },
    'Value at Risk': { ease: 2.35, interval: 1, reps: 1, lapses: 1, due: 1798100000000 },
  };
  const storage = createMemoryStorage({ 'sb-srs-v1': JSON.stringify(sample) });
  const res = VocabExport.readSrs(storage);
  assert.equal(res.ok, true);
  assert.equal(res.empty, false);
  assert.equal(res.count, 2);
  assert.deepEqual(res.srs, sample);
});

test('readSrs handles missing, empty, malformed, and non-object values safely', () => {
  const VocabExport = loadVocabExport();

  const missing = VocabExport.readSrs(createMemoryStorage());
  assert.equal(missing.ok, true);
  assert.equal(missing.empty, true);
  assert.equal(missing.count, 0);

  const emptyObj = VocabExport.readSrs(createMemoryStorage({ 'sb-srs-v1': '{}' }));
  assert.equal(emptyObj.ok, true);
  assert.equal(emptyObj.empty, true);
  assert.equal(emptyObj.count, 0);

  for (const bad of ['{broken', '[]', '"text"', '123', 'null']) {
    const res = VocabExport.readSrs(createMemoryStorage({ 'sb-srs-v1': bad }));
    assert.equal(res.ok, false, `expected invalid_json for ${bad}`);
    assert.equal(res.count, 0);
  }
});

test('readSrs ignores non-object entries and prototype keys', () => {
  const VocabExport = loadVocabExport();
  const raw = '{"Capital Markets":{"ease":2.5,"interval":1,"reps":1,"lapses":0,"due":100},"bad":"x","arr":[],"__proto__":{"polluted":true}}';
  const res = VocabExport.readSrs(createMemoryStorage({ 'sb-srs-v1': raw }));
  assert.equal(res.ok, true);
  assert.equal(res.count, 1);
  assert.deepEqual(Object.keys(res.srs), ['Capital Markets']);
  assert.equal(({}).polluted, undefined);
});

test('downloadSrs writes a JSON file matching sb-srs-v1 without mutating localStorage', () => {
  const sample = {
    'Capital Markets': { ease: 2.5, interval: 1, reps: 1, lapses: 0, due: 1798000000000 },
  };
  const storage = createMemoryStorage({ 'sb-srs-v1': JSON.stringify(sample) });
  const doc = createMockDocument();
  const createdBlobs = [];
  const revokedUrls = [];
  class MockBlob {
    constructor(parts, opts) {
      this.parts = parts;
      this.type = opts?.type;
      createdBlobs.push(this);
    }
  }
  const mockURL = {
    createObjectURL: () => 'blob:mock-url-1',
    revokeObjectURL: (u) => { revokedUrls.push(u); },
  };

  const VocabExport = loadVocabExport();
  const result = VocabExport.downloadSrs({
    storage,
    document: doc,
    URL: mockURL,
    Blob: MockBlob,
    now: new Date(2026, 11, 29),
  });

  assert.equal(result.exported, true);
  assert.equal(result.count, 1);
  assert.equal(result.filename, 'hachi-vocab-progress-2026-12-29.json');
  assert.deepEqual(JSON.parse(createdBlobs[0].parts[0]), sample);
  assert.equal(createdBlobs[0].type, 'application/json');
  assert.equal(doc.clicks.length, 1);
  assert.equal(doc.clicks[0].href, 'blob:mock-url-1');
  assert.equal(doc.clicks[0].download, 'hachi-vocab-progress-2026-12-29.json');
  assert.deepEqual(revokedUrls, ['blob:mock-url-1']);
  // Read-only: original browser record remains untouched.
  assert.deepEqual(JSON.parse(storage.getItem('sb-srs-v1')), sample);
});

test('downloadSrs refuses to export when empty or malformed', () => {
  const VocabExport = loadVocabExport();
  const doc = createMockDocument();
  assert.equal(VocabExport.downloadSrs({ storage: createMemoryStorage(), document: doc }).exported, false);
  assert.equal(VocabExport.downloadSrs({ storage: createMemoryStorage({ 'sb-srs-v1': '{bad' }), document: doc }).exported, false);
  assert.equal(doc.clicks.length, 0);
});

test('mountExportUI reflects record count, enables/disables button, and writes feedback on click', () => {
  const VocabExport = loadVocabExport();
  const makeUi = () => {
    const listeners = {};
    return {
      'export-status': { textContent: '' },
      'export-feedback': { textContent: '' },
      'export-btn': {
        disabled: true,
        addEventListener(ev, fn) { listeners[ev] = fn; },
        trigger(ev) { listeners[ev]?.(); },
      },
    };
  };

  // Empty state: disabled button
  const uiEmpty = makeUi();
  VocabExport.mountExportUI({ document: createMockDocument(uiEmpty), storage: createMemoryStorage() });
  assert.equal(uiEmpty['export-btn'].disabled, true);
  assert.match(uiEmpty['export-status'].textContent, /記録がありません/);

  // Non-empty state: enabled button + click exports and shows feedback
  const uiFull = makeUi();
  const docFull = createMockDocument(uiFull);
  const storageFull = createMemoryStorage({
    'sb-srs-v1': JSON.stringify({
      Alpha: { ease: 2.5, interval: 1, reps: 1, lapses: 0, due: 1 },
      Beta: { ease: 2.5, interval: 3, reps: 2, lapses: 0, due: 2 },
    }),
  });
  const mockURL = { createObjectURL: () => 'blob:ok', revokeObjectURL: () => {} };
  VocabExport.mountExportUI({
    document: docFull,
    storage: storageFull,
    URL: mockURL,
    Blob,
    now: new Date(2026, 11, 29),
  });
  assert.equal(uiFull['export-btn'].disabled, false);
  assert.match(uiFull['export-status'].textContent, /2 語分/);
  uiFull['export-btn'].trigger('click');
  assert.equal(docFull.clicks.length, 1);
  assert.match(uiFull['export-feedback'].textContent, /2 語分の記録を hachi-vocab-progress-2026-12-29\.json/);
});

/* ── 2. Migration pages and removed links ─────────────────── */

test('root index.html removes quiz/ and vocab/ cards while keeping remaining apps', () => {
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  assert.equal(html.includes('href="quiz/"'), false);
  assert.equal(html.includes('href="vocab/"'), false);
  for (const kept of ['href="studio/"', 'href="ops/"', 'href="dash/"']) {
    assert.equal(html.includes(kept), true, `missing ${kept}`);
  }
});

test('root index.html points to Hachi Studio (studio/) and legacy sites/ folder is removed', () => {
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  assert.equal(html.includes('href="studio/"'), true, 'missing href="studio/"');
  assert.equal(html.includes('Hachi Studio'), true, 'missing Hachi Studio title');
  assert.equal(html.includes('GitHub Pages'), true, 'missing GitHub Pages description');
  assert.equal(html.includes('href="sites/"'), false, 'legacy href="sites/" must be removed');
  assert.equal(html.includes('Hachi Sites'), false, 'legacy Hachi Sites title must be removed');
  assert.equal(/netlify/i.test(html), false, 'Netlify wording must be removed from index.html');
  assert.equal(fs.existsSync(path.join(ROOT, 'sites')), false, 'legacy sites/ folder must be removed');
});

test('legacy quiz/ and vocab/ pages redirect to hachi-org.github.io/study/ without old login scripts', () => {
  const studyUrl = 'https://hachi-org.github.io/study/';
  const pages = [
    'quiz/index.html',
    'quiz/requests.html',
    'vocab/index.html',
    'vocab/flashcards.html',
  ];
  for (const rel of pages) {
    const html = fs.readFileSync(path.join(ROOT, rel), 'utf8');
    assert.equal(html.includes(studyUrl), true, `${rel} must link to ${studyUrl}`);
    for (const forbidden of ['/auth/quiz-login', 'app.js', 'dict.js', 'flashcards.js', 'requests.js']) {
      assert.equal(html.includes(forbidden), false, `${rel} must not load or reference ${forbidden}`);
    }
  }
  for (const rel of ['vocab/index.html', 'vocab/flashcards.html']) {
    const html = fs.readFileSync(path.join(ROOT, rel), 'utf8');
    assert.equal(html.includes('src="export.js"'), true, `${rel} must load export.js`);
    assert.equal(html.includes('id="export-btn"'), true, `${rel} must render #export-btn`);
    assert.equal(html.includes('記録を書き出す'), true, `${rel} must label the export button`);
  }
});

test('dash/ removes wiki quiz/vocab prompt buttons and handlers', () => {
  const html = fs.readFileSync(path.join(ROOT, 'dash/index.html'), 'utf8');
  const appJs = fs.readFileSync(path.join(ROOT, 'dash/app.js'), 'utf8');
  for (const removed of ['wiki-fab', 'wiki-select-bar', 'showWikiMultiPrompt', 'クイズプロンプト', '単語プロンプト']) {
    assert.equal(html.includes(removed), false, `dash/index.html must not contain ${removed}`);
  }
  for (const removed of ['showWikiPrompt', 'showWikiMultiPrompt', 'toggleWikiSelect', '_wikiToggleSel']) {
    assert.equal(appJs.includes(removed), false, `dash/app.js must not contain ${removed}`);
  }
  const versions = [...html.matchAll(/\?v=(\d+)/g)].map((m) => Number(m[1]));
  assert.equal(versions.length > 0 && Math.min(...versions) >= 200, true, 'dash/index.html asset version must be bumped');
});
