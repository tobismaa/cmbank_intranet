const test=require('node:test'),assert=require('node:assert/strict');
const api=require('../js/staff-basic-import');
const context={columns:{surname:'surname',other_names:'other_names',email:'email',staff_number:'staff_number',gender:'gender',date_of_birth:'date_of_birth',role_name:'role_name',paygroup_name:'paygroup_name',supervisor_email:'supervisor_email'},staff:[{id:'boss',email:'boss@example.com',staff_number:'001'}],roles:[{id:'r1',name:'Analyst'}],payrollLevels:[{id:'p1',name:'Grade 7',basic_salary:500}]};
const base={surname:'Ada',other_names:'Obi',email:'ada@example.com',staff_number:'002'};
function record(extra={}){return api.parse([{...base,...extra}],context)[0];}
test('basic import requires identity, resolves references and preserves leading zeros',()=>{
 const row=record({role_name:'Analyst',role_level:'2',paygroup_name:'Grade 7',supervisor_email:'boss@example.com',gender:'F',date_of_birth:'1990-02-28',send_login_email:'YES'});
 assert.deepEqual(row.errors,[]);assert.equal(row.sendLoginEmail,true);assert.equal(row.data.staff_number,'002');assert.equal(row.data.name,'Ada Obi');assert.equal(row.data.role_id,'r1');assert.equal(row.data.payroll_level_id,'p1');assert.equal(row.data.supervisor_id,'boss');assert.equal(row.data.salary,500);assert.equal(row.data.level,2);assert.equal(row.data.gender,'Female');assert.equal(row.data.send_login_email,undefined);
});
test('email delivery is opt-in and accepts Excel boolean/numeric choices',()=>{
 for(const value of ['',undefined,'NO',false,0])assert.equal(record({send_login_email:value}).sendLoginEmail,false);
 for(const value of ['YES',true,1])assert.equal(record({send_login_email:value}).sendLoginEmail,true);
 assert.ok(record({send_login_email:'maybe'}).errors.some(e=>e.includes('YES or NO')));
});
test('basic template uses the compact columns and email is optional unless login delivery is requested',()=>{
 assert.deepEqual(api.basicHeaders,['STAFF NUMBER','STAFF OTHER NAMES','STAFF SURNAME','EMAIL','PAYGROUP','ROLE']);
 const row=api.parse([{'STAFF NUMBER':'003','STAFF OTHER NAMES':'Ada','STAFF SURNAME':'Obi',EMAIL:'',PAYGROUP:'Grade 7',ROLE:'Analyst'}],context)[0];
 assert.equal(row.valid,true);assert.equal(row.data.email,undefined);assert.equal(row.data.payroll_level_id,'p1');assert.equal(row.data.role_id,'r1');
 const loginWithoutEmail=api.parse([{...base,email:'',send_login_email:'YES'}],context)[0];
 assert.equal(loginWithoutEmail.valid,false);assert.ok(loginWithoutEmail.errors.includes('Email is required when Send Login Email is YES.'));
});
test('Excel import finds headers below preamble rows and retains worksheet row numbers',()=>{
 const sheet=api.rowsFromSheet([
  ['ANTHONIA','NNAEBUE','2015PS0193'],
  [],
  ['STAFF NUMBER','STAFF OTHER NAMES','STAFF SURNAME','EMAIL'],
  ['003','Ada','Obi','ada@example.com']
 ],context);
 assert.equal(sheet.headerRow,3);
 assert.deepEqual(sheet.sourceRows,[4]);
 const row=api.parse(sheet.rows,{...context,sourceRows:sheet.sourceRows})[0];
 assert.equal(row.valid,true);assert.equal(row.rowIndex,4);assert.equal(row.data.name,'Obi Ada');
});
test('Excel import does not treat an unheaded data row as column names',()=>{
 assert.equal(api.rowsFromSheet([['ANTHONIA','NNAEBUE','2015PS0193']],context),null);
});
test('Excel import recognizes an overwritten other-names heading in the basic template layout',()=>{
 const sheet=api.rowsFromSheet([
  ['STAFF NUMBER','ANTHONIA','STAFF SURNAME','EMAIL','PAYGROUP','ROLE'],
  ['2015PS0193','Ada Obi','Nnaebue','','Grade 7','Analyst']
 ],context);
 assert.ok(sheet);
 const row=api.parse(sheet.rows,{...context,sourceRows:sheet.sourceRows})[0];
 assert.equal(row.valid,true);assert.equal(row.rowIndex,2);assert.equal(row.data.staff_number,'2015PS0193');
 assert.equal(row.data.other_names,'Ada Obi');assert.equal(row.data.surname,'Nnaebue');
});
test('validation rejects duplicates, invalid dates and unmatched references before any write',()=>{
 assert.equal(record({email:'',staff_number:''}).valid,false);
 assert.equal(record({date_of_birth:'1990-02-30'}).valid,false);
 assert.equal(record({supervisor_email:'missing@example.com'}).valid,false);
 assert.equal(record({role_name:'Unknown'}).valid,false);
 assert.equal(record({role_level:5}).valid,false);
 assert.equal(record({staff_number:'001'}).valid,false);
 const rows=api.parse([base,{...base,email:'ADA@example.com'}],context);assert.equal(rows[0].valid,true);assert.equal(rows[1].valid,false);
});
function client(){
 const saved=[],emails=[],lookups=[];let failEmail=false;
 return {saved,emails,lookups,setFailEmail:value=>{failEmail=value;},from(){const filters=[];return {select(){return this;},eq(k,v){filters.push([k,v]);return this;},async maybeSingle(){lookups.push(filters.slice());return {data:saved.find(row=>filters.every(([k,v])=>row[k]===v))||null};},async insert(rows){saved.push(...rows);return {error:null};}};},functions:{async invoke(name,{body}){emails.push({name,body});return failEmail?{error:new Error('Mail unavailable')}:{data:{ok:true}};}}};
}
test('NO saves staff and never creates a login or sends email',async()=>{
 const c=client(),row=record({send_login_email:'NO'});
 await api.importOne(row,{client:c,organizationId:'org',uuid:()=> 'generated-id'});
 assert.equal(c.saved.length,1);assert.equal(c.emails.length,0);assert.equal(c.saved[0].organization_id,'org');assert.equal(c.saved[0].user_type,'staff');assert.equal(row.state,'complete');
});
test('staff without an email can be saved without an email lookup',async()=>{
 const c=client(),row=record({email:'',send_login_email:'NO'});
 assert.equal(row.valid,true);
 await api.importOne(row,{client:c,organizationId:'org',uuid:()=> 'generated-id'});
 assert.equal(c.saved.length,1);assert.equal(c.saved[0].email,undefined);assert.deepEqual(c.lookups,[[['organization_id','org'],['staff_number','002']]]);
});
test('YES provisions via welcome email and retry does not duplicate staff or repeat completed delivery',async()=>{
 const c=client(),row=record({send_login_email:'YES'}),ctx={client:c,organizationId:'org',uuid:()=> 'generated-id'};
 c.setFailEmail(true);await assert.rejects(api.importOne(row,ctx),/Mail unavailable/);
 assert.equal(c.saved.length,1);assert.equal(row.state,'saved');const password=c.emails[0].body.temporaryPassword;
 c.setFailEmail(false);await api.importOne(row,ctx);
 assert.equal(c.saved.length,1);assert.equal(c.emails.length,2);assert.equal(c.emails[1].body.temporaryPassword,password);assert.equal(c.emails[1].name,'send-staff-welcome-email');assert.equal(row.temporaryPassword,undefined);
 await api.importOne(row,ctx);assert.equal(c.emails.length,2);
});
test('submission rechecks duplicates, rejects org changes and reports rejected email delivery',async()=>{
 const c=client(),ctx={client:c,organizationId:'org',uuid:()=> 'id'};
 c.saved.push({...base,id:'existing',organization_id:'other'});
 await assert.rejects(api.importOne(record(),ctx),/Email already exists/);
 const row=record({send_login_email:'YES'});row.staffId='saved';row.organizationId='other';await assert.rejects(api.importOne(row,ctx),/Organization changed/);
 const c2=client();c2.functions.invoke=async()=>({data:{ok:false,error:'Email rejected'}});
 await assert.rejects(api.importOne(record({send_login_email:'YES'}),{...ctx,client:c2}),/Email rejected/);
});
const person=(email,number,supervisor_email='',extra={})=>({...base,email,staff_number:number,supervisor_email,...extra});
test('supervisors later in the workbook are created first and linked by saved ID',async()=>{
 const rows=api.parse([
  person('worker@example.com','010',' MANAGER@example.com '),
  person('manager@example.com','011','director@example.com'),
  person('director@example.com','012')
 ],context);
 assert.ok(rows.every(row=>row.valid));
 assert.equal(rows[0].supervisorRowIndex,3);
 assert.deepEqual(api.importOrder(rows).map(row=>row.data.email),['director@example.com','manager@example.com','worker@example.com']);
 const c=client();let id=0;
 for(const row of api.importOrder(rows))await api.importOne(row,{client:c,organizationId:'org',records:rows,uuid:()=>`id${++id}`});
 const [director,manager,worker]=c.saved;
 assert.equal(manager.supervisor_id,director.id);assert.equal(worker.supervisor_id,manager.id);
 assert.equal(c.emails.length,0);
 assert.equal(api.importOrder(rows).length,0);
});
test('self reporting, cycles and dependents of invalid supervisors are blocked',()=>{
 assert.equal(record({supervisor_email:base.email}).valid,false);
 const cycle=api.parse([person('a@example.com','010','b@example.com'),person('b@example.com','011','a@example.com'),person('c@example.com','012','a@example.com')],context);
 assert.ok(cycle.every(row=>!row.valid));assert.equal(api.importOrder(cycle).length,0);
 assert.match(cycle[0].errors.join(' '),/Circular/);
 const invalid=api.parse([person('worker@example.com','010','manager@example.com'),person('manager@example.com','011','',{surname:''})],context);
 assert.equal(invalid[0].valid,false);assert.match(invalid[0].errors.join(' '),/row 3 has errors/);
 const duplicates=api.parse([person('worker@example.com','010','manager@example.com'),person('manager@example.com','011'),person('MANAGER@example.com','012')],context);
 assert.equal(duplicates[0].valid,false);assert.match(duplicates[0].errors.join(' '),/ambiguous/);
});
test('failed supervisor creation blocks dependent rows, then retry restores the relationship',async()=>{
 const rows=api.parse([person('worker@example.com','010','manager@example.com'),person('manager@example.com','011')],context);
 const c=client(),ctx={client:c,organizationId:'org',records:rows,uuid:()=>Math.random().toString(36)};
 await assert.rejects(api.importOne(rows[0],ctx),/has not been saved/);
 assert.equal(c.saved.length,0);
 await api.importOne(rows[1],ctx);await api.importOne(rows[0],ctx);
 assert.equal(c.saved[1].supervisor_id,c.saved[0].id);
});
test('a saved supervisor with failed email still supports dependents and each email choice is retained',async()=>{
 const rows=api.parse([person('worker@example.com','010','manager@example.com',{send_login_email:'NO'}),person('manager@example.com','011','',{send_login_email:'YES'})],context);
 const c=client(),ctx={client:c,organizationId:'org',records:rows,uuid:()=>Math.random().toString(36)};
 c.setFailEmail(true);await assert.rejects(api.importOne(rows[1],ctx),/Mail unavailable/);
 await api.importOne(rows[0],ctx);
 assert.equal(c.saved.length,2);assert.equal(c.saved[1].supervisor_id,c.saved[0].id);assert.equal(c.emails.length,1);
 c.setFailEmail(false);
 for(const row of api.importOrder(rows))await api.importOne(row,ctx);
 assert.equal(c.saved.length,2);assert.ok(rows.every(row=>row.state==='complete'));assert.equal(c.emails.length,2);
});
test('Excel preview warns immediately when a role is absent from saved system roles',()=>{
 const fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
 const html=fs.readFileSync(path.join(__dirname,'../hr/hr-staff.html'),'utf8');
 const source=html.slice(html.indexOf('        function processUploadData('),html.indexOf('        function renderUploadPreview('));
 const elements=new Map(),warnings=[];
 const sandbox=vm.createContext({HRStaffImport:api,importContext:{...context,organizationId:'org'},currentOrg:'org',uploadedData:[],showPageAlert(){},renderUploadPreview(){},AppDialog:{alert:(message,options)=>warnings.push({message,options})},document:{getElementById(id){if(!elements.has(id))elements.set(id,{style:{},setAttribute(){}});return elements.get(id);}}});
 vm.runInContext(source,sandbox);
 sandbox.processUploadData([{...base,role_name:'Unknown Job'}]);
 assert.equal(warnings.length,1);assert.equal(warnings[0].options.title,"Role doesn't exist");assert.match(warnings[0].message,/Excel row 2.*Unknown Job.*doesn't exist/);assert.equal(elements.get('uploadSubmitBtn').disabled,true);
 warnings.length=0;
 sandbox.processUploadData([{...base,role_name:'Analyst'}]);
 assert.equal(warnings.length,0);assert.equal(elements.get('uploadSubmitBtn').disabled,false);assert.equal(sandbox.uploadedData[0].data.role_id,'r1');
});
