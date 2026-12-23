(function(root) {
    'use strict';
    const clean = value => String(value ?? '').trim();
    const key = value => clean(value).toLowerCase().replace(/[\s-]+/g, '_');
    const basicHeaders = ['STAFF NUMBER', 'STAFF OTHER NAMES', 'STAFF SURNAME', 'EMAIL', 'PAYGROUP', 'ROLE'];
    const aliases = {send_login_email:'send_login_email',send_login_details:'send_login_email',send_email:'send_login_email',role_level:'level',level:'level',payroll_level:'paygroup_name',payroll_level_name:'paygroup_name',paygroup:'paygroup_name',role:'role_name',staff_other_names:'other_names',staff_surname:'surname',job_title:'role_name',first_name:'other_names',last_name:'surname',staff_id:'staff_number'};
    function mapHeader(header, context) {
        const normalized = key(header);
        return aliases[normalized] || context.columns?.[normalized];
    }
    function mapHeaders(headers, context) {
        const columns = headers.map(header => mapHeader(header, context) || null);
        const matchesBasicTemplate = columns[0] === 'staff_number'
            && !columns[1]
            && columns[2] === 'surname'
            && columns[3] === 'email'
            && columns[4] === 'paygroup_name'
            && columns[5] === 'role_name';
        if (matchesBasicTemplate) columns[1] = 'other_names';
        return columns;
    }
    function rowsFromSheet(matrix, context) {
        if (!Array.isArray(matrix)) return null;
        const headerIndex = matrix.findIndex(row => {
            const columns = new Set(mapHeaders(row || [], context).filter(Boolean));
            return ['staff_number', 'other_names', 'surname'].every(column => columns.has(column));
        });
        if (headerIndex < 0) return null;
        const headers = matrix[headerIndex].map(clean);
        const columns = mapHeaders(matrix[headerIndex], context);
        const rows = [], sourceRows = [];
        matrix.slice(headerIndex + 1).forEach((values, index) => {
            if (!(values || []).some(value => clean(value))) return;
            const row = {};
            headers.forEach((header, column) => { if (header) row[columns[column] || header] = values?.[column] ?? ''; });
            rows.push(row);
            sourceRows.push(headerIndex + index + 2);
        });
        return { rows, sourceRows, headerRow: headerIndex + 1 };
    }
    function parse(rows, context) {
        if (rows.length > 1000) throw new Error('Upload at most 1,000 staff per workbook.');
        const emails = new Set(), numbers = new Set();
        const existing = context.staff || [];
        const lookup = (items, value, label, errors, field = 'name') => {
            const matches = items.filter(item => key(item[field]) === key(value));
            if (matches.length !== 1) { errors.push(`${label} "${value}" was not found or is ambiguous. Use a value from the Reference sheet.`); return null; }
            return matches[0];
        };
        const records = rows.map((row, index) => {
            const data = {}, errors = [];
            let roleIssue = null, missingRole = null;
            Object.entries(row).forEach(([header, value]) => {
                const column = mapHeader(header, context);
                if (column) data[column] = clean(value);
                else if (clean(value)) errors.push(`Unknown column: ${header}`);
            });
            const sendValue = key(data.send_login_email);
            const sendLoginEmail = ['yes','y','true','1'].includes(sendValue);
            if (!['','no','n','false','0','yes','y','true','1'].includes(sendValue)) errors.push('Send Login Email must be YES or NO. Blank means NO.');
            delete data.send_login_email;
            for (const column of ['surname','other_names','staff_number']) if (!data[column]) errors.push(`Missing ${column.replaceAll('_',' ')}`);
            data.email = clean(data.email).toLowerCase();
            if (data.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(data.email)) errors.push('Invalid email address.');
            if (data.email && (emails.has(data.email) || existing.some(person => clean(person.email).toLowerCase() === data.email))) errors.push('Email already exists in staff records or this workbook.');
            if (sendLoginEmail && !data.email) errors.push('Email is required when Send Login Email is YES.');
            if (data.staff_number && (numbers.has(key(data.staff_number)) || existing.some(person => key(person.staff_number) === key(data.staff_number)))) errors.push('Staff number already exists in this organization or workbook.');
            if (data.email) emails.add(data.email);
            if (data.staff_number) numbers.add(key(data.staff_number));
            data.name = [data.surname, data.other_names].filter(Boolean).join(' ');
            if (data.gender) {
                const gender = key(data.gender);
                if (!['male','female','m','f'].includes(gender)) errors.push('Gender must be Male or Female.');
                else data.gender = ['m','male'].includes(gender) ? 'Male' : 'Female';
            }
            if (data.level) {
                const level = Number(data.level);
                if (!Number.isInteger(level) || level < 1 || level > 4) errors.push('Role level must be 1, 2, 3 or 4.');
                else data.level = level;
            } else data.level = 1;
            for (const column of Object.keys(data).filter(column => column.endsWith('_date') || column === 'date_of_birth')) {
                if (!data[column]) continue;
                const date = data[column];
                const parsed = new Date(`${date}T12:00:00Z`);
                if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0,10) !== date) errors.push(`${column}: use YYYY-MM-DD or an Excel date cell.`);
            }
            if (data.role_name) {
                const matches = (context.roles || []).filter(role => key(role.name) === key(data.role_name));
                if (matches.length === 1) { data.role_id = matches[0].id; data.role = matches[0].name; }
                else {
                    if (!matches.length) missingRole = data.role_name;
                    roleIssue = matches.length ? `Role "${data.role_name}" matches more than one role. Ask HR to resolve the duplicate role names.`
                        : `Role "${data.role_name}" is not present in the system. Add it on the Roles page or correct role_name to an existing role, then reload this Excel file.`;
                    errors.push(roleIssue);
                }
            }
            if (data.paygroup_name) {
                const level = lookup(context.payrollLevels || [], data.paygroup_name, 'Payroll level', errors);
                if (level) { data.payroll_level_id = level.id; data.salary = Number(level.basic_salary || 0); }
            }
            const supervisorEmail = clean(data.supervisor_email).toLowerCase();
            delete data.role_name; delete data.supervisor_email;
            for (const column of Object.keys(data)) if (data[column] === '') delete data[column];
            return {rowIndex:context.sourceRows?.[index] ?? index+2,data,roleIssue,missingRole,supervisorEmail,sendLoginEmail,errors,valid:errors.length===0,state:'pending'};
        });
        const byEmail = new Map();
        records.forEach(record => {
            if (!record.data.email) return;
            if (!byEmail.has(record.data.email)) byEmail.set(record.data.email, []);
            byEmail.get(record.data.email).push(record);
        });
        records.forEach(record => {
            const email = record.supervisorEmail;
            if (!email) return;
            if (email === record.data.email) { record.errors.push('Staff cannot report to themselves.'); return; }
            const registered = existing.filter(person => clean(person.email).toLowerCase() === email);
            if (registered.length === 1) { record.data.supervisor_id = registered[0].id; return; }
            const uploaded = byEmail.get(email) || [];
            if (!registered.length && uploaded.length === 1) record.supervisorRowIndex = uploaded[0].rowIndex;
            else record.errors.push(`Reporting officer "${email}" was not found or is ambiguous. Use a registered staff email or a unique email in this workbook.`);
        });
        const byRow = new Map(records.map(record => [record.rowIndex, record]));
        const visited = new Set(), visiting = new Set(), path = [];
        function checkCycle(record) {
            if (visiting.has(record.rowIndex)) {
                path.slice(path.findIndex(item => item === record)).forEach(item => item.errors.push('Circular reporting relationship. Correct the supervisor emails.'));
                return;
            }
            if (visited.has(record.rowIndex)) return;
            visiting.add(record.rowIndex); path.push(record);
            const supervisor = byRow.get(record.supervisorRowIndex);
            if (supervisor) checkCycle(supervisor);
            path.pop(); visiting.delete(record.rowIndex); visited.add(record.rowIndex);
        }
        records.forEach(checkCycle);
        // A row cannot be imported if its supervisor row has validation errors.
        let changed;
        do {
            changed = false;
            records.forEach(record => {
                const supervisor = byRow.get(record.supervisorRowIndex);
                if (!record.errors.length && supervisor?.errors.length) {
                    record.errors.push(`Reporting officer on Excel row ${supervisor.rowIndex} has errors. Correct that row first.`);
                    changed = true;
                }
            });
        } while (changed);
        records.forEach(record => { record.valid = record.errors.length === 0; });
        return records;
    }
    function importOrder(records) {
        const byRow = new Map(records.map(record => [record.rowIndex, record]));
        const visited = new Set(), ordered = [];
        function visit(record) {
            if (!record.valid || visited.has(record.rowIndex)) return;
            visited.add(record.rowIndex);
            const supervisor = byRow.get(record.supervisorRowIndex);
            if (supervisor) visit(supervisor);
            if (record.state !== 'complete') ordered.push(record);
        }
        records.forEach(visit);
        return ordered;
    }
    async function importOne(record, context) {
        if (!record.valid) throw new Error('Correct validation errors before importing this row.');
        if (record.state === 'complete') return;
        const {client, organizationId} = context;
        if (!organizationId) throw new Error('Your organization has not loaded. Refresh and retry.');
        if (record.organizationId && String(record.organizationId) !== String(organizationId)) throw new Error('Organization changed. Reload the workbook.');
        record.organizationId = organizationId;
        if (!record.staffId) {
            if (record.supervisorRowIndex) {
                const supervisor = context.records?.find(item => item.rowIndex === record.supervisorRowIndex);
                if (!supervisor?.valid || !supervisor.staffId || String(supervisor.organizationId) !== String(organizationId)) {
                    throw new Error(`Reporting officer on Excel row ${record.supervisorRowIndex} has not been saved. Retry after that row succeeds.`);
                }
                record.data.supervisor_id = supervisor.staffId;
            }
            if (record.data.email) {
                const emailCheck = await client.from('staff').select('id').eq('email',record.data.email).maybeSingle();
                if (emailCheck.error) throw emailCheck.error;
                if (emailCheck.data) throw new Error('Email already exists. This import adds new staff only.');
            }
            const numberCheck = await client.from('staff').select('id').eq('organization_id',organizationId).eq('staff_number',record.data.staff_number).maybeSingle();
            if (numberCheck.error) throw numberCheck.error;
            if (numberCheck.data) throw new Error('Staff number already exists in this organization.');
            record.pendingId ||= context.uuid();
            const data = {...record.data,id:record.pendingId,organization_id:organizationId,user_type:'staff',status:'active',created_at:new Date().toISOString(),updated_at:new Date().toISOString()};
            const result = await client.from('staff').insert([data]);
            if (result.error) throw result.error;
            record.staffId = data.id;
            record.state = 'saved';
        }
        if (record.sendLoginEmail) {
            // Retain the same temporary password in memory if delivery needs a retry.
            record.temporaryPassword ||= context.uuid().replaceAll('-','').slice(0,12) + 'Aa1!';
            const delivery = await client.functions.invoke('send-staff-welcome-email', {body:{staffId:record.staffId,temporaryPassword:record.temporaryPassword,actionUrl:'https://app.cmbankrsa.com/'}});
            if (delivery.error) throw delivery.error;
            if (!delivery.data?.ok) throw new Error(delivery.data?.error || 'The staff record was saved, but the login email could not be sent. Retry this row.');
        }
        record.state = 'complete';
        delete record.temporaryPassword;
    }
    const api = {basicHeaders,rowsFromSheet,parse,importOrder,importOne};
    root.HRStaffImport = api;
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
