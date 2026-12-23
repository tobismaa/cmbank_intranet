(() => {
  const definitions = {
    hr: [['dashboard','Dashboard'],['staff','Staff'],['roles','Roles'],['kpi','KPI Manager'],['deposits','Deposits Manager'],['approvals','Approvals'],['leave','Leave'],['payroll','Payroll'],['performance','Performance'],['settings','Settings'],['staff_view','Staff View']],
    staff: [['dashboard','Dashboard'],['profile','My Profile'],['leave','Leave'],['payslip','Payslip'],['performance','Performance'],['deposits','Deposit Mobilization'],['approvals','Approvals'],['test','Test'],['lms','LMS']]
  };
  const $ = id => document.getElementById(id);
  async function db() { await window.firebaseReady; if (!window.firebaseDb || !window.firebaseAuth?.currentUser) throw new Error('Your session has ended.'); return window.firebaseDb; }
  function render(kind, config = {}) {
    const root = $(`dashboardTabs${kind === 'hr' ? 'Hr' : 'Staff'}`); if (!root) return;
    const section = config[kind] || {}; const hidden = new Set(section.hidden || []);
    const order = Array.isArray(section.order) ? section.order : definitions[kind].map(item => item[0]);
    const byKey = new Map(definitions[kind].map(item => [item[0], item[1]]));
    root.innerHTML = [...new Set([...order, ...byKey.keys()])].filter(key => byKey.has(key)).map((key, index) => `<div class="dashboard-tab-row" data-tab-key="${key}"><span class="dashboard-tab-grip">${index + 1}</span><label><input type="checkbox" ${hidden.has(key) ? '' : 'checked'}><span>${byKey.get(key)}</span></label><div class="dashboard-tab-move"><button type="button" data-move="up" ${index === 0 ? 'disabled' : ''} aria-label="Move up">↑</button><button type="button" data-move="down" ${index === definitions[kind].length - 1 ? 'disabled' : ''} aria-label="Move down">↓</button></div></div>`).join('');
    root.querySelectorAll('[data-move]').forEach(button => button.addEventListener('click', () => { const row = button.closest('.dashboard-tab-row'); const other = button.dataset.move === 'up' ? row.previousElementSibling : row.nextElementSibling; if (!other) return; button.dataset.move === 'up' ? row.before(other) : row.after(other); [...root.children].forEach((item, i) => { item.querySelector('.dashboard-tab-grip').textContent = i + 1; item.querySelector('[data-move="up"]').disabled = i === 0; item.querySelector('[data-move="down"]').disabled = i === root.children.length - 1; }); }));
  }
  async function load() {
    let localConfig = null;
    try { localConfig = JSON.parse(localStorage.getItem('hris_dashboard_tabs') || 'null'); } catch {}
    if (localConfig) { render('hr', localConfig); render('staff', localConfig); }
    try {
      const firestore = await db();
      const snap = await firestore.collection('platform_settings').doc('dashboard_tabs').get();
      const config = snap.exists ? (snap.data() || {}) : (localConfig || {});
      try { localStorage.setItem('hris_dashboard_tabs', JSON.stringify(config)); } catch {}
      render('hr', config); render('staff', config);
    } catch (error) {
      render('hr', localConfig || {}); render('staff', localConfig || {});
      ['hr','staff'].forEach(kind => { const message = $(`dashboardTabs${kind === 'hr' ? 'Hr' : 'Staff'}Message`); if (message) message.textContent = error.message || 'Unable to load tab settings.'; });
    }
  }
  async function save(kind) { const root = $(`dashboardTabs${kind === 'hr' ? 'Hr' : 'Staff'}`); const message = $(`dashboardTabs${kind === 'hr' ? 'Hr' : 'Staff'}Message`); const button = document.querySelector(`[data-tabs-save="${kind}"]`); const originalText = button.textContent; button.disabled = true; button.classList.add('is-saving'); button.textContent = 'Saving'; message.textContent = 'Saving...'; try { const firestore = await db(); const snap = await firestore.collection('platform_settings').doc('dashboard_tabs').get(); const current = snap.exists ? (snap.data() || {}) : {}; const rows = [...root.querySelectorAll('.dashboard-tab-row')]; current[kind] = { order: rows.map(row => row.dataset.tabKey), hidden: rows.filter(row => !row.querySelector('input').checked).map(row => row.dataset.tabKey) }; current.updated_at = new Date().toISOString(); current.updated_by = window.firebaseAuth.currentUser.email || ''; await firestore.collection('platform_settings').doc('dashboard_tabs').set(current, { merge: true }); try { localStorage.setItem('hris_dashboard_tabs', JSON.stringify(current)); } catch {} message.textContent = 'Saved successfully.'; showSuccess(` ${kind === 'hr' ? 'HR' : 'Staff'} dashboard tabs saved`, 'The new tab visibility and order will apply when the dashboard is opened again.'); } catch (error) { message.textContent = error.message || 'Unable to save tab settings.'; } finally { button.disabled = false; button.classList.remove('is-saving'); button.textContent = originalText; } }
  function showSuccess(title, detail) { let dialog = $('dashboardTabsSuccess'); if (!dialog) { dialog = document.createElement('dialog'); dialog.id = 'dashboardTabsSuccess'; dialog.className = 'dashboard-tabs-success'; document.body.append(dialog); } dialog.innerHTML = `<div class="success-icon">✓</div><h3>${title}</h3><p>${detail}</p><button type="button">Done</button>`; dialog.querySelector('button').onclick = () => dialog.close(); dialog.showModal(); }
  document.querySelectorAll('[data-tabs-save]').forEach(button => button.addEventListener('click', () => save(button.dataset.tabsSave)));
  load();
})();
