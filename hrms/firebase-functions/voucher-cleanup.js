const { onCall, HttpsError } = require('firebase-functions/v2/https');
const { getFirestore, FieldValue } = require('firebase-admin/firestore');
const { getAuth } = require('firebase-admin/auth');

// Configuration and identities are preserved: app_access, voucher_departments,
// gl_codes, staff, login_accounts and user_profiles are deliberately excluded.
const COLLECTIONS = ['vouchers', 'schedules', 'voucher_counters'];
const CONFIRMATION = 'DELETE E-VOUCHER DATA';

exports.voucherCleanup = onCall({ timeoutSeconds: 540 }, async request => {
  if (!request.auth) throw new HttpsError('unauthenticated', 'Sign in required.');
  const identity = await getAuth().getUser(request.auth.uid);
  if (identity.disabled || !(identity.customClaims?.user_type === 'super_admin'
    || identity.email?.toLowerCase() === 'naniadezz@gmail.com')) {
    throw new HttpsError('permission-denied', 'Only Super Admin can clean up E-Voucher data.');
  }
  const db = getFirestore();
  if (request.data?.action === 'counts') {
    const counts = {};
    await Promise.all(COLLECTIONS.map(async name => {
      const snapshot = await db.collection(name).count().get();
      counts[name] = snapshot.data().count;
    }));
    return { counts };
  }
  if (request.data?.action === 'preview') {
    const selected = request.data?.collections;
    if (!Array.isArray(selected) || !selected.length || selected.length > COLLECTIONS.length
      || selected.some(name => !COLLECTIONS.includes(name)) || new Set(selected).size !== selected.length) {
      throw new HttpsError('invalid-argument', 'Select at least one valid data category to clean.');
    }
    const counts = {}, paths = [];
    for (const name of selected) {
      const snapshot = await db.collection(name).select().get();
      counts[name] = snapshot.size;
      snapshot.docs.forEach(doc => paths.push(doc.ref.path));
    }
    const job = db.collection('voucher_cleanup_jobs').doc();
    const writer = db.bulkWriter();
    let chunks = 0;
    for (let offset = 0; offset < paths.length; offset += 100) {
      writer.set(job.collection('chunks').doc(String(chunks++)), { paths: paths.slice(offset, offset + 100) });
    }
    await writer.close();
    await job.set({ owner: request.auth.uid, collections: selected, counts, total: paths.length, chunks,
      next: 0, deleted: 0, status: 'preview', createdAt: Date.now() });
    return { jobId: job.id, collections: selected, counts, total: paths.length };
  }
  if (request.data?.action !== 'delete' || request.data?.confirmation !== CONFIRMATION) {
    throw new HttpsError('invalid-argument', `Type ${CONFIRMATION} to confirm.`);
  }
  const id = request.data?.jobId;
  if (typeof id !== 'string' || !/^[A-Za-z0-9]+$/.test(id)) throw new HttpsError('invalid-argument', 'Preview the cleanup first.');
  const job = db.collection('voucher_cleanup_jobs').doc(id);
  const processChunk = () => db.runTransaction(async tx => {
    const snapshot = await tx.get(job), data = snapshot.data();
    if (!data || data.owner !== request.auth.uid) throw new HttpsError('permission-denied', 'This cleanup preview does not belong to you.');
    if (data.status === 'preview' && Date.now() - data.createdAt > 30 * 60 * 1000) throw new HttpsError('failed-precondition', 'Preview expired. Load a fresh preview.');
    if (!Array.isArray(data.collections) || !data.collections.length || data.collections.some(name => !COLLECTIONS.includes(name))) {
      throw new HttpsError('failed-precondition', 'Select data categories and load a fresh preview.');
    }
    if (data.next >= data.chunks) return { done: true, deleted: data.deleted, total: data.total };
    const chunkRef = job.collection('chunks').doc(String(data.next));
    const chunk = await tx.get(chunkRef);
    const paths = chunk.data()?.paths;
    if (!paths?.length || paths.some(path => (!COLLECTIONS.includes(path.split('/')[0]) || !data.collections.includes(path.split('/')[0])) || path.split('/').length !== 2)) throw new HttpsError('internal', 'Invalid cleanup manifest.');
    const records = await tx.getAll(...paths.map(path => db.doc(path)));
    let deleted = data.deleted;
    records.forEach(record => { if (record.exists) { tx.delete(record.ref); deleted++; } });
    const done = data.next + 1 >= data.chunks;
    tx.update(job, { next: data.next + 1, deleted, status: done ? 'complete' : 'running', updatedAt: FieldValue.serverTimestamp() });
    tx.delete(chunkRef);
    return { done, deleted, total: data.total };
  });
  const deadline = Date.now() + 480000;
  let result;
  do { result = await processChunk(); } while (!result.done && Date.now() < deadline);
  return result;
});
