(function (global) {
  'use strict';
  if (global.CMBActionBusy) return;

  const minMs = 400;
  const maxMs = 30000;
  const excluded = 'aside, nav, [role="tab"], [role="tablist"], [data-tab], [data-hris-tab], [data-tab-target], [data-no-busy], .close, .close-btn, .hamburger, .sidebar-toggle, #logout';
  const actionSelector = 'button, .quick-actions-row a';
  const active = new Map();
  let pending = 0;

  const style = document.createElement('style');
  style.textContent = `
    .cmb-action-busy { pointer-events: none; cursor: wait; }
    .cmb-action-busy::before { content: ''; display: inline-block; width: 11px; height: 11px; margin-right: 7px; border: 2px solid currentColor; border-right-color: transparent; border-radius: 50%; vertical-align: -1px; animation: cmb-action-spin .7s linear infinite; }
    @keyframes cmb-action-spin { to { transform: rotate(360deg); } }
  `;
  document.head.appendChild(style);

  function track(result) {
    if (!result || typeof result.then !== 'function') return result;
    pending++;
    const done = () => { pending = Math.max(0, pending - 1); };
    result.then(done, done);
    return result;
  }

  function wrapMethods(proto, names) {
    if (!proto) return;
    names.forEach(name => {
      const original = proto[name];
      if (typeof original !== 'function' || original.__cmbTracked) return;
      const wrapped = function (...args) { return track(original.apply(this, args)); };
      wrapped.__cmbTracked = true;
      proto[name] = wrapped;
    });
  }

  const firestore = global.firebase?.firestore;
  if (firestore) {
    wrapMethods(firestore.Query?.prototype, ['get']);
    wrapMethods(firestore.CollectionReference?.prototype, ['get', 'add']);
    wrapMethods(firestore.DocumentReference?.prototype, ['get', 'set', 'update', 'delete']);
    wrapMethods(firestore.WriteBatch?.prototype, ['commit']);
    wrapMethods(firestore.Firestore?.prototype, ['runTransaction']);
  }
  const nativeFetch = global.fetch;
  if (nativeFetch && !nativeFetch.__cmbTracked) {
    global.fetch = function (...args) { return track(nativeFetch.apply(this, args)); };
    global.fetch.__cmbTracked = true;
  }

  function stop(button) {
    const entry = active.get(button);
    if (!entry) return;
    clearInterval(entry.timer);
    active.delete(button);
    button.classList.remove('cmb-action-busy');
    button.removeAttribute('aria-busy');
  }

  function start(button, navigation) {
    if (active.has(button)) return;
    const startedAt = Date.now();
    const entry = { timer: null };
    button.classList.add('cmb-action-busy');
    button.setAttribute('aria-busy', 'true');
    entry.timer = setInterval(() => {
      const elapsed = Date.now() - startedAt;
      if (elapsed >= maxMs || (!navigation && pending === 0 && elapsed >= minMs)) stop(button);
    }, 100);
    active.set(button, entry);
  }

  function actionTarget(event) {
    const target = event.target?.closest?.(actionSelector);
    if (!target || target.disabled || target.matches(excluded) || target.closest(excluded)) return null;
    return target;
  }

  function isNavigation(link) {
    const href = link.getAttribute('href') || '';
    return link.tagName === 'A' && href !== '' && !href.startsWith('#') && !href.startsWith('javascript:') && link.target !== '_blank';
  }

  document.addEventListener('click', event => {
    const target = actionTarget(event);
    if (target) start(target, isNavigation(target));
  }, true);

  document.addEventListener('click', event => {
    if (!event.defaultPrevented) return;
    const target = actionTarget(event);
    if (target) stop(target);
  });

  global.CMBActionBusy = { track };
})(window);
