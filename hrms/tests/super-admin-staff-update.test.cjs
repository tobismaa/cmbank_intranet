const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '../../super-admin/hris-settings.js'), 'utf8');
const nameSource = source.slice(source.indexOf('  function reportingName(person)'), source.indexOf('  async function db()'));
const previewSource = source.slice(source.indexOf('  async function preview(file)'), source.indexOf('  async function previewNew(file)'));

async function preview(data, staff, loadError) {
  let report;
  const sandbox = vm.createContext({
    staff: [],
    xlsx: async () => ({read: () => ({SheetNames:['Staff'],Sheets:{Staff:{}}}), utils:{sheet_to_json: () => data}}),
    loadStaff: async () => { if (loadError) throw loadError; sandbox.staff = staff; },
    openReport: (title, rows) => { report = rows; },
    alert: message => { throw new Error(message); }
  });
  vm.runInContext(nameSource + previewSource, sandbox);
  await sandbox.preview({arrayBuffer: async () => new ArrayBuffer(0)});
  return report;
}

const staff = [
  {id:'worker', staff_number:'010', name:'Worker', organization_id:'a'},
  {id:'manager', staff_number:'002', name:'Manager', organization_id:'a'},
  {id:'other-manager', staff_number:'002', name:'Manager', organization_id:'b'}
];
const row = {'STAFF NUMBER':'010', 'REPORTING LINE':'  MANAGER  '};

test('refreshes staff and matches reporting names case-insensitively within the organization', async () => {
  const [result] = await preview([row], staff);
  assert.equal(result.status, 'ready');
  assert.equal(result.changes.supervisor_id, 'manager');
});

test('reports missing and duplicate reporting names separately without crossing organizations', async () => {
  const [missing] = await preview([row], staff.filter(person => person.id !== 'manager'));
  assert.match(missing.detail, /not found in this organization/);
  const [duplicate] = await preview([row], [...staff, {id:'duplicate',staff_number:'003',name:'Manager',organization_id:'a'}]);
  assert.match(duplicate.detail, /multiple staff in this organization/);
  const [noOrg] = await preview([row], [{...staff[0], organization_id:''}, ...staff.slice(1)]);
  assert.match(noOrg.detail, /organization is missing/);
});

test('supports older staff-number workbooks and rejects collisions with a name', async () => {
  const [legacy] = await preview([{...row, 'REPORTING LINE':'002'}], staff);
  assert.equal(legacy.changes.supervisor_id, 'manager');
  const [collision] = await preview([{...row, 'REPORTING LINE':'002'}], [...staff, {id:'collision',staff_number:'003',name:'002',organization_id:'a'}]);
  assert.match(collision.detail, /multiple staff/);
});

test('accepts staff names assembled from surname and other names', async () => {
  const people = [staff[0], {id:'manager',staff_number:'002',surname:'First',other_names:'Other  Names',organization_id:'a'}];
  const [result] = await preview([{...row,'REPORTING LINE':' first   OTHER names '}], people);
  assert.equal(result.changes.supervisor_id, 'manager');
});

test('uses organization ID to disambiguate target records and rejects unresolved duplicates', async () => {
  const people = [...staff, {id:'other-worker',staff_number:'010',organization_id:'b'}];
  const [ambiguous] = await preview([row], people);
  assert.match(ambiguous.detail, /multiple records/);
  const [selected] = await preview([{...row,'ORGANIZATION ID':'a'}], people);
  assert.equal(selected.person.id, 'worker');
  assert.equal(selected.changes.supervisor_id, 'manager');
  const [wrongOrg] = await preview([{...row,'ORGANIZATION ID':'c'}], people);
  assert.equal(wrongOrg.status, 'not_found');
});

test('downloaded workbook retains organization IDs for safe re-import', async () => {
  const downloadSource = source.slice(source.indexOf('  async function download()'), source.indexOf('  async function downloadNewTemplate()'));
  let exportedRows, exportedHeaders;
  const XLSX = {utils:{
    json_to_sheet(rows, options) { exportedRows = rows; exportedHeaders = options.header; return {}; },
    book_new: () => ({}), book_append_sheet() {}
  }, writeFile() {}};
  const sandbox = vm.createContext({staff:[{...staff[0],supervisor_id:'manager'}, ...staff.slice(1)], xlsx:async () => XLSX});
  vm.runInContext(nameSource + downloadSource, sandbox);
  await sandbox.download();
  assert.ok(exportedHeaders.includes('ORGANIZATION ID'));
  assert.equal(exportedRows[0]['ORGANIZATION ID'], 'a');
  assert.equal(exportedRows[0]['REPORTING LINE'], 'Manager');
  const [result] = await preview([exportedRows[0]], [...staff, {id:'other-worker',staff_number:'010',organization_id:'b'}]);
  assert.equal(result.changes.supervisor_id, 'manager');
});

test('retains self-reporting and cycle validation and surfaces refresh errors', async () => {
  const [self] = await preview([{'STAFF NUMBER':'010','REPORTING LINE':'Worker'}], staff);
  assert.match(self.detail, /cannot report to themselves/);
  const cycle = await preview([row, {'STAFF NUMBER':'002','ORGANIZATION ID':'a','REPORTING LINE':'Worker'}], staff);
  assert.ok(cycle.every(result => result.detail === 'Circular reporting line'));
  await assert.rejects(preview([row], staff, new Error('Refresh failed')), /Refresh failed/);
});

test('staff table shows level and reporting officer even when the officer is filtered out', () => {
  const renderSource = source.slice(source.indexOf('  function render()'), source.indexOf('  function edit(id)'));
  const escSource = source.slice(source.indexOf('  const esc ='), source.indexOf('  function reportingName(person)'));
  const elements = {hrisSearch:{value:'worker'}, hrisStaffList:{innerHTML:''}};
  const sandbox = vm.createContext({
    staff:[{...staff[0],level:2,supervisor_id:'manager'}, {...staff[1],name:'Manager <Admin>'}],
    $: id => elements[id]
  });
  vm.runInContext(escSource + nameSource + renderSource, sandbox);
  sandbox.render();
  assert.match(elements.hrisStaffList.innerHTML, /<span>Level<\/span><span>Reporting line<\/span>/);
  assert.match(elements.hrisStaffList.innerHTML, /data-label="Level">2<\/span>/);
  assert.match(elements.hrisStaffList.innerHTML, /data-label="Reporting line">Manager &lt;Admin&gt;<\/span>/);
});

test('staff table distinguishes missing reporting officer from an unassigned one', () => {
  const renderSource = source.slice(source.indexOf('  function render()'), source.indexOf('  function edit(id)'));
  const escSource = source.slice(source.indexOf('  const esc ='), source.indexOf('  function reportingName(person)'));
  const elements = {hrisSearch:{value:''}, hrisStaffList:{innerHTML:''}};
  const sandbox = vm.createContext({staff:[{...staff[0],supervisor_id:'missing'},staff[1]], $: id => elements[id]});
  vm.runInContext(escSource + nameSource + renderSource, sandbox);
  sandbox.render();
  assert.match(elements.hrisStaffList.innerHTML, /data-label="Level">Not set<\/span>/);
  assert.match(elements.hrisStaffList.innerHTML, /data-label="Reporting line">Reporting officer unavailable<\/span>/);
  assert.match(elements.hrisStaffList.innerHTML, /data-label="Reporting line">Not assigned<\/span>/);
});
