(() => {
  const noteLabel = document.getElementById('reviewNote').closest('label');
  const panel = document.createElement('section');
  panel.className = 'rejection-picker';
  panel.innerHTML = `<label id="rejectionReasonsLabel">Rejection reasons</label>
    <details class="rejection-dropdown">
      <summary id="rejectionReasonSelect">Loading saved reasons...</summary>
      <div class="rejection-options" role="group" aria-labelledby="rejectionReasonsLabel"></div>
    </details>
    <small>Select one or more reasons for rejecting this mandate.</small>
    <ul class="selected-rejection-reasons" aria-label="Selected rejection reasons"></ul>
    <p id="rejectionReasonMessage" role="status"></p>`;
  noteLabel.before(panel);
  const dialog = document.createElement('dialog');
  dialog.className = 'rejection-reason-dialog rejection-picker';
  dialog.setAttribute('aria-labelledby', 'addRejectionReasonTitle');
  dialog.innerHTML = `<h2 id="addRejectionReasonTitle">Add Rejection Reason</h2>
    <form id="newRejectionReasonFields">
      <label for="newRejectionReason">New rejection reason</label>
      <textarea id="newRejectionReason" rows="2" maxlength="500" placeholder="Enter a reason to save for future reviews"></textarea>
      <button type="submit" id="saveRejectionReason">Save reason</button>
      <button type="button" id="cancelRejectionReason">Cancel</button>
      <p role="status"></p>
    </form>`;
  document.body.append(dialog);
  const select = panel.querySelector('summary');
  const dropdown = panel.querySelector('details');
  const options = panel.querySelector('.rejection-options');
  const list = panel.querySelector('ul');
  const fields = dialog.querySelector('form');
  const input = dialog.querySelector('textarea');
  input.setAttribute('autocapitalize', 'sentences');
  input.addEventListener('input', () => {
    const start = input.selectionStart;
    const end = input.selectionEnd;
    const value = input.value.replace(/^(\s*)(\S)/u, (_, space, first) => space + first.toUpperCase());
    if(value !== input.value) {
      input.value = value;
      input.setSelectionRange(start, end);
    }
  });
  const message = panel.querySelector('[role="status"]');
  const dialogMessage = dialog.querySelector('[role="status"]');
  const save = dialog.querySelector('#saveRejectionReason');
  const cancel = dialog.querySelector('#cancelRejectionReason');
  let saved = [], selected = [], loading = true;
  function render() {
    select.textContent = loading ? 'Loading saved reasons...' : selected.length ? `${selected.length} reason${selected.length === 1 ? '' : 's'} selected` : 'Select rejection reasons';
    options.replaceChildren();
    [...saved].sort((a,b)=>a.localeCompare(b)).forEach(reason => {
      const label = document.createElement('label');
      const checkbox = document.createElement('input');
      checkbox.type = 'checkbox';
      checkbox.checked = selected.includes(reason);
      const text = document.createElement('span');
      text.textContent = reason;
      checkbox.onchange = () => {
        selected = checkbox.checked ? [...selected, reason] : selected.filter(item=>item!==reason);
        const index = [...options.querySelectorAll('input')].indexOf(checkbox);
        render();
        options.querySelectorAll('input')[index]?.focus();
      };
      label.append(checkbox, text);
      options.append(label);
    });
    const addOption = document.createElement('button');
    addOption.type = 'button';
    addOption.textContent = 'Add Rejection Reason';
    addOption.disabled = loading;
    addOption.onclick = () => {
      dropdown.open = false;
      dialogMessage.textContent = '';
      dialog.showModal();
      input.focus();
    };
    options.append(addOption);
    list.replaceChildren();
    selected.forEach(reason => {
      const row = document.createElement('li');
      const text = document.createElement('span');
      text.textContent = reason;
      const remove = document.createElement('button');
      remove.type = 'button';
      remove.textContent = 'Remove';
      remove.setAttribute('aria-label', 'Remove reason: ' + reason);
      remove.onclick = () => { selected = selected.filter(item=>item!==reason); render(); select.focus(); };
      row.append(text, remove);
      list.append(row);
    });
  }
  document.addEventListener('click', event => {
    if(!dropdown.contains(event.target)) dropdown.open = false;
  });
  dropdown.addEventListener('keydown', event => {
    if(event.key === 'Escape') { dropdown.open = false; select.focus(); event.stopPropagation(); }
  });
  cancel.onclick = () => dialog.close();
  dialog.addEventListener('cancel', event => { if(save.disabled) event.preventDefault(); });
  dialog.addEventListener('close', () => { input.value = ''; dialogMessage.textContent = ''; select.focus(); });
  fields.onsubmit = async event => {
    event.preventDefault();
    if(save.disabled) return;
    if(!input.value.trim()) { dialogMessage.textContent = 'Enter a rejection reason.'; input.focus(); return; }
    save.disabled = true;
    cancel.disabled = true;
    dialogMessage.textContent = 'Saving reason...';
    try {
      const reason = await window.mandateStore.addRejectionReason(input.value);
      if(!saved.includes(reason)) saved.push(reason);
      loading = false;
      render();
      dialog.close();
      input.value = '';
      message.textContent = 'Reason saved. You can now select it from the dropdown.';
      select.focus();
    } catch(error) { dialogMessage.textContent = error.message || 'Unable to save the reason. Please try again.'; }
    finally { save.disabled = false; cancel.disabled = false; }
  };
  window.mandateRejectionPicker = {
    reset() { selected = []; dropdown.open = false; if(dialog.open) dialog.close(); input.value = ''; message.textContent = ''; render(); },
    reasons() { return [...selected]; },
    requireSelection() { message.textContent = 'Select at least one rejection reason before rejecting this mandate.'; select.focus(); }
  };
  window.mandateStore.subscribeRejectionReasons(reasons => { saved = reasons; loading = false; render(); }, () => {
    loading = false;
    render();
    message.textContent = 'Unable to load saved reasons. Refresh the page to try again.';
  });
})();
