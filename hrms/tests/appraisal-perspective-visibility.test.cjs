const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const read=file=>fs.readFileSync(path.join(__dirname,'..',file),'utf8');
test('dashboard self assessment only renders perspectives with parameters',()=>{
 const source=read('staff/staff-sidebar.js');
 const start=source.indexOf('    function performanceSelfAssessmentForm('),end=source.indexOf('    async function performanceSafeUpdate',start);
 const context={escapeHtml:String,performancePeriodLabel:()=>'',performanceDisplayLabel:String,performanceRatingOptions:()=>'',performanceKpiParameters:()=>''};
 vm.createContext(context);vm.runInContext(source.slice(start,end),context);
 const html=context.performanceSelfAssessmentForm({period_start:'2026-10-01',period_end:'2026-12-31'},'Officer',[{name:'Delivery',weight:100,category:'Core'}],{},[{name:'Empty HR section'},{name:'Core'}]);
 assert.match(html,/>Core</);assert.match(html,/Delivery/);
 assert.doesNotMatch(html,/Empty HR section|Innovation and Learning|No parameters/);
 assert.match(html,/dashboard-perspective-tab active/);
});
test('standalone appraisal grouping excludes empty configured sections',()=>{
 const source=read('staff/staff-appraisal.js');
 const start=source.indexOf('function buildPerspectiveSections('),end=source.indexOf('function showPerspectivePane(',start);
 const context={appraisalZohoMetrics:(_,parameters)=>parameters};vm.createContext(context);vm.runInContext(source.slice(start,end),context);
 const groups=context.buildPerspectiveSections('Officer',[{name:'Delivery',category:'Core'}],[{name:'Empty HR section'},{name:'Core'}]);
 assert.equal(groups.length,1);assert.equal(groups[0].name,'Core');
 assert.equal(context.buildPerspectiveSections('Officer',[],[{name:'Empty HR section'}]).length,0);
});
test('HR summaries omit empty perspectives while preserving historical rated parameters',()=>{
 const window={};vm.runInNewContext(read('js/appraisal-review-summary.js'),{window});
 const html=window.HRAppraisalSummary.render({raw:{self_rating:[{parameter:'Historical delivery',weight:100,rating:4,perspective_name:'Old Core'}]},role:{appraisal_sections:[{name:'Empty HR section'}],parameters:[]}});
 assert.doesNotMatch(html,/Empty HR section|No parameters configured/);
 assert.match(html,/Historical delivery/);assert.match(html,/Old Core/);
});

test('dashboard self assessment omits the KPI section when no KPIs were assigned',()=>{
 const source=read('staff/staff-sidebar.js');const start=source.indexOf('    function performanceKpiParameters('),end=source.indexOf('    function performanceDefaultMetrics(',start);
 const context={window:{},escapeHtml:String,performanceRatingOptions:()=>''};vm.createContext(context);vm.runInContext(source.slice(start,end),context);
 assert.equal(context.performanceKpiParameters({performanceSummary:{kpis:[]}}),'');
 assert.equal(context.performanceKpiParameters({}),'');
 assert.match(context.performanceKpiParameters({performanceSummary:{kpis:[{id:'k1',parameter_name:'Customer response',weight:100}]}}),/Customer response/);
});
