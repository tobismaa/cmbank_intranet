const { onCall, HttpsError } = require('firebase-functions/v2/https');
const { getFirestore, FieldValue } = require('firebase-admin/firestore');
const { getAuth } = require('firebase-admin/auth');

async function requireSuperAdmin(request) {
  if (!request.auth) throw new HttpsError('unauthenticated', 'Sign in required.');
  const identity = await getAuth().getUser(request.auth.uid);
  if (identity.disabled || !(identity.customClaims?.user_type === 'super_admin'
    || identity.email?.toLowerCase() === 'naniadezz@gmail.com')) {
    throw new HttpsError('permission-denied', 'Only Super Admin can restore staff records.');
  }
}

// user_profiles is read first because it holds the staff id the login is already linked to.
// People who still have a login (login_accounts / user_profiles) but no staff record.
async function findCandidates(db) {
  const staff = await db.collection('staff').select('email').get();
  const haveId = new Set(staff.docs.map(d => d.id));
  const haveEmail = new Set(staff.docs.map(d => String(d.data().email || '').trim().toLowerCase()).filter(Boolean));
  const found = new Map();
  const add = (id, row) => {
    const email = String(row.email || '').trim().toLowerCase();
    if (!email || haveId.has(id) || haveEmail.has(email) || found.has(email)) return;
    if (['super_admin'].includes(String(row.user_type || '').toLowerCase())) return;
    found.set(email, { id, email, name: row.name || '', user_type: row.user_type || 'staff', organization_id: row.organization_id ?? null });
  };
  (await db.collection('user_profiles').get()).docs.forEach(d => {
    const row = d.data();
    add(row.staff_id || d.id, row);
  });
  (await db.collection('login_accounts').get()).docs.forEach(d => add(d.id, { ...d.data(), id: d.id }));
  return [...found.values()].sort((a, b) => a.email.localeCompare(b.email));
}

exports.hrRestoreStaff = onCall(async request => {
  await requireSuperAdmin(request);
  const db = getFirestore();
  const candidates = await findCandidates(db);
  if (request.data?.action !== 'restore') return { candidates };

  const wanted = new Set((Array.isArray(request.data?.emails) ? request.data.emails : []).map(e => String(e).trim().toLowerCase()));
  const picked = candidates.filter(c => wanted.has(c.email));
  if (!picked.length) throw new HttpsError('invalid-argument', 'Select at least one person to restore.');
  const writer = db.bulkWriter();
  for (const c of picked) {
    const parts = String(c.name || c.email.split('@')[0].replace(/[._]/g, ' ')).trim().split(/\s+/);
    const toCase = s => s.charAt(0).toUpperCase() + s.slice(1).toLowerCase();
    const surname = (parts.length > 1 ? parts[parts.length - 1] : parts[0]).toUpperCase();
    const other = parts.length > 1 ? parts.slice(0, -1).map(toCase).join(' ') : '';
    writer.set(db.collection('staff').doc(c.id), {
      id: c.id, name: c.name || parts.map(toCase).join(' '), surname, other_names: other,
      email: c.email, user_type: c.user_type, status: 'active', organization_id: c.organization_id,
      restored_from_login: true, created_at: new Date().toISOString(), updated_at: new Date().toISOString()
    }, { merge: true });
  }
  await writer.close();
  return { restored: picked.length };
});