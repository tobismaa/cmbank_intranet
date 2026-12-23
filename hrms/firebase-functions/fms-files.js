const { onCall, HttpsError } = require('firebase-functions/v2/https');
const { defineSecret } = require('firebase-functions/params');
const { getFirestore } = require('firebase-admin/firestore');
const { getAuth } = require('firebase-admin/auth');
const { createFmsService } = require('./fms-service');
const { createBackblazeStore } = require('./fms-backblaze');
const backblazeConfig = defineSecret('FMS_BACKBLAZE_CONFIG');
const fileStore = createBackblazeStore({ config: () => JSON.parse(backblazeConfig.value()), HttpsError });
exports.fmsFiles = onCall({ secrets:[backblazeConfig], timeoutSeconds:120, memory:'512MiB', concurrency:10, maxInstances:10 }, request => {
  if (!['upload','download'].includes(request.data?.action)) throw new HttpsError('invalid-argument', 'Use the department service for this action.');
  return createFmsService({ db:getFirestore(), auth:getAuth(), fileStore, HttpsError })(request);
});
