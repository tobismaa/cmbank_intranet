const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '../../staff-login.js'), 'utf8');
const start = source.indexOf('  async function loadAppChoices(');
const end = source.indexOf('  function openAppPicker(', start);

function setup(accessRows, profile = {}) {
    const choices = { childElementCount: 0 };
    const added = [];
    const snapshot = rows => ({
        docs: rows.map((row, index) => ({ id: String(index), data: () => row })),
        size: rows.length,
        empty: rows.length === 0
    });
    const db = {
        collection(name) {
            return {
                where() {
                    return { get: async () => snapshot(name === 'app_access' ? accessRows : name === 'staff' ? [{ email: 'person@example.com' }] : []) };
                },
                doc() {
                    if (name === 'app_access') throw new Error('Access document probes are not permitted');
                    return { get: async () => ({ exists: true, data: () => profile }) };
                }
            };
        }
    };
    const context = vm.createContext({
        db, choices, pickerMessage: {},
        apps: { hr: { name: 'HR', routes: { staff: 'staff', hr: 'dashboard' } } },
        normalizeAccessRole: (_, value) => String(value || '').toLowerCase(),
        addAppChoice: (...args) => { added.push(args); choices.childElementCount++; }
    });
    vm.runInContext(source.slice(start, end), context);
    return { load: () => context.loadAppChoices({ uid: 'uid', email: 'person@example.com' }), added };
}

test('assigned HR user sees the HR dashboard', async () => {
    const state = setup([{ status: 'active', apps: ['hr'], roles: { hr: 'hr' } }]);
    await state.load();
    assert.equal(state.added[0][3], 'dashboard');
});

test('missing access produces a helpful message without forbidden document probes', async () => {
    await assert.rejects(setup([]).load(), /No application access record matches your login email/);
});

test('duplicate access records are not silently selected', async () => {
    await assert.rejects(setup([{}, {}]).load(), /duplicate records/);
});

test('Support can still open the Support dashboard without an app access record', async () => {
    const state = setup([], { support_enabled: true });
    await state.load();
    assert.equal(state.added[0][0], 'support');
});
