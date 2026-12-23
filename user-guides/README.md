# CMBank application user guides

Four short, separate guides, reviewed against the application files on **22 October 2026**.

| Application | PDF | Browser version | Editable source |
| --- | --- | --- | --- |
| E-Voucher | [PDF](EVOUCHER-USER-GUIDE-SIMPLE.pdf) | [HTML](EVOUCHER-USER-GUIDE.html) | [Markdown](EVOUCHER-USER-GUIDE.md) |
| CMBank HRIS | [PDF](HRMS-USER-GUIDE-SIMPLE.pdf) | [HTML](HRMS-USER-GUIDE.html) | [Markdown](HRMS-USER-GUIDE.md) |
| Asset Manager | [PDF](ASSET-MANAGER-USER-GUIDE-SIMPLE.pdf) | [HTML](ASSET-MANAGER-USER-GUIDE.html) | [Markdown](ASSET-MANAGER-USER-GUIDE.md) |
| File Management System | [PDF](FMS-USER-GUIDE-SIMPLE.pdf) | [HTML](FMS-USER-GUIDE.html) | [Markdown](FMS-USER-GUIDE.md) |

Open [index.html](index.html) for the guide library. Each HTML manual is self-contained, includes its own contents navigation, and has a Print / Save PDF button. PDFs include contents, bookmarks and page numbers. There is no dependency on live staff or transaction data.

The manuals describe the reviewed implementation, including recent local changes. They do not assert that every local change has been published to Hostinger or verify live organisation data. No production transactions, messages or account changes were made to prepare these guides.

## Maintenance

Edit the relevant Markdown manual, then run `python user-guides/build_guides.py` from the application root. The generator uses ReportLab and Windows Arial fonts; generated PDF/HTML files do not require Python. Edition dates are explicit in the sources and generator and should be updated together.

## Review references

- **E-Voucher:** `e_voucher/dashboard.html`, `cash-advance-batches.js`, `settlement-entry.js`, `posting-references.js`, `schedule-draft-files.js`, `confirmation-dialog.js`, and the voucher tests. Includes the current inline schedule GL search and explicit table View Documents action.
- **HRIS:** current staff and HR pages, shared sidebar/workflow scripts, `staff-basic-import.js`, `leave-dates.js`, `appraisal-submission-window.js`, `appraisal-cycle-cancel.js`, `appraisal-scoring.js`, payroll calculations and the existing September role-by-role manual. Reworked cycle dates, feedback, import semantics, grade/appraiser exports, NHIS configuration and active-review behaviour for this edition.
- **Asset Manager:** `index.html`, `app.js`, `auth.js`, `asset-store.js`, `asset-files.js`, `depreciation.js`, `depreciation-page.js`, `amortization.js`, `repairs.js`, and `admin.js`. Disposal is documented as a placeholder. Support account/app-access responsibilities are documented; operational corrections are referred to the responsible team.
- **FMS:** `fms/index.html`, `fms/fms.js`, `support/fms-departments.js`, `hrms/firebase-functions/fms-service.js` and file-service integration. Documents password-manager rights, session expiry, folder-only file placement, local-folder search, partial batch operations and recoverable deletion accurately.

## Checks performed

- All four PDFs contain selectable text, a contents section, bookmarks and nonempty pages.
- Text blocks were checked against page bounds; no blocks extend outside the page.
- Representative PDF pages were visually reviewed.
- Browser versions were checked for working contents targets and responsive layout.
- The manuals use illustrative examples; they contain no real employee records, account credentials or uploaded business documents.
