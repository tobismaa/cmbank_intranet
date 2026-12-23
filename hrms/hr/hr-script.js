// hr-script.js

// Global variables
let currentOrganization = null;
let roles = [];
let staff = [];

// Payroll cache (used for dashboard totals; aligns with Payroll tab logic)
let payrollLevelsCache = [];
let payrollLevelItemsByLevelIdCache = new Map();
let payrollCacheOrgId = null;
let payrollCacheLoadedAt = 0;
const PAYROLL_CACHE_TTL_MS = 5 * 60 * 1000;
let hrGrowthChart = null;
let hrRoleChart = null;
let hrApprovalChart = null;
let activeBusyTrigger = null;

function setActiveBusyTrigger(trigger) {
    activeBusyTrigger = trigger instanceof HTMLElement ? trigger : null;
}

function clearActiveBusyTrigger() {
    if (activeBusyTrigger instanceof HTMLElement) {
        uiBusyButton?.stop(activeBusyTrigger);
    }
    activeBusyTrigger = null;
}

function startBusyTrigger(trigger, message = 'Working...') {
    if (!(trigger instanceof HTMLElement)) return;
    setActiveBusyTrigger(trigger);
    uiBusyButton?.start(trigger, message);
}

function describeHrActionError(error, fallback = 'Unable to complete this action.') {
    if (!error) return fallback;
    if (typeof error === 'string') return error;

    const message = [
        error.message,
        error.details,
        error.hint,
        error.code ? `Code: ${error.code}` : ''
    ].map(part => String(part || '').trim()).filter(Boolean).join('\n');

    return message || fallback;
}

async function showHrSuccess(message, options = {}) {
    clearActiveBusyTrigger();
    if (window.AppDialog?.success) {
        await window.AppDialog.success(message, { title: 'Success', ...options });
        return;
    }
    alert(message);
}

async function showHrError(error, fallback = 'Unable to complete this action.', options = {}) {
    clearActiveBusyTrigger();
    const message = describeHrActionError(error, fallback);
    if (window.AppDialog?.error) {
        await window.AppDialog.error(message, { title: 'Request Failed', ...options });
        return;
    }
    alert(message);
}

function bindDashboardBusyActions() {
    document.addEventListener('click', (event) => {
        const trigger = event.target.closest('button, a');
        if (!trigger || !(trigger instanceof HTMLElement)) return;
        if (trigger.disabled) return;
        if (trigger.matches('[data-no-busy="true"]')) return;
        if (trigger.matches('.close-modal, .btn-remove-param')) return;
        if (trigger.matches('a[href^="#"], a[href^="javascript:"]')) return;

        // Avoid double-spinning when handlers already manage button text/disabled themselves.
        if (trigger.dataset?.uiBusy === 'true') return;

        // If the click is on a link, show a spinner immediately (nav may be next).
        if (trigger.matches('a[href]')) {
            trigger.dataset.uiBusy = 'true';
            startBusyTrigger(trigger, 'Opening...');
            uiPageSpinner?.show('Opening...');
            // Clear after a short delay (navigation will typically unload anyway).
            setTimeout(() => {
                try { delete trigger.dataset.uiBusy; } catch {}
                clearActiveBusyTrigger();
            }, 2500);
            return;
        }

        // For HR dashboard actions, always spin while we handle async work.
        if (
            trigger.matches(
                'button, .action-btn, .tiny-btn, .hr-icon-btn, .hm-view-btn, #createRoleBtn, #addParameterBtn'
            )
        ) {
            const message = trigger.id === 'addParameterBtn' ? 'Adding...' : 'Working...';
            trigger.dataset.uiBusy = 'true';
            startBusyTrigger(trigger, message);
        }
    }, true);
}

function openDashboardLink(target) {
    if (!target) return;
    uiPageSpinner?.show('Opening...');
    window.location.href = target;
}

async function describeSupabaseFunctionError(data, error, fallback) {
    if (data?.error) return data.error;

    const context = error?.context;
    if (context) {
        try {
            const response = typeof context.clone === 'function' ? context.clone() : context;
            const payload = typeof response.json === 'function' ? await response.json() : null;
            if (payload?.error) return payload.error;
            if (payload?.message) return payload.message;
        } catch {}

        try {
            const response = typeof context.clone === 'function' ? context.clone() : context;
            const text = typeof response.text === 'function' ? await response.text() : '';
            if (text) return text;
        } catch {}
    }

    return error?.message || fallback;
}

function bindDashboardCardLinks() {
    document.addEventListener('click', (event) => {
        const interactive = event.target.closest('a, button, input, select, textarea, label');
        if (interactive) return;

        const cardLink = event.target.closest('[data-dashboard-link]');
        if (!cardLink) return;

        openDashboardLink(cardLink.dataset.dashboardLink);
    });

    document.addEventListener('keydown', (event) => {
        if (event.key !== 'Enter' && event.key !== ' ') return;
        const cardLink = event.target.closest('[data-dashboard-link]');
        if (!cardLink || event.target !== cardLink) return;

        event.preventDefault();
        openDashboardLink(cardLink.dataset.dashboardLink);
    });
}

async function ensurePayrollCache() {
    if (!currentOrganization?.id) return;

    const now = Date.now();
    if (payrollCacheOrgId === currentOrganization.id && (now - payrollCacheLoadedAt) < PAYROLL_CACHE_TTL_MS) return;

    payrollLevelsCache = [];
    payrollLevelItemsByLevelIdCache = new Map();
    payrollCacheOrgId = currentOrganization.id;
    payrollCacheLoadedAt = now;

    try {
        const { data: levels, error: levelError } = await supabaseClient
            .from('payroll_levels')
            .select('*')
            .eq('organization_id', currentOrganization.id)
            .order('name');

        if (levelError) {
            // Table may not exist yet; fall back to salary-only computation.
            if (levelError.code === 'PGRST205') return;
            throw levelError;
        }

        payrollLevelsCache = levels || [];

        const ids = payrollLevelsCache.map(l => l.id).filter(Boolean);
        if (!ids.length) return;

        const { data: items, error: itemsError } = await supabaseClient
            .from('payroll_level_items')
            .select('*')
            .in('payroll_level_id', ids)
            .order('sort_order', { ascending: true });

        if (itemsError) {
            if (itemsError.code === 'PGRST205') return;
            throw itemsError;
        }

        (items || []).forEach(item => {
            const list = payrollLevelItemsByLevelIdCache.get(item.payroll_level_id) || [];
            list.push(item);
            payrollLevelItemsByLevelIdCache.set(item.payroll_level_id, list);
        });
    } catch (e) {
        console.warn('Payroll cache load warning:', e);
    }
}

function annualTaxNigeria2026(chargeableIncome) {
    let remaining = Math.max(0, parseFloat(chargeableIncome || 0));
    let tax = 0;

    const applyBand = (amount, rate) => {
        const chunk = Math.min(remaining, amount);
        if (chunk <= 0) return;
        tax += chunk * rate;
        remaining -= chunk;
    };

    applyBand(800000, 0);
    applyBand(2200000, 0.15);
    applyBand(9000000, 0.18);
    applyBand(13000000, 0.21);
    applyBand(25000000, 0.23);
    if (remaining > 0) tax += remaining * 0.25;

    return tax;
}

function computeNigeria2026MonthlyTax({ grossMonthly, basicMonthly }) {
    const annualGross = Math.max(0, parseFloat(grossMonthly || 0)) * 12;
    const annualBasic = Math.max(0, parseFloat(basicMonthly || 0)) * 12;

    const rentRelief = 0; // not collected in UI
    const pension = annualGross * 0.08;
    const nhf = annualBasic * 0.025;
    const nhis = annualBasic * 0.05;

    const chargeable = Math.max(0, annualGross - (rentRelief + pension + nhf + nhis));
    const annualTax = annualTaxNigeria2026(chargeable);

    return {
        monthlyTax: annualTax / 12,
        pensionMonthly: pension / 12,
        nhfMonthly: nhf / 12,
        nhisMonthly: nhis / 12
    };
}

function computePayrollFromLevel(level, items) {
    const basic = parseFloat(level?.basic_salary || 0);
    let allowances = 0;
    let deductions = 0;
    const byItem = {};

    (items || []).forEach(it => {
        const name = String(it.name || '').trim();
        if (!name) return;

        let amount = 0;
        if (it.amount_type === 'percentage') amount = basic * (parseFloat(it.percentage || 0) / 100);
        else amount = parseFloat(it.amount || 0);

        if (it.type === 'allowance') allowances += amount;
        if (it.type === 'deduction') deductions += amount;
        const itemKey = name.toLowerCase();
        if (it.type === 'deduction') byItem[itemKey] = (byItem[itemKey] || 0) + amount;
    });

    const grossPay = basic + allowances;
    if (level?.nhis_enabled === false) {
        return {
            basic, grossPay, allowances, deductions,
            tax: (byItem.tax || 0) + (byItem.paye || 0),
            pensionMonthly: byItem.pension || 0,
            nhfMonthly: byItem.nhf || 0,
            nhisMonthly: 0,
            netPay: grossPay - deductions,
            manualDeductionsIncluded: true
        };
    }
    const t = computeNigeria2026MonthlyTax({ grossMonthly: grossPay, basicMonthly: basic });
    const tax = t.monthlyTax;

    const netPay = Math.max(
        0,
        grossPay - deductions - t.pensionMonthly - t.nhfMonthly - t.nhisMonthly - tax
    );

    return {
        basic,
        grossPay,
        allowances,
        deductions,
        tax,
        pensionMonthly: t.pensionMonthly,
        nhfMonthly: t.nhfMonthly,
        nhisMonthly: t.nhisMonthly,
        netPay
    };
}

function computePayrollForStaff(staffRow) {
    const levelId = staffRow?.payroll_level_id;
    const level = staffRow?.payroll_level || payrollLevelsCache.find(l => String(l.id) === String(levelId));
    const itemsDef = levelId ? (payrollLevelItemsByLevelIdCache.get(Number(levelId)) || payrollLevelItemsByLevelIdCache.get(levelId) || []) : [];

    const fallbackLevel = level || {
        basic_salary: staffRow?.salary || 0,
        annual_rent_paid: 0,
        pension_rate: 8,
        nhf_rate: 2.5,
        nhis_rate: 5
    };

    const computed = computePayrollFromLevel(fallbackLevel, itemsDef);

    return {
        netPay: computed.netPay,
        allowancesTotal: computed.allowances,
        deductionsTotal: computed.manualDeductionsIncluded ? computed.deductions : computed.deductions + computed.pensionMonthly + computed.nhfMonthly + computed.nhisMonthly + computed.tax
    };
}

// Initialize on page load
document.addEventListener('DOMContentLoaded', async function() {
    uiPageSpinner?.show('Loading dashboard records...');
    try {
        bindDashboardBusyActions();
        bindDashboardCardLinks();
        displayCurrentDate();
        if (!await checkAuth()) return;
        if (!await loadHRData()) return;
        await Promise.all([
            loadStats(),
            loadPendingApprovals(),
            loadRoles(),
            loadStaffOverview(),
            loadDashboardAnalytics()
        ]);
        setupEventListeners();
        setupModals();
    } finally {
        uiPageSpinner?.hide();
    }
});

// Display current date
function displayCurrentDate() {
    const dateElement = document.getElementById('currentDate');
    if (dateElement) {
        const options = { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' };
        const today = new Date().toLocaleDateString('en-US', options);
        dateElement.textContent = today;
    }

}

// Check authentication
async function checkAuth() {
    const { data: { session }, error } = await supabaseClient.auth.getSession();
    
    if (error || !session) {
        window.location.href = '../../index.html?login=1';
        return false;
    }
    
    window.userEmail = session.user.email;
    window.hrSession = session;
    return true;
}

// Load HR data
async function loadHRData() {
    try {
        const hrUser = await window.resolveHRProfile(supabaseClient, window.hrSession);
        
        if (hrUser) {
            window.currentHR = hrUser;
            currentOrganization = hrUser.organizations;
            const orgName = currentOrganization?.name || 'Organization';
            const welcomeHeading = document.getElementById('welcomeHeading');
            if (welcomeHeading) welcomeHeading.textContent = `Welcome back, ${hrUser.name || 'HR'}!`;
            const profileName = document.getElementById('hrProfileName');
            if (profileName) profileName.textContent = hrUser.name || 'HR Administrator';
            const profileRole = document.getElementById('hrProfileRole');
            if (profileRole) profileRole.textContent = hrUser.role || 'HR Administrator';
            const profileMeta = document.getElementById('hrProfileMeta');
            if (profileMeta) profileMeta.textContent = orgName;
            const profileAvatar = document.getElementById('hrProfileAvatar');
            if (profileAvatar) profileAvatar.textContent = getInitials(hrUser.name || 'HR');

            const safeText = value => String(value || '').replace(/[&<>"']/g, char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
            const sidebarInfoHtml = `
                <p><strong>${safeText(hrUser.name)}</strong></p>
                <p>HR Administrator</p>
                <p>${safeText(orgName)}</p>
            `;
            setSidebarUserInfo(sidebarInfoHtml);
        }
        return true;
    } catch (error) {
        window.currentHR = null;
        currentOrganization = null;
        const heading = document.getElementById('welcomeHeading');
        if (heading) heading.textContent = 'Unable to load your HR dashboard';
        let notice = document.getElementById('hrProfileLoadError');
        if (!notice) {
            notice = document.createElement('p');
            notice.id = 'hrProfileLoadError';
            notice.setAttribute('role', 'alert');
            notice.style.cssText = 'padding:14px 18px;margin:14px 0;border:1px solid #e8cec2;border-radius:8px;background:#fff5ef;color:#833f2c;line-height:1.6';
            if (heading) heading.after(notice);
            else (document.querySelector('main') || document.body).prepend(notice);
        }
        notice.textContent = error.message || 'Unable to load your HR profile. Refresh the page to try again.';
        console.error('Error loading HR data:', error);
        return false;
    }
}

function setSidebarUserInfo(html, retries = 12) {
    const userInfoEl = document.getElementById('userInfo');
    if (userInfoEl) {
        userInfoEl.innerHTML = html;
        return;
    }
    if (retries > 0) {
        setTimeout(() => setSidebarUserInfo(html, retries - 1), 120);
    }
}

// Load statistics
async function loadStats() {
    if (!currentOrganization) return;
    
    try {
        const { data: staffForCount, error: staffError } = await supabaseClient
            .from('staff')
            .select('id, user_type, status, created_at, role')
            .eq('organization_id', currentOrganization.id);

        if (!staffError) {
            const safeStaff = staffForCount || [];
            const totalStaff = safeStaff.length;
            const activeStaff = safeStaff.filter(member => String(member.status || 'active').toLowerCase() !== 'inactive').length;
            const monthStart = new Date();
            monthStart.setDate(1);
            monthStart.setHours(0, 0, 0, 0);
            const newHires = safeStaff.filter(member => {
                const createdAt = member.created_at ? new Date(member.created_at) : null;
                return createdAt && createdAt >= monthStart;
            }).length;

            setText('totalStaff', totalStaff);
            setText('newHiresCount', newHires);
            setText('activeStaffRate', totalStaff ? `${Math.round((activeStaff / totalStaff) * 100)}%` : '0%');
            setText('totalStaffMeta', `${activeStaff} active staff members right now`);
            setText('newHiresMeta', newHires === 1 ? '1 employee added this month' : `${newHires} employees added this month`);
        }
        
        const { count: pendingLeave, error: leaveError } = await supabaseClient
            .from('leave_requests')
            .select('*, staff!inner(*)', { count: 'exact', head: true })
            .eq('organization_id', currentOrganization.id)
            .in('status', ['pending', 'pending_supervisor', 'pending_hr']);
        
        if (!leaveError) {
            setText('pendingLeave', pendingLeave || 0);
        }
        
        const { count: pendingAppraisals, error: appraisalError } = await supabaseClient
            .from('appraisals')
            .select('*, staff!inner(*)', { count: 'exact', head: true })
            .eq('organization_id', currentOrganization.id)
            .eq('status', 'supervisor_completed');
        
        if (!appraisalError) {
            setText('pendingAppraisals', pendingAppraisals || 0);
        }

        const { count: roleCount, error: roleCountError } = await supabaseClient
            .from('roles')
            .select('*', { count: 'exact', head: true })
            .eq('organization_id', currentOrganization.id);

        if (!roleCountError) {
            setText('totalRoles', roleCount || 0);
        }
        
        try {
            await ensurePayrollCache();

            const { data: staffRows, error: staffRowsError } = await supabaseClient
                .from('staff')
                .select('*')
                .eq('organization_id', currentOrganization.id);

            if (staffRowsError) throw staffRowsError;

            let totalPayroll = 0;
            (staffRows || []).forEach(s => {
                const p = computePayrollForStaff(s);
                totalPayroll += (Number(p.netPay) || 0);
            });

            setText('payrollTotal', formatNGN(totalPayroll));
        } catch (e) {
            console.warn('Payroll total load warning:', e);
            setText('payrollTotal', '?0.00');
        }
        
    } catch (error) {
        console.error('Error loading stats:', error);
    }
}

// (Dashboard collapsibles removed by request)

// Load pending approvals (Leave requests)
async function loadPendingApprovals() {
    if (!currentOrganization) return;
    
    try {
        const { data: leaves, error } = await supabaseClient
            .from('leave_requests')
            .select(`
                *,
                staff:staff_id!inner(name, role, level, organization_id)
            `)
            .eq('organization_id', currentOrganization.id)
            .in('status', ['pending', 'pending_supervisor', 'pending_hr'])
            .order('created_at', { ascending: false });
        
        if (error) throw error;
        
        const leaveList = document.getElementById('pendingLeaveList');
        
        if (leaves && leaves.length > 0) {
            if (leaveList?.tagName === 'TBODY') {
                leaveList.innerHTML = leaves.map(leave => {
                    const start = new Date(leave.start_date);
                    const end = new Date(leave.end_date);
                    const days = Math.ceil((end - start) / (1000 * 60 * 60 * 24)) + 1;
                    
                    return `
                        <tr data-dashboard-link="hr-leave.html" role="link" tabindex="0">
                            <td>${leave.staff?.name || 'Unknown'}</td>
                            <td>${leave.leave_type || 'Leave'}</td>
                            <td>${formatDate(leave.start_date)}</td>
                            <td>${formatDate(leave.end_date)}</td>
                            <td>${days} days</td>
                            <td><span class="status pending">${escapeHtml(String(leave.status).replaceAll("_", " "))}</span></td>
                        </tr>
                    `;
                }).join('');
            } else {
                leaveList.innerHTML = leaves.slice(0, 4).map(leave => {
                    const start = new Date(leave.start_date);
                    const end = new Date(leave.end_date);
                    const days = Math.ceil((end - start) / (1000 * 60 * 60 * 24)) + 1;

                    return `
                        <div class="approval-mini-card">
                            <strong>${escapeHtml(leave.staff?.name || 'Unknown')}</strong>
                            <p>${escapeHtml(leave.leave_type || 'Leave request')} � ${days} day${days === 1 ? '' : 's'} � ${formatDate(leave.start_date)}</p>
                            <div class="approval-mini-actions">
                                <span class="chip-status pending">Pending</span>
                                <button class="tiny-btn" type="button" onclick="approveLeave(${leave.id})">Approve</button>
                                <button class="tiny-btn" type="button" onclick="rejectLeave(${leave.id})">Reject</button>
                            </div>
                        </div>
                    `;
                }).join('');
            }
        } else if (leaveList) {
            leaveList.innerHTML = leaveList.tagName === 'TBODY'
                ? `
                    <tr>
                        <td colspan="6" style="text-align: center; padding: 30px; color: #95a5a6;">
                            No pending leave requests
                        </td>
                    </tr>
                `
                : '<div class="empty-state-admin">No pending leave requests right now.</div>';
        }
        
        await loadPendingAppraisals();
        
    } catch (error) {
        console.error('Error loading pending approvals:', error);
    }
}

// Load pending appraisals that need HR final approval
async function loadPendingAppraisals() {
    if (!currentOrganization) return;
    
    try {
        const { data: appraisals, error } = await supabaseClient
            .from('appraisals')
            .select(`
                *,
                staff:staff_id(name, role),
                supervisor:supervisor_id(name)
            `)
            .eq('organization_id', currentOrganization.id)
            .eq('status', 'supervisor_completed')
            .order('updated_at', { ascending: false });
        
        if (error) throw error;
        
        const appraisalList = document.getElementById('pendingAppraisalList');
        
        if (appraisals && appraisals.length > 0) {
            if (appraisalList?.tagName === 'TBODY') {
                appraisalList.innerHTML = appraisals.map(appraisal => `
                    <tr data-dashboard-link="hr-appraisal.html" role="link" tabindex="0">
                        <td>${appraisal.staff?.name || 'Unknown'}</td>
                        <td>${appraisal.staff?.role || 'N/A'}</td>
                        <td>${formatDate(appraisal.updated_at)}</td>
                        <td>${appraisal.supervisor?.name || 'N/A'}</td>
                        <td><span class="status pending">Final Review</span></td>
                    </tr>
                `).join('');
            } else {
                appraisalList.innerHTML = appraisals.slice(0, 4).map(appraisal => `
                    <div class="approval-mini-card">
                        <strong>${escapeHtml(appraisal.staff?.name || 'Unknown')}</strong>
                        <p>${escapeHtml(appraisal.staff?.role || 'No role')} � Supervisor: ${escapeHtml(appraisal.supervisor?.name || 'N/A')}</p>
                        <div class="approval-mini-actions">
                            <span class="chip-status pending">Final review</span>
                            <button class="tiny-btn" type="button" onclick="viewAppraisal(${appraisal.id})">View</button>
                            <button class="tiny-btn" type="button" onclick="finalApproveAppraisal(${appraisal.id})">Approve</button>
                        </div>
                    </div>
                `).join('');
            }
        } else if (appraisalList) {
            appraisalList.innerHTML = appraisalList.tagName === 'TBODY'
                ? `
                    <tr>
                        <td colspan="5" style="text-align: center; padding: 30px; color: #95a5a6;">
                            No pending appraisals for final approval
                        </td>
                    </tr>
                `
                : '<div class="empty-state-admin">No pending appraisals waiting for HR.</div>';
        }
    } catch (error) {
        console.error('Error loading pending appraisals:', error);
    }
}


// Load roles
async function loadRoles() {
    if (!currentOrganization) return;
    
    try {
        const { data: rolesData, error } = await supabaseClient
            .from('roles')
            .select('*')
            .eq('organization_id', currentOrganization.id);
        
        if (error) throw error;
        
        roles = rolesData || [];
        
        const rolesGrid = document.getElementById('rolesGrid');
        
        if (roles.length > 0 && rolesGrid) {
            if (rolesGrid.tagName === 'TBODY') {
                rolesGrid.innerHTML = roles.slice(0, 4).map(role => {
                    const params = role.parameters || [];
                    return `
                        <tr data-dashboard-link="hr-roles.html" role="link" tabindex="0">
                            <td><strong>${escapeHtml(role.name)}</strong></td>
                            <td>${escapeHtml(role.description || 'No description yet')}</td>
                            <td>${params.length}</td>
                        </tr>
                    `;
                }).join('');
            } else {
                rolesGrid.innerHTML = roles.slice(0, 4).map(role => {
                const params = role.parameters || [];
                return `
                    <div class="role-mini-card">
                        <strong>${escapeHtml(role.name)}</strong>
                        <p>${escapeHtml(role.description || 'No description yet')} � ${params.length} appraisal parameter${params.length === 1 ? '' : 's'}</p>
                        <div class="role-mini-actions">
                            <button class="tiny-btn" type="button" onclick="viewRole('${String(role.id).replace(/'/g, "\\'")}')">Edit</button>
                            <button class="tiny-btn" type="button" onclick="assignRole('${String(role.id).replace(/'/g, "\\'")}')">Assign</button>
                        </div>
                    </div>
                `;
                }).join('');
            }
        } else if (rolesGrid) {
            rolesGrid.innerHTML = rolesGrid.tagName === 'TBODY'
                ? '<tr><td colspan="3" style="text-align:center;">No roles created yet.</td></tr>'
                : '<div class="empty-state-admin">No roles created yet. Create your first role to get started.</div>';
        }
        
        const roleSelect = document.getElementById('staffRole');
        if (roleSelect) {
            roleSelect.innerHTML = '<option value="">Select Role</option>' + 
                roles.map(r => `<option value="${r.id}">${r.name}</option>`).join('');
        }
        
    } catch (error) {
        console.error('Error loading roles:', error);
    }
}

function getStaffPayrollGrade(staffRow) {
    const levelId = staffRow.payroll_level_id || staffRow.paygroup;
    const level = payrollLevelsCache.find(item => String(item.id) === String(levelId));
    return level?.name || 'Not assigned';
}

// Load staff overview
async function loadStaffOverview() {
    if (!currentOrganization) return;
    
    try {
        const { data: staffData, error } = await supabaseClient
            .from('staff')
            .select('*')
            .eq('organization_id', currentOrganization.id)
            .order('created_at', { ascending: false })
            .limit(10);
        
        if (error) throw error;
        
        staff = staffData || [];
        await ensurePayrollCache();
        
        const staffList = document.getElementById('staffList') || document.getElementById('recentHiresList');
        
        if (staff.length > 0 && staffList) {
            if (staffList.tagName === 'TBODY') {
                staffList.innerHTML = staff.map(s => `
                    <tr data-dashboard-link="hr-staff.html" role="link" tabindex="0">
                        <td>${s.name}</td>
                        <td>${s.role || 'N/A'}</td>
                        <td>${escapeHtml(getStaffPayrollGrade(s))}</td>
                        <td><span class="status ${s.status || 'active'}">${s.status || 'active'}</span></td>
                        <td>${s.leave_balance || 20} days</td>
                    </tr>
                `).join('');
            } else {
                staffList.innerHTML = staff.slice(0, 4).map(s => `
                    <div class="mini-list-item">
                        <div class="mini-avatar">${escapeHtml(getInitials(s.name || 'ST'))}</div>
                        <div>
                            <strong>${escapeHtml(s.name || 'Unknown')}</strong>
                            <p>${escapeHtml(s.role || 'No role assigned')} &bull; Level ${Number(s.level) || 1}</p>
                        </div>
                        <div class="side-meta">${formatCompactDate(s.created_at)}</div>
                    </div>
                `).join('');
            }
        } else if (staffList) {
            staffList.innerHTML = staffList.tagName === 'TBODY'
                ? `
                    <tr>
                        <td colspan="5" style="text-align: center; padding: 30px;">
                            No staff members yet. Click "Add Staff" to get started.
                        </td>
                    </tr>
                `
                : '<div class="empty-state-admin">No staff members yet. Add your first employee.</div>';
        }
        
        const supervisorSelect = document.getElementById('staffSupervisor');
        if (supervisorSelect) {
            supervisorSelect.innerHTML = '<option value="">None</option>' + 
                staff.map(s => `<option value="${s.id}">${s.name} (Level ${s.level})</option>`).join('');
        }
        
    } catch (error) {
        console.error('Error loading staff:', error);
    }
}

// Setup event listeners
function setupEventListeners() {
    document.querySelectorAll('[data-hr-menu-toggle], .menu-button-ref').forEach(button => {
        if (button.dataset.bound === 'true') return;
        if (button.dataset.hrScriptMenuBound === 'true') return;
        button.dataset.hrScriptMenuBound = 'true';
        button.dataset.noBusy = 'true';
        button.addEventListener('click', () => {
            const isOpen = document.body.classList.toggle('sidebar-open');
            document.querySelectorAll('[data-hr-menu-toggle], .menu-button-ref').forEach(menuButton => {
                menuButton.setAttribute('aria-expanded', String(isOpen));
            });
            clearActiveBusyTrigger();
        });
    });

    document.getElementById('logout')?.addEventListener('click', async (e) => {
        e.preventDefault();
        uiPageSpinner?.show('Signing out...');
        await supabaseClient.auth.signOut();
        window.location.href = '../../index.html?login=1';
    });
    
    document.querySelectorAll('.tab-btn').forEach(btn => {
        btn.addEventListener('click', function() {
            document.querySelectorAll('.tab-btn').forEach(b => b.classList.remove('active'));
            this.classList.add('active');
            
            document.querySelectorAll('.tab-content').forEach(c => c.classList.remove('active'));
            document.getElementById(this.dataset.tab + 'Approvals')?.classList.add('active');
        });
    });
    
    document.getElementById('quickAddStaff')?.addEventListener('click', (e) => {
        e.preventDefault();
        uiPageSpinner?.show('Opening staff management...');
        window.location.href = 'hr-staff.html?add=1';
    });


    
    document.getElementById('createRoleBtn')?.addEventListener('click', () => {
        document.getElementById('createRoleModal').style.display = 'block';
        clearActiveBusyTrigger();
    });
    
    document.getElementById('addParameterBtn')?.addEventListener('click', () => {
        addParameterField();
        clearActiveBusyTrigger();
    });
}

// Setup modals
function setupModals() {
    // Close modals when clicking X
    document.querySelectorAll('.close-modal').forEach(btn => {
        btn.addEventListener('click', function() {
            this.closest('.modal').style.display = 'none';
            clearActiveBusyTrigger();
        });
    });
    
    // Keep forms open when the backdrop is clicked.
    window.addEventListener('click', (e) => {
        if (e.target.classList.contains('modal')) e.stopPropagation();
    });
    
    // Add staff form submit
    document.getElementById('addStaffForm')?.addEventListener('submit', async (e) => {
        e.preventDefault();
        await addStaff();
    });
    
    // Create role form submit
    document.getElementById('createRoleForm')?.addEventListener('submit', async (e) => {
        e.preventDefault();
        startBusyTrigger(document.getElementById('saveRoleBtn'), 'Saving...');
        await createRole();
    });
    
    // Promote staff form submit
    document.getElementById('promoteStaffForm')?.addEventListener('submit', async (e) => {
        e.preventDefault();
        startBusyTrigger(e.submitter || document.querySelector('#promoteStaffForm button[type="submit"]'), 'Promoting...');
        await promoteStaff();
    });
}

// Add parameter field to role form
function addParameterField() {
    const parametersList = document.getElementById('parametersList');
    const newParam = document.createElement('div');
    newParam.className = 'parameter-item';
    newParam.innerHTML = `
        <div class="form-row">
            <div class="form-group">
                <label>Parameter Name</label>
                <input type="text" class="param-name" placeholder="e.g., Revenue Target">
            </div>
            <div class="form-group">
                <label>Weight (%)</label>
                <input type="number" class="param-weight" min="1" max="100">
            </div>
            <div class="form-group">
                <label>Target</label>
                <input type="text" class="param-target" placeholder="e.g., 100%">
            </div>
            <button type="button" class="btn-remove-param">&#10006;</button>
        </div>
    `;
    
    newParam.querySelector('.btn-remove-param').addEventListener('click', function() {
        newParam.remove();
    });
    
    parametersList.appendChild(newParam);
}

// Add staff function
async function addStaff() {
    try {
        const staffData = {
            name: document.getElementById('staffName').value,
            email: document.getElementById('staffEmail').value,
            password: document.getElementById('staffPassword').value,
            role: document.getElementById('staffRole').selectedOptions[0]?.text,
            role_id: document.getElementById('staffRole').value,
            level: parseInt(document.getElementById('staffLevel').value),
            supervisor_id: document.getElementById('staffSupervisor').value || null,
            leave_balance: parseInt(document.getElementById('staffLeaveBalance').value),
            organization_id: currentOrganization.id,
            user_type: 'staff',
            status: 'active',
            created_at: new Date().toISOString()
        };
        
        // Hash password (in real app, Supabase Auth would handle this)
        // For demo, we'll store plain text but in production use Supabase Auth signUp
        
        // Insert into Supabase Auth first (in production)
        // For demo, insert directly into staff table
        const { data, error } = await supabaseClient
            .from('staff')
            .insert([staffData]);
        
        if (error) throw error;
        
        await showHrSuccess('Staff added successfully.');
        document.getElementById('addStaffModal').style.display = 'none';
        document.getElementById('addStaffForm').reset();
        
        // Refresh staff list
        await loadStaffOverview();
        await loadStats();
        
    } catch (error) {
        console.error('Error adding staff:', error);
        await showHrError(error, 'Failed to add staff.');
    }
}

// Create role function
async function createRole() {
    try {
        const editRoleId = document.getElementById('editRoleId')?.value || '';
        const parameters = [];
        document.querySelectorAll('.parameter-item').forEach(item => {
            const name = item.querySelector('.param-name')?.value;
            const weight = item.querySelector('.param-weight')?.value;
            const target = item.querySelector('.param-target')?.value;
            
            if (name && weight) {
                parameters.push({
                    name: name,
                    weight: parseInt(weight),
                    target: target || ''
                });
            }
        });
        
        const roleData = {
            name: document.getElementById('roleName').value,
            description: document.getElementById('roleDescription').value,
            parameters: parameters,
            organization_id: currentOrganization.id,
            updated_at: new Date().toISOString()
        };

        let error;
        if (editRoleId) {
            ({ error } = await supabaseClient
                .from('roles')
                .update(roleData)
                .eq('id', editRoleId)
                .eq('organization_id', currentOrganization.id));
        } else {
            roleData.created_at = new Date().toISOString();
            ({ error } = await supabaseClient
                .from('roles')
                .insert([roleData]));
        }
        
        if (error) throw error;
        
        await showHrSuccess(editRoleId ? 'Role updated successfully.' : 'Role created successfully.');
        document.getElementById('createRoleModal').style.display = 'none';
        document.getElementById('createRoleForm').reset();
        const editEl = document.getElementById('editRoleId');
        if (editEl) editEl.value = '';
        document.getElementById('roleModalTitle').textContent = 'Create New Role';
        document.getElementById('saveRoleBtn').textContent = 'Create Role';
        document.getElementById('parametersList').innerHTML = `
            <div class="parameter-item">
                <div class="form-row">
                    <div class="form-group">
                        <label>Parameter Name</label>
                        <input type="text" class="param-name" placeholder="e.g., Revenue Target">
                    </div>
                    <div class="form-group">
                        <label>Weight (%)</label>
                        <input type="number" class="param-weight" min="1" max="100">
                    </div>
                    <div class="form-group">
                        <label>Target</label>
                        <input type="text" class="param-target" placeholder="e.g., 100%">
                    </div>
                    <button type="button" class="btn-remove-param" style="display:none;">&#10006;</button>
                </div>
            </div>
        `;
        
        // Refresh roles
        await loadRoles();
        
    } catch (error) {
        console.error('Error creating role:', error);
        await showHrError(error, 'Failed to save role.');
    }
}

// Show promote modal
function showPromoteModal(staffId) {
    const staffMember = staff.find(s => s.id === staffId);
    if (!staffMember) {
        clearActiveBusyTrigger();
        return;
    }
    
    document.getElementById('promoteStaffId').value = staffMember.id;
    document.getElementById('promoteStaffName').textContent = staffMember.name;
    const currentPayGroup = payrollLevelsCache.find(level => String(level.id) === String(staffMember.payroll_level_id));
    document.getElementById('promoteCurrentLevel').textContent = currentPayGroup?.name || 'No pay group assigned';
    const payGroupSelect = document.getElementById('promoteNewLevel');
    payGroupSelect.innerHTML = '<option value="">Select Pay Group</option>' + payrollLevelsCache
        .map(level => `<option value="${escapeHtml(level.id)}">${escapeHtml(level.name || `Pay Group ${level.id}`)}</option>`)
        .join('');
    payGroupSelect.value = staffMember.payroll_level_id ? String(staffMember.payroll_level_id) : '';
    
    document.getElementById('promoteStaffModal').style.display = 'block';
    clearActiveBusyTrigger();
}

// Promote staff function
async function promoteStaff() {
    try {
        const staffId = document.getElementById('promoteStaffId').value;
        const payGroupId = document.getElementById('promoteNewLevel').value;
        const payGroup = payrollLevelsCache.find(level => String(level.id) === String(payGroupId));
        if (!payGroup) throw new Error('Select a valid pay group.');
        
        const updateData = {
            payroll_level_id: payGroup.id,
            salary: parseFloat(payGroup.basic_salary || 0),
            updated_at: new Date().toISOString()
        };
        
        const { error } = await supabaseClient
            .from('staff')
            .update(updateData)
            .eq('id', staffId);
        
        if (error) throw error;
        
        await showHrSuccess(`Staff moved to ${payGroup.name} successfully.`);
        document.getElementById('promoteStaffModal').style.display = 'none';
        
        // Refresh staff list
        await loadStaffOverview();
        
    } catch (error) {
        console.error('Error promoting staff:', error);
        await showHrError(error, 'Failed to promote staff.');
    }
}

// Approve leave
async function approveLeave(leaveId) {
    try {
        const { error } = await supabaseClient
            .from('leave_requests')
            .update({
                status: 'approved',
                approved_by: window.currentHR?.id,
                approved_at: new Date().toISOString()
            })
            .eq('id', leaveId);
        
        if (error) throw error;
        
        await showHrSuccess('Leave approved successfully.');
        await loadPendingApprovals();
        await loadStats();
        
    } catch (error) {
        console.error('Error approving leave:', error);
        await showHrError(error, 'Failed to approve leave.');
    }
}

// Reject leave
async function rejectLeave(leaveId) {
    const confirmed = await AppDialog.confirm('Are you sure you want to reject this leave request?', {
        title: 'Reject Leave',
        okText: 'Reject',
        tone: 'danger'
    });
    if (!confirmed) {
        clearActiveBusyTrigger();
        return;
    }
    
    try {
        const { error } = await supabaseClient
            .from('leave_requests')
            .update({
                status: 'rejected',
                approved_by: window.currentHR?.id,
                approved_at: new Date().toISOString()
            })
            .eq('id', leaveId);
        
        if (error) throw error;
        
        await showHrSuccess('Leave rejected successfully.');
        await loadPendingApprovals();
        await loadStats();
        
    } catch (error) {
        console.error('Error rejecting leave:', error);
        await showHrError(error, 'Failed to reject leave.');
    }
}

// Final approve appraisal (HR step)
async function finalApproveAppraisal(appraisalId) {
    try {
        const labelToScore = (label) => {
            const normalized = String(label || '').trim().toLowerCase();
            if (normalized === 'poor') return 1;
            if (normalized === 'fair') return 2;
            if (normalized === 'good') return 4;
    if (normalized === 'average') return 3;
            if (normalized === 'very good' || normalized === 'verygood') return 4;
            if (normalized === 'outstanding') return 5;
            return NaN;
        };
        const scoreFromRow = (row) => {
            const direct = Number(row?.rating);
            if (Number.isFinite(direct)) return direct;
            const score = Number(row?.rating_score);
            if (Number.isFinite(score)) return score;
            if (row?.rating_label) return labelToScore(row.rating_label);
            if (typeof row?.rating === 'string') return labelToScore(row.rating);
            return NaN;
        };
        const averageFromRows = (rows) => {
            const safeRows = Array.isArray(rows) ? rows : [];
            const weighted = safeRows.map(row => {
                const score = scoreFromRow(row);
                if (!Number.isFinite(score) || score <= 0) return null;
                const weight = Number(row?.weight);
                return { score, weight: (Number.isFinite(weight) && weight > 0) ? weight : 1 };
            }).filter(Boolean);
            if (!weighted.length) return null;
            const totalWeight = weighted.reduce((sum, row) => sum + row.weight, 0);
            if (!Number.isFinite(totalWeight) || totalWeight <= 0) return null;
            const weightedSum = weighted.reduce((sum, row) => sum + (row.score * row.weight), 0);
            return Number((weightedSum / totalWeight).toFixed(1));
        };

        const { data: appraisal, error: appraisalError } = await supabaseClient
            .from('appraisals')
            .select('self_rating, supervisor_rating, created_at, staff:staff_id(email)')
            .eq('id', appraisalId)
            .maybeSingle();
        if (appraisalError) throw appraisalError;

        const selfAvg = averageFromRows(appraisal?.self_rating);
        const supervisorAvg = averageFromRows(appraisal?.supervisor_rating);
        const aggregate = window.HRAppraisalScoring.aggregateRows(appraisal);
        const finalRating = aggregate === null ? null : aggregate / 20;

        const { error } = await supabaseClient
            .from('appraisals')
            .update({
                status: 'completed',
                final_rating: finalRating,
                hr_approved_by: window.currentHR?.id,
                hr_approved_at: new Date().toISOString()
            })
            .eq('id', appraisalId);
        
        if (error) throw error;

        try {
            const createdAt = appraisal?.created_at ? new Date(appraisal.created_at) : new Date();
            const quarter = Math.ceil((createdAt.getMonth() + 1) / 3);
            const cycleLabel = `Q${quarter} ${createdAt.getFullYear()}`;
            await window.HRNotify?.send({
                supabaseClient,
                organizationId: currentOrganization?.id || null,
                recipientEmail: appraisal?.staff?.email || null,
                recipientRole: 'staff',
                templateKey: 'appraisal_finalized',
                payload: { cycle_label: cycleLabel },
                sendEmail: true
            });
        } catch (notifyErr) {
            console.warn('Appraisal finalize notification warning:', notifyErr);
        }
        
        await showHrSuccess('Appraisal completed successfully.');
        await loadPendingAppraisals();
        await loadStats();
        
    } catch (error) {
        console.error('Error completing appraisal:', error);
        await showHrError(error, 'Failed to complete appraisal.');
    }
}

// View appraisal
async function viewAppraisal(appraisalId) {
    await showHrError('View appraisal details will be added soon.', 'View appraisal details will be added soon.', { title: 'Coming Soon' });
    // In production, open a modal with appraisal details
    clearActiveBusyTrigger();
}

// View staff
function viewStaff(staffId) {
    (async () => {
        try {
            document.getElementById('viewStaffModal').style.display = 'block';
            document.getElementById('viewStaffBody').innerHTML = '<div class="loading-message">Loading...</div>';
            uiModalSpinner?.show('viewStaffModal', 'Loading staff...');

            const { data: s, error } = await supabaseClient
                .from('staff')
                .select('*')
                .eq('id', staffId)
                .maybeSingle();

            if (error) throw error;
            if (!s) throw new Error('Staff not found.');

            const supervisorName = s.supervisor_id ? (staff.find(x => String(x.id) === String(s.supervisor_id))?.name || '-') : '-';

            document.getElementById('viewStaffBody').innerHTML = `
                <div class="error-kv" style="margin-bottom:0;">
                    <div class="k">Name</div><div class="v">${s.name || '-'}</div>
                    <div class="k">Email</div><div class="v">${s.email || '-'}</div>
                    <div class="k">Role</div><div class="v">${s.role || '-'}</div>
                    <div class="k">Level</div><div class="v">Level ${s.level || 1}</div>
                    <div class="k">Status</div><div class="v">${s.status || 'active'}</div>
                    <div class="k">Supervisor</div><div class="v">${supervisorName}</div>
                    <div class="k">Leave Balance</div><div class="v">${(s.leave_balance ?? '-')} days</div>
                </div>
                <div style="display:flex; gap:10px; justify-content:flex-end; margin-top:14px; flex-wrap:wrap;">
                    <a class="btn btn-secondary" href="hr-staff.html" style="text-decoration:none;">Open Staff Management</a>
                    <button class="btn btn-primary" type="button" onclick="showPromoteModal('${String(staffId).replace(/'/g, '\\\\\'')}')">Promote</button>
                </div>
            `;
        } catch (err) {
            console.error('View staff error:', err);
            document.getElementById('viewStaffBody').innerHTML = `<div class="error-message">Failed to load staff details.</div>`;
        } finally {
            uiModalSpinner?.hide('viewStaffModal');
            clearActiveBusyTrigger();
        }
    })();
}

// View role
function viewRole(roleId) {
    const role = roles.find(r => String(r.id) === String(roleId));
    if (!role) {
        clearActiveBusyTrigger();
        return;
    }

    document.getElementById('roleModalTitle').textContent = 'Edit Role';
    document.getElementById('saveRoleBtn').textContent = 'Update Role';
    document.getElementById('editRoleId').value = role.id;
    document.getElementById('roleName').value = role.name || '';
    document.getElementById('roleDescription').value = role.description || '';

    const container = document.getElementById('parametersList');
    container.innerHTML = '';
    const params = Array.isArray(role.parameters) ? role.parameters : [];

    const safe = (v) => String(v ?? '').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/\"/g, '&quot;');
    const renderRow = (p, allowRemove) => {
        const div = document.createElement('div');
        div.className = 'parameter-item';
        div.innerHTML = `
            <div class="form-row">
                <div class="form-group">
                    <label>Parameter Name</label>
                    <input type="text" class="param-name" placeholder="e.g., Revenue Target" value="${safe(p?.name)}">
                </div>
                <div class="form-group">
                    <label>Weight (%)</label>
                    <input type="number" class="param-weight" min="1" max="100" value="${safe(p?.weight)}">
                </div>
                <div class="form-group">
                    <label>Target</label>
                    <input type="text" class="param-target" placeholder="e.g., 100%" value="${safe(p?.target)}">
                </div>
                <button type="button" class="btn-remove-param" ${allowRemove ? '' : 'style=\"display:none;\"'}>&#10006;</button>
            </div>
        `;
        const btn = div.querySelector('.btn-remove-param');
        if (btn) btn.addEventListener('click', () => div.remove());
        container.appendChild(div);
    };

    if (params.length) {
        params.forEach((p, idx) => renderRow(p, idx !== 0));
    } else {
        renderRow({ name: '', weight: '', target: '' }, false);
    }

    document.getElementById('createRoleModal').style.display = 'block';
    clearActiveBusyTrigger();
}

// Assign role
function assignRole(roleId) {
    // Use the full roles management page for assignment workflow.
    uiPageSpinner?.show('Opening role assignment...');
    window.location.href = `hr-roles.html?assign=${encodeURIComponent(roleId)}`;
}
async function loadDashboardAnalytics() {
    if (!currentOrganization) return;

    try {
        const [
            { data: staffRows, error: staffError },
            { data: leaveRows, error: leaveError },
            { data: appraisalRows, error: appraisalError }
        ] = await Promise.all([
            supabaseClient
                .from('staff')
                .select('id, name, role, status, created_at')
                .eq('organization_id', currentOrganization.id),
            supabaseClient
                .from('leave_requests')
                .select('id, status, created_at, approved_at, staff:staff_id(organization_id)')
                .eq('organization_id', currentOrganization.id),
            supabaseClient
                .from('appraisals')
                .select('id, status, created_at, updated_at, staff:staff_id(organization_id)')
                .eq('organization_id', currentOrganization.id)
        ]);

        if (staffError) throw staffError;
        if (leaveError) throw leaveError;
        if (appraisalError) throw appraisalError;

        renderGrowthChart(staffRows || []);
        renderRoleChart(staffRows || []);
        renderApprovalChart(leaveRows || [], appraisalRows || []);
    } catch (error) {
        console.error('Error loading dashboard analytics:', error);
    }
}

function renderGrowthChart(staffRows) {
    const canvas = document.getElementById('growthChart');
    if (!canvas) return;

    const labels = [];
    const counts = [];
    const now = new Date();

    for (let offset = 5; offset >= 0; offset -= 1) {
        const monthDate = new Date(now.getFullYear(), now.getMonth() - offset, 1);
        labels.push(monthDate.toLocaleDateString('en-US', { month: 'short' }));

        const count = staffRows.filter(row => {
            if (!row.created_at) return false;
            const created = new Date(row.created_at);
            return created.getFullYear() === monthDate.getFullYear() && created.getMonth() === monthDate.getMonth();
        }).length;

        counts.push(count);
    }

    if (hrGrowthChart) hrGrowthChart.destroy();

    const context = canvas.getContext('2d');
    const lineGradient = context.createLinearGradient(0, 0, canvas.clientWidth || 520, 0);
    lineGradient.addColorStop(0, '#477c58');
    lineGradient.addColorStop(0.35, '#8ea867');
    lineGradient.addColorStop(0.7, '#b1be87');
    lineGradient.addColorStop(1, '#c0ac76');

    const fillGradient = context.createLinearGradient(0, 0, 0, canvas.clientHeight || 200);
    fillGradient.addColorStop(0, 'rgba(116, 151, 83, 0.24)');
    fillGradient.addColorStop(0.55, 'rgba(116, 151, 83, 0.10)');
    fillGradient.addColorStop(1, 'rgba(116, 151, 83, 0.01)');

    const pointColors = ['#477c58', '#78a5a0', '#6c9363', '#c0ac76', '#b1be87', '#8ea867'];

    hrGrowthChart = new Chart(canvas, {
        type: 'line',
        data: {
            labels,
            datasets: [{
                data: counts,
                borderColor: lineGradient,
                backgroundColor: fillGradient,
                borderWidth: 3,
                tension: 0.4,
                fill: true,
                pointRadius: 5,
                pointHoverRadius: 7,
                pointBackgroundColor: pointColors,
                pointBorderColor: '#ffffff',
                pointBorderWidth: 2
            }]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            plugins: { legend: { display: false } },
            scales: {
                x: { grid: { display: false }, ticks: { color: '#6b8f7d' } },
                y: {
                    beginAtZero: true,
                    ticks: { color: '#6b8f7d', precision: 0 },
                    grid: { color: 'rgba(25, 95, 62, 0.08)' }
                }
            }
        }
    });
}

function renderRoleChart(staffRows) {
    const canvas = document.getElementById('roleChart');
    const legend = document.getElementById('roleLegend');
    if (!canvas || !legend) return;

    const countsMap = new Map();
    staffRows.forEach(row => {
        const roleName = String(row.role || 'Unassigned').trim() || 'Unassigned';
        countsMap.set(roleName, (countsMap.get(roleName) || 0) + 1);
    });

    const entries = Array.from(countsMap.entries()).sort((a, b) => b[1] - a[1]).slice(0, 5);

    if (!entries.length) {
        legend.innerHTML = '<div class="empty-state-admin">No role data available yet.</div>';
        if (hrRoleChart) {
            hrRoleChart.destroy();
            hrRoleChart = null;
        }
        return;
    }

    const colors = [
        '#477c58',
        '#c0ac76',
        '#6c9363',
        '#b1be87',
        '#8ea867',
        '#78a5a0',
        '#b88f76',
        '#bac792'
    ];
    const total = entries.reduce((sum, [, value]) => sum + value, 0);

    legend.innerHTML = entries.map(([name, value], index) => `
        <div class="legend-row">
            <span class="name"><span class="legend-dot" style="background:${colors[index % colors.length]}"></span>${escapeHtml(name)}</span>
            <span>${value} (${total ? Math.round((value / total) * 100) : 0}%)</span>
        </div>
    `).join('');

    if (hrRoleChart) hrRoleChart.destroy();

    hrRoleChart = new Chart(canvas, {
        type: 'doughnut',
        data: {
            labels: entries.map(([name]) => name),
            datasets: [{
                data: entries.map(([, value]) => value),
                backgroundColor: colors,
                borderColor: '#ffffff',
                borderWidth: 3,
                hoverOffset: 8
            }]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            plugins: {
                legend: { display: false },
                tooltip: {
                    callbacks: {
                        label(context) {
                            const value = context.parsed || 0;
                            const pct = total ? Math.round((value / total) * 100) : 0;
                            return `${context.label}: ${value} (${pct}%)`;
                        }
                    }
                }
            }
        }
    });
}

function renderApprovalChart(leaveRows, appraisalRows) {
    const canvas = document.getElementById('approvalChart');
    if (!canvas) return;

    const pendingLeave = leaveRows.filter(item => item.status === 'pending').length;
    const approvedLeave = leaveRows.filter(item => item.status === 'approved').length;
    const pendingAppraisals = appraisalRows.filter(item => item.status === 'supervisor_completed').length;
    const completedAppraisals = appraisalRows.filter(item => item.status === 'completed').length;

    if (hrApprovalChart) hrApprovalChart.destroy();

    hrApprovalChart = new Chart(canvas, {
        type: 'bar',
        data: {
            labels: ['Pending Leave', 'Approved Leave', 'Pending Appraisals', 'Completed Appraisals'],
            datasets: [{
                data: [pendingLeave, approvedLeave, pendingAppraisals, completedAppraisals],
                backgroundColor: ['#f59e0b', '#1f9d55', '#60a5fa', '#a78bfa'],
                borderRadius: 12,
                borderSkipped: false
            }]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            plugins: { legend: { display: false } },
            scales: {
                x: {
                    grid: { display: false },
                    ticks: { color: '#6b8f7d', maxRotation: 0, minRotation: 0 }
                },
                y: {
                    beginAtZero: true,
                    ticks: { color: '#6b8f7d', precision: 0 },
                    grid: { color: 'rgba(25, 95, 62, 0.08)' }
                }
            }
        }
    });
}

function setText(id, value) {
    const el = document.getElementById(id);
    if (el) el.textContent = value;
}

function getInitials(name) {
    const parts = String(name || '').trim().split(/\s+/).filter(Boolean).slice(0, 2);
    if (!parts.length) return 'HR';
    return parts.map(part => part[0]).join('').toUpperCase();
}

function formatCompactDate(dateString) {
    if (!dateString) return '-';
    return new Date(dateString).toLocaleDateString('en-US', {
        month: 'short',
        day: 'numeric',
        year: 'numeric'
    });
}

function escapeHtml(value) {
    return String(value ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

// Helper function to format date
function formatDate(dateString) {
    const options = { year: 'numeric', month: 'short', day: 'numeric' };
    return new Date(dateString).toLocaleDateString('en-US', options);
}

function formatNGN(amount) {
    const n = Number(amount || 0);
    try {
        return n.toLocaleString('en-NG', { style: 'currency', currency: 'NGN' });
    } catch {
        return `\u20A6${n.toFixed(2)}`;
    }
}

// Auto-refresh data every 30 seconds
setInterval(async () => {
    if (currentOrganization) {
        displayCurrentDate();
        await loadStats();
        await loadPendingApprovals();
        await loadRoles();
        await loadStaffOverview();
        await loadDashboardAnalytics();
    }
}, 30000);

