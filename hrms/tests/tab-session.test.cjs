const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const source = fs.readFileSync(path.join(__dirname, '../../tab-session.js'), 'utf8');
const root = path.join(__dirname, '../..');
let sequence = 0;

function channels() {
  const peers = new Set();
  return class BroadcastChannel {
    constructor(name) { this.name = name; peers.add(this); }
    postMessage(data) {
      for (const peer of peers) if (peer !== this && peer.name === this.name) queueMicrotask(() => { if (peers.has(peer)) peer.onmessage?.({ data }); });
    }
    close() { peers.delete(this); }
  };
}
function page(route, { storage = new Map(), Channel = channels(), blocked = false, clock = null } = {}) {
  const redirects = [], listeners = {};
  const location = new URL(route, 'https://example.test/work/');
  location.replace = target => redirects.push(target);
  const notices = [];
  const document = {
    currentScript: { src: 'https://example.test/work/tab-session.js?v=test' },
    documentElement: { style: { visibility: '' } },
    addEventListener: (type, fn) => { listeners[type] = fn; },
    body: { appendChild: element => notices.push(element) },
    createElement() {
      const element = { style: {}, removed: false, button: {}, setAttribute() {}, remove() { this.removed = true; }, querySelector() { return { addEventListener: (type, fn) => { element.button[type] = fn; } }; } };
      return element;
    }
  };
  const sessionStorage = {
    getItem: key => blocked ? null : storage.get(key) ?? null,
    setItem: (key, value) => { if (blocked) throw new Error('Storage unavailable'); storage.set(key, value); },
    removeItem: key => storage.delete(key)
  };
  const window = { crypto: { randomUUID: () => `uuid-${++sequence}` }, BroadcastChannel: Channel,
    setTimeout: clock ? clock.setTimeout : (fn, ms) => { const timer = setTimeout(fn, ms); if (ms > 1000) timer.unref(); return timer; },
    clearTimeout: clock ? clock.clearTimeout : clearTimeout,
    addEventListener: (type, fn) => { listeners[type] = fn; } };
  window.top = window;
  const PageDate = clock ? class extends Date { static now() { return clock.now; } } : Date;
  vm.runInNewContext(source, { window, document, location, sessionStorage, URL, WeakMap, Promise, BroadcastChannel: Channel, Date: PageDate });
  return { api: window.CMBTabSession, redirects, storage, document, notices, listeners, close: () => listeners.pagehide?.({}) };
}

function fakeClock() {
  let id = 0;
  const timers = new Map();
  const clock = {
    now: 1000000,
    setTimeout(fn, ms) { const key = ++id; timers.set(key, { fn, at: clock.now + ms }); return key; },
    clearTimeout(key) { timers.delete(key); },
    advance(ms) {
      const end = clock.now + ms;
      while (true) {
        const next = Array.from(timers).filter(([, timer]) => timer.at <= end).sort((a, b) => a[1].at - b[1].at)[0];
        if (!next) break;
        clock.now = next[1].at; timers.delete(next[0]); next[1].fn();
      }
      clock.now = end;
    }
  };
  return clock;
}

test('copied links require login across all application dashboard routes', async () => {
  for (const route of ['hrms/hr/hr-dashboard.html', 'hrms/staff/staff-dashboard.html', 'hrms/admin/admin-dashboard.html', 'support/dashboard.html', 'super-admin/dashboard.html', 'mandate/cso-dashboard.html', 'mandate/compliance-dashboard.html', 'fms/index.html', 'e_voucher/dashboard.html', 'assets_manager/index.html']) {
    const tab = page(route);
    await tab.api.ready;
    assert.deepEqual(tab.redirects, ['https://example.test/work/index.html?login=1'], route);
    assert.equal(tab.document.documentElement.style.visibility, 'hidden');
    tab.close();
  }
});

test('public login, signup and password reset pages stay accessible', async () => {
  for (const route of ['index.html', 'hrms/login.html', 'hrms/reset-password.html', 'hrms/staff-signup.html', 'mandate/login.html', 'e_voucher/index.html', 'assets_manager/login.html']) {
    const tab = page(route);
    await tab.api.ready;
    assert.equal(tab.redirects.length, 0, route);
    tab.close();
  }
});

test('successful credentials allow same-tab navigation and refresh', async () => {
  const storage = new Map();
  const Channel = channels();
  const login = page('index.html', { storage, Channel });
  await login.api.ready;
  login.api.grant({ uid: 'user-1' });
  login.close();
  const workspace = page('hrms/hr/hr-payroll.html', { storage, Channel });
  await workspace.api.ready;
  assert.equal(workspace.redirects.length, 0);
  assert.equal(workspace.api.hasLogin({ uid: 'user-1' }), true);
  assert.equal(workspace.api.hasLogin({ uid: 'user-2' }), false);
  assert.equal(workspace.document.documentElement.style.visibility, '');
  workspace.close();
  const refresh = page('hrms/hr/hr-payroll.html', { storage, Channel });
  await refresh.api.ready;
  assert.equal(refresh.redirects.length, 0);
  refresh.close();
});

test('a fresh tab is denied without clearing the original tab login', async () => {
  const Channel = channels();
  const original = page('index.html', { Channel });
  await original.api.ready;
  original.api.grant({ uid: 'user-1' });
  const copiedLink = page('assets_manager/index.html', { Channel });
  await copiedLink.api.ready;
  assert.equal(copiedLink.redirects.length, 1);
  assert.equal(original.api.hasLogin(), true);
  original.close(); copiedLink.close();
});

test('a duplicated tab with cloned sessionStorage must log in independently', async () => {
  const Channel = channels();
  const original = page('index.html', { Channel });
  await original.api.ready;
  original.api.grant({ uid: 'user-1' });
  const duplicate = page('e_voucher/dashboard.html', { storage: new Map(original.storage), Channel });
  await duplicate.api.ready;
  assert.equal(duplicate.redirects.length, 1);
  assert.equal(duplicate.api.hasLogin(), false);
  assert.equal(original.api.hasLogin(), true);
  duplicate.close(); original.close();
});

test('SESSION persistence is configured and an inherited browser login is cleared', async () => {
  const tab = page('index.html');
  const calls = [];
  const auth = {
    currentUser: { uid: 'old-browser-user' },
    async setPersistence(value) { calls.push(value); },
    async signOut() { calls.push('signOut'); this.currentUser = null; },
    onAuthStateChanged(callback) { callback(this.currentUser); }
  };
  await tab.api.prepareCompat(auth);
  await tab.api.prepareCompat(auth);
  assert.deepEqual(calls, ['session', 'signOut']);
  assert.equal(auth.currentUser, null);
  tab.close();
});

test('a valid tab login survives auth preparation and logout removes it', async () => {
  const tab = page('index.html');
  await tab.api.ready;
  tab.api.grant({ uid: 'user-1' });
  let callback;
  const auth = {
    currentUser: { uid: 'user-1' },
    async setPersistence(value) { assert.equal(value, 'session'); },
    async signOut() { assert.fail('Valid tab must not sign out'); },
    onAuthStateChanged(fn) { callback = fn; fn(this.currentUser); }
  };
  await tab.api.prepareCompat(auth);
  assert.equal(tab.api.hasLogin(), true);
  auth.currentUser = null;
  callback(null);
  assert.equal(tab.api.hasLogin(), false);
  tab.close();
});

test('storage failure does not authorize a new tab', async () => {
  const tab = page('hrms/hr/hr-dashboard.html', { blocked: true });
  await tab.api.ready;
  assert.equal(tab.redirects.length, 1);
  assert.throws(() => tab.api.grant({ uid: 'user-1' }), /Storage unavailable/);
  assert.equal(tab.api.hasLogin(), false);
  tab.close();
});

test('all live application pages load the policy before any other script', () => {
  function walk(dir) {
    return fs.readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
      if (['node_modules', 'tests', 'firebase-functions', 'functions', 'docs', '.git', 'admin-user-manager'].includes(entry.name)) return [];
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) return walk(full);
      return entry.name.endsWith('.html') && !/^(~\$|_)/.test(entry.name) && !entry.name.includes('proposal') ? [full] : [];
    });
  }
  const files = ['hrms', 'support', 'super-admin', 'fms', 'mandate', 'e_voucher', 'assets_manager'].flatMap(folder => walk(path.join(root, folder)));
  files.push(path.join(root, 'index.html'));
  for (const file of files) {
    const html = fs.readFileSync(file, 'utf8');
    assert.match(html.match(/<script\b[^>]*>/i)?.[0] || '', /tab-session\.js/, path.relative(root, file));
    const relative = html.match(/<script src="([^"]*tab-session\.js)[^"]*"/)[1];
    assert.equal(path.resolve(path.dirname(file), relative), path.join(root, 'tab-session.js'));
  }
});

test('idle session warns at 14 minutes, signs out and redirects at 15', async () => {
  const clock = fakeClock();
  const tab = page('index.html', { clock });
  await tab.api.ready;
  tab.api.grant({ uid: 'user-1' });
  let signedOut = 0;
  tab.api.registerSignOut(async () => { signedOut++; });
  clock.advance(14 * 60 * 1000);
  assert.equal(tab.notices.filter(notice => !notice.removed).length, 1);
  assert.equal(tab.api.hasLogin(), true);
  clock.advance(60 * 1000);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(signedOut, 1);
  assert.equal(tab.api.hasLogin(), false);
  assert.match(tab.redirects[0], /reason=idle/);
  tab.close();
});

test('real activity renews idle time and synthetic background events do not', async () => {
  const clock = fakeClock();
  const tab = page('index.html', { clock });
  await tab.api.ready;
  tab.api.grant({ uid: 'user-1' });
  clock.advance(13 * 60 * 1000);
  tab.listeners.keydown({ isTrusted: true });
  clock.advance(13 * 60 * 1000);
  assert.equal(tab.notices.length, 0);
  tab.listeners.pointermove({ isTrusted: false });
  clock.advance(2 * 60 * 1000);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(tab.api.hasLogin(), false);
  tab.close();
});

test('Stay signed in dismisses the warning and grants another idle period', async () => {
  const clock = fakeClock();
  const tab = page('index.html', { clock });
  await tab.api.ready;
  tab.api.grant({ uid: 'user-1' });
  clock.advance(14 * 60 * 1000);
  tab.notices[0].button.click({ isTrusted: true });
  assert.equal(tab.notices[0].removed, true);
  clock.advance(2 * 60 * 1000);
  assert.equal(tab.api.hasLogin(), true);
  assert.equal(tab.redirects.length, 0);
  tab.close();
});

test('refresh and app navigation preserve the inactivity deadline', async () => {
  const clock = fakeClock();
  const Channel = channels();
  const tab = page('index.html', { clock, Channel });
  await tab.api.ready;
  tab.api.grant({ uid: 'user-1' });
  clock.advance(13 * 60 * 1000);
  tab.close();
  const next = page('hrms/hr/hr-dashboard.html', { clock, Channel, storage: tab.storage });
  clock.advance(120);
  await next.api.ready;
  clock.advance(2 * 60 * 1000);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(next.api.hasLogin(), false);
  assert.match(next.redirects.at(-1), /reason=idle/);
  next.close();
});

test('a suspended tab cannot revive an expired session when the user returns', async () => {
  const clock = fakeClock();
  const tab = page('index.html', { clock });
  await tab.api.ready;
  tab.api.grant({ uid: 'user-1' });
  clock.now += 20 * 60 * 1000; // Browser suspends timers while hidden.
  tab.listeners.pointerdown({ isTrusted: true });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(tab.api.hasLogin(), false);
  assert.match(tab.redirects[0], /reason=idle/);
  tab.close();
});

test('loading an expired session redirects to login with the inactivity explanation', async () => {
  const clock = fakeClock();
  const login = page('index.html', { clock });
  await login.api.ready;
  login.api.grant({ uid: 'user-1' });
  login.close();
  clock.now += 20 * 60 * 1000;
  const expired = page('hrms/hr/hr-dashboard.html', { clock, storage: login.storage });
  await expired.api.ready;
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(expired.redirects.length, 1);
  assert.match(expired.redirects[0], /reason=idle/);
  expired.close();
});

test('an idle tab does not sign out a different active tab', async () => {
  const clock = fakeClock();
  const Channel = channels();
  const idle = page('index.html', { clock, Channel });
  const active = page('index.html', { clock, Channel });
  await Promise.all([idle.api.ready, active.api.ready]);
  idle.api.grant({ uid: 'user-1' }); active.api.grant({ uid: 'user-1' });
  clock.advance(10 * 60 * 1000);
  active.listeners.keydown({ isTrusted: true });
  clock.advance(5 * 60 * 1000);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(idle.api.hasLogin(), false);
  assert.equal(active.api.hasLogin(), true);
  assert.equal(active.redirects.length, 0);
  idle.close(); active.close();
});
