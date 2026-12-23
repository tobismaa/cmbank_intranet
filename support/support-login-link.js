(() => {
  const link = document.createElement('a');
  link.href = document.currentScript?.dataset.supportLoginUrl || '../hrms/login.html';
  link.className = 'support-login-link';
  link.textContent = 'Support sign in';
  link.setAttribute('aria-label', 'Sign in to the CMBank Support Desk');
  const style = document.createElement('style');
  style.textContent = '.support-login-link{position:fixed;z-index:80;right:18px;bottom:18px;padding:9px 12px;border:1px solid #cfe0ca;border-radius:999px;background:#fff;color:#356c42;box-shadow:0 8px 20px rgba(24,63,45,.14);font:700 10px Arial,sans-serif;text-decoration:none}.support-login-link:hover{background:#eef7eb}';
  document.head.appendChild(style);
  document.body.appendChild(link);
})();
