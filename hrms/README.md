# CMBank HRIS

CMBank HRIS is a static HTML, CSS and JavaScript application backed by Firebase Authentication, Cloud Firestore, Cloud Storage and Cloud Functions.

Public sign-in: https://app.cmbankrsa.com/hrms/login.html
Firebase project: `hrhub-b943c`.

## Workspaces

- `admin/`: organizations, staff, subscriptions, reporting and administration.
- `hr/`: staff, roles, KPI configuration, deposits, leave, payroll and appraisals.
- `staff/`: employee dashboard, KPI progress, deposits, leave, approvals, appraisals and payslips.
- Root HTML pages provide sign-in, registration, password reset and the product landing page.

## Shared code and assets

- `js/firebase-config.js`: browser Firebase configuration.
- `js/firebase-client.js`: Firebase-backed query, authentication and function adapter. Existing pages still use its `supabaseClient`, `supabase.createClient` and `supabaseReady` compatibility names. These resolve to Firebase; do not remove them until the calling pages are refactored.
- `js/`, `css/` and portal styles/scripts: shared UI, notifications, chat, scoring and workflows.
- `js/vendor/`: local reporting/export libraries and license information.
- `assets/`, `brand.css`, `favicon.svg`: approved CMBank HRIS branding. Keep the original PNG as the editable source/reference even though the web logo embeds it.
- `firebase-functions/`: deployed callable functions, notification templates and Firebase maintenance scripts.
- `firestore.rules`, `firestore.indexes.json`, `storage.rules`, `firebase.json`, `.firebaserc`: backend and hosting configuration.
- `tests/`: Node test suites; `docs/`: feature and operational documentation.

## Development and checks

Serve this directory with a static HTTP server; no frontend build is required. Firebase SDKs are loaded by each application page. Test backend changes in a suitable Firebase environment.

From this directory:

```powershell
node --test tests/*.test.cjs
npm.cmd --prefix firebase-functions ci
npm.cmd --prefix firebase-functions run lint
```

See [Firebase operations](docs/FIREBASE_OPERATIONS.md) for deployment and maintenance. Email buttons use the public application URL, including when requests originate on localhost. Password reset emails use Firebase's hosted action handler.

## Individual appraisal cancellation

In HR Performance Report, open an active cycle with **View Employees** and choose **Cancel appraisal** for the person. The old appraisal, including any completed answers, is archived; the rest of the cycle is unchanged. Open **Individual cancellations** under the cancelled records and choose **Re-initiate** to create a fresh appraisal for that person. HR supplies a new deadline if the original deadline has passed. The staff member must still be active and have a reporting officer. Re-initiation is unavailable after the cycle is ended or cancelled.

Deploy `functions:manageIndividualAppraisal` and publish `hr/hr-appraisal.html`, `js/appraisal-cycle-cancel.js`, and `js/appraisal-cycle-history.js` through the website hosting process.

## Staff communications

The intranet home page displays published birthday shoutouts and staff announcements in a side column. Authorized managers open the editor directly from the index; it supports optional photos, captions, drafts, editing, and deletion. Only signed-in staff in the same organization can read posts; users with `hr`, `admin`, or `super_admin` profiles can manage them.

Signed-in staff in the same organization can leave wishes on published birthday shoutouts. Authors can edit or delete their own wishes; HR, Admin, and Super Admin can moderate all wishes.

New birthday and announcement photos are stored in the private Backblaze B2 bucket used by FMS, through the `staffCommunicationsPhotos` Firebase Function. Configure a separate Backblaze application key restricted to `staff-communications/` and run `powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\firebase-functions\scripts\setup-staff-communications-backblaze.ps1` from this directory to save it as `STAFF_COMMUNICATIONS_BACKBLAZE_CONFIG`. Do not put Backblaze credentials in client code or send them in chat.

Existing photos already stored in Firebase Storage remain available and can still be deleted by communications managers; this change does not migrate them. Firebase Storage rules now deny new communication-photo uploads. Deploy the Firestore rules, Storage rules, and photo function with `firebase deploy --only firestore,storage,functions:staffCommunicationsPhotos`, then publish the front-end files through the intranet site's normal hosting process. Birthday photos should only be uploaded when approved for sharing with staff.

The old Supabase backend, SQL setup and one-time data-transfer tools have been removed. No hosted database records are deleted by repository cleanup. They are retained in a recovery archive outside HRMS because bulk deletion was blocked. See [cleanup inventory](docs/CLEANUP.md).
