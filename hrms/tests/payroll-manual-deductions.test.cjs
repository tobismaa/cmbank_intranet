const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const html = fs.readFileSync(path.join(__dirname, '../hr/hr-payroll.html'), 'utf8');
const source = [...html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)].map(m => m[1]).join('\n');
function extract(name) {
    const start = source.indexOf(`function ${name}(`);
    return source.slice(start, source.indexOf('\n        }', start) + 10);
}
function context() {
    const ctx = vm.createContext({ payrollLevels: [], payrollLevelItemsByLevelId: new Map() });
    vm.runInContext(['isManualDeduction', 'payrollItemAmount', 'computePayrollFromLevel', 'computePayrollForStaff'].map(extract).join('\n'), ctx);
    return ctx;
}
test('inline scripts parse', () => {
    for (const m of html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)) new vm.Script(m[1]);
});
test('comma formatted amounts preserve decimals and parse correctly for saving', () => {
    const ctx = context();
    vm.runInContext(['parsePayrollAmount', 'formatPayrollInput'].map(extract).join('\n'), ctx);
    for (const [value, formatted, number] of [
        ['100000', '100,000', 100000],
        ['1234567.50', '1,234,567.50', 1234567.5],
        ['-2500.25', '-2,500.25', -2500.25],
        ['', '', 0],
        ['1,000.', '1,000.', 1000]
    ]) {
        assert.equal(ctx.formatPayrollInput(value), formatted);
        assert.equal(ctx.parsePayrollAmount(formatted), number);
    }
    assert.equal(ctx.formatPayrollInput(100000, true), '100,000.00');
    assert.equal(ctx.formatPayrollInput('1,234.5', true), '1,234.50');
    assert.equal(ctx.formatPayrollInput('', true), '0.00');
    assert.equal(ctx.formatPayrollInput('1234.567', true), '1,234.57');
});
test('NHF, pension and tax remain zero without entered amounts', () => {
    const result = context().computePayrollFromLevel({ basic_salary: 100000 }, []);
    assert.equal(result.tax, 0);
    assert.equal(result.nhfMonthly, 0);
    assert.equal(result.pensionMonthly, 0);
    assert.equal(result.nhisMonthly, 5000);
    assert.equal(result.netPay, 95000);
});
test('manual deductions are subtracted once and match staff totals and payslip items', () => {
    const ctx = context();
    const level = { id: 'firebase-level', basic_salary: 100000 };
    const items = [
        { name: 'HOUSING ALLOWANCE', type: 'allowance', amount_type: 'percentage', percentage: 20 },
        ...[['NHF', 1000], ['PENSION', 3000], ['TAX', 2000]].map(([name, amount]) => ({ name, amount, type: 'deduction', amount_type: 'fixed' }))
    ];
    ctx.payrollLevels.push(level);
    ctx.payrollLevelItemsByLevelId.set(level.id, items);
    const result = ctx.computePayrollForStaff({ payroll_level_id: level.id });
    assert.equal(result.grossPay, 120000);
    assert.equal(result.deductionsTotal, 11000);
    assert.equal(result.netPay, 109000);
    assert.equal(result.lineItems.filter(item => item.name.toLowerCase() === 'tax').length, 1);
    assert.equal(result.tax, 2000);
});
test('manual deduction names cannot trigger percentage calculation or count as allowances', () => {
    const result = context().computePayrollFromLevel({ basic_salary: 100000 }, [
        { name: ' pension ', type: 'allowance', amount_type: 'percentage', percentage: 80, amount: 500 }
    ]);
    assert.equal(result.pensionMonthly, 500);
    assert.equal(result.grossPay, 100000);
    assert.equal(result.netPay, 94500);
});

test('imported paygroups apply only entered deductions throughout staff payroll', () => {
    const ctx = context();
    const level = { id: 'imported-level', basic_salary: 100000, nhis_enabled: false };
    const items = [
        { name: 'HOUSING ALLOWANCE', type: 'allowance', amount_type: 'fixed', amount: 20000 },
        { name: 'NHF', type: 'deduction', amount_type: 'fixed', amount: 1000 },
        { name: 'PENSION', type: 'deduction', amount_type: 'fixed', amount: 3000 },
        { name: 'TAX', type: 'deduction', amount_type: 'fixed', amount: 2000 }
    ];
    ctx.payrollLevels.push(level);
    ctx.payrollLevelItemsByLevelId.set(level.id, items);
    const result = ctx.computePayrollForStaff({ payroll_level_id: level.id });
    assert.equal(result.nhisMonthly, 0);
    assert.equal(result.deductionsTotal, 6000);
    assert.equal(result.netPay, 114000);
    assert.equal(result.lineItems.filter(item => item.type === 'deduction').length, 3);
});

test('dashboard payroll agrees with the uploaded paygroup deductions', () => {
    const dashboard = fs.readFileSync(path.join(__dirname, '../hr/hr-script.js'), 'utf8');
    const ctx = vm.createContext({ payrollLevelsCache: [], payrollLevelItemsByLevelIdCache: new Map() });
    for (const name of ['computePayrollFromLevel', 'computePayrollForStaff']) {
        const start = dashboard.indexOf(`function ${name}(`);
        const end = dashboard.indexOf('\n}', start) + 2;
        vm.runInContext(dashboard.slice(start, end), ctx);
    }
    const level = { id: 'imported-level', basic_salary: 100000, nhis_enabled: false };
    ctx.payrollLevelsCache.push(level);
    ctx.payrollLevelItemsByLevelIdCache.set(level.id, [
        { name: 'HOUSING ALLOWANCE', type: 'allowance', amount_type: 'fixed', amount: 20000 },
        { name: 'NHF', type: 'deduction', amount_type: 'fixed', amount: 1000 },
        { name: 'PENSION', type: 'deduction', amount_type: 'fixed', amount: 3000 },
        { name: 'TAX', type: 'deduction', amount_type: 'fixed', amount: 2000 }
    ]);
    const result = ctx.computePayrollForStaff({ payroll_level_id: level.id });
    assert.equal(result.netPay, 114000);
    assert.equal(result.deductionsTotal, 6000);
});
