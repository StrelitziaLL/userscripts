'use strict';
const fs = require('fs');
const path = require('path');
const { JSDOM } = require('jsdom');

const SCRIPT = path.join(__dirname, '../../girigiri/girigiri-fast-video.user.js');
const KEY = 'ggFastVideo.settings';
const open = [];

// Close every page after each test file so timers don't keep Node running.
const { after } = require('node:test');
after(() => { for (const w of open.splice(0)) w.close(); });

// Runs the real userscript in a fresh jsdom page.
// fetches: every fetch the script made, each with resolve/reject controls.
function load({ url = 'https://ani.girigirilove.com/play/1?sourceIndex=0&episodeIndex=0', stored, before } = {}) {
  const dom = new JSDOM('<!DOCTYPE html><html><head></head><body></body></html>', {
    url, runScripts: 'outside-only', pretendToBeVisual: true
  });
  const window = dom.window;
  open.push(window);
  if (stored !== undefined) window.localStorage.setItem(KEY, stored);
  const menu = [];
  const fetches = [];
  window.fetch = (u, init = {}) => new Promise((resolve, reject) => {
    const range = init.headers && init.headers.Range;
    const call = { url: String(u), range, signal: init.signal, settled: false };
    call.resolve = (size, total = size) => {
      const m = /bytes=(\d+)-(\d+)/.exec(range || '');
      const start = m ? +m[1] : 0;
      const end = m ? Math.min(+m[2], total - 1) : total - 1;
      const len = end - start + 1;
      call.settled = true;
      resolve({
        ok: true, status: m ? 206 : 200,
        headers: { get: (n) => (/content-range/i.test(n) && m ? `bytes ${start}-${end}/${total}` : null) },
        arrayBuffer: () => Promise.resolve(new ArrayBuffer(len))
      });
    };
    call.reject = (e = new Error('net')) => { call.settled = true; reject(e); };
    if (init.signal) init.signal.addEventListener('abort', () => { call.aborted = true; call.reject(new window.DOMException('Aborted', 'AbortError')); });
    fetches.push(call);
  });
  window.unsafeWindow = window;
  window.GM_registerMenuCommand = (name, fn) => menu.push({ name, fn });
  if (before) before(window);
  window.eval(fs.readFileSync(SCRIPT, 'utf8'));
  return { window, dom, api: window.__ggFastVideo, menu, fetches, KEY };
}

const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));

module.exports = { load, tick, KEY };
