(function(root) {
    const zone = 'Africa/Lagos';
    function date(value) {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(value || '')) throw new Error('Choose valid submission dates.');
        const parsed = new Date(`${value}T12:00:00Z`);
        if (!Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0,10) !== value) throw new Error('Choose valid submission dates.');
        return value;
    }
    function create(start, end) {
        date(start); date(end);
        if (end < start) throw new Error('Submission closing date must be on or after the opening date.');
        return {submission_start:start,submission_deadline:end,submission_opens_at:new Date(`${start}T00:00:00+01:00`).toISOString(),submission_closes_at:new Date(`${end}T23:59:59.999+01:00`).toISOString()};
    }
    function today(now = new Date()) { return new Intl.DateTimeFormat('en-CA',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit'}).format(now); }
    function format(value) { return new Date(`${date(value)}T12:00:00+01:00`).toLocaleDateString('en-GB',{timeZone:zone,day:'numeric',month:'short',year:'numeric'}); }
    function describe(record) {
        if (!record.submission_deadline) return '';
        return `Submission window: ${record.submission_start ? format(record.submission_start) + ' to ' : ''}${format(record.submission_deadline)}. Closing time: 11:59 pm WAT.`;
    }
    function assertOpen(record, now = new Date()) {
        const instant = new Date(now).getTime();
        const opens = record.submission_opens_at || (record.submission_start ? `${date(record.submission_start)}T00:00:00+01:00` : null);
        const closes = record.submission_closes_at || (record.submission_deadline ? `${date(record.submission_deadline)}T23:59:59.999+01:00` : null);
        if (opens && instant < new Date(opens).getTime()) throw new Error(`Submissions open on ${format(record.submission_start || String(opens).slice(0,10))}.`);
        if (closes && instant > new Date(closes).getTime()) throw new Error('The appraisal submission deadline has passed. Please contact HR.');
    }
    const api = {create,today,format,describe,assertOpen};
    root.HRSubmissionWindow = api;
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
