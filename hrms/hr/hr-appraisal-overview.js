/* Organisation-scoped, read-only appraisal overviewing. */
(() => {
  'use strict';
  const headings = ['Staff name', 'Grade level (Payroll level)', 'Role', 'Appraiser', 'Self appraisal score /100', 'Self comment', 'Supervisor score /100', 'Supervisor comment', 'Aggregate /100'];
  const summary = row => [row[1], row[9], row[10], row[11], row[4], row[5], row[6], row[7], row[8]];
  let records = [], visible = [], loading = false;
  const panel = document.getElementById('overviewPanel'), inline = !!panel;
  const dialog = panel || document.createElement('dialog');
  dialog.id = 'appraisalOverview';
  dialog.setAttribute('aria-labelledby', 'overviewTitle');
  dialog.innerHTML = `<style>
    #appraisalOverview{width:min(1400px,96vw);height:min(86vh,900px);max-height:92vh;margin:auto;padding:0;border:0;border-radius:18px;color:#183d2b;background:#fff;box-shadow:0 30px 80px rgba(16,43,36,.35);overflow:hidden}
    #appraisalOverview[open]{display:flex;flex-direction:column;animation:rptIn .22s ease}
    @keyframes rptIn{from{opacity:0;transform:translateY(12px) scale(.985)}to{opacity:1;transform:none}}
    #appraisalOverview::backdrop{background:rgba(16,43,36,.55);backdrop-filter:blur(3px)}
    #appraisalOverview header{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:18px 24px;background:linear-gradient(120deg,#14532d,#1f7a4d);color:#fff;margin:0}
    #appraisalOverview h2{margin:0;font-size:20px;font-weight:700;color:#fff}
    #appraisalOverview #overviewClose{width:36px;height:36px;padding:0;border:0;border-radius:50%;background:rgba(255,255,255,.18);color:#fff;font-size:22px;line-height:1;cursor:pointer}
    #appraisalOverview #overviewClose:hover{background:rgba(255,255,255,.32)}
    #appraisalOverview .overview-note{margin:0;padding:12px 24px 0;font-size:13px;color:#516959}
    #appraisalOverview .overview-tools{display:flex;gap:12px;align-items:flex-end;flex-wrap:wrap;padding:14px 24px;border-bottom:1px solid #e3ebe5;margin:0}
    #appraisalOverview .overview-tools label{display:grid;gap:5px;font-size:12px;font-weight:600;color:#3d5a49}
    #appraisalOverview input,#appraisalOverview select{height:38px;padding:0 10px;border:1px solid #ccd9d1;border-radius:8px;background:#fff;font:inherit;min-width:170px}
    #appraisalOverview input:focus,#appraisalOverview select:focus{outline:2px solid #86c7a3;border-color:#1f7a4d}
    #appraisalOverview .overview-tools .btn{height:38px;padding:0 16px;border-radius:8px;font-weight:600}
    #appraisalOverview .overview-tools #overviewRefresh{margin-left:auto}
    #appraisalOverview .overview-tools .btn:disabled{opacity:.45;cursor:not-allowed}
    #appraisalOverview #overviewMessage{margin:0;padding:10px 24px;font-size:13px;color:#516959;background:#f6faf7}
    #appraisalOverview .overview-scroll{flex:1;min-height:0;overflow:auto;padding:0 24px 20px}
    #appraisalOverview table{border-collapse:separate;border-spacing:0;width:100%;min-width:900px;font-size:12.5px}
    #appraisalOverview th,#appraisalOverview td{padding:11px 12px;border-bottom:1px solid #e8eee9;vertical-align:top;text-align:left;white-space:pre-wrap;overflow-wrap:anywhere;min-width:90px;max-width:280px}
    #appraisalOverview th{position:sticky;top:0;z-index:1;background:#edf4ef;color:#14532d;font-size:11.5px;text-transform:uppercase;letter-spacing:.04em;border-bottom:2px solid #cfe0d5}
    #appraisalOverview tbody tr:nth-child(even){background:#fafcfb}
    #appraisalOverview tbody tr:hover{background:#eef6f1}
    #appraisalOverview td:nth-child(5){font-weight:700}
    #appraisalOverview td:nth-child(9),#appraisalOverview td:nth-child(5),#appraisalOverview td:nth-child(7){font-weight:700;color:#14532d;white-space:nowrap}
    #appraisalOverview.overview-inline{height:auto;max-height:none;width:100%;border:1px solid #dde7e0;border-radius:16px;box-shadow:none;display:flex;flex-direction:column;overflow:hidden}#appraisalOverview.overview-inline header{display:none}#appraisalOverview.overview-inline .overview-scroll{max-height:62vh}
    @media(max-width:700px){#appraisalOverview{width:100vw;height:100vh;max-height:100vh;border-radius:0}#appraisalOverview .overview-tools #overviewRefresh{margin-left:0}#appraisalOverview input,#appraisalOverview select{min-width:0;width:100%}#appraisalOverview .overview-tools label{flex:1 1 100%}}
  </style><header><h2 id="overviewTitle">Quarterly appraisal overview</h2><button type="button" id="overviewClose" aria-label="Close">&times;</button></header>
  <p class="overview-note">Select a quarter to generate its staff appraisal overview. Scores are out of 100. Aggregate = (self assessment + supervisor assessment) / 2. It is pending until both scores are available. Exports include all rows matching these filters.</p>
  <div class="overview-tools"><label>Staff name or ID<input id="overviewSearch" type="search" placeholder="Search staff"></label><label>Quarter<select id="overviewCycle"><option value="">Select quarter</option></select></label><label hidden>Status<select id="overviewStatus"><option value="">All statuses</option></select></label><button id="overviewRefresh" class="btn btn-secondary">Generate report</button><button id="overviewPdf" class="btn btn-secondary" disabled>Download PDF</button><button id="overviewXls" class="btn btn-secondary" disabled>Download Excel</button></div>
  <p id="overviewMessage" role="status"></p><div class="overview-scroll"><table><thead><tr></tr></thead><tbody id="overviewRows"></tbody></table></div>`;
  if (!inline) { document.body.append(dialog); dialog.addEventListener('click', e => { if (e.target === dialog) dialog.close(); }); } else dialog.classList.add('overview-inline');
  const $ = id => dialog.querySelector('#' + id);
  headings.forEach(text => { const th = document.createElement('th'); th.scope = 'col'; th.textContent = text; dialog.querySelector('thead tr').append(th); });
  function comments(overall, ratings) {
    return [overall, ...(Array.isArray(ratings) ? ratings : []).filter(row => row.comments).map(row => `${row.parameter || 'Assessment'}: ${row.comments}`)].filter(Boolean).join('\n') || '—';
  }
  function score(value) { return value === null || value === undefined || value === '' || !Number.isFinite(Number(value)) ? 'Pending' : Number((Number(value) * 20).toFixed(2)); }
  function overviewRow(appraisal, staff, levels, roles, staffById = new Map()) {
    const quarter = getAppraisalQuarter(appraisal);
    const self = averageScoreFromRows(appraisal.self_rating);
    const supervisor = averageScoreFromRows(appraisal.supervisor_rating);
    const aggregate = self === null || supervisor === null ? null : (self + supervisor) / 2;
    const cells = [String(staff.staff_number || staff.employee_id || staff.id), staff.name || [staff.other_names, staff.surname].filter(Boolean).join(' ') || 'Unnamed staff', quarter ? `Q${quarter.quarter} ${quarter.year}` : 'Unspecified', String(appraisal.status || 'pending').replaceAll('_', ' '), score(self), comments(appraisal.self_comments, appraisal.self_rating), score(supervisor), comments(appraisal.supervisor_comments, appraisal.supervisor_rating), score(aggregate)];
    cells.push(levels.get(String(staff.payroll_level_id))?.name || staff.paygroup_name || staff.paygroup || 'Not assigned');
    cells.push(appraisal.role_snapshot?.name || roles.get(String(appraisal.role_id || staff.role_id))?.name || staff.role_name || staff.role || 'Not assigned');
    const appraiser = appraisal.supervisor_snapshot || staffById.get(String(appraisal.supervisor_id));
    cells.push(appraiser?.name || [appraiser?.other_names, appraiser?.surname].filter(Boolean).join(' ') || (appraisal.supervisor_id ? 'Unavailable' : 'Not assigned'));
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
    const search = $('overviewSearch').value.trim().toLowerCase();
    visible = records.filter(row => $('overviewCycle').value && (!search || (row[0] + ' ' + row[1]).toLowerCase().includes(search)) && (!$('overviewCycle').value || row[2] === $('overviewCycle').value) && (!$('overviewStatus').value || row[3] === $('overviewStatus').value));
    const body = $('overviewRows'); body.replaceChildren();
    const fragment = document.createDocumentFragment();
    visible.forEach(row => { const tr = document.createElement('tr'); summary(row).forEach(value => { const td = document.createElement('td'); td.textContent = value; tr.append(td); });
      fragment.append(tr); });
    body.append(fragment);
    $('overviewMessage').textContent = $('overviewCycle').value ? `${visible.length} staff appraisals for ${$('overviewCycle').value}.` : 'Select a quarter to generate its overview report.';
    $('overviewPdf').disabled = $('overviewXls').disabled = loading || !visible.length;
  }
  async function load() {
    if (loading) return;
    if (typeof currentOrg === 'undefined' || !currentOrg) { $('overviewMessage').textContent = 'Your HR profile is still loading. Click Refresh in a moment.'; return; }
    loading = true; records = []; render(); $('overviewMessage').textContent = 'Loading all appraisals…'; $('overviewRefresh').disabled = true;
    try {
      const org = currentOrg;
      const staff = await allRows(() => supabaseClient.from('staff').select('*').eq('organization_id', org).order('id', { ascending: true }));
      const [levelRows, roleRows] = await Promise.all([
        allRows(() => supabaseClient.from('payroll_levels').select('id,name').eq('organization_id', org).order('id', { ascending: true })),
        allRows(() => supabaseClient.from('roles').select('id,name').eq('organization_id', org).order('id', { ascending: true }))
      ]);
      const levels = new Map(levelRows.map(row => [String(row.id), row]));
      const roles = new Map(roleRows.map(row => [String(row.id), row]));
      const mapped = new Map(staff.map(row => [String(row.id), row]));
      const result = [];
      for (let i = 0; i < staff.length; i += 25) {
        const ids = staff.slice(i, i + 25).map(row => row.id);
        const appraisals = await allRows(() => supabaseClient.from('appraisals').select('*').in('staff_id', ids).order('id', { ascending: true }));
        appraisals.forEach(row => { const person = mapped.get(String(row.staff_id)); if (person) result.push(overviewRow(row, person, levels, roles, mapped)); });
      }
      if (currentOrg !== org) throw new Error('Organisation changed. Refresh the overview.');
      records = result.sort((a, b) => a[1].localeCompare(b[1]) || a[2].localeCompare(b[2]));
      options('overviewCycle', records.map(row => row[2])); options('overviewStatus', records.map(row => row[3]));
      loading = false; render();
    } catch (error) { $('overviewMessage').textContent = 'Unable to load the complete overview. ' + (error.message || 'Please retry.'); }
    finally { loading = false; $('overviewRefresh').disabled = false; }
  }
  function exportMeta() {
    const scores = visible.map(row => row[8]).filter(value => typeof value === 'number');
    const average = scores.length ? Number((scores.reduce((sum, value) => sum + value, 0) / scores.length).toFixed(2)) + '/100' : 'Pending';
    return { quarter: $('overviewCycle').value, date: new Date().toLocaleDateString('en-GB'), average };
  }
  function exportXls() {
    try {
      if (!window.XLSX) throw new Error('Excel export could not load. Check your connection and reload the page.');
      const workbook = XLSX.utils.book_new(), meta = exportMeta();
      workbook.Props = { Title: `Quarterly appraisal overview - ${meta.quarter}`, Author: 'Human Resources' };
      for (let offset = 0; offset < visible.length; offset += 65530) {
        const rows = visible.slice(offset, offset + 65530).map(summary);
        const data = [
          ['HUMAN RESOURCES | QUARTERLY APPRAISAL OVERVIEW'],
          [`${meta.quarter} | Generated ${meta.date}`],
          [`${visible.length} appraisals | Average aggregate: ${meta.average}`],
          ['Scores out of 100 | Aggregate = (self appraisal + supervisor appraisal) / 2'],
          [], headings, ...rows
        ];
        const sheet = XLSX.utils.aoa_to_sheet(data);
        sheet['!cols'] = [30, 25, 30, 30, 20, 55, 20, 55, 20].map(wch => ({ wch }));
        sheet['!merges'] = [0, 1, 2, 3].map(r => ({ s: { r, c: 0 }, e: { r, c: headings.length - 1 } }));
        sheet['!autofilter'] = { ref: `A6:I${data.length}` };
        sheet['!rows'] = data.map((row, r) => ({ hpt: r === 0 ? 34 : r < 5 ? 24 : r === 5 ? 38 : Math.min(300, Math.max(38, ...row.map((value, c) => String(value).split('\n').reduce((n, line) => n + Math.max(1, Math.ceil(line.length / (c === 5 || c === 7 ? 52 : 25))), 0) * 14 + 12))) }));
        for (let r = 0; r < data.length; r++) {
          for (let c = 0; c < headings.length; c++) {
            const key = String.fromCharCode(65 + c) + (r + 1);
            const cell = sheet[key] || (sheet[key] = { t: 's', v: '' });
            const heading = r === 0 || r === 5, score = [4, 6, 8].includes(c);
            cell.s = {
              font: { name: 'Calibri', sz: r === 0 ? 18 : 11, bold: heading || (r >= 6 && score), color: { rgb: heading ? 'FFFFFF' : c === 8 && r >= 6 ? '14643C' : '243C30' } },
              fill: { fgColor: { rgb: heading ? '14643C' : r < 4 ? 'EAF4ED' : r >= 6 && c === 8 ? 'E1F1E6' : r % 2 === 0 ? 'F4F8F5' : 'FFFFFF' } },
              alignment: { vertical: 'center', horizontal: r >= 5 && score ? 'center' : 'left', wrapText: true },
              border: r >= 5 ? { bottom: { style: 'thin', color: { rgb: 'DBE6DF' } } } : {}
            };
            if (r >= 6 && typeof cell.v === 'number') cell.z = '0.##';
          }
        }
        XLSX.utils.book_append_sheet(workbook, sheet, 'Appraisals ' + (Math.floor(offset / 65530) + 1));
      }
      XLSX.writeFile(workbook, `Appraisal-overview-${meta.quarter.replaceAll(' ', '-')}.xlsx`, { bookType: 'xlsx' });
    } catch (error) { $('overviewMessage').textContent = error.message; }
  }
  function exportPdf() {
    try {
      if (!window.jspdf) throw new Error('PDF export could not load. Reload the page.');
      const pdf = new window.jspdf.jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
      const meta = exportMeta(), widths = [30, 25, 28, 30, 25, 43, 25, 40, 27], left = 12, bottom = 194, lineHeight = 3.8;
      let y;
      function pageHeader() {
        pdf.setFillColor(20, 100, 60); pdf.rect(0, 0, 297, 29, 'F');
        pdf.setTextColor(255); pdf.setFont('helvetica', 'bold'); pdf.setFontSize(16); pdf.text('Quarterly Appraisal Overview', left, 13);
        pdf.setFont('helvetica', 'normal'); pdf.setFontSize(9); pdf.text(`HUMAN RESOURCES | ${meta.quarter}`, left, 22);
        pdf.text(`Generated ${meta.date}`, 285, 22, { align: 'right' });
        pdf.setTextColor(36, 60, 48); pdf.setFontSize(9);
        pdf.text(`${visible.length} appraisals | Average aggregate: ${meta.average}`, left, 37);
        pdf.setFontSize(8); pdf.text('Scores /100 | Aggregate = (self appraisal + supervisor appraisal) / 2', left, 43);
        y = 48; let x = left;
        pdf.setFont('helvetica', 'bold'); pdf.setFontSize(8);
        headings.forEach((heading, i) => {
          pdf.setFillColor(20, 100, 60); pdf.rect(x, y, widths[i], 13, 'F'); pdf.setTextColor(255);
          pdf.text(pdf.splitTextToSize(heading, widths[i] - 5), x + 2.5, y + 5); x += widths[i];
        }); y += 13;
      }
      pageHeader();
      visible.forEach((row, rowIndex) => {
        const lines = summary(row).map((cell, i) => {
          pdf.setFont('helvetica', [4, 6, 8].includes(i) ? 'bold' : 'normal');
          return pdf.splitTextToSize(String(cell), widths[i] - 5);
        });
        const length = Math.max(...lines.map(cell => cell.length));
        // Keep ordinary rows together; exceptionally long comments continue on the next page.
        if (length * lineHeight + 6 <= bottom - 61 && y + length * lineHeight + 6 > bottom) { pdf.addPage(); pageHeader(); }
        for (let offset = 0; offset < length;) {
          let available = Math.floor((bottom - y - 6) / lineHeight);
          if (available < 1) { pdf.addPage(); pageHeader(); available = Math.floor((bottom - y - 6) / lineHeight); }
          const count = Math.min(available, length - offset), height = count * lineHeight + 6;
          let x = left;
          lines.forEach((cell, i) => {
            const score = [4, 6, 8].includes(i);
            pdf.setFillColor(...(i === 8 ? [225, 241, 230] : rowIndex % 2 ? [244, 248, 245] : [255, 255, 255]));
            pdf.rect(x, y, widths[i], height, 'F'); pdf.setDrawColor(219, 230, 223); pdf.setLineWidth(.15); pdf.line(x, y + height, x + widths[i], y + height);
            pdf.setFont('helvetica', score ? 'bold' : 'normal'); pdf.setTextColor(...(i === 8 ? [20, 100, 60] : [36, 60, 48]));
            const part = cell.slice(offset, offset + count);
            if (part.length) pdf.text(part, score ? x + widths[i] / 2 : x + 2.5, y + 5, { align: score ? 'center' : 'left', lineHeightFactor: 1.35 });
            x += widths[i];
          });
          y += height; offset += count;
        }
      });
      for (let page = 1; page <= pdf.getNumberOfPages(); page++) {
        pdf.setPage(page); pdf.setFont('helvetica', 'normal'); pdf.setFontSize(8); pdf.setTextColor(95, 112, 102);
        pdf.text(`Human Resources | ${meta.quarter}`, left, 203);
        pdf.text(`Page ${page} of ${pdf.getNumberOfPages()}`, 285, 203, { align: 'right' });
      }
      pdf.save(`Appraisal-overview-${meta.quarter.replaceAll(' ', '-')}.pdf`);
    } catch (error) { $('overviewMessage').textContent = error.message; }
  }
  const isOpen = () => inline || dialog.open, openOverview = () => { if (!inline && !dialog.open) dialog.showModal(); };
  $('overviewClose').onclick = () => dialog.close();
  $('overviewRefresh').onclick = load;
  $('overviewSearch').oninput = render; $('overviewCycle').onchange = render; $('overviewStatus').onchange = render;
  $('overviewPdf').onclick = exportPdf; $('overviewXls').onclick = exportXls;
  document.getElementById('openAppraisalOverview')?.addEventListener('click', () => { openOverview(); load(); });
  document.querySelector('[data-performance-tab=\"overview\"]')?.addEventListener('click', () => load());
  function openFromHash() {
    if (!(inline ? ['#overview'] : ['#overviews', '#overview']).includes(location.hash) || (!inline && dialog.open)) return;
    openOverview();
    $('overviewMessage').textContent = 'Waiting for your HR profile…';
    let attempts = 0;
    const timer = setInterval(() => {
      if (!isOpen() || ++attempts > 120) { clearInterval(timer); if (isOpen()) $('overviewMessage').textContent = 'Your HR profile is not ready. Click Refresh to retry.'; return; }
      if (typeof currentOrg !== 'undefined' && currentOrg) { clearInterval(timer); load(); }
    }, 250);
  }
  window.addEventListener('hashchange', openFromHash);
  document.addEventListener('click', event => {
    const link = event.target.closest('a[href="hr-appraisal.html#overview"]');
    if (link) { event.preventDefault(); openOverview(); load(); }
  });
  document.addEventListener('hr-performance-ready', event => { if (inline && event.detail?.tab === 'overview') load(); });
  openFromHash();
})();
