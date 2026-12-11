import test from 'node:test';
import assert from 'node:assert/strict';
import { pps } from './load.mjs';
import { fakeStore, fakeLocks } from './fakes.mjs';
const { createPacer } = pps;

function clock() {
  let t = 0;
  return { now: () => t, sleep: async (ms) => { t += ms; await new Promise((r) => setImmediate(r)); }, advance: (ms) => { t += ms; } };
}
const tick = () => new Promise((r) => setImmediate(r));
function make(o = {}) {
  const store = o.store || fakeStore(); const c = o.c || clock(); const locks = o.locks || fakeLocks();
  return { store, c, locks, p: createPacer({ store, now: c.now, sleep: c.sleep, locks, ...o.opts }) };
}

test('one scan holds the lock; a second waits, is told it is queued, and gets it on release', async () => {
  const locks = fakeLocks(); const store = fakeStore(); const c = clock();
  const a = make({ store, c, locks }).p, b = make({ store, c, locks }).p;
  const releaseA = await a.acquireLease({});
  assert.equal(typeof releaseA, 'function');
  let queuedCalls = 0; let releaseB = null;
  b.acquireLease({ onQueued: () => queuedCalls++ }).then((r) => { releaseB = r; });
  await tick();
  assert.equal(queuedCalls, 1);
  assert.equal(b.state().queued, true);
  assert.equal(releaseB, null);
  releaseA();
  for (let i = 0; i < 5 && !releaseB; i++) await tick();
  assert.equal(typeof releaseB, 'function');
  assert.equal(b.state().queued, false);
});
test('an old scan releasing its lease does not free a newer scan in the same tab', async () => {
  const locks = fakeLocks(); const { p } = make({ locks });
  const releaseOld = await p.acquireLease({});
  let releaseNew = null;
  p.acquireLease({}).then((r) => { releaseNew = r; });
  releaseOld();
  for (let i = 0; i < 5 && !releaseNew; i++) await tick();
  assert.ok(releaseNew);
  releaseOld();
  assert.equal(locks.held, true, 'a second release of the old handle changes nothing');
});
test('acquireLease gives up when cancelled while queued', async () => {
  const locks = fakeLocks(); const store = fakeStore(); const c = clock();
  const a = make({ store, c, locks }).p, b = make({ store, c, locks }).p;
  await a.acquireLease({});
  let cancel = false;
  const got = b.acquireLease({ isCancelled: () => cancel });
  await tick();
  cancel = true;
  assert.equal(await got, null);
  assert.equal(b.state().queued, false);
});
test('take() paces to the rate (1 per second by default)', async () => {
  const { p, c } = make();
  const start = c.now();
  await Promise.all(Array.from({ length: 5 }, () => p.take()));
  assert.ok(c.now() - start >= 4000, `took ${c.now() - start}ms`);
});
test('take() never exceeds the shared 10-minute window cap', async () => {
  const { p, c, store } = make({ opts: { ratePerSec: 1000, maxRate: 1000, windowMax: 5, windowMs: 600000 } });
  for (let i = 0; i < 5; i++) await p.take();
  assert.ok(c.now() < 1000);
  await p.take();
  assert.ok(c.now() >= 540000, `6th lookup waited for the window (${c.now()}ms)`);
  const other = createPacer({ store, now: c.now, sleep: c.sleep, locks: fakeLocks(), ratePerSec: 1000, maxRate: 1000, windowMax: 5 });
  assert.ok(other.windowCount() >= 1, 'the window is shared through storage');
});
test('rate limits: 10-minute cool-down doubling to 40, one count per burst, shared', () => {
  const { p, c, store } = make();
  const hit = () => { c.advance(Math.max(0, store.get('coolUntil', 0) - c.now())); return p.reportRateLimited(); };
  assert.equal(hit(), true);
  assert.equal(store.get('coolUntil') - c.now(), 600000);
  assert.equal(p.reportRateLimited(), false, 'same burst');
  hit();
  assert.equal(store.get('coolUntil') - c.now(), 1200000);
  for (let i = 0; i < 5; i++) hit();
  assert.equal(store.get('coolUntil') - c.now(), 2400000);
  p.reportOk();
  hit();
  assert.equal(store.get('coolUntil') - c.now(), 600000);
  const other = createPacer({ store, now: c.now, sleep: c.sleep, locks: fakeLocks() });
  assert.equal(other.state().coolingUntil, store.get('coolUntil'));
});
test('take() waits out a cool-down', async () => {
  const { p, c } = make();
  p.reportRateLimited();
  await p.take();
  assert.ok(c.now() >= 600000);
});
test('rate: starts at 1/s, halves on a limit (floor 0.25), recovers slowly, never above 1/s', () => {
  const { p, c, store } = make();
  const hit = () => { c.advance(Math.max(0, store.get('coolUntil', 0) - c.now())); p.reportRateLimited(); };
  assert.equal(p.rate(), 1);
  hit();
  assert.equal(p.rate(), 0.5);
  hit(); hit(); hit();
  assert.equal(p.rate(), 0.25);
  for (let i = 0; i < 199; i++) p.reportOk();
  assert.equal(p.rate(), 0.25);
  p.reportOk();
  assert.equal(p.rate(), 0.5);
  for (let i = 0; i < 200 * 10; i++) p.reportOk();
  assert.equal(p.rate(), 1);
});
