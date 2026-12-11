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
test('rate limits double the shared cool-down from 5 up to 30 minutes', () => {
  const store = fakeStore(); const c = clock();
  const p = createPacer({ store, now: c.now, sleep: c.sleep, tabId: 'A' });
  const hit = () => { c.advance(Math.max(0, store.get('coolUntil', 0) - c.now())); p.reportRateLimited(); return store.get('coolUntil') - c.now(); };
  assert.equal(hit(), 300000);
  assert.equal(hit(), 600000);
  for (let i = 0; i < 6; i++) hit();
  assert.equal(hit(), 1800000);
  p.reportOk();
  assert.equal(hit(), 300000);
});
test('take() waits out a cool-down set by another tab', async () => {
  const store = fakeStore(); const c = clock();
  const other = createPacer({ store, now: c.now, sleep: c.sleep, tabId: 'B' });
  other.reportRateLimited();
  const p = createPacer({ store, now: c.now, sleep: c.sleep, tabId: 'A' });
  assert.equal(p.state().coolingUntil, 300000);
  await p.acquireLease();
  await p.take();
  assert.ok(c.now() >= 300000);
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
test('rate halves on a rate limit and creeps back up after successes', () => {
  const store = fakeStore(); const c = clock();
  const p = createPacer({ store, now: c.now, sleep: c.sleep, tabId: 'A', ratePerSec: 3, minRate: 0.5, maxRate: 5 });
  const hit = () => { c.advance(Math.max(0, store.get('coolUntil', 0) - c.now())); p.reportRateLimited(); };
  assert.equal(p.rate(), 3);
  hit();
  assert.equal(p.rate(), 1.5);
  hit(); hit(); hit();
  assert.equal(p.rate(), 0.5);
  for (let i = 0; i < 99; i++) p.reportOk();
  assert.equal(p.rate(), 0.5, 'not yet');
  p.reportOk();
  assert.equal(p.rate(), 0.75);
  const other = createPacer({ store, now: c.now, sleep: c.sleep, tabId: 'B', ratePerSec: 3 });
  assert.equal(other.rate(), 0.75, 'the learned rate is shared across tabs');
});
test('take() spaces requests by the learned rate', async () => {
  const store = fakeStore(); const c = clock();
  const p = createPacer({ store, now: c.now, sleep: c.sleep, tabId: 'A', ratePerSec: 4 });
  p.reportRateLimited();
  store.set('coolUntil', 0);
  await p.acquireLease();
  const start = c.now();
  await Promise.all(Array.from({ length: 5 }, () => p.take()));
  assert.ok(c.now() - start >= 2000, `took ${c.now() - start}ms at 2/s`);
});
test('rate limits reported during a cool-down count once', () => {
  const store = fakeStore(); const c = clock();
  const p = createPacer({ store, now: c.now, sleep: c.sleep, tabId: 'A', ratePerSec: 4 });
  p.reportRateLimited();
  p.reportRateLimited();
  p.reportRateLimited();
  assert.equal(store.get('coolUntil'), 300000);
  assert.equal(p.rate(), 2);
  c.advance(300001);
  p.reportRateLimited();
  assert.equal(store.get('coolUntil'), 300001 + 600000, 'a new limit after the cool-down doubles it');
});
test('defaults: 1 lookup per second, between 0.25 and 2', () => {
  const store = fakeStore(); const c = clock();
  const p = createPacer({ store, now: c.now, sleep: c.sleep, tabId: 'A' });
  assert.equal(p.rate(), 1);
  const hit = () => { c.advance(Math.max(0, store.get('coolUntil', 0) - c.now())); p.reportRateLimited(); };
  for (let i = 0; i < 5; i++) hit();
  assert.equal(p.rate(), 0.25);
  for (let i = 0; i < 100 * 20; i++) p.reportOk();
  assert.equal(p.rate(), 2);
});
