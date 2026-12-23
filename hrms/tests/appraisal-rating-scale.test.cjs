const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const common=fs.readFileSync(path.join(__dirname,'../staff/staff-common.js'),'utf8');
const context={};vm.createContext(context);
vm.runInContext(common.slice(common.indexOf('function appraisalRatingLevels()'),common.indexOf('function averageScoreFromRows(')),context);
test('new rating labels map to the requested five-point scale',()=>{
 for(const [label,score] of [['Outstanding',5],['Good',4],['Average',3],['Fair',2],['Poor',1]]){
  assert.equal(context.appraisalScoreFromLabel(label),score);
  assert.equal(context.appraisalLabelFromScore(score),label);
 }
 const options=context.appraisalRatingOptionsHtml(25);
 assert.match(options,/Outstanding - 5.0/);assert.match(options,/Good - 4.0/);assert.match(options,/Average - 3.0/);
 assert.ok(options.indexOf('Outstanding')<options.indexOf('Poor'));
});
test('saved numeric ratings remain authoritative over an older saved label',()=>{
 assert.equal(context.appraisalLabelFromRow({rating:3,rating_label:'Good'}),'Average');
 assert.equal(context.appraisalParameterPoints(4,25),'20/25');
 assert.equal(context.appraisalParameterPoints(1,25),'5/25');
});
test('HR summary uses the new scale and retains 40/60 aggregation',()=>{
 const window={};vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../js/appraisal-review-summary.js'),'utf8'),{window});
 const html=window.HRAppraisalSummary.render({raw:{self_rating:[{parameter:'Delivery',rating:4,weight:25}],supervisor_rating:[{parameter:'Delivery',rating:5,weight:25}]},role:{parameters:[{name:'Delivery',weight:25,perspective_name:'Core'}]}});
 assert.match(html,/Good - 4.0/);assert.match(html,/Outstanding - 5.0/);assert.match(html,/20\/25/);assert.match(html,/23\/25/);
});
