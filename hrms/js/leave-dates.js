(function(root) {
    function calculate(start, count) {
        const days = Number(count);
        if (!/^\d{4}-\d{2}-\d{2}$/.test(start || '') || !Number.isInteger(days) || days < 1 || days > 365) return null;
        const [year, month, day] = start.split('-').map(Number);
        const date = new Date(year, month - 1, day, 12);
        if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day) return null;
        const working = date => date.getDay() !== 0 && date.getDay() !== 6;
        const format = date => `${date.getFullYear()}-${String(date.getMonth()+1).padStart(2,'0')}-${String(date.getDate()).padStart(2,'0')}`;
        let remaining = days;
        while (remaining) {
            if (working(date)) remaining--;
            if (remaining) date.setDate(date.getDate()+1);
        }
        const end = format(date);
        do { date.setDate(date.getDate()+1); } while (!working(date));
        return { end, resumption: format(date), days };
    }
    function gender(staff) {
        const value = String(staff?.gender || staff?.sex || '').trim().toLowerCase();
        if (['male', 'm'].includes(value)) return 'male';
        if (['female', 'f'].includes(value)) return 'female';
        if (staff?.female === true) return 'female';
        if (staff?.male === true) return 'male';
        return null;
    }
    function eligible(staff, type) {
        const value = String(type || '').trim().toLowerCase();
        return !(value === 'maternity' && gender(staff) === 'male')
            && !(value === 'paternity' && gender(staff) === 'female');
    }
    function balanceMessage(days, available, type) {
        return Number.isFinite(available) && Number(days) > available
            ? `Requested ${Number(days)} working day(s) exceeds your available ${type} leave balance of ${available} day(s). Reduce the number of days to continue.` : '';
    }
    root.HRLeaveDates = { calculate, gender, eligible, balanceMessage };
    if (typeof module !== 'undefined' && module.exports) module.exports = root.HRLeaveDates;
})(typeof window !== 'undefined' ? window : globalThis);
