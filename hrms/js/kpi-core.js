(function () {
    function toNumber(value) {
        if (value === null || value === undefined || String(value).trim() === '') return null;
        const parsed = Number(value);
        return Number.isFinite(parsed) ? parsed : null;
    }

    function normalizeDirection(value) {
        const direction = String(value || 'higher_better').toLowerCase();
        if (['higher_better', 'lower_better', 'binary', 'milestone'].includes(direction)) {
            return direction;
        }
        return 'higher_better';
    }

    function directionLabel(value) {
        const direction = normalizeDirection(value);
        if (direction === 'lower_better') return 'Lower is better';
        if (direction === 'binary') return 'Done / not done';
        if (direction === 'milestone') return 'Milestone';
        return 'Higher is better';
    }

    const formats = [
        { value: 'percentage', label: 'Percentage (%)', example: 'Achieve 95% customer satisfaction' },
        { value: 'ratio', label: 'Ratio / Rate', example: 'Resolve 8 tickets per day' },
        { value: 'number', label: 'Absolute Number', example: 'Generate \u20a65,000,000 in sales' },
        { value: 'time', label: 'Time-based', example: 'Complete projects within 10 days' },
        { value: 'index', label: 'Score / Index', example: 'Net Promoter Score (NPS) of 50+' },
        { value: 'rating', label: 'Performance Rating', example: 'Rate service quality from Poor to Outstanding' },
        { value: 'yesno', label: 'Binary (Yes/No)', example: 'All required safety checks completed: Yes' }
    ];
    const unitConfigs = {
        percentage: { label: 'Unit', defaultValue: '%', placeholder: '%', locked: true },
        ratio: { label: 'Rate basis', defaultValue: 'per day', placeholder: 'e.g. tickets per day', locked: false },
        number: { label: 'Unit', defaultValue: 'count', placeholder: 'e.g. count or NGN', locked: false },
        time: { label: 'Time unit', defaultValue: 'days', placeholder: 'e.g. days or hours', locked: false },
        index: { label: 'Score scale / unit', defaultValue: 'points', placeholder: 'e.g. NPS points or score', locked: false },
        rating: { label: 'Rating scale', defaultValue: 'Poor to Outstanding', placeholder: 'Poor to Outstanding', locked: true },
        yesno: { label: 'Outcome', defaultValue: 'Yes / No', placeholder: 'Yes / No', locked: true }
    };
    function unitConfig(type) {
        return unitConfigs[type] || { label: 'Unit / basis', defaultValue: '', placeholder: 'Enter unit or basis', locked: false };
    }
    function binary(value) {
        const text = String(value ?? '').toLowerCase();
        if (['yes', 'true', '1', 'done', 'completed', 'achieved'].includes(text)) return true;
        if (['no', 'false', '0', 'not done'].includes(text)) return false;
        return null;
    }
    function ratingValue(value) {
        const labels = { poor: 1, fair: 2, average: 3, good: 4, 'very good': 4, outstanding: 5, excellent: 5 };
        const label = String(value ?? '').trim().toLowerCase();
        if (Object.prototype.hasOwnProperty.call(labels, label)) return labels[label];
        const numeric = Number(value);
        return Number.isFinite(numeric) ? numeric : null;
    }
    function validateValue(type, value, target = false) {
        if (value === null || value === undefined || String(value).trim() === '') return 'Enter a value.';
        if (type === 'yesno') return binary(value) === null ? 'Select Yes or No.' : '';
        if (type === 'date') return Number.isNaN(Date.parse(value)) ? 'Enter a valid date.' : '';
        const n = type === 'rating' ? ratingValue(value) : Number(value);
        if (!Number.isFinite(n)) return 'Enter a valid number.';
        if (type === 'percentage' && (n < 0 || n > 100)) return 'Percentage must be between 0 and 100.';
        if (type !== 'index' && n < 0) return 'Value cannot be negative.';
        if (type === 'rating' && (n < 1 || n > 5)) return 'Choose Outstanding, Good, Average, Fair, or Poor.';
        if (target && type === 'time' && n <= 0) return 'Time target must be greater than zero.';
        return '';
    }
    function progressValue(row, value) {
        const error = validateValue(row.measurement_type, value);
        if (error) throw new Error(error);
        // Counts and amounts are incremental; measured observations replace the last reading.
        if (['number', 'amount', 'deposits'].includes(row.measurement_type)) {
            return String(Number((Number(row.current_value || 0) + Number(value)).toFixed(6)));
        }
        return String(value);
    }
    function calculateAchievement(kpi) {
        const direction = normalizeDirection(kpi?.direction || (kpi?.measurement_type === 'time' ? 'lower_better' : 'higher_better'));
        const status = String(kpi?.status || '').toLowerCase();
        if (status === 'achieved') return 100;
        if (status === 'missed') return 0;
        const raw = kpi?.current_value;
        if (raw === null || raw === undefined || String(raw).trim() === '') return 0;
        if (kpi?.measurement_type === 'yesno' || direction === 'binary') {
            const actual = binary(raw), target = binary(kpi.target_value);
            return actual !== null && target !== null && actual === target ? 100 : 0;
        }
        if (kpi?.measurement_type === 'date' || direction === 'milestone') {
            if (String(raw).toLowerCase() === 'completed') return 100;
            const actual = Date.parse(raw), target = Date.parse(kpi.target_value);
            return Number.isFinite(actual) && Number.isFinite(target) && actual <= target ? 100 : 0;
        }
        const target = kpi?.measurement_type === 'rating' ? ratingValue(kpi?.target_value) : toNumber(kpi?.target_value);
        const current = kpi?.measurement_type === 'rating' ? ratingValue(raw) : toNumber(raw);
        if (target === null || current === null) return 0;
        if (direction === 'lower_better') {
            if (current <= target) return 100;
            return target > 0 ? Math.max(0, Math.round(target / current * 100)) : 0;
        }
        if (current >= target) return 100;
        // Zero and negative index targets use threshold scoring, avoiding inverted ratios.
        return target > 0 ? Math.max(0, Math.min(100, Math.round(current / target * 100))) : 0;
    }

    function calculateOverallScore(kpis) {
        const rows = Array.isArray(kpis) ? kpis : [];
        if (!rows.length) return 0;

        const totals = rows.reduce((acc, kpi) => {
            const achievement = calculateAchievement(kpi);
            const weight = toNumber(kpi?.weight) || 0;

            if (weight > 0) {
                acc.weightedSum += achievement * weight;
                acc.totalWeight += weight;
            } else {
                acc.unweightedSum += achievement;
                acc.unweightedCount += 1;
            }

            return acc;
        }, { weightedSum: 0, totalWeight: 0, unweightedSum: 0, unweightedCount: 0 });

        if (totals.totalWeight > 0) return Math.round(totals.weightedSum / totals.totalWeight);
        if (totals.unweightedCount > 0) return Math.round(totals.unweightedSum / totals.unweightedCount);
        return 0;
    }

    function currentQuarterPeriod(now = new Date()) {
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

    function updateKpiTargetInput(measurementValue) {
        const measurement = measurementValue || document.getElementById('kpi-measurement')?.value;
        const targetWrapper = document.getElementById('kpi-target-wrapper');
        if (!targetWrapper) return;

        const currentInput = targetWrapper.querySelector('input, select');
        const currentTargetValue = currentInput?.value || '';
        let newTargetInput;

        switch (measurement) {
            case 'Percentage':
            case 'Amount':
            case 'Number':
            case 'Time':
            case 'Ratio':
            case 'Index':
                newTargetInput = `<input type="number" id="kpi-target" class="form-control" value="${escapeHtml(currentTargetValue)}">`;
                break;
            case 'Rating':
            case 'rating':
                newTargetInput = `<select id="kpi-target" class="form-control"><option value="Outstanding">Outstanding - 5.0</option><option value="Good">Good - 4.0</option><option value="Average">Average - 3.0</option><option value="Fair">Fair - 2.0</option><option value="Poor">Poor - 1.0</option></select>`;
                break;
            case 'Yes/No':
                newTargetInput = `
                    <select id="kpi-target" class="form-control">
                        <option value="Yes" ${currentTargetValue === 'Yes' ? 'selected' : ''}>Yes</option>
                        <option value="No" ${currentTargetValue === 'No' ? 'selected' : ''}>No</option>
                    </select>`;
                break;
            case 'Date':
                newTargetInput = `<input type="date" id="kpi-target" class="form-control" value="${escapeHtml(currentTargetValue)}">`;
                break;
            default:
                newTargetInput = `<input type="text" id="kpi-target" class="form-control" value="${escapeHtml(currentTargetValue)}">`;
                break;
        }
        targetWrapper.innerHTML = newTargetInput;
    }

    window.HRHubKpi = {
        formats, unitConfig, validateValue, progressValue,
        calculateAchievement,
        calculateOverallScore,
        currentQuarterPeriod,
        directionLabel,
        normalizeDirection, ratingValue,
        updateKpiTargetInput
    };
})();
