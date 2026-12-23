const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const html=fs.readFileSync(path.join(__dirname,'../dashboard.html'),'utf8');
const from=html.indexOf('    window.submitGeneralLedgerEntry ='),to=html.indexOf('    window.openScheduleComposer =',from);
function setup(users=[{id:'inactive',role:'fincon',active:false},{id:'fin1',role:'fincon',name:'Finance'}]){
 const fields={glDebitCode:{value:'100'},glCreditCode:{value:'200'},glEntryAmount:{value:'500'},glEntryNarration:{value:'Travel reimbursement\nfor branch visit'},glEntryMail:{value:''},generalLedgerSubmit:{disabled:false}};
 const saved=[],alerts=[];
 const context=vm.createContext({window:{},document:{getElementById:id=>fields[id]},currentUser:{uid:'op',role:'operations',name:'Operations'},allUsers:users,glCache:[{code:'100',name:'Expenses'},{code:'200',name:'Bank'}],schedEditId:null,schedResumeStep:null,generalLedgerCcUsers:[],generalLedgerFiles:[],generalLedgerExistingFiles:[{name:'Receipt'}],parseMoneyValue:Number,evAlert:message=>alerts.push(message),showLoading(){},hideLoading(){},closeModal(){},loadSidebarCounts(){},currentView:'dashboard',firebase:{firestore:{FieldValue:{arrayUnion:value=>[value],serverTimestamp:()=>1,delete:()=>null}}},createVoucherWithReference:async data=>saved.push(data),db:{collection:()=>({doc:()=>({update:async data=>saved.push(data)})})}});
 vm.runInContext(html.slice(from,to),context);return {context,fields,saved,alerts};
}
test('new entry submits to active FinCon without title or recipient inputs',async()=>{
 const s=setup();await s.context.window.submitGeneralLedgerEntry();assert.equal(s.saved.length,1);const row=s.saved[0];assert.equal(row.toUser,'fin1');assert.equal(row.currentStep,'fincon');assert.equal(row.title,'Travel reimbursement for branch visit');assert.equal(row.entries[0].narration,'Travel reimbursement\nfor branch visit');
});
test('no FinCon account blocks submission with an actionable message',async()=>{const s=setup([]);await s.context.window.submitGeneralLedgerEntry();assert.equal(s.saved.length,0);assert.match(s.alerts[0],/No active FinCon/);});
test('narration remains required and invalid GL accounts cannot be submitted',async()=>{
 for(const [id,value] of [['glEntryNarration',''],['glCreditCode','invalid']]){const s=setup();s.fields[id].value=value;await s.context.window.submitGeneralLedgerEntry();assert.equal(s.saved.length,0);assert.ok(s.alerts.length);}
});
test('sent-back corrections return to their designated review stage automatically',async()=>{
 const s=setup([{id:'icu',role:'iad',name:'Internal Control'}]);s.context.schedEditId='entry1';s.context.schedResumeStep='iad';await s.context.window.submitGeneralLedgerEntry();assert.equal(s.saved[0].currentStep,'iad');assert.equal(s.saved[0].toUser,'icu');
});
