(() => {
  const statusElement = document.getElementById('communicationsStatus');
  const managerButton = document.getElementById('openCommunicationsManager');
  if (!window.firebase || !window.HRHUB_FIREBASE_CONFIG) {
    statusElement.textContent = 'Staff communications are unavailable because Firebase is not configured.';
    statusElement.classList.add('error');
    return;
  }

  const app = firebase.apps.length ? firebase.app() : firebase.initializeApp(window.HRHUB_FIREBASE_CONFIG);
  const auth = app.auth();
  const db = app.firestore();
  const storage = app.storage();
  const managerDialog = document.getElementById('communicationsManagerDialog');
  const form = document.getElementById('communicationForm');
  const typeInput = document.getElementById('communicationType');
  const titleInput = document.getElementById('communicationTitle');
  const captionInput = document.getElementById('communicationCaption');
  const postStatusInput = document.getElementById('communicationStatus');
  const photoInput = document.getElementById('communicationPhoto');
  const idInput = document.getElementById('communicationId');
  const titleLabel = document.getElementById('communicationTitleLabel');
  const saveButton = document.getElementById('saveCommunication');
  const cancelEditButton = document.getElementById('cancelCommunicationEdit');
  const formMessage = document.getElementById('formMessage');
  const managedPosts = document.getElementById('managedPosts');
  const postCount = document.getElementById('managerPostCount');
  let currentUser = null;
  let currentProfile = null;
  let currentOrganizationId = null;
  let canManageCommunications = false;
  let posts = [];

  function setStatus(message, isError = false) {
    statusElement.textContent = message;
    statusElement.classList.toggle('error', isError);
  }

  function setFormMessage(message, isError = false) {
    formMessage.textContent = message;
    formMessage.classList.toggle('error', isError);
  }

  function formatDate(value) {
    const date = value && typeof value.toDate === 'function' ? value.toDate() : value ? new Date(value) : null;
    return date && !Number.isNaN(date.getTime())
      ? new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', year: 'numeric' }).format(date)
      : 'Not published';
  }

  function appendImage(container, post, alt) {
    if (!post.image_url && post.image_storage?.provider !== 'backblaze') return;
    const image = document.createElement('img');
    image.alt = alt;
    image.loading = 'lazy';
    if (post.image_url) {
      image.src = post.image_url;
      container.append(image);
      return;
    }

    const placeholder = document.createElement('div');
    placeholder.className = 'bulletin-image-placeholder managed-image-placeholder';
    placeholder.textContent = 'Loading photo...';
    container.append(placeholder);
    const photoService = window.StaffCommunicationsPhotos;
    if (!photoService) {
      placeholder.textContent = 'Photo unavailable';
      console.error('The staff communications photo service is not available.');
      return;
    }
    photoService.download(post.id).then(photo => {
      if (!placeholder.isConnected) return;
      if (!photo || !['image/jpeg', 'image/png', 'image/webp'].includes(photo.contentType) ||
        typeof photo.base64 !== 'string' || !photo.base64) {
        throw new Error('The photo service returned an invalid image.');
      }
      image.src = `data:${photo.contentType};base64,${photo.base64}`;
      placeholder.replaceWith(image);
    }).catch(error => {
      console.error('Unable to load staff communication photo in the manager.', error);
      if (placeholder.isConnected) placeholder.textContent = 'Photo unavailable';
    });
  }

  function renderManagerPosts() {
    managedPosts.replaceChildren();
    postCount.textContent = `${posts.length} ${posts.length === 1 ? 'post' : 'posts'}`;
    if (!posts.length) {
      const empty = document.createElement('p');
      empty.className = 'feed-message';
      empty.textContent = 'No posts yet. Create a birthday post or staff announcement above.';
      managedPosts.append(empty);
      return;
    }

    posts.forEach(post => {
      const row = document.createElement('article');
      row.className = 'managed-card';
      const hasPhoto = Boolean(post.image_url || post.image_storage?.provider === 'backblaze');
      if (!hasPhoto) row.classList.add('without-image');
      appendImage(row, post, 'Post photo');

      const copy = document.createElement('div');
      copy.className = 'managed-card-copy';
      const kind = document.createElement('span');
      kind.className = 'communication-card-type';
      kind.textContent = post.type === 'birthday' ? 'Birthday' : 'Staff update';
      const title = document.createElement('h4');
      title.textContent = post.type === 'birthday' ? `Happy birthday, ${post.title}!` : post.title;
      const caption = document.createElement('p');
      caption.textContent = post.caption || '';
      const meta = document.createElement('div');
      meta.className = 'managed-card-meta';
      const state = document.createElement('span');
      state.className = `post-state${post.status === 'draft' ? ' draft' : ''}`;
      state.textContent = post.status;
      const date = document.createElement('span');
      date.textContent = post.status === 'published' ? formatDate(post.published_at) : 'Draft';
      meta.append(state, date);
      copy.append(kind, title, caption, meta);

      const actions = document.createElement('div');
      actions.className = 'managed-post-actions';
      const edit = document.createElement('button');
      edit.type = 'button';
      edit.textContent = 'Edit';
      edit.addEventListener('click', () => beginEdit(post));
      const remove = document.createElement('button');
      remove.type = 'button';
      remove.textContent = 'Delete';
      remove.addEventListener('click', () => deletePost(post, remove));
      actions.append(edit, remove);
      row.append(copy, actions);
      managedPosts.append(row);
    });
  }

  async function loadPosts() {
    const snapshot = await db.collection('staff_communications')
      .where('organization_id', '==', currentOrganizationId)
      .orderBy('updated_at', 'desc')
      .limit(50)
      .get();
    posts = snapshot.docs.map(documentSnapshot => ({ id: documentSnapshot.id, ...documentSnapshot.data() }));
    renderManagerPosts();
  }

  async function removeBirthdayComments(postId) {
    const comments = db.collection('staff_communications').doc(postId).collection('comments');
    while (true) {
      const snapshot = await comments.limit(400).get();
      if (snapshot.empty) return;
      const batch = db.batch();
      snapshot.docs.forEach(comment => batch.delete(comment.ref));
      await batch.commit();
    }
  }

  function updateTitleLabel() {
    const isBirthday = typeInput.value === 'birthday';
    titleLabel.firstChild.textContent = isBirthday ? "Birthday person's name" : 'Announcement title';
    titleInput.placeholder = isBirthday ? 'e.g. Ada Okafor' : 'e.g. Office will close early on Friday';
  }

  function resetForm() {
    form.reset();
    idInput.value = '';
    typeInput.value = 'birthday';
    postStatusInput.value = 'published';
    photoInput.value = '';
    cancelEditButton.hidden = true;
    saveButton.textContent = 'Publish update';
    setFormMessage('');
    updateTitleLabel();
  }

  function beginEdit(post) {
    idInput.value = post.id;
    typeInput.value = post.type;
    updateTitleLabel();
    titleInput.value = post.title;
    captionInput.value = post.caption;
    postStatusInput.value = post.status;
    photoInput.value = '';
    cancelEditButton.hidden = false;
    saveButton.textContent = 'Save changes';
    setFormMessage('Leave the photo field empty to keep the current photo.');
    form.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }

  function makePostData(existingPost, imagePath, imageUrl, imageStorage, imageContentType) {
    const status = postStatusInput.value;
    const now = firebase.firestore.FieldValue.serverTimestamp();
    return {
      organization_id: currentOrganizationId,
      type: typeInput.value,
      title: titleInput.value.trim(),
      caption: captionInput.value.trim(),
      status,
      image_path: imagePath || '',
      image_url: imageUrl || '',
      image_storage: imageStorage || existingPost?.image_storage || {},
      image_content_type: imageContentType || existingPost?.image_content_type || '',
      author_uid: existingPost?.author_uid || currentUser.uid,
      author_name: existingPost?.author_name || currentProfile.name || currentUser.displayName || currentUser.email || 'CMBank staff',
      created_at: existingPost?.created_at || now,
      updated_at: now,
      published_at: status === 'published' ? now : null
    };
  }

  async function uploadPhoto(file) {
    if (!file) return null;
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      throw new Error('Choose a JPG, PNG, or WebP image.');
    }
    if (file.size > 5 * 1024 * 1024) throw new Error('The photo must be 5 MB or smaller.');
    const photoService = window.StaffCommunicationsPhotos;
    if (!photoService) throw new Error('The Backblaze photo service is unavailable. Contact your administrator.');
    return photoService.upload(file, currentOrganizationId);
  }

  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (!form.reportValidity() || !currentUser || !currentProfile || !canManageCommunications) return;
    saveButton.disabled = true;
    cancelEditButton.disabled = true;
    setFormMessage('Saving update...');
    let uploadedPhoto = null;
    const editingPost = posts.find(post => post.id === idInput.value) || null;
    const postReference = editingPost
      ? db.collection('staff_communications').doc(editingPost.id)
      : db.collection('staff_communications').doc();
    const photoFile = photoInput.files[0] || null;
    try {
      uploadedPhoto = photoFile ? await uploadPhoto(photoFile) : null;
      const imagePath = uploadedPhoto ? '' : editingPost?.image_path || '';
      const imageUrl = uploadedPhoto ? '' : editingPost?.image_url || '';
      await postReference.set(makePostData(
        editingPost,
        imagePath,
        imageUrl,
        uploadedPhoto?.reference,
        uploadedPhoto?.contentType
      ));
    } catch (error) {
      let message = error.message || 'Unable to save the post. Please try again.';
      if (uploadedPhoto) {
        try {
          await window.StaffCommunicationsPhotos.remove(currentOrganizationId, uploadedPhoto.reference);
        } catch (cleanupError) {
          console.error('Unable to remove the unused Backblaze communication photo.', cleanupError);
          message += ' The uploaded photo could not be cleaned up.';
        }
      }
      console.error('Unable to save staff communication.', error);
      setFormMessage(message, true);
      saveButton.disabled = false;
      cancelEditButton.disabled = false;
      return;
    }

    let cleanupWarning = '';
    if (uploadedPhoto && editingPost?.image_storage?.provider === 'backblaze') {
      try {
        await window.StaffCommunicationsPhotos.remove(currentOrganizationId, editingPost.image_storage);
      } catch (error) {
        console.error('Post saved, but its previous Backblaze photo could not be removed.', error);
        cleanupWarning = ' The previous photo could not be removed.';
      }
    }
    if (uploadedPhoto && editingPost?.image_path) {
      try {
        await storage.ref(editingPost.image_path).delete();
      } catch (error) {
        console.error('Post saved, but its previous photo could not be removed.', error);
        cleanupWarning = ' The previous photo could not be removed.';
      }
    }
    resetForm();
    try {
      await loadPosts();
      setFormMessage(`Post saved.${cleanupWarning}`);
    } catch (error) {
      console.error('Post saved, but the communication list could not be refreshed.', error);
      setFormMessage(`Post saved, but the post list could not be refreshed. ${error.message || ''}`.trim(), true);
    } finally {
      saveButton.disabled = false;
      cancelEditButton.disabled = false;
    }
  });

  cancelEditButton.addEventListener('click', resetForm);
  typeInput.addEventListener('change', updateTitleLabel);
  managerButton.addEventListener('click', () => {
    if (canManageCommunications) managerDialog.showModal();
  });
  document.getElementById('closeCommunicationsManager').addEventListener('click', () => managerDialog.close());

  async function deletePost(post, button) {
    if (!window.confirm(`Delete "${post.title}"? This cannot be undone.`)) return;
    button.disabled = true;
    const reference = db.collection('staff_communications').doc(post.id);
    let stagedPublishedPost = false;
    try {
      if (post.type === 'birthday') {
        if (post.status === 'published') {
          await reference.update({
            status: 'draft',
            published_at: null,
            updated_at: firebase.firestore.FieldValue.serverTimestamp()
          });
          stagedPublishedPost = true;
        }
        await removeBirthdayComments(post.id);
      }
      await reference.delete();
    } catch (error) {
      console.error('Unable to delete staff communication.', error);
      let message = error.message || 'Unable to delete this post.';
      if (stagedPublishedPost) {
        try {
          await reference.update({
            status: 'published',
            published_at: post.published_at || firebase.firestore.FieldValue.serverTimestamp(),
            updated_at: firebase.firestore.FieldValue.serverTimestamp()
          });
        } catch (restoreError) {
          console.error('Unable to restore the birthday post after its deletion failed.', restoreError);
          message += ' The birthday post could not be restored to published.';
        }
      }
      setStatus(message, true);
      button.disabled = false;
      try {
        await loadPosts();
      } catch (refreshError) {
        console.error('Unable to refresh the communication list after deletion failed.', refreshError);
      }
      return;
    }
    if (post.image_path) {
      try {
        await storage.ref(post.image_path).delete();
      } catch (error) {
        console.error('Post deleted, but its photo could not be removed.', error);
        setStatus('Post deleted, but its photo could not be removed. Contact your administrator.', true);
      }
    }
    if (post.image_storage?.provider === 'backblaze') {
      try {
        await window.StaffCommunicationsPhotos.remove(currentOrganizationId, post.image_storage);
      } catch (error) {
        console.error('Post deleted, but its Backblaze photo could not be removed.', error);
        setStatus('Post deleted, but its Backblaze photo could not be removed. Contact your administrator.', true);
      }
    }
    if (idInput.value === post.id) resetForm();
    try {
      await loadPosts();
    } catch (error) {
      console.error('Post deleted, but the communication list could not be refreshed.', error);
      setStatus(error.message || 'Post deleted, but the latest posts could not be refreshed.', true);
    }
  }

  Promise.resolve(window.CMBTabSession?.prepareCompat(auth))
    .then(() => auth.onAuthStateChanged(async user => {
      currentUser = user;
      managerButton.hidden = true;
      if (!user) {
        if (managerDialog.open) managerDialog.close();
        currentProfile = null;
        currentOrganizationId = null;
        canManageCommunications = false;
        posts = [];
        managedPosts.replaceChildren();
        setStatus('Sign in to manage staff communications.');
        return;
      }

      canManageCommunications = false;
      try {
        const profileSnapshot = await db.collection('user_profiles').doc(user.uid).get();
        if (!profileSnapshot.exists) {
          setStatus('Your staff profile is not available. Contact your administrator.', true);
          return;
        }
        currentProfile = profileSnapshot.data();
        currentOrganizationId = currentProfile.organization_id;
        if (currentOrganizationId == null || String(currentOrganizationId).trim() === '') {
          setStatus('Your account is not linked to a staff organization yet.', true);
          return;
        }
        canManageCommunications = ['hr', 'admin', 'super_admin'].includes(String(currentProfile.user_type || '').toLowerCase());
        if (!canManageCommunications) {
          setStatus('Only HR and administrators can manage staff communications.');
          return;
        }
        setStatus('Loading your recent posts...');
        await loadPosts();
        managerButton.hidden = false;
        setStatus('You can publish and manage staff communications.');
      } catch (error) {
        console.error('Unable to load staff communications manager.', error);
        setStatus(error.message || 'Unable to load the manager. Please try again later.', true);
      }
    }, error => {
      console.error('Unable to check staff sign-in state.', error);
      setStatus(error.message || 'Unable to check your sign-in. Please refresh the page.', true);
    }))
    .catch(error => {
      console.error('Unable to prepare staff sign-in state.', error);
      setStatus(error.message || 'Unable to check your sign-in. Please refresh the page.', true);
    });
})();
