(() => {
  const superAdminEmail = 'naniadezz@gmail.com';
  const cameFromApp = () => {
    try { return !!document.referrer && new URL(document.referrer).origin === location.origin; } catch { return false; }
  };
  const redirect = async () => {
    if (cameFromApp()) return;
    const client = window.supabaseClient;
    if (!client?.auth?.getSession) return;
    const { data: { session } } = await client.auth.getSession();
    if (String(session?.user?.email || '').trim().toLowerCase() === superAdminEmail) {
      window.location.replace('../../super-admin/dashboard.html');
    }
  };
  setTimeout(() => redirect().catch(() => {}), 0);
})();
