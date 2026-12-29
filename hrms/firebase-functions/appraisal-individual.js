function quarterKey(row) {
  for (const value of [row.cycle_key, row.cycle_name, row.appraisal_period]) {
    const label = String(value || '');
    const yearFirst = label.match(/(\d{4})\s*[- /]?\s*Q([1-4])/i);
    const quarterFirst = label.match(/Q([1-4])\s*[- /]?\s*(\d{4})/i);
    if (yearFirst || quarterFirst) return `${yearFirst?.[1] || quarterFirst[2]}-Q${yearFirst?.[2] || quarterFirst[1]}`;
  }
  const date = new Date(row.period_start || row.cycle_start || row.start_date || row.created_at || '');
  return Number.isNaN(date.getTime()) ? null : `${date.getUTCFullYear()}-Q${Math.floor(date.getUTCMonth() / 3) + 1}`;
}

function createIndividualAppraisalHandler({ db, HttpsError, requireProfile, requireRole }) {
  const fail = (code, message) => { throw new HttpsError(code, message); };
  const validId = value => typeof value === 'string' && value.length > 0 && !value.includes('/');
  const dateIsValid = value => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value || '')) return false;
    const date = new Date(`${value}T12:00:00Z`);
    return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
  };
  const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Lagos', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());

  return async request => {
    const profile = await requireProfile(request);
    requireRole(profile, 'hr', 'admin');
    const { action, appraisalId, deadline } = request.data || {};
    if (!['cancel', 'restart'].includes(action) || !validId(appraisalId)) fail('invalid-argument', 'Select a valid appraisal.');
    if (profile.organization_id == null || profile.organization_id === '') fail('failed-precondition', 'Your HR account has no organization assigned.');
    const org = profile.organization_id;
    const source = db.collection(action === 'cancel' ? 'appraisals' : 'cancelled_appraisals').doc(appraisalId);
    const generationId = db.collection('appraisals').doc().id;
    const replacement = db.collection('appraisals').doc();
    return db.runTransaction(async tx => {
      const sourceSnapshot = await tx.get(source);
      if (!sourceSnapshot.exists) fail('not-found', 'This appraisal is no longer available. Refresh and try again.');
      const row = sourceSnapshot.data();
      const key = quarterKey({ ...row, cycle_key: row.cancelled_cycle_key || row.cycle_key });
      if (!key || !validId(String(row.staff_id || ''))) fail('failed-precondition', 'This appraisal has no valid cycle or staff record.');
      const staffRef = db.collection('staff').doc(String(row.staff_id));
      const staffSnapshot = await tx.get(staffRef);
      if (!staffSnapshot.exists) fail('failed-precondition', 'The staff record could not be found.');
      const staff = staffSnapshot.data();
      if (String(staff.organization_id) !== String(org) || (row.organization_id != null && String(row.organization_id) !== String(org))) {
        fail('permission-denied', 'This appraisal belongs to another organization.');
      }
      const marker = db.collection('appraisal_cycle_cancellations').doc(`${encodeURIComponent(String(org))}--${key}`);
      const markerSnapshot = await tx.get(marker);
      const cycle = markerSnapshot.data() || {};
      if (['cancelling', 'ending', 'ended'].includes(cycle.status) || row.cycle_closed) {
        fail('failed-precondition', 'This appraisal cycle is closing, cancelled or has ended.');
      }
      const now = new Date().toISOString();
      if (action === 'cancel') {
        const completed = ['completed', 'complete', 'finalized', 'finalised', 'approved'];
        if (cycle.status !== 'active' && completed.includes(String(row.status || '').trim().toLowerCase())) {
          const staffList = await tx.get(db.collection('staff').where('organization_id', '==', org));
          const ids = [...new Set(staffList.docs.flatMap(doc => [doc.id, doc.data().id]).filter(value => value != null))];
          const idSet = new Set(ids.map(String));
          let hasUnfinished = false;
          for (let offset = 0; offset < ids.length; offset += 30) {
            const appraisals = await tx.get(db.collection('appraisals').where('staff_id', 'in', ids.slice(offset, offset + 30)));
            if (appraisals.docs.some(doc => {
              const candidate = doc.data();
              const belongs = candidate.organization_id != null ? String(candidate.organization_id) === String(org) : idSet.has(String(candidate.staff_id));
              return belongs && quarterKey(candidate) === key && !candidate.cycle_closed && !completed.includes(String(candidate.status || '').trim().toLowerCase());
            })) hasUnfinished = true;
          }
          if (!hasUnfinished) fail('failed-precondition', 'This appraisal cycle is not active.');
        }
        const archive = db.collection('cancelled_appraisals').doc(source.id);
        const archiveSnapshot = await tx.get(archive);
        if (archiveSnapshot.exists) fail('failed-precondition', 'An archive already exists for this appraisal. Contact Support.');
        const generation = cycle.status === 'active' && cycle.individual_generation ? cycle.individual_generation : generationId;
        const fields = ['name', 'surname', 'other_names', 'full_name', 'first_name', 'last_name', 'email', 'staff_number', 'employee_id', 'role', 'role_id', 'organization_id'];
        const staffSnapshotData = { ...Object.fromEntries(fields.filter(field => staff[field] !== undefined).map(field => [field, staff[field]])), id: staffSnapshot.id };
        tx.set(archive, {
          ...row, id: source.id, organization_id: org, staff_snapshot: row.staff_snapshot || staffSnapshotData,
          original_appraisal_id: source.id, cancelled_cycle_key: key, cancellation_scope: 'individual',
          individual_generation: generation, cancelled_at: now, cancelled_by: profile.uid
        });
        tx.delete(source);
        tx.set(marker, { organization_id: org, cycle_key: key, status: 'active', individual_generation: generation }, { merge: true });
        return { cancelled: true };
      }
      if (row.cancellation_scope !== 'individual' || row.reinitiated_at) fail('failed-precondition', 'This cancelled appraisal is not available for re-initiation.');
      if (cycle.status !== 'active' || !row.individual_generation || row.individual_generation !== cycle.individual_generation) {
        fail('failed-precondition', 'The original cycle is no longer active.');
      }
      if (String(staff.status || '').toLowerCase() !== 'active' || !staff.supervisor_id) {
        fail('failed-precondition', 'The staff member must be active and have a reporting officer before re-initiation.');
      }
      const current = await tx.get(db.collection('appraisals').where('staff_id', '==', row.staff_id));
      if (current.docs.some(doc => quarterKey(doc.data()) === key)) fail('already-exists', 'This staff member already has an appraisal in this cycle.');
      const start = row.submission_start || today();
      const closing = deadline || row.submission_deadline;
      if (!dateIsValid(start) || !dateIsValid(closing) || closing < today() || closing < start) {
        fail('invalid-argument', 'Choose a valid submission deadline that is today or later and not before the opening date.');
      }
      const fresh = {
        staff_id: row.staff_id, organization_id: org, cycle_key: key, status: 'pending',
        period_start: row.period_start, period_end: row.period_end,
        submission_start: start, submission_deadline: closing,
        submission_opens_at: new Date(`${start}T00:00:00+01:00`).toISOString(),
        submission_closes_at: new Date(`${closing}T23:59:59.999+01:00`).toISOString(),
        created_at: now, reinitiated_from: source.id
      };
      if (!fresh.period_start || !fresh.period_end) fail('failed-precondition', 'The archived appraisal is missing its assessment period.');
      tx.set(replacement, fresh);
      tx.update(source, { reinitiated_at: now, reinitiated_by: profile.uid, reinitiated_appraisal_id: replacement.id });
      tx.set(marker, { individual_last_change_at: now }, { merge: true });
      return { reinitiated: true, appraisalId: replacement.id };
    });
  };
}

module.exports = { createIndividualAppraisalHandler, quarterKey };
