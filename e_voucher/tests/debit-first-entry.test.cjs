const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const html=fs.readFileSync(path.join(__dirname,'../dashboard.html'),'utf8');
const slice=(from,to)=>html.slice(html.indexOf(from),html.indexOf(to,html.indexOf(from)));
function setup(type='expense',role='operations'){
 const fields={createType:{value:type},createAmount:{value:'2500'},createTo:{value:'fincon1'},createSubject:{value:'Office supplies'},createMail:{value:'Requested'},createDebitCode:{value:'100'},createCreditCode:{value:type === 'expense' ? '200' : ''},glModalDebitCode:{value:'100'},glModalDebitName:{value:'Stale name'},glModalCreditCode:{value:''},glModalCreditName:{value:''},postingReferenceNumber:{value:'REF-1'},postingCreditCode:{value:''}};
 const writes=[],alerts=[];
 const context=vm.createContext({window:{},document:{getElementById:id=>fields[id]},currentUser:{role,uid:'op1',name:'Operations'},currentVoucher:{id:'v1',voucherType:type,currentStep:'operations',debitGL:{code:'100',name:'Advance'}},glCache:[{code:'100',name:'Advance'},{code:'200',name:'Bank'}],selectedFiles:[],ccList:[],allUsers:[{id:'fincon1',name:'FinCon',role:'fincon'}],currentGlModalSource:'modal',parseMoneyValue:Number,showLoading(){},hideLoading(){},evAlert:message=>alerts.push(message),evConfirm:async()=>true,getCorrectionReturnUpdate:()=>null,createVoucherWithReference:async data=>writes.push(data),firebase:{firestore:{FieldValue:{arrayUnion:x=>[x],serverTimestamp:()=>1}}},closeModal(){},loadVouchersByTab(){},loadSidebarCounts(){},activeTab:'pending',console,processUpdate:async(status,step,data)=>writes.push({status,step,...data}),closeGlEntryModal(){},ROLE_STEP_LABELS:{operations:'Operations'},db:{collection:()=>({doc:()=>({update:async data=>writes.push(data)})})}});
 vm.runInContext(slice('    function debitFirstVoucher(',"    window.openCreateModal =" )+slice('    async function processVoucherSubmission(', '    // ================= VIEW VOUCHER')+slice('    window.approveGL =', '    window.approveSettlement =')+slice('    window.addReference =','    window.settleVoucher ='),context);
 return {context,fields,writes,alerts};
}
for(const type of ['cash_advance','expense'])test(`${type}: Operations-created voucher saves its required accounts`,async()=>{
 const s=setup(type);await s.context.processVoucherSubmission(false);
 assert.equal(s.writes.length,1);assert.equal(s.writes[0].debitGL.code,'100');assert.equal(s.writes[0].creditGL?.code || null,type === 'expense' ? '200' : null);assert.equal(s.writes[0].operationsInitiated,true);assert.equal(s.writes[0].currentStep,'fincon');
});
test('negative amounts block voucher creation',async()=>{
 for(const [id,value] of [['createAmount','-10']]){const s=setup();s.fields[id].value=value;await s.context.processVoucherSubmission(false);assert.equal(s.writes.length,0);assert.ok(s.alerts.length);}
});
test('requester submission still routes to Operations without GL entry',async()=>{
 const s=setup('expense','initiator');delete s.fields.createDebitCode;await s.context.processVoucherSubmission(false);assert.equal(s.writes[0].currentStep,'operations');assert.equal(s.writes[0].debitGL,undefined);
});
test('editing an Operations voucher saves its correction and account selections',async()=>{
 const s=setup();s.context.currentVoucher.creditGL={code:'200',name:'Bank'};s.context.getCorrectionReturnUpdate=()=>({status:'pending_fincon',currentStep:'fincon'});await s.context.processVoucherSubmission(true);assert.equal(s.writes.length,1);assert.equal(s.writes[0].currentStep,'fincon');assert.equal(s.writes[0].debitGL.code,'100');assert.equal(s.writes[0].creditGL.code,'200');
});
test('initial allocation accepts debit only while non-original entries still require both legs',async()=>{
 const s=setup();await s.context.window.approveGL();assert.equal(s.writes[0].creditGL,null);assert.equal(s.writes[0].debitGL.name,'Advance');
 const other=setup('general_ledger');await other.context.window.approveGL();assert.equal(other.writes.length,0);
});
test('posting blocks missing or identical credit and saves a valid credit',async()=>{
 const s=setup();s.context.currentVoucher.currentStep='posting';await s.context.window.addReference();assert.equal(s.writes.length,0);
 s.fields.postingCreditCode.value='100';await s.context.window.addReference();assert.equal(s.writes.length,0);
 s.fields.postingCreditCode.value='200';await s.context.window.addReference();assert.equal(s.writes[0].creditGL.code,'200');assert.equal(s.writes[0].referenceNumber,'REF-1');assert.equal(s.writes[0].status,'completed');
});
test('dashboard inline scripts parse',()=>{for(const m of html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/g))new vm.Script(m[1]);});
test('posting uses reference uniqueness and snapshots newly completed credit in the settlement',async()=>{
 const s=setup('cash_advance');s.context.currentVoucher.currentStep='posting';
 let references,settlement;
 s.context.withPostingReferences=async(collection,id,refs,write)=>{references={collection,id,refs};await write({update(){throw Error('Advance must open a settlement');}});};
 s.context.ensureSeparateSettlement=async(voucher,update,tx)=>{settlement={voucher,update,tx};};
 vm.runInContext(slice('    async function processUpdate(', '    window.approveGL'),s.context);
 s.fields.postingCreditCode.value='200';await s.context.window.addReference();
 assert.equal(references.id,'v1');assert.equal(references.refs[0],'REF-1');assert.equal(settlement.update.creditGL.code,'200');assert.equal(settlement.update.status,'completed');
 const records=new Map([['v1',{voucherType:'cash_advance',amount:2500,initiatorId:'op1',subject:'Advance',debitGL:{code:'100',name:'Advance'},creditGL:null}]]);
 const ref=id=>({id});
 const ctx=vm.createContext({window:{},currentUser:{uid:'op1',role:'operations',name:'Operations'},firebase:s.context.firebase,db:{collection:()=>({doc:ref}),runTransaction:async fn=>fn({get:async r=>({exists:records.has(r.id),data:()=>records.get(r.id)}),set:(r,d)=>records.set(r.id,d),update:(r,d)=>records.set(r.id,{...records.get(r.id),...d})})}});
 vm.runInContext(fs.readFileSync(path.join(__dirname,'../settlement-entry.js'),'utf8'),ctx);
 await ctx.window.ensureSeparateSettlement({id:'v1'},settlement.update);
 assert.equal(records.get('v1-SET').originalAdvanceEntry.credit.code,'200');assert.equal(records.get('v1').creditGL.code,'200');
});

for(const type of ['cash_advance','expense'])test(`${type}: received-voucher allocation starts with debit and a disabled empty credit leg`,()=>{
 const s=setup(type);
 const nodes=s.fields;
 for(const id of ['operationsEntryTitle','operationsEntryHint','operationsAllocationHint','operationsEntrySide','operationsEntrySubmit','glEntryModal'])nodes[id]={classList:{toggle(){},add(){}}};
 s.context.document.querySelectorAll=()=>[];
 vm.runInContext(slice('    window.openGlEntryModal =','    window.closeGlEntryModal ='),s.context);
 s.context.window.openGlEntryModal();
 assert.equal(nodes.operationsEntryTitle.textContent,'Raise debit entry');assert.equal(nodes.glModalDebitCode.value,'100');assert.equal(nodes.glModalCreditCode.value,'');assert.equal(nodes.glModalCreditCode.disabled,true);
 s.context.currentVoucher={voucherType:'general_ledger',debitGL:{code:'100',name:'Advance'},creditGL:{code:'200',name:'Bank'}};
 s.context.window.openGlEntryModal();
 assert.equal(nodes.glModalCreditCode.disabled,false);assert.equal(nodes.glModalCreditCode.value,'200');
});
test('received-voucher allocation rejects a missing or unknown debit account',async()=>{
 for(const value of ['', 'unknown']){const s=setup();s.fields.glModalDebitCode.value=value;await s.context.window.approveGL();assert.equal(s.writes.length,0);assert.ok(s.alerts.length);}
});

for(const type of ['cash_advance','expense'])test(`${type}: Operations can fill both accounts when initiating`,async()=>{
 const s=setup(type);s.fields.createCreditCode.value='200';await s.context.processVoucherSubmission(false);
 assert.equal(s.writes[0].debitGL.code,'100');assert.equal(s.writes[0].creditGL.code,'200');assert.equal(s.writes[0].debitFirstEntry,false);
});
test('Operations initiation rejects unknown, missing debit and identical accounts',async()=>{
 for(const [id,value] of [['createDebitCode',''],['createDebitCode','unknown'],['createCreditCode','unknown'],['createCreditCode','100']]){
  const s=setup();s.fields[id].value=value;await s.context.processVoucherSubmission(false);assert.equal(s.writes.length,0);assert.ok(s.alerts.length);
 }
});
test('Operations-created voucher corrections save both account selections',async()=>{
 const s=setup();s.context.currentVoucher.operationsInitiated=true;s.fields.createCreditCode.value='200';await s.context.processVoucherSubmission(true);
 assert.equal(s.writes[0].debitGL.code,'100');assert.equal(s.writes[0].creditGL.code,'200');
});
for(const type of ['cash_advance','expense'])test(`${type}: routes automatically without a Send to input`,async()=>{
 const s=setup(type);delete s.fields.createTo;s.context.allUsers.unshift({id:'disabled',name:'Inactive',role:'fincon',active:false});await s.context.processVoucherSubmission(false);assert.equal(s.writes[0].toUser,'fincon1');assert.equal(s.writes[0].currentStep,'fincon');
 const requester=setup(type,'initiator');delete requester.fields.createTo;await requester.context.processVoucherSubmission(false);assert.equal(requester.writes[0].toUser,'operations_queue');assert.equal(requester.writes[0].currentStep,'operations');
});
test('missing FinCon configuration blocks creation and corrections retain their return recipient',async()=>{
 const s=setup();s.context.allUsers=[];await s.context.processVoucherSubmission(false);assert.equal(s.writes.length,0);assert.match(s.alerts[0],/No active FinCon/);
 const correction=setup();correction.context.getCorrectionReturnUpdate=()=>({status:'pending_iad',currentStep:'iad',toUser:'control1',toUserName:'Internal Control'});await correction.context.processVoucherSubmission(true);assert.equal(correction.writes[0].toUser,'control1');assert.equal(correction.writes[0].currentStep,'iad');
});

test('Direct Expense requires credit for both creation and corrections; Cash Advance may leave it blank',async()=>{
 for(const isEdit of [false,true]){const s=setup('expense');s.fields.createCreditCode.value='';await s.context.processVoucherSubmission(isEdit);assert.equal(s.writes.length,0);assert.match(s.alerts[0],/Credit GL account/);}
 const advance=setup('cash_advance');advance.fields.createCreditCode.value='';await advance.context.processVoucherSubmission(false);assert.equal(advance.writes.length,1);assert.equal(advance.writes[0].creditGL,null);
});
