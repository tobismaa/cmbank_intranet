(function () {
  var key = 'support.theme', root = document.documentElement;
  var moon = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5Z"/></svg>';
  var sun = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="4.2"/><path d="M12 2.5v2.4M12 19.1v2.4M2.5 12h2.4M19.1 12h2.4M5.3 5.3 7 7M17 17l1.7 1.7M5.3 18.7 7 17M17 7l1.7-1.7"/></svg>';
  function stored() { try { return localStorage.getItem(key); } catch (e) { return null; } }
  function paint(button) {
    var dark = root.dataset.theme === 'dark', label = dark ? 'Switch to light mode' : 'Switch to dark mode';
    button.innerHTML = dark ? sun : moon; button.setAttribute('aria-label', label); button.title = label;
  }
  if (stored() === 'dark') root.dataset.theme = 'dark';
  document.addEventListener('DOMContentLoaded', function () {
    var button = document.getElementById('themeToggle'); if (!button) return; paint(button);
    button.addEventListener('click', function () {
      var dark = root.dataset.theme !== 'dark';
      if (dark) root.dataset.theme = 'dark'; else delete root.dataset.theme;
      try { localStorage.setItem(key, dark ? 'dark' : 'light'); } catch (e) {}
      paint(button);
    });
  });
})();