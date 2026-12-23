'use strict';
const { onCall, HttpsError } = require('firebase-functions/v2/https');
const { defineSecret } = require('firebase-functions/params');
const { getFirestore } = require('firebase-admin/firestore');
const { getAuth } = require('firebase-admin/auth');
const { createBackblazeStore } = require('./fms-backblaze');
const {
  createStaffCommunicationsPhotoService,
  isValidStaffCommunicationsPhotoPath,
  PATH_PREFIX
} = require('./staff-communications-photo-service');

const backblazeConfig = defineSecret('STAFF_COMMUNICATIONS_BACKBLAZE_CONFIG');
const fileStore = createBackblazeStore({
  config: () => JSON.parse(backblazeConfig.value()),
  HttpsError,
  pathPrefix: PATH_PREFIX,
  validatePath: isValidStaffCommunicationsPhotoPath
});
const service = createStaffCommunicationsPhotoService({
  db: getFirestore(),
  auth: getAuth(),
  fileStore,
  HttpsError
});

exports.staffCommunicationsPhotos = onCall({
  secrets: [backblazeConfig],
  timeoutSeconds: 120,
  memory: '512MiB',
  concurrency: 10,
  maxInstances: 10
}, request => service(request));
