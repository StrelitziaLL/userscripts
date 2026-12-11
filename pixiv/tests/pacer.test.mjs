import test from 'node:test';
import assert from 'node:assert/strict';
import { pps } from './load.mjs';
import { fakeStore } from './fakes.mjs';
const { createPacer } = pps;

function clock() {
  let t = 0;
  return { now: () => t, sleep: async (ms) => { t += ms; await null; }, advance: (ms) => { t += ms; } };
}
const flushMicro = () => new Promise((r) => setImmediate(r));

test('first tab gets the lease, second waits and is queued', async () => {
  const store = fakeStore(); const c = clock();
  let held = true;
  const slowSleep = async (ms) => { c.advance(ms); await flushMicro(); if (!held) return; };
  const a = createPacer({ store, now: c.now, sleep: c.sleep, tabId: 'A' });
  const b = createPacer({ store, now: c.now, sleep: slowSleep, tabId: 'B', leaseMs: 1e12 });
  await a.acquireLease();
  let bGot = false;
  b.acquireLease().then(() => { bGot = true; });
  await flushMicro();
  assert.equal(bGot, false);
  assert.equal(b.state().queued, true);
  a.releaseLease(); held = false;
  for (let i = 0; i < 5 && !bGot; i++) await flushMicro();
  assert.equal(bGot, true);
  assert.equal(b.state().queued, false);
});
test('a stale lease from a closed tab is taken over', async () => {
  const store = fakeStore(); const c = clock();
  const a = createPacer({ store, now: c.now, sleep: c.sleep, tabId: 'A', leaseMs: 10000 });
  await a.acquireLease();
  const b = createPacer({ store, now: c.now, sleep: c.sleep, tabId: 'B', leaseMs: 10000 });
  await b.acquireLease();
  assert.ok(c.now() > 10000, 'B waited for the lease to go stale');
  assert.equal(store.get('scanLease').tabId, 'B');
});
test('take() paces to ratePerSec', async () => {
  const store = fakeStore(); const c = clock();
  const p = createPacer({ store, now: c.now, sleep: c.sleep, tabId: 'A', ratePerSec: 5 });
  await p.acquireLease();
  const start = c.now();
  await Promise.all(Array.from({ length: 20 }, () => p.take()));
  assert.ok(c.now() - start >= 3800, `took ${c.now() - start}ms`);
});
test('rate limits double the shared cool-down up to 10 minutes', () => {
  const store = fakeStore(); const c = clock();
  const p = createPacer({ store, now: c.now, sleep: c.sleep, tabId: 'A' });
  p.reportRateLimited();
  assert.equal(store.get('coolUntil'), 60000);
  p.reportRateLimited();
  assert.equal(store.get('coolUntil'), 120000);
  for (let i = 0; i < 6; i++) p.reportRateLimited();
  assert.equal(store.get('coolUntil'), 600000);
  p.reportOk();
  p.reportRateLimited();
  assert.equal(store.get('coolUntil'), 60000);
});
test('take() waits out a cool-down set by another tab', async () => {
  const store = fakeStore(); const c = clock();
  const other = createPacer({ store, now: c.now, sleep: c.sleep, tabId: 'B' });
  other.reportRateLimited();
  const p = createPacer({ store, now: c.now, sleep: c.sleep, tabId: 'A' });
  assert.equal(p.state().coolingUntil, 60000);
  await p.acquireLease();
  await p.take();
  assert.ok(c.now() >= 60000);
});
test('acquireLease gives up when the caller cancels', async () => {
  const store = fakeStore(); const c = clock();
  store.set('scanLease', { tabId: 'B', heartbeat: 0 });
  const p = createPacer({ store, now: c.now, sleep: async (ms) => { c.advance(ms); await flushMicro(); }, tabId: 'A', leaseMs: 1e12 });
  let cancel = false;
  const done = p.acquireLease(() => cancel);
  await flushMicro();
  cancel = true;
  assert.equal(await done, false);
  assert.equal(store.get('scanLease').tabId, 'B');
});
