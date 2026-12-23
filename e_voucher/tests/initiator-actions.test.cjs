const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const html=fs.readFileSync(path.join(__dirname,'../dashboard.html'),'utf8');
const cut=(a,b)=>html.slice(html.indexOf(a),html.indexOf(b,html.indexOf(a)));
test('initiators only see Cash Advance and Direct Expense; Operations retains all four actions',()=>{
 const nodes=new Map();
 const context=vm.createContext({currentUser:{role:'initiator'},currentView:'dashboard',document:{getElementById(id){if(!nodes.has(id))nodes.set(id,{classList:{toggle(){}},style:{}});return nodes.get(id);}},renderRequesterStats(){}});
 vm.runInContext(cut('    function renderCards()', '    function summarizeRequesterVouchers('),context);
 context.renderCards();
 const requester=nodes.get('requesterActionCards').innerHTML;
 assert.ok(requester.includes('Cash Advance'));assert.ok(requester.includes('Direct Expense'));assert.ok(!requester.includes('General Ledger'));assert.ok(!requester.includes('startNewSchedule'));
 context.currentUser.role='operations';context.renderCards();
 const operations=nodes.get('actionCards').innerHTML;assert.ok(operations.includes('General Ledger'));assert.ok(operations.includes('startNewSchedule'));
});
test('initiators cannot reopen hidden composers through saved drafts or direct entry calls',async()=>{
 const context=vm.createContext({window:{},currentUser:{role:'initiator'}});
 vm.runInContext(cut('    window.startNewSchedule =','    let generalLedgerFiles')+cut('    window.startGeneralLedgerEntry =','    window.addGeneralLedgerCc =')+cut('    window.openScheduleComposer =','    window.closeScheduleComposer ='),context);
 context.window.startNewSchedule();await context.window.startGeneralLedgerEntry();context.window.openScheduleComposer();
});
