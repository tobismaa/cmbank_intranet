from pathlib import Path
from html import escape
from reportlab.pdfgen import canvas
from reportlab.lib import colors
from reportlab.lib.styles import ParagraphStyle
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.platypus import Paragraph
from reportlab.lib.utils import ImageReader

ROOT = Path(__file__).resolve().parents[2]
OUT = Path(__file__).resolve().parent
PDF = OUT / 'HR-HIVE-Staff-Supervisor-HR-User-Guide.pdf'
for name, file in [('Guide','arial.ttf'),('GuideBold','arialbd.ttf')]:
    pdfmetrics.registerFont(TTFont(name, 'C:/Windows/Fonts/' + file))
pdfmetrics.registerFontFamily('Guide', normal='Guide', bold='GuideBold', italic='Guide', boldItalic='GuideBold')
GREEN = colors.HexColor('#188447')
DARK = colors.HexColor('#123C2C')
GREY = colors.HexColor('#586A62')
PALE = colors.HexColor('#EFF7F1')
LINE = colors.HexColor('#D9E5DE')
W,H = 595.276,841.89
M = 48
LOGO = ImageReader(str(ROOT / 'assets/hr-hive-logo-approved.png'))

# Each topic is a deliberately short, self-contained page.
pages = []
def page(section, title, intro, blocks):
    pages.append(dict(section=section, title=title, intro=intro, blocks=blocks))
def steps(title, *items): return ('steps', title, items)
def text(title, content): return ('text', title, content)
def rows(title, *items): return ('rows', title, items)
def note(content): return ('note', '', content)

page('START HERE', 'Getting started',
     'Use this guide to navigate CMBank HRIS, complete everyday tasks and understand where a request goes next.', [
    steps('Sign in and open your workspace',
          'Open your organisation’s CMBank HRIS sign-in page and enter your registered email and password.',
          'Complete any profile information requested before continuing. If you cannot sign in, use the password-reset option or contact HR.',
          'Use the top navigation or menu button to choose a tab. Some tabs open a window over the dashboard; use Close or × to return.',
          'Wait for the success message after saving or submitting. A spinning button means the action is still running.'),
    rows('Which workspace should I use?',
         ('Staff', 'Personal profile, leave, payslips, performance, KPIs and deposit records.'),
         ('Supervisor', 'The Staff workspace plus Approvals, Assigned KPIs and Team Review, according to access and reporting assignments.'),
         ('HR', 'Organisation-wide staff, roles, KPI setup, deposits, leave, payroll, performance and settings.')),
    text('Read the screen state', 'Badges show pending items. Filters change which records are shown. An empty list can mean no assignment, no matching records or a period with no activity. A visible error means loading did not complete.'),
    note('Edition: 23 September 2026. This guide reflects the application files reviewed for this edition, including the latest payroll changes. Availability depends on your access and the version published to your organisation’s website.')
])

page('STAFF', 'Dashboard & My Profile',
     'Start with your personal overview, then check the employment and personal details associated with your account.', [
    rows('Dashboard functions',
         ('Overview', 'Review available leave days, pending items, announcements, birthdays and the performance trend.'),
         ('Quick actions', 'Apply for Leave, KPI, Take Appraisal, View Payslip and Deposit Mobilization open the corresponding workspace.'),
         ('Notifications', 'Open the notification icon, read an update and follow the linked request or record.')),
    steps('View and update your profile',
          'Select My Profile or the profile icon.',
          'Use the profile tabs to review Employment, Personal, Banking & Finance, Next of Kin, Dependants, Education, Appraisal and Disengagement.',
          'Open the editable personal-details form where available and correct the permitted fields.',
          'Select Save Changes and check the success message. Ask HR to correct organisation-controlled details such as your role, reporting officer or paygroup.'),
    text('What each profile tab contains', 'Employment covers staff number, role, dates and reporting line. Personal covers identity and contact details. Banking & Finance holds bank and statutory identifiers. Next of Kin and Dependants contain family contacts. Education records qualifications. Appraisal shows confirmation-related details. Disengagement shows an exit date if recorded.'),
    note('A profile field is information about your record; it is not automatically permission to change that field. Use only the edit controls available to your account.')
])

page('STAFF', 'Leave',
     'Check your entitlement, submit a leave request and follow it through supervisor and HR review.', [
    rows('Tabs and functions',
         ('Leave overview / balance', 'Check the entitlement and available days shown for each leave type.'),
         ('Leave Application / Apply', 'Create a request with dates, duration, reason and relief arrangements.'),
         ('Leave History', 'Review earlier requests and their status. Use View or Export where shown.')),
    steps('Apply for leave',
          'Open Leave or Apply for Leave and review your available balance.',
          'Select the leave type offered in the form.',
          'Enter the start date and the requested duration or end date. Check the calculated end date and resumption date.',
          'Enter your reason, choose a relief officer and attach a handover document if needed.',
          'Select Submit Request or Submit. Wait for confirmation.',
          'Return to Leave History to follow the request. Use Clear or Reset only when you want to clear the form.'),
    text('Approval route', 'Staff submission → supervisor review → HR final review. A supervisor approval sends the request to HR; it is not yet the final approval. Rejected requests show that outcome in the history.'),
    note('If the form reports that no supervisor is assigned, ask HR to update your reporting officer before submitting. Use the leave types and balances displayed for your organisation.')
])

page('STAFF', 'Payslip',
     'View the payslips HR has generated for you and download a copy for your records.', [
    rows('Functions',
         ('Payslip Overview', 'Review Basic Salary, Allowances, Deductions and Net Pay.'),
         ('Year and Month', 'Filter generated payslips by period; use All generated months to broaden the list.'),
         ('View / Download PDF', 'Open the detailed earnings and deductions, then download the selected payslip.')),
    steps('Find and download a payslip',
          'Open Payslip from the top navigation, sidebar or View Payslip quick action.',
          'Choose the year and, where offered, the month. Select Refresh if the list needs updating.',
          'Select View on the required period.',
          'Check the employee name, period, earnings, deductions and net pay.',
          'Select Download PDF and save the file using your browser’s download or save dialog.'),
    text('When a payslip is missing', 'Check that you selected the correct year and month. Payslips become available after HR runs payroll for the period. Contact HR if the period is still absent or the figures need correction.'),
    note('The current payroll screen can change when a paygroup is edited. A payslip is the record generated for its payroll period; confirm any correction with HR.')
])

page('STAFF', 'Performance & development',
     'Complete your self-assessment and review feedback, scores and assigned training.', [
    rows('Tabs and functions',
         ('Pending', 'Find appraisals that still need action or are moving through review.'),
         ('Completed', 'Open finished appraisals and review the available assessment and HR feedback.'),
         ('Employee development', 'Review assigned training and submit completion information when the control is available.')),
    steps('Submit your self-assessment',
          'Open Performance or Take Appraisal and choose Pending.',
          'Select the appraisal period and choose Start when self-assessment is available.',
          'Review the appraisal parameters. Enter the requested ratings and comments for each parameter.',
          'Add overall comments and check the completed assessment.',
          'Select Submit Self Assessment. The appraisal moves to supervisor review and then HR review.'),
    steps('Complete assigned training',
          'Open the development information shown in Performance and choose an assigned training item.',
          'Review the training material and complete the required learning activity.',
          'Enter the completion report, assessment score and certificate URL where requested.',
          'Select Submit Training Completion, then check its status or HR feedback.'),
    note('Use View to read an assessment that is no longer editable. “With Supervisor” and “With HR” identify the next reviewer; they do not mean the appraisal is complete.')
])

page('STAFF', 'KPI · My KPIs',
     'Track assigned targets, submit progress and review the history of each KPI.', [
    rows('My KPIs filters',
         ('Active', 'Ongoing KPIs, including those with reviewed progress that remain open.'),
         ('Submitted', 'Progress awaiting supervisor or HR action.'),
         ('Completed', 'KPIs placed in an end state for the period.'),
         ('All', 'All records available to you, regardless of their current status.')),
    steps('Update a KPI',
          'Open KPI and select My KPIs, then the appropriate status filter.',
          'Choose View to check the target, measurement type, weight and period.',
          'Choose Update on an editable KPI.',
          'Enter the new current value using the requested format. Add evidence or progress notes.',
          'Select Submit for Approval or Submit, then wait for confirmation.',
          'Check Submitted and the submission history. If the item is returned, read the feedback, correct the entry and resubmit when editing is available.'),
    text('Understand the measurement', 'Targets may use amounts, percentages, numbers, ratings, yes/no, dates or other formats. Enter the value in the format defined for that KPI. A higher number is not always better; follow the configured scoring direction.'),
    note('Supervisor review of a progress update and final closure of a KPI period are different steps. HR creates and assigns the main KPI setup; staff report progress against their assignments.')
])

page('STAFF', 'Deposit Mobilization',
     'Maintain customer records and capture deposits or withdrawals against HR-assigned deposit targets.', [
    rows('Tabs and functions',
         ('Overview', 'Review assigned deposit targets and recent transactions.'),
         ('Customer', 'Add customers and review the customer list.'),
         ('Transaction', 'Record a deposit or withdrawal against the available target and customer.'),
         ('Records', 'Review all customer records and open a customer statement.')),
    steps('Add a customer',
          'Open Deposit Mobilization and choose Customer or Add Customer.',
          'Enter the customer name, phone number, account number and details requested.',
          'Select Save Customer and confirm the customer appears in the list.'),
    steps('Record a transaction',
          'Open Transaction / Add Deposit / Withdrawal and choose the relevant customer.',
          'Select the HR-assigned deposit target offered by the form.',
          'Choose Deposit or Withdrawal, then enter the amount and transaction date.',
          'Select Save Transaction. Check the recent transactions and target progress.',
          'Open Records and select a customer statement to review the recorded activity.'),
    note('Deposit Mobilization records and tracks activity inside CMBank HRIS. The save action is not a bank transfer. If no target is available, ask HR to assign one for the correct period.')
])

page('ALL USERS', 'Notifications, help & other tabs',
     'Use the shared controls to follow work, get assistance and manage your session.', [
    rows('Controls and their purpose',
         ('Notifications', 'Read pending updates and open the related leave, appraisal, KPI or other record.'),
         ('Messages / Contact Support', 'Open the available conversation or support form. HR support requests include a subject and message.'),
         ('Change Password', 'Enter a new password, confirm it and select Update Password where the control is offered.'),
         ('Logout', 'End your session, particularly when using a shared computer.'),
         ('Staff View / HR View', 'Switch between workspaces when your account is authorised for both.')),
    steps('Use the AI assistant',
          'Open the AI assistant where it is available and type a clear question about the page or workflow.',
          'Read the response, then use the relevant application form to carry out the task.',
          'If it reports that the AI secret is not configured, report the message to the application administrator. The assistant requires backend configuration.'),
    rows('LMS and Test: purpose and current availability',
         ('LMS — shared learning materials', 'Intended to let staff upload learning materials for other staff to access, read and learn from, supporting staff development and growth. The current tab displays “Under development”; upload and reading steps are not yet available.'),
         ('Test — staff and recruitment assessments', 'Intended for conducting tests for existing staff and recruitment/interview tests for candidates or newly recruited staff. The current tab displays “Under development”; test setup and participation steps are not yet available.')),
    note('The AI assistant provides guidance. It does not approve requests, update payroll or change records on your behalf.')
])

page('SUPERVISOR', 'Approvals · Leave & Appraisals',
     'Supervisors use the Staff workspace. Additional controls depend on role level and the staff assigned to report to them.', [
    text('Open the review queue', 'Choose Approvals, then Refresh. The window contains Leave, Appraisals and KPIs. Your own leave, payslips and self-assessment remain in the regular Staff tabs.'),
    steps('Review a leave request',
          'Choose Approvals → Leave and locate the request.',
          'Review the employee, leave type, dates, duration and supporting information available.',
          'Choose Approve to send the request to HR for final approval, or Reject if it should not proceed.',
          'Confirm the decision when prompted and check that the queue refreshes.'),
    steps('Review an appraisal',
          'Choose Approvals → Appraisals and select Review for a submitted appraisal.',
          'Read the employee’s Self Assessment.',
          'Complete Your Assessment using the displayed parameters, ratings and comments.',
          'Add overall comments and select Submit to HR.',
          'Check the success message. HR can approve the appraisal or return it for further supervisor review.'),
    note('Missing Approvals access or an empty team list may indicate a role-level or reporting-line setup issue. Ask HR to check both; the supervisor workspace is not a separate sign-in.')
])

page('SUPERVISOR', 'KPIs · Review and close the period',
     'Review employee progress first, then use the assigned KPI workspace to complete the period and send it to HR.', [
    rows('Available KPI tabs',
         ('My KPIs', 'Your own targets and progress; use the Staff KPI instructions.'),
         ('Assigned KPIs', 'Review staff KPI records, periods and status; open details and history.'),
         ('Team Review', 'Review progress awaiting a supervisor decision.'),
         ('Approvals → KPIs', 'An additional route to the pending KPI progress review queue.')),
    steps('Review a progress update',
          'Open Team Review or Approvals → KPIs and choose a pending item.',
          'Read the target, submitted value, evidence and submission history.',
          'Choose Approve Progress to accept the update, or Return / Return to Staff to request a correction.',
          'Confirm the decision. Returned work becomes available for staff correction; accepted progress is marked as reviewed.'),
    steps('Send a completed period to HR',
          'Open Assigned KPIs and filter to the staff member and period.',
          'Review the group’s details and confirm that pending progress reviews have been resolved.',
          'Use Close when available to close the eligible period.',
          'Select Submit to HR on the eligible closed record and confirm. Its status moves to Pending HR.'),
    note('Team KPI Projects, KPI Templates and supervisor KPI-creation controls are hidden in the current interface. Use HR’s KPI Manager for setup and assignments. Do not expect those hidden tabs to be available.')
])

page('HR', 'Dashboard & Analytics',
     'Use the HR dashboard to monitor the workforce, follow pending actions and open detailed analytics.', [
    rows('Dashboard functions',
         ('People overview', 'Review workforce totals, employee growth, department distribution, recent hires and role information.'),
         ('Quick actions', 'Open Analytics, Create a role or Access requests.'),
         ('Pending work', 'Use leave, appraisal and other pending counts to open the relevant workflow.')),
    steps('Review an access request',
          'Open Access requests from the dashboard.',
          'Review the applicant details and the access being requested.',
          'Select Approve or Reject and confirm when prompted.',
          'Wait for the result and check the updated request list.'),
    steps('Explore and export analytics',
          'Open Analytics.',
          'Choose This month, This quarter, This year or Custom range; set dates as needed.',
          'Select department and staff filters, then Apply filters.',
          'Choose Workforce Analytics, Salary Overview, Performance, Leave & Attendance, Employee Movement or Pending Actions.',
          'Open Export, choose Current section or All sections, then select PDF or PowerPoint. Save the downloaded file.'),
    note('Analytics reflect the stored records and selected filters. Wait for loading to finish before exporting; an empty section may simply have no records in the selected period.')
])

page('HR', 'Staff Management',
     'Create and maintain employee records, reporting lines, roles, access and paygroup-related information.', [
    rows('Directory functions',
         ('Search and filters', 'Narrow the directory by available search, role, level and status controls; select Apply.'),
         ('Staff profile / actions', 'View a profile and use the available edit, reporting officer, role/access, KPI, promotion or disengagement actions.'),
         ('Upload Excel', 'Import multiple staff records using the upload form and its validation preview.')),
    steps('Add or edit a staff record',
          'Open Staff and select Add Staff, or open an existing employee’s edit action.',
          'Complete required personal information, including name and email.',
          'Complete employment details: role, role level, employment type and dates, reporting officer and location.',
          'Enter the available banking, emergency contact, education and confirmation details.',
          'Select Save Staff and check the saved profile.'),
    steps('Set reporting and dashboard access',
          'Open the employee’s action menu in the directory.',
          'Choose Assign reporting officer, select Reports to and Save assignment.',
          'Use Role & dashboard access to select the role and authorised dashboard, then Save changes.',
          'Use Promote Staff when changing the employee’s paygroup through that workflow.'),
    text('Import staff', 'Choose Upload Excel → Choose File, or drop the workbook into the upload area. Follow the column guidance displayed there. Review Preview & Validation, correct invalid records and select Upload All Valid Records. Confirm the resulting directory entries before repeating an import.')
])

page('HR', 'Roles & Parameters',
     'Define job roles and the appraisal parameters associated with each role, then assign staff to them.', [
    rows('Functions',
         ('Create Role', 'Create the role name, description and appraisal parameters.'),
         ('View', 'Read role details and the configured parameters.'),
         ('Edit', 'Update role information and its parameters.'),
         ('Assign / Role Assignees', 'Review current assignees and assign additional staff.'),
         ('Delete', 'Remove the selected role after the application’s confirmation.')),
    steps('Create a role',
          'Open Roles or Roles & Parameters, then Create Role.',
          'Enter the role name and description.',
          'Use Add Parameter to add each appraisal parameter.',
          'Enter the parameter name, weight and target where requested.',
          'Check the full parameter set and select Create Role.'),
    steps('Assign or maintain a role',
          'Open View to confirm that the role and parameters are correct.',
          'Choose Assign, search for the staff member and complete the assignment using the controls shown.',
          'Review Role Assignees to verify the result.',
          'Use Edit for later changes and save them. Review the selected role carefully before using Delete.'),
    note('A role defines work and appraisal expectations. A payroll level or paygroup defines pay. Changing a role is not the same operation as changing a paygroup.')
])

page('HR', 'KPI Manager · Setup & monitoring',
     'Build KPI templates, assign them to employees and monitor the status of each period.', [
    rows('Every KPI Manager tab',
         ('Overview', 'Review KPI summary information and refresh the overview.'),
         ('Templates', 'Create, view, edit and assign reusable KPI groups.'),
         ('Status Board', 'Review assigned KPI records using the available status filters and detail/history actions.'),
         ('HR Approvals', 'Review KPI periods submitted for final HR action.'),
         ('Reports', 'Review KPI reports and use Export CSV.')),
    steps('Create a template',
          'Open KPI Manager → Templates → Create Template.',
          'Enter the group name and description.',
          'Select Add Parameter for each KPI.',
          'Enter the parameter, measurement format, target, weight, scoring direction and unit/basis as required.',
          'Review the total weights and the form’s validation, then select Create Group.'),
    steps('Assign and monitor',
          'Choose Assign to staff on the relevant template or use the KPI Assignment action in Staff Management.',
          'Choose the staff and period requested by the assignment form, then save the assignment.',
          'Open Status Board and filter to the relevant status, staff or period where available.',
          'Open View / Details and History to inspect values and review activity. Use Reports → Export CSV for a downloadable report.'),
    note('Choose a measurement format that matches the target. For example, an amount target and a yes/no target require different progress inputs.')
])

page('HR', 'KPI approvals & approval queues',
     'Finalise KPI periods and use the available approval queues to review organisation-wide pending work.', [
    steps('Finalise KPI submissions',
          'Open KPI Manager → HR Approvals.',
          'Open Review or View KPIs for the staff member and submitted period.',
          'Inspect the KPI values, evidence, history and supervisor review.',
          'Choose Approve / Accept to accept the submission, or Return / Return to Supervisor when more work is needed.',
          'Use Approve all or Return all only after reviewing every record affected. Confirm the result in the status board.'),
    rows('Combined Approvals page, when opened',
         ('All', 'All supported pending approval categories.'),
         ('Deposits', 'Deposit-related approval records.'),
         ('Leave', 'Leave requests ready for the relevant HR action.'),
         ('KPI', 'KPI records awaiting an HR decision.'),
         ('Performance', 'Appraisals awaiting HR review.')),
    steps('Use a combined queue',
          'Open the Approvals page when your workspace provides a link to it, then choose a category.',
          'Select View to read the approval details.',
          'Use the decision buttons available for that record, such as Approve, Reject or Return.',
          'Check the refreshed list and the record’s new status.'),
    note('The main HR navigation exposes approval work inside KPI Manager, Leave and Performance. The combined Approvals page is an additional route when linked by your workspace.')
])

page('HR', 'Deposits Manager',
     'Create deposit targets and assign them to the employees who will record customer deposit activity.', [
    rows('Visible sections',
         ('Create New Deposit', 'Define a target name, target amount and KPI weight.'),
         ('Created Deposits', 'Review existing target definitions and available edit, assign or history actions.'),
         ('Assign to Staff', 'Choose the target, recipients and period.'),
         ('Assigned Deposit Targets', 'Review the target assignments already created.')),
    steps('Create a deposit target',
          'Open Deposits Manager and choose Create New Deposit.',
          'Enter the Target Name, Target Amount and KPI Weight (%).',
          'Select Save Deposit and confirm the target appears under Created Deposits.'),
    steps('Assign the target',
          'Choose Assign to Staff or Assign on the required deposit record.',
          'Select the Deposit Record.',
          'Choose Assign By: individual staff, role, salary level, role + salary level or all staff.',
          'Complete the role or salary-level filters if required, and review Staff To Receive Deposit KPI.',
          'Set Period Start and Period End, then complete the assignment.',
          'Review Assigned Deposit Targets and use the available detail/history action to confirm the result.'),
    note('This page currently shows the deposit-target workspace. Generic KPI tabs inherited by the page are hidden. Use KPI Manager for the general KPI templates, status board and reports.')
])

page('HR', 'Leave Management',
     'Review leave requests, make final decisions and maintain leave entitlements by year and payroll level.', [
    rows('Every Leave tab',
         ('Employee Leave', 'View requests; filter by status and available criteria, then Apply. Use Export for the displayed reporting workflow.'),
         ('HR Approvals', 'Review requests that are ready for the HR decision.'),
         ('Create Leave Policies', 'Review saved policies and open Manage Policy / Policy settings.')),
    steps('Approve or reject leave',
          'Open Leave → HR Approvals and choose View on the request.',
          'Review the employee, dates, leave entitlement, prior approval and handover attachment.',
          'Choose Approve leave or Reject request and complete the confirmation.',
          'Return to the request list and verify the status.'),
    steps('Create or update a leave policy',
          'Open Create Leave Policies and choose Manage Policy or Policy.',
          'Select the year and payroll level, or All payroll levels for the default policy.',
          'Set the carryover-valid-until month.',
          'Enter the day allowances for Annual, Casual, Compassionate, Maternity and Paternity leave as offered.',
          'Select Save Policy. Review the saved policy; use Edit or Delete on an existing entry when appropriate.'),
    note('A request marked Pending Supervisor has not yet reached HR’s final approval stage. Staff and HR screens may label the casual/sick category differently; check the policy mapping used by your organisation.')
])

page('HR', 'Payroll · Levels & default items',
     'Create reusable paygroups with earnings and deductions, then check the live gross and net pay before saving.', [
    steps('Create or edit a payroll level',
          'Open Payroll → Payroll Levels and choose Add Level. To change an existing level, select its edit icon.',
          'Enter the Level Name and Basic Pay.',
          'Review the default breakdown items. Editing also adds missing defaults while preserving existing items and amounts.',
          'Enter amounts. Use the item-name suggestions to choose a default, type a custom item, or use Add Item for another row.',
          'For ordinary items, choose Allowance or Deduction and Fixed or %. Percentage items use basic pay as their base.',
          'Enter NHF, PENSION and TAX as manual fixed deductions. Check Gross Pay, Total Deductions and Net Pay.',
          'Select Save Level. The button shows a spinner and Saving… until processing finishes.'),
    text('Default earnings', 'HOUSING ALLOWANCE · CHILD EDUCATION · TRANSPORT · ENTERTAINMENT · UTILITY · DOMESTIC · WARDROBE · BASIC CLEANER · BASIC INTERN · BASIC SECURITY'),
    text('Default manual deductions', 'NHF · PENSION · TAX. These use the amounts entered by the user, rather than automatic statutory formulas. The tax amount can also be recognised under PAYE.'),
    note('Amounts display with commas and two decimal places, for example ₦100,000.00. Entered amounts are formatted when you leave the field. Remove an unwanted item with its remove button. NHIS remains automatic at 5% of basic pay in the current application.')
])

page('HR', 'Payroll · Calculate, run & export',
     'Assign paygroups, inspect the payroll figures and generate payslips for the selected month.', [
    rows('Tabs and primary actions',
         ('Staff Payroll', 'Review each employee’s paygroup, earnings, deductions, net pay and account details.'),
         ('Payroll Levels', 'Create, edit, view or delete paygroup definitions.'),
         ('Calculate All', 'Refresh the calculated payroll figures.'),
         ('Run Payroll', 'Generate the period’s payslip records after confirmation.'),
         ('Export Excel', 'Download the payroll workbook for the selected reporting period.')),
    steps('Prepare and run payroll',
          'Choose the payroll month and year.',
          'In Staff Payroll, use the edit icon to choose the employee’s Paygroup / Level and enter the account number, then Save Level.',
          'Use Calculate All and check staff count, allowances, deductions and net pay. Use the view icon on a level to inspect its breakdown.',
          'Choose Run Payroll, confirm the month/year and wait for the completion message.',
          'Open the payslip icon for an employee and use Download PDF. Use Export Excel for the payroll workbook.'),
    text('How the live totals work', 'Gross Pay = Basic Pay + allowances. Total Deductions = entered deductions + automatic NHIS. Net Pay = Gross Pay − Total Deductions. Example: ₦100,000.00 basic + ₦20,000.00 allowance − ₦6,000.00 manual deductions − ₦5,000.00 NHIS = ₦109,000.00 net.'),
    note('Run Payroll generates payslips; it does not transfer money. The application blocks running a period already marked as run. Check the selected period and all amounts before confirming.')
])

page('HR', 'Performance · Cycles & approvals',
     'Start appraisal cycles, track employee and supervisor progress, then complete the HR review.', [
    rows('Every Performance tab',
         ('Performance Reviews', 'Browse appraisal periods and filter by status or department. Quarter detail windows have Pending and Completed tabs.'),
         ('HR Approvals', 'Review appraisals submitted by supervisors.'),
         ('Employee Development', 'Assign training and review completion information. See the next page.')),
    steps('Start an appraisal cycle',
          'Open Performance / Appraisal Management and select New Cycle.',
          'Choose the year, enter the cycle name, and set the start and end dates.',
          'Review the eligible and excluded staff and select Staff to Include.',
          'Select Start Cycle and check that the intended staff appear in the period.',
          'Track progress through staff self-assessment, supervisor review and HR review.'),
    steps('Complete HR appraisal review',
          'Open HR Approvals and select View on the appraisal.',
          'Read the Score Summary, Self Assessment and Supervisor Assessment.',
          'Add HR Comments.',
          'Choose Approve Appraisal or Return to Supervisor, and confirm when requested.',
          'Check the final status under the period’s Pending or Completed view.'),
    note('A submitted self-assessment is not yet a completed appraisal. Supervisor submission makes it ready for HR review. Performance component weights are maintained in Settings.')
])

page('HR', 'Employee Development & Settings',
     'Manage training contributions to performance and maintain the organisation’s shared statements and scoring weights.', [
    steps('Assign and review training',
          'Open Performance → Employee Development and choose Assign Training.',
          'Select the employee and enter the training title, category and expected skills.',
          'Provide the training slide/material or material link requested by the form.',
          'Set the internal/external training decision and maximum performance impact using the available controls.',
          'Complete the assignment. Use Staff Breakdown / View Employees to inspect employee training records.',
          'When completion is submitted, open View, inspect the report, assessment score and certificate evidence, then Approve or Return as appropriate.'),
    rows('Settings sections',
         ('Bank Mission & Vision', 'Edit the statements displayed on HR and staff dashboards.'),
         ('Performance Score Weights', 'Set the contribution of Deposit Mobilization, KPI, Self Assessment, Supervisor Assessment and Employee Development.')),
    steps('Update settings',
          'Open Settings and choose Bank Mission & Vision.',
          'Enter the mission and vision statements and select Save changes.',
          'Open Performance Score Weights and enter each component’s percentage.',
          'Confirm that the total is exactly 100%, then select Save weights and read the save result.'),
    note('Use Staff View to access your own employee services. If HR View is available on your staff account, use it to return to HR duties.')
])

page('QUICK REFERENCE', 'Follow the workflow',
     'Use these routes to identify the next action and the person responsible for it.', [
    rows('Request routes',
         ('Leave', 'Staff submits → supervisor approves or rejects → HR makes the final decision.'),
         ('Appraisal', 'HR starts cycle → staff self-assessment → supervisor assessment → HR approval or return.'),
         ('KPI progress', 'Staff submits value and evidence → supervisor approves progress or returns it.'),
         ('KPI period', 'Supervisor reviews and closes eligible period → Submit to HR → HR approves or returns.'),
         ('Payroll', 'HR configures paygroups → assigns staff → checks totals → runs payroll → staff views payslip.'),
         ('Training', 'HR assigns → employee completes and submits evidence → HR reviews.')),
    rows('Status meanings',
         ('Active / Draft / Pending', 'Work is ongoing or not yet complete; open the item to see who must act.'),
         ('Pending Supervisor / With Supervisor', 'The supervisor is the next reviewer.'),
         ('Pending HR / With HR', 'The item is awaiting HR action.'),
         ('Reviewed', 'A review step has finished; the period may still need closure or final approval.'),
         ('Returned', 'Read the feedback, correct the record and resubmit through the available form.'),
         ('Approved / Completed / Closed', 'A decision or lifecycle stage has finished. Check the record type and details.'),
         ('Rejected / Expired / Missed', 'The request did not proceed, the period ended or the target outcome was not met, according to the record.')),
    note('Always read the status on the actual record. Similar wording across Leave, KPI and Performance does not mean the workflows have identical stages.')
])

page('QUICK REFERENCE', 'Common questions & support',
     'Start with the relevant record, period and status before repeating an action.', [
    rows('What to do when…',
         ('A tab is missing', 'Check your workspace and access. Supervisor tools depend on role level and reporting assignments. Ask HR to verify your setup.'),
         ('A list is empty', 'Clear restrictive filters, check the period and use Refresh where offered. Confirm the assignment exists. If an error is visible, report it.'),
         ('Leave will not submit', 'Check required fields, dates, available balance, relief officer and the assigned supervisor.'),
         ('A KPI cannot be edited', 'Check whether it is awaiting review or the period is closed. Read any returned feedback and ask the responsible reviewer if needed.'),
         ('A payslip is absent', 'Check the selected year/month and ask HR whether payroll has been generated.'),
         ('Save is still spinning', 'Wait for the result. If an error appears, read it and check whether the record saved before trying again.'),
         ('AI reports a missing secret', 'Contact the application administrator. This is a service configuration issue; changing your question will not fix it.'),
         ('Test or LMS will not open', 'These tabs currently show Under development. LMS is intended for staff to upload and share learning materials; Test is intended for internal staff assessments and recruitment/interview tests.')),
    steps('Send a useful support request',
          'Open Contact Support / Need Help? or the available support route.',
          'State the workspace, tab, action and relevant period or record name.',
          'Include the exact visible error and what happened immediately before it. Submit the support request and follow the response.'),
    text('About this guide', 'Prepared from the Staff and HR pages, shared navigation and workflow scripts in the CMBank HRIS workspace on 23 September 2026. It documents the reviewed interface, not a live acceptance test. Menus and wording can vary as updates are published. No real employee records are included.')
])

styles = {
    'body': ParagraphStyle('body', fontName='Guide', fontSize=10, leading=14.5, textColor=DARK),
    'small': ParagraphStyle('small', fontName='Guide', fontSize=9, leading=13, textColor=GREY),
    'heading': ParagraphStyle('heading', fontName='GuideBold', fontSize=12, leading=16, textColor=GREEN),
    'title': ParagraphStyle('title', fontName='GuideBold', fontSize=25, leading=29, textColor=DARK),
    'intro': ParagraphStyle('intro', fontName='Guide', fontSize=11, leading=16, textColor=GREY),
}
c = canvas.Canvas(str(PDF), pagesize=(W,H))
c.setTitle('CMBank HRIS | Staff, Supervisor & HR User Guide')
c.setAuthor('CMBank HRIS')
c.setSubject('Dashboard tabs, functions and step-by-step operating instructions')
total = len(pages) + 2
positions = []
def para(txt, x, y, width, kind='body'):
    obj=Paragraph(txt, styles[kind]); _,height=obj.wrap(width,H)
    obj.drawOn(c,x,y-height)
    return y-height
def logo(x,y,width):
    # Use the approved asset and its existing SVG viewport without changing the artwork.
    scale=width/1250
    c.saveState()
    p=c.beginPath();p.rect(x,y,1250*scale,355*scale);c.clipPath(p,stroke=0,fill=0)
    c.drawImage(LOGO,x-265*scale,y-(887-248-355)*scale,width=1774*scale,height=887*scale)
    c.restoreState()
def footer(number,section):
    c.setStrokeColor(LINE);c.line(M,43,W-M,43)
    c.setFont('Guide',8);c.setFillColor(GREY)
    c.drawString(M,29,'CMBank HRIS  /  USER GUIDE  /  SEPTEMBER 2026')
    c.drawRightString(W-M,29,f'{number:02d} / {total:02d}')
def header(number,section,title,intro,key):
    c.bookmarkPage(key);c.addOutlineEntry(title,key,level=0)
    logo(M,H-78,142)
    c.setFont('GuideBold',9);c.setFillColor(GREEN);c.drawRightString(W-M,H-56,section)
    c.setStrokeColor(LINE);c.line(M,H-94,W-M,H-94)
    y=para(escape(title),M,H-115,W-2*M,'title')-12
    y=para(escape(intro),M,y,W-2*M,'intro')-21
    footer(number,section)
    return y

# Cover
c.setFillColor(PALE);c.rect(0,0,W,H,fill=1,stroke=0)
c.setFillColor(colors.white);c.rect(0,H-215,W,215,fill=1,stroke=0)
logo(M,H-158,365)
c.setFillColor(GREEN);c.rect(M,H-257,55,5,fill=1,stroke=0)
cover=ParagraphStyle('cover',fontName='GuideBold',fontSize=39,leading=45,textColor=DARK)
obj=Paragraph('Your guide to<br/>CMBank HRIS',cover);_,hh=obj.wrap(W-2*M,H);obj.drawOn(c,M,H-290-hh)
para('STAFF  /  SUPERVISOR  /  HR',M,385,W-2*M,'heading')
para('Every tab. Its purpose.<br/>Clear steps for everyday work.',M,344,400,'intro')
c.setFillColor(GREEN);c.roundRect(M,175,W-2*M,91,12,fill=1,stroke=0)
white=ParagraphStyle('white',fontName='Guide',fontSize=11,leading=17,textColor=colors.white)
obj=Paragraph('People, performance and payroll<br/><b>A practical dashboard user guide</b>',white);_,hh=obj.wrap(420,100);obj.drawOn(c,M+22,240-hh)
c.setFont('Guide',10);c.setFillColor(GREY);c.drawString(M,130,'Edition 1.0  •  23 September 2026')
footer(1,'');c.showPage()

# Contents
y=header(2,'CONTENTS','Find your task','Select a title below in a PDF reader that supports internal links.','contents')
for i,p in enumerate(pages):
    num=i+3
    c.setFillColor(GREEN if p['section'] not in ['STAFF','HR'] else DARK)
    c.setFont('Guide',9.4)
    c.drawString(M,y-10,p['title'])
    c.drawRightString(W-M,y-10,f'{num:02d}')
    c.linkRect('',f'topic-{i}',(M,y-16,W-M,y+2),relative=0,thickness=0)
    y-=23
footer(2,'');c.showPage()

for i,p in enumerate(pages):
    y=header(i+3,p['section'],p['title'],p['intro'],f'topic-{i}')
    for kind,title,content in p['blocks']:
        if title: y=para(escape(title),M,y,W-2*M,'heading')-7
        if kind=='steps':
            for j,item in enumerate(content,1):
                c.setFillColor(GREEN);c.circle(M+7,y-7,7,fill=1,stroke=0)
                c.setFillColor(colors.white);c.setFont('GuideBold',8);c.drawCentredString(M+7,y-10,str(j))
                y=para(escape(item),M+23,y,W-2*M-23)-7
        elif kind=='rows':
            for label,desc in content:
                y=para('<b>'+escape(label)+'</b> — '+escape(desc),M,y,W-2*M)-7
        elif kind=='note':
            obj=Paragraph(escape(content),styles['small']);_,height=obj.wrap(W-2*M-24,H)
            c.setFillColor(PALE);c.roundRect(M,y-height-18,W-2*M,height+18,6,fill=1,stroke=0)
            obj.drawOn(c,M+12,y-height-9);y-=height+22
        else: y=para(escape(content),M,y,W-2*M)-7
        y-=9
    positions.append((i+3,p['title'],round(y,1)))
    if y<58: raise RuntimeError(f'Page overflow: {p["title"]}: {y}')
    c.showPage()
c.save()

# Keep an editable text companion alongside the PDF.
md=['# CMBank HRIS — Staff, Supervisor & HR User Guide','Edition 1.0 · 23 September 2026','']
for p in pages:
    md += ['## '+p['title'],p['intro'],'']
    for kind,title,content in p['blocks']:
        if title: md += ['### '+title,'']
        if kind=='steps': md += [f'{i}. {v}' for i,v in enumerate(content,1)]
        elif kind=='rows': md += [f'- **{k}:** {v}' for k,v in content]
        else: md += [content]
        md += ['']
(OUT/'HR-HIVE-User-Guide.md').write_text('\n'.join(md),encoding='utf-8')
print(PDF)
print('Pages:',total)
print('Lowest body position:',min(positions,key=lambda v:v[2]))
