// HR-owned assignment. Existing supervisor review screens remain available.
let hrAssignmentReturnFocus;
function closeHrKpiAssignment() {
    closeHrKpiConflict();
    document.getElementById('hrKpiAssignModal')?.remove();
    hrAssignmentReturnFocus?.focus();
}

function closeHrKpiConflict() {
    document.getElementById('hrKpiConflictModal')?.remove();
    document.querySelector('#hrAssignForm button[type="submit"]')?.focus();
}

function showHrKpiConflict(problems, group) {
    closeHrKpiConflict();
    const modal = document.createElement('div');
    modal.id = 'hrKpiConflictModal';
    modal.className = 'hr-kpi-conflict-modal';
    modal.innerHTML = `<div class="hr-kpi-conflict-card" role="alertdialog" aria-modal="true" aria-labelledby="hrKpiConflictTitle">
      <div class="hr-kpi-conflict-head">
        <div><span>Assignment blocked</span><h3 id="hrKpiConflictTitle">Resolve KPI conflicts</h3></div>
        <button type="button" aria-label="Close conflict details" data-conflict-close>&times;</button>
      </div>
      <p>Nothing was assigned. Resolve the staff conflicts below, then try again.</p>
      <div class="hr-kpi-conflict-list">
        ${problems.map(problem => `<article>
          <strong>${escapeHtml(problem.staffName)}</strong>
          ${problem.hasDuplicate ? '<p>A KPI with the same name already exists in the selected period.</p>' : ''}
          ${problem.totalWeight > 100 ? `<div class="hr-kpi-weight-equation"><span>Existing <b>${problem.existingWeight}%</b></span><i>+</i><span>This group <b>${problem.incomingWeight}%</b></span><i>=</i><span class="is-over">Total <b>${problem.totalWeight}%</b></span></div>` : ''}
        </article>`).join('')}
      </div>
      <div class="hr-kpi-resolution">
        <strong>How to resolve it</strong>
        <ul>
          <li>Reduce this group’s KPI weights so each employee remains at or below 100%.</li>
          <li>Choose another period, or review the employee’s existing KPI assignments.</li>
          <li>Use Specific staff and deselect employees who already have conflicting KPIs.</li>
        </ul>
      </div>
      <div class="hr-kpi-conflict-actions">
        <button type="button" class="btn btn-secondary" data-conflict-close>Adjust selection</button>
        <button type="button" class="btn btn-secondary" data-conflict-status>Review existing KPIs</button>
        <button type="button" class="btn btn-primary" data-conflict-edit>Edit KPI group</button>
      </div>
    </div>`;
    (document.getElementById('hrKpiAssignModal') || document.body).appendChild(modal);
    modal.querySelectorAll('[data-conflict-close]').forEach(button => button.addEventListener('click', closeHrKpiConflict));
    modal.querySelector('[data-conflict-status]')?.addEventListener('click', () => {
        closeHrKpiAssignment();
        switchKpiTab('status');
    });
    modal.querySelector('[data-conflict-edit]')?.addEventListener('click', () => {
        closeHrKpiAssignment();
        editGroup(group.id);
    });
    modal.addEventListener('click', event => { if (event.target === modal) closeHrKpiConflict(); });
    modal.querySelector('[data-conflict-close]')?.focus();
}

function selectedHrKpiStaffIds() {
    return [...document.querySelectorAll('#hrAssignStaffList input[type="checkbox"]:checked')]
        .map(input => input.value);
}

function hrKpiAssignmentRoles() {
    const roles = new Map();
    staffList.forEach(staff => {
        const label = String(staff.role || '').trim();
        if (!label) return;
        const value = staff.role_id ? `id:${staff.role_id}` : `name:${label}`;
        if (!roles.has(value)) roles.set(value, label);
    });
    return [...roles.entries()].sort((a, b) => a[1].localeCompare(b[1]));
}

function hrKpiAssignmentStaff() {
    const mode = document.querySelector('input[name="hrAssignMode"]:checked')?.value || 'staff';
    if (mode === 'role') {
        const role = document.getElementById('hrAssignRole')?.value || '';
        return role ? staffList.filter(staff => staffMatchesRole(staff, role)) : [];
    }
    const ids = selectedHrKpiStaffIds();
    return staffList.filter(staff => ids.includes(String(staff.id)));
}

function updateHrKpiAssignmentMode() {
    const mode = document.querySelector('input[name="hrAssignMode"]:checked')?.value || 'staff';
    const staffPanel = document.getElementById('hrAssignStaffPanel');
    const rolePanel = document.getElementById('hrAssignRolePanel');
    if (staffPanel) staffPanel.hidden = mode !== 'staff';
    if (rolePanel) rolePanel.hidden = mode !== 'role';
    const roleCount = document.getElementById('hrAssignRoleCount');
    if (roleCount) {
        const count = mode === 'role' ? hrKpiAssignmentStaff().length : 0;
        roleCount.textContent = count ? `${count} staff member${count === 1 ? '' : 's'} in this role` : 'Select a role to see matching staff';
    }
}

function updateHrKpiStaffSelection() {
    const selected = selectedHrKpiStaffIds();
    const count = document.getElementById('hrAssignStaffCount');
    const selectAll = document.getElementById('hrAssignSelectAll');
    const visible = [...document.querySelectorAll('#hrAssignStaffList .hr-assign-staff-option')]
        .filter(option => !option.hidden)
        .map(option => option.querySelector('input'));
    if (count) count.textContent = `${selected.length} staff selected`;
    if (selectAll) {
        selectAll.checked = visible.length > 0 && visible.every(input => input.checked);
        selectAll.indeterminate = visible.some(input => input.checked) && !selectAll.checked;
    }
}

function filterHrKpiStaff(value = '') {
    const query = String(value).trim().toLowerCase();
    document.querySelectorAll('#hrAssignStaffList .hr-assign-staff-option').forEach(option => {
        option.hidden = Boolean(query) && !option.textContent.toLowerCase().includes(query);
    });
    updateHrKpiStaffSelection();
}

function regularKpiAssignmentsForStaff(rows, staffId) {
    return (rows || []).filter(row => !isDepositKpiProgressRow(row) && String(row.staff_id) === String(staffId));
}

function openHrKpiAssignment(groupId) {
    const group = kpiGroups.find(row => String(row.id) === String(groupId));
    const items = (groupItems[groupId] || []).filter(item => !isDepositTemplateItem(item));
    if (!group || !items.length) return showPageAlert('error', 'Add parameters before assigning this group.');
    hrAssignmentReturnFocus = document.activeElement;
    const period = currentQuarterPeriod();
    const modal = document.createElement('div');
    modal.id = 'hrKpiAssignModal';
    modal.className = 'modal';
    modal.style.display = 'block';
    modal.innerHTML = `<div class="modal-content" role="dialog" aria-modal="true" aria-labelledby="hrAssignTitle">
      <div class="modal-header"><h2 id="hrAssignTitle">Assign ${escapeHtml(group.name)}</h2><button type="button" aria-label="Close" onclick="closeHrKpiAssignment()">&times;</button></div>
      <form class="modal-body" id="hrAssignForm">
        <p>Assign this configuration to one or more staff members. Supervisors review submitted progress.</p>
        <fieldset class="hr-assign-mode-picker">
          <legend>Assign by</legend>
          <div class="hr-assign-mode-options">
            <label><input type="radio" name="hrAssignMode" value="staff" checked><span><strong>Specific staff</strong><small>Select one or multiple employees</small></span></label>
            <label><input type="radio" name="hrAssignMode" value="role"><span><strong>Role</strong><small>Assign to everyone currently in a role</small></span></label>
          </div>
        </fieldset>
        <fieldset id="hrAssignRolePanel" class="hr-assign-staff-picker" hidden>
          <legend>Role</legend>
          <select id="hrAssignRole"><option value="">Select role</option>${hrKpiAssignmentRoles().map(([value, label]) => `<option value="${escapeHtml(value)}">${escapeHtml(label)}</option>`).join('')}</select>
          <p id="hrAssignRoleCount" class="hr-assign-staff-count" aria-live="polite">Select a role to see matching staff</p>
        </fieldset>
        <fieldset id="hrAssignStaffPanel" class="hr-assign-staff-picker">
          <legend>Staff members</legend>
          <div class="hr-assign-staff-toolbar">
            <input id="hrAssignStaffSearch" type="search" placeholder="Search staff" aria-label="Search staff">
            <label class="hr-assign-select-all"><input id="hrAssignSelectAll" type="checkbox"> Select all shown</label>
          </div>
          <div id="hrAssignStaffList" class="hr-assign-staff-list" role="group" aria-label="Select staff members">
            ${staffList.map(staff => `<label class="hr-assign-staff-option"><input type="checkbox" value="${escapeHtml(staff.id)}"><span><strong>${escapeHtml(staffDisplayName(staff))}</strong><small>${escapeHtml(staffMeta(staff) || '')}</small></span></label>`).join('') || '<p>No staff members are available.</p>'}
          </div>
          <p id="hrAssignStaffCount" class="hr-assign-staff-count" aria-live="polite">0 staff selected</p>
        </fieldset>
        <div class="form-row-2"><div class="form-group"><label for="hrAssignStart">Period start</label><input id="hrAssignStart" type="date" required value="${period.periodStart}"></div><div class="form-group"><label for="hrAssignEnd">Period end</label><input id="hrAssignEnd" type="date" required value="${period.periodEnd}"></div></div>
        <div class="assignment-preview">${items.map(item => `<p><strong>${escapeHtml(item.parameter_name)}</strong><span>${escapeHtml(item.default_target)} ${escapeHtml(item.target_unit || '')} &middot; ${Number(item.default_weight || 0)}%</span></p>`).join('')}</div>
        <p id="hrAssignError" role="alert"></p>
        <button type="submit" class="btn btn-primary">Assign KPIs</button>
      </form></div>`;
    document.body.appendChild(modal);
    modal.addEventListener('click', event => { if (event.target === modal) closeHrKpiAssignment(); });
    modal.querySelector('#hrAssignStaffSearch')?.focus();
    modal.querySelectorAll('input[name="hrAssignMode"]').forEach(input => input.addEventListener('change', updateHrKpiAssignmentMode));
    modal.querySelector('#hrAssignRole')?.addEventListener('change', updateHrKpiAssignmentMode);
    modal.querySelector('#hrAssignStaffSearch')?.addEventListener('input', event => filterHrKpiStaff(event.target.value));
    modal.querySelector('#hrAssignStaffList')?.addEventListener('change', updateHrKpiStaffSelection);
    modal.querySelector('#hrAssignSelectAll')?.addEventListener('change', event => {
        document.querySelectorAll('#hrAssignStaffList .hr-assign-staff-option:not([hidden]) input').forEach(input => {
            input.checked = event.target.checked;
        });
        updateHrKpiStaffSelection();
    });
    modal.querySelector('form').addEventListener('submit', async event => {
        event.preventDefault();
        const button = event.target.querySelector('[type="submit"]');
        const inlineError = document.getElementById('hrAssignError');
        if (inlineError) inlineError.textContent = '';
        button.disabled = true;
        try {
            const mode = document.querySelector('input[name="hrAssignMode"]:checked')?.value || 'staff';
            const selectedStaff = hrKpiAssignmentStaff();
            const staffIds = selectedStaff.map(staff => String(staff.id));
            const start = document.getElementById('hrAssignStart').value;
            const end = document.getElementById('hrAssignEnd').value;
            if (!staffIds.length) throw new Error(mode === 'role' ? 'Select a role that has at least one staff member.' : 'Select at least one staff member.');
            if (!start || !end || end < start) throw new Error('Select a valid assignment period.');
            const {data: existing, error: readError} = await supabaseClient.from('staff_kpi_progress').select('*').in('staff_id', staffIds).lte('period_start', end).gte('period_end', start);
            if (readError) throw readError;
            const templateRows = items.map(item => {
                const error = HRHubKpi.validateValue(item.measurement_type, item.default_target, true);
                if (error) throw new Error(item.parameter_name + ': ' + error);
                return {organization_id: currentOrg, group_id: group.id, created_at: new Date().toISOString(), updated_at: new Date().toISOString(),
                    parameter_name: item.parameter_name, measurement_type: item.measurement_type,
                    target_value: String(item.default_target), target_unit: item.target_unit || '', current_value: '',
                    direction: ['time', 'yesno'].includes(item.measurement_type) ? getDefaultDirection(item.measurement_type) : (item.direction || getDefaultDirection(item.measurement_type)), weight: Number(item.default_weight || 0),
                    period_start: start, period_end: end, status: 'active', notes: 'Assigned by HR from ' + group.name};
            });
            const incomingWeight = templateRows.reduce((sum, row) => sum + Number(row.weight || 0), 0);
            const problems = selectedStaff.flatMap(staff => {
                const staffExisting = regularKpiAssignmentsForStaff(existing, staff.id);
                const hasDuplicate = staffExisting.some(row => templateRows.some(item => item.parameter_name.trim().toLowerCase() === String(row.parameter_name).trim().toLowerCase()));
                const existingWeight = staffExisting.reduce((sum, row) => sum + Number(row.weight || 0), 0);
                const totalWeight = existingWeight + incomingWeight;
                if (hasDuplicate || totalWeight > 100) return [{
                    staffName: staffDisplayName(staff), hasDuplicate, existingWeight, incomingWeight, totalWeight
                }];
                return [];
            });
            if (problems.length) {
                showHrKpiConflict(problems, group);
                return;
            }
            const rows = selectedStaff.flatMap(staff => templateRows.map(row => ({ ...row, staff_id: staff.id })));
            const {error} = await supabaseClient.from('staff_kpi_progress').insert(rows);
            if (error) throw error;
            closeHrKpiAssignment();
            await loadKpiProgress();
            renderKpiManagement();
            showPageAlert('success', `${group.name} assigned to ${selectedStaff.length} staff member${selectedStaff.length === 1 ? '' : 's'}.`);
        } catch (error) {
            document.getElementById('hrAssignError').textContent = error.message || String(error);
        } finally { button.disabled = false; }
    });
}
// Keep keyboard focus inside configuration dialogs.
document.addEventListener('keydown', event => {
    const conflict = document.getElementById('hrKpiConflictModal');
    const summary = document.getElementById('kpiSummaryModal');
    const modal = conflict || summary || document.getElementById('hrKpiAssignModal') || (document.getElementById('groupModal')?.style.display === 'block' ? document.getElementById('groupModal') : null);
    if (!modal) return;
    if (event.key === 'Escape') {
        if (conflict) closeHrKpiConflict();
        else if (summary) closeKpiSummaryModal();
        else closeHrKpiAssignment();
    }
    if (event.key !== 'Tab') return;
    const elements = [...modal.querySelectorAll('button, input, select, textarea, [tabindex="0"]')].filter(el => !el.disabled && el.offsetParent !== null);
    const first = elements[0], last = elements[elements.length - 1];
    if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
    else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
});
