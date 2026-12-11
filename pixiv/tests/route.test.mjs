import test from 'node:test';
import assert from 'node:assert/strict';
import { pps } from './load.mjs';
const { parseRoute, routeKey } = pps;
const U = (p) => 'https://www.pixiv.net' + p;

test('tag artworks page with language prefix, mode and page', () => {
  assert.deepEqual(parseRoute(U('/en/tags/%E5%8E%9F%E7%A5%9E/artworks?mode=r18&p=3')),
    { kind: 'tag', tag: '原神', mode: 'r18', type: 'all', sMode: 's_tag', page: 3, extra: {} });
});
test('tag with encoded slash, illustrations tab', () => {
  assert.deepEqual(parseRoute(U('/tags/Fate%2FGrandOrder/illustrations')),
    { kind: 'tag', tag: 'Fate/GrandOrder', mode: 'all', type: 'illust_and_ugoira', sMode: 's_tag', page: 1, extra: {} });
});
test('tag manga tab with exact-match mode', () => {
  const r = parseRoute(U('/ja/tags/x/manga?s_mode=s_tag_full'));
  assert.equal(r.type, 'manga');
  assert.equal(r.sMode, 's_tag_full');
});
test('tag with spaces and plus-free encoding', () => {
  assert.equal(parseRoute(U('/tags/blue%20archive/artworks')).tag, 'blue archive');
});
test('artist pages', () => {
  assert.deepEqual(parseRoute(U('/users/123/artworks?p=2')), { kind: 'artist', userId: '123', category: 'all', page: 2 });
  assert.equal(parseRoute(U('/en/users/123/illustrations')).category, 'illusts');
  assert.equal(parseRoute(U('/users/123/manga')).category, 'manga');
});
test('unsupported pages give null', () => {
  for (const p of ['/users/123', '/artworks/456', '/ranking.php', '/tags/x/novels', '/', '/en/'])
    assert.equal(parseRoute(U(p)), null, p);
});
test('bad page numbers fall back to 1', () => {
  assert.equal(parseRoute(U('/tags/x/artworks?p=abc')).page, 1);
  assert.equal(parseRoute(U('/tags/x/artworks?p=0')).page, 1);
});
test('routeKey ignores page but not mode', () => {
  const a = parseRoute(U('/tags/x/artworks?p=1')), b = parseRoute(U('/tags/x/artworks?p=2')), c = parseRoute(U('/tags/x/artworks?mode=safe'));
  assert.equal(routeKey(a), routeKey(b));
  assert.notEqual(routeKey(a), routeKey(c));
});
test('pixiv search filters are kept and change the route key', () => {
  const r = parseRoute(U('/tags/x/artworks?scd=2024-01-01&ecd=2024-12-31&ai_type=1&wlt=3000&ratio=0.5&tool=SAI&r=1&foo=bar'));
  assert.deepEqual(r.extra, { ai_type: '1', ecd: '2024-12-31', ratio: '0.5', scd: '2024-01-01', tool: 'SAI', wlt: '3000' });
  assert.notEqual(routeKey(r), routeKey(parseRoute(U('/tags/x/artworks'))));
  assert.equal(routeKey(parseRoute(U('/tags/x/artworks?r=1'))), routeKey(parseRoute(U('/tags/x/artworks'))));
});
test('unknown search modes fall back to tag search', () => {
  assert.equal(parseRoute(U('/tags/x/artworks?s_mode=s_tag%26mode%3Dr18')).sMode, 's_tag');
  assert.equal(parseRoute(U('/tags/x/artworks?s_mode=s_tc')).sMode, 's_tc');
});
