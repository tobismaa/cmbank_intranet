const { onCall, HttpsError } = require('firebase-functions/v2/https');
const { getFirestore } = require('firebase-admin/firestore');
const { getAuth } = require('firebase-admin/auth');
const { createFmsService } = require('./fms-service');
exports.fmsApi = onCall({ timeoutSeconds: 120, memory: '512MiB', concurrency: 10, maxInstances: 10 }, request => {
  if (['upload', 'download'].includes(request.data?.action)) throw new HttpsError('failed-precondition', 'Refresh File Management to use the file transfer service.');
  return Promise.resolve(createFmsService({ db:getFirestore(), auth:getAuth(), HttpsError })(request)).catch(error => { if (!(error instanceof HttpsError)) console.error('fmsApi failed', request.data?.action, error); throw error; });
});
