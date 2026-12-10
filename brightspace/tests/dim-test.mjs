// Frame-by-frame check that Brightspace Dark Mode dims big drawings from their first
// painted frame and never paints a small icon dim.
// Run: node brightspace/tests/dim-test.mjs   (needs Playwright and Google Chrome)
import { createRequire } from 'node:module';
import { execSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const require = createRequire(import.meta.url);
let playwright;
try { playwright = require('playwright'); }
catch { playwright = require(join(execSync('npm root -g').toString().trim(), 'playwright')); }

const here = dirname(fileURLToPath(import.meta.url));
const userscript = readFileSync(join(here, '..', 'brightspace-dark-mode.user.js'), 'utf8');
const mock = readFileSync(join(here, 'mock.html'), 'utf8');
const MIN_W = 120, MIN_H = 60;

// Stand-ins for Violentmonkey and Dark Reader. The Dark Reader stand-in adds the fix CSS
// to the page and to every shadow root the moment it's created (the best Dark Reader can do),
// so a failure here is the script's own timing.
const stubs = mode => `
  const store = { mode: ${JSON.stringify(mode)} };
  window.GM_getValue = (k, d) => (k in store ? store[k] : d);
  window.GM_setValue = (k, v) => { store[k] = v; };
  window.GM_addValueChangeListener = () => {};
  window.GM_registerMenuCommand = () => 0;
  window.GM_unregisterMenuCommand = () => {};
  window.GM_xmlhttpRequest = () => {};
  let fixCss = null;
  const addCss = root => { if (fixCss === null) return; const s = document.createElement('style'); s.textContent = fixCss; (root.head || root).appendChild(s); };
  const attach = Element.prototype.attachShadow;
  Element.prototype.attachShadow = function (init) { const r = attach.call(this, init); addCss(r); return r; };
  window.DarkReader = {
    setFetchMethod() {},
    enable(theme, fix) { fixCss = fix.css; addCss(document); },
    disable() { fixCss = null; },
  };`;

async function run(browser, mode) {
  const context = await browser.newContext({ colorScheme: 'dark', viewport: { width: 1000, height: 1200 } });
  const page = await context.newPage();
  await page.route('https://brightspace.nyu.edu/**', r => r.fulfill({ contentType: 'text/html', body: mock }));
  await page.addInitScript(stubs(mode));
  await page.addInitScript(userscript);
  await page.goto('https://brightspace.nyu.edu/mock');
  await page.waitForFunction(() => window.__done, null, { timeout: 15000 });
  const records = await page.evaluate(() => window.__records);
  await context.close();
  return records;
}

function check(records, dark) {
  const bad = [];
  for (const r of records) {
    if (!r.w || !r.h) continue;                      // not visible yet
    const big = r.w >= MIN_W && r.h >= MIN_H;
    if (dark && big && !r.dimmed) bad.push(`${r.id} frame ${r.frame}: bright`);
    if ((!dark || !big) && r.dimmed) bad.push(`${r.id} frame ${r.frame}: dim`);
  }
  return bad;
}

const browser = await playwright.chromium.launch({ executablePath: '/usr/bin/google-chrome', headless: true });
let failed = false;
for (const [mode, dark] of [['always', true], ['off', false]]) {
  const records = await run(browser, mode);
  const ids = new Set(records.filter(r => r.w && r.h).map(r => r.id));
  const bad = check(records, dark);
  console.log(`${mode}: ${records.length} records, ${ids.size} drawings seen (${[...ids].sort().join(', ')})`);
  if (ids.size < 10) { bad.push(`only ${ids.size} of 10 drawings became visible`); }
  if (bad.length) { failed = true; console.log('  FAIL\n  ' + bad.join('\n  ')); }
  else console.log('  PASS');
}
await browser.close();
process.exit(failed ? 1 : 0);
