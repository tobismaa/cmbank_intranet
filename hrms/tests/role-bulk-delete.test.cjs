const test=require('node:test'),assert=require('node:assert/strict');
const api=require('../js/role-bulk-delete');
const headers=['Role ID','Role Name','Delete'];
const roles=[{id:'r1',name:'Officer',organization_id:'org',parameters:[{name:'Delivery',weight:100}]},{id:'r2',name:'Manager',organization_id:'org'}];
test('only explicit YES rows select roles; assigned roles remain blocked',()=>{
 const plan=api.preview([headers,['r1','Officer','YES'],['r2','Manager','']],roles,[]);
 assert.equal(plan.entries.length,1);assert.deepEqual(plan.errors,[]);assert.equal(plan.entries[0].parameters,1);
 assert.equal(api.preview([headers,['r1','Officer','YES']],roles,[{role_id:'r1'}]).entries[0].count,1);
 assert.equal(api.preview([headers,['r1','Officer','YES']],roles,[{role:'officer'}]).entries[0].count,1);
});
test('rejects wrong organization, mismatched IDs, duplicates and malformed workbooks',()=>{
 for(const rows of [[headers,['foreign','Officer','YES']],[headers,['r1','Manager','YES']],[headers,['r1','Officer','YES'],['r1','Officer','YES']],[['Role Name'],['Officer']],[headers,['r1','Officer','maybe']]])assert.ok(api.preview(rows,roles,[]).errors.length);
 assert.ok(api.preview([headers,['r1','Officer','']],roles,[]).errors.length);
});
function database(extra={}){
 const data={roles:new Map(roles.map(r=>[r.id,{...r}])),staff:new Map(),appraisals:new Map([['a1',{role_id:'r1',organization_id:'org',self_rating:[{rating:4}]}]]),cancelled_appraisals:new Map([['c1',{role_id:'r1',organization_id:'org'}]]),...extra};
 const stats={queries:0,transactions:0};
 const snapshot=(table,id)=>({id,exists:data[table].has(id),ref:{table,id},data:()=>data[table].get(id)});
 const db={collection(table){const filters=[];return {where(field,op,value){filters.push([field,op,value]);return this},async get(){stats.queries++;return {docs:[...data[table]].filter(([,row])=>filters.every(([f,op,v])=>op==='in'?v.includes(row[f]):row[f]===v)).map(([id])=>snapshot(table,id))}},doc(id){return {table,id}}}},async runTransaction(fn){stats.transactions++;const writes=[];await fn({get:async ref=>snapshot(ref.table,ref.id),update:(ref,value)=>writes.push(()=>data[ref.table].set(ref.id,{...data[ref.table].get(ref.id),...value})),delete:ref=>writes.push(()=>data[ref.table].delete(ref.id))});writes.forEach(write=>write())}};
 return {db,data,stats};
}
test('deletes selected role and snapshots active and cancelled appraisal history atomically',async()=>{
 const {db,data}=database(),entry=api.preview([headers,['r1','Officer','YES']],roles,[]).entries[0];
 await api.removeRole(db,'org',entry);
 assert.equal(data.roles.has('r1'),false);assert.equal(data.roles.has('r2'),true);
 assert.equal(data.appraisals.get('a1').self_rating[0].rating,4);
 assert.deepEqual(data.appraisals.get('a1').role_snapshot.parameters,roles[0].parameters);
 assert.equal(data.cancelled_appraisals.get('c1').role_snapshot.name,'Officer');
});
test('rechecks staff assignments and changed role configuration before deleting',async()=>{
 const entry=api.preview([headers,['r1','Officer','YES']],roles,[]).entries[0];
 const assigned=database({staff:new Map([['s1',{organization_id:'org',role_id:'r1'}]])});
 await assert.rejects(api.removeRole(assigned.db,'org',entry),/assigned/);assert.ok(assigned.data.roles.has('r1'));
 const changed=database();changed.data.roles.get('r1').name='Renamed';
 await assert.rejects(api.removeRole(changed.db,'org',entry),/changed/);assert.ok(changed.data.roles.has('r1'));
});
test('cross-organization requests cannot delete roles or overwrite historical snapshots',async()=>{
 const {db,data}=database(),entry=api.preview([headers,['r1','Officer','YES']],roles,[]).entries[0];
 await assert.rejects(api.removeRole(db,'other-org',entry),/no longer available/);
 data.appraisals.get('a1').role_snapshot={name:'Original historical role'};
 await api.removeRole(db,'org',entry);assert.equal(data.appraisals.get('a1').role_snapshot.name,'Original historical role');
});

test('template counts saved parameters while excluding blank entries',()=>{
 assert.equal(api.parameterCount(roles[0]),1);
 assert.equal(api.parameterCount({parameters:[{name:'Delivery'},{name:''},{parameter:'Accuracy'},'Communication',null]}),3);
 assert.equal(api.parameterCount({parameters:'[{"name":"Delivery"}]'}),1);
 assert.equal(api.parameterCount({parameters:'Delivery, Accuracy,'}),2);
 assert.equal(api.parameterCount({}),0);
});

test('deletes 45 roles in three groups with shared reads instead of per-role scans',async()=>{
 const roles=Array.from({length:45},(_,i)=>({id:'role-'+i,name:'Role '+i,organization_id:'org'}));
 const {db,data,stats}=database({roles:new Map(roles.map(role=>[role.id,role])),appraisals:new Map(),cancelled_appraisals:new Map()});
 const entries=api.preview([headers,...roles.map(role=>[role.id,role.name,'YES'])],roles,[]).entries;
 let committed=0;await api.removeRoles(db,'org',entries,group=>{committed+=group.length;});
 assert.equal(committed,45);assert.equal(data.roles.size,0);assert.equal(stats.transactions,3);assert.equal(stats.queries,12);
});
