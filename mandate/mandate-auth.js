(() => {
  const app = firebase.apps.length ? firebase.app() : firebase.initializeApp(window.HRHUB_FIREBASE_CONFIG);
  const auth = app.auth();
  const ready = window.CMBTabSession.prepareCompat(auth);
  const db = app.firestore();
  async function destination(user) {
    const result = await db.collection('app_access').where('email', '==', user.email).get();
    const access = result.docs.map(doc => doc.data());
    const entry = access.find(row => row.status === 'active' && row.apps?.includes('mandate'));
    if (!entry) throw new Error('Mandate access is not active. Contact Support to assign your dashboard.');
    if (['compliance', 'admin'].includes(entry.roles?.mandate)) return 'compliance-dashboard.html';
    if (entry.roles?.mandate === 'cso') return 'cso-dashboard.html';
    throw new Error('Contact Support to assign your Mandate role.');
  }
  window.mandateAuth = { auth, destination, ready };
  if (!location.pathname.endsWith('compliance-dashboard.html')) return;
  document.documentElement.style.visibility = 'hidden';
  auth.onAuthStateChanged(async user => {
    await ready;
    user = auth.currentUser;
    if (!user) { location.replace('../index.html?login=1'); return; }
    try {
      const target = await destination(user);
      if (target !== 'compliance-dashboard.html') { location.replace(target); return; }
      document.documentElement.style.visibility = '';
      document.querySelector('.profile strong').textContent = user.displayName || user.email;
    } catch (error) {
      sessionStorage.setItem('mandateLoginError', error.message);
      location.replace('../index.html?login=1');
    }
  });
  document.querySelector('.exit-link').addEventListener('click', async event => {
    event.preventDefault();
    await auth.signOut();
    location.replace('../index.html?login=1');
  });
})();
