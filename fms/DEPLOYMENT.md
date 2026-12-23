# FMS deployment

FMS uses **Backblaze B2 for files** and the existing Firebase project `hrhub-b943c` for login, metadata, password verification and server functions. Hostinger serves the interface. **Firebase Storage is not required and must not be included in these deployment commands.**

Department configuration and user access can be deployed before file storage is configured:

```powershell
cd C:\Users\USER\Desktop\app\hrms
npx.cmd firebase-tools deploy --project hrhub-b943c --only "firestore:rules"
npx.cmd firebase-tools deploy --project hrhub-b943c --only "functions:fmsApi,functions:createSupportManagedUser,functions:updateSupportManagedUser"
```

The `fmsFiles` upload/download function is deployed after its Backblaze secret is configured. `fmsApi` handles departments and folders and does not require that secret.

## 1. Configure private Backblaze storage

The existing Mandate bucket is public and its application key is restricted to that bucket. Keep it unchanged. For department password protection, create a separate **private** bucket for FMS in your existing Backblaze account, then create an application key with access to that bucket.

The FMS key needs `listBuckets`, `readFiles`, `writeFiles` and `deleteFiles`. If you restrict the filename prefix, use `fms/`. Keep the bucket ID, application key ID and application key ready. Do not put these credentials into frontend JavaScript or upload them to Hostinger.

See [Backblaze application keys](https://www.backblaze.com/docs/cloud-storage-application-keys) and [bucket privacy](https://www.backblaze.com/apidocs/b2-list-buckets).

From a VS Code PowerShell terminal:

```powershell
cd C:\Users\USER\Desktop\app\hrms
npx.cmd firebase-tools login
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\firebase-functions\scripts\setup-fms-backblaze.ps1
```

The setup script prompts for the three Backblaze settings (the application key is hidden), checks key permissions and bucket privacy, then saves them in the server secret `FMS_BACKBLAZE_CONFIG`. Its temporary credential file is outside the website and is removed afterward. The script does not create buckets, change Mandate storage, or deploy functions.

Keep the same FMS bucket when updating credentials; existing files refer to its bucket ID. The backend refuses public buckets, and credentials and Backblaze download tokens are never returned to browsers.

## 2. Deploy Firestore rules and backend functions

Run from `hrms/` after the Backblaze setup succeeds:

```powershell
npx.cmd firebase-tools deploy --project hrhub-b943c --only "firestore:rules"
npm.cmd --prefix firebase-functions install
$env:ENABLE_FMS_FILES = 'true'
npx.cmd firebase-tools deploy --project hrhub-b943c --only "functions:fmsApi,functions:fmsFiles,functions:createSupportManagedUser,functions:updateSupportManagedUser"
```

Wait for the rules deployment to succeed before deploying functions. The rules exclude `fms_departments`, `fms_sessions` and `fms_attempts` from the legacy application-wide allow rule, protecting password hashes and department sessions. They must be server-only **before creating departments**.

Firebase Functions still requires the project's billing-enabled plan; this is for the backend, not Firebase file storage. The existing welcome-email secrets remain necessary when deploying `createSupportManagedUser`.

The changed server source files are:

- `hrms/firebase-functions/fms.js`
- `hrms/firebase-functions/fms-files.js`
- `hrms/firebase-functions/fms-service.js`
- `hrms/firebase-functions/fms-backblaze.js`
- `hrms/firebase-functions/index.js`
- `hrms/firebase-functions/support-users.js`
- `hrms/firestore.rules`

Do not upload the server source, dependencies or tests to Hostinger's public directory.

## 3. Upload the website files to Hostinger

Preserve the following paths under the existing application root:

- `index.html`
- `staff-login.js`
- `auto-refresh.js`
- `support/dashboard.html`
- `support/support-dashboard.js`
- `support/fms-departments.js`
- `support/fms-departments.css`
- `fms/index.html`
- `fms/fms.js`
- `fms/fms.css`

The existing shared logo, favicon and Firebase configuration remain in use.

## 4. Configure and verify

1. Sign in as Support and open **FMS departments**.
2. Create a department with its password. Passwords require 8–128 characters and are stored as salted scrypt hashes.
3. Under **User access**, enable **File Management → Staff** for each intended user (also available while creating a user).
4. Sign in as that user, select **File Management**, select the department and enter its password.
5. Create a folder, open it, upload a sample file, and download it.
6. Check a second department cannot access the first department's file or folder references.
7. Change a department password or deactivate it and verify old department sessions no longer work.

Support permissions are checked using Firebase Auth's server-managed `user_type` custom claims, consistent with the existing Support assignment flow. If an older Support account lacks those claims, reassign Support through Super Admin.

## Behaviour and limits

- The app launcher shows the first splash; FMS shows an opening splash after password verification.
- A department unlock lasts two hours and is kept only in the current page's memory. Reloading or closing the page requires the department password again.
- Five password attempts per user/department within 15 minutes trigger a temporary lockout; a successful unlock resets the attempt count.
- Uploads are limited to 10 MB per file and run one at a time. Progress indicates completed files, not network byte progress.
- Files are downloadable after server authorisation; no public file links are created.
- Folders can contain subfolders. Files must be uploaded inside a folder. Lists load in pages of 100 entries.
- File/folder deletion and renaming are not included in this initial scope.
- Automatic website refresh is deferred during FMS operations.

## Local validation

```powershell
node --test hrms/firebase-functions/tests/fms.test.js hrms/firebase-functions/tests/fms-backblaze.test.js
```

`fms/tests/browser-smoke.cjs` runs the interface against mocked Firebase responses with Playwright and a local web server. Set `PLAYWRIGHT_MODULE` and `CHROMIUM_PATH` if needed. Those checks do not replace the live deployment checks above.
