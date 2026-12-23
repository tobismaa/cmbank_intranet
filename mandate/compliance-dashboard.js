const storageKey = 'cmbank_mandate_records';
const complianceGreeting = document.getElementById('complianceGreeting');
if (complianceGreeting) {
  const hour = new Date().getHours();
  complianceGreeting.textContent = `${hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening'}, Compliance.`;
}
const returnedTableStyle=document.createElement('style');returnedTableStyle.textContent=`.simple-return-head,.simple-return-row{display:grid;grid-template-columns:1.2fr 1.1fr 1fr .85fr 138px;gap:18px;align-items:center}.simple-return-head{padding:0 22px 11px;color:#718173;font-size:.73rem;font-weight:800;letter-spacing:.08em;text-transform:uppercase}.simple-return-row{padding:18px 22px;margin:0 0 10px;background:#fff;border:1px solid #e2e9df;border-radius:14px;box-shadow:0 5px 16px rgba(25,63,41,.05)}.simple-return-row strong,.simple-return-row small{display:block}.simple-return-row strong{color:#183d2b;font-size:.94rem}.simple-return-row small{color:#718173;margin-top:4px}.simple-return-row .review-button{justify-self:end;white-space:nowrap}@media(max-width:700px){.simple-return-head{display:none}.simple-return-row{grid-template-columns:1fr;gap:9px}.simple-return-row .review-button{justify-self:start}}`;document.head.append(returnedTableStyle);
const byId = id => document.querySelector(`#${id}`);
let records = [];
let activeFilter = sessionStorage.getItem('cmbank_compliance_tab') || 'dashboard';
let selectedRecord = null;
const escapeHtml = value => String(value || '').replace(/[&<>'"]/g, char => ({'&':'&amp;','<':'&lt;','>':'&gt;',"'":'&#39;','"':'&quot;'}[char]));
const formatDate = value => new Date(value).toLocaleDateString('en-GB',{day:'2-digit',month:'short',year:'numeric'});
const getMandateDocuments = record => Array.isArray(record?.documents) && record.documents.length
  ? record.documents
  : record?.document ? [record.document] : [];

function render(){const pending=records.filter(item=>item.status==='pending'),approved=records.filter(item=>item.status==='approved'),returned=records.filter(item=>item.status==='returned'||item.status==='rejected');byId('pendingCount').textContent=pending.length;byId('pendingNavCount').textContent=pending.length;byId('approvedCount').textContent=approved.length;byId('returnedCount').textContent=returned.length;byId('approvedNavCount').textContent=approved.length;byId('returnedNavCount').textContent=returned.length;byId('allNavCount').textContent=records.length;const title={dashboard:'Compliance dashboard',pending:'Pending review',approved:'Approved mandates',returned:'Rejected mandates',all:'All mandates'}[activeFilter];byId('queueTitle').textContent=title;byId('queueDescription').textContent=activeFilter==='pending'?'Mandates awaiting your Compliance decision.':'Mandates reviewed by the Compliance team.';const term=byId('searchInput').value.trim().toLowerCase();const list=records.filter(item=>(activeFilter==='all'||(activeFilter!=='dashboard'&&(item.status===activeFilter||(activeFilter==='returned'&&item.status==='rejected'))))&&`${item.customerName} ${item.accountNumber}`.toLowerCase().includes(term));const tableLabel=document.querySelector('.table-label');if(tableLabel)tableLabel.style.display=activeFilter==='returned'?'none':'';const box=byId('mandateList');if(!list.length){box.innerHTML='<div class="empty"><strong>No mandates found</strong><span>There are no mandates in this review view.</span></div>';return;}box.innerHTML=list.sort((a,b)=>new Date(a.submittedAt || a.updatedAt)-new Date(b.submittedAt || b.updatedAt)).map(item=>`<article class="mandate-row"><strong>${escapeHtml(item.customerName)}</strong><small>${escapeHtml(item.accountNumber)}</small><small>${escapeHtml(item.accountType)}</small><small>${formatDate(item.submittedAt || item.updatedAt)}</small><small>${escapeHtml(item.submittedByName || 'Not recorded')}</small><span class="status ${item.status}">${item.status.toUpperCase()}</span><button class="review-button" data-review="${item.id}">Review</button></article>`).join('');}
function openReview(record){
  selectedRecord=record;
  window.mandateRejectionPicker.reset();
  const documents=getMandateDocuments(record);
  byId('reviewNote').value=record.complianceNote||'';
  byId('reviewSubtitle').textContent=record.resubmittedAt
    ? `Corrected submission received ${formatDate(record.resubmittedAt)}. Review the latest documents below.`
    : `Review submitted mandate for ${record.customerName}.`;
  const documentButtons=documents.length ? `<button type="button" class="review-button mandate-document-button" data-document-index="0">View all ${documents.length} document${documents.length === 1 ? '' : 's'}</button>` : '<strong>No uploaded documents</strong>';
  byId('reviewDetails').innerHTML=`<div><span>Customer name</span><strong>${escapeHtml(record.customerName)}</strong></div><div><span>Account number</span><strong>${escapeHtml(record.accountNumber)}</strong></div><div><span>Account type</span><strong>${escapeHtml(record.accountType)}</strong></div><div><span>Mandate type</span><strong>${escapeHtml(record.mandateType)}</strong></div><div class="review-documents"><span>Latest attached documents (${documents.length})</span>${documentButtons}</div><div><span>CSO note</span><strong>${escapeHtml(record.csoNote||'No note provided')}</strong></div>`;
  byId('reviewModal').classList.add('open');
}
let savingDecision=false;
async function decide(status){
 if(!selectedRecord||savingDecision)return;
 const reasons=window.mandateRejectionPicker.reasons();
 if(status==='returned'&&!reasons.length){window.mandateRejectionPicker.requireSelection();return;}
 const additionalNote=byId('reviewNote').value.trim();
 const note=status==='returned' ? [...reasons, ...(additionalNote ? ['Additional note: '+additionalNote] : [])].join('\n') : additionalNote;
 savingDecision=true;
 const buttons=[...byId('decisionForm').querySelectorAll('button')];buttons.forEach(button=>button.disabled=true);
 try{await window.mandateStore.decide(selectedRecord.id,status,note,reasons,additionalNote);byId('reviewModal').classList.remove('open');selectedRecord=null;}
 catch(error){alert(error.message||'Unable to save the decision.');}
 finally{savingDecision=false;buttons.forEach(button=>button.disabled=false);}
}
document.querySelectorAll('.nav-item').forEach(button=>button.addEventListener('click',()=>{activeFilter=button.dataset.filter;sessionStorage.setItem('cmbank_compliance_tab',activeFilter);document.querySelectorAll('.nav-item').forEach(item=>item.classList.toggle('active',item===button));render();}));
byId('searchInput').addEventListener('input',render);byId('refreshButton').addEventListener('click',()=>{render();});document.addEventListener('click',event=>{const button=event.target.closest('[data-review]');if(button)openReview(records.find(item=>item.id===button.dataset.review));});byId('closeReview').addEventListener('click',()=>byId('reviewModal').classList.remove('open'));const decisionConfirm=document.createElement('div');
decisionConfirm.className='decision-confirm-modal';
decisionConfirm.innerHTML='<div class="decision-confirm-card" role="dialog" aria-modal="true" aria-labelledby="decisionConfirmTitle"><span class="decision-confirm-icon">!</span><h2 id="decisionConfirmTitle"></h2><p id="decisionConfirmText"></p><div><button type="button" class="decision-cancel">Go back</button><button type="button" class="decision-proceed"></button></div></div>';
document.body.append(decisionConfirm);
function askDecision(status){return new Promise(resolve=>{const reject=status==='returned';decisionConfirm.classList.toggle('is-reject',reject);byId('decisionConfirmTitle').textContent=reject?'Reject this mandate?':'Approve this mandate?';byId('decisionConfirmText').textContent=reject?'The mandate will be returned to the CSO with your reason for correction.':'This marks the mandate as approved and completes the Compliance review.';const cancel=decisionConfirm.querySelector('.decision-cancel'),proceed=decisionConfirm.querySelector('.decision-proceed');proceed.textContent=reject?'Yes, reject mandate':'Yes, approve mandate';decisionConfirm.classList.add('open');const finish=value=>{decisionConfirm.classList.remove('open');cancel.onclick=null;proceed.onclick=null;resolve(value);};cancel.onclick=()=>finish(false);proceed.onclick=()=>finish(true);});}
async function confirmDecision(status){if(status==='returned'&&!window.mandateRejectionPicker.reasons().length){window.mandateRejectionPicker.requireSelection();return;}if(await askDecision(status))decide(status);}byId('decisionForm').addEventListener('submit',event=>{event.preventDefault();confirmDecision('approved');});byId('returnButton').addEventListener('click',()=>confirmDecision('returned'));document.querySelectorAll('.nav-item').forEach(item=>item.classList.toggle('active',item.dataset.filter===activeFilter));render();

const preview = document.createElement('div');
preview.className='modal';preview.id='compliancePreview';
preview.innerHTML='<div class="modal-dialog"><div class="modal-titlebar"><div><h2>Uploaded documents</h2><small id="compliancePreviewCount"></small></div><div class="preview-navigation"><button type="button" id="previewPrevious">Previous</button><button type="button" id="previewNext">Next</button><button class="close-modal" aria-label="Close">&times;</button></div></div><div id="compliancePreviewBody" style="height:70vh;background:#f3f7f2"></div></div>';
document.body.append(preview);
let previewFiles=[],previewIndex=0;
preview.querySelector('.close-modal').onclick=()=>preview.classList.remove('open');
async function showPreviewDocument(index){
  previewIndex=index;const file=previewFiles[index];if(!file?.fileId)return;
  byId('compliancePreviewCount').textContent=`Document ${index + 1} of ${previewFiles.length}`;
  preview.querySelector('#previewPrevious').disabled=index===0;preview.querySelector('#previewNext').disabled=index===previewFiles.length-1;
  const body=byId('compliancePreviewBody');body.scrollTop=0;preview.querySelector('.modal-dialog')?.scrollTo(0,0);body.innerHTML='<div class="document-loading"><span aria-label="Loading document"></span></div>';
  try{
    await window.firebaseReady;
    let result;
    try {
      result=await firebase.functions().httpsCallable('getMandateDocumentPreviewUrl')({fileName:file.fileName});
    } catch {
      result=await firebase.functions().httpsCallable('previewMandateDocument')({fileId:file.fileId});
      const bytes=Uint8Array.from(atob(result.data.dataBase64||''),c=>c.charCodeAt(0));
      const url=URL.createObjectURL(new Blob([bytes],{type:result.data.contentType||file.contentType}));
      body.innerHTML=(result.data.contentType||file.contentType||'').includes('pdf')?`<iframe src="${url}" style="width:100%;height:100%;border:0"></iframe>`:`<img src="${url}" style="max-width:100%;max-height:100%;display:block;margin:auto">`;
      requestAnimationFrame(()=>body.querySelector('iframe')?.addEventListener('load',event=>{try{event.target.contentWindow?.scrollTo(0,0);}catch{}},{once:true}));
      return;
    }
    const url=result.data?.url;
    if(!url)throw new Error('Unable to prepare the document preview.');
    body.innerHTML=(file.contentType||'').includes('pdf')?`<iframe src="${escapeHtml(url)}" style="width:100%;height:100%;border:0"></iframe>`:`<img src="${escapeHtml(url)}" style="max-width:100%;max-height:100%;display:block;margin:auto">`;
    requestAnimationFrame(()=>body.querySelector('iframe')?.addEventListener('load',event=>{try{event.target.contentWindow?.scrollTo(0,0);}catch{}},{once:true}));
  }
  catch(error){body.textContent=error.message||'Unable to load document.';}
}
function openDocumentViewer(files,index=0){previewFiles=files.filter(file=>file?.fileId);if(!previewFiles.length){alert('No uploaded document is available for this mandate.');return;}preview.classList.add('open');showPreviewDocument(Math.min(index,previewFiles.length-1));}
preview.querySelector('#previewPrevious').onclick=()=>showPreviewDocument(previewIndex-1);
preview.querySelector('#previewNext').onclick=()=>showPreviewDocument(previewIndex+1);
document.addEventListener('click',event=>{const button=event.target.closest('[data-document-index]');if(!button||!selectedRecord)return;openDocumentViewer(getMandateDocuments(selectedRecord),Number(button.dataset.documentIndex));});

function render(){const pending=records.filter(item=>item.status==='pending'),approved=records.filter(item=>item.status==='approved'),returned=records.filter(item=>item.status==='returned'||item.status==='rejected');byId('pendingCount').textContent=pending.length;byId('pendingNavCount').textContent=pending.length;byId('approvedCount').textContent=approved.length;byId('returnedCount').textContent=returned.length;byId('approvedNavCount').textContent=approved.length;byId('returnedNavCount').textContent=returned.length;byId('allNavCount').textContent=records.length;const title={dashboard:'Compliance dashboard',pending:'Pending review',approved:'Approved mandates',returned:'Rejected mandates',all:'All mandates'}[activeFilter];byId('queueTitle').textContent=title;byId('queueDescription').textContent=activeFilter==='returned'?'Mandates rejected and sent to CSO for correction.':activeFilter==='pending'?'Mandates awaiting your Compliance decision.':activeFilter==='dashboard'?'Use the navigation to open a mandate work queue.':'Mandates reviewed by the Compliance team.';const dashboard=activeFilter==='dashboard';document.querySelector('.metrics').style.display=dashboard?'grid':'none';document.querySelector('.review-card').style.display=dashboard?'none':'';const term=byId('searchInput').value.trim().toLowerCase();const list=records.filter(item=>(activeFilter==='all'||(activeFilter!=='dashboard'&&(item.status===activeFilter||(activeFilter==='returned'&&item.status==='rejected'))))&&`${item.customerName} ${item.accountNumber}`.toLowerCase().includes(term));const tableLabel=document.querySelector('.table-label');if(tableLabel)tableLabel.style.display=activeFilter==='returned'?'none':'';const box=byId('mandateList');if(!list.length){box.innerHTML='<div class="empty"><strong>No mandates found</strong><span>There are no mandates in this review view.</span></div>';return;}if(activeFilter==='returned'){box.innerHTML=`<div class="simple-return-head"><span>Customer</span><span>Account number</span><span>Account type</span><span>Submitted</span><span>Uploaded by</span><span>Reason</span><span>Document</span></div>${list.sort((a,b)=>new Date(a.submittedAt || a.updatedAt)-new Date(b.submittedAt || b.updatedAt)).map(item=>`<article class="simple-return-row"><strong>${escapeHtml(item.customerName)}</strong><small>${escapeHtml(item.accountNumber)}</small><small>${escapeHtml(item.accountType)}</small><small>${formatDate(item.submittedAt || item.updatedAt)}</small><small>${escapeHtml(item.submittedByName || 'Not recorded')}</small><button type="button" class="review-button" data-rejection-reason="${escapeHtml(item.id)}">View Rejection Reason</button><button class="review-button" data-review="${escapeHtml(item.id)}">View document</button></article>`).join('')}`;return;}box.innerHTML=list.sort((a,b)=>new Date(a.submittedAt || a.updatedAt)-new Date(b.submittedAt || b.updatedAt)).map(item=>`<article class="mandate-row"><strong>${escapeHtml(item.customerName)}</strong><small>${escapeHtml(item.accountNumber)}</small><small>${escapeHtml(item.accountType)}</small><small>${formatDate(item.submittedAt || item.updatedAt)}</small><small>${escapeHtml(item.submittedByName || 'Not recorded')}</small><span class="status ${item.status}">${item.status.toUpperCase()}</span><button class="review-button" data-review="${item.id}">Review</button></article>`).join('');}

document.addEventListener('click',event=>{const button=event.target.closest('[data-review]');if(!button||activeFilter!=='returned')return;event.stopImmediatePropagation();const record=records.find(item=>item.id===button.dataset.review);openDocumentViewer(getMandateDocuments(record));},true);

let compliancePage=1;const compliancePageSize=10;const unpagedComplianceRender=render;render=function(){unpagedComplianceRender();const list=byId('mandateList');const rows=[...list.querySelectorAll('.mandate-row,.simple-return-row')];document.querySelector('#mandatePagination')?.remove();if(!rows.length)return;const pages=Math.ceil(rows.length/compliancePageSize);compliancePage=Math.min(Math.max(compliancePage,1),pages);rows.forEach((row,index)=>row.hidden=Math.floor(index/compliancePageSize)!==compliancePage-1);if(pages===1)return;const pager=document.createElement('nav');pager.id='mandatePagination';pager.className='mandate-pagination';pager.innerHTML=`<button type="button" data-page="${compliancePage-1}" ${compliancePage===1?'disabled':''}>? Previous</button><span>Page ${compliancePage} of ${pages}</span><button type="button" data-page="${compliancePage+1}" ${compliancePage===pages?'disabled':''}>Next ?</button>`;pager.addEventListener('click',event=>{const button=event.target.closest('[data-page]');if(!button||button.disabled)return;compliancePage=Number(button.dataset.page);render();});list.after(pager);};
document.addEventListener('click',event=>{if(event.target.closest('.nav-item'))compliancePage=1;},true);byId('searchInput').addEventListener('input',()=>{compliancePage=1;render();});
render();

window.mandateStore.subscribe(items=>{records=items.filter(item=>item.status!=='draft').map(item=>item.resubmittedAt?{...item,submittedAt:item.resubmittedAt}:item);render();},error=>alert(error.message));

document.addEventListener('click', event => {
  const button = event.target.closest('[data-rejection-reason]');
  if (button) window.showRejectionReason(records.find(record => record.id === button.dataset.rejectionReason));
});
