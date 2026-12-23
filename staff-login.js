(() => {
  const app = firebase.apps.length ? firebase.app() : firebase.initializeApp(window.HRHUB_FIREBASE_CONFIG);
  const auth = app.auth();
  const authReady = window.CMBTabSession.prepareCompat(auth);
  const db = app.firestore();
  const form = document.getElementById('staffLoginForm');
  const loginDialog = document.getElementById('staffLoginDialog');
  const actionButton = document.getElementById('openStaffLogin');
  const actionLabel = document.getElementById('workspaceActionLabel');
  const signOutButton = document.getElementById('staffSignOut');
  const sessionMessage = document.getElementById('staffSessionMessage');
  const message = document.getElementById('staffLoginMessage');
  const picker = document.getElementById('staffAppPicker');
  const choices = document.getElementById('staffAppChoices');
  const pickerMessage = document.getElementById('staffAppPickerMessage');
  let signInInProgress = false;
  const searchParams = new URLSearchParams(location.search);
  if (searchParams.get('login') === '1' || searchParams.get('reason') === 'idle') loginDialog.showModal();
  document.getElementById('closeStaffLogin').onclick = () => loginDialog.close();
  loginDialog.addEventListener('close', () => { form.elements.password.value = ''; });
  if (searchParams.get('reason') === 'idle') message.textContent = 'You were signed out after 15 minutes of inactivity. Please sign in again.';
  const resetPassword = document.getElementById('staffResetPassword');
  const resetDialog = document.getElementById('staffResetDialog');
  const resetForm = document.getElementById('staffResetForm');
  const resetEmail = document.getElementById('staffResetEmail');
  const resetMessage = document.getElementById('staffResetMessage');
  const apps = {
    hr: { name: 'HR', routes: {staff:'hrms/staff/staff-dashboard.html',hr:'hrms/hr/hr-dashboard.html'} },
    mandate: { name:'Mandate', routes:{cso:'mandate/cso-dashboard.html',compliance:'mandate/compliance-dashboard.html'} },
  };
  function normalizeAccessRole(appKey, value) {
    const role = String(value || '').trim().toLowerCase().replace(/[\s-]+/g, '_');
    if (appKey === 'voucher' && ['all', 'all_dashboard', 'all_dashboards'].includes(role)) return 'all';
    return role;
  }
  function reflectAuthState(user) {
    if (user) {
      actionLabel.textContent = 'Choose an app';
      signOutButton.hidden = false;
      sessionMessage.hidden = true;
      sessionMessage.textContent = '';
      if (loginDialog.open) loginDialog.close();
      return;
    }
    actionLabel.textContent = 'Sign in to your workspace';
    signOutButton.hidden = true;
    if (picker.open) picker.close();
  }
  function addAppChoice(key, name, role, route, description, symbol) {
    const link = document.createElement('a');
    link.href = route;
    link.addEventListener('click', event => {
      if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey || event.button !== 0) return;
      event.preventDefault();
      window.openWorkspaceWithSplash(route, name);
    });
    link.dataset.app = key;
    const icon = document.createElement('span');
    icon.className = 'picker-app-icon';
    icon.innerHTML = '<svg aria-hidden="true"><use href="#icon-' + symbol + '"/></svg>';
    const label = document.createElement('span');
    label.className = 'picker-app-label';
    const title = document.createElement('strong');
    title.textContent = name;
    const detail = document.createElement('small');
    detail.textContent = role;
    const appDescription = document.createElement('span');
    appDescription.className = 'picker-description';
    appDescription.textContent = description;
    label.append(title, appDescription, detail);
    const arrow = document.createElement('span');
    arrow.className = 'picker-arrow';
    arrow.textContent = '\u2197';
    link.append(icon, label, arrow);
    choices.append(link);
  }
  async function loadAppChoices(user) {
    const email = String(user.email || '').trim();
    if (!email) throw new Error('Your account does not have a work email. Contact Support.');
    const staff = await db.collection('staff').where('email', '==', email).get();
    if (staff.size > 1) throw new Error('Contact Support to resolve duplicate staff profiles.');
    const loginAccount = staff.empty ? await db.collection('login_accounts').where('email', '==', email).get() : null;
    const profile = staff.docs[0]?.data() || loginAccount?.docs[0]?.data();
    if (profile && ['inactive', 'suspended', 'disabled', 'terminated'].includes(String(profile.status || '').toLowerCase())) {
      throw new Error('Your application access is inactive. Please contact your administrator.');
    }
    const profileSnapshot = await db.collection('user_profiles').doc(user.uid).get();
    const authProfile = profileSnapshot.exists ? profileSnapshot.data() : null;
    const isSuperAdmin = email.toLowerCase() === 'naniadezz@gmail.com'
      || String(profile?.user_type || '').toLowerCase() === 'super_admin'
      || String(authProfile?.user_type || '').toLowerCase() === 'super_admin';
    if (isSuperAdmin) {
      addAppChoice('super-admin', 'Super Admin', 'ADMINISTRATOR', 'super-admin/dashboard.html', 'Manage staff and workspace access', 'shield');
      pickerMessage.textContent = '';
      return;
    }

    const isSupport = authProfile?.support_enabled === true
      || String(authProfile?.user_type || profile?.user_type || '').toLowerCase() === 'support';
    const snapshot = await db.collection('app_access').where('email', '==', email).get();
    let accessDocs = snapshot.docs;
    const ids = [...new Set([staff.docs[0]?.id, loginAccount?.docs[0]?.id, authProfile?.staff_id, user.uid].filter(Boolean))];
    if (accessDocs.length !== 1) {
      const byId = (await Promise.all(ids.map(id => db.collection('app_access').doc(id).get()))).filter(doc => doc.exists);
      if (byId.length) accessDocs = [byId[0]];
    }
    if (accessDocs.length > 1 || (!isSupport && !accessDocs.length)) {
      throw new Error('Contact Support to confirm your application access.');
    }
    const access = accessDocs[0]?.data() || { status: 'active', apps: [], roles: {} };
    if (access.status && String(access.status).toLowerCase() !== 'active') {
      throw new Error('Your application access is inactive. Please contact Support.');
    }
    const availableApps = { ...apps };
    if (isSupport) availableApps.support = { name: 'Support Desk', routes: { support: 'support/dashboard.html' } };
    const symbols = { hr: 'people', mandate: 'mandate', support: 'shield' };
    const descriptions = {
      hr: 'People, performance & payroll',
      mandate: 'Customer mandates & compliance',
      voucher: 'Requests, reviews & approvals',
      assets: 'Asset register & tracking',
      support: 'User accounts & application access',
      fms: 'Department folders & shared files',
    };
    for (const [key, config] of Object.entries(availableApps)) {
      if (['voucher', 'assets', 'fms', 'loans'].includes(key)) continue;
      const role = key === 'support' ? 'support' : normalizeAccessRole(key, access.roles?.[key]);
      const route = config.routes[role];
      if ((key !== 'support' && !access.apps?.includes(key)) || !route) continue;
      const displayRole = key === 'voucher' && role === 'iad' ? 'INTERNAL CONTROL' : role.toUpperCase();
      addAppChoice(key, config.name, displayRole, route, descriptions[key], symbols[key]);
    }
    if (!choices.childElementCount) throw new Error('No applications are assigned to you yet. Contact Support.');
    pickerMessage.textContent = '';
  }
  function openAppPicker(user) {
    choices.replaceChildren();
    pickerMessage.textContent = 'Loading your applications...';
    picker.showModal();
    loadAppChoices(user).catch(error => {
      choices.replaceChildren();
      pickerMessage.textContent = error.message || 'Unable to load your applications. Please try again.';
    });
  }
  actionButton.onclick = () => {
    if (!auth.currentUser) {
      loginDialog.showModal();
      return;
    }
    openAppPicker(auth.currentUser);
  };
  signOutButton.addEventListener('click', async () => {
    if (!auth.currentUser) return;
    signOutButton.disabled = true;
    signOutButton.textContent = 'Signing out...';
    sessionMessage.hidden = true;
    sessionMessage.textContent = '';
    try {
      await auth.signOut();
    } catch (error) {
      console.error('Unable to sign out of the staff workspace.', error);
      sessionMessage.textContent = error.message || 'Unable to sign out. Please try again.';
      sessionMessage.hidden = false;
    } finally {
      signOutButton.disabled = false;
      signOutButton.textContent = 'Sign out';
    }
  });
  Promise.resolve(authReady)
    .then(() => auth.onAuthStateChanged(user => {
      if (!signInInProgress) reflectAuthState(user);
    }, error => {
      console.error('Unable to check staff sign-in state.', error);
      message.textContent = error.message || 'Unable to check your sign-in. Please refresh the page.';
    }))
    .catch(error => {
      console.error('Unable to prepare staff sign-in state.', error);
      message.textContent = error.message || 'Unable to check your sign-in. Please refresh the page.';
    });
  document.getElementById('closeStaffPicker').onclick = () => picker.close();
  resetPassword.onclick = () => {
    resetEmail.value = form.elements.email.value.trim();
    resetMessage.textContent = '';
    loginDialog.close();
    resetDialog.showModal();
    setTimeout(() => resetEmail.focus(), 0);
  };
  document.getElementById('closeStaffReset').onclick = () => resetDialog.close();
  document.getElementById('backToStaffLogin').onclick = () => {
    resetDialog.close();
    loginDialog.showModal();
  };
  resetDialog.addEventListener('close', () => {
    resetForm.querySelector('button[type="submit"]').removeAttribute('aria-busy');
  });
  resetForm.addEventListener('submit', async event => {
    event.preventDefault();
    if (!resetForm.reportValidity()) return;
    const email = resetEmail.value.trim();
    const button = resetForm.querySelector('button[type="submit"]');
    button.disabled = true;
    button.setAttribute('aria-busy', 'true');
    resetMessage.className = 'reset-message';
    resetMessage.textContent = 'Sending your secure reset link...';
    try {
      await auth.sendPasswordResetEmail(email);
      resetMessage.className = 'reset-message success';
      resetMessage.textContent = 'Reset link sent. Check your email inbox and follow the instructions.';
    } catch (error) {
      resetMessage.className = 'reset-message error';
      resetMessage.textContent = error.code === 'auth/user-not-found' ? 'No staff account was found for this email.' : (error.message || 'Unable to send the reset link. Please try again.');
    } finally {
      button.disabled = false;
      button.removeAttribute('aria-busy');
    }
  });
  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (!form.reportValidity()) return;
    const button = form.querySelector('button');
    button.disabled = true;
    button.setAttribute('aria-busy', 'true');
    message.textContent = '';
    signInInProgress = true;
    let signedInUser = null;
    try {
      await authReady;
      const credential = await auth.signInWithEmailAndPassword(form.elements.email.value.trim(), form.elements.password.value);
      signedInUser = credential.user;
      window.CMBTabSession.grant(credential.user);
      form.elements.password.value = '';
      const staff = await db.collection('staff').where('email', '==', credential.user.email).get();
      if (staff.size > 1) throw new Error('Contact Support to resolve duplicate staff profiles.');
      const loginAccount = staff.empty ? await db.collection('login_accounts').where('email', '==', credential.user.email).get() : null;
      const profile = staff.docs[0]?.data() || loginAccount?.docs[0]?.data();
      if (profile && ['inactive', 'suspended', 'disabled', 'terminated'].includes(String(profile.status || '').toLowerCase())) {
        throw new Error('Your account is inactive. Contact your administrator.');
      }
      loginDialog.close();
      reflectAuthState(credential.user);
      openAppPicker(credential.user);
    } catch (error) {
      let signOutFailed = false;
      if (signedInUser && auth.currentUser?.uid === signedInUser.uid) {
        try {
          await auth.signOut();
        } catch (signOutError) {
          console.error('Unable to end an invalid staff sign-in.', signOutError);
          signOutFailed = true;
        }
      }
      message.textContent = signOutFailed
        ? 'Sign-in could not be verified and the session could not be closed. Refresh the page and contact Support.'
        : error.code?.startsWith('auth/')
          ? 'Unable to sign in. Check your email and password, then try again.'
          : error.message || 'Unable to sign in. Please try again.';
    } finally {
        signInInProgress = false;
        if (auth.currentUser && !document.body.classList.contains('staff-auth-gated')) {
          reflectAuthState(auth.currentUser);
        } else if (!auth.currentUser && !loginDialog.open) {
          reflectAuthState(null);
        }
        button.disabled = false;
        button.removeAttribute('aria-busy');
    }
  });
})();
