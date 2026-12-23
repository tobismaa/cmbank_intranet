'use strict';
const { createHash, randomBytes } = require('node:crypto');

const MAX_PHOTO_BYTES = 5 * 1024 * 1024;
const PATH_PREFIX = 'staff-communications/';
const MANAGER_ROLES = ['hr', 'admin', 'super_admin'];
const CONTENT_TYPES = new Map([
  ['image/jpeg', 'jpg'],
  ['image/png', 'png'],
  ['image/webp', 'webp']
]);

function createStaffCommunicationsPhotoService({ db, auth, fileStore, HttpsError, randomBytesImpl = randomBytes }) {
  const fail = (code, message) => { throw new HttpsError(code, message); };

  function organizationId(value) {
    if (!['string', 'number'].includes(typeof value) ||
      (typeof value === 'number' && !Number.isFinite(value)) ||
      !String(value).trim() || String(value).length > 128) {
      fail('invalid-argument', 'Invalid staff organization.');
    }
    return String(value);
  }

  function postId(value) {
    if (typeof value !== 'string' || !/^[a-zA-Z0-9_-]{1,128}$/.test(value)) {
      fail('invalid-argument', 'Invalid communication post.');
    }
    return value;
  }

  function organizationPrefix(value) {
    const hash = createHash('sha256').update(value).digest('hex');
    return `${PATH_PREFIX}${hash}/`;
  }

  function isOrganizationReference(reference, organization) {
    return reference?.provider === 'backblaze' &&
      typeof reference.fileId === 'string' &&
      typeof reference.bucketId === 'string' &&
      isValidStaffCommunicationsPhotoPath(reference.path) &&
      reference.path.startsWith(organizationPrefix(organization));
  }

  async function profileFor(request) {
    if (!request.auth?.uid) fail('unauthenticated', 'Sign in is required.');
    const user = await auth.getUser(request.auth.uid);
    if (user.disabled) fail('permission-denied', 'Your account is inactive.');
    const snapshot = await db.collection('user_profiles').doc(user.uid).get();
    if (!snapshot.exists) fail('permission-denied', 'Your staff profile is not available.');
    return snapshot.data();
  }

  function requireOrganization(profile, organization) {
    if (String(profile.organization_id ?? '') !== organization) {
      fail('permission-denied', 'This photo belongs to another staff organization.');
    }
  }

  function requireManager(profile) {
    if (!MANAGER_ROLES.includes(String(profile.user_type || '').toLowerCase())) {
      fail('permission-denied', 'HR or Admin access is required to manage communication photos.');
    }
  }

  function hasImageSignature(bytes, contentType) {
    if (contentType === 'image/jpeg') return bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
    if (contentType === 'image/png') return bytes.length >= 8 && bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
    return bytes.length >= 12 &&
      bytes.toString('ascii', 0, 4) === 'RIFF' &&
      bytes.toString('ascii', 8, 12) === 'WEBP';
  }

  async function upload(data, request) {
    const organization = organizationId(data.organizationId);
    const profile = await profileFor(request);
    requireOrganization(profile, organization);
    requireManager(profile);

    const contentType = data.contentType;
    const extension = CONTENT_TYPES.get(contentType);
    if (!extension) fail('invalid-argument', 'Choose a JPG, PNG, or WebP image.');
    const base64 = data.base64;
    const maxBase64Length = Math.ceil(MAX_PHOTO_BYTES / 3) * 4;
    if (typeof base64 !== 'string' || base64.length > maxBase64Length ||
      base64.length % 4 !== 0 || !/^[A-Za-z0-9+/]*={0,2}$/.test(base64)) {
      fail('invalid-argument', 'The photo must be 5 MB or smaller.');
    }
    const bytes = Buffer.from(base64, 'base64');
    if (!bytes.length || bytes.length > MAX_PHOTO_BYTES || bytes.toString('base64') !== base64) {
      fail('invalid-argument', 'The photo must be a valid image no larger than 5 MB.');
    }
    if (!hasImageSignature(bytes, contentType)) {
      fail('invalid-argument', 'The selected file does not match its image type.');
    }

    const path = `${organizationPrefix(organization)}photo_${randomBytesImpl(16).toString('hex')}.${extension}`;
    const reference = await fileStore.upload(path, bytes, contentType);
    return { reference, contentType };
  }

  async function download(data, request) {
    const id = postId(data.postId);
    const profile = await profileFor(request);
    const snapshot = await db.collection('staff_communications').doc(id).get();
    if (!snapshot.exists) fail('not-found', 'Birthday photo not found.');
    const post = snapshot.data();
    const organization = organizationId(post.organization_id);
    requireOrganization(profile, organization);
    if (!MANAGER_ROLES.includes(String(profile.user_type || '').toLowerCase()) && post.status !== 'published') {
      fail('permission-denied', 'This photo is not available.');
    }
    if (!['birthday', 'announcement'].includes(post.type) ||
      !isOrganizationReference(post.image_storage, organization)) {
      fail('not-found', 'This post does not have a Backblaze photo.');
    }
    const contentType = post.image_content_type;
    if (!CONTENT_TYPES.has(contentType)) fail('not-found', 'The photo type is unavailable.');
    const bytes = await fileStore.download(post.image_storage, MAX_PHOTO_BYTES);
    return { base64: bytes.toString('base64'), contentType };
  }

  async function remove(data, request) {
    const organization = organizationId(data.organizationId);
    const profile = await profileFor(request);
    requireOrganization(profile, organization);
    requireManager(profile);
    if (!isOrganizationReference(data.reference, organization)) {
      fail('not-found', 'The Backblaze photo reference is invalid.');
    }
    await fileStore.remove(data.reference);
    return { ok: true };
  }

  return async request => {
    const data = request.data || {};
    if (data.action === 'upload') return upload(data, request);
    if (data.action === 'download') return download(data, request);
    if (data.action === 'delete') return remove(data, request);
    fail('invalid-argument', 'Unknown staff communications photo action.');
  };
}

function isValidStaffCommunicationsPhotoPath(value) {
  return typeof value === 'string' &&
    /^staff-communications\/[a-f0-9]{64}\/photo_[a-f0-9]{32}\.(jpg|png|webp)$/.test(value);
}

module.exports = {
  createStaffCommunicationsPhotoService,
  isValidStaffCommunicationsPhotoPath,
  MAX_PHOTO_BYTES,
  PATH_PREFIX
};
