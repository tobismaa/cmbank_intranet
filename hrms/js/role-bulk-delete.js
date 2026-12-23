(function(root){
    'use strict';
    const clean=value=>String(value??'').trim().replace(/\s+/g,' ');
    const key=value=>clean(value).toLowerCase();
    const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
    const assigned=(staff,role)=>String(staff.role_id||'')===String(role.id)||key(staff.role?.name||staff.role)===key(role.name);
    const canonical=value=>Array.isArray(value)?value.map(canonical):value&&typeof value==='object'?Object.fromEntries(Object.keys(value).sort().map(k=>[k,canonical(value[k])])):value;
    const signature=role=>JSON.stringify(canonical([role.name,role.parameters||[],role.appraisal_sections||[]]));
    function parameterCount(role){
        let parameters=role?.parameters;
        if(typeof parameters==='string'){
            try{parameters=JSON.parse(parameters);}catch{parameters=parameters.split(',');}
        }
        return Array.isArray(parameters)?parameters.filter(item=>clean(typeof item==='string'?item:item?.name||item?.parameter)).length:0;
    }
    async function read(task){
        let timer;
        try{return await Promise.race([Promise.resolve().then(task),new Promise((_,reject)=>{timer=setTimeout(()=>reject(new Error('Loading took too long. Check your connection and retry.')),25000);})]);}
        finally{clearTimeout(timer);}
    }
    function preview(rows,roles,staff){
        const errors=[],entries=[],seen=new Set();
        const columns=(rows[0]||[]).map(key);
        for(const name of ['role id','role name','delete'])if(!columns.includes(name))errors.push('Missing column: '+name+'. Use the deletion template.');
        if(columns.filter(c=>['role id','role name','delete'].includes(c)).length!==3)errors.push('Use each required column once.');
        if(errors.length)return {errors,entries};
        if(rows.length>5001)return {errors:['Upload at most 5,000 role rows.'],entries};
        rows.slice(1).forEach((values,index)=>{
            const row=Object.fromEntries(columns.map((name,i)=>[name,values[i]]));
            if(!values.some(v=>clean(v)))return;
            const mark=key(row.delete);
            if(!mark||['no','n','false','0'].includes(mark))return;
            if(!['yes','y','true','1'].includes(mark)){errors.push(`Row ${index+2}: enter YES or leave Delete blank.`);return;}
            const id=clean(row['role id']),name=clean(row['role name']);
            const matches=id?roles.filter(role=>String(role.id)===id):roles.filter(role=>key(role.name)===key(name));
            if(matches.length!==1){errors.push(`Row ${index+2}: role not found or name is ambiguous. Use an ID from this organization's template.`);return;}
            const role=matches[0];
            if(name&&key(name)!==key(role.name)){errors.push(`Row ${index+2}: Role ID and Role Name do not match.`);return;}
            if(seen.has(String(role.id))){errors.push(`Row ${index+2}: duplicate role "${role.name}".`);return;}
            seen.add(String(role.id));
            const assignees=staff.filter(employee=>assigned(employee,role));
            entries.push({id:String(role.id),name:role.name,expected:signature(role),count:assignees.length,parameters:parameterCount(role)});
        });
        if(!entries.length&&!errors.length)errors.push('No roles marked YES. Mark the roles you want to delete in the Delete column.');
        return {errors,entries};
    }
    async function context(db,org){
        const [roles,staff]=await read(()=>Promise.all([
            db.collection('roles').where('organization_id','==',org).get(),
            db.collection('staff').where('organization_id','==',org).get()
        ]));
        return {roles:roles.docs.map(doc=>({...doc.data(),id:doc.id})),staff:staff.docs.map(doc=>({...doc.data(),id:doc.id}))};
    }
    async function removeRoles(db,org,entries,onCommitted=()=>{}){
        // Share staff and history reads across a group instead of re-reading the
        // entire organization for every role. Keep groups below Firestore limits.
        for(let offset=0;offset<entries.length;offset+=20){
            await removeGroup(entries.slice(offset,offset+20));
        }
        async function removeGroup(group){
            const latest=await context(db,org),byId=new Map(latest.roles.map(role=>[role.id,role]));
            for(const entry of group){
                const role=byId.get(entry.id);
                if(!role)throw new Error(`${entry.name} is no longer available. Preview again.`);
                if(signature(role)!==entry.expected)throw new Error(`${entry.name} changed after preview. Preview again.`);
                if(latest.staff.some(employee=>assigned(employee,role)))throw new Error(`${entry.name} is assigned to staff. Reassign them before deleting.`);
            }
            const ids=group.map(entry=>entry.id),selected=new Map(group.map(entry=>[entry.id,entry]));
            const histories=await read(()=>Promise.all(['appraisals','cancelled_appraisals'].map(collection=>{
                const query=db.collection(collection);
                return (ids.length===1?query.where('role_id','==',ids[0]):query.where('role_id','in',ids)).get();
            })));
            const records=histories.flatMap(snapshot=>snapshot.docs).filter(doc=>!doc.data().role_snapshot&&(!doc.data().organization_id||String(doc.data().organization_id)===String(org)));
            if(records.length+group.length>450){
                if(group.length===1)throw new Error(`${group[0].name} has too many appraisal records for one deletion. Contact Support; no changes were made to this role.`);
                const middle=Math.ceil(group.length/2);
                await removeGroup(group.slice(0,middle));await removeGroup(group.slice(middle));return;
            }
            await db.runTransaction(async tx=>{
                const [current,employees,appraisals]=await Promise.all([
                    Promise.all(group.map(entry=>tx.get(db.collection('roles').doc(entry.id)))),
                    Promise.all(latest.staff.map(employee=>tx.get(db.collection('staff').doc(employee.id)))),
                    Promise.all(records.map(doc=>tx.get(doc.ref)))
                ]);
                const snapshots=new Map();
                current.forEach((doc,index)=>{
                    const entry=group[index];
                    if(!doc.exists||String(doc.data().organization_id)!==String(org)||signature(doc.data())!==entry.expected)throw new Error(`${entry.name} changed after preview. Preview again.`);
                    if(employees.some(employee=>employee.exists&&assigned(employee.data(),{...doc.data(),id:entry.id})))throw new Error(`${entry.name} is now assigned to staff. Preview again.`);
                    const old=doc.data();snapshots.set(entry.id,{id:entry.id,name:old.name,parameters:old.parameters||[],appraisal_sections:old.appraisal_sections||[]});
                });
                appraisals.forEach(doc=>{
                    const row=doc.exists?doc.data():null;
                    if(row&&!row.role_snapshot&&selected.has(String(row.role_id))&&(!row.organization_id||String(row.organization_id)===String(org)))tx.update(doc.ref,{role_snapshot:snapshots.get(String(row.role_id))});
                });
                group.forEach(entry=>tx.delete(db.collection('roles').doc(entry.id)));
            });
            onCommitted(group);
        }
    }
    async function removeRole(db,org,entry){return removeRoles(db,org,[entry]);}
    root.RoleBulkDelete={preview,removeRole,removeRoles,assigned,parameterCount};
    if(typeof module!=='undefined'&&module.exports)module.exports=root.RoleBulkDelete;
    if(typeof document==='undefined')return;
    root.openRoleBulkDelete=function(){
        if(document.getElementById('roleBulkDelete'))return;
        const modal=document.createElement('div');modal.id='roleBulkDelete';modal.className='modal';
        modal.setAttribute('role','dialog');modal.setAttribute('aria-modal','true');modal.setAttribute('aria-labelledby','roleDeleteTitle');
        modal.innerHTML=`<div class="modal-content"><div class="modal-header"><div><h2 id="roleDeleteTitle">Delete roles from Excel</h2><p>Preview and delete selected roles</p></div><button type="button" id="roleDeleteClose" aria-label="Close">&times;</button></div><div class="modal-body"><p>Download the template, mark <strong>YES</strong> in Delete for the roles to remove, and upload it. Blank or NO rows are ignored. Assigned roles are blocked. Appraisal history is preserved.</p><div class="role-delete-tools"><button type="button" class="btn btn-secondary" id="roleDeleteTemplate">Download Excel template</button><label>Upload Excel<input type="file" id="roleDeleteFile" accept=".xlsx,.xls"></label></div><p id="roleDeleteProgress" role="status" aria-live="polite">Choose a workbook to preview.</p><div id="roleDeleteErrors" role="alert"></div><div id="roleDeletePreview"></div><div id="roleDeleteParameterWarning" role="alert" hidden></div><div id="roleDeleteConfirmation" hidden><p>This permanently deletes the eligible roles listed above. Type <strong>DELETE</strong> to confirm.</p><input id="roleDeleteConfirmText" aria-label="Type DELETE to confirm" autocomplete="off"></div></div><div class="role-delete-footer"><button type="button" class="btn btn-danger" id="roleDeleteApply" disabled>Delete roles</button></div></div>`;
        document.body.append(modal);modal.style.display='flex';
        const $=id=>modal.querySelector('#'+id);
        let plan={errors:[],entries:[]},busy=false;
        const eligible=()=>plan.errors.length?[]:plan.entries.filter(row=>!row.count&&!row.deleted);
        const parameterRoles=()=>eligible().filter(row=>row.parameters>0);
        const acknowledged=()=>!parameterRoles().length||Boolean($('roleDeleteParameterAck')?.checked);
        const enable=()=>{$('roleDeleteApply').disabled=busy||!eligible().length||$('roleDeleteConfirmText').value!=='DELETE'||!acknowledged();};
        const lock=value=>{busy=value;['roleDeleteClose','roleDeleteTemplate','roleDeleteFile'].forEach(id=>$(id).disabled=value);enable();};
        const render=()=>{
            $('roleDeleteErrors').innerHTML=plan.errors.map(error=>`<p>${esc(error)}</p>`).join('');
            $('roleDeletePreview').innerHTML=plan.entries.length?`<div class="role-delete-table"><table><thead><tr><th>Role</th><th>Role ID</th><th>Assigned staff</th><th>Parameters</th><th>Result</th></tr></thead><tbody>${plan.entries.map(row=>`<tr><td>${esc(row.name)}</td><td>${esc(row.id)}</td><td>${row.count}</td><td>${row.parameters}</td><td>${row.deleted?'Deleted':row.count?'Blocked: reassign staff first':'Ready to delete'}</td></tr>`).join('')}</tbody></table></div>`:'';
            const configured=plan.entries.filter(row=>row.parameters>0&&!row.deleted);
            $('roleDeleteParameterWarning').hidden=!configured.length;
            $('roleDeleteParameterWarning').innerHTML=configured.length?`<strong>Warning: these roles already have appraisal parameters.</strong><ul>${configured.map(row=>`<li>${esc(row.name)}: ${row.parameters} parameter${row.parameters===1?'':'s'}${row.count?' (blocked: assigned to staff)':''}</li>`).join('')}</ul><p>Deleting a role also removes its current parameter setup. Existing appraisal history is preserved.</p>${parameterRoles().length?'<label><input type="checkbox" id="roleDeleteParameterAck"> I understand these roles have parameters and still want to delete them.</label>':''}`:'';
            $('roleDeleteConfirmation').hidden=!eligible().length;
            $('roleDeleteApply').textContent=`Delete ${eligible().length} eligible role${eligible().length===1?'':'s'}`;enable();
        };
        const connection=()=>{if(!root.firebaseDb||!currentOrg)throw new Error('Organization is still loading. Close and retry.');if(!root.XLSX)throw new Error('Excel tools did not load. Refresh and retry.');return {db:root.firebaseDb,org:currentOrg};};
        $('roleDeleteClose').onclick=()=>{if(!busy)modal.remove();};
        $('roleDeleteConfirmText').oninput=enable;
        $('roleDeleteParameterWarning').onchange=enable;
        $('roleDeleteTemplate').onclick=async()=>{
            lock(true);$('roleDeleteProgress').textContent='Preparing template...';
            try{
                const {db,org}=connection(),data=await context(db,org);
                const rows=[['Role ID','Role Name','Delete','Assigned Staff','Parameter Count'],...data.roles.sort((a,b)=>String(a.name).localeCompare(String(b.name))).map(role=>[role.id,role.name,'',data.staff.filter(staff=>assigned(staff,role)).length,parameterCount(role)])];
                const book=XLSX.utils.book_new(),sheet=XLSX.utils.aoa_to_sheet(rows);sheet['!cols']=[{wch:36},{wch:45},{wch:12},{wch:18},{wch:18}];
                XLSX.utils.book_append_sheet(book,sheet,'Delete Roles');
                XLSX.utils.book_append_sheet(book,XLSX.utils.aoa_to_sheet([['Instructions'],['Mark YES in Delete only for roles to remove. Blank or NO leaves a role unchanged.'],['Role ID and Role Name must match this organization. Assigned staff must be reassigned first.'],['Upload, review the eligible roles, type DELETE, then click Delete roles.']]),'Instructions');
                XLSX.writeFile(book,'Role-deletion-template.xlsx');$('roleDeleteProgress').textContent=`Template downloaded with ${data.roles.length} roles.`;
            }catch(error){$('roleDeleteErrors').textContent=error.message;}finally{lock(false);}
        };
        $('roleDeleteFile').onchange=async()=>{
            plan={errors:[],entries:[]};$('roleDeleteConfirmText').value='';render();
            const file=$('roleDeleteFile').files[0];if(!file)return;
            lock(true);$('roleDeleteProgress').textContent='Reading workbook and checking roles...';
            try{
                const {db,org}=connection();if(file.size>10*1024*1024)throw new Error('Use an Excel file smaller than 10 MB.');
                const book=XLSX.read(await file.arrayBuffer(),{type:'array'}),sheet=book.Sheets['Delete Roles']||book.Sheets[book.SheetNames[0]];
                if(!sheet||XLSX.utils.decode_range(sheet['!ref']||'A1').e.r>5000)throw new Error('Use a template containing at most 5,000 roles.');
                const raw=XLSX.utils.sheet_to_json(sheet,{header:1,defval:'',raw:false});
                const data=await context(db,org);plan=preview(raw,data.roles,data.staff);render();
                $('roleDeleteProgress').textContent=`${eligible().length} eligible; ${plan.entries.filter(row=>row.count).length} blocked. Only roles marked YES are selected.`;
            }catch(error){plan={errors:[error.message],entries:[]};render();$('roleDeleteProgress').textContent='Preview failed. No roles were deleted.';}finally{lock(false);}
        };
        $('roleDeleteApply').onclick=async()=>{
            if(busy||!eligible().length||$('roleDeleteConfirmText').value!=='DELETE'||!acknowledged())return;
            const selected=eligible().slice();lock(true);let deleted=0;
            $('roleDeleteApply').innerHTML='<span class="role-delete-spinner" aria-hidden="true"></span> Deleting...';
            try{
                const {db,org}=connection();
                $('roleDeleteProgress').textContent=`Deleting ${selected.length} roles in batches...`;
                await removeRoles(db,org,selected,group=>{group.forEach(entry=>entry.deleted=true);deleted+=group.length;$('roleDeleteProgress').textContent=`Deleted ${deleted} of ${selected.length} roles...`;});
                $('roleDeleteProgress').textContent=`Successfully deleted ${deleted} role${deleted===1?'':'s'}. Appraisal history was preserved.`;
            }catch(error){plan.errors=[`${deleted} roles deleted. Stopped: ${error.message} Upload again to preview the remaining roles.`];$('roleDeleteProgress').textContent='Deletion stopped. The results below show what completed.';}
            finally{try{await loadRoles();}catch(error){plan.errors.push('Refresh the Roles page to reload the list.');}lock(false);render();$('roleDeleteConfirmText').value='';$('roleDeleteFile').value='';enable();}
        };
    };
})(typeof window!=='undefined'?window:globalThis);
