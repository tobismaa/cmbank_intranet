import { applicationDefault, getApps, initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';

const app = getApps()[0] || initializeApp({ credential: applicationDefault(), projectId: process.env.FIREBASE_PROJECT_ID || 'hrhub-b943c' });
const db = getFirestore(app);

const probes = [
  ['staff by organization and name', 'staff', [['where', 'organization_id', '==', '__audit__'], ['orderBy', 'name', 'asc']]],
  ['active staff by organization and name', 'staff', [['where', 'organization_id', '==', '__audit__'], ['where', 'status', '==', 'active'], ['orderBy', 'name', 'asc']]],
  ['roles by organization and name', 'roles', [['where', 'organization_id', '==', '__audit__'], ['orderBy', 'name', 'asc']]],
  ['KPI groups by organization', 'kpi_groups', [['where', 'organization_id', '==', '__audit__'], ['orderBy', 'created_at', 'desc']]],
  ['KPI items by group', 'kpi_group_items', [['where', 'group_id', '==', '__audit__'], ['orderBy', 'sort_order', 'asc']]],
  ['staff KPI history', 'staff_kpi_progress', [['where', 'staff_id', '==', '__audit__'], ['orderBy', 'created_at', 'desc']]],
  ['staff KPI period', 'staff_kpi_progress', [['where', 'staff_id', '==', '__audit__'], ['where', 'period_start', '>=', '2026-01-01'], ['where', 'period_end', '<=', '2026-12-31'], ['orderBy', 'parameter_name', 'asc']]],
  ['pending KPI by organization', 'staff_kpi_progress', [['where', 'organization_id', '==', '__audit__'], ['where', 'status', '==', 'pending_hr'], ['orderBy', 'updated_at', 'desc']]],
  ['leave history', 'leave_requests', [['where', 'staff_id', '==', '__audit__'], ['orderBy', 'created_at', 'desc']]],
  ['supervisor leave queue', 'leave_requests', [['where', 'supervisor_id', '==', '__audit__'], ['where', 'status', '==', 'pending_supervisor'], ['orderBy', 'created_at', 'desc']]],
  ['appraisal history', 'appraisals', [['where', 'staff_id', '==', '__audit__'], ['orderBy', 'created_at', 'desc']]],
  ['supervisor appraisal queue', 'appraisals', [['where', 'supervisor_id', '==', '__audit__'], ['where', 'status', '==', 'submitted'], ['orderBy', 'updated_at', 'desc']]],
  ['staff deposits', 'deposit_transactions', [['where', 'staff_id', '==', '__audit__'], ['orderBy', 'transaction_date', 'desc'], ['orderBy', 'created_at', 'desc']]],
  ['deposit approval queue', 'deposit_transactions', [['where', 'organization_id', '==', '__audit__'], ['where', 'status', '==', 'pending_hr'], ['orderBy', 'created_at', 'desc']]],
  ['approved KPI deposits', 'deposit_transactions', [['where', 'kpi_progress_id', '==', '__audit__'], ['where', 'status', '==', 'approved'], ['orderBy', 'transaction_date', 'desc']]],
  ['staff payslips', 'payslips', [['where', 'staff_id', '==', '__audit__'], ['orderBy', 'year', 'desc'], ['orderBy', 'month', 'desc']]],
  ['recipient notifications', 'notifications', [['where', 'recipient_id', '==', '__audit__'], ['orderBy', 'created_at', 'desc']]],
  ['recipient email notifications', 'notifications', [['where', 'recipient_email', '==', '__audit__'], ['orderBy', 'created_at', 'desc']]],
  ['staff training period', 'employee_trainings', [['where', 'staff_id', '==', '__audit__'], ['where', 'start_date', '<=', '2026-12-31'], ['where', 'end_date', '>=', '2026-01-01']]],
];

const failures = [];
for (const [name, collection, operations] of probes) {
  let query = db.collection(collection);
  for (const [method, ...args] of operations) query = query[method](...args);
  try {
    await query.limit(1).get();
    console.log(`OK ${name}`);
  } catch (error) {
    failures.push({ name, code: error.code, message: error.message });
    console.error(`FAIL ${name}: ${error.message}`);
  }
}

if (failures.length) {
  console.error(`${failures.length} Firestore query probe(s) failed.`);
  process.exitCode = 1;
} else {
  console.log(`All ${probes.length} Firestore query probes passed.`);
}
