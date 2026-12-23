const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const source = fs.readFileSync(require('node:path').join(__dirname, '../staff/staff-approvals.js'), 'utf8');
const context = { appraisalScoreFromRow: row => Number(row.rating) };
vm.createContext(context);
vm.runInContext(source.slice(source.indexOf('function reviewRank(score)'), source.indexOf('function reviewQuarterKey(')), context);
test('missing supervisor ratings show N/A without crashing', () => {
    for (const rows of [undefined, null, {}, '']) {
        assert.equal(context.reviewSelfScore(rows, rows), 'N/A');
        assert.equal(context.reviewAggregateScore([{ rating: 3, weight: 25 }], rows), 'N/A');
    }
});
test('missing metrics still allow saved rating weights', () => {
    assert.equal(context.reviewSelfScore([{ rating: 3, weight: 25 }]), '60/100');
});
test('valid weighted ratings retain their score', () => {
    assert.equal(context.reviewSelfScore([{ parameter: 'A', rating: 5 }, { parameter: 'B', rating: 1 }], [{ name: 'A', weight: 75 }, { name: 'B', weight: 25 }]), '80/100');
});
test('null rows and metrics cannot crash the detail view', () => {
    assert.equal(context.reviewSelfScore([null, { rating: 5, weight: 25 }], [null]), '100/100');
});
