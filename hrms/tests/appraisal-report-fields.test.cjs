const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const overview = fs.readFileSync(path.join(__dirname, '../hr/hr-appraisal-overview.js'), 'utf8');
const report = fs.readFileSync(path.join(__dirname, '../hr/hr-appraisal-report.js'), 'utf8');

test('overview resolves payroll and role names and exports all nine columns', () => {
  const elements = {overviewCycle:{value:'Q1 2026'},overviewMessage:{}};
  let exported, pdfText;
  const XLSX = {utils:{book_new:()=>({}),aoa_to_sheet:rows=>({rows}),book_append_sheet:(book,sheet)=>{book.sheet=sheet;}},writeFile:book=>{exported=book;}};
  const jspdf = require('../js/vendor/jspdf-4.2.1.umd.min.js');
  const previousSave = jspdf.jsPDF.API.save;
  jspdf.jsPDF.API.save = function(){pdfText=this.output();};
  try {
    const context = vm.createContext({window:{XLSX,jspdf},XLSX,$:id=>elements[id],getAppraisalQuarter:()=>({quarter:1,year:2026}),averageScoreFromRows:rows=>rows?.length ? rows[0].rating : null});
    vm.runInContext(overview.slice(overview.indexOf('  const headings'),overview.indexOf('  let records')) + overview.slice(overview.indexOf('  function comments'), overview.indexOf('  async function allRows')) + overview.slice(overview.indexOf('  function exportMeta'),overview.indexOf('  const isOpen')),context);
    vm.runInContext(`const levels = new Map([['l1',{name:'Grade 7'}]]), roles = new Map([['r1',{name:'Analyst'}]]);
      const person = {id:'s1',name:'Ada',payroll_level_id:'l1',role_id:'r1'};
      const row = overviewRow({supervisor_id:'manager',self_rating:[{rating:3.5}],supervisor_rating:[{rating:4.05}]},person,levels,roles,new Map([['manager',{other_names:'Jane',surname:'Doe'}]]));
      var visible = [row]; exportXls(); exportPdf();
      var missing = overviewRow({}, {id:'s2'},levels,roles);
      var historical = overviewRow({role_snapshot:{name:'Former role'}},person,levels,roles);`,context);
    assert.equal(elements.overviewMessage.textContent, undefined);
    assert.deepEqual(Array.from(exported.sheet.rows[6]), ['Ada','Grade 7','Analyst','Jane Doe',70,'—',81,'—',75.5]);
    assert.equal(exported.sheet['!autofilter'].ref,'A6:I7');
    assert.equal(exported.sheet['!merges'][0].e.c,8);
    assert.match(pdfText,/Grade 7/); assert.match(pdfText,/Analyst/); assert.match(pdfText,/Jane Doe/);
    assert.equal(context.missing[9],'Not assigned'); assert.equal(context.missing[10],'Not assigned'); assert.equal(context.missing[11],'Not assigned');
    assert.equal(context.historical[10],'Former role');
  } finally { jspdf.jsPDF.API.save=previousSave; }
});

test('reviews omit terminal statuses while retaining all ongoing stages', async () => {
  const statuses=['completed','approved','finalized','finalised','complete','cancelled','canceled','pending','draft','submitted','supervisor_completed'];
  const rows=statuses.map(status=>({id:status,staff_id:'s1',status}));
  const page=fs.readFileSync(path.join(__dirname,'../hr/hr-appraisal.html'),'utf8');
  const normalize=page.slice(page.indexOf('        function normalizeAppraisalStatus'),page.indexOf('        function quarterPeriodForYear'));
  const elements={reportMessage:{},reportRefresh:{}};
  const context=vm.createContext({currentOrg:'org',$:id=>elements[id],render:()=>{},options:()=>{},reportRow:row=>[row.id,'Ada','Q1',row.status],supabaseClient:{from:table=>({select(){return this;},eq(){return this;},in(){return this;},order(){return this;},async range(){return {data:table==='staff'?[{id:'s1'}]:rows};}})}});
  vm.runInContext('let loading=false; var records=[];'+normalize+report.slice(report.indexOf('  async function allRows'),report.indexOf('  function options'))+report.slice(report.indexOf('  async function load'),report.indexOf('  function exportXls')),context);
  await vm.runInContext('load()',context);
  assert.deepEqual(Array.from(context.records,row=>row[3]).sort(),['draft','pending','submitted','supervisor_completed']);
});
