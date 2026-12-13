'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { load, tick } = require('./load');

const BASE = 'https://ani.girigirilove.com/v/';
const seg = (i) => `${BASE}seg${i}.ts`;
const PLAYLIST = '#EXTM3U\n#EXT-X-TARGETDURATION:6\n' +
  Array.from({ length: 40 }, (_, i) => `#EXTINF:6.0,\nseg${i}.ts`).join('\n') + '\n#EXT-X-ENDLIST\n';

function setup(opts) {
  const env = load(opts);
  env.api._addPlaylist(`${BASE}index.m3u8`, PLAYLIST);
  env.pending = () => env.fetches.filter((f) => !f.settled);
  env.urls = () => env.fetches.map((f) => f.url.replace(BASE, ''));
  return env;
}

test('prefetch follows buffer ahead', async () => {
  const { api, fetches, urls } = setup();
  api.update({ aheadSeconds: 60, firstSeconds: 30 });
  api._prefetchAfter(seg(0));
  await tick();
  assert.deepEqual(urls(), ['seg1.ts', 'seg2.ts', 'seg3.ts', 'seg4.ts', 'seg5.ts']);
  for (const f of fetches.slice()) f.resolve(1000);
  await tick(10);
  assert.deepEqual(urls().slice(5), ['seg6.ts', 'seg7.ts', 'seg8.ts', 'seg9.ts', 'seg10.ts']);
});

test('part size used in Range', async () => {
  const { api, fetches } = setup();
  api.update({ partBytes: 524288 });
  api._prefetchAfter(seg(0));
  await tick();
  assert.equal(fetches[0].range, 'bytes=0-524287');
});

test('connection limit live', async () => {
  const { api, pending } = setup();
  api.update({ connections: 4 });
  api._prefetchAfter(seg(0));
  await tick();
  assert.equal(pending().length, 4);
  api.update({ connections: 8 });
  await tick();
  assert.equal(pending().length, 8);
  assert.equal(api.status().active, 8);
});

test('lowering connections drains without going negative', async () => {
  const { api, fetches, pending } = setup();
  api.update({ connections: 8 });
  api._prefetchAfter(seg(0));
  await tick();
  assert.equal(pending().length, 8);
  api.update({ connections: 4 });
  const seen = [];
  for (let k = 0; k < 4; k++) {
    pending()[0].resolve(1000);
    await tick(5);
    seen.push(api.status().active);
  }
  assert.deepEqual(seen, [7, 6, 5, 4]);
  assert.equal(fetches.length, 8);                 // nothing new started yet
  pending()[0].resolve(1000);
  await tick(5);
  assert.equal(api.status().active, 4);            // dropped to 3, one queued download started
  assert.equal(fetches.length, 9);
  while (pending().length) { pending()[0].resolve(1000); await tick(5); }
  assert.ok(api.status().active >= 0);
  assert.equal(api.status().active, 0);
});

test('off passes to the player', async () => {
  const sent = [];
  const { api, window, fetches } = setup({
    before: (w) => { w.XMLHttpRequest.prototype.send = function () { sent.push(this); }; }
  });
  api.update({ enabled: false });
  const xhr = new window.XMLHttpRequest();
  xhr.open('GET', seg(3));
  xhr.responseType = 'arraybuffer';
  xhr.send();
  await tick();
  assert.equal(sent.length, 1);
  assert.equal(fetches.length, 0);

  api.update({ enabled: true });
  const xhr2 = new window.XMLHttpRequest();
  xhr2.open('GET', seg(4));
  xhr2.responseType = 'arraybuffer';
  xhr2.send();
  await tick();
  assert.equal(sent.length, 1);                    // handled by the script this time
  assert.ok(fetches.length > 0);
});

test('turning off drops prefetched downloads', async () => {
  const { api, fetches } = setup();
  api._prefetchAfter(seg(0));
  await tick();
  assert.ok(fetches.length > 0);
  api.update({ enabled: false });
  await tick();
  assert.ok(fetches.every((f) => f.aborted));
  assert.equal(api.status().queued, 0);
});

test('status reports speed', async () => {
  let now = 100000;
  const { api, window, fetches } = setup();
  window.Date.now = () => now;
  api._prefetchAfter(seg(0));
  await tick();
  fetches[0].resolve(1048576);
  fetches[1].resolve(1048576);
  await tick(5);
  const bps = api.status().bytesPerSecond;
  assert.ok(Math.abs(bps - 1048576) <= 104858, `got ${bps}`);
  now += 3000;
  assert.equal(api.status().bytesPerSecond, 0);
});

test('ready ahead counts player buffer and finished segments', async () => {
  const { api, window, fetches } = setup();
  api._prefetchAfter(seg(0));
  await tick();
  fetches[0].resolve(1000);    // seg1
  fetches[1].resolve(1000);    // seg2
  fetches[3].resolve(1000);    // seg4 (seg3 missing: not counted)
  await tick(5);
  assert.equal(api.status().readyAhead, 12);
  const video = window.document.createElement('video');
  Object.defineProperty(video, 'currentTime', { value: 10 });
  Object.defineProperty(video, 'buffered', { value: { length: 1, start: () => 0, end: () => 25 } });
  window.document.body.append(video);
  assert.equal(api.status().readyAhead, 27);
});
