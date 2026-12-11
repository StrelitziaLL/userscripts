import test from 'node:test';
import assert from 'node:assert/strict';
import { pps } from './load.mjs';
import { fakeStore, work } from './fakes.mjs';
const { createCountCache } = pps;

function setup(opts = {}) {
  const store = fakeStore();
  let t = 1000;
  const now = () => t;
  const make = () => createCountCache({ store, now, ...opts });
  return { store, make, tick: (ms) => { t += ms; } };
}

test('set then get returns the work', () => {
  const { make } = setup();
  const c = make();
  c.set(work(5, { bookmarkCount: 42 }));
  assert.deepEqual(c.get('5'), work(5, { bookmarkCount: 42 }));
  assert.equal(c.get('6'), undefined);
});
test('entries older than maxAgeMs are ignored', () => {
  const { make, tick } = setup({ maxAgeMs: 100 });
  const c = make();
  c.set(work(1));
  tick(101);
  assert.equal(c.get('1'), undefined);
});
test('flush persists so a new cache sees the works', () => {
  const { make } = setup();
  const a = make();
  a.set(work(1)); a.set(work(2));
  a.flush();
  const b = make();
  assert.deepEqual(b.get('2'), work(2));
});
test('nothing is written to the store before flush', () => {
  const { make, store } = setup();
  const c = make();
  c.set(work(1));
  assert.equal(store.keys().length, 0);
  c.flush();
  assert.ok(store.keys().length > 0);
});
test('flush trims below maxEntries, dropping the oldest fetched', () => {
  const { make, tick } = setup({ maxEntries: 4 });
  const c = make();
  for (const id of [1, 2, 3, 4, 5]) { c.set(work(id)); tick(1); }
  c.flush();
  const d = make();
  for (const id of ['1', '2']) assert.equal(d.get(id), undefined, id);
  for (const id of ['3', '4', '5']) assert.ok(d.get(id), id);
});
test('clear empties the cache and the store', () => {
  const { make, store } = setup();
  const c = make();
  c.set(work(1)); c.flush();
  store.set('auto', true);
  c.clear();
  assert.equal(c.get('1'), undefined);
  assert.equal(make().get('1'), undefined);
  assert.equal(store.get('auto'), true, 'other settings untouched');
});
test('entries last a week by default', () => {
  const { make, tick } = setup();
  const c = make();
  c.set(work(1));
  tick(6.9 * 86400e3);
  assert.ok(c.get('1'));
  tick(0.2 * 86400e3);
  assert.equal(c.get('1'), undefined);
});
test('an expired row is deleted from storage when read', () => {
  const { store, make, tick } = setup({ maxAgeMs: 100 });
  const c = make();
  c.set(work(1)); c.flush();
  tick(101);
  assert.equal(c.get(1), undefined);
  assert.equal(store.get('c:1'), undefined);
});
test('default cap keeps storage to about 15,000 works', () => {
  const { store, make, tick } = setup();
  const c = make();
  for (let i = 0; i < 15001; i++) { c.set(work(i)); tick(1); }
  c.flush();
  const n = store.keys().filter((k) => k.startsWith('c:')).length;
  assert.ok(n <= 15000 && n >= 13000, String(n));
});
test('trimming drops to 90% so it does not run on every flush', () => {
  const { store, make, tick } = setup({ maxEntries: 10 });
  const c = make();
  for (let i = 0; i < 11; i++) { c.set(work(i)); tick(1); }
  c.flush();
  assert.equal(store.keys().filter((k) => k.startsWith('c:')).length, 9);
  assert.equal(store.get('c:0'), undefined);
  assert.notEqual(store.get('c:10'), undefined);
});
