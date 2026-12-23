const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createBackblazeStore } = require('../fms-backblaze');

function fixture({ publicBucket = false, wrongPath = false, responseBytes = 'report', failUpload = false, capabilities } = {}) {
  const calls = [];
  const path = 'fms/department/f_file1';
  class HttpsError extends Error { constructor(code,message) { super(message); this.code=code; } }
  const json = data => new Response(JSON.stringify(data),{headers:{'content-type':'application/json'}});
  const fetchImpl = async (url,options) => {
    calls.push({url,options});
    if(url.endsWith('b2_authorize_account')) return json({accountId:'account',authorizationToken:'private-token',apiInfo:{storageApi:{apiUrl:'https://api.example.test',downloadUrl:'https://download.example.test',allowed:{capabilities:capabilities || ['listBuckets','readFiles','writeFiles','deleteFiles']}}}});
    if(url.endsWith('b2_list_buckets')) return json({buckets:[{bucketId:'bucket',bucketType:publicBucket?'allPublic':'allPrivate'}]});
    if(url.endsWith('b2_get_upload_url')) return json({uploadUrl:'https://upload.example.test',authorizationToken:'upload-token'});
    if(url==='https://upload.example.test') return failUpload ? new Response('',{status:503}) : json({fileId:'b2-file-id',fileName:path,bucketId:'bucket'});
    if(url.includes('b2_download_file_by_id')) return new Response(responseBytes,{headers:{'x-bz-file-id':'b2-file-id','x-bz-file-name':encodeURIComponent(wrongPath?'fms/other/f_file1':path)}});
    if(url.endsWith('b2_delete_file_version')) return json({fileId:'b2-file-id'});
    throw new Error('Unexpected URL');
  };
  const store=createBackblazeStore({config:()=>({keyId:'key-id',applicationKey:'secret-key',bucketId:'bucket'}),HttpsError,fetchImpl});
  return {store,calls,path,reference:{provider:'backblaze',fileId:'b2-file-id',path,bucketId:'bucket'}};
}
test('uploads to Backblaze and returns a server-only version reference', async () => {
  const f=fixture();const stored=await f.store.upload(f.path,Buffer.from('report'));
  assert.deepEqual(stored,f.reference);
  const upload=f.calls.find(call=>call.url==='https://upload.example.test');
  assert.equal(upload.options.headers.Authorization,'upload-token');
  assert.equal(upload.options.headers['X-Bz-File-Name'],encodeURIComponent(f.path));
  assert.equal(upload.options.body.toString(),'report');
  assert.equal(upload.options.headers['X-Bz-Content-Sha1'].length,40);
});
test('downloads use the Backblaze download host and verify the file reference', async () => {
  const f=fixture();assert.equal((await f.store.download(f.reference,100)).toString(),'report');
  const call=f.calls.find(call=>call.url.includes('b2_download_file_by_id'));
  assert.ok(call.url.startsWith('https://download.example.test/'));assert.equal(call.options.headers.Authorization,'private-token');
  const mismatch=fixture({wrongPath:true});await assert.rejects(mismatch.store.download(mismatch.reference,100),{code:'not-found'});
});
test('rejects public buckets, incomplete keys, foreign paths and oversized downloads', async () => {
  const publicStore=fixture({publicBucket:true});await assert.rejects(publicStore.store.upload(publicStore.path,Buffer.from('x')),{code:'failed-precondition'});
  assert.equal(publicStore.calls.some(call=>call.url.endsWith('b2_get_upload_url')),false);
  const restricted=fixture({capabilities:['readFiles']});await assert.rejects(restricted.store.upload(restricted.path,Buffer.from('x')),{code:'failed-precondition'});
  const f=fixture();await assert.rejects(f.store.upload('mandates/file',Buffer.from('x')),{code:'invalid-argument'});
  await assert.rejects(f.store.download({...f.reference,bucketId:'other'},100),{code:'not-found'});
  await assert.rejects(f.store.download(f.reference,2),{code:'failed-precondition'});
});
test('cleanup removes the exact Backblaze version; failed uploads do not return a reference', async () => {
  const f=fixture();await f.store.remove(f.reference);
  const call=f.calls.find(call=>call.url.endsWith('b2_delete_file_version'));
  assert.deepEqual(JSON.parse(call.options.body),{fileId:'b2-file-id',fileName:f.path});
  const failed=fixture({failUpload:true});await assert.rejects(failed.store.upload(failed.path,Buffer.from('x')),{code:'unavailable'});
});

test('supports a separate scoped Backblaze path prefix and image content type', async () => {
  const path = `staff-communications/${'a'.repeat(64)}/photo_${'b'.repeat(32)}.png`;
  const calls = [];
  class HttpsError extends Error { constructor(code,message) { super(message); this.code=code; } }
  const json = data => new Response(JSON.stringify(data),{headers:{'content-type':'application/json'}});
  const fetchImpl = async (url,options) => {
    calls.push({url,options});
    if(url.endsWith('b2_authorize_account')) return json({accountId:'account',authorizationToken:'private-token',apiInfo:{storageApi:{apiUrl:'https://api.example.test',downloadUrl:'https://download.example.test',allowed:{capabilities:['listBuckets','readFiles','writeFiles','deleteFiles'],namePrefix:'staff-communications/'}}}});
    if(url.endsWith('b2_list_buckets')) return json({buckets:[{bucketId:'bucket',bucketType:'allPrivate'}]});
    if(url.endsWith('b2_get_upload_url')) return json({uploadUrl:'https://upload.example.test',authorizationToken:'upload-token'});
    if(url==='https://upload.example.test') return json({fileId:'b2-file-id',fileName:path,bucketId:'bucket'});
    throw new Error('Unexpected URL');
  };
  const store = createBackblazeStore({
    config:()=>({keyId:'key-id',applicationKey:'secret-key',bucketId:'bucket'}),
    HttpsError,
    fetchImpl,
    pathPrefix:'staff-communications/',
    validatePath:value=>/^staff-communications\/[a-f0-9]{64}\/photo_[a-f0-9]{32}\.png$/.test(value)
  });
  const result = await store.upload(path,Buffer.from('photo'),'image/png');
  assert.equal(result.path,path);
  assert.equal(calls.find(call=>call.url==='https://upload.example.test').options.headers['Content-Type'],'image/png');
  await assert.rejects(store.upload('fms/department/f_file1',Buffer.from('x')),{code:'invalid-argument'});
});
