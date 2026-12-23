import {sharedApp,sharedAuth,sharedDb} from '../../shared-app-session.js?v=20261016-idle-logout';
import {getStorage} from 'https://www.gstatic.com/firebasejs/12.18.0/firebase-storage.js';
export const auth=sharedAuth;
export const db=sharedDb;
export const storage=getStorage(sharedApp);
export const WORKFLOW_STEPS = {
  initiated:      { label: "Initiated", next: "operations", previous: null },
  operations:     { label: "Operations Review", next: "fincon", previous: "initiated" },
  fincon:         { label: "FinCon Vetting", next: "iad", previous: "operations" },
  iad:            { label: "Internal Control", next: "coo", previous: "fincon" },
  coo:            { label: "COO Approval", next: "posting", previous: "iad" },
  posting:        { label: "Operations Posting", next: "settlement", previous: "coo" },
  settlement:     { label: "Settlement", next: "completed", previous: "posting" },
  completed:      { label: "Completed", next: null, previous: "settlement" }
};

// 👥 Role Permissions (Who can do what)
export const ROLE_PERMISSIONS = {
  initiator:  ['create_voucher', 'view_own', 'edit_if_sent_back'],
  operations: ['view_assigned', 'enter_gl_code', 'enter_reference', 'approve_to_fincon', 'send_back'],
  fincon:     ['view_assigned', 'approve', 'send_back'],
  iad:        ['view_assigned', 'approve', 'send_back'],
  coo:        ['view_assigned', 'approve_final', 'redirect_to_posting', 'send_back'],
  admin:      ['all']
};

// 🎨 UI Helpers
export const STATUS_COLORS = {
  pending_operations: '#3b82f6',
  pending_iad: '#8b5cf6',
  pending_fincon: '#ec4899',
  pending_coo: '#f59e0b',
  pending_posting: '#10b981',
  pending_settlement: '#6366f1',
  completed: '#22c55e',
  sent_back: '#ef4444',
  rejected: '#dc2626'
};
