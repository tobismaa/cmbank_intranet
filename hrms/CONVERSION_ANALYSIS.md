> Historical planning document: this describes the pre-Firebase architecture. Current setup is documented in README.md and docs/FIREBASE_OPERATIONS.md.

# HR Manager - React/Next.js Conversion Analysis

## Executive Summary
The hrmanager application is a multi-role HR management system built with vanilla HTML/CSS/JS and Supabase. It consists of three main role-based portals: Admin, HR, and Staff. The codebase is modular with shared utilities and is ready for component-based React conversion.

---

## 1. ADMIN PORTAL PAGES

### 1.1 admin-dashboard.html
**Purpose:** Super admin overview dashboard  
**Key Data Elements:**
- Stat cards: Total Organizations, Total Staff, Monthly Revenue, Pending Leave, Signup Requests
- Recent Organizations table (with pagination)
- DOM Elements: `.stat-value` (IDs: `totalOrgs`, `totalStaff`, `monthlyRevenue`, `pendingLeave`, `pendingSignups`)
- Table: `#recentOrgsList` (tbody)

**Supabase Operations:**
- Query: `organizations` (SELECT with pagination)
- Query: `staff` (COUNT across all orgs)
- Query: `subscriptions` (SUM revenue)
- Query: `leave_requests` (COUNT pending)
- Query: `signup_requests` (COUNT pending)

**JavaScript Functions Called:**
- `displayCurrentDate()` - formats current date
- `checkAuth()` - validates session
- `loadHRData()` - loads organization context
- `loadStats()` - populates stat cards
- `loadPendingApprovals()` - leave/appraisal counts
- `loadRoles()` - available roles
- `loadStaffOverview()` - staff listing
- `setupEventListeners()` - modal/button handlers
- `setupModals()` - modal initialization

**Navigation Links:**
- admin-organizations.html
- admin-staff.html
- admin-subscriptions.html
- admin-reports.html
- admin-settings.html
- Logout: ../index.html

---

### 1.2 admin-staff.html
**Purpose:** Manage all staff across organizations  
**Key Data Elements:**
- Filters: Search (name/email), Organization dropdown, User Type dropdown
- Staff table: Name, Email, Organization, Role, Level, Type, Status, Actions
- Modal: Add Staff form (name, email, password, org, role, level, etc.)
- Pagination controls

**Supabase Operations:**
- Query: `staff` (filtered with organization/type, paginated)
- Query: `organizations` (for dropdown)
- Insert: `staff` (create new staff)
- Update: `staff` (edit staff details)
- Delete: `staff` (remove staff)

**JavaScript Functions Called:**
- `loadStaff()` - fetch paginated staff list
- `showAddStaffModal()` - display add modal
- `saveStaff()` - insert/update staff
- `deleteStaff(staffId)` - remove staff
- `filterStaff()` - apply search/filter

**Navigation Links:**
- Back to dashboard or organizations

---

### 1.3 admin-organizations.html
**Purpose:** Manage all organizations, view subscriptions, plan assignments  
**Key Data Elements:**
- Filters: Search org name, Status dropdown, Plan dropdown
- Organizations table: Name, Contact, Staff Count, Plan, Status, Joined, Actions
- Modal: Add/Edit Organization with detailed fields
- Organization detail view modal (800px)

**Supabase Operations:**
- Query: `organizations` (filtered, paginated)
- Query: `staff` (COUNT per organization)
- Insert: `organizations`
- Update: `organizations` (name, status, plan, etc.)
- Query: `subscriptions` (for org's plan info)

**JavaScript Functions Called:**
- `loadOrganizations()` - fetch list
- `showAddOrgModal()` - create new
- `viewOrgDetails(orgId)` - view detail modal
- `updateOrgStatus(orgId, status)` - change status
- `updateOrgPlan(orgId, plan)` - change plan

**Navigation Links:**
- admin-staff.html
- View all at top right button

---

### 1.4 admin-reports.html
**Purpose:** System-wide reports and analytics  
**Key Data Elements:**
- Report type selector: Organizations, Staff, Revenue
- Summary stat cards: Total Orgs, Total Staff, Monthly Revenue, Active Orgs
- Dynamic report table (switches columns based on report type)
- Table ID: `#reportTableHead`, `#reportTableBody`

**Supabase Operations:**
- Query: `organizations` (COUNT)
- Query: `staff` (COUNT)
- Query: `subscriptions` (SUM revenue)
- Query: Generate report datasets based on type

**JavaScript Functions Called:**
- `generateReport()` - fetch and display report data
- `exportReport()` - download CSV/PDF

**Navigation Links:**
- Back to admin menu

---

### 1.5 admin-settings.html
**Purpose:** System configuration and settings  
**Key Data Elements:**
- Settings tabs: General, Email Templates, Subscription Plans, Security, System
- General Settings form: System Name, Email, Support Email, Address, Currency, Date Format
- Form controls stored in localStorage initially

**Supabase Operations:**
- None (currently localStorage, but should query `settings` table)

**JavaScript Functions Called:**
- `showSettingsTab(tabName)` - switch tabs
- `saveGeneralSettings()` - persist settings
- `loadEmailTemplates()` - display email customization

**Navigation Links:**
- Back to dashboard

---

### 1.6 admin-subscriptions.html
**Purpose:** Monitor subscription plans and billing  
**Key Data Elements:**
- Stat cards: Monthly Revenue, Active Subscriptions, Trial Orgs, Avg Revenue per Org
- Filters: Search org, Plan filter, Status filter
- Subscriptions table: Organization, Plan, Status, Amount, Staff Count, Joined, Actions
- Pagination

**Supabase Operations:**
- Query: `subscriptions` (filtered, paginated)
- Query: `organizations` (for subscription details)
- Update: `subscriptions` (change status, update plan)
- Query: `staff` (COUNT per organization)

**JavaScript Functions Called:**
- `loadSubscriptions()` - fetch list
- `updateSubscriptionStatus(subId, status)` - change status
- `generateInvoice(subId)` - create invoice

**Navigation Links:**
- admin-reports.html
- Manage organizations

---

## 2. HR PORTAL PAGES

### 2.1 hr-dashboard.html
**Purpose:** HR manager overview with approval queue  
**Key Data Elements:**
- Stat cards: Total Staff, Pending Leave, Pending Appraisals, Payroll This Month
- Welcome banner with current user name
- Approval Queue section with tabs (Leave Requests, Appraisal Reviews)
- Leave approvals table: Employee, Leave Type, Start Date, End Date, Days, Status, Actions
- Appraisal reviews table: Employee, Status, Rating, Actions

**Supabase Operations:**
- Query: `staff` (COUNT for organization)
- Query: `leave_requests` (status='pending_hr')
- Query: `appraisals` (status='pending_supervisor' or 'pending_hr')
- Query: `organizations` (for context)
- Query: `payroll_levels` + `payroll_level_items` (for salary computation)

**JavaScript Functions Called:**
- `loadHRData()` - load organization context
- `loadStats()` - populate stat cards
- `loadPendingApprovals()` - fetch pending items
- `approveLeave(leaveId)` - approve leave request
- `rejectLeave(leaveId, reason)` - reject leave
- `loadPendingRoles()` - fetch available roles
- `ensurePayrollCache()` - cache payroll levels

**Navigation Links:**
- hr-staff.html (Add Staff button)
- hr-roles.html
- hr-appraisal.html
- hr-leave.html
- hr-payroll.html
- Logout

---

### 2.2 hr-staff.html
**Purpose:** Manage organization's staff  
**Key Data Elements:**
- Filters: Search by name/email, Role dropdown, Level dropdown, Status dropdown
- Staff table: Staff No, Name, Email, Role, Level, Status, Leave Balance, Account No, Actions
- Modal: Add New Staff form (name, staff number, email, DOB, phone, address, role, level, salary, account details, etc.)
- Pagination

**Supabase Operations:**
- Query: `staff` (organization_id, filtered, paginated)
- Query: `roles` (for dropdown)
- Insert: `staff`
- Update: `staff` (edit any field)
- Delete: `staff` (deactivate/remove)
- Query: `leave_balances` (for each staff)

**JavaScript Functions Called:**
- `loadStaff()` - fetch staff for organization
- `showAddStaffModal()` - display modal
- `saveStaff()` - create/update staff
- `deleteStaff(staffId)` - deactivate staff
- `editStaff(staffId)` - load into edit modal

**Navigation Links:**
- Back to dashboard
- Edit page URL: `?add=1` for quick add

---

### 2.3 hr-leave.html
**Purpose:** Manage leave requests and approvals  
**Key Data Elements:**
- Stat cards: Pending Requests, Approved This Month, Total Days, Employees on Leave
- Filters: Status dropdown, Search employee, Month filter
- Leave table: Employee, Leave Type, Start Date, End Date, Days, Reason, Status, Approved By, Actions
- Modal: Leave Policy editor

**Supabase Operations:**
- Query: `leave_requests` (filtered by status, month)
- Query: `staff` (for employee names)
- Query: `leave_policies` (for policy display)
- Update: `leave_requests` (approve/reject)
- Query: `leave_types` (available types)

**JavaScript Functions Called:**
- `loadLeaveRequests()` - fetch pending/all requests
- `approveLeave(leaveId)` - approve request
- `rejectLeave(leaveId, reason)` - reject request
- `showLeavePolicyModal()` - display policy modal
- `exportLeaveReport()` - download report

**Navigation Links:**
- Back to dashboard
- Export report button

---

### 2.4 hr-payroll.html
**Purpose:** Run payroll, manage salary levels and deductions/allowances  
**Key Data Elements:**
- Header: Month/Year selector, Run Payroll button, Export Excel button
- Stat cards: Total Payroll, Total Allowances, Total Deductions, Staff Count
- Payroll Levels section: Table showing salary levels, basic salary, etc.
- Modal: Add salary level with items (allowances/deductions)
- Payroll calculation uses Nigeria 2026 tax bands

**Supabase Operations:**
- Query: `payroll_levels` (organization_id, ordered by name)
- Query: `payroll_level_items` (with type: allowance/deduction)
- Query: `staff` (with payroll_level_id, salary)
- Insert: `payroll_levels`
- Update: `payroll_level_items`
- Insert: `payslips` (when run payroll)

**JavaScript Functions Called:**
- `runPayroll()` - compute and save payslips
- `loadPayrollLevels()` - fetch levels
- `showAddLevelModal()` - add new payroll level
- `computePayrollFromLevel(level, items)` - calculate gross, net, tax
- `computeNigeria2026MonthlyTax()` - apply Nigerian tax formula
- `exportPayroll()` - export to Excel

**Tax Calculation Logic:**
- Federal tax bands: 0-800k (0%), 800k-3M (15%), 3M-12M (18%), 12M-25M (21%), 25M-50M (23%), 50M+ (25%)
- Deductions: Pension (8%), NHF (2.5%), NHIS (5%)

**Navigation Links:**
- Back to dashboard

---

### 2.5 hr-roles.html
**Purpose:** Create roles and define appraisal parameters  
**Key Data Elements:**
- Roles grid: Display as cards with role name, description, button to view/assign
- Modal 1: Create/Edit Role form with dynamic parameters section
- Modal 2: View Role Details
- Modal 3: Assign Role to Staff with staff selector

**Supabase Operations:**
- Query: `roles` (organization_id)
- Insert: `roles`
- Update: `roles`
- Delete: `roles`
- Query: `appraisal_parameters` (for role)
- Insert: `appraisal_parameters`
- Query: `staff` (for assignment)
- Update: `staff` (set role)

**JavaScript Functions Called:**
- `loadRoles()` - fetch all roles for organization
- `showCreateRoleModal()` - create new role
- `saveRole()` - save role and parameters
- `showViewRoleModal(roleId)` - view role details
- `showAssignRoleModal(roleId)` - assign to staff
- `addParameterRow()` - add dynamic parameter

**Navigation Links:**
- Back to dashboard

---

### 2.6 hr-appraisal.html
**Purpose:** Manage appraisal cycles and reviews  
**Key Data Elements:**
- Info banner: "Scoring Model: 30% Self + 70% Supervisor"
- Stat cards: Pending, Supervisor Review, Completed, Average Rating
- Filters: Status dropdown, Department dropdown, Search staff
- Appraisals table: Quarter, Period, Total Staff, Pending, Supervisor Review, Completed, Model, Average Rating, Actions
- Pagination

**Supabase Operations:**
- Query: `appraisal_cycles` (organization_id)
- Query: `appraisals` (cycle_id, filtered)
- Insert: `appraisal_cycles`
- Update: `appraisals` (supervisor review, completion)
- Query: `staff` (for cycle assignment)
- Query: `roles` (for parameters)

**JavaScript Functions Called:**
- `startNewCycle()` - create new appraisal cycle
- `loadAppraisals()` - fetch cycles and appraisals
- `viewAppraisalDetails(appraisalId)` - open detail modal

**Navigation Links:**
- Back to dashboard

---

## 3. STAFF PORTAL PAGES

### 3.1 staff-dashboard.html
**Purpose:** Employee personal dashboard  
**Key Data Elements:**
- Welcome banner with staff name
- Stat cards: Appraisal Status, Pending Leave, Performance Rating (hidden: Leave Balance)
- Recent Leave Requests table (last 5): Start Date, End Date, Days, Status, Approved By
- Quick Actions section

**Supabase Operations:**
- Query: `staff` (current user by email)
- Query: `leave_requests` (staff_id, limit 5)
- Query: `appraisals` (staff_id, current cycle)
- Query: `organizations` (org name)

**JavaScript Functions Called:**
- `checkAuth()` - validate session
- `loadStaffData()` - fetch current staff record
- `loadDashboardLeaveStats()` - pending leave count
- `loadDashboardAppraisalStatus()` - appraisal status

**Navigation Links:**
- staff-leave.html
- staff-appraisal.html
- staff-payslips.html
- Logout

---

### 3.2 staff-leave.html
**Purpose:** Request and track leave  
**Key Data Elements:**
- Stat cards: Pending, Approved, Rejected (all time)
- Leave Requests table: Type, Start, End, Days, Reason, Status, Approved By, Actions (withdraw/view details)
- Leave Summary table: Leave Type, Total (Year), Taken (Year), Left
- Modal: New Leave Request form

**Supabase Operations:**
- Query: `leave_requests` (staff_id)
- Insert: `leave_requests` (new request)
- Update: `leave_requests` (withdraw if pending_staff status)
- Query: `leave_types` (available types)
- Query: `leave_balances` (current balance)

**JavaScript Functions Called:**
- `loadLeaveRequests()` - fetch staff's leave requests
- `showNewLeaveModal()` - display request form
- `submitLeaveRequest()` - create request
- `withdrawLeaveRequest(leaveId)` - cancel if eligible
- `loadLeaveSummary()` - fetch type-based summary

**Navigation Links:**
- Back to dashboard
- New Request button

---

### 3.3 staff-approvals.html
**Purpose:** Supervisor approvals (leave & appraisals)  
**Key Data Elements:**
- Tabs: Leave Requests, Appraisals
- Leave tab: Table with Employee, Type, Start, End, Days, Relieving Officer, Reason, Actions (Approve/Reject)
- Appraisal tab: Table with Employee, Role, Submitted, Status, Actions (Review)
- Modal: Appraisal Review form with self-assessment and supervisor review sections

**Supabase Operations:**
- Query: `staff` (supervised by current staff, where level >= 2)
- Query: `leave_requests` (status='pending_supervisor', supervisor_id=current staff)
- Query: `appraisals` (status='pending_supervisor', supervisor_id=current staff)
- Update: `leave_requests` (approve/reject)
- Update: `appraisals` (add supervisor review/rating)

**JavaScript Functions Called:**
- `loadLeaveApprovals()` - fetch pending leave
- `loadAppraisalApprovals()` - fetch pending appraisals
- `approveLeave(leaveId)` - approve
- `rejectLeave(leaveId, reason)` - reject
- `showAppraisalReviewModal(appraisalId)` - open review
- `submitAppraisalReview()` - save supervisor review

**Navigation Links:**
- Back to dashboard

---

### 3.4 staff-appraisal.html
**Purpose:** Complete self-assessment and view appraisal results  
**Key Data Elements:**
- Appraisal card: Display current cycle appraisal
- Self-assessment form: Parameters from role, ratings (Poor/Fair/Good/Very Good/Outstanding)
- Supervisor review section (read-only if in review)
- Summary: Self score (30%), Supervisor score (70%), Final score

**Supabase Operations:**
- Query: `staff` (current user)
- Query: `appraisals` (staff_id, current cycle)
- Query: `appraisal_parameters` (for role)
- Query: `roles` (role_id)
- Update: `appraisals` (add self-assessment scores)

**JavaScript Functions Called:**
- `loadStaffData()` - get current staff
- `loadAppraisalData()` - fetch appraisal and parameters
- `renderAppraisalForm()` - display form or results
- `submitSelfAssessment()` - save ratings
- `calculateWeightedScore()` - compute final score

**Navigation Links:**
- Back to dashboard

---

### 3.5 staff-payslips.html
**Purpose:** View personal payslips and salary breakdown  
**Key Data Elements:**
- Stat cards: Basic Salary, Allowances, Deductions, Net Pay
- Year selector and Refresh button
- Payslips by Month table: Month, Basic, Allowances, Deductions, Net Pay, Status (Official/Estimate), Actions (Download)
- Modal: View detailed payslip with breakdown
- Notice message (if no official payslips run)

**Supabase Operations:**
- Query: `staff` (current user)
- Query: `payslips` (staff_id, year)
- Query: `payroll_levels` (for estimate calculation)
- Query: `payroll_level_items` (for allowances/deductions)

**JavaScript Functions Called:**
- `loadStaffData()` - get current staff
- `loadPayslips()` - fetch official payslips
- `computeEstimatePayslip()` - calculate if not run
- `showPayslipModal(payslipId)` - view details
- `downloadPayslip(payslipId)` - export PDF

**Navigation Links:**
- Back to dashboard

---

## 4. JAVASCRIPT FILES ANALYSIS

### 4.1 admin-sidebar.js
**Purpose:** Render and manage admin sidebar navigation  
**Supabase Operations:**
- Query: `admins` (email) - load admin name for display
- Auth: `supabaseClient.auth.getSession()`
- Auth: `supabaseClient.auth.signOut()`

**DOM Manipulations:**
- Creates sidebar HTML: logo, nav items, user info section
- Adds classes to `.dashboard-container`: `.modern`
- Creates mobile elements: `.sidebar-overlay`, `.sidebar-toggle-btn`, `.sidebar-refresh-btn`

**Event Listeners:**
- `#logout` - logout and redirect to index.html
- `.sidebar-chat-btn` - open support chat widget
- `.sidebar-toggle-btn` - toggle sidebar on mobile
- `.sidebar-refresh-btn` - reload page

**Reusable Utilities:**
- `activePage()` - extract current page from URL
- `item(href, icon, label, current)` - generate nav item HTML
- `ensureMobileToggle()` - create mobile nav controls
- `ensureChat()` - initialize ChatWidget

---

### 4.2 hr-script.js
**Purpose:** Load data and state for HR dashboard page  
**Supabase Operations:**
- Query: `payroll_levels` (organization_id)
- Query: `payroll_level_items` (payroll_level_id)
- Query: `staff` (organization_id, for payroll calculation)
- Query: `organizations` (context)
- Query: `roles` (organization_id)
- Query: `leave_requests` (pending)
- Query: `appraisals` (pending)
- Auth: `supabaseClient.auth.getSession()`

**DOM Manipulations:**
- Populates stat cards: `#totalStaff`, `#pendingLeave`, `#pendingAppraisals`, `#payrollTotal`
- Populates tables: `#recentOrgsList`, `#pendingLeaveList`, `#pendingAppraisalsList`
- Updates welcome banner: `#welcomeBanner`

**Event Listeners:**
- DOMContentLoaded - initialize page
- Modal close buttons
- Form submissions

**Reusable Utility Functions:**
- `ensurePayrollCache()` - cache payroll levels/items (TTL: 5 min)
- `computePayrollFromLevel(level, items)` - calculate salary breakdown
- `computeNigeria2026MonthlyTax({grossMonthly, basicMonthly})` - Nigerian tax computation
- `annualTaxNigeria2026(chargeableIncome)` - apply tax bands
- `computePayrollForStaff(staffRow)` - get staff payroll

---

### 4.3 hr-sidebar.js
**Purpose:** Render and manage HR sidebar navigation  
**Supabase Operations:**
- Query: `staff` (email, user_type='hr')
- Query: `organizations` (organization_id)
- Query: `leave_requests` (pending_hr status) - for badge count
- Query: `appraisals` (pending status) - for badge count
- Auth: `supabaseClient.auth.getSession()`
- Auth: `supabaseClient.auth.signOut()`
- Calls `window.HRNotify.bootstrap()` for notifications

**DOM Manipulations:**
- Creates sidebar: logo, nav items, user info
- Adds classes: `.modern`, removes `.rail-nav`
- Updates nav badges: `#badgeAppraisal`, `#badgeLeave`
- Creates mobile controls

**Event Listeners:**
- `#logout` - logout
- `.sidebar-chat-btn` - open support chat
- Tab buttons for support chat

**Reusable Utilities:**
- `getActivePage()` - get current page
- `navItem(href, icon, label, activePage, badgeId)` - generate nav HTML
- `loadPendingBadges()` - fetch counts for badges
- `loadSidebarUserInfo()` - load HR user details
- `ensureMobileToggle()` - mobile controls
- `getSupportContext()` - gather support ticket data

---

### 4.4 staff-script.js
**Purpose:** Load staff personal data and dashboard  
**Supabase Operations:**
- Query: `staff` (email, exact and case-insensitive)
- Query: `organizations` (for org name)
- Query: `leave_requests` (staff_id, pending) - for stat
- Query: `appraisals` (staff_id, current cycle) - for status
- Query: `staff` (supervisor_id=current staff) - check if supervisor

**DOM Manipulations:**
- Updates welcome banner: `#welcomeBanner`
- Populates staff name: `#staffName`
- Populates role: `#staffRole`
- Populates user info: `#userInfo`
- Updates dashboard stat: `#pendingLeave`, `#appraisalStatus`, `#performanceRating`

**Event Listeners:**
- DOMContentLoaded - load staff data

**Reusable Utility Functions:**
- `findStaffRowByEmail(email)` - find exact or case-insensitive match
- `loadStaffData()` - fetch current staff record
- `loadDashboardLeaveStats(staffRow)` - count pending leave
- `loadDashboardAppraisalStatus(staffRow)` - get appraisal status
- `appraisalLabelFromAverage(avg)` - convert score to label (Poor/Fair/Good/Very Good/Outstanding)
- `renderStarRating(el, value, label)` - render 5-star HTML
- `appraisalScoreFromRow(row)` - extract numeric score from appraisal row
- `labelToScore(label)` - convert label to 1-5 score
- `loadOrganizationName(organizationId)` - fetch org name with cache

---

### 4.5 staff-sidebar.js
**Purpose:** Render and manage staff sidebar navigation  
**Supabase Operations:**
- Query: `staff` (email) - get access level
- Query: `staff` (supervisor_id=current staff) - check if supervisor
- Query: `leave_requests` (staff_id, pending) - for badge
- Query: `appraisals` (staff_id, pending) - for badge
- Query: `payslips` (staff_id) - check new payslips
- Auth: `supabaseClient.auth.getSession()`
- Auth: `supabaseClient.auth.signOut()`
- Calls `window.HRNotify.bootstrap()`

**DOM Manipulations:**
- Creates sidebar: logo, nav items, user info, conditional supervisor tab
- Updates nav badges
- Sets localStorage: `staff_leave_last_seen_at`, `staff_payslip_last_seen_at`

**Event Listeners:**
- `#logout` - logout
- Supervisor approvals tab visibility

**Reusable Utilities:**
- `getCurrentStaffAccess()` - check if level 2-4 for supervisor tab
- `loadSidebarUserInfo()` - get staff name/role/org
- `loadSupervisorPendingBadge()` - count pending approvals
- `loadStaffPortalBadges()` - all badge counts
- `markViewedIfOnPage(activePage)` - record last viewed timestamp
- `applyBadge(id, count)` - update badge display

---

### 4.6 staff-common.js
**Purpose:** Shared utilities for staff portal pages  
**Supabase Operations:** None (pure utility functions)

**DOM Manipulations:**
- Creates toast container: `#toastContainer`
- Creates and appends toast elements

**Event Listeners:** None (utility only)

**Reusable Utility Functions:**
- **Formatting:**
  - `staffFormatDate(dateString)` - format to "Jan 1, 2026"
  - `staffFormatSupabaseConnectionError(error)` - format error messages
  
- **Appraisal Utilities:**
  - `appraisalRatingLevels()` - returns [{label, score}] array (Poor=1...Outstanding=5)
  - `appraisalScoreFromLabel(label)` - label string to 1-5
  - `appraisalLabelFromScore(score)` - 1-5 to label
  - `appraisalLabelFromAverage(avg)` - decimal to label with ranges
  - `appraisalScoreFromRow(row)` - extract from row object (multiple field options)
  - `appraisalLabelFromRow(row)` - get label from row
  - `appraisalRatingOptionsHtml()` - render `<option>` tags
  - `appraisalZohoMetrics(roleName, fallback)` - return default metrics for role type
  - `appraisalZohoParameters(roleName, fallback)` - get parameter names only
  - `appraisalMetricWeightForParameter(roleName, fallback, parameterName)` - get weight %
  - `appraisalWeightedAverageFromRows(rows, roleName, fallbackParameters)` - calculate final score
  
- **UI/Toast:**
  - `staffShowError(message)` - show error toast
  - `staffEnsureToastContainer()` - get or create container
  - `staffToast(message, type, title, autoHideMs)` - show toast notification

---

### 4.7 notifications.js
**Purpose:** Email notification system using EmailJS  
**Supabase Operations:** None (uses EmailJS for email delivery)

**DOM Manipulations:** None (pure JS utility)

**Event Listeners:** None (utility only)

**Reusable Utility Functions:**
- `readEmailJsConfig()` - read EmailJS config from localStorage or inline
- `getTemplateIdForKey(config, templateKey)` - get template ID by event
- `ensureEmailJsLoaded(publicKey)` - lazy-load EmailJS SDK
- `buildEmailParams({...})` - construct email template parameters
- `invokeEmailJsDelivery({recipients, templateKey, payload, organizationId, recipientRole})` - send emails

**Template Keys (Supported):**
- `leave_request_submitted`
- `leave_approved`
- `leave_rejected`
- `appraisal_submitted`
- `appraisal_supervisor_review`
- `signup_approval`

**Configuration:**
- Stored in localStorage key: `hr_emailjs_config_v1`
- Required: `publicKey`, `serviceId`, `templateId` (or `templateIds` map)
- Optional: `appName`, `fromName`

---

### 4.8 chat-widget.js
**Purpose:** Live support chat between Admin and HR (per organization)  
**Supabase Operations:**
- Query: `support_chat_messages` (filtered by date range and session)
- Insert: `support_chat_messages` (new message)
- Query: `organizations` (for admin chat org selector)
- Auth: `supabaseClient.auth.getSession()`

**DOM Manipulations:**
- Creates chat FAB button: `.chat-fab`
- Creates chat panel: `.chat-panel` with header, body, footer
- Appends to body: `.chat-widget` container

**Event Listeners:**
- `.chat-fab` - open/close panel
- `.chat-send` - send message
- `.chat-close` - close panel
- `.chat-input` - Enter key to send
- `#chatOrgSelect` (admin only) - select org context

**Reusable Utilities:**
- `createShell({mode})` - create HTML shell (mode: 'admin' or 'staff/hr')
- `parseSessionEvent(body)` - parse session metadata from message
- `formatTime(iso)` - format message time
- `dayRange()` - get today's date range for message filtering

---

### 4.9 auth.js
**Purpose:** Login form handler  
**Supabase Operations:**
- Auth: `supabaseClient.auth.signInWithPassword({email, password})`
- Query: `staff` (email) - get user_type for role-based redirect

**DOM Manipulations:**
- Gets form: `#loginForm`
- Reads inputs: `#email`, `#password`

**Event Listeners:**
- `#loginForm` submit - authenticate and redirect

**Redirect Logic:**
- `user_type='admin'` → `admin/index.html`
- `user_type='hr'` → `hr/index.html`
- `user_type='staff'` → `staff/index.html`

---

### 4.10 brand-patch.js
**Purpose:** Replace "HR Manager" text with "CMBank HRIS" globally  
**Supabase Operations:** None

**DOM Manipulations:**
- Patches document.title
- Patches all text nodes
- Patches attributes: title, placeholder, value, aria-label

**Event Listeners:** Uses MutationObserver on document.body for dynamic updates

**Reusable Utilities:**
- `replaceText(value)` - regex replace and HTML escape
- `patchNode(node)` - recursive DOM patch
- `patchDocument()` - initial patch

---

## 5. SUPABASE TABLE STRUCTURE (Inferred)

### Core Tables
- **organizations** - id, name, contact_email, plan, status, created_at
- **staff** - id, email, name, organization_id, role, level, salary, account_no, status, user_type, supervisor_id, payroll_level_id
- **roles** - id, organization_id, name, description
- **appraisal_parameters** - id, role_id, name, weight
- **appraisals** - id, staff_id, cycle_id, role_id, self_score, supervisor_score, final_score, status
- **leave_requests** - id, staff_id, type, start_date, end_date, reason, status, supervisor_id, approved_by
- **leave_types** - id, organization_id, name, days_per_year
- **leave_balances** - staff_id, leave_type_id, balance_remaining
- **subscriptions** - id, organization_id, plan, status, amount, billing_date
- **payroll_levels** - id, organization_id, name, basic_salary
- **payroll_level_items** - id, payroll_level_id, name, type (allowance/deduction), amount, percentage
- **payslips** - id, staff_id, month, year, basic, allowances, deductions, tax, net_pay, status
- **admins** - id, email, name
- **support_chat_messages** - id, sender_id, recipient_id, organization_id, message, created_at
- **signup_requests** - id, organization_name, contact_email, status, created_at
- **appraisal_cycles** - id, organization_id, name, status, period, model (30% self, 70% supervisor)

---

## 6. KEY PATTERNS & CONVENTIONS

### Authentication Flow
1. Login at index.html (login.html)
2. Supabase session retrieved
3. User redirected based on `staff.user_type` or default role
4. Session checked on each page load

### Data Flow Patterns
1. **Dashboard Load:** Check auth → Load org context → Load stats → Load tables
2. **CRUD Operations:** Show modal → Validate → Insert/Update/Delete → Reload table
3. **Notifications:** Action triggers → Send email via EmailJS → Update DB
4. **Approvals:** Fetch pending → Show in table → Click approve/reject → Update status

### Styling Conventions
- Dashboard container: `.dashboard-container.modern`
- Sidebars: `.sidebar` with nav items
- Modals: `.modal` with `.modal-content`, `.modal-header`, `.modal-body`
- Forms: `.form-group` with label + input
- Tables: `.data-table` with thead/tbody
- Stat cards: `.stat-card` with icon, value, label
- Alerts: `.page-alert` with icon, message, close button
- Toasts: `.toast` with type (error/success/info)
- Buttons: `.btn.btn-primary`, `.btn.btn-secondary`, etc.

### ID Naming Conventions
- Stat values: `#totalOrgs`, `#totalStaff`, `#monthlyRevenue` (camelCase with context prefix)
- Lists/Tables: `#recentOrgsList`, `#leaveList`, `#staffList` (camelCase, List suffix)
- Modals: `#addStaffModal`, `#leaveModal`, `#roleModal` (camelCase, Modal suffix)
- Forms: `#staffForm`, `#leaveForm` (camelCase, Form suffix)
- Filters: `#searchStaff`, `#filterStatus`, `#filterRole` (camelCase, search/filter prefix)
- Pagination: `#prevPage`, `#nextPage`, `#pageInfo`

---

## 7. CONVERSION RECOMMENDATIONS

### Phase 1: Foundation
1. **Create Next.js project structure**
   - `/app` - page routes
   - `/components` - reusable React components
   - `/hooks` - custom hooks (useAuth, useSupabase, etc.)
   - `/utils` - helper functions (math, formatting, etc.)
   - `/lib` - Supabase client, constants

2. **Extract Utility Functions → Custom Hooks**
   - `useAuth()` - session management
   - `useOrganization()` - org context
   - `useNotifications()` - toast/alert system
   - `useSupabase()` - DB queries wrapper
   - `usePayroll()` - payroll calculations

3. **Create Layout Components**
   - AdminLayout
   - HRLayout
   - StaffLayout
   - With proper role-based sidebar

### Phase 2: Shared Components
1. Sidebar (role-specific variants)
2. StatCard
3. DataTable (with pagination, sorting, filtering)
4. Modal (generic wrapper)
5. Form (with validation)
6. Toast/Alert system
7. Spinner/Loading states
8. DatePicker, Select, Input components

### Phase 3: Role-Based Pages
1. Convert each HTML page to React component
2. Use Next.js file-based routing
3. Implement data fetching with SWR or React Query
4. Add TypeScript interfaces for tables

### Phase 4: Features
1. Real-time subscriptions (Supabase realtime)
2. Advanced filtering and search
3. Export functionality (CSV/PDF)
4. Email notifications integration
5. Chat widget enhancement

---

## 8. CRITICAL CALCULATIONS TO PRESERVE

### Payroll Calculations
- **Nigerian Tax 2026 Bands:**
  - 0-800k: 0%
  - 800k-3M: 15%
  - 3M-12M: 18%
  - 12M-25M: 21%
  - 25M-50M: 23%
  - 50M+: 25%

- **Deductions:** Pension (8%), NHF (2.5%), NHIS (5%)

- **Payslip Calculation:**
  ```
  Gross = Basic + Allowances
  Tax = annualTaxNigeria2026(Gross - Pension - NHF - NHIS)
  NetPay = Gross - Deductions - Pension - NHF - NHIS - Tax
  ```

### Appraisal Calculations
- **Weighted Average:**
  ```
  weightedScore = Σ(rating × weight) / Σ(weight)
  ```
- **Default Metrics by Role Type:**
  - Individual roles: 8 parameters (Goal Achievement 25%, KPI 20%, etc.)
  - Manager roles: 10 parameters (add Leadership 15%, People Management 15%)

### Leave Balance Logic
- Annual allocation per leave type
- Track usage throughout year
- Calculate remaining balance

---

## 9. ACCESSIBILITY & UX CONSIDERATIONS

### Current Implementation
- ARIA labels on buttons
- Role attributes on modals
- Semantic HTML structure
- Keyboard navigation support
- Toast notifications for feedback

### For React Migration
- Preserve semantic HTML
- Maintain focus management
- Use React ARIA hooks where appropriate
- Keep keyboard shortcuts consistent
- Ensure loading states are announced to screen readers

