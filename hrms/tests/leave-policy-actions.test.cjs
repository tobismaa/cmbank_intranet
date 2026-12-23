const test=require('node:test'),assert=require('node:assert/strict');
const {deletePolicy}=require('../js/leave-policy-actions');
function setup(extra=[],fail=false){
 const rows={annual:{organization_id:'org',year:'2026',payroll_level_id:12,leave_type:'Annual'},casual:{organization_id:'org',year:2026,payroll_level_id:12,leave_type:'Casual'},otherLevel:{organization_id:'org',year:2026,payroll_level_id:'other'},otherYear:{organization_id:'org',year:2025,payroll_level_id:12},foreign:{organization_id:'foreign',year:2026,payroll_level_id:12},...Object.fromEntries(extra)};
 const snap=id=>({id,ref:{id},exists:!!rows[id],data:()=>rows[id]});
 const db={collection(){return {where(field,op,value){return {get:async()=>({docs:Object.keys(rows).filter(id=>rows[id][field]===value).map(snap)})}}}},async runTransaction(fn){const pending=[];const value=await fn({get:async ref=>snap(ref.id),delete:ref=>pending.push(ref.id)});if(fail)throw new Error('Permission denied');pending.forEach(id=>delete rows[id]);return value}};
 return {db,rows};
}
test('deletes every leave-type row for a legacy numeric level and string year',async()=>{
 const {db,rows}=setup();assert.equal(await deletePolicy(db,'org','2026','12'),2);assert.equal(rows.annual,undefined);assert.equal(rows.casual,undefined);assert.ok(rows.otherLevel);assert.ok(rows.otherYear);assert.ok(rows.foreign);
});
test('deletes default policies without touching other levels',async()=>{
 const {db,rows}=setup([['default',{organization_id:'org',year:2026,payroll_level_id:null}],['legacyDefault',{organization_id:'org',year:2026}]]);
 assert.equal(await deletePolicy(db,'org',2026,''),2);assert.ok(rows.annual);
});
test('deletes older policies whose payroll level was incorrectly saved as NaN',async()=>{
 const {db,rows}=setup([['invalid',{organization_id:'org',year:2026,payroll_level_id:NaN}]]);assert.equal(await deletePolicy(db,'org',2026,'NaN'),1);assert.equal(rows.invalid,undefined);assert.ok(rows.annual);
});
test('does not report success for a policy that no longer exists',async()=>{
 const {db}=setup();await assert.rejects(deletePolicy(db,'org',2026,'missing'),/not found/);
});
test('database errors leave policy rows intact',async()=>{
 const {db,rows}=setup([],true);await assert.rejects(deletePolicy(db,'org',2026,'12'),/Permission denied/);assert.ok(rows.annual);assert.ok(rows.casual);
});
