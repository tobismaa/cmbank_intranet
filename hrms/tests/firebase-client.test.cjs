const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '../js/firebase-client.js'), 'utf8');

function loadClient(options = {}) {
    const queries = [];
    const calls = [];
    const auth = {
        currentUser: null,
        onAuthStateChanged(callback) { callback(null); return () => {}; },
        signOut: async () => {},
        async sendPasswordResetEmail(...args) { calls.push(['sendPasswordResetEmail', args]); }
    };
    const db = {
        collection(name) {
            const state = { name, filters: [], orders: [], limit: null };
            const query = {
                where(field, operator, value) { state.filters.push([field, operator, value]); return query; },
                orderBy(field, direction) { state.orders.push([field, direction]); return query; },
                limit(value) { state.limit = value; return query; },
                async get() {
                    queries.push(state);
                    if (options.queryError && state.filters.length > 1) throw options.queryError;
                    if (options.records) {
                        let rows = options.records[name] || [];
                        for (const [field, operator, value] of state.filters) {
                            rows = rows.filter(row => {
                                if (operator === '==') return row[field] === value;
                                if (operator === 'in') return value.includes(row[field]);
                                if (operator === '<=') return row[field] <= value;
                                if (operator === '>=') return row[field] >= value;
                                return true;
                            });
                        }
                        for (const [field, direction] of state.orders) {
                            rows = rows.filter(row => row[field] !== undefined).sort((a, b) => (a[field] > b[field] ? 1 : -1) * (direction === 'desc' ? -1 : 1));
                        }
                        if (state.limit) rows = rows.slice(0, state.limit);
                        return { docs: rows.map(row => ({ id: row.__docId || row.id, data: () => row })) };
                    }
                    const values = state.filters.find(filter => filter[1] === 'in')?.[2] || ['one'];
                    return { docs: values.map(value => ({ id: String(value), data: () => ({ id: String(value), name: String(value), email: String(value) }) })) };
                },
                onSnapshot() { queries.push(state); return () => {}; },
                doc(id = 'new') { return { id, get: async () => {
                    const row = (options.records?.[name] || []).find(row => (row.__docId || row.id) === id);
                    return { id, exists: Boolean(row), data: () => row };
                }, set: async () => {} }; }
            };
            return query;
        },
        async runTransaction(fn) { return fn({get: async ref => ({...await ref.get(), ref}), update() {}}); },
        batch() { return { set() {}, update() {}, delete() {}, commit: async () => {} }; }
    };
    const functions = { httpsCallable(name) { return async payload => { calls.push([name, payload]); return { data: { uid: 'created-user', email: payload.email } }; }; } };
    const app = { auth: () => auth, firestore: () => db, functions: () => functions, storage: () => ({ ref: () => ({}) }) };
    const window = {
        HRHUB_FIREBASE_CONFIG: { projectId: 'test' },
        HRSubmissionWindow: options.submissionWindow,
        firebase: { apps: [], initializeApp: () => app }
    };
    vm.runInNewContext(source, { window, console, Date, Math, Promise, Object, String, Number, Array, Map, Set });
    return { client: window.firebaseClient, supabase: window.supabase, queries, calls };
}

test('splits Firestore in filters above 30 values and keeps the full result', async () => {
    const { client, queries } = loadClient();
    const ids = Array.from({ length: 65 }, (_, index) => `staff-${index}`);
    const result = await client.from('staff').select('*').in('id', ids).order('id');
    assert.equal(result.error, null);
    assert.equal(result.data.length, 65);
    assert.deepEqual(queries.map(query => query.filters[0][2].length), [30, 30, 5]);
});

test('uses a Firestore equality query for exact case-insensitive email lookup', async () => {
    const { client, queries } = loadClient();
    await client.from('staff').select('*').ilike('email', 'person@example.com').single();
    assert.deepEqual(queries[0].filters, [['email', '==', 'person@example.com']]);
});

test('exact count includes all matches while consecutive pages contain only ten records', async () => {
    const { client, queries } = loadClient();
    const ids = Array.from({ length: 25 }, (_, i) => `staff-${String(i).padStart(2, '0')}`);
    const results = [];
    for (const from of [0, 10, 20]) {
        const result = await client.from('staff').select('*', { count: 'exact' }).in('id', ids).range(from, from + 9);
        assert.equal(result.error, null);
        assert.equal(result.count, 25);
        results.push(result.data);
    }
    assert.deepEqual(results.map(rows => rows.length), [10, 10, 5]);
    assert.deepEqual(Array.from(results.flat(), row => row.id), ids);
    assert.ok(queries.every(query => query.limit === null));
});

test('counts search matches before slicing the page', async () => {
    const { client } = loadClient();
    const ids = ['match-a', 'other', 'match-b', 'match-c'];
    const result = await client.from('staff').select('*', { count: 'exact' })
        .in('id', ids).or('name.ilike.%match%').range(1, 1);
    assert.equal(result.count, 3);
    assert.equal(result.data.length, 1);
    assert.equal(result.data[0].id, 'match-b');
});

test('created templates and deposit groups remain visible when created_at is absent', async () => {
    const { client, queries } = loadClient({ records: { kpi_groups: [
        { id: 'new-kpi', organization_id: 'org1', name: 'Service' },
        { id: 'new-deposit', organization_id: 'org1', name: 'Mobilization' },
        { id: 'dated', organization_id: 'org1', created_at: '2026-09-23' },
        { id: 'foreign', organization_id: 'org2', created_at: '2026-09-24' }
    ] } });
    const result = await client.from('kpi_groups').select('*', { count: 'exact' }).eq('organization_id', 'org1').order('created_at', { ascending: false }).range(0, 1);
    assert.equal(result.count, 3);
    assert.equal(result.data[0].id, 'dated');
    assert.equal(result.data.length, 2);
    assert.equal(queries[0].orders.length, 0);
    const all = await client.from('kpi_groups').select('*').eq('organization_id', 'org1').order('created_at');
    assert.deepEqual(Array.from(all.data, row => row.id).sort(), ['dated', 'new-deposit', 'new-kpi']);
});

test('index fallback keeps organization scope and checks remaining filters before counting', async () => {
    const { client, queries } = loadClient({ queryError: { code: 'failed-precondition', message: 'The query requires an index.' }, records: { staff_kpi_progress: [
        { id: 'good', organization_id: 'org1', staff_id: 's1', period_start: '2026-09-01', period_end: '2026-09-30' },
        { id: 'old', organization_id: 'org1', staff_id: 's1', period_start: '2026-08-01', period_end: '2026-08-31' },
        { id: 'other-staff', organization_id: 'org1', staff_id: 's2', period_start: '2026-09-01', period_end: '2026-09-30' },
        { id: 'foreign', organization_id: 'org2', staff_id: 's1', period_start: '2026-09-01', period_end: '2026-09-30' }
    ] } });
    const result = await client.from('staff_kpi_progress').select('*', { count: 'exact' })
        .eq('organization_id', 'org1').in('staff_id', ['s1']).lte('period_start', '2026-09-30').gte('period_end', '2026-09-01').range(0, 9);
    assert.equal(result.error, null);
    assert.equal(result.count, 1);
    assert.equal(result.data[0].id, 'good');
    assert.deepEqual(queries[1].filters, [['organization_id', '==', 'org1']]);
});

test('permission errors are surfaced without retrying a broader query', async () => {
    const { client, queries } = loadClient({ queryError: { code: 'permission-denied', message: 'Not authorized' } });
    const result = await client.from('staff').select('*').eq('organization_id', 'org1').eq('status', 'active');
    assert.equal(result.error.code, 'permission-denied');
    assert.equal(queries.length, 1);
});

test('reads an authenticated user profile by document ID without a restricted collection query', async () => {
    const { client, queries } = loadClient({ records: { user_profiles: [
        { __docId: 'uid', organization_id: 'org1', email: 'person@example.com' }
    ] } });
    const result = await client.from('user_profiles').select('*').eq('id', 'uid').maybeSingle();
    assert.equal(result.error, null);
    assert.equal(result.data.organization_id, 'org1');
    assert.equal(result.data.id, 'uid');
    assert.equal(queries.length, 0);
    const filtered = await client.from('user_profiles').select('*').eq('id', 'uid').eq('email', 'other@example.com').maybeSingle();
    assert.equal(filtered.error, null);
    assert.equal(filtered.data, null);
});

test('HR dashboard loads a Support-assigned user whose organisation is in their profile', async () => {
    const { resolveHRProfile } = require('../hr/hr-profile.js');
    const email = 'person@example.com';
    const { client, queries } = loadClient({ records: {
        staff: [{ id: 's1', email, user_type: 'staff' }],
        app_access: [{ id: 's1', email, status: 'active', apps: ['hr'], roles: { hr: 'hr' } }],
        user_profiles: [{ __docId: 'uid', organization_id: 'org1' }],
        organizations: [{ id: 'org1', name: 'Company' }]
    } });
    const result = await resolveHRProfile(client, { user: { id: 'uid', email } });
    assert.equal(result.organization_id, 'org1');
    assert.equal(result.organizations.name, 'Company');
    assert.equal(queries.some(query => query.name === 'user_profiles'), false);
});

test('does not apply pagination before local wildcard filtering', async () => {
    const { client, queries } = loadClient();
    await client.from('staff').select('*').ilike('name', '%person%').range(0, 9);
    assert.equal(queries[0].limit, null);
});

test('managed-user signup does not replace the current Firebase session', async () => {
    const { supabase, calls } = loadClient();
    const isolated = supabase.createClient('', '', { auth: { persistSession: false } });
    const result = await isolated.auth.signUp({ email: 'new@example.com', password: 'secret12', options: { data: { name: 'New User', user_type: 'staff' } } });
    assert.equal(result.error, null);
    assert.equal(result.data.user.id, 'created-user');
    assert.equal(result.data.session, null);
    assert.equal(calls[0][0], 'createManagedUser');
});

test('password resets use the Firebase hosted action handler', async () => {
    const { client, calls } = loadClient();
    const result = await client.auth.resetPasswordForEmail('person@example.com', { redirectTo: 'https://example.com/custom-reset' });
    assert.equal(result.error, null);
    assert.deepEqual(calls[0], ['sendPasswordResetEmail', ['person@example.com']]);
});

test('realtime filters preserve numeric organization IDs', () => {
    const { client, queries } = loadClient();
    client.channel('organization-updates')
        .on('postgres_changes', { table: 'staff', filter: 'organization_id=eq.1' }, () => {})
        .subscribe();
    assert.deepEqual(queries[0].filters, [['organization_id', '==', 1]]);
});

test('appraisal role relations use the preserved configuration after a role changes', async () => {
    const { client } = loadClient({ records: {
        appraisals: [{ id:'a1', role_id:'r1', role_snapshot:{id:'r1',name:'Original role',parameters:[{name:'Original parameter',weight:100}]} }],
        roles: [{id:'r1',name:'Updated role',parameters:[{name:'New parameter',weight:100}]}]
    }});
    const { data, error } = await client.from('appraisals').select('*, role:role_id(*)').eq('id','a1').single();
    assert.equal(error,null);
    assert.equal(data.role.name,'Original role');
    assert.equal(data.role.parameters[0].name,'Original parameter');
});

test('reads and updates legacy appraisals using document keys without stored id fields', async () => {
    const { client } = loadClient({ records: { appraisals: [{ __docId:'legacy-appraisal', staff_id:'staff-1', status:'pending' }] } });
    const read = await client.from('appraisals').select('*').eq('id','legacy-appraisal').single();
    assert.equal(read.error,null);
    assert.equal(read.data.id,'legacy-appraisal');
    const saved = await client.from('appraisals').update({status:'submitted'}).eq('id','legacy-appraisal').select('id, status').single();
    assert.equal(saved.error,null);
    assert.equal(saved.data.status,'submitted');
    assert.equal(saved.data.id,'legacy-appraisal');
});
test('appraisal document key overrides stale embedded IDs and retains ownership filters', async () => {
    const { client } = loadClient({ records: { appraisals: [{ __docId:'actual-id', id:'stale-id', staff_id:'staff-1', status:'pending' }] } });
    const list = await client.from('appraisals').select('*').eq('staff_id','staff-1');
    assert.equal(list.data[0].id,'actual-id');
    const denied = await client.from('appraisals').select('*').eq('id','actual-id').eq('staff_id','someone-else').maybeSingle();
    assert.equal(denied.error,null);
    assert.equal(denied.data,null);
});

test('closed appraisals reject stale submissions', async () => {
 const {client}=loadClient({records:{appraisals:[{id:'closed',cycle_closed:true,status:'completed'}]}});
 const result=await client.from('appraisals').update({status:'submitted'}).eq('id','closed');
 assert.match(result.error.message,/ended this appraisal cycle/);
});

test('deadline checks reject expired or early ratings while allowing HR finalization', async () => {
    const timeline = require('../js/appraisal-submission-window');
    for (const [start,end,message] of [['2000-01-01','2000-01-10',/deadline has passed/],['2099-01-01','2099-01-10',/open on/]]) {
        const {client} = loadClient({submissionWindow:timeline,records:{appraisals:[{id:'windowed',status:'pending',...timeline.create(start,end)}]}});
        for (const field of ['self_rating','supervisor_rating','kpi_self_rating','kpi_supervisor_rating']) {
            const result = await client.from('appraisals').update({[field]:[{rating:4}]}).eq('id','windowed');
            assert.match(result.error.message,message);
        }
        const approval = await client.from('appraisals').update({status:'completed',hr_comments:'Reviewed'}).eq('id','windowed');
        assert.equal(approval.error,null);
    }
});
