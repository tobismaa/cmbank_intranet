const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const html = fs.readFileSync(path.join(__dirname, '../hr/hr-staff.html'), 'utf8');
const start = html.indexOf("        document.getElementById('staffForm').addEventListener('submit'");
const end = html.indexOf('        async function saveCurrentStaffKpiAssignment()', start);

function setup() {
    const values = { editStaffId: '', staffSurname: 'Smith', staffOtherNames: 'Jane', staffEmail: 'jane@example.com', staffNumber: 'EMP001', staffRole: 'role1', staffLevel: '1', staffDashboard: 'staff' };
    const fields = new Map();
    const button = { disabled: false, textContent: 'Register Staff', innerHTML: '' };
    fields.set('saveStaffBtn', button);
    let submit;
    fields.set('staffForm', { addEventListener: (event, handler) => { submit = handler; } });
    const errors = [];
    let writes = 0;
    const context = vm.createContext({
        document: { getElementById(id) {
            if (!fields.has(id)) fields.set(id, { value: values[id] || '', selectedOptions: [{ text: 'Role' }] });
            return fields.get(id);
        } },
        capitalizeNameWords: value => value,
        showErrorModal: error => errors.push(error.message),
        currentOrg: 'org1',
        payrollLevels: [],
        crypto: { randomUUID: () => 'test-id' },
        console: { error() {} },
        supabaseClient: { from: () => ({ insert: async () => { writes++; return { error: new Error('Save failed') }; } }) }
    });
    const normalizeStart = html.indexOf('        function normalizeStaffEmail(');
    const normalizeEnd = html.indexOf('        function completeStaffEmail()', normalizeStart);
    vm.runInContext(html.slice(normalizeStart, normalizeEnd) + html.slice(start, end), context);
    return { context, button, errors, submit: () => submit({ preventDefault() {} }), writes: () => writes };
}

test('staff page inline scripts parse', () => {
    for (const match of html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)) new vm.Script(match[1]);
});

test('new staff usernames get the bank domain without overwriting full emails', () => {
    const { context } = setup();
    assert.equal(context.normalizeStaffEmail(' Jane.Smith ', true), 'jane.smith@cmbankng.com');
    assert.equal(context.normalizeStaffEmail('Jane@Example.com', true), 'jane@example.com');
    assert.equal(context.normalizeStaffEmail('', true), '');
    assert.equal(context.normalizeStaffEmail('Jane', false), 'jane');
});

test('new level 4 staff use their surname and other names in supervisor options', () => {
    const ctx = vm.createContext({});
    const from = html.indexOf('        function staffDisplayName(');
    const to = html.indexOf('        function updateSupervisorDropdowns()', from);
    vm.runInContext(html.slice(from, to), ctx);
    assert.equal(ctx.supervisorOptionLabel({ surname: 'Smith', other_names: 'Jane', level: 4 }), 'Smith Jane (Level 4)');
    assert.equal(ctx.supervisorOptionLabel({ name: 'Existing Manager', level: 4 }), 'Existing Manager (Level 4)');
    assert.equal(ctx.staffDisplayName({ surname: 'Smith', other_names: 'Jane', name: 'Old Name' }), 'Smith Jane');
});

for (const id of ['staffSurname', 'staffOtherNames', 'staffEmail', 'staffNumber', 'staffRole', 'staffLevel']) {
    test(`missing ${id} restores Register Staff without saving`, async () => {
        const state = setup();
        state.context.document.getElementById(id).value = '';
        await state.submit();
        assert.equal(state.errors.length, 1);
        assert.equal(state.button.disabled, false);
        assert.equal(state.button.textContent, 'Register Staff');
        assert.equal(state.writes(), 0);
    });
}

test('backend failure restores Register Staff for retry', async () => {
    const state = setup();
    await state.submit();
    assert.deepEqual(state.errors, ['Save failed']);
    assert.equal(state.button.disabled, false);
    assert.equal(state.button.textContent, 'Register Staff');
    assert.equal(state.writes(), 1);
});

test('a second submission while busy does not start another save', async () => {
    const state = setup();
    state.button.disabled = true;
    await state.submit();
    assert.equal(state.writes(), 0);
    assert.equal(state.errors.length, 0);
});

for (const dashboard of ['staff', 'hr']) {
    test(`registration saves ${dashboard} dashboard and uses it when creating login access`, async () => {
        const state = setup();
        state.context.document.getElementById('staffDashboard').value = dashboard;
        state.context.document.getElementById('sendLoginOnCreate').checked = true;
        let inserted, account;
        state.context.supabaseClient = {
            from: () => ({ insert: async rows => { inserted = rows[0]; return { error: null }; } }),
            functions: { invoke: async (name, options) => {
                if (name === 'create-managed-user') { account = options.body; return { error: null }; }
                return { error: new Error('Mock delivery stopped') };
            } }
        };
        await state.submit();
        assert.equal(inserted.user_type, dashboard);
        assert.equal(account.userType, dashboard);
        assert.equal(state.button.disabled, false);
    });
}

test('invalid dashboard selection does not register a user', async () => {
    const state = setup();
    state.context.document.getElementById('staffDashboard').value = 'invalid';
    await state.submit();
    assert.equal(state.writes(), 0);
    assert.equal(state.errors.length, 1);
    assert.equal(state.button.disabled, false);
});

test('registration saves the selected payroll grade ID and basic salary', async () => {
    const state = setup();
    state.context.payrollLevels.push({ id: 'grade-firebase-id', name: 'Grade 4', basic_salary: 150000 });
    state.context.document.getElementById('staffPayrollGrade').value = 'grade-firebase-id';
    let inserted;
    state.context.supabaseClient.from = () => ({ insert: async rows => {
        inserted = rows[0];
        return { error: new Error('Stop before account creation') };
    } });
    await state.submit();
    assert.equal(inserted.payroll_level_id, 'grade-firebase-id');
    assert.equal(inserted.salary, 150000);
    assert.equal(state.button.disabled, false);
});

test('unknown payroll grades block registration and reset the button', async () => {
    const state = setup();
    state.context.document.getElementById('staffPayrollGrade').value = 'missing-grade';
    await state.submit();
    assert.equal(state.writes(), 0);
    assert.deepEqual(state.errors, ['Select a valid payroll grade.']);
    assert.equal(state.button.disabled, false);
});
