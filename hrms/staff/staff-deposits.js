// staff-deposits.js

(function () {
    let depositRoot = document;
    let depositStaff = null;
    let depositCustomers = [];
    let depositTransactions = [];
    let depositKpiTargets = [];
    let depositCustomerTotals = new Map();
    let activeDepositTab = 'overview';
    let selectedRecordsCustomerId = '';

    async function initDepositMobilization(options = {}) {
        depositRoot = options.root || document;
        depositStaff = options.staff || null;

        try {
            if (!depositStaff) {
                if (options.useBootstrap === false) {
                    depositStaff = await loadDepositStaffRecord();
                } else {
                    depositStaff = await staffBootstrap();
                }
            }

            if (!depositStaff) return;

            setTransactionDateDefault();
            bindDepositForms();
            await loadDepositMobilization();
        } catch (error) {
            console.error('Deposit mobilization init error:', error);
            showDepositError('Failed to load deposit mobilization.');
        }
    }

    async function loadDepositStaffRecord() {
        if (window.currentStaff?.id) return window.currentStaff;

        const client = window.supabaseClient || supabaseClient;
        const { data: { session } } = await client.auth.getSession();
        const email = session?.user?.email || window.userEmail;
        if (!email) throw new Error('No signed-in staff account found.');

        const { data, error } = await client
            .from('staff')
            .select('*')
            .eq('email', email)
            .maybeSingle();

        if (error) throw error;
        window.currentStaff = data;
        return data;
    }

    function rootById(id) {
        return depositRoot?.querySelector?.(`#${id}`) || document.getElementById(id);
    }

    function setTransactionDateDefault() {
        const input = rootById('transactionDate');
        if (input && !input.value) input.value = new Date().toISOString().slice(0, 10);
    }

    function bindDepositForms() {
        const customerForm = rootById('depositCustomerForm');
        if (customerForm && customerForm.dataset.depositBound !== 'true') {
            customerForm.dataset.depositBound = 'true';
            customerForm.addEventListener('submit', saveDepositCustomer);
        }

        const transactionForm = rootById('depositTransactionForm');
        if (transactionForm && transactionForm.dataset.depositBound !== 'true') {
            transactionForm.dataset.depositBound = 'true';
            transactionForm.addEventListener('submit', saveDepositTransaction);
        }

        if (depositRoot && depositRoot.__depositClickBound !== true) {
            depositRoot.__depositClickBound = true;
            depositRoot.addEventListener('click', (event) => {
                const addCustomer = event.target?.closest?.('[data-add-deposit-customer]');
                if (addCustomer && depositRoot.contains(addCustomer)) {
                    openDepositCustomerModal();
                    return;
                }
                const tab = event.target?.closest?.('[data-deposit-tab]');
                if (tab && depositRoot.contains(tab)) {
                    if (tab.dataset.depositTab === 'transaction') {
                        openDepositTransactionModal();
                        return;
                    }
                    activateDepositTab(tab.dataset.depositTab || 'overview');
                    return;
                }

                const clearRecords = event.target?.closest?.('[data-clear-customer-records]');
                if (clearRecords && depositRoot.contains(clearRecords)) {
                    selectedRecordsCustomerId = '';
                    activateDepositTab('records');
                    renderDepositRecords();
                    return;
                }

                const recordsButton = event.target?.closest?.('[data-view-customer-records]');
                if (recordsButton && depositRoot.contains(recordsButton)) {
                    openDepositStatementModal(recordsButton.dataset.viewCustomerRecords || '');
                    return;
                }

                const targetButton = event.target?.closest?.('[data-select-kpi-target]');
                if (targetButton && depositRoot.contains(targetButton)) {
                    openDepositTransactionModal();
                    const select = rootById('transactionKpiTarget');
                    if (select) {
                        select.value = targetButton.dataset.selectKpiTarget || '';
                        select.focus();
                    }
                    return;
                }

                const button = event.target?.closest?.('[data-select-customer]');
                if (!button || !depositRoot.contains(button)) return;
                const select = rootById('transactionCustomer');
                if (select) {
                    openDepositTransactionModal();
                    select.value = button.dataset.selectCustomer || '';
                    select.focus();
                }
            });
        }
    }

    async function loadDepositMobilization() {
        hideDepositSetupNotice();
        setDepositSyncStatus('Loading deposit records...');

        try {
            const { data: customers, error: customerError } = await supabaseClient
                .from('deposit_customers')
                .select('*')
                .eq('staff_id', depositStaff.id)
                .order('created_at', { ascending: false });

            if (customerError) throw customerError;
            depositCustomers = customers || [];

            await loadDepositKpiTargets();

            const { data: transactions, error: transactionError } = await supabaseClient
                .from('deposit_transactions')
                .select('*')
                .eq('staff_id', depositStaff.id)
                .order('transaction_date', { ascending: false })
                .order('created_at', { ascending: false });

            if (transactionError) throw transactionError;
            depositTransactions = transactions || [];

            renderDepositPage();
            await syncDepositKpiProgress();
        } catch (error) {
            if (isMissingDepositTableError(error)) {
                showDepositSetupNotice();
                depositCustomers = [];
                depositTransactions = [];
                renderDepositPage();
                setDepositSyncStatus('Waiting for database setup');
                return;
            }
            console.error('Error loading deposit records:', error);
            showDepositError('Error loading deposit records: ' + (error.message || error));
        }
    }

    async function saveDepositCustomer(event) {
        event.preventDefault();
        const form = event.currentTarget;
        const button = form.querySelector('button[type="submit"]');
        const name = form.customerName.value.trim();
        const phone = form.customerPhone.value.trim();
        const accountNumber = form.customerAccountNumber.value.trim();
        const details = form.customerDetails.value.trim();

        if (!name) {
            showDepositError('Customer name is required.');
            return;
        }

        setButtonBusy(button, true, 'Saving...');
        try {
            const payload = {
                organization_id: depositStaff.organization_id || null,
                staff_id: depositStaff.id,
                customer_name: name,
                account_number: accountNumber || null,
                customer_phone: phone || null,
                customer_details: details || null,
                updated_at: new Date().toISOString()
            };

            let { data, error } = await supabaseClient
                .from('deposit_customers')
                .insert(payload)
                .select('*')
                .single();

            const missingColumn = getDepositMissingColumnName(error);
            if (missingColumn === 'account_number') {
                delete payload.account_number;
                ({ data, error } = await supabaseClient
                    .from('deposit_customers')
                    .insert(payload)
                    .select('*')
                    .single());
                if (!error) {
                    showDepositToast('Customer saved. Run the updated SQL to enable account number storage.', 'info');
                }
            }

            if (error) throw error;
            depositCustomers = [data, ...depositCustomers];
            form.reset();
            renderDepositPage();
            closeDepositCustomerModal();
            showDepositToast('Customer saved.', 'success');
        } catch (error) {
            if (isMissingDepositTableError(error)) {
                showDepositSetupNotice();
                showDepositError('Deposit tables are not ready. Run the setup SQL first.');
            } else {
                console.error('Customer save error:', error);
                showDepositError('Could not save customer: ' + (error.message || error));
            }
        } finally {
            setButtonBusy(button, false);
        }
    }

    async function saveDepositTransaction(event) {
        event.preventDefault();
        const form = event.currentTarget;
        const button = form.querySelector('button[type="submit"]');
        const customerId = form.transactionCustomer.value;
        const kpiTargetId = form.transactionKpiTarget?.value || '';
        const type = form.transactionType.value === 'withdrawal' ? 'withdrawal' : 'deposit';
        const amount = Number(form.transactionAmount.value);
        const transactionDate = form.transactionDate.value || new Date().toISOString().slice(0, 10);
        const details = form.transactionDetails.value.trim();

        if (!customerId) {
            showDepositError('Select a customer first.');
            return;
        }
        if (!depositKpiTargets.length) {
            showDepositError('No HR-assigned deposit mobilization target is available. Please contact HR before recording deposit transactions.');
            return;
        }
        if (!kpiTargetId) {
            showDepositError('Select the deposit KPI target this transaction belongs to.');
            return;
        }
        if (!Number.isFinite(amount) || amount <= 0) {
            showDepositError('Enter a valid amount above zero.');
            return;
        }

        const selectedTarget = depositKpiTargets.find(row => String(row.id) === String(kpiTargetId));
        if (!selectedTarget || !isKpiCurrent(selectedTarget, transactionDate)) {
            showDepositError('Select an active deposit target that covers the transaction date.');
            return;
        }

        const customerTotal = kpiTargetId
            ? getCustomerTargetTotal(customerId, kpiTargetId)
            : (depositCustomerTotals.get(customerId) || { net: 0 });
        if (type === 'withdrawal' && amount > Number(customerTotal.net || 0)) {
            showDepositError('Withdrawal cannot be more than this customer net balance for the selected KPI target.');
            return;
        }

        setButtonBusy(button, true, 'Saving...');
        try {
            const payload = {
                organization_id: depositStaff.organization_id || null,
                staff_id: depositStaff.id,
                customer_id: customerId,
                kpi_progress_id: kpiTargetId ? Number(kpiTargetId) : null,
                transaction_type: type,
                amount,
                details: details || null,
                status: 'pending_hr',
                transaction_date: transactionDate
            };

            const { data, removedColumns } = await insertDepositTransactionWithFallback(payload);

            depositTransactions = [data, ...depositTransactions];
            form.transactionAmount.value = '';
            form.transactionDetails.value = '';
            setTransactionDateDefault();
            renderDepositPage();
            await syncDepositKpiProgress();
            setButtonBusy(button, false);
            if (removedColumns.includes('status')) {
                showDepositToast('Transaction saved. Run the updated SQL to enable HR approval before counting deposits.', 'info');
            }
            closeDepositTransactionModal();
            await showDepositSuccessBox(
                type === 'withdrawal' ? 'Withdrawal submitted to HR for approval.' : 'Deposit submitted to HR for approval.',
                'Pending HR Approval'
            );
        } catch (error) {
            if (isMissingDepositTableError(error)) {
                showDepositSetupNotice();
                showDepositError('Deposit tables are not ready. Run the setup SQL first.');
            } else {
                console.error('Transaction save error:', error);
                showDepositError('Could not save transaction: ' + (error.message || error));
            }
        } finally {
            setButtonBusy(button, false);
        }
    }

    function renderDepositPage() {
        depositCustomerTotals = calculateCustomerTotals();
        renderDepositSummary();
        renderCustomerOptions();
        renderDepositKpiOptions();
        renderDepositKpiTargets();
        renderDepositCustomers();
        renderDepositTransactions();
        renderDepositRecords();
        activateDepositTab(activeDepositTab);
    }

    async function insertDepositTransactionWithFallback(payload) {
        let insertPayload = { ...payload };
        const removedColumns = [];
        for (let attempt = 0; attempt < 8; attempt += 1) {
            const { data, error } = await supabaseClient
                .from('deposit_transactions')
                .insert(insertPayload)
                .select('*')
                .single();

            if (!error) return { data, removedColumns };

            const missingColumn = getDepositMissingColumnName(error);
            if (missingColumn && Object.prototype.hasOwnProperty.call(insertPayload, missingColumn)) {
                if (['organization_id', 'kpi_progress_id', 'status', 'transaction_date'].includes(missingColumn)) {
                    throw new Error(`The required deposit field "${missingColumn}" is missing. Apply the latest deposit migration.`);
                }
                removedColumns.push(missingColumn);
                delete insertPayload[missingColumn];
                continue;
            }

            throw error;
        }
        throw new Error('Deposit transaction could not be saved after compatibility retries.');
    }

    async function loadDepositKpiTargets() {
        try {
            const { data, error } = await supabaseClient
                .from('staff_kpi_progress')
                .select('*')
                .eq('staff_id', depositStaff.id)
                .order('created_at', { ascending: false });

            if (error) {
                if (['PGRST205', '42P01'].includes(String(error.code || ''))) {
                    depositKpiTargets = [];
                    return;
                }
                throw error;
            }

            const today = new Date().toISOString().slice(0, 10);
            depositKpiTargets = sortDepositKpis((data || []).filter(row => isDepositKpiRow(row) && isKpiCurrent(row, today)));
        } catch (error) {
            console.warn('Deposit KPI target load warning:', error);
            depositKpiTargets = [];
        }
    }

    function calculateCustomerTotals() {
        const totals = new Map();
        depositCustomers.forEach(customer => {
            totals.set(customer.id, { deposits: 0, withdrawals: 0, net: 0 });
        });

        getApprovedDepositTransactions().forEach(row => {
            const customerId = row.customer_id;
            const current = totals.get(customerId) || { deposits: 0, withdrawals: 0, net: 0 };
            const amount = Number(row.amount || 0);
            if (String(row.transaction_type || '').toLowerCase() === 'withdrawal') {
                current.withdrawals += amount;
            } else {
                current.deposits += amount;
            }
            current.net = current.deposits - current.withdrawals;
            totals.set(customerId, current);
        });

        return totals;
    }

    function getApprovedDepositTransactions() {
        return depositTransactions.filter(isApprovedDepositTransaction);
    }

    function isApprovedDepositTransaction(row) {
        const status = normalizeDepositTransactionStatus(row?.status);
        return status === 'approved';
    }

    function normalizeDepositTransactionStatus(status) {
        return String(status || '').trim().toLowerCase().replace(/\s+/g, '_');
    }

    function getDepositSummary() {
        return getApprovedDepositTransactions().reduce((summary, row) => {
            const amount = Number(row.amount || 0);
            if (String(row.transaction_type || '').toLowerCase() === 'withdrawal') {
                summary.withdrawals += amount;
            } else {
                summary.deposits += amount;
            }
            summary.net = summary.deposits - summary.withdrawals;
            return summary;
        }, { deposits: 0, withdrawals: 0, net: 0 });
    }

    function renderDepositSummary() {
        const summary = getDepositSummary();
        setText('depositCustomerCount', depositCustomers.length);
        setText('depositGrossTotal', formatDepositMoney(summary.deposits));
        setText('depositWithdrawalTotal', formatDepositMoney(summary.withdrawals));
        setText('depositNetTotal', formatDepositMoney(summary.net));
    }

    function renderCustomerOptions() {
        const select = rootById('transactionCustomer');
        if (!select) return;

        const selected = select.value;
        if (!depositCustomers.length) {
            select.innerHTML = '<option value="">Add a customer first</option>';
            select.disabled = true;
            return;
        }

        select.disabled = false;
        select.innerHTML = [
            '<option value="">Choose customer</option>',
            ...depositCustomers.map(customer => `<option value="${escapeDepositHtml(customer.id)}">${escapeDepositHtml(customer.customer_name || 'Customer')}</option>`)
        ].join('');
        if (selected && depositCustomers.some(customer => String(customer.id) === String(selected))) {
            select.value = selected;
        }
    }

    function renderDepositKpiOptions() {
        const select = rootById('transactionKpiTarget');
        if (!select) return;

        const selected = select.value;
        if (!depositKpiTargets.length) {
            select.innerHTML = '<option value="">No HR-assigned deposit target</option>';
            select.disabled = true;
            select.required = true;
            return;
        }

        select.disabled = false;
        select.required = true;
        select.innerHTML = [
            '<option value="">Choose deposit KPI target</option>',
            ...depositKpiTargets.map(row => `<option value="${escapeDepositHtml(row.id)}">${escapeDepositHtml(formatDepositKpiLabel(row))}</option>`)
        ].join('');
        if (selected && depositKpiTargets.some(row => String(row.id) === String(selected))) {
            select.value = selected;
        }
    }

    function renderDepositKpiTargets() {
        const grid = rootById('depositKpiTargetGrid');
        if (!grid) return;

        if (!depositKpiTargets.length) {
            grid.innerHTML = '<div class="deposit-empty">No HR-assigned deposit mobilization target is available yet. Please contact HR.</div>';
            return;
        }

        const totals = calculateKpiTargetTotals();
        grid.innerHTML = depositKpiTargets.map(row => {
            const total = totals.get(String(row.id)) || { deposits: 0, withdrawals: 0, net: Number(row.current_value || 0) };
            const target = Number(row.target_value ?? row.default_target ?? 0);
            const progress = calculateDepositKpiProgress(row, total.net);
            const status = resolveDepositKpiStatus(row, total.net);
            const periodStart = row.period_start ? formatDepositDate(row.period_start) : 'Any start';
            const periodEnd = row.period_end ? formatDepositDate(row.period_end) : 'Any end';
            const period = row.period_start || row.period_end ? `${periodStart} - ${periodEnd}` : 'No fixed period';
            return `
                <article class="deposit-target-card">
                    <div class="customer-head">
                        <div>
                            <h3 class="customer-name">${escapeDepositHtml(row.parameter_name || 'Deposit Mobilization')}</h3>
                            <p class="customer-meta">${escapeDepositHtml(period)}</p>
                        </div>
                        <span class="deposit-pill">${escapeDepositHtml(formatDepositStatus(status))}</span>
                    </div>
                    <div class="deposit-target-values">
                        <div><span>Target</span><strong>${formatDepositMoney(target)}</strong></div>
                        <div><span>Current Net</span><strong>${formatDepositMoney(total.net)}</strong></div>
                        <div><span>Progress</span><strong>${progress}%</strong></div>
                    </div>
                    <div class="deposit-target-progress" aria-label="Deposit target progress"><span style="width:${progress}%"></span></div>
                    <div class="customer-actions">
                        <button type="button" class="text-button" data-select-kpi-target="${escapeDepositHtml(row.id)}">Add Transaction</button>
                    </div>
                </article>
            `;
        }).join('');
    }

    function renderDepositCustomers() {
        const grid = rootById('depositCustomerGrid');
        if (!grid) return;

        if (!depositCustomers.length) {
            grid.innerHTML = '<div class="deposit-empty">No customers yet. Add the first customer to begin mobilization tracking.</div>';
            return;
        }

        grid.innerHTML = depositCustomers.map(customer => {
            const totals = depositCustomerTotals.get(customer.id) || { deposits: 0, withdrawals: 0, net: 0 };
            return `
                <article class="customer-card">
                    <div class="customer-head">
                        <div>
                            <h3 class="customer-name">${escapeDepositHtml(customer.customer_name || 'Customer')}</h3>
                            <p class="customer-meta">${escapeDepositHtml(formatCustomerMeta(customer))}</p>
                        </div>
                        <span class="deposit-pill">${formatDepositMoney(totals.net)}</span>
                    </div>
                    ${customer.customer_details ? `<p class="customer-meta">${escapeDepositHtml(customer.customer_details)}</p>` : ''}
                    <div class="customer-values">
                        <div><span>Deposits</span><strong>${formatDepositMoney(totals.deposits)}</strong></div>
                        <div><span>Withdrawals</span><strong>${formatDepositMoney(totals.withdrawals)}</strong></div>
                        <div><span>Net</span><strong>${formatDepositMoney(totals.net)}</strong></div>
                    </div>
                    <div class="customer-actions">
                        <button type="button" class="text-button" data-select-customer="${escapeDepositHtml(customer.id)}">Add Transaction</button>
                        <button type="button" class="text-button" data-view-customer-records="${escapeDepositHtml(customer.id)}">View Records</button>
                    </div>
                </article>
            `;
        }).join('');
    }

    function renderDepositTransactions() {
        const list = rootById('depositTransactionList');
        if (!list) return;

        if (!depositTransactions.length) {
            list.innerHTML = '<div class="deposit-empty">No transactions yet. Deposits and withdrawals will appear here.</div>';
            return;
        }

        list.innerHTML = depositTransactions.slice(0, 12).map(row => renderDepositTransactionCard(row)).join('');
    }

    function renderDepositRecords() {
        const list = rootById('depositCustomerRecordList');
        if (!list) return;

        const customer = selectedRecordsCustomerId
            ? depositCustomers.find(row => String(row.id) === String(selectedRecordsCustomerId))
            : null;
        const title = rootById('depositCustomerRecordTitle');
        if (title) title.textContent = customer ? `${customer.customer_name || 'Customer'} Records` : 'All Customer Records';

        const rows = selectedRecordsCustomerId
            ? depositTransactions.filter(row => String(row.customer_id || '') === String(selectedRecordsCustomerId))
            : depositTransactions;

        if (!rows.length) {
            list.innerHTML = `<div class="deposit-empty">${customer ? 'No deposits or withdrawals recorded for this customer yet.' : 'No deposit or withdrawal records yet.'}</div>`;
            return;
        }

        list.innerHTML = rows.map(row => renderDepositTransactionCard(row)).join('');
    }

    function renderDepositTransactionCard(row) {
        const customerById = new Map(depositCustomers.map(customer => [String(customer.id), customer]));
        const kpiById = new Map(depositKpiTargets.map(target => [String(target.id), target]));
        const type = String(row.transaction_type || 'deposit').toLowerCase();
        const status = normalizeDepositTransactionStatus(row.status) || 'pending_hr';
        const customer = customerById.get(String(row.customer_id));
        const kpiTarget = kpiById.get(String(row.kpi_progress_id || ''));
        const targetText = kpiTarget ? ` - ${escapeDepositHtml(formatDepositKpiLabel(kpiTarget))}` : (depositKpiTargets.length ? ' - Unallocated' : '');
        const statusText = status === 'approved' ? '' : ` - ${escapeDepositHtml(formatDepositStatus(status))}`;
        return `
            <article class="transaction-card">
                <div class="transaction-head">
                    <div>
                        <h3 class="transaction-name">${escapeDepositHtml(customer?.customer_name || 'Customer')}</h3>
                        <p class="transaction-meta">${formatDepositDate(row.transaction_date || row.created_at)}${targetText}${statusText}${row.details ? ` - ${escapeDepositHtml(row.details)}` : ''}</p>
                    </div>
                    <span class="deposit-pill ${type === 'withdrawal' ? 'withdrawal' : ''}">
                        ${type === 'withdrawal' ? '-' : '+'}${formatDepositMoney(row.amount)}
                    </span>
                </div>
            </article>
        `;
    }

    let transactionModalReturnFocus = null;
    let customerModalReturnFocus = null;

    function closeDepositCustomerModal() {
        const modal = document.getElementById('depositCustomerModal');
        if (!modal) return;
        modal.style.display = 'none';
        modal.classList.remove('is-open');
        customerModalReturnFocus?.focus();
    }

    function openDepositCustomerModal() {
        const form = rootById('depositCustomerForm');
        if (!form) return;
        let modal = document.getElementById('depositCustomerModal');
        if (!modal) {
            modal = document.createElement('div');
            modal.id = 'depositCustomerModal';
            modal.className = 'modal';
            modal.setAttribute('role', 'dialog');
            modal.setAttribute('aria-modal', 'true');
            modal.setAttribute('aria-labelledby', 'depositCustomerTitle');
            modal.innerHTML = `
                <div class="modal-content deposit-transaction-shell">
                    <div class="deposit-transaction-header">
                        <h2 id="depositCustomerTitle">Add Customer</h2>
                        <button type="button" aria-label="Close customer form" data-transaction-close>&times;</button>
                    </div>
                    <div class="deposit-transaction-body"></div>
                </div>`;
            document.body.appendChild(modal);
            modal.querySelector('.deposit-transaction-body').appendChild(form);
            modal.querySelector('[data-transaction-close]').addEventListener('click', closeDepositCustomerModal);
            modal.addEventListener('click', event => {
                if (event.target === modal) closeDepositCustomerModal();
            });
            modal.addEventListener('keydown', event => {
                if (event.key === 'Escape') {
                    event.stopPropagation();
                    closeDepositCustomerModal();
                }
                if (event.key === 'Tab') {
                    const fields = Array.from(modal.querySelectorAll('button, input, select, textarea')).filter(el => !el.disabled);
                    const first = fields[0];
                    const last = fields[fields.length - 1];
                    if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
                    else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
                }
            });
        }
        customerModalReturnFocus = document.activeElement;
        modal.style.display = 'flex';
        modal.classList.add('is-open');
        form.querySelector('input')?.focus();
    }

    function closeDepositTransactionModal() {
        const modal = document.getElementById('depositTransactionModal');
        if (!modal) return;
        modal.style.display = 'none';
        modal.classList.remove('is-open');
        transactionModalReturnFocus?.focus();
    }

    function openDepositTransactionModal() {
        const form = rootById('depositTransactionForm');
        if (!form) return;
        let modal = document.getElementById('depositTransactionModal');
        if (!modal) {
            modal = document.createElement('div');
            modal.id = 'depositTransactionModal';
            modal.className = 'modal';
            modal.setAttribute('role', 'dialog');
            modal.setAttribute('aria-modal', 'true');
            modal.setAttribute('aria-labelledby', 'depositTransactionTitle');
            modal.innerHTML = `
                <div class="modal-content deposit-transaction-shell">
                    <div class="deposit-transaction-header">
                        <h2 id="depositTransactionTitle">Add Transaction</h2>
                        <button type="button" aria-label="Close transaction" data-transaction-close>&times;</button>
                    </div>
                    <div class="deposit-transaction-body"></div>
                </div>`;
            document.body.appendChild(modal);
            modal.querySelector('.deposit-transaction-body').appendChild(form);
            modal.querySelector('[data-transaction-close]').addEventListener('click', closeDepositTransactionModal);
            modal.addEventListener('click', event => {
                if (event.target === modal) closeDepositTransactionModal();
            });
            modal.addEventListener('keydown', event => {
                if (event.key === 'Escape') {
                    event.stopPropagation();
                    closeDepositTransactionModal();
                }
                if (event.key === 'Tab') {
                    const fields = Array.from(modal.querySelectorAll('button, input, select, textarea')).filter(el => !el.disabled);
                    const first = fields[0];
                    const last = fields[fields.length - 1];
                    if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
                    else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
                }
            });
        }
        transactionModalReturnFocus = document.activeElement;
        setTransactionDateDefault();
        modal.style.display = 'flex';
        modal.classList.add('is-open');
        form.querySelector('select, input')?.focus();
    }

    function openDepositStatementModal(customerId) {
        const modal = ensureDepositStatementModal();
        const body = rootById('depositStatementBody');
        const title = rootById('depositStatementTitle');
        if (!modal || !body) return;

        const customer = depositCustomers.find(row => String(row.id) === String(customerId));
        if (!customer) {
            body.innerHTML = '<div class="deposit-empty">Customer record could not be found.</div>';
            if (title) title.textContent = 'Customer Statement';
        } else {
            if (title) title.textContent = 'Account Statement';
            body.innerHTML = renderCustomerStatement(customer);
        }

        modal.style.display = 'flex';
        modal.classList.add('is-open');
    }

    function ensureDepositStatementModal() {
        let modal = rootById('depositStatementModal');
        if (modal) return modal;
        const wrapper = document.createElement('div');
        wrapper.innerHTML = `
            <div id="depositStatementModal" class="modal">
                <div class="modal-content deposit-statement-shell">
                    <div class="modal-header">
                        <h2 id="depositStatementTitle">Customer Statement</h2>
                        <button type="button" class="close-modal" data-close="depositStatementModal" aria-label="Close statement">&times;</button>
                    </div>
                    <div class="modal-body deposit-statement-body" id="depositStatementBody">
                        <div class="deposit-empty">Select a customer to view their statement.</div>
                    </div>
                </div>
            </div>
        `;
        modal = wrapper.firstElementChild;
        document.body.appendChild(modal);
        modal.querySelectorAll('[data-close="depositStatementModal"]').forEach(button => {
            button.addEventListener('click', () => {
                modal.style.display = 'none';
                modal.classList.remove('is-open');
            });
        });
        return modal;
    }

    function renderCustomerStatement(customer) {
        const rows = getCustomerStatementRows(customer.id);
        const approvedRows = rows.filter(isApprovedDepositTransaction);
        const totals = approvedRows.reduce((summary, row) => {
            const amount = Number(row.amount || 0);
            if (String(row.transaction_type || '').toLowerCase() === 'withdrawal') {
                summary.debits += amount;
            } else {
                summary.credits += amount;
            }
            summary.balance = summary.credits - summary.debits;
            return summary;
        }, { credits: 0, debits: 0, balance: 0 });

        const meta = formatCustomerMeta(customer);
        return `
            <section class="statement-account" aria-label="Customer details">
                    <span class="statement-eyebrow">Deposit mobilization · Customer account</span>
                    <h3>${escapeDepositHtml(customer.customer_name || 'Customer')}</h3>
                    <div class="statement-muted">${escapeDepositHtml(meta)}</div>
            </section>
            <section class="statement-summary" aria-label="Customer statement summary">
                <div class="statement-summary-card"><span>Total Credit</span><strong class="statement-credit">${formatDepositMoney(totals.credits)}</strong></div>
                <div class="statement-summary-card"><span>Total Debit</span><strong class="statement-debit">${formatDepositMoney(totals.debits)}</strong></div>
                <div class="statement-summary-card"><span>Balance</span><strong>${formatDepositMoney(totals.balance)}</strong></div>
            </section>
            <div class="statement-ledger-heading"><h3>Transaction history</h3><span>${rows.length} transaction${rows.length === 1 ? '' : 's'}</span></div>
            ${rows.length ? renderStatementTable(rows) : '<div class="deposit-empty">No deposits or withdrawals recorded for this customer yet.</div>'}
            <p class="statement-note">Credits are deposits; debits are withdrawals. Totals and running balances include approved transactions only.</p>
        `;
    }

    function renderStatementTable(rows) {
        let balance = 0;
        const bodyRows = rows.map(row => {
            const type = String(row.transaction_type || 'deposit').toLowerCase();
            const amount = Number(row.amount || 0);
            const credit = type === 'withdrawal' ? 0 : amount;
            const debit = type === 'withdrawal' ? amount : 0;
            if (isApprovedDepositTransaction(row)) {
                balance += credit - debit;
            }
            const status = normalizeDepositTransactionStatus(row.status) || 'pending_hr';
            const details = row.details || (type === 'withdrawal' ? 'Withdrawal' : 'Deposit');
            return `
                <tr>
                    <td>${formatDepositDate(row.transaction_date || row.created_at)}</td>
                    <td>
                        <strong>${escapeDepositHtml(details)}</strong>
                        ${status === 'approved' ? '' : `<div class="statement-muted">${escapeDepositHtml(formatDepositStatus(status))}</div>`}
                    </td>
                    <td class="statement-credit">${credit ? formatDepositMoney(credit) : '-'}</td>
                    <td class="statement-debit">${debit ? formatDepositMoney(debit) : '-'}</td>
                    <td>${isApprovedDepositTransaction(row) ? formatDepositMoney(balance) : '-'}</td>
                </tr>
            `;
        }).join('');

        return `
            <div class="statement-table-wrap">
                <table class="statement-table">
                    <colgroup><col style="width:16%"><col style="width:30%"><col style="width:18%"><col style="width:18%"><col style="width:18%"></colgroup>
                    <thead>
                        <tr>
                            <th>Date</th>
                            <th>Description</th>
                            <th>Credit</th>
                            <th>Debit</th>
                            <th>Balance</th>
                        </tr>
                    </thead>
                    <tbody>${bodyRows}</tbody>
                </table>
            </div>
        `;
    }

    function getCustomerStatementRows(customerId) {
        return depositTransactions
            .filter(row => String(row.customer_id || '') === String(customerId || ''))
            .sort(compareDepositStatementRows);
    }

    function compareDepositStatementRows(a, b) {
        const aTime = new Date(a.transaction_date || a.created_at || 0).getTime();
        const bTime = new Date(b.transaction_date || b.created_at || 0).getTime();
        if (aTime !== bTime) return aTime - bTime;
        return String(a.created_at || '').localeCompare(String(b.created_at || ''));
    }

    function activateDepositTab(tabName) {
        const next = ['overview', 'customers', 'transaction', 'records'].includes(tabName) ? tabName : 'overview';
        activeDepositTab = next;

        depositRoot.querySelectorAll?.('[data-deposit-tab]').forEach(button => {
            const active = button.dataset.depositTab === next;
            button.classList.toggle('is-active', active);
            button.setAttribute('aria-selected', active ? 'true' : 'false');
        });
        depositRoot.querySelectorAll?.('[data-deposit-tab-panel]').forEach(panel => {
            panel.classList.toggle('is-active', panel.dataset.depositTabPanel === next);
        });
    }

    async function syncDepositKpiProgress() {
        const targetCount = depositKpiTargets.length;
        setDepositSyncStatus(targetCount
            ? `${targetCount} active deposit target${targetCount > 1 ? 's' : ''} · totals update after HR approval`
            : 'No active deposit KPI assigned');
        renderDepositKpiTargets();
    }

    function isDepositKpiRow(row) {
        const status = String(row.status || 'active').toLowerCase();
        if (['achieved', 'missed', 'closed', 'cancelled'].includes(status)) return false;

        const measurementType = String(row.measurement_type || '').toLowerCase();
        if (measurementType) return measurementType === 'deposits';

        const name = String(row.parameter_name || row.kpi_name || row.name || '').toLowerCase();
        return /(deposit|mobiliz|mobilis|savings|liability)/.test(name);
    }

    function sortDepositKpis(rows) {
        const today = new Date().toISOString().slice(0, 10);
        return [...rows].sort((a, b) => Number(isKpiCurrent(a, today)) - Number(isKpiCurrent(b, today))).reverse();
    }

    function isKpiCurrent(row, today) {
        const start = row.period_start || '';
        const end = row.period_end || '';
        return (!start || start <= today) && (!end || end >= today);
    }

    function calculateKpiTargetTotals(rows = depositKpiTargets) {
        const totals = new Map();
        rows.forEach(row => totals.set(String(row.id), { deposits: 0, withdrawals: 0, net: 0 }));
        const includeLegacyInSingleTarget = rows.length === 1;

        getApprovedDepositTransactions().forEach(row => {
            const targetId = row.kpi_progress_id ? String(row.kpi_progress_id) : '';
            const key = targetId || (includeLegacyInSingleTarget ? String(rows[0].id) : '');
            if (!key || !totals.has(key)) return;
            const current = totals.get(key);
            const amount = Number(row.amount || 0);
            if (String(row.transaction_type || '').toLowerCase() === 'withdrawal') {
                current.withdrawals += amount;
            } else {
                current.deposits += amount;
            }
            current.net = current.deposits - current.withdrawals;
            totals.set(key, current);
        });

        return totals;
    }

    function getCustomerTargetTotal(customerId, kpiTargetId) {
        return getApprovedDepositTransactions().reduce((summary, row) => {
            if (String(row.customer_id || '') !== String(customerId || '')) return summary;
            if (String(row.kpi_progress_id || '') !== String(kpiTargetId || '')) return summary;
            const amount = Number(row.amount || 0);
            if (String(row.transaction_type || '').toLowerCase() === 'withdrawal') {
                summary.withdrawals += amount;
            } else {
                summary.deposits += amount;
            }
            summary.net = summary.deposits - summary.withdrawals;
            return summary;
        }, { deposits: 0, withdrawals: 0, net: 0 });
    }

    function formatDepositKpiLabel(row) {
        const name = row?.parameter_name || 'Deposit KPI';
        const targetValue = row?.target_value ?? row?.default_target;
        const target = targetValue ? `Target ${formatDepositMoney(targetValue)}` : 'No target';
        const period = row?.period_start || row?.period_end
            ? `, ${row?.period_start || 'Any start'} to ${row?.period_end || 'Any end'}`
            : '';
        return `${name} (${target}${period})`;
    }

    function calculateDepositKpiProgress(row, netTotal) {
        const target = Number(row?.target_value ?? row?.default_target);
        const current = Number(netTotal || 0);
        if (!Number.isFinite(target) || target <= 0 || !Number.isFinite(current)) return 0;
        if (String(row?.direction || 'higher_better').toLowerCase() === 'lower_better') {
            return Math.max(0, Math.min(100, Math.round((target / Math.max(current, 1)) * 100)));
        }
        return Math.max(0, Math.min(100, Math.round((current / target) * 100)));
    }

    function formatDepositStatus(status) {
        return String(status || 'active')
            .replace(/_/g, ' ')
            .replace(/\b\w/g, letter => letter.toUpperCase());
    }

    async function updateDepositKpiRow(row, netTotal) {
        const status = resolveDepositKpiStatus(row, netTotal);
        const payload = {
            current_value: String(Number(netTotal || 0)),
            evidence: 'Auto-updated from Deposit Mobilization net total.',
            status,
            submitted_at: status === 'pending_supervisor' ? new Date().toISOString() : null,
            updated_at: new Date().toISOString()
        };
        row.current_value = payload.current_value;
        row.evidence = payload.evidence;
        row.status = payload.status;
        row.updated_at = payload.updated_at;

        let updates = { ...payload };
        for (let attempt = 0; attempt < 7; attempt += 1) {
            const { error } = await supabaseClient
                .from('staff_kpi_progress')
                .update(updates)
                .eq('id', row.id);

            if (!error) return;

            if (error.code === '23514' && /status/i.test(error.message || '') && updates.status === 'pending_supervisor') {
                updates.status = 'submitted';
                continue;
            }

            const missingColumn = getDepositMissingColumnName(error);
            if (missingColumn && Object.prototype.hasOwnProperty.call(updates, missingColumn)) {
                delete updates[missingColumn];
                continue;
            }

            if (Object.prototype.hasOwnProperty.call(updates, 'submitted_at')) {
                delete updates.submitted_at;
                continue;
            }

            throw error;
        }
    }

    function resolveDepositKpiStatus(row, netTotal) {
        const target = Number(row.target_value ?? row.default_target);
        const direction = String(row.direction || 'higher_better').toLowerCase();
        if (!Number.isFinite(target) || target <= 0) return 'active';

        const net = Number(netTotal || 0);
        if (direction === 'lower_better') {
            return net <= target ? 'pending_supervisor' : 'active';
        }
        return net >= target ? 'pending_supervisor' : 'active';
    }

    function getDepositMissingColumnName(error) {
        if (!['PGRST204', '42703'].includes(String(error?.code || ''))) return '';
        const message = String(error?.message || error?.details || '');
        return message.match(/'([^']+)' column/)?.[1]
            || message.match(/column\s+(?:\w+\.)?("?)([a-zA-Z0-9_]+)\1\s+does not exist/i)?.[2]
            || '';
    }

    function isMissingDepositTableError(error) {
        const code = String(error?.code || '').toUpperCase();
        const message = String(error?.message || error?.details || '').toLowerCase();
        return ['PGRST205', '42P01'].includes(code)
            || (message.includes('deposit_customers') && (message.includes('not found') || message.includes('does not exist') || message.includes('schema cache')))
            || (message.includes('deposit_transactions') && (message.includes('not found') || message.includes('does not exist') || message.includes('schema cache')));
    }

    function showDepositSetupNotice() {
        rootById('depositSetupNotice')?.classList.add('show');
    }

    function hideDepositSetupNotice() {
        rootById('depositSetupNotice')?.classList.remove('show');
    }

    function setDepositSyncStatus(message) {
        setText('depositKpiSyncStatus', message);
    }

    function setText(id, value) {
        const el = rootById(id);
        if (el) el.textContent = String(value);
    }

    function setButtonBusy(button, busy, text = '') {
        if (!button) return;
        if (window.uiBusyButton) {
            if (busy) window.uiBusyButton.start(button, text || 'Working...');
            else window.uiBusyButton.stop(button);
            return;
        }
        if (busy) {
            button.dataset.originalText = button.textContent;
            button.textContent = text || 'Working...';
            button.disabled = true;
        } else {
            button.textContent = button.dataset.originalText || button.textContent;
            button.disabled = false;
        }
    }

    function showDepositError(message) {
        if (window.staffShowError) window.staffShowError(message);
        else alert(message);
    }

    function showDepositToast(message, type = 'info') {
        if (window.staffToast) window.staffToast(message, type);
        else if (type === 'error') alert(message);
    }

    async function showDepositSuccessBox(message, title = 'Success') {
        if (window.AppDialog?.success) {
            await window.AppDialog.success(message, { title });
            return;
        }
        showDepositToast(message, 'success');
    }

    function formatDepositMoney(value) {
        return new Intl.NumberFormat('en-NG', {
            style: 'currency',
            currency: 'NGN',
            maximumFractionDigits: 0
        }).format(Number(value || 0));
    }

    function formatDepositDate(value) {
        if (!value) return '-';
        const parsed = new Date(value);
        if (Number.isNaN(parsed.getTime())) return String(value);
        return parsed.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
    }

    function formatCustomerMeta(customer) {
        const parts = [];
        if (customer?.account_number) parts.push(`Acct: ${customer.account_number}`);
        if (customer?.customer_phone) parts.push(`Phone: ${customer.customer_phone}`);
        return parts.join(' | ') || 'No account or phone recorded';
    }

    function escapeDepositHtml(value) {
        return String(value ?? '')
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');
    }

    window.HRHubDepositMobilization = {
        init: initDepositMobilization,
        reload: loadDepositMobilization
    };

    document.addEventListener('DOMContentLoaded', () => {
        if (!document.getElementById('depositCustomerForm')) return;
        initDepositMobilization({ root: document });
    });
})();
