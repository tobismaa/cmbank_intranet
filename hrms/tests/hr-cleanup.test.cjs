const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');

function setup(role = 'super_admin', app = 'hr') {
  const rows = new Map([
    ['staff/s1', { email: 'staff@example.test', name: 'Staff', user_type: 'staff', organization_id: 1 }],
    ['appraisals/a1', { score: 3 }], ['mandates/m1', { status: 'active' }],
    ['user_profiles/u1', { staff_id: 's1' }]
  ]);
  if (app === 'voucher') { rows.set('vouchers/v1', {}); rows.set('schedules/s1', {}); }
  const ref = p => ({ path: p, id: p.split('/').at(-1), parent: { id: p.split('/').at(-2) },
    collection: n => collection(`${p}/${n}`),
    set: async data => rows.set(p, data) });
  const snap = p => ({ id: p.split('/').at(-1), exists: rows.has(p), data: () => rows.get(p), ref: ref(p) });
  const collection = name => ({ count: () => ({ get: async () => ({ data: () => ({ count: [...rows.keys()].filter(p => p.startsWith(name + '/') && p.split('/').length === 2).length }) }) }), doc: (id = 'job1') => ref(`${name}/${id}`),
    select: () => ({ get: async () => {
      const docs = [...rows.keys()].filter(p => p.startsWith(name + '/') && p.split('/').length === name.split('/').length + 1).map(snap);
      return { docs, size: docs.length };
    } }) });
  const db = { collection, doc: ref,
    bulkWriter: () => ({ set: async (r, d) => rows.set(r.path, d), close: async () => {} }),
    runTransaction: async fn => fn({ get: async r => snap(r.path), getAll: async (...refs) => refs.map(r => snap(r.path)),
      set: (r, d) => rows.set(r.path, { ...rows.get(r.path), ...d }),
      update: (r, d) => rows.set(r.path, { ...rows.get(r.path), ...d }), delete: r => rows.delete(r.path) }) };
  class HttpsError extends Error { constructor(code, msg) { super(msg); this.code = code; } }
  const context = { exports: {}, require: name => ({
    'firebase-functions/v2/https': { onCall: (_, fn) => fn, HttpsError },
    'firebase-admin/firestore': { getFirestore: () => db, FieldValue: { serverTimestamp: () => 1 } },
    'firebase-admin/auth': { getAuth: () => ({ getUser: async () => ({ email: 'admin@example.test', customClaims: { user_type: role } }) }) }
  })[name] };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, `../firebase-functions/${app}-cleanup.js`), 'utf8'), context);
  return { rows, call: data => context.exports[app === 'hr' ? 'hrCleanup' : 'voucherCleanup']({ auth: { uid: 'admin' }, data }) };
}

test('Support cannot preview or delete HR data', async () => {
  const s = setup('support');
  await assert.rejects(s.call({ action: 'preview', collections: ['staff', 'appraisals'] }), { code: 'permission-denied' });
  assert.equal(s.rows.size, 4);
});
test('Preview lists only HR records without deleting anything', async () => {
  const s = setup(), p = await s.call({ action: 'preview', collections: ['staff', 'appraisals'] });
  assert.equal(p.total, 2);
  assert.ok(s.rows.has('staff/s1') && s.rows.has('appraisals/a1'));
});
test('Deletion requires exact typed confirmation', async () => {
  const s = setup(), p = await s.call({ action: 'preview', collections: ['staff', 'appraisals'] });
  await assert.rejects(s.call({ action: 'delete', jobId: p.jobId }), { code: 'invalid-argument' });
  assert.ok(s.rows.has('staff/s1'));
});
test('Confirmed cleanup preserves login identities, other apps and newly created records', async () => {
  const s = setup(), p = await s.call({ action: 'preview', collections: ['staff', 'appraisals'] });
  s.rows.set('appraisals/new', { score: 4 });
  const request = { action: 'delete', jobId: p.jobId, confirmation: 'DELETE HR DATA' };
  const result = await s.call(request);
  assert.equal(result.deleted, 2); assert.equal(result.done, true);
  assert.ok(!s.rows.has('staff/s1') && !s.rows.has('appraisals/a1'));
  assert.equal(s.rows.get('login_accounts/s1').email, 'staff@example.test');
  assert.ok(s.rows.has('mandates/m1') && s.rows.has('user_profiles/u1') && s.rows.has('appraisals/new'));
  assert.equal((await s.call(request)).deleted, 2);
});
test('Manifest cannot target unrelated collections', async () => {
  const s = setup(), p = await s.call({ action: 'preview', collections: ['staff', 'appraisals'] });
  s.rows.set(`hr_cleanup_jobs/${p.jobId}/chunks/0`, { paths: ['mandates/m1'] });
  await assert.rejects(s.call({ action: 'delete', jobId: p.jobId, confirmation: 'DELETE HR DATA' }), { code: 'internal' });
  assert.ok(s.rows.has('mandates/m1'));
});

for (const app of ['hr', 'voucher']) {
  const selected = app === 'hr' ? 'appraisals' : 'vouchers';
  const retained = app === 'hr' ? 'staff/s1' : 'schedules/s1';
  const deleted = app === 'hr' ? 'appraisals/a1' : 'vouchers/v1';
  const confirmation = app === 'hr' ? 'DELETE HR DATA' : 'DELETE E-VOUCHER DATA';
  test(`${app}: deletes only explicitly selected categories`, async () => {
    const s = setup('super_admin', app);
    const p = await s.call({action:'preview', collections:[selected]});
    assert.equal(p.total, 1);
    assert.deepEqual(Object.keys(p.counts), [selected]);
    const result = await s.call({action:'delete', jobId:p.jobId, confirmation, collections:['staff','schedules']});
    assert.equal(result.deleted, 1);
    assert.ok(!s.rows.has(deleted)); assert.ok(s.rows.has(retained));
  });
  test(`${app}: rejects empty, missing, duplicate and forbidden selections`, async () => {
    for (const collections of [undefined, [], [selected,selected], ['login_accounts'], 'all']) {
      const s = setup('super_admin', app);
      await assert.rejects(s.call({action:'preview', collections}), {code:'invalid-argument'});
      assert.ok(s.rows.has(deleted));
    }
  });
  test(`${app}: rejects a manifest containing an unselected allowed category`, async () => {
    const s = setup('super_admin', app), p = await s.call({action:'preview',collections:[selected]});
    s.rows.set(`${app === 'hr' ? 'hr' : 'voucher'}_cleanup_jobs/${p.jobId}/chunks/0`, {paths:[retained]});
    await assert.rejects(s.call({action:'delete',jobId:p.jobId,confirmation}), {code:'internal'});
    assert.ok(s.rows.has(retained)); assert.ok(s.rows.has(deleted));
  });
}

for (const app of ['hr', 'voucher']) {
  test(`${app}: counts are read-only and restricted to Super Admin`, async () => {
    const s = setup('super_admin', app), before = s.rows.size;
    const result = await s.call({action:'counts'});
    assert.equal(result.counts[app === 'hr' ? 'staff' : 'vouchers'], 1);
    assert.equal(result.counts[app === 'hr' ? 'roles' : 'voucher_counters'], 0);
    assert.equal(s.rows.size, before);
    assert.equal(result.counts.login_accounts, undefined);
    await assert.rejects(setup('support',app).call({action:'counts'}), {code:'permission-denied'});
  });
}
