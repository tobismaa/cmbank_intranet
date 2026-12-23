(() => {
  const defaults = {
    hr: [
      ['dashboard', 'Dashboard', 'hr-dashboard.html'], ['staff', 'Staff', 'hr-staff.html'],
      ['roles', 'Roles', 'hr-roles.html'], ['kpi', 'KPI Manager', 'hr-kpi.html'],
      ['deposits', 'Deposits Manager', 'hr-deposits.html'], ['approvals', 'Approvals', 'hr-approvals.html'],
      ['leave', 'Leave', 'hr-leave.html'], ['payroll', 'Payroll', 'hr-payroll.html'],
      ['performance', 'Performance', 'hr-appraisal.html'], ['settings', 'Settings', 'hr-settings.html'],
      ['staff_view', 'Staff View', '../staff/staff-dashboard.html']
    ],
    staff: [
      ['dashboard', 'Dashboard', 'staff-dashboard.html'], ['profile', 'My Profile', '#viewProfile'],
      ['leave', 'Leave', 'staff-leave.html'], ['payslip', 'Payslip', 'staff-payslips.html'],
      ['performance', 'Performance', 'staff-appraisal.html'], ['deposits', 'Deposit Mobilization', 'staff-deposits.html'],
      ['approvals', 'Approvals', 'staff-approvals.html'], ['test', 'Test', '#test'], ['lms', 'LMS', '#lms']
    ]
  };
  const role = () => document.body.id === 'hrDashboardPage' || document.body.classList.contains('hr-dashboard-reference') ? 'hr' : 'staff';
  const keyFor = (link, kind) => {
    const href = String(link.getAttribute('href') || '');
    if (kind === 'staff' && link.id === 'viewProfile') return 'profile';
    if (kind === 'staff' && link.hasAttribute('data-profile-trigger')) return 'profile';
    if (kind === 'staff' && link.dataset.developmentTab) return String(link.dataset.developmentTab).toLowerCase();
    const match = defaults[kind].find(item => item[2] === href || (href && href.endsWith('/' + item[2])));
    return match?.[0] || '';
  };
  function apply(config = {}) {
    const kind = role();
    const nav = kind === 'hr' ? document.querySelector('.hr-staff-layout-dashboard .ref-top-links') : (document.querySelector('.staff-reference-shell .ref-top-links') || document.querySelector('nav.sidebar .ref-side-nav'));
    if (!nav) return false;
    const topNav = nav.classList.contains('ref-top-links');
    const items = topNav ? [...nav.querySelectorAll(':scope > a')] : [...nav.querySelectorAll(':scope > li')];
    const byKey = new Map(items.map(item => [keyFor(topNav ? item : item.querySelector('a'), kind), item]));
    const section = config[kind] || {};
    const order = Array.isArray(section.order) ? section.order : defaults[kind].map(item => item[0]);
    const hidden = new Set(Array.isArray(section.hidden) ? section.hidden : []);
    [...new Set([...order, ...byKey.keys()])].forEach(key => {
      const item = byKey.get(key);
      if (!item) return;
      const shouldHide = hidden.has(key);
      item.hidden = shouldHide;
      if (shouldHide) item.style.setProperty('display', 'none', 'important');
      else item.style.removeProperty('display');
      nav.appendChild(item);
    });
    return true;
  }
  async function load() {
    let localConfig = null;
    try { localConfig = JSON.parse(localStorage.getItem('hris_dashboard_tabs') || 'null'); } catch {}
    if (localConfig) { window.__dashboardTabConfig = localConfig; apply(localConfig); }
    try {
      await window.firebaseReady;
      const snapshot = await window.firebaseDb?.collection('platform_settings').doc('dashboard_tabs').get();
      const config = snapshot?.exists ? (snapshot.data() || {}) : localConfig;
      if (config) { window.__dashboardTabConfig = config; try { localStorage.setItem('hris_dashboard_tabs', JSON.stringify(config)); } catch {} apply(config); }
    } catch (error) {
      apply(localConfig || {});
      console.warn('Dashboard tab settings unavailable:', error);
    }
  }
  window.applyDashboardTabSettings = apply;
  document.addEventListener('dashboard-nav-ready', () => apply(window.__dashboardTabConfig || {}));
  let attempts = 0;
  const timer = setInterval(() => { if (apply({}) || ++attempts > 30) clearInterval(timer); }, 200);
  load().finally(() => clearInterval(timer));
})();
