'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { load, KEY } = require('./load');

const plain = (o) => JSON.parse(JSON.stringify(o));

test('defaults when nothing stored', () => {
  const { api } = load();
  assert.deepEqual(plain(api.settings), plain(api.DEFAULTS));
  assert.deepEqual(plain(api.DEFAULTS), { enabled: true, connections: 32, aheadSeconds: 180, firstSeconds: 60,
    partBytes: 1048576, button: true, debug: false, buttonX: null, buttonY: null });
});

test('normalize repairs bad values', () => {
  assert.deepEqual(plain(load({ stored: '{bad' }).api.settings), plain(load().api.DEFAULTS));
  const s = load({ stored: JSON.stringify({ connections: 20, aheadSeconds: 'x', partBytes: 3000000, junk: 1, buttonX: 2, buttonY: 0.5, enabled: 'yes' }) }).api.settings;
  assert.equal(s.connections, 16);
  assert.equal(s.aheadSeconds, 180);
  assert.equal(s.partBytes, 2097152);
  assert.equal(s.buttonX, null);
  assert.equal(s.buttonY, 0.5);
  assert.equal(s.enabled, true);
  assert.equal('junk' in s, false);
});

test('fast start clamps to buffer ahead', () => {
  const { api } = load();
  assert.equal(api.update({ aheadSeconds: 30 }).firstSeconds, 30);
  api.update({ aheadSeconds: 60 });
  assert.equal(api.update({ firstSeconds: 90 }).firstSeconds, 60);
});

test('update saves and notifies', () => {
  const { api, window } = load();
  const seen = [];
  api.onChange((s) => seen.push(s.connections));
  api.update({ connections: 8 });
  assert.deepEqual(seen, [8]);
  assert.equal(JSON.parse(window.localStorage.getItem(KEY)).connections, 8);
  assert.equal(api.settings.connections, 8);
});

test('other tab change applies', () => {
  const { api, window } = load();
  const seen = [];
  api.onChange((s) => seen.push(s.connections));
  const newValue = JSON.stringify({ connections: 64 });
  window.localStorage.setItem(KEY, newValue);
  window.dispatchEvent(new window.StorageEvent('storage', { key: KEY, newValue }));
  assert.equal(api.settings.connections, 64);
  assert.deepEqual(seen, [64]);
});

test('reset keeps button position', () => {
  const { api } = load();
  api.update({ connections: 4, debug: true, buttonX: 0.25, buttonY: 0.75 });
  const s = api.reset();
  assert.equal(s.connections, 32);
  assert.equal(s.debug, false);
  assert.equal(s.buttonX, 0.25);
  assert.equal(s.buttonY, 0.75);
});
