const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const context = { window: {} };
vm.runInNewContext(fs.readFileSync(require('node:path').join(__dirname, '../js/appraisal-review-summary.js'), 'utf8'), context);
const role = { parameters: [{ name: 'Delivery', weight: 25, category: 'Core Function' }] };

test('parameter and total aggregates average self and supervisor equally', () => {
    const html = context.window.HRAppraisalSummary.renderRecord({
        self_rating: [{ parameter: 'Delivery', weight: 25, rating: 4 }],
        supervisor_rating: [{ parameter: 'Delivery', weight: 25, rating: 2 }]
    }, role);
    assert.match(html, /20\/25/);
    assert.match(html, /10\/25/);
    assert.match(html, /15\/25/);
    assert.match(html, /Aggregate: 60\/100/);
    assert.match(html, /Self \(50%\)/);
    assert.match(html, /Supervisor \(50%\)/);
});

test('missing supervisor rating leaves aggregate unavailable', () => {
    const html = context.window.HRAppraisalSummary.renderRecord({ self_rating: [{ parameter: 'Delivery', weight: 25, rating: 4 }] }, role);
    assert.match(html, /Aggregate: N\/A/);
    assert.match(html, /data-label="Aggregate"><strong>N\/A/);
});
