import test from 'node:test';
import assert from 'node:assert/strict';
import { pps } from './load.mjs';
const { viewSignature } = pps;
const w = (id, bm) => ({ id: String(id), bookmarkCount: bm });
const view = (ranked, extra = {}) => ({
  st: { ranked, scanned: ranked.length, limit: 600, exhausted: false, status: 'scanning', coolingUntil: 0, ...extra },
  route: { kind: 'tag' }, page: 1,
});
const many = (n, start = 1) => Array.from({ length: n }, (_, i) => w(start + i, 100000 - start - i));

test('the grid is kept while works land below the visible page', () => {
  const a = viewSignature(view(many(60)));
  const b = viewSignature(view([...many(60), w(999, 1)], { scanned: 200 }));
  assert.equal(a.grid, b.grid);
  assert.equal(a.buttons, b.buttons);
});
test('the grid changes when a work moves into the visible page', () => {
  const a = viewSignature(view(many(60)));
  const b = viewSignature(view([w(999, 999999), ...many(59)]));
  assert.notEqual(a.grid, b.grid);
});
test('the grid changes with the page number', () => {
  const r = many(130);
  assert.notEqual(viewSignature({ ...view(r), page: 1 }).grid, viewSignature({ ...view(r), page: 2 }).grid);
});
test('buttons change when the scan stops, but not while counts tick', () => {
  const a = viewSignature(view(many(10)));
  assert.equal(a.buttons, viewSignature(view(many(10), { scanned: 50 })).buttons);
  assert.notEqual(a.buttons, viewSignature(view(many(10), { status: 'stopped' })).buttons);
});
test('the pager changes when a new page of results appears', () => {
  assert.notEqual(viewSignature(view(many(60))).pager, viewSignature(view(many(61))).pager);
});

// A tiny stand-in for the DOM: enough for render() to build and replace its parts.
const asNode = (k) => (k && typeof k === 'object' && Array.isArray(k.kids) ? k : String(k));
function fakeDocument() {
  const node = (tag) => ({
    tag, kids: [], attrs: {}, className: '',
    setAttribute(k, v) { this.attrs[k] = v; },
    addEventListener() {},
    // Like the real DOM: anything that isn't a node becomes text.
    append(...k) { this.kids.push(...k.map(asNode)); },
    replaceChildren(...k) { this.kids = k.map(asNode); },
  });
  return { createElement: node };
}
const text = (n) => (typeof n === 'string' ? n : n.kids.map(text).join(''));

test('a finished scan shows no stray text where the Stop button was', () => {
  globalThis.document = fakeDocument();
  try {
    const root = document.createElement('div');
    const v = { ...view(many(70), { status: 'done', exhausted: true }), onPage() {}, onMore() {}, onStop() {}, onOriginal() {} };
    pps.render(root, v);
    assert.ok(!text(root).includes('null'), text(root));
    assert.ok(!text(root).includes('undefined'), text(root));
    assert.ok(!text(root).includes('[object'), text(root));
  } finally { delete globalThis.document; }
});
