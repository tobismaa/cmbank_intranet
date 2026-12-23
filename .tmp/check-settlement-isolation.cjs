const fs=require('fs'),vm=require('vm'),assert=require('assert');
const original={voucherType:'cash_advance',amount:100,initiatorId:'requester',initiatorName:'Requester',subject:'Travel',debitGL:{code:'ADV',name:'Advance'},creditGL:{code:'BANK',name:'Bank'},referenceNumber:'ADV-REF',status:'completed',currentStep:'completed',workflow:[{action:'Advance posted'}],attachments:[{name:'Original receipt'}],paymentDetails:{amount:100}};
const records=new Map([['advance',structuredClone(original)]]);
const ref=id=>({id});
const ctx={window:{},currentUser:{uid:'requester',role:'initiator',name:'Requester'},firebase:{firestore:{FieldValue:{serverTimestamp:()=>123}}},db:{collection:()=>({doc:ref}),runTransaction:async fn=>fn({get:async r=>({exists:records.has(r.id),data:()=>records.get(r.id)}),set:(r,d)=>records.set(r.id,d),update:(r,d)=>records.set(r.id,{...records.get(r.id),...d})})}};
vm.createContext(ctx);vm.runInContext(fs.readFileSync('e_voucher/settlement-entry.js','utf8'),ctx);
(async()=>{
const id=await ctx.window.ensureSeparateSettlement({id:'advance'});
assert.equal(id,'advance-SET');assert.equal(records.size,3);
for(const key of ['referenceNumber','debitGL','creditGL','workflow','attachments','paymentDetails','status','currentStep']) assert.deepEqual(records.get('advance')[key],original[key]);
assert.equal(records.get(id).referenceNumber,undefined);assert.equal(records.get(id).originalAdvanceReference,'ADV-REF');assert.equal(records.get(id).currentStep,'settlement');
records.get(id).currentStep='fincon';records.get(id).settlementReferenceNumber='SET-REF';
await ctx.window.ensureSeparateSettlement({id:'advance'});
assert.equal(records.get(id).currentStep,'fincon');assert.equal(records.get('advance').referenceNumber,'ADV-REF');assert.equal(records.get('advance').settlementReferenceNumber,undefined);assert.equal(records.size,3);
console.log('PASS separate records, original posting fields preserved, independent reference and history, duplicate creation prevented');
})().catch(e=>{console.error(e);process.exit(1)});
