# HRMS cleanup - 2026-09-21

Moved 5195 obsolete/generated files (59.86 MiB) out of HRMS into `C:/Users/USER/.codex/backups/hrms-cleanup-20260921/`. Bulk deletion was blocked by automatic approval review, so the archive is retained for recovery. Disk space is not reclaimed until the archive is deleted. The Supabase directory tree is empty; removing its empty directories was also blocked.

| Archived path | Files | MiB |
| --- | ---: | ---: |
| `supabase` | 19 | 0.08 |
| `firebase-migration` | 5162 | 52.63 |
| `SUPABASE_SETUP.md` | 1 | 0.03 |
| `supabase-deposit-mobilization.sql` | 1 | 0.01 |
| `FIX_LEAVE_ENTITLEMENTS.sql` | 1 | 0.00 |
| `FIX_PAYROLL_LEVELS_RLS.sql` | 1 | 0.00 |
| `docs/FIREBASE_MIGRATION.md` | 1 | 0.00 |
| `login-inline.js` | 1 | 0.02 |
| `js/auth.js` | 1 | 0.00 |
| `mobile-dashboard.png` | 1 | 0.14 |
| `.tmp` | 3 | 0.67 |
| `.firebase` | 1 | 0.01 |
| `firebase-debug.log` | 1 | 6.12 |
| `firebase-functions/firebase-debug.log` | 1 | 0.15 |

## Retained and updated

- Firebase query audit and password-reset scripts moved to `firebase-functions/scripts/`, sharing its dependencies. They now use `GOOGLE_APPLICATION_CREDENTIALS` rather than the retired migration secrets.
- Active Firebase compatibility adapter, app pages, approved logo source files, reporting libraries/licenses, tests and current documentation remain.
- Existing Git history, IDE settings, development plans and the Firebase service-account file remain untouched.
- The AI widget uses Firebase and no longer falls back to the retired Supabase endpoint. UI error messages no longer refer users to deleted SQL setup files.
- README and deployment/reporting documentation describe the current Firebase backend. Generated caches, logs and dependency folders are ignored by Git.

Supabase-named client variables remain in active pages because they call the Firebase adapter through those compatibility names. Removing them wholesale would break the application.

The archive includes the old local migration configuration; keep it private and do not publish it with the application. This cleanup does not delete cloud data, accounts, deployed functions or the hosted Supabase project, and does not send emails.
