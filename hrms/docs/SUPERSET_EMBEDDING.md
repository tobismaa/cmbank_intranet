# Superset Embedding Setup

CMBank HRIS embeds Apache Superset on `hr/hr-dashboard.html` and `admin/admin-reports.html` through the Superset Embedded SDK.

The browser never talks to Superset with admin credentials. It calls the Firebase callable function `supersetGuestToken` (requested through the compatibility name `superset-guest-token`), and that function requests a short-lived Superset guest token.

HR users open the dashboard from the `Analytics Dashboard` quick-action button on the HR dashboard. Super Admin users can also open it from the Admin Reports page.

## Superset Server

Enable embedded dashboards in Superset.

For Docker-based Superset, set:

```env
SUPERSET_FEATURE_EMBEDDED_SUPERSET=true
```

Or enable the feature flag in `superset_config.py`:

```python
FEATURE_FLAGS = {
    "EMBEDDED_SUPERSET": True,
    "DISABLE_EMBEDDED_SUPERSET_LOGOUT": True,
}
```

If Superset blocks iframe rendering, allow the CMBank HRIS domain in Superset's frame/CSP settings. Apache Superset documents embedded dashboards and guest tokens here:

- https://superset.apache.org/user-docs/using-superset/embedding/
- https://superset.apache.org/admin-docs/configuration/networking-settings/

## Superset Dashboard

1. Connect Superset to your configured reporting data source with a read-only reporting user. Firestore is not a direct SQL data source; the reporting dataset needs its own integration.
2. Build the dashboard in Superset.
3. Open the dashboard menu and choose `Embed dashboard`.
4. Add the CMBank HRIS app origin to allowed domains.
5. Copy the embedded dashboard id.

Use SQL views or Superset virtual datasets for reporting instead of exposing raw HR/payroll tables directly.

The Superset service user configured below must be allowed to request guest tokens, and the Superset guest/public role must be able to read the dashboard's datasets. If the embed opens but charts show permission errors, check those Superset roles first.

For HR users, the Firebase function sends a guest-token RLS rule using this default clause:

```sql
organization_id = {{organization_id}}
```

Make sure HR-facing Superset datasets expose an `organization_id` column. The current function uses the `organization_id` column.

## Firebase configuration

Configure `SUPERSET_DOMAIN`, `SUPERSET_USERNAME`, `SUPERSET_PASSWORD` and `SUPERSET_DASHBOARD_ID` for the Firebase function. The implementation is in `firebase-functions/index.js`; do not use the retired Supabase deployment commands.

Deploy from the HRMS directory:

```powershell
npx.cmd firebase-tools@15.30.2 deploy --only functions:supersetGuestToken --project hrhub-b943c
```
