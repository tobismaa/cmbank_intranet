const { preserveSupportAccess } = require('./support-profile');
const { onCall, HttpsError } = require('firebase-functions/v2/https');
const { onDocumentWritten } = require('firebase-functions/v2/firestore');
const { defineSecret } = require('firebase-functions/params');
const { initializeApp } = require('firebase-admin/app');
const { getAuth } = require('firebase-admin/auth');
const { getFirestore, FieldValue } = require('firebase-admin/firestore');
const PUBLIC_APP_BASE_URL = 'https://app.cmbankrsa.com/';

initializeApp();
const db = getFirestore();
const resendApiKey = defineSecret('RESEND_API_KEY');
const resendFromEmail = defineSecret('RESEND_FROM_EMAIL');
// AI is optional; user provisioning and email deployment must not require its key.
const openaiApiKey = process.env.ENABLE_AI_ASSISTANT === 'true'
  ? defineSecret('OPENAI_API_KEY')
  : null;

async function requireProfile(request) {
  if (!request.auth) throw new HttpsError('unauthenticated', 'Sign in is required.');
  const snap = await db.collection('user_profiles').doc(request.auth.uid).get();
  if (!snap.exists) throw new HttpsError('permission-denied', 'Your HR profile is not configured.');
  const profile = { ...snap.data(), uid: request.auth.uid };
  // Platform Support access and HR access are independent assignments.
  // Resolve the current app assignment rather than replacing the platform role.
  if (profile.staff_id && !['admin', 'super_admin'].includes(String(profile.user_type || '').trim().toLowerCase())) {
    // HR access may live on a record keyed by another ID (for example an existing Mandate record), so match by email too.
    const records = [];
    const direct = await db.collection('app_access').doc(String(profile.staff_id)).get();
    if (direct.exists) records.push(direct.data());
    if (profile.email) {
      const matches = await db.collection('app_access').where('email', '==', String(profile.email).trim()).get();
      matches.docs.forEach(doc => records.push(doc.data()));
    }
    if (records.length) {
      const assignment = records.find(item => item.status === 'active' && item.apps?.includes('hr') && item.roles?.hr === 'hr') || records[0];
      profile.user_type = assignment.status === 'active'
        && assignment.apps?.includes('hr') && assignment.roles?.hr === 'hr'
        ? 'hr' : 'staff';
    }
  }
  return profile;
}

function requireRole(profile, ...roles) {
  const role = String(profile.user_type || '').toLowerCase();
  const allowed = roles.includes(role) || (role === 'super_admin' && roles.includes('admin'));
  if (!allowed) {
    throw new HttpsError('permission-denied', 'You do not have permission for this action.');
  }
}

exports.manageIndividualAppraisal = onCall(require('./appraisal-individual').createIndividualAppraisalHandler({
  db, HttpsError, requireProfile, requireRole
}));

exports.reviewDepositTransaction = onCall(async request => {
  const profile = await requireProfile(request);
  requireRole(profile, 'hr', 'admin');
  const transactionId = String(request.data?.transactionId || '');
  const status = String(request.data?.status || '').toLowerCase();
  if (!transactionId || !['approved', 'rejected'].includes(status)) {
    throw new HttpsError('invalid-argument', 'Provide a transaction and approved or rejected status.');
  }

  return db.runTransaction(async transaction => {
    const txRef = db.collection('deposit_transactions').doc(transactionId);
    const txSnap = await transaction.get(txRef);
    if (!txSnap.exists) throw new HttpsError('not-found', 'Deposit transaction was not found.');
    const row = txSnap.data();
    if (String(row.organization_id) !== String(profile.organization_id)) {
      throw new HttpsError('permission-denied', 'This transaction belongs to another organization.');
    }
    if (!row.kpi_progress_id) throw new HttpsError('failed-precondition', 'The transaction has no deposit target.');
    const targetRef = db.collection('staff_kpi_progress').doc(String(row.kpi_progress_id));
    const targetSnap = await transaction.get(targetRef);
    if (!targetSnap.exists) throw new HttpsError('failed-precondition', 'The linked deposit target was not found.');

    const approvedSnap = await transaction.get(db.collection('deposit_transactions')
      .where('kpi_progress_id', '==', row.kpi_progress_id).where('status', '==', 'approved'));
    if (status === 'approved' && row.transaction_type === 'withdrawal') {
      const customerBalance = approvedSnap.docs.reduce((total, doc) => {
        if (doc.id === transactionId || doc.data().customer_id !== row.customer_id) return total;
        const item = doc.data();
        return total + (item.transaction_type === 'withdrawal' ? -Number(item.amount || 0) : Number(item.amount || 0));
      }, 0);
      if (Number(row.amount) > customerBalance) {
        throw new HttpsError('failed-precondition', `Withdrawal exceeds the approved customer balance of ${customerBalance}.`);
      }
    }

    const resultingRows = approvedSnap.docs.filter(doc => doc.id !== transactionId).map(doc => doc.data());
    if (status === 'approved') resultingRows.push(row);
    const net = resultingRows.reduce((total, item) => total +
      (item.transaction_type === 'withdrawal' ? -Number(item.amount || 0) : Number(item.amount || 0)), 0);
    transaction.update(txRef, { status, reviewed_by: profile.staff_id || null, reviewed_at: FieldValue.serverTimestamp(), review_notes: request.data?.reviewNotes || null });
    transaction.update(targetRef, { current_value: net, evidence: 'Auto-updated from HR-approved Deposit Mobilization transactions.', updated_at: FieldValue.serverTimestamp() });
    return { transaction_id: transactionId, status, kpi_progress_id: row.kpi_progress_id, current_value: net };
  });
});

exports.createManagedUser = onCall(async request => {
  const profile = await requireProfile(request);
  requireRole(profile, 'hr', 'admin');
  const email = String(request.data?.email || '').trim().toLowerCase();
  if (!email) throw new HttpsError('invalid-argument', 'Email is required.');
  const password = String(request.data?.password || `${require('node:crypto').randomBytes(9).toString('base64url')}Aa1!`);
  if (password.length < 6) throw new HttpsError('invalid-argument', 'Password must contain at least 6 characters.');
  const existingStaff = await db.collection('staff').where('email', '==', email).limit(1).get();
  const matchedStaff = existingStaff.empty ? null : existingStaff.docs[0];
  if (String(request.data?.userType || matchedStaff?.data()?.user_type || '').toLowerCase() === 'support') {
    const callerStaff = profile.staff_id ? await db.collection('staff').doc(profile.staff_id).get() : null;
    const isSuperAdmin = profile.user_type === 'super_admin' || callerStaff?.data()?.user_type === 'super_admin';
    if (!isSuperAdmin) throw new HttpsError('permission-denied', 'Only Super Admin can assign Support access.');
  }
  let user;
  try {
    user = await getAuth().createUser({ email, password, displayName: request.data?.name || matchedStaff?.data()?.name || undefined });
  } catch (error) {
    if (error.code !== 'auth/email-already-exists') throw error;
    user = await getAuth().getUserByEmail(email);
    await getAuth().updateUser(user.uid, { password, displayName: request.data?.name || user.displayName || matchedStaff?.data()?.name || undefined });
  }
  const requestedType = String(request.data?.userType || matchedStaff?.data()?.user_type || 'staff').toLowerCase();
  const existingProfile = (await db.collection('user_profiles').doc(user.uid).get()).data() || {};
  const userProfile = preserveSupportAccess({
    staff_id: request.data?.staffId || matchedStaff?.id || user.uid,
    organization_id: request.data?.organizationId ?? matchedStaff?.data()?.organization_id ?? profile.organization_id,
    user_type: requestedType === 'super_admin' ? 'admin' : requestedType,
    email
    ,must_change_password: Boolean(request.data?.mustChangePassword)
  }, existingProfile);
  if (String(userProfile.organization_id) !== String(profile.organization_id) && profile.user_type !== 'admin') {
    await getAuth().deleteUser(user.uid);
    throw new HttpsError('permission-denied', 'HR can create users only in their organization.');
  }
  try {
    await db.collection('user_profiles').doc(user.uid).set(userProfile);
    await getAuth().setCustomUserClaims(user.uid, { organization_id: userProfile.organization_id, user_type: userProfile.user_type, staff_id: userProfile.staff_id, support_enabled: userProfile.support_enabled });
    return { uid: user.uid, email, staffId: userProfile.staff_id, temporaryPassword: request.data?.returnTemporaryPassword ? password : undefined };
  } catch (error) {
    await getAuth().deleteUser(user.uid).catch(() => {});
    throw error;
  }
});

exports.completePasswordChange = onCall(async request => {
  if (!request.auth?.uid) throw new HttpsError('unauthenticated', 'Sign in is required.');
  await db.collection('user_profiles').doc(request.auth.uid).set({ must_change_password: false }, { merge: true });
  return { ok: true };
});

exports.syncStaffProfile = onDocumentWritten('staff/{staffId}', async event => {
  if (!event.data?.after?.exists) return;
  // Read current data so a delayed event cannot restore an obsolete role.
  const latest = await db.collection('staff').doc(event.params.staffId).get();
  const row = latest.data();
  if (!row?.email) return;
  let user;
  try { user = await getAuth().getUserByEmail(String(row.email).trim().toLowerCase()); }
  catch (error) { if (error.code === 'auth/user-not-found') return; throw error; }
  const profile = {
    email: user.email,
    staff_id: event.params.staffId,
    organization_id: row.organization_id ?? null,
    user_type: String(row.user_type || 'staff').toLowerCase()
  };
  const existing = (await db.collection('user_profiles').doc(user.uid).get()).data() || {};
  const synced = preserveSupportAccess(profile, existing);
  await db.collection('user_profiles').doc(user.uid).set(synced, { merge: true });
  await getAuth().setCustomUserClaims(user.uid, { ...user.customClaims, ...synced });
});

exports.verifyStaffIdentity = onCall(async request => {
  const email = String(request.data?.p_email || '').trim().toLowerCase();
  const birthDate = String(request.data?.p_date_of_birth || '').slice(0, 10);
  const staffNumber = String(request.data?.p_staff_number || '').trim().toLowerCase();
  if (!email || !birthDate || !staffNumber) return { verified: false };
  const rows = await db.collection('staff').where('email', '==', email).limit(5).get();
  const match = rows.docs.find(doc => {
    const row = doc.data();
    return String(row.date_of_birth || '').slice(0, 10) === birthDate
      && String(row.staff_number || '').trim().toLowerCase() === staffNumber
      && !['inactive', 'terminated', 'disengaged'].includes(String(row.status || 'active').toLowerCase());
  });
  return match ? { verified: true, staff_id: match.id } : { verified: false };
});

exports.claimStaffAccount = onCall(async request => {
  if (!request.auth?.token?.email) throw new HttpsError('unauthenticated', 'Sign in is required.');
  const staffId = String(request.data?.staffId || '');
  const snap = await db.collection('staff').doc(staffId).get();
  if (!snap.exists) throw new HttpsError('not-found', 'Staff record was not found.');
  const row = snap.data();
  if (String(row.email || '').trim().toLowerCase() !== String(request.auth.token.email).trim().toLowerCase()) {
    throw new HttpsError('permission-denied', 'The authenticated email does not match this staff record.');
  }
  const profile = { email: request.auth.token.email, staff_id: staffId, organization_id: row.organization_id ?? null, user_type: String(row.user_type || 'staff').toLowerCase() };
  const existing = (await db.collection('user_profiles').doc(request.auth.uid).get()).data() || {};
  const synced = preserveSupportAccess(profile, existing);
  await db.collection('user_profiles').doc(request.auth.uid).set(synced, { merge: true });
  await getAuth().setCustomUserClaims(request.auth.uid, synced);
  return { claimed: true };
});

async function deductLeave(request, includeType) {
  const profile = await requireProfile(request);
  requireRole(profile, 'hr', 'admin');
  const staffId = String(request.data?.p_staff_id || '');
  const days = Number(request.data?.p_days);
  const leaveType = String(request.data?.p_leave_type || 'Annual').toLowerCase();
  if (!staffId || !Number.isFinite(days) || days <= 0) throw new HttpsError('invalid-argument', 'Valid staff and leave days are required.');
  const ref = db.collection('staff').doc(staffId);
  return db.runTransaction(async transaction => {
    const snap = await transaction.get(ref);
    if (!snap.exists) throw new HttpsError('not-found', 'Staff record was not found.');
    const row = snap.data();
    if (String(row.organization_id) !== String(profile.organization_id) && profile.user_type !== 'admin') {
      throw new HttpsError('permission-denied', 'This staff member belongs to another organization.');
    }
    const updates = { updated_at: FieldValue.serverTimestamp() };
    const key = includeType && leaveType !== 'annual' ? `leave_balances.${leaveType.replace(/[^a-z0-9]+/g, '_')}` : 'leave_balance';
    const current = includeType && leaveType !== 'annual'
      ? Number(row.leave_balances?.[leaveType.replace(/[^a-z0-9]+/g, '_')] || 0)
      : Number(row.leave_balance || 0);
    updates[key] = Math.max(0, current - days);
    transaction.update(ref, updates);
    return updates[key];
  });
}

exports.deductLeaveBalance = onCall(request => deductLeave(request, false));
exports.deductLeaveBalanceByType = onCall(request => deductLeave(request, true));

function validateKpiItems(items) {
  if (!Array.isArray(items) || !items.length) throw new HttpsError('invalid-argument', 'At least one KPI parameter is required.');
  const totalWeight = items.reduce((sum, item) => sum + Number(item.default_weight || 0), 0);
  if (totalWeight > 100) throw new HttpsError('invalid-argument', 'Total weight cannot exceed 100 percent.');
  const numericKinds = new Set(['percentage', 'ratio', 'number', 'time', 'index', 'amount', 'rating', 'deposits']);
  items.forEach(item => {
    const kind = String(item.measurement_type || '');
    if (!String(item.parameter_name || '').trim() || item.default_target == null || item.default_target === '') {
      throw new HttpsError('invalid-argument', 'Each parameter needs a name and target.');
    }
    if (Number(item.default_weight) < 0) throw new HttpsError('invalid-argument', 'Weight cannot be negative.');
    if (kind === 'yesno' && (!['Yes', 'No'].includes(String(item.default_target)) || item.direction !== 'binary')) {
      throw new HttpsError('invalid-argument', 'Invalid binary target.');
    }
    if (numericKinds.has(kind)) {
      const target = Number(item.default_target);
      if (!Number.isFinite(target)) throw new HttpsError('invalid-argument', 'Target must be numeric.');
      if (kind !== 'index' && target < 0) throw new HttpsError('invalid-argument', 'Target cannot be negative.');
      if (kind === 'percentage' && target > 100) throw new HttpsError('invalid-argument', 'Percentage cannot exceed 100.');
      if (kind === 'time' && (target <= 0 || item.direction !== 'lower_better')) throw new HttpsError('invalid-argument', 'Time targets must be positive and lower is better.');
      if (kind === 'rating' && (target < 1 || target > 5)) throw new HttpsError('invalid-argument', 'Rating must be between 1 and 5.');
    } else if (!['yesno', 'date'].includes(kind)) throw new HttpsError('invalid-argument', 'Unknown KPI measurement format.');
  });
}

exports.saveHrKpiGroup = onCall(async request => {
  const profile = await requireProfile(request);
  requireRole(profile, 'hr', 'admin');
  const orgId = request.data?.p_org_id;
  if (String(orgId) !== String(profile.organization_id) && profile.user_type !== 'admin') {
    throw new HttpsError('permission-denied', 'You can configure KPIs only for your organization.');
  }
  const name = String(request.data?.p_name || '').trim();
  const items = request.data?.p_items;
  if (!name) throw new HttpsError('invalid-argument', 'KPI group name is required.');
  validateKpiItems(items);
  const suppliedId = request.data?.p_group_id;
  const groupRef = suppliedId ? db.collection('kpi_groups').doc(String(suppliedId)) : db.collection('kpi_groups').doc();
  const previous = await db.collection('kpi_group_items').where('group_id', '==', groupRef.id).get();
  const batch = db.batch();
  batch.set(groupRef, { id: groupRef.id, organization_id: orgId, name, description: request.data?.p_description || '', ...(!suppliedId ? { created_at: FieldValue.serverTimestamp() } : {}), updated_at: FieldValue.serverTimestamp() }, { merge: true });
  previous.docs.forEach(doc => batch.delete(doc.ref));
  items.forEach((item, index) => {
    const ref = db.collection('kpi_group_items').doc();
    batch.set(ref, { id: ref.id, group_id: groupRef.id, ...item, sort_order: item.sort_order ?? index + 1 });
  });
  await batch.commit();
  return groupRef.id;
});

function escapeHtml(value) {
  return String(value || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

function notificationTemplate(key, payload = {}) {
  const staff = String(payload.staff_name || 'A staff member');
  const leave = String(payload.leave_type || 'leave');
  const cycle = String(payload.cycle_label || '');
  const startDate = String(payload.start_date || '');
  const endDate = String(payload.end_date || '');
  const leaveDays = Math.max(0, Number(payload.leave_days || 0));
  const leaveDuration = leaveDays ? `${leaveDays}-day ` : '';
  const templates = {
    appraisal_cycle_started: [`Appraisal${cycle ? ` for ${cycle}` : ''} is now open`, `HR has opened the appraisal cycle${cycle ? ` for ${cycle}` : ''}. Please sign in to complete your assessment.`],
    appraisal_submitted_to_supervisor: ['New appraisal awaiting review', `${staff} submitted an appraisal for your review.`],
    appraisal_sent_to_hr: ['Appraisal awaiting HR finalization', `${staff}'s appraisal is awaiting HR finalization.`],
    appraisal_pending_staff_final: ['Appraisal awaiting your final comments', `${payload.supervisor_name || 'Your supervisor'} has submitted their review. Please add your final comments and submit to HR.`],
    appraisal_returned_to_staff: ['Appraisal returned for revision', `${payload.supervisor_name || 'Your supervisor'} returned your appraisal. Please revise your self-assessment and resubmit.`],
    appraisal_finalized: ['Your appraisal has been finalized', `Your appraisal${cycle ? ` for ${cycle}` : ''} has been finalized by HR.`],
    leave_submitted_to_supervisor: ['New leave request awaiting approval', `${staff} submitted a ${leave} request for approval.`],
    leave_relieving_officer_notice: ['You were selected as relieving officer', `${staff} selected you as relieving officer for ${leave}.`],
    leave_sent_to_hr: ['Leave request awaiting HR approval', `${staff}'s ${leave} request is awaiting HR approval.`],
    leave_approved: [`Staff leave notification: ${staff}`, `This is to notify you that ${staff}'s ${leaveDuration}${leave.toLowerCase()} leave is active from ${startDate} to ${endDate}.`],
    staff_welcome: [`Your CMBank HRIS login details`, `Your CMBank HRIS staff account is ready. Email: ${String(payload.login_email || payload.email || '')}. Temporary password: ${String(payload.temporary_password || '')}. Sign in and change this password immediately.`],
    intranet_welcome: [`CMBank Intranet Login Details`, `Your CMBank Intranet account is ready. Email: ${String(payload.login_email || payload.email || '')}. Temporary password: ${String(payload.temporary_password || '')}. Sign in and change this password immediately.`],
    leave_rejected: ['Leave request rejected', `Your ${leave} request has been rejected.`]
  };
  const [subject, text] = templates[key] || ['HR notification', 'You have a new notification in HR.'];
  // Every HR email opens the central intranet login and app picker.
  const actionUrl = PUBLIC_APP_BASE_URL;
  const action = actionUrl
    ? `
      <table role="presentation" cellspacing="0" cellpadding="0" border="0" style="margin:28px 0 22px 0">
        <tr>
          <td bgcolor="#16845b" style="border-radius:8px;text-align:center">
            <a href="${escapeHtml(actionUrl)}" style="display:inline-block;padding:14px 26px;border:1px solid #16845b;border-radius:8px;color:#ffffff;font-family:Arial,Helvetica,sans-serif;font-size:15px;font-weight:bold;line-height:20px;text-decoration:none">Open HR &nbsp;&rarr;</a>
          </td>
        </tr>
      </table>
      <p style="margin:0;color:#70857d;font-family:Arial,Helvetica,sans-serif;font-size:12px;line-height:18px">If the button does not open, copy this link into your browser:<br><a href="${escapeHtml(actionUrl)}" style="color:#16845b;text-decoration:underline;word-break:break-all">${escapeHtml(actionUrl)}</a></p>`
    : '';
  if (key === 'appraisal_cycle_started') {
    const cycleName = escapeHtml(cycle || 'New Performance Cycle');
    const startDate = escapeHtml(String(payload.start_date || 'Now'));
    const closingLabel = String(payload.submission_deadline || payload.end_date || 'Check HR');
    const endDate = escapeHtml(closingLabel);
    const recipientName = String(payload.recipient_name || 'Colleague').trim().split(/\s+/)[0] || 'Colleague';
    const greeting = `Dear ${recipientName},`;
    const closingText = `Appraisal submission closes on ${closingLabel}${payload.submission_deadline ? ' at 11:59 pm WAT' : ''}.`;
    return {
      subject,
      text: `${greeting}\n\n${text}\n${closingText}${actionUrl ? ` Open HR: ${actionUrl}` : ''}`,
      html: `<!doctype html>
        <html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(subject)}</title></head>
        <body style="margin:0;padding:0;background-color:#edf4f0">
          <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" bgcolor="#edf4f0">
            <tr><td align="center" style="padding:38px 14px">
              <table role="presentation" width="620" cellspacing="0" cellpadding="0" border="0" bgcolor="#ffffff" style="width:100%;max-width:620px;background:#ffffff;border:1px solid #d9e7df">
                <tr><td bgcolor="#0f5138" style="padding:28px 34px;background-color:#0f5138">
                  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0"><tr>
                    <td valign="middle"><span style="color:#ffffff;font-family:Arial,Helvetica,sans-serif;font-size:24px;font-weight:bold">CMBank <span style="color:#f5c542">HRIS</span></span><br><span style="color:#bfe0d1;font-family:Arial,Helvetica,sans-serif;font-size:10px;letter-spacing:1.4px">PEOPLE &bull; PERFORMANCE &bull; GROWTH</span></td>
                    <td align="right" valign="middle"><span style="display:inline-block;padding:7px 12px;border:1px solid #6fa990;color:#ffffff;font-family:Arial,Helvetica,sans-serif;font-size:11px;font-weight:bold;letter-spacing:.7px">ACTION REQUIRED</span></td>
                  </tr></table>
                </td></tr>
                <tr><td bgcolor="#f5c542" style="height:5px;font-size:0;line-height:0;background-color:#f5c542">&nbsp;</td></tr>
                <tr><td style="padding:38px 36px 18px 36px">
                  <p style="margin:0 0 18px;color:#173d31;font-family:Arial,Helvetica,sans-serif;font-size:16px;line-height:24px">${escapeHtml(greeting)}</p>
                  <p style="margin:0 0 12px;color:#16845b;font-family:Arial,Helvetica,sans-serif;font-size:12px;font-weight:bold;letter-spacing:1.1px">YOUR PERFORMANCE JOURNEY STARTS HERE</p>
                  <h1 style="margin:0;color:#173d31;font-family:Arial,Helvetica,sans-serif;font-size:31px;line-height:39px;font-weight:bold">It&rsquo;s time to reflect,<br>recognize and grow.</h1>
                  <p style="margin:18px 0 0;color:#587268;font-family:Arial,Helvetica,sans-serif;font-size:16px;line-height:26px">The <strong style="color:#173d31">${cycleName}</strong> appraisal cycle is now open. Share your achievements, reflect on your progress and help shape the next stage of your development.</p><p style="margin:12px 0 0;color:#405f53;font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:24px">${escapeHtml(closingText)}</p>
                </td></tr>
                <tr><td style="padding:16px 36px 8px 36px">
                  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" bgcolor="#f3f8f5" style="border:1px solid #d9e7df;background:#f3f8f5"><tr>
                    <td width="50%" style="padding:18px 20px;border-right:1px solid #d9e7df"><span style="color:#789087;font-family:Arial,Helvetica,sans-serif;font-size:10px;font-weight:bold;letter-spacing:.9px">OPENS</span><br><strong style="display:inline-block;padding-top:6px;color:#173d31;font-family:Arial,Helvetica,sans-serif;font-size:15px">${startDate}</strong></td>
                    <td width="50%" style="padding:18px 20px"><span style="color:#789087;font-family:Arial,Helvetica,sans-serif;font-size:10px;font-weight:bold;letter-spacing:.9px">COMPLETE BY</span><br><strong style="display:inline-block;padding-top:6px;color:#173d31;font-family:Arial,Helvetica,sans-serif;font-size:15px">${endDate}${payload.submission_deadline ? '<br><span style="font-size:12px;font-weight:normal">11:59 pm WAT</span>' : ''}</strong></td>
                  </tr></table>
                </td></tr>
                <tr><td style="padding:22px 36px 6px 36px">
                  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0">
                    <tr><td width="36" valign="top"><span style="display:inline-block;width:28px;height:28px;line-height:28px;text-align:center;border-radius:14px;background:#e6f4ed;color:#16845b;font-family:Arial,Helvetica,sans-serif;font-size:13px;font-weight:bold">1</span></td><td style="padding:3px 0 18px;color:#405f53;font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:21px"><strong style="color:#173d31">Open your appraisal</strong><br>Review the goals and performance measures assigned to you.</td></tr>
                    <tr><td width="36" valign="top"><span style="display:inline-block;width:28px;height:28px;line-height:28px;text-align:center;border-radius:14px;background:#e6f4ed;color:#16845b;font-family:Arial,Helvetica,sans-serif;font-size:13px;font-weight:bold">2</span></td><td style="padding:3px 0 18px;color:#405f53;font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:21px"><strong style="color:#173d31">Complete your self-assessment</strong><br>Rate your performance and add clear comments about your results.</td></tr>
                    <tr><td width="36" valign="top"><span style="display:inline-block;width:28px;height:28px;line-height:28px;text-align:center;border-radius:14px;background:#e6f4ed;color:#16845b;font-family:Arial,Helvetica,sans-serif;font-size:13px;font-weight:bold">3</span></td><td style="padding:3px 0 4px;color:#405f53;font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:21px"><strong style="color:#173d31">Submit for review</strong><br>Your supervisor will review your assessment before HR finalizes it.</td></tr>
                  </table>
                </td></tr>
                <tr><td align="center" style="padding:24px 36px 36px 36px">
                  ${actionUrl ? `<table role="presentation" cellspacing="0" cellpadding="0" border="0"><tr><td bgcolor="#16845b" style="border-radius:8px"><a href="${escapeHtml(actionUrl)}" style="display:inline-block;padding:15px 34px;border:1px solid #16845b;border-radius:8px;color:#ffffff;font-family:Arial,Helvetica,sans-serif;font-size:16px;font-weight:bold;line-height:21px;text-decoration:none">Start My Appraisal &nbsp;&rarr;</a></td></tr></table><p style="margin:16px 0 0;color:#82958d;font-family:Arial,Helvetica,sans-serif;font-size:11px;line-height:17px">Button not working? <a href="${escapeHtml(actionUrl)}" style="color:#16845b;text-decoration:underline">Open HR here</a></p>` : ''}
                </td></tr>
                <tr><td bgcolor="#173d31" style="padding:20px 34px;background-color:#173d31;color:#bcd2c9;font-family:Arial,Helvetica,sans-serif;font-size:11px;line-height:17px"><strong style="color:#ffffff">CMBank HRIS</strong><br>People &bull; Performance &bull; Growth<br><br>This is an automated message about your appraisal cycle. Please contact HR if you need assistance.</td></tr>
              </table>
            </td></tr>
          </table>
        </body></html>`
    };
  }
  if (key === 'staff_welcome' || key === 'intranet_welcome') {
    const isIntranetWelcome = key === 'intranet_welcome';
    const portalName = isIntranetWelcome ? 'CMBank Intranet' : 'CMBank HRIS';
    const accountDescription = isIntranetWelcome ? 'CMBank Intranet account' : 'HR staff account';
    const loginEmail = escapeHtml(String(payload.login_email || payload.email || ''));
    const temporaryPassword = escapeHtml(String(payload.temporary_password || ''));
    return {
      subject,
      text: `Your ${accountDescription} is ready. Login email: ${String(payload.login_email || payload.email || '')}. Temporary password: ${String(payload.temporary_password || '')}. Sign in at ${actionUrl}. After signing in, open your dashboard and click the Change Password button. Enter your new password, confirm it, and click Update Password. Choose a strong, unique password and keep your login details private. If a password-change prompt appears during your first login, complete that prompt before continuing to your dashboard.`,
      html: `<!doctype html>
        <html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(subject)}</title></head>
        <body style="margin:0;padding:0;background-color:#edf4f0">
          <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" bgcolor="#edf4f0"><tr><td align="center" style="padding:38px 14px">
            <table role="presentation" width="600" cellspacing="0" cellpadding="0" border="0" bgcolor="#ffffff" style="width:100%;max-width:600px;background:#ffffff;border:1px solid #d9e7df">
              <tr><td bgcolor="#0f5138" style="padding:28px 34px;color:#ffffff;font-family:Arial,Helvetica,sans-serif"><span style="font-size:24px;font-weight:bold">${isIntranetWelcome ? 'CM<span style="color:#f5c542">Bank</span>' : 'CMBank <span style="color:#f5c542">HRIS</span>'}</span><br><span style="color:#bfe0d1;font-size:10px;letter-spacing:1.4px">${isIntranetWelcome ? 'CONNECTED BY CMBANK' : 'HUMAN RESOURCE INFORMATION SYSTEM'}</span></td></tr>
              <tr><td bgcolor="#f5c542" style="height:5px;font-size:0;line-height:0">&nbsp;</td></tr>
              <tr><td style="padding:34px 36px 18px;font-family:Arial,Helvetica,sans-serif">
                <h1 style="margin:0 0 12px;color:#173d31;font-size:27px;line-height:35px">Welcome to ${portalName}</h1>
                <p style="margin:0;color:#587268;font-size:15px;line-height:24px">Your ${isIntranetWelcome ? 'CMBank Intranet' : 'staff'} account has been created. Use the credentials below for your first login.</p>
              </td></tr>
              <tr><td style="padding:10px 36px 24px">
                <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" bgcolor="#f3f8f5" style="border:1px solid #cfe2d8;background:#f3f8f5;font-family:Arial,Helvetica,sans-serif">
                  <tr><td colspan="2" style="padding:14px 18px;border-bottom:1px solid #cfe2d8;color:#16845b;font-size:12px;font-weight:bold;letter-spacing:1px">LOGIN DETAILS</td></tr>
                  <tr><td width="34%" style="padding:15px 18px;color:#789087;font-size:12px;font-weight:bold">EMAIL</td><td style="padding:15px 18px;color:#173d31;font-size:15px;font-weight:bold;word-break:break-all">${loginEmail}</td></tr>
                  <tr><td width="34%" style="padding:15px 18px;border-top:1px solid #dce9e3;color:#789087;font-size:12px;font-weight:bold">TEMPORARY PASSWORD</td><td style="padding:15px 18px;border-top:1px solid #dce9e3;color:#173d31;font-family:Consolas,monospace;font-size:16px;font-weight:bold;letter-spacing:.5px">${temporaryPassword}</td></tr>
                </table>
              </td></tr>
              <tr><td style="padding:0 36px 24px;font-family:Arial,Helvetica,sans-serif">
                <h2 style="margin:0 0 8px;color:#173d31;font-size:18px;line-height:24px">Change your temporary password</h2>
                <p style="margin:0;color:#587268;font-size:15px;line-height:24px">After signing in, open your dashboard and click the Change Password button. Enter your new password, confirm it, and click Update Password. Choose a strong, unique password and keep your login details private. If a password-change prompt appears during your first login, complete that prompt before continuing to your dashboard.</p>
              </td></tr>
              <tr><td align="center" style="padding:0 36px 28px">${actionUrl ? `<table role="presentation" cellspacing="0" cellpadding="0" border="0"><tr><td bgcolor="#16845b" style="border-radius:8px"><a href="${escapeHtml(actionUrl)}" style="display:inline-block;padding:14px 30px;color:#ffffff;font-family:Arial,Helvetica,sans-serif;font-size:15px;font-weight:bold;text-decoration:none">Log in to ${portalName}</a></td></tr></table>` : ''}</td></tr>
              <tr><td bgcolor="#173d31" style="padding:18px 34px;color:#bcd2c9;font-family:Arial,Helvetica,sans-serif;font-size:11px;line-height:17px"><strong style="color:#ffffff">CMBank HRIS</strong> • HR Department<br>This is an automated account message. Keep your login details private.</td></tr>
            </table>
          </td></tr></table>
        </body></html>`
    };
  }
  return {
    subject,
    text: `${text}${actionUrl ? ` Open HR: ${actionUrl}` : ''}`,
    html: `<!doctype html>
      <html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(subject)}</title></head>
      <body style="margin:0;padding:0;background-color:#f3f7f5">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" bgcolor="#f3f7f5">
          <tr><td align="center" style="padding:36px 14px">
            <table role="presentation" width="600" cellspacing="0" cellpadding="0" border="0" style="width:100%;max-width:600px;border:1px solid #dce9e3;background:#ffffff">
              <tr><td bgcolor="#145c43" style="padding:26px 32px;background-color:#145c43">
                <table role="presentation" cellspacing="0" cellpadding="0" border="0"><tr>
                  <td width="46" height="46" align="center" valign="middle" bgcolor="#ffffff" style="width:46px;height:46px;border-radius:8px;color:#145c43;font-family:Arial,Helvetica,sans-serif;font-size:17px;font-weight:bold">HR</td>
                  <td valign="middle" style="padding-left:14px;color:#ffffff;font-family:Arial,Helvetica,sans-serif"><div style="font-size:22px;font-weight:bold;line-height:26px">CMBank HRIS</div><div style="padding-top:3px;color:#cde8dc;font-size:11px;line-height:15px;letter-spacing:1px">PEOPLE &bull; PERFORMANCE &bull; GROWTH</div></td>
                </tr></table>
              </td></tr>
              <tr><td style="padding:38px 32px 34px 32px">
                <table role="presentation" cellspacing="0" cellpadding="0" border="0"><tr><td bgcolor="#eaf7f0" style="padding:6px 11px;color:#16734e;font-family:Arial,Helvetica,sans-serif;font-size:11px;font-weight:bold;letter-spacing:.6px">${key === 'leave_approved' ? 'STAFF ABSENCE NOTICE' : 'PERFORMANCE UPDATE'}</td></tr></table>
                <h1 style="margin:20px 0 14px 0;color:#123f30;font-family:Arial,Helvetica,sans-serif;font-size:27px;line-height:35px;font-weight:bold">${escapeHtml(subject)}</h1>
                <p style="margin:0;color:#557167;font-family:Arial,Helvetica,sans-serif;font-size:16px;line-height:26px">${escapeHtml(text)}</p>
                ${action}
              </td></tr>
              <tr><td bgcolor="#eef6f2" style="padding:18px 32px;border-top:1px solid #dce9e3;background-color:#eef6f2;color:#70857d;font-family:Arial,Helvetica,sans-serif;font-size:12px;line-height:18px">This message was sent by HR Department. Please do not reply to this automated email.</td></tr>
            </table>
          </td></tr>
        </table>
      </body></html>`
  };
}

async function sendWithResend({ recipients, templateKey, payload }) {
  const apiKey = resendApiKey.value();
  const fromEmail = resendFromEmail.value();
  if (!apiKey || !fromEmail) throw new HttpsError('failed-precondition', 'Resend email delivery is not configured.');
  const recipientsByEmail = new Map();
  recipients.forEach(value => {
    const email = String(typeof value === 'string' ? value : value?.email || '').trim().toLowerCase();
    if (email && !recipientsByEmail.has(email)) recipientsByEmail.set(email, {email, name:typeof value === 'string' ? '' : String(value.name || '')});
  });
  const uniqueRecipients = [...recipientsByEmail.values()];
  const batches = [];
  for (let index = 0; index < uniqueRecipients.length; index += 100) batches.push(uniqueRecipients.slice(index, index + 100));
  for (const batch of batches) {
    const response = await fetch('https://api.resend.com/emails/batch', {
      method: 'POST',
      headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(batch.map(recipient => ({ from: `${templateKey === 'intranet_welcome' ? 'CMBank Intranet' : 'CMBank HRIS'} <${fromEmail}>`, to: [recipient.email], ...notificationTemplate(templateKey, {...payload, recipient_name:recipient.name || payload?.recipient_name}) })))
    });
    if (!response.ok) throw new HttpsError('internal', `Resend rejected the request: ${await response.text()}`);
  }
  return { ok: true, sent: uniqueRecipients.length, batches: batches.length, provider: 'resend' };
}

exports.sendNotificationEmail = onCall({ secrets: [resendApiKey, resendFromEmail] }, async request => {
  try {
    const profile = await requireProfile(request);
    const recipients = [...new Set((request.data?.recipients || []).map(value => String(value || '').trim().toLowerCase()).filter(Boolean))];
    if (!recipients.length) return { ok: true, skipped: true, sent: 0 };
    if (!['admin', 'super_admin'].includes(String(profile.user_type || '').toLowerCase())) {
      const allowed = await db.collection('staff').where('organization_id', '==', profile.organization_id).get();
      const emails = new Set(allowed.docs.map(doc => String(doc.data().email || '').toLowerCase()));
      if (recipients.some(email => !emails.has(email))) throw new HttpsError('permission-denied', 'Recipients must belong to your organization.');
    }
    return await sendWithResend({
      recipients,
      templateKey: String(request.data?.templateKey || ''),
      payload: request.data?.payload || {}
    });
  } catch (error) {
    if (error instanceof HttpsError) throw error;
    return { ok: false, error: error?.message || String(error), code: error?.code || 'resend_error' };
  }
});

exports.notifyAppraisalCycle = onCall({ secrets: [resendApiKey, resendFromEmail] }, async request => {
  const profile = await requireProfile(request);
  requireRole(profile, 'hr', 'admin');
  const organizationId = ['admin', 'super_admin'].includes(String(profile.user_type || '').toLowerCase())
    ? request.data?.organizationId
    : profile.organization_id;
  if (!organizationId) throw new HttpsError('failed-precondition', 'Organization details are missing.');
  const staffSnapshot = await db.collection('staff').where('organization_id', '==', organizationId).get();
  const orgStaff = staffSnapshot.docs
    .map(doc => ({ id: doc.id, ...doc.data() }))
    .filter(row => String(row.status || '').toLowerCase() === 'active');
  const staffById = new Map(orgStaff.map(row => [String(row.id), row]));
  const staffByEmail = new Map(orgStaff.filter(row => row.email).map(row => [String(row.email).trim().toLowerCase(), row]));
  // Only people with active HR app access receive the cycle email.
  const accessSnapshot = await db.collection('app_access').where('apps', 'array-contains', 'hr').get();
  const seenEmails = new Set();
  const recipients = [];
  accessSnapshot.docs.forEach(doc => {
    const access = doc.data();
    if (String(access.status || '').toLowerCase() !== 'active') return;
    const staff = staffById.get(String(access.staff_id || doc.id)) || staffByEmail.get(String(access.email || '').trim().toLowerCase());
    const email = String(staff?.email || '').trim();
    if (!staff || !email || seenEmails.has(email.toLowerCase())) return;
    seenEmails.add(email.toLowerCase());
    recipients.push({email, name:String(staff.first_name || staff.other_names || staff.name || '').trim().split(/\s+/)[0] || 'Colleague'});
  });
  if (!recipients.length) throw new HttpsError('failed-precondition', 'No active HR app users with email addresses were found.');
  let submissionStart = request.data?.submissionStart, submissionDeadline = request.data?.submissionDeadline;
  let openingLabel = String(request.data?.startDate || ''), closingLabel = String(request.data?.endDate || '');
  if (submissionStart || submissionDeadline) {
    const validDate = value => /^\d{4}-\d{2}-\d{2}$/.test(value || '') && Number.isFinite(new Date(value + 'T12:00:00Z').getTime()) && new Date(value + 'T12:00:00Z').toISOString().slice(0,10) === value;
    if (!validDate(submissionStart) || !validDate(submissionDeadline) || submissionDeadline < submissionStart) throw new HttpsError('invalid-argument', 'Choose a valid appraisal submission opening and closing date.');
    const format = value => new Date(value + 'T12:00:00+01:00').toLocaleDateString('en-GB', {timeZone:'Africa/Lagos',day:'numeric',month:'short',year:'numeric'});
    openingLabel = format(submissionStart); closingLabel = format(submissionDeadline);
  }
  return sendWithResend({
    recipients,
    templateKey: 'appraisal_cycle_started',
    payload: {
      cycle_label: String(request.data?.cycleLabel || ''),
      start_date: openingLabel,
      end_date: closingLabel,
      submission_deadline: submissionDeadline ? closingLabel : '',
      action_url: String(request.data?.actionUrl || '')
    }
  });
});

exports.sendStaffWelcomeEmail = onCall({ secrets: [resendApiKey, resendFromEmail] }, async request => {
  const profile = await requireProfile(request);
  requireRole(profile, 'hr', 'admin');
  const staffId = String(request.data?.staffId || '').trim();
  if (!staffId) throw new HttpsError('invalid-argument', 'Staff ID is required.');

  const staffSnapshot = await db.collection('staff').doc(staffId).get();
  if (!staffSnapshot.exists) throw new HttpsError('not-found', 'The staff record was not found.');
  const staff = staffSnapshot.data();
  const organizationId = staff.organization_id ?? null;
  if (profile.user_type !== 'admin' && profile.user_type !== 'super_admin' && String(organizationId) !== String(profile.organization_id)) {
    throw new HttpsError('permission-denied', 'HR can send login details only to staff in their organization.');
  }

  const email = String(staff.email || '').trim().toLowerCase();
  const temporaryPassword = String(request.data?.temporaryPassword || '');
  if (!email) throw new HttpsError('failed-precondition', 'The staff record has no email address.');
  if (!temporaryPassword) throw new HttpsError('invalid-argument', 'Temporary password is required.');

  let user;
  try {
    user = await getAuth().getUserByEmail(email);
    await getAuth().updateUser(user.uid, { password: temporaryPassword, displayName: staff.name || `${staff.surname || ''} ${staff.other_names || ''}`.trim() || undefined });
  } catch (error) {
    if (error.code !== 'auth/user-not-found') throw error;
    user = await getAuth().createUser({ email, password: temporaryPassword, displayName: staff.name || `${staff.surname || ''} ${staff.other_names || ''}`.trim() || undefined });
  }
  const existingSupportProfile = (await db.collection('user_profiles').doc(user.uid).get()).data() || {};
  const resetProfile = preserveSupportAccess({
    email,
    staff_id: staffId,
    organization_id: organizationId,
    user_type: String(staff.user_type || 'staff').toLowerCase(),
    must_change_password: true,
    must_complete_profile: true,
    profile_completion_due_at: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString()
  }, existingSupportProfile);
  await db.collection('user_profiles').doc(user.uid).set(resetProfile, { merge: true });
  await getAuth().setCustomUserClaims(user.uid, { ...user.customClaims, organization_id: organizationId, user_type: resetProfile.user_type, staff_id: staffId, support_enabled: resetProfile.support_enabled });

  // Give new HR-sent logins a default HR app entry as Staff, without overwriting an existing assignment.
  const accessRef = db.collection('app_access').doc(staffId);
  if (!(await accessRef.get()).exists) {
    await accessRef.set({ email, staff_id: staffId, status: 'active', apps: ['hr'], roles: { hr: 'staff' }, updated_at: new Date().toISOString(), updated_by: request.auth.uid });
  }

  return sendWithResend({
    recipients: [email],
    templateKey: request.data?.welcomeType === 'intranet' ? 'intranet_welcome' : 'staff_welcome',
    payload: {
      login_email: email,
      temporary_password: temporaryPassword,
      action_url: String(request.data?.actionUrl || PUBLIC_APP_BASE_URL)
    }
  });
});

exports.aiAssistant = onCall({ timeoutSeconds: 60, secrets: openaiApiKey ? [openaiApiKey] : [] }, async request => {
  const profile = await requireProfile(request);
  const message = String(request.data?.message || '').trim();
  if (!message) throw new HttpsError('invalid-argument', 'Message is required.');
  const apiKey = openaiApiKey?.value();
  if (!apiKey) throw new HttpsError('failed-precondition', 'AI assistant secret is not configured.');
  const changeRequest = /\b(approve|reject|delete|remove|create|add|update|edit|change|assign|pay|send)\b/i.test(message);
  if (changeRequest) return { reply: 'I can explain the workflow and help draft information, but use the relevant HR form to change or approve records.' };
  const history = Array.isArray(request.data?.history) ? request.data.history.slice(-8) : [];
  const response = await fetch('https://api.openai.com/v1/responses', {
    method: 'POST',
    headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: process.env.AI_ASSISTANT_MODEL || 'gpt-5-mini',
      instructions: `You are the read-only HR assistant. User role: ${profile.user_type}. Give concise guidance about the current HRMS page. Never claim to have modified data.`,
      input: [...history, { role: 'user', content: message }]
    })
  });
  const data = await response.json();
  if (!response.ok) throw new HttpsError('internal', data?.error?.message || 'AI service request failed.');
  const reply = data.output_text || (data.output || []).flatMap(item => item.content || []).find(item => item.type === 'output_text')?.text;
  return { reply: reply || 'I could not generate a response.' };
});

exports.supersetGuestToken = onCall(async request => {
  const profile = await requireProfile(request);
  requireRole(profile, 'hr', 'admin');
  const domain = String(process.env.SUPERSET_DOMAIN || '').replace(/\/+$/, '');
  const username = process.env.SUPERSET_USERNAME;
  const password = process.env.SUPERSET_PASSWORD;
  const dashboardId = String(request.data?.dashboardId || process.env.SUPERSET_DASHBOARD_ID || '');
  if (!domain || !username || !password || !dashboardId) throw new HttpsError('failed-precondition', 'Superset is not configured.');
  const login = await fetch(`${domain}/api/v1/security/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username, password, provider: 'db', refresh: true }) });
  const loginData = await login.json();
  if (!login.ok || !loginData.access_token) throw new HttpsError('internal', 'Superset login failed.');
  const rules = profile.user_type === 'hr' ? [{ clause: `organization_id = ${String(profile.organization_id).replace(/[^0-9-]/g, '')}` }] : [];
  const guest = await fetch(`${domain}/api/v1/security/guest_token/`, {
    method: 'POST', headers: { Authorization: `Bearer ${loginData.access_token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ user: { username: profile.email || profile.uid, first_name: profile.user_type, last_name: 'HR' }, resources: [{ type: 'dashboard', id: dashboardId }], rls: rules })
  });
  const guestData = await guest.json();
  if (!guest.ok || !guestData.token) throw new HttpsError('internal', 'Superset guest access failed.');
  return { token: guestData.token, supersetDomain: domain, dashboardId };
});



exports.createSupportManagedUser = require('./support-users').createSupportManagedUser(sendWithResend, [resendApiKey, resendFromEmail]);

exports.updateSupportManagedUser = require('./support-users').updateSupportManagedUser;

exports.resolveMandateAccount = require('./mandate-account').resolveMandateAccount;

exports.assignStaffSupport = require('./support-users').assignStaffSupport;
exports.fmsApi = require('./fms').fmsApi;
exports.hrCleanup = require('./hr-cleanup').hrCleanup;
exports.voucherCleanup = require('./voucher-cleanup').voucherCleanup;
exports.hrRestoreStaff = require('./hr-restore').hrRestoreStaff;
exports.fmsFiles = require('./fms-files').fmsFiles;
exports.assetDocs = require('./asset-docs').assetDocs;
exports.staffCommunicationsPhotos = require('./staff-communications-photos').staffCommunicationsPhotos;

exports.voucherDocs = require('./voucher-docs').voucherDocs;
