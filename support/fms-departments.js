(() => {
  const panel = document.getElementById('supportFms');
  panel.innerHTML = `<div class="fms-shell"><div class="fms-top"><div><h2>FMS departments</h2><p>Create department workspaces, set storage and manage passwords.</p></div><div class="fms-top-actions"><button type="button" id="refreshFmsDepartments" class="quiet-button">Refresh</button><button type="button" id="createFmsDepartment" class="primary-button">+ Create department</button></div></div><div id="fmsPool" class="fms-pool" hidden></div><p class="fms-help"><b>Tip:</b> assign File Management access under User access. Each department has one password manager, chosen when you manage the department. Staff also need the department password.</p><p id="fmsSupportMessage" role="status"></p><div id="fmsDepartmentList" class="fms-grid"></div></div>`;
  const dialog = document.createElement('dialog'); dialog.id = 'fmsDepartmentDialog'; dialog.setAttribute('aria-labelledby', 'fmsDepartmentDialogTitle');
  dialog.innerHTML = `<form id="fmsDepartmentForm"><h2 id="fmsDepartmentDialogTitle">Create department</h2><label>Department name<input name="departmentName" required maxlength="80" autocomplete="off"></label><label id="fmsPasswordLabel">Department password<input name="departmentPassword" type="password" minlength="8" maxlength="128" autocomplete="new-password"></label><p id="fmsPasswordHint">Use at least 8 characters. Share this password with the department.</p><label>Storage allocation (GB)<input name="departmentQuota" type="number" min="0.01" max="50" step="any" value="2" required></label><label>Password manager<select name="passwordManager"><option value="">Nobody (no one can change the password)</option></select></label><p id="fmsManagerHint">Only this one user can change the department password. Pick from users with File Management access.</p><p id="fmsQuotaHint">Default is 2 GB. The shared pool is 50 GB.</p><label class="fms-active"><input name="departmentActive" type="checkbox" checked>Department is active</label><p id="fmsDepartmentMessage" role="status"></p><div class="modal-actions"><button type="button" id="cancelFmsDepartment" class="quiet-button">Cancel</button><button type="submit" class="primary-button">Save department</button></div></form>`;
  document.body.append(dialog);
  const $ = id => document.getElementById(id);
  const form = $('fmsDepartmentForm'); let editing = null, saving = false, loading = false;
  async function call(action, data = {}) { await window.firebaseReady; return (await firebase.functions().httpsCallable('fmsApi')({ action, ...data })).data; }
  function message(error) { return error.code === 'functions/not-found' ? 'FMS setup is not deployed yet. Deploy the FMS backend before creating departments.' : error.message || 'Unable to load FMS departments.'; }
  let fmsUsers = [];
  async function loadUsers() { try { fmsUsers = (await call('fmsUsers')).users || []; } catch { fmsUsers = []; } }
  async function load() {
    if(loading) return; loading = true; $('fmsSupportMessage').textContent = 'Loading departments…'; $('refreshFmsDepartments').disabled = true;
    try {
      const [result] = await Promise.all([call('supportList'), loadUsers()]); const list = $('fmsDepartmentList'); list.replaceChildren();
      const gb = bytes => (bytes / 1024 ** 3).toFixed(bytes >= 1024 ** 3 ? 2 : 3).replace(/\.?0+$/, '') + ' GB';
      const pool = $('fmsPool'); pool.hidden = false; pool.replaceChildren();
      const pct = Math.min(100, result.allocatedBytes / result.totalBytes * 100), free = Math.max(0, result.totalBytes - result.allocatedBytes);
      window.fmsPoolFree = free;
      const tile = (label, value, tone) => { const box = document.createElement('div'); box.className = 'pool-tile ' + tone; const small = document.createElement('small'); small.textContent = label; const strong = document.createElement('strong'); strong.textContent = value; box.append(small, strong); return box; };
      const usedTotal = result.departments.reduce((sum, d) => sum + (d.usedBytes || 0), 0);
      const tiles = document.createElement('div'); tiles.className = 'pool-tiles';
      tiles.append(tile('Total pool', gb(result.totalBytes), 'blue'), tile('Allocated', gb(result.allocatedBytes), 'green'), tile('Unallocated', gb(free), 'amber'), tile('In use', gb(usedTotal), 'purple'), tile('Departments', String(result.departments.length), 'slate'));
      const bar = document.createElement('span'), fill = document.createElement('i'); bar.className = 'fms-bar'; fill.style.width = pct + '%'; bar.append(fill);
      const cap = document.createElement('p'); cap.className = 'pool-cap'; cap.textContent = pct.toFixed(1) + '% of the pool is allocated';
      pool.append(tiles, bar, cap);
      result.departments.forEach(department => {
        const used = department.usedBytes || 0, share = Math.min(100, used / Math.max(1, department.quotaBytes) * 100);
        const card = document.createElement('article'); card.className = 'fms-dept-card';
        const head = document.createElement('div'); head.className = 'dept-head';
        const avatar = document.createElement('span'); avatar.className = 'dept-avatar'; avatar.textContent = department.name.trim().slice(0, 2).toUpperCase();
        const title = document.createElement('div'); const name = document.createElement('strong'); name.textContent = department.name;
        const status = document.createElement('span'); status.className = 'dept-pill ' + (department.active ? 'on' : 'off'); status.textContent = department.active ? 'Active' : 'Inactive';
        title.append(name, status); if (share >= 80) { const warn = document.createElement('span'); warn.className = 'dept-pill warn'; warn.textContent = share >= 100 ? 'Storage full' : 'Almost full'; title.append(' ', warn); } head.append(avatar, title);
        const meter = document.createElement('span'); meter.className = 'fms-bar'; meter.dataset.level = share >= 90 ? 'high' : share >= 70 ? 'mid' : 'ok'; const mfill = document.createElement('i'); mfill.style.width = Math.max(share, used ? 2 : 0) + '%'; meter.append(mfill);
        const usage = document.createElement('p'); usage.className = 'dept-usage'; usage.textContent = gb(used) + ' used of ' + gb(department.quotaBytes) + ' (' + share.toFixed(share < 10 && share > 0 ? 1 : 0) + '%)';
        const button = document.createElement('button'); button.type = 'button'; button.className = 'quiet-button'; button.textContent = 'Manage'; button.onclick = () => open(department);
        const owner = document.createElement('p'); owner.className = 'dept-usage'; owner.textContent = 'Password manager: ' + (department.passwordManagerEmail || 'not assigned');
        card.append(head, meter, usage, owner, button); list.append(card);
      });      $('fmsSupportMessage').textContent = result.departments.length ? '' : 'No departments yet. Create your first department.';
    } catch(error) { $('fmsSupportMessage').textContent = message(error); }
    finally { loading = false; $('refreshFmsDepartments').disabled = false; }
  }
  function open(department = null) {
    editing = department; form.reset(); form.elements.departmentName.value = department?.name || ''; form.elements.departmentName.readOnly = !!department;
    form.elements.departmentPassword.required = !department; form.elements.departmentActive.checked = department?.active ?? true; form.elements.departmentQuota.value = department ? +(department.quotaBytes / 1024 ** 3).toFixed(3) : 2;
    const select = form.elements.passwordManager; select.length = 1; const emails = new Set(fmsUsers.map(u => u.email)); if (department?.passwordManagerEmail && !emails.has(department.passwordManagerEmail)) emails.add(department.passwordManagerEmail);
    [...emails].forEach(email => select.add(new Option(email, email))); select.value = department?.passwordManagerEmail || '';
    $('fmsDepartmentDialogTitle').textContent = department ? 'Manage department' : 'Create department';
    $('fmsPasswordHint').textContent = department ? 'Leave the password blank to keep it. Changing it or deactivating the department locks existing sessions.' : 'Use at least 8 characters. Share this password with the department.';
    $('fmsDepartmentMessage').textContent = ''; dialog.showModal(); (department ? form.elements.departmentPassword : form.elements.departmentName).focus();
  }
  $('createFmsDepartment').onclick = () => open(); $('refreshFmsDepartments').onclick = load;
  $('cancelFmsDepartment').onclick = () => dialog.close();
  dialog.addEventListener('cancel', event => { if(saving) event.preventDefault(); });
  dialog.addEventListener('close', () => { form.elements.departmentPassword.value = ''; });
  form.onsubmit = async event => {
    event.preventDefault(); if(saving) return; saving = true; form.querySelectorAll('button').forEach(button => button.disabled = true); $('fmsDepartmentMessage').textContent = 'Saving department…';
    try { await call('saveDepartment', { departmentId: editing?.id, name: form.elements.departmentName.value, password: form.elements.departmentPassword.value, active: form.elements.departmentActive.checked, quotaGb: form.elements.departmentQuota.value, passwordManagerEmail: form.elements.passwordManager.value }); dialog.close(); await load(); }
    catch(error) { $('fmsDepartmentMessage').textContent = message(error); }
    finally { saving = false; form.querySelectorAll('button').forEach(button => button.disabled = false); }
  };
  document.querySelector('[data-view="fms"]').addEventListener('click', load);
})();
