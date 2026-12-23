(() => {
  'use strict';
  const app = firebase.apps.length ? firebase.app() : firebase.initializeApp(window.HRHUB_FIREBASE_CONFIG);
  const auth = app.auth();
  const authReady = window.CMBTabSession.prepareCompat(auth);
  const callable = app.functions().httpsCallable('fmsApi', { timeout: 120000 });
  const fileCallable = app.functions().httpsCallable('fmsFiles', { timeout: 120000 });
  const $ = id => document.getElementById(id);
  let departments = [], chosen = null, current = null, token = '', path = [], entries = [], cursor = null, busy = false, expiryTimer;
  let inTrash = false, selected = new Set(), anchorId = null, history = [[]], historyIndex = 0, dragIds = [], previewUrl = '', previewEntry = null, movePath = [], moveItems = [];
  const prefs = (() => { try { return JSON.parse(localStorage.getItem('fms.view') || '{}'); } catch { return {}; } })();
  let sortKey = ['name','date','type','size'].includes(prefs.sortKey) ? prefs.sortKey : 'name', sortAsc = prefs.sortAsc !== false, viewMode = prefs.viewV2 && ['details','list','small','large'].includes(prefs.viewMode) ? prefs.viewMode : 'small';
  const savePrefs = () => { try { localStorage.setItem('fms.view', JSON.stringify({ sortKey, sortAsc, viewMode, viewV2: true })); } catch {} };
  const parentId = () => path.at(-1)?.id || null;
  let maxFileBytes = 10 * 1024 * 1024;
  const maxFileText = () => +(maxFileBytes / 1048576).toFixed(1) + ' MB';
  const hintText = () => inTrash ? 'Items in the Recycle bin can be restored to their original folder.' : parentId() ? 'Maximum file size: ' + maxFileText() + '. Drag files here to upload, or drag items onto a folder to move them.' : 'Open a folder to upload files. Maximum file size: ' + maxFileText() + '.';
  const store = { get(key, fallback) { try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; } }, set(key, value) { try { localStorage.setItem(key, JSON.stringify(value)); } catch {} } };
  let userKey = 'anon', treeCache = new Map(), treeExpanded = new Set(), treeGen = 0, insightTimer, uploadHideTimer, thumbActive = 0;
  const thumbUrls = new Map(), thumbWaiting = [];
  function removeToast(node) { node.classList.add('leaving'); setTimeout(() => node.remove(), 180); }
  function showToast(text, kind = 'ok', progress = false) {
    const box = $('toasts');
    [...box.children].filter(node => node.dataset.text === text).forEach(node => node.remove());
    while (box.children.length >= 4) box.firstElementChild.remove();
    const node = document.createElement('div'); node.className = 'toast ' + kind; node.dataset.text = text; node.setAttribute('role', kind === 'error' ? 'alert' : 'status');
    if (progress) node.dataset.progress = '1';
    const mark = document.createElement('span'); mark.className = 'toast-mark'; mark.textContent = progress ? '…' : kind === 'error' ? '!' : '✓';
    const message = document.createElement('span'); message.className = 'toast-text'; message.textContent = text;
    const close = document.createElement('button'); close.type = 'button'; close.className = 'toast-close'; close.setAttribute('aria-label', 'Dismiss'); close.textContent = '×'; close.onclick = () => removeToast(node);
    node.append(mark, message, close); box.append(node);
    setTimeout(() => { if (node.isConnected) removeToast(node); }, progress ? 30000 : kind === 'error' ? 8000 : 5000);
  }
  function splash(visible, title, message) {
    if(title) $('splashTitle').textContent = title;
    if(message) $('splashMessage').textContent = message;
    $('splash').hidden = !visible;
    document.querySelector('main').inert = visible;
    document.querySelector('header').inert = visible;
    document.body.classList.toggle('fms-opening', visible);
  }
  const pauseForSplash = () => new Promise(resolve => setTimeout(resolve, matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 900));
  const departmentThemes = [['#2f8f5b','#e4f5ea'],['#2f6fb5','#e3eefb'],['#d08a1e','#fdf0d8'],['#8a4fb3','#f2e6fa'],['#169a9f','#ddf4f4'],['#d9534f','#fde8e6'],['#c2487f','#fbe4ef']];
  const icon0 = department => departmentThemes[Array.from(department.name).reduce((total, char) => total + char.codePointAt(0), 0) % departmentThemes.length];
  function departmentIcon(department) {
    const icon = document.createElement('span'); icon.className = 'department-icon'; icon.setAttribute('aria-hidden','true');
    const hash = Array.from(department.name).reduce((total, char) => total + char.codePointAt(0), 0);
    const [color, tint] = departmentThemes[hash % departmentThemes.length];
    icon.style.setProperty('--department-color', color); icon.style.setProperty('--department-tint', tint);
    icon.innerHTML = '<svg viewBox="0 0 48 48" fill="none"><path d="M8 39V14l16-6 16 6v25H8Z"/><path d="M20 39V28h8v11M16 19h3m10 0h3m-16 5h3m10 0h3"/></svg>';
    const initials = document.createElement('span'); initials.className = 'department-initials';
    const words = department.name.trim().split(/\s+/u);
    initials.textContent = (words.length > 1 ? words.slice(0,2).map(word => Array.from(word)[0]).join('') : Array.from(words[0]).slice(0,2).join('')).toLocaleUpperCase();
    icon.append(initials); return icon;
  }
  const call = async (action, data = {}) => {
    const transfer = ['upload','download'].includes(action);
    try { return (await (transfer ? fileCallable : callable)({ action, departmentId: current?.id, token, ...data })).data; }
    catch(error) {
      if (transfer && ['functions/internal','functions/unavailable','functions/not-found'].includes(error.code)) error.message = 'File transfer is unavailable. Support must check the Backblaze configuration and deploy the FMS file service.';
      throw error;
    }
  };
  function errorText(error) { return error.code === 'functions/not-found' ? 'File Management is not available yet. Contact Support.' : error.message || 'Unable to complete this action. Please try again.'; }
  function setBusy(value) {
    busy = value;
    document.querySelectorAll('button').forEach(button => button.disabled = value);
    if (!value) updateCommands();
  }
  function handleError(error) {
    if (['functions/permission-denied', 'functions/unauthenticated'].includes(error.code) && current) lockLocal();
    showToast(errorText(error), 'error');
  }
  function lockLocal() {
    lastQuotaLevel = 0; $('quotaWarning').hidden = true;
    try { sessionStorage.removeItem('fms.session'); } catch {}
    clearTimeout(expiryTimer); current = null; token = ''; path = []; entries = []; cursor = null;
    inTrash = false; selected = new Set(); anchorId = null; history = [[]]; historyIndex = 0; $('entrySearch').value = '';
    closePreview(); closeMenu(); ['renameDialog','moveDialog'].forEach(id => $(id).close());
    $('entries').replaceChildren(); $('grid').replaceChildren(); $('workspace').hidden = true; $('departmentView').hidden = false;
    $('folderDialog').close(); $('fileInput').value = ''; $('uploadStatus').hidden = true;
    clearTimeout(insightTimer); clearTimeout(uploadHideTimer); treeCache.clear(); treeExpanded.clear(); treeGen++; thumbWaiting.length = 0;
    thumbUrls.forEach(url => URL.revokeObjectURL(url)); thumbUrls.clear(); $('insights').hidden = true; $('tree').replaceChildren(); $('toasts').replaceChildren(); $('helpDialog').close();
    if (departments.length) renderDepartments();
  }
  async function loadDepartments() {
    $('pageMessage').textContent = '';
    const result = await call('departments'); departments = result.departments; renderDepartments();
  }
  const pinned = () => store.get('fms.pins.' + userKey, []);
  const recentIds = () => store.get('fms.recent.' + userKey, []);
  const initialsOf = name => { const words = name.trim().split(/\s+/u); return (words.length > 1 ? words.slice(0, 2).map(word => Array.from(word)[0]).join('') : Array.from(words[0]).slice(0, 2).join('')).toLocaleUpperCase(); };
  function openPassword(department) { if (busy) return; chosen = department; $('passwordTitle').textContent = department.name; $('passwordDepartmentIcon').replaceChildren(departmentIcon(department)); $('passwordForm').reset(); $('passwordMessage').textContent = ''; $('passwordDialog').showModal(); $('departmentPassword').focus(); }
  function themeNode(node, department) { const [color, tint] = icon0(department); node.style.setProperty('--department-color', color); node.style.setProperty('--department-tint', tint); }
  function departmentSkeleton() {
    const box = $('departments'); box.setAttribute('aria-busy', 'true');
    box.replaceChildren(...Array.from({ length: 6 }, () => { const tile = document.createElement('div'); tile.className = 'tile skeleton'; return tile; }));
  }
  function renderWelcome(user) {
    const raw = (user.displayName || (user.email || '').split('@')[0] || 'there').replace(/[._-]+/g, ' ').trim() || 'there';
    const first = raw.split(/\s+/)[0], hour = new Date().getHours();
    $('welcomeLine').textContent = (hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening') + ', ' + first.charAt(0).toLocaleUpperCase() + first.slice(1);
    $('welcomeDate').textContent = new Date().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
    $('welcomeAvatar').textContent = raw.split(/\s+/).slice(0, 2).map(word => Array.from(word)[0] || '').join('').toLocaleUpperCase();
  }
  function renderRecents(term) {
    const box = $('recentDepartments'); box.replaceChildren();
    const items = recentIds().map(id => departments.find(item => item.id === id)).filter(Boolean);
    box.hidden = !items.length || !!term; if (box.hidden) return;
    const label = document.createElement('span'); label.className = 'recent-label'; label.textContent = 'Recently opened'; box.append(label);
    items.forEach(department => {
      const chip = document.createElement('button'); chip.type = 'button'; chip.className = 'recent-chip'; themeNode(chip, department); chip.setAttribute('aria-label', 'Reopen ' + department.name);
      const dot = document.createElement('span'); dot.className = 'recent-dot'; dot.textContent = initialsOf(department.name);
      const name = document.createElement('span'); name.textContent = department.name; chip.append(dot, name); chip.onclick = () => openPassword(department); box.append(chip);
    });
  }
  const starSvg = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m12 3 2.7 5.6 6.1.8-4.5 4.2 1.1 6.1L12 16.8 6.6 19.7l1.1-6.1L3.2 9.4l6.1-.8Z"/></svg>';
  function renderDepartments() {
    const box = $('departments'); box.replaceChildren(); box.setAttribute('aria-busy', 'false');
    const term = $('departmentSearch').value.trim().toLowerCase(), pins = pinned();
    departments.filter(item => item.name.toLowerCase().includes(term)).sort((a, b) => (pins.includes(b.id) - pins.includes(a.id)) || a.name.localeCompare(b.name)).forEach(department => {
      const isPinned = pins.includes(department.id);
      const tile = document.createElement('div'); tile.className = 'tile' + (isPinned ? ' pinned' : '');
      const button = document.createElement('button'); button.className = 'department-card'; themeNode(button, department);
      const text = document.createElement('span'); text.className = 'department-card-label'; const title = document.createElement('strong'); title.textContent = department.name;
      const hint = document.createElement('small'); hint.textContent = 'Open department →'; text.append(title, hint); button.append(departmentIcon(department), text);
      button.setAttribute('aria-label', 'Open ' + department.name + ' department'); button.onclick = () => openPassword(department);
      const pin = document.createElement('button'); pin.type = 'button'; pin.className = 'pin'; pin.innerHTML = starSvg;
      pin.setAttribute('aria-label', isPinned ? 'Unpin' : 'Pin to top'); pin.setAttribute('aria-pressed', String(isPinned)); pin.title = (isPinned ? 'Unpin ' : 'Pin ') + department.name;
      pin.onclick = () => { store.set('fms.pins.' + userKey, isPinned ? pinned().filter(id => id !== department.id) : [department.id, ...pinned()]); renderDepartments(); };
      tile.append(button, pin); box.append(tile);
    });
    const shownCount = box.childElementCount; $('departmentCount').textContent = departments.length ? (term ? shownCount + ' of ' : '') + departments.length + (departments.length === 1 ? ' department' : ' departments') : '';
    if (!shownCount) { const empty = document.createElement('p'); empty.className = 'dept-empty'; empty.textContent = departments.length ? 'No departments match your search.' : 'No departments are available yet. Contact Support.'; box.append(empty); }
    renderRecents(term);
  }
  const size = bytes => bytes >= 1024 * 1024 ? (bytes / (1024 * 1024)).toFixed(1) + ' MB' : Math.max(1, Math.ceil(bytes / 1024)) + ' KB';
  const notify = (text, ok = true) => { if (!text) { document.querySelectorAll('#toasts [data-progress]').forEach(removeToast); return; } showToast(text, ok ? 'ok' : 'error', text.endsWith('…')); };
  const ext = name => { const dot = name.lastIndexOf('.'); return dot > 0 ? name.slice(dot + 1).toLowerCase() : ''; };
  const typeLabel = entry => entry.type === 'folder' ? 'File folder' : ext(entry.name) ? ext(entry.name).toUpperCase() + ' file' : 'File';
  const kinds = {
    image: ['png','jpg','jpeg','gif','webp','bmp','svg'], pdf: ['pdf'], text: ['txt','csv','json','md','log','xml'], audio: ['mp3','wav','ogg','m4a'], video: ['mp4','webm'],
    doc: ['doc','docx','rtf','odt'], sheet: ['xls','xlsx','ods'], slide: ['ppt','pptx','odp'], archive: ['zip','rar','7z','gz','tar']
  };
  const mimes = { png:'image/png', jpg:'image/jpeg', jpeg:'image/jpeg', gif:'image/gif', webp:'image/webp', bmp:'image/bmp', svg:'image/svg+xml', pdf:'application/pdf', mp3:'audio/mpeg', wav:'audio/wav', ogg:'audio/ogg', m4a:'audio/mp4', mp4:'video/mp4', webm:'video/webm' };
  const kindOf = name => Object.keys(kinds).find(kind => kinds[kind].includes(ext(name))) || '';
  const previewKind = name => ['image','pdf','text','audio','video'].includes(kindOf(name)) ? kindOf(name) : '';
  const folderSvg = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2 7a2 2 0 0 1 2-2h5l2 2.5h9a2 2 0 0 1 2 2V18a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2Z" fill="#f0b43a"/><path d="M2 10.5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2V18a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2Z" fill="#f9d36e"/></svg>';
  function iconEl(entry) {
    const icon = document.createElement('span'); icon.className = 'entry-icon'; icon.setAttribute('aria-hidden', 'true');
    if (entry.type === 'folder') { icon.classList.add('is-folder'); icon.innerHTML = folderSvg; return icon; }
    icon.classList.add('is-file'); icon.dataset.kind = kindOf(entry.name) || 'file';
    const badge = document.createElement('span'); badge.className = 'ext'; badge.textContent = (ext(entry.name) || 'file').slice(0, 4).toUpperCase(); icon.append(badge); return icon;
  }
  const thumbObserver = 'IntersectionObserver' in window ? new IntersectionObserver(items => items.forEach(item => { if (item.isIntersecting) { thumbObserver.unobserve(item.target); loadThumb(item.target); } }), { rootMargin: '120px' }) : null;
  function showThumb(el, url) {
    const icon = el.querySelector('.entry-icon'); if (!icon || !el.isConnected) return;
    const img = document.createElement('img'); img.className = 'thumb'; img.alt = ''; img.src = url; icon.replaceWith(img);
  }
  function attachThumb(el, entry) {
    if (viewMode !== 'large' || entry.type !== 'file' || kindOf(entry.name) !== 'image' || ext(entry.name) === 'svg' || entry.size > 1.5 * 1024 * 1024) return;
    el._thumbEntry = entry; const cached = thumbUrls.get(entry.id);
    if (cached) showThumb(el, cached); else thumbObserver?.observe(el);
  }
  async function loadThumb(el) {
    if (thumbActive >= 2) { thumbWaiting.push(el); return; }
    thumbActive++;
    try {
      const entry = el._thumbEntry;
      if (entry && current && el.isConnected) { const { name, bytes } = await fetchFile(entry); const url = URL.createObjectURL(new Blob([bytes], { type: mimes[ext(name)] || 'image/png' })); if (current) { thumbUrls.set(entry.id, url); showThumb(el, url); } else URL.revokeObjectURL(url); }
    } catch {} finally { thumbActive--; const next = thumbWaiting.shift(); if (next?.isConnected) loadThumb(next); }
  }
  const emptyArt = {
    folder: '<svg viewBox="0 0 96 96" fill="none"><rect x="14" y="30" width="68" height="46" rx="9" fill="#dcecd5"/><path d="M14 38a9 9 0 0 1 9-9h13l8 8h29a9 9 0 0 1 9 9v2H14Z" fill="#b9d8ae"/><rect x="14" y="42" width="68" height="34" rx="9" fill="#f3f9ef" stroke="#a9cd9d" stroke-width="2"/><path d="M40 59h16M48 51v16" stroke="#6fa468" stroke-width="3" stroke-linecap="round"/></svg>',
    trash: '<svg viewBox="0 0 96 96" fill="none"><path d="M28 36h40l-3 38a6 6 0 0 1-6 5H37a6 6 0 0 1-6-5Z" fill="#f3f9ef" stroke="#a9cd9d" stroke-width="2"/><rect x="24" y="28" width="48" height="8" rx="4" fill="#b9d8ae"/><path d="M40 28v-4a4 4 0 0 1 4-4h8a4 4 0 0 1 4 4v4M42 46v22M54 46v22" stroke="#6fa468" stroke-width="3" stroke-linecap="round"/></svg>',
    search: '<svg viewBox="0 0 96 96" fill="none"><circle cx="42" cy="42" r="22" fill="#f3f9ef" stroke="#a9cd9d" stroke-width="3"/><path d="m58 58 18 18" stroke="#6fa468" stroke-width="6" stroke-linecap="round"/><path d="M34 42h16" stroke="#b9d8ae" stroke-width="3" stroke-linecap="round"/></svg>'
  };
  function emptyState(kind, title, hint) {
    const box = document.createElement('div'); box.className = 'empty-state'; box.innerHTML = emptyArt[kind];
    const heading = document.createElement('strong'); heading.textContent = title; const text = document.createElement('span'); text.textContent = hint; box.append(heading, text); return box;
  }
  const dateText = value => value ? new Date(value).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' }) : '';
  let shown = [];
  function visibleEntries() {
    const term = $('entrySearch').value.trim().toLowerCase();
    const direction = sortAsc ? 1 : -1;
    const compareName = (a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' });
    return entries.filter(item => ['folder','file'].includes(item.type) && item.name.toLowerCase().includes(term)).sort((a, b) => {
      if (a.type !== b.type) return a.type === 'folder' ? -1 : 1;
      let result = 0;
      if (sortKey === 'date') result = String(a.updatedAt || '').localeCompare(String(b.updatedAt || ''));
      else if (sortKey === 'size') result = (a.size || 0) - (b.size || 0);
      else if (sortKey === 'type') result = typeLabel(a).localeCompare(typeLabel(b));
      else result = compareName(a, b);
      return result * direction || compareName(a, b);
    });
  }
  const selectedEntries = () => entries.filter(item => selected.has(item.id));
  function updateCommands() {
    const picked = selectedEntries(), one = picked.length === 1 ? picked[0] : null, files = picked.filter(item => item.type === 'file');
    const set = (id, disabled) => { $(id).disabled = busy || disabled; };
    set('newFolder', inTrash); set('uploadFiles', inTrash || !parentId());
    set('cmdOpen', !one); set('cmdPreview', !one || one.type !== 'file'); set('cmdDownload', !files.length);
    set('cmdRename', !one); set('cmdMove', !picked.length); set('cmdDelete', !picked.length); set('cmdRestore', !picked.length);
    set('navBack', historyIndex <= 0); set('navForward', historyIndex >= history.length - 1); set('navUp', inTrash || !path.length);
    ['cmdOpen','cmdPreview','cmdDownload','cmdRename','cmdMove','cmdDelete','newFolder','uploadFiles'].forEach(id => { $(id).hidden = inTrash; });
    $('cmdRestore').hidden = !inTrash;
    $('toggleTrash').textContent = inTrash ? 'Back to files' : 'Recycle bin'; $('toggleTrash').setAttribute('aria-pressed', String(inTrash));
    $('folderHint').textContent = hintText();
    const total = picked.reduce((sum, item) => sum + (item.type === 'file' ? item.size || 0 : 0), 0);
    $('statusBar').textContent = `${shown.length} item${shown.length === 1 ? '' : 's'}` + (cursor ? ' (more available – use Load more)' : '') + (picked.length ? ` · ${picked.length} selected${total ? ' (' + size(total) + ')' : ''}` : '');
  }
  function syncSelection() {
    document.querySelectorAll('#entries [data-id], #grid [data-id]').forEach(el => { const on = selected.has(el.dataset.id); el.classList.toggle('selected', on); el.setAttribute('aria-selected', String(on)); });
    updateCommands();
  }
  function select(entry, event) {
    if (event.shiftKey && anchorId) {
      const from = shown.findIndex(item => item.id === anchorId), to = shown.findIndex(item => item.id === entry.id);
      if (from >= 0 && to >= 0) selected = new Set(shown.slice(Math.min(from, to), Math.max(from, to) + 1).map(item => item.id));
    } else if (event.ctrlKey || event.metaKey) { selected.has(entry.id) ? selected.delete(entry.id) : selected.add(entry.id); anchorId = entry.id; }
    else { selected = new Set([entry.id]); anchorId = entry.id; }
    syncSelection();
  }
  const folderPath = entry => [...path, { id: entry.id, name: entry.name }];
  function openEntry(entry) {
    if (busy) return;
    if (inTrash) { notify('Restore this item first to open it.', false); return; }
    if (entry.type === 'folder') navigate(folderPath(entry));
    else if (previewKind(entry.name)) preview(entry); else download([entry]);
  }
  function canDropOn(targetId) { const items = dragIds.map(id => entries.find(item => item.id === id)).filter(Boolean); return items.length && !items.some(item => item.id === targetId) && (targetId || items.every(item => item.type === 'folder')); }
  function wireDrop(el, targetId) {
    el.addEventListener('dragover', event => { if (!dragIds.length || !canDropOn(targetId)) return; event.preventDefault(); event.dataTransfer.dropEffect = 'move'; el.classList.add('drop-target'); });
    el.addEventListener('dragleave', () => el.classList.remove('drop-target'));
    el.addEventListener('drop', event => { if (!dragIds.length) return; event.preventDefault(); event.stopPropagation(); el.classList.remove('drop-target'); if (canDropOn(targetId)) moveEntries(dragIds.map(id => entries.find(item => item.id === id)), targetId); dragIds = []; });
  }
  function wireEntry(el, entry) {
    el.dataset.id = entry.id; el.tabIndex = -1; el.setAttribute('aria-selected', String(selected.has(entry.id))); el.classList.toggle('selected', selected.has(entry.id));
    el.onclick = event => { event.stopPropagation(); closeMenu(); select(entry, event); };
    el.ondblclick = () => openEntry(entry);
    el.oncontextmenu = event => { event.preventDefault(); event.stopPropagation(); if (!selected.has(entry.id)) { selected = new Set([entry.id]); anchorId = entry.id; syncSelection(); } showMenu(event.clientX, event.clientY, false); };
    if (!inTrash) {
      el.draggable = true;
      el.addEventListener('dragstart', event => { if (!selected.has(entry.id)) { selected = new Set([entry.id]); syncSelection(); } dragIds = [...selected]; event.dataTransfer.setData('text/plain', entry.name); event.dataTransfer.effectAllowed = 'move'; });
      el.addEventListener('dragend', () => { dragIds = []; document.querySelectorAll('.drop-target').forEach(node => node.classList.remove('drop-target')); });
      if (entry.type === 'folder') wireDrop(el, entry.id);
    }
  }
  function nameParts(entry) {
    const icon = iconEl(entry);
    const label = document.createElement('span'); label.className = 'entry-label'; label.textContent = entry.name; label.title = entry.name;
    return [icon, label];
  }
  function renderEntries() {
    $('breadcrumbs').replaceChildren();
    const crumbs = inTrash ? [{ id: null, name: 'All folders' }, { id: null, name: 'Recycle bin' }] : [{ id: null, name: 'All folders' }, ...path];
    crumbs.forEach((folder, index) => {
      const button = document.createElement('button'); button.textContent = folder.name; button.disabled = busy;
      const last = index === crumbs.length - 1;
      if (last) button.setAttribute('aria-current', 'page');
      button.onclick = () => navigate(path.slice(0, inTrash ? 0 : index));
      if (!inTrash && !last) wireDrop(button, index === 0 ? null : path[index - 1].id);
      $('breadcrumbs').append(button);
    });
    shown = visibleEntries(); selected = new Set([...selected].filter(id => shown.some(item => item.id === id)));
    const details = viewMode === 'details';
    $('detailsWrap').hidden = !details; $('grid').hidden = details; $('grid').className = 'entry-grid view-' + viewMode;
    document.querySelectorAll('th[data-sort]').forEach(th => { const active = th.dataset.sort === sortKey; th.setAttribute('aria-sort', active ? (sortAsc ? 'ascending' : 'descending') : 'none'); th.dataset.arrow = active ? (sortAsc ? '▲' : '▼') : ''; });
    $('entries').replaceChildren(); $('grid').replaceChildren();
    shown.forEach(entry => {
      if (details) {
        const tr = document.createElement('tr'); wireEntry(tr, entry);
        const nameCell = document.createElement('td'); nameCell.className = 'name-cell'; nameCell.append(...nameParts(entry)); tr.append(nameCell);
        [dateText(entry.updatedAt || entry.createdAt), typeLabel(entry), entry.type === 'folder' ? '' : size(entry.size), entry.createdByName || 'Staff'].forEach(value => { const td = document.createElement('td'); td.textContent = value; tr.append(td); });
        $('entries').append(tr);
      } else {
        const item = document.createElement('div'); item.className = 'grid-item'; item.setAttribute('role', 'option'); wireEntry(item, entry); item.append(...nameParts(entry)); item.title = `${entry.name}\n${typeLabel(entry)}${entry.type === 'file' ? ' · ' + size(entry.size) : ''}`;
        $('grid').append(item); attachThumb(item, entry);
      }
    });
    if (!shown.length) {
      const [kind, title, hint] = $('entrySearch').value.trim() ? ['search', 'No matching items', 'Try a different name or clear the search box.'] : inTrash ? ['trash', 'The Recycle bin is empty', 'Deleted files and folders will appear here so you can restore them.'] : parentId() ? ['folder', 'This folder is empty', 'Upload files or drag them here, or create a subfolder.'] : ['folder', 'No folders yet', 'Create a folder to start organising your department’s files.'];
      if (details) { const row = document.createElement('tr'); const cell = document.createElement('td'); cell.colSpan = 5; cell.className = 'empty'; cell.append(emptyState(kind, title, hint)); row.append(cell); $('entries').append(row); }
      else { const empty = document.createElement('div'); empty.className = 'empty'; empty.append(emptyState(kind, title, hint)); $('grid').append(empty); }
    }
    $('loadMore').hidden = !cursor; updateCommands();
  }
  async function refresh(append = false) {
    const result = await call('list', { parentId: inTrash ? null : parentId(), ...(inTrash ? { trash: true } : {}), cursor: append ? cursor : null });
    const rows = result.entries.filter(item => inTrash ? item.trashed === true : !item.trashed);
    entries = append ? [...entries, ...rows] : rows; cursor = result.cursor; renderEntries();
  }
  async function navigate(nextPath, record = true) {
    if (busy) return; const previous = path, wasTrash = inTrash; setBusy(true); notify('');
    try {
      path = nextPath; inTrash = false; selected = new Set(); anchorId = null; $('entrySearch').value = ''; const skeletonTimer = setTimeout(showSkeleton, 160); try { await refresh(); } finally { clearTimeout(skeletonTimer); } refreshTree();
      if (record) { history = history.slice(0, historyIndex + 1); history.push(nextPath); historyIndex = history.length - 1; }
    } catch (error) { path = current ? previous : []; inTrash = wasTrash; if (current) renderEntries(); handleError(error); } finally { setBusy(false); }
  }
  async function toggleTrash() {
    if (busy) return; if (inTrash) return navigate(path, false);
    setBusy(true); notify(''); inTrash = true; selected = new Set(); $('entrySearch').value = '';
    try { await refresh(); } catch (error) { inTrash = false; handleError(error); } finally { setBusy(false); }
  }
  async function reloadTrash() { if (busy) return; setBusy(true); try { await refresh(); } catch (error) { handleError(error); } finally { setBusy(false); } }
  const stepHistory = delta => { const next = historyIndex + delta; if (busy || next < 0 || next >= history.length) return; historyIndex = next; navigate(history[next], false); };
  async function runBatch(items, action, extra, doneText) {
    if (busy || !items.length) return; setBusy(true); let done = 0; notify('');
    try { for (const item of items) { await call(action, { entryId: item.id, ...extra(item) }); done++; } notify(doneText(done)); }
    catch (error) { handleError(error); if (done) showToast(`${done} of ${items.length} completed.`, 'error'); }
    finally { selected = new Set(); if (current) { try { await refresh(); } catch (error) { handleError(error); } refreshTree(true); scheduleInsights(); } setBusy(false); }
  }
  const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
  const moveEntries = (items, targetId) => { const list = items.filter(item => item && item.id !== targetId); if (targetId === parentId() && !inTrash) return; return runBatch(list, 'move', () => ({ parentId: targetId }), n => `${plural(n, 'item')} moved.`); };
  function confirmBox({ title, message, confirmText = 'Confirm', tone = 'default', icon }) {
    const dialog = $('confirmDialog'); let answer = false;
    $('confirmTitle').textContent = title; $('confirmText').textContent = message; $('confirmOk').textContent = confirmText;
    $('confirmIcon').textContent = icon || (tone === 'danger' ? '!' : '?'); dialog.dataset.tone = tone;
    return new Promise(resolve => {
      const done = value => { answer = value; dialog.close(); };
      $('confirmForm').onsubmit = event => { event.preventDefault(); done(true); };
      $('confirmCancel').onclick = () => done(false);
      dialog.onclose = () => { dialog.onclose = null; resolve(answer); };
      dialog.showModal(); $('confirmCancel').focus();
    });
  }
  async function trashSelected() {
    const items = selectedEntries(); if (!items.length || busy) return;
    const single = items.length === 1;
    const ok = await confirmBox({ title: single ? 'Move to Recycle bin?' : `Move ${items.length} items?`, message: single ? `“${items[0].name}” will be moved to the Recycle bin. You can restore it later.` : `${items.length} selected items will be moved to the Recycle bin. You can restore them later.`, confirmText: 'Move to Recycle bin', tone: 'danger', icon: '🗑' });
    if (ok) runBatch(items, 'trash', () => ({}), n => `${plural(n, 'item')} moved to the Recycle bin.`);
  }
  const restoreSelected = () => runBatch(selectedEntries(), 'restore', () => ({}), n => `${plural(n, 'item')} restored.`);
  function renameSelected() {
    const [entry] = selectedEntries(); if (!entry || busy || inTrash) return;
    $('renameForm').reset(); $('renameMessage').textContent = ''; $('renameName').value = entry.name; $('renameDialog').showModal();
    const dot = entry.type === 'file' ? entry.name.lastIndexOf('.') : -1; $('renameName').focus(); $('renameName').setSelectionRange(0, dot > 0 ? dot : entry.name.length);
  }
  $('renameForm').onsubmit = async event => {
    event.preventDefault(); const [entry] = selectedEntries(); if (busy || !entry) return;
    if ($('renameName').value.trim() === entry.name) { $('renameDialog').close(); return; }
    setBusy(true); $('renameMessage').textContent = 'Renaming…';
    try { await call('rename', { entryId: entry.id, name: $('renameName').value }); $('renameDialog').close(); notify('Renamed.'); await refresh(); refreshTree(true); scheduleInsights(); }
    catch (error) { $('renameMessage').textContent = errorText(error); if (['functions/permission-denied','functions/unauthenticated'].includes(error.code)) handleError(error); }
    finally { setBusy(false); }
  };
  $('cancelRename').onclick = () => $('renameDialog').close();
  async function loadMoveList() {
    const target = movePath.at(-1)?.id || null; let folders = [], next = null;
    setBusy(true); $('moveMessage').textContent = '';
    try { for (let page = 0; page < 10; page++) { const result = await call('list', { parentId: target, cursor: next }); folders = folders.concat(result.entries.filter(item => item.type === 'folder')); next = result.cursor; if (!next) break; } }
    catch (error) { $('moveMessage').textContent = errorText(error); } finally { setBusy(false); }
    $('moveCrumbs').replaceChildren(); [{ id: null, name: 'All folders' }, ...movePath].forEach((folder, index) => { const button = document.createElement('button'); button.type = 'button'; button.className = 'quiet'; button.textContent = folder.name; button.onclick = () => { movePath = movePath.slice(0, index); loadMoveList(); }; $('moveCrumbs').append(button); });
    $('moveList').replaceChildren();
    folders.filter(item => !moveItems.some(moving => moving.id === item.id)).sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true })).forEach(folder => { const button = document.createElement('button'); button.type = 'button'; button.className = 'quiet move-folder'; button.textContent = '📁 ' + folder.name; button.onclick = () => { movePath = [...movePath, { id: folder.id, name: folder.name }]; loadMoveList(); }; $('moveList').append(button); });
    if (!$('moveList').childElementCount) { const empty = document.createElement('p'); empty.className = 'empty'; empty.textContent = 'No subfolders here.'; $('moveList').append(empty); }
    const rootBlocked = !target && moveItems.some(item => item.type === 'file');
    $('confirmMove').disabled = busy || rootBlocked || target === parentId(); $('moveMessage').textContent = rootBlocked ? 'Files must be placed inside a folder.' : $('moveMessage').textContent;
  }
  function openMove() {
    moveItems = selectedEntries(); if (!moveItems.length || busy || inTrash) return;
    $('moveTitle').textContent = moveItems.length === 1 ? `Move “${moveItems[0].name}” to…` : `Move ${moveItems.length} items to…`;
    movePath = path.slice(); $('moveDialog').showModal(); loadMoveList();
  }
  $('moveForm').onsubmit = event => { event.preventDefault(); const target = movePath.at(-1)?.id || null; $('moveDialog').close(); moveEntries(moveItems, target); };
  $('cancelMove').onclick = () => $('moveDialog').close();
  async function fetchFile(entry) {
    const result = await call('download', { fileId: entry.id });
    return { name: result.name, bytes: Uint8Array.from(atob(result.base64), char => char.charCodeAt(0)) };
  }
  function saveFile(name, bytes) {
    const url = URL.createObjectURL(new Blob([bytes], { type: 'application/octet-stream' })); const link = document.createElement('a');
    link.href = url; link.download = name; document.body.append(link); link.click(); link.remove(); setTimeout(() => URL.revokeObjectURL(url), 60000);
  }
  async function download(items) {
    const files = items.filter(item => item.type === 'file'); if (busy || !files.length) return; setBusy(true); let done = 0;
    try { for (const file of files) { notify(`Preparing download ${done + 1} of ${files.length}…`); const { name, bytes } = await fetchFile(file); saveFile(name, bytes); done++; } notify(''); }
    catch (error) { handleError(error); } finally { setBusy(false); }
  }
  function closePreview() { if ($('previewDialog').open) $('previewDialog').close(); }
  $('previewDialog').addEventListener('close', () => { if (previewUrl) URL.revokeObjectURL(previewUrl); previewUrl = ''; previewEntry = null; $('previewBody').replaceChildren(); });
  async function preview(entry) {
    const kind = previewKind(entry.name); if (busy || !kind) return; setBusy(true); notify('Opening preview…');
    try {
      const { name, bytes } = await fetchFile(entry); closePreview(); const body = $('previewBody'); body.replaceChildren();
      if (kind === 'text') { const pre = document.createElement('pre'); const text = new TextDecoder().decode(bytes.slice(0, 500000)); pre.textContent = text + (bytes.length > 500000 ? '\n\n… Preview truncated. Download the file to see everything.' : ''); body.append(pre); }
      else {
        previewUrl = URL.createObjectURL(new Blob([bytes], { type: mimes[ext(name)] || 'application/octet-stream' }));
        const node = document.createElement({ image: 'img', pdf: 'iframe', audio: 'audio', video: 'video' }[kind]); node.src = previewUrl;
        if (kind === 'image') node.alt = name; else if (kind === 'pdf') node.title = name; else node.controls = true;
        body.append(node);
      }
      previewEntry = entry; $('previewTitle').textContent = name; notify(''); $('previewDialog').showModal();
    } catch (error) { handleError(error); } finally { setBusy(false); }
  }
  $('closePreview').onclick = closePreview;
  $('previewDownload').onclick = () => { const entry = previewEntry; closePreview(); if (entry) download([entry]); };
  function closeMenu() { $('ctxMenu').hidden = true; $('ctxMenu').replaceChildren(); }
  function showMenu(x, y, empty) {
    const picked = selectedEntries(), one = picked.length === 1 ? picked[0] : null, menu = $('ctxMenu'); menu.replaceChildren();
    const rows = empty ? (inTrash ? [['Refresh', reloadTrash]] : [['New folder', () => $('newFolder').click()], ['Upload files', () => $('uploadFiles').click(), !parentId()], ['Refresh', () => navigate(path, false)]])
      : inTrash ? [['Restore', restoreSelected]]
      : [['Open', () => openEntry(one), !one], ['Preview', () => preview(one), !one || one.type !== 'file' || !previewKind(one.name)], ['Download', () => download(picked), !picked.some(item => item.type === 'file')], ['Rename', renameSelected, !one], ['Move to…', openMove], ['Delete', trashSelected]];
    rows.forEach(([label, fn, disabled]) => { const button = document.createElement('button'); button.type = 'button'; button.setAttribute('role', 'menuitem'); button.textContent = label; button.disabled = !!disabled || busy; button.onclick = () => { closeMenu(); fn(); }; menu.append(button); });
    menu.hidden = false; menu.style.left = Math.max(4, Math.min(x, innerWidth - menu.offsetWidth - 4)) + 'px'; menu.style.top = Math.max(4, Math.min(y, innerHeight - menu.offsetHeight - 4)) + 'px';
    menu.querySelector('button:not(:disabled)')?.focus();
  }
  document.addEventListener('click', event => { if (!event.target.closest('#ctxMenu')) closeMenu(); });
  document.addEventListener('scroll', closeMenu, true); addEventListener('resize', closeMenu);
  $('explorerBody').addEventListener('contextmenu', event => { if (event.target.closest('[data-id]') || busy) return; event.preventDefault(); selected = new Set(); syncSelection(); showMenu(event.clientX, event.clientY, true); });
  $('explorerBody').addEventListener('click', event => { if (event.target.closest('[data-id], th')) return; selected = new Set(); syncSelection(); });
  $('explorerBody').addEventListener('keydown', event => {
    if (busy || event.altKey) return; const key = event.key, ids = shown.map(item => item.id);
    if ((event.ctrlKey || event.metaKey) && key.toLowerCase() === 'a') { event.preventDefault(); selected = new Set(ids); syncSelection(); }
    else if (key === 'Enter' && selected.size === 1) openEntry(selectedEntries()[0]);
    else if (key === 'F2' && !inTrash) renameSelected();
    else if (key === 'Delete' && !inTrash) trashSelected();
    else if (key === 'Backspace' && !inTrash && path.length) { event.preventDefault(); navigate(path.slice(0, -1)); }
    else if (key === 'Escape') { selected = new Set(); syncSelection(); }
    else if (['ArrowDown','ArrowRight','ArrowUp','ArrowLeft'].includes(key) && ids.length) {
      event.preventDefault(); const forward = key === 'ArrowDown' || key === 'ArrowRight'; const at = ids.indexOf(anchorId);
      const next = ids[Math.max(0, Math.min(ids.length - 1, at < 0 ? (forward ? 0 : ids.length - 1) : at + (forward ? 1 : -1)))];
      selected = new Set([next]); anchorId = next; syncSelection(); document.querySelector(`[data-id="${next}"]`)?.scrollIntoView({ block: 'nearest' });
    }
  });
  addEventListener('keydown', event => { if (event.key === 'Escape') closeMenu(); if (event.altKey && !event.target.closest?.('input,textarea') && !$('workspace').hidden) { if (event.key === 'ArrowLeft') stepHistory(-1); if (event.key === 'ArrowRight') stepHistory(1); } });
  let dragDepth = 0;
  const hasFiles = event => [...(event.dataTransfer?.types || [])].includes('Files');
  $('explorerBody').addEventListener('dragenter', event => { if (!hasFiles(event)) return; event.preventDefault(); dragDepth++; if (!inTrash && parentId()) $('dropOverlay').hidden = false; });
  $('explorerBody').addEventListener('dragover', event => { if (hasFiles(event)) event.preventDefault(); });
  $('explorerBody').addEventListener('dragleave', event => { if (!hasFiles(event)) return; dragDepth = Math.max(0, dragDepth - 1); if (!dragDepth) $('dropOverlay').hidden = true; });
  $('explorerBody').addEventListener('drop', event => {
    if (!hasFiles(event)) return; event.preventDefault(); dragDepth = 0; $('dropOverlay').hidden = true;
    if (inTrash || !parentId()) { notify('Open a folder to upload files.', false); return; }
    uploadFiles([...event.dataTransfer.files]);
  });
  document.querySelectorAll('th[data-sort]').forEach(th => th.onclick = () => { sortAsc = sortKey === th.dataset.sort ? !sortAsc : true; sortKey = th.dataset.sort; applyViewControls(); });
  function applyViewControls() { $('sortKey').value = sortKey; $('viewMode').value = viewMode; $('sortDir').textContent = sortAsc ? '↑ Ascending' : '↓ Descending'; $('sortDir').setAttribute('aria-label', sortAsc ? 'Sort ascending' : 'Sort descending'); savePrefs(); if (current) renderEntries(); }
  $('sortKey').onchange = () => { sortKey = $('sortKey').value; applyViewControls(); };
  $('sortDir').onclick = () => { sortAsc = !sortAsc; applyViewControls(); };
  $('viewMode').onchange = () => { viewMode = $('viewMode').value; applyViewControls(); };
  $('entrySearch').oninput = () => { if (current) renderEntries(); };
  $('navBack').onclick = () => stepHistory(-1); $('navForward').onclick = () => stepHistory(1); $('navUp').onclick = () => { if (path.length) navigate(path.slice(0, -1)); };
  $('toggleTrash').onclick = toggleTrash;
  $('cmdOpen').onclick = () => { const [entry] = selectedEntries(); if (entry) openEntry(entry); };
  $('cmdPreview').onclick = () => { const [entry] = selectedEntries(); if (entry?.type === 'file') previewKind(entry.name) ? preview(entry) : download([entry]); };
  $('cmdDownload').onclick = () => download(selectedEntries());
  $('cmdRename').onclick = renameSelected; $('cmdMove').onclick = openMove; $('cmdDelete').onclick = trashSelected; $('cmdRestore').onclick = restoreSelected;
  applyViewControls();  $('passwordForm').onsubmit = async event => {
    event.preventDefault(); if(busy) return; setBusy(true); $('passwordMessage').textContent = 'Verifying department access…';
    try {
      const result = await call('unlock', { departmentId: chosen.id, password: $('departmentPassword').value });
      current = result.department; token = result.token; $('changePassword').hidden = result.canChangePassword !== true; path = []; $('departmentPassword').value = ''; $('passwordDialog').close();
      splash(true, current.name, 'Opening your department’s folders and files');
      await Promise.all([refresh(), pauseForSplash()]);
      $('departmentTitle').textContent = current.name; $('departmentView').hidden = true; $('workspace').hidden = false; $('pageMessage').textContent = '';
      startExpiry(result.expiresAt); saveSession(result);
      store.set('fms.recent.' + userKey, [chosen.id, ...recentIds().filter(id => id !== chosen.id)].slice(0, 4)); refreshTree(true); loadInsights();
    } catch(error) {
      if($('passwordDialog').open) $('passwordMessage').textContent = errorText(error);
      else { lockLocal(); handleError(error); }
    } finally { splash(false); setBusy(false); }
  };
  $('cancelPassword').onclick = () => $('passwordDialog').close();
  $('passwordDialog').addEventListener('close', () => { $('departmentPassword').value = ''; });
  document.querySelectorAll('dialog').forEach(dialog => dialog.addEventListener('cancel', event => { if(busy) event.preventDefault(); }));
  $('newFolder').onclick = () => { $('folderForm').reset(); $('folderMessage').textContent = ''; $('folderDialog').showModal(); $('folderName').focus(); };
  $('cancelFolder').onclick = () => $('folderDialog').close();
  $('folderForm').onsubmit = async event => {
    event.preventDefault(); if(busy) return; setBusy(true); $('folderMessage').textContent = 'Creating folder…';
    try { await call('createFolder', { parentId: parentId(), name: $('folderName').value }); $('folderDialog').close(); await refresh(); refreshTree(true); scheduleInsights(); }
    catch(error) { $('folderMessage').textContent = errorText(error); if(error.code === 'functions/permission-denied') handleError(error); }
    finally { setBusy(false); }
  };
  $('uploadFiles').onclick = () => $('fileInput').click();
  $('fileInput').onchange = () => uploadFiles([...$('fileInput').files]);
  async function uploadFiles(files) {
    if(!files.length || busy || !parentId()) { $('fileInput').value = ''; return; }
    if(files.some(file => !file.size || file.size > maxFileBytes)) { notify('Choose non-empty files of ' + maxFileText() + ' or less.', false); $('fileInput').value = ''; return; }
    setBusy(true); clearTimeout(uploadHideTimer); $('uploadStatus').hidden = false; notify(''); let completed = 0, failed = false;
    const list = $('uploadList'); list.replaceChildren();
    const rows = files.map(file => { const li = document.createElement('li'); li.dataset.state = 'waiting'; const name = document.createElement('span'); name.className = 'u-name'; name.textContent = file.name; const state = document.createElement('span'); state.className = 'u-state'; state.textContent = 'Waiting'; li.append(name, state); list.append(li); return { li, state }; });
    const mark = (row, state, text) => { row.li.dataset.state = state; row.state.textContent = text; };
    let index = 0;
    try {
      for(; index < files.length; index++) {
        const file = files[index];
        mark(rows[index], 'active', 'Uploading…'); $('uploadText').textContent = `Uploading ${completed + 1} of ${files.length}: ${file.name}`; $('uploadProgress').value = completed / files.length * 100;
        const base64 = await new Promise((resolve,reject) => { const reader = new FileReader(); reader.onload = () => resolve(reader.result.split(',')[1]); reader.onerror = () => reject(new Error('Unable to read ' + file.name)); reader.readAsDataURL(file); });
        await call('upload', { parentId: parentId(), name: file.name, base64, uploadId: crypto.randomUUID() });
        completed++; mark(rows[index], 'done', 'Done');
      }
      $('uploadProgress').value = 100; $('uploadText').textContent = `${completed} file${completed === 1 ? '' : 's'} uploaded.`;
      uploadHideTimer = setTimeout(() => { $('uploadStatus').hidden = true; }, 8000);
    } catch(error) { failed = true; if (rows[index]) mark(rows[index], 'failed', 'Failed'); handleError(error); $('uploadText').textContent = `${completed} of ${files.length} files uploaded. You can select the remaining files to retry.`; }
    finally { $('fileInput').value = ''; if(current) { try { await refresh(); } catch(error) { handleError(error); } if (!failed || completed) { refreshTree(true); scheduleInsights(); } } setBusy(false); }
  }
  function saveSession(result) { try { sessionStorage.setItem('fms.session', JSON.stringify({ uid: userKey, department: result.department, token: result.token, expiresAt: result.expiresAt, canChangePassword: result.canChangePassword === true })); } catch {} }
  async function restoreSession() {
    let saved; try { saved = JSON.parse(sessionStorage.getItem('fms.session')); } catch {}
    if (!saved || saved.uid !== userKey || !saved.token || saved.expiresAt <= Date.now()) { try { sessionStorage.removeItem('fms.session'); } catch {} return false; }
    current = saved.department; token = saved.token; path = [];
    try {
      await refresh();
      changePassword.hidden = !saved.canChangePassword; departmentTitle.textContent = current.name; departmentView.hidden = true; workspace.hidden = false;
      startExpiry(saved.expiresAt); refreshTree(true); loadInsights(); return true;
    } catch { lockLocal(); return false; }
  }
  function startExpiry(expiresAt) {
    clearTimeout(expiryTimer);
    expiryTimer = setTimeout(() => { lockLocal(); showToast('Department access expired. Enter the password again.', 'error'); }, Math.max(0, expiresAt - Date.now()));
  }
  $('changePassword').onclick = () => { if (busy) return; $('passwordChangeForm').reset(); $('passwordChangeMessage').textContent = ''; $('passwordChangeMessage').className = ''; $('passwordChangeTitle').textContent = 'Change ' + current.name + ' password'; $('passwordChangeDialog').showModal(); $('currentPassword').focus(); };
  $('cancelPasswordChange').onclick = () => $('passwordChangeDialog').close();
  $('passwordChangeDialog').addEventListener('close', () => $('passwordChangeForm').reset());
  $('passwordChangeForm').onsubmit = async event => {
    event.preventDefault(); if (busy) return;
    const message = $('passwordChangeMessage'); message.className = '';
    if ($('newPassword').value !== $('confirmPassword').value) { message.textContent = 'The new passwords do not match.'; return; }
    setBusy(true); message.textContent = 'Updating password…';
    try {
      const result = await call('changePassword', { currentPassword: $('currentPassword').value, newPassword: $('newPassword').value });
      token = result.token; startExpiry(result.expiresAt); saveSession({ ...result, department: current, canChangePassword: true }); $('passwordChangeDialog').close(); notify('Department password changed. Other signed-in users must enter the new password.');
    } catch (error) {
      message.textContent = errorText(error);
      if (['functions/unauthenticated'].includes(error.code) || (error.code === 'functions/permission-denied' && /expired|changed|Unlock/.test(error.message))) { $('passwordChangeDialog').close(); handleError(error); }
    } finally { setBusy(false); }
  };  $('switchDepartment').onclick = async () => { if(busy) return; setBusy(true); try { await call('lock'); } catch {} finally { lockLocal(); setBusy(false); } };
  $('refreshFiles').onclick = () => inTrash ? reloadTrash() : navigate(path, false);
  $('loadMore').onclick = async () => { if(busy) return; setBusy(true); try { await refresh(true); } catch(error) { handleError(error); } finally { setBusy(false); } };
  $('departmentSearch').oninput = renderDepartments;
  $('signOut').onclick = async () => { if(busy) return; setBusy(true); try { if(current) await call('lock').catch(() => {}); await auth.signOut(); location.replace('../index.html?login=1'); } catch(error) { handleError(error); setBusy(false); } };
  window.addEventListener('beforeunload', event => { if(busy) { event.preventDefault(); event.returnValue = ''; } });
  // Let the shared update checker defer reloads while an upload is running.
  window.fmsIsBusy = () => busy;
  function showSkeleton() {
    if (!current) return;
    $('entries').replaceChildren(); $('grid').replaceChildren();
    for (let i = 0; i < 6; i++) {
      if (viewMode === 'details') { const row = document.createElement('tr'); row.className = 'skeleton-row'; const cell = document.createElement('td'); cell.colSpan = 5; const bar = document.createElement('span'); bar.className = 'skeleton-bar'; bar.style.width = (40 + (i * 13) % 40) + '%'; cell.append(bar); row.append(cell); $('entries').append(row); }
      else { const tile = document.createElement('div'); tile.className = 'skeleton-tile'; $('grid').append(tile); }
    }
  }
  const moonSvg = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5Z"/></svg>';
  const sunSvg = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="4.2"/><path d="M12 2.5v2.4M12 19.1v2.4M2.5 12h2.4M19.1 12h2.4M5.3 5.3 7 7M17 17l1.7 1.7M5.3 18.7 7 17M17 7l1.7-1.7"/></svg>';
  function applyTheme(dark) {
    if (dark) document.documentElement.dataset.theme = 'dark'; else delete document.documentElement.dataset.theme;
    const button = $('themeToggle'); button.innerHTML = dark ? sunSvg : moonSvg; button.setAttribute('aria-label', dark ? 'Switch to light mode' : 'Switch to dark mode'); button.title = button.getAttribute('aria-label');
  }
  applyTheme(store.get('fms.theme', 'light') === 'dark');
  $('themeToggle').onclick = () => { const dark = document.documentElement.dataset.theme !== 'dark'; store.set('fms.theme', dark ? 'dark' : 'light'); applyTheme(dark); };
  const storageText = bytes => bytes >= 1024 ** 3 ? (bytes / 1024 ** 3).toFixed(1) + ' GB' : bytes >= 1024 * 1024 ? (bytes / (1024 * 1024)).toFixed(1) + ' MB' : bytes > 0 ? Math.max(1, Math.round(bytes / 1024)) + ' KB' : '0 KB';
  function relativeTime(value) {
    const diff = Date.now() - new Date(value).getTime(); if (!Number.isFinite(diff)) return '';
    const minutes = Math.floor(diff / 60000); if (minutes < 1) return 'Just now'; if (minutes < 60) return minutes + ' min ago';
    const hours = Math.floor(minutes / 60); if (hours < 24) return hours + ' h ago'; const days = Math.floor(hours / 24); return days < 7 ? days + ' d ago' : dateText(value);
  }
  async function openRecent(item) {
    const trail = (item.trail || []).map(folder => ({ id: folder.id, name: folder.name }));
    await navigate(trail); const match = entries.find(entry => entry.id === item.id);
    if (match) { selected = new Set([match.id]); anchorId = match.id; syncSelection(); document.querySelector(`[data-id="${CSS.escape(match.id)}"]`)?.scrollIntoView({ block: 'nearest' }); }
  }
  async function loadInsights() {
    const owner = current; if (!owner) return;
    const [stats, recent] = await Promise.allSettled([call('stats'), call('recent')]);
    if (current !== owner) return;
    const data = stats.status === 'fulfilled' ? stats.value : null, hasStats = !!data && Number.isFinite(data.files) && Number.isFinite(data.folders);
    const items = recent.status === 'fulfilled' && Array.isArray(recent.value?.entries) ? recent.value.entries : [];
    $('statCards').hidden = !hasStats; $('recentPanel').hidden = !items.length; $('insights').hidden = !hasStats && !items.length;
    if (hasStats) { if (Number.isFinite(data.maxFileBytes) && data.maxFileBytes > 0 && data.maxFileBytes !== maxFileBytes) { maxFileBytes = data.maxFileBytes; $('folderHint').textContent = hintText(); } const plus = data.truncated ? '+' : ''; $('statFiles').textContent = data.files + plus; $('statFolders').textContent = data.folders + plus; const used = data.usedBytes ?? data.bytes ?? 0; $('statBytes').textContent = storageText(used); if (Number.isFinite(data.quotaBytes) && data.quotaBytes > 0) { const pct = Math.min(100, used / data.quotaBytes * 100); $('statQuota').textContent = 'of ' + storageText(data.quotaBytes) + ' allocated'; $('quotaFill').style.width = pct + '%'; $('quotaFill').parentElement.dataset.level = pct >= 90 ? 'high' : pct >= 70 ? 'mid' : 'ok'; showQuotaWarning(used, data.quotaBytes, pct); } else $('statQuota').textContent = 'Storage used'; }
    const box = $('recentFiles'); box.replaceChildren();
    items.forEach(item => {
      const chip = document.createElement('button'); chip.type = 'button'; chip.className = 'recent-file'; chip.title = (item.trail || []).map(folder => folder.name).concat(item.name).join(' / ');
      const label = document.createElement('span'); label.className = 'rf-name'; label.textContent = item.name; const when = document.createElement('small'); when.textContent = relativeTime(item.createdAt || item.updatedAt);
      chip.append(iconEl({ type: 'file', name: item.name }), label, when); chip.onclick = () => { if (!busy) openRecent(item); }; box.append(chip);
    });
  }
  // Warn at 80% and 95% (or when full); toast only when the level worsens so it is not repeated.
  let lastQuotaLevel = 0;
  function showQuotaWarning(used, quota, pct) {
    const box = $('quotaWarning'), level = pct >= 100 ? 3 : pct >= 95 ? 2 : pct >= 80 ? 1 : 0, free = Math.max(0, quota - used);
    box.hidden = level === 0; box.dataset.level = level;
    if (!level) { lastQuotaLevel = 0; return; }
    box.textContent = level === 3 ? `This department’s storage is full (${storageText(used)} of ${storageText(quota)}). Delete files or ask Support for more space before uploading.` : `Storage is almost full: ${storageText(free)} left of ${storageText(quota)} (${Math.floor(pct)}% used). Ask Support for more space if you need it.`;
    if (level > lastQuotaLevel) showToast(level === 3 ? 'Department storage is full.' : `Only ${storageText(free)} of storage left.`, 'error');
    lastQuotaLevel = level;
  }  function scheduleInsights() { clearTimeout(insightTimer); insightTimer = setTimeout(loadInsights, 400); }
  async function treeChildren(parent) {
    const key = parent || 'root'; if (treeCache.has(key)) return treeCache.get(key);
    let folders = [], next = null; const owner = current;
    for (let page = 0; page < 5; page++) { const result = await call('list', { parentId: parent, cursor: next }); folders = folders.concat(result.entries.filter(item => item.type === 'folder' && !item.trashed)); next = result.cursor; if (!next) break; }
    folders.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
    if (current === owner) treeCache.set(key, folders); return folders;
  }
  function treePath(rows, index) {
    const out = [{ id: rows[index].folder.id, name: rows[index].folder.name }]; let depth = rows[index].depth;
    for (let i = index - 1; i >= 0 && depth > 1; i--) if (rows[i].depth < depth) { depth = rows[i].depth; out.unshift({ id: rows[i].folder.id, name: rows[i].folder.name }); }
    return out;
  }
  async function renderTree() {
    const gen = ++treeGen, box = $('tree'); if (!current || $('workspaceLayout').classList.contains('tree-closed')) return;
    path.forEach(folder => treeExpanded.add(folder.id));
    const rows = [];
    const walk = async (parent, depth) => {
      let children; try { children = await treeChildren(parent); } catch { return; }
      for (const folder of children) {
        if (gen !== treeGen) return;
        const open = treeExpanded.has(folder.id); rows.push({ folder, depth, open }); if (open) await walk(folder.id, depth + 1);
      }
    };
    await walk(null, 1); if (gen !== treeGen || !current) return;
    const frag = document.createDocumentFragment();
    const root = document.createElement('div'); root.className = 'tree-row' + (!path.length && !inTrash ? ' active' : ''); root.setAttribute('role', 'treeitem');
    const rootName = document.createElement('button'); rootName.type = 'button'; rootName.className = 'tree-name'; rootName.textContent = 'All folders'; rootName.onclick = () => navigate([]); wireDrop(rootName, null); root.append(document.createElement('span'), rootName); frag.append(root);
    rows.forEach(({ folder, depth, open }, index) => {
      const hasChildren = treeCache.has(folder.id) ? treeCache.get(folder.id).length > 0 : true;
      const row = document.createElement('div'); row.className = 'tree-row' + (path.at(-1)?.id === folder.id && !inTrash ? ' active' : ''); row.style.paddingLeft = depth * 14 + 'px'; row.setAttribute('role', 'treeitem'); row.setAttribute('aria-level', depth);
      let toggle;
      if (hasChildren) { toggle = document.createElement('button'); toggle.type = 'button'; toggle.className = 'tree-toggle'; toggle.textContent = open ? '▾' : '▸'; toggle.setAttribute('aria-label', (open ? 'Collapse ' : 'Expand ') + folder.name); toggle.setAttribute('aria-expanded', String(open)); toggle.onclick = () => { open ? treeExpanded.delete(folder.id) : treeExpanded.add(folder.id); renderTree(); }; }
      else toggle = document.createElement('span');
      const name = document.createElement('button'); name.type = 'button'; name.className = 'tree-name'; name.textContent = folder.name; name.title = folder.name;
      name.onclick = () => navigate(treePath(rows, index)); wireDrop(name, folder.id); row.append(toggle, name); frag.append(row);
    });
    box.replaceChildren(frag);
  }
  function refreshTree(clear) { if (!current) return; if (clear) treeCache.clear(); renderTree(); }
  function setTree(open) { $('workspaceLayout').classList.toggle('tree-closed', !open); $('toggleTree').setAttribute('aria-pressed', String(open)); store.set('fms.tree', open); if (open) renderTree(); }
  $('toggleTree').onclick = () => setTree($('workspaceLayout').classList.contains('tree-closed'));
  setTree(store.get('fms.tree', innerWidth > 900));
  $('helpBtn').onclick = () => $('helpDialog').showModal(); $('closeHelp').onclick = () => $('helpDialog').close();
  $('dismissUploads').onclick = () => { $('uploadStatus').hidden = true; };
  document.addEventListener('keydown', event => {
    if (!current || event.ctrlKey || event.metaKey || event.altKey) return;
    if (['INPUT', 'SELECT', 'TEXTAREA'].includes(event.target.tagName) || document.querySelector('dialog[open]')) return;
    if (event.key === '?') { event.preventDefault(); $('helpDialog').showModal(); }
    else if (event.key === '/') { event.preventDefault(); $('entrySearch').focus(); }
  });
  auth.onAuthStateChanged(async user => {
    await authReady;
    user = auth.currentUser;
    if(!user) { lockLocal(); location.replace('../index.html?login=1'); return; }
    userKey = user.uid || 'anon'; renderWelcome(user); departmentSkeleton();
    setBusy(true); splash(true, 'Your files. Your workspace.', 'Preparing your department access');
    try { await Promise.all([loadDepartments(), pauseForSplash()]); if (!(await restoreSession())) $('departmentView').hidden = false; }
    catch(error) { $('departmentView').hidden = false; handleError(error); }
    finally { splash(false); setBusy(false); }
  });
})();
