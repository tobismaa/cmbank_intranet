(function () {
  const $ = id => document.getElementById(id);
  const DEFAULT_SECTIONS = ['Innovation and Learning', 'Customer', 'Core Function', 'Internal Business Process', 'Interpersonal Skills', 'Financial'];
  let organisationsLoaded = false;

  async function db() {
    await window.firebaseReady;
    if (!window.firebaseDb || !window.firebaseAuth?.currentUser) throw new Error('Your session has ended.');
    return window.firebaseDb;
  }

  async function loadOrganisations() {
    if (organisationsLoaded) return;
    const select = $('rolesOrgSelect');
    const message = $('rolesOrgMessage');
    try {
      const firestore = await db();
      const snap = await firestore.collection('organizations').get();
      const organisations = snap.docs
        .map(doc => ({ id: doc.id, name: doc.data().name || doc.id }))
        .sort((a, b) => a.name.localeCompare(b.name));
      select.innerHTML = '';
      organisations.forEach(org => select.add(new Option(org.name, org.id)));
      window.currentOrg = select.value || null;
      organisationsLoaded = true;
    } catch (error) {
      message.textContent = error.message || 'Unable to load organisations.';
    }
  }

  $('rolesOrgSelect').addEventListener('change', event => {
    window.currentOrg = event.target.value || null;
  });

  document.querySelector('[data-hris-tab="roles"]')?.addEventListener('click', loadOrganisations);

  $('rolesQuickAddOpen').addEventListener('click', () => {
    if (!window.currentOrg) {
      $('rolesOrgMessage').textContent = 'Choose an organisation first.';
      return;
    }
    $('rolesQuickAddNames').value = '';
    $('rolesQuickAddMessage').textContent = '';
    $('rolesQuickAddDialog').showModal();
  });

  $('rolesQuickAddClose').addEventListener('click', () => $('rolesQuickAddDialog').close());

  $('rolesQuickAddForm').addEventListener('submit', async event => {
    event.preventDefault();
    const message = $('rolesQuickAddMessage');
    const button = $('rolesQuickAddSubmit');
    const organisationId = window.currentOrg;
    if (!organisationId) {
      message.textContent = 'Choose an organisation first.';
      return;
    }

    const requested = $('rolesQuickAddNames').value
      .split(/[\n,]/)
      .map(name => name.trim().toUpperCase())
      .filter(Boolean);
    if (!requested.length) {
      message.textContent = 'Enter at least one role name.';
      return;
    }

    button.disabled = true;
    message.textContent = 'Checking existing roles...';
    try {
      const firestore = await db();
      const existingSnap = await firestore.collection('roles').where('organization_id', '==', organisationId).get();
      const existing = new Set(existingSnap.docs.map(doc => String(doc.data().name || '').trim().toLowerCase()));
      const seen = new Set();
      const toCreate = [];
      let duplicateCount = 0;
      for (const name of requested) {
        const key = name.toLowerCase();
        if (existing.has(key) || seen.has(key)) {
          duplicateCount++;
          continue;
        }
        seen.add(key);
        toCreate.push(name);
      }
      if (!toCreate.length) {
        message.textContent = 'All of those role names already exist.';
        return;
      }

      const now = new Date().toISOString();
      const batch = firestore.batch();
      toCreate.forEach(name => batch.set(firestore.collection('roles').doc(), {
        name,
        description: '',
        parameters: [],
        appraisal_sections: DEFAULT_SECTIONS.map(section => ({ name: section, description: '' })),
        organization_id: organisationId,
        created_at: now,
        updated_at: now
      }));
      await batch.commit();

      $('rolesQuickAddDialog').close();
      alert(`${toCreate.length} role${toCreate.length === 1 ? '' : 's'} created.`
        + (duplicateCount ? ` ${duplicateCount} duplicate name${duplicateCount === 1 ? '' : 's'} skipped.` : ''));
    } catch (error) {
      message.textContent = 'Error: ' + (error.message || 'Unable to create roles.');
    } finally {
      button.disabled = false;
    }
  });
})();
