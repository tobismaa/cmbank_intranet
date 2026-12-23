(function (root) {
    'use strict';
    const key = value => String(value ?? '').trim().replace(/\s+/g, ' ').toLowerCase();
    const manual = name => ['nhf', 'pension', 'tax', 'paye'].includes(key(name));
    const allowanceHeaders = ['HOUSING ALLOWANCE', 'CHILD EDUCATION', 'TRANSPORT', 'ENTERTAINMENT', 'UTILITY', 'DOMESTIC', 'WARDROBE', 'BASIC CLEANER', 'BASIC INTERN', 'BASIC SECURITY'];
    const deductionHeaders = { 'national housing fund': 'NHF', nhf: 'NHF', 'pension employee': 'PENSION', pension: 'PENSION', tax: 'TAX', paye: 'PAYE' };
    const templateHeaders = ['PAYGROUP', 'BASIC PAY', ...allowanceHeaders, 'GROSS PAY', 'NATIONAL HOUSING FUND', 'PENSION EMPLOYEE', 'TAX', 'NET PAY'];
    const escape = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

    function number(value, label, percentage = false) {
        const text = String(value ?? '').trim().replace(/^(?:NGN|\u20a6)\s*/i, '');
        if (!text || !/^(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d{1,2})?$/.test(text)) throw new Error(`${label}: enter a non-negative number with up to two decimal places.`);
        const amount = Number(text.replace(/,/g, ''));
        if (!Number.isFinite(amount) || amount > 1e12 || (percentage && amount > 100)) throw new Error(`${label}: amount is outside the allowed range.`);
        return amount;
    }

    function parseRows(matrix, existing = []) {
        const errors = [];
        const levels = [];
        if (!matrix.length) return { levels, errors: ['The worksheet is empty.'] };
        const headers = matrix[0].map(value => String(value ?? '').trim());
        const columns = [];
        const used = new Set();
        headers.forEach((header, index) => {
            const normalized = key(header);
            if (!normalized) { columns.push(null); return; }
            let column;
            if (['level', 'level name', 'paygroup', 'paygroup name'].includes(normalized)) column = { kind: 'name' };
            else if (['basic salary', 'basic pay'].includes(normalized)) column = { kind: 'basic' };
            else if (normalized === 'gross pay') column = { kind: 'gross' };
            else if (normalized === 'net pay') column = { kind: 'net' };
            else if (Object.hasOwn(deductionHeaders, normalized)) column = { kind: 'item', name: deductionHeaders[normalized], type: 'deduction', percentage: false };
            else if (allowanceHeaders.some(name => key(name) === normalized)) column = { kind: 'item', name: normalized.toUpperCase(), type: 'allowance', percentage: false };
            else {
                const match = header.match(/^(allowance|deduction)\s*(%)?\s*:\s*(.+)$/i);
                if (!match) { errors.push(`Column ${index + 1}: unknown header "${header}". Use the template headings.`); columns.push(null); return; }
                const rawName = match[3].trim().replace(/\s+/g, ' ');
                const name = Object.hasOwn(deductionHeaders, key(rawName)) ? deductionHeaders[key(rawName)] : rawName;
                column = { kind: 'item', name, type: match[1].toLowerCase(), percentage: !!match[2] };
                if (name.length > 120) errors.push(`Column ${index + 1}: item name is too long.`);
                if (key(name) === 'nhis' && column.type !== 'deduction') errors.push('NHIS must be a Deduction column.');
                if (manual(name) && (column.type !== 'deduction' || column.percentage)) errors.push(`${name} must be a fixed Deduction column.`);
            }
            const identity = column.kind === 'item' ? `item:${key(column.name) === 'paye' ? 'tax' : key(column.name)}` : column.kind;
            if (used.has(identity)) errors.push(`Duplicate column: ${header}.`);
            used.add(identity);
            columns.push(column);
        });
        if (!used.has('name') || !used.has('basic')) errors.push('The first row must include PAYGROUP and BASIC PAY.');
        if (columns.filter(column => column?.kind === 'item').length > 100) errors.push('Use no more than 100 allowance/deduction columns.');
        if (errors.length) return { levels, errors };
        const existingNames = new Set(existing.map(level => key(level.name)));
        const seen = new Map();
        const nameColumn = columns.findIndex(column => column?.kind === 'name');
        const reservedNames = new Set(matrix.slice(1).map(row => key(row[nameColumn])).filter(Boolean));
        const assignedNames = new Set();
        matrix.slice(1).forEach((row, index) => {
            if (!row.some(cell => String(cell ?? '').trim())) return;
            const rowNumber = index + 2;
            if (levels.length >= 500) { if (!errors.includes('Upload no more than 500 levels at a time.')) errors.push('Upload no more than 500 levels at a time.'); return; }
            try {
                if (row.slice(columns.length).some(cell => String(cell ?? '').trim()) || row.some((cell, i) => !columns[i] && String(cell ?? '').trim())) throw new Error('a populated column has no heading.');
                let name = String(row[nameColumn] ?? '').trim().replace(/\s+/g, ' ');
                if (!name || name.length > 120) throw new Error('PAYGROUP is required and must be at most 120 characters.');
                const basic = number(row[columns.findIndex(column => column?.kind === 'basic')], 'BASIC PAY');
                const sourceTotals = {};
                columns.forEach((column, col) => {
                    if (['gross', 'net'].includes(column?.kind) && String(row[col] ?? '').trim() !== '') sourceTotals[column.kind] = number(row[col], headers[col]);
                });
                const items = [];
                columns.forEach((column, col) => {
                    if (column?.kind !== 'item' || String(row[col] ?? '').trim() === '') return;
                    const value = number(row[col], headers[col], column.percentage);
                    items.push({ name: column.name, type: column.type, amount_type: column.percentage ? 'percentage' : 'fixed', amount: column.percentage ? null : value, percentage: column.percentage ? value : null, sort_order: items.length });
                });
                const originalName = name;
                const baseKey = key(name);
                const signature = JSON.stringify([basic, items.filter(item => (item.amount || item.percentage || 0) !== 0)
                    .map(item => [key(item.name), item.type, item.amount_type, item.amount, item.percentage])
                    .sort((a, b) => a[0].localeCompare(b[0]))]);
                const group = seen.get(baseKey) || { signatures: new Map(), next: 2 };
                const same = group.signatures.get(signature);
                let note = '';
                if (same) {
                    name = same.name;
                    note = `Same pay rates as Excel row ${same.row}.`;
                } else if (group.signatures.size) {
                    do {
                        const suffix = ` (${group.next++})`;
                        name = originalName.slice(0, 120 - suffix.length) + suffix;
                    } while (reservedNames.has(key(name)) || assignedNames.has(key(name)));
                    note = `Separate pay rates for ${originalName}.`;
                }
                const level = { row: rowNumber, name, basic_salary: basic, nhis_enabled: false, items, source_totals: sourceTotals, import_note: note, status: same ? 'duplicate' : existingNames.has(key(name)) ? 'exists' : 'ready' };
                levels.push(level);
                if (!same) { group.signatures.set(signature, level); assignedNames.add(key(name)); }
                seen.set(baseKey, group);
            } catch (error) { errors.push(`Row ${rowNumber}: ${error.message}`); }
        });
        if (!levels.length && !errors.length) errors.push('Add at least one payroll level below the headings.');
        return { levels, errors };
    }

    function validateTotals(levels, compute) {
        const errors = [];
        for (const level of levels) {
            const totals = compute(level, level.items);
            for (const [column, field] of [['gross', 'grossPay'], ['net', 'netPay']]) {
                const supplied = level.source_totals?.[column];
                if (supplied === undefined) continue;
                if (Math.abs(Math.round(supplied * 100) - Math.round(totals[field] * 100)) > 1) {
                    errors.push(`Row ${level.row}: ${column.toUpperCase()} PAY ${supplied.toFixed(2)} does not match calculated ${Number(totals[field]).toFixed(2)}.${column === 'net' ? ' Only the spreadsheet deductions are applied.' : ''} Correct the total or leave it blank to calculate automatically.`);
                }
            }
        }
        return errors;
    }

    async function saveLevel(client, organizationId, level) {
        const now = new Date().toISOString();
        const result = await client.from('payroll_levels').insert([{ organization_id: organizationId, name: level.name, basic_salary: level.basic_salary, nhis_enabled: false, created_at: now, updated_at: now }]).select().single();
        if (result.error) throw result.error;
        const id = result.data?.id;
        if (!id) throw new Error('The server did not return a payroll level ID. Reload the list before retrying.');
        try {
            if (level.items.length) {
                const items = await client.from('payroll_level_items').insert(level.items.map(item => ({ ...item, payroll_level_id: id, created_at: now })));
                if (items.error) throw items.error;
            }
        } catch (error) {
            const itemsCleanup = await client.from('payroll_level_items').delete().eq('payroll_level_id', id);
            const levelCleanup = itemsCleanup.error ? { error: itemsCleanup.error } : await client.from('payroll_levels').delete().eq('id', id).eq('organization_id', organizationId);
            if (itemsCleanup.error || levelCleanup.error) throw new Error(`${level.name}: saving was incomplete and cleanup failed. Review this level before retrying.`);
            throw error;
        }
        return id;
    }

    function init(options) {
        const trigger = document.getElementById('uploadPayrollLevelsBtn');
        if (!trigger || trigger.dataset.bound) return;
        trigger.dataset.bound = 'true';
        let parsed = null;
        let busy = false;
        const modal = document.createElement('div');
        modal.id = 'payrollLevelImportModal';
        modal.className = 'payroll-import-modal';
        modal.setAttribute('role', 'dialog');
        modal.setAttribute('aria-modal', 'true');
        modal.setAttribute('aria-labelledby', 'payrollImportTitle');
        modal.innerHTML = `<div class="payroll-import-box"><header><div><h2 id="payrollImportTitle">Upload Payroll Levels</h2><p>Import basic pay, allowances and deductions from Excel.</p></div><button type="button" data-import-close aria-label="Close upload">&times;</button></header><div class="payroll-import-body"><div class="payroll-import-help"><p>Use your spreadsheet paygroups and deductions. No automatic NHIS is added. Repeated paygroups with different rates are labelled separately; identical rates are skipped. Gross and Net Pay can be left blank to calculate automatically.</p><button type="button" data-import-template>Download Excel template</button></div><label class="payroll-import-file">Choose Excel file <input type="file" accept=".xlsx,.xls" data-import-file></label><p data-import-message role="status" aria-live="polite">Choose a file to preview its payroll levels.</p><ul data-import-errors hidden></ul><div class="payroll-import-table"><table><thead><tr><th>Excel row</th><th>Level</th><th>Basic pay</th><th>Items</th><th>Gross pay</th><th>Deductions</th><th>Net pay</th><th>Status</th></tr></thead><tbody data-import-preview></tbody></table></div></div><footer><button type="button" data-import-close>Close</button><button type="button" data-import-save disabled>Import levels</button></footer></div>`;
        document.body.appendChild(modal);
        const fileInput = modal.querySelector('[data-import-file]');
        const saveButton = modal.querySelector('[data-import-save]');
        const message = modal.querySelector('[data-import-message]');
        const errorList = modal.querySelector('[data-import-errors]');
        const tbody = modal.querySelector('[data-import-preview]');
        function errors(list) {
            errorList.hidden = !list.length;
            errorList.innerHTML = list.slice(0, 50).map(error => `<li>${escape(error)}</li>`).join('');
            if (list.length > 50) errorList.insertAdjacentHTML('beforeend', '<li>More errors exist. Correct the file and upload again.</li>');
        }
        function render() {
            const levels = parsed?.levels || [];
            tbody.innerHTML = levels.map(level => {
                const totals = options.compute(level, level.items);
                const status = { ready: 'Ready', exists: 'Skipped: already exists', duplicate: 'Skipped: identical pay rates', saved: 'Imported', error: 'Failed' }[level.status];
                return `<tr><td>${level.row}</td><td>${escape(level.name)}${level.import_note ? `<small style="display:block;margin-top:4px">${escape(level.import_note)}</small>` : ''}</td><td>${escape(options.formatMoney(level.basic_salary))}</td><td>${level.items.length}</td><td>${escape(options.formatMoney(totals.grossPay))}</td><td>${escape(options.formatMoney(totals.deductions + totals.nhisMonthly))}</td><td>${escape(options.formatMoney(totals.netPay))}</td><td>${escape(status)}</td></tr>`;
            }).join('');
            saveButton.disabled = busy || !parsed || !!parsed.errors.length || !levels.some(level => level.status === 'ready');
        }
        const close = () => { if (!busy) { modal.style.display = 'none'; trigger.focus(); } };
        modal.querySelectorAll('[data-import-close]').forEach(button => button.addEventListener('click', close));
        modal.addEventListener('keydown', event => {
            if (event.key === 'Escape') close();
            if (event.key === 'Tab') {
                const focusable = Array.from(modal.querySelectorAll('button:not(:disabled), input:not(:disabled)'));
                const first = focusable[0], last = focusable.at(-1);
                if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
                else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
            }
        });
        trigger.addEventListener('click', () => { modal.style.display = 'flex'; modal.querySelector('[data-import-close]').focus(); });
        modal.querySelector('[data-import-template]').addEventListener('click', () => {
            if (!root.XLSX) { message.textContent = 'The Excel library could not load. Reload the page and try again.'; return; }
            const workbook = root.XLSX.utils.book_new();
            const sheet = root.XLSX.utils.aoa_to_sheet([templateHeaders, ['Example Level - replace this row', 100000, 20000, 0, 10000, 0, 0, 0, 0, 0, 0, 0, 130000, 2500, 8000, 5000, 114500]]);
            sheet['!cols'] = templateHeaders.map((_, index) => ({ wch: index === 0 ? 34 : 24 }));
            root.XLSX.utils.book_append_sheet(workbook, sheet, 'Levels');
            root.XLSX.utils.book_append_sheet(workbook, root.XLSX.utils.aoa_to_sheet([
                ['Payroll level upload instructions'], ['Replace the example row on the Levels sheet. One row per level; up to 500 levels.'],
                ['Required columns: PAYGROUP and BASIC PAY. Amounts must be non-negative with up to 2 decimal places.'],
                ['The template allowance columns are fixed amounts added to basic pay.'],
                ['NATIONAL HOUSING FUND maps to NHF. PENSION EMPLOYEE maps to Pension. TAX is a deduction.'],
                ['GROSS PAY and NET PAY are optional totals checked against the payroll calculation; leave blank to calculate automatically.'],
                ['You can add custom columns using Allowance: Name or Deduction: Name.'],
                ['For percentages of basic pay use Allowance %: Name or Deduction %: Name. Enter 20 or an Excel-formatted 20% for 20%.'],
                ['Only deductions included in your spreadsheet are applied. No automatic NHIS is added to uploaded paygroups. NHF, Pension, Tax and PAYE must be fixed amounts.'],
                ['Use values, not formulas. Blank item cells are omitted. Existing level names are skipped.'],
                ['Repeated paygroups with identical rates are skipped. Different rates receive labels such as INTERN (2), shown in the preview.'],
                ['Importing levels does not assign them to employees or run payroll.']
            ]), 'Instructions');
            root.XLSX.writeFile(workbook, 'payroll-levels-template.xlsx');
        });
        fileInput.addEventListener('change', async () => {
            parsed = null;
            errors([]);
            render();
            const file = fileInput.files[0];
            if (!file) return;
            busy = true;
            fileInput.disabled = true;
            message.textContent = 'Reading and validating Excel file...';
            try {
                if (!root.XLSX) throw new Error('The Excel library could not load. Reload the page and try again.');
                if (!/\.(xlsx|xls)$/i.test(file.name) || file.size > 10 * 1024 * 1024) throw new Error('Choose an .xlsx or .xls file smaller than 10 MB.');
                const workbook = root.XLSX.read(await file.arrayBuffer(), { type: 'array', cellNF: true });
                const sheet = workbook.Sheets.Levels || workbook.Sheets[workbook.SheetNames[0]];
                if (!sheet?.['!ref']) throw new Error('The worksheet is empty.');
                const range = root.XLSX.utils.decode_range(sheet['!ref']);
                if (range.e.r > 2000 || range.e.c > 101) throw new Error('Use at most 500 levels and 100 payroll item columns. Remove unused rows and columns.');
                if (Object.entries(sheet).some(([cell, value]) => !cell.startsWith('!') && value?.f)) throw new Error('Replace Excel formulas with their values before uploading.');
                const context = options.getContext();
                if (!context.organizationId) throw new Error('Your organization has not loaded. Close and reload payroll.');
                const existing = await context.client.from('payroll_levels').select('id,name').eq('organization_id', context.organizationId);
                if (existing.error) throw existing.error;
                const matrix = root.XLSX.utils.sheet_to_json(sheet, { header: 1, raw: true, defval: '', blankrows: true, range: 0 });
                matrix.forEach((row, r) => row.forEach((value, c) => {
                    const cell = sheet[root.XLSX.utils.encode_cell({ r, c })];
                    if (cell?.t === 'e') throw new Error(`Row ${r + 1}: correct the Excel error in column ${c + 1}.`);
                    if (r > 0 && typeof value === 'number' && /%/.test(cell?.z || '')) {
                        if (!/^(allowance|deduction)\s*%\s*:/i.test(String(matrix[0]?.[c] || ''))) throw new Error(`Row ${r + 1}: percentage formatting is only allowed in percentage allowance/deduction columns.`);
                        row[c] = Number((value * 100).toFixed(10));
                    }
                }));
                parsed = parseRows(matrix, existing.data || []);
                parsed.errors.push(...validateTotals(parsed.levels, options.compute));
                parsed.organizationId = context.organizationId;
                errors(parsed.errors);
                message.textContent = parsed.errors.length ? 'Correct the errors below and choose the file again. Nothing has been saved.' : `${parsed.levels.filter(level => level.status === 'ready').length} new levels ready; ${parsed.levels.filter(level => ['exists', 'duplicate'].includes(level.status)).length} existing or identical levels will be skipped. Review paygroup labels and amounts, then click Import levels.`;
            } catch (error) { errors([error.message || String(error)]); message.textContent = 'The file could not be imported. Nothing has been saved.'; }
            finally { busy = false; fileInput.disabled = false; fileInput.value = ''; render(); }
        });
        saveButton.addEventListener('click', async () => {
            if (busy || !parsed || parsed.errors.length) return;
            busy = true;
            fileInput.disabled = true;
            modal.querySelectorAll('[data-import-close]').forEach(button => { button.disabled = true; });
            saveButton.textContent = 'Importing...';
            render();
            let imported = 0;
            try {
                const context = options.getContext();
                if (!context.organizationId || String(context.organizationId) !== String(parsed.organizationId)) throw new Error('Your organization changed. Preview the file again.');
                const fresh = await context.client.from('payroll_levels').select('id,name').eq('organization_id', context.organizationId);
                if (fresh.error) throw fresh.error;
                const names = new Set((fresh.data || []).map(level => key(level.name)));
                for (const level of parsed.levels.filter(level => level.status === 'ready')) {
                    if (names.has(key(level.name))) { level.status = 'exists'; continue; }
                    message.textContent = `Importing ${level.name}...`;
                    try { await saveLevel(context.client, context.organizationId, level); }
                    catch (error) { level.status = 'error'; throw new Error(`Row ${level.row} (${level.name}): ${error.message || error}`); }
                    level.status = 'saved';
                    names.add(key(level.name));
                    imported++;
                    render();
                }
                message.textContent = `${imported} payroll levels imported. Existing levels and identical rows were skipped.`;
            } catch (error) { errors([error.message || String(error)]); message.textContent = `${imported} levels imported in this attempt. Import stopped; review the results before continuing.`; }
            finally {
                try { await options.onImported(); } catch { errors(['Levels were saved, but the payroll list could not refresh. Reload payroll to see the latest records.']); }
                busy = false;
                fileInput.disabled = false;
                modal.querySelectorAll('[data-import-close]').forEach(button => { button.disabled = false; });
                saveButton.textContent = 'Import levels';
                render();
            }
        });
    }
    const api = { parseRows, validateTotals, templateHeaders, saveLevel, init };
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    else root.PayrollLevelImport = api;
})(typeof window !== 'undefined' ? window : globalThis);
