(() => {
  const dialog = document.createElement('dialog');
  dialog.className = 'rejection-reason-dialog';
  dialog.setAttribute('aria-labelledby', 'rejectionReasonTitle');
  dialog.innerHTML = '<div class="rejection-reason-heading"><h2 id="rejectionReasonTitle">Rejection reason</h2><button type="button" aria-label="Close rejection reason">&times;</button></div><p class="rejection-reason-customer"></p><div class="rejection-reason-content" tabindex="0"></div>';
  document.body.append(dialog);
  dialog.querySelector('button').addEventListener('click', () => dialog.close());
  dialog.addEventListener('click', event => {
    const bounds = dialog.getBoundingClientRect();
    if (event.target === dialog && (event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom)) dialog.close();
  });
  window.showRejectionReason = record => {
    if (!record) return;
    dialog.querySelector('.rejection-reason-customer').textContent = [record.customerName, record.accountNumber].filter(Boolean).join(' · ');
    const content = dialog.querySelector('.rejection-reason-content');
    content.replaceChildren();
    const legacyNote = String(record.complianceNote || '').trim();
    const hasStructuredReasons = Array.isArray(record.rejectionReasons) && record.rejectionReasons.length > 0;
    const reasons = hasStructuredReasons ? record.rejectionReasons : legacyNote.split(/\r?\n/).filter(line => line.trim());
    dialog.querySelector('h2').textContent = 'Rejection reasons';
    if(reasons.length) {
      const list = document.createElement('ol');
      list.className = 'rejection-reason-list';
      reasons.forEach(reason => {
        const item = document.createElement('li');
        item.textContent = reason;
        list.append(item);
      });
      content.append(list);
    } else {
      content.textContent = 'No reason supplied.';
    }
    if(hasStructuredReasons && record.rejectionAdditionalNote) {
      const note = document.createElement('div');
      note.className = 'rejection-additional-note';
      const label = document.createElement('strong');
      label.textContent = 'Additional note';
      const text = document.createElement('p');
      text.textContent = record.rejectionAdditionalNote;
      note.append(label, text);
      content.append(note);
    }
    dialog.showModal();
    content.scrollTop = 0;
  };
})();
