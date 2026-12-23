const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const html = fs.readFileSync(path.join(__dirname, '../hr/hr-staff.html'), 'utf8');
const start = html.indexOf('        async function sendStaffLoginDetails(');
const end = html.indexOf('        // ============================================================', start);
function setup({ confirmed = true, email = 'staff@cmbankng.com', result = { data: { ok: true }, error: null } } = {}) {
    const calls = [], alerts = [], errors = [];
    const context = vm.createContext({
        allStaff: [{ id: 'staff-id', email }],
        AppDialog: {
            confirm: async (message, options) => { if (confirmed) await options.onConfirm(); return confirmed; },
            success: async () => {}
        },
        crypto: { randomUUID: () => '12345678-abcd-4321-abcd-123456789abc' },
        supabaseClient: { functions: { invoke: async (name, options) => { calls.push({ name, options }); return result; } } },
        showPageAlert: (...args) => alerts.push(args),
        showErrorModal: error => errors.push(error.message),
        console: { error() {} }
    });
    vm.runInContext(html.slice(start, end), context);
    return { calls, alerts, errors, send: () => context.sendStaffLoginDetails('staff-id') };
}
test('confirmed action sends login credentials through the existing email callable', async () => {
    const state = setup();
    assert.equal(await state.send(), true);
    assert.equal(state.calls.length, 1);
    assert.equal(state.calls[0].name, 'send-staff-welcome-email');
    assert.equal(state.calls[0].options.body.staffId, 'staff-id');
    assert.equal(state.calls[0].options.body.temporaryPassword.length, 16);
    assert.equal(state.alerts[0][0], 'success');
});
test('cancel does not change credentials or send email', async () => {
    const state = setup({ confirmed: false });
    assert.equal(await state.send(), false);
    assert.equal(state.calls.length, 0);
});
test('missing email blocks delivery', async () => {
    const state = setup({ email: '' });
    assert.equal(await state.send(), false);
    assert.equal(state.calls.length, 0);
    assert.equal(state.alerts[0][0], 'error');
});
test('delivery failure is not reported as success', async () => {
    const state = setup({ result: { data: { ok: false, error: 'Delivery failed' }, error: null } });
    assert.equal(await state.send(), false);
    assert.deepEqual(state.errors, ['Delivery failed']);
    assert.equal(state.alerts.length, 0);
});
