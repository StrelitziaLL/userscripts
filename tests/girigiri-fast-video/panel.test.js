'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { load, tick, KEY } = require('./load');

const ORIGIN = 'https://ani.girigirilove.com';
const host = (w) => w.document.getElementById('gg-fast-video');
const $ = (w, sel) => host(w).shadowRoot.querySelector(sel);
const panel = (w) => $(w, '.gg-panel');
const fab = (w) => $(w, '.gg-fab');
const key = (w, el, k) => el.dispatchEvent(new w.KeyboardEvent('keydown', { key: k, bubbles: true, composed: true }));
const pointer = (w, el, type, x, y) => el.dispatchEvent(new w.MouseEvent(type, { clientX: x, clientY: y, bubbles: true, composed: true }));
const slide = (w, sel, index) => { const el = $(w, sel); el.value = String(index); el.dispatchEvent(new w.Event('input', { bubbles: true })); };
const flip = (w, sel, on) => { const el = $(w, sel); el.checked = on; el.dispatchEvent(new w.Event('change', { bubbles: true })); };
const label = (w, sel) => $(w, `output[for="${sel}"]`).textContent;

test('button only on play pages', async () => {
  const home = load({ url: `${ORIGIN}/home` });
  await tick();
  assert.equal(host(home.window), null);
  const play = load();
  await tick();
  assert.ok(host(play.window));
  assert.equal(fab(play.window).hidden, false);
  assert.equal(panel(play.window).hidden, true);
});

test('appears after client-side navigation', async () => {
  const { window } = load({ url: `${ORIGIN}/home` });
  await tick();
  window.history.pushState({}, '', '/play/5?sourceIndex=0&episodeIndex=1');
  await tick(5);
  assert.ok(host(window));
  window.history.pushState({}, '', '/detail/5');
  await tick(5);
  assert.equal(host(window), null);
  window.history.replaceState({}, '', '/play/6');
  await tick(5);
  assert.ok(host(window));
  window.history.pushState({}, '', '/home');
  await tick(5);
  window.history.back();               // jsdom fires popstate async
  await tick(20);
  assert.equal(window.location.pathname, '/play/6');
  assert.ok(host(window));
});

test('click opens and Escape closes', async () => {
  const { window } = load();
  await tick();
  fab(window).click();
  assert.equal(panel(window).hidden, false);
  assert.ok(panel(window).contains(host(window).shadowRoot.activeElement));
  key(window, $(window, '#gg-connections'), 'Escape');
  assert.equal(panel(window).hidden, true);
});

test('keys stay in the panel', async () => {
  const { window } = load();
  await tick();
  fab(window).click();
  const got = [];
  window.document.addEventListener('keydown', (e) => got.push(e.key));
  key(window, $(window, '#gg-connections'), 'ArrowRight');
  key(window, $(window, '#gg-connections'), ' ');
  assert.deepEqual(got, []);
  assert.equal(panel(window).hidden, false);
});

test('slider saves', async () => {
  const { window, api } = load();
  await tick();
  fab(window).click();
  slide(window, '#gg-connections', 1);
  assert.equal(api.settings.connections, 8);
  assert.equal(label(window, 'gg-connections'), '8');
  slide(window, '#gg-part', 0);
  assert.equal(api.settings.partBytes, 524288);
  assert.equal(label(window, 'gg-part'), '512 KB');
  slide(window, '#gg-ahead', 4);
  assert.equal(label(window, 'gg-ahead'), '5 min');
});

test('fast start slider follows clamp', async () => {
  const { window, api } = load();
  await tick();
  fab(window).click();
  assert.equal(label(window, 'gg-first'), '1 min');
  slide(window, '#gg-ahead', 0);
  assert.equal(api.settings.firstSeconds, 30);
  assert.equal(label(window, 'gg-first'), '30 s');
  assert.equal($(window, '#gg-first').value, '1');
});

test('theme follows site', async () => {
  const { window } = load();
  await tick();
  assert.equal(host(window).dataset.theme, 'light');
  window.document.documentElement.classList.add('dark');
  await tick();
  assert.equal(host(window).dataset.theme, 'dark');
  window.document.documentElement.classList.remove('dark');
  await tick();
  assert.equal(host(window).dataset.theme, 'light');
});

test('round button switch hides', async () => {
  const { window, api } = load();
  await tick();
  fab(window).click();
  flip(window, '#gg-button', false);
  assert.equal(fab(window).hidden, true);
  assert.equal(api.settings.button, false);
  assert.equal(panel(window).hidden, false);

  const again = load({ stored: window.localStorage.getItem(KEY) });
  await tick();
  assert.equal(fab(again.window).hidden, true);
  const item = again.menu.find((m) => m.name === 'Open Faster Video panel');
  assert.ok(item);
  item.fn();
  assert.equal(panel(again.window).hidden, false);
});

test('restore defaults', async () => {
  const { window, api } = load();
  await tick();
  fab(window).click();
  slide(window, '#gg-connections', 0);
  flip(window, '#gg-debug', true);
  $(window, '.gg-reset').click();
  assert.deepEqual(JSON.parse(JSON.stringify(api.settings)), JSON.parse(JSON.stringify(api.DEFAULTS)));
  assert.equal($(window, '#gg-connections').value, '3');
  assert.equal($(window, '#gg-debug').checked, false);
});

test('status refreshes while open', async () => {
  const { window, api } = load();
  await tick();
  let calls = 0;
  api.status = () => { calls++; return { active: 12, queued: 0, bytesPerSecond: 4.8 * 1048576, readyAhead: 160 }; };
  await tick(1100);
  assert.equal(calls, 0);                          // closed: no refresh timer
  fab(window).click();
  await tick(1100);
  assert.equal($(window, '.gg-active').textContent, '12 downloading');
  assert.equal($(window, '.gg-speed').textContent, '4.8 MB/s');
  assert.equal($(window, '.gg-ready').textContent, '2:40 ready ahead');
  api.status = () => ({ active: 0, queued: 0, bytesPerSecond: 300 * 1024, readyAhead: 5 });
  await tick(1100);
  assert.equal($(window, '.gg-speed').textContent, '300 KB/s');
  assert.equal($(window, '.gg-ready').textContent, '0:05 ready ahead');
});

test('button stays inside viewport after resize', async () => {
  const { window, api } = load();
  await tick();
  api.update({ buttonX: 1, buttonY: 1 });
  window.innerWidth = 500; window.innerHeight = 400;
  window.dispatchEvent(new window.Event('resize'));
  const left = parseFloat(fab(window).style.left), top = parseFloat(fab(window).style.top);
  assert.ok(left >= 0 && left + 44 <= 500, `left ${left}`);
  assert.ok(top >= 0 && top + 44 <= 400, `top ${top}`);
});

test('drag saves position', async () => {
  const { window, api } = load();
  await tick();
  window.innerWidth = 1000; window.innerHeight = 800;
  window.dispatchEvent(new window.Event('resize'));
  const startLeft = parseFloat(fab(window).style.left), startTop = parseFloat(fab(window).style.top);
  pointer(window, fab(window), 'pointerdown', 500, 500);
  pointer(window, window, 'pointermove', 400, 450);
  pointer(window, window, 'pointerup', 400, 450);
  fab(window).click();
  assert.equal(panel(window).hidden, true);        // a drag is not a click
  assert.equal(parseFloat(fab(window).style.left), startLeft - 100);
  assert.equal(parseFloat(fab(window).style.top), startTop - 50);
  assert.ok(api.settings.buttonX > 0 && api.settings.buttonX < 1);
  assert.ok(api.settings.buttonY > 0 && api.settings.buttonY < 1);
  const stored = JSON.parse(window.localStorage.getItem(KEY));
  assert.equal(stored.buttonX, api.settings.buttonX);
});

test('panel fits in the window beside the button', async () => {
  const { window } = load();
  await tick();
  window.innerWidth = 1024; window.innerHeight = 600;
  window.dispatchEvent(new window.Event('resize'));
  fab(window).click();
  const s = panel(window).style;
  assert.ok(s.bottom, 'opens above a bottom button');
  assert.ok(parseFloat(s.bottom) + parseFloat(s.maxHeight) <= 600 - 16, `bottom ${s.bottom} max ${s.maxHeight}`);
  window.document.dispatchEvent(new window.MouseEvent('pointerdown', { bubbles: true }));   // close
});
