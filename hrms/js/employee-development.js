(function () {
    'use strict';

    function escapeHtml(value) {
        return String(value ?? '')
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');
    }

    function impactFromScore(score, targetImpact) {
        const numeric = Number(score);
        const maxImpact = Math.max(0, Number(targetImpact || 0));
        if (!Number.isFinite(numeric) || numeric < 60) return 0;
        if (numeric >= 85) return maxImpact;
        if (numeric >= 70) return Math.round(maxImpact * 0.7);
        return Math.max(1, Math.round(maxImpact * 0.4));
    }

    function statusLabel(status) {
        const value = String(status || 'assigned').replace(/_/g, ' ');
        return value.charAt(0).toUpperCase() + value.slice(1);
    }

    async function loadForStaff(client, staffId) {
        const { data, error } = await client
            .from('employee_trainings')
            .select('*')
            .eq('staff_id', staffId)
            .order('created_at', { ascending: false });
        if (error) throw error;
        return data || [];
    }

    async function loadForOrganization(client, organizationId) {
        const { data, error } = await client
            .from('employee_trainings')
            .select('*, staff:staff_id(id,name,email,role)')
            .eq('organization_id', organizationId);
        if (error) throw error;
        return (data || []).sort((a, b) => String(b.created_at || '').localeCompare(String(a.created_at || '')));
    }

    function renderStaffPanel(rows) {
        const body = rows.length ? rows.map(row => `
            <tr>
                <td><strong>${escapeHtml(row.training_title)}</strong><small>${escapeHtml(row.training_category || '')}</small></td>
                <td><span class="status ${row.status === 'approved' ? 'active' : 'pending'}">${statusLabel(row.status)}</span></td>
                <td>${row.training_material_url ? `<a href="${escapeHtml(row.training_material_url)}" target="_blank" rel="noopener">Open slide</a>` : '-'}</td>
                <td>${escapeHtml(row.assessment_score ?? '-')}</td>
                <td>${escapeHtml(row.applied_performance_points ?? 0)}/100</td>
                <td><button class="btn btn-secondary btn-sm" data-training-submit="${escapeHtml(row.id)}">Report</button></td>
            </tr>
        `).join('') : '<tr><td colspan="6" class="loading-message">No training assigned yet.</td></tr>';

        return `
            <div class="section-header"><h2>Employee Development</h2></div>
            <div class="table-container">
                <table class="data-table">
                    <thead><tr><th>Training</th><th>Status</th><th>Material</th><th>Assessment</th><th>Performance Gain</th><th>Action</th></tr></thead>
                    <tbody>${body}</tbody>
                </table>
            </div>
        `;
    }

    function renderHrPanel(rows) {
        const body = rows.length ? rows.map(row => `
            <tr>
                <td><strong>${escapeHtml(row.staff?.name || row.staff?.email || 'Staff')}</strong><small>${escapeHtml(row.staff?.role || '')}</small></td>
                <td><strong>${escapeHtml(row.training_title)}</strong><small>${escapeHtml(row.training_category || '')}</small></td>
                <td><span class="status ${row.status === 'approved' ? 'approved' : 'pending'}">${statusLabel(row.status)}</span></td>
                <td>${row.training_material_url ? `<a href="${escapeHtml(row.training_material_url)}" target="_blank" rel="noopener">Open slide</a>` : '-'}</td>
                <td>${row.internal_training === null || row.internal_training === undefined ? '-' : (row.internal_training ? 'Internal' : 'External')}</td>
                <td>${escapeHtml(row.assessment_score ?? '-')}</td>
                <td>${escapeHtml(row.applied_performance_points ?? 0)}/100</td>
                <td style="white-space:nowrap;">
                    <button class="action-btn" data-training-view="${escapeHtml(row.id)}">View</button>
                    ${row.status === 'submitted' ? `<button class="action-btn success" data-training-approve="${escapeHtml(row.id)}">Approve</button>` : ''}
                </td>
            </tr>
        `).join('') : '<tr><td colspan="8" class="loading-message">No employee development records yet.</td></tr>';

        return `
            <div class="section-header">
                <h2>Employee Development</h2>
                <button class="btn btn-primary" id="assignTrainingBtn" type="button">Assign Training</button>
            </div>
            <div class="table-container">
                <table class="data-table">
                    <thead><tr><th>Employee</th><th>Training</th><th>Status</th><th>Material</th><th>Type</th><th>Assessment</th><th>Performance Gain</th><th>Action</th></tr></thead>
                    <tbody>${body}</tbody>
                </table>
            </div>
        `;
    }

    window.EmployeeDevelopment = {
        escapeHtml,
        impactFromScore,
        loadForStaff,
        loadForOrganization,
        renderStaffPanel,
        renderHrPanel
    };
})();
