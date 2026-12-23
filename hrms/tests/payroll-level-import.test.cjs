const test = require('node:test');
const assert = require('node:assert/strict');
const { parseRows, validateTotals, templateHeaders, saveLevel } = require('../js/payroll-level-import.js');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const payrollHtml = fs.readFileSync(path.join(__dirname, '../hr/hr-payroll.html'), 'utf8');
const calculatorContext = vm.createContext({});
for (const name of ['isManualDeduction', 'payrollItemAmount', 'computePayrollFromLevel']) {
    const start = payrollHtml.indexOf(`function ${name}(`);
    vm.runInContext(payrollHtml.slice(start, payrollHtml.indexOf('\n        }', start) + 10), calculatorContext);
}
const compute = calculatorContext.computePayrollFromLevel;

test('parses formatted amounts, percentages and fixed deductions into payroll items', () => {
    const result = parseRows([
        ['Level Name', 'Basic Salary', 'Allowance %: Housing', 'Deduction: Pension', 'Deduction: Tax'],
        ['Officer', 'NGN 100,000.50', 20, '8,000', 0]
    ]);
    assert.deepEqual(result.errors, []);
    const level = result.levels[0];
    assert.equal(level.basic_salary, 100000.5);
    assert.equal(level.status, 'ready');
    assert.deepEqual(level.items, [
        { name: 'Housing', type: 'allowance', amount_type: 'percentage', amount: null, percentage: 20, sort_order: 0 },
        { name: 'PENSION', type: 'deduction', amount_type: 'fixed', amount: 8000, percentage: null, sort_order: 1 },
        { name: 'TAX', type: 'deduction', amount_type: 'fixed', amount: 0, percentage: null, sort_order: 2 }
    ]);
});

test('skips existing names regardless of case and spaces; preserves blank item cells', () => {
    const result = parseRows([
        ['Paygroup', 'Basic Pay', 'Allowance: Housing'],
        ['  Senior   Officer ', 200000, ''],
        ['', '', ''],
        ['Junior Officer', 0, 0]
    ], [{ name: 'senior officer' }]);
    assert.deepEqual(result.errors, []);
    assert.equal(result.levels[0].status, 'exists');
    assert.equal(result.levels[0].items.length, 0);
    assert.equal(result.levels[1].row, 4);
    assert.equal(result.levels[1].items[0].amount, 0);
});

test('rejects invalid amounts rather than converting them to zero', () => {
    for (const value of ['', 'abc', '-100', '12,34', '10.123', Infinity, '=100+50']) {
        assert.ok(parseRows([['Level Name', 'Basic Salary'], ['Officer', value]]).errors.length, String(value));
    }
});

test('requires template headings and rejects duplicated or unnamed financial columns', () => {
    assert.ok(parseRows([['Name', 'Salary'], ['Officer', 100]]).errors.length);
    assert.ok(parseRows([['Level', 'Basic Pay', 'Basic Salary'], ['Officer', 100, 100]]).errors.length);
    assert.ok(parseRows([['Level', 'Basic Pay', ''], ['Officer', 100, 50]]).errors.length);
    assert.ok(parseRows([['Level', 'Basic Pay'], ['Officer', 100, 50]]).errors.length);
    const repeated = parseRows([['Level', 'Basic Pay'], ['Officer', 100], [' officer ', 100]]);
    assert.deepEqual(repeated.errors, []);
    assert.equal(repeated.levels[1].status, 'duplicate');
});

test('enforces deduction types and fixed manual deductions', () => {
    for (const column of ['Allowance: NHIS', 'Deduction %: NHF', 'Allowance: Pension', 'Deduction %: Tax']) {
        assert.ok(parseRows([['Level', 'Basic Pay', column], ['Officer', 100, 10]]).errors.length, column);
    }
    assert.ok(parseRows([['Level', 'Basic Pay', 'Deduction: PAYE', 'Deduction: Tax'], ['Officer', 100, 10, 10]]).errors.length);
    assert.ok(parseRows([['Level', 'Basic Pay', 'Allowance %: Housing'], ['Officer', 100, 101]]).errors.length);
});

test('limits batch size and preserves Excel row numbers for errors', () => {
    const rows = Array.from({ length: 501 }, (_, index) => [`Level ${index}`, 100]);
    assert.ok(parseRows([['Level', 'Basic Pay'], ...rows]).errors.some(message => message.includes('500')));
    const result = parseRows([['Level', 'Basic Pay'], [], ['Invalid', 'bad']]);
    assert.match(result.errors[0], /Row 3:/);
});

test('template uses the requested 17 payroll headers in order', () => {
    assert.deepEqual(templateHeaders, ['PAYGROUP', 'BASIC PAY', 'HOUSING ALLOWANCE', 'CHILD EDUCATION', 'TRANSPORT', 'ENTERTAINMENT', 'UTILITY', 'DOMESTIC', 'WARDROBE', 'BASIC CLEANER', 'BASIC INTERN', 'BASIC SECURITY', 'GROSS PAY', 'NATIONAL HOUSING FUND', 'PENSION EMPLOYEE', 'TAX', 'NET PAY']);
});

test('standard payroll columns map to the existing calculator without counting totals as income', () => {
    const result = parseRows([templateHeaders, ['Officer', 100000, 20000, 0, 10000, 0, 0, 0, 0, 0, 0, 0, 130000, 2500, 8000, 5000, 114500]]);
    assert.deepEqual(result.errors, []);
    const level = result.levels[0];
    assert.equal(level.items.length, 13);
    assert.equal(level.items.find(item => item.name === 'NHF').amount, 2500);
    assert.equal(level.items.find(item => item.name === 'PENSION').amount, 8000);
    assert.ok(level.items.every(item => !/gross|net/i.test(item.name)));
    const totals = compute(level, level.items);
    assert.equal(totals.grossPay, 130000);
    assert.equal(totals.nhfMonthly, 2500);
    assert.equal(totals.pensionMonthly, 8000);
    assert.equal(totals.tax, 5000);
    assert.equal(totals.netPay, 114500);
    assert.equal(totals.nhisMonthly, 0);
    assert.deepEqual(validateTotals(result.levels, compute), []);
});

test('column matching tolerates the extra spaces and line breaks in payroll headings', () => {
    const result = parseRows([
        ['PAYGROUP', 'BASIC PAY', 'HOUSING   ALLOWANCE', 'NATIONAL HOUSING\n FUND', 'PENSION   EMPLOYEE', 'GROSS PAY', 'NET PAY'],
        ['Officer', 100000, 20000, 2500, 8000, '', '']
    ]);
    assert.deepEqual(result.errors, []);
    assert.equal(result.levels[0].items.find(item => item.name === 'HOUSING ALLOWANCE').amount, 20000);
    assert.equal(result.levels[0].items.find(item => item.name === 'NHF').amount, 2500);
    assert.deepEqual(validateTotals(result.levels, compute), []);
});

test('rejects conflicting totals using only spreadsheet deductions', () => {
    const result = parseRows([
        ['PAYGROUP', 'BASIC PAY', 'GROSS PAY', 'NET PAY'],
        ['Officer', 100000, 110000, 99000]
    ]);
    const errors = validateTotals(result.levels, compute);
    assert.equal(errors.length, 2);
    assert.match(errors[0], /Row 2.*GROSS PAY.*100000.00/);
    assert.match(errors[1], /NET PAY.*100000.00.*spreadsheet deductions/);
});

test('deduction aliases cannot be imported twice', () => {
    for (const headers of [
        ['NATIONAL HOUSING FUND', 'Deduction: NHF'],
        ['PENSION EMPLOYEE', 'Deduction: Pension'],
        ['TAX', 'Deduction: PAYE']
    ]) {
        assert.ok(parseRows([['PAYGROUP', 'BASIC PAY', ...headers], ['Officer', 100000, 1000, 1000]]).errors.some(error => /Duplicate column/.test(error)));
    }
});

test('keeps different SECURITY and INTERN rates as clearly named variants', () => {
    const result = parseRows([
        ['PAYGROUP', 'BASIC PAY', 'BASIC SECURITY', 'BASIC INTERN'],
        ['SECURITY', 0, 50000, 0], ['SECURITY', 0, 60000, 0],
        ['INTERN', 0, 0, 40000], ['INTERN', 0, 0, 45000], ['INTERN', 0, 0, 50000],
        ['INTERN', 0, 0, 45000]
    ]);
    assert.deepEqual(result.errors, []);
    assert.deepEqual(result.levels.map(level => level.name), ['SECURITY', 'SECURITY (2)', 'INTERN', 'INTERN (2)', 'INTERN (3)', 'INTERN (2)']);
    assert.equal(result.levels[5].status, 'duplicate');
    assert.equal(compute(result.levels[1], result.levels[1].items).netPay, 60000);
    assert.equal(compute(result.levels[3], result.levels[3].items).netPay, 45000);
});

test('generated variant labels cannot collide with an explicit paygroup in the sheet', () => {
    const result = parseRows([['PAYGROUP', 'BASIC PAY'], ['INTERN', 100], ['INTERN', 200], ['INTERN (2)', 300]]);
    assert.deepEqual(result.errors, []);
    assert.deepEqual(result.levels.map(level => level.name), ['INTERN', 'INTERN (3)', 'INTERN (2)']);
});

test('reported net-pay example no longer receives the extra 5% NHIS deduction', () => {
    const result = parseRows([
        ['PAYGROUP', 'BASIC PAY', 'HOUSING ALLOWANCE', 'TAX', 'GROSS PAY', 'NET PAY'],
        ['EXECUTIVE', 1228500, 1771500, 366916.96, 3000000, 2633083.04]
    ]);
    assert.deepEqual(result.errors, []);
    assert.deepEqual(validateTotals(result.levels, compute), []);
    assert.equal(compute(result.levels[0], result.levels[0].items).netPay, 2633083.04);
});

test('explicit NHIS is applied only once when supplied as a spreadsheet deduction', () => {
    const result = parseRows([['PAYGROUP', 'BASIC PAY', 'Deduction: NHIS', 'NET PAY'], ['Officer', 100000, 2000, 98000]]);
    assert.deepEqual(result.errors, []);
    assert.deepEqual(validateTotals(result.levels, compute), []);
    assert.equal(compute(result.levels[0], result.levels[0].items).netPay, 98000);
});

function clientWithResponses(responses) {
    const operations = [];
    return {
        operations,
        from(table) {
            const operation = { table, filters: [] };
            operations.push(operation);
            const builder = {
                insert(payload) { operation.action = 'insert'; operation.payload = payload; return builder; },
                delete() { operation.action = 'delete'; return builder; },
                eq(...filter) { operation.filters.push(filter); return builder; },
                select() { return builder; },
                single() { return builder; },
                then(resolve, reject) { return Promise.resolve(responses.shift()).then(resolve, reject); }
            };
            return builder;
        }
    };
}

test('saves the org-scoped level and correctly linked items', async () => {
    const level = parseRows([['Level', 'Basic Pay', 'Allowance: Housing'], ['Officer', 100000, 20000]]).levels[0];
    const client = clientWithResponses([{ data: { id: 'level-7' } }, { error: null }]);
    assert.equal(await saveLevel(client, 'org-1', level), 'level-7');
    assert.equal(client.operations[0].payload[0].organization_id, 'org-1');
    assert.equal(client.operations[0].payload[0].nhis_enabled, false);
    assert.equal(client.operations[1].payload[0].payroll_level_id, 'level-7');
    assert.equal(client.operations.length, 2);
});

test('cleans up items and the newly created level if saving items fails', async () => {
    const level = parseRows([['Level', 'Basic Pay', 'Allowance: Housing'], ['Officer', 100, 20]]).levels[0];
    const client = clientWithResponses([{ data: { id: 'level-7' } }, { error: new Error('Denied') }, { error: null }, { error: null }]);
    await assert.rejects(saveLevel(client, 'org-1', level), /Denied/);
    assert.deepEqual(client.operations.slice(2).map(operation => [operation.table, operation.action]), [['payroll_level_items', 'delete'], ['payroll_levels', 'delete']]);
    assert.deepEqual(client.operations[3].filters, [['id', 'level-7'], ['organization_id', 'org-1']]);
});

test('reports failed cleanup without deleting the parent of leftover items', async () => {
    const level = parseRows([['Level', 'Basic Pay', 'Allowance: Housing'], ['Officer', 100, 20]]).levels[0];
    const client = clientWithResponses([{ data: { id: 'level-7' } }, { error: new Error('Denied') }, { error: new Error('Cleanup denied') }]);
    await assert.rejects(saveLevel(client, 'org-1', level), /cleanup failed/);
    assert.equal(client.operations.length, 3);
});
