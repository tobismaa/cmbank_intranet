const test=require('node:test');
const assert=require('node:assert/strict');
const {parseRows,saveRole,headers,signature,templateRows,templateSheet,templateHeaders,readWithTimeout}=require('../js/role-parameter-upload');
const roles=[{id:'r1',organization_id:'org',name:'Officer',parameters:[{name:'Old criterion',weight:100}],appraisal_sections:[{name:'Old section'}]},{id:'r2',organization_id:'org',name:'Manager',parameters:[]}];
const workbook=()=>[headers,['Officer','Core','First parameter',25],['Officer','Customer','Second parameter',75],['Manager','Leadership','Team delivery',100]];
test('groups several existing roles and replaces their configuration',()=>{const plan=parseRows(workbook(),roles);assert.deepEqual(plan.errors,[]);assert.equal(plan.groups.length,2);assert.equal(plan.groups[0].parameters.length,2);assert.equal(plan.groups[0].total,100);assert.equal(plan.groups[0].parameters.some(p=>p.name==='Old criterion'),false);assert.deepEqual(plan.groups[0].appraisal_sections.map(s=>s.name),['Core','Customer']);});
test('matches headings and roles ignoring case and whitespace, including legacy template aliases',()=>{const result=parseRows([[' Role Name ','PERSPECTIVE','Parameter','Weight'],['  officer ','Core','New parameter',100]],roles);assert.equal(result.errors.length,0);assert.equal(result.groups[0].id,'r1');});
test('rejects unknown and ambiguous roles',()=>{assert.match(parseRows([headers,['Missing','Core','P',100]],roles).errors.join(),/Unknown role/);assert.match(parseRows(workbook(),[...roles,{...roles[0],id:'duplicate'}]).errors.join(),/Ambiguous/);});
test('rejects duplicate parameter names across perspectives within the same role',()=>{const rows=workbook();rows[2][2]='FIRST PARAMETER';assert.match(parseRows(rows,roles).errors.join(),/Duplicate parameter/);});
test('allows different roles to use the same parameter name',()=>{const rows=workbook();rows[3][2]='First parameter';assert.equal(parseRows(rows,roles).errors.length,0);});
test('validates weights and exact per-role totals',()=>{for(const invalid of ['',0,-1,101,'abc','25abc']){const rows=workbook();rows[1][3]=invalid;assert.match(parseRows(rows,roles).errors.join(),/Weight must/);}const rows=workbook();rows[1][3]=20;assert.match(parseRows(rows,roles).errors.join(),/total 95%/);});
test('accepts decimal weights and explicit percent strings',()=>{const rows=[headers,['Officer','Core','A','33.33%'],['Officer','Core','B','66.67%']];assert.equal(parseRows(rows,roles).errors.length,0);});
test('rejects duplicate headings, missing fields, invalid measurements and conflicting perspective descriptions',()=>{assert.match(parseRows([['Role','Role Name','Perspective','Parameter','Weight']],roles).errors.join(),/Duplicate column/);assert.match(parseRows([['Role']],roles).errors.join(),/Missing column/);const rows=workbook();rows[1][5]='invalid';assert.match(parseRows(rows,roles).errors.join(),/Invalid measurement/);const conflict=[headers,['Officer','Core','A',50,'First'],['Officer','Core','B',50,'Other']];assert.match(parseRows(conflict,roles).errors.join(),/Conflicting descriptions/);});
function database({changed=false,fail=false,foreign=false}={}){
 const records={roles:{r1:{...roles[0],...(changed?{name:'Edited'}:{})}},staff:{s1:{organization_id:'org',role_id:'r1'}},appraisals:{old:{role_id:'r1',organization_id:'org',self_rating:[{parameter:'Old criterion',rating:5}]},legacy:{staff_id:'s1'},frozen:{role_id:'r1',role_snapshot:{name:'Previously preserved',parameters:[]}},foreign:{role_id:'r1',organization_id:'other'}}};
 if(foreign)records.roles.r1.organization_id='other';
 const writes=[];
 const snapshot=(collection,id)=>({id,ref:{collection,id},exists:!!records[collection][id],data:()=>records[collection][id]});
 const db={collection(collection){const filters=[];const query={doc(id){return {collection,id}},where(field,op,value){filters.push([field,value]);return query},async get(){return {docs:Object.entries(records[collection]).filter(([,row])=>filters.every(([k,v])=>row[k]===v)).map(([id])=>snapshot(collection,id))}}};return query},async runTransaction(fn){const pending=[];const tx={async get(ref){return snapshot(ref.collection,ref.id)},update(ref,data){pending.push({ref,data})}};const result=await fn(tx);if(fail)throw new Error('Write denied');for(const {ref,data} of pending){Object.assign(records[ref.collection][ref.id],data);writes.push({ref,data});}return result}};
 return {db,records,writes};
}
test('atomically preserves old and legacy appraisals before replacing the selected role',async()=>{const env=database();const group=parseRows(workbook(),roles).groups[0];const count=await saveRole(env.db,'org',group);assert.equal(count,2);assert.equal(env.records.appraisals.old.role_snapshot.parameters[0].name,'Old criterion');assert.equal(env.records.appraisals.legacy.role_snapshot.name,'Officer');assert.equal(env.records.appraisals.frozen.role_snapshot.name,'Previously preserved');assert.equal(env.records.appraisals.foreign.role_snapshot,undefined);assert.equal(env.records.roles.r1.parameters.length,2);assert.equal(env.records.roles.r1.appraisal_sections.length,2);assert.equal(env.records.appraisals.old.self_rating[0].rating,5);});
test('rejects changes since preview and cross-organization writes without mutations',async()=>{for(const options of [{changed:true},{foreign:true},{fail:true}]){const env=database(options);await assert.rejects(saveRole(env.db,'org',parseRows(workbook(),roles).groups[0]));assert.equal(env.writes.length,0);assert.equal(env.records.appraisals.old.role_snapshot,undefined);}});
test('refuses an invalid group even when called directly',async()=>{const env=database();await assert.rejects(saveRole(env.db,'org',{id:'r1',errors:['Invalid']}));assert.equal(env.writes.length,0);});

test('downloaded template includes existing roles, parameters and editable starter rows',()=>{
 const rows=templateRows([{id:'a',name:'Officer',parameters:[{name:'Delivery',weight:100,perspective_name:'Core',measurement_type:'percentage',target:'90'}],appraisal_sections:[{name:'Core',description:'Core work'}]},{id:'b',name:'Manager',parameters:[]}]);
 assert.deepEqual(rows[0],templateHeaders);
 assert.deepEqual(rows[1],['Manager','Innovation and Learning','','','','rating','']);
 const delivery=rows.find(row=>row[2]==='Delivery');
 assert.deepEqual(delivery,['Officer','Core','Delivery',100,'Core work','percentage','90']);
 const plan=parseRows([rows[0],delivery],[{id:'a',name:'Officer'}]);
 assert.equal(plan.errors.length,0);
 assert.equal(plan.groups[0].parameters[0].weight,100);
});
test('download supports legacy serialized parameters and preserves zero targets',()=>{
 const rows=templateRows([{name:'Legacy',parameters:JSON.stringify([{parameter:'Requests',weight:100,section_name:'Service',target:0}])}]);
 assert.deepEqual(rows[1],['Legacy','Service','Requests',100,'','rating',0]);
});

test('gives every perspective five slots and inserts a blank row between roles',()=>{
 const records=[{id:'a',name:'Officer',parameters:[{name:'Existing',weight:100,perspective_name:'Core'}],appraisal_sections:[{name:'Core'},{name:'Customer'}]},{id:'b',name:'Manager',parameters:[],appraisal_sections:[{name:'Leadership'}]}];
 const rows=templateRows(records);
 assert.equal(rows.filter(row=>row[0]==='Officer'&&row[1]==='Core').length,5);
 assert.equal(rows.filter(row=>row[0]==='Officer'&&row[1]==='Customer').length,5);
 assert.equal(rows.filter(row=>row[0]==='Manager'&&row[1]==='Leadership').length,5);
 assert.equal(rows.filter(row=>!row.length).length,1);
 const plan=parseRows(rows,records);
 assert.deepEqual(plan.errors,[]);
 assert.equal(plan.groups.length,1);
 assert.equal(plan.groups[0].parameters[0].name,'Existing');
});
test('never truncates a perspective with more than five existing parameters',()=>{
 const parameters=Array.from({length:6},(_,i)=>({name:'Parameter '+i,weight:10,perspective_name:'Core'}));
 const rows=templateRows([{name:'Officer',parameters}]);
 assert.equal(rows.length,8);
 assert.equal(rows[6][2],'Parameter 5');
});

test('each role gets its own automatic weight total and status formulas',()=>{
 const XLSX={utils:{aoa_to_sheet(rows){const sheet={};rows.forEach((row,r)=>row.forEach((v,c)=>sheet[r+':'+c]={v}));return sheet;},encode_cell:({r,c})=>r+':'+c}};
 const records=[{id:'a',name:'A',parameters:[{name:'Delivery',weight:100,perspective_name:'Core'}]},{id:'b',name:'B',parameters:[],appraisal_sections:[{name:'Core'}]}];
 const rows=templateRows(records),sheet=templateSheet(XLSX,records);
 const totals=rows.map((row,i)=>row[2]==='TOTAL WEIGHT'?i:-1).filter(i=>i>=0);
 assert.equal(totals.length,2);
 assert.equal(sheet[totals[0]+':3'].f,'SUM(D2:D6)');
 assert.equal(sheet[totals[1]+':3'].f,'SUM(D9:D13)');
 assert.match(sheet[totals[0]+':4'].f,/IF\(D7=100/);
 const plan=parseRows(rows,records);
 assert.deepEqual(plan.errors,[]);
 assert.equal(plan.groups[0].parameters.length,1);
 assert.equal(plan.groups[0].total,100);
});

test('downloaded headings work with both the original and current uploader',()=>{
 const rows=templateRows([{id:'r1',name:'Officer',parameters:[{name:'Delivery',weight:100,perspective_name:'Core'}]}]);
 assert.equal(rows[0][0],'Role Name');assert.equal(rows[0][2],'Parameter');
 for(const required of ['Role Name','Perspective','Parameter','Weight (%)'])assert.ok(rows[0].includes(required));
 const plan=parseRows(rows,roles);assert.deepEqual(plan.errors,[]);assert.equal(plan.groups[0].parameters[0].name,'Delivery');
 const modern=[headers,['Officer','Core','Delivery',100]];assert.deepEqual(parseRows(modern,roles).errors,[]);
});

test('ignores role total rows labelled under Perspective or Parameter, including zero totals',()=>{
 const rows=[headers,['Officer','Core','Delivery',100],['Officer','TOTAL WEIGHT','',0],['Manager','Leadership','Supervision',100],['Manager','','Total weight:',0]];
 const plan=parseRows(rows,roles);
 assert.deepEqual(plan.errors,[]);assert.equal(plan.groups.length,2);
 assert.equal(plan.groups[0].parameters.length,1);assert.equal(plan.groups[1].parameters.length,1);
});
test('unused zero-weight slots and totals do not produce a false 0% role configuration',()=>{
 const rows=[headers,['Officer','Core','Delivery',100],['Manager','Leadership','',0],['Manager','TOTAL WEIGHT','',0]];
 const plan=parseRows(rows,roles);assert.deepEqual(plan.errors,[]);assert.equal(plan.groups.length,1);assert.equal(plan.groups[0].name,'Officer');
});
test('named parameters with zero weight still require correction',()=>{
 const plan=parseRows([headers,['Officer','Core','Delivery',0]],roles);assert.match(plan.errors.join(),/Weight must/);
});

test('unresponsive read requests fail with a visible actionable timeout',async()=>{
 await assert.rejects(readWithTimeout(()=>new Promise(()=>{}),'Loading roles timed out. Check your connection.',5),/Loading roles timed out/);
 assert.equal(await readWithTimeout(()=>Promise.resolve('ready'),'Timed out',50),'ready');
});

test('equivalent Firestore maps do not cause a false changed-after-preview error',()=>{
 const first={name:'Officer',parameters:[{name:'Delivery',weight:100,perspective_name:'Core'}],appraisal_sections:[{name:'Core',description:''}]};
 const second={name:'Officer',parameters:[{perspective_name:'Core',weight:100,name:'Delivery'}],appraisal_sections:[{description:'',name:'Core'}]};
 assert.equal(signature(first),signature(second));
 assert.notEqual(signature(first),signature({...second,parameters:[{name:'Changed',weight:100,perspective_name:'Core'}]}));
});
test('only roles with completed parameter rows in Excel become import targets',()=>{
 const records=[...roles,{id:'r3',name:'Unlisted role',parameters:[{name:'Keep me',weight:100}]}];
 const plan=parseRows([headers,['Officer','Core','Imported delivery',100]],records);
 assert.deepEqual(plan.errors,[]);assert.deepEqual(plan.groups.map(group=>group.id),['r1']);
 assert.equal(records[2].parameters[0].name,'Keep me');
});
