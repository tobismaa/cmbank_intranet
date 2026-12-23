# Firebase operations

Project: `hrhub-b943c`. Public application: https://app.cmbankrsa.com/hrms/login.html.

## Backend deployment

Run from the HRMS directory after validation:

```powershell
npx.cmd firebase-tools@15.30.2 deploy --only firestore:rules,firestore:indexes,storage,functions --project hrhub-b943c
```

Use a narrower `--only` selection for changes to individual functions. Website files at the custom app domain must be published through that site's hosting process; deploying functions does not publish frontend files.

Keep Firebase Authentication email/password enabled and configure Firestore and Storage for the features used. Functions require a billing-enabled project.

Current backend configuration includes:

- Secret Manager: `RESEND_API_KEY`, `RESEND_FROM_EMAIL`.
- AI function Secret Manager: `OPENAI_API_KEY`; optional environment variable: `AI_ASSISTANT_MODEL`.
- Reporting environment: `SUPERSET_DOMAIN`, `SUPERSET_USERNAME`, `SUPERSET_PASSWORD`, `SUPERSET_DASHBOARD_ID`.

## Maintenance scripts

### AI assistant setup

The `aiAssistant` callable binds the `OPENAI_API_KEY` secret. From the HRMS directory, set the key at the secure CLI prompt, then deploy the function:

```powershell
npx.cmd firebase-tools@15.30.2 functions:secrets:set OPENAI_API_KEY --project hrhub-b943c
npx.cmd firebase-tools@15.30.2 deploy --only functions:aiAssistant --project hrhub-b943c
```

If the secret already contains a valid key, only deployment is needed. Never put the key in frontend JavaScript. A local code change alone does not update the hosted callable.

The retained Firebase-only utilities now share the Cloud Functions dependencies. Set `GOOGLE_APPLICATION_CREDENTIALS` to your service-account JSON path and optionally `FIREBASE_PROJECT_ID` (defaults to `hrhub-b943c`). They no longer read migration secrets.

```powershell
npm.cmd --prefix firebase-functions ci
npm.cmd --prefix firebase-functions run audit-queries
```

The query audit reads Firestore and checks operational query/index availability.

`npm.cmd --prefix firebase-functions run resend-password-resets` sends password-reset emails to every enabled Firebase user with an email address. Run it only when a bulk resend is intended. Cleanup does not run this command.

## Validation

Run `node --test tests/*.test.cjs`. After backend changes, check sign-in, organization access, staff management, leave, KPI, payroll, appraisals, notifications and reporting with the appropriate user roles.
