const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const assert = require('node:assert/strict');
const path = require('node:path');
(async () => {
  const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_PATH });
  try {
    const page = await browser.newPage();
    const errors = []; page.on('pageerror', error => errors.push(error.message));
    await page.setContent('<button id="openAppraisalReport">Reports</button>');
    await page.evaluate(() => {
      window.viewAppraisal = async id => { window.viewedAppraisalId=id; };
      window.normalizeAppraisalStatus = status => ['completed', 'approved', 'finalised'].includes(status) ? 'completed' : 'pending';
      window.currentOrg = 'our-org';
      window.getAppraisalQuarter = () => ({ quarter: 1, year: 2026 });
      window.averageScoreFromRows = rows => rows?.length ? rows.reduce((sum, row) => sum + row.rating, 0) / rows.length : null;
      const staff = [{ id: 's1', staff_number: '0012', name: 'Ada <test>', organization_id: 'our-org', status: 'inactive' }, { id: 'other', name: 'Foreign', organization_id: 'other-org' }];
      const rows = Array.from({length: 501}, (_, i) => ({ id: String(i).padStart(4, '0'), staff_id: 's1', status: i === 0 ? 'completed' : i === 1 ? 'supervisor_completed' : 'draft', final_rating: i === 1 ? 4 : null, self_rating: [{rating: 3.5, parameter: 'Delivery', comments: '=1+1'}], supervisor_rating: i === 1 ? [{rating: 4.05}] : [], self_comments: i === 1 ? 'Long comment '.repeat(500) : '<script>bad()</script>', supervisor_comments: 'Reviewed' }));
      rows.push({ id: 'foreign', staff_id: 'other' });
      window.supabaseClient = { from(table) {
        let selected = table === 'staff' ? staff : rows;
        return { select(){return this;}, eq(key,value){selected=selected.filter(row=>row[key]===value);return this;}, in(key,values){selected=selected.filter(row=>values.includes(row[key]));return this;}, order(){return this;}, async range(start,end){return {data:selected.slice(start,end+1)};} };
      }};
      window.XLSX = { utils: { book_new:()=>({sheets:[]}), aoa_to_sheet:rows=>({rows}), book_append_sheet:(book,sheet)=>book.sheets.push(sheet) }, writeFile:(book,name,options)=>{window.exported={book,name,options};} };
    });
    await page.addScriptTag({ path: path.resolve(__dirname, '../js/vendor/jspdf-4.2.1.umd.min.js') });
    await page.evaluate(() => { window.jspdf.jsPDF.API.save = function() { window.pdfResult = {pages:this.getNumberOfPages(), size:this.output('arraybuffer').byteLength}; }; });
    await page.addScriptTag({ path: path.resolve(__dirname, '../hr/hr-appraisal-report.js') });
    await page.click('#openAppraisalReport');
    await page.waitForFunction(() => document.querySelectorAll('#reportRows tr').length === 500);
    assert.equal(await page.locator('#reportRows td').first().textContent(), '0012');
    assert.equal(await page.locator('#reportRows script').count(), 0);
    assert.equal(await page.locator('#reportStatus option[value=completed]').count(), 0);
    await page.selectOption('#reportStatus', 'supervisor completed');
    assert.equal(await page.locator('#reportRows tr').count(), 1);
    assert.equal(await page.locator('#reportRows td').nth(8).textContent(), '75.5');
    await page.locator('#reportRows button').click();
    assert.equal(await page.evaluate(() => window.viewedAppraisalId), '0001');
    await page.click('#reportXls');
    const exported = await page.evaluate(() => window.exported);
    assert.equal(exported.options.bookType, 'biff8');
    assert.equal(exported.book.sheets[0].rows.length, 2);
    assert.equal(exported.book.sheets[0].rows[1][0], '0012');
    assert.equal(exported.book.sheets[0].rows[1][8], 75.5);
    await page.click('#reportPdf');
    const pdf = await page.evaluate(() => window.pdfResult);
    assert.ok(pdf.pages > 1); assert.ok(pdf.size > 1000);
    await page.selectOption('#reportStatus', 'draft');
    assert.equal(await page.locator('#reportRows td').nth(8).textContent(), 'Pending');
    await page.fill('#reportSearch', 'no matching staff');
    assert.equal(await page.locator('#reportPdf').isDisabled(), true);
    assert.deepEqual(errors, []);
    console.log('PASS: 501 appraisals, organisation isolation, inactive staff, escaped comments, filters, pending scores, XLS export data and multipage PDF.');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
