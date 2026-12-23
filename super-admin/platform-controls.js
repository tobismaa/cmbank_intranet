const apps = [
  { id: 'hr', label: 'HR' },
  { id: 'mandate', label: 'Mandate' },
];

let platformUsers = [];
let accessMap = new Map();
let accessRows = new Map();

const byId = id => document.getElementById(id);
const show = id => byId(id).classList.add('open');
const hide = id => byId(id).classList.remove('open');
const escapeHtml = value => String(value ?? '').replace(/[&<>'"]/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' }[character]));

byId('openAccess').onclick = async () => {
  show('accessModal');
  await loadUsers();
};
byId('openSupport').onclick = () => {
  byId('supportMessage').textContent = '';
  show('supportModal');
};
document.querySelectorAll('[data-close]').forEach(button => {
  button.onclick = () => hide(button.dataset.close);
});

async function ensurePlatformSession() {
  await window.firebaseReady;
  if (!window.firebaseDb || !window.firebaseAuth?.currentUser) {
    throw new Error('Your Firebase session has ended. Please sign in again.');
  }
  return window.firebaseDb;
}

async function loadUsers() {
  const target = byId('accessUsers');
  target.innerHTML = '<p>Loading users...</p>';
  try {
    const db = await ensurePlatformSession();
    const [staffSnapshot, accessSnapshot, loginSnapshot] = await Promise.all([
      db.collection('staff').get(),
      db.collection('app_access').get(),
      db.collection('login_accounts').get()
    ]);
    platformUsers = [...staffSnapshot.docs, ...loginSnapshot.docs.filter(doc => !staffSnapshot.docs.some(employee => employee.data().email === doc.data().email))].map(doc => ({ id: doc.id, ...doc.data() }))
      .sort((left, right) => String(left.name || left.email || '').localeCompare(String(right.name || right.email || '')));
    accessRows = new Map(accessSnapshot.docs.map(doc => [doc.data().staff_id || doc.id, doc.data()]));
    accessMap = new Map(accessSnapshot.docs.map(doc => {
      const data = doc.data();
      return [data.staff_id || doc.id, Array.isArray(data.apps) ? data.apps : []];
    }));
    renderUsers();
  } catch (error) {
    target.innerHTML = `<p>${escapeHtml(error.message || 'Unable to load users.')}</p>`;
  }
}

function renderUsers() {
  const term = byId('accessSearch').value.trim().toLowerCase();
  const visibleUsers = platformUsers.filter(user => `${user.name || ''} ${user.email || ''}`.toLowerCase().includes(term));
  byId('accessUsers').innerHTML = visibleUsers.map(user => {
    const selected = accessMap.get(user.id) || [];
    const roles = accessRows.get(user.id)?.roles || {};
    return `<div class="access-row"><div><strong>${escapeHtml(user.name || 'User')}</strong><small>${escapeHtml(user.email || '')}</small>${(user.support_enabled === true || user.user_type === 'support') ? `<small>Support access enabled</small><button type="button" class="assign-support" data-support-id="${escapeHtml(user.id)}" data-support-enabled="false">Deactivate Support</button>` : ['admin','super_admin'].includes(user.user_type) ? '' : `<button type="button" class="assign-support" data-support-id="${escapeHtml(user.id)}">Make Support</button>`}</div>${apps.map(app => `<label><input type="checkbox" data-staff-id="${escapeHtml(user.id)}" data-app="${app.id}" ${selected.includes(app.id) ? 'checked' : ''}>${app.label}</label>`).join('')}</div>`;
  }).join('') || '<p>No users found.</p>';
  document.querySelectorAll('[data-support-id]').forEach(button => { button.onclick = () => assignSupport(button); });
  document.querySelectorAll('[data-staff-id]').forEach(box => {
    box.onchange = () => saveAccess(box);
  });
}

async function saveAccess(box) {
  const staffId = box.dataset.staffId;
  const selected = new Set(accessMap.get(staffId) || []);
  box.checked ? selected.add(box.dataset.app) : selected.delete(box.dataset.app);
  box.disabled = true;
  try {
    const db = await ensurePlatformSession();
    const user = platformUsers.find(item => item.id === staffId) || {};
    const selectedApps = [...selected];
    const roles = { ...(accessRows.get(staffId)?.roles || {}) };
    await db.collection('app_access').doc(staffId).set({
      staff_id: staffId,
      email: user.email || '',
      apps: selectedApps,
      roles,
      updated_at: new Date().toISOString(),
      updated_by: window.firebaseAuth.currentUser.email || ''
    }, { merge: true });
    accessMap.set(staffId, selectedApps);
    accessRows.set(staffId, { ...(accessRows.get(staffId) || {}), staff_id: staffId, email: user.email || '', apps: selectedApps, roles });
  } catch (error) {
    box.checked = !box.checked;
    alert(error.message || 'Unable to save application access.');
  } finally {
    box.disabled = false;
  }
}

byId('accessSearch').oninput = renderUsers;

function temporaryPassword() {
  return `${crypto.randomUUID().replaceAll('-', '').slice(0, 12)}Aa1`;
}

byId('supportForm').onsubmit = async event => {
  event.preventDefault();
  const form = event.currentTarget;
  const button = form.querySelector('button[type="submit"]');
  const message = byId('supportMessage');
  const name = byId('supportName').value.trim();
  const email = byId('supportEmail').value.trim().toLowerCase();
  button.disabled = true;
  message.textContent = 'Creating the Support account...';
  try {
    const db = await ensurePlatformSession();
    const existing = await db.collection('staff').where('email', '==', email).limit(1).get();
    if (!existing.empty) {
      const existingData = existing.docs[0].data();
      if (String(existingData.user_type || '').toLowerCase() !== 'support') {
        throw new Error('This email already belongs to an existing staff account.');
      }
    }
    const staffRef = existing.empty ? db.collection('staff').doc() : existing.docs[0].ref;
    const nameParts = name.split(/\s+/);
    const password = temporaryPassword();
    const staffData = {
      id: staffRef.id,
      name,
      surname: nameParts[0] || name,
      other_names: nameParts.slice(1).join(' '),
      email,
      staff_number: `SUP-${Date.now().toString().slice(-8)}`,
      role: 'Support',
      department: 'Support',
      department_name: 'Support',
      level: 1,
      user_type: 'support',
      status: 'active',
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString()
    };
    await staffRef.set(staffData);
    const functions = firebase.functions();
    await functions.httpsCallable('createManagedUser')({
      email,
      password,
      name,
      userType: 'support',
      staffId: staffRef.id,
      mustChangePassword: true
    });
    const delivery = await functions.httpsCallable('sendStaffWelcomeEmail')({
      staffId: staffRef.id,
      temporaryPassword: password,
      welcomeType: 'intranet',
      actionUrl: 'https://app.cmbankrsa.com/'
    });
    if (delivery.data?.ok === false) {
      throw new Error(delivery.data.error || 'The account was created but the welcome email could not be sent.');
    }
    message.textContent = 'Support user created and login details sent.';
    form.reset();
  } catch (error) {
    console.error('Create Support user failed:', error);
    message.textContent = error.message || 'Unable to create the Support user.';
  } finally {
    button.disabled = false;
  }
};

async function assignSupport(button) {
  const enabled = button.dataset.supportEnabled !== 'false';
  const originalLabel = button.textContent;
  button.disabled = true;
  button.setAttribute('aria-busy','true');
  button.textContent = enabled ? 'Assigning...' : 'Deactivating...';
  const message = byId('accessMessage');
  message.textContent = '';
  try {
    await ensurePlatformSession();
    await firebase.functions().httpsCallable('assignStaffSupport')({staffId:button.dataset.supportId, enabled});
    message.textContent = !enabled ? 'Support access deactivated. Other assigned apps remain available.' : 'Support access granted. The user can choose Support Desk at their next login. Their password and assigned apps are unchanged.';
    await loadUsers();
  } catch(error) {
    message.textContent = error.message || 'Unable to assign Support access.';
  } finally {
    button.disabled = false;
    button.removeAttribute('aria-busy');
    button.textContent = originalLabel;
  }
}
