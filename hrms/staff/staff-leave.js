// staff-leave.js

let currentLeaveRows = [];
const leaveBalanceCache = new Map();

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
        const day = cur.getDay(); // 0 Sun ... 6 Sat
        if (day !== 0 && day !== 6) count += 1;
        cur.setDate(cur.getDate() + 1);
    }

    return count > 0 ? String(count) : '';
}

function openModal(id) {
    const modal = document.getElementById(id);
    if (modal) {
        modal.style.display = 'block';
        modal.classList.add('is-open');
    }
}

function formatStatus(status) {
    const normalized = (status || '').toLowerCase();
    if (normalized === 'pending_supervisor') return `<span class="status pending">Pending Supervisor</span>`;
    if (normalized === 'pending_hr') return `<span class="status pending">Pending HR</span>`;
    const cls = normalized || 'pending';
    return `<span class="status ${cls}">${status || 'pending'}</span>`;
}

function leaveTypeDisplay(type) {
    const label = String(type || 'Annual');
    const icons = { annual: '&#127958;', casual: '&#129658;', sick: '&#129658;', compassionate: '&#129309;', examination: '&#128218;', exam: '&#128218;', maternity: '&#129328;', paternity: '&#128104;' };
    const escaped = label.replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
    const icon = icons[label.trim().toLowerCase().replace(/\s+leave$/, '')] || '&#128197;';
    return `<span aria-hidden="true">${icon}</span> ${escaped}`;
}

function normalizeLeaveType(type) {
    const t = String(type || '').trim().toLowerCase();
    if (t === 'annual') return 'Annual';
    if (t === 'casual') return 'Casual';
    if (t === 'compassionate') return 'Compassionate';
    if (t === 'examination' || t === 'exam') return 'Examination';
    if (t === 'maternity') return 'Maternity';
    if (t === 'paternity') return 'Paternity';
    return null;
}

function getEffectiveLeaveEntitlements(rows, staff) {
    const payrollLevelId = staff?.payroll_level_id == null ? '' : String(staff.payroll_level_id);
    const byYearType = new Map();

    (rows || []).forEach((row) => {
        const type = normalizeLeaveType(row.leave_type);
        if (!type) return;

        const key = `${row.year}:${type}`;
        const rowLevelId = row.payroll_level_id == null ? '' : String(row.payroll_level_id);
        const isLevelMatch = payrollLevelId && rowLevelId === payrollLevelId;
        const isDefault = !rowLevelId;
        if (!isLevelMatch && !isDefault) return;

        const existing = byYearType.get(key);
        if (!existing || (isLevelMatch && !existing.__levelMatch)) {
            byYearType.set(key, { ...row, __levelMatch: Boolean(isLevelMatch) });
        }
    });

    return Array.from(byYearType.values());
}

function csvEscape(value) {
    const text = String(value ?? '');
    return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

function downloadCsvFile(filename, rows) {
    const csv = rows.map(row => row.map(csvEscape).join(',')).join('\r\n');
    const blob = new Blob([`\uFEFF${csv}`], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
}

function exportLeaveHistory(staff) {
    if (!currentLeaveRows.length) {
        staffToast('No leave history to export yet.', 'info');
        return;
    }

    const formatDate = typeof staffFormatDate === 'function'
        ? staffFormatDate
        : (value) => value || '';

    const rows = [
        ['Name', 'Duration', 'Start Date', 'End Date', 'Type', 'Reason', 'Status']
    ];

    currentLeaveRows.forEach((leave) => {
        rows.push([
            staff?.name || staff?.email || 'Staff User',
            calcLeaveDays(leave.start_date, leave.end_date) || '',
            leave.start_date ? formatDate(leave.start_date) : '',
            leave.end_date ? formatDate(leave.end_date) : '',
            leave.leave_type || 'Annual',
            leave.reason || '',
            String(leave.status || 'pending').replace(/_/g, ' ')
        ]);
    });

    const stamp = new Date().toISOString().slice(0, 10);
    downloadCsvFile(`Leave-History-${stamp}.csv`, rows);
    staffToast('Leave history exported.', 'success');
}

function getStaffGender(staff) {
    return HRLeaveDates.gender(staff);
}

function computeCarryoverCutoffDate(year, carryoverUntilMonth) {
    // carryoverUntilMonth is 1-12; use the last day of that month (e.g. March 31).
    const monthIndex = Math.max(1, Math.min(12, Number(carryoverUntilMonth || 3))) - 1;
    return new Date(year, monthIndex + 1, 0, 23, 59, 59, 999);
}

async function getAvailableLeaveForType(staff, leaveType) {
    const normalizedType = normalizeLeaveType(leaveType);
    if (!normalizedType) return null;

    const currentYear = new Date().getFullYear();
    const prevYear = currentYear - 1;

    let entitlementResult = await supabaseClient
        .from('leave_entitlements')
        .select('year, leave_type, total_days, carryover_until_month, payroll_level_id')
        .eq('organization_id', staff.organization_id)
        .in('year', [prevYear, currentYear]);

    if (entitlementResult.error && (/payroll_level_id/i.test(entitlementResult.error.message || '') || entitlementResult.error.code === '42703')) {
        entitlementResult = await supabaseClient
            .from('leave_entitlements')
            .select('year, leave_type, total_days, carryover_until_month')
            .eq('organization_id', staff.organization_id)
            .in('year', [prevYear, currentYear]);
    }

    const { data: entData, error: entError } = entitlementResult;

    // If entitlements table is missing/unconfigured, skip strict blocking.
    if (entError) {
        if (entError.code !== 'PGRST205') {
            console.error('Leave entitlement validation error:', entError);
        }
        return null;
    }

    const entitlements = getEffectiveLeaveEntitlements(entData || [], staff);
    const carryoverUntilMonth = entitlements.find(r => r.year === currentYear)?.carryover_until_month
        ?? entitlements.find(r => r.year === prevYear)?.carryover_until_month
        ?? 3;
    const cutoff = computeCarryoverCutoffDate(currentYear, carryoverUntilMonth);
    const carryoverActive = new Date() <= cutoff;

    const byYearType = new Map(entitlements.map(r => {
        const type = normalizeLeaveType(r.leave_type);
        return [`${r.year}:${type}`, Number(r.total_days || 0)];
    }));

    let leaveResult = await supabaseClient
        .from('leave_requests')
        .select('leave_type, start_date, end_date, status')
        .eq('staff_id', staff.id)
        .eq('status', 'approved')
        .gte('start_date', `${prevYear}-01-01`)
        .lt('start_date', `${currentYear + 1}-01-01`);

    // Backward-compatible fallback for old schema without leave_type.
    if (leaveResult.error && (/leave_type/i.test(leaveResult.error.message || '') || leaveResult.error.code === '42703')) {
        leaveResult = await supabaseClient
            .from('leave_requests')
            .select('start_date, end_date, status')
            .eq('staff_id', staff.id)
            .eq('status', 'approved')
            .gte('start_date', `${prevYear}-01-01`)
            .lt('start_date', `${currentYear + 1}-01-01`);
    }

    if (leaveResult.error) {
        console.error('Leave validation requests load error:', leaveResult.error);
        return null;
    }

    const takenByYearType = new Map();
    (leaveResult.data || []).forEach(l => {
        const type = normalizeLeaveType(l.leave_type) || 'Annual';
        const start = l.start_date ? new Date(l.start_date) : null;
        if (!start || Number.isNaN(start.getTime())) return;
        const year = start.getFullYear();
        const days = Number(calcLeaveDays(l.start_date, l.end_date) || 0);
        const key = `${year}:${type}`;
        takenByYearType.set(key, (takenByYearType.get(key) || 0) + Math.max(days, 0));
    });

    const currentTotal = byYearType.get(`${currentYear}:${normalizedType}`) || 0;
    const prevTotal = byYearType.get(`${prevYear}:${normalizedType}`) || 0;
    const prevTaken = takenByYearType.get(`${prevYear}:${normalizedType}`) || 0;
    const currentTaken = takenByYearType.get(`${currentYear}:${normalizedType}`) || 0;

    const prevUnused = Math.max(prevTotal - prevTaken, 0);
    const totalForYear = currentTotal + (carryoverActive ? prevUnused : 0);
    return Math.max(totalForYear - currentTaken, 0);
}

async function loadLeaveSummary(staff) {
    const tbody = document.getElementById('leaveSummary');
    if (!tbody) return;

    tbody.innerHTML = '<tr><td colspan="4" class="loading-message">Loading...</td></tr>';

    const currentYear = new Date().getFullYear();
    const prevYear = currentYear - 1;

    const gender = getStaffGender(staff);
    const allTypes = ['Annual', 'Casual', 'Compassionate', 'Examination', 'Maternity', 'Paternity'];
    const visibleTypes = allTypes.filter(t => {
        if (!gender) return true;
        if (gender === 'male' && t === 'Maternity') return false;
        if (gender === 'female' && t === 'Paternity') return false;
        return true;
    });

    // Load entitlements for current + previous year (if the table exists)
    let entitlements = [];
    let entitlementResult = await supabaseClient
        .from('leave_entitlements')
        .select('year, leave_type, total_days, carryover_until_month, payroll_level_id')
        .eq('organization_id', staff.organization_id)
        .in('year', [prevYear, currentYear]);

    if (entitlementResult.error && (/payroll_level_id/i.test(entitlementResult.error.message || '') || entitlementResult.error.code === '42703')) {
        entitlementResult = await supabaseClient
            .from('leave_entitlements')
            .select('year, leave_type, total_days, carryover_until_month')
            .eq('organization_id', staff.organization_id)
            .in('year', [prevYear, currentYear]);
    }

    const { data: entData, error: entError } = entitlementResult;

    if (entError) {
        if (entError.code !== 'PGRST205') {
            console.error('Entitlements load error:', entError);
        }
        entitlements = [];
    } else {
        entitlements = getEffectiveLeaveEntitlements(entData || [], staff);
    }

    const carryoverUntilMonth = entitlements.find(r => r.year === currentYear)?.carryover_until_month
        ?? entitlements.find(r => r.year === prevYear)?.carryover_until_month
        ?? 3;

    const cutoff = computeCarryoverCutoffDate(currentYear, carryoverUntilMonth);
    const carryoverActive = new Date() <= cutoff;

    const entitlementByYearType = new Map(entitlements.map(r => {
        const type = normalizeLeaveType(r.leave_type);
        return [`${r.year}:${type}`, Number(r.total_days || 0)];
    }));

    // If entitlements table is missing/unconfigured, show zeros instead of throwing.
    // (HR can enable it by creating the table + setting values.)

    // Load approved leaves across both years and group by type/year
    const fromDate = `${prevYear}-01-01`;
    const toDateExclusive = `${currentYear + 1}-01-01`;

    let leaveResult = await supabaseClient
        .from('leave_requests')
        .select('leave_type, start_date, end_date, status')
        .eq('staff_id', staff.id)
        .eq('status', 'approved')
        .gte('start_date', fromDate)
        .lt('start_date', toDateExclusive);

    // Fallback for older schema: no `leave_type` column.
    if (leaveResult.error && (/leave_type/i.test(leaveResult.error.message || '') || leaveResult.error.code === '42703')) {
        leaveResult = await supabaseClient
            .from('leave_requests')
            .select('start_date, end_date, status')
            .eq('staff_id', staff.id)
            .eq('status', 'approved')
            .gte('start_date', fromDate)
            .lt('start_date', toDateExclusive);
    }

    const { data: leaves, error: leaveError } = leaveResult;

    if (leaveError) {
        console.error('Leave summary load error:', leaveError);
        tbody.innerHTML = '<tr><td colspan="4" class="loading-message" style="color:#e74c3c;">Error loading summary</td></tr>';
        return;
    }

    const takenByYearType = new Map();
    (leaves || []).forEach(l => {
        const type = normalizeLeaveType(l.leave_type) || 'Annual';
        const start = new Date(l.start_date);
        const end = new Date(l.end_date);
        const days = Math.ceil((end - start) / (1000 * 60 * 60 * 24)) + 1;
        const y = start.getFullYear();
        const key = `${y}:${type}`;
        takenByYearType.set(key, (takenByYearType.get(key) || 0) + (days > 0 ? days : 0));
    });

    function updateLeaveCard(type, left) {
        const map = {
            Annual: 'annualLeaveCard',
            Casual: 'casualLeaveCard',
            Maternity: 'maternityLeaveCard',
            Paternity: 'maternityLeaveCard',
            Compassionate: 'compassionateLeaveCard'
            ,Examination: 'examinationLeaveCard'
        };
        const el = document.getElementById(map[type]);
        if (el) el.textContent = String(left);
    }

    const rowsHtml = visibleTypes.map(type => {
        const currentTotal = entitlementByYearType.get(`${currentYear}:${type}`) || 0;
        const prevTotal = entitlementByYearType.get(`${prevYear}:${type}`) || 0;
        const prevTaken = takenByYearType.get(`${prevYear}:${type}`) || 0;
        const currentTaken = takenByYearType.get(`${currentYear}:${type}`) || 0;

        const prevUnused = Math.max(prevTotal - prevTaken, 0);
        const totalForYear = currentTotal + (carryoverActive ? prevUnused : 0);
        const left = Math.max(totalForYear - currentTaken, 0);
        updateLeaveCard(type, left);
        leaveBalanceCache.set(type, left);

        return `
            <tr>
                <td><strong>${leaveTypeDisplay(type)}</strong></td>
                <td>${totalForYear}</td>
                <td>${currentTaken}</td>
                <td>${left}</td>
            </tr>
        `;
    }).join('');

    tbody.innerHTML = rowsHtml || '<tr><td colspan="4" class="loading-message">No leave types available</td></tr>';
}

async function loadLeaveStats(staff) {
    const bal = document.getElementById('leaveBalance');
    if (bal) bal.textContent = staff.leave_balance ?? 0;

    const { data: leaves, error } = await supabaseClient
        .from('leave_requests')
        .select('status')
        .eq('staff_id', staff.id);

    if (error) {
        console.error('Error loading leave stats:', error);
        return;
    }

    const pending = (leaves || []).filter(l => String(l.status || '').startsWith('pending')).length;
    const approved = (leaves || []).filter(l => l.status === 'approved').length;
    const rejected = (leaves || []).filter(l => l.status === 'rejected').length;

    document.getElementById('pendingCount').textContent = pending;
    document.getElementById('approvedCount').textContent = approved;
    document.getElementById('rejectedCount').textContent = rejected;
}

async function loadLeaves(staff) {
    const tbody = document.getElementById('leaveList');
    tbody.innerHTML = '<tr><td colspan="7" class="loading-message">Loading...</td></tr>';

    let result = await supabaseClient
        .from('leave_requests')
        .select('*, approver:approved_by(name)')
        .eq('staff_id', staff.id)
        .order('created_at', { ascending: false });

    // Fallback for schema differences (e.g. if `approved_by` relation is not present)
    if (result.error && /approved_by|column/i.test(result.error.message || '')) {
        result = await supabaseClient
            .from('leave_requests')
            .select('*')
            .eq('staff_id', staff.id)
            .order('created_at', { ascending: false });
    }

    const { data: leaves, error } = result;
    if (error) {
        console.error('Error loading leaves:', error);
        currentLeaveRows = [];
        tbody.innerHTML = '<tr><td colspan="7" class="loading-message" style="color:#e74c3c;">Error loading leave requests</td></tr>';
        return;
    }

    if (!leaves || leaves.length === 0) {
        currentLeaveRows = [];
        tbody.innerHTML = '<tr><td colspan="7" class="loading-message">No leave requests yet</td></tr>';
        return;
    }

    currentLeaveRows = leaves;

    tbody.innerHTML = leaves.map(l => {
        const days = calcLeaveDays(l.start_date, l.end_date) || '-';
        const approverName = l.approver?.name || '—';
        const canCancel = String(l.status || '') === 'pending_supervisor';
        return `
            <tr>
                <td>${leaveTypeDisplay(l.leave_type)}</td>
                <td>${l.start_date ? staffFormatDate(l.start_date) : '—'}</td>
                <td>${l.end_date ? staffFormatDate(l.end_date) : '—'}</td>
                <td>${days}</td>
                <td>${l.reason || ''}</td>
                <td>${formatStatus(l.status)}</td>
                <td>${approverName}</td>
                <td>
                    ${canCancel ? `<button class="action-btn" data-cancel="${l.id}" title="Cancel">🗑️</button>` : '<span class="muted">—</span>'}
                </td>
            </tr>
        `;
    }).join('');

    tbody.innerHTML = leaves.map(l => {
        const days = calcLeaveDays(l.start_date, l.end_date) || '-';
        const canCancel = String(l.status || '') === 'pending_supervisor';
        const statusText = String(l.status || 'pending').replace(/_/g, ' ');
        return `
            <tr>
                <td>${staffDisplayName(staff, window.firebaseAuth?.currentUser)}</td>
                <td>${days}</td>
                <td>${l.start_date ? staffFormatDate(l.start_date) : '-'}</td>
                <td>${l.end_date ? staffFormatDate(l.end_date) : '-'}</td>
                <td>${leaveTypeDisplay(l.leave_type)}</td>
                <td>${l.reason || ''}</td>
                <td>
                    ${canCancel ? `<button class="action-btn" data-cancel="${l.id}" title="Cancel">Cancel</button>` : `<button class="action-btn" type="button" title="${statusText}">Actions &#128065;</button>`}
                </td>
            </tr>
        `;
    }).join('');

    tbody.querySelectorAll('button[data-cancel]').forEach(btn => {
        btn.addEventListener('click', async () => {
            const id = btn.dataset.cancel;
            const confirmed = await AppDialog.confirm('Cancel this leave request?', {
                title: 'Cancel Leave',
                okText: 'Cancel Request',
                tone: 'danger'
            });
            if (!confirmed) return;

            // Prefer deleting pending requests; if not allowed by RLS, show a helpful error.
            const { error: delError } = await supabaseClient
                .from('leave_requests')
                .delete()
                .eq('id', id)
                .eq('staff_id', staff.id)
                .eq('status', 'pending_supervisor');

            if (delError) {
                console.error('Cancel leave error:', delError);
                staffShowError('Could not cancel this request. If it is already under review, contact HR.');
                return;
            }

            await loadLeaveStats(staff);
            await loadLeaves(staff);
            await loadLeaveSummary(staff);
        });
    });
}

async function loadOrganizationUsersForRelief(staff) {
    try {
        let { data, error } = await supabaseClient
            .from('staff')
            .select('id, name, email')
            .eq('organization_id', staff.organization_id)
            .order('name', { ascending: true });

        if (error && /name/i.test(error.message || '')) {
            ({ data, error } = await supabaseClient
                .from('staff')
                .select('id, email')
                .eq('organization_id', staff.organization_id)
                .order('email', { ascending: true }));
        }

        if (error) throw error;

        // "All registered users" in the org (exclude self)
        return (data || []).filter(u => u.id !== staff.id);
    } catch (err) {
        console.error('Relieving officer load error:', err);
        staffToast('Could not load staff list for relieving officer. Check your connection and try again.', 'error');
        return [];
    }
}

function populateRelievingOfficerSelect(users) {
    const select = document.getElementById('relievingOfficer');
    if (!select) return;
    select.innerHTML = '<option value="">Select relieving officer...</option>' + (users || [])
        .map(u => `<option value="${u.id}">${u.name || u.email || u.id}</option>`)
        .join('');
    if (!users || !users.length) {
        select.innerHTML = '<option value="">No other staff found</option>';
    }
}

document.addEventListener('DOMContentLoaded', async () => {
    let staff;
    try {
        staff = await staffBootstrap();
        if (!staff) return;

        const orgUsers = await loadOrganizationUsersForRelief(staff);
        populateRelievingOfficerSelect(orgUsers);
        const userNameById = new Map((orgUsers || []).map(u => [u.id, u.name || u.email || u.id]));

        await loadLeaveStats(staff);
        await loadLeaves(staff);
        await loadLeaveSummary(staff);

        let availableLeave = null;
        let balanceRequest = 0;
        async function refreshLeaveBalance() {
            const request = ++balanceRequest;
            const type = document.getElementById('leaveType').value;
            availableLeave = leaveBalanceCache.get(type) ?? null;
            updateDays();
            try {
                const balance = await getAvailableLeaveForType(staff, type);
                if (request !== balanceRequest) return;
                if (Number.isFinite(balance)) {
                    availableLeave = balance;
                    leaveBalanceCache.set(type, balance);
                }
                updateDays();
            } catch (error) {
                console.warn('Unable to refresh leave balance:', error);
            }
        }
        function openLeaveRequestForm(type = 'Annual') {
            if (!HRLeaveDates.eligible(staff, type)) return;
            document.getElementById('leaveForm')?.reset();
            document.getElementById('leaveDays').value = '';
            populateRelievingOfficerSelect(orgUsers);
            const leaveType = document.getElementById('leaveType');
            if (leaveType) leaveType.value = type;
            refreshLeaveBalance();
            openModal('leaveModal');
        }

        document.getElementById('newLeaveBtn')?.addEventListener('click', () => {
            openLeaveRequestForm('Annual');
        });

        document.querySelectorAll('.leave-apply-btn').forEach((btn) => {
            btn.addEventListener('click', () => {
                openLeaveRequestForm(btn.dataset.leaveType || 'Annual');
            });
        });

        document.querySelector('.export-btn')?.addEventListener('click', () => {
            exportLeaveHistory(staff);
        });

        const parentalCard = document.getElementById('maternityLeaveCard')?.closest('.leave-balance-card');
        if (parentalCard && HRLeaveDates.gender(staff) === 'male') {
            parentalCard.querySelector('strong').textContent = 'Paternity Leave';
            parentalCard.querySelector('[data-leave-type]').dataset.leaveType = 'Paternity';
        }

        // Enforce maternity/paternity based on gender (if available)
        const gender = getStaffGender(staff);
        const leaveTypeSelect = document.getElementById('leaveType');
        if (leaveTypeSelect && gender) {
            Array.from(leaveTypeSelect.options).forEach(opt => {
                opt.hidden = opt.disabled = !HRLeaveDates.eligible(staff, opt.value);
            });
        }

        const startInput = document.getElementById('startDate');
        const endInput = document.getElementById('endDate');
        const daysOutput = document.getElementById('leaveDays');

        function updateDays() {
            const dates = HRLeaveDates.calculate(startInput.value, daysOutput.value);
            endInput.value = dates?.end || '';
            document.getElementById('resumptionDate').value = dates?.resumption || '';
            const message = HRLeaveDates.balanceMessage(daysOutput.value, availableLeave, leaveTypeSelect.value);
            document.getElementById('leaveBalanceMessage').textContent = message;
            daysOutput.setCustomValidity(message);
            daysOutput.setAttribute('aria-invalid', String(Boolean(message)));
        }

        startInput?.addEventListener('change', updateDays);
        daysOutput?.addEventListener('input', updateDays);
        leaveTypeSelect?.addEventListener('change', refreshLeaveBalance);

        document.getElementById('leaveForm')?.addEventListener('submit', async (e) => {
            e.preventDefault();

            updateDays();
            const leaveType = document.getElementById('leaveType').value;
            const startDate = document.getElementById('startDate').value;
            const endDate = document.getElementById('endDate').value;
            const reason = (document.getElementById('reason')?.value || '').trim();
            if (!reason) { alert('Please enter your reason for leave.'); return; }
            const relievingOfficerId = document.getElementById('relievingOfficer').value;
            const days = Number(document.getElementById('leaveDays').value);

            if (!HRLeaveDates.calculate(startDate, days)) {
                staffShowError('Please enter a valid start date and number of days.');
                return;
            }

            if (!relievingOfficerId) {
                staffShowError('Please select a relieving officer.');
                return;
            }

            if (!HRLeaveDates.eligible(staff, leaveType)) { staffShowError('This leave type is not eligible for your gender.'); return; }
            const availableBalance = await getAvailableLeaveForType(staff, leaveType);
            if (Number.isFinite(availableBalance) && days > availableBalance) {
                staffShowError(`Requested ${days} working day(s) exceeds your ${leaveType} balance of ${availableBalance} day(s).`);
                return;
            }

            const btn = document.getElementById('submitLeaveBtn');
            btn.disabled = true;
            btn.textContent = 'Submitting...';
            uiModalSpinner?.show('leaveModal', 'Submitting...');

            try {
                if (!staff.supervisor_id) {
                    throw new Error('No supervisor is assigned to your account. Please contact HR to assign a supervisor before submitting leave.');
                }

                const leaveData = {
                    staff_id: staff.id,
                    leave_type: leaveType,
                    start_date: startDate,
                    end_date: endDate,
                    resumption_date: document.getElementById('resumptionDate').value,
                    reason: reason || null,
                    relieving_officer_id: relievingOfficerId,
                    supervisor_id: staff.supervisor_id,
                    status: 'pending_supervisor',
                    created_at: new Date().toISOString()
                };

                let { error } = await supabaseClient
                    .from('leave_requests')
                    .insert([leaveData]);

                // Backward-compatible retry: if the DB doesn't have `leave_type`, insert without it.
                if (error && (/leave_type/i.test(error.message || '') || error.code === '42703')) {
                    const { leave_type, ...legacyLeaveData } = leaveData;
                    ({ error } = await supabaseClient.from('leave_requests').insert([legacyLeaveData]));
                }

                // If the DB doesn't have `relieving_officer_id`, require schema update.
                if (error && (/relieving_officer_id/i.test(error.message || '') || error.code === '42703')) {
                    throw new Error('The relieving officer could not be saved. Please contact HR.');
                }

                // If the DB doesn't have `supervisor_id` / two-stage workflow columns.
                if (error && (/supervisor_id/i.test(error.message || '') || error.code === '42703')) {
                    throw new Error('The supervisor could not be saved. Please contact HR.');
                }

                // If schema uses timestamps for start/end, retry with ISO strings.
                if (error && /invalid input syntax for type timestamp/i.test(error.message || '')) {
                    leaveData.start_date = new Date(startDate).toISOString();
                    leaveData.end_date = new Date(endDate).toISOString();
                    ({ error } = await supabaseClient.from('leave_requests').insert([leaveData]));
                }

                if (error) throw error;

                let supervisorEmail = null;
                if (staff.supervisor_id) {
                    const { data: supervisorRow } = await supabaseClient
                        .from('staff')
                        .select('email')
                        .eq('id', staff.supervisor_id)
                        .maybeSingle();
                    supervisorEmail = supervisorRow?.email || null;
                }

                let relievingOfficerEmail = null;
                if (relievingOfficerId) {
                    const { data: relievingOfficerRow } = await supabaseClient
                        .from('staff')
                        .select('email')
                        .eq('id', relievingOfficerId)
                        .maybeSingle();
                    relievingOfficerEmail = relievingOfficerRow?.email || null;
                }

                await window.HRNotify?.send({
                    supabaseClient,
                    organizationId: staff.organization_id,
                    recipientEmail: supervisorEmail,
                    recipientRole: 'staff',
                    templateKey: 'leave_submitted_to_supervisor',
                    payload: {
                        staff_name: staff.name || staff.email || 'A staff member',
                        leave_type: leaveType
                    }
                });

                await window.HRNotify?.send({
                    supabaseClient,
                    organizationId: staff.organization_id,
                    recipientEmail: relievingOfficerEmail,
                    recipientRole: 'staff',
                    templateKey: 'leave_relieving_officer_notice',
                    payload: {
                        staff_name: staff.name || staff.email || 'A staff member',
                        leave_type: leaveType,
                        start_date: startDate,
                        end_date: endDate
                    }
                });

                const leaveModal = document.getElementById('leaveModal');
                if (leaveModal) {
                    leaveModal.style.display = 'none';
                    leaveModal.classList.remove('is-open');
                }
                await loadLeaveStats(staff);
                await loadLeaves(staff);
                await loadLeaveSummary(staff);
                const approverName = userNameById.get(staff.supervisor_id) || 'your supervisor';
                staffToast(`Leave request sent to ${approverName} for approval.`, 'success');
            } catch (err) {
                console.error('Leave submit error:', err);
                staffShowError(`Error: ${err.message || err}`);
            } finally {
                uiModalSpinner?.hide('leaveModal');
                btn.disabled = false;
                btn.textContent = 'Submit Request';
            }
        });
    } catch (err) {
        console.error('Staff leave init error:', err);
        staffShowError('Failed to load leave page.');
    }
});
