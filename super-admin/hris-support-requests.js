(function () {
  const $ = id => document.getElementById(id);
  let requests = [];

  async function db() {
    await window.firebaseReady;
    if (!window.firebaseDb || !window.firebaseAuth?.currentUser) throw new Error('Your session has ended.');
    return window.firebaseDb;
  }

  const buttonStyle = 'padding:8px 14px;border-radius:8px;font-family:inherit;font-size:11px;font-weight:700;cursor:pointer;border:1px solid #cfe2d4;background:#f7fbf8;color:#176448';
  const primaryButtonStyle = buttonStyle + ';background:#176448;border-color:#176448;color:#fff';

  function escapeHtml(value) {
    return String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  }

  function formatDate(value) {
    const date = value ? new Date(value) : null;
    return date && !Number.isNaN(date.getTime()) ? date.toLocaleString() : '';
  }

  function render() {
    const filter = $('supportStatusFilter').value;
    const list = $('supportRequestsList');
    const visible = requests.filter(request => filter === 'all' || (request.status || 'open') === filter);
    if (!visible.length) {
      list.textContent = requests.length ? 'No requests match this filter.' : 'No support requests yet.';
      return;
    }
    list.innerHTML = visible.map(request => {
      const resolved = request.status === 'resolved';
      const resolvedText = resolved && request.resolved_at ? ` • Resolved ${escapeHtml(formatDate(request.resolved_at))}` : '';
      return `<article data-support-open="${escapeHtml(request.id)}" style="border:1px solid #dfe8dd;border-radius:12px;padding:16px 18px;margin-bottom:12px;display:grid;gap:8px;background:#fff;cursor:pointer;font-family:inherit;box-shadow:0 1px 4px rgba(28,61,43,.05)">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:10px">
          <strong style="font-size:14px;color:#17643f">${escapeHtml(request.subject || 'No subject')}</strong>
          <span style="font-size:10px;font-weight:700;border-radius:999px;padding:3px 10px;white-space:nowrap;${resolved ? 'color:#166534;background:#dcfce7' : 'color:#92400e;background:#fef3c7'}">${resolved ? 'Resolved' : 'Open'}</span>
        </div>
        <p style="margin:0;white-space:pre-wrap;color:#334155;font-size:12px;line-height:1.5">${escapeHtml(request.message || '')}</p>
        <small style="color:#6b7f70;font-size:10px;line-height:1.4">From ${escapeHtml(request.sender_name || request.sender_email || 'Unknown')} (${escapeHtml(request.sender_email || '')})${request.organization_name ? ` • ${escapeHtml(request.organization_name)}` : ''} • Sent ${escapeHtml(formatDate(request.created_at))}${resolvedText}</small>
        <div><button type="button" style="${resolved ? buttonStyle : primaryButtonStyle}" data-support-toggle="${escapeHtml(request.id)}" data-next-status="${resolved ? 'open' : 'resolved'}">${resolved ? 'Reopen' : 'Mark resolved'}</button></div>
      </article>`;
    }).join('');
  }

  async function loadRequests() {
    const message = $('supportRequestsMessage');
    const list = $('supportRequestsList');
    message.textContent = '';
    list.textContent = 'Loading...';
    try {
      const firestore = await db();
      const snap = await firestore.collection('support_requests').get();
      requests = snap.docs
        .map(doc => ({ id: doc.id, ...doc.data() }))
        .sort((a, b) => String(b.created_at || '').localeCompare(String(a.created_at || '')));
      render();
    } catch (error) {
      list.textContent = '';
      message.textContent = error.message || 'Unable to load support requests.';
    }
  }

  async function setStatus(id, status) {
    const message = $('supportRequestsMessage');
    try {
      const firestore = await db();
      const now = new Date().toISOString();
      await firestore.collection('support_requests').doc(id).update({
        status,
        resolved_at: status === 'resolved' ? now : null,
        updated_at: now
      });
      await loadRequests();
    } catch (error) {
      message.textContent = error.message || 'Unable to update this request.';
    }
  }

  async function sendReply(id) {
    const input = $('supportReplyInput');
    const text = String(input?.value || '').trim();
    if (!text) {
      alert('Write a response before sending.');
      return;
    }
    try {
      const firestore = await db();
      const current = requests.find(request => request.id === id);
      const now = new Date().toISOString();
      const reply = { message: text, sender_name: window.firebaseAuth.currentUser.email || 'Super Admin', created_at: now };
      await firestore.collection('support_requests').doc(id).update({
        replies: [...(current?.replies || []), reply],
        updated_at: now
      });
      await loadRequests();
      openModal(id);
    } catch (error) {
      alert(error.message || 'Unable to send this response.');
    }
  }

  function bubble(name, text, time, mine) {
    const align = mine ? 'end' : 'start';
    return `<div style="justify-self:${align};max-width:80%;display:grid;gap:3px">
      <small style="color:#6b7f70;font-size:10px;text-align:${mine ? 'right' : 'left'}">${escapeHtml(name)}</small>
      <div style="background:${mine ? '#dff4e5' : '#fff'};border:1px solid ${mine ? '#bfe3c9' : '#dfe8dd'};border-radius:${mine ? '12px 12px 2px 12px' : '12px 12px 12px 2px'};padding:10px 13px;white-space:pre-wrap;font-size:12px;line-height:1.5;color:#1f3a2a">${escapeHtml(text)}</div>
      <small style="color:#94a3b8;font-size:9px;text-align:${mine ? 'right' : 'left'}">${escapeHtml(formatDate(time))}</small>
    </div>`;
  }

  function ensureModal() {
    let modal = $('supportReplyModal');
    if (modal) return modal;
    modal = document.createElement('div');
    modal.id = 'supportReplyModal';
    modal.style.cssText = 'display:none;position:fixed;inset:0;background:rgba(15,23,42,.45);z-index:1000;align-items:center;justify-content:center;padding:20px';
    modal.innerHTML = `<div style="background:#fff;border-radius:14px;width:min(640px,100%);max-height:90vh;display:flex;flex-direction:column;overflow:hidden;box-shadow:0 24px 70px rgba(18,58,39,.25);font-family:inherit;color:#315b44">
      <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;padding:16px 20px;border-bottom:1px solid #dfe8dd">
        <strong id="supportReplyTitle" style="font-size:15px;color:#17643f"></strong>
        <button type="button" id="supportReplyClose" aria-label="Close" style="width:30px;height:30px;border:1px solid #d7e4d9;border-radius:8px;background:#fff;color:#315b44;font-size:18px;line-height:1;cursor:pointer">&times;</button>
      </div>
      <div id="supportReplyThread" style="padding:16px 20px;overflow-y:auto;display:grid;gap:12px;flex:1;background:#f7fbf8"></div>
      <div style="padding:14px 20px;border-top:1px solid #dfe8dd;display:grid;gap:10px">
        <textarea id="supportReplyInput" rows="3" placeholder="Write a response to HR" style="padding:10px;border:1px solid #d5e2d8;border-radius:8px;font-family:inherit;font-size:12px;resize:vertical;box-sizing:border-box;width:100%"></textarea>
        <div style="display:flex;justify-content:flex-end;gap:8px">
          <button type="button" id="supportReplyCancel" style="${buttonStyle}">Close</button>
          <button type="button" id="supportReplySend" style="${primaryButtonStyle}">Send response</button>
        </div>
      </div>
    </div>`;
    document.body.appendChild(modal);
    modal.addEventListener('click', event => {
      if (event.target === modal || event.target.closest('#supportReplyClose, #supportReplyCancel')) closeModal();
    });
    $('supportReplySend').addEventListener('click', () => sendReply(modal.dataset.requestId));
    return modal;
  }

  function openModal(id) {
    const request = requests.find(item => item.id === id);
    if (!request) return;
    const modal = ensureModal();
    modal.dataset.requestId = id;
    const resolved = request.status === 'resolved';
    $('supportReplyTitle').textContent = request.subject || 'No subject';
    const thread = $('supportReplyThread');
    thread.innerHTML = bubble(request.sender_name || request.sender_email || 'HR', request.message || '', request.created_at, false)
      + (request.replies || []).map(reply => bubble(reply.sender_name || 'Super Admin', reply.message || '', reply.created_at, true)).join('')
      + `<small style="text-align:center;color:#6b7f70;font-size:10px">${resolved ? 'Resolved' : 'Open'}</small>`;
    $('supportReplyInput').value = '';
    modal.style.display = 'flex';
    thread.scrollTop = thread.scrollHeight;
  }

  function closeModal() {
    const modal = $('supportReplyModal');
    if (modal) modal.style.display = 'none';
  }

  $('supportStatusFilter').addEventListener('change', render);
  $('supportRequestsList').addEventListener('click', event => {
    const button = event.target.closest('[data-support-toggle]');
    if (button) {
      setStatus(button.dataset.supportToggle, button.dataset.nextStatus);
      return;
    }
    const card = event.target.closest('[data-support-open]');
    if (card) openModal(card.dataset.supportOpen);
  });
  document.querySelector('[data-hris-tab="support"]')?.addEventListener('click', loadRequests);
})();
