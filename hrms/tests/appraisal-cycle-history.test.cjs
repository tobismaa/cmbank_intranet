const test=require('node:test'),assert=require('node:assert/strict');
const {group}=require('../js/appraisal-cycle-history');const {quarterKey}=require('../js/appraisal-cycle-cancel');
const quarterOf=row=>{const key=quarterKey(row);return key?{key,year:Number(key.slice(0,4)),quarter:Number(key.slice(-1))}:null};
const periodOf=()=>({start:'2026-10-01',end:'2026-12-31'});
test('cancelled cycles retain employee records and are separate from a restarted active quarter',()=>{
 const groups=group([{id:'a',staff_id:'s1',cancelled_cycle_key:'2026-Q4',cancelled_at:'2026-10-18',status:'completed',final_rating:80,self_rating:[{rating:4}],supervisor_rating:[{rating:3}],staff_snapshot:{name:'Original employee name'}}],new Map([['s1',{name:'Current name'}]]),quarterOf,periodOf);
 assert.equal(groups[0].key,'cancelled:2026-Q4');assert.equal(groups[0].cycleKey,'2026-Q4');assert.equal(groups[0].isCancelled,true);assert.equal(groups[0].rows[0].staff.name,'Original employee name');assert.equal(groups[0].rows[0].self_rating[0].rating,4);assert.equal(groups[0].pending,0);assert.deepEqual(groups[0].ratings,[3.5]);
});
test('groups cancelled employee appraisals by assigned quarter and keeps the latest cancellation date',()=>{
 const groups=group([{id:'a',cycle_key:'2026-Q3',cancelled_at:'2026-10-18'},{id:'b',cycle_key:'2026-Q3',cancelled_at:'2026-10-19'},{id:'c',cycle_key:'2026-Q4',cancelled_at:'2026-10-18'}],new Map(),quarterOf,periodOf);
 assert.equal(groups.length,2);assert.equal(groups[0].rows.length,2);assert.equal(groups[0].cancelledAt,'2026-10-19');
});
test('individual cancellations are grouped separately from whole-cycle cancellations',()=>{
 const groups=group([{id:'a',cycle_key:'2026-Q4'},{id:'b',cycle_key:'2026-Q4',cancellation_scope:'individual'}],new Map(),quarterOf,periodOf);
 assert.equal(groups.length,2);
 assert.equal(groups.find(group=>group.isIndividual).key,'individual-cancelled:2026-Q4');
 assert.equal(groups.find(group=>!group.isIndividual).key,'cancelled:2026-Q4');
});
