const test = require('node:test');
const assert = require('node:assert/strict');
const { createIndividualAppraisalHandler } = require('../firebase-functions/appraisal-individual');

class HttpsError extends Error {
    constructor(code, message) { super(message); this.code = code; }
}

function fixture() {
    const data = {
        staff: {
            s1: { organization_id: 'org', status: 'active', supervisor_id: 'boss', name: 'Employee' },
            s2: { organization_id: 'org', status: 'active', supervisor_id: 'boss' },
            foreign: { organization_id: 'other', status: 'active', supervisor_id: 'boss' }
        },
        appraisals: {
            a1: { staff_id: 's1', organization_id: 'org', cycle_key: '2026-Q4', status: 'completed', period_start: '2026-10-01', period_end: '2026-12-31', submission_start: '2026-10-01', submission_deadline: '2099-12-31', self_rating: [{ rating: 5 }] },
            a2: { staff_id: 's2', organization_id: 'org', cycle_key: '2026-Q4', status: 'pending', period_start: '2026-10-01', period_end: '2026-12-31' },
            foreign: { staff_id: 'foreign', organization_id: 'other', cycle_key: '2026-Q4', status: 'pending' }
        },
        cancelled_appraisals: {},
        appraisal_cycle_cancellations: {}
    };
    let nextId = 0;
    const ref = (collection, id) => ({ collection, id });
    const snapshot = r => ({ id: r.id, exists: Boolean(data[r.collection][r.id]), data: () => data[r.collection][r.id] });
    const db = {
        collection(collection) {
            return {
                doc(id) { return ref(collection, id || `generated-${++nextId}`); },
                where(field, op, value) { return { collection, field, op, value }; }
            };
        },
        async runTransaction(run) {
            const writes = [];
            const tx = {
                async get(target) {
                    if (target.field) {
                        return { docs: Object.keys(data[target.collection])
                            .filter(id => target.op === 'in'
                                ? target.value.includes(data[target.collection][id][target.field])
                                : data[target.collection][id][target.field] === target.value)
                            .map(id => snapshot(ref(target.collection, id))) };
                    }
                    return snapshot(target);
                },
                set(r, row, options) { writes.push(() => { data[r.collection][r.id] = options?.merge ? { ...data[r.collection][r.id], ...row } : row; }); },
                update(r, row) { writes.push(() => Object.assign(data[r.collection][r.id], row)); },
                delete(r) { writes.push(() => { delete data[r.collection][r.id]; }); }
            };
            const result = await run(tx);
            writes.forEach(write => write());
            return result;
        }
    };
    let profile = { uid: 'hr', organization_id: 'org', user_type: 'hr' };
    const handle = createIndividualAppraisalHandler({
        db, HttpsError,
        requireProfile: async () => profile,
        requireRole: (p, ...roles) => { if (!roles.includes(p.user_type)) throw new HttpsError('permission-denied', 'HR access required'); }
    });
    return {
        data,
        run: (action, appraisalId, deadline) => handle({ data: { action, appraisalId, deadline } }),
        setProfile: value => { profile = value; }
    };
}

test('cancels only the selected completed appraisal and preserves its answers', async () => {
    const f = fixture();
    await f.run('cancel', 'a1');
    assert.equal(f.data.appraisals.a1, undefined);
    assert.equal(f.data.appraisals.a2.status, 'pending');
    assert.equal(f.data.cancelled_appraisals.a1.self_rating[0].rating, 5);
    assert.equal(f.data.cancelled_appraisals.a1.cancellation_scope, 'individual');
    assert.equal(f.data.appraisal_cycle_cancellations['org--2026-Q4'].status, 'active');
});

test('re-initiates a fresh appraisal with a new deadline and keeps the archive', async () => {
    const f = fixture();
    await f.run('cancel', 'a1');
    const result = await f.run('restart', 'a1', '2099-11-30');
    const fresh = f.data.appraisals[result.appraisalId];
    assert.equal(fresh.status, 'pending');
    assert.equal(fresh.staff_id, 's1');
    assert.equal(fresh.cycle_key, '2026-Q4');
    assert.equal(fresh.submission_deadline, '2099-11-30');
    assert.equal(fresh.submission_closes_at, '2099-11-30T22:59:59.999Z');
    assert.equal(fresh.self_rating, undefined);
    assert.equal(f.data.cancelled_appraisals.a1.self_rating[0].rating, 5);
    assert.equal(f.data.cancelled_appraisals.a1.reinitiated_appraisal_id, result.appraisalId);
    await assert.rejects(f.run('restart', 'a1', '2099-11-30'), /not available for re-initiation/);
});

test('refuses duplicate, expired and ineligible re-initiations without modifying the archive', async () => {
    const f = fixture();
    await f.run('cancel', 'a1');
    await assert.rejects(f.run('restart', 'a1', '2000-01-01'), /valid submission deadline/);
    f.data.staff.s1.status = 'inactive';
    await assert.rejects(f.run('restart', 'a1', '2099-11-30'), /must be active/);
    f.data.staff.s1.status = 'active';
    f.data.staff.s1.supervisor_id = null;
    await assert.rejects(f.run('restart', 'a1', '2099-11-30'), /reporting officer/);
    f.data.staff.s1.supervisor_id = 'boss';
    f.data.appraisals.existing = { staff_id: 's1', cycle_key: '2026-Q4' };
    await assert.rejects(f.run('restart', 'a1', '2099-11-30'), /already has an appraisal/);
    assert.equal(f.data.cancelled_appraisals.a1.reinitiated_at, undefined);
});

test('rejects actions after the whole cycle ends or is cancelled, including old archives', async () => {
    const f = fixture();
    await f.run('cancel', 'a1');
    const marker = f.data.appraisal_cycle_cancellations['org--2026-Q4'];
    for (const status of ['ending', 'ended', 'cancelling', 'cancelled']) {
        marker.status = status;
        await assert.rejects(f.run('restart', 'a1', '2099-11-30'), /cycle/);
    }
    marker.status = 'active';
    marker.individual_generation = 'new-cycle';
    await assert.rejects(f.run('restart', 'a1', '2099-11-30'), /no longer active/);
    assert.equal(f.data.cancelled_appraisals.a1.reinitiated_at, undefined);
});

test('rejects foreign organizations, non-HR callers and closed appraisals', async () => {
    const f = fixture();
    await assert.rejects(f.run('cancel', 'foreign'), /another organization/);
    f.setProfile({ uid: 'staff', organization_id: 'org', user_type: 'staff' });
    await assert.rejects(f.run('cancel', 'a1'), /HR access required/);
    f.setProfile({ uid: 'hr', organization_id: 'org', user_type: 'hr' });
    f.data.appraisals.a1.cycle_closed = true;
    await assert.rejects(f.run('cancel', 'a1'), /has ended/);
    assert.ok(f.data.appraisals.a1);
});

test('a completed appraisal cannot reopen an entirely completed cycle', async () => {
    const f = fixture();
    f.data.appraisals.a2.status = 'completed';
    await assert.rejects(f.run('cancel', 'a1'), /cycle is not active/);
    assert.ok(f.data.appraisals.a1);
    assert.equal(f.data.cancelled_appraisals.a1, undefined);
});
