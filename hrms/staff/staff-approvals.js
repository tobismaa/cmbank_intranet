// staff-approvals.js

function calcLeaveDays(startDateStr, endDateStr) {
    if (!startDateStr || !endDateStr) return '';
    const start = new Date(startDateStr);
    const end = new Date(endDateStr);
    if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) return '';
    if (end < start) return '';

    let count = 0;
    const cur = new Date(start.getFullYear(), start.getMonth(), start.getDate());
    const last = new Date(end.getFullYear(), end.getMonth(), end.getDate());
    while (cur <= last) {
        const day = cur.getDay();
        if (day !== 0 && day !== 6) count += 1;
        cur.setDate(cur.getDate() + 1);
    }

    return count > 0 ? String(count) : '';
}

function fmtStatus(status) {
    const s = String(status || '').toLowerCase();
    if (s === 'pending_supervisor') return '<span class="status pending">Pending Supervisor</span>';
    if (s === 'pending_hr') return '<span class="status pending">Pending HR</span>';
    if (s === 'reviewed') return '<span class="status approved">Supervisor Reviewed</span>';
    if (s === 'closed') return '<span class="status approved">Closed</span>';
    if (s === 'expired') return '<span class="status pending">Expired</span>';
    if (s === 'approved') return '<span class="status approved">Approved</span>';
    if (s === 'returned') return '<span class="status rejected">Returned to You</span>';
    if (s === 'pending_staff_final') return '<span class="status pending">Final Comments</span>';
    if (s === 'rejected') return '<span class="status rejected">Rejected</span>';
    return `<span class="status ${s || 'pending'}">${status || 'pending'}</span>`;
}

function calculateKpiAchievement(kpi) {
    if (window.HRHubKpi?.calculateAchievement) return window.HRHubKpi.calculateAchievement(kpi);
    const target = Number(kpi?.target_value);
    const current = Number(kpi?.current_value);
    if (!Number.isFinite(target) || !Number.isFinite(current) || target === 0) return 0;
    return Math.max(0, Math.min(100, Math.round((current / target) * 100)));
}

function buildCumulativeKpiProgress(previousValue, submittedValue) {
    const previous = Number(previousValue || 0);
    const submitted = Number(submittedValue || 0);
    if (Number.isFinite(previous) && Number.isFinite(submitted)) {
        return String(Number((previous + submitted).toFixed(2)));
    }
    return String(submittedValue ?? '');
}

const SUPERVISOR_KPI_MEASUREMENT_TYPES = [
    { value: 'percentage', label: 'Percentage (%)' },
    { value: 'amount', label: 'Amount' },
    { value: 'number', label: 'Number' },
    { value: 'rating', label: 'Rating (1-5)' },
    { value: 'yesno', label: 'Yes/No' },
    { value: 'date', label: 'Date' },
    { value: 'time', label: 'Time' },
    { value: 'ratio', label: 'Ratio' },
    { value: 'index', label: 'Index' }
];

let supervisorKpiStaff = [];
let supervisorKpiGroups = [];
let supervisorKpiGroupItems = {};
let supervisorKpiRows = [];
let supervisorKpiReviewRows = [];
let supervisorKpiReviewStaffById = new Map();
let supervisorKpiReviewSupervisor = null;
let supervisorKpiPendingSubmissionByKpiId = new Map();

function escapeHtml(value) {
    if (value === null || value === undefined) return '';
    return String(value)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function escapeCssAttribute(value) {
    return String(value ?? '').replace(/\\/g, '\\\\').replace(/"/g, '\\"');
}

function staffDisplayName(row) {
    if (!row) return 'Unknown staff';
    const composed = [row.other_names, row.surname].filter(Boolean).join(' ').trim();
    return composed || row.name || row.email || row.staff_number || row.employee_id || 'Unnamed staff';
}

function staffMeta(row) {
    if (!row) return '';
    return [row.role, row.department, row.email, row.staff_number || row.employee_id].filter(Boolean).join(' | ');
}

function getDefaultKpiDirection(type) {
    if (type === 'yesno') return 'binary';
    if (type === 'date') return 'milestone';
    return 'higher_better';
}

function currentKpiQuarterPeriod(now = new Date()) {
    if (window.HRHubKpi?.currentQuarterPeriod) return window.HRHubKpi.currentQuarterPeriod(now);
    const quarter = Math.ceil((now.getMonth() + 1) / 3);
    const year = now.getFullYear();
    const pad = (value) => String(value).padStart(2, '0');
    const startMonth = ((quarter - 1) * 3) + 1;
    const endMonth = quarter * 3;
    const endDay = new Date(year, endMonth, 0).getDate();
    return {
        quarter,
        year,
        quarterLabel: `Q${quarter} ${year}`,
        periodStart: `${year}-${pad(startMonth)}-01`,
        periodEnd: `${year}-${pad(endMonth)}-${pad(endDay)}`
    };
}

function supervisorKpiPeriodPresets() {
    const now = new Date();
    const year = now.getFullYear();
    const presets = [];
    for (let offset = -1; offset <= 1; offset += 1) {
        const presetYear = year + offset;
        for (let quarter = 1; quarter <= 4; quarter += 1) {
            const pad = (value) => String(value).padStart(2, '0');
            const startMonth = ((quarter - 1) * 3) + 1;
            const endMonth = quarter * 3;
            const endDay = new Date(presetYear, endMonth, 0).getDate();
            presets.push({
                value: `${presetYear}-Q${quarter}`,
                label: `Q${quarter} ${presetYear}`,
                start: `${presetYear}-${pad(startMonth)}-01`,
                end: `${presetYear}-${pad(endMonth)}-${pad(endDay)}`
            });
        }
    }
    return presets;
}

function selectedSupervisorKpiStaffId(root = document) {
    return root.querySelector('#supervisorKpiStaffId')?.value || '';
}

function selectedSupervisorKpiPeriod(root = document) {
    return {
        start: root.querySelector('#supervisorKpiPeriodStart')?.value || '',
        end: root.querySelector('#supervisorKpiPeriodEnd')?.value || ''
    };
}

function selectedSupervisorKpiRows(root = document) {
    const staffId = selectedSupervisorKpiStaffId(root);
    const period = selectedSupervisorKpiPeriod(root);
    if (!staffId || !period.start || !period.end) return [];
    return supervisorKpiRows
        .filter(row => String(row.staff_id) === String(staffId))
        .filter(row => String(row.period_start || '').slice(0, 10) === period.start)
        .filter(row => String(row.period_end || '').slice(0, 10) === period.end)
        .sort((a, b) => String(a.parameter_name || '').localeCompare(String(b.parameter_name || '')));
}

function supervisorKpiTotalWeight(rows = []) {
    return rows.reduce((sum, row) => sum + (Number(row.weight) || 0), 0);
}

function renderSupervisorKpiWeightBadge(root = document, rows = selectedSupervisorKpiRows(root)) {
    const badge = root.querySelector('#supervisorKpiWeightTotal');
    if (!badge) return;
    const total = Number(supervisorKpiTotalWeight(rows).toFixed(2));
    badge.textContent = `Total KPI item weight: ${total}%`;
    badge.classList.toggle('valid', total === 100 || rows.length === 0);
    badge.classList.toggle('warn', total > 0 && total !== 100 && total <= 100);
    badge.classList.toggle('invalid', total > 100);
}

function supervisorKpiTypeOptions(selected) {
    return SUPERVISOR_KPI_MEASUREMENT_TYPES.map(type => (
        `<option value="${escapeHtml(type.value)}" ${type.value === selected ? 'selected' : ''}>${escapeHtml(type.label)}</option>`
    )).join('');
}

function supervisorKpiDirectionOptions(selected) {
    const value = selected || 'higher_better';
    return [
        ['higher_better', 'Higher is better'],
        ['lower_better', 'Lower is better'],
        ['binary', 'Done / not done'],
        ['milestone', 'Milestone']
    ].map(([key, label]) => `<option value="${key}" ${key === value ? 'selected' : ''}>${label}</option>`).join('');
}

function normalizeSupervisorKpiStatus(status) {
    const value = String(status || 'active').toLowerCase();
    if (value === 'submitted') return 'pending_supervisor';
    return value;
}

function supervisorKpiStatusOptions(selected) {
    const value = normalizeSupervisorKpiStatus(selected);
    const options = [
        ['active', 'Active'],
        ['reviewed', 'Supervisor Reviewed'],
        ['closed', 'Closed'],
        ['expired', 'Expired'],
        ['achieved', 'Achieved'],
        ['missed', 'Missed']
    ];
    if (value === 'pending_supervisor') options.splice(1, 0, ['pending_supervisor', 'Pending Supervisor']);
    if (value === 'pending_hr') options.splice(1, 0, ['pending_hr', 'Pending HR']);
    return options.map(([key, label]) => `<option value="${key}" ${key === value ? 'selected' : ''}>${label}</option>`).join('');
}

function missingColumnName(error) {
    if (!['PGRST204', '42703'].includes(String(error?.code || ''))) return '';
    const message = String(error?.message || error?.details || '');
    return message.match(/'([^']+)' column/)?.[1]
        || message.match(/column\s+(?:\w+\.)?("?)([a-zA-Z0-9_]+)\1\s+does not exist/i)?.[2]
        || '';
}

async function updateKpiApprovalStatus(id, status, supervisor = null) {
    let payload = {
        status,
        updated_at: new Date().toISOString()
    };
    if (['reviewed', 'pending_hr'].includes(String(status || '').toLowerCase())) {
        payload.reviewed_at = new Date().toISOString();
        payload.reviewed_by = supervisor?.id || null;
    }

    for (let attempt = 0; attempt < 5; attempt += 1) {
        const { error } = await supabaseClient
            .from('staff_kpi_progress')
            .update(payload)
            .eq('id', id);

        if (!error) return;

        const missing = missingColumnName(error);
        if (missing && Object.prototype.hasOwnProperty.call(payload, missing)) {
            delete payload[missing];
            continue;
        }

        if (error.code === '23514' && /status/i.test(error.message || '')) {
            throw new Error('Database status constraint must be updated to allow KPI supervisor workflow statuses: pending_supervisor and pending_hr.');
        }

        throw error;
    }
}

async function updateTableWithFallback(table, payload, applyFilters) {
    let updates = { ...payload };
    for (let attempt = 0; attempt < 6; attempt += 1) {
        const { error } = await applyFilters(supabaseClient.from(table).update(updates));
        if (!error) return;
        const missing = missingColumnName(error);
        if (missing && Object.prototype.hasOwnProperty.call(updates, missing)) {
            delete updates[missing];
            continue;
        }
        throw error;
    }
}

function normalizeRoleParameters(parameters) {
    if (!parameters) return [];

    if (Array.isArray(parameters)) {
        return parameters
            .map(p => (typeof p === 'string' ? p : p?.name || p?.parameter))
            .filter(Boolean);
    }

    if (typeof parameters === 'string') {
        try {
            const parsed = JSON.parse(parameters);
            return normalizeRoleParameters(parsed);
        } catch {
            return parameters.split(',').map(s => s.trim()).filter(Boolean);
        }
    }

    return [];
}

function normalizeRoleParameterRows(parameters) {
    if (!parameters) return [];

    if (Array.isArray(parameters)) {
        return parameters
            .map((item) => {
                if (typeof item === 'string') {
                    const name = item.trim();
                    return name ? { name } : null;
                }

                const name = String(item?.name || item?.parameter || '').trim();
                if (!name) return null;

                return {
                    ...item,
                    name,
                    weight: Number(item?.weight || 0),
                    perspective_name: String(item?.perspective_name || item?.section_name || item?.category || '').trim(),
                    perspective_description: String(item?.perspective_description || '').trim()
                };
            })
            .filter(Boolean);
    }

    if (typeof parameters === 'string') {
        try {
            const parsed = JSON.parse(parameters);
            return normalizeRoleParameterRows(parsed);
        } catch {
            return parameters
                .split(',')
                .map((item) => item.trim())
                .filter(Boolean)
                .map((name) => ({ name }));
        }
    }

    return [];
}

async function loadRoleParameters(roleId) {
    if (!roleId) return [];
    try {
        const { data: role, error } = await supabaseClient
            .from('roles')
            .select('id, parameters')
            .eq('id', roleId)
            .maybeSingle();
        if (error) throw error;
        return normalizeRoleParameters(role?.parameters);
    } catch (err) {
        console.error('Role parameters load error:', err);
        return [];
    }
}

async function approvalRoleNames(staffRows) {
    const ids = [...new Set(staffRows.map(row => row?.role_id).filter(Boolean))];
    if (!ids.length) return new Map();
    const { data, error } = await supabaseClient.from('roles').select('id, name').in('id', ids);
    if (error) { console.warn('Approval roles unavailable:', error); return new Map(); }
    return new Map((data || []).map(row => [String(row.id), row.name]));
}

function approvalStaffRole(staff, roles) {
    return roles.get(String(staff?.role_id)) || (typeof staff?.role === 'string' ? staff.role : staff?.role?.name) || 'N/A';
}

function openSupervisorLeaveDetails(request, role) {
    let modal = document.getElementById('supervisorLeaveDetailsModal');
    if (!modal) {
        modal = document.createElement('div');
        modal.id = 'supervisorLeaveDetailsModal';
        modal.className = 'modal';
        modal.setAttribute('role', 'dialog');
        modal.setAttribute('aria-modal', 'true');
        modal.setAttribute('aria-labelledby', 'supervisorLeaveDetailsTitle');
        modal.innerHTML = '<div class="modal-content"><div class="modal-header"><h2 id="supervisorLeaveDetailsTitle">Leave request details</h2><button type="button" class="close-modal" data-close-leave-details aria-label="Close leave details">&times;</button></div><div class="modal-body"></div><div class="modal-footer"><button type="button" class="btn btn-secondary" data-close-leave-details>Close</button></div></div>';
        document.body.appendChild(modal);
        modal.__close = () => {
            modal.style.display = 'none';
            modal.classList.remove('is-open');
            if (modal.__parent?.classList.contains('is-open')) modal.__parent.style.setProperty('display', modal.__parentDisplay || 'block', modal.__parentPriority || '');
            modal.__trigger?.focus();
        };
        modal.querySelectorAll('[data-close-leave-details]').forEach(button => button.addEventListener('click', modal.__close));
        modal.addEventListener('click', event => { if (event.target === modal) modal.__close(); });
        modal.addEventListener('keydown', event => { if (event.key === 'Escape') { event.stopPropagation(); modal.__close(); } });
    }
    const date = value => value ? staffFormatDate(value) : 'N/A';
    const rows = [
        ['Employee', request.staff?.name || request.staff?.email || request.staff_id || 'N/A'],
        ['Role', role || 'N/A'],
        ['Leave type', request.leave_type || 'Annual'],
        ['Status', String(request.status || 'pending_supervisor').replace(/_/g, ' ')],
        ['Start date', date(request.start_date)],
        ['End date', date(request.end_date)],
        ['Working days', calcLeaveDays(request.start_date, request.end_date) || 'N/A'],
        ['Resumption date', date(request.resumption_date)],
        ['Relieving officer', request.relieving?.name || request.relieving?.email || 'N/A'],
        ['Submitted', date(request.created_at)]
    ];
    modal.querySelector('.modal-body').innerHTML = `<dl class="leave-request-detail-grid">${rows.map(([label, value]) => `<div><dt>${reviewEscape(label)}</dt><dd>${reviewEscape(value)}</dd></div>`).join('')}</dl><section class="leave-request-reason"><h3>Reason for leave</h3><p>${reviewEscape(request.reason || 'N/A')}</p></section>`;
    modal.__trigger = document.activeElement;
    modal.__parent = document.getElementById('supervisorApprovalsModal');
    if (modal.__parent?.classList.contains('is-open')) {
        modal.__parentDisplay = modal.__parent.style.getPropertyValue('display');
        modal.__parentPriority = modal.__parent.style.getPropertyPriority('display');
        modal.__parent.style.setProperty('display', 'none', 'important');
    }
    modal.style.setProperty('z-index', '10060', 'important');
    modal.style.display = 'flex';
    modal.classList.add('is-open');
    modal.querySelector('[data-close-leave-details]').focus();
}

async function loadLeaveApprovals(supervisor) {
    const tbody = document.getElementById('leaveApprovalsBody');
    tbody.innerHTML = '<tr><td colspan="6" class="loading-message">Loading...</td></tr>';

    let result = await supabaseClient
        .from('leave_requests')
        .select('*, staff:staff_id(id, name, email, role_id, role), relieving:relieving_officer_id(id, name, email)')
        .eq('supervisor_id', supervisor.id)
        .eq('status', 'pending_supervisor')
        .order('created_at', { ascending: false });

    if (result.error && /relieving_officer_id|column/i.test(result.error.message || '')) {
        result = await supabaseClient
            .from('leave_requests')
            .select('*, staff:staff_id(id, name, email, role_id, role)')
            .eq('supervisor_id', supervisor.id)
            .eq('status', 'pending_supervisor')
            .order('created_at', { ascending: false });
    }

    const { data, error } = result;
    if (error) {
        console.error('Leave approvals load error:', error);
        tbody.innerHTML = '<tr><td colspan="6" class="loading-message" style="color:#e74c3c;">Failed to load approvals</td></tr>';
        return;
    }

    if (!data || data.length === 0) {
        tbody.innerHTML = '<tr><td colspan="6" class="loading-message">No pending approvals</td></tr>';
        return;
    }

    const leaveById = new Map((data || []).map((row) => [String(row.id), row]));
    const roles = await approvalRoleNames(data.map(row => row.staff));

    tbody.innerHTML = data.map(r => {
        const days = calcLeaveDays(r.start_date, r.end_date) || '-';
        const staffName = r.staff?.name || r.staff?.email || r.staff_id;
        const relName = r.relieving?.name || r.relieving?.email || 'â€”';
        return `
            <tr>
                <td><strong>${staffName}</strong></td>
                <td><span class="approval-type approval-type-leave">Leave</span></td>
                <td>${reviewEscape(approvalStaffRole(r.staff, roles))}</td>
                <td>${r.start_date ? staffFormatDate(r.start_date) : '-'} ? ${r.end_date ? staffFormatDate(r.end_date) : '-'}</td>
                <td>Awaiting approval</td>
                <td style="white-space:nowrap;">
                    <button type="button" class="btn btn-secondary btn-sm" data-leave-details="${reviewEscape(r.id)}">View details</button>
                    <button class="btn btn-success btn-sm" data-action="approve" data-id="${r.id}">Approve</button>
                    <button class="btn btn-danger btn-sm" data-action="reject" data-id="${r.id}">Reject</button>
                </td>
            </tr>
        `;
    }).join('');

    tbody.querySelectorAll('[data-leave-details]').forEach(button => button.addEventListener('click', () => {
        const request = leaveById.get(String(button.dataset.leaveDetails));
        if (request) openSupervisorLeaveDetails(request, approvalStaffRole(request.staff, roles));
    }));
    tbody.querySelectorAll('button[data-action]').forEach(btn => {
        btn.addEventListener('click', async () => {
            const action = btn.dataset.action;
            const id = btn.dataset.id;
            if (!id) return;
            const leaveRow = leaveById.get(String(id)) || {};
            const staffName = leaveRow.staff?.name || leaveRow.staff?.email || leaveRow.staff_id || 'A staff member';
            const leaveType = leaveRow.leave_type || 'Leave';

            if (action === 'approve') {
                const confirmed = await AppDialog.confirm('Approve this leave request and send to HR?', {
                    title: 'Approve Leave',
                    okText: 'Approve',
                    tone: 'primary'
                });
                if (!confirmed) return;
            }
            if (action === 'reject') {
                const confirmed = await AppDialog.confirm('Reject this leave request?', {
                    title: 'Reject Leave',
                    okText: 'Reject',
                    tone: 'danger'
                });
                if (!confirmed) return;
            }

            try {
                btn.disabled = true;
                const update = action === 'approve'
                    ? { status: 'pending_hr', supervisor_approved_by: supervisor.id, supervisor_approved_at: new Date().toISOString() }
                    : { status: 'rejected', supervisor_approved_by: supervisor.id, supervisor_approved_at: new Date().toISOString() };

                const { error: updErr } = await supabaseClient
                    .from('leave_requests')
                    .update(update)
                    .eq('id', id)
                    .eq('supervisor_id', supervisor.id);

                if (updErr) {
                    const msg = updErr.message || '';
                    // Backward compatible retry if some audit columns don't exist yet.
                    if (/supervisor_approved_by|supervisor_approved_at/i.test(msg) || updErr.code === '42703') {
                        const { supervisor_approved_by, supervisor_approved_at, ...retry } = update;
                        const { error: retryErr } = await supabaseClient
                            .from('leave_requests')
                            .update(retry)
                            .eq('id', id)
                            .eq('supervisor_id', supervisor.id);
                        if (retryErr) throw retryErr;
                    } else {
                        throw updErr;
                    }
                }

                if (action === 'approve') {
                    const hrRecipients = await window.HRNotify?.resolveRecipientsByOrgRole({
                        supabaseClient,
                        organizationId: supervisor.organization_id,
                        role: 'hr'
                    }) || [];
                    await window.HRNotify?.sendBulk({
                        supabaseClient,
                        recipients: hrRecipients,
                        organizationId: supervisor.organization_id,
                        recipientRole: 'hr',
                        templateKey: 'leave_sent_to_hr',
                        payload: {
                            staff_name: staffName,
                            leave_type: leaveType
                        }
                    });
                } else {
                    await window.HRNotify?.send({
                        supabaseClient,
                        organizationId: supervisor.organization_id,
                        recipientEmail: leaveRow.staff?.email || null,
                        recipientRole: 'staff',
                        templateKey: 'leave_rejected',
                        payload: { leave_type: leaveType }
                    });
                }

                staffToast(action === 'approve' ? 'Approved. Sent to HR for final approval.' : 'Rejected.', 'success');
                await loadLeaveApprovals(supervisor);
                await loadSupervisorApprovalHistory(supervisor, tbody.closest('#supervisorApprovalsModal') || document);
            } catch (err) {
                console.error('Leave approval action error:', err);
                staffToast('Failed to update request. Please try again.', 'error');
            } finally {
                btn.disabled = false;
            }
        });
    });
}

async function superviseeIdsFor(supervisor) {
    const { data } = await supabaseClient.from('staff').select('id').eq('supervisor_id', supervisor.id);
    return (data || []).map(row => row.id).filter(Boolean);
}

async function loadSubmittedAppraisals(supervisor, columns) {
    const byId = new Map();
    const add = (rows) => (rows || []).forEach(row => byId.set(String(row.id), row));
    const direct = await supabaseClient.from('appraisals').select(columns).eq('supervisor_id', supervisor.id).eq('status', 'submitted');
    if (direct.error) throw direct.error;
    add(direct.data);
    // Appraisals whose supervisor_id was never stamped still belong to the supervisor's reports.
    const ids = await superviseeIdsFor(supervisor);
    const extra = await Promise.all(ids.map(id => supabaseClient.from('appraisals').select(columns).eq('staff_id', id).eq('status', 'submitted')));
    extra.forEach(result => { if (!result.error) add(result.data); });
    return Array.from(byId.values()).sort((a, b) => String(b.updated_at || b.created_at || '').localeCompare(String(a.updated_at || a.created_at || '')));
}

async function loadAppraisalApprovals(supervisor) {
    const tbody = document.getElementById('appraisalApprovalsBody');
    tbody.innerHTML = '<tr><td colspan="6" class="loading-message">Loading...</td></tr>';

    let data = [];
    let error = null;
    try {
        data = await loadSubmittedAppraisals(supervisor, 'id, staff_id, role_id, supervisor_id, status, created_at, updated_at, self_rating, self_comments, staff:staff_id(name, email), role:role_id(name)');
    } catch (err) {
        error = err;
    }

    if (error) {
        console.error('Appraisal approvals load error:', error);
        tbody.innerHTML = '<tr><td colspan="6" class="loading-message" style="color:#e74c3c;">Failed to load appraisals</td></tr>';
        return;
    }

    if (!data || data.length === 0) {
        tbody.innerHTML = '<tr><td colspan="6" class="loading-message">No appraisals awaiting your review</td></tr>';
        return;
    }

    tbody.innerHTML = data.map(a => `
        <tr>
            <td><strong>${a.staff?.name || a.staff?.email || a.staff_id}</strong></td>
            <td><span class="approval-type approval-type-appraisal">Appraisal</span></td>
            <td>${reviewEscape(a.role?.name || 'Performance review')}</td>
            <td>${a.updated_at ? staffFormatDate(a.updated_at) : (a.created_at ? staffFormatDate(a.created_at) : 'â€”')}</td>
            <td>${fmtStatus(a.status)}</td>
            <td><button class="btn btn-secondary btn-sm" type="button" data-review="${reviewEscape(a.id)}">Review</button></td>
        </tr>
    `).join('');

    tbody.querySelectorAll('button[data-review]').forEach(btn => {
        btn.addEventListener('click', async () => {
            const id = btn.dataset.review;
            if (!id) return;
            try {
                await openReviewModal(supervisor, id);
            } catch (error) {
                console.error('Unable to open appraisal review:', error);
                const layout = document.getElementById('supervisorReviewLayout');
                if (layout) layout.innerHTML = `<div class="review-empty" role="alert">${reviewEscape(error.message || 'Unable to load this appraisal. Close and try again.')}</div>`;
                const info = document.getElementById('reviewEmployeeInfo');
                if (info?.querySelector('.rv-skel')) info.textContent = 'Appraisal could not be loaded.';
            }
        });
    });
}

async function loadKpiApprovals(supervisor) {
    const tbody = document.getElementById('kpiApprovalsBody');
    if (!tbody) return;
    tbody.innerHTML = '<tr><td colspan="6" class="loading-message">Loading...</td></tr>';

    try {
        supervisorKpiReviewSupervisor = supervisor;
        const { data: supervisees, error: staffError } = await supabaseClient
            .from('staff')
            .select('id, name, email, role_id, role')
            .eq('supervisor_id', supervisor.id);

        if (staffError) throw staffError;
        const staffRows = supervisees || [];
        const roleNames = await approvalRoleNames(staffRows);
        const staffIds = staffRows.map(row => row.id).filter(Boolean);
        const staffById = new Map(staffRows.map(row => [String(row.id), row]));

        if (!staffIds.length) {
            tbody.innerHTML = '<tr><td colspan="6" class="loading-message">No staff assigned to you for KPI review</td></tr>';
            return;
        }

        const { data, error } = await supabaseClient
            .from('staff_kpi_progress')
            .select('*')
            .in('staff_id', staffIds)
            .in('status', ['pending_supervisor', 'submitted'])
            .order('updated_at', { ascending: false });

        if (error) throw error;

        const rows = data || [];
        await loadPendingKpiTranches(rows);
        supervisorKpiReviewRows = rows;
        supervisorKpiReviewStaffById = staffById;
        if (!rows.length) {
            tbody.innerHTML = '<tr><td colspan="6" class="loading-message">No KPIs awaiting your review</td></tr>';
            return;
        }

        tbody.innerHTML = rows.map(row => {
            const staff = staffById.get(String(row.staff_id));
            const submission = supervisorKpiPendingSubmissionByKpiId.get(String(row.id));
            const reviewRow = submission ? { ...row, current_value: submission.cumulative_value || row.current_value } : row;
            const progress = calculateKpiAchievement(reviewRow);
            return `
                <tr>
                    <td><strong>${staff?.name || staff?.email || row.staff_id}</strong></td>
                    <td><span class="approval-type approval-type-kpi">KPI</span></td>
                    <td>${reviewEscape(approvalStaffRole(staff, roleNames))}</td>
                    <td>${row.period_start ? staffFormatDate(row.period_start) : '-'} - ${row.period_end ? staffFormatDate(row.period_end) : '-'}</td>
                    <td>Awaiting review</td>
                    <td style="white-space:nowrap;">
                        <button class="btn btn-secondary btn-sm" data-kpi-action="view" data-id="${row.id}">View</button>
                        <button class="btn btn-success btn-sm" data-kpi-action="approve" data-id="${row.id}">Approve Progress</button>
                        <button class="btn btn-danger btn-sm" data-kpi-action="return" data-id="${row.id}">Return</button>
                    </td>
                </tr>
            `;
        }).join('');

        tbody.querySelectorAll('button[data-kpi-action]').forEach(btn => {
            btn.addEventListener('click', async () => {
                const action = btn.dataset.kpiAction;
                const id = btn.dataset.id;
                if (!id) return;
                if (action === 'view') {
                    openKpiProgressReviewModal(id);
                    return;
                }
                await runKpiReviewAction(id, action, supervisor, btn);
            });
        });
    } catch (error) {
        console.error('KPI approvals load error:', error);
        tbody.innerHTML = '<tr><td colspan="6" class="loading-message" style="color:#e74c3c;">Failed to load KPI approvals</td></tr>';
    }
}

async function loadPendingKpiTranches(rows = []) {
    supervisorKpiPendingSubmissionByKpiId = new Map();
    const ids = rows.map(row => row.id).filter(Boolean);
    if (!ids.length) return;

    const { data, error } = await supabaseClient
        .from('kpi_progress_submissions')
        .select('*')
        .in('kpi_id', ids)
        .eq('status', 'pending_supervisor')
        .order('submitted_at', { ascending: false });

    if (error) {
        if (['PGRST205', '42P01'].includes(String(error.code || ''))) return;
        throw error;
    }

    (data || []).forEach(item => {
        const key = String(item.kpi_id);
        if (!supervisorKpiPendingSubmissionByKpiId.has(key)) {
            supervisorKpiPendingSubmissionByKpiId.set(key, item);
        }
    });
}

async function runKpiReviewAction(id, action, supervisor = supervisorKpiReviewSupervisor, button = null) {
    const row = supervisorKpiReviewRows.find(item => String(item.id) === String(id));
    if (!row) {
        staffToast('This KPI progress record is no longer available.', 'error');
        return;
    }
    const submission = supervisorKpiPendingSubmissionByKpiId.get(String(row.id));

    const confirmed = await AppDialog.confirm(
        action === 'approve'
            ? 'Approve this KPI progress?'
            : 'Return this KPI progress to the staff member for correction?',
        {
            title: action === 'approve' ? 'Approve KPI Progress' : 'Return KPI Progress',
            okText: action === 'approve' ? 'Approve' : 'Return',
            tone: action === 'approve' ? 'primary' : 'danger'
        }
    );
    if (!confirmed) return;

    try {
        if (button) button.disabled = true;
        await resolveKpiTranche(row, submission, action, supervisor);
        staffToast(
            action === 'approve'
                ? 'KPI progress approved by supervisor.'
                : 'KPI returned to staff.',
            'success'
        );
        await loadKpiApprovals(supervisor);
        await loadSupervisorApprovalHistory(supervisor, document.getElementById('supervisorApprovalsModal')?.classList.contains('is-open') ? document.getElementById('supervisorApprovalsModal') : document);
        closeKpiProgressReviewModal();
    } catch (err) {
        console.error('KPI approval action error:', err);
        staffToast(`Failed to update KPI: ${err.message || err}`, 'error');
    } finally {
        if (button) button.disabled = false;
    }
}

async function resolveKpiTranche(row, submission, action, supervisor) {
    const now = new Date().toISOString();
    if (!submission) {
        await updateKpiApprovalStatus(idFromRow(row), action === 'approve' ? 'reviewed' : 'active', supervisor);
        return;
    }

    if (action === 'approve') {
        await updateTableWithFallback('kpi_progress_submissions', {
            status: 'approved',
            reviewed_at: now,
            reviewed_by: supervisor?.id || null
        }, query => query.eq('id', submission.id));

        await updateTableWithFallback('staff_kpi_progress', {
            current_value: submission.cumulative_value || HRHubKpi.progressValue(row, submission.submitted_value),
            evidence: submission.evidence || row.evidence || '',
            status: 'reviewed',
            reviewed_at: now,
            reviewed_by: supervisor?.id || null,
            updated_at: now
        }, query => query.eq('id', row.id));
        return;
    }

    await updateTableWithFallback('kpi_progress_submissions', {
        status: 'returned',
        reviewed_at: now,
        reviewed_by: supervisor?.id || null
    }, query => query.eq('id', submission.id));

    await updateTableWithFallback('staff_kpi_progress', {
        status: 'active',
        updated_at: now
    }, query => query.eq('id', row.id));
}

function idFromRow(row) {
    return row?.id;
}

function openKpiProgressReviewModal(id) {
    const row = supervisorKpiReviewRows.find(item => String(item.id) === String(id));
    if (!row) {
        staffToast('This KPI progress record is no longer available.', 'error');
        return;
    }
    const modal = ensureKpiProgressReviewModal();
    const title = document.getElementById('kpiProgressReviewTitle');
    const body = document.getElementById('kpiProgressReviewBody');
    if (!modal || !body) return;

    const staff = supervisorKpiReviewStaffById.get(String(row.staff_id));
    const submission = supervisorKpiPendingSubmissionByKpiId.get(String(row.id));
    const reviewRow = submission ? { ...row, current_value: submission.cumulative_value || row.current_value } : row;
    const progress = calculateKpiAchievement(reviewRow);
    if (title) title.textContent = row.parameter_name || 'KPI Progress Review';
    body.innerHTML = `
        <div class="card" style="box-shadow:none; border:1px solid #e9ecef;">
            <p style="margin:0;"><strong>Employee:</strong> ${escapeHtml(staff?.name || staff?.email || row.staff_id)}</p>
            <p style="margin:4px 0 0;"><strong>Period:</strong> ${row.period_start ? staffFormatDate(row.period_start) : '-'} - ${row.period_end ? staffFormatDate(row.period_end) : '-'}</p>
            <p style="margin:4px 0 0;"><strong>Status:</strong> ${fmtStatus(row.status)}</p>
        </div>
        <div class="table-container" style="margin-top:12px;">
            <table class="data-table">
                <tbody>
                    <tr><th>KPI</th><td>${escapeHtml(row.parameter_name || 'KPI')}</td></tr>
                    <tr><th>Target</th><td>${escapeHtml(row.target_value || '-')}</td></tr>
                    <tr><th>Current</th><td>${escapeHtml(submission?.submitted_value || row.current_value || '-')}</td></tr>
                    <tr><th>Progress</th><td><strong>${progress}%</strong></td></tr>
                    <tr><th>Weight</th><td>${Number(row.weight || 0)}%</td></tr>
                    <tr><th>Evidence</th><td>${escapeHtml(submission?.evidence || row.evidence || '-')}</td></tr>
                </tbody>
            </table>
        </div>
        <div class="modal-actions" style="margin-top:14px; display:flex; justify-content:flex-end; gap:8px; flex-wrap:wrap;">
            <button type="button" class="btn btn-secondary" data-kpi-review-close>Close</button>
            <button type="button" class="btn btn-danger" data-kpi-action="return" data-id="${escapeHtml(row.id)}">Return to Staff</button>
            <button type="button" class="btn btn-success" data-kpi-action="approve" data-id="${escapeHtml(row.id)}">Approve Progress</button>
        </div>
    `;
    body.querySelector('[data-kpi-review-close]')?.addEventListener('click', closeKpiProgressReviewModal);
    body.querySelectorAll('[data-kpi-action]').forEach(btn => {
        btn.addEventListener('click', () => runKpiReviewAction(btn.dataset.id, btn.dataset.kpiAction, supervisorKpiReviewSupervisor, btn));
    });
    modal.style.display = 'block';
    modal.classList.add('is-open');
}

function ensureKpiProgressReviewModal() {
    let modal = document.getElementById('kpiProgressReviewModal');
    if (modal) return modal;
    modal = document.createElement('div');
    modal.id = 'kpiProgressReviewModal';
    modal.className = 'modal';
    modal.innerHTML = `
        <div class="modal-content modal-lg">
            <div class="modal-header">
                <h2 id="kpiProgressReviewTitle">KPI Progress Review</h2>
                <span class="close-modal" data-close="kpiProgressReviewModal">&times;</span>
            </div>
            <div class="modal-body">
                <div id="kpiProgressReviewBody"></div>
            </div>
        </div>
    `;
    document.body.appendChild(modal);
    setupKpiProgressReviewModal();
    return modal;
}

function closeKpiProgressReviewModal() {
    const modal = document.getElementById('kpiProgressReviewModal');
    if (!modal) return;
    modal.style.display = 'none';
    modal.classList.remove('is-open');
}

async function loadSupervisorKpiManager(supervisor, root = document) {
    const tbody = root.querySelector('#supervisorKpiRowsBody');
    if (tbody) tbody.innerHTML = '<tr><td colspan="9" class="loading-message">Loading KPI records...</td></tr>';

    try {
        const { data: staffRows, error: staffError } = await supabaseClient
            .from('staff')
            .select('*')
            .eq('supervisor_id', supervisor.id)
            .order('name', { ascending: true });
        if (staffError) throw staffError;

        supervisorKpiStaff = staffRows || [];

        const { data: groups, error: groupError } = await supabaseClient
            .from('kpi_groups')
            .select('*')
            .eq('organization_id', supervisor.organization_id)
            .order('created_at', { ascending: false });
        if (groupError) throw groupError;

        supervisorKpiGroups = groups || [];
        supervisorKpiGroupItems = {};

        if (supervisorKpiGroups.length) {
            const groupIds = supervisorKpiGroups.map(group => group.id);
            const { data: items, error: itemError } = await supabaseClient
                .from('kpi_group_items')
                .select('*')
                .in('group_id', groupIds)
                .order('sort_order', { ascending: true });
            if (itemError) throw itemError;
            (items || []).forEach(item => {
                if (!supervisorKpiGroupItems[item.group_id]) supervisorKpiGroupItems[item.group_id] = [];
                supervisorKpiGroupItems[item.group_id].push(item);
            });
        }

        const staffIds = supervisorKpiStaff.map(row => row.id).filter(Boolean);
        if (staffIds.length) {
            const { data: rows, error: kpiError } = await supabaseClient
                .from('staff_kpi_progress')
                .select('*')
                .in('staff_id', staffIds)
                .order('created_at', { ascending: false });
            if (kpiError) throw kpiError;
            supervisorKpiRows = rows || [];
        } else {
            supervisorKpiRows = [];
        }

        populateSupervisorKpiControls(root);
        renderSupervisorManagedKpis(root);
    } catch (error) {
        console.error('Supervisor KPI manager load error:', error);
        if (tbody) tbody.innerHTML = '<tr><td colspan="9" class="loading-message" style="color:#e74c3c;">Failed to load KPI manager</td></tr>';
        staffToast(`Unable to load KPI manager: ${error.message || error}`, 'error');
    }
}

function populateSupervisorKpiControls(root = document) {
    const staffSelect = root.querySelector('#supervisorKpiStaffId');
    if (staffSelect) {
        const previous = staffSelect.value;
        staffSelect.innerHTML = supervisorKpiStaff.length
            ? supervisorKpiStaff.map(staff => `<option value="${escapeHtml(staff.id)}">${escapeHtml(staffDisplayName(staff))}</option>`).join('')
            : '<option value="">No staff assigned to you</option>';
        staffSelect.value = previous && supervisorKpiStaff.some(staff => String(staff.id) === String(previous))
            ? previous
            : (supervisorKpiStaff[0]?.id || '');
    }

    const groupSelect = root.querySelector('#supervisorKpiGroupId');
    if (groupSelect) {
        const previous = groupSelect.value;
        groupSelect.innerHTML = supervisorKpiGroups.length
            ? supervisorKpiGroups.map(group => `<option value="${escapeHtml(group.id)}">${escapeHtml(group.name || 'Untitled template')}</option>`).join('')
            : '<option value="">No KPI templates available</option>';
        if (previous) groupSelect.value = previous;
    }

    const periodSelect = root.querySelector('#supervisorKpiPeriodPreset');
    if (periodSelect && !periodSelect.dataset.ready) {
        const current = currentKpiQuarterPeriod();
        periodSelect.innerHTML = supervisorKpiPeriodPresets().map(preset => `
            <option value="${escapeHtml(preset.value)}" data-start="${preset.start}" data-end="${preset.end}" ${preset.label === current.quarterLabel ? 'selected' : ''}>
                ${escapeHtml(preset.label)}
            </option>
        `).join('') + '<option value="custom">Custom dates</option>';
        periodSelect.dataset.ready = 'true';
        setSupervisorKpiPeriodFromPreset(root);
    }
}

function setSupervisorKpiPeriodFromPreset(root = document) {
    const select = root.querySelector('#supervisorKpiPeriodPreset');
    const start = root.querySelector('#supervisorKpiPeriodStart');
    const end = root.querySelector('#supervisorKpiPeriodEnd');
    const option = select?.selectedOptions?.[0];
    if (!option || option.value === 'custom') return;
    if (start) start.value = option.dataset.start || '';
    if (end) end.value = option.dataset.end || '';
}

function renderSupervisorManagedKpis(root = document) {
    const tbody = root.querySelector('#supervisorKpiRowsBody');
    const staffInfo = root.querySelector('#supervisorKpiStaffInfo');
    if (!tbody) return;

    const staffId = selectedSupervisorKpiStaffId(root);
    const staff = supervisorKpiStaff.find(row => String(row.id) === String(staffId));
    const period = selectedSupervisorKpiPeriod(root);
    const rows = selectedSupervisorKpiRows(root);

    if (staffInfo) {
        staffInfo.textContent = staff ? [staffDisplayName(staff), staffMeta(staff)].filter(Boolean).join(' - ') : 'No direct report selected';
    }

    renderSupervisorKpiWeightBadge(root, rows);

    if (!staffId) {
        tbody.innerHTML = '<tr><td colspan="9" class="loading-message">No direct reports available for KPI assignment</td></tr>';
        return;
    }

    if (!period.start || !period.end) {
        tbody.innerHTML = '<tr><td colspan="9" class="loading-message">Select a valid KPI period</td></tr>';
        return;
    }

    if (!rows.length) {
        tbody.innerHTML = '<tr><td colspan="9" class="loading-message">No KPIs assigned for this staff member and period</td></tr>';
        return;
    }

    tbody.innerHTML = rows.map(row => {
        const progress = calculateKpiAchievement(row);
        return `
            <tr data-supervisor-kpi-row="${escapeHtml(row.id)}">
                <td><input class="form-control supervisor-kpi-input" data-kpi-field="parameter_name" value="${escapeHtml(row.parameter_name || '')}"></td>
                <td>
                    <select class="form-control supervisor-kpi-input" data-kpi-field="measurement_type">
                        ${supervisorKpiTypeOptions(row.measurement_type || 'number')}
                    </select>
                </td>
                <td><input class="form-control supervisor-kpi-input" data-kpi-field="target_value" value="${escapeHtml(row.target_value || '')}"></td>
                <td><input class="form-control supervisor-kpi-input" data-kpi-field="current_value" value="${escapeHtml(row.current_value || '')}"></td>
                <td><input type="number" min="0" max="100" step="0.01" class="form-control supervisor-kpi-input supervisor-kpi-weight-input" data-kpi-field="weight" value="${Number(row.weight || 0)}"></td>
                <td>
                    <select class="form-control supervisor-kpi-input" data-kpi-field="direction">
                        ${supervisorKpiDirectionOptions(row.direction || getDefaultKpiDirection(row.measurement_type))}
                    </select>
                </td>
                <td>
                    <select class="form-control supervisor-kpi-input" data-kpi-field="status">
                        ${supervisorKpiStatusOptions(row.status)}
                    </select>
                </td>
                <td><strong>${progress}%</strong></td>
                <td style="white-space:nowrap;">
                    <button type="button" class="btn btn-success btn-sm" data-supervisor-kpi-save="${escapeHtml(row.id)}">Save</button>
                    <button type="button" class="btn btn-danger btn-sm" data-supervisor-kpi-delete="${escapeHtml(row.id)}">Delete</button>
                </td>
            </tr>
        `;
    }).join('');
}

function collectSupervisorKpiRowPayload(rowId, root = document) {
    const tr = root.querySelector(`[data-supervisor-kpi-row="${escapeCssAttribute(rowId)}"]`);
    if (!tr) return null;
    const payload = {};
    tr.querySelectorAll('[data-kpi-field]').forEach(input => {
        const field = input.dataset.kpiField;
        payload[field] = input.value;
    });
    payload.parameter_name = String(payload.parameter_name || '').trim();
    payload.weight = Number(payload.weight || 0);
    payload.updated_at = new Date().toISOString();
    if (!payload.direction) payload.direction = getDefaultKpiDirection(payload.measurement_type);
    if (!payload.status) payload.status = 'active';
    return payload;
}

async function saveSupervisorKpiRow(supervisor, rowId, root = document) {
    const existing = supervisorKpiRows.find(row => String(row.id) === String(rowId));
    if (!existing || !supervisorKpiStaff.some(staff => String(staff.id) === String(existing.staff_id))) {
        throw new Error('This KPI does not belong to one of your direct reports.');
    }

    const payload = collectSupervisorKpiRowPayload(rowId, root);
    if (!payload?.parameter_name) throw new Error('KPI name is required.');
    if (!Number.isFinite(payload.weight) || payload.weight < 0 || payload.weight > 100) throw new Error('KPI weight must be between 0 and 100.');

    const periodRows = selectedSupervisorKpiRows(root).map(row => (
        String(row.id) === String(rowId) ? { ...row, weight: payload.weight } : row
    ));
    if (supervisorKpiTotalWeight(periodRows) > 100) throw new Error('The selected staff period is above 100%. Reduce the KPI item weights.');

    await updateSupervisorKpiRowWithFallback(rowId, existing.staff_id, payload);
    await loadSupervisorKpiManager(supervisor, root);
}

async function updateSupervisorKpiRowWithFallback(rowId, staffId, payload) {
    let updatePayload = { ...payload };
    for (let attempt = 0; attempt < 6; attempt += 1) {
        const { error } = await supabaseClient
            .from('staff_kpi_progress')
            .update(updatePayload)
            .eq('id', rowId)
            .eq('staff_id', staffId);

        if (!error) return;

        const missing = missingColumnName(error);
        if (missing && Object.prototype.hasOwnProperty.call(updatePayload, missing)) {
            delete updatePayload[missing];
            continue;
        }
        throw error;
    }
}

async function insertSupervisorKpiRowsWithFallback(rows) {
    let payload = rows;
    for (let attempt = 0; attempt < 6; attempt += 1) {
        const { error } = await supabaseClient.from('staff_kpi_progress').insert(payload);
        if (!error) return;

        const missing = missingColumnName(error);
        if (missing && payload.some(row => Object.prototype.hasOwnProperty.call(row, missing))) {
            payload = payload.map(row => {
                const clone = { ...row };
                delete clone[missing];
                return clone;
            });
            continue;
        }
        throw error;
    }
}

async function assignSupervisorKpiGroup(supervisor, root = document) {
    const staffId = selectedSupervisorKpiStaffId(root);
    const groupId = root.querySelector('#supervisorKpiGroupId')?.value || '';
    const period = selectedSupervisorKpiPeriod(root);
    const replaceExisting = Boolean(root.querySelector('#supervisorKpiReplaceExisting')?.checked);
    const staff = supervisorKpiStaff.find(row => String(row.id) === String(staffId));
    const group = supervisorKpiGroups.find(row => String(row.id) === String(groupId));
    const items = supervisorKpiGroupItems[groupId] || [];

    if (!staff) throw new Error('Select one of your direct reports.');
    if (!group || !items.length) throw new Error('Select a KPI template with at least one KPI item.');
    if (!period.start || !period.end || new Date(period.end) < new Date(period.start)) throw new Error('Select a valid KPI period.');

    const total = supervisorKpiTotalWeight(items.map(item => ({ weight: item.default_weight })));
    if (total > 100) throw new Error('This template is above 100%. Ask HR to adjust the template weights.');

    const confirmed = await AppDialog.confirm(
        `Assign "${group.name}" to ${staffDisplayName(staff)}?`,
        { title: 'Assign KPI', okText: 'Assign', tone: 'primary' }
    );
    if (!confirmed) return;

    const now = new Date().toISOString();
    const parameterNames = items.map(item => item.parameter_name).filter(Boolean);

    if (replaceExisting && parameterNames.length) {
        const { error } = await supabaseClient
            .from('staff_kpi_progress')
            .delete()
            .eq('staff_id', staff.id)
            .eq('period_start', period.start)
            .eq('period_end', period.end)
            .in('parameter_name', parameterNames);
        if (error) throw error;
    }

    const duplicateKey = (row) => [
        String(row.parameter_name || '').trim().toLowerCase(),
        String(row.target_value ?? row.default_target ?? '').trim().toLowerCase(),
        String(row.group_id || group.id || '')
    ].join('::');

    const existingKeys = new Set(selectedSupervisorKpiRows(root).map(row => duplicateKey(row)));
    const rows = items.map(item => ({
        staff_id: staff.id,
        organization_id: supervisor.organization_id,
        group_id: group.id,
        parameter_name: item.parameter_name,
        measurement_type: item.measurement_type || 'number',
        target_value: item.default_target || '',
        current_value: '',
        direction: item.direction || getDefaultKpiDirection(item.measurement_type),
        weight: Number(item.default_weight || 0),
        period_start: period.start,
        period_end: period.end,
        status: 'active',
        notes: `Assigned by supervisor from ${group.name}`,
        reviewed_by: supervisor.id,
        created_at: now,
        updated_at: now
    })).filter(row => replaceExisting || !existingKeys.has(duplicateKey(row)));

    if (!rows.length) {
        staffToast('No new KPIs were assigned because matching KPIs already exist for this period.', 'info');
        return;
    }

    const nextRows = replaceExisting
        ? rows
        : selectedSupervisorKpiRows(root).concat(rows);
    if (supervisorKpiTotalWeight(nextRows) > 100) {
        throw new Error('The selected staff period would be above 100%. Edit existing weights or use replace matching KPIs.');
    }

    await insertSupervisorKpiRowsWithFallback(rows);
    await loadSupervisorKpiManager(supervisor, root);
    staffToast(`${rows.length} KPI record${rows.length === 1 ? '' : 's'} assigned.`, 'success');
}

async function addSupervisorCustomKpi(supervisor, root = document) {
    const staffId = selectedSupervisorKpiStaffId(root);
    const period = selectedSupervisorKpiPeriod(root);
    const staff = supervisorKpiStaff.find(row => String(row.id) === String(staffId));
    if (!staff) throw new Error('Select one of your direct reports.');
    if (!period.start || !period.end || new Date(period.end) < new Date(period.start)) throw new Error('Select a valid KPI period.');

    const existingTotal = supervisorKpiTotalWeight(selectedSupervisorKpiRows(root));
    const defaultWeight = Math.max(0, Number((100 - existingTotal).toFixed(2)));
    const now = new Date().toISOString();
    await insertSupervisorKpiRowsWithFallback([{
        staff_id: staff.id,
        organization_id: supervisor.organization_id,
        parameter_name: 'New KPI',
        measurement_type: 'number',
        target_value: '',
        current_value: '',
        direction: 'higher_better',
        weight: defaultWeight,
        period_start: period.start,
        period_end: period.end,
        status: 'active',
        notes: 'Assigned by supervisor',
        reviewed_by: supervisor.id,
        created_at: now,
        updated_at: now
    }]);
    await loadSupervisorKpiManager(supervisor, root);
    staffToast('KPI row added. Edit the details and save.', 'success');
}

async function deleteSupervisorKpiRow(supervisor, rowId, root = document) {
    const existing = supervisorKpiRows.find(row => String(row.id) === String(rowId));
    if (!existing || !supervisorKpiStaff.some(staff => String(staff.id) === String(existing.staff_id))) {
        throw new Error('This KPI does not belong to one of your direct reports.');
    }

    const confirmed = await AppDialog.confirm(`Delete "${existing.parameter_name || 'this KPI'}"?`, {
        title: 'Delete KPI',
        okText: 'Delete',
        tone: 'danger'
    });
    if (!confirmed) return;

    const { error } = await supabaseClient
        .from('staff_kpi_progress')
        .delete()
        .eq('id', rowId)
        .eq('staff_id', existing.staff_id);
    if (error) throw error;

    await loadSupervisorKpiManager(supervisor, root);
    staffToast('KPI row deleted.', 'success');
}

function setupSupervisorKpiManager(supervisor, root = document) {
    const form = root.querySelector('#supervisorKpiAssignForm');
    if (form && form.dataset.supervisorKpiBound !== 'true') {
        form.dataset.supervisorKpiBound = 'true';
        form.addEventListener('submit', async (event) => {
            event.preventDefault();
            const btn = root.querySelector('#supervisorKpiAssignBtn');
            try {
                if (btn) {
                    btn.disabled = true;
                    btn.textContent = 'Assigning...';
                }
                await assignSupervisorKpiGroup(supervisor, root);
                await loadKpiApprovals(supervisor);
            } catch (error) {
                console.error('Supervisor KPI assign error:', error);
                staffToast(`Unable to assign KPI: ${error.message || error}`, 'error');
            } finally {
                if (btn) {
                    btn.disabled = false;
                    btn.textContent = 'Assign Template';
                }
            }
        });
    }

    ['supervisorKpiStaffId', 'supervisorKpiPeriodStart', 'supervisorKpiPeriodEnd'].forEach(id => {
        const el = root.querySelector(`#${id}`);
        if (el && el.dataset.supervisorKpiControlBound !== 'true') {
            el.dataset.supervisorKpiControlBound = 'true';
            el.addEventListener(id === 'supervisorKpiStaffId' ? 'change' : 'input', () => renderSupervisorManagedKpis(root));
        }
    });

    const preset = root.querySelector('#supervisorKpiPeriodPreset');
    if (preset && preset.dataset.supervisorKpiControlBound !== 'true') {
        preset.dataset.supervisorKpiControlBound = 'true';
        preset.addEventListener('change', () => {
            setSupervisorKpiPeriodFromPreset(root);
            renderSupervisorManagedKpis(root);
        });
    }

    const addBtn = root.querySelector('#supervisorKpiAddRowBtn');
    if (addBtn && addBtn.dataset.supervisorKpiBound !== 'true') {
        addBtn.dataset.supervisorKpiBound = 'true';
        addBtn.addEventListener('click', async () => {
            try {
                addBtn.disabled = true;
                await addSupervisorCustomKpi(supervisor, root);
                await loadKpiApprovals(supervisor);
            } catch (error) {
                console.error('Supervisor KPI add error:', error);
                staffToast(`Unable to add KPI: ${error.message || error}`, 'error');
            } finally {
                addBtn.disabled = false;
            }
        });
    }

    const rowsBody = root.querySelector('#supervisorKpiRowsBody');
    if (rowsBody && rowsBody.dataset.supervisorKpiBound !== 'true') {
        rowsBody.dataset.supervisorKpiBound = 'true';
        rowsBody.addEventListener('input', (event) => {
            if (!event.target.classList.contains('supervisor-kpi-weight-input')) return;
            const rows = selectedSupervisorKpiRows(root).map(row => {
                const input = root.querySelector(`[data-supervisor-kpi-row="${escapeCssAttribute(row.id)}"] [data-kpi-field="weight"]`);
                return { ...row, weight: Number(input?.value || row.weight || 0) };
            });
            renderSupervisorKpiWeightBadge(root, rows);
        });
        rowsBody.addEventListener('click', async (event) => {
            const saveBtn = event.target.closest('[data-supervisor-kpi-save]');
            const deleteBtn = event.target.closest('[data-supervisor-kpi-delete]');
            const id = saveBtn?.dataset.supervisorKpiSave || deleteBtn?.dataset.supervisorKpiDelete;
            if (!id) return;

            try {
                if (saveBtn) {
                    saveBtn.disabled = true;
                    saveBtn.textContent = 'Saving...';
                    await saveSupervisorKpiRow(supervisor, id, root);
                    staffToast('KPI row saved.', 'success');
                } else if (deleteBtn) {
                    deleteBtn.disabled = true;
                    await deleteSupervisorKpiRow(supervisor, id, root);
                }
                await loadKpiApprovals(supervisor);
            } catch (error) {
                console.error('Supervisor KPI row action error:', error);
                staffToast(`Unable to update KPI: ${error.message || error}`, 'error');
            } finally {
                if (saveBtn) {
                    saveBtn.disabled = false;
                    saveBtn.textContent = 'Save';
                }
                if (deleteBtn) deleteBtn.disabled = false;
            }
        });
    }
}

function ensureReviewStyles() {
    if (document.getElementById('reviewPerspectiveStyles')) return;
    const style = document.createElement('style');
    style.id = 'reviewPerspectiveStyles';
    style.textContent = `
        /* ---------- Design tokens ---------- */
        #reviewModal {
            --rv-brand: var(--org-primary, #16a34a);
            --rv-deep: color-mix(in srgb, var(--rv-brand) 58%, #03170c);
            --rv-mid: color-mix(in srgb, var(--rv-brand) 80%, #03170c);
            --rv-tint: color-mix(in srgb, var(--rv-brand) 7%, #ffffff);
            --rv-tint-2: color-mix(in srgb, var(--rv-brand) 14%, #ffffff);
            --rv-line-brand: color-mix(in srgb, var(--rv-brand) 32%, #dfe7e2);
            --rv-ring: color-mix(in srgb, var(--rv-brand) 24%, transparent);
            --rv-ok: #15803d;
            --rv-ok-soft: #ecf8f0;
            --rv-warn: #b45309;
            --rv-danger: #dc2626;
            --rv-ink: #12231a;
            --rv-ink-2: #46594e;
            --rv-ink-3: #78897f;
            --rv-line: #e2e9e4;
            --rv-line-2: #cdd8d1;
            --rv-canvas: #f3f6f4;
            --rv-zoom: .8;
            --rv-h: calc(96dvh / var(--rv-zoom));
        }

        /* ---------- Shell ---------- */
        #reviewModal.modal { padding: 0 !important; background: rgba(7, 22, 15, .62); -webkit-backdrop-filter: blur(6px); backdrop-filter: blur(6px); }
        html body #reviewModal.modal .modal-content.modal-lg {
            position: relative; display: flex !important; flex-direction: column;
            zoom: var(--rv-zoom);
            width: calc(min(86vw, 1280px) / var(--rv-zoom)) !important; max-width: none !important;
            height: var(--rv-h) !important; min-height: 0 !important; max-height: none !important;
            margin: calc(2dvh / var(--rv-zoom)) auto !important; padding: 0 !important; overflow: hidden !important;
            border: 1px solid rgba(255, 255, 255, .55) !important; border-radius: 14px !important;
            background: var(--rv-canvas) !important; box-shadow: 0 32px 90px rgba(4, 20, 12, .42) !important;
        }

        /* Account for the staff page's 85% zoom as well as this modal's zoom. */
        @media screen and (min-width: 901px) {
            body[data-app-zoom="85"] #reviewModal {
                --rv-h: calc(96dvh / (var(--rv-zoom) * .85));
            }
            html body[data-app-zoom="85"] #reviewModal.modal .modal-content.modal-lg {
                margin: calc(2dvh / (var(--rv-zoom) * .85)) auto !important;
            }
        }

        @media screen and (min-width: 1001px) {
            body#staffDashboardPage[data-app-zoom="90"] #reviewModal {
                --rv-h: calc(96dvh / (var(--rv-zoom) * .9));
            }
            html body#staffDashboardPage[data-app-zoom="90"] #reviewModal.modal .modal-content.modal-lg {
                margin: calc(2dvh / (var(--rv-zoom) * .9)) auto !important;
            }
        }

        /* ---------- Header ---------- */
        html body #reviewModal.modal .modal-header {
            flex: 0 0 auto; display: flex; align-items: center; justify-content: space-between; gap: 16px;
            min-height: 0 !important; padding: 12px 20px !important; border: 0 !important;
            background: radial-gradient(560px 220px at 0% 0%, rgba(255, 255, 255, .18), transparent 62%), linear-gradient(135deg, var(--rv-deep), var(--rv-mid)) !important;
        }
        #reviewModal .review-head { display: flex; align-items: center; gap: 14px; min-width: 0; }
        #reviewModal .review-head-icon { flex: 0 0 auto; display: grid; place-items: center; width: 44px; height: 44px; border: 1px solid rgba(255, 255, 255, .22); border-radius: 13px; background: rgba(255, 255, 255, .14); color: #fff; box-shadow: inset 0 1px 0 rgba(255, 255, 255, .2); }
        #reviewModal .review-head-icon svg { width: 22px; height: 22px; }
        html body #reviewModal.modal .modal-header h2 { margin: 0 !important; color: #fff !important; font-size: 20px !important; font-weight: 800 !important; letter-spacing: -.01em !important; line-height: 1.2 !important; }
        #reviewModal .review-head-text p { margin: 3px 0 0; color: rgba(255, 255, 255, .78); font-size: 13.5px; line-height: 1.4; }
        html body #reviewModal.modal .modal-header .close-modal {
            flex: 0 0 auto; display: grid; place-items: center; width: 38px; height: 38px; padding: 0 !important;
            border: 1px solid rgba(255, 255, 255, .22) !important; border-radius: 11px !important;
            background: rgba(255, 255, 255, .12) !important; color: #fff !important;
            font-size: 23px; font-weight: 400; line-height: 1; cursor: pointer; transition: background .15s ease;
        }
        html body #reviewModal.modal .modal-header .close-modal:hover { background: rgba(255, 255, 255, .26) !important; }
        #reviewModal .close-modal:focus-visible,
        #reviewModal .persp-nav-item:focus-visible,
        #reviewModal .review-footer .btn:focus-visible { outline: 2px solid var(--rv-brand); outline-offset: 2px; }
        #reviewModal .modal-header .close-modal:focus-visible { outline-color: #fff; }

        /* ---------- Body ---------- */
        html body #reviewModal.modal .modal-body {
            flex: 1 1 auto; min-height: 0; display: grid; align-content: start; gap: 14px;
            padding: 16px 20px 20px !important; overflow-y: auto !important; background: var(--rv-canvas) !important;
            scrollbar-width: thin; scrollbar-color: var(--rv-line-2) transparent;
        }
        html body #reviewModal #supervisorReviewForm { display: grid !important; gap: 14px !important; margin: 0; color: var(--rv-ink); font-size: 14px; }
        #reviewModal .muted { color: var(--rv-ink-3); }

        /* ---------- Employee summary ---------- */
        #reviewModal .review-summary { padding: 14px 18px; border: 1px solid var(--rv-line); border-radius: 16px; background: #fff; box-shadow: 0 1px 2px rgba(16, 40, 28, .04), 0 10px 28px rgba(16, 40, 28, .05); }
        #reviewModal #reviewEmployeeInfo { display: grid; gap: 10px; color: var(--rv-ink); font-size: 14px; line-height: 1.5; }
        #reviewModal .rv-person { display: flex; align-items: center; gap: 14px; flex-wrap: wrap; }
        html body #reviewModal .rv-avatar:not(.rv-skel) { background: linear-gradient(135deg, var(--rv-mid), var(--rv-brand)) !important; color: #fff !important; }
        #reviewModal .rv-avatar { flex: 0 0 auto; display: grid; place-items: center; width: 52px; height: 52px; border-radius: 16px; background: linear-gradient(135deg, var(--rv-mid), var(--rv-brand)); color: #fff; font-size: 18px; font-weight: 800; letter-spacing: .02em; box-shadow: 0 8px 18px color-mix(in srgb, var(--rv-brand) 32%, transparent); }
        #reviewModal .rv-person-main { display: grid; gap: 3px; min-width: 0; flex: 1 1 220px; }
        #reviewModal .rv-name-row { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
        #reviewModal .rv-name { margin: 0; color: var(--rv-ink); font-size: 19px; font-weight: 800; letter-spacing: -.01em; overflow-wrap: anywhere; }
        #reviewModal .rv-role { color: var(--rv-ink-2); font-size: 14px; }
        #reviewModal .rv-status { display: inline-flex; align-items: center; gap: 6px; padding: 4px 10px; border: 1px solid #f6dca5; border-radius: 999px; background: #fff7e6; color: var(--rv-warn); font-size: 12px; font-weight: 800; letter-spacing: .04em; text-transform: capitalize; }
        #reviewModal .rv-status::before { content: ''; width: 6px; height: 6px; border-radius: 50%; background: currentColor; }
        #reviewModal .rv-status--ok { border-color: #bfe5cb; background: var(--rv-ok-soft); color: var(--rv-ok); }
        #reviewModal .rv-stats { display: flex; gap: 10px; margin-left: auto; }
        #reviewModal .rv-stat { display: grid; gap: 2px; min-width: 96px; padding: 9px 14px; border: 1px solid var(--rv-line); border-radius: 12px; background: var(--rv-canvas); }
        #reviewModal .rv-stat strong { color: var(--rv-ink); font-size: 19px; font-weight: 800; line-height: 1.1; }
        #reviewModal .rv-stat span { color: var(--rv-ink-3); font-size: 11.5px; font-weight: 700; letter-spacing: .08em; text-transform: uppercase; }
        #reviewModal .rv-quote { display: grid; gap: 6px; padding: 12px 16px; border-left: 3px solid var(--rv-brand); border-radius: 0 12px 12px 0; background: var(--rv-tint); }
        #reviewModal .rv-quote p { margin: 0; color: var(--rv-ink-2); font-size: 14px; line-height: 1.65; white-space: pre-wrap; overflow-wrap: anywhere; }
        #reviewModal .rv-quote.is-empty p { color: var(--rv-ink-3); font-style: italic; }

        /* ---------- Loading states ---------- */
        #reviewModal .rv-skel { display: block; border-radius: 10px; background: linear-gradient(90deg, #eef2ef 25%, #e1e8e3 37%, #eef2ef 63%); background-size: 400% 100%; animation: rvShimmer 1.3s ease infinite; }
        #reviewModal .rv-avatar.rv-skel { background: linear-gradient(90deg, #eef2ef 25%, #e1e8e3 37%, #eef2ef 63%); background-size: 400% 100%; box-shadow: none; }
        #reviewModal .rv-skel-line { height: 14px; width: 220px; max-width: 100%; }
        #reviewModal .rv-skel-line.short { width: 130px; height: 11px; margin-top: 6px; }
        #reviewModal .review-loading { display: flex; align-items: center; justify-content: center; gap: 12px; min-height: 220px; border: 1px dashed var(--rv-line-2); border-radius: 16px; background: #fff; color: var(--rv-ink-2); font-size: 14px; font-weight: 600; }
        #reviewModal .review-spinner { width: 20px; height: 20px; border: 3px solid var(--rv-tint-2); border-top-color: var(--rv-brand); border-radius: 50%; animation: rvSpin .8s linear infinite; }

        /* ---------- Perspective rail + panes ---------- */
        #reviewModal .persp-layout { display: grid; grid-template-columns: 250px minmax(0, 1fr); gap: 16px; align-items: start; }
        #reviewModal .persp-nav { position: sticky; top: 0; display: flex; flex-direction: column; gap: 4px; max-height: calc(var(--rv-h) - 190px); padding: 10px; overflow-y: auto; border: 1px solid var(--rv-line); border-radius: 16px; background: #fff; box-shadow: 0 1px 2px rgba(16, 40, 28, .04), 0 10px 28px rgba(16, 40, 28, .05); }
        #reviewModal .persp-nav-title { padding: 6px 10px 8px; color: var(--rv-ink-3); font-size: 11.5px; font-weight: 800; letter-spacing: .12em; text-transform: uppercase; }
        #reviewModal .persp-nav-item { display: grid; grid-template-columns: 32px minmax(0, 1fr); align-items: center; column-gap: 12px; row-gap: 9px; width: 100%; padding: 9px 10px; border: 1px solid transparent; border-radius: 12px; background: transparent; color: var(--rv-ink-2); text-align: left; font: inherit; cursor: pointer; transition: background .15s ease, border-color .15s ease, box-shadow .15s ease; }
        #reviewModal .persp-nav-item:hover { background: var(--rv-tint); }
        #reviewModal .persp-nav-item.active { border-color: var(--rv-line-brand); background: var(--rv-tint); box-shadow: 0 4px 14px rgba(16, 40, 28, .06); }
        #reviewModal .persp-index { display: grid; place-items: center; width: 32px; height: 32px; border-radius: 50%; background: #eef2ef; color: var(--rv-ink-2); font-size: 13.5px; font-weight: 800; transition: background .15s ease, color .15s ease; }
        #reviewModal .persp-index svg { display: none; width: 16px; height: 16px; }
        #reviewModal .persp-nav-item.active .persp-index { background: var(--rv-brand); color: #fff; }
        #reviewModal .persp-nav-item.complete .persp-index { background: var(--rv-ok); color: #fff; }
        #reviewModal .persp-nav-item.complete .persp-index svg { display: block; }
        #reviewModal .persp-nav-item.complete .persp-num { display: none; }
        #reviewModal .persp-text { display: grid; gap: 2px; min-width: 0; }
        #reviewModal .persp-name { color: var(--rv-ink); font-size: 14.5px; font-weight: 700; line-height: 1.3; overflow-wrap: anywhere; }
        #reviewModal .persp-text small { color: var(--rv-ink-3); font-size: 12.5px; font-weight: 600; }
        #reviewModal .persp-nav-item.complete .persp-text small { color: var(--rv-ok); font-weight: 700; }
        #reviewModal .persp-bar { grid-column: 1 / -1; display: block; height: 4px; overflow: hidden; border-radius: 999px; background: #e6ece8; }
        #reviewModal .persp-bar i { display: block; width: var(--pct, 0%); height: 100%; border-radius: inherit; background: var(--rv-brand); transition: width .3s ease; }
        #reviewModal .persp-nav-item.complete .persp-bar i { background: var(--rv-ok); }
        #reviewModal .persp-panes { min-width: 0; }
        #reviewModal .persp-pane { display: none; }
        #reviewModal .persp-pane.active { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, 520px), 1fr)); align-items: start; gap: 12px; animation: rvFade .22s ease both; }
        #reviewModal .persp-pane-head, #reviewModal .persp-pane .review-empty { grid-column: 1 / -1; }
        #reviewModal .persp-pane-head { display: grid; gap: 4px; padding: 2px 2px 4px; }
        #reviewModal .persp-pane-head small { color: var(--rv-brand); font-size: 11.5px; font-weight: 800; letter-spacing: .14em; text-transform: uppercase; }
        #reviewModal .persp-pane-head h4 { margin: 0; color: var(--rv-ink); font-size: 22px; font-weight: 800; letter-spacing: -.015em; }
        #reviewModal .persp-pane-head p { max-width: 72ch; margin: 0; color: var(--rv-ink-2); font-size: 14px; line-height: 1.55; }

        /* ---------- Assessment card ---------- */
        #reviewModal .review-param { display: grid; gap: 0; margin: 0; padding: 0; overflow: hidden; border: 1px solid var(--rv-line); border-radius: 16px; background: #fff; box-shadow: 0 1px 2px rgba(16, 40, 28, .04); transition: border-color .15s ease, box-shadow .15s ease; }
        #reviewModal .review-param:focus-within { border-color: var(--rv-line-brand); box-shadow: 0 0 0 4px var(--rv-ring); }
        #reviewModal .review-param.is-rated { border-color: color-mix(in srgb, var(--rv-ok) 34%, var(--rv-line)); }
        #reviewModal .review-param.appr-missing { border-color: var(--rv-danger); box-shadow: 0 0 0 4px rgba(220, 38, 38, .12); }
        #reviewModal .rp-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; padding: 10px 14px; border-bottom: 1px solid var(--rv-line); background: linear-gradient(180deg, #fbfcfb, #f6f9f7); }
        #reviewModal .rp-title { display: grid; gap: 4px; min-width: 0; }
        #reviewModal .rp-name { color: var(--rv-ink); font-size: 16px; font-weight: 750; line-height: 1.35; overflow-wrap: anywhere; }
        #reviewModal .rp-meta { display: flex; align-items: center; gap: 8px; flex: 0 0 auto; }
        #reviewModal .rp-weight { padding: 4px 10px; border-radius: 999px; background: var(--rv-tint-2); color: var(--rv-deep); font-size: 12px; font-weight: 800; white-space: nowrap; }
        #reviewModal .rp-state { display: inline-flex; align-items: center; gap: 6px; padding: 4px 10px; border-radius: 999px; background: #f1f4f2; color: var(--rv-ink-3); font-size: 12px; font-weight: 800; letter-spacing: .04em; white-space: nowrap; }
        #reviewModal .rp-state::before { content: ''; width: 6px; height: 6px; border-radius: 50%; background: currentColor; }
        #reviewModal .rp-state::after { content: 'Pending'; }
        #reviewModal .review-param.is-rated .rp-state { background: var(--rv-ok-soft); color: var(--rv-ok); }
        #reviewModal .review-param.is-rated .rp-state::after { content: 'Rated'; }
        #reviewModal .review-param.appr-missing .rp-state { background: #fef2f2; color: var(--rv-danger); }
        #reviewModal .review-param.appr-missing .rp-state::after { content: 'Rating required'; }
        #reviewModal .rp-body { display: grid; grid-template-columns: minmax(0, 5fr) minmax(0, 6fr); }
        #reviewModal .review-staff-says { display: grid; align-content: start; justify-items: start; gap: 8px; margin: 0; padding: 12px 14px; border: 0; border-right: 1px solid var(--rv-line); border-radius: 0; background: #f9fbfa; color: var(--rv-ink-2); }
        #reviewModal .review-rating-value { display: inline-flex; align-items: center; padding: 5px 12px; border: 1px solid var(--rv-line-brand); border-radius: 999px; background: var(--rv-tint-2); color: var(--rv-deep); font-size: 13.5px; font-weight: 750; }
        #reviewModal .review-rating-value.is-empty { border-style: dashed; border-color: var(--rv-line-2); background: transparent; color: var(--rv-ink-3); font-weight: 600; }
        #reviewModal .review-staff-comment { align-self: stretch; margin: 0; padding: 10px 12px; border-left: 3px solid var(--rv-line-2); border-radius: 0 10px 10px 0; background: #fff; color: var(--rv-ink-2); font-size: 13.5px; line-height: 1.6; white-space: pre-wrap; overflow-wrap: anywhere; }
        #reviewModal .review-staff-comment.is-empty { color: var(--rv-ink-3); font-style: italic; }
        #reviewModal .rp-supervisor { display: grid; align-content: start; gap: 10px; padding: 12px 14px; }
        #reviewModal .review-supervisor-rating-field,
        #reviewModal .review-supervisor-comment-field { display: grid; gap: 7px; margin: 0; }
        #reviewModal .review-field-label { display: block; margin: 0; color: var(--rv-ink-3); font-size: 11.5px; font-weight: 800; letter-spacing: .09em; line-height: 1.3; text-transform: uppercase; }
        #reviewModal .review-field-label small { margin-left: 4px; color: var(--rv-ink-3); font-size: 11.5px; font-weight: 600; letter-spacing: 0; text-transform: none; }
        #reviewModal .review-empty { padding: 28px 20px; border: 1px dashed var(--rv-line-2); border-radius: 16px; background: #fff; color: var(--rv-ink-2); font-size: 14px; line-height: 1.6; text-align: center; }
        #reviewModal .review-empty strong { color: var(--rv-ink); font-size: 15px; }

        /* ---------- Form controls (override global modal form rules) ---------- */
        html body #reviewModal #supervisorReviewForm select.form-control {
            -webkit-appearance: none; appearance: none; width: 100% !important; min-height: 44px !important; padding: 0 42px 0 14px !important;
            border: 1.5px solid var(--rv-line-2) !important; border-radius: 11px !important; color: var(--rv-ink) !important;
            background: #fff url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 20 20' fill='none' stroke='%2346594e' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M5 7.5l5 5 5-5'/%3E%3C/svg%3E") no-repeat right 14px center / 15px !important;
            font-size: 14px !important; font-weight: 650 !important; box-shadow: none !important; cursor: pointer;
        }
        html body #reviewModal #supervisorReviewForm textarea.form-control {
            width: 100% !important; min-height: 64px !important; padding: 9px 12px !important; border: 1.5px solid var(--rv-line-2) !important; border-radius: 11px !important;
            background: #fff !important; color: var(--rv-ink) !important; font-size: 14px !important; font-weight: 500 !important; line-height: 1.55 !important; box-shadow: none !important; resize: vertical !important;
        }
        html body #reviewModal #supervisorReviewForm textarea.form-control::placeholder { color: var(--rv-ink-3); font-weight: 400; }
        html body #reviewModal #supervisorReviewForm select.form-control:hover,
        html body #reviewModal #supervisorReviewForm textarea.form-control:hover { border-color: var(--rv-line-brand) !important; }
        html body #reviewModal #supervisorReviewForm select.form-control:focus,
        html body #reviewModal #supervisorReviewForm textarea.form-control:focus { border-color: var(--rv-brand) !important; outline: 0 !important; box-shadow: 0 0 0 4px var(--rv-ring) !important; }
        html body #reviewModal #supervisorReviewForm .review-param.is-rated select.form-control { border-color: var(--rv-ok) !important; background-color: #f3fbf6 !important; }

        /* ---------- Overall comments ---------- */
        #reviewModal .review-overall { display: grid; gap: 10px; margin: 0; padding: 18px 20px; border: 1px solid var(--rv-line); border-radius: 16px; background: #fff; box-shadow: 0 1px 2px rgba(16, 40, 28, .04), 0 10px 28px rgba(16, 40, 28, .05); }
        #reviewModal .review-overall-head { display: flex; align-items: center; justify-content: space-between; gap: 12px; }
        #reviewModal .review-overall-title { color: var(--rv-ink); font-size: 16px; font-weight: 750; }
        #reviewModal .review-optional { padding: 3px 9px; border-radius: 999px; background: #f1f4f2; color: var(--rv-ink-3); font-size: 11.5px; font-weight: 800; letter-spacing: .06em; text-transform: uppercase; }
        #reviewModal .review-overall-hint { margin: 0; color: var(--rv-ink-2); font-size: 13.5px; line-height: 1.5; }

        /* ---------- Footer ---------- */
        #reviewModal .review-footer { flex: 0 0 auto; display: flex; align-items: center; justify-content: space-between; gap: 20px; padding: 10px 20px; border-top: 1px solid var(--rv-line); background: rgba(255, 255, 255, .94); box-shadow: 0 -10px 26px rgba(16, 40, 28, .05); }
        #reviewModal .review-progress { display: grid; gap: 8px; flex: 0 1 340px; min-width: 200px; }
        #reviewModal .review-progress-text { display: flex; align-items: baseline; gap: 8px; color: var(--rv-ink-2); font-size: 13.5px; }
        #reviewModal .review-progress-text strong { color: var(--rv-ink); font-size: 17px; font-weight: 800; }
        #reviewModal .review-progress-track { height: 6px; overflow: hidden; border-radius: 999px; background: #e5ebe7; }
        #reviewModal .review-progress-track i { display: block; width: 0; height: 100%; border-radius: inherit; background: linear-gradient(90deg, var(--rv-brand), var(--rv-ok)); transition: width .3s ease; }
        #reviewModal .review-actions { display: flex; align-items: center; gap: 10px; }
        html body #reviewModal.modal .review-footer .btn { display: inline-flex; align-items: center; justify-content: center; width: auto; min-height: 44px !important; padding: 0 24px !important; border-radius: 11px !important; font-size: 14px !important; font-weight: 800 !important; letter-spacing: .01em; cursor: pointer; transition: transform .15s ease, box-shadow .15s ease, background .15s ease, border-color .15s ease; }
        html body #reviewModal.modal .review-footer .review-btn-ghost { border: 1.5px solid var(--rv-line-2) !important; background: #fff !important; color: var(--rv-ink-2) !important; box-shadow: none !important; }
        html body #reviewModal.modal .review-footer .review-btn-ghost:hover { border-color: var(--rv-line-brand) !important; background: var(--rv-tint) !important; color: var(--rv-ink) !important; }
        html body #reviewModal.modal .review-footer .btn-primary { border: 0 !important; background: linear-gradient(135deg, var(--rv-deep), var(--rv-mid)) !important; color: #fff !important; box-shadow: 0 10px 22px color-mix(in srgb, var(--rv-brand) 34%, transparent) !important; }
        html body #reviewModal.modal .review-footer .btn-primary:hover:not(:disabled) { transform: translateY(-1px); box-shadow: 0 14px 28px color-mix(in srgb, var(--rv-brand) 42%, transparent) !important; }
        html body #reviewModal.modal .review-footer .btn-primary:disabled { opacity: .65; cursor: progress; }

        /* ---------- Motion ---------- */
        @keyframes rvFade { from { opacity: 0; transform: translateY(6px); } to { opacity: 1; transform: none; } }
        @keyframes rvSpin { to { transform: rotate(360deg); } }
        @keyframes rvShimmer { from { background-position: 100% 50%; } to { background-position: 0 50%; } }
        @media (prefers-reduced-motion: reduce) {
            #reviewModal *, #reviewModal *::before, #reviewModal *::after { animation: none !important; transition: none !important; }
        }

        /* ---------- Responsive ---------- */
        @media (max-width: 960px) {
            #reviewModal .persp-layout { grid-template-columns: 1fr; gap: 14px; }
            #reviewModal .persp-pane.active { grid-template-columns: 1fr; }
            #reviewModal .persp-nav { position: static; flex-direction: row; gap: 6px; max-height: none; overflow-x: auto; overflow-y: hidden; }
            #reviewModal .persp-nav-title { display: none; }
            #reviewModal .persp-nav-item { flex: 0 0 auto; width: auto; min-width: 190px; }
            #reviewModal .rp-body { grid-template-columns: 1fr; }
            #reviewModal .review-staff-says { border-right: 0; border-bottom: 1px solid var(--rv-line); }
            #reviewModal .rv-stats { margin-left: 0; width: 100%; }
            #reviewModal .rv-stat { flex: 1 1 0; }
        }
        @media (max-width: 640px) {
            html body #reviewModal.modal .modal-content.modal-lg { --rv-zoom: 1; --rv-h: 100dvh; width: 100vw !important; max-width: 100vw !important; margin: 0 !important; border: 0 !important; border-radius: 0 !important; }
            html body #reviewModal.modal .modal-header { padding: 14px 16px !important; }
            #reviewModal .review-head-text p { display: none; }
            html body #reviewModal.modal .modal-body { padding: 14px !important; }
            #reviewModal .review-footer { flex-direction: column; align-items: stretch; gap: 12px; padding: 12px 14px; }
            #reviewModal .review-progress { flex: 0 0 auto; }
            #reviewModal .review-actions { justify-content: stretch; }
            html body #reviewModal.modal .review-footer .btn { flex: 1 1 0; }
        }
    `;
    document.head.appendChild(style);
}

function bindReviewPerspectiveNav(root) {
    const show = (key) => {
        root.querySelectorAll('[data-persp-tab]').forEach(tab => tab.classList.toggle('active', tab.dataset.perspTab === String(key)));
        root.querySelectorAll('[data-persp-pane]').forEach(pane => pane.classList.toggle('active', pane.dataset.perspPane === String(key)));
    };
    const update = () => {
        const allSelects = Array.from(root.querySelectorAll('.supervisor-rating, .supervisor-kpi-rating'));
        allSelects.forEach(select => {
            const card = select.closest('.review-param');
            if (!card) return;
            card.classList.toggle('is-rated', Boolean(select.value));
            if (select.value) card.classList.remove('appr-missing');
        });
        root.querySelectorAll('[data-persp-tab]').forEach(tab => {
            const pane = root.querySelector(`[data-persp-pane="${tab.dataset.perspTab}"]`);
            const selects = pane ? Array.from(pane.querySelectorAll('.supervisor-rating, .supervisor-kpi-rating')) : [];
            const done = selects.filter(select => select.value).length;
            const counter = tab.querySelector('.persp-done');
            if (counter) counter.textContent = String(done);
            tab.style.setProperty('--pct', `${selects.length ? Math.round(done / selects.length * 100) : 0}%`);
            tab.classList.toggle('complete', selects.length > 0 && done === selects.length);
        });
        const doneAll = allSelects.filter(select => select.value).length;
        const count = document.getElementById('reviewProgressCount');
        const bar = document.getElementById('reviewProgressBar');
        if (count) count.textContent = `${doneAll} / ${allSelects.length}`;
        if (bar) bar.style.width = `${allSelects.length ? Math.round(doneAll / allSelects.length * 100) : 0}%`;
    };
    root.querySelectorAll('[data-persp-tab]').forEach(tab => tab.addEventListener('click', () => {
        show(tab.dataset.perspTab);
        const body = root.closest('.modal-body');
        const offset = body ? root.getBoundingClientRect().top - body.getBoundingClientRect().top : 0;
        if (body && offset < 0) body.scrollBy({ top: offset - 12, behavior: 'smooth' });
    }));
    if (root.__perspChange) root.removeEventListener('change', root.__perspChange);
    root.__perspChange = update;
    root.addEventListener('change', update);
    root.__showPerspective = show;
    update();
}

function reviewInitials(name) {
    const parts = String(name || '').replace(/@.*$/, '').split(/[\s._-]+/).filter(Boolean);
    return ((parts[0]?.[0] || '?') + (parts.length > 1 ? parts[parts.length - 1][0] : '')).toUpperCase();
}

function reviewEscape(value) {
    return String(value ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function reviewRank(score) {
    const stored = Number(score);
    return Number.isFinite(stored) && stored >= 1 && stored <= 5 ? stored : NaN;
}

function reviewRankLabel(label) {
    const score = appraisalScoreFromLabel(label);
    const rank = reviewRank(score);
    return Number.isFinite(rank) ? `${appraisalLabelFromScore(rank)} - ${rank.toFixed(1)}` : label;
}

function reviewSelfScore(rows, metrics) {
    const ratingRows = Array.isArray(rows) ? rows.filter(row => row && typeof row === 'object') : [];
    const metricRows = Array.isArray(metrics) ? metrics.filter(metric => metric && typeof metric === 'object') : [];
    const weights = new Map(metricRows.map(metric => [String(metric.name || metric.parameter || '').trim().toLowerCase(), Number(metric.weight) || 0]));
    let points = 0;
    let totalWeight = 0;
    for (const row of ratingRows) {
        const rank = reviewRank(appraisalScoreFromRow(row));
        if (!Number.isFinite(rank)) continue;
        const weight = Number(row.weight) || weights.get(String(row.parameter || '').trim().toLowerCase()) || 1;
        points += rank / 5 * weight;
        totalWeight += weight;
    }
    return totalWeight ? `${Number((points / totalWeight * 100).toFixed(2))}/100` : 'N/A';
}

function reviewAggregateScore(selfRows, supervisorRows) {
    if (typeof window !== 'undefined' && window.HRAppraisalScoring) {
        const score = window.HRAppraisalScoring.aggregateRows({self_rating:selfRows,supervisor_rating:supervisorRows});
        return score === null ? 'N/A' : `${score}/100`;
    }
    const self = Number.parseFloat(reviewSelfScore(selfRows, selfRows));
    const supervisor = Number.parseFloat(reviewSelfScore(supervisorRows, supervisorRows));
    return Number.isFinite(self) && Number.isFinite(supervisor)
        ? `${Number(((self + supervisor) / 2).toFixed(2))}/100` : 'N/A';
}

function reviewQuarterKey(appraisal) {
    const source = appraisal.period_start || appraisal.cycle_start || appraisal.start_date || appraisal.created_at;
    const date = new Date(source);
    return Number.isNaN(date.getTime()) ? 'Unknown period' : `Q${Math.floor(date.getUTCMonth() / 3) + 1} ${date.getUTCFullYear()}`;
}

function openSupervisorQuarterModal(supervisor, quarter, records) {
    let modal = document.getElementById('supervisorQuarterModal');
    if (!modal) {
        modal = document.createElement('div');
        modal.id = 'supervisorQuarterModal';
        modal.className = 'modal';
        modal.setAttribute('role', 'dialog');
        modal.setAttribute('aria-modal', 'true');
        modal.innerHTML = '<div class="modal-content supervisor-quarter-shell"><div class="modal-header"><h2 id="supervisorQuarterTitle">Quarterly appraisal records</h2><button type="button" class="close-modal" data-close-quarter aria-label="Close">&times;</button></div><div class="modal-body"><div class="table-container"><table class="data-table"><thead><tr><th>Staff member</th><th>Supervisor rating</th><th>Aggregate (self + supervisor)</th><th>Status</th><th>Action</th></tr></thead><tbody id="supervisorQuarterRows"></tbody></table></div></div></div>';
        document.body.append(modal);
        const closeQuarter = () => {
            modal.style.display = 'none';
            modal.classList.remove('is-open');
            modal.restoreApprovalHistory?.();
            modal.restoreApprovalHistory = null;
        };
        modal.querySelector('[data-close-quarter]').addEventListener('click', closeQuarter);
        modal.addEventListener('click', event => { if (event.target === modal) closeQuarter(); });
    }
    modal.querySelector('#supervisorQuarterTitle').textContent = `${quarter} appraisal records`;
    const body = modal.querySelector('#supervisorQuarterRows');
    body.innerHTML = records.map(row => {
        const self = Array.isArray(row.self_rating) ? row.self_rating : [];
        const rated = Array.isArray(row.supervisor_rating) ? row.supervisor_rating : [];
        return `<tr><td>${reviewEscape(row.staff?.name || row.staff?.email || row.staff_id)}</td><td>${reviewEscape(reviewSelfScore(rated, rated))}</td><td>${reviewEscape(reviewAggregateScore(self, rated))}</td><td>${reviewEscape(String(row.status || '').replace(/_/g, ' '))}</td><td><button type="button" class="btn btn-secondary btn-sm" data-view-quarter-staff="${reviewEscape(row.id)}">View</button></td></tr>`;
    }).join('');
    body.querySelectorAll('[data-view-quarter-staff]').forEach(button => button.addEventListener('click', () => openReviewModal(supervisor, button.dataset.viewQuarterStaff, true)));
    const approvalModal = document.getElementById('supervisorApprovalsModal');
    if (approvalModal?.classList.contains('is-open')) {
        const display = approvalModal.style.getPropertyValue('display');
        const priority = approvalModal.style.getPropertyPriority('display');
        approvalModal.style.setProperty('display', 'none', 'important');
        modal.restoreApprovalHistory = () => approvalModal.style.setProperty('display', display, priority);
    }
    // The standalone approvals page may place this dialog inside a stacking context.
    if (modal.parentElement !== document.body) document.body.appendChild(modal);
    modal.style.setProperty('z-index', '1200', 'important');
    modal.style.display = 'block';
    modal.classList.add('is-open');
}

async function openReviewModal(supervisor, appraisalId, readOnly = false, ownRecord = false) {
    ensureReviewStyles();
    const modal = document.getElementById('reviewModal');
    if (modal.parentElement !== document.body) document.body.appendChild(modal);
    // Keep every parent dialog behind the review, including pending approvals.
    // Restore the user's table and filters when the review closes.
    {
        const historyDialogs = ['supervisorQuarterModal', 'supervisorApprovalsModal', 'performanceOverviewModal']
            .map(id => document.getElementById(id))
            .filter(dialog => dialog?.classList.contains('is-open'));
        const previousDisplays = historyDialogs.map(dialog => ({
            dialog,
            value: dialog.style.getPropertyValue('display'),
            priority: dialog.style.getPropertyPriority('display')
        }));
        historyDialogs.forEach(dialog => dialog.style.setProperty('display', 'none', 'important'));
        if (previousDisplays.length) {
            const restoreHistory = new MutationObserver(() => {
                if (modal.classList.contains('is-open')) return;
                restoreHistory.disconnect();
                previousDisplays.forEach(({ dialog, value, priority }) => {
                    if (dialog.classList.contains('is-open')) dialog.style.setProperty('display', value, priority);
                });
            });
            restoreHistory.observe(modal, { attributes: true, attributeFilter: ['class'] });
        }
    }
    const title = document.getElementById('reviewModalTitle');
    const info = document.getElementById('reviewEmployeeInfo');
    const layout = document.getElementById('supervisorReviewLayout');

    modal.style.display = 'block';
    modal.classList.add('is-open');
    // This dialog can open from the quarterly history dialog. Keep it above that stack.
    modal.style.setProperty('z-index', '1300', 'important');
    title.textContent = ownRecord ? 'Appraisal Details' : readOnly ? 'Completed Supervisor Review' : 'Appraisal Review';
    const subtitle = modal.querySelector('.review-head-text p');
    if (subtitle) subtitle.textContent = readOnly ? 'Self assessment and supervisor review details' : 'Supervisor assessment ? rate each item, then submit to HR';
    modal.dataset.readOnly = String(readOnly);
    info.innerHTML = '<div class="rv-person"><span class="rv-avatar rv-skel"></span><div class="rv-person-main"><span class="rv-skel rv-skel-line"></span><span class="rv-skel rv-skel-line short"></span></div></div>';
    layout.innerHTML = '<div class="review-loading"><span class="review-spinner"></span>Loading appraisal...</div>';
    const progressCount = document.getElementById('reviewProgressCount');
    const progressBar = document.getElementById('reviewProgressBar');
    if (progressCount) progressCount.textContent = '0 / 0';
    if (progressBar) progressBar.style.width = '0%';
    document.getElementById('supervisorOverallComments').value = '';
    document.getElementById('reviewAppraisalId').value = appraisalId;

    let appraisalQuery = supabaseClient
        .from('appraisals')
        .select('*, staff:staff_id(name, surname, other_names, email, employment_date, date_of_employment, hire_date, date_joined), role:role_id(name, parameters, appraisal_sections)')
        .eq('id', appraisalId);
    if (ownRecord) appraisalQuery = appraisalQuery.eq('staff_id', supervisor.id);
    const { data: appraisal, error } = await appraisalQuery.maybeSingle();

    if (error || !appraisal) {
        console.error('Review modal load error:', error);
        staffToast('Failed to load appraisal.', 'error');
        modal.style.display = 'none';
        modal.classList.remove('is-open');
        return;
    }

    if (!appraisal.role) {
        // Fall back to the staff member's current role when the appraisal has no role stamped.
        const { data: staffRow } = await supabaseClient.from('staff').select('role_id').eq('id', appraisal.staff_id).maybeSingle();
        if (staffRow?.role_id) {
            const { data: roleRow } = await supabaseClient.from('roles').select('id, name, parameters, appraisal_sections').eq('id', staffRow.role_id).maybeSingle();
            if (roleRow) appraisal.role = roleRow;
        }
    }

    const selfRows = Array.isArray(appraisal.self_rating) ? appraisal.self_rating : [];
    const kpiSelfRows = Array.isArray(appraisal.kpi_self_rating) ? appraisal.kpi_self_rating : [];
    const roleParamRows = normalizeRoleParameterRows(appraisal.role?.parameters);
    const roleParams = roleParamRows.length ? roleParamRows : normalizeRoleParameters(appraisal.role?.parameters);
    const metricRows = appraisalZohoMetrics(appraisal.role?.name, roleParams);
    const perspectives = [];
    const normalizeKey = (value) => String(value || '').trim().toLowerCase();
    (Array.isArray(appraisal.role?.appraisal_sections) ? appraisal.role.appraisal_sections : []).forEach(item => {
        const name = String(item?.name || '').trim();
        if (name && !perspectives.some(group => group.name === name)) perspectives.push({ name, description: item?.description || '', metrics: [] });
    });
    const perspectiveLookup = new Map();
    perspectives.forEach((group) => {
        perspectiveLookup.set(normalizeKey(group.name), group);
    });
    const parameterPerspectiveLookup = new Map();
    roleParamRows.forEach((row) => {
        const parameterKey = normalizeKey(row?.name || row?.parameter);
        const perspectiveName = String(row?.perspective_name || row?.section_name || row?.category || '').trim();
        if (parameterKey && perspectiveName) parameterPerspectiveLookup.set(parameterKey, perspectiveName);
    });
    metricRows.forEach(metric => {
        const directPerspective = String(metric.category || metric.perspective_name || metric.section_name || '').trim();
        const metricKey = normalizeKey(metric.name);
        const mappedPerspective = parameterPerspectiveLookup.get(metricKey) || '';
        const preferredName = directPerspective || mappedPerspective;
        const matched = perspectiveLookup.get(normalizeKey(preferredName));
        const name = matched?.name || preferredName || 'General Performance';
        let group = perspectives.find(item => item.name === name);
        if (!group) { group = { name, description: metric.perspective_description || '', metrics: [] }; perspectives.push(group); }
        perspectiveLookup.set(normalizeKey(group.name), group);
        if (!group.description && metric.perspective_description) group.description = metric.perspective_description;
        group.metrics.push(metric);
    });

    // Anything the staff member rated that the role does not list still has to be rated by the supervisor.
    const listed = new Set(perspectives.flatMap(group => group.metrics.map(metric => String(metric.name).trim().toLowerCase())));
    const unlisted = [];
    selfRows.forEach(row => {
        const key = String(row.parameter || '').trim().toLowerCase();
        if (!key || listed.has(key)) return;

        const mappedPerspectiveName = parameterPerspectiveLookup.get(key) || '';
        const mappedGroup = perspectiveLookup.get(normalizeKey(mappedPerspectiveName));
        if (mappedGroup) {
            mappedGroup.metrics.push({ name: row.parameter, weight: Number(row.weight) || 0 });
            listed.add(key);
            return;
        }

        listed.add(key);
        unlisted.push({ name: row.parameter, weight: Number(row.weight) || 0 });
    });
    if (unlisted.length) {
        const target = perspectives.length === 1 ? perspectives[0] : null;
        if (target) target.metrics.push(...unlisted);
        else perspectives.unshift({ name: 'Staff Self Assessment', description: 'Parameters the staff member rated.', metrics: unlisted });
    }

    // Preserve actual saved ratings, but omit HR sections that have no parameters.
    for (let index = perspectives.length - 1; index >= 0; index--) {
        if (!perspectives[index].metrics.length) perspectives.splice(index, 1);
    }

    const employeeName = window.staffDisplayName ? window.staffDisplayName(appraisal.staff) : appraisal.staff?.name || appraisal.staff?.email || 'Employee';
    const statusText = String(appraisal.status || 'unknown').replace(/_/g, ' ');
    const statusTone = /complete|approved|final/i.test(statusText) ? ' rv-status--ok' : '';
    const parameterTotal = perspectives.reduce((sum, group) => sum + group.metrics.length, 0);
    const selfScore = reviewSelfScore(selfRows, perspectives.flatMap(group => group.metrics));
    const supervisorScore = reviewSelfScore(appraisal.supervisor_rating, appraisal.supervisor_rating);
    const assessmentAggregate = reviewAggregateScore(selfRows, appraisal.supervisor_rating);
    const staffComments = String(appraisal.self_comments || '').trim();
    const reviewDate = value => {
        if (!value) return 'N/A';
        const date = new Date(value);
        return Number.isNaN(date.getTime()) ? 'N/A' : date.toLocaleDateString('en-GB', { day:'numeric', month:'short', year:'numeric' });
    };
    const reviewStart = appraisal.period_start || appraisal.cycle_start || appraisal.start_date || appraisal.created_at;
    const reviewEnd = appraisal.period_end || appraisal.cycle_end || appraisal.end_date || appraisal.due_date || (() => {
        const start = new Date(reviewStart);
        return Number.isNaN(start.getTime()) ? null : new Date(start.getFullYear(), Math.floor(start.getMonth()/3)*3+3, 0);
    })();
    info.innerHTML = `
        <div class="review-reference-grid">
            <section class="review-reference-card"><h3>Appraisal Details</h3><dl>
                <div><dt>Description</dt><dd>${reviewEscape(appraisal.description || appraisal.title || reviewQuarterKey(appraisal))}</dd></div>
                <div><dt>Start Date Under Review</dt><dd>${reviewEscape(reviewDate(reviewStart))}</dd></div>
                <div><dt>End Date Under Review</dt><dd>${reviewEscape(reviewDate(reviewEnd))}</dd></div>
            </dl></section>
            <section class="review-reference-card"><h3>Staff Information</h3><dl>
                <div><dt>Staff Name</dt><dd>${reviewEscape(employeeName)}</dd></div>
                <div><dt>Job Title</dt><dd>${reviewEscape(appraisal.role?.name || 'N/A')}</dd></div>
                <div><dt>Employment Date</dt><dd>${reviewEscape(reviewDate(appraisal.staff?.employment_date || appraisal.staff?.date_of_employment || appraisal.staff?.hire_date || appraisal.staff?.date_joined))}</dd></div>
            </dl></section>
        </div>
        <div class="rv-person">
            <span class="rv-avatar" aria-hidden="true">${reviewEscape(reviewInitials(employeeName))}</span>
            <div class="rv-person-main">
                <div class="rv-name-row">
                    <h3 class="rv-name">${reviewEscape(employeeName)}</h3>
                    <span class="rv-status${statusTone}">${reviewEscape(statusText)}</span>
                </div>
                <span class="rv-role">${reviewEscape(appraisal.role?.name || 'Role not assigned')}</span>
            </div>
            <div class="rv-stats">
                <div class="rv-stat"><strong>${selfScore}</strong><span>Self assessment score</span></div>
                ${readOnly ? `<div class="rv-stat"><strong>${supervisorScore}</strong><span>Supervisor rating</span></div><div class="rv-stat"><strong>${assessmentAggregate}</strong><span>Aggregate (self + supervisor)</span></div>` : ''}
                <div class="rv-stat"><strong>${perspectives.filter(group => group.metrics.length).length}</strong><span>Perspectives</span></div>
                <div class="rv-stat"><strong>${parameterTotal}</strong><span>Parameters</span></div>
                ${kpiSelfRows.length ? `<div class="rv-stat"><strong>${kpiSelfRows.length}</strong><span>KPIs</span></div>` : ''}
            </div>
        </div>
        <div class="rv-quote${staffComments ? '' : ' is-empty'}">
            <span class="review-field-label">Staff overall comments</span>
            <p>${staffComments ? reviewEscape(staffComments) : 'The employee did not leave overall comments.'}</p>
        </div>
    `;

    const staffSays = (row) => {
        const label = row ? (row.rating_label || appraisalLabelFromScore(row.rating) || '') : '';
        const comment = row?.comments
            ? `<p class="review-staff-comment">${reviewEscape(row.comments)}</p>`
            : (row ? '<p class="review-staff-comment is-empty">No comment provided.</p>' : '');
        return `<div class="review-staff-says"><span class="review-field-label">Staff self-rating</span><strong class="review-rating-value${label ? '' : ' is-empty'}">${reviewEscape(label ? reviewRankLabel(label) : 'Not rated')}</strong>${comment}</div>`;
    };

    const reviewCard = ({ eyebrow, name, weight, selfRow, ratingClass, ratingData, commentClass, commentData, number }) => `
        <article class="review-param">
            <header class="rp-head">
                <div class="rp-title"><span class="review-field-label">${eyebrow}</span><div class="review-numbered-description">${number ? `<span class="review-parameter-number">${number}</span>` : ''}<strong class="rp-name">${reviewEscape(name)}</strong></div></div>
                <div class="rp-meta"><span class="rp-weight">Weight ${weight}%</span><span class="rp-state"></span></div>
            </header>
            <div class="rp-body">
                ${staffSays(selfRow)}
                <div class="rp-supervisor">
                    <div class="review-supervisor-rating-field">
                        <span class="review-field-label">${readOnly ? 'Supervisor rating' : 'Your rating'}</span>
                        <select class="form-control ${ratingClass}" ${ratingData} data-weight="${weight}" aria-label="${readOnly ? 'Supervisor rating' : 'Your rating'} for ${reviewEscape(name)}">
                            <option value="">${readOnly ? 'N/A' : 'Select a rating...'}</option>
                            ${appraisalRatingLevels().reverse().map(({ label }) => `<option value="${label}">${reviewRankLabel(label)}</option>`).join('')}
                        </select>
                    </div>
                    <div class="review-supervisor-comment-field">
                        <span class="review-field-label">${readOnly ? 'Supervisor comment' : 'Your comment'}${readOnly ? '' : ' <small>Optional</small>'}</span>
                        <textarea class="form-control ${commentClass}" ${commentData} rows="3" aria-label="${readOnly ? 'Supervisor comment' : 'Your comment'} on ${reviewEscape(name)}" placeholder="Add a brief comment, if useful."></textarea>
                    </div>
                </div>
            </div>
        </article>`;

    const paramCard = (name, weight, selfRow, number) => reviewCard({
        number,
        eyebrow: 'Performance parameter',
        name,
        weight: Number(weight) || 0,
        selfRow,
        ratingClass: 'supervisor-rating',
        ratingData: `data-parameter="${reviewEscape(name)}"`,
        commentClass: 'supervisor-comment',
        commentData: `data-parameter="${reviewEscape(name)}"`
    });

    const findSelf = (name) => selfRows.find(row => String(row.parameter || '').toLowerCase() === String(name).toLowerCase());

    let firstActive = perspectives.findIndex(group => group.metrics.length);
    if (firstActive < 0) firstActive = kpiSelfRows.length ? 'kpi' : 0;

    const checkIcon = '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4.5 10.5l3.5 3.5 7.5-8"/></svg>';
    const navItem = (key, number, name, total, noneLabel, isActive) => `<button type="button" class="persp-nav-item${isActive ? ' active' : ''}" data-persp-tab="${key}"><span class="persp-index"><b class="persp-num">${number}</b>${checkIcon}</span><span class="persp-text"><span class="persp-name">${reviewEscape(name)}</span><small>${total ? `<b class="persp-done">0</b> of ${total} rated` : noneLabel}</small></span><span class="persp-bar"><i></i></span></button>`;

    const tabs = perspectives.map((group, index) => navItem(index, index + 1, group.name, group.metrics.length, 'No parameters', index === firstActive));
    if (kpiSelfRows.length) tabs.push(navItem('kpi', perspectives.length + 1, 'KPIs', kpiSelfRows.length, 'No KPIs', firstActive === 'kpi'));

    const panes = perspectives.map((group, index) => `
        <div class="persp-pane${index === firstActive ? ' active' : ''}" data-persp-pane="${index}">
            <div class="persp-pane-head"><small>Perspective</small><h4>${reviewEscape(group.name)}</h4>${group.description ? `<p>${reviewEscape(group.description)}</p>` : ''}</div>
            ${group.metrics.length ? group.metrics.map((metric, parameterIndex) => paramCard(metric.name, metric.weight, findSelf(metric.name), parameterIndex + 1)).join('') : '<div class="review-empty"><strong>No parameters sent</strong><br>HR has not set any parameters for this perspective.</div>'}
        </div>`);

    const kpiPane = kpiSelfRows.length ? `
        <div class="persp-pane${firstActive === 'kpi' ? ' active' : ''}" data-persp-pane="kpi">
            <div class="persp-pane-head"><small>Delivery measures</small><h4>KPIs</h4></div>
            ${kpiSelfRows.length ? kpiSelfRows.map(r => reviewCard({
                eyebrow: 'KPI',
                name: r.parameter || 'KPI',
                weight: Number(r.weight || 0),
                selfRow: r,
                ratingClass: 'supervisor-kpi-rating',
                ratingData: `data-kpi-id="${reviewEscape(r.kpi_id || '')}" data-parameter="${reviewEscape(r.parameter || 'KPI')}"`,
                commentClass: 'supervisor-kpi-comment',
                commentData: `data-kpi-id="${reviewEscape(r.kpi_id || '')}"`
            })).join('') : '<div class="review-empty"><strong>No KPIs</strong><br>No KPI was assigned to this cycle.</div>'}
        </div>` : '';

    let feedbackPanel = modal.querySelector('#supervisorFeedbackPanel');
    if (!feedbackPanel) {
        feedbackPanel = document.createElement('div');
        feedbackPanel.id = 'supervisorFeedbackPanel';
        modal.querySelector('.review-overall').before(feedbackPanel);
    }
    feedbackPanel.hidden = readOnly;
    feedbackPanel.innerHTML = readOnly ? '' : window.HRAppraisalSummary.submissionNotice(appraisal) + window.HRAppraisalSummary.feedbackDetails(appraisal, 'self')
        + window.HRAppraisalSummary.feedbackForm('supervisor', appraisal.supervisor_feedback);

    layout.innerHTML = `<div class="persp-layout"><nav class="persp-nav" aria-label="Perspectives"><span class="persp-nav-title">Perspectives</span>${tabs.join('')}</nav><div class="persp-panes">${panes.join('')}${kpiPane}</div></div>`;
    layout.__bound = false;
    bindReviewPerspectiveNav(layout);
    if (readOnly) {
        const supervisorRows = Array.isArray(appraisal.supervisor_rating) ? appraisal.supervisor_rating : [];
        const supervisorKpis = Array.isArray(appraisal.kpi_supervisor_rating) ? appraisal.kpi_supervisor_rating : [];
        layout.querySelectorAll('.supervisor-rating').forEach(select => {
            const saved = supervisorRows.find(row => String(row.parameter || '').toLowerCase() === String(select.dataset.parameter || '').toLowerCase());
            select.value = appraisalLabelFromRow(saved) || '';
            select.disabled = true;
        });
        layout.querySelectorAll('.supervisor-comment').forEach(field => {
            const saved = supervisorRows.find(row => String(row.parameter || '').toLowerCase() === String(field.dataset.parameter || '').toLowerCase());
            field.value = String(saved?.comments || '').trim() || 'N/A';
            field.readOnly = true;
        });
        layout.querySelectorAll('.supervisor-kpi-rating').forEach(select => {
            const saved = supervisorKpis.find(row => String(row.kpi_id || row.parameter) === String(select.dataset.kpiId || select.dataset.parameter));
            select.value = appraisalLabelFromRow(saved) || '';
            select.disabled = true;
        });
        layout.querySelectorAll('.supervisor-kpi-comment').forEach(field => {
            const saved = supervisorKpis.find(row => String(row.kpi_id || row.parameter) === String(field.dataset.kpiId || field.dataset.parameter));
            field.value = String(saved?.comments || '').trim() || 'N/A';
            field.readOnly = true;
        });
        document.getElementById('supervisorOverallComments').value = String(appraisal.supervisor_comments || '').trim() || 'N/A';
        document.getElementById('supervisorOverallComments').readOnly = true;
        document.getElementById('submitSupervisorReviewBtn').style.display = 'none';
        document.getElementById('returnSupervisorReviewBtn').style.display = 'none';
        layout.innerHTML = window.HRAppraisalSummary.renderRecord(appraisal, appraisal.role);
        modal.querySelector('.review-overall').hidden = true;
        const closeButton = modal.querySelector('.review-btn-ghost');
        if (closeButton) closeButton.textContent = 'Close';
    } else {
        modal.querySelector('.review-overall').hidden = false;
        const closeButton = modal.querySelector('.review-btn-ghost');
        if (closeButton) closeButton.textContent = 'Cancel';
        document.getElementById('supervisorOverallComments').readOnly = false;
        document.getElementById('submitSupervisorReviewBtn').style.display = '';
        document.getElementById('returnSupervisorReviewBtn').style.display = '';
    }
}

function focusFirstUnratedReview() {
    const layout = document.getElementById('supervisorReviewLayout');
    const missing = Array.from(document.querySelectorAll('.supervisor-rating, .supervisor-kpi-rating')).find(select => !select.value);
    if (!missing || !layout) return;
    const pane = missing.closest('[data-persp-pane]');
    if (pane && layout.__showPerspective) layout.__showPerspective(pane.dataset.perspPane);
    missing.closest('.review-param')?.classList.add('appr-missing');
    missing.focus();
}

async function submitSupervisorReview(supervisor) {
    if (document.getElementById('reviewModal')?.dataset.readOnly === 'true') return;
    const appraisalId = document.getElementById('reviewAppraisalId').value;
    if (!appraisalId) return;

    const btn = document.getElementById('submitSupervisorReviewBtn');
    btn.disabled = true;
    btn.textContent = 'Submitting...';
    uiModalSpinner?.show('reviewModal', 'Submitting review...');

    try {
        const ratingEls = Array.from(document.querySelectorAll('.supervisor-rating'));
        const commentEls = Array.from(document.querySelectorAll('.supervisor-comment'));

        const rows = ratingEls.map(el => {
            const parameter = el.dataset.parameter;
            const weight = Number(el.dataset.weight || 0);
            const rating_label = el.value;
            const rating = appraisalScoreFromLabel(rating_label);
            const commentEl = commentEls.find(c => c.dataset.parameter === parameter);
            const comments = commentEl ? commentEl.value : '';
            return { parameter, weight, rating, rating_label, comments };
        });

        if (rows.some(r => !r.rating_label || !Number.isFinite(r.rating))) {
            focusFirstUnratedReview();
            staffToast('Please select a rating for every parameter.', 'error');
            return;
        }

        const kpiRows = Array.from(document.querySelectorAll('.supervisor-kpi-rating')).map(el => {
            const rating_label = el.value;
            const comment = document.querySelector(`.supervisor-kpi-comment[data-kpi-id="${el.dataset.kpiId}"]`);
            return { kpi_id: el.dataset.kpiId, parameter: el.dataset.parameter, weight: Number(el.dataset.weight || 0), rating: appraisalScoreFromLabel(rating_label), rating_label, comments: comment?.value || '' };
        });
        if (kpiRows.some(r => !r.rating_label || !Number.isFinite(r.rating))) {
            focusFirstUnratedReview();
            staffToast('Please select a rating for every KPI.', 'error');
            return;
        }

        const update = {
            supervisor_rating: rows,
            kpi_supervisor_rating: kpiRows,
            supervisor_feedback: window.HRAppraisalSummary.readFeedback(document.getElementById('reviewModal'), 'supervisor'),
            supervisor_comments: document.getElementById('supervisorOverallComments').value || null,
            status: 'pending_staff_final',
            supervisor_id: supervisor.id,
            updated_at: new Date().toISOString()
        };

        const { error } = await supabaseClient
            .from('appraisals')
            .update(update)
            .eq('id', appraisalId);
        if (error) throw error;

        const { data: appraisalMeta } = await supabaseClient
            .from('appraisals')
            .select('staff:staff_id(name, email)')
            .eq('id', appraisalId)
            .maybeSingle();

        await window.HRNotify?.send({
            supabaseClient,
            organizationId: supervisor.organization_id,
            recipientEmail: appraisalMeta?.staff?.email || null,
            recipientRole: 'staff',
            templateKey: 'appraisal_pending_staff_final',
            payload: { supervisor_name: supervisor.name || supervisor.email || 'Your supervisor' },
            sendEmail: true
        });

        const reviewModal = document.getElementById('reviewModal');
        if (reviewModal) {
            reviewModal.style.display = 'none';
            reviewModal.classList.remove('is-open');
        }
        staffToast('Review submitted. Sent to staff for final comments.', 'success');
    } catch (err) {
        console.error('Submit supervisor review error:', err);
        staffToast(`Failed to submit: ${err.message || err}`, 'error');
    } finally {
        uiModalSpinner?.hide('reviewModal');
        btn.disabled = false;
        btn.textContent = 'Submit';
    }
}

async function returnSupervisorReviewToStaff(supervisor) {
    if (document.getElementById('reviewModal')?.dataset.readOnly === 'true') return;
    const appraisalId = document.getElementById('reviewAppraisalId').value;
    if (!appraisalId) return;

    const returnComments = document.getElementById('supervisorOverallComments').value.trim();
    if (!returnComments) {
        document.getElementById('supervisorOverallComments').focus();
        staffToast('Add a comment explaining what the staff member should revise.', 'error');
        return;
    }

    const btn = document.getElementById('returnSupervisorReviewBtn');
    const submitBtn = document.getElementById('submitSupervisorReviewBtn');
    btn.disabled = true;
    submitBtn.disabled = true;
    btn.textContent = 'Returning...';
    uiModalSpinner?.show('reviewModal', 'Returning appraisal...');

    try {
        const update = {
            status: 'returned',
            return_comments: returnComments,
            supervisor_id: supervisor.id,
            updated_at: new Date().toISOString()
        };
        const { error } = await supabaseClient
            .from('appraisals')
            .update(update)
            .eq('id', appraisalId);
        if (error) throw error;

        const { data: appraisalMeta } = await supabaseClient
            .from('appraisals')
            .select('staff:staff_id(name, email)')
            .eq('id', appraisalId)
            .maybeSingle();

        await window.HRNotify?.send({
            supabaseClient,
            organizationId: supervisor.organization_id,
            recipientEmail: appraisalMeta?.staff?.email || null,
            recipientRole: 'staff',
            templateKey: 'appraisal_returned_to_staff',
            payload: { supervisor_name: supervisor.name || supervisor.email || 'Your supervisor' },
            sendEmail: true
        });

        const reviewModal = document.getElementById('reviewModal');
        if (reviewModal) {
            reviewModal.style.display = 'none';
            reviewModal.classList.remove('is-open');
        }
        staffToast('Appraisal returned to staff for revision.', 'success');
    } catch (err) {
        console.error('Return supervisor review error:', err);
        staffToast(`Failed to return: ${err.message || err}`, 'error');
    } finally {
        uiModalSpinner?.hide('reviewModal');
        btn.disabled = false;
        submitBtn.disabled = false;
        btn.textContent = 'Return to Staff for Modification';
    }
}

function filterSupervisorHistory(root = document) {
    const history = root.querySelector('.supervisor-appraisal-history');
    if (!history) return;
    const selected = history.dataset.historyType || 'appraisal';
    const rows = Array.from(history.querySelectorAll('#supervisorApprovalHistoryBody tr[data-history-type]'));
    history.querySelectorAll('[data-history-tab]').forEach(button => {
        const type = button.dataset.historyTab;
        const active = type === selected;
        button.classList.toggle('active', active);
        button.setAttribute('aria-selected', String(active));
        const count = button.querySelector('.history-tab-count');
        if (count) count.textContent = String(rows.filter(row => row.dataset.historyType === type).length);
    });
    let visible = 0;
    rows.forEach(row => {
        row.hidden = row.dataset.historyType !== selected;
        if (!row.hidden) visible++;
    });
    const empty = history.querySelector('.history-filter-empty');
    if (empty) empty.hidden = visible > 0;
}

async function loadSupervisorApprovalHistory(supervisor, root = document) {
    const body = root.querySelector('#supervisorApprovalHistoryBody');
    if (!body) return;
    body.innerHTML = '<tr><td colspan="6" class="loading-message">Loading history...</td></tr>';
    try {
        const reportsResult = await supabaseClient.from('staff').select('id, name, email').eq('supervisor_id', supervisor.id);
        const reports = reportsResult.data || [];
        const reportIds = reports.map(row => row.id).filter(Boolean);
        const names = new Map(reports.map(row => [String(row.id), row.name || row.email || row.id]));
        const columns = '*, staff:staff_id(name, email)';
        const tasks = [
            supabaseClient.from('appraisals').select(columns).eq('supervisor_id', supervisor.id).in('status', ['pending_staff_final', 'returned', 'supervisor_completed', 'completed', 'approved']).order('updated_at', { ascending: false }),
            supabaseClient.from('leave_requests').select('*, staff:staff_id(name, email)').eq('supervisor_id', supervisor.id).in('status', ['pending_hr', 'approved', 'rejected']).order('updated_at', { ascending: false }),
            reportIds.length ? supabaseClient.from('staff_kpi_progress').select('*').in('staff_id', reportIds).in('status', ['reviewed', 'pending_hr', 'approved', 'returned']).order('updated_at', { ascending: false }) : Promise.resolve({ data: [] }),
            reportIds.length ? supabaseClient.from('appraisals').select(columns).in('staff_id', reportIds).in('status', ['pending_staff_final', 'returned', 'supervisor_completed', 'completed', 'approved']).order('updated_at', { ascending: false }) : Promise.resolve({ data: [] })
        ];
        const results = await Promise.allSettled(tasks);
        const rows = results.map(result => result.status === 'fulfilled' && !result.value.error ? (result.value.data || []) : []);
        const failed = results.some(result => result.status !== 'fulfilled' || result.value.error);
        const appraisals = [...new Map([...rows[0], ...rows[3]].map(row => [String(row.id), row])).values()]
            .filter(row => (Array.isArray(row.supervisor_rating) && row.supervisor_rating.length) || (Array.isArray(row.kpi_supervisor_rating) && row.kpi_supervisor_rating.length));
        const quarters = new Map();
        appraisals.forEach(row => {
            const key = reviewQuarterKey(row);
            if (!quarters.has(key)) quarters.set(key, []);
            quarters.get(key).push(row);
        });
        const items = [
            ...Array.from(quarters, ([quarter, records]) => ({ type: 'Appraisal', name: quarter, details: `${records.length} staff appraisal${records.length === 1 ? '' : 's'}`, date: records.reduce((latest, row) => String(row.updated_at || row.created_at || '') > latest ? String(row.updated_at || row.created_at || '') : latest, ''), status: 'Reviewed', quarter, records })),
            ...rows[1].map(row => ({ type: 'Leave', name: row.staff?.name || row.staff?.email || names.get(String(row.staff_id)) || row.staff_id, details: `${row.leave_type || 'Leave'} ? ${row.start_date ? staffFormatDate(row.start_date) : '-'} to ${row.end_date ? staffFormatDate(row.end_date) : '-'}`, date: row.supervisor_approved_at || row.updated_at || row.created_at, status: row.status })),
            ...rows[2].map(row => ({ type: 'KPI', name: names.get(String(row.staff_id)) || row.staff_id, details: `${row.parameter_name || 'KPI'} ? ${row.period_start ? staffFormatDate(row.period_start) : '-'} to ${row.period_end ? staffFormatDate(row.period_end) : '-'}`, date: row.reviewed_at || row.updated_at, status: row.status }))
        ].sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));
        body.innerHTML = items.length ? items.map(item => `<tr data-history-type="${item.type.toLowerCase()}"><td><span class="approval-type approval-type-${item.type.toLowerCase()}">${item.type}</span></td><td>${reviewEscape(item.name)}</td><td>${reviewEscape(item.details)}</td><td>${item.date ? reviewEscape(staffFormatDate(item.date)) : '-'}</td><td>${reviewEscape(String(item.status).replace(/_/g, ' '))}</td><td>${item.quarter ? `<button type="button" class="btn btn-secondary btn-sm" data-view-quarter="${reviewEscape(item.quarter)}">View staff</button>` : '?'}</td></tr>`).join('') : `<tr><td colspan="6">${failed ? 'Unable to load approval history. Try Refresh.' : 'No approval history yet.'}</td></tr>`;
        if (items.length) body.insertAdjacentHTML('beforeend', '<tr class="history-filter-empty" hidden><td colspan="6">No records for this type yet.</td></tr>');
        filterSupervisorHistory(root);
        body.querySelectorAll('[data-view-quarter]').forEach(button => button.addEventListener('click', () => openSupervisorQuarterModal(supervisor, button.dataset.viewQuarter, quarters.get(button.dataset.viewQuarter) || [])));
    } catch (error) {
        console.error('Supervisor approval history load error:', error);
        body.innerHTML = '<tr><td colspan="6" class="loading-message">Unable to load approval history.</td></tr>';
    }
}

function setupApprovalsTable(root = document) {
    const nav = root.querySelector('.approvals-table-anchor');
    if (!nav || root.querySelector('.unified-approvals-table')) return;
    const groups = { leaveTab: 'leaveApprovalsBody', appraisalTab: 'appraisalApprovalsBody', kpiTab: 'kpiApprovalsBody' };
    if (!root.querySelector('.unified-approvals-table')) {
        const container = document.createElement('div');
        container.className = 'table-container unified-approvals-container';
        container.innerHTML = '<table class="data-table unified-approvals-table"><thead><tr><th>Employee</th><th>Approval type</th><th>Role</th><th>Period / submitted</th><th>Status</th><th>Actions</th></tr></thead></table>';
        const table = container.querySelector('table');
        Object.entries(groups).forEach(([key, id]) => {
            const body = root.querySelector(`#${id}`);
            if (body) table.append(body);
            root.querySelector(`#${key}`)?.remove();
        });
        const empty = document.createElement('tbody');
        empty.className = 'unified-approvals-empty';
        empty.innerHTML = '<tr><td colspan="6">No pending approvals.</td></tr>';
        table.append(empty);
        nav.after(container);
        const tabs = document.createElement('div');
        tabs.className = 'approvals-review-tabs';
        tabs.setAttribute('role', 'tablist');
        tabs.setAttribute('aria-label', 'Approval views');
        tabs.innerHTML = '<button type="button" class="active" role="tab" aria-selected="true" data-approval-view="pending">Pending approval</button><button type="button" role="tab" aria-selected="false" data-approval-view="history">History</button>';
        container.before(tabs);
        const history = document.createElement('section');
        history.className = 'supervisor-appraisal-history';
        history.innerHTML = '<h2>Approval history</h2><p>Previously reviewed leave, appraisal, and KPI entries.</p><div class="approval-history-tabs" role="tablist" aria-label="History type"><button type="button" class="active" role="tab" aria-selected="true" data-history-tab="appraisal">Appraisal <span class="history-tab-count">0</span></button><button type="button" role="tab" aria-selected="false" data-history-tab="leave">Leave <span class="history-tab-count">0</span></button><button type="button" role="tab" aria-selected="false" data-history-tab="kpi">KPI <span class="history-tab-count">0</span></button></div><div class="table-container"><table class="data-table"><thead><tr><th>Type</th><th>Quarter / employee</th><th>Details</th><th>Reviewed</th><th>Status</th><th>Record</th></tr></thead><tbody id="supervisorApprovalHistoryBody"><tr><td colspan="6">Loading history...</td></tr></tbody></table></div>';
        container.after(history);
        history.dataset.historyType = 'appraisal';
        history.querySelectorAll('[data-history-tab]').forEach(button => button.addEventListener('click', () => {
            history.dataset.historyType = button.dataset.historyTab;
            if (root.id === 'supervisorApprovalsModal') {
                try { sessionStorage.setItem(`staff-approvals-history-type:${location.pathname}`, history.dataset.historyType); } catch {}
            }
            filterSupervisorHistory(root);
        }));
        history.hidden = true;
        tabs.querySelectorAll('[data-approval-view]').forEach(button => button.addEventListener('click', () => {
            const showHistory = button.dataset.approvalView === 'history';
            if (root.id === 'supervisorApprovalsModal') {
                try { sessionStorage.setItem(`staff-approvals-view:${location.pathname}`, button.dataset.approvalView); } catch {}
            }
            container.hidden = showHistory;
            history.hidden = !showHistory;
            tabs.querySelectorAll('[data-approval-view]').forEach(tab => {
                const selected = tab === button;
                tab.classList.toggle('active', selected);
                tab.setAttribute('aria-selected', String(selected));
            });
        }));
        if (root.id === 'supervisorApprovalsModal') {
            try {
                const historyType = sessionStorage.getItem(`staff-approvals-history-type:${location.pathname}`);
                history.querySelector(`[data-history-tab="${historyType}"]`)?.click();
                const view = sessionStorage.getItem(`staff-approvals-view:${location.pathname}`);
                tabs.querySelector(`[data-approval-view="${view}"]`)?.click();
            } catch {}
        }
    }
    nav.remove();
    const table = root.querySelector('.unified-approvals-table');
    const updateEmptyState = () => {
        let visible = 0;
        Object.values(groups).forEach(id => {
            const body = root.querySelector(`#${id}`);
            if (!body) return;
            const hasRows = Array.from(body.rows).some(row => row.cells.length > 1);
            const message = body.querySelector('.loading-message')?.textContent || '';
            body.hidden = !hasRows && !/loading|failed/i.test(message);
            if (!body.hidden) visible++;
        });
        table.querySelector('.unified-approvals-empty').hidden = visible > 0;
    };
    table.__approvalRowsObserver = new MutationObserver(updateEmptyState);
    Object.values(groups).forEach(id => {
        const body = root.querySelector(`#${id}`);
        if (body) table.__approvalRowsObserver.observe(body, { childList: true, subtree: true, characterData: true });
    });
    updateEmptyState();
}

function setupKpiProgressReviewModal() {
    const modal = document.getElementById('kpiProgressReviewModal');
    if (!modal || modal.dataset.kpiReviewModalBound === 'true') return;
    modal.dataset.kpiReviewModalBound = 'true';
    modal.querySelectorAll('[data-close="kpiProgressReviewModal"]').forEach(button => {
        button.addEventListener('click', closeKpiProgressReviewModal);
    });
    modal.addEventListener('click', (event) => {
        if (event.target === modal) closeKpiProgressReviewModal();
    });
}

async function initSupervisorApprovals(options = {}) {
    const root = options.root || document;
    const redirectIfDenied = options.redirectIfDenied !== false;
    try {
        const staff = options.staff || await staffBootstrap();
        if (!staff) throw new Error('Staff profile is unavailable. Please sign in again.');

        if (Number(String(staff.level ?? 1).match(/\d+/)?.[0] || 1) <= 1) {
            staffToast('You do not have approvals access.', 'error');
            if (redirectIfDenied) window.location.href = 'staff-dashboard.html';
            return;
        }

        setupApprovalsTable(root);
        setupKpiProgressReviewModal();

        async function refresh() {
            const loadSection = async (selector, load) => {
                let timer;
                try {
                    await Promise.race([
                        Promise.resolve().then(load),
                        new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('Request took too long. Use Refresh to try again.')), 20000); })
                    ]);
                } catch (error) {
                    console.error('Approval section load error:', error);
                    const body = root.querySelector(selector);
                    if (body) body.innerHTML = `<tr><td colspan="6" role="alert">${escapeHtml(error.message || 'Unable to load records. Use Refresh to try again.')}</td></tr>`;
                } finally { clearTimeout(timer); }
            };
            await Promise.all([
                loadSection('#leaveApprovalsBody', () => loadLeaveApprovals(staff)),
                loadSection('#appraisalApprovalsBody', () => loadAppraisalApprovals(staff)),
                loadSection('#kpiApprovalsBody', () => loadKpiApprovals(staff)),
                loadSection('#supervisorApprovalHistoryBody', () => loadSupervisorApprovalHistory(staff, root))
            ]);
        }

        const refreshBtn = root.querySelector('#refreshBtn');
        if (refreshBtn && refreshBtn.dataset.approvalsRefreshBound !== 'true') {
            refreshBtn.dataset.approvalsRefreshBound = 'true';
            refreshBtn.addEventListener('click', refresh);
        }

        const reviewForm = document.getElementById('supervisorReviewForm');
        if (reviewForm && reviewForm.dataset.approvalsSubmitBound !== 'true') {
            reviewForm.dataset.approvalsSubmitBound = 'true';
            reviewForm.addEventListener('submit', async (e) => {
                e.preventDefault();
                await submitSupervisorReview(staff);
                await loadAppraisalApprovals(staff);
                await loadSupervisorApprovalHistory(staff, root);
            });
        }

        const returnReviewBtn = document.getElementById('returnSupervisorReviewBtn');
        if (returnReviewBtn && returnReviewBtn.dataset.approvalsReturnBound !== 'true') {
            returnReviewBtn.dataset.approvalsReturnBound = 'true';
            returnReviewBtn.addEventListener('click', async () => {
                await returnSupervisorReviewToStaff(staff);
                await loadAppraisalApprovals(staff);
                await loadSupervisorApprovalHistory(staff, root);
            });
        }

        await refresh();
        return staff;
    } catch (err) {
        console.error('Approvals init error:', err);
        staffShowError(err.message || 'Failed to load approvals page.');
        throw err;
    }
}

window.HRHubSupervisorApprovals = {
    init: initSupervisorApprovals,
    async viewOwnAppraisal(appraisalId) {
        const staff = await staffBootstrap();
        if (!staff?.id) throw new Error('Staff profile not found.');
        await openReviewModal(staff, appraisalId, true, true);
        const { data: appraisal, error } = await supabaseClient
            .from('appraisals')
            .select('id, status, staff_final_comments')
            .eq('id', appraisalId)
            .eq('staff_id', staff.id)
            .maybeSingle();
        if (error) throw error;
        if (appraisal?.status === 'pending_staff_final') renderOwnFinalCommentsForm(staff, appraisal);
    }
};

function renderOwnFinalCommentsForm(staff, appraisal) {
    const layout = document.getElementById('supervisorReviewLayout');
    if (!layout) return;
    layout.parentElement.querySelector('#staffFinalCommentsPanel')?.remove();
    const panel = document.createElement('form');
    panel.id = 'staffFinalCommentsPanel';
    panel.style.cssText = 'margin:16px 0;padding:16px 18px;border:1px solid #d9e4dd;border-radius:12px;background:#fff;';
    panel.innerHTML = `
        <h3 style="margin:0 0 6px;">Final Comments</h3>
        <p class="muted" style="margin:0 0 12px;">Your supervisor has submitted their review. Add your final comments and submit to send the appraisal to HR.</p>
        <div class="form-group">
            <label for="staffFinalComments">Final comments</label>
            <textarea id="staffFinalComments" class="form-control" rows="4" placeholder="Optional">${reviewEscape(appraisal.staff_final_comments || '')}</textarea>
        </div>
        <div style="display:flex;justify-content:flex-end;">
            <button type="submit" class="btn btn-primary" id="submitStaffFinalBtn">Submit Final Comments</button>
        </div>`;
    layout.insertAdjacentElement('afterend', panel);

    panel.addEventListener('submit', async event => {
        event.preventDefault();
        const btn = panel.querySelector('#submitStaffFinalBtn');
        btn.disabled = true;
        btn.textContent = 'Submitting...';
        uiModalSpinner?.show('reviewModal', 'Submitting final comments...');
        try {
            const update = {
                staff_final_comments: panel.querySelector('#staffFinalComments').value.trim() || null,
                status: 'supervisor_completed',
                updated_at: new Date().toISOString()
            };
            const { data, error } = await supabaseClient
                .from('appraisals')
                .update(update)
                .eq('id', appraisal.id)
                .eq('staff_id', staff.id)
                .select('id, status')
                .single();
            if (error) throw error;
            if (data?.status !== update.status) throw new Error('The appraisal was not saved. Refresh the page and try again.');

            const hrRecipients = await window.HRNotify?.resolveRecipientsByOrgRole({
                supabaseClient,
                organizationId: staff.organization_id,
                role: 'hr'
            }) || [];
            await window.HRNotify?.sendBulk({
                supabaseClient,
                recipients: hrRecipients,
                organizationId: staff.organization_id,
                recipientRole: 'hr',
                templateKey: 'appraisal_sent_to_hr',
                payload: { staff_name: staff.name || staff.email || 'A staff member' },
                sendEmail: true
            });

            const reviewModal = document.getElementById('reviewModal');
            if (reviewModal) {
                reviewModal.style.display = 'none';
                reviewModal.classList.remove('is-open');
            }
            staffToast('Final comments submitted. Sent to HR for final approval.', 'success');
        } catch (err) {
            console.error('Staff final comments submit error:', err);
            staffToast(`Failed to submit: ${err.message || err}`, 'error');
            btn.disabled = false;
            btn.textContent = 'Submit Final Comments';
        } finally {
            uiModalSpinner?.hide('reviewModal');
        }
    });
}

document.addEventListener('DOMContentLoaded', async () => {
    if (window.__deferSupervisorApprovalsInit) return;
    await initSupervisorApprovals();
});



