/* Multi-role appraisal configuration replacement with preview and history snapshots. */
(function (root) {
    'use strict';
    const key = value => String(value ?? '').trim().replace(/\s+/g, ' ').toLowerCase();
    const text = value => String(value ?? '').trim().replace(/\s+/g, ' ');
    const headers = ['Role', 'Perspective', 'Parameter Description', 'Weight (%)', 'Perspective Description', 'Measurement', 'Target'];
    // Keep workbook headings compatible with previously deployed uploaders.
    const templateHeaders = ['Role Name', 'Perspective', 'Parameter', 'Weight (%)', 'Perspective Description', 'Measurement', 'Target'];
    const types = ['rating', 'percentage', 'amount', 'number', 'yesno', 'date', 'time', 'ratio', 'index'];
    const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
    function canonical(value) {
        if (value && typeof value.toDate === 'function') return value.toDate().toISOString();
        if (value instanceof Date) return value.toISOString();
        if (Array.isArray(value)) return value.map(canonical);
        if (value && typeof value === 'object') return Object.fromEntries(Object.keys(value).sort().filter(name=>value[name]!==undefined).map(name=>[name,canonical(value[name])]));
        return value;
    }
    const signature = role => JSON.stringify(canonical([role.name, role.parameters || [], role.appraisal_sections || []]));

    function isWeightTotalRow(row) {
        const total = value => /^(?:(?:grand|sub)\s*)?total(?:\s+weight(?:\s*\(%\))?)?\s*:?$/i.test(text(value));
        const role = text(row.Role), perspective = text(row.Perspective), parameter = text(row['Parameter Description']);
        return (total(parameter) && !perspective) || (total(perspective) && !parameter) || (total(role) && !perspective && !parameter);
    }

    function parseRows(raw, roles) {
        const errors = [], groups = new Map();
        const aliases = {role:'Role', 'role name':'Role', perspective:'Perspective', parameter:'Parameter Description', 'parameter description':'Parameter Description', 'weight (%)':'Weight (%)', weight:'Weight (%)', 'weight %':'Weight (%)', 'perspective description':'Perspective Description', measurement:'Measurement', target:'Target'};
        const columns = (raw[0] || []).map(value => aliases[key(value)] || '');
        const required = headers.slice(0, 4);
        required.forEach(name => { if (!columns.includes(name)) errors.push(`Missing column: ${name}.`); });
        const seenColumns = new Set();
        columns.filter(Boolean).forEach(name => { if (seenColumns.has(name)) errors.push(`Duplicate column: ${name}.`); seenColumns.add(name); });
        if (errors.length) return { groups: [], errors };
        const rows = raw.slice(1).map((values, index) => ({ values, line:index+2 })).filter(({values}) => values.some(value => key(value)));
        if (!rows.length || rows.length > 5000) return { groups:[], errors:['Upload between 1 and 5,000 parameter rows.'] };
        for (const {values, line} of rows) {
            const row = Object.fromEntries(columns.map((name, index) => [name, values[index] ?? '']));
            if (isWeightTotalRow(row)) continue;
            // Unused template slots are not parameters and do not replace a role.
            if (!key(row['Parameter Description']) && (!key(row['Weight (%)']) || Number(row['Weight (%)']) === 0) && !key(row.Target)) continue;
            const matches = roles.filter(role => key(role.name) === key(row.Role));
            if (matches.length !== 1) { errors.push(`Row ${line}: ${matches.length ? 'Ambiguous' : 'Unknown'} role "${text(row.Role)}". Use an existing role from the reference sheet.`); continue; }
            const role = matches[0];
            if (!groups.has(String(role.id))) groups.set(String(role.id), { id:String(role.id), name:role.name, expected:signature(role), parameters:[], appraisal_sections:[], errors:[], lines:[], seen:new Set() });
            const group = groups.get(String(role.id));
            const fail = message => { const error = `Row ${line}: ${message}`; errors.push(error); group.errors.push(error); };
            const name = text(row['Parameter Description']), perspective = text(row.Perspective);
            if (!perspective || perspective.length > 200) fail('Perspective is required and must be at most 200 characters.');
            if (!name || name.length > 2000) fail('Parameter description is required and must be at most 2,000 characters.');
            // A parameter name is the saved-rating key, so it must be unique across all perspectives of a role.
            if (group.seen.has(key(name))) fail(`Duplicate parameter "${name}" for ${role.name}.`);
            group.seen.add(key(name));
            const weightText = text(row['Weight (%)']).replace(/%$/, '').trim();
            const weight = Number(weightText);
            if (!/^\d+(?:\.\d{1,4})?$/.test(weightText) || !Number.isFinite(weight) || weight <= 0 || weight > 100) fail('Weight must be greater than 0 and at most 100 (for example, 25).');
            const measurement = key(row.Measurement) || 'rating';
            if (!types.includes(measurement)) fail(`Invalid measurement "${measurement}". Use ${types.join(', ')}.`);
            const description = text(row['Perspective Description']);
            let section = group.appraisal_sections.find(section => key(section.name) === key(perspective));
            if (!section) { section = {name:perspective, description}; group.appraisal_sections.push(section); }
            else if (description && section.description && description !== section.description) fail(`Conflicting descriptions for perspective "${perspective}".`);
            else if (description) section.description = description;
            group.parameters.push({name, weight, measurement_type:measurement, target:text(row.Target), perspective_name:section.name, perspective_description:description, perspective_sort_order:group.appraisal_sections.indexOf(section)+1, parameter_sort_order:group.parameters.filter(p => key(p.perspective_name) === key(perspective)).length+1});
            group.lines.push(line);
        }
        for (const group of groups.values()) {
            const total = group.parameters.reduce((sum, p) => sum + p.weight, 0);
            group.total = Number(total.toFixed(4));
            if (Math.abs(total-100) > .00001) { const error = `${group.name}: parameter weights total ${group.total}%; they must total 100%.`; group.errors.push(error); errors.push(error); }
            group.parameters.forEach(parameter => { parameter.perspective_description = group.appraisal_sections.find(s => s.name === parameter.perspective_name).description; });
            delete group.seen;
        }
        if (!groups.size && !errors.length) errors.push('No parameters entered. Fill in parameter descriptions and weights before uploading.');
        return {groups:[...groups.values()], errors};
    }

    function templateRows(roles) {
        const rows = [templateHeaders];
        const defaults = ['Innovation and Learning', 'Customer', 'Core Function', 'Internal Business Process', 'Interpersonal Skills', 'Financial'];
        [...roles].sort((a,b)=>String(a.name || '').localeCompare(String(b.name || ''), undefined, {numeric:true})).forEach((role, roleIndex) => {
            if (roleIndex) rows.push([]);
            let parameters = role.parameters;
            if (typeof parameters === 'string') {
                try { parameters = JSON.parse(parameters); } catch { parameters = parameters.split(',').map(name=>({name:name.trim()})); }
            }
            parameters = (Array.isArray(parameters) ? parameters : []).map(p=>typeof p === 'string' ? {name:p} : p || {});
            const sections = new Map();
            (Array.isArray(role.appraisal_sections) ? role.appraisal_sections : []).forEach(section=>{
                if (key(section.name)) sections.set(key(section.name), {name:section.name, description:section.description || '', parameters:[]});
            });
            parameters.forEach(p=>{
                const perspective = p.perspective_name || p.section_name || p.category || 'General Performance';
                if (!sections.has(key(perspective))) sections.set(key(perspective), {name:perspective, description:p.perspective_description || '', parameters:[]});
                sections.get(key(perspective)).parameters.push(p);
            });
            if (!sections.size) defaults.forEach(name=>sections.set(key(name), {name,description:'',parameters:[]}));
            const roleStart = rows.length;
            sections.forEach(section=>{
                section.parameters.forEach(p=>rows.push([role.name, section.name, p.name || p.parameter || '', p.weight ?? '',
                    p.perspective_description || section.description, p.measurement_type || 'rating', p.target ?? '']));
                for (let i=section.parameters.length;i<5;i++) rows.push([role.name, section.name, '', '', section.description, 'rating', '']);
            });
            const total = rows.slice(roleStart).reduce((sum,row)=>sum+(Number(row[3])||0),0);
            rows.push([role.name, '', 'TOTAL WEIGHT', total, total===100?'Complete':'Must total 100%', '', '']);
        });
        return rows;
    }

    function templateSheet(XLSX, records) {
        const rows = templateRows(records);
        const sheet = XLSX.utils.aoa_to_sheet(rows);
        let start = 2;
        rows.forEach((row,index)=>{
            if (!row.length) { start=index+2; return; }
            if (row[2] !== 'TOTAL WEIGHT' || row[1]) return;
            const excelRow = index+1;
            const style = {font:{bold:true,color:{rgb:'185C3C'}},fill:{fgColor:{rgb:'E5F2E9'}}};
            sheet[XLSX.utils.encode_cell({r:index,c:3})] = {t:'n',v:row[3],f:`SUM(D${start}:D${excelRow-1})`,s:style};
            sheet[XLSX.utils.encode_cell({r:index,c:4})] = {t:'s',v:row[4],f:`IF(D${excelRow}=100,"Complete","Must total 100%")`,s:style};
            [0,2].forEach(c=>{const cell=sheet[XLSX.utils.encode_cell({r:index,c})];if(cell)cell.s=style;});
        });
        return sheet;
    }

    function readWithTimeout(task, message, timeoutMs = 30000) {
        let timer;
        return Promise.race([
            Promise.resolve().then(task),
            new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(message)), timeoutMs); })
        ]).finally(() => clearTimeout(timer));
    }

    async function saveRole(db, organizationId, group, onProgress = () => {}) {
        if (!organizationId || group.errors?.length) throw new Error('Only validated roles can be imported.');
        const roleRef = db.collection('roles').doc(group.id);
        // Include legacy appraisals that are linked through staff rather than role_id.
        onProgress('Checking existing appraisals');
        const [staff,direct] = await readWithTimeout(() => Promise.all([
            db.collection('staff').where('organization_id','==',organizationId).get(),
            db.collection('appraisals').where('role_id','==',group.id).get()
        ]), 'Loading existing appraisals timed out. Check your connection and retry.');
        const records = new Map(direct.docs.map(doc => [doc.id,doc]));
        const assignedStaff = staff.docs.filter(doc => String(doc.data().role_id) === String(group.id));
        for (let offset=0;offset<assignedStaff.length;offset+=10) {
            onProgress(`Checking staff history ${offset+1}-${Math.min(offset+10,assignedStaff.length)} of ${assignedStaff.length}`);
            const histories = await readWithTimeout(() => Promise.all(assignedStaff.slice(offset,offset+10).map(employee =>
                db.collection('appraisals').where('staff_id','==',employee.id).get()
            )), 'Loading staff appraisal history timed out. No role changes were made for this role. Check your connection and retry.');
            histories.forEach(history => history.docs.forEach(doc => { if (!doc.data().role_id || String(doc.data().role_id) === group.id) records.set(doc.id,doc); }));
        }
        const candidates = [...records.values()].filter(doc => !doc.data().role_snapshot && (!doc.data().organization_id || String(doc.data().organization_id) === String(organizationId)));
        if (candidates.length > 450) throw new Error(`${group.name} has more than 450 appraisal records. Its configuration was not changed; contact Support to archive its configuration in batches.`);
        onProgress('Saving parameters and preserving history');
        return db.runTransaction(async transaction => {
            const current = await transaction.get(roleRef);
            if (!current.exists || String(current.data().organization_id) !== String(organizationId)) throw new Error('Role is no longer available in this organization.');
            const old = current.data();
            if (signature(old) !== group.expected) throw new Error(`${group.name} changed after preview. Preview the workbook again before importing.`);
            const appraisals = await Promise.all(candidates.map(doc => transaction.get(doc.ref)));
            const snapshot = {id:group.id, name:old.name, parameters:old.parameters || [], appraisal_sections:old.appraisal_sections || []};
            let preserved = 0;
            appraisals.forEach(doc => {
                if (!doc.exists) return;
                const row = doc.data();
                if ((row.role_id && String(row.role_id) !== group.id) || row.role_snapshot || (row.organization_id && String(row.organization_id) !== String(organizationId))) return;
                transaction.update(doc.ref, {role_snapshot:snapshot});
                preserved++;
            });
            transaction.update(roleRef, {parameters:group.parameters, appraisal_sections:group.appraisal_sections, updated_at:new Date().toISOString()});
            return preserved;
        });
    }

    const api = {parseRows, saveRole, headers, signature, templateRows, templateSheet, templateHeaders, isWeightTotalRow, readWithTimeout};
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    root.RoleParameterImport = api;
    if (typeof document === 'undefined') return;
    let raw = [], plan = {groups:[],errors:[]}, busy = false, saved = new Set();
    async function fetchRoles(roleIds = null) {
        if (!currentOrg) throw new Error('Organization details are not loaded. Refresh and try again.');
        if (!root.firebaseDb) throw new Error('Database connection is unavailable. Refresh and retry.');
        const documents = [];
        if (roleIds) {
            const ids = [...new Set(roleIds.map(String))];
            for (let offset=0;offset<ids.length;offset+=10) {
                const snapshots = await readWithTimeout(() => Promise.all(ids.slice(offset,offset+10).map(id=>root.firebaseDb.collection('roles').doc(id).get())), 'Loading selected roles timed out. Check your connection and retry.');
                documents.push(...snapshots.filter(doc=>doc.exists));
            }
        } else {
            const snapshot = await readWithTimeout(() => root.firebaseDb.collection('roles').where('organization_id','==',currentOrg).get(), 'Loading roles timed out. Check your connection and try again.');
            documents.push(...snapshot.docs);
        }
        return documents.filter(doc=>String(doc.data().organization_id)===String(currentOrg)).map(doc=>({...doc.data(),id:doc.id}));
    }
    root.openRoleParameterUpload = function () {
        if (document.getElementById('roleParameterUpload')) return;
        raw=[]; plan={groups:[],errors:[]}; saved=new Set(); busy=false;
        const modal=document.createElement('div');
        modal.id='roleParameterUpload'; modal.className='modal'; modal.style.display='flex';
        modal.innerHTML=`<div class="modal-content" role="dialog" aria-modal="true" aria-labelledby="roleUploadTitle">
            <div class="modal-header"><div><h2 id="roleUploadTitle">Upload appraisal parameters</h2><p>Configure several roles in one Excel workbook</p></div><button type="button" id="roleUploadClose" aria-label="Close upload">&times;</button></div>
            <div class="modal-body"><p class="role-import-notice"><strong>Replace configuration for the roles in your file.</strong> Other roles stay unchanged. Existing appraisal records retain their previous parameters and weights.</p>
            <div class="role-import-toolbar"><button type="button" class="btn btn-secondary" id="roleUploadTemplate">Download Excel template</button><label>Choose Excel file<input id="roleUploadFile" type="file" accept=".xlsx,.xls"></label></div>
            <p class="role-import-help">Required: Role, Perspective, Parameter Description, Weight (%). Use existing role names. Weights must total 100% per role. New perspectives can be named in the workbook.</p>
            <p id="roleUploadProgress" role="status" aria-live="polite"></p><p id="roleUploadSummary" role="status" aria-live="polite">Choose a workbook to preview its configuration.</p><div id="roleUploadErrors" role="alert" tabindex="-1"></div><div id="roleUploadPreview"></div></div>
            <div class="role-import-footer"><p id="roleUploadMessage" role="status" aria-live="polite">No changes are made until you import.</p><button type="button" class="btn btn-primary" id="roleUploadApply" disabled>Replace role parameters</button></div></div>`;
        modal.insertAdjacentHTML('beforeend', '<div id="roleUploadResult" class="role-import-result" hidden><section class="role-import-result-card" role="alertdialog" aria-modal="true" aria-labelledby="roleUploadResultTitle" aria-describedby="roleUploadResultMessage"><span id="roleUploadResultIcon" aria-hidden="true"></span><h2 id="roleUploadResultTitle"></h2><p id="roleUploadResultMessage"></p><button type="button" class="btn btn-primary" id="roleUploadResultDone">Back to upload</button></section></div>');
        document.body.appendChild(modal);
        const $=id=>modal.querySelector('#'+id);
        const render=()=>{
            const pending=plan.groups.filter(g=>!saved.has(g.id));
            $('roleUploadSummary').textContent=plan.groups.length ? `${plan.groups.length} roles | ${plan.groups.reduce((n,g)=>n+g.parameters.length,0)} parameters | ${plan.errors.length} validation issues` : 'Choose a workbook to preview its configuration.';
            $('roleUploadErrors').innerHTML=plan.errors.length ? `<strong>Correct these issues and upload again:</strong><ul>${plan.errors.slice(0,100).map(error=>`<li>${esc(error)}</li>`).join('')}</ul>${plan.errors.length>100 ? '<p>Only the first 100 issues are shown.</p>':''}` : '';
            $('roleUploadPreview').innerHTML=plan.groups.map(group=>`<details class="role-import-group" ${plan.groups.length===1?'open':''}><summary><strong>${esc(group.name)}</strong><span>${group.appraisal_sections.length} perspectives | ${group.parameters.length} parameters | ${esc(group.total)}% <b>${saved.has(group.id)?'Imported':group.errors.length?'Needs correction':'Ready to replace'}</b></span></summary><div class="role-import-table"><table><thead><tr><th>Perspective</th><th>Parameter description</th><th>Weight</th><th>Measurement</th><th>Target</th></tr></thead><tbody>${group.parameters.map(p=>`<tr><td>${esc(p.perspective_name)}</td><td>${esc(p.name)}</td><td>${esc(p.weight)}%</td><td>${esc(p.measurement_type)}</td><td>${esc(p.target)||'-'}</td></tr>`).join('')}</tbody></table></div></details>`).join('');
            $('roleUploadApply').disabled=busy||!!plan.errors.length||!pending.length;
            $('roleUploadApply').innerHTML=busy?'<span class="role-import-spinner" aria-hidden="true"></span> Importing...':pending.length ? `Replace parameters for ${pending.length} role${pending.length===1?'':'s'}` : 'Replace role parameters';
            ['roleUploadFile','roleUploadClose','roleUploadTemplate'].forEach(id=>$(id).disabled=busy);
        };
        const progress = message => { $('roleUploadProgress').textContent = message; };
        const showError = message => {
            $('roleUploadErrors').textContent = message;
            $('roleUploadMessage').textContent = message;
            $('roleUploadErrors').scrollIntoView({block:'nearest'});
            $('roleUploadErrors').focus();
        };
        const showResult = (tone, message) => {
            const result = $('roleUploadResult');
            result.dataset.tone = tone;
            $('roleUploadResultTitle').textContent = tone === 'success' ? 'Import successful' : 'Import stopped';
            $('roleUploadResultMessage').textContent = message;
            $('roleUploadResultIcon').textContent = tone === 'success' ? 'OK' : '!';
            $('roleUploadResultDone').textContent = tone === 'success' ? 'Done' : 'Back to upload';
            result.hidden = false;
            $('roleUploadResultDone').focus();
        };
        $('roleUploadResultDone').onclick = () => {
            const success = $('roleUploadResult').dataset.tone === 'success';
            $('roleUploadResult').hidden = true;
            if (success) $('roleUploadClose').click();
            else $('roleUploadApply').focus();
        };
        $('roleUploadClose').onclick=()=>{if(!busy){modal.remove();document.querySelector('[onclick="openRoleParameterUpload()"]')?.focus();}};
        modal.addEventListener('keydown',event=>{if(event.key==='Escape'&&!busy)$('roleUploadClose').click();});
        $('roleUploadTemplate').onclick=async()=>{
            if(busy)return;busy=true;render();
            try {
                if(!root.XLSX)throw new Error('Excel tools could not load. Check your connection and retry.');
                const records=await fetchRoles(),book=XLSX.utils.book_new();
                const sheet=templateSheet(XLSX,records);
                sheet['!cols']=[32,28,65,14,55,18,24].map(wch=>({wch}));
                headers.forEach((_,c)=>{sheet[XLSX.utils.encode_cell({r:0,c})].s={font:{bold:true,color:{rgb:'FFFFFF'}},fill:{fgColor:{rgb:'185C3C'}}};});
                XLSX.utils.book_append_sheet(book,sheet,'Parameters');
                const reference=[['Role','Perspective','Description']];
                records.forEach(role=>{
                    const sections=Array.isArray(role.appraisal_sections)?role.appraisal_sections:[];
                    if(!sections.length)reference.push([role.name,'','']);
                    sections.forEach(section=>reference.push([role.name,section.name,section.description||'']));
                });
                XLSX.utils.book_append_sheet(book,XLSX.utils.aoa_to_sheet(reference),'Role reference');
                XLSX.utils.book_append_sheet(book,XLSX.utils.aoa_to_sheet([
                    ['Instructions'],['The Parameters sheet contains your existing roles and parameters. Edit the rows directly.'],['Every perspective has at least five parameter slots. Existing parameters are retained; fill the empty slots as needed. Unused blank slots and separator rows are ignored.'],['Remove all rows for roles you do not want to update.'],['One parameter per row. Only existing role names are accepted (case and extra spaces are ignored).'],
                    ['Each role in the file replaces the complete role parameter and perspective configuration. Leave other roles out.'],
                    ['Weights must total exactly 100% for each role. Enter 25 for 25%; an Excel percentage cell formatted as 25% is also supported.'],
                    ['Parameter descriptions must be unique within a role, including across perspectives.'],
                    ['Perspective Description, Measurement and Target are optional. Measurement defaults to rating.'],
                    ['Measurements: '+types.join(', ')],['Weight totals calculate automatically beneath each role. Each total must reach 100%. Keep these summary rows; upload ignores them.'],['Do not use formulas in parameter rows. Paste calculated parameter values before uploading.'],
                    ['New perspectives are created from the names you enter. Existing appraisals retain their previous configuration.'],
                    ['Examples (do not copy the example role names unless those roles exist):'],
                    templateHeaders,['General Services Officer','Core Function','Purchase requests processed within SLA',25,'','rating',''],
                    ['General Services Officer','Core Function','Assets verified against the asset register',75,'','rating','']
                ]),'Instructions');
                XLSX.writeFile(book,'Appraisal-Parameters-Template.xlsx');
            }catch(error){$('roleUploadMessage').textContent=error.message;}finally{busy=false;render();}
        };
        $('roleUploadFile').onchange=async event=>{
            if(busy)return;raw=[];plan={groups:[],errors:[]};saved.clear();busy=true;render();progress('Reading the Excel file...');
            try {
                const file=event.target.files[0];if(!file)return;
                if(!/\.(xlsx|xls)$/i.test(file.name)||file.size>10*1024*1024)throw new Error('Choose an .xlsx or .xls file smaller than 10 MB.');
                if(!root.XLSX)throw new Error('Excel tools could not load. Check your connection and retry.');
                const bytes=await readWithTimeout(()=>file.arrayBuffer(),'Reading the Excel file timed out. Select the file again.');
                const book=XLSX.read(bytes,{type:'array',cellNF:true});
                const sheet=book.Sheets.Parameters||book.Sheets[book.SheetNames[0]];
                if(!sheet||!sheet['!ref'])throw new Error('The Parameters worksheet is empty.');
                const range=XLSX.utils.decode_range(sheet['!ref']);
                if(range.e.r>5001||range.e.c>30)throw new Error('Use at most 5,000 parameter rows and 31 columns.');
                raw=XLSX.utils.sheet_to_json(sheet,{header:1,defval:'',blankrows:true});
                const parameterColumn=(raw[0]||[]).findIndex(value=>['parameter','parameter description'].includes(key(value)));
                const perspectiveColumn=(raw[0]||[]).findIndex(value=>key(value)==='perspective');
                const roleColumn=(raw[0]||[]).findIndex(value=>['role','role name'].includes(key(value)));
                const cells=Object.keys(sheet).filter(address=>address[0]!=='!');
                for(const address of cells){
                    const rowIndex=XLSX.utils.decode_cell(address).r;
                    const summary=rowIndex>0&&isWeightTotalRow({Role:raw[rowIndex]?.[roleColumn],Perspective:raw[rowIndex]?.[perspectiveColumn],'Parameter Description':raw[rowIndex]?.[parameterColumn]});
                    if(!summary&&(sheet[address].f||sheet[address].t==='e'))throw new Error(`Cell ${address}: replace formulas and Excel errors in parameter rows with valid values before uploading.`);
                }
                const weightColumn=(raw[0]||[]).findIndex(value=>['weight (%)','weight','weight %'].includes(key(value)));
                if(weightColumn>=0)for(let r=1;r<raw.length;r++){
                    const cell=sheet[XLSX.utils.encode_cell({r,c:weightColumn})];
                    if(cell?.t==='n'&&/%/.test(cell.z||''))raw[r][weightColumn]=Number((cell.v*100).toFixed(4));
                }
                progress('Validating parameters against your existing roles...');
                plan=parseRows(raw,await fetchRoles());
                $('roleUploadMessage').textContent=plan.errors.length?'Correct the flagged rows before importing.':'Expand each role to review its replacement configuration, then import.';
            }catch(error){plan={groups:[],errors:[error.message]};$('roleUploadMessage').textContent='No changes were made.';}finally{busy=false;render();progress(plan.errors.length?'Upload needs correction.':plan.groups.length?'Preview ready. Review the roles below before importing.':'');if(plan.errors.length)$('roleUploadErrors').scrollIntoView({block:'nearest'});}
        };
        $('roleUploadApply').onclick=async()=>{
            if(busy){progress('Import is still running. Wait for the current role to finish.');return;}
            if(plan.errors.length){showResult('error',plan.errors.join('\n'));return;}
            if(!plan.groups.length){showResult('error','Choose an Excel file and wait for its preview before importing.');return;}
            if(root.navigator?.onLine === false){showError('You are offline. Reconnect to the internet, then click Replace parameters again.');return;}
            busy=true;render();let preserved=0,successMessage='',failure='',currentRole='';
            progress('Checking the latest role configuration...');
            try {
                const pending=plan.groups.filter(g=>!saved.has(g.id));
                const records=await fetchRoles(pending.map(group=>group.id));
                if(pending.some(group=>{const role=records.find(r=>String(r.id)===group.id);return !role||signature(role)!==group.expected;}))throw new Error('A role changed after preview. Upload the workbook again to review its latest configuration.');
                if(!root.firebaseDb)throw new Error('Database connection is unavailable. Refresh and retry.');
                for(let index=0;index<pending.length;index++){
                    const group=pending[index];currentRole=group.name;
                    const stage=message=>progress(`Role ${index+1} of ${pending.length}: ${group.name} - ${message}`);
                    const slowTimer=setTimeout(()=>stage('Still waiting for the database. Keep this window open while the save is confirmed.'),20000);
                    try{preserved+=await saveRole(root.firebaseDb,currentOrg,group,stage);}
                    finally{clearTimeout(slowTimer);}
                    saved.add(group.id);render();
                }
                progress('Import complete. Refreshing the role list...');
                let refreshWarning='';
                try{await readWithTimeout(()=>loadRoles(),'Refreshing the role list timed out.');}catch(error){refreshWarning=' The import is saved; refresh this page to reload the role list.';}
                const importedParameters=plan.groups.filter(group=>saved.has(group.id)).reduce((total,group)=>total+group.parameters.length,0);
                successMessage=`Successfully imported ${importedParameters} parameters for ${saved.size} role${saved.size===1?'':'s'}. Existing appraisal records have been preserved.${refreshWarning}`;
                $('roleUploadMessage').textContent=successMessage;
            }catch(error){
                console.error('Appraisal parameter import failed:',error);
                const detail=error?.message||String(error||'Unknown database error.');
                failure=`${currentRole?'Unable to finish '+currentRole+'. ':''}${saved.size?`${saved.size} roles were already imported; retry to continue with the remaining roles. `:'No roles were imported. '}${detail}${error?.code?' ('+error.code+')':''}`;
            }finally{busy=false;render();}
            if(failure){
                progress('Import stopped. See the error below.');showError(failure);
                showResult('error',failure);
            }else{
                progress('Import completed successfully.');
                showResult('success',successMessage);
            }
        };
        $('roleUploadClose').focus();
    };
})(typeof window !== 'undefined'?window:globalThis);
