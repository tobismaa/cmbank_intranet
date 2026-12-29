const test=require('node:test'),assert=require('node:assert/strict');
const {cancel,quarterKey,createCycle,endCycle}=require('../js/appraisal-cycle-cancel');
test('assigned cycle takes precedence over submission dates',()=>{
 assert.equal(quarterKey({cycle_key:'2026-Q3',created_at:'2026-10-17'}),'2026-Q3');
 assert.equal(quarterKey({cycle_name:'Q4 2026 Performance Review'}),'2026-Q4');
 assert.equal(quarterKey({period_start:'2026-10-01'}),'2026-Q4');
 assert.equal(quarterKey({created_at:'invalid'}),null);
});
function setup(count=2,failAt=0){
 const data={staff:{s1:{organization_id:'org'},inactive:{organization_id:'org',status:'inactive'},foreign:{organization_id:'other'}},appraisals:{otherQuarter:{staff_id:'s1',period_start:'2026-07-01'},foreign:{staff_id:'foreign',period_start:'2026-10-01'},conflict:{staff_id:'s1',organization_id:'other',period_start:'2026-10-01'}},cancelled_appraisals:{},appraisal_cycle_cancellations:{},notifications:{notice:{organization_id:'org',template_key:'appraisal_cycle_started',payload:{cycle_label:'Q4 2026 Performance Review'}},other:{organization_id:'org',template_key:'appraisal_cycle_started',payload:{cycle_label:'Q3 2026 Performance Review'}}}};
 for(let i=0;i<count;i++)data.appraisals['a'+i]={staff_id:i%2?'inactive':'s1',status:i%2?'completed':'submitted',period_start:'2026-10-01',self_rating:[{rating:4}]};
 let transactions=0;
 const snap=(c,id)=>({id,ref:ref(c,id),exists:!!data[c][id],data:()=>data[c][id]});
 const ref=(c,id)=>({c,id,async set(payload){data[c][id]={...data[c][id],...payload};}});
 const db={collection(c){let filters=[];const query={doc:id=>ref(c,id),where(k,op,v){filters.push([k,op,v]);return query},async get(){return {docs:Object.keys(data[c]).filter(id=>filters.every(([k,op,v])=>op==='in'?v.includes(data[c][id][k]):data[c][id][k]===v)).map(id=>snap(c,id))}}};return query},async runTransaction(fn){const writes=[];const tx={get:async r=>snap(r.c,r.id),update:(r,p)=>writes.push(()=>Object.assign(data[r.c][r.id],p)),set:(r,p)=>writes.push(()=>data[r.c][r.id]=p),delete:r=>writes.push(()=>delete data[r.c][r.id])};const result=await fn(tx);transactions++;if(failAt&&transactions===failAt)throw new Error('Denied');writes.forEach(fn=>fn());return result},batch(){const writes=[];return {update(r,p){writes.push(()=>Object.assign(data[r.c][r.id],p))},async commit(){writes.forEach(fn=>fn())}}}};
 return {db,data};
}
test('withdraws all cycle records, including inactive staff and completed reviews, while archiving ratings',async()=>{
 const env=setup();const result=await cancel({db:env.db,organizationId:'org',cycleKey:'2026-Q4',actorId:'hr'});
 assert.equal(result.withdrawn,2);assert.equal(env.data.appraisals.a0,undefined);assert.equal(env.data.appraisals.a1,undefined);
 assert.equal(env.data.cancelled_appraisals.a1.status,'completed');assert.equal(env.data.cancelled_appraisals.a1.self_rating[0].rating,4);
 assert.ok(env.data.appraisals.otherQuarter);assert.ok(env.data.appraisals.foreign);assert.ok(env.data.appraisals.conflict);
 assert.equal(env.data.notifications.notice.title,'Appraisal cycle cancelled');assert.equal(env.data.notifications.other.title,undefined);
 assert.equal(Object.values(env.data.appraisal_cycle_cancellations)[0].status,'cancelled');
});
test('handles over 200 records in atomic archive-and-withdraw batches',async()=>{
 const env=setup(405),progress=[];const result=await cancel({db:env.db,organizationId:'org',cycleKey:'2026-Q4',onProgress:p=>progress.push(p.withdrawn)});
 assert.equal(result.withdrawn,405);assert.deepEqual(progress,[200,400,405]);assert.equal(Object.keys(env.data.cancelled_appraisals).length,405);
});
test('failed batches retain originals and cancellation can be retried',async()=>{
 const env=setup(201,2);await assert.rejects(cancel({db:env.db,organizationId:'org',cycleKey:'2026-Q4'}),/200 appraisals withdrawn/);
 assert.ok(env.data.appraisals.a200);assert.equal(env.data.cancelled_appraisals.a200,undefined);
 const result=await cancel({db:env.db,organizationId:'org',cycleKey:'2026-Q4'});assert.equal(result.withdrawn,1);assert.equal(Object.keys(env.data.cancelled_appraisals).length,201);
});

test('a new cycle cannot insert appraisals while cancellation is running',async()=>{
 const writes=[];
 const db={collection(){return {doc:()=>({id:'new'})}},runTransaction:async fn=>fn({get:async()=>({data:()=>({status:'cancelling'})}),set:(...args)=>writes.push(args)})};
 await assert.rejects(createCycle({db,organizationId:'org',cycleKey:'2026-Q4',rows:[{staff_id:'s1'}]}),/being cancelled/);
 assert.equal(writes.length,0);
});
test('a cancelled cycle can be started again with new appraisal records',async()=>{
 const writes=[];
 const db={collection(){return {doc:()=>({id:'new'})}},runTransaction:async fn=>fn({get:async()=>({data:()=>({status:'cancelled'})}),set:(ref,row)=>writes.push(row)})};
 await createCycle({db,organizationId:'org',cycleKey:'2026-Q4',rows:[{staff_id:'s1'}]});
 assert.equal(writes.length,1);
});
test('a cycle with individually cancelled appraisals cannot be started a second time',async()=>{
 const db={collection(){return {doc:()=>({id:'new'})}},runTransaction:async fn=>fn({get:async()=>({data:()=>({status:'active'})}),set:()=>{throw Error('Unexpected write')}})};
 await assert.rejects(createCycle({db,organizationId:'org',cycleKey:'2026-Q4',rows:[{staff_id:'s1'}]}),/already active/);
});

test('open staff workspaces refresh only after a new cancellation completes',async()=>{
 const vm=require('node:vm'),fs=require('node:fs'),path=require('node:path');
 let callback,reloads=0,scope;
 const window={firebaseReady:Promise.resolve({auth:{getSession:async()=>({data:{session:{user:{id:'u'}}}})}}),firebaseAuth:{currentUser:{uid:'u'}},firebaseDb:{collection(name){return name==='user_profiles'?{doc:()=>({get:async()=>({data:()=>({organization_id:'org'})})})}:{where(field,op,id){scope=id;return {onSnapshot(fn){callback=fn;return ()=>{}}}}}}},location:{reload(){reloads++}},addEventListener(){}};
 vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../js/appraisal-cycle-watch.js'),'utf8'),{window,console});
 await new Promise(resolve=>setImmediate(resolve));
 assert.equal(scope,'org');
 const emit=status=>callback({docChanges:()=>[{type:'modified',doc:{data:()=>({status})}}]});
 emit('cancelled');assert.equal(reloads,0);
 emit('cancelling');assert.equal(reloads,0);
 emit('cancelled');assert.equal(reloads,1);
});

test('ending closes all cycle records while preserving scores and organization boundaries',async()=>{
 const env=setup(205);
 await endCycle({db:env.db,organizationId:'org',cycleKey:'2026-Q4',actorId:'hr'});
 assert.equal(env.data.appraisals.a0.status,'completed');
 assert.equal(env.data.appraisals.a0.status_before_cycle_end,'submitted');
 assert.equal(env.data.appraisals.a0.self_rating[0].rating,4);
 assert.equal(env.data.appraisals.a204.cycle_closed,true);
 assert.equal(env.data.appraisals.foreign.cycle_closed,undefined);
 assert.equal(env.data.appraisals.otherQuarter.cycle_closed,undefined);
 assert.equal(Object.values(env.data.appraisal_cycle_cancellations)[0].status,'ended');
 await endCycle({db:env.db,organizationId:'org',cycleKey:'2026-Q4',actorId:'hr'});
 assert.equal(env.data.appraisals.a0.status_before_cycle_end,'submitted');
});

test('the selected new quarter is not blocked by another quarter ending',async()=>{
 const records=new Map([['org--2026-Q1',{status:'ended'}]]),writes=[];
 const db={collection(name){return {doc(id='new'){return {name,id};}}},runTransaction:async fn=>fn({get:async ref=>({data:()=>records.get(ref.id)}),set:(ref,row)=>writes.push({ref,row})})};
 await createCycle({db,organizationId:'org',cycleKey:'2026-Q2',rows:[{staff_id:'s1',organization_id:'org',cycle_key:'2026-Q2',period_start:'2026-04-01'}]});
 assert.equal(writes.length,1);assert.equal(writes[0].row.cycle_key,'2026-Q2');assert.equal(records.get('org--2026-Q1').status,'ended');
 await assert.rejects(createCycle({db,organizationId:'org',cycleKey:'2026-Q1',rows:[{staff_id:'s1',cycle_key:'2026-Q1'}]}),/2026-Q1 has already ended/);
});
test('cycle creation rejects a mismatched quarter and organization before writing',async()=>{
 let reads=0;const db={collection(){reads++;throw Error('Unexpected database access');}};
 await assert.rejects(createCycle({db,organizationId:'org',cycleKey:'2026-Q2',rows:[{period_start:'2026-01-01'}]}),/dates do not match/);
 await assert.rejects(createCycle({db,organizationId:'org',cycleKey:'2026-Q2',rows:[{organization_id:'foreign'}]}),/organization does not match/);
 assert.equal(reads,0);
});
