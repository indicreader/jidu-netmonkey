const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert');

const code = fs.readFileSync(path.join(__dirname, 'download-timer-accelerator.user.js'), 'utf8');

function runSim({ host = 'files.example.org', pathname = '/file/123', enabledMap = {}, gateSelector = null, fetchStatus = 200, fetchBody = '{}' }) {
  let menuTitle = null;
  let noticeEl = null;
  let timerDelays = [];
  let intervalDelays = [];
  const logs = [];

  const origTimeout = (fn, d) => { timerDelays.push(d); return 1; };
  const origInterval = (fn, d) => { intervalDelays.push(d); return 2; };

  function FakeXHR() {}
  FakeXHR.prototype.open = function () {};
  FakeXHR.prototype.addEventListener = function () {};

  const sandbox = {
    location: { hostname: host, pathname },
    document: {
      documentElement: {},
      body: {
        appendChild(el) {
          if (el.id === 'nm-timer-skip-notice') noticeEl = el;
        }
      },
      getElementById: () => null,
      querySelector: (sel) => {
        if (gateSelector && sel.includes(gateSelector)) return {};
        if (sel.includes('download')) return {};
        return null;
      },
      createElement: (tag) => ({
        tagName: tag.toUpperCase(),
        id: '',
        style: { cssText: '' },
        textContent: '',
        parentNode: null,
        remove() {}
      }),
      addEventListener: () => {}
    },
    XMLHttpRequest: FakeXHR,
    fetch: () => Promise.resolve({
      status: fetchStatus,
      clone: () => ({ text: () => Promise.resolve(fetchBody) })
    }),
    GM_getValue: () => enabledMap,
    GM_setValue: () => {},
    GM_registerMenuCommand: (t) => { menuTitle = t; },
    clearInterval: () => {},
    console: {
      info: (m) => logs.push(m),
      warn: (m) => logs.push(m),
      log: (m) => logs.push(m)
    }
  };

  sandbox.window = sandbox;
  sandbox.window.top = sandbox.window;
  sandbox.window.self = sandbox.window;
  sandbox.setTimeout = origTimeout;
  sandbox.setInterval = origInterval;

  vm.runInNewContext(code, sandbox);
  return { sandbox, menuTitle, timerDelays, intervalDelays, logs, getNotice: () => (noticeEl ? noticeEl.textContent : null) };
}

// 1. Off by default
const t1 = runSim({ enabledMap: {} });
t1.sandbox.setTimeout(() => {}, 5000);
assert.strictEqual(t1.timerDelays[0], 5000, 'Must be off by default');
assert.strictEqual(t1.menuTitle, 'Enable Timer Skip on files.example.org');
console.log('PASS: Off by default + menu toggle label');

// 2. Enabled per site -> accelerates download timer and shows notice
const t2 = runSim({ enabledMap: { 'files.example.org': true } });
t2.sandbox.setTimeout(function downloadReady() {}, 10000);
assert(t2.timerDelays.includes(20), 'Should accelerate 10s download timer to 20ms');
assert.strictEqual(t2.getNotice(), 'Timer skipped', 'Should show Timer skipped notice');
t2.sandbox.setInterval(function countdown() {}, 1000);
assert.strictEqual(t2.intervalDelays[0], 25, 'Should accelerate 1s countdown interval to 25ms');
console.log('PASS: Accelerates client-side download setTimeout & setInterval when opted in');

// 3. Aborts on CAPTCHA
const t3 = runSim({ enabledMap: { 'files.example.org': true }, gateSelector: 'recaptcha' });
t3.sandbox.setTimeout(function downloadReady() {}, 10000);
assert.strictEqual(t3.timerDelays[0], 10000, 'Must NOT accelerate when CAPTCHA is present');
console.log('PASS: Leaves CAPTCHA pages untouched');

// 4. Aborts on Login form & Paywall
const t4 = runSim({ enabledMap: { 'files.example.org': true }, gateSelector: 'password' });
t4.sandbox.setTimeout(function downloadReady() {}, 10000);
assert.strictEqual(t4.timerDelays[0], 10000, 'Must NOT accelerate on login form');

const t5 = runSim({ enabledMap: { 'files.example.org': true }, gateSelector: 'paywall' });
t5.sandbox.setTimeout(function downloadReady() {}, 10000);
assert.strictEqual(t5.timerDelays[0], 10000, 'Must NOT accelerate on paywall');
console.log('PASS: Leaves login and paywall pages untouched');

// 5. Aborts and logs when server enforces cooldown (HTTP 429)
(async () => {
  const t6 = runSim({ enabledMap: { 'files.example.org': true }, fetchStatus: 429 });
  await t6.sandbox.fetch('/api/download');
  t6.sandbox.setTimeout(function downloadReady() {}, 10000);
  assert.strictEqual(t6.timerDelays[0], 10000, 'Must restore normal timer after server 429');
  assert(t6.logs.some(l => l.includes('Server-enforced wait detected')), 'Must log server-enforced wait');
  console.log('PASS: Detects server-enforced wait, restores timer, and logs');
  console.log('\nAll 5 Download Timer Accelerator tests passed!');
})();
