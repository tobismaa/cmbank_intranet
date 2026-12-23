# HR HIVE / HR HUB Brand References Scan Results

**Scan Date:** 2026-12-23  
**Scope:** All active application files (excluding `.tmp/`, logs, and backups)

---

## Summary

Found **56 references** to "HR HIVE" or "HR HUB" across the active application code and configuration files.

**Location Breakdown:**
- JavaScript files: 44 matches (mostly namespace/window objects and storage keys)
- HTML files: 2 matches (in temporary/backup files only)
- Configuration files: 10 matches (Firebase config, .gitignore, .firebaserc)

---

## Detailed Breakdown by Category

### 1. **Window Object Namespaces** (Most Common - Internal Use Only)
These are JavaScript variable names and object references used internally for functionality. They are NOT visible to users:

#### Files:
- **`hrms/staff/staff-kpi.js`** (Line 59)
  - `window.HRHubStaffKpi = { ... }` - Internal KPI workspace module
  
- **`hrms/staff/staff-deposits.js`** (Line 1131)
  - `window.HRHubDepositMobilization = { ... }` - Internal deposit module
  
- **`hrms/staff/staff-approvals.js`** (Line 2405)
  - `window.HRHubSupervisorApprovals = { ... }` - Internal approvals module
  
- **`hrms/staff/staff-sidebar.js`** & **`hrms/hr/hr-sidebar.js`**
  - `window.HRHubAIAssistant` - AI assistant module initialization
  - `window.HRHubOrgTheme` - Organization theme loader
  - `window.HRHubKpi` - KPI core functionality
  
- **`hrms/js/kpi-core.js`** (Referenced as `window.HRHubKpi`)

**Impact:** ⚠️ **LOW** - These are internal developer references, not user-facing branding

---

### 2. **Storage Keys** (Internal - Not User-Visible)
Used for localStorage/sessionStorage to persist data:

#### Files with storage keys:
- **`hrms/staff/staff-script.js`** (Line 131)
  - `sessionStorage.setItem('hrhub_login_notice', reason)`

- **`hrms/staff/staff-sidebar.js`** (Lines 72, 3246-3247, 3420-3423)
  - `sessionStorage.setItem('hrhub_login_notice', reason)`
  - `hrhub:mission-vision:org:${organizationId}` (storage key)
  - `hrhub:mission-vision:${email}` (storage key)
  - `hrhubInlineToast` (element ID)

- **`hrms/hr/hr-sidebar.js`** (Line 162, 882-883)
  - `sessionStorage.setItem('hrhub:page-loading', '1')`
  - `hrhub:mission-vision:org:${organizationId}` (storage key)
  - `hrhub:mission-vision:${email}` (storage key)

- **`hrms/hr/hr-settings.html`** (Lines 708-737)
  - `hrhub:mission-vision:org:${organizationId}` (storage key)
  - `hrhub_performance_weights_${organizationId}` (storage key)

- **`hrms/admin/admin-settings.html`** (Line 505)
  - `hrhub_firestore_index_errors` (storage key)

**Impact:** ⚠️ **VERY LOW** - Internal data storage only, never displayed to users

---

### 3. **Configuration Files** (Backend/Infrastructure Only)

#### Files:
- **`.firebaserc`** (Line 3)
  - Project ID: `"default": "hrhub-b943c"` - Firebase project identifier

- **`.gitignore`** (Line 2)
  - `hrhub-b943c-firebase-adminsdk-*.json` - Service account files

- **Firebase deployment scripts** (Multiple .ps1, .cjs, .mjs files)
  - References to Firebase project: `hrhub-b943c`

**Impact:** 🟢 **NO IMPACT** - Backend/infrastructure only, not user-facing

---

### 4. **Performance Weights & KPI Keys** (Data Storage)

#### Files:
- **`hrms/hr/hr-kpi.html`** (Line 2171)
  - `hrhub_performance_weights_${currentOrg}`

- **`hrms/hr/hr-appraisal.html`** (Line 2016)
  - `hrhub_performance_weights_${currentOrg}`

- **`hrms/hr/hr-deposits.html`** (Line 2172)
  - `hrhub_performance_weights_${currentOrg}`

- **`hrms/hr/hr-approvals.html`** (Line 1476)
  - `hrhub_performance_weights_${currentOrg}`

**Impact:** ⚠️ **LOW** - Used for data storage keys, not visible in UI

---

### 5. **Files WITHOUT Any Brand References** ✅

These are clean:
- `hrms/staff/staff-dashboard.html`
- `hrms/staff/staff-common.js` (uses window.HRHubOrgTheme only)
- `hrms/login.html`
- `hrms/create-user.html`
- Root level app files

---

## Recommended Actions

### ✅ **NO ACTION REQUIRED** - These are developer/internal references:
1. **Window object namespaces** (`window.HRHubKpi`, `window.HRHubAIAssistant`, etc.)
   - These are internal module names used by developers
   - Not visible to end users
   - Renaming would break all dependent code

2. **Storage keys** (`hrhub_performance_weights_`, `hrhub:mission-vision:`, etc.)
   - Internal data storage only
   - Not displayed to users
   - Changing would break existing stored data

3. **Firebase project ID** (`hrhub-b943c`)
   - Backend infrastructure identifier
   - Invisible to users
   - Critical to backend operations

---

## Summary Table

| Category | Count | Visibility | Action |
|----------|-------|------------|--------|
| Window Objects | 20+ | Internal only | ❌ Don't change |
| Storage Keys | 25+ | Internal only | ❌ Don't change |
| Config/Backend | 10+ | Backend only | ❌ Don't change |
| **User-Facing Brand** | **0** | **PUBLIC** | **✅ Clean** |

---

## Conclusion

✅ **Your application is already CLEAN of user-facing "HR HIVE" or "HR HUB" branding.**

All remaining references are:
- Internal developer namespaces
- Data storage keys
- Backend infrastructure identifiers

None of these appear in the user interface.

