'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const {
  createStaffCommunicationsPhotoService,
  MAX_PHOTO_BYTES,
  PATH_PREFIX
} = require('../staff-communications-photo-service');

const imageBytes = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 0, 1, 2, 3]);
const reference = {
  provider: 'backblaze',
  fileId: 'b2-image-id',
  path: `${PATH_PREFIX}${createHash('sha256').update('org-1').digest('hex')}/photo_${'ab'.repeat(16)}.png`,
  bucketId: 'private-bucket'
};

function fixture({ profileOverrides = {}, postOverrides = {}, storedReference = reference } = {}) {
  class HttpsError extends Error {
    constructor(code, message) { super(message); this.code = code; }
  }
  const profiles = {
    hr: { organization_id: 'org-1', user_type: 'hr', ...profileOverrides },
    staff: { organization_id: 'org-1', user_type: 'staff' },
    otherOrg: { organization_id: 'org-2', user_type: 'hr' }
  };
  const posts = {
    birthday: {
      organization_id: 'org-1',
      type: 'birthday',
      status: 'published',
      image_storage: storedReference,
      image_content_type: 'image/png',
      ...postOverrides
    }
  };
  const calls = [];
  const db = {
    collection(name) {
      return {
        doc(id) {
          const records = name === 'user_profiles' ? profiles : posts;
          return {
            async get() {
              const data = records[id];
              return { exists: Boolean(data), data: () => data };
            }
          };
        }
      };
    }
  };
  const auth = { async getUser(uid) { return { uid, disabled: false }; } };
  const fileStore = {
    async upload(path, bytes, contentType) {
      calls.push({ action: 'upload', path, bytes, contentType });
      return { provider: 'backblaze', fileId: 'new-file', path, bucketId: 'private-bucket' };
    },
    async download(file, maxBytes) {
      calls.push({ action: 'download', file, maxBytes });
      return imageBytes;
    },
    async remove(file) { calls.push({ action: 'delete', file }); }
  };
  const service = createStaffCommunicationsPhotoService({
    db,
    auth,
    fileStore,
    HttpsError,
    randomBytesImpl: () => Buffer.alloc(16, 0xab)
  });
  return { service, calls };
}

test('uploads validated image bytes to an organization-scoped Backblaze path', async () => {
  const { service, calls } = fixture();
  const result = await service({
    auth: { uid: 'hr' },
    data: {
      action: 'upload',
      organizationId: 'org-1',
      contentType: 'image/png',
      base64: imageBytes.toString('base64')
    }
  });
  assert.equal(result.reference.path, reference.path);
  assert.equal(result.contentType, 'image/png');
  assert.equal(calls[0].action, 'upload');
  assert.equal(calls[0].contentType, 'image/png');
  assert.deepEqual(calls[0].bytes, imageBytes);
});

test('denies non-managers, cross-organization uploads and invalid image data', async () => {
  const { service, calls } = fixture();
  const request = data => service({ auth: { uid: 'hr' }, data: { action: 'upload', organizationId: 'org-1', ...data } });
  await assert.rejects(service({
    auth: { uid: 'staff' },
    data: { action: 'upload', organizationId: 'org-1', contentType: 'image/png', base64: imageBytes.toString('base64') }
  }), { code: 'permission-denied' });
  const { service: otherOrgService } = fixture({ profileOverrides: { organization_id: 'org-2' } });
  await assert.rejects(otherOrgService({
    auth: { uid: 'hr' },
    data: { action: 'upload', organizationId: 'org-1', contentType: 'image/png', base64: imageBytes.toString('base64') }
  }), { code: 'permission-denied' });
  await assert.rejects(request({ user_type: 'hr', contentType: 'image/png', base64: Buffer.from('not an image').toString('base64') }), { code: 'invalid-argument' });
  await assert.rejects(request({ user_type: 'hr', contentType: 'image/jpeg', base64: imageBytes.toString('base64') }), { code: 'invalid-argument' });
  await assert.rejects(request({
    user_type: 'hr',
    contentType: 'image/png',
    base64: Buffer.alloc(MAX_PHOTO_BYTES + 1).toString('base64')
  }), { code: 'invalid-argument' });
  assert.equal(calls.length, 0);
});

test('allows same-organization staff to download published photos, but not drafts or foreign paths', async () => {
  const { service, calls } = fixture();
  const result = await service({ auth: { uid: 'staff' }, data: { action: 'download', postId: 'birthday' } });
  assert.equal(result.base64, imageBytes.toString('base64'));
  assert.equal(result.contentType, 'image/png');
  assert.equal(calls[0].action, 'download');
  assert.equal(calls[0].maxBytes, MAX_PHOTO_BYTES);

  const { service: draftService } = fixture({ postOverrides: { status: 'draft' } });
  await assert.rejects(draftService({ auth: { uid: 'staff' }, data: { action: 'download', postId: 'birthday' } }), { code: 'permission-denied' });

  const { service: foreignService } = fixture({
    storedReference: { ...reference, path: `${PATH_PREFIX}${createHash('sha256').update('org-2').digest('hex')}/photo_${'cd'.repeat(16)}.png` }
  });
  await assert.rejects(foreignService({ auth: { uid: 'staff' }, data: { action: 'download', postId: 'birthday' } }), { code: 'not-found' });
});

test('allows only same-organization managers to delete Backblaze photos', async () => {
  const { service, calls } = fixture();
  assert.deepEqual(await service({
    auth: { uid: 'hr' },
    data: { action: 'delete', organizationId: 'org-1', reference }
  }), { ok: true });
  assert.equal(calls[0].action, 'delete');
  const { service: otherOrgService } = fixture({ profileOverrides: { organization_id: 'org-2' } });
  await assert.rejects(otherOrgService({
    auth: { uid: 'hr' },
    data: { action: 'delete', organizationId: 'org-1', reference }
  }), { code: 'permission-denied' });
});
