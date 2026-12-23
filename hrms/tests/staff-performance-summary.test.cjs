const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '../js/staff-performance-summary.js'), 'utf8');
function api() {
    const context = { window: {}, console: { warn() {} } };
    vm.createContext(context);
    vm.runInContext(fs.readFileSync(path.join(__dirname, '../js/kpi-core.js'), 'utf8'), context);
    vm.runInContext(source, context);
    return context.window.StaffPerformanceSummary;
}
const appraisal = {
    id: 'appraisal-1', created_at: '2026-05-10T12:00:00Z', final_rating: 4.5,
    self_rating: [{ rating: 5, weight: 25 }, { rating: 3, weight: 75 }],
    supervisor_rating: [{ rating: 4, weight: 100 }]
};
const kpis = [
    { parameter_name: 'Deposit Mobilization', measurement_type: 'deposits', target_value: 100, current_value: 50, weight: 100 },
    { parameter_name: 'Calls', target_value: 100, current_value: 90, weight: 100 }
];

test('aggregate averages self and supervisor independently of component weights', () => {
    const scoring = api();
    const first = scoring.summarize(appraisal, kpis, { deposit: 20, kpi: 40, self: 20, supervisor: 20 });
    assert.equal(first.scores.self, 70);
    assert.equal(first.total, 75);
    const second = scoring.summarize(appraisal, kpis, { deposit: 50, kpi: 10, self: 10, supervisor: 30 });
    assert.equal(second.total, 75);
    assert.match(scoring.render(second), /50%/);
    assert.match(scoring.render(second), /75\/100/);
    assert.equal(appraisal.final_rating, 4.5);
});

test('component weights do not alter the equal assessment split', () => {
    const scoring = api();
    const weights = { deposit: 100, kpi: 0, self: 0, supervisor: 0 };
    const summary = scoring.summarize(appraisal, [{ ...kpis[0], current_value: 0 }], weights);
    assert.equal(summary.total, 75);
    assert.equal(scoring.scoreText(summary.total), '75/100');
    assert.throws(() => scoring.summarize(appraisal, kpis, { ...weights, self: 20 }), /total 100/);
});

function clientFor(weights, error = null) {
    const queries = [];
    const client = { from(table) {
        const query = { table, filters: [] };
        queries.push(query);
        const builder = {
            select() { return this; },
            eq(key, value) { query.filters.push([key, value]); return this; },
            gte(key, value) { query.filters.push([key, value]); return this; },
            lte(key, value) { query.filters.push([key, value]); return this; },
            maybeSingle() { return Promise.resolve({ data: { performance_score_weights: weights }, error }); },
            order() { return Promise.resolve({ data: kpis, error: null }); }
        };
        return builder;
    } };
    return { client, queries };
}

test('loads organization weights again on reopen and scopes KPIs to staff and quarter', async () => {
    const scoring = api();
    const weights = { deposit: 20, kpi: 40, self: 20, supervisor: 20 };
    const { client, queries } = clientFor(weights);
    const staff = { id: 'staff-1', organization_id: 'org-1' };
    const rows = await scoring.attach(client, staff, [appraisal, { ...appraisal, id: 'appraisal-2' }]);
    assert.equal(rows[0].performanceSummary.total, 75);
    assert.equal(queries.filter(query => query.table === 'staff_kpi_progress').length, 1);
    assert.deepEqual(queries[0].filters, [['id', 'org-1']]);
    assert.deepEqual(queries[1].filters, [['staff_id', 'staff-1'], ['period_start', '2026-04-01'], ['period_end', '2026-06-30']]);
    Object.assign(weights, { deposit: 50, kpi: 10, self: 10, supervisor: 30 });
    const refreshed = await scoring.attach(client, staff, [appraisal]);
    assert.equal(refreshed[0].performanceSummary.total, 75);
    assert.equal(refreshed[0].final_rating, 4.5);
});

test('failed settings load preserves the appraisal and does not substitute fixed weights', async () => {
    const scoring = api();
    const { client } = clientFor(null, { message: 'Permission denied' });
    const rows = await scoring.attach(client, { id: 'staff-1', organization_id: 'org-1' }, [appraisal]);
    assert.equal(rows[0].performanceSummary, null);
    assert.equal(rows[0].final_rating, 4.5);
    assert.match(scoring.render(rows[0].performanceSummary), /Unable to load/);
});

test('pending appraisal hides its calculated score until HR completes it', () => {
    const scoring = api();
    const summary = scoring.summarize(appraisal, kpis, { deposit: 20, kpi: 40, self: 20, supervisor: 20 });
    assert.match(scoring.render(summary, false), /after HR completes the appraisal/);
    assert.doesNotMatch(scoring.render(summary, false), /Aggregate \(Self \+ Supervisor\) \/ 2/);
    assert.match(scoring.render(summary, true), /Aggregate \(Self \+ Supervisor\) \/ 2/);
});

test('named KPI appraisal ratings replace the separate KPI progress score', () => {
    const scoring = api();
    const rated = { ...appraisal, kpi_self_rating: [{ rating_label: 'Poor', weight: 50 }, { rating_label: 'Outstanding', weight: 50 }] };
    const summary = scoring.summarize(rated, kpis, { deposit: 20, kpi: 40, self: 20, supervisor: 20 });
    assert.equal(summary.scores.kpi, 60);
});

test('Staff scoring agrees with HR for complete and incomplete appraisals', () => {
    const hr = fs.readFileSync(path.join(__dirname, '../hr/hr-appraisal.html'), 'utf8');
    const context = {window: {}};
    vm.createContext(context);
    vm.runInContext(fs.readFileSync(path.join(__dirname, '../js/kpi-core.js'), 'utf8'), context);
    const names = ['appraisalScoreFromLabel', 'appraisalScoreFromRow', 'averageScoreFromRows', 'calculateKpiScore', 'calculateWeightedKpiScore', 'isDepositKpiRow', 'splitKpiRows', 'calculateAppraisalScore'];
    for (const name of names) {
        const match = hr.match(new RegExp('        function ' + name + '\\([^\\n]*\\) \\{[\\s\\S]*?\\n        \\}'));
        assert.ok(match, name);
        vm.runInContext(match[0], context);
    }
    const scoring = api();
    for (const weights of [{ deposit: 20, kpi: 40, self: 20, supervisor: 20 }, { deposit: 0, kpi: 0, self: 60, supervisor: 40 }]) {
        context.perfWeights = weights;
        for (const record of [appraisal, { ...appraisal, supervisor_rating: [] }, { ...appraisal, self_rating: [], supervisor_rating: [] }]) {
            const split = context.splitKpiRows(kpis);
            const expected = context.calculateAppraisalScore(context.calculateWeightedKpiScore(split.regular), context.averageScoreFromRows(record.self_rating), context.averageScoreFromRows(record.supervisor_rating), context.calculateWeightedKpiScore(split.deposit));
            assert.equal(scoring.summarize(record, kpis, weights).total, expected);
        }
    }
});

test('aggregate preserves decimals and requires both assessment scores', () => {
    const scoring = api();
    const rated = {self_rating:[{rating:3.5,weight:100}],supervisor_rating:[{rating:4.05,weight:100}],final_rating:3.9};
    assert.equal(scoring.summarize(rated,[],{deposit:0,kpi:0,self:40,supervisor:60}).total,75.5);
    assert.equal(scoring.summarize({...rated,supervisor_rating:[]},[],{deposit:0,kpi:0,self:40,supervisor:60}).total,null);
});
