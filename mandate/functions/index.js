const { onCall, HttpsError } = require('firebase-functions/v2/https');
const { createHash } = require('node:crypto');
const { initializeApp, getApps } = require('firebase-admin/app');
const { getFirestore } = require('firebase-admin/firestore');

if (!getApps().length) initializeApp();

const MB = 1024 * 1024;
const DEFAULT_LIMIT = 20 * MB;
// Super Admin sets this in platform_settings/limits; callable requests cap out near 24 MB of file data.
async function maxDocumentBytes() {
  const value = (await getFirestore().collection('platform_settings').doc('limits').get()).data()?.mandate;
  return Number.isFinite(value) && value >= MB && value <= DEFAULT_LIMIT ? value : DEFAULT_LIMIT;
}
exports.mandateUploadLimit = onCall(async request => {
  if (!request.auth?.uid) throw new HttpsError('unauthenticated', 'Sign in first.');
  return { maxBytes: await maxDocumentBytes() };
});

const BACKBLAZE = Object.freeze({
  keyId: '0057cdc2e9d99b80000000004',
  applicationKey: 'K005GcRNWtoeN4E8Zw2uvIF269Gui4c',
  bucketId: '873c4dacd2bec9fda9090b18',
  bucketName: 'compliance-mandate',
  authorizeUrl: 'https://api.backblazeb2.com/b2api/v3/b2_authorize_account',
  prefix: 'mandates/'
});
let backblazeAccount;
async function getBackblazeAccount() {
  if (backblazeAccount?.expiresAt > Date.now()) return backblazeAccount.data;
  const authorization = Buffer.from(`${BACKBLAZE.keyId}:${BACKBLAZE.applicationKey}`).toString('base64');
  const accountResponse = await fetch(BACKBLAZE.authorizeUrl, { headers: { Authorization: `Basic ${authorization}` } });
  if (!accountResponse.ok) throw new HttpsError('internal', 'Unable to authorize private document storage.');
  const data = await accountResponse.json();
  backblazeAccount = { data, expiresAt: Date.now() + (20 * 60 * 60 * 1000) };
  return data;
}

exports.uploadMandateDocument = onCall(async request => {
  if (!request.auth?.uid) throw new HttpsError('unauthenticated', 'Sign in before uploading a mandate document.');
  const fileName = String(request.data?.fileName || '').trim();
  const contentType = String(request.data?.contentType || '').toLowerCase();
  const base64 = String(request.data?.dataBase64 || '');
  if (!fileName || !base64) throw new HttpsError('invalid-argument', 'Choose a mandate document to upload.');
  if (!['application/pdf', 'image/jpeg', 'image/png'].includes(contentType)) throw new HttpsError('invalid-argument', 'Only PDF, JPG, and PNG documents are allowed.');
  const bytes = Buffer.from(base64, 'base64');
  const limit = await maxDocumentBytes();
  if (!bytes.length || bytes.length > limit) throw new HttpsError('invalid-argument', 'The document must be ' + +(limit / MB).toFixed(1) + ' MB or smaller.');

  const account = await getBackblazeAccount();
  const apiUrl = account.apiInfo?.storageApi?.apiUrl || account.apiUrl;
  const uploadUrlResponse = await fetch(`${apiUrl}/b2api/v3/b2_get_upload_url`, {
    method: 'POST',
    headers: { Authorization: account.authorizationToken, 'Content-Type': 'application/json' },
    body: JSON.stringify({ bucketId: BACKBLAZE.bucketId })
  });
  if (!uploadUrlResponse.ok) throw new HttpsError('internal', 'Unable to prepare private document storage.');
  const upload = await uploadUrlResponse.json();
  const safeName = fileName.replace(/[^a-zA-Z0-9._-]/g, '_');
  const storageName = `${BACKBLAZE.prefix}${Date.now()}-${Math.random().toString(36).slice(2, 10)}-${safeName}`;
  const uploadResponse = await fetch(upload.uploadUrl, {
    method: 'POST',
    headers: {
      Authorization: upload.authorizationToken,
      'X-Bz-File-Name': encodeURIComponent(storageName),
      'Content-Type': contentType,
      'Content-Length': String(bytes.length),
      'X-Bz-Content-Sha1': createHash('sha1').update(bytes).digest('hex')
    },
    body: bytes
  });
  if (!uploadResponse.ok) throw new HttpsError('internal', 'Private document upload failed.');
  const stored = await uploadResponse.json();
  return { ok: true, fileId: stored.fileId, fileName: stored.fileName, contentType, size: bytes.length };
});

exports.previewMandateDocument = onCall(async request => {
  if (!request.auth?.uid) throw new HttpsError('unauthenticated', 'Sign in before viewing a mandate document.');
  const fileId = String(request.data?.fileId || '').trim();
  if (!fileId) throw new HttpsError('invalid-argument', 'Document reference is missing.');
  const account = await getBackblazeAccount();
  const apiUrl = account.apiInfo?.storageApi?.apiUrl || account.apiUrl;
  const downloadResponse = await fetch(`${apiUrl}/b2api/v3/b2_download_file_by_id`, {
    method: 'POST', headers: { Authorization: account.authorizationToken, 'Content-Type': 'application/json' }, body: JSON.stringify({ fileId })
  });
  if (!downloadResponse.ok) throw new HttpsError('not-found', 'The uploaded document could not be found.');
  const bytes = Buffer.from(await downloadResponse.arrayBuffer());
  if (bytes.length > DEFAULT_LIMIT) throw new HttpsError('failed-precondition', 'This document is too large to preview.');
  const contentType = downloadResponse.headers.get('content-type') || 'application/octet-stream';
  return { ok: true, contentType, dataBase64: bytes.toString('base64') };
});

exports.getMandateDocumentPreviewUrl = onCall(async request => {
  if (!request.auth?.uid) throw new HttpsError('unauthenticated', 'Sign in before viewing a mandate document.');
  const fileName = String(request.data?.fileName || '').trim();
  if (!fileName.startsWith(BACKBLAZE.prefix) || fileName.includes('..')) {
    throw new HttpsError('invalid-argument', 'The mandate document reference is invalid.');
  }

  const account = await getBackblazeAccount();
  const apiUrl = account.apiInfo?.storageApi?.apiUrl || account.apiUrl;
  const authorizationResponse = await fetch(`${apiUrl}/b2api/v3/b2_get_download_authorization`, {
    method: 'POST',
    headers: { Authorization: account.authorizationToken, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      bucketId: BACKBLAZE.bucketId,
      fileNamePrefix: fileName,
      validDurationInSeconds: 300
    })
  });
  if (!authorizationResponse.ok) throw new HttpsError('internal', 'Unable to prepare private document preview.');
  const authorization = await authorizationResponse.json();
  const downloadUrl = account.apiInfo?.storageApi?.downloadUrl || account.downloadUrl;
  const bucketName = account.allowed?.bucketName || BACKBLAZE.bucketName;
  if (!downloadUrl || !bucketName || !authorization.authorizationToken) {
    throw new HttpsError('internal', 'Private document preview details are unavailable.');
  }

  const encodedFileName = fileName.split('/').map(encodeURIComponent).join('/');
  const url = `${downloadUrl}/file/${encodeURIComponent(bucketName)}/${encodedFileName}?Authorization=${encodeURIComponent(authorization.authorizationToken)}`;
  return { ok: true, url };
});
