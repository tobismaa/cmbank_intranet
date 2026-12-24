(() => {
  const $ = id => document.getElementById(id);
  let staff = [];
  const esc = value => String(value ?? '').replace(/[&<>'"]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;',"'":'&#39;','"':'&quot;'}[c]));
  function reportingName(person) {
    if (!person) return '';
    return String(person.name || '').trim() || [person.surname, person.other_names].filter(Boolean).join(' ').trim() || String(person.full_name || '').trim();
  }
  async function db() { await window.firebaseReady; if (!window.firebaseDb || !window.firebaseAuth?.currentUser) throw new Error('Your session has ended.'); return window.firebaseDb; }
  async function loadStaff() { const firestore = await db(); const snap = await firestore.collection('staff').get(); staff = snap.docs.map(doc => ({id:doc.id,...doc.data()})).sort((a,b)=>String(a.name||a.email||'').localeCompare(String(b.name||b.email||''))); render(); }
  function updateProfileControlLabel() { const enabled = $('hrisProfileEnabled').checked; $('hrisProfileEnabledText').textContent = enabled ? 'On — completion is required' : 'Off — staff are exempt'; }
  async function loadProfileControl() { try { const firestore = await db(); const snap = await firestore.collection('platform_settings').doc('profile_completion').get(); const data = snap.exists ? snap.data() : {}; $('hrisProfileEnabled').checked = data.enabled === true; const grace = data.grace_until ? new Date(data.grace_until) : null; if (grace && !Number.isNaN(grace.getTime())) { const local = new Date(grace.getTime() - grace.getTimezoneOffset() * 60000); $('hrisProfileGraceUntil').value = local.toISOString().slice(0, 16); } updateProfileControlLabel(); } catch (error) { $('hrisProfileMessage').textContent = error.message || 'Unable to load profile control.'; } }
  async function saveProfileControl() { const button = $('hrisProfileSave'); const message = $('hrisProfileMessage'); button.disabled = true; message.textContent = 'Saving...'; try { const firestore = await db(); const raw = $('hrisProfileGraceUntil').value; const graceUntil = raw ? new Date(raw).toISOString() : null; await firestore.collection('platform_settings').doc('profile_completion').set({ enabled: $('hrisProfileEnabled').checked, grace_until: graceUntil, updated_at: new Date().toISOString(), updated_by: window.firebaseAuth.currentUser.email || '' }, { merge: true }); message.textContent = $('hrisProfileEnabled').checked ? (graceUntil ? 'Saved. Staff can use the dashboard until the grace date.' : 'Saved. Required profile completion is now on.') : 'Saved. Staff are exempt from profile completion.'; } catch (error) { message.textContent = error.message || 'Unable to save profile control.'; } finally { button.disabled = false; } }
  function render() {
    const term = ($('hrisSearch').value || '').toLowerCase().trim();
    const rows = staff.filter(person => `${person.name||''} ${person.email||''} ${person.staff_number||''}`.toLowerCase().includes(term));
    const byId = new Map(staff.map(person => [String(person.id), person]));
    $('hrisStaffList').innerHTML = rows.length ? `<div class="hris-staff-head"><span>Name</span><span>Department</span><span>Role</span><span>Level</span><span>Reporting line</span><span>Actions</span></div>` + rows.map(person => {
      const officer = person.supervisor_id ? byId.get(String(person.supervisor_id)) : null;
      const reporting = person.supervisor_id ? (reportingName(officer) || 'Reporting officer unavailable') : 'Not assigned';
      const level = person.level == null || person.level === '' ? 'Not set' : person.level;
      return `<div class="hris-staff-row"><div><strong>${esc(person.name || 'Unnamed staff')}</strong><small>${esc(person.email || 'No email')} · ${esc(person.staff_number || 'No staff number')}</small></div><span data-label="Department">${esc(person.department_name || person.department || 'No department')}</span><span data-label="Role">${esc(person.role || 'No role')}</span><span data-label="Level">${esc(level)}</span><span data-label="Reporting line">${esc(reporting)}</span><div><button class="hris-edit" data-id="${esc(person.id)}">Edit</button><button class="hris-delete" data-id="${esc(person.id)}">Delete</button></div></div>`;
    }).join('') : '<p>No staff records found.</p>';
  }
  function edit(id) { const person = staff.find(item=>item.id===id); if (!person) return; const dialog=document.createElement('dialog'); dialog.className='hris-dialog'; dialog.innerHTML=`<form method="dialog"><h2>Edit staff details</h2><label>Full name<input name="name" value="${esc(person.name||'')}"></label><label>Email<input name="email" type="email" value="${esc(person.email||'')}"></label><label>Staff number<input name="staff_number" value="${esc(person.staff_number||'')}"></label><label>Department<input name="department" value="${esc(person.department_name||person.department||'')}"></label><label>Account number<input name="account_number" value="${esc(person.account_number||'')}"></label><label>Role<input name="role" value="${esc(person.role||'')}"></label><p class="hris-message"></p><div><button type="button" data-close>Cancel</button><button type="submit">Save changes</button></div></form>`; document.body.append(dialog); const form=dialog.querySelector('form'); dialog.querySelector('[data-close]').onclick=()=>dialog.close(); form.onsubmit=async event=>{event.preventDefault();const button=form.querySelector('[type=submit]');button.disabled=true;try{const firestore=await db();const data=Object.fromEntries(new FormData(form));data.department_name=data.department;data.updated_at=new Date().toISOString();delete data.department;await firestore.collection('staff').doc(id).set(data,{merge:true});dialog.close();await loadStaff();}catch(error){dialog.querySelector('.hris-message').textContent=error.message||'Unable to save staff details.';}finally{button.disabled=false;}}; dialog.addEventListener('close',()=>dialog.remove());dialog.showModal();}
  async function remove(id) { const person=staff.find(item=>item.id===id); if(!person||!confirm(`Delete ${person.name||person.email||'this staff record'}?`)) return; try{const firestore=await db();await firestore.collection('staff').doc(id).delete();await loadStaff();}catch(error){alert(error.message||'Unable to delete staff record.');} }
  async function xlsx() { if(window.XLSX) return window.XLSX; return new Promise((resolve,reject)=>{const script=document.createElement('script');script.src='https://cdn.jsdelivr.net/npm/xlsx-js-style@1.2.0/dist/xlsx.bundle.js';script.onload=()=>resolve(window.XLSX);script.onerror=reject;document.head.append(script);}); }
  async function download() { const XLSX=await xlsx(); const rows=staff.map(person=>{const officer=staff.find(item=>item.id===person.supervisor_id);return {'STAFF NUMBER':person.staff_number||'','NAME':person.name||'','EMAIL':person.email||'','ACCOUNT NUMBER':person.account_number||'','DEPARTMENT':person.department_name||person.department||'','ROLE':person.role||'','LEVEL':person.level||'','REPORTING LINE':reportingName(officer)||officer?.staff_number||'','ORGANIZATION ID':person.organization_id||''};});const headers=['STAFF NUMBER','NAME','EMAIL','ACCOUNT NUMBER','DEPARTMENT','ROLE','LEVEL','REPORTING LINE','ORGANIZATION ID'];const sheet=XLSX.utils.json_to_sheet(rows,{header:headers});const edge={style:'thin',color:{rgb:'D5E2D8'}};const border={top:edge,bottom:edge,left:edge,right:edge};if(sheet['!ref']){const range=XLSX.utils.decode_range(sheet['!ref']);for(let r=range.s.r;r<=range.e.r;r++){for(let c=range.s.c;c<=range.e.c;c++){const cell=sheet[XLSX.utils.encode_cell({r,c})];if(!cell)continue;cell.s=r===0?{font:{name:'Calibri',sz:11,bold:true,color:{rgb:'FFFFFF'}},fill:{patternType:'solid',fgColor:{rgb:'14532D'}},alignment:{horizontal:'center',vertical:'center',wrapText:true},border}:{font:{name:'Calibri',sz:10,color:{rgb:'1F2937'}},fill:{patternType:'solid',fgColor:{rgb:r%2?'FFFFFF':'F3F8F4'}},alignment:{horizontal:headers[c]==='LEVEL'?'center':'left',vertical:'center'},border};}}}sheet['!cols']=[16,30,34,20,26,28,9,30,30].map(wch=>({wch}));sheet['!rows']=[{hpx:30},...rows.map(()=>({hpx:20}))];sheet['!autofilter']={ref:`A1:I${Math.max(rows.length+1,1)}`};const book=XLSX.utils.book_new();XLSX.utils.book_append_sheet(book,sheet,'Staff Updates');XLSX.writeFile(book,'HRIS_Existing_Staff_Updates.xlsx'); }
  async function downloadNewTemplate() { const XLSX=await xlsx(); const book=XLSX.utils.book_new(); const sheet=XLSX.utils.aoa_to_sheet([['STAFF NUMBER','NAME','EMAIL','ACCOUNT NUMBER','DEPARTMENT','ROLE'],['','','','','','']]); XLSX.utils.book_append_sheet(book,sheet,'New Staff'); XLSX.writeFile(book,'HRIS_New_Staff_Template.xlsx'); }
  const STATUS_LABEL = {ready:'Ready', updating:'Updating…', updated:'Updated', failed:'Failed', not_found:'Not found', unchanged:'No changes', skipped:'Skipped'};
  const STATUS_STYLE = {ready:'color:#14532d;background:#e8f5ec', updating:'color:#1d4ed8;background:#e8effb', updated:'color:#14532d;background:#d1fae5', failed:'color:#b42318;background:#fde8e6', not_found:'color:#92400e;background:#fef3c7', unchanged:'color:#475467;background:#f2f4f7', skipped:'color:#475467;background:#f2f4f7'};
  function openReport(title, rows) {
    const dialog = document.createElement('dialog');
    dialog.className = 'hris-update-dialog hris-report-dialog';
    dialog.innerHTML = `<div class="hris-report-body"><div class="hris-dialog-kicker">HRIS RECORDS</div><h2>${esc(title)}</h2><div class="hris-report-summary" style="display:flex;gap:8px;flex-wrap:wrap;margin:12px 0"></div><div class="hris-report-progress" style="display:none;margin:8px 0 12px"><div style="height:8px;background:#e5ebe7;border-radius:4px;overflow:hidden"><div class="hris-report-bar" style="height:100%;width:0;background:#14532d;transition:width .2s"></div></div><p class="hris-report-status" role="status" style="font-size:12px;color:#42624d;margin:6px 0 0"></p></div><div style="border:1px solid #d5e2d8;border-radius:8px;overflow:auto;max-height:52vh"><table class="hris-report-table"><thead><tr><th>Staff number</th><th>Name</th><th>Status</th><th>Details</th></tr></thead><tbody></tbody></table></div></div><div class="hris-report-footer"><button type="button" class="action" data-report-close>Close</button><button type="button" class="action primary" data-report-apply>Apply updates</button></div>`;
    document.body.append(dialog);
    dialog.addEventListener('close', () => dialog.remove());
    const tbody = dialog.querySelector('tbody');
    const summary = dialog.querySelector('.hris-report-summary');
    const progress = dialog.querySelector('.hris-report-progress');
    const bar = dialog.querySelector('.hris-report-bar');
    const status = dialog.querySelector('.hris-report-status');
    const closeButton = dialog.querySelector('[data-report-close]');
    const applyButton = dialog.querySelector('[data-report-apply]');
    rows.forEach(() => tbody.append(document.createElement('tr')));
    const paintRow = index => { const row = rows[index]; tbody.children[index].style.borderTop = '1px solid #e5ebe7'; tbody.children[index].innerHTML = `<td style="padding:8px">${esc(row.staffNumber || '—')}</td><td style="padding:8px">${esc(row.name || '—')}</td><td style="padding:8px"><span style="padding:2px 8px;border-radius:999px;font-weight:700;${STATUS_STYLE[row.status]}">${STATUS_LABEL[row.status]}</span></td><td style="padding:8px;color:#42624d">${esc(row.detail || '')}</td>`; };
    const paintSummary = () => { const counts = {}; rows.forEach(row => { counts[row.status] = (counts[row.status] || 0) + 1; }); summary.innerHTML = Object.keys(STATUS_LABEL).filter(key => counts[key]).map(key => `<span style="padding:4px 10px;border-radius:999px;font-size:12px;font-weight:700;${STATUS_STYLE[key]}">${STATUS_LABEL[key]}: ${counts[key]}</span>`).join(''); };
    rows.forEach((_, index) => paintRow(index));
    paintSummary();
    applyButton.hidden = !rows.some(row => row.status === 'ready');
    closeButton.onclick = () => dialog.close();
    applyButton.onclick = async () => {
      const ready = rows.map((row, index) => ({ row, index })).filter(item => item.row.status === 'ready');
      applyButton.hidden = true;
      closeButton.disabled = true;
      progress.style.display = 'block';
      let done = 0;
      try {
        const firestore = await db();
        for (const { row, index } of ready) {
          row.status = 'updating';
          paintRow(index); paintSummary();
          try {
            await firestore.collection('staff').doc(row.person.id).set({ ...row.changes, updated_at: new Date().toISOString() }, { merge: true });
            row.status = 'updated'; row.detail = 'Saved';
          } catch (error) {
            row.status = 'failed'; row.detail = error.message || 'Could not save this record';
          }
          done++;
          paintRow(index); paintSummary();
          bar.style.width = `${Math.round(done / ready.length * 100)}%`;
          status.textContent = `${done} of ${ready.length} processed`;
        }
      } catch (error) {
        status.textContent = error.message || 'Upload stopped.';
      } finally {
        closeButton.disabled = false;
        const updated = rows.filter(row => row.status === 'updated').length;
        const failed = rows.filter(row => row.status === 'failed').length;
        status.textContent = `Finished: ${updated} updated, ${failed} failed.`;
        await loadStaff().catch(() => { status.textContent += ' The staff list could not be refreshed.'; });
      }
    };
    dialog.showModal();
  }
  async function preview(file) {
    const XLSX = await xlsx();
    const workbook = XLSX.read(await file.arrayBuffer(), {type:'array'});
    const data = XLSX.utils.sheet_to_json(workbook.Sheets[workbook.SheetNames[0]], {defval:'',raw:false});
    if (!data.length) { alert('The workbook has no rows.'); return; }
    await loadStaff();
    const normalize = value => String(value ?? '').trim().toLowerCase();
    const byNumber = new Map();
    staff.forEach(person => {
      const number = normalize(person.staff_number);
      if (!number) return;
      if (!byNumber.has(number)) byNumber.set(number, []);
      byNumber.get(number).push(person);
    });
    const normalizeName = value => normalize(value).replace(/\s+/g, ' ');
    const byName = new Map();
    staff.forEach(person => {
      const name = normalizeName(reportingName(person));
      if (!name) return;
      if (!byName.has(name)) byName.set(name, []);
      byName.get(name).push(person);
    });
    const rows = data.map(row => {
      const staffNumber = String(row['STAFF NUMBER'] ?? '').trim();
      const name = String(row.NAME ?? '').trim();
      const orgId = String(row['ORGANIZATION ID'] ?? '').trim();
      const candidates = (byNumber.get(normalize(staffNumber)) || []).filter(person => !orgId || String(person.organization_id ?? '').trim() === orgId);
      const changes = {email:String(row.EMAIL||'').trim(),account_number:String(row['ACCOUNT NUMBER']||'').trim(),department_name:String(row.DEPARTMENT||'').trim(),role:String(row.ROLE||'').trim()};
      if (!staffNumber) return {staffNumber,name,status:'skipped',detail:'Staff number is missing'};
      if (!candidates.length) return {staffNumber,name,status:'not_found',detail:'No staff record has this number and organization. Check leading zeros and the organization ID.'};
      if (candidates.length > 1) return {staffNumber,name,status:'skipped',detail:'Staff number matches multiple records. Include the correct ORGANIZATION ID; duplicates within an organization must be corrected first.'};
      const person = candidates[0];
      if (String(row.LEVEL||'').trim()) {
        const level = Number(String(row.LEVEL).trim());
        if (!Number.isInteger(level) || level < 1 || level > 4) return {staffNumber,name:person.name||name,status:'skipped',detail:'Level must be 1, 2, 3 or 4'};
        changes.level = level;
      }
      const reportingLine = normalizeName(row['REPORTING LINE']);
      if (reportingLine) {
        const personOrg = String(person.organization_id ?? '').trim();
        if (!personOrg) return {staffNumber,name:person.name||name,status:'skipped',detail:'Staff organization is missing; the reporting line cannot be verified.'};
        const matches = [...(byName.get(reportingLine) || []), ...(byNumber.get(reportingLine) || [])];
        const officers = [...new Map(matches.filter(item => String(item.organization_id ?? '').trim() === personOrg).map(item => [item.id, item])).values()];
        if (!officers.length) return {staffNumber,name:person.name||name,status:'skipped',detail:'Reporting line name was not found in this organization. Check the full name or staff number.'};
        if (officers.length > 1) return {staffNumber,name:person.name||name,status:'skipped',detail:'Reporting line matches multiple staff in this organization. Use a unique staff number or correct duplicate records.'};
        if (officers[0].id === person.id) return {staffNumber,name:person.name||name,status:'skipped',detail:'Staff cannot report to themselves'};
        changes.supervisor_id = officers[0].id;
      }
      if (!Object.values(changes).some(Boolean)) return {staffNumber,name:person.name||name,status:'unchanged',detail:'Nothing to update'};
      return {staffNumber,name:person.name||name,person,changes,status:'ready',detail:'Ready to apply'};
    });
    const byId = new Map(staff.map(item=>[item.id,item]));
    const pending = new Map(rows.filter(row=>row.status==='ready'&&row.changes.supervisor_id).map(row=>[row.person.id,row.changes.supervisor_id]));
    rows.forEach(row=>{if(row.status!=='ready'||!row.changes.supervisor_id)return;let current=row.changes.supervisor_id;for(let hops=0;current&&hops<=staff.length;hops++){if(current===row.person.id){row.status='skipped';row.detail='Circular reporting line';return;}current=pending.has(current)?pending.get(current):byId.get(current)?.supervisor_id;}});
    openReport('Update existing records', rows);
  }
  async function previewNew(file) { const XLSX=await xlsx(); const buffer=await file.arrayBuffer(); const workbook=XLSX.read(buffer,{type:'array'}); const rows=XLSX.utils.sheet_to_json(workbook.Sheets[workbook.SheetNames[0]],{defval:'',raw:false}); const existing=new Set(staff.map(person=>String(person.staff_number||'').trim().toLowerCase()).filter(Boolean)); const additions=rows.map(row=>({staff_number:String(row['STAFF NUMBER']||'').trim(),name:String(row.NAME||'').trim(),email:String(row.EMAIL||'').trim(),account_number:String(row['ACCOUNT NUMBER']||'').trim(),department_name:String(row.DEPARTMENT||'').trim(),role:String(row.ROLE||'').trim()})).filter(row=>row.staff_number&&row.name&& !existing.has(row.staff_number.toLowerCase())); if(!additions.length){alert('No new staff records found. Staff number and name are required.');return;} if(!confirm(`Add ${additions.length} new staff record(s)?`))return; const firestore=await db(); for(const row of additions){await firestore.collection('staff').add({...row,created_at:new Date().toISOString(),updated_at:new Date().toISOString(),status:'active'});} await loadStaff(); alert(`${additions.length} new staff record(s) added.`); }
  document.querySelectorAll('[data-hris-tab]').forEach(tab=>tab.onclick=()=>{const key=tab.dataset.hrisTab;document.querySelectorAll('[data-hris-tab]').forEach(item=>{const active=item===tab;item.classList.toggle('active',active);item.setAttribute('aria-selected',String(active));});document.querySelectorAll('[data-hris-panel]').forEach(panel=>{const active=panel.dataset.hrisPanel===key;panel.classList.toggle('active',active);panel.hidden=!active;});});
  $('hrisSearch').oninput=render; $('hrisProfileEnabled').onchange=updateProfileControlLabel; $('hrisProfileSave').onclick=saveProfileControl; $('hrisUpdateExisting').onclick=()=>$('hrisUpdateDialog').showModal(); $('hrisDialogClose').onclick=()=>$('hrisUpdateDialog').close(); $('hrisDialogDownload').onclick=()=>download().catch(error=>alert(error.message)); $('hrisDialogUpload').onclick=()=>$('hrisExistingFile').click(); $('hrisUploadNew').onclick=()=>$('hrisNewDialog').showModal(); $('hrisNewDialogClose').onclick=()=>$('hrisNewDialog').close(); $('hrisNewDialogDownload').onclick=()=>downloadNewTemplate().catch(error=>alert(error.message)); $('hrisNewDialogUpload').onclick=()=>$('hrisNewFile').click(); $('hrisExistingFile').onchange=event=>{const file=event.target.files[0];event.target.value='';if(file){$('hrisUpdateDialog').close();preview(file).catch(error=>alert(error.message));}}; $('hrisNewFile').onchange=event=>{const file=event.target.files[0];if(file){$('hrisNewDialog').close();previewNew(file).catch(error=>alert(error.message));}}; $('hrisStaffList').onclick=event=>{const button=event.target.closest('[data-id]');if(!button)return;button.classList.contains('hris-delete')?remove(button.dataset.id):edit(button.dataset.id);}; loadStaff().catch(error=>{$('hrisStaffList').textContent=error.message;}); loadProfileControl();
})();
