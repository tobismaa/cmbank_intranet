(() => {
  const $ = id => document.getElementById(id), GB = 1024 ** 3;
  const gb = bytes => +(bytes / GB).toFixed(3);
  async function call(action, data = {}) {
    await window.firebaseReady;
    return (await firebase.functions().httpsCallable('fmsApi')({ action, ...data })).data;
  }
  function summary() {
    const total = [...document.querySelectorAll('[data-storage-app]')].reduce((sum, input) => sum + (Number(input.value) || 0), 0);
    $('storageSummary').textContent = 'Total allocated across applications: ' + +total.toFixed(3) + ' GB';
  }
  async function load() {
    const rows = $('storageRows'), message = $('storageMessage');
    rows.textContent = 'Loading…'; message.textContent = '';
    try {
      const result = await call('storageGet'); rows.replaceChildren();
      result.apps.forEach(app => {
        const label = document.createElement('label'), name = document.createElement('span'), input = document.createElement('input');
        name.textContent = app.label; input.type = 'number'; input.min = '0'; input.step = 'any'; input.required = true; input.dataset.storageApp = app.key; input.value = gb(app.bytes);
        input.setAttribute('aria-label', app.label + ' storage in GB'); input.oninput = summary;
        const unit = document.createElement('em'); unit.textContent = 'GB';
        label.append(name, input, unit);
        if (app.key === 'fms') { const note = document.createElement('small'); note.textContent = gb(result.fmsAllocatedBytes) + ' GB given to departments · ' + gb(result.fmsUsedBytes) + ' GB in use'; label.append(note); }
        rows.append(label);
      });
      summary();
    } catch (error) { rows.textContent = error.message || 'Unable to load storage allocation.'; }
  }
  $('openStorage').onclick = () => { $('storageModal').classList.add('open'); load(); };
  $('storageForm').onsubmit = async event => {
    event.preventDefault(); const button = event.currentTarget.querySelector('button[type=submit]'), message = $('storageMessage');
    button.disabled = true; message.textContent = 'Saving…';
    try {
      const apps = {}; document.querySelectorAll('[data-storage-app]').forEach(input => { apps[input.dataset.storageApp] = input.value; });
      await call('storageSave', { apps }); message.textContent = 'Storage allocation saved.';
    } catch (error) { message.textContent = error.message || 'Unable to save storage allocation.'; }
    finally { button.disabled = false; }
  };
})();
