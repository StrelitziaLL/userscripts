import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { pps } from './load.mjs';
const { createApi, RateLimitError } = pps;
const fx = (n) => JSON.parse(readFileSync(new URL(`./fixtures/${n}.json`, import.meta.url)));

function fakeFetch(routes) {
  const calls = [];
  const fn = async (url) => {
    calls.push(url);
    for (const [re, [status, body]] of routes) if (re.test(url)) return { ok: status < 300, status, json: async () => body };
    throw new Error('unexpected ' + url);
  };
  fn.calls = calls;
  return fn;
}

test('search builds the URL with the word encoded in path and query', async () => {
  const f = fakeFetch([[/search/, [200, fx('search')]]]);
  await createApi(f).search({ word: 'Fate/GO 1000users入り', mode: 'r18', type: 'manga', sMode: 's_tag', p: 2 });
  const u = new URL(f.calls[0], 'https://www.pixiv.net');
  assert.equal(u.pathname, '/ajax/search/artworks/' + encodeURIComponent('Fate/GO 1000users入り'));
  assert.equal(u.searchParams.get('word'), 'Fate/GO 1000users入り');
  assert.equal(u.searchParams.get('order'), 'date_d');
  assert.equal(u.searchParams.get('mode'), 'r18');
  assert.equal(u.searchParams.get('type'), 'manga');
  assert.equal(u.searchParams.get('s_mode'), 's_tag');
  assert.equal(u.searchParams.get('p'), '2');
});
test('search maps total, works and the popular block', async () => {
  const r = await createApi(fakeFetch([[/search/, [200, fx('search')]]])).search({ word: '原神', mode: 'all', type: 'all', sMode: 's_tag', p: 1 });
  assert.equal(r.total, 501623);
  assert.deepEqual(r.works.map((w) => w.id), ['153123664', '153123586', '153123494']);
  assert.deepEqual(r.popular.map((w) => w.id), ['92390436', '96866905', '152831178']);
  assert.equal(r.works[0].userName, '云海');
  assert.equal(r.works[0].pageCount, 4);
});
test('illust maps the bookmark count and display fields', async () => {
  const w = await createApi(fakeFetch([[/illust\/92390436/, [200, fx('illust')]]])).illust('92390436');
  assert.deepEqual(w, {
    id: '92390436', bookmarkCount: 181760, createDate: '2021-08-30T15:38:00+00:00', xRestrict: 0, aiType: 0,
    userId: '16034374', tags: ['原神', '雷电将军', 'GenshinImpact'], title: '无题', userName: '絆',
    url: 'https://i.pximg.net/c/250x250_80_a2/img-master/img/2021/08/31/00/38/21/92390436_p0_square1200.jpg',
    pageCount: 1, illustType: 0,
  });
});
test('illust returns null for a deleted or private work (HTTP 404 with error:true)', async () => {
  assert.equal(await createApi(fakeFetch([[/illust/, [404, fx('illust-deleted')]]])).illust('1'), null);
});
test('artistIds returns the right category, newest first', async () => {
  const a = createApi(fakeFetch([[/profile\/all/, [200, fx('profile-all')]]]));
  assert.deepEqual(await a.artistIds('5', 'manga'), ['99999999', '100']);
  assert.deepEqual(await a.artistIds('5', 'illusts'), ['103331231', '103331148', '9']);
  assert.deepEqual(await a.artistIds('5', 'all'), ['103331231', '103331148', '99999999', '100', '9']);
});
test('artistIds copes with an empty category sent as an array', async () => {
  const body = { error: false, body: { illusts: { 1: null }, manga: [] } };
  assert.deepEqual(await createApi(fakeFetch([[/profile/, [200, body]]])).artistIds('5', 'all'), ['1']);
});
test('429 and 403 raise RateLimitError; other failures raise Error', async () => {
  await assert.rejects(createApi(fakeFetch([[/illust/, [429, {}]]])).illust('1'), RateLimitError);
  await assert.rejects(createApi(fakeFetch([[/search/, [403, {}]]])).search({ word: 'x', mode: 'all', type: 'all', sMode: 's_tag', p: 1 }), RateLimitError);
  await assert.rejects(createApi(fakeFetch([[/search/, [500, {}]]])).search({ word: 'x', mode: 'all', type: 'all', sMode: 's_tag', p: 1 }), (e) => !(e instanceof RateLimitError));
});
test('illust: a 403 with pixiv\'s JSON error means the work is unavailable, not a rate limit', async () => {
  assert.equal(await createApi(fakeFetch([[/illust/, [403, { error: true, message: '', body: [] }]]])).illust('1'), null);
  await assert.rejects(createApi(fakeFetch([[/illust/, [403, {}]]])).illust('1'), RateLimitError);
});
test('search passes pixiv filters through, encoded', async () => {
  const f = fakeFetch([[/search/, [200, fx('search')]]]);
  await createApi(f).search({ word: 'x', mode: 'all', type: 'all', sMode: 's_tag', p: 1, extra: { scd: '2024-01-01', tool: 'CLIP STUDIO PAINT' } });
  const u = new URL(f.calls[0], 'https://www.pixiv.net');
  assert.equal(u.searchParams.get('scd'), '2024-01-01');
  assert.equal(u.searchParams.get('tool'), 'CLIP STUDIO PAINT');
});
