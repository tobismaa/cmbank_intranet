(() => {
  const el = id => document.getElementById(id);
  let preview = null, busy = false;
  window.addEventListener('beforeunload', event => {
    if (busy) { event.preventDefault(); event.returnValue = ''; }
  });
  const message = text => { el('hrCleanupMessage').textContent = text; };
  const updateButton = () => { el('executeHrCleanup').disabled = busy || !preview?.total || el('hrCleanupConfirmation').value !== 'DELETE HR DATA'; };
  const selection = el('hrCleanupSelection');
  const selectedCollections = () => Array.from(selection.querySelectorAll('input:checked'), input => input.value);
  const updateSelection = () => {
    selection.disabled = busy;
    el('previewHrCleanup').disabled = busy || !selectedCollections().length;
  };
  const invalidatePreview = () => {
    preview = null;
    el('hrCleanupCounts').replaceChildren();
    el('hrCleanupConfirmation').value = '';
    message('Selection changed. Preview the selected categories before deleting.');
    updateButton(); updateSelection();
  };
  selection.addEventListener('change', invalidatePreview);
  selection.querySelector('[data-select-all]').onclick = () => {
    if (busy) return;
    selection.querySelectorAll('input').forEach(input => { input.checked = true; });
    invalidatePreview();
  };
  selection.querySelector('[data-clear-all]').onclick = () => {
    if (busy) return;
    selection.querySelectorAll('input').forEach(input => { input.checked = false; });
    invalidatePreview();
  };
  updateSelection();
  const showCounts = counts => {
    selection.querySelectorAll('[data-cleanup-count]').forEach(badge => {
      const count = counts[badge.dataset.cleanupCount];
      if (!Number.isFinite(count)) return;
      badge.textContent = count.toLocaleString();
      badge.title = `${count.toLocaleString()} records`;
    });
  };
  const loadCounts = async () => {
    if (busy) return;
    busy = true; updateSelection(); updateButton();
    selection.querySelectorAll('[data-cleanup-count]').forEach(badge => { badge.textContent = '...'; });
    message('Loading category counts...');
    try {
      const result = await call({ action: 'counts' });
      if (!result.counts) throw new Error('Category counts are unavailable. Update the cleanup server and try again.');
      showCounts(result.counts);
      message('Record counts are shown before each category. Select the data to clean, then preview.');
    } catch (error) {
      selection.querySelectorAll('[data-cleanup-count]').forEach(badge => { badge.textContent = 'Unavailable'; });
      message(error.message || 'Unable to load counts. Close and reopen cleanup to retry.');
    } finally { busy = false; updateSelection(); updateButton(); }
  };
  el('openHrCleanup').onclick = () => {
    el('hrCleanupModal').classList.add('open');
    return loadCounts();
  };
  el('hrCleanupConfirmation').oninput = updateButton;
  const call = async data => {
    await window.firebaseReady;
    // The server works through a large batch per call (up to its own 540s budget), so give the
    // client enough time to wait for that response instead of timing out at the SDK's 70s default.
    return (await firebase.functions().httpsCallable('hrCleanup', { timeout: 540000 })(data)).data;
  };
  el('previewHrCleanup').onclick = async () => {
    if (busy) return;
    const collections = selectedCollections();
    if (!collections.length) { message('Select at least one data category.'); return; }
    busy = true; preview = null; updateButton();
    updateSelection();
    el('hrCleanupCounts').replaceChildren();
    el('hrCleanupConfirmation').value = '';
    message('Counting HR records. No data is being deleted.');
    try {
      const result = await call({ action: 'preview', collections });
      if (!Array.isArray(result.collections) || result.collections.length !== collections.length
        || result.collections.some(name => !collections.includes(name))
        || Object.keys(result.counts || {}).some(name => !collections.includes(name))) {
        throw new Error('The cleanup server must be updated to support selected categories. No data was deleted.');
      }
      preview = result;
      showCounts(preview.counts);
      for (const [name, count] of Object.entries(preview.counts)) {
        const row = document.createElement('p');
        row.textContent = `${Number(count).toLocaleString()} - ${name.replaceAll('_', ' ')}`;
        row.style.margin = '4px 0';
        el('hrCleanupCounts').append(row);
      }
      message(`${preview.total} records listed for deletion. Review the list before confirming.`);
    } catch (error) { message(error.message || 'Unable to preview HR data.'); }
    finally { busy = false; updateSelection(); updateButton(); }
  };
  el('executeHrCleanup').onclick = async () => {
    if (busy || !preview || el('hrCleanupConfirmation').value !== 'DELETE HR DATA') return;
    busy = true; updateButton(); updateSelection();
    try {
      let result;
      do {
        result = await call({ action: 'delete', jobId: preview.jobId, confirmation: 'DELETE HR DATA' });
        message(`Deleted ${result.deleted} of ${result.total} listed records. Keep this page open.`);
      } while (!result.done);
      message(`HR cleanup complete. ${result.deleted} records deleted. Login accounts and other applications were preserved.`);
      selection.querySelectorAll('[data-cleanup-count]').forEach(badge => { badge.textContent = 'Reopen to refresh'; });
      preview = null; el('hrCleanupConfirmation').value = '';
    } catch (error) {
      message(`Cleanup stopped: ${error.message || 'Request failed'}. Some records may already be deleted. Click the delete button again to resume this cleanup.`);
    } finally { busy = false; updateSelection(); updateButton(); }
  };
})();
