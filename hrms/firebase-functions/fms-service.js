'use strict';
const { randomBytes, createHash, scrypt: scryptCallback, timingSafeEqual } = require('node:crypto');
const { promisify } = require('node:util');
const scrypt = promisify(scryptCallback);
const MB = 1024 * 1024;
const MAX_FILE_BYTES = 10 * MB;
// Uploads travel as base64 inside a callable request (32 MB cap), so 20 MB is the highest safe limit.
const LIMIT_CAP_BYTES = 20 * MB;
const SESSION_MS = 2 * 60 * 60 * 1000;
const GB = 1024 ** 3;
const TOTAL_BYTES = 50 * GB;
const MAX_APP_BYTES = 10240 * GB;
const STORAGE_APPS = [['fms', 'File Management'], ['voucher', 'E-Voucher'], ['hr', 'HR'], ['assets', 'Asset Manager'], ['mandate', 'Mandate']];
const DEFAULT_QUOTA_BYTES = 2 * GB;
const UPLOAD_HOLD_MS = 15 * 60 * 1000;
const quotaOf = row => Number.isFinite(row?.quotaBytes) ? row.quotaBytes : DEFAULT_QUOTA_BYTES;
const formatBytes = value => value >= GB ? (value / GB).toFixed(2) + ' GB' : (value / 1048576).toFixed(1) + ' MB';
const hash = value => createHash('sha256').update(value).digest('hex');

// All FMS data is server-only. The browser receives only safe display fields.
function createFmsService({ db, auth, fileStore, HttpsError, now = Date.now }) {
  const fail = (code, message) => { throw new HttpsError(code, message); };
  function id(value) {
    if (typeof value !== 'string' || !/^[a-zA-Z0-9_-]{1,128}$/.test(value)) fail('invalid-argument', 'Invalid record reference.');
    return value;
  }
  function name(value, max = 160) {
    if (typeof value !== 'string' || !value.trim() || value.trim().length > max || /[\x00-\x1f/\\]/.test(value)) fail('invalid-argument', `Enter a name up to ${max} characters without slashes.`);
    return value.trim();
  }
  function password(value) {
    if (typeof value !== 'string' || value.length < 8 || value.length > 128) fail('invalid-argument', 'Use a password between 8 and 128 characters.');
    return value;
  }
  async function scryptMatches(value, row) {
    const computed = await scrypt(value, row.salt, 64), stored = Buffer.from(row.passwordHash, 'hex');
    return computed.length === stored.length && timingSafeEqual(computed, stored);
  }
  const departments = () => db.collection('fms_departments');
  const publicDepartment = doc => ({ id: doc.id, name: doc.data().name, active: doc.data().active, updatedAt: doc.data().updatedAt, quotaBytes: quotaOf(doc.data()) });
  // Trashed files still occupy storage, and in-flight uploads hold their space briefly.
  async function usedBytes(ref, get = target => target.get()) {
    const [files, pending] = await Promise.all([get(ref.collection('entries').where('type', '==', 'file')), get(ref.collection('entries').where('type', '==', 'uploading'))]);
    const cutoff = new Date(now() - UPLOAD_HOLD_MS).toISOString();
    return files.docs.reduce((sum, doc) => sum + (doc.data().size || 0), 0) + pending.docs.reduce((sum, doc) => sum + (doc.data().createdAt > cutoff ? doc.data().size || 0 : 0), 0);
  }
  async function identity(request, support = false) {
    const superOnly = support === 'super';
    if (!request.auth?.uid) fail('unauthenticated', 'Sign in to use File Management.');
    const user = await auth.getUser(request.auth.uid);
    if (user.disabled) fail('permission-denied', 'Your account is inactive.');
    // Read signed, server-managed claims; never accept a role from the browser.
    if (support) {
      if (superOnly) {
        // Same Super Admin rule as Support assignment: the platform owner or a super_admin profile.
        const profile = (await db.collection('user_profiles').doc(user.uid).get()).data();
        const owner = String(user.email || '').trim().toLowerCase() === 'naniadezz@gmail.com';
        if (!owner && user.customClaims?.user_type !== 'super_admin' && String(profile?.user_type || '').trim().toLowerCase() !== 'super_admin') fail('permission-denied', 'Super Admin access is required.');
      } else if (!['support', 'admin', 'super_admin'].includes(user.customClaims?.user_type)) fail('permission-denied', 'Support access is required.');
    } else {
      const snapshot = await db.collection('app_access').where('email', '==', user.email).get();
      if (snapshot.size !== 1) fail('permission-denied', 'Ask Support to assign File Management access.');
      const access = snapshot.docs[0].data();
      if (access.status !== 'active' || !access.apps?.includes('fms') || !['staff', 'manager'].includes(access.roles?.fms)) fail('permission-denied', 'File Management access is not active.');
      return Object.assign(Object.create(user), { fmsRole: access.roles.fms });
    }
    return user;
  }
  const isPasswordManager = (user, row) => !!row?.passwordManagerEmail && String(user.email || '').trim().toLowerCase() === String(row.passwordManagerEmail).trim().toLowerCase();
  async function session(data, user) {
    const departmentId = id(data.departmentId);
    if (typeof data.token !== 'string' || !/^[a-f0-9]{64}$/.test(data.token)) fail('permission-denied', 'Unlock the department first.');
    const ref = db.collection('fms_sessions').doc(hash(data.token));
    const [grant, department] = await Promise.all([ref.get(), departments().doc(departmentId).get()]);
    const access = grant.data();
    if (!access || access.uid !== user.uid || access.departmentId !== departmentId || access.expiresAt <= now() || !department.exists || !department.data().active || access.version !== department.data().version) fail('permission-denied', 'Department access expired or changed. Enter its password again.');
    return { ref: departments().doc(departmentId), grant: ref };
  }
  // The Super Admin sets each app's share of storage; File Management's share is the pool Support divides between departments.
  async function storageSettings(get = target => target.get()) {
    const snap = await get(db.collection('platform_settings').doc('storage')), saved = snap.data()?.apps || {};
    return Object.fromEntries(STORAGE_APPS.map(([key]) => [key, Number.isFinite(saved[key]) ? saved[key] : key === 'fms' ? TOTAL_BYTES : 0]));
  }
  async function uploadLimits() {
    const saved = (await db.collection('platform_settings').doc('limits').get()).data() || {};
    const pick = value => Number.isFinite(value) && value >= MB && value <= LIMIT_CAP_BYTES ? value : null;
    return { fms: pick(saved.fms) ?? MAX_FILE_BYTES, mandate: pick(saved.mandate) ?? LIMIT_CAP_BYTES };
  }
  async function parent(ref, parentId, get = target => target.get(), forbiddenId = null) {
    if (parentId === null || parentId === undefined) return null;
    const seen = new Set(); let next = id(parentId);
    while (next) {
      if (next === forbiddenId || seen.has(next)) fail('invalid-argument', 'A folder cannot be moved into itself or its subfolders.');
      if (seen.size >= 100) fail('failed-precondition', 'Folder nesting limit reached.');
      seen.add(next);
      const snap = await get(ref.collection('entries').doc(id(next)));
      if (!snap.exists || snap.data().type !== 'folder' || snap.data().trashed) fail('not-found', 'Folder is unavailable or in the recycle bin.');
      next = snap.data().parentId;
    }
    return parentId;
  }
  return async request => {
    const data = request.data || {};
    const support = ['storageGet', 'storageSave', 'limitsGet', 'limitsSave'].includes(data.action) ? 'super' : ['supportList', 'saveDepartment', 'fmsUsers'].includes(data.action);
    const user = await identity(request, support);
    if (data.action === 'storageGet') {
      const apps = await storageSettings();
      return { apps: STORAGE_APPS.map(([key, label]) => ({ key, label, bytes: apps[key] })), maxBytes: MAX_APP_BYTES, fmsAllocatedBytes: (await departments().get()).docs.reduce((sum, doc) => sum + quotaOf(doc.data()), 0), fmsUsedBytes: (await Promise.all((await departments().get()).docs.map(doc => usedBytes(departments().doc(doc.id))))).reduce((a, b) => a + b, 0) };
    }
    if (data.action === 'limitsGet') { const limits = await uploadLimits(); return { limits, minMb: 1, maxMb: LIMIT_CAP_BYTES / MB }; }
    if (data.action === 'limitsSave') {
      const next = {};
      for (const key of ['fms', 'mandate']) {
        if (data.limits?.[key] === undefined) continue;
        const mb = Number(data.limits[key]);
        if (!Number.isFinite(mb) || mb < 1 || mb > LIMIT_CAP_BYTES / MB) fail('invalid-argument', 'File size must be between 1 and ' + LIMIT_CAP_BYTES / MB + ' MB.');
        next[key] = Math.round(mb * MB);
      }
      await db.collection('platform_settings').doc('limits').set({ ...next, updatedAt: new Date(now()).toISOString(), updatedBy: user.uid }, { merge: true });
      return { ok: true };
    }
    if (data.action === 'storageSave') {
      const current = await storageSettings(), next = { ...current };
      for (const [key] of STORAGE_APPS) {
        if (data.apps?.[key] === undefined) continue;
        const gb = Number(data.apps[key]);
        if (!Number.isFinite(gb) || gb < 0 || gb > MAX_APP_BYTES / GB) fail('invalid-argument', 'Storage must be between 0 and ' + MAX_APP_BYTES / GB + ' GB.');
        next[key] = Math.round(gb * GB);
      }
      const allocated = (await departments().get()).docs.reduce((sum, doc) => sum + quotaOf(doc.data()), 0);
      if (next.fms < allocated) fail('failed-precondition', 'File Management has already allocated ' + formatBytes(allocated) + ' to departments. Reduce department allocations first.');
      await db.collection('platform_settings').doc('storage').set({ apps: next, updatedAt: new Date(now()).toISOString(), updatedBy: user.uid });
      return { ok: true };
    }
    if (data.action === 'supportList' || data.action === 'departments') {
      const snapshot = await departments().get();
      const allocatedBytes = snapshot.docs.reduce((sum, doc) => sum + quotaOf(doc.data()), 0);
      const rows = await Promise.all(snapshot.docs.filter(doc => support || doc.data().active).map(async doc => ({ ...publicDepartment(doc), ...(support ? { usedBytes: await usedBytes(departments().doc(doc.id)), passwordManagerEmail: doc.data().passwordManagerEmail || null } : {}) })));
      return { departments: rows.sort((a,b) => a.name.localeCompare(b.name)), totalBytes: (await storageSettings()).fms, allocatedBytes };
    }
    if (data.action === 'fmsUsers') {
      const snapshot = await db.collection('app_access').get();
      const users = snapshot.docs.map(doc => doc.data()).filter(row => row.status === 'active' && row.apps?.includes('fms') && row.email).map(row => ({ email: row.email, name: row.name || row.displayName || '' }));
      return { users: users.sort((a, b) => a.email.localeCompare(b.email)) };
    }
    if (data.action === 'saveDepartment') {
      const departmentName = name(data.name, 80);
      const departmentId = data.departmentId ? id(data.departmentId) : hash(departmentName.toLowerCase());
      if (typeof data.active !== 'boolean') fail('invalid-argument', 'Choose an active status.');
      const poolBytes = (await storageSettings()).fms;
      let quotaBytes;
      if (data.quotaGb !== undefined && data.quotaGb !== null && data.quotaGb !== '') {
        const gb = Number(data.quotaGb);
        if (!Number.isFinite(gb) || gb < 0.01 || gb > poolBytes / GB) fail('invalid-argument', 'Storage must be between 0.01 GB and ' + +(poolBytes / GB).toFixed(2) + ' GB.');
        quotaBytes = Math.round(gb * GB);
      }
      // Each department has at most one designated password manager; blank clears it.
      let passwordManagerEmail;
      if (data.passwordManagerEmail !== undefined) {
        const email = String(data.passwordManagerEmail || '').trim();
        if (!email) passwordManagerEmail = null;
        else {
          const match = await db.collection('app_access').where('email', '==', email).get();
          const row = match.size === 1 ? match.docs[0].data() : null;
          if (!row || row.status !== 'active' || !row.apps?.includes('fms')) fail('failed-precondition', 'That user does not have active File Management access. Assign it under User access first.');
          passwordManagerEmail = row.email;
        }
      }
      let credentials;
      if (!data.departmentId || data.password) {
        const salt = randomBytes(16).toString('hex');
        credentials = { salt, passwordHash: (await scrypt(password(data.password), salt, 64)).toString('hex'), version: randomBytes(16).toString('hex') };
      }
      const ref = departments().doc(departmentId);
      await db.runTransaction(async tx => {
        const [existing, all] = await Promise.all([tx.get(ref), tx.get(departments())]);
        const finalQuota = quotaBytes ?? (existing.exists ? quotaOf(existing.data()) : DEFAULT_QUOTA_BYTES);
        const others = all.docs.filter(doc => doc.id !== departmentId).reduce((sum, doc) => sum + quotaOf(doc.data()), 0);
        if (others + finalQuota > poolBytes) fail('failed-precondition', 'Only ' + formatBytes(Math.max(0, poolBytes - others)) + ' of the ' + formatBytes(poolBytes) + ' pool is unallocated.');
        if (quotaBytes !== undefined && existing.exists && await usedBytes(ref, target => tx.get(target)) > quotaBytes) fail('failed-precondition', 'This department already uses more than that. Choose a larger allocation.');
        if (data.departmentId && !existing.exists) fail('not-found', 'Department not found.');
        if (!data.departmentId && existing.exists) fail('already-exists', 'This department already exists.');
        if (existing.exists && existing.data().name !== departmentName) fail('invalid-argument', 'Department names cannot be changed.');
        tx.set(ref, { name: departmentName, active: data.active, quotaBytes: finalQuota, ...(credentials || {}), ...(passwordManagerEmail !== undefined ? { passwordManagerEmail } : {}), ...(!data.active ? { version: randomBytes(16).toString('hex') } : {}), updatedAt: new Date(now()).toISOString(), updatedBy: user.uid }, { merge: true });
      });
      return { id: departmentId };
    }
    if (data.action === 'unlock') {
      const departmentId = id(data.departmentId);
      if (typeof data.password !== 'string' || data.password.length > 128) fail('invalid-argument', 'Enter the department password.');
      const ref = departments().doc(departmentId);
      const attemptRef = db.collection('fms_attempts').doc(hash(user.uid + ':' + departmentId));
      // Increment before hashing, including concurrent requests, to limit guesses.
      await db.runTransaction(async tx => {
        const snap = await tx.get(attemptRef);
        const row = snap.data();
        const fresh = !row || now() >= row.until;
        if (!fresh && row.count >= 5) fail('resource-exhausted', 'Too many attempts. Try again in 15 minutes.');
        tx.set(attemptRef, { count: fresh ? 1 : row.count + 1, until: fresh ? now() + 15 * 60 * 1000 : row.until });
      });
      const doc = await ref.get();
      const row = doc.data();
      if (!row?.active) fail('permission-denied', 'Department is unavailable.');
      const computed = await scrypt(data.password, row.salt, 64);
      if (!timingSafeEqual(computed, Buffer.from(row.passwordHash, 'hex'))) fail('permission-denied', 'Incorrect department password.');
      const token = randomBytes(32).toString('hex');
      const expiresAt = now() + SESSION_MS;
      await db.collection('fms_sessions').doc(hash(token)).set({ uid: user.uid, departmentId, version: row.version, expiresAt });
      await attemptRef.delete();
      return { token, expiresAt, department: publicDepartment(doc), canChangePassword: isPasswordManager(user, row) };
    }
    const { ref, grant } = await session(data, user);
    if (data.action === 'lock') { await grant.delete(); return { ok: true }; }
    if (data.action === 'changePassword') {
      if (!isPasswordManager(user, (await ref.get()).data())) fail('permission-denied', 'Only this department\'s password manager can change its password. Ask Support to assign you.');
      if (typeof data.currentPassword !== 'string' || data.currentPassword.length > 128) fail('invalid-argument', 'Enter the current department password.');
      const newPassword = password(data.newPassword);
      if (newPassword === data.currentPassword) fail('invalid-argument', 'Choose a password different from the current one.');
      const attemptRef = db.collection('fms_attempts').doc(hash(user.uid + ':' + ref.id + ':change'));
      await db.runTransaction(async tx => {
        const snap = await tx.get(attemptRef), row = snap.data(), fresh = !row || now() >= row.until;
        if (!fresh && row.count >= 5) fail('resource-exhausted', 'Too many attempts. Try again in 15 minutes.');
        tx.set(attemptRef, { count: fresh ? 1 : row.count + 1, until: fresh ? now() + 15 * 60 * 1000 : row.until });
      });
      const doc = await ref.get(), row = doc.data();
      if (!(await scryptMatches(data.currentPassword, row))) fail('permission-denied', 'The current password is incorrect.');
      const salt = randomBytes(16).toString('hex'), version = randomBytes(16).toString('hex');
      const passwordHash = (await scrypt(newPassword, salt, 64)).toString('hex');
      await ref.set({ salt, passwordHash, version, updatedAt: new Date(now()).toISOString(), updatedBy: user.uid }, { merge: true });
      // The new version signs out everyone else; keep this user unlocked with a fresh token.
      const token = randomBytes(32).toString('hex'), expiresAt = now() + SESSION_MS;
      await db.collection('fms_sessions').doc(hash(token)).set({ uid: user.uid, departmentId: ref.id, version, expiresAt });
      await Promise.all([grant.delete(), attemptRef.delete()]);
      return { token, expiresAt };
    }
    if (data.action === 'stats') {
      const [files, folders] = await Promise.all([ref.collection('entries').where('type', '==', 'file').limit(5001).get(), ref.collection('entries').where('type', '==', 'folder').limit(5001).get()]);
      const live = files.docs.slice(0, 5000).map(doc => doc.data()).filter(row => !row.trashed);
      const [department, used] = await Promise.all([ref.get(), usedBytes(ref)]);
      return { maxFileBytes: (await uploadLimits()).fms, usedBytes: used, quotaBytes: quotaOf(department.data()), files: live.length, folders: folders.docs.slice(0, 5000).filter(doc => !doc.data().trashed).length, bytes: live.reduce((sum, row) => sum + (row.size || 0), 0), truncated: files.docs.length > 5000 || folders.docs.length > 5000 };
    }
    if (data.action === 'recent') {
      const snapshot = await ref.collection('entries').orderBy('createdAt', 'desc').limit(60).get();
      const files = snapshot.docs.filter(doc => doc.data().type === 'file' && !doc.data().trashed).sort((a, b) => String(b.data().createdAt).localeCompare(String(a.data().createdAt))).slice(0, 8);
      const cache = new Map();
      // Resolve each file's folder trail so the browser can open its folder; skip files in trashed folders.
      async function trail(parentId) {
        const result = []; let next = parentId;
        for (let depth = 0; next && depth < 20; depth++) {
          if (!cache.has(next)) cache.set(next, await ref.collection('entries').doc(next).get());
          const folder = cache.get(next); if (!folder.exists || folder.data().trashed) return null;
          result.unshift({ id: next, name: folder.data().name }); next = folder.data().parentId;
        }
        return result;
      }
      const entries = [];
      for (const doc of files) { const row = doc.data(), where = await trail(row.parentId); if (where) entries.push({ id: doc.id, name: row.name, size: row.size || 0, createdAt: row.createdAt, createdByName: row.createdByName, trail: where }); }
      return { entries };
    }
    if (data.action === 'list') {
      const parentId = await parent(ref, data.parentId);
      let query = data.trash === true ? ref.collection('entries').where('trashed', '==', true) : ref.collection('entries').where('parentId', '==', parentId);
      query = query.orderBy('__name__').limit(101);
      if (data.cursor) query = query.startAfter(id(data.cursor));
      const snapshot = await query.get();
      const docs = snapshot.docs.slice(0, 100);
      return { entries: docs.filter(doc => data.trash === true || !doc.data().trashed).map(doc => { const row = doc.data(); return { id: doc.id, name: row.name, type: row.type, size: row.size || 0, createdAt: row.createdAt, updatedAt: row.updatedAt || row.createdAt, createdByName: row.createdByName, trashed: !!row.trashed, trashedAt: row.trashedAt || null }; }), cursor: snapshot.docs.length > 100 ? docs.at(-1).id : null };
    }
    if (['createFolder', 'rename', 'move', 'trash', 'restore'].includes(data.action)) {
      const creating = data.action === 'createFolder';
      const entry = ref.collection('entries').doc(creating ? 'd_' + randomBytes(16).toString('hex') : id(data.entryId));
      await db.runTransaction(async tx => {
        // Serialize structural changes per department to prevent duplicate names
        // and concurrent moves creating a cycle. Existing entry IDs stay stable.
        await tx.get(ref);
        const doc = await tx.get(entry), row = doc.data();
        if (!creating && (!row || !['folder', 'file'].includes(row.type))) fail('not-found', 'Item not found.');
        if (!creating && data.action !== 'restore' && row.trashed) fail('failed-precondition', 'Restore this item first.');
        if (data.action === 'restore' && !row.trashed) fail('failed-precondition', 'This item is not in the recycle bin.');
        const targetParent = creating || data.action === 'move' ? data.parentId ?? null : row.parentId;
        await parent(ref, targetParent, target => tx.get(target), row?.type === 'folder' ? entry.id : null);
        const itemName = creating || data.action === 'rename' ? name(data.name) : row.name;
        if (data.action !== 'trash') {
          const siblings = await tx.get(ref.collection('entries').where('parentId', '==', targetParent));
          if (siblings.docs.some(item => item.id !== entry.id && !item.data().trashed && item.data().name.toLowerCase() === itemName.toLowerCase())) fail('already-exists', 'An item with this name already exists in the destination.');
        }
        const timestamp = new Date(now()).toISOString();
        tx.set(entry, creating ? { name: itemName, type: 'folder', parentId: targetParent, createdAt: timestamp, updatedAt: timestamp, createdBy: user.uid, createdByName: user.displayName || user.email || user.uid || 'User' } : {
          ...row, name: itemName, parentId: targetParent, updatedAt: timestamp,
          ...(data.action === 'trash' ? { trashed: true, trashedAt: timestamp } : {}),
          ...(data.action === 'restore' ? { trashed: false, trashedAt: null } : {})
        });
        tx.set(ref, { entriesUpdatedAt: timestamp }, { merge: true });
      });
      return { id: entry.id };
    }
    if (data.action === 'upload') {
      const parentId = await parent(ref, data.parentId);
      if (!parentId) fail('invalid-argument', 'Open or create a folder before uploading.');
      const fileName = name(data.name), maxBytes = (await uploadLimits()).fms, maxText = +(maxBytes / MB).toFixed(1) + ' MB';
      if (typeof data.base64 !== 'string' || data.base64.length > Math.ceil(maxBytes / 3) * 4 + 4 || !/^[A-Za-z0-9+/]*={0,2}$/.test(data.base64)) fail('invalid-argument', 'Choose a file up to ' + maxText + '.');
      const bytes = Buffer.from(data.base64, 'base64');
      if (!bytes.length || bytes.length > maxBytes) fail('invalid-argument', 'Files must be non-empty and no larger than ' + maxText + '.');
      const entry = ref.collection('entries').doc('f_' + id(data.uploadId));
      // Reserving an ID prevents repeated clicks/retries from overwriting files.
      await db.runTransaction(async tx => {
        const [department, existing, used] = await Promise.all([tx.get(ref), tx.get(entry), usedBytes(ref, target => tx.get(target))]);
        if (existing.exists) fail('already-exists', 'This upload has already been submitted. Refresh the folder.');
        const quota = quotaOf(department.data());
        if (used + bytes.length > quota) fail('resource-exhausted', 'Not enough storage. This department has ' + formatBytes(Math.max(0, quota - used)) + ' free of ' + formatBytes(quota) + '. Ask Support for more space.');
        tx.set(entry, { type: 'uploading', size: bytes.length, parentId, name: fileName, createdAt: new Date(now()).toISOString(), createdBy: user.uid });
      });
      const path = `fms/${ref.id}/${entry.id}`;
      let stored;
      try {
        stored = await fileStore.upload(path, bytes);
        await entry.set({ type: 'file', name: fileName, parentId, size: bytes.length, path, storage:stored, createdAt: new Date(now()).toISOString(), createdBy: user.uid, createdByName: user.displayName || user.email || user.uid || 'User' });
      } catch (error) { if(stored) await fileStore.remove(stored).catch(() => {}); await entry.delete().catch(() => {}); throw error; }
      return { id: entry.id };
    }
    if (data.action === 'download') {
      const doc = await ref.collection('entries').doc(id(data.fileId)).get();
      const row = doc.data();
      if (row?.type !== 'file' || row.trashed || row.path !== `fms/${ref.id}/${doc.id}`) fail('not-found', 'File not found in this department.');
      await parent(ref, row.parentId);
      if (row.size > LIMIT_CAP_BYTES) fail('failed-precondition', 'File exceeds the download limit.');
      if (row.storage?.path !== row.path) fail('not-found', 'The stored file reference is invalid.');
      const bytes = await fileStore.download(row.storage, LIMIT_CAP_BYTES);
      return { name: row.name, base64: bytes.toString('base64') };
    }
    fail('invalid-argument', 'Unknown File Management action.');
  };
}
module.exports = { createFmsService, MAX_FILE_BYTES, LIMIT_CAP_BYTES, TOTAL_BYTES, DEFAULT_QUOTA_BYTES };
