const test = require('node:test');
const assert = require('node:assert/strict');
const { createAssetDocsHandler } = require('../asset-docs');

const access = { status: 'active', apps: ['assets'] };
const db = { collection: () => ({ where: () => ({ limit: () => ({ get: async () => ({ docs: [{ data: () => access }] }) }) }) }) };
const stored = {};
const fileStore = {
  upload: async (path, bytes) => { stored[path] = bytes; return { provider: 'backblaze', fileId: 'id1', path, bucketId: 'b1' }; },
  download: async ref => stored[ref.path]
};
const run = (data, auth = { token: { email: 'a@b.test' } }) => createAssetDocsHandler({ db, fileStore })({ auth, data });

test('uploads and downloads a repair document', async () => {
  const file = await run({ action: 'upload', kind: 'invoice', name: 'inv 1.pdf', mimeType: 'application/pdf', base64: Buffer.from('hello').toString('base64') });
  assert.match(file.path, /^fms\/assetdocs\/f_[0-9a-f]+$/);
  assert.equal(file.size, 5);
  const back = await run({ action: 'download', path: file.path, fileId: file.fileId, bucketId: file.bucketId });
  assert.equal(Buffer.from(back.base64, 'base64').toString(), 'hello');
});
test('rejects bad types, oversize files, foreign paths and no session', async () => {
  await assert.rejects(run({ action: 'upload', kind: 'invoice', mimeType: 'text/html', base64: 'AAAA' }), /PDF, PNG/);
  await assert.rejects(run({ action: 'upload', kind: 'invoice', mimeType: 'application/pdf', base64: Buffer.alloc(10 * 1024 * 1024 + 1).toString('base64') }), /10 MB/);
  await assert.rejects(run({ action: 'download', path: 'fms/dept1/f_abc', fileId: 'x' }), /Invalid document/);
  await assert.rejects(run({ action: 'upload' }, null), /Sign in/);
});