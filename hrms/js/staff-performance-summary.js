// Read-only Staff summaries use the same component scoring rules as HR appraisal.
(function () {
    'use strict';
    const defaults = { deposit: 20, kpi: 35, self: 15, supervisor: 20, training: 10 };
    const labels = { deposit: 'Deposit Mobilization', kpi: 'KPI', self: 'Self Assessment', supervisor: 'Supervisor Assessment', training: 'Employee Development' };

    function escapeHtml(value) {
        return String(value ?? '').replace(/[&<>"']/g, character => ({
            '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
        }[character]));
    }

    function appraisalScoreFromLabel(label) {
        const value = String(label || '').toLowerCase().trim();
        if (!value) return NaN;
        if (value.includes('outstanding') || value.includes('excellent')) return 5;
        if (value.includes('very good')) return 4;
        if (value.includes('good')) return 4;
        if (value.includes('average')) return 3;
        if (value.includes('fair')) return 2;
        if (value.includes('poor')) return 1;
        const numeric = Number(value);
        return Number.isFinite(numeric) ? numeric : NaN;
    }

    function appraisalScoreFromRow(row) {
        if (!row) return NaN;
        const direct = Number(row.rating);
        if (Number.isFinite(direct)) return direct;
        const score = Number(row.rating_score);
        if (Number.isFinite(score)) return score;
        if (row.rating_label) return appraisalScoreFromLabel(row.rating_label);
        if (typeof row.rating === 'string') return appraisalScoreFromLabel(row.rating);
        return NaN;
    }

    function averageScoreFromRows(rows) {
        const items = (Array.isArray(rows) ? rows : []).map(row => ({
            score: appraisalScoreFromRow(row),
            weight: Number(row.weight)
        })).filter(item => Number.isFinite(item.score) && item.score > 0);
        if (!items.length) return null;
        // Older appraisals without weights retain their original equal-weight average.
        const hasWeights = items.every(item => Number.isFinite(item.weight) && item.weight > 0);
        const totalWeight = hasWeights ? items.reduce((sum, item) => sum + item.weight, 0) : items.length;
        return items.reduce((sum, item) => sum + item.score * (hasWeights ? item.weight : 1), 0) / totalWeight;
    }

    function calculateKpiScore(kpi) {
        return window.HRHubKpi.calculateAchievement(kpi);
    }

    function calculateWeightedKpiScore(kpis) {
        const rows = Array.isArray(kpis) ? kpis : [];
        if (!rows.length) return null;

        const totals = rows.reduce((acc, kpi) => {
            const score = calculateKpiScore(kpi);
            const weight = Number(kpi?.weight ?? kpi?.default_weight ?? 0);
            if (Number.isFinite(weight) && weight > 0) {
                acc.weighted += score * weight;
                acc.weight += weight;
            } else {
                acc.unweighted += score;
                acc.count += 1;
            }
            return acc;
        }, { weighted: 0, weight: 0, unweighted: 0, count: 0 });

        if (totals.weight > 0) return Math.round(totals.weighted / totals.weight);
        if (totals.count > 0) return Math.round(totals.unweighted / totals.count);
        return null;
    }

    function isDepositKpiRow(row) {
        const measurementType = String(row?.measurement_type || '').toLowerCase();
        if (measurementType) return measurementType === 'deposits';
        const name = String(row?.parameter_name || row?.kpi_name || row?.name || '').toLowerCase();
        return /(deposit|mobiliz|mobilis|savings|liability)/.test(name);
    }

    function splitKpiRows(kpis) {
        return (Array.isArray(kpis) ? kpis : []).reduce((acc, row) => {
            if (isDepositKpiRow(row)) acc.deposit.push(row);
            else acc.regular.push(row);
            return acc;
        }, { regular: [], deposit: [] });
    }

    function calculateTrainingScore(trainings) {
        const approved = (Array.isArray(trainings) ? trainings : []).filter(row => String(row?.status || '').toLowerCase() === 'approved');
        if (!approved.length) return null;
        const total = approved.reduce((sum, row) => sum + Math.max(0, Number(row.applied_performance_points || 0)), 0);
        return Math.round(Math.min(100, total));
    }

    function calculateAppraisalScore(kpiScore, selfRating, supervisorRating, depositScore = null, perfWeights, trainingScore = null) {
            if (selfRating === null || selfRating === undefined || selfRating === '' || supervisorRating === null || supervisorRating === undefined || supervisorRating === '') return null;
            const self = Number(selfRating), supervisor = Number(supervisorRating);
            if (!Number.isFinite(self) || !Number.isFinite(supervisor) || self < 1 || self > 5 || supervisor < 1 || supervisor > 5) return null;
            const w = perfWeights || {};
            // Components without data are dropped and the remaining configured weights are rescaled to 100.
            const components = [
                [w.self, self * 20],
                [w.supervisor, supervisor * 20],
                [w.kpi, kpiScore],
                [w.deposit, depositScore],
                [w.training, trainingScore]
            ];
            let points = 0, totalWeight = 0;
            components.forEach(([weight, value]) => {
                const weightValue = Number(weight) || 0;
                if (weightValue <= 0 || !Number.isFinite(Number(value))) return;
                points += weightValue * Number(value);
                totalWeight += weightValue;
            });
            return totalWeight ? Number((points / totalWeight).toFixed(2)) : null;
    }

    function normalizeWeights(value) {
        if (!value) return { ...defaults };
        const fallback = Object.prototype.hasOwnProperty.call(value, 'training') ? defaults : { ...defaults, training: 0 };
        const weights = Object.fromEntries(Object.keys(defaults).map(key => [key, Number(value?.[key] ?? fallback[key])]));
        if (Object.values(weights).some(weight => !Number.isFinite(weight) || weight < 0) ||
            Math.abs(Object.values(weights).reduce((sum, weight) => sum + weight, 0) - 100) > 0.001) {
            throw new Error('Performance weights must total 100%.');
        }
        return weights;
    }

    function summarize(appraisal, kpis, weights, trainings = []) {
        weights = normalizeWeights(weights);
        const self = averageScoreFromRows(appraisal.self_rating);
        const supervisor = averageScoreFromRows(appraisal.supervisor_rating);
        const split = splitKpiRows(kpis);
        const deposit = calculateWeightedKpiScore(split.deposit);
        const ratedKpi = averageScoreFromRows(
            Array.isArray(appraisal.kpi_supervisor_rating) && appraisal.kpi_supervisor_rating.length
                ? appraisal.kpi_supervisor_rating
                : appraisal.kpi_self_rating
        );
        const kpi = ratedKpi === null ? calculateWeightedKpiScore(split.regular) : Number((ratedKpi * 20).toFixed(1));
        const training = calculateTrainingScore(trainings);
        const scores = { deposit, kpi, self: self === null ? null : self * 20, supervisor: supervisor === null ? null : supervisor * 20, training };
        return {
            weights,
            scores,
            total: calculateAppraisalScore(kpi, self, supervisor, deposit, weights, training),
            kpis: Array.isArray(kpis) ? kpis : []
        };
    }

    function periodFor(appraisal) {
        const date = new Date(appraisal.created_at || appraisal.submitted_at || Date.now());
        if (Number.isNaN(date.getTime())) throw new Error('Invalid appraisal period.');
        const year = date.getFullYear();
        const firstMonth = Math.floor(date.getMonth() / 3) * 3;
        const pad = value => String(value).padStart(2, '0');
        return {
            start: `${year}-${pad(firstMonth + 1)}-01`,
            end: `${year}-${pad(firstMonth + 3)}-${pad(new Date(year, firstMonth + 3, 0).getDate())}`
        };
    }

    async function loadWeights(client, organizationId) {
        if (!organizationId) throw new Error('Organization is unavailable.');
        const { data, error } = await client.from('organizations').select('performance_score_weights').eq('id', organizationId).maybeSingle();
        if (error || !data) throw error || new Error('Performance settings are unavailable.');
        return normalizeWeights(data.performance_score_weights);
    }

    async function loadKpis(client, staffId, period) {
        let { data, error } = await client.from('staff_kpi_progress').select('*').eq('staff_id', staffId)
            .gte('period_start', period.start).lte('period_end', period.end).order('parameter_name', { ascending: true });
        // Match HR's compatibility path for older KPI schemas.
        if (error && /period_start|period_end|schema cache/i.test(error.message || '')) {
            ({ data, error } = await client.from('staff_kpi_progress').select('*').eq('staff_id', staffId).order('parameter_name', { ascending: true }));
        }
        if (error) throw error;
        return data || [];
    }

    async function loadTrainings(client, staffId, period) {
        let { data, error } = await client.from('employee_trainings').select('*').eq('staff_id', staffId)
            .lte('start_date', period.end).gte('end_date', period.start);
        if (error && /employee_trainings|schema cache/i.test(error.message || '')) return [];
        if (error) throw error;
        return data || [];
    }

    async function attach(client, staff, appraisals) {
        if (!appraisals.length) return [];
        let weights;
        try {
            weights = await loadWeights(client, staff.organization_id);
        } catch (error) {
            console.warn('Staff performance settings unavailable:', error);
            return appraisals.map(row => ({ ...row, performanceSummary: null }));
        }
        const periods = new Map();
        return Promise.all(appraisals.map(async row => {
            try {
                const period = periodFor(row);
                if (!periods.has(period.start)) periods.set(period.start, loadKpis(client, staff.id, period));
                const kpis = await periods.get(period.start);
                const trainings = await loadTrainings(client, staff.id, period);
                return { ...row, performanceSummary: summarize(row, kpis, weights, trainings) };
            } catch (error) {
                console.warn('Staff performance summary unavailable:', error);
                return { ...row, performanceSummary: null };
            }
        }));
    }

    function scoreText(value) {
        return value !== null && value !== undefined && Number.isFinite(Number(value))
            ? `${Number(Number(value).toFixed(2))}/100` : 'N/A';
    }

    function modelText(summary) {
        return summary ? Object.entries(labels).map(([key, label]) => `${key === 'self' || key === 'supervisor' ? '50%' : '-'} ${label}`).join(' + ')
            : 'Performance score weights are unavailable. Reopen this view to retry.';
    }

    function render(summary, showScore = true) {
        if (!summary) return '<p class="muted" role="status">Unable to load the saved performance weights or quarterly scores. Reopen this view to retry.</p>';
        if (!showScore) return '<p class="muted" role="status">Your final appraisal score will appear here after HR completes the appraisal.</p>';
        const kpis = Array.isArray(summary.kpis) ? summary.kpis : [];
        const kpiDetails = kpis.length ? `<h3 style="margin-top:24px;">Assigned KPIs</h3>
            ${kpis.length ? `<div class="table-container performance-detail-table-wrap"><table class="data-table performance-detail-table">
                <thead><tr><th>KPI</th><th>Target</th><th>Actual</th><th>Achievement</th><th>Status</th></tr></thead>
                <tbody>${kpis.map(row => {
                    const unit = row.target_unit || '';
                    const target = row.target_value ?? row.default_target ?? '—';
                    const actual = row.current_value === null || row.current_value === undefined || row.current_value === '' ? '—' : row.current_value;
                    const status = String(row.status || 'not started').replace(/_/g, ' ');
                    return `<tr>
                        <td><strong>${escapeHtml(row.parameter_name || row.kpi_name || row.name || 'Untitled KPI')}</strong></td>
                        <td>${escapeHtml(target)}${unit ? ` ${escapeHtml(unit)}` : ''}</td>
                        <td>${escapeHtml(actual)}${unit && actual !== '—' ? ` ${escapeHtml(unit)}` : ''}</td>
                        <td>${escapeHtml(calculateKpiScore(row))}%</td>
                        <td style="text-transform:capitalize;">${escapeHtml(status)}</td>
                    </tr>`;
                }).join('')}</tbody>
            </table></div>` : '<p class="muted">No KPI was assigned for this appraisal period.</p>'}` : '';
        return `<h3>Performance Summary</h3>
            <div class="table-container performance-detail-table-wrap"><table class="data-table performance-detail-table">
            <thead><tr><th>Component</th><th>Contribution</th><th>Score</th></tr></thead>
            <tbody>${Object.entries(labels).filter(([key])=>key!=='kpi'||kpis.length||summary.scores.kpi!=null).map(([key, label]) => `<tr><td>${label}</td><td>${key === 'self' || key === 'supervisor' ? '50%' : '-'}</td><td>${scoreText(summary.scores[key])}</td></tr>`).join('')}
            <tr><td><strong>Aggregate (Self + Supervisor) / 2</strong></td><td>100%</td><td><strong>${scoreText(summary.total)}</strong></td></tr></tbody></table></div>
            <p class="muted">Aggregate = (Self Assessment + Supervisor Assessment) / 2. Both scores must be available.</p>
            ${kpiDetails}`;
    }

    window.StaffPerformanceSummary = { attach, summarize, scoreText, modelText, render };
})();
