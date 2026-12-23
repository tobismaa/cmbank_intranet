(() => {
  const run = async () => {
    const client = window.supabaseClient;
    if (!client?.auth?.getSession) return;
    const { data: { session } } = await client.auth.getSession();
    if (!session?.user?.email) return;
    const { data: staff } = await client.from('staff').select('user_type').eq('email', session.user.email).maybeSingle();
    if (String(staff?.user_type || '').toLowerCase() === 'super_admin') {
      window.location.replace('../../super-admin/dashboard.html');
    }
  };
  setTimeout(() => run().catch(() => {}), 0);
})();
