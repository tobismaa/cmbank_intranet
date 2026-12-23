(() => {
  const el = id => document.getElementById(id);
  let people = [], busy = false;
  const message = text => { el('hrRestoreMessage').textContent = text; };
  const call = async data => {
    await window.firebaseReady;
    return (await firebase.functions().httpsCallable('hrRestoreStaff', { timeout: 120000 })(data)).data;
  };
  const shown = () => {
    const q = el('restoreSearch').value.trim().toLowerCase();
    return people.filter(p => !q || p.email.includes(q) || p.name.toLowerCase().includes(q));
  };
  const checked = () => [...document.querySelectorAll('#restoreList input[type=checkbox]:checked')];
  const refresh = () => {
    const n = checked().length;
    el('runHrRestore').disabled = busy || !n;
    el('runHrRestore').textContent = n ? `Restore ${n} selected` : 'Restore selected';
    el('restoreCount').textContent = `(${shown().length} listed)`;
  };
  const render = () => {
    const keep = new Set(checked().map(c => c.value));
    el('restoreList').replaceChildren(...shown().map(p => {
      const row = document.createElement('label');
      row.className = 'restore-row';
      const box = document.createElement('input');
      box.type = 'checkbox'; box.value = p.email; box.checked = keep.has(p.email);
      const text = document.createElement('div');
      const name = document.createElement('strong'); name.textContent = p.name || p.email;
      const mail = document.createElement('small'); mail.textContent = `${p.email} · ${p.user_type}`;
      text.append(name, mail);
      row.append(box, text);
      return row;
    }));
    if (!people.length) el('restoreList').textContent = 'Everyone with a login already has a staff record.';
    refresh();
  };
  const load = async () => {
    message('Loading people with logins but no staff record...');
    el('restoreList').replaceChildren();
    try {
      people = (await call({ action: 'list' })).candidates || [];
      message(people.length ? `${people.length} people can be restored.` : '');
      render();
    } catch (error) { message(error.message || 'Unable to load the list.'); }
  };
  el('openHrRestore').onclick = () => { el('hrRestoreModal').classList.add('open'); load(); };
  el('restoreSearch').oninput = render;
  el('restoreAll').onchange = () => {
    document.querySelectorAll('#restoreList input[type=checkbox]').forEach(c => { c.checked = el('restoreAll').checked; });
    refresh();
  };
  el('restoreList').onchange = refresh;
  el('runHrRestore').onclick = async () => {
    const emails = checked().map(c => c.value);
    if (busy || !emails.length) return;
    busy = true; refresh(); el('runHrRestore').setAttribute('aria-busy', 'true');
    message('Restoring...');
    try {
      const result = await call({ action: 'restore', emails });
      message(`${result.restored} staff record(s) restored.`);
      el('restoreAll').checked = false;
      await load();
      message(`${result.restored} staff record(s) restored. Complete their details in HR → Staff.`);
    } catch (error) { message(error.message || 'Restore failed.'); }
    finally { busy = false; el('runHrRestore').removeAttribute('aria-busy'); refresh(); }
  };
})();