const { onCall, HttpsError } = require('firebase-functions/v2/https');
const { defineSecret } = require('firebase-functions/params');
const { getFirestore } = require('firebase-admin/firestore');
const { randomBytes } = require('node:crypto');
const { createBackblazeStore } = require('./fms-backblaze');

const backblazeConfig = defineSecret('FMS_BACKBLAZE_CONFIG');
const MAX_BYTES = 10 * 1024 * 1024;
const PREFIX = 'fms/assetdocs/';
const KINDS = ['invoice', 'receipt', 'photo', 'other'];
const TYPES = { 'application/pdf': 'pdf', 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' };

// Documents live under the existing FMS Backblaze prefix so the current private-bucket key can store them.
function createAssetDocsHandler({ db, fileStore }) {
  async function requireAssetsAccess(request) {
    if (!request.auth) throw new HttpsError('unauthenticated', 'Sign in required.');
    const email = String(request.auth.token?.email || '').trim().toLowerCase();
    if (email === 'naniadezz@gmail.com') return;
    const snapshot = await db.collection('app_access').where('email', '==', email).limit(2).get();
    const access = snapshot.docs[0]?.data();
    if (!access || access.status !== 'active' || !access.apps?.includes('assets')) throw new HttpsError('permission-denied', 'Asset Manager access is required.');
  }
  const cleanName = value => String(value || 'document').replace(/[^\w.\- ]+/g, '').trim().slice(0, 120) || 'document';
  return async request => {
    await requireAssetsAccess(request);
    const data = request.data || {};
    if (data.action === 'upload') {
      const mime = String(data.mimeType || '').toLowerCase();
      if (!TYPES[mime]) throw new HttpsError('invalid-argument', 'Upload a PDF, PNG, JPG or WebP document.');
      if (!KINDS.includes(data.kind)) throw new HttpsError('invalid-argument', 'Choose a valid document type.');
      if (typeof data.base64 !== 'string' || !/^[A-Za-z0-9+/]+={0,2}$/.test(data.base64)) throw new HttpsError('invalid-argument', 'The file could not be read.');
      const bytes = Buffer.from(data.base64, 'base64');
      if (!bytes.length) throw new HttpsError('invalid-argument', 'The file is empty.');
      if (bytes.length > MAX_BYTES) throw new HttpsError('invalid-argument', 'Each document can be at most 10 MB.');
      const path = PREFIX + 'f_' + randomBytes(12).toString('hex');
      const stored = await fileStore.upload(path, bytes);
      return { fileId: stored.fileId, path: stored.path, bucketId: stored.bucketId, provider: 'backblaze', name: cleanName(data.name), mimeType: mime, size: bytes.length, kind: data.kind };
    }
    if (data.action === 'download') {
      if (typeof data.path !== 'string' || !data.path.startsWith(PREFIX)) throw new HttpsError('invalid-argument', 'Invalid document.');
      const bytes = await fileStore.download({ provider: 'backblaze', fileId: data.fileId, path: data.path, bucketId: data.bucketId }, MAX_BYTES);
      return { base64: bytes.toString('base64') };
    }
    throw new HttpsError('invalid-argument', 'Unknown action.');
  };
}

const fileStore = createBackblazeStore({ config: () => JSON.parse(backblazeConfig.value()), HttpsError });
exports.createAssetDocsHandler = createAssetDocsHandler;
exports.assetDocs = onCall({ secrets: [backblazeConfig], timeoutSeconds: 120, memory: '512MiB', concurrency: 10, maxInstances: 10 }, request => createAssetDocsHandler({ db: getFirestore(), fileStore })(request));