const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');
const context = {window: {}};
vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../js/kpi-core.js'), 'utf8'), context);
const api = context.window.HRHubKpi;
const score = (measurement_type, target_value, current_value, direction) => api.calculateAchievement({measurement_type,target_value,current_value,direction});
test('all six formats score their targets and partial progress', () => {
  assert.equal(score('percentage',95,95),100);
  assert.equal(score('ratio',8,4),50);
  assert.equal(score('number',5000000,2500000),50);
  assert.equal(score('time',10,20),50);
  assert.equal(score('time',10,8),100);
  assert.equal(score('index',50,25),50);
  assert.equal(score('yesno','Yes','Yes'),100);
  assert.equal(score('yesno','No','No'),100);
  assert.equal(score('yesno','No','Yes'),0);
});
test('missing results do not achieve time or binary targets', () => {
  for (const value of ['',null,undefined]) {
    assert.equal(score('time',10,value),0);
    assert.equal(score('yesno','No',value),0);
  }
  assert.equal(score('number','',0),0);
  assert.equal(score('index',0,-10),0);
  assert.equal(score('index',-20,-10),100);
  assert.equal(score('index',-20,-30),0);
});
test('only absolute counts and amounts accumulate', () => {
  for (const type of ['number','amount','deposits']) assert.equal(api.progressValue({measurement_type:type,current_value:10},5),'15');
  for (const type of ['percentage','ratio','time','index']) assert.equal(api.progressValue({measurement_type:type,current_value:10},5),'5');
  assert.equal(api.progressValue({measurement_type:'yesno',current_value:'Yes'},'No'),'No');
});
test('invalid values and percentage bounds are rejected', () => {
  for (const value of ['',null,'nope',Infinity,-1,101]) assert.ok(api.validateValue('percentage',value));
  assert.equal(api.validateValue('percentage',95.5),'');
  assert.equal(api.validateValue('index',-50),'');
  assert.ok(api.validateValue('time',0,true));
  assert.ok(api.validateValue('yesno','Maybe'));
  assert.throws(() => api.progressValue({measurement_type:'percentage'},200));
});
test('binary and score/index expose the correct measurement units', () => {
  assert.deepEqual(
    JSON.parse(JSON.stringify(api.unitConfig('yesno'))),
    { label: 'Outcome', defaultValue: 'Yes / No', placeholder: 'Yes / No', locked: true }
  );
  assert.deepEqual(
    JSON.parse(JSON.stringify(api.unitConfig('index'))),
    { label: 'Score scale / unit', defaultValue: 'points', placeholder: 'e.g. NPS points or score', locked: false }
  );
});
test('weighted summaries use format aware achievement', () => {
  assert.equal(api.calculateOverallScore([
    {measurement_type:'time',target_value:10,current_value:20,weight:60},
    {measurement_type:'yesno',target_value:'No',current_value:'No',weight:40}
  ]),70);
});

test('appraisal KPI summaries share the same measurement scoring', () => {
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../js/staff-performance-summary.js'), 'utf8'), context);
  for (const row of [
    {measurement_type:'time',target_value:10,current_value:20},
    {measurement_type:'yesno',target_value:'No',current_value:'No'},
    {measurement_type:'index',target_value:-20,current_value:-30}
  ]) {
    const summary = context.window.StaffPerformanceSummary.summarize({},[row],{deposit:0,kpi:100,self:0,supervisor:0,training:0});
    assert.equal(summary.scores.kpi,api.calculateAchievement(row));
  }
});
