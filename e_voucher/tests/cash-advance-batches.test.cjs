const test=require('node:test'),assert=require('node:assert/strict');
const api=require('../cash-advance-batches');
function setup(role='initiator') {
  const records=new Map(), writes=[];let id=0;
  const fieldValue={serverTimestamp:()=> 'SERVER_TIME',arrayUnion:value=>({union:value}),delete:()=> 'DELETE_FIELD'};
  const db={collection:collection=>({doc:key=>({id:key || `v${++id}`,collection})}),runTransaction:async callback=>{
    const pending=[];
    await callback({get:async ref=>({exists:records.has(`${ref.collection}/${ref.id}`),data:()=>records.get(`${ref.collection}/${ref.id}`)}),set:(ref,data)=>pending.push({ref,data}),update:(ref,data)=>pending.push({ref,data,update:true})});
    pending.forEach(write=>{const key=`${write.ref.collection}/${write.ref.id}`;records.set(key,write.update?{...records.get(key),...write.data}:write.data);writes.push(write);});
  }};
  return {db,user:{uid:'u1',name:'John',role,departmentId:'d1'},fieldValue,records,writes};
}
const items=[{amount:'1,200.50',subject:'Travel',mail:'Site visit'},{amount:4000,subject:'Repairs'}];
const pending=(extra={})=>({cashAdvanceBatchId:'batch1',voucherType:'cash_advance',status:'pending_fincon',currentStep:'fincon',debitGL:{code:'100',name:'Advance'},...extra});
const ready=(extra={})=>pending({initiatorId:'u1',status:'pending_posting',currentStep:'posting',treasuryStatus:'awaiting_requester',paymentStatus:'awaiting_forward',amount:1200,subject:'Approved travel',...extra});
const account={beneficiary:'John',bankName:'Example Bank',accountNumber:'0012345678'};
test('send all to Treasury shares one account and group but retains each voucher amount and narration',async()=>{
  const c=setup();c.records.set('vouchers/a',ready());c.records.set('vouchers/b',ready({amount:800,subject:'Site visit'}));
  const result=await api.forwardPaymentGroup(c,'batch1',['a','b'],account);
  for(const id of ['a','b']) {const saved=c.records.get(`vouchers/${id}`);assert.equal(saved.treasuryPaymentGroupId,result.paymentGroupId);assert.equal(saved.treasuryPaymentGroupTotal,2000);assert.equal(saved.treasuryPaymentGroupSize,2);assert.equal(saved.treasuryInstructions.accountNumber,'0012345678');assert.equal(saved.treasuryInstructions.amount,saved.amount);assert.equal(saved.treasuryInstructions.narration,saved.subject);assert.equal(saved.currentStep,'posting');assert.equal(saved.treasuryStatus,'pending');assert.equal(saved.paymentStatus,'pending');}
});
test('requester splits approved vouchers between different bank accounts without changing remaining requests',async()=>{
  const c=setup();for(const id of ['a','b','c'])c.records.set(`vouchers/${id}`,ready());
  const first=await api.forwardPaymentGroup(c,'batch1',['a','b'],account);
  assert.equal(c.records.get('vouchers/c').treasuryStatus,'awaiting_requester');
  const second=await api.forwardPaymentGroup(c,'batch1',['c'],{...account,accountNumber:'0098765432'});
  assert.notEqual(first.paymentGroupId,second.paymentGroupId);assert.equal(c.records.get('vouchers/a').treasuryInstructions.accountNumber,'0012345678');assert.equal(c.records.get('vouchers/c').treasuryInstructions.accountNumber,'0098765432');assert.equal(c.records.get('vouchers/c').treasuryPaymentGroupTotal,1200);
});
test('paid, already forwarded, unapproved, returned or another requester vouchers cannot be forwarded',async()=>{
  for(const invalid of [ready({paymentStatus:'paid'}),ready({treasuryStatus:'pending'}),ready({currentStep:'fincon',status:'pending_fincon'}),ready({status:'sent_back'}),ready({initiatorId:'other'}),ready({settlementReview:true}),ready({returnToStep:'coo'}),ready({cashAdvanceBatchId:'other'})]) {
    const c=setup();c.records.set('vouchers/a',ready());c.records.set('vouchers/b',invalid);await assert.rejects(api.forwardPaymentGroup(c,'batch1',['a','b'],account));assert.equal(c.writes.length,0);assert.equal(c.records.get('vouchers/a').treasuryStatus,'awaiting_requester');
  }
});
test('invalid account or selection writes nothing and other roles cannot send requester payment groups',async()=>{
  const c=setup();c.records.set('vouchers/a',ready());
  for(const [ids,details] of [[[],account],[['a','a'],account],[['a'],{...account,accountNumber:'abc'}],[['a'],{...account,bankName:''}]])await assert.rejects(api.forwardPaymentGroup(c,'batch1',ids,details));assert.equal(c.writes.length,0);
  c.user.role='operations';await assert.rejects(api.forwardPaymentGroup(c,'batch1',['a'],account));assert.equal(c.writes.length,0);
});
test('Direct Expense batches can use grouped Treasury accounts too',async()=>{
  const c=setup();c.records.set('vouchers/a',ready({voucherType:'expense',cashAdvanceBatchId:undefined,expenseBatchId:'expenses'}));
  await api.forwardPaymentGroup(c,'expenses',['a'],account);assert.equal(c.records.get('vouchers/a').voucherType,'expense');assert.equal(c.records.get('vouchers/a').treasuryStatus,'pending');
});
test('multiple direct expenses keep separate vouchers, documents and expense batch metadata',async()=>{
  const c=setup();c.voucherType='expense';
  const result=await api.createBatch(c,items,[[{name:'one.pdf'}],[{name:'two.pdf'}]]);
  result.ids.forEach((id,index)=>{const saved=c.records.get(`vouchers/${id}`);assert.equal(saved.voucherType,'expense');assert.equal(saved.expenseBatchId,result.batchId);assert.equal(saved.expenseBatchSize,2);assert.equal(saved.expenseBatchIndex,index+1);assert.equal(saved.cashAdvanceBatchId,undefined);assert.equal(saved.currentStep,'operations');assert.equal(saved.attachments[0].name,index?'two.pdf':'one.pdf');assert.match(saved.workflow[0].notes,/direct expense batch/);});
});
test('direct expenses support all or individual approval while retaining separate GL and posting',async()=>{
  const c=setup('fincon');
  for(const id of ['a','b']) c.records.set(`vouchers/${id}`,pending({voucherType:'expense',cashAdvanceBatchId:undefined,expenseBatchId:'expense-batch',debitGL:{code:`GL-${id}`}}));
  await api.approveBatch(c,'expense-batch',['a']);
  assert.equal(c.records.get('vouchers/a').currentStep,'iad');assert.equal(c.records.get('vouchers/b').currentStep,'fincon');
  await api.approveBatch(c,'expense-batch',['b']);
  for(const id of ['a','b']) {assert.equal(c.records.get(`vouchers/${id}`).currentStep,'iad');assert.equal(c.records.get(`vouchers/${id}`).debitGL.code,`GL-${id}`);}
  assert.equal(api.canApprove(pending({voucherType:'expense',expenseBatchId:'expense-batch',debitGL:null}),'fincon'),false);
});
test('validates the entire batch before accepting amounts, subjects or limits',()=>{
  assert.equal(api.validateItems(items)[0].amount,1200.5);
  assert.throws(()=>api.validateItems([items[0],{amount:0.001,subject:'Invalid precision'}]),/decimal places/);
  for(const invalid of [[],[items[0]],Array(21).fill(items[0]),[items[0],{amount:0,subject:'Bad'}],[items[0],{amount:'Infinity',subject:'Bad'}],[items[0],{amount:1,subject:' '}]] ) assert.throws(()=>api.validateItems(invalid));
});
test('creates separate numbered vouchers atomically with own attachments and shared batch identity',async()=>{
  const context=setup();const result=await api.createBatch(context,items,[[{name:'travel.pdf'}],[{name:'repairs.pdf'}]]);
  const vouchers=result.ids.map(id=>context.records.get(`vouchers/${id}`));
  assert.equal(new Set(vouchers.map(v=>v.voucherNumber)).size,2);
  vouchers.forEach((v,index)=>{assert.equal(v.cashAdvanceBatchId,result.batchId);assert.equal(v.cashAdvanceBatchIndex,index+1);assert.equal(v.cashAdvanceBatchSize,2);assert.equal(v.status,'pending_operations');assert.equal(v.toUser,'operations_queue');assert.equal(v.debitGL,undefined);assert.equal(v.creditGL,undefined);assert.equal(v.attachments[0].name,index?'repairs.pdf':'travel.pdf');});
  assert.equal(context.writes.length,3);
  assert.equal(vouchers[0].amount,1200.5);
});
test('invalid submission and Operations batch creation write nothing',async()=>{
  const context=setup();await assert.rejects(api.createBatch(context,[items[0],{amount:-10,subject:'Invalid'}]));assert.equal(context.writes.length,0);
  const operations=setup('operations');await assert.rejects(api.createBatch(operations,items),/Only requesters/);assert.equal(operations.writes.length,0);
});
test('each GL must be captured individually; corrections, settlements, unrelated records and other stages cannot be bulk approved',()=>{
  assert.equal(api.canApprove(pending(),'fincon'),true);
  for(const record of [pending({debitGL:null}),pending({currentStep:'operations'}),pending({status:'sent_back'}),pending({returnToStep:'coo'}),pending({settlementReview:true}),pending({originalAdvanceId:'original'}),pending({voucherType:'expense'}),pending({cashAdvanceBatchId:''})]) assert.equal(api.canApprove(record,'fincon'),false);
  for(const role of ['initiator','operations','treasury','admin']) assert.equal(api.canApprove(pending(),role),false);
});
test('approves all selected pending items and leaves other decisions unchanged',async()=>{
  const c=setup('fincon');c.records.set('vouchers/a',pending());c.records.set('vouchers/b',pending());c.records.set('vouchers/c',pending({status:'sent_back',currentStep:'initiated'}));
  assert.equal(await api.approveBatch(c,'batch1',['a','b'],'Checked invoices'),2);
  for(const id of ['a','b']) {const saved=c.records.get(`vouchers/${id}`);assert.equal(saved.currentStep,'iad');assert.equal(saved.status,'pending_iad');assert.equal(saved.workflow.union.actor,'John');assert.match(saved.workflow.union.notes,/Checked invoices/);assert.equal(saved.debitGL.code,'100');}
  assert.equal(c.records.get('vouchers/c').status,'sent_back');
});
test('a changed or foreign request prevents every update in the approval transaction',async()=>{
  for(const changed of [pending({currentStep:'coo',status:'pending_coo'}),pending({cashAdvanceBatchId:'other'}),null]){
    const c=setup('fincon');c.records.set('vouchers/a',pending());if(changed)c.records.set('vouchers/b',changed);
    await assert.rejects(api.approveBatch(c,'batch1',['a','b']));assert.equal(c.writes.length,0);assert.equal(c.records.get('vouchers/a').currentStep,'fincon');
  }
});
test('Internal Control and COO retain existing transitions, with separate posting for each voucher',async()=>{
  const iad=setup('iad');for(const status of ['pending_iad','pending_icu']){const data=api.approvalUpdate(pending({currentStep:'iad',status}),iad.user,iad.fieldValue);assert.equal(data.currentStep,'coo');assert.equal(data.status,'pending_coo');}
  const c=setup('coo');c.records.set('vouchers/a',pending({currentStep:'coo',status:'pending_coo'}));await api.approveBatch(c,'batch1',['a']);const result=c.records.get('vouchers/a');assert.equal(result.currentStep,'posting');assert.equal(result.status,'pending_posting');assert.equal(result.treasuryStatus,'awaiting_requester');assert.equal(result.paymentStatus,'awaiting_forward');assert.equal(result.referenceNumber,undefined);
});
