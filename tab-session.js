(function (global) {
  'use strict';
  if (global.CMBTabSession) return;
  const storageKey = 'cmb.auth.tab.v1';
  const idleMs = 15 * 60 * 1000;
  const warningMs = 60 * 1000;
  const base = new URL('.', document.currentScript.src);
  const loginUrl = new URL('index.html?login=1', base);
  const path = decodeURIComponent(location.pathname.slice(base.pathname.length)).replace(/^\/+/, '');
  const protectedPage = /^(?:hrms\/(?:hr|staff|admin)\/[^/]+\.html|support\/dashboard\.html|super-admin\/dashboard\.html|fms\/index\.html|mandate\/(?:cso|compliance)-dashboard\.html|e_voucher\/(?:dashboard|create-user|create-voucher|view-voucher)\.html|assets_manager\/index\.html|hrms\/create-user\.html)$/.test(path);
  const embedded = global.top !== global;
  const randomId = () => global.crypto.randomUUID ? global.crypto.randomUUID() : Array.from(global.crypto.getRandomValues(new Uint8Array(16)), value => value.toString(16).padStart(2, '0')).join('');
  const instance = randomId();
  let record = read();
  let channel = null;
  let redirecting = false;
  let readyDone = false;
  const preparations = new WeakMap();
  const signOutHandlers = new Set();
  let idleTimer = null;
  let warning = null;
  let expiring = false;
  let lastActivityWrite = 0;
  const initialVisibility = document.documentElement.style.visibility;
  if (protectedPage) document.documentElement.style.visibility = 'hidden';

  function read() {
    try {
      const value = JSON.parse(sessionStorage.getItem(storageKey));
      return value?.uid && value?.owner ? value : null;
    } catch { return null; }
  }
  function hasLogin(user) {
    const value = read();
    return !!value && (!Number.isFinite(value.lastActivity) || Date.now() - value.lastActivity < idleMs)
      && (!user || value.uid === (user.uid || user.id));
  }
  function hideWarning() { warning?.remove(); warning = null; }
  function stopIdle() { global.clearTimeout(idleTimer); idleTimer = null; hideWarning(); }
  function clear() {
    stopIdle();
    record = null;
    try { sessionStorage.removeItem(storageKey); } catch {}
  }
  function redirect() {
    if (!protectedPage || redirecting) return;
    redirecting = true;
    document.documentElement.style.visibility = 'hidden';
    location.replace(loginUrl.href);
  }
  function connect() {
    if (embedded || channel || !global.BroadcastChannel) return;
    try { channel = new BroadcastChannel('cmb.auth.tab.owner.v1'); } catch { return; }
    channel.onmessage = event => {
      const message = event.data;
      if (!message || message.instance === instance) return;
      if (message.type === 'claim' && readyDone && record?.owner === message.owner) {
        channel.postMessage({ type: 'occupied', owner: record.owner, target: message.instance, instance });
      }
      if (message.type === 'occupied' && message.target === instance && record?.owner === message.owner) {
        clear();
        redirect();
      }
    };
  }
  if (protectedPage && !hasLogin()) {
    if (record && Number.isFinite(record.lastActivity) && Date.now() - record.lastActivity >= idleMs) expire();
    else redirect();
  }
  connect();
  const ready = new Promise(resolve => {
    if (!record || embedded || !channel) { readyDone = true; resolve(); return; }
    // sessionStorage can be copied when a browser duplicates a tab. Keep only
    // the original tab's claim; the new tab must enter its own credentials.
    channel.postMessage({ type: 'claim', owner: record.owner, instance });
    global.setTimeout(() => { readyDone = true; resolve(); }, 120);
  });

  ready.then(() => {
    if (protectedPage && hasLogin() && !redirecting) document.documentElement.style.visibility = initialVisibility;
    checkIdle();
  });

  function registerSignOut(handler) {
    signOutHandlers.add(handler);
    return () => signOutHandlers.delete(handler);
  }
  function expire() {
    if (expiring) return;
    expiring = true;
    clear();
    document.documentElement.style.visibility = 'hidden';
    const url = new URL(loginUrl.href);
    url.searchParams.set('reason', 'idle');
    let navigated = false;
    const leave = () => { if (!navigated) { navigated = true; location.replace(url.href); } };
    const fallback = global.setTimeout(leave, 3000);
    Promise.allSettled(Array.from(signOutHandlers, handler => Promise.resolve().then(handler)))
      .finally(() => { global.clearTimeout(fallback); leave(); });
  }
  function showWarning() {
    if (warning || !document.body || embedded) return;
    warning = document.createElement('aside');
    warning.setAttribute('role', 'alert');
    warning.style.cssText = 'position:fixed;right:18px;bottom:18px;z-index:2147483646;width:310px;max-width:calc(100vw - 36px);box-sizing:border-box;padding:17px;border:1px solid #b7d4c0;border-radius:12px;background:#fff;color:#163e25;box-shadow:0 12px 42px #081c1033;font:13px/1.5 system-ui,sans-serif;';
    warning.innerHTML = '<strong style="font-size:14px">Session ending soon</strong><p style="margin:6px 0 12px;color:#526b5b">You have been inactive. You will be signed out in one minute.</p><button type="button" style="padding:8px 13px;border:0;border-radius:7px;background:#15803d;color:#fff;font:inherit;font-weight:700;cursor:pointer">Stay signed in</button>';
    warning.querySelector('button').addEventListener('click', event => touch(event));
    document.body.appendChild(warning);
  }
  function checkIdle() {
    if (expiring) return;
    const value = read();
    if (!value) { stopIdle(); return; }
    if (!Number.isFinite(value.lastActivity)) {
      value.lastActivity = Date.now();
      try { sessionStorage.setItem(storageKey, JSON.stringify(value)); } catch { clear(); redirect(); return; }
    }
    record = value;
    const elapsed = Date.now() - value.lastActivity;
    if (elapsed >= idleMs) { expire(); return; }
    if (embedded) return;
    global.clearTimeout(idleTimer);
    if (elapsed >= idleMs - warningMs) showWarning();
    else hideWarning();
    idleTimer = global.setTimeout(checkIdle, elapsed < idleMs - warningMs ? idleMs - warningMs - elapsed : idleMs - elapsed);
  }
  function touch(event) {
    if (event?.isTrusted === false || expiring) return;
    if (embedded) {
      try { global.top.CMBTabSession?.touch(event); } catch {}
      return;
    }
    const value = read();
    if (!value) return;
    const now = Date.now();
    if (Number.isFinite(value.lastActivity) && now - value.lastActivity >= idleMs) { expire(); return; }
    if (!warning && now - lastActivityWrite < 1000) return;
    value.lastActivity = now;
    lastActivityWrite = now;
    try { sessionStorage.setItem(storageKey, JSON.stringify(value)); }
    catch { clear(); redirect(); return; }
    checkIdle();
  }

  function grant(user) {
    if (!user?.uid && !user?.id) throw new Error('A successful login is required.');
    const value = { uid: user.uid || user.id, owner: randomId(), lastActivity: Date.now() };
    sessionStorage.setItem(storageKey, JSON.stringify(value));
    record = value;
    redirecting = false;
    expiring = false;
    checkIdle();
  }
  function prepareCompat(auth) {
    if (preparations.has(auth)) return preparations.get(auth);
    const preparation = (async () => {
      await ready;
      await auth.setPersistence('session');
      registerSignOut(() => auth.signOut());
      if (!hasLogin() || (auth.currentUser && !hasLogin(auth.currentUser))) {
        clear();
        await auth.signOut();
      }
      auth.onAuthStateChanged(user => { if (!user && !auth.currentUser) clear(); });
    })();
    preparations.set(auth, preparation);
    return preparation;
  }
  global.CMBTabSession = { ready, hasLogin, grant, clear, prepareCompat, registerSignOut, touch };
  for (const event of ['pointerdown', 'pointermove', 'keydown', 'wheel', 'touchstart', 'input']) global.addEventListener(event, touch, { passive: true, capture: true });
  global.addEventListener('focus', checkIdle);
  document.addEventListener('visibilitychange', checkIdle);
  global.addEventListener('pagehide', () => { stopIdle(); channel?.close(); channel = null; });
  global.addEventListener('pageshow', event => {
    if (!event.persisted) return;
    record = read();
    if (!record) redirect();
    connect();
    checkIdle();
  });
})(window);
