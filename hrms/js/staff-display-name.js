(function (root) {
    function staffDisplayName(staff, user) {
        const clean = value => typeof value === 'string' ? value.trim().replace(/\s+/g, ' ') : '';
        const valid = value => value && !/^(staff user|unknown|user)$/i.test(value);
        const candidates = [clean(staff?.name),
            [clean(staff?.surname), clean(staff?.other_names)].filter(Boolean).join(' '),
            clean(staff?.full_name),
            [clean(staff?.first_name), clean(staff?.last_name)].filter(Boolean).join(' '),
            clean(user?.displayName || user?.user_metadata?.full_name || user?.user_metadata?.name),
            clean(staff?.email || user?.email)];
        return candidates.find(valid) || 'Employee';
    }
    root.staffDisplayName = staffDisplayName;
    if (typeof module !== 'undefined' && module.exports) module.exports = staffDisplayName;
})(typeof window !== 'undefined' ? window : globalThis);
