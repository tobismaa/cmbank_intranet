(() => {
  const client = window.supabase?.createClient('https://lvzlsofjypgwzutnmkuz.supabase.co', 'sb_publishable_OC5chP_d-XC-xHYbXE5Svg_EK2vVpyp');
  if (!client) return;
  (async () => {
    const { data: { session } } = await client.auth.getSession();
    if (!session?.user?.email) { window.location.replace('../hrms/login.html'); return; }
    const { data: staff } = await client.from('staff').select('user_type,status').eq('email', session.user.email).maybeSingle();
    if (!['support', 'super_admin'].includes(String(staff?.user_type || '').toLowerCase()) || ['inactive', 'suspended'].includes(String(staff?.status || '').toLowerCase())) {
      await client.auth.signOut();
      window.location.replace('../hrms/login.html');
    }
  })().catch(() => window.location.replace('../hrms/login.html'));
})();
