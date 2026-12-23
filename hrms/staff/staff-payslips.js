// staff-payslips.js

function currencyNGN(value) {
    const num = Number(value || 0);
    return `NGN ${num.toLocaleString()}`;
}

function monthName(month) {
    const names = ['January','February','March','April','May','June','July','August','September','October','November','December'];
    return names[(Number(month) || 1) - 1] || '';
}

function setNotice(message, type = 'info') {
    const el = document.getElementById('payslipNotice');
    if (!el) return;

    if (!message) {
        el.style.display = 'none';
        el.innerHTML = '';
        return;
    }

    const bg = type === 'error' ? '#f8d7da' : (type === 'warn' ? '#fff3cd' : '#e7f1ff');
    const color = type === 'error' ? '#721c24' : (type === 'warn' ? '#856404' : '#0b3d91');
    el.style.display = 'block';
    el.style.background = bg;
    el.style.color = color;
    el.style.border = '1px solid rgba(0,0,0,0.05)';
    el.innerHTML = `<p style="margin:0;"><strong>${type === 'error' ? 'Error' : (type === 'warn' ? 'Notice' : 'Info')}:</strong> ${message}</p>`;
}

function getJsPdfConstructor() {
    return window.jspdf?.jsPDF || window.jsPDF || null;
}

function loadPdfScriptOnce(src, key) {
    const existing = document.querySelector(`script[data-pdf-loader="${key}"]`);
    if (existing) {
        if (existing.dataset.loaded === 'true') return Promise.resolve();
        if (existing.dataset.failed === 'true') {
            existing.remove();
        } else {
            return new Promise((resolve, reject) => {
                existing.addEventListener('load', resolve, { once: true });
                existing.addEventListener('error', reject, { once: true });
            });
        }
    }

    return new Promise((resolve, reject) => {
        const script = document.createElement('script');
        script.src = src;
        script.dataset.pdfLoader = key;
        script.onload = () => {
            script.dataset.loaded = 'true';
            resolve();
        };
        script.onerror = () => {
            script.dataset.failed = 'true';
            reject(new Error(`Failed to load ${key}`));
        };
        document.head.appendChild(script);
    });
}

async function ensurePdfRenderLibraries() {
    const loads = [];
    if (typeof window.html2canvas !== 'function') {
        loads.push(loadPdfScriptOnce('https://cdn.jsdelivr.net/npm/html2canvas@1.4.1/dist/html2canvas.min.js', 'html2canvas'));
    }
    if (!getJsPdfConstructor()) {
        loads.push(loadPdfScriptOnce('https://cdn.jsdelivr.net/npm/jspdf@2.5.1/dist/jspdf.umd.min.js', 'jspdf'));
    }

    if (loads.length) await Promise.all(loads);
    if (typeof window.html2canvas !== 'function' || !getJsPdfConstructor()) {
        throw new Error('PDF rendering libraries are not ready.');
    }
}

async function buildA4PdfFromElement(element) {
    if (typeof window.html2canvas !== 'function' || !getJsPdfConstructor()) {
        throw new Error('PDF rendering libraries are not ready.');
    }

    const canvas = await window.html2canvas(element, {
        scale: 2,
        useCORS: true,
        backgroundColor: '#ffffff',
        scrollX: 0,
        scrollY: 0,
        logging: false,
        windowWidth: Math.max(element.scrollWidth || 720, 720),
        windowHeight: Math.max(element.scrollHeight || 1018, 1018)
    });

    const JsPDF = getJsPdfConstructor();
    const pdf = new JsPDF({ unit: 'mm', format: 'a4', orientation: 'portrait' });
    const pageWidth = 210;
    const pageHeight = 297;
    const margin = 8;
    const printableWidth = pageWidth - (margin * 2);
    const printableHeight = pageHeight - (margin * 2);
    const sliceHeight = Math.floor(canvas.width * (printableHeight / printableWidth));
    const pageCanvas = document.createElement('canvas');
    const pageContext = pageCanvas.getContext('2d');
    pageCanvas.width = canvas.width;

    let sourceY = 0;
    let pageIndex = 0;
    while (sourceY < canvas.height) {
        const currentSliceHeight = Math.min(sliceHeight, canvas.height - sourceY);
        pageCanvas.height = currentSliceHeight;
        pageContext.clearRect(0, 0, pageCanvas.width, pageCanvas.height);
        pageContext.drawImage(canvas, 0, sourceY, canvas.width, currentSliceHeight, 0, 0, canvas.width, currentSliceHeight);

        if (pageIndex > 0) pdf.addPage();
        const imageHeight = currentSliceHeight * printableWidth / canvas.width;
        pdf.addImage(pageCanvas.toDataURL('image/jpeg', 0.98), 'JPEG', margin, margin, printableWidth, imageHeight);

        sourceY += currentSliceHeight;
        pageIndex += 1;
    }

    return pdf;
}

async function savePdf(pdf, filename) {
    if (typeof window.showSaveFilePicker === 'function') {
        const blob = pdf.output('blob');
        const handle = await window.showSaveFilePicker({
            suggestedName: filename,
            types: [{ description: 'PDF Document', accept: { 'application/pdf': ['.pdf'] } }]
        });
        const writable = await handle.createWritable();
        await writable.write(blob);
        await writable.close();
    } else {
        pdf.save(filename);
    }
}

function renderPdfTemplate({ staff, companyName, periodText, generatedAt, basic, allowances, deductions, netPay, items }) {
    document.getElementById('pdfCompanyName').textContent = companyName || 'Company';
    document.getElementById('pdfPeriod').textContent = periodText;
    document.getElementById('pdfName').textContent = staff?.name || 'Staff';
    document.getElementById('pdfEmail').textContent = staff?.email || '';
    document.getElementById('pdfRole').textContent = staff?.role || 'Employee';
    document.getElementById('pdfEmployeeId').textContent = staff?.employee_id || staff?.staff_number || 'N/A';
    document.getElementById('pdfAccountNumber').textContent = staff?.account_number || 'N/A';

    document.getElementById('pdfBasic').textContent = currencyNGN(basic);
    document.getElementById('pdfAllow').textContent = currencyNGN(allowances);
    document.getElementById('pdfDeduct').textContent = currencyNGN(deductions);
    document.getElementById('pdfNet').textContent = currencyNGN(netPay);
    const netLarge = document.getElementById('pdfNetLarge');
    if (netLarge) netLarge.textContent = currencyNGN(netPay);
    document.getElementById('pdfGeneratedAt').textContent = generatedAt ? new Date(generatedAt).toLocaleString() : new Date().toLocaleString();

    const earningsBody = document.getElementById('pdfEarningsBody');
    const deductionsBody = document.getElementById('pdfDeductionsBody');

    const safeItems = Array.isArray(items) ? items : [];
    const earnings = safeItems.filter(i => i.type === 'allowance');
    const deducs = safeItems.filter(i => i.type === 'deduction');

    if (earningsBody) {
        earningsBody.innerHTML = (earnings.length ? earnings : [{ name: 'Basic Salary', calculation: 'Fixed', amount: basic }]).map(i => `
            <tr>
                <td style="padding: 9px 10px; border-bottom:1px solid #e7eef8; font-size:10.5px; color:#1f2937; overflow-wrap:anywhere;"><strong>${i.name}</strong></td>
                <td style="padding: 9px 10px; border-bottom:1px solid #e7eef8; text-align:right; font-size:10.5px; color:#0f172a; font-weight:800; overflow-wrap:anywhere;">${currencyNGN(i.amount)}</td>
            </tr>
        `).join('');
    }

    if (deductionsBody) {
        deductionsBody.innerHTML = (deducs.length ? deducs : [{ name: '-', calculation: '', amount: 0 }]).map(i => `
            <tr>
                <td style="padding: 9px 10px; border-bottom:1px solid #e7eef8; font-size:10.5px; color:#1f2937; overflow-wrap:anywhere;"><strong>${i.name}</strong></td>
                <td style="padding: 9px 10px; border-bottom:1px solid #e7eef8; text-align:right; font-size:10.5px; color:#0f172a; font-weight:800; overflow-wrap:anywhere;">${currencyNGN(i.amount)}</td>
            </tr>
        `).join('');
    }
}

async function downloadPdf(periodText) {
    const el = document.getElementById('payslipPdf');
    if (!el) return;

    try {
        await ensurePdfRenderLibraries();
    } catch (error) {
        console.error('PDF library load error:', error);
        setNotice('PDF library failed to load. Check your internet connection and reload the page.', 'error');
        return;
    }

    setNotice('Generating PDF...', 'info');

    const filename = `Payslip-${periodText.replace(/\s+/g, '-')}.pdf`;

    // html2canvas can render blank when parent/page uses CSS zoom or offscreen nodes.
    // Render a visible clone with zoom reset, then remove it.
    const clone = el.cloneNode(true);
    clone.id = 'payslipPdfClone';
    clone.classList.remove('pdf-template');
    clone.style.position = 'relative';
    clone.style.left = 'auto';
    clone.style.top = 'auto';
    clone.style.width = '720px';
    clone.style.maxWidth = '720px';
    clone.style.margin = '12px auto';
    clone.style.background = '#ffffff';
    clone.style.zIndex = '10001';
    clone.style.pointerEvents = 'none';
    clone.style.opacity = '1';
    clone.style.visibility = 'visible';
    clone.style.transform = 'none';
    clone.style.zoom = '1';

    const host = document.createElement('div');
    host.id = 'payslipPdfHost';
    host.style.position = 'fixed';
    host.style.inset = '0';
    host.style.zIndex = '10000';
    host.style.background = '#ffffff';
    host.style.overflow = 'auto';
    host.style.padding = '8px';
    host.style.pointerEvents = 'none';
    host.appendChild(clone);
    document.body.appendChild(host);

    const originalHtmlZoom = document.documentElement.style.zoom;
    const originalBodyZoom = document.body.style.zoom;
    document.documentElement.style.zoom = '1';
    document.body.style.zoom = '1';

    try {
        await new Promise(requestAnimationFrame);
        await new Promise(requestAnimationFrame);
        await new Promise(requestAnimationFrame);
        const pdf = await buildA4PdfFromElement(clone);
        await savePdf(pdf, filename);
        setNotice('', 'info');
    } catch (err) {
        if (err && err.name === 'AbortError') {
            setNotice('Save cancelled.', 'warn');
            return;
        }
        console.error('PDF generation error:', err);
        setNotice('Failed to generate PDF. Please refresh the page and try again.', 'error');
    } finally {
        document.documentElement.style.zoom = originalHtmlZoom || '';
        document.body.style.zoom = originalBodyZoom || '';
        try { host.remove(); } catch {}
    }
}

async function loadStoredPayslipsByMonth(staff, year) {
    try {
        const { data, error } = await supabaseClient
            .from('payslips')
            .select('*')
            .eq('staff_id', staff.id)
            .eq('year', year)
            .order('month', { ascending: true });

        if (error) throw error;

        const map = new Map();
        (data || []).forEach(slip => map.set(Number(slip.month), slip));
        return map;
    } catch (err) {
        console.error('Payslips year fetch failed:', err);
        setNotice(staffFormatSupabaseConnectionError(err), 'error');
        return new Map();
    }
}

function renderMonthsTable({ staff, year, slipsByMonth }) {
    const tbody = document.getElementById('payslipMonthsBody');
    if (!tbody) return;

    const slips = Array.from(slipsByMonth.values()).sort((a, b) => Number(a.month) - Number(b.month));
    if (!slips.length) {
        tbody.innerHTML = `<tr><td colspan="7" class="loading-message">No payslips generated for ${year} yet.</td></tr>`;
        document.getElementById('basicSalary').textContent = currencyNGN(staff.salary || 0);
        document.getElementById('totalAllowances').textContent = currencyNGN(0);
        document.getElementById('totalDeductions').textContent = currencyNGN(0);
        document.getElementById('netPay').textContent = currencyNGN(0);
        setNotice('No official payslips found for this year yet. Ask HR to run payroll.', 'warn');
        return;
    }

    const perMonthCache = new Map();
    tbody.innerHTML = slips.map(slip => {
        const m = Number(slip.month);
        perMonthCache.set(m, { slip, isOfficial: true, month: m, year });
        return `
            <tr>
                <td><strong>${monthName(m)}</strong></td>
                <td>${currencyNGN(slip.basic_salary ?? staff.salary ?? 0)}</td>
                <td>${currencyNGN(slip.allowances_total ?? 0)}</td>
                <td>${currencyNGN(slip.deductions_total ?? 0)}</td>
                <td><strong>${currencyNGN(slip.net_pay ?? 0)}</strong></td>
                <td><span class="status approved">Official</span></td>
                <td style="white-space:nowrap;">
                    <button class="btn btn-secondary btn-sm" data-action="view" data-month="${m}">View</button>
                    <button class="btn btn-primary btn-sm" data-action="pdf" data-month="${m}">PDF</button>
                </td>
            </tr>
        `;
    }).join('');

    const onAction = async (e) => {
        const btn = e.target?.closest('button[data-action]');
        if (!btn) return;
        const month = Number(btn.getAttribute('data-month'));
        const action = btn.getAttribute('data-action');
        const data = perMonthCache.get(month);
        if (!data) return;

        if (action === 'view') {
            await openPayslipModal({ staff, ...data });
        } else if (action === 'pdf') {
            await downloadPayslipForMonth({ staff, ...data });
        }
    };

    tbody.onclick = onAction;

    // Default selection: update the cards at the top for the latest official payslip.
    const last = slips[slips.length - 1];
    setTopCardsFromSlip(last, true);
    setNotice('', 'info');
}

function setTopCardsFromSlip(slip, isOfficial) {
    const basic = Number(slip.basic_salary ?? slip.basic ?? 0);
    const allowances = Number(slip.allowances_total ?? 0);
    const deductions = Number(slip.deductions_total ?? 0);
    const netPay = Number(slip.net_pay ?? 0);

    document.getElementById('basicSalary').textContent = currencyNGN(basic);
    document.getElementById('totalAllowances').textContent = currencyNGN(allowances);
    document.getElementById('totalDeductions').textContent = currencyNGN(deductions);
    document.getElementById('netPay').textContent = currencyNGN(netPay);
    const label = document.querySelector('#netPay')?.closest('.stat-details')?.querySelector('.stat-label');
    if (label) label.textContent = isOfficial ? 'official' : 'estimate';
}

async function openPayslipModal({ staff, slip, isOfficial, month, year }) {
    const modal = document.getElementById('payslipModal');
    if (!modal) return;

    const title = document.getElementById('payslipModalTitle');
    const status = document.getElementById('payslipModalStatus');
    const preview = document.getElementById('payslipPreview');
    const downloadBtn = document.getElementById('modalDownloadPdfBtn');

    const periodText = `${monthName(month)} ${year}`;

    if (title) title.textContent = `Payslip — ${periodText}`;
    if (status) status.textContent = 'Official payslip (generated by HR)';

    setTopCardsFromSlip(slip, isOfficial);

    const items = Array.isArray(slip.line_items) ? slip.line_items : [];
    const basic = Number(slip.basic_salary ?? slip.basic ?? staff.salary ?? 0);
    const allowances = Number(slip.allowances_total ?? 0);
    const deductions = Number(slip.deductions_total ?? 0);
    const netPay = Number(slip.net_pay ?? 0);
    const generatedAt = slip.generated_at || null;
    const companyName = staffLoadOrganizationName
        ? await staffLoadOrganizationName(staff?.organization_id)
        : 'Company';

    renderPdfTemplate({
        staff,
        companyName,
        periodText,
        generatedAt,
        basic,
        allowances,
        deductions,
        netPay,
        items: items.length ? items : [{ name: 'Basic Salary', type: 'allowance', calculation: 'Fixed', amount: basic }]
    });

    if (preview) {
        preview.innerHTML = '';
        const src = document.querySelector('#payslipPdf > div');
        if (src) {
            const clone = src.cloneNode(true);
            clone.querySelectorAll('[id]').forEach(el => el.removeAttribute('id'));
            clone.style.width = '720px';
            clone.style.maxWidth = '720px';
            clone.style.zoom = '0.78';
            clone.style.margin = '0 auto';
            preview.appendChild(clone);
        }
    }

    downloadBtn.onclick = async () => {
        await downloadPayslipForMonth({ staff, slip, isOfficial, month, year });
    };

    modal.style.display = 'block';
    modal.classList.add('is-open');
}

window.openLatestPayslip = async function () {
    const staff = await staffBootstrap();
    if (!staff) return;

    const now = new Date();
    const yearInput = document.getElementById('payslipYear');
    const year = yearInput ? parseInt(yearInput.value, 10) || now.getFullYear() : now.getFullYear();

    const slipsByMonth = await loadStoredPayslipsByMonth(staff, year);
    const slips = Array.from(slipsByMonth.values()).sort((a, b) => Number(b.month) - Number(a.month));
    if (!slips.length) {
        setNotice('No payslips found for this year.', 'warn');
        return;
    }

    const latest = slips[0];
    await openPayslipModal({ staff, slip: latest.slip ?? latest, isOfficial: latest.isOfficial, month: latest.month, year });
};

async function downloadPayslipForMonth({ staff, slip, isOfficial, month, year }) {
    const periodText = `${monthName(month)} ${year}`;
    const items = Array.isArray(slip.line_items) ? slip.line_items : [];

    const basic = Number(slip.basic_salary ?? slip.basic ?? staff.salary ?? 0);
    const allowances = Number(slip.allowances_total ?? 0);
    const deductions = Number(slip.deductions_total ?? 0);
    const netPay = Number(slip.net_pay ?? 0);
    const generatedAt = slip.generated_at || null;

    const companyName = staffLoadOrganizationName
        ? await staffLoadOrganizationName(staff?.organization_id)
        : 'Company';

    renderPdfTemplate({
        staff,
        companyName,
        periodText,
        generatedAt,
        basic,
        allowances,
        deductions,
        netPay,
        items: items.length ? items : [{ name: 'Basic Salary', type: 'allowance', calculation: 'Fixed', amount: basic }]
    });

    await downloadPdf(periodText);
    setNotice('', 'info');
}

document.addEventListener('DOMContentLoaded', async () => {
    try {
        const staff = await staffBootstrap();
        if (!staff) return;

        const now = new Date();
        const defaultYear = now.getFullYear();
        const defaultMonth = now.getMonth() + 1;

        const yearInput = document.getElementById('payslipYear');
        const refreshBtn = document.getElementById('refreshPayslipBtn');

        yearInput.value = String(defaultYear);

        async function refresh() {
            try {
                setNotice('', 'info');
                const year = parseInt(yearInput.value, 10) || defaultYear;

                const tbody = document.getElementById('payslipMonthsBody');
                if (tbody) tbody.innerHTML = '<tr><td colspan="7" class="loading-message">Loading...</td></tr>';

                const slipsByMonth = await loadStoredPayslipsByMonth(staff, year);
                renderMonthsTable({ staff, year, slipsByMonth });
            } catch (err) {
                console.error('Payslip refresh error:', err);
                setNotice(staffFormatSupabaseConnectionError(err), 'error');
            }
        }

        refreshBtn?.addEventListener('click', refresh);
        yearInput?.addEventListener('change', refresh);

        await refresh();

        const params = new URLSearchParams(window.location.search);
        if (params.get('open') === 'latest') {
            await window.openLatestPayslip();
        }
    } catch (err) {
        console.error('Payslip init error:', err);
        staffShowError('Failed to load payslip.');
    }
});
