(function (root) {
    async function resolveHRProfile(client, session) {
        if (!session?.user?.email) throw new Error('Sign in to open the HR dashboard.');
        const email = session.user.email;
        async function one(collection, field, value, columns = '*') {
            const result = await client.from(collection).select(columns).eq(field, value).maybeSingle();
            if (result.error) {
                if (result.error.code === 'PGRST116') throw new Error('More than one matching account record was found. Contact Support to resolve the duplicate profiles.');
                throw result.error;
            }
            return result.data;
        }
        async function byEmail(collection) {
            const row = await one(collection, 'email', email);
            return row || (email !== email.trim().toLowerCase() ? one(collection, 'email', email.trim().toLowerCase()) : null);
        }
        const [staff, access] = await Promise.all([byEmail('staff'), byEmail('app_access')]);
        const account = staff || await byEmail('login_accounts');
        if (!account) throw new Error('Your login has no linked staff account. Contact Support to complete your HR profile.');
        if (['inactive','suspended','disabled','terminated'].includes(String(account.status || '').toLowerCase())) throw new Error('Your account is inactive. Contact Support.');
        // An explicit access assignment takes precedence over legacy user_type.
        const authorised = access
            ? access.status === 'active' && access.apps?.includes('hr') && access.roles?.hr === 'hr'
            : String(account.user_type || '').toLowerCase() === 'hr';
        if (!authorised) throw new Error('HR dashboard access is not assigned to your account. Contact Support.');
        let organizationId = account.organization_id;
        if (!organizationId && session.user.id) {
            const profile = await one('user_profiles', 'id', session.user.id);
            organizationId = profile?.organization_id;
        }
        if (!organizationId) throw new Error('Your HR account has no organisation assigned. Contact your administrator to link it to an organisation.');
        const organization = await one('organizations', 'id', organizationId);
        if (!organization) throw new Error('The organisation linked to your HR account could not be found. Contact your administrator.');
        return { ...account, organization_id: organizationId, organizations: organization };
    }
    async function getCurrentHRProfile(client) {
        const result = await client.auth.getSession();
        if (result.error || !result.data?.session) throw new Error('Sign in to open the HR dashboard.');
        return resolveHRProfile(client, result.data.session);
    }
    if (typeof module !== 'undefined' && module.exports) module.exports = { resolveHRProfile, getCurrentHRProfile };
    else {
        root.resolveHRProfile = resolveHRProfile;
        root.getCurrentHRProfile = getCurrentHRProfile;
    }
})(typeof window !== 'undefined' ? window : globalThis);
