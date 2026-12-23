# HR KPI configuration

The application now uses Firebase and Firestore. The historical PostgreSQL migrations have been retired and are not setup steps for the current app.

HR opens KPI/Deposits Manager, creates or edits a KPI group under Templates, then selects **Assign to staff**. Under **Assign by**, choose **Specific staff** to select one or multiple registered employees, including HR/admin staff records, or choose **Role** to assign to everyone currently in that role. Then choose the period. Duplicate names in overlapping periods and total weights above 100% are rejected by the assignment screen. A resolution card shows the existing, incoming and resulting weights, with actions to adjust the selection, review existing KPIs or edit the group. Bulk assignment is all-or-nothing: if any selected employee has a conflict, no records are created until the conflict is resolved or that employee is deselected. Existing assignments retain their target snapshots when a template is edited.

Supervisors retain progress review and final submission to HR. Configuration and assignment are owned by HR, with access governed by the deployed Firestore rules and callable-function authorization.

| Format | Progress submission | Scoring |
| --- | --- | --- |
| Percentage | Latest measured percentage, 0?100 | Actual / target, capped at 100%; configurable lower-is-better |
| Ratio / Rate | Latest rate in the configured basis, e.g. tickets per day | Actual / target; configurable lower-is-better |
| Absolute Number | Additional count or amount, using a configured unit such as NGN | Approved cumulative amount / target |
| Time-based | Latest measured duration in the configured unit | Target / actual; actual at or below target earns 100% |
| Score / Index | Latest numeric score, recorded in points or a named index scale; negative scores supported | Actual / target for positive higher-is-better targets; nonpositive targets use threshold scoring |
| Binary | Latest Yes/No result; its fixed basis is shown as `Yes / No` | 100% only when it matches the configured target, including a configured target of No |

Blank results earn 0%. A binary safety-check target means all required checks are complete; use Percentage for a measured compliance percentage. Existing amount, deposit, rating and date records remain supported. Historical approved submissions are not rewritten.

Verification: run `node --test tests/kpi-core.test.cjs tests/staff-performance-summary.test.cjs`.
