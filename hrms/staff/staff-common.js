// staff-common.js

function staffFormatDate(dateString) {
    const options = { year: 'numeric', month: 'short', day: 'numeric' };
    return new Date(dateString).toLocaleDateString('en-US', options);
}

function appraisalRatingLevels() {
    return [
        { label: 'Poor', score: 1 },
        { label: 'Fair', score: 2 },
        { label: 'Average', score: 3 },
        { label: 'Good', score: 4 },
        { label: 'Outstanding', score: 5 }
    ];
}

function appraisalScoreFromLabel(label) {
    const normalized = String(label || '').trim().toLowerCase();
    const found = appraisalRatingLevels().find(r => r.label.toLowerCase() === normalized);
    if (normalized === 'very good') return 4;
    return found ? found.score : NaN;
}

function appraisalLabelFromScore(score) {
    const s = Number(score);
    if (!Number.isFinite(s)) return '';
    const rounded = Math.round(s);
    const found = appraisalRatingLevels().find(r => r.score === rounded);
    return found ? found.label : String(score);
}

function appraisalLabelFromAverage(avg) {
    const v = Number(avg);
    if (!Number.isFinite(v)) return 'N/A';
    if (v < 1.5) return 'Poor';
    if (v < 2.5) return 'Fair';
    if (v < 3.5) return 'Average';
    if (v < 4.5) return 'Good';
    return 'Outstanding';
}

function appraisalScoreFromRow(row) {
    if (!row) return NaN;

    const direct = Number(row.rating);
    if (Number.isFinite(direct)) return direct;

    const score = Number(row.rating_score);
    if (Number.isFinite(score)) return score;

    if (row.rating_label) return appraisalScoreFromLabel(row.rating_label);

    if (typeof row.rating === 'string') return appraisalScoreFromLabel(row.rating);

    return NaN;
}

function appraisalLabelFromRow(row) {
    if (!row) return '';
    const score = appraisalScoreFromRow(row);
    return Number.isFinite(score) ? appraisalLabelFromScore(score) : '';
}

function appraisalParameterPoints(score, weight) {
    const rating = Number(score);
    const maximum = Number(weight);
    if (!Number.isFinite(rating) || rating <= 0 || !Number.isFinite(maximum) || maximum <= 0) return 'N/A';
    return `${Number((rating / 5 * maximum).toFixed(2))}/${maximum}`;
}

function appraisalRatingOptionsHtml(weight) {
    return appraisalRatingLevels().slice().reverse()
        .map(r => `<option value="${r.label}">${r.label} - ${r.score.toFixed(1)}</option>`)
        .join('');
}

function appraisalZohoMetrics(roleName, fallback = []) {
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

    const role = String(roleName || '').toLowerCase();
    const defaultMetrics = /(manager|lead|supervisor|head)/.test(role) ? manager : individual;

    const cleanFallback = Array.isArray(fallback)
        ? fallback.map(item => {
            if (typeof item === 'string') return { name: item.trim() };
            return {
                name: String(item?.name || item?.parameter || '').trim(),
                weight: Number(item?.weight || 0),
                category: item?.perspective_name || item?.section_name || item?.category || 'General Performance',
                perspective_description: item?.perspective_description || ''
            };
        }).filter(item => item.name)
        : [];

    if (!cleanFallback.length) return [];

    const defaultMap = new Map(defaultMetrics.map(metric => [metric.name.toLowerCase(), metric]));
    const equalWeight = Number((100 / cleanFallback.length).toFixed(2));
    return cleanFallback.map(item => {
        const matched = defaultMap.get(item.name.toLowerCase());
        return {
            ...(matched || {}),
            ...item,
            weight: item.weight || matched?.weight || equalWeight,
            category: item.category || matched?.category || 'General Performance'
        };
    });
}

function appraisalZohoParameters(roleName, fallback = []) {
    return appraisalZohoMetrics(roleName, fallback).map(metric => metric.name);
}

function appraisalMetricWeightForParameter(roleName, fallback, parameterName) {
    const metrics = appraisalZohoMetrics(roleName, fallback);
    const found = metrics.find(metric => String(metric.name || '').toLowerCase() === String(parameterName || '').toLowerCase());
    if (found && Number.isFinite(Number(found.weight))) return Number(found.weight);
    if (!metrics.length) return 0;
    return Number((100 / metrics.length).toFixed(2));
}

function appraisalWeightedAverageFromRows(rows, roleName = '', fallbackParameters = []) {
    const safeRows = Array.isArray(rows) ? rows : [];
    if (!safeRows.length) return null;

    const weighted = safeRows.map(row => {
        const score = appraisalScoreFromRow(row);
        if (!Number.isFinite(score) || score <= 0) return null;
        let weight = Number(row?.weight);
        if (!Number.isFinite(weight) || weight <= 0) {
            weight = appraisalMetricWeightForParameter(roleName, fallbackParameters, row?.parameter || '');
        }
        return { score, weight };
    }).filter(Boolean);

    if (!weighted.length) return null;
    const totalWeight = weighted.reduce((sum, item) => sum + item.weight, 0);
    if (!Number.isFinite(totalWeight) || totalWeight <= 0) return null;
    const weightedSum = weighted.reduce((sum, item) => sum + (item.score * item.weight), 0);
    return Number((weightedSum / totalWeight).toFixed(1));
}

function staffShowError(message) {
    console.error(message);
    staffToast(message, 'error');
}

function staffEnsureToastContainer() {
    let el = document.getElementById('toastContainer');
    if (el) return el;
    el = document.createElement('div');
    el.id = 'toastContainer';
    el.className = 'toast-container';
    document.body.appendChild(el);
    return el;
}

function staffToast(message, type = 'info', title = null, autoHideMs = 4500) {
    const container = staffEnsureToastContainer();
    const t = String(type || 'info');
    const computedTitle = title || (t === 'success' ? 'Success' : (t === 'error' ? 'Error' : 'Info'));

    const toast = document.createElement('div');
    toast.className = `toast ${t}`;
    toast.innerHTML = `
        <div class="bar"></div>
        <div>
            <p class="title">${computedTitle}</p>
            <p class="msg"></p>
        </div>
        <button type="button" aria-label="Close">×</button>
    `;
    toast.querySelector('.msg').textContent = String(message || '');
    toast.querySelector('button').addEventListener('click', () => toast.remove());

    container.appendChild(toast);

    if (autoHideMs && autoHideMs > 0) {
        setTimeout(() => {
            try { toast.remove(); } catch {}
        }, autoHideMs);
    }
}

function staffFormatSupabaseConnectionError(error) {
    const message = (error && error.message) ? error.message : String(error);
    const isFetchFailure = error instanceof TypeError || /failed to fetch/i.test(message) || /connection_closed/i.test(message);
    if (!isFetchFailure) return `Error: ${message}`;

    const urlToTest = `https://lvzlsofjypgwzutnmkuz.supabase.co/auth/v1/health`;
    return [
        'Network/SSL error: could not reach Supabase.',
        `Test: ${urlToTest}`,
        'Fixes: disable VPN/proxy, disable antivirus HTTPS scanning, try another browser.'
    ].join('\n');
}

function staffDisplayCurrentDate() {
    const dateElement = document.getElementById('currentDate');
    if (!dateElement) return;

    const options = { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' };
    dateElement.textContent = new Date().toLocaleDateString('en-US', options);
}

async function staffRequireAuth() {
    const { data: { session }, error } = await supabaseClient.auth.getSession();
    if (error) {
        console.error('Auth session error:', error);
    }
    if (!session) {
        window.location.href = '../../index.html?login=1';
        return null;
    }
    window.userEmail = session.user.email;
    return session;
}

async function staffLoadCurrentStaff() {
    if (window.currentStaff) return window.currentStaff;
    if (!window.userEmail) return null;

    const { data: staff, error } = await supabaseClient
        .from('staff')
        .select('*')
        .eq('email', window.userEmail)
        .single();

    if (error) throw error;
    window.currentStaff = staff;
    return staff;
}

async function staffRenderSidebarUser(staff) {
    const el = document.getElementById('userInfo');
    if (!el) return;

    const orgName = await staffLoadOrganizationName(staff?.organization_id);

    el.innerHTML = `
        <p><strong>${staff?.name || 'Staff'}</strong></p>
        <p>${staff?.role || 'Employee'}</p>
        <p>${orgName}</p>
    `;
}

const staffOrgNameCache = new Map();
async function staffLoadOrganizationName(organizationId) {
    const id = organizationId ?? null;
    if (!id) return 'Company';
    if (staffOrgNameCache.has(id)) return staffOrgNameCache.get(id);

    try {
        const { data, error } = await supabaseClient
            .from('organizations')
            .select('name')
            .eq('id', id)
            .maybeSingle();

        if (error) throw error;
        const name = data?.name ? String(data.name) : 'Company';
        staffOrgNameCache.set(id, name);
        return name;
    } catch (err) {
        console.error('Org name load error:', err);
        staffOrgNameCache.set(id, 'Company');
        return 'Company';
    }
}

function staffEnsureSupervisorNav(staff) {
    const menu = document.querySelector('.nav-menu');
    const supervisorLinks = Array.from(document.querySelectorAll('[data-supervisor-nav]'));
    if (!menu && !supervisorLinks.length) return;

    let nav = document.getElementById('navSupervisorApprovals');
    if (!nav && !supervisorLinks.length && menu) {
        nav = document.createElement('li');
        nav.id = 'navSupervisorApprovals';
        nav.className = 'nav-item';
        nav.style.display = 'none';
        nav.innerHTML = `
            <a href="staff-approvals.html">
                <span class="nav-icon">&#9989;</span>
                <span>Supervisor Approvals</span>
            </a>
        `;

        const logoutLink = menu.querySelector('#logout');
        const logoutLi = logoutLink ? logoutLink.closest('li') : null;
        if (logoutLi) menu.insertBefore(nav, logoutLi);
        else menu.appendChild(nav);
    }

    const level = Number(String(staff?.level ?? 0).match(/\d+/)?.[0] || 0);
    const isSupervisor = level >= 2 && level <= 4;
    const items = [...supervisorLinks, nav].filter(Boolean);
    items.forEach((item) => {
        item.style.display = isSupervisor ? '' : 'none';
    });

    // Highlight active
    try {
        const isActive = String(window.location.pathname || '').toLowerCase().endsWith('staff-approvals.html');
        items.forEach((item) => item.classList.toggle('active', isActive));
    } catch {}
}

function staffSetupLogout() {
    document.getElementById('logout')?.addEventListener('click', async (e) => {
        e.preventDefault();
        try {
            uiPageSpinner?.show('Signing out...');
            const { error } = await supabaseClient.auth.signOut();
            if (error) throw error;
            window.location.href = '../../index.html?login=1';
        } catch (err) {
            console.error('Logout error:', err);
            alert('Failed to logout. Please try again.');
        } finally {
            uiPageSpinner?.hide();
        }
    });
}

function staffSetupModalClose() {
    if (window.__staffModalCloseDelegated) return;
    window.__staffModalCloseDelegated = true;

    document.addEventListener('click', function (event) {
        const target = event.target instanceof Element ? event.target : event.target?.parentElement;
        const closeBtn = target?.closest('.close-modal, [data-close]');
        if (!closeBtn) return;

        const targetId = closeBtn.dataset.close;
        const modal = targetId ? document.getElementById(targetId) : closeBtn.closest('.modal');
        if (!modal) return;

        event.preventDefault();
        event.stopPropagation();
        modal.style.display = 'none';
        modal.classList.remove('is-open');
    }, true);
}

async function staffBootstrap() {
    staffDisplayCurrentDate();
    staffSetupLogout();
    staffSetupModalClose();

    const session = await staffRequireAuth();
    if (!session) return null;

    const staff = await staffLoadCurrentStaff();
    if (String(staff?.user_type || '').toLowerCase() === 'hr') {
        document.querySelectorAll('.ref-top-links.nav-menu').forEach((menu) => {
            if (menu.querySelector('[data-hr-view-link]')) return;
            const link = document.createElement('a');
            link.href = '../hr/hr-dashboard.html';
            link.dataset.hrViewLink = 'true';
            link.textContent = 'HR View';
            const profileLink = menu.querySelector('[data-profile-trigger]');
            if (profileLink) menu.insertBefore(link, profileLink);
            else menu.appendChild(link);
        });
    }
    try {
        await window.HRHubOrgTheme?.loadForOrganization({
            supabaseClient,
            organizationId: staff?.organization_id,
            email: staff?.email || window.userEmail
        });
    } catch (err) {
        console.warn('Staff organization theme warning:', err);
    }
    await staffRenderSidebarUser(staff);
    staffEnsureSupervisorNav(staff);
    try {
        await window.HRNotify?.bootstrap({
            supabaseClient,
            email: staff?.email || window.userEmail,
            organizationId: staff?.organization_id
        });
    } catch (err) {
        console.warn('Notification bootstrap warning:', err);
    }
    return staff;
}
