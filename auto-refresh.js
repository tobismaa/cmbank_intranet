(() => {
  // Watch the actual page files, so Hostinger uploads need no release marker.
  const urls = [...new Set([
    location.href.split('#')[0],
    ...Array.from(document.querySelectorAll('script[src],link[rel="stylesheet"][href]'), node => node.src || node.href)
  ])].filter(value => new URL(value).origin === location.origin);
  const baseline = new Map();
  let checking = false;
  let pending = null;
  let reloading = false;
  async function fingerprint(url) {
    const response = await fetch(url, { method: 'HEAD', cache: 'no-store', credentials: 'same-origin', signal: AbortSignal.timeout(10000) });
    if (!response.ok) throw new Error('File unavailable');
    const etag = response.headers.get('etag');
    const modified = response.headers.get('last-modified');
    if (!etag && !modified) throw new Error('File version unavailable');
    return [etag, modified, response.headers.get('content-length')].join('|');
  }
  function busy() {
    return window.fmsIsBusy?.() || document.hidden || document.querySelector('dialog[open], .modal.open, .document-preview-modal.open, .decision-confirm-modal.open') ||
      document.activeElement?.matches('input, textarea, select, [contenteditable="true"]') ||
      (typeof savingMandate !== 'undefined' && savingMandate) ||
      (typeof savingDecision !== 'undefined' && savingDecision);
  }
  async function check() {
    if (checking || reloading || document.hidden) return;
    checking = true;
    try {
      const results = await Promise.allSettled(urls.map(async url => [url, await fingerprint(url)]));
      // Do not refresh while an upload temporarily leaves files unavailable.
      if (results.some(result => result.status === 'rejected')) return;
      const versions = results.map(result => result.value);
      if (!baseline.size) { versions.forEach(([url, value]) => baseline.set(url, value)); return; }
      const changed = versions.filter(([url, value]) => baseline.get(url) !== value);
      if (!changed.length) { pending = null; return; }
      const signature = JSON.stringify(changed);
      // Require the same changed versions on two checks before refreshing.
      if (pending !== signature) { pending = signature; return; }
      if (busy()) return;
      // Revalidate cached assets as well as the HTML page.
      const refreshed = await Promise.allSettled(urls.map(async url => {
        const response = await fetch(url, { cache: 'reload', credentials: 'same-origin', signal: AbortSignal.timeout(15000) });
        if (!response.ok) throw new Error('Refresh unavailable');
        await response.arrayBuffer();
      }));
      if (refreshed.some(result => result.status === 'rejected') || busy()) return;
      reloading = true;
      location.reload();
    } catch {
      // Keep the current dashboard usable during connectivity failures.
    } finally { checking = false; }
  }
  check();
  setInterval(check, 30000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) check(); });
})();
