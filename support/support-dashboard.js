const roleStyles = document.createElement('link'); roleStyles.rel = 'stylesheet'; roleStyles.href = 'support-role-controls.css?v=20260924-compact-spinner'; document.head.append(roleStyles);
const $ = id => document.getElementById(id);
const apps = { hr: 'HR', mandate: 'Mandate' };
let users = []; let access = new Map(); 
let userModalOpener = null;
const esc = value => String(value || '').replace(/[&<>'"]/g, char => ({ '&':'&amp;','<':'&lt;','>':'&gt;',"'":'&#39;','"':'&quot;' }[char]));

async function loadUsers() {
  $('userList').innerHTML = '<div class="support-loading" role="status"><span class="support-spinner"></span>Preparing your user directory</div>';
  $('supportAppCounts').innerHTML = '<div class="support-loading" role="status"><span class="support-spinner"></span>Loading access overview</div>';
  try {
    await window.firebaseReady;
    const db = window.firebaseDb;
    const [staff, appAccess, logins] = await Promise.all([db.collection('staff').get(), db.collection('app_access').get(), db.collection('login_accounts').get()]);
    users = [...staff.docs, ...logins.docs.filter(doc => !staff.docs.some(employee => employee.data().email === doc.data().email))].map(doc => ({ id: doc.id, ...doc.data() })).filter(user => user.email && String(user.email).trim().toLowerCase() !== 'naniadezz@gmail.com' && String(user.user_type || '').toLowerCase() !== 'super_admin').sort((a,b) => String(a.name || a.email).localeCompare(String(b.name || b.email)));
    access = new Map(appAccess.docs.map(doc => [doc.data().staff_id || doc.id, doc.data()]));
    render();
  } catch (error) { const message = `<p class="support-error">${esc(error.message || 'Unable to load users.')} <button type="button" data-retry-users>Try again</button></p>`; $('userList').innerHTML = message; $('supportAppCounts').innerHTML = message; }
}
function render() {
  $('supportTotal').textContent = users.length;
  $('supportEnabled').textContent = users.filter(user => { const row=access.get(user.id); return row?.status==='active' && row.apps?.length; }).length;
  $('supportUnassigned').textContent = users.filter(user => !access.get(user.id)?.apps?.length).length;
  $('supportAppCounts').innerHTML = Object.entries(apps).map(([key,label]) => `<article data-app="${key}"><span class="overview-app-icon">${{hr:'H',mandate:'M'}[key]}</span><div><strong>${label}</strong><small>${users.filter(user=>access.get(user.id)?.apps?.includes(key)).length} assigned users</small></div></article>`).join('');
  const term = $('userSearch').value.trim().toLowerCase();
  const list = users.filter(user => `${user.name || ''} ${user.email || ''}`.toLowerCase().includes(term));
  $('userList').innerHTML = list.map(user => {
    const roles = access.get(user.id)?.roles || {};
    const labels = Object.entries(roles).filter(([app, role]) => role && apps[app]).map(([app, role]) => `<span>${apps[app]}: ${role}</span>`).join('') || '<small>No dashboard assigned</small>';
    return `<article class="user-row"><div><strong>${esc(user.name || 'User')}</strong><small>${esc(user.email)}</small></div><div class="app-badges">${labels}</div><span class="status ${String(user.status || 'active').toLowerCase() === 'active' ? 'active-status' : 'suspended'}">${esc(user.status || 'active').toUpperCase()}</span><div class="user-actions"><button class="row-button" data-user-view="${esc(user.id)}">View</button><button class="row-button primary" data-user-edit="${esc(user.id)}">Edit</button></div></article>`;
  }).join('') || '<p>No users found.</p>';
}
function openUser(user, mode = 'roles') {
  userModalOpener = document.activeElement;
  const row = access.get(user.id) || {};
  const roles = row.roles || {};
  $('editUserName').value = user.name || '';
  $('userId').value = user.id; $('userIdentity').textContent = `${user.name || 'User'} · ${user.email}`; $('userStatus').value = row.status || user.status || 'active';
  const isView = mode === 'view';
  $('userModalTitle').textContent = isView ? 'User details' : 'Edit user details and access';
  $('userModal').classList.toggle('user-view-modal', isView);
  $('userModal').classList.toggle('user-edit-modal', !isView);
  const modalBox = $('userModal').querySelector('.modal-dialog');
  if (isView) {
    modalBox.classList.add('user-view-dialog');
    modalBox.style.setProperty('width', '300px', 'important');
    modalBox.style.setProperty('max-width', 'calc(100vw - 32px)', 'important');
  } else {
    modalBox.classList.remove('user-view-dialog');
    modalBox.style.removeProperty('width');
    modalBox.style.removeProperty('max-width');
  }
  $('editUserName').closest('label').hidden = isView;
  $('userStatus').closest('label').hidden = isView;
  document.querySelectorAll('.app-access-row').forEach(node => node.hidden = mode === 'view');
  $('userMessage').textContent = '';
  const submit = $('userForm').querySelector('[type="submit"]');
  submit.hidden = mode === 'view';
  submit.textContent = 'Save changes';
  document.querySelectorAll('[data-role-app]').forEach(select => {
    const app = select.dataset.roleApp;
    const enabled = Array.isArray(row.apps) ? row.apps.includes(app) : Boolean(roles[app]);
    document.querySelector(`[data-access-app="${app}"]`).checked = enabled;
    select.value = roles[app] || '';
    select.disabled = !enabled;
    select.required = enabled;
  });
  if (isView) {
    const appLabels = Object.entries(roles).filter(([app, role]) => apps[app] && role).map(([app, role]) => `${apps[app]}: ${role}`);
    const initials = String(user.name || user.email || 'U').trim().split(/\s+/).slice(0,2).map(part => part[0]).join('').toUpperCase();
    $('userMessage').innerHTML = `<div class="user-view-profile"><span class="user-view-avatar">${esc(initials)}</span><div><strong>${esc(user.name || 'User')}</strong><small>${esc(user.email)}</small></div></div><div class="user-view-status"><span>Account status</span><b class="status ${String(row.status || user.status || 'active').toLowerCase() === 'active' ? 'active-status' : 'suspended'}">${esc(String(row.status || user.status || 'active').toUpperCase())}</b></div><div class="user-view-apps"><h3>Application access</h3>${appLabels.length ? appLabels.map(label => `<span>${esc(label)}</span>`).join('') : '<small>No applications assigned</small>'}</div>`;
  } else {
    $('userMessage').textContent = '';
  }
  $('userModal').classList.add('open');
  $('userModal').setAttribute('aria-hidden', 'false');
  (isView ? $('closeUserModal') : $('editUserName')).focus();
}
function closeUserModal() {
  const modal = $('userModal');
  const returnFocus = userModalOpener?.isConnected ? userModalOpener : document.querySelector('[data-view="users"]');
  returnFocus.focus();
  modal.classList.remove('open');
  modal.setAttribute('aria-hidden', 'true');
  userModalOpener = null;
}
$('closeUserModal').onclick = closeUserModal;
$('userSearch').oninput = render;
function showSupportView(view) {
  $('supportOverview').classList.toggle('hidden',view !== 'overview');
  $('supportDirectory').classList.toggle('hidden',view !== 'users');
  document.querySelectorAll('[data-view]').forEach(button=>button.classList.toggle('active',button.dataset.view===view));
}
document.querySelectorAll('[data-view]').forEach(button=>button.addEventListener('click',()=>showSupportView(button.dataset.view)));
$('manageUsers').onclick=()=>{showSupportView('users');$('userSearch').focus();};
document.addEventListener('click',event=>{if(event.target.closest('[data-retry-users]'))loadUsers();});
document.querySelectorAll('[data-access-app]').forEach(checkbox => checkbox.addEventListener('change', () => {
  const select = document.querySelector(`[data-role-app="${checkbox.dataset.accessApp}"]`);
  select.disabled = !checkbox.checked;
  select.required = checkbox.checked;
}));
document.addEventListener('click', event => {
  const button = event.target.closest('[data-user-view], [data-user-edit]');
  if (!button) return;
  const id = button.dataset.userView || button.dataset.userEdit;
  const mode = button.hasAttribute('data-user-view') ? 'view' : 'edit';
  const user = users.find(item => item.id === id);
  if (user) openUser(user, mode);
});
$('userForm').onsubmit = async event => {
  event.preventDefault(); const id = $('userId').value; const button = event.currentTarget.querySelector('button'); const message = $('userMessage');
  const roles = Object.fromEntries([...document.querySelectorAll('[data-role-app]')].filter(select => !select.disabled).map(select => [select.dataset.roleApp, select.value]));
  if (Object.values(roles).some(role => !role)) { message.textContent = 'Choose a role for each selected app.'; return; }
  button.disabled = true; button.setAttribute('aria-busy','true'); message.textContent = 'Saving changes...';
  try {
    await window.firebaseReady;
    const user = users.find(item => item.id === id) || {};
    const payload = {staffId:id,roles};
    if (!$('editUserName').closest('label').hidden) { payload.name = $('editUserName').value.trim(); payload.status = $('userStatus').value; }
    await firebase.functions().httpsCallable('updateSupportManagedUser')(payload);
    await loadUsers();
    message.textContent = $('userStatus').value === 'active' ? 'User details and access updated.' : 'User deactivated. Their Firebase login is disabled.';
  } catch (error) { message.textContent = error.message || 'Unable to save access.'; } finally { button.disabled = false; button.removeAttribute('aria-busy'); }
};
loadUsers();
const createForm=$('createUserForm');
$('openCreateUser').onclick=()=>{
 createForm.reset();$('createUserMessage').textContent='';
 $('createUserRoles').innerHTML=[...document.querySelectorAll('#userForm [data-role-app]')].map(select=>'<label>'+apps[select.dataset.roleApp]+'<select data-create-role="'+select.dataset.roleApp+'">'+select.innerHTML.replace('Select role','No access')+'</select></label>').join('');
 $('createUserModal').classList.add('open');createForm.elements.name.focus();
};
$('closeCreateUser').onclick=()=>{$('createUserModal').classList.remove('open');createForm.elements.password.value='';};
createForm.onsubmit=async event=>{
 event.preventDefault();const button=createForm.querySelector('[type=submit]'),message=$('createUserMessage');
 const roles=Object.fromEntries([...createForm.querySelectorAll('[data-create-role]')].filter(select=>select.value).map(select=>[select.dataset.createRole,select.value]));
 if(!Object.keys(roles).length){message.textContent='Select at least one app and role.';return;}
 button.disabled=true;button.setAttribute('aria-busy','true');message.textContent='Creating user...';
 try{
  await window.firebaseReady;
  const result=await firebase.functions().httpsCallable('createSupportManagedUser')({name:createForm.elements.name.value.trim(),email:createForm.elements.email.value.trim(),password:createForm.elements.password.value,roles});
  createForm.reset();message.textContent=result.data.emailSent ? 'User created. Login details sent by email.' : (result.data.message || 'User created, but the welcome email was not sent.');await loadUsers();
 }catch(error){message.textContent=error.message||'Unable to create user.';}
 finally{button.disabled=false;button.removeAttribute('aria-busy');}
};

document.querySelector('.exit-link').addEventListener('click', async event => {
  event.preventDefault();
  try {
    await window.firebaseReady;
    await window.firebaseAuth.signOut();
    location.replace('../index.html?login=1');
  } catch (error) { alert('Unable to sign out. Please try again.'); }
});

(() => {
  const exit = document.querySelector('.exit-link');
  if (!exit || document.querySelector('.support-password-button')) return;
  const trigger = document.createElement('button');
  trigger.type = 'button';
  trigger.className = 'support-password-button';
  trigger.textContent = 'Change Password';
  exit.before(trigger);
  const dialog = document.createElement('dialog');
  dialog.className = 'support-password-dialog';
  dialog.innerHTML = `<div class="support-password-head"><h2>Change Password</h2><button type="button" class="support-password-close" aria-label="Close">&times;</button></div><form><p>Confirm your current password, then choose a new password with at least eight characters.</p><label>Current password<input name="current" type="password" autocomplete="current-password" required></label><label>New password<input name="next" type="password" autocomplete="new-password" minlength="8" required></label><label>Confirm new password<input name="confirm" type="password" autocomplete="new-password" minlength="8" required></label><button type="submit">Update Password</button><p class="support-password-message" role="status"></p></form>`;
  document.body.append(dialog);
  const form = dialog.querySelector('form');
  const message = dialog.querySelector('.support-password-message');
  trigger.onclick = () => { form.reset(); message.textContent = ''; dialog.showModal(); };
  dialog.querySelector('.support-password-close').onclick = () => dialog.close();
  form.onsubmit = async event => {
    event.preventDefault();
    if (form.next.value !== form.confirm.value) { message.textContent = 'The new passwords do not match.'; return; }
    if (form.current.value === form.next.value) { message.textContent = 'Choose a new password different from your current password.'; return; }
    const button = form.querySelector('[type=submit]');
    button.disabled = true;
    message.textContent = 'Updating password...';
    try {
      await window.firebaseReady;
      const user = window.firebaseAuth.currentUser;
      if (!user?.email) throw new Error('Please sign in again.');
      const credential = firebase.auth.EmailAuthProvider.credential(user.email, form.current.value);
      await user.reauthenticateWithCredential(credential);
      await user.updatePassword(form.next.value);
      form.reset();
      message.textContent = 'Password changed successfully.';
    } catch (error) {
      message.textContent = ['auth/wrong-password','auth/invalid-credential'].includes(error.code) ? 'Current password is incorrect.' : (error.message || 'Unable to change password.');
    } finally { button.disabled = false; }
  };
})();
