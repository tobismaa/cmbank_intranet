const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root = path.resolve(__dirname, '..');
function extract(source, name) {
 const match = source.match(new RegExp('        (?:async )?function '+name+'\\([^]*?^        }', 'm'));
 assert.ok(match, name); return match[0];
}
for (const deposit of [false,true]) {
 const file = deposit ? 'hr-deposits.html' : 'hr-kpi.html';
 const source = fs.readFileSync(path.join(root,'hr',file),'utf8');
 test(file+' inline scripts parse',()=>{
  for(const match of source.matchAll(/<script\b[^>]*>([^]*?)<\/script>/gi)) new vm.Script(match[1]);
 });
 test(file+' keeps templates and report rows in their own module',async()=>{
  const data={
   kpi_groups:[{id:'kpi'},{id:'deposit'}],
   kpi_group_items:[{group_id:'kpi',measurement_type:'percentage',parameter_name:'Deposit processing accuracy'}, {group_id:'deposit',measurement_type:'deposits',parameter_name:'September mobilization'}],
   staff_kpi_progress:[{id:'regular',measurement_type:'percentage',parameter_name:'Deposit processing accuracy'}, {id:'money',measurement_type:'deposits',parameter_name:'September mobilization'}]
  };
  const context=vm.createContext({currentOrg:'org',staffList:[{id:'staff'}],kpiGroups:[],groupItems:{},kpiProgress:[],
   document:{body:{classList:{contains:()=>deposit}}},renderKpiGroups(){},showPageAlert(){throw Error('Unexpected load error');},console,
   supabaseClient:{from(name){return {select(){return this},eq(){return this},in(){return this},order(){return Promise.resolve({data:data[name],error:null})}}}}
  });
  for(const name of ['isDepositKpiProgressRow','isDepositTemplateItem','loadKpiGroups','loadKpiProgress']) vm.runInContext(extract(source,name),context);
  await context.loadKpiGroups();await context.loadKpiProgress();
  assert.deepEqual(Array.from(context.kpiGroups,g=>g.id),[deposit?'deposit':'kpi']);
  assert.deepEqual(Array.from(context.kpiProgress,g=>g.id),[deposit?'money':'regular']);
 });
}
test('deposit assignments neither consume KPI weight nor create duplicate KPI conflicts',()=>{
 const source=fs.readFileSync(path.join(root,'hr/hr-kpi.html'),'utf8');
 const config=fs.readFileSync(path.join(root,'js/hr-kpi-configuration.js'),'utf8');
 const context=vm.createContext({});
 vm.runInContext(extract(source,'isDepositKpiProgressRow'),context);
 vm.runInContext(config.match(/function regularKpiAssignmentsForStaff\([^]*?^}/m)[0],context);
 const rows=context.regularKpiAssignmentsForStaff([
  {staff_id:'s',measurement_type:'deposits',parameter_name:'Monthly target',weight:70},
  {staff_id:'s',measurement_type:'number',parameter_name:'Monthly target',weight:20},
  {staff_id:'other',measurement_type:'number',weight:80}
 ],'s');
 assert.equal(rows.length,1);
 assert.equal(rows.reduce((sum,row)=>sum+row.weight,0),20);
});
