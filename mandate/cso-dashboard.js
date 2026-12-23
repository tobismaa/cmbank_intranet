const returnedStyles = document.createElement('style'); returnedStyles.textContent = '.record-actions{display:flex;justify-content:flex-end;gap:6px}.record-actions button{white-space:nowrap}'; document.head.append(returnedStyles);
const storageKey = 'cmbank_mandate_records';
const greeting = document.getElementById('csoGreeting');
if (greeting) {
  const hour = new Date().getHours();
  greeting.textContent = `${hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening'}, CSO.`;
}
const csoPages = {};
const csoSearch = {};
let records = [];
let selectedTab = sessionStorage.getItem('cmbank_cso_tab') || 'dashboard';
let uploadedFiles = [];
let resubmittingMandate = false;
let maxDocumentBytes = 20 * 1024 * 1024;
const limitText = () => +(maxDocumentBytes / 1048576).toFixed(1) + ' MB';
function showLimit() { const label = document.getElementById('documentName'); if (label && !label.textContent.includes('attached')) label.textContent = 'PDF, JPG, or PNG · up to ' + limitText() + ' each'; }
(async () => { try { await window.firebaseReady; await new Promise(resolve => { const stop = setInterval(() => { if (window.firebaseAuth?.currentUser) { clearInterval(stop); resolve(); } }, 300); setTimeout(() => { clearInterval(stop); resolve(); }, 15000); }); const result = await firebase.functions().httpsCallable('mandateUploadLimit')(); if (result.data?.maxBytes > 0) { maxDocumentBytes = result.data.maxBytes; showLimit(); } } catch {} })();
const modal = document.querySelector('#uploadModal');
const form = document.querySelector('#mandateForm');
const byId = id => document.querySelector(`#${id}`);


const escapeHtml = value => String(value || '').replace(/[&<>'"]/g, char => ({'&':'&amp;','<':'&lt;','>':'&gt;',"'":'&#39;','"':'&quot;'}[char]));
const formatDate = value => new Date(value).toLocaleDateString('en-GB',{day:'2-digit',month:'short',year:'numeric'});
const getMandateDocuments = record => Array.isArray(record?.documents) && record.documents.length
  ? record.documents
  : record?.document ? [record.document] : [];

function render() {
  byId('openUpload').style.display = selectedTab === 'dashboard' ? '' : 'none';
  const drafts = records.filter(record => record.status === 'draft');
  const pending = records.filter(record => record.status === 'pending');
  const approved = records.filter(record => record.status === 'approved');
  const returned = records.filter(record => record.status === 'returned' || record.status === 'rejected');
  byId('draftCount').textContent = drafts.length;
  byId('draftTabCount').textContent = drafts.length;
  byId('pendingTabCount').textContent = pending.length;
  byId('returnedTabCount').textContent = returned.length;
  byId('pendingCount').textContent = pending.length;
  byId('approvedCount').textContent = approved.length;
  byId('returnedCount').textContent = returned.length;
  renderList(byId('draftList'), drafts, 'draft');
  renderList(byId('pendingList'), pending, 'pending');
  renderList(byId('returnedList'), returned, 'returned');
  const filter = byId('historyFilter').value;
  renderList(byId('historyList'), records.filter(record => record.status !== 'draft' && (filter === 'all' || record.status === filter)), 'history');
}

function renderList(container, list, type) {
  if (!list.length) {
    container.innerHTML = `<div class="empty"><strong>${type === 'draft' ? 'No saved drafts' : 'No submissions yet'}</strong><span>${type === 'draft' ? 'Start a mandate and save it here until it is ready.' : 'Submitted mandates will appear here for easy tracking.'}</span></div>`;
    return;
  }
  container.innerHTML = list.sort((a,b) => new Date(b.updatedAt) - new Date(a.updatedAt)).map(record => `<article class="record"><div><strong>${escapeHtml(record.customerName)}</strong><small>${escapeHtml(record.accountNumber)} · ${escapeHtml(record.accountType)}</small></div><small>${escapeHtml(record.mandateType || 'Mandate')}<br>${formatDate(record.updatedAt)}</small><span class="status ${record.status}">${record.status === 'draft' ? 'DRAFT' : record.status.toUpperCase()}</span>${type === 'draft' ? `<button data-edit="${record.id}">Continue</button>` : `<button data-view="${record.id}">View</button>`}</article>`).join('');
}

function renderList(container, list, type) {
  if (!list.length) {
    container.innerHTML = `<div class="empty"><strong>${type === 'draft' ? 'No saved drafts' : 'No submissions yet'}</strong><span>${type === 'draft' ? 'Start a mandate and save it here until it is ready.' : 'Submitted mandates will appear here for easy tracking.'}</span></div>`;
    return;
  }
  container.innerHTML = list.sort((a, b) => new Date(b.updatedAt) - new Date(a.updatedAt)).map(record => {
    const documentDetail = record.document?.fileId
      ? `<div class="record-document"><b>✓ Document uploaded</b></div>`
      : `<div class="record-document missing"><b>Document not uploaded</b></div>`;
    return `<article class="record"><div><strong>${escapeHtml(record.customerName)}</strong><small>Account: ${escapeHtml(record.accountNumber)} · ${escapeHtml(record.accountType)}</small></div><small>${escapeHtml(record.mandateType || 'Mandate')}<br>${formatDate(record.updatedAt)}</small>${documentDetail}<span class="status ${record.status}">${record.status === 'draft' ? 'DRAFT' : record.status.toUpperCase()}</span>${type === 'draft' ? `<button data-edit="${record.id}">Continue</button>` : `<button data-view="${record.id}">View</button>`}</article>`;
  }).join('');
}

function renderList(container, list, type) {
  if (!list.length) { container.innerHTML = '<div class="empty"><strong>No submissions found</strong><span>Mandates will appear here when available.</span></div>'; return; }
  container.innerHTML = list.sort((a, b) => new Date(b.updatedAt) - new Date(a.updatedAt)).map(record => {
    const documentDetail = record.document?.fileId ? '<div class="record-document"><b>✓ Document uploaded</b></div>' : '<div class="record-document missing"><b>Document not uploaded</b></div>';
    const returnedMessage = type === 'returned' ? `<small class="return-reason"><b>Compliance reason:</b> ${escapeHtml(record.complianceNote || 'No reason supplied.')}</small>` : '';
    const action = type === 'draft' ? `<button data-edit="${record.id}">Continue</button>` : type === 'returned' ? `<span class="record-actions"><button data-view="${record.id}">View document</button><button data-edit="${record.id}">Replace upload</button></span>` : `<button data-view="${record.id}">View document</button>`;
    const status = type === 'returned' ? '' : `<span class="status ${record.status}">${record.status.toUpperCase()}</span>`;
    return `<article class="record"><div><strong>${escapeHtml(record.customerName)}</strong><small>Account: ${escapeHtml(record.accountNumber)} · ${escapeHtml(record.accountType)}</small>${returnedMessage}</div><small>${escapeHtml(record.mandateType || 'Mandate')}<br>${formatDate(record.updatedAt)}</small>${documentDetail}${status}${action}</article>`;
  }).join('');
}

function refreshDocumentList(existingDocuments = []) {
  const names = [...existingDocuments.map(file => file.fileName), ...uploadedFiles.map(file => file.name)];
  byId('documentName').textContent = names.length ? `${names.length} document${names.length === 1 ? '' : 's'} attached` : 'PDF, JPG, or PNG · up to ' + limitText() + ' each';
  byId('documentList').innerHTML = uploadedFiles.map((file,index) => {
    const image = file.type.startsWith('image/') ? `<img src="${URL.createObjectURL(file)}" alt="Document preview">` : '<span class="pdf-thumb">PDF</span>';
    return `<article class="upload-document-card"><div class="upload-document-thumb">${image}</div><div><strong>Document ${existingDocuments.length + index + 1}</strong><small>${Math.ceil(file.size / 1024)} KB</small></div><span class="upload-document-actions"><button type="button" data-local-view="${index}">View</button><button type="button" data-local-remove="${index}">Remove</button></span></article>`;
  }).join('') || (names.length ? `<span>${names.length} document${names.length === 1 ? '' : 's'} already attached</span>` : '');
}
function setUploadProgress(value, label = 'Preparing upload') {
  const progress = byId('uploadProgress');
  progress.hidden = false;
  byId('uploadProgressValue').textContent = `${value}%`;
  byId('uploadProgressLabel').textContent = label;
  byId('uploadProgressBar').style.width = `${value}%`;
}
function openModal(record = null) {
  form.reset(); uploadedFiles = []; resubmittingMandate = Boolean(record && (record.status === 'returned' || record.status === 'rejected')); byId('formMessage').textContent = '';
  const title = byId('modalTitle');
  const submit = form.querySelector('[type="submit"]');
  const saveDraft = byId('saveDraft');
  if (resubmittingMandate) {
    title.textContent = 'Correct and re-upload mandate';
    title.nextElementSibling.textContent = 'Update the mandate where needed, attach the corrected document, then send it back to Compliance.';
    submit.innerHTML = 'Re-upload to Compliance <span>→</span>';
    saveDraft.hidden = true;
  } else {
    title.textContent = record ? 'Continue customer mandate' : 'New customer mandate';
    title.nextElementSibling.textContent = 'Enter the customer details and attach the mandate document.';
    submit.innerHTML = 'Submit to Compliance <span>→</span>';
    saveDraft.hidden = false;
  }
  if (record) { ['customerName','accountNumber','accountType','mandateType','csoNote'].forEach(key => byId(key).value = record[key] || ''); byId('draftId').value = record.id; refreshDocumentList(resubmittingMandate ? [] : (record.documents || (record.document ? [record.document] : []))); }
  else refreshDocumentList();
  modal.classList.add('open'); modal.setAttribute('aria-hidden','false'); byId('accountNumber').focus();
}
function closeModal() { modal.classList.remove('open'); modal.setAttribute('aria-hidden','true'); }
async function compressImageToOneMb(file) {
  const imageUrl = URL.createObjectURL(file);
  const image = new Image();
  await new Promise((resolve, reject) => { image.onload = resolve; image.onerror = reject; image.src = imageUrl; });
  let width = image.naturalWidth;
  let height = image.naturalHeight;
  let quality = 0.88;
  let blob;
  for (let attempt = 0; attempt < 10; attempt += 1) {
    const canvas = document.createElement('canvas');
    canvas.width = width; canvas.height = height;
    canvas.getContext('2d').drawImage(image, 0, 0, width, height);
    blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', quality));
    if (blob && blob.size <= maxDocumentBytes) break;
    if (quality > 0.46) quality -= 0.1;
    else { width = Math.max(640, Math.round(width * 0.82)); height = Math.max(640, Math.round(height * 0.82)); quality = 0.78; }
  }
  URL.revokeObjectURL(imageUrl);
  if (!blob || blob.size > maxDocumentBytes) throw new Error('The image could not be prepared for upload.');
  return new File([blob], `${file.name.replace(/\.[^.]+$/, '')}-compressed.jpg`, { type: 'image/jpeg' });
}
async function uploadToBackblaze(file) {
  await window.firebaseReady;
  if (!window.firebaseAuth?.currentUser) throw new Error('Sign in before uploading a mandate document.');
  const dataBase64 = await new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(',')[1] || '');
    reader.onerror = () => reject(new Error('Unable to read the selected document.'));
    reader.readAsDataURL(file);
  });
  try {
    const result = await firebase.functions().httpsCallable('uploadMandateDocument')({
      fileName: file.name,
      contentType: file.type,
      dataBase64
    });
    if (!result.data?.ok) throw new Error(result.data?.error || 'The document could not be uploaded to private storage.');
    return { fileId: result.data.fileId, fileName: result.data.fileName, size: result.data.size, contentType: result.data.contentType };
  } catch (error) {
    const code = String(error?.code || '');
    if (code.includes('unauthenticated')) throw new Error(`${file.name}: your session has ended. Please sign in again.`);
    if (code.includes('deadline-exceeded') || code.includes('unavailable')) throw new Error(`${file.name}: upload could not finish. Check your connection and try again.`);
    if (code.includes('invalid-argument')) throw new Error(`${file.name}: only PDF, JPG, and PNG files up to ${limitText()} are accepted.`);
    throw new Error(`${file.name}: ${error?.message || 'upload failed. Please try again.'}`);
  }
}

let savingMandate = false;
async function collect(status) {
  if (savingMandate) return;
  const accountNumber = byId('accountNumber').value;
  const editingId = byId('draftId').value;
  if (!/^[0-9]{10}$/.test(accountNumber)) {
    byId('formMessage').textContent = 'Enter an account number containing exactly 10 digits.';
    byId('accountNumber').focus();
    return;
  }
  const duplicateExists = () => records.some(record => record.id !== editingId && String(record.accountNumber).trim() === accountNumber);
  if (duplicateExists()) {
    byId('formMessage').textContent = 'This account number already has a mandate. Open the existing record to edit or replace its upload.';
    return;
  }
  if (status === 'pending' && !form.reportValidity()) return;
  if (status === 'pending' && window.verifyMandateAccount && !(await window.verifyMandateAccount())) return;
  if (savingMandate) return;
  const existing = records.find(record => record.id === byId('draftId').value);
  const isResubmission = Boolean(existing && (existing.status === 'returned' || existing.status === 'rejected'));
  if (isResubmission && status === 'pending' && !uploadedFiles.length) {
    byId('formMessage').textContent = 'Attach the corrected mandate document before re-uploading.';
    byId('document').focus();
    return;
  }
  savingMandate = true;
  const submit = form.querySelector('[type="submit"]');
  const draft = byId('saveDraft');
  const busyButton = status === 'pending' ? submit : draft;
  const previousLabel = busyButton.innerHTML;
  submit.disabled = draft.disabled = true;
  busyButton.setAttribute('aria-busy', 'true');
  busyButton.innerHTML = '<span class="mandate-save-spinner" aria-hidden="true"></span>' + (status === 'pending' ? 'Submitting...' : 'Saving...');
  try {
    const previousDocuments = existing?.documents || (existing?.document ? [existing.document] : []);
    const documents = isResubmission ? [] : [...previousDocuments];
    setUploadProgress(uploadedFiles.length ? 5 : 80, uploadedFiles.length ? 'Preparing documents...' : 'Saving mandate...');
    if (uploadedFiles.length) {
      const uploadedDocuments = new Array(uploadedFiles.length);
      const parallelUploads = Math.min(3, uploadedFiles.length);
      let nextIndex = 0;
      let completed = 0;
      let uploadError;
      const uploadNext = async () => {
        while (!uploadError) {
          const index = nextIndex++;
          if (index >= uploadedFiles.length) return;
          try {
            uploadedDocuments[index] = await uploadToBackblaze(uploadedFiles[index]);
            completed += 1;
            setUploadProgress(
              Math.round((completed / uploadedFiles.length) * 90) + 5,
              `Uploaded ${completed} of ${uploadedFiles.length} documents...`
            );
          } catch (error) {
            uploadError = error;
          }
        }
      };
      await Promise.all(Array.from({ length: parallelUploads }, uploadNext));
      if (uploadError) throw uploadError;
      documents.push(...uploadedDocuments);
    }
    const now = new Date().toISOString();
    const returnHistory = isResubmission ? [...(existing.returnHistory || []), { reasons: existing.rejectionReasons || [], note: existing.rejectionAdditionalNote || existing.complianceNote || '', returnedAt: existing.reviewedAt || existing.updatedAt || now, returnedBy: existing.reviewedByName || '' }] : (existing?.returnHistory || []);
    const record = {...existing, id: existing?.id || `mandate-${Date.now()}`, customerName:byId('customerName').value.trim() || 'Untitled customer', accountNumber:byId('accountNumber').value.trim() || 'No account number', accountType:byId('accountType').value, mandateType:byId('mandateType').value, csoNote:byId('csoNote').value.trim(), documentName:documents[0]?.fileName || existing?.documentName || '', document:documents[0] || null, documents, previousDocuments: isResubmission ? previousDocuments : (existing?.previousDocuments || []), returnHistory, status, updatedAt:now, ...(isResubmission ? {resubmittedAt:now, complianceNote:'', rejectionReasons:[], rejectionAdditionalNote:'', reviewedByUid:'', reviewedByEmail:'', reviewedByName:'', reviewedAt:''} : {})};
    if (duplicateExists()) throw new Error('This account number already has a mandate. Open the existing record instead.');
    setUploadProgress(98, 'Saving mandate...');
    await window.mandateStore.put(record);
    setUploadProgress(100, isResubmission ? 'Corrected mandate re-uploaded successfully' : 'Mandate submitted successfully');
    records = existing ? records.map(item => item.id === record.id ? record : item) : [record,...records];
    render();
    if (status === 'pending') {
      if (isResubmission) {
        closeModal();
        return;
      }
      form.reset();
      uploadedFiles = [];
      byId('draftId').value = '';
      refreshDocumentList();
      byId('formMessage').textContent = isResubmission ? 'Corrected mandate sent back to Compliance for review.' : 'Mandate submitted successfully. You can add another customer mandate.';
      byId('accountNumber').focus();
    } else {
      closeModal();
    }
  } catch (error) {
    byId('formMessage').textContent = `Upload was not completed. ${error.message || 'Please check the file and try again.'}`;
  } finally {
    savingMandate = false;
    submit.disabled = draft.disabled = false;
    busyButton.removeAttribute('aria-busy');
    busyButton.innerHTML = previousLabel;
    setTimeout(() => { byId('uploadProgress').hidden = true; }, 800);
  }
}

byId('openUpload').addEventListener('click', () => openModal()); byId('newDraft').addEventListener('click', () => openModal()); byId('closeUpload').addEventListener('click', closeModal);
byId('document').addEventListener('change', async event => {
  const selected = [...event.target.files];
  if (!selected.length) return;
  for (const original of selected) {
    if (!['application/pdf','image/jpeg','image/png'].includes(original.type)) { byId('formMessage').textContent = `${original.name} was not added. Use a PDF, JPG, or PNG file.`; continue; }
    if (original.size > maxDocumentBytes) { byId('formMessage').textContent = `${original.name} was not added because it is larger than ${limitText()}.`; continue; }
    uploadedFiles.push(original);
  }
  event.target.value = '';
  const existing = records.find(item => item.id === byId('draftId').value);
  refreshDocumentList(resubmittingMandate ? [] : (existing?.documents || (existing?.document ? [existing.document] : [])));
});
byId('saveDraft').addEventListener('click', () => collect('draft'));
form.addEventListener('submit', event => { event.preventDefault(); collect('pending'); });
document.querySelectorAll('.tab').forEach(tab => tab.addEventListener('click', () => { selectedTab = tab.dataset.tab;  sessionStorage.setItem('cmbank_cso_tab',selectedTab); document.querySelector('.metrics').style.display=selectedTab==='dashboard'?'grid':'none'; document.querySelector('.records-card').style.display=selectedTab==='dashboard'?'none':''; document.querySelectorAll('.tab').forEach(item => item.classList.toggle('active', item === tab)); ['dashboard','drafts','pending','returned','history'].forEach(name => byId(`${name}Panel`).classList.toggle('hidden', selectedTab !== name)); render(); }));
byId('historyFilter').addEventListener('change', render);
document.addEventListener('click', event => { const edit = event.target.closest('[data-edit]'); const view = event.target.closest('[data-view]'); if (edit) openModal(records.find(record => record.id === edit.dataset.edit)); if (view) { const record = records.find(item => item.id === view.dataset.view); if (record) alert(`${record.customerName}\n${record.accountNumber}\nStatus: ${record.status}`); } });
document.addEventListener('keydown', event => { if (event.key === 'Escape') closeModal(); });
render();

const previewModal = byId('documentPreviewModal');
const previewNavigation = document.createElement('div');
previewNavigation.className = 'document-preview-navigation';
previewNavigation.id = 'documentPreviewNavigation';
previewNavigation.hidden = true;
previewNavigation.innerHTML = '<button type="button" id="previousDocument">Previous</button><span id="documentPreviewCount"></span><button type="button" id="nextDocument">Next</button>';
previewModal.querySelector('.document-preview-head').insertBefore(previewNavigation, byId('closeDocumentPreview'));
let previewFiles = [];
let previewIndex = 0;
let previewObjectUrl = '';
let previewRequest = 0;
const resetPreviewTop = () => {
  const body = byId('documentPreviewBody');
  body.scrollTop = 0;
  previewModal.querySelector('.document-preview-dialog')?.scrollTo(0, 0);
  requestAnimationFrame(() => {
    const frame = body.querySelector('iframe');
    frame?.addEventListener('load', () => { try { frame.contentWindow?.scrollTo(0, 0); } catch {} }, { once: true });
  });
};
const closePreview = () => {
  previewRequest += 1;
  if (previewObjectUrl) URL.revokeObjectURL(previewObjectUrl);
  previewObjectUrl = '';
  previewFiles = [];
  previewModal.classList.remove('open');
  previewModal.setAttribute('aria-hidden', 'true');
  byId('documentPreviewBody').innerHTML = '';
  byId('documentPreviewNavigation').hidden = true;
};
byId('closeDocumentPreview').addEventListener('click', closePreview);
async function showStoredDocument(index) {
  const file = previewFiles[index];
  if (!file?.fileId) return;
  previewIndex = index;
  const request = ++previewRequest;
  if (previewObjectUrl) URL.revokeObjectURL(previewObjectUrl);
  previewObjectUrl = '';
  byId('documentPreviewNavigation').hidden = previewFiles.length < 2;
  byId('previousDocument').disabled = index === 0;
  byId('nextDocument').disabled = index === previewFiles.length - 1;
  byId('documentPreviewCount').textContent = `Document ${index + 1} of ${previewFiles.length}`;
  byId('documentPreviewName').textContent = file.fileName || 'Mandate document';
  byId('documentPreviewBody').innerHTML = '<p>Loading secure preview...</p>';
  try {
    await window.firebaseReady;
    let result;
    try {
      result = await firebase.functions().httpsCallable('getMandateDocumentPreviewUrl')({ fileName: file.fileName });
    } catch {
      result = await firebase.functions().httpsCallable('previewMandateDocument')({ fileId: file.fileId });
      if (request !== previewRequest) return;
      const binary = atob(result.data.dataBase64 || '');
      const bytes = Uint8Array.from(binary, character => character.charCodeAt(0));
      const blob = new Blob([bytes], { type: result.data.contentType || file.contentType });
      previewObjectUrl = URL.createObjectURL(blob);
      byId('documentPreviewBody').innerHTML = blob.type === 'application/pdf'
        ? `<iframe src="${previewObjectUrl}" title="Document preview"></iframe>`
        : `<img src="${previewObjectUrl}" alt="Uploaded mandate document">`;
      resetPreviewTop();
      return;
    }
    if (request !== previewRequest) return;
    const previewUrl = result.data?.url;
    if (!previewUrl) throw new Error('Unable to prepare the document preview.');
    byId('documentPreviewBody').innerHTML = file.contentType === 'application/pdf'
      ? `<iframe src="${escapeHtml(previewUrl)}" title="Document preview"></iframe>`
      : `<img src="${escapeHtml(previewUrl)}" alt="Uploaded mandate document">`;
    byId('documentPreviewBody').querySelector('img')?.addEventListener('error', () => {
      if (request === previewRequest) byId('documentPreviewBody').innerHTML = '<p>Unable to load the document preview. Please try again.</p>';
    }, { once: true });
    resetPreviewTop();
  } catch (error) {
    if (request === previewRequest) byId('documentPreviewBody').innerHTML = `<p>${escapeHtml(error.message || 'Unable to load the document preview.')}</p>`;
  }
}
function openDocumentViewer(documents) {
  previewFiles = documents.filter(file => file?.fileId);
  if (!previewFiles.length) {
    alert('No uploaded document is available for this mandate.');
    return;
  }
  previewModal.classList.add('open');
  previewModal.setAttribute('aria-hidden', 'false');
  byId('documentPreviewNavigation').hidden = previewFiles.length < 2;
  showStoredDocument(0);
}
byId('previousDocument').addEventListener('click', () => showStoredDocument(previewIndex - 1));
byId('nextDocument').addEventListener('click', () => showStoredDocument(previewIndex + 1));
document.addEventListener('click', event => {
  const remove = event.target.closest('[data-local-remove]');
  const view = event.target.closest('[data-local-view]');
  if (!remove && !view) return;
  const index = Number((remove || view).dataset.localRemove ?? (remove || view).dataset.localView);
  if (remove) { uploadedFiles.splice(index, 1); refreshDocumentList(); return; }
  const file = uploadedFiles[index];
  if (!file) return;
  byId('documentPreviewNavigation').hidden = true;
  previewModal.classList.add('open');
  previewModal.setAttribute('aria-hidden', 'false');
  byId('documentPreviewName').textContent = 'Document preview';
  const url = URL.createObjectURL(file);
  if (previewObjectUrl) URL.revokeObjectURL(previewObjectUrl);
  previewObjectUrl = url;
  byId('documentPreviewBody').innerHTML = file.type === 'application/pdf' ? `<iframe src="${url}" title="Document preview"></iframe>` : `<img src="${url}" alt="Document preview">`;
  resetPreviewTop();
});
document.addEventListener('click', event => {
  const button = event.target.closest('[data-view]');
  if (!button) return;
  event.stopImmediatePropagation();
  const record = records.find(item => item.id === button.dataset.view);
  if (!record) return;
  openDocumentViewer(getMandateDocuments(record));
}, true);

function renderList(container, list, type) {
  const showReason = type === 'returned' || type === 'history';
  container.classList.remove('has-reason');
  const search = (csoSearch[container.id] || '').trim().toLocaleLowerCase();
  const filtered = list.filter(record => String(record.customerName || '').toLocaleLowerCase().includes(search));
  const sorted = [...filtered].sort((a,b) => new Date(b.updatedAt) - new Date(a.updatedAt));
  const pages = Math.max(1, Math.ceil(sorted.length / 10));
  const page = Math.min(Math.max(1, csoPages[container.id] || 1), pages);
  csoPages[container.id] = page;
  const headings = ['Customer', 'Account number', 'Account type', 'Submitted', 'Status', ...(type === 'draft' ? [] : ['Reviewed by']), ...(showReason ? ['Reason'] : []), 'Action'];
  const rows = sorted.slice((page-1)*10, page*10).map(record => {
    const rejected = record.status === 'returned' || record.status === 'rejected';
    const id = escapeHtml(record.id);
    const documentCount = getMandateDocuments(record).filter(file => file?.fileId).length;
    const viewAction = documentCount
      ? `<button data-view="${id}">View ${documentCount === 1 ? 'document' : `documents (${documentCount})`}</button>`
      : '<button type="button" disabled>No documents</button>';
    const actions = type === 'draft' ? '<button data-edit="'+id+'">Continue</button>' : viewAction + (type === 'returned' ? '<button data-edit="'+id+'">Correct &amp; re-upload</button>' : '');
    const cells = '<td class="customer-cell">'+escapeHtml(record.customerName)+'</td><td>'+escapeHtml(record.accountNumber)+'</td><td>'+escapeHtml(record.accountType)+'</td><td>'+formatDate(record.updatedAt)+'</td><td><span class="status '+escapeHtml(record.status)+'">'+(rejected ? 'REJECTED' : escapeHtml(record.status.toUpperCase()))+'</span></td>';
    const reviewer = type === 'draft' ? '' : '<td>'+escapeHtml(record.reviewedByName || 'Awaiting Compliance review')+'</td>';
    return '<tr>'+cells+reviewer+(showReason ? '<td class="reason-cell">'+(rejected ? '<button type="button" data-rejection-reason="'+id+'">View Rejection Reason</button>' : '&mdash;')+'</td>' : '')+'<td><div class="table-actions">'+actions+'</div></td></tr>';
  }).join('');
  const emptyMessage = search ? 'No customer names match your search.' : 'No mandates found.';
  container.innerHTML = '<table class="cso-data-table"><thead><tr>'+headings.map(title=>'<th scope="col">'+title+'</th>').join('')+'</tr></thead><tbody>'+(rows || '<tr><td colspan="'+headings.length+'" class="table-empty">'+emptyMessage+'</td></tr>')+'</tbody></table>' + (pages > 1 ? '<nav class="mandate-pagination"><button data-cso-page="'+container.id+':'+(page-1)+'" '+(page===1?'disabled':'')+'>Previous</button><span>Page '+page+' of '+pages+'</span><button data-cso-page="'+container.id+':'+(page+1)+'" '+(page===pages?'disabled':'')+'>Next</button></nav>' : '');
}
document.addEventListener('input',event=>{const input=event.target.closest('[data-cso-search]');if(!input)return;const key=input.dataset.csoSearch;csoSearch[key]=input.value;csoPages[key]=1;render();});
document.addEventListener('click',event=>{const button=event.target.closest('[data-cso-page]');if(!button||button.disabled)return;const [key,page]=button.dataset.csoPage.split(':');csoPages[key]=Number(page);render();});function applyCsoTab(){const dashboard=selectedTab==='dashboard';document.querySelector('.metrics').style.display=dashboard?'grid':'none';document.querySelector('.records-card').style.display=dashboard?'none':'';document.querySelectorAll('.tab').forEach(tab=>tab.classList.toggle('active',tab.dataset.tab===selectedTab));document.querySelectorAll('.tab-panel').forEach(panel=>panel.classList.toggle('hidden',panel.id!==`${selectedTab}Panel`));}document.querySelectorAll('.tab').forEach(tab=>tab.addEventListener('click',()=>setTimeout(applyCsoTab,0)));applyCsoTab();render();

window.mandateStore.subscribe(items => { records=items; render(); }, error => { byId('formMessage').textContent=error.message; alert(error.message); }, {ownerOnly:true});

document.querySelector('.exit-link').addEventListener('click', async event => {
 event.preventDefault();
 try { await window.firebaseReady; await firebase.auth().signOut(); location.replace('../index.html?login=1'); }
 catch(error) { alert('Unable to sign out. Please try again.'); }
});

document.addEventListener('click', event => {
  const button = event.target.closest('[data-rejection-reason]');
  if (button) window.showRejectionReason(records.find(record => record.id === button.dataset.rejectionReason));
});
