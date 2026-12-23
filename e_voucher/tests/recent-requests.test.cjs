const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const html=fs.readFileSync(path.join(__dirname,'../dashboard.html'),'utf8');
function context(extra={}) {
  const c=vm.createContext({parseDate:value=>value?.toDate?value.toDate():new Date(value),...extra});
  vm.runInContext(html.slice(html.indexOf('    function dashboardRecordInScope('),html.indexOf('    function renderDashboardOverview(')),c);return c;
}
test('recent requests mix types and sort by update time with missing timestamps last',()=>{
  const c=context();const rows=[{id:'expense',createdAt:'2026-10-01',updatedAt:'2026-10-21'},{id:'gl',createdAt:'2026-10-20'},{id:'settlement',createdAt:'2026-10-19'},{id:'advance',createdAt:'2026-10-18'},{id:'undated'}];
  assert.deepEqual(Array.from(c.latestDashboardRecords(rows),v=>v.id),['expense','gl','settlement','advance','undated']);assert.equal(c.latestDashboardRecords(rows,2).length,2);
});
test('scope includes handled records and Operations posting while keeping unrelated requests out',()=>{
  const c=context(),operations={role:'operations',uid:'op1'},requester={role:'initiator',uid:'u1'};
  assert(c.dashboardRecordInScope({currentStep:'posting'},operations));assert(c.dashboardRecordInScope({currentStep:'coo',workflow:[{role:'operations'}]},operations));assert(!c.dashboardRecordInScope({currentStep:'coo',workflow:[{role:'fincon'}]},operations));
  assert(c.dashboardRecordInScope({createdById:'u1'},requester));assert(c.dashboardRecordInScope({initiatorId:'u1'},requester));assert(!c.dashboardRecordInScope({initiatorId:'u2'},requester));
});
test('team overview merges vouchers, settlements, schedules and GL records with proper routing metadata',async()=>{
  const docs=rows=>({docs:rows.map(row=>({id:row.id,data:()=>row}))});let displayed;
  const c=context({db:{collection:name=>({get:async()=>docs(name==='vouchers'?[{id:'expense',voucherType:'expense',currentStep:'operations',updatedAt:'2026-10-20'},{id:'settlement',voucherType:'cash_advance',originalAdvanceId:'advance',currentStep:'operations',updatedAt:'2026-10-21'},{id:'other',currentStep:'coo'}]:[{id:'gl',recordType:'general_ledger',totalAmount:1200,currentStep:'operations',updatedAt:'2026-10-19'},{id:'schedule',totalAmount:800,currentStep:'operations',updatedAt:'2026-10-18'}])})},currentUser:{role:'operations',uid:'op1'},currentView:'dashboard',renderDashboardOverview:rows=>{displayed=rows;},setOverviewMessage:()=>assert.fail('Unexpected loading error')});
  await c.loadTeamOverview();assert.deepEqual(Array.from(displayed,r=>r.id),['settlement','expense','gl','schedule']);assert.equal(displayed[2].dashboardKind,'schedule');assert.equal(displayed[2].voucherType,'general_ledger');assert.equal(displayed[2].amount,1200);assert.equal(displayed[3].voucherType,'schedule');
});
