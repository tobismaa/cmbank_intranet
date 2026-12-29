// staff-script.js

const orgNameCache = new Map();
let currentKpiModalView = 'active';
let currentKpiModalRows = [];
let currentKpiModalPeriod = null;

async function ensureSupabaseClient() {
    if (window.supabaseClient) return window.supabaseClient;
    if (window.supabaseReady) {
        try {
            await window.supabaseReady;
        } catch {}
    }
    if (window.supabaseClient) return window.supabaseClient;
    throw window.supabaseInitError || new Error('Supabase client is unavailable.');
}

async function loadOrganizationName(organizationId) {
    const id = organizationId ?? null;
    if (!id) return 'Company';
    if (orgNameCache.has(id)) return orgNameCache.get(id);

    try {
        const { data, error } = await supabaseClient
            .from('organizations')
            .select('name')
            .eq('id', id)
            .maybeSingle();

        if (error) throw error;
        const name = data?.name ? String(data.name) : 'Company';
        orgNameCache.set(id, name);
        return name;
    } catch (err) {
        console.error('Org name load error:', err);
        orgNameCache.set(id, 'Company');
        return 'Company';
    }
}

function appraisalLabelFromAverage(avg) {
    const v = Number(avg);
    if (!Number.isFinite(v)) return 'N/A';
    if (v < 1.5) return 'Poor';
    if (v < 2.5) return 'Fair';
    if (v < 3.5) return 'Average';
    if (v < 4.5) return 'Good';
    return 'Outstanding';
}

function renderNumericRating(el, value, label = null) {
    if (!el) return;
    const v = Number(value);
    if (!Number.isFinite(v) || v <= 0) {
        el.textContent = 'N/A';
        return;
    }

    el.textContent = `${Number((v * 20).toFixed(1))}/100`;
    el.title = label ? `${label} (${Number((v * 20).toFixed(1))}/100)` : `${Number((v * 20).toFixed(1))}/100`;
}

function appraisalScoreFromRow(row) {
    if (!row) return NaN;
    const direct = Number(row.rating);
    if (Number.isFinite(direct)) return direct;
    const score = Number(row.rating_score);
    if (Number.isFinite(score)) return score;
    if (row.rating_label) return labelToScore(row.rating_label);
    if (typeof row.rating === 'string') return labelToScore(row.rating);
    return NaN;
}

function labelToScore(label) {
    const normalized = String(label || '').trim().toLowerCase();
    if (normalized === 'poor') return 1;
    if (normalized === 'fair') return 2;
    if (normalized === 'good') return 4;
    if (normalized === 'average') return 3;
    if (normalized === 'very good' || normalized === 'verygood') return 4;
    if (normalized === 'outstanding') return 5;
    return NaN;
}

function displayCurrentDate() {
    const dateElement = document.getElementById('currentDate');
    if (!dateElement) return;
    const options = { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' };
    dateElement.textContent = new Date().toLocaleDateString('en-US', options);
}

function formatDashboardDate(dateString) {
    if (!dateString) return '-';
    const date = new Date(dateString);
    if (Number.isNaN(date.getTime())) return '-';
    return date.toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' });
}

function getInitials(name) {
    const parts = String(name || '')
        .trim()
        .split(/\s+/)
        .filter(Boolean)
        .slice(0, 2);
    if (!parts.length) return 'SU';
    return parts.map((part) => part[0]?.toUpperCase() || '').join('');
}

function currentGreeting() {
    const hour = new Date().getHours();
    if (hour < 12) return 'Good morning';
    if (hour < 17) return 'Good afternoon';
    return 'Good evening';
}

function isStaffAuthError(error) {
    const message = String(error?.message || error || '').toLowerCase();
    return Number(error?.status) === 401
        || String(error?.code || '') === '401'
        || message.includes('jwt')
        || message.includes('unauthorized')
        || message.includes('invalid token')
        || message.includes('not authenticated');
}

async function redirectStaffToLogin(reason = 'Your session has expired. Please sign in again.') {
    if (window.__staffRedirectingToLogin) return;
    window.__staffRedirectingToLogin = true;
    try {
        sessionStorage.setItem('hrhub_login_notice', reason);
    } catch {}
    try {
        await supabaseClient?.auth?.signOut();
    } catch {}
    window.location.href = '../../index.html?login=1';
}

function renderSimpleEmptyState(targetId, message) {
    const el = document.getElementById(targetId);
    if (!el) return;
    el.innerHTML = `<div class="empty-panel-note">${message}</div>`;
}

function normalizeLeaveType(type) {
    const t = String(type || '').trim().toLowerCase();
    if (t === 'annual') return 'Annual';
    if (t === 'casual') return 'Casual';
    if (t === 'compassionate') return 'Compassionate';
    if (t === 'examination' || t === 'exam') return 'Examination';
    if (t === 'maternity') return 'Maternity';
    if (t === 'paternity') return 'Paternity';
    if (t === 'sick') return 'Sick';
    return String(type || '').trim() || null;
}

function getEffectiveLeaveEntitlements(rows, staff) {
    const payrollLevelId = staff?.payroll_level_id == null ? '' : String(staff.payroll_level_id);
    const byType = new Map();

    (rows || []).forEach((row) => {
        const type = normalizeLeaveType(row.leave_type);
        if (!type) return;

        const key = `${row.year ?? ''}:${type}`;
        const rowLevelId = row.payroll_level_id == null ? '' : String(row.payroll_level_id);
        const isLevelMatch = payrollLevelId && rowLevelId === payrollLevelId;
        const isDefault = !rowLevelId;
        if (!isLevelMatch && !isDefault) return;

        const existing = byType.get(key);
        if (!existing || (isLevelMatch && !existing.__levelMatch)) {
            byType.set(key, { ...row, __levelMatch: Boolean(isLevelMatch) });
        }
    });

    return Array.from(byType.values());
}

function calcWeekdayLeaveDays(startDateStr, endDateStr) {
    if (!startDateStr || !endDateStr) return 0;
    const start = new Date(startDateStr);
    const end = new Date(endDateStr);
    if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end < start) return 0;

    let count = 0;
    const cur = new Date(start.getFullYear(), start.getMonth(), start.getDate());
    const last = new Date(end.getFullYear(), end.getMonth(), end.getDate());
    while (cur <= last) {
        const day = cur.getDay();
        if (day !== 0 && day !== 6) count += 1;
        cur.setDate(cur.getDate() + 1);
    }
    return count;
}

async function checkAuth() {
    const { data: { session }, error } = await supabaseClient.auth.getSession();
    if (error) {
        if (isStaffAuthError(error)) {
            await redirectStaffToLogin();
            throw error;
        }
        throw error;
    }
    if (!session) {
        await redirectStaffToLogin('Please sign in to continue.');
        throw new Error('No active staff session.');
    }

    const { error: userError } = await supabaseClient.auth.getUser();
    if (userError) {
        await redirectStaffToLogin();
        throw userError;
    }

    window.userId = session.user?.id || null;
    window.userEmail = String(session.user?.email || '').trim();
}

async function findStaffRowByEmail(email) {
    const normalized = String(email || '').trim();
    if (!normalized) return null;
    const lowered = normalized.toLowerCase();

    const exact = await supabaseClient
        .from('staff')
        .select('*')
        .eq('email', normalized)
        .maybeSingle();
    if (isStaffAuthError(exact.error)) {
        await redirectStaffToLogin();
        throw exact.error;
    }
    if (exact.error) throw exact.error;
    if (exact.data) return exact.data;

    const ci = await supabaseClient
        .from('staff')
        .select('*')
        .ilike('email', normalized)
        .limit(1);
    if (isStaffAuthError(ci.error)) {
        await redirectStaffToLogin();
        throw ci.error;
    }
    if (ci.error) throw ci.error;
    if ((ci.data || [])[0]) return ci.data[0];

    const loose = await supabaseClient
        .from('staff')
        .select('*')
        .ilike('email', `%${normalized}%`)
        .limit(10);
    if (isStaffAuthError(loose.error)) {
        await redirectStaffToLogin();
        throw loose.error;
    }
    if (loose.error) throw loose.error;

    const matched = (loose.data || []).find((row) => {
        const candidate = String(row?.email || '').trim().toLowerCase();
        return candidate === lowered;
    });

    return matched || null;
}

async function loadStaffData() {
    try {
        const { data: { session } } = await supabaseClient.auth.getSession();
        const sessionEmail = String(session?.user?.email || '').trim();
        const knownEmail = String(window.userEmail || '').trim();
        const emailCandidates = [...new Set([
            knownEmail,
            sessionEmail,
            knownEmail.toLowerCase(),
            sessionEmail.toLowerCase()
        ].filter(Boolean))];

        let staffRow = null;
        for (const email of emailCandidates) {
            staffRow = await findStaffRowByEmail(email);
            if (staffRow) break;
        }

        if (!staffRow) throw new Error('Staff record not found');

        window.currentStaff = staffRow;
        if (!window.userEmail && staffRow.email) window.userEmail = String(staffRow.email).trim();

        if (typeof window.ensureStaffProfileCompletion === 'function') {
            // Do not hold the dashboard render on the optional profile check.
            // If Super Admin has enabled enforcement, the form can still open
            // after the main dashboard is usable.
            window.ensureStaffProfileCompletion(staffRow).catch(error => console.warn('Profile completion check warning:', error));
        }

        const [orgName] = await Promise.all([
            loadOrganizationName(staffRow.organization_id),
            Promise.resolve().then(() => window.HRHubOrgTheme?.loadForOrganization({
                supabaseClient,
                organizationId: staffRow.organization_id,
                email: staffRow.email || window.userEmail
            })).catch(error => console.warn('Staff dashboard theme warning:', error))
        ]);

        const welcomeHeading = document.getElementById('welcomeHeading');
        if (welcomeHeading) welcomeHeading.innerHTML = `${currentGreeting()}, ${escapeHtml(staffDisplayName(staffRow, window.firebaseAuth?.currentUser))}! &#128075;`;

        const nameEl = document.getElementById('staffName');
        if (nameEl) nameEl.textContent = `Hello, ${staffDisplayName(staffRow, window.firebaseAuth?.currentUser)}`;

        const roleEl = document.getElementById('staffRole');
        if (roleEl) roleEl.textContent = `${staffRow.role || 'Employee'} | ${orgName}`;

        const avatarEl = document.getElementById('staffAvatar');
        if (avatarEl) avatarEl.textContent = getInitials(staffDisplayName(staffRow, window.firebaseAuth?.currentUser));

        const profileCardAvatar = document.getElementById('profileCardAvatar');
        if (profileCardAvatar) profileCardAvatar.textContent = getInitials(staffDisplayName(staffRow, window.firebaseAuth?.currentUser));

        const summaryName = document.getElementById('profileSummaryName');
        if (summaryName) summaryName.textContent = staffDisplayName(staffRow, window.firebaseAuth?.currentUser);

        const summaryRole = document.getElementById('profileSummaryRole');
        if (summaryRole) summaryRole.textContent = staffRow.role || 'Employee';

        const summaryOrg = document.getElementById('profileSummaryOrg');
        if (summaryOrg) summaryOrg.textContent = orgName;

        const employeeMeta = document.getElementById('profileEmployeeMeta');
        if (employeeMeta) {
            employeeMeta.textContent = staffRow.employee_id 
                ? `Employee ID: ${staffRow.employee_id}`
                : 'Employee ID: Not assigned';
        }

        const profileButton = document.getElementById('viewProfileSecondary');
        if (profileButton) profileButton.setAttribute('aria-label', `View profile for ${staffDisplayName(staffRow, window.firebaseAuth?.currentUser)}`);

        // The profile is ready; do not block the workspace on summary queries.
        window.uiPageSpinner?.hide();
        await Promise.all([
            loadDashboardQuickActionCounts(staffRow),
            loadDashboardLeaveStats(staffRow),
            loadDashboardLeaveBalance(staffRow),
            loadDashboardPerformance(staffRow),
            loadDashboardPerformanceChart(staffRow),
            loadDashboardNotifications(staffRow),
            loadDashboardTasks(staffRow),
            loadDashboardLeaveStatus(staffRow),
            loadDashboardBirthdays(staffRow),
            loadMessagesCount(staffRow)
        ]);
    } catch (e) {
        if (isStaffAuthError(e)) {
            await redirectStaffToLogin();
            return;
        }
        console.error('Staff load error:', e);
        const welcomeHeading = document.getElementById('welcomeHeading');
        const welcomePanel = document.getElementById('welcomeBanner');
        const isMissingProfile = /staff record not found/i.test(String(e?.message || ''));
        if (welcomeHeading) {
            welcomeHeading.textContent = isMissingProfile
                ? 'Staff profile not found'
                : 'Unable to load your dashboard';
        }
        if (welcomePanel) {
            const text = welcomePanel.querySelector('p');
            if (text) {
                text.textContent = isMissingProfile
                    ? 'Your login worked, but this account is not linked to a staff record yet. Please contact HR.'
                    : 'Please refresh or log in again. If this continues, contact support or HR for help.';
            }
        }
    }
}

async function loadMessagesCount(staffRow) {
    try {
        const email = String(window.userEmail || staffRow.email || '').trim().toLowerCase();
        const messageBadge = document.querySelector('.ref-icon-circle.green .ref-icon-badge');
        
        if (!email || !messageBadge) return;

        const { count, error } = await supabaseClient
            .from('notifications')
            .select('id', { count: 'exact', head: true })
            .eq('recipient_email', email)
            .eq('is_read', false);

        if (error) {
            console.warn('Messages count error:', error);
            return;
        }
        
        if (count > 0) {
            messageBadge.textContent = String(count);
            messageBadge.style.display = 'grid';
        } else {
            messageBadge.textContent = '0';
            messageBadge.style.display = 'none';
        }
    } catch (e) {
        console.warn('Messages count warning:', e);
    }
}

async function loadDashboardQuickActionCounts(staffRow) {
    try {
        const period = getCurrentKpiPeriod();

        const { count: pendingLeaveCount } = await supabaseClient
            .from('leave_requests')
            .select('*', { count: 'exact', head: true })
            .eq('staff_id', staffRow.id)
            .ilike('status', 'pending%');

        let appraisalResult = await supabaseClient
            .from('appraisals')
            .select('id', { count: 'exact', head: true })
            .eq('staff_id', staffRow.id)
            .in('status', ['pending', 'submitted', 'returned', 'pending_staff_final', 'supervisor_completed', 'draft']);

        const now = new Date();
        const year = now.getFullYear();
        const month = now.getMonth() + 1;
        const { count: payslipCount } = await supabaseClient
            .from('payslips')
            .select('id', { count: 'exact', head: true })
            .eq('staff_id', staffRow.id)
            .eq('year', year)
            .eq('month', month);

        let kpiCount = 0;
        try {
            const { rows } = await loadStaffKpiRows(staffRow.id, period);
            kpiCount = rows.length;
        } catch (kpiError) {
            console.warn('KPI quick action count warning:', kpiError);
        }

        let depositCount = 0;
        try {
            const { rows } = await loadStaffDepositRows(staffRow.id, period);
            depositCount = rows.length;
        } catch (depositError) {
            console.warn('Deposit quick action count warning:', depositError);
        }

        setDashboardQuickActionBadge('.quick-actions-row a[href="staff-leave.html"]', 'Apply for Leave', pendingLeaveCount || 0);
        setDashboardQuickActionBadge('.quick-actions-row a[href="staff-appraisal.html"]', 'Take Appraisal', appraisalResult.count || 0);
        setDashboardQuickActionBadge('.quick-actions-row a[href="staff-payslips.html"]', 'View Payslip', payslipCount || 0);
        setDashboardQuickActionBadge('#kpiGoalsAction, .quick-actions-row a[href="staff-kpi.html"]', 'KPI', kpiCount || 0, 'badgeStaffKpi', true);
        setDashboardQuickActionBadge('.quick-actions-row a[href="staff-deposits.html"]', 'Deposit Mobilization', depositCount || 0, 'badgeStaffDeposit', true);

    } catch (e) {
        console.warn('Quick action counts warning:', e);
    }
}

function setDashboardQuickActionBadge(selector, label, count, badgeKey = '', showZero = false) {
    const button = document.querySelector(selector);
    if (!button) return;

    const safeCount = Number(count || 0);
    const shouldShow = showZero || safeCount > 0;
    const badgeClass = badgeKey ? 'nav-badge' : 'quick-action-badge';
    let badge = button.querySelector(badgeKey ? `[data-badge-key="${badgeKey}"]` : '.quick-action-badge');
    if (!badge) {
        badge = document.createElement('span');
        badge.className = badgeClass;
        if (badgeKey) badge.dataset.badgeKey = badgeKey;
        button.appendChild(badge);
    }
    badge.textContent = String(safeCount);
    badge.style.display = shouldShow ? 'inline-flex' : 'none';
    badge.classList.toggle('is-hidden', !shouldShow);
}

async function loadDashboardLeaveStats(staffRow) {
    const pendingEl = document.getElementById('pendingLeave');
    if (!pendingEl) return;

    try {
        const { count, error } = await supabaseClient
            .from('leave_requests')
            .select('*', { count: 'exact', head: true })
            .eq('staff_id', staffRow.id)
            .ilike('status', 'pending%');

        if (error) throw error;
        pendingEl.textContent = count || 0;
    } catch (e) {
        console.warn('Leave stat warning:', e);
        pendingEl.textContent = '-';
    }
}

async function loadDashboardLeaveBalance(staffRow) {
    const balanceEl = document.getElementById('leaveBalance');
    const labelEl = document.getElementById('leaveBalanceLabel');
    if (!balanceEl) return;

    try {
        const currentYear = new Date().getFullYear();
        let entitlementResult = await supabaseClient
            .from('leave_entitlements')
            .select('leave_type, total_days, payroll_level_id')
            .eq('organization_id', staffRow.organization_id)
            .eq('year', currentYear);

        if (entitlementResult.error && (/payroll_level_id/i.test(entitlementResult.error.message || '') || entitlementResult.error.code === '42703')) {
            entitlementResult = await supabaseClient
                .from('leave_entitlements')
                .select('leave_type, total_days')
                .eq('organization_id', staffRow.organization_id)
                .eq('year', currentYear);
        }

        const { data: entitlements, error: entError } = entitlementResult;
        if (entError) throw entError;

        const effectiveEntitlements = getEffectiveLeaveEntitlements(entitlements || [], staffRow);
        const annual = effectiveEntitlements.find((row) => normalizeLeaveType(row.leave_type) === 'Annual');
        if (!annual) {
            balanceEl.textContent = '-';
            if (labelEl) labelEl.textContent = 'leave entitlement not configured';
            return;
        }

        let approvedLeaves = await supabaseClient
            .from('leave_requests')
            .select('leave_type, start_date, end_date, status')
            .eq('staff_id', staffRow.id)
            .eq('status', 'approved')
            .gte('start_date', `${currentYear}-01-01`)
            .lt('start_date', `${currentYear + 1}-01-01`);

        if (approvedLeaves.error && (/leave_type/i.test(approvedLeaves.error.message || '') || approvedLeaves.error.code === '42703')) {
            approvedLeaves = await supabaseClient
                .from('leave_requests')
                .select('start_date, end_date, status')
                .eq('staff_id', staffRow.id)
                .eq('status', 'approved')
                .gte('start_date', `${currentYear}-01-01`)
                .lt('start_date', `${currentYear + 1}-01-01`);
        }

        if (approvedLeaves.error) throw approvedLeaves.error;

        const used = (approvedLeaves.data || []).reduce((sum, row) => {
            const type = normalizeLeaveType(row.leave_type) || 'Annual';
            if (type !== 'Annual') return sum;
            return sum + calcWeekdayLeaveDays(row.start_date, row.end_date);
        }, 0);

        const balance = Math.max(Number(annual.total_days || 0) - used, 0);
        balanceEl.textContent = String(balance);
        if (labelEl) labelEl.textContent = `${used} used this year`;
    } catch (e) {
        console.warn('Leave balance warning:', e);
        balanceEl.textContent = '-';
        if (labelEl) labelEl.textContent = 'unable to load leave balance';
    }
}

async function loadDashboardPerformance(staffRow) {
    const ratingEl = document.getElementById('performanceRating');
    const labelEl = document.getElementById('performanceLabel');
    if (!ratingEl) return;

    try {
        let result = await supabaseClient
            .from('appraisals')
            .select('self_rating, supervisor_rating, created_at, id')
            .eq('staff_id', staffRow.id)
            .order('created_at', { ascending: false })
            .limit(1);

        if (result.error && /created_at|column/i.test(result.error.message || '')) {
            result = await supabaseClient
                .from('appraisals')
                .select('self_rating, supervisor_rating, id')
                .eq('staff_id', staffRow.id)
                .order('id', { ascending: false })
                .limit(1);
        }

        if (result.error) throw result.error;
        const appraisal = (result.data || [])[0];

        if (!appraisal) {
            ratingEl.textContent = '-';
            if (labelEl) labelEl.textContent = 'no performance rating yet';
            return;
        }

        const aggregate = window.HRAppraisalScoring.aggregateRows(appraisal);
        if (aggregate === null) {
            ratingEl.textContent = '-';
            if (labelEl) labelEl.textContent = 'rating available after both assessments';
            return;
        }
        ratingEl.textContent = `${aggregate}/100`;
        if (labelEl) labelEl.textContent = appraisalLabelFromAverage(aggregate / 20);
    } catch (e) {
        console.warn('Performance warning:', e);
        ratingEl.textContent = '-';
        if (labelEl) labelEl.textContent = 'unable to load rating';
    }
}

async function renderPerformanceChartSvg(rows) {
    const width = 560;
    const height = 190;
    const left = 34;
    const right = width - 10;
    const top = 14;
    const bottom = height - 34;
    const chartWidth = right - left;
    const chartHeight = bottom - top;
    const slot = chartWidth / rows.length;
    const barWidth = Math.max(20, slot - 18);
    const colorFor = (value) => value >= 80 ? '#22b36b' : value >= 60 ? '#ffb23d' : '#ff5978';

    const gridLines = [0, 25, 50, 75, 100].map((tick) => {
        const y = bottom - (tick / 100) * chartHeight;
        return `<line x1="${left}" x2="${right}" y1="${y}" y2="${y}" stroke="#e9eef8" stroke-width="1" />
                <text x="${left - 8}" y="${y + 3}" text-anchor="end" font-size="9" fill="#94a3b8">${tick}</text>`;
    }).join('');

    const bars = rows.map((row, index) => {
        const value = Math.max(0, Math.min(100, Number(row.value) || 0));
        const barHeight = (value / 100) * chartHeight;
        const x = left + index * slot + (slot - barWidth) / 2;
        const y = bottom - barHeight;
        const color = colorFor(value);
        return `
            <rect x="${x}" y="${y}" width="${barWidth}" height="${Math.max(barHeight, 2)}" rx="6" fill="${color}">
                <title>${escapeHtml(row.label)}: ${value}/100</title>
            </rect>
            <text x="${x + barWidth / 2}" y="${y - 6}" text-anchor="middle" font-size="11" font-weight="800" fill="#14324f">${value}</text>
            <text x="${x + barWidth / 2}" y="${bottom + 18}" text-anchor="middle" font-size="10" fill="#7485b2">${escapeHtml(row.label)}</text>
        `;
    }).join('');

    return `<svg viewBox="0 0 ${width} ${height}" role="img" aria-label="Performance score trend">${gridLines}${bars}</svg>`;
}

function performanceChartStatus(value) {
    if (value >= 80) return { label: 'Strong', color: '#16a34a', bg: '#e7f8ee' };
    if (value >= 60) return { label: 'On Track', color: '#b7791f', bg: '#fff6e0' };
    return { label: 'Needs Attention', color: '#d6293e', bg: '#fdeaea' };
}

async function loadDashboardPerformanceChart(staffRow) {
    const container = document.getElementById('performanceChartCard');
    if (!container) return;

    try {
        const { data, error } = await supabaseClient
            .from('appraisals')
            .select('*')
            .eq('staff_id', staffRow.id)
            .order('created_at', { ascending: true });

        if (error) throw error;
        const rows = data || [];

        if (!rows.length) {
            container.innerHTML = '<div class="empty-panel-note">No performance history yet. Scores appear here once an appraisal cycle is completed.</div>';
            return;
        }

        if (!window.StaffPerformanceSummary) {
            container.innerHTML = '<div class="empty-panel-note">Performance chart is unavailable right now.</div>';
            return;
        }

        const withSummary = await window.StaffPerformanceSummary.attach(supabaseClient, staffRow, rows);
        const chartRows = withSummary
            .filter((row) => ['completed', 'approved'].includes(String(row.status || '').toLowerCase()))
            .filter((row) => row.performanceSummary?.total != null && Number.isFinite(Number(row.performanceSummary.total)))
            .slice(-6)
            .map((row) => ({ label: getQuarterLabel(row.created_at), value: Number(row.performanceSummary.total) }));

        if (!chartRows.length) {
            container.innerHTML = '<div class="empty-panel-note">Performance scores are not available yet. They appear once an appraisal cycle is completed.</div>';
            return;
        }

        const latest = chartRows[chartRows.length - 1];
        const status = performanceChartStatus(latest.value);
        const svg = await renderPerformanceChartSvg(chartRows);

        container.innerHTML = `
            <div class="performance-chart-summary">
                <span>Latest score</span>
                <strong>${latest.value}/100</strong>
                <span class="performance-chart-status" style="background:${status.bg}; color:${status.color};">${status.label}</span>
            </div>
            <div class="performance-chart-svg">${svg}</div>
        `;
    } catch (e) {
        console.warn('Performance chart warning:', e);
        container.innerHTML = '<div class="empty-panel-note">Unable to load performance chart.</div>';
    }
}

async function loadDashboardPayslip(staffRow) {
    const monthEl = document.getElementById('latestPayslipMonth');
    const labelEl = document.getElementById('latestPayslipLabel');
    if (!monthEl) return;

    try {
        const { data, error } = await supabaseClient
            .from('payslips')
            .select('month, year, generated_at')
            .eq('staff_id', staffRow.id)
            .order('year', { ascending: false })
            .order('month', { ascending: false })
            .limit(1);

        if (error) throw error;
        const row = (data || [])[0];

        if (!row) {
            monthEl.textContent = '-';
            if (labelEl) labelEl.textContent = 'no payslip issued yet';
            return;
        }

        const monthName = new Date(Number(row.year), Math.max(0, Number(row.month) - 1), 1)
            .toLocaleDateString('en-US', { month: 'short' });
        monthEl.textContent = `${monthName} ${row.year}`;
        if (labelEl) labelEl.textContent = formatDashboardDate(row.generated_at);
    } catch (e) {
        console.warn('Payslip summary warning:', e);
        monthEl.textContent = '-';
        if (labelEl) labelEl.textContent = 'unable to load payslip';
    }
}

async function loadDashboardNotifications(staffRow) {
    try {
        const email = String(window.userEmail || staffRow.email || '').trim().toLowerCase();
        const badgeEl = window.HRDashboardActivity?.ownsBadge ? null : document.getElementById('notificationBadge');
        const announcementsList = document.getElementById('announcementsList');
        
        if (!email) {
            if (badgeEl) badgeEl.classList.add('is-hidden');
            if (announcementsList) announcementsList.innerHTML = '<div class="empty-panel-note">No recent announcements.</div>';
            return;
        }

        let notificationResult = await supabaseClient
            .from('notifications')
            .select('id, title, message, created_at, is_read, link, template_key')
            .eq('recipient_email', email)
            .order('created_at', { ascending: false })
            .limit(6);

        if (notificationResult.error && notificationResult.error.code === '42703') {
            notificationResult = await supabaseClient
                .from('notifications')
                .select('id, title, message, created_at, is_read')
                .eq('recipient_email', email)
                .order('created_at', { ascending: false })
                .limit(6);
        }

        const { data, error } = notificationResult;
        if (error) throw error;
        const rows = data || [];

        if (badgeEl) {
            const unreadCount = rows.filter((row) => row.is_read === false).length;
            badgeEl.textContent = String(unreadCount);
            badgeEl.classList.toggle('is-hidden', unreadCount <= 0);
        }

        if (announcementsList) {
            if (!rows.length) {
                announcementsList.innerHTML = '<div class="empty-panel-note">No recent announcements.</div>';
            } else {
                announcementsList.innerHTML = rows.slice(0, 3).map((row, index) => `
                    <div class="announcement-item clickable ${!row.is_read ? 'is-unread' : ''}" data-notification-index="${index}">
                        <div class="announcement-main">
                            <div class="announcement-title-row">
                                <strong>${escapeHtml(row.title || 'Announcement')}</strong>
                                <span class="announcement-date">${formatDashboardDate(row.created_at)}</span>
                            </div>
                            <span class="announcement-message">${escapeHtml(String(row.message || '').trim() || 'No additional details.')}</span>
                        </div>
                        ${!row.is_read ? '<span class="announcement-unread-dot" aria-label="Unread"></span>' : ''}
                    </div>
                `).join('');

                announcementsList.querySelectorAll('.announcement-item').forEach(el => {
                    el.addEventListener('click', async function() {
                        const row = rows[Number(this.dataset.notificationIndex)];
                        if (!row) return;

                        try {
                            await supabaseClient
                                .from('notifications')
                                .update({ is_read: true })
                                .eq('id', row.id);
                        } catch (e) { console.warn('Mark read error:', e); }

                        if (window.routeStaffNotificationToModal) {
                            window.routeStaffNotificationToModal(row);
                        } else if (row.link) {
                            window.location.href = row.link;
                        } else if (window.staffToast) {
                            window.staffToast('Announcement opened', 'info');
                        }
                    });
                });
            }
        }

    } catch (e) {
        console.warn('Notifications warning:', e);
        const badgeEl = window.HRDashboardActivity?.ownsBadge ? null : document.getElementById('notificationBadge');
        if (badgeEl) badgeEl.classList.add('is-hidden');
        renderSimpleEmptyState('announcementsList', 'Announcements are unavailable right now.');
    }
}

// ============= PROFILE MODAL WITH SUBTABS =============

function ensureProfileModal() {
    let modal = document.getElementById('profileModal');
    if (modal) return modal;

    modal = document.createElement('div');
    modal.id = 'profileModal';
    modal.className = 'modal';
    modal.innerHTML = `
        <div class="modal-content profile-modal-shell">
            <div class="modal-header">
                <h2>Staff Profile</h2>
                <span class="close-modal" data-close="profileModal">&times;</span>
            </div>
            <div class="modal-body profile-modal-body" id="profileDetails">
                <div class="loading-message">Loading profile...</div>
            </div>
        </div>
    `;
    document.body.appendChild(modal);
    
    modal.querySelector('.close-modal').addEventListener('click', () => {
        modal.style.display = 'none';
        modal.classList.remove('is-open');
    });
    
    modal.addEventListener('click', function(e) {
        if (e.target === this) e.stopPropagation();
    });
    
    return modal;
}

function setupStaffDashboardModalClose() {
    if (window.__staffDashboardModalCloseDelegated) return;
    window.__staffDashboardModalCloseDelegated = true;

    document.addEventListener('click', function(event) {
        const target = event.target instanceof Element ? event.target : event.target?.parentElement;
        const closeBtn = target?.closest('.close-modal, [data-close]');
        if (!closeBtn) return;

        const targetId = closeBtn.dataset.close;
        const modal = targetId ? document.getElementById(targetId) : closeBtn.closest('.modal');
        if (!modal) return;

        event.preventDefault();
        event.stopPropagation();
        modal.style.display = 'none';
        modal.classList.remove('is-open');
    }, true);
}

setupStaffDashboardModalClose();

function getProfileGroups(staff) {
    function calculateAge(dob) {
        if (!dob) return '-';
        const birthDate = new Date(dob);
        if (isNaN(birthDate.getTime())) return '-';
        const today = new Date();
        let age = today.getFullYear() - birthDate.getFullYear();
        const m = today.getMonth() - birthDate.getMonth();
        if (m < 0 || (m === 0 && today.getDate() < birthDate.getDate())) {
            age--;
        }
        return age;
    }

    function calculateService(employmentDate) {
        if (!employmentDate) return '-';
        const start = new Date(employmentDate);
        if (isNaN(start.getTime())) return '-';
        const today = new Date();
        let years = today.getFullYear() - start.getFullYear();
        let months = today.getMonth() - start.getMonth();
        if (months < 0) {
            years--;
            months += 12;
        }
        return `${years}y ${months}m`;
    }

    const dob = staff?.date_of_birth || staff?.dob || staff?.birthday || null;
    const age = dob ? calculateAge(dob) : '-';
    const employmentDate = staff?.employment_date || staff?.date_employed || null;
    const serviceLength = employmentDate ? calculateService(employmentDate) : '-';

    const fullName = [staff?.other_names, staff?.surname, staff?.name]
        .filter(Boolean)
        .join(' ') || staff?.name || '-';

    const groups = {
        'Employment': {
            icon: '💼',
            fields: [
                { label: 'Staff Number', value: staff?.employee_id || staff?.staff_number || '-' },
                { label: 'Job Title', value: staff?.job_title || staff?.role || '-' },
                { label: 'Pay Grade', value: staff?.pay_grade || '-' },
                { label: 'Pay Group', value: staff?.paygroup || '-' },
                { label: 'Employment Type', value: staff?.employment_type || '-' },
                { label: 'Employment Date', value: employmentDate ? formatDashboardDate(employmentDate) : '-' },
                { label: 'Effective Date', value: staff?.effective_date ? formatDashboardDate(staff.effective_date) : '-' },
                { label: 'Reporting To', value: staff?.reporting_to || '-' },
                { label: 'Location', value: staff?.location || '-' },
                { label: 'File Number', value: staff?.file_number || '-' },
                { label: 'Length of Service', value: serviceLength },
                { label: 'Years Left in Service', value: staff?.years_left_in_service || '-' },
            ]
        },
        'Personal': {
            icon: '👤',
            fields: [
                { label: 'Full Name', value: fullName },
                { label: 'Maiden Surname', value: staff?.maiden_surname || '-' },
                { label: 'Gender', value: staff?.gender || '-' },
                { label: 'Date of Birth', value: dob ? formatDashboardDate(dob) : '-' },
                { label: 'Age', value: age },
                { label: 'Marital Status', value: staff?.marital_status || '-' },
                { label: 'Religion', value: staff?.religion || '-' },
                { label: 'Title', value: staff?.title || '-' },
                { label: 'Contact Address', value: staff?.contact_address || staff?.address || '-' },
                { label: 'Phone Number', value: staff?.phone_number || staff?.phone || '-' },
                { label: 'Email', value: staff?.email || '-' },
                { label: 'Local Govt. Area', value: staff?.local_govt_area || '-' },
                { label: 'State of Origin', value: staff?.state_of_origin || '-' },
                { label: 'Town of Origin', value: staff?.town_of_origin || '-' },
            ]
        },
        'Banking & Finance': {
            icon: '🏦',
            fields: [
                { label: 'Bank', value: staff?.bank || '-' },
                { label: 'Bank Sort Code', value: staff?.bank_sort_code || '-' },
                { label: 'Bank Code', value: staff?.bank_code || '-' },
                { label: 'Account Number', value: staff?.account_number || '-' },
                { label: 'BVN', value: staff?.bvn || '-' },
                { label: 'Tax Number', value: staff?.tax_number || '-' },
                { label: 'PFA', value: staff?.pfa || '-' },
                { label: 'PFA Name', value: staff?.pfa_name || '-' },
                { label: 'Pension Employer Code', value: staff?.pension_employer_code || '-' },
                { label: 'NHF Employer Code', value: staff?.nhf_employer_code || '-' },
                { label: 'NHF Number', value: staff?.nhf_number || '-' },
                { label: 'NSITF Employer Code', value: staff?.nsitf_employer_code || '-' },
                { label: 'NIN', value: staff?.nin || '-' },
            ]
        },
        'Next of Kin': {
            icon: '👨‍👩‍👦',
            fields: [
                { label: 'Kin Name', value: staff?.kin_name || '-' },
                { label: 'Kin Relationship', value: staff?.kin_relationship || '-' },
                { label: 'Kin Phone Number', value: staff?.kin_phone_number || '-' },
                { label: 'Kin Email', value: staff?.kin_email || '-' },
                { label: 'Kin Address', value: staff?.kin_address || '-' },
            ]
        },
        'Dependants': {
            icon: '👶',
            fields: [
                { label: 'First Dependant Name', value: staff?.first_dependant_name || '-' },
                { label: 'First Dependant Relationship', value: staff?.first_dependant_relationship || '-' },
                { label: 'Number of Children', value: staff?.no_of_children || staff?.number_of_children || '-' },
                { label: 'Number of Dependants', value: staff?.no_of_dependants || staff?.number_of_dependants || '-' },
            ]
        },
        'Education': {
            icon: '🎓',
            fields: [
                { label: 'Educational Grade', value: staff?.educational_grade || '-' },
                { label: 'Institution', value: staff?.institution || '-' },
                { label: 'Institution Type', value: staff?.institutiontype || staff?.institution_type || '-' },
                { label: 'Qualifications', value: staff?.qualifications || '-' },
                { label: 'Second Educational Course', value: staff?.second_educational_course || '-' },
                { label: 'Second Educational Qualification', value: staff?.second_educational_qualification || '-' },
                { label: 'Year of Qualification', value: staff?.year_of_qualification || '-' },
            ]
        },
        'Appraisal': {
            icon: '📊',
            fields: [
                { label: 'Attached Appraisal Form', value: staff?.attached_appraisal_form || '-' },
                { label: 'Confirmation Date', value: staff?.confirmation_date ? formatDashboardDate(staff.confirmation_date) : '-' },
                { label: 'Confirmation Status', value: staff?.confirmation_status || '-' },
                { label: 'Month Captured', value: staff?.month_captured || '-' },
            ]
        },
        'Disengagement': {
            icon: '🚪',
            fields: [
                { label: 'Disengagement Date', value: staff?.disengagement_date ? formatDashboardDate(staff.disengagement_date) : 'Still Active' },
            ]
        }
    };

    const filteredGroups = {};
    for (const [key, group] of Object.entries(groups)) {
        if (key === 'Employment' || key === 'Personal' || key === 'Banking & Finance') {
            filteredGroups[key] = group;
            continue;
        }
        const hasValue = group.fields.some(f => f.value && f.value !== '-');
        if (hasValue) {
            filteredGroups[key] = group;
        }
    }

    return filteredGroups;
}

function renderProfileWithTabs(staff, organizationName) {
    const groups = getProfileGroups(staff);
    const groupNames = Object.keys(groups);
    
    if (!groupNames.length) {
        return `
            <div class="empty-panel-note" style="padding: 40px; text-align: center; color: #7485b2;">
                No profile information available.
            </div>
        `;
    }

    let tabsHtml = '<div class="profile-tabs">';
    groupNames.forEach((name, index) => {
        const group = groups[name];
        const activeClass = index === 0 ? 'active' : '';
        tabsHtml += `
            <button type="button" class="profile-tab-btn ${activeClass}" data-profile-tab="${index}" data-index="${index}">
                <span class="tab-icon">${group.icon}</span>
                ${name}
            </button>
        `;
    });
    tabsHtml += '</div>';

    let panelsHtml = '<div class="profile-tab-panels">';
    groupNames.forEach((name, index) => {
        const group = groups[name];
        const activeClass = index === 0 ? 'active' : '';
        
        let fieldsHtml = '';
        group.fields.forEach(field => {
            const value = field.value || '-';
            const isEmpty = value === '-' || value === '' || value == null;
            fieldsHtml += `
                <div class="profile-field-item">
                    <span class="field-label">${field.label}</span>
                    <span class="field-value${isEmpty ? ' is-empty' : ''}">${isEmpty ? '-' : value}</span>
                </div>
            `;
        });

        panelsHtml += `
            <div class="profile-tab-panel ${activeClass}" data-profile-panel="${index}">
                <div class="profile-fields-grid">
                    ${fieldsHtml}
                </div>
            </div>
        `;
    });
    panelsHtml += '</div>';

    const initials = getInitials(staff?.name);
    const fullName = staffDisplayName(staff, window.firebaseAuth?.currentUser);
    const role = staff?.role || 'Employee';
    const orgName = organizationName || 'Company';
    const employeeId = staff?.employee_id || staff?.staff_number || '';

    return `
        <div class="profile-header">
            <div class="profile-avatar-large">${initials}</div>
            <div class="profile-header-info">
                <h3>${fullName}</h3>
                <p>${role} · ${orgName}</p>
                ${employeeId ? `<span class="profile-id-badge">${employeeId}</span>` : ''}
            </div>
        </div>
        ${tabsHtml}
        ${panelsHtml}
    `;
}

async function loadProfileStaffRecord() {
    try {
        const client = await ensureSupabaseClient();
        if (!client) throw new Error('Unable to connect to the server.');

        const { data: { session } } = await client.auth.getSession();
        const email = session?.user?.email;
        if (!email) throw new Error('No signed-in staff account found.');

        const { data, error } = await client
            .from('staff')
            .select('*')
            .eq('email', email)
            .maybeSingle();

        if (error) throw error;
        if (!data) throw new Error('Staff profile not found.');

        window.currentStaff = data;
        return data;
    } catch (err) {
        console.error('Load profile error:', err);
        throw err;
    }
}

function activateDashboardProfileTab(body, tab) {
    if (!body || !tab) return;
    const tabBtns = body.querySelectorAll('.profile-tab-btn');
    const panels = body.querySelectorAll('.profile-tab-panel');

    tabBtns.forEach(btn => btn.classList.remove('active'));
    panels.forEach(panel => panel.classList.remove('active'));
    tab.classList.add('active');

    const panelId = tab.getAttribute('data-profile-tab');
    const targetPanel = body.querySelector(`.profile-tab-panel[data-profile-panel="${panelId}"]`);
    if (targetPanel) targetPanel.classList.add('active');
}

function bindDashboardProfileTabs(body) {
    if (!body) return;
    body.querySelectorAll('.profile-tab-btn').forEach((btn) => {
        if (btn.dataset.profileTabBound === 'true') return;
        btn.dataset.profileTabBound = 'true';
        btn.addEventListener('click', function() {
            activateDashboardProfileTab(body, this);
        });
    });

    if (!body.querySelector('.profile-tab-btn.active')) {
        activateDashboardProfileTab(body, body.querySelector('.profile-tab-btn'));
    }
}

// ============= MODAL FUNCTIONS =============

function ensureLeaveOverviewModal() {
    let modal = document.getElementById('leaveOverviewModal');
    if (modal) return modal;

    modal = document.createElement('div');
    modal.id = 'leaveOverviewModal';
    modal.className = 'modal';
    modal.innerHTML = `
        <div class="modal-content leave-overview-shell">
            <div class="modal-header">
                <h2>Leave Overview</h2>
                <span class="close-modal" data-close="leaveOverviewModal">&times;</span>
            </div>
            <div class="modal-body" id="leaveOverviewBody">
                <div class="loading-message">Loading leave details...</div>
            </div>
        </div>
    `;
    document.body.appendChild(modal);
    
    modal.querySelector('.close-modal').addEventListener('click', () => {
        modal.style.display = 'none';
    });
    
    return modal;
}

async function openLeaveOverviewModal() {
    const modal = ensureLeaveOverviewModal();
    const body = document.getElementById('leaveOverviewBody');
    modal.style.display = 'block';
    modal.classList.add('is-open');
    
    if (body) {
        body.innerHTML = '<div class="loading-message">Loading leave details...</div>';
    }

    try {
        const staff = window.currentStaff;
        if (!staff) {
            body.innerHTML = '<div class="empty-panel-note">Unable to load leave details.</div>';
            return;
        }

        const { data: leaves, error } = await supabaseClient
            .from('leave_requests')
            .select('*')
            .eq('staff_id', staff.id)
            .order('created_at', { ascending: false });

        if (error) throw error;

        const currentYear = new Date().getFullYear();
        let entitlementResult = await supabaseClient
            .from('leave_entitlements')
            .select('leave_type, total_days, payroll_level_id')
            .eq('organization_id', staff.organization_id)
            .eq('year', currentYear);

        if (entitlementResult.error && (/payroll_level_id/i.test(entitlementResult.error.message || '') || entitlementResult.error.code === '42703')) {
            entitlementResult = await supabaseClient
                .from('leave_entitlements')
                .select('leave_type, total_days')
                .eq('organization_id', staff.organization_id)
                .eq('year', currentYear);
        }

        const entitlements = entitlementResult.data || [];

        const balanceMap = {};
        getEffectiveLeaveEntitlements(entitlements || [], staff).forEach(ent => {
            const type = normalizeLeaveType(ent.leave_type) || ent.leave_type;
            balanceMap[type] = Number(ent.total_days || 0);
        });

        const usedMap = {};
        (leaves || []).filter(l => l.status === 'approved').forEach(leave => {
            const type = normalizeLeaveType(leave.leave_type) || leave.leave_type || 'Annual';
            const days = calcWeekdayLeaveDays(leave.start_date, leave.end_date);
            usedMap[type] = (usedMap[type] || 0) + days;
        });

        let html = `
            <div style="padding: 10px 0 16px;">
                <h3 style="color: #1f3f95; font-size: 16px; margin: 0 0 12px;">Leave Balance</h3>
                <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(140px, 1fr)); gap: 10px; margin-bottom: 20px;">
        `;

        for (const [type, total] of Object.entries(balanceMap)) {
            const used = usedMap[type] || 0;
            const remaining = Math.max(total - used, 0);
            html += `
                <div style="background: #16a34a; color: #fff; padding: 14px; border-radius: 8px; text-align: center;">
                    <div style="font-size: 22px; font-weight: 800;">${remaining}</div>
                    <div style="font-size: 10px; opacity: 0.8;">${type} (${used} used)</div>
                </div>
            `;
        }

        html += `</div>`;

        html += `
            <h3 style="color: #1f3f95; font-size: 16px; margin: 0 0 12px;">Leave History</h3>
            <div style="overflow-x: auto; border-radius: 8px; border: 1px solid #e5edf8;">
                <table style="width: 100%; border-collapse: collapse; font-size: 12px;">
                    <thead>
                        <tr style="background: #dceafa;">
                            <th style="padding: 10px 12px; text-align: left;">Type</th>
                            <th style="padding: 10px 12px; text-align: left;">Start</th>
                            <th style="padding: 10px 12px; text-align: left;">End</th>
                            <th style="padding: 10px 12px; text-align: left;">Days</th>
                            <th style="padding: 10px 12px; text-align: left;">Status</th>
                        </tr>
                    </thead>
                    <tbody>
        `;

        if (!leaves || leaves.length === 0) {
            html += `<tr><td colspan="5" style="padding: 20px; text-align: center; color: #7485b2;">No leave requests yet.</td></tr>`;
        } else {
            leaves.slice(0, 10).forEach(leave => {
                const status = String(leave.status || 'pending').replace(/_/g, ' ');
                const statusColor = status === 'approved' ? '#22b36b' : status === 'rejected' ? '#e74c3c' : '#ff9a28';
                html += `
                    <tr style="border-bottom: 1px solid #edf2fb;">
                        <td style="padding: 10px 12px;">${leave.leave_type || 'Annual'}</td>
                        <td style="padding: 10px 12px;">${formatDashboardDate(leave.start_date)}</td>
                        <td style="padding: 10px 12px;">${formatDashboardDate(leave.end_date)}</td>
                        <td style="padding: 10px 12px;">${calcWeekdayLeaveDays(leave.start_date, leave.end_date) || '-'}</td>
                        <td style="padding: 10px 12px;"><span style="background: ${statusColor}20; color: ${statusColor}; padding: 2px 10px; border-radius: 12px; font-size: 10px; font-weight: 600;">${status}</span></td>
                    </tr>
                `;
            });
        }

        html += `
                    </tbody>
                </table>
            </div>
            <div style="margin-top: 12px; text-align: right;">
                <button onclick="window.location.href='staff-leave.html'" style="padding: 8px 16px; background: #16a34a; color: #fff; border: none; border-radius: 6px; cursor: pointer; font-size: 12px; font-weight: 600;">View All</button>
            </div>
        </div>`;

        body.innerHTML = html;

    } catch (e) {
        console.warn('Leave overview error:', e);
        body.innerHTML = '<div class="empty-panel-note" style="color:#b42318;">Unable to load leave details.</div>';
    }
}

function ensurePerformanceModal() {
    let modal = document.getElementById('performanceModal');
    if (modal) return modal;

    modal = document.createElement('div');
    modal.id = 'performanceModal';
    modal.className = 'modal';
    modal.innerHTML = `
        <div class="modal-content performance-overview-shell">
            <div class="modal-header">
                <h2>Performance Overview</h2>
                <span class="close-modal" data-close="performanceModal">&times;</span>
            </div>
            <div class="modal-body" id="performanceBody">
                <div class="loading-message">Loading performance details...</div>
            </div>
        </div>
    `;
    document.body.appendChild(modal);
    
    modal.querySelector('.close-modal').addEventListener('click', () => {
        modal.style.display = 'none';
    });
    
    return modal;
}

async function openPerformanceModal() {
    const modal = ensurePerformanceModal();
    const body = document.getElementById('performanceBody');
    modal.style.display = 'block';
    modal.classList.add('is-open');
    
    if (body) {
        body.innerHTML = '<div class="loading-message">Loading performance details...</div>';
    }

    try {
        const staff = window.currentStaff;
        if (!staff) {
            body.innerHTML = '<div class="empty-panel-note">Unable to load performance details.</div>';
            return;
        }

        const { data: appraisals, error } = await supabaseClient
            .from('appraisals')
            .select('*')
            .eq('staff_id', staff.id)
            .order('created_at', { ascending: false });

        if (error) throw error;

        let html = `
            <div style="padding: 10px 0 16px;">
                <h3 style="color: #1f3f95; font-size: 16px; margin: 0 0 12px;">My Performance</h3>
        `;

        if (!appraisals || appraisals.length === 0) {
            html += `<div class="empty-panel-note" style="padding: 20px; text-align: center;">No performance appraisals yet.</div>`;
        } else {
            html += `
                <div style="overflow-x: auto; border-radius: 8px; border: 1px solid #e5edf8;">
                    <table style="width: 100%; border-collapse: collapse; font-size: 12px;">
                        <thead>
                            <tr style="background: #dceafa;">
                                <th style="padding: 10px 12px; text-align: left;">Period</th>
                                <th style="padding: 10px 12px; text-align: left;">Status</th>
                                <th style="padding: 10px 12px; text-align: left;">Score</th>
                            </tr>
                        </thead>
                        <tbody>
            `;

            appraisals.slice(0, 10).forEach(appraisal => {
                const period = getQuarterLabel(appraisal.created_at);
                const status = String(appraisal.status || 'pending').replace(/_/g, ' ');
                const statusColor = status === 'completed' || status === 'approved' ? '#22b36b' : status === 'rejected' ? '#e74c3c' : '#ff9a28';
                
                const aggregate = window.HRAppraisalScoring.aggregateRows(appraisal);
                const score = aggregate === null ? 'N/A' : `${aggregate}/100`;

                html += `
                    <tr style="border-bottom: 1px solid #edf2fb;">
                        <td style="padding: 10px 12px;">${period}</td>
                        <td style="padding: 10px 12px;"><span style="background: ${statusColor}20; color: ${statusColor}; padding: 2px 10px; border-radius: 12px; font-size: 10px; font-weight: 600;">${status}</span></td>
                        <td style="padding: 10px 12px; font-weight: 600;">${score}</td>
                    </tr>
                `;
            });

            html += `
                        </tbody>
                    </table>
                </div>
            `;
        }

        html += `
            <div style="margin-top: 12px; text-align: right;">
                <button onclick="window.location.href='staff-appraisal.html'" style="padding: 8px 16px; background: #16a34a; color: #fff; border: none; border-radius: 6px; cursor: pointer; font-size: 12px; font-weight: 600;">View All</button>
            </div>
        </div>`;

        body.innerHTML = html;

    } catch (e) {
        console.warn('Performance modal error:', e);
        body.innerHTML = '<div class="empty-panel-note" style="color:#b42318;">Unable to load performance details.</div>';
    }
}

function getCurrentKpiPeriod(now = new Date()) {
    if (window.HRHubKpi?.currentQuarterPeriod) {
        return window.HRHubKpi.currentQuarterPeriod(now);
    }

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

async function loadStaffKpiRows(staffId, period = getCurrentKpiPeriod()) {
    let { data: currentRows, error } = await supabaseClient
        .from('staff_kpi_progress')
        .select('*')
        .eq('staff_id', staffId)
        .lte('period_start', period.periodEnd)
        .gte('period_end', period.periodStart)
        .order('parameter_name', { ascending: true });

    if (error && error.code !== 'PGRST205') throw error;
    const visibleCurrentRows = (currentRows || []).filter(row => !isDashboardDepositKpiRow(row));
    if (visibleCurrentRows.length) {
        return { rows: visibleCurrentRows, period, usedFallback: false };
    }

    const { data: fallbackRows, error: fallbackError } = await supabaseClient
        .from('staff_kpi_progress')
        .select('*')
        .eq('staff_id', staffId)
        .order('created_at', { ascending: false });

    if (fallbackError && fallbackError.code !== 'PGRST205') throw fallbackError;

    const openRows = (fallbackRows || []).filter(row => {
        if (isDashboardDepositKpiRow(row)) return false;
        const status = String(row.status || 'active').toLowerCase();
        return !['achieved', 'missed', 'closed', 'cancelled'].includes(status);
    });

    return {
        rows: openRows.length ? openRows : (fallbackRows || []).filter(row => !isDashboardDepositKpiRow(row)),
        period: {
            ...period,
            quarterLabel: openRows.length ? 'Active KPI Goals' : 'All KPI Goals'
        },
        usedFallback: true
    };
}

async function loadStaffDepositRows(staffId, period = getCurrentKpiPeriod()) {
    let { data: currentRows, error } = await supabaseClient
        .from('staff_kpi_progress')
        .select('*')
        .eq('staff_id', staffId)
        .lte('period_start', period.periodEnd)
        .gte('period_end', period.periodStart)
        .order('parameter_name', { ascending: true });

    if (error && error.code !== 'PGRST205') throw error;
    const depositCurrentRows = (currentRows || []).filter(isDashboardDepositKpiRow);
    if (depositCurrentRows.length) {
        return { rows: depositCurrentRows, period, usedFallback: false };
    }

    const { data: fallbackRows, error: fallbackError } = await supabaseClient
        .from('staff_kpi_progress')
        .select('*')
        .eq('staff_id', staffId)
        .order('created_at', { ascending: false });

    if (fallbackError && fallbackError.code !== 'PGRST205') throw fallbackError;

    const openRows = (fallbackRows || []).filter(row => {
        if (!isDashboardDepositKpiRow(row)) return false;
        const status = String(row.status || 'active').toLowerCase();
        return !['achieved', 'missed', 'closed', 'cancelled'].includes(status);
    });

    return {
        rows: openRows.length ? openRows : (fallbackRows || []).filter(isDashboardDepositKpiRow),
        period: {
            ...period,
            quarterLabel: openRows.length ? 'Active Deposit Targets' : 'All Deposit Targets'
        },
        usedFallback: true
    };
}

function isDashboardDepositKpiRow(row) {
    const measurementType = String(row?.measurement_type || '').toLowerCase();
    if (measurementType) return measurementType === 'deposits';
    const name = String(row?.parameter_name || '').toLowerCase();
    return /(deposit|mobiliz|mobilis|savings|liability)/.test(name);
}

function ensureKpiModal() {
    let modal = document.getElementById('kpiOverviewModal');
    if (modal) return modal;
    ensureKpiModalStyles();

    modal = document.createElement('div');
    modal.id = 'kpiOverviewModal';
    modal.className = 'modal';
    modal.innerHTML = `
        <div class="modal-content performance-overview-shell">
            <div class="modal-header">
                <h2>KPI</h2>
                <span class="close-modal" data-close="kpiOverviewModal">&times;</span>
            </div>
            <div class="modal-body" id="kpiOverviewBody">
                <div class="loading-message">Loading KPI goals...</div>
            </div>
        </div>
    `;

    document.body.appendChild(modal);
    modal.querySelector('.close-modal').addEventListener('click', () => {
        modal.style.display = 'none';
        modal.classList.remove('is-open');
    });

    return modal;
}

function ensureKpiModalStyles() {
    if (document.getElementById('kpiModalBoardStyles')) return;
    const style = document.createElement('style');
    style.id = 'kpiModalBoardStyles';
    style.textContent = `
        #kpiOverviewModal .performance-overview-shell {
            width: min(94vw, 860px);
            max-height: 88vh;
            overflow: hidden;
            border-radius: 18px;
        }
        #kpiOverviewModal #kpiOverviewBody {
            background: #f7fbff;
        }
        .kpi-modal-shell {
            display: grid;
            gap: 12px;
        }
        .kpi-modal-head {
            display: flex;
            justify-content: space-between;
            align-items: flex-start;
            gap: 12px;
            flex-wrap: wrap;
        }
        .kpi-modal-head h3 {
            margin: 0;
            color: #0f172a;
            font-size: 18px;
            font-weight: 900;
        }
        .kpi-modal-head p {
            margin: 6px 0 0;
            color: #52647a;
            font-size: 13px;
        }
        .kpi-modal-goal-count {
            padding: 8px 11px;
            border: 1px solid #dfe9f7;
            border-radius: 12px;
            background: #ffffff;
            color: #52647a;
            font-size: 12px;
            font-weight: 900;
        }
        .kpi-modal-stats {
            display: grid;
            grid-template-columns: repeat(4, minmax(0, 1fr));
            gap: 10px;
        }
        .kpi-modal-stat {
            border: 1px solid #e5edf8;
            border-radius: 13px;
            padding: 12px;
            background: #ffffff;
        }
        .kpi-modal-stat span {
            display: block;
            color: #667085;
            font-size: 10px;
            font-weight: 900;
            text-transform: uppercase;
            letter-spacing: 0.04em;
        }
        .kpi-modal-stat strong {
            display: block;
            margin-top: 5px;
            color: #0f172a;
            font-size: 20px;
            font-weight: 900;
        }
        .kpi-modal-tabs {
            display: flex;
            flex-wrap: wrap;
            gap: 8px;
            padding: 8px;
            border: 1px solid #e5edf8;
            border-radius: 14px;
            background: #ffffff;
        }
        .kpi-modal-tab {
            min-height: 36px;
            border: 1px solid #dbe7f3;
            border-radius: 10px;
            padding: 8px 11px;
            background: #ffffff;
            color: #16a34a;
            font: inherit;
            font-size: 12px;
            font-weight: 900;
            cursor: pointer;
        }
        .kpi-modal-tab.active {
            border-color: #16a34a;
            background: #16a34a;
            color: #ffffff;
        }
        .kpi-modal-tab span {
            display: inline-grid;
            place-items: center;
            min-width: 18px;
            height: 18px;
            margin-left: 5px;
            border-radius: 999px;
            padding: 0 5px;
            background: #eef5ff;
            color: inherit;
            font-size: 10px;
        }
        .kpi-modal-tab.active span {
            background: rgba(255,255,255,0.22);
        }
        .kpi-modal-board {
            display: grid;
            gap: 10px;
        }
        .kpi-modal-row {
            overflow: hidden;
            border: 1px solid #dfe9f7;
            border-radius: 16px;
            background: #ffffff;
            box-shadow: 0 12px 28px rgba(36, 63, 152, 0.08);
        }
        .kpi-modal-row-main {
            display: grid;
            grid-template-columns: minmax(0, 1.4fr) minmax(100px, 0.65fr) minmax(100px, 0.65fr) minmax(150px, 0.85fr);
            gap: 10px;
            align-items: center;
            padding: 13px 14px;
        }
        .kpi-modal-title strong {
            display: block;
            color: #0f172a;
            font-size: 14px;
            font-weight: 900;
            line-height: 1.25;
            overflow-wrap: anywhere;
        }
        .kpi-modal-title small,
        .kpi-modal-metric small {
            display: block;
            margin-top: 4px;
            color: #667085;
            font-size: 10px;
            font-weight: 900;
            text-transform: uppercase;
            letter-spacing: 0.04em;
        }
        .kpi-modal-status {
            display: inline-flex;
            width: max-content;
            margin-top: 7px;
            border-radius: 999px;
            padding: 5px 9px;
            font-size: 10px;
            font-weight: 900;
        }
        .kpi-modal-metric {
            min-width: 0;
            padding: 10px;
            border: 1px solid #e8eef8;
            border-radius: 12px;
            background: #f8fbff;
        }
        .kpi-modal-metric strong {
            display: block;
            margin-top: 4px;
            color: #0f172a;
            font-size: 14px;
            font-weight: 900;
            overflow-wrap: anywhere;
        }
        .kpi-modal-progress strong {
            display: block;
            color: #0f172a;
            font-size: 16px;
            font-weight: 900;
        }
        .kpi-modal-progress-bar {
            height: 9px;
            margin-top: 7px;
            overflow: hidden;
            border-radius: 999px;
            background: #e8eef8;
        }
        .kpi-modal-progress-bar span {
            display: block;
            height: 100%;
            border-radius: inherit;
        }
        .kpi-modal-update {
            border-top: 1px solid #e8eef8;
            background: #fbfdff;
        }
        .kpi-modal-update summary {
            padding: 10px 14px;
            color: #16a34a;
            font-size: 12px;
            font-weight: 900;
            cursor: pointer;
        }
        .kpi-modal-update-grid {
            display: grid;
            grid-template-columns: minmax(140px, 0.55fr) minmax(0, 1fr) auto;
            gap: 10px;
            align-items: end;
            padding: 0 14px 14px;
        }
        .kpi-modal-update label {
            display: grid;
            gap: 5px;
            color: #667085;
            font-size: 10px;
            font-weight: 900;
            text-transform: uppercase;
            letter-spacing: 0.04em;
        }
        .kpi-modal-update input,
        .kpi-modal-update textarea {
            width: 100%;
            border: 1px solid #cbd7ea;
            border-radius: 10px;
            padding: 10px;
            background: #ffffff;
            color: #0f172a;
            font-size: 13px;
            box-sizing: border-box;
        }
        .kpi-modal-update textarea {
            min-height: 42px;
            resize: vertical;
            text-transform: none;
            letter-spacing: 0;
            font-weight: 600;
        }
        .kpi-modal-save {
            min-height: 40px;
            border: 0;
            border-radius: 10px;
            padding: 10px 16px;
            background: linear-gradient(135deg,#16a34a,#15803d);
            color: #ffffff;
            font-weight: 900;
            cursor: pointer;
            box-shadow: 0 10px 20px rgba(36,63,152,0.18);
        }
        .kpi-modal-meta {
            display: flex;
            justify-content: space-between;
            gap: 10px;
            flex-wrap: wrap;
            padding: 9px 14px 12px;
            color: #667085;
            font-size: 11px;
            font-weight: 800;
        }
        .kpi-modal-note {
            margin: 0 14px 12px;
            padding: 9px 11px;
            border-left: 3px solid #16a34a;
            border-radius: 10px;
            background: #f3f7ff;
            color: #52647a;
            font-size: 12px;
        }
        @media (max-width: 760px) {
            .kpi-modal-stats {
                grid-template-columns: repeat(2, minmax(0, 1fr));
            }
            .kpi-modal-row-main,
            .kpi-modal-update-grid {
                grid-template-columns: 1fr;
            }
            .kpi-modal-tab {
                flex: 1 1 calc(50% - 8px);
            }
        }
    `;
    document.head.appendChild(style);
}

async function openKpiModal() {
    if (typeof window.openKpiWorkspaceModal === 'function') {
        return window.openKpiWorkspaceModal();
    }

    const modal = ensureKpiModal();
    const body = document.getElementById('kpiOverviewBody');

    modal.style.display = 'block';
    modal.classList.add('is-open');

    if (body) {
        body.innerHTML = '<div class="loading-message">Loading KPI goals...</div>';
    }

    try {
        const staff = window.currentStaff || await loadProfileStaffRecord();
        if (!staff) {
            if (body) body.innerHTML = '<div class="empty-panel-note">Unable to load KPI goals.</div>';
            return;
        }

        const { kpis, period } = await loadKpiGoalsForModal(staff);
        currentKpiModalRows = kpis || [];
        currentKpiModalPeriod = period;

        if (body) {
            body.innerHTML = renderKpiModalBody(currentKpiModalRows, currentKpiModalPeriod);
            attachKpiModalEventHandlers();
        }
    } catch (err) {
        console.warn('KPI modal error:', err);
        if (body) body.innerHTML = `<div class="empty-panel-note" style="color:#b42318;">Unable to load KPI goals.<br>${escapeHtml(err.message || String(err))}</div>`;
    }
}

async function loadKpiGoalsForModal(staff) {
    const period = getCurrentKpiPeriod();
    const { rows, period: displayPeriod } = await loadStaffKpiRows(staff.id, period);
    return { kpis: rows || [], period: displayPeriod };
}

function normalizeKpiModalStatus(status) {
    return String(status || 'active').trim().toLowerCase().replace(/\s+/g, '_');
}

function getKpiModalBuckets(kpis) {
    return {
        active: kpis.filter(kpi => ['active', 'reviewed'].includes(normalizeKpiModalStatus(kpi.status))),
        submitted: kpis.filter(kpi => ['submitted', 'pending_supervisor', 'pending_hr'].includes(normalizeKpiModalStatus(kpi.status))),
        completed: kpis.filter(kpi => ['achieved', 'missed', 'closed', 'cancelled'].includes(normalizeKpiModalStatus(kpi.status))),
        all: kpis
    };
}

function getKpiModalEmptyTitle(view) {
    if (view === 'submitted') return 'No submitted KPIs';
    if (view === 'completed') return 'No completed KPI history';
    if (view === 'all') return 'No KPIs assigned yet';
    return 'No active KPIs';
}

function getKpiModalEmptyHint(view) {
    if (view === 'submitted') return 'KPIs sent for supervisor or HR review will appear here.';
    if (view === 'completed') return 'Achieved and missed KPIs will appear here after HR closes them.';
    if (view === 'all') return 'Your KPIs will appear here once HR assigns them.';
    return 'KPIs you can update will appear here.';
}

function renderKpiModalBody(kpis, period) {
    if (!Array.isArray(kpis) || kpis.length === 0) {
        return `
            <div class="empty-panel-note" style="padding: 40px 20px; text-align: center;">
                <div style="font-size:16px; color:#0f172a; font-weight:600; margin-bottom:8px;">No KPIs for ${period.quarterLabel}</div>
                <div style="font-size:13px; color:#475569;">Your KPI goals have not been assigned yet for this quarter.</div>
                <div style="font-size:12px; color:#667085; margin-top:12px;">Contact your manager or HR to assign KPI goals.</div>
            </div>
        `;
    }

    const total = kpis.length;
    const achieved = kpis.filter((kpi) => String(kpi.status || '').toLowerCase() === 'achieved').length;
    const pending = kpis.filter((kpi) => ['pending_supervisor', 'pending_hr', 'submitted'].includes(String(kpi.status || '').toLowerCase())).length;
    const average = Math.round(kpis.reduce((sum, kpi) => sum + Number(calculateAchievement(kpi) || 0), 0) / Math.max(total, 1));
    const buckets = getKpiModalBuckets(kpis);
    const visibleRows = buckets[currentKpiModalView] || buckets.active;
    const tabButton = (view, label, count) => `
        <button type="button" data-kpi-modal-view="${view}" class="kpi-modal-tab ${currentKpiModalView === view ? 'active' : ''}">
            ${label} <span>${count}</span>
        </button>
    `;

    const cards = visibleRows.map((kpi) => {
        const target = `${escapeHtml(kpi.target_value || '-')}${kpi.target_unit ? ` ${escapeHtml(kpi.target_unit)}` : ''}`;
        const current = escapeHtml(kpi.current_value || '0');
        const achievement = calculateAchievement(kpi);
        const directionText = window.HRHubKpi?.directionLabel ? window.HRHubKpi.directionLabel(kpi.direction) : 'Higher is better';
        const statusText = escapeHtml(kpiStatusDisplay(kpi.status));
        const evidence = escapeHtml(kpi.evidence || '');
        const statusColor = (kpi.status || '').toLowerCase() === 'achieved'
            ? '#22b36b'
            : (kpi.status || '').toLowerCase() === 'missed'
                ? '#d62828'
                : '#ff9a28';
        const progressColor = achievement >= 100 ? '#22b36b' : achievement >= 50 ? '#ff9a28' : '#d62828';

        return `
            <article class="kpi-modal-row">
                <div class="kpi-modal-row-main">
                    <div class="kpi-modal-title">
                        <strong>${escapeHtml(kpi.parameter_name)}</strong>
                        ${kpi.description ? `<small>${escapeHtml(kpi.description)}</small>` : `<small>${escapeHtml(directionText)}</small>`}
                        <span class="kpi-modal-status" style="color:${statusColor}; background:${statusColor}20;">${statusText}</span>
                    </div>
                    <div class="kpi-modal-metric">
                        <small>Target</small>
                        <strong>${target}</strong>
                    </div>
                    <div class="kpi-modal-metric">
                        <small>Current</small>
                        <strong>${current}</strong>
                    </div>
                    <div class="kpi-modal-progress">
                        <strong>${achievement}%</strong>
                        <div class="kpi-modal-progress-bar">
                            <span style="width:${Math.min(achievement,100)}%; background:${progressColor};"></span>
                        </div>
                    </div>
                </div>
                <details class="kpi-modal-update">
                    <summary>Update progress</summary>
                    <div class="kpi-modal-update-grid">
                        <label>
                            Current value
                            <input type="text" value="" data-kpi-id="${escapeHtml(kpi.id)}" class="kpi-modal-current-input" />
                        </label>
                        <label>
                            Evidence / progress notes
                            <textarea data-kpi-evidence-id="${escapeHtml(kpi.id)}" placeholder="Add evidence, links, or progress notes for supervisor review">${evidence}</textarea>
                        </label>
                        <button type="button" data-kpi-save-id="${escapeHtml(kpi.id)}" class="kpi-modal-save">Submit</button>
                    </div>
                </details>
                <div class="kpi-modal-meta">
                    <span>Weight: ${kpi.weight || 0}%</span>
                    <span>${escapeHtml(directionText)}</span>
                    <span>${formatDate(kpi.period_start)} - ${formatDate(kpi.period_end)}</span>
                </div>
                ${kpi.notes ? `<div class="kpi-modal-note">${escapeHtml(kpi.notes)}</div>` : ''}
            </article>
        `;
    }).join('');
    const emptyView = !visibleRows.length ? `
        <div class="empty-panel-note" style="padding:28px 14px; text-align:center;">
            <div style="font-size:15px; color:#0f172a; font-weight:700; margin-bottom:7px;">${escapeHtml(getKpiModalEmptyTitle(currentKpiModalView))}</div>
            <div style="font-size:12px; color:#667085;">${escapeHtml(getKpiModalEmptyHint(currentKpiModalView))}</div>
        </div>
    ` : '';

    return `
      <div class="kpi-modal-shell">
         <div class="kpi-modal-head">
              <div>
                  <h3>${escapeHtml(period.quarterLabel)} KPI</h3>
                  <p>Track assigned KPIs, update progress, add evidence, and follow approval status.</p>
              </div>
              <div class="kpi-modal-goal-count">${kpis.length} goal${kpis.length === 1 ? '' : 's'}</div>
         </div>
         <div class="kpi-modal-stats">
             <div class="kpi-modal-stat"><span>Total KPIs</span><strong>${total}</strong></div>
             <div class="kpi-modal-stat"><span>Average Progress</span><strong>${average}%</strong></div>
             <div class="kpi-modal-stat"><span>Achieved</span><strong style="color:#22b36b;">${achieved}</strong></div>
             <div class="kpi-modal-stat"><span>Pending Approval</span><strong style="color:#ff9a28;">${pending}</strong></div>
         </div>
         <div class="kpi-modal-tabs">
             ${tabButton('active', 'Active', buckets.active.length)}
             ${tabButton('submitted', 'Submitted', buckets.submitted.length)}
             ${tabButton('completed', 'Completed', buckets.completed.length)}
             ${tabButton('all', 'All', buckets.all.length)}
         </div>
         ${emptyView}
         <div class="kpi-modal-board">${cards}</div>
      </div>
    `;
}

function attachKpiModalEventHandlers() {
    document.querySelectorAll('[data-kpi-modal-view]').forEach(button => {
        button.addEventListener('click', () => {
            currentKpiModalView = button.dataset.kpiModalView || 'active';
            const body = document.getElementById('kpiOverviewBody');
            if (!body || !currentKpiModalPeriod) return;
            body.innerHTML = renderKpiModalBody(currentKpiModalRows, currentKpiModalPeriod);
            attachKpiModalEventHandlers();
        });
    });

    document.querySelectorAll('[data-kpi-save-id]').forEach(button => {
        button.addEventListener('click', async () => {
            const kpiId = button.dataset.kpiSaveId;
            const input = document.querySelector(`.kpi-modal-current-input[data-kpi-id="${kpiId}"]`);
            const evidenceInput = document.querySelector(`[data-kpi-evidence-id="${kpiId}"]`);
            if (!input) return;

            const value = input.value.trim();
            const evidence = evidenceInput ? evidenceInput.value.trim() : '';
            button.disabled = true;
            const originalText = button.textContent;
            button.textContent = 'Saving...';

            try {
                await saveKpiCurrentValue(kpiId, value, evidence);
                await openKpiModal();
            } catch (err) {
                console.error('Error saving KPI progress:', err);
                staffShowError('Unable to save KPI progress.');
            } finally {
                button.disabled = false;
                button.textContent = originalText;
            }
        });
    });
}

async function saveKpiCurrentValue(id, currentValue, evidence = '') {
    if (!id) return;

    const value = currentValue === '' ? null : currentValue;
    if (value === null || value === undefined || String(value).trim() === '') {
        throw new Error('Enter the new progress value.');
    }

    const { data: row, error: rowError } = await supabaseClient
        .from('staff_kpi_progress')
        .select('id, staff_id, organization_id, current_value')
        .eq('id', id)
        .maybeSingle();
    if (rowError) throw rowError;
    if (!row?.id) throw new Error('KPI row could not be found.');

    const { error: submissionError } = await supabaseClient
        .from('kpi_progress_submissions')
        .insert({
            kpi_id: id,
            organization_id: row.organization_id || null,
            staff_id: row.staff_id,
            submitted_value: String(value),
            previous_value: row.current_value || '0',
            cumulative_value: buildKpiCumulativeValue(row.current_value, value),
            evidence,
            status: 'pending_supervisor',
            submitted_at: new Date().toISOString()
        });
    if (submissionError) throw submissionError;

    await updateKpiProgressWithFallback(id, {
        evidence,
        status: 'pending_supervisor',
        submitted_at: new Date().toISOString(),
        updated_at: new Date().toISOString()
    });
}

function buildKpiCumulativeValue(previousValue, submittedValue) {
    const previous = Number(previousValue || 0);
    const submitted = Number(submittedValue || 0);
    if (Number.isFinite(previous) && Number.isFinite(submitted)) {
        return String(Number((previous + submitted).toFixed(2)));
    }
    return String(submittedValue ?? '');
}

async function resolveKpiProgressStatus(id, currentValue) {
    if (currentValue === null || currentValue === undefined || String(currentValue).trim() === '') {
        return 'active';
    }

    let row = {};
    let result = await supabaseClient
        .from('staff_kpi_progress')
        .select('id, target_value, current_value, direction, status')
        .eq('id', id)
        .maybeSingle();

    if (result.error && result.error.code === '42703' && /direction/i.test(result.error.message || '')) {
        result = await supabaseClient
            .from('staff_kpi_progress')
            .select('id, target_value, current_value, status')
            .eq('id', id)
            .maybeSingle();
    }

    if (!result.error && result.data) row = result.data;

    const achievement = calculateAchievement({
        ...row,
        current_value: currentValue,
        direction: row.direction || 'higher_better',
        status: ''
    });

    return 'pending_supervisor';
}

async function updateKpiProgressWithFallback(id, updates) {
    let payload = { ...updates };

    for (let attempt = 0; attempt < 6; attempt += 1) {
        const { error } = await supabaseClient
            .from('staff_kpi_progress')
            .update(payload)
            .eq('id', id);

        if (!error) {
            if (Object.prototype.hasOwnProperty.call(payload, 'current_value')) {
                await verifyKpiProgressSaved(id, payload.current_value);
            }
            return;
        }

        if (error.code === '23514' && /status/i.test(error.message || '') && payload.status === 'pending_supervisor') {
            payload.status = 'submitted';
            continue;
        }

        const missingColumn = getMissingDbColumnName(error);

        if (!missingColumn || !Object.prototype.hasOwnProperty.call(payload, missingColumn)) {
            if (Object.keys(payload).length > 1 && Object.prototype.hasOwnProperty.call(payload, 'updated_at')) {
                delete payload.updated_at;
                continue;
            }
            throw error;
        }

        delete payload[missingColumn];
    }

    throw new Error('Unable to save KPI progress after retrying compatible fields.');
}

async function verifyKpiProgressSaved(id, expectedValue) {
    const { data, error } = await supabaseClient
        .from('staff_kpi_progress')
        .select('id, current_value')
        .eq('id', id)
        .maybeSingle();

    if (error) throw error;
    if (!data?.id) throw new Error('KPI progress was not saved. The KPI row could not be found after saving.');

    const expected = expectedValue === null || expectedValue === undefined ? '' : String(expectedValue);
    const actual = data.current_value === null || data.current_value === undefined ? '' : String(data.current_value);
    if (actual !== expected) throw new Error('KPI progress was not saved. Please check your access and try again.');
}

function getMissingDbColumnName(error) {
    if (!['PGRST204', '42703'].includes(String(error?.code || ''))) return '';
    const message = String(error?.message || error?.details || '');
    return message.match(/'([^']+)' column/)?.[1]
        || message.match(/column\s+(?:\w+\.)?("?)([a-zA-Z0-9_]+)\1\s+does not exist/i)?.[2]
        || '';
}

function calculateAchievement(kpi) {
    if (window.HRHubKpi?.calculateAchievement) {
        return window.HRHubKpi.calculateAchievement(kpi);
    }

    if (!kpi.target_value || !kpi.current_value) return 0;

    const target = parseFloat(kpi.target_value);
    const current = parseFloat(kpi.current_value);

    if (isNaN(target) || isNaN(current) || target === 0) return 0;

    return Math.min(Math.round((current / target) * 100), 100);
}

function kpiStatusDisplay(status) {
    const normalized = String(status || 'active').toLowerCase();
    if (normalized === 'pending_supervisor') return 'Pending Supervisor';
    if (normalized === 'pending_hr') return 'Pending HR';
    if (normalized === 'reviewed') return 'Supervisor Reviewed';
    return normalized.charAt(0).toUpperCase() + normalized.slice(1).replace(/_/g, ' ');
}

function formatDate(dateString) {
    if (!dateString) return '-';
    try {
        const d = new Date(dateString);
        return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
    } catch {
        return dateString;
    }
}

function escapeHtml(value) {
    return String(value || '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function getQuarterLabel(dateValue) {
    const d = dateValue ? new Date(dateValue) : new Date();
    if (isNaN(d.getTime())) return 'Current Period';
    const month = d.getMonth() + 1;
    const quarter = Math.ceil(month / 3);
    return `Q${quarter} ${d.getFullYear()}`;
}

function appraisalWeightedAverageFromRows(rows) {
    const safeRows = Array.isArray(rows) ? rows : [];
    if (!safeRows.length) return null;
    
    const values = safeRows
        .map(row => appraisalScoreFromRow(row))
        .filter(value => Number.isFinite(value) && value > 0);
    
    if (!values.length) return null;
    return Number((values.reduce((sum, value) => sum + value, 0) / values.length).toFixed(1));
}

function ensurePayslipModal() {
    let modal = document.getElementById('payslipOverviewModal');
    if (modal) return modal;

    modal = document.createElement('div');
    modal.id = 'payslipOverviewModal';
    modal.className = 'modal';
    modal.innerHTML = `
        <div class="modal-content payslip-overview-shell">
            <div class="modal-header">
                <h2>Payslip Overview</h2>
                <span class="close-modal" data-close="payslipOverviewModal">&times;</span>
            </div>
            <div class="modal-body" id="payslipOverviewBody">
                <div class="loading-message">Loading payslip details...</div>
            </div>
        </div>
    `;
    document.body.appendChild(modal);
    
    modal.querySelector('.close-modal').addEventListener('click', () => {
        modal.style.display = 'none';
    });
    
    return modal;
}

async function openPayslipModal() {
    if (typeof window.openStaffPayslipOverviewModal === 'function') {
        await window.openStaffPayslipOverviewModal();
        return;
    }

    const modal = ensurePayslipModal();
    const body = document.getElementById('payslipOverviewBody');
    modal.style.display = 'block';
    modal.classList.add('is-open');
    
    if (body) {
        body.innerHTML = '<div class="loading-message">Loading payslip details...</div>';
    }

    try {
        const staff = window.currentStaff;
        if (!staff) {
            body.innerHTML = '<div class="empty-panel-note">Unable to load payslip details.</div>';
            return;
        }

        const { data: payslips, error } = await supabaseClient
            .from('payslips')
            .select('*')
            .eq('staff_id', staff.id)
            .order('year', { ascending: false })
            .order('month', { ascending: false });

        if (error) {
            const fallbackResult = await supabaseClient
                .from('payslips')
                .select('*')
                .eq('staff_id', staff.id);
            
            if (fallbackResult.error) throw fallbackResult.error;
            var payslipsData = fallbackResult.data;
        } else {
            var payslipsData = payslips;
        }

        let html = `
            <div style="padding: 10px 0 16px;">
                <h3 style="color: #1f3f95; font-size: 16px; margin: 0 0 12px;">My Payslips</h3>
        `;

        if (!payslipsData || payslipsData.length === 0) {
            html += `<div class="empty-panel-note" style="padding: 20px; text-align: center;">No payslips available yet.</div>`;
        } else {
            html += `
                <div style="overflow-x: auto; border-radius: 8px; border: 1px solid #e5edf8;">
                    <table style="width: 100%; border-collapse: collapse; font-size: 12px;">
                        <thead>
                            <tr style="background: #dceafa;">
                                <th style="padding: 10px 12px; text-align: left;">Month</th>
                                <th style="padding: 10px 12px; text-align: left;">Year</th>
                                <th style="padding: 10px 12px; text-align: left;">Basic</th>
                                <th style="padding: 10px 12px; text-align: left;">Allowances</th>
                                <th style="padding: 10px 12px; text-align: left;">Deductions</th>
                                <th style="padding: 10px 12px; text-align: left;">Net Pay</th>
                            </tr>
                        </thead>
                        <tbody>
            `;

            const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
            payslipsData.slice(0, 10).forEach(slip => {
                const monthName = monthNames[Number(slip.month) - 1] || slip.month;
                html += `
                    <tr style="border-bottom: 1px solid #edf2fb;">
                        <td style="padding: 10px 12px; font-weight: 600;">${monthName}</td>
                        <td style="padding: 10px 12px;">${slip.year}</td>
                        <td style="padding: 10px 12px;">₦${Number(slip.basic_salary || 0).toLocaleString()}</td>
                        <td style="padding: 10px 12px;">₦${Number(slip.allowances_total || 0).toLocaleString()}</td>
                        <td style="padding: 10px 12px;">₦${Number(slip.deductions_total || 0).toLocaleString()}</td>
                        <td style="padding: 10px 12px; font-weight: 700; color: #22b36b;">₦${Number(slip.net_pay || 0).toLocaleString()}</td>
                    </tr>
                `;
            });

            html += `
                        </tbody>
                    </table>
                </div>
            `;
        }

        html += `
            <div style="margin-top: 12px; text-align: right;">
                <button onclick="if (window.openStaffPayslipOverviewModal) { window.openStaffPayslipOverviewModal(event); return false; }" style="padding: 8px 16px; background: #16a34a; color: #fff; border: none; border-radius: 6px; cursor: pointer; font-size: 12px; font-weight: 600;">View All</button>
            </div>
        </div>`;

        body.innerHTML = html;

    } catch (e) {
        console.warn('Payslip modal error:', e);
        body.innerHTML = '<div class="empty-panel-note" style="color:#b42318;">Unable to load payslip details.</div>';
    }
}

function ensureMessagesModal() {
    let modal = document.getElementById('messagesModal');
    if (modal) return modal;

    modal = document.createElement('div');
    modal.id = 'messagesModal';
    modal.className = 'modal';
    modal.innerHTML = `
        <div class="modal-content messages-modal-shell">
            <div class="modal-header">
                <h2>Notifications</h2>
                <span class="close-modal" data-close="messagesModal">&times;</span>
            </div>
            <div class="modal-body" id="messagesModalBody">
                <div class="loading-message">Loading messages...</div>
            </div>
        </div>
    `;
    document.body.appendChild(modal);
    
    modal.querySelector('.close-modal').addEventListener('click', () => {
        modal.style.display = 'none';
    });
    
    return modal;
}

async function openMessagesModal() {
    const modal = ensureMessagesModal();
    const body = document.getElementById('messagesModalBody');
    modal.style.display = 'block';
    modal.classList.add('is-open');
    
    if (body) {
        body.innerHTML = '<div class="loading-message">Loading messages...</div>';
    }

    try {
        const staff = window.currentStaff;
        if (!staff) {
            body.innerHTML = '<div class="empty-panel-note">Unable to load messages.</div>';
            return;
        }

        const email = String(window.userEmail || staff.email || '').trim().toLowerCase();
        
        let notificationResult = await supabaseClient
            .from('notifications')
            .select('id, title, message, created_at, is_read, template_key, link')
            .eq('recipient_email', email)
            .order('created_at', { ascending: false });

        if (notificationResult.error && notificationResult.error.code === '42703') {
            notificationResult = await supabaseClient
                .from('notifications')
                .select('id, title, message, created_at, is_read')
                .eq('recipient_email', email)
                .order('created_at', { ascending: false });
        }

        const { data, error } = notificationResult;
        if (error) throw error;
        const rows = data || [];

        if (!rows.length) {
            body.innerHTML = '<div class="empty-panel-note" style="text-align:center; padding:40px 20px; font-size:14px;">📭 No messages yet.</div>';
            return;
        }

        body.innerHTML = rows.map(row => `
            <div class="message-modal-item" data-message-id="${row.id}" style="cursor:pointer; padding:14px 16px; border-radius:8px; background:${row.is_read ? '#f8faff' : '#e8f0ff'}; margin-bottom:8px; border-left:4px solid ${row.is_read ? '#d4edda' : '#2a68ff'}; transition:background 0.2s;">
                <div style="display:flex; justify-content:space-between; align-items:flex-start; gap:12px;">
                    <div style="flex:1;">
                        <strong style="font-size:14px; color:#1d346c;">${String(row.title || 'Message')}</strong>
                        <span style="display:block; font-size:13px; color:#7485b2; margin-top:4px; line-height:1.5;">${String(row.message || '').trim() || 'No content.'}</span>
                    </div>
                    <span style="font-size:11px; color:#8a97bc; white-space:nowrap; flex-shrink:0;">${formatDashboardDate(row.created_at)}</span>
                </div>
                ${!row.is_read ? '<span style="display:inline-block; width:10px; height:10px; border-radius:50%; background:#2a68ff; margin-top:4px;"></span>' : ''}
            </div>
        `).join('');

        body.querySelectorAll('.message-modal-item').forEach((el, index) => {
            el.addEventListener('click', async function() {
                const row = rows[index];
                const id = this.dataset.messageId;
                try {
                    await supabaseClient
                        .from('notifications')
                        .update({ is_read: true })
                        .eq('id', id);
                    this.style.background = '#f8faff';
                    this.style.borderLeftColor = '#d4edda';
                    const dot = this.querySelector('span:last-child');
                    if (dot && dot.style?.background) {
                        dot.style.display = 'none';
                    }
                    const badge = document.querySelector('.ref-icon-circle.green .ref-icon-badge');
                    if (badge) {
                        const current = parseInt(badge.textContent) || 0;
                        if (current > 0) badge.textContent = String(current - 1);
                        if (badge.textContent === '0') badge.style.display = 'none';
                    }
                } catch (e) { console.warn('Mark message read error:', e); }

                modal.style.display = 'none';
                modal.classList.remove('is-open');
                if (window.routeStaffNotificationToModal) {
                    window.routeStaffNotificationToModal(row);
                } else if (row?.link) {
                    window.location.href = row.link;
                }
            });
        });

    } catch (e) {
        console.warn('Messages modal error:', e);
        body.innerHTML = '<div class="empty-panel-note" style="color:#b42318;">Unable to load messages.</div>';
    }
}

// ============= DASHBOARD TASKS =============

async function loadDashboardTasks(staffRow) {
    const tasksEl = document.getElementById('tasksList');
    const badgeEl = document.getElementById('pendingCountBadge');
    if (!tasksEl) return;

    try {
        const taskItems = [];

        const { count: pendingLeaves } = await supabaseClient
            .from('leave_requests')
            .select('*', { count: 'exact', head: true })
            .eq('staff_id', staffRow.id)
            .ilike('status', 'pending%');
        if ((pendingLeaves || 0) > 0) {
            taskItems.push({
                title: 'Leave request pending',
                detail: `${pendingLeaves} awaiting action`,
                action: 'leave'
            });
        }

        const appraisalResult = await loadCurrentAppraisal(staffRow.id, 'status');

        if (!appraisalResult.error) {
            const appraisal = appraisalResult.row;
            if (appraisal && !['approved', 'completed'].includes(String(appraisal.status || '').toLowerCase())) {
                taskItems.push({
                    title: 'Appraisal in progress',
                    detail: `Status: ${String(appraisal.status || 'pending')}`,
                    action: 'appraisal'
                });
            }
        }

        const { data: latestPayslip } = await supabaseClient
            .from('payslips')
            .select('month, year, generated_at')
            .eq('staff_id', staffRow.id)
            .order('year', { ascending: false })
            .order('month', { ascending: false })
            .limit(1);
        if ((latestPayslip || []).length) {
            const row = latestPayslip[0];
            taskItems.push({
                title: 'Latest payslip available',
                detail: `${row.month}/${row.year}`,
                action: 'payslip'
            });
        }

        const kpiPeriod = getCurrentKpiPeriod();
        let kpiRows = [];
        let kpiPeriodLabel = kpiPeriod.quarterLabel;
        try {
            const result = await loadStaffKpiRows(staffRow.id, kpiPeriod);
            kpiRows = result.rows || [];
            kpiPeriodLabel = result.period?.quarterLabel || kpiPeriod.quarterLabel;
        } catch (kpiError) {
            console.warn('KPI task load warning:', kpiError);
        }

        if ((kpiRows || []).length) {
            const pendingCount = (kpiRows || []).filter(row => {
                const status = String(row.status || 'active').toLowerCase();
                return !['submitted', 'reviewed', 'achieved', 'missed'].includes(status)
                    || !String(row.current_value || '').trim();
            }).length;
            taskItems.push({
                title: pendingCount > 0 ? `${pendingCount} KPI goal(s) need a progress update` : `${kpiRows.length} KPI goal(s) assigned`,
                detail: kpiPeriodLabel,
                action: 'kpi'
            });
        }

        if (badgeEl) {
            badgeEl.textContent = String(taskItems.length);
            badgeEl.style.display = taskItems.length ? 'inline-flex' : 'none';
        }

        if (!taskItems.length) {
            tasksEl.innerHTML = '<div class="empty-panel-note">No pending tasks.</div>';
            return;
        }

        tasksEl.innerHTML = taskItems.map((item) => `
            <div class="task-item clickable" data-action="${item.action}">
                <div class="task-item-main">
                    <strong>${item.title}</strong>
                    <span>${item.detail}</span>
                </div>
                <span class="task-item-arrow" aria-hidden="true">&#8594;</span>
            </div>
        `).join('');

        tasksEl.querySelectorAll('.task-item').forEach(el => {
            el.addEventListener('click', function() {
                const action = this.dataset.action;
                if (action === 'leave') {
                    if (window.openStaffLeaveOverview) window.openStaffLeaveOverview();
                    else openLeaveOverviewModal();
                } else if (action === 'appraisal') {
                    if (window.openStaffPerformanceOverview) window.openStaffPerformanceOverview();
                    else openPerformanceModal();
                } else if (action === 'payslip') {
                    if (window.openStaffPayslipOverview) window.openStaffPayslipOverview();
                    else openPayslipModal();
                } else if (action === 'kpi') {
                    window.location.href = 'staff-appraisal.html';
                }
            });
        });

    } catch (e) {
        console.warn('Tasks warning:', e);
        renderSimpleEmptyState('tasksList', 'Unable to load tasks.');
        if (badgeEl) badgeEl.style.display = 'none';
    }
}

function leaveBalanceStatus(ratio) {
    if (ratio > 0.5) return { progressClass: 'progress-green', badgeClass: 'leave-status-green', label: 'Healthy' };
    if (ratio > 0.2) return { progressClass: 'progress-yellow', badgeClass: 'leave-status-yellow', label: 'Running Low' };
    return { progressClass: 'progress-red', badgeClass: 'leave-status-red', label: 'Critical' };
}

async function loadDashboardLeaveStatus(staffRow) {
    const listEl = document.getElementById('leaveStatusList');
    if (!listEl) return;

    try {
        const currentYear = new Date().getFullYear();
        let entitlementResult = await supabaseClient
            .from('leave_entitlements')
            .select('leave_type, total_days, payroll_level_id')
            .eq('organization_id', staffRow.organization_id)
            .eq('year', currentYear);

        if (entitlementResult.error && (/payroll_level_id/i.test(entitlementResult.error.message || '') || entitlementResult.error.code === '42703')) {
            entitlementResult = await supabaseClient
                .from('leave_entitlements')
                .select('leave_type, total_days')
                .eq('organization_id', staffRow.organization_id)
                .eq('year', currentYear);
        }

        const { data: entitlements, error: entError } = entitlementResult;
        if (entError) throw entError;
        const rows = getEffectiveLeaveEntitlements(entitlements || [], staffRow);
        if (!rows.length) {
            renderSimpleEmptyState('leaveStatusList', 'No leave entitlement configuration found.');
            return;
        }

        let approvedLeaves = await supabaseClient
            .from('leave_requests')
            .select('leave_type, start_date, end_date, status')
            .eq('staff_id', staffRow.id)
            .eq('status', 'approved')
            .gte('start_date', `${currentYear}-01-01`)
            .lt('start_date', `${currentYear + 1}-01-01`);

        if (approvedLeaves.error && (/leave_type/i.test(approvedLeaves.error.message || '') || approvedLeaves.error.code === '42703')) {
            approvedLeaves = await supabaseClient
                .from('leave_requests')
                .select('start_date, end_date, status')
                .eq('staff_id', staffRow.id)
                .eq('status', 'approved')
                .gte('start_date', `${currentYear}-01-01`)
                .lt('start_date', `${currentYear + 1}-01-01`);
        }

        if (approvedLeaves.error) throw approvedLeaves.error;

        const takenByType = new Map();
        (approvedLeaves.data || []).forEach((row) => {
            const type = normalizeLeaveType(row.leave_type) || 'Annual';
            takenByType.set(type, (takenByType.get(type) || 0) + calcWeekdayLeaveDays(row.start_date, row.end_date));
        });

        const leaveOrder = ['Annual', 'Casual', 'Compassionate', 'Examination', 'Maternity', 'Paternity'];
        const orderedRows = rows.filter(row => HRLeaveDates.eligible(staffRow, normalizeLeaveType(row.leave_type))).sort((a, b) => {
            const aType = normalizeLeaveType(a.leave_type) || '';
            const bType = normalizeLeaveType(b.leave_type) || '';
            return leaveOrder.indexOf(aType) - leaveOrder.indexOf(bType);
        });
        listEl.innerHTML = orderedRows.map((row, index) => {
            const type = normalizeLeaveType(row.leave_type) || `Type ${index + 1}`;
            const total = Math.max(Number(row.total_days || 0), 0);
            const used = Math.min(takenByType.get(type) || 0, total);
            const left = Math.max(total - used, 0);
            const ratio = total > 0 ? left / total : 0;
            const pct = total > 0 ? Math.min(100, Math.max(0, Math.round(ratio * 100))) : 0;
            const icons = { Annual: '&#127958;&#65039;', Casual: '&#129505;', Compassionate: '&#127793;', Examination: '&#128218;', Maternity: '&#9878;&#65039;', Paternity: '&#128118;' };
            const icon = icons[type] || ['&#127958;&#65039;', '&#129505;', '&#9878;&#65039;', '&#127793;'][index % 4];
            const status = leaveBalanceStatus(ratio);
            return `
                <div class="leave-item">
                    <div class="leave-item-top">
                        <div class="leave-item-title">
                            <span class="leave-item-icon">${icon}</span>
                            <strong>${type} Leave</strong>
                        </div>
                        <span class="leave-status-pill ${status.badgeClass}">${status.label}</span>
                    </div>
                    <div class="progress-rail"><div class="progress-bar ${status.progressClass}" style="width: ${pct}%;"></div></div>
                    <div class="leave-item-bottom"><span>${left} of ${total} days left</span><span>${pct}%</span></div>
                </div>
            `;
        }).join('');
    } catch (e) {
        console.warn('Leave status warning:', e);
        renderSimpleEmptyState('leaveStatusList', 'Unable to load leave status.');
    }
}

async function loadDashboardBirthdays(staffRow) {
    const birthdaysEl = document.getElementById('birthdaysList');
    if (!birthdaysEl) return;

    birthdaysEl.innerHTML = `
        <div class="birthday-empty" style="text-align:center; padding:20px 10px; color:#7485b2; font-size:13px;">
            <span style="font-size:28px; display:block; margin-bottom:8px;">📅</span>
            No birthdays configured
        </div>
    `;
}

// HR stamps created_at with the cycle start date, so the newest row is not always the active cycle.
// Prefer the most recent open appraisal, then fall back to the most recent one overall.
async function loadCurrentAppraisal(staffId, columns) {
    const select = `${columns}, id, status, created_at`;
    let result = await supabaseClient.from('appraisals').select(select).eq('staff_id', staffId);
    if (result.error && /created_at|column/i.test(result.error.message || '')) {
        result = await supabaseClient.from('appraisals').select(`${columns}, id, status`).eq('staff_id', staffId);
    }
    if (result.error) return { error: result.error, row: null };
    const time = (r) => new Date(r.created_at || 0).getTime() || 0;
    const rows = (result.data || []).slice().sort((a, b) => time(b) - time(a) || String(b.id).localeCompare(String(a.id)));
    const closed = ['approved', 'completed', 'rejected'];
    const open = rows.find(r => !closed.includes(String(r.status || '').toLowerCase()));
    return { error: null, row: open || rows[0] || null };
}

async function loadDashboardAppraisalStatus(staffRow) {
    const statusEl = document.getElementById('appraisalStatus');
    const labelEl = document.getElementById('appraisalLabel');
    if (!statusEl) return;

    try {
        const result = await loadCurrentAppraisal(staffRow.id, 'status');
        if (result.error) throw result.error;
        const row = result.row;

        if (!row) {
            statusEl.textContent = '-';
            if (labelEl) labelEl.textContent = 'no submissions yet';
            return;
        }

        const status = String(row.status || '').toLowerCase();
        if (status === 'pending_supervisor') {
            statusEl.textContent = 'Pending';
            if (labelEl) labelEl.textContent = 'supervisor review';
        } else if (status === 'returned') {
            statusEl.textContent = 'Returned';
            if (labelEl) labelEl.textContent = 'revise and resubmit';
        } else if (status === 'pending_staff_final') {
            statusEl.textContent = 'Pending';
            if (labelEl) labelEl.textContent = 'your final comments';
        } else if (status === 'supervisor_completed' || status === 'pending_hr') {
            statusEl.textContent = 'Pending';
            if (labelEl) labelEl.textContent = 'HR final approval';
        } else if (status === 'approved') {
            statusEl.textContent = 'Approved';
            if (labelEl) labelEl.textContent = 'completed';
        } else if (status === 'rejected') {
            statusEl.textContent = 'Rejected';
            if (labelEl) labelEl.textContent = 'requires action';
        } else {
            statusEl.textContent = row.status || '-';
            if (labelEl) labelEl.textContent = 'current cycle';
        }
    } catch (e) {
        console.warn('Appraisal status warning:', e);
        statusEl.textContent = '-';
    }
}

async function loadLeaveRequests() {
    const listEl = document.getElementById('leaveList');
    const staffRow = window.currentStaff;
    if (!listEl || !staffRow) return;

    try {
        let result = await supabaseClient
            .from('leave_requests')
            .select('*')
            .eq('staff_id', staffRow.id)
            .order('created_at', { ascending: false })
            .limit(5);

        if (result.error && /created_at|column/i.test(result.error.message || '')) {
            result = await supabaseClient
                .from('leave_requests')
                .select('*')
                .eq('staff_id', staffRow.id)
                .order('id', { ascending: false })
                .limit(5);
        }

        if (result.error) throw result.error;
        const rows = result.data || [];

        if (!rows.length) {
            listEl.innerHTML = '<tr><td colspan="5" class="loading-message">No leave requests yet.</td></tr>';
            return;
        }

        listEl.innerHTML = rows.map((row) => {
            const days = row.days ?? row.total_days ?? '-';
            const status = String(row.status || 'Pending');
            const approvedBy = row.approved_by || row.hr_approved_by || row.supervisor_approved_by || row.approver_name || '-';
            return `
                <tr>
                    <td>${formatDashboardDate(row.start_date)}</td>
                    <td>${formatDashboardDate(row.end_date)}</td>
                    <td>${days}</td>
                    <td>${status}</td>
                    <td>${approvedBy}</td>
                </tr>
            `;
        }).join('');
    } catch (e) {
        console.warn('Recent leave warning:', e);
        listEl.innerHTML = '<tr><td colspan="5" class="loading-message" style="color:#b42318;">Unable to load leave requests.</td></tr>';
    }
}

function setupEventListeners() {
    document.getElementById('logout')?.addEventListener('click', async (e) => {
        e.preventDefault();
        try {
            if (window.uiPageSpinner) window.uiPageSpinner.show('Signing out...');
            await supabaseClient.auth.signOut();
        } catch (err) {
            console.warn('Logout warning:', err);
        } finally {
            window.location.href = '../../index.html?login=1';
        }
    });

    // Profile button handlers - using the new tabbed profile
    async function openProfileModal(e) {
        e.preventDefault();
        if (typeof window.openStaffSidebarProfileModal === 'function') {
            return window.openStaffSidebarProfileModal(e);
        }

        const modal = ensureProfileModal();
        const body = document.getElementById('profileDetails');
        if (!body) return;

        modal.style.display = 'flex';
        modal.classList.add('is-open');
        body.innerHTML = '<div class="loading-message">Loading profile...</div>';

        try {
            const staff = window.currentStaff || await loadProfileStaffRecord();
            const organizationName = await loadOrganizationName(staff?.organization_id);

            body.innerHTML = renderProfileWithTabs(staff, organizationName);
            bindDashboardProfileTabs(body);

        } catch (err) {
            console.warn('Profile modal load error:', err);
            body.innerHTML = '<div class="loading-message" style="color:#b42318;">Unable to load profile details.</div>';
        }
    }

    ['viewProfile', 'viewProfileSecondary', 'viewProfileMobile'].forEach((id) => {
        const el = document.getElementById(id);
        if (el) {
            el.addEventListener('click', openProfileModal);
        }
    });

    document.querySelectorAll('[data-profile-trigger]').forEach(el => {
        el.addEventListener('click', openProfileModal);
    });

    document.querySelectorAll('[data-kpi-overview-trigger]').forEach(el => {
        el.addEventListener('click', function(event) {
            event.preventDefault();
            openKpiModal();
        });
    });

    // Messages icon click - open messages modal
    const notificationIcon = document.getElementById('staffNotificationMessages') || document.querySelector('.ref-icon-circle.green');
    if (notificationIcon && notificationIcon.dataset.notificationPaneBound !== 'true') {
        notificationIcon.dataset.notificationPaneBound = 'true';
        notificationIcon.addEventListener('click', function(e) {
            e.preventDefault();
            openMessagesModal();
        });
    }

    document.querySelectorAll('[data-close]').forEach((el) => {
        el.addEventListener('click', () => {
            const id = el.getAttribute('data-close');
            const modal = id ? document.getElementById(id) : null;
            if (modal) {
                modal.style.display = 'none';
                modal.classList.remove('is-open');
            }
        });
    });

    document.addEventListener('click', function(e) {
        if (e.target.classList.contains('modal')) e.stopPropagation();
    });
}

// ============= FORCE OVERRIDE PROFILE MODAL =============

// Override the sidebar's renderProfileModalBody function
if (typeof window.renderProfileModalBody !== 'undefined') {
    window.renderProfileModalBody = function(staff, organizationName) {
        return renderProfileWithTabs(staff, organizationName);
    };
}

// Also override the openStaffProfileModal function
window.openStaffProfileModal = async function(event) {
    if (event?.preventDefault) event.preventDefault();
    if (typeof window.openStaffSidebarProfileModal === 'function') {
        return window.openStaffSidebarProfileModal(event);
    }

    const modal = ensureProfileModal();
    const body = document.getElementById('profileDetails');
    if (!body) return;

    modal.style.display = 'flex';
    modal.classList.add('is-open');
    body.innerHTML = '<div class="loading-message">Loading profile...</div>';

    try {
        const staff = window.currentStaff || await loadProfileStaffRecord();
        const organizationName = await loadOrganizationName(staff?.organization_id);

        body.innerHTML = renderProfileWithTabs(staff, organizationName);
        bindDashboardProfileTabs(body);

    } catch (err) {
        console.warn('Profile modal load error:', err);
        body.innerHTML = '<div class="loading-message" style="color:#b42318;">Unable to load profile details.</div>';
    }
};

function reorderDashboardCards() {
    try {
        const refCardGrid = document.querySelector('.ref-card-grid');
        if (!refCardGrid) return;

        // Find the two columns
        const columns = document.querySelectorAll('.staff-dashboard-card-column');
        if (columns.length < 2) return;

        const firstColumn = columns[0];
        const secondColumn = columns[1];

        // Get the cards
        const leaveCard = firstColumn.querySelector('.ref-dashboard-card:nth-child(1)');
        const announcementCard = firstColumn.querySelector('.ref-dashboard-card:nth-child(2)');
        const pendingCard = secondColumn.querySelector('.ref-dashboard-card:nth-child(1)');
        const birthdayCard = secondColumn.querySelector('.ref-dashboard-card:nth-child(2)');

        if (!leaveCard || !announcementCard || !pendingCard || !birthdayCard) {
            return;
        }

        // Current structure:
        // Column 1: Leave, Announcement
        // Column 2: Pending, Birthday
        
        // Desired structure:
        // Column 1: Leave, Birthday
        // Column 2: Pending, Announcement

        // Step 1: Remove Birthday from second column
        birthdayCard.remove();

        // Step 2: Add Birthday to first column after Leave card
        firstColumn.appendChild(birthdayCard);

        // Step 3: Remove Announcement from first column
        announcementCard.remove();

        // Step 4: Add Announcement to second column after Pending card
        secondColumn.appendChild(announcementCard);

    } catch (err) {
        console.warn('Dashboard card reordering error:', err);
    }
}

// Re-bind all profile buttons to use our new function
document.addEventListener('DOMContentLoaded', function() {
    setTimeout(function() {
        ['viewProfile', 'viewProfileSecondary', 'viewProfileMobile'].forEach((id) => {
            const el = document.getElementById(id);
            if (el) {
                const newEl = el.cloneNode(true);
                el.parentNode.replaceChild(newEl, el);
                newEl.addEventListener('click', function(e) {
                    e.preventDefault();
                    window.openStaffProfileModal(e);
                });
            }
        });

        document.querySelectorAll('[data-profile-trigger]').forEach(el => {
            const newEl = el.cloneNode(true);
            el.parentNode.replaceChild(newEl, el);
            newEl.addEventListener('click', function(e) {
                e.preventDefault();
                window.openStaffProfileModal(e);
            });
        });
    }, 200);
});

document.addEventListener('DOMContentLoaded', async () => {
    window.uiPageSpinner?.show('Loading staff dashboard records...');
    try {
        displayCurrentDate();
        setupEventListeners();
        await ensureSupabaseClient();
        await checkAuth();
        await loadStaffData();
        await loadLeaveRequests();
        reorderDashboardCards();
    } catch (err) {
        console.error('Staff dashboard bootstrap error:', err);
        const welcomeHeading = document.getElementById('welcomeHeading');
        if (welcomeHeading) welcomeHeading.textContent = 'Unable to load dashboard.';
        renderSimpleEmptyState('leaveStatusList', 'Dashboard could not connect to the server.');
        renderSimpleEmptyState('announcementsList', 'Announcements are unavailable right now.');
        renderSimpleEmptyState('tasksList', 'Tasks are unavailable right now.');
        const leaveList = document.getElementById('leaveList');
        if (leaveList) {
            leaveList.innerHTML = '<tr><td colspan="5" class="loading-message" style="color:#b42318;">Dashboard could not connect to the server.</td></tr>';
        }
    } finally {
        window.uiPageSpinner?.hide();
    }
});
