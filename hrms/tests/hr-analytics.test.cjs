const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const context = { window: {}, document: { getElementById() { return null; } } };
vm.createContext(context);
vm.runInContext(fs.readFileSync(path.join(__dirname, '../hr/hr-analytics.js'), 'utf8'), context);
const math = context.window.HRAnalyticsMath;
const range = { from: Date.parse('2026-09-01'), to: Date.parse('2026-09-30') };

test('includes both date boundaries and excludes records outside the range', () => {
    assert.equal(math.inRange('2026-09-01T23:00:00Z', range), true);
    assert.equal(math.inRange('2026-09-30', range), true);
    assert.equal(math.inRange('2026-10-01', range), false);
    assert.equal(math.inRange(null, range), false);
});
test('clips leave crossing either boundary instead of charging the whole request', () => {
    assert.equal(math.leaveDays({ start_date: '2026-08-30', end_date: '2026-09-03' }, range), 3);
    assert.equal(math.leaveDays({ start_date: '2026-09-29', end_date: '2026-10-02' }, range), 2);
    assert.equal(math.leaveDays({ start_date: '2026-08-01', end_date: '2026-08-02' }, range), 0);
});
test('previous period has equal inclusive duration and does not overlap', () => {
    const previous = math.previous(range);
    assert.equal(previous.to, range.from - 86400000);
    assert.equal(previous.to - previous.from, range.to - range.from);
});
test('appraisal dates resolve to quarters unless explicit period dates exist', () => {
    assert.equal(JSON.stringify(math.cycle({ created_at: '2026-08-02' })), JSON.stringify(['2026-07-01', '2026-09-30']));
    const period = math.cycle({ period_start: '2026-09-01', period_end: '2026-09-15' });
    assert.equal(math.overlap(...period, range), true);
    assert.equal(math.overlap('2026-07-01', '2026-08-31', range), false);
});
