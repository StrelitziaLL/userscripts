import test from 'node:test';
import assert from 'node:assert/strict';
import { pps } from './load.mjs';
import { fakeStore, work } from './fakes.mjs';
const { createScan, isHidden, rank, createCountCache, RateLimitError } = pps;

const prefs = (o = {}) => ({ mode: 'all', hideAI: false, maxXRestrict: 2, mutedTags: new Set(), mutedUsers: new Set(), ...o });

test('isHidden rules', () => {
  const p = prefs();
  assert.equal(isHidden(work(1), p), false);
  assert.equal(isHidden(work(1, { xRestrict: 1 }), prefs({ mode: 'safe' })), true);
  assert.equal(isHidden(work(1), prefs({ mode: 'r18' })), true);
  assert.equal(isHidden(work(1, { xRestrict: 2 }), prefs({ mode: 'r18' })), false);
  assert.equal(isHidden(work(1, { xRestrict: 1 }), prefs({ maxXRestrict: 0 })), true);
  assert.equal(isHidden(work(1, { xRestrict: 1 }), prefs({ maxXRestrict: 1 })), false);
  assert.equal(isHidden(work(1, { xRestrict: 2 }), prefs({ maxXRestrict: 1 })), true);
  assert.equal(isHidden(work(1, { aiType: 2 }), prefs({ hideAI: true })), true);
  assert.equal(isHidden(work(1, { aiType: 1 }), prefs({ hideAI: true })), false);
  assert.equal(isHidden(work(1, { userId: '9' }), prefs({ mutedUsers: new Set(['9']) })), true);
  assert.equal(isHidden(work(1, { tags: ['a', 'b'] }), prefs({ mutedTags: new Set(['b']) })), true);
});
test('rank: most bookmarks first, newest first on ties', () => {
  const r = rank([
    work(1, { bookmarkCount: 5 }), work(2, { bookmarkCount: 50 }),
    work(3, { bookmarkCount: 5, createDate: '2026-02-01T00:00:00+00:00' }),
  ]);
  assert.deepEqual(r.map((w) => w.id), ['2', '3', '1']);
});

async function* gen(ids) { for (const id of ids) yield { id: String(id) }; }
function fakePacer() {
  return { taken: 0, limited: 0, released: 0, async acquireLease() { return () => { this.released++; }; },
    async take() { this.taken++; }, reportRateLimited() { this.limited++; return true; }, reportOk() {}, state: () => ({ queued: false, coolingUntil: 0 }) };
}
function fakeApi(map) {
  const calls = [];
  return { calls, async illust(id) { calls.push(id); const v = map[id]; if (v instanceof Error) { delete map[id]; throw v; } return v === undefined ? work(id, { bookmarkCount: Number(id) }) : v; } };
}
function newCache() { return createCountCache({ store: fakeStore() }); }

test('scan: cache hits skip the network, deleted works are skipped, result is ranked', async () => {
  const cache = newCache(); cache.set(work(2, { bookmarkCount: 999 }));
  const api = fakeApi({ 4: null });
  const s = createScan({ candidates: gen([1, 2, 3, 4, 5]), api, cache, pacer: fakePacer(), prefs: prefs(), limit: 100, onUpdate() {} });
  await s.done;
  assert.deepEqual(api.calls.sort(), ['1', '3', '4', '5']);
  assert.deepEqual(s.state().ranked.map((w) => w.id), ['2', '5', '3', '1']);
  assert.equal(s.state().scanned, 5);
  assert.equal(s.state().exhausted, true);
  assert.equal(s.state().status, 'done');
  assert.equal(cache.get('3').bookmarkCount, 3, 'looked-up works are cached');
});
test('scan: a rate limit cools down and the work is retried', async () => {
  const pacer = fakePacer();
  const api = fakeApi({ 1: new RateLimitError('429') });
  const seen = [];
  const s = createScan({ candidates: gen([1]), api, cache: newCache(), pacer, prefs: prefs(), limit: 10, onUpdate: (st) => seen.push(st.status) });
  await s.done;
  assert.equal(pacer.limited, 1);
  assert.deepEqual(s.state().ranked.map((w) => w.id), ['1']);
});
test('scan: other errors skip the work without stopping the scan', async () => {
  const api = fakeApi({ 1: new Error('boom'), });
  api.illust = async (id) => { api.calls.push(id); if (id === '1') throw new Error('boom'); return work(id); };
  const s = createScan({ candidates: gen([1, 2]), api, cache: newCache(), pacer: fakePacer(), prefs: prefs(), limit: 10, onUpdate() {} });
  await s.done;
  assert.deepEqual(s.state().ranked.map((w) => w.id), ['2']);
  assert.equal(s.state().scanned, 2);
});
test('scan: stop() halts requests and updates', async () => {
  let release;
  const gate = new Promise((r) => { release = r; });
  const calls = [];
  const api = { async illust(id) { calls.push(id); if (calls.length >= 2) await gate; return work(id); } };
  let updates = 0;
  const s = createScan({ candidates: gen([1, 2, 3, 4, 5, 6]), api, cache: newCache(), pacer: fakePacer(), prefs: prefs(), limit: 100, concurrency: 1, onUpdate() { updates++; } });
  while (calls.length < 2) await new Promise((r) => setImmediate(r));
  s.stop();
  const before = updates;
  release();
  await s.done;
  await new Promise((r) => setTimeout(r, 300));
  assert.equal(calls.length, 2);
  assert.equal(updates, before);
  assert.equal(s.state().status, 'stopped');
});
test('scan: stops at the limit, extend() continues', async () => {
  const api = fakeApi({});
  const s = createScan({ candidates: gen([1, 2, 3, 4, 5, 6]), api, cache: newCache(), pacer: fakePacer(), prefs: prefs(), limit: 3, onUpdate() {} });
  await s.done;
  assert.equal(s.state().scanned, 3);
  assert.equal(s.state().status, 'paused');
  s.extend(2);
  await s.done;
  assert.equal(s.state().scanned, 5);
  assert.equal(s.state().limit, 5);
});
test('scan: hidden works are cached but not ranked', async () => {
  const cache = newCache();
  const api = fakeApi({ 2: work(2, { xRestrict: 1 }) });
  const s = createScan({ candidates: gen([1, 2]), api, cache, pacer: fakePacer(), prefs: prefs({ mode: 'safe' }), limit: 10, onUpdate() {} });
  await s.done;
  assert.deepEqual(s.state().ranked.map((w) => w.id), ['1']);
  assert.ok(cache.get('2'));
});
test('scan: onUpdate is throttled', async () => {
  let n = 0;
  const s = createScan({ candidates: gen(Array.from({ length: 200 }, (_, i) => i + 1)), api: fakeApi({}), cache: newCache(), pacer: fakePacer(), prefs: prefs(), limit: 1000, onUpdate() { n++; } });
  await s.done;
  assert.ok(n <= 3, `onUpdate called ${n} times`);
  assert.ok(n >= 1);
});
test('scan: stop() while queued behind another tab makes no requests', async () => {
  let cancelled;
  const pacer = { ...fakePacer(), async acquireLease({ isCancelled }) { while (!isCancelled()) await new Promise((r) => setImmediate(r)); return null; } };
  const api = fakeApi({});
  const s = createScan({ candidates: gen([1]), api, cache: newCache(), pacer, prefs: prefs(), limit: 10, onUpdate() {} });
  await new Promise((r) => setImmediate(r));
  s.stop();
  await s.done;
  assert.equal(api.calls.length, 0);
});
test('scan: onUpdate is never called before createScan returns', async () => {
  let s = null;
  let early = false;
  s = createScan({ candidates: gen([1]), api: fakeApi({}), cache: newCache(), pacer: fakePacer(), prefs: prefs(), limit: 10, onUpdate() { if (!s) early = true; } });
  await s.done;
  assert.equal(early, false);
});
test('pacedSearch waits its turn and retries after a rate limit', async () => {
  const { pacedSearch } = pps;
  const pacer = fakePacer();
  let calls = 0;
  const api = { async search(q) { calls++; if (calls === 1) throw new RateLimitError('429'); return { total: 1, works: [], popular: [], q }; } };
  const r = await pacedSearch(api, pacer)({ word: 'x' });
  assert.equal(r.q.word, 'x');
  assert.equal(pacer.taken, 2);
  assert.equal(pacer.limited, 1);
});
test('scan: a candidate source that fails ends the scan instead of hanging', async () => {
  async function* broken() { yield { id: '1' }; throw new Error('search failed'); }
  const s = createScan({ candidates: broken(), api: fakeApi({}), cache: newCache(), pacer: fakePacer(), prefs: prefs(), limit: 10, onUpdate() {} });
  await s.done;
  assert.deepEqual(s.state().ranked.map((w) => w.id), ['1']);
  assert.equal(s.state().exhausted, true);
});
test('scan: state reports when a cool-down ends', async () => {
  const pacer = { ...fakePacer(), state: () => ({ queued: false, coolingUntil: Date.now() + 120000 }) };
  const s = createScan({ candidates: gen([]), api: fakeApi({}), cache: newCache(), pacer, prefs: prefs(), limit: 10, onUpdate() {} });
  assert.ok(s.state().coolingUntil > Date.now());
  s.stop();
});

test('scan: shows "queued" while another tab holds the lock, and releases its own lock when done', async () => {
  let queued = false; let let_go;
  const gate = new Promise((r) => { let_go = r; });
  const base = fakePacer();
  const pacer = { ...base, state: () => ({ queued, coolingUntil: 0 }),
    async acquireLease({ onQueued }) { queued = true; onQueued(); await gate; queued = false; return () => { base.released++; }; } };
  const seen = [];
  const s = createScan({ candidates: gen([1]), api: fakeApi({}), cache: newCache(), pacer, prefs: prefs(), limit: 10, onUpdate: (st) => seen.push(st.status) });
  await new Promise((r) => setImmediate(r));
  assert.ok(seen.includes('queued'), `statuses: ${seen}`);
  let_go();
  await s.done;
  assert.equal(s.state().status, 'done');
  assert.equal(base.released, 1);
});
test('scan: after Stop, extend() resumes the scan', async () => {
  let release; const gate = new Promise((r) => { release = r; });
  const calls = [];
  const api = { async illust(id) { calls.push(id); if (calls.length === 2) await gate; return work(id); } };
  const s = createScan({ candidates: gen([1, 2, 3, 4]), api, cache: newCache(), pacer: fakePacer(), prefs: prefs(), limit: 100, concurrency: 1, onUpdate() {} });
  while (calls.length < 2) await new Promise((r) => setImmediate(r));
  s.stop();
  release();
  await s.done;
  assert.equal(s.state().status, 'stopped');
  s.extend(10);
  await s.done;
  assert.equal(s.state().status, 'done');
  assert.deepEqual(s.state().ranked.map((w) => w.id).sort(), ['1', '2', '3', '4'], 'the work cut off by Stop is checked on resume');
});
test('scan: three cool-downs in a row stop the scan as blocked; extend() tries again', async () => {
  let fail = true;
  const api = { calls: 0, async illust(id) { this.calls++; if (fail) throw new RateLimitError('429'); return work(id); } };
  const s = createScan({ candidates: gen([1, 2]), api, cache: newCache(), pacer: fakePacer(), prefs: prefs(), limit: 10, concurrency: 1, onUpdate() {} });
  await s.done;
  assert.equal(s.state().status, 'blocked');
  assert.equal(api.calls, 3);
  fail = false;
  s.extend(0);
  await s.done;
  assert.equal(s.state().status, 'done');
  assert.equal(s.state().ranked.length, 2);
});
test('scan: a work that keeps being refused is skipped after 3 tries', async () => {
  const pacer = { ...fakePacer(), reportRateLimited() { this.limited++; return false; } };
  const api = { async illust(id) { if (id === '1') throw new RateLimitError('403'); return work(id); } };
  const s = createScan({ candidates: gen([1, 2]), api, cache: newCache(), pacer, prefs: prefs(), limit: 10, concurrency: 1, onUpdate() {} });
  await s.done;
  assert.equal(pacer.limited, 3);
  assert.deepEqual(s.state().ranked.map((w) => w.id), ['2']);
  assert.equal(s.state().scanned, 2);
});
