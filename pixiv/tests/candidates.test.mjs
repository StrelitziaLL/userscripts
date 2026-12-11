import test from 'node:test';
import assert from 'node:assert/strict';
import { pps } from './load.mjs';
const { tagCandidates, artistCandidates, TIERS } = pps;

const route = { kind: 'tag', tag: 'x', mode: 'all', type: 'all', sMode: 's_tag', page: 1, extra: {} };
const th = (id) => ({ id: String(id) });
// pages: { word: [[ids of page1], [ids of page2], ...] }
function fakeApi({ total, popular = [], pages }) {
  const calls = [];
  return {
    calls,
    async search({ word, p, sMode, extra }) {
      calls.push({ word, p, sMode, extra });
      const pg = (pages[word] || [])[p - 1] || [];
      return { total: word === 'x' ? total : (pages[word] || []).flat().length, works: pg.map(th), popular: popular.map(th) };
    },
  };
}
// Pulls with next() (as the scanner does) so the generator stays open for later pulls.
async function take(it, n) {
  const out = [];
  while (out.length < n) { const { value, done } = await it.next(); if (done) break; out.push(value.id); }
  return out;
}

test('small tag: every page of the plain search, no tier searches', async () => {
  const p1 = Array.from({ length: 60 }, (_, i) => 1000 - i), p2 = Array.from({ length: 30 }, (_, i) => 900 - i);
  const api = fakeApi({ total: 90, pages: { x: [p1, p2] } });
  const got = await take(tagCandidates(api, route, 600), 1000);
  assert.equal(got.length, 90);
  assert.ok(api.calls.every((c) => c.word === 'x'));
  assert.equal(api.calls.filter((c) => c.p === 1).length, 1, 'first page fetched once');
});
test('big tag: popular, then tiers to 80% of budget, then newest, then the rest', async () => {
  const pages = { x: [[901, 902, 903], [904, 905]] };
  TIERS.forEach((n, i) => { pages[`x ${n}users入り`] = [[100 + i * 3, 101 + i * 3, 102 + i * 3]]; });
  const api = fakeApi({ total: 500000, popular: [1, 2, 3, 4, 5], pages });
  const it = tagCandidates(api, route, 10);
  const first = await take(it, 10);
  assert.deepEqual(first, ['1', '2', '3', '4', '5', '100', '101', '102', '901', '902']);
  const rest = [];
  for await (const w of it) rest.push(w.id);
  assert.deepEqual(rest.slice(0, 3), ['103', '104', '105'], 'tiers resume after the newest share');
  assert.deepEqual(rest.slice(-3), ['903', '904', '905'], 'then the remaining newest pages');
  assert.equal(new Set([...first, ...rest]).size, first.length + rest.length);
});
test('works seen in a tier are not yielded again from newest pages', async () => {
  const pages = { x: [[7, 8]], [`x ${TIERS[0]}users入り`]: [[7]] };
  const api = fakeApi({ total: 500000, pages });
  const all = await take(tagCandidates(api, route, 600), 1000);
  assert.deepEqual(all, ['7', '8']);
});
test('a tier with an empty page moves on to the next tier', async () => {
  const pages = { x: [[]], [`x ${TIERS[0]}users入り`]: [[], [1]], [`x ${TIERS[1]}users入り`]: [[2]] };
  const api = fakeApi({ total: 500000, pages });
  assert.deepEqual(await take(tagCandidates(api, route, 600), 1000), ['2']);
});
test('artist candidates: ids newest first for the page category', async () => {
  const api = { async artistIds(uid, cat) { assert.equal(uid, '9'); assert.equal(cat, 'manga'); return ['30', '20', '10']; } };
  assert.deepEqual(await take(artistCandidates(api, { kind: 'artist', userId: '9', category: 'manga' }), 100), ['30', '20', '10']);
});
test('filters go to every search, tiers included', async () => {
  const api = fakeApi({ total: 500000, pages: { x: [[1]] } });
  await take(tagCandidates(api, { ...route, extra: { scd: '2024-01-01' } }, 600), 1000);
  assert.ok(api.calls.length > 1);
  assert.ok(api.calls.every((c) => c.extra && c.extra.scd === '2024-01-01'));
});
test('title/caption and exact-tag searches skip tier harvesting (tiers would add works outside the results)', async () => {
  for (const sMode of ['s_tc', 's_tag_full']) {
    const api = fakeApi({ total: 500000, popular: [9], pages: { x: [[1, 2]] } });
    const got = await take(tagCandidates(api, { ...route, sMode }, 600), 1000);
    assert.ok(api.calls.every((c) => c.word === 'x'), sMode);
    assert.deepEqual(got, ['1', '2'], sMode);
  }
});
