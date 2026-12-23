(() => {
  const el = id => document.getElementById(id);
  const confirmation = 'DELETE E-VOUCHER DATA';
  let preview = null, busy = false;
  const message = text => { el('voucherCleanupMessage').textContent = text; };
  const updateButton = () => { el('executeVoucherCleanup').disabled = busy || !preview?.total || el('voucherCleanupConfirmation').value !== confirmation; };
  window.addEventListener('beforeunload', event => { if (busy) { event.preventDefault(); event.returnValue = ''; } });
  const selection = el('voucherCleanupSelection');
  const selectedCollections = () => Array.from(selection.querySelectorAll('input:checked'), input => input.value);
  const updateSelection = () => {
    selection.disabled = busy;
    el('previewVoucherCleanup').disabled = busy || !selectedCollections().length;
  };
  const invalidatePreview = () => {
    preview = null;
    el('voucherCleanupCounts').replaceChildren();
    el('voucherCleanupConfirmation').value = '';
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
  el('openVoucherCleanup').onclick = () => {
    el('voucherCleanupModal').classList.add('open');
    return loadCounts();
  };
  el('voucherCleanupConfirmation').oninput = updateButton;
  const call = async data => {
    await window.firebaseReady;
    return (await firebase.functions().httpsCallable('voucherCleanup', { timeout: 540000 })(data)).data;
  };
  el('previewVoucherCleanup').onclick = async () => {
    if (busy) return;
    const collections = selectedCollections();
    if (!collections.length) { message('Select at least one data category.'); return; }
    busy = true; preview = null; updateButton();
    updateSelection();
    el('voucherCleanupCounts').replaceChildren();
    el('voucherCleanupConfirmation').value = '';
    message('Counting E-Voucher records. No data is being deleted.');
    try {
      const result = await call({ action: 'preview', collections });
      if (!Array.isArray(result.collections) || result.collections.length !== collections.length
        || result.collections.some(name => !collections.includes(name))
        || Object.keys(result.counts || {}).some(name => !collections.includes(name))) {
        throw new Error('The cleanup server must be updated to support selected categories. No data was deleted.');
      }
      preview = result;
      showCounts(preview.counts);
      Object.entries(preview.counts).forEach(([name, count]) => {
        const row = document.createElement('p');
        row.textContent = `${Number(count).toLocaleString()} - ${name.replaceAll('_', ' ')}`;
        row.style.margin = '4px 0';
        el('voucherCleanupCounts').append(row);
      });
      message(`${preview.total} records listed for deletion. Review the counts before confirming.`);
    } catch (error) { message(error.message || 'Unable to preview E-Voucher data.'); }
    finally { busy = false; updateSelection(); updateButton(); }
  };
  el('executeVoucherCleanup').onclick = async () => {
    if (busy || !preview || el('voucherCleanupConfirmation').value !== confirmation) return;
    busy = true; updateButton(); updateSelection();
    try {
      let result;
      do {
        result = await call({ action: 'delete', jobId: preview.jobId, confirmation });
        message(`Deleted ${result.deleted} of ${result.total} listed records. Keep this page open.`);
      } while (!result.done);
      message(`E-Voucher cleanup complete. ${result.deleted} records deleted. Users, departments and GL codes were preserved.`);
      selection.querySelectorAll('[data-cleanup-count]').forEach(badge => { badge.textContent = 'Reopen to refresh'; });
      preview = null; el('voucherCleanupConfirmation').value = '';
    } catch (error) {
      message(`Cleanup stopped: ${error.message || 'Request failed'}. Click delete again to resume this cleanup.`);
    } finally { busy = false; updateSelection(); updateButton(); }
  };
})();
