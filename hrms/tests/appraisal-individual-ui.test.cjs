const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const html = fs.readFileSync(path.join(__dirname, '../hr/hr-appraisal.html'), 'utf8');
const source = html.slice(html.indexOf('        let quarterEmployeeStatus'), html.indexOf('        async function viewAppraisal('));

function setup() {
    const nodes = new Map();
    const node = id => {
        if (id === 'quarterEmployeeEmpty') return null;
        if (!nodes.has(id)) nodes.set(id, { dataset: {}, style: {}, textContent: '', innerHTML: '' });
        return nodes.get(id);
    };
    const row = { id: 'a1', staff_id: 's1', status: 'completed', submission_start: '2026-10-01', submission_deadline: '2026-10-10', staff: { name: 'Employee' } };
    const active = { key: '2026-Q4', quarter: 'Q4', year: 2026, completed: 1, rows: [row, { ...row, id: 'a2', status: 'pending' }] };
    const archive = { key: 'individual-cancelled:2026-Q4', cycleKey: '2026-Q4', quarter: 'Q4', year: 2026, isCancelled: true, isIndividual: true, rows: [row] };
    const calls = [];
    const context = vm.createContext({
        document: { getElementById: node, querySelector: () => ({ style: { setProperty() {} } }), querySelectorAll: () => [] },
        quarterRowsMap: new Map([[active.key, active], [archive.key, archive]]),
        getAppraisalQuarter: () => ({ key: '2026-Q4' }),
        normalizeAppraisalStatus: value => value,
        loadStaffKpisForAppraisal: async () => [],
        loadStaffTrainingsForAppraisal: async () => [],
        averageScoreFromRows: () => null,
        getComponentScores: () => ({}),
        appraisalKpiScore: () => null,
        calculateTrainingScore: () => null,
        calculateAppraisalScore: () => null,
        formatAppraisalRating: () => 'N/A',
        appraisalStaffName: () => 'Employee',
        escapeHtml: value => String(value).replace(/"/g, '&quot;'),
        AppDialog: { confirm: async () => true },
        firebase: { functions: () => ({ httpsCallable: () => async payload => { calls.push(payload); } }) },
        window: {
            HRSubmissionWindow: { today: () => '2026-12-25', create: () => ({}) },
            prompt: () => '2027-01-15'
        },
        loadAppraisals: async () => {}, loadStats: async () => {}, showNotification() {},
        alert: message => { throw new Error(message); }
    });
    vm.runInContext(source, context);
    return { context, nodes, calls, archive };
}

test('active employees can be cancelled and individual archives can be re-initiated', async () => {
    const f = setup();
    f.context.openQuarterModal('2026-Q4');
    await new Promise(resolve => setImmediate(resolve));
    assert.match(f.nodes.get('quarterEmployeesList').innerHTML, /Cancel appraisal/);
    f.context.openQuarterModal('individual-cancelled:2026-Q4');
    await new Promise(resolve => setImmediate(resolve));
    assert.match(f.nodes.get('quarterEmployeesList').innerHTML, /Re-initiate/);
    assert.doesNotMatch(f.nodes.get('quarterEmployeesList').innerHTML, /Cancel appraisal/);
});

test('re-initiation sends the chosen deadline only for the selected appraisal', async () => {
    const f = setup();
    const button = {};
    await f.context.reinitiateIndividualAppraisal('a1', button);
    assert.equal(f.calls.length, 1);
    assert.equal(f.calls[0].action, 'restart');
    assert.equal(f.calls[0].appraisalId, 'a1');
    assert.equal(f.calls[0].deadline, '2027-01-15');
    assert.equal(button.disabled, false);
});
