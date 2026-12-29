/* Organisation-scoped, read-only appraisal reporting. */
(() => {
  'use strict';
  const headings = ['Staff ID', 'Name', 'Cycle', 'Status', 'Self assessment /100', 'Self comments', 'Supervisor assessment /100', 'Supervisor comments', 'Aggregate /100'];
  let records = [], visible = [], loading = false;
  const appraisalIds = new WeakMap();
  const panel = document.getElementById('reportPanel'), inline = !!panel;
  const dialog = panel || document.createElement('dialog');
  dialog.id = 'appraisalReport';
  dialog.setAttribute('aria-labelledby', 'reportTitle');
  dialog.innerHTML = `<style>
    #appraisalReport{width:min(1400px,96vw);height:min(86vh,900px);max-height:92vh;margin:auto;padding:0;border:0;border-radius:18px;color:#183d2b;background:#fff;box-shadow:0 30px 80px rgba(16,43,36,.35);overflow:hidden}
    #appraisalReport[open]{display:flex;flex-direction:column;animation:rptIn .22s ease}
    @keyframes rptIn{from{opacity:0;transform:translateY(12px) scale(.985)}to{opacity:1;transform:none}}
    #appraisalReport::backdrop{background:rgba(16,43,36,.55);backdrop-filter:blur(3px)}
    #appraisalReport header{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:18px 24px;background:linear-gradient(120deg,#14532d,#1f7a4d);color:#fff;margin:0}
    #appraisalReport h2{margin:0;font-size:20px;font-weight:700;color:#fff}
    #appraisalReport #reportClose{width:36px;height:36px;padding:0;border:0;border-radius:50%;background:rgba(255,255,255,.18);color:#fff;font-size:22px;line-height:1;cursor:pointer}
    #appraisalReport #reportClose:hover{background:rgba(255,255,255,.32)}
    #appraisalReport .report-note{margin:0;padding:12px 24px 0;font-size:13px;color:#516959}
    #appraisalReport .report-tools{display:flex;gap:12px;align-items:flex-end;flex-wrap:wrap;padding:14px 24px;border-bottom:1px solid #e3ebe5;margin:0}
    #appraisalReport .report-tools label{display:grid;gap:5px;font-size:12px;font-weight:600;color:#3d5a49}
    #appraisalReport input,#appraisalReport select{height:38px;padding:0 10px;border:1px solid #ccd9d1;border-radius:8px;background:#fff;font:inherit;min-width:170px}
    #appraisalReport input:focus,#appraisalReport select:focus{outline:2px solid #86c7a3;border-color:#1f7a4d}
    #appraisalReport .report-tools .btn{height:38px;padding:0 16px;border-radius:8px;font-weight:600}
    #appraisalReport .report-tools #reportRefresh{margin-left:auto}
    #appraisalReport .report-tools .btn:disabled{opacity:.45;cursor:not-allowed}
    #appraisalReport #reportMessage{margin:0;padding:10px 24px;font-size:13px;color:#516959;background:#f6faf7}
    #appraisalReport .report-scroll{flex:1;min-height:0;overflow:auto;padding:0 24px 20px}
    #appraisalReport table{border-collapse:separate;border-spacing:0;width:100%;min-width:1200px;font-size:12.5px}
    #appraisalReport th,#appraisalReport td{padding:11px 12px;border-bottom:1px solid #e8eee9;vertical-align:top;text-align:left;white-space:pre-wrap;overflow-wrap:anywhere;min-width:90px;max-width:280px}
    #appraisalReport th{position:sticky;top:0;z-index:1;background:#edf4ef;color:#14532d;font-size:11.5px;text-transform:uppercase;letter-spacing:.04em;border-bottom:2px solid #cfe0d5}
    #appraisalReport tbody tr:nth-child(even){background:#fafcfb}
    #appraisalReport tbody tr:hover{background:#eef6f1}
    #appraisalReport td:nth-child(4){text-transform:capitalize;font-weight:600}
    #appraisalReport td:nth-child(9),#appraisalReport td:nth-child(5),#appraisalReport td:nth-child(7){font-weight:700;color:#14532d;white-space:nowrap}
    #appraisalReport.report-inline{height:auto;max-height:none;width:100%;border:1px solid #dde7e0;border-radius:16px;box-shadow:none;display:flex;flex-direction:column;overflow:hidden}#appraisalReport.report-inline header{display:none}#appraisalReport.report-inline .report-scroll{max-height:62vh}
    @media(max-width:700px){#appraisalReport{width:100vw;height:100vh;max-height:100vh;border-radius:0}#appraisalReport .report-tools #reportRefresh{margin-left:0}#appraisalReport input,#appraisalReport select{min-width:0;width:100%}#appraisalReport .report-tools label{flex:1 1 100%}}
  </style><header><h2 id="reportTitle">Performance report</h2><button type="button" id="reportClose" aria-label="Close">&times;</button></header>
  <p class="report-note">Only in-progress staff appraisals are shown. Completed appraisals are available in the quarterly overview. Scores are out of 100. Aggregate = (self assessment + supervisor assessment) / 2. It is pending until both scores are available. Exports include all rows matching these filters.</p>
  <div class="report-tools"><label>Staff name or ID<input id="reportSearch" type="search" placeholder="Search staff"></label><label>Cycle<select id="reportCycle"><option value="">All cycles</option></select></label><label>Status<select id="reportStatus"><option value="">All in-progress statuses</option></select></label><button id="reportRefresh" class="btn btn-secondary">Refresh</button><button id="reportPdf" class="btn btn-secondary" disabled>Export PDF</button><button id="reportXls" class="btn btn-secondary" disabled>Export Excel</button></div>
  <p id="reportMessage" role="status"></p><div class="report-scroll"><table><thead><tr></tr></thead><tbody id="reportRows"></tbody></table></div>`;
  if (!inline) { document.body.append(dialog); dialog.addEventListener('click', e => { if (e.target === dialog) dialog.close(); }); } else dialog.classList.add('report-inline');
  const $ = id => dialog.querySelector('#' + id);
  headings.forEach(text => { const th = document.createElement('th'); th.scope = 'col'; th.textContent = text; dialog.querySelector('thead tr').append(th); });
  const actionHeading = document.createElement('th'); actionHeading.scope = 'col'; actionHeading.textContent = 'Actions'; dialog.querySelector('thead tr').append(actionHeading);
  function comments(overall, ratings) {
    return [overall, ...(Array.isArray(ratings) ? ratings : []).filter(row => row.comments).map(row => `${row.parameter || 'Assessment'}: ${row.comments}`)].filter(Boolean).join('\n') || '—';
  }
  function score(value) { return value === null || value === undefined || value === '' || !Number.isFinite(Number(value)) ? 'Pending' : Number((Number(value) * 20).toFixed(2)); }
  function reportRow(appraisal, staff) {
    const quarter = getAppraisalQuarter(appraisal);
    const self = averageScoreFromRows(appraisal.self_rating);
    const supervisor = averageScoreFromRows(appraisal.supervisor_rating);
    const aggregate = self === null || supervisor === null ? null : (self + supervisor) / 2;
    const cells = [String(staff.staff_number || staff.employee_id || staff.id), staff.name || [staff.other_names, staff.surname].filter(Boolean).join(' ') || 'Unnamed staff', quarter ? `Q${quarter.quarter} ${quarter.year}` : 'Unspecified', String(appraisal.status || 'pending').replaceAll('_', ' '), score(self), comments(appraisal.self_comments, appraisal.self_rating), score(supervisor), comments(appraisal.supervisor_comments, appraisal.supervisor_rating), score(aggregate)];
    appraisalIds.set(cells, appraisal.id);
    return cells;
  }
  async function allRows(query) {
    const result = [];
    for (let offset = 0;; offset += 500) {
      const { data, error } = await query().range(offset, offset + 499);
      if (error) throw error;
      result.push(...(data || []));
      if (!data || data.length < 500) return result;
    }
  }
  function options(id, values) {
    const select = $(id), previous = select.value;
    while (select.options.length > 1) select.remove(1);
    [...new Set(values)].sort().forEach(value => select.add(new Option(value, value)));
    if ([...select.options].some(option => option.value === previous)) select.value = previous;
  }
  function render() {
    const search = $('reportSearch').value.trim().toLowerCase();
    visible = records.filter(row => (!search || (row[0] + ' ' + row[1]).toLowerCase().includes(search)) && (!$('reportCycle').value || row[2] === $('reportCycle').value) && (!$('reportStatus').value || row[3] === $('reportStatus').value));
    const body = $('reportRows'); body.replaceChildren();
    const fragment = document.createDocumentFragment();
    visible.forEach(row => { const tr = document.createElement('tr'); row.forEach(value => { const td = document.createElement('td'); td.textContent = value; tr.append(td); });
      const action = document.createElement('td'), button = document.createElement('button');
      button.type = 'button'; button.className = 'btn btn-secondary'; button.textContent = 'View';
      button.setAttribute('aria-label', `View appraisal for ${row[1]}`);
      button.addEventListener('click', async () => {
        button.disabled = true;
        const restore = !inline && dialog.open;
        try {
          if (typeof window.viewAppraisal !== 'function') throw new Error('Appraisal details are unavailable. Refresh and try again.');
          if (restore) dialog.close();
          await window.viewAppraisal(appraisalIds.get(row));
          const detail = document.getElementById('viewAppraisalModal');
          if (restore && detail) {
            const observer = new MutationObserver(() => {
              if (detail.style.display !== 'none') return;
              observer.disconnect(); openReport(); button.focus();
            });
            observer.observe(detail, {attributes:true,attributeFilter:['style']});
          } else if (restore) openReport();
        } catch (error) { if (restore) openReport(); $('reportMessage').textContent = error.message || 'Unable to open appraisal details.'; }
        finally { button.disabled = false; }
      });
      action.append(button); tr.append(action); fragment.append(tr); });
    body.append(fragment);
    $('reportMessage').textContent = `${visible.length} of ${records.length} appraisals${visible.length ? '' : ' — no matching appraisals'}.`;
    $('reportPdf').disabled = $('reportXls').disabled = loading || !visible.length;
  }
  async function load() {
    if (loading) return;
    if (typeof currentOrg === 'undefined' || !currentOrg) { $('reportMessage').textContent = 'Your HR profile is still loading. Click Refresh in a moment.'; return; }
    loading = true; records = []; render(); $('reportMessage').textContent = 'Loading all appraisals…'; $('reportRefresh').disabled = true;
    try {
      const org = currentOrg;
      const staff = await allRows(() => supabaseClient.from('staff').select('*').eq('organization_id', org).order('id', { ascending: true }));
      const mapped = new Map(staff.map(row => [String(row.id), row]));
      const result = [];
      for (let i = 0; i < staff.length; i += 25) {
        const ids = staff.slice(i, i + 25).map(row => row.id);
        const appraisals = await allRows(() => supabaseClient.from('appraisals').select('*').in('staff_id', ids).order('id', { ascending: true }));
        appraisals.forEach(row => { const person = mapped.get(String(row.staff_id)); if (person && normalizeAppraisalStatus(row.status) !== 'completed' && !['cancelled', 'canceled'].includes(String(row.status || '').trim().toLowerCase())) result.push(reportRow(row, person)); });
      }
      if (currentOrg !== org) throw new Error('Organisation changed. Refresh the report.');
      records = result.sort((a, b) => a[1].localeCompare(b[1]) || a[2].localeCompare(b[2]));
      options('reportCycle', records.map(row => row[2])); options('reportStatus', records.map(row => row[3]));
      loading = false; render();
    } catch (error) { $('reportMessage').textContent = 'Unable to load the complete report. ' + (error.message || 'Please retry.'); }
    finally { loading = false; $('reportRefresh').disabled = false; }
  }
  function exportXls() {
    try {
      if (!window.XLSX) throw new Error('Excel export could not load. Check your connection and reload the page.');
      const workbook = XLSX.utils.book_new();
      const cycle = $('reportCycle').value || 'All cycles', status = $('reportStatus').value || 'All in-progress statuses';
      const generated = new Date().toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' });
      const widths = [16, 28, 16, 20, 16, 55, 20, 55, 16], headerRow = 4, lastCol = headings.length - 1;
      workbook.Props = { Title: 'Performance report', Author: 'Human Resources' };
      // Split to stay under the per-sheet row limit. Strings stay text (IDs and comments
      // beginning with = are never converted to spreadsheet formulas).
      for (let offset = 0; offset < visible.length; offset += 65530) {
        const data = [
          ['HUMAN RESOURCES | PERFORMANCE REPORT'],
          [`Cycle: ${cycle} | Status: ${status} | Generated ${generated}`],
          [`${visible.length} appraisals | Scores out of 100 | Aggregate = (self + supervisor) / 2`],
          [],
          headings,
          ...visible.slice(offset, offset + 65530)
        ];
        const sheet = XLSX.utils.aoa_to_sheet(data);
        sheet['!cols'] = widths.map(wch => ({ wch }));
        sheet['!merges'] = [0, 1, 2].map(r => ({ s: { r, c: 0 }, e: { r, c: lastCol } }));
        sheet['!autofilter'] = { ref: `A${headerRow + 1}:I${data.length}` };
        sheet['!rows'] = data.map((row, r) => {
          if (r === 0) return { hpt: 34 };
          if (r < 3) return { hpt: 20 };
          if (r === 3) return { hpt: 8 };
          if (r === headerRow) return { hpt: 30 };
          const lines = Math.max(1, ...row.map((value, c) => String(value).split('\n').reduce((n, line) => n + Math.max(1, Math.ceil(line.length / (widths[c] * 1.1))), 0)));
          return { hpt: Math.min(300, Math.max(22, lines * 14 + 8)) };
        });
        for (let r = 0; r < data.length; r++) {
          for (let c = 0; c <= lastCol; c++) {
            const key = XLSX.utils.encode_cell({ r, c });
            const cell = sheet[key] || (sheet[key] = { t: 's', v: '' });
            const isTitle = r === 0, isHeader = r === headerRow, isBody = r > headerRow;
            const centered = isHeader || (isBody && [4, 6, 8].includes(c));
            cell.s = {
              font: { name: 'Calibri', sz: isTitle ? 16 : 10, bold: isTitle || isHeader || (isBody && c === 8), color: { rgb: isHeader ? 'FFFFFF' : isBody && c === 8 ? '14643C' : '243C30' } },
              fill: { fgColor: { rgb: isHeader ? '14643C' : r < 3 ? 'EAF4ED' : r % 2 === 0 ? 'F4F8F5' : 'FFFFFF' } },
              alignment: { vertical: 'center', horizontal: centered ? 'center' : 'left', wrapText: true },
              border: isBody ? { bottom: { style: 'thin', color: { rgb: 'DBE6DF' } } } : {}
            };
            if (isBody && typeof cell.v === 'number') cell.z = '0.##';
          }
        }
        XLSX.utils.book_append_sheet(workbook, sheet, 'Appraisals ' + (Math.floor(offset / 65530) + 1));
      }
      const slug = $('reportCycle').value ? '-' + $('reportCycle').value.replace(/[^\w]+/g, '-') : '';
      XLSX.writeFile(workbook, `Performance-report${slug}.xlsx`, { bookType: 'xlsx' });
    } catch (error) { $('reportMessage').textContent = error.message; }
  }
  function exportPdf() {
    try {
      if (!window.jspdf) throw new Error('PDF export could not load. Reload the page.');
      const pdf = new window.jspdf.jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a3' });
      const widths = [29, 44, 26, 33, 30, 68, 34, 68, 32], left = 12, bottom = 280, lineHeight = 4;
      let y;
      function pageHeader() {
        pdf.setFontSize(15); pdf.text('HR appraisal report', left, 14);
        pdf.setFontSize(9); pdf.text(`${visible.length} appraisals | Cycle: ${$('reportCycle').value || 'All'} | Status: ${$('reportStatus').value || 'All'} | Scores /100`, left, 21);
        pdf.setFontSize(8); y = 27;
        let x = left; headings.forEach((heading, i) => { pdf.setFillColor(237, 244, 239); pdf.rect(x, y, widths[i], 14, 'FD'); pdf.text(pdf.splitTextToSize(heading, widths[i] - 4), x + 2, y + 4); x += widths[i]; }); y += 14;
      }
      pageHeader();
      visible.forEach(row => {
        const lines = row.map((cell, i) => pdf.splitTextToSize(String(cell), widths[i] - 4));
        const length = Math.max(...lines.map(cell => cell.length));
        for (let offset = 0; offset < length;) {
          let available = Math.floor((bottom - y - 4) / lineHeight);
          if (available < 1) { pdf.addPage(); pageHeader(); available = Math.floor((bottom - y - 4) / lineHeight); }
          const count = Math.min(available, length - offset), height = count * lineHeight + 4;
          let x = left;
          lines.forEach((cell, i) => { pdf.rect(x, y, widths[i], height); const part = cell.slice(offset, offset + count); if (part.length) pdf.text(part, x + 2, y + 4, { lineHeightFactor: 1.42 }); x += widths[i]; });
          y += height; offset += count;
        }
      });
      for (let page = 1; page <= pdf.getNumberOfPages(); page++) { pdf.setPage(page); pdf.text(`Page ${page} of ${pdf.getNumberOfPages()}`, left, 290); }
      pdf.save('Appraisal-report.pdf');
    } catch (error) { $('reportMessage').textContent = error.message; }
  }
  const isOpen = () => inline || dialog.open, openReport = () => { if (!inline && !dialog.open) dialog.showModal(); };
  $('reportClose').onclick = () => dialog.close();
  $('reportRefresh').onclick = load;
  $('reportSearch').oninput = render; $('reportCycle').onchange = render; $('reportStatus').onchange = render;
  $('reportPdf').onclick = exportPdf; $('reportXls').onclick = exportXls;
  document.getElementById('openAppraisalReport')?.addEventListener('click', () => { openReport(); load(); });
  document.querySelector('[data-performance-tab=\"reviews\"]')?.addEventListener('click', () => load());
  function openFromHash() {
    if (!(inline ? ['#reviews'] : ['#reports', '#report']).includes(location.hash) || (!inline && dialog.open)) return;
    openReport();
    $('reportMessage').textContent = 'Waiting for your HR profile…';
    let attempts = 0;
    const timer = setInterval(() => {
      if (!isOpen() || ++attempts > 120) { clearInterval(timer); if (isOpen()) $('reportMessage').textContent = 'Your HR profile is not ready. Click Refresh to retry.'; return; }
      if (typeof currentOrg !== 'undefined' && currentOrg) { clearInterval(timer); load(); }
    }, 250);
  }
  window.addEventListener('hashchange', openFromHash);
  document.addEventListener('click', event => {
    const link = event.target.closest('a[href="hr-appraisal.html#reviews"]');
    if (link) { event.preventDefault(); openReport(); load(); }
  });
  document.addEventListener('hr-performance-ready', event => { if (inline && event.detail?.tab === 'reviews') load(); });
  openFromHash();
})();
