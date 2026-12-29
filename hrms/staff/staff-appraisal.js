// staff-appraisal.js

function normalizeRoleParameters(parameters) {
    if (!parameters) return [];

    if (Array.isArray(parameters)) {
        return parameters.filter(parameter => typeof parameter === 'string' ? parameter.trim() : (parameter?.name || parameter?.parameter));
    }

    if (typeof parameters === 'string') {
        try {
            const parsed = JSON.parse(parameters);
            return normalizeRoleParameters(parsed);
        } catch {
            return parameters.split(',').map(text => text.trim()).filter(Boolean);
        }
    }

    return [];
}

function appraisalScoreText(value) {
    const numeric = Number(value);
    if (!Number.isFinite(numeric) || numeric <= 0) return 'N/A';
    return `${Number((numeric * 20).toFixed(1))}/100`;
}


function getQuarterLabel(dateValue) {
    const d = dateValue ? new Date(dateValue) : new Date();
    const month = d.getMonth() + 1;
    const quarter = Math.ceil(month / 3);
    return `Q${quarter} ${d.getFullYear()}`;
}

function periodLabel(appraisal) {
    return getQuarterLabel(appraisal?.created_at || appraisal?.submitted_at || appraisal?.updated_at);
}

function isPendingStatus(status) {
    const normalized = String(status || '').toLowerCase();
    return ['draft', 'pending', 'submitted', 'returned', 'pending_staff_final'].includes(normalized);
}

function statusBadge(status) {
    const normalized = String(status || 'pending').toLowerCase();
    const stageLabels = {
        draft: 'Self Assessment',
        pending: 'Self Assessment',
        submitted: 'With Supervisor',
        returned: 'Returned to You',
        pending_staff_final: 'Final Comments',
        supervisor_completed: 'With HR',
        completed: 'Completed'
    };
    const label = stageLabels[normalized] || normalized || 'pending';
    const badgeClass = normalized === 'completed' ? 'active' : (isPendingStatus(normalized) ? 'pending' : 'trial');
    return `<span class="status ${badgeClass}">${label}</span>`;
}

function staffReviewScore(rows) {
    const rated = (Array.isArray(rows) ? rows : []).map(row => ({ rating: appraisalScoreFromRow(row), weight: Number(row.weight) || 1 })).filter(row => Number.isFinite(row.rating) && row.rating >= 1 && row.rating <= 5);
    const total = rated.reduce((sum, row) => sum + row.weight, 0);
    return total ? `${Number((rated.reduce((sum, row) => sum + row.rating / 5 * row.weight, 0) / total * 100).toFixed(1))}/100` : 'N/A';
}

function staffReviewLabel(row) {
    if (!row) return 'Pending';
    const rating = appraisalScoreFromRow(row);
    const label = appraisalLabelFromScore(rating);
    return Number.isFinite(rating) && label ? `${label} - ${rating.toFixed(1)}` : (label || 'N/A');
}

function renderAppraisalReadOnly(appraisal, roleName, parameters, sections) {
    if (window.HRAppraisalSummary?.renderRecord) {
        return `<section class="appraisal-modal-section"><div class="appraisal-section-heading"><h2>${periodLabel(appraisal)}</h2>${statusBadge(appraisal.status)}</div><p>Role: <strong>${roleName || 'N/A'}</strong></p></section>${window.HRAppraisalSummary.renderRecord(appraisal, { name:roleName, parameters, appraisal_sections:sections })}`;
    }
    const selfRows = Array.isArray(appraisal.self_rating) ? appraisal.self_rating : [];
    const supervisorRows = Array.isArray(appraisal.supervisor_rating) ? appraisal.supervisor_rating : [];
    const kpiSelfRows = Array.isArray(appraisal.kpi_self_rating) ? appraisal.kpi_self_rating : [];
    const kpiSupervisorRows = Array.isArray(appraisal.kpi_supervisor_rating) ? appraisal.kpi_supervisor_rating : [];

    const rowRating = (row) => {
        const score = appraisalScoreFromRow(row);
        return staffReviewLabel(row);
    };

    const perspectives = buildPerspectiveSections(roleName, parameters, sections).map(section => ({
        name: section.name,
        description: section.description,
        rows: section.metrics.map(metric => {
            const key = String(metric.name).toLowerCase();
            const self = selfRows.find(row => String(row.parameter || '').toLowerCase() === key);
            const sup = supervisorRows.find(row => String(row.parameter || '').toLowerCase() === key);
            return { name: metric.name, weight: self?.weight ?? sup?.weight ?? metric.weight, self, sup };
        })
    }));
    const known = new Set(perspectives.flatMap(section => section.rows.map(row => row.name.toLowerCase())));
    const extras = [...selfRows, ...supervisorRows].filter(row => row.parameter && !known.has(String(row.parameter).toLowerCase()));
    if (extras.length) {
        const names = [...new Set(extras.map(row => row.parameter))];
        perspectives.push({ name: 'Other', description: '', rows: names.map(name => {
            const self = selfRows.find(row => row.parameter === name);
            const sup = supervisorRows.find(row => row.parameter === name);
            return { name, weight: self?.weight ?? sup?.weight, self, sup };
        }) });
    }
    const summary = appraisal.performanceSummary;

    return `
        <section class="appraisal-modal-section appraisal-overview-section">
            <div class="appraisal-section-heading">
                <div>
                    <span class="appraisal-section-kicker">Appraisal period</span>
                    <h2>${periodLabel(appraisal)}</h2>
                    <p>Role: <strong>${roleName || 'N/A'}</strong></p>
                </div>
                ${statusBadge(appraisal.status)}
            </div>
        </section>

        <section class="appraisal-modal-section">
            <div class="appraisal-section-heading"><div><span class="appraisal-section-number">1</span><h3>Performance Review by Perspective</h3></div></div>
            ${!selfRows.length ? '<p class="muted appraisal-state-note">Self assessment not submitted yet.</p>' : ''}
            ${selfRows.length && !supervisorRows.length ? '<p class="muted appraisal-state-note">Awaiting supervisor review.</p>' : ''}
            ${perspectives.length ? perspectives.map(section => `
                <div class="performance-perspective">
                    <div class="performance-perspective-head"><div><small>Perspective</small><h4>${section.name}</h4>${section.description ? `<p>${section.description}</p>` : ''}</div><span>${section.rows.length} parameter${section.rows.length === 1 ? '' : 's'}</span></div>
                    ${section.rows.length ? `<div class="table-container"><table class="data-table"><thead><tr><th>Parameter</th><th>Weight</th><th>Your rating</th><th>Supervisor rating</th><th>Your comment</th><th>Supervisor comment</th></tr></thead><tbody>
                        ${section.rows.map(item => `<tr>
                            <td>${item.name}</td>
                            <td>${Number.isFinite(Number(item.weight)) && Number(item.weight) > 0 ? `${Number(item.weight)}%` : '—'}</td>
                            <td>${item.self ? rowRating(item.self) : '—'}</td>
                            <td>${item.sup ? rowRating(item.sup) : 'Pending'}</td>
                            <td>${item.sup?.comments || item.self?.comments || '—'}</td>
                        </tr>`).join('')}
                    </tbody></table></div>` : renderEmptyPerspective()}
                </div>`).join('') : renderEmptyPerspective()}
            <div class="appraisal-assessment-grid">
                <div class="appraisal-comments"><strong>Your score</strong><p>${staffReviewScore(selfRows)}</p></div>
                <div class="appraisal-comments"><strong>Supervisor score</strong><p>${staffReviewScore(supervisorRows)}</p></div>
                <div class="appraisal-comments"><strong>Your overall comments</strong><p>${appraisal.self_comments || '—'}</p></div>
                <div class="appraisal-comments"><strong>Supervisor overall comments</strong><p>${appraisal.supervisor_comments || '—'}</p></div>
            </div>
        </section>
        ${kpiSelfRows.length || kpiSupervisorRows.length ? `<section class="appraisal-modal-section performance-kpi-section">
            <div class="appraisal-section-heading"><div><span class="appraisal-section-number">3</span><h3>KPI Assessment</h3></div></div>
            ${kpiSelfRows.length ? `<div class="table-container"><table class="data-table"><thead><tr><th>KPI</th><th>Staff Rating</th><th>Supervisor Rating</th><th>Staff Comment</th><th>Supervisor Comment</th></tr></thead><tbody>${kpiSelfRows.map(row => {
                const supervisor = kpiSupervisorRows.find(item => String(item.kpi_id || item.parameter) === String(row.kpi_id || row.parameter));
                return `<tr><td>${row.parameter || 'KPI'}</td><td>${staffReviewLabel(row)}</td><td>${staffReviewLabel(supervisor)}</td><td>${supervisor?.comments || row.comments || '—'}</td></tr>`;
            }).join('')}</tbody></table></div>` : '<div class="appraisal-empty-state"><strong>No KPI assessment</strong><span>No KPI was assigned to this performance cycle.</span></div>'}
        </section>` : ''}

        <section class="appraisal-modal-section">
            <div class="appraisal-section-heading"><div><span class="appraisal-section-number">4</span><h3>Performance Summary</h3></div></div>
            ${StaffPerformanceSummary.render(summary, ['completed', 'approved'].includes(String(appraisal.status || '').toLowerCase()))}
        </section>

        <section class="appraisal-modal-section">
            <div class="appraisal-section-heading"><div><span class="appraisal-section-number">5</span><h3>HR Final Review</h3></div></div>
            ${String(appraisal.status || '').toLowerCase() === 'completed' ? `
                <div class="appraisal-final-grid">
                    <div><strong>HR comments</strong><p>${appraisal.hr_comments || '—'}</p></div>
                    <div><strong>Final rating</strong><p>${window.HRAppraisalScoring.aggregateRows(appraisal) === null ? 'N/A' : window.HRAppraisalScoring.aggregateRows(appraisal) + '/100'}</p></div>
                </div>
            ` : `<div class="appraisal-empty-state"><strong>Pending final review</strong><span>HR completes this section after the supervisor assessment.</span></div>`}
        </section>
    `;
}

function buildPerspectiveSections(roleName, parameters, sections) {
    const groups = [];
    (Array.isArray(sections) ? sections : []).forEach(item => {
        const name = String(item?.name || '').trim();
        if (name && !groups.some(group => group.name === name)) {
            groups.push({ name, description: item?.description || '', metrics: [] });
        }
    });
    appraisalZohoMetrics(roleName, parameters).forEach(metric => {
        const name = metric.category || 'General Performance';
        let section = groups.find(item => item.name === name);
        if (!section) { section = { name, description: metric.perspective_description || '', metrics: [] }; groups.push(section); }
        if (!section.description && metric.perspective_description) section.description = metric.perspective_description;
        section.metrics.push(metric);
    });
    return groups.filter(group => group.metrics.length > 0);
}

function showPerspectivePane(root, key) {
    root.querySelectorAll('[data-persp-tab]').forEach(tab => tab.classList.toggle('active', tab.dataset.perspTab === String(key)));
    root.querySelectorAll('[data-persp-pane]').forEach(pane => pane.classList.toggle('active', pane.dataset.perspPane === String(key)));
}

function focusFirstUnrated(root) {
    const missing = Array.from(root.querySelectorAll('.rating-input, .kpi-rating-input')).find(select => !select.value);
    if (!missing) return;
    const pane = missing.closest('[data-persp-pane]');
    if (pane) showPerspectivePane(root, pane.dataset.perspPane);
    missing.closest('.appraisal-metric-card')?.classList.add('appr-missing');
    missing.focus();
}

function bindPerspectiveNav(root) {
    const update = () => {
        root.querySelectorAll('[data-persp-tab]').forEach(tab => {
            const pane = root.querySelector(`[data-persp-pane="${tab.dataset.perspTab}"]`);
            const selects = pane ? Array.from(pane.querySelectorAll('.rating-input, .kpi-rating-input')) : [];
            const done = selects.filter(select => select.value).length;
            const counter = tab.querySelector('.persp-done');
            if (counter) counter.textContent = String(done);
            tab.classList.toggle('complete', selects.length > 0 && done === selects.length);
        });
    };
    root.querySelectorAll('[data-persp-tab]').forEach(tab => tab.addEventListener('click', () => showPerspectivePane(root, tab.dataset.perspTab)));
    root.addEventListener('change', update);
    update();
}

const APPRAISAL_MODAL_DRAFT_KEY = 'hrms.staff-appraisal-modal.v1';

function readAppraisalModalDraft() {
    try { return JSON.parse(sessionStorage.getItem(APPRAISAL_MODAL_DRAFT_KEY) || 'null'); }
    catch { return null; }
}

function clearAppraisalModalDraft() {
    try { sessionStorage.removeItem(APPRAISAL_MODAL_DRAFT_KEY); } catch { /* Storage may be unavailable. */ }
}

function saveAppraisalModalDraft(appraisalId, modal) {
    const form = modal?.querySelector('#selfAppraisalForm');
    if (!form || !appraisalId) return;
    const values = {};
    form.querySelectorAll('select, textarea').forEach((field, index) => {
        const key = field.id || `${field.className}|${field.dataset.parameter || field.dataset.kpiId || index}`;
        values[key] = field.value;
    });
    const active = form.querySelector('[data-persp-tab].active')?.dataset.perspTab || '0';
    try {
        sessionStorage.setItem(APPRAISAL_MODAL_DRAFT_KEY, JSON.stringify({
            appraisalId: String(appraisalId), values, active,
            scrollTop: modal.querySelector('.modal-body')?.scrollTop || 0
        }));
    } catch { /* Storage may be unavailable. */ }
}

function restoreAppraisalModalDraft(appraisalId, modal) {
    const draft = readAppraisalModalDraft();
    const form = modal?.querySelector('#selfAppraisalForm');
    if (!form || String(draft?.appraisalId || '') !== String(appraisalId)) return;
    form.querySelectorAll('select, textarea').forEach((field, index) => {
        const key = field.id || `${field.className}|${field.dataset.parameter || field.dataset.kpiId || index}`;
        if (Object.prototype.hasOwnProperty.call(draft.values || {}, key)) field.value = draft.values[key];
    });
    showPerspectivePane(form, draft.active || '0');
    form.querySelectorAll('[data-persp-tab]').forEach(tab => tab.classList.toggle('active', tab.dataset.perspTab === String(draft.active || '0')));
    requestAnimationFrame(() => { modal.querySelector('.modal-body').scrollTop = Number(draft.scrollTop) || 0; });
    form.dispatchEvent(new Event('change', { bubbles: true }));
}

function renderEmptyPerspective() {
    return '<div class="perspective-empty"><strong>No parameters sent</strong><span>HR has not set any parameters for this perspective.</span></div>';
}

function appraisalDisplayDate(value) {
    if (!value) return '—';
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? '—' : date.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}

function renderSelfAssessmentForm(appraisal, roleName, parameters, sections, staff) {
    const metricSections = buildPerspectiveSections(roleName, parameters, sections);
    const kpiRows = Array.isArray(appraisal?.performanceSummary?.kpis) ? appraisal.performanceSummary.kpis : [];
    const appraisalDescription = appraisal?.cycle_name || appraisal?.appraisal_period || appraisal?.description || `${periodLabel(appraisal)} Appraisal`;
    const reviewStart = appraisal?.period_start || appraisal?.cycle_start || appraisal?.start_date || appraisal?.created_at;
    const reviewEnd = appraisal?.period_end || appraisal?.cycle_end || appraisal?.end_date || appraisal?.due_date || (() => {
            // Legacy quarterly cycles saved only their start date as created_at.
            const start = new Date(reviewStart);
            return Number.isNaN(start.getTime()) ? null : new Date(start.getFullYear(), Math.floor(start.getMonth() / 3) * 3 + 3, 0);
        })();
    const staffName = staff?.name || [staff?.other_names, staff?.surname].filter(Boolean).join(' ') || staff?.email || 'Staff member';
    const employmentDate = staff?.employment_date || staff?.date_of_employment || staff?.hire_date || staff?.date_joined;

    return `
        <section class="self-reference-block">
            <h3>Appraisal Details</h3>
            <div class="self-reference-table appraisal-details-table">
                <strong>Description</strong><span>${appraisalDescription}</span>
                <strong>Start Date Under Review</strong><span>${appraisalDisplayDate(reviewStart)}</span>
                <strong>End Date Under Review</strong><span>${appraisalDisplayDate(reviewEnd)}</span>
            </div>
        </section>

        <section class="self-reference-block">
            <h3>Staff Information</h3>
            <div class="self-staff-information">
                <div class="self-reference-table">
                    <strong>Staff Name</strong><span>${staffName}</span>
                    <strong>Job Title</strong><span>${roleName || 'N/A'}</span>
                </div>
                <div class="self-reference-table self-employment-table">
                    <strong>Employment Date</strong><span>${appraisalDisplayDate(employmentDate)}</span>
                </div>
            </div>
        </section>

        <form id="selfAppraisalForm" style="box-sizing:border-box;width:100%;min-width:0;padding:16px 20px 24px !important;">
            <section class="appraisal-modal-section performance-form-section performance-appraisal-section">
                <div class="self-evaluation-heading"><h3>Perspective Evaluation</h3>${statusBadge(appraisal.status)}</div>
                
                <div class="persp-layout"><nav class="persp-nav" aria-label="Perspectives">${metricSections.map((section, index) => `<button type="button" class="persp-nav-item${index === 0 ? ' active' : ''}" data-persp-tab="${index}"><span>${section.name}</span><small>${section.metrics.length ? `<b class="persp-done">0</b>/${section.metrics.length} rated` : 'No parameters'}</small></button>`).join('')}${kpiRows.length ? `<button type="button" class="persp-nav-item${metricSections.length ? '' : ' active'}" data-persp-tab="kpi"><span>KPIs</span><small>${kpiRows.length ? `<b class="persp-done">0</b>/${kpiRows.length} rated` : 'No KPIs'}</small></button>` : ''}</nav><div class="persp-panes">
                ${metricSections.map((section, index) => `<div class="performance-perspective persp-pane${index === 0 ? ' active' : ''}" data-persp-pane="${index}"><div class="performance-perspective-head"><div><small>Perspective</small><h4>${section.name}</h4>${section.description ? `<p>${section.description}</p>` : ''}</div><span>${section.metrics.length} parameter${section.metrics.length === 1 ? '' : 's'}</span></div>${section.metrics.length ? '' : renderEmptyPerspective()}<div class="appraisal-metric-grid">
                ${section.metrics.map((metric, parameterIndex) => `
                    <div class="appraisal-metric-card assessment-parameter-row">
                        <div class="assessment-description-rating">
                            <div style="flex:1;">
                                <span class="assessment-field-label">Description</span><div class="numbered-parameter-description"><span class="parameter-number-badge" aria-label="Parameter ${parameterIndex + 1}">${parameterIndex + 1}</span><label class="assessment-description">${metric.name}</label></div>
                                <small class="muted">${metric.category} • Weight ${metric.weight}%</small>
                            </div>
                            <div class="assessment-rating"><span class="assessment-field-label">Rating</span>
                                <select class="form-control rating-input" data-parameter="${metric.name}" data-weight="${metric.weight}">
                                    <option value="">Select</option>
                                    ${appraisalRatingOptionsHtml(metric.weight)}
                                </select>
                            </div>
                        </div>
                        <div class="form-group assessment-row-comment inline-assessment-comment"><span class="assessment-field-label">Comment</span>
                            <textarea class="form-control comment-input" data-parameter="${metric.name}" rows="5" style="height:120px !important; min-height:120px !important;" placeholder="Comments (optional)"></textarea>
                        </div>
                    </div>
                `).join('')}
                </div></div>`).join('')}

                ${kpiRows.length ? `<section class="performance-form-section performance-kpi-section persp-pane${metricSections.length ? '' : ' active'}" data-persp-pane="kpi">
                    <div class="performance-form-section-head"><span class="performance-section-number">02</span><div><small>Delivery measures</small><h3>KPI Parameters</h3><p>Rate your assigned KPIs for this appraisal period.</p></div></div>
                    ${kpiRows.length ? `<div class="appraisal-metric-grid">${kpiRows.map(row => {
                        const name = row.parameter_name || row.kpi_name || row.name || 'Untitled KPI';
                        const weight = Number(row.weight || 0);
                        return `<div class="appraisal-metric-card">
                            <div style="display:flex; justify-content:space-between; gap:15px; align-items:flex-start;">
                                <div style="flex:1;">
                                    <label style="display:block; font-weight:600; color:#2c3e50;">${name}</label>
                                    <small class="muted">KPI • Weight ${weight}%</small>
                                </div>
                                <div style="width:140px;">
                                    <select class="form-control kpi-rating-input" data-kpi-id="${row.id || ''}" data-parameter="${name}" data-weight="${weight}">
                                        <option value="">Select</option>
                                        ${appraisalRatingOptionsHtml(weight)}
                                    </select>
                                </div>
                            </div>
                            <div class="form-group" style="margin-top:12px;">
                                <textarea class="form-control kpi-comment-input" data-kpi-id="${row.id || ''}" rows="5" style="height:120px !important; min-height:120px !important;" placeholder="KPI comments (optional)"></textarea>
                            </div>
                        </div>`;
                    }).join('')}</div>` : '<div class="performance-kpi-empty">No KPI parameters are assigned for this appraisal period.</div>'}
                </section>` : ''}

                </div></div>
                ${window.HRAppraisalSummary.submissionNotice(appraisal)}
                ${window.HRAppraisalSummary.feedbackForm('self', appraisal.self_feedback)}
                <div class="form-group appraisal-overall-comments">
                    <label>Overall Comments</label>
                    <textarea id="selfComments" class="form-control" rows="3" placeholder="Optional"></textarea>
                </div>

                <div class="self-assessment-actions"><p>Your completed assessment will be sent to your supervisor for review.</p><button type="submit" class="btn btn-primary" id="submitSelfBtn">Submit Self Assessment</button></div>
            </section>
        </form>

    `;
}

function escapeAppraisalText(value) {
    return String(value ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]);
}

function renderStaffFinalForm(appraisal) {
    return `
        <form id="staffFinalForm" class="self-reference-block">
            <h3>Final Comments</h3>
            <p class="muted">Your supervisor has submitted their review. Add your final comments and submit to send the appraisal to HR.</p>
            <div class="form-group">
                <label for="staffFinalComments">Final comments</label>
                <textarea id="staffFinalComments" class="form-control" rows="4" placeholder="Optional">${escapeAppraisalText(appraisal?.staff_final_comments || '')}</textarea>
            </div>
            <div class="self-assessment-actions"><p>This will be sent to HR for final approval.</p><button type="submit" class="btn btn-primary" id="submitStaffFinalBtn">Submit Final Comments</button></div>
        </form>
    `;
}

function renderSupervisorReturnNote(appraisal) {
    return `<div class="appraisal-empty-state"><strong>Returned by your supervisor</strong><span>${escapeAppraisalText(appraisal?.return_comments || 'Please revise your self assessment and resubmit.')}</span></div>`;
}

function renderAppraisalShell(summary) {
    return `
        <div class="card" style="box-shadow:none; border:1px solid #d1fae5; background:#ecfdf5; margin-bottom:12px;">
            <p style="margin:0; color:#065f46; font-weight:700;">${StaffPerformanceSummary.modelText(summary)}</p>
        </div>

        <div class="section-header">
            <h2>My Appraisals</h2>
        </div>

        <div class="appraisal-tabs">
            <button class="tab-btn active" data-tab="pending">Pending <span class="tab-count" id="pendingTabCount">0</span></button>
            <button class="tab-btn" data-tab="history">Review history <span class="tab-count" id="historyTabCount">0</span></button>
        </div>

        <div class="appraisal-tab-panel" id="tabPanelPending">
            <div class="table-container">
                <table class="data-table">
                    <thead><tr><th>Period</th><th>Status</th><th>Action</th></tr></thead>
                    <tbody id="pendingAppraisalRows"><tr><td colspan="3" class="loading-message">Loading...</td></tr></tbody>
                </table>
            </div>
        </div>

        <div class="appraisal-tab-panel hidden" id="tabPanelHistory">
            <div class="table-container">
                <table class="data-table">
                    <thead><tr><th>Period</th><th>Status</th><th>Supervisor score</th><th>Action</th></tr></thead>
                    <tbody id="historyAppraisalRows"><tr><td colspan="4" class="loading-message">Loading...</td></tr></tbody>
                </table>
            </div>
        </div>

    `;
}

function renderTrainingSubmitForm(training) {
    return `
        <form id="trainingCompletionForm">
            <div class="form-group">
                <label>Training</label>
                <div class="form-text">${EmployeeDevelopment.escapeHtml(training.training_title || '')}</div>
            </div>
            <div class="form-group">
                <label>Completion Report</label>
                <textarea id="trainingReport" class="form-control" rows="6" required placeholder="Summarize what you learned and how it applies to your role.">${EmployeeDevelopment.escapeHtml(training.completion_report || '')}</textarea>
            </div>
            <div class="form-row">
                <div class="form-group">
                    <label>Assessment Score (%)</label>
                    <input id="trainingAssessmentScore" class="form-control" type="number" min="0" max="100" value="${EmployeeDevelopment.escapeHtml(training.assessment_score ?? '')}" required>
                </div>
                <div class="form-group">
                    <label>Certificate URL</label>
                    <input id="trainingCertificateUrl" class="form-control" type="url" value="${EmployeeDevelopment.escapeHtml(training.certificate_url || '')}" placeholder="https://...">
                </div>
            </div>
            <button class="btn btn-primary btn-block" type="submit">Submit Training Completion</button>
        </form>
    `;
}

async function renderDevelopmentPanel(staff) {
    const existing = document.getElementById('employeeDevelopmentCard');
    if (existing) existing.remove();
    const appraisalCard = document.getElementById('appraisalCard');
    if (!appraisalCard || !window.EmployeeDevelopment) return;

    const card = document.createElement('div');
    card.className = 'card appraisal-card';
    card.id = 'employeeDevelopmentCard';
    card.innerHTML = '<div class="loading-message">Loading employee development...</div>';
    appraisalCard.insertAdjacentElement('afterend', card);

    try {
        const rows = await EmployeeDevelopment.loadForStaff(supabaseClient, staff.id);
        card.innerHTML = EmployeeDevelopment.renderStaffPanel(rows);
        const byId = new Map(rows.map(row => [String(row.id), row]));
        card.querySelectorAll('[data-training-submit]').forEach(button => {
            button.addEventListener('click', () => {
                const training = byId.get(String(button.getAttribute('data-training-submit')));
                if (!training) return;
                const modal = document.getElementById('appraisalModal');
                const title = document.getElementById('appraisalModalTitle');
                const body = document.getElementById('appraisalModalBody');
                if (title) title.textContent = 'Training Completion';
                body.innerHTML = renderTrainingSubmitForm(training);
                modal.style.display = 'block';
                modal.classList.add('is-open');
                body.querySelector('#trainingCompletionForm')?.addEventListener('submit', async (event) => {
                    event.preventDefault();
                    try {
                        const score = Number(body.querySelector('#trainingAssessmentScore')?.value);
                        if (!Number.isFinite(score) || score < 0 || score > 100) {
                            staffShowError('Assessment score must be between 0 and 100.');
                            return;
                        }
                        const { error } = await supabaseClient.from('employee_trainings').update({
                            completion_report: body.querySelector('#trainingReport')?.value || null,
                            assessment_score: score,
                            certificate_url: body.querySelector('#trainingCertificateUrl')?.value || null,
                            status: 'submitted',
                            submitted_at: new Date().toISOString(),
                            updated_at: new Date().toISOString()
                        }).eq('id', training.id);
                        if (error) throw error;
                        staffToast('Training completion submitted for HR review.', 'success');
                        modal.style.display = 'none';
                        modal.classList.remove('is-open');
                        await renderDevelopmentPanel(staff);
                    } catch (error) {
                        console.error('Training submit error:', error);
                        staffShowError(`Error: ${error.message || error}`);
                    }
                });
            });
        });
    } catch (error) {
        console.warn('Employee development unavailable:', error);
        card.innerHTML = '<div class="loading-message">Employee development records are unavailable. Please contact HR.</div>';
    }
}

async function safeUpdateAppraisal(id, update) {
    const save = payload => supabaseClient.from('appraisals').update(payload).eq('id', id).select('id, status').single();
    let result = await save(update);
    if (result.error) {
        const message = result.error.message || '';
        const retryUpdate = { ...update };
        if (/column .*role_id/i.test(message)) delete retryUpdate.role_id;
        else if (/column .*supervisor_id/i.test(message)) delete retryUpdate.supervisor_id;
        else if (/column .*updated_at/i.test(message)) delete retryUpdate.updated_at;
        else throw result.error;
        result = await save(retryUpdate);
    }
    if (result.error) throw result.error;
    if (!result.data || (update.status && result.data.status !== update.status)) {
        throw new Error('The appraisal was not saved. Refresh the page and try again.');
    }
}

async function loadRoleInfo(staff) {
    if (!staff?.role_id) {
        const roleName = staff?.role || null;
        return { roleName, parameters: appraisalZohoParameters(roleName) };
    }

    const { data: role, error } = await supabaseClient
        .from('roles')
        .select('id, name, parameters, appraisal_sections')
        .eq('id', staff.role_id)
        .maybeSingle();

    if (error) {
        console.error('Error loading role:', error);
        const roleName = staff?.role || null;
        return { roleName, parameters: appraisalZohoParameters(roleName) };
    }

    const roleName = role?.name || staff?.role || null;
    return {
        roleName,
        parameters: normalizeRoleParameters(role?.parameters),
        sections: Array.isArray(role?.appraisal_sections) ? role.appraisal_sections : []
    };
}

async function loadAllAppraisals(staff) {
    const { data, error } = await supabaseClient
        .from('appraisals')
        .select('*')
        .eq('staff_id', staff.id)
        .order('created_at', { ascending: false });

    if (error) throw error;
    return StaffPerformanceSummary.attach(supabaseClient, staff, data || []);
}

document.addEventListener('DOMContentLoaded', async () => {
    try {
        const staff = await staffBootstrap();
        if (!staff) return;

        const appraisalCard = document.getElementById('appraisalCard');
        const roleInfo = await loadRoleInfo(staff);
        await renderDevelopmentPanel(staff);

        const renderState = async (preferredId = null) => {
            const appraisals = await loadAllAppraisals(staff);
            if (!appraisals.length) {
                appraisalCard.innerHTML = `
                    <div class="section-header"><h2>No Appraisal Found</h2></div>
                    <p class="muted">HR has not started an appraisal cycle for you yet.</p>
                `;
                return;
            }

            const pendingAppraisals = appraisals.filter(appraisal => isPendingStatus(appraisal.status));
            const historyAppraisals = appraisals.filter(appraisal => !isPendingStatus(appraisal.status));

            appraisalCard.innerHTML = renderAppraisalShell(appraisals[0]?.performanceSummary);
            document.getElementById('pendingTabCount').textContent = String(pendingAppraisals.length);
            document.getElementById('historyTabCount').textContent = String(historyAppraisals.length);

            const pendingRowsEl = document.getElementById('pendingAppraisalRows');
            const historyRowsEl = document.getElementById('historyAppraisalRows');

            pendingRowsEl.innerHTML = pendingAppraisals.length
                ? pendingAppraisals.map(appraisal => `
                    <tr>
                        <td><strong>${periodLabel(appraisal)}</strong></td>
                        <td>${statusBadge(appraisal.status)}</td>
                        <td><button class="btn btn-secondary btn-sm" data-view-id="${appraisal.id}">View</button></td>
                    </tr>
                `).join('')
                : '<tr><td colspan="3" class="loading-message">No pending appraisals.</td></tr>';

            historyRowsEl.innerHTML = historyAppraisals.length
                ? historyAppraisals.map(appraisal => `
                    <tr>
                        <td><strong>${periodLabel(appraisal)}</strong></td>
                        <td>${statusBadge(appraisal.status)}</td>
                        <td>${staffReviewScore(appraisal.supervisor_rating)}</td>
                        <td><button class="btn btn-secondary btn-sm" data-view-id="${appraisal.id}">View</button></td>
                    </tr>
                `).join('')
                : '<tr><td colspan="4" class="loading-message">No reviewed appraisals yet.</td></tr>';

            const byId = new Map(appraisals.map(appraisal => [String(appraisal.id), appraisal]));

            const bindViewButtons = (root) => {
                root.querySelectorAll('[data-view-id]').forEach(button => {
                    button.addEventListener('click', () => {
                        const appraisal = byId.get(String(button.getAttribute('data-view-id')));
                        if (!appraisal) return;
                        const reviewRole = appraisal.role_snapshot ? { roleName:appraisal.role_snapshot.name, parameters:normalizeRoleParameters(appraisal.role_snapshot.parameters), sections:appraisal.role_snapshot.appraisal_sections || [] } : roleInfo;

                        const status = String(appraisal.status || 'draft').trim().toLowerCase();
                        const hasSelf = [appraisal.self_rating, appraisal.kpi_self_rating].some(rows => Array.isArray(rows) && rows.length > 0);
                        const canResubmitSelf = status === 'returned';
                        const canSubmitSelf = canResubmitSelf || ((status === 'draft' || status === 'pending') && !hasSelf && !appraisal.submitted_at);
                        const canSubmitFinal = status === 'pending_staff_final';
                        const modal = document.getElementById('appraisalModal');
                        const modalTitle = document.getElementById('appraisalModalTitle');
                        const modalBody = document.getElementById('appraisalModalBody');
                        if (!modal || !modalBody) return;

                        if (modalTitle) modalTitle.textContent = canSubmitSelf ? 'Self Assessment' : (canSubmitFinal ? 'Final Comments' : 'Appraisal Details');
                        const selfSection = canSubmitSelf
                            ? `${canResubmitSelf ? renderSupervisorReturnNote(appraisal) : ''}${renderSelfAssessmentForm(appraisal, reviewRole.roleName, reviewRole.parameters, reviewRole.sections, staff)}`
                            : `${renderAppraisalReadOnly(appraisal, reviewRole.roleName, reviewRole.parameters, reviewRole.sections)}${canSubmitFinal ? renderStaffFinalForm(appraisal) : ''}`;
                        modalBody.innerHTML = `<div class="appraisal-modal-panel">${selfSection}</div>`;
                        modal.style.display = 'block';
                        modal.classList.add('is-open');
                        modal.dataset.appraisalId = String(appraisal.id);

                        const finalForm = modalBody.querySelector('#staffFinalForm');
                        if (finalForm) {
                            finalForm.addEventListener('submit', async (event) => {
                                event.preventDefault();
                                const finalButton = modalBody.querySelector('#submitStaffFinalBtn');
                                finalButton.disabled = true;
                                finalButton.textContent = 'Submitting...';
                                uiPageSpinner?.show('Submitting final comments...');
                                try {
                                    const update = {
                                        staff_final_comments: modalBody.querySelector('#staffFinalComments').value || null,
                                        status: 'supervisor_completed',
                                        updated_at: new Date().toISOString()
                                    };
                                    await safeUpdateAppraisal(appraisal.id, update);
                                    Object.assign(appraisal, update);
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
                                    staffToast('Final comments submitted. Sent to HR for final approval.', 'success');
                                    clearAppraisalModalDraft();
                                    modal.style.display = 'none';
                                    modal.classList.remove('is-open');
                                    await renderState(appraisal.id);
                                } catch (err) {
                                    console.error('Staff final comments submit error:', err);
                                    staffShowError(`Error: ${err.message || err}`);
                                } finally {
                                    uiPageSpinner?.hide();
                                    finalButton.disabled = false;
                                    finalButton.textContent = 'Submit Final Comments';
                                }
                            });
                        }

                        const form = modalBody.querySelector('#selfAppraisalForm');
                        if (!form) return;
                        if (canResubmitSelf) {
                            const savedSelf = Array.isArray(appraisal.self_rating) ? appraisal.self_rating : [];
                            const savedKpi = Array.isArray(appraisal.kpi_self_rating) ? appraisal.kpi_self_rating : [];
                            form.querySelectorAll('.rating-input').forEach(select => {
                                const saved = savedSelf.find(row => String(row.parameter || '').toLowerCase() === String(select.dataset.parameter || '').toLowerCase());
                                if (saved) select.value = appraisalLabelFromRow(saved) || '';
                            });
                            form.querySelectorAll('.comment-input').forEach(field => {
                                const saved = savedSelf.find(row => String(row.parameter || '').toLowerCase() === String(field.dataset.parameter || '').toLowerCase());
                                if (saved) field.value = saved.comments || '';
                            });
                            form.querySelectorAll('.kpi-rating-input').forEach(select => {
                                const saved = savedKpi.find(row => String(row.kpi_id || row.parameter) === String(select.dataset.kpiId || select.dataset.parameter));
                                if (saved) select.value = appraisalLabelFromRow(saved) || '';
                            });
                            form.querySelectorAll('.kpi-comment-input').forEach(field => {
                                const saved = savedKpi.find(row => String(row.kpi_id || row.parameter) === String(field.dataset.kpiId));
                                if (saved) field.value = saved.comments || '';
                            });
                            const overall = form.querySelector('#selfComments');
                            if (overall) overall.value = appraisal.self_comments || '';
                        }
                        bindPerspectiveNav(form);
                        restoreAppraisalModalDraft(appraisal.id, modal);
                        form.addEventListener('input', () => saveAppraisalModalDraft(appraisal.id, modal));
                        form.addEventListener('change', () => saveAppraisalModalDraft(appraisal.id, modal));

                        form.addEventListener('submit', async (event) => {
                            event.preventDefault();

                            const submitButton = modalBody.querySelector('#submitSelfBtn');
                            submitButton.disabled = true;
                            submitButton.textContent = 'Submitting...';
                            uiPageSpinner?.show('Submitting appraisal...');

                            try {
                                const ratingInputs = Array.from(modalBody.querySelectorAll('.rating-input'));
                                const commentInputs = Array.from(modalBody.querySelectorAll('.comment-input'));

                                const ratings = ratingInputs.map(input => {
                                    const parameter = input.dataset.parameter;
                                    const weight = Number(input.dataset.weight || 0);
                                    const ratingLabel = input.value;
                                    const score = appraisalScoreFromLabel(ratingLabel);
                                    const commentField = commentInputs.find(commentInput => commentInput.dataset.parameter === parameter);
                                    return {
                                        parameter,
                                        weight,
                                        rating: score,
                                        rating_label: ratingLabel,
                                        comments: commentField ? commentField.value : ''
                                    };
                                });

                                if (ratings.some(item => !item.rating_label || !Number.isFinite(item.rating))) {
                                    focusFirstUnrated(modalBody);
                                    staffShowError('Please select a rating for every parameter.');
                                    return;
                                }

                                const kpiRatings = Array.from(modalBody.querySelectorAll('.kpi-rating-input')).map(input => {
                                    const ratingLabel = input.value;
                                    const comment = modalBody.querySelector(`.kpi-comment-input[data-kpi-id="${input.dataset.kpiId}"]`);
                                    return { kpi_id: input.dataset.kpiId, parameter: input.dataset.parameter, weight: Number(input.dataset.weight || 0), rating: appraisalScoreFromLabel(ratingLabel), rating_label: ratingLabel, comments: comment?.value || '' };
                                });
                                if (kpiRatings.some(item => !item.rating_label || !Number.isFinite(item.rating))) {
                                    focusFirstUnrated(modalBody);
                                    staffShowError('Please select a rating for every KPI.');
                                    return;
                                }

                                const update = {
                                    self_rating: ratings,
                                    kpi_self_rating: kpiRatings,
                                    self_feedback: window.HRAppraisalSummary.readFeedback(modalBody, 'self'),
                                    self_comments: modalBody.querySelector('#selfComments').value || null,
                                    status: 'submitted',
                                    submitted_at: new Date().toISOString(),
                                    role_id: staff.role_id || appraisal.role_id || null,
                                    supervisor_id: staff.supervisor_id || appraisal.supervisor_id || null,
                                    updated_at: new Date().toISOString()
                                };

                                await safeUpdateAppraisal(appraisal.id, update);
                                Object.assign(appraisal, update);
                                let supervisorEmail = null;
                                if (staff.supervisor_id) {
                                    const { data: supervisorRow } = await supabaseClient
                                        .from('staff')
                                        .select('email')
                                        .eq('id', staff.supervisor_id)
                                        .maybeSingle();
                                    supervisorEmail = supervisorRow?.email || null;
                                }
                                await window.HRNotify?.send({
                                    supabaseClient,
                                    organizationId: staff.organization_id,
                                    recipientEmail: supervisorEmail,
                                    recipientRole: 'staff',
                                    templateKey: 'appraisal_submitted_to_supervisor',
                                    payload: { staff_name: staff.name || staff.email || 'A staff member' },
                                    sendEmail: true
                                });
                                staffToast('Self assessment submitted. Sent to your supervisor for review.', 'success');
                                clearAppraisalModalDraft();
                                modal.style.display = 'none';
                                modal.classList.remove('is-open');
                                await renderState(appraisal.id);
                            } catch (err) {
                                console.error('Self appraisal submit error:', err);
                                staffShowError(`Error: ${err.message || err}`);
                            } finally {
                                uiPageSpinner?.hide();
                                submitButton.disabled = false;
                                submitButton.textContent = 'Submit Self Assessment';
                            }
                        });
                    });
                });
            };

            bindViewButtons(pendingRowsEl);
            bindViewButtons(historyRowsEl);

            const savedDraft = readAppraisalModalDraft();
            if (savedDraft?.appraisalId) {
                Array.from(pendingRowsEl.querySelectorAll('[data-view-id]'))
                    .find(button => String(button.dataset.viewId) === String(savedDraft.appraisalId))?.click();
            }

            const tabButtons = Array.from(appraisalCard.querySelectorAll('.tab-btn'));
            const pendingPanel = document.getElementById('tabPanelPending');
            const historyPanel = document.getElementById('tabPanelHistory');
            tabButtons.forEach(button => {
                button.addEventListener('click', () => {
                    const tab = button.getAttribute('data-tab');
                    tabButtons.forEach(btn => btn.classList.remove('active'));
                    button.classList.add('active');
                    if (tab === 'history') {
                        pendingPanel.classList.add('hidden');
                        historyPanel.classList.remove('hidden');
                    } else {
                        historyPanel.classList.add('hidden');
                        pendingPanel.classList.remove('hidden');
                    }
                });
            });
        };

        await renderState();
        const appraisalModal = document.getElementById('appraisalModal');
        window.addEventListener('pagehide', () => saveAppraisalModalDraft(appraisalModal?.dataset.appraisalId, appraisalModal));
        appraisalModal?.querySelector('[data-close="appraisalModal"]')?.addEventListener('click', clearAppraisalModalDraft);
    } catch (error) {
        console.error('Staff appraisal init error:', error);
        staffShowError('Failed to load appraisal page.');
    }
});
