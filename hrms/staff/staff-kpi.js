// staff-kpi.js

let staffKpis = [];
let currentStaff = null;
let currentKpiQuarterLabel = '-';
let currentKpiPeriodStart = '';
let currentKpiPeriodEnd = '';
let currentKpiView = 'active';
let teamKpiStaff = [];
let teamKpiTemplates = [];
let teamKpiTemplateItems = {};
let teamKpiRows = [];
let pendingTeamKpiTemplateSelection = '';
let activeTeamKpiDetailGroup = null;
let activeTeamKpiProjectId = '';
let activeTeamKpiReviewId = '';
let kpiSubmissionHistory = {};
let teamKpiPendingSubmissionByKpiId = new Map();
let teamKpiSubmissionHistory = {};

const TEAM_KPI_TYPES = [
    { value: 'percentage', label: 'Percentage (%)' },
    { value: 'amount', label: 'Amount' },
    { value: 'number', label: 'Number' },
    { value: 'rating', label: 'Performance Rating' },
    { value: 'yesno', label: 'Yes/No' },
    { value: 'date', label: 'Date' },
    { value: 'time', label: 'Time' },
    { value: 'ratio', label: 'Ratio' },
    { value: 'index', label: 'Index' }
];

const TEAM_KPI_NOTE_PREFIX = '[TEAM_KPI:';

async function initStaffKpiWorkspace() {
    try {
        currentStaff = await staffBootstrap();
        if (!currentStaff) return;

        await loadStaffKPIs();
        renderKpiOverview();
        renderKPISummary();
        bindKpiSubTabs();
        renderKpiView();
        bindKpiMainTabs();

        if (isSupervisorUser()) {
            document.getElementById('kpiMainTabs')?.classList.add('is-visible');
            setupTeamKpiWorkspace();
            await loadTeamKpiWorkspace();
        }

    } catch (error) {
        console.error('Staff KPI init error:', error);
        staffShowError('Failed to load KPI data.');
    }
}

window.HRHubStaffKpi = {
    init: initStaffKpiWorkspace
};

document.addEventListener('DOMContentLoaded', async () => {
    if (window.__deferStaffKpiInit) return;
    await initStaffKpiWorkspace();
});

async function loadStaffKPIs() {
    const grid = document.getElementById('kpiGrid');
    if (grid) {
        grid.innerHTML = `
            <div class="kpi-empty">
                <h3>Loading your KPIs...</h3>
                <p>Please wait while we fetch your performance metrics.</p>
            </div>
        `;
    }

    try {
        const period = getCurrentKpiPeriod();
        currentKpiQuarterLabel = period.quarterLabel;
        currentKpiPeriodStart = period.periodStart;
        currentKpiPeriodEnd = period.periodEnd;

        const { data: kpis, error } = await supabaseClient
            .from('staff_kpi_progress')
            .select('*')
            .eq('staff_id', currentStaff.id)
            .lte('period_start', currentKpiPeriodEnd)
            .gte('period_end', currentKpiPeriodStart)
            .order('parameter_name', { ascending: true });

        if (error) {
            if (error.code === 'PGRST205') {
                staffKpis = [];
                return;
            }
            throw error;
        }

        staffKpis = (kpis || []).filter(row => !isHrDepositKpiRow(row));

        if (staffKpis.length === 0) {
            const { data: activeKpis, error: activeError } = await supabaseClient
                .from('staff_kpi_progress')
                .select('*')
                .eq('staff_id', currentStaff.id)
                .order('created_at', { ascending: false });

            if (!activeError && activeKpis) {
                staffKpis = activeKpis.filter(row => {
                    if (isHrDepositKpiRow(row)) return false;
                    const status = String(row.status || 'active').toLowerCase();
                    return !['achieved', 'missed', 'closed', 'cancelled'].includes(status);
                });
                if (staffKpis.length) currentKpiQuarterLabel = 'Active KPI Goals';
            }
        }

        await loadStaffKpiSubmissionHistory();

    } catch (error) {
        console.error('Error loading KPIs:', error);
        if (error.code !== 'PGRST205') {
            staffShowError('Error loading KPIs: ' + error.message);
        }
    }
}

async function loadStaffKpiSubmissionHistory() {
    kpiSubmissionHistory = {};
    const ids = staffKpis.map(kpi => kpi.id).filter(Boolean);
    if (!ids.length) return;

    const { data, error } = await supabaseClient
        .from('kpi_progress_submissions')
        .select('*')
        .in('kpi_id', ids)
        .order('submitted_at', { ascending: false });

    if (error) {
        if (['PGRST205', '42P01'].includes(String(error.code || ''))) return;
        throw error;
    }

    (data || []).forEach(submission => {
        const key = String(submission.kpi_id);
        if (!kpiSubmissionHistory[key]) kpiSubmissionHistory[key] = [];
        kpiSubmissionHistory[key].push(submission);
    });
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

function normalizeRoleParameters(parameters) {
    if (!parameters) return [];

    if (Array.isArray(parameters)) {
        return parameters
            .map(parameter => {
                if (typeof parameter === 'string') {
                    return { name: parameter, weight: 0, target: '' };
                }
                return {
                    name: parameter?.name || parameter?.parameter || '',
                    weight: Number(parameter?.weight || 0),
                    target: parameter?.target || '',
                    target_unit: parameter?.target_unit || parameter?.unit || '',
                    direction: window.HRHubKpi?.normalizeDirection(parameter?.direction) || 'higher_better'
                };
            })
            .filter(parameter => parameter.name);
    }

    if (typeof parameters === 'string') {
        try {
            return normalizeRoleParameters(JSON.parse(parameters));
        } catch {
            return parameters
                .split(',')
                .map(text => text.trim())
                .filter(Boolean)
                .map(name => ({ name, weight: 0, target: '', target_unit: '', direction: 'higher_better' }));
        }
    }

    return [];
}

async function createKPIsFromRole(periodStart, periodEnd) {
    try {
        const { data: role, error: roleError } = await supabaseClient
            .from('roles')
            .select('parameters')
            .eq('id', currentStaff.role_id)
            .maybeSingle();

        if (roleError || !role || !role.parameters) return;

        const parameters = normalizeRoleParameters(role.parameters);
        if (parameters.length === 0) return;
        const cycleId = await findCurrentPerformanceCycle(periodStart, periodEnd);

        const kpiInserts = parameters.map(param => ({
            organization_id: currentStaff.organization_id || null,
            staff_id: currentStaff.id,
            cycle_id: cycleId,
            parameter_name: param.name,
            target_value: param.target || '100',
            current_value: '0',
            target_unit: param.target_unit || '',
            direction: param.direction || 'higher_better',
            weight: param.weight || 0,
            status: 'active',
            period_start: periodStart,
            period_end: periodEnd,
            created_at: new Date().toISOString()
        }));

        const { error: insertError } = await supabaseClient
            .from('staff_kpi_progress')
            .insert(kpiInserts);

        if (insertError) {
            const legacyInserts = kpiInserts.map(kpi => ({
                staff_id: kpi.staff_id,
                parameter_name: kpi.parameter_name,
                target_value: kpi.target_value,
                current_value: kpi.current_value,
                weight: kpi.weight,
                status: kpi.status,
                period_start: kpi.period_start,
                period_end: kpi.period_end,
                created_at: kpi.created_at
            }));
            const { error: legacyError } = await supabaseClient
                .from('staff_kpi_progress')
                .insert(legacyInserts);
            if (legacyError) throw legacyError;
        }

    } catch (error) {
        console.error('Error creating KPIs from role:', error);
    }
}

async function findCurrentPerformanceCycle(periodStart, periodEnd) {
    if (!currentStaff?.organization_id) return null;

    try {
        const { data, error } = await supabaseClient
            .from('performance_cycles')
            .select('id')
            .eq('organization_id', currentStaff.organization_id)
            .eq('period_start', periodStart)
            .eq('period_end', periodEnd)
            .maybeSingle();

        if (error) return null;
        return data?.id || null;
    } catch {
        return null;
    }
}

function renderKpiOverview() {
    const periodEl = document.getElementById('kpiPeriod');
    const scoreEl = document.getElementById('overallKpiScore');

    if (periodEl) periodEl.textContent = currentKpiQuarterLabel;
    if (scoreEl) scoreEl.textContent = `${calculateOverallKpiScore()}%`;
}

function renderKPISummary() {
    const total = staffKpis.length;
    const achieved = staffKpis.filter(k => k.status === 'achieved').length;
    const active = staffKpis.filter(k => ['active', 'reviewed'].includes(String(k.status || 'active').toLowerCase())).length;
    const missed = staffKpis.filter(k => k.status === 'missed').length;

    document.getElementById('totalKpis').textContent = total;
    document.getElementById('achievedKpis').textContent = achieved;
    document.getElementById('activeKpis').textContent = active;
    document.getElementById('missedKpis').textContent = missed;
}

function normalizeKpiStatus(status) {
    return String(status || 'active').trim().toLowerCase().replace(/\s+/g, '_');
}

function getKpiViewBuckets() {
    return {
        active: staffKpis.filter(kpi => ['active', 'reviewed'].includes(normalizeKpiStatus(kpi.status))),
        submitted: staffKpis.filter(kpi => ['submitted', 'pending_supervisor', 'pending_hr'].includes(normalizeKpiStatus(kpi.status))),
        completed: staffKpis.filter(kpi => ['closed', 'expired', 'achieved', 'missed', 'cancelled'].includes(normalizeKpiStatus(kpi.status))),
        all: staffKpis
    };
}

function updateKpiSubTabCounts() {
    const buckets = getKpiViewBuckets();
    const counts = {
        kpiTabActive: buckets.active.length,
        kpiTabSubmitted: buckets.submitted.length,
        kpiTabCompleted: buckets.completed.length,
        kpiTabAll: buckets.all.length
    };
    Object.entries(counts).forEach(([id, count]) => {
        const el = document.getElementById(id);
        if (el) el.textContent = String(count);
    });
}

function bindKpiSubTabs() {
    document.querySelectorAll('[data-kpi-view]').forEach((button) => {
        if (button.dataset.bound === 'true') return;
        button.dataset.bound = 'true';
        button.addEventListener('click', () => {
            currentKpiView = button.dataset.kpiView || 'active';
            renderKpiView();
        });
    });
}

function bindKpiMainTabs() {
    document.querySelectorAll('[data-kpi-main-tab]').forEach(button => {
        if (button.dataset.bound === 'true') return;
        button.dataset.bound = 'true';
        button.addEventListener('click', () => switchKpiMainTab(button.dataset.kpiMainTab || 'my'));
    });
}

function switchKpiMainTab(tab) {
    document.querySelectorAll('[data-kpi-main-tab]').forEach(button => {
        button.classList.toggle('active', (button.dataset.kpiMainTab || 'my') === tab);
    });
    document.querySelectorAll('[data-kpi-main-panel]').forEach(panel => {
        panel.classList.toggle('active', (panel.dataset.kpiMainPanel || 'my') === tab);
    });
}

function isSupervisorUser() {
    return Number(String(currentStaff?.level ?? 0).match(/\d+/)?.[0] || 0) >= 2;
}

function renderKpiView() {
    updateKpiSubTabCounts();
    document.querySelectorAll('[data-kpi-view]').forEach((button) => {
        button.classList.toggle('active', (button.dataset.kpiView || 'active') === currentKpiView);
    });
    const buckets = getKpiViewBuckets();
    const rows = buckets[currentKpiView] || buckets.active;
    renderKpiRecordsTable(rows);
}

function renderKpiRecordsTable(rows = staffKpis) {
    const grid = document.getElementById('kpiGrid');
    if (!grid) return;

    ensureKpiRecordStyles();
    ensureKpiActionModals();
    grid.classList.remove('kpi-modal-board', 'kpi-record-table-wrap');

    if (!staffKpis || staffKpis.length === 0) {
        grid.innerHTML = `
            <div class="kpi-empty">
                <h3>No KPIs Assigned Yet</h3>
                <p>Your KPIs will appear here once HR assigns them.</p>
            </div>
        `;
        return;
    }

    if (!rows.length) {
        const labels = {
            active: 'No active KPIs',
            submitted: 'No submitted KPIs',
            completed: 'No completed KPI history',
            all: 'No KPIs Assigned Yet'
        };
        const hints = {
            active: 'KPIs you can update will appear here.',
            submitted: 'KPIs sent for supervisor or HR review will appear here.',
            completed: 'Achieved and missed KPIs will appear here after HR closes them.',
            all: 'Your KPIs will appear here once HR assigns them.'
        };
        grid.innerHTML = `
            <div class="kpi-empty">
                <h3>${labels[currentKpiView] || labels.active}</h3>
                <p>${hints[currentKpiView] || hints.active}</p>
            </div>
        `;
        return;
    }

    grid.classList.add('kpi-record-table-wrap');
    grid.innerHTML = `<table class="kpi-record-table"><thead><tr><th>KPI</th><th>Target</th><th>Current</th><th>Progress</th><th>Weight</th><th>Period</th><th>Status</th><th>Action</th></tr></thead><tbody>${rows.map(kpi => renderKpiRecordRow(kpi)).join('')}</tbody></table>`;
    attachKpiEventHandlers();
}

function renderKpiRecordRow(kpi) {
    const achievement = calculateAchievement(kpi);
    const statusClass = normalizeKpiStatus(kpi.status || (achievement >= 100 ? 'achieved' : 'active'));
    const unit = kpi.target_unit ? ` ${escapeHtml(kpi.target_unit)}` : '';
    const target = `${escapeHtml(kpi.target_value || '-')}${unit}`;
    const current = `${escapeHtml(kpi.current_value || '0')}${unit}`;
    const pending = (kpiSubmissionHistory[String(kpi.id)] || []).find(item => normalizeKpiStatus(item.status) === 'pending_supervisor');
    const locked = isKpiLockedForStaff(kpi, pending);
    const progressClass = achievement >= 100 ? 'is-green' : achievement >= 50 ? 'is-yellow' : 'is-red';
    return `<tr><td><strong>${escapeHtml(kpi.parameter_name || 'KPI')}</strong><small>${escapeHtml(kpiRecordTypeLabel(kpi))}</small></td><td>${target}</td><td>${current}</td><td><div class="kpi-record-progress"><span class="${progressClass}" style="width:${Math.min(achievement, 100)}%;"></span></div><small>${achievement}%</small></td><td>${Number(kpi.weight || 0)}%</td><td>${formatDate(kpi.period_start)}<small>to ${formatDate(kpi.period_end)}</small></td><td><span class="kpi-status ${statusClass}">${escapeHtml(kpiStatusDisplay(statusClass))}</span></td><td><div class="kpi-table-actions"><button type="button" class="kpi-row-action secondary" data-kpi-view-id="${escapeHtml(kpi.id)}">View</button><button type="button" class="kpi-row-action primary" data-kpi-update-id="${escapeHtml(kpi.id)}" ${locked ? 'disabled' : ''}>Update</button></div></td></tr>`;
}

function renderKpiRecordCard(kpi) {
    const achievement = calculateAchievement(kpi);
    const statusClass = normalizeKpiStatus(kpi.status || (achievement >= 100 ? 'achieved' : 'active'));
    const unit = kpi.target_unit ? ` ${escapeHtml(kpi.target_unit)}` : '';
    const target = `${escapeHtml(kpi.target_value || '-')}${unit}`;
    const current = `${escapeHtml(kpi.current_value || '0')}${unit}`;
    const history = kpiSubmissionHistory[String(kpi.id)] || [];
    const pending = history.find(item => normalizeKpiStatus(item.status) === 'pending_supervisor');
    const locked = isKpiLockedForStaff(kpi, pending);
    const progressColor = achievement >= 100 ? 'green' : achievement >= 50 ? 'yellow' : 'red';
    const progressWord = achievement >= 100 ? 'Target met' : achievement >= 50 ? 'On track' : 'Needs attention';
    const typeLabel = kpiRecordTypeLabel(kpi);

    return `
        <article class="kpi-card">
            <div class="kpi-header">
                <div class="kpi-name">
                    ${escapeHtml(kpi.parameter_name || 'KPI')}
                    ${kpi.description ? `<br><small style="display:block;margin-top:4px;font-size:11px;font-weight:700;color:#667085;">${escapeHtml(kpi.description)}</small>` : ''}
                </div>
                <span class="kpi-status ${statusClass}">${escapeHtml(kpiStatusDisplay(statusClass))}</span>
            </div>

            <div class="kpi-values">
                <div class="kpi-value-item">
                    <div class="label">Target</div>
                    <div class="value">${target}</div>
                </div>
                <div class="kpi-value-item">
                    <div class="label">Current</div>
                    <div class="value">${current}</div>
                </div>
                <div class="kpi-value-item">
                    <div class="label">Weight</div>
                    <div class="value">${Number(kpi.weight || 0)}%</div>
                </div>
            </div>

            <div class="kpi-progress">
                <div class="progress-bar">
                    <div class="progress-fill ${progressColor}" style="width: ${Math.min(achievement, 100)}%;"></div>
                </div>
                <div class="progress-label">
                    <span>${current} of ${target}</span>
                    <span>${progressWord}</span>
                    <span>${achievement}%</span>
                </div>
            </div>

            ${kpi.notes ? `<div class="kpi-note">${escapeHtml(kpi.notes)}</div>` : ''}

            <div class="kpi-action-row">
                <span class="kpi-card-meta">${escapeHtml(typeLabel)} &middot; ${formatDate(kpi.period_start)} - ${formatDate(kpi.period_end)}</span>
                <div class="kpi-table-actions">
                    <button type="button" class="kpi-row-action secondary" data-kpi-view-id="${escapeHtml(kpi.id)}">View</button>
                    <button type="button" class="kpi-row-action primary" data-kpi-update-id="${escapeHtml(kpi.id)}" ${locked ? 'disabled' : ''}>Update</button>
                </div>
            </div>
        </article>
    `;
}

function ensureKpiRecordStyles() {
    if (document.getElementById('kpiRecordTableStyles')) return;
    const style = document.createElement('style');
    style.id = 'kpiRecordTableStyles';
    style.textContent = `
        .kpi-table-actions {
            display: flex;
            gap: 8px;
            flex-wrap: wrap;
        }
        .kpi-row-action {
            min-height: 34px;
            border-radius: 9px;
            padding: 8px 11px;
            font-size: 12px;
            font-weight: 900;
            cursor: pointer;
        }
        .kpi-row-action.primary {
            border: 0;
            background: #16a34a;
            color: #ffffff;
        }
        .kpi-row-action.secondary {
            border: 1px solid #dbe7f3;
            background: #ffffff;
            color: #16a34a;
        }
        .kpi-row-action:disabled {
            cursor: not-allowed;
            opacity: 0.58;
        }
        .staff-kpi-record-modal {
            position: fixed;
            inset: 0;
            z-index: 9999;
            display: none;
            background: rgba(15, 23, 42, 0.52);
            padding: 24px;
            overflow: auto;
        }
        .staff-kpi-record-modal.is-open {
            display: grid;
            place-items: center;
        }
        .staff-kpi-record-dialog {
            width: min(94vw, 860px);
            max-height: 88vh;
            overflow: hidden;
            border-radius: 16px;
            background: #ffffff;
            box-shadow: 0 26px 70px rgba(15, 23, 42, 0.28);
        }
        #staffKpiUpdateModal .staff-kpi-record-dialog {
            width: min(94vw, 520px);
        }
        .staff-kpi-record-head {
            display: flex;
            align-items: flex-start;
            justify-content: space-between;
            gap: 14px;
            padding: 18px 20px;
            border-bottom: 1px solid #e8eef8;
            background: #f8fbff;
        }
        .staff-kpi-record-head h3 {
            margin: 0;
            color: #0f172a;
            font-size: 18px;
            font-weight: 900;
        }
        .staff-kpi-record-head p {
            margin: 5px 0 0;
            color: #667085;
            font-size: 12px;
            font-weight: 700;
        }
        .staff-kpi-modal-close {
            min-width: 34px;
            height: 34px;
            border: 1px solid #dbe7f3;
            border-radius: 9px;
            background: #ffffff;
            color: #0f172a;
            cursor: pointer;
            font-size: 18px;
            font-weight: 900;
        }
        .staff-kpi-record-body {
            max-height: calc(88vh - 76px);
            overflow: auto;
            padding: 18px 20px 20px;
        }
        .staff-kpi-detail-grid {
            display: grid;
            grid-template-columns: repeat(4, minmax(0, 1fr));
            gap: 10px;
            margin-bottom: 16px;
        }
        .staff-kpi-detail-item {
            border: 1px solid #e8eef8;
            border-radius: 12px;
            padding: 11px;
            background: #f8fbff;
        }
        .staff-kpi-detail-item span {
            display: block;
            color: #667085;
            font-size: 10px;
            font-weight: 900;
            text-transform: uppercase;
            letter-spacing: 0.04em;
        }
        .staff-kpi-detail-item strong {
            display: block;
            margin-top: 5px;
            color: #0f172a;
            font-size: 14px;
            font-weight: 900;
            overflow-wrap: anywhere;
        }
        .staff-kpi-record-body .kpi-modal-note {
            margin: 0 0 16px;
            padding: 9px 11px;
            border-left: 3px solid #16a34a;
            border-radius: 10px;
            background: #f3f7ff;
            color: #52647a;
            font-size: 12px;
            white-space: pre-wrap;
        }
        .staff-kpi-history-wrap {
            overflow-x: auto;
            border: 1px solid #e8eef8;
            border-radius: 12px;
        }
        .staff-kpi-history-table {
            width: 100%;
            min-width: 680px;
            border-collapse: collapse;
        }
        .staff-kpi-history-table th,
        .staff-kpi-history-table td {
            padding: 10px 12px;
            border-bottom: 1px solid #e8eef8;
            text-align: left;
            color: #334155;
            font-size: 12px;
            vertical-align: top;
        }
        .staff-kpi-history-table th {
            background: #f8fbff;
            color: #667085;
            font-size: 10px;
            font-weight: 900;
            text-transform: uppercase;
            letter-spacing: 0.04em;
        }
        .staff-kpi-history-table tbody tr:last-child td {
            border-bottom: 0;
        }
        .staff-kpi-update-form {
            display: grid;
            gap: 13px;
        }
        .staff-kpi-update-form label {
            display: grid;
            gap: 6px;
            color: #667085;
            font-size: 11px;
            font-weight: 900;
            text-transform: uppercase;
            letter-spacing: 0.04em;
        }
        .staff-kpi-update-form input,
        .staff-kpi-update-form textarea {
            width: 100%;
            border: 1px solid #cbd7ea;
            border-radius: 10px;
            padding: 10px;
            color: #0f172a;
            font-size: 13px;
            box-sizing: border-box;
        }
        .staff-kpi-update-form textarea {
            min-height: 90px;
            resize: vertical;
            text-transform: none;
            letter-spacing: 0;
            font-weight: 600;
        }
        .staff-kpi-update-actions {
            display: flex;
            justify-content: flex-end;
            gap: 9px;
            flex-wrap: wrap;
        }
        @media (max-width: 760px) {
            .staff-kpi-record-modal {
                padding: 12px;
            }
            .staff-kpi-detail-grid {
                grid-template-columns: repeat(2, minmax(0, 1fr));
            }
        }
    `;
    document.head.appendChild(style);
}

function ensureKpiActionModals() {
    if (document.getElementById('staffKpiViewModal')) return;
    document.body.insertAdjacentHTML('beforeend', `
        <div class="staff-kpi-record-modal" id="staffKpiViewModal" aria-hidden="true">
            <div class="staff-kpi-record-dialog" role="dialog" aria-modal="true" aria-labelledby="staffKpiViewTitle">
                <div class="staff-kpi-record-head">
                    <div>
                        <h3 id="staffKpiViewTitle">KPI Details</h3>
                        <p id="staffKpiViewSubtitle">Progress history and KPI record</p>
                    </div>
                    <button type="button" class="staff-kpi-modal-close" data-kpi-modal-close aria-label="Close">&times;</button>
                </div>
                <div class="staff-kpi-record-body" id="staffKpiViewBody"></div>
            </div>
        </div>
        <div class="staff-kpi-record-modal" id="staffKpiUpdateModal" aria-hidden="true">
            <div class="staff-kpi-record-dialog" role="dialog" aria-modal="true" aria-labelledby="staffKpiUpdateTitle">
                <div class="staff-kpi-record-head">
                    <div>
                        <h3 id="staffKpiUpdateTitle">Update KPI</h3>
                        <p id="staffKpiUpdateSubtitle">Submit a new progress value for supervisor approval.</p>
                    </div>
                    <button type="button" class="staff-kpi-modal-close" data-kpi-modal-close aria-label="Close">&times;</button>
                </div>
                <div class="staff-kpi-record-body">
                    <form class="staff-kpi-update-form" id="staffKpiUpdateForm">
                        <input type="hidden" id="staffKpiUpdateId">
                        <label>
                            New current value
                            <input type="text" id="staffKpiUpdateValue" autocomplete="off" placeholder="Enter only the new progress value">
                        </label>
                        <label>
                            Evidence / progress notes
                            <textarea id="staffKpiUpdateEvidence" placeholder="Add evidence, links, or progress notes for supervisor review"></textarea>
                        </label>
                        <div class="staff-kpi-update-actions">
                            <button type="button" class="kpi-row-action secondary" data-kpi-modal-close>Cancel</button>
                            <button type="submit" class="kpi-row-action primary" id="staffKpiUpdateSubmit">Submit for Approval</button>
                        </div>
                    </form>
                </div>
            </div>
        </div>
    `);
    document.querySelectorAll('[data-kpi-modal-close]').forEach(button => {
        button.addEventListener('click', () => closeKpiRecordModals());
    });
    document.querySelectorAll('.staff-kpi-record-modal').forEach(modal => {
        modal.addEventListener('click', event => {
            if (event.target === modal) closeKpiRecordModals();
        });
    });
    document.getElementById('staffKpiUpdateForm')?.addEventListener('submit', submitKpiUpdateModal);
}

function kpiRecordTypeLabel(kpi) {
    return parseTeamKpiProjectMeta(kpi) ? 'Team' : 'Individual';
}

function kpiRecordStatusColor(status) {
    const normalized = normalizeKpiStatus(status);
    if (['achieved', 'approved', 'reviewed', 'closed'].includes(normalized)) return '#22b36b';
    if (['missed', 'cancelled', 'returned'].includes(normalized)) return '#d62828';
    return '#ff9a28';
}

function openKpiViewModal(id) {
    const kpi = staffKpis.find(row => String(row.id) === String(id));
    const modal = document.getElementById('staffKpiViewModal');
    const title = document.getElementById('staffKpiViewTitle');
    const subtitle = document.getElementById('staffKpiViewSubtitle');
    const body = document.getElementById('staffKpiViewBody');
    if (!kpi || !modal || !body) return;

    const achievement = calculateAchievement(kpi);
    const statusClass = normalizeKpiStatus(kpi.status || 'active');
    const target = `${escapeHtml(kpi.target_value || '-')}${kpi.target_unit ? ` ${escapeHtml(kpi.target_unit)}` : ''}`;
    const current = `${escapeHtml(kpi.current_value || '0')}${kpi.target_unit ? ` ${escapeHtml(kpi.target_unit)}` : ''}`;
    const directionText = window.HRHubKpi?.directionLabel ? window.HRHubKpi.directionLabel(kpi.direction) : 'Higher is better';
    const history = kpiSubmissionHistory[String(kpi.id)] || [];

    if (title) title.textContent = kpi.parameter_name || 'KPI Details';
    if (subtitle) subtitle.textContent = `${kpiRecordTypeLabel(kpi)} KPI | ${formatDate(kpi.period_start)} - ${formatDate(kpi.period_end)}`;
    body.innerHTML = `
        <div class="staff-kpi-detail-grid">
            <div class="staff-kpi-detail-item"><span>Type</span><strong>${kpiRecordTypeLabel(kpi)}</strong></div>
            <div class="staff-kpi-detail-item"><span>Target</span><strong>${target}</strong></div>
            <div class="staff-kpi-detail-item"><span>Current</span><strong>${current}</strong></div>
            <div class="staff-kpi-detail-item"><span>Progress</span><strong>${achievement}%</strong></div>
            <div class="staff-kpi-detail-item"><span>Status</span><strong>${escapeHtml(kpiStatusDisplay(statusClass))}</strong></div>
            <div class="staff-kpi-detail-item"><span>Weight</span><strong>${Number(kpi.weight || 0)}%</strong></div>
            <div class="staff-kpi-detail-item"><span>Direction</span><strong>${escapeHtml(directionText)}</strong></div>
            <div class="staff-kpi-detail-item"><span>Period</span><strong>${formatDate(kpi.period_start)} - ${formatDate(kpi.period_end)}</strong></div>
        </div>
        ${kpi.notes ? `<div class="kpi-modal-note">${escapeHtml(kpi.notes)}</div>` : ''}
        <h4 style="margin:4px 0 10px; color:#0f172a; font-size:14px; font-weight:900;">Submission History</h4>
        <div class="staff-kpi-history-wrap">
            <table class="staff-kpi-history-table">
                <thead>
                    <tr>
                        <th>Date</th>
                        <th>Submitted</th>
                        <th>Previous</th>
                        <th>Cumulative</th>
                        <th>Status</th>
                        <th>Evidence / Notes</th>
                    </tr>
                </thead>
                <tbody>
                    ${history.length ? history.map(item => `
                        <tr>
                            <td>${formatDate(item.submitted_at || item.created_at)}</td>
                            <td>${escapeHtml(item.submitted_value || '-')}</td>
                            <td>${escapeHtml(item.previous_value || '0')}</td>
                            <td>${escapeHtml(item.cumulative_value || '-')}</td>
                            <td>${escapeHtml(kpiStatusDisplay(item.status))}</td>
                            <td>${escapeHtml(item.evidence || item.notes || '-')}</td>
                        </tr>
                    `).join('') : '<tr><td colspan="6">No progress submissions yet.</td></tr>'}
                </tbody>
            </table>
        </div>
    `;
    modal.classList.add('is-open');
    modal.setAttribute('aria-hidden', 'false');
}

function openKpiUpdateModal(id) {
    const kpi = staffKpis.find(row => String(row.id) === String(id));
    const modal = document.getElementById('staffKpiUpdateModal');
    if (!kpi || !modal) return;
    document.getElementById('staffKpiUpdateId').value = kpi.id;
    const oldInput = document.getElementById('staffKpiUpdateValue');
    const input = document.createElement(['yesno', 'rating'].includes(kpi.measurement_type) ? 'select' : 'input');
    input.id = oldInput.id;
    input.className = oldInput.className;
    input.required = true;
    if (kpi.measurement_type === 'yesno') input.innerHTML = '<option value="">Choose outcome</option><option>Yes</option><option>No</option>';
    else if (kpi.measurement_type === 'rating') input.innerHTML = '<option value="">Choose rating</option><option value="Outstanding">Outstanding - 5.0</option><option value="Good">Good - 4.0</option><option value="Average">Average - 3.0</option><option value="Fair">Fair - 2.0</option><option value="Poor">Poor - 1.0</option>';
    else { input.type = kpi.measurement_type === 'date' ? 'date' : 'number'; input.step = 'any'; }
    oldInput.replaceWith(input);
    document.getElementById('staffKpiUpdateEvidence').value = '';
    document.getElementById('staffKpiUpdateTitle').textContent = `Update ${kpi.parameter_name || 'KPI'}`;
    document.getElementById('staffKpiUpdateSubtitle').textContent = `Current approved value: ${kpi.current_value ?? 'Not recorded'}. ${['number', 'amount', 'deposits'].includes(kpi.measurement_type) ? 'Enter the additional amount achieved.' : 'Enter the latest result; this replaces the previous reading.'}`;
    modal.classList.add('is-open');
    modal.setAttribute('aria-hidden', 'false');
    setTimeout(() => document.getElementById('staffKpiUpdateValue')?.focus(), 0);
}

function closeKpiRecordModals() {
    document.querySelectorAll('.staff-kpi-record-modal').forEach(modal => {
        modal.classList.remove('is-open');
        modal.setAttribute('aria-hidden', 'true');
    });
}

async function submitKpiUpdateModal(event) {
    event.preventDefault();
    const button = document.getElementById('staffKpiUpdateSubmit');
    const id = document.getElementById('staffKpiUpdateId')?.value || '';
    const value = document.getElementById('staffKpiUpdateValue')?.value.trim() || '';
    const evidence = document.getElementById('staffKpiUpdateEvidence')?.value.trim() || '';
    if (!id) return;

    try {
        setBusyButton(button, true, 'Submitting...');
        await saveKpiCurrentValue(id, value, evidence);
        closeKpiRecordModals();
        await loadStaffKPIs();
        renderKpiOverview();
        renderKPISummary();
        renderKpiView();
        if (typeof staffToast === 'function') staffToast('KPI progress submitted for supervisor approval.', 'success');
    } catch (error) {
        console.error('KPI modal submit error:', error);
        staffShowError(describeDbError(error));
    } finally {
        setBusyButton(button, false, 'Submit for Approval');
    }
}

function isKpiLockedForStaff(kpi, pendingSubmission = null) {
    const status = normalizeKpiStatus(kpi?.status);
    if (pendingSubmission) return true;
    return ['pending_supervisor', 'pending_hr', 'closed', 'expired', 'achieved', 'missed', 'cancelled'].includes(status);
}

function attachKpiEventHandlers() {
    document.querySelectorAll('[data-kpi-view-id]').forEach(button => {
        button.addEventListener('click', () => openKpiViewModal(button.dataset.kpiViewId));
    });

    document.querySelectorAll('[data-kpi-update-id]').forEach(button => {
        button.addEventListener('click', () => openKpiUpdateModal(button.dataset.kpiUpdateId));
    });

    document.querySelectorAll('.kpi-save-btn').forEach(button => {
        button.addEventListener('click', async () => {
            const kpiId = button.dataset.kpiId;
            const input = document.querySelector(`.kpi-current-input[data-kpi-id="${kpiId}"]`);
            const evidenceInput = document.querySelector(`.kpi-evidence-input[data-kpi-evidence-id="${kpiId}"]`);
            if (!input) return;

            // prevent double-click / double spinner
            if (button.dataset.uiBusy === 'true') return;
            const value = input.value.trim();
            const evidence = evidenceInput ? evidenceInput.value.trim() : '';

            button.dataset.uiBusy = 'true';
            let pageSpinnerShown = false;

            try {
                // Start spinners only when async operation begins
                if (window.uiBusyButton?.start) window.uiBusyButton.start(button, 'Submitting...');
                else {
                    button.disabled = true;
                    button.textContent = 'Submitting...';
                }

                if (window.uiPageSpinner?.show) {
                    window.uiPageSpinner.show('Submitting KPI...');
                    pageSpinnerShown = true;
                }

                await saveKpiCurrentValue(kpiId, value, evidence);
                await loadStaffKPIs();
                renderKpiOverview();
                renderKPISummary();
                renderKpiView();
            } catch (error) {
                console.error('Error saving KPI value:', error);
                staffShowError('Unable to save KPI progress.');
            } finally {
                if (window.uiPageSpinner?.hide && pageSpinnerShown) window.uiPageSpinner.hide();
                if (window.uiBusyButton?.stop) window.uiBusyButton.stop(button);
                else {
                    button.disabled = false;
                    button.textContent = 'Submit Progress';
                }
                button.dataset.uiBusy = 'false';
            }
        });
    });
}

async function loadTeamKpiWorkspace() {
    if (!isSupervisorUser()) return;
    try {
        await Promise.all([loadTeamKpiStaff(), loadTeamKpiTemplates()]);
        await loadTeamKpiRows();
        await loadTeamKpiPendingSubmissions();
        populateTeamKpiControls();
        renderTeamKpiAssignmentRows();
        renderTeamKpiProjects();
        renderTeamKpiTemplates();
        renderTeamKpiReviews();
        if (document.getElementById('teamKpiDetailModal')?.classList.contains('is-open')) {
            renderTeamKpiDetailRows();
        }
    } catch (error) {
        console.error('Team KPI workspace error:', error);
        staffToast(`Unable to load team KPI workspace: ${error.message || error}`, 'error');
    }
}

async function loadTeamKpiStaff() {
    const { data, error } = await supabaseClient
        .from('staff')
        .select('*')
        .eq('supervisor_id', currentStaff.id)
        .order('name', { ascending: true });
    if (error) throw error;
    teamKpiStaff = data || [];
}

async function loadTeamKpiTemplates() {
    const { data: groups, error: groupError } = await supabaseClient
        .from('kpi_groups')
        .select('*')
        .eq('organization_id', currentStaff.organization_id)
        .order('created_at', { ascending: false });
    if (groupError) throw groupError;

    teamKpiTemplates = groups || [];
    teamKpiTemplateItems = {};

    if (!teamKpiTemplates.length) return;

    const { data: items, error: itemError } = await supabaseClient
        .from('kpi_group_items')
        .select('*')
        .in('group_id', teamKpiTemplates.map(group => group.id))
        .order('sort_order', { ascending: true });
    if (itemError) throw itemError;

    (items || []).forEach(item => {
        if (!teamKpiTemplateItems[item.group_id]) teamKpiTemplateItems[item.group_id] = [];
        teamKpiTemplateItems[item.group_id].push(item);
    });
}

async function loadTeamKpiRows() {
    const staffIds = teamKpiStaff.map(staff => staff.id).filter(Boolean);
    const rowsById = new Map();

    if (staffIds.length) {
        const { data, error } = await supabaseClient
            .from('staff_kpi_progress')
            .select('*')
            .in('staff_id', staffIds)
            .order('created_at', { ascending: false });
        if (error) throw error;
        (data || []).forEach(row => rowsById.set(String(row.id), row));
    }

    if (currentStaff?.id) {
        let createdResult = await supabaseClient
            .from('staff_kpi_progress')
            .select('*')
            .eq('reviewed_by', currentStaff.id)
            .order('created_at', { ascending: false });

        if (createdResult.error) {
            const missing = getMissingDbColumnName(createdResult.error);
            if (missing !== 'reviewed_by') throw createdResult.error;
            createdResult = { data: [] };
        }

        (createdResult.data || []).forEach(row => rowsById.set(String(row.id), row));
    }

    teamKpiRows = Array.from(rowsById.values())
        .sort((a, b) => String(b.created_at || b.updated_at || '').localeCompare(String(a.created_at || a.updated_at || '')));

    await hydrateTeamKpiStaffFromRows();
}

async function loadTeamKpiPendingSubmissions() {
    teamKpiPendingSubmissionByKpiId = new Map();
    teamKpiSubmissionHistory = {};
    const ids = teamKpiRows.map(row => row.id).filter(Boolean);
    if (!ids.length) return;

    const { data, error } = await supabaseClient
        .from('kpi_progress_submissions')
        .select('*')
        .in('kpi_id', ids)
        .order('submitted_at', { ascending: false });

    if (error) {
        if (['PGRST205', '42P01'].includes(String(error.code || ''))) return;
        throw error;
    }

    (data || []).forEach(item => {
        const key = String(item.kpi_id);
        if (!teamKpiSubmissionHistory[key]) teamKpiSubmissionHistory[key] = [];
        teamKpiSubmissionHistory[key].push(item);
        if (normalizeKpiStatus(item.status) === 'pending_supervisor' && !teamKpiPendingSubmissionByKpiId.has(key)) {
            teamKpiPendingSubmissionByKpiId.set(key, item);
        }
    });
}

async function hydrateTeamKpiStaffFromRows() {
    const knownIds = new Set(teamKpiStaff.map(staff => String(staff.id)));
    const missingIds = Array.from(new Set(
        teamKpiRows
            .map(row => String(row.staff_id || ''))
            .filter(id => id && !knownIds.has(id))
    ));
    if (!missingIds.length) return;

    const { data, error } = await supabaseClient
        .from('staff')
        .select('*')
        .in('id', missingIds);
    if (error) {
        console.warn('Unable to load staff details for assigned KPI rows:', error);
        return;
    }

    teamKpiStaff = teamKpiStaff.concat(data || [])
        .filter((staff, index, list) => list.findIndex(item => String(item.id) === String(staff.id)) === index)
        .sort((a, b) => displayStaffName(a).localeCompare(displayStaffName(b)));
}

function setupTeamKpiWorkspace() {
    const assignForm = document.getElementById('supervisorKpiAssignForm');
    if (assignForm && assignForm.dataset.bound !== 'true') {
        assignForm.dataset.bound = 'true';
        assignForm.addEventListener('submit', async (event) => {
            event.preventDefault();
            const button = document.getElementById('supervisorKpiAssignBtn');
            try {
                setBusyButton(button, true, 'Saving...');
                await assignTeamKpiTemplate();
                closeSupervisorKpiAssignModal();
            } catch (error) {
                console.error('Assign team KPI error:', error);
                staffToast(`Unable to assign KPI: ${error.message || error}`, 'error');
            } finally {
                setBusyButton(button, false, 'Save Assignment');
            }
        });
    }

    document.querySelectorAll('[data-open-supervisor-kpi-assign]').forEach(button => {
        if (button.dataset.bound === 'true') return;
        button.dataset.bound = 'true';
        button.addEventListener('click', openSupervisorKpiAssignModal);
    });

    ['supervisorKpiStaffId', 'supervisorKpiPeriodStart', 'supervisorKpiPeriodEnd'].forEach(id => {
        const el = document.getElementById(id);
        if (el && el.dataset.bound !== 'true') {
            el.dataset.bound = 'true';
            el.addEventListener(id === 'supervisorKpiStaffId' ? 'change' : 'input', updateSelectedTeamKpiSummary);
        }
    });

    const periodPreset = document.getElementById('supervisorKpiPeriodPreset');
    if (periodPreset && periodPreset.dataset.bound !== 'true') {
        periodPreset.dataset.bound = 'true';
        periodPreset.addEventListener('change', () => {
            setTeamKpiPeriodFromPreset();
            updateSelectedTeamKpiSummary();
        });
    }

    const addRowBtn = document.getElementById('supervisorKpiAddRowBtn');
    if (addRowBtn && addRowBtn.dataset.bound !== 'true') {
        addRowBtn.dataset.bound = 'true';
        addRowBtn.addEventListener('click', async () => {
        try {
            await addTeamKpiRow();
        } catch (error) {
            console.error('Add team KPI row error:', error);
            staffToast(`Unable to add KPI row: ${error.message || error}`, 'error');
        }
        });
    }

    const rowsBody = document.getElementById('supervisorKpiRowsBody');
    if (rowsBody && rowsBody.dataset.bound !== 'true') {
        rowsBody.dataset.bound = 'true';
        rowsBody.addEventListener('click', handleTeamKpiRowAction);
    }

    document.querySelectorAll('[data-open-team-kpi-project]').forEach(button => {
        if (button.dataset.bound === 'true') return;
        button.dataset.bound = 'true';
        button.addEventListener('click', openTeamKpiProjectModal);
    });

    const teamProjectForm = document.getElementById('teamKpiProjectForm');
    if (teamProjectForm && teamProjectForm.dataset.bound !== 'true') {
        teamProjectForm.dataset.bound = 'true';
        teamProjectForm.addEventListener('submit', saveTeamKpiProject);
    }

    const teamProjectPeriod = document.getElementById('teamKpiProjectPeriodPreset');
    if (teamProjectPeriod && teamProjectPeriod.dataset.bound !== 'true') {
        teamProjectPeriod.dataset.bound = 'true';
        teamProjectPeriod.addEventListener('change', () => {
            setTeamKpiProjectPeriodFromPreset();
            renderTeamKpiBalance();
        });
    }

    ['teamKpiProjectStart', 'teamKpiProjectEnd'].forEach(id => {
        const el = document.getElementById(id);
        if (el && el.dataset.bound !== 'true') {
            el.dataset.bound = 'true';
            el.addEventListener('input', renderTeamKpiBalance);
        }
    });

    const addTeamMemberBtn = document.getElementById('teamKpiAddMemberBtn');
    if (addTeamMemberBtn && addTeamMemberBtn.dataset.bound !== 'true') {
        addTeamMemberBtn.dataset.bound = 'true';
        addTeamMemberBtn.addEventListener('click', () => addTeamKpiMemberRow());
    }

    const teamMemberRows = document.getElementById('teamKpiMemberRows');
    if (teamMemberRows && teamMemberRows.dataset.bound !== 'true') {
        teamMemberRows.dataset.bound = 'true';
        teamMemberRows.addEventListener('input', renderTeamKpiBalance);
        teamMemberRows.addEventListener('change', renderTeamKpiBalance);
        teamMemberRows.addEventListener('click', (event) => {
            const remove = event.target.closest('[data-remove-team-kpi-member]');
            if (!remove) return;
            remove.closest('.team-kpi-member-row')?.remove();
            renderTeamKpiBalance();
        });
    }

    const balanceList = document.getElementById('teamKpiBalanceList');
    if (balanceList && balanceList.dataset.bound !== 'true') {
        balanceList.dataset.bound = 'true';
        balanceList.addEventListener('input', renderTeamKpiBalanceStatus);
    }

    const scaleExistingBtn = document.getElementById('teamKpiScaleExistingBtn');
    if (scaleExistingBtn && scaleExistingBtn.dataset.bound !== 'true') {
        scaleExistingBtn.dataset.bound = 'true';
        scaleExistingBtn.addEventListener('click', scaleExistingWeightsForTeamKpi);
    }

    const fitTeamBtn = document.getElementById('teamKpiFitTeamBtn');
    if (fitTeamBtn && fitTeamBtn.dataset.bound !== 'true') {
        fitTeamBtn.dataset.bound = 'true';
        fitTeamBtn.addEventListener('click', fitTeamKpiWeightsToAvailableSpace);
    }

    const projectBody = document.getElementById('teamKpiProjectBody');
    if (projectBody && projectBody.dataset.bound !== 'true') {
        projectBody.dataset.bound = 'true';
        projectBody.addEventListener('click', handleTeamKpiProjectAction);
    }

    const projectDetailBody = document.getElementById('teamKpiProjectDetailBody');
    if (projectDetailBody && projectDetailBody.dataset.bound !== 'true') {
        projectDetailBody.dataset.bound = 'true';
        projectDetailBody.addEventListener('click', handleTeamKpiRowAction);
    }

    const detailRowsBody = document.getElementById('teamKpiDetailRowsBody');
    if (detailRowsBody && detailRowsBody.dataset.bound !== 'true') {
        detailRowsBody.dataset.bound = 'true';
        detailRowsBody.addEventListener('input', (event) => {
            if (!event.target.classList.contains('supervisor-kpi-weight-input')) return;
            renderTeamKpiDetailWeightBadge(getRenderedTeamKpiDetailRows());
        });
        detailRowsBody.addEventListener('click', handleTeamKpiDetailRowAction);
    }

    const detailAddBtn = document.getElementById('teamKpiDetailAddRowBtn');
    if (detailAddBtn && detailAddBtn.dataset.bound !== 'true') {
        detailAddBtn.dataset.bound = 'true';
        detailAddBtn.addEventListener('click', async () => {
            if (!activeTeamKpiDetailGroup) return;
            try {
                await addTeamKpiRow(activeTeamKpiDetailGroup.staffId, activeTeamKpiDetailGroup.periodStart, activeTeamKpiDetailGroup.periodEnd);
                openTeamKpiDetailModal(activeTeamKpiDetailGroup.key);
            } catch (error) {
                console.error('Detail KPI add row error:', error);
                staffToast(`Unable to add KPI row: ${error.message || error}`, 'error');
            }
        });
    }

    document.querySelectorAll('[data-new-kpi-template]').forEach(button => {
        if (button.dataset.bound === 'true') return;
        button.dataset.bound = 'true';
        button.addEventListener('click', () => openKpiTemplateModal());
    });

    ['assignedKpiStaffFilter', 'assignedKpiStatusFilter'].forEach(id => {
        const el = document.getElementById(id);
        if (el && el.dataset.bound !== 'true') {
            el.dataset.bound = 'true';
            el.addEventListener('change', renderTeamKpiAssignmentRows);
        }
    });

    const addTemplateItemBtn = document.getElementById('addKpiTemplateItemBtn');
    if (addTemplateItemBtn && addTemplateItemBtn.dataset.bound !== 'true') {
        addTemplateItemBtn.dataset.bound = 'true';
        addTemplateItemBtn.addEventListener('click', () => addKpiTemplateItemRow());
    }

    const templateForm = document.getElementById('kpiTemplateForm');
    if (templateForm && templateForm.dataset.bound !== 'true') {
        templateForm.dataset.bound = 'true';
        templateForm.addEventListener('submit', saveKpiTemplate);
    }

    const refreshTeamBtn = document.getElementById('refreshTeamKpiBtn');
    if (refreshTeamBtn && refreshTeamBtn.dataset.bound !== 'true') {
        refreshTeamBtn.dataset.bound = 'true';
        refreshTeamBtn.addEventListener('click', loadTeamKpiWorkspace);
    }

    const reviewBody = document.getElementById('teamKpiReviewBody');
    if (reviewBody && reviewBody.dataset.bound !== 'true') {
        reviewBody.dataset.bound = 'true';
        reviewBody.addEventListener('click', handleTeamKpiReviewAction);
    }

    const reviewModalBody = document.getElementById('teamKpiReviewModalBody');
    if (reviewModalBody && reviewModalBody.dataset.bound !== 'true') {
        reviewModalBody.dataset.bound = 'true';
        reviewModalBody.addEventListener('click', handleTeamKpiReviewAction);
    }

    const templateList = document.getElementById('kpiTemplateList');
    if (templateList && templateList.dataset.bound !== 'true') {
        templateList.dataset.bound = 'true';
        templateList.addEventListener('click', handleKpiTemplateAction);
    }

    document.querySelectorAll('[data-close="kpiTemplateModal"]').forEach(el => {
        if (el.dataset.bound === 'true') return;
        el.dataset.bound = 'true';
        el.addEventListener('click', closeKpiTemplateModal);
    });
    document.querySelectorAll('[data-close="teamKpiDetailModal"]').forEach(el => {
        if (el.dataset.bound === 'true') return;
        el.dataset.bound = 'true';
        el.addEventListener('click', closeTeamKpiDetailModal);
    });
    document.querySelectorAll('[data-close="supervisorKpiAssignModal"]').forEach(el => {
        if (el.dataset.bound === 'true') return;
        el.dataset.bound = 'true';
        el.addEventListener('click', closeSupervisorKpiAssignModal);
    });
    document.querySelectorAll('[data-close="teamKpiProjectModal"]').forEach(el => {
        if (el.dataset.bound === 'true') return;
        el.dataset.bound = 'true';
        el.addEventListener('click', closeTeamKpiProjectModal);
    });
    document.querySelectorAll('[data-close="teamKpiProjectDetailModal"]').forEach(el => {
        if (el.dataset.bound === 'true') return;
        el.dataset.bound = 'true';
        el.addEventListener('click', closeTeamKpiProjectDetailModal);
    });
    document.querySelectorAll('[data-close="teamKpiReviewModal"]').forEach(el => {
        if (el.dataset.bound === 'true') return;
        el.dataset.bound = 'true';
        el.addEventListener('click', closeTeamKpiReviewModal);
    });
    if (!window.__kpiTemplateBackdropBound) {
        window.__kpiTemplateBackdropBound = true;
        window.addEventListener('click', (event) => {
            const modal = document.getElementById('kpiTemplateModal');
            if (event.target === modal) closeKpiTemplateModal();
            const detailModal = document.getElementById('teamKpiDetailModal');
            if (event.target === detailModal) closeTeamKpiDetailModal();
            const assignModal = document.getElementById('supervisorKpiAssignModal');
            if (event.target === assignModal) closeSupervisorKpiAssignModal();
            const projectModal = document.getElementById('teamKpiProjectModal');
            if (event.target === projectModal) closeTeamKpiProjectModal();
            const projectDetailModal = document.getElementById('teamKpiProjectDetailModal');
            if (event.target === projectDetailModal) closeTeamKpiProjectDetailModal();
            const reviewModal = document.getElementById('teamKpiReviewModal');
            if (event.target === reviewModal) closeTeamKpiReviewModal();
        });
    }
}

function openSupervisorKpiAssignModal() {
    populateTeamKpiControls();
    updateSelectedTeamKpiSummary();
    const modal = document.getElementById('supervisorKpiAssignModal');
    if (!modal) return;
    modal.style.display = 'block';
    modal.classList.add('is-open');
    document.getElementById('supervisorKpiStaffId')?.focus?.();
}

function closeSupervisorKpiAssignModal() {
    const modal = document.getElementById('supervisorKpiAssignModal');
    if (!modal) return;
    modal.style.display = 'none';
    modal.classList.remove('is-open');
}

function openTeamKpiProjectModal() {
    activeTeamKpiProjectId = '';
    const form = document.getElementById('teamKpiProjectForm');
    form?.reset();
    const rows = document.getElementById('teamKpiMemberRows');
    if (rows) rows.innerHTML = '';
    populateTeamKpiProjectPeriodPresets();
    addTeamKpiMemberRow();
    renderTeamKpiBalance();
    const modal = document.getElementById('teamKpiProjectModal');
    if (!modal) return;
    modal.style.display = 'block';
    modal.classList.add('is-open');
    document.getElementById('teamKpiProjectName')?.focus?.();
}

function closeTeamKpiProjectModal() {
    const modal = document.getElementById('teamKpiProjectModal');
    if (!modal) return;
    modal.style.display = 'none';
    modal.classList.remove('is-open');
}

function populateTeamKpiProjectPeriodPresets() {
    const periodSelect = document.getElementById('teamKpiProjectPeriodPreset');
    if (!periodSelect || periodSelect.dataset.ready === 'true') {
        setTeamKpiProjectPeriodFromPreset();
        return;
    }
    const current = getCurrentKpiPeriod();
    periodSelect.innerHTML = getTeamKpiPeriodPresets().map(preset => `
        <option value="${escapeHtml(preset.value)}" data-start="${preset.start}" data-end="${preset.end}" ${preset.label === current.quarterLabel ? 'selected' : ''}>
            ${escapeHtml(preset.label)}
        </option>
    `).join('') + '<option value="custom">Custom dates</option>';
    periodSelect.dataset.ready = 'true';
    setTeamKpiProjectPeriodFromPreset();
}

function setTeamKpiProjectPeriodFromPreset() {
    const option = document.getElementById('teamKpiProjectPeriodPreset')?.selectedOptions?.[0];
    if (!option || option.value === 'custom') return;
    const start = document.getElementById('teamKpiProjectStart');
    const end = document.getElementById('teamKpiProjectEnd');
    if (start) start.value = option.dataset.start || '';
    if (end) end.value = option.dataset.end || '';
}

function teamKpiProjectPeriod() {
    return {
        start: document.getElementById('teamKpiProjectStart')?.value || '',
        end: document.getElementById('teamKpiProjectEnd')?.value || ''
    };
}

function addTeamKpiMemberRow(member = {}) {
    const wrap = document.getElementById('teamKpiMemberRows');
    if (!wrap) return;
    const row = document.createElement('div');
    row.className = 'team-kpi-member-row';
    row.innerHTML = `
        <div class="form-group">
            <label>Staff</label>
            <select class="form-control team-kpi-member-staff" required>
                ${teamKpiStaff.length
                    ? teamKpiStaff.map(staff => `<option value="${escapeHtml(staff.id)}" ${String(staff.id) === String(member.staff_id || '') ? 'selected' : ''}>${escapeHtml(displayStaffName(staff))}</option>`).join('')
                    : '<option value="">No staff assigned to you</option>'}
            </select>
        </div>
        <div class="form-group">
            <label>Task / KPI</label>
            <input class="form-control team-kpi-member-task" value="${escapeHtml(member.parameter_name || '')}" required placeholder="e.g. Verify 100 customer records">
        </div>
        <div class="form-group">
            <label>Type</label>
            <select class="form-control team-kpi-member-type">${kpiTypeOptions(member.measurement_type || 'number')}</select>
        </div>
        <div class="form-group">
            <label>Target</label>
            <input class="form-control team-kpi-member-target" value="${escapeHtml(member.target_value || '')}" required placeholder="e.g. 100">
        </div>
        <div class="form-group">
            <label>Weight</label>
            <input type="number" min="0" max="100" step="0.01" class="form-control team-kpi-member-weight" value="${Number(member.weight || 0)}">
        </div>
        <button type="button" class="btn btn-danger btn-sm" data-remove-team-kpi-member>Remove</button>
    `;
    wrap.appendChild(row);
    renderTeamKpiBalance();
}

function collectTeamKpiMemberRows() {
    return Array.from(document.querySelectorAll('#teamKpiMemberRows .team-kpi-member-row')).map((row, index) => {
        const type = row.querySelector('.team-kpi-member-type')?.value || 'number';
        return {
            index,
            staff_id: row.querySelector('.team-kpi-member-staff')?.value || '',
            parameter_name: row.querySelector('.team-kpi-member-task')?.value.trim() || '',
            measurement_type: type,
            target_value: row.querySelector('.team-kpi-member-target')?.value || '',
            weight: Number(row.querySelector('.team-kpi-member-weight')?.value || 0),
            direction: getDefaultKpiDirection(type)
        };
    }).filter(row => row.staff_id || row.parameter_name || row.target_value || row.weight);
}

function renderTeamKpiBalance() {
    const list = document.getElementById('teamKpiBalanceList');
    if (!list) return;
    const members = collectTeamKpiMemberRows();
    const period = teamKpiProjectPeriod();
    const staffById = new Map(teamKpiStaff.map(staff => [String(staff.id), staff]));

    if (!period.start || !period.end) {
        list.innerHTML = '<div class="team-kpi-balance-empty">Select a valid project period to see staff KPI weight usage.</div>';
        renderTeamKpiBalanceStatus();
        return;
    }

    if (!members.length) {
        list.innerHTML = '<div class="team-kpi-balance-empty">Add at least one staff task to balance KPI weights.</div>';
        renderTeamKpiBalanceStatus();
        return;
    }

    const staffIds = Array.from(new Set(members.map(member => String(member.staff_id || '')).filter(Boolean)));
    list.innerHTML = staffIds.map(staffId => {
        const staff = staffById.get(staffId);
        const existingRows = teamKpiRowsForStaffPeriod(staffId, period.start, period.end);
        const incoming = members.filter(member => String(member.staff_id) === staffId);
        const existingHtml = existingRows.length
            ? existingRows.map(row => `
                <tr>
                    <td>${escapeHtml(row.parameter_name || 'KPI')}</td>
                    <td><span class="team-kpi-source individual">Individual</span></td>
                    <td><input type="number" min="0" max="100" step="0.01" class="form-control team-kpi-balance-weight" data-balance-existing-id="${escapeHtml(row.id)}" data-staff-id="${escapeHtml(staffId)}" value="${Number(row.weight || 0)}"></td>
                </tr>
            `).join('')
            : '<tr><td colspan="3" class="team-kpi-muted">No existing KPI rows for this period</td></tr>';
        const incomingHtml = incoming.map(member => `
            <tr>
                <td>${escapeHtml(member.parameter_name || 'New team KPI task')}</td>
                <td><span class="team-kpi-source team">Team</span></td>
                <td><input type="number" min="0" max="100" step="0.01" class="form-control team-kpi-balance-weight" data-balance-team-index="${member.index}" data-staff-id="${escapeHtml(staffId)}" value="${Number(member.weight || 0)}"></td>
            </tr>
        `).join('');
        return `
            <article class="team-kpi-balance-card" data-balance-staff="${escapeHtml(staffId)}">
                <div class="team-kpi-balance-card-head">
                    <div>
                        <strong>${escapeHtml(displayStaffName(staff))}</strong>
                        <small>${escapeHtml(displayStaffMeta(staff))}</small>
                    </div>
                    <span class="team-kpi-staff-total valid" data-balance-total="${escapeHtml(staffId)}">0%</span>
                </div>
                <table class="team-kpi-balance-table">
                    <thead><tr><th>KPI</th><th>Source</th><th>Weight</th></tr></thead>
                    <tbody>${existingHtml}${incomingHtml}</tbody>
                </table>
            </article>
        `;
    }).join('');

    renderTeamKpiBalanceStatus();
}

function getTeamKpiBalanceState() {
    const members = collectTeamKpiMemberRows();
    const memberByIndex = new Map(members.map(member => [String(member.index), { ...member }]));
    const existingWeights = [];
    document.querySelectorAll('#teamKpiBalanceList [data-balance-existing-id]').forEach(input => {
        existingWeights.push({
            id: input.dataset.balanceExistingId,
            staff_id: input.dataset.staffId,
            weight: Number(input.value || 0)
        });
    });
    document.querySelectorAll('#teamKpiBalanceList [data-balance-team-index]').forEach(input => {
        const member = memberByIndex.get(String(input.dataset.balanceTeamIndex));
        if (member) member.weight = Number(input.value || 0);
    });

    const incoming = Array.from(memberByIndex.values());
    const staffIds = Array.from(new Set([
        ...existingWeights.map(row => String(row.staff_id || '')),
        ...incoming.map(row => String(row.staff_id || ''))
    ].filter(Boolean)));
    const totals = staffIds.map(staffId => {
        const existingTotal = existingWeights
            .filter(row => String(row.staff_id) === staffId)
            .reduce((sum, row) => sum + (Number(row.weight) || 0), 0);
        const incomingTotal = incoming
            .filter(row => String(row.staff_id) === staffId)
            .reduce((sum, row) => sum + (Number(row.weight) || 0), 0);
        return {
            staffId,
            existingTotal,
            incomingTotal,
            total: Number((existingTotal + incomingTotal).toFixed(2))
        };
    });

    return { incoming, existingWeights, totals };
}

function renderTeamKpiBalanceStatus() {
    const state = getTeamKpiBalanceState();
    const badge = document.getElementById('teamKpiBalanceStatus');
    if (!badge) return state;
    let invalidCount = 0;
    state.totals.forEach(row => {
        const totalBadge = document.querySelector(`[data-balance-total="${escapeCssAttribute(row.staffId)}"]`);
        if (totalBadge) {
            totalBadge.textContent = `${row.total}%`;
            totalBadge.classList.toggle('valid', row.total <= 100);
            totalBadge.classList.toggle('invalid', row.total > 100);
        }
        if (row.total > 100) invalidCount += 1;
    });

    if (!state.totals.length) {
        badge.textContent = 'Ready';
        badge.classList.add('valid');
        badge.classList.remove('invalid', 'warn');
    } else if (invalidCount) {
        badge.textContent = `${invalidCount} staff above 100%`;
        badge.classList.add('invalid');
        badge.classList.remove('valid', 'warn');
    } else {
        badge.textContent = 'All staff within 100%';
        badge.classList.add('valid');
        badge.classList.remove('invalid', 'warn');
    }
    return state;
}

function scaleExistingWeightsForTeamKpi() {
    document.querySelectorAll('#teamKpiBalanceList .team-kpi-balance-card').forEach(card => {
        const existingInputs = Array.from(card.querySelectorAll('[data-balance-existing-id]'));
        const incomingInputs = Array.from(card.querySelectorAll('[data-balance-team-index]'));
        const existingTotal = existingInputs.reduce((sum, input) => sum + (Number(input.value) || 0), 0);
        const incomingTotal = incomingInputs.reduce((sum, input) => sum + (Number(input.value) || 0), 0);
        const available = Math.max(0, 100 - incomingTotal);
        if (!existingInputs.length || existingTotal <= 0) return;
        existingInputs.forEach(input => {
            const next = ((Number(input.value) || 0) / existingTotal) * available;
            input.value = String(Number(next.toFixed(2)));
        });
    });
    renderTeamKpiBalanceStatus();
}

function fitTeamKpiWeightsToAvailableSpace() {
    document.querySelectorAll('#teamKpiBalanceList .team-kpi-balance-card').forEach(card => {
        const existingInputs = Array.from(card.querySelectorAll('[data-balance-existing-id]'));
        const incomingInputs = Array.from(card.querySelectorAll('[data-balance-team-index]'));
        const existingTotal = existingInputs.reduce((sum, input) => sum + (Number(input.value) || 0), 0);
        const incomingTotal = incomingInputs.reduce((sum, input) => sum + (Number(input.value) || 0), 0);
        const available = Math.max(0, 100 - existingTotal);
        if (!incomingInputs.length) return;
        if (incomingTotal <= 0) {
            const split = incomingInputs.length ? available / incomingInputs.length : 0;
            incomingInputs.forEach(input => { input.value = String(Number(split.toFixed(2))); });
            return;
        }
        incomingInputs.forEach(input => {
            const next = ((Number(input.value) || 0) / incomingTotal) * available;
            input.value = String(Number(next.toFixed(2)));
        });
    });
    renderTeamKpiBalanceStatus();
}

function buildTeamKpiProjectNotes(projectId, projectName, goal) {
    return [
        `${TEAM_KPI_NOTE_PREFIX}${projectId}]`,
        `Project: ${projectName}`,
        goal ? `Goal: ${goal}` : '',
        'Assigned by supervisor as a team KPI project task.'
    ].filter(Boolean).join('\n');
}

function parseTeamKpiProjectMeta(row) {
    const notes = String(row?.notes || '');
    const id = notes.match(/\[TEAM_KPI:([^\]]+)\]/)?.[1] || '';
    if (!id) return null;
    return {
        id,
        name: notes.match(/Project:\s*([^\n]+)/)?.[1]?.trim() || 'Team KPI Project',
        goal: notes.match(/Goal:\s*([^\n]+)/)?.[1]?.trim() || ''
    };
}

function generateTeamKpiProjectId() {
    if (window.crypto?.randomUUID) return `team-${window.crypto.randomUUID()}`;
    return `team-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

async function saveTeamKpiProject(event) {
    throw new Error('KPI configuration is managed by HR.');
    event.preventDefault();
    const projectName = document.getElementById('teamKpiProjectName')?.value.trim() || '';
    const goal = document.getElementById('teamKpiProjectGoal')?.value.trim() || '';
    const period = teamKpiProjectPeriod();
    const state = renderTeamKpiBalanceStatus();
    const button = document.getElementById('teamKpiProjectSaveBtn');

    if (!projectName) return staffToast('Enter the team KPI project name.', 'error');
    if (!period.start || !period.end || new Date(period.end) < new Date(period.start)) return staffToast('Select a valid project period.', 'error');
    if (!state.incoming.length) return staffToast('Add at least one staff task.', 'error');
    const invalidMember = state.incoming.find(member => !member.staff_id || !member.parameter_name || !member.target_value);
    if (invalidMember) return staffToast('Each staff task needs staff, task name, and target.', 'error');
    if (state.incoming.some(member => !Number.isFinite(member.weight) || member.weight < 0 || member.weight > 100)) return staffToast('Team KPI task weights must be between 0 and 100%.', 'error');
    if (state.existingWeights.some(row => !Number.isFinite(row.weight) || row.weight < 0 || row.weight > 100)) return staffToast('Existing KPI weights must be between 0 and 100%.', 'error');
    const overweight = state.totals.filter(row => row.total > 100);
    if (overweight.length) {
        const staffNames = overweight.map(row => displayStaffName(teamKpiStaff.find(staff => String(staff.id) === String(row.staffId)))).join(', ');
        return staffToast(`Reduce KPI weights first. Above 100%: ${staffNames}`, 'error');
    }

    const confirmed = await AppDialog.confirm(`Create "${projectName}" with ${state.incoming.length} staff task${state.incoming.length === 1 ? '' : 's'}?`, {
        title: 'Create Team KPI',
        okText: 'Create',
        tone: 'primary'
    });
    if (!confirmed) return;

    const projectId = generateTeamKpiProjectId();
    const now = new Date().toISOString();
    const rows = state.incoming.map(member => ({
        staff_id: member.staff_id,
        organization_id: currentStaff.organization_id,
        parameter_name: member.parameter_name,
        measurement_type: member.measurement_type || 'number',
        target_value: member.target_value,
        current_value: '',
        direction: member.direction || getDefaultKpiDirection(member.measurement_type),
        weight: Number(member.weight || 0),
        period_start: period.start,
        period_end: period.end,
        status: 'active',
        notes: buildTeamKpiProjectNotes(projectId, projectName, goal),
        reviewed_by: currentStaff.id,
        created_at: now,
        updated_at: now
    }));

    try {
        setBusyButton(button, true, 'Saving...');
        for (const row of state.existingWeights) {
            await updateRowWithFallback(
                'staff_kpi_progress',
                { weight: Number(row.weight || 0), updated_at: now },
                query => query.eq('id', row.id).eq('staff_id', row.staff_id)
            );
        }
        await insertRowsWithFallback('staff_kpi_progress', rows);
        activeTeamKpiProjectId = projectId;
        closeTeamKpiProjectModal();
        await loadTeamKpiWorkspace();
        openTeamKpiProjectDetailModal(projectId);
        staffToast('Team KPI project created and synced into staff KPI percentages.', 'success');
    } catch (error) {
        console.error('Save team KPI project error:', error);
        staffToast(`Unable to save Team KPI: ${error.message || error}`, 'error');
    } finally {
        setBusyButton(button, false, 'Save Team KPI');
    }
}

function groupTeamKpiProjects() {
    const staffById = new Map(teamKpiStaff.map(staff => [String(staff.id), staff]));
    const groups = new Map();
    teamKpiRows.forEach(row => {
        const meta = parseTeamKpiProjectMeta(row);
        if (!meta) return;
        if (!groups.has(meta.id)) {
            groups.set(meta.id, {
                id: meta.id,
                name: meta.name,
                goal: meta.goal,
                rows: [],
                staffIds: new Set(),
                periodStart: String(row.period_start || '').slice(0, 10),
                periodEnd: String(row.period_end || '').slice(0, 10)
            });
        }
        const group = groups.get(meta.id);
        group.rows.push(row);
        group.staffIds.add(String(row.staff_id));
        if (String(row.period_start || '').slice(0, 10) < group.periodStart) group.periodStart = String(row.period_start || '').slice(0, 10);
        if (String(row.period_end || '').slice(0, 10) > group.periodEnd) group.periodEnd = String(row.period_end || '').slice(0, 10);
    });
    return Array.from(groups.values()).map(group => ({ ...group, staffById })).sort((a, b) => a.name.localeCompare(b.name));
}

function renderTeamKpiProjects() {
    const tbody = document.getElementById('teamKpiProjectBody');
    if (!tbody) return;
    const groups = groupTeamKpiProjects();
    if (!groups.length) {
        tbody.innerHTML = '<tr><td colspan="7" class="loading-message">No Team KPI projects yet</td></tr>';
        document.getElementById('teamKpiProjectDetailBody')?.replaceChildren();
        return;
    }
    tbody.innerHTML = groups.map(group => {
        const average = group.rows.length
            ? Math.round(group.rows.reduce((sum, row) => sum + calculateAchievement(row), 0) / group.rows.length)
            : 0;
        return `
            <tr>
                <td>
                    <strong>${escapeHtml(group.name)}</strong>
                    ${group.goal ? `<small style="display:block;color:#607089;margin-top:3px;">${escapeHtml(group.goal)}</small>` : ''}
                </td>
                <td>${formatDate(group.periodStart)} - ${formatDate(group.periodEnd)}</td>
                <td>${group.staffIds.size}</td>
                <td>${group.rows.length}</td>
                <td><strong>${average}%</strong></td>
                <td>${escapeHtml(assignedKpiStatusMix(group.rows) || '-')}</td>
                <td><button type="button" class="btn btn-secondary btn-sm" data-team-project-view="${escapeHtml(group.id)}">View Tasks</button></td>
            </tr>
        `;
    }).join('');
    if (activeTeamKpiProjectId && document.getElementById('teamKpiProjectDetailModal')?.classList.contains('is-open')) {
        openTeamKpiProjectDetailModal(activeTeamKpiProjectId);
    }
}

function handleTeamKpiProjectAction(event) {
    const view = event.target.closest('[data-team-project-view]');
    if (!view) return;
    activeTeamKpiProjectId = view.dataset.teamProjectView || '';
    openTeamKpiProjectDetailModal(activeTeamKpiProjectId);
}

function openTeamKpiProjectDetailModal(projectId) {
    const modal = document.getElementById('teamKpiProjectDetailModal');
    const title = document.getElementById('teamKpiProjectDetailTitle');
    const target = document.getElementById('teamKpiProjectDetailBody');
    if (!modal || !target) return;
    const project = groupTeamKpiProjects().find(group => group.id === projectId);
    if (!project) {
        staffToast('Team KPI project details are no longer available.', 'error');
        return;
    }
    const staffById = new Map(teamKpiStaff.map(staff => [String(staff.id), staff]));
    activeTeamKpiProjectId = projectId;
    if (title) title.textContent = project.name || 'Team KPI Project';
    target.innerHTML = `
        <div class="team-kpi-project-detail-head">
            <div>
                <h3>${escapeHtml(project.name)}</h3>
                <p>${escapeHtml(project.goal || 'Team KPI project tasks')}</p>
            </div>
            <span>${project.rows.length} task${project.rows.length === 1 ? '' : 's'}</span>
        </div>
        <div class="table-container supervisor-kpi-table-wrap">
            <table class="data-table supervisor-kpi-table">
                <thead>
                    <tr>
                        <th>Staff</th>
                        <th>Task</th>
                        <th>Target</th>
                        <th>Current</th>
                        <th>Weight</th>
                        <th>Progress</th>
                        <th>Status</th>
                        <th>Actions</th>
                    </tr>
                </thead>
                <tbody>
                    ${project.rows.map(row => {
                        const staff = staffById.get(String(row.staff_id));
                        const groupKey = [row.staff_id, String(row.period_start || '').slice(0, 10), String(row.period_end || '').slice(0, 10)].join('::');
                        return `
                            <tr>
                                <td>${escapeHtml(displayStaffName(staff))}</td>
                                <td>${escapeHtml(row.parameter_name || 'Team KPI task')}</td>
                                <td>${escapeHtml(row.target_value || '-')}</td>
                                <td>${escapeHtml(row.current_value || '-')}</td>
                                <td>${Number(row.weight || 0)}%</td>
                                <td><strong>${calculateAchievement(row)}%</strong></td>
                                <td>${escapeHtml(kpiStatusDisplay(row.status))}</td>
                                <td><button type="button" class="btn btn-secondary btn-sm" data-team-kpi-details="${escapeHtml(groupKey)}">Edit Staff KPIs</button></td>
                            </tr>
                        `;
                    }).join('')}
                </tbody>
            </table>
        </div>
    `;
    modal.style.display = 'block';
    modal.classList.add('is-open');
}

function closeTeamKpiProjectDetailModal() {
    const modal = document.getElementById('teamKpiProjectDetailModal');
    if (!modal) return;
    modal.style.display = 'none';
    modal.classList.remove('is-open');
}

function populateTeamKpiControls() {
    const staffSelect = document.getElementById('supervisorKpiStaffId');
    if (staffSelect) {
        const current = staffSelect.value;
        staffSelect.innerHTML = teamKpiStaff.length
            ? teamKpiStaff.map(staff => `<option value="${escapeHtml(staff.id)}">${escapeHtml(displayStaffName(staff))}</option>`).join('')
            : '<option value="">No staff assigned to you</option>';
        staffSelect.value = current && teamKpiStaff.some(staff => String(staff.id) === String(current))
            ? current
            : (teamKpiStaff[0]?.id || '');
    }

    const templateSelect = document.getElementById('supervisorKpiGroupId');
    if (templateSelect) {
        const current = templateSelect.value;
        templateSelect.innerHTML = teamKpiTemplates.length
            ? teamKpiTemplates.map(group => `<option value="${escapeHtml(group.id)}">${escapeHtml(group.name || 'Untitled template')}</option>`).join('')
            : '<option value="">Create a KPI template first</option>';
        const nextValue = pendingTeamKpiTemplateSelection || current;
        if (nextValue) templateSelect.value = nextValue;
        pendingTeamKpiTemplateSelection = '';
    }

    const staffFilter = document.getElementById('assignedKpiStaffFilter');
    if (staffFilter) {
        const current = staffFilter.value;
        staffFilter.innerHTML = '<option value="">All staff</option>' + teamKpiStaff
            .map(staff => `<option value="${escapeHtml(staff.id)}">${escapeHtml(displayStaffName(staff))}</option>`)
            .join('');
        if (current && teamKpiStaff.some(staff => String(staff.id) === String(current))) staffFilter.value = current;
    }

    const periodSelect = document.getElementById('supervisorKpiPeriodPreset');
    if (periodSelect && !periodSelect.dataset.ready) {
        const current = getCurrentKpiPeriod();
        periodSelect.innerHTML = getTeamKpiPeriodPresets().map(preset => `
            <option value="${escapeHtml(preset.value)}" data-start="${preset.start}" data-end="${preset.end}" ${preset.label === current.quarterLabel ? 'selected' : ''}>
                ${escapeHtml(preset.label)}
            </option>
        `).join('') + '<option value="custom">Custom dates</option>';
        periodSelect.dataset.ready = 'true';
        setTeamKpiPeriodFromPreset();
    }
}

function getTeamKpiPeriodPresets() {
    const year = new Date().getFullYear();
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

function setTeamKpiPeriodFromPreset() {
    const option = document.getElementById('supervisorKpiPeriodPreset')?.selectedOptions?.[0];
    if (!option || option.value === 'custom') return;
    const start = document.getElementById('supervisorKpiPeriodStart');
    const end = document.getElementById('supervisorKpiPeriodEnd');
    if (start) start.value = option.dataset.start || '';
    if (end) end.value = option.dataset.end || '';
}

function selectedTeamKpiStaffId() {
    return document.getElementById('supervisorKpiStaffId')?.value || '';
}

function selectedTeamKpiPeriod() {
    return {
        start: document.getElementById('supervisorKpiPeriodStart')?.value || '',
        end: document.getElementById('supervisorKpiPeriodEnd')?.value || ''
    };
}

function selectedTeamKpiRows() {
    const staffId = selectedTeamKpiStaffId();
    const period = selectedTeamKpiPeriod();
    return teamKpiRowsForStaffPeriod(staffId, period.start, period.end);
}

function updateSelectedTeamKpiSummary() {
    const info = document.getElementById('supervisorKpiStaffInfo');
    const staff = teamKpiStaff.find(row => String(row.id) === String(selectedTeamKpiStaffId()));
    if (info) info.textContent = staff ? [displayStaffName(staff), displayStaffMeta(staff)].filter(Boolean).join(' - ') : 'No direct report selected';
    renderTeamKpiWeightBadge(selectedTeamKpiRows());
}

function teamKpiRowsForStaffPeriod(staffId, periodStart, periodEnd) {
    return teamKpiRows
        .filter(row => !isHrDepositKpiRow(row))
        .filter(row => String(row.staff_id) === String(staffId))
        .filter(row => String(row.period_start || '').slice(0, 10) === String(periodStart || '').slice(0, 10))
        .filter(row => String(row.period_end || '').slice(0, 10) === String(periodEnd || '').slice(0, 10))
        .sort((a, b) => String(a.parameter_name || '').localeCompare(String(b.parameter_name || '')));
}

function isHrDepositKpiRow(row) {
    const measurementType = String(row?.measurement_type || '').toLowerCase();
    if (measurementType) return measurementType === 'deposits';
    return /(deposit|mobiliz|mobilis|savings|liability)/.test(String(row?.parameter_name || row?.kpi_name || row?.name || '').toLowerCase());
}

function getAssignedTeamKpiRows() {
    const staffFilter = document.getElementById('assignedKpiStaffFilter')?.value || '';
    const rawStatusFilter = document.getElementById('assignedKpiStatusFilter')?.value || '';
    const statusFilter = rawStatusFilter ? normalizeKpiStatus(rawStatusFilter) : '';
    const staffById = new Map(teamKpiStaff.map(staff => [String(staff.id), staff]));

    return teamKpiRows
        .filter(row => !isHrDepositKpiRow(row))
        .filter(row => !staffFilter || String(row.staff_id) === String(staffFilter))
        .filter(row => !statusFilter || normalizeKpiStatus(row.status) === statusFilter)
        .sort((a, b) => {
            const staffCompare = displayStaffName(staffById.get(String(a.staff_id))).localeCompare(displayStaffName(staffById.get(String(b.staff_id))));
            if (staffCompare) return staffCompare;
            const periodCompare = String(b.period_start || '').localeCompare(String(a.period_start || ''));
            if (periodCompare) return periodCompare;
            return String(a.parameter_name || '').localeCompare(String(b.parameter_name || ''));
        });
}

function groupAssignedTeamKpiRows(rows) {
    const staffById = new Map(teamKpiStaff.map(staff => [String(staff.id), staff]));
    const groups = new Map();

    rows.forEach(row => {
        const periodStart = String(row.period_start || '').slice(0, 10);
        const periodEnd = String(row.period_end || '').slice(0, 10);
        const key = [row.staff_id, periodStart, periodEnd].join('::');
        if (!groups.has(key)) {
            groups.set(key, {
                key,
                staffId: row.staff_id,
                staff: staffById.get(String(row.staff_id)),
                periodStart,
                periodEnd,
                rows: []
            });
        }
        groups.get(key).rows.push(row);
    });

    return Array.from(groups.values()).sort((a, b) => {
        const staffCompare = displayStaffName(a.staff).localeCompare(displayStaffName(b.staff));
        if (staffCompare) return staffCompare;
        return String(b.periodStart || '').localeCompare(String(a.periodStart || ''));
    });
}

function assignedKpiStatusMix(rows) {
    const counts = rows.reduce((acc, row) => {
        const status = normalizeKpiStatus(row.status);
        acc[status] = (acc[status] || 0) + 1;
        return acc;
    }, {});

    return Object.entries(counts)
        .map(([status, count]) => `${count} ${compactKpiStatusDisplay(status)}`)
        .join(', ');
}

function compactKpiStatusDisplay(status) {
    const normalized = normalizeKpiStatus(status);
    if (normalized === 'pending_supervisor') return 'Pending Sup.';
    if (normalized === 'pending_hr') return 'Pending HR';
    if (normalized === 'reviewed') return 'Reviewed';
    return kpiStatusDisplay(normalized);
}

function renderTeamKpiAssignmentRows() {
    const tbody = document.getElementById('supervisorKpiRowsBody');
    const info = document.getElementById('supervisorKpiStaffInfo');
    if (!tbody) return;

    const staff = teamKpiStaff.find(row => String(row.id) === String(selectedTeamKpiStaffId()));
    const scopedRows = selectedTeamKpiRows();
    const groups = groupAssignedTeamKpiRows(getAssignedTeamKpiRows());
    if (info) info.textContent = staff ? [displayStaffName(staff), displayStaffMeta(staff)].filter(Boolean).join(' - ') : 'No direct report selected';
    renderTeamKpiWeightBadge(scopedRows);

    if (!teamKpiStaff.length) {
        tbody.innerHTML = '<tr><td colspan="7" class="loading-message">No direct reports available for KPI assignment</td></tr>';
        return;
    }

    if (!groups.length) {
        tbody.innerHTML = '<tr><td colspan="7" class="loading-message">No assigned KPIs match this view</td></tr>';
        return;
    }

    tbody.innerHTML = groups.map(group => {
        const rows = group.rows || [];
        const totalWeight = rows.reduce((sum, row) => sum + (Number(row.weight) || 0), 0);
        const average = rows.length
            ? Math.round(rows.reduce((sum, row) => sum + calculateAchievement(row), 0) / rows.length)
            : 0;
        const canClose = canCloseTeamKpiGroup(group);
        const canSubmitFinal = canSubmitTeamKpiGroupToHr(group);
        return `
            <tr data-team-kpi-group="${escapeHtml(group.key)}">
                <td>
                    <strong>${escapeHtml(displayStaffName(group.staff))}</strong>
                </td>
                <td>${formatDate(group.periodStart)} - ${formatDate(group.periodEnd)}</td>
                <td><strong>${rows.length}</strong></td>
                <td><strong class="${totalWeight > 100 ? 'text-danger' : ''}">${Number(totalWeight.toFixed(2))}%</strong></td>
                <td><strong>${average}%</strong></td>
                <td>${escapeHtml(assignedKpiStatusMix(rows) || '-')}</td>
                <td style="white-space:nowrap;">
                    <button type="button" class="btn btn-secondary btn-sm" data-team-kpi-details="${escapeHtml(group.key)}">Details</button>
                    ${canClose ? `<button type="button" class="btn btn-warning btn-sm" data-team-kpi-close="${escapeHtml(group.key)}">Close</button>` : ''}
                    ${canSubmitFinal ? `<button type="button" class="btn btn-success btn-sm" data-team-kpi-submit-hr="${escapeHtml(group.key)}">Submit to HR</button>` : ''}
                </td>
            </tr>
        `;
    }).join('');
}

function canCloseTeamKpiGroup(group) {
    const rows = group?.rows || [];
    if (!rows.length) return false;
    if (rows.some(row => ['pending_supervisor', 'submitted', 'pending_hr', 'achieved', 'missed'].includes(normalizeKpiStatus(row.status)))) return false;
    return rows.some(row => !['closed', 'expired'].includes(normalizeKpiStatus(row.status)));
}

function canSubmitTeamKpiGroupToHr(group) {
    const rows = group?.rows || [];
    if (!rows.length) return false;
    if (rows.some(row => ['pending_supervisor', 'submitted', 'pending_hr', 'achieved', 'missed'].includes(normalizeKpiStatus(row.status)))) return false;
    const expired = isDateBeforeToday(group.periodEnd);
    const closed = rows.every(row => ['closed', 'expired'].includes(normalizeKpiStatus(row.status)));
    return Boolean(expired || closed);
}

function isDateBeforeToday(value) {
    if (!value) return false;
    const [year, month, day] = String(value).slice(0, 10).split('-').map(Number);
    if (!year || !month || !day) return false;
    const date = new Date(year, month - 1, day);
    const today = new Date();
    const todayOnly = new Date(today.getFullYear(), today.getMonth(), today.getDate());
    return date < todayOnly;
}

function renderTeamKpiWeightBadge(rows = selectedTeamKpiRows()) {
    const badge = document.getElementById('supervisorKpiWeightTotal');
    if (!badge) return;
    const total = Number(rows.reduce((sum, row) => sum + (Number(row.weight) || 0), 0).toFixed(2));
    badge.textContent = `Total KPI item weight: ${total}%`;
    badge.classList.toggle('valid', total === 100 || rows.length === 0);
    badge.classList.toggle('warn', total > 0 && total !== 100 && total <= 100);
    badge.classList.toggle('invalid', total > 100);
}

function getTeamKpiGroupByKey(key) {
    return groupAssignedTeamKpiRows(teamKpiRows).find(group => group.key === key) || null;
}

function openTeamKpiDetailModal(groupKey) {
    const group = getTeamKpiGroupByKey(groupKey);
    if (!group) {
        staffToast('KPI details are no longer available for this staff period.', 'error');
        return;
    }

    activeTeamKpiDetailGroup = {
        key: group.key,
        staffId: group.staffId,
        periodStart: group.periodStart,
        periodEnd: group.periodEnd
    };

    const modal = document.getElementById('teamKpiDetailModal');
    const title = document.getElementById('teamKpiDetailTitle');
    const meta = document.getElementById('teamKpiDetailMeta');
    if (!modal) return;

    if (title) title.textContent = `${displayStaffName(group.staff)} KPI Details`;
    if (meta) {
        meta.textContent = [
            displayStaffMeta(group.staff),
            `${formatDate(group.periodStart)} - ${formatDate(group.periodEnd)}`
        ].filter(Boolean).join(' | ');
    }

    renderTeamKpiDetailRows();
    modal.style.display = 'block';
    modal.classList.add('is-open');
}

function closeTeamKpiDetailModal() {
    const modal = document.getElementById('teamKpiDetailModal');
    if (!modal) return;
    modal.style.display = 'none';
    modal.classList.remove('is-open');
}

function getActiveTeamKpiDetailRows() {
    if (!activeTeamKpiDetailGroup) return [];
    return teamKpiRowsForStaffPeriod(
        activeTeamKpiDetailGroup.staffId,
        activeTeamKpiDetailGroup.periodStart,
        activeTeamKpiDetailGroup.periodEnd
    );
}

function renderTeamKpiDetailRows() {
    const tbody = document.getElementById('teamKpiDetailRowsBody');
    if (!tbody) return;
    const rows = getActiveTeamKpiDetailRows();
    ensureSupervisorKpiActionModals();
    renderTeamKpiDetailWeightBadge(rows);

    if (!rows.length) {
        tbody.innerHTML = '<tr><td colspan="9" class="loading-message">No KPIs assigned for this staff period</td></tr>';
        return;
    }

    tbody.innerHTML = rows.map(row => {
        const progress = calculateAchievement(row);
        const history = getTeamKpiHistoryRows(row);
        return `
            <tr data-team-kpi-row="${escapeHtml(row.id)}">
                <td><span class="supervisor-kpi-readonly">${escapeHtml(row.parameter_name || 'KPI')}</span></td>
                <td><span class="supervisor-kpi-readonly">${escapeHtml(kpiTypeLabel(row.measurement_type || 'number'))}</span></td>
                <td><span class="supervisor-kpi-readonly">${escapeHtml(row.target_value || '-')}</span></td>
                <td><span class="supervisor-kpi-readonly">${escapeHtml(row.current_value || '-')}</span></td>
                <td><span class="supervisor-kpi-readonly" data-kpi-weight-value>${Number(row.weight || 0)}%</span></td>
                <td><span class="supervisor-kpi-readonly">${escapeHtml(kpiDirectionLabel(row.direction || getDefaultKpiDirection(row.measurement_type)))}</span></td>
                <td><span class="supervisor-kpi-readonly">${escapeHtml(kpiStatusDisplay(row.status))}</span></td>
                <td><strong>${progress}%</strong></td>
                <td style="white-space:nowrap;">
                    <button type="button" class="btn btn-secondary btn-sm" data-team-kpi-edit="${escapeHtml(row.id)}">Edit</button>
                    <button type="button" class="btn btn-secondary btn-sm" data-team-kpi-history="${escapeHtml(row.id)}">History (${history.length})</button>
                </td>
            </tr>
        `;
    }).join('');
}

function renderTeamKpiSubmissionHistory(history = []) {
    if (!history.length) {
        return '<div class="supervisor-kpi-history-empty">No staff progress submitted yet.</div>';
    }

    return `
        <div class="supervisor-kpi-history-wrap">
            <table>
                <thead>
                    <tr>
                        <th>Date</th>
                        <th>New</th>
                        <th>Before</th>
                        <th>Total</th>
                        <th>Status</th>
                        <th>Evidence / Notes</th>
                    </tr>
                </thead>
                <tbody>
                    ${history.map(item => `
                        <tr>
                            <td>${formatDate(item.submitted_at || item.created_at)}</td>
                            <td>${escapeHtml(item.submitted_value || '-')}</td>
                            <td>${escapeHtml(item.previous_value || '0')}</td>
                            <td>${escapeHtml(item.cumulative_value || '-')}</td>
                            <td>${escapeHtml(kpiStatusDisplay(item.status))}</td>
                            <td>${escapeHtml(item.evidence || item.notes || '-')}</td>
                        </tr>
                    `).join('')}
                </tbody>
            </table>
        </div>
    `;
}

function getTeamKpiHistoryRows(row, preferredHistory = null) {
    const history = Array.isArray(preferredHistory)
        ? preferredHistory
        : (teamKpiSubmissionHistory[String(row?.id)] || []);
    if (history.length) return history;

    const currentValue = String(row?.current_value ?? '').trim();
    const evidence = String(row?.evidence ?? '').trim();
    const submittedAt = row?.submitted_at || row?.reviewed_at || row?.updated_at || row?.created_at;
    if (!currentValue && !evidence && !submittedAt) return [];

    return [{
        submitted_at: submittedAt,
        submitted_value: currentValue || '-',
        previous_value: '0',
        cumulative_value: currentValue || '-',
        status: row?.status || 'active',
        evidence: evidence || 'Legacy KPI progress record'
    }];
}

async function fetchTeamKpiSubmissionHistory(kpiId) {
    if (!kpiId) return [];
    const { data, error } = await supabaseClient
        .from('kpi_progress_submissions')
        .select('*')
        .eq('kpi_id', kpiId)
        .order('submitted_at', { ascending: false });

    if (error) {
        if (['PGRST205', '42P01'].includes(String(error.code || ''))) return [];
        throw error;
    }
    return data || [];
}

function ensureSupervisorKpiActionModals() {
    if (document.getElementById('supervisorKpiHistoryModal')) return;
    document.body.insertAdjacentHTML('beforeend', `
        <div id="supervisorKpiEditModal" class="modal supervisor-kpi-action-modal">
            <div class="modal-content supervisor-kpi-action-shell">
                <div class="modal-header">
                    <h2 id="supervisorKpiEditTitle">Edit KPI</h2>
                    <span class="close-modal" data-close-supervisor-kpi-action>&times;</span>
                </div>
                <div class="modal-body">
                    <form id="supervisorKpiEditForm" class="supervisor-kpi-action-form">
                        <input type="hidden" id="supervisorKpiEditId">
                        <label>
                            Weight
                            <input type="number" min="0" max="100" step="0.01" id="supervisorKpiEditWeight" class="form-control">
                        </label>
                        <div class="supervisor-kpi-actions">
                            <button type="button" class="btn btn-secondary" data-close-supervisor-kpi-action>Cancel</button>
                            <button type="submit" class="btn btn-primary" id="supervisorKpiEditSaveBtn">Save</button>
                        </div>
                    </form>
                </div>
            </div>
        </div>
        <div id="supervisorKpiHistoryModal" class="modal supervisor-kpi-action-modal">
            <div class="modal-content supervisor-kpi-action-shell supervisor-kpi-history-shell">
                <div class="modal-header">
                    <h2 id="supervisorKpiHistoryTitle">KPI History</h2>
                    <span class="close-modal" data-close-supervisor-kpi-action>&times;</span>
                </div>
                <div class="modal-body" id="supervisorKpiHistoryBody"></div>
            </div>
        </div>
    `);
    document.querySelectorAll('[data-close-supervisor-kpi-action]').forEach(button => {
        button.addEventListener('click', closeSupervisorKpiActionModals);
    });
    document.getElementById('supervisorKpiEditForm')?.addEventListener('submit', saveSupervisorKpiEditModal);
}

function openSupervisorKpiEditModal(id) {
    ensureSupervisorKpiActionModals();
    const row = teamKpiRows.find(item => String(item.id) === String(id));
    const modal = document.getElementById('supervisorKpiEditModal');
    if (!row || !modal) return;
    document.getElementById('supervisorKpiEditId').value = row.id;
    document.getElementById('supervisorKpiEditWeight').value = Number(row.weight || 0);
    document.getElementById('supervisorKpiEditTitle').textContent = `Edit ${row.parameter_name || 'KPI'}`;
    modal.style.display = 'block';
    modal.classList.add('is-open');
}

async function openSupervisorKpiHistoryModal(id) {
    ensureSupervisorKpiActionModals();
    const row = teamKpiRows.find(item => String(item.id) === String(id));
    const modal = document.getElementById('supervisorKpiHistoryModal');
    const body = document.getElementById('supervisorKpiHistoryBody');
    if (!row || !modal || !body) return;
    document.getElementById('supervisorKpiHistoryTitle').textContent = `${row.parameter_name || 'KPI'} History`;
    body.innerHTML = '<div class="loading-message">Loading KPI history...</div>';
    modal.style.display = 'block';
    modal.classList.add('is-open');

    try {
        const freshHistory = await fetchTeamKpiSubmissionHistory(row.id);
        teamKpiSubmissionHistory[String(row.id)] = freshHistory;
        body.innerHTML = renderTeamKpiSubmissionHistory(getTeamKpiHistoryRows(row, freshHistory));
        renderTeamKpiDetailRows();
    } catch (error) {
        console.error('Supervisor KPI history load error:', error);
        const cachedHistory = getTeamKpiHistoryRows(row);
        body.innerHTML = cachedHistory.length
            ? renderTeamKpiSubmissionHistory(cachedHistory)
            : '<div class="supervisor-kpi-history-empty">Unable to load KPI history.</div>';
    }
}

function closeSupervisorKpiActionModals() {
    document.querySelectorAll('.supervisor-kpi-action-modal').forEach(modal => {
        modal.style.display = 'none';
        modal.classList.remove('is-open');
    });
}

async function saveSupervisorKpiEditModal(event) {
    event.preventDefault();
    const button = document.getElementById('supervisorKpiEditSaveBtn');
    const id = document.getElementById('supervisorKpiEditId')?.value || '';
    const value = document.getElementById('supervisorKpiEditWeight')?.value || '0';
    const row = teamKpiRows.find(item => String(item.id) === String(id));
    if (!row) return;

    try {
        setBusyButton(button, true, 'Saving...');
        await saveTeamKpiRowWeight(id, Number(value || 0));
        closeSupervisorKpiActionModals();
        staffToast('KPI row saved.', 'success');
    } catch (error) {
        console.error('Supervisor KPI edit modal error:', error);
        staffToast(`Unable to update KPI: ${error.message || error}`, 'error');
    } finally {
        setBusyButton(button, false, 'Save');
    }
}

function renderTeamKpiDetailWeightBadge(rows = getActiveTeamKpiDetailRows()) {
    const badge = document.getElementById('teamKpiDetailWeightTotal');
    if (!badge) return;
    const total = Number(rows.reduce((sum, row) => sum + (Number(row.weight) || 0), 0).toFixed(2));
    badge.textContent = `Total KPI item weight: ${total}%`;
    badge.classList.toggle('valid', total === 100 || rows.length === 0);
    badge.classList.toggle('warn', total > 0 && total !== 100 && total <= 100);
    badge.classList.toggle('invalid', total > 100);
}

function getRenderedTeamKpiDetailRows() {
    return getActiveTeamKpiDetailRows().map(row => {
        const input = document.querySelector(`#teamKpiDetailRowsBody [data-team-kpi-row="${escapeCssAttribute(row.id)}"] [data-kpi-field="weight"]`);
        return { ...row, weight: Number(input ? input.value : (row.weight || 0)) };
    });
}

async function assignTeamKpiTemplate() {
    throw new Error('KPI configuration is managed by HR.');
    const staff = teamKpiStaff.find(row => String(row.id) === String(selectedTeamKpiStaffId()));
    const groupId = document.getElementById('supervisorKpiGroupId')?.value || '';
    const group = teamKpiTemplates.find(row => String(row.id) === String(groupId));
    const items = teamKpiTemplateItems[groupId] || [];
    const period = selectedTeamKpiPeriod();
    const replaceExisting = Boolean(document.getElementById('supervisorKpiReplaceExisting')?.checked);

    if (!staff) throw new Error('Select one of your direct reports.');
    if (!group || !items.length) throw new Error('Select a KPI template with at least one item.');
    if (!period.start || !period.end || new Date(period.end) < new Date(period.start)) throw new Error('Select a valid KPI period.');
    if (items.reduce((sum, item) => sum + (Number(item.default_weight) || 0), 0) > 100) throw new Error('This template is above 100%. Edit the template weights first.');

    const confirmed = await AppDialog.confirm(`Assign "${group.name}" to ${displayStaffName(staff)}?`, {
        title: 'Assign KPI',
        okText: 'Assign',
        tone: 'primary'
    });
    if (!confirmed) return;

    if (replaceExisting) {
        const names = items.map(item => item.parameter_name).filter(Boolean);
        if (names.length) {
            const { error } = await supabaseClient
                .from('staff_kpi_progress')
                .delete()
                .eq('staff_id', staff.id)
                .eq('period_start', period.start)
                .eq('period_end', period.end)
                .in('parameter_name', names);
            if (error) throw error;
        }
    }

    const key = (row) => [
        String(row.parameter_name || '').trim().toLowerCase(),
        String(row.target_value ?? row.default_target ?? '').trim().toLowerCase(),
        String(row.group_id || group.id || '')
    ].join('::');
    const existing = new Set(selectedTeamKpiRows().map(row => key(row)));
    const now = new Date().toISOString();
    const rows = items.map(item => ({
        staff_id: staff.id,
        organization_id: currentStaff.organization_id,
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
        reviewed_by: currentStaff.id,
        created_at: now,
        updated_at: now
    })).filter(row => replaceExisting || !existing.has(key(row)));

    if (!rows.length) {
        staffToast('No new KPIs were assigned because matching KPIs already exist for this period.', 'info');
        return;
    }

    const nextRows = replaceExisting ? rows : selectedTeamKpiRows().concat(rows);
    if (nextRows.reduce((sum, row) => sum + (Number(row.weight) || 0), 0) > 100) {
        throw new Error('The selected staff period would be above 100%. Edit existing weights or replace matching KPIs.');
    }

    await insertRowsWithFallback('staff_kpi_progress', rows);
    await loadTeamKpiWorkspace();
    staffToast(`${rows.length} KPI record${rows.length === 1 ? '' : 's'} assigned.`, 'success');
}

async function addTeamKpiRow(staffIdArg, periodStartArg, periodEndArg) {
    throw new Error('KPI configuration is managed by HR.');
    const staffId = staffIdArg || selectedTeamKpiStaffId();
    const period = {
        start: periodStartArg || selectedTeamKpiPeriod().start,
        end: periodEndArg || selectedTeamKpiPeriod().end
    };
    const staff = teamKpiStaff.find(row => String(row.id) === String(staffId));
    if (!staff) throw new Error('Select one of your direct reports.');
    if (!period.start || !period.end || new Date(period.end) < new Date(period.start)) throw new Error('Select a valid KPI period.');

    const currentTotal = teamKpiRowsForStaffPeriod(staff.id, period.start, period.end)
        .reduce((sum, row) => sum + (Number(row.weight) || 0), 0);
    const now = new Date().toISOString();
    await insertRowsWithFallback('staff_kpi_progress', [{
        staff_id: staff.id,
        organization_id: currentStaff.organization_id,
        parameter_name: 'New KPI',
        measurement_type: 'number',
        target_value: '',
        current_value: '',
        direction: 'higher_better',
        weight: Math.max(0, Number((100 - currentTotal).toFixed(2))),
        period_start: period.start,
        period_end: period.end,
        status: 'active',
        notes: 'Assigned by supervisor',
        reviewed_by: currentStaff.id,
        created_at: now,
        updated_at: now
    }]);
    await loadTeamKpiWorkspace();
    staffToast('KPI row added. Edit the details and save.', 'success');
}

async function handleTeamKpiRowAction(event) {
    const detailsBtn = event.target.closest('[data-team-kpi-details]');
    if (detailsBtn) {
        openTeamKpiDetailModal(detailsBtn.dataset.teamKpiDetails);
        return;
    }
    const closeBtn = event.target.closest('[data-team-kpi-close]');
    if (closeBtn) {
        await closeTeamKpiGroup(closeBtn.dataset.teamKpiClose, closeBtn);
        return;
    }
    const submitBtn = event.target.closest('[data-team-kpi-submit-hr]');
    if (submitBtn) {
        await submitTeamKpiGroupToHr(submitBtn.dataset.teamKpiSubmitHr, submitBtn);
    }
}

async function closeTeamKpiGroup(groupKey, button = null) {
    const group = getTeamKpiGroupByKey(groupKey);
    if (!group || !canCloseTeamKpiGroup(group)) return;

    const confirmed = await AppDialog.confirm(`Close KPI period for ${displayStaffName(group.staff)}?`, {
        title: 'Close KPI Period',
        okText: 'Close',
        tone: 'primary'
    });
    if (!confirmed) return;

    const now = new Date().toISOString();
    try {
        setBusyButton(button, true, 'Closing...');
        await Promise.all(group.rows.map(row => updateRowWithFallback('staff_kpi_progress', {
            status: 'closed',
            closed_at: now,
            closed_by: currentStaff?.id || null,
            updated_at: now
        }, query => query.eq('id', row.id).eq('staff_id', row.staff_id))));
        await loadTeamKpiWorkspace();
        staffToast('KPI period closed. You can now submit it to HR.', 'success');
    } finally {
        setBusyButton(button, false, 'Close');
    }
}

async function submitTeamKpiGroupToHr(groupKey, button = null) {
    const group = getTeamKpiGroupByKey(groupKey);
    if (!group || !canSubmitTeamKpiGroupToHr(group)) return;

    const confirmed = await AppDialog.confirm(`Submit completed KPI period for ${displayStaffName(group.staff)} to HR?`, {
        title: 'Submit KPI to HR',
        okText: 'Submit to HR',
        tone: 'primary'
    });
    if (!confirmed) return;

    const now = new Date().toISOString();
    try {
        setBusyButton(button, true, 'Submitting...');
        await Promise.all(group.rows.map(row => updateRowWithFallback('staff_kpi_progress', {
            status: 'pending_hr',
            closed_at: row.closed_at || now,
            closed_by: row.closed_by || currentStaff?.id || null,
            final_submitted_at: now,
            final_submitted_by: currentStaff?.id || null,
            updated_at: now
        }, query => query.eq('id', row.id).eq('staff_id', row.staff_id))));
        await loadTeamKpiWorkspace();
        staffToast('Closed KPI record submitted to HR for final approval.', 'success');
    } finally {
        setBusyButton(button, false, 'Submit to HR');
    }
}

async function handleTeamKpiDetailRowAction(event) {
    const editBtn = event.target.closest('[data-team-kpi-edit]');
    const historyBtn = event.target.closest('[data-team-kpi-history]');
    const cancelBtn = event.target.closest('[data-team-kpi-cancel-edit]');
    const saveBtn = event.target.closest('[data-team-kpi-save]');
    const id = editBtn?.dataset.teamKpiEdit
        || historyBtn?.dataset.teamKpiHistory
        || cancelBtn?.dataset.teamKpiCancelEdit
        || saveBtn?.dataset.teamKpiSave;
    if (!id) return;

    try {
        if (editBtn) {
            openSupervisorKpiEditModal(id);
        } else if (historyBtn) {
            await openSupervisorKpiHistoryModal(id);
        } else if (cancelBtn) {
            renderTeamKpiDetailRows();
        } else if (saveBtn) {
            setBusyButton(saveBtn, true, 'Saving...');
            await saveTeamKpiRow(id);
            staffToast('KPI row saved.', 'success');
        }
    } catch (error) {
        console.error('Team KPI row action error:', error);
        staffToast(`Unable to update KPI: ${error.message || error}`, 'error');
    } finally {
        if (saveBtn) setBusyButton(saveBtn, false, 'Save');
    }
}

function startTeamKpiRowEdit(id) {
    const row = teamKpiRows.find(item => String(item.id) === String(id));
    const tr = document.querySelector(`#teamKpiDetailRowsBody [data-team-kpi-row="${escapeCssAttribute(id)}"]`);
    if (!row || !tr) return;

    const weightCell = tr.children[4];
    const actionsCell = tr.children[8];
    if (weightCell) {
        weightCell.innerHTML = `
            <input type="number" min="0" max="100" step="0.01" class="form-control supervisor-kpi-input supervisor-kpi-weight-input" data-kpi-field="weight" value="${Number(row.weight || 0)}">
        `;
    }
    if (actionsCell) {
        actionsCell.innerHTML = `
            <button type="button" class="btn btn-success btn-sm" data-team-kpi-save="${escapeHtml(row.id)}">Save</button>
            <button type="button" class="btn btn-secondary btn-sm" data-team-kpi-cancel-edit="${escapeHtml(row.id)}">Cancel</button>
        `;
    }
    renderTeamKpiDetailWeightBadge(getRenderedTeamKpiDetailRows());
}

function toggleTeamKpiRowHistory(id) {
    const row = document.querySelector(`#teamKpiDetailRowsBody [data-team-kpi-history-row="${escapeCssAttribute(id)}"]`);
    if (!row) return;
    row.style.display = row.style.display === 'none' ? '' : 'none';
}

async function saveTeamKpiRow(id) {
    const tr = document.querySelector(`#teamKpiDetailRowsBody [data-team-kpi-row="${escapeCssAttribute(id)}"]`);
    const weightInput = tr?.querySelector('[data-kpi-field="weight"]');
    await saveTeamKpiRowWeight(id, Number(weightInput?.value || 0));
}

async function saveTeamKpiRowWeight(id, weight) {
    throw new Error('KPI configuration is managed by HR.');
    const row = teamKpiRows.find(item => String(item.id) === String(id));
    if (!row || !teamKpiStaff.some(staff => String(staff.id) === String(row.staff_id))) throw new Error('This KPI does not belong to one of your direct reports.');

    const payload = {
        weight: Number(weight || 0)
    };
    payload.updated_at = new Date().toISOString();
    if (!Number.isFinite(payload.weight) || payload.weight < 0 || payload.weight > 100) throw new Error('KPI weight must be between 0 and 100.');

    const nextRows = teamKpiRowsForStaffPeriod(row.staff_id, row.period_start, row.period_end)
        .map(item => String(item.id) === String(id) ? { ...item, weight: payload.weight } : item);
    if (nextRows.reduce((sum, item) => sum + (Number(item.weight) || 0), 0) > 100) throw new Error('The selected staff period is above 100%. Reduce the KPI item weights.');

    await updateRowWithFallback('staff_kpi_progress', payload, query => query.eq('id', id).eq('staff_id', row.staff_id));
    await loadTeamKpiWorkspace();
}

async function deleteTeamKpiRow(id) {
    throw new Error('KPI configuration is managed by HR.');
    const row = teamKpiRows.find(item => String(item.id) === String(id));
    if (!row || !teamKpiStaff.some(staff => String(staff.id) === String(row.staff_id))) throw new Error('This KPI does not belong to one of your direct reports.');
    const confirmed = await AppDialog.confirm(`Delete "${row.parameter_name || 'this KPI'}"?`, {
        title: 'Delete KPI',
        okText: 'Delete',
        tone: 'danger'
    });
    if (!confirmed) return;

    const { error } = await supabaseClient.from('staff_kpi_progress').delete().eq('id', id).eq('staff_id', row.staff_id);
    if (error) throw error;
    await loadTeamKpiWorkspace();
    renderTeamKpiDetailRows();
    staffToast('KPI row deleted.', 'success');
}

function renderTeamKpiReviews() {
    const tbody = document.getElementById('teamKpiReviewBody');
    if (!tbody) return;
    const staffById = new Map(teamKpiStaff.map(staff => [String(staff.id), staff]));
    const rows = teamKpiRows
        .filter(row => ['pending_supervisor', 'submitted'].includes(normalizeKpiStatus(row.status)))
        .sort((a, b) => String(b.updated_at || b.created_at || '').localeCompare(String(a.updated_at || a.created_at || '')));

    if (!teamKpiStaff.length) {
        tbody.innerHTML = '<tr><td colspan="7" class="loading-message">No direct reports available for KPI review</td></tr>';
        return;
    }
    if (!rows.length) {
        tbody.innerHTML = '<tr><td colspan="7" class="loading-message">No KPI progress awaiting your review</td></tr>';
        return;
    }

    tbody.innerHTML = rows.map(row => {
        const staff = staffById.get(String(row.staff_id));
        const submission = teamKpiPendingSubmissionByKpiId.get(String(row.id));
        const reviewRow = submission ? { ...row, current_value: submission.cumulative_value || row.current_value } : row;
        const progress = calculateAchievement(reviewRow);
        return `
            <tr>
                <td><strong>${escapeHtml(displayStaffName(staff))}</strong></td>
                <td>${escapeHtml(row.parameter_name || 'KPI')}</td>
                <td>${escapeHtml(row.target_value || '-')}</td>
                <td>${escapeHtml(submission?.submitted_value || row.current_value || '-')}</td>
                <td><strong>${progress}%</strong></td>
                <td>${formatDate(row.period_start)} - ${formatDate(row.period_end)}</td>
                <td style="white-space:nowrap;">
                    <button type="button" class="btn btn-secondary btn-sm" data-team-kpi-review="view" data-id="${escapeHtml(row.id)}">View</button>
                    <button type="button" class="btn btn-success btn-sm" data-team-kpi-review="approve" data-id="${escapeHtml(row.id)}">Approve Progress</button>
                    <button type="button" class="btn btn-danger btn-sm" data-team-kpi-review="return" data-id="${escapeHtml(row.id)}">Return</button>
                </td>
            </tr>
        `;
    }).join('');
}

async function handleTeamKpiReviewAction(event) {
    const button = event.target.closest('[data-team-kpi-review]');
    if (!button) return;
    const id = button.dataset.id;
    const action = button.dataset.teamKpiReview;
    const row = teamKpiRows.find(item => String(item.id) === String(id));
    if (action === 'view') {
        openTeamKpiReviewModal(id);
        return;
    }
    if (!row) {
        staffToast('This KPI progress record is no longer available.', 'error');
        return;
    }
    const submission = teamKpiPendingSubmissionByKpiId.get(String(row.id));
    const confirmed = await AppDialog.confirm(
        action === 'approve'
            ? 'Approve this KPI progress?'
            : 'Return this KPI progress to staff?',
        {
            title: action === 'approve' ? 'Approve KPI Progress' : 'Return KPI Progress',
            okText: action === 'approve' ? 'Approve' : 'Return',
            tone: action === 'approve' ? 'primary' : 'danger'
        }
    );
    if (!confirmed) return;

    try {
        setBusyButton(button, true, action === 'approve' ? 'Approving...' : 'Returning...');
        await resolveTeamKpiTranche(row, submission, action);
        await loadTeamKpiWorkspace();
        closeTeamKpiReviewModal();
        staffToast(
            action === 'approve'
                ? 'KPI progress approved by supervisor.'
                : 'KPI returned to staff.',
            'success'
        );
    } catch (error) {
        console.error('Team KPI review action error:', error);
        staffToast(`Unable to update KPI: ${error.message || error}`, 'error');
    } finally {
        setBusyButton(button, false, action === 'approve' ? 'Approve Progress' : 'Return');
    }
}

async function resolveTeamKpiTranche(row, submission, action) {
    const now = new Date().toISOString();
    if (!submission) {
        const payload = action === 'approve'
            ? { status: 'reviewed', reviewed_at: now, reviewed_by: currentStaff?.id || null, updated_at: now }
            : { status: 'active', updated_at: now };
        await updateRowWithFallback('staff_kpi_progress', payload, query => query.eq('id', row.id));
        return;
    }

    if (action === 'approve') {
        await updateRowWithFallback('kpi_progress_submissions', {
            status: 'approved',
            reviewed_at: now,
            reviewed_by: currentStaff?.id || null
        }, query => query.eq('id', submission.id));

        await updateRowWithFallback('staff_kpi_progress', {
            current_value: submission.cumulative_value || HRHubKpi.progressValue(row, submission.submitted_value),
            evidence: submission.evidence || row.evidence || '',
            status: 'reviewed',
            reviewed_at: now,
            reviewed_by: currentStaff?.id || null,
            updated_at: now
        }, query => query.eq('id', row.id));
        return;
    }

    await updateRowWithFallback('kpi_progress_submissions', {
        status: 'returned',
        reviewed_at: now,
        reviewed_by: currentStaff?.id || null
    }, query => query.eq('id', submission.id));

    await updateRowWithFallback('staff_kpi_progress', {
        status: 'active',
        updated_at: now
    }, query => query.eq('id', row.id));
}

function openTeamKpiReviewModal(id) {
    const row = teamKpiRows.find(item => String(item.id) === String(id));
    if (!row) {
        staffToast('This KPI progress record is no longer available.', 'error');
        return;
    }
    const modal = document.getElementById('teamKpiReviewModal');
    const title = document.getElementById('teamKpiReviewModalTitle');
    const body = document.getElementById('teamKpiReviewModalBody');
    if (!modal || !body) return;

    const staff = teamKpiStaff.find(item => String(item.id) === String(row.staff_id));
    const submission = teamKpiPendingSubmissionByKpiId.get(String(row.id));
    const reviewRow = submission ? { ...row, current_value: submission.cumulative_value || row.current_value } : row;
    const progress = calculateAchievement(reviewRow);
    activeTeamKpiReviewId = String(id);
    if (title) title.textContent = row.parameter_name || 'KPI Progress Review';

    body.innerHTML = `
        <div class="team-kpi-project-detail-head">
            <div>
                <h3>${escapeHtml(displayStaffName(staff))}</h3>
                <p>${escapeHtml(displayStaffMeta(staff) || 'Direct report')}</p>
            </div>
            <span class="team-kpi-staff-total">${progress}% progress</span>
        </div>
        <div class="team-kpi-review-grid">
            <div><small>KPI</small><strong>${escapeHtml(row.parameter_name || 'KPI')}</strong></div>
            <div><small>Target</small><strong>${escapeHtml(row.target_value || '-')}</strong></div>
            <div><small>Current</small><strong>${escapeHtml(submission?.submitted_value || row.current_value || '-')}</strong></div>
            <div><small>Weight</small><strong>${Number(row.weight || 0)}%</strong></div>
            <div><small>Period</small><strong>${formatDate(row.period_start)} - ${formatDate(row.period_end)}</strong></div>
            <div><small>Status</small><strong>${escapeHtml(kpiStatusDisplay(row.status))}</strong></div>
        </div>
        ${(submission?.evidence || row.evidence) ? `<div class="team-kpi-review-note"><small>Evidence / Notes</small><p>${escapeHtml(submission?.evidence || row.evidence)}</p></div>` : ''}
        ${row.notes ? `<div class="team-kpi-review-note"><small>Assignment Note</small><p>${escapeHtml(row.notes)}</p></div>` : ''}
        <div class="supervisor-kpi-actions">
            <button type="button" class="btn btn-secondary" data-close="teamKpiReviewModal">Close</button>
            <button type="button" class="btn btn-danger" data-team-kpi-review="return" data-id="${escapeHtml(row.id)}">Return to Staff</button>
            <button type="button" class="btn btn-success" data-team-kpi-review="approve" data-id="${escapeHtml(row.id)}">Approve Progress</button>
        </div>
    `;

    body.querySelector('[data-close="teamKpiReviewModal"]')?.addEventListener('click', closeTeamKpiReviewModal);
    modal.style.display = 'block';
    modal.classList.add('is-open');
}

function closeTeamKpiReviewModal() {
    const modal = document.getElementById('teamKpiReviewModal');
    if (!modal) return;
    activeTeamKpiReviewId = '';
    modal.style.display = 'none';
    modal.classList.remove('is-open');
}

function renderTeamKpiTemplates() {
    const list = document.getElementById('kpiTemplateList');
    if (!list) return;
    if (!teamKpiTemplates.length) {
        list.innerHTML = `
            <div class="kpi-empty">
                <h3>No KPI Templates Yet</h3>
                <p>Create a template, then assign it to staff under Assign KPIs.</p>
            </div>
        `;
        return;
    }

    list.innerHTML = teamKpiTemplates.map(template => {
        const items = teamKpiTemplateItems[template.id] || [];
        const total = items.reduce((sum, item) => sum + (Number(item.default_weight) || 0), 0);
        return `
            <article class="kpi-template-card">
                <h3>${escapeHtml(template.name || 'Untitled template')}</h3>
                <p>${escapeHtml(template.description || 'No description')}</p>
                <div class="kpi-template-items">
                    ${items.slice(0, 5).map(item => `
                        <div class="kpi-template-item">
                            <span>${escapeHtml(item.parameter_name || 'KPI')}</span>
                            <strong>${Number(item.default_weight || 0)}%</strong>
                        </div>
                    `).join('')}
                    ${items.length > 5 ? `<small>+ ${items.length - 5} more</small>` : ''}
                    ${items.length ? '' : '<small>No KPI items added yet</small>'}
                </div>
                <small>Total weight: ${Number(total.toFixed(2))}%</small>
                <div class="kpi-template-actions">
                    <button type="button" class="btn btn-secondary btn-sm" data-template-edit="${escapeHtml(template.id)}">Edit</button>
                    <button type="button" class="btn btn-danger btn-sm" data-template-delete="${escapeHtml(template.id)}">Delete</button>
                </div>
            </article>
        `;
    }).join('');
}

async function handleKpiTemplateAction(event) {
    return staffToast('KPI configuration is managed by HR.', 'info');
    const edit = event.target.closest('[data-template-edit]');
    const del = event.target.closest('[data-template-delete]');
    if (edit) openKpiTemplateModal(edit.dataset.templateEdit);
    if (!del) return;

    const template = teamKpiTemplates.find(row => String(row.id) === String(del.dataset.templateDelete));
    if (!template) return;
    const confirmed = await AppDialog.confirm(`Delete "${template.name || 'this template'}"?`, {
        title: 'Delete KPI Template',
        okText: 'Delete',
        tone: 'danger'
    });
    if (!confirmed) return;

    try {
        await supabaseClient.from('kpi_group_items').delete().eq('group_id', template.id);
        const { error } = await supabaseClient.from('kpi_groups').delete().eq('id', template.id).eq('organization_id', currentStaff.organization_id);
        if (error) throw error;
        await loadTeamKpiWorkspace();
        staffToast('KPI template deleted.', 'success');
    } catch (error) {
        console.error('Delete KPI template error:', error);
        staffToast(`Unable to delete template: ${error.message || error}`, 'error');
    }
}

function openKpiTemplateModal(templateId = '') {
    const modal = document.getElementById('kpiTemplateModal');
    if (!modal) return;
    const template = teamKpiTemplates.find(row => String(row.id) === String(templateId));
    document.getElementById('kpiTemplateModalTitle').textContent = template ? 'Edit KPI Template' : 'Create KPI Template';
    document.getElementById('kpiTemplateId').value = template?.id || '';
    document.getElementById('kpiTemplateName').value = template?.name || '';
    document.getElementById('kpiTemplateDescription').value = template?.description || '';

    const itemsWrap = document.getElementById('kpiTemplateItems');
    if (itemsWrap) {
        itemsWrap.innerHTML = '';
        const items = template ? (teamKpiTemplateItems[template.id] || []) : [];
        (items.length ? items : [{ parameter_name: '', measurement_type: 'number', default_target: '', default_weight: 0, direction: 'higher_better' }])
            .forEach(item => addKpiTemplateItemRow(item));
    }
    updateTemplateWeightTotal();
    modal.style.display = 'block';
    modal.classList.add('is-open');
}

function closeKpiTemplateModal() {
    const modal = document.getElementById('kpiTemplateModal');
    if (!modal) return;
    modal.style.display = 'none';
    modal.classList.remove('is-open');
}

function addKpiTemplateItemRow(item = {}) {
    const wrap = document.getElementById('kpiTemplateItems');
    if (!wrap) return;
    const row = document.createElement('div');
    row.className = 'supervisor-kpi-grid kpi-template-edit-row';
    row.innerHTML = `
        <div class="form-group">
            <label>KPI Name</label>
            <input class="form-control template-item-name" value="${escapeHtml(item.parameter_name || '')}" placeholder="e.g. Sales Conversion">
        </div>
        <div class="form-group">
            <label>Type</label>
            <select class="form-control template-item-type">${kpiTypeOptions(item.measurement_type || 'number')}</select>
        </div>
        <div class="form-group">
            <label>Target</label>
            <input class="form-control template-item-target" value="${escapeHtml(item.default_target || '')}">
        </div>
        <div class="form-group">
            <label>Weight</label>
            <input type="number" min="0" max="100" step="0.01" class="form-control template-item-weight" value="${Number(item.default_weight || 0)}">
        </div>
        <div class="form-group">
            <label>Direction</label>
            <select class="form-control template-item-direction">${kpiDirectionOptions(item.direction || getDefaultKpiDirection(item.measurement_type))}</select>
        </div>
        <div class="form-group">
            <label>Action</label>
            <button type="button" class="btn btn-danger template-item-remove">Remove</button>
        </div>
    `;
    row.querySelector('.template-item-remove')?.addEventListener('click', () => {
        row.remove();
        updateTemplateWeightTotal();
    });
    row.querySelector('.template-item-weight')?.addEventListener('input', updateTemplateWeightTotal);
    row.querySelector('.template-item-type')?.addEventListener('change', (event) => {
        const direction = row.querySelector('.template-item-direction');
        if (direction) direction.value = getDefaultKpiDirection(event.target.value);
    });
    wrap.appendChild(row);
    updateTemplateWeightTotal();
}

function updateTemplateWeightTotal() {
    const total = Array.from(document.querySelectorAll('.template-item-weight')).reduce((sum, input) => sum + (Number(input.value) || 0), 0);
    const badge = document.getElementById('kpiTemplateWeightTotal');
    if (!badge) return total;
    badge.textContent = `Total template weight: ${Number(total.toFixed(2))}%`;
    badge.classList.toggle('valid', total <= 100);
    badge.classList.toggle('warn', total > 0 && total !== 100 && total <= 100);
    badge.classList.toggle('invalid', total > 100);
    return total;
}

async function saveKpiTemplate(event) {
    throw new Error('KPI configuration is managed by HR.');
    event.preventDefault();
    const button = document.getElementById('saveKpiTemplateBtn');
    const templateId = document.getElementById('kpiTemplateId')?.value || '';
    const name = document.getElementById('kpiTemplateName')?.value.trim() || '';
    const description = document.getElementById('kpiTemplateDescription')?.value.trim() || '';
    const items = collectKpiTemplateItems();

    if (!name) return staffToast('Enter a template name.', 'error');
    if (!items.length) return staffToast('Add at least one KPI item.', 'error');
    if (updateTemplateWeightTotal() > 100) return staffToast('Template weight cannot be more than 100%.', 'error');

    try {
        setBusyButton(button, true, 'Saving...');
        let savedId = templateId;
        if (templateId) {
            await updateRowWithFallback(
                'kpi_groups',
                { name, description, updated_at: new Date().toISOString() },
                query => query.eq('id', templateId).eq('organization_id', currentStaff.organization_id)
            );
        } else {
            savedId = await insertKpiGroupWithFallback({ organization_id: currentStaff.organization_id, name, description });
        }

        if (templateId) {
            const { error: deleteError } = await supabaseClient.from('kpi_group_items').delete().eq('group_id', savedId);
            if (deleteError) throw deleteError;
        }

        await insertRowsWithFallback('kpi_group_items', items.map((item, index) => ({
            group_id: savedId,
            parameter_name: item.parameter_name,
            measurement_type: item.measurement_type,
            default_target: item.default_target,
            default_weight: item.default_weight,
            direction: item.direction,
            sort_order: index + 1
        })));

        pendingTeamKpiTemplateSelection = String(savedId || '');
        closeKpiTemplateModal();
        await loadTeamKpiWorkspace();
        staffToast(templateId ? 'KPI template updated.' : 'KPI template created.', 'success');
    } catch (error) {
        const message = describeDbError(error);
        console.error('Save KPI template error:', message, error);
        staffToast(`Unable to save template: ${message}`, 'error');
    } finally {
        setBusyButton(button, false, 'Save Template');
    }
}

function collectKpiTemplateItems() {
    return Array.from(document.querySelectorAll('.kpi-template-edit-row')).map(row => {
        const type = row.querySelector('.template-item-type')?.value || 'number';
        return {
            parameter_name: row.querySelector('.template-item-name')?.value.trim() || '',
            measurement_type: type,
            default_target: row.querySelector('.template-item-target')?.value || '',
            default_weight: Number(row.querySelector('.template-item-weight')?.value || 0),
            direction: row.querySelector('.template-item-direction')?.value || getDefaultKpiDirection(type)
        };
    }).filter(item => item.parameter_name);
}

function kpiTypeOptions(selected) {
    return TEAM_KPI_TYPES.map(type => `<option value="${escapeHtml(type.value)}" ${type.value === selected ? 'selected' : ''}>${escapeHtml(type.label)}</option>`).join('');
}

function kpiTypeLabel(value) {
    return TEAM_KPI_TYPES.find(type => type.value === value)?.label || value || 'Number';
}

function kpiDirectionOptions(selected) {
    return [
        ['higher_better', 'Higher is better'],
        ['lower_better', 'Lower is better'],
        ['binary', 'Done / not done'],
        ['milestone', 'Milestone']
    ].map(([value, label]) => `<option value="${value}" ${value === selected ? 'selected' : ''}>${label}</option>`).join('');
}

function kpiDirectionLabel(value) {
    return [
        ['higher_better', 'Higher is better'],
        ['lower_better', 'Lower is better'],
        ['binary', 'Done / not done'],
        ['milestone', 'Milestone']
    ].find(([direction]) => direction === value)?.[1] || value || 'Higher is better';
}

function kpiStatusOptions(selected) {
    const normalized = normalizeKpiStatus(selected);
    const options = [
        ['active', 'Active'],
        ['reviewed', 'Supervisor Reviewed'],
        ['closed', 'Closed'],
        ['expired', 'Expired'],
        ['achieved', 'Achieved'],
        ['missed', 'Missed']
    ];
    if (normalized === 'pending_supervisor') options.splice(1, 0, ['pending_supervisor', 'Pending Supervisor']);
    if (normalized === 'pending_hr') options.splice(1, 0, ['pending_hr', 'Pending HR']);
    return options.map(([value, label]) => `<option value="${value}" ${value === normalized ? 'selected' : ''}>${label}</option>`).join('');
}

function getDefaultKpiDirection(type) {
    if (type === 'yesno') return 'binary';
    if (type === 'date') return 'milestone';
    return 'higher_better';
}

async function insertRowsWithFallback(table, rows) {
    if (!rows.length) return;
    let payload = rows;
    for (let attempt = 0; attempt < 6; attempt += 1) {
        const { error } = await supabaseClient.from(table).insert(payload);
        if (!error) return;
        const missing = getMissingDbColumnName(error);
        if (!missing || !payload.some(row => Object.prototype.hasOwnProperty.call(row, missing))) throw error;
        payload = payload.map(row => {
            const clone = { ...row };
            delete clone[missing];
            return clone;
        });
    }
}

async function insertKpiGroupWithFallback(group) {
    let payload = { ...group };
    for (let attempt = 0; attempt < 6; attempt += 1) {
        const { data, error } = await supabaseClient
            .from('kpi_groups')
            .insert(payload)
            .select('id')
            .single();
        if (!error) {
            if (!data?.id) throw new Error('KPI template was created but the new template ID was not returned.');
            return data.id;
        }
        const missing = getMissingDbColumnName(error);
        if (!missing || !Object.prototype.hasOwnProperty.call(payload, missing)) throw error;
        delete payload[missing];
    }
    throw new Error('KPI template could not be created after retrying compatible database fields.');
}

async function updateRowWithFallback(table, updates, applyFilters) {
    let payload = { ...updates };
    for (let attempt = 0; attempt < 6; attempt += 1) {
        const query = applyFilters(supabaseClient.from(table).update(payload));
        const { error } = await query;
        if (!error) return;
        const missing = getMissingDbColumnName(error);
        if (!missing || !Object.prototype.hasOwnProperty.call(payload, missing)) throw error;
        delete payload[missing];
    }
}

function displayStaffName(staff) {
    if (!staff) return 'Unknown staff';
    const composed = [staff.other_names, staff.surname].filter(Boolean).join(' ').trim();
    return composed || staff.name || staff.email || staff.staff_number || staff.employee_id || 'Unnamed staff';
}

function displayStaffEmail(staff) {
    return staff?.email || '';
}

function displayStaffMeta(staff) {
    if (!staff) return '';
    return [staff.role, staff.department, staff.email, staff.staff_number || staff.employee_id].filter(Boolean).join(' | ');
}

function escapeCssAttribute(value) {
    return String(value ?? '').replace(/\\/g, '\\\\').replace(/"/g, '\\"');
}

function setBusyButton(button, busy, text) {
    if (!button) return;
    button.disabled = Boolean(busy);
    if (text) button.textContent = text;
}

async function saveKpiCurrentValue(id, currentValue, evidence = '') {
    if (!id) return;

    const value = currentValue === '' ? null : currentValue;
    if (value === null || value === undefined || String(value).trim() === '') {
        throw new Error('Enter the new progress you want to submit.');
    }

    const row = staffKpis.find(kpi => String(kpi.id) === String(id)) || {};
    const history = kpiSubmissionHistory[String(id)] || [];
    if (history.some(item => normalizeKpiStatus(item.status) === 'pending_supervisor')) {
        throw new Error('This KPI already has a tranche awaiting supervisor approval.');
    }

    const cumulativeValue = HRHubKpi.progressValue(row, value);
    await insertRowsWithFallback('kpi_progress_submissions', [{
        kpi_id: id,
        organization_id: row.organization_id || currentStaff?.organization_id || null,
        staff_id: row.staff_id || currentStaff?.id,
        submitted_value: String(value),
        previous_value: row.current_value || '0',
        cumulative_value: cumulativeValue,
        evidence,
        status: 'pending_supervisor',
        submitted_at: new Date().toISOString()
    }]);

    await updateKpiProgressWithFallback(id, {
        evidence,
        status: 'pending_supervisor',
        submitted_at: new Date().toISOString(),
        updated_at: new Date().toISOString()
    });
}

function buildCumulativeProgress(previousValue, submittedValue) {
    const previous = Number(previousValue || 0);
    const submitted = Number(submittedValue || 0);
    if (Number.isFinite(previous) && Number.isFinite(submitted)) {
        return String(Number((previous + submitted).toFixed(2)));
    }
    return String(submittedValue ?? '');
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

function describeDbError(error) {
    if (!error) return 'Unknown database error.';
    if (typeof error === 'string') return error;
    const messageText = String([error.message, error.details, error.hint].filter(Boolean).join(' ')).toLowerCase();
    if (String(error.code || '') === '42501' || messageText.includes('row-level security')) {
        // Postgres names the blocked table in the error text (e.g. "for table staff_kpi_progress").
        const table = messageText.match(/(?:table|relation)\s+"?([a-z0-9_]+)"?/)?.[1] || 'this table';
        return `You do not have permission to save this KPI update. Please contact HR.`;
    }
    if (String(error.code || '') === 'PGRST205' && messageText.includes('kpi_progress_submissions')) {
        return 'KPI progress tracking is unavailable. Please contact HR.';
    }
    const parts = [error.message, error.details, error.hint, error.code]
        .map(part => String(part || '').trim())
        .filter(Boolean);
    if (parts.length) return parts.join(' ');
    try {
        return JSON.stringify(error);
    } catch {
        return 'Database returned an unreadable error object.';
    }
}

function calculateOverallKpiScore() {
    // Weighted so a KPI's assigned weight (not just a plain average) drives the overall score.
    if (window.HRHubKpi?.calculateOverallScore) {
        return window.HRHubKpi.calculateOverallScore(staffKpis);
    }

    const rows = Array.isArray(staffKpis) ? staffKpis : [];
    if (!rows.length) return 0;
    const total = rows.reduce((sum, kpi) => sum + Number(calculateAchievement(kpi) || 0), 0);
    return Math.round(total / rows.length);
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
    if (normalized === 'active') return 'Active';
    if (normalized === 'submitted') return 'Submitted';
    if (normalized === 'pending_supervisor') return 'Awaiting Supervisor';
    if (normalized === 'pending_hr') return 'Awaiting HR';
    if (normalized === 'reviewed') return 'Supervisor Approved';
    if (normalized === 'approved') return 'Approved';
    if (normalized === 'returned') return 'Returned to You';
    if (normalized === 'achieved') return 'Achieved';
    if (normalized === 'missed') return 'Missed';
    if (normalized === 'closed') return 'Closed';
    if (normalized === 'expired') return 'Expired';
    if (normalized === 'cancelled') return 'Cancelled';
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
