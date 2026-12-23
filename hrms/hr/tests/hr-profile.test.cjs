const { test } = require('node:test');
const assert = require('node:assert/strict');
const { resolveHRProfile } = require('../hr-profile.js');
const session = { user: { id: 'uid', email: 'hr@example.com' } };
const account = { id: 'staff1', email: session.user.email, organization_id: 'org1', user_type: 'hr' };
const access = { email: account.email, status: 'active', apps: ['hr'], roles: { hr: 'hr' } };
function client(rows = {}) {
    return { from(table) { return { select() { return this; }, eq(field, value) {
        this.matches = (rows[table] || []).filter(row => row[field] === value); return this;
    }, async maybeSingle() {
        return this.matches.length > 1 ? { error: { code: 'PGRST116' } } : { data: this.matches[0] || null };
    } }; } };
}
function data(extra = {}) { return { staff: [account], organizations: [{ id: 'org1', name: 'Company' }], ...extra }; }
test('legacy HR account resolves its organisation', async () => {
    assert.equal((await resolveHRProfile(client(data()), session)).organizations.name, 'Company');
});
test('Support assignment permits HR without legacy HR user_type', async () => {
    const rows = data({ staff: [{ ...account, user_type: 'staff' }], app_access: [access] });
    assert.equal((await resolveHRProfile(client(rows), session)).id, account.id);
});
test('Support-created login account resolves an explicitly linked organisation', async () => {
    const rows = data({ staff: [], login_accounts: [account], app_access: [access] });
    assert.equal((await resolveHRProfile(client(rows), session)).organization_id, 'org1');
});
test('uses authenticated user profile organisation when account has none', async () => {
    const rows = data({ staff: [{ ...account, organization_id: null }], user_profiles: [{ id: 'uid', organization_id: 'org1' }] });
    assert.equal((await resolveHRProfile(client(rows), session)).organization_id, 'org1');
});
test('missing organisation is a clear setup error', async () => {
    await assert.rejects(resolveHRProfile(client(data({ staff: [{ ...account, organization_id: null }] })), session), /no organisation assigned/);
});
test('missing account is handled without the zero-row error', async () => {
    await assert.rejects(resolveHRProfile(client(), session), /no linked staff account/);
});
test('duplicate accounts cannot silently select a profile', async () => {
    await assert.rejects(resolveHRProfile(client(data({ staff: [account, account] })), session), /duplicate profiles/);
});
test('explicit revoked access takes precedence over legacy HR role', async () => {
    await assert.rejects(resolveHRProfile(client(data({ app_access: [{ ...access, apps: [], roles: {} }] })), session), /not assigned/);
});
test('ordinary staff cannot access HR', async () => {
    await assert.rejects(resolveHRProfile(client(data({ staff: [{ ...account, user_type: 'staff' }] })), session), /not assigned/);
});
test('requires an authenticated session', async () => {
    await assert.rejects(resolveHRProfile(client(), null), /Sign in/);
});
