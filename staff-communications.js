(() => {
  const messageElement = document.getElementById('staffBulletinMessage');
  const birthdayElement = document.getElementById('birthdayShoutouts');
  const updatesElement = document.getElementById('staffUpdatesList');
  if (!messageElement || !birthdayElement || !updatesElement) return;
  if (!window.firebase || !window.HRHUB_FIREBASE_CONFIG) {
    messageElement.textContent = 'Staff communications are currently unavailable.';
    return;
  }

  const app = firebase.apps.length ? firebase.app() : firebase.initializeApp(window.HRHUB_FIREBASE_CONFIG);
  const auth = app.auth();
  const db = app.firestore();
  let stopPosts = null;
  let commentUnsubscribers = [];
  let currentUser = null;
  let currentProfile = null;
  let authGeneration = 0;

  function stopCommentSubscriptions() {
    commentUnsubscribers.forEach(unsubscribe => unsubscribe());
    commentUnsubscribers = [];
  }

  function clearPosts() {
    stopCommentSubscriptions();
    birthdayElement.replaceChildren();
    updatesElement.replaceChildren();
  }

  function showMessage(message, isError = false) {
    messageElement.textContent = message;
    messageElement.setAttribute('role', isError ? 'alert' : 'status');
  }

  function formatDate(value) {
    const date = value && typeof value.toDate === 'function' ? value.toDate() : value ? new Date(value) : null;
    return date && !Number.isNaN(date.getTime())
      ? new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', year: 'numeric' }).format(date)
      : '';
  }

  function hasBackblazePhoto(post) {
    return post.image_storage && post.image_storage.provider === 'backblaze';
  }

  function createPhotoImage(post, alt) {
    const image = document.createElement('img');
    image.className = 'birthday-photo';
    image.alt = alt;
    image.loading = 'lazy';
    if (post.image_url) {
      image.src = post.image_url;
    } else {
      image.classList.remove('birthday-photo');
      image.className = 'bulletin-photo';
    }
    return image;
  }

  function loadBackblazePhoto(post, image, placeholder) {
    const photoService = window.StaffCommunicationsPhotos;
    if (!photoService) {
      placeholder.textContent = 'Photo service unavailable';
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
      console.error('Unable to load staff communication photo.', error);
      if (placeholder.isConnected) placeholder.textContent = 'Photo unavailable';
    });
  }

  function createBirthdayFrame(post) {
    const frame = document.createElement('div');
    frame.className = 'birthday-photo-frame';
    if (post.image_url) {
      const image = createPhotoImage(post, `Birthday celebration for ${post.title || 'a colleague'}`);
      frame.append(image);
    } else if (hasBackblazePhoto(post)) {
      const placeholder = document.createElement('span');
      placeholder.className = 'birthday-photo-placeholder';
      placeholder.textContent = 'Loading photo...';
      frame.append(placeholder);
      loadBackblazePhoto(post, createPhotoImage(post, `Birthday celebration for ${post.title || 'a colleague'}`), placeholder);
    } else {
      const placeholder = document.createElement('span');
      placeholder.className = 'birthday-photo-placeholder';
      placeholder.textContent = 'Birthday wishes';
      frame.append(placeholder);
    }
    return frame;
  }

  function createAnnouncementImage(post) {
    if (post.image_url) return createPhotoImage(post, 'Staff announcement');
    if (!hasBackblazePhoto(post)) return null;
    const placeholder = document.createElement('div');
    placeholder.className = 'bulletin-image-placeholder';
    placeholder.textContent = 'Loading photo...';
    loadBackblazePhoto(post, createPhotoImage(post, 'Staff announcement'), placeholder);
    return placeholder;
  }

  function createBirthdayEmptyCard(message) {
    const card = document.createElement('article');
    card.className = 'bulletin-card birthday-card birthday-card-empty';
    card.append(createBirthdayFrame({}));
    const copy = document.createElement('div');
    copy.className = 'bulletin-card-copy birthday-card-copy';
    const kind = document.createElement('span');
    kind.className = 'bulletin-card-type';
    kind.textContent = 'Birthday shoutouts';
    const title = document.createElement('h4');
    title.textContent = 'Celebrate our people';
    const caption = document.createElement('p');
    caption.textContent = message;
    copy.append(kind, title, caption);
    card.append(copy);
    return card;
  }

  function createBirthdayComments(post) {
    const section = document.createElement('section');
    section.className = 'birthday-comments';
    const heading = document.createElement('div');
    heading.className = 'birthday-comments-heading';
    const title = document.createElement('h5');
    title.textContent = 'Birthday wishes';
    const latest = document.createElement('span');
    latest.textContent = 'Latest wishes';
    heading.append(title, latest);

    const list = document.createElement('div');
    list.className = 'birthday-comment-list';
    list.setAttribute('aria-live', 'polite');
    const feedback = document.createElement('p');
    feedback.className = 'birthday-comment-feedback';

    const form = document.createElement('form');
    form.className = 'birthday-comment-form';
    const input = document.createElement('input');
    input.className = 'birthday-comment-input';
    input.type = 'text';
    input.maxLength = 500;
    input.required = true;
    input.autocomplete = 'off';
    input.setAttribute('aria-label', 'Write a birthday wish');
    input.placeholder = 'Write a birthday wish...';
    const submit = document.createElement('button');
    submit.className = 'birthday-comment-submit';
    submit.type = 'submit';
    submit.textContent = 'Post wish';
    const cancel = document.createElement('button');
    cancel.className = 'birthday-comment-cancel';
    cancel.type = 'button';
    cancel.textContent = 'Cancel';
    cancel.hidden = true;
    form.append(input, submit, cancel);

    let editingCommentId = null;
    function resetForm() {
      editingCommentId = null;
      input.value = '';
      submit.textContent = 'Post wish';
      cancel.hidden = true;
    }

    function beginEdit(commentId, text) {
      editingCommentId = commentId;
      input.value = text;
      submit.textContent = 'Save wish';
      cancel.hidden = false;
      input.focus();
    }

    cancel.addEventListener('click', resetForm);
    form.addEventListener('submit', async event => {
      event.preventDefault();
      const user = auth.currentUser;
      const profile = currentProfile;
      const text = input.value.trim();
      if (!user || !profile) {
        feedback.textContent = 'Sign in with your staff account to post a wish.';
        feedback.classList.add('error');
        return;
      }
      if (!text) {
        input.focus();
        return;
      }
      if (String(profile.organization_id) !== String(post.organization_id)) {
        feedback.textContent = "Your account is not part of this post's organization.";
        feedback.classList.add('error');
        return;
      }

      const authorName = String(profile.name || user.displayName || user.email || '').trim();
      if (!authorName || authorName.length > 120) {
        feedback.textContent = 'Your staff profile needs a valid display name before you can post.';
        feedback.classList.add('error');
        return;
      }

      submit.disabled = true;
      cancel.disabled = true;
      feedback.textContent = editingCommentId ? 'Saving your wish...' : 'Posting your wish...';
      feedback.classList.remove('error');
      try {
        const comments = db.collection('staff_communications').doc(post.id).collection('comments');
        if (editingCommentId) {
          await comments.doc(editingCommentId).update({
            text,
            updated_at: firebase.firestore.FieldValue.serverTimestamp()
          });
          feedback.textContent = 'Your wish was updated.';
        } else {
          await comments.add({
            author_uid: user.uid,
            author_name: authorName,
            text,
            created_at: firebase.firestore.FieldValue.serverTimestamp()
          });
          feedback.textContent = 'Your wish was posted.';
        }
        resetForm();
      } catch (error) {
        console.error('Unable to save birthday wish.', error);
        feedback.textContent = error.message || 'Unable to save your wish. Please try again.';
        feedback.classList.add('error');
      } finally {
        submit.disabled = false;
        cancel.disabled = false;
      }
    });

    section.append(heading, list, feedback, form);
    return { section, list, feedback, beginEdit };
  }

  function renderBirthdayComments(snapshot, commentUi, post) {
    commentUi.list.replaceChildren();
    if (snapshot.empty) {
      const empty = document.createElement('p');
      empty.className = 'birthday-comment-empty';
      empty.textContent = 'Be the first to leave a birthday wish.';
      commentUi.list.append(empty);
      return;
    }

    const user = auth.currentUser;
    const managers = ['hr', 'admin', 'super_admin'];
    const isManager = currentProfile && managers.includes(String(currentProfile.user_type || '').toLowerCase());
    snapshot.docs.forEach(commentSnapshot => {
      const comment = commentSnapshot.data();
      const row = document.createElement('article');
      row.className = 'birthday-comment';
      const header = document.createElement('div');
      header.className = 'birthday-comment-header';
      const author = document.createElement('strong');
      author.textContent = comment.author_name || 'Staff member';
      const time = document.createElement('time');
      const dateText = formatDate(comment.created_at);
      time.textContent = dateText || 'Just now';
      if (comment.created_at && typeof comment.created_at.toDate === 'function') {
        time.dateTime = comment.created_at.toDate().toISOString();
      }
      header.append(author, time);

      const text = document.createElement('p');
      text.className = 'birthday-comment-text';
      text.textContent = comment.text || '';
      row.append(header, text);

      if (user && (comment.author_uid === user.uid || isManager)) {
        const actions = document.createElement('div');
        actions.className = 'birthday-comment-actions';
        const edit = document.createElement('button');
        edit.type = 'button';
        edit.textContent = 'Edit';
        edit.addEventListener('click', () => commentUi.beginEdit(commentSnapshot.id, comment.text || ''));
        const remove = document.createElement('button');
        remove.type = 'button';
        remove.textContent = 'Delete';
        remove.addEventListener('click', async () => {
          if (!window.confirm('Delete this birthday wish?')) return;
          remove.disabled = true;
          try {
            await db.collection('staff_communications').doc(post.id)
              .collection('comments').doc(commentSnapshot.id).delete();
            commentUi.feedback.textContent = 'The wish was deleted.';
            commentUi.feedback.classList.remove('error');
          } catch (error) {
            console.error('Unable to delete birthday wish.', error);
            commentUi.feedback.textContent = error.message || 'Unable to delete this wish. Please try again.';
            commentUi.feedback.classList.add('error');
            remove.disabled = false;
          }
        });
        actions.append(edit, remove);
        row.append(actions);
      }
      commentUi.list.append(row);
    });
  }

  function subscribeToBirthdayComments(post, commentUi) {
    const unsubscribe = db.collection('staff_communications').doc(post.id).collection('comments')
      .orderBy('created_at', 'desc')
      .limit(10)
      .onSnapshot(
        snapshot => renderBirthdayComments(snapshot, commentUi, post),
        error => {
          console.error('Unable to load birthday wishes.', error);
          commentUi.feedback.textContent = error.message || 'Unable to load birthday wishes.';
          commentUi.feedback.classList.add('error');
        }
      );
    commentUnsubscribers.push(unsubscribe);
  }

  function renderGroup(posts, container, emptyMessage, birthdayEmptyState = false) {
    container.replaceChildren();
    if (!posts.length) {
      if (birthdayEmptyState) {
        container.append(createBirthdayEmptyCard(emptyMessage));
        return;
      }
      const empty = document.createElement('p');
      empty.className = 'feed-message';
      empty.textContent = emptyMessage;
      container.append(empty);
      return;
    }

    posts.forEach(post => {
      const card = document.createElement('article');
      const isBirthday = post.type === 'birthday';
      card.className = `bulletin-card${isBirthday ? ' birthday-card' : ''}`;
      const commentUi = isBirthday ? createBirthdayComments(post) : null;
      if (isBirthday) {
        card.append(createBirthdayFrame(post));
      } else {
        const image = createAnnouncementImage(post);
        if (image) card.append(image);
        else card.classList.add('without-image');
      }

      const copy = document.createElement('div');
      copy.className = `bulletin-card-copy${isBirthday ? ' birthday-card-copy' : ''}`;
      const kind = document.createElement('span');
      kind.className = 'bulletin-card-type';
      kind.textContent = post.type === 'birthday' ? 'Birthday' : 'Announcement';
      const title = document.createElement('h4');
      title.textContent = post.type === 'birthday' ? `Happy birthday, ${post.title}!` : post.title;
      const caption = document.createElement('p');
      caption.textContent = post.caption || '';
      copy.append(kind, title, caption);
      const dateText = formatDate(post.published_at);
      if (dateText) {
        const date = document.createElement('time');
        date.textContent = dateText;
        copy.append(date);
      }
      card.append(copy);
      if (commentUi) card.append(commentUi.section);
      container.append(card);
      if (commentUi) subscribeToBirthdayComments(post, commentUi);
    });
  }

  function renderPosts(snapshot) {
    if (!currentUser) return;
    stopCommentSubscriptions();
    const publishedPosts = snapshot.docs.map(documentSnapshot => ({
      id: documentSnapshot.id,
      ...documentSnapshot.data()
    }));
    const birthdayPosts = publishedPosts.filter(post => post.type === 'birthday').slice(0, 3);
    const updates = publishedPosts.filter(post => post.type === 'announcement').slice(0, 5);
    renderGroup(birthdayPosts, birthdayElement, 'No birthday shoutouts yet.', true);
    renderGroup(updates, updatesElement, 'No staff updates yet.');
    showMessage('');
  }

  async function handleSignedInUser(user) {
    const generation = ++authGeneration;
    currentUser = user;
    currentProfile = null;
    if (stopPosts) {
      stopPosts();
      stopPosts = null;
    }
    clearPosts();
    if (!user) {
      showMessage('Sign in to view updates for CMBank staff.');
      return;
    }

    try {
      const profileSnapshot = await db.collection('user_profiles').doc(user.uid).get();
      if (generation !== authGeneration) return;
      if (!profileSnapshot.exists) {
        showMessage('Your staff profile is not available. Contact your administrator.', true);
        return;
      }
      const profile = profileSnapshot.data();
      currentProfile = profile;
      const organizationId = profile.organization_id;
      if (organizationId == null || String(organizationId).trim() === '') {
        showMessage('Your account is not linked to a staff organization yet.', true);
        return;
      }
      const query = db.collection('staff_communications')
        .where('organization_id', '==', organizationId)
        .where('status', '==', 'published')
        .orderBy('published_at', 'desc')
        .limit(30);
      stopPosts = query.onSnapshot(renderPosts, error => {
        if (generation !== authGeneration) return;
        console.error('Unable to load staff communications.', error);
        showMessage(error.message || 'Unable to load staff updates. Please try again later.', true);
      });
    } catch (error) {
      if (generation !== authGeneration) return;
      console.error('Unable to initialize staff communications.', error);
      showMessage(error.message || 'Unable to load staff updates. Please try again later.', true);
    }
  }

  Promise.resolve(window.CMBTabSession?.prepareCompat(auth))
    .then(() => auth.onAuthStateChanged(handleSignedInUser, error => {
      console.error('Unable to check staff sign-in state.', error);
      showMessage(error.message || 'Unable to check your sign-in. Please refresh the page.', true);
    }))
    .catch(error => {
      console.error('Unable to prepare staff sign-in state.', error);
      showMessage(error.message || 'Unable to check your sign-in. Please refresh the page.', true);
    });
})();
