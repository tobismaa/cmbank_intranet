'use strict';
const { createHash } = require('node:crypto');

function createBackblazeStore({
  config,
  HttpsError,
  fetchImpl = fetch,
  now = Date.now,
  pathPrefix = 'fms/',
  validatePath = value => /^fms\/[a-zA-Z0-9_-]+\/f_[a-zA-Z0-9_-]+$/.test(value)
}) {
  let cached, pending;
  const fail = (code, message) => { throw new HttpsError(code, message); };
  async function request(url, options = {}) {
    let response;
    try { response = await fetchImpl(url, { ...options, signal: AbortSignal.timeout(45000) }); }
    catch { fail('unavailable', 'Backblaze is temporarily unavailable. Please try again.'); }
    if (!response.ok) {
      if (response.status === 401) cached = null;
      fail(response.status === 404 ? 'not-found' : 'unavailable', 'Unable to access the Backblaze file. Please try again or contact Support.');
    }
    return response;
  }
  const post = async (url, token, data) => (await request(url, { method:'POST', headers:{ Authorization:token, 'Content-Type':'application/json' }, body:JSON.stringify(data) })).json();
  async function account() {
    if (cached?.expiresAt > now()) return cached;
    if (pending) return pending;
    pending = (async () => {
      const settings = config();
      if (!settings?.keyId || !settings.applicationKey || !settings.bucketId) fail('failed-precondition', 'Backblaze storage has not been configured.');
      const result = await (await request('https://api.backblazeb2.com/b2api/v4/b2_authorize_account', { headers:{ Authorization:'Basic ' + Buffer.from(settings.keyId + ':' + settings.applicationKey).toString('base64') } })).json();
      const api = result.apiInfo?.storageApi;
      if (!api?.apiUrl || !api.downloadUrl) fail('failed-precondition', 'Invalid Backblaze storage configuration.');
      const allowed = api.allowed;
      if (!['listBuckets','readFiles','writeFiles','deleteFiles'].every(cap => allowed?.capabilities?.includes(cap)) || (allowed.namePrefix && !pathPrefix.startsWith(allowed.namePrefix))) fail('failed-precondition', 'The Backblaze key does not have the required file access or name prefix.');
      const listed = await post(api.apiUrl + '/b2api/v4/b2_list_buckets', result.authorizationToken, { accountId:result.accountId, bucketId:settings.bucketId });
      if (!listed.buckets?.some(bucket => bucket.bucketId === settings.bucketId && bucket.bucketType === 'allPrivate')) fail('failed-precondition', 'Backblaze storage requires a private bucket.');
      cached = { ...api, token:result.authorizationToken, bucketId:settings.bucketId, expiresAt:now() + 5 * 60 * 1000 };
      return cached;
    })();
    try { return await pending; } finally { pending = null; }
  }
  function path(value) {
    if (typeof value !== 'string' || !value.startsWith(pathPrefix) || !validatePath(value)) fail('invalid-argument', 'Invalid Backblaze file path.');
    return value;
  }
  function object(value) {
    if (value?.provider !== 'backblaze' || !value.fileId || typeof value.fileId !== 'string') fail('failed-precondition', 'This file does not have a Backblaze reference.');
    path(value.path);
    return value;
  }
  return {
    async upload(filePath, bytes, contentType = 'application/octet-stream') {
      path(filePath);
      const auth = await account();
      const upload = await post(auth.apiUrl + '/b2api/v4/b2_get_upload_url', auth.token, { bucketId:auth.bucketId });
      const stored = await (await request(upload.uploadUrl, { method:'POST', headers:{ Authorization:upload.authorizationToken, 'X-Bz-File-Name':encodeURIComponent(filePath), 'Content-Type':contentType, 'Content-Length':String(bytes.length), 'X-Bz-Content-Sha1':createHash('sha1').update(bytes).digest('hex') }, body:bytes })).json();
      if (!stored.fileId || stored.fileName !== filePath || stored.bucketId !== auth.bucketId) fail('internal', 'Backblaze returned an unexpected file reference.');
      return { provider:'backblaze', fileId:stored.fileId, path:filePath, bucketId:auth.bucketId };
    },
    async download(reference, maxBytes) {
      const file = object(reference), auth = await account();
      if (file.bucketId !== auth.bucketId) fail('not-found', 'This file belongs to a different storage bucket.');
      const response = await request(auth.downloadUrl + '/b2api/v4/b2_download_file_by_id?fileId=' + encodeURIComponent(file.fileId), { headers:{ Authorization:auth.token } });
      if (response.headers.get('x-bz-file-id') !== file.fileId || decodeURIComponent(response.headers.get('x-bz-file-name') || '') !== file.path) { await response.body?.cancel(); fail('not-found', 'The Backblaze file reference does not match this department.'); }
      const chunks = []; let length = 0;
      for await (const chunk of response.body) {
        length += chunk.length;
        if (length > maxBytes) fail('failed-precondition', 'File exceeds the download limit.');
        chunks.push(Buffer.from(chunk));
      }
      return Buffer.concat(chunks);
    },
    async remove(reference) {
      const file = object(reference), auth = await account();
      if (file.bucketId !== auth.bucketId) fail('not-found', 'This file belongs to a different storage bucket.');
      await post(auth.apiUrl + '/b2api/v4/b2_delete_file_version', auth.token, { fileId:file.fileId, fileName:file.path });
    }
  };
}
module.exports = { createBackblazeStore };
