import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { pps } from './load.mjs';
const { readPrefs } = pps;
const fx = (n) => JSON.parse(readFileSync(new URL(`./fixtures/${n}.json`, import.meta.url)));
const fetchFrom = (map) => async (url) => {
  for (const [re, body] of map) if (re.test(url)) return body instanceof Error ? Promise.reject(body) : { ok: true, status: 200, json: async () => body };
  return { ok: false, status: 404, json: async () => ({ error: true }) };
};
const tagRoute = { kind: 'tag', tag: 'x', mode: 'safe', type: 'all', sMode: 's_tag', page: 1 };
const artistRoute = { kind: 'artist', userId: '1', category: 'all', page: 1 };

test('signed-in settings and mutes map to prefs', async () => {
  const p = await readPrefs(fetchFrom([[/settings\/self/, fx('settings-self')], [/mute\/items/, fx('mute-items')]]), tagRoute);
  assert.equal(p.mode, 'safe');
  assert.equal(p.maxXRestrict, 1);
  assert.equal(p.hideAI, true);
  assert.deepEqual([...p.mutedTags], ['spoiler']);
  assert.deepEqual([...p.mutedUsers], ['12345']);
});
test('artist pages use mode all', async () => {
  const p = await readPrefs(fetchFrom([[/settings\/self/, fx('settings-self')], [/mute\/items/, fx('mute-items')]]), artistRoute);
  assert.equal(p.mode, 'all');
});
test('signed out: no R-18, nothing else hidden', async () => {
  const out = { error: false, body: { user_status: { is_logged_in: false } } };
  const p = await readPrefs(fetchFrom([[/settings\/self/, out]]), artistRoute);
  assert.equal(p.maxXRestrict, 0);
  assert.equal(p.hideAI, false);
  assert.equal(p.mutedTags.size, 0);
});
test('when lookups fail, R-18 stays hidden and the scan can still run', async () => {
  const p = await readPrefs(fetchFrom([[/settings|mute/, new Error('offline')]]), tagRoute);
  assert.deepEqual({ ...p, mutedTags: p.mutedTags.size, mutedUsers: p.mutedUsers.size },
    { mode: 'safe', hideAI: false, maxXRestrict: 0, mutedTags: 0, mutedUsers: 0 });
});
