(() => {
  const views = [...document.querySelectorAll('[data-view]')], links = [...document.querySelectorAll('[data-nav]')];
  function show(name) {
    if (!views.some(view => view.dataset.view === name)) name = 'controls';
    views.forEach(view => { view.hidden = view.dataset.view !== name; });
    const text = { controls: ['PLATFORM CONTROL', 'Platform controls', 'Manage user access, support users, storage and HR data.'], apps: ['APPLICATIONS', 'Applications', 'Open any CMBank application.'], hris: ['HRIS SETTINGS', 'HRIS Settings', 'Update and manage staff records.'], tabs: ['DASHBOARD TABS', 'Dashboard tabs', 'Choose and arrange HR and Staff navigation tabs.'] }[name];
    document.getElementById('viewKicker').textContent = text[0]; document.getElementById('viewTitle').textContent = text[1]; document.getElementById('viewHint').textContent = text[2];
    links.forEach(link => link.classList.toggle('active', link.dataset.nav === name));
  }
  links.forEach(link => link.addEventListener('click', event => { event.preventDefault(); history.replaceState(null, '', '#' + link.dataset.nav); show(link.dataset.nav); }));
  show(location.hash.slice(1));
})();
