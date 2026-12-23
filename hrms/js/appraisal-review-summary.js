(function () {
    'use strict';
    function escapeHtml(value) {
        return String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
    }
    function appraisalRatingRows(value) {
        if (Array.isArray(value)) return value;
        if (typeof value === 'string') {
            try { const rows = JSON.parse(value); return Array.isArray(rows) ? rows : []; } catch {}
        }
        return [];
    }
    function appraisalScoreFromRow(row) {
        if (!row) return NaN;
        for (const value of [row.rating, row.rating_score]) {
            if (value !== null && value !== undefined && value !== '' && Number.isFinite(Number(value))) return Number(value);
        }
        const label = String(row.rating_label || row.rating || '').toLowerCase().trim();
        if (label.includes('outstanding') || label.includes('excellent')) return 5;
        if (label.includes('very good')) return 4;
        if (label.includes('good')) return 4;
        if (label.includes('average')) return 3;
        if (label.includes('fair')) return 2;
        if (label.includes('poor')) return 1;
        return NaN;
    }
    function averageScoreFromRows(rows) {
        const rated = appraisalRatingRows(rows).map(row => ({ score: appraisalScoreFromRow(row), weight: Number(row.weight) }))
            .filter(row => Number.isFinite(row.score) && row.score >= 1 && row.score <= 5);
        if (!rated.length) return null;
        const weighted = rated.every(row => Number.isFinite(row.weight) && row.weight > 0);
        const total = rated.reduce((sum, row) => sum + (weighted ? row.weight : 1), 0);
        return rated.reduce((sum, row) => sum + row.score * (weighted ? row.weight : 1), 0) / total;
    }
        function render(row) {
            const item = row.raw || {};
            const missing = row.emptyText || 'Pending';
            if (item.role_snapshot) row = { ...row, role: item.role_snapshot };
            const parseList = value => {
                if (Array.isArray(value)) return value;
                if (typeof value !== 'string') return [];
                try { return parseList(JSON.parse(value)); }
                catch { return value.split(',').map(name => ({ name: name.trim() })).filter(entry => entry.name); }
            };
            const selfRows = appraisalRatingRows(item.self_rating);
            const supervisorRows = appraisalRatingRows(item.supervisor_rating);
            const groups = new Map();
            const addParameter = (perspective, description, name, weight) => {
                const groupName = String(perspective || 'General Performance').trim();
                if (!groups.has(groupName)) groups.set(groupName, { description: description || '', parameters: new Map() });
                const group = groups.get(groupName);
                if (!group.description && description) group.description = description;
                const key = String(name || '').trim().toLowerCase();
                if (key && !group.parameters.has(key)) group.parameters.set(key, { name: String(name).trim(), weight });
            };
            parseList(row.role?.appraisal_sections).forEach(section => {
                const name = typeof section === 'string' ? section : section?.name;
                if (name && !groups.has(name)) groups.set(name, { description: section?.description || '', parameters: new Map() });
            });
            parseList(row.role?.parameters).forEach(parameter => {
                const entry = typeof parameter === 'string' ? { name: parameter } : parameter;
                addParameter(entry.perspective_name || entry.section_name || entry.category,
                    entry.perspective_description, entry.name || entry.parameter, entry.weight);
            });
            const ratingName = entry => String(entry?.parameter || entry?.item || entry?.question || entry?.name || '').trim();
            const known = new Set(Array.from(groups.values()).flatMap(group => Array.from(group.parameters.keys())));
            [...selfRows, ...supervisorRows].forEach(entry => {
                const name = ratingName(entry);
                if (name && !known.has(name.toLowerCase())) {
                    addParameter(entry.perspective_name || entry.section_name || entry.category || 'Other Parameters', '', name, entry.weight);
                    known.add(name.toLowerCase());
                }
            });
            const byName = entries => new Map(entries.filter(entry => ratingName(entry)).map(entry => [ratingName(entry).toLowerCase(), entry]));
            const selfByName = byName(selfRows);
            const supervisorByName = byName(supervisorRows);
            const points = (entry, weight) => {
                const score = appraisalScoreFromRow(entry);
                return Number.isFinite(score) && score >= 1 && score <= 5 && Number.isFinite(weight) && weight > 0
                    ? score / 5 * weight : null;
            };
            const formatPoints = value => Number(value.toFixed(2));
            const rating = (entry, weight) => {
                if (!entry) return missing;
                const score = appraisalScoreFromRow(entry);
                const label = Number.isFinite(score) ? ['Poor', 'Fair', 'Average', 'Good', 'Outstanding'][score - 1] : '';
                const earned = points(entry, weight);
                const ratingLabel = escapeHtml(label ? `${label}${Number.isFinite(score) ? ` - ${score.toFixed(1)}` : ''}` : 'N/A');
                return `${ratingLabel}${earned === null ? '' : `<small class="approval-rating-points">${formatPoints(earned)}/${weight}</small>`}`;
            };
            const aggregate = (self, supervisor, weight) => {
                const selfPoints = points(self, weight);
                const supervisorPoints = points(supervisor, weight);
                return selfPoints !== null && supervisorPoints !== null
                    ? `${formatPoints((selfPoints + supervisorPoints) / 2)}/${weight}` : missing;
            };
            const score100 = entries => {
                const average = averageScoreFromRows(entries);
                return average === null ? missing : `${Number((average / 5 * 100).toFixed(2))}/100`;
            };
            const selfAverage = averageScoreFromRows(selfRows);
            const supervisorAverage = averageScoreFromRows(supervisorRows);
            const totalAggregate = selfAverage === null || supervisorAverage === null
                ? missing : `${Number((((selfAverage + supervisorAverage) / 2) * 20).toFixed(2))}/100`;
            const sections = Array.from(groups).filter(([, group]) => group.parameters.size > 0).map(([name, group]) => `
                <tr class="approval-perspective-row"><th colspan="7">${escapeHtml(name)} <span>${group.parameters.size} parameter${group.parameters.size === 1 ? '' : 's'}</span></th></tr>
                ${group.parameters.size ? Array.from(group.parameters, ([key, parameter]) => {
                    const self = selfByName.get(key);
                    const supervisor = supervisorByName.get(key);
                    const weight = Number(parameter.weight ?? self?.weight ?? supervisor?.weight);
                    return `<tr><td data-label="Parameter"><strong>${escapeHtml(parameter.name)}</strong></td><td data-label="Weight">${Number.isFinite(weight) && weight > 0 ? `${weight}%` : '-'}</td><td data-label="Self assessment">${rating(self, weight)}</td><td data-label="Self comment">${escapeHtml(self?.comments || self?.comment || '-')}</td><td data-label="Supervisor assessment">${rating(supervisor, weight)}</td><td data-label="Supervisor comment">${escapeHtml(supervisor?.comments || supervisor?.comment || (row.emptyText || '-'))}</td><td data-label="Aggregate"><strong>${aggregate(self, supervisor, weight)}</strong></td></tr>`;
                }).join('') : '<tr><td colspan="7">No parameters configured.</td></tr>'}`
            ).join('');
            return `<div class="approval-appraisal-review hr-appraisal-summary">
                ${row.title ? `<h4 class="approval-breakdown-heading">${escapeHtml(row.title)}</h4>` : ''}
                <div class="approval-summary-line"><strong>Self: ${score100(selfRows)}</strong><strong>Supervisor: ${score100(supervisorRows)}</strong><strong>Aggregate: ${totalAggregate}</strong></div>
                <div class="approval-perspective-scroll" ${sections ? '' : 'hidden'}><table class="approval-perspective-table"><thead><tr><th>Parameter</th><th>Weight</th><th>Self (50%)</th><th>Self comment</th><th>Supervisor (50%)</th><th>Supervisor comment</th><th>Aggregate</th></tr></thead><tbody>${sections}</tbody></table></div>
                ${feedbackDetails(item)}
                <div class="approval-summary-comments"><p><strong>Staff comment:</strong> ${escapeHtml(item.self_comments || 'None')}</p><p><strong>Supervisor comment:</strong> ${escapeHtml(item.supervisor_comments || item.comments || (row.emptyText || 'None'))}</p></div>
            </div>`;
        }

    function renderRecord(appraisal, role) {
        let html = submissionNotice(appraisal) + render({ raw:appraisal, role, title:'Parameter breakdown', emptyText:'N/A' });
        const self = appraisalRatingRows(appraisal.kpi_self_rating);
        const supervisor = appraisalRatingRows(appraisal.kpi_supervisor_rating);
        if (self.length || supervisor.length) {
            const names = new Map();
            [...self, ...supervisor].forEach(row => {
                const name = row.parameter || row.name || row.kpi_name;
                if (name && !names.has(name)) names.set(name, {name,weight:row.weight,category:'KPIs'});
            });
            html += render({ raw:{ self_rating:self, supervisor_rating:supervisor }, role:{parameters:[...names.values()]}, title:'KPI breakdown', emptyText:'N/A' });
        }
        return html;
    }
    const feedbackFields = [
        ['strengths', 'Areas of Strengths'],
        ['recommendation', 'Recommendation'],
        ['achievements', 'Exceptional Achievements'],
        ['improvement', 'Areas of Weakness/Job Improvement']
    ];
    function feedbackForm(side, values = {}) {
        return `<section class="appraisal-feedback-form" data-feedback-side="${side}" style="display:grid;gap:14px;margin:18px 0;">
            <h3>${side === 'self' ? 'Self-Appraisal' : 'Supervisor'} Feedback</h3>
            <div class="appraisal-feedback-grid">${feedbackFields.map(([key, label]) => `<div class="form-group"><label for="${side}Feedback_${key}">${label}</label><textarea id="${side}Feedback_${key}" data-feedback-field="${key}" class="form-control" rows="6" maxlength="5000" placeholder="Optional">${escapeHtml(values?.[key] || '')}</textarea></div>`).join('')}</div>
        </section>`;
    }
    function readFeedback(root, side) {
        const section = root.querySelector(`[data-feedback-side="${side}"]`);
        return Object.fromEntries(feedbackFields.map(([key]) => [key, section?.querySelector(`[data-feedback-field="${key}"]`)?.value.trim() || '']));
    }
    function feedbackDetails(appraisal, onlySide) {
        return ['self', 'supervisor'].filter(side => !onlySide || onlySide === side).map(side => {
            const values = appraisal[`${side}_feedback`];
            if (!values || !feedbackFields.some(([key]) => values[key])) return '';
            return `<section class="appraisal-feedback-details" style="margin:18px 0;"><h3>${side === 'self' ? 'Self-Appraisal' : 'Supervisor'} Feedback</h3>${feedbackFields.map(([key, label]) => `<div style="margin:12px 0;"><strong>${label}</strong><p style="white-space:pre-wrap;overflow-wrap:anywhere;margin:4px 0;">${escapeHtml(values[key] || 'Not provided')}</p></div>`).join('')}</section>`;
        }).join('');
    }
    function submissionNotice(appraisal) {
        if (!appraisal.submission_deadline) return '';
        const message = window.HRSubmissionWindow?.describe(appraisal) || `Appraisal submission closes on ${appraisal.submission_deadline} at 11:59 pm WAT.`;
        return `<aside class="appraisal-submission-notice" role="note" style="padding:12px 14px;margin:12px 0;border:1px solid #cfe0d5;border-radius:9px;background:#eff7f1;color:#235438;font-size:12px;line-height:1.5;">${escapeHtml(message)}</aside>`;
    }
    window.HRAppraisalSummary = { render, renderRecord, feedbackForm, readFeedback, feedbackDetails, submissionNotice };
})();
