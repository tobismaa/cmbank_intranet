(() => {
  const host = document.createElement('div');
  const root = host.attachShadow({mode:'open'});
  root.innerHTML = `<style>
    *{box-sizing:border-box}dialog{font:14px/1.5 'Segoe UI',sans-serif;color:#183d2c;width:min(370px,calc(100vw - 28px));max-height:calc(100dvh - 32px);overflow:auto;margin:auto;padding:0;border:1px solid #d7e6dc;border-radius:16px;background:#fff;box-shadow:0 24px 80px #06281f40}dialog::backdrop{background:#06281f70;backdrop-filter:blur(3px)}
    header{display:flex;align-items:center;gap:11px;padding:18px 18px 0}.icon{display:grid;place-items:center;width:36px;height:36px;border-radius:10px;background:#e8f4ed;color:#146642;font-size:22px;font-weight:700;flex-shrink:0}h2{font-size:16px;line-height:1.3;margin:0;letter-spacing:-.2px}.caption{display:block;font-size:10px;letter-spacing:.1em;color:#789082;text-transform:uppercase;margin-bottom:3px}p{margin:13px 18px 18px;font-size:13px;color:#556d5f;white-space:pre-wrap;overflow-wrap:anywhere}footer{display:flex;justify-content:flex-end;gap:8px;padding:12px 18px;background:#f6f9f7;border-top:1px solid #e7eee9}button{font:600 12px/1.4 'Segoe UI',sans-serif;cursor:pointer;border-radius:8px;padding:8px 15px;border:1px solid #d5e2d9;background:#fff;color:#456252;min-height:36px}button:hover{background:#eaf2ed}.confirm{background:#126b49;border-color:#126b49;color:#fff}.confirm:hover{background:#0d5238}button:focus-visible{outline:3px solid #c1a054;outline-offset:2px}
    dialog[data-kind="error"] .icon{color:#b42318;background:#fff0ed}dialog[data-kind="warning"] .icon{color:#966718;background:#fff5dc}dialog[data-kind="success"] .icon{color:#146642;background:#e8f4ed}button[hidden]{display:none}
  </style><dialog aria-labelledby="confirm-title" aria-describedby="confirm-message"><header><span class="icon" aria-hidden="true">?</span><div><span class="caption">E-Voucher</span><h2 id="confirm-title">Confirm action</h2></div></header><p id="confirm-message"></p><footer><button class="cancel" autofocus>Cancel</button><button class="confirm">Confirm</button></footer></dialog>`;
  document.body.append(host);
  const dialog = root.querySelector('dialog');
  let resolvePending = null, previousFocus = null, activeKind = null;
  const queue = [];
  const finish = result => {
    if (!resolvePending) return;
    const resolve = resolvePending;
    resolvePending = null;
    activeKind = null;
    dialog.close();
    if (previousFocus?.isConnected) previousFocus.focus();
    resolve(result);
    // Let the native close event finish before displaying the next message.
    setTimeout(showNext, 0);
  };
  root.querySelector('.cancel').onclick = () => finish(false);
  root.querySelector('.confirm').onclick = () => finish(true);
  dialog.addEventListener('cancel', event => {event.preventDefault();finish(false);});
  dialog.addEventListener('close', () => {if(!dialog.open && resolvePending)finish(false);});
  function showNext() {
    if (resolvePending || !queue.length) return;
    const item = queue.shift();
    activeKind = item.kind;
    previousFocus = document.activeElement;
    resolvePending = item.resolve;
    dialog.dataset.kind = item.kind;
    root.getElementById('confirm-title').textContent = ({confirm:'Confirm action',error:'Unable to complete action',warning:'Please check',success:'Action completed',info:'Notification'})[item.kind];
    root.querySelector('.icon').textContent = ({confirm:'?',error:'!',warning:'!',success:'\u2713',info:'i'})[item.kind];
    root.getElementById('confirm-message').textContent = item.message;
    const cancel = root.querySelector('.cancel');
    const primary = root.querySelector('.confirm');
    cancel.hidden = item.kind !== 'confirm';
    primary.textContent = item.kind === 'confirm' ? 'Confirm' : 'OK, got it';
    dialog.setAttribute('role', item.kind === 'confirm' ? 'dialog' : 'alertdialog');
    dialog.showModal();
    (item.kind === 'confirm' ? cancel : primary).focus();
  }
  function enqueue(message, kind) {
    return new Promise(resolve => {queue.push({message:String(message),kind,resolve});showNext();});
  }
  window.evConfirm = message => {
    // A second click must not start a second submission while confirmation is open.
    if (activeKind === 'confirm' || queue.some(item => item.kind === 'confirm')) return Promise.resolve(false);
    return enqueue(message, 'confirm');
  };
  window.evAlert = (message, kind) => {
    const text = String(message);
    kind = kind || (/error|failed|failure|unable|could not|cannot|not found|denied|\u274c/i.test(text) ? 'error' : /success|successfully|submitted|saved|completed|\u2705/i.test(text) ? 'success' : /please|warning|required|must|select|choose|enter|upload|invalid|missing|\u26a0/i.test(text) ? 'warning' : 'info');
    return enqueue(text, kind);
  };
})();
