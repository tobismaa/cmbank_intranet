// staff-sidebar.js
// Renders a single consistent sidebar across all staff pages.

(function () {
    if (window.__staffSidebarRendered) return;
    window.__staffSidebarRendered = true;

    let staffBadgeRealtimeChannel = null;
    let staffBadgeRefreshTimer = null;

    async function ensureSupabaseClient() {
        if (window.supabaseClient) return window.supabaseClient;
        if (window.supabaseReady) {
            try {
                await window.supabaseReady;
            } catch {}
        }
        return window.supabaseClient || null;
    }

    // Profile completion is controlled centrally by Super Admin. If the setting
    // cannot be reached, allow the dashboard to load rather than blocking staff.
    let profileCompletionControlPromise = null;
    async function getProfileCompletionControl() {
        if (profileCompletionControlPromise) return profileCompletionControlPromise;
        profileCompletionControlPromise = (async () => {
            try {
                if (!window.firebaseReady || !window.firebaseDb) return { enabled: false };
                await Promise.race([
                    window.firebaseReady,
                    new Promise(resolve => setTimeout(resolve, 1200))
                ]);
                const snapshot = await Promise.race([
                    window.firebaseDb.collection('platform_settings').doc('profile_completion').get(),
                    new Promise(resolve => setTimeout(() => resolve(null), 1200))
                ]);
                const control = snapshot?.exists ? (snapshot.data() || {}) : {};
                const graceUntil = control.grace_until ? new Date(control.grace_until) : null;
                const inGrace = graceUntil && !Number.isNaN(graceUntil.getTime()) && graceUntil.getTime() > Date.now();
                return { enabled: control.enabled === true, inGrace, graceUntil };
            } catch (error) {
                console.warn('Profile completion control unavailable:', error);
                return { enabled: false };
            }
        })();
        return profileCompletionControlPromise;
    }

    function getActivePage() {
        try {
            const p = String(window.location.pathname || '').split('/').pop() || '';
            return p.toLowerCase();
        } catch {
            return '';
        }
    }

    function isStaffAuthError(error) {
        const message = String(error?.message || error || '').toLowerCase();
        return Number(error?.status) === 401
            || String(error?.code || '') === '401'
            || message.includes('jwt')
            || message.includes('unauthorized')
            || message.includes('invalid token')
            || message.includes('not authenticated');
    }

    async function redirectStaffToLogin(reason = 'Your session has expired. Please sign in again.') {
        if (window.__staffRedirectingToLogin) return;
        window.__staffRedirectingToLogin = true;
        try {
            sessionStorage.setItem('hrhub_login_notice', reason);
        } catch {}
        try {
            const client = await ensureSupabaseClient();
            await client?.auth?.signOut();
        } catch {}
        window.location.href = '../../index.html?login=1';
    }

    function navItem(href, icon, label, activePage, badgeId = '') {
        const isActive = activePage === href.toLowerCase();
        const badgeHtml = badgeId ? `<span class="nav-badge" id="${badgeId}" style="display:none;">0</span>` : '';
        return `
            <li class="ref-side-nav__item ${isActive ? 'active' : ''}">
                <a class="ref-side-link ${isActive ? 'active' : ''}" href="${href}" title="${label}">
                    <span class="icon">${icon}</span>
                    <span>${label}</span>
                    ${badgeHtml}
                </a>
            </li>
        `;
    }

    function ensureStaffTopNavBadges() {
        const configs = [
            { selector: '.ref-top-links a[href="staff-leave.html"], .leave-ref-links a[href="staff-leave.html"]', badge: 'badgeStaffLeave' },
            { selector: '.ref-top-links a[href="staff-payslips.html"], .leave-ref-links a[href="staff-payslips.html"]', badge: 'badgeStaffPayslip' },
            { selector: '.ref-top-links a[href="staff-appraisal.html"], .leave-ref-links a[href="staff-appraisal.html"]', badge: 'badgeStaffAppraisal' },
            { selector: '.ref-top-links a[href="staff-deposits.html"], .leave-ref-links a[href="staff-deposits.html"]', badge: 'badgeStaffDeposit' },
            { selector: '.ref-top-links a[data-supervisor-nav], .leave-ref-links a[data-supervisor-nav]', badge: 'badgeSupervisorApprovals' }
        ];

        configs.forEach(({ selector, badge }) => {
            document.querySelectorAll(selector).forEach((link) => {
                if (link.querySelector(`[data-badge-key="${badge}"]`)) return;
                const span = document.createElement('span');
                span.className = 'nav-badge';
                span.dataset.badgeKey = badge;
                span.style.display = 'none';
                span.textContent = '0';
                link.appendChild(span);
            });
        });
    }

    async function getCurrentStaffAccess() {
        try {
            const client = await ensureSupabaseClient();
            if (!client) return { canSeeSupervisorTab: false, isHrUser: false };

            const { data: { session }, error: sessionError } = await client.auth.getSession();
            if (sessionError) {
                if (isStaffAuthError(sessionError)) await redirectStaffToLogin();
                return { canSeeSupervisorTab: false, isHrUser: false };
            }
            const email = session?.user?.email;
            if (!email) return { canSeeSupervisorTab: false, isHrUser: false };

            const { data: me, error } = await client
                .from('staff')
                .select('id, level, user_type, status')
                .ilike('email', email)
                .maybeSingle();
            if (error) {
                if (isStaffAuthError(error)) await redirectStaffToLogin();
                else console.warn('Staff access check warning:', error);
                return { canSeeSupervisorTab: false, isHrUser: false };
            }

            const level = Number(String(me?.level ?? 1).match(/\d+/)?.[0] || 1);
            const { data: access, error: accessError } = await client
                .from('app_access').select('apps, roles, status').eq('email', email).maybeSingle();
            if (accessError) throw accessError;
            let profile = me;
            if (!profile) {
                const result = await client.from('login_accounts')
                    .select('user_type, status').eq('email', email).maybeSingle();
                if (result.error) throw result.error;
                profile = result.data;
            }
            const inactive = ['inactive', 'suspended', 'disabled', 'terminated']
                .includes(String(profile?.status || '').toLowerCase());
            const isHrUser = Boolean(profile) && !inactive && (access
                ? access.status === 'active' && access.apps?.includes('hr') && access.roles?.hr === 'hr'
                : String(profile.user_type || '').toLowerCase() === 'hr');

            return {
                canSeeSupervisorTab: Boolean(me?.id) && level > 1,
                isHrUser
            };
        } catch (e) {
            if (isStaffAuthError(e)) await redirectStaffToLogin();
            else console.warn('Staff access check warning:', e);
            return { canSeeSupervisorTab: false, isHrUser: false };
        }
    }

    function ensureHrViewSwitch(isHrUser) {
        if (!isHrUser) return;

        document.querySelectorAll('.ref-top-links, .leave-ref-links').forEach((menu) => {
            if (menu.querySelector('[data-hr-view-link]')) return;
            const link = document.createElement('a');
            link.href = '../hr/hr-dashboard.html';
            link.dataset.hrViewLink = 'true';
            link.textContent = 'HR View';
            link.title = 'Switch to HR dashboard';
            menu.appendChild(link);
        });

        const sidebarMenu = document.querySelector('nav.sidebar .ref-side-nav');
        if (sidebarMenu && !sidebarMenu.querySelector('[data-hr-view-link]')) {
            sidebarMenu.insertAdjacentHTML('beforeend', `
                <li class="ref-side-nav__item">
                    <a class="ref-side-link" href="../hr/hr-dashboard.html" data-hr-view-link title="HR View">
                        <span class="icon">&#8644;</span>
                        <span>HR View</span>
                    </a>
                </li>
            `);
        }
    }

    function getInitials(name) {
        const parts = String(name || '').trim().split(/\s+/).filter(Boolean).slice(0, 2);
        if (!parts.length) return 'SU';
        return parts.map((part) => part[0]?.toUpperCase() || '').join('');
    }

    function escapeHtml(value) {
        return String(value ?? '')
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');
    }

    function loadScriptOnce(src, marker) {
        return new Promise((resolve, reject) => {
            const key = marker || src;
            const existing = Array.from(document.querySelectorAll('script[data-loader-key]'))
                .find((script) => script.dataset.loaderKey === key);
            if (existing) {
                if (existing.dataset.loaded === 'true') return resolve();
                if (existing.dataset.failed === 'true') { existing.remove(); return loadScriptOnce(src, marker).then(resolve, reject); }
                existing.addEventListener('load', () => resolve(), { once: true });
                existing.addEventListener('error', () => reject(new Error(`Failed to load ${src}`)), { once: true });
                return;
            }

            const script = document.createElement('script');
            script.src = src;
            script.dataset.loaderKey = key;
            const timer = setTimeout(() => { script.dataset.failed = 'true'; script.remove(); reject(new Error(`Loading ${src} took too long. Please retry.`)); }, 20000);
            script.onload = () => {
                clearTimeout(timer);
                script.dataset.loaded = 'true';
                resolve();
            };
            script.onerror = () => { clearTimeout(timer); script.dataset.failed = 'true'; script.remove(); reject(new Error(`Failed to load ${src}`)); };
            document.body.appendChild(script);
        });
    }

    function titleCaseLabel(key) {
        return String(key || '')
            .replace(/_/g, ' ')
            .replace(/\b\w/g, (char) => char.toUpperCase());
    }

    async function loadProfileStaffRecord(force = false) {
        if (!force && window.currentStaff?.id) return window.currentStaff;

        const client = await ensureSupabaseClient();
        if (!client) throw new Error('Unable to connect to the server.');

        const sessionEmail = String(window.userEmail || '').trim()
            || String((await client.auth.getSession())?.data?.session?.user?.email || '').trim();
        if (!sessionEmail) throw new Error('No signed-in staff account found.');

        const { data, error } = await client
            .from('staff')
            .select('*')
            .eq('email', sessionEmail)
            .maybeSingle();

        if (error) {
            if (isStaffAuthError(error)) await redirectStaffToLogin();
            throw error;
        }
        if (!data) throw new Error('Staff profile not found.');

        window.currentStaff = data;
        window.hasStaffReportingLine = Boolean(data.supervisor_id);
        return data;
    }

    function reportingLineMessage() {
        return 'Your Reporting To manager has not been assigned. Please contact HR before using staff services.';
    }

    function requireReportingLine() {
        if (window.hasStaffReportingLine || window.currentStaff?.supervisor_id) return true;
        const now = Date.now();
        if (now - Number(window.__reportingLineNoticeAt || 0) > 600) {
            window.__reportingLineNoticeAt = now;
            if (window.AppDialog?.error) window.AppDialog.error(reportingLineMessage(), { title: 'Reporting line required' });
            else window.alert(reportingLineMessage());
        }
        return false;
    }

    function installReportingLineWorkflowGate() {
        if (document.documentElement.dataset.reportingLineGateBound === 'true') return;
        document.documentElement.dataset.reportingLineGateBound = 'true';

        const isProfileOrLogout = (element) => Boolean(element?.closest(
            '[data-profile-trigger], #logout, .logout-button, [data-close], .close-modal, .menu-button-ref, .sidebar-toggle-btn, [data-admin-menu-toggle]'
        ));

        document.addEventListener('submit', (event) => {
            const form = event.target;
            if (!(form instanceof HTMLFormElement)) return;
            if (form.matches('#staffProfileForm, #staffProfileCompletionForm')) return;
            if (!requireReportingLine()) {
                event.preventDefault();
                event.stopImmediatePropagation();
            }
        }, true);

        document.addEventListener('click', (event) => {
            const action = event.target.closest('a[href], button, [role="button"], .task-item.clickable');
            if (!action || isProfileOrLogout(action)) return;
            const href = String(action.getAttribute('href') || '');
            const opensWorkflow = /staff-(?:leave|kpi|appraisal|deposits|payslips)\.html/i.test(href)
                || Boolean(action.closest('.quick-actions-row, .tasks-list'))
                || action.hasAttribute('data-kpi-workspace-modal')
                || action.hasAttribute('data-deposit-trigger')
                || action.hasAttribute('data-leave-overview-trigger');
            if (!opensWorkflow || requireReportingLine()) return;
            event.preventDefault();
            event.stopImmediatePropagation();
            requireReportingLine();
        }, true);
    }

    async function loadOrganizationNameById(organizationId) {
        if (!organizationId) return 'Company';

        const client = await ensureSupabaseClient();
        if (!client) return 'Company';

        try {
            const { data, error } = await client
                .from('organizations')
                .select('name')
                .eq('id', organizationId)
                .maybeSingle();
            if (error) throw error;
            return data?.name || 'Company';
        } catch (err) {
            console.warn('Organization name warning:', err);
            return 'Company';
        }
    }

    async function withProfileApprover(staff) {
        if (!staff?.supervisor_id || staff.approver_name || staff.supervisor_name) return staff;

        try {
            const client = await ensureSupabaseClient();
            if (!client) return staff;
            const { data, error } = await client
                .from('staff')
                .select('id, name, email, role')
                .eq('id', staff.supervisor_id)
                .maybeSingle();
            if (error) throw error;
            const approverName = data?.name || data?.email || '';
            if (!approverName) return staff;
            return {
                ...staff,
                approver_name: approverName,
                supervisor_name: approverName,
                approver_role: data?.role || ''
            };
        } catch (error) {
            console.warn('Profile approver lookup warning:', error);
            return staff;
        }
    }

    function getEditableProfileFields(staff) {
        const candidates = [
            { key: 'name', label: 'Full Name', type: 'text', required: true },
            { key: 'phone_number', label: 'Phone Number', type: 'tel' },
            { key: 'phone', label: 'Phone', type: 'tel' },
            { key: 'contact_address', label: 'Contact Address', type: 'textarea', full: true },
            { key: 'address', label: 'Address', type: 'textarea', full: true },
            { key: 'employee_id', label: 'Employee ID', type: 'text' },
            { key: 'staff_number', label: 'Staff Number', type: 'text' },
            { key: 'account_number', label: 'Account Number', type: 'text' },
            { key: 'gender', label: 'Gender', type: 'select', options: ['Male', 'Female'] }
        ];

        return candidates.filter((field) => field.key === 'name' || Object.prototype.hasOwnProperty.call(staff || {}, field.key));
    }

    // ============= TABBED PROFILE MODAL FUNCTIONS =============

    function formatDashboardDate(dateString) {
        if (!dateString) return '-';
        const date = new Date(dateString);
        if (Number.isNaN(date.getTime())) return '-';
        return date.toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' });
    }

    function getProfileGroups(staff) {
        function calculateAge(dob) {
            if (!dob) return '-';
            const birthDate = new Date(dob);
            if (isNaN(birthDate.getTime())) return '-';
            const today = new Date();
            let age = today.getFullYear() - birthDate.getFullYear();
            const m = today.getMonth() - birthDate.getMonth();
            if (m < 0 || (m === 0 && today.getDate() < birthDate.getDate())) {
                age--;
            }
            return age;
        }

        function calculateService(employmentDate) {
            if (!employmentDate) return '-';
            const start = new Date(employmentDate);
            if (isNaN(start.getTime())) return '-';
            const today = new Date();
            let years = today.getFullYear() - start.getFullYear();
            let months = today.getMonth() - start.getMonth();
            if (months < 0) {
                years--;
                months += 12;
            }
            return `${years}y ${months}m`;
        }

        const dob = staff?.date_of_birth || staff?.dob || staff?.birthday || null;
        const age = dob ? calculateAge(dob) : '-';
        const employmentDate = staff?.employment_date || staff?.date_employed || null;
        const serviceLength = employmentDate ? calculateService(employmentDate) : '-';
        const approverName = staff?.approver_name
            || staff?.supervisor_name
            || staff?.reporting_to
            || (staff?.supervisor_id ? 'Assigned reporting manager' : '-');

        const fullName = [staff?.other_names, staff?.surname].filter(Boolean).join(' ').trim() || staff?.name || '-';

        const groups = {
            'Employment': {
                icon: '💼',
                fields: [
                    { label: 'Staff Number', value: staff?.employee_id || staff?.staff_number || '-' },
                    { label: 'Job Title', value: staff?.job_title || staff?.role || '-' },
                    { label: 'Pay Grade', value: staff?.pay_grade || '-' },
                    { label: 'Pay Group', value: staff?.paygroup || '-' },
                    { label: 'Employment Type', value: staff?.employment_type || '-' },
                    { label: 'Employment Date', value: employmentDate ? formatDashboardDate(employmentDate) : '-' },
                    { label: 'Effective Date', value: staff?.effective_date ? formatDashboardDate(staff.effective_date) : '-' },
                    { label: 'Reporting To', value: approverName },
                    { label: 'Location', value: staff?.location || '-' },
                    { label: 'File Number', value: staff?.file_number || '-' },
                    { label: 'Length of Service', value: serviceLength },
                    { label: 'Years Left in Service', value: staff?.years_left_in_service || '-' },
                ]
            },
            'Personal': {
                icon: '👤',
                fields: [
                    { label: 'Full Name', value: fullName },
                    { label: 'Maiden Surname', value: staff?.maiden_surname || '-' },
                    { label: 'Gender', value: staff?.gender || '-' },
                    { label: 'Date of Birth', value: dob ? formatDashboardDate(dob) : '-' },
                    { label: 'Age', value: age },
                    { label: 'Marital Status', value: staff?.marital_status || '-' },
                    { label: 'Religion', value: staff?.religion || '-' },
                    { label: 'Title', value: staff?.title || '-' },
                    { label: 'Contact Address', value: staff?.contact_address || staff?.address || '-' },
                    { label: 'Phone Number', value: staff?.phone_number || staff?.phone || '-' },
                    { label: 'Email', value: staff?.email || '-' },
                    { label: 'Local Govt. Area', value: staff?.local_govt_area || '-' },
                    { label: 'State of Origin', value: staff?.state_of_origin || '-' },
                    { label: 'Town of Origin', value: staff?.town_of_origin || '-' },
                ]
            },
            'Banking & Finance': {
                icon: '🏦',
                fields: [
                    { label: 'Bank', value: staff?.bank || '-' },
                    { label: 'Bank Sort Code', value: staff?.bank_sort_code || '-' },
                    { label: 'Bank Code', value: staff?.bank_code || '-' },
                    { label: 'Account Number', value: staff?.account_number || '-' },
                    { label: 'BVN', value: staff?.bvn || '-' },
                    { label: 'Tax Number', value: staff?.tax_number || '-' },
                    { label: 'PFA', value: staff?.pfa || '-' },
                    { label: 'PFA Name', value: staff?.pfa_name || '-' },
                    { label: 'Pension Employer Code', value: staff?.pension_employer_code || '-' },
                    { label: 'NHF Employer Code', value: staff?.nhf_employer_code || '-' },
                    { label: 'NHF Number', value: staff?.nhf_number || '-' },
                    { label: 'NSITF Employer Code', value: staff?.nsitf_employer_code || '-' },
                    { label: 'NIN', value: staff?.nin || '-' },
                ]
            },
            'Next of Kin': {
                icon: '👨‍👩‍👦',
                fields: [
                    { label: 'Kin Name', value: staff?.kin_name || '-' },
                    { label: 'Kin Relationship', value: staff?.kin_relationship || '-' },
                    { label: 'Kin Phone Number', value: staff?.kin_phone_number || '-' },
                    { label: 'Kin Email', value: staff?.kin_email || '-' },
                    { label: 'Kin Address', value: staff?.kin_address || '-' },
                ]
            },
            'Dependants': {
                icon: '👶',
                fields: [
                    { label: 'First Dependant Name', value: staff?.first_dependant_name || '-' },
                    { label: 'First Dependant Relationship', value: staff?.first_dependant_relationship || '-' },
                    { label: 'Number of Children', value: staff?.no_of_children || staff?.number_of_children || '-' },
                    { label: 'Number of Dependants', value: staff?.no_of_dependants || staff?.number_of_dependants || '-' },
                ]
            },
            'Education': {
                icon: '🎓',
                fields: [
                    { label: 'Educational Grade', value: staff?.educational_grade || '-' },
                    { label: 'Institution', value: staff?.institution || '-' },
                    { label: 'Institution Type', value: staff?.institutiontype || staff?.institution_type || '-' },
                    { label: 'Qualifications', value: staff?.qualifications || '-' },
                    { label: 'Second Educational Course', value: staff?.second_educational_course || '-' },
                    { label: 'Second Educational Qualification', value: staff?.second_educational_qualification || '-' },
                    { label: 'Year of Qualification', value: staff?.year_of_qualification || '-' },
                ]
            },
            'Appraisal': {
                icon: '📊',
                fields: [
                    { label: 'Attached Appraisal Form', value: staff?.attached_appraisal_form || '-' },
                    { label: 'Confirmation Date', value: staff?.confirmation_date ? formatDashboardDate(staff.confirmation_date) : '-' },
                    { label: 'Confirmation Status', value: staff?.confirmation_status || '-' },
                    { label: 'Month Captured', value: staff?.month_captured || '-' },
                ]
            },
            'Disengagement': {
                icon: '🚪',
                fields: [
                    { label: 'Disengagement Date', value: staff?.disengagement_date ? formatDashboardDate(staff.disengagement_date) : 'Still Active' },
                ]
            }
        };

        const filteredGroups = {};
        for (const [key, group] of Object.entries(groups)) {
            if (key === 'Employment' || key === 'Personal' || key === 'Banking & Finance') {
                filteredGroups[key] = group;
                continue;
            }
            const hasValue = group.fields.some(f => f.value && f.value !== '-');
            if (hasValue) {
                filteredGroups[key] = group;
            }
        }

        return filteredGroups;
    }

    function renderProfileWithTabs(staff, organizationName) {
        const groups = getProfileGroups(staff);
        const groupNames = Object.keys(groups);
        
        if (!groupNames.length) {
            return `
                <div class="empty-panel-note" style="padding: 40px; text-align: center; color: #7485b2;">
                    No profile information available.
                </div>
            `;
        }

        let tabsHtml = '<div class="profile-tabs">';
        groupNames.forEach((name, index) => {
            const group = groups[name];
            const activeClass = index === 0 ? 'active' : '';
            tabsHtml += `
                <button type="button" class="profile-tab-btn ${activeClass}" data-profile-tab="${index}" data-index="${index}">
                    <span class="tab-icon">${group.icon}</span>
                    ${name}
                </button>
            `;
        });
        tabsHtml += '</div>';

        let panelsHtml = '<div class="profile-tab-panels">';
        groupNames.forEach((name, index) => {
            const group = groups[name];
            const activeClass = index === 0 ? 'active' : '';
            
            let fieldsHtml = '';
            group.fields.forEach(field => {
                const value = field.value || '-';
                fieldsHtml += `
                    <div class="profile-field-item">
                        <span class="field-label">${field.label}</span>
                        <span class="field-value">${value}</span>
                    </div>
                `;
            });

            panelsHtml += `
                <div class="profile-tab-panel ${activeClass}" data-profile-panel="${index}">
                    <div class="profile-fields-grid">
                        ${fieldsHtml}
                    </div>
                </div>
            `;
        });
        panelsHtml += '</div>';

        const initials = getInitials(staff?.name);
        const fullName = staffDisplayName(staff, window.firebaseAuth?.currentUser);
        const role = staff?.role || 'Employee';
        const orgName = organizationName || 'Company';
        const employeeId = staff?.employee_id || staff?.staff_number || '';

        return `
            <div class="profile-header">
                <div class="profile-avatar-large">${initials}</div>
                <div class="profile-header-info">
                    <h3>${fullName}</h3>
                    <p>${role} · ${orgName}</p>
                    ${employeeId ? `<span class="profile-id-badge">${employeeId}</span>` : ''}
                </div>
            </div>
            ${tabsHtml}
            ${panelsHtml}
        `;
    }

    // ============= PROFILE MODAL =============

    function ensureProfileModal() {
        let modal = document.getElementById('profileModal');
        if (!modal) {
            modal = document.createElement('div');
            modal.id = 'profileModal';
            modal.className = 'modal';
            modal.innerHTML = `
                <div class="modal-content profile-modal-shell">
                    <div class="modal-header">
                        <h2>Staff Profile</h2>
                        <span class="close-modal" data-close="profileModal">&times;</span>
                    </div>
                    <div class="modal-body profile-modal-body" id="profileDetails"></div>
                </div>
            `;
            document.body.appendChild(modal);
        } else {
            const content = modal.querySelector('.modal-content');
            if (content) content.classList.add('profile-modal-shell');
            const body = modal.querySelector('#profileDetails, .modal-body');
            if (body) {
                body.id = 'profileDetails';
                body.classList.add('profile-modal-body');
            }
            const headerTitle = modal.querySelector('.modal-header h2');
            if (headerTitle) headerTitle.textContent = 'Staff Profile';
        }
        return modal;
    }

    function bindProfileModalClose(modal) {
        modal.querySelectorAll('[data-close="profileModal"]').forEach((el) => {
            if (el.dataset.bound === 'true') return;
            el.dataset.bound = 'true';
            el.addEventListener('click', () => {
                modal.style.display = 'none';
                modal.classList.remove('is-open');
            });
        });
        // Keep forms open when the backdrop is clicked.
        modal.addEventListener('click', function(e) {
            if (e.target === this) e.stopPropagation();
        });
    }

    function activateProfileTab(body, tab) {
        if (!body || !tab) return;
        const tabBtns = body.querySelectorAll('.profile-tab-btn');
        const panels = body.querySelectorAll('.profile-tab-panel');

        tabBtns.forEach(btn => btn.classList.remove('active'));
        panels.forEach(panel => panel.classList.remove('active'));
        tab.classList.add('active');

        const panelId = tab.getAttribute('data-profile-tab');
        const targetPanel = body.querySelector(`.profile-tab-panel[data-profile-panel="${panelId}"]`);
        if (targetPanel) targetPanel.classList.add('active');
    }

    function bindProfileTabs(body) {
        if (!body) return;
        body.querySelectorAll('.profile-tab-btn').forEach((btn) => {
            if (btn.dataset.profileTabBound === 'true') return;
            btn.dataset.profileTabBound = 'true';
            btn.addEventListener('click', function() {
                activateProfileTab(body, this);
            });
        });

        if (!body.querySelector('.profile-tab-btn.active')) {
            activateProfileTab(body, body.querySelector('.profile-tab-btn'));
        }
    }

    async function openStaffProfileModal(event) {
        if (event?.preventDefault) event.preventDefault();

        const modal = ensureProfileModal();
        const body = modal.querySelector('#profileDetails');
        if (!body) return;

        modal.style.display = 'flex';
        modal.classList.add('is-open');
        bindProfileModalClose(modal);
        body.innerHTML = '<div class="loading-message">Loading profile...</div>';

        try {
            if (window.uiModalSpinner?.show) window.uiModalSpinner.show(modal, 'Loading profile...');
            const staff = await withProfileApprover(await loadProfileStaffRecord(true));
            window.currentStaff = staff;
            const organizationName = await loadOrganizationNameById(staff.organization_id);

            // Use the new tabbed rendering
            body.innerHTML = renderProfileWithTabs(staff, organizationName);
            bindProfileModalClose(modal);
            bindProfileTabs(body);

        } catch (err) {
            console.warn('Profile modal load warning:', err);
            body.innerHTML = `<div class="loading-message" style="color:#b42318;">Unable to load profile details right now. ${escapeHtml(err?.message || '')}</div>`;
        } finally {
            try { window.uiModalSpinner?.hide?.(modal); } catch {}
        }
    }

    window.openStaffSidebarProfileModal = openStaffProfileModal;
    window.openStaffProfileModal = openStaffProfileModal;

    // Keep old render function for fallback
    function renderProfileModalBodyOld(staff, organizationName) {
        const editableFields = getEditableProfileFields(staff);
        const readonlyFields = [
            { label: 'Work Email', value: staff?.email || '-' },
            { label: 'Role', value: staff?.role || 'Employee' },
            { label: 'Company', value: organizationName || 'Company' },
            { label: 'Level', value: staff?.level ?? '-' }
        ];

        if (staff?.employee_id || staff?.staff_number) {
            readonlyFields.push({ label: 'Staff Code', value: staff?.employee_id || staff?.staff_number });
        }

        const readonlyHtml = readonlyFields.map((item) => `
            <div class="profile-info-item">
                <span>${escapeHtml(item.label)}</span>
                <strong>${escapeHtml(item.value)}</strong>
            </div>
        `).join('');

        const fieldHtml = editableFields.map((field) => {
            const rawValue = staff?.[field.key] ?? '';
            const value = escapeHtml(rawValue);

            if (field.type === 'textarea') {
                return `
                    <div class="form-group ${field.full ? 'full' : ''}">
                        <label for="profileField_${field.key}">${escapeHtml(field.label)}</label>
                        <textarea id="profileField_${field.key}" name="${field.key}" class="form-control" rows="4">${value}</textarea>
                    </div>
                `;
            }

            if (field.type === 'select') {
                const options = (field.options || []).map((option) => {
                    const selected = String(rawValue || '').toLowerCase() === String(option).toLowerCase() ? 'selected' : '';
                    return `<option value="${escapeHtml(option)}" ${selected}>${escapeHtml(option)}</option>`;
                }).join('');

                return `
                    <div class="form-group ${field.full ? 'full' : ''}">
                        <label for="profileField_${field.key}">${escapeHtml(field.label)}</label>
                        <select id="profileField_${field.key}" name="${field.key}" class="form-control">
                            <option value="">Select ${escapeHtml(field.label)}</option>
                            ${options}
                        </select>
                    </div>
                `;
            }

            return `
                <div class="form-group ${field.full ? 'full' : ''}">
                    <label for="profileField_${field.key}">${escapeHtml(field.label)}</label>
                    <input
                        id="profileField_${field.key}"
                        name="${field.key}"
                        type="${escapeHtml(field.type || 'text')}"
                        class="form-control"
                        value="${value}"
                        ${field.required ? 'required' : ''}
                    >
                </div>
            `;
        }).join('');

        return `
            <div class="profile-hero">
                <div class="profile-avatar-xl">${escapeHtml(getInitials(staff?.name))}</div>
                <div class="profile-hero-copy">
                    <h3>${escapeHtml(staffDisplayName(staff, window.firebaseAuth?.currentUser))}</h3>
                    <p>${escapeHtml(staff?.role || 'Employee')} · ${escapeHtml(organizationName || 'Company')}</p>
                </div>
            </div>

            <div class="profile-panels">
                <section class="profile-panel">
                    <div class="profile-panel-head">
                        <div>
                            <h4>Staff Details</h4>
                            <p>Read-only employment details linked to your account.</p>
                        </div>
                    </div>
                    <div class="profile-info-list">
                        ${readonlyHtml}
                    </div>
                </section>

                <section class="profile-panel">
                    <div class="profile-panel-head">
                        <div>
                            <h4>Personal Details</h4>
                            <p>Update the personal fields your staff record already supports.</p>
                        </div>
                    </div>

                    <form id="staffProfileForm">
                        <div class="profile-form-grid">
                            ${fieldHtml}
                        </div>
                        <p class="profile-modal-note">Role, organization, and access level stay read-only here to protect account permissions.</p>
                        <div class="profile-modal-actions">
                            <span class="profile-save-state" id="profileSaveState"></span>
                            <button type="button" class="btn btn-secondary" data-close="profileModal">Cancel</button>
                            <button type="submit" class="btn btn-primary" id="profileSaveBtn">Save Changes</button>
                        </div>
                    </form>
                </section>
            </div>
        `;
    }

    async function saveStaffProfileForm(event) {
        event.preventDefault();

        const form = event.currentTarget;
        const saveBtn = document.getElementById('profileSaveBtn');
        const stateEl = document.getElementById('profileSaveState');

        try {
            const client = await ensureSupabaseClient();
            if (!client) throw new Error('Unable to connect to the server.');

            const staff = await loadProfileStaffRecord();
            const editableFields = getEditableProfileFields(staff);
            const updates = {};

            editableFields.forEach((field) => {
                const input = form.elements[field.key];
                if (!input) return;
                updates[field.key] = String(input.value || '').trim() || null;
            });

            if (Object.prototype.hasOwnProperty.call(updates, 'name')) {
                updates.name = updates.name || staffDisplayName(staff, window.firebaseAuth?.currentUser);
            }

            if (updates.employee_id && updates.employee_id !== staff.employee_id) {
                const { data: existingEmployee, error: employeeCheckError } = await client
                    .from('staff')
                    .select('id, name')
                    .eq('employee_id', updates.employee_id)
                    .neq('id', staff.id)
                    .maybeSingle();

                if (employeeCheckError) throw employeeCheckError;
                if (existingEmployee?.id) {
                    throw new Error(`Employee ID "${updates.employee_id}" is already assigned to another staff member. Please use a unique employee ID.`);
                }
            }

            if (saveBtn) {
                saveBtn.disabled = true;
                saveBtn.textContent = 'Saving...';
            }
            if (stateEl) stateEl.textContent = 'Saving your changes...';

            const { data, error } = await client
                .from('staff')
                .update(updates)
                .eq('id', staff.id)
                .select('*')
                .maybeSingle();

            if (error) throw error;

            window.currentStaff = await withProfileApprover({ ...staff, ...updates, ...(data || {}) });
            const organizationName = await loadOrganizationNameById(window.currentStaff.organization_id);
            updateProfileDisplay(window.currentStaff, organizationName);

            const body = document.getElementById('profileDetails');
            if (body) {
                body.innerHTML = renderProfileWithTabs(window.currentStaff, organizationName);
                bindProfileModalClose(document.getElementById('profileModal'));
                bindProfileTabs(body);
            }

            showStaffSuccessModal('Your profile has been updated successfully.', 'Profile Saved');
        } catch (err) {
            console.warn('Profile save warning:', err);
            if (stateEl) stateEl.textContent = '';
            const isDuplicateEmployeeId = err?.code === '23505'
                && (/employee_id/i.test(err?.details || '') || /staff_employee_id_key/i.test(err?.message || ''));
            const message = isDuplicateEmployeeId
                ? 'This Employee ID is already assigned to another staff member. Please use a unique Employee ID.'
                : (err.message || 'Unable to save profile changes.');
            if (window.staffToast) {
                window.staffToast(message, 'error');
            }
        } finally {
            if (saveBtn) {
                saveBtn.disabled = false;
                saveBtn.textContent = 'Save Changes';
            }
            if (stateEl && !stateEl.textContent) stateEl.textContent = '';
        }
    }

    function updateProfileDisplay(staff, organizationName) {
        const orgName = organizationName || 'Company';
        const initials = getInitials(staff?.name);

        const userName = document.getElementById('staffName');
        if (userName) userName.textContent = `Hello, ${staffDisplayName(staff, window.firebaseAuth?.currentUser)}`;

        const userRole = document.getElementById('staffRole');
        if (userRole) userRole.textContent = `${staff?.role || 'Employee'} | ${orgName}`;

        ['staffAvatar', 'profileCardAvatar'].forEach((id) => {
            const el = document.getElementById(id);
            if (el) el.textContent = initials;
        });

        const summaryName = document.getElementById('profileSummaryName');
        if (summaryName) summaryName.textContent = staffDisplayName(staff, window.firebaseAuth?.currentUser);

        const summaryRole = document.getElementById('profileSummaryRole');
        if (summaryRole) summaryRole.textContent = staff?.role || 'Employee';

        const summaryMeta = document.getElementById('profileEmployeeMeta');
        if (summaryMeta) {
            const employeeCode = staff?.employee_id || staff?.staff_number || 'Staff profile';
            summaryMeta.textContent = employeeCode;
        }

        const heading = document.getElementById('welcomeHeading');
        if (heading && /good\s(morning|afternoon|evening)/i.test(heading.textContent || '')) {
            const prefix = String(heading.textContent || '').split(',')[0];
            heading.innerHTML = `${escapeHtml(prefix)}, ${escapeHtml(staffDisplayName(staff, window.firebaseAuth?.currentUser))}! &#128075;`;
        }
    }

    // ============= LEAVE FUNCTIONS =============

    function staffLeaveDays(startDateStr, endDateStr) {
        if (!startDateStr || !endDateStr) return '';
        const start = new Date(startDateStr);
        const end = new Date(endDateStr);
        if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end < start) return '';

        let count = 0;
        const cur = new Date(start.getFullYear(), start.getMonth(), start.getDate());
        const last = new Date(end.getFullYear(), end.getMonth(), end.getDate());
        while (cur <= last) {
            const day = cur.getDay();
            if (day !== 0 && day !== 6) count += 1;
            cur.setDate(cur.getDate() + 1);
        }
        return count > 0 ? String(count) : '';
    }

    function staffDateLabel(value) {
        if (!value) return '-';
        try {
            return new Date(value).toLocaleDateString('en-GB');
        } catch {
            return String(value);
        }
    }

    function ensureLeaveOverviewModal() {
        let modal = document.getElementById('leaveOverviewModal');
        if (modal) return modal;

        modal = document.createElement('div');
        modal.id = 'leaveOverviewModal';
        modal.className = 'modal';
        modal.innerHTML = `
            <div class="modal-content leave-overview-shell">
                <div class="modal-header">
                    <h2>Leave</h2>
                    <span class="close-modal" data-close="leaveOverviewModal">&times;</span>
                </div>
                <div class="modal-body">
                    <div class="leave-overview-breadcrumb">Dashboard > Apply for Leave</div>
                    <section class="leave-overview-panel">
                        <h3 class="leave-overview-title">&#128214; Leave Application</h3>
                        <div class="leave-overview-cards" id="leaveOverviewCards"></div>
                        <div class="leave-overview-scrollbar" aria-hidden="true">
                            <span></span>
                        </div>
                        <div class="leave-overview-history-head">
                            <h3>Leave History</h3>
                        </div>
                        <div class="leave-overview-table-wrap">
                            <table class="leave-overview-table">
                                <thead>
                                    <tr>
                                        <th>Name(s)</th>
                                        <th>Duration(s)</th>
                                        <th>Start Date</th>
                                        <th>End Date</th>
                                        <th>Type</th>
                                        <th>Reason(s)</th>
                                        <th>Actions</th>
                                    </tr>
                                </thead>
                                <tbody id="leaveOverviewRows">
                                    <tr><td colspan="7" class="loading-message">Loading...</td></tr>
                                </tbody>
                            </table>
                        </div>
                    </section>
                </div>
            </div>
        `;
        document.body.appendChild(modal);
        bindSimpleModalClose(modal);
        return modal;
    }

    function ensureLeaveApplyModal() {
        let modal = document.getElementById('leaveApplyModal');
        if (modal) return modal;

        modal = document.createElement('div');
        modal.id = 'leaveApplyModal';
        modal.className = 'modal';
        modal.innerHTML = `
            <div class="modal-content leave-application-shell">
                <div class="modal-header">
                    <div>
                        <h2>Leave Application</h2>
                        <p>Submit your dates and handover coverage for approval.</p>
                    </div>
                    <span class="close-modal" data-close="leaveApplyModal">&times;</span>
                </div>
                <div class="modal-body">
                    <form id="leaveApplyForm">
                        <p class="leave-application-help" id="leaveApplyHelp">Fill the required fields below to apply for annual leave.</p>
                        <div class="form-group">
                            <label>Leave Type</label>
                            <input type="text" id="leaveApplyType" class="form-control" readonly aria-readonly="true" />
                        </div>
                        <div class="form-row">
                            <div class="form-group">
                                <label>Start Date</label>
                                <input type="date" id="leaveApplyStart" class="form-control" required>
                            </div>
                            <div class="form-group">
                                <label>Number of Days</label>
                                <input type="number" id="leaveApplyDays" class="form-control" min="1" max="365" step="1" aria-describedby="leaveApplyBalanceMessage" required>
                                <p id="leaveApplyBalanceMessage" role="alert" style="color:#b42318;font-size:12px;margin:6px 0 0;"></p>
                            </div>
                        </div>
                        <div class="form-row">
                            <div class="form-group">
                                <label>End Date</label>
                                <input type="date" id="leaveApplyEnd" class="form-control" disabled readonly aria-readonly="true" required>
                            </div>
                            <div class="form-group">
                                <label>Resumption Date</label>
                                <input type="date" id="leaveApplyResume" class="form-control" readonly aria-readonly="true">
                            </div>
                        </div>
                        <div class="form-group"><label for="leaveApplyReason">Reason for leave *</label><textarea id="leaveApplyReason" class="form-control" rows="2" required maxlength="2000" placeholder="Explain why you are requesting leave"></textarea></div>
                        <div class="form-group">
                            <label>Attach handover document <span class="muted">(optional)</span></label>
                            <div class="leave-file-control">
                                <label for="leaveApplyFile">Upload</label>
                                <input type="file" id="leaveApplyFile">
                                <span id="leaveApplyFileName"></span>
                            </div>
                        </div>
                        <div class="form-group">
                            <label>Choose Relief Officer</label>
                            <select id="leaveApplyReliefId" class="form-control" required>
                                <option value="">Loading staff...</option>
                            </select>
                        </div>
                        <div class="modal-actions">
                            <button type="reset" class="btn btn-reset">Clear</button>
                            <button type="submit" class="btn btn-primary" id="leaveApplySubmit">Submit Request</button>
                        </div>
                    </form>
                </div>
            </div>
        `;
        document.body.appendChild(modal);
        bindSimpleModalClose(modal);
        bindLeaveApplyForm(modal);
        return modal;
    }

    function bindSimpleModalClose(modal) {
        if (!modal || modal.dataset.simpleCloseBound === 'true') return;
        modal.dataset.simpleCloseBound = 'true';
        modal.querySelectorAll('[data-close]').forEach((el) => {
            el.addEventListener('click', () => closeModalBox(modal));
        });
    }

    function closeModalBox(modal) {
        if (!modal) return;
        if (modal.id === 'supervisorApprovalsModal') {
            try { sessionStorage.removeItem(`staff-approvals-open:${location.pathname}`); } catch {}
        }
        if (modal.id === 'performanceDetailModal' && modal.dataset.draftKey) {
            try {
                const draft = JSON.parse(sessionStorage.getItem(modal.dataset.draftKey) || 'null');
                if (draft) sessionStorage.setItem(modal.dataset.draftKey, JSON.stringify({ ...draft, open: false }));
            } catch {}
        }
        modal.style.display = 'none';
        modal.classList.remove('is-open');
        if (modal.id === 'performanceDetailModal' && modal.dataset.restoreOverview === 'true') {
            delete modal.dataset.restoreOverview;
            const overview = document.getElementById('performanceOverviewModal');
            if (overview) openModalBox(overview);
        }
    }

    function openModalBox(modal) {
        if (!modal) return;
        modal.style.display = 'block';
        modal.classList.add('is-open');
    }

    function ensureStaffSuccessModal() {
        let modal = document.getElementById('staffSuccessModal');
        if (modal) return modal;

        modal = document.createElement('div');
        modal.id = 'staffSuccessModal';
        modal.className = 'modal staff-feedback-modal';
        modal.innerHTML = `
            <div class="modal-content staff-feedback-shell">
                <div class="staff-feedback-icon" aria-hidden="true">&#10003;</div>
                <h2 id="staffSuccessTitle">Success</h2>
                <p id="staffSuccessMessage">Your changes have been saved.</p>
                <button type="button" class="btn btn-primary" data-close="staffSuccessModal">Close</button>
            </div>
        `;
        document.body.appendChild(modal);
        bindSimpleModalClose(modal);
        return modal;
    }

    function showStaffSuccessModal(message, title = 'Success') {
        const modal = ensureStaffSuccessModal();
        const titleEl = modal.querySelector('#staffSuccessTitle');
        const messageEl = modal.querySelector('#staffSuccessMessage');
        if (titleEl) titleEl.textContent = title;
        if (messageEl) messageEl.textContent = message || 'Your changes have been saved.';
        openModalBox(modal);
    }

    function normalizeLeaveModalType(type) {
        const value = String(type || '').toLowerCase();
        if (value === 'annual') return 'Annual';
        if (value === 'casual') return 'Casual';
        if (value === 'sick') return 'Sick';
        if (value === 'maternity') return 'Maternity';
        if (value === 'compassionate') return 'Compassionate';
        if (value === 'examination' || value === 'exam') return 'Examination';
        if (value === 'paternity') return 'Paternity';
        return null;
    }

    function getEffectiveLeaveModalEntitlements(rows, staff) {
        const payrollLevelId = staff?.payroll_level_id == null ? '' : String(staff.payroll_level_id);
        const byType = new Map();

        (rows || []).forEach((row) => {
            const type = normalizeLeaveModalType(row.leave_type);
            if (!type) return;

            const key = `${row.year ?? ''}:${type}`;
            const rowLevelId = row.payroll_level_id == null ? '' : String(row.payroll_level_id);
            const isLevelMatch = payrollLevelId && rowLevelId === payrollLevelId;
            const isDefault = !rowLevelId;
            if (!isLevelMatch && !isDefault) return;

            const existing = byType.get(key);
            if (!existing || (isLevelMatch && !existing.__levelMatch)) {
                byType.set(key, { ...row, __levelMatch: Boolean(isLevelMatch) });
            }
        });

        return Array.from(byType.values());
    }

    async function loadLeaveModalData(staff) {
        const client = await ensureSupabaseClient();
        if (!client || !staff?.id) return { leaves: [], reliefUsers: [], balances: {} };

        const [reliefResult, leaveResult] = await Promise.all([
            client.from('staff')
                .select('id, name, email')
                .eq('organization_id', staff.organization_id)
                .neq('id', staff.id)
                .order('name', { ascending: true }),
            client.from('leave_requests')
                .select('*')
                .eq('staff_id', staff.id)
                .order('created_at', { ascending: false })
        ]);

        let entitlementResult = await client.from('leave_entitlements')
            .select('year, leave_type, total_days, payroll_level_id')
            .eq('organization_id', staff.organization_id)
            .eq('year', new Date().getFullYear());

        if (entitlementResult.error && (/payroll_level_id/i.test(entitlementResult.error.message || '') || entitlementResult.error.code === '42703')) {
            entitlementResult = await client.from('leave_entitlements')
                .select('year, leave_type, total_days')
                .eq('organization_id', staff.organization_id)
                .eq('year', new Date().getFullYear());
        }

        let reliefUsers = reliefResult.error ? [] : (reliefResult.data || []);
        if (reliefResult.error && /name/i.test(reliefResult.error.message || '')) {
            const { data: fallbackReliefUsers } = await client.from('staff')
                .select('id, email')
                .eq('organization_id', staff.organization_id)
                .neq('id', staff.id)
                .order('email', { ascending: true });
            reliefUsers = fallbackReliefUsers || [];
        }

        const leaves = leaveResult.error ? [] : (leaveResult.data || []);
        const entitlements = entitlementResult.error ? [] : getEffectiveLeaveModalEntitlements(entitlementResult.data || [], staff);
        const approved = leaves.filter((leave) => String(leave.status || '').toLowerCase() === 'approved' && new Date(leave.start_date).getFullYear() === new Date().getFullYear());
        const defaults = {
            Annual: Number(staff.leave_balance ?? 20),
            Casual: 5,
            Maternity: 90,
            Paternity: 0,
            Compassionate: 5
            ,Examination: 5
        };

        const balances = { ...defaults };
        entitlements.forEach((row) => {
            const type = normalizeLeaveModalType(row.leave_type);
            if (!type) return;
            const taken = approved
                .filter((leave) => normalizeLeaveModalType(leave.leave_type) === type)
                .reduce((sum, leave) => sum + Number(staffLeaveDays(leave.start_date, leave.end_date) || 0), 0);
            balances[type] = Math.max(Number(row.total_days || 0) - taken, 0);
        });

        return { leaves, reliefUsers, balances };
    }

    async function openLeaveOverviewModal(event) {
        if (event?.preventDefault) event.preventDefault();
        const modal = ensureLeaveOverviewModal();
        const cards = modal.querySelector('#leaveOverviewCards');
        const rows = modal.querySelector('#leaveOverviewRows');
        if (cards) cards.innerHTML = '<div class="loading-message">Loading...</div>';
        if (rows) rows.innerHTML = '<tr><td colspan="7" class="loading-message">Loading...</td></tr>';
        openModalBox(modal);

        try {
            // async start -> modal spinner
            if (window.uiModalSpinner?.show) window.uiModalSpinner.show(modal, 'Loading leave requests...');
            const staff = await loadProfileStaffRecord();
            const { leaves, reliefUsers, balances } = await loadLeaveModalData(staff);
            modal.dataset.reliefUsers = JSON.stringify(reliefUsers || []);
            renderLeaveOverview(modal, staff, leaves, balances);
        } catch (err) {
            console.warn('Leave overview warning:', err);
            if (rows) rows.innerHTML = '<tr><td colspan="7" class="loading-message" style="color:#b42318;">Unable to load leave details.</td></tr>';
        } finally {
            // hide spinner after async completes/fails
            try { window.uiModalSpinner?.hide?.(modal); } catch {}
        }
    }

    function renderLeaveOverview(modal, staff, leaves, balances) {
        const cards = modal.querySelector('#leaveOverviewCards');
        const rows = modal.querySelector('#leaveOverviewRows');
        const cardData = [
            { type: 'Annual', emoji: '&#127958;', label: 'Annual Leave', value: balances.Annual ?? 20 },
            { type: 'Casual', emoji: '&#129658;', label: 'Casual Leave', value: balances.Casual ?? 5 },
            { type: 'Paternity', emoji: '&#128118;', label: 'Paternity Leave', value: balances.Paternity ?? 0 },
            { type: 'Maternity', emoji: '&#129328;', label: 'Maternity Leave', value: balances.Maternity ?? 90 },
            { type: 'Compassionate', emoji: '&#129309;', label: 'Compassionate Leave', value: balances.Compassionate ?? 5 }
            ,{ type: 'Examination', emoji: '&#128218;', label: 'Examination Leave', value: balances.Examination ?? 5 }
        ].filter(item => HRLeaveDates.eligible(staff, item.type));

        if (cards) {
            cards.innerHTML = cardData.map((item) => `
                <article class="leave-overview-card">
                    <strong><span class="leave-type-emoji" aria-hidden="true">${item.emoji}</span> ${escapeHtml(item.label)}</strong>
                    <div class="leave-overview-number">${escapeHtml(item.value)} <small>days left</small></div>
                    <button type="button" data-leave-apply="${escapeHtml(item.type)}">Apply</button>
                </article>
            `).join('');
            cards.querySelectorAll('[data-leave-apply]').forEach((button) => {
                button.addEventListener('click', async () => {
                    if (button.dataset.loading === 'true') return;
                    const originalText = button.textContent;
                    button.dataset.loading = 'true';
                    button.disabled = true;
                    button.innerHTML = '<span class="leave-apply-spinner" aria-hidden="true"></span><span>Opening</span>';
                    try {
                        await openLeaveApplyModal(button.dataset.leaveApply || 'Annual', modal);
                    } finally {
                        button.dataset.loading = 'false';
                        button.disabled = false;
                        button.textContent = originalText || 'Apply';
                    }
                });
            });
        }

        if (!rows) return;
        if (!leaves || !leaves.length) {
            rows.innerHTML = '<tr><td colspan="7" class="loading-message">No leave requests yet</td></tr>';
            return;
        }

        rows.innerHTML = leaves.map((leave) => `
            <tr>
                <td>${escapeHtml(staffDisplayName(staff, window.firebaseAuth?.currentUser))}</td>
                <td>${escapeHtml(staffLeaveDays(leave.start_date, leave.end_date) || '-')}</td>
                <td>${escapeHtml(staffDateLabel(leave.start_date))}</td>
                <td>${escapeHtml(staffDateLabel(leave.end_date))}</td>
                <td>${escapeHtml(leave.leave_type || 'Annual')}</td>
                <td>${escapeHtml(leave.reason || '')}</td>
                <td><button type="button" class="leave-overview-action">${escapeHtml(String(leave.status || 'Actions').replace(/_/g, ' '))}</button></td>
            </tr>
        `).join('');
    }

    async function openLeaveApplyModal(type = 'Annual', overviewModal = null) {
        const modal = ensureLeaveApplyModal();
        const form = modal.querySelector('#leaveApplyForm');
        const staff = await loadProfileStaffRecord();
        if (!HRLeaveDates.eligible(staff, type)) throw new Error('This leave type is not eligible for your gender.');
        const { reliefUsers, balances } = await loadLeaveModalData(staff);
        modal._leaveBalances = balances;
        modal._overviewModal = overviewModal || document.getElementById('leaveOverviewModal') || null;
        form?.reset();
        const typeEl = modal.querySelector('#leaveApplyType');
        const helpEl = modal.querySelector('#leaveApplyHelp');
        const daysEl = modal.querySelector('#leaveApplyDays');
        const endEl = modal.querySelector('#leaveApplyEnd');
        const resumeEl = modal.querySelector('#leaveApplyResume');
        const reliefIdEl = modal.querySelector('#leaveApplyReliefId');
        const fileNameEl = modal.querySelector('#leaveApplyFileName');
        if (typeEl) typeEl.value = type;
        if (helpEl) helpEl.textContent = `Fill the required fields below to apply for ${String(type || 'annual').toLowerCase()} leave.`;
        if (daysEl) {
            daysEl.value = '';
            daysEl.setCustomValidity('');
            daysEl.removeAttribute('aria-invalid');
        }
        modal.querySelector('#leaveApplyBalanceMessage').textContent = '';
        modal.querySelector('#leaveApplySubmit').disabled = false;
        if (endEl) endEl.value = '';
        if (resumeEl) resumeEl.value = '';
        if (fileNameEl) fileNameEl.textContent = '';
        modal.dataset.reliefUsers = JSON.stringify(reliefUsers || []);
        if (reliefIdEl) {
            const options = (reliefUsers || []).map((user) => {
                const label = user.name || user.email || user.id;
                return `<option value="${escapeHtml(user.id)}">${escapeHtml(label)}</option>`;
            }).join('');
            reliefIdEl.innerHTML = `<option value="">Select relieving officer...</option>${options || '<option value="" disabled>No other staff found</option>'}`;
            reliefIdEl.value = '';
        }
        openModalBox(modal);
    }

    function bindLeaveApplyForm(modal) {
        const form = modal.querySelector('#leaveApplyForm');
        if (!form || form.dataset.bound === 'true') return;
        form.dataset.bound = 'true';
        const startInput = modal.querySelector('#leaveApplyStart');
        const daysInput = modal.querySelector('#leaveApplyDays');
        const endInput = modal.querySelector('#leaveApplyEnd');
        const resumeInput = modal.querySelector('#leaveApplyResume');
        const updateLeaveDates = () => {
            const dates = HRLeaveDates.calculate(startInput?.value, daysInput?.value);
            if (endInput) endInput.value = dates?.end || '';
            if (resumeInput) resumeInput.value = dates?.resumption || '';
            const type = modal.querySelector('#leaveApplyType').value;
            const message = HRLeaveDates.balanceMessage(daysInput.value, modal._leaveBalances?.[type], type);
            modal.querySelector('#leaveApplyBalanceMessage').textContent = message;
            daysInput.setCustomValidity(message);
            daysInput.setAttribute('aria-invalid', String(Boolean(message)));
            modal.querySelector('#leaveApplySubmit').disabled = Boolean(message);
        };
        startInput?.addEventListener('change', updateLeaveDates);
        daysInput?.addEventListener('input', updateLeaveDates);

        const reliefIdInput = modal.querySelector('#leaveApplyReliefId');
        const fileInput = modal.querySelector('#leaveApplyFile');
        const fileName = modal.querySelector('#leaveApplyFileName');

        fileInput?.addEventListener('change', () => {
            if (fileName) fileName.textContent = fileInput.files?.[0]?.name || '';
        });

        form.addEventListener('submit', async (event) => {
            event.preventDefault();
            const submit = modal.querySelector('#leaveApplySubmit');

            if (submit && submit.dataset.uiBusy === 'true') return;

            try {
                // Start spinners only when async operation begins
                const asyncStart = () => {
                    if (submit) submit.dataset.uiBusy = 'true';
                    if (window.uiBusyButton?.start) {
                        window.uiBusyButton.start(submit, 'Submitting...');
                    } else if (submit) {
                        submit.disabled = true;
                        submit.textContent = 'Submitting...';
                    }

                    // leave async happens inside modal -> modal spinner
                    if (window.uiModalSpinner?.show) window.uiModalSpinner.show(modal, 'Submitting leave request...');
                };
                asyncStart();

                const client = await ensureSupabaseClient();
                const staff = await loadProfileStaffRecord();
                if (!client) throw new Error('Unable to connect to the server.');
                if (!staff.supervisor_id) throw new Error('No supervisor is assigned to your account. Please contact HR.');

                const leaveType = modal.querySelector('#leaveApplyType')?.value || 'Annual';
                if (!HRLeaveDates.eligible(staff, leaveType)) throw new Error('This leave type is not eligible for your gender.');
                const latestLeave = await loadLeaveModalData(staff);
                modal._leaveBalances = latestLeave.balances;
                updateLeaveDates();
                const balanceError = HRLeaveDates.balanceMessage(daysInput.value, latestLeave.balances[leaveType], leaveType);
                if (balanceError) throw new Error(balanceError);
                const startDate = modal.querySelector('#leaveApplyStart')?.value || '';
                const endDate = modal.querySelector('#leaveApplyEnd')?.value || '';
                const relievingOfficerId = modal.querySelector('#leaveApplyReliefId')?.value || '';
                const days = Number(modal.querySelector('#leaveApplyDays')?.value || 0);
                if (!startDate || !endDate || !Number.isFinite(days) || days <= 0) throw new Error('Please enter a valid start date and number of days.');
                if (!relievingOfficerId) throw new Error('Please select a relieving officer.');

                const reason = modal.querySelector('#leaveApplyReason').value.trim();
                if (!reason) throw new Error('Please enter your reason for leave.');
                const leaveData = {
                    staff_id: staff.id,
                    leave_type: leaveType,
                    start_date: startDate,
                    end_date: endDate,
                    resumption_date: resumeInput.value,
                    reason,
                    relieving_officer_id: relievingOfficerId,
                    supervisor_id: staff.supervisor_id,
                    status: 'pending_supervisor',
                    created_at: new Date().toISOString()
                };

                let { error } = await client.from('leave_requests').insert([leaveData]);
                if (error && (/leave_type/i.test(error.message || '') || error.code === '42703')) {
                    const { leave_type, ...legacyLeaveData } = leaveData;
                    ({ error } = await client.from('leave_requests').insert([legacyLeaveData]));
                }
                if (error) throw error;

                const sourceOverviewModal = modal._overviewModal || document.getElementById('leaveOverviewModal');
                closeModalBox(modal);
                if (sourceOverviewModal?.classList.contains('is-open')) {
                    const { leaves, balances } = await loadLeaveModalData(staff);
                    renderLeaveOverview(sourceOverviewModal, staff, leaves, balances);
                }
                if (window.staffToast) window.staffToast('Leave request sent for approval.', 'success');
            } catch (err) {
                console.error('Leave apply modal warning:', err);
                if (window.staffShowError) window.staffShowError(err.message || 'Unable to submit leave request.');
                else alert(err.message || 'Unable to submit leave request.');
            } finally {
                try {
                    if (window.uiModalSpinner?.hide) window.uiModalSpinner.hide(modal);
                    if (submit?.dataset?.uiBusy === 'true') {
                        if (window.uiBusyButton?.stop) window.uiBusyButton.stop(submit);
                        else {
                            submit.disabled = false;
                            submit.textContent = 'Submit';
                        }
                        submit.dataset.uiBusy = 'false';
                    }
                } catch {}
            }
        });
    }

    function bindLeaveOverviewTriggers() {
        document.querySelectorAll('[data-leave-overview-trigger]').forEach((el) => {
            if (el.dataset.leaveOverviewBound === 'true') return;
            el.dataset.leaveOverviewBound = 'true';
            el.addEventListener('click', openLeaveOverviewModal);
        });
    }

    // ============= PAYSLIP FUNCTIONS =============

    function payslipModalCurrency(value) {
        const num = Number(value || 0);
        return `NGN ${num.toLocaleString()}`;
    }

    function payslipModalMonthName(month) {
        const names = ['January','February','March','April','May','June','July','August','September','October','November','December'];
        return names[(Number(month) || 1) - 1] || '';
    }

    function ensurePayslipInterFont() {
        if (document.querySelector('link[data-payslip-inter-font]')) return;
        const link = document.createElement('link');
        link.rel = 'stylesheet';
        link.href = 'https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800;900&display=swap';
        link.dataset.payslipInterFont = 'true';
        document.head.appendChild(link);
    }

    function ensurePayslipDetailModal() {
        let modal = document.getElementById('payslipDetailModal');
        if (modal) return modal;

        modal = document.createElement('div');
        modal.id = 'payslipDetailModal';
        modal.className = 'modal';
        modal.innerHTML = `
            <div class="modal-content payslip-detail-shell">
                <div class="modal-header">
                    <h2 id="payslipDetailTitle">Payslip</h2>
                    <span class="close-modal" data-close="payslipDetailModal">&times;</span>
                </div>
                <div class="modal-body">
                    <div class="payslip-detail-actions">
                        <div class="muted" id="payslipDetailStatus">Official payslip</div>
                        <button type="button" class="btn btn-secondary" id="payslipDetailDownload">Download PDF</button>
                    </div>
                    <div class="payslip-detail-preview" id="payslipDetailPreview">
                        <div class="loading-message">Loading...</div>
                    </div>
                </div>
            </div>
        `;
        document.body.appendChild(modal);
        bindSimpleModalClose(modal);
        return modal;
    }

    function payslipDetailRows(rows, totalLabel, totalAmount) {
        const body = rows.length
            ? rows.map((item) => `
            <tr>
                <td style="padding:9px 10px; border-bottom:1px solid #e7eef8; font-size:10.5px; color:#1f2937; overflow-wrap:anywhere;"><strong>${escapeHtml(item.name || '-')}</strong>${item.calculation && item.calculation !== 'Fixed' ? `<br><span style="color:#64748b; font-size:9.5px; font-weight:500;">${escapeHtml(item.calculation)}</span>` : ''}</td>
                <td style="padding:9px 10px; border-bottom:1px solid #e7eef8; text-align:right; font-size:10.5px; color:#0f172a; font-weight:800; overflow-wrap:anywhere;">${payslipModalCurrency(item.amount || 0)}</td>
            </tr>
        `).join('')
            : '<tr><td colspan="2" style="padding:9px 10px; color:#64748b; font-size:10.5px;">No items</td></tr>';
        return `${body}
            <tr style="background:#f8fafc;">
                <td style="padding:9px 10px; font-size:10.5px; font-weight:900; color:#0f172a;">${escapeHtml(totalLabel)}</td>
                <td style="padding:9px 10px; text-align:right; font-size:10.5px; font-weight:900; color:#0f172a; overflow-wrap:anywhere;">${payslipModalCurrency(totalAmount)}</td>
            </tr>`;
    }

    function renderPayslipDetailHtml({ staff, slip, companyName, periodText }) {
        const items = Array.isArray(slip?.line_items) ? slip.line_items : [];
        const basic = Number(slip?.basic_salary ?? slip?.basic ?? staff?.salary ?? 0);
        const allowances = Number(slip?.allowances_total ?? 0);
        const deductions = Number(slip?.deductions_total ?? 0);
        const netPay = Number(slip?.net_pay ?? 0);
        const grossPay = basic + allowances;
        const earningItems = [{ name: 'Basic Salary', amount: basic, calculation: 'Fixed' }, ...items.filter((item) => item.type === 'allowance')];
        const deductionItems = items.filter((item) => item.type === 'deduction');
        const generatedAt = slip?.generated_at ? new Date(slip.generated_at).toLocaleString() : new Date().toLocaleString();
        const employeeId = staff?.employee_id || staff?.staff_number || 'N/A';

        return `
            <div class="payslip-detail-document" style="padding:26px 28px; font-family:'Inter', -apple-system, sans-serif; color:#0f172a; width:720px; max-width:720px; margin:0 auto; box-sizing:border-box; font-size:10.5px; line-height:1.4; background:#ffffff; border-top:10px solid #16a34a; overflow:hidden; -webkit-font-smoothing:antialiased; text-rendering:geometricPrecision;">
                <div style="display:flex; justify-content:space-between; align-items:flex-start; gap:20px;">
                    <div>
                        <div style="display:flex; align-items:center; gap:10px;">
                            <div style="width:52px; height:52px; border-radius:15px; background:linear-gradient(135deg,#16a34a,#338d18); color:#fff; display:grid; place-items:center; font-weight:900; font-size:18px;">HR</div>
                            <div>
                                <h2 style="margin:0; font-size:21px; color:#111827; font-weight:900;">${escapeHtml(companyName || 'Company')}</h2>
                                <p style="margin:4px 0 0 0; color:#64748b; font-size:12px;">Official Employee Payslip</p>
                            </div>
                        </div>
                    </div>
                    <div style="text-align:right;">
                        <p style="margin:0; font-size:12px; color:#64748b;">Pay period</p>
                        <p style="margin:4px 0 0 0; font-weight:800; font-size:15px;">${escapeHtml(periodText)}</p>
                        <p style="margin:4px 0 0 0; font-size:12px; color:#64748b;">Generated</p>
                        <p style="margin:2px 0 0 0; font-size:12px; color:#0f172a;">${escapeHtml(generatedAt)}</p>
                    </div>
                </div>

                <div style="margin-top:22px; display:grid; grid-template-columns:1.2fr .8fr; gap:14px; justify-content:center;">
                    <div style="padding:16px; background:#f8fbff; border:1px solid #dce7f5; border-radius:14px;">
                        <p style="margin:0; font-size:12px; color:#64748b;">Employee</p>
                        <p style="margin:4px 0 0 0; font-weight:900; font-size:15px;">${escapeHtml(staff?.name || 'Staff')}</p>
                        <p style="margin:2px 0 0 0; color:#475569; font-size:13px;">${escapeHtml(staff?.email || '')}</p>
                    </div>
                    <div style="padding:16px; background:#fffdf5; border:1px solid #f4df9e; border-radius:14px;">
                        <p style="margin:0; font-size:12px; color:#64748b;">Role / Employee ID</p>
                        <p style="margin:4px 0 0 0; font-weight:900; font-size:15px;">${escapeHtml(staff?.role || 'Employee')}</p>
                        <p style="margin:2px 0 0 0; color:#475569; font-size:13px;">${escapeHtml(employeeId)}</p>
                        <p style="margin:2px 0 0 0; color:#475569; font-size:13px;">Acct: ${escapeHtml(staff?.account_number || 'N/A')}</p>
                    </div>
                </div>

                <div style="margin-top:16px; display:grid; grid-template-columns:repeat(4, minmax(0, 1fr)); gap:8px; justify-content:center;">
                    <div style="min-width:0; padding:11px; border:1px solid #e2e8f0; border-radius:12px;"><p style="margin:0; font-size:10px; color:#64748b;">Basic</p><p style="margin:6px 0 0 0; font-weight:900; overflow-wrap:anywhere;">${payslipModalCurrency(basic)}</p></div>
                    <div style="min-width:0; padding:11px; border:1px solid #e2e8f0; border-radius:12px;"><p style="margin:0; font-size:10px; color:#64748b;">Allowances</p><p style="margin:6px 0 0 0; font-weight:900; overflow-wrap:anywhere;">${payslipModalCurrency(allowances)}</p></div>
                    <div style="min-width:0; padding:11px; border:1px solid #e2e8f0; border-radius:12px;"><p style="margin:0; font-size:10px; color:#64748b;">Deductions</p><p style="margin:6px 0 0 0; font-weight:900; overflow-wrap:anywhere;">${payslipModalCurrency(deductions)}</p></div>
                    <div style="min-width:0; padding:11px; border-radius:12px; background:#16a34a; color:white;"><p style="margin:0; font-size:10px; opacity:0.9;">Net Pay</p><p style="margin:6px 0 0 0; font-weight:900; overflow-wrap:anywhere;">${payslipModalCurrency(netPay)}</p></div>
                </div>

                <div style="margin-top:18px; display:grid; grid-template-columns:1fr 1fr; justify-content:center; gap:14px;">
                    <div style="border:1px solid #e8eef7; border-radius:8px; overflow:hidden; background:#ffffff;">
                        <div style="padding:8px 10px; background:#f8fafc; border-bottom:1px solid #e8eef7;"><strong style="font-size:13px;">Earnings</strong></div>
                        <table style="width:100%; border-collapse:collapse; font-size:10.5px; table-layout:fixed;"><colgroup><col style="width:62%;"><col style="width:38%;"></colgroup><thead><tr><th style="text-align:left; padding:8px 10px; color:#64748b;">Item</th><th style="text-align:right; padding:8px 10px; color:#64748b;">Amount</th></tr></thead><tbody>${payslipDetailRows(earningItems, 'Gross Pay', grossPay)}</tbody></table>
                    </div>
                    <div style="border:1px solid #e8eef7; border-radius:8px; overflow:hidden; background:#ffffff;">
                        <div style="padding:8px 10px; background:#f8fafc; border-bottom:1px solid #e8eef7;"><strong style="font-size:13px;">Deductions</strong></div>
                        <table style="width:100%; border-collapse:collapse; font-size:10.5px; table-layout:fixed;"><colgroup><col style="width:62%;"><col style="width:38%;"></colgroup><thead><tr><th style="text-align:left; padding:8px 10px; color:#64748b;">Item</th><th style="text-align:right; padding:8px 10px; color:#64748b;">Amount</th></tr></thead><tbody>${payslipDetailRows(deductionItems, 'Total Deductions', deductions)}</tbody></table>
                    </div>
                </div>

                <p style="margin-top:14px; font-size:11.5px; color:#64748b;">This is a system-generated payslip.</p>
            </div>
        `;
    }

    function ensureHtml2PdfScript() {
        if (typeof window.html2pdf === 'function') return Promise.resolve();
        return new Promise((resolve, reject) => {
            const existing = document.querySelector('script[data-html2pdf-loader]');
            if (existing) {
                existing.addEventListener('load', resolve, { once: true });
                existing.addEventListener('error', reject, { once: true });
                return;
            }
            const script = document.createElement('script');
            script.src = 'https://cdn.jsdelivr.net/npm/html2pdf.js@0.10.1/dist/html2pdf.bundle.min.js';
            script.dataset.html2pdfLoader = 'true';
            script.onload = resolve;
            script.onerror = reject;
            document.head.appendChild(script);
        });
    }

    function loadPayslipPdfScriptOnce(src, key) {
        const existing = document.querySelector(`script[data-payslip-pdf-loader="${key}"]`);
        if (existing) {
            if (existing.dataset.loaded === 'true') return Promise.resolve();
            if (existing.dataset.failed === 'true') {
                existing.remove();
            } else {
                return new Promise((resolve, reject) => {
                    existing.addEventListener('load', resolve, { once: true });
                    existing.addEventListener('error', reject, { once: true });
                });
            }
        }

        return new Promise((resolve, reject) => {
            const script = document.createElement('script');
            script.src = src;
            script.dataset.payslipPdfLoader = key;
            const timer = setTimeout(() => { script.dataset.failed = 'true'; script.remove(); reject(new Error(`Loading ${src} took too long. Please retry.`)); }, 20000);
            script.onload = () => {
                clearTimeout(timer);
                script.dataset.loaded = 'true';
                resolve();
            };
            script.onerror = () => {
                script.dataset.failed = 'true';
                reject(new Error(`Failed to load ${key}`));
            };
            document.head.appendChild(script);
        });
    }

    function getPayslipJsPdfConstructor() {
        return window.jspdf?.jsPDF || window.jsPDF || null;
    }

    async function ensurePayslipPdfLibraries() {
        const loads = [];
        if (typeof window.html2canvas !== 'function') {
            loads.push(loadPayslipPdfScriptOnce('https://cdn.jsdelivr.net/npm/html2canvas@1.4.1/dist/html2canvas.min.js', 'html2canvas'));
        }
        if (!getPayslipJsPdfConstructor()) {
            loads.push(loadPayslipPdfScriptOnce('https://cdn.jsdelivr.net/npm/jspdf@2.5.1/dist/jspdf.umd.min.js', 'jspdf'));
        }

        if (loads.length) await Promise.all(loads);
        if (typeof window.html2canvas !== 'function' || !getPayslipJsPdfConstructor()) {
            throw new Error('PDF rendering libraries are not ready.');
        }
    }

    async function buildPayslipA4PdfFromElement(element) {
        if (typeof window.html2canvas !== 'function' || !getPayslipJsPdfConstructor()) {
            throw new Error('PDF rendering libraries are not ready.');
        }

        const canvas = await window.html2canvas(element, {
            scale: 2,
            useCORS: true,
            backgroundColor: '#ffffff',
            scrollX: 0,
            scrollY: 0,
            logging: false,
            windowWidth: Math.max(element.scrollWidth || 720, 720),
            windowHeight: Math.max(element.scrollHeight || 1018, 1018)
        });

        const JsPDF = getPayslipJsPdfConstructor();
        const pdf = new JsPDF({ unit: 'mm', format: 'a4', orientation: 'portrait' });
        const pageWidth = 210;
        const pageHeight = 297;
        const margin = 8;
        const printableWidth = pageWidth - (margin * 2);
        const printableHeight = pageHeight - (margin * 2);
        const sliceHeight = Math.floor(canvas.width * (printableHeight / printableWidth));
        const pageCanvas = document.createElement('canvas');
        const pageContext = pageCanvas.getContext('2d');
        pageCanvas.width = canvas.width;

        let sourceY = 0;
        let pageIndex = 0;
        while (sourceY < canvas.height) {
            const currentSliceHeight = Math.min(sliceHeight, canvas.height - sourceY);
            pageCanvas.height = currentSliceHeight;
            pageContext.clearRect(0, 0, pageCanvas.width, pageCanvas.height);
            pageContext.drawImage(canvas, 0, sourceY, canvas.width, currentSliceHeight, 0, 0, canvas.width, currentSliceHeight);

            if (pageIndex > 0) pdf.addPage();
            const imageHeight = currentSliceHeight * printableWidth / canvas.width;
            pdf.addImage(pageCanvas.toDataURL('image/jpeg', 0.98), 'JPEG', margin, margin, printableWidth, imageHeight);

            sourceY += currentSliceHeight;
            pageIndex += 1;
        }

        return pdf;
    }

    async function downloadPayslipDetailPdf(periodText) {
        const documentEl = document.querySelector('#payslipDetailPreview .payslip-detail-document');
        if (!documentEl) return;

        const downloadBtn = document.getElementById('payslipDetailDownload');
        if (downloadBtn?.dataset?.uiBusy === 'true') return;

        const originalText = downloadBtn?.textContent || 'Download PDF';
        const modal = document.getElementById('payslipDetailModal');

        try {
            // Start spinners only when async operation begins
            if (downloadBtn) downloadBtn.dataset.uiBusy = 'true';
            if (window.uiBusyButton?.start) {
                window.uiBusyButton.start(downloadBtn, 'Preparing PDF...');
            } else if (downloadBtn) {
                downloadBtn.disabled = true;
                downloadBtn.textContent = 'Preparing PDF...';
            }

            if (modal && window.uiModalSpinner?.show) window.uiModalSpinner.show(modal, 'Preparing PDF...');

            await ensurePayslipPdfLibraries();

            const clone = documentEl.cloneNode(true);
            clone.style.width = '720px';
            clone.style.maxWidth = '720px';
            clone.style.zoom = '1';
            clone.style.margin = '12px auto';

            const host = document.createElement('div');
            host.style.position = 'fixed';
            host.style.inset = '0';
            host.style.zIndex = '10000';
            host.style.background = '#ffffff';
            host.style.overflow = 'auto';
            host.style.pointerEvents = 'none';
            host.style.padding = '8px';
            host.appendChild(clone);
            document.body.appendChild(host);

            try {
                await new Promise(requestAnimationFrame);
                await new Promise(requestAnimationFrame);
                const pdf = await buildPayslipA4PdfFromElement(clone);
                pdf.save(`Payslip-${periodText.replace(/\s+/g, '-')}.pdf`);
            } finally {
                host.remove();
            }
        } catch (err) {
            console.error('Payslip PDF download warning:', err);
            if (window.staffShowError) window.staffShowError('Failed to generate PDF. Please try again.');
            else alert('Failed to generate PDF. Please try again.');
        } finally {
            try {
                if (modal && window.uiModalSpinner?.hide) window.uiModalSpinner.hide(modal);
                if (downloadBtn) {
                    if (window.uiBusyButton?.stop) window.uiBusyButton.stop(downloadBtn);
                    else {
                        downloadBtn.disabled = false;
                        downloadBtn.textContent = originalText;
                    }
                    downloadBtn.dataset.uiBusy = 'false';
                }
            } catch {}
        }
    }


    async function openPayslipDetailModal(staff, slip, year) {
        ensurePayslipInterFont();
        const modal = ensurePayslipDetailModal();
        const month = Number(slip?.month || 1);
        const periodText = `${payslipModalMonthName(month)} ${year}`;
        const title = modal.querySelector('#payslipDetailTitle');
        const status = modal.querySelector('#payslipDetailStatus');
        const preview = modal.querySelector('#payslipDetailPreview');
        const downloadBtn = modal.querySelector('#payslipDetailDownload');

        if (title) title.textContent = `Payslip - ${periodText}`;
        if (status) status.textContent = 'Official payslip (generated by HR)';
        if (preview) preview.innerHTML = '<div class="loading-message">Loading...</div>';
        openModalBox(modal);

        const companyName = typeof staffLoadOrganizationName === 'function'
            ? await staffLoadOrganizationName(staff?.organization_id)
            : await loadOrganizationNameById(staff?.organization_id);
        if (preview) {
            preview.innerHTML = renderPayslipDetailHtml({ staff, slip, companyName, periodText });
        }
        if (downloadBtn) {
            downloadBtn.onclick = () => downloadPayslipDetailPdf(periodText);
        }
    }

    function ensurePayslipOverviewModal() {
        let modal = document.getElementById('payslipOverviewModal');
        if (modal) return modal;

        modal = document.createElement('div');
        modal.id = 'payslipOverviewModal';
        modal.className = 'modal';
        modal.innerHTML = `
            <div class="modal-content payslip-overview-shell">
                <div class="modal-header">
                    <h2>Payslip Overview</h2>
                    <span class="close-modal" data-close="payslipOverviewModal">&times;</span>
                </div>
                <div class="modal-body">
                    <section class="payslip-overview-panel">
                        <div class="payslip-overview-toolbar">
                            <div>
                                <h3>My Payslip</h3>
                                <p id="payslipOverviewNotice">Loading payslip details...</p>
                            </div>
                            <div class="payslip-overview-year">
                                <label>
                                    <span>Year</span>
                                    <input type="number" id="payslipOverviewYear" class="form-control" min="2000" max="2100">
                                </label>
                                <label>
                                    <span>Month</span>
                                    <select id="payslipOverviewMonth" class="form-control">
                                        <option value="">All generated months</option>
                                    </select>
                                </label>
                                <button type="button" class="btn btn-secondary" id="payslipOverviewRefresh">Apply</button>
                            </div>
                        </div>

                        <div class="payslip-overview-stats">
                            <div class="payslip-overview-stat">
                                <span>Basic Salary</span>
                                <strong id="payslipOverviewBasic">-</strong>
                            </div>
                            <div class="payslip-overview-stat">
                                <span>Allowances</span>
                                <strong id="payslipOverviewAllowances">-</strong>
                            </div>
                            <div class="payslip-overview-stat">
                                <span>Deductions</span>
                                <strong id="payslipOverviewDeductions">-</strong>
                            </div>
                            <div class="payslip-overview-stat">
                                <span>Net Pay</span>
                                <strong id="payslipOverviewNet">-</strong>
                            </div>
                        </div>

                        <div class="payslip-overview-table-wrap">
                            <table class="payslip-overview-table">
                                <thead>
                                    <tr>
                                        <th>Month</th>
                                        <th>Basic</th>
                                        <th>Allowances</th>
                                        <th>Deductions</th>
                                        <th>Net Pay</th>
                                        <th>Status</th>
                                        <th>Actions</th>
                                    </tr>
                                </thead>
                                <tbody id="payslipOverviewRows">
                                    <tr><td colspan="7" class="loading-message">Loading...</td></tr>
                                </tbody>
                            </table>
                        </div>
                    </section>
                </div>
            </div>
        `;
        document.body.appendChild(modal);
        bindSimpleModalClose(modal);
        modal.querySelector('#payslipOverviewRefresh')?.addEventListener('click', () => openPayslipOverviewModal());
        return modal;
    }

    async function loadPayslipOverviewData(staff, year) {
        const client = await ensureSupabaseClient();
        if (!client || !staff?.id) return [];

        const { data, error } = await client
            .from('payslips')
            .select('*')
            .eq('staff_id', staff.id)
            .eq('year', year)
            .order('month', { ascending: true });

        if (error) throw error;
        return data || [];
    }

    function updatePayslipMonthOptions(modal, slips, selectedMonth = '') {
        const monthInput = modal.querySelector('#payslipOverviewMonth');
        if (!monthInput) return '';

        const months = Array.from(new Set((slips || [])
            .map((slip) => Number(slip.month))
            .filter((month) => Number.isFinite(month) && month >= 1 && month <= 12)))
            .sort((a, b) => a - b);

        const selected = months.includes(Number(selectedMonth)) ? String(Number(selectedMonth)) : '';
        monthInput.innerHTML = [
            '<option value="">All generated months</option>',
            ...months.map((month) => `<option value="${month}">${escapeHtml(payslipModalMonthName(month))}</option>`)
        ].join('');
        monthInput.disabled = months.length === 0;
        monthInput.value = selected;
        return selected;
    }

    function renderPayslipOverview(modal, staff, slips, year, selectedMonth = '') {
        const rows = modal.querySelector('#payslipOverviewRows');
        const notice = modal.querySelector('#payslipOverviewNotice');
        const sorted = Array.isArray(slips)
            ? [...slips].sort((a, b) => Number(a.month) - Number(b.month))
            : [];
        const monthValue = Number(selectedMonth || 0);
        const visibleSlips = monthValue
            ? sorted.filter((slip) => Number(slip.month) === monthValue)
            : sorted;
        const latest = visibleSlips[visibleSlips.length - 1] || null;

        const basic = Number(latest?.basic_salary ?? latest?.basic ?? staff?.salary ?? 0);
        const allowances = Number(latest?.allowances_total ?? 0);
        const deductions = Number(latest?.deductions_total ?? 0);
        const netPay = Number(latest?.net_pay ?? 0);

        modal.querySelector('#payslipOverviewBasic').textContent = payslipModalCurrency(basic);
        modal.querySelector('#payslipOverviewAllowances').textContent = payslipModalCurrency(allowances);
        modal.querySelector('#payslipOverviewDeductions').textContent = payslipModalCurrency(deductions);
        modal.querySelector('#payslipOverviewNet').textContent = payslipModalCurrency(netPay);

        if (notice) {
            if (latest) {
                notice.textContent = monthValue
                    ? `Official payslip for ${payslipModalMonthName(monthValue)} ${year}.`
                    : `Latest official payslip: ${payslipModalMonthName(latest.month)} ${year}`;
            } else {
                notice.textContent = monthValue
                    ? `No official payslip found for ${payslipModalMonthName(monthValue)} ${year}.`
                    : `No official payslips found for ${year}.`;
            }
        }

        if (!rows) return;
        if (!visibleSlips.length) {
            rows.innerHTML = `<tr><td colspan="7" class="loading-message">${monthValue ? `No payslip generated for ${payslipModalMonthName(monthValue)} ${year} yet.` : `No payslips generated for ${year} yet.`}</td></tr>`;
            return;
        }

        rows.innerHTML = visibleSlips.map((slip, index) => `
            <tr>
                <td><strong>${escapeHtml(payslipModalMonthName(slip.month))}</strong></td>
                <td>${payslipModalCurrency(slip.basic_salary ?? slip.basic ?? staff?.salary ?? 0)}</td>
                <td>${payslipModalCurrency(slip.allowances_total ?? 0)}</td>
                <td>${payslipModalCurrency(slip.deductions_total ?? 0)}</td>
                <td><strong>${payslipModalCurrency(slip.net_pay ?? 0)}</strong></td>
                <td><span class="status approved">Official</span></td>
                <td>
                    <button type="button" class="payslip-overview-action" data-payslip-index="${index}">View</button>
                </td>
            </tr>
        `).join('');

        rows.querySelectorAll('[data-payslip-index]').forEach((button) => {
            button.addEventListener('click', () => {
                const index = Number(button.getAttribute('data-payslip-index'));
                const slip = visibleSlips[index];
                if (slip) openPayslipDetailModal(staff, slip, year);
            });
        });
    }

    async function openPayslipOverviewModal(event) {
        if (event?.preventDefault) event.preventDefault();
        const modal = ensurePayslipOverviewModal();
        const yearInput = modal.querySelector('#payslipOverviewYear');
        const monthInput = modal.querySelector('#payslipOverviewMonth');
        const year = parseInt(yearInput?.value, 10) || new Date().getFullYear();
        const selectedMonth = monthInput?.value || '';
        if (yearInput) yearInput.value = String(year);

        const rows = modal.querySelector('#payslipOverviewRows');
        const notice = modal.querySelector('#payslipOverviewNotice');
        if (rows) rows.innerHTML = '<tr><td colspan="7" class="loading-message">Loading...</td></tr>';
        if (notice) notice.textContent = 'Loading payslip details...';
        openModalBox(modal);

        try {
            // async start -> modal spinner
            if (window.uiModalSpinner?.show) window.uiModalSpinner.show(modal, 'Loading payslip details...');
            const staff = await loadProfileStaffRecord();
            const slips = await loadPayslipOverviewData(staff, year);
            const validMonth = updatePayslipMonthOptions(modal, slips, selectedMonth);
            renderPayslipOverview(modal, staff, slips, year, validMonth);
            localStorage.setItem('staff_payslip_last_seen_at', new Date().toISOString());
            loadStaffPortalBadges();
        } catch (err) {
            console.error('Payslip overview warning:', err);
            if (notice) notice.textContent = 'Unable to load payslip details.';
            if (rows) rows.innerHTML = '<tr><td colspan="7" class="loading-message" style="color:#b42318;">Unable to load payslip details.</td></tr>';
        } finally {
            // hide spinner after async completes/fails
            try { window.uiModalSpinner?.hide?.(modal); } catch {}
        }
    }

    window.openStaffPayslipOverviewModal = openPayslipOverviewModal;

    function bindPayslipTriggers() {
        document.querySelectorAll('a[href="staff-payslips.html"]').forEach((el) => {
            if (el.dataset.payslipBound === 'true') return;
            el.dataset.payslipBound = 'true';
            el.addEventListener('click', openPayslipOverviewModal);
        });
    }

    // ============= PERFORMANCE FUNCTIONS =============

    function performancePeriodLabel(appraisal) {
        const dateValue = appraisal?.created_at || appraisal?.submitted_at || appraisal?.updated_at;
        const d = dateValue ? new Date(dateValue) : new Date();
        if (Number.isNaN(d.getTime())) return 'Current Period';
        const quarter = Math.ceil((d.getMonth() + 1) / 3);
        return `Q${quarter} ${d.getFullYear()}`;
    }

    function performanceStatusBadge(status) {
        const normalized = String(status || 'pending').toLowerCase();
        const stageLabels = {
            draft: 'Self Assessment',
            pending: 'Self Assessment',
            submitted: 'With Supervisor',
            returned: 'Returned to You',
            pending_staff_final: 'Final Comments',
            supervisor_completed: 'With HR',
            completed: 'Completed'
        };
        const label = stageLabels[normalized] || normalized.replace(/_/g, ' ') || 'pending';
        const badgeClass = normalized === 'completed' ? 'approved' : 'pending';
        return `<span class="status ${badgeClass}">${escapeHtml(label)}</span>`;
    }

    function performanceIsPending(status) {
        return ['draft', 'pending', 'submitted', 'returned', 'pending_staff_final'].includes(String(status || '').toLowerCase());
    }

    function performanceIsCompleted(status) {
        return ['supervisor_completed', 'completed', 'approved'].includes(String(status || '').toLowerCase());
    }

    function performanceScoreText(value) {
        const numeric = Number(value);
        if (!Number.isFinite(numeric) || numeric <= 0) return 'N/A';
        return `${Number((numeric * 20).toFixed(1))}/100`;
    }

    function performanceAverage(rows) {
        const items = (Array.isArray(rows) ? rows : []).map(row => ({
            score: Number(row.rating_score ?? row.rating) || performanceRatingScore(row.rating_label || row.rating),
            weight: Number(row.weight)
        })).filter(item => Number.isFinite(item.score) && item.score > 0);
        if (!items.length) return null;
        // Older appraisals without weights retain their original equal-weight average.
        const hasWeights = items.every(item => Number.isFinite(item.weight) && item.weight > 0);
        const totalWeight = hasWeights ? items.reduce((sum, item) => sum + item.weight, 0) : items.length;
        return items.reduce((sum, item) => sum + item.score * (hasWeights ? item.weight : 1), 0) / totalWeight;
    }

    function performanceCanSelfAssess(appraisal) {
        const status = String(appraisal?.status || 'draft').trim().toLowerCase();
        if (status === 'returned') return true;
        const hasSelf = [appraisal?.self_rating, appraisal?.kpi_self_rating].some(rows => Array.isArray(rows) && rows.length > 0);
        return (status === 'draft' || status === 'pending') && !hasSelf && !appraisal?.submitted_at;
    }

    function performanceRatingScore(label) {
        const normalized = String(label || '').trim().toLowerCase();
        const levels = { poor: 1, fair: 2, average: 3, good: 4, 'very good': 4, outstanding: 5 };
        return levels[normalized] || NaN;
    }

    function performanceRatingOptions(weight) {
        return ['Outstanding', 'Good', 'Average', 'Fair', 'Poor']
            .map((label) => `<option value="${label}">${label} - ${performanceRatingScore(label).toFixed(1)}</option>`)
            .join('');
    }

    function performanceDisplayLabel(value) {
        const text = String(value || '').trim();
        if (!text || text !== text.toUpperCase()) return text;
        return text.toLowerCase()
            .replace(/^([a-z])/, (letter) => letter.toUpperCase())
            .replace(/\b(sla|kpi|hr|it)\b/gi, (acronym) => acronym.toUpperCase());
    }

    function performanceKpiParameters(appraisal) {
        const rows = Array.isArray(appraisal?.performanceSummary?.kpis) ? appraisal.performanceSummary.kpis : [];
        if (!rows.length) return '';
        return `
            <section class="performance-form-section performance-kpi-section">
                <div class="performance-form-section-head">
                    <span class="performance-section-number">02</span>
                    <div><small>What you delivered</small><h3>KPI results</h3><p>Review your targets and results, then choose a rating for each KPI.</p></div>
                </div>
                ${rows.length ? `<div class="performance-kpi-grid">${rows.map(row => {
                    const unit = row.target_unit || '—';
                    const actual = row.current_value === null || row.current_value === undefined || row.current_value === '' ? 'Not updated' : row.current_value;
                    const target = row.target_value ?? row.default_target ?? '—';
                    const achievement = window.HRHubKpi?.calculateAchievement?.(row) ?? 0;
                    const status = String(row.status || 'not started').replace(/_/g, ' ');
                    return `<article class="performance-kpi-card">
                        <div class="performance-kpi-card-head"><strong>${escapeHtml(row.parameter_name || row.kpi_name || row.name || 'Untitled KPI')}</strong><span>${escapeHtml(achievement)}%</span></div>
                        <div class="performance-kpi-progress"><i style="width:${Math.max(0, Math.min(100, Number(achievement) || 0))}%"></i></div>
                        <dl><div><dt>Target</dt><dd>${escapeHtml(target)}</dd></div><div><dt>Unit / Basis</dt><dd>${escapeHtml(unit)}</dd></div><div><dt>Actual</dt><dd>${escapeHtml(actual)}</dd></div><div><dt>Status</dt><dd class="performance-kpi-status">${escapeHtml(status)}</dd></div></dl>
                        <div class="performance-kpi-rating-row"><label>Your rating</label><select class="form-control performance-kpi-rating-input" data-kpi-id="${escapeHtml(row.id || '')}" data-parameter="${escapeHtml(row.parameter_name || row.kpi_name || row.name || 'KPI')}" data-weight="${escapeHtml(Number(row.weight || 0))}" required><option value="">Choose rating</option>${performanceRatingOptions(Number(row.weight || 0))}</select></div>
                        <label class="performance-comment-field">Example or comment <span>Optional</span><textarea class="form-control performance-kpi-comment-input" data-kpi-id="${escapeHtml(row.id || '')}" rows="5" style="height:120px !important; min-height:120px !important;" placeholder="Add context about this result, if useful."></textarea></label>
                    </article>`;
                }).join('')}</div>` : '<div class="performance-kpi-empty">No KPI parameters are assigned for this appraisal period.</div>'}
            </section>`;
    }

    function performanceDefaultMetrics(roleName = '') {
        const individual = [
            { name: 'Goal Achievement', weight: 25, category: 'Goals' },
            { name: 'KPI / Target Delivery', weight: 20, category: 'Goals' },
            { name: 'Work Quality', weight: 15, category: 'Goals' },
            { name: 'Productivity', weight: 10, category: 'Goals' },
            { name: 'Communication', weight: 10, category: 'Competency' },
            { name: 'Collaboration', weight: 10, category: 'Competency' },
            { name: 'Initiative & Innovation', weight: 5, category: 'Competency' },
            { name: 'Reliability & Compliance', weight: 5, category: 'Competency' }
        ];
        const manager = [
            { name: 'Goal Achievement', weight: 20, category: 'Goals' },
            { name: 'KPI / Target Delivery', weight: 15, category: 'Goals' },
            { name: 'Work Quality', weight: 10, category: 'Goals' },
            { name: 'Productivity', weight: 10, category: 'Goals' },
            { name: 'Leadership', weight: 15, category: 'Leadership' },
            { name: 'People Management', weight: 15, category: 'Leadership' },
            { name: 'Communication', weight: 5, category: 'Competency' },
            { name: 'Collaboration', weight: 5, category: 'Competency' },
            { name: 'Initiative & Innovation', weight: 3, category: 'Competency' },
            { name: 'Reliability & Compliance', weight: 2, category: 'Competency' }
        ];
        return /(manager|lead|supervisor|head)/i.test(String(roleName || '')) ? manager : individual;
    }

    async function performanceRoleInfo(staff, appraisal) {
        if (appraisal?.role_snapshot) {
            const role = appraisal.role_snapshot;
            return { roleName: role.name || appraisal.role_name || staff?.role,
                metrics: (Array.isArray(role.parameters) ? role.parameters : []).map(item => typeof item === 'string'
                    ? { name:item, weight:0, category:'General Performance' }
                    : { name:item.name || item.parameter || '', weight:Number(item.weight)||0, category:item.perspective_name || 'General Performance', perspective_description:item.perspective_description || '' }),
                sections: Array.isArray(role.appraisal_sections) ? role.appraisal_sections : [] };
        }
        if (!staff?.role_id) {
            const roleName = appraisal?.role_name || staff?.role || null;
            return { roleName, metrics: [], sections: [] };
        }

        try {
            const client = await ensureSupabaseClient();
            const { data: role, error } = await client
                .from('roles')
                .select('id, name, parameters, appraisal_sections')
                .eq('id', staff.role_id)
                .maybeSingle();
            if (error) throw error;
            const roleName = role?.name || appraisal?.role_name || staff?.role || null;
            const configured = Array.isArray(role?.parameters) ? role.parameters : [];
            const metrics = configured.map(item => typeof item === 'string'
                ? { name: item, weight: 0, category: 'General Performance' }
                : { name: item?.name || item?.parameter || '', weight: Number(item?.weight || 0), category: item?.perspective_name || item?.section_name || 'General Performance', perspective_description: item?.perspective_description || '' })
                .filter(item => item.name);
            return { roleName, metrics, sections: Array.isArray(role?.appraisal_sections) ? role.appraisal_sections : [] };
        } catch (err) {
            console.warn('Performance role warning:', err);
            const roleName = appraisal?.role_name || staff?.role || null;
            return { roleName, metrics: [], sections: [] };
        }
    }

    function performanceSelfAssessmentForm(appraisal, roleName, metrics, staff, configuredSections = []) {
        let sections = configuredSections.reduce((groups, item) => {
            const name = String(item?.name || '').trim();
            if (name && !groups.some(group => group.name.toLowerCase() === name.toLowerCase())) {
                groups.push({ name, description: item?.description || '', metrics: [] });
            }
            return groups;
        }, []);
        (metrics || []).forEach(metric => {
            const name = metric.category || 'General Performance';
            let section = sections.find(item => item.name.toLowerCase() === name.toLowerCase());
            if (!section) { section = { name, description: metric.perspective_description || '', metrics: [] }; sections.push(section); }
            section.metrics.push(metric);
        });
        sections = sections.filter(section => section.metrics.length > 0);
        const initialSectionIndex = 0;
        const displayDate = (value) => {
            if (!value) return '—';
            const date = new Date(value);
            return Number.isNaN(date.getTime()) ? '—' : date.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
        };
        const description = appraisal?.cycle_name || appraisal?.appraisal_period || appraisal?.description || `${performancePeriodLabel(appraisal)} Appraisal`;
        const startDate = appraisal?.period_start || appraisal?.cycle_start || appraisal?.start_date || appraisal?.created_at;
        const endDate = appraisal?.period_end || appraisal?.cycle_end || appraisal?.end_date || appraisal?.due_date || (() => {
            // Legacy quarterly cycles saved only their start date as created_at.
            const start = new Date(startDate);
            return Number.isNaN(start.getTime()) ? null : new Date(start.getFullYear(), Math.floor(start.getMonth() / 3) * 3 + 3, 0);
        })();
        const staffName = staff?.name || [staff?.other_names, staff?.surname].filter(Boolean).join(' ') || staff?.email || 'Staff member';
        const employmentDate = staff?.employment_date || staff?.date_of_employment || staff?.hire_date || staff?.date_joined;
        return `
            <form id="performanceSelfForm" class="performance-self-form" style="box-sizing:border-box;width:100%;min-width:0;padding:16px 20px 24px !important;">
                <section class="dashboard-self-reference"><h3 style="font-size:12px !important;line-height:1.25 !important;">Appraisal Details</h3><dl>
                    <div><dt style="font-size:10px !important;">Description</dt><dd style="font-size:12px !important;line-height:1.35 !important;">${escapeHtml(description)}</dd></div>
                    <div><dt style="font-size:10px !important;">Start Date Under Review</dt><dd style="font-size:12px !important;line-height:1.35 !important;">${escapeHtml(displayDate(startDate))}</dd></div>
                    <div><dt style="font-size:10px !important;">End Date Under Review</dt><dd style="font-size:12px !important;line-height:1.35 !important;">${escapeHtml(displayDate(endDate))}</dd></div>
                </dl></section>
                <section class="dashboard-self-reference"><h3 style="font-size:12px !important;line-height:1.25 !important;">Staff Information</h3><div class="dashboard-staff-reference">
                    <dl><div><dt style="font-size:10px !important;">Staff Name</dt><dd style="font-size:12px !important;line-height:1.35 !important;">${escapeHtml(staffName)}</dd></div><div><dt style="font-size:10px !important;">Job Title</dt><dd style="font-size:12px !important;line-height:1.35 !important;">${escapeHtml(roleName || 'N/A')}</dd></div></dl>
                    <dl><div><dt style="font-size:10px !important;">Employment Date</dt><dd style="font-size:12px !important;line-height:1.35 !important;">${escapeHtml(displayDate(employmentDate))}</dd></div></dl>
                </div></section>
                <section class="performance-form-section performance-appraisal-section">
                <div class="dashboard-evaluation-title"><h3>Perspective Evaluation</h3></div>
                <div class="dashboard-perspective-layout"><nav class="dashboard-perspective-nav" aria-label="Appraisal perspectives">
                    ${sections.map((section, index) => `<button type="button" class="dashboard-perspective-tab${index === initialSectionIndex ? ' active' : ''}" data-dashboard-perspective-tab="${index}"><span style="font-size:14px !important; font-weight:600 !important;">${escapeHtml(section.name)}</span></button>`).join('')}
                </nav><div class="dashboard-perspective-panes">
                ${sections.map((section, index) => `<div class="performance-perspective dashboard-perspective-pane${index === initialSectionIndex ? ' active' : ''}" data-dashboard-perspective-pane="${index}"><div class="performance-perspective-head"><div><h4 style="font-size:16px !important; font-weight:700 !important;">${escapeHtml(section.name)}</h4>${section.description ? `<p>${escapeHtml(section.description)}</p>` : ''}</div><span>${section.metrics.length} item${section.metrics.length === 1 ? '' : 's'}</span></div>${section.metrics.length ? '' : '<p class="dashboard-perspective-empty">No parameters configured for this perspective.</p>'}<div class="performance-self-grid">
                    ${section.metrics.map((metric, parameterIndex) => `
                        <div class="performance-self-card assessment-parameter-row">
                            <div class="performance-self-head">
                                <div>
                                    <span class="assessment-field-label">Description</span><div class="numbered-parameter-description"><span class="parameter-number-badge" aria-label="Parameter ${parameterIndex + 1}">${parameterIndex + 1}</span><label class="performance-criterion-title">${escapeHtml(performanceDisplayLabel(metric.name))}</label></div>
                                    <small>Weight: ${escapeHtml(metric.weight)}%</small>
                                </div>
                                <label class="performance-rating-field">Your rating
                                <select class="form-control performance-rating-input" data-parameter="${escapeHtml(metric.name)}" data-weight="${escapeHtml(metric.weight)}" required>
                                    <option value="">Choose rating</option>
                                    ${performanceRatingOptions(metric.weight)}
                                </select>
                                </label>
                            </div>
                            <label class="performance-comment-field inline-assessment-comment"><span class="assessment-field-label">Comment</span>
                                <textarea class="form-control performance-comment-input" data-parameter="${escapeHtml(metric.name)}" rows="5" style="height:120px !important; min-height:120px !important;" placeholder="Add a brief comment..."></textarea>
                            </label>
                        </div>
                    `).join('')}
                </div><div class="performance-perspective-navigation" data-perspective-index="${index}">
                        <button type="button" class="btn btn-outline perspective-prev-btn" data-perspective-index="${index}" style="display:none;">← Previous Perspective</button>
                        <button type="button" class="btn btn-primary perspective-next-btn" data-perspective-index="${index}" style="display:none;">Next Perspective →</button>
                    </div></div>`).join('')}</div></div></section>
                ${performanceKpiParameters(appraisal)}
                ${window.HRAppraisalSummary.submissionNotice(appraisal)}
                ${window.HRAppraisalSummary.feedbackForm('self', appraisal.self_feedback)}
                <div class="performance-self-overall">
                    <label for="performanceSelfComments">Anything else you would like your supervisor to know? <span>Optional</span></label>
                    <textarea id="performanceSelfComments" class="form-control" rows="3" placeholder="Share context, achievements or support you need."></textarea>
                </div>
                <div class="performance-self-submit">
                    <p>Once submitted, this review goes to your supervisor.</p>
                    <button type="submit" class="btn btn-primary" id="performanceSubmitSelf" style="display:none;">Done - Submit Self Assessment</button>
                </div>
            </form>
        `;
    }

    async function performanceSafeUpdate(id, update) {
        const client = await ensureSupabaseClient();
        const save = payload => client.from('appraisals').update(payload).eq('id', id).select('id, status').single();
        let result = await save(update);
        if (result.error) {
            const message = result.error.message || '';
            const retryUpdate = { ...update };
            if (/column .*role_id/i.test(message)) delete retryUpdate.role_id;
            else if (/column .*supervisor_id/i.test(message)) delete retryUpdate.supervisor_id;
            else if (/column .*updated_at/i.test(message)) delete retryUpdate.updated_at;
            else throw result.error;
            result = await save(retryUpdate);
        }
        if (result.error) throw result.error;
        if (!result.data || (update.status && result.data.status !== update.status)) {
            throw new Error('The appraisal was not saved. Refresh the page and try again.');
        }
    }

    function ensurePerformanceOverviewModal() {
        let modal = document.getElementById('performanceOverviewModal');
        if (modal) return modal;

        modal = document.createElement('div');
        modal.id = 'performanceOverviewModal';
        modal.className = 'modal';
        modal.setAttribute('role', 'dialog');
        modal.setAttribute('aria-modal', 'true');
        modal.setAttribute('aria-labelledby', 'performanceOverviewTitle');
        modal.innerHTML = `
            <div class="modal-content performance-overview-shell">
                <div class="modal-header">
                    <div class="performance-overview-heading">
                        <span class="performance-overview-icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M4 19h16M7 15v-4m5 4V8m5 7V5"/><path d="m5 7 5-4 4 1 5-2"/></svg></span>
                        <div><h2 id="performanceOverviewTitle">Performance Overview</h2><p>Your appraisals, progress and review history</p></div>
                    </div>
                    <button type="button" class="close-modal" data-close="performanceOverviewModal" aria-label="Close performance overview">&times;</button>
                </div>
                <div class="modal-body">
                    <section class="performance-overview-panel">
                        <div class="performance-overview-toolbar">
                            <div>
                                <h3>Your appraisal activity</h3>
                                <p id="performanceOverviewNotice">Loading performance details...</p>
                            </div>
                        </div>
                        <div class="performance-overview-stats">
                            <div class="performance-overview-stat performance-score-stat"><span>Latest appraisal score</span><strong id="performanceLatestScore">N/A</strong><small>Final score after HR review</small></div>
                            <div class="performance-overview-stat"><span>Pending appraisals</span><strong id="performancePendingCount">0</strong><small>In progress or awaiting review</small></div>
                            <div class="performance-overview-stat"><span>Completed reviews</span><strong id="performanceCompletedCount">0</strong><small>Your completed appraisal records</small></div>
                        </div>
                        <div class="performance-tabs" role="tablist" aria-label="Appraisal records">
                            <button type="button" class="performance-tab-btn active" role="tab" aria-selected="true" aria-controls="performancePendingPanel" data-performance-tab="pending">Pending <span id="performancePendingTabCount">0</span></button>
                            <button type="button" class="performance-tab-btn" role="tab" aria-selected="false" aria-controls="performanceCompletedPanel" data-performance-tab="completed">Review history <span id="performanceCompletedTabCount">0</span></button>
                        </div>
                        <div class="performance-tab-panel" id="performancePendingPanel">
                            <div class="performance-overview-table-wrap">
                                <table class="performance-overview-table">
                                    <thead>
                                        <tr>
                                            <th>Period</th>
                                            <th>Status</th>
                                            <th>Score</th>
                                            <th>Actions</th>
                                        </tr>
                                    </thead>
                                    <tbody id="performancePendingRows">
                                        <tr><td colspan="4" class="loading-message">Loading...</td></tr>
                                    </tbody>
                                </table>
                            </div>
                        </div>
                        <div class="performance-tab-panel hidden" id="performanceCompletedPanel">
                            <div class="performance-overview-table-wrap">
                                <table class="performance-overview-table">
                                    <thead>
                                        <tr>
                                            <th>Period</th>
                                            <th>Status</th>
                                            <th>Score</th>
                                            <th>Actions</th>
                                        </tr>
                                    </thead>
                                    <tbody id="performanceCompletedRows">
                                        <tr><td colspan="4" class="loading-message">Loading...</td></tr>
                                    </tbody>
                                </table>
                            </div>
                        </div>
                    </section>
                </div>
            </div>
        `;
        document.body.appendChild(modal);
        bindSimpleModalClose(modal);
        modal.querySelectorAll('[data-performance-tab]').forEach((button) => {
            button.addEventListener('click', () => {
                const tab = button.getAttribute('data-performance-tab') || 'pending';
                modal.querySelectorAll('[data-performance-tab]').forEach((tabButton) => {
                    tabButton.classList.toggle('active', tabButton === button);
                    tabButton.setAttribute('aria-selected', String(tabButton === button));
                });
                modal.querySelector('#performancePendingPanel')?.classList.toggle('hidden', tab !== 'pending');
                modal.querySelector('#performanceCompletedPanel')?.classList.toggle('hidden', tab !== 'completed');
            });
        });
        return modal;
    }

    function ensurePerformanceDetailModal() {
        let modal = document.getElementById('performanceDetailModal');
        if (modal) return modal;

        modal = document.createElement('div');
        modal.id = 'performanceDetailModal';
        modal.className = 'modal';
        modal.innerHTML = `
            <div class="modal-content performance-detail-shell">
                <div class="modal-header">
                    <h2 id="performanceDetailTitle">Performance</h2>
                    <span class="close-modal" data-close="performanceDetailModal">&times;</span>
                </div>
                <div class="modal-body" id="performanceDetailBody">
                    <div class="loading-message">Loading...</div>
                </div>
            </div>
        `;
        document.body.appendChild(modal);
        const performanceShell = modal.querySelector('.performance-detail-shell');
        const performanceBody = modal.querySelector('#performanceDetailBody');
        if (performanceShell) {
            performanceShell.style.setProperty('width', 'min(1280px, 98vw)', 'important');
            performanceShell.style.setProperty('max-width', '1280px', 'important');
            performanceShell.style.setProperty('height', '96vh', 'important');
            performanceShell.style.setProperty('max-height', '96vh', 'important');
            performanceShell.style.setProperty('min-height', '760px', 'important');
        }
        if (performanceBody) {
            performanceBody.style.setProperty('height', 'calc(96vh - 72px)', 'important');
            performanceBody.style.setProperty('max-height', 'calc(96vh - 72px)', 'important');
            performanceBody.style.setProperty('overflow-y', 'auto', 'important');
        }
        bindSimpleModalClose(modal);
        return modal;
    }

    async function ensureEmployeeDevelopmentScript() {
        if (window.EmployeeDevelopment) return true;
        try {
            await loadScriptOnce('../js/employee-development.js?v=20260910b', 'employee-development');
            return Boolean(window.EmployeeDevelopment);
        } catch (error) {
            console.warn('Employee development script warning:', error);
            return false;
        }
    }

    function renderStaffTrainingSubmitForm(training) {
        return `
            <form id="staffTrainingCompletionForm">
                <div class="performance-detail-card">
                    <h3>${escapeHtml(training.training_title || 'Training')}</h3>
                    <p class="muted">${escapeHtml(training.training_category || 'Employee development')}</p>
                </div>
                <div class="form-group">
                    <label>Completion Report</label>
                    <textarea id="staffTrainingReport" class="form-control" rows="6" required placeholder="Summarize what you learned and how it applies to your role.">${escapeHtml(training.completion_report || '')}</textarea>
                </div>
                <div class="form-group">
                    <label>Assessment Score (%)</label>
                    <input id="staffTrainingAssessmentScore" class="form-control" type="number" min="0" max="100" value="${escapeHtml(training.assessment_score ?? '')}" required>
                </div>
                <div class="form-group">
                    <label>Certificate URL</label>
                    <input id="staffTrainingCertificateUrl" class="form-control" type="url" value="${escapeHtml(training.certificate_url || '')}" placeholder="https://...">
                </div>
                <button class="btn btn-primary btn-block" type="submit">Submit Training Completion</button>
            </form>
        `;
    }

    async function openStaffTrainingSubmitModal(training) {
        const modal = ensurePerformanceDetailModal();
        const title = modal.querySelector('#performanceDetailTitle');
        const body = modal.querySelector('#performanceDetailBody');
        if (title) title.textContent = 'Training Completion';
        if (!body) return;
        body.innerHTML = `<div class="performance-detail-panel">${renderStaffTrainingSubmitForm(training)}</div>`;
        body.querySelector('#staffTrainingCompletionForm')?.addEventListener('submit', async (event) => {
            event.preventDefault();
            try {
                const score = Number(body.querySelector('#staffTrainingAssessmentScore')?.value);
                if (!Number.isFinite(score) || score < 0 || score > 100) {
                    if (window.staffShowError) window.staffShowError('Assessment score must be between 0 and 100.');
                    else alert('Assessment score must be between 0 and 100.');
                    return;
                }
                const client = await ensureSupabaseClient();
                const { error } = await client.from('employee_trainings').update({
                    completion_report: body.querySelector('#staffTrainingReport')?.value || null,
                    assessment_score: score,
                    certificate_url: body.querySelector('#staffTrainingCertificateUrl')?.value || null,
                    status: 'submitted',
                    submitted_at: new Date().toISOString(),
                    updated_at: new Date().toISOString()
                }).eq('id', training.id);
                if (error) throw error;
                if (window.staffToast) window.staffToast('Training completion submitted for HR review.', 'success');
                closeModalBox(modal);
                await openPerformanceOverviewModal();
            } catch (error) {
                console.error('Training completion warning:', error);
                if (window.staffShowError) window.staffShowError(error.message || 'Unable to submit training report.');
                else alert(error.message || 'Unable to submit training report.');
            }
        });
        openModalBox(modal);
    }

    async function renderEmployeeDevelopmentInPerformance(modal, staff) {
        const panel = modal.querySelector('#performanceDevelopmentPanel');
        if (!panel) return;
        panel.innerHTML = '<div class="loading-message">Loading employee development...</div>';
        const ready = await ensureEmployeeDevelopmentScript();
        if (!ready) {
            panel.innerHTML = '<div class="empty-panel-note">Employee development could not load.</div>';
            return;
        }
        try {
            const client = await ensureSupabaseClient();
            const rows = await window.EmployeeDevelopment.loadForStaff(client, staff.id);
            panel.innerHTML = window.EmployeeDevelopment.renderStaffPanel(rows);
            const byId = new Map(rows.map(row => [String(row.id), row]));
            panel.querySelectorAll('[data-training-submit]').forEach((button) => {
                button.addEventListener('click', () => {
                    const training = byId.get(String(button.getAttribute('data-training-submit')));
                    if (training) openStaffTrainingSubmitModal(training);
                });
            });
        } catch (error) {
            console.warn('Employee development overview warning:', error);
            panel.innerHTML = '<div class="empty-panel-note">No training records are available yet. If HR has assigned training, contact HR for assistance.</div>';
        }
    }

    async function loadPerformanceOverviewData(staff) {
        const client = await ensureSupabaseClient();
        if (!client || !staff?.id) return [];

        const { data, error } = await client
            .from('appraisals')
            .select('*')
            .eq('staff_id', staff.id)
            .order('created_at', { ascending: false });

        if (error) throw error;
        return StaffPerformanceSummary.attach(client, staff, data || []);
    }

    function renderPerformanceRows(rows, appraisalRows, type) {
        if (!rows) return;
        const filtered = appraisalRows.filter((appraisal) => {
            if (type === 'all') return true;
            const pending = performanceIsPending(appraisal.status);
            return type === 'pending' ? pending : !pending;
        });

        if (!filtered.length) {
            rows.innerHTML = `<tr><td colspan="4" class="loading-message performance-empty"><strong>${type === 'pending' ? 'You?re all caught up' : 'No completed reviews yet'}</strong><span>${type === 'pending' ? 'New appraisal cycles will appear here when assigned.' : 'Completed appraisals will be available here for you to revisit.'}</span></td></tr>`;
            return;
        }

        rows.innerHTML = filtered.map((appraisal, index) => {
            const score = performanceIsCompleted(appraisal.status)
                ? StaffPerformanceSummary.scoreText(appraisal.performanceSummary?.total)
                : 'N/A';
            return `
                <tr>
                    <td><strong>${escapeHtml(performancePeriodLabel(appraisal))}</strong></td>
                    <td>${performanceStatusBadge(appraisal.status)}</td>
                    <td>${escapeHtml(score)}</td>
                    <td><button type="button" class="performance-overview-action" data-performance-index="${index}">${performanceCanSelfAssess(appraisal) ? 'Start' : 'View'}</button></td>
                </tr>
            `;
        }).join('');

        rows.querySelectorAll('[data-performance-index]').forEach((button) => {
            button.addEventListener('click', () => {
                const appraisal = filtered[Number(button.getAttribute('data-performance-index'))];
                if (appraisal) openPerformanceDetailModal(appraisal);
            });
        });
    }

    function renderPerformanceOverview(modal, appraisals) {
        const pendingRows = modal.querySelector('#performancePendingRows');
        const completedRows = modal.querySelector('#performanceCompletedRows');
        const notice = modal.querySelector('#performanceOverviewNotice');
        const safeRows = Array.isArray(appraisals) ? appraisals : [];
        const pending = safeRows.filter((appraisal) => performanceIsPending(appraisal.status));
        const completed = safeRows.filter((appraisal) => performanceIsCompleted(appraisal.status));
        const latest = safeRows[0] || null;
        const latestScore = performanceIsCompleted(latest?.status)
            ? StaffPerformanceSummary.scoreText(latest?.performanceSummary?.total)
            : 'N/A';

        modal.querySelector('#performancePendingCount').textContent = String(pending.length);
        modal.querySelector('#performanceCompletedCount').textContent = String(completed.length);
        modal.querySelector('#performancePendingTabCount').textContent = String(pending.length);
        modal.querySelector('#performanceCompletedTabCount').textContent = String(completed.length);
        modal.querySelector('#performanceLatestScore').textContent = latestScore;

        if (notice) {
            notice.textContent = safeRows.length
                ? `Latest appraisal: ${performancePeriodLabel(latest)}`
                : 'No appraisal cycle has been started for you yet.';
        }
        renderPerformanceRows(pendingRows, safeRows, 'pending');
        renderPerformanceRows(completedRows, safeRows, 'completed');
    }

    function performanceParameterPoints(row, roleName) {
        const score = Number(row.rating_score ?? row.rating) || performanceRatingScore(row.rating_label || row.rating);
        const metric = performanceDefaultMetrics(roleName).find(item => item.name.toLowerCase() === String(row.parameter || row.name || '').toLowerCase());
        const weight = Number(row.weight) || Number(metric?.weight);
        if (!Number.isFinite(score) || score <= 0 || !Number.isFinite(weight) || weight <= 0) return 'N/A';
        return `${Number((score / 5 * weight).toFixed(2))}/${weight}`;
    }

    function performanceMetricRows(title, metricRows, roleName) {
        const rows = Array.isArray(metricRows) ? metricRows : [];
        return `
            <div class="performance-detail-card">
                <h3>${escapeHtml(title)}</h3>
                ${rows.length ? `
                    <div class="performance-detail-table-wrap">
                        <table class="performance-detail-table">
                            <thead><tr><th>Parameter</th><th>Points</th><th>Comments</th></tr></thead>
                            <tbody>
                                ${rows.map((row) => `
                                    <tr>
                                        <td>${escapeHtml(row.parameter || row.name || '')}</td>
                                        <td>${performanceParameterPoints(row, roleName)}</td>
                                        <td>${escapeHtml(row.comments || '')}</td>
                                    </tr>
                                `).join('')}
                            </tbody>
                        </table>
                    </div>
                ` : '<p class="muted">No records yet.</p>'}
            </div>
        `;
    }

    function performanceDraftKey(staff) {
        return `staff-self-assessment:${staff.organization_id || ''}:${staff.id}:${location.pathname}`;
    }

    async function restorePerformanceSelfAssessment() {
        try {
            const staff = await loadProfileStaffRecord();
            if (!staff?.id) return;
            const key = performanceDraftKey(staff);
            const draft = JSON.parse(sessionStorage.getItem(key) || 'null');
            if (!draft?.open) return;
            const appraisals = await loadPerformanceOverviewData(staff);
            const appraisal = appraisals.find(item => String(item.id) === String(draft.appraisalId));
            if (!appraisal || !performanceCanSelfAssess(appraisal)) {
                sessionStorage.removeItem(key);
                return;
            }
            await openPerformanceDetailModal(appraisal);
        } catch (error) {
            console.warn('Unable to restore self assessment:', error);
        }
    }

    async function bindPerformanceSelfForm(modal, appraisal, staff) {
        const form = modal.querySelector('#performanceSelfForm');
        if (!form) return;
        form.noValidate = true;
        const draftKey = performanceDraftKey(staff);
        modal.dataset.draftKey = draftKey;
        const fields = Array.from(form.querySelectorAll('input, select, textarea'));
        const fieldKey = (field, index) => `${index}:${field.id || field.dataset.kpiId || field.dataset.parameter || field.name || ''}`;
        let draft = null;
        try { draft = JSON.parse(sessionStorage.getItem(draftKey) || 'null'); } catch {}
        if (String(draft?.appraisalId) === String(appraisal.id)) {
            fields.forEach((field, index) => {
                const value = draft.values?.[fieldKey(field, index)];
                if (typeof value === 'string' && field.type !== 'file') field.value = value;
            });
        } else draft = null;
        const body = modal.querySelector('#performanceDetailBody');
        const saveDraft = () => {
            if (form.dataset.submitted === 'true') return;
            const values = {};
            fields.forEach((field, index) => {
                if (field.type !== 'file') values[fieldKey(field, index)] = field.value;
            });
            try {
                sessionStorage.setItem(draftKey, JSON.stringify({
                    appraisalId: appraisal.id, open: true, values,
                    perspective: form.querySelector('[data-dashboard-perspective-tab].active')?.dataset.dashboardPerspectiveTab,
                    scrollTop: body?.scrollTop || 0
                }));
            } catch {}
        };
        form.addEventListener('input', saveDraft);
        form.addEventListener('change', saveDraft);
        // Replace the handler when another appraisal is rendered in the same modal.
        if (body) body.onscroll = () => {
            if (modal.classList.contains('is-open')) saveDraft();
        };

        form.querySelectorAll('[data-dashboard-perspective-tab]').forEach(tab => {
            tab.addEventListener('click', () => {
                const index = tab.dataset.dashboardPerspectiveTab;
                form.querySelectorAll('[data-dashboard-perspective-tab]').forEach(item => item.classList.toggle('active', item === tab));
                form.querySelectorAll('[data-dashboard-perspective-pane]').forEach(pane => pane.classList.toggle('active', pane.dataset.dashboardPerspectivePane === index));
                updatePerspectiveNavigation(form, Number(index));
                saveDraft();
            });
        });
        
        // Initialize perspective navigation
        const updatePerspectiveNavigation = (form, currentIndex) => {
            const totalPerspectives = form.querySelectorAll('[data-dashboard-perspective-tab]').length;
            const submitBtn = form.querySelector('#performanceSubmitSelf');
            
            // Show all navigation containers
            form.querySelectorAll('.performance-perspective-navigation').forEach((nav, index) => {
                const prevBtn = nav.querySelector('.perspective-prev-btn');
                const nextBtn = nav.querySelector('.perspective-next-btn');
                
                if (index === currentIndex) {
                    // This is the active perspective
                    if (prevBtn) prevBtn.style.display = index > 0 ? 'inline-block' : 'none';
                    if (nextBtn) nextBtn.style.display = index < totalPerspectives - 1 ? 'inline-block' : 'none';
                    
                    // Show submit button on last perspective
                    if (submitBtn) {
                        submitBtn.style.display = index === totalPerspectives - 1 ? 'inline-block' : 'none';
                        submitBtn.textContent = index === totalPerspectives - 1 ? 'Done - Submit Self Assessment' : 'Submit Self Assessment';
                    }
                }
            });
        };
        
        // Add Previous button click handlers
        form.querySelectorAll('.perspective-prev-btn').forEach(btn => {
            btn.addEventListener('click', (e) => {
                e.preventDefault();
                const currentTab = form.querySelector('[data-dashboard-perspective-tab].active');
                const currentIndex = Number(currentTab.dataset.dashboardPerspectiveTab);
                if (currentIndex > 0) {
                    const prevTab = form.querySelector(`[data-dashboard-perspective-tab][data-dashboard-perspective-tab="${currentIndex - 1}"]`);
                    if (prevTab) {
                        prevTab.click();
                        // Scroll to top of perspective panes
                        setTimeout(() => {
                            const perspectivePanes = form.querySelector('.dashboard-perspective-panes');
                            if (perspectivePanes) {
                                perspectivePanes.scrollTop = 0;
                            }
                        }, 50);
                    }
                }
            });
        });
        
        // Add Next button click handlers
        form.querySelectorAll('.perspective-next-btn').forEach(btn => {
            btn.addEventListener('click', (e) => {
                e.preventDefault();
                const currentTab = form.querySelector('[data-dashboard-perspective-tab].active');
                const currentIndex = Number(currentTab.dataset.dashboardPerspectiveTab);
                const totalPerspectives = form.querySelectorAll('[data-dashboard-perspective-tab]').length;
                if (currentIndex < totalPerspectives - 1) {
                    const nextTab = form.querySelector(`[data-dashboard-perspective-tab][data-dashboard-perspective-tab="${currentIndex + 1}"]`);
                    if (nextTab) {
                        nextTab.click();
                        // Scroll to top of perspective panes
                        setTimeout(() => {
                            const perspectivePanes = form.querySelector('.dashboard-perspective-panes');
                            if (perspectivePanes) {
                                perspectivePanes.scrollTop = 0;
                            }
                        }, 50);
                    }
                }
            });
        });
        
        // Initialize navigation buttons visibility
        updatePerspectiveNavigation(form, 0);

        if (draft?.perspective != null) {
            Array.from(form.querySelectorAll('[data-dashboard-perspective-tab]'))
                .find(tab => tab.dataset.dashboardPerspectiveTab === draft.perspective)?.click();
        }
        saveDraft();
        requestAnimationFrame(() => { if (body) body.scrollTop = draft?.scrollTop || 0; });

        form.addEventListener('submit', async (event) => {
            event.preventDefault();
            const submitButton = modal.querySelector('#performanceSubmitSelf');

            if (submitButton?.dataset?.uiBusy === 'true') return;

            try {
                // Start spinners only when async operation begins
                if (submitButton) submitButton.dataset.uiBusy = 'true';

                if (window.uiBusyButton?.start) {
                    window.uiBusyButton.start(submitButton, 'Submitting...');
                } else if (submitButton) {
                    submitButton.disabled = true;
                    submitButton.textContent = 'Submitting...';
                }

                if (window.uiModalSpinner?.show) window.uiModalSpinner.show(modal, 'Submitting self assessment...');

                const ratingInputs = Array.from(modal.querySelectorAll('.performance-rating-input'));
                const commentInputs = Array.from(modal.querySelectorAll('.performance-comment-input'));
                const ratings = ratingInputs.map((input) => {
                    const parameter = input.dataset.parameter;
                    const ratingLabel = input.value;
                    const score = performanceRatingScore(ratingLabel);
                    const commentField = commentInputs.find((commentInput) => commentInput.dataset.parameter === parameter);
                    return {
                        parameter,
                        weight: Number(input.dataset.weight || 0),
                        rating: score,
                        rating_score: score,
                        rating_label: ratingLabel,
                        comments: commentField ? commentField.value : ''
                    };
                });

                if (ratings.some((item) => !item.rating_label || !Number.isFinite(item.rating))) {
                    if (window.staffShowError) window.staffShowError('Please select a rating for every parameter.');
                    else alert('Please select a rating for every parameter.');
                    return;
                }

                const kpiRatings = Array.from(modal.querySelectorAll('.performance-kpi-rating-input')).map((input) => {
                    const ratingLabel = input.value;
                    const comment = modal.querySelector(`.performance-kpi-comment-input[data-kpi-id="${input.dataset.kpiId}"]`);
                    return {
                        kpi_id: input.dataset.kpiId,
                        parameter: input.dataset.parameter,
                        weight: Number(input.dataset.weight || 0),
                        rating: performanceRatingScore(ratingLabel),
                        rating_score: performanceRatingScore(ratingLabel),
                        rating_label: ratingLabel,
                        comments: comment?.value || ''
                    };
                });
                if (kpiRatings.some((item) => !item.rating_label || !Number.isFinite(item.rating))) {
                    if (window.staffShowError) window.staffShowError('Please select a rating for every KPI.');
                    else alert('Please select a rating for every KPI.');
                    return;
                }

                const submission = {
                    self_rating: ratings,
                    kpi_self_rating: kpiRatings,
                    self_feedback: window.HRAppraisalSummary.readFeedback(modal, 'self'),
                    self_comments: modal.querySelector('#performanceSelfComments')?.value || null,
                    status: 'submitted',
                    role_id: staff.role_id || appraisal.role_id || null,
                    supervisor_id: staff.supervisor_id || appraisal.supervisor_id || null,
                    updated_at: new Date().toISOString(),
                    submitted_at: new Date().toISOString()
                };
                await performanceSafeUpdate(appraisal.id, submission);
                Object.assign(appraisal, submission);
                const overview = document.getElementById('performanceOverviewModal');
                if (overview) renderPerformanceOverview(overview, await loadPerformanceOverviewData(staff));

                form.dataset.submitted = 'true';
                try { sessionStorage.removeItem(draftKey); } catch {}
                if (typeof ensureNotificationsScript === 'function') await ensureNotificationsScript();
                let supervisorEmail = null;
                if (staff.supervisor_id) {
                    const client = await ensureSupabaseClient();
                    const { data: supervisorRow } = await client
                        .from('staff')
                        .select('email')
                        .eq('id', staff.supervisor_id)
                        .maybeSingle();
                    supervisorEmail = supervisorRow?.email || null;
                }
                await window.HRNotify?.send?.({
                    supabaseClient: await ensureSupabaseClient(),
                    organizationId: staff.organization_id,
                    recipientEmail: supervisorEmail,
                    recipientRole: 'staff',
                    templateKey: 'appraisal_submitted_to_supervisor',
                    payload: { staff_name: staff.name || staff.email || 'A staff member' },
                    sendEmail: true
                });

                if (window.staffToast) window.staffToast('Self assessment submitted. Sent to your supervisor for review.', 'success');
                else alert('Self assessment submitted.');
                closeModalBox(modal);
                await openPerformanceOverviewModal();
            } catch (err) {
                console.error('Performance self assessment warning:', err);
                if (window.staffShowError) window.staffShowError(err.message || 'Unable to submit appraisal.');
                else alert(err.message || 'Unable to submit appraisal.');
            } finally {
                try {
                    if (window.uiModalSpinner?.hide) window.uiModalSpinner.hide(modal);
                    if (submitButton) {
                        if (window.uiBusyButton?.stop) window.uiBusyButton.stop(submitButton);
                        else {
                            submitButton.disabled = false;
                            submitButton.textContent = 'Submit Self Assessment';
                        }
                        submitButton.dataset.uiBusy = 'false';
                    }
                } catch {}
            }
        });
    }

    async function openPerformanceDetailModal(appraisal) {
        const modal = ensurePerformanceDetailModal();
        const title = modal.querySelector('#performanceDetailTitle');
        const body = modal.querySelector('#performanceDetailBody');
        if (title) title.textContent = 'Loading assessment';
        if (body) body.innerHTML = '<div class="loading-message" role="status">Loading your appraisal...</div>';
        const overview = document.getElementById('performanceOverviewModal');
        if (overview?.classList.contains('is-open')) {
            modal.dataset.restoreOverview = 'true';
            overview.style.display = 'none';
            overview.classList.remove('is-open');
        }
        openModalBox(modal);
        try {
        const staff = await loadProfileStaffRecord();
        const client = await ensureSupabaseClient();
        // Scope by staff: legacy Firestore documents may not store an id field.
        const { data, error } = await client.from('appraisals').select('*').eq('staff_id', staff.id);
        if (error) throw error;
        const fresh = (data || []).find(row => String(row.id) === String(appraisal.id));
        if (!fresh) throw new Error('This appraisal is no longer available. Refresh your performance overview.');
        appraisal = { ...appraisal, ...fresh };
        if (!performanceCanSelfAssess(appraisal)) {
            closeModalBox(modal);
            try {
                ensureSupervisorReviewModal();
                await ensureSupervisorApprovalsAssets();
                await window.HRHubSupervisorApprovals.viewOwnAppraisal(appraisal.id);
            } catch (error) {
                console.error('Appraisal details error:', error);
                if (window.staffShowError) window.staffShowError(error.message || 'Unable to load appraisal details.');
                else alert('Unable to load appraisal details. Please try again.');
            }
            return;
        }
        const selfAvg = performanceAverage(appraisal.self_rating);
        const supervisorAvg = performanceAverage(appraisal.supervisor_rating);
        const canSelfAssess = performanceCanSelfAssess(appraisal);
        if (title) title.textContent = `Performance Report - ${performancePeriodLabel(appraisal)}`;
        if (body) {
            if (canSelfAssess) {
                const roleInfo = await performanceRoleInfo(staff, appraisal);
                if (title) title.textContent = 'Self Assessment';
                body.innerHTML = `<div class="performance-detail-panel">${performanceSelfAssessmentForm(appraisal, roleInfo.roleName, roleInfo.metrics, staff, roleInfo.sections)}</div>`;
                await bindPerformanceSelfForm(modal, appraisal, staff);
            } else {
                body.innerHTML = `
                    <div class="performance-detail-panel">
                        <section class="performance-report-head">
                            <div>
                                <span>Official Performance Report</span>
                                <h3>${escapeHtml(staffDisplayName(staff, window.firebaseAuth?.currentUser))}</h3>
                                <p>${escapeHtml(appraisal.role_name || staff?.role || 'Staff Member')}</p>
                            </div>
                            <dl>
                                <div><dt>Period</dt><dd>${escapeHtml(performancePeriodLabel(appraisal))}</dd></div>
                                <div><dt>Generated</dt><dd>${escapeHtml(new Date().toLocaleDateString('en-GB'))}</dd></div>
                            </dl>
                        </section>
                        <div class="performance-detail-summary">
                            <div><span>Status</span><strong>${performanceStatusBadge(appraisal.status)}</strong></div>
                            <div><span>Self Score</span><strong>${performanceScoreText(selfAvg)}</strong></div>
                            <div><span>Supervisor Score</span><strong>${performanceScoreText(supervisorAvg)}</strong></div>
                            <div><span>Aggregate</span><strong>${window.HRAppraisalScoring.aggregateRows(appraisal) === null ? 'N/A' : window.HRAppraisalScoring.aggregateRows(appraisal) + '/100'}</strong></div>
                        </div>
                            <div class="performance-detail-card">${StaffPerformanceSummary.render(appraisal.performanceSummary, performanceIsCompleted(appraisal.status))}</div>
                        ${performanceMetricRows('Self Assessment', appraisal.self_rating, appraisal.role_name || staff?.role)}
                        ${performanceMetricRows('Supervisor Assessment', appraisal.supervisor_rating, appraisal.role_name || staff?.role)}
                        ${performanceMetricRows('KPI Self Assessment', appraisal.kpi_self_rating, appraisal.role_name || staff?.role)}
                        ${performanceMetricRows('KPI Supervisor Assessment', appraisal.kpi_supervisor_rating, appraisal.role_name || staff?.role)}
                        ${window.HRAppraisalSummary.feedbackDetails(appraisal)}
                        ${appraisal.hr_comments ? `<div class="performance-detail-card"><h3>HR Comment</h3><p>${escapeHtml(appraisal.hr_comments)}</p></div>` : ''}
                    </div>
                `;
            }
        }
        openModalBox(modal);
        } catch (error) {
            console.error('Unable to open self assessment:', error);
            if (title) title.textContent = 'Unable to open assessment';
            if (body) body.innerHTML = `<div class="loading-message" role="alert">${escapeHtml(error.message || 'Unable to load appraisal. Close this window and try again.')}</div>`;
        }
    }

    async function openPerformanceOverviewModal(event) {
        if (event?.preventDefault) event.preventDefault();
        const modal = ensurePerformanceOverviewModal();
        const pendingRows = modal.querySelector('#performancePendingRows');
        const completedRows = modal.querySelector('#performanceCompletedRows');
        const notice = modal.querySelector('#performanceOverviewNotice');
        if (pendingRows) pendingRows.innerHTML = '<tr><td colspan="4" class="loading-message">Loading...</td></tr>';
        if (completedRows) completedRows.innerHTML = '<tr><td colspan="4" class="loading-message">Loading...</td></tr>';
        if (notice) notice.textContent = 'Loading performance details...';
        openModalBox(modal);

        try {
            // async start -> modal spinner
            if (window.uiModalSpinner?.show) window.uiModalSpinner.show(modal, 'Loading performance details...');
            const staff = await loadProfileStaffRecord();
            const appraisals = await loadPerformanceOverviewData(staff);
            renderPerformanceOverview(modal, appraisals);
            localStorage.setItem('staff_appraisal_last_seen_at', new Date().toISOString());
            loadStaffPortalBadges();
        } catch (err) {
            console.error('Performance overview warning:', err);
            if (notice) notice.textContent = 'Unable to load performance details.';
            if (pendingRows) pendingRows.innerHTML = '<tr><td colspan="4" class="loading-message" style="color:#b42318;">Unable to load performance details.</td></tr>';
            if (completedRows) completedRows.innerHTML = '<tr><td colspan="4" class="loading-message" style="color:#b42318;">Unable to load performance details.</td></tr>';
        } finally {
            // hide spinner after async completes/fails
            try { window.uiModalSpinner?.hide?.(modal); } catch {}
        }
    }

    function bindPerformanceTriggers() {
        document.querySelectorAll('a[href="staff-appraisal.html"]').forEach((el) => {
            if (el.dataset.performanceBound === 'true') return;
            el.dataset.performanceBound = 'true';
            el.addEventListener('click', openPerformanceOverviewModal);
        });
    }

    function ensureMissionVisionPanel() {
        if (document.getElementById('hrPurposePanel')) return;

        const toggle = document.createElement('button');
        toggle.type = 'button';
        toggle.id = 'hrPurposeToggle';
        toggle.className = 'hr-purpose-toggle';
        toggle.dataset.noBusy = 'true';
        toggle.setAttribute('aria-controls', 'hrPurposePanel');
        toggle.setAttribute('aria-expanded', 'false');
        toggle.textContent = 'Mission & Vision';

        const panel = document.createElement('aside');
        panel.id = 'hrPurposePanel';
        panel.className = 'hr-purpose-panel';
        panel.setAttribute('aria-label', 'Bank mission and vision');
        panel.innerHTML = `
            <div class="hr-purpose-panel__head">
                <span class="hr-purpose-panel__symbol" aria-hidden="true">&#10022;</span>
                <div>
                    <strong>Purpose &amp; Direction</strong>
                    <span>What guides our bank</span>
                </div>
            </div>
            <section class="hr-purpose-statement">
                <span class="hr-purpose-statement__marker" aria-hidden="true">M</span>
                <div>
                    <h3>Mission</h3>
                    <p id="hrSharedMission" class="hr-shared-mission">Mission statement has not been added yet.</p>
                </div>
            </section>
            <section class="hr-purpose-statement hr-purpose-statement--vision">
                <span class="hr-purpose-statement__marker" aria-hidden="true">V</span>
                <div>
                    <h3>Vision</h3>
                    <p id="hrSharedVision" class="hr-shared-vision">Vision statement has not been added yet.</p>
                </div>
            </section>
        `;

        const refreshViewportLock = installPurposeViewportLock([
            { el: toggle, bottom: 24 },
            { el: panel, bottom: 18 }
        ]);

        let purposeCloseTimer = null;
        const openPurpose = () => {
            clearTimeout(purposeCloseTimer);
            panel.classList.add('is-open');
            toggle.classList.add('is-open');
            toggle.setAttribute('aria-expanded', 'true');
            refreshViewportLock();
        };
        const scheduleClosePurpose = () => {
            clearTimeout(purposeCloseTimer);
            purposeCloseTimer = setTimeout(() => {
                panel.classList.remove('is-open');
                toggle.classList.remove('is-open');
                toggle.setAttribute('aria-expanded', 'false');
            }, 180);
        };

        toggle.addEventListener('mouseenter', openPurpose);
        panel.addEventListener('mouseenter', openPurpose);
        toggle.addEventListener('mouseleave', scheduleClosePurpose);
        panel.addEventListener('mouseleave', scheduleClosePurpose);
        toggle.addEventListener('focus', openPurpose);
        toggle.addEventListener('blur', scheduleClosePurpose);
        toggle.addEventListener('click', () => {
            if (panel.classList.contains('is-open')) {
                scheduleClosePurpose();
            } else {
                openPurpose();
            }
        });

        document.body.append(toggle, panel);
    }

    function installPurposeViewportLock(entries = []) {
        const rows = entries.filter((entry) => entry?.el);
        if (!rows.length) return () => {};

        let raf = 0;
        const isMobile = () => {
            try {
                return window.matchMedia('(max-width: 768px)').matches;
            } catch {
                return window.innerWidth <= 768;
            }
        };

        const update = () => {
            raf = 0;
            if (!isMobile()) {
                rows.forEach(({ el }) => {
                    el.style.removeProperty('--hr-purpose-lock-y');
                    delete el.dataset.viewportLockY;
                });
                return;
            }

            const viewportHeight = window.visualViewport?.height || window.innerHeight || document.documentElement.clientHeight || 0;
            rows.forEach(({ el, bottom = 0 }) => {
                if (!document.documentElement.contains(el)) return;
                const rect = el.getBoundingClientRect();
                if (!rect.height || !viewportHeight) return;
                const desiredBottom = viewportHeight - bottom;
                const current = Number(el.dataset.viewportLockY || 0);
                const delta = desiredBottom - rect.bottom;
                if (Math.abs(delta) <= 1) return;
                const next = current + delta;
                el.dataset.viewportLockY = String(next);
                el.style.setProperty('--hr-purpose-lock-y', `${next}px`);
            });
        };

        const request = () => {
            if (raf) return;
            raf = requestAnimationFrame(update);
        };

        window.addEventListener('scroll', request, { passive: true });
        window.addEventListener('resize', request);
        window.addEventListener('orientationchange', request);
        window.visualViewport?.addEventListener('scroll', request, { passive: true });
        window.visualViewport?.addEventListener('resize', request);
        request();
        setTimeout(request, 250);
        return request;
    }

    async function loadMissionVisionPanel() {
        const missionTargets = Array.from(document.querySelectorAll('#hrSharedMission, .hr-shared-mission'));
        const visionTargets = Array.from(document.querySelectorAll('#hrSharedVision, .hr-shared-vision'));
        if (!missionTargets.length && !visionTargets.length) return;

        const defaults = {
            mission: 'Mission statement has not been added yet.',
            vision: 'Vision statement has not been added yet.'
        };
        const setPurposeText = (missionText, visionText) => {
            missionTargets.forEach((el) => { el.textContent = String(missionText || defaults.mission); });
            visionTargets.forEach((el) => { el.textContent = String(visionText || defaults.vision); });
        };

        try {
            const client = await ensureSupabaseClient();
            const sessionEmail = String(window.userEmail || '').trim()
                || String((await client?.auth?.getSession())?.data?.session?.user?.email || '').trim();
            let organizationId = window.currentStaff?.organization_id || '';

            if (!organizationId && client && sessionEmail) {
                const { data: staffRecord } = await client
                    .from('staff')
                    .select('organization_id')
                    .eq('email', sessionEmail)
                    .maybeSingle();
                organizationId = staffRecord?.organization_id || '';
            }

            const storageKey = organizationId ? `hrhub:mission-vision:org:${organizationId}` : '';
            const legacyKey = `hrhub:mission-vision:${sessionEmail || 'default'}`;
            const organizationValue = storageKey ? localStorage.getItem(storageKey) : '';
            const legacyValue = localStorage.getItem(legacyKey);
            const saved = JSON.parse(organizationValue || legacyValue || 'null');
            if (storageKey && !organizationValue && legacyValue) {
                localStorage.setItem(storageKey, legacyValue);
            }

            let databasePurpose = null;
            if (client && organizationId) {
                try {
                    const { data, error } = await client
                        .from('organizations')
                        .select('*')
                        .eq('id', organizationId)
                        .maybeSingle();
                    if (!error) {
                        databasePurpose = {
                            mission: data?.mission_statement || data?.mission || data?.settings?.mission_statement || data?.settings?.mission,
                            vision: data?.vision_statement || data?.vision || data?.settings?.vision_statement || data?.settings?.vision
                        };
                    }
                } catch {}
            }

            const finalPurpose = databasePurpose || saved || {};
            if (storageKey && databasePurpose) {
                try { localStorage.setItem(storageKey, JSON.stringify(databasePurpose)); } catch {}
            }
            setPurposeText(finalPurpose.mission, finalPurpose.vision);
        } catch (error) {
            setPurposeText(defaults.mission, defaults.vision);
            console.warn('Staff mission and vision display warning:', error);
        }
    }

    function updateStaffNotificationBadges(count) {
        if(window.HRDashboardActivity?.ownsBadge) return;
        const safeCount = Number(count || 0);
        document.querySelectorAll('[data-staff-notification-badge]').forEach((badge) => {
            badge.textContent = String(safeCount);
            badge.style.display = safeCount > 0 ? 'grid' : 'none';
            badge.classList.toggle('is-hidden', safeCount <= 0);
        });
        document.querySelectorAll('#notificationBadge').forEach((badge) => {
            badge.textContent = String(safeCount);
            badge.style.display = safeCount > 0 ? 'grid' : 'none';
            badge.classList.toggle('is-hidden', safeCount <= 0);
        });
    }

    function ensureStaffNotificationsModal() {
        let modal = document.getElementById('messagesModal');
        if (!modal) {
            modal = document.createElement('div');
            modal.id = 'messagesModal';
            modal.className = 'modal';
            modal.innerHTML = `
                <div class="modal-content messages-modal-shell">
                    <div class="modal-header">
                        <h2>Notifications</h2>
                        <span class="close-modal" data-close="messagesModal">&times;</span>
                    </div>
                    <div class="modal-body" id="messagesModalBody">
                        <div class="loading-message">Loading notifications...</div>
                    </div>
                </div>
            `;
            document.body.appendChild(modal);
        }

        const title = modal.querySelector('.modal-header h2');
        if (title) title.textContent = 'Notifications';

        modal.querySelectorAll('[data-close="messagesModal"], .close-modal').forEach((el) => {
            if (el.dataset.staffNotificationCloseBound === 'true') return;
            el.dataset.staffNotificationCloseBound = 'true';
            el.addEventListener('click', () => closeModalBox(modal));
        });
        if (modal.dataset.staffNotificationOverlayBound !== 'true') {
            modal.dataset.staffNotificationOverlayBound = 'true';
            modal.addEventListener('click', (event) => {
                if (event.target === modal) event.stopPropagation();
            });
        }
        return modal;
    }

    async function openStaffNotificationsModal(event) {
        if (event?.preventDefault) event.preventDefault();
        const modal = ensureStaffNotificationsModal();
        const body = modal.querySelector('#messagesModalBody');
        if (body) body.innerHTML = '<div class="loading-message">Loading notifications...</div>';
        openModalBox(modal);

        try {
            if (window.uiModalSpinner?.show) window.uiModalSpinner.show(modal, 'Loading notifications...');
            const client = await ensureSupabaseClient();
            const staff = await loadProfileStaffRecord();
            const email = String(window.userEmail || staff?.email || '').trim().toLowerCase();
            if (!client || !email) throw new Error('Unable to load notifications.');

            let notificationResult = await client
                .from('notifications')
                .select('id, title, message, created_at, is_read, template_key, link')
                .eq('recipient_email', email)
                .order('created_at', { ascending: false })
                .limit(30);

            if (notificationResult.error && String(notificationResult.error.code || '') === '42703') {
                notificationResult = await client
                    .from('notifications')
                    .select('id, title, message, created_at, is_read')
                    .eq('recipient_email', email)
                    .order('created_at', { ascending: false })
                    .limit(30);
            }

            const { data, error } = notificationResult;
            if (error) throw error;

            const rows = data || [];
            if (!rows.length) {
                if (body) body.innerHTML = '<div class="empty-panel-note" style="text-align:center; padding:24px 12px;">No notifications yet.</div>';
                updateStaffNotificationBadges(0);
                return;
            }

            if (body) {
                body.innerHTML = rows.map((row) => `
                    <div class="message-modal-item" data-message-id="${escapeHtml(row.id)}" style="cursor:pointer; padding:10px 11px; border-radius:10px; background:${row.is_read ? '#ffffff' : '#e8f0ff'}; margin-bottom:7px; border-left:3px solid ${row.is_read ? '#d4edda' : '#2a68ff'};">
                        <div style="display:flex; justify-content:space-between; align-items:flex-start; gap:10px;">
                            <div style="min-width:0; flex:1;">
                                <strong style="display:block; font-size:12px; color:#14532d;">${escapeHtml(row.title || 'Notification')}</strong>
                                <span style="display:block; font-size:11px; color:#64748b; margin-top:4px; line-height:1.4;">${escapeHtml(String(row.message || '').trim() || 'No content.')}</span>
                            </div>
                            <span style="font-size:10px; color:#8a97bc; white-space:nowrap; flex-shrink:0;">${escapeHtml(formatDashboardDate(row.created_at))}</span>
                        </div>
                    </div>
                `).join('');

                body.querySelectorAll('.message-modal-item').forEach((item, index) => {
                    item.addEventListener('click', async () => {
                        const row = rows[index];
                        try {
                            await client.from('notifications').update({ is_read: true }).eq('id', item.dataset.messageId);
                            item.style.background = '#ffffff';
                            item.style.borderLeftColor = '#d4edda';
                            loadStaffNotificationCount();
                        } catch (error) {
                            console.warn('Notification read warning:', error);
                        }
                        closeModalBox(modal);
                        routeNotificationToModal(row);
                    });
                });
            }

            updateStaffNotificationBadges(rows.filter((row) => !row.is_read).length);
        } catch (error) {
            console.warn('Staff notifications modal warning:', error);
            if (body) body.innerHTML = '<div class="empty-panel-note" style="color:#b42318;">Unable to load notifications.</div>';
        } finally {
            try { window.uiModalSpinner?.hide?.(modal); } catch {}
        }
    }

    // Dependency-free fallback: staff-common.js (which defines staffToast) isn't loaded on every page.
    function notifyFallback(message) {
        if (window.staffToast) {
            window.staffToast(message, 'info');
            return;
        }
        let el = document.getElementById('hrhubInlineToast');
        if (!el) {
            el = document.createElement('div');
            el.id = 'hrhubInlineToast';
            el.style.cssText = 'position:fixed;top:18px;right:18px;z-index:10050;max-width:320px;padding:12px 14px;border-radius:10px;background:#0f2f7f;color:#fff;font-size:13px;font-weight:600;box-shadow:0 12px 30px rgba(0,0,0,.2);';
            document.body.appendChild(el);
        }
        el.textContent = message;
        el.style.display = 'block';
        clearTimeout(el._hideTimer);
        el._hideTimer = setTimeout(() => { el.style.display = 'none'; }, 4000);
    }

    // Opens the destination modal for a notification's template_key, or its explicit link if set.
    function routeNotificationToModal(row) {
        if (!row) return;
        if (row.link) {
            window.location.href = row.link;
            return;
        }

        const key = String(row.template_key || '').toLowerCase();
        if (key.startsWith('appraisal')) {
            openPerformanceOverviewModal();
        } else if (key.includes('supervisor') || key === 'leave_sent_to_hr') {
            openSupervisorApprovalsModal();
        } else if (key.startsWith('leave')) {
            openLeaveOverviewModal();
        } else {
            notifyFallback(row.title || 'Notification opened');
        }
    }

    window.routeStaffNotificationToModal = routeNotificationToModal;


    async function ensureStaffProfileCompletion(staff, options = {}) {
        const forceOpen = options.force === true;
        const control = await getProfileCompletionControl();
        if (!forceOpen && (!control.enabled || control.inGrace)) return true;
        const client = await ensureSupabaseClient();
        const userId = window.userId || (await client.auth.getUser())?.data?.user?.id;
        const { data: accountProfile } = userId
            ? await client.from('user_profiles').select('must_complete_profile, profile_completion_due_at').eq('id', userId).maybeSingle()
            : { data: null };
        const requiredProfileKeys = ['title', 'surname', 'other_names', 'gender', 'date_of_birth', 'marital_status', 'religion', 'contact_address', 'local_govt', 'state_of_origin', 'town_of_origin', 'location', 'bank_name', 'account_number', 'bvn', 'pfa_name', 'nin', 'kin_name', 'kin_relationship', 'kin_phone', 'kin_address', 'educational_grade', 'institution', 'institution_type', 'qualifications', 'year_of_qualification'];
        const profileIsIncomplete = requiredProfileKeys.some(key => !String(staff?.[key] || '').trim());
        const profileRequired = accountProfile?.must_complete_profile === true || profileIsIncomplete;
        if (!profileRequired && !forceOpen) return true;

        let dueAt = profileRequired && accountProfile?.profile_completion_due_at ? new Date(accountProfile.profile_completion_due_at) : null;
        if (profileRequired && (!dueAt || Number.isNaN(dueAt.getTime()))) {
            dueAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);
            if (userId) {
                const deadlineResult = await client.from('user_profiles').upsert([{
                    id: userId,
                    must_complete_profile: true,
                    profile_completion_due_at: dueAt.toISOString()
                }]);
                if (deadlineResult.error) throw deadlineResult.error;
            }
        }
        const millisecondsLeft = dueAt ? dueAt.getTime() - Date.now() : 30 * 86400000;
        const daysLeft = Math.max(0, Math.ceil(millisecondsLeft / 86400000));
        const isOverdue = profileRequired && millisecondsLeft <= 0;
        if (profileRequired) window.__staffProfileRequirement = { staff, daysLeft, dueAt: dueAt.toISOString(), isOverdue };
        if (profileRequired && !forceOpen && !isOverdue) {
            ensureProfileCompletionTab();
            return true;
        }

        const sections = [
            { title: 'Personal Information', fields: [
                { key: 'title', label: 'Title', type: 'select', options: ['Mr.', 'Mrs.', 'Ms.', 'Dr.', 'Prof.', 'Engr.', 'Rev.'], required: true },
                { key: 'surname', label: 'Surname', type: 'text', required: true },
                { key: 'other_names', label: 'Other names', type: 'text', required: true },
                { key: 'maiden_name', label: 'Maiden name', type: 'text' },
                { key: 'gender', label: 'Gender', type: 'select', options: ['Male', 'Female'], required: true },
                { key: 'date_of_birth', label: 'Date of birth', type: 'date', required: true },
                { key: 'marital_status', label: 'Marital status', type: 'select', options: ['Single', 'Married', 'Divorced', 'Widowed', 'Separated'], required: true },
                { key: 'religion', label: 'Religion', type: 'select', options: ['Christianity', 'Islam', 'Traditional', 'Other', 'None'], required: true },
                { key: 'contact_address', label: 'Contact address', type: 'textarea', required: true },
                { key: 'local_govt', label: 'Local government area', type: 'text', required: true },
                { key: 'state_of_origin', label: 'State of origin', type: 'text', required: true },
                { key: 'town_of_origin', label: 'Town of origin', type: 'text', required: true }
            ]},
            { title: 'Employment Information', fields: [
                { key: 'staff_number', label: 'Staff number', type: 'text', readonly: true },
                { key: 'email', label: 'Email', type: 'email', readonly: true },
                { key: 'role', label: 'Job title', type: 'text', readonly: true },
                { key: 'employment_type', label: 'Employment type', type: 'text', readonly: true },
                { key: 'employment_date', label: 'Employment date', type: 'date', readonly: true },
                { key: 'effective_date', label: 'Effective date', type: 'date', readonly: true },
                { key: 'location', label: 'Work location', type: 'text', required: true }
            ]},
            { title: 'Bank, Pension and Identity Information', fields: [
                { key: 'bank_name', label: 'Bank name', type: 'text', required: true },
                { key: 'account_number', label: 'Account number', type: 'text', required: true },
                { key: 'bvn', label: 'BVN', type: 'text', required: true },
                { key: 'tax_number', label: 'Tax identification number', type: 'text' },
                { key: 'pfa_name', label: 'Pension fund administrator', type: 'text', required: true },
                { key: 'nin', label: 'National identification number', type: 'text', required: true }
            ]},
            { title: 'Next of Kin', fields: [
                { key: 'kin_name', label: 'Full name', type: 'text', required: true },
                { key: 'kin_relationship', label: 'Relationship', type: 'text', required: true },
                { key: 'kin_phone', label: 'Phone number', type: 'tel', required: true },
                { key: 'kin_email', label: 'Email', type: 'email' },
                { key: 'kin_address', label: 'Address', type: 'textarea', required: true }
            ]},
            { title: 'Education and Qualifications', fields: [
                { key: 'educational_grade', label: 'Educational grade', type: 'text', required: true },
                { key: 'institution', label: 'Institution', type: 'text', required: true },
                { key: 'institution_type', label: 'Institution type', type: 'text', required: true },
                { key: 'qualifications', label: 'Qualification', type: 'text', required: true },
                { key: 'second_educational_course', label: 'Second course', type: 'text' },
                { key: 'second_educational_qualification', label: 'Second qualification', type: 'text' },
                { key: 'year_of_qualification', label: 'Year of qualification', type: 'number', required: true }
            ]}
        ];
        const editableFields = sections.flatMap(section => section.fields).filter(field => !field.readonly);

        return new Promise((resolve) => {
            const existing = document.getElementById('staffProfileCompletionModal');
            if (existing) existing.remove();

            const modal = document.createElement('div');
            modal.id = 'staffProfileCompletionModal';
            modal.style.cssText = 'position:fixed;inset:0;z-index:10000;display:grid;place-items:center;padding:18px;background:rgba(15,42,29,.48);';
            const renderField = (field) => {
                const required = '';
                const readonly = field.readonly ? ' readonly aria-readonly="true"' : '';
                const currentValue = escapeHtml(staff?.[field.key] || '');
                const control = field.type === 'textarea'
                    ? `<textarea name="${field.key}" rows="3"${required}${readonly} style="width:100%;resize:vertical;">${currentValue}</textarea>`
                    : field.type === 'select'
                        ? `<select name="${field.key}"${required} style="width:100%;"><option value="">Select</option>${field.options.map((option) => `<option value="${option}"${String(staff?.[field.key] || '') === option ? ' selected' : ''}>${option}</option>`).join('')}</select>`
                        : `<input name="${field.key}" type="${field.type}"${required}${readonly} value="${currentValue}" style="width:100%;">`;
                return `<label style="display:block;font-size:12px;font-weight:700;color:#18352a;">${field.label}${field.required ? ' *' : ' <span style="font-weight:400;color:#82958d">(optional)</span>'}${control}</label>`;
            };
            const sectionsHtml = sections.map(section => `<section style="padding:18px;border:1px solid #dce9e3;border-radius:12px;background:#fbfdfc;"><h3 style="margin:0 0 14px;color:#16845b;font-size:15px;">${section.title}</h3><div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(210px,1fr));gap:14px;">${section.fields.map(renderField).join('')}</div></section>`).join('');

            modal.innerHTML = `<div style="width:min(100%,920px);max-height:94vh;overflow:auto;background:#fff;border-radius:16px;padding:24px;box-shadow:0 20px 60px rgba(0,0,0,.2);">
                <div style="display:flex;align-items:center;justify-content:space-between;gap:16px;margin-bottom:7px;"><h2 style="margin:0;color:#18352a;font-size:21px;">Complete your profile</h2>${!isOverdue ? '<button type="button" id="closeStaffProfileCompletion" aria-label="Close profile form" style="width:38px;height:38px;flex:0 0 38px;border:1px solid #dce9e3;border-radius:50%;background:#fff;color:#526b5d;font-size:24px;line-height:1;cursor:pointer;">&times;</button>' : ''}</div>
                <p style="margin:0 0 18px;color:#6d8176;font-size:13px;line-height:1.5;">${profileRequired ? (isOverdue ? '<strong style="color:#b42318;">Profile completion is now required.</strong> Complete all required fields to continue using the portal.' : `Time remaining: <strong data-profile-countdown="${dueAt.toISOString()}" style="display:inline-block;padding:3px 8px;border-radius:999px;background:#f5c542;color:#173d31;">${daysLeft} days</strong>. You can save your progress and return later.`) : 'Update your staff information and save your changes.'} Fields supplied by HR are shown for reference.</p>
                <form id="staffProfileCompletionForm" style="display:grid;gap:14px;">${sectionsHtml}<p id="staffProfileCompletionMessage" style="min-height:18px;margin:0;color:#b42318;font-size:13px;"></p><button type="submit" style="width:100%;border:0;border-radius:9px;padding:13px;background:#168a4b;color:#fff;font-weight:700;cursor:pointer;">Save profile and continue</button></form>
            </div>`;
            document.body.appendChild(modal);

            modal.querySelector('#closeStaffProfileCompletion')?.addEventListener('click', () => {
                modal.remove();
                resolve(false);
            });

            modal.querySelector('form').addEventListener('submit', async (event) => {
                event.preventDefault();
                const form = event.currentTarget;
                const button = form.querySelector('button');
                const message = document.getElementById('staffProfileCompletionMessage');
                const updates = {};
                editableFields.forEach((field) => { updates[field.key] = String(form.elements[field.key]?.value || '').trim() || null; });
                button.disabled = true;
                button.textContent = 'Saving...';
                try {
                    const client = await ensureSupabaseClient();
                    const { data, error } = await client.from('staff').update(updates).eq('id', staff.id).select('*').maybeSingle();
                    if (error) throw error;
                    const savedStaff = { ...staff, ...updates, ...(data || {}) };
                    const missingRequired = editableFields.filter(field => field.required && !String(savedStaff[field.key] || '').trim());
                    if (profileRequired && !missingRequired.length && userId) {
                        const completion = await client.from('user_profiles').update({ must_complete_profile: false, profile_completed_at: new Date().toISOString() }).eq('id', userId);
                        if (completion.error) throw completion.error;
                        window.__staffProfileRequirement = null;
                    }
                    window.currentStaff = savedStaff;
                    if (missingRequired.length && isOverdue) {
                        message.textContent = `Progress saved. Complete ${missingRequired.length} remaining required field${missingRequired.length === 1 ? '' : 's'} to unlock the portal.`;
                        button.disabled = false;
                        button.textContent = 'Save profile and continue';
                        return;
                    }
                    modal.remove();
                    ensureProfileCompletionTab();
                    if (window.staffToast) window.staffToast(missingRequired.length ? 'Profile progress saved.' : 'Your profile is complete.', 'success');
                    resolve(true);
                } catch (error) {
                    console.warn('Profile completion warning:', error);
                    message.textContent = 'Unable to save these details. Please try again.';
                    button.disabled = false;
                    button.textContent = 'Save and continue';
                }
            });
        });
    }

    window.ensureStaffProfileCompletion = ensureStaffProfileCompletion;

    function ensureProfileCompletionTab() {
        document.querySelectorAll('[data-profile-completion-generated="true"]').forEach(element => element.remove());
        const requirement = window.__staffProfileRequirement;
        const actions = document.querySelector('.quick-actions-row');
        if (!actions) return;
        const action = document.createElement('a');
        action.href = '#';
        action.dataset.profileCompletionGenerated = 'true';
        action.style.setProperty('background', 'linear-gradient(135deg, #2f6654, #20483a)', 'important');
        action.style.setProperty('color', '#ffffff', 'important');
        action.style.setProperty('border-color', 'rgba(255,255,255,.16)', 'important');
        action.style.setProperty('box-shadow', '0 12px 24px rgba(15,23,42,.16)', 'important');
        action.innerHTML = `<span class="quick-symbol" aria-hidden="true" style="color:#ffffff;">&#9998;</span><span style="color:#ffffff;">Edit My Profile<small style="color:rgba(255,255,255,.82);">${requirement?.isOverdue ? 'Required now' : 'Complete your staff information'}</small></span>`;
        action.addEventListener('click', async event => {
            event.preventDefault();
            const staff = window.currentStaff || requirement?.staff || await loadProfileStaffRecord();
            await ensureStaffProfileCompletion(staff, { force: true });
        });
        actions.appendChild(action);
        ensureChangePasswordAction(actions);
        updateProfileCountdownBadges();
    }

    function ensureChangePasswordAction(actions) {
        if (!actions || actions.querySelector('[data-change-password-action]')) return;
        const action = document.createElement('a');
        action.href = '#';
        action.dataset.changePasswordAction = 'true';
        action.style.background = 'linear-gradient(135deg, #315f4b, #214536)';
        action.innerHTML = '<span class="quick-symbol" aria-hidden="true">&#128274;</span><span>Change Password<small>Update your login password</small></span>';
        action.addEventListener('click', (event) => {
            event.preventDefault();
            openChangePasswordModal();
        });
        actions.appendChild(action);
    }

    function openChangePasswordModal() {
        document.getElementById('staffChangePasswordModal')?.remove();
        const modal = document.createElement('div');
        modal.id = 'staffChangePasswordModal';
        modal.style.cssText = 'position:fixed;inset:0;z-index:11000;display:grid;place-items:center;padding:18px;background:rgba(15,42,29,.52);';
        modal.innerHTML = `<div style="width:min(100%,460px);background:#fff;border-radius:16px;box-shadow:0 24px 70px rgba(0,0,0,.24);overflow:hidden;">
            <div style="display:flex;align-items:center;justify-content:space-between;padding:18px 22px;border-bottom:1px solid #dce9e3;background:#f7fbf8;">
                <h2 style="margin:0;color:#173d31;font-size:19px;">Change Password</h2>
                <button type="button" data-password-close aria-label="Close" style="width:36px;height:36px;border:1px solid #d7e5dc;border-radius:50%;background:#fff;color:#526b5d;font-size:23px;line-height:1;cursor:pointer;">&times;</button>
            </div>
            <form id="staffChangePasswordForm" style="display:grid;gap:15px;padding:22px;">
                <p style="margin:0;color:#64796d;font-size:13px;line-height:1.55;">Enter a new password containing at least eight characters.</p>
                <label style="display:grid;gap:6px;color:#233f32;font-size:13px;font-weight:700;">New Password<input name="newPassword" type="password" minlength="8" autocomplete="new-password" required style="width:100%;box-sizing:border-box;padding:12px 13px;border:1px solid #cfded5;border-radius:9px;font-size:14px;"></label>
                <label style="display:grid;gap:6px;color:#233f32;font-size:13px;font-weight:700;">Confirm New Password<input name="confirmPassword" type="password" minlength="8" autocomplete="new-password" required style="width:100%;box-sizing:border-box;padding:12px 13px;border:1px solid #cfded5;border-radius:9px;font-size:14px;"></label>
                <p id="staffChangePasswordMessage" role="alert" style="min-height:18px;margin:0;color:#b42318;font-size:13px;"></p>
                <div style="display:flex;justify-content:flex-end;gap:10px;">
                    <button type="button" data-password-close style="padding:11px 17px;border:1px solid #cfded5;border-radius:9px;background:#fff;color:#315746;font-weight:700;cursor:pointer;">Cancel</button>
                    <button type="submit" style="padding:11px 18px;border:0;border-radius:9px;background:#168a4b;color:#fff;font-weight:700;cursor:pointer;">Update Password</button>
                </div>
            </form>
        </div>`;
        document.body.appendChild(modal);
        const close = () => modal.remove();
        modal.querySelectorAll('[data-password-close]').forEach(button => button.addEventListener('click', close));
        modal.querySelector('form').addEventListener('submit', async (event) => {
            event.preventDefault();
            const form = event.currentTarget;
            const newPassword = String(form.elements.newPassword.value || '');
            const confirmPassword = String(form.elements.confirmPassword.value || '');
            const message = modal.querySelector('#staffChangePasswordMessage');
            const button = form.querySelector('[type="submit"]');
            if (newPassword !== confirmPassword) {
                message.textContent = 'The passwords do not match.';
                return;
            }
            if (newPassword.length < 8) {
                message.textContent = 'Use at least eight characters.';
                return;
            }
            button.disabled = true;
            button.textContent = 'Updating...';
            message.textContent = '';
            try {
                const client = await ensureSupabaseClient();
                if (!client) throw new Error('Unable to connect to the account service.');
                const { error } = await client.auth.updateUser({ password: newPassword });
                if (error) throw error;
                const { data: { session } } = await client.auth.getSession();
                if (session?.user?.id) {
                    await client.from('user_profiles').update({ must_change_password: false, password_changed_at: new Date().toISOString() }).eq('id', session.user.id);
                }
                close();
                showStaffSuccessModal('Your login password has been changed successfully.', 'Password Updated');
            } catch (error) {
                console.warn('Staff password update warning:', error);
                message.textContent = /recent login|credential.*old|requires-recent-login/i.test(String(error?.message || ''))
                    ? 'For security, log out, sign in again, and retry immediately.'
                    : (error?.message || 'Unable to change your password.');
                button.disabled = false;
                button.textContent = 'Update Password';
            }
        });
    }

    function updateProfileCountdownBadges() {
        document.querySelectorAll('[data-profile-countdown]').forEach(badge => {
            const remaining = new Date(badge.dataset.profileCountdown).getTime() - Date.now();
            if (!Number.isFinite(remaining) || remaining <= 0) {
                badge.textContent = 'Required';
                badge.style.background = '#b42318';
                badge.style.color = '#fff';
                return;
            }
            const totalSeconds = Math.floor(remaining / 1000);
            const days = Math.floor(totalSeconds / 86400);
            const hours = Math.floor((totalSeconds % 86400) / 3600);
            const minutes = Math.floor((totalSeconds % 3600) / 60);
            const seconds = totalSeconds % 60;
            badge.textContent = `${days}d ${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
        });
    }
    setInterval(updateProfileCountdownBadges, 1000);

    async function loadStaffNotificationCount() {
        try {
            const client = await ensureSupabaseClient();
            const staff = await loadProfileStaffRecord();
            const email = String(window.userEmail || staff?.email || '').trim().toLowerCase();
            if (!client || !email) return;
            const { count, error } = await client
                .from('notifications')
                .select('*', { count: 'exact', head: true })
                .eq('recipient_email', email)
                .eq('is_read', false);
            if (error) throw error;
            updateStaffNotificationBadges(count || 0);
        } catch (error) {
            console.warn('Staff notification count warning:', error);
        }
    }

    function bindStaffNotificationTriggers() {
        if (document.body.classList.contains('staff-dashboard-reference')) return;
        const triggers = document.querySelectorAll('[data-staff-notifications-trigger]');
        triggers.forEach((trigger) => {
            if (trigger.dataset.staffNotificationsBound === 'true') return;
            trigger.dataset.staffNotificationsBound = 'true';
            trigger.addEventListener('click', openStaffNotificationsModal);
        });
        loadStaffNotificationCount();
    }

    function ensureDevelopmentTabs() {
        document.querySelectorAll('.ref-top-links, .leave-ref-links, nav.sidebar .ref-side-nav').forEach((nav) => {
            ['Test', 'LMS'].forEach((label) => {
                let link = nav.querySelector(`[data-development-tab="${label}"]`);
                if (!link) {
                    link = document.createElement('a');
                    link.href = '#';
                    link.dataset.developmentTab = label;
                    link.textContent = label;
                    if (nav.matches('ul')) {
                        const item = document.createElement('li');
                        item.className = 'ref-side-nav__item';
                        link.className = 'ref-side-link';
                        item.appendChild(link);
                        nav.appendChild(item);
                    } else {
                        nav.appendChild(link);
                    }
                }
                if (link.dataset.developmentBound) return;
                link.dataset.developmentBound = 'true';
                link.addEventListener('click', (event) => {
                    event.preventDefault();
                    document.body.classList.remove('sidebar-open');
                    document.querySelectorAll('.menu-button-ref, .sidebar-toggle-btn').forEach(button => button.setAttribute('aria-expanded', 'false'));
                    window.alert(`${label}: Under development`);
                });
            });
        });
    }

    // ============= RENDER FUNCTION =============

    async function render() {
        ensureDevelopmentTabs();
        const dashboardContainer = document.querySelector('.dashboard-container');
        const referenceShell = document.querySelector('.staff-reference-shell');
        dashboardContainer?.classList.add('modern');
        dashboardContainer?.classList.remove('rail-nav');
        if (referenceShell) referenceShell.classList.add('staff-ref-sidebar-shell');
        document.body.classList.add('staff-ref-sidebar-shell');
        ensureMissionVisionPanel();
        loadMissionVisionPanel();
        ensureStaffTopNavBadges();

        try {
            const staff = await loadProfileStaffRecord();
            installReportingLineWorkflowGate();
            if (staff) await ensureStaffProfileCompletion(staff);
        } catch (error) {
            console.warn('Mandatory profile completion warning:', error);
        }

        const sidebar = document.querySelector('nav.sidebar');
        const active = getActivePage();
        const { canSeeSupervisorTab, isHrUser } = await getCurrentStaffAccess();
        ensureHrViewSwitch(isHrUser);
        if (!sidebar) {
            ensureProfileCompletionTab();
            ensureProfileModal();
            bindProfileTriggers();
            bindLeaveOverviewTriggers();
            bindPayslipTriggers();
            bindPerformanceTriggers();
            bindKpiOverviewTriggers();
            bindDepositMobilizationTriggers();
            bindStaffNotificationTriggers();
            ensureMobileToggle(null);
            setSupervisorNavVisible(canSeeSupervisorTab);
            bindSupervisorApprovalsTriggers();
            loadSupervisorPendingBadge();
            loadStaffPortalBadges();
            loadStaffNotificationCount();
            setTimeout(loadSupervisorPendingBadge, 1200);
            setTimeout(() => {
                loadStaffPortalBadges();
                loadStaffNotificationCount();
            }, 1200);
            setInterval(() => {
                if (document.hidden) return;
                loadSupervisorPendingBadge();
                loadStaffPortalBadges();
                loadStaffNotificationCount();
            }, 10000);
            document.addEventListener('visibilitychange', () => { if (!document.hidden) scheduleStaffBadgeRefresh(); });
            window.addEventListener('focus', scheduleStaffBadgeRefresh);
            setupStaffBadgeRealtime();
            ensureResponsiveTables();
            ensureMobileInputZoomGuard();
            ensureAIAssistant();
            ensureHrViewSwitch(isHrUser);
            document.dispatchEvent(new Event('dashboard-nav-ready'));
            return;
        }

        markViewedIfOnPage(active);
        sidebar.innerHTML = `
            <div class="ref-brand"><span class="hr-brand-identity"><span class="hr-brand-monogram" aria-hidden="true">HR</span><span class="hr-brand-label">CMBank HRIS</span></span><span class="sr-only">Staff Portal</span>
            </div>

            <ul class="ref-side-nav nav-menu">
                ${navItem('staff-dashboard.html', '&#8962;', 'Dashboard', active)}
                <li class="ref-side-nav__item">
                    <a class="ref-side-link" href="#" id="viewProfile" title="My Profile">
                        <span class="icon">&#128100;</span>
                        <span>My Profile</span>
                    </a>
                </li>
                ${navItem('staff-leave.html', '&#9992;', 'Leave', active, 'badgeStaffLeave')}
                    ${navItem('#', '&#128196;', 'Payslip', active, 'badgeStaffPayslip')}
                    ${navItem('#', '&#128221;', 'Performance', active, 'badgeStaffAppraisal')}
                    ${navItem('staff-deposits.html', '&#8358;', 'Deposit Mobilization', active, 'badgeStaffDeposit')}
                ${canSeeSupervisorTab ? `
                <li class="ref-side-nav__item ${active === 'staff-approvals.html' ? 'active' : ''}" id="navSupervisorApprovals">
                    <a class="ref-side-link ${active === 'staff-approvals.html' ? 'active' : ''}" href="staff-approvals.html" data-supervisor-nav title="Approvals">
                        <span class="icon">&#9989;</span>
                        <span>Approvals</span>
                        <span class="nav-badge" id="badgeSupervisorApprovals" style="display:none;">0</span>
                    </a>
                </li>` : ''}
            </ul>

            <div class="ref-help-card sidebar-footer">
                <div class="ref-help-illustration">&#128587;</div>
                <h3>Need Help?</h3>
                <p>Our support team is here to help you.</p>
                <div class="ref-help-actions">
                    <a href="#" id="contactSupport">Contact Support</a>
                    <a href="#" id="logout">Logout</a>
                </div>
            </div>
        `;
        ensureProfileCompletionTab();
        ensureHrViewSwitch(isHrUser);
        document.dispatchEvent(new Event('dashboard-nav-ready'));

        loadSupervisorPendingBadge();
        loadStaffPortalBadges();
        loadStaffNotificationCount();
        setTimeout(() => {
            loadSupervisorPendingBadge();
            loadStaffPortalBadges();
            loadStaffNotificationCount();
        }, 1200);
        setInterval(() => {
            if (document.hidden) return;
            loadSupervisorPendingBadge();
            loadStaffPortalBadges();
            loadStaffNotificationCount();
        }, 10000);
        document.addEventListener('visibilitychange', () => { if (!document.hidden) scheduleStaffBadgeRefresh(); });
        window.addEventListener('focus', scheduleStaffBadgeRefresh);
        setupStaffBadgeRealtime();
        ensureProfileModal();
        bindProfileTriggers();
        bindLeaveOverviewTriggers();
        bindPayslipTriggers();
        bindPerformanceTriggers();
        bindKpiOverviewTriggers();
        bindDepositMobilizationTriggers();
        bindSupervisorApprovalsTriggers();
        bindStaffNotificationTriggers();
        bindLogout();
        ensureDevelopmentTabs();
        ensureMobileToggle(sidebar);
        ensureResponsiveTables();
        ensureMobileInputZoomGuard();
        ensureAIAssistant();
    }

    function ensureAIAssistant() {
        if (window.__staffAiAssistantInit) return;
        window.__staffAiAssistantInit = true;

        const start = async () => {
            try {
                if (window.HRHubAIAssistant) {
                    await window.HRHubAIAssistant.init({ portal: 'staff' });
                }
            } catch (e) {
                console.warn('Staff AI assistant init warning:', e);
            }
        };

        if (window.HRHubAIAssistant) {
            start();
            return;
        }

        const existing = document.querySelector('script[data-ai-assistant="1"]');
        if (existing) {
            existing.addEventListener('load', start, { once: true });
            return;
        }

        const script = document.createElement('script');
        script.src = '../js/ai-assistant.js?v=20260713d';
        script.dataset.aiAssistant = '1';
        script.onload = start;
        script.onerror = () => console.warn('AI assistant script failed to load.');
        document.head.appendChild(script);
    }

    // Attach click handlers to open certain pages inside a modal iframe
    function ensureInlinePageModal() {
        let modal = document.getElementById('inlinePageModal');
        if (modal) return modal;
        modal = document.createElement('div');
        modal.id = 'inlinePageModal';
        modal.className = 'modal';
        modal.innerHTML = `
            <div class="modal-content">
                <div class="modal-header">
                    <h2 id="inlinePageModalTitle">Page</h2>
                    <span class="close-modal" data-close="inlinePageModal">&times;</span>
                </div>
                <div class="modal-body" style="padding:0;">
                    <iframe id="inlinePageModalFrame" src="" style="width:100%;height:min(78vh,720px);border:0;border-bottom-left-radius:8px;border-bottom-right-radius:8px;"></iframe>
                </div>
            </div>
        `;
        document.body.appendChild(modal);
        bindSimpleModalClose(modal);
        return modal;
    }

    function openInlinePageModal(url, title) {
        const modal = ensureInlinePageModal();
        const frame = modal.querySelector('#inlinePageModalFrame');
        const titleEl = modal.querySelector('#inlinePageModalTitle');
        if (titleEl) titleEl.textContent = title || 'Page';
        openModalBox(modal);
        if (window.uiModalSpinner?.show) window.uiModalSpinner.show(modal, `Loading ${title || 'page'}...`);
        if (frame) {
            frame.onload = () => {
                try { window.uiModalSpinner?.hide?.(modal); } catch {}
            };
            frame.onerror = () => {
                try { window.uiModalSpinner?.hide?.(modal); } catch {}
            };
            frame.src = url;
        }
    }

    function ensureKpiWorkspaceModal() {
        let modal = document.getElementById('kpiWorkspaceModal');
        if (modal) return modal;

        modal = document.createElement('div');
        modal.id = 'kpiWorkspaceModal';
        modal.className = 'modal';
        modal.innerHTML = `
            <div class="modal-content modal-lg kpi-workspace-modal-shell">
                <div class="modal-header">
                    <h2>KPI</h2>
                    <span class="close-modal" data-close="kpiWorkspaceModal">&times;</span>
                </div>
                <div class="modal-body kpi-workspace-modal-body" id="kpiWorkspaceModalBody">
                    <div class="loading-message">Loading KPI workspace...</div>
                </div>
            </div>
        `;
        document.body.appendChild(modal);
        bindSimpleModalClose(modal);
        return modal;
    }

    async function loadKpiWorkspaceIntoModal(modal) {
        const body = modal.querySelector('#kpiWorkspaceModalBody');
        if (!body) return;

        if (!body.dataset.loaded) {
            body.innerHTML = '<div class="loading-message">Loading KPI workspace...</div>';
            const response = await fetch('staff-kpi.html?embedded=1', { cache: 'no-store' });
            if (!response.ok) throw new Error('Unable to load KPI workspace.');
            const html = await response.text();
            const parsed = new DOMParser().parseFromString(html, 'text/html');

            parsed.querySelectorAll('style').forEach((style, index) => {
                const styleId = `embeddedKpiWorkspaceStyle${index}`;
                if (document.getElementById(styleId)) return;
                const clone = document.createElement('style');
                clone.id = styleId;
                clone.textContent = style.textContent || '';
                document.head.appendChild(clone);
            });

            const mainContent = parsed.querySelector('main.main-content');
            body.innerHTML = mainContent ? mainContent.innerHTML : '<div class="empty-panel-note">KPI workspace could not be loaded.</div>';

            if (!document.getElementById('kpiTemplateModal')) {
                const templateModal = parsed.querySelector('#kpiTemplateModal');
                if (templateModal) document.body.appendChild(document.importNode(templateModal, true));
            }

            if (!document.getElementById('teamKpiDetailModal')) {
                const detailModal = parsed.querySelector('#teamKpiDetailModal');
                if (detailModal) document.body.appendChild(document.importNode(detailModal, true));
            }

            if (!document.getElementById('teamKpiProjectModal')) {
                const projectModal = parsed.querySelector('#teamKpiProjectModal');
                if (projectModal) document.body.appendChild(document.importNode(projectModal, true));
            }

            body.dataset.loaded = 'true';
        }

        window.__deferStaffKpiInit = true;
        const dependencies = [];
        if (!window.staffBootstrap) dependencies.push(loadScriptOnce('staff-common.js?v=20261017-five-point-ratings', 'staff-common'));
        if (!window.AppDialog) dependencies.push(loadScriptOnce('../js/app-dialogs.js?v=20260711a', 'app-dialogs'));
        if (!window.HRHubKpi) dependencies.push(loadScriptOnce('../js/kpi-core.js?v=20261017-five-point-ratings', 'kpi-core'));
        if (dependencies.length) await Promise.all(dependencies);

        if (!window.HRHubStaffKpi?.init) {
            await loadScriptOnce('staff-kpi.js?v=20261017-five-point-ratings', 'staff-kpi-workspace-20260923-separate-deposits');
        }
        if (!window.HRHubStaffKpi?.init) throw new Error('KPI workspace script did not load.');
        await window.HRHubStaffKpi.init();
    }

    async function openKpiWorkspaceModal(event) {
        if (event) event.preventDefault();
        const modal = ensureKpiWorkspaceModal();
        openModalBox(modal);
        try {
            if (window.uiModalSpinner?.show) window.uiModalSpinner.show(modal, 'Loading KPI workspace...');
            await loadKpiWorkspaceIntoModal(modal);
        } catch (error) {
            console.error('KPI workspace modal error:', error);
            const body = modal.querySelector('#kpiWorkspaceModalBody');
            if (body) body.innerHTML = `<div class="empty-panel-note" style="color:#b42318;">Unable to load KPI workspace.<br>${escapeHtml(error.message || error)}</div>`;
            if (window.staffShowError) window.staffShowError(error.message || 'Unable to load KPI workspace.');
        } finally {
            try { window.uiModalSpinner?.hide?.(modal); } catch {}
        }
    }

    window.openKpiWorkspaceModal = openKpiWorkspaceModal;
    // The dashboard Pending card uses these public entry points so it opens the
    // current staff workspaces rather than the retired dashboard modals.
    window.openStaffLeaveOverview = openLeaveOverviewModal;
    window.openStaffPayslipOverview = openPayslipOverviewModal;
    window.openStaffPerformanceOverview = openPerformanceOverviewModal;

    function bindKpiOverviewTriggers() {
        if (getActivePage() === 'staff-kpi.html') return;

        document.querySelectorAll('[data-kpi-workspace-modal]').forEach((el) => {
            if (!el || el.dataset.kpiWorkspaceBound === 'true') return;
            el.dataset.kpiWorkspaceBound = 'true';
            el.addEventListener('click', openKpiWorkspaceModal);
        });

        if (document.body.classList.contains('staff-dashboard-reference')) return;
        document.querySelectorAll('[data-kpi-overview-trigger]').forEach((el) => {
            if (!el || el.dataset.kpiOverviewBound === 'true') return;
            el.dataset.kpiOverviewBound = 'true';
            el.addEventListener('click', (event) => {
                event.preventDefault();
                openInlinePageModal('staff-kpi.html?embedded=1', 'KPI');
            });
        });
    }

    function ensureDepositMobilizationModal() {
        let modal = document.getElementById('depositMobilizationModal');
        if (modal) return modal;

        modal = document.createElement('div');
        modal.id = 'depositMobilizationModal';
        modal.className = 'modal';
        modal.innerHTML = `
            <div class="modal-content deposit-mobilization-shell">
                <div class="modal-header">
                    <h2>Deposit Mobilization</h2>
                    <span class="close-modal" data-close="depositMobilizationModal">&times;</span>
                </div>
                <div class="modal-body deposit-modal-body">
                    <section class="deposit-title-row">
                        <div>
                            <h1>Deposit Mobilization</h1>
                            <p>Register customers, record deposits and withdrawals, and update deposit KPI progress by net mobilized value.</p>
                        </div>
                        <div class="deposit-title-actions">
                            <button type="button" class="deposit-button deposit-title-button" data-add-deposit-customer>Add Customer</button>
                            <div class="deposit-kpi-sync" id="depositKpiSyncStatus">KPI sync loading...</div>
                        </div>
                    </section>

                    <section class="deposit-setup-card" id="depositSetupNotice">
                        <strong>Deposit tables are not ready yet.</strong>
                        <p>Deposit records are unavailable. Please contact HR.</p>
                    </section>

                    <section class="deposit-tabs" role="tablist" aria-label="Deposit mobilization sections">
                        <button type="button" class="deposit-tab is-active" data-deposit-tab="overview">Overview</button>
                        <button type="button" class="deposit-tab" data-deposit-tab="customers">Customer</button>
                        <button type="button" class="deposit-tab" data-deposit-tab="transaction">Transaction</button>
                        <button type="button" class="deposit-tab" data-deposit-tab="records">Records</button>
                    </section>

                    <section class="deposit-tab-panels">
                        <section class="deposit-tab-panel is-active" data-deposit-tab-panel="overview">
                            <section class="deposit-summary-grid" aria-label="Deposit summary">
                                <article class="deposit-stat-card"><span>Customers</span><strong id="depositCustomerCount">0</strong></article>
                                <article class="deposit-stat-card"><span>Gross Deposits</span><strong id="depositGrossTotal">NGN 0</strong></article>
                                <article class="deposit-stat-card"><span>Withdrawals</span><strong id="depositWithdrawalTotal">NGN 0</strong></article>
                                <article class="deposit-stat-card"><span>Net Mobilized</span><strong id="depositNetTotal">NGN 0</strong></article>
                            </section>

                            <article class="deposit-panel">
                                <h2 class="deposit-section-title">HR Assigned Deposit Targets</h2>
                                <div class="deposit-target-grid" id="depositKpiTargetGrid">
                                    <div class="deposit-empty">Loading HR-assigned deposit targets...</div>
                                </div>
                            </article>

                            <article class="deposit-panel">
                                <h2 class="deposit-section-title">Recent Transactions</h2>
                                <div class="transaction-list" id="depositTransactionList">
                                    <div class="deposit-empty">Loading transactions...</div>
                                </div>
                            </article>
                        </section>

                        <section class="deposit-tab-panel" data-deposit-tab-panel="customers">
                            <section class="deposit-customers-section">
                                <article class="deposit-panel" hidden>
                                    <h2>Add Customer</h2>
                                    <form class="deposit-form" id="depositCustomerForm">
                                        <div class="deposit-field">
                                            <label for="customerName">Customer name</label>
                                            <input id="customerName" name="customerName" autocomplete="off" required>
                                        </div>
                                        <div class="deposit-field">
                                            <label for="customerPhone">Phone</label>
                                            <input id="customerPhone" name="customerPhone" autocomplete="off">
                                        </div>
                                        <div class="deposit-field">
                                            <label for="customerAccountNumber">Account number</label>
                                            <input id="customerAccountNumber" name="customerAccountNumber" autocomplete="off">
                                        </div>
                                        <div class="deposit-field">
                                            <label for="customerDetails">Details</label>
                                            <textarea id="customerDetails" name="customerDetails"></textarea>
                                        </div>
                                        <button class="deposit-button" type="submit">Save Customer</button>
                                    </form>
                                </article>

                                <article class="deposit-panel">
                                    <div class="deposit-customers-heading">
                                        <h2 class="deposit-section-title">Customers</h2>
                                        <button type="button" class="deposit-button" data-add-deposit-customer>Add Customer</button>
                                    </div>
                                    <div class="customer-grid" id="depositCustomerGrid">
                                        <div class="deposit-empty">Loading customers...</div>
                                    </div>
                                </article>
                            </section>
                        </section>

                        <section class="deposit-tab-panel" data-deposit-tab-panel="transaction">
                            <article class="deposit-panel">
                                <h2>Add Deposit / Withdrawal</h2>
                                <form class="deposit-form" id="depositTransactionForm">
                                    <div class="deposit-field">
                                        <label for="transactionCustomer">Customer</label>
                                        <select id="transactionCustomer" name="transactionCustomer" required></select>
                                    </div>
                                    <div class="deposit-field">
                                        <label for="transactionKpiTarget">HR-assigned deposit target</label>
                                        <select id="transactionKpiTarget" name="transactionKpiTarget" required></select>
                                    </div>
                                    <div class="deposit-two">
                                        <div class="deposit-field">
                                            <label for="transactionType">Type</label>
                                            <select id="transactionType" name="transactionType">
                                                <option value="deposit">Deposit</option>
                                                <option value="withdrawal">Withdrawal</option>
                                            </select>
                                        </div>
                                        <div class="deposit-field">
                                            <label for="transactionAmount">Amount</label>
                                            <input id="transactionAmount" name="transactionAmount" type="number" min="1" step="0.01" required>
                                        </div>
                                    </div>
                                    <div class="deposit-field">
                                        <label for="transactionDate">Date</label>
                                        <input id="transactionDate" name="transactionDate" type="date" required>
                                    </div>
                                    <div class="deposit-field">
                                        <label for="transactionDetails">Details</label>
                                        <textarea id="transactionDetails" name="transactionDetails"></textarea>
                                    </div>
                                    <button class="deposit-button" type="submit">Save Transaction</button>
                                </form>
                            </article>
                        </section>

                        <section class="deposit-tab-panel" data-deposit-tab-panel="records">
                            <article class="deposit-panel">
                                <div class="deposit-records-head">
                                    <h2 class="deposit-section-title" id="depositCustomerRecordTitle">All Customer Records</h2>
                                    <button type="button" class="text-button" data-clear-customer-records>Show All Records</button>
                                </div>
                                <div class="transaction-list deposit-record-list" id="depositCustomerRecordList">
                                    <div class="deposit-empty">Select a customer to view deposit and withdrawal records.</div>
                                </div>
                            </article>
                        </section>
                    </section>
                </div>
            </div>
        `;
        document.body.appendChild(modal);
        bindSimpleModalClose(modal);
        return modal;
    }

    async function openDepositMobilizationModal(event) {
        if (event) event.preventDefault();
        const modal = ensureDepositMobilizationModal();
        openModalBox(modal);
        try {
            if (window.uiModalSpinner?.show) window.uiModalSpinner.show(modal, 'Loading deposit mobilization...');
            const body = modal.querySelector('.deposit-modal-body');
            const staff = await loadProfileStaffRecord();
            await loadScriptOnce('staff-deposits.js?v=20260923-separate-deposits', 'staff-deposits-20260923-separate-deposits');
            if (!window.HRHubDepositMobilization?.init) throw new Error('Deposit mobilization module did not load.');
            await window.HRHubDepositMobilization.init({ root: modal, staff, useBootstrap: false });
            body?.classList.remove('is-loading');
        } catch (error) {
            console.error('Deposit mobilization modal error:', error);
            if (window.staffShowError) window.staffShowError(error.message || 'Unable to load deposit mobilization.');
        } finally {
            try { window.uiModalSpinner?.hide?.(modal); } catch {}
        }
    }

    function bindDepositMobilizationTriggers() {
        if (getActivePage() === 'staff-deposits.html') return;
        const triggers = document.querySelectorAll([
            '[data-deposit-trigger]',
            '.ref-top-links a[href="staff-deposits.html"]',
            '.quick-actions-row a[href="staff-deposits.html"]',
            '.ref-side-link[href="staff-deposits.html"]'
        ].join(','));

        triggers.forEach((el) => {
            if (!el || el.dataset.depositModalBound === 'true') return;
            el.dataset.depositModalBound = 'true';
            el.addEventListener('click', openDepositMobilizationModal);
        });
    }

    function ensureSupervisorReviewModal() {
        let modal = document.getElementById('reviewModal');
        if (modal) return modal;

        modal = document.createElement('div');
        modal.id = 'reviewModal';
        modal.className = 'modal';
        modal.setAttribute('role', 'dialog');
        modal.setAttribute('aria-modal', 'true');
        modal.setAttribute('aria-labelledby', 'reviewModalTitle');
        modal.innerHTML = `
            <div class="modal-content modal-lg">
                <div class="modal-header">
                    <div class="review-head">
                        <span class="review-head-icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M9 4h6a1 1 0 0 1 1 1v1H8V5a1 1 0 0 1 1-1z"/><path d="M8 6H6.5A1.5 1.5 0 0 0 5 7.5v11A1.5 1.5 0 0 0 6.5 20h11a1.5 1.5 0 0 0 1.5-1.5v-11A1.5 1.5 0 0 0 17.5 6H16"/><path d="M9 13.2l2.1 2.1L15.2 11"/></svg></span>
                        <div class="review-head-text"><h2 id="reviewModalTitle">Appraisal Review</h2><p>Supervisor assessment &middot; rate each item, then submit to HR</p></div>
                    </div>
                    <button type="button" class="close-modal" data-close="reviewModal" aria-label="Close review">&times;</button>
                </div>
                <div class="modal-body">
                    <section class="review-summary" aria-label="Employee summary"><div id="reviewEmployeeInfo" class="muted">Loading...</div></section>
                    <form id="supervisorReviewForm">
                        <input type="hidden" id="reviewAppraisalId">
                        <div id="supervisorReviewLayout"><p class="muted">Loading...</p></div>
                        <section class="review-overall">
                            <div class="review-overall-head"><span class="review-overall-title" id="reviewOverallLabel">Overall comments</span><span class="review-optional">Optional</span></div>
                            <p class="review-overall-hint">Summarise the employee's performance for this cycle. Your comments are included when you submit to HR.</p>
                            <textarea id="supervisorOverallComments" class="form-control" rows="4" aria-labelledby="reviewOverallLabel" placeholder="Add overall feedback, strengths and areas for development."></textarea>
                        </section>
                    </form>
                </div>
                <div class="review-footer">
                    <div class="review-progress" aria-live="polite">
                        <div class="review-progress-text"><strong id="reviewProgressCount">0 / 0</strong><span>ratings completed</span></div>
                        <div class="review-progress-track"><i id="reviewProgressBar"></i></div>
                    </div>
                    <div class="review-actions">
                        <button type="button" class="btn review-btn-ghost" data-close="reviewModal">Cancel</button>
                        <button type="button" class="btn review-btn-ghost"                         id="returnSupervisorReviewBtn">Return to Staff for Modification</button>
                                                <button type="submit" form="supervisorReviewForm" class="btn btn-primary" id="submitSupervisorReviewBtn">Submit</button>
                    </div>
                </div>
            </div>
        `;
        document.body.appendChild(modal);
        bindSimpleModalClose(modal);
        return modal;
    }

    function ensureSupervisorApprovalsModal() {
        let modal = document.getElementById('supervisorApprovalsModal');
        if (modal) return modal;

        modal = document.createElement('div');
        modal.id = 'supervisorApprovalsModal';
        modal.className = 'modal';
        modal.innerHTML = `
            <div class="modal-content supervisor-approvals-shell">
                <div class="modal-header">
                    <h2>Approvals</h2>
                    <span class="close-modal" data-close="supervisorApprovalsModal">&times;</span>
                </div>
                <div class="modal-body">
                    <section class="supervisor-approvals-panel">
                        <div class="supervisor-approvals-toolbar">
                            <div>
                                <h3>Pending Approvals</h3>
                                <p>Review leave, appraisal, and KPI submissions from your direct reports.</p>
                            </div>
                            <button class="btn btn-secondary" id="refreshBtn" type="button">Refresh</button>
                        </div>

                        <div class="approvals-table-anchor" hidden></div>

                        <div id="leaveTab" class="tab-content active">
                            <div class="approval-panel card">
                                <div class="section-header"><h2>Leave Requests Awaiting Your Approval</h2></div>
                                <div class="table-container">
                                    <table class="data-table">
                                        <thead>
                                            <tr><th>Employee</th><th>Type</th><th>Start</th><th>End</th><th>Days</th><th>Relieving Officer</th><th>Reason</th><th>Actions</th></tr>
                                        </thead>
                                        <tbody id="leaveApprovalsBody"><tr><td colspan="8" class="loading-message">Loading...</td></tr></tbody>
                                    </table>
                                </div>
                                <p class="approval-note">Approved requests are sent to HR for final approval.</p>
                            </div>
                        </div>

                        <div id="appraisalTab" class="tab-content">
                            <div class="approval-panel card">
                                <div class="section-header"><h2>Appraisals Awaiting Your Review</h2></div>
                                <div class="table-container">
                                    <table class="data-table">
                                        <thead>
                                            <tr><th>Employee</th><th>Role</th><th>Submitted</th><th>Status</th><th>Actions</th></tr>
                                        </thead>
                                        <tbody id="appraisalApprovalsBody"><tr><td colspan="5" class="loading-message">Loading...</td></tr></tbody>
                                    </table>
                                </div>
                                <p class="approval-note">After you submit your review, it goes to HR for finalization.</p>
                            </div>
                        </div>

                        <div id="kpiTab" class="tab-content">
                            <div class="approval-panel card">
                                <div class="section-header"><h2>KPI Progress Awaiting Your Review</h2></div>
                                <div class="table-container">
                                    <table class="data-table">
                                        <thead>
                                            <tr><th>Employee</th><th>KPI</th><th>Target</th><th>Current</th><th>Progress</th><th>Period</th><th>Actions</th></tr>
                                        </thead>
                                        <tbody id="kpiApprovalsBody"><tr><td colspan="7" class="loading-message">Loading...</td></tr></tbody>
                                    </table>
                                </div>
                                <p class="approval-note">Approve in-progress KPI updates here. Completed KPI progress is submitted to HR.</p>
                            </div>
                        </div>
                    </section>
                </div>
            </div>
        `;
        document.body.appendChild(modal);
        bindSimpleModalClose(modal);
        ensureSupervisorReviewModal();
        return modal;
    }

    async function ensureSupervisorApprovalsAssets() {
        window.__deferSupervisorApprovalsInit = true;
        const tasks = [];
        if (!window.staffBootstrap) tasks.push(loadScriptOnce('staff-common.js?v=20261017-five-point-ratings', 'staff-common'));
        if (!window.AppDialog) tasks.push(loadScriptOnce('../js/app-dialogs.js?v=20260711a', 'app-dialogs'));
        if (!window.HRNotify) tasks.push(loadScriptOnce('../js/notifications.js?v=20261017-central-login', 'notifications-20260723a'));
        if (!window.HRHubKpi) tasks.push(loadScriptOnce('../js/kpi-core.js?v=20261017-five-point-ratings', 'kpi-core'));
        await Promise.all(tasks);
        if (!window.HRHubSupervisorApprovals) await loadScriptOnce('staff-approvals.js?v=20261229-staff-final-comments', 'staff-approvals-20261016f');
    }

    async function openSupervisorApprovalsModal(event) {
        if (event) event.preventDefault();
        if (getActivePage() === 'staff-approvals.html') return;

        const modal = ensureSupervisorApprovalsModal();
        openModalBox(modal);
        try {
            if (window.uiModalSpinner?.show) window.uiModalSpinner.show(modal, 'Loading approvals...');
            modal.querySelector('#leaveApprovalsBody').innerHTML = '<tr><td colspan="8" class="loading-message">Loading...</td></tr>';
            modal.querySelector('#appraisalApprovalsBody').innerHTML = '<tr><td colspan="5" class="loading-message">Loading...</td></tr>';
            modal.querySelector('#kpiApprovalsBody').innerHTML = '<tr><td colspan="7" class="loading-message">Loading...</td></tr>';
            await ensureSupervisorApprovalsAssets();
            if (!window.HRHubSupervisorApprovals?.init) throw new Error('Approvals module did not load.');
            const staff = await loadProfileStaffRecord();
            window.uiModalSpinner?.hide?.(modal);
            await window.HRHubSupervisorApprovals.init({ root: modal, redirectIfDenied: false, staff });
        } catch (error) {
            console.error('Approvals modal error:', error);
            modal.querySelectorAll('#leaveApprovalsBody,#appraisalApprovalsBody,#kpiApprovalsBody').forEach(body => { body.innerHTML = `<tr><td colspan="6" role="alert">${escapeHtml(error.message || 'Unable to load approvals. Close and reopen to retry.')}</td></tr>`; });
            if (window.staffShowError) window.staffShowError(error.message || 'Unable to load approvals.');
        } finally {
            try { window.uiModalSpinner?.hide?.(modal); } catch {}
        }
    }

    function bindSupervisorApprovalsTriggers() {
        if (getActivePage() === 'staff-approvals.html') return;
        document.querySelectorAll('[data-supervisor-nav]').forEach((el) => {
            if (!el || el.dataset.supervisorModalBound === 'true') return;
            el.dataset.supervisorModalBound = 'true';
            el.addEventListener('click', openSupervisorApprovalsModal);
        });
    }

    function restoreSupervisorApprovalsModal() {
        if (getActivePage() === 'staff-approvals.html') return;
        try {
            const key = `staff-approvals-open:${location.pathname}`;
            const wasOpen = sessionStorage.getItem(key) === '1';
            sessionStorage.removeItem(key);
            const navigation = performance.getEntriesByType('navigation')[0];
            const isReload = navigation ? navigation.type === 'reload' : performance.navigation?.type === 1;
            if (wasOpen && isReload) {
                openSupervisorApprovalsModal();
            }
        } catch {}
    }

    window.addEventListener('pagehide', () => {
        const key = `staff-approvals-open:${location.pathname}`;
        const modal = document.getElementById('supervisorApprovalsModal');
        try {
            if (modal?.classList.contains('is-open')) sessionStorage.setItem(key, '1');
            else sessionStorage.removeItem(key);
        } catch {}
    });

    function attachInlinePageHandlers() {
        const sidebarEl = document.querySelector('nav.sidebar');
        if (!sidebarEl) return;
        const findNavLink = (label) => Array.from(sidebarEl.querySelectorAll('.ref-side-link')).find(a => (a.textContent || '').trim() === label);
        const payslipLink = findNavLink('Payslip');
        if (payslipLink) {
            payslipLink.addEventListener('click', (e) => {
                e.preventDefault();
                openPayslipOverviewModal(e);
            });
        }

        const perfLink = findNavLink('Performance');
        if (perfLink) {
            perfLink.addEventListener('click', (e) => {
                e.preventDefault();
                openPerformanceOverviewModal(e);
            });
        }

        const depositLink = findNavLink('Deposit Mobilization');
        if (depositLink && depositLink.dataset.depositModalBound !== 'true') {
            depositLink.dataset.depositModalBound = 'true';
            depositLink.addEventListener('click', openDepositMobilizationModal);
        }
    }

    // Attempt to attach handlers when the sidebar is present; render() also calls ensureProfileModal/bind handlers.
    document.addEventListener('DOMContentLoaded', () => setTimeout(attachInlinePageHandlers, 120));

    function ensureResponsiveTables() {
        const scrollParents = [
            'table-container',
            'payslip-table-wrap',
            'appraisal-table-wrap',
            'leave-table-wrap',
            'approval-table-wrap',
            'leave-overview-table-wrap',
            'payslip-overview-table-wrap',
            'performance-overview-table-wrap',
            'performance-detail-table-wrap',
            'responsive-table-scroll'
        ];

        const isWrapped = (table) => {
            const parent = table.parentElement;
            return parent && scrollParents.some(className => parent.classList.contains(className));
        };

        const wrapTables = () => {
            document.querySelectorAll('main table, .modal table').forEach((table) => {
                if (!(table instanceof HTMLElement)) return;
                if (table.closest('#payslipPdf, .pdf-page, template')) return;
                if (isWrapped(table)) return;
                const parent = table.parentElement;
                if (!parent) return;
                const wrapper = document.createElement('div');
                wrapper.className = 'responsive-table-scroll';
                parent.insertBefore(wrapper, table);
                wrapper.appendChild(table);
            });
        };

        wrapTables();
        if (window.__staffResponsiveTablesObserver) return;
        window.__staffResponsiveTablesObserver = new MutationObserver(() => {
            window.clearTimeout(window.__staffResponsiveTablesTimer);
            window.__staffResponsiveTablesTimer = window.setTimeout(wrapTables, 60);
        });
        window.__staffResponsiveTablesObserver.observe(document.body, { childList: true, subtree: true });
    }

    function bindProfileTriggers() {
        const triggers = [
            ...['viewProfile', 'viewProfileSecondary', 'viewProfileMobile']
                .map((id) => document.getElementById(id))
                .filter(Boolean),
            ...document.querySelectorAll('[data-profile-trigger]')
        ];

        triggers.forEach((el) => {
            if (!el || el.dataset.profileBound === 'true') return;
            el.dataset.profileBound = 'true';
            el.addEventListener('click', openStaffProfileModal);
        });
    }

    function ensureNotificationsScript() {
        return new Promise((resolve) => {
            if (window.HRNotify) return resolve();
            const existing = document.querySelector('script[data-hr-notify="1"]');
            if (existing) {
                existing.addEventListener('load', () => resolve(), { once: true });
                return;
            }
            const script = document.createElement('script');
            script.src = '../js/notifications.js?v=20261017-central-login';
            script.dataset.hrNotify = '1';
            script.onload = () => resolve();
            script.onerror = () => resolve();
            document.head.appendChild(script);
        });
    }

    async function loadSidebarUserInfo() {
        try {
            const nameEl = document.getElementById('staffSidebarName');
            const metaEl = document.getElementById('staffSidebarMeta');
            const client = (typeof supabaseClient !== 'undefined' ? supabaseClient : window.supabaseClient);
            if (!client) return;
            await ensureNotificationsScript();

            const { data: { session } } = await client.auth.getSession();
            const email = session?.user?.email;
            if (!email) return;

            const { data: me } = await client
                .from('staff')
                .select('name, surname, other_names, full_name, first_name, last_name, email, role, organization_id, organizations(name)')
                .eq('email', email)
                .maybeSingle();

            if (!me) return;
            let orgName = me?.organizations?.name || '';
            if (!orgName && me?.organization_id) {
                const { data: org } = await client
                    .from('organizations')
                    .select('name')
                    .eq('id', me.organization_id)
                    .maybeSingle();
                orgName = org?.name || '';
            }
            if (!orgName) {
                try {
                    orgName = localStorage.getItem('org_name') || '';
                } catch {}
            }
            if (nameEl) nameEl.textContent = staffDisplayName(me, window.firebaseAuth?.currentUser);
            if (metaEl) metaEl.textContent = `${me.role || 'Staff'}${orgName ? ` · ${orgName}` : ''}`;
        } catch (e) {
            console.warn('Staff sidebar user info warning:', e);
        }
    }

    function applyBadge(id, count) {
        const targets = [
            ...document.querySelectorAll(`#${id}`),
            ...document.querySelectorAll(`[data-badge-key="${id}"]`)
        ];
        if (!targets.length) return;
        const c = Number(count || 0);
        const showZero = id === 'badgeStaffKpi' || id === 'badgeStaffDeposit';
        targets.forEach((el) => {
            el.textContent = String(c);
            el.style.display = (showZero || c > 0) ? 'inline-flex' : 'none';
            el.classList.toggle('is-hidden', !showZero && c <= 0);
        });
    }

    function getStaffBadgeKpiPeriod(now = new Date()) {
        const quarter = Math.ceil((now.getMonth() + 1) / 3);
        const year = now.getFullYear();
        const pad = (value) => String(value).padStart(2, '0');
        const startMonth = ((quarter - 1) * 3) + 1;
        const endMonth = quarter * 3;
        const endDay = new Date(year, endMonth, 0).getDate();
        return {
            periodStart: `${year}-${pad(startMonth)}-01`,
            periodEnd: `${year}-${pad(endMonth)}-${pad(endDay)}`
        };
    }

    function isDepositKpiBadgeRow(row) {
        const measurementType = String(row?.measurement_type || '').toLowerCase();
        if (measurementType) return measurementType === 'deposits';
        const name = String(row?.parameter_name || '').toLowerCase();
        return /(deposit|mobiliz|mobilis|savings|liability)/.test(name);
    }

    async function loadStaffKpiBadgeCount(client, staffId) {
        const period = getStaffBadgeKpiPeriod();
        const baseSelect = 'id, status, measurement_type, parameter_name, period_start, period_end';
        const { data: periodRows, error } = await client
            .from('staff_kpi_progress')
            .select(baseSelect)
            .eq('staff_id', staffId)
            .lte('period_start', period.periodEnd)
            .gte('period_end', period.periodStart);

        if (error) throw error;

        const visiblePeriodRows = (periodRows || []).filter(row => !isDepositKpiBadgeRow(row));
        if (visiblePeriodRows.length) return visiblePeriodRows.length;

        const { data: activeRows, error: activeError } = await client
            .from('staff_kpi_progress')
            .select(baseSelect)
            .eq('staff_id', staffId)
            .order('created_at', { ascending: false });

        if (activeError) throw activeError;

        return (activeRows || []).filter(row => {
            if (isDepositKpiBadgeRow(row)) return false;
            const status = String(row.status || 'active').toLowerCase();
            return !['achieved', 'missed', 'closed', 'cancelled'].includes(status);
        }).length;
    }

    async function loadStaffDepositBadgeCount(client, staffId) {
        const period = getStaffBadgeKpiPeriod();
        const baseSelect = 'id, status, measurement_type, parameter_name, period_start, period_end';
        const { data: periodRows, error } = await client
            .from('staff_kpi_progress')
            .select(baseSelect)
            .eq('staff_id', staffId)
            .lte('period_start', period.periodEnd)
            .gte('period_end', period.periodStart);

        if (error) throw error;

        const visiblePeriodRows = (periodRows || []).filter(isDepositKpiBadgeRow);
        if (visiblePeriodRows.length) return visiblePeriodRows.length;

        const { data: activeRows, error: activeError } = await client
            .from('staff_kpi_progress')
            .select(baseSelect)
            .eq('staff_id', staffId)
            .order('created_at', { ascending: false });

        if (activeError) throw activeError;

        return (activeRows || []).filter(row => {
            if (!isDepositKpiBadgeRow(row)) return false;
            const status = String(row.status || 'active').toLowerCase();
            return !['achieved', 'missed', 'closed', 'cancelled'].includes(status);
        }).length;
    }

    function setSupervisorNavVisible(visible) {
        const items = [
            ...document.querySelectorAll('[data-supervisor-nav]'),
            ...document.querySelectorAll('#navSupervisorApprovals')
        ];
        items.forEach((el) => {
            el.hidden = !visible;
            el.style.display = visible ? '' : 'none';
        });
    }

    function markViewedIfOnPage(activePage) {
        try {
            const page = String(activePage || '').toLowerCase();
            const nowIso = new Date().toISOString();
            if (page === 'staff-leave.html') localStorage.setItem('staff_leave_last_seen_at', nowIso);
            if (page === 'staff-payslips.html') localStorage.setItem('staff_payslip_last_seen_at', nowIso);
        } catch {}
    }

    async function loadSupervisorPendingBadge() {
        try {
            const client = await ensureSupabaseClient();
            if (!client) return;
            const { data: { session } } = await client.auth.getSession();
            const email = session?.user?.email;
            if (!email) return;

            const { data: me } = await client
                .from('staff')
                .select('id, level')
                .ilike('email', email)
                .maybeSingle();
            const myId = me?.id;
            const level = Number(String(me?.level ?? 1).match(/\d+/)?.[0] || 1);

            if (!myId || level <= 1) {
                setSupervisorNavVisible(false);
                applyBadge('badgeSupervisorApprovals', 0);
                return;
            }

            const { data: supervisees } = await client
                .from('staff')
                .select('id')
                .eq('supervisor_id', myId);
            const superviseeIds = (supervisees || []).map(row => row.id).filter(Boolean);

            if (!superviseeIds.length) {
                setSupervisorNavVisible(true);
                applyBadge('badgeSupervisorApprovals', 0);
                return;
            }

            setSupervisorNavVisible(true);

            const [{ data: leaveRows }, { data: appraisalRows }, kpiResult] = await Promise.all([
                client.from('leave_requests').select('id').eq('supervisor_id', myId).eq('status', 'pending_supervisor'),
                client.from('appraisals').select('id').eq('supervisor_id', myId).eq('status', 'submitted'),
                superviseeIds.length
                    ? client.from('staff_kpi_progress').select('id, measurement_type, parameter_name').in('staff_id', superviseeIds).in('status', ['pending_supervisor', 'submitted'])
                    : Promise.resolve({ data: [] })
            ]);

            const kpiApprovalCount = Number((kpiResult?.data || []).filter(row => !isDepositKpiBadgeRow(row)).length);
            const count = Number((leaveRows || []).length) + Number((appraisalRows || []).length) + kpiApprovalCount;
            applyBadge('badgeSupervisorApprovals', count);
        } catch (e) {
            console.warn('Supervisor badge warning:', e);
        }
    }

    async function loadStaffPortalBadges() {
        try {
            const client = await ensureSupabaseClient();
            if (!client) return;
            const { data: { session } } = await client.auth.getSession();
            const email = session?.user?.email;
            if (!email) return;

            const { data: me } = await client
                .from('staff')
                .select('id')
                .eq('email', email)
                .maybeSingle();
            const myId = me?.id;
            if (!myId) return;

            const now = new Date();
            const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1).toISOString().slice(0, 10);
            const endOfMonth = new Date(now.getFullYear(), now.getMonth() + 1, 1).toISOString().slice(0, 10);
            const month = now.getMonth() + 1;
            const year = now.getFullYear();

            const badgeResults = await Promise.allSettled([
                client
                    .from('appraisals')
                    .select('id, updated_at, created_at')
                    .eq('staff_id', myId)
                    .in('status', ['pending', 'submitted', 'returned', 'pending_staff_final', 'supervisor_completed', 'draft']),
                client
                    .from('leave_requests')
                    .select('id, approved_at, updated_at, created_at, start_date')
                    .eq('staff_id', myId)
                    .eq('status', 'approved')
                    .gte('start_date', startOfMonth)
                    .lt('start_date', endOfMonth),
                client
                    .from('payslips')
                    .select('id, generated_at, created_at')
                    .eq('staff_id', myId)
                    .eq('year', year)
                    .eq('month', month),
                loadStaffKpiBadgeCount(client, myId),
                loadStaffDepositBadgeCount(client, myId)
            ]);
            const valueAt = (index, fallback) => badgeResults[index]?.status === 'fulfilled' ? badgeResults[index].value : fallback;
            const appraisalRows = valueAt(0, { data: [] })?.data || [];
            const leaveRows = valueAt(1, { data: [] })?.data || [];
            const payslipRows = valueAt(2, { data: [] })?.data || [];
            const kpiCount = valueAt(3, 0);
            const depositCount = valueAt(4, 0);

            const leaveSeenAt = Date.parse(localStorage.getItem('staff_leave_last_seen_at') || '') || 0;
            const payslipSeenAt = Date.parse(localStorage.getItem('staff_payslip_last_seen_at') || '') || 0;

            const appraisalCount = Number(appraisalRows.length);
            const leaveCount = Number(leaveRows.filter(row => {
                const ts = Date.parse(row?.approved_at || row?.updated_at || row?.created_at || row?.start_date || '');
                return !leaveSeenAt || (ts && ts > leaveSeenAt);
            }).length);
            const payslipCount = Number(payslipRows.filter(row => {
                const ts = Date.parse(row?.generated_at || row?.created_at || '');
                return !payslipSeenAt || (ts && ts > payslipSeenAt);
            }).length);
            // KPI work is part of the appraisal cycle, so Performance shows one cycle count.
            applyBadge('badgeStaffAppraisal', appraisalCount);
            applyBadge('badgeStaffLeave', leaveCount);
            applyBadge('badgeStaffPayslip', payslipCount);
            applyBadge('badgeStaffDeposit', Number(depositCount || 0));
        } catch (e) {
            console.warn('Staff sidebar badge warning:', e);
        }
    }

    function scheduleStaffBadgeRefresh() {
        clearTimeout(staffBadgeRefreshTimer);
        staffBadgeRefreshTimer = setTimeout(() => {
            loadSupervisorPendingBadge();
            loadStaffPortalBadges();
            loadStaffNotificationCount();
        }, 350);
    }

    async function setupStaffBadgeRealtime() {
        try {
            const client = await ensureSupabaseClient();
            if (!client || staffBadgeRealtimeChannel) return;
            const { data: { session } } = await client.auth.getSession();
            const email = session?.user?.email;
            if (!email) return;
            const { data: me } = await client
                .from('staff')
                .select('id')
                .eq('email', email)
                .maybeSingle();
            const myId = me?.id;
            if (!myId) return;
            const staffFilter = `staff_id=eq.${myId}`;
            const supervisorFilter = `supervisor_id=eq.${myId}`;
            const recipientFilter = `recipient_id=eq.${myId}`;
            staffBadgeRealtimeChannel = client
                .channel('staff-dashboard-counters')
                .on('postgres_changes', { event: '*', schema: 'public', table: 'leave_requests', filter: staffFilter }, scheduleStaffBadgeRefresh)
                .on('postgres_changes', { event: '*', schema: 'public', table: 'leave_requests', filter: supervisorFilter }, scheduleStaffBadgeRefresh)
                .on('postgres_changes', { event: '*', schema: 'public', table: 'appraisals', filter: staffFilter }, scheduleStaffBadgeRefresh)
                .on('postgres_changes', { event: '*', schema: 'public', table: 'appraisals', filter: supervisorFilter }, scheduleStaffBadgeRefresh)
                .on('postgres_changes', { event: '*', schema: 'public', table: 'payslips', filter: staffFilter }, scheduleStaffBadgeRefresh)
                .on('postgres_changes', { event: '*', schema: 'public', table: 'staff_kpi_progress' }, scheduleStaffBadgeRefresh)
                .on('postgres_changes', { event: '*', schema: 'public', table: 'deposit_transactions' }, scheduleStaffBadgeRefresh)
                .on('postgres_changes', { event: '*', schema: 'public', table: 'notifications', filter: recipientFilter }, scheduleStaffBadgeRefresh)
                .subscribe(status => {
                    if (['CHANNEL_ERROR', 'TIMED_OUT', 'CLOSED'].includes(status)) {
                        try { client.removeChannel(staffBadgeRealtimeChannel); } catch (_) { /* already closed */ }
                        staffBadgeRealtimeChannel = null;
                    }
                });
        } catch (error) {
            console.warn('Staff realtime badge warning:', error);
        }
    }

    function ensureMobileToggle(sidebar) {
        const isReferenceShell = Boolean(document.querySelector('.staff-reference-shell'));
        const dashboardMenuButton = document.querySelector('.menu-button-ref');
        const closeMobileNav = () => {
            document.body.classList.remove('sidebar-open');
            if (dashboardMenuButton) dashboardMenuButton.setAttribute('aria-expanded', 'false');
        };
        const toggleMobileNav = () => {
            const isOpen = document.body.classList.toggle('sidebar-open');
            if (dashboardMenuButton) dashboardMenuButton.setAttribute('aria-expanded', String(isOpen));
        };

        if (!document.querySelector('.sidebar-overlay')) {
            const overlay = document.createElement('div');
            overlay.className = 'sidebar-overlay';
            overlay.addEventListener('click', closeMobileNav);
            document.body.appendChild(overlay);
        }

        if (!isReferenceShell && !document.querySelector('.sidebar-toggle-btn')) {
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'sidebar-toggle-btn';
            btn.setAttribute('aria-label', 'Menu');
            btn.textContent = '\u2261';
            btn.addEventListener('click', toggleMobileNav);
            document.body.appendChild(btn);
        }

        if (dashboardMenuButton && dashboardMenuButton.dataset.bound !== 'true') {
            dashboardMenuButton.dataset.bound = 'true';
            dashboardMenuButton.addEventListener('click', toggleMobileNav);
        }

        if (isReferenceShell) {
            document.querySelector('.sidebar-refresh-btn')?.remove();
        } else if (!document.querySelector('.sidebar-refresh-btn')) {
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'sidebar-refresh-btn';
            btn.setAttribute('aria-label', 'Refresh page');
            btn.innerHTML = '&#10227;';
            btn.addEventListener('click', () => {
                try { window.location.reload(); } catch {}
            });
            document.body.appendChild(btn);
        }

        // Close sidebar when navigating.
        const mobileLinks = sidebar
            ? sidebar.querySelectorAll('a')
            : document.querySelectorAll('.ref-top-links a');
        mobileLinks.forEach(a => {
            a.addEventListener('click', () => {
                try { closeMobileNav(); } catch {}
            });
        });

        // Auto-close when resizing to desktop.
        window.addEventListener('resize', () => {
            if (window.innerWidth > 768) closeMobileNav();
        });

        if (isReferenceShell) {
            const main = document.querySelector('.staff-main-ref');
            if (main) main.classList.toggle('sidebar-aware', true);
        }
    }

    function ensureMobileInputZoomGuard() {
        if (document.getElementById('staffMobileInputZoomGuard')) return;
        const style = document.createElement('style');
        style.id = 'staffMobileInputZoomGuard';
        style.textContent = `
            @media (max-width: 920px) {
                input:not([type="checkbox"]):not([type="radio"]):not([type="hidden"]),
                select,
                textarea,
                .form-control,
                .chat-input,
                .ai-assistant-input,
                .ai-assistant-history {
                    font-size: 16px !important;
                }
            }
        `;
        document.head.appendChild(style);
    }

    function bindLogout() {
        const logout = document.getElementById('logout');
        if (!logout || logout.dataset.bound === 'true') return;
        logout.dataset.bound = 'true';
        logout.addEventListener('click', async (e) => {
            e.preventDefault();
            try {
                const client = await ensureSupabaseClient();
                if (client) await client.auth.signOut();
            } catch (err) {
                console.warn('Staff logout warning:', err);
            } finally {
                window.location.href = '../../index.html?login=1';
            }
        });
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', () => render().then(() => {
            if (getActivePage() === 'staff-appraisal.html') restorePerformanceSelfAssessment();
            restoreSupervisorApprovalsModal();
        }));
    } else {
        render().then(() => {
            if (getActivePage() === 'staff-appraisal.html') restorePerformanceSelfAssessment();
            restoreSupervisorApprovalsModal();
        });
    }
})();
