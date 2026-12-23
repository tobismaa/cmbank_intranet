(() => {
  const el = id => document.getElementById(id);
  let preview = null, busy = false;
  window.addEventListener('beforeunload', event => {
    if (busy) { event.preventDefault(); event.returnValue = ''; }
  });
  const message = text => { el('hrCleanupMessage').textContent = text; };
  const updateButton = () => { el('executeHrCleanup').disabled = busy || !preview?.total || el('hrCleanupConfirmation').value !== 'DELETE HR DATA'; };
  el('openHrCleanup').onclick = () => el('hrCleanupModal').classList.add('open');
  el('hrCleanupConfirmation').oninput = updateButton;
  const call = async data => {
    await window.firebaseReady;
    return (await firebase.functions().httpsCallable('hrCleanup')(data)).data;
  };
  el('previewHrCleanup').onclick = async () => {
    busy = true; preview = null; updateButton();
    el('previewHrCleanup').disabled = true;
    el('hrCleanupCounts').replaceChildren();
    el('hrCleanupConfirmation').value = '';
    message('Counting HR records. No data is being deleted.');
    try {
      preview = await call({ action: 'preview' });
      for (const [name, count] of Object.entries(preview.counts)) {
        const row = document.createElement('p');
        row.textContent = `${name.replaceAll('_', ' ')}: ${count}`;
        row.style.margin = '4px 0';
        el('hrCleanupCounts').append(row);
      }
      message(`${preview.total} records listed for deletion. Review the list before confirming.`);
    } catch (error) { message(error.message || 'Unable to preview HR data.'); }
    finally { busy = false; el('previewHrCleanup').disabled = false; updateButton(); }
  };
  el('executeHrCleanup').onclick = async () => {
    if (busy || !preview || el('hrCleanupConfirmation').value !== 'DELETE HR DATA') return;
    busy = true; updateButton(); el('previewHrCleanup').disabled = true;
    try {
      let result;
      do {
        result = await call({ action: 'delete', jobId: preview.jobId, confirmation: 'DELETE HR DATA' });
        message(`Deleted ${result.deleted} of ${result.total} listed records. Keep this page open.`);
      } while (!result.done);
      message(`HR cleanup complete. ${result.deleted} records deleted. Login accounts and other applications were preserved.`);
      preview = null; el('hrCleanupConfirmation').value = '';
    } catch (error) {
      message(`Cleanup stopped: ${error.message || 'Request failed'}. Some records may already be deleted. Click the delete button again to resume this cleanup.`);
    } finally { busy = false; el('previewHrCleanup').disabled = false; updateButton(); }
  };
})();
