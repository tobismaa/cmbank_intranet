(() => {
  const $ = id => document.getElementById(id), MB = 1024 * 1024;
  const labels = { fms: 'File Management', mandate: 'Mandate' };
  async function call(action, data = {}) {
    await window.firebaseReady;
    return (await firebase.functions().httpsCallable('fmsApi')({ action, ...data })).data;
  }
  async function load() {
    const rows = $('limitRows'), message = $('limitsMessage');
    rows.textContent = 'Loading…'; message.textContent = '';
    try {
      const result = await call('limitsGet'); rows.replaceChildren();
      Object.keys(labels).forEach(key => {
        const label = document.createElement('label'), name = document.createElement('span'), input = document.createElement('input'), unit = document.createElement('em');
        name.textContent = labels[key]; unit.textContent = 'MB';
        input.type = 'number'; input.required = true; input.min = result.minMb; input.max = result.maxMb; input.step = 'any'; input.dataset.limitApp = key; input.value = +(result.limits[key] / MB).toFixed(1);
        input.setAttribute('aria-label', labels[key] + ' maximum file size in MB');
        label.append(name, input, unit); rows.append(label);
      });
    } catch (error) { rows.textContent = error.message || 'Unable to load upload limits.'; }
  }
  $('openLimits').onclick = () => { $('limitsModal').classList.add('open'); load(); };
  $('limitsForm').onsubmit = async event => {
    event.preventDefault(); const button = event.currentTarget.querySelector('button[type=submit]'), message = $('limitsMessage');
    button.disabled = true; message.textContent = 'Saving…';
    try {
      const limits = {}; document.querySelectorAll('[data-limit-app]').forEach(input => { limits[input.dataset.limitApp] = input.value; });
      await call('limitsSave', { limits }); message.textContent = 'Upload limits saved.';
    } catch (error) { message.textContent = error.message || 'Unable to save upload limits.'; }
    finally { button.disabled = false; }
  };
})();