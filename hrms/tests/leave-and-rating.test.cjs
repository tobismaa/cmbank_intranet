const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const read = file => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
const leave = read('hr/hr-leave.html');
function extract(source, name, indent = '        ') {
    const start = source.indexOf(`function ${name}(`);
    return source.slice(start, source.indexOf(`\n${indent}}`, start) + indent.length + 2);
}
const context = vm.createContext({});
vm.runInContext(extract(leave, 'getLeaveRequestPage'), context);

test('leave page scripts parse', () => {
    for (const match of leave.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)) new vm.Script(match[1]);
});
test('leave month filter includes both boundaries for dates and timestamps', () => {
    const rows = [
        { id: 'a', start_date: '2026-09-01', status: 'approved' },
        { id: 'b', start_date: '2026-09-30T23:00:00Z', status: 'approved' },
        { id: 'c', start_date: '2026-10-01', status: 'approved' },
        { id: 'd', start_date: '2026-09-20', status: 'pending_hr' }
    ];
    const page = context.getLeaveRequestPage(rows, { month: '2026-09', status: 'approved', currentPage: 1, itemsPerPage: 10 });
    assert.equal(page.count, 2);
    assert.deepEqual(Array.from(page.rows, row => row.id), ['a', 'b']);
});
test('leave records are ordered before pagination and the last page is clamped', () => {
    const rows = Array.from({ length: 25 }, (_, i) => ({ id: String(i), created_at: `2026-09-${String(i + 1).padStart(2, '0')}`, start_date: '2026-09-01' }));
    const page = context.getLeaveRequestPage(rows, { month: '', status: '', currentPage: 2, itemsPerPage: 10 });
    assert.equal(page.count, 25);
    assert.equal(page.rows.length, 10);
    assert.equal(page.rows[0].id, '14');
    const last = context.getLeaveRequestPage(rows, { month: '', status: '', currentPage: 8, itemsPerPage: 10 });
    assert.equal(last.currentPage, 3);
    assert.equal(last.rows.length, 5);
});
test('both appraisal dropdowns display only labels and preserve scoring', () => {
    const ctx = vm.createContext({});
    const common = read('staff/staff-common.js');
    const sidebar = read('staff/staff-sidebar.js');
    vm.runInContext(['appraisalRatingLevels', 'appraisalScoreFromLabel', 'appraisalRatingOptionsHtml'].map(name => extract(common, name, '')).join('\n'), ctx);
    vm.runInContext(extract(sidebar, 'performanceRatingOptions', '    '), ctx);
    const expected = ['Poor', 'Fair', 'Good', 'Very Good', 'Outstanding'];
    for (const render of [ctx.appraisalRatingOptionsHtml, ctx.performanceRatingOptions]) {
        const options = [...render(25).matchAll(/<option value="([^"]+)">([^<]+)<\/option>/g)];
        assert.deepEqual(options.map(option => option[2]), expected);
        assert.deepEqual(options.map(option => option[1]), expected);
    }
    assert.equal(ctx.appraisalScoreFromLabel('Poor'), 1);
    assert.equal(ctx.appraisalScoreFromLabel('Outstanding'), 5);
});
