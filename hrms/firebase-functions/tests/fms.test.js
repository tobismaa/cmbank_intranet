const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createFmsService } = require('../fms-service');

// Exercise the server boundary with isolated database/storage adapters.
function fixture() {
  const rows = new Map(), files = new Map(); let clock = Date.now();
  const snapshot = path => ({ id: path.split('/').at(-1), exists: rows.has(path), data: () => rows.get(path) });
  function ref(path) { return { id: path.split('/').at(-1), collection: name => collection(path + '/' + name), get: async () => snapshot(path), set: async (data, options) => rows.set(path, options?.merge ? { ...rows.get(path), ...data } : data), create: async data => { if(rows.has(path)) throw { code: 6 }; rows.set(path, data); }, delete: async () => rows.delete(path) }; }
  function collection(path, filters = [], max = Infinity, cursor = '') { return {
    doc: name => ref(path + '/' + name),
    where: (field, op, value) => collection(path, [...filters, [field,value]], max, cursor),
    orderBy: () => collection(path, filters, max, cursor),
    limit: count => collection(path, filters, count, cursor),
    startAfter: key => collection(path, filters, max, key),
    get: async () => { const docs = [...rows.keys()].filter(key => key.startsWith(path + '/') && key.split('/').length === path.split('/').length + 1 && key.split('/').at(-1) > cursor && filters.every(([field,value]) => rows.get(key)[field] === value)).sort().slice(0,max).map(snapshot); return { docs, size: docs.length }; }
  }; }
  const db = { collection, runTransaction: fn => fn({ get: target => target.get(), set: (target,...args) => target.set(...args) }) };
  const identities = {
    support: { uid:'support', email:'support@example.test', customClaims:{user_type:'support'} },
    alice: { uid:'alice', email:'alice@example.test', displayName:'Alice' },
    bob: { uid:'bob', email:'bob@example.test' },
    outsider: { uid:'outsider', email:'outsider@example.test' }
  };
  ['alice','bob'].forEach(uid => rows.set('app_access/' + uid, { email:identities[uid].email, status:'active', apps:['fms'], roles:{fms:'staff'} }));
  class HttpsError extends Error { constructor(code,message) { super(message); this.code = code; } }
  const auth = { getUser: async uid => identities[uid] };
  const fileStore = { upload: async (path,bytes) => { files.set(path,bytes); return {provider:'backblaze',fileId:path,path,bucketId:'private'}; }, download: async file => files.get(file.path), remove: async file => files.delete(file.path) };
  const service = createFmsService({ db, auth, fileStore, HttpsError, now: () => clock });
  return { rows, files, identities, advance: ms => clock += ms, run: (uid,action,data = {}) => service({ auth: uid ? { uid } : null, data:{action,...data} }) };
}
async function department(f, name = 'Operations') { return (await f.run('support','saveDepartment',{name,password:'Department123!',active:true})).id; }
async function unlock(f, departmentId, uid = 'alice') { return { departmentId, token: (await f.run(uid,'unlock',{departmentId,password:'Department123!'})).token }; }
const rejects = (promise, code) => assert.rejects(promise, error => error.code === code);

test('only Support can configure departments; secrets never appear in lists', async () => {
  const f=fixture(); await rejects(f.run(null,'departments'),'unauthenticated'); await rejects(f.run('alice','saveDepartment',{name:'X'}),'permission-denied');
  await department(f); const result=await f.run('alice','departments'); assert.equal(result.departments.length,1);
  assert.equal(JSON.stringify(result).includes('password'),false); assert.equal(JSON.stringify(result).includes('salt'),false);
  const stored=[...f.rows.values()].find(row=>row.passwordHash); assert.notEqual(stored.passwordHash,'Department123!'); assert.equal(stored.password,undefined);
  await rejects(department(f,'operations'),'already-exists'); await rejects(f.run('outsider','departments'),'permission-denied');
});
test('wrong passwords are rate limited and do not grant access', async () => {
  const f=fixture(),id=await department(f);
  for(let i=0;i<5;i++) await rejects(f.run('alice','unlock',{departmentId:id,password:'incorrect'}),'permission-denied');
  await rejects(unlock(f,id),'resource-exhausted'); f.advance(16*60*1000); assert.ok((await unlock(f,id)).token);
});
test('sessions are bound to the user and department and expire', async () => {
  const f=fixture(),a=await department(f),b=await department(f,'Finance'),grant=await unlock(f,a);
  await rejects(f.run('bob','list',grant),'permission-denied'); await rejects(f.run('alice','list',{...grant,departmentId:b}),'permission-denied');
  await rejects(f.run('alice','list',{departmentId:a}),'permission-denied');
  f.advance(2*60*60*1000+1); await rejects(f.run('alice','list',grant),'permission-denied');
});
test('password changes, deactivation, revoked app access and disabled accounts reject old sessions', async () => {
  const f=fixture(),id=await department(f),grant=await unlock(f,id);
  await f.run('support','saveDepartment',{departmentId:id,name:'Operations',password:'Changed123!',active:true});
  await rejects(f.run('alice','list',grant),'permission-denied');
  const token=(await f.run('alice','unlock',{departmentId:id,password:'Changed123!'})).token;
  await f.run('support','saveDepartment',{departmentId:id,name:'Operations',active:false});
  await rejects(f.run('alice','list',{departmentId:id,token}),'permission-denied');
  f.rows.get('app_access/alice').status='suspended'; await rejects(f.run('alice','departments'),'permission-denied');
  f.identities.bob.disabled=true; await rejects(f.run('bob','departments'),'permission-denied');
});
test('nested folders, uploads, downloads, duplicate folders, and isolation', async () => {
  const f=fixture(),id=await department(f),grant=await unlock(f,id);
  const folder=await f.run('alice','createFolder',{...grant,name:'Reports'});
  await rejects(f.run('alice','createFolder',{...grant,name:'reports'}),'already-exists');
  const child=await f.run('alice','createFolder',{...grant,name:'September',parentId:folder.id});
  const upload={...grant,parentId:child.id,name:'report.txt',base64:Buffer.from('Department report').toString('base64'),uploadId:'upload1'};
  await rejects(f.run('alice','upload',{...upload,parentId:null}),'invalid-argument');
  await rejects(f.run('alice','upload',{...upload,name:'../bad'}),'invalid-argument');
  const file=await f.run('alice','upload',upload); await rejects(f.run('alice','upload',upload),'already-exists');
  const listed=await f.run('alice','list',{...grant,parentId:child.id}); assert.equal(listed.entries.length,1); assert.equal(listed.entries[0].name,'report.txt'); assert.equal(listed.entries[0].path,undefined);
  const downloaded=await f.run('alice','download',{...grant,fileId:file.id}); assert.equal(Buffer.from(downloaded.base64,'base64').toString(),'Department report');
  const other=await department(f,'Finance'),otherGrant=await unlock(f,other);
  await rejects(f.run('alice','download',{...otherGrant,fileId:file.id}),'not-found');
  await rejects(f.run('alice','list',{...otherGrant,parentId:folder.id}),'not-found');
  await f.run('alice','lock',grant); await rejects(f.run('alice','list',grant),'permission-denied');
});
test('empty, oversized, and malformed uploads are rejected', async () => {
  const f=fixture(),grant=await unlock(f,await department(f)),folder=await f.run('alice','createFolder',{...grant,name:'Documents'});
  for(const base64 of ['', '#invalid', 'a'.repeat(14*1024*1024)]) await rejects(f.run('alice','upload',{...grant,parentId:folder.id,name:'file.txt',base64,uploadId:'test'}),'invalid-argument');
  assert.equal(f.files.size,0);
});

test('department password can be changed with the current password and invalidates old sessions', async () => {
  const f=fixture(),id=await department(f),grant=await unlock(f,id),other=await unlock(f,id,'bob');
  await rejects(f.run('alice','changePassword',{...grant,currentPassword:'Department123!',newPassword:'NewPassword456!'}),'permission-denied');
  await rejects(f.run('support','saveDepartment',{departmentId:id,name:'Operations',active:true,passwordManagerEmail:'nobody@example.test'}),'failed-precondition');
  assert.equal((await f.run('support','fmsUsers')).users.length,2);
  await f.run('support','saveDepartment',{departmentId:id,name:'Operations',active:true,passwordManagerEmail:'alice@example.test'});
  assert.equal((await f.run('support','supportList')).departments[0].passwordManagerEmail,'alice@example.test');
  await rejects(f.run('alice','changePassword',{...grant,currentPassword:'wrong-pass',newPassword:'NewPassword456!'}),'permission-denied');
  await rejects(f.run('alice','changePassword',{...grant,currentPassword:'Department123!',newPassword:'short'}),'invalid-argument');
  await rejects(f.run('alice','changePassword',{...grant,currentPassword:'Department123!',newPassword:'Department123!'}),'invalid-argument');
  assert.equal((await f.run('alice','unlock',{departmentId:id,password:'Department123!'})).canChangePassword,true); assert.equal((await f.run('bob','unlock',{departmentId:id,password:'Department123!'})).canChangePassword,false);
  await rejects(f.run('bob','changePassword',{...other,currentPassword:'Department123!',newPassword:'NewPassword456!'}),'permission-denied');
  const changed=await f.run('alice','changePassword',{...grant,currentPassword:'Department123!',newPassword:'NewPassword456!'});
  assert.ok(changed.token); await f.run('alice','list',{departmentId:id,token:changed.token,parentId:null});
  await rejects(f.run('alice','list',{...grant,parentId:null}),'permission-denied');
  await rejects(f.run('bob','list',{...other,parentId:null}),'permission-denied');
  await rejects(f.run('alice','unlock',{departmentId:id,password:'Department123!'}),'permission-denied');
  assert.ok((await f.run('alice','unlock',{departmentId:id,password:'NewPassword456!'})).token);
});

test('stats and recent files ignore trash and stay inside the department', async () => {
  const f=fixture(),a=await department(f),b=await department(f,'Finance'),grant=await unlock(f,a),other=await unlock(f,b);
  const folder=await f.run('alice','createFolder',{...grant,name:'Reports'}), gone=await f.run('alice','createFolder',{...grant,name:'Old'});
  const up=async(parent,name,id)=>f.run('alice','upload',{...grant,parentId:parent,name,base64:Buffer.from('hello').toString('base64'),uploadId:id});
  await up(folder.id,'a.txt','u1'); const second=await up(folder.id,'b.txt','u2'); await up(gone.id,'c.txt','u3');
  await f.run('alice','trash',{...grant,entryId:second.id}); await f.run('alice','trash',{...grant,entryId:gone.id});
  const stats=await f.run('alice','stats',grant); assert.deepEqual([stats.files,stats.folders,stats.bytes],[2,1,10]);
  const recent=await f.run('alice','recent',grant); assert.deepEqual(recent.entries.map(item=>item.name),['a.txt']); assert.equal(recent.entries[0].trail[0].name,'Reports');
  assert.equal((await f.run('alice','stats',other)).files,0); assert.equal((await f.run('alice','recent',other)).entries.length,0);
});

test('storage quota defaults to 2 GB, is set by Support, enforced on upload, and capped by the 50 GB pool', async () => {
  const GB = 1024 ** 3, f = fixture(), id = await department(f), grant = await unlock(f, id);
  const folder = await f.run('alice', 'createFolder', { ...grant, name: 'Docs' });
  assert.equal((await f.run('alice', 'stats', grant)).quotaBytes, 2 * GB);
  const list = await f.run('support', 'supportList'); assert.equal(list.totalBytes, 50 * GB); assert.equal(list.allocatedBytes, 2 * GB); assert.equal(list.departments[0].usedBytes, 0);
  await f.run('support', 'saveDepartment', { departmentId: id, name: 'Operations', active: true, quotaGb: 0.01 });
  const stats = await f.run('alice', 'stats', grant); assert.equal(stats.quotaBytes, Math.round(0.01 * GB));
  const upload = (uploadId, size) => f.run('alice', 'upload', { ...grant, parentId: folder.id, name: uploadId + '.bin', base64: Buffer.alloc(size, 1).toString('base64'), uploadId });
  await upload('a1', 9 * 1024 * 1024); await upload('a2', 1024 * 1024);
  await rejects(upload('a3', 1024 * 1024), 'resource-exhausted');
  assert.equal((await f.run('alice', 'stats', grant)).usedBytes, 10 * 1024 * 1024);
  await rejects(f.run('support', 'saveDepartment', { departmentId: id, name: 'Operations', active: true, quotaGb: 51 }), 'invalid-argument');
  await f.run('support', 'saveDepartment', { departmentId: id, name: 'Operations', active: true, quotaGb: 40 });
  await rejects(f.run('support', 'saveDepartment', { name: 'Finance', password: 'Department123!', active: true, quotaGb: 20 }), 'failed-precondition');
  await rejects(f.run('alice', 'saveDepartment', { departmentId: id, name: 'Operations', active: true, quotaGb: 40 }), 'permission-denied');
});

test('only Super Admin sets per-app storage, and the FMS share becomes the department pool', async () => {
  const GB = 1024 ** 3, f = fixture(); f.identities.root = { uid: 'root', email: 'root@example.test' }; f.rows.set('user_profiles/root', { user_type: 'super_admin' });
  await rejects(f.run('support', 'storageGet'), 'permission-denied'); await rejects(f.run('alice', 'storageSave', { apps: { fms: 5 } }), 'permission-denied');
  const initial = await f.run('root', 'storageGet'); assert.equal(initial.apps.find(a => a.key === 'fms').bytes, 50 * GB); assert.equal(initial.apps.find(a => a.key === 'hr').bytes, 0);
  const id = await department(f);
  await f.run('root', 'storageSave', { apps: { fms: 10, voucher: 100, hr: 20 } });
  const after = await f.run('root', 'storageGet'); assert.equal(after.apps.find(a => a.key === 'voucher').bytes, 100 * GB);
  assert.equal((await f.run('support', 'supportList')).totalBytes, 10 * GB);
  await rejects(f.run('support', 'saveDepartment', { departmentId: id, name: 'Operations', active: true, quotaGb: 11 }), 'invalid-argument');
  await rejects(f.run('root', 'storageSave', { apps: { fms: 1 } }), 'failed-precondition');
  await rejects(f.run('root', 'storageSave', { apps: { hr: -1 } }), 'invalid-argument');
});

test('Super Admin sets upload size limits that FMS enforces', async () => {
  const f=fixture(),grant=await unlock(f,await department(f)),folder=await f.run('alice','createFolder',{...grant,name:'Docs'});
  const up=(size,uploadId)=>f.run('alice','upload',{...grant,parentId:folder.id,name:uploadId+'.bin',base64:Buffer.alloc(size,1).toString('base64'),uploadId});
  assert.equal((await f.run('alice','stats',grant)).maxFileBytes,10*1024*1024); await up(2*1024*1024,'a');
  await rejects(f.run('alice','limitsSave',{limits:{fms:5}}),'permission-denied'); await rejects(f.run('support','limitsSave',{limits:{fms:5}}),'permission-denied');
  f.rows.set('user_profiles/support',{user_type:'super_admin'}); await rejects(f.run('support','limitsSave',{limits:{fms:50}}),'invalid-argument');
  await f.run('support','limitsSave',{limits:{fms:1,mandate:15}}); assert.equal((await f.run('support','limitsGet')).limits.mandate,15*1024*1024);
  assert.equal((await f.run('alice','stats',grant)).maxFileBytes,1024*1024); await rejects(up(2*1024*1024,'b'),'invalid-argument'); await up(1024*1024,'c');
});
