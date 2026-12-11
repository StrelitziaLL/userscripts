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
test('flush trims to maxEntries, dropping the oldest fetched', () => {
  const { make, tick } = setup({ maxEntries: 3 });
  const c = make();
  for (const id of [1, 2, 3, 4]) { c.set(work(id)); tick(1); }
  c.flush();
  const d = make();
  assert.equal(d.get('1'), undefined);
  for (const id of ['2', '3', '4']) assert.ok(d.get(id), id);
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
