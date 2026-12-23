(() => {
  'use strict';
  if (!window.firebase || !window.HRHUB_FIREBASE_CONFIG) return;

  const app = firebase.apps.length ? firebase.app() : firebase.initializeApp(window.HRHUB_FIREBASE_CONFIG);
  if (typeof app.functions !== 'function') return;

  const call = app.functions('us-central1').httpsCallable('staffCommunicationsPhotos', { timeout: 120000 });

  function fileToBase64(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        if (typeof reader.result !== 'string') {
          reject(new Error('Unable to read the selected photo.'));
          return;
        }
        const separator = reader.result.indexOf(',');
        if (separator < 0) {
          reject(new Error('Unable to prepare the selected photo.'));
          return;
        }
        resolve(reader.result.slice(separator + 1));
      };
      reader.onerror = () => reject(new Error('Unable to read the selected photo.'));
      reader.readAsDataURL(file);
    });
  }

  async function invoke(data) {
    const result = await call(data);
    if (!result || !result.data) throw new Error('The photo service returned an empty response.');
    return result.data;
  }

  window.StaffCommunicationsPhotos = Object.freeze({
    async upload(file, organizationId) {
      return invoke({
        action: 'upload',
        organizationId,
        contentType: file.type,
        base64: await fileToBase64(file)
      });
    },
    download(postId) {
      return invoke({ action: 'download', postId });
    },
    remove(organizationId, reference) {
      return invoke({ action: 'delete', organizationId, reference });
    }
  });
})();
